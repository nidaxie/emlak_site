import { ChevronDown } from 'lucide-react';
import type { NeighborhoodCategoryScore, NeighborhoodServiceScore, NeighborhoodUnavailableCategory } from '@/types/api';
import { TONE_CLASSES } from './earthquake-presentation';
import { ACCESS_COLOR, ACCESS_ORDER, ACCESS_TONE, CATEGORY_META, UNAVAILABLE_META, formatDistance, formatIndex } from './neighborhood-presentation';

// Kamu sekmesi ile yönetim ayrıntı panelinin ortak parçaları.

const percent = (value: number) => `%${Math.round(value).toLocaleString('tr-TR')}`;

/** 0–100 erişim ölçeği (düşük → yüksek) ve puanın yeri. */
export function AccessScale({ score, label }: { score: number; label: string }) {
  const position = Math.min(100, Math.max(0, score));
  return (
    <div className="relative" role="img" aria-label={`Erişim ölçeği: 0 ile 100 arasında ${formatIndex(score)}. ${label}.`}>
      <div className="hazard-scale">{ACCESS_ORDER.map((code) => <span key={code} style={{ background: ACCESS_COLOR[code] }} />)}</div>
      <span className="absolute -top-1.5 h-[1.3rem] w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card" style={{ left: `${position}%` }} aria-hidden="true" />
      <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>0 · Sınırlı erişim</span><span>Yüksek erişim · 100</span></div>
    </div>
  );
}

/** Yedi değerlendirme başlığı: beş puanlı kategori ve verisi olmayan iki başlık. */
export function CategoryScores({
  categories,
  demographics,
  environmentalRisks,
}: {
  categories: NeighborhoodCategoryScore[];
  demographics: NeighborhoodUnavailableCategory;
  environmentalRisks: NeighborhoodUnavailableCategory;
}) {
  return (
    <ul className="divide-y divide-border" data-testid="list-neighborhood-categories">
      {categories.map((category) => <CategoryRow key={category.key} category={category} />)}
      {([['demographics', demographics], ['environmentalRisks', environmentalRisks]] as const).map(([key, value]) => {
        const { icon: Icon, label } = UNAVAILABLE_META[key];
        return (
          <li key={key} className="flex items-start gap-3 py-3 text-sm" data-testid={`category-${key}`}>
            <Icon size={18} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">{label}</span>
                <span className="text-xs font-semibold text-muted-foreground">Veri mevcut değil</span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{value.reason} Endekse katılmaz.</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function CategoryRow({ category }: { category: NeighborhoodCategoryScore }) {
  const meta = CATEGORY_META[category.key];
  const Icon = meta.icon;
  const { score, classification } = category;
  const tone = classification ? TONE_CLASSES[ACCESS_TONE[classification.code]] : TONE_CLASSES.neutral;
  return (
    <li data-testid={`category-${category.key}`}>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 rounded-lg py-3 text-sm focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
          <Icon size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold">{category.label}</span>
              {score === null ? (
                <span className="text-xs font-semibold text-muted-foreground">Veri doğrulanmadı</span>
              ) : (
                <span className={`font-bold ${tone.text}`} data-testid={`category-score-${category.key}`}>
                  {formatIndex(score)}{classification && <span className="font-semibold"> · {classification.label}</span>}
                </span>
              )}
            </span>
            <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {score !== null && classification && <span className="block h-full rounded-full" style={{ width: `${Math.max(1, score)}%`, background: ACCESS_COLOR[classification.code] }} />}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">{meta.about}</span>
          </span>
          <ChevronDown size={17} className="mt-0.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="pb-4 pl-[1.9rem]">
          <ul className="grid gap-2.5 rounded-xl bg-muted/60 p-3 text-xs">
            {category.services.map((service) => <ServiceRow key={service.type} service={service} />)}
          </ul>
        </div>
      </details>
    </li>
  );
}

function ServiceRow({ service }: { service: NeighborhoodServiceScore }) {
  return (
    <li>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold">{service.label}</span>
        <span className={service.score === null ? 'text-muted-foreground' : 'font-bold'}>{service.score === null ? 'Veri doğrulanmadı' : `${formatIndex(service.score)} / 100`}</span>
      </div>
      <p className="mt-0.5 text-muted-foreground">
        {service.score === null
          ? 'Kaydın bu mahallede eksiksiz olduğu doğrulanamadı; düşük erişim anlamına gelmez.'
          : [
              `Yerleşim noktalarının ${percent(service.score)} kadarı ${formatDistance(service.thresholdM)} içinde`,
              service.medianDistanceM !== null ? `ortanca uzaklık ${formatDistance(service.medianDistanceM)}` : null,
              service.countInside !== null ? `mahallede ${service.countInside.toLocaleString('tr-TR')} kayıt` : null,
            ].filter(Boolean).join(' · ')}
      </p>
    </li>
  );
}
