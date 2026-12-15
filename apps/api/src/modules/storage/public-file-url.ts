export function publicFileUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/files/${fileId}` : null;
}

export function agentOwnedFileUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/properties/me/files/${fileId}` : null;
}

export function agentOwnedLogoUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/agents/me/files/${fileId}` : null;
}

export function adminPropertyFileUrl(propertyId: string, fileId: string) {
  return `/api/v1/admin/properties/${propertyId}/files/${fileId}`;
}

export function adminAgentLogoUrl(
  profileId: string,
  fileId: string | null | undefined,
) {
  return fileId ? `/api/v1/admin/agents/${profileId}/files/${fileId}` : null;
}

export function userOwnedFileUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/user-properties/me/files/${fileId}` : null;
}

export function developerOwnedFileUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/developer-properties/me/files/${fileId}` : null;
}

export function developerOwnedLogoUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/developers/me/files/${fileId}` : null;
}

export function adminDeveloperFileUrl(
  profileId: string,
  fileId: string | null | undefined,
) {
  return fileId
    ? `/api/v1/admin/developers/${profileId}/files/${fileId}`
    : null;
}

export function developerProjectFileUrl(fileId: string | null | undefined) {
  return fileId ? `/api/v1/projects/me/files/${fileId}` : null;
}

export function adminProjectFileUrl(projectId: string, fileId: string) {
  return `/api/v1/admin/projects/${projectId}/files/${fileId}`;
}
