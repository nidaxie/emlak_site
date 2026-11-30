import { Module } from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { AfadService } from './afad.service';
import { HazardsController } from './hazards.controller';
import { HazardsService } from './hazards.service';
import { UsgsService } from './usgs.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [HazardsController],
  providers: [HazardsService, AfadService, UsgsService, RolesGuard],
  exports: [HazardsService, AfadService, UsgsService],
})
export class HazardsModule {}
