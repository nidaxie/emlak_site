import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/auth-context';
import { developerPanelApi, developerPropertiesApi } from '@/services/api';
import type { MyPropertyListQuery, OwnedProjectListQuery } from '@/types/api';

/** Every developer-panel key starts with `dev` and the signed-in user id. */
export const devKeys = {
  root: (uid: string) => ['dev', uid] as const,
  profile: (uid: string) => ['dev', uid, 'profile'] as const,
  showcase: (uid: string) => ['dev', uid, 'showcase'] as const,
  projects: (uid: string, q: OwnedProjectListQuery) =>
    ['dev', uid, 'projects', q] as const,
  projectSummary: (uid: string) => ['dev', uid, 'project-summary'] as const,
  project: (uid: string, id: string) => ['dev', uid, 'project', id] as const,
  properties: (uid: string, q: MyPropertyListQuery) =>
    ['dev', uid, 'properties', q] as const,
  propertySummary: (uid: string) => ['dev', uid, 'property-summary'] as const,
  property: (uid: string, id: string) => ['dev', uid, 'property', id] as const,
};

function useUid() {
  const { user } = useAuth();
  return user?.id ?? '';
}

export function useDeveloperProfile(enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.profile(uid),
    queryFn: developerPanelApi.profile,
    enabled: enabled && !!uid,
  });
}

export function useDeveloperShowcase(enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.showcase(uid),
    queryFn: developerPanelApi.showcase,
    enabled: enabled && !!uid,
  });
}

export function useOwnedProjects(q: OwnedProjectListQuery, enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.projects(uid, q),
    queryFn: () => developerPanelApi.projects(q),
    enabled: enabled && !!uid,
  });
}

export function useOwnedProjectSummary(enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.projectSummary(uid),
    queryFn: developerPanelApi.projectSummary,
    enabled: enabled && !!uid,
  });
}

export function useOwnedProject(id: string, enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.project(uid, id),
    queryFn: () => developerPanelApi.project(id),
    enabled: enabled && !!uid && !!id,
  });
}

export function useDeveloperProperties(q: MyPropertyListQuery, enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.properties(uid, q),
    queryFn: () => developerPropertiesApi.getMyUserProperties(q),
    enabled: enabled && !!uid,
  });
}

export function useDeveloperPropertySummary(enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.propertySummary(uid),
    queryFn: () => developerPropertiesApi.getMyUserPropertySummary(),
    enabled: enabled && !!uid,
  });
}

export function useDeveloperProperty(id: string, enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: devKeys.property(uid, id),
    queryFn: () => developerPropertiesApi.getMyUserProperty(id),
    enabled: enabled && !!uid && !!id,
  });
}

/** Refreshes owner data plus the public lists a change can affect. */
export function useInvalidateDeveloper() {
  const qc = useQueryClient();
  const uid = useUid();
  return () => {
    void qc.invalidateQueries({ queryKey: devKeys.root(uid) });
    void qc.invalidateQueries({ queryKey: ['properties'] });
    void qc.invalidateQueries({ queryKey: ['property'] });
    void qc.invalidateQueries({ queryKey: ['favorites'] });
    void qc.invalidateQueries({ queryKey: ['pub'] });
  };
}
