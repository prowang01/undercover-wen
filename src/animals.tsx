import { useState } from 'react';
import { ANIMALS } from '../shared/animals';

/**
 * Portraits de la charte Wen : WebP 256 × 256 détourés, tous cadrés de la même façon (tête et col, marge ≈ 7 px),
 * dans public/assets/wen/animaux/<id>.webp. Aucun fond ni couleur propre au rôle : l’avatar est neutre.
 * Cadrage commun dans le médaillon : [taille de l’image en % du diamètre, décalage gauche %, décalage haut %].
 * À 90 %, les oreilles, bois, crêtes et cols restent dans le cercle et lisibles dès 32 px.
 */
const FIT: [number, number, number] = [90, 5, 4];

export const animalSrc = (id: string) => `/assets/wen/animaux/${id}.webp`;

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
  // Médaillon circulaire opaque ; le portrait (oreilles, bois et col compris) reste dans le cercle.
  return (
    <span className={cls} style={{ width: size, height: size }}>
      <img
        src={animalSrc(id)}
        alt={label}
        decoding="async"
        draggable={false}
        className="portrait"
        style={{ objectFit: 'contain', width: `${FIT[0]}%`, height: `${FIT[0]}%`, left: `${FIT[1]}%`, top: `${FIT[2]}%` }}
        onError={() => setFailed(id)}
      />
      {overlays}
    </span>
  );
}
