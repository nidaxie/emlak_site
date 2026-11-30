import { useState } from 'react';
import { request } from '@/lib/api-client';

type SyncResult = {
  [key: string]: unknown;
};

export function AdminEarthquakeSync() {
  const [startDate, setStartDate] = useState('2026-01-01');
  const [endDate, setEndDate] = useState('2026-01-02');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState('');

  async function handleSync() {
    setLoading(true);
    setError('');
    setResult(null);

    try {
      const response = await request<SyncResult>(
        `/hazards/admin/sync-usgs?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
        { method: 'POST' },
        { auth: true },
      );
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aktarım sırasında bir hata oluştu.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="surface mt-5 p-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-primary">
          Veri yönetimi
        </p>
        <h3 className="mt-2 text-xl font-extrabold">
          USGS Tarihsel Deprem Verileri
        </h3>
        <p className="mt-2 text-sm text-muted-foreground">
          USGS kataloğundan Türkiye çevresindeki 2.0 ve üzeri büyüklükteki
          depremleri seçilen tarih aralığında aktarır.
        </p>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold">
          Başlangıç tarihi
          <input
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            className="rounded-lg border bg-background px-3 py-2"
          />
        </label>

        <label className="grid gap-2 text-sm font-semibold">
          Bitiş tarihi
          <input
            type="date"
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
            min={startDate}
            className="rounded-lg border bg-background px-3 py-2"
          />
        </label>
      </div>

      <button
        type="button"
        onClick={handleSync}
        disabled={loading || !startDate || !endDate || endDate < startDate}
        className="mt-5 rounded-lg bg-primary px-5 py-3 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? 'Deprem verileri aktarılıyor...' : 'USGS Verilerini Aktar'}
      </button>

      {error && (
        <p className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {result && (
        <pre className="mt-4 overflow-x-auto rounded-lg bg-secondary p-4 text-xs">
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </section>
  );
}
