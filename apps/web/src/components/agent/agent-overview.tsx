import { useState } from 'react';
import { Link } from 'wouter';
import {
  Ban,
  Building2,
  CheckCircle2,
  Eye,
  Home,
  KeyRound,
  PauseCircle,
} from 'lucide-react';
import { ChartPeriodPicker, type ChartPreset } from '@/components/admin/chart-period';
import { RegistrationChart } from '@/components/admin/admin-charts';
import { adminPalette } from '@/components/admin/palette';
import { formatUtcBucket, presetRange } from '@/components/admin/utc-range';
import { ErrorState, money } from '@/components/market-ui';
import { useAuth } from '@/hooks/auth-context';
import {
  useAgentPortfolio,
  useMineProperties,
  useMyAgentProfile,
} from '@/hooks/use-api';
import {
  ListingCover,
  ProfileMark,
  publicationLabel,
  publicationOf,
  publicationTone,
  storedStatusLabel,
} from '@/components/agent/agent-property-ui';

const cards = [
  {
    view: 'all',
    label: 'Toplam İlan',
    field: 'total',
    testId: 'stat-total-properties',
    tone: adminPalette.info,
    icon: Home,
  },
  {
    view: 'live',
    label: 'Yayındaki İlan',
    field: 'publiclyVisible',
    testId: 'stat-active-properties',
    tone: adminPalette.positive,
    icon: Eye,
  },
  {
    view: 'inactive',
    label: 'Pasif İlan',
    field: 'inactive',
    testId: 'stat-inactive-properties',
    tone: adminPalette.neutralText,
    icon: PauseCircle,
  },
  {
    view: 'sold',
    label: 'Satılan İlan',
    field: 'sold',
    testId: 'stat-sold-properties',
    tone: adminPalette.analytic,
    icon: CheckCircle2,
  },
  {
    view: 'rented',
    label: 'Kiralanan İlan',
    field: 'rented',
    testId: 'stat-rented-properties',
    tone: adminPalette.info,
    icon: KeyRound,
  },
  {
    view: 'blocked',
    label: 'Yayın Engeli',
    field: 'blocked',
    testId: 'stat-blocked-properties',
    tone: adminPalette.danger,
    icon: Ban,
  },
] as const;

export function AgentOverview() {
  const { user } = useAuth();
  const [preset, setPreset] = useState<ChartPreset>('30');
  const range = presetRange(preset);
  const profile = useMyAgentProfile();
  const counts = useAgentPortfolio({});
  const chart = useAgentPortfolio({
    createdFrom: range.from,
    createdTo: range.to,
    bucket: range.bucket,
  });
  const recent = useMineProperties({ page: 1, limit: 5, sort: 'newest' });
  const suspended = profile.data?.isActive === false;
  const accountActive = user?.isActive === true;
  const profileActive = profile.data?.isActive === true;
  const visibilityKnown = profile.isSuccess && Boolean(user);
  const points =
    chart.data?.created?.points.map((point) => ({
      label: formatUtcBucket(point.bucketStart, range.bucket),
      count: point.count,
    })) ?? [];

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {suspended && (
        <div role="status" data-testid="text-agent-suspended" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          Emlakçı hesabınız askıya alınmıştır. Profesyonel işlemler geçici olarak kullanılamaz.
        </div>
      )}
      <section className="min-w-0">
        <h2 className="font-display text-2xl font-extrabold text-[#1F2933]">Genel Bakış</h2>
        <p className="mt-1 text-sm text-[#4B5563]">Portföyünüzün güncel durumu.</p>
      </section>
      {counts.isError && !counts.data ? (
        <ErrorState retry={() => { void counts.refetch(); }} message="Portföy sayaçları yüklenemedi." />
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-busy={counts.isLoading && !counts.data}>
          {cards.map((card) => {
            const Icon = card.icon;
            const value = counts.data?.[card.field];
            return (
              <Link
                key={card.view}
                href={`/panel/ilanlar?view=${card.view}`}
                className="surface flex min-h-20 min-w-0 items-center gap-3 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                data-testid={`link-${card.testId}`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: card.tone }} aria-hidden>
                  <Icon size={16} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-[#1F2933]">{card.label}</span>
                  {value === undefined ? (
                    <span className="skeleton mt-2 block h-6 w-10" />
                  ) : (
                    <span className="mt-0.5 block font-display text-2xl font-extrabold leading-none text-[#1F2933]" data-testid={card.testId}>{value}</span>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      )}
      {counts.data && counts.data.draft > 0 && (
        <p role="status" className="rounded-xl border border-border bg-card px-4 py-3 text-sm" data-testid="alert-draft-listings">
          {counts.data.draft} taslak ilanınız bulunuyor.{' '}
          <Link href="/panel/ilanlar?view=draft" className="font-bold underline" data-testid="link-draft-listings">Taslakları görüntüle</Link>
        </p>
      )}
      {counts.data && counts.data.blocked > 0 && (
        <p role="status" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" data-testid="alert-blocked-listings">
          {counts.data.blocked} ilanınızın yayını yönetici tarafından engellendi.{' '}
          <Link href="/panel/ilanlar?view=blocked" className="font-bold underline" data-testid="link-blocked-listings">Engellenen ilanları görüntüle</Link>
        </p>
      )}
      <section className="surface min-w-0 p-4" aria-labelledby="portfolio-chart">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h3 id="portfolio-chart" className="font-display text-lg font-bold">Portföy Hareketleri</h3>
            <p className="mt-1 text-sm text-[#4B5563]">Seçilen dönemde oluşturduğunuz ilanlar.</p>
            <p className="mt-1 text-xs text-[#4B5563]">Silinmemiş ilanlar gösterilir.</p>
          </div>
          <ChartPeriodPicker preset={preset} onChange={setPreset} />
        </div>
        <div className="mt-3">
          {chart.isLoading && !chart.data ? (
            <div className="skeleton h-56" />
          ) : chart.isError ? (
            <ErrorState retry={() => { void chart.refetch(); }} message="Portföy hareketleri yüklenemedi." />
          ) : (
            <RegistrationChart points={points} seriesName="İlan" />
          )}
        </div>
      </section>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(18rem,0.8fr)]">
        <section className="surface min-w-0 p-4" aria-labelledby="recent-properties">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 id="recent-properties" className="font-display text-lg font-bold">Son İlanlar</h3>
            <Link href="/panel/ilanlar?view=all" className="shrink-0 text-sm font-bold text-primary" data-testid="link-dashboard-all-listings">Tümünü Gör</Link>
          </div>
          {recent.isLoading && !recent.data ? (
            <div className="skeleton h-24" />
          ) : recent.isError && !recent.data ? (
            <ErrorState retry={() => { void recent.refetch(); }} message="Son ilanlar yüklenemedi." />
          ) : recent.data?.items.length ? (
            <ul className="grid gap-2">
              {recent.data.items.map((property) => {
                const publication = visibilityKnown
                  ? publicationOf(property, profileActive, accountActive)
                  : property.moderationStatus === 'BLOCKED'
                    ? 'blocked'
                    : 'hidden';
                const tone = publicationTone[publication];
                const stored = storedStatusLabel[property.status];
                const live = publication === 'live';
                return (
                  <li key={property.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-2" data-testid={`row-dashboard-property-${property.id}`}>
                    <ListingCover url={property.coverImageUrl} title={property.title || 'Başlık yok'} className="h-12 w-16 shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{property.title?.trim() || 'Başlık yok'}</p>
                      <p className="truncate text-xs font-semibold text-primary">{money(property.price)}</p>
                      <p className="truncate text-xs text-muted-foreground">{[property.neighborhood, property.district, property.city].filter(Boolean).join(', ') || 'Konum yok'}</p>
                      <span className="mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: tone.background, color: tone.color }}>
                        {publicationLabel[publication]}
                      </span>
                      {(publication === 'blocked' || publication === 'hidden') && (
                        <span className="ml-2 text-[11px] text-muted-foreground">{stored}</span>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 text-xs font-semibold">
                      {live && <Link href={`/ilan/${property.id}`}>İlanı gör</Link>}
                      <Link href={`/panel/ilanlar/${property.id}/duzenle`}>{suspended ? 'Görüntüle' : 'Düzenle'}</Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">Henüz ilanınız bulunmuyor.</p>
          )}
        </section>
        <section className="surface min-w-0 p-4" aria-labelledby="agent-profile-summary">
          <h3 id="agent-profile-summary" className="font-display text-lg font-bold">Firma profili</h3>
          {profile.isLoading ? (
            <div className="skeleton mt-3 h-16" />
          ) : profile.isError ? (
            <div className="mt-3"><ErrorState retry={() => { void profile.refetch(); }} message="Firma profili yüklenemedi." /></div>
          ) : profile.data && (
            <div className="mt-3 flex min-w-0 flex-col gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <ProfileMark url={profile.data.logoUrl} alt="Firma logosu" />
                <div className="min-w-0">
                  <p className="truncate font-bold">{profile.data.companyName}</p>
                  <p className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${profile.data.isActive ? 'bg-secondary text-primary' : 'bg-amber-50 text-amber-950'}`} data-testid="text-agent-profile-status">
                    {profile.data.isActive ? 'Aktif' : 'Askıya Alındı'}
                  </p>
                </div>
              </div>
              <p className="truncate text-sm text-muted-foreground">{profile.data.email}</p>
              <p className="truncate text-sm text-muted-foreground">{profile.data.phone}</p>
              <Link href="/panel/emlakci-profili" className="inline-flex h-10 items-center justify-center rounded-xl border border-border text-sm font-bold" data-testid="link-dashboard-profile">
                <Building2 size={15} className="mr-2" />
                {suspended ? 'Profili Görüntüle' : 'Profili Düzenle'}
              </Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
