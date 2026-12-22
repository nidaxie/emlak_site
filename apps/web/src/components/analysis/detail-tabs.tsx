import type { ReactNode } from 'react';
import { useCallback } from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { useLocation, useSearch } from 'wouter';

// İlan ve konut projesi detaylarının ortak sekme yapısı. Radix Tabs
// tablist/tab/tabpanel ARIA ilişkilerini ve ok tuşlarıyla gezinmeyi sağlar;
// pasif sekmenin içeriği DOM'a bağlanmaz (veri ve harita yalnız sekme
// açılınca yüklenir). Etkin sekme URL'de (?sekme=) tutulur: yenileme ve
// geri/ileri gezinmede korunur.

export const DETAIL_TAB_PARAM = 'sekme';

export type DetailTab = { value: string; label: string; content: ReactNode };

/** URL'deki sekme; bilinmeyen değer varsayılana düşer. */
export function useDetailTab(values: readonly string[], fallback: string, param = DETAIL_TAB_PARAM) {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const requested = new URLSearchParams(search).get(param);
  const active = requested && values.includes(requested) ? requested : fallback;
  const setActive = useCallback(
    (value: string) => {
      const params = new URLSearchParams(search);
      if (value === fallback) params.delete(param);
      else params.set(param, value);
      const text = params.toString();
      navigate(text ? `${location}?${text}` : location, { replace: true });
    },
    [search, location, navigate, fallback, param],
  );
  return [active, setActive] as const;
}

// Radix kendi id'lerini (aria-controls/aria-labelledby) üretir; onları ezmemek
// için düğmeyi data özniteliğiyle buluruz.
const triggerSelector = (prefix: string, value: string) => `[data-detail-tab="${prefix}:${value}"]`;

/**
 * Sağ karttaki analiz etiketinden sekmeye geçiş: sekmeyi açar, sekme alanına
 * kaydırır ve odağı etkin sekme düğmesine taşır (klavye kullanıcıları için).
 */
export function openDetailTab(prefix: string, value: string, setActive: (value: string) => void) {
  setActive(value);
  window.requestAnimationFrame(() => {
    const region = document.getElementById(`${prefix}-tabs`);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    region?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    document.querySelector<HTMLElement>(triggerSelector(prefix, value))?.focus({ preventScroll: true });
  });
}

export function DetailTabs({
  tabs,
  value,
  onChange,
  label,
  idPrefix,
}: {
  tabs: DetailTab[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  idPrefix: string;
}) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onChange} className="detail-tabs" id={`${idPrefix}-tabs`}>
      <TabsPrimitive.List aria-label={label} className="detail-tab-list" data-testid={`${idPrefix}-tablist`}>
        {tabs.map((tab) => (
          <TabsPrimitive.Trigger
            key={tab.value}
            value={tab.value}
            data-detail-tab={`${idPrefix}:${tab.value}`}
            className="detail-tab-trigger"
            data-testid={`${idPrefix}-tab-${tab.value}`}
          >
            {tab.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {tabs.map((tab) => (
        <TabsPrimitive.Content
          key={tab.value}
          value={tab.value}
          className="detail-tab-panel"
          data-testid={`${idPrefix}-panel-${tab.value}`}
        >
          {tab.content}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
