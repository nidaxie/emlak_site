import { Module } from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { GeocodingModule } from '../geocoding/geocoding.module';
import { StorageModule } from '../storage/storage.module';
import { AdminPropertiesController } from './admin-properties.controller';
import { DeveloperPropertiesController } from './developer-properties.controller';
import { PropertiesController } from './properties.controller';
import { PropertiesService } from './properties.service';
import { PropertyImagesService } from './property-images.service';
import { UserPropertiesController } from './user-properties.controller';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    AuditModule,
    StorageModule,
    GeocodingModule,
  ],
  controllers: [
    PropertiesController,
    UserPropertiesController,
    DeveloperPropertiesController,
    AdminPropertiesController,
  ],
  providers: [PropertiesService, PropertyImagesService, RolesGuard],
  exports: [PropertiesService, PropertyImagesService],
})
export class PropertiesModule {}
