import { onRequest } from '../shared/plan.js';
import { MAX_SEATS } from '../shared/order.js';

/** Zustand der Platzwahl ohne Bezug zur Darstellung. Ob ein Platz wirklich frei ist, entscheidet der Server. */
export function createStore(hall) {
  let taken = new Set();
  let own = new Set(); // Plätze der Bestellung, die gerade angezeigt wird
  let types = [];
  let role = null;
  const selected = new Map(); // Platz → Preisart
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn());

  const status = (id) => {
    if (own.has(id) || selected.has(id)) return 'selected';
    if (taken.has(id)) return 'booked';
    return hall.byId.get(id)?.blocked && role !== 'admin' ? 'blocked' : 'free';
  };
  const typesFor = (seat) => types.filter((t) => t.category === seat.category || seat.blocked);
  const typeOf = (id) => types.find((t) => t.id === selected.get(id));
  const ordered = (ids) => [...ids].map((id) => hall.byId.get(id)).filter(Boolean).sort((a, b) => a.rowIndex - b.rowIndex || a.number - b.number);

  return {
    get hall() { return hall; },
    get taken() { return [...taken]; },
    status,
    typesFor,
    typeOf,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Neuer Termin: Plan, Belegung und Preise; die bisherige Auswahl gilt dafür nicht mehr. */
    setShow(next) {
      ({ hall, types } = next);
      taken = new Set(next.taken);
      own = new Set();
      selected.clear();
      emit();
    },
    setRole(next) {
      role = next;
      selected.clear();
      emit();
    },
    /** Neue Belegung vom Server. @returns Plätze, die dadurch aus der Auswahl fallen */
    setTaken(ids) {
      taken = new Set(ids);
      const lost = [...selected.keys()].filter((id) => taken.has(id));
      lost.forEach((id) => selected.delete(id));
      emit();
      return lost;
    },
    setOwn(ids) {
      own = new Set(ids);
      selected.clear();
      emit();
    },
    selected: () => ordered(selected.keys()),
    freeCount: () => hall.seats.filter((s) => status(s.id) === 'free' && !onRequest(s.category)).length,
    total: () => [...selected.keys()].reduce((sum, id) => sum + typeOf(id).price, 0),
    /** Auswahl im Format der Bestellung */
    seats: () => ordered(selected.keys()).map((s) => ({ seat: s.id, type: selected.get(s.id) })),

    toggle(id) {
      const seat = hall.byId.get(id);
      const no = (reason) => ({ ok: false, reason });
      if (!seat) return no('unknown');
      if (selected.delete(id)) {
        emit();
        return { ok: true, selected: false };
      }
      const now = status(id);
      if (now !== 'free') return no(now === 'selected' ? 'own' : now);
      if (onRequest(seat.category) && role !== 'admin' && role !== 'pos') return no('request');
      const [type] = typesFor(seat);
      if (!type) return no('price');
      if (role !== 'admin' && selected.size >= MAX_SEATS) return no('limit');
      own.clear();
      selected.set(id, type.id);
      emit();
      return { ok: true, selected: true };
    },
    setType(id, type) {
      if (selected.has(id)) selected.set(id, type);
      emit();
    },
    clear() {
      selected.clear();
      emit();
    },
  };
}
