import type { OwnedProjectListItem, OwnedProject } from '@/types/api';

type ProjectRow = Pick<OwnedProjectListItem, 'status' | 'moderationStatus' | 'publiclyVisible'>;

/** Owner-facing publication state of a project. */
export function projectPublication(project: ProjectRow) {
  if (project.moderationStatus === 'BLOCKED') return { key: 'blocked', label: 'Yayın engeli', tone: 'bg-red-50 text-red-800' } as const;
  if (project.status === 'DRAFT') return { key: 'draft', label: 'Taslak', tone: 'bg-slate-100 text-slate-700' } as const;
  if (project.status === 'INACTIVE') return { key: 'inactive', label: 'Pasif', tone: 'bg-amber-50 text-amber-900' } as const;
  if (project.publiclyVisible) return { key: 'live', label: 'Yayında', tone: 'bg-emerald-50 text-emerald-800' } as const;
  return { key: 'hidden', label: 'Yayında değil', tone: 'bg-slate-100 text-slate-700' } as const;
}

/** Labels for the API's publicationProblems keys, with the editor step that fixes each. */
export const projectProblemInfo: Record<string, { label: string; step: number }> = {
  name: { label: 'Proje adı', step: 0 },
  projectType: { label: 'Proje tipi', step: 0 },
  description: { label: 'Detaylı açıklama', step: 0 },
  location: { label: 'Şehir, ilçe ve mahalle', step: 1 },
  address: { label: 'Adres bilgileri', step: 1 },
  addressKind: { label: 'Yapılandırılmış adres (adres türü)', step: 1 },
  street: { label: 'Cadde / sokak', step: 1 },
  buildingNo: { label: 'Dış kapı numarası', step: 1 },
  addressNote: { label: 'Adres tarifi (numarasız adres)', step: 1 },
  cadastralBlock: { label: 'Ada', step: 1 },
  parcelNumber: { label: 'Parsel', step: 1 },
  siteName: { label: 'Site adı', step: 1 },
  blockName: { label: 'Blok', step: 1 },
  postalCode: { label: 'Posta kodu', step: 1 },
  locationConfirmation: { label: 'Haritadan konum onayı', step: 1 },
  constructionStatus: { label: 'İnşaat durumu', step: 2 },
  unitTypes: { label: 'En az bir konut tipi', step: 3 },
  images: { label: 'En az bir proje görseli', step: 5 },
};

export function problemLabel(key: string) {
  return projectProblemInfo[key]?.label ?? key;
}

/** dd.mm.yyyy for a YYYY-MM-DD or ISO date; null stays empty. */
export function dayLabel(value: string | null | undefined) {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-');
  return y && m && d ? `${d}.${m}.${y}` : '';
}

export function priceRange(min: string | null, max: string | null) {
  const fmt = (v: string) => `${Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL`;
  if (min && max && min !== max) return `${fmt(min)} – ${fmt(max)}`;
  if (min) return fmt(min);
  if (max) return fmt(max);
  return 'Fiyat belirtilmedi';
}

export function areaRange(min: string | null, max: string | null) {
  const fmt = (v: string) => `${Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} m²`;
  if (min && max && min !== max) return `${fmt(min)} – ${fmt(max)}`;
  if (min) return fmt(min);
  if (max) return fmt(max);
  return '—';
}

export type { OwnedProject };

const projectMessages: Record<string, string> = {
  'Project image limit reached': 'Bir projede en fazla 20 görsel olabilir.',
  'Floor plan limit reached': 'Bir konut tipine en fazla 10 kat planı eklenebilir.',
  'Unit type limit reached': 'Bir projede en fazla 50 konut tipi olabilir.',
  'Invalid price range': 'En düşük fiyat en yüksek fiyattan büyük olamaz.',
  'availableUnits cannot exceed totalUnits': 'Satıştaki konut sayısı toplam konut sayısını aşamaz.',
  'Net area cannot exceed gross area': 'Net alan brüt alandan büyük olamaz.',
  'deliveryDate cannot be before startDate': 'Teslim tarihi başlangıç tarihinden önce olamaz.',
  'Invalid date': 'Tarih geçerli değil.',
  'Developer profile is inactive': 'Profesyonel profiliniz askıda olduğu için bu işlem yapılamaz.',
  'Project not found': 'Proje bulunamadı veya bu projeye erişim yetkiniz yok.',
  'Unit type not found': 'Konut tipi bulunamadı. Sayfayı yenileyin.',
  'Add another photo or deactivate the project before deleting the last photo': 'Yayındaki projenin son görseli silinemez. Önce yeni görsel ekleyin veya projeyi pasife alın.',
  'Add another unit type or deactivate the project before deleting the last unit type': 'Yayındaki projenin son konut tipi silinemez. Önce yeni konut tipi ekleyin veya projeyi pasife alın.',
  'Invalid location': 'Seçilen şehir, ilçe ve mahalle birbiriyle uyumlu değil.',
};

/** Turkish text for project API errors; publish checks list what is missing. */
export function projectErrorText(error: unknown, fallback: (e: unknown) => string) {
  const raw = (error as { payload?: { message?: unknown } } | null)?.payload?.message;
  const parts = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' ? [raw] : [];
  const missing = parts.map((part) => /^(\w+) is required$/.exec(part)?.[1]).filter((key): key is string => Boolean(key));
  if (missing.length) return `Yayın için eksik bilgiler: ${missing.map(problemLabel).join(', ')}.`;
  for (const part of parts) if (projectMessages[part]) return projectMessages[part];
  return fallback(error);
}
