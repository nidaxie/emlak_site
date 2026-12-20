#!/usr/bin/env node
/**
 * FAZ 7 / Paket 2 — yayındaki ilan ve projeler için konuma özel hizmet erişimi.
 * Salt okunur: sonuçları yuvaveriler/processed/neighborhood/location-access.json
 * dosyasına yazar. location_analyses yaşam döngüsüne bağlama Paket 3'tür.
 *
 *   node prisma/analyze-location-access.mjs      (önce analyze-neighborhood-access.mjs --apply)
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { ALGORITHM_VERSION, buildLocationAccess } from '../src/modules/neighborhood-intelligence/analysis/service-access-scoring.ts';

const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;
// Konum onayı kuralı LocationSubjectService ile aynıdır: CONFIRMED + parmak izi eşleşmesi.
const subject = (kind, table, title) => `select '${kind}' kind, t.id, ${title} title, t."neighborhoodId" nid, t.longitude::float8 lon, t.latitude::float8 lat,
  (t."locationStatus"::text = 'CONFIRMED' and t."addressFingerprint" = t."confirmedAddressFingerprint" and t.latitude is not null) confirmed
  from ${table} t where t."deletedAt" is null`;
const rows = await q(`with s as (${subject('listing', 'properties', 't.title')} union all ${subject('project', 'projects', 't.name')})
  select s.*, n.name address_nb, o.nid spatial, o.name spatial_nb, o.pilot, b.id is not null has_boundary, a."overallScore"::float8 nb_score,
    a.indicators->>'accessClass' nb_class, a.indicators->>'status' nb_status, sa.indicators->'sampling'->>'coreUrban' core
  from s left join neighborhoods n on n.id = s.nid left join neighborhood_boundaries b on b."neighborhoodId" = s.nid
  left join lateral (select nb."neighborhoodId" nid, x.name, c.name = 'Konya' and d.name in ('Karatay', 'Meram', 'Selçuklu') pilot
    from neighborhood_boundaries nb join neighborhoods x on x.id = nb."neighborhoodId" join districts d on d.id = x."districtId" join cities c on c.id = d."cityId"
    where ST_Covers(nb.geometry, ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)) order by ST_Area(nb.geometry) limit 1) o on true
  left join neighborhood_analyses a on a."neighborhoodId" = s.nid and a."methodologyVersion" = $1
  left join neighborhood_analyses sa on sa."neighborhoodId" = o.nid and sa."methodologyVersion" = $1
  order by kind, title`, [ALGORITHM_VERSION]);
const out = [];
for (const r of rows) {
  const agreement = !r.nid ? 'NO_CATALOG' : r.spatial === r.nid ? 'MATCH' : !r.spatial || !r.has_boundary ? 'NO_BOUNDARY' : 'MISMATCH';
  const ctx = { locationConfirmed: r.confirmed, insidePilot: Boolean(r.pilot), agreement, coreUrban: r.core === 'true' };
  const t = performance.now();
  const services = r.confirmed && r.pilot ? await q('select * from neighborhood_service_access($1, $2)', [r.lon, r.lat]) : [];
  out.push({ kind: r.kind, id: r.id, title: r.title, coordinate: [r.lon, r.lat], addressNeighborhood: r.address_nb, spatialNeighborhood: r.spatial_nb, agreement,
    // Mahalle endeksi ayrı alan; yalnız konum adres mahallesiyle eşleşiyorsa.
    neighborhoodIndex: agreement === 'MATCH' && r.pilot ? { score: r.nb_score, accessClass: r.nb_class, status: r.nb_status } : null,
    queryMs: Math.round(performance.now() - t), result: buildLocationAccess(ctx, services) });
}
await db.end();
writeFileSync(resolve(import.meta.dirname, '../../../yuvaveriler/processed/neighborhood/location-access.json'), JSON.stringify({ algorithmVersion: ALGORITHM_VERSION, computedAt: new Date().toISOString(), items: out }, null, 1));
const dist = (o, t) => o.result.services.find((s) => s.scoringType === t)?.nearestDistanceM?.toFixed(0) ?? '—';
console.table(out.map((o) => ({ t: o.title.slice(0, 34), addr: o.addressNeighborhood, status: o.result.status, met: o.result.thresholdsMet && `${o.result.thresholdsMet.met}/${o.result.thresholdsMet.evaluated}`,
  nb: o.neighborhoodIndex?.score ?? null, stop: dist(o, 'transit_stop'), hosp: dist(o, 'hospital'), ms: o.queryMs })));
