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
import { EmptyState, ErrorState, Pagination } from '@/components/market-ui';
import { useClampPage } from '@/components/public/public-ui';
import { ListingCover, showError } from '@/components/agent/agent-property-ui';
import { constructionStatusLabel, moderationLabel } from '@/components/admin/professional-labels';
import { useToast } from '@/hooks/use-toast';
import { useApiCities, useApiDistricts } from '@/hooks/use-api';
import {
  useDeveloperProfile,
  useInvalidateDeveloper,
  useOwnedProjectSummary,
  useOwnedProjects,
} from '@/hooks/use-developer';
import { developerPanelApi } from '@/services/api';
import type { ConstructionStatus, OwnedProjectListItem, OwnedProjectListQuery } from '@/types/api';
import { dayLabel, projectErrorText, projectPublication } from '@/components/developer/project-ui';
import { projectHref } from '@/components/public/public-ui';

const DEV = '/proje-paneli';
const views = [
  ['all', 'Tümü', 'total'],
  ['live', 'Yayında', 'publiclyVisible'],
  ['draft', 'Taslak', 'draft'],
  ['inactive', 'Pasif', 'inactive'],
  ['blocked', 'Yayın Engeli', 'blocked'],
] as const;
type ViewKey = (typeof views)[number][0];
const constructionKeys: ConstructionStatus[] = ['PLANNED', 'UNDER_CONSTRUCTION', 'COMPLETED'];

type Action = 'publish' | 'deactivate' | 'republish' | 'delete';
type Pending = { action: Action; project: OwnedProjectListItem };

function viewOf(value: string | null): ViewKey {
  return views.some(([key]) => key === value) ? (value as ViewKey) : 'all';
}

export function projectListQuery(search: string): OwnedProjectListQuery {
  const params = new URLSearchParams(search);
  const page = Number(params.get('page') || '1');
  const query: OwnedProjectListQuery = { page: Number.isInteger(page) && page > 0 ? page : 1, limit: 20 };
  const view = viewOf(params.get('view'));
  if (view === 'live') { query.status = 'ACTIVE'; query.moderationStatus = 'ALLOWED'; }
  if (view === 'draft') query.status = 'DRAFT';
  if (view === 'inactive') query.status = 'INACTIVE';
  if (view === 'blocked') query.moderationStatus = 'BLOCKED';
  const q = params.get('q')?.trim();
  if (q) query.search = q;
  const construction = params.get('construction');
  if (constructionKeys.includes(construction as ConstructionStatus)) query.constructionStatus = construction as ConstructionStatus;
  const cityId = params.get('cityId');
  if (cityId) query.cityId = cityId;
  const districtId = params.get('districtId');
  if (cityId && districtId) query.districtId = districtId;
  if (params.get('sort') === 'oldest') query.sort = 'oldest';
  return query;
}

const actionText: Record<Action, { title: string; body: string; confirm: string }> = {
  publish: { title: 'Projeyi yayınla', body: 'Proje yayın kontrollerinden geçerse ziyaretçilere görünür hale gelir.', confirm: 'Yayınla' },
  deactivate: { title: 'Projeyi pasife al', body: 'Proje yayından kaldırılır. Bağlı ilanlar yayında kalır ancak proje bağlantısı gösterilmez.', confirm: 'Pasife al' },
  republish: { title: 'Projeyi yeniden yayınla', body: 'Proje tekrar aktif olur ve yayın kontrollerinden geçerse görünür hale gelir.', confirm: 'Yeniden yayınla' },
  delete: { title: 'Projeyi sil', body: 'Proje silinir ve listenizden kalkar. Bağlı ilanlar silinmez; yalnızca bu projeyle bağlantıları kaldırılır.', confirm: 'Projeyi sil' },
};

export function DeveloperProjects() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const params = new URLSearchParams(search);
  const view = viewOf(params.get('view'));
  const query = projectListQuery(search);
  const [draft, setDraft] = useState(() => params.get('q') ?? '');
  const [pending, setPending] = useState<Pending | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const profile = useDeveloperProfile();
  const suspended = profile.data?.isActive === false;
  const summary = useOwnedProjectSummary();
  const list = useOwnedProjects(query);
  const cities = useApiCities();
  const districts = useApiDistricts(params.get('cityId') ?? '');
  const invalidate = useInvalidateDeveloper();

  const write = (changes: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (resetPage) next.delete('page');
    const text = next.toString();
    navigate(text ? `${DEV}/projeler?${text}` : `${DEV}/projeler`, { replace: true });
  };
  useClampPage(list.data, (last) => write({ page: last > 1 ? String(last) : null }, false));

  useEffect(() => {
    const id = window.setTimeout(() => {
      if ((params.get('q') ?? '') !== draft.trim()) write({ q: draft.trim() || null });
    }, 350);
    return () => window.clearTimeout(id);
  }, [draft]);

  const act = useMutation({
    mutationFn: async ({ action, project }: Pending) => {
      if (action === 'publish') return developerPanelApi.publishProject(project.id);
      if (action === 'delete') return developerPanelApi.deleteProject(project.id);
      return developerPanelApi.projectStatus(project.id, action === 'deactivate' ? 'INACTIVE' : 'ACTIVE');
    },
    onSuccess: (result, { action }) => {
      setPending(null);
      setErrorMsg('');
      invalidate();
      const unlinked = action === 'delete' && result && 'unlinkedProperties' in result ? result.unlinkedProperties : 0;
      toast({ title: action === 'delete' ? `Proje silindi.${unlinked ? ` ${unlinked} ilanın proje bağlantısı kaldırıldı.` : ''}` : action === 'deactivate' ? 'Proje pasife alındı.' : 'Proje yayına alındı.' });
    },
    onError: (error) => {
      setPending(null);
      setErrorMsg(projectErrorText(error, showError));
      invalidate();
    },
  });

  const filtered = view !== 'all' || Boolean(query.search || query.constructionStatus || query.cityId || query.sort);
  const actions = (project: OwnedProjectListItem): Action[] => {
    if (suspended) return [];
    const blocked = project.moderationStatus === 'BLOCKED';
    if (project.status === 'DRAFT') return blocked ? ['delete'] : ['publish', 'delete'];
    if (project.status === 'ACTIVE') return ['deactivate', 'delete'];
    return blocked ? ['delete'] : ['republish', 'delete'];
  };
  const actionLabel: Record<Action, string> = { publish: 'Yayınla', deactivate: 'Pasife al', republish: 'Yeniden yayınla', delete: 'Sil' };

  return (
    <div className="min-w-0" data-testid="developer-projects">
      {suspended && <div role="status" data-testid="text-developer-suspended" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Profesyonel profiliniz askıya alınmıştır. Proje işlemleri geçici olarak kullanılamaz.</div>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-extrabold text-[#1F2933]">Projelerim</h1>
          <p className="mt-1 text-sm text-[#4B5563]">Konut projelerinizi arayın, filtreleyin ve yönetin.</p>
        </div>
        {!suspended && <Link href={`${DEV}/projeler/yeni`} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white" data-testid="link-create-project"><Plus size={16} aria-hidden /> Yeni Proje</Link>}
      </div>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Duruma göre filtrele">
        {views.map(([key, label, field]) => {
          const count = summary.data?.[field];
          return (
            <button key={key} type="button" aria-pressed={view === key} data-testid={`tab-projects-${key}`} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${view === key ? 'border-primary bg-primary text-white' : 'border-border bg-white'}`} onClick={() => write({ view: key === 'all' ? null : key })}>
              {label}{count === undefined ? '' : ` (${count})`}
            </button>
          );
        })}
      </div>
      <div className="mt-3 grid min-w-0 gap-2 md:grid-cols-2 xl:grid-cols-5">
        <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Proje adı" aria-label="Proje adına göre ara" data-testid="input-project-search" className="h-10 min-w-0 rounded-lg border border-border bg-white px-3 text-sm md:col-span-2 xl:col-span-1" />
        <select aria-label="İnşaat durumu" data-testid="select-project-construction" className="h-10 min-w-0 rounded-lg border border-border bg-white px-2 text-sm" value={query.constructionStatus ?? ''} onChange={(event) => write({ construction: event.target.value || null })}>
          <option value="">İnşaat durumu</option>
          {constructionKeys.map((key) => <option key={key} value={key}>{constructionStatusLabel[key]}</option>)}
        </select>
        <select aria-label="Şehir" data-testid="select-project-city" className="h-10 min-w-0 rounded-lg border border-border bg-white px-2 text-sm" value={params.get('cityId') ?? ''} onChange={(event) => write({ cityId: event.target.value || null, districtId: null })}>
          <option value="">Şehir</option>
          {(cities.data ?? []).map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <select aria-label="İlçe" data-testid="select-project-district" className="h-10 min-w-0 rounded-lg border border-border bg-white px-2 text-sm disabled:opacity-60" disabled={!params.get('cityId')} value={params.get('districtId') ?? ''} onChange={(event) => write({ districtId: event.target.value || null })}>
          <option value="">{params.get('cityId') ? 'İlçe' : 'Önce şehir seçin'}</option>
          {(districts.data ?? []).map((district) => <option key={district.id} value={district.id}>{district.name}</option>)}
        </select>
        <select aria-label="Sıralama" data-testid="select-project-sort" className="h-10 min-w-0 rounded-lg border border-border bg-white px-2 text-sm" value={query.sort ?? 'newest'} onChange={(event) => write({ sort: event.target.value === 'oldest' ? 'oldest' : null })}>
          <option value="newest">En yeni</option>
          <option value="oldest">En eski</option>
        </select>
      </div>
      {filtered && <button type="button" className="mt-2 text-sm font-semibold text-primary" onClick={() => { setDraft(''); navigate(`${DEV}/projeler`, { replace: true }); }}>Filtreleri temizle</button>}
      {view === 'blocked' && <p className="mt-3 text-sm text-[#4B5563]">Yayın engelini yalnızca yönetici kaldırabilir. Düzenleme engeli kaldırmaz.</p>}
      {errorMsg && <p role="alert" className="mt-3 text-sm text-destructive" data-testid="text-projects-error">{errorMsg}</p>}
      <div className="mt-4 min-w-0 overflow-x-auto rounded-xl border border-border bg-white" data-testid="table-projects-container">
        {list.isLoading && !list.data ? (
          <div className="p-4"><div className="skeleton h-24" /></div>
        ) : list.isError ? (
          <div className="p-4"><ErrorState retry={() => { void list.refetch(); }} message={showError(list.error)} /></div>
        ) : list.data?.items.length ? (
          <table className="w-full min-w-[1040px] border-collapse text-sm" data-testid="table-projects">
            <thead className="bg-[#F7F8F8] text-left text-xs font-semibold text-[#4B5563]">
              <tr>
                <th className="px-3 py-2">Kapak</th>
                <th className="px-3 py-2">Proje adı</th>
                <th className="px-3 py-2">Konum</th>
                <th className="px-3 py-2">Toplam konut</th>
                <th className="px-3 py-2">İnşaat durumu</th>
                <th className="px-3 py-2">Yayın durumu</th>
                <th className="px-3 py-2">Moderasyon</th>
                <th className="px-3 py-2">Oluşturma</th>
                <th className="px-3 py-2">İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((project) => {
                const name = project.name?.trim() || 'Adsız proje';
                const pub = projectPublication(project);
                const options = actions(project);
                return (
                  <tr key={project.id} className="border-t border-border" data-testid={`row-project-${project.id}`}>
                    <td className="px-3 py-2"><ListingCover url={project.coverImageUrl} title={name} className="h-10 w-14 rounded-md" /></td>
                    <td className="max-w-56 px-3 py-2 font-semibold [overflow-wrap:anywhere]">{name}</td>
                    <td className="max-w-44 px-3 py-2 text-xs text-[#4B5563]">{[project.neighborhood, project.district, project.city].filter(Boolean).join(', ') || 'Konum girilmedi'}</td>
                    <td className="px-3 py-2">{project.totalUnits}</td>
                    <td className="px-3 py-2 text-xs">{project.constructionStatus ? constructionStatusLabel[project.constructionStatus] : 'Belirtilmedi'}</td>
                    <td className="px-3 py-2"><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${pub.tone}`} data-testid={`status-project-${project.id}`}>{pub.label}</span></td>
                    <td className="px-3 py-2 text-xs">{moderationLabel[project.moderationStatus]}{project.moderationStatus === 'BLOCKED' && project.moderationReason ? <span className="block max-w-40 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{project.moderationReason}</span> : null}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-[#4B5563]">{dayLabel(project.createdAt)}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <Link href={`${DEV}/projeler/${project.id}/duzenle`} className="inline-flex h-8 items-center rounded-lg border border-border px-2 text-xs font-semibold" data-testid={`link-edit-project-${project.id}`}>{project.status === 'DRAFT' ? 'Düzenlemeye Devam Et' : 'Düzenle'}</Link>
                        {project.publiclyVisible && <Link href={projectHref(project.id)} className="inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-border px-2 text-xs font-semibold text-primary" data-testid={`link-view-project-${project.id}`}>Yayındaki projeyi gör</Link>}
                        {options.length > 0 && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border" aria-label={`${name} işlemleri`} data-testid={`button-project-actions-${project.id}`}><MoreHorizontal size={16} /></button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {options.map((action) => <DropdownMenuItem key={action} data-testid={`menu-project-${action}`} onSelect={() => setPending({ action, project })}>{actionLabel[action]}</DropdownMenuItem>)}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : filtered ? (
          <div className="px-5 py-8 text-center"><h2 className="font-display text-xl font-bold">Bu filtreye uygun proje bulunamadı.</h2></div>
        ) : (
          <div className="p-4"><EmptyState title="Henüz projeniz yok." text="İlk konut projenizi oluşturarak başlayın." href={`${DEV}/projeler/yeni`} action="Yeni Proje" /></div>
        )}
      </div>
      {list.data && !list.isError && <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onChange={(page) => write({ page: page > 1 ? String(page) : null }, false)} />}
      <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open && !act.isPending) setPending(null); }}>
        <DialogContent data-testid="dialog-project-action">
          <DialogHeader>
            <DialogTitle>{pending ? actionText[pending.action].title : ''}</DialogTitle>
            <DialogDescription>{pending ? `${pending.project.name || 'Adsız proje'}. ${actionText[pending.action].body}${pending.action === 'delete' && pending.project.propertyCount ? ` Bu projeye bağlı ${pending.project.propertyCount} ilan var.` : ''}` : ''}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button type="button" className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold" disabled={act.isPending} onClick={() => setPending(null)}>Vazgeç</button>
            <button type="button" data-testid="button-confirm-project-action" className={`inline-flex h-10 items-center rounded-lg px-4 text-sm font-bold text-white disabled:opacity-50 ${pending?.action === 'delete' ? 'bg-destructive' : 'bg-primary'}`} disabled={act.isPending || !pending} onClick={() => { if (pending && !act.isPending) act.mutate(pending); }}>{act.isPending ? 'İşleniyor…' : pending ? actionText[pending.action].confirm : 'Onayla'}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
