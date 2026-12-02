import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Home,
  MoreHorizontal,
  Search,
  UserRound,
} from 'lucide-react';
import {
  ChartFrame,
  ChartMessage,
  CountBarChart,
  DonutChart,
  MetricCard,
  personName,
  RegistrationChart,
} from '@/components/admin/admin-charts';
import { PropertyActionDialog } from '@/components/admin/admin-property-dialog';
import { AdminPropertyImage } from '@/components/admin/admin-property-image';
import {
  listingTypeLabel,
  propertyStatusLabel,
  propertyTypeLabel,
  reasonLabel,
} from '@/components/admin/admin-property-copy';
import { adminPalette, listingStatusColor } from '@/components/admin/palette';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  customRange,
  formatUtcBucket,
  formatUtcDate,
  listDateOrder,
  presetRange,
} from '@/components/admin/utc-range';
import { EmptyState, ErrorState, inputClass, money, Pagination } from '@/components/market-ui';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  invalidateAdminPropertySurfaces,
  useAdminProperties,
  useAdminPropertySummary,
  useApiCities,
  useApiDistricts,
  useApiNeighborhoods,
} from '@/hooks/use-api';
import { useToast } from '@/hooks/use-toast';
import { ApiRequestError } from '@/lib/api-client';
import { adminPropertiesApi } from '@/services/api';
import type {
  AdminProperty,
  AdminPropertyModerationResult,
  AdminPropertySummary,
  PropertyStatus,
  PropertyType,
} from '@/types/api';

const numberFormat = new Intl.NumberFormat('tr-TR');
const propertyTypes: PropertyType[] = ['APARTMENT', 'HOUSE', 'VILLA', 'LAND', 'WORKPLACE'];
const statuses: PropertyStatus[] = ['ACTIVE', 'INACTIVE', 'SOLD', 'RENTED'];

function countText(value: number) {
  return numberFormat.format(value);
}

function showError(error: unknown) {
  if (error instanceof TypeError) return 'API sunucusuna bağlanılamadı.';
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 403) return 'Bu alana erişim reddedildi.';
    if (error.status === 404) return 'İlan bulunamadı.';
    if (error.status === 409) return error.message;
    if (error.status >= 500) return 'Sunucu isteği tamamlayamadı. Tekrar deneyin.';
    return error.message;
  }
  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function priceProblem(min: string, max: string) {
  const check = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return 'Fiyat geçerli bir sayı olmalıdır.';
    if (Number(trimmed) < 0) return 'Negatif fiyat gönderilmez.';
    return null;
  };
  const left = check(min);
  if (left) return left;
  const right = check(max);
  if (right) return right;
  if (min.trim() && max.trim() && Number(min) > Number(max)) {
    return 'Minimum fiyat maksimumdan büyük olamaz.';
  }
  return null;
}

function named(person: { firstName?: string | null; lastName?: string | null } | null | undefined) {
  return personName({
    firstName: person?.firstName ?? null,
    lastName: person?.lastName ?? null,
  });
}

function ownerName(property: AdminProperty) {
  if (property.owner) return named(property.owner);
  if (property.agent?.user) return named(property.agent.user);
  return 'Ad belirtilmemiş';
}

export function AdminPropertiesPanel() {
  const searchText = useSearch();
  const [, setLocation] = useLocation();
  const url = new URLSearchParams(searchText);
  const ownerUserId = url.get('ownerUserId') ?? '';
  const agentUserId = url.get('agentUserId') ?? '';
  const agentProfileId = url.get('agentProfileId') ?? '';
  const [searchInput, setSearchInput] = useState('');
  const [searchValue, setSearchValue] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [sellerType, setSellerType] = useState('');
  const [status, setStatus] = useState('');
  const initialModeration = url.get('moderationStatus');
  const initialVisible = url.get('publiclyVisible');
  const [moderationStatus, setModerationStatus] = useState(
    initialModeration === 'ALLOWED' || initialModeration === 'BLOCKED' ? initialModeration : '',
  );
  const [publiclyVisible, setPubliclyVisible] = useState(
    initialVisible === 'true' || initialVisible === 'false' ? initialVisible : '',
  );
  const [listingType, setListingType] = useState('');
  const [propertyType, setPropertyType] = useState('');
  const [cityId, setCityId] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [neighborhoodId, setNeighborhoodId] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [deleted, setDeleted] = useState<'false' | 'true'>('false');
  const [advanced, setAdvanced] = useState(false);
  const [preset, setPreset] = useState<'7' | '30' | '90' | '12' | 'custom'>('30');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [dialog, setDialog] = useState<'block' | 'unblock' | 'delete' | null>(null);
  const [selected, setSelected] = useState<AdminProperty | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchValue(searchInput.trim().slice(0, 120)), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [
    searchValue, sellerType, status, moderationStatus, publiclyVisible, listingType,
    propertyType, cityId, districtId, neighborhoodId, minPrice, maxPrice,
    createdFrom, createdTo, deleted, ownerUserId, agentUserId, agentProfileId, limit,
  ]);

  useEffect(() => {
    if (!dialog) return undefined;
    return () => {
      triggerRef.current?.focus();
    };
  }, [dialog]);

  const priceMessage = priceProblem(minPrice, maxPrice);
  const dateMessage = listDateOrder(createdFrom, createdTo);
  const list = useAdminProperties({
    page,
    limit,
    sort: 'newest',
    deleted,
    ...(searchValue ? { search: searchValue } : {}),
    ...(sellerType === 'INDIVIDUAL' || sellerType === 'AGENT' ? { sellerType } : {}),
    ...(status === 'ACTIVE' || status === 'INACTIVE' || status === 'SOLD' || status === 'RENTED' ? { status } : {}),
    ...(moderationStatus === 'ALLOWED' || moderationStatus === 'BLOCKED' ? { moderationStatus } : {}),
    ...(publiclyVisible === 'true' || publiclyVisible === 'false' ? { publiclyVisible } : {}),
    ...(listingType === 'SALE' || listingType === 'RENT' ? { listingType } : {}),
    ...(propertyTypes.includes(propertyType as PropertyType) ? { propertyType: propertyType as PropertyType } : {}),
    ...(cityId ? { cityId } : {}),
    ...(districtId ? { districtId } : {}),
    ...(neighborhoodId ? { neighborhoodId } : {}),
    ...(!priceMessage && minPrice.trim() ? { minPrice: minPrice.trim() } : {}),
    ...(!priceMessage && maxPrice.trim() ? { maxPrice: maxPrice.trim() } : {}),
    ...(!dateMessage && createdFrom ? { createdFrom } : {}),
    ...(!dateMessage && createdTo ? { createdTo } : {}),
    ...(ownerUserId ? { ownerUserId } : {}),
    ...(agentUserId ? { agentUserId } : {}),
    ...(agentProfileId ? { agentProfileId } : {}),
  });
  const cards = useAdminPropertySummary({});
  const rangeResult = useMemo(() => {
    if (preset === 'custom') return customRange(customFrom, customTo);
    return { ok: true as const, range: presetRange(preset) };
  }, [preset, customFrom, customTo]);
  const range = rangeResult.ok ? rangeResult.range : null;
  const customProblem = rangeResult.ok ? null : rangeResult.message;
  const series = useAdminPropertySummary(
    range
      ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket }
      : { createdFrom: '1970-01-01', createdTo: '1970-01-01', bucket: 'day' },
    Boolean(range),
  );
  const cities = useApiCities();
  const districts = useApiDistricts(cityId);
  const neighborhoods = useApiNeighborhoods(districtId);

  useEffect(() => {
    if (!list.data) return;
    const pages = Math.max(1, Math.ceil(list.data.total / limit));
    if (page > pages) setPage(pages);
  }, [list.data, limit, page]);

  const action = useMutation({
    mutationFn: async (input: { kind: 'block' | 'unblock' | 'delete'; id: string; reason: string }) => {
      if (input.kind === 'delete') return adminPropertiesApi.deleteProperty(input.id, input.reason);
      return adminPropertiesApi.moderateProperty(input.id, {
        moderationStatus: input.kind === 'block' ? 'BLOCKED' : 'ALLOWED',
        reason: input.reason,
      });
    },
    onSuccess: (result, input) => {
      invalidateAdminPropertySurfaces(qc, input.id);
      setReason('');
      setActionError('');
      setDialog(null);
      const live = 'publiclyVisible' in result && (result as AdminPropertyModerationResult).publiclyVisible;
      const text = input.kind === 'delete'
        ? 'İlan silindi.'
        : input.kind === 'block'
          ? 'Yayın engellendi.'
          : live
            ? 'Yayın engeli kaldırıldı. İlan yeniden yayına alındı.'
            : 'Yayın engeli kaldırıldı.';
      setMessage(text);
      toast({ title: text });
    },
    onError: (error) => setActionError(showError(error)),
  });

  const activeCount = [
    searchValue, sellerType, status, moderationStatus, publiclyVisible, listingType,
    propertyType, cityId, minPrice.trim(), maxPrice.trim(), createdFrom, createdTo,
    ownerUserId, agentUserId, agentProfileId, deleted === 'true' ? deleted : '',
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearchInput('');
    setSearchValue('');
    setSellerType('');
    setStatus('');
    setModerationStatus('');
    setPubliclyVisible('');
    setListingType('');
    setPropertyType('');
    setCityId('');
    setDistrictId('');
    setNeighborhoodId('');
    setMinPrice('');
    setMaxPrice('');
    setCreatedFrom('');
    setCreatedTo('');
    setDeleted('false');
    setLocation('/admin/ilanlar');
  };

  const openAction = (kind: 'block' | 'unblock' | 'delete', property: AdminProperty) => {
    setSelected(property);
    setReason('');
    setActionError('');
    setMessage('');
    setDialog(kind);
  };

  const trimmed = reason.trim();
  const confirm = () => {
    if (!selected || !dialog || action.isPending) return;
    if (trimmed.length < 3 || trimmed.length > 500) return;
    setActionError('');
    action.mutate({ kind: dialog, id: selected.id, reason: trimmed });
  };

  return (
    <div className="grid min-w-0 gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-extrabold text-[#1F2933]">İlan Yönetimi</h2>
          <p className="mt-1 text-sm text-[#4B5563]">Bireysel ve profesyonel ilanları inceleyin, yönetin ve denetleyin.</p>
        </div>
        <a href="#ilan-listesi" className="text-sm font-semibold text-primary">İlan listesine geç</a>
      </header>
      <Cards summary={cards.data} loading={cards.isLoading && !cards.data} error={cards.error} retry={() => { void cards.refetch(); }} />
      <Charts
        summary={cards.data}
        loading={cards.isLoading && !cards.data}
        error={cards.error}
        series={series.data?.created ?? null}
        seriesLoading={series.isLoading && !series.data}
        preset={preset}
        customFrom={customFrom}
        customTo={customTo}
        customProblem={customProblem}
        onPreset={setPreset}
        onCustomFrom={setCustomFrom}
        onCustomTo={setCustomTo}
      />
      <section id="ilan-listesi" className="grid min-w-0 gap-3" aria-labelledby="admin-property-list-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="admin-property-list-title" className="font-display text-xl font-bold text-[#1F2933]">İlanlar</h3>
          <p className="text-sm text-[#4B5563]">
            {list.data ? `${countText(list.data.total)} eşleşen ilan` : 'Liste yükleniyor'}
            {cards.data ? ` · ${countText(cards.data.total)} silinmemiş ilan` : ''}
          </p>
        </div>
        {(ownerUserId || agentUserId || agentProfileId) && (
          <p className="text-sm text-[#4B5563]" data-testid="text-admin-property-url-filter">
            Adres filtresi açık
            {ownerUserId ? ' · bireysel sahip' : ''}
            {agentUserId ? ' · emlakçı kullanıcısı' : ''}
            {agentProfileId ? ' · emlakçı profili' : ''}.
          </p>
        )}
        <div className="surface grid min-w-0 gap-3 p-4">
          <label className="relative block">
            <span className="sr-only">İlan ara</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" size={16} />
            <input
              className={`${inputClass} pl-9`}
              data-testid="input-admin-property-search"
              placeholder="İlan başlığı, ilan kimliği, ilan sahibi veya emlakçı ara..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </label>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Select label="İlan sahibi" value={sellerType} onChange={setSellerType} options={[['INDIVIDUAL', 'Bireysel'], ['AGENT', 'Profesyonel']]} />
            <Select label="İlan durumu" value={status} onChange={setStatus} options={statuses.map((item) => [item, propertyStatusLabel[item]])} />
            <Select label="Moderasyon" value={moderationStatus} onChange={setModerationStatus} options={[['ALLOWED', 'Engel yok'], ['BLOCKED', 'Yayın engellendi']]} />
            <Select label="Yayın" value={publiclyVisible} onChange={setPubliclyVisible} options={[['true', 'Yayında'], ['false', 'Yayında değil']]} />
          </div>
          <button type="button" className="w-fit text-sm font-semibold text-primary" aria-expanded={advanced} onClick={() => setAdvanced((value) => !value)}>
            {advanced ? 'Gelişmiş filtreleri gizle' : 'Gelişmiş filtreler'}{activeCount ? ` · ${activeCount} aktif` : ''}
          </button>
          {advanced && (
            <div className="grid min-w-0 gap-3 border-t border-border pt-3 sm:grid-cols-2 xl:grid-cols-4">
              <Select label="Satılık / kiralık" value={listingType} onChange={setListingType} options={[['SALE', 'Satılık'], ['RENT', 'Kiralık']]} />
              <Select label="Emlak türü" value={propertyType} onChange={setPropertyType} options={propertyTypes.map((item) => [item, propertyTypeLabel[item]])} />
              <Select label="Kayıt görünümü" value={deleted} onChange={(value) => setDeleted(value === 'true' ? 'true' : 'false')} options={[['false', 'Silinmemiş'], ['true', 'Silinmiş']]} empty={null} />
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">Şehir
                <select className={inputClass} aria-label="Şehir" value={cityId} onChange={(event) => { setCityId(event.target.value); setDistrictId(''); setNeighborhoodId(''); }}>
                  <option value="">Tüm şehirler</option>
                  {cities.data?.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">İlçe
                <select className={inputClass} aria-label="İlçe" value={districtId} disabled={!cityId} onChange={(event) => { setDistrictId(event.target.value); setNeighborhoodId(''); }}>
                  <option value="">Tüm ilçeler</option>
                  {districts.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">Mahalle
                <select className={inputClass} aria-label="Mahalle" value={neighborhoodId} disabled={!districtId} onChange={(event) => setNeighborhoodId(event.target.value)}>
                  <option value="">Tüm mahalleler</option>
                  {neighborhoods.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">Minimum fiyat
                <input className={inputClass} inputMode="decimal" aria-label="Minimum fiyat" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">Maksimum fiyat
                <input className={inputClass} inputMode="decimal" aria-label="Maksimum fiyat" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">Oluşturulma başlangıcı
                <input className={inputClass} type="date" aria-label="Oluşturulma başlangıcı" value={createdFrom} onChange={(event) => setCreatedFrom(event.target.value)} />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4B5563]">Oluşturulma bitişi
                <input className={inputClass} type="date" aria-label="Oluşturulma bitişi" value={createdTo} onChange={(event) => setCreatedTo(event.target.value)} />
              </label>
            </div>
          )}
          {(priceMessage || dateMessage) && <p role="alert" className="text-sm text-destructive">{priceMessage || dateMessage}</p>}
          {activeCount > 0 && <button type="button" className="w-fit text-sm font-semibold text-primary" onClick={clearFilters}>Filtreleri temizle</button>}
        </div>
        {message && <p role="status" className="text-sm font-semibold text-primary" data-testid="text-admin-property-message">{message}</p>}
        {list.isLoading && !list.data ? <div className="surface p-6"><div className="skeleton h-48" /></div> : list.error && !list.data ? <ErrorState retry={() => { void list.refetch(); }} message={showError(list.error)} /> : list.data && list.data.items.length === 0 ? (
          <EmptyState title={activeCount ? 'Eşleşen ilan yok' : 'Sistemde ilan yok'} text={activeCount ? 'Seçilen filtrelerle eşleşen ilan bulunmuyor.' : 'Silinmemiş ilan kaydı bulunmuyor.'} />
        ) : list.data && (
          <>
            <div className="surface min-w-0 overflow-x-auto">
              <table className="data-table min-w-[860px]">
                <thead>
                  <tr>
                    <th>İlan</th>
                    <th>İlan sahibi</th>
                    <th>Fiyat / konum</th>
                    <th>Durum</th>
                    <th>Tarih</th>
                    <th><span className="sr-only">İşlemler</span></th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((property) => (
                    <PropertyRow
                      key={property.id}
                      property={property}
                      onAction={openAction}
                      onMenu={(button) => { triggerRef.current = button; }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-[#4B5563]">Sayfa boyutu
                <select className={inputClass} aria-label="Sayfa boyutu" value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
                  {[20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onChange={setPage} />
            </div>
          </>
        )}
      </section>
      {selected && dialog && (
        <PropertyActionDialog
          open
          pending={action.isPending}
          title={dialog === 'block' ? 'İlanın Yayınını Engelle' : dialog === 'unblock' ? 'Yayın Engelini Kaldır' : 'İlanı Sil'}
          description={dialog === 'block'
            ? 'Bu işlem ilanı public erişime kapatır. İlanın mevcut kendi durumu değiştirilmez. İlan sahibi ilanı düzenleyebilir ancak admin yayın engelini kendi başına kaldıramaz.'
            : dialog === 'unblock'
              ? 'Bu işlem yalnızca admin yayın engelini kaldırır. İlanın kendi durumu, ilan sahibinin hesap durumu ve varsa emlakçı profil durumu değiştirilmez. İlan ancak mevcut tüm yayın koşullarını karşılıyorsa yeniden görünür olur.'
              : 'Bu işlem ilanı soft-delete yapar ve public erişimi kapatır. Bu ekrandan geri yükleme yoktur. İlan kaydı ve fotoğraf dosyaları fiziksel olarak silinmez.'}
          facts={[
            { label: 'İlan', value: selected.title },
            { label: 'İlan durumu', value: propertyStatusLabel[selected.status] },
            { label: 'Moderasyon', value: selected.moderationStatus === 'BLOCKED' ? 'Yayın engellendi' : 'Engel yok' },
            { label: 'Yayın', value: selected.publiclyVisible ? 'Yayında' : 'Yayında değil' },
          ]}
          confirmLabel={dialog === 'block' ? 'Yayını engelle' : dialog === 'unblock' ? 'Yayın engelini kaldır' : 'İlanı sil'}
          confirmClassName={`h-10 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-40 ${dialog === 'delete' ? 'bg-destructive' : 'bg-primary'}`}
          reason={reason}
          error={actionError}
          onReason={setReason}
          onConfirm={confirm}
          onOpenChange={(open) => { if (!open) setDialog(null); }}
        />
      )}
    </div>
  );
}

function Cards({
  summary,
  loading,
  error,
  retry,
}: {
  summary: AdminPropertySummary | undefined;
  loading: boolean;
  error: unknown;
  retry: () => void;
}) {
  if (loading) {
    return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <div key={index} className="surface h-28 skeleton" />)}</div>;
  }
  if (error || !summary) {
    return <ErrorState retry={retry} message={showError(error)} />;
  }
  const closed = summary.statuses.SOLD + summary.statuses.RENTED;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
      <MetricCard label="Toplam İlan" value={countText(summary.total)} hint="Silinmemiş ilanlar" tone={adminPalette.info} icon={<Home size={18} />} testId="metric-property-total" />
      <MetricCard label="Yayındaki İlan" value={countText(summary.publiclyVisible)} hint="Gerçek public görünürlük" tone={adminPalette.positive} icon={<Eye size={18} />} testId="metric-property-visible" />
      <MetricCard label="Engellenen İlan" value={countText(summary.moderation.BLOCKED)} hint="Admin yayın engeli" tone={adminPalette.danger} icon={<Ban size={18} />} testId="metric-property-blocked" />
      <MetricCard label="Bireysel İlan" value={countText(summary.sellerTypes.INDIVIDUAL)} hint="SellerType bireysel" tone={adminPalette.pending} icon={<UserRound size={18} />} testId="metric-property-individual" />
      <MetricCard label="Profesyonel İlan" value={countText(summary.sellerTypes.AGENT)} hint="Emlakçı ilan adedi" tone={adminPalette.analytic} icon={<Building2 size={18} />} testId="metric-property-agent" />
      <MetricCard label="Satıldı / Kiralandı" value={countText(closed)} hint={`${countText(summary.statuses.SOLD)} satıldı · ${countText(summary.statuses.RENTED)} kiralandı`} tone="#2F8F8A" icon={<CheckCircle2 size={18} />} testId="metric-property-closed" />
    </div>
  );
}

function Charts({
  summary,
  loading,
  error,
  series,
  seriesLoading,
  preset,
  customFrom,
  customTo,
  customProblem,
  onPreset,
  onCustomFrom,
  onCustomTo,
}: {
  summary: AdminPropertySummary | undefined;
  loading: boolean;
  error: unknown;
  series: AdminPropertySummary['created'];
  seriesLoading: boolean;
  preset: '7' | '30' | '90' | '12' | 'custom';
  customFrom: string;
  customTo: string;
  customProblem: string | null;
  onPreset: (value: '7' | '30' | '90' | '12' | 'custom') => void;
  onCustomFrom: (value: string) => void;
  onCustomTo: (value: string) => void;
}) {
  if (loading) return <div className="surface h-56 skeleton" />;
  if (error || !summary) return null;
  const statusSlices = [
    { key: 'ACTIVE', label: 'Aktif', value: summary.statuses.ACTIVE, color: listingStatusColor.active },
    { key: 'INACTIVE', label: 'Pasif', value: summary.statuses.INACTIVE, color: listingStatusColor.inactive },
    { key: 'SOLD', label: 'Satıldı', value: summary.statuses.SOLD, color: listingStatusColor.sold },
    { key: 'RENTED', label: 'Kiralandı', value: summary.statuses.RENTED, color: listingStatusColor.rented },
  ];
  const cityRows = [
    ...summary.cities.items.map((city) => ({ label: city.name, count: city.count })),
    ...(summary.cities.otherCount > 0 ? [{ label: 'Diğer', count: summary.cities.otherCount }] : []),
    ...(summary.cities.blankCount > 0 ? [{ label: 'Belirtilmemiş', count: summary.cities.blankCount }] : []),
  ];
  const cross = statuses.map((status) => ({
    label: propertyStatusLabel[status],
    allowed: summary.statusModeration[status].allowed,
    blocked: summary.statusModeration[status].blocked,
  }));
  return (
    <div className="grid min-w-0 gap-3">
      <div className="grid min-w-0 gap-3 xl:grid-cols-2">
        <ChartFrame title="İlan durumları" description="Silinmemiş ilanların kendi durum dağılımı." testId="chart-property-status">
          <DonutChart slices={statusSlices} center={countText(summary.total)} unit="İlan" />
        </ChartFrame>
        <ChartFrame title="Moderasyon" description="Yayın engeli, ilan durumundan ayrıdır." testId="chart-property-moderation">
          <DonutChart
            slices={[
              { key: 'ALLOWED', label: 'Yayın engeli yok', value: summary.moderation.ALLOWED, color: adminPalette.positive },
              { key: 'BLOCKED', label: 'Yayın engellendi', value: summary.moderation.BLOCKED, color: adminPalette.danger },
            ]}
            center={countText(summary.moderation.BLOCKED)}
            unit="İlan"
          />
        </ChartFrame>
      </div>
      <ChartFrame title="Yeni ilanlar" description="Oluşturulma tarihine göre. Aralık global kartları değiştirmez." testId="chart-property-created">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          {(['7', '30', '90', '12', 'custom'] as const).map((item) => (
            <button key={item} type="button" className={`h-9 rounded-lg px-3 text-sm font-semibold ${preset === item ? 'bg-primary text-white' : 'bg-[#f4f3ed] text-[#1F2933]'}`} onClick={() => onPreset(item)}>
              {item === '7' ? 'Son 7 gün' : item === '30' ? 'Son 30 gün' : item === '90' ? 'Son 90 gün' : item === '12' ? 'Son 12 ay' : 'Özel'}
            </button>
          ))}
          {preset === 'custom' && (
            <>
              <input className={inputClass} type="date" aria-label="Grafik başlangıcı" value={customFrom} onChange={(event) => onCustomFrom(event.target.value)} />
              <input className={inputClass} type="date" aria-label="Grafik bitişi" value={customTo} onChange={(event) => onCustomTo(event.target.value)} />
            </>
          )}
        </div>
        {customProblem && <p role="alert" className="mb-3 text-sm text-destructive">{customProblem}</p>}
        {customProblem ? null : seriesLoading ? <div className="skeleton h-56" /> : series ? (
          <RegistrationChart
            seriesName="Yeni ilan"
            points={series.points.map((point) => ({ label: formatUtcBucket(point.bucketStart, series.bucket), count: point.count }))}
          />
        ) : <ChartMessage title="Aralık seçilmedi" text="Geçerli bir başlangıç ve bitiş tarihi seçildiğinde grafik yüklenir." />}
      </ChartFrame>
      <div className="grid min-w-0 gap-3 xl:grid-cols-2">
        <ChartFrame title="İlan sahibi" description="İlan adedi. Emlakçı profili sayısı değildir." testId="chart-property-seller">
          <DonutChart
            slices={[
              { key: 'INDIVIDUAL', label: 'Bireysel', value: summary.sellerTypes.INDIVIDUAL, color: adminPalette.pending },
              { key: 'AGENT', label: 'Profesyonel', value: summary.sellerTypes.AGENT, color: adminPalette.analytic },
            ]}
            center={countText(summary.total)}
            unit="İlan"
          />
        </ChartFrame>
        <ChartFrame title="Satılık ve kiralık" description="İlan türü. Satıldı veya kiralandı sonucu değildir." testId="chart-property-listing">
          <DonutChart
            slices={[
              { key: 'SALE', label: 'Satılık', value: summary.listingTypes.SALE, color: adminPalette.info },
              { key: 'RENT', label: 'Kiralık', value: summary.listingTypes.RENT, color: '#2F8F8A' },
            ]}
            center={countText(summary.listingTypes.SALE + summary.listingTypes.RENT)}
            unit="İlan"
          />
        </ChartFrame>
        <ChartFrame title="Emlak türleri" description="Silinmemiş ilanların tür dağılımı." testId="chart-property-type">
          {summary.total === 0 ? <ChartMessage title="İlan yok" text="Gösterilecek emlak türü bulunmuyor." /> : (
            <CountBarChart
              seriesName="İlan"
              color={adminPalette.brand}
              rows={propertyTypes.map((type) => ({ label: propertyTypeLabel[type], count: summary.propertyTypes[type] }))}
            />
          )}
        </ChartFrame>
        <ChartFrame title="Şehirler" description={`${countText(summary.cities.distinctCount)} farklı şehir. Sıra backend sonucudur.`} testId="chart-property-cities">
          {cityRows.length === 0 ? <ChartMessage title="Şehir yok" text="Konum dağılımı bulunmuyor." /> : <CountBarChart seriesName="İlan" color={adminPalette.info} rows={cityRows} />}
        </ChartFrame>
      </div>
      <ChartFrame title="Durum ve moderasyon" description="Her ilan durumu içinde yayın engeli olan ve olmayan ilanlar." testId="chart-property-cross">
        {summary.total === 0 ? <ChartMessage title="İlan yok" text="Kesişim gösterilecek ilan bulunmuyor." /> : (
          <div className="h-56 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cross} margin={{ left: 0, right: 8 }}>
                <CartesianGrid vertical={false} stroke="#E5E7EB" />
                <XAxis dataKey="label" tick={{ fill: adminPalette.neutralText, fontSize: 12 }} />
                <YAxis allowDecimals={false} width={32} tick={{ fill: adminPalette.neutralText, fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="allowed" name="Engel yok" stackId="moderation" fill={adminPalette.positive} />
                <Bar dataKey="blocked" name="Engellendi" stackId="moderation" fill={adminPalette.danger} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartFrame>
    </div>
  );
}

function PropertyRow({
  property,
  onAction,
  onMenu,
}: {
  property: AdminProperty;
  onAction: (kind: 'block' | 'unblock' | 'delete', property: AdminProperty) => void;
  onMenu: (button: HTMLButtonElement) => void;
}) {
  const blocked = property.moderationStatus === 'BLOCKED';
  const rooms = property.propertyType === 'LAND' ? null : `${property.rooms}+${property.livingRooms}`;
  return (
    <tr data-testid={`row-admin-prop-${property.id}`}>
      <td>
        <div className="flex min-w-0 items-center gap-3">
          <AdminPropertyImage
            propertyId={property.id}
            fileId={property.coverImage?.fileId ?? null}
            alt={`${property.title} kapak fotoğrafı`}
            className="h-16 w-[84px] shrink-0 rounded-lg"
            testId={`img-admin-property-cover-${property.id}`}
          />
          <div className="min-w-0">
            <Link href={`/admin/ilanlar/${property.id}`} className="block truncate font-bold text-[#1F2933]" title={property.title} data-testid={`link-admin-prop-${property.id}`}>
              {property.title}
            </Link>
            <p className="truncate text-xs text-[#4B5563]">
              {propertyTypeLabel[property.propertyType]}
              {rooms ? ` · ${rooms}` : ''}
              {` · ${property.grossAreaM2} m²`}
            </p>
          </div>
        </div>
      </td>
      <td>
        {property.sellerType === 'AGENT' && property.agent ? (
          <div className="min-w-0">
            <Link href={`/admin/emlakcilar/${property.agent.id}`} className="block truncate font-semibold text-primary" title={property.agent.companyName}>{property.agent.companyName}</Link>
            <p className="text-xs text-[#4B5563]">Profesyonel · {ownerName(property)}</p>
            <p className="text-xs text-[#4B5563]">{property.agent.isActive ? 'Profil aktif' : 'Profil askıda'} · {property.agent.user.isActive ? 'Hesap aktif' : 'Hesap pasif'}</p>
          </div>
        ) : (
          <div className="min-w-0">
            <Link href={`/admin/kullanicilar/${property.owner?.id ?? ''}`} className="block truncate font-semibold text-primary">{ownerName(property)}</Link>
            <p className="text-xs text-[#4B5563]">Bireysel · {property.owner?.isActive ? 'Hesap aktif' : 'Hesap pasif'}</p>
          </div>
        )}
      </td>
      <td>
        <b>{money(property.price)}</b>
        <small className="block text-[#4B5563]">{listingTypeLabel[property.listingType]} · {property.district}, {property.city}</small>
      </td>
      <td>
        <div className="flex flex-wrap gap-1">
          <StatusPill status={property.status} />
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${blocked ? 'bg-red-100 text-red-800' : 'bg-[#f4f3ed] text-[#1F2933]'}`}>{blocked ? 'Yayın engellendi' : 'Engel yok'}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#f4f3ed] px-2 py-0.5 text-xs font-semibold text-[#1F2933]" title={(property.visibilityReasons ?? []).map(reasonLabel).join(' ')}>
            {property.publiclyVisible ? <Eye size={12} aria-hidden /> : <EyeOff size={12} aria-hidden />}
            {property.publiclyVisible ? 'Yayında' : 'Yayında değil'}
          </span>
          {property.deletedAt && <span className="rounded-full bg-[#f4f3ed] px-2 py-0.5 text-xs font-semibold">Silinmiş</span>}
        </div>
      </td>
      <td className="whitespace-nowrap text-sm">{formatUtcDate(property.createdAt)}</td>
      <td>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-border" aria-label="İşlemler" data-testid={`button-admin-property-actions-${property.id}`} onClick={(event) => onMenu(event.currentTarget)}>
              <MoreHorizontal size={16} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/admin/ilanlar/${property.id}`}>Detayı görüntüle</Link>
            </DropdownMenuItem>
            {!property.deletedAt && blocked && <DropdownMenuItem onSelect={() => onAction('unblock', property)}>Yayın engelini kaldır</DropdownMenuItem>}
            {!property.deletedAt && !blocked && <DropdownMenuItem onSelect={() => onAction('block', property)}>Yayınını engelle</DropdownMenuItem>}
            {property.publiclyVisible && !property.deletedAt && (
              <DropdownMenuItem asChild>
                <a href={`/ilan/${property.id}`} target="_blank" rel="noreferrer">Public ilanı görüntüle</a>
              </DropdownMenuItem>
            )}
            {!property.deletedAt && <DropdownMenuItem onSelect={() => onAction('delete', property)}>İlanı sil</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}

function StatusPill({ status }: { status: PropertyStatus }) {
  const tone = status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : status === 'SOLD' ? 'bg-blue-100 text-blue-800' : status === 'RENTED' ? 'bg-violet-100 text-violet-800' : 'bg-[#f4f3ed] text-[#1F2933]';
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{propertyStatusLabel[status]}</span>;
}

function Select({
  label,
  value,
  onChange,
  options,
  empty = 'Tümü',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
  empty?: string | null;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-[#4B5563]">
      {label}
      <select className={inputClass} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {empty !== null && <option value="">{empty}</option>}
        {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
      </select>
    </label>
  );
}
