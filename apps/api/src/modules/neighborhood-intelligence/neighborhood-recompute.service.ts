import {
  BeforeApplicationShutdown,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditAction } from '../../generated/prisma/enums';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { RecomputeNeighborhoodDto } from './dto/recompute-neighborhood.dto';
import { LocationNeighborhoodService } from './location-neighborhood.service';
import { NeighborhoodIndexService } from './neighborhood-index.service';

// Her grup ayrı bir işlemdir: hata yalnız o grubu geri alır, tamamlanan
// gruplar kalır. Kesilen iş, güncel olmayan kayıtlar üzerinden sürer.
const BATCH = 25;

type Failure = { kind: string; ids: string[]; error: string };

export type RecomputeJob = {
  id: string;
  status: 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'CANCELLED';
  scope: 'NEIGHBORHOODS' | 'LOCATIONS' | 'ALL';
  force: boolean;
  startedAt: Date;
  finishedAt: Date | null;
  neighborhoods: { total: number; succeeded: number; failed: number };
  locations: { total: number; succeeded: number; failed: number };
  failures: Failure[];
};

// Yönetici yeniden hesaplaması. Önce güncel olmayan kayıtlar listelenir
// (dryRun), sonra tek bir arka plan işi sırayla çalışır; istek beklemez.
// İş durumu süreç belleğindedir: API yeniden başlarsa durum kaybolur ama
// kalan kayıtlar sürümden anlaşılır ve yeni bir istek onları tamamlar.
@Injectable()
export class NeighborhoodRecomputeService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(NeighborhoodRecomputeService.name);
  private job: RecomputeJob | null = null;
  private running: Promise<void> | null = null;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly index: NeighborhoodIndexService,
    private readonly locations: LocationNeighborhoodService,
  ) {}

  async beforeApplicationShutdown() {
    this.stopping = true;
    await this.running;
  }

  current() {
    return { job: this.job };
  }

  /** Testler için: süren işin bitmesini bekler. */
  async drain() {
    await this.running;
  }

  async request(actorUserId: string, body: RecomputeNeighborhoodDto) {
    const scope = body.scope ?? 'NEIGHBORHOODS';
    const force = body.force ?? false;
    const neighborhoods =
      scope === 'LOCATIONS'
        ? []
        : await this.index.recomputeTargets({
            ids: body.neighborhoodIds,
            force,
          });
    if (body.neighborhoodIds && scope !== 'LOCATIONS') {
      const known = await this.index.recomputeTargets({
        ids: body.neighborhoodIds,
        force: true,
      });
      if (known.length !== new Set(body.neighborhoodIds).size) {
        throw new NotFoundException('Pilot bölgede böyle bir mahalle yok.');
      }
    }
    const locations =
      scope === 'NEIGHBORHOODS'
        ? { summary: null, targets: [] }
        : await this.locations.recomputeTargets({
            kind: body.kind,
            ids: body.subjectIds,
            force,
          });
    const plan = {
      scope,
      force,
      neighborhoods: { count: neighborhoods.length, targets: neighborhoods },
      locations: {
        count: locations.targets.length,
        targets: locations.targets,
        skipped: locations.summary,
      },
    };
    if (body.dryRun) return { mode: 'DRY_RUN' as const, plan, job: null };
    if (this.running) {
      throw new ConflictException(
        'Bir yeniden hesaplama zaten sürüyor; bitmesini bekleyin.',
      );
    }
    const job: RecomputeJob = {
      id: randomUUID(),
      status: 'RUNNING',
      scope,
      force,
      startedAt: new Date(),
      finishedAt: null,
      neighborhoods: { total: neighborhoods.length, succeeded: 0, failed: 0 },
      locations: { total: locations.targets.length, succeeded: 0, failed: 0 },
      failures: [],
    };
    // Yer, ilk await'ten önce ayrılır: eş zamanlı iki istek iki iş başlatamaz.
    this.job = job;
    let start = () => {};
    const gate = new Promise<void>((resolve) => (start = resolve));
    let allowed = false;
    this.running = gate
      .then(() =>
        allowed
          ? this.run(
              job,
              neighborhoods.map((n) => n.id),
              locations.targets,
            )
          : undefined,
      )
      .finally(() => {
        this.running = null;
      });
    try {
      await this.prisma.$transaction((tx) =>
        this.audit.record(tx, {
          actorUserId,
          action: AuditAction.NEIGHBORHOOD_ANALYSIS_RECOMPUTED,
          entityType: 'NEIGHBORHOOD_ANALYSIS',
          entityId: job.id,
          metadata: {
            scope,
            force,
            neighborhoods: neighborhoods.length,
            locations: locations.targets.length,
          },
        }),
      );
      allowed = true;
    } catch (error) {
      this.job = null;
      throw error;
    } finally {
      start();
    }
    return { mode: 'STARTED' as const, plan, job };
  }

  private async run(
    job: RecomputeJob,
    ids: string[],
    subjects: Array<{ kind: 'property' | 'project'; id: string }>,
  ) {
    const message = (e: unknown) =>
      e instanceof Error ? e.message.slice(0, 200) : 'unknown error';
    for (let i = 0; i < ids.length && !this.stopping; i += BATCH) {
      const batch = ids.slice(i, i + BATCH);
      try {
        const done = await this.index.recompute(batch);
        job.neighborhoods.succeeded += done.computed.length;
        if (done.missingInput.length > 0) {
          job.neighborhoods.failed += done.missingInput.length;
          job.failures.push({
            kind: 'neighborhood',
            ids: done.missingInput,
            error: 'SAMPLING_INPUT_MISSING',
          });
        }
      } catch (error) {
        job.neighborhoods.failed += batch.length;
        job.failures.push({
          kind: 'neighborhood',
          ids: batch,
          error: message(error),
        });
      }
    }
    for (const subject of subjects) {
      if (this.stopping) break;
      try {
        if (await this.locations.recompute(subject, job.force)) {
          job.locations.succeeded += 1;
        }
      } catch (error) {
        job.locations.failed += 1;
        job.failures.push({
          kind: subject.kind,
          ids: [subject.id],
          error: message(error),
        });
      }
    }
    job.finishedAt = new Date();
    job.status = this.stopping
      ? 'CANCELLED'
      : job.failures.length > 0
        ? 'COMPLETED_WITH_ERRORS'
        : 'COMPLETED';
    this.logger.log(
      `recompute ${job.id} ${job.status}: neighborhoods ${job.neighborhoods.succeeded}/${job.neighborhoods.total}, locations ${job.locations.succeeded}/${job.locations.total}`,
    );
  }
}
