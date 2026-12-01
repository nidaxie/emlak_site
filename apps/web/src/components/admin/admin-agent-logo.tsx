import { useEffect, useState } from 'react';
import { InitialsAvatar } from '@/components/admin/admin-charts';
import { adminPalette } from '@/components/admin/palette';
import { useAdminAgentLogo } from '@/hooks/use-api';

function companyInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toLocaleUpperCase('tr-TR');
  }

  if (parts[0]) {
    return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  }

  return '·';
}

export function AdminAgentLogo({
  agentId,
  fileId,
  companyName,
  size = 'md',
}: {
  agentId: string;
  fileId: string | null;
  companyName: string;
  size?: 'md' | 'lg';
}) {
  const logo = useAdminAgentLogo(agentId, fileId);
  const [src, setSrc] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const box = size === 'lg' ? 'h-20 w-20' : 'h-12 w-12';

  useEffect(() => {
    if (!logo.data) {
      setSrc(null);
      setBroken(false);
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(logo.data);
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
  }, [logo.data]);

  if (!fileId || logo.isError || broken) {
    return (
      <InitialsAvatar
        initials={companyInitials(companyName)}
        tone={adminPalette.brand}
        size={size === 'lg' ? 'lg' : 'md'}
      />
    );
  }

  if (!src) {
    return <span className={`${box} skeleton shrink-0 rounded-2xl`} aria-hidden />;
  }

  return (
    <span className={`${box} grid shrink-0 place-items-center overflow-hidden rounded-2xl bg-[#f4f3ed]`}>
      <img
        src={src}
        alt={`${companyName} logosu`}
        data-testid="img-admin-agent-logo"
        className="max-h-full max-w-full object-contain"
      />
    </span>
  );
}
