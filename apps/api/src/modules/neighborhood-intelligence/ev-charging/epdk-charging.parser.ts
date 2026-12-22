/**
 * Mahalle Endeksi / Aşama 2 — EPDK Şarj İstasyonları web servisi yanıtının
 * ayrıştırılması ve doğrulanması (saf fonksiyonlar; ağ ve veri tabanı yok).
 *
 * Kaynak: GET https://apigateway.epdk.gov.tr/sarjIstasyonlari/ (gövde "{}").
 * Kota (Aşama 1'de gözlendi, 429 ERR-227): parametresiz sorgu saatte 1,
 * parametreli sorgu dakikada 1. Kota AŞILMAZ, yeniden deneme yapılmaz.
 *
 * - Koordinat üretilmez/düzeltilmez; geçersiz koordinatlı kayıt dışlanır.
 * - İstasyon ve soket ayrı modellenir (soket sayısı ≠ istasyon sayısı).
 * - Gerçek kişi olabilecek işletmeci adları saklanmaz (KVKK).
 * - Konya kapsamı veri tabanında il sınırı (ADM1 TR-42) ile belirlenir;
 *   adres metni yalnız kalite bayrağı üretir.
 */
export const EPDK_CHARGING_URL =
  'https://apigateway.epdk.gov.tr/sarjIstasyonlari/';
export const EPDK_SOURCE_KEY = 'EPDK_API_SARJ_ISTASYONLARI';
/** Parametresiz sorgu kotası: saatte 1 (güvenlik payı 5 dk). */
export const UNPARAMETERIZED_MIN_INTERVAL_MS = 65 * 60 * 1000;
/** Türkiye kaba kutusu: dışındaki koordinatlar geçersiz sayılır. */
const TR_BBOX = { minLat: 35.8, maxLat: 42.2, minLon: 25.6, maxLon: 44.9 };

const ORG =
  /ŞİRKET|A\.Ş|LTD|LİMİTED|ANONİM|KOOPERATİF|BELEDİYE|ÜNİVERSİTE|BAŞKANLIĞI|MÜDÜRLÜĞÜ|YÖNETİM|YÖNETİCİLİĞİ|SİTESİ|DERNEĞİ|VAKFI|HOLDİNG|SAN\.|TİC\./i;
/** Tüzel kişi kalıbı taşımayan işletmeci adı gerçek kişi olabilir. */
export const personLike = (s: string | null | undefined) => !!s && !ORG.test(s);

export type EpdkSocket = {
  soketNo: string;
  soketTipi: string;
  soketTuru: string;
  soketGucu: string | number;
};
export type EpdkStation = {
  sarjIstasyonuNo: string;
  sarjIstasyonuAdi?: string | null;
  hizmetSekli?: string | null;
  yesilSarjIstasyonuMu?: string | null;
  sarjIstasyonuIsletmecisi?: string | null;
  sarjAgiIsletmecisiUnvan?: string | null;
  sarjAgiIsletmecisiLisansNo?: string | null;
  marka?: string | null;
  adres?: string | null;
  enlem?: number | null;
  boylam?: number | null;
  soketler?: EpdkSocket[] | null;
};

export type ParsedSocket = {
  socketNo: string;
  stationNo: string;
  current: 'AC' | 'DC';
  socketType: string;
  powerKw: number | null;
};
export type ParsedStation = {
  stationNo: string;
  name: string | null;
  brand: string | null;
  networkOperator: string | null;
  networkLicenseNo: string | null;
  access: 'public' | 'private';
  serviceForm: string;
  greenCharging: boolean | null;
  address: string | null;
  addressProvince: string | null;
  addressDistrict: string | null;
  latitude: number;
  longitude: number;
  socketCount: number;
  dcSocketCount: number;
  acSocketCount: number;
  maxSocketKw: number | null;
  qualityFlags: string[];
};
export type RejectedStation = { stationNo: string | null; reason: string };
export type ParseResult = {
  ok: boolean;
  error: string | null;
  totalRows: number;
  stations: ParsedStation[];
  sockets: ParsedSocket[];
  rejected: RejectedStation[];
};

const decimals = (x: number) => {
  const s = String(x);
  return s.includes('.') ? s.split('.')[1].length : 0;
};
const up = (s: string | null | undefined) =>
  (s ?? '').toLocaleUpperCase('tr').replace(/\s+/g, ' ').trim();

export function parseAddressProvince(address: string | null | undefined) {
  const m = /^(.*?)\s*\/\s*([^/]+?)\s*$/.exec(address ?? '');
  if (!m) return { province: null, district: null };
  const district = /([A-Za-zÇĞİÖŞÜçğıöşü.]+)\s*$/.exec(m[1])?.[1] ?? null;
  return { province: up(m[2]) || null, district };
}

/**
 * Yanıtın tamamını doğrular. Yapı bozuksa ok=false döner ve HİÇBİR kayıt
 * etkinleştirilmemelidir (son geçerli veri korunur).
 */
export function parseEpdkPayload(payload: unknown): ParseResult {
  const fail = (error: string): ParseResult => ({
    ok: false,
    error,
    totalRows: 0,
    stations: [],
    sockets: [],
    rejected: [],
  });
  if (!payload || typeof payload !== 'object')
    return fail('PAYLOAD_NOT_OBJECT');
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return fail('PAYLOAD_DATA_NOT_ARRAY');
  if (!data.length) return fail('PAYLOAD_EMPTY');
  const stations: ParsedStation[] = [];
  const sockets: ParsedSocket[] = [];
  const rejected: RejectedStation[] = [];
  const seenStation = new Set<string>();
  const seenSocket = new Set<string>();
  const samePoint = new Map<string, string[]>();
  for (const raw of data as EpdkStation[]) {
    const no =
      raw && typeof raw.sarjIstasyonuNo === 'string'
        ? raw.sarjIstasyonuNo.trim()
        : '';
    if (!no) {
      rejected.push({ stationNo: null, reason: 'STATION_NO_MISSING' });
      continue;
    }
    if (seenStation.has(no)) {
      rejected.push({ stationNo: no, reason: 'DUPLICATE_STATION_NO' });
      continue;
    }
    const lat = raw.enlem;
    const lon = raw.boylam;
    if (
      typeof lat !== 'number' ||
      typeof lon !== 'number' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      rejected.push({ stationNo: no, reason: 'COORDINATE_MISSING' });
      continue;
    }
    if (
      lat < TR_BBOX.minLat ||
      lat > TR_BBOX.maxLat ||
      lon < TR_BBOX.minLon ||
      lon > TR_BBOX.maxLon
    ) {
      rejected.push({ stationNo: no, reason: 'COORDINATE_OUTSIDE_TURKEY' });
      continue;
    }
    const access =
      raw.hizmetSekli === 'HALKA_ACIK'
        ? 'public'
        : raw.hizmetSekli === 'OZEL'
          ? 'private'
          : null;
    if (!access) {
      rejected.push({ stationNo: no, reason: 'SERVICE_FORM_UNKNOWN' });
      continue;
    }
    seenStation.add(no);
    const flags: string[] = [];
    if (Math.min(decimals(lat), decimals(lon)) <= 3)
      flags.push('LOW_COORD_PRECISION_LE_3_DECIMALS');
    const redacted =
      personLike(raw.sarjAgiIsletmecisiUnvan) ||
      personLike(raw.sarjIstasyonuIsletmecisi);
    if (redacted) flags.push('OPERATOR_POSSIBLY_NATURAL_PERSON_REDACTED');
    const addr = parseAddressProvince(raw.adres);
    const own: ParsedSocket[] = [];
    for (const s of raw.soketler ?? []) {
      const sNo = typeof s?.soketNo === 'string' ? s.soketNo.trim() : '';
      if (!sNo || seenSocket.has(sNo)) {
        flags.push(
          sNo ? 'DUPLICATE_SOCKET_NO_SKIPPED' : 'SOCKET_NO_MISSING_SKIPPED',
        );
        continue;
      }
      if (s.soketTipi !== 'AC' && s.soketTipi !== 'DC') {
        flags.push('SOCKET_CURRENT_UNKNOWN_SKIPPED');
        continue;
      }
      seenSocket.add(sNo);
      const kw = /^\d+(\.\d+)?$/.test(String(s.soketGucu))
        ? Number(s.soketGucu)
        : null;
      if (kw === null) flags.push('SOCKET_POWER_NOT_NUMERIC');
      own.push({
        socketNo: sNo,
        stationNo: no,
        current: s.soketTipi,
        socketType: s.soketTuru,
        powerKw: kw,
      });
    }
    if (!own.length) flags.push('NO_VALID_SOCKETS');
    const key = `${lat},${lon}`;
    samePoint.set(key, [...(samePoint.get(key) ?? []), no]);
    sockets.push(...own);
    const kws = own
      .map((s) => s.powerKw)
      .filter((v): v is number => v !== null);
    stations.push({
      stationNo: no,
      name: raw.sarjIstasyonuAdi?.trim() || null,
      brand: raw.marka?.trim() || null,
      networkOperator: personLike(raw.sarjAgiIsletmecisiUnvan)
        ? null
        : raw.sarjAgiIsletmecisiUnvan?.trim() || null,
      networkLicenseNo: raw.sarjAgiIsletmecisiLisansNo?.trim() || null,
      access,
      serviceForm: raw.hizmetSekli as string,
      greenCharging:
        raw.yesilSarjIstasyonuMu === 'EVET'
          ? true
          : raw.yesilSarjIstasyonuMu === 'HAYIR'
            ? false
            : null,
      address: raw.adres?.trim() || null,
      addressProvince: addr.province,
      addressDistrict: addr.district,
      latitude: lat,
      longitude: lon,
      socketCount: own.length,
      dcSocketCount: own.filter((s) => s.current === 'DC').length,
      acSocketCount: own.filter((s) => s.current === 'AC').length,
      maxSocketKw: kws.length ? Math.max(...kws) : null,
      qualityFlags: flags,
    });
  }
  // Aynı koordinattaki istasyonlar işaretlenir; erişimde tek konum sayılır.
  for (const ids of samePoint.values()) {
    if (ids.length < 2) continue;
    for (const st of stations)
      if (ids.includes(st.stationNo))
        st.qualityFlags.push('SAME_POINT_AS_OTHER_STATION');
  }
  return {
    ok: true,
    error: null,
    totalRows: data.length,
    stations,
    sockets,
    rejected,
  };
}

/** Kota denetimi: son parametresiz istekten bu yana yeterli süre geçti mi? */
export function quotaAllows(
  lastRequestAt: Date | null,
  now: Date = new Date(),
) {
  if (!lastRequestAt) return { allowed: true, nextAllowedAt: now };
  const next = new Date(
    lastRequestAt.getTime() + UNPARAMETERIZED_MIN_INTERVAL_MS,
  );
  return { allowed: now >= next, nextAllowedAt: next };
}

/**
 * Etkinleştirme koşulu: yanıt geçerli, Konya kümesi boş değil ve önceki etkin
 * kümeye göre ani bir düşüş yok (yarıdan fazla kayıp → REJECTED).
 */
export function activationDecision(
  konyaCount: number,
  previousActive: number,
  payloadSha: string,
  previousSha: string | null,
) {
  if (previousSha && previousSha === payloadSha) return 'UNCHANGED' as const;
  if (konyaCount === 0) return 'REJECTED' as const;
  if (previousActive > 0 && konyaCount < previousActive * 0.5)
    return 'REJECTED' as const;
  return 'ACTIVATE' as const;
}

export function evChargingSyncEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.EV_CHARGING_SYNC_ENABLED === 'true';
}
