import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { Building2, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { ApiRequestError, fileUrl } from '@/lib/api-client';
import { ErrorState, Pagination, inputClass } from '@/components/market-ui';
import { useCities, useDistricts } from '@/hooks/use-api';
import { usePublicDevelopers } from '@/hooks/use-public-professionals';
import { developerTypeLabel } from '@/components/admin/professional-labels';
import { DEVELOPERS_PATH, developerHref, useClampPage, usePageMeta } from '@/components/public/public-ui';
import type { DeveloperProfileType, PublicDeveloperCard, PublicDeveloperListQuery } from '@/types/api';

type Sort = NonNullable<PublicDeveloperListQuery['sort']>;
const sorts: Array<{ value: Sort; label: string }> = [
  { value: 'newest', label: 'En yeni' },
  { value: 'name_asc', label: 'Firma adı (A–Z)' },
  { value: 'name_desc', label: 'Firma adı (Z–A)' },
];
const sortValues = new Set<string>(sorts.map((item) => item.value));
const types: DeveloperProfileType[] = ['CONTRACTOR', 'CONSTRUCTION_COMPANY'];
export const developersListKey = 'yuva-muteahhitler-search';

function useDebounced(value: string, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function initials(name: string) {
  const letters = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0] ?? '').join('');
  return letters.toLocaleUpperCase('tr-TR') || 'Y';
}

function DeveloperCard({ developer }: { developer: PublicDeveloperCard }) {
  const cover = fileUrl(developer.coverUrl);
  const logo = fileUrl(developer.logoUrl);
  const [coverFailed, setCoverFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => setCoverFailed(false), [cover]);
  useEffect(() => setLogoFailed(false), [logo]);
  const place = [developer.district, developer.city].filter(Boolean).join(', ');
  const summary = developer.summary?.trim();

  return (
    <article className="min-w-0" data-testid={`card-developer-${developer.slug}`}>
      <Link
        href={developerHref(developer.slug)}
        className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e5e2d8] bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        data-testid={`link-developer-profile-${developer.slug}`}
      >
        <div className="relative z-0 aspect-[16/7] overflow-hidden bg-[#173d32]">
          {cover && !coverFailed ? (
            <img src={cover} alt="" loading="lazy" decoding="async" onError={() => setCoverFailed(true)} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[linear-gradient(135deg,#173d32_0%,#245c52_58%,#315f50_100%)] text-[#f0cf9c]/80" role="img" aria-label="Firma kapak fotoğrafı yok">
              <Building2 size={36} strokeWidth={1.2} />
            </div>
          )}
        </div>
        <div className="relative z-10 flex min-w-0 flex-col px-5 pb-5">
          <div className="relative z-10 -mt-8 mb-3 grid h-[72px] w-[72px] shrink-0 place-items-center overflow-hidden rounded-2xl border-[3px] border-white bg-[#f7f4ec] text-lg font-bold text-[#245c52] shadow-[0_8px_18px_rgba(23,61,50,.16)] sm:h-[84px] sm:w-[84px] sm:text-xl">
            {logo && !logoFailed ? (
              <img src={logo} alt="" loading="lazy" decoding="async" onError={() => setLogoFailed(true)} className="h-full w-full object-contain p-1.5" />
            ) : (
              <span aria-hidden="true">{initials(developer.displayName)}</span>
            )}
          </div>
          <span className="mb-1 w-fit rounded-full bg-[#e7f0ea] px-2.5 py-1 text-[11px] font-bold text-primary" data-testid={`text-developer-type-${developer.slug}`}>
            {developerTypeLabel[developer.profileType]}
          </span>
          <h2 className="line-clamp-2 break-words font-display text-lg font-bold leading-snug text-[#203b34] group-hover:text-primary">{developer.displayName}</h2>
          {place && (
            <p className="mt-2 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin size={14} className="shrink-0" />
              <span className="truncate">{place}</span>
            </p>
          )}
          {summary ? <p className="mt-2 line-clamp-3 text-sm leading-5 text-[#56665e]">{summary}</p> : null}
          <span className="mt-4 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Profili Gör</span>
        </div>
      </Link>
    </article>
  );
}

function DeveloperCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#e5e2d8] bg-white" aria-hidden="true">
      <div className="skeleton aspect-[16/7]" />
      <div className="px-5 pb-5">
        <div className="skeleton -mt-8 h-[72px] w-[72px] rounded-2xl sm:h-[84px] sm:w-[84px]" />
        <div className="skeleton mt-3 h-5 w-3/4" />
        <div className="skeleton mt-2 h-4 w-1/2" />
        <div className="skeleton mt-4 h-11 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function PublicDevelopersPage() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const urlQuery = params.get('q') ?? '';
  const city = params.get('city') ?? '';
  const district = params.get('district') ?? '';
  const rawType = params.get('type') ?? '';
  const type = types.includes(rawType as DeveloperProfileType) ? (rawType as DeveloperProfileType) : '';
  const requestedSort = params.get('sort') ?? 'newest';
  const sort = sortValues.has(requestedSort) ? (requestedSort as Sort) : 'newest';
  const page = Math.max(1, Number(params.get('page') || 1) || 1);
  const [draft, setDraft] = useState(urlQuery);
  // Only text the user typed may rewrite the URL; a link or back/forward wins.
  const typed = useRef(false);
  const [mobileFilter, setMobileFilter] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const debounced = useDebounced(draft, 300);
  const cities = useCities();
  const selectedCity = cities.data?.find((item) => item.name === city);
  const districts = useDistricts(selectedCity?.id ?? '');
  usePageMeta('Müteahhitler ve İnşaat Firmaları', 'YUVA üzerindeki müteahhit ve inşaat firmalarını şehir ve ilçeye göre keşfedin.', DEVELOPERS_PATH);

  useEffect(() => {
    typed.current = false;
    setDraft(urlQuery);
  }, [urlQuery]);
  useEffect(() => {
    try {
      sessionStorage.setItem(developersListKey, search);
    } catch {
      // The breadcrumb still opens the plain list.
    }
  }, [search]);

  const go = (next: URLSearchParams) => {
    const text = next.toString();
    navigate(text ? `${DEVELOPERS_PATH}?${text}` : DEVELOPERS_PATH);
  };

  useEffect(() => {
    if (!typed.current || debounced === urlQuery || draft !== debounced) return;
    typed.current = false;
    const next = new URLSearchParams(search);
    if (debounced) next.set('q', debounced);
    else next.delete('q');
    next.delete('page');
    go(next);
  }, [debounced, draft, search, urlQuery]);

  const query = useMemo<PublicDeveloperListQuery>(() => ({
    page,
    limit: 12,
    ...(urlQuery ? { search: urlQuery } : {}),
    ...(city ? { city } : {}),
    ...(city && district ? { district } : {}),
    ...(type ? { profileType: type } : {}),
    sort,
  }), [city, district, page, sort, type, urlQuery]);
  const results = usePublicDevelopers(query);
  const filtersActive = Boolean(urlQuery || city || district || type || sort !== 'newest');
  const activeFilterCount = [urlQuery, city, district, type].filter(Boolean).length;

  const closeFilters = () => {
    setMobileFilter(false);
    filterButton.current?.focus();
  };
  useEffect(() => {
    if (!mobileFilter) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeFilters();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileFilter]);

  const write = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(search);
    mutate(next);
    next.delete('page');
    go(next);
  };
  const clearFilters = () => {
    typed.current = false;
    setDraft('');
    setMobileFilter(false);
    navigate(DEVELOPERS_PATH);
  };
  useClampPage(results.data, (last) => {
    const next = new URLSearchParams(search);
    next.set('page', String(last));
    go(next);
  });
  const total = results.data?.total ?? 0;

  const filterPanel = (
    <form className="filter-panel surface h-fit p-5" onSubmit={(event) => event.preventDefault()} aria-label="Firma arama">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Filtreler</h2>
        <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={clearFilters} data-testid="button-clear-developer-filters">Temizle</button>
      </div>
      <div className="filter-panel-fields">
        <label className="mb-4 block text-xs font-semibold text-muted-foreground">
          Firma adı
          <span className="relative mt-1.5 block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={draft} onChange={(event) => { typed.current = true; setDraft(event.target.value); }} className={`${inputClass} pl-9`} placeholder="Firma ara" aria-label="Firma adı" data-testid="input-developer-search" />
          </span>
        </label>
        <label className="mb-4 block text-xs font-semibold text-muted-foreground">
          Firma türü
          <select aria-label="Firma türü" className={`${inputClass} mt-1.5`} value={type} data-testid="select-developer-type" onChange={(event) => {
            const value = event.target.value;
            write((next) => {
              if (value) next.set('type', value);
              else next.delete('type');
            });
          }}>
            <option value="">Tümü</option>
            {types.map((item) => <option key={item} value={item}>{developerTypeLabel[item]}</option>)}
          </select>
        </label>
        <label className="mb-4 block text-xs font-semibold text-muted-foreground">
          Şehir
          <select aria-label="Şehir" className={`${inputClass} mt-1.5`} value={city} data-testid="select-developer-city" onChange={(event) => {
            const value = event.target.value;
            write((next) => {
              if (value) next.set('city', value);
              else next.delete('city');
              next.delete('district');
            });
          }}>
            <option value="">Tüm şehirler</option>
            {cities.data?.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
        </label>
        <label className="mb-4 block text-xs font-semibold text-muted-foreground">
          İlçe
          <select aria-label="İlçe" className={`${inputClass} mt-1.5`} value={district} disabled={!selectedCity} data-testid="select-developer-district" onChange={(event) => {
            const value = event.target.value;
            write((next) => {
              if (value) next.set('district', value);
              else next.delete('district');
            });
          }}>
            <option value="">{selectedCity ? 'Tüm ilçeler' : 'Önce şehir seçin'}</option>
            {districts.data?.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
        </label>
      </div>
      <div className="filter-panel-actions lg:hidden">
        <button type="button" className="mt-1 h-11 w-full rounded-xl bg-primary font-semibold text-white" onClick={closeFilters}>Sonuçları göster</button>
      </div>
    </form>
  );

  return (
    <div className="mx-auto min-w-0 max-w-[1440px] px-5 py-8 md:py-10 lg:px-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-bold uppercase tracking-[.16em] text-primary">Profesyonel kullanıcılar</p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#203b34] sm:text-4xl">Müteahhitler ve İnşaat Firmaları</h1>
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite" data-testid="text-developer-result-count">
            {results.isLoading ? 'Firmalar yükleniyor.' : results.error ? 'Sonuçlar yüklenemedi' : `${total.toLocaleString('tr-TR')} firma bulundu`}
          </p>
        </div>
        <div className="listing-toolbar">
          <button ref={filterButton} type="button" className="filter-mobile-button" aria-haspopup="dialog" aria-expanded={mobileFilter} onClick={() => setMobileFilter(true)} data-testid="button-developer-filters">
            <SlidersHorizontal size={16} />Filtrele{activeFilterCount > 0 && <span className="filter-count">{activeFilterCount}</span>}
          </button>
          <label className="text-sm text-muted-foreground">
            Sırala
            <select aria-label="Sıralama" className={`${inputClass} mt-1 min-w-44`} value={sort} data-testid="select-developer-sort" onChange={(event) => {
              const value = event.target.value;
              write((next) => {
                if (value && value !== 'newest') next.set('sort', value);
                else next.delete('sort');
              });
            }}>
              {sorts.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[270px_minmax(0,1fr)] lg:gap-7">
        <aside className="hidden lg:block">{filterPanel}</aside>
        <section aria-label="Firma sonuçları" aria-busy={results.isLoading}>
          {results.isLoading ? (
            <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((item) => <DeveloperCardSkeleton key={item} />)}
            </div>
          ) : results.error ? (
            <ErrorState retry={() => void results.refetch()} message={results.error instanceof ApiRequestError ? results.error.message : 'Firma listesi şu anda yüklenemedi.'} />
          ) : total === 0 ? (
            <div className="rounded-2xl border border-[#e5e2d8] bg-white px-6 py-16 text-center" data-testid="empty-developers">
              <h2 className="font-display text-2xl font-bold text-[#203b34]">Aradığınız kriterlere uygun firma bulunamadı.</h2>
              <p className="mt-2 text-sm text-muted-foreground">Farklı bir firma adı, tür, şehir veya ilçe deneyin.</p>
              {filtersActive && (
                <button type="button" onClick={clearFilters} className="mt-6 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground">Filtreleri temizle</button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {results.data?.items.map((developer) => <DeveloperCard key={developer.id} developer={developer} />)}
              </div>
              <Pagination
                page={results.data?.page ?? page}
                limit={results.data?.limit ?? 12}
                total={total}
                onChange={(nextPage) => {
                  const next = new URLSearchParams(search);
                  if (nextPage > 1) next.set('page', String(nextPage));
                  else next.delete('page');
                  go(next);
                }}
              />
            </>
          )}
        </section>
      </div>

      {mobileFilter && (
        <div className="filter-backdrop fixed inset-0 z-50 flex items-end bg-black/40 p-3 lg:hidden" onClick={closeFilters}>
          <div role="dialog" aria-modal="true" aria-label="Firma filtreleri" className="filter-mobile-panel max-h-[90dvh] w-full overflow-auto rounded-2xl bg-background" onClick={(event) => event.stopPropagation()}>
            <div className="flex justify-end px-4 pt-3">
              <button type="button" onClick={closeFilters} aria-label="Filtre panelini kapat" className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted"><X size={19} /></button>
            </div>
            {filterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
