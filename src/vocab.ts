/** Closed vocabulary. The on-device model picks from these; it cannot invent new kinds. */
export const ROOMS = ['living room', 'bedroom', 'kitchen', 'dining room', 'bathroom', 'office', 'hallway', 'garage', 'outdoor', 'other'] as const;
export type Room = (typeof ROOMS)[number];

export const KINDS = [
  'sofa', 'armchair', 'chair', 'stool', 'bench', 'ottoman', 'coffee table', 'side table', 'dining table', 'desk',
  'bed', 'nightstand', 'wardrobe', 'dresser', 'bookshelf', 'cabinet', 'television', 'computer monitor', 'laptop',
  'desktop computer', 'printer', 'speaker', 'headphones', 'game console', 'camera', 'refrigerator', 'oven or stove',
  'microwave', 'dishwasher', 'washing machine', 'toaster', 'kettle', 'coffee machine', 'blender', 'table lamp',
  'floor lamp', 'ceiling or wall light', 'rug', 'curtains', 'framed art', 'mirror', 'vase', 'potted plant', 'books',
  'clock', 'piano', 'guitar', 'bicycle', 'cushions or throws', 'bedding', 'towels', 'shoes', 'clothes or bags',
  'toys', 'air conditioner or heater',
] as const;
export type Kind = (typeof KINDS)[number];

export const isKind = (k: string): k is Kind => (KINDS as readonly string[]).includes(k);
export const isRoom = (r: string): r is Room => (ROOMS as readonly string[]).includes(r);

/** Everyday words for a kind, for search. Same table on Android (`Vocab.kt`) and iOS (`Vocab.swift`). */
export const KIND_ALIASES: Record<string, readonly Kind[]> = {
  couch: ['sofa'], settee: ['sofa'], loveseat: ['sofa'], recliner: ['armchair'],
  table: ['coffee table', 'side table', 'dining table'], bedside: ['nightstand'],
  closet: ['wardrobe'], armoire: ['wardrobe'], drawers: ['dresser'], bookcase: ['bookshelf'], shelf: ['bookshelf'], shelves: ['bookshelf'],
  tv: ['television'], telly: ['television'], monitor: ['computer monitor'], screen: ['computer monitor', 'television'],
  computer: ['desktop computer', 'laptop'], pc: ['desktop computer'], macbook: ['laptop'], notebook: ['laptop'],
  playstation: ['game console'], xbox: ['game console'], nintendo: ['game console'], console: ['game console'],
  headset: ['headphones'], earphones: ['headphones'], earbuds: ['headphones'], airpods: ['headphones'],
  fridge: ['refrigerator'], freezer: ['refrigerator'], stove: ['oven or stove'], oven: ['oven or stove'], cooker: ['oven or stove'], range: ['oven or stove'],
  washer: ['washing machine'], espresso: ['coffee machine'],
  lamp: ['table lamp', 'floor lamp'], light: ['ceiling or wall light', 'table lamp', 'floor lamp'], chandelier: ['ceiling or wall light'],
  carpet: ['rug'], drapes: ['curtains'], blinds: ['curtains'],
  painting: ['framed art'], picture: ['framed art'], print: ['framed art'], poster: ['framed art'], art: ['framed art'],
  plant: ['potted plant'], book: ['books'], bike: ['bicycle'],
  cushion: ['cushions or throws'], throw: ['cushions or throws'], pillow: ['cushions or throws', 'bedding'],
  duvet: ['bedding'], sheets: ['bedding'], blanket: ['bedding'], quilt: ['bedding'],
  sneakers: ['shoes'], boots: ['shoes'], trainers: ['shoes'],
  clothes: ['clothes or bags'], shirt: ['clothes or bags'], jacket: ['clothes or bags'], coat: ['clothes or bags'], dress: ['clothes or bags'], bag: ['clothes or bags'], handbag: ['clothes or bags'],
  heater: ['air conditioner or heater'], ac: ['air conditioner or heater'], fan: ['air conditioner or heater'],
};

/** Everyday words for a room, for search. */
export const ROOM_ALIASES: Record<string, Room> = {
  lounge: 'living room', 'sitting room': 'living room', 'family room': 'living room', den: 'living room',
  study: 'office', bath: 'bathroom', restroom: 'bathroom', hall: 'hallway', entryway: 'hallway',
  garden: 'outdoor', yard: 'outdoor', patio: 'outdoor', porch: 'outdoor', balcony: 'outdoor', dining: 'dining room',
};
