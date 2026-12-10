import type { AddressKind, LocationState, PropertyStructuredAddress } from '@/types/api';

// Read-only rows for the admin detail screens: structured address parts,
// location status and the stored coordinates (admins see them all).

type Row = PropertyStructuredAddress & LocationState & {
  latitude?: string | null;
  longitude?: string | null;
  inSite?: boolean;
};

const kindText: Record<AddressKind, string> = {
  BUILDING: 'Numaralı bina',
  UNNUMBERED: 'Numarasız',
  PARCEL: 'Arsa (ada/parsel)',
};

const sourceText: Record<string, string> = {
  GEOCODER_CONFIRMED: 'Adres araması + sahibi onayladı',
  MANUAL_PIN: 'Sahibi haritada işaretledi',
};

export function adminLocationStatus(row: Row) {
  if (row.locationStatus === 'CONFIRMED') {
    return row.locationConfirmedForCurrentAddress ? 'Konum doğrulandı' : 'Adres değişti, konum yeniden doğrulanmalı';
  }
  if (!row.addressKind && row.latitude) return 'Eski kayıt: konum doğrulanmamış';
  return 'Konum henüz belirlenmedi';
}

export function adminLocationRows(row: Row): Array<[string, string]> {
  const dash = (value: string | null | undefined) => (value && value.trim() ? value : '—');
  const rows: Array<[string, string]> = [
    ['Adres türü', row.addressKind ? kindText[row.addressKind] : 'Yapılandırılmamış (eski kayıt)'],
  ];
  if (row.addressKind) {
    rows.push(['Cadde / sokak', dash(row.street)]);
    if (row.addressKind === 'BUILDING') rows.push(['Dış kapı no', dash(row.buildingNo)]);
    if (row.buildingName) rows.push(['Bina adı', row.buildingName]);
    if (row.siteName) rows.push(['Site', row.siteName]);
    if (row.blockName) rows.push(['Blok', row.blockName]);
    if (row.cadastralBlock || row.parcelNumber) rows.push(['Ada / parsel', `${dash(row.cadastralBlock)} / ${dash(row.parcelNumber)}`]);
    rows.push(['Posta kodu', dash(row.postalCode)]);
    if (row.addressNote) rows.push(['Adres tarifi (gizli)', row.addressNote]);
  }
  rows.push(['Konum durumu', adminLocationStatus(row)]);
  if (row.locationSource) rows.push(['Konum kaynağı', sourceText[row.locationSource] ?? row.locationSource]);
  rows.push([
    'Koordinat',
    row.latitude && row.longitude
      ? `${row.latitude}, ${row.longitude}${row.locationStatus === 'CONFIRMED' && row.locationConfirmedForCurrentAddress ? '' : ' (doğrulanmamış)'}`
      : 'Belirtilmemiş',
  ]);
  return rows;
}
