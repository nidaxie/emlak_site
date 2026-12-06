import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';
import { showcaseLimit } from '../public-agent-query';

export class ReplaceAgentShowcaseDto {
  @IsArray()
  @ArrayMaxSize(showcaseLimit)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  propertyIds!: string[];
}
