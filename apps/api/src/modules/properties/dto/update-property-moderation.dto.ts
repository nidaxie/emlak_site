import { Transform } from 'class-transformer';
import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { trimValue } from '../../../common/dto/trim';
import { ModerationStatus } from '../../../generated/prisma/enums';

export class UpdatePropertyModerationDto {
  @IsEnum(ModerationStatus)
  moderationStatus!: ModerationStatus;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
