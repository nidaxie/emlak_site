import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// Geçmiş deprem grafikleri: tek seri, tek renk (marka birincil rengi), ince
// çubuklar, yalnız fareyle üzerine gelindiğinde değer. Aynı veriler grafiğin
// altındaki erişilebilir tabloda da bulunur.

const BAR = 'hsl(170 32% 29%)';
const GRID = '#e6e3da';
const AXIS = '#6b746f';

function ChartFrame({ title, description, children, table }: { title: string; description: string; children: React.ReactNode; table: React.ReactNode }) {
  return (
    <figure className="rounded-2xl border border-border bg-card p-4">
      <figcaption>
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </figcaption>
      <div className="mt-3 h-52 w-full" aria-hidden="true">{children}</div>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer font-semibold text-primary">Tablo olarak göster</summary>
        <div className="mt-2 max-h-56 overflow-auto">{table}</div>
      </details>
    </figure>
  );
}

const tooltipStyle = { borderRadius: 10, border: '1px solid #e6e3da', fontSize: 12 };

export function YearlyEarthquakeChart({ data, scopeText }: { data: Array<{ year: number; count: number; maxMagnitude: number | null }>; scopeText: string }) {
  return (
    <ChartFrame
      title="Yıllara göre deprem sayısı"
      description={`${scopeText}. Takvim yılı; dönemin ilk yılı kısmi olabilir.`}
      table={
        <table className="w-full text-left">
          <thead><tr><th className="py-1">Yıl</th><th className="py-1">Deprem</th><th className="py-1">En büyük</th></tr></thead>
          <tbody>{data.map((row) => <tr key={row.year} className="border-t border-border"><td className="py-1">{row.year}</td><td className="py-1">{row.count.toLocaleString('tr-TR')}</td><td className="py-1">{row.maxMagnitude == null ? '—' : row.maxMagnitude.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td></tr>)}</tbody>
        </table>
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="year" tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={14} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} width={44} />
          <Tooltip cursor={{ fill: 'rgba(31,74,63,.06)' }} contentStyle={tooltipStyle} formatter={(value: number) => [value.toLocaleString('tr-TR'), 'Deprem']} labelFormatter={(label) => `${String(label)} yılı`} />
          <Bar dataKey="count" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function MagnitudeDistributionChart({ bins, scopeText }: { bins: Array<{ from: number; to: number; count: number }>; scopeText: string }) {
  const rows = bins.map((bin) => ({ ...bin, label: `${bin.from.toLocaleString('tr-TR', { minimumFractionDigits: 1 })}–${bin.to.toLocaleString('tr-TR', { minimumFractionDigits: 1 })}` }));
  return (
    <ChartFrame
      title="Büyüklük dağılımı"
      description={`${scopeText}. 0,5 büyüklük aralıkları; büyüklük türleri (ML, MD, Mw…) dönüştürülmeden sayılır.`}
      table={
        <table className="w-full text-left">
          <thead><tr><th className="py-1">Büyüklük</th><th className="py-1">Deprem</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.label} className="border-t border-border"><td className="py-1">{row.label}</td><td className="py-1">{row.count.toLocaleString('tr-TR')}</td></tr>)}</tbody>
        </table>
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={10} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} width={44} />
          <Tooltip cursor={{ fill: 'rgba(31,74,63,.06)' }} contentStyle={tooltipStyle} formatter={(value: number) => [value.toLocaleString('tr-TR'), 'Deprem']} labelFormatter={(label) => `M ${String(label)}`} />
          <Bar dataKey="count" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
