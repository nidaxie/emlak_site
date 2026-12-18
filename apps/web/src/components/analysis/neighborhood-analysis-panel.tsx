import { ShieldCheck } from 'lucide-react';

/**
 * Güvenli Muhit sekmesi. FAZ 7'de gerçek analiz bu alana bağlanacak
 * (Konya pilot bölgesi). O zamana kadar hiçbir puan, sınıf veya kategori
 * değeri gösterilmez; veri bulunmayan bölgeler için de analiz üretilmez.
 */
export function NeighborhoodAnalysisPanel({ kind }: { kind: 'property' | 'project' }) {
  return (
    <section aria-labelledby="neighborhood-analysis-title" data-testid="panel-neighborhood-analysis">
      <h2 id="neighborhood-analysis-title" className="font-display text-2xl font-bold">Güvenli Muhit</h2>
      <div className="mt-4 flex items-start gap-3 rounded-2xl border border-dashed border-border bg-card p-5" role="status">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground" aria-hidden="true"><ShieldCheck size={20} /></span>
        <div>
          <p className="font-semibold" data-testid="text-neighborhood-unavailable">Güvenli Muhit analizi henüz mevcut değil.</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {kind === 'project' ? 'Projenin' : 'İlanın'} çevresine ilişkin bağımsız muhit değerlendirmesi hazırlandığında burada gösterilecek. Bu alanda şu anda herhangi bir puan veya sınıf yer almaz.
          </p>
          {kind === 'project' && <p className="mt-2 text-xs text-muted-foreground">Proje Olanakları sekmesindeki bilgiler proje sahibinin beyanıdır; YUVA'nın bağımsız muhit analizi değildir.</p>}
        </div>
      </div>
    </section>
  );
}
