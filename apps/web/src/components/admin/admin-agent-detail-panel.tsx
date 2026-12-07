import { useEffect, useRef, useState } from 'react';
import { Link, useRoute } from 'wouter';
import { adminReturnHref } from '@/components/admin/admin-list-memory';
import { ArrowLeft, BadgeCheck, Building2, Home, PauseCircle } from 'lucide-react';
import { AdminAgentLogo } from '@/components/admin/admin-agent-logo';
import {
  ChartFrame,
  ChartMessage,
  CountBarChart,
  DonutChart,
  MetricCard,
  personName,
} from '@/components/admin/admin-charts';
import { adminPalette, listingStatusColor } from '@/components/admin/palette';
import { formatUtcDate } from '@/components/admin/utc-range';
import { EmptyState, ErrorState } from '@/components/market-ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAdminAgent, useUpdateAdminAgentStatus } from '@/hooks/use-api';
import { useToast } from '@/hooks/use-toast';
import { ApiRequestError } from '@/lib/api-client';
import type { AdminAgent, AuditLog, PropertyType } from '@/types/api';

const numberFormat = new Intl.NumberFormat('tr-TR');

const propertyTypeLabels: Record<PropertyType, string> = {
  APARTMENT: 'Daire',
  HOUSE: 'Müstakil ev',
  VILLA: 'Villa',
  LAND: 'Arsa',
  WORKPLACE: 'İş yeri',
};

const roleLabels = {
  USER: 'Bireysel kullanıcı',
  AGENT: 'Emlak danışmanı',
  ADMIN: 'Yönetici',
} as const;

function countText(value: number) {
  return numberFormat.format(value);
}

function showError(error: unknown) {
  if (error instanceof TypeError) {
    return 'API sunucusuna bağlanılamadı. Sunucu adresini, durumunu ve CORS ayarlarını kontrol edin.';
  }

  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 403) return 'Bu alana erişim reddedildi.';
    if (error.status === 404) return 'Emlakçı bulunamadı.';
    if (error.status === 409) return error.message;
    if (error.status >= 500) return 'Sunucu isteği tamamlayamadı. Tekrar deneyin.';
    return error.message;
  }

  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function textOrBlank(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : 'Belirtilmemiş';
}

function reasonText(metadata: Record<string, unknown> | null) {
  if (!metadata || typeof metadata.reason !== 'string') return null;
  const reason = metadata.reason.trim();
  return reason.length > 0 ? reason : null;
}

function booleanMeta(metadata: Record<string, unknown> | null, key: string) {
  if (!metadata || typeof metadata[key] !== 'boolean') return null;
  return metadata[key] === true;
}

export function AdminAgentDetailPanel() {
  const [, params] = useRoute('/admin/emlakcilar/:id');
  const id = params?.id ?? '';
  const agent = useAdminAgent(id);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    return () => {
      triggerRef.current?.focus();
    };
  }, [open]);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const { toast } = useToast();
  const status = useUpdateAdminAgentStatus(id, agent.data?.slug);
  const trimmed = reason.trim();
  const reasonValid = trimmed.length >= 3 && trimmed.length <= 500;

  if (agent.isLoading && !agent.data) {
    return <div className="surface p-6"><div className="skeleton h-64" /></div>;
  }

  if (agent.error && !agent.data) {
    const missing = agent.error instanceof ApiRequestError && agent.error.status === 404;
    return missing
      ? <EmptyState title="Emlakçı bulunamadı" text="Bu kimlikle kayıtlı bir emlakçı profili yok." href={adminReturnHref('agents', '/admin/emlakcilar')} action="Emlakçı listesine dön" />
      : <ErrorState retry={() => { void agent.refetch(); }} message={showError(agent.error)} />;
  }

  if (!agent.data) return null;
  const profile = agent.data;
  const nextActive = !profile.isActive;

  const submit = () => {
    if (!reasonValid || status.isPending) return;
    setErrorMsg('');
    status.mutate(
      { isActive: nextActive, reason: trimmed },
      {
        onSuccess: () => {
          setReason('');
          setErrorMsg('');
          setOpen(false);
          setMessage(nextActive ? 'Emlakçı profili yeniden aktifleştirildi.' : 'Emlakçı profili askıya alındı.');
          toast({ title: nextActive ? 'Profil yeniden aktifleştirildi.' : 'Profil askıya alındı.' });
        },
        onError: (error) => {
          setMessage('');
          setErrorMsg(showError(error));
        },
      },
    );
  };

  return (
    <div className="grid min-w-0 gap-5">
      <Link href={adminReturnHref('agents', '/admin/emlakcilar')} className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-primary">
        <ArrowLeft size={15} /> Listeye dön
      </Link>
      <header className="surface grid min-w-0 gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <AdminAgentLogo agentId={profile.id} fileId={profile.logo?.fileId ?? null} companyName={profile.companyName} size="lg" />
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Emlakçı profili</p>
            <h2 className="mt-1 break-words font-display text-3xl font-extrabold text-[#1F2933]">{profile.companyName}</h2>
            <p className="mt-1 break-words text-sm text-[#4B5563]">
              {textOrBlank(profile.city)}, {textOrBlank(profile.district)}
            </p>
            <p className="mt-2 text-sm text-[#4B5563]">Kayıt: {formatUtcDate(profile.createdAt)}</p>
          </div>
        </div>
        <div className="grid min-w-0 gap-3">
          <div className="flex flex-wrap gap-2">
            <StatusChip label={`Profil: ${profile.isActive ? 'Aktif' : 'Askıda'}`} active={profile.isActive} />
            <StatusChip label={`Hesap: ${profile.user.isActive ? 'Aktif' : 'Pasif'}`} active={profile.user.isActive} account />
          </div>
          <VisibilityNote profile={profile} />
          <button
            ref={triggerRef}
            type="button"
            data-testid="button-toggle-agent-status"
            onClick={() => { setErrorMsg(''); setOpen(true); }}
            className="h-11 rounded-xl bg-primary px-4 text-sm font-bold text-white"
          >
            {profile.isActive ? 'Profili Askıya Al' : 'Profili Yeniden Aktifleştir'}
          </button>
        </div>
      </header>
      {message && <p role="status" className="text-sm font-semibold text-primary" data-testid="text-admin-agent-message">{message}</p>}
      <Stats profile={profile} />
      <Charts profile={profile} />
      <section className="grid min-w-0 gap-4 xl:grid-cols-2">
        <Facts title="Firma bilgileri" rows={companyRows(profile)} />
        <Facts title="Bağlı kullanıcı" rows={userRows(profile)} />
      </section>
      <Links profile={profile} />
      <Timeline profile={profile} />
      <Dialog open={open} onOpenChange={(next) => { if (!status.isPending) setOpen(next); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{profile.isActive ? 'Profili Askıya Al' : 'Profili Yeniden Aktifleştir'}</DialogTitle>
            <DialogDescription>
              {profile.companyName}. Mevcut profil durumu: {profile.isActive ? 'Aktif' : 'Askıda'}. Bağlı hesap: {profile.user.isActive ? 'Aktif' : 'Pasif'}.
            </DialogDescription>
          </DialogHeader>
          <EffectCopy suspending={profile.isActive} />
          <label className="grid gap-2 text-sm font-semibold" htmlFor="admin-agent-reason">
            Yönetim gerekçesi
            <textarea
              id="admin-agent-reason"
              className="min-h-28 rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal"
              placeholder="Askıya alma veya aktivasyon gerekçesini yazın"
              data-testid="input-admin-agent-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <p className={`text-xs ${trimmed.length > 500 ? 'text-destructive' : 'text-[#4B5563]'}`}>
            {trimmed.length}/500 karakter. Boşluklar sayılmaz. En az 3, en fazla 500 karakter.
          </p>
          {errorMsg && <p role="alert" className="text-sm text-destructive" data-testid="text-admin-agent-error">{errorMsg}</p>}
          <DialogFooter className="gap-2 sm:justify-end">
            <button type="button" disabled={status.isPending} onClick={() => setOpen(false)} className="h-10 rounded-xl border border-border px-4 text-sm font-semibold">
              İptal
            </button>
            <button
              type="button"
              disabled={!reasonValid || status.isPending}
              data-testid="button-confirm-agent-status"
              onClick={submit}
              className="h-10 rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-50"
            >
              {status.isPending ? 'Güncelleniyor…' : profile.isActive ? 'Profili Askıya Al' : 'Profili Yeniden Aktifleştir'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatusChip({ label, active, account = false }: { label: string; active: boolean; account?: boolean }) {
  const tone = active
    ? 'bg-emerald-100 text-emerald-900'
    : account
      ? 'bg-[#f4f3ed] text-[#4B5563]'
      : 'bg-orange-100 text-orange-900';

  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>{label}</span>;
}

function VisibilityNote({ profile }: { profile: AdminAgent }) {
  const visible = profile.isActive && profile.user.isActive;
  const text = visible
    ? 'Yayın açık. Profil ve bağlı kullanıcı hesabı birlikte aktiftir. Yalnız mevcut yayın kurallarını karşılayan ilanlar görünür.'
    : !profile.isActive
      ? 'Yayın kapalı. Profil askıdadır. İlanların kayıtlı durumları bu durumdan bağımsızdır.'
      : 'Yayın kapalı. Profil aktif olsa da bağlı kullanıcı hesabı pasiftir.';

  return <p className="max-w-md text-sm leading-5 text-[#1F2933]">{text}</p>;
}

function EffectCopy({ suspending }: { suspending: boolean }) {
  const lines = suspending
    ? [
        'Emlakçı profili yayından kalkar.',
        'Uygun profesyonel ilanlar yayından kalkar.',
        'İlanların kendi kayıtlı statüleri değişmez.',
        'Kullanıcı hesabı otomatik pasife alınmaz ve rol değişmez.',
        'Emlakçı yazma işlemleri kısıtlanır.',
        'İşlem audit kaydına yazılır.',
      ]
    : [
        'Profil yeniden aktif hale gelir.',
        'Bağlı kullanıcı hesabı pasifse profil yayına açılmaz.',
        'Yalnız mevcut yayın kurallarını karşılayan ilanlar tekrar görünebilir.',
        'Kullanıcı hesabı ve ilan statüleri bu işlemle değişmez.',
      ];

  return (
    <ul className="grid gap-1 text-sm text-[#1F2933]">
      {lines.map((line) => <li key={line}>{line}</li>)}
    </ul>
  );
}

function Stats({ profile }: { profile: AdminAgent }) {
  const listing = profile.listingSummary;

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <MetricCard label="Toplam ilan" value={countText(listing.total)} hint="Silinmemiş profesyonel ilanlar" tone={adminPalette.brand} icon={<Building2 size={18} />} testId="stat-agent-listings-total" />
      <MetricCard label="Yayındaki ilan" value={countText(listing.publiclyVisible)} hint="Yayında olan ilanlar" tone={adminPalette.positive} icon={<BadgeCheck size={18} />} testId="stat-agent-listings-public" />
      <MetricCard label="Aktif statü" value={countText(listing.active)} hint="Kayıtlı ACTIVE ilanlar" tone={adminPalette.positive} icon={<Home size={18} />} testId="stat-agent-listings-active" />
      <MetricCard label="Pasif statü" value={countText(listing.inactive)} hint="Kayıtlı pasif ilanlar" tone={adminPalette.neutral} icon={<PauseCircle size={18} />} testId="stat-agent-listings-inactive" />
      <MetricCard label="Satıldı" value={countText(listing.sold)} hint="Satış kaydı, ciro değildir" tone={listingStatusColor.sold} icon={<Home size={18} />} testId="stat-agent-listings-sold" />
      <MetricCard label="Kiralandı" value={countText(listing.rented)} hint="Kiralama kaydı, ciro değildir" tone={listingStatusColor.rented} icon={<Home size={18} />} testId="stat-agent-listings-rented" />
    </div>
  );
}

function Charts({ profile }: { profile: AdminAgent }) {
  const listing = profile.listingSummary;
  const statusSlices = [
    { key: 'active', label: 'Aktif', value: listing.active, color: listingStatusColor.active },
    { key: 'inactive', label: 'Pasif', value: listing.inactive, color: listingStatusColor.inactive },
    { key: 'sold', label: 'Satıldı', value: listing.sold, color: listingStatusColor.sold },
    { key: 'rented', label: 'Kiralandı', value: listing.rented, color: listingStatusColor.rented },
  ];
  const typeRows = (['SALE', 'RENT'] as const).map((key) => ({
    label: key === 'SALE' ? 'Satılık' : 'Kiralık',
    count: listing.listingTypes[key] ?? 0,
  }));
  const propertyRows = (Object.keys(propertyTypeLabels) as PropertyType[]).map((key) => ({
    label: propertyTypeLabels[key],
    count: listing.propertyTypes[key] ?? 0,
  }));
  const emptyPortfolio = statusSlices.every((slice) => slice.value === 0);

  return (
    <section className="grid min-w-0 gap-4 xl:grid-cols-3">
      <ChartFrame title="İlan durumları" description="Kayıtlı profesyonel ilan statüleri." testId="chart-agent-status">
        {emptyPortfolio
          ? <ChartMessage title="İlan yok" text={`Yayındaki ilan: ${countText(listing.publiclyVisible)}.`} />
          : (
            <>
              <DonutChart center={countText(listing.total)} unit="İlan" slices={statusSlices} />
              <p className="mt-3 text-sm text-[#4B5563]">Yayındaki ilan: {countText(listing.publiclyVisible)}. Ayrı bir ilan durumu değildir.</p>
            </>
          )}
      </ChartFrame>
      <ChartFrame title="Satılık ve kiralık" description="listingTypes dağılımı." testId="chart-agent-listing-types">
        {typeRows.every((row) => row.count === 0)
          ? <ChartMessage title="İlan türü yok" text="Satılık veya kiralık profesyonel ilan bulunmuyor." />
          : <CountBarChart rows={typeRows} seriesName="İlan" color={adminPalette.info} yWidth={120} />}
      </ChartFrame>
      <ChartFrame title="Emlak türleri" description="propertyTypes dağılımı." testId="chart-agent-property-types">
        {propertyRows.every((row) => row.count === 0)
          ? <ChartMessage title="Emlak türü yok" text="Bu profilde silinmemiş profesyonel ilan yok." />
          : <CountBarChart rows={propertyRows} seriesName="İlan" color={adminPalette.analytic} yWidth={132} />}
      </ChartFrame>
    </section>
  );
}

function companyRows(profile: AdminAgent): Array<[string, string]> {
  return [
    ['Firma adı', profile.companyName],
    ['Firma e-postası', textOrBlank(profile.email)],
    ['Firma telefonu', textOrBlank(profile.phone)],
    ['Vergi numarası', textOrBlank(profile.taxNumber)],
    ['Şehir', textOrBlank(profile.city)],
    ['İlçe', textOrBlank(profile.district)],
    ['Açık adres', textOrBlank(profile.address)],
    ['Açıklama', textOrBlank(profile.description)],
    ['Kayıt tarihi', formatUtcDate(profile.createdAt)],
    ['Güncellenme tarihi', formatUtcDate(profile.updatedAt)],
  ];
}

function userRows(profile: AdminAgent): Array<[string, string]> {
  return [
    ['Ad soyad', personName(profile.user)],
    ['Kullanıcı e-postası', profile.user.email],
    ['Telefon', textOrBlank(profile.user.phone)],
    ['Rol', roleLabels[profile.user.role]],
    ['Hesap durumu', profile.user.isActive ? 'Aktif' : 'Pasif'],
    ['Kullanıcı oluşturulma tarihi', formatUtcDate(profile.user.createdAt)],
  ];
}

function Facts({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return (
    <section className="surface min-w-0 p-5">
      <h3 className="font-display text-xl font-bold">{title}</h3>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-[#4B5563]">{label}</dt>
            <dd className="mt-1 break-words font-semibold text-[#1F2933]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Links({ profile }: { profile: AdminAgent }) {
  const userId = profile.userId;
  const applications = profile.approvedApplications;

  return (
    <section className="surface grid min-w-0 gap-3 p-5 sm:grid-cols-2">
      <h3 className="font-display text-xl font-bold sm:col-span-2">İlişkili ekranlar</h3>
      <Link className="font-semibold text-primary" href={`/admin/kullanicilar/${userId}`}>Bağlı kullanıcı</Link>
      <Link className="font-semibold text-primary" href={`/admin/ilanlar?agentUserId=${userId}`} data-testid="link-agent-properties">
        Profesyonel ilan portföyü
      </Link>
      <Link className="font-semibold text-primary" href={`/admin/basvurular?userId=${applications.userId}&status=APPROVED`}>
        Onaylanmış başvurular ({countText(applications.total)})
      </Link>
      <Link className="font-semibold text-primary" href={`/admin/audit-logs?entityType=AGENT_PROFILE&entityId=${profile.id}`}>
        Tüm yönetim kayıtları
      </Link>
      <p className="text-sm text-[#4B5563] sm:col-span-2">
        Onaylı başvuru sayısı filtrelenmiş listedir. Başvuru ile profil arasında doğrudan kayıt bağlantısı kurulmaz.
      </p>
    </section>
  );
}

function Timeline({ profile }: { profile: AdminAgent }) {
  const events = profile.managementEvents.items;
  const total = profile.managementEvents.total;

  return (
    <section className="surface min-w-0 p-5" aria-labelledby="agent-management-events">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="agent-management-events" className="font-display text-xl font-bold">Yönetim geçmişi</h3>
        {total > events.length && (
          <Link href={`/admin/audit-logs?entityType=AGENT_PROFILE&entityId=${profile.id}`} className="text-sm font-bold text-primary">
            Tüm kayıtları görüntüle
          </Link>
        )}
      </div>
      <p className="mt-1 text-sm text-[#4B5563]">
        {total === 0
          ? 'Bu profil için yönetim kaydı yok.'
          : events.length < total
            ? `Son ${events.length} kayıt gösteriliyor. Toplam ${countText(total)}.`
            : `${countText(total)} kayıt listeleniyor.`}
      </p>
      <ol className="mt-4 grid gap-3">
        {events.map((event) => <TimelineItem key={event.id} event={event} />)}
      </ol>
    </section>
  );
}

function TimelineItem({ event }: { event: AuditLog }) {
  const previous = booleanMeta(event.metadata, 'previousIsActive');
  const next = booleanMeta(event.metadata, 'nextIsActive');
  const reason = reasonText(event.metadata);
  const title = event.action === 'AGENT_PROFILE_ACTIVATED'
    ? 'Profil yeniden aktifleştirildi'
    : event.action === 'AGENT_PROFILE_DEACTIVATED'
      ? 'Profil askıya alındı'
      : event.action;

  return (
    <li className="min-w-0 rounded-xl bg-[#f7f6f1] p-3">
      <p className="font-semibold text-[#1F2933]">{title}</p>
      <p className="mt-1 text-sm text-[#4B5563]">{formatUtcDate(event.createdAt)}</p>
      {previous !== null && next !== null && (
        <p className="mt-1 text-sm">Önceki durum: {previous ? 'Aktif' : 'Askıda'} · Yeni durum: {next ? 'Aktif' : 'Askıda'}</p>
      )}
      <p className="mt-1 break-words text-sm">{reason ? `Gerekçe: ${reason}` : 'Bu kayıtta gerekçe yok.'}</p>
      <p className="mt-1 break-all text-xs text-[#4B5563]">İşlemi yapan: {event.actorUserId}</p>
    </li>
  );
}
