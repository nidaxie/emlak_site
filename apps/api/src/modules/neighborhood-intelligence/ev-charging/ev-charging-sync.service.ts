import { createHash } from 'node:crypto';
import { request } from 'node:https';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  activationDecision,
  EPDK_CHARGING_URL,
  EPDK_SOURCE_KEY,
  evChargingSyncEnabled,
  parseEpdkPayload,
  quotaAllows,
} from './epdk-charging.parser';

export type FetchResult = { httpStatus: number; body: string };
export type SyncOutcome = {
  status:
    | 'DISABLED'
    | 'SKIPPED_QUOTA'
    | 'FAILED'
    | 'REJECTED'
    | 'UNCHANGED'
    | 'ACTIVATED';
  runId: string | null;
  detail?: Record<string, unknown>;
};

/**
 * EPDK uç noktası GET isteğinde JSON gövde ("{}") bekler; fetch() GET gövdesine
 * izin vermediği için node:https kullanılır. TLS doğrulaması varsayılandır ve
 * KAPATILMAZ (rejectUnauthorized değiştirilmez). Yeniden deneme yapılmaz.
 */
export function fetchEpdkPayload(timeoutMs = 120_000): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    const body = '{}';
    const req = request(
      EPDK_CHARGING_URL,
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Accept: 'application/json',
          'User-Agent': 'yuva-emlak-ev-charging-sync/1',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            httpStatus: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('EPDK_TIMEOUT')));
    req.on('error', reject);
    req.end(body);
  });
}

/**
 * Mahalle Endeksi / Aşama 2 — EPDK şarj istasyonu senkronu.
 *
 * VARSAYILAN KAPALI: EV_CHARGING_SYNC_ENABLED=true verilmedikçe hiçbir istek
 * atılmaz ve hiçbir satır yazılmaz. Saklama/yeniden yayın koşulları
 * doğrulanmadığı için Aşama 2'de etkinleştirilmedi.
 *
 * - Kota: son parametresiz istekten 65 dk geçmeden istek atılmaz.
 * - Tüm yanıt doğrulanmadan etkinleştirme yok; hata/ret durumunda son geçerli
 *   küme olduğu gibi kalır. Etkinleştirme tek işlem + advisory lock.
 * - Günlük takvim: EV_CHARGING_SYNC_HOUR (0–23, yerel saat, varsayılan 4).
 *   Sayfa isteklerinden canlı EPDK çağrısı yapılmaz.
 */
@Injectable()
export class EvChargingSyncService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(EvChargingSyncService.name);
  private timer: NodeJS.Timeout | null = null;
  fetchPayload: () => Promise<FetchResult> = () => fetchEpdkPayload();

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (!evChargingSyncEnabled()) return;
    this.schedule();
  }

  onApplicationShutdown() {
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule() {
    const hour = Number(process.env.EV_CHARGING_SYNC_HOUR ?? 4);
    const h = Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 4;
    const now = new Date();
    const next = new Date(now);
    next.setHours(h, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    this.timer = setTimeout(() => {
      this.sync()
        .then((o) => this.logger.log(`EPDK şarj senkronu: ${o.status}`))
        .catch((e) =>
          this.logger.error(`EPDK şarj senkronu hata: ${String(e)}`),
        )
        .finally(() => this.schedule());
    }, next.getTime() - now.getTime());
    this.timer.unref?.();
  }

  async sync(now: Date = new Date()): Promise<SyncOutcome> {
    if (!evChargingSyncEnabled()) return { status: 'DISABLED', runId: null };
    const last = await this.prisma.$queryRaw<Array<{ at: Date | null }>>`
      SELECT max("startedAt") AS at FROM ev_charging_sync_runs
      WHERE "requestKind" = 'UNPARAMETERIZED' AND status <> 'SKIPPED_QUOTA'`;
    const quota = quotaAllows(last[0]?.at ?? null, now);
    if (!quota.allowed) {
      const id = await this.run('SKIPPED_QUOTA', {
        error: `NEXT_ALLOWED_AT ${quota.nextAllowedAt.toISOString()}`,
      });
      return {
        status: 'SKIPPED_QUOTA',
        runId: id,
        detail: { nextAllowedAt: quota.nextAllowedAt },
      };
    }
    // İstek öncesi kayıt: süreç çökse bile kota hesabına girer.
    const runId = await this.run('RUNNING', {});
    let res: FetchResult;
    try {
      res = await this.fetchPayload();
    } catch (e) {
      await this.finish(runId, 'FAILED', { error: String(e).slice(0, 500) });
      return { status: 'FAILED', runId };
    }
    if (res.httpStatus !== 200) {
      await this.finish(runId, 'FAILED', {
        httpStatus: res.httpStatus,
        error: res.httpStatus === 429 ? 'QUOTA_429_NO_RETRY' : 'HTTP_NOT_OK',
      });
      return {
        status: 'FAILED',
        runId,
        detail: { httpStatus: res.httpStatus },
      };
    }
    let json: unknown;
    try {
      json = JSON.parse(res.body);
    } catch {
      await this.finish(runId, 'REJECTED', {
        httpStatus: 200,
        error: 'JSON_PARSE_ERROR',
      });
      return { status: 'REJECTED', runId };
    }
    const parsed = parseEpdkPayload(json);
    const sha = createHash('sha256').update(res.body).digest('hex');
    if (!parsed.ok) {
      await this.finish(runId, 'REJECTED', {
        httpStatus: 200,
        payloadSha256: sha,
        error: parsed.error,
      });
      return { status: 'REJECTED', runId, detail: { error: parsed.error } };
    }
    const outcome = await this.activate(runId, parsed, sha, now);
    return { status: outcome.status, runId, detail: outcome };
  }

  private async activate(
    runId: string,
    parsed: ReturnType<typeof parseEpdkPayload>,
    sha: string,
    now: Date,
  ) {
    const dataDate = now.toISOString().slice(0, 10);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ev_charging_sync'))`;
        await tx.$executeRaw`CREATE TEMP TABLE ev_stage (s jsonb) ON COMMIT DROP`;
        await tx.$executeRaw`INSERT INTO ev_stage SELECT jsonb_array_elements(${JSON.stringify(parsed.stations)}::jsonb)`;
        // Konya kapsamı: koordinat il sınırı (ADM1 TR-42) içinde olmalı.
        await tx.$executeRaw`CREATE TEMP TABLE ev_konya ON COMMIT DROP AS
          SELECT st.s, ST_SetSRID(ST_MakePoint((st.s->>'longitude')::float8, (st.s->>'latitude')::float8), 4326) g
          FROM ev_stage st, admin_boundaries a
          WHERE a.level = 'ADM1' AND a."isoCode" = 'TR-42'
            AND ST_Covers(a.geom, ST_SetSRID(ST_MakePoint((st.s->>'longitude')::float8, (st.s->>'latitude')::float8), 4326))`;
        const [{ konya }] = await tx.$queryRaw<
          Array<{ konya: number }>
        >`SELECT count(*)::int AS konya FROM ev_konya`;
        const [{ active }] = await tx.$queryRaw<Array<{ active: number }>>`
          SELECT count(*)::int AS active FROM ev_charging_stations WHERE "isActive"`;
        const prev = await tx.$queryRaw<Array<{ sha: string | null }>>`
          SELECT "payloadSha256" AS sha FROM ev_charging_sync_runs
          WHERE status = 'ACTIVATED' ORDER BY "startedAt" DESC LIMIT 1`;
        const decision = activationDecision(
          konya,
          active,
          sha,
          prev[0]?.sha ?? null,
        );
        const base = {
          httpStatus: 200,
          nationalRows: parsed.totalRows,
          konyaStations: konya,
          excludedStations: parsed.rejected.length,
          payloadSha256: sha,
        };
        if (decision !== 'ACTIVATE') {
          await this.finish(runId, decision, base, tx);
          return { status: decision, ...base };
        }
        await tx.$executeRaw`
          INSERT INTO ev_charging_stations ("stationNo", name, brand, "networkOperator", "networkLicenseNo", access,
            "serviceForm", "greenCharging", address, "addressDistrict", latitude, longitude, location, "neighborhoodId",
            "socketCount", "dcSocketCount", "acSocketCount", "maxSocketKw", "qualityFlags", "sourceKey", "dataDate",
            "syncRunId", "isActive", "updatedAt")
          SELECT k.s->>'stationNo', coalesce(k.s->>'name', ''), k.s->>'brand', k.s->>'networkOperator', k.s->>'networkLicenseNo',
            k.s->>'access', k.s->>'serviceForm', (k.s->>'greenCharging')::boolean, k.s->>'address', k.s->>'addressDistrict',
            (k.s->>'latitude')::float8, (k.s->>'longitude')::float8, k.g::geography,
            (SELECT b."neighborhoodId" FROM neighborhood_boundaries b WHERE ST_Covers(b.geometry, k.g)
              ORDER BY ST_Area(b.geometry) LIMIT 1),
            (k.s->>'socketCount')::int, (k.s->>'dcSocketCount')::int, (k.s->>'acSocketCount')::int,
            (k.s->>'maxSocketKw')::float8, ARRAY(SELECT jsonb_array_elements_text(k.s->'qualityFlags')),
            ${EPDK_SOURCE_KEY}, ${dataDate}::date, ${runId}::uuid, true, now()
          FROM ev_konya k
          ON CONFLICT ("stationNo") DO UPDATE SET name = excluded.name, brand = excluded.brand,
            "networkOperator" = excluded."networkOperator", "networkLicenseNo" = excluded."networkLicenseNo",
            access = excluded.access, "serviceForm" = excluded."serviceForm", "greenCharging" = excluded."greenCharging",
            address = excluded.address, "addressDistrict" = excluded."addressDistrict", latitude = excluded.latitude,
            longitude = excluded.longitude, location = excluded.location, "neighborhoodId" = excluded."neighborhoodId",
            "socketCount" = excluded."socketCount", "dcSocketCount" = excluded."dcSocketCount",
            "acSocketCount" = excluded."acSocketCount", "maxSocketKw" = excluded."maxSocketKw",
            "qualityFlags" = excluded."qualityFlags", "dataDate" = excluded."dataDate", "syncRunId" = excluded."syncRunId",
            "isActive" = true, "updatedAt" = now()`;
        // Yanıtta artık bulunmayan istasyonlar silinmez, pasifleştirilir.
        await tx.$executeRaw`UPDATE ev_charging_stations SET "isActive" = false, "updatedAt" = now()
          WHERE "isActive" AND "stationNo" NOT IN (SELECT s->>'stationNo' FROM ev_konya)`;
        await tx.$executeRaw`DELETE FROM ev_charging_sockets WHERE "stationNo" IN (SELECT s->>'stationNo' FROM ev_konya)`;
        const inserted = await tx.$executeRaw`
          INSERT INTO ev_charging_sockets ("socketNo", "stationNo", current, "socketType", "powerKw", "isActive")
          SELECT x."socketNo", x."stationNo", x.current, x."socketType", x."powerKw", true
          FROM jsonb_to_recordset(${JSON.stringify(parsed.sockets)}::jsonb)
            x("socketNo" text, "stationNo" text, current text, "socketType" text, "powerKw" float8)
          WHERE x."stationNo" IN (SELECT s->>'stationNo' FROM ev_konya)
          ON CONFLICT ("socketNo") DO UPDATE SET "stationNo" = excluded."stationNo", current = excluded.current,
            "socketType" = excluded."socketType", "powerKw" = excluded."powerKw", "isActive" = true`;
        await this.finish(
          runId,
          'ACTIVATED',
          { ...base, konyaSockets: inserted, activated: true },
          tx,
        );
        return {
          status: 'ACTIVATED' as const,
          ...base,
          konyaSockets: inserted,
        };
      },
      { timeout: 120_000 },
    );
  }

  private async run(status: string, f: { error?: string }) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO ev_charging_sync_runs (status, "requestKind", error, "finishedAt")
      VALUES (${status}, 'UNPARAMETERIZED', ${f.error ?? null},
        ${status === 'RUNNING' ? null : new Date()}::timestamp)
      RETURNING id::text`;
    return rows[0].id;
  }

  private async finish(
    id: string,
    status: string,
    f: {
      httpStatus?: number;
      nationalRows?: number;
      konyaStations?: number;
      konyaSockets?: number;
      excludedStations?: number;
      payloadSha256?: string;
      activated?: boolean;
      error?: string | null;
    },
    db: Pick<PrismaService, '$executeRaw'> = this.prisma,
  ) {
    await db.$executeRaw`UPDATE ev_charging_sync_runs SET status = ${status}, "finishedAt" = now(),
      "httpStatus" = ${f.httpStatus ?? null}, "nationalRows" = ${f.nationalRows ?? null},
      "konyaStations" = ${f.konyaStations ?? null}, "konyaSockets" = ${f.konyaSockets ?? null},
      "excludedStations" = ${f.excludedStations ?? null}, "payloadSha256" = ${f.payloadSha256 ?? null},
      activated = ${f.activated ?? false}, error = ${f.error ?? null}
      WHERE id = ${id}::uuid`;
  }
}
