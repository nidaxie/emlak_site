import { useEffect, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { BedDouble, Building2, Heart, HardHat, MapPin } from 'lucide-react';
import { fileUrl } from '@/lib/api-client';
import { useAuth } from '@/hooks/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useToggleProjectFavorite } from '@/hooks/use-public-professionals';
import {
  constructionStatusLabel,
  developerTypeLabel,
  projectTypeLabel,
} from '@/components/admin/professional-labels';
import type { DeveloperProfileType, PublicProjectCard } from '@/types/api';

export const DEVELOPERS_PATH = '/muteahhitler-insaat-firmalari';
export const PROJECTS_PATH = '/konut-projeleri';
export const developerHref = (slug: string) => `/profesyonel/${encodeURIComponent(slug)}`;
export const projectHref = (id: string) => `/konut-projesi/${encodeURIComponent(id)}`;

/** "₺2.450.000'den başlayan fiyatlarla"; null is never shown as 0. */
export function startingPriceText(value: string | null | undefined) {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return `₺${amount.toLocaleString('tr-TR', { maximumFractionDigits: 0 })}'den başlayan fiyatlarla`;
}

export function tryMoney(value: string | null | undefined) {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₺${amount.toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`
    : null;
}

export function sellerTypeText(type: DeveloperProfileType | undefined) {
  return type ? developerTypeLabel[type] : '';
}

/**
 * A page past the end (stale link, items removed) jumps to the last real
 * page instead of showing an empty result.
 */
export function useClampPage(
  data: { page: number; limit: number; total: number; items: unknown[] } | undefined,
  goToPage: (page: number) => void,
) {
  useEffect(() => {
    if (!data || data.page <= 1 || data.items.length > 0) return;
    const last = Math.max(1, Math.ceil(data.total / data.limit));
    if (data.page > last) goToPage(last);
  }, [data]);
}

/** Sets title, meta description and canonical for a public page; restores on leave. */
export function usePageMeta(title: string | null, description: string | null, path: string | null) {
  useEffect(() => {
    if (!title) return;
    const previousTitle = document.title;
    const meta = document.querySelector('meta[name="description"]');
    const previousDescription = meta?.getAttribute('content') ?? '';
    document.title = `${title} | YUVA`;
    if (description) meta?.setAttribute('content', description.slice(0, 160));
    let canonical = document.querySelector('link[rel="canonical"]');
    const created = !canonical;
    const previousHref = canonical?.getAttribute('href') ?? null;
    if (path) {
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.setAttribute('rel', 'canonical');
        document.head.appendChild(canonical);
      }
      canonical.setAttribute('href', `${window.location.origin}${path}`);
    }
    return () => {
      document.title = previousTitle;
      meta?.setAttribute('content', previousDescription);
      if (path) {
        if (created) canonical?.remove();
        else if (previousHref) canonical?.setAttribute('href', previousHref);
      }
    };
  }, [title, description, path]);
}

/**
 * Shares or copies a link. Success is only reported when the browser
 * confirms it; a cancelled share stays silent.
 */
export function useShareLink() {
  const { toast } = useToast();
  return async (title: string, path: string, copyOnly = false) => {
    const url = `${window.location.origin}${path}`;
    if (!copyOnly && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url });
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return false;
      }
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard');
      await navigator.clipboard.writeText(url);
      toast({ title: 'Bağlantı kopyalandı.' });
      return true;
    } catch {
      toast({ title: 'Bağlantı kopyalanamadı.', description: url, variant: 'destructive' });
      return false;
    }
  };
}

export function ProjectFavoriteButton({
  project,
  className = '',
}: {
  project: Pick<PublicProjectCard, 'id' | 'isFavorite' | 'name'>;
  className?: string;
}) {
  const { isAuthenticated } = useAuth();
  const [location, go] = useLocation();
  const search = useSearch();
  const favorite = useToggleProjectFavorite();
  const target = `${location}${search ? `?${search}` : ''}`;
  return (
    <button
      type="button"
      aria-label={project.isFavorite ? 'Projeyi favorilerden çıkar' : 'Projeyi favorilere ekle'}
      aria-pressed={project.isFavorite}
      data-testid={`button-project-favorite-${project.id}`}
      disabled={favorite.isPending}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!isAuthenticated) {
          go(`/giris?returnTo=${encodeURIComponent(target)}`);
          return;
        }
        favorite.mutate({ id: project.id, favorite: project.isFavorite });
      }}
      className={`grid h-10 w-10 place-items-center rounded-full bg-white/95 transition hover:scale-105 disabled:opacity-70 ${project.isFavorite ? 'text-rose-600' : 'text-slate-600'} ${className}`}
    >
      <Heart size={18} fill={project.isFavorite ? 'currentColor' : 'none'} />
    </button>
  );
}

export function ProjectCardView({ project }: { project: PublicProjectCard }) {
  const image = fileUrl(project.coverImageUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image]);
  const place = [project.district, project.city].filter(Boolean).join(', ');
  const price = startingPriceText(project.startingPrice);
  const name = project.name ?? 'Konut projesi';

  return (
    <article className="property-card surface relative overflow-hidden group" data-testid={`card-project-${project.id}`}>
      <Link href={projectHref(project.id)} className="block" data-testid={`link-project-${project.id}`}>
        <div className="relative aspect-[1.42] overflow-hidden bg-muted">
          {image && !failed ? (
            <img
              src={image}
              alt={name}
              loading="lazy"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.035]"
            />
          ) : (
            <div className="property-image-fallback flex h-full w-full items-center justify-center text-emerald-900/35" role="img" aria-label="Proje görseli kullanılamıyor">
              <Building2 size={42} strokeWidth={1.2} />
            </div>
          )}
          {project.constructionStatus && (
            <span className="absolute left-4 top-4 rounded-full bg-[#f8f6ef]/95 px-3 py-1.5 text-xs font-semibold text-[#245c52]">
              {constructionStatusLabel[project.constructionStatus]}
            </span>
          )}
        </div>
        <div className="p-5">
          <div className="mb-1 flex items-start justify-between gap-3">
            <span className="line-clamp-2 break-words font-semibold leading-snug text-foreground group-hover:text-primary">{name}</span>
            {project.projectType && (
              <span className="mt-0.5 shrink-0 text-xs text-muted-foreground">{projectTypeLabel[project.projectType]}</span>
            )}
          </div>
          <p className={`mt-1 text-[17px] font-extrabold tracking-tight ${price ? 'text-[#245c52]' : 'text-muted-foreground'}`} data-testid={`text-project-price-${project.id}`}>
            {price ?? 'Fiyat bilgisi belirtilmemiş'}
          </p>
          {place && (
            <p className="mt-2 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin size={14} className="shrink-0" />
              <span className="truncate">{place}</span>
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
            {project.roomOptions.length > 0 && (
              <span className="flex min-w-0 items-center gap-1">
                <BedDouble size={14} className="shrink-0" />
                <span className="truncate">{project.roomOptions.join(', ')}</span>
              </span>
            )}
            {project.totalUnits > 0 && (
              <span className="flex items-center gap-1">
                <HardHat size={14} />
                {project.totalUnits.toLocaleString('tr-TR')} konut
              </span>
            )}
          </div>
          <p className="mt-2 truncate text-xs text-muted-foreground">
            <span className="font-semibold text-[#203b34]">{project.developer.displayName}</span>
            {' · '}
            {developerTypeLabel[project.developer.profileType]}
          </p>
        </div>
      </Link>
      <ProjectFavoriteButton project={project} className="absolute right-4 top-4 z-10" />
    </article>
  );
}
