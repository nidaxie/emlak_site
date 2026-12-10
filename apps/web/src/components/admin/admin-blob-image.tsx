import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';

/** Shows an image fetched with the admin token (blob), with a safe fallback. */
export function AdminBlobImage({
  blob,
  failed,
  alt,
  className,
  testId,
}: {
  blob: Blob | undefined;
  failed: boolean;
  alt: string;
  className: string;
  testId: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setSrc(null);
      return undefined;
    }

    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  if (failed || (!blob && !src)) {
    return (
      <span
        className={`${className} grid place-items-center bg-[#f4f3ed] text-[#9CA3AF] ${failed ? '' : 'skeleton'}`}
        role="img"
        aria-label={failed ? 'Görsel görüntülenemedi' : 'Görsel yükleniyor'}
        data-testid={`${testId}-placeholder`}
      >
        {failed && <ImageOff size={18} aria-hidden />}
      </span>
    );
  }

  return src ? (
    <img src={src} alt={alt} className={`${className} object-cover`} data-testid={testId} />
  ) : null;
}
