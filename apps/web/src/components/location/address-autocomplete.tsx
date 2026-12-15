import { useEffect, useId, useRef, useState } from 'react';
import { inputClass } from '@/components/market-ui';
import { ApiRequestError } from '@/lib/api-client';
import { geocodingApi } from '@/services/geocoding';
import type { GeocodePlace } from '@/types/api';

const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;
const LIMIT = 5;

type Scope = { cityId: string; districtId: string; neighborhoodId: string };

/**
 * Street input with backend suggestions (GET /geocoding/autocomplete).
 * Choosing a suggestion is optional and only fills the street (and the door
 * number when the suggestion has one and the field is empty); the selected
 * city/district/neighborhood never change. Requests are debounced, the
 * previous one is aborted, and suggestions of an older scope are dropped.
 */
export function AddressAutocomplete({
  id,
  label,
  value,
  onChange,
  onPick,
  scope,
  disabled,
  required,
  invalid,
  describedBy,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (place: GeocodePlace) => void;
  scope: Scope;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
}) {
  const listId = useId();
  const [items, setItems] = useState<GeocodePlace[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [state, setState] = useState<'idle' | 'loading' | 'empty' | 'error' | 'quota'>('idle');
  const typed = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const scopeKey = `${scope.cityId}|${scope.districtId}|${scope.neighborhoodId}`;

  // A new city/district/neighborhood invalidates the old suggestions.
  useEffect(() => {
    controller.current?.abort();
    setItems([]);
    setOpen(false);
    setState('idle');
  }, [scopeKey]);

  useEffect(() => {
    if (!typed.current) return;
    const query = value.trim();
    if (query.length < MIN_CHARS || !scope.cityId) {
      controller.current?.abort();
      setItems([]);
      setState('idle');
      return;
    }
    const timer = window.setTimeout(() => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setState('loading');
      geocodingApi
        .autocomplete({ text: query.slice(0, 100), ...scope, limit: LIMIT }, current.signal)
        .then((response) => {
          if (current.signal.aborted) return;
          setItems(response.items);
          setActive(-1);
          setState(response.items.length ? 'idle' : 'empty');
          setOpen(true);
        })
        .catch((error: unknown) => {
          if (current.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
          setItems([]);
          setState(error instanceof ApiRequestError && error.status === 429 ? 'quota' : 'error');
          setOpen(true);
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value, scopeKey]); // scopeKey stands for scope

  useEffect(() => () => controller.current?.abort(), []);

  const pick = (place: GeocodePlace) => {
    typed.current = false;
    controller.current?.abort();
    setOpen(false);
    setItems([]);
    onPick(place);
  };

  const status =
    state === 'loading' ? 'Öneriler yükleniyor…'
      : state === 'empty' ? 'Öneri bulunamadı. Adresi elle yazabilirsiniz.'
        : state === 'quota' ? 'Öneri limiti doldu. Adresi elle yazabilirsiniz.'
          : state === 'error' ? 'Adres önerileri şu anda alınamıyor. Adresi elle yazabilirsiniz.'
            : '';

  return (
    <div className="relative grid min-w-0 gap-1.5 text-sm font-semibold">
      <label htmlFor={id}>{label}{required ? ' *' : ''}</label>
      <input
        id={id}
        className={`${inputClass} min-w-0`}
        value={value}
        disabled={disabled}
        autoComplete="off"
        maxLength={100}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        data-testid={`input-address-${id}`}
        onChange={(event) => {
          typed.current = true;
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (!open || !items.length) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => (i + 1) % items.length); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => (i <= 0 ? items.length - 1 : i - 1)); }
          else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); pick(items[active]); }
          else if (event.key === 'Escape') { setOpen(false); }
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
      />
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Adres önerileri" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg" data-testid="list-address-suggestions">
          {items.map((item, index) => (
            <li
              key={`${item.label}-${index}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={`cursor-pointer rounded-lg px-3 py-2 text-sm font-normal ${index === active ? 'bg-secondary' : 'hover:bg-muted'}`}
              onMouseDown={(event) => { event.preventDefault(); pick(item); }}
              data-testid={`option-address-${index}`}
            >
              <span className="block font-semibold [overflow-wrap:anywhere]">{[item.street, item.housenumber].filter(Boolean).join(' No: ') || item.label}</span>
              <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{[item.neighborhood, item.district, item.province].filter(Boolean).join(', ') || item.label}</span>
            </li>
          ))}
        </ul>
      )}
      <span className="min-h-4 text-xs font-normal text-muted-foreground" role="status" aria-live="polite" data-testid="text-autocomplete-status">{status}</span>
    </div>
  );
}
