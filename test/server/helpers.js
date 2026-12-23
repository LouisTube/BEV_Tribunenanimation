import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildApp } from '../../server/app.js';
import { startsAt } from '../../server/booking.js';
import { openDb } from '../../server/db.js';
import { hashPassword, sha256, token } from '../../server/secrets.js';

process.env.TZ = 'Europe/Berlin';
export const plan = JSON.parse(readFileSync(new URL('../../src/data/hall.json', import.meta.url)));
const ORIGIN = 'https://tickets.example';
export const START = startsAt('2027-03-05', '19:30');
export const HOUR = 3_600_000;

const PASSWORD = await hashPassword('ein langes Passwort'); // absichtlich teuer, deshalb nur einmal

/** Server mit einem Termin am 5. März 2027 um 19:30 Uhr. `clock.now` lässt sich verstellen. */
export async function setup({ users = [], dist } = {}) {
  const clock = { now: START - 10 * 24 * HOUR };
  const db = openDb();
  const mail = [];
  const app = await buildApp({ db, config: { production: true, publicUrl: ORIGIN, trustProxy: true }, now: () => clock.now, dist, mailer: async (m) => { if (m.to) mail.push(m); } });
  db.run("INSERT INTO events (slug, name, is_live) VALUES ('greta', 'Greta', 1)");
  for (const [name, price, category] of [['Normal', 1500, 1], ['Ermäßigt', 1000, 1], ['Rolli', 900, 3]]) db.run('INSERT INTO ticket_types (event_id, name, price, category) VALUES (1, ?, ?, ?)', name, price, category);
  db.run("INSERT INTO shows (event_id, name, date, entry, start, end, starts_at) VALUES (1, 'Premiere', '2027-03-05', '18:30', '19:30', '22:00', ?)", START);
  app.booking.savePlan(1, plan);
  for (const role of users) db.run('INSERT INTO users (username, role, password) VALUES (?, ?, ?)', role, role, PASSWORD);

  let ip = 0;
  /** Jeder Aufruf kommt von einer eigenen Adresse, außer es wird eine genannt. */
  const call = async (method, url, body, { cookie, headers = {}, from = `10.0.${(ip += 1) >> 8}.${ip & 255}`, origin = ORIGIN } = {}) => {
    const res = await app.inject({
      method, url, payload: body,
      headers: { ...(origin && { origin }), 'x-forwarded-for': from, ...(cookie && { cookie }), ...headers },
    });
    const type = String(res.headers['content-type']);
    return { status: res.statusCode, body: type.includes('json') ? res.json() : res.body, headers: res.headers };
  };
  /** Sitzung ohne Passwortprüfung; die Anmeldung selbst hat eigene Tests. */
  const login = (role) => {
    const id = token();
    db.run('INSERT INTO sessions (id, user_id, expires_at) SELECT ?, id, ? FROM users WHERE username = ?', sha256(id), clock.now + 12 * HOUR, role);
    return `__Host-bev=${id}`;
  };
  const captcha = async () => {
    const { salt, challenge, max, signature } = (await call('GET', '/api/captcha')).body;
    for (let number = 0; number < max; number += 1) {
      if (createHash('sha256').update(`${salt}:${number}`).digest('hex') === challenge) return { salt, number, signature };
    }
    throw new Error('nicht lösbar');
  };
  const order = async (seats, extra = {}) => ({
    showId: 1, seats: seats.map((seat) => ({ seat, type: 1 })), consent: true,
    customer: { name: 'Mia', surname: 'Muster', email: 'mia@example.org' }, captcha: await captcha(), ...extra,
  });
  return { app, db, mail, clock, call, login, captcha, order };
}
