/**
 * One page of course material as an ordered list of blocks.
 * Array order is reading order. Both the on-device and the cloud path
 * return exactly this shape.
 */
export type BlockType = 'heading' | 'paragraph' | 'list' | 'table' | 'figure' | 'equation';

export interface Block {
  type: BlockType;
  /** heading: 1–3 */
  level?: number;
  /** heading, paragraph, table caption, equation spoken form */
  text?: string;
  /** list */
  ordered?: boolean;
  items?: string[];
  /** table */
  headers?: string[];
  rows?: string[][];
  /** figure */
  description?: string;
}

export interface PageStructure {
  blocks: Block[];
  needsCloud: boolean;
  /** Short reason, e.g. "dense table", "chart with data", "equations". */
  needsCloudReason?: string;
}

export const BLOCK_TYPES: BlockType[] = ['heading', 'paragraph', 'list', 'table', 'figure', 'equation'];

/**
 * Plain JSON schema, used for both paths: `responseConstraint` on-device
 * (Chrome Prompt API) and `responseSchema` in the cloud.
 * https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output
 */
const str = { type: 'string' };
const strArray = { type: 'array', items: str };
export const pageSchema = {
  type: 'object',
  properties: {
    blocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: BLOCK_TYPES },
          level: { type: 'integer' },
          text: str,
          ordered: { type: 'boolean' },
          items: strArray,
          headers: strArray,
          rows: { type: 'array', items: strArray },
          description: str,
        },
        required: ['type'],
      },
    },
    needsCloud: { type: 'boolean' },
    needsCloudReason: str,
  },
  required: ['blocks', 'needsCloud'],
};

/** Same text on both paths: the Web adapter drops systemInstruction on-device. */
export const PAGE_PROMPT = `You are restructuring one page of university course material for a blind student using a screen reader.
Look at the page image and return its content as blocks in the order a sighted reader would read it (respect columns; skip running headers, footers and page numbers).
Block types:
- heading: section titles, with level 1 (page title), 2 or 3.
- paragraph: body text, copied faithfully.
- list: bulleted or numbered items; ordered=true for numbered.
- table: headers = column header cells, rows = data rows, text = caption if any.
- figure: description = one or two sentences saying what the figure shows and its main takeaway, not its colours.
- equation: text = the equation as it would be read aloud.
Set needsCloud=true, with a short needsCloudReason, only if this page has a dense table (more than about 6 rows or 5 columns), a chart whose data values must be read out, or mathematical notation you cannot transcribe reliably. Otherwise needsCloud=false.
Return only JSON matching the schema.`;

/** Defensive parse: model output is untrusted. Drops malformed blocks. */
export function parsePage(json: string): PageStructure {
  const raw = JSON.parse(json) as Partial<PageStructure>;
  if (!raw || !Array.isArray(raw.blocks)) throw new Error('Response has no blocks');
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : undefined);
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter((s): s is string => !!s) : undefined);
  const blocks: Block[] = [];
  for (const b of raw.blocks as Block[]) {
    if (!b || !BLOCK_TYPES.includes(b.type)) continue;
    const out: Block = { type: b.type };
    if (b.type === 'heading') out.level = Math.min(3, Math.max(1, Math.round(Number(b.level) || 2)));
    const text = str(b.text);
    if (text) out.text = text;
    if (b.type === 'list') {
      out.ordered = b.ordered === true;
      out.items = strs(b.items) ?? [];
      if (!out.items.length) continue;
    }
    if (b.type === 'table') {
      out.headers = strs(b.headers) ?? [];
      out.rows = Array.isArray(b.rows) ? b.rows.map((r) => (Array.isArray(r) ? r.map((c) => str(c) ?? '') : [])).filter((r) => r.length) : [];
      if (!out.headers.length && !out.rows.length) continue;
    }
    if (b.type === 'figure') {
      out.description = str(b.description) ?? text;
      if (!out.description) continue;
    }
    if ((b.type === 'heading' || b.type === 'paragraph' || b.type === 'equation') && !out.text) continue;
    blocks.push(out);
  }
  return {
    blocks,
    needsCloud: raw.needsCloud === true,
    needsCloudReason: str(raw.needsCloudReason),
  };
}
