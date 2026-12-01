const testDatabaseName = 'emlak_test';
const testStorageMarker = 'yuva-e2e-storage';

function databaseName(connectionString: string) {
  const url = new URL(connectionString);
  return (
    decodeURIComponent(url.pathname.replace(/^\//, '')).split('/')[0] ?? ''
  );
}

const connectionString = process.env.DATABASE_URL ?? '';
const storageRoot = process.env.STORAGE_LOCAL_ROOT ?? '';
const name = connectionString ? databaseName(connectionString) : '';
const normalizedStorage = storageRoot.replaceAll('\\', '/').toLowerCase();

if (name !== testDatabaseName) {
  throw new Error(
    `E2E refused: DATABASE_URL must target ${testDatabaseName}. Refusing to use the development database.`,
  );
}

if (
  !normalizedStorage.includes(testStorageMarker) ||
  normalizedStorage.includes('/app/storage')
) {
  throw new Error(
    'E2E refused: STORAGE_LOCAL_ROOT must be an isolated directory marked yuva-e2e-storage.',
  );
}
