import type {
  AgentDocumentType,
  ConstructionStatus,
  DeveloperProfileType,
  ModerationStatus,
  ProfessionalApplicationType,
  ProjectAmenity,
  ProjectStatus,
  ProjectType,
  ProjectVisibilityReason,
  Role,
} from '@/types/api';

export const roleLabel: Record<Role, string> = {
  USER: 'Bireysel Kullanıcı',
  AGENT: 'Emlak Danışmanı',
  ADMIN: 'Yönetici',
  CONTRACTOR: 'Müteahhit',
  CONSTRUCTION_COMPANY: 'İnşaat Firması',
};

export const applicationTypeLabel: Record<ProfessionalApplicationType, string> = {
  AGENT: 'Emlakçı',
  CONTRACTOR: 'Müteahhit',
  CONSTRUCTION_COMPANY: 'İnşaat Firması',
};

export const applicationTypes: ProfessionalApplicationType[] = [
  'AGENT',
  'CONTRACTOR',
  'CONSTRUCTION_COMPANY',
];

export const developerTypeLabel: Record<DeveloperProfileType, string> = {
  CONTRACTOR: 'Müteahhit',
  CONSTRUCTION_COMPANY: 'İnşaat Firması',
};

export const developerTypes: DeveloperProfileType[] = [
  'CONTRACTOR',
  'CONSTRUCTION_COMPANY',
];

export const documentTypeLabel: Record<AgentDocumentType, string> = {
  TAX_CERTIFICATE: 'Vergi levhası',
  AUTHORIZATION_CERTIFICATE: 'Yetki belgesi',
  CONTRACTOR_AUTHORIZATION_CERTIFICATE: 'Müteahhitlik yetki belgesi',
  SIGNATURE_CIRCULAR: 'İmza sirküleri',
};

export const projectStatusLabel: Record<ProjectStatus, string> = {
  DRAFT: 'Taslak',
  ACTIVE: 'Yayında',
  INACTIVE: 'Pasif',
};

export const constructionStatusLabel: Record<ConstructionStatus, string> = {
  PLANNED: 'Planlanan',
  UNDER_CONSTRUCTION: 'İnşaat sürüyor',
  COMPLETED: 'Tamamlandı',
};

export const projectTypeLabel: Record<ProjectType, string> = {
  RESIDENTIAL_PROJECT: 'Konut projesi',
  RESIDENCE: 'Rezidans',
  VILLA_PROJECT: 'Villa projesi',
  MIXED_USE: 'Karma proje',
};

export const amenityLabel: Record<ProjectAmenity, string> = {
  OPEN_PARKING: 'Açık otopark',
  CLOSED_PARKING: 'Kapalı otopark',
  SECURITY: 'Güvenlik',
  SWIMMING_POOL: 'Yüzme havuzu',
  GYM: 'Spor salonu',
  PLAYGROUND: 'Çocuk oyun alanı',
  GREEN_AREA: 'Yeşil alan',
  ELEVATOR: 'Asansör',
  SOCIAL_FACILITY: 'Sosyal tesis',
  WALKING_TRACK: 'Yürüyüş parkuru',
};

/** "2027-12-31" or an ISO timestamp → "31.12.2027" (calendar date, no time zone shift). */
export function formatDayDate(value: string | null | undefined) {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  return match ? `${match[3]}.${match[2]}.${match[1]}` : '—';
}

export const moderationLabel: Record<ModerationStatus, string> = {
  ALLOWED: 'Yayına izinli',
  BLOCKED: 'Yayın engelli',
};

export const projectVisibilityLabel: Record<ProjectVisibilityReason, string> = {
  PROJECT_DELETED: 'Proje silinmiş.',
  PROJECT_DRAFT: 'Proje taslak durumunda.',
  PROJECT_INACTIVE: 'Proje sahibi tarafından pasife alınmış.',
  MODERATION_BLOCKED: 'Admin yayın engeli bulunuyor.',
  DEVELOPER_PROFILE_SUSPENDED: 'Müteahhit / firma profili askıda.',
  DEVELOPER_ACCOUNT_INACTIVE: 'Müteahhit / firma kullanıcı hesabı pasif.',
};

/** Firm name, or the applicant's own name for a contractor. */
export function applicantTitle(item: {
  companyName: string | null;
  authorizedFirstName?: string;
  authorizedLastName?: string;
}) {
  const company = item.companyName?.trim();

  if (company) return company;

  const person = [item.authorizedFirstName, item.authorizedLastName]
    .filter((part) => part && part.trim())
    .join(' ');

  return person || 'Ad belirtilmemiş';
}
