import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LocationOwner } from '@/services/geocoding';
import type { ManualPinCheck, OwnedProjectListItem, PropertyType } from '@/types/api';
import { AddressFields } from './address-fields';
import {
  addressFromRecord,
  addressProblems,
  addressSaveBody,
  addressSignature,
  emptyAddress,
  locationView,
  locationViewText,
  type AddressContext,
  type AddressFormValues,
  type AddressTarget,
} from './address-model';
import { LocationConfirmPanel, type PreparedRecord, type SavedLocation } from './location-confirm-panel';
import type { MapView } from './leaflet-maps';

type LinkedProject = Pick<
  OwnedProjectListItem,
  | 'id' | 'name' | 'blockCount' | 'cityId' | 'districtId' | 'neighborhoodId' | 'addressKind' | 'street'
  | 'buildingNo' | 'siteName' | 'postalCode' | 'cadastralBlock' | 'parcelNumber' | 'latitude' | 'longitude'
  | 'locationStatus' | 'locationConfirmedForCurrentAddress'
>;

/**
 * Address + location state of the listing editor, kept out of App.tsx.
 * `saved` mirrors what the API stores, so the address can be compared
 * (dirty / confirmation still valid) without extra requests.
 */
/** Listing and project editors share this hook (target picks the rules). */
export function usePropertyLocation<T extends SavedLocation>({
  owner,
  target = 'property',
  propertyType,
  project,
  record,
  ensureRecord,
  afterConfirm,
  onStale,
  syncDraft,
  disabled,
}: {
  owner: LocationOwner;
  target?: AddressTarget;
  propertyType?: PropertyType;
  project: LinkedProject | null;
  record: T | null | undefined;
  /** Creates the draft when there is no record yet; returns the stored record. */
  ensureRecord: () => Promise<T>;
  afterConfirm: (record: T) => void;
  /** The stored address changed elsewhere: reload the record. */
  onStale: () => void;
  /**
   * Saves the current form into a DRAFT record before a search or
   * confirmation, so the backend checks the address against the type /
   * project the user now has on screen. Returns the stored record.
   */
  syncDraft?: (stored: T) => Promise<T>;
  disabled?: boolean;
}) {
  const [values, setValues] = useState<AddressFormValues>({ ...emptyAddress });
  const [savedValues, setSavedValues] = useState<AddressFormValues>({ ...emptyAddress });
  const [saved, setSaved] = useState<T | null>(null);
  const [lastCheck, setLastCheck] = useState<ManualPinCheck | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const context: AddressContext = useMemo(
    () => (target === 'project' ? { target } : { target, propertyType, projectBlockCount: project?.blockCount ?? null }),
    [target, propertyType, project?.blockCount],
  );
  const dirty = addressSignature(values, context) !== addressSignature(savedValues, context);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Load the stored record; keep the user's unsaved address edits.
  useEffect(() => {
    if (!record) return;
    setSaved(record);
    if (dirtyRef.current) return;
    const next = addressFromRecord(record as never);
    setValues(next);
    setSavedValues(next);
  }, [record]);

  const change = useCallback((patch: Partial<AddressFormValues>) => setValues((current) => ({ ...current, ...patch })), []);

  /** Call after any successful save that carried the address. */
  const markSaved = useCallback((stored?: T | null) => {
    if (stored) setSaved(stored);
    setSavedValues(values);
  }, [values]);

  const reset = useCallback(() => {
    setValues({ ...emptyAddress });
    setSavedValues({ ...emptyAddress });
    setSaved(null);
    setShowProblems(false);
  }, []);

  const prepare = async (): Promise<PreparedRecord | null> => {
    if (saved && saved.status === 'DRAFT' && syncDraft) {
      const synced = await syncDraft(saved);
      setSaved(synced);
      setSavedValues(values);
      return { id: synced.id, addressFingerprint: synced.addressFingerprint ?? null };
    }
    if (saved) return { id: saved.id, addressFingerprint: saved.addressFingerprint ?? null };
    // No record yet: ensureRecord saves the draft with this address.
    const stored = await ensureRecord();
    setSaved(stored);
    setSavedValues(values);
    return { id: stored.id, addressFingerprint: stored.addressFingerprint ?? null };
  };

  const projectStart: MapView | null =
    project?.latitude && project.longitude && project.locationStatus === 'CONFIRMED'
      ? { latitude: Number(project.latitude), longitude: Number(project.longitude), zoom: 17 }
      : null;

  const useProjectAddress = () => {
    if (!project?.cityId || !project.districtId || !project.neighborhoodId) return;
    const land = propertyType === 'LAND';
    change({
      cityId: project.cityId,
      districtId: project.districtId,
      neighborhoodId: project.neighborhoodId,
      postalCode: project.postalCode ?? '',
      ...(land
        ? { addressKind: 'PARCEL', street: project.street ?? '', cadastralBlock: project.cadastralBlock ?? '', parcelNumber: project.parcelNumber ?? '' }
        : {
            addressKind: project.addressKind ?? 'BUILDING',
            street: project.street ?? '',
            buildingNo: project.buildingNo ?? '',
            cadastralBlock: project.cadastralBlock ?? '',
            parcelNumber: project.parcelNumber ?? '',
            inSite: true,
            siteName: project.siteName ?? project.name ?? '',
            siteHasMultipleBlocks: (project.blockCount ?? 0) > 1,
          }),
    });
  };

  const view = locationView(saved as never, dirty || !saved);
  const problems = addressProblems(values, context);

  const section = (subjectId: string): ReactNode => (
    <div className="mt-5 grid min-w-0 gap-6">
      {project && (
        <div className="rounded-xl border border-border bg-secondary/40 p-3 text-sm" data-testid="project-address-prefill">
          <p>Bu ilan <strong>{project.name || 'Adsız proje'}</strong> projesine bağlı.{project.cityId ? ' Proje adresini başlangıç olarak kullanabilirsiniz; ilanın konumunu ayrıca onaylamanız gerekir.' : ' Projenin adresi henüz girilmemiş.'}</p>
          {project.cityId && project.districtId && project.neighborhoodId && (
            <button type="button" className="mt-2 inline-flex min-h-11 items-center rounded-xl border border-primary px-4 font-semibold text-primary" disabled={disabled} onClick={useProjectAddress} data-testid="button-use-project-address">Proje adresini kullan</button>
          )}
        </div>
      )}
      <AddressFields context={context} values={values} onChange={change} problems={showProblems ? problems : {}} disabled={disabled} idPrefix={subjectId} />
      <div className="grid min-w-0 gap-2 border-t border-border pt-5">
        <h4 className="font-display text-lg font-bold">Haritadan konum doğrulama</h4>
        <LocationConfirmPanel<T>
          owner={owner}
          context={context}
          values={values}
          saved={saved}
          prepare={prepare}
          disabled={disabled}
          fallbackStart={projectStart}
          subject={target === 'project' ? 'proje' : 'ilan'}
          onStale={onStale}
          onConfirmed={(stored, check) => {
            setSaved(stored);
            setSavedValues(values);
            setLastCheck(check);
            afterConfirm(stored);
          }}
        />
      </div>
    </div>
  );

  /** Address part of a create / PATCH body. */
  const body = (onlyIfChanged: boolean) => (onlyIfChanged && !dirty ? {} : addressSaveBody(values, context));

  const missing = [
    ...Object.values(problems),
    ...(view === 'CONFIRMED' && !dirty ? [] : ['Konumu haritada işaretleyip onaylayın.']),
  ];

  return {
    values,
    context,
    dirty,
    saved,
    lastCheck,
    problems,
    missing,
    statusText: locationViewText[view],
    standardAddress: !dirty ? saved?.address ?? null : null,
    section,
    body,
    markSaved,
    reset,
    revealProblems: () => setShowProblems(true),
  };
}
