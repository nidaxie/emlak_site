import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useRoute, useSearch, useLocation } from 'wouter';
import {
  Building2,
  Calendar,
  Home,
  KeyRound,
  Mail,
  Tag,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ApiRequestError, fileUrl } from '@/lib/api-client';
import { whatsappNumber } from '@/lib/whatsapp-number';
import {
  EmptyState,
  ErrorState,
  Pagination,
  PropertyCardView,
  SkeletonGrid,
  inputClass,
  labels,
} from '@/components/market-ui';
import { useToast } from '@/hooks/use-toast';
import {
  useAgent,
  useAgentProperties,
  useAgentShowcase,
  useCities,
  useDistricts,
  useNeighborhoods,
} from '@/hooks/use-api';
import type {
  AgentPublicProfile,
  PropertySort,
  PublicPropertyListQuery,
} from '@/types/api';

const tabs = ['vitrin', 'ilanlar', 'hakkimizda'] as const;
type StorefrontTab = (typeof tabs)[number];
const sorts = new Set<PropertySort>(['newest', 'oldest', 'price_asc', 'price_desc']);
const filterKeys = [
  'q',
  'listingType',
  'propertyType',
  'city',
  'district',
  'neighborhood',
  'minPrice',
  'maxPrice',
  'rooms',
  'livingRooms',
  'minArea',
  'maxArea',
] as const;
const listSearchKey = 'yuva-emlakcilar-search';

function useDebounced(value: string, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function errorMessage(error: unknown) {
  if (error instanceof ApiRequestError) return error.message;
  return 'İçerik şu anda yüklenemedi.';
}

function initials(name: string) {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('');
  return letters.toLocaleUpperCase('tr-TR') || 'E';
}

function membershipParts(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const formatted = new Intl.DateTimeFormat('tr-TR', {
    month: 'long',
    year: 'numeric',
  }).format(date);
  const titled = formatted.charAt(0).toLocaleUpperCase('tr-TR') + formatted.slice(1);
  return { month: titled, label: `${titled}'dan beri YUVA'da` };
}

function shortText(agent: AgentPublicProfile) {
  const showcase = agent.showcaseDescription?.trim();
  if (showcase) return showcase.slice(0, 180);
  const detail = agent.description?.trim();
  if (!detail) return null;
  return detail.slice(0, 180);
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}


function agentsListHref() {
  try {
    const saved = sessionStorage.getItem(listSearchKey) ?? '';
    if (!saved || saved.length > 400) return '/emlakcilar';
    const text = new URLSearchParams(saved).toString();
    if (!text || !/^[\w%&=+.\-~]*$/.test(text)) return '/emlakcilar';
    return `/emlakcilar?${text}`;
  } catch {
    return '/emlakcilar';
  }
}

function parseTab(value: string | null): StorefrontTab {
  return tabs.includes(value as StorefrontTab) ? (value as StorefrontTab) : 'vitrin';
}

export function AgentStorefrontPage() {
  const [match, params] = useRoute('/emlakci/:slug');
  const slug = params?.slug ?? '';
  const search = useSearch();
  const [, navigate] = useLocation();
  const agent = useAgent(slug);
  const query = useMemo(() => new URLSearchParams(search), [search]);
  const tab = parseTab(query.get('tab'));

  useEffect(() => {
    const profile = agent.data;
    if (!profile) return;
    const previousTitle = document.title;
    const meta = document.querySelector('meta[name="description"]');
    const previousDescription = meta?.getAttribute('content') ?? '';
    const summary = shortText(profile);
    document.title = `${profile.companyName} | YUVA`;
    meta?.setAttribute(
      'content',
      summary || `${profile.companyName}, ${profile.district}, ${profile.city}`,
    );
    let canonical = document.querySelector('link[rel="canonical"]');
    const created = !canonical;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    const previousHref = canonical.getAttribute('href');
    canonical.setAttribute('href', `${window.location.origin}/emlakci/${profile.slug}`);
    return () => {
      document.title = previousTitle;
      meta?.setAttribute('content', previousDescription);
      if (created) canonical?.remove();
      else if (previousHref) canonical?.setAttribute('href', previousHref);
    };
  }, [agent.data]);

  if (!match) return null;
  if (agent.isLoading) return <StorefrontSkeleton />;
  if (agent.error || !agent.data) {
    const notFound =
      (agent.error instanceof ApiRequestError && agent.error.status === 404) ||
      (agent.error instanceof Error && agent.error.message === 'Demo emlakçı profili bulunamadı.');
    return (
      <div className="mx-auto max-w-5xl px-5 py-16">
        {notFound ? (
          <EmptyState
            title="Emlakçı profili bulunamadı"
            text="Bu emlakçı profili mevcut değil veya yayında değil."
            href="/emlakcilar"
            action="Emlakçılara dön"
          />
        ) : (
          <ErrorState retry={() => void agent.refetch()} message={errorMessage(agent.error)} />
        )}
      </div>
    );
  }

  return (
    <Storefront
      agent={agent.data}
      slug={slug}
      search={search}
      tab={tab}
      navigate={navigate}
    />
  );
}

function Storefront({
  agent,
  slug,
  search,
  tab,
  navigate,
}: {
  agent: AgentPublicProfile;
  slug: string;
  search: string;
  tab: StorefrontTab;
  navigate: (path: string) => void;
}) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const rawTab = params.get('tab');
  const write = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(search);
    mutate(next);
    const text = next.toString();
    navigate(text ? `/emlakci/${slug}?${text}` : `/emlakci/${slug}`);
  };
  const openTab = (nextTab: StorefrontTab, extra?: (next: URLSearchParams) => void) => {
    write((next) => {
      if (nextTab === 'vitrin') next.delete('tab');
      else next.set('tab', nextTab);
      extra?.(next);
    });
  };
  useEffect(() => {
    if (rawTab && !tabs.includes(rawTab as StorefrontTab)) {
      write((next) => next.delete('tab'));
    }
  }, [rawTab]);
  const summary = shortText(agent);
  const membership = membershipParts(agent.createdAt);
  const joined = membership?.label ?? null;
  const place = [agent.district, agent.city].filter(Boolean).join(', ');
  const stats = agent.statistics;

  return (
    <div className="mx-auto min-w-0 max-w-[1440px] overflow-x-hidden px-5 py-6 lg:px-10 lg:py-8">
      <nav aria-label="Sayfa yolu" className="mb-4 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-primary">Ana Sayfa</Link>
        <span aria-hidden="true"> / </span>
        <Link href={agentsListHref()} className="hover:text-primary">Emlakçılar</Link>
        <span aria-hidden="true"> / </span>
        <span className="font-semibold text-foreground">{agent.companyName}</span>
      </nav>

      <div className="relative">
        <FirmHero agent={agent} />
        <FirmIdentity agent={agent} summary={summary} joined={joined} place={place} slug={slug} />
      </div>
      {stats && <FirmStatistics stats={stats} />}

      <div role="tablist" aria-label="Firma sayfası" className="mt-8 flex gap-6 overflow-x-auto border-b border-[#e5e2d8]">
        <TabButton selected={tab === 'vitrin'} onClick={() => openTab('vitrin')}>Firma Vitrini</TabButton>
        <TabButton selected={tab === 'ilanlar'} onClick={() => openTab('ilanlar')}>
          Tüm İlanlar{stats ? ` (${stats.published})` : ''}
        </TabButton>
        <TabButton selected={tab === 'hakkimizda'} onClick={() => openTab('hakkimizda')}>Hakkımızda</TabButton>
      </div>

      <div className="pt-6" role="tabpanel">
        {tab === 'vitrin' && (
          <Vitrin
            agent={agent}
            slug={slug}
            place={place}
            onAll={() => openTab('ilanlar', (next) => {
              filterKeys.forEach((key) => next.delete(key));
              next.delete('sort');
              next.delete('page');
            })}
            onListingType={(listingType) => openTab('ilanlar', (next) => {
              filterKeys.forEach((key) => next.delete(key));
              next.delete('sort');
              next.delete('page');
              next.set('listingType', listingType);
            })}
            onAbout={() => openTab('hakkimizda')}
          />
        )}
        {tab === 'ilanlar' && (
          <Portfolio slug={slug} search={search} params={params} write={write} companyName={agent.companyName} />
        )}
        {tab === 'hakkimizda' && <About agent={agent} joinedMonth={membership?.month ?? null} />}
      </div>
    </div>
  );
}

function TabButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`shrink-0 border-b-2 px-1 pb-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
    >
      {children}
    </button>
  );
}

function FirmHero({ agent }: { agent: AgentPublicProfile }) {
  const cover = fileUrl(agent.coverUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [cover]);
  return (
    <div className="relative z-0 overflow-hidden rounded-2xl bg-[#173d32]">
      {cover && !failed ? (
        <img
          src={cover}
          alt={`${agent.companyName} kapak fotoğrafı`}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-36 w-full object-cover sm:h-52 lg:h-[280px]"
        />
      ) : (
        <div
          className="flex h-36 w-full items-center justify-center bg-[linear-gradient(135deg,#173d32_0%,#245c52_58%,#315f50_100%)] text-[#f0cf9c]/80 sm:h-52 lg:h-[280px]"
          role="img"
          aria-label="Firma kapak fotoğrafı yok"
        >
          <Building2 size={42} strokeWidth={1.2} />
        </div>
      )}
    </div>
  );
}

function FirmIdentity({
  agent,
  summary,
  joined,
  place,
  slug,
}: {
  agent: AgentPublicProfile;
  summary: string | null;
  joined: string | null;
  place: string;
  slug: string;
}) {
  const logo = fileUrl(agent.logoUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logo]);
  const phone = agent.phone.trim();
  const email = agent.email.trim();
  const whatsapp = agent.showWhatsapp ? whatsappNumber(phone) : null;
  const { toast } = useToast();

  const share = async () => {
    const url = `${window.location.origin}/emlakci/${slug}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: agent.companyName, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Firma bağlantısı kopyalandı.' });
    } catch {
      toast({ title: 'Bağlantı kopyalanamadı.', variant: 'destructive' });
    }
  };

  return (
    <div className="relative z-10 px-1 sm:px-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="relative z-10 -mt-10 grid h-[92px] w-[92px] shrink-0 place-items-center overflow-hidden rounded-2xl border-4 border-white bg-[#f7f4ec] text-2xl font-bold text-[#245c52] shadow-[0_10px_24px_rgba(23,61,50,.18)] lg:-mt-14 lg:h-32 lg:w-32 lg:text-3xl">
          {logo && !failed ? (
            <img
              src={logo}
              alt={`${agent.companyName} logosu`}
              loading="lazy"
              onError={() => setFailed(true)}
              className="h-full w-full object-contain p-2"
            />
          ) : (
            <span aria-hidden="true">{initials(agent.companyName)}</span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end sm:pb-1">
          {phone && (
            <a href={`tel:${phone}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
              <Phone size={16} /> Telefon
            </a>
          )}
          {whatsapp && (
            <a
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-4 text-sm font-semibold text-[#203b34]"
            >
              <MessageCircle size={16} /> WhatsApp
            </a>
          )}
          {validEmail(email) && (
            <a href={`mailto:${email}`} className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-4 text-sm font-semibold text-[#203b34]">
              <Mail size={16} /> E-posta
            </a>
          )}
          <button
            type="button"
            onClick={() => void share()}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-4 text-sm font-semibold text-[#203b34]"
          >
            <Share2 size={16} /> Paylaş
          </button>
        </div>
      </div>
      <h1 className="mt-4 break-words font-display text-3xl font-extrabold tracking-tight text-[#203b34] md:text-4xl">
        {agent.companyName}
      </h1>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <p className="flex min-w-0 items-center gap-1.5">
          <MapPin size={15} className="shrink-0" />
          <span className="truncate">{place}</span>
        </p>
        {joined && (
          <p className="flex min-w-0 items-center gap-1.5 text-[#365a50]">
            <Calendar size={15} className="shrink-0" />
            <span>{joined}</span>
          </p>
        )}
      </div>
      {summary && <p className="mt-3 max-w-3xl text-sm leading-6 text-[#56665e]">{summary}</p>}
    </div>
  );
}

function FirmStatistics({
  stats,
}: {
  stats: NonNullable<AgentPublicProfile['statistics']>;
}) {
  const items = [
    ['Toplam Portföy', stats.portfolio, Building2],
    ['Yayındaki İlanlar', stats.published, Home],
    ['Satılan İlanlar', stats.sold, Tag],
    ['Kiralanan İlanlar', stats.rented, KeyRound],
  ] as const;
  return (
    <section className="mt-6 border-t border-[#e5e2d8] pt-6" aria-label="Firma portföy istatistikleri">
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 lg:grid-cols-4">
        {items.map(([label, value, Icon]) => (
          <div key={label} className="min-w-0 text-center">
            <Icon size={18} className="mx-auto text-primary" aria-hidden="true" />
            <p className="mt-2 font-display text-2xl font-extrabold text-[#203b34]">{value}</p>
            <p className="text-xs font-semibold text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs leading-5 text-muted-foreground">
        Satış ve kiralama sayıları, emlakçının YUVA üzerinde satıldı veya kiralandı olarak işaretlediği ilanları ifade eder.
      </p>
    </section>
  );
}

function Vitrin({
  agent,
  slug,
  place,
  onAll,
  onListingType,
  onAbout,
}: {
  agent: AgentPublicProfile;
  slug: string;
  place: string;
  onAll: () => void;
  onListingType: (listingType: 'SALE' | 'RENT') => void;
  onAbout: () => void;
}) {
  const showcase = useAgentShowcase(slug, true);
  const recent = useAgentProperties(slug, { page: 1, limit: 6, sort: 'newest' }, true);
  const featured = showcase.data?.items ?? [];
  const latest = recent.data?.items ?? [];
  const detail = agent.description?.trim();
  const showcaseText = agent.showcaseDescription?.trim();
  const showAbout = Boolean(detail && showcaseText && detail !== showcaseText);
  const noListings = !showcase.isLoading && !recent.isLoading && featured.length === 0 && latest.length === 0 && !showcase.error && !recent.error;

  return (
    <div className="grid gap-10">
      {showcase.isLoading ? <SkeletonGrid /> : showcase.error ? (
        <ErrorState retry={() => void showcase.refetch()} message={errorMessage(showcase.error)} />
      ) : featured.length > 0 ? (
        <section>
          <h2 className="font-display text-2xl font-bold text-[#203b34]">Öne Çıkan İlanlar</h2>
          <div className="home-property-grid mt-4 grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {featured.map((property) => <PropertyCardView key={property.id} property={property} />)}
          </div>
        </section>
      ) : null}

      {recent.isLoading ? <SkeletonGrid /> : recent.error ? (
        <ErrorState retry={() => void recent.refetch()} message={errorMessage(recent.error)} />
      ) : latest.length > 0 ? (
        <section>
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-2xl font-bold text-[#203b34]">Son Eklenen İlanlar</h2>
            <button type="button" onClick={onAll} className="text-sm font-semibold text-primary">Tümünü Gör</button>
          </div>
          <div className="home-property-grid mt-4 grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {latest.map((property) => <PropertyCardView key={property.id} property={property} />)}
          </div>
        </section>
      ) : null}

      {noListings && (
        <div className="rounded-2xl border border-[#e5e2d8] bg-white px-6 py-14 text-center">
          <h2 className="font-display text-2xl font-bold text-[#203b34]">Bu firmanın şu anda yayında ilanı bulunmuyor.</h2>
        </div>
      )}

      {(agent.statistics?.published ?? latest.length) > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => onListingType('SALE')} className="rounded-2xl border border-[#e5e2d8] bg-white px-5 py-4 text-left text-sm font-semibold text-[#203b34] hover:border-primary">
            Satılık İlanları İncele
          </button>
          <button type="button" onClick={() => onListingType('RENT')} className="rounded-2xl border border-[#e5e2d8] bg-white px-5 py-4 text-left text-sm font-semibold text-[#203b34] hover:border-primary">
            Kiralık İlanları İncele
          </button>
        </div>
      )}

      {showAbout && (
        <section className="max-w-3xl">
          <h2 className="font-display text-xl font-bold text-[#203b34]">Firma hakkında</h2>
          <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm leading-6 text-[#56665e]">{detail}</p>
          <p className="mt-2 text-sm text-muted-foreground">{place}</p>
          <button type="button" onClick={onAbout} className="mt-3 text-sm font-semibold text-primary">Hakkımızda</button>
        </section>
      )}
    </div>
  );
}

function Portfolio({
  slug,
  search,
  params,
  write,
  companyName,
}: {
  slug: string;
  search: string;
  params: URLSearchParams;
  write: (mutate: (next: URLSearchParams) => void) => void;
  companyName: string;
}) {
  const urlQuery = params.get('q') ?? '';
  const [draft, setDraft] = useState(urlQuery);
  const debounced = useDebounced(draft, 300);
  const [filters, setFilters] = useState<Record<string, string>>(() => Object.fromEntries(params.entries()));
  const [mobileFilter, setMobileFilter] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const typed = useRef(false);
  useEffect(() => {
    typed.current = false;
    setDraft(urlQuery);
  }, [urlQuery]);
  useEffect(() => setFilters(Object.fromEntries(params.entries())), [search]);
  useEffect(() => {
    if (!typed.current || debounced === urlQuery || draft !== debounced) return;
    typed.current = false;
    write((next) => {
      if (debounced) next.set('q', debounced);
      else next.delete('q');
      next.delete('page');
    });
  }, [debounced, draft, urlQuery]);
  useEffect(() => {
    if (!mobileFilter) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeFilters();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileFilter]);

  const sort = sorts.has(params.get('sort') as PropertySort)
    ? (params.get('sort') as PropertySort)
    : 'newest';
  const page = Math.max(1, Number(params.get('page') || 1) || 1);
  const query = useMemo<PublicPropertyListQuery>(() => ({
    page,
    limit: 12,
    sort,
    ...(urlQuery ? { search: urlQuery } : {}),
    ...(params.get('listingType') === 'SALE' || params.get('listingType') === 'RENT'
      ? { listingType: params.get('listingType') as 'SALE' | 'RENT' }
      : {}),
    ...(params.get('propertyType') ? { propertyType: params.get('propertyType') as PublicPropertyListQuery['propertyType'] } : {}),
    ...(params.get('city') ? { city: params.get('city')! } : {}),
    ...(params.get('district') ? { district: params.get('district')! } : {}),
    ...(params.get('neighborhood') ? { neighborhood: params.get('neighborhood')! } : {}),
    ...(params.get('minPrice') ? { minPrice: params.get('minPrice')! } : {}),
    ...(params.get('maxPrice') ? { maxPrice: params.get('maxPrice')! } : {}),
    ...(params.get('rooms') ? { rooms: Number(params.get('rooms')) } : {}),
    ...(params.get('livingRooms') ? { livingRooms: Number(params.get('livingRooms')) } : {}),
    ...(params.get('minArea') ? { minArea: params.get('minArea')! } : {}),
    ...(params.get('maxArea') ? { maxArea: params.get('maxArea')! } : {}),
  }), [page, params, sort, urlQuery]);
  const results = useAgentProperties(slug, query, true);
  const cities = useCities();
  const selectedCity = cities.data?.find((city) => city.name === filters.city);
  const districts = useDistricts(selectedCity?.id ?? '');
  const selectedDistrict = districts.data?.find((district) => district.name === filters.district);
  const hoods = useNeighborhoods(selectedDistrict?.id ?? '');

  const apply = (nextPage = 1) => {
    write((next) => {
      filterKeys.forEach((key) => next.delete(key));
      Object.entries(filters).forEach(([key, value]) => {
        if (value && key !== 'page' && key !== 'tab' && key !== 'sort') next.set(key, value);
      });
      if (draft) next.set('q', draft);
      else next.delete('q');
      if (sort !== 'newest') next.set('sort', sort);
      if (nextPage > 1) next.set('page', String(nextPage));
      else next.delete('page');
    });
    closeFilters();
  };
  const change = (key: string, value: string) => setFilters((previous) => ({
    ...previous,
    [key]: value,
    ...(key === 'city' ? { district: '', neighborhood: '' } : {}),
    ...(key === 'district' ? { neighborhood: '' } : {}),
  }));
  const clearFilters = () => {
    setDraft('');
    setFilters({});
    write((next) => {
      filterKeys.forEach((key) => next.delete(key));
      next.delete('sort');
      next.delete('page');
    });
    closeFilters();
  };
  const closeFilters = () => {
    setMobileFilter(false);
    filterButton.current?.focus();
  };
  const active = filterKeys.flatMap((key) => params.get(key) ? [{ key, value: params.get(key)! }] : []);

  const panel = (
    <form className="filter-panel surface h-fit p-5" onSubmit={(event) => { event.preventDefault(); apply(); }}>
      <div className="mb-5 flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Filtreler</h2>
        <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={clearFilters}>Temizle</button>
      </div>
      <div className="filter-panel-fields">
        <label className="mb-4 block text-xs font-semibold text-muted-foreground">
          İlan başlığı
          <span className="relative mt-1.5 block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={draft} onChange={(event) => { typed.current = true; setDraft(event.target.value); }} className={`${inputClass} pl-9`} placeholder="İlan başlığı" aria-label="İlan başlığı" />
          </span>
        </label>
        <FilterSelect label="İlan türü" value={filters.listingType || ''} onChange={(value) => change('listingType', value)} options={[['SALE', 'Satılık'], ['RENT', 'Kiralık']]} empty="Satılık veya kiralık" />
        <FilterSelect label="Emlak tipi" value={filters.propertyType || ''} onChange={(value) => change('propertyType', value)} options={['APARTMENT', 'HOUSE', 'VILLA', 'LAND', 'WORKPLACE'].map((key) => [key, labels[key]])} empty="Tüm emlak tipleri" />
        <FilterSelect label="Şehir" value={filters.city || ''} onChange={(value) => change('city', value)} options={(cities.data || []).map((city) => [city.name, city.name])} empty="Tüm şehirler" />
        <FilterSelect label="İlçe" value={filters.district || ''} onChange={(value) => change('district', value)} options={(districts.data || []).map((district) => [district.name, district.name])} empty="Tüm ilçeler" disabled={!selectedCity} />
        <FilterSelect label="Mahalle" value={filters.neighborhood || ''} onChange={(value) => change('neighborhood', value)} options={(hoods.data || []).map((neighborhood) => [neighborhood.name, neighborhood.name])} empty="Tüm mahalleler" disabled={!selectedDistrict} />
        <FilterRange label="Fiyat aralığı (₺)" min={filters.minPrice || ''} max={filters.maxPrice || ''} onMin={(value) => change('minPrice', value)} onMax={(value) => change('maxPrice', value)} />
        <div className="grid grid-cols-2 gap-x-3">
          <FilterSelect label="Oda sayısı" value={filters.rooms || ''} onChange={(value) => change('rooms', value)} options={['1', '2', '3', '4', '5'].map((value) => [value, `${value} oda`])} empty="Fark etmez" />
          <FilterSelect label="Salon sayısı" value={filters.livingRooms || ''} onChange={(value) => change('livingRooms', value)} options={['0', '1', '2', '3'].map((value) => [value, `${value} salon`])} empty="Fark etmez" />
        </div>
        <FilterRange label="Brüt alan (m²)" min={filters.minArea || ''} max={filters.maxArea || ''} onMin={(value) => change('minArea', value)} onMax={(value) => change('maxArea', value)} />
      </div>
      <div className="filter-panel-actions">
        <button type="submit" className="mt-1 h-11 w-full rounded-xl bg-primary font-semibold text-white">Sonuçları göster</button>
      </div>
    </form>
  );

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#203b34]">{companyName} ilanları</h2>
          <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
            {results.isLoading ? 'İlanlar aranıyor.' : results.data ? `${results.data.total.toLocaleString('tr-TR')} ilan bulundu` : 'Sonuçlar yüklenemedi'}
          </p>
        </div>
        <div className="listing-toolbar">
          <button ref={filterButton} type="button" className="filter-mobile-button" aria-haspopup="dialog" aria-expanded={mobileFilter} onClick={() => setMobileFilter(true)}>
            <SlidersHorizontal size={16} /> Filtreler{active.length > 0 && <span className="filter-count">{active.length}</span>}
          </button>
          <label className="text-sm text-muted-foreground">
            Sırala
            <select
              aria-label="İlanları sırala"
              className={`${inputClass} mt-1 min-w-44`}
              value={sort}
              onChange={(event) => write((next) => {
                const value = event.target.value;
                if (value && value !== 'newest') next.set('sort', value);
                else next.delete('sort');
                next.delete('page');
              })}
            >
              <option value="newest">En yeni</option>
              <option value="oldest">En eski</option>
              <option value="price_asc">Fiyat: artan</option>
              <option value="price_desc">Fiyat: azalan</option>
            </select>
          </label>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[270px_minmax(0,1fr)]">
        <aside className="hidden lg:block">{panel}</aside>
        <section aria-label="Firma ilanları" aria-busy={results.isLoading}>
          {results.isLoading ? <SkeletonGrid /> : results.error ? (
            <ErrorState retry={() => void results.refetch()} message={errorMessage(results.error)} />
          ) : results.data?.items.length ? (
            <>
              <div className="home-property-grid grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {results.data.items.map((property) => <PropertyCardView key={property.id} property={property} />)}
              </div>
              <Pagination page={results.data.page} limit={results.data.limit} total={results.data.total} onChange={(nextPage) => apply(nextPage)} />
            </>
          ) : (
            <div className="rounded-2xl border border-[#e5e2d8] bg-white px-6 py-14 text-center">
              <h3 className="font-display text-xl font-bold text-[#203b34]">Aramanıza uygun ilan bulunamadı</h3>
              {active.length > 0 && (
                <button type="button" onClick={clearFilters} className="mt-5 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground">Filtreleri temizle</button>
              )}
            </div>
          )}
        </section>
      </div>
      {mobileFilter && (
        <div className="filter-backdrop fixed inset-0 z-50 flex items-end bg-black/40 p-3 lg:hidden" onClick={closeFilters}>
          <div role="dialog" aria-modal="true" aria-label="Firma ilan filtreleri" className="filter-mobile-panel max-h-[90dvh] w-full overflow-auto rounded-2xl bg-background" onClick={(event) => event.stopPropagation()}>
            <div className="flex justify-end px-4 pt-3">
              <button type="button" onClick={closeFilters} aria-label="Filtre panelini kapat" className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted"><X size={19} /></button>
            </div>
            {panel}
          </div>
        </div>
      )}
    </div>
  );
}

function AboutCard({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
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

function About({
  agent,
  joinedMonth,
}: {
  agent: AgentPublicProfile;
  joinedMonth: string | null;
}) {
  const phone = agent.phone.trim();
  const email = agent.email.trim();
  const address = agent.address?.trim();
  const whatsapp = agent.showWhatsapp ? whatsappNumber(phone) : null;
  const description = agent.description?.trim();
  const emailOk = validEmail(email);
  const cityLine = [agent.city, agent.district].filter(Boolean).join(' / ');
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
      <div className="grid min-w-0 content-start gap-5">
        <AboutCard icon={<Building2 size={18} />} title="Firma Hakkında">
          <p className="font-semibold text-[#203b34]">{agent.companyName}</p>
          {description ? (
            <p className="mt-3 max-w-prose whitespace-pre-line text-sm leading-7 text-[#56665e]">{description}</p>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Firma açıklaması eklenmemiş.</p>
          )}
        </AboutCard>
        <AboutCard icon={<MapPin size={18} />} title="Ofis Konumu">
          <p className="text-xs text-muted-foreground">Şehir / İlçe</p>
          <p className="mt-1 break-words font-semibold text-[#203b34]">{cityLine || 'Konum bilgisi paylaşılmamış.'}</p>
          <p className="mt-4 text-xs text-muted-foreground">Firma adresi</p>
          {address ? (
            <p className="mt-1 whitespace-pre-line break-words font-semibold text-[#203b34]">{address}</p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">Firma adresi paylaşılmamış.</p>
          )}
        </AboutCard>
      </div>
      <div className="grid min-w-0 content-start gap-5">
        <AboutCard icon={<Phone size={18} />} title="İletişim Bilgileri">
          <div className="grid">
            {phone && (
              <div className="flex min-w-0 items-start gap-3 border-b border-[#ece9df] py-3 first:pt-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e7f0ea] text-primary"><Phone size={16} /></span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Telefon</p>
                  <a className="break-words font-semibold text-[#203b34] hover:text-primary" href={`tel:${phone}`}>{phone}</a>
                </div>
              </div>
            )}
            {emailOk && (
              <div className="flex min-w-0 items-start gap-3 border-b border-[#ece9df] py-3 first:pt-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e7f0ea] text-primary"><Mail size={16} /></span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">E-posta</p>
                  <a className="break-all font-semibold text-[#203b34] hover:text-primary" href={`mailto:${email}`}>{email}</a>
                </div>
              </div>
            )}
            {whatsapp && (
              <div className="flex min-w-0 items-start gap-3 py-3 first:pt-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e7f0ea] text-primary"><MessageCircle size={16} /></span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">WhatsApp</p>
                  <a className="font-semibold text-[#203b34] hover:text-primary" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">İletişime geç</a>
                </div>
              </div>
            )}
            {!phone && !emailOk && !whatsapp && (
              <p className="text-sm text-muted-foreground">İletişim bilgisi paylaşılmamış.</p>
            )}
          </div>
        </AboutCard>
        <AboutCard icon={<Calendar size={18} />} title="YUVA Firma Bilgileri">
          <p className="text-xs text-muted-foreground">Firma adı</p>
          <p className="mt-1 break-words font-semibold text-[#203b34]">{agent.companyName}</p>
          {joinedMonth && (
            <>
              <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground"><Calendar size={13} /> YUVA'ya katılım</p>
              <p className="mt-1 font-semibold text-[#203b34]">{joinedMonth}</p>
            </>
          )}
        </AboutCard>
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  empty = 'Seçin',
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
  empty?: string;
  disabled?: boolean;
}) {
  return (
    <label className="mb-4 block text-xs font-semibold text-muted-foreground">
      {label}
      <select className={`${inputClass} mt-1.5`} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">{empty}</option>
        {options.map(([optionValue, optionLabel]) => <option value={optionValue} key={optionValue}>{optionLabel}</option>)}
      </select>
    </label>
  );
}

function FilterRange({
  label,
  min,
  max,
  onMin,
  onMax,
}: {
  label: string;
  min: string;
  max: string;
  onMin: (value: string) => void;
  onMax: (value: string) => void;
}) {
  return (
    <fieldset className="mb-4">
      <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <input type="number" min="0" step="any" className={inputClass} placeholder="Minimum" aria-label={`${label} minimum`} value={min} onChange={(event) => onMin(event.target.value)} />
        <input type="number" min="0" step="any" className={inputClass} placeholder="Maksimum" aria-label={`${label} maksimum`} value={max} onChange={(event) => onMax(event.target.value)} />
      </div>
    </fieldset>
  );
}

function StorefrontSkeleton() {
  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 lg:px-10" aria-busy="true" aria-label="Firma profili yükleniyor">
      <div className="skeleton h-4 w-56" />
      <div className="skeleton mt-4 h-36 rounded-2xl sm:h-52 lg:h-[280px]" />
      <div className="skeleton -mt-10 h-[92px] w-[92px] rounded-2xl lg:-mt-14 lg:h-32 lg:w-32" />
      <div className="skeleton mt-4 h-8 w-64" />
      <div className="skeleton mt-3 h-4 w-40" />
    </div>
  );
}
