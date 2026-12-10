import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import {
  ArrowRight,
  Building2,
  Clock3,
  Eye,
  HardHat,
  Home,
  Landmark,
  ShieldOff,
  UserX,
  Users,
} from 'lucide-react';
import {
  ChartFrame,
  ChartMessage,
  personName,
  PlatformTrendChart,
  type PlatformTrendPoint,
} from '@/components/admin/admin-charts';
import { AdminPropertyImage } from '@/components/admin/admin-property-image';
import { actorName, auditActionCopy, targetName } from '@/components/admin/audit-labels';
import { ChartPeriodPicker, periodPhrase, type ChartPreset } from '@/components/admin/chart-period';
import { applicationStatusColor, adminPalette } from '@/components/admin/palette';
import { applicantTitle, applicationTypeLabel } from '@/components/admin/professional-labels';
import {
  formatUtcBucket,
  formatUtcDate,
  presetRange,
  type ChartBucket,
} from '@/components/admin/utc-range';
import { EmptyState, ErrorState, money } from '@/components/market-ui';
import {
  useAdminAgentSummary,
  useAdminApplicationSummary,
  useAdminApps,
  useAdminDeveloperSummary,
  useAdminProjectSummary,
  useAdminAudit,
  useAdminProperties,
  useAdminPropertySummary,
  useAdminUserSummary,
} from '@/hooks/use-api';
import { ApiRequestError } from '@/lib/api-client';
import type {
  AdminAgentApplicationListItem,
  AdminAuditEntry,
  AdminProperty,
  ApplicationStatus,
} from '@/types/api';

const numberFormat = new Intl.NumberFormat('tr-TR');
const publishedColor = '#0F9B8E';

const statusLabels: Record<ApplicationStatus, string> = {
  DRAFT: 'Taslak',
  PENDING: 'İnceleme Bekleyen',
  APPROVED: 'Onaylanan',
  REJECTED: 'Reddedilen',
};

type Preset = ChartPreset;

function showError(error: unknown) {
  if (error instanceof TypeError) {
    return 'API sunucusuna bağlanılamadı.';
  }

  if (error instanceof ApiRequestError) {
    return error.message;
  }

  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function countText(value: number) {
  return numberFormat.format(value);
}

type TrendPoints = Array<{ bucketStart: string; count: number }>;

function mergeTrends(
  series: Record<'users' | 'agents' | 'developers' | 'properties' | 'projects', TrendPoints>,
  bucket: ChartBucket,
): PlatformTrendPoint[] {
  const maps = Object.fromEntries(
    Object.entries(series).map(([key, points]) => [key, new Map(points.map((point) => [point.bucketStart, point.count]))]),
  ) as Record<keyof typeof series, Map<string, number>>;
  const starts = [...new Set(Object.values(maps).flatMap((map) => [...map.keys()]))].sort();

  return starts.map((bucketStart) => {
    const value = (key: keyof typeof series) => maps[key].get(bucketStart) ?? 0;
    return {
      label: formatUtcBucket(bucketStart, bucket),
      users: value('users'),
      professionals: value('agents') + value('developers'),
      agents: value('agents'),
      developers: value('developers'),
      properties: value('properties'),
      projects: value('projects'),
    };
  });
}

function StatLink({
  href,
  label,
  value,
  hint,
  tone,
  icon,
  testId,
  loading,
  error,
  onRetry,
}: {
  href: string;
  label: string;
  value: number | null;
  hint: string;
  tone: string;
  icon: React.ReactNode;
  testId: string;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (loading) {
    return <article className="surface min-w-0 p-4" data-testid={`${testId}-loading`}><div className="skeleton h-16" /></article>;
  }

  if (error || value === null) {
    return (
      <article className="surface min-w-0 p-4" data-testid={`${testId}-error`}>
        <p className="text-sm font-semibold">{label}</p>
        <button type="button" className="mt-2 text-sm font-bold text-primary" onClick={onRetry}>Tekrar dene</button>
      </article>
    );
  }

  return (
    <Link href={href} className="surface flex min-w-0 items-center gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid={testId}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: tone }} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-[#1F2933]">{label}</span>
        <span className="mt-1 block font-display text-2xl font-extrabold text-[#1F2933]" data-testid={`${testId}-value`}>{countText(value)}</span>
        <span className="mt-1 block text-xs leading-snug text-[#4B5563]">{hint}</span>
      </span>
      <ArrowRight size={16} className="shrink-0 text-[#4B5563]" aria-hidden />
    </Link>
  );
}

function AttentionRow({
  href,
  label,
  value,
  tone,
  icon,
  testId,
  loading,
  error,
  onRetry,
}: {
  href: string;
  label: string;
  value: number | null;
  tone: string;
  icon: React.ReactNode;
  testId: string;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (loading) {
    return <div className="skeleton h-14" data-testid={`${testId}-loading`} />;
  }

  if (error || value === null) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl px-3 py-3" data-testid={`${testId}-error`}>
        <span className="truncate text-sm font-semibold text-[#1F2933]">{label}</span>
        <button type="button" className="shrink-0 text-sm font-bold text-primary" onClick={onRetry}>Tekrar dene</button>
      </div>
    );
  }

  return (
    <Link href={href} className="flex min-w-0 items-center gap-3 rounded-xl px-3 py-3 hover:bg-[#f4f3ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid={testId}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white" style={{ background: tone }} aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-[#1F2933]">{label}</span>
        <span className="block text-xs text-[#4B5563]">{countText(value)}</span>
      </span>
      <ArrowRight size={15} className="shrink-0 text-[#4B5563]" aria-hidden />
    </Link>
  );
}

function SectionHeading({ title, href, action }: { title: string; href: string; action: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="font-display text-lg font-bold text-[#1F2933]">{title}</h3>
      <Link href={href} className="shrink-0 text-sm font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{action}</Link>
    </div>
  );
}

function ApplicationRow({ item }: { item: AdminAgentApplicationListItem }) {
  const when = item.submittedAt ?? item.createdAt;

  return (
    <Link href={`/admin/basvurular/${item.id}`} className="grid min-w-0 gap-1 rounded-xl px-2 py-2 hover:bg-[#f4f3ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid={`row-dashboard-app-${item.id}`}>
      <span className="flex min-w-0 items-center justify-between gap-3">
        <span className="truncate font-semibold text-[#1F2933]">{applicantTitle(item)} <span className="text-xs font-normal text-[#4B5563]">· {applicationTypeLabel[item.applicationType]}</span></span>
        <span className="shrink-0 rounded-full bg-[#f4f3ed] px-2 py-1 text-[11px] font-semibold" style={{ color: item.status === 'DRAFT' ? adminPalette.neutralText : applicationStatusColor[item.status] }}>{statusLabels[item.status]}</span>
      </span>
      <span className="truncate text-xs text-[#4B5563]">{personName(item.user)} · {formatUtcDate(when)}</span>
    </Link>
  );
}

function PropertyRow({ property }: { property: AdminProperty }) {
  return (
    <Link href={`/admin/ilanlar/${property.id}`} className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-2 hover:bg-[#f4f3ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid={`row-dashboard-property-${property.id}`}>
      <AdminPropertyImage
        propertyId={property.id}
        fileId={property.coverImage?.fileId ?? null}
        alt=""
        className="h-12 w-16 shrink-0 rounded-lg"
        testId={`img-dashboard-property-${property.id}`}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-[#1F2933]">{property.title}</span>
        <span className="block truncate text-xs text-[#4B5563]">{property.city} / {property.district} · {property.sellerType === 'AGENT' ? 'Emlakçı' : property.sellerType === 'DEVELOPER' ? 'Müteahhit / firma' : 'Bireysel'}</span>
        <span className="block truncate text-xs text-[#4B5563]">{money(property.price)} · {property.publiclyVisible ? 'Yayında' : 'Yayında değil'}</span>
      </span>
    </Link>
  );
}

function AuditRow({ entry }: { entry: AdminAuditEntry }) {
  const copy = auditActionCopy(entry.action);
  const Icon = copy.icon;

  return (
    <div className="flex min-w-0 items-center gap-3 px-2 py-2" data-testid={`row-dashboard-audit-${entry.id}`}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white" style={{ background: copy.tone }} aria-hidden>
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-[#1F2933]">{copy.label}</span>
        <span className="block truncate text-xs text-[#4B5563]">{actorName(entry)} · {targetName(entry)}</span>
        <time className="block text-xs text-[#4B5563]" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString('tr-TR')}</time>
      </span>
    </div>
  );
}

export function AdminDashboardPanel() {
  const users = useAdminUserSummary({});
  const agents = useAdminAgentSummary({});
  const applications = useAdminApplicationSummary({});
  const developers = useAdminDeveloperSummary();
  const projects = useAdminProjectSummary();
  const properties = useAdminPropertySummary({});
  const [preset, setPreset] = useState<Preset>('30');
  const range = useMemo(() => presetRange(preset), [preset]);
  const userSeries = useAdminUserSummary(
    range ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket } : {},
    Boolean(range),
  );
  const agentSeries = useAdminAgentSummary(
    range ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket } : {},
    Boolean(range),
  );
  const propertySeries = useAdminPropertySummary(
    range ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket } : {},
    Boolean(range),
  );
  const developerSeries = useAdminDeveloperSummary(
    range ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket } : {},
    Boolean(range),
  );
  const projectSeries = useAdminProjectSummary(
    range ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket } : {},
    Boolean(range),
  );
  const seriesQueries = [userSeries, agentSeries, propertySeries, developerSeries, projectSeries];
  const recentApplications = useAdminApps({ page: 1, limit: 5, submitted: true });
  const recentProperties = useAdminProperties({ page: 1, limit: 5, deleted: 'false', sort: 'newest' });
  const recentAudits = useAdminAudit({ page: 1, limit: 5 });
  const trend = useMemo(() => {
    const registrations = userSeries.data?.registrations;
    const createdAgents = agentSeries.data?.created;
    const createdProperties = propertySeries.data?.created;
    const createdDevelopers = developerSeries.data?.created;
    const createdProjects = projectSeries.data?.created;

    if (!registrations || !createdAgents || !createdProperties || !createdDevelopers || !createdProjects || !range) {
      return null;
    }

    return mergeTrends(
      {
        users: registrations.points,
        agents: createdAgents.points,
        developers: createdDevelopers.points,
        properties: createdProperties.points,
        projects: createdProjects.points,
      },
      range.bucket,
    );
  }, [userSeries.data, agentSeries.data, propertySeries.data, developerSeries.data, projectSeries.data, range]);
  const seriesError = seriesQueries.find((query) => query.error)?.error ?? null;
  const seriesLoading = Boolean(range) && seriesQueries.some((query) => query.isLoading || query.isPlaceholderData);

  return (
    <div className="grid min-w-0 gap-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="font-display text-3xl font-extrabold text-[#1F2933]">Yönetim Paneli</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#4B5563]">YUVA platformunun genel durumunu takip edin.</p>
        </div>
        <ChartPeriodPicker preset={preset} onChange={setPreset} />
      </header>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Platform sayaçları">
        <StatLink href="/admin/kullanicilar" label="Toplam Kullanıcı" value={users.data ? users.data.total : null} hint="Kayıtlı hesap" tone={adminPalette.info} icon={<Users size={18} />} testId="stat-dashboard-users" loading={users.isLoading} error={users.error} onRetry={() => void users.refetch()} />
        <StatLink
          href="/admin/emlakcilar"
          label="Profesyonel Profiller"
          value={agents.data && developers.data ? agents.data.total + developers.data.total : null}
          hint={agents.data && developers.data ? `${agents.data.total} emlakçı · ${developers.data.types.CONTRACTOR.total} müteahhit · ${developers.data.types.CONSTRUCTION_COMPANY.total} firma` : 'Emlakçı, müteahhit ve firma'}
          tone={adminPalette.analytic}
          icon={<Building2 size={18} />}
          testId="stat-dashboard-agents"
          loading={agents.isLoading || developers.isLoading}
          error={agents.error ?? developers.error}
          onRetry={() => { void agents.refetch(); void developers.refetch(); }}
        />
        <StatLink href="/admin/ilanlar" label="Toplam İlan" value={properties.data ? properties.data.total : null} hint="Silinmemiş ilan" tone={adminPalette.positive} icon={<Home size={18} />} testId="stat-dashboard-properties" loading={properties.isLoading} error={properties.error} onRetry={() => void properties.refetch()} />
        <StatLink href="/admin/basvurular?status=PENDING" label="Bekleyen Başvuru" value={applications.data ? applications.data.statuses.PENDING : null} hint="İnceleme bekleyen" tone={adminPalette.pending} icon={<Clock3 size={18} />} testId="stat-dashboard-pending" loading={applications.isLoading} error={applications.error} onRetry={() => void applications.refetch()} />
        <StatLink href="/admin/ilanlar?publiclyVisible=true" label="Yayındaki İlan" value={properties.data ? properties.data.publiclyVisible : null} hint="Yayındaki ilanlar" tone={publishedColor} icon={<Eye size={18} />} testId="stat-dashboard-visible" loading={properties.isLoading} error={properties.error} onRetry={() => void properties.refetch()} />
        <StatLink href="/admin/projeler" label="Toplam Konut Projesi" value={projects.data ? projects.data.total : null} hint="Silinmemiş projeler" tone={adminPalette.suspended} icon={<Landmark size={18} />} testId="stat-dashboard-projects" loading={projects.isLoading} error={projects.error} onRetry={() => void projects.refetch()} />
        <StatLink href="/admin/projeler?publiclyVisible=true" label="Yayındaki Konut Projesi" value={projects.data ? projects.data.publiclyVisible : null} hint="Public görünür projeler" tone={publishedColor} icon={<Eye size={18} />} testId="stat-dashboard-projects-visible" loading={projects.isLoading} error={projects.error} onRetry={() => void projects.refetch()} />
        <StatLink href="/admin/ilanlar?moderationStatus=BLOCKED" label="Engellenen İlan" value={properties.data ? properties.data.moderation.BLOCKED : null} hint="Silinmemiş yayın engeli" tone={adminPalette.danger} icon={<ShieldOff size={18} />} testId="stat-dashboard-blocked" loading={properties.isLoading} error={properties.error} onRetry={() => void properties.refetch()} />
      </section>
      <ChartFrame
        title="Platform Gelişimi"
        description={`${periodPhrase(preset)} eklenen kullanıcı, profesyonel profil, ilan ve konut projesi. Toplam kayıt değildir.`}
        testId="chart-dashboard-trend"
      >
        {seriesLoading ? (
          <div className="skeleton h-64" data-testid="chart-dashboard-loading" />
        ) : seriesError ? (
          <ChartMessage title="Grafik yüklenemedi" text={showError(seriesError)} />
        ) : trend ? (
          <PlatformTrendChart points={trend} />
        ) : (
          <ChartMessage title="Zaman serisi yok" text="Bu aralık için serilerden biri dönmedi." />
        )}
      </ChartFrame>
      <section className="surface min-w-0 p-4 sm:p-5" aria-labelledby="dashboard-attention">
        <h3 id="dashboard-attention" className="font-display text-lg font-bold text-[#1F2933]">Takip Edilmesi Gereken Kayıtlar</h3>
        <p className="mt-1 text-sm text-[#4B5563]">Bu sayılar bilgi ve hızlı erişim içindir.</p>
        <div className="mt-3 grid gap-1 md:grid-cols-2">
          <AttentionRow href="/admin/basvurular?status=PENDING" label="Onay bekleyen profesyonel başvurular" value={applications.data ? applications.data.statuses.PENDING : null} tone={adminPalette.pending} icon={<Clock3 size={16} />} testId="link-dashboard-pending" loading={applications.isLoading} error={applications.error} onRetry={() => void applications.refetch()} />
          <AttentionRow href="/admin/emlakcilar?isActive=false" label="Askıya alınmış emlakçı profilleri" value={agents.data ? agents.data.suspended : null} tone={adminPalette.suspended} icon={<Building2 size={16} />} testId="link-dashboard-suspended" loading={agents.isLoading} error={agents.error} onRetry={() => void agents.refetch()} />
          <AttentionRow href="/admin/ilanlar?moderationStatus=BLOCKED" label="Yayın engeli bulunan ilanlar" value={properties.data ? properties.data.moderation.BLOCKED : null} tone={adminPalette.danger} icon={<ShieldOff size={16} />} testId="link-dashboard-blocked" loading={properties.isLoading} error={properties.error} onRetry={() => void properties.refetch()} />
          <AttentionRow href="/admin/muteahhitler?isActive=false" label="Askıya alınmış müteahhit / firma profilleri" value={developers.data ? developers.data.inactive : null} tone={adminPalette.suspended} icon={<HardHat size={16} />} testId="link-dashboard-developers-suspended" loading={developers.isLoading} error={developers.error} onRetry={() => void developers.refetch()} />
          <AttentionRow href="/admin/projeler?moderationStatus=BLOCKED" label="Yayın engeli bulunan konut projeleri" value={projects.data ? projects.data.moderation.BLOCKED : null} tone={adminPalette.danger} icon={<Landmark size={16} />} testId="link-dashboard-projects-blocked" loading={projects.isLoading} error={projects.error} onRetry={() => void projects.refetch()} />
          <AttentionRow href="/admin/kullanicilar?isActive=false" label="Pasif kullanıcı hesapları" value={users.data ? users.data.inactive : null} tone={adminPalette.neutralText} icon={<UserX size={16} />} testId="link-dashboard-inactive" loading={users.isLoading} error={users.error} onRetry={() => void users.refetch()} />
        </div>
      </section>
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <section className="surface min-w-0 p-4 sm:p-5">
          <SectionHeading title="Son profesyonel başvurular" href="/admin/basvurular?status=ALL" action="Tümünü Görüntüle" />
          {recentApplications.isLoading ? <div className="skeleton h-40" /> : recentApplications.isError ? <ErrorState message={showError(recentApplications.error)} retry={() => void recentApplications.refetch()} /> : recentApplications.data && recentApplications.data.items.length > 0 ? (
            <div className="grid gap-1">{recentApplications.data.items.map((item) => <ApplicationRow key={item.id} item={item} />)}</div>
          ) : <EmptyState title="Gönderilmiş başvuru yok" text="İncelemeye gönderilmiş başvuru bulunmuyor." />}
        </section>
        <section className="surface min-w-0 p-4 sm:p-5">
          <SectionHeading title="Son eklenen ilanlar" href="/admin/ilanlar" action="Tümünü Görüntüle" />
          {recentProperties.isLoading ? <div className="skeleton h-40" /> : recentProperties.isError ? <ErrorState message={showError(recentProperties.error)} retry={() => void recentProperties.refetch()} /> : recentProperties.data && recentProperties.data.items.length > 0 ? (
            <div className="grid gap-1">{recentProperties.data.items.map((property) => <PropertyRow key={property.id} property={property} />)}</div>
          ) : <EmptyState title="İlan yok" text="Silinmemiş ilan bulunmuyor." />}
        </section>
      </div>
      <section className="surface min-w-0 p-4 sm:p-5">
        <SectionHeading title="Son yönetim işlemleri" href="/admin/audit-logs" action="Tüm İşlemler" />
        <p className="mb-2 text-xs text-[#4B5563]">Ad ve hedef bilgisi güncel kayıttır, işlem anındaki kopya değildir.</p>
        {recentAudits.isLoading ? <div className="skeleton h-40" /> : recentAudits.isError ? <ErrorState message={showError(recentAudits.error)} retry={() => void recentAudits.refetch()} /> : recentAudits.data && recentAudits.data.items.length > 0 ? (
          <div className="grid gap-1">{recentAudits.data.items.map((entry) => <AuditRow key={entry.id} entry={entry} />)}</div>
        ) : <EmptyState title="İşlem kaydı yok" text="Henüz yönetim işlemi kaydı bulunmuyor." />}
      </section>
    </div>
  );
}
