import { CanActivate, HttpException, Injectable } from '@nestjs/common';

/**
 * AFAD (TDTH, katalog) ve MTA (Diri Fay Haritası) verilerinin yayın izinleri
 * alınmadı. Bu koruma, verilerin ve türetilmiş analizlerin production
 * ortamında yanlışlıkla kamuya açılmasını engeller: NODE_ENV=production iken
 * EARTHQUAKE_DATA_PUBLICATION_APPROVED=true açıkça verilmedikçe kamuya açık
 * deprem uç noktaları 451 (Unavailable For Legal Reasons) döner. Geliştirme
 * ve test ortamlarında (yerel kullanım) etkisizdir.
 */
export function earthquakePublicationAllowed(
  env: NodeJS.ProcessEnv = process.env,
) {
  if ((env.NODE_ENV ?? 'development') !== 'production') return true;
  return env.EARTHQUAKE_DATA_PUBLICATION_APPROVED === 'true';
}

@Injectable()
export class EarthquakePublicationGuard implements CanActivate {
  canActivate() {
    if (earthquakePublicationAllowed()) return true;
    throw new HttpException(
      {
        statusCode: 451,
        code: 'EARTHQUAKE_DATA_NOT_LICENSED',
        message:
          'Deprem verilerinin yayın izinleri alınmadığı için bu analiz bu ortamda yayımlanmıyor.',
      },
      451,
    );
  }
}
