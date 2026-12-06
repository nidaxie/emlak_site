import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trimEmail, trimValue } from '../../../common/dto/trim';
import { showcaseDescriptionMax } from '../public-agent-query';

export class UpdateAgentProfileDto {
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  companyName?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(7)
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @Transform(trimEmail)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(showcaseDescriptionMax)
  showcaseDescription?: string;

  @IsOptional()
  @IsBoolean()
  showWhatsapp?: boolean;
}
