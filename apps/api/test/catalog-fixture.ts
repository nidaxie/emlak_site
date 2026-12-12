// Location rows created by E2E tests stand in for catalog rows. The public
// catalog and address validation accept only rows with a sourceId (FAZ 5.2A),
// so fixtures carry this synthetic, negative id. Real dataset ids are
// positive, and these rows exist only in the emlak_test database
// (see e2e-guard.ts). Tests that need a non-catalog row leave sourceId NULL.
export const TEST_CATALOG_SOURCE_ID = -1;

// PAKET 4: province/district checks fail closed when no boundary data is
// loaded, and emlak_test has no real boundaries. Test catalog units get
// synthetic ADM1/ADM2 polygons in this clearly labelled dataset instead (no
// test-only code path in the API). By default a unit covers the whole Turkey
// box, so any pin that passes the country check matches its own unit; a test
// that needs a border case passes `holes` (small squares cut out of the
// polygon). Rows are keyed by unit id, so the call is idempotent.
export const TEST_BOUNDARY_DATASET = 'e2e-fixture';
const TURKEY_BOX = { s: 35.8, n: 42.1, w: 25.6, e: 44.9 };

type RawDb = {
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
};

export async function ensureTestBoundaries(
  db: RawDb,
  unit: { cityId: string | null; districtId: string | null },
  options: {
    holes?: Array<{ latitude: number; longitude: number; halfSizeDeg: number }>;
  } = {},
) {
  // Units deleted by earlier runs leave rows without a catalog link.
  await db.$executeRawUnsafe(
    `DELETE FROM admin_boundaries WHERE dataset = $1 AND "cityId" IS NULL`,
    TEST_BOUNDARY_DATASET,
  );
  const box = `ST_MakeEnvelope(${TURKEY_BOX.w}, ${TURKEY_BOX.s}, ${TURKEY_BOX.e}, ${TURKEY_BOX.n}, 4326)`;
  let district = box;
  for (const h of options.holes ?? []) {
    const d = h.halfSizeDeg;
    district = `ST_Difference(${district}, ST_MakeEnvelope(${h.longitude - d}, ${h.latitude - d}, ${h.longitude + d}, ${h.latitude + d}, 4326))`;
  }
  const insert = (
    level: 'ADM1' | 'ADM2',
    sourceId: string,
    geom: string,
    cityId: string,
    districtId: string | null,
    replace: boolean,
  ) =>
    db.$executeRawUnsafe(
      `INSERT INTO admin_boundaries (level, dataset, "sourceId", name, "cityId", "districtId",
         "matchStatus", "isActive", source, license, "sourceVersion", geom)
       VALUES ($1, $2, $3, $3, $4::uuid, $5::uuid, 'MATCHED', true, 'e2e', 'e2e', 'e2e', ST_Multi(${geom}))
       ON CONFLICT (dataset, level, "sourceId") DO ${replace ? 'UPDATE SET geom = EXCLUDED.geom, "isActive" = true' : 'NOTHING'}`,
      level,
      TEST_BOUNDARY_DATASET,
      sourceId,
      cityId,
      districtId,
    );
  if (unit.cityId) {
    await insert('ADM1', unit.cityId, box, unit.cityId, null, false);
    if (unit.districtId) {
      await insert(
        'ADM2',
        unit.districtId,
        district,
        unit.cityId,
        unit.districtId,
        Boolean(options.holes?.length),
      );
    }
  }
}
