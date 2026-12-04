import type { ReactNode } from 'react';

const INK = '#1a1830';
const IVORY = '#f4ecd8';

function Eyes({ y = 50, dx = 13, r = 4.2, color = INK }: { y?: number; dx?: number; r?: number; color?: string }) {
  return (
    <>
      {[50 - dx, 50 + dx].map((x) => (
        <g key={x}>
          <circle cx={x} cy={y} r={r} fill={color} />
          <circle cx={x + r * 0.35} cy={y - r * 0.35} r={r * 0.32} fill="#fff" />
        </g>
      ))}
    </>
  );
}
const Nose = ({ y = 64, c = INK, w = 4 }: { y?: number; c?: string; w?: number }) => (
  <ellipse cx="50" cy={y} rx={w} ry={w * 0.75} fill={c} />
);

const art: Record<string, ReactNode> = {
  renard: (
    <>
      <path d="M20 40 L22 8 L44 30Z M80 40 L78 8 L56 30Z" fill="#e8742a" />
      <path d="M26 30 L26 16 L36 27Z M74 30 L74 16 L64 27Z" fill="#3a2230" />
      <path d="M16 38 Q50 24 84 38 L70 72 Q50 92 30 72Z" fill="#e8742a" />
      <path d="M30 58 Q50 48 70 58 Q62 84 50 88 Q38 84 30 58Z" fill={IVORY} />
      <Eyes y={50} dx={14} />
      <Nose y={78} />
    </>
  ),
  loup: (
    <>
      <path d="M20 42 L24 8 L46 30Z M80 42 L76 8 L54 30Z" fill="#6f7a8c" />
      <path d="M27 32 L27 17 L38 28Z M73 32 L73 17 L62 28Z" fill="#c9ced8" />
      <ellipse cx="50" cy="52" rx="33" ry="30" fill="#7d899c" />
      <path d="M32 58 Q50 46 68 58 Q62 86 50 88 Q38 86 32 58Z" fill="#d6dbe3" />
      <Eyes y={48} dx={14} color="#2a2a3a" />
      <Nose y={72} w={5} />
    </>
  ),
  ours: (
    <>
      <circle cx="24" cy="26" r="12" fill="#7a4a2b" />
      <circle cx="76" cy="26" r="12" fill="#7a4a2b" />
      <circle cx="24" cy="26" r="6" fill="#c08a5c" />
      <circle cx="76" cy="26" r="6" fill="#c08a5c" />
      <circle cx="50" cy="52" r="34" fill="#8d5a35" />
      <ellipse cx="50" cy="66" rx="16" ry="13" fill="#d2a373" />
      <Eyes y={48} dx={15} r={3.6} />
      <Nose y={62} w={5} />
    </>
  ),
  hibou: (
    <>
      <path d="M22 34 L18 10 L40 26Z M78 34 L82 10 L60 26Z" fill="#6b4a32" />
      <ellipse cx="50" cy="55" rx="33" ry="35" fill="#8a6244" />
      <circle cx="35" cy="48" r="15" fill={IVORY} />
      <circle cx="65" cy="48" r="15" fill={IVORY} />
      <circle cx="35" cy="48" r="8" fill="#ff9a2e" />
      <circle cx="65" cy="48" r="8" fill="#ff9a2e" />
      <circle cx="35" cy="48" r="4" fill={INK} />
      <circle cx="65" cy="48" r="4" fill={INK} />
      <path d="M44 58 L56 58 L50 72Z" fill="#f0a63a" />
      <path d="M30 78 Q50 90 70 78" stroke="#c9a37e" strokeWidth="3" fill="none" strokeLinecap="round" />
    </>
  ),
  lapin: (
    <>
      <ellipse cx="36" cy="22" rx="9" ry="22" fill={IVORY} />
      <ellipse cx="64" cy="22" rx="9" ry="22" fill={IVORY} />
      <ellipse cx="36" cy="24" rx="4.5" ry="16" fill="#f0a9b4" />
      <ellipse cx="64" cy="24" rx="4.5" ry="16" fill="#f0a9b4" />
      <circle cx="50" cy="60" r="28" fill={IVORY} />
      <Eyes y={56} dx={12} r={3.6} />
      <Nose y={67} c="#e58aa0" w={3.6} />
      <path d="M50 70 L50 76 M44 78 Q50 80 56 78" stroke="#b98a8a" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>
  ),
  cerf: (
    <>
      <path d="M32 30 L22 8 M26 20 L12 18 M26 20 L20 30 M68 30 L78 8 M74 20 L88 18 M74 20 L80 30" stroke="#d8c3a0" strokeWidth="4" strokeLinecap="round" fill="none" />
      <ellipse cx="24" cy="36" rx="8" ry="5" fill="#b07a4a" transform="rotate(-25 24 36)" />
      <ellipse cx="76" cy="36" rx="8" ry="5" fill="#b07a4a" transform="rotate(25 76 36)" />
      <path d="M26 38 Q50 28 74 38 L66 76 Q50 92 34 76Z" fill="#b97f4c" />
      <ellipse cx="50" cy="72" rx="13" ry="10" fill="#e6cfa8" />
      <Eyes y={52} dx={13} />
      <Nose y={72} c="#3a2a2a" />
    </>
  ),
  raton: (
    <>
      <circle cx="26" cy="26" r="11" fill="#8a8f9a" />
      <circle cx="74" cy="26" r="11" fill="#8a8f9a" />
      <ellipse cx="50" cy="54" rx="34" ry="30" fill="#a3a8b3" />
      <path d="M16 46 Q50 34 84 46 L80 58 Q50 50 20 58Z" fill="#2c2c3c" />
      <ellipse cx="50" cy="72" rx="14" ry="11" fill={IVORY} />
      <circle cx="37" cy="51" r="4.5" fill="#fff" />
      <circle cx="63" cy="51" r="4.5" fill="#fff" />
      <circle cx="37" cy="51" r="2.4" fill={INK} />
      <circle cx="63" cy="51" r="2.4" fill={INK} />
      <Nose y={68} w={4.4} />
    </>
  ),
  herisson: (
    <>
      <path d="M10 56 L16 30 L24 44 L30 20 L38 38 L46 14 L54 36 L62 16 L68 38 L76 22 L80 44 L88 32 L90 58 Q50 30 10 56Z" fill="#5a3f2e" />
      <path d="M14 60 Q50 20 86 60 Q80 88 50 90 Q20 88 14 60Z" fill="#6b4a36" />
      <path d="M26 62 Q50 50 74 62 Q72 84 50 88 Q28 84 26 62Z" fill="#e8c9a0" />
      <Eyes y={64} dx={11} r={3.4} />
      <Nose y={78} w={3.6} />
    </>
  ),
  chat: (
    <>
      <path d="M20 44 L22 10 L46 30Z M80 44 L78 10 L54 30Z" fill="#7b7f88" />
      <path d="M26 32 L26 18 L38 28Z M74 32 L74 18 L62 28Z" fill="#e9a3ad" />
      <ellipse cx="50" cy="56" rx="34" ry="30" fill="#8d919b" />
      <path d="M50 28 L50 40 M40 30 L42 40 M60 30 L58 40" stroke="#4d505a" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="38" cy="52" rx="5.5" ry="6" fill="#d9e36a" />
      <ellipse cx="62" cy="52" rx="5.5" ry="6" fill="#d9e36a" />
      <ellipse cx="38" cy="52" rx="2" ry="5" fill={INK} />
      <ellipse cx="62" cy="52" rx="2" ry="5" fill={INK} />
      <Nose y={66} c="#e58aa0" w={3.4} />
      <path d="M14 64 L32 66 M14 72 L32 70 M86 64 L68 66 M86 72 L68 70" stroke={IVORY} strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  grenouille: (
    <>
      <circle cx="30" cy="30" r="14" fill="#5fae4e" />
      <circle cx="70" cy="30" r="14" fill="#5fae4e" />
      <circle cx="30" cy="30" r="8" fill={IVORY} />
      <circle cx="70" cy="30" r="8" fill={IVORY} />
      <circle cx="30" cy="31" r="4.4" fill={INK} />
      <circle cx="70" cy="31" r="4.4" fill={INK} />
      <ellipse cx="50" cy="62" rx="38" ry="28" fill="#6fc05c" />
      <path d="M22 66 Q50 82 78 66" stroke="#2f6b34" strokeWidth="3.4" fill="none" strokeLinecap="round" />
      <circle cx="44" cy="54" r="1.8" fill="#2f6b34" />
      <circle cx="56" cy="54" r="1.8" fill="#2f6b34" />
    </>
  ),
  sanglier: (
    <>
      <path d="M20 40 L18 16 L42 30Z M80 40 L82 16 L58 30Z" fill="#4b3a33" />
      <ellipse cx="50" cy="52" rx="35" ry="30" fill="#5d4a40" />
      <ellipse cx="50" cy="68" rx="19" ry="14" fill="#c99a8a" />
      <circle cx="44" cy="68" r="3" fill="#6a3f3a" />
      <circle cx="56" cy="68" r="3" fill="#6a3f3a" />
      <path d="M32 74 Q26 62 32 56 M68 74 Q74 62 68 56" stroke={IVORY} strokeWidth="5" strokeLinecap="round" fill="none" />
      <Eyes y={46} dx={15} r={3.6} />
    </>
  ),
  ecureuil: (
    <>
      <path d="M72 70 Q98 56 88 22 Q80 36 70 38Z" fill="#c25a22" />
      <path d="M22 40 L20 12 L44 30Z M78 40 L80 12 L56 30Z" fill="#b8531f" />
      <ellipse cx="50" cy="56" rx="32" ry="30" fill="#cf6a2b" />
      <ellipse cx="50" cy="70" rx="17" ry="13" fill={IVORY} />
      <Eyes y={52} dx={13} />
      <Nose y={66} w={3.6} />
      <rect x="46.5" y="72" width="7" height="8" rx="1.5" fill="#fff" stroke="#c9b99a" />
    </>
  ),
  chauve: (
    <>
      <path d="M6 30 Q20 18 34 34 L32 60 Q18 46 6 30Z M94 30 Q80 18 66 34 L68 60 Q82 46 94 30Z" fill="#4a3d6b" />
      <path d="M26 36 L30 8 L44 30Z M74 36 L70 8 L56 30Z" fill="#3a2f58" />
      <ellipse cx="50" cy="56" rx="26" ry="28" fill="#54457a" />
      <ellipse cx="50" cy="66" rx="12" ry="9" fill="#a99ad0" />
      <Eyes y={52} dx={11} r={4.2} color="#ffd27a" />
      <circle cx="43" cy="52" r="2" fill={INK} />
      <circle cx="57" cy="52" r="2" fill={INK} />
      <Nose y={64} w={3} />
    </>
  ),
  blaireau: (
    <>
      <circle cx="26" cy="28" r="10" fill="#3b3b46" />
      <circle cx="74" cy="28" r="10" fill="#3b3b46" />
      <circle cx="26" cy="28" r="4.5" fill={IVORY} />
      <circle cx="74" cy="28" r="4.5" fill={IVORY} />
      <ellipse cx="50" cy="54" rx="31" ry="30" fill="#9a9aa6" />
      <path d="M36 24 L46 24 L44 82 L32 70Z M64 24 L54 24 L56 82 L68 70Z" fill="#2c2c38" />
      <path d="M46 24 L54 24 L56 82 L44 82Z" fill={IVORY} />
      <Eyes y={48} dx={14} color={IVORY} />
      <circle cx="36" cy="48" r="2" fill={INK} />
      <circle cx="64" cy="48" r="2" fill={INK} />
      <Nose y={74} w={4.6} />
    </>
  ),
  loutre: (
    <>
      <circle cx="26" cy="30" r="8" fill="#6f4a30" />
      <circle cx="74" cy="30" r="8" fill="#6f4a30" />
      <ellipse cx="50" cy="54" rx="32" ry="30" fill="#8a5a3a" />
      <ellipse cx="50" cy="68" rx="19" ry="14" fill="#dcc0a0" />
      <Eyes y={48} dx={13} />
      <Nose y={63} w={5} />
      <path d="M34 72 L18 70 M34 76 L18 80 M66 72 L82 70 M66 76 L82 80" stroke={IVORY} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  lynx: (
    <>
      <path d="M20 42 L20 6 L22 6 L44 30Z M80 42 L80 6 L78 6 L56 30Z" fill="#b48a55" />
      <path d="M20 8 L14 0 M80 8 L86 0" stroke={INK} strokeWidth="3" strokeLinecap="round" />
      <path d="M14 56 L8 74 L24 70Z M86 56 L92 74 L76 70Z" fill="#d9c7a4" />
      <ellipse cx="50" cy="54" rx="34" ry="30" fill="#c79d64" />
      <circle cx="38" cy="40" r="1.6" fill="#7a5a30" />
      <circle cx="62" cy="40" r="1.6" fill="#7a5a30" />
      <ellipse cx="50" cy="70" rx="14" ry="10" fill="#efe0c0" />
      <Eyes y={50} dx={14} color="#40502a" />
      <Nose y={65} c="#d78a8a" w={3.6} />
    </>
  ),
  elan: (
    <>
      <path d="M30 34 Q8 40 6 18 Q16 24 26 20 Q16 14 18 4 Q32 10 36 26Z M70 34 Q92 40 94 18 Q84 24 74 20 Q84 14 82 4 Q68 10 64 26Z" fill="#d8c3a0" />
      <path d="M24 38 Q50 26 76 38 L68 70 Q50 96 32 70Z" fill="#6a4a33" />
      <ellipse cx="50" cy="76" rx="15" ry="13" fill="#8a6446" />
      <circle cx="44" cy="78" r="2.4" fill={INK} />
      <circle cx="56" cy="78" r="2.4" fill={INK} />
      <Eyes y={50} dx={14} r={3.6} />
    </>
  ),
  souris: (
    <>
      <circle cx="24" cy="30" r="15" fill="#b6b9c4" />
      <circle cx="76" cy="30" r="15" fill="#b6b9c4" />
      <circle cx="24" cy="30" r="9" fill="#efb0bd" />
      <circle cx="76" cy="30" r="9" fill="#efb0bd" />
      <path d="M22 58 Q22 28 50 28 Q78 28 78 58 Q70 90 50 90 Q30 90 22 58Z" fill="#c8cad3" />
      <Eyes y={52} dx={12} r={3.4} />
      <Nose y={70} c="#e58aa0" w={3.6} />
      <path d="M36 72 L16 68 M36 76 L16 80 M64 72 L84 68 M64 76 L84 80" stroke="#8a8c96" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  corbeau: (
    <>
      <path d="M30 30 Q50 4 70 30 Q84 50 72 74 Q50 92 28 74 Q16 50 30 30Z" fill="#2b2b3c" />
      <path d="M40 22 Q50 14 60 22" stroke="#4d4d66" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M38 56 L62 56 L50 90Z" fill="#4a4a5a" />
      <circle cx="36" cy="46" r="6.5" fill="#fff" />
      <circle cx="64" cy="46" r="6.5" fill="#fff" />
      <circle cx="37" cy="47" r="3.4" fill={INK} />
      <circle cx="63" cy="47" r="3.4" fill={INK} />
    </>
  ),
  canard: (
    <>
      <circle cx="50" cy="44" r="30" fill="#2f7d4f" />
      <path d="M22 62 Q50 82 78 62 Q78 88 50 90 Q22 88 22 62Z" fill="#b9bfd0" />
      <ellipse cx="50" cy="66" rx="26" ry="12" fill="#f2b632" />
      <path d="M24 62 Q50 72 76 62" stroke="#f4ecd8" strokeWidth="3" fill="none" />
      <Eyes y={40} dx={14} r={3.6} />
    </>
  ),
};

export function Animal({ id, size = 72, className = '' }: { id: string; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={`portrait ${className}`}
      role="img"
      aria-label={id}
    >
      <defs>
        <radialGradient id="pbg" cx="50%" cy="40%" r="75%">
          <stop offset="0%" stopColor="#2b3f78" />
          <stop offset="100%" stopColor="#141f40" />
        </radialGradient>
        <clipPath id="pclip">
          <circle cx="50" cy="50" r="48" />
        </clipPath>
      </defs>
      <circle cx="50" cy="50" r="48" fill="url(#pbg)" />
      <g clipPath="url(#pclip)">{art[id] ?? art.renard}</g>
      <circle cx="50" cy="50" r="48" fill="none" stroke="#f4ecd8" strokeOpacity="0.55" strokeWidth="2" />
    </svg>
  );
}
