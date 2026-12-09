import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import { ArrowLeft, BadgeCheck, Building2, HardHat, PauseCircle } from 'lucide-react';
import { AdminBlobImage } from '@/components/admin/admin-blob-image';
import { InitialsAvatar, MetricCard, personName } from '@/components/admin/admin-charts';
import { markAdminDetail, adminReturnHref, saveAdminList } from '@/components/admin/admin-list-memory';
import { PropertyActionDialog } from '@/components/admin/admin-property-dialog';
import { auditActionCopy, auditHistoryHref } from '@/components/admin/audit-labels';
import { adminPalette } from '@/components/admin/palette';
import { developerTypeLabel, developerTypes, roleLabel } from '@/components/admin/professional-labels';
import { formatUtcDate } from '@/components/admin/utc-range';
import { EmptyState, ErrorState, inputClass, Pagination } from '@/components/market-ui';
import {
  invalidateAdminProfessionalSurfaces,
  useAdminDeveloper,
  useAdminDeveloperFile,
  useAdminDevelopers,
  useAdminDeveloperSummary,
} from '@/hooks/use-api';
import { useToast } from '@/hooks/use-toast';
import { ApiRequestError } from '@/lib/api-client';
import { adminDevelopersApi } from '@/services/api';
import type {
  AdminDeveloperDetail,
  AdminDeveloperListItem,
  AdminDeveloperSummary,
  AuditLog,
  DeveloperProfileType,
} from '@/types/api';

const numberFormat = new Intl.NumberFormat('tr-TR');
const listPath = '/admin/muteahhitler';

export function showAdminError(error: unknown) {
  if (error instanceof TypeError) {
    return 'API sunucusuna bağlanılamadı. Sunucu adresini, durumunu ve CORS ayarlarını kontrol edin.';
  }

  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 403) return 'Bu alana erişim reddedildi.';
    if (error.status === 404) return 'İstenen kayıt bulunamadı.';
    if (error.status >= 500) return 'Sunucu isteği tamamlayamadı. Tekrar deneyin.';
    return error.message;
  }

  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}` : (parts[0]?.slice(0, 2) ?? '·')).toLocaleUpperCase('tr-TR');
}

function readType(value: string | null): '' | DeveloperProfileType {
  return value === 'CONTRACTOR' || value === 'CONSTRUCTION_COMPANY' ? value : '';
}

function readBool(value: string | null): '' | 'true' | 'false' {
  return value === 'true' || value === 'false' ? value : '';
}

function DeveloperLogo({ item }: { item: { id: string; displayName: string; logo: { fileId: string } | null } }) {
  const file = useAdminDeveloperFile(item.id, item.logo?.fileId);

  if (!item.logo) {
    return <InitialsAvatar initials={initials(item.displayName)} tone={adminPalette.pending} />;
  }

  return <AdminBlobImage blob={file.data} failed={file.isError} alt={`${item.displayName} logosu`} className="h-11 w-11 shrink-0 rounded-2xl" testId={`img-admin-developer-logo-${item.id}`} />;
}

export function AdminDevelopersPanel() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const profileType = readType(params.get('profileType'));
  const isActive = readBool(params.get('isActive'));
  const userActive = readBool(params.get('userActive'));
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const urlSearch = params.get('search') ?? '';
  const [searchInput, setSearchInput] = useState(urlSearch);
  const summary = useAdminDeveloperSummary();
  const list = useAdminDevelopers({
    page,
    limit: 20,
    ...(urlSearch ? { search: urlSearch } : {}),
    ...(profileType ? { profileType } : {}),
    ...(isActive ? { isActive } : {}),
    ...(userActive ? { userActive } : {}),
  });

  const replace = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(search);
    mutate(next);
    const query = next.toString();
    navigate(query ? `${listPath}?${query}` : listPath, { replace: true });
  };

  useEffect(() => {
    saveAdminList('developers', search);
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput.trim() === urlSearch) return;
      replace((next) => {
        if (searchInput.trim()) next.set('search', searchInput.trim());
        else next.delete('search');
        next.delete('page');
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlSearch]);

  const setFilter = (key: string, value: string) => replace((next) => {
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
  });

  return (
    <div className="grid min-w-0 gap-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Profesyonel hesaplar</p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-[#1F2933]">Müteahhitler ve İnşaat Firmaları</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#4B5563]">
          Onaylı müteahhit ve inşaat firması profillerini, bağlı hesaplarını ve yayın durumlarını yönetin.
        </p>
      </header>
      <DeveloperSummaryCards query={summary} profileType={profileType} isActive={isActive} onFilter={setFilter} />
      <section className="grid min-w-0 gap-4" aria-labelledby="admin-developer-list-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="admin-developer-list-title" className="font-display text-2xl font-bold">Profil listesi</h3>
            <p className="mt-1 text-sm text-[#4B5563]">{list.data ? `${numberFormat.format(list.data.total)} profil bulundu.` : 'Liste yükleniyor.'}</p>
          </div>
          <button type="button" className="text-sm font-semibold text-primary" onClick={() => { setSearchInput(''); navigate(listPath, { replace: true }); }}>
            Filtreleri temizle
          </button>
        </div>
        <div className="surface grid gap-3 p-4">
          <label className="grid gap-1 text-sm font-semibold">
            Arama
            <input className={inputClass} data-testid="input-admin-developers-search" placeholder="Ad, unvan, e-posta, vergi veya yetki belge no ile ara..." value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
          </label>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-sm font-semibold">
              Tür
              <select className={inputClass} data-testid="select-admin-developers-type" value={profileType} onChange={(event) => setFilter('profileType', event.target.value)}>
                <option value="">Tümü</option>
                {developerTypes.map((type) => <option key={type} value={type}>{developerTypeLabel[type]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Profil durumu
              <select className={inputClass} data-testid="select-admin-developers-active" value={isActive} onChange={(event) => setFilter('isActive', event.target.value)}>
                <option value="">Tümü</option>
                <option value="true">Aktif</option>
                <option value="false">Askıda</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Hesap durumu
              <select className={inputClass} data-testid="select-admin-developers-user-active" value={userActive} onChange={(event) => setFilter('userActive', event.target.value)}>
                <option value="">Tümü</option>
                <option value="true">Aktif hesap</option>
                <option value="false">Pasif hesap</option>
              </select>
            </label>
          </div>
        </div>
        {list.isLoading ? (
          <div className="surface p-6"><div className="skeleton h-48" /></div>
        ) : list.error ? (
          <ErrorState retry={() => { void list.refetch(); }} message={showAdminError(list.error)} />
        ) : list.data?.items.length ? (
          <>
            <DeveloperTable items={list.data.items} />
            <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onChange={(next) => replace((query) => {
              if (next <= 1) query.delete('page');
              else query.set('page', String(next));
            })} />
          </>
        ) : (
          <EmptyState title="Profil bulunamadı" text="Bu filtrelerle eşleşen müteahhit veya inşaat firması yok. Profiller başvuru onayıyla oluşur." />
        )}
      </section>
    </div>
  );
}

function DeveloperSummaryCards({
  query,
  profileType,
  isActive,
  onFilter,
}: {
  query: ReturnType<typeof useAdminDeveloperSummary>;
  profileType: '' | DeveloperProfileType;
  isActive: '' | 'true' | 'false';
  onFilter: (key: string, value: string) => void;
}) {
  if (query.isLoading && !query.data) {
    return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((key) => <div key={key} className="surface p-4"><div className="skeleton h-20" /></div>)}</div>;
  }

  if (query.error && !query.data) {
    return <ErrorState retry={() => { void query.refetch(); }} message="Profil özeti yüklenemedi. Liste aşağıda kullanılabilir." />;
  }

  const data: AdminDeveloperSummary | undefined = query.data;
  if (!data) return null;

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard label="Müteahhit" value={numberFormat.format(data.types.CONTRACTOR.total)} hint={`${numberFormat.format(data.types.CONTRACTOR.active)} aktif profil`} tone={adminPalette.pending} icon={<HardHat size={20} />} testId="stat-developers-contractor" pressed={profileType === 'CONTRACTOR'} onClick={() => onFilter('profileType', profileType === 'CONTRACTOR' ? '' : 'CONTRACTOR')} />
      <MetricCard label="İnşaat Firması" value={numberFormat.format(data.types.CONSTRUCTION_COMPANY.total)} hint={`${numberFormat.format(data.types.CONSTRUCTION_COMPANY.active)} aktif profil`} tone={adminPalette.suspended} icon={<Building2 size={20} />} testId="stat-developers-company" pressed={profileType === 'CONSTRUCTION_COMPANY'} onClick={() => onFilter('profileType', profileType === 'CONSTRUCTION_COMPANY' ? '' : 'CONSTRUCTION_COMPANY')} />
      <MetricCard label="Askıdaki Profil" value={numberFormat.format(data.inactive)} hint={`${numberFormat.format(data.userInactive)} profilin hesabı pasif`} tone={adminPalette.danger} icon={<PauseCircle size={20} />} testId="stat-developers-suspended" pressed={isActive === 'false'} onClick={() => onFilter('isActive', isActive === 'false' ? '' : 'false')} />
      <MetricCard label="Proje / İlan" value={`${numberFormat.format(data.projects)} / ${numberFormat.format(data.properties)}`} hint="Silinmemiş proje ve müteahhit ilanı" tone={adminPalette.positive} icon={<BadgeCheck size={20} />} testId="stat-developers-content" />
    </div>
  );
}

function DeveloperTable({ items }: { items: AdminDeveloperListItem[] }) {
  return (
    <div className="surface min-w-0 overflow-x-auto">
      <table className="data-table min-w-[900px]">
        <thead>
          <tr>
            <th>Profil</th>
            <th>Tür</th>
            <th>Konum</th>
            <th>Bağlı hesap</th>
            <th>Proje / İlan</th>
            <th>Durum</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} data-testid={`row-admin-developer-${item.id}`}>
              <td>
                <div className="flex min-w-0 items-center gap-3">
                  <DeveloperLogo item={item} />
                  <div className="min-w-0">
                    <b className="block break-words">{item.displayName}</b>
                    <small className="block break-words text-[#4B5563]">{item.legalName}</small>
                  </div>
                </div>
              </td>
              <td><span className="inline-flex rounded-full bg-[#f4f3ed] px-2.5 py-1 text-xs font-semibold">{developerTypeLabel[item.profileType]}</span></td>
              <td className="break-words">{item.district}, {item.city}</td>
              <td>
                <Link href={`/admin/kullanicilar/${item.user.id}`} className="break-all text-sm font-semibold text-primary">{personName(item.user)}</Link>
                <small className="block break-all">{item.user.email}</small>
              </td>
              <td>{numberFormat.format(item.projectCount)} / {numberFormat.format(item.propertyCount)}</td>
              <td>
                <ProfileStatus active={item.isActive} userActive={item.user.isActive} />
              </td>
              <td>
                <Link href={`${listPath}/${item.id}`} className="text-sm font-bold text-primary" data-testid={`link-admin-developer-${item.id}`} onClick={() => markAdminDetail('developers')}>Detay</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProfileStatus({ active, userActive }: { active: boolean; userActive: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${active ? 'bg-[#E7F6F0] text-[#174D3C]' : 'bg-amber-50 text-amber-900'}`}>{active ? 'Profil aktif' : 'Profil askıda'}</span>
      {!userActive && <span className="rounded-full bg-[#F4F4F5] px-2.5 py-1 text-xs font-semibold text-[#4B5563]">Hesap pasif</span>}
    </div>
  );
}

export function AdminDeveloperDetailPanel() {
  const [, params] = useRoute('/admin/muteahhitler/:id');
  const id = params?.id ?? '';
  const detail = useAdminDeveloper(id);
  const logo = useAdminDeveloperFile(id, detail.data?.logo?.fileId);
  const cover = useAdminDeveloperFile(id, detail.data?.cover?.fileId);
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);

  const status = useMutation({
    mutationFn: (next: boolean) => adminDevelopersApi.updateStatus(id, { isActive: next, reason }),
    onSuccess: (result) => {
      setOpen(false);
      setReason('');
      setActionError('');
      invalidateAdminProfessionalSurfaces(qc);
      toast({ title: result.isActive ? 'Profil aktifleştirildi.' : 'Profil askıya alındı.' });
    },
    onError: (error) => setActionError(showAdminError(error)),
  });

  const back = adminReturnHref('developers', listPath);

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

  const profile: AdminDeveloperDetail = detail.data;
  const nextActive = !profile.isActive;

  return (
    <div className="grid min-w-0 gap-5">
      <Link href={back} className="inline-flex w-fit items-center gap-2 text-sm font-bold text-primary"><ArrowLeft size={16} /> Listeye dön</Link>
      <section className="surface min-w-0 overflow-hidden">
        {profile.cover && <AdminBlobImage blob={cover.data} failed={cover.isError} alt="Kapak görseli" className="h-32 w-full sm:h-40" testId="img-admin-developer-cover" />}
        <div className="flex min-w-0 flex-col gap-4 p-5 sm:flex-row sm:items-start">
          {profile.logo
            ? <AdminBlobImage blob={logo.data} failed={logo.isError} alt="Logo" className="h-16 w-16 shrink-0 rounded-2xl" testId="img-admin-developer-detail-logo" />
            : <InitialsAvatar initials={initials(profile.displayName)} tone={adminPalette.pending} size="lg" />}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-[.16em] text-primary" data-testid="text-admin-developer-type">{developerTypeLabel[profile.profileType]}</p>
            <h2 className="mt-1 break-words font-display text-3xl font-extrabold" data-testid="text-admin-developer-name">{profile.displayName}</h2>
            <p className="mt-1 break-words text-sm text-[#4B5563]">{profile.legalName}</p>
            <div className="mt-3"><ProfileStatus active={profile.isActive} userActive={profile.user.isActive} /></div>
            <Link href={auditHistoryHref('DEVELOPER_PROFILE', profile.id)} className="mt-3 inline-flex text-sm font-bold text-primary">İşlem kayıtları</Link>
          </div>
          <button
            ref={triggerRef}
            type="button"
            data-testid="button-admin-developer-status"
            className={`h-11 shrink-0 rounded-xl px-4 text-sm font-bold ${profile.isActive ? 'border border-destructive/40 text-destructive' : 'bg-primary text-white'}`}
            onClick={() => { setActionError(''); setOpen(true); }}
          >
            {profile.isActive ? 'Profili askıya al' : 'Profili aktifleştir'}
          </button>
        </div>
      </section>
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <section className="surface min-w-0 p-5">
          <h3 className="font-display text-xl font-bold">Kayıt bilgileri</h3>
          <p className="mt-1 text-xs text-[#4B5563]">Tür, unvan, vergi / T.C. no, yetki belge no ve il/ilçe profil sahibi tarafından değiştirilemez.</p>
          <dl className="mt-4 grid gap-3 text-sm">
            <Term label="Vergi / T.C. kimlik no" value={profile.taxNumber} mono />
            <Term label="Müteahhitlik yetki belge no" value={profile.contractorLicenseNumber} mono />
            <Term label="Telefon" value={profile.phone} />
            <Term label="E-posta" value={profile.email} />
            <Term label="Konum" value={`${profile.district}, ${profile.city}`} />
            <Term label="Adres" value={profile.address} />
            <Term label="Açıklama" value={profile.description || 'Açıklama yok'} />
            <Term label="Oluşturulma" value={formatUtcDate(profile.createdAt)} />
          </dl>
        </section>
        <section className="surface min-w-0 p-5">
          <h3 className="font-display text-xl font-bold">Bağlı hesap ve içerik</h3>
          <dl className="mt-4 grid gap-3 text-sm">
            <div>
              <dt className="text-xs text-[#4B5563]">Kullanıcı</dt>
              <dd className="mt-1 break-words">
                <Link href={`/admin/kullanicilar/${profile.user.id}`} className="font-semibold text-primary">{personName(profile.user)}</Link>
                <span className="block break-all">{profile.user.email} · {roleLabel[profile.user.role]} · {profile.user.isActive ? 'Hesap aktif' : 'Hesap pasif'}</span>
              </dd>
            </div>
            <Term label="Projeler" value={`${numberFormat.format(profile.projectSummary.total)} proje · ${numberFormat.format(profile.projectSummary.publiclyVisible)} yayında`} />
            <Term label="İlanlar" value={`${numberFormat.format(profile.propertySummary.total)} ilan · ${numberFormat.format(profile.propertySummary.publiclyVisible)} yayında`} />
          </dl>
          <div className="mt-4 flex flex-wrap gap-3 text-sm font-bold">
            <Link href={`/admin/projeler?developerProfileId=${profile.id}`} className="text-primary">Projeleri gör</Link>
            <Link href={`/admin/ilanlar?developerProfileId=${profile.id}`} className="text-primary">İlanları gör</Link>
            <Link href={`/admin/basvurular?userId=${profile.user.id}&status=APPROVED`} className="text-primary">Onaylı başvuru ({profile.approvedApplications.total})</Link>
          </div>
        </section>
      </div>
      <ManagementEvents events={profile.managementEvents.items} total={profile.managementEvents.total} />
      <PropertyActionDialog
        open={open}
        pending={status.isPending}
        title={profile.isActive ? 'Profili askıya al' : 'Profili aktifleştir'}
        description={profile.isActive
          ? 'Askıdaki profilin herkese açık sayfası, projeleri ve ilanları yayından kalkar. Kayıtlar silinmez.'
          : 'Profil yeniden aktif olur. Yayın kuralına uyan proje ve ilanlar tekrar görünür.'}
        facts={[
          { label: 'Profil', value: profile.displayName },
          { label: 'Tür', value: developerTypeLabel[profile.profileType] },
          { label: 'Yeni durum', value: nextActive ? 'Aktif' : 'Askıda' },
        ]}
        confirmLabel={profile.isActive ? 'Askıya al' : 'Aktifleştir'}
        confirmClassName={`h-10 rounded-xl px-4 text-sm font-bold disabled:opacity-40 ${profile.isActive ? 'border border-destructive/40 text-destructive' : 'bg-primary text-white'}`}
        reason={reason}
        error={actionError}
        onReason={setReason}
        onConfirm={() => status.mutate(nextActive)}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) triggerRef.current?.focus();
        }}
      />
    </div>
  );
}

function Term({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-[#4B5563]">{label}</dt>
      <dd className={`mt-1 whitespace-pre-wrap break-words ${mono ? 'font-mono' : ''}`}>{value}</dd>
    </div>
  );
}

export function ManagementEvents({ events, total }: { events: AuditLog[]; total: number }) {
  return (
    <section className="surface min-w-0 p-5" aria-labelledby="admin-management-events">
      <h3 id="admin-management-events" className="font-display text-xl font-bold">Yönetim işlemleri</h3>
      <p className="mt-1 text-sm text-[#4B5563]">{total === 0 ? 'Bu kayıt için yönetim işlemi yok.' : `Son ${events.length} işlem · toplam ${total}.`}</p>
      {events.length > 0 && (
        <ol className="mt-4 grid gap-2" data-testid="list-admin-management-events">
          {events.map((event) => {
            const copy = auditActionCopy(event.action);
            const reason = typeof event.metadata?.reason === 'string' ? event.metadata.reason : null;
            return (
              <li key={event.id} className="rounded-xl border border-border p-3 text-sm">
                <p className="font-semibold" style={{ color: copy.tone }}>{copy.label}</p>
                <p className="text-xs text-[#4B5563]">{formatUtcDate(event.createdAt)}</p>
                {reason && <p className="mt-1 break-words">Gerekçe: {reason}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

