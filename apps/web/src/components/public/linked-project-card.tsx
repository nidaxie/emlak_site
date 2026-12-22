import { useEffect, useState, type MouseEvent } from 'react';
import { Link } from 'wouter';
import { ArrowRight, Building2, MapPin } from 'lucide-react';
import { fileUrl } from '@/lib/api-client';
import { projectHref } from '@/components/public/public-ui';
import type { PropertyDetailProject } from '@/types/api';

// Kart sayfanın altındadır; yönlendirme kaydırma konumunu koruduğundan proje
// sayfası ortasından açılmasın. Yeni sekme tıklamalarında bu sayfa kaymaz.
function showProjectFromTop(event: MouseEvent<HTMLAnchorElement>) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

/**
 * İlan detayındaki "Bağlı Konut Projesi" kartı. API `project` alanını yalnız
 * bağlı proje herkese açıkken doldurur; çağıran taraf null iken hiç çizmez.
 */
export function LinkedProjectCard({ project }: { project: PropertyDetailProject }) {
  const image = fileUrl(project.coverImageUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image]);
  const place = [project.district, project.city].filter(Boolean).join(', ');
  const name = project.name ?? 'Konut projesi';

  return (
    <section className="mt-6" aria-labelledby="linked-project-title" data-testid="section-linked-project">
      <h3 id="linked-project-title" className="mb-3 font-display text-lg font-bold">Bağlı Konut Projesi</h3>
      <Link
        href={projectHref(project.id)}
        onClick={showProjectFromTop}
        className="surface group flex w-full items-center gap-4 p-3 transition-colors hover:border-primary/50 sm:max-w-lg"
        data-testid={`link-linked-project-${project.id}`}
      >
        <div className="h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-muted sm:w-28">
          {image && !failed ? (
            <img src={image} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
          ) : (
            <div className="property-image-fallback grid h-full w-full place-items-center text-emerald-900/35" role="img" aria-label="Proje görseli kullanılamıyor">
              <Building2 size={28} strokeWidth={1.2} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-semibold leading-snug [overflow-wrap:anywhere] group-hover:text-primary">{name}</p>
          {place && (
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin size={14} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{place}</span>
            </p>
          )}
          <p className="mt-1.5 text-sm font-semibold text-primary">Projeyi İncele</p>
        </div>
        <ArrowRight size={20} className="mr-1 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </section>
  );
}
