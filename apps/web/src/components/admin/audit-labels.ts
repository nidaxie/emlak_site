import type { LucideIcon } from 'lucide-react';
import {
  Building2,
  FileCheck2,
  HardHat,
  FileUp,
  FileX2,
  ImageOff,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { labels } from '@/components/market-ui';
import { adminPalette } from '@/components/admin/palette';
import { roleLabel } from '@/components/admin/professional-labels';
import type {
  AdminAuditChange,
  AdminAuditEntry,
  AuditAction,
  AuditModule,
} from '@/types/api';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const auditActions: AuditAction[] = [
  'USER_ACTIVATED',
  'USER_DEACTIVATED',
  'AGENT_PROFILE_ACTIVATED',
  'AGENT_PROFILE_DEACTIVATED',
  'AGENT_APPLICATION_APPROVED',
  'AGENT_APPLICATION_REJECTED',
  'AGENT_DOCUMENT_UPLOADED',
  'AGENT_DOCUMENT_REPLACED',
  'PROPERTY_MODERATION_BLOCKED',
  'PROPERTY_MODERATION_ALLOWED',
  'PROPERTY_DEACTIVATED_BY_ADMIN',
  'PROPERTY_DELETED_BY_ADMIN',
  'PROPERTY_IMAGE_DELETED_BY_ADMIN',
  'DEVELOPER_PROFILE_CREATED',
  'DEVELOPER_PROFILE_ACTIVATED',
  'DEVELOPER_PROFILE_DEACTIVATED',
  'PROJECT_MODERATION_BLOCKED',
  'PROJECT_MODERATION_ALLOWED',
  'PROJECT_DELETED_BY_ADMIN',
  'NEIGHBORHOOD_ANALYSIS_RECOMPUTED',
];

const actionCopy: Record<
  AuditAction,
  { label: string; icon: LucideIcon; tone: string }
> = {
  USER_ACTIVATED: {
    label: 'Kullanıcı aktifleştirildi',
    icon: UserCheck,
    tone: adminPalette.positive,
  },
  USER_DEACTIVATED: {
    label: 'Kullanıcı pasife alındı',
    icon: UserX,
    tone: adminPalette.neutralText,
  },
  AGENT_PROFILE_ACTIVATED: {
    label: 'Emlakçı profili aktifleştirildi',
    icon: Building2,
    tone: adminPalette.positive,
  },
  AGENT_PROFILE_DEACTIVATED: {
    label: 'Emlakçı profili askıya alındı',
    icon: Building2,
    tone: adminPalette.pending,
  },
  AGENT_APPLICATION_APPROVED: {
    label: 'Başvuru onaylandı',
    icon: FileCheck2,
    tone: adminPalette.positive,
  },
  AGENT_APPLICATION_REJECTED: {
    label: 'Başvuru reddedildi',
    icon: FileX2,
    tone: adminPalette.danger,
  },
  AGENT_DOCUMENT_UPLOADED: {
    label: 'Belge yüklendi',
    icon: FileUp,
    tone: adminPalette.info,
  },
  AGENT_DOCUMENT_REPLACED: {
    label: 'Belge değiştirildi',
    icon: FileUp,
    tone: adminPalette.info,
  },
  PROPERTY_MODERATION_BLOCKED: {
    label: 'İlan yayını engellendi',
    icon: ShieldOff,
    tone: adminPalette.danger,
  },
  PROPERTY_MODERATION_ALLOWED: {
    label: 'Yayın engeli kaldırıldı',
    icon: ShieldCheck,
    tone: adminPalette.positive,
  },
  PROPERTY_DEACTIVATED_BY_ADMIN: {
    label: 'İlan yönetici tarafından pasife alındı',
    icon: ShieldOff,
    tone: adminPalette.neutralText,
  },
  PROPERTY_DELETED_BY_ADMIN: {
    label: 'İlan silindi',
    icon: Trash2,
    tone: adminPalette.danger,
  },
  PROPERTY_IMAGE_DELETED_BY_ADMIN: {
    label: 'İlan görseli silindi',
    icon: ImageOff,
    tone: adminPalette.analytic,
  },
  DEVELOPER_PROFILE_CREATED: {
    label: 'Müteahhit / firma profili oluşturuldu',
    icon: HardHat,
    tone: adminPalette.positive,
  },
  DEVELOPER_PROFILE_ACTIVATED: {
    label: 'Müteahhit / firma profili aktifleştirildi',
    icon: HardHat,
    tone: adminPalette.positive,
  },
  DEVELOPER_PROFILE_DEACTIVATED: {
    label: 'Müteahhit / firma profili askıya alındı',
    icon: HardHat,
    tone: adminPalette.pending,
  },
  PROJECT_MODERATION_BLOCKED: {
    label: 'Proje yayını engellendi',
    icon: ShieldOff,
    tone: adminPalette.danger,
  },
  PROJECT_MODERATION_ALLOWED: {
    label: 'Proje yayın engeli kaldırıldı',
    icon: ShieldCheck,
    tone: adminPalette.positive,
  },
  PROJECT_DELETED_BY_ADMIN: {
    label: 'Proje silindi',
    icon: Trash2,
    tone: adminPalette.danger,
  },
  NEIGHBORHOOD_ANALYSIS_RECOMPUTED: {
    label: 'Mahalle Endeksi analizi yeniden hesaplandı',
    icon: ShieldCheck,
    tone: adminPalette.positive,
  },
};

const moduleLabels: Record<AuditModule | 'other', string> = {
  USER: 'Kullanıcı',
  AGENT: 'Profesyonel hesap ve başvuru',
  PROPERTY: 'İlan ve proje',
  other: 'Diğer',
};

const entityLabels: Record<string, string> = {
  USER: 'Kullanıcı',
  AGENT_PROFILE: 'Emlakçı',
  AGENT_APPLICATION: 'Başvuru',
  AGENT_APPLICATION_DOCUMENT: 'Belge',
  PROPERTY: 'İlan',
  PROPERTY_IMAGE: 'İlan görseli',
  DEVELOPER_PROFILE: 'Müteahhit / firma',
  PROJECT: 'Konut projesi',
};

const roleLabels = roleLabel;

export function isAuditUuid(value: string) {
  return uuidPattern.test(value);
}

export function isAuditAction(value: string): value is AuditAction {
  return auditActions.includes(value as AuditAction);
}

export function isAuditModule(value: string): value is AuditModule {
  return value === 'USER' || value === 'AGENT' || value === 'PROPERTY';
}

export function auditActionCopy(action: string) {
  if (isAuditAction(action)) {
    return actionCopy[action];
  }

  return {
    label: action,
    icon: ShieldCheck,
    tone: adminPalette.neutral,
  };
}

export function auditModuleLabel(module: string) {
  if (module === 'USER' || module === 'AGENT' || module === 'PROPERTY' || module === 'other') {
    return moduleLabels[module];
  }

  return 'Diğer';
}

export function auditEntityLabel(entityType: string) {
  return entityLabels[entityType] ?? entityType;
}

export function actorName(entry: AdminAuditEntry) {
  if (!entry.actor.found) {
    return 'Aktör kaydı bulunamadı';
  }

  const name = [entry.actor.firstName, entry.actor.lastName]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(' ');

  return name || 'Ad belirtilmemiş';
}

export function actorRole(entry: AdminAuditEntry) {
  if (!entry.actor.found || !entry.actor.role) {
    return null;
  }

  const role = roleLabels[entry.actor.role];
  const active = entry.actor.isActive === false ? 'Pasif hesap' : 'Aktif hesap';

  return `${role} · ${active}`;
}

export function targetName(entry: AdminAuditEntry) {
  if (!entry.target.found && !entry.target.label) {
    return 'Kayıt bulunamadı';
  }

  return entry.target.label || 'Ad belirtilmemiş';
}

export function documentLabel(documentType: string | null) {
  if (!documentType) {
    return null;
  }

  return labels[documentType] || documentType;
}

export function changeLabel(change: AdminAuditChange) {
  return change.field === 'isActive' ? 'Aktiflik' : 'Yayın durumu';
}

export function changeValue(value: string | boolean) {
  if (value === true) {
    return 'Aktif';
  }

  if (value === false) {
    return 'Pasif';
  }

  if (value === 'ALLOWED') {
    return 'Engel yok';
  }

  if (value === 'BLOCKED') {
    return 'Yayın engellendi';
  }

  return value;
}

export function auditHistoryHref(entityType: string, entityId: string) {
  const params = new URLSearchParams({ entityType, entityId });

  if (entityType === 'PROPERTY' || entityType === 'AGENT_APPLICATION') {
    params.set('includeRelated', 'true');
  }

  return `/admin/audit-logs?${params.toString()}`;
}

export function managementHref(entry: AdminAuditEntry) {
  if (entry.entityType === 'USER' && entry.target.found && !entry.target.deleted) {
    return { href: `/admin/kullanicilar/${entry.entityId}`, label: 'Kullanıcı kaydını aç' };
  }

  if (entry.entityType === 'AGENT_PROFILE' && entry.target.found && !entry.target.deleted) {
    return { href: `/admin/emlakcilar/${entry.entityId}`, label: 'Emlakçı kaydını aç' };
  }

  if (entry.entityType === 'DEVELOPER_PROFILE' && entry.target.found && !entry.target.deleted) {
    return { href: `/admin/muteahhitler/${entry.entityId}`, label: 'Müteahhit / firma kaydını aç' };
  }

  if (entry.entityType === 'PROJECT' && entry.target.found && !entry.target.deleted) {
    return { href: `/admin/projeler/${entry.entityId}`, label: 'Proje kaydını aç' };
  }

  if (entry.entityType === 'AGENT_APPLICATION' && entry.target.found && !entry.target.deleted) {
    return { href: `/admin/basvurular/${entry.entityId}`, label: 'Başvuru kaydını aç' };
  }

  if (
    entry.entityType === 'AGENT_APPLICATION_DOCUMENT'
    && entry.target.application?.found
  ) {
    return {
      href: `/admin/basvurular/${entry.target.application.id}`,
      label: 'İlgili başvuruyu aç',
    };
  }

  const property = entry.entityType === 'PROPERTY'
    ? { id: entry.entityId, found: entry.target.found, deleted: entry.target.deleted }
    : entry.target.property;

  if (property?.found && !property.deleted) {
    return { href: `/admin/ilanlar/${property.id}`, label: 'İlan kaydını aç' };
  }

  return null;
}
