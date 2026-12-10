import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import { Building2, Calendar, CheckCircle2, Home, Mail, MapPin, MessageCircle, Phone, Search, Share2 } from 'lucide-react';
import { ApiRequestError, fileUrl } from '@/lib/api-client';
import { whatsappNumber } from '@/lib/whatsapp-number';
import { EmptyState, ErrorState, Pagination, PropertyCardView, SkeletonGrid, inputClass } from '@/components/market-ui';
import {
  usePublicDeveloper,
  usePublicDeveloperProjects,
  usePublicDeveloperProperties,
  usePublicDeveloperShowcase,
} from '@/hooks/use-public-professionals';
import { developerTypeLabel } from '@/components/admin/professional-labels';
import { DEVELOPERS_PATH, ProjectCardView, developerHref, useClampPage, usePageMeta, useShareLink } from '@/components/public/public-ui';
import { developersListKey, initials } from '@/components/public/public-developers-page';
import type { PublicDeveloperProfile } from '@/types/api';

const tabs = ['vitrin', 'projeler', 'ilanlar', 'hakkinda'] as const;
type Tab = (typeof tabs)[number];
const projectSorts = [['newest', 'En yeni'], ['oldest', 'En eski'], ['price_asc', 'Fiyat: artan'], ['price_desc', 'Fiyat: azalan']] as const;
const propertySorts = projectSorts;

function errorMessage(error: unknown) {
  return error instanceof ApiRequestError ? error.message : 'İçerik şu anda yüklenemedi.';
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function joinedLabel(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const text = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' }).format(date);
  const month = text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1);
  return { month, label: `${month}'dan beri YUVA'da` };
}

function listHref() {
  try {
    const saved = sessionStorage.getItem(developersListKey) ?? '';
    const text = new URLSearchParams(saved).toString();
    if (!text || text.length > 400 || !/^[\w%&=+.\-~]*$/.test(text)) return DEVELOPERS_PATH;
    return `${DEVELOPERS_PATH}?${text}`;
  } catch {
    return DEVELOPERS_PATH;
  }
}

export function DeveloperStorefrontPage() {
  const [match, params] = useRoute('/profesyonel/:slug');
  const slug = params?.slug ?? '';
  const search = useSearch();
  const [, navigate] = useLocation();
  const profile = usePublicDeveloper(slug);
  const data = profile.data;
  const summary = (data?.showcaseDescription?.trim() || data?.description?.trim() || '').slice(0, 180) || null;
  usePageMeta(
    data?.displayName ?? null,
    data ? summary || `${data.displayName}, ${developerTypeLabel[data.profileType]}, ${data.district}, ${data.city}` : null,
    data ? developerHref(data.slug) : null,
  );

  if (!match) return null;
  if (profile.isLoading) {
    return (
      <div className="mx-auto max-w-[1440px] px-5 py-6 lg:px-10" aria-busy="true" aria-label="Firma profili yükleniyor">
        <div className="skeleton h-4 w-56" />
        <div className="skeleton mt-4 h-36 rounded-2xl sm:h-52 lg:h-[280px]" />
        <div className="skeleton mt-4 h-8 w-64" />
      </div>
    );
  }
  if (profile.error || !data) {
    const notFound = profile.error instanceof ApiRequestError && (profile.error.status === 404 || profile.error.status === 400);
    return (
      <div className="mx-auto max-w-5xl px-5 py-16" data-testid={notFound ? 'state-developer-not-found' : 'state-developer-error'}>
        {notFound ? (
          <EmptyState title="Firma profili bulunamadı" text="Bu firma profili mevcut değil veya şu anda yayında değil." href={DEVELOPERS_PATH} action="Firmalara dön" />
        ) : (
          <ErrorState retry={() => void profile.refetch()} message={errorMessage(profile.error)} />
        )}
      </div>
    );
  }
  return <Storefront developer={data} slug={slug} search={search} navigate={navigate} summary={summary} />;
}

function Storefront({
  developer,
  slug,
  search,
  navigate,
  summary,
}: {
  developer: PublicDeveloperProfile;
  slug: string;
  search: string;
  navigate: (path: string) => void;
  summary: string | null;
}) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const rawTab = params.get('tab');
  const tab: Tab = tabs.includes(rawTab as Tab) ? (rawTab as Tab) : 'vitrin';
  const base = developerHref(slug);
  const write = (mutate: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(search);
    mutate(next);
    const text = next.toString();
    const target = text ? `${base}?${text}` : base;
    if (replace) window.history.replaceState(window.history.state, '', target);
    navigate(target);
  };
  const openTab = (next: Tab) => write((query) => {
    ['tab', 'q', 'sort', 'page'].forEach((key) => query.delete(key));
    if (next !== 'vitrin') query.set('tab', next);
  });
  useEffect(() => {
    if (rawTab && !tabs.includes(rawTab as Tab)) write((next) => next.delete('tab'));
  }, [rawTab]);
  const joined = joinedLabel(developer.createdAt);
  const place = [developer.district, developer.city].filter(Boolean).join(', ');
  const stats = developer.statistics;

  return (
    <div className="mx-auto min-w-0 max-w-[1440px] overflow-x-hidden px-5 py-6 lg:px-10 lg:py-8">
      <nav aria-label="Sayfa yolu" className="mb-4 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-primary">Ana Sayfa</Link>
        <span aria-hidden="true"> / </span>
        <Link href={listHref()} className="hover:text-primary" data-testid="link-developer-breadcrumb">Müteahhitler ve İnşaat Firmaları</Link>
        <span aria-hidden="true"> / </span>
        <span className="font-semibold text-foreground">{developer.displayName}</span>
      </nav>
      <Hero developer={developer} />
      <Identity developer={developer} summary={summary} joined={joined?.label ?? null} place={place} slug={slug} />
      <section className="mt-6 border-t border-[#e5e2d8] pt-6" aria-label="Firma istatistikleri" data-testid="section-developer-stats">
        <div className="grid grid-cols-3 gap-x-3 gap-y-5">
          {([
            ['Yayındaki Projeler', stats.activeProjects, Building2],
            ['Tamamlanan Projeler', stats.completedProjects, CheckCircle2],
            ['Yayındaki İlanlar', stats.publishedProperties, Home],
          ] as const).map(([label, value, Icon]) => (
            <div key={label} className="min-w-0 text-center">
              <Icon size={18} className="mx-auto text-primary" aria-hidden="true" />
              <p className="mt-2 font-display text-2xl font-extrabold text-[#203b34]">{value.toLocaleString('tr-TR')}</p>
              <p className="text-xs font-semibold text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">Tamamlanan projeler, yayındaki projelerden firmanın inşaatı tamamlandı olarak işaretlediklerini ifade eder.</p>
      </section>

      <div role="tablist" aria-label="Firma sayfası" className="mt-8 flex gap-6 overflow-x-auto border-b border-[#e5e2d8]">
        <TabButton selected={tab === 'vitrin'} onClick={() => openTab('vitrin')} id="vitrin">Profil Vitrini</TabButton>
        <TabButton selected={tab === 'projeler'} onClick={() => openTab('projeler')} id="projeler">Tüm Projeler ({stats.activeProjects})</TabButton>
        <TabButton selected={tab === 'ilanlar'} onClick={() => openTab('ilanlar')} id="ilanlar">Tüm İlanlar ({stats.publishedProperties})</TabButton>
        <TabButton selected={tab === 'hakkinda'} onClick={() => openTab('hakkinda')} id="hakkinda">Hakkında</TabButton>
      </div>
      <div className="pt-6" role="tabpanel" aria-labelledby={`tab-developer-${tab}`}>
        {tab === 'vitrin' && <Showcase slug={slug} onTab={openTab} />}
        {tab === 'projeler' && <ProjectsTab slug={slug} params={params} write={write} name={developer.displayName} />}
        {tab === 'ilanlar' && <PropertiesTab slug={slug} params={params} write={write} name={developer.displayName} />}
        {tab === 'hakkinda' && <About developer={developer} joinedMonth={joined?.month ?? null} />}
      </div>
    </div>
  );
}

function TabButton({ selected, onClick, children, id }: { selected: boolean; onClick: () => void; children: ReactNode; id: string }) {
  return (
    <button
      type="button"
      role="tab"
      id={`tab-developer-${id}`}
      aria-selected={selected}
      onClick={onClick}
      data-testid={`tab-developer-${id}`}
      className={`shrink-0 border-b-2 px-1 pb-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
    >
      {children}
    </button>
  );
}

function Hero({ developer }: { developer: PublicDeveloperProfile }) {
  const cover = fileUrl(developer.coverUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [cover]);
  return (
    <div className="relative z-0 overflow-hidden rounded-2xl bg-[#173d32]">
      {cover && !failed ? (
        <img src={cover} alt={`${developer.displayName} kapak fotoğrafı`} decoding="async" onError={() => setFailed(true)} className="h-36 w-full object-cover sm:h-52 lg:h-[280px]" />
      ) : (
        <div className="flex h-36 w-full items-center justify-center bg-[linear-gradient(135deg,#173d32_0%,#245c52_58%,#315f50_100%)] text-[#f0cf9c]/80 sm:h-52 lg:h-[280px]" role="img" aria-label="Firma kapak fotoğrafı yok">
          <Building2 size={42} strokeWidth={1.2} />
        </div>
      )}
    </div>
  );
}

function Identity({ developer, summary, joined, place, slug }: { developer: PublicDeveloperProfile; summary: string | null; joined: string | null; place: string; slug: string }) {
  const logo = fileUrl(developer.logoUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logo]);
  const phone = developer.phone?.trim() ?? '';
  const email = developer.email?.trim() ?? '';
  const whatsapp = developer.showWhatsapp ? whatsappNumber(phone) : null;
  const share = useShareLink();
  return (
    <div className="relative z-10 px-1 sm:px-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="relative z-10 -mt-10 grid h-[92px] w-[92px] shrink-0 place-items-center overflow-hidden rounded-2xl border-4 border-white bg-[#f7f4ec] text-2xl font-bold text-[#245c52] shadow-[0_10px_24px_rgba(23,61,50,.18)] lg:-mt-14 lg:h-32 lg:w-32 lg:text-3xl">
          {logo && !failed ? (
            <img src={logo} alt={`${developer.displayName} logosu`} onError={() => setFailed(true)} className="h-full w-full object-contain p-2" />
          ) : (
            <span aria-hidden="true">{initials(developer.displayName)}</span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end sm:pb-1">
          {phone && (
            <a href={`tel:${phone}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground" data-testid="link-developer-phone"><Phone size={16} /> Telefon</a>
          )}
          {whatsapp && (
            <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-4 text-sm font-semibold text-[#203b34]" data-testid="link-developer-whatsapp"><MessageCircle size={16} /> WhatsApp</a>
          )}
          {validEmail(email) && (
            <a href={`mailto:${email}`} className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-4 text-sm font-semibold text-[#203b34]" data-testid="link-developer-email"><Mail size={16} /> E-posta</a>
          )}
          <button type="button" onClick={() => void share(developer.displayName, developerHref(slug))} className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-4 text-sm font-semibold text-[#203b34]" data-testid="button-developer-share"><Share2 size={16} /> Paylaş</button>
        </div>
      </div>
      <span className="mt-4 inline-block rounded-full bg-[#e7f0ea] px-3 py-1 text-xs font-bold text-primary" data-testid="text-developer-profile-type">{developerTypeLabel[developer.profileType]}</span>
      <h1 className="mt-2 break-words font-display text-3xl font-extrabold tracking-tight text-[#203b34] md:text-4xl">{developer.displayName}</h1>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {place && <p className="flex min-w-0 items-center gap-1.5"><MapPin size={15} className="shrink-0" /><span className="truncate">{place}</span></p>}
        {joined && <p className="flex min-w-0 items-center gap-1.5 text-[#365a50]"><Calendar size={15} className="shrink-0" /><span>{joined}</span></p>}
      </div>
      {summary && <p className="mt-3 max-w-3xl text-sm leading-6 text-[#56665e]">{summary}</p>}
    </div>
  );
}

function Showcase({ slug, onTab }: { slug: string; onTab: (tab: Tab) => void }) {
  const showcase = usePublicDeveloperShowcase(slug);
  const projects = usePublicDeveloperProjects(slug, { page: 1, limit: 4, sort: 'newest' });
  const properties = usePublicDeveloperProperties(slug, { page: 1, limit: 4, sort: 'newest' });
  const featuredProjects = (showcase.data?.projects ?? []).slice(0, 4);
  const featuredProperties = (showcase.data?.properties ?? []).slice(0, 4);
  const latestProjects = projects.data?.items ?? [];
  const latestProperties = properties.data?.items ?? [];
  const settled = !showcase.isLoading && !projects.isLoading && !properties.isLoading && !showcase.error && !projects.error && !properties.error;
  const nothing = settled && featuredProjects.length + featuredProperties.length + latestProjects.length + latestProperties.length === 0;
  const grid = 'home-property-grid mt-4 grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4';

  return (
    <div className="grid gap-10">
      {showcase.isLoading ? <SkeletonGrid /> : showcase.error ? (
        <ErrorState retry={() => void showcase.refetch()} message={errorMessage(showcase.error)} />
      ) : (
        <>
          {featuredProjects.length > 0 && (
            <section data-testid="section-featured-projects">
              <h2 className="font-display text-2xl font-bold text-[#203b34]">Öne Çıkan Projeler</h2>
              <div className={grid}>{featuredProjects.map((project) => <ProjectCardView key={project.id} project={project} />)}</div>
            </section>
          )}
          {featuredProperties.length > 0 && (
            <section data-testid="section-featured-properties">
              <h2 className="font-display text-2xl font-bold text-[#203b34]">Öne Çıkan İlanlar</h2>
              <div className={grid}>{featuredProperties.map((property) => <PropertyCardView key={property.id} property={property} />)}</div>
            </section>
          )}
        </>
      )}
      {projects.isLoading ? <SkeletonGrid /> : projects.error ? (
        <ErrorState retry={() => void projects.refetch()} message={errorMessage(projects.error)} />
      ) : latestProjects.length > 0 ? (
        <section data-testid="section-recent-projects">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-2xl font-bold text-[#203b34]">Son Eklenen Projeler</h2>
            <button type="button" onClick={() => onTab('projeler')} className="text-sm font-semibold text-primary" data-testid="button-all-projects">Tümünü Gör</button>
          </div>
          <div className={grid}>{latestProjects.map((project) => <ProjectCardView key={project.id} project={project} />)}</div>
        </section>
      ) : null}
      {properties.isLoading ? <SkeletonGrid /> : properties.error ? (
        <ErrorState retry={() => void properties.refetch()} message={errorMessage(properties.error)} />
      ) : latestProperties.length > 0 ? (
        <section data-testid="section-recent-properties">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-2xl font-bold text-[#203b34]">Son Eklenen İlanlar</h2>
            <button type="button" onClick={() => onTab('ilanlar')} className="text-sm font-semibold text-primary" data-testid="button-all-properties">Tümünü Gör</button>
          </div>
          <div className={grid}>{latestProperties.map((property) => <PropertyCardView key={property.id} property={property} />)}</div>
        </section>
      ) : null}
      {nothing && (
        <div className="rounded-2xl border border-[#e5e2d8] bg-white px-6 py-14 text-center" data-testid="empty-developer-showcase">
          <h2 className="font-display text-2xl font-bold text-[#203b34]">Bu firmanın şu anda yayında projesi veya ilanı bulunmuyor.</h2>
        </div>
      )}
    </div>
  );
}

type Write = (mutate: (next: URLSearchParams) => void) => void;

function ListControls({ params, write, label, sorts, testid }: { params: URLSearchParams; write: Write; label: string; sorts: ReadonlyArray<readonly [string, string]>; testid: string }) {
  const urlQuery = params.get('q') ?? '';
  const [draft, setDraft] = useState(urlQuery);
  const typed = useRef(false);
  useEffect(() => {
    typed.current = false;
    setDraft(urlQuery);
  }, [urlQuery]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!typed.current || draft === urlQuery) return;
      typed.current = false;
      write((next) => {
        if (draft) next.set('q', draft);
        else next.delete('q');
        next.delete('page');
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, urlQuery]);
  const sort = params.get('sort') ?? 'newest';
  return (
    <div className="mb-5 flex flex-wrap items-end gap-3">
      <label className="min-w-0 flex-1 text-sm text-muted-foreground sm:max-w-sm">
        {label}
        <span className="relative mt-1 block">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={draft} onChange={(event) => { typed.current = true; setDraft(event.target.value); }} className={`${inputClass} pl-9`} placeholder="Ara" aria-label={label} data-testid={`input-${testid}-search`} />
        </span>
      </label>
      <label className="text-sm text-muted-foreground">
        Sırala
        <select aria-label="Sıralama" className={`${inputClass} mt-1 min-w-44`} value={sorts.some(([value]) => value === sort) ? sort : 'newest'} data-testid={`select-${testid}-sort`} onChange={(event) => write((next) => {
          const value = event.target.value;
          if (value !== 'newest') next.set('sort', value);
          else next.delete('sort');
          next.delete('page');
        })}>
          {sorts.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
    </div>
  );
}

function pageOf(params: URLSearchParams) {
  return Math.max(1, Number(params.get('page') || 1) || 1);
}

function sortOf<T extends string>(params: URLSearchParams, allowed: ReadonlyArray<readonly [T, string]>): T {
  const raw = params.get('sort');
  return (allowed.find(([value]) => value === raw)?.[0] ?? 'newest') as T;
}

function ProjectsTab({ slug, params, write, name }: { slug: string; params: URLSearchParams; write: Write; name: string }) {
  const q = params.get('q') ?? '';
  const query = { page: pageOf(params), limit: 12, sort: sortOf(params, projectSorts), ...(q ? { search: q } : {}) };
  const results = usePublicDeveloperProjects(slug, query);
  useClampPage(results.data, (last) => write((next) => { if (last > 1) next.set('page', String(last)); else next.delete('page'); }));
  return (
    <div>
      <h2 className="font-display text-2xl font-bold text-[#203b34]">{name} projeleri</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground" aria-live="polite">{results.isLoading ? 'Projeler yükleniyor.' : results.data ? `${results.data.total.toLocaleString('tr-TR')} proje bulundu` : 'Sonuçlar yüklenemedi'}</p>
      <ListControls params={params} write={write} label="Proje adı" sorts={projectSorts} testid="developer-projects" />
      {results.isLoading ? <SkeletonGrid /> : results.error ? (
        <ErrorState retry={() => void results.refetch()} message={errorMessage(results.error)} />
      ) : results.data?.items.length ? (
        <>
          <div className="home-property-grid grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">{results.data.items.map((project) => <ProjectCardView key={project.id} project={project} />)}</div>
          <Pagination page={results.data.page} limit={results.data.limit} total={results.data.total} onChange={(page) => write((next) => { if (page > 1) next.set('page', String(page)); else next.delete('page'); })} />
        </>
      ) : (
        <div className="rounded-2xl border border-[#e5e2d8] bg-white px-6 py-14 text-center"><h3 className="font-display text-xl font-bold text-[#203b34]">{q ? 'Aramanıza uygun proje bulunamadı' : 'Bu firmanın yayında projesi bulunmuyor.'}</h3></div>
      )}
    </div>
  );
}

function PropertiesTab({ slug, params, write, name }: { slug: string; params: URLSearchParams; write: Write; name: string }) {
  const q = params.get('q') ?? '';
  const query = { page: pageOf(params), limit: 12, sort: sortOf(params, propertySorts), ...(q ? { search: q } : {}) };
  const results = usePublicDeveloperProperties(slug, query);
  useClampPage(results.data, (last) => write((next) => { if (last > 1) next.set('page', String(last)); else next.delete('page'); }));
  return (
    <div>
      <h2 className="font-display text-2xl font-bold text-[#203b34]">{name} ilanları</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground" aria-live="polite">{results.isLoading ? 'İlanlar yükleniyor.' : results.data ? `${results.data.total.toLocaleString('tr-TR')} ilan bulundu` : 'Sonuçlar yüklenemedi'}</p>
      <ListControls params={params} write={write} label="İlan başlığı" sorts={propertySorts} testid="developer-properties" />
      {results.isLoading ? <SkeletonGrid /> : results.error ? (
        <ErrorState retry={() => void results.refetch()} message={errorMessage(results.error)} />
      ) : results.data?.items.length ? (
        <>
          <div className="home-property-grid grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">{results.data.items.map((property) => <PropertyCardView key={property.id} property={property} />)}</div>
          <Pagination page={results.data.page} limit={results.data.limit} total={results.data.total} onChange={(page) => write((next) => { if (page > 1) next.set('page', String(page)); else next.delete('page'); })} />
        </>
      ) : (
        <div className="rounded-2xl border border-[#e5e2d8] bg-white px-6 py-14 text-center"><h3 className="font-display text-xl font-bold text-[#203b34]">{q ? 'Aramanıza uygun ilan bulunamadı' : 'Bu firmanın yayında ilanı bulunmuyor.'}</h3></div>
      )}
    </div>
  );
}

function AboutCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-[#e5e2d8] bg-white p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e7f0ea] text-primary">{icon}</span>
        <h2 className="font-display text-lg font-bold text-[#203b34]">{title}</h2>
      </div>
      <div className="mt-4 border-t border-[#ece9df] pt-4">{children}</div>
    </section>
  );
}

function About({ developer, joinedMonth }: { developer: PublicDeveloperProfile; joinedMonth: string | null }) {
  const phone = developer.phone?.trim() ?? '';
  const email = developer.email?.trim() ?? '';
  const emailOk = validEmail(email);
  const whatsapp = developer.showWhatsapp ? whatsappNumber(phone) : null;
  const address = developer.address?.trim();
  const description = developer.description?.trim();
  const cityLine = [developer.city, developer.district].filter(Boolean).join(' / ');
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]" data-testid="section-developer-about">
      <div className="grid min-w-0 content-start gap-5">
        <AboutCard icon={<Building2 size={18} />} title="Firma Hakkında">
          <p className="font-semibold text-[#203b34]">{developer.displayName}</p>
          {description ? <p className="mt-3 max-w-prose whitespace-pre-line text-sm leading-7 text-[#56665e]">{description}</p> : <p className="mt-3 text-sm text-muted-foreground">Firma açıklaması eklenmemiş.</p>}
        </AboutCard>
        <AboutCard icon={<MapPin size={18} />} title="Ofis Konumu">
          <p className="text-xs text-muted-foreground">Şehir / İlçe</p>
          <p className="mt-1 break-words font-semibold text-[#203b34]">{cityLine || 'Konum bilgisi paylaşılmamış.'}</p>
          <p className="mt-4 text-xs text-muted-foreground">Firma adresi</p>
          {address ? <p className="mt-1 whitespace-pre-line break-words font-semibold text-[#203b34]">{address}</p> : <p className="mt-1 text-sm text-muted-foreground">Firma adresi paylaşılmamış.</p>}
        </AboutCard>
      </div>
      <div className="grid min-w-0 content-start gap-5">
        <AboutCard icon={<Phone size={18} />} title="İletişim Bilgileri">
          <div className="grid gap-3 text-sm">
            {phone && <p><span className="block text-xs text-muted-foreground">Telefon</span><a className="font-semibold text-[#203b34] hover:text-primary" href={`tel:${phone}`}>{phone}</a></p>}
            {emailOk && <p><span className="block text-xs text-muted-foreground">E-posta</span><a className="break-all font-semibold text-[#203b34] hover:text-primary" href={`mailto:${email}`}>{email}</a></p>}
            {whatsapp && <p><span className="block text-xs text-muted-foreground">WhatsApp</span><a className="font-semibold text-[#203b34] hover:text-primary" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">İletişime geç</a></p>}
            {!phone && !emailOk && !whatsapp && <p className="text-muted-foreground">İletişim bilgisi paylaşılmamış.</p>}
          </div>
        </AboutCard>
        <AboutCard icon={<Calendar size={18} />} title="YUVA Firma Bilgileri">
          <p className="text-xs text-muted-foreground">Firma türü</p>
          <p className="mt-1 font-semibold text-[#203b34]">{developerTypeLabel[developer.profileType]}</p>
          {joinedMonth && (
            <>
              <p className="mt-4 text-xs text-muted-foreground">YUVA'ya katılım</p>
              <p className="mt-1 font-semibold text-[#203b34]">{joinedMonth}</p>
            </>
          )}
        </AboutCard>
      </div>
    </div>
  );
}
