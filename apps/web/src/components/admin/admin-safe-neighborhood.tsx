import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapContainer, TileLayer, GeoJSON, Popup } from 'react-leaflet';
import {
  Activity, ArrowUpRight, Building2, GraduationCap, HeartPulse,
  Leaf, MapPin, ShieldCheck, ShoppingBasket, TrainFront, Users,
  AlertTriangle, Layers3, Info,
} from 'lucide-react';
import { tileUrl, TILE_ATTRIBUTION, MAX_ZOOM } from '@/components/location/map-config';
import { neighborhoodIntelligenceService } from '@/services/neighborhood-intelligence';
import 'leaflet/dist/leaflet.css';

type District = 'Tümü' | 'Karatay' | 'Meram' | 'Selçuklu';

const categories = [
  { name: 'Sağlık ve acil hizmetler', score: 85, icon: HeartPulse, color: '#16a36a' },
  { name: 'Ulaşım ve erişilebilirlik', score: 78, icon: TrainFront, color: '#4786c7' },
  { name: 'Eğitim ve sosyal altyapı', score: 91, icon: GraduationCap, color: '#9270c8' },
  { name: 'Yeşil alanlar ve çevre', score: 76, icon: Leaf, color: '#65a66b' },
  { name: 'Günlük ihtiyaçlara erişim', score: 88, icon: ShoppingBasket, color: '#d49a45' },
  { name: 'Demografik yapı', score: 80, icon: Users, color: '#6489a8' },
  { name: 'Çevresel riskler', score: 74, icon: Activity, color: '#c47c64' },
];

const neighborhoods = [
  { name: 'Yazır', district: 'Selçuklu', lat: 37.955, lng: 32.515, score: 82 },
  { name: 'Bosna Hersek', district: 'Selçuklu', lat: 38.012, lng: 32.525, score: 88 },
  { name: 'Sille', district: 'Selçuklu', lat: 37.925, lng: 32.445, score: 76 },
  { name: 'Nalçacı', district: 'Selçuklu', lat: 37.886, lng: 32.485, score: 79 },
  { name: 'Meram Yeni Yol', district: 'Meram', lat: 37.850, lng: 32.455, score: 86 },
  { name: 'Havzan', district: 'Meram', lat: 37.835, lng: 32.475, score: 73 },
  { name: 'Alavardı', district: 'Meram', lat: 37.820, lng: 32.440, score: 80 },
  { name: 'Şemsitebrizi', district: 'Karatay', lat: 37.875, lng: 32.505, score: 68 },
  { name: 'Aziziye', district: 'Karatay', lat: 37.865, lng: 32.515, score: 75 },
  { name: 'Fevziçakmak', district: 'Karatay', lat: 37.895, lng: 32.565, score: 84 },
] as const;

function scoreColor(score: number) {
  if (score >= 80) return '#26966a';
  if (score >= 60) return '#d5a33d';
  return '#d45f57';
}

export function AdminSafeNeighborhood() {
  const [district, setDistrict] = useState<District>('Tümü');
  const [selected, setSelected] = useState<string>('Yazır');
  const [activeCategory, setActiveCategory] = useState('Genel değerlendirme');

  const boundariesQuery = useQuery({
    queryKey: ['neighborhood-intelligence', 'boundaries'],
    queryFn: neighborhoodIntelligenceService.getBoundaries,
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const boundaryFeatures = useMemo(
    () =>
      (boundariesQuery.data?.features ?? []).filter(
        (feature) => district === 'Tümü' || feature.properties.districtName === district,
      ),
    [boundariesQuery.data, district],
  );

  const visible = useMemo(
    () => neighborhoods.filter((item) => district === 'Tümü' || item.district === district),
    [district],
  );
  const selectedBoundary = boundaryFeatures.find(
    (feature) => feature.properties.neighborhoodName === selected,
  );

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-emerald-700">
            <ShieldCheck className="h-4 w-4" /> YUVA · MAHALLE YAŞAM ANALİZİ
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Güvenli Muhit</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Mahallelerin erişilebilirlik, sosyal altyapı ve çevresel koşullarını tek ekranda keşfedin.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
            DEMO VERİSİ · GERÇEK ANALİZ DEĞİL
          </span>
          <select
            value={district}
            onChange={(event) => setDistrict(event.target.value as District)}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
            aria-label="İlçe seç"
          >
            <option value="Tümü">Tüm pilot ilçeler</option>
            <option value="Karatay">Karatay</option>
            <option value="Meram">Meram</option>
            <option value="Selçuklu">Selçuklu</option>
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Pilot mahalle', value: '204', detail: '3 merkez ilçe', icon: MapPin },
          { label: 'Analiz kategorisi', value: '7', detail: 'Eşit ağırlıklı genel puan', icon: Layers3 },
          { label: 'Örnek genel puan', value: '82/100', detail: 'Yazır Mahallesi · demo', icon: Activity },
          { label: 'Veri kapsamı', value: '%86', detail: 'Örnek gösterim', icon: ShieldCheck },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{item.label}</span>
              <item.icon className="h-5 w-5 text-emerald-700" />
            </div>
            <div className="mt-3 text-2xl font-bold tabular-nums">{item.value}</div>
            <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.85fr)]">
        <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div>
              <h2 className="font-semibold">Mahalle haritası</h2>
              <p className="mt-1 text-xs text-muted-foreground">Konya · Karatay, Meram ve Selçuklu</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Yüksek</span>
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Orta</span>
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-red-500" /> Düşük</span>
            </div>
          </div>
          <div className="h-[440px] w-full">
            <MapContainer
              center={[37.87, 32.49]}
              zoom={12}
              maxZoom={MAX_ZOOM}
              scrollWheelZoom
              className="h-full w-full"
            >
              <TileLayer url={tileUrl()} attribution={TILE_ATTRIBUTION} maxZoom={MAX_ZOOM} />
              {boundaryFeatures.length > 0 && (
                <GeoJSON
                  key={`${district}-${boundariesQuery.dataUpdatedAt}`}
                  data={{
                    type: 'FeatureCollection',
                    features: boundaryFeatures,
                  }}
                  style={(feature) => ({
                    color:
                      feature?.properties?.neighborhoodName === selected
                        ? '#142b35'
                        : '#39866b',
                    weight:
                      feature?.properties?.neighborhoodName === selected ? 3 : 1.5,
                    fillColor: '#65a88a',
                    fillOpacity:
                      feature?.properties?.neighborhoodName === selected ? 0.35 : 0.16,
                  })}
                  onEachFeature={(feature, layer) => {
                    const name = feature.properties?.neighborhoodName ?? 'Mahalle';
                    const districtName = feature.properties?.districtName ?? '';
                    layer.bindPopup(`<strong>${name} Mahallesi</strong><br/>${districtName} · Konya`);
                    layer.on({
                      click: () => setSelected(name),
                    });
                  }}
                />
              )}
            </MapContainer>
          </div>
          <div className="flex items-start gap-2 border-t bg-muted/30 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            {boundariesQuery.isLoading
              ? 'Mahalle sınırları yükleniyor...'
              : boundariesQuery.isError
                ? 'Mahalle sınırları yüklenemedi. Yönetici oturumunu ve API bağlantısını kontrol edin.'
                : `${boundariesQuery.data?.coverage.boundaryCount ?? 0} mahalle sınırı gerçek kaynak verisinden gösteriliyor. Sınırı bulunmayan mahalle sayısı: ${boundariesQuery.data?.coverage.missingBoundaryCount ?? 0}. Puanlar henüz demo verisidir.`}
          </div>
        </section>

        <section className="space-y-4">
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <p className="text-sm text-muted-foreground">Seçili mahalle</p>
            <h2 className="mt-1 text-xl font-bold">
              {selectedBoundary?.properties.neighborhoodName ?? selected ?? 'Mahalle seçilmedi'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {selectedBoundary?.properties.districtName ?? district} · Konya
            </p>
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Gerçek güvenli muhit puanı henüz hesaplanmadı. Doğrulanmış veri kaynakları
              ve analiz motoru tamamlandığında burada gösterilecek.
            </div>
            <div className="mt-3 text-xs text-muted-foreground">
              Harita sınır verisi: {boundariesQuery.data?.coverage.boundaryCount ?? 0} mahalle.
              Bu sayı analiz puanı veya veri kalitesi göstergesi değildir.
            </div>
          </div>
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <h3 className="mb-2 font-semibold">Kategori değerlendirmeleri</h3>
            <p className="text-sm text-muted-foreground">
              Yedi analiz kategorisi tanımlandı. Gerçek kaynak verileri doğrulanıp
              hesaplama tamamlanana kadar kategori puanları gösterilmiyor.
            </p>
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-emerald-700" />
            <h3 className="font-semibold">Pilot kapsamı</h3>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[['Karatay', '63'], ['Meram', '69'], ['Selçuklu', '72']].map(([name, count]) => (
              <div key={name} className="rounded-lg bg-muted/50 p-3 text-center">
                <div className="text-xl font-bold">{count}</div>
                <div className="mt-1 text-xs text-muted-foreground">{name}</div>
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <h3 className="font-semibold">Veri ve yöntem notu</h3>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Bu ekran arayüz prototipidir. Puanlar, güvenilirlik seviyeleri ve kapsam yüzdeleri örnektir.
            Gerçek sonuçlar doğrulanmış kaynak verileri, güncellik kontrolleri ve analiz motoru tamamlandıktan sonra üretilecektir.
          </p>
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <ArrowUpRight className="h-4 w-4" /> Seçili gösterge: {activeCategory}
          </div>
        </section>
      </div>
    </div>
  );
}
