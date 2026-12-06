import { Link } from 'wouter';
import { Plus } from 'lucide-react';
import { ErrorState, money } from '@/components/market-ui';
import { ListingCover, publicationLabel, publicationOf, publicationTone } from '@/components/agent/agent-property-ui';
import { useAuth } from '@/hooks/auth-context';
import { useMyUserProperties, useUserPortfolio } from '@/hooks/use-api';
import type { UserPropertyRecord } from '@/types/api';

const cards = [
  ['total', 'Toplam İlan', '/hesabim/ilanlar'],
  ['publiclyVisible', 'Yayındaki İlan', '/hesabim/ilanlar?view=live'],
  ['inactive', 'Pasif İlan', '/hesabim/ilanlar?view=inactive'],
  ['sold', 'Satılan İlan', '/hesabim/ilanlar?view=sold'],
  ['rented', 'Kiralanan İlan', '/hesabim/ilanlar?view=rented'],
  ['draft', 'Taslak İlan', '/hesabim/ilanlar?view=draft'],
] as const;

function textOr(value: string | null | undefined, fallback: string) {
  const text = value?.trim();
  return text ? text : fallback;
}

function priceOf(value: string | null | undefined) {
  if (!value?.trim() || Number(value) <= 0) return 'Fiyat yok';
  return money(value);
}

function placeOf(item: UserPropertyRecord) {
  const place = [item.city, item.district].map((part) => part?.trim()).filter(Boolean).join(' / ');
  return place || 'Konum yok';
}

export function UserDashboard() {
  const { user } = useAuth();
  const summary = useUserPortfolio();
  const recent = useMyUserProperties({ page: 1, limit: 5, sort: 'newest' });
  const name = user?.firstName?.trim() || 'Merhaba';
  const accountActive = user?.isActive !== false;

  return (
    <div className="grid gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Genel Bakış</h1>
          <p className="mt-1 text-sm text-[#4B5563]">{name}, ilanlarınızın özeti burada.</p>
        </div>
        <Link href="/ilan-ver" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white">
          <Plus size={16} aria-hidden />
          Yeni İlan
        </Link>
      </div>
      {summary.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map(([key]) => <div key={key} className="skeleton h-20 rounded-2xl" />)}
        </div>
      ) : summary.error ? (
        <ErrorState retry={() => void summary.refetch()} message="İlan özeti yüklenemedi." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map(([key, label, href]) => (
            <Link key={key} href={href} className="rounded-2xl border border-[#e4e1d4] bg-white px-4 py-3 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              <p className="text-xs font-semibold text-[#4B5563]">{label}</p>
              <p className="mt-1 font-display text-2xl font-bold">{summary.data?.[key] ?? 0}</p>
            </Link>
          ))}
        </div>
      )}
      {summary.data && summary.data.blocked > 0 && (
        <Link href="/hesabim/ilanlar?view=blocked" className="rounded-xl border border-[#f0c8c8] bg-[#FDECEC] px-4 py-3 text-sm text-[#9B2C2C]">
          {summary.data.blocked} ilanınızda yayın engeli var. İlanı düzenleyebilirsiniz; engeli kaldırmak yönetici işlemidir.
        </Link>
      )}
      <section className="rounded-2xl border border-[#e4e1d4] bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-[#e4e1d4] px-4 py-3">
          <h2 className="font-display text-lg font-bold">Son İlanlarım</h2>
          <Link href="/hesabim/ilanlar" className="text-sm font-semibold text-primary">Tümü</Link>
        </div>
        {recent.isLoading ? (
          <div className="grid gap-3 p-4">{[0, 1, 2].map((item) => <div key={item} className="skeleton h-16 rounded-xl" />)}</div>
        ) : recent.error ? (
          <div className="p-4"><ErrorState retry={() => void recent.refetch()} message="Son ilanlar yüklenemedi." /></div>
        ) : !recent.data?.items.length ? (
          <div className="grid gap-3 p-6 text-sm text-[#4B5563]">
            <p>Henüz ilanınız yok.</p>
            <Link href="/ilan-ver" className="font-semibold text-primary">Yeni İlan</Link>
          </div>
        ) : (
          <ul className="divide-y divide-[#e4e1d4]">
            {recent.data.items.map((item) => {
              const publication = publicationOf(item, true, accountActive);
              const tone = publicationTone[publication];
              return (
                <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                  <ListingCover url={item.coverImageUrl} title={textOr(item.title, 'İlan')} className="h-14 w-16 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{textOr(item.title, 'Başlık yok')}</p>
                    <p className="truncate text-xs text-[#4B5563]">{priceOf(item.price)} · {placeOf(item)}</p>
                  </div>
                  <span className="hidden rounded-full px-2 py-1 text-[11px] font-bold sm:inline" style={{ background: tone.background, color: tone.color }}>
                    {publicationLabel[publication]}
                  </span>
                  <Link href={`/hesabim/ilanlar/${item.id}/duzenle`} className="shrink-0 text-sm font-semibold text-primary">Düzenle</Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
