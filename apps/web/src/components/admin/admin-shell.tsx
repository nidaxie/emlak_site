import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import {
  Building2,
  ClipboardList,
  HardHat,
  Home,
  Landmark,
  LayoutDashboard,
  Menu,
  PanelLeft,
  ScrollText,
  ShieldCheck,
  Activity,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PanelSiteReturn } from '@/components/panel-site-return';
import { useAuth } from '@/hooks/auth-context';

const storageKey = 'yuva-admin-sidebar';

const items: Array<{
  href: string;
  label: string;
  icon: LucideIcon;
  testId: string;
  match: (path: string) => boolean;
}> = [
  { href: '/admin', label: 'Genel Bakış', icon: LayoutDashboard, testId: 'nav-admin-overview', match: (path) => path === '/admin' },
  { href: '/admin/kullanicilar', label: 'Kullanıcılar', icon: Users, testId: 'nav-admin-users', match: (path) => path.startsWith('/admin/kullanicilar') },
  { href: '/admin/basvurular', label: 'Profesyonel İlan Başvuruları', icon: ClipboardList, testId: 'nav-admin-applications', match: (path) => path.startsWith('/admin/basvurular') },
  { href: '/admin/emlakcilar', label: 'Emlakçılar', icon: Building2, testId: 'nav-admin-agents', match: (path) => path.startsWith('/admin/emlakcilar') },
  { href: '/admin/muteahhitler', label: 'Müteahhitler/İnşaat Firmaları', icon: HardHat, testId: 'nav-admin-developers', match: (path) => path.startsWith('/admin/muteahhitler') },
  { href: '/admin/projeler', label: 'Konut Projeleri', icon: Landmark, testId: 'nav-admin-projects', match: (path) => path.startsWith('/admin/projeler') },
  { href: '/admin/deprem-analizi', label: 'Deprem Analizi', icon: Activity, testId: 'nav-admin-earthquake', match: (path) => path.startsWith('/admin/deprem-analizi') },
  { href: '/admin/guvenli-muhit', label: 'Mahalle Endeksi', icon: ShieldCheck, testId: 'nav-admin-safe-neighborhood', match: (path) => path.startsWith('/admin/guvenli-muhit') },
  { href: '/admin/ilanlar', label: 'İlanlar', icon: Home, testId: 'nav-admin-properties', match: (path) => path.startsWith('/admin/ilanlar') },
  { href: '/admin/audit-logs', label: 'İşlem Kayıtları', icon: ScrollText, testId: 'nav-admin-audit', match: (path) => path.startsWith('/admin/audit-logs') },
];

function crumbs(path: string) {
  const current = items.find((item) => item.match(path));
  const trail = [{ href: '/admin', label: 'Yönetim Paneli' }];

  if (!current || current.href === '/admin') return trail;

  trail.push({ href: current.href, label: current.label });
  const detail = path !== current.href && path.startsWith(`${current.href}/`);

  if (detail) {
    const detailLabel = current.href === '/admin/kullanicilar'
      ? 'Kullanıcı Detayı'
      : current.href === '/admin/basvurular'
        ? 'Başvuru Detayı'
        : current.href === '/admin/emlakcilar'
          ? 'Emlakçı Detayı'
          : current.href === '/admin/ilanlar'
            ? 'İlan Detayı'
            : current.href === '/admin/muteahhitler'
              ? 'Profil Detayı'
              : current.href === '/admin/projeler'
                ? 'Proje Detayı'
                : 'Detay';
    trail.push({ href: path, label: detailLabel });
  }

  return trail;
}

function initials(firstName: string | null, lastName: string | null, email: string) {
  const letters = [firstName, lastName]
    .map((part) => part?.trim().charAt(0) ?? '')
    .filter(Boolean)
    .join('');

  return (letters || email.trim().charAt(0) || 'A').toLocaleUpperCase('tr-TR');
}

function displayName(firstName: string | null, lastName: string | null, email: string) {
  const name = [firstName, lastName].filter((part) => part && part.trim()).join(' ');
  return name || email;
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
    <nav className="grid grid-cols-[minmax(0,1fr)] gap-1" aria-label="Yönetim menüsü">
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.match(path);
        const className = `flex h-11 items-center gap-3 rounded-xl border-l-[3px] px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          active ? 'border-primary bg-[#E7F0EA] text-primary' : 'border-transparent text-[#1F2933] hover:bg-[#f4f3ed]'
        } ${compact ? 'justify-center px-0' : ''}`;
        const link = (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={className}
            data-testid={item.testId}
            title={compact ? item.label : undefined}
            onClick={onNavigate}
          >
            <Icon size={18} aria-hidden />
            {compact ? <span className="sr-only">{item.label}</span> : <span className="min-w-0 leading-tight">{item.label}</span>}
          </Link>
        );

        if (!compact) return link;

        return (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>
              <span className="block">{link}</span>
            </TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const [path, navigate] = useLocation();
  const { user, logout } = useAuth();
  const [compact, setCompact] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === 'compact';
    } catch {
      return false;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const name = user ? displayName(user.firstName, user.lastName, user.email) : 'Yönetici';
  const mark = user ? initials(user.firstName, user.lastName, user.email) : 'Y';
  const trail = crumbs(path);

  useEffect(() => {
    setDrawer(false);
  }, [path]);

  useEffect(() => {
    if (!drawer) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.querySelector('a')?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawer(false);
        menuButton.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusable = [...drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawer]);

  const toggleSidebar = () => {
    setCompact((current) => {
      const next = !current;
      try {
        localStorage.setItem(storageKey, next ? 'compact' : 'wide');
      } catch {
        // The choice still applies for this visit.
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
          data-testid="button-admin-sidebar"
          onClick={() => setDrawer(true)}
        >
          <Menu size={18} aria-hidden />
        </button>
        <button
          type="button"
          className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:grid"
          aria-label={compact ? 'Menüyü genişlet' : 'Menüyü daralt'}
          aria-pressed={compact}
          data-testid="button-admin-sidebar-collapse"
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
            data-testid="button-admin-account"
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
            <DropdownMenuItem onSelect={() => navigate('/')}>
              Siteye dön
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void signOut()} data-testid="button-admin-logout">
              Çıkış Yap
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="flex min-h-[calc(100vh-3.5rem)]">
        <aside className={`sticky top-14 hidden h-[calc(100vh-3.5rem)] shrink-0 border-r border-[#e4e1d4] bg-white lg:block ${compact ? 'w-[72px]' : 'w-64'}`}>
          <div className="flex h-full flex-col gap-4 p-3">
            <Link href="/admin" className={`flex items-center gap-2 rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${compact ? 'justify-center' : ''}`}>
              <img src={`${import.meta.env.BASE_URL}yuva-logo.svg`} alt="" className={compact ? 'h-8 w-8 object-cover object-left' : 'h-8 w-auto'} />
              {compact ? <span className="sr-only">Yönetim Paneli</span> : <span className="text-sm font-bold">Yönetim Paneli</span>}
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
          <button type="button" className="absolute inset-0 bg-[#1F2933]/40" aria-label="Menüyü kapat" onClick={() => { setDrawer(false); menuButton.current?.focus(); }} />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Yönetim menüsü"
            className="absolute inset-y-0 left-0 flex w-[min(18rem,calc(100vw-3rem))] flex-col gap-4 bg-white p-3 shadow-lg"
          >
            <Link href="/admin" className="flex items-center gap-2 px-1" onClick={() => setDrawer(false)}>
              <img src={`${import.meta.env.BASE_URL}yuva-logo.svg`} alt="" className="h-8 w-auto" />
              <span className="text-sm font-bold">Yönetim Paneli</span>
            </Link>
            <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks path={path} compact={false} onNavigate={() => setDrawer(false)} /></div>
            <PanelSiteReturn compact={false} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
    </div>
  );
}
