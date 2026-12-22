import { lazy, Suspense, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, RefreshCw, X } from 'lucide-react';
import { EarthquakeAnalysisTab } from '@/components/analysis/earthquake-analysis-tab';
import { TONE_CLASSES, HAZARD_TONE, formatCount, formatDate, formatDateTime, formatPga, formatScore } from '@/components/analysis/earthquake-presentation';
import { earthquakeKeys } from '@/hooks/use-earthquake-analysis';
import { ApiRequestError } from '@/lib/api-client';
import { earthquakeAnalysisApi, type AnalysisSubjectKind } from '@/services/earthquake-analysis';
import type { EarthquakeAdminAnalysisItem, EarthquakeRecomputeResult, LocationAnalysisStatus } from '@/types/api';

// Harita (Leaflet) yalnız bu sayfa açılınca yüklenir.
const AdminEarthquakeMap = lazy(() => import('./admin-earthquake-map').then((m) => ({ default: m.AdminEarthquakeMap })));
type Selected = Pick<EarthquakeAdminAnalysisItem, 'kind' | 'subjectId' | 'title' | 'computedAt'>;

// FAZ 6 Paket 3: deprem analizi yönetimi. Önceki (FAZ 5) bileşen eski
// /hazards/properties/:id cevabını ve DBSCAN kümelerini gösteriyordu ve hiçbir
// rotaya bağlı değildi; Paket 2 analiz motoruna bağlı bu sade ekranla
// değiştirildi. Tüm uç noktalar JWT + ADMIN rolü ister.

const STATUS_OPTIONS: Array<[LocationAnalysisStatus | '', string]> = [
  ['', 'Tüm durumlar'],
  ['COMPLETED', 'Tamamlandı'],
  ['PARTIAL', 'Kısmi veri'],
  ['STALE', 'Güncelliğini kaybetmiş'],
  ['FAILED', 'Başarısız'],
  ['NO_DATA', 'Veri mevcut değil'],
  ['RUNNING', 'Hesaplanıyor'],
  ['PENDING', 'Bekliyor'],
];

const adminKeys = {
  sources: ['admin-earthquake', 'sources'] as const,
  stats: ['admin-earthquake', 'stats'] as const,
  list: (q: object) => ['admin-earthquake', 'list', q] as const,
};

const message = (error: unknown) => (error instanceof ApiRequestError ? error.message : 'İşlem tamamlanamadı.');

export function AdminEarthquakeAnalysis() {
  const qc = useQueryClient();
  const [kind, setKind] = useState<AnalysisSubjectKind | ''>('');
  const [status, setStatus] = useState<LocationAnalysisStatus | ''>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Selected | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const inspect = (item: Selected) => {
    setSelected(item);
    window.requestAnimationFrame(() => detailRef.current?.focus());
  };
  const [lastRun, setLastRun] = useState<EarthquakeRecomputeResult | null>(null);
  const query = { kind: kind || undefined, status: status || undefined, page, limit: 20 };

  const sources = useQuery({ queryKey: adminKeys.sources, queryFn: earthquakeAnalysisApi.sources });
  const stats = useQuery({ queryKey: adminKeys.stats, queryFn: earthquakeAnalysisApi.adminStats });
  const list = useQuery({ queryKey: adminKeys.list(query), queryFn: () => earthquakeAnalysisApi.adminList(query), placeholderData: keepPreviousData });

  const recompute = useMutation({
    mutationFn: earthquakeAnalysisApi.recompute,
    onSuccess: (result) => {
      setLastRun(result);
      if (!result.dryRun) {
        void qc.invalidateQueries({ queryKey: ['admin-earthquake'] });
        void qc.invalidateQueries({ queryKey: earthquakeKeys.all });
      }
    },
  });

  const counts = stats.data?.counts ?? [];
  const sum = (filter: (c: (typeof counts)[number]) => boolean) => counts.filter(filter).reduce((n, c) => n + c.count, 0);
  const current = sum((c) => c.current && (c.status === 'COMPLETED' || c.status === 'PARTIAL'));
  const outdated = sum((c) => c.status === 'STALE' || (!c.current && ['COMPLETED', 'PARTIAL', 'NO_DATA'].includes(c.status)));
  const failed = sum((c) => c.status === 'FAILED');
  const total = sum(() => true);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.limit)) : 1;

  return (
    <div className="grid gap-6 [&>*]:min-w-0" data-testid="admin-earthquake-analysis">
      <div>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">YUVA · Deprem</p>
        <h1 className="mt-1 font-display text-3xl font-extrabold">Deprem Analizi</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">İlan ve konut projelerinin göreli deprem tehlikesi analizleri. Puan, AFAD Türkiye Deprem Tehlike Haritası’ndaki yer ivmesi değerinin (DD-2, PGA) Türkiye içindeki sırasını gösterir; bina riski veya deprem tahmini değildir.</p>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Analiz durumu">
        <Stat label="Toplam analiz" value={stats.data ? formatCount(total) : '—'} testId="stat-eq-total" />
        <Stat label="Güncel (tamamlandı/kısmi)" value={stats.data ? formatCount(current) : '—'} testId="stat-eq-current" />
        <Stat label="Güncelliğini kaybetmiş" value={stats.data ? formatCount(outdated) : '—'} testId="stat-eq-stale" />
        <Stat label="Başarısız" value={stats.data ? formatCount(failed) : '—'} testId="stat-eq-failed" />
      </section>

      <Suspense fallback={<div className="skeleton h-[560px]" aria-busy="true" aria-label="Deprem haritası yükleniyor" />}>
        <AdminEarthquakeMap selectedId={selected?.subjectId ?? null} onSelect={inspect} />
      </Suspense>

      {selected && (
        <section ref={detailRef} tabIndex={-1} className="surface scroll-mt-24 p-5 outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-labelledby="eq-detail-title" data-testid="admin-eq-detail">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><Activity size={14} />{selected.kind === 'property' ? 'İlan' : 'Konut projesi'} analizi</p>
              <h2 id="eq-detail-title" className="font-display text-xl font-bold">{selected.title ?? selected.subjectId}</h2>
            </div>
            <button type="button" onClick={() => setSelected(null)} aria-label="Analiz ayrıntısını kapat" className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted"><X size={18} /></button>
          </div>
          <div className="mt-4">
            <EarthquakeAnalysisTab key={`${selected.kind}:${selected.subjectId}`} subject={{ kind: selected.kind, id: selected.subjectId, locationKey: `admin:${selected.computedAt ?? ''}` }} subjectName={selected.kind === 'property' ? 'ilan' : 'proje'} />
          </div>
        </section>
      )}

      <section className="surface p-5" aria-labelledby="eq-sources-title" data-testid="admin-eq-sources">
        <h2 id="eq-sources-title" className="font-display text-xl font-bold">Veri kaynakları ve sürümler</h2>
        {sources.isLoading ? <div className="skeleton mt-3 h-24" /> : sources.error ? <p className="mt-3 text-sm text-destructive">{message(sources.error)}</p> : sources.data && (
          <>
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
              <Row label="Algoritma sürümü" value={sources.data.algorithmVersion} testId="text-eq-algorithm" />
              <Row label="Veri sürümü" value={sources.data.dataVersion} />
              <Row label="Referans dağılımı" value={sources.data.reference ? `${sources.data.reference.code} · ${formatCount(sources.data.reference.sampleCount)} nokta · ${formatCount(sources.data.reference.gridSpacingM / 1000)} km` : 'Etkin referans yok'} />
              <Row label="Tekil deprem olayı" value={formatCount(sources.data.catalog.canonicalEvents)} testId="text-eq-events" />
              <Row label="Katalog aralığı" value={`${formatDate(sources.data.catalog.firstEventAt)} – ${formatDate(sources.data.catalog.lastEventAt)}`} />
              <Row label="Son ön işleme" value={formatDateTime(sources.data.catalog.lastPreprocessedAt)} />
              <Row label="Fay segmenti" value={formatCount(sources.data.faults.segments)} />
            </dl>
            <div className="mt-4 overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Kod</th><th>Kaynak</th><th>Sürüm</th><th>Alınma</th></tr></thead>
                <tbody>{sources.data.sources.map((s) => <tr key={s.code}><td className="font-mono text-xs">{s.code}</td><td>{s.name}</td><td>{s.datasetVersion ?? '—'}</td><td>{formatDate(s.retrievedAt)}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="mt-3 rounded-xl bg-[#fbf1d3] p-3 text-xs text-[#6b4e00]">{sources.data.licensing}</p>
          </>
        )}
      </section>

      <section className="surface p-5" aria-labelledby="eq-recompute-title">
        <h2 id="eq-recompute-title" className="font-display text-xl font-bold">Yeniden hesaplama</h2>
        <p className="mt-1 text-sm text-muted-foreground">Yayındaki ve konumu doğrulanmış kayıtlar için eksik veya güncelliğini kaybetmiş analizleri hesaplar. Güncel analizler atlanır; yalnız yerel veriler kullanılır.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={recompute.isPending} onClick={() => recompute.mutate({ dryRun: true })} className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold disabled:opacity-60" data-testid="button-eq-dry-run">Kontrol et (değişiklik yapmaz)</button>
          <button type="button" disabled={recompute.isPending} onClick={() => recompute.mutate({})} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white disabled:opacity-60" data-testid="button-eq-recompute"><RefreshCw size={16} className={recompute.isPending ? 'animate-spin' : ''} />Eksik ve eskiyenleri hesapla</button>
        </div>
        {recompute.error && <p role="alert" className="mt-3 text-sm text-destructive">{message(recompute.error)}</p>}
        {lastRun && (
          <p className="mt-3 rounded-xl bg-muted p-3 text-sm" role="status" data-testid="text-eq-recompute-result">
            {lastRun.dryRun ? 'Kontrol' : 'Hesaplama'}: {formatCount(lastRun.examined)} kayıt incelendi, {formatCount(lastRun.eligible)} uygun, {formatCount(lastRun.alreadyFresh)} zaten güncel, {formatCount(lastRun.computed)} hesaplandı, {formatCount(lastRun.failed)} başarısız; {formatCount(lastRun.skippedNotPublic)} yayında değil, {formatCount(lastRun.skippedLocationNotConfirmed)} konumu doğrulanmamış. ({formatCount(lastRun.elapsedMs)} ms)
          </p>
        )}
      </section>

      <section className="surface p-5" aria-labelledby="eq-list-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="eq-list-title" className="font-display text-xl font-bold">Analizler</h2>
          <div className="flex flex-wrap gap-2">
            <label className="text-xs font-semibold text-muted-foreground">Tür
              <select className="mt-1 block h-10 rounded-lg border border-border bg-card px-2 text-sm" value={kind} onChange={(e) => { setKind(e.target.value as AnalysisSubjectKind | ''); setPage(1); }} data-testid="select-eq-kind">
                <option value="">İlan ve proje</option><option value="property">İlanlar</option><option value="project">Konut projeleri</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-muted-foreground">Durum
              <select className="mt-1 block h-10 rounded-lg border border-border bg-card px-2 text-sm" value={status} onChange={(e) => { setStatus(e.target.value as LocationAnalysisStatus | ''); setPage(1); }} data-testid="select-eq-status">
                {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>
        {list.error ? <p className="mt-3 text-sm text-destructive">{message(list.error)}</p> : (
          <div className="relative mt-3 overflow-x-auto">
            <table className="data-table" data-testid="table-eq-analyses">
              <thead><tr><th>Kayıt</th><th>Durum</th><th>Skor</th><th>PGA</th><th>Hesaplanma</th><th>Sürüm</th><th><span className="sr-only">İşlemler</span></th></tr></thead>
              <tbody>
                {list.isLoading && <tr><td colSpan={7}><div className="skeleton h-10" /></td></tr>}
                {list.data?.items.length === 0 && <tr><td colSpan={7} className="text-center text-muted-foreground">Bu filtrede analiz yok.</td></tr>}
                {list.data?.items.map((item) => (
                  <tr key={item.id}>
                    <td className="max-w-[18rem] !whitespace-normal">
                      <p className="font-semibold">{item.title ?? (item.kind === 'property' ? 'İlan' : 'Konut projesi')}</p>
                      <p className="text-xs text-muted-foreground">{item.kind === 'property' ? 'İlan' : 'Proje'} · {[item.district, item.city].filter(Boolean).join(', ') || '—'}</p>
                    </td>
                    <td>{item.statusLabel}{item.error && <span className="block max-w-[14rem] truncate text-xs text-destructive" title={item.error}>{item.error}</span>}</td>
                    <td>{item.score == null || !item.scoreClass ? '—' : <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${TONE_CLASSES[HAZARD_TONE[item.scoreClass]].badge}`}>{formatScore(item.score)}</span>}</td>
                    <td>{item.pga == null ? '—' : formatPga(item.pga)}</td>
                    <td>{formatDateTime(item.computedAt)}<span className="block text-xs text-muted-foreground">{item.attempts} deneme</span></td>
                    <td className="font-mono text-xs">{item.algorithmVersion ?? '—'}<span className="block text-muted-foreground">{item.dataVersion ?? '—'}</span></td>
                    <td>
                      <div className="flex gap-2">
                        <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold" onClick={() => inspect(item)} data-testid={`button-eq-inspect-${item.subjectId}`}>İncele</button>
                        <button type="button" disabled={recompute.isPending} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold disabled:opacity-60" onClick={() => recompute.mutate({ kind: item.kind, ids: [item.subjectId], force: true })} data-testid={`button-eq-recompute-${item.subjectId}`}>Yeniden hesapla</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && list.data.total > list.data.limit && (
          <div className="mt-3 flex items-center justify-end gap-2 text-sm">
            <button type="button" className="page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Önceki sayfa">‹</button>
            <span>{page} / {pages}</span>
            <button type="button" className="page-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Sonraki sayfa">›</button>
          </div>
        )}
      </section>

    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return <div className="surface p-4" data-testid={testId}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-display text-2xl font-extrabold">{value}</p></div>;
}

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold [overflow-wrap:anywhere]" data-testid={testId}>{value}</dd></div>;
}
