import { useState } from 'react';
import { ANIMALS } from '../shared/animals';

/**
 * Avatars du pack « wen-cartoon » : WebP détourés (marges rognées, silhouette recadrée sur un carré
 * de 256 px) générés à partir des PNG sources de public/assets/wen-cartoon/animals/.
 * Aucun fond ni couleur propre au rôle : l’avatar est neutre.
 */
/**
 * Cadrage par animal dans le médaillon : [taille de l’image en % du diamètre, décalage gauche %, décalage haut %].
 * Calculé pour que la largeur des joues ≈ 80 % du médaillon et que le menton garde une marge de ~6 %,
 * en limitant le dépassement des oreilles et des bois (≈ 20 % au plus). Les PNG ont des marges très différentes,
 * d’où une valeur par espèce plutôt qu’une largeur commune.
 */
const FIT: Record<string, [number, number, number]> = {
  renard: [94, 3.4, 2.7],
  loup: [93, 3.8, 3.5],
  ours: [87, 6.4, 8.9],
  hibou: [88, 6.2, 8.2],
  lapin: [104, -2.0, -7.9],
  cerf: [108, -3.8, -11.5],
  raton: [84, 8.0, 12.0],
  herisson: [85, 7.3, 14.3],
  chat: [88, 5.9, 8.2],
  grenouille: [84, 8.0, 21.2],
  sanglier: [89, 5.5, 7.0],
  ecureuil: [84, 8.0, 14.7],
  chauve: [84, 8.0, 12.7],
  blaireau: [86, 7.2, 13.3],
  loutre: [84, 8.0, 17.0],
  lynx: [103, -1.3, -6.5],
  elan: [106, -3.0, -6.2],
  souris: [100, 0.1, 3.1],
  corbeau: [84, 8.0, 15.0],
  canard: [98, 1.4, -1.3],
};
const DEFAULT_FIT: [number, number, number] = [92, 4, 6];

export const animalSrc = (id: string) => `/assets/wen-cartoon/web/${id}.webp`;

interface AnimalProps {
  id: string;
  size?: number;
  className?: string;
  /** État de jeu : éliminé (désaturé + croix). Indépendant de la connexion et du rôle. */
  eliminated?: boolean;
  /** Connexion (indépendante de l'état de jeu) : true = point vert, false = badge ambre, absent = aucun indicateur. */
  connected?: boolean;
}

/** Croix neutre (jamais liée à un rôle) : contour sombre + rouge désaturé, identique pour tous les rôles. */
function Cross() {
  return (
    <svg className="medal-cross" viewBox="0 0 24 24" aria-hidden focusable="false">
      <path d="M5 5L19 19M19 5L5 19" stroke="#0b0d14" strokeWidth="6" strokeLinecap="round" />
      <path d="M5 5L19 19M19 5L5 19" stroke="#D97772" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** Connecté : petit point vert discret (ni halo ni animation), au même emplacement que le badge ambre. */
function OnlineDot({ size }: { size: number }) {
  const d = Math.max(9, Math.round(size * 0.2));
  return <span className="medal-online" style={{ width: d, height: d }} title="Connecté" aria-hidden />;
}

/** Connexion barrée sur pastille ambre. */
function OfflineBadge({ size }: { size: number }) {
  const d = Math.max(14, Math.round(size * 0.36));
  return (
    <span className="medal-offline" style={{ width: d, height: d }} title="Déconnecté" aria-hidden>
      <svg viewBox="0 0 24 24" width="78%" height="78%" fill="none" stroke="#1d1200" strokeWidth="2.6" strokeLinecap="round">
        <path d="M3.5 9.5a12 12 0 0 1 17 0M7 13a7 7 0 0 1 10 0M10.3 16.4a2.4 2.4 0 0 1 3.4 0" />
        <path d="M4 4l16 16" strokeWidth="3" />
      </svg>
    </span>
  );
}

export function Animal({ id, size = 72, className = '', eliminated = false, connected }: AnimalProps) {
  const offline = connected === false;
  const [failed, setFailed] = useState<string | null>(null);
  const name = ANIMALS.find((a) => a.id === id)?.name ?? id;
  const states = [eliminated ? 'éliminé' : '', offline ? 'déconnecté' : connected ? 'connecté' : ''].filter(Boolean).join(', ');
  const label = states ? `${name} (${states})` : name;
  const cls = `medal ${eliminated ? 'eliminated' : ''} ${className}`;
  const overlays = (
    <>
      {eliminated && <Cross />}
      {offline && <OfflineBadge size={size} />}
      {connected === true && <OnlineDot size={size} />}
    </>
  );
  if (failed === id) {
    // Image manquante : pastille neutre avec l’initiale, sans couleur de rôle.
    return (
      <span
        className={`${cls} portrait-missing`}
        style={{ width: size, height: size, fontSize: size * 0.45 }}
        role="img"
        aria-label={label}
      >
        {name.charAt(0)}
        {overlays}
      </span>
    );
  }
  const fit = FIT[id] ?? DEFAULT_FIT;
  // Médaillon circulaire opaque ; l’image déborde légèrement (oreilles, bois) sans être coupée.
  return (
    <span className={cls} style={{ width: size, height: size }}>
      <img
        src={animalSrc(id)}
        alt={label}
        decoding="async"
        draggable={false}
        className="portrait"
        style={{ objectFit: 'contain', width: `${fit[0]}%`, height: `${fit[0]}%`, left: `${fit[1]}%`, top: `${fit[2]}%` }}
        onError={() => setFailed(id)}
      />
      {overlays}
    </span>
  );
}
