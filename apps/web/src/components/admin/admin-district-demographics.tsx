import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { DistrictDemographicsContent } from '@/components/analysis/district-demographics';
import { formatCount } from '@/components/analysis/earthquake-presentation';
import { neighborhoodIntelligenceService as api } from '@/services/neighborhood-intelligence';
import { adminNeighborhoodKeys as keys, cardClass, errorText, retry } from './admin-neighborhood-recompute';

// Pilot ilçelerin TÜİK demografisi ve veri kalitesi. Yalnız ilçe düzeyi; hiçbir
// değer mahalleye dağıtılmaz ve endekse girmez.
export function AdminDistrictDemographics() {
  const query = useQuery({ queryKey: [...keys.all, 'demographics'], queryFn: api.adminDemographics, retry });
  const [selected, setSelected] = useState<string | null>(null);
  const items = query.data?.items ?? [];
  const current = items.find((d) => d.district.id === selected) ?? items[0];
  return (
    <section className={`${cardClass} p-5`} aria-labelledby="nbh-demo-title" data-testid="admin-district-demographics">
      <div className="flex items-center gap-2"><Users className="h-5 w-5 text-emerald-700" aria-hidden="true" /><h2 id="nbh-demo-title" className="font-semibold">İlçe demografisi ve veri kalitesi</h2></div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">TÜİK’in ilçe düzeyindeki verileri. Mahallelere dağıtılmaz ve Mahalle Endeksi puanını etkilemez.</p>
      {query.isLoading && <div className="skeleton mt-4 h-48" aria-busy="true" aria-label="İlçe demografisi yükleniyor" />}
      {!!query.error && <p role="alert" className="mt-3 text-sm text-destructive">{errorText(query.error)}</p>}
      {items.length > 0 && (
        <>
          <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="İlçe veri kalitesi tablosu">
            <table className="data-table" data-testid="table-nbh-demographics">
              <thead><tr><th scope="col">İlçe</th><th scope="col">Yıl</th><th scope="col">Düzey</th><th scope="col">Kaynak</th><th scope="col">Doğrulanan değer</th><th scope="col">Eğitim verisi</th></tr></thead>
              <tbody>
                {items.map((d) => (
                  <tr key={d.district.id}>
                    <td className="font-semibold">{d.district.name}</td>
                    <td>{d.periodYear ?? '—'}</td>
                    <td>İlçe</td>
                    <td>{d.source?.name ?? '—'}</td>
                    <td>{d.quality.values ? `${formatCount(d.quality.verified)} / ${formatCount(d.quality.values)}` : 'Veri yok'}</td>
                    <td className="max-w-[22rem] !whitespace-normal">
                      {d.education.validationStatus === null ? 'Veri yok' : d.education.published ? (d.education.qualityFlag ? 'Doğrulandı (bir hücre türetildi), gösteriliyor' : 'Doğrulandı, gösteriliyor') : 'Doğrulanmadı, gösterilmiyor'}
                      {d.quality.notes.map((note) => <span key={note} className="block text-xs text-muted-foreground">{note}</span>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Ayrıntısı gösterilecek ilçe">
            {items.map((d) => (
              <button key={d.district.id} type="button" aria-pressed={d === current} onClick={() => setSelected(d.district.id)} className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${d === current ? 'border-primary bg-primary text-white' : 'border-border bg-card'}`} data-testid={`button-demo-${d.district.name}`}>{d.district.name}</button>
            ))}
          </div>
          {current && (current.status === 'AVAILABLE' ? <div className="mt-3"><DistrictDemographicsContent data={current} /></div> : <p className="mt-3 text-sm text-muted-foreground">Bu ilçe için nüfus bilgisi bulunmuyor.</p>)}
        </>
      )}
    </section>
  );
}
