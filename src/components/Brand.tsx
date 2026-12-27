import { Mic } from 'lucide-react';

export function BrandMark({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <span className={`brand ${compact ? 'brand-compact' : ''} ${light ? 'brand-light' : ''}`}>
      <span className="brand-glyph" aria-hidden>
        <Mic size={compact ? 16 : 19} strokeWidth={2.8} />
        <span className="brand-leaf" />
      </span>
      <span className="brand-word">SpendSay</span>
    </span>
  );
}
