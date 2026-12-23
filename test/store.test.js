import { beforeEach, describe, expect, it, vi } from 'vitest';
import plan from '../src/data/hall.json';
import { createHall } from '../src/seating.js';
import { createStore } from '../src/store.js';

const hall = createHall(plan);
const types = [{ id: 1, name: 'Normal', price: 1500, category: 1 }, { id: 2, name: 'Ermäßigt', price: 1000, category: 1 }, { id: 3, name: 'Rolli', price: 900, category: 3 }];
let store;
beforeEach(() => {
  store = createStore(hall);
  store.setShow({ hall, taken: ['D-13'], types });
});

describe('Auswahl', () => {
  it('wählt an und ab und rechnet mit der gewählten Preisart', () => {
    expect(store.toggle('F-9')).toEqual({ ok: true, selected: true });
    store.toggle('B-20');
    expect(store.selected().map((s) => s.id)).toEqual(['B-20', 'F-9']);
    store.setType('F-9', 2);
    expect(store.total()).toBe(2500);
    expect(store.seats()).toEqual([{ seat: 'B-20', type: 1 }, { seat: 'F-9', type: 2 }]);
    expect(store.toggle('F-9')).toEqual({ ok: true, selected: false });
    expect(store.status('F-9')).toBe('free');
  });
  it.each([['D-13', 'booked'], ['B-1', 'blocked'], ['A-1', 'request'], ['Z-9', 'unknown']])('nimmt %s nicht an: %s', (id, reason) => {
    expect(store.toggle(id)).toEqual({ ok: false, reason });
  });
  it('begrenzt Kunden auf 14 Plätze, die Verwaltung nicht', () => {
    const many = hall.seats.filter((s) => s.row === 'G' && s.number > 4).map((s) => s.id);
    many.slice(0, 14).forEach(store.toggle);
    expect(store.toggle(many[14])).toEqual({ ok: false, reason: 'limit' });
    store.setRole('admin');
    many.forEach(store.toggle);
    expect(store.selected()).toHaveLength(many.length);
    expect(store.toggle('A-1').ok).toBe(true);
    expect(store.toggle('B-1').ok).toBe(true);
  });
  it('verkauft nichts ohne Preis', () => {
    store.setShow({ hall, taken: [], types: [] });
    expect(store.toggle('F-9')).toEqual({ ok: false, reason: 'price' });
  });
});

describe('Belegung vom Server', () => {
  it('nimmt vergebene Plätze aus der Auswahl und nennt sie', () => {
    const fn = vi.fn();
    store.toggle('F-9');
    store.toggle('F-10');
    store.subscribe(fn);
    expect(store.setTaken(['F-9'])).toEqual(['F-9']);
    expect(store.selected().map((s) => s.id)).toEqual(['F-10']);
    expect(store.status('D-13')).toBe('free');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('zeigt die eigene Bestellung bis zur nächsten Auswahl', () => {
    store.setOwn(['F-9']);
    store.setTaken(['F-9']);
    expect(store.status('F-9')).toBe('selected');
    expect(store.toggle('F-9')).toEqual({ ok: false, reason: 'own' });
    store.toggle('F-10');
    expect(store.status('F-9')).toBe('booked');
  });
  it('zählt freie Plätze ohne die auf Anfrage', () => {
    expect(store.freeCount()).toBe(217);
  });
});
