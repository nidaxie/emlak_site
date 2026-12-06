import { useEffect, useState } from 'react';
import { Building2, Home } from 'lucide-react';
import { ApiRequestError, fileUrl, request } from '@/lib/api-client';
import { area, labels } from '@/components/market-ui';
import type { PropertyStatus, PropertyType } from '@/types/api';

const propertyTypes: PropertyType[] = [
  'APARTMENT',
  'HOUSE',
  'VILLA',
  'LAND',
  'WORKPLACE',
];

export const agentPropertyTypes = propertyTypes;

export const storedStatusLabel: Record<PropertyStatus, string> = {
  ACTIVE: 'Aktif',
  INACTIVE: 'Pasif',
  SOLD: 'Satıldı',
  RENTED: 'Kiralandı',
  DRAFT: 'Taslak',
};

export const transitions: Record<PropertyStatus, PropertyStatus[]> = {
  ACTIVE: ['INACTIVE', 'SOLD', 'RENTED'],
  INACTIVE: ['ACTIVE'],
  SOLD: ['ACTIVE'],
  RENTED: ['ACTIVE'],
  DRAFT: [],
};

export function actionLabel(status: PropertyStatus) {
  if (status === 'ACTIVE') return 'Yayına al';
  if (status === 'INACTIVE') return 'Pasife al';
  if (status === 'SOLD') return 'Satıldı olarak işaretle';
  return 'Kiralandı olarak işaretle';
}

export function actionEffect(status: PropertyStatus, blocked: boolean) {
  const blockNote = blocked
    ? ' Yönetici yayın engeli kalkmaz; ilan herkese açık görünmez.'
    : '';
  if (status === 'ACTIVE') {
    return `İlanın kayıtlı durumu yayına alınır.${blockNote || ' Yayın engeli yoksa ilan herkese açık görünebilir.'}`;
  }
  if (status === 'INACTIVE') {
    return `İlan pasif duruma alınır ve yayından kalkar.${blockNote}`;
  }
  if (status === 'SOLD') {
    return `İlan satıldı olarak işaretlenir ve yayından kalkar.${blockNote}`;
  }
  return `İlan kiralandı olarak işaretlenir ve yayından kalkar.${blockNote}`;
}

export type Publication =
  | 'live'
  | 'blocked'
  | 'inactive'
  | 'sold'
  | 'rented'
  | 'draft'
  | 'hidden';

export function publicationOf(
  property: {
    status: PropertyStatus;
    moderationStatus?: 'ALLOWED' | 'BLOCKED';
  },
  profileActive: boolean,
  accountActive: boolean,
): Publication {
  if (property.moderationStatus === 'BLOCKED') return 'blocked';
  if (property.status === 'DRAFT') return 'draft';
  if (property.status === 'INACTIVE') return 'inactive';
  if (property.status === 'SOLD') return 'sold';
  if (property.status === 'RENTED') return 'rented';
  if (
    property.status === 'ACTIVE' &&
    property.moderationStatus === 'ALLOWED' &&
    profileActive &&
    accountActive
  ) {
    return 'live';
  }
  return 'hidden';
}

export const publicationLabel: Record<Publication, string> = {
  live: 'Yayında',
  blocked: 'Yayın Engeli',
  inactive: 'Pasif',
  sold: 'Satıldı',
  rented: 'Kiralandı',
  draft: 'Taslak',
  hidden: 'Yayında değil',
};

export const publicationTone: Record<Publication, { background: string; color: string }> = {
  live: { background: '#E5F6EE', color: '#176B45' },
  inactive: { background: '#F3F4F6', color: '#4B5563' },
  sold: { background: '#F3EEF8', color: '#6B4FA0' },
  rented: { background: '#E8F0FA', color: '#2F5F9E' },
  draft: { background: '#F3F4F6', color: '#4B5563' },
  blocked: { background: '#FDECEC', color: '#9B2C2C' },
  hidden: { background: '#F3F4F6', color: '#4B5563' },
};

export function listingFacts(property: {
  listingType: string | null;
  propertyType: string | null;
  rooms: number | null;
  livingRooms: number | null;
  grossAreaM2: string | null;
}) {
  if (!property.listingType || !property.propertyType) return 'Bilgiler eksik';
  const rooms =
    property.propertyType === 'LAND' || property.rooms === null
      ? ''
      : ` · ${property.rooms}+${property.livingRooms ?? 0}`;
  const size = property.grossAreaM2 ? ` · ${area(property.grossAreaM2)} m²` : '';
  return `${labels[property.listingType]} · ${labels[property.propertyType]}${rooms}${size}`;
}

export function showError(error: unknown) {
  if (error instanceof TypeError) return 'API sunucusuna bağlanılamadı.';
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 403) return 'Bu işlem için yetkiniz yok.';
    if (error.status === 404) return 'İlan bulunamadı.';
    if (error.status === 409) return error.message;
    if (error.status >= 500) return 'Sunucu isteği tamamlayamadı. Tekrar deneyin.';
    return error.message;
  }
  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function isOwnedFilePath(path: string) {
  return path.includes('/me/files/');
}

export function useOwnedImage(path: string | null | undefined) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!path) {
      setSrc(null);
      setFailed(false);
      setLoading(false);
      return;
    }
    if (!isOwnedFilePath(path)) {
      setSrc(fileUrl(path));
      setFailed(false);
      setLoading(false);
      return;
    }
    let objectUrl = '';
    let cancelled = false;
    setSrc(null);
    setFailed(false);
    setLoading(true);
    const requestPath = path.startsWith('/api/v1')
      ? path.slice('/api/v1'.length)
      : path;
    request<Blob>(requestPath, {}, { auth: true })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  return { src, failed, loading, fail: () => setFailed(true) };
}

export function ListingCover({
  url,
  title,
  className,
}: {
  url?: string | null;
  title: string;
  className: string;
}) {
  const image = useOwnedImage(url);
  return (
    <div className={`overflow-hidden bg-muted ${className}`}>
      {image.src && !image.failed ? (
        <img
          src={image.src}
          alt=""
          onError={image.fail}
          className="h-full w-full object-cover"
        />
      ) : image.loading ? (
        <div className="h-full w-full" aria-busy="true" aria-label="Kapak görseli yükleniyor" />
      ) : (
        <div
          className="grid h-full w-full place-items-center text-primary"
          role="img"
          aria-label={`${title} için görsel yok`}
        >
          <Home size={16} strokeWidth={1.6} />
        </div>
      )}
    </div>
  );
}

export function ProfileMark({ url, alt }: { url?: string | null; alt: string }) {
  const image = useOwnedImage(url);
  return (
    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-muted">
      {image.src && !image.failed ? (
        <img src={image.src} alt={alt} onError={image.fail} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center text-primary" role="img" aria-label={alt}>
          <Building2 size={16} />
        </div>
      )}
    </div>
  );
}
