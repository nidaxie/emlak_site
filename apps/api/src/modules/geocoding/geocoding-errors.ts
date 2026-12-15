import { HttpException, HttpStatus } from '@nestjs/common';

// Stable application error codes for the geocoding / location contract.
// The global filter adds `code` to the usual {statusCode, message, error}.
export const GeoErrorCode = {
  GEOCODING_UNAVAILABLE: 'GEOCODING_UNAVAILABLE',
  GEOCODING_TIMEOUT: 'GEOCODING_TIMEOUT',
  GEOCODING_QUOTA_EXCEEDED: 'GEOCODING_QUOTA_EXCEEDED',
  ADDRESS_NOT_FOUND: 'ADDRESS_NOT_FOUND',
  ADDRESS_AMBIGUOUS: 'ADDRESS_AMBIGUOUS',
  ADDRESS_MISMATCH: 'ADDRESS_MISMATCH',
  INVALID_COORDINATES: 'INVALID_COORDINATES',
  LOCATION_OUTSIDE_TURKEY: 'LOCATION_OUTSIDE_TURKEY',
  LOCATION_PROVINCE_MISMATCH: 'LOCATION_PROVINCE_MISMATCH',
  LOCATION_DISTRICT_MISMATCH: 'LOCATION_DISTRICT_MISMATCH',
  LOCATION_VALIDATION_UNAVAILABLE: 'LOCATION_VALIDATION_UNAVAILABLE',
  LOCATION_CONFIRMATION_REQUIRED: 'LOCATION_CONFIRMATION_REQUIRED',
  STALE_ADDRESS_FINGERPRINT: 'STALE_ADDRESS_FINGERPRINT',
  INVALID_CANDIDATE: 'INVALID_CANDIDATE',
  STRUCTURED_ADDRESS_REQUIRED: 'STRUCTURED_ADDRESS_REQUIRED',
  PROVIDER_RESULT_STORAGE_DISABLED: 'PROVIDER_RESULT_STORAGE_DISABLED',
} as const;

export type GeoErrorCode = (typeof GeoErrorCode)[keyof typeof GeoErrorCode];

const spec: Record<GeoErrorCode, { status: HttpStatus; message: string }> = {
  GEOCODING_UNAVAILABLE: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message:
      'Adres arama servisine şu anda ulaşılamıyor. Konumu haritadan işaretleyebilirsiniz.',
  },
  GEOCODING_TIMEOUT: {
    status: HttpStatus.GATEWAY_TIMEOUT,
    message:
      'Adres arama servisi zamanında yanıt vermedi. Tekrar deneyin veya konumu haritadan işaretleyin.',
  },
  GEOCODING_QUOTA_EXCEEDED: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message:
      'Adres arama limiti doldu. Biraz sonra tekrar deneyin veya konumu haritadan işaretleyin.',
  },
  ADDRESS_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Adres bulunamadı. Konumu haritadan işaretleyin.',
  },
  ADDRESS_AMBIGUOUS: {
    status: HttpStatus.CONFLICT,
    message: 'Adres için birden fazla olası konum bulundu. Doğru konumu seçin.',
  },
  ADDRESS_MISMATCH: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: 'Seçilen konum, girilen il veya ilçe ile uyuşmuyor.',
  },
  INVALID_COORDINATES: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Koordinatlar geçersiz.',
  },
  LOCATION_OUTSIDE_TURKEY: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message: 'Seçilen konum Türkiye sınırları dışında.',
  },
  LOCATION_PROVINCE_MISMATCH: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message:
      'Haritada seçtiğiniz konum, adres bilgilerinde belirttiğiniz il içerisinde bulunmuyor. Lütfen adresinizi veya haritadaki konumu kontrol edin.',
  },
  LOCATION_DISTRICT_MISMATCH: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    message:
      'Haritada seçtiğiniz konum, adres bilgilerinde belirttiğiniz ilçe içerisinde bulunmuyor. Lütfen adresinizi veya haritadaki konumu kontrol edin.',
  },
  LOCATION_VALIDATION_UNAVAILABLE: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message:
      'Konum kıyı veya sınır yakınında ve şu anda doğrulanamıyor. Biraz sonra tekrar deneyin.',
  },
  LOCATION_CONFIRMATION_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Yayınlamadan önce konumu haritada onaylayın.',
  },
  STALE_ADDRESS_FINGERPRINT: {
    status: HttpStatus.CONFLICT,
    message: 'Adres bu arada değişti. Adresi yenileyip konumu tekrar seçin.',
  },
  INVALID_CANDIDATE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Konum adayı geçersiz veya süresi dolmuş. Adresi tekrar arayın.',
  },
  PROVIDER_RESULT_STORAGE_DISABLED: {
    status: HttpStatus.CONFLICT,
    message:
      'Adres arama sonucu doğrudan kaydedilemiyor. Konumu haritada kendiniz işaretleyip onaylayın.',
  },
  STRUCTURED_ADDRESS_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Konumu onaylamak için önce il, ilçe, mahalle ve adres bilgilerini eksiksiz girin.',
  },
};

export class GeoException extends HttpException {
  constructor(
    readonly code: GeoErrorCode,
    extra: Record<string, unknown> = {},
  ) {
    const { status, message } = spec[code];
    super(
      { message, error: HttpStatus[status] ?? 'Error', code, ...extra },
      status,
    );
  }
}

export const geoErrorSpec = spec;
