import { normalizeIP } from '@fastify/rate-limit';
import { onRequest } from '../shared/plan.js';
import { UserError, notFound } from './errors.js';
import { mails } from './mail.js';
import { captcha as captchaSchema, email, emailOrEmpty, id, idText, line, object, orderId, personName, phone, seat, text } from './schema.js';
import { code as makeCode } from './secrets.js';

const perIp = (max, timeWindow) => ({ config: { rateLimit: { max, timeWindow } } });
const PUBLIC_SETTINGS = ['testmode', 'maintenance', 'info_text', 'home_header', 'home_text', 'seat_note', 'order_waiting', 'order_confirmed', 'order_cancelled', 'request_intro', 'request_done', 'unconfirmed_minutes', 'contact_email', 'website_url', 'privacy_url', 'terms_url', 'imprint_url'];

export async function customerRoutes(app, { db, config, booking, live, send, captcha, sessions, now }) {
  const isStaff = (user) => user !== null;
  /** Kunden lösen die Rechenaufgabe, angemeldete Personen nicht. */
  const human = (req) => {
    if (!isStaff(req.user) && !captcha.verify(req.body.captcha)) throw new UserError(400, 'Die Sicherheitsprüfung ist abgelaufen. Bitte versuche es noch einmal.', { retry: true });
  };
  /** Niemand soll über die Seite ein fremdes Postfach mit Mails füllen können. */
  const noFlood = (sql, address, max) => {
    if (Number(db.get(sql, address).n) >= max) throw new UserError(409, 'Zu dieser E-Mail-Adresse sind noch zu viele Vorgänge offen. Schau bitte in dein Postfach oder wende dich an den Veranstalter.');
  };
  const orderKey = (req) => {
    const key = req.headers['x-order'];
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(key)) throw notFound('Die Bestellung');
    return key;
  };

  // ---- Anmeldung
  const publicUser = (user) => user && { username: user.username, role: user.role };
  app.get('/session', async (req) => ({ user: publicUser(req.user) }));
  app.post('/session', { schema: { body: object({ username: line(80, 1), password: { type: 'string', minLength: 1, maxLength: 200 } }) }, ...perIp(10, '5 minutes') },
    async (req, reply) => ({ user: await sessions.login(req, reply, req.body.username, req.body.password) }));
  app.delete('/session', async (req, reply) => {
    sessions.logout(req, reply);
    return { ok: true };
  });

  // ---- Programm
  app.get('/program', async (req) => {
    const all = booking.settings();
    const admin = req.user?.role === 'admin';
    const events = db.all('SELECT * FROM events WHERE is_live = 1 OR ? ORDER BY id DESC', admin ? 1 : 0);
    const shows = db.all(
      `SELECT s.*, s.for_sale - (SELECT count(*) FROM tickets t WHERE t.show_id = s.id AND t.cancelled_at IS NULL AND t.category IN (1, 2)) AS free
       FROM shows s WHERE s.plan IS NOT NULL AND s.starts_at > ? ORDER BY s.starts_at`,
      now() - 12 * 3_600_000,
    );
    return {
      user: publicUser(req.user),
      settings: Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, all[k]])),
      events: events.map((e) => ({
        id: e.id, slug: e.slug, name: e.name, dateText: e.date_text, image: e.image && `/api/media/${e.image}`,
        description: e.description, warning: e.content_warning, fsk: e.fsk, live: Boolean(e.is_live),
        location: { name: e.location_name, street: e.street, zipcode: e.zipcode, city: e.city },
        shows: shows
          .filter((s) => s.event_id === e.id && (admin || booking.isOpen(s)))
          .map((s) => ({ id: s.id, name: s.name, date: s.date, entry: s.entry, start: s.start, end: s.end, free: Math.max(0, s.free) })),
      })),
    };
  });

  /** Versteckte und geschlossene Termine sehen nur Verwaltung und Abendkasse. */
  const mustBeVisible = (show, user) => {
    if (user?.role === 'admin' || user?.role === 'pos') return;
    if (!booking.isOpen(show) || !db.get('SELECT is_live FROM events WHERE id = ?', show.event_id).is_live) throw notFound('Den Termin');
  };
  app.get('/shows/:id', { schema: { params: object({ id: idText }) } }, async (req) => {
    const show = booking.getShow(Number(req.params.id));
    if (!show.plan) throw notFound('Den Termin');
    mustBeVisible(show, req.user);
    return {
      plan: JSON.parse(show.plan),
      taken: booking.taken(show.id),
      types: db.all('SELECT id, name, price, category, note FROM ticket_types WHERE event_id = ? ORDER BY category, price DESC, id', show.event_id),
    };
  });

  app.get('/shows/:id/live', { schema: { params: object({ id: idText }) } }, (req, reply) => {
    const show = booking.getShow(Number(req.params.id));
    mustBeVisible(show, req.user);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' });
    if (!live.join(show.id, normalizeIP(req.ip), res)) res.end('retry: 60000\n\n');
  });

  app.get('/media/:hash', { schema: { params: object({ hash: { type: 'string', pattern: '^[0-9a-f]{64}$' } }) } }, async (req, reply) => {
    const m = db.get('SELECT type, data FROM media WHERE hash = ?', req.params.hash);
    if (!m) throw notFound('Das Bild');
    return reply.header('cache-control', 'public, max-age=31536000, immutable').type(m.type).send(Buffer.from(m.data));
  });

  app.get('/captcha', perIp(30, '1 minute'), async () => captcha.create());

  // ---- Bestellung
  const customer = object({ name: personName, surname: personName, email: emailOrEmpty, phone }, ['name', 'surname']);
  app.post('/orders', {
    schema: {
      body: object({
        showId: id,
        seats: { type: 'array', minItems: 1, maxItems: 324, items: object({ seat, type: id }) },
        customer,
        consent: { const: true },
        note: text(2000),
        paid: { type: 'boolean' },
        total: { type: 'integer', minimum: 0 },
        captcha: captchaSchema,
      }, ['showId', 'seats', 'customer', 'consent']),
    },
    // An der Kasse kommen am Abend viele Verkäufe von einer Adresse
    ...perIp((req) => (isStaff(req.user) ? 300 : 20), '10 minutes'),
  }, async (req, reply) => {
    const { body, user } = req;
    if (!isStaff(user) && !body.customer.email) throw new UserError(400, 'Bitte gib deine E-Mail-Adresse an.');
    human(req);
    if (!isStaff(user)) noFlood('SELECT count(*) AS n FROM orders WHERE status = 1 AND email = ? COLLATE NOCASE', body.customer.email, 5);
    const order = booking.create(body, user);
    const mail = isStaff(user) ? mails.confirmed : mails.confirm;
    if (user?.role !== 'pos') send(mail(order, config.publicUrl));
    return reply.code(201).send(booking.publicOrder(order));
  });

  app.post('/orders/find', { schema: { body: object({ email, code: line(20, 4) }) }, ...perIp(10, '10 minutes') }, async (req) => {
    const found = db.get('SELECT id FROM orders WHERE code = ? AND email = ? COLLATE NOCASE', req.body.code.trim().toUpperCase(), req.body.email);
    if (!found) throw new UserError(404, 'Zu dieser E-Mail-Adresse und Bestellnummer gibt es keine Bestellung.');
    return { id: found.id };
  });

  app.get('/order', perIp(60, '1 minute'), async (req) => booking.publicOrder(booking.getOrder(orderKey(req))));
  app.post('/order/confirm', { schema: { body: object({ code: line(20, 1) }) }, ...perIp(20, '10 minutes') }, async (req) => {
    const before = booking.getOrder(orderKey(req));
    const order = booking.confirm(before.id, req.body.code.trim());
    if (before.status !== order.status) send(mails.confirmed(order, config.publicUrl));
    return booking.publicOrder(order);
  });
  app.post('/order/resend', perIp(3, '10 minutes'), async (req) => {
    const order = booking.getOrder(orderKey(req));
    if (order.expires_at === null) throw new UserError(409, 'Diese Bestellung wartet nicht auf eine Bestätigung.');
    send(mails.confirm(order, config.publicUrl));
    return { ok: true };
  });
  app.post('/order/cancel', perIp(10, '10 minutes'), async (req) => {
    const order = booking.cancel(orderKey(req), 'Kunde', { asCustomer: true });
    send(mails.cancelled(order));
    return booking.publicOrder(order);
  });

  // ---- Anfrage für Rollstuhl- und Hörplätze
  app.post('/requests', {
    schema: { body: object({ showId: id, seat, customer: object({ name: personName, surname: personName, email, phone }, ['name', 'surname', 'email']), message: text(2000, 1), consent: { const: true }, captcha: captchaSchema }, ['showId', 'seat', 'customer', 'message', 'consent']) },
    ...perIp(5, '10 minutes'),
  }, async (req, reply) => {
    human(req);
    noFlood("SELECT count(*) AS n FROM requests WHERE status = 'open' AND email = ? COLLATE NOCASE", req.body.customer.email, 10);
    const { showId, seat: place, customer: c, message } = req.body;
    const show = booking.getShow(showId);
    const event = db.get('SELECT * FROM events WHERE id = ?', show.event_id);
    if (!event.is_live || !booking.isOpen(show)) throw new UserError(409, 'Für diesen Termin ist die Buchung geschlossen.');
    if (!booking.seatOf(show, place) || !onRequest(booking.seatOf(show, place).category)) throw new UserError(400, 'Diesen Platz kannst du direkt buchen.');
    const number = makeCode(8);
    db.run('INSERT INTO requests (code, show_id, seat, name, surname, email, phone, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      number, showId, place, c.name, c.surname, c.email, c.phone ?? '', message, now());
    const r = { ...c, code: number, seat: place, message, event_name: event.name, show_name: show.name, date: show.date, start: show.start, entry: show.entry };
    send(mails.requested(r));
    send(mails.requestForTeam(r, booking.settings().contact_email, config.publicUrl));
    return reply.code(201).send({ code: number });
  });
}
