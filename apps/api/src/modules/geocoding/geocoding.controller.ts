import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  GeocodeAutocompleteQueryDto,
  GeocodeReverseDto,
  GeocodeSearchDto,
} from './dto/location.dto';
import { LocationService } from './location.service';

// Listing / project owners only; anonymous users never reach the provider.
@Controller('geocoding')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.AGENT, Role.USER, Role.CONTRACTOR, Role.CONSTRUCTION_COMPANY)
export class GeocodingController {
  constructor(private readonly location: LocationService) {}

  @Post('search')
  @HttpCode(200)
  search(@CurrentUser() user: AuthUser, @Body() dto: GeocodeSearchDto) {
    return this.location.search(user, dto.target, dto.id, dto.address);
  }

  @Post('reverse')
  @HttpCode(200)
  reverse(@CurrentUser() user: AuthUser, @Body() dto: GeocodeReverseDto) {
    return this.location.reverse(user, dto.latitude, dto.longitude, dto);
  }

  @Get('autocomplete')
  autocomplete(
    @CurrentUser() user: AuthUser,
    @Query() query: GeocodeAutocompleteQueryDto,
  ) {
    return this.location.autocomplete(
      user,
      query.text,
      query,
      query.limit ?? 5,
    );
  }
}
