import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { BadgeCheck, Building2, Home, PauseCircle } from 'lucide-react';
import { AdminAgentLogo } from '@/components/admin/admin-agent-logo';
import {
  ActivityBarChart,
  ChartFrame,
  ChartMessage,
  CountBarChart,
  DonutChart,
  MetricCard,
  personName,
  RegistrationChart,
} from '@/components/admin/admin-charts';
import { adminPalette, listingStatusColor } from '@/components/admin/palette';
import {
  customRange,
  formatUtcBucket,
  formatUtcDate,
  listDateOrder,
  presetRange,
  type ChartRange,
} from '@/components/admin/utc-range';
import { EmptyState, ErrorState, inputClass, Pagination } from '@/components/market-ui';
import { useAdminAgents, useAdminAgentSummary } from '@/hooks/use-api';
import { ApiRequestError } from '@/lib/api-client';
import type { AdminAgentListItem, AdminAgentSummary } from '@/types/api';

const numberFormat = new Intl.NumberFormat('tr-TR');

function showError(error: unknown) {
  if (error instanceof TypeError) {
    return 'API sunucusuna bağlanılamadı. Sunucu adresini, durumunu ve CORS ayarlarını kontrol edin.';
  }

  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 403) return 'Bu alana erişim reddedildi.';
    if (error.status === 404) return 'İstenen kayıt bulunamadı.';
    if (error.status >= 500) return 'Sunucu isteği tamamlayamadı. Tekrar deneyin.';
    return error.message;
  }

  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function countText(value: number) {
  return numberFormat.format(value);
}

export function AdminAgentsPanel() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const initialProfile = new URLSearchParams(search).get('isActive');
  const userId = new URLSearchParams(search).get('userId') ?? '';
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [profileActive, setProfileActive] = useState<'' | 'true' | 'false'>(
    initialProfile === 'true' || initialProfile === 'false' ? initialProfile : '',
  );
  const [accountActive, setAccountActive] = useState<'' | 'true' | 'false'>('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<'7' | '30' | '90' | '12' | 'custom'>('30');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const dateWarning = listDateOrder(createdFrom, createdTo);
  const range = useMemo(() => {
    if (preset === 'custom') {
      const custom = customRange(customFrom, customTo);
      return custom.ok ? custom.range : null;
    }

    return presetRange(preset);
  }, [preset, customFrom, customTo]);
  const summary = useAdminAgentSummary({});
  const series = useAdminAgentSummary(
    range
      ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket }
      : {},
    Boolean(range),
  );
  const agents = useAdminAgents(
    {
      page,
      limit: 20,
      ...(query ? { search: query } : {}),
      ...(profileActive ? { isActive: profileActive } : {}),
      ...(accountActive ? { userIsActive: accountActive } : {}),
      ...(city.trim() ? { city: city.trim() } : {}),
      ...(district.trim() ? { district: district.trim() } : {}),
      ...(userId ? { userId } : {}),
      ...(!dateWarning && createdFrom ? { createdFrom } : {}),
      ...(!dateWarning && createdTo ? { createdTo } : {}),
    },
    !dateWarning,
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim().replace(/\s+/g, ' ');
      setQuery((current) => {
        if (current !== next) setPage(1);
        return next;
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const clearFilters = () => {
    setSearchInput('');
    setQuery('');
    setProfileActive('');
    setAccountActive('');
    setCity('');
    setDistrict('');
    setCreatedFrom('');
    setCreatedTo('');
    setPage(1);
    if (userId) navigate('/admin/emlakcilar');
  };

  return (
    <div className="grid min-w-0 gap-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Emlakçı yönetimi</p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-[#1F2933]">Emlakçı Yönetimi</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[#4B5563]">
          Emlakçı profillerini, hesap durumlarını ve ilan portföylerini yönetin.
        </p>
      </header>
      <SummarySection summary={summary} />
      <section className="grid min-w-0 gap-4 xl:grid-cols-2">
        <ProfileDonut summary={summary} />
        <AccountStack summary={summary} />
      </section>
      <ChartRangeControls
        preset={preset}
        customFrom={customFrom}
        customTo={customTo}
        onPreset={setPreset}
        onCustomFrom={setCustomFrom}
        onCustomTo={setCustomTo}
        range={range}
      />
      <CreatedSeries series={series} range={range} />
      <section className="grid min-w-0 gap-4 xl:grid-cols-2">
        <CityChart summary={summary} />
        <PortfolioChart summary={summary} />
      </section>
      <section className="grid min-w-0 gap-4" aria-labelledby="admin-agent-list-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="admin-agent-list-title" className="font-display text-2xl font-bold">Emlakçı listesi</h3>
            <p className="mt-1 text-sm text-[#4B5563]">
              {agents.data
                ? `${countText(agents.data.total)} profil bu filtreyle eşleşiyor. Global sayaçlar bu listeden bağımsızdır.`
                : 'Filtre sonucu liste toplamından gelir. Global sayaçlar ayrıdır.'}
            </p>
          </div>
          <button type="button" onClick={clearFilters} className="text-sm font-semibold text-primary">
            Filtreleri temizle
          </button>
        </div>
        {userId && (
          <p className="text-sm text-[#4B5563]">
            Kullanıcı filtresi açık. <Link href="/admin/emlakcilar" className="font-semibold text-primary">Filtreyi kaldır</Link>
          </p>
        )}
        <div className="surface grid min-w-0 gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
          <label className="grid gap-1 text-sm font-semibold xl:col-span-3">
            Arama
            <input
              className={inputClass}
              placeholder="Firma adı, ad soyad, e-posta, telefon veya vergi numarası"
              data-testid="input-admin-agents-search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Profil durumu
            <select
              className={inputClass}
              aria-label="Profil durumu filtresi"
              data-testid="select-admin-agents-active"
              value={profileActive}
              onChange={(event) => {
                setProfileActive(event.target.value as '' | 'true' | 'false');
                setPage(1);
              }}
            >
              <option value="">Tümü</option>
              <option value="true">Aktif</option>
              <option value="false">Askıda</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Hesap durumu
            <select
              className={inputClass}
              aria-label="Hesap durumu filtresi"
              data-testid="select-admin-agents-account"
              value={accountActive}
              onChange={(event) => {
                setAccountActive(event.target.value as '' | 'true' | 'false');
                setPage(1);
              }}
            >
              <option value="">Tümü</option>
              <option value="true">Aktif</option>
              <option value="false">Pasif</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Şehir
            <input
              className={inputClass}
              data-testid="input-admin-agents-city"
              value={city}
              onChange={(event) => {
                setCity(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            İlçe
            <input
              className={inputClass}
              data-testid="input-admin-agents-district"
              value={district}
              onChange={(event) => {
                setDistrict(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Oluşturulma başlangıcı
            <input
              className={inputClass}
              type="date"
              data-testid="input-admin-agents-created-from"
              value={createdFrom}
              onChange={(event) => {
                setCreatedFrom(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Oluşturulma bitişi
            <input
              className={inputClass}
              type="date"
              data-testid="input-admin-agents-created-to"
              value={createdTo}
              onChange={(event) => {
                setCreatedTo(event.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
        <p className="text-xs text-[#4B5563]">
          Şehir ve ilçe, kayıtlı firma metin alanlarıdır. Oluşturulma tarihi UTC gün sınırlarını kullanır. Zaman grafiği bu listeyi değiştirmez.
        </p>
        {dateWarning && <p role="alert" className="text-sm text-destructive">{dateWarning}</p>}
        {dateWarning ? null : agents.isLoading ? (
          <div className="surface p-6"><div className="skeleton h-48" /></div>
        ) : agents.error ? (
          <ErrorState retry={() => { void agents.refetch(); }} message={showError(agents.error)} />
        ) : agents.data && agents.data.items.length === 0 ? (
          <EmptyState title="Emlakçı kaydı bulunamadı" text="Bu filtrelerle eşleşen profil yok." />
        ) : agents.data ? (
          <>
            <AgentTable items={agents.data.items} />
            <Pagination page={agents.data.page} limit={agents.data.limit} total={agents.data.total} onChange={setPage} />
          </>
        ) : null}
      </section>
    </div>
  );
}

function SummarySection({ summary }: { summary: ReturnType<typeof useAdminAgentSummary> }) {
  if (summary.isLoading && !summary.data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((item) => <div key={item} className="surface p-4"><div className="skeleton h-20" /></div>)}
      </div>
    );
  }

  if (summary.error && !summary.data) {
    return <ErrorState retry={() => { void summary.refetch(); }} message="Emlakçı özeti yüklenemedi. Liste aşağıda kullanılabilir." />;
  }

  if (!summary.data) return null;
  const data = summary.data;

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard
        label="Toplam Emlakçı"
        value={countText(data.total)}
        hint="Kayıtlı emlakçı profilleri"
        tone={adminPalette.brand}
        icon={<Building2 size={20} />}
        testId="stat-admin-agents-total"
      />
      <MetricCard
        label="Aktif Profil"
        value={countText(data.active)}
        hint={`${countText(data.publiclyVisible)} profil public görünür`}
        tone={adminPalette.positive}
        icon={<BadgeCheck size={20} />}
        testId="stat-admin-agents-active"
      />
      <MetricCard
        label="Askıdaki Profil"
        value={countText(data.suspended)}
        hint="Public erişime kapalı profiller"
        tone={adminPalette.danger}
        icon={<PauseCircle size={20} />}
        testId="stat-admin-agents-suspended"
      />
      <MetricCard
        label="Profesyonel İlan"
        value={countText(data.listingSummary.total)}
        hint={`${countText(data.listingSummary.publiclyVisible)} ilan public görünür`}
        tone={adminPalette.info}
        icon={<Home size={20} />}
        testId="stat-admin-agents-listings"
      />
    </div>
  );
}

function ProfileDonut({ summary }: { summary: ReturnType<typeof useAdminAgentSummary> }) {
  return (
    <ChartFrame
      title="Profil durum dağılımı"
      description="Aktif ve askıdaki profiller. Public görünür profil, aktif profilin alt kümesidir."
      testId="chart-admin-agent-profile"
    >
      <ChartBody query={summary} empty="Profil özeti yüklenemedi.">
        {(data) => (
          <>
            <DonutChart
              center={countText(data.total)}
              unit="Profil"
              slices={[
                { key: 'active', label: 'Aktif profil', value: data.active, color: adminPalette.positive },
                { key: 'suspended', label: 'Askıdaki profil', value: data.suspended, color: adminPalette.danger },
              ]}
            />
            <p className="mt-3 text-sm text-[#4B5563]">
              Public görünür profil: {countText(data.publiclyVisible)}
            </p>
          </>
        )}
      </ChartBody>
    </ChartFrame>
  );
}

function AccountStack({ summary }: { summary: ReturnType<typeof useAdminAgentSummary> }) {
  return (
    <ChartFrame
      title="Profil ve kullanıcı hesabı"
      description="Profil aktifliği ile bağlı kullanıcı hesabının aktifliği birbirinden bağımsızdır."
      testId="chart-admin-agent-accounts"
    >
      <ChartBody query={summary} empty="Hesap dağılımı yüklenemedi.">
        {(data) => {
          const accounts = data.profileAccounts;
          const summed =
            accounts.activeProfileActiveAccount +
            accounts.activeProfileInactiveAccount +
            accounts.suspendedProfileActiveAccount +
            accounts.suspendedProfileInactiveAccount;

          return (
            <>
              <div className="overflow-x-auto">
                <div className="min-w-[420px]">
                  <ActivityBarChart
                    yWidth={148}
                    activeName="Aktif kullanıcı hesabı"
                    inactiveName="Pasif kullanıcı hesabı"
                    rows={[
                      {
                        label: 'Aktif profiller',
                        active: accounts.activeProfileActiveAccount,
                        inactive: accounts.activeProfileInactiveAccount,
                      },
                      {
                        label: 'Askıdaki profiller',
                        active: accounts.suspendedProfileActiveAccount,
                        inactive: accounts.suspendedProfileInactiveAccount,
                      },
                    ]}
                  />
                </div>
              </div>
              <ul className="mt-3 grid gap-1 text-sm text-[#1F2933]">
                <li>Aktif profil, aktif hesap: {countText(accounts.activeProfileActiveAccount)}</li>
                <li>Aktif profil, pasif hesap: {countText(accounts.activeProfileInactiveAccount)}</li>
                <li>Askıdaki profil, aktif hesap: {countText(accounts.suspendedProfileActiveAccount)}</li>
                <li>Askıdaki profil, pasif hesap: {countText(accounts.suspendedProfileInactiveAccount)}</li>
              </ul>
              {summed !== data.total && (
                <p role="alert" className="mt-2 text-sm text-destructive">Dört durumun toplamı genel profil sayısıyla örtüşmüyor.</p>
              )}
            </>
          );
        }}
      </ChartBody>
    </ChartFrame>
  );
}

function CreatedSeries({
  series,
  range,
}: {
  series: ReturnType<typeof useAdminAgentSummary>;
  range: ChartRange | null;
}) {
  return (
    <ChartFrame
      title="Yeni emlakçı profilleri"
      description="Seçilen aralıkta oluşturulan emlakçı profilleri. Başvuru tarihi veya son aktivasyon tarihi değildir."
      testId="chart-admin-agent-created"
    >
      {!range ? (
        <ChartMessage title="Aralık geçersiz" text="Zaman serisi için geçerli bir UTC aralığı seçin. Global sayaçlar değişmez." />
      ) : series.isLoading && !series.data ? (
        <div className="skeleton h-56" />
      ) : series.error ? (
        <ErrorState retry={() => { void series.refetch(); }} message="Zaman serisi yüklenemedi. Global sayaçlar duruyor." />
      ) : series.data?.created ? (
        <>
          <RegistrationChart
            seriesName="Yeni profil"
            points={series.data.created.points.map((point) => ({
              label: formatUtcBucket(point.bucketStart, series.data.created?.bucket ?? range.bucket),
              count: point.count,
            }))}
          />
          <p className="mt-3 text-sm text-[#4B5563]">
            {range.label}: {countText(series.data.created.total)} yeni profil. Kovalar UTC başlangıcıdır.
          </p>
        </>
      ) : (
        <ChartMessage title="Seri yok" text="Bu aralık için zaman serisi dönmedi." />
      )}
    </ChartFrame>
  );
}

function CityChart({ summary }: { summary: ReturnType<typeof useAdminAgentSummary> }) {
  return (
    <ChartFrame
      title="Şehir dağılımı"
      description="Kayıtlı firma şehir alanına dayanır. İlanların bulunduğu şehirler veya koordinat dağılımı değildir."
      testId="chart-admin-agent-cities"
    >
      <ChartBody query={summary} empty="Şehir dağılımı yüklenemedi.">
        {(data) => {
          const rows = [
            ...data.cities.items.map((item) => ({ label: item.city, count: item.count })),
            ...(data.cities.otherCount > 0 ? [{ label: 'Diğer', count: data.cities.otherCount }] : []),
            ...(data.cities.blankCount > 0 ? [{ label: 'Belirtilmemiş', count: data.cities.blankCount }] : []),
          ];

          if (rows.length === 0) {
            return <ChartMessage title="Şehir kaydı yok" text="Adlandırılmış veya boş şehir sayacı bulunmuyor." />;
          }

          return (
            <>
              <CountBarChart rows={rows} seriesName="Profil" color={adminPalette.info} yWidth={188} />
              <p className="mt-3 text-sm text-[#4B5563]">
                Farklı şehir yazımı: {countText(data.cities.distinctCount)}. Benzer yazımlar birleştirilmez.
              </p>
            </>
          );
        }}
      </ChartBody>
    </ChartFrame>
  );
}

function PortfolioChart({ summary }: { summary: ReturnType<typeof useAdminAgentSummary> }) {
  return (
    <ChartFrame
      title="Profesyonel ilan portföyü"
      description="Bütün emlakçı profillerinin silinmemiş profesyonel ilanları. Bireysel ilanlar dahil değildir."
      testId="chart-admin-agent-portfolio"
    >
      <ChartBody query={summary} empty="Portföy özeti yüklenemedi.">
        {(data) => {
          const listing = data.listingSummary;
          const slices = [
            { key: 'active', label: 'Aktif', value: listing.active, color: listingStatusColor.active },
            { key: 'inactive', label: 'Pasif', value: listing.inactive, color: listingStatusColor.inactive },
            { key: 'sold', label: 'Satıldı', value: listing.sold, color: listingStatusColor.sold },
            { key: 'rented', label: 'Kiralandı', value: listing.rented, color: listingStatusColor.rented },
          ];

          if (slices.every((slice) => slice.value === 0)) {
            return (
              <ChartMessage
                title="Profesyonel ilan yok"
                text={`Public görünür ilan: ${countText(listing.publiclyVisible)}.`}
              />
            );
          }

          return (
            <>
              <DonutChart center={countText(listing.total)} unit="İlan" slices={slices} />
              <p className="mt-3 text-sm text-[#4B5563]">
                Public görünür ilan: {countText(listing.publiclyVisible)}. Bu sayı ayrı bir ilan kategorisi değildir.
              </p>
            </>
          );
        }}
      </ChartBody>
    </ChartFrame>
  );
}

function ChartBody({
  query,
  empty,
  children,
}: {
  query: ReturnType<typeof useAdminAgentSummary>;
  empty: string;
  children: (data: AdminAgentSummary) => ReactNode;
}) {
  if (query.isLoading && !query.data) return <div className="skeleton h-56" />;
  if (query.error && !query.data) {
    return <ErrorState retry={() => { void query.refetch(); }} message={empty} />;
  }
  if (!query.data) return null;
  return <>{children(query.data)}</>;
}

function AgentTable({ items }: { items: AdminAgentListItem[] }) {
  return (
    <div className="surface min-w-0 overflow-x-auto">
      <table className="data-table min-w-[760px]">
        <thead>
          <tr>
            <th>Firma</th>
            <th>Kullanıcı</th>
            <th>İletişim</th>
            <th>Durum</th>
            <th>Portföy</th>
            <th>Tarih</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((agent) => (
            <tr key={agent.id} data-testid={`row-admin-agent-${agent.id}`}>
              <td>
                <div className="flex min-w-0 items-center gap-3">
                  <AdminAgentLogo agentId={agent.id} fileId={agent.logo?.fileId ?? null} companyName={agent.companyName} />
                  <div className="min-w-0">
                    <b className="block break-words">{agent.companyName}</b>
                    <small className="break-words">{agent.city || 'Şehir belirtilmemiş'}, {agent.district || 'İlçe belirtilmemiş'}</small>
                  </div>
                </div>
              </td>
              <td>
                <b className="block break-words">{personName(agent.user)}</b>
                <small className="break-all">{agent.user.email}</small>
              </td>
              <td>
                <span className="block break-all">{agent.phone || 'Telefon belirtilmemiş'}</span>
                <small className="break-all">{agent.email || 'E-posta belirtilmemiş'}</small>
              </td>
              <td>
                <span className={`block text-xs font-semibold ${agent.isActive ? 'text-emerald-800' : 'text-rose-800'}`}>
                  Profil: {agent.isActive ? 'Aktif' : 'Askıda'}
                </span>
                <span className={`block text-xs font-semibold ${agent.user.isActive ? 'text-emerald-800' : 'text-[#4B5563]'}`}>
                  Hesap: {agent.user.isActive ? 'Aktif' : 'Pasif'}
                </span>
              </td>
              <td>
                <span className="block">{countText(agent.listingSummary.total)} ilan</span>
                <small>Yayında: {countText(agent.listingSummary.publiclyVisible)}</small>
              </td>
              <td>{formatUtcDate(agent.createdAt)}</td>
              <td>
                <Link href={`/admin/emlakcilar/${agent.id}`} className="text-sm font-bold text-primary" data-testid={`link-admin-agent-${agent.id}`}>
                  Detay
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartRangeControls({
  preset,
  customFrom,
  customTo,
  onPreset,
  onCustomFrom,
  onCustomTo,
  range,
}: {
  preset: '7' | '30' | '90' | '12' | 'custom';
  customFrom: string;
  customTo: string;
  onPreset: (preset: '7' | '30' | '90' | '12' | 'custom') => void;
  onCustomFrom: (value: string) => void;
  onCustomTo: (value: string) => void;
  range: ChartRange | null;
}) {
  const custom = preset === 'custom' ? customRange(customFrom, customTo) : null;

  return (
    <div className="surface grid gap-3 p-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Yeni profil grafik aralığı">
        {([
          ['7', 'Son 7 gün'],
          ['30', 'Son 30 gün'],
          ['90', 'Son 90 gün'],
          ['12', 'Son 12 ay'],
          ['custom', 'Özel aralık'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={preset === value}
            onClick={() => onPreset(value)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${preset === value ? 'bg-primary text-white' : 'bg-[#f4f3ed] text-[#1F2933]'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold">
            UTC başlangıç
            <input className={inputClass} type="date" value={customFrom} onChange={(event) => onCustomFrom(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            UTC bitiş
            <input className={inputClass} type="date" value={customTo} onChange={(event) => onCustomTo(event.target.value)} />
          </label>
        </div>
      )}
      <p className="text-xs text-[#4B5563]">
        {range
          ? `${range.label}. Bu seçim yalnız yeni profil zaman serisini değiştirir.`
          : custom && !custom.ok
            ? custom.message
            : 'Özel aralık tamamlanınca zaman serisi istenir.'}
      </p>
    </div>
  );
}
