import { Link } from 'wouter';
import {
  Ban,
  CheckCircle2,
  Construction,
  Eye,
  FileClock,
  FolderKanban,
  FolderPlus,
  PauseCircle,
  Plus,
} from 'lucide-react';
import {
  ChartFrame,
  ChartMessage,
  DonutChart,
  MetricCard,
} from '@/components/admin/admin-charts';
import { adminPalette } from '@/components/admin/palette';
import {
  constructionStatusLabel,
  developerTypeLabel,
} from '@/components/admin/professional-labels';
import { ListingCover, ProfileMark, showError } from '@/components/agent/agent-property-ui';
import { ErrorState } from '@/components/market-ui';
import {
  useDeveloperProfile,
  useDeveloperPropertySummary,
  useOwnedProjectSummary,
  useOwnedProjects,
} from '@/hooks/use-developer';
import { projectPublication } from '@/components/developer/project-ui';

const DEV = '/proje-paneli';
const fmt = (value: number) => new Intl.NumberFormat('tr-TR').format(value);

export function DeveloperOverview() {
  const profile = useDeveloperProfile();
  const summary = useOwnedProjectSummary();
  const recent = useOwnedProjects({ limit: 5 });
  const listings = useDeveloperPropertySummary();
  const suspended = profile.data?.isActive === false;
  const s = summary.data;

  const cards = s
    ? [
        { label: 'Toplam Proje', value: s.total, hint: 'Silinmemiş tüm projeler', tone: adminPalette.info, icon: <FolderKanban size={20} />, testId: 'stat-projects-total' },
        { label: 'Yayında', value: s.publiclyVisible, hint: 'Ziyaretçilere görünen projeler', tone: adminPalette.positive, icon: <Eye size={20} />, testId: 'stat-projects-live' },
        { label: 'Taslak', value: s.draft, hint: 'Henüz yayınlanmamış', tone: adminPalette.neutral, icon: <FileClock size={20} />, testId: 'stat-projects-draft' },
        { label: 'Pasif', value: s.inactive, hint: 'Yayından kaldırılmış', tone: adminPalette.pending, icon: <PauseCircle size={20} />, testId: 'stat-projects-inactive' },
        { label: 'Yapım Aşamasında', value: s.construction.UNDER_CONSTRUCTION, hint: 'İnşaat durumu: yapım aşamasında', tone: adminPalette.analytic, icon: <Construction size={20} />, testId: 'stat-projects-under-construction' },
        { label: 'Tamamlanan', value: s.construction.COMPLETED, hint: 'İnşaat durumu: tamamlandı', tone: adminPalette.brand, icon: <CheckCircle2 size={20} />, testId: 'stat-projects-completed' },
      ]
    : [];
  const slices = s
    ? [
        { key: 'PLANNED', label: constructionStatusLabel.PLANNED, value: s.construction.PLANNED, color: adminPalette.info },
        { key: 'UNDER_CONSTRUCTION', label: constructionStatusLabel.UNDER_CONSTRUCTION, value: s.construction.UNDER_CONSTRUCTION, color: adminPalette.pending },
        { key: 'COMPLETED', label: constructionStatusLabel.COMPLETED, value: s.construction.COMPLETED, color: adminPalette.positive },
        { key: 'UNSET', label: 'Belirtilmedi', value: s.construction.UNSET, color: adminPalette.neutral },
      ]
    : [];

  return (
    <div className="grid min-w-0 gap-5" data-testid="developer-overview">
      {suspended && (
        <div role="status" data-testid="text-developer-suspended" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          Profesyonel profiliniz askıya alınmıştır. Proje ve ilan işlemleri geçici olarak kullanılamaz.
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-extrabold">Genel Bakış</h1>
          <p className="mt-1 text-sm text-muted-foreground">Projelerinizin ve ilanlarınızın güncel durumu.</p>
        </div>
        {!suspended && (
          <div className="flex flex-wrap gap-2">
            <Link href={`${DEV}/projeler/yeni`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white" data-testid="link-quick-new-project"><FolderPlus size={16} />Yeni Proje</Link>
            <Link href={`${DEV}/ilanlar/yeni`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-white px-4 text-sm font-semibold" data-testid="link-quick-new-property"><Plus size={16} />Yeni İlan</Link>
          </div>
        )}
      </div>

      {summary.error ? (
        <ErrorState retry={() => { void summary.refetch(); }} message={showError(summary.error)} />
      ) : !s ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-24" />)}</div>
      ) : (
        <>
          {s.blocked > 0 && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" data-testid="alert-blocked-projects">
              <Ban size={16} className="mr-1 inline" aria-hidden /> {fmt(s.blocked)} projenin yayını yönetici tarafından engellendi. Engeli yalnızca yönetici kaldırabilir.{' '}
              <Link href={`${DEV}/projeler?view=blocked`} className="font-semibold underline">Engelli projeleri gör</Link>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((card) => <MetricCard key={card.testId} {...card} value={fmt(card.value)} />)}
          </div>
        </>
      )}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <ChartFrame title="İnşaat durumu dağılımı" description="Projelerinizin beyan edilen inşaat durumuna göre dağılımı." testId="chart-construction-status">
          {!s ? <div className="skeleton h-48" /> : s.total === 0 ? <ChartMessage title="Henüz proje yok" text="İlk projenizi oluşturduğunuzda dağılım burada görünür." /> : <DonutChart slices={slices} center={fmt(s.total)} unit="Proje" />}
        </ChartFrame>

        <section className="surface min-w-0 p-4 sm:p-5" aria-labelledby="recent-projects-heading" data-testid="section-recent-projects">
          <div className="flex items-center justify-between gap-2">
            <h2 id="recent-projects-heading" className="font-display text-lg font-bold">Son projeler</h2>
            <Link href={`${DEV}/projeler`} className="text-sm font-semibold text-primary">Tümü</Link>
          </div>
          {recent.error ? (
            <ErrorState retry={() => { void recent.refetch(); }} message={showError(recent.error)} />
          ) : recent.isLoading ? (
            <div className="skeleton mt-4 h-40" />
          ) : !recent.data?.items.length ? (
            <p className="mt-4 text-sm text-muted-foreground">Henüz projeniz yok. <Link href={`${DEV}/projeler/yeni`} className="font-semibold text-primary">İlk projenizi oluşturun.</Link></p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {recent.data.items.map((project) => {
                const pub = projectPublication(project);
                return (
                  <li key={project.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-2">
                    <ListingCover url={project.coverImageUrl} title={project.name || 'Adsız proje'} className="h-12 w-16 shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <Link href={`${DEV}/projeler/${project.id}/duzenle`} className="block truncate text-sm font-semibold hover:text-primary">{project.name || 'Adsız proje'}</Link>
                      <p className="truncate text-xs text-muted-foreground">{[project.district, project.city].filter(Boolean).join(', ') || 'Konum girilmedi'} · {project.totalUnits} konut</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${pub.tone}`}>{pub.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <section className="surface min-w-0 p-4 sm:p-5" aria-labelledby="listing-summary-heading" data-testid="section-listing-summary">
          <div className="flex items-center justify-between gap-2">
            <h2 id="listing-summary-heading" className="font-display text-lg font-bold">İlan özeti</h2>
            <Link href={`${DEV}/ilanlar`} className="text-sm font-semibold text-primary">İlanlarım</Link>
          </div>
          {listings.error ? (
            <ErrorState retry={() => { void listings.refetch(); }} message={showError(listings.error)} />
          ) : !listings.data ? (
            <div className="skeleton mt-4 h-20" />
          ) : (
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              {([['Toplam', listings.data.total], ['Yayında', listings.data.publiclyVisible], ['Taslak', listings.data.draft], ['Pasif', listings.data.inactive]] as const).map(([label, value]) => (
                <div key={label} className="rounded-xl bg-[#f4f3ed] p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-display text-xl font-extrabold" data-testid={`stat-listings-${label}`}>{fmt(value)}</dd></div>
              ))}
            </dl>
          )}
        </section>

        <section className="surface min-w-0 p-4 sm:p-5" aria-labelledby="profile-card-heading" data-testid="section-profile-card">
          <h2 id="profile-card-heading" className="font-display text-lg font-bold">Profil</h2>
          {profile.error ? (
            <ErrorState retry={() => { void profile.refetch(); }} message={showError(profile.error)} />
          ) : !profile.data ? (
            <div className="skeleton mt-4 h-20" />
          ) : (
            <div className="mt-3 flex min-w-0 items-center gap-3">
              <ProfileMark url={profile.data.logoUrl} alt={profile.data.displayName} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold" data-testid="text-profile-name">{profile.data.displayName}</p>
                <p className="truncate text-xs text-muted-foreground">{developerTypeLabel[profile.data.profileType]} · {profile.data.district}, {profile.data.city}</p>
                <p className="text-xs text-muted-foreground">{profile.data.isActive ? 'Profil aktif' : 'Profil askıda'}</p>
              </div>
              <Link href={`${DEV}/profil`} className="shrink-0 text-sm font-semibold text-primary">Düzenle</Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
