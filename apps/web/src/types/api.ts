/**
 * Standalone API contract for a separate frontend.
 * Dates are ISO strings. Money, area, and coordinates are decimal strings.
 * This file does not import the backend.
 */

export type Role = 'USER' | 'AGENT' | 'ADMIN';

export type ApplicationStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';

export type ListingType = 'SALE' | 'RENT';

export type PropertyType =
  'APARTMENT' | 'HOUSE' | 'VILLA' | 'LAND' | 'WORKPLACE';

export type PropertyStatus = 'ACTIVE' | 'INACTIVE' | 'SOLD' | 'RENTED' | 'DRAFT';

export type HeatingType =
  'COMBI' | 'CENTRAL' | 'FLOOR_HEATING' | 'STOVE' | 'NONE' | 'OTHER';

export type Currency = 'TRY';

export type PropertySellerType = 'INDIVIDUAL' | 'AGENT';

export type FileVisibility = 'PUBLIC' | 'PRIVATE';

export type FileCategory =
  | 'AGENT_LOGO'
  | 'AGENT_COVER'
  | 'AGENT_TAX_DOCUMENT'
  | 'AGENT_AUTHORIZATION_DOCUMENT'
  | 'PROPERTY_IMAGE';

export type AgentDocumentType = 'TAX_CERTIFICATE' | 'AUTHORIZATION_CERTIFICATE';

export type AuditAction =
  | 'AGENT_APPLICATION_APPROVED'
  | 'AGENT_APPLICATION_REJECTED'
  | 'USER_ACTIVATED'
  | 'USER_DEACTIVATED'
  | 'AGENT_PROFILE_ACTIVATED'
  | 'AGENT_PROFILE_DEACTIVATED'
  | 'PROPERTY_DEACTIVATED_BY_ADMIN'
  | 'PROPERTY_DELETED_BY_ADMIN'
  | 'PROPERTY_MODERATION_BLOCKED'
  | 'PROPERTY_MODERATION_ALLOWED'
  | 'AGENT_DOCUMENT_UPLOADED'
  | 'AGENT_DOCUMENT_REPLACED'
  | 'PROPERTY_IMAGE_DELETED_BY_ADMIN';

export type PropertySort = 'newest' | 'oldest' | 'price_asc' | 'price_desc';

export interface ApiError {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: string;
  path: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export interface PageQuery {
  page?: number;
  limit?: number;
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
  accessToken: string;
}

export type RefreshResponse = LoginResponse;

export interface LogoutResponse {
  ok: true;
}

export type UserProfile = AuthUser;

export interface UpdateUserProfileRequest {
  firstName?: string;
  lastName?: string;
  phone?: string;
}

export interface City {
  id: string;
  name: string;
  code: string | null;
}

export interface District {
  id: string;
  cityId: string;
  name: string;
}

export interface Neighborhood {
  id: string;
  districtId: string;
  name: string;
}

export interface AgentCardSummary {
  slug: string;
  companyName: string;
}

export interface AgentDetailSummary extends AgentCardSummary {
  phone: string;
  logoUrl: string | null;
}

export interface PropertyImage {
  id: string;
  url: string;
  sortOrder: number;
  isCover: boolean;
}

export interface PropertyCard {
  id: string;
  title: string;
  description: string;
  listingType: ListingType;
  propertyType: PropertyType;
  status: PropertyStatus;
  price: string;
  currency: Currency;
  grossAreaM2: string;
  netAreaM2: string | null;
  rooms: number;
  livingRooms: number;
  buildingAge: number | null;
  floor: number | null;
  totalFloors: number | null;
  heatingType: HeatingType | null;
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  city: string;
  district: string;
  neighborhood: string;
  address: string;
  latitude: string | null;
  longitude: string | null;
  isFurnished: boolean;
  hasBalcony: boolean;
  hasElevator: boolean;
  hasParking: boolean;
  inSite: boolean;
  createdAt: string;
  coverImageUrl: string | null;
  isFavorite: boolean;
  sellerType: PropertySellerType;
  sellerName: string;
  agent: AgentCardSummary | null;
}

export interface PropertyDetail extends Omit<PropertyCard, 'agent'> {
  images: PropertyImage[];
  sellerDisplayName: string;
  agent: AgentDetailSummary | null;
}

export interface PublicPropertyListQuery extends PageQuery {
  search?: string;
  listingType?: ListingType;
  propertyType?: PropertyType;
  city?: string;
  district?: string;
  neighborhood?: string;
  minPrice?: string;
  maxPrice?: string;
  rooms?: number;
  livingRooms?: number;
  minArea?: string;
  maxArea?: string;
  sort?: PropertySort;
}

export type AgentPropertyListQuery = PublicPropertyListQuery;

export type FavoriteListResponse = PaginatedResponse<PropertyCard>;

export interface FavoriteMutationResponse {
  propertyId: string;
  createdAt: string;
}

export interface FavoriteRemovalResponse {
  propertyId: string;
}

export interface PropertyRecord {
  id: string;
  sellerType: PropertySellerType;
  agentProfileId: string | null;
  title: string;
  description: string;
  listingType: ListingType;
  propertyType: PropertyType;
  status: PropertyStatus;
  price: string;
  currency: Currency;
  grossAreaM2: string;
  netAreaM2: string | null;
  rooms: number;
  livingRooms: number;
  buildingAge: number | null;
  floor: number | null;
  totalFloors: number | null;
  heatingType: HeatingType | null;
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  city: string;
  district: string;
  neighborhood: string;
  address: string;
  latitude: string | null;
  longitude: string | null;
  isFurnished: boolean;
  hasBalcony: boolean;
  hasElevator: boolean;
  hasParking: boolean;
  inSite: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  moderationStatus?: 'ALLOWED' | 'BLOCKED';
  moderationReason?: string | null;
  moderatedAt?: string | null;
  images?: PropertyImage[];
}

export interface AgentPropertyListItem extends PropertyRecord {
  coverImageUrl: string | null;
}

export interface OwnerPropertyDetail extends PropertyRecord {
  images: PropertyImage[];
}

export interface UserPropertyRecord
  extends Omit<PropertyRecord, 'sellerType' | 'agentProfileId'> {
  sellerType: 'INDIVIDUAL';
  agentProfileId: null;
  coverImageUrl?: string | null;
}

export interface UserPropertyDetail extends UserPropertyRecord {
  images: PropertyImage[];
}

export interface UpdateUserPropertyStatusRequest {
  status: 'ACTIVE' | 'INACTIVE';
}

export interface CreatePropertyRequest {
  title: string;
  description: string;
  listingType: ListingType;
  propertyType: PropertyType;
  price: string;
  grossAreaM2: string;
  netAreaM2?: string;
  rooms: number;
  livingRooms: number;
  buildingAge?: number;
  floor?: number;
  totalFloors?: number;
  heatingType?: HeatingType;
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  address: string;
  latitude?: string;
  longitude?: string;
  isFurnished?: boolean;
  hasBalcony?: boolean;
  hasElevator?: boolean;
  hasParking?: boolean;
  inSite?: boolean;
}

export type UpdatePropertyRequest = Partial<CreatePropertyRequest>;

export interface UpdatePropertyStatusRequest {
  status: PropertyStatus;
}

export interface DeletePropertyResponse {
  id: string;
  deletedAt: string;
}

export interface MyPropertyListQuery extends PageQuery {
  status?: PropertyStatus;
  search?: string;
  listingType?: ListingType;
  propertyType?: PropertyType;
  city?: string;
  moderationStatus?: 'ALLOWED' | 'BLOCKED';
  publiclyVisible?: 'true' | 'false';
  sort?: 'newest' | 'oldest' | 'price_asc' | 'price_desc';
}

export interface AgentPortfolioQuery {
  createdFrom?: string;
  createdTo?: string;
  bucket?: 'day' | 'month';
}

export interface UserPortfolioSummary {
  total: number;
  publiclyVisible: number;
  inactive: number;
  sold: number;
  rented: number;
  blocked: number;
  draft: number;
}

export interface AgentPortfolioSummary {
  total: number;
  publiclyVisible: number;
  inactive: number;
  sold: number;
  rented: number;
  blocked: number;
  draft: number;
  created: {
    from: string;
    to: string;
    bucket: 'day' | 'month';
    total: number;
    points: Array<{ bucketStart: string; count: number }>;
  } | null;
}

export interface UploadedPropertyImage extends PropertyImage {
  createdAt: string;
}

export interface PropertyImageOrderRequest {
  imageIds: string[];
}

export interface PropertyImageOrderResponse {
  imageIds: string[];
}

export interface PropertyCoverResponse {
  id: string;
  isCover: true;
}

export interface DeletedPropertyImageResponse {
  id: string;
}

export interface PublicAgentStatistics {
  published: number;
  sold: number;
  rented: number;
  portfolio: number;
}

export type PublicAgentSort = 'newest' | 'name_asc' | 'name_desc' | 'listings';

export interface PublicAgentListQuery extends PageQuery {
  search?: string;
  city?: string;
  district?: string;
  sort?: PublicAgentSort;
}

export interface PublicAgentCard {
  id: string;
  slug: string;
  companyName: string;
  logoUrl: string | null;
  coverUrl: string | null;
  city: string;
  district: string;
  summary: string | null;
}

export interface AgentPublicProfile {
  slug: string;
  companyName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  description: string | null;
  logoUrl: string | null;
  id?: string;
  coverUrl?: string | null;
  showcaseDescription?: string | null;
  address?: string;
  showWhatsapp?: boolean;
  createdAt?: string;
  statistics?: PublicAgentStatistics;
}

export interface AgentProfile extends AgentPublicProfile {
  id: string;
  taxNumber: string;
  address: string;
  showcaseDescription: string | null;
  showWhatsapp: boolean;
  coverUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateAgentProfileRequest {
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  description?: string;
  showcaseDescription?: string;
  showWhatsapp?: boolean;
}

export interface AgentLogoResponse {
  logoUrl: string;
}

export interface AgentCoverResponse {
  coverUrl: string | null;
}

export interface OwnedShowcaseItem {
  propertyId: string;
  sortOrder: number;
  publiclyVisible: boolean;
  title: string;
  status: PropertyStatus;
  moderationStatus: 'ALLOWED' | 'BLOCKED';
}

export interface OwnedShowcaseResponse {
  items: OwnedShowcaseItem[];
}

export interface AgentApplication {
  id: string;
  status: ApplicationStatus;
  companyName: string;
  authorizedFirstName: string;
  authorizedLastName: string;
  phone: string;
  email: string;
  taxNumber: string;
  city: string;
  district: string;
  address: string;
  description: string | null;
  rejectionReason: string | null;
  reviewedAt: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAgentApplicationRequest {
  companyName: string;
  authorizedFirstName: string;
  authorizedLastName: string;
  phone: string;
  email: string;
  taxNumber: string;
  city: string;
  district: string;
  address: string;
  description?: string;
}

export type UpdateAgentApplicationRequest =
  Partial<CreateAgentApplicationRequest>;

export interface AgentApplicationDocument {
  id: string;
  documentType: AgentDocumentType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface UploadedAgentDocument {
  id: string;
  documentType: AgentDocumentType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface UploadAgentDocumentFields {
  documentType: AgentDocumentType;
}

export interface ActiveStatusRequest {
  isActive: boolean;
}

export interface AgentProfileStatusRequest {
  isActive: boolean;
  reason: string;
}

export interface ActiveStatusResponse {
  id: string;
  isActive: boolean;
}

export interface ModerationReasonRequest {
  reason: string;
}

export interface AdminUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export interface AdminListingCounts {
  total: number;
  active: number;
  inactive: number;
  sold: number;
  rented: number;
  draft: number;
  publiclyVisible: number;
}

export interface AdminUserListItem extends AdminUser {
  individualListingCount: number;
  agentListingCount: number;
  agentProfile: {
    id: string;
    companyName: string;
    isActive: boolean;
  } | null;
}

export interface AdminUserApplicationPreview {
  id: string;
  companyName: string;
  status: ApplicationStatus;
  createdAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface AdminUserDetail extends AdminUser {
  updatedAt: string;
  agentProfile: {
    id: string;
    slug: string;
    companyName: string;
    isActive: boolean;
    city: string;
    district: string;
  } | null;
  individualListings: AdminListingCounts;
  agentListings: AdminListingCounts | null;
  applications: {
    items: AdminUserApplicationPreview[];
    total: number;
  };
  managementEvents: PaginatedResponse<AuditLog>;
}

export interface AdminUserListQuery extends PageQuery {
  role?: Role;
  isActive?: 'true' | 'false';
  email?: string;
  createdFrom?: string;
  createdTo?: string;
}

export interface AdminUserRoleCount {
  total: number;
  active: number;
  inactive: number;
}

export interface AdminUserRegistrationPoint {
  bucketStart: string;
  count: number;
}

export interface AdminUserSummaryQuery {
  createdFrom?: string;
  createdTo?: string;
  bucket?: 'day' | 'month';
}

export interface AdminUserSummary {
  total: number;
  active: number;
  inactive: number;
  roles: {
    USER: AdminUserRoleCount;
    AGENT: AdminUserRoleCount;
    ADMIN: AdminUserRoleCount;
  };
  registrations: {
    from: string;
    to: string;
    bucket: 'day' | 'month';
    total: number;
    points: AdminUserRegistrationPoint[];
  } | null;
}

export interface AdminAgentLogo {
  fileId: string;
  url: string;
}

export interface AdminAgentListItem {
  id: string;
  slug: string;
  companyName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  isActive: boolean;
  createdAt: string;
  user: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: Role;
    isActive: boolean;
  };
  logo: AdminAgentLogo | null;
  listingSummary: AdminListingCounts;
}

export interface AdminAgentListingSummary extends AdminListingCounts {
  listingTypes: Record<ListingType, number>;
  propertyTypes: Record<PropertyType, number>;
}

export interface AdminAgentApprovedApplications {
  userId: string;
  status: 'APPROVED';
  total: number;
  listPath: string;
}

export interface AdminAgent extends AgentProfile {
  userId: string;
  user: AdminUser;
  logo: AdminAgentLogo | null;
  listingSummary: AdminAgentListingSummary;
  approvedApplications: AdminAgentApprovedApplications;
  propertiesPath: string;
  managementEvents: PaginatedResponse<AuditLog>;
}

export interface AdminAgentListQuery extends PageQuery {
  search?: string;
  isActive?: 'true' | 'false';
  userIsActive?: 'true' | 'false';
  companyName?: string;
  city?: string;
  district?: string;
  userId?: string;
  createdFrom?: string;
  createdTo?: string;
}

export interface AdminAgentSummaryQuery {
  createdFrom?: string;
  createdTo?: string;
  bucket?: 'day' | 'month';
}

export interface AdminAgentProfileAccountCounts {
  activeProfileActiveAccount: number;
  activeProfileInactiveAccount: number;
  suspendedProfileActiveAccount: number;
  suspendedProfileInactiveAccount: number;
}

export interface AdminAgentCityCount {
  city: string;
  count: number;
}

export interface AdminAgentSummary {
  total: number;
  active: number;
  suspended: number;
  publiclyVisible: number;
  accountStatuses: {
    active: number;
    inactive: number;
  };
  profileAccounts: AdminAgentProfileAccountCounts;
  listingSummary: AdminListingCounts;
  cities: {
    basis: 'stored-city-name';
    items: AdminAgentCityCount[];
    otherCount: number;
    blankCount: number;
    distinctCount: number;
  };
  created: {
    from: string;
    to: string;
    bucket: 'day' | 'month';
    total: number;
    points: AdminUserRegistrationPoint[];
  } | null;
}

export interface ApplicationDocumentCompletion {
  requiredCount: number;
  completedCount: number;
  isComplete: boolean;
  missingTypes: Array<'TAX_CERTIFICATE' | 'AUTHORIZATION_CERTIFICATE'>;
}

export interface ApplicationReviewerSummary {
  id: string;
  firstName: string | null;
  lastName: string | null;
}

export interface ApplicationProfileLink {
  id: string;
  slug: string;
  companyName: string;
  isActive: boolean;
}

export interface AdminAgentApplicationListItem {
  id: string;
  status: ApplicationStatus;
  companyName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  createdAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  documentCompletion: ApplicationDocumentCompletion;
  user: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: Role;
    isActive: boolean;
  };
  reviewedBy: ApplicationReviewerSummary | null;
}

export interface AdminAgentApplication extends AgentApplication {
  userId: string;
  reviewedById: string | null;
  user: AdminUser;
  documentCompletion: ApplicationDocumentCompletion;
  reviewedBy: ApplicationReviewerSummary | null;
  agentProfile: ApplicationProfileLink | null;
}

export interface AdminAgentApplicationListQuery extends PageQuery {
  search?: string;
  status?: ApplicationStatus;
  submitted?: boolean;
  city?: string;
  district?: string;
  userId?: string;
  createdFrom?: string;
  createdTo?: string;
}

export interface AdminAgentApplicationSummaryQuery {
  createdFrom?: string;
  createdTo?: string;
  bucket?: 'day' | 'month';
}

export interface AdminAgentApplicationSummary {
  total: number;
  statuses: {
    DRAFT: number;
    PENDING: number;
    APPROVED: number;
    REJECTED: number;
  };
  oldestPending: {
    id: string;
    submittedAt: string;
    waitingMs: number;
  } | null;
  created: {
    from: string;
    to: string;
    bucket: 'day' | 'month';
    total: number;
    points: AdminUserRegistrationPoint[];
  } | null;
}

export interface AgentApplicationApproval {
  application: {
    id: string;
    status: ApplicationStatus;
    userId: string;
    reviewedById: string | null;
    reviewedAt: string;
    companyName: string;
  };
  profile: {
    id: string;
    userId: string;
    slug: string;
    companyName: string;
    isActive: boolean;
  };
  user: {
    id: string;
    role: Role;
  };
}

export interface AgentApplicationRejection {
  id: string;
  status: ApplicationStatus;
  userId: string;
  companyName: string;
  rejectionReason: string;
  reviewedById: string | null;
  reviewedAt: string;
}

export interface AdminPropertyListAgent {
  id: string;
  slug: string;
  companyName: string;
  isActive: boolean;
  user: {
    id: string;
    role: Role;
    isActive: boolean;
    firstName?: string | null;
    lastName?: string | null;
  };
}

export interface AdminPropertyDetailAgent {
  id: string;
  slug: string;
  companyName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  isActive: boolean;
  user: {
    id: string;
    email: string;
    role: Role;
    isActive: boolean;
    firstName?: string | null;
    lastName?: string | null;
  };
}

export interface AdminPropertyOwnerSummary {
  id: string;
  role: Role;
  isActive: boolean;
  firstName?: string | null;
  lastName?: string | null;
}

export interface AdminPropertyOwnerDetail extends AdminPropertyOwnerSummary {
  email: string;
}

export type PropertyVisibilityReason =
  | 'PROPERTY_DELETED'
  | 'PROPERTY_DRAFT'
  | 'PROPERTY_INACTIVE'
  | 'PROPERTY_SOLD'
  | 'PROPERTY_RENTED'
  | 'MODERATION_BLOCKED'
  | 'OWNER_ACCOUNT_INACTIVE'
  | 'AGENT_PROFILE_SUSPENDED'
  | 'AGENT_ACCOUNT_INACTIVE';

export interface AdminProperty extends PropertyRecord {
  agent: AdminPropertyListAgent | null;
  owner: AdminPropertyOwnerSummary | null;
  moderationStatus?: 'ALLOWED' | 'BLOCKED';
  publiclyVisible?: boolean;
  visibilityReasons?: PropertyVisibilityReason[];
  coverImage?: { fileId: string; url: string } | null;
  imageCount?: number;
}

export interface AdminPropertyImage extends PropertyImage {
  fileId: string;
  adminUrl: string;
}

export interface AdminPropertyManagementEvent {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminPropertyDetail extends PropertyRecord {
  agent: AdminPropertyDetailAgent | null;
  owner: AdminPropertyOwnerDetail | null;
  images: AdminPropertyImage[];
  moderationStatus?: 'ALLOWED' | 'BLOCKED';
  moderationReason?: string | null;
  moderatedAt?: string | null;
  moderatedById?: string | null;
  publiclyVisible?: boolean;
  visibilityReasons?: PropertyVisibilityReason[];
  coverImage?: { fileId: string; url: string } | null;
  imageCount?: number;
  favoriteCount?: number;
  managementEvents?: {
    items: AdminPropertyManagementEvent[];
    page: number;
    limit: number;
    total: number;
  };
}

export interface AdminPropertyListQuery extends PageQuery {
  search?: string;
  sellerType?: PropertySellerType;
  status?: PropertyStatus;
  moderationStatus?: 'ALLOWED' | 'BLOCKED';
  publiclyVisible?: 'true' | 'false';
  listingType?: ListingType;
  propertyType?: PropertyType;
  city?: string;
  cityId?: string;
  districtId?: string;
  neighborhoodId?: string;
  deleted?: 'true' | 'false';
  ownerUserId?: string;
  agentUserId?: string;
  agentProfileId?: string;
  createdFrom?: string;
  createdTo?: string;
  minPrice?: string;
  maxPrice?: string;
  sort?: 'newest';
}

export interface AdminPropertySummary {
  total: number;
  publiclyVisible: number;
  deleted: number;
  statuses: Record<PropertyStatus, number>;
  moderation: Record<'ALLOWED' | 'BLOCKED', number>;
  sellerTypes: Record<PropertySellerType, number>;
  listingTypes: Record<ListingType, number>;
  propertyTypes: Record<PropertyType, number>;
  statusModeration: Record<
    PropertyStatus,
    { allowed: number; blocked: number }
  >;
  cities: {
    items: Array<{ id: string; name: string; count: number }>;
    otherCount: number;
    blankCount: number;
    distinctCount: number;
  };
  created: {
    from: string;
    to: string;
    bucket: 'day' | 'month';
    total: number;
    points: Array<{ bucketStart: string; count: number }>;
  } | null;
}

export interface AdminPropertyModerationResult {
  id: string;
  status: PropertyStatus;
  moderationStatus: 'ALLOWED' | 'BLOCKED';
  publiclyVisible: boolean;
}

export interface AdminPropertySummaryQuery {
  createdFrom?: string;
  createdTo?: string;
  bucket?: 'day' | 'month';
}

export interface AuditLog {
  id: string;
  actorUserId: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export type AuditModule = 'USER' | 'AGENT' | 'PROPERTY';

export interface AdminAuditActor {
  id: string;
  firstName: string | null;
  lastName: string | null;
  role: 'USER' | 'AGENT' | 'ADMIN' | null;
  isActive: boolean | null;
  found: boolean;
}

export interface AdminAuditPropertyRef {
  id: string;
  title: string | null;
  found: boolean;
  deleted: boolean;
}

export interface AdminAuditApplicationRef {
  id: string;
  companyName: string;
  found: boolean;
}

export interface AdminAuditTarget {
  found: boolean;
  deleted: boolean;
  label: string | null;
  documentType: string | null;
  property: AdminAuditPropertyRef | null;
  application: AdminAuditApplicationRef | null;
}

export interface AdminAuditChange {
  field: 'moderationStatus' | 'isActive';
  previous: string | boolean;
  next: string | boolean;
}

export interface AdminAuditEntry extends AuditLog {
  module: AuditModule | 'other';
  actor: AdminAuditActor;
  target: AdminAuditTarget;
  reason: string | null;
  changes: AdminAuditChange[];
  related: {
    propertyId: string | null;
    applicationId: string | null;
  };
}

export interface AuditLogListQuery extends PageQuery {
  search?: string;
  action?: AuditAction;
  module?: AuditModule;
  actorUserId?: string;
  entityType?: string;
  entityId?: string;
  includeRelated?: boolean;
  reason?: string;
  createdFrom?: string;
  createdTo?: string;
}

export interface AuditSummaryQuery {
  createdFrom?: string;
  createdTo?: string;
  bucket?: 'day' | 'month';
}

export interface AuditSummary {
  total: number;
  today: number;
  last7Days: number;
  modules: Record<AuditModule | 'other', number>;
  actions: Array<{ action: AuditAction; count: number }>;
  actors: {
    items: Array<{
      actorUserId: string;
      firstName: string | null;
      lastName: string | null;
      role: 'USER' | 'AGENT' | 'ADMIN' | null;
      isActive: boolean | null;
      found: boolean;
      count: number;
    }>;
    otherCount: number;
  };
  created: {
    from: string;
    to: string;
    bucket: 'day' | 'month';
    total: number;
    points: Array<{ bucketStart: string; count: number }>;
  } | null;
}

export interface HealthResponse {
  status: 'ok';
  checks: {
    database: 'up';
    postgis: 'up';
  };
}
