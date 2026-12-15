import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { ApiRequestError } from '@/lib/api-client';
import { ErrorState, Pagination, SkeletonGrid, inputClass } from '@/components/market-ui';
import { useCities, useDistricts, useNeighborhoods } from '@/hooks/use-api';
import { usePublicProjects } from '@/hooks/use-public-professionals';
import {
  amenityLabel,
  constructionStatusLabel,
  developerTypeLabel,
  projectTypeLabel,
} from '@/components/admin/professional-labels';
import { PROJECTS_PATH, ProjectCardView, useClampPage, usePageMeta } from '@/components/public/public-ui';
import type { ProjectAmenity, PublicProjectListQuery } from '@/types/api';
import { ViewToggle } from '@/components/public/view-toggle';
import { MAP_AREA_KEYS, MAP_PARAM_KEYS } from '@/services/map-search';
const MapResults = lazy(() => import('@/components/public/map-results').then((m) => ({ default: m.MapResults })));

const sorts = [['newest', 'En yeni'], ['oldest', 'En eski'], ['price_asc', 'Fiyat: artan'], ['price_desc', 'Fiyat: azalan']] as const;
const filterKeys = ['q', 'city', 'district', 'neighborhood', 'projectType', 'constructionStatus', 'developerType', 'rooms', 'minPrice', 'maxPrice', 'amenities'] as const;
const amenities = Object.keys(amenityLabel) as ProjectAmenity[];
export const projectsListKey = 'yuva-konut-projeleri-search';

function Select({ label, value, onChange, options, empty, disabled = false, testid }: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]>; empty: string; disabled?: boolean; testid: string }) {
  return (
    <label className="mb-4 block text-xs font-semibold text-muted-foreground">
      {label}
      <select aria-label={label} className={`${inputClass} mt-1.5`} value={value} disabled={disabled} data-testid={testid} onChange={(event) => onChange(event.target.value)}>
        <option value="">{empty}</option>
        {options.map(([optionValue, text]) => <option key={optionValue} value={optionValue}>{text}</option>)}
      </select>
    </label>
  );
}

export function PublicProjectsPage() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const initial = useMemo(() => Object.fromEntries(params.entries()) as Record<string, string>, [params]);
  const [filters, setFilters] = useState<Record<string, string>>(initial);
  const [mobileFilter, setMobileFilter] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setFilters(initial), [initial]);
  usePageMeta('Konut Projeleri', 'Müteahhit ve inşaat firmalarının YUVA üzerindeki güncel konut projelerini inceleyin.', PROJECTS_PATH);
  useEffect(() => {
    try {
      sessionStorage.setItem(projectsListKey, search);
    } catch {
      // The back link still opens the plain list.
    }
  }, [search]);

  const sort = sorts.find(([value]) => value === initial.sort)?.[0] ?? 'newest';
  const page = Math.max(1, Number(initial.page || 1) || 1);
  const query = useMemo<PublicProjectListQuery>(() => ({
    page,
    limit: 12,
    sort,
    ...(initial.q ? { search: initial.q } : {}),
    ...(initial.city ? { city: initial.city } : {}),
    ...(initial.city && initial.district ? { district: initial.district } : {}),
    ...(initial.city && initial.district && initial.neighborhood ? { neighborhood: initial.neighborhood } : {}),
    ...(initial.projectType in projectTypeLabel ? { projectType: initial.projectType as PublicProjectListQuery['projectType'] } : {}),
    ...(initial.constructionStatus in constructionStatusLabel ? { constructionStatus: initial.constructionStatus as PublicProjectListQuery['constructionStatus'] } : {}),
    ...(initial.developerType in developerTypeLabel ? { developerType: initial.developerType as PublicProjectListQuery['developerType'] } : {}),
    ...(initial.rooms ? { rooms: Number(initial.rooms) } : {}),
    ...(initial.minPrice ? { minPrice: initial.minPrice } : {}),
    ...(initial.maxPrice ? { maxPrice: initial.maxPrice } : {}),
    ...(initial.amenities ? { amenities: initial.amenities } : {}),
  }), [initial, page, sort]);
  const results = usePublicProjects(query);
  const cities = useCities();
  const selectedCity = cities.data?.find((item) => item.name === filters.city);
  const districts = useDistricts(selectedCity?.id ?? '');
  const selectedDistrict = districts.data?.find((item) => item.name === filters.district);
  const hoods = useNeighborhoods(selectedDistrict?.id ?? '');
  const selectedAmenities = (filters.amenities ?? '').split(',').filter(Boolean);

  const closeFilters = () => {
    setMobileFilter(false);
    filterButton.current?.focus();
  };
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

  const apply = (nextPage = 1, nextFilters: Record<string, string> = filters) => {
    const next = new URLSearchParams();
    // A new city/district/neighbourhood opens the map on that place again.
    const placeChanged = ['city', 'district', 'neighborhood'].some((key) => (nextFilters[key] || '') !== (initial[key] || ''));
    Object.entries(nextFilters).forEach(([key, value]) => {
      if (placeChanged && MAP_AREA_KEYS.includes(key)) return;
      if (value && key !== 'page') next.set(key, value);
    });
    if (nextPage > 1) next.set('page', String(nextPage));
    const text = next.toString();
    setFilters(nextFilters);
    navigate(text ? `${PROJECTS_PATH}?${text}` : PROJECTS_PATH);
    setMobileFilter(false);
  };
  const change = (key: string, value: string) => setFilters((previous) => ({
    ...previous,
    [key]: value,
    ...(key === 'city' ? { district: '', neighborhood: '' } : {}),
    ...(key === 'district' ? { neighborhood: '' } : {}),
  }));
  const toggleAmenity = (amenity: ProjectAmenity) => {
    const set = new Set(selectedAmenities);
    if (set.has(amenity)) set.delete(amenity);
    else set.add(amenity);
    change('amenities', amenities.filter((item) => set.has(item)).join(','));
  };
  const clearFilters = () => apply(1, sort !== 'newest' ? { sort } : {});
  const active = filterKeys.flatMap((key) => initial[key] ? [{ key, value: initial[key] }] : []);
  const chipLabel = (key: string, value: string) => {
    const amount = Number(value).toLocaleString('tr-TR');
    if (key === 'q') return `“${value}”`;
    if (key === 'minPrice') return `En az ₺${amount}`;
    if (key === 'maxPrice') return `En çok ₺${amount}`;
    if (key === 'rooms') return `${value} oda`;
    if (key === 'projectType') return projectTypeLabel[value as keyof typeof projectTypeLabel] ?? value;
    if (key === 'constructionStatus') return constructionStatusLabel[value as keyof typeof constructionStatusLabel] ?? value;
    if (key === 'developerType') return developerTypeLabel[value as keyof typeof developerTypeLabel] ?? value;
    if (key === 'amenities') return value.split(',').map((item) => amenityLabel[item as ProjectAmenity] ?? item).join(', ');
    return value;
  };
  const removeFilter = (key: string) => {
    const next = { ...initial };
    delete next[key];
    if (key === 'city') {
      delete next.district;
      delete next.neighborhood;
    }
    if (key === 'district') delete next.neighborhood;
    apply(1, next);
  };
  const view = initial.view === 'map' ? 'map' : 'list';
  const setView = (nextView: 'list' | 'map') => {
    const next = new URLSearchParams(search);
    next.delete('page');
    if (nextView === 'map') next.set('view', 'map');
    else MAP_PARAM_KEYS.forEach((key) => next.delete(key));
    const text = next.toString();
    navigate(text ? `${PROJECTS_PATH}?${text}` : PROJECTS_PATH);
  };
  const writeArea = (area: Record<string, string>) => {
    const next = new URLSearchParams(search);
    MAP_AREA_KEYS.forEach((key) => next.delete(key));
    Object.entries(area).forEach(([key, value]) => next.set(key, value));
    navigate(`${PROJECTS_PATH}?${next.toString()}`, { replace: true });
  };
  const mapFilters = useMemo(() => {
    const { page: _page, limit: _limit, ...rest } = query;
    return rest as Record<string, string | number | undefined>;
  }, [query]);
  const errorText = results.error instanceof ApiRequestError && results.error.status === 400
    ? 'Filtre değerleri geçerli değil. Fiyat aralığını veya konum seçimini kontrol edin.'
    : results.error instanceof ApiRequestError ? results.error.message : 'Projeler şu anda yüklenemedi.';

  useClampPage(results.data, (last) => apply(last, initial));

  const panel = (
    <form className="filter-panel surface h-fit p-5" onSubmit={(event) => { event.preventDefault(); apply(); }} aria-label="Proje filtreleri">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Filtreler</h2>
        <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={clearFilters} data-testid="button-clear-project-filters">Temizle</button>
      </div>
      <div className="filter-panel-fields">
        <label className="mb-4 block text-xs font-semibold text-muted-foreground">
          Proje adı
          <span className="relative mt-1.5 block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={filters.q ?? ''} onChange={(event) => change('q', event.target.value)} className={`${inputClass} pl-9`} placeholder="Proje ara" aria-label="Proje adı" data-testid="input-project-search" />
          </span>
        </label>
        <Select label="Şehir" value={filters.city ?? ''} onChange={(value) => change('city', value)} options={(cities.data ?? []).map((item) => [item.name, item.name])} empty="Tüm şehirler" testid="select-project-filter-city" />
        <Select label="İlçe" value={filters.district ?? ''} onChange={(value) => change('district', value)} options={(districts.data ?? []).map((item) => [item.name, item.name])} empty={selectedCity ? 'Tüm ilçeler' : 'Önce şehir seçin'} disabled={!selectedCity} testid="select-project-filter-district" />
        <Select label="Mahalle" value={filters.neighborhood ?? ''} onChange={(value) => change('neighborhood', value)} options={(hoods.data ?? []).map((item) => [item.name, item.name])} empty={selectedDistrict ? 'Tüm mahalleler' : 'Önce ilçe seçin'} disabled={!selectedDistrict} testid="select-project-filter-neighborhood" />
        <Select label="Proje tipi" value={filters.projectType ?? ''} onChange={(value) => change('projectType', value)} options={Object.entries(projectTypeLabel)} empty="Tüm proje tipleri" testid="select-project-filter-type" />
        <Select label="İnşaat durumu" value={filters.constructionStatus ?? ''} onChange={(value) => change('constructionStatus', value)} options={Object.entries(constructionStatusLabel)} empty="Tüm durumlar" testid="select-project-filter-construction" />
        <Select label="Firma türü" value={filters.developerType ?? ''} onChange={(value) => change('developerType', value)} options={Object.entries(developerTypeLabel)} empty="Müteahhit ve inşaat firması" testid="select-project-filter-developer-type" />
        <Select label="Oda sayısı (konut tipi)" value={filters.rooms ?? ''} onChange={(value) => change('rooms', value)} options={['1', '2', '3', '4', '5', '6'].map((value) => [value, `${value} oda`])} empty="Fark etmez" testid="select-project-filter-rooms" />
        <fieldset className="mb-4">
          <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">Fiyat aralığı (₺)</legend>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min="0" step="any" inputMode="decimal" className={inputClass} placeholder="Minimum" aria-label="Fiyat minimum" value={filters.minPrice ?? ''} onChange={(event) => change('minPrice', event.target.value)} data-testid="input-project-filter-min-price" />
            <input type="number" min="0" step="any" inputMode="decimal" className={inputClass} placeholder="Maksimum" aria-label="Fiyat maksimum" value={filters.maxPrice ?? ''} onChange={(event) => change('maxPrice', event.target.value)} data-testid="input-project-filter-max-price" />
          </div>
          <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">Oda ve fiyat aynı konut tipinde birlikte aranır.</p>
        </fieldset>
        <fieldset className="mb-4">
          <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">Proje olanakları</legend>
          <div className="grid gap-1.5">
            {amenities.map((amenity) => (
              <label key={amenity} className="flex items-center gap-2 text-sm text-[#203b34]">
                <input type="checkbox" checked={selectedAmenities.includes(amenity)} onChange={() => toggleAmenity(amenity)} data-testid={`checkbox-project-amenity-${amenity}`} />
                {amenityLabel[amenity]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="filter-panel-actions">
        <button type="submit" className="mt-1 h-11 w-full rounded-xl bg-primary font-semibold text-white" data-testid="button-apply-project-filters">Sonuçları göster</button>
      </div>
    </form>
  );

  return (
    <div className="mx-auto min-w-0 max-w-[1440px] px-5 py-8 md:py-10 lg:px-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-bold uppercase tracking-[.16em] text-primary">YUVA’da keşfedin</p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#203b34] sm:text-4xl">Konut Projeleri</h1>
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite" data-testid="text-project-result-count">
            {results.isLoading ? 'Projeler aranıyor.' : results.data ? `${results.data.total.toLocaleString('tr-TR')} proje bulundu` : 'Sonuçlar yüklenemedi'}
          </p>
        </div>
        <div className="listing-toolbar">
          <button ref={filterButton} type="button" className="filter-mobile-button" aria-haspopup="dialog" aria-expanded={mobileFilter} onClick={() => setMobileFilter(true)} data-testid="button-project-filters">
            <SlidersHorizontal size={16} />Filtrele{active.length > 0 && <span className="filter-count">{active.length}</span>}
          </button>
          <ViewToggle view={view} onChange={setView} />
          <label className="text-sm text-muted-foreground">
            Sırala
            <select aria-label="Projeleri sırala" className={`${inputClass} mt-1 min-w-44`} value={sort} data-testid="select-project-sort" onChange={(event) => apply(1, { ...initial, sort: event.target.value === 'newest' ? '' : event.target.value })}>
              {sorts.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        </div>
      </div>

      {active.length > 0 && (
        <div className="active-filter-list" aria-label="Uygulanan filtreler">
          <span className="active-filter-heading">Uygulanan filtreler</span>
          {active.map(({ key, value }) => (
            <button key={key} type="button" className="active-filter-chip" aria-label={`${chipLabel(key, value)} filtresini kaldır`} onClick={() => removeFilter(key)} data-testid={`chip-project-filter-${key}`}>{chipLabel(key, value)}<X size={14} /></button>
          ))}
          <button type="button" className="clear-active-filters" onClick={clearFilters} data-testid="button-clear-all-project-chips">Tümünü temizle</button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[270px_minmax(0,1fr)] lg:gap-7">
        <aside className="hidden lg:block">{panel}</aside>
        <section aria-label="Proje sonuçları" aria-busy={results.isLoading}>
          {view === 'map' ? (
            <Suspense fallback={<SkeletonGrid />}><MapResults key={`${initial.city ?? ''}|${initial.district ?? ''}|${initial.neighborhood ?? ''}`} kind="project" filters={mapFilters} params={initial} onAreaChange={writeArea} onShowList={() => setView('list')} /></Suspense>
          ) : results.isLoading ? <SkeletonGrid /> : results.error ? (
            <ErrorState retry={() => void results.refetch()} message={errorText} />
          ) : results.data?.items.length ? (
            <>
              <div className="home-property-grid grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {results.data.items.map((project) => <ProjectCardView key={project.id} project={project} />)}
              </div>
              <Pagination page={results.data.page} limit={results.data.limit} total={results.data.total} onChange={(nextPage) => apply(nextPage, initial)} />
            </>
          ) : (
            <div className="surface flex min-h-64 flex-col items-center justify-center px-6 py-12 text-center" data-testid="empty-projects">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-[#e9eee8] text-primary"><Search size={21} /></span>
              <h2 className="mt-4 font-display text-xl font-bold">{active.length > 0 ? 'Aramanıza uygun proje bulunamadı' : 'Şu anda yayında konut projesi bulunmuyor'}</h2>
              {active.length > 0 ? (
                <button type="button" className="mt-5 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white" onClick={clearFilters}>Filtreleri temizle</button>
              ) : (
                <Link href="/ilanlar" className="mt-5 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white">İlanlara göz atın</Link>
              )}
            </div>
          )}
        </section>
      </div>

      {mobileFilter && (
        <div className="filter-backdrop fixed inset-0 z-50 flex items-end bg-black/40 p-3 lg:hidden" onClick={closeFilters}>
          <div role="dialog" aria-modal="true" aria-label="Proje filtreleri" className="filter-mobile-panel max-h-[90dvh] w-full overflow-auto rounded-2xl bg-background" onClick={(event) => event.stopPropagation()}>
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
