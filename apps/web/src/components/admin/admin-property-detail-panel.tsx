import { useEffect, useRef, useState } from 'react';
import { adminLocationRows } from '@/components/location/admin-location-facts';
import { Link, useLocation, useRoute } from 'wouter';
import { adminReturnHref } from '@/components/admin/admin-list-memory';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { personName } from '@/components/admin/admin-charts';
import { PropertyActionDialog } from '@/components/admin/admin-property-dialog';
import { AdminPropertyImage } from '@/components/admin/admin-property-image';
import {
  eventReason,
  listingTypeLabel,
  managementActionLabel,
  metaString,
  propertyStatusLabel,
  propertyTypeLabel,
  reasonLabel,
} from '@/components/admin/admin-property-copy';
import { formatUtcDate } from '@/components/admin/utc-range';
import { developerTypeLabel } from '@/components/admin/professional-labels';
import { area, EmptyState, ErrorState, money } from '@/components/market-ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { invalidateAdminPropertySurfaces, useAdminProperty } from '@/hooks/use-api';
import { useToast } from '@/hooks/use-toast';
import { ApiRequestError } from '@/lib/api-client';
import { adminPropertiesApi } from '@/services/api';
import type { AdminPropertyDetail, AdminPropertyModerationResult, HeatingType } from '@/types/api';

const heatingLabel: Record<HeatingType, string> = {
  COMBI: 'Kombi',
  CENTRAL: 'Merkezi',
  FLOOR_HEATING: 'Yerden ısıtma',
  STOVE: 'Soba',
  NONE: 'Yok',
  OTHER: 'Diğer',
};

function showError(error: unknown) {
  if (error instanceof TypeError) return 'API sunucusuna bağlanılamadı.';
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 403) return 'Bu alana erişim reddedildi.';
    if (error.status === 404) return 'İlan bulunamadı.';
    if (error.status === 409) return error.message;
    if (error.status >= 500) return 'Sunucu isteği tamamlayamadı. Tekrar deneyin.';
    return error.message;
  }
  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function named(person: { firstName?: string | null; lastName?: string | null } | null | undefined) {
  return personName({ firstName: person?.firstName ?? null, lastName: person?.lastName ?? null });
}

function text(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') return 'Belirtilmemiş';
  return String(value);
}

export function AdminPropertyDetailPanel() {
  const [, params] = useRoute('/admin/ilanlar/:id');
  const id = params?.id ?? '';
  const property = useAdminProperty(id);
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [selected, setSelected] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [dialog, setDialog] = useState<'block' | 'unblock' | 'delete' | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setSelected(0);
    setLightbox(false);
  }, [id]);

  useEffect(() => {
    if (!dialog) return undefined;
    return () => {
      triggerRef.current?.focus();
    };
  }, [dialog]);

  const action = useMutation({
    mutationFn: async (input: { kind: 'block' | 'unblock' | 'delete'; reason: string }) => {
      if (input.kind === 'delete') return adminPropertiesApi.deleteProperty(id, input.reason);
      return adminPropertiesApi.moderateProperty(id, {
        moderationStatus: input.kind === 'block' ? 'BLOCKED' : 'ALLOWED',
        reason: input.reason,
      });
    },
    onSuccess: (result, input) => {
      invalidateAdminPropertySurfaces(qc, id);
      setReason('');
      setActionError('');
      setDialog(null);
      if (input.kind === 'delete') {
        toast({ title: 'İlan silindi.' });
        setLocation('/admin/ilanlar');
        return;
      }
      const live = 'publiclyVisible' in result && (result as AdminPropertyModerationResult).publiclyVisible;
      const textValue = input.kind === 'block'
        ? 'Yayın engellendi.'
        : live
          ? 'Yayın engeli kaldırıldı. İlan yeniden yayına alındı.'
          : 'Yayın engeli kaldırıldı.';
      setMessage(textValue);
      toast({ title: textValue });
    },
    onError: (error) => setActionError(showError(error)),
  });

  if (property.isLoading && !property.data) {
    return <div className="surface p-6"><div className="skeleton h-64" /></div>;
  }
  if (property.error && !property.data) {
    const missing = property.error instanceof ApiRequestError && property.error.status === 404;
    return missing
      ? <EmptyState title="İlan bulunamadı" text="Bu kimlikle kayıtlı bir ilan yok." href={adminReturnHref('properties', '/admin/ilanlar')} action="İlan listesine dön" />
      : <ErrorState retry={() => { void property.refetch(); }} message={showError(property.error)} />;
  }
  if (!property.data) return null;
  const item = property.data;
  const images = item.images ?? [];
  const current = images[selected] ?? null;
  const blocked = item.moderationStatus === 'BLOCKED';
  const trimmed = reason.trim();
  const residential = item.propertyType !== 'LAND';

  const confirm = () => {
    if (!dialog || action.isPending || trimmed.length < 3 || trimmed.length > 500) return;
    setActionError('');
    action.mutate({ kind: dialog, reason: trimmed });
  };

  return (
    <div className="grid min-w-0 gap-4">
      <Link href={adminReturnHref('properties', '/admin/ilanlar')} className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-primary">
        <ArrowLeft size={15} /> İlan listesine dön
      </Link>
      <header className="surface grid min-w-0 gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">{item.sellerType === 'AGENT' ? 'Profesyonel ilan' : item.sellerType === 'DEVELOPER' ? 'Müteahhit / firma ilanı' : 'Bireysel ilan'}</p>
          <h2 className="mt-1 break-words font-display text-3xl font-extrabold text-[#1F2933]">{item.title?.trim() || 'Başlık yok'}</h2>
          <p className="mt-1 break-all text-xs text-[#4B5563]">İlan kimliği: {item.id}</p>
          <p className="mt-2 text-sm text-[#4B5563]">Oluşturulma: {formatUtcDate(item.createdAt)}</p>
        </div>
        <div className="grid min-w-0 gap-2">
          <div className="flex flex-wrap gap-2">
            <Pill>{propertyStatusLabel[item.status]}</Pill>
            <Pill>{blocked ? 'Yayın engellendi' : 'Engel yok'}</Pill>
            <Pill>{item.publiclyVisible ? 'Yayında' : 'Yayında değil'}</Pill>
            {item.deletedAt && <Pill>Silinmiş</Pill>}
          </div>
          {!item.deletedAt && (
            <button
              ref={triggerRef}
              type="button"
              className="h-11 rounded-xl bg-primary px-4 text-sm font-bold text-white"
              data-testid="button-admin-property-moderate"
              onClick={() => { setActionError(''); setReason(''); setDialog(blocked ? 'unblock' : 'block'); }}
            >
              {blocked ? 'Yayın engelini kaldır' : 'Yayını engelle'}
            </button>
          )}
          {!item.deletedAt && (
            <button
              type="button"
              className="h-11 rounded-xl border border-destructive/40 px-4 text-sm font-bold text-destructive"
              data-testid="button-admin-delete-property"
              onClick={() => { setActionError(''); setReason(''); setDialog('delete'); }}
            >
              İlanı sil
            </button>
          )}
        </div>
      </header>
      {message && <p role="status" className="text-sm font-semibold text-primary" data-testid="text-admin-prop-message">{message}</p>}
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          <Gallery
            property={item}
            images={images}
            selected={selected}
            currentId={current?.id ?? null}
            onSelect={setSelected}
            onOpen={() => setLightbox(true)}
          />
          <section className="surface grid min-w-0 gap-4 p-5">
            <h3 className="font-display text-xl font-bold">İlan bilgileri</h3>
            <p className="text-2xl font-extrabold text-primary">{money(item.price)} · {item.listingType ? listingTypeLabel[item.listingType] : 'Tür yok'}</p>
            <p className="whitespace-pre-line text-sm leading-6 text-[#4B5563]">{item.description}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Fact label="Emlak türü" value={item.propertyType ? propertyTypeLabel[item.propertyType] : 'Belirtilmemiş'} />
              <Fact label="Brüt alan" value={`${area(item.grossAreaM2)} m²`} />
              <Fact label="Net alan" value={item.netAreaM2 ? `${area(item.netAreaM2)} m²` : 'Belirtilmemiş'} />
              {residential && <Fact label="Oda" value={item.rooms == null ? 'Belirtilmemiş' : `${item.rooms}+${item.livingRooms ?? 0}`} />}
              {residential && <Fact label="Isınma" value={item.heatingType ? heatingLabel[item.heatingType] : 'Belirtilmemiş'} />}
              {residential && <Fact label="Bina yaşı" value={text(item.buildingAge)} />}
              {residential && <Fact label="Kat" value={text(item.floor)} />}
              {residential && <Fact label="Kat sayısı" value={text(item.totalFloors)} />}
              {residential && <Fact label="Eşyalı" value={item.isFurnished ? 'Evet' : 'Hayır'} />}
              {residential && <Fact label="Balkon" value={item.hasBalcony ? 'Var' : 'Yok'} />}
              {residential && <Fact label="Asansör" value={item.hasElevator ? 'Var' : 'Yok'} />}
              {residential && <Fact label="Otopark" value={item.hasParking ? 'Var' : 'Yok'} />}
              {residential && <Fact label="Site" value={item.inSite ? 'Evet' : 'Hayır'} />}
              <Fact label="Şehir" value={text(item.city)} />
              <Fact label="İlçe" value={text(item.district)} />
              <Fact label="Mahalle" value={text(item.neighborhood)} />
              <Fact label="Adres" value={text(item.address)} />
              {adminLocationRows(item).map(([label, value]) => <Fact key={label} label={label} value={value} />)}
              <Fact label="Güncellenme" value={formatUtcDate(item.updatedAt)} />
              {item.deletedAt && <Fact label="Silinme" value={formatUtcDate(item.deletedAt)} />}
              <Fact label="Favori kaydı" value={text(item.favoriteCount)} />
            </div>
          </section>
          <Timeline property={item} />
        </div>
        <aside className="grid min-w-0 content-start gap-4">
          <OwnerCard property={item} />
          <ModerationCard property={item} />
        </aside>
      </div>
      {current && (
        <Dialog open={lightbox} onOpenChange={setLightbox}>
          <DialogContent className="max-w-4xl" aria-describedby="admin-lightbox-description">
            <DialogTitle>{item.title}</DialogTitle>
            <DialogDescription id="admin-lightbox-description">
              {selected + 1} / {images.length}
            </DialogDescription>
            <AdminPropertyImage
              propertyId={item.id}
              fileId={current.fileId}
              alt={`${item.title} fotoğraf ${selected + 1}`}
              className="max-h-[70vh] w-full rounded-xl"
              testId="img-admin-property-lightbox"
            />
            <div className="flex items-center justify-between">
              <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border" aria-label="Önceki fotoğraf" disabled={selected === 0} onClick={() => setSelected((value) => Math.max(0, value - 1))}>
                <ChevronLeft size={18} />
              </button>
              <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border" aria-label="Sonraki fotoğraf" disabled={selected >= images.length - 1} onClick={() => setSelected((value) => Math.min(images.length - 1, value + 1))}>
                <ChevronRight size={18} />
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {dialog && (
        <PropertyActionDialog
          open
          pending={action.isPending}
          title={dialog === 'block' ? 'İlanın Yayınını Engelle' : dialog === 'unblock' ? 'Yayın Engelini Kaldır' : 'İlanı Sil'}
          description={dialog === 'block'
            ? 'Bu işlem ilanı public erişime kapatır. İlanın mevcut kendi durumu değiştirilmez. İlan sahibi ilanı düzenleyebilir ancak admin yayın engelini kendi başına kaldıramaz.'
            : dialog === 'unblock'
              ? 'Bu işlem yalnızca admin yayın engelini kaldırır. İlanın kendi durumu, ilan sahibinin hesap durumu ve varsa emlakçı profil durumu değiştirilmez. İlan ancak mevcut tüm yayın koşullarını karşılıyorsa yeniden görünür olur.'
              : 'Bu işlem ilanı soft-delete yapar ve public erişimi kapatır. Bu ekrandan geri yükleme yoktur.'}
          facts={[
            { label: 'İlan', value: item.title },
            { label: 'İlan durumu', value: propertyStatusLabel[item.status] },
            { label: 'Moderasyon', value: blocked ? 'Yayın engellendi' : 'Engel yok' },
            { label: 'Yayın', value: item.publiclyVisible ? 'Yayında' : 'Yayında değil' },
          ]}
          confirmLabel={dialog === 'block' ? 'Yayını engelle' : dialog === 'unblock' ? 'Yayın engelini kaldır' : 'İlanı sil'}
          confirmClassName={`h-10 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-40 ${dialog === 'delete' ? 'bg-destructive' : 'bg-primary'}`}
          reason={reason}
          error={actionError}
          onReason={setReason}
          onConfirm={confirm}
          onOpenChange={(open) => { if (!open) setDialog(null); }}
        />
      )}
    </div>
  );
}

function Gallery({
  property,
  images,
  selected,
  currentId,
  onSelect,
  onOpen,
}: {
  property: AdminPropertyDetail;
  images: AdminPropertyDetail['images'];
  selected: number;
  currentId: string | null;
  onSelect: (index: number) => void;
  onOpen: () => void;
}) {
  const current = images[selected];
  return (
    <section className="surface min-w-0 p-4" data-testid="section-admin-property-images">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-display text-xl font-bold">Fotoğraflar</h3>
        <p className="text-sm text-[#4B5563]">{images.length} fotoğraf</p>
      </div>
      {current ? (
        <>
          <button type="button" className="block w-full" onClick={onOpen} aria-label="Fotoğrafı büyüt">
            <AdminPropertyImage
              propertyId={property.id}
              fileId={current.fileId}
              alt={`${property.title} fotoğraf ${selected + 1}`}
              className="aspect-[4/3] w-full rounded-xl"
              testId="img-admin-property-main"
            />
          </button>
          <div className="mt-3 flex items-center justify-between">
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border" aria-label="Önceki fotoğraf" disabled={selected === 0} onClick={() => onSelect(Math.max(0, selected - 1))}>
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm text-[#4B5563]">{selected + 1} / {images.length}{current.isCover ? ' · Kapak' : ''}</span>
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border" aria-label="Sonraki fotoğraf" disabled={selected >= images.length - 1} onClick={() => onSelect(Math.min(images.length - 1, selected + 1))}>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
            {images.map((image, index) => (
              <button key={image.id} type="button" className={`overflow-hidden rounded-lg border ${image.id === currentId ? 'border-primary' : 'border-transparent'}`} aria-label={`${index + 1}. fotoğraf`} onClick={() => onSelect(index)}>
                <AdminPropertyImage propertyId={property.id} fileId={image.fileId} alt="" className="aspect-[4/3] w-full" testId={`img-admin-property-thumb-${image.id}`} />
              </button>
            ))}
          </div>
        </>
      ) : <p className="text-sm text-[#4B5563]">Bu ilana ait canlı fotoğraf bulunmuyor.</p>}
    </section>
  );
}

function OwnerCard({ property }: { property: AdminPropertyDetail }) {
  if (property.sellerType === 'DEVELOPER' && property.developer) {
    const developer = property.developer;
    return (
      <section className="surface grid gap-2 p-4" data-testid="card-admin-property-developer">
        <h3 className="font-display text-lg font-bold">İlan sahibi</h3>
        <p className="break-words font-semibold">{developer.displayName}</p>
        <p className="text-sm text-[#4B5563]">{developerTypeLabel[developer.profileType]} · {developer.isActive ? 'Profil aktif' : 'Profil askıda'}</p>
        <p className="break-words text-sm">{named(developer.user)} · {developer.user.isActive ? 'Hesap aktif' : 'Hesap pasif'}</p>
        {developer.user.email && <p className="break-words text-sm text-[#4B5563]">Kullanıcı: {developer.user.email}</p>}
        {property.project && (
          <p className="break-words text-sm text-[#4B5563]">
            Bağlı proje: {property.project.deleted
              ? `${property.project.name ?? 'Adsız proje'} (silinmiş)`
              : <Link className="font-semibold text-primary" href={`/admin/projeler/${property.project.id}`}>{property.project.name ?? 'Adsız proje'}</Link>}
          </p>
        )}
        <Link className="text-sm font-semibold text-primary" href={`/admin/muteahhitler/${developer.id}`}>Müteahhit / firma detayı</Link>
        <Link className="text-sm font-semibold text-primary" href={`/admin/kullanicilar/${developer.user.id}`}>Bağlı kullanıcı</Link>
        <Link className="text-sm font-semibold text-primary" href={`/admin/ilanlar?developerProfileId=${developer.id}`}>Diğer ilanları</Link>
      </section>
    );
  }

  if (property.sellerType === 'AGENT' && property.agent) {
    const agent = property.agent;
    return (
      <section className="surface grid gap-2 p-4">
        <h3 className="font-display text-lg font-bold">İlan sahibi</h3>
        <p className="break-words font-semibold">{agent.companyName}</p>
        <p className="text-sm text-[#4B5563]">Profesyonel · {agent.isActive ? 'Profil aktif' : 'Profil askıda'}</p>
        <p className="break-words text-sm">{named(agent.user)} · {agent.user.isActive ? 'Hesap aktif' : 'Hesap pasif'}</p>
        <p className="break-words text-sm text-[#4B5563]">Firma: {agent.email} · {agent.phone}</p>
        <p className="break-words text-sm text-[#4B5563]">Kullanıcı: {agent.user.email}</p>
        <Link className="text-sm font-semibold text-primary" href={`/admin/emlakcilar/${agent.id}`}>Emlakçı detayı</Link>
        <Link className="text-sm font-semibold text-primary" href={`/admin/kullanicilar/${agent.user.id}`}>Bağlı kullanıcı</Link>
        <Link className="text-sm font-semibold text-primary" href={`/admin/ilanlar?agentUserId=${agent.user.id}`}>Emlakçının diğer ilanları</Link>
      </section>
    );
  }
  return (
    <section className="surface grid gap-2 p-4">
      <h3 className="font-display text-lg font-bold">İlan sahibi</h3>
      <p className="font-semibold">{named(property.owner)}</p>
      <p className="text-sm text-[#4B5563]">Bireysel · {property.owner?.isActive ? 'Hesap aktif' : 'Hesap pasif'}</p>
      <p className="break-words text-sm">{property.owner?.email ?? 'E-posta belirtilmemiş'}</p>
      {property.owner && <Link className="text-sm font-semibold text-primary" href={`/admin/kullanicilar/${property.owner.id}`}>Kullanıcı detayı</Link>}
      {property.owner && <Link className="text-sm font-semibold text-primary" href={`/admin/ilanlar?ownerUserId=${property.owner.id}`}>Diğer ilanları</Link>}
    </section>
  );
}

function ModerationCard({ property }: { property: AdminPropertyDetail }) {
  const reasons = property.visibilityReasons ?? [];
  return (
    <section className={`surface grid gap-2 p-4 ${property.moderationStatus === 'BLOCKED' ? 'ring-1 ring-red-200' : ''}`}>
      <h3 className="font-display text-lg font-bold">Moderasyon</h3>
      <p className="flex items-center gap-2 text-sm font-semibold">
        {property.publiclyVisible ? <Eye size={15} aria-hidden /> : <EyeOff size={15} aria-hidden />}
        {property.publiclyVisible ? 'Yayında' : 'Yayında değil'}
      </p>
      <p className="text-sm">{property.moderationStatus === 'BLOCKED' ? 'Yayın engellendi' : 'Engel yok'}</p>
      {reasons.length > 0 ? (
        <ul className="grid gap-1 text-sm text-[#4B5563]">
          {reasons.map((reason) => <li key={reason}>{reasonLabel(reason)}</li>)}
        </ul>
      ) : <p className="text-sm text-[#4B5563]">Yayını kapatan bir neden yok.</p>}
      <p className="text-sm text-[#4B5563]">Son moderasyon: {property.moderatedAt ? formatUtcDate(property.moderatedAt) : 'Kayıt yok'}</p>
      <p className="break-words text-sm text-[#4B5563]">Gerekçe: {property.moderationReason?.trim() || (property.moderatedAt ? 'Bu kayıtta gerekçe bulunmuyor.' : 'Bu ilanda moderasyon işlemi yok.')}</p>
      <p className="break-all text-xs text-[#4B5563]">İşlemi yapan: {property.moderatedById ?? 'Belirtilmemiş'}</p>
      <Link className="text-sm font-semibold text-primary" href={`/admin/audit-logs?entityType=PROPERTY&entityId=${property.id}&includeRelated=true`}>İşlem kayıtları</Link>
    </section>
  );
}

function Timeline({ property }: { property: AdminPropertyDetail }) {
  const events = property.managementEvents;
  return (
    <section className="surface grid gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-xl font-bold">Yönetim geçmişi</h3>
        {events && events.total > events.items.length && (
          <Link className="text-sm font-semibold text-primary" href={`/admin/audit-logs?entityType=PROPERTY&entityId=${property.id}&includeRelated=true`}>
            Tüm kayıtlar ({events.total})
          </Link>
        )}
      </div>
      {events && events.items.length > 0 ? (
        <ol className="grid gap-3">
          {events.items.map((event) => {
            const imageEvent = event.action === 'PROPERTY_IMAGE_DELETED_BY_ADMIN';
            const previous = metaString(event, 'previousModerationStatus');
            const next = metaString(event, 'nextModerationStatus');
            return (
              <li key={event.id} className="border-l-2 border-border pl-3">
                <p className="font-semibold">{managementActionLabel[event.action] ?? event.action}</p>
                <p className="text-xs text-[#4B5563]">{formatUtcDate(event.createdAt)} · {event.actorUserId ?? 'Aktör belirtilmemiş'}</p>
                {!imageEvent && (previous || next) && (
                  <p className="text-sm text-[#4B5563]">{previous ?? '—'} → {next ?? '—'}</p>
                )}
                <p className="text-sm">{eventReason(event)}</p>
              </li>
            );
          })}
        </ol>
      ) : <p className="text-sm text-[#4B5563]">Bu ilan için yönetim kaydı yok.</p>}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <p className="min-w-0">
      <span className="block text-xs font-semibold uppercase tracking-wide text-[#9CA3AF]">{label}</span>
      <span className="break-words text-sm font-semibold text-[#1F2933]">{value}</span>
    </p>
  );
}

function Pill({ children }: { children: string }) {
  return <span className="rounded-full bg-[#f4f3ed] px-2.5 py-1 text-xs font-semibold text-[#1F2933]">{children}</span>;
}
