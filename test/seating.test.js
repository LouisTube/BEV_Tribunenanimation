import { describe, expect, it } from 'vitest';
import hallData from '../src/data/hall.json';
import layout from './ticketseite-layout.json';
import bookings from '../src/data/bookings.json';
import { bookedFrom, createHall, parseSeats } from '../src/seating.js';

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

describe('Sitzplan vom 23.12.2026', () => {
  const real = createHall(hallData);
  const booked = bookedFrom(real, bookings);
  const ids = (test) => real.seats.filter(test).map((s) => s.id);
  it('sperrt den Block mit den Plätzen 1 bis 4 in den Reihen B bis L', () => {
    const blocked = ids((s) => s.blocked);
    expect(blocked).toHaveLength(44);
    expect(blocked).toEqual(ids((s) => s.row !== 'A' && s.number <= 4));
  });
  it('kennt sechs Rollstuhlplätze in Reihe A', () => {
    expect(ids((s) => s.wheelchair)).toEqual(['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6']);
  });
  it('übernimmt die 14 vergebenen Plätze', () => {
    expect([...booked]).toEqual(['B-5', 'B-6', 'B-7', 'B-8', 'B-9', 'B-10', 'B-11', 'C-11', 'C-12', 'C-13', 'C-14', 'C-15', 'D-13', 'D-14']);
  });
  it('meldet Plätze, die es nicht gibt', () => {
    expect(() => bookedFrom(real, { K: '22' })).toThrow(/K-22/);
    expect(() => bookedFrom(real, { Z: '1' })).toThrow(/Z-1/);
    expect(() => createHall({ rows: [{ label: 'A', seats: '1-3', blocked: '4' }] })).toThrow(/A.*4/);
  });
});
