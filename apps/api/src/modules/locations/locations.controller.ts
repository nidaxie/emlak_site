import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { LocationsService } from './locations.service';

@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get('cities')
  cities() {
    return this.locations.cities();
  }

  @Get('cities/:cityId/districts')
  districts(@Param('cityId', ParseUUIDPipe) cityId: string) {
    return this.locations.districts(cityId);
  }

  @Get('districts/:districtId/neighborhoods')
  neighborhoods(@Param('districtId', ParseUUIDPipe) districtId: string) {
    return this.locations.neighborhoods(districtId);
  }

  /**
   * PAKET 3: bounding box of a province/district from our own boundary data,
   * used to open the map search on the filtered area (no geocoding call).
   */
  @Get('area-bounds')
  areaBounds(
    @Query('city') city?: string,
    @Query('district') district?: string,
  ) {
    return this.locations.areaBounds(city, district);
  }
}
