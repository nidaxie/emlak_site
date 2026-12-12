import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Crosshair, Loader2, MapPin, Search } from 'lucide-react';
import { ApiRequestError } from '@/lib/api-client';
import { geocodingApi, type LocationOwner } from '@/services/geocoding';
import type {
  GeocodeSearchResponse,
  LocationAddressInput,
  ManualPinCheck,
} from '@/types/api';
import {
  addressKey,
  addressMessageText,
  addressPayload,
  addressProblems,
  locationIds,
  locationView,
  locationViewText,
  type AddressContext,
  type AddressFormValues,
} from './address-model';
import { tilesConfigured, TURKEY_VIEW, zoomFor } from './map-config';
import type { MapPoint, MapView, TileState } from './leaflet-maps';

const LocationConfirmMap = lazy(() => import('./leaflet-maps').then((m) => ({ default: m.LocationConfirmMap })));

/** What the panel needs to know about the stored record. */
export type SavedLocation = {
  id: string;
  status: string;
  address?: string | null;
  addressKind?: AddressFormValues['addressKind'] | null;
  addressFingerprint?: string | null;
  latitude: string | null;
  longitude: string | null;
  locationStatus?: string;
  locationSource?: string | null;
  locationConfirmedForCurrentAddress?: boolean;
};

export type PreparedRecord = { id: string; addressFingerprint: string | null };

type Pin = MapPoint & { source: 'candidate' | 'manual'; candidateId?: string };
type SearchState = { response: GeocodeSearchResponse; key: string; id: string };

const NUDGE_M = 5;

function errorCode(error: unknown) {
  return error instanceof ApiRequestError ? error.payload?.code ?? null : null;
}

function errorText(error: unknown) {
  if (error instanceof TypeError) return 'Sunucuya bağlanılamadı. Bağlantınızı kontrol edip tekrar deneyin.';
  if (error instanceof ApiRequestError) {
    const message = error.payload?.message;
    if (Array.isArray(message)) return message.map(addressMessageText).join(' ');
    if (typeof message === 'string' && !error.payload?.code) return addressMessageText(message) === message ? error.message : addressMessageText(message);
    return error.message;
  }
  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

const outcomeText: Record<GeocodeSearchResponse['outcome'], string> = {
  MATCHED: 'Adres için olası bina konumu bulundu. Haritada kontrol edin; gerekirse işaretçiyi sürükleyerek düzeltin.',
  AMBIGUOUS: 'Adres için birbirinden uzak birden fazla olası konum bulundu. Doğru adayı seçin veya konumu haritada işaretleyin.',
  APPROXIMATE: 'Binanın kesin konumu bulunamadı. Harita yaklaşık bölgede açıldı; taşınmazın yerini haritaya dokunarak işaretleyin.',
  NOT_FOUND: 'Adres bulunamadı. Taşınmazın yerini haritaya dokunarak işaretleyin.',
  MISMATCH: 'Bulunan sonuçlar seçtiğiniz il/ilçe ile uyuşmuyor. Adresi kontrol edin veya konumu haritada işaretleyin.',
};

const levelText: Record<string, string> = {
  STREET: 'sokak',
  NEIGHBORHOOD: 'mahalle',
  DISTRICT: 'ilçe',
  OTHER: 'bölge',
};

/**
 * "Konumu bul" + Leaflet confirmation, shared by listings and projects.
 * Provider results only position the map or suggest a candidate; nothing is
 * confirmed until the user presses "Konumu onayla" and the backend accepts
 * it (PUT …/:id/location, bound to the address fingerprint).
 */
export function LocationConfirmPanel<T extends SavedLocation>({
  owner,
  context,
  values,
  saved,
  prepare,
  onConfirmed,
  onStale,
  disabled,
  fallbackStart,
  subject,
}: {
  owner: LocationOwner;
  context: AddressContext;
  values: AddressFormValues;
  saved: T | null;
  /** Ensures a record exists (drafts are saved first) and returns its stored fingerprint. */
  prepare: () => Promise<PreparedRecord | null>;
  onConfirmed: (record: T, check: ManualPinCheck | null) => void;
  onStale: () => void;
  disabled?: boolean;
  /** Map opening point when nothing better is known (e.g. linked project). */
  fallbackStart?: MapView | null;
  subject: 'ilan' | 'proje';
}) {
  const currentKey = addressKey(values, context);
  const savedKey = useMemo(() => (saved ? addressKey(savedValuesOf(saved, values), context) : null), [saved, values, context]);
  const addressChanged = saved ? savedKey !== currentKey : true;
  const view = locationView(saved as never, addressChanged);
  const savedPoint = saved?.latitude && saved?.longitude ? { latitude: Number(saved.latitude), longitude: Number(saved.longitude) } : null;
  const confirmedPoint = view === 'CONFIRMED' ? savedPoint : null;

  const [search, setSearch] = useState<SearchState | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [pin, setPin] = useState<Pin | null>(null);
  const [focus, setFocus] = useState<(MapView & { seq: number }) | null>(null);
  const [busy, setBusy] = useState<'search' | 'confirm' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [tiles, setTiles] = useState<TileState>('loading');
  const [mapOpen, setMapOpen] = useState(false);
  const [storageOff, setStorageOff] = useState(false);
  const seq = useRef(0);
  const searchSeq = useRef(0);
  const busyRef = useRef(false);

  const problems = addressProblems(values, context);
  const hasProblems = Object.keys(problems).length > 0;

  // A new address invalidates candidates and any candidate pin; late
  // responses for the old address are ignored by searchSeq.
  const lastKey = useRef(currentKey);
  useEffect(() => {
    if (lastKey.current === currentKey) return;
    lastKey.current = currentKey;
    searchSeq.current += 1;
    setSearch(null);
    setSelected(null);
    setPin((current) => (current?.source === 'candidate' ? null : current));
    setNotice('');
    setError('');
  }, [currentKey]);

  // Open the map on the confirmed point of a saved record.
  useEffect(() => {
    if (confirmedPoint && !pin && !search) setMapOpen(true);
  }, [confirmedPoint, pin, search]);

  const start: MapView = confirmedPoint
    ? { ...confirmedPoint, zoom: 18 }
    : fallbackStart ?? { latitude: TURKEY_VIEW.latitude, longitude: TURKEY_VIEW.longitude, zoom: TURKEY_VIEW.zoom };

  const moveTo = (point: MapPoint, zoom: number) => {
    seq.current += 1;
    setFocus({ ...point, zoom, seq: seq.current });
  };

  const payload = (): LocationAddressInput => ({
    ...addressPayload(values, context),
    ...(locationIds(values) ?? {}),
    ...(context.target === 'property' ? { inSite: values.addressKind !== 'PARCEL' && context.propertyType !== 'LAND' && values.inSite } : {}),
  });

  const runSearch = async () => {
    if (busyRef.current || disabled) return;
    setShowErrors(true);
    setError('');
    setNotice('');
    if (hasProblems) { setError('Konumu aramak için adres bilgilerini tamamlayın.'); return; }
    busyRef.current = true;
    setBusy('search');
    const mySeq = ++searchSeq.current;
    const keyAtRequest = currentKey;
    try {
      const prepared = await prepare();
      if (!prepared) return;
      const response = await geocodingApi.search({ target: context.target, id: prepared.id, address: payload() });
      // Stale: the address changed while the request was running.
      if (mySeq !== searchSeq.current || keyAtRequest !== lastKey.current) return;
      setSearch({ response, key: keyAtRequest, id: prepared.id });
      setStorageOff(!response.candidateStorage);
      setMapOpen(true);
      const confirmable = response.candidates.filter((c) => c.confirmable);
      setSelected(null);
      setPin((current) => (current?.source === 'candidate' ? null : current));
      if (response.outcome === 'MATCHED' && confirmable[0]) {
        const first = confirmable[0];
        if (response.candidateStorage && first.candidateId) {
          setSelected(response.candidates.indexOf(first));
          setPin({ latitude: first.latitude, longitude: first.longitude, source: 'candidate', candidateId: first.candidateId });
        }
        moveTo(first, 18);
      } else if (response.mapStart) {
        moveTo(response.mapStart, zoomFor(response.mapStart.matchLevel));
      }
    } catch (err) {
      if (mySeq !== searchSeq.current) return;
      const code = errorCode(err);
      const manual = tilesConfigured && tiles !== 'error' ? ' Konumu haritada kendiniz işaretleyebilirsiniz.' : ' Taslağınız korunuyor; daha sonra tekrar deneyin.';
      if (code === 'GEOCODING_UNAVAILABLE' || code === 'GEOCODING_TIMEOUT' || code === 'GEOCODING_QUOTA_EXCEEDED') {
        setError(`${code === 'GEOCODING_TIMEOUT' ? 'Adres arama servisi zamanında yanıt vermedi.' : code === 'GEOCODING_QUOTA_EXCEEDED' ? 'Adres arama limiti doldu.' : 'Adres arama servisine şu anda ulaşılamıyor.'}${manual}`);
        setMapOpen(true);
      } else {
        setError(errorText(err));
      }
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const chooseCandidate = (index: number) => {
    const candidate = search?.response.candidates[index];
    if (!candidate || !candidate.confirmable) return;
    setSelected(index);
    if (search?.response.candidateStorage && candidate.candidateId) {
      setPin({ latitude: candidate.latitude, longitude: candidate.longitude, source: 'candidate', candidateId: candidate.candidateId });
    } else {
      setNotice('Aday konumu yalnız yol göstericidir. Taşınmazın yerini haritaya dokunarak işaretleyin.');
    }
    moveTo(candidate, 18);
  };

  const pick = (point: MapPoint) => {
    setError('');
    setNotice('');
    setPin({ latitude: Number(point.latitude.toFixed(6)), longitude: Number(point.longitude.toFixed(6)), source: 'manual' });
  };

  const nudge = (north: number, east: number) => {
    if (!pin) return;
    const dLat = (north * NUDGE_M) / 111_320;
    const dLng = (east * NUDGE_M) / (111_320 * Math.cos((pin.latitude * Math.PI) / 180));
    pick({ latitude: pin.latitude + dLat, longitude: pin.longitude + dLng });
  };

  const [centerRequest, setCenterRequest] = useState(0);

  const confirm = async () => {
    if (busyRef.current || !pin || disabled) return;
    setShowErrors(true);
    setError('');
    setNotice('');
    if (hasProblems) { setError('Konumu onaylamak için adres bilgilerini tamamlayın.'); return; }
    busyRef.current = true;
    setBusy('confirm');
    try {
      const prepared = await prepare();
      if (!prepared) return;
      const useCandidate = pin.source === 'candidate' && pin.candidateId && search?.id === prepared.id && search.key === currentKey;
      const body = {
        addressFingerprint: prepared.addressFingerprint,
        ...(useCandidate ? { candidateId: pin.candidateId } : { latitude: pin.latitude, longitude: pin.longitude }),
        address: payload(),
      };
      const result = await geocodingApi.confirm<T>(owner, prepared.id, body);
      const { locationCheck, ...record } = result;
      setSearch(null);
      setSelected(null);
      setPin(null);
      setNotice(
        locationCheck?.addressCheck === 'UNVERIFIED'
          ? 'Konum kaydedildi. Adres eşleşmesi şu anda otomatik kontrol edilemedi; işaretlediğiniz noktanın doğru olduğundan emin olun.'
          : locationCheck?.addressCheck === 'PARTIAL'
            ? 'Konum kaydedildi. İl ve ilçe kontrol edildi; mahalle bilgisi harita verisinde tam doğrulanamadı.'
            : 'Konum doğrulandı ve kaydedildi.',
      );
      onConfirmed(record as unknown as T, locationCheck);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'STALE_ADDRESS_FINGERPRINT') {
        setSearch(null); setSelected(null); setPin(null);
        setError('Adres bu arada değişti. Kayıt yenilendi; konumu tekrar arayıp onaylayın.');
        onStale();
      } else if (code === 'INVALID_CANDIDATE') {
        setSearch(null); setSelected(null); setPin(null);
        setError('Konum adayının süresi doldu. “Adresten konumu bul” ile tekrar arayın veya konumu haritada işaretleyin.');
      } else if (code === 'PROVIDER_RESULT_STORAGE_DISABLED') {
        setStorageOff(true);
        setPin(null);
        setError('Arama sonucu doğrudan kaydedilemiyor. Taşınmazın yerini haritaya dokunarak işaretleyip onaylayın.');
      } else if (code === 'LOCATION_PROVINCE_MISMATCH' || code === 'LOCATION_DISTRICT_MISMATCH') {
        setError(`Haritada seçtiğiniz konum, adres bilgilerinde belirttiğiniz ${code === 'LOCATION_PROVINCE_MISMATCH' ? 'ilin' : 'ilçenin'} içinde bulunmuyor. Lütfen adresinizi veya haritadaki konumu kontrol edin.`);
      } else if (code === 'ADDRESS_MISMATCH') {
        setError('İşaretlenen nokta, harita verisine göre seçtiğiniz il veya ilçenin dışında görünüyor. İlçe sınırına yakın yerlerde harita verisi hatalı olabilir: önce adresinizi, sonra işaretçinin yerini kontrol edin.');
      } else {
        setError(errorText(err));
      }
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const candidates = search?.response.candidates.filter((c) => c.confirmable) ?? [];
  const hints = candidates.map((c) => ({ latitude: c.latitude, longitude: c.longitude, label: c.label ?? 'Aday', active: search ? search.response.candidates.indexOf(c) === selected : false }));
  const mapUsable = tilesConfigured && tiles !== 'error';
  const shownPin: MapPoint | null = pin ?? (pin === null && confirmedPoint ? confirmedPoint : null);
  const statusIcon = view === 'CONFIRMED' && !pin ? <CheckCircle2 size={18} aria-hidden="true" className="text-primary" /> : view === 'NEEDS_RECONFIRM' || view === 'LEGACY_UNVERIFIED' ? <AlertTriangle size={18} aria-hidden="true" className="text-amber-700" /> : <MapPin size={18} aria-hidden="true" className="text-muted-foreground" />;
  const statusText = pin
    ? pin.source === 'candidate' ? 'Konum bulundu, onayınızı bekliyor' : 'Konum seçildi, onayınızı bekliyor'
    : locationViewText[view];

  return (
    <div className="grid min-w-0 gap-4" data-testid="location-confirm-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold" role="status" data-testid="text-location-status" data-state={pin ? 'PENDING' : view}>{statusIcon}{statusText}</p>
        <button type="button" disabled={disabled || busy !== null} onClick={() => void runSearch()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-primary px-4 text-sm font-semibold text-primary disabled:opacity-60" data-testid="button-geocode-search">
          {busy === 'search' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
          {busy === 'search' ? 'Adres sorgulanıyor…' : 'Adresten konumu bul'}
        </button>
      </div>
      {(search?.response.standardAddress || saved?.address) && (
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]" data-testid="text-standard-address">Standart adres: <span className="font-semibold text-foreground">{search?.response.standardAddress ?? saved?.address}</span>{!search && addressChanged && saved?.addressKind ? ' (kaydedilen adres)' : ''}</p>
      )}
      {showErrors && hasProblems && (
        <ul className="grid gap-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="list-address-problems">
          {Object.values(problems).map((text) => <li key={text}>• {text}</li>)}
        </ul>
      )}
      {search && (
        <div className="rounded-xl border border-border bg-card p-3 text-sm" data-testid="geocode-result" data-outcome={search.response.outcome}>
          <p>{outcomeText[search.response.outcome]}{search.response.outcome === 'APPROXIMATE' && search.response.mapStart ? ` (yaklaşık ${levelText[search.response.mapStart.matchLevel] ?? 'bölge'} seviyesi)` : ''}</p>
          {storageOff && candidates.length > 0 && <p className="mt-2 text-xs text-muted-foreground" data-testid="text-candidate-hint-only">Bulunan adaylar yalnız yol göstericidir: taşınmazın yerini haritaya dokunarak siz işaretlersiniz.</p>}
          {candidates.length > 0 && (
            <ul className="mt-3 grid gap-2" aria-label="Konum adayları">
              {candidates.map((candidate, index) => {
                const realIndex = search.response.candidates.indexOf(candidate);
                return (
                  <li key={realIndex}>
                    <button type="button" onClick={() => chooseCandidate(realIndex)} aria-pressed={selected === realIndex} className={`w-full rounded-lg border px-3 py-2 text-left ${selected === realIndex ? 'border-primary bg-secondary/60' : 'border-border hover:bg-muted'}`} data-testid={`button-candidate-${index}`}>
                      <span className="block font-semibold">Aday {index + 1}</span>
                      <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{candidate.label ?? 'Adres etiketi yok'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Arama sonuçları yaklaşık olabilir; doğru binayı haritada siz kontrol edersiniz. {search.response.attribution}</p>
        </div>
      )}

      {!mapOpen && !confirmedPoint && (
        <button type="button" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 text-sm font-semibold" disabled={disabled} onClick={() => setMapOpen(true)} data-testid="button-open-map">
          <MapPin size={16} aria-hidden="true" /> Konumu haritada kendim işaretleyeceğim
        </button>
      )}

      {(mapOpen || confirmedPoint) && (
        <div className="grid min-w-0 gap-3">
          {!tilesConfigured ? (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" data-testid="text-map-unavailable">Harita şu anda kullanılamıyor. Bilgileriniz taslak olarak korunur; konumu daha sonra onaylayabilirsiniz.</p>
          ) : (
            <div className="relative h-72 min-w-0 overflow-hidden rounded-2xl border border-border bg-muted sm:h-96" data-testid="location-confirm-map" data-tiles={tiles}>
              <Suspense fallback={<div className="grid h-full place-items-center text-sm text-muted-foreground">Harita yükleniyor…</div>}>
                <LocationConfirmMap
                  start={start}
                  focus={focus}
                  pin={shownPin}
                  hints={hints}
                  onPick={pick}
                  onHintSelect={(index) => { const c = candidates[index]; if (c && search) chooseCandidate(search.response.candidates.indexOf(c)); }}
                  onTileState={setTiles}
                  disabled={disabled || busy !== null}
                  centerRequest={centerRequest}
                />
              </Suspense>
              {tiles === 'error' && (
                <div role="alert" className="absolute inset-0 z-[500] grid place-items-center bg-card/95 p-4 text-center text-sm" data-testid="text-tile-error">
                  <div>
                    <p className="font-semibold">Harita görüntüsü yüklenemedi.</p>
                    <p className="mt-1 text-muted-foreground">Konum seçimi şu anda yapılamıyor. Bilgileriniz taslak olarak korunur.</p>
                    <button type="button" className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-border px-4 font-semibold" onClick={() => { setTiles('loading'); setMapOpen(false); window.setTimeout(() => setMapOpen(true), 0); }}>Tekrar dene</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {mapUsable && (
            <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="İşaretçiyi klavyeyle taşı">
              <span className="font-semibold text-muted-foreground">İşaretçi:</span>
              <button type="button" className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 font-semibold" disabled={disabled || busy !== null} onClick={() => setCenterRequest((n) => n + 1)} data-testid="button-pin-center"><Crosshair size={14} aria-hidden="true" />Harita ortasına koy</button>
              {([['Kuzeye', 1, 0], ['Güneye', -1, 0], ['Batıya', 0, -1], ['Doğuya', 0, 1]] as const).map(([label, n, e]) => (
                <button key={label} type="button" className="min-h-11 rounded-lg border border-border px-3 font-semibold disabled:opacity-50" disabled={!pin || disabled || busy !== null} onClick={() => nudge(n, e)} aria-label={`İşaretçiyi 5 metre ${label.toLocaleLowerCase('tr-TR')} taşı`}>{label}</button>
              ))}
            </div>
          )}
          <div className="rounded-xl bg-secondary/50 p-3 text-xs leading-5 text-foreground" data-testid="text-location-disclaimer">
            <p>Haritada işaretlenen konum taşınmazın kesin konumu olarak kaydedilecektir. {subject === 'ilan' ? 'İlan' : 'Proje'} yayınlandığında bu konum herkes tarafından görüntülenebilir.</p>
            <p className="mt-1">Konum onayı resmî tapu veya adres doğrulaması değildir.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!pin || disabled || busy !== null || !mapUsable} onClick={() => void confirm()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-white disabled:opacity-60" data-testid="button-confirm-location">
              {busy === 'confirm' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
              {busy === 'confirm' ? 'Onaylanıyor…' : 'Konumu onayla'}
            </button>
            {!pin && mapUsable && <span className="text-xs text-muted-foreground">{confirmedPoint ? 'Konumu değiştirmek için haritaya dokunun veya işaretçiyi sürükleyin.' : 'Haritaya dokunarak taşınmazın yerini işaretleyin.'}</span>}
          </div>
        </div>
      )}
      {notice && <p role="status" className="text-sm text-primary" data-testid="text-location-notice">{notice}</p>}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="text-location-error">{error}</p>}
    </div>
  );
}

/** Saved record → form values for comparing addresses (keeps form ids for unchanged parts). */
function savedValuesOf(saved: SavedLocation, values: AddressFormValues): AddressFormValues {
  const s = saved as SavedLocation & Record<string, unknown>;
  const str = (key: string) => (typeof s[key] === 'string' ? (s[key] as string) : '');
  return {
    ...values,
    cityId: str('cityId'),
    districtId: str('districtId'),
    neighborhoodId: str('neighborhoodId'),
    addressKind: (saved.addressKind ?? '') as AddressFormValues['addressKind'],
    street: str('street'),
    buildingNo: str('buildingNo'),
    buildingName: str('buildingName'),
    inSite: Boolean(s.inSite),
    siteName: str('siteName'),
    siteHasMultipleBlocks: Boolean(s.siteHasMultipleBlocks),
    blockName: str('blockName'),
    postalCode: str('postalCode'),
    addressNote: str('addressNote'),
    cadastralBlock: str('cadastralBlock'),
    parcelNumber: str('parcelNumber'),
  };
}

