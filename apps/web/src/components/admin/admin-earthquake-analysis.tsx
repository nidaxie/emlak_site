import { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Circle, CircleMarker, Popup, GeoJSON } from 'react-leaflet';
import type { FeatureCollection } from 'geojson';
import { request } from '@/lib/api-client';
import { useAdminProperties } from '@/hooks/use-api';
import type { AdminProperty } from '@/types/api';
import 'leaflet/dist/leaflet.css';

type DistanceBand = {
  distanceBand: string;
  totalEarthquakes: number;
  afad: number;
  usgs: number;
  maxMagnitude: number | null;
  averageDepthKm: number | null;
  nearestEarthquakeKm: number | null;
};

type AnnualStat = {
  year: number;
  earthquakeCount: number;
  maxMagnitude: number | null;
  averageMagnitude: number | null;
  averageDepthKm: number | null;
};

type Cluster = {
  year: number;
  clusterId: number;
  earthquakeCount: number;
  maxMagnitude: number | null;
  firstEarthquake: string;
  lastEarthquake: string;
  spreadKm: number | null;
  latitude: number;
  longitude: number;
};

type HazardAnalysis = {
  status: string;
  property: { id: string; latitude: number; longitude: number };
  analysisRadiusKm: number;
  nearestFault: {
    distanceKm?: number;
    name?: string;
    [key: string]: unknown;
  } | null;
  nearbyFaultsGeoJson: FeatureCollection;
  earthquakeDistanceBands: DistanceBand[];
  annualEarthquakeStats: AnnualStat[];
  earthquakeClusters: Cluster[];
  earthquakeClusterSummary: {
    totalClusters: number;
    clusteredEarthquakes: number;
    totalNearbyEarthquakes: number;
    noiseEarthquakes: number;
    clusteredPercentage: number;
  };
  limitations: string[];
  disclaimer: string;
};

const number = (value: number | null | undefined, digits = 1) =>
  value == null ? '—' : value.toFixed(digits);

export function AdminEarthquakeAnalysis() {
  const propertiesQuery = useAdminProperties(
    { page: 1, limit: 100, deleted: 'false' },
    true,
  );

  const [selectedId, setSelectedId] = useState('');
  const [analysis, setAnalysis] = useState<HazardAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const allProperties = propertiesQuery.data?.items ?? [];
  const properties = allProperties.filter((property: AdminProperty) => {
    const lat = Number(property.latitude);
    const lng = Number(property.longitude);
    return property.latitude != null && property.longitude != null &&
      Number.isFinite(lat) && Number.isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  });

  useEffect(() => {
    if (!selectedId && properties.length > 0) {
      setSelectedId(properties[0].id);
    }
  }, [properties, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setAnalysis(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError('');
    setAnalysis(null);

    request<HazardAnalysis>(
      `/hazards/properties/${selectedId}`,
      {},
      { auth: true },
    )
      .then((result) => {
        if (active) setAnalysis(result);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Deprem analizi alınamadı.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedId]);

  const selectedProperty = properties.find((property) => property.id === selectedId);
  const maxAnnualCount = Math.max(
    1,
    ...(analysis?.annualEarthquakeStats ?? []).map((item) => item.earthquakeCount),
  );

  return (
    <section className="surface mt-5 space-y-6 p-5 sm:p-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">
          YUVA · Konumsal analiz
        </p>
        <h2 className="mt-2 text-2xl font-extrabold">Deprem analiz paneli</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          İlan konumuna göre tarihsel deprem kayıtları, mesafeler ve kümelenme analizi
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <label className="grid gap-2 text-sm font-semibold">
          Analiz edilecek ilan
          <select
            className="min-h-11 rounded-xl border border-border bg-background px-3"
            value={selectedId}
            onChange={(event) => setSelectedId(event.target.value)}
            disabled={propertiesQuery.isLoading || properties.length === 0}
          >
            {properties.length === 0 && <option value="">Koordinatlı ilan bulunamadı</option>}
            {properties.map((property) => (
              <option key={property.id} value={property.id}>
                {property.title} · {property.city} / {property.district}
              </option>
            ))}
          </select>
        </label>
        <div className="text-xs text-muted-foreground">
          {propertiesQuery.isLoading
            ? 'İlanlar yükleniyor…'
            : `${properties.length} koordinatlı ilan`}
        </div>
      </div>

      {propertiesQuery.isError && (
        <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          İlan listesi yüklenemedi. Yönetici oturumunuzu ve API bağlantısını kontrol edin.
        </p>
      )}

      {selectedProperty && (
        <div className="rounded-xl bg-secondary/50 p-4 text-sm">
          <strong>{selectedProperty.title}</strong>
          <p className="mt-1 text-muted-foreground">
            {[selectedProperty.neighborhood, selectedProperty.district, selectedProperty.city]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      )}

      {loading && (
        <div className="rounded-xl bg-secondary/40 p-8 text-center text-sm text-muted-foreground">
          Deprem kayıtları ve kümeler analiz ediliyor…
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</div>
      )}

      {analysis?.status === 'INSUFFICIENT_DATA' && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Bu ilan için konum koordinatları bulunamadığından deprem analizi yapılamıyor.
          Önce ilanın enlem ve boylam bilgilerini tamamlayın.
        </div>
      )}
      {analysis && analysis.status !== 'INSUFFICIENT_DATA' && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="50 km içindeki deprem" value={analysis.earthquakeClusterSummary.totalNearbyEarthquakes.toLocaleString('tr-TR')} />
            <Metric label="Tespit edilen küme" value={analysis.earthquakeClusterSummary.totalClusters.toLocaleString('tr-TR')} />
            <Metric label="Kümelenen deprem" value={analysis.earthquakeClusterSummary.clusteredEarthquakes.toLocaleString('tr-TR')} />
            <Metric label="Kümelenme oranı" value={`%${number(analysis.earthquakeClusterSummary.clusteredPercentage, 2)}`} />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <div className="min-w-0">
              <h3 className="mb-3 font-bold">Deprem kümeleri haritası</h3>
              <div className="h-[420px] overflow-hidden rounded-xl border border-border">
                <MapContainer
                  key={`${analysis.property.latitude}-${analysis.property.longitude}`}
                  center={[analysis.property.latitude, analysis.property.longitude]}
                  zoom={9}
                  scrollWheelZoom
                  className="h-full w-full"
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <GeoJSON
                    key={`${selectedId}-${analysis.nearbyFaultsGeoJson.features.length}`}
                    data={analysis.nearbyFaultsGeoJson}
                    style={() => ({ color: '#dc2626', weight: 3, opacity: 0.85 })}
                    onEachFeature={(feature, layer) => {
                      const properties = feature.properties ?? {};
                      const distance = Number(properties.distanceKm);
                      const popup = document.createElement('div');

                      const title = document.createElement('strong');
                      title.textContent = String(properties.name ?? 'İsimsiz fay');
                      popup.append(title);

                      const typeLine = document.createElement('div');
                      typeLine.textContent = `Fay tipi: ${properties.faultType ?? 'Belirtilmemiş'}`;
                      popup.append(typeLine);

                      const length = Number(properties.lengthKm);
                      const lengthLine = document.createElement('div');
                      lengthLine.textContent = `Uzunluk: ${
                        Number.isFinite(length) ? `${length.toFixed(2)} km` : 'Belirtilmemiş'
                      }`;
                      popup.append(lengthLine);

                      const distanceLine = document.createElement('div');
                      distanceLine.textContent = `İlana uzaklık: ${
                        Number.isFinite(distance) ? `${distance.toFixed(2)} km` : '—'
                      }`;
                      popup.append(distanceLine);

                      layer.bindPopup(popup);
                    }}
                  />
                  <Circle
                    center={[analysis.property.latitude, analysis.property.longitude]}
                    radius={analysis.analysisRadiusKm * 1000}
                    interactive={false}
                    pathOptions={{ color: '#2563eb', fillColor: '#60a5fa', fillOpacity: 0.06 }}
                  />
                  <CircleMarker
                    center={[analysis.property.latitude, analysis.property.longitude]}
                    radius={8}
                    pathOptions={{ color: '#1d4ed8', fillColor: '#2563eb', fillOpacity: 1 }}
                  >
                    <Popup>Seçilen ilan konumu</Popup>
                  </CircleMarker>
                  {analysis.earthquakeClusters.map((cluster, index) => (
                    <CircleMarker
                      key={`${cluster.year}-${cluster.clusterId}-${index}`}
                      center={[cluster.latitude, cluster.longitude]}
                      radius={Math.max(5, Math.min(13, 4 + cluster.earthquakeCount / 8))}
                      pathOptions={{
                        color: '#b45309',
                        fillColor: '#f59e0b',
                        fillOpacity: 0.65,
                        weight: 1,
                      }}
                    >
                      <Popup>
                        <strong>{cluster.year} · Küme {cluster.clusterId}</strong>
                        <br />
                        Deprem sayısı: {cluster.earthquakeCount}
                        <br />
                        En büyük büyüklük: {number(cluster.maxMagnitude)}
                        <br />
                        Yayılım: {number(cluster.spreadKm)} km
                      </Popup>
                    </CircleMarker>
                  ))}
                </MapContainer>
              </div>
              <div className="mt-3 rounded-xl border border-border bg-card p-3">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <strong className="text-sm">Harita açıklaması</strong>
                  <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
                    {analysis.nearbyFaultsGeoJson.features.length} fay segmenti
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-2">
                    <span className="h-1 w-5 rounded bg-red-600" />
                    Fay hatları
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full bg-blue-600" />
                    İlan konumu
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full bg-amber-500" />
                    Deprem kümeleri
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 rounded-full border-2 border-blue-600" />
                    50 km analiz alanı
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-3 font-bold">Mesafeye göre deprem dağılımı</h3>
              <div className="space-y-3">
                {analysis.earthquakeDistanceBands.map((band) => (
                  <div key={band.distanceBand} className="rounded-xl border border-border p-4">
                    <div className="flex items-center justify-between gap-2">
                      <strong>{band.distanceBand}</strong>
                      <span className="text-xl font-extrabold tabular-nums">
                        {band.totalEarthquakes.toLocaleString('tr-TR')}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                      <span>AFAD: {band.afad}</span>
                      <span>USGS: {band.usgs}</span>
                      <span>En büyük: {number(band.maxMagnitude)}</span>
                      <span>Ort. derinlik: {number(band.averageDepthKm)} km</span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      En yakın kayıt: {number(band.nearestEarthquakeKm, 2)} km
                    </p>
                  </div>
                ))}
              </div>
              {analysis.nearestFault && (
                <div className="mt-3 rounded-xl border border-border p-4 text-sm">
                  <strong>En yakın fay kaydı</strong>
                  <p className="mt-1 text-muted-foreground">
                    {analysis.nearestFault.name ?? 'Fay adı belirtilmemiş'}
                    {analysis.nearestFault.distanceKm != null
                      ? ` · ${number(analysis.nearestFault.distanceKm, 2)} km`
                      : ''}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div>
            <h3 className="mb-3 font-bold">Yıllara göre deprem kayıtları</h3>
            <div className="space-y-3">
              {analysis.annualEarthquakeStats.map((item) => (
                <div key={item.year} className="grid grid-cols-[48px_1fr_48px] items-center gap-3 text-sm">
                  <span className="font-semibold tabular-nums">{item.year}</span>
                  <div className="h-3 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${(item.earthquakeCount / maxAnnualCount) * 100}%` }}
                    />
                  </div>
                  <span className="text-right tabular-nums">{item.earthquakeCount}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Yıl</th>
                    <th className="py-2 pr-3">Deprem</th>
                    <th className="py-2 pr-3">Maks. büyüklük</th>
                    <th className="py-2 pr-3">Ort. büyüklük</th>
                    <th className="py-2">Ort. derinlik</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.annualEarthquakeStats.map((item) => (
                    <tr key={item.year} className="border-b border-border/60">
                      <td className="py-2 pr-3">{item.year}</td>
                      <td className="py-2 pr-3">{item.earthquakeCount}</td>
                      <td className="py-2 pr-3">{number(item.maxMagnitude)}</td>
                      <td className="py-2 pr-3">{number(item.averageMagnitude)}</td>
                      <td className="py-2">{number(item.averageDepthKm)} km</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-border p-4">
            <h3 className="font-bold">Kümeleme özeti</h3>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <p>Toplam yakın deprem: <strong>{analysis.earthquakeClusterSummary.totalNearbyEarthquakes}</strong></p>
              <p>Kümelenen kayıt: <strong>{analysis.earthquakeClusterSummary.clusteredEarthquakes}</strong></p>
              <p>Küme dışında kalan: <strong>{analysis.earthquakeClusterSummary.noiseEarthquakes}</strong></p>
            </div>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">
              Kümeleme parametreleri: yıllık gruplama, 3 km komşuluk mesafesi ve en az 3 kayıt.
              Bu yöntem keşif amaçlıdır; bilimsel olarak doğrulanmış bir risk sınıflandırması değildir.
            </p>
          </div>

          {analysis.limitations.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
              {analysis.limitations.map((item) => <p key={item}>{item}</p>)}
            </div>
          )}

          <p className="rounded-xl bg-secondary/50 p-4 text-xs leading-5 text-muted-foreground">
            {analysis.disclaimer}
          </p>
        </>
      )}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-extrabold tabular-nums">{value}</p>
    </div>
  );
}
