import {
  activationDecision,
  evChargingSyncEnabled,
  parseEpdkPayload,
  personLike,
  quotaAllows,
  UNPARAMETERIZED_MIN_INTERVAL_MS,
} from '../ev-charging/epdk-charging.parser';
import { EvChargingSyncService } from '../ev-charging/ev-charging-sync.service';
import {
  DEMOGRAPHICS_LEVEL,
  type DistrictDemographicRow,
  presentDistrictDemographics,
} from '../demographics/demographics.service';
import {
  BOUNDARY_TOLERANCE_M,
  matchNeighborhood,
  RADII_M,
  unavailableCategories,
} from './access-presentation';
import {
  evChargingPublicationAllowed,
  type InformationalRow,
  presentInformationalServices,
} from './informational-services';
import { ALGORITHM_VERSION, SERVICE_TYPES } from './service-access-scoring';

// Test girdileri yapaydır (birim testi); gerçek EPDK kaydı içermez.
const station = (over: Record<string, unknown> = {}) => ({
  sarjIstasyonuNo: 'T-1',
  sarjIstasyonuAdi: 'Test İstasyonu',
  hizmetSekli: 'HALKA_ACIK',
  yesilSarjIstasyonuMu: 'EVET',
  sarjIstasyonuIsletmecisi: 'ÖRNEK ENERJİ A.Ş.',
  sarjAgiIsletmecisiUnvan: 'ÖRNEK ENERJİ A.Ş.',
  sarjAgiIsletmecisiLisansNo: 'ŞH/0000-0/00000',
  marka: 'Örnek',
  adres: 'Test Mahallesi Deneme Cad. No:1 Selçuklu / KONYA',
  enlem: 37.912345,
  boylam: 32.512345,
  soketler: [
    { soketNo: 'S-1', soketTipi: 'AC', soketTuru: 'AC_TYPE2', soketGucu: '22' },
    { soketNo: 'S-2', soketTipi: 'DC', soketTuru: 'DC_CCS', soketGucu: '120' },
  ],
  ...over,
});

describe('Aşama 2 — EPDK şarj ayrıştırıcı', () => {
  it('istasyon ve soketleri ayrı modeller', () => {
    const r = parseEpdkPayload({ data: [station()] });
    expect(r.ok).toBe(true);
    expect(r.stations).toHaveLength(1);
    expect(r.sockets).toHaveLength(2);
    expect(r.stations[0]).toMatchObject({
      access: 'public',
      socketCount: 2,
      dcSocketCount: 1,
      acSocketCount: 1,
      maxSocketKw: 120,
      greenCharging: true,
      addressProvince: 'KONYA',
    });
  });

  it('bozuk veya boş yanıtı etkinleştirmeye uygun saymaz', () => {
    expect(parseEpdkPayload(null).ok).toBe(false);
    expect(parseEpdkPayload({ data: 'x' }).error).toBe(
      'PAYLOAD_DATA_NOT_ARRAY',
    );
    expect(parseEpdkPayload({ data: [] }).error).toBe('PAYLOAD_EMPTY');
  });

  it('koordinat üretmez: eksik/Türkiye dışı koordinatlı kaydı dışlar', () => {
    const r = parseEpdkPayload({
      data: [
        station({ sarjIstasyonuNo: 'A', enlem: null }),
        station({ sarjIstasyonuNo: 'B', enlem: 51.5, boylam: -0.1 }),
        station({ sarjIstasyonuNo: 'C', soketler: [] }),
      ],
    });
    expect(r.stations.map((s) => s.stationNo)).toEqual(['C']);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      'COORDINATE_MISSING',
      'COORDINATE_OUTSIDE_TURKEY',
    ]);
    expect(r.stations[0].qualityFlags).toContain('NO_VALID_SOCKETS');
  });

  it('gerçek kişi olabilecek işletmeci adını saklamaz', () => {
    expect(personLike('AHMET YILMAZ')).toBe(true);
    expect(personLike('ÖRNEK ENERJİ A.Ş.')).toBe(false);
    const r = parseEpdkPayload({
      data: [
        station({
          sarjAgiIsletmecisiUnvan: 'AYŞE KAYA',
          sarjIstasyonuIsletmecisi: 'AYŞE KAYA',
        }),
      ],
    });
    expect(r.stations[0].networkOperator).toBeNull();
    expect(JSON.stringify(r)).not.toContain('AYŞE KAYA');
    expect(r.stations[0].qualityFlags).toContain(
      'OPERATOR_POSSIBLY_NATURAL_PERSON_REDACTED',
    );
  });

  it('aynı koordinat, düşük hassasiyet ve yinelenen numaraları işaretler', () => {
    const r = parseEpdkPayload({
      data: [
        station({ sarjIstasyonuNo: 'A', enlem: 37.912, boylam: 32.512 }),
        station({
          sarjIstasyonuNo: 'B',
          enlem: 37.912,
          boylam: 32.512,
          soketler: [
            {
              soketNo: 'S-9',
              soketTipi: 'AC',
              soketTuru: 'AC_TYPE2',
              soketGucu: '22',
            },
          ],
        }),
        station({ sarjIstasyonuNo: 'A' }),
      ],
    });
    expect(r.rejected).toEqual([
      { stationNo: 'A', reason: 'DUPLICATE_STATION_NO' },
    ]);
    for (const s of r.stations) {
      expect(s.qualityFlags).toContain('SAME_POINT_AS_OTHER_STATION');
      expect(s.qualityFlags).toContain('LOW_COORD_PRECISION_LE_3_DECIMALS');
    }
  });

  it('özel istasyonu "private" olarak işaretler', () => {
    const r = parseEpdkPayload({ data: [station({ hizmetSekli: 'OZEL' })] });
    expect(r.stations[0].access).toBe('private');
  });
});

describe('Aşama 2 — EPDK kota ve etkinleştirme kuralları', () => {
  it('parametresiz sorgu kotasını aşmaz (≥ 1 saat)', () => {
    const t0 = new Date('2026-12-21T10:00:00Z');
    expect(UNPARAMETERIZED_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(3_600_000);
    expect(quotaAllows(null, t0).allowed).toBe(true);
    expect(quotaAllows(t0, new Date('2026-12-21T10:59:00Z')).allowed).toBe(
      false,
    );
    expect(quotaAllows(t0, new Date('2026-12-21T11:06:00Z')).allowed).toBe(
      true,
    );
  });

  it('boş veya ani düşüşlü yanıtta son geçerli kümeyi korur', () => {
    expect(activationDecision(0, 360, 'a', null)).toBe('REJECTED');
    expect(activationDecision(100, 360, 'a', null)).toBe('REJECTED');
    expect(activationDecision(355, 360, 'a', 'a')).toBe('UNCHANGED');
    expect(activationDecision(362, 360, 'b', 'a')).toBe('ACTIVATE');
  });

  it('senkron varsayılan olarak kapalıdır; istek atmaz ve yazmaz', async () => {
    expect(evChargingSyncEnabled({})).toBe(false);
    const prev = process.env.EV_CHARGING_SYNC_ENABLED;
    delete process.env.EV_CHARGING_SYNC_ENABLED;
    const prisma = {
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn(),
      $transaction: jest.fn(),
    };
    const svc = new EvChargingSyncService(prisma as never);
    svc.fetchPayload = jest.fn();
    await expect(svc.sync()).resolves.toEqual({
      status: 'DISABLED',
      runId: null,
    });
    expect(svc.fetchPayload).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    if (prev !== undefined) process.env.EV_CHARGING_SYNC_ENABLED = prev;
  });

  it('kota dolmamışsa istek atmaz; HTTP hatası/bozuk yanıtta etkinleştirmez', async () => {
    const prev = process.env.EV_CHARGING_SYNC_ENABLED;
    process.env.EV_CHARGING_SYNC_ENABLED = 'true';
    try {
      const now = new Date('2026-12-21T10:30:00Z');
      const mk = (lastAt: Date | null) => {
        const prisma = {
          $queryRaw: jest
            .fn()
            .mockResolvedValueOnce([{ at: lastAt }])
            .mockResolvedValue([{ id: 'run-1' }]),
          $executeRaw: jest.fn().mockResolvedValue(1),
          $transaction: jest.fn(),
        };
        const svc = new EvChargingSyncService(prisma as never);
        return { prisma, svc };
      };
      const a = mk(new Date('2026-12-21T10:00:00Z'));
      a.svc.fetchPayload = jest.fn();
      expect((await a.svc.sync(now)).status).toBe('SKIPPED_QUOTA');
      expect(a.svc.fetchPayload).not.toHaveBeenCalled();

      const b = mk(null);
      b.svc.fetchPayload = jest
        .fn()
        .mockResolvedValue({ httpStatus: 429, body: '' });
      expect((await b.svc.sync(now)).status).toBe('FAILED');
      expect(b.svc.fetchPayload).toHaveBeenCalledTimes(1); // yeniden deneme yok
      expect(b.prisma.$transaction).not.toHaveBeenCalled();

      const c = mk(null);
      c.svc.fetchPayload = jest
        .fn()
        .mockResolvedValue({ httpStatus: 200, body: '{"data":[]}' });
      expect((await c.svc.sync(now)).status).toBe('REJECTED');
      expect(c.prisma.$transaction).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env.EV_CHARGING_SYNC_ENABLED;
      else process.env.EV_CHARGING_SYNC_ENABLED = prev;
    }
  });
});

describe('Aşama 2 — bilgi amaçlı yakın hizmetler', () => {
  const rows: InformationalRow[] = [
    {
      serviceType: 'fuel_station',
      nearestId: 'f1',
      nearestName: '',
      nearestLongitude: 32.5,
      nearestLatitude: 37.9,
      nearestDistanceM: 812.34,
      nearestSource: 'YUVA_MAHALLE_ENDEKSI_A1_CANONICAL',
      nearestDetails: { qualityFlags: ['NAME_MISSING'] },
      counts: {
        '500': { items: 0, locations: 0 },
        '1000': { items: 2, locations: 2 },
        '2000': { items: 5, locations: 4 },
      },
    },
    {
      serviceType: 'ev_charging_public',
      nearestId: 'e1',
      nearestName: 'Şarj',
      nearestLongitude: 32.5,
      nearestLatitude: 37.9,
      nearestDistanceM: 300,
      nearestSource: 'EPDK_API_SARJ_ISTASYONLARI',
      nearestDetails: {
        brand: 'B',
        socketCount: 2,
        dcSocketCount: 1,
        acSocketCount: 1,
        maxSocketKw: 120,
      },
      counts: {
        '500': { items: 1, locations: 1 },
        '1000': { items: 1, locations: 1 },
        '2000': { items: 1, locations: 1 },
      },
    },
  ];

  it('endekse katılmaz; adı olmayan kayda ad üretmez; yarıçaplar değişmez', () => {
    expect(RADII_M).toEqual([500, 1000, 2000]);
    const out = presentInformationalServices(rows, RADII_M, {});
    expect(out.map((s) => s.serviceType)).toEqual([
      'fuel_station',
      'ev_charging_public',
      'worship_place',
    ]);
    for (const s of out) expect(s.includedInIndex).toBe(false);
    expect(out[0].nearest).toMatchObject({ name: null, distanceM: 812.3 });
    expect(out[0].radiusCounts).toEqual([
      { radiusM: 500, items: 0, locations: 0 },
      { radiusM: 1000, items: 2, locations: 2 },
      { radiusM: 2000, items: 5, locations: 4 },
    ]);
    expect(out[2]).toMatchObject({
      status: 'NONE_WITHIN_RANGE',
      nearest: null,
    });
  });

  it('EPDK yayın izni yokken şarj verisini göstermez', () => {
    expect(evChargingPublicationAllowed({})).toBe(false);
    const hidden = presentInformationalServices(rows, RADII_M, {})[1];
    expect(hidden).toMatchObject({
      status: 'NOT_PUBLISHED',
      nearest: null,
      radiusCounts: [],
    });
    const shown = presentInformationalServices(rows, RADII_M, {
      EV_CHARGING_PUBLICATION_APPROVED: 'true',
    })[1];
    expect(shown.nearest).toMatchObject({
      charging: { dcSocketCount: 1, acSocketCount: 1, maxSocketKw: 120 },
    });
  });

  // Aşama 3 onayı: akaryakıt (Ulaşım, 3 km) ve ibadet yeri (Eğitim, 400 m)
  // v2'de puanlanır; EV şarj ve OSM 'worship' türü endeks dışında kalır.
  it('v2: akaryakıt ve ibadet yeri puanlanır, EV şarj puanlanmaz', () => {
    expect(ALGORITHM_VERSION).toBe('yuva-nbh-access-v2');
    expect(SERVICE_TYPES).toHaveLength(16);
    const byType = new Map(SERVICE_TYPES.map((s) => [s.type, s]));
    expect(byType.get('fuel_station')).toMatchObject({
      category: 'TRANSPORT',
      thresholdM: 3000,
      basis: 'YUVA',
    });
    expect(byType.get('worship_place')).toMatchObject({
      category: 'EDUCATION_SOCIAL',
      thresholdM: 400,
      basis: 'YUVA',
    });
    for (const t of ['ev_charging_public', 'worship']) {
      expect(byType.has(t)).toBe(false);
    }
  });
});

describe('Aşama 2 — ilçe düzeyi demografi', () => {
  const row = (
    metricKey: string,
    value: number,
    extra: Partial<DistrictDemographicRow> = {},
  ): DistrictDemographicRow => ({
    metricKey,
    dimensionKey: '',
    value,
    unit: 'kişi',
    periodYear: 2025,
    universe: null,
    denominatorMetric: null,
    validationStatus: 'VERIFIED',
    notes: null,
    ...extra,
  });

  it('düzeyi İLÇE olarak bildirir ve puanlamada kullanılmaz', () => {
    const out = presentDistrictDemographics(
      { id: 'd1', name: 'Selçuklu' },
      [
        row('population_total', 1000),
        row('population_male_share', 0.5, {
          unit: 'oran',
          denominatorMetric: 'population_total',
        }),
        row('education_population_6plus', 900, {
          validationStatus: 'UNEXPLAINED_DIFFERENCE',
          universe: '6+',
        }),
        row('population_by_age5', 50, { dimensionKey: '0-4' }),
      ],
      { sourceKey: 'TUIK_MEDAS_2025_ILCE', name: 'TÜİK', license: null },
    );
    expect(DEMOGRAPHICS_LEVEL).toBe('DISTRICT');
    expect(out).toMatchObject({
      geographicLevel: 'DISTRICT',
      informationalOnly: true,
      usedInScoring: false,
      periodYear: 2025,
      foreignPopulation: { status: 'NOT_ACTIVATED' },
    });
    expect(out.population.maleShare).toMatchObject({
      denominator: 'population_total',
    });
    expect(out.population.byAge5).toEqual([{ key: '0-4', value: 50 }]);
    expect(out.education.validationStatus).toBe('UNEXPLAINED_DIFFERENCE');
    expect(out.education.validationNote).toBeTruthy();
  });

  it('veri yoksa değer üretmez', () => {
    const out = presentDistrictDemographics({ id: 'd', name: 'X' }, [], null);
    expect(out.status).toBe('DATA_UNAVAILABLE');
    expect(out.population.total).toBeNull();
  });
});

describe('Aşama 2 — Çevresel Riskler kapsam dışı (geriye uyumlu)', () => {
  it('alan aynı biçimde korunur, kapsam dışı olarak işaretlenir', () => {
    const u = unavailableCategories();
    expect(u.environmentalRisks.status).toBe('DATA_UNAVAILABLE');
    expect(typeof u.environmentalRisks.reason).toBe('string');
    expect(u.environmentalRisks).toMatchObject({
      inScope: false,
      deprecated: true,
    });
    expect(u.demographics.districtLevel).toMatchObject({
      geographicLevel: 'DISTRICT',
      usedInScoring: false,
    });
  });
});

describe('Aşama 2 — adres/koordinat uyuşmazlığı mekanizması değişmedi', () => {
  const pilot = { cityName: 'Konya', districtName: 'Meram' };
  const ctx = (catalogDistanceM: number | null, sameId = false) => ({
    covering: [
      { id: 'own', name: 'Feritpaşa', boundaryDistanceM: 40, ...pilot },
    ],
    catalog: {
      id: sameId ? 'own' : 'cat',
      name: 'Fatih',
      distanceM: catalogDistanceM,
      ...pilot,
    },
  });

  it('25 m toleransı korunur', () => {
    expect(BOUNDARY_TOLERANCE_M).toBe(25);
    expect(matchNeighborhood(ctx(25) as never)).toBe('BOUNDARY_AMBIGUOUS');
    expect(matchNeighborhood(ctx(25.01) as never)).toBe('MISMATCH');
  });

  it('Feritpaşa/Fatih örneği (KBB 2024 sınırında 34,1 m) MISMATCH kalır', () => {
    expect(matchNeighborhood(ctx(34.1) as never)).toBe('MISMATCH');
    expect(matchNeighborhood(ctx(0, true) as never)).toBe('MATCH');
  });
});
