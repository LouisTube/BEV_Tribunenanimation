import { describe, expect, it } from 'vitest';
import plan from '../src/data/hall.json';
import { checkPlan, sameSeats, seatsOf } from '../shared/plan.js';
import { createHall } from '../src/seating.js';
import layout from './ticketseite-layout.json';

const rows = (...cells) => ({ rows: cells.map((c, i) => ({ label: 'ABCDEFGHIJKL'[i], cells: c.padEnd(27, '.') })) });

describe('createHall', () => {
  it('zählt Plätze je Reihe von links durch, Gänge zählen nicht mit', () => {
    const hall = createHall(rows('....11', '11..11'));
    expect(hall.rows[1].seats.map((s) => [s.id, s.column])).toEqual([['B-1', 0], ['B-2', 1], ['B-3', 4], ['B-4', 5]]);
    expect(hall.byId.get('A-1').x).toBeCloseTo(hall.byId.get('B-3').x);
    expect(hall.byId.get('B-4').x).toBeCloseTo(-hall.byId.get('B-1').x);
  });
  it('stellt Reihe A auf den Boden und lässt die Tribüne nach hinten ansteigen', () => {
    const hall = createHall(rows('11', '11', '11'));
    expect(hall.rows.map((r) => r.type)).toEqual(['chair', 'cinema', 'cinema']);
    expect(hall.rows[0].y).toBe(0);
    expect(hall.rows[2].y).toBeGreaterThan(hall.rows[1].y);
    expect(hall.rows[2].z).toBeGreaterThan(hall.rows[1].z);
  });
  it('lässt leere Reihen weg, behält aber deren Stufe', () => {
    const full = createHall(rows('11', '11', '11', '11'));
    const hall = createHall(rows('', '11', '', '11'));
    expect(hall.rows.map((r) => [r.label, r.index])).toEqual([['B', 0], ['D', 1]]);
    expect(hall.rows[1].y).toBe(full.rows[3].y);
    expect(hall.byId.get('D-1').rowIndex).toBe(1);
  });
  it('kennzeichnet die Kategorien', () => {
    const { byId } = createHall(rows('12345'));
    expect(['A-3', 'A-4', 'A-5'].map((id) => { const s = byId.get(id); return [s.wheelchair, s.blocked, s.hearing]; })).toEqual([[true, false, false], [false, true, false], [false, false, true]]);
  });
});

describe('Sitzplan vom 23.12.2026', () => {
  const hall = createHall(plan);
  const ids = (test) => hall.seats.filter(test).map((s) => s.id);
  it('stimmt Platz für Platz mit der Vorlage der Ticketseite überein', () => {
    expect(hall.rows.map((r) => r.label)).toEqual(Object.keys(layout));
    for (const row of hall.rows) {
      const cells = Array(27).fill(0);
      for (const s of row.seats) cells[s.column] = s.number;
      expect(cells, `Reihe ${row.label}`).toEqual(layout[row.label]);
    }
    expect(hall.seats).toHaveLength(268);
  });
  it('sperrt den Block mit den Plätzen 1 bis 4 in den Reihen B bis L', () => {
    expect(ids((s) => s.blocked)).toHaveLength(44);
    expect(ids((s) => s.blocked)).toEqual(ids((s) => s.row !== 'A' && s.number <= 4));
  });
  it('kennt sechs Rollstuhlplätze in Reihe A', () => {
    expect(ids((s) => s.wheelchair)).toEqual(['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6']);
  });
});

describe('Planprüfung', () => {
  it('nimmt nur vollständige, lesbare Pläne an', () => {
    expect(seatsOf(checkPlan(plan))).toHaveLength(268);
    expect(() => checkPlan({ rows: plan.rows.slice(1) })).toThrow(/zwölf/);
    expect(() => checkPlan({ rows: plan.rows.map((r) => ({ ...r, cells: '.'.repeat(27) })) })).toThrow(/keine Plätze/);
    expect(() => checkPlan({ rows: plan.rows.map((r) => ({ ...r, cells: `9${r.cells.slice(1)}` })) })).toThrow(/Reihe A/);
  });
  it('unterscheidet neue Kategorien von neuen Plätzen', () => {
    expect(sameSeats(rows('11.'), rows('14.'))).toBe(true);
    expect(sameSeats(rows('11.'), rows('111'))).toBe(false);
  });
});
