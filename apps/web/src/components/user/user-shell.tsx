import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { LayoutDashboard, List, LogOut, Menu, PanelLeft, Plus, UserRound } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PanelSiteReturn } from '@/components/panel-site-return';
import { useAuth } from '@/hooks/auth-context';

const storageKey = 'yuva-user-sidebar';

const items = [
  { href: '/hesabim', label: 'Genel Bakış', icon: LayoutDashboard, exact: true },
  { href: '/hesabim/ilanlar', label: 'İlanlarım', icon: List, exact: false },
  { href: '/ilan-ver', label: 'Yeni İlan', icon: Plus, exact: false },
  { href: '/hesabim/bilgiler', label: 'Hesap Bilgilerim', icon: UserRound, exact: true },
] as const;

function active(path: string, href: string, exact: boolean) {
  if (href === '/ilan-ver') return path === '/ilan-ver';
  if (exact) return path === href;
  return path === href || path.startsWith(`${href}/`);
}

function crumbs(path: string) {
  const trail = [{ href: '/hesabim', label: 'Genel Bakış' }];
  if (path.startsWith('/hesabim/ilanlar/') && path.endsWith('/duzenle')) {
    trail.push({ href: '/hesabim/ilanlar', label: 'İlanlarım' }, { href: path, label: 'İlanı düzenle' });
  } else if (path.startsWith('/hesabim/ilanlar')) {
    trail.push({ href: '/hesabim/ilanlar', label: 'İlanlarım' });
  } else if (path === '/ilan-ver') {
    trail.push({ href: '/ilan-ver', label: 'Yeni İlan' });
  } else if (path.startsWith('/hesabim/bilgiler')) {
    trail.push({ href: '/hesabim/bilgiler', label: 'Hesap Bilgilerim' });
  }
  return trail;
}

function NavLinks({
  path,
  compact,
  onNavigate,
}: {
  path: string;
  compact: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Kullanıcı paneli" className="grid gap-1">
      {items.map((item) => {
        const on = active(path, item.href, item.exact);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            title={compact ? item.label : undefined}
            aria-current={on ? 'page' : undefined}
            onClick={onNavigate}
            className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? 'bg-[#E7F0EA] text-primary' : 'text-[#1F2933] hover:bg-[#f4f3ed]'} ${compact ? 'justify-center px-0' : ''}`}
          >
            <Icon size={18} aria-hidden />
            {compact ? <span className="sr-only">{item.label}</span> : item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function UserShell({ children }: { children: ReactNode }) {
  const [path, navigate] = useLocation();
  const { user, logout } = useAuth();
  const [compact, setCompact] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email || 'Hesabım';
  const mark = (user?.firstName?.[0] || user?.email?.[0] || 'Y').toLocaleUpperCase('tr');
  const trail = crumbs(path);

  useEffect(() => {
    try {
      setCompact(localStorage.getItem(storageKey) === '1');
    } catch {
      setCompact(false);
    }
  }, []);

  useEffect(() => {
    if (!drawer) return;
    const node = drawerRef.current;
    const previous = document.activeElement as HTMLElement | null;
    node?.querySelector<HTMLElement>('a')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawer(false);
        menuButton.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const focusable = [...node.querySelectorAll<HTMLElement>('a, button')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [drawer]);

  const toggleSidebar = () => {
    setCompact((value) => {
      const next = !value;
      try {
        localStorage.setItem(storageKey, next ? '1' : '0');
      } catch {
        // Preference stays in memory when storage is unavailable.
      }
      return next;
    });
  };

  const signOut = async () => {
    await logout();
    navigate('/giris');
  };

  return (
    <div className="min-h-screen bg-[#f4f3ed] text-[#1F2933]">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-[#e4e1d4] bg-[#f4f3ed]/95 px-3 backdrop-blur sm:px-4">
        <button
          ref={menuButton}
          type="button"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
          aria-label="Menüyü aç"
          aria-expanded={drawer}
          data-testid="button-user-menu"
          onClick={() => setDrawer(true)}
        >
          <Menu size={18} aria-hidden />
        </button>
        <button
          type="button"
          className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:grid"
          aria-label={compact ? 'Menüyü genişlet' : 'Menüyü daralt'}
          aria-pressed={compact}
          data-testid="button-user-sidebar-collapse"
          onClick={toggleSidebar}
        >
          <PanelLeft size={18} aria-hidden />
        </button>
        <nav aria-label="Konum" className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1 text-sm">
            {trail.map((crumb, index) => {
              const last = index === trail.length - 1;
              return (
                <li key={`${crumb.href}-${crumb.label}`} className="flex min-w-0 items-center gap-1">
                  {index > 0 && <span className="text-[#9CA3AF]" aria-hidden>/</span>}
                  {last ? (
                    <span className="truncate font-bold" aria-current="page">{crumb.label}</span>
                  ) : (
                    <Link href={crumb.href} className="truncate font-semibold text-[#4B5563] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                      {crumb.label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex h-10 max-w-[220px] items-center gap-2 rounded-xl px-2 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            data-testid="button-user-account"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-white" aria-hidden>
              {mark}
            </span>
            <span className="hidden min-w-0 truncate text-sm font-semibold sm:block">{name}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="grid gap-0.5">
              <span className="truncate">{name}</span>
              <span className="truncate text-xs font-normal text-[#4B5563]">{user?.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/')}>Siteye dön</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void signOut()} data-testid="button-user-logout">
              <LogOut size={16} aria-hidden />
              Çıkış Yap
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="flex min-h-[calc(100vh-3.5rem)]">
        <aside className={`sticky top-14 hidden h-[calc(100vh-3.5rem)] shrink-0 border-r border-[#e4e1d4] bg-white lg:block ${compact ? 'w-[72px]' : 'w-64'}`}>
          <div className="flex h-full flex-col gap-4 p-3">
            <Link href="/hesabim" className={`flex items-center gap-2 rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${compact ? 'justify-center' : ''}`}>
              <img src={`${import.meta.env.BASE_URL}yuva-logo.svg`} alt="" className={compact ? 'h-8 w-8 object-cover object-left' : 'h-8 w-auto'} />
              {compact ? <span className="sr-only">Hesabım</span> : <span className="text-sm font-bold">Hesabım</span>}
            </Link>
            <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks path={path} compact={compact} /></div>
            <PanelSiteReturn compact={compact} />
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-x-hidden px-3 py-5 sm:px-5 lg:px-8">
          <div className="mx-auto w-full max-w-[1680px] min-w-0">{children}</div>
        </main>
      </div>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[#1F2933]/40" aria-label="Menüyü kapat" data-testid="button-user-overlay" onClick={() => { setDrawer(false); menuButton.current?.focus(); }} />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Kullanıcı paneli menüsü"
            className="absolute inset-y-0 left-0 flex w-[min(18rem,calc(100vw-3rem))] flex-col gap-4 bg-white p-3 shadow-lg"
          >
            <Link href="/hesabim" className="flex items-center gap-2 px-1" onClick={() => setDrawer(false)}>
              <img src={`${import.meta.env.BASE_URL}yuva-logo.svg`} alt="" className="h-8 w-auto" />
              <span className="text-sm font-bold">Hesabım</span>
            </Link>
            <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks path={path} compact={false} onNavigate={() => setDrawer(false)} /></div>
            <PanelSiteReturn compact={false} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
    </div>
  );
}
