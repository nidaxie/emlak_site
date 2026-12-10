# FAZ 5.1 — Geoapify araştırma ve test artefaktları

Bu klasör uygulama kodundan bağımsızdır. API, web, Prisma veya Docker bu dosyaları kullanmaz.

| Yol | İçerik | Git |
|---|---|---|
| `dataset/addresses.json`, `.csv` | 100 Türkiye test adresi (v0 taslak) | evet |
| `dataset/negative-cases.json` | 23 negatif/sınır durum | evet |
| `dataset/reverse-fixed-points.json` | 12 sabit reverse noktası (+24 nokta çalışma anında forward sonuçlarından türetilir) | evet |
| `dataset/autocomplete-cases.json` | 22 autocomplete senaryosu | evet |
| `fixtures/geoapify-fixtures.json` | SENTETİK hata/sınıflandırma fixture'ları (gerçek yanıt değil) | evet |
| `scripts/build-dataset.mjs` | Veri setini üretir | evet |
| `scripts/geoapify-faz51.mjs` | Test scripti (dry-run, fixtures, live) | evet |
| `results/` | Canlı çalışma çıktıları | **hayır** (`results/.gitignore`) |

## Çalıştırma (repo kökünden)

```powershell
node research/faz-5.1/scripts/geoapify-faz51.mjs --dry-run
node research/faz-5.1/scripts/geoapify-faz51.mjs --fixtures
node research/faz-5.1/scripts/geoapify-faz51.mjs --live
```

`--live` için `GEOAPIFY_API_KEY`, ortam değişkeninde ya da repo kökündeki `.env` dosyasında tanımlı olmalıdır (`.env` gitignore'dadır). Script anahtarı ve anahtar içeren URL'yi hiçbir zaman yazdırmaz ve kaydetmez. Hız yaklaşık 0,9 istek/sn'dir; tam çalıştırma yaklaşık 312 istek (yaklaşık 312 kredi) ve 6 dakika sürer. Tekrarlanan `429` yanıtında script durur. `401` ve `403` yanıtlarında hemen durur.

Seçenekler: `--suites=forward,negative,reverse,autocomplete`, `--limit=N` (forward için ilk N adres).

## Veri seti uyarıları

- `addressSourceStatus = UNVERIFIED_DRAFT`: Adres metinleri kamuya açık kurum ve yerler için hazırlanmış taslaktır. Canlı testten önce kurumların resmî sitelerinden teyit edilmelidir. Bina numarası yalnız 18 kayıtta doludur.
- `SYNTHETIC` (IST-11): Harfli numara davranışını görmek için uydurulmuş bir numaradır. Doğruluk ölçümüne girmez.
- **Bağımsız referans koordinatı 100 kayıtta da boştur.** Geoapify'ın veya başka bir geocoder'ın çıktısı referans olarak kullanılmaz. Doldurma prosedürü:
  1. Kurumun resmî sitesindeki adres ve, varsa, harita pini kontrol edilir.
  2. Bir kişi bina girişini uydu görüntüsü üzerinde elle işaretler.
  3. `referenceSource` alanına `MANUAL_AERIAL` ve kaynak URL, `referenceAccuracy` alanına tahmini metre (ör. `5`) yazılır.
  4. Referans yoksa sonuç mesafe metriklerine girmez ve `UNVERIFIABLE`/`BUILDING_CANDIDATE` olarak kalır.
