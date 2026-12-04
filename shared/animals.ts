export const ANIMALS = [
  { id: 'renard', name: 'Renard' },
  { id: 'loup', name: 'Loup' },
  { id: 'ours', name: 'Ours' },
  { id: 'hibou', name: 'Hibou' },
  { id: 'lapin', name: 'Lapin' },
  { id: 'cerf', name: 'Cerf' },
  { id: 'raton', name: 'Raton laveur' },
  { id: 'herisson', name: 'Hérisson' },
  { id: 'chat', name: 'Chat sauvage' },
  { id: 'grenouille', name: 'Grenouille' },
  { id: 'sanglier', name: 'Sanglier' },
  { id: 'ecureuil', name: 'Écureuil' },
  { id: 'chauve', name: 'Chauve-souris' },
  { id: 'blaireau', name: 'Blaireau' },
  { id: 'loutre', name: 'Loutre' },
  { id: 'lynx', name: 'Lynx' },
  { id: 'elan', name: 'Élan' },
  { id: 'souris', name: 'Souris' },
  { id: 'corbeau', name: 'Corbeau' },
  { id: 'canard', name: 'Canard' },
] as const;

export const ANIMAL_IDS: string[] = ANIMALS.map((a) => a.id);
export const MAX_PLAYERS = ANIMALS.length;
