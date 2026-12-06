import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  AdminAuditEntry,
  AuditLogListQuery,
  AuditSummary,
  AuditSummaryQuery,
  PaginatedResponse,
} from '@/types/api';

function assertApiModeForAdminAudit() {
  if (isMockDataEnabled) {
    throw new ApiRequestError(400, {
      statusCode: 400,
      message: 'Bu özellik gerçek API bağlantısı gerektirir.',
      error: 'Bad Request',
      timestamp: new Date().toISOString(),
      path: '/api/v1/admin/audit-logs',
    });
  }
}

export const adminAuditService = {
  getAuditLogs: (
    query: AuditLogListQuery,
  ): Promise<PaginatedResponse<AdminAuditEntry>> => {
    assertApiModeForAdminAudit();
    return request<PaginatedResponse<AdminAuditEntry>>(
      `/admin/audit-logs${queryString(query)}`,
      {},
      { auth: true },
    );
  },
  getAuditLog: (id: string): Promise<AdminAuditEntry> => {
    assertApiModeForAdminAudit();
    return request<AdminAuditEntry>(`/admin/audit-logs/${id}`, {}, { auth: true });
  },
  getSummary: (query: AuditSummaryQuery): Promise<AuditSummary> => {
    assertApiModeForAdminAudit();
    return request<AuditSummary>(
      `/admin/audit-logs/summary${queryString(query)}`,
      {},
      { auth: true },
    );
  },
};
