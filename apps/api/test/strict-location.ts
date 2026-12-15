import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { ensureTestBoundaries } from './catalog-fixture';

// Fixtures for LOCATION_PUBLISH_MODE=strict (the default since Paket 2).
// Coordinates are no longer written directly: a listing gets a structured
// address and its owner confirms the location with a manual pin through the
// real PUT …/:id/location endpoint, exactly as the editor does. Without a
// geocoding provider the pin is checked against the Turkey boundary and the
// synthetic province/district polygons of catalog-fixture.ts.

/** A complete BUILDING address; spread it in place of the old `address`. */
export const TEST_STRUCTURED_ADDRESS = {
  addressKind: 'BUILDING',
  street: 'Test Caddesi',
  buildingNo: '1',
} as const;

/** A point inside the Turkey boundary (Konya). */
export const TEST_PIN = { latitude: 37.874321, longitude: 32.49321 } as const;

type Target = 'property' | 'project';

/**
 * Confirms the location of a listing/project as its owner. `base` is the
 * owner route, e.g. '/api/v1/properties' or '/api/v1/user-properties'.
 */
export async function confirmTestLocation(
  server: App,
  prisma: PrismaService,
  base: string,
  id: string,
  token: string,
  options: {
    target?: Target;
    point?: { latitude: number; longitude: number };
    /** For tests whose record is meant to stay unpublishable. */
    allowFailure?: boolean;
  } = {},
) {
  const row =
    options.target === 'project'
      ? await prisma.project.findUniqueOrThrow({
          where: { id },
          select: { addressFingerprint: true, cityId: true, districtId: true },
        })
      : await prisma.property.findUniqueOrThrow({
          where: { id },
          select: { addressFingerprint: true, cityId: true, districtId: true },
        });
  // Province/district checks fail closed: give the test unit a polygon.
  await ensureTestBoundaries(prisma, row);
  const response = await request(server)
    .put(`${base}/${id}/location`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      addressFingerprint: row.addressFingerprint,
      ...(options.point ?? TEST_PIN),
    });
  if (response.status !== 200 && !options.allowFailure) {
    throw new Error(
      `location confirmation failed: ${response.status} ${JSON.stringify(response.body)}`,
    );
  }
  return response;
}

/** LAND listings: ada/parsel, no door number, not in a site. */
export const TEST_PARCEL_ADDRESS = {
  addressKind: 'PARCEL',
  buildingNo: null,
  buildingName: null,
  siteName: null,
  blockName: null,
  siteHasMultipleBlocks: null,
  cadastralBlock: '101',
  parcelNumber: '5',
  inSite: false,
} as const;
