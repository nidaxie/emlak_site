import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
} from 'class-validator';

export class RecomputeNeighborhoodDto {
  /** Varsayılan NEIGHBORHOODS. ALL: önce mahalleler, sonra ilan/projeler. */
  @IsOptional()
  @IsIn(['NEIGHBORHOODS', 'LOCATIONS', 'ALL'])
  scope?: 'NEIGHBORHOODS' | 'LOCATIONS' | 'ALL';

  /** Yalnız bu pilot mahalleler; verilmezse güncel olmayanların tümü. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(250)
  @IsUUID('all', { each: true })
  neighborhoodIds?: string[];

  @IsOptional()
  @IsIn(['property', 'project'])
  kind?: 'property' | 'project';

  /** Yalnız bu ilan/projeler (LOCATIONS ve ALL kapsamında). */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  subjectIds?: string[];

  /** Güncel kayıtları da yeniden hesapla. */
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  /** Yalnız etkilenecek kayıtları listeler; hesaplama ve yazma yapmaz. */
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
