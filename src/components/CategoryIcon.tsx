import {
  BookOpen,
  Bus,
  Clapperboard,
  HeartPulse,
  Receipt,
  Shapes,
  ShoppingBag,
  Tag,
  Utensils,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  bus: Bus,
  'shopping-bag': ShoppingBag,
  receipt: Receipt,
  'heart-pulse': HeartPulse,
  clapperboard: Clapperboard,
  'book-open': BookOpen,
  shapes: Shapes,
  tag: Tag,
};

export function CategoryIcon({ icon, size = 18, strokeWidth = 2.2 }: { icon: string; size?: number; strokeWidth?: number }) {
  const Icon = ICONS[icon] || Tag;
  return <Icon size={size} strokeWidth={strokeWidth} aria-hidden />;
}
