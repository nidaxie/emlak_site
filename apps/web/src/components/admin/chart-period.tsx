export type ChartPreset = '7' | '30' | '90' | '12';

const options: Array<[ChartPreset, string]> = [
  ['7', 'Son 7 gün'],
  ['30', 'Son 30 gün'],
  ['90', 'Son 90 gün'],
  ['12', 'Son 12 ay'],
];

export function ChartPeriodPicker({
  preset,
  onChange,
}: {
  preset: ChartPreset;
  onChange: (preset: ChartPreset) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Grafik tarih aralığı">
      {options.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={preset === value}
          onClick={() => onChange(value)}
          className={`h-9 rounded-full px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${preset === value ? 'bg-primary text-white' : 'bg-white text-[#1F2933]'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function periodPhrase(preset: ChartPreset) {
  if (preset === '7') return 'Son 7 günde';
  if (preset === '90') return 'Son 90 günde';
  if (preset === '12') return 'Son 12 ayda';
  return 'Son 30 günde';
}
