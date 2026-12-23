const KEY = 'bev.reservations';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `49-${Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')}`;
}

/**
 * Buchungszustand ohne Bezug zur Darstellung.
 * `reserve` ist die einzige Stelle, die später mit dem Server sprechen muss.
 */
export function createStore({ hall, booked = new Set(), storage = null }) {
  const selected = new Set();
  const listeners = new Set();

  const readReservations = () => {
    try {
      const list = JSON.parse(storage?.getItem(KEY) ?? '[]');
      return Array.isArray(list) ? list.filter((r) => Array.isArray(r?.seats)) : [];
    } catch {
      return [];
    }
  };

  const unsaved = []; // Reservierungen, die der Speicher nicht annimmt, gelten bis zum Neuladen
  let own = new Set();
  const refresh = () => {
    own = new Set([...readReservations(), ...unsaved].flatMap((r) => r.seats));
    for (const id of own) selected.delete(id);
  };
  refresh();

  const emit = () => listeners.forEach((fn) => fn());
  const isBooked = (id) => booked.has(id) || own.has(id);
  const isBlocked = (id) => Boolean(hall.byId.get(id)?.blocked);
  const status = (id) => (isBlocked(id) ? 'blocked' : isBooked(id) ? 'booked' : selected.has(id) ? 'selected' : 'free');

  return {
    hall,
    status,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    selected: () =>
      [...selected]
        .map((id) => hall.byId.get(id))
        .sort((a, b) => a.rowIndex - b.rowIndex || a.number - b.number),
    freeCount: () => hall.seats.filter((s) => status(s.id) === 'free').length,

    toggle(id) {
      if (!hall.byId.has(id)) return { ok: false, reason: 'unknown' };
      if (isBlocked(id)) return { ok: false, reason: 'blocked' };
      if (isBooked(id)) return { ok: false, reason: 'booked' };
      if (selected.delete(id)) {
        emit();
        return { ok: true, selected: false };
      }
      if (selected.size >= hall.maxSeats) return { ok: false, reason: 'limit' };
      selected.add(id);
      emit();
      return { ok: true, selected: true };
    },

    clear() {
      selected.clear();
      emit();
    },

    /** Name und E-Mail werden angenommen, aber in dieser Testversion bewusst nicht gespeichert. */
    async reserve({ name }) {
      if (selected.size === 0) throw new Error('Wähle zuerst mindestens einen Platz.');
      const wanted = [...selected];
      refresh();
      const taken = wanted.filter(isBooked);
      if (taken.length) {
        emit();
        const names = taken.map((id) => hall.byId.get(id)).map((s) => `Reihe ${s.row}, Platz ${s.number}`);
        throw new Error(`Inzwischen vergeben: ${names.join('; ')}. Wähle dafür einen anderen Platz.`);
      }
      const reservation = { code: makeCode(), seats: this.selected().map((s) => s.id) };
      try {
        if (!storage) throw new Error('Kein Speicher');
        storage.setItem(KEY, JSON.stringify([...readReservations(), reservation]));
      } catch {
        unsaved.push(reservation);
      }
      reservation.seats.forEach((id) => own.add(id));
      selected.clear();
      emit();
      return { ...reservation, name, requested: reservation.seats.filter((id) => hall.byId.get(id).wheelchair) };
    },

    /** Änderungen aus anderen Tabs übernehmen. Liefert die Plätze, die dadurch aus der Auswahl fallen. */
    sync() {
      const before = [...selected];
      refresh();
      emit();
      return before.filter((id) => !selected.has(id));
    },

    resetReservations() {
      storage?.removeItem(KEY);
      unsaved.length = 0;
      own = new Set();
      emit();
    },
  };
}
