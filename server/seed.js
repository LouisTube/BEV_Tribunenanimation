import { readFileSync } from 'node:fs';
import { seatsOf } from '../shared/plan.js';
import { sha256 } from './secrets.js';
import { startsAt } from './booking.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));

/** Beispieldaten für den ersten Start: Greta mit drei erfundenen Terminen und Testpreisen. */
export function seed(db, booking, now = Date.now()) {
  if (db.get('SELECT 1 FROM events LIMIT 1')) return false;
  const image = read('./beispiel/greta-led.webp');
  const hash = sha256(image);
  db.run('INSERT INTO media (hash, type, data) VALUES (?, ?, ?)', hash, 'image/webp', image);
  const event = Number(db.run(
    'INSERT INTO events (slug, name, date_text, image, description, is_live) VALUES (?, ?, ?, ?, ?, 1)',
    'greta', 'Greta – Faust ohne Faust', 'Das Musical, 2027', hash, 'Beispieltext. Beschreibung, Spielort und Termine trägst du in der Verwaltung ein.',
  ).lastInsertRowid);
  for (const [name, price, category, note] of [
    ['Normal', 1500, 1, 'Testpreis'], ['Ermäßigt', 1000, 1, 'Testpreis, mit Nachweis'], ['Normal', 1200, 2, 'Testpreis'], ['Rollstuhlplatz', 1000, 3, 'Testpreis'], ['Hörplatz', 1000, 5, 'Testpreis'],
  ]) db.run('INSERT INTO ticket_types (event_id, name, price, category, note) VALUES (?, ?, ?, ?, ?)', event, name, price, category, note);

  const plan = JSON.parse(read('../src/data/hall.json'));
  const first = [];
  for (const [i, days] of [30, 31, 37].entries()) {
    const date = new Date(now + days * 86_400_000).toISOString().slice(0, 10);
    const id = Number(db.run('INSERT INTO shows (event_id, name, date, entry, start, end, starts_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      event, `Testtermin ${i + 1}`, date, '18:30', '19:30', '22:00', startsAt(date, '19:30')).lastInsertRowid);
    booking.savePlan(id, plan);
    first.push(id);
  }

  // Die 14 vergebenen Plätze aus dem Saalplan vom 23.12.2026
  const type = Number(db.get('SELECT id FROM ticket_types WHERE event_id = ? AND category = 1 ORDER BY price DESC', event).id);
  const existing = new Set(seatsOf(plan).map((s) => s.id));
  for (const [row, from, to] of [['B', 5, 11], ['C', 11, 15], ['D', 13, 14]]) {
    const seats = Array.from({ length: to - from + 1 }, (_, i) => ({ seat: `${row}-${from + i}`, type })).filter((s) => existing.has(s.seat));
    booking.create({ showId: first[0], seats, customer: { name: 'Beispiel', surname: `Reihe ${row}` } }, { role: 'admin', username: 'Beispieldaten' });
  }
  return true;
}
