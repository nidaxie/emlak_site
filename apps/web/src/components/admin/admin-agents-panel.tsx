import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { markAdminDetail, saveAdminList, takeAdminListState } from '@/components/admin/admin-list-memory';
import { BadgeCheck, Building2, Home, PauseCircle } from 'lucide-react';
import { AdminAgentLogo } from '@/components/admin/admin-agent-logo';
import {
  ChartFrame,
  ChartMessage,
  MetricCard,
  percentLabel,
  personName,
  RegistrationChart,
} from '@/components/admin/admin-charts';
import { ChartPeriodPicker, periodPhrase, type ChartPreset } from '@/components/admin/chart-period';
import { adminPalette } from '@/components/admin/palette';
import {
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

type AgentListMemory = {
  searchInput: string;
  query: string;
  profileActive: '' | 'true' | 'false';
  accountActive: '' | 'true' | 'false';
  city: string;
  district: string;
  createdFrom: string;
  createdTo: string;
  page: number;
};

export function AdminAgentsPanel() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const [restored] = useState(() => takeAdminListState<AgentListMemory>('agents'));
  const params = new URLSearchParams(search);
  const initialProfile = params.get('isActive');
  const initialAccount = params.get('userIsActive');
  const userId = params.get('userId') ?? '';
  const initialQuery = params.get('search') ?? '';
  const [searchInput, setSearchInput] = useState(restored?.searchInput ?? initialQuery);
  const [query, setQuery] = useState(restored?.query ?? initialQuery);
  const [profileActive, setProfileActive] = useState<'' | 'true' | 'false'>(
    restored?.profileActive ?? (initialProfile === 'true' || initialProfile === 'false' ? initialProfile : ''),
  );
  const [accountActive, setAccountActive] = useState<'' | 'true' | 'false'>(
    restored?.accountActive ?? (initialAccount === 'true' || initialAccount === 'false' ? initialAccount : ''),
  );
  const [city, setCity] = useState(restored?.city ?? params.get('city') ?? '');
  const [district, setDistrict] = useState(restored?.district ?? params.get('district') ?? '');
  const [createdFrom, setCreatedFrom] = useState(restored?.createdFrom ?? params.get('createdFrom') ?? '');
  const [createdTo, setCreatedTo] = useState(restored?.createdTo ?? params.get('createdTo') ?? '');
  const [page, setPage] = useState(restored?.page ?? (Math.max(1, Number(params.get('page') ?? '1') || 1)));
  const [preset, setPreset] = useState<ChartPreset>('30');
  const dateWarning = listDateOrder(createdFrom, createdTo);
  const range = useMemo(() => presetRange(preset), [preset]);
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
    const queryText = new URLSearchParams();
    if (query) queryText.set('search', query);
    if (profileActive) queryText.set('isActive', profileActive);
    if (accountActive) queryText.set('userIsActive', accountActive);
    if (city.trim()) queryText.set('city', city.trim());
    if (district.trim()) queryText.set('district', district.trim());
    if (userId) queryText.set('userId', userId);
    if (createdFrom) queryText.set('createdFrom', createdFrom);
    if (createdTo) queryText.set('createdTo', createdTo);
    if (page > 1) queryText.set('page', String(page));
    const next = queryText.toString();
    saveAdminList('agents', next ? `?${next}` : '', {
      searchInput, query, profileActive, accountActive, city, district, createdFrom, createdTo, page,
    });
  }, [searchInput, query, profileActive, accountActive, city, district, createdFrom, createdTo, page, userId]);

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
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Emlakçı yönetimi</p>
          <h2 className="mt-1 font-display text-3xl font-extrabold text-[#1F2933]">Emlakçı Yönetimi</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#4B5563]">
            Emlakçı profillerini, hesap durumlarını ve ilan portföylerini yönetin.
          </p>
        </div>
        <ChartPeriodPicker preset={preset} onChange={setPreset} />
      </header>
      <SummarySection summary={summary} />
      <section className="grid min-w-0 items-stretch gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CreatedSeries series={series} range={range} preset={preset} />
        <CityChart summary={summary} />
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
        <p className="text-xs text-[#4B5563]">Grafik aralığı bu listeyi değiştirmez.</p>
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
        hint={`${countText(data.publiclyVisible)} yayında olan profil`}
        tone={adminPalette.positive}
        icon={<BadgeCheck size={20} />}
        testId="stat-admin-agents-active"
      />
      <MetricCard
        label="Askıdaki Profil"
        value={countText(data.suspended)}
        hint="Askıya alınan profiller"
        tone={adminPalette.suspended}
        icon={<PauseCircle size={20} />}
        testId="stat-admin-agents-suspended"
      />
      <MetricCard
        label="Profesyonel İlan"
        value={countText(data.listingSummary.total)}
        hint={`${countText(data.listingSummary.publiclyVisible)} yayındaki ilan`}
        tone={adminPalette.info}
        icon={<Home size={20} />}
        testId="stat-admin-agents-listings"
      />
    </div>
  );
}

function CreatedSeries({
  series,
  range,
  preset,
}: {
  series: ReturnType<typeof useAdminAgentSummary>;
  range: ChartRange;
  preset: ChartPreset;
}) {
  return (
    <ChartFrame
      className="h-full"
      title="Yeni emlakçı profilleri"
      description={`${periodPhrase(preset)} oluşturulan emlakçı profilleri.`}
      testId="chart-admin-agent-created"
    >
      {series.isLoading && !series.data ? (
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
            {range.label}: {countText(series.data.created.total)} yeni profil.
          </p>
        </>
      ) : (
        <ChartMessage title="Seri yok" text="Bu aralık için zaman serisi dönmedi." />
      )}
    </ChartFrame>
  );
}

function cityMatchKey(city: string) {
  return city.trim().toLocaleLowerCase('tr-TR');
}

function cityDistributionRows(cities: AdminAgentSummary['cities']) {
  const named = new Map<string, { label: string; labelCount: number; count: number }>();

  for (const item of cities.items) {
    const label = item.city.trim();
    if (!label || item.count <= 0) continue;
    const key = cityMatchKey(label);
    const current = named.get(key);
    if (!current) {
      named.set(key, { label, labelCount: item.count, count: item.count });
      continue;
    }
    current.count += item.count;
    if (
      item.count > current.labelCount
      || (item.count === current.labelCount && label.localeCompare(current.label, 'tr') < 0)
    ) {
      current.label = label;
      current.labelCount = item.count;
    }
  }

  const rows = [...named.entries()].map(([key, row]) => ({ key: `city:${key}`, label: row.label, count: row.count }));
  if (cities.otherCount > 0) rows.push({ key: 'other', label: 'Diğer', count: cities.otherCount });
  if (cities.blankCount > 0) rows.push({ key: 'blank', label: 'Belirtilmemiş', count: cities.blankCount });
  rows.sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'tr'));

  return rows;
}

function CityChart({ summary }: { summary: ReturnType<typeof useAdminAgentSummary> }) {
  return (
    <ChartFrame
      className="h-full"
      title="Şehir dağılımı"
      description="Emlakçıların kayıtlı oldukları şehirlere göre dağılımı."
      testId="chart-admin-agent-cities"
    >
      <ChartBody query={summary} empty="Şehir dağılımı yüklenemedi.">
        {(data) => {
          const rows = cityDistributionRows(data.cities);
          const total = rows.reduce((sum, row) => sum + row.count, 0);

          if (rows.length === 0 || total <= 0) {
            return <ChartMessage title="Şehir kaydı yok" text="Adlandırılmış veya boş şehir sayacı bulunmuyor." />;
          }

          return (
            <ul className="grid min-w-0 gap-3">
              {rows.map((row) => {
                const share = Math.min(100, (row.count / total) * 100);
                return (
                  <li key={row.key} className="min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 break-words text-sm font-semibold text-[#1F2933]">{row.label}</span>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-[#1F2933]">{countText(row.count)}</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#E6EEF7]" aria-hidden>
                      <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: adminPalette.info }} />
                    </div>
                    <p className="mt-1 text-xs text-[#4B5563]">{percentLabel(row.count, total)}</p>
                  </li>
                );
              })}
            </ul>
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
                <span className={`block text-xs font-semibold ${agent.isActive ? 'text-emerald-800' : 'text-orange-800'}`}>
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
                <Link href={`/admin/emlakcilar/${agent.id}`} className="text-sm font-bold text-primary" data-testid={`link-admin-agent-${agent.id}`} onClick={() => markAdminDetail('agents')}>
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
