import type {
  AdminPropertyManagementEvent,
  ListingType,
  PropertyStatus,
  PropertyType,
  PropertyVisibilityReason,
} from '@/types/api';

export const propertyStatusLabel: Record<PropertyStatus, string> = {
  ACTIVE: 'Aktif',
  INACTIVE: 'Pasif',
  SOLD: 'Satıldı',
  RENTED: 'Kiralandı',
  DRAFT: 'Taslak',
};

export const propertyTypeLabel: Record<PropertyType, string> = {
  APARTMENT: 'Daire',
  HOUSE: 'Müstakil ev',
  VILLA: 'Villa',
  LAND: 'Arsa',
  WORKPLACE: 'İş yeri',
};

export const listingTypeLabel: Record<ListingType, string> = {
  SALE: 'Satılık',
  RENT: 'Kiralık',
};

export const visibilityReasonLabel: Record<PropertyVisibilityReason, string> = {
  PROPERTY_INACTIVE: 'İlan sahibi tarafından pasife alınmış.',
  PROPERTY_SOLD: 'İlan satıldı durumunda.',
  PROPERTY_RENTED: 'İlan kiralandı durumunda.',
  MODERATION_BLOCKED: 'Admin yayın engeli bulunuyor.',
  OWNER_ACCOUNT_INACTIVE: 'İlan sahibinin hesabı pasif.',
  AGENT_PROFILE_SUSPENDED: 'Emlakçı profili askıda.',
  AGENT_ACCOUNT_INACTIVE: 'Emlakçı kullanıcı hesabı pasif.',
  DEVELOPER_PROFILE_SUSPENDED: 'Müteahhit / firma profili askıda.',
  DEVELOPER_ACCOUNT_INACTIVE: 'Müteahhit / firma kullanıcı hesabı pasif.',
  PROPERTY_DELETED: 'İlan silinmiş.',
  PROPERTY_DRAFT: 'İlan taslak durumunda.',
};

export function reasonLabel(code: string) {
  if (code in visibilityReasonLabel) {
    return visibilityReasonLabel[code as PropertyVisibilityReason];
  }

  return code;
}

export const managementActionLabel: Record<string, string> = {
  PROPERTY_MODERATION_BLOCKED: 'Yayın engellendi',
  PROPERTY_MODERATION_ALLOWED: 'Yayın engeli kaldırıldı',
  PROPERTY_DELETED_BY_ADMIN: 'İlan silindi',
  PROPERTY_IMAGE_DELETED_BY_ADMIN: 'İlan görseli kaldırıldı',
  PROPERTY_DEACTIVATED_BY_ADMIN: 'Eski admin pasife alma kaydı',
};

export function eventReason(event: AdminPropertyManagementEvent) {
  const reason = event.metadata?.reason;
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    return 'Bu kayıtta gerekçe bulunmuyor.';
  }

  return reason.trim();
}

export function metaString(
  event: AdminPropertyManagementEvent,
  key: string,
) {
  const value = event.metadata?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}
