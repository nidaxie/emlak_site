import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import {
  Building2,
  CalendarRange,
  ClipboardList,
  Home,
  ScrollText,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import {
  ChartFrame,
  ChartMessage,
  MetricCard,
  RegistrationChart,
} from '@/components/admin/admin-charts';
import {
  actorName,
  actorRole,
  auditActionCopy,
  auditActions,
  auditEntityLabel,
  auditModuleLabel,
  changeLabel,
  changeValue,
  documentLabel,
  isAuditAction,
  isAuditModule,
  isAuditUuid,
  managementHref,
  targetName,
} from '@/components/admin/audit-labels';
import { adminPalette } from '@/components/admin/palette';
import {
  customRange,
  formatUtcBucket,
  listDateOrder,
  presetRange,
} from '@/components/admin/utc-range';
import { EmptyState, ErrorState, inputClass, Pagination } from '@/components/market-ui';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  useAdminAudit,
  useAdminAuditEntry,
  useAdminAuditSummary,
} from '@/hooks/use-api';
import { ApiRequestError } from '@/lib/api-client';
import type { AdminAuditEntry } from '@/types/api';

const countFormat = new Intl.NumberFormat('tr-TR');

function showError(error: unknown) {
  if (error instanceof TypeError) {
    return 'API sunucusuna bağlanılamadı. Sunucu adresini, durumunu ve CORS ayarlarını kontrol edin.';
  }

  if (error instanceof ApiRequestError) {
    return error.message;
  }

  return 'Bir sorun oluştu. Lütfen tekrar deneyin.';
}

function readPage(params: URLSearchParams) {
  return Math.max(1, Number(params.get('page') ?? '1') || 1);
}

export function AdminAuditPanel() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const [searchInput, setSearchInput] = useState(params.get('search') ?? '');
  const [actorInput, setActorInput] = useState(params.get('actorUserId') ?? '');
  const [entityInput, setEntityInput] = useState(params.get('entityId') ?? '');
  const [preset, setPreset] = useState<'7' | '30' | '90' | '12' | 'custom'>('30');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchText = (params.get('search') ?? '').trim();
  const moduleValue = params.get('module') ?? '';
  const actionValue = params.get('action') ?? '';
  const actorValue = (params.get('actorUserId') ?? '').trim();
  const entityType = params.get('entityType') ?? '';
  const entityId = (params.get('entityId') ?? '').trim();
  const createdFrom = params.get('createdFrom') ?? '';
  const createdTo = params.get('createdTo') ?? '';
  const includeRelated = params.get('includeRelated') === 'true';
  const page = readPage(params);
  const dateWarning = listDateOrder(createdFrom, createdTo);
  const actorReady = actorValue.length === 0 || isAuditUuid(actorValue);
  const entityReady = entityId.length === 0 || isAuditUuid(entityId);
  const listEnabled = !dateWarning && actorReady && entityReady;
  const relatedReady = includeRelated
    && (entityType === 'PROPERTY' || entityType === 'AGENT_APPLICATION')
    && isAuditUuid(entityId);
  const cards = useAdminAuditSummary({});
  const range = useMemo(() => {
    if (preset === 'custom') {
      const custom = customRange(customFrom, customTo);
      return custom.ok ? custom.range : null;
    }

    return presetRange(preset);
  }, [preset, customFrom, customTo]);
  const customAttempt = preset === 'custom' ? customRange(customFrom, customTo) : null;
  const customMessage = customAttempt && !customAttempt.ok ? customAttempt.message : '';
  const series = useAdminAuditSummary(
    range
      ? { createdFrom: range.from, createdTo: range.to, bucket: range.bucket }
      : {},
    Boolean(range),
  );
  const list = useAdminAudit(
    {
      page,
      limit: 20,
      ...(searchText ? { search: searchText.slice(0, 120) } : {}),
      ...(isAuditModule(moduleValue) ? { module: moduleValue } : {}),
      ...(isAuditAction(actionValue) ? { action: actionValue } : {}),
      ...(isAuditUuid(actorValue) ? { actorUserId: actorValue } : {}),
      ...(entityType && entityType.length <= 80 ? { entityType } : {}),
      ...(isAuditUuid(entityId) ? { entityId } : {}),
      ...(relatedReady ? { includeRelated: true } : {}),
      ...(!dateWarning && createdFrom ? { createdFrom } : {}),
      ...(!dateWarning && createdTo ? { createdTo } : {}),
    },
    listEnabled,
  );

  useEffect(() => {
    setSearchInput(params.get('search') ?? '');
    setActorInput(params.get('actorUserId') ?? '');
    setEntityInput(params.get('entityId') ?? '');
  }, [params]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = (params.get('search') ?? '').trim();
      const nextValue = searchInput.trim().slice(0, 120);

      if (nextValue === current) {
        return;
      }

      replace(search, navigate, (next) => {
        if (nextValue) {
          next.set('search', nextValue);
        } else {
          next.delete('search');
        }

        next.delete('page');
      });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [searchInput, params, search, navigate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = (params.get('actorUserId') ?? '').trim();
      const nextValue = actorInput.trim();

      if (nextValue === current) {
        return;
      }

      replace(search, navigate, (next) => {
        if (nextValue) {
          next.set('actorUserId', nextValue);
        } else {
          next.delete('actorUserId');
        }

        next.delete('page');
      });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [actorInput, params, search, navigate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = (params.get('entityId') ?? '').trim();
      const nextValue = entityInput.trim();

      if (nextValue === current) {
        return;
      }

      replace(search, navigate, (next) => {
        if (nextValue) {
          next.set('entityId', nextValue);
        } else {
          next.delete('entityId');
          next.delete('includeRelated');
        }

        next.delete('page');
      });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [entityInput, params, search, navigate]);

  const setParam = (key: string, value: string) => {
    if (key === 'search') {
      setSearchInput(value);
    }

    if (key === 'actorUserId') {
      setActorInput(value);
    }

    if (key === 'entityId') {
      setEntityInput(value);
    }

    replace(search, navigate, (next) => {
      if (value) {
        next.set(key, value);
      } else {
        next.delete(key);
      }

      if (key === 'entityType' && value !== 'PROPERTY' && value !== 'AGENT_APPLICATION') {
        next.delete('includeRelated');
      }

      if (key !== 'page') {
        next.delete('page');
      }
    });
  };

  const clearFilters = () => {
    setSearchInput('');
    setActorInput('');
    setEntityInput('');
    navigate('/admin/audit-logs', { replace: true });
  };

  const chips = [
    searchText ? { key: 'search', label: `Arama: ${searchText}` } : null,
    isAuditModule(moduleValue) ? { key: 'module', label: `Modül: ${auditModuleLabel(moduleValue)}` } : null,
    isAuditAction(actionValue) ? { key: 'action', label: `İşlem: ${auditActionCopy(actionValue).label}` } : null,
    actorValue ? { key: 'actorUserId', label: 'İşlemi yapan kişi' } : null,
    entityType ? { key: 'entityType', label: `Kayıt türü: ${auditEntityLabel(entityType)}` } : null,
    entityId ? { key: 'entityId', label: 'Hedef kayıt' } : null,
    createdFrom ? { key: 'createdFrom', label: `Başlangıç: ${createdFrom}` } : null,
    createdTo ? { key: 'createdTo', label: `Bitiş: ${createdTo}` } : null,
    relatedReady ? { key: 'includeRelated', label: 'İlişkili kayıtlar' } : null,
  ].filter((chip): chip is { key: string; label: string } => Boolean(chip));

  return (
    <div className="grid min-w-0 gap-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">İzlenebilirlik</p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-[#1F2933]">İşlem kayıtları</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[#4B5563]">
          Yönetim işlemleri salt okunurdur. Kartlardaki sayılar kullanıcı veya ilan sayısı değildir.
        </p>
      </header>
      <AuditCards query={cards} />
      <AuditChart
        preset={preset}
        customFrom={customFrom}
        customTo={customTo}
        customMessage={customMessage}
        rangeLabel={range?.label ?? ''}
        series={series}
        onPreset={setPreset}
        onCustomFrom={setCustomFrom}
        onCustomTo={setCustomTo}
      />
      <section className="surface grid min-w-0 gap-3 p-4" aria-label="İşlem filtreleri">
        <label className="relative grid gap-1.5 text-sm font-semibold">
          Genel arama
          <Search className="pointer-events-none absolute bottom-3 left-3 text-[#4B5563]" size={16} aria-hidden />
          <input
            className={`${inputClass} pl-9`}
            value={searchInput}
            maxLength={120}
            placeholder="Ad, firma, ilan, gerekçe"
            aria-label="Genel arama"
            data-testid="input-admin-audit-search"
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <FilterSelect
            label="Modül"
            value={isAuditModule(moduleValue) ? moduleValue : ''}
            onChange={(value) => setParam('module', value)}
            options={[
              ['USER', 'Kullanıcı'],
              ['AGENT', 'Emlakçı ve başvuru'],
              ['PROPERTY', 'İlan'],
            ]}
            testId="select-admin-audit-module"
          />
          <FilterSelect
            label="İşlem türü"
            value={isAuditAction(actionValue) ? actionValue : ''}
            onChange={(value) => setParam('action', value)}
            options={auditActions.map((action) => [action, auditActionCopy(action).label])}
            testId="select-admin-audit-action"
          />
          <FilterSelect
            label="Hedef kayıt türü"
            value={entityType}
            onChange={(value) => setParam('entityType', value)}
            options={[
              ['USER', 'Kullanıcı'],
              ['AGENT_PROFILE', 'Emlakçı'],
              ['AGENT_APPLICATION', 'Başvuru'],
              ['AGENT_APPLICATION_DOCUMENT', 'Belge'],
              ['PROPERTY', 'İlan'],
              ['PROPERTY_IMAGE', 'İlan görseli'],
            ]}
            testId="select-admin-audit-entityType"
          />
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
            İşlemi yapan kişi
            <input
              className={inputClass}
              value={actorInput}
              placeholder="Kullanıcı UUID"
              aria-label="İşlemi yapan kişi"
              data-testid="input-admin-audit-actor"
              onChange={(event) => setActorInput(event.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
            Hedef kayıt kimliği
            <input
              className={inputClass}
              value={entityInput}
              placeholder="Kayıt UUID"
              aria-label="Hedef kayıt kimliği"
              data-testid="input-admin-audit-entityId"
              onChange={(event) => setEntityInput(event.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
              Başlangıç
              <input className={inputClass} type="date" aria-label="İşlem başlangıcı" value={createdFrom} onChange={(event) => setParam('createdFrom', event.target.value)} />
            </label>
            <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
              Bitiş
              <input className={inputClass} type="date" aria-label="İşlem bitişi" value={createdTo} onChange={(event) => setParam('createdTo', event.target.value)} />
            </label>
          </div>
        </div>
        {actorValue && !actorReady && <p className="text-xs text-[#4B5563]">İşlemi yapan kişi filtresi yalnızca geçerli bir UUID olduğunda uygulanır.</p>}
        {entityId && !entityReady && <p className="text-xs text-[#4B5563]">Hedef kayıt filtresi yalnızca geçerli bir UUID olduğunda uygulanır.</p>}
        {dateWarning && <p role="alert" className="text-sm text-destructive">{dateWarning}</p>}
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#f4f3ed] px-3 py-1 text-xs font-semibold text-[#1F2933]"
                onClick={() => setParam(chip.key, '')}
              >
                <span className="truncate">{chip.label}</span>
                <X size={12} aria-hidden />
                <span className="sr-only">Filtreyi kaldır</span>
              </button>
            ))}
            <button type="button" className="text-xs font-bold text-primary" onClick={clearFilters}>Filtreleri temizle</button>
          </div>
        )}
      </section>
      {dateWarning || !actorReady || !entityReady ? null : list.isLoading ? (
        <div className="surface p-6"><div className="skeleton h-48" /></div>
      ) : list.isError ? (
        <ErrorState retry={() => list.refetch()} message={showError(list.error)} />
      ) : list.data && list.data.items.length > 0 ? (
        <>
          <div className="surface min-w-0 overflow-x-auto">
            <table className="data-table min-w-[760px]">
              <thead>
                <tr>
                  <th>İşlem türü</th>
                  <th>İşlemi yapan kişi</th>
                  <th>Etkilenen kayıt</th>
                  <th>Modül</th>
                  <th>İşlem gerekçesi</th>
                  <th>Tarih ve saat</th>
                  <th>Detay</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((entry) => (
                  <AuditRow key={entry.id} entry={entry} onOpen={setSelectedId} />
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={list.data.page}
            limit={list.data.limit}
            total={list.data.total}
            onChange={(nextPage) => setParam('page', nextPage <= 1 ? '' : String(nextPage))}
          />
        </>
      ) : list.data ? (
        <EmptyState title="İşlem kaydı yok" text="Bu filtreye uyan kayıt bulunmuyor." />
      ) : null}
      <AuditDetailSheet id={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}

function replace(
  search: string,
  navigate: (path: string, options?: { replace?: boolean }) => void,
  mutate: (next: URLSearchParams) => void,
) {
  const next = new URLSearchParams(search);
  mutate(next);
  const query = next.toString();
  navigate(query ? `/admin/audit-logs?${query}` : '/admin/audit-logs', { replace: true });
}

function AuditCards({
  query,
}: {
  query: ReturnType<typeof useAdminAuditSummary>;
}) {
  if (query.isLoading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-hidden>
        {Array.from({ length: 6 }, (_, index) => <div key={index} className="surface h-24 animate-pulse" />)}
      </div>
    );
  }

  if (query.isError || !query.data) {
    return <ErrorState retry={() => query.refetch()} message={showError(query.error)} />;
  }

  const data = query.data;
  const cards: Array<{ label: string; value: number; hint: string; tone: string; icon: typeof ScrollText; testId: string }> = [
    { label: 'Toplam İşlem', value: data.total, hint: 'Tüm audit kayıtları', tone: adminPalette.brand, icon: ScrollText, testId: 'stat-audit-total' },
    { label: 'Bugünkü İşlemler', value: data.today, hint: 'Bugünün UTC günü', tone: adminPalette.info, icon: CalendarRange, testId: 'stat-audit-today' },
    { label: 'Son 7 Gün', value: data.last7Days, hint: 'Bugün dahil yedi UTC günü', tone: adminPalette.analytic, icon: CalendarRange, testId: 'stat-audit-week' },
    { label: 'Kullanıcı İşlemleri', value: data.modules.USER, hint: 'Kullanıcı kayıtlarına ait işlem', tone: adminPalette.positive, icon: UserRound, testId: 'stat-audit-users' },
    { label: 'Emlakçı ve Başvuru İşlemleri', value: data.modules.AGENT, hint: 'Profil, başvuru ve belge işlemleri', tone: adminPalette.pending, icon: Building2, testId: 'stat-audit-agents' },
    { label: 'İlan İşlemleri', value: data.modules.PROPERTY, hint: 'İlan ve görsel işlemleri', tone: adminPalette.danger, icon: Home, testId: 'stat-audit-properties' },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
      {cards.map((card) => {
        const Icon = card.icon;

        return (
          <MetricCard
            key={card.testId}
            label={card.label}
            value={countFormat.format(card.value)}
            hint={card.hint}
            tone={card.tone}
            icon={<Icon size={18} />}
            testId={card.testId}
          />
        );
      })}
    </div>
  );
}

function AuditChart({
  preset,
  customFrom,
  customTo,
  customMessage,
  rangeLabel,
  series,
  onPreset,
  onCustomFrom,
  onCustomTo,
}: {
  preset: '7' | '30' | '90' | '12' | 'custom';
  customFrom: string;
  customTo: string;
  customMessage: string;
  rangeLabel: string;
  series: ReturnType<typeof useAdminAuditSummary>;
  onPreset: (preset: '7' | '30' | '90' | '12' | 'custom') => void;
  onCustomFrom: (value: string) => void;
  onCustomTo: (value: string) => void;
}) {
  const points = series.data?.created?.points ?? [];

  return (
    <ChartFrame
      title="İşlem yoğunluğu"
      description="Seçilen UTC aralığındaki işlem sayısı. Kartları ve tablo filtrelerini değiştirmez."
      testId="chart-audit-activity"
      summary={rangeLabel ? <p className="mt-2 text-xs text-[#4B5563]">{rangeLabel}</p> : undefined}
    >
      <div className="mb-3 flex flex-wrap gap-2">
        {([
          ['7', 'Son 7 gün'],
          ['30', 'Son 30 gün'],
          ['90', 'Son 90 gün'],
          ['12', 'Son 12 ay'],
          ['custom', 'Özel tarih aralığı'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={preset === value}
            className={`h-9 rounded-full px-3 text-xs font-bold ${preset === value ? 'bg-primary text-white' : 'bg-[#f4f3ed] text-[#1F2933]'}`}
            onClick={() => onPreset(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold">
            Grafik başlangıcı
            <input className={inputClass} type="date" aria-label="Grafik başlangıcı" value={customFrom} onChange={(event) => onCustomFrom(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Grafik bitişi
            <input className={inputClass} type="date" aria-label="Grafik bitişi" value={customTo} onChange={(event) => onCustomTo(event.target.value)} />
          </label>
        </div>
      )}
      {customMessage ? (
        <ChartMessage title="Aralık uygulanmadı" text={customMessage} />
      ) : series.isLoading ? (
        <div className="skeleton h-56" />
      ) : series.isError ? (
        <ChartMessage title="Grafik yüklenemedi" text={showError(series.error)} action={<button type="button" className="mt-3 text-sm font-bold text-primary" onClick={() => series.refetch()}>Tekrar dene</button>} />
      ) : series.data?.created ? (
        <RegistrationChart
          seriesName="İşlem"
          points={points.map((point) => ({
            label: formatUtcBucket(point.bucketStart, series.data?.created?.bucket ?? 'day'),
            count: point.count,
          }))}
        />
      ) : (
        <ChartMessage title="Zaman serisi yok" text="Bu aralık için işlem serisi dönmedi." />
      )}
    </ChartFrame>
  );
}

function AuditRow({
  entry,
  onOpen,
}: {
  entry: AdminAuditEntry;
  onOpen: (id: string) => void;
}) {
  const copy = auditActionCopy(entry.action);
  const Icon = copy.icon;
  const role = actorRole(entry);
  const document = documentLabel(entry.target.documentType);

  return (
    <tr data-testid={`row-admin-audit-${entry.id}`}>
      <td>
        <span className="flex min-w-0 items-center gap-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white" style={{ background: copy.tone }} aria-hidden>
            <Icon size={15} />
          </span>
          <span className="font-semibold">{copy.label}</span>
        </span>
      </td>
      <td>
        <span className="block font-semibold" title="Güncel hesap bilgisi">{actorName(entry)}</span>
        {role && <span className="block text-xs text-[#4B5563]">{role}</span>}
      </td>
      <td>
        <span className="block text-xs text-[#4B5563]">{auditEntityLabel(entry.entityType)}</span>
        <span className="block max-w-xs truncate font-semibold" title={targetName(entry)}>{targetName(entry)}</span>
        {entry.target.deleted && <span className="block text-xs text-[#4B5563]">Silinmiş kayıt</span>}
        {document && <span className="block text-xs text-[#4B5563]">{document}</span>}
      </td>
      <td>{auditModuleLabel(entry.module)}</td>
      <td className="max-w-[220px]">
        <span className="line-clamp-2 break-words">{entry.reason ?? '—'}</span>
      </td>
      <td className="whitespace-nowrap">{new Date(entry.createdAt).toLocaleString('tr-TR')}</td>
      <td>
        <button
          type="button"
          className="h-9 rounded-lg border border-border px-3 text-sm font-bold"
          data-testid={`button-audit-detail-${entry.id}`}
          onClick={() => onOpen(entry.id)}
        >
          Detay
        </button>
      </td>
    </tr>
  );
}

function AuditDetailSheet({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const detail = useAdminAuditEntry(id ?? '', Boolean(id));
  const entry = detail.data;
  const copy = entry ? auditActionCopy(entry.action) : null;
  const Icon = copy?.icon ?? ClipboardList;
  const link = entry ? managementHref(entry) : null;

  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg" aria-describedby="audit-detail-note">
        <SheetHeader>
          <SheetTitle className="pr-8">İşlem detayı</SheetTitle>
          <SheetDescription id="audit-detail-note">
            Ad, rol ve hedef bilgisi işlemin yapıldığı andaki kopya değildir. Güncel kayıttır.
          </SheetDescription>
        </SheetHeader>
        {detail.isLoading ? (
          <div className="skeleton mt-6 h-64" />
        ) : detail.isError || !entry || !copy ? (
          <div className="mt-6">
            <ErrorState retry={() => detail.refetch()} message={showError(detail.error)} />
          </div>
        ) : (
          <div className="mt-6 grid min-w-0 gap-5 text-sm">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: copy.tone }} aria-hidden>
                <Icon size={18} />
              </span>
              <div className="min-w-0">
                <h3 className="break-words font-display text-xl font-bold">{copy.label}</h3>
                <p className="mt-1 text-[#4B5563]">{new Date(entry.createdAt).toLocaleString('tr-TR')}</p>
              </div>
            </div>
            <DetailBlock title="İşlemi yapan kişi">
              <p className="break-words font-semibold">{actorName(entry)}</p>
              {actorRole(entry) && <p className="text-[#4B5563]">{actorRole(entry)}</p>}
              {!entry.actor.found && <p className="break-all text-xs text-[#4B5563]">{entry.actorUserId}</p>}
            </DetailBlock>
            <DetailBlock title="Etkilenen kayıt">
              <p className="text-xs text-[#4B5563]">{auditEntityLabel(entry.entityType)} · {auditModuleLabel(entry.module)}</p>
              <p className="break-words font-semibold">{targetName(entry)}</p>
              {entry.target.deleted && <p className="text-[#4B5563]">Silinmiş kayıt. Bağlantı gösterilmiyor.</p>}
              {documentLabel(entry.target.documentType) && <p>{documentLabel(entry.target.documentType)}</p>}
              {entry.target.property && (
                <p className="break-words text-[#4B5563]">
                  İlgili ilan: {entry.target.property.found ? entry.target.property.title || 'Ad belirtilmemiş' : 'Kayıt bulunamadı'}
                  {entry.target.property.deleted ? ' · Silinmiş' : ''}
                </p>
              )}
              {entry.target.application && (
                <p className="break-words text-[#4B5563]">
                  İlgili başvuru: {entry.target.application.found ? entry.target.application.companyName : 'Kayıt bulunamadı'}
                </p>
              )}
              {link ? (
                <Link href={link.href} className="font-bold text-primary">{link.label}</Link>
              ) : (
                <p className="text-[#4B5563]">Açılabilir bir yönetim kaydı yok.</p>
              )}
            </DetailBlock>
            <DetailBlock title="Önceki ve sonraki durum">
              {entry.changes.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {entry.changes.map((change) => (
                    <div key={change.field} className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
                      <p className="rounded-xl bg-[#f4f3ed] p-3 sm:col-span-2 font-semibold">{changeLabel(change)}</p>
                      <p className="rounded-xl border border-border p-3"><span className="block text-xs text-[#4B5563]">Önceki</span>{changeValue(change.previous)}</p>
                      <p className="rounded-xl border border-border p-3"><span className="block text-xs text-[#4B5563]">Sonraki</span>{changeValue(change.next)}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p>Bu kayıtta önceki ve sonraki durum yok.</p>
              )}
            </DetailBlock>
            <DetailBlock title="İşlem gerekçesi">
              <p className="whitespace-pre-wrap break-words">{entry.reason ?? 'Bu kayıtta gerekçe yok.'}</p>
            </DetailBlock>
            <DetailBlock title="Teknik kimlik">
              <p className="break-all">Kayıt: {entry.id}</p>
              <p className="break-all">Action: {entry.action}</p>
              <p className="break-all">Hedef: {entry.entityType} · {entry.entityId}</p>
            </DetailBlock>
            <details className="rounded-xl border border-border p-3">
              <summary className="cursor-pointer font-semibold">Teknik metadata</summary>
              <pre className="mt-3 overflow-auto whitespace-pre-wrap break-words text-xs">
                {entry.metadata ? JSON.stringify(entry.metadata, null, 2) : 'Bu kayıtta ek metadata yok.'}
              </pre>
            </details>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DetailBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 gap-1">
      <h4 className="text-xs font-bold uppercase tracking-[.14em] text-[#4B5563]">{title}</h4>
      {children}
    </section>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
  testId: string;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
      {label}
      <select className={inputClass} aria-label={label} data-testid={testId} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Tümü</option>
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>{optionLabel}</option>
        ))}
      </select>
    </label>
  );
}
