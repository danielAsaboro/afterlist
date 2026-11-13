import type { PageAnalyzer } from './analyzer';
import type { PageStructure } from './schema';

/**
 * DEV ONLY (`?fixture` on the dev server). Canned output so the reading view
 * can be exercised in a browser without the on-device model. No model runs.
 * The UI labels every page from this analyzer as a fixture.
 */
const plain: PageStructure = {
  needsCloud: false,
  blocks: [
    { type: 'heading', level: 1, text: 'Week 3: Supply and demand' },
    { type: 'paragraph', text: 'A market is in equilibrium when the quantity supplied equals the quantity demanded.' },
    { type: 'heading', level: 2, text: 'Key terms' },
    { type: 'list', ordered: false, items: ['Demand curve', 'Supply curve', 'Equilibrium price'] },
    { type: 'figure', description: 'A line chart with a falling demand curve and a rising supply curve crossing at a price of 4 dollars.' },
  ],
};
const dense: PageStructure = {
  needsCloud: true,
  needsCloudReason: 'dense table',
  blocks: [
    { type: 'heading', level: 2, text: 'Table 3.1 Price and quantity' },
    { type: 'table', text: 'Quantity by price', headers: ['Price', 'Demanded', 'Supplied'], rows: [['$2', '120', '40'], ['$4', '80', '80'], ['$6', '40', '120']] },
    { type: 'equation', text: 'Q d equals 160 minus 20 P' },
  ],
};

export function createFixtureAnalyzer(): PageAnalyzer {
  let n = 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return {
    label: 'Fixture',
    fixture: true,
    cloudReady: true,
    async firstPass() {
      await wait(400);
      return { page: n++ % 2 ? dense : plain, source: 'on_device', ms: 400 };
    },
    async cloudPass() {
      await wait(600);
      return { page: { ...dense, needsCloud: false }, source: 'in_cloud', ms: 600 };
    },
  };
}
