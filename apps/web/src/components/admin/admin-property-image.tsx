import { useEffect, useState } from 'react';
import { Home } from 'lucide-react';
import { useAdminPropertyFile } from '@/hooks/use-api';
import { ApiRequestError } from '@/lib/api-client';

export function AdminPropertyImage({
  propertyId,
  fileId,
  alt,
  className,
  testId,
}: {
  propertyId: string;
  fileId: string | null;
  alt: string;
  className: string;
  testId: string;
}) {
  const file = useAdminPropertyFile(propertyId, fileId);
  const [src, setSrc] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (!file.data) {
      setSrc(null);
      setBroken(false);
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(file.data);
    const image = new Image();

    image.onload = () => {
      if (cancelled) {
        URL.revokeObjectURL(objectUrl);
        return;
      }

      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        setBroken(false);
        setSrc(objectUrl);
        return;
      }

      URL.revokeObjectURL(objectUrl);
      setSrc(null);
      setBroken(true);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);

      if (!cancelled) {
        setSrc(null);
        setBroken(true);
      }
    };
    image.src = objectUrl;

    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file.data, propertyId, fileId]);

  if (!fileId || file.isError || broken) {
    const status = file.error instanceof ApiRequestError ? file.error.status : 0;
    const label = !fileId
      ? 'Kapak fotoğrafı yok'
      : status === 403
        ? 'Fotoğrafa erişim reddedildi'
        : status === 404
          ? 'Fotoğraf bulunamadı'
          : 'Fotoğraf görüntülenemedi';

    return (
      <span
        className={`${className} grid place-items-center bg-[#f4f3ed] text-[#9CA3AF]`}
        data-testid={`${testId}-placeholder`}
        role="img"
        aria-label={label}
      >
        <Home size={18} aria-hidden />
      </span>
    );
  }

  if (!src) {
    return <span className={`${className} skeleton`} aria-hidden />;
  }

  return (
    <img
      src={src}
      alt={alt}
      data-testid={testId}
      className={`${className} object-cover`}
    />
  );
}
