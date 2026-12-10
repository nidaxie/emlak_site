import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  Copy,
  ExternalLink,
  Lock,
  X,
} from 'lucide-react';
import { ApiRequestError } from '@/lib/api-client';
import { whatsappNumber } from '@/lib/whatsapp-number';
import { useAuth } from '@/hooks/auth-context';
import { keys, useMineProperties, useMyAgentProfile, useMyShowcase } from '@/hooks/use-api';
import { useToast } from '@/hooks/use-toast';
import { agentsApi, propertiesApi } from '@/services/api';
import { ListingCover, showError, useOwnedImage } from '@/components/agent/agent-property-ui';
import { ErrorState, Pagination, inputClass, labels, money } from '@/components/market-ui';
import { Switch } from '@/components/ui/switch';
import type {
  AgentProfile,
  AgentPropertyListItem,
  ListingType,
  OwnedShowcaseItem,
  OwnedShowcaseResponse,
} from '@/types/api';

const imageBytes = 5 * 1024 * 1024;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const showcaseCap = 4;

type ProfileForm = {
  companyName: string;
  showcaseDescription: string;
  description: string;
  phone: string;
  email: string;
  showWhatsapp: boolean;
  address: string;
};

export type ProfileLeaveAction = {
  label: string;
  note: string;
  run: () => Promise<void>;
};

type ConfirmState =
  | { kind: 'cover' }
  | { kind: 'showcase'; id: string; title: string }
  | null;

function valuesFrom(profile: AgentProfile): ProfileForm {
  return {
    companyName: profile.companyName,
    showcaseDescription: profile.showcaseDescription ?? '',
    description: profile.description ?? '',
    phone: profile.phone,
    email: profile.email,
    showWhatsapp: profile.showWhatsapp,
    address: profile.address,
  };
}

function initials(name: string) {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('');
  return letters.toLocaleUpperCase('tr-TR') || 'E';
}

function ownedAgentFile(url: string | null) {
  if (!url) return null;
  const id = url.split('/').filter(Boolean).pop() ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return `/api/v1/agents/me/files/${id}`;
}

function imageProblem(file: File, label: string) {
  const extension = file.name.toLowerCase();
  const typed = file.type ? imageTypes.has(file.type) : /\.(jpe?g|png|webp)$/.test(extension);
  if (!typed) return `${label} yalnızca JPEG, PNG veya WebP olabilir.`;
  if (file.size > imageBytes) return `${label} 5 MB sınırını aşıyor.`;
  return '';
}

function selectionLabel(item: OwnedShowcaseItem, missing: boolean) {
  if (missing) return 'Artık erişilemiyor';
  if (item.moderationStatus === 'BLOCKED') return 'Yayın engeli';
  if (item.status === 'DRAFT') return 'Taslak';
  if (item.status === 'INACTIVE') return 'Pasif';
  if (item.status === 'SOLD') return 'Satıldı';
  if (item.status === 'RENTED') return 'Kiralandı';
  if (item.publiclyVisible) return 'Yayında';
  return 'Yayında değil';
}

function unsavedSelectionLabel(status: string | undefined, missing: boolean, loading: boolean) {
  if (missing) return 'Artık erişilemiyor';
  if (status === 'ACTIVE') return 'Yayında';
  if (status === 'INACTIVE') return 'Pasif';
  if (status === 'SOLD') return 'Satıldı';
  if (status === 'RENTED') return 'Kiralandı';
  if (status === 'DRAFT') return 'Taslak';
  if (status) return 'Yayında değil';
  if (loading) return 'Yükleniyor…';
  return 'Artık erişilemiyor';
}

function sameOrder(left: string[], right: string[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function AgentProfilePanel({
  onGuardChange,
}: {
  onGuardChange: (guard: { dirty: boolean; action: ProfileLeaveAction | null }) => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const profileQuery = useMyAgentProfile();
  const showcaseQuery = useMyShowcase();
  const profile = profileQuery.data;
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;
  const form = useForm<ProfileForm>({
    mode: 'onChange',
    defaultValues: {
      companyName: '',
      showcaseDescription: '',
      description: '',
      phone: '',
      email: '',
      showWhatsapp: false,
      address: '',
    },
  });
  const [draft, setDraft] = useState<string[] | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverError, setCoverError] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoError, setLogoError] = useState('');
  const [showcaseError, setShowcaseError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [hydrated, setHydrated] = useState(false);
  const coverPreviewRef = useRef<string | null>(null);
  const logoPreviewRef = useRef<string | null>(null);
  const saveRef = useRef<() => Promise<void>>(async () => undefined);
  const previousUser = useRef(user?.id);
  const acceptedAt = useRef(0);

  const replacePreview = (
    current: string | null,
    file: File | null,
    setUrl: (value: string | null) => void,
    setFile: (value: File | null) => void,
  ) => {
    if (current) URL.revokeObjectURL(current);
    if (!file) {
      setUrl(null);
      setFile(null);
      return null;
    }
    const url = URL.createObjectURL(file);
    setUrl(url);
    setFile(file);
    return url;
  };

  const clearCover = () => {
    coverPreviewRef.current = replacePreview(coverPreviewRef.current, null, setCoverPreview, setCoverFile);
    setCoverError('');
  };
  const clearLogo = () => {
    logoPreviewRef.current = replacePreview(logoPreviewRef.current, null, setLogoPreview, setLogoFile);
    setLogoError('');
  };

  useEffect(() => () => {
    if (coverPreviewRef.current) URL.revokeObjectURL(coverPreviewRef.current);
    if (logoPreviewRef.current) URL.revokeObjectURL(logoPreviewRef.current);
  }, []);

  useEffect(() => {
    if (previousUser.current === user?.id) return;
    previousUser.current = user?.id;
    acceptedAt.current = profileQuery.dataUpdatedAt;
    setDraft(null);
    clearCover();
    clearLogo();
    setShowcaseError('');
    setPickerOpen(false);
    setConfirm(null);
    setHydrated(false);
    form.reset({
      companyName: '',
      showcaseDescription: '',
      description: '',
      phone: '',
      email: '',
      showWhatsapp: false,
      address: '',
    });
    void qc.cancelQueries({ queryKey: keys.agentMe });
    void qc.cancelQueries({ queryKey: keys.myShowcase });
    qc.removeQueries({ queryKey: keys.agentMe });
    qc.removeQueries({ queryKey: keys.myShowcase });
  }, [user?.id, form, profileQuery.dataUpdatedAt, qc]);

  useEffect(() => {
    if (!profile || profileQuery.dataUpdatedAt <= acceptedAt.current) return;
    if (!form.formState.isDirty) {
      form.reset(valuesFrom(profile));
      void form.trigger();
    }
    setHydrated(true);
  }, [profile, profileQuery.dataUpdatedAt, form]);

  const serverItems = showcaseQuery.data?.items ?? [];
  const serverIds = serverItems.map((item) => item.propertyId);
  const order = draft ?? serverIds;
  const showcaseDirty = draft !== null && !sameOrder(draft, serverIds);
  const profileDirty = form.formState.isDirty;
  const imagePending = Boolean(coverFile || logoFile);
  const hiddenIds = order.filter((id) => {
    const item = serverItems.find((row) => row.propertyId === id);
    return Boolean(item && !item.publiclyVisible);
  });

  const refreshIdentity = (slug: string | undefined, listings: boolean) => {
    void qc.invalidateQueries({ queryKey: keys.agentMe });
    void qc.invalidateQueries({ queryKey: ['public-agents'] });
    if (slug) void qc.invalidateQueries({ queryKey: keys.agent(slug) });
    if (listings) {
      void qc.invalidateQueries({ queryKey: ['properties'] });
      void qc.invalidateQueries({ queryKey: ['property'] });
      void qc.invalidateQueries({ queryKey: ['agent-properties'] });
    }
  };

  const refreshShowcase = (slug: string | undefined) => {
    void qc.invalidateQueries({ queryKey: keys.myShowcase });
    if (slug) {
      void qc.invalidateQueries({ queryKey: keys.agent(slug) });
      void qc.invalidateQueries({ queryKey: ['agent-showcase', slug] });
    }
  };

  const rememberImage = (kind: 'logoUrl' | 'coverUrl', publicUrl: string | null, owner: string | undefined) => {
    if (owner !== userIdRef.current) return;
    const next = ownedAgentFile(publicUrl);
    qc.setQueryData<AgentProfile>(keys.agentMe, (current) =>
      current ? { ...current, [kind]: next } : current,
    );
  };

  const update = useMutation({
    mutationFn: async (values: ProfileForm) => {
      const owner = userIdRef.current;
      const saved = await agentsApi.updateMyAgentProfile(values);
      return { saved, owner };
    },
  });

  const coverUpload = useMutation({
    mutationFn: async (file: File) => {
      const owner = userIdRef.current;
      const saved = await agentsApi.uploadAgentCover(file);
      return { saved, owner };
    },
    onSuccess: ({ saved, owner }) => {
      if (owner !== userIdRef.current) return;
      rememberImage('coverUrl', saved.coverUrl, owner);
      clearCover();
      refreshIdentity(profile?.slug, false);
      toast({ title: 'Kapak fotoğrafı güncellendi.' });
    },
    onError: (error) => setCoverError(showError(error)),
  });

  const coverRemove = useMutation({
    mutationFn: async () => {
      const owner = userIdRef.current;
      const saved = await agentsApi.removeAgentCover();
      return { saved, owner };
    },
    onSuccess: ({ saved, owner }) => {
      if (owner !== userIdRef.current) return;
      rememberImage('coverUrl', saved.coverUrl, owner);
      clearCover();
      setConfirm(null);
      refreshIdentity(profile?.slug, false);
      toast({ title: 'Kapak fotoğrafı güncellendi.' });
    },
    onError: (error) => {
      setCoverError(showError(error));
      setConfirm(null);
    },
  });

  const logoUpload = useMutation({
    mutationFn: async (file: File) => {
      const owner = userIdRef.current;
      const saved = await agentsApi.uploadAgentLogo(file);
      return { saved, owner };
    },
    onSuccess: ({ saved, owner }) => {
      if (owner !== userIdRef.current) return;
      rememberImage('logoUrl', saved.logoUrl, owner);
      clearLogo();
      refreshIdentity(profile?.slug, true);
      toast({ title: 'Firma logosu güncellendi.' });
    },
    onError: (error) => setLogoError(showError(error)),
  });

  const showcaseSave = useMutation({
    mutationFn: async (propertyIds: string[]) => {
      const owner = userIdRef.current;
      const saved = await agentsApi.replaceMyShowcase(propertyIds);
      return { saved, owner };
    },
    onSuccess: ({ saved, owner }) => {
      if (owner !== userIdRef.current) return;
      qc.setQueryData<OwnedShowcaseResponse>(keys.myShowcase, saved);
      setDraft(null);
      setShowcaseError('');
      refreshShowcase(profile?.slug);
      toast({ title: 'Vitrin ilanları güncellendi.' });
    },
    onError: (error) => setShowcaseError(showError(error)),
  });

  const showcaseRemove = useMutation({
    mutationFn: async (propertyId: string) => {
      const owner = userIdRef.current;
      const saved = await agentsApi.removeMyShowcaseProperty(propertyId);
      return { saved, owner, propertyId };
    },
    onSuccess: ({ saved, owner, propertyId }) => {
      if (owner !== userIdRef.current) return;
      qc.setQueryData<OwnedShowcaseResponse>(keys.myShowcase, saved);
      setDraft((current) => current?.filter((id) => id !== propertyId) ?? null);
      setConfirm(null);
      setShowcaseError('');
      refreshShowcase(profile?.slug);
      toast({ title: 'Vitrin ilanı kaldırıldı. Bu silme hemen kaydedildi.' });
    },
    onError: (error) => {
      setShowcaseError(showError(error));
      setConfirm(null);
    },
  });

  const persistProfile = async () => {
    if (update.isPending || profile?.isActive === false) return false;
    let saved = false;
    await form.handleSubmit(async (values) => {
      try {
        const result = await update.mutateAsync(values);
        if (result.owner !== userIdRef.current) return;
        form.reset(valuesFrom(result.saved));
        qc.setQueryData(keys.agentMe, result.saved);
        refreshIdentity(result.saved.slug, true);
        toast({ title: 'Firma bilgileri güncellendi.' });
        saved = true;
      } catch (error) {
        toast({
          variant: 'destructive',
          title: 'Firma bilgileri kaydedilemedi.',
          description: showError(error),
        });
      }
    })();
    return saved;
  };

  const persistShowcase = async () => {
    if (showcaseSave.isPending || profile?.isActive === false) return false;
    if (hiddenIds.length > 0) {
      setShowcaseError('Yayında olmayan seçimler varken vitrin listesi yeniden yazılamaz. Bu ilanları önce kalıcı olarak kaldırın. Kaldırma hemen kaydedilir.');
      return false;
    }
    try {
      await showcaseSave.mutateAsync(order);
      return true;
    } catch {
      return false;
    }
  };

  saveRef.current = async () => {
    if (profileDirty) await persistProfile();
    if (draft !== null && !sameOrder(draft, serverIds)) await persistShowcase();
  };

  const sections = [
    profileDirty ? 'firma bilgileri' : '',
    showcaseDirty ? 'vitrin seçimleri' : '',
  ].filter(Boolean);
  const note = `${sections.length ? `Kaydedilecek bölümler: ${sections.join(' ve ')}.` : ''}${imagePending ? ' Henüz yüklenmemiş kapak veya logo seçimi bu kayıtla yüklenmez.' : ''}`.trim();

  useEffect(() => {
    onGuardChange({
      dirty: profileDirty || showcaseDirty || imagePending,
      action: profileDirty || showcaseDirty
        ? { label: 'Değişiklikleri Kaydet', note, run: () => saveRef.current() }
        : null,
    });
  }, [profileDirty, showcaseDirty, imagePending, note, onGuardChange]);

  const chooseCover = (file: File | undefined) => {
    if (!file || coverUpload.isPending) return;
    const problem = imageProblem(file, 'Kapak fotoğrafı');
    setCoverError(problem);
    if (problem) return;
    coverPreviewRef.current = replacePreview(coverPreviewRef.current, file, setCoverPreview, setCoverFile);
  };

  const chooseLogo = (file: File | undefined) => {
    if (!file || logoUpload.isPending) return;
    const problem = imageProblem(file, 'Firma logosu');
    setLogoError(problem);
    if (problem) return;
    logoPreviewRef.current = replacePreview(logoPreviewRef.current, file, setLogoPreview, setLogoFile);
  };

  const switching = previousUser.current !== user?.id;
  if (profileQuery.isLoading || !profile || switching || !hydrated) {
    if (profileQuery.error && !switching) {
      return <ErrorState retry={() => { void profileQuery.refetch(); }} message={showError(profileQuery.error)} />;
    }
    return <div className="surface p-6"><div className="skeleton h-48" /></div>;
  }

  const suspended = profile.isActive === false;
  const phone = form.watch('phone') ?? '';
  const showWhatsapp = form.watch('showWhatsapp');
  const whatsappReady = whatsappNumber(phone);
  const publicPath = `/emlakci/${profile.slug}`;
  const publicUrl = `${window.location.origin}${publicPath}`;
  const savedCount = serverItems.length;

  const copyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(publicUrl);
      } else {
        const field = document.createElement('textarea');
        field.value = publicUrl;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.left = '-9999px';
        document.body.append(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('copy');
      }
      toast({ title: 'Firma bağlantısı kopyalandı.' });
    } catch {
      toast({ variant: 'destructive', title: 'Bağlantı kopyalanamadı.' });
    }
  };

  return (
    <div className="grid min-w-0 gap-5">
      {suspended && (
        <div role="status" data-testid="text-agent-suspended" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          Emlakçı hesabınız askıya alınmıştır. Profesyonel işlemler geçici olarak kullanılamaz.
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-extrabold">Emlakçı Profilim</h2>
          <p className="mt-1 text-sm text-muted-foreground">Firma bilgilerinizi ve public vitrininizi yönetin.</p>
        </div>
        {profile.isActive ? (
          <a href={publicPath} target="_blank" rel="noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="link-agent-public-profile">
            Firma Sayfamı Gör <ExternalLink size={15} />
          </a>
        ) : (
          <p className="max-w-sm text-sm text-amber-950" data-testid="text-firm-not-public">Firma profiliniz public görünür değil. Firma sayfası bağlantısı kapalı.</p>
        )}
      </div>

      <FirmAppearance
        profile={profile}
        suspended={suspended}
        coverPreview={coverPreview}
        coverFile={coverFile}
        coverError={coverError}
        coverBusy={coverUpload.isPending || coverRemove.isPending}
        logoPreview={logoPreview}
        logoFile={logoFile}
        logoError={logoError}
        logoBusy={logoUpload.isPending}
        onCover={chooseCover}
        onCoverUpload={() => { if (coverFile) coverUpload.mutate(coverFile); }}
        onCoverClear={clearCover}
        onCoverRemove={() => setConfirm({ kind: 'cover' })}
        onLogo={chooseLogo}
        onLogoUpload={() => { if (logoFile) logoUpload.mutate(logoFile); }}
        onLogoClear={clearLogo}
      />

      <form className="grid min-w-0 gap-5" onSubmit={(event) => { event.preventDefault(); if (!profileDirty || suspended) return; void persistProfile(); }}>
        <CompanyFields form={form} suspended={suspended} />
        <ContactFields form={form} suspended={suspended} showWhatsapp={showWhatsapp} whatsappReady={Boolean(whatsappReady)} />
        <AddressFields form={form} profile={profile} suspended={suspended} />
        <ShowcaseManager
          order={order}
          items={serverItems}
          savedCount={savedCount}
          dirty={showcaseDirty}
          hiddenIds={hiddenIds}
          suspended={suspended}
          loading={showcaseQuery.isLoading}
          error={showcaseQuery.error}
          saveError={showcaseError}
          busy={showcaseSave.isPending || showcaseRemove.isPending}
          onRetry={() => { void showcaseQuery.refetch(); }}
          onMove={(id, direction) => {
            const next = [...order];
            const index = next.indexOf(id);
            const target = index + direction;
            if (index < 0 || target < 0 || target >= next.length) return;
            const [row] = next.splice(index, 1);
            next.splice(target, 0, row);
            setDraft(next);
            setShowcaseError('');
          }}
          onRemoveLocal={(id) => {
            setDraft(order.filter((item) => item !== id));
            setShowcaseError('');
          }}
          onRemoveSaved={(id, title) => setConfirm({ kind: 'showcase', id, title })}
          onSave={() => { void persistShowcase(); }}
          onCancel={() => { setDraft(null); setShowcaseError(''); }}
          onOpenPicker={() => setPickerOpen(true)}
        />
        <RegisteredFirm profile={profile} publicUrl={publicUrl} onCopy={() => { void copyLink(); }} />
        <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="agent-save-heading">
          <h3 id="agent-save-heading" className="font-display text-xl font-bold">Firma bilgilerini kaydet</h3>
          <p className="mt-1 text-sm text-muted-foreground">Bu düğme firma adı, açıklamalar, iletişim, WhatsApp tercihi ve açık adresi kaydeder. Kapak, logo ve vitrin ayrı kaydedilir.</p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-6 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60" disabled={!profileDirty || !form.formState.isValid || update.isPending || suspended} data-testid="button-save-agent-profile">
              {update.isPending ? 'Kaydediliyor…' : 'Değişiklikleri Kaydet'}
            </button>
            <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-6 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60" disabled={!profileDirty || update.isPending} data-testid="button-reset-agent-profile" onClick={() => form.reset(valuesFrom(profile))}>
              Vazgeç
            </button>
          </div>
        </section>
      </form>

      {pickerOpen && (
        <ShowcasePicker
          selected={order}
          onClose={() => setPickerOpen(false)}
          onConfirm={(ids) => {
            setDraft([...order, ...ids].slice(0, showcaseCap));
            setShowcaseError('');
            setPickerOpen(false);
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.kind === 'cover' ? 'Kapak fotoğrafı kaldırılsın mı?' : 'Vitrin ilanı kaldırılsın mı?'}
          body={confirm.kind === 'cover'
            ? 'Firma sayfanızdaki kapak fotoğrafı kaldırılacak. Firma logosu değişmez.'
            : `“${confirm.title}” vitrinden kalıcı olarak kaldırılacak. Bu silme hemen kaydedilir.`}
          confirmLabel={confirm.kind === 'cover' ? 'Kapağı kaldır' : 'Vitrinden kaldır'}
          busy={coverRemove.isPending || showcaseRemove.isPending}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            if (confirm.kind === 'cover') coverRemove.mutate();
            else showcaseRemove.mutate(confirm.id);
          }}
        />
      )}
    </div>
  );
}

function FirmAppearance({
  profile,
  suspended,
  coverPreview,
  coverFile,
  coverError,
  coverBusy,
  logoPreview,
  logoFile,
  logoError,
  logoBusy,
  onCover,
  onCoverUpload,
  onCoverClear,
  onCoverRemove,
  onLogo,
  onLogoUpload,
  onLogoClear,
}: {
  profile: AgentProfile;
  suspended: boolean;
  coverPreview: string | null;
  coverFile: File | null;
  coverError: string;
  coverBusy: boolean;
  logoPreview: string | null;
  logoFile: File | null;
  logoError: string;
  logoBusy: boolean;
  onCover: (file: File | undefined) => void;
  onCoverUpload: () => void;
  onCoverClear: () => void;
  onCoverRemove: () => void;
  onLogo: (file: File | undefined) => void;
  onLogoUpload: () => void;
  onLogoClear: () => void;
}) {
  return (
    <section className="surface min-w-0 overflow-hidden" aria-labelledby="agent-appearance-heading">
      <h3 id="agent-appearance-heading" className="sr-only">Firma görünümü</h3>
      <div className="relative z-0 overflow-hidden bg-[#173d32]">
        {coverPreview ? (
          <img src={coverPreview} alt="Kapak fotoğrafı önizlemesi" className="h-36 w-full object-cover sm:h-52 lg:h-[280px]" data-testid="img-agent-cover-preview" />
        ) : (
          <OwnedCover url={profile.coverUrl} name={profile.companyName} />
        )}
        <div className="absolute inset-x-3 top-3 z-10 flex flex-wrap justify-end gap-2">
          <FileButton label={coverBusy ? 'Yükleniyor…' : 'Kapak seç'} accept="image/jpeg,image/png,image/webp" testId="input-agent-cover" disabled={coverBusy || suspended} onFile={onCover} />
          {coverFile && <ActionButton disabled={coverBusy || suspended} onClick={onCoverUpload} testId="button-upload-agent-cover">{coverBusy ? 'Yükleniyor…' : coverError ? 'Tekrar dene' : 'Kapağı yükle'}</ActionButton>}
          {coverFile && <ActionButton disabled={coverBusy} onClick={onCoverClear}>Seçimi iptal et</ActionButton>}
          {profile.coverUrl && !coverFile && <ActionButton disabled={coverBusy || suspended} onClick={onCoverRemove} testId="button-remove-agent-cover">Kapağı kaldır</ActionButton>}
        </div>
      </div>
      <div className="relative z-10 px-4 pb-5 sm:px-6">
        <div className="relative z-10 -mt-10 grid h-24 w-24 place-items-center overflow-hidden rounded-2xl border-4 border-white bg-[#f7f4ec] text-xl font-bold text-[#245c52] shadow-[0_8px_18px_rgba(23,61,50,.16)] lg:-mt-16 lg:h-[132px] lg:w-[132px] lg:text-3xl">
          {logoPreview ? (
            <img src={logoPreview} alt="Firma logosu önizlemesi" className="h-full w-full object-contain p-2" data-testid="img-agent-logo-preview" />
          ) : (
            <OwnedLogo url={profile.logoUrl} name={profile.companyName} />
          )}
        </div>
        <div className="mt-3 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="break-words font-display text-2xl font-bold [overflow-wrap:anywhere]">{profile.companyName}</p>
            <p className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${profile.isActive ? 'bg-secondary text-primary' : 'bg-amber-50 text-amber-950'}`} data-testid="badge-agent-profile-status">{profile.isActive ? 'Aktif' : 'Askıya Alındı'}</p>
            <p className="mt-2 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">{profile.district}, {profile.city}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <FileButton label={logoBusy ? 'Yükleniyor…' : 'Logo seç'} accept="image/jpeg,image/png,image/webp" testId="input-agent-logo" disabled={logoBusy || suspended} onFile={onLogo} />
            {logoFile && <ActionButton disabled={logoBusy || suspended} onClick={onLogoUpload} testId="button-upload-agent-logo">{logoBusy ? 'Yükleniyor…' : logoError ? 'Tekrar dene' : 'Logoyu yükle'}</ActionButton>}
            {logoFile && <ActionButton disabled={logoBusy} onClick={onLogoClear}>Seçimi iptal et</ActionButton>}
          </div>
        </div>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">Kapak ve logo, yüklemeyi onayladığınız anda kaydedilir. Kapak için JPEG, PNG veya WebP ve en fazla 5 MB. Önerilen oran 16:5, önerilen çözünürlük 1600 × 500 px; bu bir zorunlu minimum değildir. Logo için ayrı kural da JPEG, PNG veya WebP ve en fazla 5 MB. Logo yeni bir dosyayla değiştirilir.</p>
        {coverPreview && <p className="mt-2 text-xs font-semibold text-primary">Önizleme henüz yüklenmedi. Public firma sayfasında kapak bu çerçevede kırpılır.</p>}
        {coverError && <p role="alert" className="mt-2 text-sm text-destructive" data-testid="text-agent-cover-error">{coverError}</p>}
        {logoError && <p role="alert" className="mt-2 text-sm text-destructive" data-testid="text-agent-logo-error">{logoError}</p>}
      </div>
    </section>
  );
}

function OwnedCover({ url, name }: { url: string | null; name: string }) {
  const image = useOwnedImage(url);
  if (image.src && !image.failed) {
    return <img src={image.src} alt={`${name} kapak fotoğrafı`} onError={image.fail} className="h-36 w-full object-cover sm:h-52 lg:h-[280px]" data-testid="img-agent-cover" />;
  }
  return (
    <div className="flex h-36 w-full items-center justify-center bg-[linear-gradient(135deg,#173d32_0%,#245c52_58%,#315f50_100%)] text-[#f0cf9c]/80 sm:h-52 lg:h-[280px]" role="img" aria-label={image.loading ? 'Kapak fotoğrafı yükleniyor' : 'Firma kapak fotoğrafı yok'}>
      <Building2 size={36} strokeWidth={1.2} />
    </div>
  );
}

function OwnedLogo({ url, name }: { url: string | null; name: string }) {
  const image = useOwnedImage(url);
  if (image.src && !image.failed) {
    return <img src={image.src} alt={`${name} logosu`} onError={image.fail} className="h-full w-full object-contain p-2" data-testid="img-agent-logo" />;
  }
  return <span role="img" aria-label={image.loading ? 'Logo yükleniyor' : 'Firma logosu yok'}>{initials(name)}</span>;
}

function CompanyFields({ form, suspended }: { form: ReturnType<typeof useForm<ProfileForm>>; suspended: boolean }) {
  const showcase = form.watch('showcaseDescription') ?? '';
  const description = form.watch('description') ?? '';
  const showcaseId = useId();
  const descriptionId = useId();
  return (
    <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="agent-company-heading">
      <h3 id="agent-company-heading" className="font-display text-xl font-bold">Firma bilgileri</h3>
      <div className="mt-5 grid gap-4">
        <Field label="Firma adı" required error={form.formState.errors.companyName?.message}>
          <input id="agent-company-name" className={`${inputClass} min-w-0`} disabled={suspended} aria-invalid={Boolean(form.formState.errors.companyName)} data-testid="input-agent-companyName" {...form.register('companyName', { required: 'Firma adı zorunludur.', minLength: { value: 2, message: 'Firma adı en az 2 karakter olmalıdır.' }, maxLength: { value: 120, message: 'Firma adı en fazla 120 karakter olabilir.' } })} />
        </Field>
        <Field label="Kısa vitrin açıklaması" error={form.formState.errors.showcaseDescription?.message} hint="Bu açıklama Emlakçılar listesinde ve firma sayfanızın üst bölümünde gösterilir.">
          <textarea id={showcaseId} className={`${inputClass} h-20 min-w-0 py-3`} maxLength={180} disabled={suspended} aria-invalid={Boolean(form.formState.errors.showcaseDescription)} data-testid="input-agent-showcase-description" {...form.register('showcaseDescription', { maxLength: { value: 180, message: 'Kısa açıklama en fazla 180 karakter olabilir.' } })} />
          <span className="text-xs font-normal text-muted-foreground" data-testid="count-showcase-description">{showcase.length}/180</span>
        </Field>
        <Field label="Detaylı firma açıklaması" error={form.formState.errors.description?.message} hint="Bu metin firma sayfanızın Hakkımızda sekmesinde gösterilir.">
          <textarea id={descriptionId} className={`${inputClass} h-36 min-w-0 py-3`} maxLength={2000} disabled={suspended} aria-invalid={Boolean(form.formState.errors.description)} data-testid="input-agent-description" {...form.register('description', { maxLength: { value: 2000, message: 'Açıklama en fazla 2000 karakter olabilir.' } })} />
          <span className="text-xs font-normal text-muted-foreground" data-testid="count-agent-description">{description.length}/2000</span>
        </Field>
      </div>
    </section>
  );
}

function ContactFields({
  form,
  suspended,
  showWhatsapp,
  whatsappReady,
}: {
  form: ReturnType<typeof useForm<ProfileForm>>;
  suspended: boolean;
  showWhatsapp: boolean;
  whatsappReady: boolean;
}) {
  const phoneId = useId();
  const emailId = useId();
  return (
    <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="agent-contact-heading">
      <h3 id="agent-contact-heading" className="font-display text-xl font-bold">İletişim bilgileri</h3>
      <p className="mt-1 text-sm text-muted-foreground">Bu alanlar firma sayfasının iletişim bilgileridir. Hesap e-postanız otomatik yazılmaz.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Firma telefonu" required error={form.formState.errors.phone?.message}>
          <input id={phoneId} type="tel" className={`${inputClass} min-w-0`} disabled={suspended} aria-invalid={Boolean(form.formState.errors.phone)} data-testid="input-agent-phone" {...form.register('phone', { required: 'Telefon zorunludur.', minLength: { value: 7, message: 'Telefon en az 7 karakter olmalıdır.' }, maxLength: { value: 32, message: 'Telefon en fazla 32 karakter olabilir.' } })} />
        </Field>
        <Field label="Firma e-posta adresi" required error={form.formState.errors.email?.message}>
          <input id={emailId} type="email" className={`${inputClass} min-w-0`} disabled={suspended} aria-invalid={Boolean(form.formState.errors.email)} data-testid="input-agent-email" {...form.register('email', { required: 'E-posta zorunludur.', maxLength: { value: 254, message: 'E-posta en fazla 254 karakter olabilir.' }, validate: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) || 'Geçerli bir e-posta adresi girin.' })} />
        </Field>
      </div>
      <div className="mt-4 flex min-w-0 items-start gap-3">
        <Switch id="agent-show-whatsapp" checked={showWhatsapp} disabled={suspended} data-testid="switch-agent-whatsapp" onCheckedChange={(checked) => form.setValue('showWhatsapp', checked, { shouldDirty: true, shouldValidate: true })} />
        <label htmlFor="agent-show-whatsapp" className="min-w-0 text-sm">
          <span className="font-semibold">WhatsApp iletişim tercihi</span>
          <span className="mt-1 block text-muted-foreground">Geçerli bir cep telefonu numaranız varsa firma sayfanızda WhatsApp iletişim butonu gösterilir.</span>
        </label>
      </div>
      <p className="mt-3 text-sm text-muted-foreground" data-testid="text-whatsapp-preview">
        {showWhatsapp && whatsappReady && 'Firma sayfanızda WhatsApp butonu gösterilir.'}
        {showWhatsapp && !whatsappReady && 'Geçerli bir cep telefonu olmadığı için WhatsApp butonu public sayfada görünmez.'}
        {!showWhatsapp && 'WhatsApp butonu kapalı.'}
      </p>
    </section>
  );
}

function AddressFields({ form, profile, suspended }: { form: ReturnType<typeof useForm<ProfileForm>>; profile: AgentProfile; suspended: boolean }) {
  return (
    <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="agent-address-heading">
      <h3 id="agent-address-heading" className="font-display text-xl font-bold">Adres bilgileri</h3>
      <p className="mt-1 text-sm text-muted-foreground">Şehir ve ilçe başvuru sırasında belirlenir. Açık adres public firma sayfasında gösterilir.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <LockedField label="Şehir" value={profile.city} />
        <LockedField label="İlçe" value={profile.district} />
        <div className="sm:col-span-2">
          <Field label="Firma açık adresi" required error={form.formState.errors.address?.message} hint="Bu adres public firma sayfanızda gösterilir.">
            <input className={`${inputClass} min-w-0`} disabled={suspended} aria-invalid={Boolean(form.formState.errors.address)} data-testid="input-agent-address" {...form.register('address', { required: 'Açık adres zorunludur.', minLength: { value: 5, message: 'Açık adres en az 5 karakter olmalıdır.' }, maxLength: { value: 300, message: 'Açık adres en fazla 300 karakter olabilir.' } })} />
          </Field>
        </div>
      </div>
    </section>
  );
}

function ShowcaseManager({
  order,
  items,
  savedCount,
  dirty,
  hiddenIds,
  suspended,
  loading,
  error,
  saveError,
  busy,
  onRetry,
  onMove,
  onRemoveLocal,
  onRemoveSaved,
  onSave,
  onCancel,
  onOpenPicker,
}: {
  order: string[];
  items: OwnedShowcaseItem[];
  savedCount: number;
  dirty: boolean;
  hiddenIds: string[];
  suspended: boolean;
  loading: boolean;
  error: unknown;
  saveError: string;
  busy: boolean;
  onRetry: () => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onRemoveLocal: (id: string) => void;
  onRemoveSaved: (id: string, title: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onOpenPicker: () => void;
}) {
  const details = useQueries({
    queries: order.map((id) => ({
      queryKey: keys.myProperty(id),
      queryFn: () => propertiesApi.getMyProperty(id),
      retry: false,
      enabled: Boolean(id),
    })),
  });
  const byId = new Map(items.map((item) => [item.propertyId, item]));
  return (
    <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="agent-showcase-heading">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 id="agent-showcase-heading" className="font-display text-xl font-bold">Öne çıkan ilanlar</h3>
          <p className="mt-1 text-sm text-muted-foreground">Seçim ve sıra Vitrini Kaydet ile yazılır. Yayında olmayan eski seçim buradan kalıcı olarak kaldırılır.</p>
        </div>
        <p className="shrink-0 text-sm font-bold text-primary" data-testid="text-showcase-count">{savedCount} / {showcaseCap}</p>
      </div>
      {loading && <div className="skeleton mt-4 h-16" />}
      {error != null && <div className="mt-4"><ErrorState retry={onRetry} message={showError(error)} /></div>}
      {!loading && order.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Vitrinde kayıtlı ilan yok. İlan seçmek zorunlu değildir.</p>}
      {hiddenIds.length > 0 && <p className="mt-4 text-sm text-amber-950">Yayında olmayan bir seçim duruyor. Vitrin sırasını kaydetmek bu ilanı sessizce silemez. Önce kalıcı olarak kaldırın.</p>}
      <ul className="mt-4 grid gap-3">
        {order.map((id, index) => {
          const item = byId.get(id);
          const detail = details[index];
          const missing = Boolean(detail?.error && detail.error instanceof ApiRequestError && detail.error.status === 404);
          const cover = detail?.data?.images?.find((image) => image.isCover)?.url ?? detail?.data?.images?.[0]?.url ?? null;
          const title = item?.title || detail?.data?.title || 'İlan';
          const hidden = Boolean(item && !item.publiclyVisible);
          return (
            <li key={id} className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-2" data-testid={`row-showcase-${id}`}>
              <ListingCover url={cover} title={title} className="h-14 w-20 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-bold [overflow-wrap:anywhere]">{title}</p>
                <p className="text-xs font-semibold text-primary">{detail?.data ? money(detail.data.price) : '—'}</p>
                <p className="mt-1 text-xs text-muted-foreground">{item ? selectionLabel(item, missing) : unsavedSelectionLabel(detail?.data?.status, missing, Boolean(detail?.isLoading || detail?.isFetching))}</p>
                {hidden && <p className="mt-1 text-xs text-amber-950">Bu ilan şu anda public vitrininizde gösterilmiyor.</p>}
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <IconButton label="Yukarı taşı" disabled={busy || suspended || index === 0} onClick={() => onMove(id, -1)}><ArrowUp size={15} /></IconButton>
                <IconButton label="Aşağı taşı" disabled={busy || suspended || index === order.length - 1} onClick={() => onMove(id, 1)}><ArrowDown size={15} /></IconButton>
              </div>
              {hidden ? (
                <button type="button" className="shrink-0 rounded-lg px-2 py-2 text-xs font-semibold text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" disabled={busy || suspended} onClick={() => onRemoveSaved(id, title)}>Kalıcı olarak kaldır</button>
              ) : (
                <button type="button" className="shrink-0 rounded-lg px-2 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" disabled={busy || suspended} onClick={() => onRemoveLocal(id)}>Vitrinden çıkar</button>
              )}
            </li>
          );
        })}
      </ul>
      {saveError && <p role="alert" className="mt-3 text-sm text-destructive">{saveError}</p>}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60" disabled={suspended || order.length >= showcaseCap} data-testid="button-add-showcase" onClick={onOpenPicker}>Vitrine ilan ekle</button>
        <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60" disabled={!dirty || busy || suspended || hiddenIds.length > 0} data-testid="button-save-showcase" onClick={onSave}>{busy ? 'Kaydediliyor…' : 'Vitrini Kaydet'}</button>
        <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60" disabled={!dirty || busy} data-testid="button-reset-showcase" onClick={onCancel}>Vazgeç</button>
      </div>
    </section>
  );
}

export type ShowcasePickerItem = { id: string; title: string; cover: string | null; price?: string; meta: string };
export type ShowcasePickerList = {
  isLoading: boolean;
  error: unknown;
  refetch: () => unknown;
  data?: { items: ShowcasePickerItem[]; page: number; limit: number; total: number };
};

function ShowcasePicker({
  selected,
  onClose,
  onConfirm,
}: {
  selected: string[];
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [listingType, setListingType] = useState<'' | ListingType>('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => { setDebounced(search); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const list = useMineProperties({
    publiclyVisible: 'true',
    search: debounced || undefined,
    listingType: listingType || undefined,
    page,
    limit: 8,
    sort: 'newest',
  });
  const mapped: ShowcasePickerList = {
    isLoading: list.isLoading,
    error: list.error,
    refetch: list.refetch,
    data: list.data && {
      ...list.data,
      items: list.data.items.map((property: AgentPropertyListItem) => ({
        id: property.id,
        title: property.title,
        cover: property.coverImageUrl,
        price: money(property.price),
        meta: `${[property.district, property.city].filter(Boolean).join(', ')} · ${labels[property.listingType]}`,
      })),
    },
  };
  return (
    <ShowcasePickerDialog
      title="Vitrine ilan ekle"
      cap={showcaseCap}
      selected={selected}
      search={search}
      onSearch={setSearch}
      searchLabel="İlan başlığı"
      filter={
        <select className={inputClass} aria-label="Satılık veya kiralık" value={listingType} onChange={(event) => { setListingType(event.target.value as '' | ListingType); setPage(1); }}>
          <option value="">Tümü</option>
          <option value="SALE">Satılık</option>
          <option value="RENT">Kiralık</option>
        </select>
      }
      list={mapped}
      onPage={setPage}
      emptyText="Public vitrine eklenebilecek ilan bulunamadı."
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

/** Shared showcase selection modal (agent and developer profiles). */
export function ShowcasePickerDialog({
  title,
  cap,
  selected,
  search,
  onSearch,
  searchLabel,
  filter,
  list,
  onPage,
  emptyText,
  onClose,
  onConfirm,
}: {
  title: string;
  cap: number;
  selected: string[];
  search: string;
  onSearch: (value: string) => void;
  searchLabel: string;
  filter?: ReactNode;
  list: ShowcasePickerList;
  onPage: (page: number) => void;
  emptyText: string;
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pending, setPending] = useState<string[]>([]);
  const titleId = useId();
  const room = cap - selected.length - pending.length;
  useEffect(() => {
    const node = dialogRef.current;
    const previous = document.activeElement;
    node?.querySelector<HTMLElement>('input')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])')];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const toggle = (id: string) => {
    if (selected.includes(id)) return;
    setPending((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (selected.length + current.length >= cap) return current;
      return [...current, id];
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-end bg-black/40 p-0 sm:place-items-center sm:p-4" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[100dvh] w-full min-w-0 flex-col overflow-hidden rounded-t-2xl bg-background sm:max-h-[85vh] sm:max-w-2xl sm:rounded-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4">
          <div className="min-w-0">
            <h3 id={titleId} className="font-display text-lg font-bold">{title}</h3>
            <p className="mt-1 text-sm text-muted-foreground" data-testid="text-showcase-room">Kalan seçim hakkı: {Math.max(room, 0)}</p>
          </div>
          <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label="Kapat" onClick={onClose}><X size={18} /></button>
        </div>
        <div className={`grid gap-3 border-b border-border px-4 py-3 ${filter ? 'sm:grid-cols-[minmax(0,1fr)_160px]' : ''}`}>
          <input className={inputClass} value={search} aria-label={searchLabel} placeholder={searchLabel} data-testid="input-showcase-search" onChange={(event) => onSearch(event.target.value)} />
          {filter}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {list.isLoading && <div className="skeleton h-24" />}
          {list.error != null && <ErrorState retry={() => { void list.refetch(); }} message={showError(list.error)} />}
          {list.data && list.data.items.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>}
          <ul className="grid gap-2">
            {list.data?.items.map((item) => {
              const chosen = selected.includes(item.id);
              const marked = pending.includes(item.id);
              const disabled = chosen || (!marked && room <= 0);
              return (
                <li key={item.id}>
                  <label className={`flex min-w-0 items-center gap-3 rounded-xl border border-border p-2 ${disabled && !chosen ? 'opacity-60' : ''}`}>
                    <input type="checkbox" className="h-4 w-4 shrink-0" checked={chosen || marked} disabled={disabled} aria-label={`${item.title} seç`} onChange={() => toggle(item.id)} />
                    <ListingCover url={item.cover} title={item.title} className="h-14 w-20 shrink-0 rounded-lg" />
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-bold [overflow-wrap:anywhere]">{item.title}</span>
                      {item.price && <span className="block text-xs font-semibold text-primary">{item.price}</span>}
                      <span className="block break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.meta}</span>
                      {chosen && <span className="block text-xs text-muted-foreground">Vitrinde</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {list.data && <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onChange={onPage} />}
        </div>
        <div className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:flex-row sm:justify-end">
          <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={onClose}>İptal</button>
          <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-60" disabled={pending.length === 0} data-testid="button-confirm-showcase" onClick={() => onConfirm(pending)}>Seçimi ekle</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function RegisteredFirm({ profile, publicUrl, onCopy }: { profile: AgentProfile; publicUrl: string; onCopy: () => void }) {
  return (
    <section className="surface min-w-0 p-5 sm:p-6" aria-labelledby="agent-registered-heading">
      <h3 id="agent-registered-heading" className="font-display text-xl font-bold">Kayıtlı firma bilgileri</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <LockedField label="Vergi numarası" value={profile.taxNumber} />
        <LockedField label="Profil slug" value={profile.slug} />
      </div>
      <div className="mt-4 min-w-0">
        <p className="text-sm font-semibold">Public firma bağlantısı</p>
        {profile.isActive ? (
          <div className="mt-2 flex min-w-0 flex-col gap-2 sm:flex-row">
            <p className="min-w-0 flex-1 break-words rounded-xl border border-border bg-muted px-3 py-3 text-sm [overflow-wrap:anywhere]" data-testid="text-agent-public-url">{publicUrl}</p>
            <a href={`/emlakci/${profile.slug}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold">Aç</a>
            <button type="button" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="button-copy-firm-link" onClick={onCopy}><Copy size={15} /> Kopyala</button>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Firma public görünür olmadığı için bağlantı aktif değildir.</p>
        )}
      </div>
    </section>
  );
}

function LockedField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-sm font-semibold">{label} <Lock size={13} aria-hidden="true" /></p>
      <p className="mt-1.5 min-h-11 break-words rounded-xl border border-border bg-muted px-3.5 py-3 text-sm [overflow-wrap:anywhere]" aria-readonly="true">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">Bu bilgi bu ekrandan değiştirilemez.</p>
    </div>
  );
}

function Field({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
      <span>{label}{required ? ' *' : ''}</span>
      {children}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
      <span className="min-h-4 text-xs text-destructive" role={error ? 'alert' : undefined}>{error}</span>
    </label>
  );
}

function FileButton({
  label,
  accept,
  testId,
  disabled,
  onFile,
}: {
  label: string;
  accept: string;
  testId: string;
  disabled: boolean;
  onFile: (file: File | undefined) => void;
}) {
  return (
    <label className={`inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl bg-white/95 px-3 text-xs font-semibold text-[#173d32] shadow-sm focus-within:ring-2 focus-within:ring-primary ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
      {label}
      <input className="sr-only" type="file" accept={accept} disabled={disabled} aria-label={label} data-testid={testId} onChange={(event) => { onFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
    </label>
  );
}

function ActionButton({ children, disabled, onClick, testId }: { children: ReactNode; disabled?: boolean; onClick: () => void; testId?: string }) {
  return <button type="button" className="inline-flex min-h-10 items-center justify-center rounded-xl bg-white/95 px-3 text-xs font-semibold text-[#173d32] shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60" disabled={disabled} data-testid={testId} onClick={onClick}>{children}</button>;
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="grid h-8 w-8 place-items-center rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40" aria-label={label} disabled={disabled} onClick={onClick}>{children}</button>;
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  onClose,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = ref.current;
    node?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/40 p-4">
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-md rounded-2xl bg-background p-5">
        <h3 id={titleId} className="font-display text-lg font-bold">{title}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{body}</p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold" disabled={busy} onClick={onClose}>Vazgeç</button>
          <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-60" disabled={busy} onClick={onConfirm}>{busy ? 'İşleniyor…' : confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
