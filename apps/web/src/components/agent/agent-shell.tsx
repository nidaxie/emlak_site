import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import {
  Building2,
  FolderKanban,
  FolderPlus,
  Home,
  LayoutDashboard,
  Menu,
  PanelLeft,
  Plus,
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
import { useMyAgentProfile } from '@/hooks/use-api';
import { useDeveloperProfile } from '@/hooks/use-developer';
import { DATA_MODE } from '@/lib/data-mode';

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  testId: string;
  match: (path: string) => boolean;
};

type ShellConfig = {
  home: string;
  title: string;
  storageKey: string;
  prefix: string;
  items: NavItem[];
  /** Create links that a suspended profile cannot use. */
  blocked: string[];
  crumbs: (path: string) => Array<{ href: string; label: string }>;
};

const items: NavItem[] = [
  { href: '/panel', label: 'Genel Bakış', icon: LayoutDashboard, testId: 'link-agent-nav-/panel', match: (path) => path === '/panel' },
  {
    href: '/panel/ilanlar',
    label: 'İlanlarım',
    icon: Home,
    testId: 'link-agent-nav-/panel/ilanlar',
    match: (path) => path === '/panel/ilanlar' || /^\/panel\/ilanlar\/[^/]+\/duzenle$/.test(path),
  },
  { href: '/panel/ilanlar/yeni', label: 'Yeni İlan', icon: Plus, testId: 'link-agent-nav-/panel/ilanlar/yeni', match: (path) => path === '/panel/ilanlar/yeni' },
  { href: '/panel/emlakci-profili', label: 'Emlakçı Profilim', icon: Building2, testId: 'link-agent-nav-/panel/emlakci-profili', match: (path) => path.startsWith('/panel/emlakci-profili') },
];

const DEV = '/proje-paneli';
const devItems: NavItem[] = [
  { href: DEV, label: 'Genel Bakış', icon: LayoutDashboard, testId: `link-dev-nav-${DEV}`, match: (path) => path === DEV },
  { href: `${DEV}/projeler`, label: 'Projelerim', icon: FolderKanban, testId: `link-dev-nav-${DEV}/projeler`, match: (path) => path === `${DEV}/projeler` || /^\/proje-paneli\/projeler\/[^/]+\/duzenle$/.test(path) },
  { href: `${DEV}/projeler/yeni`, label: 'Yeni Proje', icon: FolderPlus, testId: `link-dev-nav-${DEV}/projeler/yeni`, match: (path) => path === `${DEV}/projeler/yeni` },
  { href: `${DEV}/ilanlar`, label: 'İlanlarım', icon: Home, testId: `link-dev-nav-${DEV}/ilanlar`, match: (path) => path === `${DEV}/ilanlar` || /^\/proje-paneli\/ilanlar\/[^/]+\/duzenle$/.test(path) },
  { href: `${DEV}/ilanlar/yeni`, label: 'Yeni İlan', icon: Plus, testId: `link-dev-nav-${DEV}/ilanlar/yeni`, match: (path) => path === `${DEV}/ilanlar/yeni` },
  { href: `${DEV}/profil`, label: 'Profilim', icon: Building2, testId: `link-dev-nav-${DEV}/profil`, match: (path) => path.startsWith(`${DEV}/profil`) },
];

function devCrumbs(path: string) {
  const trail = [{ href: DEV, label: 'Proje Paneli' }];
  if (path.startsWith(`${DEV}/projeler`)) {
    trail.push({ href: `${DEV}/projeler`, label: 'Projelerim' });
    if (path === `${DEV}/projeler/yeni`) trail.push({ href: path, label: 'Yeni Proje' });
    else if (/\/duzenle$/.test(path)) trail.push({ href: path, label: 'Proje Düzenle' });
  } else if (path.startsWith(`${DEV}/ilanlar`)) {
    trail.push({ href: `${DEV}/ilanlar`, label: 'İlanlarım' });
    if (path === `${DEV}/ilanlar/yeni`) trail.push({ href: path, label: 'Yeni İlan' });
    else if (/\/duzenle$/.test(path)) trail.push({ href: path, label: 'İlan Düzenle' });
  } else if (path.startsWith(`${DEV}/profil`)) {
    trail.push({ href: `${DEV}/profil`, label: 'Profilim' });
  }
  return trail;
}

function crumbs(path: string) {
  const trail = [{ href: '/panel', label: 'Emlakçı Paneli' }];
  if (path === '/panel') return trail;
  if (path.startsWith('/panel/ilanlar')) {
    trail.push({ href: '/panel/ilanlar', label: 'İlanlarım' });
    if (path === '/panel/ilanlar/yeni') trail.push({ href: path, label: 'Yeni İlan' });
    else if (/\/duzenle$/.test(path)) trail.push({ href: path, label: 'İlan Düzenle' });
    return trail;
  }
  if (path.startsWith('/panel/emlakci-profili')) {
    trail.push({ href: '/panel/emlakci-profili', label: 'Emlakçı Profilim' });
  }
  return trail;
}

function initials(firstName: string | null, lastName: string | null, email: string) {
  const letters = [firstName, lastName]
    .map((part) => part?.trim().charAt(0) ?? '')
    .filter(Boolean)
    .join('');
  return (letters || email.trim().charAt(0) || 'E').toLocaleUpperCase('tr-TR');
}

function displayName(firstName: string | null, lastName: string | null, email: string) {
  const name = [firstName, lastName].filter((part) => part && part.trim()).join(' ');
  return name || email;
}

const shells: Record<'agent' | 'developer', ShellConfig> = {
  agent: { home: '/panel', title: 'Emlakçı Paneli', storageKey: 'yuva-agent-sidebar', prefix: 'agent', items, blocked: ['/panel/ilanlar/yeni'], crumbs },
  developer: { home: DEV, title: 'Proje Paneli', storageKey: 'yuva-developer-sidebar', prefix: 'dev', items: devItems, blocked: [`${DEV}/projeler/yeni`, `${DEV}/ilanlar/yeni`], crumbs: devCrumbs },
};

function NavLinks({
  shell,
  path,
  compact,
  suspended,
  onNavigate,
}: {
  shell: ShellConfig;
  path: string;
  compact: boolean;
  suspended: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav className="grid gap-1" aria-label={shell.title}>
      {shell.items.map((item) => {
        const Icon = item.icon;
        const active = item.match(path);
        const className = `flex h-11 items-center gap-3 rounded-xl border-l-[3px] px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          active ? 'border-primary bg-[#E7F0EA] text-primary' : 'border-transparent text-[#1F2933] hover:bg-[#f4f3ed]'
        } ${compact ? 'justify-center px-0' : ''}`;
        const inner = (
          <>
            <Icon size={18} aria-hidden />
            {compact ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
          </>
        );
        const control = shell.blocked.includes(item.href) && suspended ? (
          <button
            key={item.href}
            type="button"
            disabled
            aria-disabled="true"
            title={compact ? item.label : undefined}
            className={`${className} cursor-not-allowed opacity-50`}
            data-testid={item.testId}
          >
            {inner}
          </button>
        ) : (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={className}
            data-testid={item.testId}
            title={compact ? item.label : undefined}
            onClick={onNavigate}
          >
            {inner}
          </Link>
        );

        if (!compact) return control;

        return (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>
              <span className="block">{control}</span>
            </TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}

export function AgentShell({
  children,
  variant = 'agent',
}: {
  children: ReactNode;
  variant?: 'agent' | 'developer';
}) {
  const shell = shells[variant];
  const { storageKey } = shell;
  const [path, navigate] = useLocation();
  const { user, logout } = useAuth();
  const agentProfile = useMyAgentProfile(DATA_MODE !== 'mock' && variant === 'agent');
  const developerProfile = useDeveloperProfile(DATA_MODE !== 'mock' && variant === 'developer');
  const suspended = (variant === 'agent' ? agentProfile.data?.isActive : developerProfile.data?.isActive) === false;
  const firm = variant === 'agent' ? agentProfile.data?.companyName : developerProfile.data?.displayName;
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
  const name = user ? displayName(user.firstName, user.lastName, user.email) : shell.title;
  const mark = user ? initials(user.firstName, user.lastName, user.email) : 'E';
  const trail = shell.crumbs(path);

  useEffect(() => {
    setDrawer(false);
  }, [path]);

  useEffect(() => {
    if (!drawer) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus();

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
          data-testid={`button-${shell.prefix}-menu`}
          onClick={() => setDrawer(true)}
        >
          <Menu size={18} aria-hidden />
        </button>
        <button
          type="button"
          className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:grid"
          aria-label={compact ? 'Menüyü genişlet' : 'Menüyü daralt'}
          aria-pressed={compact}
          data-testid={`button-${shell.prefix}-sidebar-collapse`}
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
            data-testid={`button-${shell.prefix}-account`}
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
              {firm && (
                <span className="truncate text-xs font-normal text-[#4B5563]">{firm}</span>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/')}>
              Siteye dön
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void signOut()} data-testid={`button-${shell.prefix}-logout`}>
              Çıkış Yap
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="flex min-h-[calc(100vh-3.5rem)]">
        <aside className={`sticky top-14 hidden h-[calc(100vh-3.5rem)] shrink-0 border-r border-[#e4e1d4] bg-white lg:block ${compact ? 'w-[72px]' : 'w-64'}`}>
          <div className="flex h-full flex-col gap-4 p-3">
            <Link href={shell.home} className={`flex items-center gap-2 rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${compact ? 'justify-center' : ''}`}>
              <img src={`${import.meta.env.BASE_URL}yuva-logo.svg`} alt="" className={compact ? 'h-8 w-8 object-cover object-left' : 'h-8 w-auto'} />
              {compact ? <span className="sr-only">{shell.title}</span> : <span className="text-sm font-bold">{shell.title}</span>}
            </Link>
            <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks shell={shell} path={path} compact={compact} suspended={suspended} /></div>
            <PanelSiteReturn compact={compact} />
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-x-hidden px-3 py-5 sm:px-5 lg:px-8">
          <div className="mx-auto w-full max-w-[1680px] min-w-0">{children}</div>
        </main>
      </div>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[#1F2933]/40" aria-label="Menüyü kapat" data-testid={`button-${shell.prefix}-overlay`} onClick={() => { setDrawer(false); menuButton.current?.focus(); }} />
          <aside
            ref={drawerRef}
            id="agent-panel-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`${shell.title} menüsü`}
            className="absolute inset-y-0 left-0 flex w-[min(18rem,calc(100vw-3rem))] flex-col gap-4 bg-white p-3 shadow-lg"
          >
            <Link href={shell.home} className="flex items-center gap-2 px-1" onClick={() => setDrawer(false)}>
              <img src={`${import.meta.env.BASE_URL}yuva-logo.svg`} alt="" className="h-8 w-auto" />
              <span className="text-sm font-bold">{shell.title}</span>
            </Link>
            <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks shell={shell} path={path} compact={false} suspended={suspended} onNavigate={() => setDrawer(false)} /></div>
            <PanelSiteReturn compact={false} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
    </div>
  );
}
