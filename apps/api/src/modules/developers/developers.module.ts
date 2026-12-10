import { Module } from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { ProjectsModule } from '../projects/projects.module';
import { PropertiesModule } from '../properties/properties.module';
import { StorageModule } from '../storage/storage.module';
import { AdminDevelopersController } from './admin-developers.controller';
import { DevelopersController } from './developers.controller';
import { DevelopersService } from './developers.service';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    AuditModule,
    StorageModule,
    PropertiesModule,
    ProjectsModule,
  ],
  controllers: [DevelopersController, AdminDevelopersController],
  providers: [DevelopersService, RolesGuard],
})
export class DevelopersModule {}
