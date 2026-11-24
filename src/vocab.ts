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
