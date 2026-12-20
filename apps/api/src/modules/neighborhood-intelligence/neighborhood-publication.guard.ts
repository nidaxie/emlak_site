import { CanActivate, HttpException, Injectable } from '@nestjs/common';

/**
 * Güvenli Muhit verilerinin yayın koşulları (OSM ODbL 1.0: atıf ve türetilmiş
 * veritabanının aynı lisansla paylaşımı; Konya BB açık verisi CC BY 4.0: atıf)
 * production için henüz doğrulanmadı. NODE_ENV=production iken
 * NEIGHBORHOOD_DATA_PUBLICATION_APPROVED=true verilmedikçe kamuya açık uçlar
 * 451 döner. Deprem verisinin koruması ayrıdır ve bundan etkilenmez.
 */
export function neighborhoodPublicationAllowed(
  env: NodeJS.ProcessEnv = process.env,
) {
  if ((env.NODE_ENV ?? 'development') !== 'production') return true;
  return env.NEIGHBORHOOD_DATA_PUBLICATION_APPROVED === 'true';
}

@Injectable()
export class NeighborhoodPublicationGuard implements CanActivate {
  canActivate() {
    if (neighborhoodPublicationAllowed()) return true;
    throw new HttpException(
      {
        statusCode: 451,
        code: 'NEIGHBORHOOD_DATA_NOT_LICENSED',
        message:
          'Mahalle verilerinin yayın koşulları doğrulanmadığı için bu analiz bu ortamda yayımlanmıyor.',
      },
      451,
    );
  }
}
