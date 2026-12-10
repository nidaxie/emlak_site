// Location rows created by E2E tests stand in for catalog rows. The public
// catalog and address validation accept only rows with a sourceId (FAZ 5.2A),
// so fixtures carry this synthetic, negative id. Real dataset ids are
// positive, and these rows exist only in the emlak_test database
// (see e2e-guard.ts). Tests that need a non-catalog row leave sourceId NULL.
export const TEST_CATALOG_SOURCE_ID = -1;
