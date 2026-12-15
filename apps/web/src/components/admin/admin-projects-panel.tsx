import { useEffect, useMemo, useRef, useState } from 'react';
import { adminLocationRows } from '@/components/location/admin-location-facts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import { ArrowLeft, Ban, Building, Eye, FileClock, Trash2 } from 'lucide-react';
import { AdminBlobImage } from '@/components/admin/admin-blob-image';
import { ManagementEvents, showAdminError } from '@/components/admin/admin-developers-panel';
import { MetricCard, personName } from '@/components/admin/admin-charts';
import { adminReturnHref, markAdminDetail, saveAdminList } from '@/components/admin/admin-list-memory';
import { PropertyActionDialog } from '@/components/admin/admin-property-dialog';
import { auditHistoryHref } from '@/components/admin/audit-labels';
import { adminPalette } from '@/components/admin/palette';
import {
  amenityLabel,
  constructionStatusLabel,
  developerTypeLabel,
  formatDayDate,
  developerTypes,
  moderationLabel,
  projectStatusLabel,
  projectTypeLabel,
  projectVisibilityLabel,
} from '@/components/admin/professional-labels';
import { formatUtcDate } from '@/components/admin/utc-range';
import { EmptyState, ErrorState, inputClass, money, Pagination } from '@/components/market-ui';
import { useClampPage } from '@/components/public/public-ui';
import {
  invalidateAdminProfessionalSurfaces,
  useAdminProject,
  useAdminProjectFile,
  useAdminProjects,
  useAdminProjectSummary,
} from '@/hooks/use-api';
import { useToast } from '@/hooks/use-toast';
import { adminProjectsApi } from '@/services/api';
import type {
  AdminProjectDetail,
  AdminProjectListItem,
  ConstructionStatus,
  DeveloperProfileType,
  ModerationStatus,
  ProjectStatus,
} from '@/types/api';

const numberFormat = new Intl.NumberFormat('tr-TR');
const listPath = '/admin/projeler';
const statuses: ProjectStatus[] = ['DRAFT', 'ACTIVE', 'INACTIVE'];
const constructions: ConstructionStatus[] = ['PLANNED', 'UNDER_CONSTRUCTION', 'COMPLETED'];

function pick<T extends string>(value: string | null, allowed: readonly T[]): '' | T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : '';
}

function ProjectCover({ project, className }: { project: AdminProjectListItem; className: string }) {
  const file = useAdminProjectFile(project.id, project.coverImage?.fileId);

  if (!project.coverImage) {
    return <span className={`${className} grid place-items-center bg-[#f4f3ed] text-[#9CA3AF]`} role="img" aria-label="Kapak görseli yok"><Building size={18} aria-hidden /></span>;
  }

  return <AdminBlobImage blob={file.data} failed={file.isError} alt="" className={className} testId={`img-admin-project-${project.id}`} />;
}

function ProjectBadges({ project }: { project: AdminProjectListItem }) {
  const blocked = project.moderationStatus === 'BLOCKED';
  return (
    <div className="flex flex-wrap gap-1">
      <span className="rounded-full bg-[#f4f3ed] px-2 py-0.5 text-xs font-semibold">{projectStatusLabel[project.status]}</span>
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${blocked ? 'bg-red-100 text-red-800' : 'bg-[#f4f3ed] text-[#1F2933]'}`}>{moderationLabel[project.moderationStatus]}</span>
      <span className="rounded-full bg-[#f4f3ed] px-2 py-0.5 text-xs font-semibold" title={project.visibilityReasons.map((reason) => projectVisibilityLabel[reason]).join(' ')}>
        {project.publiclyVisible ? 'Yayında görünür' : 'Yayında değil'}
      </span>
      {project.deletedAt && <span className="rounded-full bg-[#f4f3ed] px-2 py-0.5 text-xs font-semibold">Silinmiş</span>}
    </div>
  );
}

export function AdminProjectsPanel() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const status = pick(params.get('status'), statuses);
  const moderationStatus = pick<ModerationStatus>(params.get('moderationStatus'), ['ALLOWED', 'BLOCKED']);
  const constructionStatus = pick(params.get('constructionStatus'), constructions);
  const developerType = pick<DeveloperProfileType>(params.get('developerType'), developerTypes);
  const publiclyVisible = pick<'true' | 'false'>(params.get('publiclyVisible'), ['true', 'false']);
  const deleted = params.get('deleted') === 'true' ? 'true' : '';
  const developerProfileId = params.get('developerProfileId') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const urlSearch = params.get('search') ?? '';
  const [searchInput, setSearchInput] = useState(urlSearch);
  const summary = useAdminProjectSummary();
  const list = useAdminProjects({
    page,
    limit: 20,
    ...(urlSearch ? { search: urlSearch } : {}),
    ...(status ? { status } : {}),
    ...(moderationStatus ? { moderationStatus } : {}),
    ...(constructionStatus ? { constructionStatus } : {}),
    ...(developerType ? { developerType } : {}),
    ...(publiclyVisible ? { publiclyVisible } : {}),
    ...(deleted ? { deleted } : {}),
    ...(developerProfileId ? { developerProfileId } : {}),
  });

  const replace = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(search);
    mutate(next);
    const query = next.toString();
    navigate(query ? `${listPath}?${query}` : listPath, { replace: true });
  };
  useClampPage(list.data, (last) => replace((next) => { next.set('page', String(last)); }));

  const setFilter = (key: string, value: string) => replace((next) => {
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
  });

  useEffect(() => {
    saveAdminList('projects', search);
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput.trim() === urlSearch) return;
      setFilter('search', searchInput.trim());
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlSearch]);

  return (
    <div className="grid min-w-0 gap-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Müteahhit içerikleri</p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-[#1F2933]">Konut Projeleri</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#4B5563]">
          Yayın, inşaat ve moderasyon durumları birbirinden bağımsızdır. Yönetici yalnız moderasyon ve silme kararı verir.
        </p>
      </header>
      {summary.isLoading && !summary.data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((key) => <div key={key} className="surface p-4"><div className="skeleton h-20" /></div>)}</div>
      ) : summary.error && !summary.data ? (
        <ErrorState retry={() => { void summary.refetch(); }} message="Proje özeti yüklenemedi. Liste aşağıda kullanılabilir." />
      ) : summary.data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Toplam Proje" value={numberFormat.format(summary.data.total)} hint={`${numberFormat.format(summary.data.developerTypes.CONTRACTOR)} müteahhit · ${numberFormat.format(summary.data.developerTypes.CONSTRUCTION_COMPANY)} firma`} tone={adminPalette.info} icon={<Building size={20} />} testId="stat-projects-total" />
          <MetricCard label="Yayında" value={numberFormat.format(summary.data.publiclyVisible)} hint="Herkese açık projeler" tone={adminPalette.positive} icon={<Eye size={20} />} testId="stat-projects-visible" pressed={publiclyVisible === 'true'} onClick={() => setFilter('publiclyVisible', publiclyVisible === 'true' ? '' : 'true')} />
          <MetricCard label="Taslak" value={numberFormat.format(summary.data.statuses.DRAFT)} hint={`${numberFormat.format(summary.data.statuses.INACTIVE)} pasif proje`} tone={adminPalette.neutral} icon={<FileClock size={20} />} testId="stat-projects-draft" pressed={status === 'DRAFT'} onClick={() => setFilter('status', status === 'DRAFT' ? '' : 'DRAFT')} />
          <MetricCard label="Yayın Engelli" value={numberFormat.format(summary.data.moderation.BLOCKED)} hint={`${numberFormat.format(summary.data.deleted)} silinmiş proje`} tone={adminPalette.danger} icon={<Ban size={20} />} testId="stat-projects-blocked" pressed={moderationStatus === 'BLOCKED'} onClick={() => setFilter('moderationStatus', moderationStatus === 'BLOCKED' ? '' : 'BLOCKED')} />
        </div>
      ) : null}
      <section className="grid min-w-0 gap-4" aria-labelledby="admin-project-list-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="admin-project-list-title" className="font-display text-2xl font-bold">Proje listesi</h3>
            <p className="mt-1 text-sm text-[#4B5563]">{list.data ? `${numberFormat.format(list.data.total)} proje bulundu.` : 'Liste yükleniyor.'}</p>
          </div>
          <button type="button" className="text-sm font-semibold text-primary" onClick={() => { setSearchInput(''); navigate(listPath, { replace: true }); }}>Filtreleri temizle</button>
        </div>
        {developerProfileId && <p className="text-sm text-[#4B5563]" data-testid="text-admin-project-url-filter">Adres filtresi açık · tek müteahhit / firma profili.</p>}
        <div className="surface grid gap-3 p-4">
          <label className="grid gap-1 text-sm font-semibold">
            Arama
            <input className={inputClass} data-testid="input-admin-projects-search" placeholder="Proje adı, proje kimliği veya müteahhit ara..." value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <FilterSelect label="Yayın durumu" testId="select-admin-projects-status" value={status} onChange={(value) => setFilter('status', value)} options={statuses.map((item) => [item, projectStatusLabel[item]])} />
            <FilterSelect label="Moderasyon" testId="select-admin-projects-moderation" value={moderationStatus} onChange={(value) => setFilter('moderationStatus', value)} options={[['ALLOWED', moderationLabel.ALLOWED], ['BLOCKED', moderationLabel.BLOCKED]]} />
            <FilterSelect label="İnşaat durumu" testId="select-admin-projects-construction" value={constructionStatus} onChange={(value) => setFilter('constructionStatus', value)} options={constructions.map((item) => [item, constructionStatusLabel[item]])} />
            <FilterSelect label="Yayıncı türü" testId="select-admin-projects-developer-type" value={developerType} onChange={(value) => setFilter('developerType', value)} options={developerTypes.map((item) => [item, developerTypeLabel[item]])} />
            <FilterSelect label="Görünürlük" testId="select-admin-projects-visible" value={publiclyVisible} onChange={(value) => setFilter('publiclyVisible', value)} options={[['true', 'Yayında görünür'], ['false', 'Yayında değil']]} />
            <FilterSelect label="Silinmiş" testId="select-admin-projects-deleted" value={deleted} onChange={(value) => setFilter('deleted', value)} options={[['true', 'Yalnız silinmiş']]} allLabel="Silinmemiş" />
          </div>
        </div>
        {list.isLoading ? (
          <div className="surface p-6"><div className="skeleton h-48" /></div>
        ) : list.error ? (
          <ErrorState retry={() => { void list.refetch(); }} message={showAdminError(list.error)} />
        ) : list.data?.items.length ? (
          <>
            <div className="surface min-w-0 overflow-x-auto">
              <table className="data-table min-w-[960px]">
                <thead>
                  <tr>
                    <th>Proje</th>
                    <th>Yayıncı</th>
                    <th>Konut</th>
                    <th>Durum</th>
                    <th>Oluşturma</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((project) => (
                    <tr key={project.id} data-testid={`row-admin-project-${project.id}`}>
                      <td>
                        <div className="flex min-w-0 items-center gap-3">
                          <ProjectCover project={project} className="h-12 w-16 shrink-0 rounded-lg" />
                          <div className="min-w-0">
                            <b className="block break-words">{project.name ?? 'Adsız taslak'}</b>
                            <small className="block text-[#4B5563]">
                              {project.projectType ? projectTypeLabel[project.projectType] : 'Tür yok'}
                              {project.constructionStatus ? ` · ${constructionStatusLabel[project.constructionStatus]}` : ''}
                              {` · ${[project.district, project.city].filter(Boolean).join(', ') || 'Konum yok'}`}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Link href={`/admin/muteahhitler/${project.developer.id}`} className="block break-words font-semibold text-primary">{project.developer.displayName}</Link>
                        <small className="block text-[#4B5563]">{developerTypeLabel[project.developer.profileType]} · {project.developer.isActive ? 'Profil aktif' : 'Profil askıda'}</small>
                      </td>
                      <td>
                        {numberFormat.format(project.totalUnits)} konut · {numberFormat.format(project.unitTypeCount)} tip
                        <small className="block text-[#4B5563]">{project.startingPrice ? `${money(project.startingPrice)}'den başlayan` : 'Fiyat yok'}</small>
                      </td>
                      <td><ProjectBadges project={project} /></td>
                      <td>{formatUtcDate(project.createdAt)}</td>
                      <td><Link href={`${listPath}/${project.id}`} className="text-sm font-bold text-primary" data-testid={`link-admin-project-${project.id}`} onClick={() => markAdminDetail('projects')}>Detay</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onChange={(next) => replace((query) => {
              if (next <= 1) query.delete('page');
              else query.set('page', String(next));
            })} />
          </>
        ) : (
          <EmptyState title="Proje bulunamadı" text="Bu filtrelerle eşleşen konut projesi yok." />
        )}
      </section>
    </div>
  );
}

function FilterSelect({
  label,
  testId,
  value,
  onChange,
  options,
  allLabel = 'Tümü',
}: {
  label: string;
  testId: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<[string, string]>;
  allLabel?: string;
}) {
  return (
    <label className="grid gap-1 text-sm font-semibold">
      {label}
      <select className={inputClass} data-testid={testId} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}

/** Thumbnail that opens the private file at full size in a new tab. */
function GalleryImage({ projectId, fileId, alt }: { projectId: string; fileId: string; alt: string }) {
  const file = useAdminProjectFile(projectId, fileId);
  const openFull = () => {
    if (!file.data) return;
    const url = URL.createObjectURL(file.data);
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <button
      type="button"
      className="block w-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default"
      onClick={openFull}
      disabled={!file.data}
      aria-label={`${alt}: tam boyutta aç`}
      data-testid={`button-admin-project-file-${fileId}`}
    >
      <AdminBlobImage blob={file.data} failed={file.isError} alt={alt} className="aspect-[4/3] w-full rounded-xl" testId={`img-admin-project-file-${fileId}`} />
    </button>
  );
}

/** Admin file URLs end with /files/:fileId. */
function fileIdFromUrl(url: string | null) {
  return url ? url.split('/files/')[1]?.split(/[?#]/)[0] ?? null : null;
}

type Action = 'block' | 'allow' | 'delete';

export function AdminProjectDetailPanel() {
  const [, params] = useRoute('/admin/projeler/:id');
  const id = params?.id ?? '';
  const detail = useAdminProject(id);
  const qc = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const back = adminReturnHref('projects', listPath);

  const mutation = useMutation({
    mutationFn: async (kind: Action) => {
      if (kind === 'delete') {
        const result = await adminProjectsApi.remove(id, reason);
        return `Proje silindi. ${result.unlinkedProperties} ilanın proje bağlantısı kaldırıldı.`;
      }
      const result = await adminProjectsApi.moderate(id, {
        moderationStatus: kind === 'block' ? 'BLOCKED' : 'ALLOWED',
        reason,
      });
      return result.moderationStatus === 'BLOCKED' ? 'Proje yayını engellendi.' : 'Proje yayın engeli kaldırıldı.';
    },
    onSuccess: (message, kind) => {
      setAction(null);
      setReason('');
      setActionError('');
      invalidateAdminProfessionalSurfaces(qc);
      toast({ title: message });
      if (kind === 'delete') navigate(back);
    },
    onError: (error) => setActionError(showAdminError(error)),
  });

  if (detail.isLoading) {
    return <div className="surface p-6"><div className="skeleton h-64" /></div>;
  }

  if (detail.error || !detail.data) {
    return (
      <div className="grid gap-4">
        <Link href={back} className="inline-flex items-center gap-2 text-sm font-bold text-primary"><ArrowLeft size={16} /> Listeye dön</Link>
        <ErrorState retry={() => { void detail.refetch(); }} message={showAdminError(detail.error)} />
      </div>
    );
  }

  const project: AdminProjectDetail = detail.data;
  const blocked = project.moderationStatus === 'BLOCKED';
  const open = (kind: Action) => (event: React.MouseEvent<HTMLButtonElement>) => {
    triggerRef.current = event.currentTarget;
    setActionError('');
    setReason('');
    setAction(kind);
  };
  const dialogCopy: Record<Action, { title: string; description: string; confirm: string; danger: boolean }> = {
    block: { title: 'Proje yayınını engelle', description: 'Proje herkese açık listelerden, favorilerden ve vitrinlerden düşer. Yayın durumu değişmez; engel kaldırılınca tekrar görünür.', confirm: 'Yayını engelle', danger: true },
    allow: { title: 'Yayın engelini kaldır', description: 'Proje yayın kuralına uyuyorsa tekrar herkese açık görünür.', confirm: 'Engeli kaldır', danger: false },
    delete: { title: 'Projeyi sil', description: 'Proje kalıcı olarak gizlenir (soft delete). Bağlı ilanlar silinmez, yalnız proje bağlantıları kaldırılır. Bu işlem geri alınamaz.', confirm: 'Projeyi sil', danger: true },
  };
  const copy = action ? dialogCopy[action] : null;

  return (
    <div className="grid min-w-0 gap-5">
      <Link href={back} className="inline-flex w-fit items-center gap-2 text-sm font-bold text-primary"><ArrowLeft size={16} /> Listeye dön</Link>
      <section className="surface flex min-w-0 flex-col gap-4 p-5 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">{project.projectType ? projectTypeLabel[project.projectType] : 'Tür belirtilmemiş'}</p>
          <h2 className="mt-1 break-words font-display text-3xl font-extrabold" data-testid="text-admin-project-name">{project.name ?? 'Adsız taslak'}</h2>
          <p className="mt-1 text-sm text-[#4B5563]">
            <Link href={`/admin/muteahhitler/${project.developer.id}`} className="font-semibold text-primary">{project.developer.displayName}</Link>
            {` · ${developerTypeLabel[project.developer.profileType]} · `}
            <Link href={`/admin/kullanicilar/${project.developer.user.id}`} className="font-semibold text-primary">{personName(project.developer.user)}</Link>
          </p>
          <div className="mt-3"><ProjectBadges project={project} /></div>
          {!project.publiclyVisible && project.visibilityReasons.length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-sm text-[#4B5563]" data-testid="list-admin-project-reasons">
              {project.visibilityReasons.map((reason) => <li key={reason}>{projectVisibilityLabel[reason]}</li>)}
            </ul>
          )}
          {project.moderationReason && <p className="mt-2 break-words text-sm">Son moderasyon gerekçesi: {project.moderationReason}</p>}
          <Link href={auditHistoryHref('PROJECT', project.id)} className="mt-3 inline-flex text-sm font-bold text-primary">İşlem kayıtları</Link>
        </div>
        {!project.deletedAt && (
          <div className="grid shrink-0 gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {blocked
              ? <button type="button" className="h-11 rounded-xl bg-primary px-4 text-sm font-bold text-white" data-testid="button-admin-project-allow" onClick={open('allow')}>Yayın engelini kaldır</button>
              : <button type="button" className="h-11 rounded-xl border border-destructive/40 px-4 text-sm font-bold text-destructive" data-testid="button-admin-project-block" onClick={open('block')}><Ban size={15} className="mr-1 inline" aria-hidden />Yayını engelle</button>}
            <button type="button" className="h-11 rounded-xl border border-destructive/40 px-4 text-sm font-bold text-destructive" data-testid="button-admin-project-delete" onClick={open('delete')}><Trash2 size={15} className="mr-1 inline" aria-hidden />Projeyi sil</button>
          </div>
        )}
      </section>
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <section className="surface min-w-0 p-5">
          <h3 className="font-display text-xl font-bold">Proje bilgileri</h3>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <Term label="İnşaat durumu" value={project.constructionStatus ? constructionStatusLabel[project.constructionStatus] : '—'} />
            <Term label="Konum" value={[project.neighborhood, project.district, project.city].filter(Boolean).join(', ') || '—'} />
            <Term label="Adres" value={project.address ?? '—'} />
            {adminLocationRows(project).map(([label, value]) => <Term key={label} label={label} value={value} />)}
            <Term label="Blok sayısı" value={project.blockCount != null ? String(project.blockCount) : '—'} />
            <Term label="Başlangıç / teslim" value={`${formatDayDate(project.startDate)} / ${formatDayDate(project.deliveryDate)}`} />
            <Term label="Toplam konut (türetilmiş)" value={numberFormat.format(project.totalUnits)} />
            <Term label="Başlangıç fiyatı (türetilmiş)" value={project.startingPrice ? money(project.startingPrice) : '—'} />
            <Term label="Yayın tarihi" value={project.publishedAt ? formatUtcDate(project.publishedAt) : 'Yayınlanmadı'} />
            <Term label="Bağlı ilan / favori" value={`${numberFormat.format(project.propertyCount)} / ${numberFormat.format(project.favoriteCount)}`} />
            <Term label="Oluşturma" value={formatUtcDate(project.createdAt)} />
          </dl>
          <div className="mt-4" data-testid="list-admin-project-amenities">
            <p className="text-xs text-[#4B5563]">Sosyal olanaklar (yayıncı beyanı)</p>
            {project.amenities.length ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {project.amenities.map((amenity) => <li key={amenity} className="rounded-full bg-[#f4f3ed] px-3 py-1 text-xs font-semibold">{amenityLabel[amenity]}</li>)}
              </ul>
            ) : <p className="mt-1 text-sm">Belirtilmemiş</p>}
          </div>
          {project.description && <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6">{project.description}</p>}
          <Link href={`/admin/ilanlar?projectId=${project.id}`} className="mt-4 inline-flex text-sm font-bold text-primary">Bağlı ilanları gör</Link>
        </section>
        <section className="surface min-w-0 p-5">
          <h3 className="font-display text-xl font-bold">Galeri ({project.images.length}/20)</h3>
          {project.images.length ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {project.images.map((image) => (
                <figure key={image.id} className="min-w-0">
                  <GalleryImage projectId={project.id} fileId={image.fileId} alt={`Proje görseli ${image.sortOrder + 1}`} />
                  {image.isCover && <figcaption className="mt-1 text-xs font-semibold text-primary">Kapak</figcaption>}
                </figure>
              ))}
            </div>
          ) : <p className="mt-3 text-sm text-[#4B5563]">Galeri görseli yok.</p>}
        </section>
      </div>
      <section className="surface min-w-0 p-5">
        <h3 className="font-display text-xl font-bold">Konut tipleri ({project.unitTypes.length})</h3>
        {project.unitTypes.length ? (
          <div className="mt-4 min-w-0 overflow-x-auto">
            <table className="data-table min-w-[720px]">
              <thead><tr><th>Tip</th><th>Brüt / net m²</th><th>Konut</th><th>Fiyat aralığı</th><th>Kat planı</th></tr></thead>
              <tbody>
                {project.unitTypes.map((unit) => (
                  <tr key={unit.id}>
                    <td><b>{unit.name}</b><small className="block">{unit.roomLabel}</small></td>
                    <td>{unit.grossAreaMinM2 ?? '—'}–{unit.grossAreaMaxM2 ?? '—'} / {unit.netAreaMinM2 ?? '—'}–{unit.netAreaMaxM2 ?? '—'}</td>
                    <td>{unit.availableUnits} / {unit.totalUnits} müsait</td>
                    <td>{unit.minPrice ? money(unit.minPrice) : '—'}{unit.maxPrice ? ` – ${money(unit.maxPrice)}` : ''}</td>
                    <td>{unit.floorPlans.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-[#4B5563]">Konut tipi eklenmemiş.</p>}
        {project.unitTypes.some((unit) => unit.floorPlans.length > 0) && (
          <div className="mt-5 grid gap-4" data-testid="section-admin-project-floor-plans">
            <h4 className="font-display text-lg font-bold">Kat planları</h4>
            {project.unitTypes.filter((unit) => unit.floorPlans.length > 0).map((unit) => (
              <div key={unit.id} className="min-w-0">
                <p className="text-sm font-semibold">{unit.name} <span className="font-normal text-[#4B5563]">({unit.floorPlans.length})</span></p>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {unit.floorPlans.map((plan) => {
                    const fileId = fileIdFromUrl(plan.url);
                    return fileId
                      ? <GalleryImage key={plan.id} projectId={project.id} fileId={fileId} alt={`${unit.name} kat planı ${plan.sortOrder + 1}`} />
                      : <p key={plan.id} className="text-xs text-[#4B5563]">Dosya bağlantısı yok</p>;
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <ManagementEvents events={project.managementEvents.items} total={project.managementEvents.total} />
      {copy && (
        <PropertyActionDialog
          open={action !== null}
          pending={mutation.isPending}
          title={copy.title}
          description={copy.description}
          facts={[
            { label: 'Proje', value: project.name ?? 'Adsız taslak' },
            { label: 'Yayıncı', value: project.developer.displayName },
            { label: 'Bağlı ilan', value: numberFormat.format(project.propertyCount) },
          ]}
          confirmLabel={copy.confirm}
          confirmClassName={`h-10 rounded-xl px-4 text-sm font-bold disabled:opacity-40 ${copy.danger ? 'border border-destructive/40 text-destructive' : 'bg-primary text-white'}`}
          reason={reason}
          error={actionError}
          onReason={setReason}
          onConfirm={() => { if (action) mutation.mutate(action); }}
          onOpenChange={(next) => {
            if (!next) {
              setAction(null);
              triggerRef.current?.focus();
            }
          }}
        />
      )}
    </div>
  );
}

function Term({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#4B5563]">{label}</dt>
      <dd className="mt-1 break-words">{value}</dd>
    </div>
  );
}
