import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { isLocationConfirmed } from '../geocoding/location-state';
import {
  locationFingerprint,
  type LocationSubject,
  type SubjectKind,
} from './location-subject.service';

// Ortak analiz yaşam döngüsü (location_analyses). Bir ilan/proje için analiz
// türü başına tek kayıt tutulur. Analiz algoritmaları (deprem, FAZ 7 Güvenli
// Muhit) bu servisi paylaşır; algoritmanın kendisi burada değildir.

export type LocationAnalysisType = 'EARTHQUAKE' | 'NEIGHBORHOOD';

export type LocationAnalysisStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'STALE'
  | 'FAILED'
  | 'NO_DATA';

export const ANALYSIS_STATUS_LABELS: Record<LocationAnalysisStatus, string> = {
  PENDING: 'Bekliyor',
  RUNNING: 'Hesaplanıyor',
  COMPLETED: 'Tamamlandı',
  PARTIAL: 'Kısmi veri',
  STALE: 'Güncelliğini kaybetmiş',
  FAILED: 'Başarısız',
  NO_DATA: 'Veri mevcut değil',
};

export type LocationAnalysisRecord = {
  id: string;
  analysisType: LocationAnalysisType;
  propertyId: string | null;
  projectId: string | null;
  status: LocationAnalysisStatus;
  statusReason: string | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  locationFingerprint: string | null;
  score: number | null;
  scoreClass: string | null;
  result: unknown;
  error: string | null;
  attempts: number;
  requestedAt: Date;
  startedAt: Date | null;
  computedAt: Date | null;
  staleSince: Date | null;
  updatedAt: Date;
};

export type AnalysisVersions = {
  algorithmVersion: string;
  dataVersion: string;
};

export type ComputedAnalysis = {
  status: Extract<LocationAnalysisStatus, 'COMPLETED' | 'PARTIAL' | 'NO_DATA'>;
  statusReason?: string | null;
  score?: number | null;
  scoreClass?: string | null;
  result: unknown;
};

export type EnsureOptions = {
  force?: boolean;
  /**
   * Yazmadan hemen önce okunan güncel sürümler. Hesaplama sürerken veri veya
   * algoritma sürümü değiştiyse eski sonuç kaydedilmez.
   */
  currentVersions?: () => Promise<AnalysisVersions>;
};

/**
 * Hesaplama sürerken konum veya sürüm değişti: sonuç artık güncel konuya ait
 * değildir, kaydedilmez. Çağıran konuyu yeniden okuyup tekrar deneyebilir.
 */
export class AnalysisSupersededError extends Error {
  constructor(readonly reason: 'LOCATION_CHANGED' | 'VERSION_CHANGED') {
    super(`analysis superseded: ${reason}`);
  }
}

// Süreç ölürse RUNNING satırı kalır; bu süreden eskisi bayat sayılır (ilk
// okumada veya toplu işlemde yeniden hesaplanır).
const RUNNING_TIMEOUT_MS = 10 * 60_000;

const FINAL: LocationAnalysisStatus[] = ['COMPLETED', 'PARTIAL', 'NO_DATA'];

function column(kind: SubjectKind) {
  return Prisma.raw(kind === 'property' ? '"propertyId"' : '"projectId"');
}

/** Kayıtlı analiz, konumun ve veri/algoritma sürümünün güncel hâline mi ait? */
export function isFresh(
  record: LocationAnalysisRecord | null,
  subject: LocationSubject,
  versions: AnalysisVersions,
) {
  return (
    !!record &&
    FINAL.includes(record.status) &&
    record.locationFingerprint !== null &&
    record.locationFingerprint === subject.locationFingerprint &&
    record.dataVersion === versions.dataVersion &&
    record.algorithmVersion === versions.algorithmVersion
  );
}

/** Kaydın durumu, güncel sürümle karşılaştırılarak (bayat ise STALE). */
export function effectiveStatus(
  record: LocationAnalysisRecord | null,
  subject: LocationSubject,
  versions: AnalysisVersions,
): LocationAnalysisStatus {
  if (!record) return 'PENDING';
  if (record.status === 'FAILED') return 'FAILED';
  if (record.status === 'RUNNING') {
    return Date.now() - record.updatedAt.getTime() > RUNNING_TIMEOUT_MS
      ? 'STALE'
      : 'RUNNING';
  }
  if (record.status === 'PENDING') return 'PENDING';
  return isFresh(record, subject, versions) ? record.status : 'STALE';
}

@Injectable()
export class LocationAnalysisService {
  private readonly logger = new Logger(LocationAnalysisService.name);
  private readonly inFlight = new Map<
    string,
    Promise<LocationAnalysisRecord>
  >();

  constructor(private readonly prisma: PrismaService) {}

  async find(
    type: LocationAnalysisType,
    kind: SubjectKind,
    id: string,
    db: Pick<PrismaService, '$queryRaw'> = this.prisma,
  ): Promise<LocationAnalysisRecord | null> {
    const rows = await db.$queryRaw<LocationAnalysisRecord[]>`
      SELECT id::text, "analysisType"::text AS "analysisType",
        "propertyId"::text AS "propertyId", "projectId"::text AS "projectId",
        status::text AS status, "statusReason", "algorithmVersion", "dataVersion",
        "locationFingerprint", score::float8 AS score, "scoreClass", result, error,
        attempts, "requestedAt", "startedAt", "computedAt", "staleSince", "updatedAt"
      FROM location_analyses
      WHERE "analysisType" = ${type}::"LocationAnalysisType"
        AND ${column(kind)} = ${id}::uuid
    `;
    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Güncel analizi döndürür; yoksa veya bayatsa hesaplar. Aynı konu için eş
   * zamanlı hesaplama yapılmaz: süreç içinde tek uçuş (single-flight),
   * süreçler arasında PostgreSQL advisory lock. Kilit alındıktan sonra
   * güncellik yeniden denetlenir; başka bir işçi bitirdiyse onun sonucu
   * döner.
   */
  ensure(
    type: LocationAnalysisType,
    subject: LocationSubject,
    versions: AnalysisVersions,
    compute: () => Promise<ComputedAnalysis>,
    options: EnsureOptions = {},
  ): Promise<LocationAnalysisRecord> {
    // Konum veya sürüm değiştiyse süren eski hesaplamaya katılınmaz.
    const key = [
      type,
      subject.kind,
      subject.id,
      subject.locationFingerprint,
      versions.algorithmVersion,
      versions.dataVersion,
    ].join(':');
    const running = this.inFlight.get(key);
    if (running) return running;
    const task = this.run(type, subject, versions, compute, options).finally(
      () => this.inFlight.delete(key),
    );
    this.inFlight.set(key, task);
    return task;
  }

  /** Süreçteki bekleyen hesaplamalar (kapanışta beklenir). */
  pending() {
    return [...this.inFlight.values()];
  }

  private async run(
    type: LocationAnalysisType,
    subject: LocationSubject,
    versions: AnalysisVersions,
    compute: () => Promise<ComputedAnalysis>,
    options: EnsureOptions,
  ) {
    const existing = await this.find(type, subject.kind, subject.id);
    if (!options.force && existing && isFresh(existing, subject, versions)) {
      return existing;
    }
    await this.assertCurrent(this.prisma, subject, versions, options);
    await this.upsertState(type, subject, 'RUNNING');
    const lockKey = `location-analysis:${type}:${subject.kind}:${subject.id}`;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
          const current = await this.find(type, subject.kind, subject.id, tx);
          // Kilidi bekleyen bir istek, aynı sürüm için hesaplanmış sonucu
          // yeniden hesaplamaz (force olsa bile, kilit beklerken bitmişse).
          if (
            isFresh(current, subject, versions) &&
            (!options.force ||
              (current?.computedAt &&
                existing?.computedAt?.getTime() !==
                  current.computedAt.getTime()))
          ) {
            return current as LocationAnalysisRecord;
          }
          const computed = await compute();
          // Konu satırı paylaşımlı kilitlenir: konum, bu yazma bitene kadar
          // değişemez; sonra değişirse trigger kaydı STALE yapar.
          await this.assertCurrent(tx, subject, versions, options);
          await tx.$executeRaw`
            INSERT INTO location_analyses (
              "analysisType", ${column(subject.kind)}, status, "statusReason",
              "algorithmVersion", "dataVersion", "locationFingerprint",
              latitude, longitude, score, "scoreClass", result, error,
              attempts, "startedAt", "computedAt", "staleSince", "updatedAt")
            VALUES (
              ${type}::"LocationAnalysisType", ${subject.id}::uuid,
              ${computed.status}::"LocationAnalysisStatus", ${computed.statusReason ?? null},
              ${versions.algorithmVersion}, ${versions.dataVersion}, ${subject.locationFingerprint},
              ${subject.latitude}, ${subject.longitude}, ${computed.score ?? null},
              ${computed.scoreClass ?? null}, ${JSON.stringify(computed.result)}::jsonb, NULL,
              1, now(), now(), NULL, now())
            ON CONFLICT ("analysisType", ${column(subject.kind)})
              WHERE ${column(subject.kind)} IS NOT NULL
            DO UPDATE SET
              status = EXCLUDED.status, "statusReason" = EXCLUDED."statusReason",
              "algorithmVersion" = EXCLUDED."algorithmVersion",
              "dataVersion" = EXCLUDED."dataVersion",
              "locationFingerprint" = EXCLUDED."locationFingerprint",
              latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
              score = EXCLUDED.score, "scoreClass" = EXCLUDED."scoreClass",
              result = EXCLUDED.result, error = NULL,
              attempts = location_analyses.attempts + 1,
              "computedAt" = now(), "staleSince" = NULL, "updatedAt" = now()
          `;
          const saved = await this.find(type, subject.kind, subject.id, tx);
          if (!saved) throw new Error('analysis row missing after upsert');
          return saved;
        },
        { maxWait: 10_000, timeout: 120_000 },
      );
    } catch (error) {
      const superseded =
        error instanceof AnalysisSupersededError
          ? error
          : await this.assertCurrent(
              this.prisma,
              subject,
              versions,
              options,
            ).then(
              () => null,
              (e: unknown) => (e instanceof AnalysisSupersededError ? e : null),
            );
      if (superseded) {
        // Daha yeni bir hesaplamanın sonucuna veya hatasına dokunma.
        await this.prisma.$executeRaw`
          UPDATE location_analyses SET status = 'STALE',
            "statusReason" = ${superseded.reason},
            "staleSince" = COALESCE("staleSince", now()), "updatedAt" = now()
          WHERE "analysisType" = ${type}::"LocationAnalysisType"
            AND ${column(subject.kind)} = ${subject.id}::uuid
            AND status = 'RUNNING'
        `;
        throw superseded;
      }
      const message =
        error instanceof Error ? error.message.slice(0, 500) : 'unknown error';
      this.logger.warn(
        `${type} analysis failed for ${subject.kind} ${subject.id}: ${message}`,
      );
      await this.upsertState(type, subject, 'FAILED', 'COMPUTE_ERROR', message);
      throw error;
    }
  }

  /** Konunun konumu ve sürümler hâlâ hesaplamanın başındaki gibi mi? */
  private async assertCurrent(
    db: Pick<PrismaService, '$queryRaw'>,
    subject: LocationSubject,
    versions: AnalysisVersions,
    options: EnsureOptions,
  ) {
    const table = Prisma.raw(
      subject.kind === 'property' ? 'properties' : 'projects',
    );
    const rows = await db.$queryRaw<
      Array<Parameters<typeof isLocationConfirmed>[0]>
    >`
      SELECT latitude, longitude, "locationStatus"::text AS "locationStatus",
        "addressFingerprint", "confirmedAddressFingerprint"
      FROM ${table} WHERE id = ${subject.id}::uuid FOR SHARE
    `;
    const row = rows.at(0);
    const fingerprint =
      row && isLocationConfirmed(row)
        ? locationFingerprint(
            Number(row.latitude),
            Number(row.longitude),
            row.confirmedAddressFingerprint as string,
          )
        : null;
    if (fingerprint !== subject.locationFingerprint) {
      throw new AnalysisSupersededError('LOCATION_CHANGED');
    }
    const current = await options.currentVersions?.();
    if (
      current &&
      (current.dataVersion !== versions.dataVersion ||
        current.algorithmVersion !== versions.algorithmVersion)
    ) {
      throw new AnalysisSupersededError('VERSION_CHANGED');
    }
  }

  /** Durum satırı (sonucu silmeden). Konu silinmişse sessizce geçer. */
  async upsertState(
    type: LocationAnalysisType,
    subject: Pick<LocationSubject, 'kind' | 'id'>,
    status: LocationAnalysisStatus,
    reason: string | null = null,
    error: string | null = null,
  ) {
    try {
      await this.prisma.$executeRaw`
        INSERT INTO location_analyses ("analysisType", ${column(subject.kind)},
          status, "statusReason", error, "startedAt", "updatedAt")
        VALUES (${type}::"LocationAnalysisType", ${subject.id}::uuid,
          ${status}::"LocationAnalysisStatus", ${reason}, ${error},
          CASE WHEN ${status} = 'RUNNING' THEN now() END, now())
        ON CONFLICT ("analysisType", ${column(subject.kind)})
          WHERE ${column(subject.kind)} IS NOT NULL
        DO UPDATE SET status = EXCLUDED.status,
          "statusReason" = EXCLUDED."statusReason",
          error = EXCLUDED.error,
          attempts = location_analyses.attempts
            + CASE WHEN EXCLUDED.status = 'FAILED' THEN 1 ELSE 0 END,
          "startedAt" = COALESCE(EXCLUDED."startedAt", location_analyses."startedAt"),
          "staleSince" = CASE WHEN EXCLUDED.status = 'STALE'
            THEN COALESCE(location_analyses."staleSince", now()) ELSE location_analyses."staleSince" END,
          "updatedAt" = now()
      `;
    } catch (err) {
      // Konu bu arada silinmiş olabilir (FK): analiz kaydına gerek yok.
      if (err instanceof Error && /foreign key|23503/i.test(err.message)) {
        return;
      }
      throw err;
    }
  }

  /** Sürüm değişikliği veya admin isteği: kayıtları bayat işaretle. */
  async markStale(
    type: LocationAnalysisType,
    reason: string,
    target?: { kind: SubjectKind; ids: string[] },
  ) {
    if (target) {
      return this.prisma.$executeRaw`
        UPDATE location_analyses SET status = 'STALE', "statusReason" = ${reason},
          "staleSince" = COALESCE("staleSince", now()), "updatedAt" = now()
        WHERE "analysisType" = ${type}::"LocationAnalysisType"
          AND ${column(target.kind)} = ANY(${target.ids}::uuid[])
      `;
    }
    return this.prisma.$executeRaw`
      UPDATE location_analyses SET status = 'STALE', "statusReason" = ${reason},
        "staleSince" = COALESCE("staleSince", now()), "updatedAt" = now()
      WHERE "analysisType" = ${type}::"LocationAnalysisType"
    `;
  }

  async statusCounts(type: LocationAnalysisType, versions: AnalysisVersions) {
    return this.prisma.$queryRaw<
      Array<{ status: string; current: boolean; count: number }>
    >`
      SELECT status::text AS status,
        ("dataVersion" = ${versions.dataVersion}
          AND "algorithmVersion" = ${versions.algorithmVersion}) AS current,
        count(*)::int AS count
      FROM location_analyses
      WHERE "analysisType" = ${type}::"LocationAnalysisType"
      GROUP BY 1, 2 ORDER BY 1, 2
    `;
  }
}
