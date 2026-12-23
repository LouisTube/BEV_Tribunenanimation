/**
 * Sitzplanformat für Server und Browser.
 * Je Reihe eine Zeichenkette mit 27 Feldern: "." ist kein Platz, sonst die Kategorie.
 * Plätze werden je Reihe von links nach rechts durchgezählt, wie auf der bisherigen Ticketseite.
 */
export const MAIN = 1;
export const EXTRA = 2;
export const WHEELCHAIR = 3;
export const BLOCKED = 4;
export const HEARING = 5;

export const CATEGORY_NAME = {
  [MAIN]: 'Stammbestuhlung',
  [EXTRA]: 'Nachbestuhlung',
  [WHEELCHAIR]: 'Rollstuhlplatz',
  [BLOCKED]: 'Gesperrt',
  [HEARING]: 'Hörgeschädigtenplatz',
};
/** Nur auf Anfrage */
export const onRequest = (category) => category === WHEELCHAIR || category === HEARING;
/** Frei buchbar */
export const forSale = (category) => category === MAIN || category === EXTRA;

export const COLUMNS = 27;
export const ROW_LABELS = [...'ABCDEFGHIJKL'];

/** Prüft einen Plan von außen und gibt ihn bereinigt zurück. */
export function checkPlan(plan) {
  if (!Array.isArray(plan?.rows) || plan.rows.length !== ROW_LABELS.length) throw new Error('Der Sitzplan braucht zwölf Reihen.');
  const rows = plan.rows.map((row, i) => {
    if (row?.label !== ROW_LABELS[i]) throw new Error(`Reihe ${ROW_LABELS[i]} fehlt.`);
    if (typeof row.cells !== 'string' || !/^[.1-5]{27}$/.test(row.cells)) throw new Error(`Reihe ${row.label} ist nicht lesbar.`);
    return { label: row.label, cells: row.cells };
  });
  if (rows.every((r) => /^\.+$/.test(r.cells))) throw new Error('Der Sitzplan enthält keine Plätze.');
  return { rows };
}

/** Alle Plätze eines Plans: `{ id: "D-9", row, number, column, category }` */
export function seatsOf(plan) {
  return plan.rows.flatMap((row) => {
    let number = 0;
    return [...row.cells].flatMap((cell, column) => {
      if (cell === '.') return [];
      number += 1;
      return [{ id: `${row.label}-${number}`, row: row.label, number, column, category: Number(cell) }];
    });
  });
}

/** Gleiche Plätze, nur andere Kategorien? */
export const sameSeats = (a, b) => a.rows.every((r, i) => r.cells.replace(/[1-5]/g, '1') === b.rows[i].cells.replace(/[1-5]/g, '1'));

export const seatName = (id) => {
  const [row, number] = id.split('-');
  return `Reihe ${row}, Platz ${number}`;
};
