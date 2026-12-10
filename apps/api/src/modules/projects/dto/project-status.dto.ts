import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { trimValue } from '../../../common/dto/trim';
import {
  ModerationStatus,
  ProjectStatus,
} from '../../../generated/prisma/enums';

export class UpdateProjectStatusDto {
  @IsIn([ProjectStatus.ACTIVE, ProjectStatus.INACTIVE])
  status!: 'ACTIVE' | 'INACTIVE';
}

export class UpdateProjectModerationDto {
  @IsEnum(ModerationStatus)
  moderationStatus!: ModerationStatus;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
