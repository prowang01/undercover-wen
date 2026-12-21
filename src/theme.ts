/**
 * Réglage d’événement (le seul) : true pendant l’édition « Noël au camp » (décor enneigé et titre),
 * false pour revenir au camp classique. Le logo, la charte Wen et les portraits n’en dépendent pas.
 * Les deux décors ont la même taille (1672 × 941) et le même foyer, donc le placement des joueurs est identique.
 */
export const NOEL_AU_CAMP = true;

export const EVENT_TITLE: string | null = NOEL_AU_CAMP ? 'Noël au camp' : null;
export const CAMP_BG = NOEL_AU_CAMP ? '/assets/wen/camps/camp-noel.webp' : '/assets/wen-cartoon/web/camp-night.webp';
export const LOGO_SRC = '/assets/wen/branding/logo-wen.webp';
