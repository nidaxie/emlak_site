import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ChevronDown } from 'lucide-react';
import { DEVELOPERS_PATH, PROJECTS_PATH } from '@/components/public/public-ui';

type NavItem = { href: string; label: string; testid: string; match: (path: string) => boolean };
type NavGroup = { id: string; label: string; menuLabel: string; testid: string; items: readonly NavItem[] };

const professionals: NavGroup = {
  id: 'professionals',
  label: 'Profesyonel Kullanıcılar',
  menuLabel: 'Profesyonel kullanıcılar',
  testid: 'professionals',
  items: [
    { href: '/emlakcilar', label: 'Emlakçılar', testid: 'link-emlakcilar', match: (path) => path === '/emlakcilar' || path.startsWith('/emlakci/') },
    { href: DEVELOPERS_PATH, label: 'Müteahhitler / İnşaat Firmaları', testid: 'link-muteahhitler', match: (path) => path === DEVELOPERS_PATH || path.startsWith('/profesyonel/') },
  ],
};

const listings: NavGroup = {
  id: 'listings',
  label: 'İlanlar',
  menuLabel: 'İlanlar',
  testid: 'listings',
  items: [
    { href: '/ilanlar', label: 'Emlak İlanları', testid: 'link-emlak-ilanlari', match: (path) => path === '/ilanlar' || path.startsWith('/ilan/') },
    { href: PROJECTS_PATH, label: 'Konut Projeleri', testid: 'link-konut-projeleri', match: (path) => path === PROJECTS_PATH || path.startsWith('/konut-projesi/') },
  ],
};

const groupActive = (group: NavGroup, path: string) => group.items.some((item) => item.match(path));

export function professionalsActive(path: string) {
  return groupActive(professionals, path);
}

// Only one header dropdown (desktop) or mobile group is open at a time.
const openEvent = 'yuva-nav-group-open';
function announceOpen(id: string) {
  window.dispatchEvent(new CustomEvent(openEvent, { detail: id }));
}
function useCloseWhenOtherOpens(id: string, close: () => void) {
  useEffect(() => {
    const onOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) close();
    };
    window.addEventListener(openEvent, onOpen);
    return () => window.removeEventListener(openEvent, onOpen);
  }, [id, close]);
}

/** Desktop dropdown: hover or click opens; Escape, outside click and route change close. */
function NavDropdown({ group }: { group: NavGroup }) {
  const [path] = useLocation();
  const [open, setOpenState] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const openedBy = useRef<'hover' | 'click' | null>(null);
  const active = groupActive(group, path);
  const setOpen = (next: boolean) => {
    if (next) announceOpen(`desktop:${group.id}`);
    setOpenState(next);
  };
  const close = useRef(() => setOpenState(false)).current;
  useCloseWhenOtherOpens(`desktop:${group.id}`, close);

  useEffect(() => setOpenState(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpenState(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenState(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const focusItem = (index: number) => {
    const links = root.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]');
    if (!links?.length) return;
    links[(index + links.length) % links.length]?.focus();
  };

  return (
    <div
      ref={root}
      className="relative"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'mouse' || open) return;
        openedBy.current = 'hover';
        setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && openedBy.current === 'hover') setOpenState(false);
      }}
      onBlur={(event) => {
        if (!root.current?.contains(event.relatedTarget as Node)) setOpenState(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        data-testid={`button-${group.testid}-menu`}
        className={`inline-flex items-center gap-1 whitespace-nowrap ${active ? 'nav-link is-active' : 'nav-link'}`}
        onClick={() => {
          if (open && openedBy.current === 'hover') {
            openedBy.current = 'click';
            return;
          }
          openedBy.current = 'click';
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
            window.setTimeout(() => focusItem(0), 0);
          }
        }}
      >
        {group.label}
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute left-1/2 top-full z-50 -translate-x-1/2 pt-3">
          <div id={menuId} role="menu" aria-label={group.menuLabel} className="w-64 rounded-xl border border-border bg-card p-2 shadow-xl" data-testid={`menu-${group.testid}`}>
            {group.items.map((item, index) => (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                data-testid={item.testid}
                aria-current={item.match(path) ? 'page' : undefined}
                onClick={() => setOpenState(false)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(index + 1); }
                  if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(index - 1); }
                }}
                className={`block rounded-lg px-3 py-2.5 text-sm font-semibold hover:bg-muted focus-visible:bg-muted focus-visible:outline-none ${item.match(path) ? 'text-primary' : 'text-foreground'}`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Mobile menu group: tap toggles the group's links. */
function NavMobileGroup({ group, onNavigate }: { group: NavGroup; onNavigate: () => void }) {
  const [path] = useLocation();
  const active = groupActive(group, path);
  const [open, setOpen] = useState(active);
  const groupId = useId();
  const close = useRef(() => setOpen(false)).current;
  useCloseWhenOtherOpens(`mobile:${group.id}`, close);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={groupId}
        data-testid={`button-${group.testid}-menu-mobile`}
        onClick={() => {
          if (!open) announceOpen(`mobile:${group.id}`);
          setOpen(!open);
        }}
        className={`flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-sm font-semibold ${active ? 'bg-muted text-primary' : 'hover:bg-muted'}`}
      >
        {group.label}
        <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={groupId} className="ml-3 grid gap-1 border-l border-border pl-2">
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              data-testid={`${item.testid}-mobile`}
              aria-current={item.match(path) ? 'page' : undefined}
              className={`rounded-lg px-3 py-2.5 text-sm font-semibold hover:bg-muted ${item.match(path) ? 'text-primary' : ''}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export const ProfessionalsMenu = () => <NavDropdown group={professionals} />;
export const ListingsMenu = () => <NavDropdown group={listings} />;
export const ProfessionalsMobileGroup = ({ onNavigate }: { onNavigate: () => void }) => <NavMobileGroup group={professionals} onNavigate={onNavigate} />;
export const ListingsMobileGroup = ({ onNavigate }: { onNavigate: () => void }) => <NavMobileGroup group={listings} onNavigate={onNavigate} />;
