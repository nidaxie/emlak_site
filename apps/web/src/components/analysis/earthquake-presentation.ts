import { ApiRequestError } from '@/lib/api-client';
import type { EarthquakeAnalysisResponse, EarthquakeHazardClassCode } from '@/types/api';

// Deprem analizinin arayüzdeki karşılıkları. Sınıf her zaman backend'den
// (relativeHazard.hazardClass) gelir; burada puandan sınıf HESAPLANMAZ.
// Renkler yalnız eşlikçi işarettir: her durumda açıklayıcı metin gösterilir.

export type AnalysisTone = 'very-low' | 'low' | 'moderate' | 'high' | 'very-high' | 'neutral' | 'pending';

export const HAZARD_TONE: Record<EarthquakeHazardClassCode, AnalysisTone> = {
  VERY_LOW: 'very-low',
  LOW: 'low',
  MODERATE: 'moderate',
  HIGH: 'high',
  VERY_HIGH: 'very-high',
};

/** Gösterge çubuğu ve etiket noktası renkleri (sırasıyla yeşil → kırmızı). */
export const HAZARD_SCALE: Array<{ code: EarthquakeHazardClassCode; color: string; from: number; to: number }> = [
  { code: 'VERY_LOW', color: '#3f8f5a', from: 0, to: 20 },
  { code: 'LOW', color: '#8db657', from: 20, to: 40 },
  { code: 'MODERATE', color: '#e0b43a', from: 40, to: 60 },
  { code: 'HIGH', color: '#e0823a', from: 60, to: 80 },
  { code: 'VERY_HIGH', color: '#cc4b3c', from: 80, to: 100 },
];

/** Metin renkleri: açık zeminde okunur (WCAG AA) koyu tonlar. */
export const TONE_CLASSES: Record<AnalysisTone, { badge: string; text: string; dot: string }> = {
  'very-low': { badge: 'bg-[#e3f1e7] text-[#1f5c37]', text: 'text-[#1f5c37]', dot: 'bg-[#3f8f5a]' },
  low: { badge: 'bg-[#edf4df] text-[#3d5a17]', text: 'text-[#3d5a17]', dot: 'bg-[#8db657]' },
  moderate: { badge: 'bg-[#fbf1d3] text-[#6b4e00]', text: 'text-[#6b4e00]', dot: 'bg-[#e0b43a]' },
  high: { badge: 'bg-[#fbe6d6] text-[#7a3a08]', text: 'text-[#7a3a08]', dot: 'bg-[#e0823a]' },
  'very-high': { badge: 'bg-[#f8dfdb] text-[#8a2418]', text: 'text-[#8a2418]', dot: 'bg-[#cc4b3c]' },
  neutral: { badge: 'bg-muted text-muted-foreground', text: 'text-muted-foreground', dot: 'bg-[#a3a9a4]' },
  pending: { badge: 'bg-muted text-muted-foreground', text: 'text-muted-foreground', dot: 'bg-[#a3a9a4]' },
};

const nf = (digits: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: digits });
const fixed = (digits: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const formatScore = (score: number) => nf(2).format(score);
export const formatPga = (pga: number) => `${fixed(3).format(pga)} g`;
export const formatKm = (km: number) => `${nf(1).format(km)} km`;
export const formatMagnitude = (m: number) => fixed(1).format(m);
export const formatCount = (n: number) => n.toLocaleString('tr-TR');
export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Istanbul' }) : '—';
export const formatDateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' })
    : '—';

/** "Çok düşük" → "Göreli olarak çok düşük" */
/** "%90'ından", "%11'inden", "%50'sinden": sayının okunuşuna göre iyelik + ayrılma eki. */
export function percentAblative(n: number) {
  const ones = ['ından', 'inden', 'sinden', 'ünden', 'ünden', 'inden', 'sından', 'sinden', 'inden', 'undan'];
  const tens = ['', 'undan', 'sinden', 'undan', 'ından', 'sinden', 'ından', 'inden', 'inden', 'ından'];
  const v = Math.round(Math.min(100, Math.max(0, n)));
  const suffix = v === 100 ? 'ünden' : v % 10 !== 0 ? ones[v % 10] : v === 0 ? 'ından' : tens[v / 10];
  return `%${v}'${suffix}`;
}

/** Skor = tehlikesi bu konumdan düşük olan Türkiye kara alanı yüzdesi. */
export function hazardSentence(score: number) {
  const v = Math.round(score);
  if (v <= 0) return "Bu konumun deprem tehlikesi, Türkiye kara alanının büyük bölümüyle aynı düzeyde veya daha düşüktür.";
  if (v >= 100) return "Bu konumun deprem tehlikesi, Türkiye kara alanının neredeyse tamamından daha yüksektir.";
  return `Bu konumun deprem tehlikesi, Türkiye kara alanının yaklaşık ${percentAblative(v)} daha yüksektir.`;
}

export const relativeLabel = (label: string) => `Göreli olarak ${label.toLocaleLowerCase('tr-TR')}`;

export type EarthquakeView =
  | { kind: 'loading' }
  | { kind: 'result'; data: EarthquakeAnalysisResponse; score: number; tone: AnalysisTone; label: string; partial: boolean }
  | { kind: 'message'; tone: AnalysisTone; title: string; text: string; data?: EarthquakeAnalysisResponse };

/**
 * Analiz cevabını arayüz durumuna çevirir. Olumlu/renkli sonuç yalnız
 * güncel (fresh) ve skoru olan COMPLETED/PARTIAL kayıtta gösterilir; eski,
 * hesaplanmakta olan veya başarısız analizden etiket üretilmez.
 */
export function earthquakeView(
  data: EarthquakeAnalysisResponse | undefined,
  error: unknown,
  loading: boolean,
): EarthquakeView {
  if (loading && !data) return { kind: 'loading' };
  if (error && !data) {
    if (error instanceof ApiRequestError && error.status === 451) {
      return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Deprem verilerinin yayın izinleri bu ortamda bulunmadığı için analiz gösterilmiyor.' };
    }
    return { kind: 'message', tone: 'neutral', title: 'Analiz şu anda görüntülenemiyor', text: 'Deprem analizi yüklenemedi. Sayfadaki diğer bilgiler etkilenmez; daha sonra tekrar deneyin.' };
  }
  if (!data) return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Bu kayıt için deprem analizi bulunmuyor.' };

  const hazard = data.relativeHazard;
  switch (data.status) {
    case 'PENDING':
      return { kind: 'message', tone: 'pending', title: 'Analiz hazırlanıyor', text: 'Deprem analizi sıraya alındı; birkaç saniye içinde burada görünecek.', data };
    case 'RUNNING':
      return { kind: 'message', tone: 'pending', title: 'Analiz hesaplanıyor', text: 'Deprem analizi şu anda hesaplanıyor.', data };
    case 'STALE':
      return { kind: 'message', tone: 'pending', title: 'Analiz güncelleniyor', text: 'Konum veya veri sürümü değiştiği için önceki analiz güncel değil; yeni sonuç hesaplanıyor.', data };
    case 'FAILED':
      return { kind: 'message', tone: 'neutral', title: 'Analiz şu anda görüntülenemiyor', text: 'Deprem analizi hesaplanamadı. Sistem bir sonraki istekte yeniden deneyecek.', data };
    case 'NO_DATA':
      return data.statusReason === 'LOCATION_NOT_CONFIRMED'
        ? { kind: 'message', tone: 'neutral', title: 'Doğrulanmış konum gerekli', text: 'Deprem analizi yalnız ilan veya proje sahibinin haritada onayladığı konum için yapılır.', data }
        : { kind: 'message', tone: 'neutral', title: 'Bu konum için analiz mevcut değil', text: 'Bu konum için gerekli deprem verisi bulunmuyor.', data };
    case 'COMPLETED':
    case 'PARTIAL': {
      if (!data.fresh) {
        return { kind: 'message', tone: 'pending', title: 'Analiz güncelleniyor', text: 'Kayıtlı analiz güncel değil; yeni sonuç hesaplanıyor.', data };
      }
      if (hazard?.score == null || !hazard.hazardClass) {
        return {
          kind: 'message',
          tone: 'neutral',
          title: 'Kısmi veri',
          text:
            hazard?.scoreReason === 'PGA_NOT_AVAILABLE'
              ? 'Bu konum için AFAD PGA değeri bulunmadığından göreli tehlike skoru hesaplanamadı. Diğer bilgiler aşağıdadır.'
              : 'Ulusal referans dağılımı bulunmadığından göreli tehlike skoru hesaplanamadı. Diğer bilgiler aşağıdadır.',
          data,
        };
      }
      return {
        kind: 'result',
        data,
        score: hazard.score,
        tone: HAZARD_TONE[hazard.hazardClass.code],
        label: relativeLabel(hazard.hazardClass.label),
        partial: data.status === 'PARTIAL',
      };
    }
    default:
      return { kind: 'message', tone: 'neutral', title: 'Analiz mevcut değil', text: 'Bu kayıt için deprem analizi bulunmuyor.', data };
  }
}
