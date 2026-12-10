import { useId } from 'react';
import { inputClass } from '@/components/market-ui';
import { useApiCities, useApiDistricts, useApiNeighborhoods } from '@/hooks/use-api';
import type { AddressKind, Neighborhood } from '@/types/api';
import { AddressAutocomplete } from './address-autocomplete';
import {
  allowedKinds,
  effectiveKind,
  visibleFields,
  type AddressContext,
  type AddressFormValues,
} from './address-model';

type Problems = Partial<Record<keyof AddressFormValues | 'location', string>>;

const kindLabel: Record<AddressKind, { title: string; hint: string }> = {
  BUILDING: { title: 'Numaralı bina', hint: 'Binanın dış kapı numarası var.' },
  UNNUMBERED: { title: 'Numarasız', hint: 'Dış kapı numarası yok (yeni yapı, kırsal ev, inşaatı başlamamış proje).' },
  PARCEL: { title: 'Arsa (ada/parsel)', hint: 'Arsa ada ve parsel ile tanımlanır.' },
};

export function postalSuggestion(hood: Neighborhood | undefined) {
  return hood?.postalCode ?? '';
}

/**
 * Structured address inputs shared by the listing and project editors.
 * Visibility follows the backend rules (address-model.ts); the backend
 * validates again and generates the standard address.
 */
export function AddressFields({
  context,
  values,
  onChange,
  problems,
  disabled,
  idPrefix,
}: {
  context: AddressContext;
  values: AddressFormValues;
  onChange: (patch: Partial<AddressFormValues>) => void;
  problems: Problems;
  disabled?: boolean;
  idPrefix: string;
}) {
  const uid = useId();
  const id = (name: string) => `${idPrefix}-${name}`;
  const cities = useApiCities();
  const districts = useApiDistricts(values.cityId);
  const neighborhoods = useApiNeighborhoods(values.districtId);
  const kinds = allowedKinds(context.target, context.propertyType);
  const kind = effectiveKind(context.target, context.propertyType, values.addressKind);
  const inSite = context.target === 'property' && kind !== 'PARCEL' && values.inSite;
  const shown = visibleFields(context.target, kind, inSite);
  const hood = neighborhoods.data?.find((item) => item.id === values.neighborhoodId);
  const villages = (neighborhoods.data ?? []).some((item) => item.settlementType === 'VILLAGE');
  const multiBlockFromProject = (context.projectBlockCount ?? 0) > 1;
  const blockRequired = inSite && (values.siteHasMultipleBlocks || multiBlockFromProject);
  const error = (name: keyof Problems) =>
    problems[name] ? <span id={id(`${name}-error`)} className="text-xs font-normal text-destructive">{problems[name]}</span> : null;
  const describedBy = (name: keyof Problems, hint?: boolean) =>
    [problems[name] ? id(`${name}-error`) : '', hint ? id(`${name}-hint`) : ''].filter(Boolean).join(' ') || undefined;

  const textField = (name: 'street' | 'buildingNo' | 'buildingName' | 'siteName' | 'blockName' | 'postalCode' | 'cadastralBlock' | 'parcelNumber', label: string, opts: { required?: boolean; placeholder?: string; max: number; hint?: string; inputMode?: 'numeric' | 'text' }) => (
    <div className="grid min-w-0 gap-1.5 text-sm font-semibold">
      <label htmlFor={id(name)}>{label}{opts.required ? ' *' : ''}</label>
      <input
        id={id(name)}
        className={`${inputClass} min-w-0`}
        value={values[name]}
        disabled={disabled}
        maxLength={opts.max}
        inputMode={opts.inputMode}
        placeholder={opts.placeholder}
        aria-invalid={Boolean(problems[name])}
        aria-describedby={describedBy(name, Boolean(opts.hint))}
        data-testid={`input-address-${name}`}
        onChange={(event) => onChange({ [name]: event.target.value } as Partial<AddressFormValues>)}
      />
      {opts.hint && <span id={id(`${name}-hint`)} className="text-xs font-normal text-muted-foreground">{opts.hint}</span>}
      {error(name)}
    </div>
  );

  const select = (name: 'cityId' | 'districtId' | 'neighborhoodId', label: string, options: Array<[string, string]>, opts: { disabled?: boolean; empty: string; onSelect: (value: string) => void }) => (
    <div className="grid min-w-0 gap-1.5 text-sm font-semibold">
      <label htmlFor={id(name)}>{label} *</label>
      <select
        id={id(name)}
        className={`${inputClass} min-w-0`}
        value={values[name]}
        disabled={disabled || opts.disabled}
        aria-invalid={Boolean(problems.location) && !values[name]}
        aria-describedby={problems.location && !values[name] ? id('location-error') : undefined}
        data-testid={`select-address-${name}`}
        onChange={(event) => opts.onSelect(event.target.value)}
      >
        <option value="">{opts.empty}</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </div>
  );

  const hoodLabel = (item: Neighborhood) => (item.settlementType === 'VILLAGE' ? `${item.name} (köy)` : item.name);
  const postal = hood?.postalCode
    ? hood.postalCodeStatus === 'OFFICIAL'
      ? `Katalogdaki posta kodu: ${hood.postalCode}. Gerekirse değiştirebilirsiniz.`
      : `Tahmini posta kodu: ${hood.postalCode}. Kesin değilse düzeltin veya boş bırakın.`
    : 'İsteğe bağlı. Bu mahalle için katalogda posta kodu yok.';

  return (
    <div className="grid min-w-0 gap-5" data-testid="address-fields">
      <fieldset className="grid min-w-0 gap-4 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-bold">Temel konum bilgileri</legend>
        {select('cityId', 'Şehir', (cities.data ?? []).map((c) => [c.id, c.name]), {
          empty: cities.isLoading ? 'Şehirler yükleniyor…' : cities.error ? 'Şehirler yüklenemedi' : 'Seçin',
          onSelect: (value) => onChange({ cityId: value, districtId: '', neighborhoodId: '', postalCode: '' }),
        })}
        {select('districtId', 'İlçe', (districts.data ?? []).map((c) => [c.id, c.name]), {
          disabled: !values.cityId,
          empty: !values.cityId ? 'Önce şehir seçin' : districts.isLoading ? 'İlçeler yükleniyor…' : districts.data?.length ? 'Seçin' : 'İlçe bulunamadı',
          onSelect: (value) => onChange({ districtId: value, neighborhoodId: '', postalCode: '' }),
        })}
        {select('neighborhoodId', villages ? 'Mahalle / köy' : 'Mahalle', (neighborhoods.data ?? []).map((c) => [c.id, hoodLabel(c)]), {
          disabled: !values.districtId,
          empty: !values.districtId ? 'Önce ilçe seçin' : neighborhoods.isLoading ? 'Mahalleler yükleniyor…' : neighborhoods.data?.length ? 'Seçin' : 'Mahalle bulunamadı',
          onSelect: (value) => onChange({ neighborhoodId: value, postalCode: postalSuggestion(neighborhoods.data?.find((item) => item.id === value)) }),
        })}
        {problems.location && <span id={id('location-error')} className="text-xs text-destructive sm:col-span-3">{problems.location}</span>}
      </fieldset>

      <fieldset className="grid min-w-0 gap-4" aria-describedby={`${uid}-kind-hint`}>
        <legend className="mb-2 text-sm font-bold">Ayrıntılı adres bilgileri</legend>
        {kinds.length > 1 ? (
          <div role="radiogroup" aria-label="Adres türü" className="grid gap-2 sm:grid-cols-2">
            {kinds.map((option) => (
              <label key={option} className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${kind === option ? 'border-primary bg-secondary/60' : 'border-border'}`}>
                <input type="radio" name={id('kind')} className="mt-1 h-4 w-4 accent-primary" checked={kind === option} disabled={disabled} data-testid={`radio-address-kind-${option}`} onChange={() => onChange({ addressKind: option })} />
                <span className="min-w-0"><span className="block font-semibold">{kindLabel[option].title}</span><span className="block text-xs text-muted-foreground">{kindLabel[option].hint}</span></span>
              </label>
            ))}
          </div>
        ) : (
          <p className="rounded-xl bg-muted p-3 text-sm" data-testid="text-address-kind-fixed"><strong>{kindLabel[kind].title}.</strong> {kindLabel[kind].hint} Bina numarası ve apartman bilgileri istenmez.</p>
        )}
        <p id={`${uid}-kind-hint`} className="sr-only">Adres türü hangi alanların gerektiğini belirler.</p>

        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          {shown.has('street') && (
            <div className="sm:col-span-2">
              <AddressAutocomplete
                id={id('street')}
                label={kind === 'BUILDING' ? 'Cadde / sokak / bulvar' : 'Cadde / sokak / bulvar (varsa)'}
                required={kind === 'BUILDING'}
                value={values.street}
                disabled={disabled || !values.neighborhoodId}
                placeholder={values.neighborhoodId ? 'Örn. Atatürk Caddesi' : 'Önce mahalle seçin'}
                invalid={Boolean(problems.street)}
                describedBy={describedBy('street')}
                scope={{ cityId: values.cityId, districtId: values.districtId, neighborhoodId: values.neighborhoodId }}
                onChange={(street) => onChange({ street })}
                onPick={(place) => onChange({
                  street: place.street ?? values.street,
                  ...(kind === 'BUILDING' && place.housenumber && !values.buildingNo.trim() ? { buildingNo: place.housenumber } : {}),
                })}
              />
              {error('street')}
            </div>
          )}
          {shown.has('buildingNo') && textField('buildingNo', 'Dış kapı numarası', { required: true, max: 20, placeholder: 'Örn. 24, 10A, 24/B', hint: 'Daire/iç kapı numarası istenmez.' })}
          {shown.has('buildingName') && textField('buildingName', 'Apartman / bina adı', { max: 80, placeholder: 'İsteğe bağlı' })}
          {shown.has('cadastralBlock') && textField('cadastralBlock', kind === 'PARCEL' ? 'Ada' : 'Ada (varsa)', { required: kind === 'PARCEL', max: 20, inputMode: 'numeric', hint: kind === 'PARCEL' ? 'Tapu belgenizdeki ada numarası. Belgede ada yoksa sistem 0 değerini kabul eder.' : undefined })}
          {shown.has('parcelNumber') && textField('parcelNumber', kind === 'PARCEL' ? 'Parsel' : 'Parsel (varsa)', { required: kind === 'PARCEL', max: 20, inputMode: 'numeric' })}
        </div>

        {shown.has('inSite') && (
          <div className="grid min-w-0 gap-3 rounded-xl border border-border p-3">
            <label className="flex items-center gap-3 text-sm font-semibold">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={values.inSite} disabled={disabled} data-testid="checkbox-address-inSite"
                onChange={(event) => onChange(event.target.checked ? { inSite: true } : { inSite: false, siteName: '', siteHasMultipleBlocks: false, blockName: '' })} />
              Site içinde
            </label>
            {inSite && (
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                {textField('siteName', 'Site adı', { required: true, max: 80 })}
                {textField('blockName', 'Blok', { required: blockRequired, max: 30, placeholder: blockRequired ? 'Örn. A Blok' : 'İsteğe bağlı', hint: multiBlockFromProject ? 'Bağlı projede birden fazla blok olduğu için blok zorunludur.' : undefined })}
                <label className="flex items-center gap-3 text-sm font-medium sm:col-span-2">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={values.siteHasMultipleBlocks} disabled={disabled} data-testid="checkbox-address-siteHasMultipleBlocks" onChange={(event) => onChange({ siteHasMultipleBlocks: event.target.checked })} />
                  Sitede birden fazla blok var
                </label>
              </div>
            )}
          </div>
        )}

        {context.target === 'project' && (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            {textField('siteName', 'Site adı (proje adından farklıysa)', { max: 80, placeholder: 'İsteğe bağlı' })}
            {textField('blockName', 'Blok (konum tek bloğa aitse)', { max: 30, placeholder: 'İsteğe bağlı' })}
          </div>
        )}

        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          {textField('postalCode', 'Posta kodu', { max: 5, inputMode: 'numeric', placeholder: '5 hane', hint: postal })}
          <div className="grid min-w-0 gap-1.5 text-sm font-semibold sm:col-span-2">
            <label htmlFor={id('addressNote')}>{kind === 'UNNUMBERED' ? 'Adres tarifi' : 'Ek adres tarifi'}{kind === 'UNNUMBERED' && !(values.cadastralBlock.trim() && values.parcelNumber.trim()) ? ' *' : ''}</label>
            <textarea
              id={id('addressNote')}
              className={`${inputClass} min-h-20 resize-y py-3`}
              value={values.addressNote}
              disabled={disabled}
              maxLength={300}
              aria-invalid={Boolean(problems.addressNote)}
              aria-describedby={[id('addressNote-hint'), problems.addressNote ? id('addressNote-error') : ''].filter(Boolean).join(' ')}
              data-testid="input-address-addressNote"
              onChange={(event) => onChange({ addressNote: event.target.value })}
            />
            <span id={id('addressNote-hint')} className="text-xs font-normal text-muted-foreground">İlanda gösterilmez. Daire numarası, kapı/site giriş şifresi gibi kişisel bilgileri yazmayın.{kind === 'UNNUMBERED' ? ' Ada/parsel yoksa yeri tarif eden en az 10 karakter yazın; tarif değişirse konum yeniden onaylanır.' : ''}</span>
            {error('addressNote')}
          </div>
        </div>
      </fieldset>
    </div>
  );
}
