import { List, Map as MapIcon } from 'lucide-react';

/** Liste / Harita switch shared by the listings and projects pages. */
export function ViewToggle({ view, onChange }: { view: 'list' | 'map'; onChange: (view: 'list' | 'map') => void }) {
  return <div className="view-toggle self-end" role="group" aria-label="Görünüm">
    <button type="button" aria-pressed={view === 'list'} onClick={() => view !== 'list' && onChange('list')} data-testid="view-list"><List size={15} aria-hidden="true" />Liste</button>
    <button type="button" aria-pressed={view === 'map'} onClick={() => view !== 'map' && onChange('map')} data-testid="view-map"><MapIcon size={15} aria-hidden="true" />Harita</button>
  </div>;
}
