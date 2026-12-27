/** Hand-drawn style SVG illustrations. No external images, so they work offline. */

export function OnboardArt({ slide }: { slide: 0 | 1 | 2 }) {
  if (slide === 0) return <SpeakArt />;
  if (slide === 1) return <ConfirmArt />;
  return <CatchArt />;
}

function SpeakArt() {
  return (
    <svg viewBox="0 0 320 260" className="art-svg" role="img" aria-label="A voice note being turned into a receipt">
      <path d="M52 140c-8-54 34-96 92-98 62-2 126 22 134 84 7 55-33 94-106 96-68 2-112-28-120-82Z" fill="#FFD9C7" />
      <circle cx="62" cy="64" r="24" fill="none" stroke="#3A1F4D" strokeWidth="2.5" strokeDasharray="3 8" strokeLinecap="round" />
      <path d="M246 44c8-12 24-10 28 2" fill="none" stroke="#C5DD8B" strokeWidth="7" strokeLinecap="round" />
      <path d="M52 196c-10 8-14 18-12 30" fill="none" stroke="#0E7C7B" strokeWidth="3" strokeLinecap="round" />
      <path d="M112 84c20-20 60-18 74 4 16 24 8 60-10 76-20 18-56 16-72-6-16-24-8-56 8-74Z" fill="#FF6B3D" stroke="#3A1F4D" strokeWidth="3.5" />
      <rect x="140" y="98" width="24" height="42" rx="12" fill="#FFF9ED" stroke="#3A1F4D" strokeWidth="3.5" />
      <path d="M131 128c0 13 9 21 21 21s21-8 21-21M152 149v14M142 163h20" fill="none" stroke="#3A1F4D" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M100 110c-8 12-8 30 0 42M86 100c-13 20-13 46 0 66" fill="none" stroke="#3A1F4D" strokeWidth="3" strokeLinecap="round" />
      <path d="M204 110c8 12 8 30 0 42M218 100c13 20 13 46 0 66" fill="none" stroke="#3A1F4D" strokeWidth="3" strokeLinecap="round" />
      <g transform="rotate(6 246 148)">
        <rect x="205" y="108" width="92" height="116" rx="9" fill="#3A1F4D" />
        <rect x="199" y="102" width="92" height="116" rx="9" fill="#FFF9ED" stroke="#3A1F4D" strokeWidth="3" />
        <rect x="210" y="116" width="38" height="6" rx="3" fill="#3A1F4D" />
        <rect x="210" y="131" width="64" height="5" rx="2.5" fill="#3A1F4D" opacity=".25" />
        <rect x="210" y="143" width="48" height="5" rx="2.5" fill="#3A1F4D" opacity=".25" />
        <rect x="209" y="164" width="72" height="26" rx="8" fill="#C5DD8B" />
        <text x="215" y="181" fontFamily="DM Sans, sans-serif" fontSize="12" fontWeight="700" fill="#3A1F4D">₹120 auto</text>
        <rect x="210" y="198" width="40" height="5" rx="2.5" fill="#3A1F4D" opacity=".25" />
      </g>
      <text x="212" y="86" fontFamily="Fraunces, Georgia, serif" fontSize="15" fontWeight="700" fill="#3A1F4D" transform="rotate(4 212 86)">noted, yaar!</text>
      <circle cx="62" cy="234" r="5" fill="#FF6B3D" />
      <circle cx="288" cy="228" r="7" fill="#C5DD8B" />
    </svg>
  );
}

function ConfirmArt() {
  return (
    <svg viewBox="0 0 320 260" className="art-svg" role="img" aria-label="A receipt with a voice transcript and a confirmed check mark">
      <path d="M34 128C28 66 88 26 164 28C240 30 292 74 288 138C284 198 224 228 146 226C76 224 42 190 34 128Z" fill="#DCEBC0" />
      <circle cx="286" cy="58" r="18" fill="none" stroke="#3A1F4D" strokeWidth="2.5" strokeDasharray="3 7" strokeLinecap="round" />
      <path d="M48 52c10-10 24-8 30 2" fill="none" stroke="#FF6B3D" strokeWidth="6" strokeLinecap="round" />
      <rect x="99" y="55" width="142" height="176" rx="18" fill="#3A1F4D" transform="rotate(-3 170 140)" />
      <g transform="rotate(-3 170 140)">
        <rect x="92" y="48" width="142" height="176" rx="18" fill="#FFF9ED" stroke="#3A1F4D" strokeWidth="3.5" />
        <rect x="110" y="65" width="54" height="7" rx="3.5" fill="#3A1F4D" />
        <text x="110" y="110" fontFamily="Fraunces, Georgia, serif" fontSize="36" fontWeight="700" fill="#3A1F4D">₹80</text>
        <rect x="110" y="122" width="74" height="23" rx="8" fill="#F7B267" />
        <text x="120" y="138" fontFamily="DM Sans, sans-serif" fontSize="11.5" fontWeight="700" fill="#3A1F4D">Food · Chai</text>
        <rect x="110" y="153" width="48" height="21" rx="7" fill="#F0E5D2" />
        <text x="120" y="168" fontFamily="DM Sans, sans-serif" fontSize="11" fontWeight="700" fill="#3A1F4D">Cash</text>
        <line x1="110" y1="189" x2="216" y2="189" stroke="#3A1F4D" opacity=".22" strokeWidth="2" strokeDasharray="4 5" />
        <text x="163" y="208" textAnchor="middle" fontFamily="DM Sans, sans-serif" fontSize="9.5" fontWeight="700" fill="#0E7C7B">Saves only on tap</text>
      </g>
      <g transform="rotate(-5 72 62)">
        <rect x="16" y="30" width="114" height="46" rx="16" fill="#0E7C7B" />
        <path d="M54 74l-5 17 20-13Z" fill="#0E7C7B" />
        <text x="30" y="50" fontFamily="DM Sans, sans-serif" fontSize="13" fontWeight="700" fill="#FFFFFF">“chai 80”</text>
        <text x="30" y="65" fontFamily="DM Sans, sans-serif" fontSize="9.5" fontWeight="500" fill="#FFFFFF" opacity=".85">voice note</text>
      </g>
      <g transform="rotate(6 256 182)">
        <path d="M232 178c0-20 16-34 36-32 19 2 31 18 27 36-4 19-21 29-39 25-16-4-24-14-24-29Z" fill="#C5DD8B" stroke="#3A1F4D" strokeWidth="3.2" />
        <path d="M247 184l9 9 18-22" fill="none" stroke="#3A1F4D" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <circle cx="46" cy="222" r="7" fill="#E7A6D9" />
      <circle cx="288" cy="226" r="5" fill="#FF6B3D" />
    </svg>
  );
}

function CatchArt() {
  return (
    <svg viewBox="0 0 320 260" className="art-svg" role="img" aria-label="A bank statement with one debit highlighted by a magnifying glass">
      <path d="M40 124C34 60 92 24 166 26C244 28 292 72 288 134C284 196 226 230 148 228C78 226 46 188 40 124Z" fill="#F5D6EA" />
      <circle cx="52" cy="180" r="20" fill="none" stroke="#3A1F4D" strokeWidth="2.5" strokeDasharray="3 7" strokeLinecap="round" />
      <path d="M256 42c10-10 24-8 30 4" fill="none" stroke="#FF6B3D" strokeWidth="6" strokeLinecap="round" />
      <rect x="80" y="50" width="168" height="184" rx="16" fill="#3A1F4D" transform="rotate(3 160 140)" />
      <g transform="rotate(3 160 140)">
        <rect x="72" y="42" width="168" height="184" rx="16" fill="#FFF9ED" stroke="#3A1F4D" strokeWidth="3.5" />
        <text x="88" y="67" fontFamily="DM Sans, sans-serif" fontSize="9.5" fontWeight="800" letterSpacing="1.2" fill="#0E7C7B">BANK STATEMENT</text>
        <line x1="88" y1="77" x2="224" y2="77" stroke="#3A1F4D" opacity=".22" strokeWidth="2" />
        <text x="88" y="96" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".6">AUTO DRIVER</text>
        <text x="224" y="96" textAnchor="end" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".6">120</text>
        <text x="88" y="114" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".6">CHAI POINT</text>
        <text x="224" y="114" textAnchor="end" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".6">80</text>
        <rect x="82" y="125" width="148" height="34" rx="9" fill="#E7A6D9" />
        <text x="91" y="146" fontFamily="DM Sans, sans-serif" fontSize="10.5" fontWeight="800" fill="#3A1F4D">JIO RECHARGE</text>
        <text x="222" y="146" textAnchor="end" fontFamily="DM Sans, sans-serif" fontSize="12" fontWeight="800" fill="#3A1F4D">₹239</text>
        <text x="88" y="180" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".6">CAFE COFFEE DAY</text>
        <text x="224" y="180" textAnchor="end" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".6">150</text>
        <text x="88" y="198" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".35">SALARY CREDIT</text>
        <text x="224" y="198" textAnchor="end" fontFamily="DM Sans, sans-serif" fontSize="10" fontWeight="600" fill="#3A1F4D" opacity=".35">5000</text>
        <line x1="88" y1="210" x2="150" y2="210" stroke="#3A1F4D" opacity=".18" strokeWidth="2" strokeDasharray="3 5" />
      </g>
      <circle cx="199" cy="149" r="31" fill="rgba(255,249,237,0.58)" stroke="#3A1F4D" strokeWidth="4.5" />
      <path d="M221 173l28 28" fill="none" stroke="#3A1F4D" strokeWidth="13" strokeLinecap="round" />
      <path d="M221 173l28 28" fill="none" stroke="#FF6B3D" strokeWidth="8" strokeLinecap="round" />
      <g transform="rotate(-4 72 212)">
        <rect x="10" y="194" width="128" height="38" rx="14" fill="#FF6B3D" stroke="#3A1F4D" strokeWidth="3" />
        <text x="24" y="218" fontFamily="DM Sans, sans-serif" fontSize="12.5" fontWeight="800" fill="#3A1F4D">Caught 1 missed!</text>
      </g>
      <circle cx="46" cy="54" r="6" fill="#C5DD8B" />
      <circle cx="288" cy="232" r="6" fill="#C5DD8B" />
    </svg>
  );
}

export function CaughtUpArt() {
  return (
    <svg viewBox="0 0 240 190" className="art-svg art-svg-small" role="img" aria-label="All caught up">
      <path d="M30 98C26 48 68 18 124 20C180 22 216 56 212 104C208 148 166 174 108 172C58 170 34 144 30 98Z" fill="#DCEBC0" />
      <g transform="rotate(-8 76 118)">
        <rect x="44" y="96" width="58" height="58" rx="10" fill="#E7A6D9" stroke="#3A1F4D" strokeWidth="3" />
        <path d="M57 114h32M57 126h24M57 138h18" stroke="#3A1F4D" strokeWidth="3" strokeLinecap="round" opacity=".55" />
      </g>
      <path d="M132 92c0-28 22-46 48-44 25 2 40 24 36 49-4 25-28 38-52 32-20-5-32-18-32-37Z" fill="#C5DD8B" stroke="#3A1F4D" strokeWidth="3.5" />
      <path d="M152 101l13 13 25-31" fill="none" stroke="#3A1F4D" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="42" cy="42" r="7" fill="#FF6B3D" />
      <path d="M196 34c7-9 19-8 23 2" fill="none" stroke="#0E7C7B" strokeWidth="5" strokeLinecap="round" />
      <circle cx="208" cy="160" r="5" fill="#FF6B3D" />
    </svg>
  );
}

export function HeroDoodle() {
  return (
    <svg viewBox="0 0 96 64" className="hero-doodle" aria-hidden="true">
      <path d="M12 44c10-22 30-34 56-32" fill="none" stroke="#FF6B3D" strokeWidth="5" strokeLinecap="round" strokeDasharray="2 11" />
      <path d="M64 12c8-8 20-6 24 2-7 8-17 10-24 4Z" fill="#C5DD8B" />
      <path d="M70 12c4 0 8 2 12 6" fill="none" stroke="#3A1F4D" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="82" cy="46" r="6" fill="#E7A6D9" />
      <circle cx="16" cy="16" r="3.5" fill="#FFD9C7" />
    </svg>
  );
}
