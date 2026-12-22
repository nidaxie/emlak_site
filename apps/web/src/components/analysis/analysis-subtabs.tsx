import type { ReactNode } from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import type { LucideIcon } from 'lucide-react';

// Deprem Analizi ve Mahalle Endeksi ana sekmelerinin ortak alt sekmeleri.
// Yalnız etkin alt sekmenin içeriği DOM'a bağlanır; harita bu yüzden her zaman
// görünür bir kapta kurulur ve boyutunu doğru hesaplar.

export type AnalysisSection = { value: string; label: string; icon: LucideIcon };

export function AnalysisSubtabs({ sections, value, onChange, label, idPrefix, content }: {
  sections: AnalysisSection[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  idPrefix: string;
  content: Record<string, ReactNode>;
}) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onChange}>
      <TabsPrimitive.List aria-label={label} className="mt-4 grid grid-cols-3 gap-1 rounded-2xl border border-border bg-muted/60 p-1" data-testid={`${idPrefix}-subtabs`}>
        {sections.map(({ value: key, label: text, icon: Icon }) => (
          <TabsPrimitive.Trigger
            key={key}
            value={key}
            className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-xs font-semibold leading-tight text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:shadow-sm sm:flex-row sm:gap-2 sm:px-3 sm:text-sm"
            data-testid={`${idPrefix}-subtab-${key}`}
          >
            <Icon size={16} className="shrink-0" aria-hidden="true" />{text}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {sections.map(({ value: key }) => (
        <TabsPrimitive.Content key={key} value={key} className="mt-5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4">
          {content[key]}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
