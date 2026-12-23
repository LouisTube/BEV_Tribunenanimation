/** Bestellstatus, Nummern wie im bisherigen Ticketsystem (5 ist neu). */
export const CANCELLED = 0;
export const WAITING = 1;
export const BY_EMAIL = 2;
export const BY_PRESALE = 3;
export const BY_ADMIN = 4;
export const BY_POS = 5;

export const STATUS_NAME = {
  [CANCELLED]: 'Storniert',
  [WAITING]: 'Wartet auf Bestätigung',
  [BY_EMAIL]: 'Bestätigt per E-Mail',
  [BY_PRESALE]: 'Bestätigt durch Vorverkauf',
  [BY_ADMIN]: 'Bestätigt durch Verwaltung',
  [BY_POS]: 'Verkauft an der Abendkasse',
};

export const MAX_SEATS = 14;
export const FSK = [0, 6, 12, 16, 18];

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const money = (cents) => euro.format(cents / 100);

const longDate = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "2027-03-05" → "5. März 2027" */
export const dateName = (iso) => longDate.format(new Date(`${iso}T00:00:00Z`));

/** Gleiche Kategorie und Preisart zusammenfassen, wie im Warenkorb. */
export function groupTickets(tickets) {
  const groups = new Map();
  for (const t of tickets) {
    const key = `${t.category}|${t.typeName}|${t.price}`;
    const g = groups.get(key) ?? { category: t.category, typeName: t.typeName, price: t.price, seats: [], sum: 0 };
    g.seats.push(t.seat);
    g.sum += t.price;
    groups.set(key, g);
  }
  return [...groups.values()];
}
