import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useRoute } from 'wouter';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState, ErrorState, inputClass } from '@/components/market-ui';
import { showError, useOwnedImage } from '@/components/agent/agent-property-ui';
import {
  amenityLabel,
  constructionStatusLabel,
  projectTypeLabel,
} from '@/components/admin/professional-labels';
import {
  areaRange,
  dayLabel,
  priceRange,
  projectErrorText,
  projectProblemInfo,
  projectPublication,
} from '@/components/developer/project-ui';
import { useAuth } from '@/hooks/auth-context';
import { useApiCities, useApiDistricts, useApiNeighborhoods } from '@/hooks/use-api';
import {
  devKeys,
  useDeveloperProfile,
  useInvalidateDeveloper,
  useOwnedProject,
} from '@/hooks/use-developer';
import { useToast } from '@/hooks/use-toast';
import { ApiRequestError } from '@/lib/api-client';
import { developerPanelApi } from '@/services/api';
import type {
  ConstructionStatus,
  OwnedProject,
  ProjectAmenity,
  ProjectType,
  ProjectUnitType,
  SaveProjectRequest,
  SaveUnitTypeRequest,
} from '@/types/api';

const DEV = '/proje-paneli';
const steps = ['Genel Bilgiler', 'Konum', 'İnşaat Bilgileri', 'Konut Tipleri', 'Proje Olanakları', 'Galeri ve Kat Planları', 'Önizleme ve Yayın'] as const;
const projectTypes: ProjectType[] = ['RESIDENTIAL_PROJECT', 'RESIDENCE', 'VILLA_PROJECT', 'MIXED_USE'];
const constructionKeys: ConstructionStatus[] = ['PLANNED', 'UNDER_CONSTRUCTION', 'COMPLETED'];
const amenityKeys = Object.keys(amenityLabel) as ProjectAmenity[];
const IMAGE_LIMIT = 20;
const PLAN_LIMIT = 10;
const IMAGE_BYTES = 10 * 1024 * 1024;

export type ProjectLeaveGuard = {
  dirty: boolean;
  /** Resolves true only when the save succeeded, so the leave dialog can continue. */
  action: { label: string; note: string; run: () => Promise<boolean | void> } | null;
};

type FormValues = {
  name: string;
  projectType: string;
  shortDescription: string;
  description: string;
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  address: string;
  latitude: string;
  longitude: string;
  constructionStatus: string;
  startDate: string;
  deliveryDate: string;
  blockCount: string;
  amenities: ProjectAmenity[];
};

const blank: FormValues = { name: '', projectType: '', shortDescription: '', description: '', cityId: '', districtId: '', neighborhoodId: '', address: '', latitude: '', longitude: '', constructionStatus: '', startDate: '', deliveryDate: '', blockCount: '', amenities: [] };

function valuesOf(p: OwnedProject): FormValues {
  return {
    name: p.name ?? '', projectType: p.projectType ?? '', shortDescription: p.shortDescription ?? '', description: p.description ?? '',
    cityId: p.cityId ?? '', districtId: p.districtId ?? '', neighborhoodId: p.neighborhoodId ?? '', address: p.address ?? '',
    latitude: p.latitude ?? '', longitude: p.longitude ?? '', constructionStatus: p.constructionStatus ?? '',
    startDate: dayLabel(p.startDate), deliveryDate: dayLabel(p.deliveryDate), blockCount: p.blockCount === null ? '' : String(p.blockCount),
    amenities: [...p.amenities],
  };
}

/** dd.mm.yyyy → YYYY-MM-DD, or null when blank/invalid. */
function isoDay(value: string) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  if (date.getUTCDate() !== Number(m[1]) || date.getUTCMonth() !== Number(m[2]) - 1) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function maskDay(raw: string) {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('.');
}

function payloadOf(v: FormValues): SaveProjectRequest {
  const text = (value: string) => value.trim();
  const body: SaveProjectRequest = {
    shortDescription: text(v.shortDescription) || null,
    latitude: text(v.latitude) || null,
    longitude: text(v.longitude) || null,
    startDate: isoDay(v.startDate),
    deliveryDate: isoDay(v.deliveryDate),
    blockCount: v.blockCount.trim() ? Number(v.blockCount) : null,
    amenities: v.amenities,
  };
  if (text(v.name).length >= 3) body.name = text(v.name);
  if (v.projectType) body.projectType = v.projectType as ProjectType;
  if (text(v.description).length >= 20) body.description = text(v.description);
  if (v.cityId && v.districtId && v.neighborhoodId) { body.cityId = v.cityId; body.districtId = v.districtId; body.neighborhoodId = v.neighborhoodId; }
  if (text(v.address).length >= 5) body.address = text(v.address);
  if (v.constructionStatus) body.constructionStatus = v.constructionStatus as ConstructionStatus;
  return body;
}

function imageProblem(file: File) {
  const ok = file.type ? ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) : /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!ok) return 'Yalnızca JPEG, PNG veya WebP görsel yüklenebilir.';
  if (file.size > IMAGE_BYTES) return 'Görsel 10 MB sınırını aşamaz.';
  return '';
}

function OwnedThumb({ url, alt, className = 'aspect-[4/3] w-full object-cover' }: { url: string | null; alt: string; className?: string }) {
  const image = useOwnedImage(url);
  if (image.src && !image.failed) return <img src={image.src} alt={alt} onError={image.fail} className={className} />;
  return <div className={`${className} grid place-items-center bg-muted text-xs text-muted-foreground`} role="img" aria-label={alt}>{image.loading ? 'Yükleniyor…' : 'Görsel yüklenemedi'}</div>;
}

type Upload = { key: string; file: File; status: 'uploading' | 'failed'; error?: string };

export function ProjectEditor({ edit = false, onGuardChange }: { edit?: boolean; onGuardChange: (guard: ProjectLeaveGuard) => void }) {
  const [, params] = useRoute(`${DEV}/projeler/:id/duzenle`);
  const [, go] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const invalidate = useInvalidateDeveloper();
  const profile = useDeveloperProfile();
  const suspended = profile.data?.isActive === false;
  const [createdId, setCreatedId] = useState<string | null>(null);
  const id = (edit ? params?.id : createdId) ?? '';
  const record = useOwnedProject(id, Boolean(id));
  const project = record.data;
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const clientRequestId = useRef(crypto.randomUUID());
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const hydratedAt = useRef(0);
  const sessionUser = useRef(user?.id);
  const form = useForm<FormValues>({ defaultValues: blank, mode: 'onChange' });
  const cityId = form.watch('cityId');
  const districtId = form.watch('districtId');
  const cities = useApiCities();
  const districts = useApiDistricts(cityId);
  const neighborhoods = useApiNeighborhoods(districtId);

  useEffect(() => {
    if (!project || record.dataUpdatedAt <= hydratedAt.current) return;
    hydratedAt.current = record.dataUpdatedAt;
    if (!form.formState.isDirty) form.reset(valuesOf(project));
  }, [project, record.dataUpdatedAt, form]);

  useEffect(() => {
    if (sessionUser.current && user?.id && sessionUser.current !== user.id) {
      setCreatedId(null); setStep(0); form.reset(blank); clientRequestId.current = crypto.randomUUID();
    }
    sessionUser.current = user?.id;
  }, [user?.id, form]);

  const store = (saved: OwnedProject) => {
    qc.setQueryData(devKeys.project(user?.id ?? '', saved.id), saved);
    invalidate();
  };

  const validateLocal = (v: FormValues) => {
    if (v.startDate.trim() && !isoDay(v.startDate)) return 'Başlangıç tarihi gg.aa.yyyy biçiminde olmalı.';
    if (v.deliveryDate.trim() && !isoDay(v.deliveryDate)) return 'Teslim tarihi gg.aa.yyyy biçiminde olmalı.';
    const s = isoDay(v.startDate); const d = isoDay(v.deliveryDate);
    if (s && d && d < s) return 'Teslim tarihi başlangıç tarihinden önce olamaz.';
    if ((v.latitude.trim() === '') !== (v.longitude.trim() === '')) return 'Koordinat için enlem ve boylam birlikte girilmelidir.';
    if (v.name.trim() && v.name.trim().length < 3) return 'Proje adı en az 3 karakter olmalıdır.';
    if (v.description.trim() && v.description.trim().length < 20) return 'Detaylı açıklama en az 20 karakter olmalıdır.';
    if (v.address.trim() && v.address.trim().length < 5) return 'Açık adres en az 5 karakter olmalıdır.';
    if ((v.cityId || v.districtId || v.neighborhoodId) && !(v.cityId && v.districtId && v.neighborhoodId)) return 'Şehir, ilçe ve mahalle birlikte seçilmelidir.';
    return '';
  };

  /** Creates the draft once (clientRequestId makes retries idempotent) or saves changes. */
  const save = async (quiet = false): Promise<string | null> => {
    if (savingRef.current || suspended) return null;
    const values = form.getValues();
    const valid = await form.trigger();
    const problem = validateLocal(values);
    if (!valid || problem) { setErrorMsg(problem || 'Formdaki hataları düzeltin.'); return null; }
    savingRef.current = true; setSaving(true); setErrorMsg(''); setMessage('');
    try {
      let saved: OwnedProject;
      if (!id) {
        saved = await developerPanelApi.createProject({ ...payloadOf(values), clientRequestId: clientRequestId.current });
        setCreatedId(saved.id);
      } else if (form.formState.isDirty) {
        saved = await developerPanelApi.updateProject(id, payloadOf(values));
      } else {
        return id;
      }
      store(saved);
      form.reset(valuesOf(saved));
      hydratedAt.current = Date.now();
      if (!quiet) { setMessage('Proje kaydedildi.'); toast({ title: 'Proje kaydedildi.' }); }
      return saved.id;
    } catch (error) {
      setErrorMsg(projectErrorText(error, showError));
      return null;
    } finally {
      savingRef.current = false; setSaving(false);
    }
  };

  const publish = async () => {
    const savedId = await save(true);
    if (!savedId || savingRef.current) return;
    savingRef.current = true; setSaving(true);
    try {
      const saved = await developerPanelApi.publishProject(savedId);
      store(saved);
      toast({ title: 'Proje yayınlandı.' });
      go(`${DEV}/projeler`);
    } catch (error) {
      setErrorMsg(projectErrorText(error, showError));
      void record.refetch();
    } finally {
      savingRef.current = false; setSaving(false);
    }
  };

  const dirty = form.formState.isDirty;
  const status = project?.status ?? 'DRAFT';
  const saveLabel = status === 'DRAFT' ? 'Taslak Kaydet' : 'Değişiklikleri Kaydet';
  const guardRun = useRef(save);
  guardRun.current = save;
  useEffect(() => {
    onGuardChange({ dirty: dirty && !suspended, action: dirty && !suspended ? { label: saveLabel, note: 'Kaydedilmemiş proje bilgileri kaybolur. Konut tipi, görsel ve kat planı işlemleri ayrıca kaydedilir.', run: async () => Boolean(await guardRun.current(true)) } : null });
  }, [dirty, suspended, saveLabel, onGuardChange]);
  useEffect(() => () => onGuardChange({ dirty: false, action: null }), [onGuardChange]);

  const goStep = async (next: number) => {
    if (next >= 3 && !id) {
      const savedId = await save(true);
      if (!savedId) return;
      setMessage('Proje taslak olarak kaydedildi. Konut tipleri ve görseller bu taslağa eklenir.');
    }
    setErrorMsg('');
    setStep(next);
  };

  if (edit && !params?.id) return <EmptyState title="Proje bulunamadı" text="Adres hatalı olabilir." href={`${DEV}/projeler`} action="Projelerime dön" />;
  if (id && record.isLoading) return <div className="surface p-8"><div className="skeleton h-80" /></div>;
  if (id && record.error) {
    const notFound = record.error instanceof ApiRequestError && (record.error.status === 404 || record.error.status === 400 || record.error.status === 403);
    return notFound
      ? <EmptyState title="Proje bulunamadı veya bu projeye erişim yetkiniz yok." text="Proje silinmiş ya da başka bir hesaba ait olabilir." href={`${DEV}/projeler`} action="Projelerime dön" />
      : <ErrorState retry={() => { void record.refetch(); }} message={showError(record.error)} />;
  }

  const pub = project ? projectPublication(project) : null;
  const field = (name: 'name' | 'shortDescription' | 'address' | 'latitude' | 'longitude' | 'blockCount', label: string, opts: { required?: boolean; placeholder?: string; inputMode?: 'numeric' | 'decimal'; max?: number; hint?: string } = {}) => (
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
      {label}{opts.required ? ' *' : ''}
      <input className={`${inputClass} min-w-0`} disabled={suspended} placeholder={opts.placeholder} inputMode={opts.inputMode} maxLength={opts.max} aria-invalid={Boolean(form.formState.errors[name])} data-testid={`input-project-${name}`} {...form.register(name, {
        ...(name === 'latitude' ? { validate: (v: string) => !v.trim() || (/^-?\d{1,2}(\.\d{1,6})?$/.test(v.trim()) && Math.abs(Number(v)) <= 90) || 'Enlem -90 ile 90 arasında, en fazla 6 ondalık olmalı.' } : {}),
        ...(name === 'longitude' ? { validate: (v: string) => !v.trim() || (/^-?\d{1,3}(\.\d{1,6})?$/.test(v.trim()) && Math.abs(Number(v)) <= 180) || 'Boylam -180 ile 180 arasında, en fazla 6 ondalık olmalı.' } : {}),
        ...(name === 'blockCount' ? { validate: (v: string) => !v.trim() || (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 500) || 'Blok sayısı 1–500 arasında olmalı.' } : {}),
        ...(name === 'shortDescription' ? { maxLength: { value: 180, message: 'Kısa açıklama en fazla 180 karakter olabilir.' } } : {}),
        ...(name === 'name' ? { maxLength: { value: 160, message: 'Proje adı en fazla 160 karakter olabilir.' } } : {}),
        ...(name === 'address' ? { maxLength: { value: 300, message: 'Açık adres en fazla 300 karakter olabilir.' } } : {}),
      })} />
      {opts.hint && <span className="text-xs font-normal text-muted-foreground">{opts.hint}</span>}
      <span className="min-h-4 text-xs text-destructive">{form.formState.errors[name]?.message as string}</span>
    </label>
  );
  const select = (name: 'projectType' | 'constructionStatus' | 'cityId' | 'districtId' | 'neighborhoodId', label: string, options: Array<[string, string]>, opts: { disabled?: boolean; empty?: string; onChange?: (v: string) => void } = {}) => (
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
      {label} *
      <select className={`${inputClass} min-w-0`} disabled={suspended || opts.disabled} value={form.watch(name)} data-testid={`select-project-${name}`} onChange={(e) => { form.setValue(name, e.target.value, { shouldDirty: true }); opts.onChange?.(e.target.value); }}>
        <option value="">{opts.empty ?? 'Seçin'}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
  const dateField = (name: 'startDate' | 'deliveryDate', label: string) => (
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
      {label}
      <input className={`${inputClass} min-w-0`} disabled={suspended} inputMode="numeric" placeholder="gg.aa.yyyy" maxLength={10} data-testid={`input-project-${name}`} {...form.register(name, { validate: (v) => !v.trim() || Boolean(isoDay(v)) || 'Tarih gg.aa.yyyy biçiminde ve geçerli olmalı.', onChange: (e) => { const masked = maskDay(e.target.value); if (masked !== e.target.value) form.setValue(name, masked, { shouldDirty: true }); } })} />
      <span className="min-h-4 text-xs text-destructive">{form.formState.errors[name]?.message as string}</span>
    </label>
  );

  const missing = project?.publicationProblems ?? [];
  const busy = saving;

  return (
    <div className="min-w-0" data-testid="project-editor">
      {suspended && <div role="status" data-testid="text-developer-suspended" className="mx-auto mb-4 max-w-4xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Profesyonel profiliniz askıya alınmıştır. Proje işlemleri geçici olarak kullanılamaz.</div>}
      <div className="mx-auto mb-5 w-full min-w-0 max-w-4xl">
        <Link href={`${DEV}/projeler`} className="mb-3 inline-flex items-center gap-2 text-sm text-muted-foreground"><ArrowLeft size={15} /> Projelerime dön</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-extrabold">{edit ? 'Projeyi Düzenle' : 'Yeni Proje'}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Bilgileri adım adım doldurun; taslak olarak kaydedip daha sonra yayınlayabilirsiniz.</p>
            {project?.name && <p className="mt-2 text-sm font-semibold [overflow-wrap:anywhere]" data-testid="text-project-editor-name">{project.name}</p>}
          </div>
          {pub && <span className={`rounded-full px-3 py-1 text-xs font-bold ${pub.tone}`} data-testid="badge-project-status">{pub.label}</span>}
        </div>
        {project?.moderationStatus === 'BLOCKED' && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" data-testid="alert-project-blocked">Bu projenin yayını yönetici tarafından engellendi.{project.moderationReason ? ` Gerekçe: ${project.moderationReason}` : ''} Düzenleme engeli kaldırmaz; engeli yalnızca yönetici kaldırabilir.</p>}
      </div>

      <ol className="mx-auto mb-4 flex w-full min-w-0 max-w-4xl gap-2 overflow-x-auto pb-1" data-testid="project-steps">
        {steps.map((label, index) => (
          <li key={label} className="min-w-[6.5rem] flex-1">
            <button type="button" disabled={busy} aria-current={step === index ? 'step' : undefined} data-testid={`button-project-step-${index}`} className={`w-full rounded-lg border px-2 py-2 text-left text-xs font-semibold ${step === index ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'} disabled:opacity-50`} onClick={() => void goStep(index)}>{index + 1}. {label}</button>
          </li>
        ))}
      </ol>

      <form className="mx-auto grid w-full min-w-0 max-w-4xl gap-5" onSubmit={(e) => e.preventDefault()} aria-busy={busy} data-testid="form-project">
        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 0 ? '' : 'hidden'}`} aria-labelledby="ps-general">
          <h2 id="ps-general" className="font-display text-xl font-bold">Genel Bilgiler</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">{field('name', 'Proje adı', { required: true, placeholder: '3–160 karakter', max: 160 })}</div>
            {select('projectType', 'Proje tipi', projectTypes.map((t) => [t, projectTypeLabel[t]]))}
            <div className="sm:col-span-2">{field('shortDescription', 'Kısa açıklama', { max: 180, hint: `${form.watch('shortDescription').length}/180 · Proje kartlarında gösterilir.` })}</div>
            <label className="grid min-w-0 gap-1.5 text-sm font-semibold sm:col-span-2">Detaylı açıklama *
              <textarea className={`${inputClass} h-36 min-w-0 py-3`} disabled={suspended} maxLength={5000} data-testid="input-project-description" {...form.register('description', { maxLength: { value: 5000, message: 'Açıklama en fazla 5000 karakter olabilir.' } })} />
              <span className="text-xs font-normal text-muted-foreground">{form.watch('description').length}/5000 · en az 20 karakter</span>
            </label>
          </div>
        </section>

        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 1 ? '' : 'hidden'}`} aria-labelledby="ps-location">
          <h2 id="ps-location" className="font-display text-xl font-bold">Konum</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            {select('cityId', 'Şehir', (cities.data ?? []).map((c) => [c.id, c.name]), { empty: cities.isLoading ? 'Şehirler yükleniyor…' : 'Seçin', onChange: () => { form.setValue('districtId', '', { shouldDirty: true }); form.setValue('neighborhoodId', '', { shouldDirty: true }); } })}
            {select('districtId', 'İlçe', (districts.data ?? []).map((c) => [c.id, c.name]), { disabled: !cityId, empty: !cityId ? 'Önce şehir seçin' : 'Seçin', onChange: () => form.setValue('neighborhoodId', '', { shouldDirty: true }) })}
            {select('neighborhoodId', 'Mahalle', (neighborhoods.data ?? []).map((c) => [c.id, c.name]), { disabled: !districtId, empty: !districtId ? 'Önce ilçe seçin' : 'Seçin' })}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">{field('address', 'Açık adres', { required: true, max: 300, placeholder: 'Cadde/sokak, ada/parsel veya bina bilgisi' })}</div>
            {field('latitude', 'Enlem (isteğe bağlı)', { inputMode: 'decimal', placeholder: 'Örn. 41.015137' })}
            {field('longitude', 'Boylam (isteğe bağlı)', { inputMode: 'decimal', placeholder: 'Örn. 28.979530' })}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Koordinat bilmiyorsanız boş bırakın; sistem tahmini koordinat üretmez.</p>
        </section>

        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 2 ? '' : 'hidden'}`} aria-labelledby="ps-construction">
          <h2 id="ps-construction" className="font-display text-xl font-bold">İnşaat Bilgileri</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {select('constructionStatus', 'İnşaat durumu', constructionKeys.map((k) => [k, constructionStatusLabel[k]]))}
            {field('blockCount', 'Blok sayısı', { inputMode: 'numeric', placeholder: '1–500' })}
            {dateField('startDate', 'Başlangıç tarihi')}
            {dateField('deliveryDate', 'Teslim tarihi')}
          </div>
          <p className="mt-2 rounded-xl bg-muted p-3 text-sm" data-testid="text-project-total-units">Toplam konut: <strong>{project?.totalUnits ?? 0}</strong> · konut tiplerinin toplamından hesaplanır.</p>
        </section>

        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 3 ? '' : 'hidden'}`} aria-labelledby="ps-units">
          <h2 id="ps-units" className="font-display text-xl font-bold">Konut Tipleri</h2>
          {project ? <UnitTypes project={project} suspended={suspended} onSaved={store} /> : <p className="mt-3 text-sm text-muted-foreground">Konut tipi eklemek için önce projeyi kaydedin.</p>}
        </section>

        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 4 ? '' : 'hidden'}`} aria-labelledby="ps-amenities">
          <h2 id="ps-amenities" className="font-display text-xl font-bold">Proje Olanakları</h2>
          <p className="mt-1 text-sm text-muted-foreground">Bu bilgiler proje sahibinin beyanıdır; YUVA tarafından doğrulanmaz.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {amenityKeys.map((key) => {
              const checked = form.watch('amenities').includes(key);
              return <label key={key} className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-3 text-sm font-medium"><input type="checkbox" className="h-4 w-4 accent-primary" disabled={suspended} checked={checked} data-testid={`checkbox-amenity-${key}`} onChange={() => { const current = form.getValues('amenities'); form.setValue('amenities', checked ? current.filter((a) => a !== key) : [...current, key], { shouldDirty: true }); }} />{amenityLabel[key]}</label>;
            })}
          </div>
        </section>

        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 5 ? '' : 'hidden'}`} aria-labelledby="ps-gallery">
          <h2 id="ps-gallery" className="font-display text-xl font-bold">Galeri ve Kat Planları</h2>
          {project ? <Gallery project={project} suspended={suspended} onChanged={() => { invalidate(); void record.refetch(); }} /> : <p className="mt-3 text-sm text-muted-foreground">Görsel eklemek için önce projeyi kaydedin.</p>}
          {project && <FloorPlans project={project} suspended={suspended} onChanged={() => { invalidate(); void record.refetch(); }} />}
        </section>

        <section className={`surface min-w-0 p-5 sm:p-6 ${step === 6 ? '' : 'hidden'}`} aria-labelledby="ps-preview">
          <h2 id="ps-preview" className="font-display text-xl font-bold">Önizleme ve Yayın</h2>
          <Preview values={form.watch()} project={project} cityName={cities.data?.find((c) => c.id === cityId)?.name} />
          {dirty && <p className="mt-3 text-sm text-amber-900" data-testid="text-project-unsaved">Kaydedilmemiş değişiklikler var. Yayın kontrolü kaydedilmiş bilgilere göre yapılır.</p>}
          {status === 'DRAFT' && (missing.length > 0 || !project) && (
            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" data-testid="list-project-missing">
              <p className="font-semibold">Yayın için eksik bilgiler</p>
              <ul className="mt-2 grid gap-1">
                {(project ? missing : Object.keys(projectProblemInfo)).map((key) => (
                  <li key={key} className="flex flex-wrap items-center gap-2">• {projectProblemInfo[key]?.label ?? key}<button type="button" className="text-xs font-semibold text-primary underline" data-testid={`button-goto-${key}`} onClick={() => void goStep(projectProblemInfo[key]?.step ?? 0)}>Adıma git</button></li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {message && <p role="status" className="text-sm text-primary" data-testid="text-project-feedback">{message}</p>}
        {errorMsg && <p role="alert" className="text-sm text-destructive" data-testid="text-project-error">{errorMsg}</p>}
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
          {step > 0 && <button type="button" disabled={busy} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-5 font-semibold" onClick={() => void goStep(step - 1)}>Geri</button>}
          {step < steps.length - 1 && <button type="button" disabled={busy} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-5 font-semibold" data-testid="button-project-next" onClick={() => void goStep(step + 1)}>İleri</button>}
          <button type="button" disabled={busy || suspended || (Boolean(id) && !dirty)} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-primary px-5 font-semibold text-primary disabled:opacity-60" data-testid="button-project-save" onClick={() => void save()}>{saving ? 'Kaydediliyor…' : saveLabel}</button>
          {status === 'DRAFT' && step === steps.length - 1 && <button type="button" disabled={busy || suspended || project?.moderationStatus === 'BLOCKED'} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-6 font-bold text-white disabled:opacity-60" data-testid="button-project-publish" onClick={() => void publish()}>{saving ? 'İşleniyor…' : 'Projeyi Yayınla'}</button>}
        </div>
      </form>
    </div>
  );
}

function Preview({ values, project, cityName }: { values: FormValues; project?: OwnedProject; cityName?: string }) {
  const cover = project?.images.find((i) => i.isCover) ?? project?.images[0];
  return (
    <div className="mt-4 grid min-w-0 gap-3 text-sm [overflow-wrap:anywhere]" data-testid="project-preview">
      {cover ? <div className="max-w-sm overflow-hidden rounded-xl"><OwnedThumb url={cover.url} alt="Kapak önizlemesi" /></div> : <p className="text-muted-foreground">Kapak görseli yok.</p>}
      <p className="font-display text-xl font-bold">{values.name || 'Proje adı yok'}</p>
      <p>{values.projectType ? projectTypeLabel[values.projectType as ProjectType] : 'Proje tipi seçilmedi'} · {values.constructionStatus ? constructionStatusLabel[values.constructionStatus as ConstructionStatus] : 'İnşaat durumu seçilmedi'}</p>
      {values.shortDescription && <p className="text-muted-foreground">{values.shortDescription}</p>}
      <p className="text-muted-foreground">{[project?.neighborhood, project?.district, project?.city ?? cityName].filter(Boolean).join(', ') || 'Konum seçilmedi'}{values.address ? ` · ${values.address}` : ''}</p>
      <p>Başlangıç: {values.startDate || '—'} · Teslim: {values.deliveryDate || '—'} · Blok: {values.blockCount || '—'}</p>
      <p>Toplam konut: {project?.totalUnits ?? 0} · Başlangıç fiyatı: {project?.startingPrice ? priceRange(project.startingPrice, null) : 'Fiyat belirtilmedi'}</p>
      {project && project.unitTypes.length > 0 && <ul className="grid gap-1">{project.unitTypes.map((u) => <li key={u.id}>• {u.name} ({u.roomLabel}) · {u.availableUnits}/{u.totalUnits} satışta · {priceRange(u.minPrice, u.maxPrice)}</li>)}</ul>}
      <p>Olanaklar: {values.amenities.length ? values.amenities.map((a) => amenityLabel[a]).join(', ') : 'Belirtilmedi'}</p>
      <p className="whitespace-pre-wrap text-muted-foreground">{values.description || 'Açıklama yok'}</p>
      <p>{project?.images.length ?? 0} görsel</p>
    </div>
  );
}

type UnitDraft = Record<'name' | 'rooms' | 'livingRooms' | 'grossAreaMinM2' | 'grossAreaMaxM2' | 'netAreaMinM2' | 'netAreaMaxM2' | 'totalUnits' | 'availableUnits' | 'minPrice' | 'maxPrice' | 'description', string>;
const emptyUnit: UnitDraft = { name: '', rooms: '', livingRooms: '1', grossAreaMinM2: '', grossAreaMaxM2: '', netAreaMinM2: '', netAreaMaxM2: '', totalUnits: '', availableUnits: '', minPrice: '', maxPrice: '', description: '' };
const unitFrom = (u: ProjectUnitType): UnitDraft => ({ name: u.name, rooms: String(u.rooms), livingRooms: String(u.livingRooms), grossAreaMinM2: u.grossAreaMinM2 ?? '', grossAreaMaxM2: u.grossAreaMaxM2 ?? '', netAreaMinM2: u.netAreaMinM2 ?? '', netAreaMaxM2: u.netAreaMaxM2 ?? '', totalUnits: String(u.totalUnits), availableUnits: String(u.availableUnits), minPrice: u.minPrice ?? '', maxPrice: u.maxPrice ?? '', description: u.description ?? '' });
const decimal = (v: string) => { const t = v.trim().replace(',', '.'); if (!t) return null; const [w, f = ''] = t.split('.'); return `${w}.${f.padEnd(2, '0').slice(0, 2)}`; };

function unitProblem(d: UnitDraft): string {
  const int = (v: string, min: number, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;
  const dec = (v: string) => !v.trim() || /^\d+([.,]\d{1,2})?$/.test(v.trim());
  if (d.name.trim().length < 1 || d.name.trim().length > 120) return 'Konut tipi adı 1–120 karakter olmalı.';
  if (!int(d.rooms, 0, 50)) return 'Oda sayısı 0–50 arasında olmalı.';
  if (!int(d.livingRooms, 0, 20)) return 'Salon sayısı 0–20 arasında olmalı.';
  if (!int(d.totalUnits, 1, 100000)) return 'Toplam konut 1–100000 arasında olmalı.';
  if (!int(d.availableUnits, 0, 100000)) return 'Satıştaki konut 0 veya daha büyük olmalı.';
  if (Number(d.availableUnits) > Number(d.totalUnits)) return 'Satıştaki konut sayısı toplam konut sayısını aşamaz.';
  for (const key of ['grossAreaMinM2', 'grossAreaMaxM2', 'netAreaMinM2', 'netAreaMaxM2', 'minPrice', 'maxPrice'] as const) if (!dec(d[key])) return 'Alan ve fiyatlar sayı olmalı (en fazla 2 ondalık).';
  const n = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);
  const pairs: Array<[number | null, number | null, string]> = [
    [n(d.grossAreaMinM2), n(d.grossAreaMaxM2), 'En küçük brüt alan en büyükten fazla olamaz.'],
    [n(d.netAreaMinM2), n(d.netAreaMaxM2), 'En küçük net alan en büyükten fazla olamaz.'],
    [n(d.minPrice), n(d.maxPrice), 'En düşük fiyat en yüksek fiyattan büyük olamaz.'],
    [n(d.netAreaMinM2), n(d.grossAreaMinM2), 'Net alan brüt alandan büyük olamaz.'],
    [n(d.netAreaMaxM2), n(d.grossAreaMaxM2), 'Net alan brüt alandan büyük olamaz.'],
  ];
  for (const [a, b, msg] of pairs) if (a !== null && b !== null && a > b) return msg;
  if ([n(d.minPrice), n(d.maxPrice)].some((v) => v !== null && v <= 0)) return 'Fiyat 0’dan büyük olmalı; bilinmiyorsa boş bırakın.';
  return '';
}

function UnitTypes({ project, suspended, onSaved }: { project: OwnedProject; suspended: boolean; onSaved: (p: OwnedProject) => void }) {
  const [editing, setEditing] = useState<{ id: string | null; draft: UnitDraft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<ProjectUnitType | null>(null);
  const run = async (task: () => Promise<OwnedProject>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { onSaved(await task()); setEditing(null); setConfirm(null); } catch (e) { setError(projectErrorText(e, showError)); setConfirm(null); } finally { setBusy(false); }
  };
  const submit = () => {
    if (!editing) return;
    const problem = unitProblem(editing.draft);
    if (problem) { setError(problem); return; }
    const d = editing.draft;
    const body: SaveUnitTypeRequest = { name: d.name.trim(), rooms: Number(d.rooms), livingRooms: Number(d.livingRooms), grossAreaMinM2: decimal(d.grossAreaMinM2), grossAreaMaxM2: decimal(d.grossAreaMaxM2), netAreaMinM2: decimal(d.netAreaMinM2), netAreaMaxM2: decimal(d.netAreaMaxM2), totalUnits: Number(d.totalUnits), availableUnits: Number(d.availableUnits), minPrice: decimal(d.minPrice), maxPrice: decimal(d.maxPrice), description: d.description.trim() || null };
    const unitId = editing.id;
    void run(() => (unitId ? developerPanelApi.updateUnitType(project.id, unitId, body) : developerPanelApi.addUnitType(project.id, body)));
  };
  const input = (key: keyof UnitDraft, label: string, mode: 'numeric' | 'decimal' | 'text' = 'decimal', placeholder?: string) => editing && (
    <label className="grid min-w-0 gap-1 text-xs font-semibold">{label}<input className={`${inputClass} min-w-0`} inputMode={mode === 'text' ? undefined : mode} placeholder={placeholder} value={editing.draft[key]} data-testid={`input-unit-${key}`} onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, [key]: e.target.value } })} /></label>
  );
  return (
    <div className="mt-4 grid min-w-0 gap-3" data-testid="section-unit-types">
      <p className="text-sm text-muted-foreground">Toplam konut: <strong data-testid="text-unit-total">{project.totalUnits}</strong> · {project.unitTypes.length} konut tipi</p>
      {project.unitTypes.map((u) => (
        <article key={u.id} className="min-w-0 rounded-xl border border-border p-4" data-testid={`card-unit-${u.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{u.name} · {u.roomLabel}</p>
              <p className="mt-1 text-xs text-muted-foreground">Brüt {areaRange(u.grossAreaMinM2, u.grossAreaMaxM2)} · Net {areaRange(u.netAreaMinM2, u.netAreaMaxM2)}</p>
              <p className="text-xs text-muted-foreground">{u.availableUnits}/{u.totalUnits} konut satışta · <span data-testid={`text-unit-price-${u.id}`}>{priceRange(u.minPrice, u.maxPrice)}</span> · {u.floorPlans.length} kat planı</p>
            </div>
            {!suspended && <div className="flex gap-2"><button type="button" disabled={busy} className="h-9 rounded-lg border border-border px-3 text-xs font-semibold" data-testid={`button-edit-unit-${u.id}`} onClick={() => { setError(''); setEditing({ id: u.id, draft: unitFrom(u) }); }}>Düzenle</button><button type="button" disabled={busy} className="h-9 rounded-lg border border-border px-3 text-xs font-semibold text-destructive" data-testid={`button-delete-unit-${u.id}`} onClick={() => setConfirm(u)}>Sil</button></div>}
          </div>
        </article>
      ))}
      {!project.unitTypes.length && <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">Henüz konut tipi yok. Yayın için en az bir konut tipi gerekir.</p>}
      {editing ? (
        <div className="grid min-w-0 gap-3 rounded-xl border border-primary p-4" data-testid="form-unit-type">
          <p className="font-semibold">{editing.id ? 'Konut tipini düzenle' : 'Yeni konut tipi'}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">{input('name', 'Ad * (örn. 2+1 Bahçe Katı)', 'text')}</div>
            {input('rooms', 'Oda *', 'numeric', '0–50')}{input('livingRooms', 'Salon *', 'numeric', '0–20')}<span className="hidden sm:block" />
            {input('grossAreaMinM2', 'Brüt alan min (m²)')}{input('grossAreaMaxM2', 'Brüt alan max (m²)')}<span className="hidden sm:block" />
            {input('netAreaMinM2', 'Net alan min (m²)')}{input('netAreaMaxM2', 'Net alan max (m²)')}<span className="hidden sm:block" />
            {input('totalUnits', 'Toplam konut *', 'numeric')}{input('availableUnits', 'Satıştaki konut *', 'numeric')}<span className="hidden sm:block" />
            {input('minPrice', 'En düşük fiyat (TL)')}{input('maxPrice', 'En yüksek fiyat (TL)')}<span className="self-end text-xs text-muted-foreground">Fiyat bilinmiyorsa boş bırakın.</span>
            <label className="grid min-w-0 gap-1 text-xs font-semibold sm:col-span-3">Açıklama<textarea className={`${inputClass} h-20 min-w-0 py-2`} maxLength={1000} value={editing.draft.description} onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, description: e.target.value } })} /></label>
          </div>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} className="h-10 rounded-lg border border-border px-4 text-sm font-semibold" onClick={() => { setEditing(null); setError(''); }}>Vazgeç</button><button type="button" disabled={busy} className="h-10 rounded-lg bg-primary px-4 text-sm font-bold text-white disabled:opacity-60" data-testid="button-save-unit" onClick={submit}>{busy ? 'Kaydediliyor…' : 'Konut tipini kaydet'}</button></div>
        </div>
      ) : !suspended && <button type="button" className="justify-self-start rounded-lg border border-dashed border-primary px-4 py-2 text-sm font-semibold text-primary" data-testid="button-add-unit" onClick={() => { setError(''); setEditing({ id: null, draft: { ...emptyUnit } }); }}>+ Konut tipi ekle</button>}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="text-unit-error">{error}</p>}
      <ConfirmBox open={Boolean(confirm)} title="Konut tipi silinsin mi?" body={confirm ? `${confirm.name} ve bu tipe ait ${confirm.floorPlans.length} kat planı silinecek.` : ''} busy={busy} confirmLabel="Sil" onClose={() => setConfirm(null)} onConfirm={() => { const target = confirm; if (target) void run(() => developerPanelApi.removeUnitType(project.id, target.id)); }} />
    </div>
  );
}

function Gallery({ project, suspended, onChanged }: { project: OwnedProject; suspended: boolean; onChanged: () => void }) {
  const images = [...project.images].sort((a, b) => a.sortOrder - b.sortOrder);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const lastLive = project.status !== 'DRAFT' && images.length <= 1;

  const send = async (item: Upload) => {
    setUploads((xs) => xs.map((x) => (x.key === item.key ? { ...x, status: 'uploading', error: undefined } : x)));
    try {
      await developerPanelApi.uploadImage(project.id, item.file, item.key);
      setUploads((xs) => xs.filter((x) => x.key !== item.key));
      onChanged();
    } catch (e) {
      setUploads((xs) => xs.map((x) => (x.key === item.key ? { ...x, status: 'failed', error: projectErrorText(e, showError) } : x)));
    }
  };
  const add = async (files: FileList | null) => {
    if (!files) return;
    setError('');
    let room = IMAGE_LIMIT - images.length - uploads.length;
    const queued: Upload[] = [];
    for (const file of Array.from(files)) {
      const problem = imageProblem(file);
      if (problem) { setError(`${file.name}: ${problem}`); continue; }
      if (room <= 0) { setError('Bir projede en fazla 20 görsel olabilir.'); break; }
      room -= 1;
      queued.push({ key: crypto.randomUUID(), file, status: 'uploading' });
    }
    setUploads((xs) => [...xs, ...queued]);
    for (const item of queued) await send(item);
  };
  const act = async (task: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await task(); onChanged(); } catch (e) { setError(projectErrorText(e, showError)); } finally { setBusy(false); setConfirm(null); }
  };
  const move = (from: number, to: number) => {
    const ids = images.map((i) => i.id);
    const [item] = ids.splice(from, 1);
    ids.splice(to, 0, item);
    void act(() => developerPanelApi.orderImages(project.id, ids));
  };

  return (
    <div className="mt-3 grid min-w-0 gap-3" data-testid="section-project-gallery">
      <p className="text-sm text-muted-foreground">JPEG, PNG veya WebP · en fazla 10 MB · en çok 20 görsel. Ekleme, kapak, sıralama ve silme hemen kaydedilir.</p>
      <p className="text-xs font-semibold text-muted-foreground" data-testid="text-project-image-count">{images.length} / {IMAGE_LIMIT} görsel</p>
      {!suspended && <label className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-border p-6 text-center text-sm font-semibold hover:border-primary focus-within:ring-2 focus-within:ring-primary ${busy || images.length >= IMAGE_LIMIT ? 'pointer-events-none opacity-60' : ''}`}>+ Görsel Yükle<input className="sr-only" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy || images.length >= IMAGE_LIMIT} data-testid="input-project-images" onChange={(e) => { void add(e.target.files); e.currentTarget.value = ''; }} /></label>}
      {uploads.length > 0 && <ul className="grid gap-2">{uploads.map((u) => <li key={u.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs" data-testid="item-project-upload"><span className="min-w-0 truncate">{u.file.name}</span><span className={u.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{u.status === 'uploading' ? 'Yükleniyor…' : `Başarısız: ${u.error}`}</span>{u.status === 'failed' && <span className="flex gap-2"><button type="button" className="font-semibold text-primary" data-testid="button-retry-project-upload" onClick={() => void send(u)}>Tekrar dene</button><button type="button" className="text-destructive" onClick={() => setUploads((xs) => xs.filter((x) => x.key !== u.key))}>Vazgeç</button></span>}</li>)}</ul>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {images.map((image, i) => (
          <div key={image.id} className="min-w-0 overflow-hidden rounded-xl border border-border" data-testid={`card-project-image-${image.id}`}>
            <div className="relative"><OwnedThumb url={image.url} alt={`Proje görseli ${i + 1}`} />{image.isCover && <span className="absolute left-2 top-2 rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">Kapak Görseli</span>}</div>
            {!suspended && <>
              <div className="flex flex-wrap items-center justify-between gap-2 p-2">
                <button type="button" disabled={busy || image.isCover} className="text-xs font-semibold text-primary disabled:opacity-60" data-testid={`button-cover-project-image-${image.id}`} onClick={() => void act(() => developerPanelApi.coverImage(project.id, image.id))}>{image.isCover ? 'Kapak' : 'Kapak yap'}</button>
                <button type="button" disabled={busy || lastLive} title={lastLive ? 'Yayındaki projenin son görseli silinemez.' : undefined} className="text-xs text-destructive disabled:opacity-50" data-testid={`button-delete-project-image-${image.id}`} onClick={() => setConfirm(image.id)}>Sil</button>
              </div>
              <div className="flex items-center justify-between border-t border-border px-2 py-1.5 text-xs">
                <button type="button" disabled={busy || i === 0} aria-label="Öne taşı" className="inline-flex items-center gap-1 text-muted-foreground disabled:opacity-35" data-testid={`button-image-prev-${image.id}`} onClick={() => move(i, i - 1)}><ChevronLeft size={14} />Öne</button>
                <button type="button" disabled={busy || i === images.length - 1} aria-label="Geri taşı" className="inline-flex items-center gap-1 text-muted-foreground disabled:opacity-35" data-testid={`button-image-next-${image.id}`} onClick={() => move(i, i + 1)}>Geri<ChevronRight size={14} /></button>
              </div>
            </>}
          </div>
        ))}
      </div>
      {lastLive && images.length === 1 && <p className="text-xs text-muted-foreground" data-testid="text-last-image-locked">Yayındaki veya pasif projenin son görseli silinemez; önce yeni görsel ekleyin.</p>}
      {!images.length && <p className="text-xs text-muted-foreground">Henüz görsel yok. Yayın için en az bir görsel gerekir.</p>}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="text-gallery-error">{error}</p>}
      <ConfirmBox open={Boolean(confirm)} title="Görsel silinsin mi?" body="Görsel projeden kalıcı olarak kaldırılır." busy={busy} confirmLabel="Sil" onClose={() => setConfirm(null)} onConfirm={() => { const target = confirm; if (target) void act(() => developerPanelApi.removeImage(project.id, target)); }} />
    </div>
  );
}

function FloorPlans({ project, suspended, onChanged }: { project: OwnedProject; suspended: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, { file: File; key: string } | undefined>>({});
  const [confirm, setConfirm] = useState<{ unitId: string; planId: string } | null>(null);
  const upload = async (unitId: string, file: File, key: string = crypto.randomUUID()) => {
    const problem = imageProblem(file);
    if (problem) { setErrors((x) => ({ ...x, [unitId]: problem })); return; }
    setBusy(unitId); setErrors((x) => ({ ...x, [unitId]: '' }));
    try { await developerPanelApi.uploadFloorPlan(project.id, unitId, file, key); setFailed((x) => ({ ...x, [unitId]: undefined })); onChanged(); }
    catch (e) { setErrors((x) => ({ ...x, [unitId]: projectErrorText(e, showError) })); setFailed((x) => ({ ...x, [unitId]: { file, key } })); }
    finally { setBusy(null); }
  };
  const remove = async (unitId: string, planId: string) => {
    setBusy(unitId);
    try { await developerPanelApi.removeFloorPlan(project.id, unitId, planId); onChanged(); }
    catch (e) { setErrors((x) => ({ ...x, [unitId]: projectErrorText(e, showError) })); }
    finally { setBusy(null); setConfirm(null); }
  };
  return (
    <div className="mt-6 grid min-w-0 gap-3 border-t border-border pt-5" data-testid="section-project-floor-plans">
      <h3 className="font-display text-lg font-bold">Kat planları</h3>
      <p className="text-sm text-muted-foreground">Her kat planı bir konut tipine bağlıdır · konut tipi başına en fazla {PLAN_LIMIT} plan.</p>
      {!project.unitTypes.length && <p className="text-sm text-muted-foreground">Kat planı eklemek için önce konut tipi ekleyin.</p>}
      {project.unitTypes.map((u) => (
        <div key={u.id} className="min-w-0 rounded-xl border border-border p-3" data-testid={`floor-plans-${u.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{u.name} · {u.floorPlans.length}/{PLAN_LIMIT}</p>
            {!suspended && u.floorPlans.length < PLAN_LIMIT && <label className={`cursor-pointer rounded-lg border border-dashed border-border px-3 py-1.5 text-xs font-semibold ${busy === u.id ? 'pointer-events-none opacity-60' : ''}`}>{busy === u.id ? 'Yükleniyor…' : '+ Kat planı'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy !== null} data-testid={`input-floor-plan-${u.id}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(u.id, f); e.currentTarget.value = ''; }} /></label>}
          </div>
          {u.floorPlans.length > 0 && <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{u.floorPlans.map((plan) => <div key={plan.id} className="relative min-w-0 overflow-hidden rounded-lg border border-border" data-testid={`floor-plan-${plan.id}`}><OwnedThumb url={plan.url} alt={`${u.name} kat planı`} className="aspect-square w-full bg-white object-contain" />{!suspended && <button type="button" disabled={busy !== null} aria-label="Kat planını sil" className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-destructive" onClick={() => setConfirm({ unitId: u.id, planId: plan.id })}><Trash2 size={14} /></button>}</div>)}</div>}
          {errors[u.id] && <p role="alert" className="mt-2 text-xs text-destructive">{errors[u.id]}{failed[u.id] && <button type="button" className="ml-2 font-semibold text-primary underline" onClick={() => { const f = failed[u.id]; if (f) void upload(u.id, f.file, f.key); }}>Tekrar dene</button>}</p>}
        </div>
      ))}
      <ConfirmBox open={Boolean(confirm)} title="Kat planı silinsin mi?" body="Kat planı bu konut tipinden kalıcı olarak kaldırılır." busy={busy !== null} confirmLabel="Sil" onClose={() => setConfirm(null)} onConfirm={() => { const target = confirm; if (target) void remove(target.unitId, target.planId); }} />
    </div>
  );
}

function ConfirmBox({ open, title, body, busy, confirmLabel, onClose, onConfirm }: { open: boolean; title: string; body: ReactNode; busy: boolean; confirmLabel: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{body}</DialogDescription></DialogHeader>
        <DialogFooter>
          <button type="button" className="h-10 rounded-lg border border-border px-4 text-sm font-semibold" disabled={busy} onClick={onClose}>Vazgeç</button>
          <button type="button" className="h-10 rounded-lg bg-destructive px-4 text-sm font-bold text-white disabled:opacity-50" disabled={busy} data-testid="button-confirm-delete" onClick={onConfirm}>{busy ? 'İşleniyor…' : confirmLabel}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
