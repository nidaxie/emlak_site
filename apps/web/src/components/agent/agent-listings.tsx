import { useEffect, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useMutation } from '@tanstack/react-query';
import { MoreHorizontal, Plus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState, ErrorState, Pagination, labels, money } from '@/components/market-ui';
import { useAuth } from '@/hooks/auth-context';
import { useToast } from '@/hooks/use-toast';
import {
  useAgentPortfolio,
  useApiCities,
  useInvalidateMarketplace,
  useMineProperties,
  useMyAgentProfile,
} from '@/hooks/use-api';
import { propertiesApi } from '@/services/api';
import type {
  MyPropertyListQuery,
  PropertyStatus,
  PropertyType,
} from '@/types/api';
import {
  ListingCover,
  actionEffect,
  actionLabel,
  agentPropertyTypes,
  listingFacts,
  publicationLabel,
  publicationOf,
  publicationTone,
  showError,
  storedStatusLabel,
  transitions,
} from '@/components/agent/agent-property-ui';
import {
  readAgentListSearch,
  saveAgentListSearch,
} from '@/components/agent/agent-list-memory';

const views = [
  ['all', 'Tümü', 'total'],
  ['live', 'Yayında', 'publiclyVisible'],
  ['inactive', 'Pasif', 'inactive'],
  ['sold', 'Satıldı', 'sold'],
  ['rented', 'Kiralandı', 'rented'],
  ['blocked', 'Yayın Engeli', 'blocked'],
  ['draft', 'Taslak', 'draft'],
] as const;

type ViewKey = (typeof views)[number][0];

function viewOf(value: string | null): ViewKey {
  return views.some(([key]) => key === value) ? (value as ViewKey) : 'all';
}

export function agentListQuery(search: string): MyPropertyListQuery {
  const params = new URLSearchParams(search);
  const page = Number(params.get('page') || '1');
  const query: MyPropertyListQuery = {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    limit: 20,
  };
  const view = viewOf(params.get('view'));
  if (view === 'live') query.publiclyVisible = 'true';
  if (view === 'inactive') query.status = 'INACTIVE';
  if (view === 'sold') query.status = 'SOLD';
  if (view === 'rented') query.status = 'RENTED';
  if (view === 'blocked') query.moderationStatus = 'BLOCKED';
  if (view === 'draft') query.status = 'DRAFT';
  const text = params.get('q')?.trim();
  if (text) query.search = text;
  const listingType = params.get('listingType');
  if (listingType === 'SALE' || listingType === 'RENT') query.listingType = listingType;
  const propertyType = params.get('propertyType');
  if (agentPropertyTypes.includes(propertyType as PropertyType)) {
    query.propertyType = propertyType as PropertyType;
  }
  const city = params.get('city')?.trim();
  if (city) query.city = city;
  const sort = params.get('sort');
  if (
    sort === 'oldest' ||
    sort === 'price_asc' ||
    sort === 'price_desc' ||
    sort === 'newest'
  ) {
    query.sort = sort;
  }
  return query;
}

type PendingAction =
  | { kind: 'status'; id: string; title: string; status: PropertyStatus; blocked: boolean }
  | { kind: 'delete'; id: string; title: string };

export function AgentListings() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const [ready, setReady] = useState(search.length > 0);
  const [draft, setDraft] = useState(() => new URLSearchParams(search).get('q') ?? '');
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const profile = useMyAgentProfile();
  const counts = useAgentPortfolio({}, ready);
  const cities = useApiCities();
  const query = agentListQuery(search);
  const list = useMineProperties(query, ready);
  const invalidate = useInvalidateMarketplace();
  const suspended = profile.data?.isActive === false;
  const accountActive = user?.isActive === true;
  const profileActive = profile.data?.isActive === true;
  const visibilityKnown = profile.isSuccess && Boolean(user);
  const params = new URLSearchParams(search);
  const view = viewOf(params.get('view'));
  const urlQuery = params.get('q') ?? '';

  useEffect(() => {
    if (search) {
      saveAgentListSearch(search);
      setReady(true);
      return;
    }
    const saved = readAgentListSearch();
    if (saved) {
      navigate(`/panel/ilanlar?${saved}`, { replace: true });
      return;
    }
    setReady(true);
  }, [navigate, search]);

  useEffect(() => {
    setDraft(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (!ready || draft.trim() === urlQuery.trim()) return;
      write({ q: draft.trim() || null });
    }, 300);
    return () => window.clearTimeout(handle);
  }, [draft, ready, urlQuery]);

  function write(patch: Record<string, string | null>, resetPage = true) {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    if (resetPage) next.delete('page');
    const text = next.toString();
    saveAgentListSearch(text);
    navigate(text ? `/panel/ilanlar?${text}` : '/panel/ilanlar', { replace: true });
  }

  useEffect(() => {
    if (!list.data || list.data.page <= 1) return;
    const pages = Math.max(1, Math.ceil(list.data.total / list.data.limit));
    if (list.data.page <= pages) return;
    const next = new URLSearchParams(search);
    if (pages > 1) next.set('page', String(pages));
    else next.delete('page');
    const text = next.toString();
    navigate(text ? `/panel/ilanlar?${text}` : '/panel/ilanlar', { replace: true });
  }, [list.data, navigate, search]);

  const changeStatus = useMutation({
    mutationFn: (action: Extract<PendingAction, { kind: 'status' }>) =>
      propertiesApi.updatePropertyStatus(action.id, { status: action.status }),
    onSuccess: (_result, action) => {
      invalidate(action.id);
      setPending(null);
      setErrorMsg('');
      setNotice('İlan durumu güncellendi.');
      toast({ title: 'İlan durumu güncellendi.' });
    },
    onError: (error) => {
      setNotice('');
      setErrorMsg(showError(error));
    },
  });

  const remove = useMutation({
    mutationFn: (action: Extract<PendingAction, { kind: 'delete' }>) =>
      propertiesApi.deleteProperty(action.id),
    onSuccess: (_result, action) => {
      invalidate(action.id);
      setPending(null);
      setErrorMsg('');
      setNotice('İlan silindi.');
      toast({ title: 'İlan silindi.' });
    },
    onError: (error) => {
      setNotice('');
      setErrorMsg(showError(error));
    },
  });

  const busy = changeStatus.isPending || remove.isPending;
  const filtered =
    view !== 'all' ||
    Boolean(urlQuery.trim()) ||
    Boolean(params.get('listingType')) ||
    Boolean(params.get('propertyType')) ||
    Boolean(params.get('city')) ||
    Boolean(params.get('sort'));

  function confirm() {
    if (!pending || busy) return;
    if (pending.kind === 'delete') remove.mutate(pending);
    else changeStatus.mutate(pending);
  }

  return (
    <div className="min-w-0">
      {suspended && (
        <div role="status" data-testid="text-agent-suspended" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          Emlakçı hesabınız askıya alınmıştır. Profesyonel işlemler geçici olarak kullanılamaz.
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-extrabold text-[#1F2933]">İlanlarım</h2>
          <p className="mt-1 text-sm text-[#4B5563]">Portföyünüzdeki ilanları arayın, sıralayın ve yönetin.</p>
        </div>
        {suspended ? (
          <button type="button" disabled className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-50" data-testid="link-create-property">
            <Plus size={16} /> Yeni İlan
          </button>
        ) : (
          <Link href="/panel/ilanlar/yeni" className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white" data-testid="link-create-property">
            <Plus size={16} /> Yeni İlan
          </Link>
        )}
      </div>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Duruma göre filtrele">
        {views.map(([key, label, field]) => {
          const count = counts.data?.[field];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              data-testid={`button-filter-${key}`}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${view === key ? 'border-primary bg-primary text-white' : 'border-border bg-white'}`}
              onClick={() => write({ view: key === 'all' ? 'all' : key })}
            >
              {label}{count === undefined ? '' : ` (${count})`}
            </button>
          );
        })}
      </div>
      <div className="mt-3 grid min-w-0 gap-2 md:grid-cols-2 xl:grid-cols-5">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="İlan başlığı"
          aria-label="İlan başlığına göre ara"
          className="h-10 rounded-lg border border-border bg-white px-3 text-sm md:col-span-2 xl:col-span-1"
        />
        <select aria-label="Satılık veya kiralık" className="h-10 rounded-lg border border-border bg-white px-2 text-sm" value={params.get('listingType') ?? ''} onChange={(event) => write({ listingType: event.target.value || null })}>
          <option value="">Satılık / Kiralık</option>
          <option value="SALE">Satılık</option>
          <option value="RENT">Kiralık</option>
        </select>
        <select aria-label="Emlak tipi" className="h-10 rounded-lg border border-border bg-white px-2 text-sm" value={params.get('propertyType') ?? ''} onChange={(event) => write({ propertyType: event.target.value || null })}>
          <option value="">Emlak tipi</option>
          {agentPropertyTypes.map((type) => <option key={type} value={type}>{labels[type]}</option>)}
        </select>
        <select aria-label="Şehir" className="h-10 rounded-lg border border-border bg-white px-2 text-sm" value={params.get('city') ?? ''} onChange={(event) => write({ city: event.target.value || null })}>
          <option value="">Şehir</option>
          {(cities.data ?? []).map((city) => <option key={city.id} value={city.name}>{city.name}</option>)}
        </select>
        <select aria-label="Sıralama" className="h-10 rounded-lg border border-border bg-white px-2 text-sm" value={params.get('sort') ?? 'newest'} onChange={(event) => write({ sort: event.target.value === 'newest' ? null : event.target.value })}>
          <option value="newest">En yeni</option>
          <option value="oldest">En eski</option>
          <option value="price_asc">Fiyat artan</option>
          <option value="price_desc">Fiyat azalan</option>
        </select>
      </div>
      {filtered && (
        <button type="button" className="mt-2 text-sm font-semibold text-primary" onClick={() => { setDraft(''); navigate('/panel/ilanlar', { replace: true }); saveAgentListSearch(''); }}>
          Filtreleri temizle
        </button>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-primary">{notice}</p>}
      {errorMsg && <p role="alert" className="mt-3 text-sm text-destructive">{errorMsg}</p>}
      <div className="mt-4 min-w-0 overflow-x-auto rounded-xl border border-border bg-white">
        {list.isLoading && !list.data ? (
          <div className="p-4"><div className="skeleton h-24" /></div>
        ) : list.isError ? (
          <div className="p-4"><ErrorState retry={() => { void list.refetch(); }} message="İlanlar yüklenirken bir sorun oluştu." /></div>
        ) : list.data?.items.length ? (
          <table className="w-full min-w-[920px] border-collapse text-sm">
            <thead className="bg-[#F7F8F8] text-left text-xs font-semibold text-[#4B5563]">
              <tr>
                <th className="px-3 py-2 font-semibold">İlan</th>
                <th className="px-3 py-2 font-semibold">Konum</th>
                <th className="px-3 py-2 font-semibold">Emlak Bilgileri</th>
                <th className="px-3 py-2 font-semibold">Fiyat</th>
                <th className="px-3 py-2 font-semibold">Durum</th>
                <th className="px-3 py-2 font-semibold">Tarih</th>
                <th className="px-3 py-2 font-semibold">İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((property) => {
                const publication = visibilityKnown
                  ? publicationOf(property, profileActive, accountActive)
                  : property.moderationStatus === 'BLOCKED'
                    ? 'blocked'
                    : 'hidden';
                const tone = publicationTone[publication];
                const stored = storedStatusLabel[property.status];
                const live = publication === 'live';
                const reason = property.moderationReason?.trim();
                return (
                  <tr key={property.id} className="border-t border-border" data-testid={`row-my-property-${property.id}`}>
                    <td className="px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ListingCover url={property.coverImageUrl} title={property.title || 'Başlık yok'} className="h-10 w-14 shrink-0 rounded-md" />
                        <span className="line-clamp-2 max-w-52 font-semibold">{property.title?.trim() || 'Başlık yok'}</span>
                      </div>
                    </td>
                    <td className="max-w-40 px-3 py-2 text-xs text-[#4B5563]">{[property.city, property.district, property.neighborhood].filter(Boolean).join(', ') || 'Konum yok'}</td>
                    <td className="max-w-52 px-3 py-2 text-xs text-[#4B5563]">{listingFacts(property)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">{money(property.price)}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: tone.background, color: tone.color }} data-testid={`badge-status-${property.id}`}>
                        {publicationLabel[publication]}
                      </span>
                      {(publication === 'blocked' || publication === 'hidden') && <span className="mt-1 block text-[11px] text-muted-foreground">{stored}</span>}
                      {publication === 'blocked' && reason && <span className="mt-1 block max-w-44 text-[11px] text-red-800">{reason}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-[#4B5563]">{new Date(property.updatedAt).toLocaleDateString('tr-TR')}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <Link href={`/panel/ilanlar/${property.id}/duzenle`} className="inline-flex h-8 items-center rounded-lg border border-border px-2 text-xs font-semibold" data-testid={`link-edit-property-${property.id}`}>
                          {suspended ? 'Görüntüle' : property.status === 'DRAFT' ? 'Düzenlemeye Devam Et' : 'Düzenle'}
                        </Link>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border" aria-label={`${property.title?.trim() || 'Başlık yok'} işlemleri`} data-testid={`button-actions-${property.id}`}>
                              <MoreHorizontal size={16} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {live && (
                              <DropdownMenuItem onSelect={() => navigate(`/ilan/${property.id}`)}>
                                İlanı görüntüle
                              </DropdownMenuItem>
                            )}
                            {!suspended && transitions[property.status].map((status) => (
                              <DropdownMenuItem
                                key={status}
                                onSelect={() => setPending({
                                  kind: 'status',
                                  id: property.id,
                                  title: property.title,
                                  status,
                                  blocked: property.moderationStatus === 'BLOCKED',
                                })}
                              >
                                {actionLabel(status)}
                              </DropdownMenuItem>
                            ))}
                            {!suspended && (
                              <DropdownMenuItem onSelect={() => setPending({ kind: 'delete', id: property.id, title: property.title })}>
                                İlanı sil
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : filtered ? (
          <div className="px-5 py-8 text-center">
            <h3 className="font-display text-xl font-bold">Bu filtreye uygun ilan bulunamadı.</h3>
          </div>
        ) : (
          <div className="p-4">
            <EmptyState title="Henüz ilanınız bulunmuyor." text={suspended ? 'Emlakçı hesabınız askıya alınmıştır. Profesyonel işlemler geçici olarak kullanılamaz.' : 'İlk ilanınızı oluşturarak portföyünüzü oluşturmaya başlayın.'} {...(suspended ? {} : { href: '/panel/ilanlar/yeni', action: 'Yeni İlan' })} />
          </div>
        )}
      </div>
      {list.data && !list.isError && (
        <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onChange={(page) => write({ page: page > 1 ? String(page) : null }, false)} />
      )}
      <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open && !busy) setPending(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pending?.kind === 'delete' ? 'İlanı sil' : 'İlan durumunu değiştir'}</DialogTitle>
            <DialogDescription>
              {pending ? `${pending.title}. ${pending.kind === 'delete' ? 'İlan silinir ve portföyünüzden kalkar.' : actionEffect(pending.status, pending.blocked)}` : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button type="button" className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold" disabled={busy} onClick={() => setPending(null)}>Vazgeç</button>
            <button type="button" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-bold text-white disabled:opacity-50" disabled={busy || !pending} data-testid="button-confirm-property-action" onClick={confirm}>
              {busy ? 'İşleniyor' : 'Onayla'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
