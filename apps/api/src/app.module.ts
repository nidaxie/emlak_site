import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { resolve } from 'node:path';
import { validateEnv } from './config/env.validation';
import { PrismaModule } from './database/prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { HazardsModule } from './modules/hazards/hazards.module';
import { SpatialModule } from './modules/spatial/spatial.module';
import { AgentApplicationsModule } from './modules/agent-applications/agent-applications.module';
import { AgentsModule } from './modules/agents/agents.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { DevelopersModule } from './modules/developers/developers.module';
import { FavoritesModule } from './modules/favorites/favorites.module';
import { GeocodingModule } from './modules/geocoding/geocoding.module';
import { LocationsModule } from './modules/locations/locations.module';
import { NeighborhoodIntelligenceModule } from './modules/neighborhood-intelligence/neighborhood-intelligence.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { PropertiesModule } from './modules/properties/properties.module';
import { StorageModule } from './modules/storage/storage.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        resolve(process.cwd(), '../../.env'),
        resolve(process.cwd(), '.env'),
      ],
      validate: validateEnv,
    }),
    PrismaModule,
    HealthModule,
    SpatialModule,
    HazardsModule,
    AuthModule,
    UsersModule,
    AuditModule,
    StorageModule,
    AgentApplicationsModule,
    AgentsModule,
    PropertiesModule,
    ProjectsModule,
    DevelopersModule,
    FavoritesModule,
    GeocodingModule,
    LocationsModule,
    NeighborhoodIntelligenceModule,
  ],
})
export class AppModule {}
