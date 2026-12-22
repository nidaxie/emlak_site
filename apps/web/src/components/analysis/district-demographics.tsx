import { Info, Users } from 'lucide-react';
import { useDistrictDemographics } from '@/hooks/use-neighborhood-analysis';
import type { DistrictDemographicsResponse } from '@/types/api';
import { formatCount } from './earthquake-presentation';

// Mahalle Endeksi / Aşama 3: "İlçenin Demografik Yapısı". Yalnız ilçe düzeyi
// TÜİK verisi; mahalleye dağıtılmaz, puan/sıralama/öneride kullanılmaz.
// Yabancı nüfus gösterilmez. Eğitim yalnız doğrulanmış ilçede yayımlanır.

const PRIMARY = 'hsl(170 32% 29%)';
// İkinci seri: sıcak ton; kimlik her zaman yazıyla da verilir.
const SECONDARY = '#c47a2c';
/** TÜİK eğitim sınıflamasındaki anahtar. */
const ILLITERATE = 'Okuma Yazma Bilmeyen';
const pct = (share: number | null) =>
  share == null ? '—' : `%${(share * 100).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;

/**
 * Oranlar kişi sayılarından, yuvarlanmadan hesaplanır; yalnız pct() gösterirken
 * yuvarlar. API'nin hazır oranları dört ondalığa yuvarlı olduğundan kullanılmaz
 * (ikinci yuvarlama 50,047'yi 50,1 yapıyordu).
 */
const ratio = (part: number | null | undefined, whole: number | null | undefined) =>
  part == null || !whole ? null : part / whole;

export function DistrictDemographics({ neighborhoodId }: { neighborhoodId: string | null }) {
  const query = useDistrictDemographics(neighborhoodId, true);
  const data = query.data;
  return (
    <section aria-labelledby="district-demographics-title" data-testid="section-district-demographics">
      <h3 id="district-demographics-title" className="flex items-center gap-2 font-display text-xl font-bold"><Users size={20} className="shrink-0 text-primary" aria-hidden="true" />İlçenin Demografik Yapısı</h3>
      {query.isLoading && <div className="skeleton mt-3 h-48" aria-busy="true" aria-label="İlçe nüfus bilgileri yükleniyor" />}
      {!query.isLoading && (!data || data.status !== 'AVAILABLE') && (
        <p className="mt-3 rounded-xl bg-muted/70 p-4 text-sm text-muted-foreground" role="status" data-testid="state-district-demographics">
          {query.error ? 'İlçe nüfus bilgileri şu anda gösterilemiyor.' : 'Bu ilçe için nüfus bilgisi bulunmuyor.'}
        </p>
      )}
      {data && data.status === 'AVAILABLE' && <DistrictDemographicsContent data={data} />}
    </section>
  );
}

export function DistrictDemographicsContent({ data }: { data: Omit<DistrictDemographicsResponse, 'neighborhoodId'> }) {
  const { population, ageBands, education } = data;
  // Paydalar: cinsiyet ve yaş → toplam ilçe nüfusu; eğitim ve okuryazarlık →
  // eğitim durumu bilinen 6 yaş ve üzeri nüfus.
  const total = population.total?.value;
  const known = education.knownPopulation6plus;
  const maleShare = ratio(population.male?.value, total);
  const femaleShare = ratio(population.female?.value, total);
  const ages = ageBands.map((band) => ({ ...band, share: ratio(band.value, total) }));
  const levels = education.byLevel.map((level) => ({ ...level, share: ratio(level.value, known) }));
  const illiterate = ratio(education.byLevel.find((level) => level.key === ILLITERATE)?.value, known);
  const literacy = illiterate == null ? null : 1 - illiterate;
  const maxAge = Math.max(0.0001, ...ages.map((b) => b.share ?? 0));
  const maxEdu = Math.max(0.0001, ...levels.map((l) => l.share ?? 0));
  return (
    <>
      <p className="mt-1 text-sm leading-6 text-muted-foreground" data-testid="text-district-demographics-intro">
        Bu bilgiler {data.district.name} ilçesinin genel nüfus yapısını gösterir. Mahalleye özel değildir ve Mahalle Endeksi puanını etkilemez.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Stat label="İlçe" value={data.district.name} hint={data.periodYear ? `${data.periodYear} yılı verisi` : undefined} testId="stat-district-name" />
        <Stat label="Toplam nüfus" value={population.total?.value == null ? '—' : formatCount(population.total.value)} hint="kişi" testId="stat-district-population" />
        {education.published && literacy != null ? (
          <Stat label="Okuma yazma oranı" value={pct(literacy)} hint="6 yaş ve üzeri, eğitim durumu bilinen nüfus" testId="stat-district-literacy" />
        ) : (
          <Stat label="Okuma yazma oranı" value="Gösterilmiyor" hint="Bu ilçe için doğrulanmış eğitim verisi yok" testId="stat-district-literacy" />
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <figure className="rounded-2xl border border-border bg-card p-4" data-testid="chart-district-sex">
          <figcaption className="font-semibold">Cinsiyet dağılımı</figcaption>
          {maleShare != null && femaleShare != null ? (
            <>
              <div className="mt-4 flex h-4 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`Kadın ${pct(femaleShare)}, erkek ${pct(maleShare)}`}>
                <span className="h-full rounded-l-full" style={{ width: `${femaleShare * 100}%`, background: PRIMARY }} />
                <span className="h-full rounded-r-full" style={{ width: `${maleShare * 100}%`, background: SECONDARY }} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="flex items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full" style={{ background: PRIMARY }} aria-hidden="true" />Kadın</dt><dd className="font-semibold">{pct(femaleShare)} · {population.female?.value == null ? '—' : formatCount(population.female.value)}</dd></div>
                <div><dt className="flex items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full" style={{ background: SECONDARY }} aria-hidden="true" />Erkek</dt><dd className="font-semibold">{pct(maleShare)} · {population.male?.value == null ? '—' : formatCount(population.male.value)}</dd></div>
              </dl>
            </>
          ) : <p className="mt-3 text-sm text-muted-foreground">Bilgi bulunmuyor.</p>}
        </figure>

        <figure className="rounded-2xl border border-border bg-card p-4" data-testid="chart-district-age">
          <figcaption className="font-semibold">Yaş grupları</figcaption>
          <ul className="mt-3 grid gap-2 text-sm">
            {ages.map((band) => (
              <li key={band.key} className="grid grid-cols-[7.5rem_1fr_3.5rem] items-center gap-2">
                <span className="text-muted-foreground">{band.label}</span>
                <span className="h-2.5 rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${((band.share ?? 0) / maxAge) * 100}%`, background: PRIMARY }} /></span>
                <span className="text-right font-semibold">{pct(band.share)}</span>
              </li>
            ))}
          </ul>
        </figure>
      </div>

      <figure className="mt-4 rounded-2xl border border-border bg-card p-4" data-testid="chart-district-education">
        <figcaption>
          <p className="font-semibold">Eğitim durumu</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{education.validationNote ?? '6 yaş ve üzeri nüfus.'}</p>
        </figcaption>
        {education.published && levels.length > 0 && (
          <>
            <ul className="mt-3 grid gap-2 text-sm">
              {levels.map((level) => (
                <li key={level.key} className="grid grid-cols-1 gap-1 sm:grid-cols-[15rem_1fr_3.5rem] sm:items-center sm:gap-2">
                  <span className="text-muted-foreground">{level.label}</span>
                  <span className="flex items-center gap-2">
                    <span className="h-2.5 flex-1 rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${((level.share ?? 0) / maxEdu) * 100}%`, background: PRIMARY }} /></span>
                    <span className="w-14 text-right font-semibold sm:hidden">{pct(level.share)}</span>
                  </span>
                  <span className="hidden text-right font-semibold sm:block">{pct(level.share)}</span>
                </li>
              ))}
            </ul>
            {education.unknownPopulation6plus != null && education.unknownPopulation6plus > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">Eğitim durumu bilinmeyen {formatCount(education.unknownPopulation6plus)} kişi oranlara katılmamıştır.</p>
            )}
          </>
        )}
      </figure>

      <p className="mt-3 flex gap-2 text-xs leading-5 text-muted-foreground" data-testid="text-district-demographics-source">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Kaynak: TÜİK, Adrese Dayalı Nüfus Kayıt Sistemi{education.published ? ' ve Ulusal Eğitim İstatistikleri' : ''}{data.periodYear ? `, ${data.periodYear}` : ''}. İlçe düzeyindedir; mahalle düzeyinde yayımlanmaz.</span>
      </p>
    </>
  );
}

function Stat({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId: string }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4" data-testid={testId}>
      <Users size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-lg font-bold [overflow-wrap:anywhere]">{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}
