import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarDays, ChartColumn, type LucideIcon } from 'lucide-react';

// Geçmiş deprem grafikleri: tek seri, tek renk (marka birincil rengi), ince
// çubuklar, yalnız fareyle üzerine gelindiğinde değer. Aynı veriler grafiğin
// altındaki erişilebilir tabloda da bulunur.

const BAR = 'hsl(170 32% 29%)';
const GRID = '#e6e3da';
const AXIS = '#6b746f';

function ChartFrame({ icon: Icon, title, description, note, children, table }: { icon: LucideIcon; title: string; description: string; note?: string; children: React.ReactNode; table: React.ReactNode }) {
  return (
    <figure className="rounded-2xl border border-border bg-card p-4">
      <figcaption>
        <p className="flex items-center gap-2 font-semibold"><Icon size={17} className="shrink-0 text-primary" aria-hidden="true" />{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
      </figcaption>
      <div className="mt-3 h-52 w-full" aria-hidden="true">{children}</div>
      {note && <p className="mt-2 text-xs leading-5 text-muted-foreground">{note}</p>}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer font-semibold text-primary">Tablo olarak göster</summary>
        <div className="mt-2 max-h-56 overflow-auto">{table}</div>
      </details>
    </figure>
  );
}

const tooltipStyle = { borderRadius: 10, border: '1px solid #e6e3da', fontSize: 12 };

export function YearlyEarthquakeChart({ data }: { data: Array<{ year: number; count: number; maxMagnitude: number | null }> }) {
  return (
    <ChartFrame
      icon={CalendarDays}
      title="Yıllara göre deprem sayısı"
      description="Bu grafik, seçtiğiniz bölgede hangi yıllarda kaç deprem kaydedildiğini gösterir."
      note="Kaydı olmayan bir yıl, o yıl hiç deprem olmadığı anlamına gelmez; ilk yıl yalnızca kısmen sayılmış olabilir."

      table={
        <table className="w-full text-left">
          <thead><tr><th className="py-1">Yıl</th><th className="py-1">Deprem sayısı</th><th className="py-1">En büyük deprem</th></tr></thead>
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

export function MagnitudeDistributionChart({ bins }: { bins: Array<{ from: number; to: number; count: number }> }) {
  const rows = bins.map((bin) => ({ ...bin, label: `${bin.from.toLocaleString('tr-TR', { minimumFractionDigits: 1 })}–${bin.to.toLocaleString('tr-TR', { minimumFractionDigits: 1 })}` }));
  return (
    <ChartFrame
      icon={ChartColumn}
      title="Depremlerin büyüklük dağılımı"
      description="Bölgede kaydedilen depremlerin hangi büyüklük aralıklarında yoğunlaştığını gösterir."
      note="Farklı kurumların büyüklük ölçümleri birbirine dönüştürülmeden sayılır."

      table={
        <table className="w-full text-left">
          <thead><tr><th className="py-1">Büyüklük aralığı</th><th className="py-1">Deprem sayısı</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.label} className="border-t border-border"><td className="py-1">{row.label}</td><td className="py-1">{row.count.toLocaleString('tr-TR')}</td></tr>)}</tbody>
        </table>
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={10} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} width={44} />
          <Tooltip cursor={{ fill: 'rgba(31,74,63,.06)' }} contentStyle={tooltipStyle} formatter={(value: number) => [value.toLocaleString('tr-TR'), 'Deprem']} labelFormatter={(label) => `Büyüklük ${String(label)}`} />
          <Bar dataKey="count" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
