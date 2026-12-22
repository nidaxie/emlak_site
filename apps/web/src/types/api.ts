/**
 * Standalone API contract for a separate frontend.
 * Dates are ISO strings. Money, area, and coordinates are decimal strings.
 * This file does not import the backend.
 */

export type Role =
  | 'USER'
  | 'AGENT'
  | 'ADMIN'
  | 'CONTRACTOR'
  | 'CONSTRUCTION_COMPANY';

/** Roles that own a developer (contractor / construction company) profile. */
export type DeveloperRole = 'CONTRACTOR' | 'CONSTRUCTION_COMPANY';

export type DeveloperProfileType = 'CONTRACTOR' | 'CONSTRUCTION_COMPANY';

export type ProfessionalApplicationType =
  | 'AGENT'
  | 'CONTRACTOR'
  | 'CONSTRUCTION_COMPANY';

export type ApplicationStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';

export type ListingType = 'SALE' | 'RENT';

export type PropertyType =
  'APARTMENT' | 'HOUSE' | 'VILLA' | 'LAND' | 'WORKPLACE';

export type PropertyStatus = 'ACTIVE' | 'INACTIVE' | 'SOLD' | 'RENTED' | 'DRAFT';

export type HeatingType =
  'COMBI' | 'CENTRAL' | 'FLOOR_HEATING' | 'STOVE' | 'NONE' | 'OTHER';

export type Currency = 'TRY';

export type PropertySellerType = 'INDIVIDUAL' | 'AGENT' | 'DEVELOPER';

/** Public listing filter: DEVELOPER split by profile type. */
export type PublicSellerFilter =
  | 'INDIVIDUAL'
  | 'AGENT'
  | 'CONTRACTOR'
  | 'CONSTRUCTION_COMPANY';

export type FileVisibility = 'PUBLIC' | 'PRIVATE';

export type FileCategory =
  | 'AGENT_LOGO'
  | 'AGENT_COVER'
  | 'AGENT_TAX_DOCUMENT'
  | 'AGENT_AUTHORIZATION_DOCUMENT'
  | 'CONTRACTOR_AUTHORIZATION_DOCUMENT'
  | 'SIGNATURE_CIRCULAR_DOCUMENT'
  | 'PROPERTY_IMAGE'
  | 'DEVELOPER_LOGO'
  | 'DEVELOPER_COVER'
  | 'PROJECT_IMAGE'
  | 'PROJECT_FLOOR_PLAN';

export type AgentDocumentType =
  | 'TAX_CERTIFICATE'
  | 'AUTHORIZATION_CERTIFICATE'
  | 'CONTRACTOR_AUTHORIZATION_CERTIFICATE'
  | 'SIGNATURE_CIRCULAR';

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
  | 'PROPERTY_IMAGE_DELETED_BY_ADMIN'
  | 'DEVELOPER_PROFILE_CREATED'
  | 'DEVELOPER_PROFILE_ACTIVATED'
  | 'DEVELOPER_PROFILE_DEACTIVATED'
  | 'PROJECT_MODERATION_BLOCKED'
  | 'PROJECT_MODERATION_ALLOWED'
  | 'PROJECT_DELETED_BY_ADMIN'
  | 'NEIGHBORHOOD_ANALYSIS_RECOMPUTED';

export type PropertySort = 'newest' | 'oldest' | 'price_asc' | 'price_desc';

export interface ApiError {
  statusCode: number;
  message: string | string[];
  // Stable application code (Paket 1 geocoding/location contract).
  code?: string;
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

export type SettlementType = 'NEIGHBORHOOD' | 'VILLAGE';
export type PostalCodeStatus = 'OFFICIAL' | 'ESTIMATED' | 'DERIVED';

export interface Neighborhood {
  id: string;
  districtId: string;
  name: string;
  settlementType?: SettlementType;
  postalCode?: string | null;
  postalCodeStatus?: PostalCodeStatus | null;
}

// FAZ 5.2A structured address. All fields are optional and additive: legacy
// records keep `addressKind: null` and their free-text `address`. Once a
// record is structured the server generates `address` and the fingerprint;
// public responses omit `addressNote` and `addressFingerprint`.
export type AddressKind = 'BUILDING' | 'UNNUMBERED' | 'PARCEL';

export interface ProjectStructuredAddress {
  addressKind?: AddressKind | null;
  street?: string | null;
  buildingNo?: string | null;
  siteName?: string | null;
  blockName?: string | null;
  postalCode?: string | null;
  addressNote?: string | null;
  cadastralBlock?: string | null;
  parcelNumber?: string | null;
  addressFingerprint?: string | null;
}

export interface PropertyStructuredAddress extends ProjectStructuredAddress {
  buildingName?: string | null;
  // Paket 1: a site with several blocks; makes blockName required.
  siteHasMultipleBlocks?: boolean | null;
}

// Paket 1: location confirmation. Owner/admin responses carry these fields;
// public responses do not. Public latitude/longitude are null unless the
// location is confirmed for the current address (legacy free-text records
// keep showing theirs while LOCATION_PUBLISH_MODE=legacy).
export type LocationStatus = 'UNVERIFIED' | 'GEOCODED' | 'CONFIRMED';
export type LocationSource = 'GEOCODER_CONFIRMED' | 'MANUAL_PIN';
export type GeocodeMatchLevel =
  'BUILDING' | 'STREET' | 'NEIGHBORHOOD' | 'DISTRICT' | 'OTHER';

export interface LocationState {
  locationStatus?: LocationStatus;
  locationSource?: LocationSource | null;
  geocodeProvider?: string | null;
  geocodeMatchLevel?: GeocodeMatchLevel | null;
  geocodeConfidence?: number | null;
  geocodedAt?: string | null;
  locationConfirmedAt?: string | null;
  locationConfirmedForCurrentAddress?: boolean;
}

export type GeoErrorCode =
  | 'GEOCODING_UNAVAILABLE'
  | 'GEOCODING_TIMEOUT'
  | 'GEOCODING_QUOTA_EXCEEDED'
  | 'ADDRESS_NOT_FOUND'
  | 'ADDRESS_AMBIGUOUS'
  | 'ADDRESS_MISMATCH'
  | 'LOCATION_PROVINCE_MISMATCH'
  | 'LOCATION_DISTRICT_MISMATCH'
  | 'INVALID_COORDINATES'
  | 'LOCATION_OUTSIDE_TURKEY'
  | 'LOCATION_VALIDATION_UNAVAILABLE'
  | 'LOCATION_CONFIRMATION_REQUIRED'
  | 'STALE_ADDRESS_FINGERPRINT'
  | 'INVALID_CANDIDATE'
  | 'STRUCTURED_ADDRESS_REQUIRED'
  | 'PROVIDER_RESULT_STORAGE_DISABLED';

export type AddressCheck = 'MATCH' | 'MISMATCH' | 'MISSING' | 'NOT_APPLICABLE';

// Address change sent with a search or a confirmation.
export interface LocationAddressInput extends Omit<
  PropertyStructuredAddress,
  'addressFingerprint'
> {
  cityId?: string;
  districtId?: string;
  neighborhoodId?: string;
  // Listing only (Paket 2): a published listing changes inSite together
  // with its site fields and location.
  inSite?: boolean;
}

export interface GeocodeSearchRequest {
  target: 'property' | 'project';
  id: string;
  address?: LocationAddressInput;
}

export interface GeocodeCandidate {
  // Present only on confirmable (building-level) candidates.
  candidateId: string | null;
  confirmable: boolean;
  latitude: number;
  longitude: number;
  matchLevel: GeocodeMatchLevel;
  confidence: number | null;
  label: string | null;
  checks: {
    province: AddressCheck;
    district: AddressCheck;
    neighborhood: AddressCheck;
    buildingNo: AddressCheck;
  };
}

export interface GeocodeSearchResponse {
  outcome: 'MATCHED' | 'AMBIGUOUS' | 'APPROXIMATE' | 'NOT_FOUND' | 'MISMATCH';
  code: GeoErrorCode | null;
  manualPinRecommended: boolean;
  addressFingerprint: string;
  standardAddress: string;
  // Where to open the map; never a confirmed location by itself.
  mapStart: {
    latitude: number;
    longitude: number;
    matchLevel: GeocodeMatchLevel;
  } | null;
  candidates: GeocodeCandidate[];
  candidateExpiresInSeconds: number;
  // Paket 2: false while provider coordinates may not be stored. Candidates
  // then carry no candidateId and only guide the user's own pin.
  candidateStorage: boolean;
  provider: string;
  attribution: string;
}

export interface GeocodePlace {
  label: string | null;
  resultType: string | null;
  street: string | null;
  housenumber: string | null;
  neighborhood: string | null;
  district: string | null;
  province: string | null;
  postcode: string | null;
  latitude: number;
  longitude: number;
}

export interface GeocodeReverseRequest {
  latitude: number;
  longitude: number;
  cityId?: string;
  districtId?: string;
  neighborhoodId?: string;
}

export interface GeocodeReverseResponse {
  latitude: number;
  longitude: number;
  boundary: 'INSIDE' | 'UNCERTAIN';
  place: GeocodePlace | null;
  checks: {
    province: AddressCheck;
    district: AddressCheck;
    neighborhood: AddressCheck;
  } | null;
  provider: string;
  attribution: string;
}

export interface GeocodeAutocompleteResponse {
  items: GeocodePlace[];
  provider: string;
  attribution: string;
}

// PUT /properties|user-properties|developer-properties|projects/:id/location
// Send either candidateId or latitude + longitude.
export interface UpdateLocationRequest {
  addressFingerprint: string | null;
  candidateId?: string;
  latitude?: number;
  longitude?: number;
  address?: LocationAddressInput;
}

export interface ManualPinCheck {
  boundary: 'INSIDE' | 'UNCERTAIN';
  addressCheck: 'MATCH' | 'PARTIAL' | 'UNVERIFIED';
  neighborhood: 'MATCH' | 'MISMATCH' | 'MISSING' | 'UNVERIFIED';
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
  /** DEVELOPER listings only. */
  sellerProfileType?: DeveloperProfileType;
  developer?: DeveloperCardSummary;
  /** DEVELOPER listings only; null unless the linked project is public. */
  project?: PropertyProjectSummary | null;
}

export interface DeveloperCardSummary {
  slug: string;
  displayName: string;
  profileType: DeveloperProfileType;
}

export interface DeveloperDetailSummary extends DeveloperCardSummary {
  phone: string;
  logoUrl: string | null;
}

export interface PropertyProjectSummary {
  id: string;
  name: string | null;
}

/** GET /properties/:id only: linked-project card fields. */
export interface PropertyDetailProject extends PropertyProjectSummary {
  city?: string | null;
  district?: string | null;
  coverImageUrl?: string | null;
}

export interface PropertyDetail extends Omit<PropertyCard, 'agent' | 'developer' | 'project'> {
  images: PropertyImage[];
  sellerDisplayName: string;
  agent: AgentDetailSummary | null;
  developer?: DeveloperDetailSummary;
  /** DEVELOPER listings only; null unless the linked project is public. */
  project?: PropertyDetailProject | null;
}

export interface PublicPropertyListQuery extends PageQuery {
  search?: string;
  sellerType?: PublicSellerFilter;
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

export interface PropertyRecord
  extends PropertyStructuredAddress, LocationState {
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
  /** Developer listings only (`/developer-properties`). */
  projectId?: string | null;
}

export interface UserPropertyDetail extends UserPropertyRecord {
  images: PropertyImage[];
}

export interface UpdateUserPropertyStatusRequest {
  status: 'ACTIVE' | 'INACTIVE';
}

export interface CreatePropertyRequest extends Omit<
  PropertyStructuredAddress,
  'addressFingerprint'
> {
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
  applicationType: ProfessionalApplicationType;
  status: ApplicationStatus;
  /** Null for CONTRACTOR applications (a person, not a firm). */
  companyName: string | null;
  contractorLicenseNumber: string | null;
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
  /** Owner GET me only: required vs uploaded document counts. */
  documentCompletion?: {
    requiredCount: number;
    completedCount: number;
    isComplete: boolean;
    missingTypes: AgentDocumentType[];
  };
}

export interface CreateAgentApplicationRequest {
  /** Defaults to AGENT. Cannot be changed after creation. */
  applicationType?: ProfessionalApplicationType;
  /** Required for AGENT and CONSTRUCTION_COMPANY; rejected for CONTRACTOR. */
  companyName?: string;
  /** Required for CONTRACTOR and CONSTRUCTION_COMPANY; rejected for AGENT. */
  contractorLicenseNumber?: string;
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

export type UpdateAgentApplicationRequest = Partial<
  Omit<CreateAgentApplicationRequest, 'applicationType'>
>;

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
  developerProfile: ApplicationDeveloperLink | null;
}

export interface AdminUserApplicationPreview {
  id: string;
  applicationType: ProfessionalApplicationType;
  companyName: string | null;
  authorizedFirstName: string;
  authorizedLastName: string;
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
  developerProfile: ApplicationDeveloperLink | null;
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
  roles: Record<Role, AdminUserRoleCount>;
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
  missingTypes: AgentDocumentType[];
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
  applicationType: ProfessionalApplicationType;
  status: ApplicationStatus;
  companyName: string | null;
  authorizedFirstName: string;
  authorizedLastName: string;
  contractorLicenseNumber: string | null;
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
  developerProfile: ApplicationDeveloperLink | null;
}

export interface ApplicationDeveloperLink {
  id: string;
  slug: string;
  profileType: DeveloperProfileType;
  displayName: string;
  isActive: boolean;
}

export interface AdminAgentApplicationListQuery extends PageQuery {
  applicationType?: ProfessionalApplicationType;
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
  applicationType?: ProfessionalApplicationType;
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
  /** Counts per application type (not narrowed by the applicationType query). */
  types: Record<
    ProfessionalApplicationType,
    Record<ApplicationStatus | 'total', number>
  >;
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
    applicationType: ProfessionalApplicationType;
    companyName: string | null;
  };
  /** Agent profile for AGENT, developer profile otherwise. */
  profile: {
    id: string;
    userId: string;
    slug: string;
    companyName?: string;
    displayName?: string;
    profileType?: DeveloperProfileType;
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
  companyName: string | null;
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
  | 'AGENT_ACCOUNT_INACTIVE'
  | 'DEVELOPER_PROFILE_SUSPENDED'
  | 'DEVELOPER_ACCOUNT_INACTIVE';

export interface AdminPropertyDeveloper {
  id: string;
  slug: string;
  displayName: string;
  profileType: DeveloperProfileType;
  isActive: boolean;
  user: {
    id: string;
    role: Role;
    isActive: boolean;
    firstName?: string | null;
    lastName?: string | null;
    email?: string;
  };
}

export interface AdminPropertyProjectLink {
  id: string;
  name: string | null;
  deleted: boolean;
}

export interface AdminProperty extends PropertyRecord {
  agent: AdminPropertyListAgent | null;
  owner: AdminPropertyOwnerSummary | null;
  /** Only on DEVELOPER listings. */
  developer?: AdminPropertyDeveloper;
  project?: AdminPropertyProjectLink | null;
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
  /** Only on DEVELOPER listings. */
  developer?: AdminPropertyDeveloper;
  project?: AdminPropertyProjectLink | null;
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
  developerProfileId?: string;
  developerUserId?: string;
  developerProfileType?: DeveloperProfileType;
  projectId?: string;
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
  role: Role | null;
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
      role: Role | null;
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

// ---------------------------------------------------------------------------
// FAZ 4B.1: contractors, construction companies, and housing projects.
// Owner routes need role CONTRACTOR or CONSTRUCTION_COMPANY.
// ---------------------------------------------------------------------------

export type ProjectStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE';

export type ConstructionStatus = 'PLANNED' | 'UNDER_CONSTRUCTION' | 'COMPLETED';

export type ProjectType =
  | 'RESIDENTIAL_PROJECT'
  | 'RESIDENCE'
  | 'VILLA_PROJECT'
  | 'MIXED_USE';

/** Publisher declaration, not an external analysis. */
export type ProjectAmenity =
  | 'OPEN_PARKING'
  | 'CLOSED_PARKING'
  | 'SECURITY'
  | 'SWIMMING_POOL'
  | 'GYM'
  | 'PLAYGROUND'
  | 'GREEN_AREA'
  | 'ELEVATOR'
  | 'SOCIAL_FACILITY'
  | 'WALKING_TRACK';

export type ModerationStatus = 'ALLOWED' | 'BLOCKED';

export type ProjectVisibilityReason =
  | 'PROJECT_DELETED'
  | 'PROJECT_DRAFT'
  | 'PROJECT_INACTIVE'
  | 'MODERATION_BLOCKED'
  | 'DEVELOPER_PROFILE_SUSPENDED'
  | 'DEVELOPER_ACCOUNT_INACTIVE';

export interface DeveloperProfile {
  id: string;
  profileType: DeveloperProfileType;
  slug: string;
  displayName: string;
  legalName: string;
  phone: string;
  email: string;
  /** Owner and admin only; never in public responses or audit metadata. */
  taxNumber: string;
  contractorLicenseNumber: string;
  city: string;
  district: string;
  address: string;
  description: string | null;
  showcaseDescription: string | null;
  showWhatsapp: boolean;
  isActive: boolean;
  logoUrl: string | null;
  coverUrl: string | null;
  createdAt: string;
  updatedAt: string;
  lockedFields: string[];
}

export interface UpdateDeveloperProfileRequest {
  displayName?: string;
  phone?: string;
  email?: string;
  address?: string;
  description?: string | null;
  showcaseDescription?: string | null;
  showWhatsapp?: boolean;
}

export interface PublicDeveloperCard {
  id: string;
  slug: string;
  profileType: DeveloperProfileType;
  displayName: string;
  logoUrl: string | null;
  coverUrl: string | null;
  city: string;
  district: string;
  summary: string | null;
  activeProjects: number;
}

export interface PublicDeveloperProfile {
  id: string;
  slug: string;
  profileType: DeveloperProfileType;
  displayName: string;
  logoUrl: string | null;
  coverUrl: string | null;
  showcaseDescription: string | null;
  description: string | null;
  city: string;
  district: string;
  address: string;
  phone: string;
  email: string;
  showWhatsapp: boolean;
  createdAt: string;
  statistics: {
    activeProjects: number;
    completedProjects: number;
    publishedProperties: number;
  };
}

export interface PublicDeveloperListQuery extends PageQuery {
  search?: string;
  city?: string;
  district?: string;
  profileType?: DeveloperProfileType;
  sort?: 'newest' | 'name_asc' | 'name_desc';
}

export interface DeveloperShowcase {
  properties: PropertyCard[];
  projects: PublicProjectCard[];
}

export interface ProjectFloorPlan {
  id: string;
  url: string | null;
  sortOrder: number;
}

export interface ProjectUnitType {
  id: string;
  name: string;
  rooms: number;
  livingRooms: number;
  roomLabel: string;
  grossAreaMinM2: string | null;
  grossAreaMaxM2: string | null;
  netAreaMinM2: string | null;
  netAreaMaxM2: string | null;
  totalUnits: number;
  availableUnits: number;
  minPrice: string | null;
  maxPrice: string | null;
  currency: Currency;
  description: string | null;
  sortOrder: number;
  floorPlans: ProjectFloorPlan[];
}

export interface ProjectImage {
  id: string;
  url: string;
  sortOrder: number;
  isCover: boolean;
}

// LocationState fields appear in owner and admin project responses only.

export interface ProjectFields extends ProjectStructuredAddress, LocationState {
  id: string;
  developerProfileId: string;
  name: string | null;
  projectType: ProjectType | null;
  shortDescription: string | null;
  description: string | null;
  cityId: string | null;
  districtId: string | null;
  neighborhoodId: string | null;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  address: string | null;
  latitude: string | null;
  longitude: string | null;
  status: ProjectStatus;
  constructionStatus: ConstructionStatus | null;
  moderationStatus: ModerationStatus;
  moderationReason: string | null;
  moderatedAt: string | null;
  /** YYYY-MM-DD */
  startDate: string | null;
  /** YYYY-MM-DD */
  deliveryDate: string | null;
  blockCount: number | null;
  /** Derived: sum of unit type totals. */
  totalUnits: number;
  /** Derived: lowest unit type minPrice. */
  startingPrice: string | null;
  currency: Currency;
  amenities: ProjectAmenity[];
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface OwnedProject extends ProjectFields {
  images: ProjectImage[];
  unitTypes: ProjectUnitType[];
  propertyCount: number;
  publicationProblems: string[];
  publiclyVisible: boolean;
  visibilityReasons: ProjectVisibilityReason[];
}

export interface OwnedProjectListItem extends ProjectFields {
  coverImageUrl: string | null;
  unitTypeCount: number;
  imageCount: number;
  propertyCount: number;
  publiclyVisible: boolean;
  visibilityReasons: ProjectVisibilityReason[];
}

export interface OwnedProjectListQuery extends PageQuery {
  search?: string;
  status?: ProjectStatus;
  moderationStatus?: ModerationStatus;
  constructionStatus?: ConstructionStatus;
  cityId?: string;
  districtId?: string;
  sort?: 'newest' | 'oldest';
}

export interface OwnedProjectSummary {
  total: number;
  publiclyVisible: number;
  draft: number;
  active: number;
  inactive: number;
  blocked: number;
  construction: Record<ConstructionStatus | 'UNSET', number>;
}

export interface OwnedDeveloperShowcase {
  limit: number;
  properties: Array<{
    propertyId: string;
    sortOrder: number;
    title: string;
    status: PropertyStatus;
    moderationStatus: ModerationStatus;
    publiclyVisible: boolean;
  }>;
  projects: Array<{
    projectId: string;
    sortOrder: number;
    name: string | null;
    status: ProjectStatus;
    moderationStatus: ModerationStatus;
    publiclyVisible: boolean;
  }>;
}

export interface SaveProjectRequest extends Omit<
  ProjectStructuredAddress,
  'addressFingerprint'
> {
  name?: string | null;
  projectType?: ProjectType | null;
  shortDescription?: string | null;
  description?: string | null;
  cityId?: string | null;
  districtId?: string | null;
  neighborhoodId?: string | null;
  address?: string | null;
  latitude?: string | null;
  longitude?: string | null;
  constructionStatus?: ConstructionStatus | null;
  startDate?: string | null;
  deliveryDate?: string | null;
  blockCount?: number | null;
  amenities?: ProjectAmenity[];
}

export interface CreateProjectDraftRequest extends SaveProjectRequest {
  /** Optional idempotency key for retries. */
  clientRequestId?: string;
}

export interface SaveUnitTypeRequest {
  name: string;
  rooms: number;
  livingRooms: number;
  grossAreaMinM2?: string | null;
  grossAreaMaxM2?: string | null;
  netAreaMinM2?: string | null;
  netAreaMaxM2?: string | null;
  totalUnits: number;
  availableUnits: number;
  minPrice?: string | null;
  maxPrice?: string | null;
  description?: string | null;
}

export interface PublicProjectCard {
  id: string;
  name: string | null;
  projectType: ProjectType | null;
  constructionStatus: ConstructionStatus | null;
  summary: string | null;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  deliveryDate: string | null;
  totalUnits: number;
  startingPrice: string | null;
  currency: Currency;
  roomOptions: string[];
  coverImageUrl: string | null;
  publishedAt: string | null;
  isFavorite: boolean;
  developer: {
    slug: string;
    displayName: string;
    profileType: DeveloperProfileType;
    logoUrl: string | null;
  };
}

export interface PublicProjectDetail
  extends Omit<
    ProjectFields,
    'moderationReason' | 'moderatedAt' | 'deletedAt' | 'updatedAt'
  > {
  isFavorite: boolean;
  coverImageUrl: string | null;
  images: ProjectImage[];
  unitTypes: ProjectUnitType[];
  developer: {
    slug: string;
    displayName: string;
    profileType: DeveloperProfileType;
    logoUrl: string | null;
    phone: string;
    email: string;
    showWhatsapp: boolean;
    city: string;
    district: string;
  };
  propertyCount: number;
}

export interface PublicProjectListQuery extends PageQuery {
  search?: string;
  city?: string;
  district?: string;
  projectType?: ProjectType;
  constructionStatus?: ConstructionStatus;
  developerType?: DeveloperProfileType;
  /** Requires district. */
  neighborhood?: string;
  /** Comma-separated; a project must declare every amenity. */
  amenities?: string;
  /** rooms and price range must match on the same unit type. */
  rooms?: number;
  minPrice?: string;
  maxPrice?: string;
  sort?: 'newest' | 'oldest' | 'price_asc' | 'price_desc' | 'delivery_asc';
}

export interface AdminDeveloperUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: Role;
  isActive: boolean;
}

export interface AdminDeveloperListItem {
  id: string;
  profileType: DeveloperProfileType;
  slug: string;
  displayName: string;
  legalName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  isActive: boolean;
  createdAt: string;
  logo: { fileId: string; url: string } | null;
  user: AdminDeveloperUser;
  projectCount: number;
  propertyCount: number;
}

export interface AdminDeveloperDetail
  extends Omit<DeveloperProfile, 'logoUrl' | 'coverUrl' | 'lockedFields'> {
  userId: string;
  user: AdminDeveloperUser & { phone: string | null; createdAt: string };
  logo: { fileId: string; url: string } | null;
  cover: { fileId: string; url: string } | null;
  projectSummary: { total: number; publiclyVisible: number };
  propertySummary: { total: number; publiclyVisible: number };
  approvedApplications: {
    userId: string;
    status: 'APPROVED';
    total: number;
    listPath: string;
  };
  projectsPath: string;
  propertiesPath: string;
  managementEvents: PaginatedResponse<AuditLog>;
}

export interface AdminDeveloperListQuery extends PageQuery {
  search?: string;
  city?: string;
  district?: string;
  profileType?: DeveloperProfileType;
  isActive?: 'true' | 'false';
  userActive?: 'true' | 'false';
  sort?: 'newest' | 'name_asc' | 'name_desc';
}

export interface AdminDeveloperCounts {
  total: number;
  active: number;
  inactive: number;
  userInactive: number;
}

export interface AdminCreatedSeries {
  from: string;
  to: string;
  bucket: 'day' | 'month';
  total: number;
  points: AdminUserRegistrationPoint[];
}

export interface AdminDeveloperSummary extends AdminDeveloperCounts {
  types: Record<DeveloperProfileType, AdminDeveloperCounts>;
  projects: number;
  properties: number;
  /** Present only when createdFrom, createdTo and bucket are sent. */
  created: AdminCreatedSeries | null;
  /** Same range split by profile type; null without a range. */
  createdByType: Record<DeveloperProfileType, AdminCreatedSeries> | null;
  /** All profiles by stored city; each profile counts once. */
  cities: {
    basis: 'stored-city-name';
    items: Array<{ city: string; count: number; types: Record<DeveloperProfileType, number> }>;
    otherCount: number;
    blankCount: number;
    distinctCount: number;
    otherTypes: Record<DeveloperProfileType, number>;
    blankTypes: Record<DeveloperProfileType, number>;
  };
}

export interface AdminDeveloperStatusRequest {
  isActive: boolean;
  reason: string;
}

export interface AdminProjectListItem extends ProjectFields {
  publiclyVisible: boolean;
  visibilityReasons: ProjectVisibilityReason[];
  coverImage: { fileId: string; url: string } | null;
  unitTypeCount: number;
  imageCount: number;
  propertyCount: number;
  favoriteCount: number;
  developer: {
    id: string;
    slug: string;
    displayName: string;
    profileType: DeveloperProfileType;
    isActive: boolean;
    user: AdminDeveloperUser;
  };
}

export interface AdminProjectDetail extends AdminProjectListItem {
  moderatedById: string | null;
  images: Array<ProjectImage & { fileId: string }>;
  unitTypes: ProjectUnitType[];
  propertiesPath: string;
  managementEvents: PaginatedResponse<AuditLog>;
}

export interface AdminProjectListQuery extends PageQuery {
  search?: string;
  status?: ProjectStatus;
  moderationStatus?: ModerationStatus;
  constructionStatus?: ConstructionStatus;
  developerProfileId?: string;
  developerType?: DeveloperProfileType;
  cityId?: string;
  publiclyVisible?: 'true' | 'false';
  deleted?: 'true' | 'false';
}

export interface AdminProjectSummary {
  total: number;
  publiclyVisible: number;
  deleted: number;
  statuses: Record<ProjectStatus, number>;
  moderation: Record<ModerationStatus, number>;
  construction: Record<ConstructionStatus | 'UNSET', number>;
  developerTypes: Record<DeveloperProfileType, number>;
  created: AdminCreatedSeries | null;
}

export interface AdminProjectModerationRequest {
  moderationStatus: ModerationStatus;
  reason: string;
}

export interface AdminProjectModerationResult {
  id: string;
  status: ProjectStatus;
  moderationStatus: ModerationStatus;
  publiclyVisible: boolean;
}

export interface ProjectDeletionResult {
  id: string;
  deletedAt: string;
  unlinkedProperties: number;
}

// ---------------------------------------------------------------------------
// FAZ 6 Paket 2: deprem analiz motoru (GET /hazards/.../earthquake-analysis)
// ---------------------------------------------------------------------------

export type LocationAnalysisStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'STALE'
  | 'FAILED'
  | 'NO_DATA';

/** YUVA goreli kategorisi; AFAD resmi siniflandirmasi DEGILDIR. */
export type EarthquakeHazardClassCode =
  | 'VERY_LOW'
  | 'LOW'
  | 'MODERATE'
  | 'HIGH'
  | 'VERY_HIGH';

export interface EarthquakeRelativeHazard {
  /** 0-100, 2 ondalik; PGA veya referans yoksa null. */
  score: number | null;
  hazardClass: { code: EarthquakeHazardClassCode; label: string } | null;
  scoreReason: 'PGA_NOT_AVAILABLE' | 'REFERENCE_NOT_AVAILABLE' | null;
  method: 'PERCENTILE_RANK';
  formula: string;
  parameter: 'PGA';
  designLevel: 'DD-2';
  returnPeriodYears: 475;
  pga: number | null;
  pgaUnit: 'g';
  rank: { below: number; equal: number; total: number } | null;
  reference: {
    code: string;
    sampleCount: number;
    gridSpacingM: number;
    samplingMethod: string;
    boundaryDataset: string;
    quantiles: Record<string, number> | null;
  } | null;
  officialClassification: false;
  classificationNote: string;
}

export interface EarthquakeTdthValue {
  parameter: 'PGA' | 'PGV' | 'SS' | 'S1';
  designLevel: 'DD-1' | 'DD-2' | 'DD-3' | 'DD-4' | null;
  returnPeriodYears: number;
  exceedance: string | null;
  value: number | null;
  unit: 'g' | 'cm/s' | null;
}

export interface EarthquakeNearestFault {
  faultKey: string;
  faultName: string | null;
  faultNo: string | null;
  segmentName: string | null;
  segmentNo: string | null;
  segmentId: string;
  sourceSegmentId: string;
  activityCode: string | null;
  faultTypeCode: string | null;
  slipTypeCode: string | null;
  lastEarthquakeDate: string | null;
  lastEarthquakeMagnitude: string | null;
  distanceKm: number;
  closestLatitude: number;
  closestLongitude: number;
  segmentCount: number;
}

export interface EarthquakeHistoryRadius {
  /** Birikimli: 10 km sayimi 25 ve 50 km sayimlarina dahildir. */
  radiusKm: 10 | 25 | 50;
  total: number;
  /** M >= comparableMinMagnitude */
  comparableTotal: number;
  nearestKm?: number | null;
  windows: Array<{ years: 1 | 5 | 10 | 30; total: number; comparableTotal: number }>;
  largest: {
    magnitude: number;
    magnitudeType: string;
    occurredAt: string;
    distanceKm: number;
    depthKm: number | null;
    provider: string;
    latitude: number;
    longitude: number;
  } | null;
  sources?: { afadOnly: number; usgsOnly: number; afadAndUsgs: number };
  uncertainty?: {
    probableMerged: number;
    crossSourceAmbiguous: number;
    possibleInternalDuplicate: number;
  };
}

export interface EarthquakeNeighborhoodMatch {
  catalogNeighborhoodId: string | null;
  spatialNeighborhoodId: string | null;
  agreement: 'MATCH' | 'MISMATCH' | 'NO_BOUNDARY' | 'NO_CATALOG';
  catalogHasBoundary: boolean;
}

/** GET /hazards/{properties|projects}/:id/earthquake-analysis[/details] */
export interface EarthquakeAnalysisResponse {
  subject: { kind: 'property' | 'project'; id: string };
  status: LocationAnalysisStatus;
  statusLabel: string;
  statusReason: string | null;
  computedAt: string | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  fresh: boolean;
  location: { latitude: number | null; longitude: number | null } | null;
  relativeHazard: EarthquakeRelativeHazard | null;
  tdth?: {
    source: string;
    sourceCode: string;
    version: string;
    referenceSoil: string;
    method: string;
    values: EarthquakeTdthValue[];
    complete: boolean;
  };
  faults?: { source: string; identity: string; nearest: EarthquakeNearestFault[]; note: string };
  history?: {
    radiiCumulative: true;
    comparableMinMagnitude: number;
    windowsAnchoredTo: string | null;
    radii: EarthquakeHistoryRadius[];
    /** Yalniz /details */
    yearly?: Array<Record<string, number | null>>;
    magnitudeBins?: Array<Record<string, number>>;
    depthBins?: Array<Record<string, number | string>>;
    magnitudeTypes?: Array<Record<string, number | string>>;
  } | null;
  neighborhood?: EarthquakeNeighborhoodMatch;
  attribution?: string[];
  disclaimer: string;
  limitations: string[];
}

/** GET /hazards/{properties|projects}/:id/earthquake-analysis/status */
export interface EarthquakeAnalysisStatusResponse {
  subject: { kind: 'property' | 'project'; id: string };
  status: LocationAnalysisStatus;
  statusLabel: string;
  statusReason: string | null;
  fresh: boolean;
  computedAt: string | null;
  staleSince: string | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  currentAlgorithmVersion: string;
  currentDataVersion: string;
}

/** GET /hazards/{properties|projects}/:id/earthquake-analysis/map */
export interface EarthquakeAnalysisMapResponse {
  subject: { kind: 'property' | 'project'; id: string };
  status: 'COMPLETED' | 'NO_DATA';
  center?: { latitude: number; longitude: number };
  radiusKm?: number;
  faults: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      geometry: unknown;
      properties: { faultKey: string; segmentId: string; faultName: string | null; segmentName: string | null };
    }>;
  };
  earthquakes: Array<{
    id: string;
    provider: string;
    occurredAt: string;
    magnitude: number;
    magnitudeType: string | null;
    depthKm: number | null;
    latitude: number;
    longitude: number;
    distanceKm: number;
  }>;
}

// ---------------------------------------------------------------------------
// FAZ 6 Paket 3: kapsamli gecmis deprem sorgusu, kaynaklar ve admin listesi
// ---------------------------------------------------------------------------

export type EarthquakeHistoryRadiusKm = 10 | 25 | 50;
export type EarthquakeHistoryYears = 1 | 5 | 10 | 30;
/** 0 = tum buyuklukler. */
export type EarthquakeHistoryMinMagnitude = 0 | 3 | 4 | 5;

export interface EarthquakeHistoryEvent {
  id: string;
  provider: string;
  occurredAt: string;
  magnitude: number | null;
  magnitudeType: string | null;
  depthKm: number | null;
  latitude: number;
  longitude: number;
  distanceKm: number;
}

/** GET /hazards/{properties|projects}/:id/earthquake-analysis/history?radiusKm&years&minMagnitude */
export interface EarthquakeHistoryScopeResponse {
  subject: { kind: 'property' | 'project'; id: string };
  status: 'COMPLETED' | 'NO_DATA';
  statusReason: string | null;
  scope: {
    radiusKm: EarthquakeHistoryRadiusKm;
    years: EarthquakeHistoryYears;
    minMagnitude: EarthquakeHistoryMinMagnitude;
    eventLimit: number;
  };
  catalog: { firstEventAt: string | null; lastEventAt: string | null; canonicalEvents: number };
  canonicalOnly: true;
  dataVersion: string;
  /** Dönem [from (hariç), to] — to katalogdaki son kayıt; NO_DATA'da yok. */
  from?: string;
  to?: string;
  summary: {
    total: number;
    nearestKm: number | null;
    firstEventAt: string | null;
    lastEventAt: string | null;
    largest: (EarthquakeHistoryEvent & { magnitude: number }) | null;
    yearly: Array<{ year: number; count: number; maxMagnitude: number | null }>;
    magnitudeBins: Array<{ from: number; to: number; count: number }>;
    unknownMagnitude: number;
    depthBins: Array<{ band: string; count: number }>;
    magnitudeTypes: Array<{ type: string; count: number }>;
    providers: Array<{ provider: string; count: number }>;
  } | null;
  /** En buyukten kucuge, en cok scope.eventLimit kayit. */
  events: EarthquakeHistoryEvent[];
  eventsTruncated: boolean;
}

/** GET /hazards/sources */
export interface EarthquakeSourcesResponse {
  algorithmVersion: string;
  dataVersion: string;
  reference: {
    code: string;
    sampleCount: number;
    gridSpacingM: number;
    samplingMethod: string;
    boundaryDataset: string;
    quantiles: Record<string, number> | null;
  } | null;
  catalog: { canonicalEvents: number; firstEventAt: string | null; lastEventAt: string | null; lastPreprocessedAt: string | null };
  faults: { segments: number; lastImportedAt: string | null };
  sources: Array<{ code: string; name: string; datasetVersion: string | null; sourceUrl: string | null; retrievedAt: string | null }>;
  attribution: string[];
  licensing: string;
  classes: Array<{ code: EarthquakeHazardClassCode; label: string; minScore: number; maxScoreExclusive: number | null }>;
  officialClassification: false;
}

/** GET /hazards/admin/earthquake-analysis/stats (ADMIN) */
export interface EarthquakeAdminStats {
  algorithmVersion: string;
  dataVersion: string;
  reference: string | null;
  counts: Array<{ status: LocationAnalysisStatus; current: boolean; count: number }>;
}

/** GET /hazards/admin/earthquake-analysis/analyses (ADMIN) */
export interface EarthquakeAdminAnalysisItem {
  id: string;
  kind: 'property' | 'project';
  subjectId: string;
  title: string | null;
  city: string | null;
  district: string | null;
  /** Etkin durum: surumu eskimis kayitlar STALE gorunur. */
  status: LocationAnalysisStatus;
  storedStatus: LocationAnalysisStatus;
  statusLabel: string;
  statusReason: string | null;
  score: number | null;
  scoreClass: EarthquakeHazardClassCode | null;
  pga: number | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  computedAt: string | null;
  staleSince: string | null;
  attempts: number;
  error: string | null;
  updatedAt: string;
}

export interface EarthquakeAdminAnalysisList {
  items: EarthquakeAdminAnalysisItem[];
  page: number;
  limit: number;
  total: number;
  algorithmVersion: string;
  dataVersion: string;
}

/** POST /hazards/admin/earthquake-analysis/recompute (ADMIN) */
export interface EarthquakeRecomputeRequest {
  kind?: 'property' | 'project';
  ids?: string[];
  force?: boolean;
  dryRun?: boolean;
  limit?: number;
}
export interface EarthquakeRecomputeResult {
  dryRun: boolean;
  force: boolean;
  dataVersion: string;
  algorithmVersion: string;
  examined: number;
  eligible: number;
  skippedNotPublic: number;
  skippedLocationNotConfirmed: number;
  alreadyFresh: number;
  computed: number;
  failed: number;
  byStatus: Record<string, number>;
  failures: Array<{ kind: string; id: string; error: string }>;
  elapsedMs: number;
}

// ---------------------------------------------------------------------------
// FAZ 7 / Paket 3: Guvenli Muhit (neighborhood-intelligence)
// Endeks, hizmetlere kus ucusu erisimi olcer. Suc, bina veya yasam guvenligi
// olcumu degildir ve deprem skorunu icermez. null puan 0 DEGILDIR.
// ---------------------------------------------------------------------------
export type NeighborhoodAnalysisStatus =
  | 'COMPLETED'
  | 'PARTIAL_DATA'
  | 'INSUFFICIENT_DATA'
  | 'DATA_UNAVAILABLE'
  | 'STALE'
  | 'COMPUTING'
  | 'FAILED'
  | 'NEIGHBORHOOD_MISMATCH'
  | 'BOUNDARY_AMBIGUOUS'
  | 'NO_GEOMETRY'
  | 'LOCATION_NOT_CONFIRMED'
  | 'OUTSIDE_PILOT_AREA';
export type NeighborhoodMatchStatus =
  | 'MATCH'
  | 'GEOMETRIC_ONLY'
  | 'MISMATCH'
  | 'BOUNDARY_AMBIGUOUS'
  | 'NO_GEOMETRY'
  | 'OUTSIDE_PILOT_AREA'
  | 'LOCATION_NOT_CONFIRMED';
export type NeighborhoodAccessClass = 'VERY_LIMITED' | 'LIMITED' | 'MODERATE' | 'GOOD' | 'VERY_GOOD';
export type NeighborhoodCategoryKey =
  | 'HEALTH_EMERGENCY'
  | 'TRANSPORT'
  | 'EDUCATION_SOCIAL'
  | 'GREEN_ENVIRONMENT'
  | 'DAILY_NEEDS';
/** Endekste puanlanan 16 tur (yuva-nbh-access-v2; ?scoringType=). */
export type NeighborhoodScoringType =
  | 'hospital'
  | 'family_health_center'
  | 'pharmacy'
  | 'emergency_station'
  | 'transit_stop'
  | 'frequent_transit_stop'
  | 'primary_school'
  | 'middle_school'
  | 'high_school'
  | 'park'
  | 'playground'
  | 'grocery'
  | 'street_market'
  | 'banking'
  | 'fuel_station'
  | 'worship_place';
export type NeighborhoodMissingReasonCode =
  | 'SERVICE_COVERAGE_NOT_VERIFIED'
  | 'SETTLEMENT_DATA_INSUFFICIENT'
  | 'SERVICE_DATA_UNAVAILABLE';
export type NeighborhoodRadius = 500 | 1000 | 2000;

export interface NeighborhoodMissingReason {
  code: NeighborhoodMissingReasonCode;
  label: string;
}
export interface NeighborhoodServiceScore {
  type: NeighborhoodScoringType;
  label: string;
  /** 0-100; null = veri dogrulanmadi (missingReason dolu). */
  score: number | null;
  thresholdM: number;
  thresholdBasis: 'OFFICIAL' | 'LITERATURE' | 'YUVA';
  countInside: number | null;
  medianDistanceM: number | null;
  meanDistanceM: number | null;
  farPct: number | null;
  servedByNeighborPct: number | null;
  missingReason: NeighborhoodMissingReasonCode | null;
}
export interface NeighborhoodCategoryScore {
  key: NeighborhoodCategoryKey;
  label: string;
  weight: number;
  score: number | null;
  /** Endeksle ayni sinif araliklari. */
  classification: { code: NeighborhoodAccessClass; label: string } | null;
  status: 'AVAILABLE' | 'MISSING_DATA';
  diversity: { present: number; total: number };
  services: NeighborhoodServiceScore[];
}
/** Deneysel K-Means grubu; puani etkilemez, kalite/guvenlik sinifi degildir. */
export interface NeighborhoodProfile {
  experimental: true;
  affectsScore: false;
  modelVersion: string;
  clusterId: number;
  label: string;
  silhouette: number;
  note: string;
}
/** Mahallenin kayitli endeksi. Ayni mahalledeki tum ilanlarda aynidir. */
export interface NeighborhoodIndexAnalysis {
  status: NeighborhoodAnalysisStatus;
  statusLabel: string;
  fresh: boolean;
  score: number | null;
  classification: { code: NeighborhoodAccessClass; label: string } | null;
  /** Yalniz kismi veride: eksik tur 0 ve 100 alsaydi endeksin araligi. Puan degildir. */
  bounds: { min: number; max: number } | null;
  categories: NeighborhoodCategoryScore[];
  dataCoverage: {
    percent: number | null;
    usedServiceTypes: number;
    totalServiceTypes: number;
    missingServiceTypes: string[];
    missingReasons: NeighborhoodMissingReason[];
    comparable: boolean;
    samplingBasis: 'SETTLEMENT' | 'AREA_FALLBACK';
    gridM: number;
    samplePoints: number;
    settlementRepresentation: number | null;
    coreUrban: boolean;
  } | null;
  profile: NeighborhoodProfile | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  calculatedAt: string | null;
}
export interface NeighborhoodUnavailableCategory {
  status: 'DATA_UNAVAILABLE';
  reason: string;
}
export interface NeighborhoodSourceInfo {
  key: string;
  name: string;
  provider: string;
  license: string | null;
  url: string | null;
  retrievedAt: string | null;
}
export interface NeighborhoodMetadata {
  algorithmVersion: string;
  locationAlgorithmVersion: string;
  dataVersion: string;
  sources: NeighborhoodSourceInfo[];
  /** Harita ve panelde gosterilmesi zorunlu atiflar. */
  attributions: string[];
}

/** GET /neighborhood-intelligence/neighborhoods/:id */
export interface NeighborhoodPublicResponse {
  status: NeighborhoodAnalysisStatus;
  statusLabel: string;
  neighborhood: NeighborhoodIdentity;
  neighborhoodAnalysis: NeighborhoodIndexAnalysis;
  demographics: NeighborhoodUnavailableCategory;
  environmentalRisks: NeighborhoodUnavailableCategory;
  disclaimer: string;
  metadata: NeighborhoodMetadata;
}
export interface NeighborhoodIdentity {
  id: string;
  name: string;
  district: { id: string; name: string };
  city: { id: string; name: string };
  pilotRegion: boolean;
  boundary: {
    available: boolean;
    source: string | null;
    license: string | null;
    lastVerifiedAt: string | null;
    qualityFlags: string[];
  };
}

/** Ilan/proje koordinatina en yakin puanlanan hizmet. */
export interface NeighborhoodNearestService {
  serviceType: string;
  label: string;
  category: string;
  thresholdM: number;
  thresholdBasis: 'OFFICIAL' | 'LITERATURE' | 'YUVA' | null;
  /** null: bu turun kapsami dogrulanmadi, "uzak" denemez. */
  withinThreshold: boolean | null;
  coverageVerified: boolean;
  nearest: {
    id: string;
    name: string | null;
    latitude: number | null;
    longitude: number | null;
    distanceM: number | null;
    inOtherNeighborhood: boolean | null;
    sourceKey: string | null;
    sourceName: string | null;
    lastVerifiedAt: string | null;
  } | null;
  /** Anahtarlar: "500" | "1000" | "2000". */
  countsByRadius: Record<string, number>;
  outsideNeighborhoodByRadius: Record<string, number | null>;
}
export interface NeighborhoodLocationAccess {
  status: 'COMPLETED' | 'PARTIAL_DATA';
  distanceMethod: 'STRAIGHT_LINE_GEODESIC';
  thresholdsMet: { met: number; evaluated: number };
  categories: Array<{
    key: NeighborhoodCategoryKey;
    label: string;
    scoredTypesWithin1Km: number;
    scoredTypesTotal: number;
  }>;
  nearestServices: NeighborhoodNearestService[];
  /** Puana girmeyen turlerin en yakinlari (firin, kafe, kutuphane...). */
  otherServices: Array<{
    id: string;
    name: string | null;
    category: string;
    serviceType: string;
    label: string;
    latitude: number;
    longitude: number;
    distanceM: number;
    sourceKey: string;
  }>;
  radiusSummaries: Array<{
    radiusM: number;
    total: number;
    byCategory: Partial<Record<NeighborhoodCategoryKey, number>>;
    /** Kategori basina farkli hizmet turu sayisi. */
    serviceTypes: Partial<Record<NeighborhoodCategoryKey, number>>;
    outsideNeighborhood: number | null;
  }>;
}

/** Aşama 3: GET /neighborhood-intelligence/neighborhoods/:id/district-demographics */
export interface DistrictDemographicMetric {
  value: number | null;
  unit: string;
  denominator: string | null;
  validationStatus: 'VERIFIED' | 'UNEXPLAINED_DIFFERENCE' | 'NOT_VERIFIED';
}
export interface DistrictDemographicsResponse {
  neighborhoodId: string;
  geographicLevel: 'DISTRICT';
  levelLabel: string;
  district: { id: string; name: string };
  periodYear: number | null;
  source: { sourceKey: string; name: string; license: string | null } | null;
  informationalOnly: true;
  usedInScoring: false;
  status: 'AVAILABLE' | 'DATA_UNAVAILABLE';
  population: {
    total: DistrictDemographicMetric | null;
    male: DistrictDemographicMetric | null;
    female: DistrictDemographicMetric | null;
    maleShare: DistrictDemographicMetric | null;
    femaleShare: DistrictDemographicMetric | null;
    byAge5: Array<{ key: string; value: number | null }>;
  };
  ageBands: Array<{ key: string; label: string; value: number | null; share: number | null }>;
  education: {
    universe: string;
    source: string;
    validationStatus: DistrictDemographicMetric['validationStatus'] | null;
    /** Kaynaktaki boş hücre resmî toplamdan türetildiyse dolu. */
    qualityFlag: 'DERIVED_ZERO_FROM_VERIFIED_TOTAL' | null;
    published: boolean;
    validationNote: string | null;
    population6plus: DistrictDemographicMetric | null;
    knownPopulation6plus: number | null;
    unknownPopulation6plus: number | null;
    byLevel: Array<{ key: string; label: string; value: number | null; share: number | null }>;
    literacyRateKnown: DistrictDemographicMetric | null;
  };
  foreignPopulation: { status: 'NOT_ACTIVATED' };
}

/** GET /neighborhood-intelligence/properties/:propertyId ve /projects/:projectId */
export interface LocationNeighborhoodResponse {
  subject: { kind: 'property' | 'project'; id: string };
  status: NeighborhoodAnalysisStatus;
  statusLabel: string;
  scope: { pilotRegion: boolean | null; supported: boolean };
  neighborhood: {
    /** Koordinatin geometrik olarak dustugu mahalle. */
    id: string | null;
    name: string | null;
    district: string | null;
    boundaryDistanceM: number | null;
    /** Adreste secilen mahalle. */
    address: { id: string; name: string; districtName: string; distanceM: number | null } | null;
    matchStatus: NeighborhoodMatchStatus | null;
    toleranceM: number;
  };
  neighborhoodAnalysis: NeighborhoodIndexAnalysis;
  locationAccessibility: NeighborhoodLocationAccess | null;
  demographics: NeighborhoodUnavailableCategory;
  environmentalRisks: NeighborhoodUnavailableCategory;
  disclaimer: string;
  metadata: NeighborhoodMetadata & {
    calculatedAt: string | null;
    fresh: boolean;
    staleSince: string | null;
    /** Yalniz kayit sahibi ve ADMIN. */
    attempts?: number;
    error?: string | null;
  };
}

/** GET .../properties/:id/status ve .../projects/:id/status (hesaplama baslatmaz) */
export interface LocationNeighborhoodStatusResponse {
  subject: { kind: 'property' | 'project'; id: string };
  status: NeighborhoodAnalysisStatus;
  statusLabel: string;
  fresh: boolean;
  calculatedAt: string | null;
  staleSince: string | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  currentAlgorithmVersion: string;
  currentDataVersion: string;
  attempts?: number;
  error?: string | null;
}

/** GET .../properties/:id/services ve .../projects/:id/services */
export interface NearbyServicesQuery {
  radiusM?: NeighborhoodRadius;
  category?: NeighborhoodCategoryKey;
  serviceType?: string;
  scoringType?: NeighborhoodScoringType;
  sort?: 'distance' | 'name';
  limit?: number;
}
export interface NearbyServiceItem {
  id: string;
  name: string | null;
  category: string;
  serviceType: string;
  /** serviceType'in Turkce adi. */
  label: string;
  scoringTypes: string[];
  latitude: number;
  longitude: number;
  distanceM: number;
  sourceKey: string;
  lastVerifiedAt: string | null;
}
export interface NearbyServicesResponse {
  subject: { kind: 'property' | 'project'; id: string };
  scope: {
    radiusM: number;
    category: string | null;
    serviceType: string | null;
    scoringType: string | null;
    sort: 'distance' | 'name';
    limit: number;
  };
  status: NeighborhoodAnalysisStatus;
  statusLabel: string;
  matchStatus?: NeighborhoodMatchStatus;
  distanceMethod: 'STRAIGHT_LINE_GEODESIC';
  center: { latitude: number; longitude: number } | null;
  /** Filtreye uyan tum kayitlar; items limit ile kisitlidir. */
  total: number;
  returned: number;
  truncated: boolean;
  counts: {
    byCategory: Partial<Record<NeighborhoodCategoryKey, number>>;
    byServiceType: Record<string, number>;
    /** Bir tesis birden cok tura girebilir (sik seferli durak gibi). */
    byScoringType: Record<string, number>;
  };
  items: NearbyServiceItem[];
  metadata: NeighborhoodMetadata;
}

export interface NeighborhoodCoverageCounts {
  total: number;
  withBoundary: number;
  fullIndex: number;
  partialData: number;
  insufficientData: number;
  stale: number;
  notAnalysed: number;
}
export interface NeighborhoodDistribution {
  count: number;
  min: number | null;
  mean: number | null;
  median: number | null;
  max: number | null;
}
/** GET /neighborhood-intelligence/admin/summary */
export interface NeighborhoodAdminSummary {
  neighborhoods: NeighborhoodCoverageCounts;
  districts: Array<NeighborhoodCoverageCounts & { districtId: string; districtName: string }>;
  index: NeighborhoodDistribution;
  classes: Array<{ code: NeighborhoodAccessClass; label: string; min: number; count: number }>;
  categories: Array<{
    key: NeighborhoodCategoryKey;
    label: string;
    allNeighborhoods: NeighborhoodDistribution;
    fullIndexOnly: NeighborhoodDistribution;
  }>;
  missingReasons: Array<NeighborhoodMissingReason & { count: number }>;
  profiles: Array<{ experimental: true; modelVersion: string; clusterId: number; label: string | null; modelSilhouette: number | null; count: number }>;
  missingSources: Array<{ category: string; status: 'DATA_UNAVAILABLE'; reason: string }>;
  firstCalculatedAt: string | null;
  lastCalculatedAt: string | null;
  dataComponents: Array<{ component: string; checksum: string; itemCount: number; changedAt: string }>;
  locationAnalyses: {
    counts: Array<{ status: string; current: boolean; count: number }>;
    matches: Array<{ kind: string; matchStatus: string | null; count: number }>;
  };
  metadata: NeighborhoodMetadata;
}
/** GET /neighborhood-intelligence/admin/neighborhoods */
export interface NeighborhoodAdminListQuery {
  districtId?: string;
  q?: string;
  status?: 'COMPLETED' | 'PARTIAL_DATA' | 'INSUFFICIENT_DATA' | 'STALE' | 'DATA_UNAVAILABLE';
  accessClass?: NeighborhoodAccessClass;
  missingReason?: 'SERVICE_COVERAGE_NOT_VERIFIED' | 'SETTLEMENT_DATA_INSUFFICIENT';
  minScore?: number;
  maxScore?: number;
  clusterId?: number;
  sort?: 'name' | 'district' | 'score' | 'coverage' | 'calculatedAt';
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}
export interface NeighborhoodAdminListItem {
  id: string;
  name: string;
  districtId: string;
  districtName: string;
  status: NeighborhoodAnalysisStatus;
  statusLabel: string;
  fresh: boolean;
  score: number | null;
  classification: { code: NeighborhoodAccessClass; label: string } | null;
  categoryScores: Record<NeighborhoodCategoryKey, number | null> | null;
  dataCoverage: number | null;
  missingReasons: NeighborhoodMissingReason[];
  profile: { clusterId: number; label: string } | null;
  algorithmVersion: string | null;
  dataVersion: string | null;
  calculatedAt: string | null;
}
export interface NeighborhoodAdminList {
  items: NeighborhoodAdminListItem[];
  page: number;
  limit: number;
  total: number;
  /** Filtreye uyan butun mahalleler (sayfadan bagimsiz; harita icin). */
  matchingIds: string[];
  algorithmVersion: string;
  dataVersion: string;
}
/** GET /neighborhood-intelligence/admin/neighborhoods/:id (bayat kaydin degerleri de doner) */
export interface NeighborhoodAdminDetail {
  neighborhood: NeighborhoodIdentity;
  /** GeoJSON MultiPolygon, EPSG:4326 */
  geometry: { type: string; coordinates: unknown } | null;
  neighborhoodAnalysis: NeighborhoodIndexAnalysis;
  areaKm2: number | null;
  settlementKm2: number | null;
  sampling: {
    basis: 'SETTLEMENT' | 'AREA_FALLBACK';
    gridM: number;
    usedStepM: number;
    pointCount: number;
    coreUrban: boolean;
    settlementRepresentation: number | null;
    settlementAreaM2: number | null;
    settlementSource: string | null;
    settlementLicense: string | null;
    settlementSnapshot: string | null;
    createdAt: string;
  } | null;
  locationAnalyses: { properties: number; projects: number };
  demographics: NeighborhoodUnavailableCategory;
  environmentalRisks: NeighborhoodUnavailableCategory;
  metadata: NeighborhoodMetadata;
}
/** GET /neighborhood-intelligence/boundaries (ADMIN) */
export interface NeighborhoodBoundariesResponse {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: { type: string; coordinates: unknown };
    properties: {
      id: string;
      neighborhoodName: string;
      districtName: string;
      districtId: string;
      cityId: string;
      source: string | null;
      license: string | null;
      lastVerifiedAt: string | null;
      overallScore: number | null;
      status: NeighborhoodAnalysisStatus;
      accessClass: NeighborhoodAccessClass | null;
    };
  }>;
  neighborhoods: Array<{
    id: string;
    name: string;
    sourceId: number | null;
    cityId: string;
    districtId: string;
    districtName: string;
    hasBoundary: boolean;
    analysis: {
      overallScore: number | null;
      dataCoverage: number | null;
      methodologyVersion: string;
      calculatedAt: string;
      status: NeighborhoodAnalysisStatus;
      statusLabel: string;
      classification: { code: NeighborhoodAccessClass; label: string } | null;
      profile: { clusterId: number; label: string } | null;
    } | null;
  }>;
  coverage: {
    city: string;
    totalNeighborhoods: number;
    boundaryCount: number;
    missingBoundaryCount: number;
    analysedCount: number;
    districts: Array<{ districtId: string; districtName: string; total: number; withBoundary: number; analysed: number }>;
  };
}
/** POST /neighborhood-intelligence/admin/recompute */
export interface NeighborhoodRecomputeRequest {
  scope?: 'NEIGHBORHOODS' | 'LOCATIONS' | 'ALL';
  neighborhoodIds?: string[];
  kind?: 'property' | 'project';
  subjectIds?: string[];
  force?: boolean;
  dryRun?: boolean;
}
export interface NeighborhoodRecomputeJob {
  id: string;
  status: 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'CANCELLED';
  scope: 'NEIGHBORHOODS' | 'LOCATIONS' | 'ALL';
  force: boolean;
  startedAt: string;
  finishedAt: string | null;
  neighborhoods: { total: number; succeeded: number; failed: number };
  locations: { total: number; succeeded: number; failed: number };
  failures: Array<{ kind: string; ids: string[]; error: string }>;
}
export interface NeighborhoodRecomputeResponse {
  mode: 'DRY_RUN' | 'STARTED';
  plan: {
    scope: 'NEIGHBORHOODS' | 'LOCATIONS' | 'ALL';
    force: boolean;
    neighborhoods: { count: number; targets: Array<{ id: string; name: string; districtName: string; reason: string }> };
    locations: {
      count: number;
      targets: Array<{ kind: 'property' | 'project'; id: string; name: string; reason: string }>;
      skipped: {
        examined: number;
        skippedNotPublic: number;
        skippedLocationNotConfirmed: number;
        alreadyFresh: number;
      } | null;
    };
  };
  job: NeighborhoodRecomputeJob | null;
}
/** GET /neighborhood-intelligence/admin/recompute (son is; API yeniden baslarsa null) */
export interface NeighborhoodRecomputeStatusResponse {
  job: NeighborhoodRecomputeJob | null;
}

// ---- Yönetim haritaları (yalnız ADMIN, salt okunur) ----

export interface MapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** GET /hazards/admin/earthquake-map/events */
export interface EarthquakeAdminMapEventsQuery extends MapBounds {
  minMagnitude?: number;
  years?: number;
  provider?: 'AFAD' | 'USGS';
}
export interface EarthquakeAdminMapEvent {
  id: string;
  provider: string;
  occurredAt: string;
  magnitude: number | null;
  magnitudeType: string | null;
  depthKm: number | null;
  locationText: string | null;
  latitude: number;
  longitude: number;
}
export interface EarthquakeAdminMapEvents {
  items: EarthquakeAdminMapEvent[];
  total: number;
  limit: number;
  limited: boolean;
  catalogEnd: string | null;
}

/** GET /hazards/admin/earthquake-map/faults */
export interface EarthquakeAdminMapFaults {
  type: 'FeatureCollection';
  /** Uzak ölçekte fay, yakın ölçekte segment bazında. */
  grouping: 'FAULT' | 'SEGMENT';
  limited: boolean;
  features: Array<{
    type: 'Feature';
    geometry: { type: string; coordinates: unknown };
    properties: { id: string; name: string | null; segmentName: string | null; segmentCount: number; source: string };
  }>;
}

/** GET /hazards/admin/earthquake-map/subjects */
export interface EarthquakeAdminMapSubject {
  kind: 'property' | 'project';
  subjectId: string;
  title: string | null;
  city: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  score: number | null;
  scoreClass: EarthquakeHazardClassCode | null;
  computedAt: string | null;
  status: LocationAnalysisStatus;
}

/** GET /neighborhood-intelligence/admin/service-points */
export type NeighborhoodServiceLayer = 'health' | 'transport' | 'education' | 'green' | 'daily' | 'fuel' | 'worship';
export interface NeighborhoodServicePoints {
  items: Array<{ id: string; name: string | null; layer: NeighborhoodServiceLayer; typeLabel: string; latitude: number; longitude: number; source: string }>;
  total: number;
  limit: number;
  limited: boolean;
}

/** GET /neighborhood-intelligence/admin/demographics */
export interface NeighborhoodAdminDemographics {
  items: Array<Omit<DistrictDemographicsResponse, 'neighborhoodId'> & {
    quality: { values: number; verified: number; unexplainedDifference: number; notVerified: number; derived: number; notes: string[] };
  }>;
}
