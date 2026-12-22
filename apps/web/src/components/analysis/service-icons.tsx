import {
  Ambulance, BookOpen, Bus, Croissant, createLucideIcon, Drama, Dumbbell, Fuel, GraduationCap, Hospital, Landmark, Mail, Pill, School,
  ShoppingCart, Stethoscope, Store, ToyBrick, TrainFront, TreeDeciduous, type LucideIcon,
} from 'lucide-react';
import type { NeighborhoodCategoryKey } from '@/types/api';
import { CATEGORY_META } from './neighborhood-presentation';

// Kütüphanede tek bir inanca ait olmayan sade bir ibadethane simgesi yok; aynı
// çizgi diliyle (24 birim, 2 kalınlık) kubbeli yapı olarak tanımlanır.
const WorshipPlace = createLucideIcon('worship-place', [
  ['path', { d: 'M12 3v3', key: 'finial' }],
  ['path', { d: 'M5 13c0-4 3.5-5.5 7-7 3.5 1.5 7 3 7 7', key: 'dome' }],
  ['path', { d: 'M3 13h18', key: 'cornice' }],
  ['path', { d: 'M5 13v8h14v-8', key: 'walls' }],
  ['path', { d: 'M10 21v-3a2 2 0 0 1 4 0v3', key: 'door' }],
]);

/** API'deki serviceType → simge. Bilinmeyen tür kategorisinin simgesine düşer. */
const SERVICE_ICONS: Record<string, LucideIcon> = {
  hospital: Hospital,
  primary_care: Stethoscope,
  dental: Stethoscope,
  pharmacy: Pill,
  emergency_station: Ambulance,
  bus_stop: Bus,
  bus_terminal: Bus,
  rail_transit_stop: TrainFront,
  fuel_station: Fuel,
  school: School,
  preschool: School,
  higher_education: GraduationCap,
  library: BookOpen,
  culture: Drama,
  sport: Dumbbell,
  worship_place: WorshipPlace,
  park: TreeDeciduous,
  nature: TreeDeciduous,
  playground: ToyBrick,
  grocery: ShoppingCart,
  market: Store,
  bakery: Croissant,
  banking: Landmark,
  postal: Mail,
};

/** Kategori renginde, açık zeminli küçük hizmet simgesi (süs; ad her zaman yazılıdır). */
export function ServiceIcon({ category, type, size = 'md' }: { category: NeighborhoodCategoryKey; type?: string; size?: 'sm' | 'md' }) {
  const { color, icon } = CATEGORY_META[category];
  const Icon = (type && SERVICE_ICONS[type]) || icon;
  return (
    <span className={`grid shrink-0 place-items-center ${size === 'md' ? 'h-10 w-10 rounded-xl' : 'h-8 w-8 rounded-lg'}`} style={{ color, background: `${color}1a` }} aria-hidden="true">
      <Icon size={size === 'md' ? 20 : 16} />
    </span>
  );
}
