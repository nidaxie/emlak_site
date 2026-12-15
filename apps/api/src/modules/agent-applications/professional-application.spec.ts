import { BadRequestException } from '@nestjs/common';
import {
  AgentDocumentType,
  DeveloperProfileType,
  ProfessionalApplicationType,
  Role,
} from '../../generated/prisma/enums';
import {
  assertTypeFieldUsage,
  developerProfileTypeFor,
  hasRequiredDocuments,
  isDeveloperRole,
  isDocumentAllowedFor,
  isTaxNumberFormat,
  missingApplicationFields,
  requiredDocumentsFor,
  roleForApplicationType,
  type ApplicationFields,
} from './application-lifecycle';

const base: ApplicationFields = {
  applicationType: ProfessionalApplicationType.AGENT,
  companyName: 'Yuva Emlak',
  authorizedFirstName: 'Ayse',
  authorizedLastName: 'Kaya',
  phone: '+905551112233',
  email: 'ayse@example.test',
  taxNumber: '1234567890',
  contractorLicenseNumber: null,
  city: 'Istanbul',
  district: 'Kadikoy',
  address: 'Moda Cad. 1',
};

describe('professional application rules', () => {
  it('maps each application type to its role and profile type', () => {
    expect(roleForApplicationType.AGENT).toBe(Role.AGENT);
    expect(roleForApplicationType.CONTRACTOR).toBe(Role.CONTRACTOR);
    expect(roleForApplicationType.CONSTRUCTION_COMPANY).toBe(
      Role.CONSTRUCTION_COMPANY,
    );
    expect(
      developerProfileTypeFor(ProfessionalApplicationType.CONTRACTOR),
    ).toBe(DeveloperProfileType.CONTRACTOR);
    expect(
      developerProfileTypeFor(ProfessionalApplicationType.CONSTRUCTION_COMPANY),
    ).toBe(DeveloperProfileType.CONSTRUCTION_COMPANY);
    expect(
      developerProfileTypeFor(ProfessionalApplicationType.AGENT),
    ).toBeNull();
    expect(isDeveloperRole(Role.CONTRACTOR)).toBe(true);
    expect(isDeveloperRole(Role.CONSTRUCTION_COMPANY)).toBe(true);
    expect(isDeveloperRole(Role.AGENT)).toBe(false);
    expect(isDeveloperRole(Role.USER)).toBe(false);
  });

  it('requires the documents of each type', () => {
    expect(
      [...requiredDocumentsFor(ProfessionalApplicationType.AGENT)].sort(),
    ).toEqual([
      AgentDocumentType.AUTHORIZATION_CERTIFICATE,
      AgentDocumentType.TAX_CERTIFICATE,
    ]);
    expect(
      [...requiredDocumentsFor(ProfessionalApplicationType.CONTRACTOR)].sort(),
    ).toEqual([
      AgentDocumentType.CONTRACTOR_AUTHORIZATION_CERTIFICATE,
      AgentDocumentType.TAX_CERTIFICATE,
    ]);
    expect(
      [
        ...requiredDocumentsFor(
          ProfessionalApplicationType.CONSTRUCTION_COMPANY,
        ),
      ].sort(),
    ).toEqual([
      AgentDocumentType.CONTRACTOR_AUTHORIZATION_CERTIFICATE,
      AgentDocumentType.SIGNATURE_CIRCULAR,
      AgentDocumentType.TAX_CERTIFICATE,
    ]);

    expect(
      isDocumentAllowedFor(
        ProfessionalApplicationType.AGENT,
        AgentDocumentType.SIGNATURE_CIRCULAR,
      ),
    ).toBe(false);
    expect(
      isDocumentAllowedFor(
        ProfessionalApplicationType.CONTRACTOR,
        AgentDocumentType.AUTHORIZATION_CERTIFICATE,
      ),
    ).toBe(false);
    expect(
      isDocumentAllowedFor(
        ProfessionalApplicationType.CONTRACTOR,
        AgentDocumentType.SIGNATURE_CIRCULAR,
      ),
    ).toBe(false);

    expect(
      hasRequiredDocuments(
        ProfessionalApplicationType.CONSTRUCTION_COMPANY,
        new Set([
          AgentDocumentType.TAX_CERTIFICATE,
          AgentDocumentType.CONTRACTOR_AUTHORIZATION_CERTIFICATE,
        ]),
      ),
    ).toBe(false);
    expect(
      hasRequiredDocuments(
        ProfessionalApplicationType.CONTRACTOR,
        new Set([
          AgentDocumentType.TAX_CERTIFICATE,
          AgentDocumentType.CONTRACTOR_AUTHORIZATION_CERTIFICATE,
        ]),
      ),
    ).toBe(true);
  });

  it('accepts only 10 or 11 digit tax or identity numbers', () => {
    expect(isTaxNumberFormat('1234567890')).toBe(true);
    expect(isTaxNumberFormat('12345678901')).toBe(true);
    expect(isTaxNumberFormat('123456789')).toBe(false);
    expect(isTaxNumberFormat('123456789012')).toBe(false);
    expect(isTaxNumberFormat('12345abc90')).toBe(false);
    expect(isTaxNumberFormat(' 1234567890')).toBe(false);
  });

  it('lists missing fields per type', () => {
    expect(missingApplicationFields(base)).toEqual([]);
    expect(
      missingApplicationFields({
        ...base,
        applicationType: ProfessionalApplicationType.CONTRACTOR,
        companyName: null,
      }),
    ).toEqual(['contractorLicenseNumber']);
    expect(
      missingApplicationFields({
        ...base,
        applicationType: ProfessionalApplicationType.CONTRACTOR,
        companyName: null,
        contractorLicenseNumber: 'YB-34/1234',
      }),
    ).toEqual([]);
    expect(
      missingApplicationFields({
        ...base,
        applicationType: ProfessionalApplicationType.CONSTRUCTION_COMPANY,
        companyName: '  ',
        contractorLicenseNumber: 'YB-34/1234',
        taxNumber: '12',
      }),
    ).toEqual(['companyName', 'taxNumber']);
  });

  it('rejects fields a type does not use', () => {
    expect(() =>
      assertTypeFieldUsage(ProfessionalApplicationType.CONTRACTOR, {
        companyName: 'Firma',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      assertTypeFieldUsage(ProfessionalApplicationType.AGENT, {
        contractorLicenseNumber: 'YB-1',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      assertTypeFieldUsage(ProfessionalApplicationType.CONSTRUCTION_COMPANY, {
        companyName: 'Firma',
        contractorLicenseNumber: 'YB-1',
      }),
    ).not.toThrow();
    expect(() =>
      assertTypeFieldUsage(ProfessionalApplicationType.CONTRACTOR, {
        companyName: null,
        contractorLicenseNumber: 'YB-1',
      }),
    ).not.toThrow();
  });
});
