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

export function Animal({ id, size = 72, className = '' }: { id: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const name = ANIMALS.find((a) => a.id === id)?.name ?? id;
  if (failed === id) {
    // Image manquante : pastille neutre avec l’initiale, sans couleur de rôle.
    return (
      <span className={`medal portrait-missing ${className}`} style={{ width: size, height: size, fontSize: size * 0.45 }} role="img" aria-label={name}>
        {name.charAt(0)}
      </span>
    );
  }
  const fit = FIT[id] ?? DEFAULT_FIT;
  // Médaillon circulaire opaque ; l’image déborde légèrement (oreilles, bois) sans être coupée.
  return (
    <span className={`medal ${className}`} style={{ width: size, height: size }}>
      <img
        src={animalSrc(id)}
        alt={name}
        decoding="async"
        draggable={false}
        className="portrait"
        style={{ objectFit: 'contain', width: `${fit[0]}%`, height: `${fit[0]}%`, left: `${fit[1]}%`, top: `${fit[2]}%` }}
        onError={() => setFailed(id)}
      />
    </span>
  );
}
