import { useEffect, useState } from 'react';
import { Link, useRoute } from 'wouter';
import { LocationViewSection } from '@/components/location/location-view-section';
import { DetailTabs, openDetailTab, useDetailTab } from '@/components/analysis/detail-tabs';
import { AnalysisSummaryLabels } from '@/components/analysis/analysis-summary-labels';
import { EarthquakeAnalysisTab, locationKeyOf } from '@/components/analysis/earthquake-analysis-tab';
import { NeighborhoodAnalysisTab } from '@/components/analysis/neighborhood-analysis-tab';
import { ArrowLeft, Building2, CheckCircle2, ChevronLeft, ChevronRight, Mail, MessageCircle, Phone, Share2, X } from 'lucide-react';
import { ApiRequestError, fileUrl } from '@/lib/api-client';
import { whatsappNumber } from '@/lib/whatsapp-number';
import { EmptyState, ErrorState, PropertyCardView, SectionTitle } from '@/components/market-ui';
import { usePublicProject, usePublicProjectProperties } from '@/hooks/use-public-professionals';
import {
  amenityLabel,
  constructionStatusLabel,
  developerTypeLabel,
  formatDayDate,
  projectTypeLabel,
} from '@/components/admin/professional-labels';
import {
  PROJECTS_PATH,
  ProjectFavoriteButton,
  developerHref,
  projectHref,
  startingPriceText,
  tryMoney,
  usePageMeta,
  useShareLink,
} from '@/components/public/public-ui';
import { projectsListKey } from '@/components/public/public-projects-page';
import type { ProjectUnitType, PublicProjectDetail } from '@/types/api';

type Viewer = { images: Array<{ url: string | null; alt: string }>; index: number } | null;

const PROJECT_TABS = ['proje', 'konut-tipleri', 'olanaklar', 'konum', 'deprem', 'guvenli-muhit'] as const;

function listHref() {
  try {
    const saved = sessionStorage.getItem(projectsListKey) ?? '';
    const text = new URLSearchParams(saved).toString();
    if (!text || text.length > 400 || !/^[\w%&=+.\-~,]*$/.test(text)) return PROJECTS_PATH;
    return `${PROJECTS_PATH}?${text}`;
  } catch {
    return PROJECTS_PATH;
  }
}

function areaText(min: string | null, max: string | null) {
  const fmt = (value: string) => `${Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} m²`;
  if (min && max && min !== max) return `${fmt(min)} – ${fmt(max)}`;
  if (min || max) return fmt((min || max)!);
  return null;
}

function priceText(min: string | null | undefined, max: string | null | undefined) {
  const low = tryMoney(min);
  const high = tryMoney(max);
  if (low && high && low !== high) return `${low} – ${high}`;
  return low ?? high ?? 'Fiyat bilgisi belirtilmemiş';
}

export function ProjectDetailPage() {
  const [match, params] = useRoute('/konut-projesi/:id');
  const id = params?.id ?? '';
  const query = usePublicProject(id);
  const project = query.data;
  usePageMeta(
    project?.name ?? null,
    project ? (project.shortDescription?.trim() || `${project.name ?? 'Konut projesi'}, ${[project.district, project.city].filter(Boolean).join(', ')}`) : null,
    project ? projectHref(project.id) : null,
  );

  if (!match) return null;
  if (query.isLoading) {
    return (
      <div className="mx-auto max-w-[1280px] px-5 py-8" aria-busy="true" aria-label="Proje yükleniyor">
        <div className="skeleton h-[380px] rounded-3xl" />
        <div className="skeleton mt-8 h-32" />
      </div>
    );
  }
  if (query.error || !project) {
    const notFound = query.error instanceof ApiRequestError && (query.error.status === 404 || query.error.status === 400);
    return (
      <div className="mx-auto max-w-5xl px-5 py-16" data-testid={notFound ? 'state-project-not-found' : 'state-project-error'}>
        {notFound ? (
          <EmptyState title="Proje bulunamadı" text="Bu proje mevcut değil veya şu anda yayında değil." href={PROJECTS_PATH} action="Konut projelerine dön" />
        ) : (
          <ErrorState retry={() => void query.refetch()} message={query.error instanceof ApiRequestError ? query.error.message : 'Proje şu anda yüklenemedi.'} />
        )}
      </div>
    );
  }
  return <Detail project={project} />;
}

function Detail({ project }: { project: PublicProjectDetail }) {
  const images = project.images.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const [index, setIndex] = useState(() => Math.max(0, images.findIndex((image) => image.isCover)));
  const [failed, setFailed] = useState<string | null>(null);
  const [viewer, setViewer] = useState<Viewer>(null);
  const share = useShareLink();
  const [tab, setTab] = useDetailTab(PROJECT_TABS, 'proje');
  const analysisSubject = { kind: 'project' as const, id: project.id, locationKey: locationKeyOf(project.latitude, project.longitude) };
  const name = project.name ?? 'Konut projesi';
  const src = fileUrl(images[index]?.url ?? project.coverImageUrl);
  const available = !!src && failed !== src;
  const place = [project.neighborhood, project.district, project.city].filter(Boolean).join(', ');
  const price = startingPriceText(project.startingPrice);
  const forSale = project.unitTypes.reduce((sum, unit) => sum + (unit.availableUnits ?? 0), 0);
  const step = (delta: number) => setIndex((current) => (current + delta + images.length) % images.length);

  useEffect(() => {
    if (!viewer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setViewer(null);
      if (event.key === 'ArrowRight') setViewer((v) => v && { ...v, index: (v.index + 1) % v.images.length });
      if (event.key === 'ArrowLeft') setViewer((v) => v && { ...v, index: (v.index - 1 + v.images.length) % v.images.length });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer]);

  const facts: Array<[string, string]> = [];
  if (project.projectType) facts.push(['Proje tipi', projectTypeLabel[project.projectType]]);
  if (project.constructionStatus) facts.push(['İnşaat durumu', constructionStatusLabel[project.constructionStatus]]);
  if (project.startDate) facts.push(['Başlangıç tarihi', formatDayDate(project.startDate)]);
  if (project.deliveryDate) facts.push(['Teslim tarihi', formatDayDate(project.deliveryDate)]);
  if (project.blockCount) facts.push(['Blok sayısı', project.blockCount.toLocaleString('tr-TR')]);
  if (project.totalUnits > 0) facts.push(['Toplam konut', project.totalUnits.toLocaleString('tr-TR')]);
  if (project.unitTypes.length > 0) facts.push(['Satıştaki konut', forSale.toLocaleString('tr-TR')]);

  return (
    <div className="mx-auto min-w-0 max-w-[1280px] px-5 py-8">
      <Link href={listHref()} className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground" data-testid="link-back-projects"><ArrowLeft size={16} /> Konut projelerine dön</Link>
      <div className="grid gap-8 lg:grid-cols-[1.45fr_.8fr]">
        <section className="min-w-0">
          <div className="detail-image relative overflow-hidden rounded-[1.5rem] bg-muted">
            {available ? (
              <img src={src!} alt={name} role="button" tabIndex={0} onClick={() => setViewer({ images: images.map((image, i) => ({ url: image.url, alt: `${name} ${i + 1}` })), index })} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setViewer({ images: images.map((image, i) => ({ url: image.url, alt: `${name} ${i + 1}` })), index }); } }} onError={() => setFailed(src)} className="h-full w-full cursor-zoom-in object-cover" data-testid="img-project-gallery" />
            ) : (
              <div className="property-image-fallback grid h-full min-h-[340px] place-items-center" role="img" aria-label="Proje görseli kullanılamıyor"><Building2 size={58} className="text-emerald-900/30" /></div>
            )}
            {images.length > 1 && (
              <div className="absolute inset-x-4 top-1/2 flex -translate-y-1/2 justify-between">
                <button type="button" className="gallery-arrow" onClick={() => step(-1)} aria-label="Önceki fotoğraf"><ChevronLeft /></button>
                <button type="button" className="gallery-arrow" onClick={() => step(1)} aria-label="Sonraki fotoğraf"><ChevronRight /></button>
              </div>
            )}
            <span className="absolute bottom-4 right-4 rounded-full bg-black/60 px-3 py-1 text-xs text-white">{images.length ? `${index + 1} / ${images.length}` : 'Fotoğraf bulunmuyor'}</span>
          </div>
          {images.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {images.map((image, i) => (
                <button type="button" key={image.id} aria-label={`${i + 1}. fotoğraf`} className={`h-20 w-28 shrink-0 overflow-hidden rounded-xl border-2 ${i === index ? 'border-primary' : 'border-transparent'}`} onClick={() => setIndex(i)}>
                  <img src={fileUrl(image.url) ?? ''} alt="" onError={(event) => { event.currentTarget.style.opacity = '0'; }} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}

        </section>

        <aside className="min-w-0 lg:row-span-2">
          <div className="surface sticky top-28 p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-secondary px-3 py-1.5 text-xs font-bold text-primary">
                {[project.projectType ? projectTypeLabel[project.projectType] : null, project.constructionStatus ? constructionStatusLabel[project.constructionStatus] : null].filter(Boolean).join(' · ') || 'Konut projesi'}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => void share(name, projectHref(project.id))} aria-label="Projeyi paylaş" className="grid h-10 w-10 place-items-center rounded-full bg-muted" data-testid="button-project-share"><Share2 size={18} /></button>
                <ProjectFavoriteButton project={project} className="!bg-muted" />
              </div>
            </div>
            <p className={`mt-5 font-display text-2xl font-extrabold ${price ? 'text-primary' : 'text-muted-foreground'}`} data-testid="text-project-detail-price">{price ?? 'Fiyat bilgisi belirtilmemiş'}</p>
            <h1 className="mt-3 break-words font-display text-2xl font-bold leading-snug" data-testid="text-project-name">{name}</h1>
            {place && <p className="mt-2 text-sm text-muted-foreground">{place}</p>}
            <div className="mt-5">
              <AnalysisSummaryLabels
                subject={analysisSubject}
                onOpenEarthquake={() => openDetailTab('project-detail', 'deprem', setTab)}
                onOpenNeighborhood={() => openDetailTab('project-detail', 'guvenli-muhit', setTab)}
              />
            </div>
            <Publisher project={project} />
          </div>
        </aside>

        <section className="min-w-0" aria-label="Proje detayları">
          <DetailTabs
            idPrefix="project-detail"
            label="Proje detayları"
            value={tab}
            onChange={setTab}
            tabs={[
              {
                value: 'proje',
                label: 'Proje Hakkında',
                content: (
                  <div data-testid="section-project-about">
                    <h2 className="font-display text-2xl font-bold">Proje hakkında</h2>
                    {project.shortDescription && <p className="mt-3 font-semibold leading-7 text-[#203b34]">{project.shortDescription}</p>}
                    {project.description && <p className="mt-3 whitespace-pre-line leading-7 text-muted-foreground">{project.description}</p>}
                    {facts.length > 0 && (
                      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {facts.map(([key, value]) => <div key={key} className="rounded-xl bg-card p-4"><p className="text-xs text-muted-foreground">{key}</p><p className="mt-1 font-semibold">{value}</p></div>)}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                value: 'konut-tipleri',
                label: 'Konut Tipleri',
                content: (
                  <div data-testid="section-project-units">
                    <h2 className="sr-only">Konut tipleri</h2>
                    {project.unitTypes.length > 0 ? (
                      <div className="grid gap-4">
                        {project.unitTypes.map((unit) => <UnitCard key={unit.id} unit={unit} onOpen={(plans, i) => setViewer({ images: plans, index: i })} />)}
                      </div>
                    ) : <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">Bu proje için konut tipi bilgisi paylaşılmamış.</p>}
                  </div>
                ),
              },
              {
                value: 'olanaklar',
                label: 'Proje Olanakları',
                content: (
                  <div data-testid="section-project-amenities">
                    <h2 className="sr-only">Proje olanakları</h2>
                    {project.amenities.length > 0 ? (
                      <ul className="flex flex-wrap gap-2">
                        {project.amenities.map((amenity) => <li key={amenity} className="inline-flex items-center gap-1.5 rounded-full bg-[#e7f0ea] px-3 py-1.5 text-sm font-semibold text-primary"><CheckCircle2 size={15} /> {amenityLabel[amenity]}</li>)}
                      </ul>
                    ) : <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">Proje sahibi olanak bilgisi paylaşmamış.</p>}
                    <p className="mt-3 text-xs text-muted-foreground">Olanaklar proje sahibinin beyanıdır; YUVA tarafından yapılmış bir çevre veya risk analizi değildir. Çevredeki hizmetlere erişim Mahalle Endeksi sekmesindedir.</p>
                  </div>
                ),
              },
              {
                value: 'konum',
                label: 'Konum',
                content: <LocationViewSection className="" testId="section-project-location" latitude={project.latitude} longitude={project.longitude} address={project.address} area={place || ''} markerLabel="Projenin konumu" />,
              },
              { value: 'deprem', label: 'Deprem Analizi', content: <EarthquakeAnalysisTab subject={analysisSubject} subjectName="proje" /> },
              { value: 'guvenli-muhit', label: 'Mahalle Endeksi', content: <NeighborhoodAnalysisTab subject={analysisSubject} subjectName="proje" /> },
            ]}
          />
        </section>
      </div>

      <Related project={project} />

      {viewer && viewer.images.length > 0 && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14211e]/95 p-4" role="dialog" aria-modal="true" aria-label="Görsel görüntüleyici" onClick={() => setViewer(null)} data-testid="dialog-project-lightbox">
          <button type="button" className="absolute right-5 top-5 grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white" aria-label="Görüntüleyiciyi kapat" onClick={() => setViewer(null)} autoFocus><X /></button>
          {viewer.images.length > 1 && <button type="button" className="gallery-arrow absolute left-4 top-1/2 -translate-y-1/2" onClick={(event) => { event.stopPropagation(); setViewer({ ...viewer, index: (viewer.index - 1 + viewer.images.length) % viewer.images.length }); }} aria-label="Önceki görsel"><ChevronLeft /></button>}
          <img src={fileUrl(viewer.images[viewer.index]?.url) ?? ''} alt={viewer.images[viewer.index]?.alt ?? ''} className="max-h-[88dvh] max-w-[92vw] rounded-lg bg-white object-contain" onClick={(event) => event.stopPropagation()} />
          {viewer.images.length > 1 && <button type="button" className="gallery-arrow absolute right-4 top-1/2 -translate-y-1/2" onClick={(event) => { event.stopPropagation(); setViewer({ ...viewer, index: (viewer.index + 1) % viewer.images.length }); }} aria-label="Sonraki görsel"><ChevronRight /></button>}
        </div>
      )}
    </div>
  );
}

function UnitCard({ unit, onOpen }: { unit: ProjectUnitType; onOpen: (plans: Array<{ url: string | null; alt: string }>, index: number) => void }) {
  const plans = (unit.floorPlans ?? []).filter((plan) => plan.url).sort((a, b) => a.sortOrder - b.sortOrder);
  const gross = areaText(unit.grossAreaMinM2, unit.grossAreaMaxM2);
  const net = areaText(unit.netAreaMinM2, unit.netAreaMaxM2);
  const viewerImages = plans.map((plan, i) => ({ url: plan.url, alt: `${unit.name} kat planı ${i + 1}` }));
  return (
    <article className="surface p-5" data-testid={`card-unit-${unit.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-display text-lg font-bold text-[#203b34]">{unit.name}</h3>
          <p className="text-sm text-muted-foreground">{unit.roomLabel}</p>
        </div>
        <p className="font-bold text-primary">{priceText(unit.minPrice, unit.maxPrice)}</p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {gross && <div><dt className="text-xs text-muted-foreground">Brüt alan</dt><dd className="font-semibold">{gross}</dd></div>}
        {net && <div><dt className="text-xs text-muted-foreground">Net alan</dt><dd className="font-semibold">{net}</dd></div>}
        <div><dt className="text-xs text-muted-foreground">Toplam konut</dt><dd className="font-semibold">{unit.totalUnits.toLocaleString('tr-TR')}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Satıştaki konut</dt><dd className="font-semibold">{unit.availableUnits.toLocaleString('tr-TR')}</dd></div>
      </dl>
      {unit.description && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-muted-foreground">{unit.description}</p>}
      {plans.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold text-muted-foreground">Kat planları</p>
          <div className="flex gap-2 overflow-x-auto">
            {plans.map((plan, i) => (
              <button type="button" key={plan.id} onClick={() => onOpen(viewerImages, i)} aria-label={`${unit.name} kat planı ${i + 1} büyüt`} className="h-24 w-32 shrink-0 cursor-zoom-in overflow-hidden rounded-xl border border-border bg-white" data-testid={`button-floor-plan-${plan.id}`}>
                <img src={fileUrl(plan.url) ?? ''} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.opacity = '0'; }} className="h-full w-full object-contain" />
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function Publisher({ project }: { project: PublicProjectDetail }) {
  const developer = project.developer;
  const phone = developer.phone?.trim() ?? '';
  const email = developer.email?.trim() ?? '';
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const whatsapp = developer.showWhatsapp ? whatsappNumber(phone) : null;
  const logo = fileUrl(developer.logoUrl);
  const [failed, setFailed] = useState(false);
  return (
    <div className="mt-5 border-t border-border pt-5" data-testid="card-project-publisher">
      <div className="flex items-center gap-3 rounded-xl bg-muted/70 p-4">
        <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white text-primary">
          {logo && !failed ? <img src={logo} alt="" onError={() => setFailed(true)} className="h-full w-full object-contain" /> : <Building2 size={22} />}
        </div>
        <div className="min-w-0 flex-1">
          <Link href={developerHref(developer.slug)} className="block truncate font-bold hover:text-primary" data-testid="link-project-publisher">{developer.displayName}</Link>
          <p className="text-xs text-muted-foreground">{developerTypeLabel[developer.profileType]}</p>
          <Link href={developerHref(developer.slug)} className="text-xs font-semibold text-primary">Firma profili</Link>
        </div>
      </div>
      <div className="mt-4 grid gap-2">
        {phone && <a href={`tel:${phone}`} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-white"><Phone size={17} /> {phone}</a>}
        {whatsapp && <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-white text-sm font-semibold"><MessageCircle size={16} /> WhatsApp</a>}
        {emailOk && <a href={`mailto:${email}`} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-white text-sm font-semibold"><Mail size={16} /> E-posta</a>}
        {!phone && !whatsapp && !emailOk && <p className="rounded-xl bg-muted px-4 py-3 text-center text-sm text-muted-foreground">İletişim bilgisi paylaşılmamış.</p>}
      </div>
    </div>
  );
}

function Related({ project }: { project: PublicProjectDetail }) {
  const related = usePublicProjectProperties(project.id, { page: 1, limit: 6, sort: 'newest' }, project.propertyCount > 0);
  if (project.propertyCount === 0) return null;
  return (
    <section className="mt-12" data-testid="section-project-properties">
      <SectionTitle title="Bu projedeki ilanlar" />
      {related.isLoading ? <div className="skeleton h-40 rounded-2xl" /> : related.error ? (
        <ErrorState retry={() => void related.refetch()} message="İlanlar şu anda yüklenemedi." />
      ) : related.data?.items.length ? (
        <div className="home-property-grid grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {related.data.items.map((property) => <PropertyCardView key={property.id} property={property} />)}
        </div>
      ) : null}
    </section>
  );
}
