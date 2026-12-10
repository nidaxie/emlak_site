import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { GeocodingConfig } from './geocoding.config';
import { GeoException } from './geocoding-errors';
import { GEOCODING_CONFIG, GEOCODING_PROVIDER } from './geocoding.tokens';
import {
  ProviderError,
  type AutocompleteQuery,
  type ForwardQuery,
  type ProviderPlace,
} from './providers/geocoding-provider';
import type { GeocodingProvider } from './providers/geocoding-provider';

export type GeoOperation = 'search' | 'reverse' | 'autocomplete';

const CREDITS: Record<GeoOperation, number> = {
  search: 1,
  reverse: 1,
  autocomplete: 1,
};
const DAY_MS = 24 * 60 * 60 * 1000;
// Cache lifetimes, used only when GEOCODING_CACHE_ENABLED=true.
const TTL_MS: Record<GeoOperation, number> = {
  search: 7 * DAY_MS,
  reverse: 7 * DAY_MS,
  autocomplete: DAY_MS,
};
const EMPTY_TTL_MS = DAY_MS;
const MAX_LIMITER_WAIT_MS = 2_000;
const DEFAULT_COOLDOWN_MS = 60_000;

// Provider access: per-user rate limit, app-wide provider rate limit, daily
// backend credit budget, 429 circuit breaker, optional PostgreSQL cache and
// coalescing of identical in-flight queries. Logs never contain the API
// key, request URLs or full addresses.
@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  private readonly inflight = new Map<string, Promise<ProviderPlace[]>>();
  private readonly userCalls = new Map<string, number[]>();
  private nextSlot = 0;
  private cooldownUntil = 0;
  private warnedDay: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(GEOCODING_PROVIDER) private readonly provider: GeocodingProvider,
    @Inject(GEOCODING_CONFIG) private readonly config: GeocodingConfig,
  ) {}

  get providerName() {
    return this.provider.name;
  }

  get available() {
    return this.provider.available;
  }

  assertUserRate(
    userId: string,
    kind: 'search' | 'autocomplete',
    now = Date.now(),
  ) {
    const limit =
      kind === 'autocomplete'
        ? this.config.userAutocompletePerMinute
        : this.config.userSearchPerMinute;
    const key = `${kind}:${userId}`;
    const recent = (this.userCalls.get(key) ?? []).filter(
      (at) => at > now - 60_000,
    );
    if (recent.length >= limit) {
      throw new GeoException('GEOCODING_QUOTA_EXCEEDED', {
        scope: 'user',
        retryAfterSeconds: 60,
      });
    }
    recent.push(now);
    this.userCalls.set(key, recent);
  }

  search(query: ForwardQuery, mode: 'structured' | 'text') {
    const params =
      mode === 'structured'
        ? [
            mode,
            query.street,
            query.housenumber,
            query.name,
            query.postcode,
            query.district,
            query.province,
          ]
        : [mode, query.text];
    return this.run('search', params, () => this.provider.search(query, mode));
  }

  reverse(lat: number, lon: number) {
    return this.run('reverse', [lat.toFixed(5), lon.toFixed(5)], () =>
      this.provider.reverse(lat, lon),
    );
  }

  autocomplete(query: AutocompleteQuery) {
    return this.run('autocomplete', [query.text, query.limit], () =>
      this.provider.autocomplete(query),
    );
  }

  cacheKey(operation: GeoOperation, params: unknown[]) {
    const normalized = params.map((value) =>
      typeof value === 'string'
        ? value.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim()
        : (value ?? null),
    );
    return createHash('sha256')
      .update(
        JSON.stringify([
          this.provider.name,
          operation,
          'tr',
          'countrycode:tr',
          normalized,
        ]),
      )
      .digest('hex');
  }

  private async run(
    operation: GeoOperation,
    params: unknown[],
    call: () => Promise<ProviderPlace[]>,
  ): Promise<ProviderPlace[]> {
    if (!this.provider.available)
      throw new GeoException('GEOCODING_UNAVAILABLE');
    const key = this.cacheKey(operation, params);

    const cached = await this.readCache(key);
    if (cached) return cached;

    const pending = this.inflight.get(key);
    if (pending) return pending;

    const promise = this.callProvider(operation, key, call).finally(() =>
      this.inflight.delete(key),
    );
    this.inflight.set(key, promise);
    return promise;
  }

  private async callProvider(
    operation: GeoOperation,
    key: string,
    call: () => Promise<ProviderPlace[]>,
  ) {
    const now = Date.now();
    if (now < this.cooldownUntil) {
      throw new GeoException('GEOCODING_QUOTA_EXCEEDED', {
        scope: 'provider',
        retryAfterSeconds: Math.ceil((this.cooldownUntil - now) / 1000),
      });
    }
    await this.assertBudget(operation);
    await this.waitForSlot();

    const started = Date.now();
    await this.recordUsage(operation);
    try {
      const results = await call();
      await this.writeCache(key, operation, results);
      this.logger.log(
        `geocoding ${operation} provider=${this.provider.name} results=${results.length} ms=${Date.now() - started}`,
      );
      return results;
    } catch (error) {
      throw this.mapError(error, operation);
    }
  }

  private mapError(error: unknown, operation: GeoOperation) {
    if (!(error instanceof ProviderError)) {
      this.logger.error(`geocoding ${operation} unexpected error`);
      return new GeoException('GEOCODING_UNAVAILABLE');
    }
    this.logger.warn(`geocoding ${operation} failed kind=${error.kind}`);
    switch (error.kind) {
      case 'TIMEOUT':
        return new GeoException('GEOCODING_TIMEOUT');
      case 'RATE_LIMIT': {
        const wait = error.retryAfterMs ?? DEFAULT_COOLDOWN_MS;
        this.cooldownUntil = Date.now() + wait;
        return new GeoException('GEOCODING_QUOTA_EXCEEDED', {
          scope: 'provider',
          retryAfterSeconds: Math.ceil(wait / 1000),
        });
      }
      default:
        return new GeoException('GEOCODING_UNAVAILABLE');
    }
  }

  // App-wide spacing between provider calls (≤ providerRps, official limit 5).
  private async waitForSlot() {
    const interval = Math.ceil(1000 / this.config.providerRps);
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot);
    if (slot - now > MAX_LIMITER_WAIT_MS) {
      throw new GeoException('GEOCODING_QUOTA_EXCEEDED', {
        scope: 'provider',
        retryAfterSeconds: 2,
      });
    }
    this.nextSlot = slot + interval;
    if (slot > now)
      await new Promise((resolve) => setTimeout(resolve, slot - now));
  }

  async usageToday() {
    const rows = await this.prisma.geocodingUsageDaily.findMany({
      where: { day: today(), provider: this.provider.name },
      select: { operation: true, requests: true, credits: true },
    });
    const credits = rows.reduce((sum, row) => sum + Number(row.credits), 0);
    return {
      day: today().toISOString().slice(0, 10),
      provider: this.provider.name,
      credits,
      budget: this.config.backendDailyCredits,
      byOperation: Object.fromEntries(
        rows.map((row) => [row.operation, row.requests]),
      ),
      // Browser map tiles use the same Geoapify quota and are not counted.
      includesMapTiles: false,
    };
  }

  private async assertBudget(operation: GeoOperation) {
    const { credits, budget } = await this.usageToday();
    const share = credits / budget;
    const day = today().toISOString().slice(0, 10);
    if (share >= 0.8 && this.warnedDay !== day) {
      this.warnedDay = day;
      this.logger.warn(
        `geocoding backend budget at ${Math.round(share * 100)}% (${credits}/${budget})`,
      );
    }
    // Autocomplete stops first so search, reverse and manual pins keep working.
    if (share >= 1 || (operation === 'autocomplete' && share >= 0.95)) {
      throw new GeoException('GEOCODING_QUOTA_EXCEEDED', { scope: 'daily' });
    }
  }

  private async recordUsage(operation: GeoOperation) {
    await this.prisma.$executeRaw`
      INSERT INTO geocoding_usage_daily (day, provider, operation, requests, credits, "updatedAt")
      VALUES (${today()}::date, ${this.provider.name}, ${operation}, 1, ${CREDITS[operation]}, CURRENT_TIMESTAMP)
      ON CONFLICT (day, provider, operation) DO UPDATE
        SET requests = geocoding_usage_daily.requests + 1,
            credits = geocoding_usage_daily.credits + EXCLUDED.credits,
            "updatedAt" = CURRENT_TIMESTAMP`;
  }

  private async readCache(key: string): Promise<ProviderPlace[] | null> {
    if (!this.config.cacheEnabled) return null;
    const row = await this.prisma.geocodingCache.findFirst({
      where: { cacheKey: key, expiresAt: { gt: new Date() } },
      select: { response: true },
    });
    if (!row) return null;
    await this.prisma.geocodingCache
      .update({
        where: { cacheKey: key },
        data: { hitCount: { increment: 1 } },
      })
      .catch(() => undefined);
    return row.response as unknown as ProviderPlace[];
  }

  // Only successful answers are cached; provider and network errors never.
  private async writeCache(
    key: string,
    operation: GeoOperation,
    results: ProviderPlace[],
  ) {
    if (!this.config.cacheEnabled) return;
    const empty = results.length === 0;
    const expiresAt = new Date(
      Date.now() + (empty ? EMPTY_TTL_MS : TTL_MS[operation]),
    );
    const response = results as unknown as Prisma.InputJsonValue;
    await this.prisma.geocodingCache.upsert({
      where: { cacheKey: key },
      create: {
        cacheKey: key,
        operation,
        provider: this.provider.name,
        status: empty ? 'EMPTY' : 'OK',
        response,
        expiresAt,
      },
      update: {
        status: empty ? 'EMPTY' : 'OK',
        response,
        expiresAt,
        createdAt: new Date(),
      },
    });
  }

  // Removes expired rows. Listing/project coordinates are never touched.
  purgeExpiredCache() {
    return this.prisma.geocodingCache.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
  }
}

function today() {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}
