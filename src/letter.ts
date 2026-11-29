/**
 * The cover letter that goes with the contents list.
 * The model sees only the kept items (room, name, count, price): never a photo, name, address, insurer or policy number.
 * Those stay on this device and replace the placeholders after the letter comes back.
 */
import { lineTotal, unitPrice, type Item } from './inventory';

export const PLACEHOLDERS = { name: '[YOUR NAME]', insurer: '[INSURER]', policy: '[POLICY NUMBER]' } as const;

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** One line per kept item, grouped by room, in the order the list shows them. */
export function letterLines(items: Item[]): string[] {
  const kept = items.filter((i) => i.decision === 'keep');
  const rooms = [...new Set(kept.map((i) => i.room))];
  return rooms.flatMap((room) => [
    `${room[0].toUpperCase()}${room.slice(1)}:`,
    ...kept.filter((i) => i.room === room).map((i) => {
      const name = [i.price?.make, i.price?.model].filter(Boolean).join(' ') || i.label || i.kind;
      const u = unitPrice(i);
      return `- ${name} x${i.count}${u === undefined ? ', not priced yet' : `, ${money(lineTotal(i))}`}`;
    }),
  ]);
}

/** The numbers stated for the model, so a small on-device model never has to count or add. */
export function counts(items: Item[], listed: number): string {
  const kept = items.filter((i) => i.decision === 'keep');
  const pieces = kept.reduce((s, i) => s + i.count, 0);
  const priced = kept.filter((i) => unitPrice(i) !== undefined).length;
  const head = `Lines on the list: ${kept.length} (${pieces} pieces in all)`;
  if (!priced) return `${head}\nPrices: not added yet, to follow`;
  return `${head}\nLines priced: ${priced} of ${kept.length}\nTotal of the priced lines: ${money(listed)}`;
}

export function letterPrompt(items: Item[], listed: number): string {
  return `Write a short, plain cover letter from a policyholder to their home insurer, sent with the itemised contents list for a claim after their home was lost.
Start with "Dear ${PLACEHOLDERS.insurer}," and sign off with "${PLACEHOLDERS.name}". Mention the policy as ${PLACEHOLDERS.policy}. Keep those placeholders exactly as written.
Say the attached list was rebuilt room by room from the family's own photos, with a photo behind each line where one exists, and that replacement prices are for new items today. Ask the insurer to confirm receipt and to say in writing if any line needs more proof.
Use the counts and total exactly as given below; do not count or add anything yourself. Name no item unless it is one of the three most expensive. No legal claims, no threats, no emotional language. Under 200 words. Plain text, no markdown.

${counts(items, listed)}
Items:
${letterLines(items).join('\n')}`;
}

/** Puts the owner's own details in, on this device. A blank detail keeps its placeholder, so the gap is visible. */
export function fillLetter(text: string, d: { name: string; insurer: string; policy: string }): string {
  return text.trimEnd()
    .split(PLACEHOLDERS.name).join(d.name.trim() || PLACEHOLDERS.name)
    .split(PLACEHOLDERS.insurer).join(d.insurer.trim() || PLACEHOLDERS.insurer)
    .split(PLACEHOLDERS.policy).join(d.policy.trim() || PLACEHOLDERS.policy);
}
