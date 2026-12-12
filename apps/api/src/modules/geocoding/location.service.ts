import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '../../generated/prisma/client';
import {
  AddressKind,
  GeocodeMatchLevel,
  LocationSource,
  LocationStatus,
  PropertyType,
  Role,
} from '../../generated/prisma/enums';
import type { AuthUser } from '../../common/auth/auth-user';
import { PrismaService } from '../../database/prisma/prisma.service';
import { assertCatalogLocation } from '../address/address-catalog';
import {
  pickStructuredInput,
  projectStructuredAddressSelect,
  resolveStructuredAddress,
  structuredAddressSelect,
} from '../address/structured-address';
import {
  CANDIDATE_TTL_MS,
  readCandidate,
  signCandidate,
} from './candidate-token';
import { Coordinates, parseCoordinates } from './coordinates';
import { GeoException } from './geocoding-errors';
import { GEOCODING_CONFIG } from './geocoding.tokens';
import type { GeocodingConfig } from './geocoding.config';
import { GeocodingService } from './geocoding.service';
import { LocationAddressDto, UpdateLocationDto } from './dto/location.dto';
import {
  adminChecks,
  AMBIGUOUS_DISTANCE_M,
  analysePlace,
  AnalysedPlace,
  CatalogNames,
  distanceM,
} from './match';
import type { ProviderPlace } from './providers/geocoding-provider';
import {
  AdminAreaCheck,
  checkAdminArea,
  checkTurkeyBoundary,
} from './turkey-boundary.service';

export type LocationTarget = 'property' | 'project';
type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

export const PROVIDER_ATTRIBUTION =
  '© OpenStreetMap katkıda bulunanlar (ODbL) · Powered by Geoapify';

const ADDRESS_ONLY_FOR_PROPERTY = [
  'buildingName',
  'siteHasMultipleBlocks',
  'inSite',
] as const;

type TargetRow = {
  id: string;
  cityId: string | null;
  districtId: string | null;
  neighborhoodId: string | null;
  addressFingerprint: string | null;
  addressKind: AddressKind | null;
  propertyType: PropertyType | null;
  inSite: boolean;
  projectId: string | null;
} & Record<string, unknown>;

type Proposed = {
  data: Record<string, unknown>;
  fingerprint: string;
  address: string;
  kind: AddressKind;
  names: CatalogNames;
  buildingNo: string | null;
  query: {
    street: string | null;
    housenumber: string | null;
    name: string | null;
    postcode: string | null;
    district: string;
    province: string;
    text: string;
  };
};

export type ManualPinCheck = {
  boundary: 'INSIDE' | 'UNCERTAIN';
  addressCheck: 'MATCH' | 'PARTIAL' | 'UNVERIFIED';
  neighborhood: 'MATCH' | 'MISMATCH' | 'MISSING' | 'UNVERIFIED';
  /** Our own province/district polygon check (PAKET 3). */
  province: AdminAreaCheck['province'];
  district: AdminAreaCheck['district'];
};

/** Shown when the boundary data needed for the check is missing. */
export const BOUNDARY_SERVICE_UNAVAILABLE_MESSAGE =
  'Konum doğrulama hizmeti şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.';

/**
 * Rejects a pin outside the selected province/district (own PostGIS data).
 * Fails closed: missing province or district data (no active dataset, or no
 * polygon for the selected unit) is never treated as a pass, and the
 * country-level fallback cannot stand in for either level (PAKET 4).
 */
export function assertAdminArea(
  area: AdminAreaCheck,
  cityId: string | null,
  districtId: string | null,
) {
  if (area.province === 'NOT_LOADED' || area.district === 'NOT_LOADED') {
    throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE', {
      message: BOUNDARY_SERVICE_UNAVAILABLE_MESSAGE,
      reason: 'ADMIN_BOUNDARY_NOT_LOADED',
    });
  }
  // Without a selected province and district there is nothing to verify the
  // pin against; never let that pass as a match.
  if (!cityId || !districtId) {
    throw new GeoException('STRUCTURED_ADDRESS_REQUIRED');
  }
  if (area.province === 'MISMATCH')
    throw new GeoException('LOCATION_PROVINCE_MISMATCH', {
      checks: { province: 'MISMATCH', district: area.district },
    });
  if (area.district === 'MISMATCH')
    throw new GeoException('LOCATION_DISTRICT_MISMATCH', {
      checks: { province: area.province, district: 'MISMATCH' },
    });
  if (
    (cityId && area.province === 'UNAVAILABLE') ||
    (districtId && area.district === 'UNAVAILABLE')
  ) {
    throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE', {
      message: BOUNDARY_SERVICE_UNAVAILABLE_MESSAGE,
      reason: 'ADMIN_BOUNDARY_MISSING',
    });
  }
}

@Injectable()
export class LocationService {
  private readonly logger = new Logger(LocationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly geocoding: GeocodingService,
    private readonly config: ConfigService,
    @Inject(GEOCODING_CONFIG) private readonly geoConfig: GeocodingConfig,
  ) {}

  private get secret() {
    return this.config.getOrThrow<string>('JWT_SECRET');
  }

  // ---------------------------------------------------------------- search

  async search(
    user: AuthUser,
    target: LocationTarget,
    id: string,
    address?: LocationAddressDto,
  ) {
    this.geocoding.assertUserRate(user.id, 'search');
    const row = await this.loadOwnedRow(this.prisma, user, target, id);
    const proposed = await this.propose(this.prisma, target, row, address);

    const query = proposed.query;
    let places = await this.geocoding.search(query, 'structured');
    let analysed = this.analyse(places, proposed);
    let queries = 1;
    // One alternative query at most: free text, when the structured query
    // gave nothing that can be confirmed (FAZ 5.1: each form found building
    // matches the other missed).
    if (
      !analysed.some((item) => item.confirmable) &&
      (query.street || query.name)
    ) {
      const more = await this.geocoding.search(query, 'text');
      queries += 1;
      places = dedupe([...places, ...more]);
      analysed = this.analyse(places, proposed);
    }

    const usable: AnalysedPlace[] = [];
    for (const item of analysed) {
      if (item.rejected) continue;
      const boundary = await checkTurkeyBoundary(
        this.prisma,
        toCoordinates(item.place),
      );
      // UNCERTAIN (coast/border) is accepted only with the provider's own
      // country code as a second signal; UNAVAILABLE likewise.
      if (boundary.status === 'OUTSIDE') continue;
      usable.push(item);
    }
    const confirmable = usable.filter((item) => item.confirmable);

    let outcome:
      'MATCHED' | 'AMBIGUOUS' | 'APPROXIMATE' | 'NOT_FOUND' | 'MISMATCH';
    if (places.length === 0) outcome = 'NOT_FOUND';
    else if (usable.length === 0) outcome = 'MISMATCH';
    else if (confirmable.length === 0) outcome = 'APPROXIMATE';
    else if (
      confirmable.some((a) =>
        confirmable.some(
          (b) => distanceM(a.place, b.place) > AMBIGUOUS_DISTANCE_M,
        ),
      )
    ) {
      outcome = 'AMBIGUOUS';
    } else outcome = 'MATCHED';

    const code =
      outcome === 'NOT_FOUND'
        ? 'ADDRESS_NOT_FOUND'
        : outcome === 'MISMATCH'
          ? 'ADDRESS_MISMATCH'
          : outcome === 'AMBIGUOUS'
            ? 'ADDRESS_AMBIGUOUS'
            : null;

    const now = Date.now();
    const candidates = usable.slice(0, 5).map((item) => ({
      candidateId:
        item.confirmable && this.geoConfig.resultStorageEnabled
          ? signCandidate(
              {
                v: 1,
                target,
                id,
                userId: user.id,
                fingerprint: proposed.fingerprint,
                lat: round6(item.place.lat),
                lon: round6(item.place.lon),
                level: item.level,
                confidence: item.place.confidence,
                provider: this.geocoding.providerName,
                issuedAt: now,
                expiresAt: now + CANDIDATE_TTL_MS,
              },
              this.secret,
            )
          : null,
      confirmable: item.confirmable,
      latitude: round6(item.place.lat),
      longitude: round6(item.place.lon),
      matchLevel: item.level,
      confidence: item.place.confidence,
      label: item.place.formatted,
      checks: item.checks,
    }));
    const start = confirmable[0] ?? usable[0] ?? null;

    this.logger.log(
      `geocode search target=${target} id=${id} outcome=${outcome} results=${places.length} usable=${usable.length} confirmable=${confirmable.length} queries=${queries}`,
    );

    return {
      outcome,
      code,
      manualPinRecommended: outcome !== 'MATCHED',
      addressFingerprint: proposed.fingerprint,
      standardAddress: proposed.address,
      // Where to open the map. Never a confirmed location by itself.
      mapStart: start
        ? {
            latitude: round6(start.place.lat),
            longitude: round6(start.place.lon),
            matchLevel: start.level,
          }
        : null,
      candidates,
      candidateExpiresInSeconds: CANDIDATE_TTL_MS / 1000,
      // false: provider coordinates may not be stored (Paket 1 §5), so no
      // candidateId is issued and the user places the pin on the map.
      candidateStorage: this.geoConfig.resultStorageEnabled,
      provider: this.geocoding.providerName,
      attribution: PROVIDER_ATTRIBUTION,
    };
  }

  private analyse(places: ProviderPlace[], proposed: Proposed) {
    return places.map((place) =>
      analysePlace(place, proposed.names, proposed.kind, proposed.buildingNo),
    );
  }

  // --------------------------------------------------------- reverse / ac

  async reverse(
    user: AuthUser,
    latitude: number,
    longitude: number,
    ids: CatalogIds,
  ) {
    this.geocoding.assertUserRate(user.id, 'search');
    const point = parseCoordinates(latitude, longitude);
    const names = await this.catalogNames(ids);
    const boundary = await checkTurkeyBoundary(this.prisma, point);
    if (boundary.status === 'OUTSIDE')
      throw new GeoException('LOCATION_OUTSIDE_TURKEY');
    if (boundary.status === 'UNAVAILABLE')
      throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE');
    const [place] = await this.geocoding.reverse(
      point.latitude,
      point.longitude,
    );
    if (place?.countryCode && place.countryCode !== 'tr') {
      throw new GeoException('LOCATION_OUTSIDE_TURKEY');
    }
    if (boundary.status !== 'INSIDE' && place?.countryCode !== 'tr') {
      throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE');
    }
    return {
      latitude: point.latitude,
      longitude: point.longitude,
      boundary: boundary.status,
      place: place ? presentPlace(place) : null,
      checks: place && names ? adminChecks(place, names) : null,
      provider: this.geocoding.providerName,
      attribution: PROVIDER_ATTRIBUTION,
    };
  }

  async autocomplete(user: AuthUser, text: string, ids: CatalogIds, limit = 5) {
    this.geocoding.assertUserRate(user.id, 'autocomplete');
    const names = await this.catalogNames(ids, true);
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 3)
      throw new BadRequestException('text must be at least 3 characters');
    // Scope goes into the text (FAZ 5.1 strategy B): no extra geocoding call
    // to find a scope point; results outside the scope are dropped after.
    const scoped = [
      cleaned,
      names?.neighborhood,
      names?.district,
      names?.province,
    ]
      .filter(Boolean)
      .join(', ');
    const places = await this.geocoding.autocomplete({
      text: scoped,
      limit: 5,
    });
    const items = places
      .filter((place) => place.countryCode === 'tr')
      .filter((place) => {
        if (!names) return true;
        const checks = adminChecks(place, names);
        return checks.province !== 'MISMATCH' && checks.district !== 'MISMATCH';
      })
      .slice(0, limit)
      .map(presentPlace);
    return {
      items,
      provider: this.geocoding.providerName,
      attribution: PROVIDER_ATTRIBUTION,
    };
  }

  private async catalogNames(
    ids: CatalogIds,
    allowPartial = false,
  ): Promise<CatalogNames | null> {
    const { cityId, districtId, neighborhoodId } = ids;
    if (!cityId && !districtId && !neighborhoodId) return null;
    if (cityId && districtId && neighborhoodId) {
      const catalog = await assertCatalogLocation(
        this.prisma,
        cityId,
        districtId,
        neighborhoodId,
      );
      return {
        province: catalog.city,
        district: catalog.district,
        neighborhood: catalog.neighborhood,
      };
    }
    if (!allowPartial) {
      throw new BadRequestException(
        'cityId, districtId and neighborhoodId must be sent together',
      );
    }
    if (neighborhoodId) {
      throw new BadRequestException(
        'neighborhoodId needs cityId and districtId',
      );
    }
    if (districtId) {
      const district = await this.prisma.district.findFirst({
        where: {
          id: districtId,
          sourceId: { not: null },
          ...(cityId ? { cityId } : {}),
        },
        select: { name: true, city: { select: { name: true } } },
      });
      if (!district || !cityId)
        throw new BadRequestException('Invalid location');
      return {
        province: district.city.name,
        district: district.name,
        neighborhood: '',
      };
    }
    const city = await this.prisma.city.findFirst({
      where: { id: cityId, sourceId: { not: null } },
      select: { name: true },
    });
    if (!city) throw new BadRequestException('Invalid location');
    return { province: city.name, district: '', neighborhood: '' };
  }

  // --------------------------------------------------------------- confirm

  // Validates a candidate or manual pin before the transaction (provider
  // calls never run while a row is locked).
  async prepareConfirmation(
    user: AuthUser,
    target: LocationTarget,
    id: string,
    dto: UpdateLocationDto,
  ) {
    const manual = dto.latitude !== undefined || dto.longitude !== undefined;
    if (manual === (dto.candidateId !== undefined)) {
      throw new BadRequestException(
        'Send either candidateId or latitude and longitude',
      );
    }

    if (dto.candidateId !== undefined) {
      if (!this.geoConfig.resultStorageEnabled) {
        throw new GeoException('PROVIDER_RESULT_STORAGE_DISABLED');
      }
      const payload = readCandidate(dto.candidateId, this.secret);
      if (
        !payload ||
        payload.target !== target ||
        payload.id !== id ||
        payload.userId !== user.id
      ) {
        throw new GeoException('INVALID_CANDIDATE');
      }
      const point = parseCoordinates(payload.lat, payload.lon);
      const boundary = await checkTurkeyBoundary(this.prisma, point);
      if (boundary.status === 'OUTSIDE')
        throw new GeoException('LOCATION_OUTSIDE_TURKEY');
      if (boundary.status === 'UNAVAILABLE')
        throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE');
      const owned = await this.loadOwnedRow(this.prisma, user, target, id);
      const candidateCity = dto.address?.cityId ?? owned.cityId ?? null;
      const candidateDistrict =
        dto.address?.districtId ?? owned.districtId ?? null;
      assertAdminArea(
        await checkAdminArea(
          this.prisma,
          point,
          candidateCity,
          candidateDistrict,
        ),
        candidateCity,
        candidateDistrict,
      );
      return {
        point,
        fingerprint: payload.fingerprint,
        source: LocationSource.GEOCODER_CONFIRMED,
        provider: payload.provider,
        level: payload.level,
        confidence: payload.confidence,
        geocodedAt: new Date(payload.issuedAt),
        check: null as ManualPinCheck | null,
      };
    }

    const point = parseCoordinates(dto.latitude, dto.longitude);
    const check = await this.checkManualPin(
      user,
      target,
      id,
      point,
      dto.address,
    );
    return {
      point,
      fingerprint: null as string | null,
      source: LocationSource.MANUAL_PIN,
      provider: null as string | null,
      level: null as GeocodeMatchLevel | null,
      confidence: null as number | null,
      geocodedAt: null as Date | null,
      check,
    };
  }

  private async checkManualPin(
    user: AuthUser,
    target: LocationTarget,
    id: string,
    point: Coordinates,
    address?: LocationAddressDto,
  ): Promise<ManualPinCheck> {
    const boundary = await checkTurkeyBoundary(this.prisma, point);
    if (boundary.status === 'OUTSIDE')
      throw new GeoException('LOCATION_OUTSIDE_TURKEY');
    // No boundary data: the provider's country code alone is not enough.
    if (boundary.status === 'UNAVAILABLE')
      throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE');

    // Catalog names of the address the location will belong to. Read without
    // a lock; the transaction re-checks the fingerprint.
    const row = await this.loadOwnedRow(this.prisma, user, target, id);
    const cityId = address?.cityId ?? row.cityId;
    const districtId = address?.districtId ?? row.districtId;
    const neighborhoodId = address?.neighborhoodId ?? row.neighborhoodId;
    const names =
      cityId && districtId && neighborhoodId
        ? await this.catalogNames({ cityId, districtId, neighborhoodId })
        : null;

    // Own polygons first: no provider call is needed to reject a pin in the
    // wrong province or district.
    const area = await checkAdminArea(
      this.prisma,
      point,
      cityId ?? null,
      districtId ?? null,
    );
    assertAdminArea(area, cityId ?? null, districtId ?? null);
    const polygonProvince = area.province === 'MATCH';
    const polygonDistrict = area.district === 'MATCH';

    let place: ProviderPlace | null = null;
    let reverseFailed = false;
    if (this.geocoding.available) {
      try {
        this.geocoding.assertUserRate(user.id, 'search');
        [place = null] = await this.geocoding.reverse(
          point.latitude,
          point.longitude,
        );
      } catch (error) {
        if (!(error instanceof GeoException)) throw error;
        reverseFailed = true;
      }
    } else {
      reverseFailed = true;
    }

    if (place?.countryCode && place.countryCode !== 'tr') {
      throw new GeoException('LOCATION_OUTSIDE_TURKEY');
    }
    if (boundary.status !== 'INSIDE' && place?.countryCode !== 'tr') {
      // Coast / border point without a second signal.
      throw new GeoException('LOCATION_VALIDATION_UNAVAILABLE');
    }

    const boundaryStatus =
      boundary.status === 'INSIDE'
        ? ('INSIDE' as const)
        : ('UNCERTAIN' as const);
    if (!place || !names || reverseFailed) {
      return {
        boundary: boundaryStatus,
        addressCheck:
          polygonProvince && polygonDistrict ? 'MATCH' : 'UNVERIFIED',
        neighborhood: 'UNVERIFIED',
        province: area.province,
        district: area.district,
      };
    }
    const checks = adminChecks(place, names);
    // The provider's admin names are a second signal; where our own polygon
    // already confirms the level, a provider disagreement does not reject.
    const provinceMismatch = checks.province === 'MISMATCH' && !polygonProvince;
    const districtMismatch = checks.district === 'MISMATCH' && !polygonDistrict;
    if (provinceMismatch || districtMismatch) {
      throw new GeoException('ADDRESS_MISMATCH', {
        checks: { province: checks.province, district: checks.district },
      });
    }
    const provinceOk = polygonProvince || checks.province === 'MATCH';
    const districtOk = polygonDistrict || checks.district === 'MATCH';
    return {
      boundary: boundaryStatus,
      addressCheck: provinceOk && districtOk ? 'MATCH' : 'PARTIAL',
      neighborhood: checks.neighborhood,
      province: area.province,
      district: area.district,
    };
  }

  // Runs inside the caller's transaction after the row was locked and
  // ownership checked. Applies an optional address change and the location
  // in one update.
  async applyConfirmation(
    tx: Tx,
    target: LocationTarget,
    id: string,
    dto: UpdateLocationDto,
    prepared: Awaited<ReturnType<LocationService['prepareConfirmation']>>,
  ) {
    const row = await this.loadRow(tx, target, id);
    if ((row.addressFingerprint ?? null) !== (dto.addressFingerprint ?? null)) {
      throw new GeoException('STALE_ADDRESS_FINGERPRINT');
    }
    const proposed = await this.propose(tx, target, row, dto.address);
    if (
      prepared.fingerprint !== null &&
      prepared.fingerprint !== proposed.fingerprint
    ) {
      throw new GeoException('STALE_ADDRESS_FINGERPRINT');
    }

    const data = {
      ...proposed.data,
      latitude: prepared.point.latitude.toFixed(6),
      longitude: prepared.point.longitude.toFixed(6),
      locationStatus: LocationStatus.CONFIRMED,
      locationSource: prepared.source,
      geocodeProvider: prepared.provider,
      geocodeMatchLevel: prepared.level,
      geocodeConfidence:
        prepared.confidence === null
          ? null
          : Math.min(1, Math.max(0, prepared.confidence)).toFixed(3),
      geocodedAt: prepared.geocodedAt,
      locationConfirmedAt: new Date(),
      confirmedAddressFingerprint: proposed.fingerprint,
    };
    if (target === 'property') {
      await tx.property.update({
        where: { id },
        data: data,
      });
    } else {
      delete (data as Record<string, unknown>).siteHasMultipleBlocks;
      await tx.project.update({
        where: { id },
        data: data,
      });
    }
    this.logger.log(
      `location confirmed target=${target} id=${id} source=${prepared.source} level=${prepared.level ?? 'NONE'}`,
    );
    return prepared.check;
  }

  // ------------------------------------------------------------- helpers

  // The structured address the record will have after `address` is applied.
  // Must be complete and catalog-valid; legacy free-text records need a
  // structured address first.
  private async propose(
    db: Db,
    target: LocationTarget,
    row: TargetRow,
    address?: LocationAddressDto,
  ): Promise<Proposed> {
    const dto = (address ?? {}) as Record<string, unknown>;
    if (target === 'project') {
      for (const field of ADDRESS_ONLY_FOR_PROPERTY) {
        if (dto[field] !== undefined)
          throw new BadRequestException(
            `${field} is not allowed for this address`,
          );
      }
    }
    const ids = [dto.cityId, dto.districtId, dto.neighborhoodId];
    const given = ids.filter((value) => value !== undefined).length;
    if (given > 0 && given < 3) {
      throw new BadRequestException('Location fields must be updated together');
    }
    const location = {
      cityId: (dto.cityId as string | undefined) ?? row.cityId,
      districtId: (dto.districtId as string | undefined) ?? row.districtId,
      neighborhoodId:
        (dto.neighborhoodId as string | undefined) ?? row.neighborhoodId,
    };
    const input = pickStructuredInput(target, dto);
    const inSite = typeof dto.inSite === 'boolean' ? dto.inSite : row.inSite;
    if (!row.addressKind && !input.addressKind) {
      throw new GeoException('STRUCTURED_ADDRESS_REQUIRED');
    }
    const resolved = await resolveStructuredAddress(db, {
      target,
      current: row,
      input,
      addressGiven: false,
      location,
      // Always recompute so the result is validated as a complete address.
      contextChanged: true,
      propertyType: target === 'property' ? row.propertyType : null,
      inSite: target === 'property' ? inSite : false,
      projectBlockCount:
        target === 'property' ? await blockCount(db, row.projectId) : null,
      requireComplete: true,
    });
    if (
      !resolved?.addressFingerprint ||
      !location.cityId ||
      !location.districtId ||
      !location.neighborhoodId
    ) {
      throw new GeoException('STRUCTURED_ADDRESS_REQUIRED');
    }
    const catalog = await assertCatalogLocation(
      db,
      location.cityId,
      location.districtId,
      location.neighborhoodId,
    );
    const data: Record<string, unknown> = { ...resolved };
    if (given === 3) Object.assign(data, location);
    if (target === 'property' && inSite !== row.inSite) data.inSite = inSite;
    const value = (key: string) =>
      (resolved[key] as string | null | undefined) ?? null;
    const kind = resolved.addressKind as AddressKind;
    return {
      data,
      fingerprint: resolved.addressFingerprint as string,
      address: resolved.address as string,
      kind,
      names: {
        province: catalog.city,
        district: catalog.district,
        neighborhood: catalog.neighborhood,
      },
      buildingNo: kind === AddressKind.BUILDING ? value('buildingNo') : null,
      query: {
        street: value('street'),
        housenumber: value('buildingNo'),
        name: value('buildingName') ?? value('siteName'),
        postcode: value('postalCode'),
        district: catalog.district,
        province: catalog.city,
        text: resolved.address as string,
      },
    };
  }

  private async loadRow(
    db: Db,
    target: LocationTarget,
    id: string,
  ): Promise<TargetRow> {
    if (target === 'property') {
      const row = await db.property.findFirst({
        where: { id, deletedAt: null },
        select: {
          id: true,
          cityId: true,
          districtId: true,
          neighborhoodId: true,
          propertyType: true,
          inSite: true,
          projectId: true,
          ...structuredAddressSelect,
        },
      });
      if (!row) throw new NotFoundException('Property not found');
      return row;
    }
    const row = await db.project.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        cityId: true,
        districtId: true,
        neighborhoodId: true,
        ...projectStructuredAddressSelect,
      },
    });
    if (!row) throw new NotFoundException('Project not found');
    return {
      ...row,
      propertyType: null,
      inSite: false,
      projectId: null,
    };
  }

  // Ownership for read-only steps (search, manual pin pre-check). The
  // confirmation itself is authorised again under row locks by the owning
  // service. Admins do not geocode on behalf of owners in Paket 1.
  private async loadOwnedRow(
    db: Db,
    user: AuthUser,
    target: LocationTarget,
    id: string,
  ) {
    let owned = false;
    if (target === 'project') {
      if (
        user.role === Role.CONTRACTOR ||
        user.role === Role.CONSTRUCTION_COMPANY
      ) {
        owned = !!(await db.project.findFirst({
          where: { id, deletedAt: null, developerProfile: { userId: user.id } },
          select: { id: true },
        }));
      }
    } else {
      const where: Prisma.PropertyWhereInput | null =
        user.role === Role.AGENT
          ? { agentProfile: { userId: user.id } }
          : user.role === Role.USER
            ? { ownerUserId: user.id }
            : user.role === Role.CONTRACTOR ||
                user.role === Role.CONSTRUCTION_COMPANY
              ? { developerProfile: { userId: user.id } }
              : null;
      if (where) {
        owned = !!(await db.property.findFirst({
          where: { id, deletedAt: null, ...where },
          select: { id: true },
        }));
      }
    }
    if (!owned) {
      throw new NotFoundException(
        target === 'project' ? 'Project not found' : 'Property not found',
      );
    }
    return this.loadRow(db, target, id);
  }

  get cacheEnabled() {
    return this.geoConfig.cacheEnabled;
  }
}

export type CatalogIds = {
  cityId?: string;
  districtId?: string;
  neighborhoodId?: string;
};

async function blockCount(db: Db, projectId: string | null) {
  if (!projectId) return null;
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { blockCount: true },
  });
  return project?.blockCount ?? null;
}

function toCoordinates(place: { lat: number; lon: number }): Coordinates {
  return { latitude: place.lat, longitude: place.lon };
}

function round6(value: number) {
  return Math.round(value * 1e6) / 1e6;
}

function dedupe(places: ProviderPlace[]) {
  const seen = new Set<string>();
  return places.filter((place) => {
    const key = `${place.lat.toFixed(5)},${place.lon.toFixed(5)},${place.housenumber ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function presentPlace(place: ProviderPlace) {
  return {
    label: place.formatted,
    resultType: place.resultType,
    street: place.street,
    housenumber: place.housenumber,
    neighborhood: place.suburb ?? place.quarter ?? place.village,
    district: place.city !== place.county ? place.city : place.district,
    province: place.county,
    postcode: place.postcode,
    latitude: round6(place.lat),
    longitude: round6(place.lon),
  };
}
