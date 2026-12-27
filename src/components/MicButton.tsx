import { Mic } from 'lucide-react';

export function MicButton({ onClick, label = 'Tap & tell' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="mic-button" onClick={onClick} aria-label="Record an expense by voice">
      <span className="mic-button-icon" aria-hidden>
        <Mic size={34} strokeWidth={2.5} />
      </span>
      <span className="mic-button-label">{label}</span>
    </button>
  );
}
