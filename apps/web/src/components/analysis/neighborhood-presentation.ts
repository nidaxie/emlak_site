import { Activity, Bus, GraduationCap, HeartPulse, Leaf, ShoppingBasket, Users, type LucideIcon } from 'lucide-react';
import { ApiRequestError } from '@/lib/api-client';
import type { LocationNeighborhoodResponse, NeighborhoodAccessClass, NeighborhoodCategoryKey } from '@/types/api';
import type { AnalysisTone } from './earthquake-presentation';

// Güvenli Muhit sonucunun arayüzdeki karşılıkları. Puan ve sınıf her zaman
// API'den gelir; burada puan hesaplanmaz ve puandan sınıf türetilmez.
// Deprem etiketleriyle aynı ton sınıfları kullanılır, yönü terstir: yüksek
// erişim yeşil, düşük erişim kırmızıdır. Her renge metin eşlik eder.

export const ACCESS_TONE: Record<NeighborhoodAccessClass, AnalysisTone> = {
  VERY_GOOD: 'very-low',
  GOOD: 'low',
  MODERATE: 'moderate',
  LIMITED: 'high',
  VERY_LIMITED: 'very-high',
};

export const ACCESS_COLOR: Record<NeighborhoodAccessClass, string> = {
  VERY_LIMITED: '#cc4b3c',
  LIMITED: '#e0823a',
  MODERATE: '#e0b43a',
  GOOD: '#8db657',
  VERY_GOOD: '#3f8f5a',
};
export const ACCESS_ORDER: NeighborhoodAccessClass[] = ['VERY_LIMITED', 'LIMITED', 'MODERATE', 'GOOD', 'VERY_GOOD'];
export const NO_SCORE_COLOR = '#9aa5a0';

/** Harita işaretçileri: renk tek başına ayırt edici değildir, harf de yazılır. */
export const CATEGORY_META: Record<NeighborhoodCategoryKey, { icon: LucideIcon; color: string; letter: string; short: string; about: string }> = {
  HEALTH_EMERGENCY: { icon: HeartPulse, color: '#c2185b', letter: 'S', short: 'Sağlık', about: 'Hastane, aile sağlığı merkezi, eczane ve acil durum istasyonlarına erişim' },
  TRANSPORT: { icon: Bus, color: '#2468bd', letter: 'U', short: 'Ulaşım', about: 'Toplu taşıma duraklarına ve sık seferli duraklara erişim' },
  EDUCATION_SOCIAL: { icon: GraduationCap, color: '#5b3fb0', letter: 'E', short: 'Eğitim ve sosyal altyapı', about: 'İlkokul, ortaokul ve liselere erişim' },
  GREEN_ENVIRONMENT: { icon: Leaf, color: '#117a50', letter: 'Y', short: 'Yeşil alanlar', about: 'Park ve çocuk oyun alanlarına erişim' },
  DAILY_NEEDS: { icon: ShoppingBasket, color: '#965800', letter: 'G', short: 'Günlük ihtiyaçlar', about: 'Market, semt pazarı ve bankacılık noktalarına erişim' },
};
export const CATEGORY_ORDER = Object.keys(CATEGORY_META) as NeighborhoodCategoryKey[];
export const UNAVAILABLE_META = {
  demographics: { icon: Users, label: 'Demografik yapı' },
  environmentalRisks: { icon: Activity, label: 'Çevresel riskler' },
} as const;

const score2 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const score1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
export const formatIndex = (value: number) => score1.format(value);
export const formatIndexExact = (value: number) => score2.format(value);

/** 90 m, 780 m, 1,2 km */
export function formatDistance(meters: number) {
  return meters < 1000 ? `${Math.round(meters)} m` : `${score1.format(meters / 1000)} km`;
}
export const radiusLabel = (meters: number) => (meters < 1000 ? `${meters} m` : `${meters / 1000} km`);

/** Adı kayıtlı olmayan tesis için ad uydurulmaz. */
export const serviceName = (name: string | null, label: string) => name?.trim() || `${label} (adı kayıtlı değil)`;

export const neighborhoodName = (name: string) => (/mahallesi$/i.test(name) ? name : `${name} Mahallesi`);

export type NeighborhoodView =
  | { kind: 'loading' }
  | { kind: 'result'; data: LocationNeighborhoodResponse; score: number; tone: AnalysisTone; label: string }
  /** Kısmi veri: genel puan yok, hesaplanabilen kategoriler gösterilir. */
  | { kind: 'partial'; data: LocationNeighborhoodResponse; title: string; text: string }
  | { kind: 'message'; tone: AnalysisTone; title: string; text: string; data?: LocationNeighborhoodResponse; retry?: boolean };

const place = (n: { name: string | null; districtName?: string | null }) =>
  n.name ? `${neighborhoodName(n.name)}${n.districtName ? ` (${n.districtName})` : ''}` : 'bilinmeyen mahalle';

export function neighborhoodView(
  data: LocationNeighborhoodResponse | undefined,
  error: unknown,
  loading: boolean,
): NeighborhoodView {
  if (loading && !data) return { kind: 'loading' };
  if (error && !data) {
    if (error instanceof ApiRequestError && error.status === 451) {
      return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Mahalle verilerinin yayın izinleri bu ortamda tamamlanmadığı için analiz gösterilmiyor. Bu durum mahalle hakkında bir değerlendirme değildir.' };
    }
    return { kind: 'message', tone: 'neutral', title: 'Analiz şu anda görüntülenemiyor', text: 'Güvenli Muhit analizi yüklenemedi. Sayfadaki diğer bilgiler etkilenmez.', retry: true };
  }
  if (!data) return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Bu kayıt için Güvenli Muhit analizi bulunmuyor.' };

  const index = data.neighborhoodAnalysis;
  const here = place({ name: data.neighborhood.name, districtName: data.neighborhood.district });
  switch (data.status) {
    case 'COMPUTING':
      return { kind: 'message', tone: 'pending', title: 'Analiz hesaplanıyor', text: 'Güvenli Muhit analizi hazırlanıyor; birkaç saniye içinde burada görünecek.', data };
    case 'STALE':
      return { kind: 'message', tone: 'pending', title: 'Analiz güncelleniyor', text: 'Konum veya veri değiştiği için önceki sonuç artık geçerli değil ve gösterilmiyor. Yeni sonuç hesaplandığında burada görünecek.', data, retry: true };
    case 'FAILED':
      return { kind: 'message', tone: 'neutral', title: 'Analiz hesaplanamadı', text: 'Güvenli Muhit analizi şu anda hesaplanamadı. Daha sonra yeniden denenecek.', data, retry: true };
    case 'OUTSIDE_PILOT_AREA':
      return { kind: 'message', tone: 'neutral', title: 'Pilot bölge dışında', text: 'Güvenli Muhit analizi şu anda yalnız Konya’nın Karatay, Meram ve Selçuklu ilçelerinde sunuluyor. Bu konum için değerlendirme yapılmadı.', data };
    case 'NEIGHBORHOOD_MISMATCH':
      return { kind: 'message', tone: 'neutral', title: 'Mahalle doğrulanamadı', text: `Kayıtlı adres ${data.neighborhood.address ? place(data.neighborhood.address) : 'başka bir mahalle'}, haritada onaylanan nokta ise ${here} sınırları içinde. Hangi mahallenin geçerli olduğu kesinleşmediği için mahalle endeksi gösterilmiyor.`, data };
    case 'BOUNDARY_AMBIGUOUS':
      return { kind: 'message', tone: 'neutral', title: 'Mahalle doğrulanamadı', text: 'Konum birden çok mahallenin sınırında kaldığı için mahalle endeksi gösterilmiyor.', data };
    case 'LOCATION_NOT_CONFIRMED':
      return { kind: 'message', tone: 'neutral', title: 'Doğrulanmış konum gerekli', text: 'Güvenli Muhit analizi yalnız ilan veya proje sahibinin haritada onayladığı konum için yapılır.', data };
    case 'NO_GEOMETRY':
    case 'DATA_UNAVAILABLE':
      return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Bu konumun mahallesi için gerekli veri bulunmuyor. Veri eksikliği düşük erişim anlamına gelmez.', data };
    case 'COMPLETED':
    case 'PARTIAL_DATA':
    case 'INSUFFICIENT_DATA':
      if (index.score !== null && index.classification && index.fresh) {
        return { kind: 'result', data, score: index.score, tone: ACCESS_TONE[index.classification.code], label: index.classification.label };
      }
      return { kind: 'partial', data, title: 'Kısmi veri mevcut', text: 'Bazı veriler doğrulanamadığı için bu mahalleye genel puan verilmedi. Hesaplanabilen kategoriler aşağıdadır; eksik veri düşük erişim anlamına gelmez.' };
    default:
      return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Bu kayıt için Güvenli Muhit analizi bulunmuyor.', data };
  }
}
