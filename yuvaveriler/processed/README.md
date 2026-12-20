# processed/

Ham veriden türetilen ara çıktılar (Git dışı; betiklerle yeniden üretilir).

| Klasör | Üreten betik | İçerik |
|---|---|---|
| `afad_tdth/` | `scripts/tdth_parse.py` | `tdth_parameters_long.csv` (14.036 grid noktası × 16 parametre = 224.576 satır) ve `tdth_metadata.json` |

Elif arşivindeki deprem/fay/POI/sınır verileri YUVA şemasına uygun dışa
aktarımlar olduğundan doğrudan `apps/api/prisma/import-elif-datasets.mjs` ile
aktarılır; ön işleme `apps/api/prisma/preprocess-hazard-data.mjs` ile
veritabanında yapılır (ara dosya gerekmez).
