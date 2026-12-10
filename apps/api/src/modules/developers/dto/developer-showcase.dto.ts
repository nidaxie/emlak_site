import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';
import { developerShowcaseLimit } from '../../projects/project-rules';

export class ReplaceShowcasePropertiesDto {
  @IsArray()
  @ArrayMaxSize(developerShowcaseLimit)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  propertyIds!: string[];
}

export class ReplaceShowcaseProjectsDto {
  @IsArray()
  @ArrayMaxSize(developerShowcaseLimit)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  projectIds!: string[];
}
