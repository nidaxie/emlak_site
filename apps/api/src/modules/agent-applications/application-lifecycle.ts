import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  AgentDocumentType,
  ApplicationStatus,
  DeveloperProfileType,
  ProfessionalApplicationType,
  Role,
} from '../../generated/prisma/enums';

const transitions: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  [ApplicationStatus.DRAFT]: [ApplicationStatus.PENDING],
  [ApplicationStatus.PENDING]: [
    ApplicationStatus.APPROVED,
    ApplicationStatus.REJECTED,
  ],
  [ApplicationStatus.REJECTED]: [ApplicationStatus.DRAFT],
  [ApplicationStatus.APPROVED]: [],
};

export const requiredAgentDocuments = [
  AgentDocumentType.TAX_CERTIFICATE,
  AgentDocumentType.AUTHORIZATION_CERTIFICATE,
] as const;

// YUVA minimum account check per professional type. These are documents the
// applicant uploads for a manual admin review; nothing is verified against an
// official registry.
export const requiredDocumentsByType: Record<
  ProfessionalApplicationType,
  readonly AgentDocumentType[]
> = {
  [ProfessionalApplicationType.AGENT]: requiredAgentDocuments,
  [ProfessionalApplicationType.CONTRACTOR]: [
    AgentDocumentType.TAX_CERTIFICATE,
    AgentDocumentType.CONTRACTOR_AUTHORIZATION_CERTIFICATE,
  ],
  [ProfessionalApplicationType.CONSTRUCTION_COMPANY]: [
    AgentDocumentType.TAX_CERTIFICATE,
    AgentDocumentType.CONTRACTOR_AUTHORIZATION_CERTIFICATE,
    AgentDocumentType.SIGNATURE_CIRCULAR,
  ],
};

export const roleForApplicationType: Record<ProfessionalApplicationType, Role> =
  {
    [ProfessionalApplicationType.AGENT]: Role.AGENT,
    [ProfessionalApplicationType.CONTRACTOR]: Role.CONTRACTOR,
    [ProfessionalApplicationType.CONSTRUCTION_COMPANY]:
      Role.CONSTRUCTION_COMPANY,
  };

export const developerRoles = [
  Role.CONTRACTOR,
  Role.CONSTRUCTION_COMPANY,
] as const;

export function isDeveloperRole(role: string) {
  return role === Role.CONTRACTOR || role === Role.CONSTRUCTION_COMPANY;
}

export function developerProfileTypeFor(
  type: ProfessionalApplicationType,
): DeveloperProfileType | null {
  if (type === ProfessionalApplicationType.CONTRACTOR) {
    return DeveloperProfileType.CONTRACTOR;
  }

  if (type === ProfessionalApplicationType.CONSTRUCTION_COMPANY) {
    return DeveloperProfileType.CONSTRUCTION_COMPANY;
  }

  return null;
}

export function requiredDocumentsFor(
  type: ProfessionalApplicationType = ProfessionalApplicationType.AGENT,
) {
  return requiredDocumentsByType[type];
}

export function isDocumentAllowedFor(
  type: ProfessionalApplicationType,
  documentType: AgentDocumentType,
) {
  return requiredDocumentsFor(type).includes(documentType);
}

export function canTransitionApplication(
  from: ApplicationStatus,
  to: ApplicationStatus,
) {
  return transitions[from].includes(to);
}

export function assertApplicationTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
  message: string,
) {
  if (!canTransitionApplication(from, to)) {
    throw new ConflictException(message);
  }
}

export function hasRequiredAgentDocuments(
  documentTypes: ReadonlySet<AgentDocumentType>,
) {
  return hasRequiredDocuments(ProfessionalApplicationType.AGENT, documentTypes);
}

export function hasRequiredDocuments(
  type: ProfessionalApplicationType,
  documentTypes: ReadonlySet<AgentDocumentType>,
) {
  return requiredDocumentsFor(type).every((documentType) =>
    documentTypes.has(documentType),
  );
}

// TC Kimlik No has 11 digits and VKN has 10. Only the format is checked; this
// is not an official identity or tax registry verification.
export function isTaxNumberFormat(value: string) {
  return /^\d{10,11}$/.test(value);
}

export type ApplicationFields = {
  applicationType: ProfessionalApplicationType;
  companyName: string | null;
  authorizedFirstName: string;
  authorizedLastName: string;
  phone: string;
  email: string;
  taxNumber: string;
  contractorLicenseNumber: string | null;
  city: string;
  district: string;
  address: string;
};

// Fields a type does not use must stay empty. Used on create and on update.
export function assertTypeFieldUsage(
  type: ProfessionalApplicationType,
  fields: {
    companyName?: string | null;
    contractorLicenseNumber?: string | null;
  },
) {
  if (
    type === ProfessionalApplicationType.CONTRACTOR &&
    fields.companyName !== undefined &&
    fields.companyName !== null
  ) {
    throw new BadRequestException('companyName is not used for CONTRACTOR');
  }

  if (
    type === ProfessionalApplicationType.AGENT &&
    fields.contractorLicenseNumber !== undefined &&
    fields.contractorLicenseNumber !== null
  ) {
    throw new BadRequestException(
      'contractorLicenseNumber is not used for AGENT',
    );
  }
}

export function missingApplicationFields(row: ApplicationFields) {
  const missing: string[] = [];
  const blank = (value: string | null | undefined) =>
    value === null || value === undefined || value.trim() === '';

  if (row.applicationType !== ProfessionalApplicationType.CONTRACTOR) {
    if (blank(row.companyName)) missing.push('companyName');
  }

  if (blank(row.authorizedFirstName)) missing.push('authorizedFirstName');
  if (blank(row.authorizedLastName)) missing.push('authorizedLastName');
  if (blank(row.phone)) missing.push('phone');
  if (blank(row.email)) missing.push('email');
  if (blank(row.taxNumber) || !isTaxNumberFormat(row.taxNumber)) {
    missing.push('taxNumber');
  }

  if (row.applicationType !== ProfessionalApplicationType.AGENT) {
    if (blank(row.contractorLicenseNumber)) {
      missing.push('contractorLicenseNumber');
    }
  }

  if (blank(row.city)) missing.push('city');
  if (blank(row.district)) missing.push('district');
  if (blank(row.address)) missing.push('address');

  return missing;
}

// Newest row first. An open review wins over a draft, and either wins over history.
export function selectCurrentApplication<
  T extends { status: ApplicationStatus },
>(rowsNewestFirst: readonly T[]) {
  return (
    rowsNewestFirst.find((row) => row.status === ApplicationStatus.PENDING) ??
    rowsNewestFirst.find((row) => row.status === ApplicationStatus.DRAFT) ??
    rowsNewestFirst[0] ??
    null
  );
}
