import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class RecomputeEarthquakeAnalysisDto {
  /** Yalnız bu tür (verilmezse ilanlar ve projeler). */
  @IsOptional()
  @IsIn(['property', 'project'])
  kind?: 'property' | 'project';

  /** Belirli kayıtlar; verilmezse uygun tüm kayıtlar. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids?: string[];

  /** Güncel kayıtları da yeniden hesapla. */
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  /** Yalnız sayım; hesaplama yapılmaz. */
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  limit?: number;
}
