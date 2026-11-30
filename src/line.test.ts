import { describe, expect, it } from 'vitest';
import { parseLineOnDevice as p } from './line';

/** Same cases on Android (`LineTest.kt`) and iOS (`LineTests.swift`). */
describe('parseLineOnDevice', () => {
  it('grey sofa, living room', () => expect(p('grey sofa, living room')).toEqual({ room: 'living room', kind: 'sofa', name: 'Grey sofa', count: 1 }));
  it('four red dining chairs in the dining room', () => expect(p('four red dining chairs in the dining room')).toEqual({ room: 'dining room', kind: 'chair', name: 'Red dining chairs', count: 4 }));
  it("Mum's Yamaha upright piano", () => expect(p("Mum's Yamaha upright piano")).toEqual({ room: 'other', kind: 'piano', name: "Mum's Yamaha upright piano", count: 1 }));
  it('2 lamps bedroom $45', () => expect(p('2 lamps bedroom $45')).toEqual({ room: 'bedroom', kind: 'table lamp', name: 'Lamps', count: 2, usd: 45 }));
  it('something unknown', () => expect(p('something unknown')).toEqual({ room: 'other', kind: 'other', name: 'Something unknown', count: 1 }));
  it("Mum's Yamaha piano, living room", () => expect(p("Mum's Yamaha piano, living room")).toEqual({ room: 'living room', kind: 'piano', name: "Mum's Yamaha piano", count: 1 }));
  it('a size is not a count', () => expect(p('65 inch Samsung TV in the lounge')).toEqual({ room: 'living room', kind: 'television', name: '65 inch Samsung TV', count: 1 }));
  it('a model number is not a count', () => expect(p('iPhone 13')).toEqual({ room: 'other', kind: 'phone', name: 'iPhone 13', count: 1 }));
  it('a pair of', () => expect(p('a pair of floor lamps, office')).toEqual({ room: 'office', kind: 'floor lamp', name: 'Floor lamps', count: 2 }));
  it('a room word inside the name stays', () => expect(p('office chair')).toEqual({ room: 'office', kind: 'chair', name: 'Office chair', count: 1 }));
  it('a kind wins over a room word inside it', () => expect(p('oak dining table')).toEqual({ room: 'other', kind: 'dining table', name: 'Oak dining table', count: 1 }));
  it('everyday words', () => expect(p('Sony telly in my bedroom')).toEqual({ room: 'bedroom', kind: 'television', name: 'Sony telly', count: 1 }));
  it('a total price is split per piece', () => expect(p('3 stools kitchen $150 for all')).toEqual({ room: 'kitchen', kind: 'stool', name: 'Stools', count: 3, usd: 50 }));
  it('price in words, thousands', () => expect(p('Kitchen: Bosch dishwasher, 1,200 dollars')).toEqual({ room: 'kitchen', kind: 'dishwasher', name: 'Bosch dishwasher', count: 1, usd: 1200 }));
  it('times sign', () => expect(p('dining chairs x6')).toEqual({ room: 'dining room', kind: 'chair', name: 'Dining chairs', count: 6 }));
  it('lead-in words go', () => expect(p('we had a Dyson vacuum')).toEqual({ room: 'other', kind: 'vacuum cleaner', name: 'Dyson vacuum', count: 1 }));
  it('a room alone keeps the words', () => expect(p('living room')).toEqual({ room: 'living room', kind: 'other', name: 'Living room', count: 1 }));
});
