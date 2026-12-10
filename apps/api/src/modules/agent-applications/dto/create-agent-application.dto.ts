import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trimEmail, trimValue } from '../../../common/dto/trim';
import { ProfessionalApplicationType } from '../../../generated/prisma/enums';

export class CreateAgentApplicationDto {
  // Omitted by the existing agent clients, so AGENT is the default.
  // It cannot be changed later; PATCH does not accept it.
  @IsOptional()
  @IsEnum(ProfessionalApplicationType)
  applicationType?: ProfessionalApplicationType;

  // Required for AGENT and CONSTRUCTION_COMPANY; not used for CONTRACTOR.
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  companyName?: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  authorizedFirstName!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  authorizedLastName!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(7)
  @MaxLength(32)
  phone!: string;

  @Transform(trimEmail)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // TC Kimlik No (11) or VKN (10). Format only; not an official verification.
  @Transform(trimValue)
  @IsString()
  @Matches(/^\d{10,11}$/)
  taxNumber!: string;

  // Müteahhitlik yetki numarası: required for CONTRACTOR and
  // CONSTRUCTION_COMPANY, rejected for AGENT.
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @Matches(/^[0-9A-Za-z][0-9A-Za-z./-]{2,49}$/)
  contractorLicenseNumber?: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  district!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(2000)
  description?: string;
}
