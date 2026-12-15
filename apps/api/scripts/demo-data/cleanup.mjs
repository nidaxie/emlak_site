// YUVA development data cleanup.
//
//   node apps/api/scripts/demo-data/cleanup.mjs                       dry-run, scope=demo
//   node apps/api/scripts/demo-data/cleanup.mjs --scope=all           dry-run, every app record but admin@mail.com
//   node apps/api/scripts/demo-data/cleanup.mjs --scope=all --apply --confirm=emlak
//
// scope=demo  only the demo accounts in fixtures.mjs and everything they own.
// scope=all   every user except admin@mail.com and everything they own, every
//             stored file row, and orphan files in the storage volume.
//
// Dry-run executes the same DELETE statements inside a transaction and rolls
// it back, so the counts it prints are exact. --apply commits, then removes
// the storage files of the deleted rows. The catalog, boundaries, Elif's
// tables, migrations and audit logs (append-only) are never touched; their
// counts are compared before and after. Any row of property_hazard_assessments
// that would cascade stops the run.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ADMIN_EMAIL,
  WORK_DIR,
  adminSnapshot,
  args,
  assertDevelopment,
  assertSafeKey,
  protectedCounts,
  storageExec,
} from './lib/guard.mjs';
import { DEMO_EMAILS } from './fixtures.mjs';

export async function cleanup({ scope, apply, log = console.log }) {
  if (!['demo', 'all'].includes(scope)) throw new Error(`unknown scope ${scope}`);
  const ctx = await assertDevelopment({ needApi: false });
  const { client } = ctx;
  const adminBefore = await adminSnapshot(client);
  const protectedBefore = await protectedCounts(client);
  const report = { scope, apply, startedAt: new Date().toISOString(), deleted: {}, storage: {} };

  await client.query('begin');
  try {
    await client.query("set local lock_timeout = '5s'");
    const users = await client.query(
      scope === 'all'
        ? `select id, email from users where email <> $1`
        : `select id, email from users where email = any($2::text[]) and email <> $1`,
      scope === 'all' ? [ADMIN_EMAIL] : [ADMIN_EMAIL, DEMO_EMAILS],
    );
    const userIds = users.rows.map((r) => r.id);
    report.users = users.rows.map((r) => r.email).sort();

    const ids = async (sql, params) => (await client.query(sql, params)).rows.map((r) => r.id);
    const agentProfiles = await ids(`select id from agent_profiles where "userId" = any($1::uuid[])`, [userIds]);
    const devProfiles = await ids(`select id from developer_profiles where "userId" = any($1::uuid[])`, [userIds]);
    const projects = await ids(
      `select id from projects where "developerProfileId" = any($1::uuid[])`,
      [devProfiles],
    );
    const properties = await ids(
      `select id from properties
        where "ownerUserId" = any($1::uuid[]) or "agentProfileId" = any($2::uuid[])
           or "developerProfileId" = any($3::uuid[]) or "projectId" = any($4::uuid[])`,
      [userIds, agentProfiles, devProfiles, projects],
    );
    const applications = await ids(`select id from agent_applications where "userId" = any($1::uuid[])`, [userIds]);

    // Elif's hazard assessments cascade from properties: never delete them.
    const hazard = await client.query(
      `select count(*)::int as n from property_hazard_assessments where "propertyId" = any($1::uuid[])`,
      [properties],
    );
    if (hazard.rows[0].n > 0) {
      throw new Error(
        `property_hazard_assessments has ${hazard.rows[0].n} rows for these listings; stopped to protect Elif's data`,
      );
    }

    // Files owned by the rows that go away.
    const fileRows = await client.query(
      `select id, "storageKey" from stored_files where id in (
         select "logoFileId" from agent_profiles where id = any($1::uuid[])
         union select "coverFileId" from agent_profiles where id = any($1::uuid[])
         union select "logoFileId" from developer_profiles where id = any($2::uuid[])
         union select "coverFileId" from developer_profiles where id = any($2::uuid[])
         union select "fileId" from agent_application_documents where "applicationId" = any($3::uuid[])
         union select "fileId" from property_images where "propertyId" = any($4::uuid[])
         union select "fileId" from project_images where "projectId" = any($5::uuid[])
         union select fp."fileId" from project_floor_plans fp
           join project_unit_types ut on ut.id = fp."unitTypeId" where ut."projectId" = any($5::uuid[])
       )`,
      [agentProfiles, devProfiles, applications, properties, projects],
    );

    const del = async (label, sql, params) => {
      const result = await client.query(sql, params);
      report.deleted[label] = (report.deleted[label] ?? 0) + result.rowCount;
    };

    await del('favorites', `delete from favorites where "userId" = any($1::uuid[]) or "propertyId" = any($2::uuid[])`, [userIds, properties]);
    await del('project_favorites', `delete from project_favorites where "userId" = any($1::uuid[]) or "projectId" = any($2::uuid[])`, [userIds, projects]);
    await del('agent_showcase_properties', `delete from agent_showcase_properties where "agentProfileId" = any($1::uuid[]) or "propertyId" = any($2::uuid[])`, [agentProfiles, properties]);
    await del('developer_showcase_properties', `delete from developer_showcase_properties where "developerProfileId" = any($1::uuid[]) or "propertyId" = any($2::uuid[])`, [devProfiles, properties]);
    await del('developer_showcase_projects', `delete from developer_showcase_projects where "developerProfileId" = any($1::uuid[]) or "projectId" = any($2::uuid[])`, [devProfiles, projects]);
    await del('property_images', `delete from property_images where "propertyId" = any($1::uuid[])`, [properties]);
    await del('properties', `delete from properties where id = any($1::uuid[])`, [properties]);
    await del('project_floor_plans', `delete from project_floor_plans where "unitTypeId" in (select id from project_unit_types where "projectId" = any($1::uuid[]))`, [projects]);
    await del('project_images', `delete from project_images where "projectId" = any($1::uuid[])`, [projects]);
    await del('project_unit_types', `delete from project_unit_types where "projectId" = any($1::uuid[])`, [projects]);
    await del('projects', `delete from projects where id = any($1::uuid[])`, [projects]);
    await del('agent_application_documents', `delete from agent_application_documents where "applicationId" = any($1::uuid[])`, [applications]);
    await del('agent_applications', `delete from agent_applications where id = any($1::uuid[])`, [applications]);
    await del('agent_profiles', `delete from agent_profiles where id = any($1::uuid[])`, [agentProfiles]);
    await del('developer_profiles', `delete from developer_profiles where id = any($1::uuid[])`, [devProfiles]);
    await del('auth_sessions', `delete from auth_sessions where "userId" = any($1::uuid[])`, [userIds]);
    if (scope === 'all') {
      // Admin keeps live sessions; only its expired or revoked rows go.
      await del(
        'auth_sessions (admin, expired/revoked)',
        `delete from auth_sessions where "userId" = (select id from users where email = $1)
           and ("revokedAt" is not null or "expiresAt" < now())`,
        [ADMIN_EMAIL],
      );
    }
    await del('users', `delete from users where id = any($1::uuid[]) and email <> $2`, [userIds, ADMIN_EMAIL]);

    let keys = fileRows.rows.map((r) => r.storageKey);
    await del('stored_files', `delete from stored_files where id = any($1::uuid[])`, [fileRows.rows.map((r) => r.id)]);
    if (scope === 'all') {
      // Every remaining stored file row is now unreferenced (old soft-deleted
      // images and documents). Check, then delete them as well.
      const referenced = await client.query(`
        select count(*)::int as n from stored_files f where
          exists (select 1 from agent_profiles p where p."logoFileId" = f.id or p."coverFileId" = f.id)
          or exists (select 1 from developer_profiles p where p."logoFileId" = f.id or p."coverFileId" = f.id)
          or exists (select 1 from agent_application_documents d where d."fileId" = f.id)
          or exists (select 1 from property_images i where i."fileId" = f.id)
          or exists (select 1 from project_images i where i."fileId" = f.id)
          or exists (select 1 from project_floor_plans i where i."fileId" = f.id)`);
      if (referenced.rows[0].n > 0) throw new Error('referenced stored_files remain after scope=all cleanup');
      const rest = await client.query(`delete from stored_files returning "storageKey"`);
      report.deleted['stored_files (orphan rows)'] = rest.rowCount;
      keys = keys.concat(rest.rows.map((r) => r.storageKey));
    }

    const adminAfter = await adminSnapshot(client);
    if (adminAfter !== adminBefore) throw new Error(`${ADMIN_EMAIL} row changed; rolled back`);
    const protectedAfter = await protectedCounts(client);
    for (const [table, n] of Object.entries(protectedBefore)) {
      if (protectedAfter[table] !== n) throw new Error(`protected table ${table} changed ${n} -> ${protectedAfter[table]}`);
    }

    if (!apply) {
      await client.query('rollback');
      report.result = 'DRY-RUN (rolled back)';
    } else {
      await client.query('commit');
      report.result = 'COMMITTED';
    }

    // Storage: the volume of the running API container.
    const onDisk = storageExec(
      'cd /app/storage && find agents properties developers projects -type f 2>/dev/null || true',
    )
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const remaining = new Set(
      (await client.query(`select "storageKey" from stored_files`)).rows.map((r) => r.storageKey),
    );
    const keySet = new Set(keys);
    const toRemove = onDisk.filter((key) =>
      apply ? !remaining.has(key) && (scope === 'all' || keySet.has(key)) : keySet.has(key) || (scope === 'all'),
    );
    report.storage = {
      filesOnDisk: onDisk.length,
      rowsWithMissingFile: keys.filter((key) => !onDisk.includes(key)).length,
      toRemove: toRemove.length,
    };
    if (apply && toRemove.length > 0) {
      const list = toRemove.map(assertSafeKey).join('\n');
      storageExec('cd /app/storage && xargs -r rm -f --', list);
      storageExec('cd /app/storage && find agents properties developers projects -mindepth 1 -type d -empty -delete 2>/dev/null || true');
      const left = storageExec('cd /app/storage && find agents properties developers projects -type f 2>/dev/null | wc -l || true').trim();
      report.storage.removed = toRemove.length;
      report.storage.filesLeft = Number(left);
    }

    report.admin = adminAfter === adminBefore ? 'UNCHANGED' : 'CHANGED';
    report.protectedTables = protectedBefore;
    report.finishedAt = new Date().toISOString();
    mkdirSync(WORK_DIR, { recursive: true });
    const file = resolve(WORK_DIR, `cleanup-${scope}-${apply ? 'apply' : 'dryrun'}-${Date.now()}.json`);
    writeFileSync(file, JSON.stringify(report, null, 2));
    log(JSON.stringify({ ...report, users: `${report.users.length} kullanıcı`, protectedTables: undefined }, null, 2));
    log(`manifest: ${file}`);
    return report;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const a = args();
  const scope = a.value('scope') ?? 'demo';
  const apply = a.has('apply');
  if (apply && a.value('confirm') !== 'emlak') {
    console.error('--apply için --confirm=emlak gerekir');
    process.exit(2);
  }
  cleanup({ scope, apply }).catch((error) => {
    console.error(`[cleanup] HATA: ${error.message}`);
    process.exit(1);
  });
}
