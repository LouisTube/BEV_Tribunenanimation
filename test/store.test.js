import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHall } from '../src/seating.js';
import { createStore } from '../src/store.js';

const hall = createHall({ maxSeatsPerBooking: 3, rows: [{ label: '1', seats: '6-1' }] });
function memory() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
let storage;
let store;
beforeEach(() => {
  storage = memory();
  store = createStore({ hall, booked: new Set(['1-6']), storage });
});

describe('Auswahl', () => {
  it('wählt freie Plätze an und wieder ab', () => {
    expect(store.toggle('1-1')).toEqual({ ok: true, selected: true });
    expect(store.status('1-1')).toBe('selected');
    expect(store.toggle('1-1')).toEqual({ ok: true, selected: false });
    expect(store.status('1-1')).toBe('free');
  });
  it('weist gebuchte und unbekannte Plätze ab', () => {
    expect(store.toggle('1-6')).toEqual({ ok: false, reason: 'booked' });
    expect(store.toggle('9-9')).toEqual({ ok: false, reason: 'unknown' });
  });
  it('begrenzt die Anzahl', () => {
    ['1-1', '1-2', '1-3'].forEach(store.toggle);
    expect(store.toggle('1-4')).toEqual({ ok: false, reason: 'limit' });
    expect(store.selected()).toHaveLength(3);
  });
  it('sortiert nach Reihe und Platz und meldet Änderungen', () => {
    const fn = vi.fn();
    store.subscribe(fn);
    store.toggle('1-3');
    store.toggle('1-1');
    expect(store.selected().map((s) => s.id)).toEqual(['1-1', '1-3']);
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('zählt freie Plätze ohne die ausgewählten', () => {
    store.toggle('1-1');
    expect(store.freeCount()).toBe(4);
  });
});

describe('Gesperrte Plätze und Rollstuhlplätze', () => {
  const special = createHall({ rows: [{ label: 'A', seats: '1-4', blocked: '4', wheelchair: '1' }] });
  it('lässt gesperrte Plätze nicht buchen und zählt sie nicht als frei', () => {
    const s = createStore({ hall: special });
    expect(s.status('A-4')).toBe('blocked');
    expect(s.toggle('A-4')).toEqual({ ok: false, reason: 'blocked' });
    expect(s.freeCount()).toBe(3);
  });
  it('führt Rollstuhlplätze als Anfrage', async () => {
    const s = createStore({ hall: special });
    s.toggle('A-1');
    s.toggle('A-2');
    expect((await s.reserve({ name: 'A', email: 'a@b.de' })).requested).toEqual(['A-1']);
  });
});

describe('Reservierung', () => {
  it('bucht die Auswahl, leert sie und überlebt ein Neuladen', async () => {
    store.toggle('1-2');
    const r = await store.reserve({ name: 'Ada', email: 'ada@example.org' });
    expect(r.seats).toEqual(['1-2']);
    expect(r.code).toMatch(/^49-[A-Z2-9]{6}$/);
    expect(store.selected()).toEqual([]);
    expect(store.status('1-2')).toBe('booked');
    const again = createStore({ hall, booked: new Set(), storage });
    expect(again.status('1-2')).toBe('booked');
  });
  it('speichert keine Kontaktdaten', async () => {
    store.toggle('1-2');
    await store.reserve({ name: 'Ada', email: 'ada@example.org' });
    expect(storage.getItem('bev.reservations')).not.toMatch(/ada/i);
  });
  it('lehnt eine leere Auswahl ab', async () => {
    await expect(store.reserve({ name: 'A', email: 'a@b.de' })).rejects.toThrow(/Platz/);
  });
  it('bemerkt Plätze, die in einem anderen Tab vergeben wurden', async () => {
    const other = createStore({ hall, booked: new Set(), storage });
    store.toggle('1-2');
    other.toggle('1-2');
    await other.reserve({ name: 'B', email: 'b@b.de' });
    await expect(store.reserve({ name: 'A', email: 'a@b.de' })).rejects.toThrow(/vergeben/);
    expect(store.status('1-2')).toBe('booked');
  });
  it('kommt mit kaputtem Speicher zurecht', () => {
    storage.setItem('bev.reservations', '{kaputt');
    expect(() => createStore({ hall, booked: new Set(), storage })).not.toThrow();
  });
  it.each([
    ['null'],
    ['{"seats":["1-2"]}'],
    ['[null, 7, "x", {"seats":"1-2"}, {"seats":{"length":3}}]'],
    ['[{"seats":[null, {}, ["1-2"], "__proto__", "9-9"]}]'],
    ['{"__proto__":{"seats":["1-2"]}}'],
  ])('übergeht fremde Inhalte im Speicher: %s', async (content) => {
    storage.setItem('bev.reservations', content);
    const s = createStore({ hall, storage });
    expect(s.freeCount()).toBe(6);
    s.toggle('1-2');
    await s.reserve({ name: 'A', email: 'a@b.de' });
    expect(createStore({ hall, storage }).status('1-2')).toBe('booked');
  });
  it('setzt Testreservierungen zurück', async () => {
    store.toggle('1-2');
    await store.reserve({ name: 'A', email: 'a@b.de' });
    store.resetReservations();
    expect(store.status('1-2')).toBe('free');
    expect(store.status('1-6')).toBe('booked');
  });
  it('merkt sich Reservierungen auch ohne Speicher', async () => {
    const full = { ...memory(), setItem: () => { throw new Error('QuotaExceededError'); } };
    for (const broken of [null, full]) {
      const s = createStore({ hall, storage: broken });
      s.toggle('1-2');
      await s.reserve({ name: 'A', email: 'a@b.de' });
      s.toggle('1-3');
      await s.reserve({ name: 'A', email: 'a@b.de' });
      expect(s.status('1-2')).toBe('booked');
      s.resetReservations();
      expect(s.status('1-2')).toBe('free');
    }
  });
  it('meldet beim Abgleich, welche eigenen Plätze verloren gingen', async () => {
    const other = createStore({ hall, storage });
    ['1-2', '1-3'].forEach(store.toggle);
    other.toggle('1-2');
    await other.reserve({ name: 'B', email: 'b@b.de' });
    expect(store.sync()).toEqual(['1-2']);
    expect(store.selected().map((s) => s.id)).toEqual(['1-3']);
    expect(store.sync()).toEqual([]);
  });
});
