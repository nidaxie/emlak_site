import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { formatCount, formatDateTime } from '@/components/analysis/earthquake-presentation';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ApiRequestError } from '@/lib/api-client';
import { neighborhoodIntelligenceService as api } from '@/services/neighborhood-intelligence';
import type { NeighborhoodRecomputeRequest, NeighborhoodRecomputeResponse } from '@/types/api';

// Mahalle Endeksi yönetim ekranının ortak sorgu anahtarları ve yeniden
// hesaplama bölümü. İş API'de arka planda çalışır; yalnız sürerken yoklanır.

export const adminNeighborhoodKeys = {
  all: ['admin-neighborhood'] as const,
  summary: ['admin-neighborhood', 'summary'] as const,
  boundaries: ['admin-neighborhood', 'boundaries'] as const,
  list: (q: object) => ['admin-neighborhood', 'list', q] as const,
  detail: (id: string) => ['admin-neighborhood', 'detail', id] as const,
  job: ['admin-neighborhood', 'job'] as const,
};
export const errorText = (error: unknown) => (error instanceof ApiRequestError ? error.message : 'İşlem tamamlanamadı.');
export const retry = (count: number, error: unknown) => !(error instanceof ApiRequestError && error.status < 500) && count < 2;
export const cardClass = 'rounded-xl border bg-card shadow-sm';
export const controlClass = 'mt-1 block h-10 w-full rounded-lg border bg-background px-3 text-sm font-normal text-foreground';

export function FilterLabel({ text, children }: { text: string; children: ReactNode }) {
  return <label className="block min-w-0 text-xs font-semibold text-muted-foreground">{text}{children}</label>;
}

/** 409: aynı anda tek iş çalışır. */
const recomputeError = (error: unknown) =>
  error instanceof ApiRequestError && error.status === 409 ? 'Bir yeniden hesaplama zaten sürüyor; bitmesini bekleyin.' : errorText(error);

const TARGET_REASON: Record<string, string> = {
  FORCED: 'güncel, yeniden hesaplanacak',
  STALE: 'güncelliğini yitirmiş',
  FAILED: 'önceki hesap başarısız',
  NOT_ANALYSED: 'analizi yok',
  DATA_UNAVAILABLE: 'analizi yok',
  PENDING: 'bekliyor',
  RUNNING: 'yarım kalmış',
};
const JOB_STATUS = {
  RUNNING: 'Hesaplama sürüyor',
  COMPLETED: 'Hesaplama tamamlandı',
  COMPLETED_WITH_ERRORS: 'Hesaplama hatalarla bitti',
  CANCELLED: 'Hesaplama yarıda kesildi',
} as const;

function useJob() {
  return useQuery({
    queryKey: adminNeighborhoodKeys.job,
    queryFn: api.recomputeStatus,
    retry,
    refetchInterval: (query) => (query.state.data?.job?.status === 'RUNNING' ? 1500 : false),
  });
}

function useRecompute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.recompute,
    onSuccess: (result) => {
      if (result.job) qc.setQueryData(adminNeighborhoodKeys.job, { job: result.job });
    },
    // 409: başka bir iş sürüyor olabilir; durumu göster.
    onError: () => void qc.invalidateQueries({ queryKey: adminNeighborhoodKeys.job }),
  });
}

function JobStatus({ testId, jobId }: { testId: string; jobId?: string }) {
  const job = useJob().data?.job;
  if (!job || (jobId && job.id !== jobId)) return null;
  const part = (label: string, p: { total: number; succeeded: number; failed: number }) =>
    p.total ? `${label}: ${formatCount(p.succeeded)} / ${formatCount(p.total)}${p.failed ? `, ${formatCount(p.failed)} başarısız` : ''}` : null;
  const bad = job.status === 'COMPLETED_WITH_ERRORS' || job.status === 'CANCELLED';
  return (
    <div className={`mt-3 rounded-xl p-3 text-sm ${bad ? 'bg-[#f8dfdb] text-[#8a2418]' : 'bg-muted'}`} role="status" data-testid={testId} data-status={job.status}>
      <p className="font-semibold">{JOB_STATUS[job.status]}</p>
      <p>
        {[part('Mahalle', job.neighborhoods), part('İlan ve proje', job.locations)].filter(Boolean).join(' · ') || 'Hesaplanacak kayıt yoktu.'}
        {job.finishedAt ? ` · ${formatDateTime(job.finishedAt)}` : ''}
      </p>
      {job.failures.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {job.failures.slice(0, 5).map((failure, index) => (
            <li key={index}>{failure.kind === 'neighborhood' ? 'Mahalle' : failure.kind === 'property' ? 'İlan' : 'Proje'} ({failure.ids.length}): {failure.error}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SingleRecompute({ id }: { id: string }) {
  const recompute = useRecompute();
  const running = useJob().data?.job?.status === 'RUNNING';
  return (
    <div className="mt-4 border-t pt-4">
      <button
        type="button"
        disabled={recompute.isPending || running}
        onClick={() => recompute.mutate({ scope: 'NEIGHBORHOODS', neighborhoodIds: [id], force: true })}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-semibold disabled:opacity-60"
        data-testid="button-nbh-recompute-single"
      >
        <RefreshCw size={16} className={recompute.isPending || running ? 'animate-spin' : ''} aria-hidden="true" />Bu mahalleyi yeniden hesapla
      </button>
      {!!recompute.error && <p role="alert" className="mt-3 text-sm text-destructive">{recomputeError(recompute.error)}</p>}
      {recompute.data?.job && <JobStatus testId="status-nbh-single" jobId={recompute.data.job.id} />}
    </div>
  );
}

type Scope = NonNullable<NeighborhoodRecomputeRequest['scope']>;

export function RecomputeSection({ onFinished }: { onFinished: () => void }) {
  const [scope, setScope] = useState<Scope>('NEIGHBORHOODS');
  const [kind, setKind] = useState<'' | 'property' | 'project'>('');
  const [force, setForce] = useState(false);
  const [preview, setPreview] = useState<NeighborhoodRecomputeResponse | null>(null);
  const [confirming, setConfirming] = useState(false);
  const dryRun = useMutation({ mutationFn: api.recompute, onSuccess: setPreview });
  const start = useRecompute();
  const job = useJob().data?.job;
  const running = job?.status === 'RUNNING';

  // İş bitince (bu bölümden veya tek mahalle düğmesinden) veriler yenilenir.
  const watched = useRef<string | null>(null);
  useEffect(() => {
    if (!job) return;
    if (job.status === 'RUNNING') watched.current = job.id;
    else if (watched.current === job.id) {
      watched.current = null;
      onFinished();
    }
  }, [job, onFinished]);

  const body: NeighborhoodRecomputeRequest = { scope, force, ...(scope !== 'NEIGHBORHOODS' && kind ? { kind } : {}) };
  // Kapsam değişince eski ön izleme onaylanamaz.
  const reset = () => {
    setPreview(null);
    dryRun.reset();
    start.reset();
  };
  const plan = preview?.plan;
  const total = plan ? plan.neighborhoods.count + plan.locations.count : 0;
  const targets = plan
    ? [
        ...plan.neighborhoods.targets.map((t) => ({ id: t.id, text: `${t.name} (${t.districtName})`, reason: t.reason })),
        ...plan.locations.targets.map((t) => ({ id: t.id, text: `${t.kind === 'property' ? 'İlan' : 'Proje'}: ${t.name}`, reason: t.reason })),
      ]
    : [];
  const skipped = plan?.locations.skipped;
  const error = dryRun.error ?? start.error;

  return (
    <section className={`${cardClass} p-5`} aria-labelledby="nbh-recompute-title" data-testid="section-nbh-recompute">
      <h2 id="nbh-recompute-title" className="font-semibold">Yeniden hesaplama</h2>
      <p className="mt-1 text-sm text-muted-foreground">Önce etkilenecek kayıtları kontrol edin. Varsayılan olarak yalnız eksik veya güncelliğini yitirmiş analizler hesaplanır; her işlem denetim kaydına yazılır.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <FilterLabel text="Kapsam">
          <select value={scope} onChange={(e) => { setScope(e.target.value as Scope); reset(); }} className={controlClass} data-testid="select-nbh-recompute-scope">
            <option value="NEIGHBORHOODS">Mahalle endeksleri</option>
            <option value="LOCATIONS">İlan ve proje analizleri</option>
            <option value="ALL">Tümü</option>
          </select>
        </FilterLabel>
        {scope !== 'NEIGHBORHOODS' && (
          <FilterLabel text="Kayıt türü">
            <select value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); reset(); }} className={controlClass} data-testid="select-nbh-recompute-kind">
              <option value="">İlan ve proje</option>
              <option value="property">Yalnız ilanlar</option>
              <option value="project">Yalnız projeler</option>
            </select>
          </FilterLabel>
        )}
        <label className="inline-flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={force} onChange={(e) => { setForce(e.target.checked); reset(); }} className="h-4 w-4 accent-[hsl(170_32%_29%)]" data-testid="toggle-nbh-recompute-force" />
          Güncel olanları da yeniden hesapla
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={dryRun.isPending || start.isPending} onClick={() => { start.reset(); dryRun.mutate({ ...body, dryRun: true }); }} className="min-h-11 rounded-xl border px-4 text-sm font-semibold disabled:opacity-60" data-testid="button-nbh-dry-run">
          {dryRun.isPending ? 'Kontrol ediliyor…' : 'Kontrol et (değişiklik yapmaz)'}
        </button>
        <button type="button" disabled={!plan || total === 0 || running || start.isPending || dryRun.isPending} onClick={() => setConfirming(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white disabled:opacity-60" data-testid="button-nbh-recompute">
          <RefreshCw size={16} className={running || start.isPending ? 'animate-spin' : ''} aria-hidden="true" />Hesaplamayı başlat
        </button>
      </div>
      {!!error && <p role="alert" className="mt-3 text-sm text-destructive" data-testid="error-nbh-recompute">{recomputeError(error)}</p>}
      {plan && (
        <div className="mt-3 rounded-xl border p-3 text-sm" role="status" data-testid="text-nbh-dry-run">
          <p className="font-semibold">{total === 0 ? 'Hesaplanacak kayıt yok; seçilen kapsam güncel.' : `${formatCount(plan.neighborhoods.count)} mahalle, ${formatCount(plan.locations.count)} ilan ve proje hesaplanacak.`}</p>
          {skipped && <p className="mt-1 text-xs text-muted-foreground">{formatCount(skipped.examined)} kayıt incelendi; {formatCount(skipped.alreadyFresh)} güncel, {formatCount(skipped.skippedNotPublic)} yayında değil, {formatCount(skipped.skippedLocationNotConfirmed)} konumu doğrulanmamış.</p>}
          {targets.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer font-semibold text-primary">Etkilenecek kayıtlar</summary>
              <ul className="mt-2 max-h-56 list-disc overflow-auto pl-5">{targets.map((t) => <li key={t.id}>{t.text}: {TARGET_REASON[t.reason] ?? t.reason}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      <JobStatus testId="status-nbh-job" />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Yeniden hesaplama başlatılsın mı?</AlertDialogTitle>
            <AlertDialogDescription>
              {plan ? `${formatCount(plan.neighborhoods.count)} mahalle ile ${formatCount(plan.locations.count)} ilan ve projenin kayıtlı analizi yeni sonuçla değiştirilecek. İlan ve proje bilgileri değişmez.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction data-testid="button-nbh-recompute-confirm" onClick={() => { start.mutate(body); setPreview(null); }}>Hesaplamayı başlat</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
