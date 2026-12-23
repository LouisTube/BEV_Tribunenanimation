import { seeded } from './random.js';

/** Maße des Saals in Metern. Publikum blickt nach -z, die Bühne liegt bei negativem z. */
export const LAYOUT = {
  seatPitch: 0.58,
  chairRowZ: 0,
  firstRowZ: 1.55,
  rowPitch: 0.95,
  firstRowY: 0.32,
  rowRise: 0.29,
};

/**
 * "1-4, _2, 5-7" → Plätze 1 bis 4, zwei Sitzbreiten Gang, Plätze 5 bis 7.
 * `shift` ist die Breite aller Gänge vor dem Platz.
 */
function parseRow(spec) {
  let shift = 0;
  const list = Array.isArray(spec)
    ? spec.map((n) => ({ number: Number(n), shift }))
    : String(spec).split(',').flatMap((part) => {
        const gap = part.trim().match(/^_(\d+)$/);
        if (gap) {
          shift += Number(gap[1]);
          return [];
        }
        const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
        if (!m) throw new Error(`Sitzangabe nicht lesbar: "${part.trim()}"`);
        const from = Number(m[1]);
        const to = m[2] === undefined ? from : Number(m[2]);
        const step = to >= from ? 1 : -1;
        return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => ({ number: from + i * step, shift }));
      });
  if (new Set(list.map((s) => s.number)).size !== list.length) throw new Error(`Platz doppelt in "${spec}"`);
  return list;
}

/** "23-20, 18" → [23, 22, 21, 20, 18] */
export const parseSeats = (spec) => parseRow(spec).map((s) => s.number);

/**
 * Baut aus der Saaldatei Reihen und Plätze mit Position.
 * Gleiche Spalten stehen übereinander; `offset` verschiebt eine Reihe um Sitzbreiten.
 * Hohe Nummern liegen bei positivem x, also vom Publikum aus rechts.
 */
export function createHall(data) {
  const seen = new Set();
  const parsed = data.rows.map((row) => {
    const label = String(row.label);
    if (seen.has(label)) throw new Error(`Reihe ${label} ist doppelt angelegt`);
    seen.add(label);
    return { label, type: row.type ?? 'cinema', offset: row.offset ?? 0, places: parseRow(row.seats) };
  });

  const columns = parsed.flatMap((r) => r.places.map((p) => p.number + p.shift + r.offset));
  const center = (Math.min(...columns) + Math.max(...columns)) / 2;

  let tier = 0;
  const rows = parsed.map((row, index) => {
    const onFloor = row.type === 'chair';
    const z = onFloor ? LAYOUT.chairRowZ : LAYOUT.firstRowZ + tier * LAYOUT.rowPitch;
    const y = onFloor ? 0 : LAYOUT.firstRowY + tier * LAYOUT.rowRise;
    if (!onFloor) tier += 1;
    const seats = row.places
      .map(({ number, shift }) => ({ number, column: number + shift + row.offset }))
      .map(({ number, column }) => ({
        id: `${row.label}-${number}`,
        row: row.label,
        rowIndex: index,
        number,
        type: row.type,
        column,
        x: (column - center) * LAYOUT.seatPitch,
        y,
        z,
      }))
      .sort((a, b) => a.column - b.column);
    return { label: row.label, index, type: row.type, y, z, seats };
  });

  const seats = rows.flatMap((r) => r.seats);
  return {
    rows,
    seats,
    byId: new Map(seats.map((s) => [s.id, s])),
    maxSeats: data.maxSeatsPerBooking ?? 10,
    source: data.source ?? 'unknown',
    minColumn: Math.min(...columns),
    maxColumn: Math.max(...columns),
    center,
  };
}

/** Erzeugt eine glaubwürdige Beispielbelegung: Gruppen von 1 bis 5, bevorzugt in der Mitte. */
export function demoBookings(hall, share = 0.36, seed = 49) {
  const random = seeded(seed);
  const booked = new Set();
  const target = Math.round(hall.seats.length * share);
  for (let guard = 0; booked.size < target && guard < 5000; guard += 1) {
    const row = hall.rows[Math.floor(random() * hall.rows.length)];
    const size = 1 + Math.floor(random() * random() * 6);
    const middle = (random() + random()) / 2;
    const start = Math.round(middle * (row.seats.length - size));
    for (const seat of row.seats.slice(Math.max(0, start), start + size)) {
      if (booked.size < target) booked.add(seat.id);
    }
  }
  return booked;
}
