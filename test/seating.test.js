import { describe, expect, it } from 'vitest';
import hallData from '../src/data/hall.json';
import layout from './ticketseite-layout.json';
import { createHall, demoBookings, parseSeats } from '../src/seating.js';

describe('parseSeats', () => {
  it('liest absteigende und aufsteigende Bereiche', () => {
    expect(parseSeats('4-1')).toEqual([4, 3, 2, 1]);
    expect(parseSeats('1-3')).toEqual([1, 2, 3]);
  });
  it('liest Lücken und einzelne Plätze', () => {
    expect(parseSeats('9-7, 4, 2-1')).toEqual([9, 8, 7, 4, 2, 1]);
  });
  it('nimmt fertige Listen an', () => {
    expect(parseSeats([3, 1])).toEqual([3, 1]);
  });
  it('lehnt Unlesbares und Doppeltes ab', () => {
    expect(() => parseSeats('a-3')).toThrow(/a-3/);
    expect(() => parseSeats('3-1,2')).toThrow(/doppelt/);
  });
});

describe('createHall', () => {
  const hall = createHall({
    rows: [
      { label: '1', type: 'chair', seats: '3-1' },
      { label: '2', type: 'cinema', seats: '4-1' },
      { label: '3', type: 'cinema', seats: '4-1' },
    ],
  });
  it('vergibt eindeutige Kennungen', () => {
    expect(hall.seats.map((s) => s.id)).toContain('2-4');
    expect(new Set(hall.seats.map((s) => s.id)).size).toBe(11);
    expect(hall.byId.get('1-3').number).toBe(3);
  });
  it('setzt gleiche Nummern in dieselbe Spalte und zentriert den Block', () => {
    expect(hall.byId.get('1-1').x).toBeCloseTo(hall.byId.get('3-1').x);
    expect(hall.byId.get('2-4').x).toBeCloseTo(-hall.byId.get('2-1').x);
    expect(hall.byId.get('2-4').x).toBeGreaterThan(0);
  });
  it('lässt die Reihen nach hinten ansteigen', () => {
    expect(hall.byId.get('1-1').y).toBe(0);
    expect(hall.byId.get('3-1').y).toBeGreaterThan(hall.byId.get('2-1').y);
    expect(hall.byId.get('3-1').z).toBeGreaterThan(hall.byId.get('2-1').z);
  });
  it('hält Gänge frei, ohne die Zählung zu unterbrechen', () => {
    const h = createHall({ rows: [{ label: 'A', offset: 4, seats: '1-2' }, { label: 'B', seats: '1-2, _2, 3-4' }] });
    expect(h.rows[1].seats.map((s) => [s.number, s.column])).toEqual([[1, 1], [2, 2], [3, 5], [4, 6]]);
    expect(h.byId.get('A-1').x).toBeCloseTo(h.byId.get('B-3').x);
  });
  it('stimmt Platz für Platz mit der Vorlage der Ticketseite überein', () => {
    const real = createHall(hallData);
    expect(real.rows.map((r) => r.label)).toEqual(Object.keys(layout));
    for (const row of real.rows) {
      const cells = Array(27).fill(0);
      for (const s of row.seats) cells[s.column - 1] = s.number;
      expect(cells, `Reihe ${row.label}`).toEqual(layout[row.label]);
    }
    expect(real.seats).toHaveLength(268);
  });
  it('lehnt doppelte Reihen ab', () => {
    expect(() => createHall({ rows: [{ label: '1', seats: '1' }, { label: '1', seats: '2' }] })).toThrow(/Reihe 1/);
  });
  it('liest die mitgelieferte Saaldatei', () => {
    const real = createHall(hallData);
    expect(real.rows).toHaveLength(hallData.rows.length);
    expect(real.seats.length).toBe(hallData.rows.reduce((n, r) => n + parseSeats(r.seats).length, 0));
  });
});

describe('demoBookings', () => {
  const hall = createHall(hallData);
  it('ist reproduzierbar und trifft ungefähr den Anteil', () => {
    const a = demoBookings(hall, 0.4, 49);
    expect([...a]).toEqual([...demoBookings(hall, 0.4, 49)]);
    expect(a.size / hall.seats.length).toBeGreaterThan(0.33);
    expect(a.size / hall.seats.length).toBeLessThan(0.47);
    for (const id of a) expect(hall.byId.has(id)).toBe(true);
  });
});
