/**
 * Catalogue des portraits (charte Wen, permanents) : l’id est aussi le nom du fichier
 * public/assets/wen/animaux/<id>.webp. Le même id sert au salon, au camp, au carnet et à la carte privée.
 * La capacité d’un salon (MAX_PLAYERS, shared/types.ts) est indépendante de la taille de ce catalogue ;
 * un test vérifie seulement qu’il y a au moins autant d’animaux que de places.
 */
export const ANIMALS = [
  { id: 'alligator', name: 'Alligator' },
  { id: 'boeuf', name: 'Bœuf' },
  { id: 'carpe-koi', name: 'Carpe koï' },
  { id: 'cerf-sika', name: 'Cerf sika' },
  { id: 'cheval', name: 'Cheval' },
  { id: 'chevre', name: 'Chèvre' },
  { id: 'chien', name: 'Chien' },
  { id: 'cochon', name: 'Cochon' },
  { id: 'coq', name: 'Coq' },
  { id: 'dragon', name: 'Dragon' },
  { id: 'elephant', name: 'Éléphant' },
  { id: 'faisan-dore', name: 'Faisan doré' },
  { id: 'grue', name: 'Grue' },
  { id: 'lapin-jade', name: 'Lapin de jade' },
  { id: 'leopard-des-neiges', name: 'Léopard des neiges' },
  { id: 'ours-a-collier', name: 'Ours à collier' },
  { id: 'panda', name: 'Panda' },
  { id: 'panda-roux', name: 'Panda roux' },
  { id: 'pangolin', name: 'Pangolin' },
  { id: 'paon', name: 'Paon' },
  { id: 'rat', name: 'Rat' },
  { id: 'renard', name: 'Renard' },
  { id: 'serpent', name: 'Serpent' },
  { id: 'singe', name: 'Singe' },
  { id: 'tigre', name: 'Tigre' },
] as const;

export const ANIMAL_IDS: string[] = ANIMALS.map((a) => a.id);
