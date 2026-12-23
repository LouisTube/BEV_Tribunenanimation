import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../server/secrets.js';
import { HOUR, START, setup } from './helpers.js';

let s;
beforeEach(async () => { s = await setup({ users: ['admin', 'presale', 'pos'] }); });
afterEach(() => s.app.close());

const seatsTaken = async () => (await s.call('GET', '/api/shows/1', undefined, { cookie: s.login('admin') })).body.taken;
const book = async (seats, extra) => (await s.call('POST', '/api/orders', await s.order(seats, extra))).body;
const key = (id) => ({ headers: { 'x-order': id } });

describe('Buchung durch Kunden', () => {
  it('reserviert, verschickt einen Code und bestätigt damit', async () => {
    const res = await s.call('POST', '/api/orders', await s.order(['D-9', 'D-10']));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 1, canCancel: true, tickets: [{ seat: 'D-9', price: 1500 }, { seat: 'D-10' }] });
    // Der Code darf nur per E-Mail ankommen
    const { verification } = s.db.get('SELECT verification FROM orders');
    expect(JSON.stringify(res.body)).not.toContain(verification);
    expect(s.mail[0].text).toContain(verification);

    expect((await s.call('POST', '/api/order/confirm', { code: 'FALSCH22' }, key(res.body.id))).status).toBe(400);
    const ok = await s.call('POST', '/api/order/confirm', { code: verification.toLowerCase() }, key(res.body.id));
    expect(ok.body.status).toBe(2);
    expect(s.mail[1].subject).toMatch(/Deine Karten/);
  });

  it('verkauft keinen Platz doppelt, auch nicht bei gleichzeitigen Anfragen', async () => {
    const bodies = await Promise.all(Array.from({ length: 6 }, () => s.order(['D-9', 'D-10'])));
    const results = await Promise.all(bodies.map((b) => s.call('POST', '/api/orders', b)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.find((r) => r.status === 409).body.taken.sort()).toEqual(['D-10', 'D-9']);
    expect((await seatsTaken()).sort()).toEqual(['D-10', 'D-9']);
    // Letzte Sicherung ist die Datenbank selbst
    const { order_id: id } = s.db.get('SELECT order_id FROM tickets');
    expect(() => s.db.run("INSERT INTO tickets (order_id, show_id, seat, category, type_name, price) VALUES (?, 1, 'D-9', 1, 'x', 0)", id)).toThrow(/UNIQUE/);
  });

  it('bucht bei einem Konflikt gar nichts', async () => {
    await book(['D-9']);
    expect((await s.call('POST', '/api/orders', await s.order(['D-8', 'D-9']))).status).toBe(409);
    expect(await seatsTaken()).toEqual(['D-9']);
  });

  it.each([
    ['gesperrte Plätze', ['B-1'], 409], ['Rollstuhlplätze', ['A-1'], 409], ['unbekannte Plätze', ['K-22'], 400], ['doppelte Plätze', ['D-9', 'D-9'], 400],
    ['mehr als 14 Plätze', Array.from({ length: 15 }, (_, i) => `E-${i + 5}`), 400],
  ])('lehnt %s ab', async (_, seats, status) => {
    expect((await s.call('POST', '/api/orders', await s.order(seats))).status).toBe(status);
    expect(await seatsTaken()).toEqual([]);
  });

  it('nimmt weder Preise noch unbekannte Felder vom Browser an', async () => {
    const body = await s.order(['D-9']);
    expect((await s.call('POST', '/api/orders', { ...body, seats: [{ seat: 'D-9', type: 1, price: 1 }] })).status).toBe(400);
    expect((await s.call('POST', '/api/orders', { ...body, status: 4 })).status).toBe(400);
    // Preisart eines Rollstuhlplatzes auf einem normalen Platz
    expect((await s.call('POST', '/api/orders', { ...body, seats: [{ seat: 'D-9', type: 3 }] })).status).toBe(400);
  });

  it.each([
    { name: 'Mia\r\nBcc: alle@example.org' }, { name: '<b>Mia</b>' }, { email: 'mia@example.org\nBcc: x@y.de' }, { email: 'kein' }, { email: 'a@b.de, c@d.de' }, { phone: 'abc' },
  ])('lehnt ungültige Angaben ab: %o', async (wrong) => {
    const body = await s.order(['D-9']);
    expect((await s.call('POST', '/api/orders', { ...body, customer: { ...body.customer, ...wrong } })).status).toBe(400);
  });

  it('verlangt eine frische Sicherheitsprüfung', async () => {
    const body = await s.order(['D-9']);
    expect((await s.call('POST', '/api/orders', { ...body, captcha: undefined })).status).toBe(400);
    expect((await s.call('POST', '/api/orders', body)).status).toBe(201);
    expect((await s.call('POST', '/api/orders', { ...body, seats: [{ seat: 'E-9', type: 1 }] })).status).toBe(400);
    // Ziffern zwischen Salz und Zahl zu verschieben ergibt keine neue Lösung
    const c = await s.captcha();
    const digits = String(c.number);
    expect((await s.call('POST', '/api/orders', await s.order(['E-9'], { captcha: { ...c, salt: c.salt + digits[0], number: Number(digits.slice(1) || 0) } }))).status).toBe(400);
  });

  it('schließt 15 Minuten vor Beginn, bei Wartung und für versteckte Events', async () => {
    const tryIt = async () => (await s.call('POST', '/api/orders', await s.order(['D-9']))).status;
    s.db.run("INSERT INTO settings VALUES ('maintenance', '1')");
    expect(await tryIt()).toBe(503);
    s.db.run('DELETE FROM settings');
    s.db.run('UPDATE events SET is_live = 0');
    expect(await tryIt()).toBe(409);
    expect((await s.call('GET', '/api/shows/1')).status).toBe(404);
    expect((await s.call('GET', '/api/program')).body.events).toEqual([]);
    s.db.run('UPDATE events SET is_live = 1');
    s.clock.now = START - HOUR / 4;
    expect(await tryIt()).toBe(409);
    s.clock.now -= 1000;
    expect(await tryIt()).toBe(201);
  });

  it('gibt unbestätigte Plätze nach der Frist frei', async () => {
    const { id } = await book(['D-9']);
    s.clock.now += HOUR - 1;
    expect(s.app.booking.expire()).toBe(0);
    s.clock.now += 1;
    expect(s.app.booking.expire()).toBe(1);
    expect(await seatsTaken()).toEqual([]);
    expect((await s.call('POST', '/api/order/confirm', { code: 'ABCDEFGH' }, key(id))).status).toBe(409);
    expect((await s.call('POST', '/api/orders', await s.order(['D-9']))).status).toBe(201);
  });

  it('sperrt den Code nach zehn Fehlversuchen', async () => {
    const { id } = await book(['D-9']);
    for (let i = 0; i < 10; i += 1) await s.call('POST', '/api/order/confirm', { code: 'FALSCH22' }, key(id));
    const { verification } = s.db.get('SELECT verification FROM orders');
    expect((await s.call('POST', '/api/order/confirm', { code: verification }, key(id))).status).toBe(429);
  });
});

describe('Mails an ungeprüfte Adressen', () => {
  it('machen aus einem Vornamen keinen Link', async () => {
    await book(['D-9'], { customer: { name: 'Gewinn auf www.boese-seite.com', surname: 'Muster', email: 'opfer@example.org' } });
    await book(['D-10'], { customer: { name: 'J.R. Dr. Mia', surname: 'Muster', email: 'mia@example.org' } });
    expect(s.mail[0].text).not.toMatch(/boese-seite\.com|www\.boese/);
    expect(s.mail[1].text).toContain('Hallo J.R. Dr. Mia,');
  });
  it('gibt es höchstens für fünf offene Bestellungen', async () => {
    for (let i = 0; i < 5; i += 1) expect((await s.call('POST', '/api/orders', await s.order([`E-${i + 5}`]))).status).toBe(201);
    const more = await s.order(['F-9'], { customer: { name: 'Mia', surname: 'Muster', email: 'MIA@example.org' } });
    expect((await s.call('POST', '/api/orders', more)).status).toBe(409);
    s.db.run('UPDATE orders SET status = 2');
    expect((await s.call('POST', '/api/orders', await s.order(['F-9']))).status).toBe(201);
  });
});

it('bucht nicht zu einem anderen Preis als angezeigt', async () => {
  expect((await s.call('POST', '/api/orders', await s.order(['D-9', 'D-10'], { total: 2000 }))).body.error).toMatch(/30,00/);
  expect(await seatsTaken()).toEqual([]);
  expect((await s.call('POST', '/api/orders', await s.order(['D-9', 'D-10'], { total: 3000 }))).status).toBe(201);
});

it('räumt weiter auf, wenn die Datenbank einmal gesperrt ist', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const app = (await setup()).app;
  const expire = vi.spyOn(app.booking, 'expire').mockImplementationOnce(() => { throw new Error('database is locked'); });
  expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
  expect(expire).toHaveBeenCalledTimes(2);
  await app.close();
  vi.useRealTimers();
});

describe('Bestellung ansehen und stornieren', () => {
  it('findet sie nur mit passender E-Mail und Nummer', async () => {
    const { id, code } = await book(['D-9']);
    expect((await s.call('POST', '/api/orders/find', { email: 'MIA@example.org', code: ` ${code.toLowerCase()}` })).body).toEqual({ id });
    expect((await s.call('POST', '/api/orders/find', { email: 'andere@example.org', code })).status).toBe(404);
    expect((await s.call('GET', '/api/order', undefined, key('x'.repeat(32)))).status).toBe(404);
    expect((await s.call('GET', '/api/order')).status).toBe(404);
  });

  it('storniert bis 12 Stunden vorher und gibt die Plätze frei', async () => {
    const { id } = await book(['D-9']);
    s.app.booking.verify(id, 2);
    s.clock.now = START - 12 * HOUR;
    expect((await s.call('POST', '/api/order/cancel', undefined, key(id))).status).toBe(409);
    s.clock.now -= 1000;
    expect((await s.call('POST', '/api/order/cancel', undefined, key(id))).body).toMatchObject({ status: 0, canCancel: false });
    expect(await seatsTaken()).toEqual([]);
    expect(s.mail.at(-1).subject).toMatch(/storniert/);
  });
});

describe('Plätze auf Anfrage', () => {
  const ask = async (seat) => s.call('POST', '/api/requests', { showId: 1, seat, consent: true, message: 'Ich komme mit Begleitung.', customer: { name: 'Mia', surname: 'Muster', email: 'mia@example.org' }, captcha: await s.captcha() });
  it('nimmt Anfragen für Rollstuhlplätze an, belegt aber nichts', async () => {
    s.db.run("INSERT INTO settings VALUES ('contact_email', 'team@example.org')");
    expect((await ask('A-1')).status).toBe(201);
    expect((await ask('D-9')).status).toBe(400);
    expect(await seatsTaken()).toEqual([]);
    expect(s.mail.map((m) => m.to)).toEqual(['mia@example.org', 'team@example.org']);
    // Sonst ließe sich beliebiger Text an fremde Adressen schicken
    expect(s.mail[0].text).not.toContain('Begleitung');
    const admin = { cookie: s.login('admin') };
    const [r] = (await s.call('GET', '/api/staff/requests', undefined, admin)).body;
    expect(r).toMatchObject({ seat: 'A-1', status: 'open' });
    expect((await s.call('PATCH', `/api/staff/requests/${r.id}`, { status: 'done' }, admin)).status).toBe(200);
  });
});

describe('Rechte', () => {
  const staffPaths = [
    ['GET', '/api/staff/shows'], ['GET', '/api/staff/shows/1/desk'], ['GET', '/api/staff/overview'], ['GET', '/api/staff/events'], ['GET', '/api/staff/orders'],
    ['GET', '/api/staff/requests'], ['GET', '/api/staff/settings'], ['PUT', '/api/staff/settings'], ['POST', '/api/staff/events'], ['DELETE', '/api/staff/shows/1'], ['POST', '/api/staff/media'],
    ['POST', '/api/staff/tickets/1/pay'], ['PUT', '/api/staff/shows/1/plan'], ['DELETE', '/api/staff/types/1'], ['POST', '/api/staff/tickets/1/cancel'],
  ];
  it('zeigt ohne Anmeldung und im Vorverkauf nichts Internes', async () => {
    const presale = s.login('presale');
    for (const [method, url] of staffPaths) {
      expect((await s.call(method, url)).status, url).toBe(401);
      expect((await s.call(method, url, undefined, { cookie: presale })).status, url).toBe(403);
    }
  });
  it('verrät die Belegung versteckter Termine auch nicht über die Live-Verbindung', async () => {
    s.db.run('UPDATE events SET is_live = 0');
    expect((await s.call('GET', '/api/shows/1/live')).status).toBe(404);
    expect((await s.call('GET', '/api/shows/1/live', undefined, { cookie: s.login('presale') })).status).toBe(404);
  });
  it('trennt Kasse und Verwaltung', async () => {
    const pos = { cookie: s.login('pos') };
    const admin = { cookie: s.login('admin') };
    for (const url of ['/api/staff/settings', '/api/staff/orders', '/api/staff/events', '/api/staff/requests']) {
      expect((await s.call('GET', url, undefined, pos)).status, url).toBe(403);
      expect((await s.call('GET', url, undefined, admin)).status, url).toBe(200);
    }
    expect((await s.call('GET', '/api/staff/shows/1/desk', undefined, pos)).status).toBe(200);
    expect((await s.call('POST', '/api/staff/tickets/1/pay', undefined, admin)).status).toBe(403);
  });
  it('lehnt Anfragen fremder Seiten ab', async () => {
    const cookie = s.login('admin');
    for (const origin of ['https://boese.example', 'null', null, 'http://localhost:5173']) {
      expect((await s.call('PUT', '/api/staff/settings', { testmode: '0' }, { cookie, origin })).status).toBe(403);
    }
  });
  it('setzt ein geschütztes Cookie und beendet die Sitzung', async () => {
    const res = await s.call('POST', '/api/session', { username: 'ADMIN', password: 'ein langes Passwort' });
    for (const c of res.headers['set-cookie']) expect(c).toMatch(/^__Host-bev.*HttpOnly.*Secure.*SameSite=Strict/);
    const cookie = res.headers['set-cookie'][0].split(';')[0];
    // In der Datenbank liegt nur der Hash
    expect(s.db.all('SELECT id FROM sessions').some((x) => cookie.includes(x.id))).toBe(false);
    expect((await s.call('GET', '/api/session', undefined, { cookie })).body.user).toEqual({ username: 'admin', role: 'admin' });
    await s.call('DELETE', '/api/session', undefined, { cookie });
    expect((await s.call('GET', '/api/session', undefined, { cookie })).body.user).toBe(null);
  });
  it('lässt Sitzungen nach zwölf Stunden enden', async () => {
    const cookie = s.login('admin');
    s.clock.now += 12 * HOUR;
    expect((await s.call('GET', '/api/staff/orders', undefined, { cookie })).status).toBe(401);
  });
  it('bremst das Raten von Passwörtern', async () => {
    const wrong = { username: 'admin', password: 'falsch' };
    const same = [];
    for (let i = 0; i < 12; i += 1) same.push((await s.call('POST', '/api/session', wrong, { from: '10.9.9.9' })).status);
    expect(same.slice(-2)).toEqual([429, 429]);
    for (let i = 0; i < 10; i += 1) await s.call('POST', '/api/session', wrong);
    expect((await s.call('POST', '/api/session', { ...wrong, password: 'ein langes Passwort' })).status).toBe(429);
  }, 20_000); // jeder Versuch rechnet absichtlich lange
  it('zählt auch gleichzeitige Versuche', async () => {
    const results = await Promise.all(Array.from({ length: 24 }, () => s.call('POST', '/api/session', { username: 'admin', password: 'falsch' })));
    expect(results.filter((r) => r.status === 401)).toHaveLength(20);
  }, 20_000);
  it('sperrt bekannte Geräte nicht mit aus, bis das Passwort wechselt', async () => {
    const right = { username: 'pos', password: 'ein langes Passwort' };
    const first = await s.call('POST', '/api/session', right);
    const cookie = [first.headers['set-cookie']].flat().map((c) => c.split(';')[0]).find((c) => c.startsWith('__Host-bev-g'));
    await Promise.all(Array.from({ length: 20 }, () => s.call('POST', '/api/session', { username: 'pos', password: 'falsch' })));
    expect((await s.call('POST', '/api/session', right)).status).toBe(429);
    expect((await s.call('POST', '/api/session', right, { cookie })).status).toBe(200);
    s.db.run("UPDATE users SET password = ? WHERE username = 'pos'", await hashPassword('ein neues Passwort'));
    expect((await s.call('POST', '/api/session', { ...right, password: 'ein neues Passwort' }, { cookie })).status).toBe(429);
  }, 30_000);
  it('begrenzt gleichzeitige Passwortprüfungen, damit die Seite erreichbar bleibt', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => s.call('POST', '/api/session', { username: `wer${i}`, password: 'falsch' })));
    expect(results.filter((r) => r.status === 503)).toHaveLength(8); // zwei rechnen, dreißig warten
  }, 20_000);
  it('beendet halbe Anfragen', () => {
    expect(s.app.server.requestTimeout).toBeGreaterThan(0);
  });
  it('sendet Schutz-Header', async () => {
    const { headers } = await s.call('GET', '/api/program');
    expect(headers['content-security-policy']).toMatch(/default-src 'none'.*frame-ancestors 'none'/);
    expect(headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' });
    expect(headers['strict-transport-security']).toBeTruthy();
  });
});

describe('Vorverkauf und Verwaltung buchen', () => {
  const staffOrder = (seats, extra = {}) => ({ showId: 1, seats, consent: true, customer: { name: 'Mia', surname: 'Muster' }, ...extra });
  it('bestätigt sofort, auch ohne E-Mail', async () => {
    const presale = { cookie: s.login('presale') };
    const res = await s.call('POST', '/api/orders', staffOrder([{ seat: 'D-9', type: 1 }]), presale);
    expect(res.body).toMatchObject({ status: 3, canCancel: false });
    expect((await s.call('POST', '/api/orders', staffOrder([{ seat: 'A-1', type: 3 }]), presale)).status).toBe(409);
  });
  it('lässt die Verwaltung auch gesperrte und besondere Plätze buchen', async () => {
    const res = await s.call('POST', '/api/orders', staffOrder([{ seat: 'A-1', type: 3 }, { seat: 'B-1', type: 2 }]), { cookie: s.login('admin') });
    expect(res.body).toMatchObject({ status: 4, tickets: [{ price: 900 }, { price: 1000 }] });
  });
});

describe('Abendkasse', () => {
  let pos;
  const desk = async () => (await s.call('GET', '/api/staff/shows/1/desk', undefined, pos)).body.orders;
  const act = (method, url, body) => s.call(method, `/api/staff${url}`, body, pos);
  beforeEach(async () => { pos = { cookie: s.login('pos') }; });

  it('verkauft direkt und kassiert', async () => {
    const res = await s.call('POST', '/api/orders', { showId: 1, paid: true, note: 'Stammgast', consent: true, seats: [{ seat: 'D-9', type: 1 }], customer: { name: 'Abend', surname: 'Kasse' } }, pos);
    expect(res.body.status).toBe(5);
    expect(await desk()).toMatchObject([{ note: 'Stammgast', tickets: [{ paid: true }] }]);
  });

  it('verkauft auch viele Karten nacheinander und unabhängig von Gästen im selben WLAN', async () => {
    const from = '10.8.8.8';
    for (let i = 0; i < 20; i += 1) await s.call('POST', '/api/orders', {}, { from });
    expect((await s.call('POST', '/api/orders', {}, { from })).status).toBe(429);
    for (let i = 5; i < 27; i += 1) {
      const body = { showId: 1, paid: true, consent: true, seats: [{ seat: `${i < 16 ? 'E' : 'F'}-${i < 16 ? i : i - 11}`, type: 1 }], customer: { name: 'Abend', surname: 'Kasse' } };
      expect((await s.call('POST', '/api/orders', body, { ...pos, from })).status).toBe(201);
    }
  });

  it('kassiert nur den Betrag, der angezeigt wurde', async () => {
    const { id } = await book(['D-9', 'D-10']);
    const [first] = (await desk())[0].tickets;
    await act('PATCH', `/tickets/${first.id}`, { type: 2 }); // zweite Kasse gibt Ermäßigung
    expect((await act('POST', `/tickets/${first.id}/pay`, { amount: 1500 })).status).toBe(409);
    expect((await act('POST', `/orders/${id}/pay`, { amount: 3000 })).body.error).toMatch(/25,00/);
    expect((await act('POST', `/orders/${id}/pay`, { amount: 2500 })).body.tickets.every((t) => t.paid)).toBe(true);
  });

  it('nimmt Zahlungen an und schützt bezahlte Karten', async () => {
    const { id } = await book(['D-9', 'D-10']);
    const [first, second] = (await desk())[0].tickets;
    expect((await act('PATCH', `/tickets/${first.id}`, { type: 2 })).body.tickets[0]).toMatchObject({ price: 1000, typeName: 'Ermäßigt' });
    expect((await act('PATCH', `/tickets/${first.id}`, { seat: 'E-9' })).status).toBe(403);
    // Zahlen an der Kasse ersetzt die Bestätigung per E-Mail
    expect((await act('POST', `/tickets/${first.id}/pay`)).body.status).toBe(5);
    expect((await act('POST', `/tickets/${first.id}/pay`)).status).toBe(409);
    expect((await act('POST', `/tickets/${first.id}/cancel`)).status).toBe(409);
    expect((await act('POST', `/orders/${id}/cancel`)).status).toBe(409);
    expect((await act('POST', `/orders/${id}/pay`)).body.tickets.every((t) => t.paid)).toBe(true);
    expect((await act('POST', `/tickets/${second.id}/pay`)).status).toBe(409);
  });

  it('berechnet ab 12 Stunden vorher ein Drittel Stornogebühr und kassiert sie mit', async () => {
    const { id } = await book(['D-9', 'D-10', 'D-11']);
    s.app.booking.verify(id, 2);
    const [a, b, c] = (await desk())[0].tickets;
    expect((await act('POST', `/tickets/${a.id}/cancel`)).body.tickets[0]).toMatchObject({ cancelled: true, fee: 0 });
    s.clock.now = START - HOUR;
    pos = { cookie: s.login('pos') };
    expect((await act('POST', `/tickets/${b.id}/cancel`)).body.tickets[1]).toMatchObject({ cancelled: true, fee: 500, paid: false });
    expect((await act('POST', `/tickets/${c.id}/cancel`)).status).toBe(409); // letzte Karte
    await act('POST', `/tickets/${c.id}/pay`);
    // Die Gebühr bleibt offen, bis sie bezahlt ist
    expect((await act('POST', `/orders/${id}/pay`)).body.tickets[1].paid).toBe(true);
    expect((await act('POST', `/orders/${id}/pay`)).status).toBe(409);
  });
});

describe('Verwaltung', () => {
  let admin;
  const act = (method, url, body, extra = {}) => s.call(method, `/api/staff${url}`, body, { ...admin, ...extra });
  beforeEach(async () => { admin = { cookie: s.login('admin') }; });

  it('legt ein Event mit Bild, Preis, Termin und Sitzplan an', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(20)]);
    const { hash } = (await act('POST', '/media', png, { headers: { 'content-type': 'image/png' } })).body;
    const img = await s.call('GET', `/api/media/${hash}`);
    expect(img.headers['content-type']).toBe('image/png');
    const { id } = (await act('POST', '/events', { name: 'Neu', slug: 'neu', image: hash })).body;
    expect((await act('POST', '/events', { name: 'Neu', slug: 'neu' })).status).toBe(409);
    await act('PATCH', `/events/${id}`, { is_live: true, fsk: 12, city: 'Stadt', description: 'Ein **Text**\n\n<script>' });
    await act('POST', `/events/${id}/types`, { name: 'Normal', price: 1250, category: 1 });
    const show = { name: 'Eins', date: '2027-04-01', entry: '18:00', start: '19:00', end: '21:00', disabled: false };
    const showId = (await act('POST', `/events/${id}/shows`, show)).body.id;
    expect((await act('POST', `/events/${id}/shows`, { ...show, date: '2027-02-30' })).status).toBe(400);
    expect((await act('PUT', `/shows/${showId}/plan`, { rows: s.db.get('SELECT plan FROM shows WHERE id = 1') && JSON.parse(s.db.get('SELECT plan FROM shows WHERE id = 1').plan).rows })).status).toBe(200);
    const event = (await s.call('GET', '/api/program')).body.events[0];
    expect(event).toMatchObject({ name: 'Neu', fsk: 12, shows: [{ name: 'Eins', free: 218 }] });
    expect((await act('DELETE', `/shows/${showId}`)).status).toBe(200);
  });

  it('nimmt nur echte Bilder an, kein SVG', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    expect((await act('POST', '/media', svg, { headers: { 'content-type': 'image/png' } })).status).toBe(400);
    expect((await act('POST', '/media', svg, { headers: { 'content-type': 'image/svg+xml' } })).status).toBe(415);
  });

  it('ändert den Plan nach dem ersten Verkauf nur noch vorsichtig', async () => {
    await book(['D-9']);
    const { plan } = (await act('GET', '/shows/1/plan')).body;
    const change = (row, column, cell) => ({ rows: plan.rows.map((r) => (r.label === row ? { ...r, cells: r.cells.slice(0, column) + cell + r.cells.slice(column + 1) } : r)) });
    expect((await act('PUT', '/shows/1/plan', change('D', 11, '.'))).status).toBe(409);
    expect((await act('PUT', '/shows/1/plan', change('D', 10, '4'))).status).toBe(409); // Spalte 10 ist Platz 9
    expect((await act('PUT', '/shows/1/plan', change('D', 11, '4'))).status).toBe(200);
    expect((await s.call('POST', '/api/orders', await s.order(['D-10']))).status).toBe(409);
    expect((await act('DELETE', '/shows/1')).status).toBe(409);
  });

  it('ändert, bestätigt, versetzt und storniert Bestellungen', async () => {
    const { id } = await book(['D-9', 'D-10']);
    await book(['E-9']);
    expect((await act('GET', '/orders?show=1')).body).toHaveLength(2);
    expect((await act('PATCH', `/orders/${id}`, { surname: 'Neu', note: 'ruft an', email: '' })).body).toMatchObject({ surname: 'Neu', note: 'ruft an' });
    expect((await act('PATCH', `/orders/${id}`, { status: 0 })).status).toBe(400);
    expect((await act('POST', `/orders/${id}/verify`)).body.status).toBe(4);
    const t = (await act('GET', `/orders/${id}`)).body.tickets[0];
    expect((await act('PATCH', `/tickets/${t.id}`, { seat: 'E-9' })).status).toBe(409);
    expect((await act('PATCH', `/tickets/${t.id}`, { seat: 'B-1' })).status).toBe(409);
    expect((await act('PATCH', `/tickets/${t.id}`, { seat: 'F-9' })).body.tickets[0].seat).toBe('F-9');
    expect((await act('POST', `/orders/${id}/cancel`)).body).toMatchObject({ status: 0, cancelledBy: 'Verwaltung (admin)' });
    expect(await seatsTaken()).toEqual(['E-9']);
  });

  it('prüft Einstellungen, damit kein Skript in Links landet', async () => {
    expect((await act('PUT', '/settings', { privacy_url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await act('PUT', '/settings', { erfunden: '1' })).status).toBe(400);
    expect((await act('PUT', '/settings', { __proto__: '1', home_header: 'Hallo' })).status).toBe(200);
    expect((await s.call('GET', '/api/program')).body.settings.home_header).toBe('Hallo');
  });
});

describe('Fertige Seiten', () => {
  it('liefert sie gepackt, mit Schutz-Headern und nichts außerhalb des Ordners', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'bev-'));
    mkdirSync(join(dist, 'assets'));
    for (const f of ['index.html', 'intern.html', 'assets/a-1.js', 'assets/a-1.js.br']) writeFileSync(join(dist, f), f);
    const web = await setup({ dist });
    const get = (url, headers) => web.call('GET', url, undefined, { headers });
    expect(await get('/')).toMatchObject({ status: 200, body: 'index.html', headers: { 'cache-control': 'no-cache', 'x-frame-options': 'DENY' } });
    expect((await get('/bestellung')).body).toBe('index.html');
    expect((await get('/intern')).body).toBe('intern.html');
    expect((await get('/admin/login')).headers.location).toBe('/intern');
    expect((await get('/assets/a-1.js', { 'accept-encoding': 'br' })).headers).toMatchObject({ 'content-encoding': 'br', 'cache-control': 'public, max-age=31536000, immutable' });
    expect((await get('/..%2f..%2fetc%2fpasswd')).status).toBeGreaterThanOrEqual(400);
    expect((await get('/gibt-es-nicht')).status).toBe(404);
    await web.app.close();
  });
});
