# GEOSPATIAL_DATA_CONTRACT — Taslak

Alan adları PDF §7, §22, §32'den alındı. Tür/birim/zorunluluk sütunları **öneridir, doğrulanmamıştır**. Tüm harici kayıtlarda ek: `source`, `sourceVersion`, `importedAt` (PDF §23).

## PointOfInterest
| Alan | Tür | Birim | Zorunlu | Not |
|---|---|---|---|---|
| id | uuid/int | - | Z | |
| name | text | - | O | |
| type | enum | - | Z | HOSPITAL, HEALTH_CENTER, POLICE, GENDARMERIE, FIRE_STATION, ASSEMBLY_AREA, PHARMACY, PUBLIC_TRANSPORT |
| latitude / longitude | double | derece, EPSG:4326 | Z | bbox kontrolü |
| location | geography(Point,4326) | - | Z | GiST index |
| source, sourceExternalId | text | - | Z | |
| cityId, districtId | int | - | O | |
| updatedAt | timestamptz | UTC | Z | |
| sourceVersion, importedAt | text, timestamptz | - | Z | |

## EarthquakeEvent
| Alan | Tür | Birim | Zorunlu |
|---|---|---|---|
| id, externalId | text | - | Z |
| eventTime | timestamptz | UTC (AFAD UTC, PDF §19) | Z |
| latitude, longitude | double | derece | Z |
| depth | double | km (UNVERIFIED) | O |
| magnitude | double | - | Z |
| magnitudeType | text | - | O |
| location | geography(Point,4326) | - | Z |
| source, importedAt | text, timestamptz | - | Z |

## EarthquakeHazardSample
id, latitude, longitude, pga (g, UNVERIFIED), hazardType (PGA/SA/tekrar periyodu — UNVERIFIED), source, sourceVersion, importedAt. Hepsi Z (pga birimi doğrulanınca netleşir).

## ActiveFault
id, name (O), geometry (geography/geometry LineString, 4326; kaynak CRS doğrulanacak) Z, source Z, sourceVersion, importedAt. Lisans (MTA) UNVERIFIED.

## PropertyAnalysis (PDF §32)
propertyId, analysisType (neighborhood/earthquake), resultJson, modelVersion, dataVersion, calculatedAt — hepsi Z. Koordinat/dataVersion/modelVersion değişince yeniden hesapla.

## Güncellik
EarthquakeEvent: zamanlanmış sync. Hazard/Fault: statik, sürümlü import (PDF §23).
