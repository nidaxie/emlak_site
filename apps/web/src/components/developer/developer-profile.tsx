import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { ArrowDown, ArrowUp, Lock } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { ErrorState, inputClass, money } from '@/components/market-ui';
import { showError, useOwnedImage } from '@/components/agent/agent-property-ui';
import { ShowcasePickerDialog, type ShowcasePickerList } from '@/components/agent/agent-profile-panel';
import { developerTypeLabel } from '@/components/admin/professional-labels';
import { developerHref, useShareLink } from '@/components/public/public-ui';
import { Link } from 'wouter';
import { useAuth } from '@/hooks/auth-context';
import {
  devKeys,
  useDeveloperProfile,
  useDeveloperProperties,
  useDeveloperShowcase,
  useInvalidateDeveloper,
  useOwnedProjects,
} from '@/hooks/use-developer';
import { useToast } from '@/hooks/use-toast';
import { whatsappNumber } from '@/lib/whatsapp-number';
import { developerPanelApi } from '@/services/api';
import type { DeveloperProfile, OwnedDeveloperShowcase, UpdateDeveloperProfileRequest } from '@/types/api';

const IMAGE_BYTES = 5 * 1024 * 1024;
const CAP = 4;

export type DeveloperProfileGuard = {
  dirty: boolean;
  action: { label: string; note: string; run: () => Promise<void> } | null;
};

type ProfileForm = {
  displayName: string;
  showcaseDescription: string;
  description: string;
  phone: string;
  email: string;
  showWhatsapp: boolean;
  address: string;
};

const emptyForm: ProfileForm = { displayName: '', showcaseDescription: '', description: '', phone: '', email: '', showWhatsapp: false, address: '' };
const formOf = (p: DeveloperProfile): ProfileForm => ({ displayName: p.displayName, showcaseDescription: p.showcaseDescription ?? '', description: p.description ?? '', phone: p.phone, email: p.email, showWhatsapp: p.showWhatsapp, address: p.address });

function imageProblem(file: File, label: string) {
  const ok = file.type ? ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) : /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!ok) return `${label} yalnızca JPEG, PNG veya WebP olabilir.`;
  if (file.size > IMAGE_BYTES) return `${label} 5 MB sınırını aşıyor.`;
  return '';
}

function sameOrder(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function statusText(item: { status: string; moderationStatus: string; publiclyVisible: boolean }) {
  if (item.moderationStatus === 'BLOCKED') return 'Yayın engeli';
  if (item.status === 'DRAFT') return 'Taslak';
  if (item.status === 'INACTIVE') return 'Pasif';
  if (item.status === 'SOLD') return 'Satıldı';
  if (item.status === 'RENTED') return 'Kiralandı';
  return item.publiclyVisible ? 'Yayında' : 'Yayında değil';
}

export function DeveloperProfilePanel({ onGuardChange }: { onGuardChange: (guard: DeveloperProfileGuard) => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const uid = user?.id ?? '';
  const profileQuery = useDeveloperProfile();
  const profile = profileQuery.data;
  const invalidate = useInvalidateDeveloper();
  const form = useForm<ProfileForm>({ defaultValues: emptyForm, mode: 'onChange' });
  const hydratedAt = useRef(0);
  const [imageError, setImageError] = useState<{ logo?: string; cover?: string }>({});
  const [confirmImage, setConfirmImage] = useState<'logo' | 'cover' | null>(null);

  useEffect(() => {
    if (!profile || profileQuery.dataUpdatedAt <= hydratedAt.current) return;
    hydratedAt.current = profileQuery.dataUpdatedAt;
    if (!form.formState.isDirty) { form.reset(formOf(profile)); void form.trigger(); }
  }, [profile, profileQuery.dataUpdatedAt, form]);

  const save = useMutation({
    mutationFn: (values: ProfileForm) => {
      const body: UpdateDeveloperProfileRequest = { displayName: values.displayName.trim(), showcaseDescription: values.showcaseDescription.trim() || null, description: values.description.trim() || null, phone: values.phone.trim(), email: values.email.trim(), showWhatsapp: values.showWhatsapp, address: values.address.trim() };
      return developerPanelApi.updateProfile(body);
    },
    onSuccess: (saved) => {
      qc.setQueryData(devKeys.profile(uid), saved);
      form.reset(formOf(saved));
      invalidate();
      toast({ title: 'Profil bilgileri güncellendi.' });
    },
    onError: (error) => toast({ variant: 'destructive', title: 'Profil kaydedilemedi.', description: showError(error) }),
  });

  const image = useMutation({
    mutationFn: async ({ slot, file }: { slot: 'logo' | 'cover'; file: File | null }) => {
      if (slot === 'logo') return file ? developerPanelApi.uploadLogo(file) : developerPanelApi.removeLogo();
      return file ? developerPanelApi.uploadCover(file) : developerPanelApi.removeCover();
    },
    onSuccess: (result, { slot, file }) => {
      qc.setQueryData<DeveloperProfile>(devKeys.profile(uid), (current) => (current ? { ...current, ...result } : current));
      setImageError((x) => ({ ...x, [slot]: '' }));
      setConfirmImage(null);
      invalidate();
      toast({ title: file ? 'Görsel güncellendi.' : 'Görsel kaldırıldı.' });
    },
    onError: (error, { slot }) => { setImageError((x) => ({ ...x, [slot]: `${showError(error)} Önceki görsel korunur.` })); setConfirmImage(null); },
  });

  const dirty = form.formState.isDirty;
  const runSave = useRef<() => Promise<void>>(async () => undefined);
  runSave.current = async () => { await form.handleSubmit(async (v) => { await save.mutateAsync(v).catch(() => undefined); })(); };
  useEffect(() => {
    onGuardChange({ dirty, action: dirty ? { label: 'Değişiklikleri Kaydet', note: 'Kaydedilmemiş profil bilgileri kaybolur. Logo, kapak ve vitrin ayrı kaydedilir.', run: () => runSave.current() } : null });
  }, [dirty, onGuardChange]);
  useEffect(() => () => onGuardChange({ dirty: false, action: null }), [onGuardChange]);

  if (profileQuery.error) return <ErrorState retry={() => { void profileQuery.refetch(); }} message={showError(profileQuery.error)} />;
  if (!profile) return <div className="surface p-6"><div className="skeleton h-48" /></div>;

  const suspended = !profile.isActive;
  const person = profile.profileType === 'CONTRACTOR';
  const logoLabel = person ? 'Profil fotoğrafı' : 'Firma logosu';
  const nameLabel = person ? 'Ad soyad' : 'Firma adı';
  const choose = (slot: 'logo' | 'cover', file: File | undefined) => {
    if (!file || image.isPending) return;
    const problem = imageProblem(file, slot === 'logo' ? logoLabel : 'Kapak görseli');
    setImageError((x) => ({ ...x, [slot]: problem }));
    if (!problem) image.mutate({ slot, file });
  };
  const text = (name: keyof ProfileForm, label: string, rules: Record<string, unknown>, opts: { type?: string; area?: boolean; max?: number; hint?: ReactNode } = {}) => (
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
      {label}
      {opts.area
        ? <textarea className={`${inputClass} h-28 min-w-0 py-3`} disabled={suspended} maxLength={opts.max} data-testid={`input-dev-${name}`} {...form.register(name, rules)} />
        : <input className={`${inputClass} min-w-0`} type={opts.type ?? 'text'} disabled={suspended} maxLength={opts.max} data-testid={`input-dev-${name}`} {...form.register(name, rules)} />}
      {opts.hint && <span className="text-xs font-normal text-muted-foreground">{opts.hint}</span>}
      <span className="min-h-4 text-xs text-destructive">{form.formState.errors[name]?.message as string}</span>
    </label>
  );
  const phone = form.watch('phone');

  return (
    <div className="grid min-w-0 gap-5" data-testid="developer-profile">
      {suspended && <div role="status" data-testid="text-developer-suspended" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Profesyonel profiliniz askıya alınmıştır. Profil ve vitrin işlemleri geçici olarak kullanılamaz.</div>}
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-extrabold">Profilim</h1>
        <p className="mt-1 text-sm text-muted-foreground">{developerTypeLabel[profile.profileType]} profilinizi ve vitrin seçimlerinizi yönetin.</p>
      </div>

      <section className="surface min-w-0 overflow-hidden" aria-labelledby="dev-appearance" data-testid="section-dev-appearance">
        <OwnedBanner url={profile.coverUrl} />
        <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
          <h2 id="dev-appearance" className="font-display text-xl font-bold sm:col-span-2">Görünüm</h2>
          <ImageSlot label={logoLabel} url={profile.logoUrl} round={person} busy={image.isPending} suspended={suspended} error={imageError.logo} testId="logo" onChoose={(f) => choose('logo', f)} onRemove={() => setConfirmImage('logo')} />
          <ImageSlot label="Kapak görseli" url={profile.coverUrl} busy={image.isPending} suspended={suspended} error={imageError.cover} testId="cover" onChoose={(f) => choose('cover', f)} onRemove={() => setConfirmImage('cover')} />
          <p className="text-xs text-muted-foreground sm:col-span-2">JPEG, PNG veya WebP · en fazla 5 MB. Seçilen görsel hemen yüklenir.</p>
        </div>
      </section>

      <form className="grid min-w-0 gap-5" noValidate onSubmit={form.handleSubmit((v) => { if (!save.isPending && !suspended) save.mutate(v); })} data-testid="form-developer-profile">
        <section className="surface grid min-w-0 gap-4 p-5 sm:grid-cols-2 sm:p-6" aria-labelledby="dev-info">
          <h2 id="dev-info" className="font-display text-xl font-bold sm:col-span-2">Profil bilgileri</h2>
          <div className="sm:col-span-2">{text('displayName', `${nameLabel} *`, { required: `${nameLabel} zorunludur.`, minLength: { value: 2, message: 'En az 2 karakter olmalıdır.' }, maxLength: { value: 120, message: 'En fazla 120 karakter olabilir.' } }, { max: 120 })}</div>
          <div className="sm:col-span-2">{text('showcaseDescription', 'Kısa tanıtım', { maxLength: { value: 180, message: 'En fazla 180 karakter olabilir.' } }, { max: 180, hint: `${form.watch('showcaseDescription').length}/180` })}</div>
          <div className="sm:col-span-2">{text('description', 'Detaylı açıklama', { maxLength: { value: 2000, message: 'En fazla 2000 karakter olabilir.' } }, { area: true, max: 2000, hint: `${form.watch('description').length}/2000` })}</div>
          {text('phone', 'Telefon *', { required: 'Telefon zorunludur.', minLength: { value: 7, message: 'En az 7 karakter olmalıdır.' }, maxLength: { value: 32, message: 'En fazla 32 karakter olabilir.' } }, { type: 'tel', max: 32 })}
          {text('email', 'E-posta *', { required: 'E-posta zorunludur.', maxLength: { value: 254, message: 'En fazla 254 karakter olabilir.' }, pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Geçerli bir e-posta girin.' } }, { type: 'email', max: 254 })}
          <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border p-3 sm:col-span-2">
            <span className="min-w-0 text-sm"><span className="font-semibold">WhatsApp butonunu göster</span><span className="block text-xs text-muted-foreground">{whatsappNumber(phone) ? 'Telefon numaranız WhatsApp bağlantısı için uygun.' : 'WhatsApp için geçerli bir cep telefonu girin.'}</span></span>
            <Switch checked={form.watch('showWhatsapp')} disabled={suspended} aria-label="WhatsApp butonunu göster" data-testid="switch-dev-whatsapp" onCheckedChange={(checked) => form.setValue('showWhatsapp', checked, { shouldDirty: true })} />
          </div>
          <div className="sm:col-span-2">{text('address', 'Açık adres *', { required: 'Açık adres zorunludur.', minLength: { value: 5, message: 'En az 5 karakter olmalıdır.' }, maxLength: { value: 300, message: 'En fazla 300 karakter olabilir.' } }, { max: 300 })}</div>
          <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row">
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-6 font-bold text-white disabled:opacity-60" disabled={!dirty || !form.formState.isValid || save.isPending || suspended} data-testid="button-save-dev-profile">{save.isPending ? 'Kaydediliyor…' : 'Değişiklikleri Kaydet'}</button>
            <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-6 font-semibold disabled:opacity-60" disabled={!dirty || save.isPending} onClick={() => form.reset(formOf(profile))}>Vazgeç</button>
          </div>
        </section>
      </form>

      <PublicProfileLinks profile={profile} />

      <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="dev-locked" data-testid="section-dev-locked">
        <h2 id="dev-locked" className="font-display text-xl font-bold">Kayıtlı bilgiler</h2>
        <p className="mt-1 text-sm text-muted-foreground">Bu alanlar başvuru onayıyla belirlenir ve buradan değiştirilemez.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Locked label="Profil tipi" value={developerTypeLabel[profile.profileType]} />
          <Locked label={person ? 'Kayıtlı ad soyad' : 'Kayıtlı firma unvanı'} value={profile.legalName} />
          <Locked label="TC Kimlik No / Vergi Kimlik No" value={profile.taxNumber} testId="locked-tax" />
          <Locked label="Müteahhit yetki belge numarası" value={profile.contractorLicenseNumber} testId="locked-license" />
          <Locked label="Şehir / İlçe" value={`${profile.city} / ${profile.district}`} />
          <Locked label="Profil adresi (slug)" value={profile.slug} />
        </div>
      </section>

      <ShowcaseSections suspended={suspended} />

      <Dialog open={confirmImage !== null} onOpenChange={(open) => { if (!open && !image.isPending) setConfirmImage(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{confirmImage === 'logo' ? `${logoLabel} kaldırılsın mı?` : 'Kapak görseli kaldırılsın mı?'}</DialogTitle><DialogDescription>Görsel profilinizden kaldırılır. Diğer görsel değişmez.</DialogDescription></DialogHeader>
          <DialogFooter>
            <button type="button" className="h-10 rounded-lg border border-border px-4 text-sm font-semibold" disabled={image.isPending} onClick={() => setConfirmImage(null)}>Vazgeç</button>
            <button type="button" className="h-10 rounded-lg bg-destructive px-4 text-sm font-bold text-white disabled:opacity-50" disabled={image.isPending} data-testid="button-confirm-remove-image" onClick={() => { if (confirmImage) image.mutate({ slot: confirmImage, file: null }); }}>{image.isPending ? 'İşleniyor…' : 'Kaldır'}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function OwnedBanner({ url }: { url: string | null }) {
  const image = useOwnedImage(url);
  return <div className="h-32 w-full bg-[#E7F0EA] sm:h-44">{image.src && !image.failed && <img src={image.src} alt="Kapak görseli" onError={image.fail} className="h-full w-full object-cover" />}</div>;
}

function ImageSlot({ label, url, round = false, busy, suspended, error, testId, onChoose, onRemove }: { label: string; url: string | null; round?: boolean; busy: boolean; suspended: boolean; error?: string; testId: string; onChoose: (file: File | undefined) => void; onRemove: () => void }) {
  const image = useOwnedImage(url);
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-3" data-testid={`slot-${testId}`}>
      <div className={`grid h-16 w-16 shrink-0 place-items-center overflow-hidden bg-muted ${round ? 'rounded-full' : 'rounded-xl'}`}>{image.src && !image.failed ? <img src={image.src} alt={label} onError={image.fail} className="h-full w-full object-cover" /> : <span className="text-[11px] text-muted-foreground">Yok</span>}</div>
      <div className="grid min-w-0 gap-1">
        <p className="text-sm font-semibold">{label}</p>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <label className={`cursor-pointer rounded-lg border border-border px-2 py-1 ${busy || suspended ? 'pointer-events-none opacity-60' : ''}`}>{busy ? 'Yükleniyor…' : url ? 'Değiştir' : 'Yükle'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || suspended} data-testid={`input-dev-${testId}`} onChange={(e) => { onChoose(e.target.files?.[0]); e.currentTarget.value = ''; }} /></label>
          {url && <button type="button" className="rounded-lg px-2 py-1 text-destructive disabled:opacity-60" disabled={busy || suspended} data-testid={`button-remove-${testId}`} onClick={onRemove}>Kaldır</button>}
        </div>
        {error && <p role="alert" className="text-xs text-destructive" data-testid={`text-${testId}-error`}>{error}</p>}
      </div>
    </div>
  );
}

function Locked({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 flex min-w-0 items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]" data-testid={testId}><Lock size={14} className="shrink-0 text-muted-foreground" aria-hidden />{value || '—'}</p>
    </div>
  );
}

type Kind = 'properties' | 'projects';

function ShowcaseSections({ suspended }: { suspended: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const uid = user?.id ?? '';
  const showcase = useDeveloperShowcase();
  const invalidate = useInvalidateDeveloper();
  const [drafts, setDrafts] = useState<Record<Kind, string[] | null>>({ properties: null, projects: null });
  const [errors, setErrors] = useState<Record<Kind, string>>({ properties: '', projects: '' });
  const [picker, setPicker] = useState<Kind | null>(null);
  const [removing, setRemoving] = useState<{ kind: Kind; id: string; title: string } | null>(null);

  const rows = (kind: Kind) => (kind === 'properties'
    ? (showcase.data?.properties ?? []).map((r) => ({ id: r.propertyId, title: r.title, status: r.status, moderationStatus: r.moderationStatus, publiclyVisible: r.publiclyVisible }))
    : (showcase.data?.projects ?? []).map((r) => ({ id: r.projectId, title: r.name || 'Adsız proje', status: r.status, moderationStatus: r.moderationStatus, publiclyVisible: r.publiclyVisible })));

  const write = useMutation({
    mutationFn: ({ kind, ids }: { kind: Kind; ids: string[] }) => (kind === 'properties' ? developerPanelApi.replaceShowcaseProperties(ids) : developerPanelApi.replaceShowcaseProjects(ids)),
    onSuccess: (saved, { kind }) => {
      qc.setQueryData<OwnedDeveloperShowcase>(devKeys.showcase(uid), saved);
      setDrafts((d) => ({ ...d, [kind]: null }));
      setErrors((e) => ({ ...e, [kind]: '' }));
      invalidate();
      toast({ title: kind === 'properties' ? 'Öne çıkan ilanlar kaydedildi.' : 'Öne çıkan projeler kaydedildi.' });
    },
    onError: (error, { kind }) => setErrors((e) => ({ ...e, [kind]: `${showError(error)} Önceki kayıtlı seçim korunur.` })),
  });
  const remove = useMutation({
    mutationFn: ({ kind, id }: { kind: Kind; id: string }) => (kind === 'properties' ? developerPanelApi.removeShowcaseProperty(id) : developerPanelApi.removeShowcaseProject(id)),
    onSuccess: (saved, { kind, id }) => {
      qc.setQueryData<OwnedDeveloperShowcase>(devKeys.showcase(uid), saved);
      setDrafts((d) => ({ ...d, [kind]: d[kind]?.filter((x) => x !== id) ?? null }));
      setRemoving(null);
      invalidate();
      toast({ title: 'Vitrinden kaldırıldı. Bu silme hemen kaydedildi.' });
    },
    onError: (error, { kind }) => { setRemoving(null); setErrors((e) => ({ ...e, [kind]: showError(error) })); },
  });

  if (showcase.error) return <ErrorState retry={() => { void showcase.refetch(); }} message={showError(showcase.error)} />;
  if (!showcase.data) return <div className="surface p-6"><div className="skeleton h-32" /></div>;

  return (
    <>
      {(['properties', 'projects'] as Kind[]).map((kind) => {
        const saved = rows(kind);
        const savedIds = saved.map((r) => r.id);
        const order = drafts[kind] ?? savedIds;
        const dirty = drafts[kind] !== null && !sameOrder(order, savedIds);
        const hidden = saved.filter((r) => !r.publiclyVisible && order.includes(r.id));
        const busy = write.isPending || remove.isPending;
        const title = kind === 'properties' ? 'Öne Çıkan İlanlar' : 'Öne Çıkan Projeler';
        const move = (index: number, dir: -1 | 1) => { const next = [...order]; const [x] = next.splice(index, 1); next.splice(index + dir, 0, x); setDrafts((d) => ({ ...d, [kind]: next })); };
        return (
          <section key={kind} className="surface min-w-0 p-5 sm:p-6" aria-labelledby={`showcase-${kind}`} data-testid={`section-showcase-${kind}`}>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><h2 id={`showcase-${kind}`} className="font-display text-xl font-bold">{title}</h2><p className="mt-1 text-sm text-muted-foreground">Seçim ve sıra “Kaydet” ile yazılır. Yalnızca yayında olan kayıtlar eklenebilir.</p></div>
              <p className="shrink-0 text-sm font-bold text-primary" data-testid={`text-showcase-count-${kind}`}>{savedIds.length} / {CAP}</p>
            </div>
            {hidden.length > 0 && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950" data-testid={`text-showcase-hidden-${kind}`}>Seçimlerinizden {hidden.length} tanesi artık yayında değil ve ziyaretçilere gösterilmiyor. Kaydetmeden önce bunları kalıcı olarak kaldırın.</p>}
            {order.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Vitrinde kayıt yok. Seçim yapmak zorunlu değildir.</p>}
            <ul className="mt-4 grid gap-2">
              {order.map((id, index) => {
                const row = saved.find((r) => r.id === id);
                const isHidden = Boolean(row && !row.publiclyVisible);
                return (
                  <li key={id} className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-2" data-testid={`row-showcase-${kind}-${id}`}>
                    <div className="min-w-0 flex-1"><p className="text-sm font-bold [overflow-wrap:anywhere]">{row?.title ?? 'Yeni seçim'}</p><p className={`text-xs ${isHidden ? 'text-amber-900' : 'text-muted-foreground'}`}>{row ? statusText(row) : 'Kaydedilmedi'}</p></div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button type="button" aria-label="Yukarı taşı" className="grid h-7 w-7 place-items-center rounded border border-border disabled:opacity-40" disabled={busy || suspended || index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
                      <button type="button" aria-label="Aşağı taşı" className="grid h-7 w-7 place-items-center rounded border border-border disabled:opacity-40" disabled={busy || suspended || index === order.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
                    </div>
                    {isHidden
                      ? <button type="button" className="shrink-0 px-2 py-2 text-xs font-semibold text-destructive" disabled={busy || suspended} onClick={() => setRemoving({ kind, id, title: row?.title ?? '' })}>Kalıcı olarak kaldır</button>
                      : <button type="button" className="shrink-0 px-2 py-2 text-xs font-semibold" disabled={busy || suspended} onClick={() => setDrafts((d) => ({ ...d, [kind]: order.filter((x) => x !== id) }))}>Vitrinden çıkar</button>}
                  </li>
                );
              })}
            </ul>
            {errors[kind] && <p role="alert" className="mt-3 text-sm text-destructive" data-testid={`text-showcase-error-${kind}`}>{errors[kind]}</p>}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold disabled:opacity-60" disabled={suspended || order.length >= CAP} data-testid={`button-add-showcase-${kind}`} onClick={() => setPicker(kind)}>{kind === 'properties' ? 'Vitrine ilan ekle' : 'Vitrine proje ekle'}</button>
              <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-60" disabled={!dirty || busy || suspended || hidden.length > 0} data-testid={`button-save-showcase-${kind}`} onClick={() => write.mutate({ kind, ids: order })}>{write.isPending ? 'Kaydediliyor…' : 'Kaydet'}</button>
              <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold disabled:opacity-60" disabled={!dirty || busy} onClick={() => { setDrafts((d) => ({ ...d, [kind]: null })); setErrors((e) => ({ ...e, [kind]: '' })); }}>Vazgeç</button>
            </div>
          </section>
        );
      })}
      {picker && <Picker kind={picker} selected={drafts[picker] ?? rows(picker).map((r) => r.id)} onClose={() => setPicker(null)} onConfirm={(ids) => { const kind = picker; const base = drafts[kind] ?? rows(kind).map((r) => r.id); setDrafts((d) => ({ ...d, [kind]: [...base, ...ids].slice(0, CAP) })); setPicker(null); }} />}
      <Dialog open={Boolean(removing)} onOpenChange={(open) => { if (!open && !remove.isPending) setRemoving(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Vitrinden kaldırılsın mı?</DialogTitle><DialogDescription>{removing ? `“${removing.title}” vitrinden kalıcı olarak kaldırılacak. Bu silme hemen kaydedilir.` : ''}</DialogDescription></DialogHeader>
          <DialogFooter>
            <button type="button" className="h-10 rounded-lg border border-border px-4 text-sm font-semibold" disabled={remove.isPending} onClick={() => setRemoving(null)}>Vazgeç</button>
            <button type="button" className="h-10 rounded-lg bg-destructive px-4 text-sm font-bold text-white disabled:opacity-50" disabled={remove.isPending} onClick={() => { if (removing) remove.mutate({ kind: removing.kind, id: removing.id }); }}>{remove.isPending ? 'İşleniyor…' : 'Kaldır'}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Picker({ kind, selected, onClose, onConfirm }: { kind: Kind; selected: string[]; onClose: () => void; onConfirm: (ids: string[]) => void }) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const properties = useDeveloperProperties({ publiclyVisible: 'true', search: debounced || undefined, page, limit: 8 }, kind === 'properties');
  const projects = useOwnedProjects({ status: 'ACTIVE', moderationStatus: 'ALLOWED', search: debounced || undefined, page, limit: 8 }, kind === 'projects');
  const list: ShowcasePickerList = kind === 'properties'
    ? { isLoading: properties.isLoading, error: properties.error, refetch: properties.refetch, data: properties.data && { ...properties.data, items: properties.data.items.map((p) => ({ id: p.id, title: p.title, cover: p.coverImageUrl ?? null, price: money(p.price), meta: [p.district, p.city].filter(Boolean).join(', ') })) } }
    : { isLoading: projects.isLoading, error: projects.error, refetch: projects.refetch, data: projects.data && { ...projects.data, items: projects.data.items.filter((p) => p.publiclyVisible).map((p) => ({ id: p.id, title: p.name || 'Adsız proje', cover: p.coverImageUrl, meta: `${[p.district, p.city].filter(Boolean).join(', ')} · ${p.totalUnits} konut` })) } };
  return <ShowcasePickerDialog title={kind === 'properties' ? 'Vitrine ilan ekle' : 'Vitrine proje ekle'} cap={CAP} selected={selected} search={search} onSearch={setSearch} searchLabel={kind === 'properties' ? 'İlan başlığı' : 'Proje adı'} list={list} onPage={setPage} emptyText={kind === 'properties' ? 'Vitrine eklenebilecek yayında ilan bulunamadı.' : 'Vitrine eklenebilecek yayında proje bulunamadı.'} onClose={onClose} onConfirm={onConfirm} />;
}

/** Links to the live public profile; shown only while the profile is public. */
function PublicProfileLinks({ profile }: { profile: DeveloperProfile }) {
  const share = useShareLink();
  if (!profile.isActive) {
    return <p className="rounded-xl border border-border bg-muted px-4 py-3 text-sm text-muted-foreground" data-testid="text-dev-public-hidden">Profiliniz askıda olduğu için public profil sayfanız şu anda yayında değil.</p>;
  }
  const href = developerHref(profile.slug);
  return (
    <section className="surface flex min-w-0 flex-wrap items-center justify-between gap-3 p-5 sm:p-6" aria-label="Public profil" data-testid="section-dev-public-links">
      <div className="min-w-0">
        <h2 className="font-display text-lg font-bold">Public profiliniz yayında</h2>
        <p className="mt-1 break-all text-sm text-muted-foreground">{href}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={href} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-white" data-testid="link-dev-public-profile">Public Profilimi Gör</Link>
        <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-5 text-sm font-semibold" onClick={() => void share(profile.displayName, href, true)} data-testid="button-dev-copy-profile-link">Bağlantıyı kopyala</button>
      </div>
    </section>
  );
}
