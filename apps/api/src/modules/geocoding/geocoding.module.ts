import { Logger, Module } from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { readGeocodingConfig } from './geocoding.config';
import { GeocodingController } from './geocoding.controller';
import { GeocodingService } from './geocoding.service';
import { GEOCODING_CONFIG, GEOCODING_PROVIDER } from './geocoding.tokens';
import { LocationService } from './location.service';
import { FixtureGeocodingProvider } from './providers/fixture.provider';
import { GeoapifyProvider } from './providers/geoapify.provider';
import type { GeocodingConfig } from './geocoding.config';
import { TurkeyBoundaryService } from './turkey-boundary.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [GeocodingController],
  providers: [
    { provide: GEOCODING_CONFIG, useFactory: () => readGeocodingConfig() },
    {
      provide: GEOCODING_PROVIDER,
      inject: [GEOCODING_CONFIG],
      useFactory: (config: GeocodingConfig) => {
        if (config.provider === 'fixture')
          return new FixtureGeocodingProvider();
        if (!config.apiKey) {
          new Logger('GeocodingModule').warn(
            'GEOAPIFY_API_KEY is not set: geocoding answers GEOCODING_UNAVAILABLE, manual pins still work',
          );
        }
        return new GeoapifyProvider(config.apiKey);
      },
    },
    GeocodingService,
    LocationService,
    TurkeyBoundaryService,
    RolesGuard,
  ],
  exports: [
    GeocodingService,
    LocationService,
    TurkeyBoundaryService,
    GEOCODING_PROVIDER,
  ],
})
export class GeocodingModule {}
