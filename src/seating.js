import { BLOCKED, HEARING, WHEELCHAIR, seatsOf } from '../shared/plan.js';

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
 * Baut aus einem Sitzplan (siehe shared/plan.js) Reihen und Plätze mit Position.
 * Reihe A steht als Stuhlreihe auf dem Boden, ab Reihe B beginnt die Tribüne. Leere Reihen behalten ihre Stufe.
 * Hohe Nummern liegen bei positivem x, also vom Publikum aus rechts.
 */
export function createHall(plan) {
  const seatList = seatsOf(plan);
  const columns = seatList.map((s) => s.column);
  const minColumn = Math.min(...columns);
  const maxColumn = Math.max(...columns);
  const center = (minColumn + maxColumn) / 2;

  const rows = [];
  plan.rows.forEach(({ label }, index) => {
    const own = seatList.filter((s) => s.row === label);
    if (!own.length) return;
    const onFloor = index === 0;
    const type = onFloor ? 'chair' : 'cinema';
    const y = onFloor ? 0 : LAYOUT.firstRowY + (index - 1) * LAYOUT.rowRise;
    const z = onFloor ? LAYOUT.chairRowZ : LAYOUT.firstRowZ + (index - 1) * LAYOUT.rowPitch;
    const rowIndex = rows.length;
    const seats = own.map((s) => ({
      ...s, rowIndex, type, x: (s.column - center) * LAYOUT.seatPitch, y, z,
      blocked: s.category === BLOCKED,
      wheelchair: s.category === WHEELCHAIR,
      hearing: s.category === HEARING,
    }));
    rows.push({ label, index: rowIndex, tier: index - 1, type, y, z, seats });
  });
  const seats = rows.flatMap((r) => r.seats);
  return { rows, seats, byId: new Map(seats.map((s) => [s.id, s])), minColumn, maxColumn, center };
}
