import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  CreatePropertyRequest,
  DeletePropertyResponse,
  DeletedPropertyImageResponse,
  MyPropertyListQuery,
  PaginatedResponse,
  PropertyCoverResponse,
  PropertyImageOrderResponse,
  UpdatePropertyRequest,
  UpdateUserPropertyStatusRequest,
  UploadedPropertyImage,
  UserPropertyDetail,
  UserPortfolioSummary,
  UserPropertyRecord,
} from '@/types/api';

function assertApiMode(base = '/user-properties') {
  if (isMockDataEnabled) {
    throw new ApiRequestError(400, {
      statusCode: 400,
      message: 'Bu özellik gerçek API bağlantısı gerektirir.',
      error: 'Bad Request',
      timestamp: new Date().toISOString(),
      path: `/api/v1${base}`,
    });
  }
}

/** Owner listing endpoints; `/developer-properties` mirrors `/user-properties`. */
export const ownerPropertiesService = (base: string) => ({
  createUserProperty: (
    data: Partial<CreatePropertyRequest> & { clientRequestId?: string },
  ): Promise<UserPropertyRecord> => {
    assertApiMode(base);
    return request<UserPropertyRecord>(
      base,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      { auth: true },
    );
  },

  publishUserProperty: (id: string): Promise<UserPropertyRecord> => {
    assertApiMode(base);
    return request<UserPropertyRecord>(
      `${base}/${id}/publish`,
      { method: 'POST' },
      { auth: true },
    );
  },

  uploadUserPropertyImage: (
    propertyId: string,
    file: File,
    clientImageId?: string,
  ): Promise<UploadedPropertyImage> => {
    assertApiMode(base);
    const body = new FormData();
    body.append('file', file);
    if (clientImageId) body.append('clientImageId', clientImageId);
    return request<UploadedPropertyImage>(
      `${base}/${propertyId}/images`,
      {
        method: 'POST',
        body,
      },
      { auth: true },
    );
  },

  updateUserPropertyImageOrder: (
    propertyId: string,
    imageIds: string[],
  ): Promise<PropertyImageOrderResponse> => {
    assertApiMode(base);
    return request<PropertyImageOrderResponse>(
      `${base}/${propertyId}/images/order`,
      {
        method: 'PATCH',
        body: JSON.stringify({ imageIds }),
      },
      { auth: true },
    );
  },

  setUserPropertyCover: (
    propertyId: string,
    imageId: string,
  ): Promise<PropertyCoverResponse> => {
    assertApiMode(base);
    return request<PropertyCoverResponse>(
      `${base}/${propertyId}/images/${imageId}/cover`,
      { method: 'PATCH' },
      { auth: true },
    );
  },

  deleteUserPropertyImage: (
    propertyId: string,
    imageId: string,
  ): Promise<DeletedPropertyImageResponse> => {
    assertApiMode(base);
    return request<DeletedPropertyImageResponse>(
      `${base}/${propertyId}/images/${imageId}`,
      { method: 'DELETE' },
      { auth: true },
    );
  },

  getMyUserPropertySummary: (): Promise<UserPortfolioSummary> => {
    assertApiMode(base);
    return request<UserPortfolioSummary>(
      `${base}/me/summary`,
      {},
      { auth: true },
    );
  },

  getMyUserProperties: (
    query: MyPropertyListQuery = {},
  ): Promise<PaginatedResponse<UserPropertyRecord>> => {
    assertApiMode(base);
    return request<PaginatedResponse<UserPropertyRecord>>(
      `${base}/me${queryString(query)}`,
      {},
      { auth: true },
    );
  },

  getMyUserProperty: (id: string): Promise<UserPropertyDetail> => {
    assertApiMode(base);
    return request<UserPropertyDetail>(
      `${base}/me/${id}`,
      {},
      { auth: true },
    );
  },

  updateUserProperty: (
    id: string,
    data: UpdatePropertyRequest,
  ): Promise<UserPropertyRecord> => {
    assertApiMode(base);
    return request<UserPropertyRecord>(
      `${base}/${id}`,
      { method: 'PATCH', body: JSON.stringify(data) },
      { auth: true },
    );
  },

  updateUserPropertyStatus: (
    id: string,
    data: UpdateUserPropertyStatusRequest,
  ): Promise<UserPropertyRecord> => {
    assertApiMode(base);
    return request<UserPropertyRecord>(
      `${base}/${id}/status`,
      { method: 'PATCH', body: JSON.stringify(data) },
      { auth: true },
    );
  },

  deleteUserProperty: (id: string): Promise<DeletePropertyResponse> => {
    assertApiMode(base);
    return request<DeletePropertyResponse>(
      `${base}/${id}`,
      { method: 'DELETE' },
      { auth: true },
    );
  },
});

export const userPropertiesService = ownerPropertiesService('/user-properties');
export const developerPropertiesService = ownerPropertiesService(
  '/developer-properties',
);
