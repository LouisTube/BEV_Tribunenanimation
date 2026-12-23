import { checkSetting } from '../shared/settings.js';
import { FSK } from '../shared/order.js';
import { startsAt } from './booking.js';
import { patch } from './db.js';
import { notFound, UserError } from './errors.js';
import { mails } from './mail.js';
import { bool, date, emailOrEmpty, id, idText, line, object, optional, orderId, personName, phone, seat, text, time } from './schema.js';

const MAX_IMAGE = 3 * 1024 * 1024;
/** Bildtyp am Inhalt erkennen, nicht am Dateinamen. SVG bleibt draußen, es kann Skripte enthalten. */
function imageType(data) {
  if (data.length < 12) return null;
  if (data.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const params = object({ id: idText });
const orderParams = object({ id: orderId });
const price = { type: 'integer', minimum: 0, maximum: 1_000_000 };
const category = { type: 'integer', enum: [1, 2, 3, 5] };

export async function staffRoutes(app, { db, config, booking, live, send, sha256 }) {
  const only = (...roles) => async (req) => {
    if (!req.user) throw new UserError(401, 'Bitte melde dich an.');
    if (!roles.includes(req.user.role)) throw new UserError(403, 'Dafür fehlt dir die Berechtigung.');
  };
  // Beide Bereiche haben ihre Prüfung an einer Stelle; eine neue Route kann sie nicht vergessen.
  const area = (roles, routes) => app.register(async (scope) => {
    scope.addHook('onRequest', only(...roles));
    routes(scope);
  });
  const num = (req) => Number(req.params.id);
  const mustExist = (table, value, what) => {
    const row = db.get(`SELECT * FROM ${table} WHERE id = ?`, value);
    if (!row) throw notFound(what);
    return row;
  };

  const orderRow = (o) => ({
    id: o.id, code: o.code, status: o.status, name: o.name, surname: o.surname, showId: o.show_id, showName: o.show_name, eventName: o.event_name, createdAt: o.created_at,
  });
  const fullOrder = (o) => ({
    ...orderRow(o), email: o.email, phone: o.phone, note: o.note, bookedBy: o.booked_by, bookedByUser: o.booked_by_user,
    verifiedAt: o.verified_at, cancelledAt: o.cancelled_at, cancelledBy: o.cancelled_by, expiresAt: o.expires_at,
    show: { date: o.date, start: o.start, entry: o.entry, end: o.end }, tickets: o.tickets,
  });
  const who = (req) => `${{ admin: 'Verwaltung', pos: 'Abendkasse' }[req.user.role]} (${req.user.username})`;

  // ---- Verwaltung und Abendkasse
  area(['admin', 'pos'], (r) => {
    r.get('/shows', async () => db.all(
      `SELECT s.id, s.name, s.date, s.entry, s.start, s.end, s.disabled, s.plan IS NOT NULL AS hasPlan, s.for_sale AS forSale, e.id AS eventId, e.name AS eventName, e.slug,
         (SELECT count(*) FROM tickets t WHERE t.show_id = s.id AND t.cancelled_at IS NULL) AS sold
       FROM shows s JOIN events e ON e.id = s.event_id ORDER BY s.starts_at`,
    ));

    /** Alles für den Kassenplatz in einer Abfrage, ohne Umweg über jede einzelne Bestellung */
    r.get('/shows/:id/desk', { schema: { params } }, async (req) => {
      const show = booking.getShow(num(req));
      const event = db.get('SELECT name FROM events WHERE id = ?', show.event_id);
      const orders = new Map(
        db.all('SELECT * FROM orders WHERE show_id = ? AND status > 0 ORDER BY surname COLLATE NOCASE, name COLLATE NOCASE', show.id)
          .map((o) => [o.id, { id: o.id, code: o.code, status: o.status, name: o.name, surname: o.surname, email: o.email, phone: o.phone, note: o.note, bookedBy: o.booked_by, createdAt: o.created_at, tickets: [] }]),
      );
      for (const t of db.all('SELECT t.* FROM orders o JOIN tickets t ON t.order_id = o.id WHERE o.show_id = ? AND o.status > 0 ORDER BY t.id', show.id)) {
        orders.get(t.order_id)?.tickets.push({
          id: t.id, seat: t.seat, category: t.category, typeId: t.type_id, typeName: t.type_name, price: t.price, paid: t.paid_at !== null, cancelled: t.cancelled_at !== null, fee: t.fee,
        });
      }
      return {
        show: { id: show.id, name: show.name, eventName: event.name, date: show.date, entry: show.entry, start: show.start },
        plan: show.plan && JSON.parse(show.plan),
        types: db.all('SELECT id, name, price, category, note FROM ticket_types WHERE event_id = ? ORDER BY category, price DESC, id', show.event_id),
        orders: [...orders.values()],
      };
    });

    r.patch('/orders/:id/note', { schema: { params: orderParams, body: object({ note: text(2000) }) } }, async (req) => {
      const o = booking.getOrder(req.params.id);
      db.run('UPDATE orders SET note = ? WHERE id = ?', req.body.note, o.id);
      live.changed(o.show_id);
      return { ok: true };
    });
    r.post('/orders/:id/cancel', { schema: { params: orderParams } }, async (req) => {
      const o = booking.cancel(req.params.id, who(req));
      send(mails.cancelled(o));
      return fullOrder(o);
    });
    r.post('/tickets/:id/cancel', { schema: { params } }, async (req) => fullOrder(booking.cancelTicket(num(req))));
    r.patch('/tickets/:id', { schema: { params, body: object({ seat, type: id }, []) } }, async (req) => {
      if (req.body.seat !== undefined && req.user.role !== 'admin') throw new UserError(403, 'Plätze umsetzen kann nur die Verwaltung.');
      return fullOrder(booking.changeTicket(num(req), req.body));
    });
  });

  // ---- Nur Abendkasse: Geld annehmen
  area(['pos'], (r) => {
    // `amount` ist der Betrag, den die Kasse gerade anzeigt
    const body = optional(object({ amount: { type: 'integer', minimum: 0 } }, []));
    r.post('/tickets/:id/pay', { schema: { params, body } }, async (req) => fullOrder(booking.payTicket(num(req), req.user.username, req.body?.amount)));
    r.post('/orders/:id/pay', { schema: { params: orderParams, body } }, async (req) => fullOrder(booking.payOrder(req.params.id, req.user.username, req.body?.amount)));
  });

  // ---- Nur Verwaltung
  area(['admin'], (r) => {
    r.get('/overview', async () => ({
      openRequests: Number(db.get("SELECT count(*) AS n FROM requests WHERE status = 'open'").n),
      waiting: Number(db.get('SELECT count(*) AS n FROM orders WHERE status = 1').n),
      missing: ['contact_email', 'privacy_url', 'terms_url', 'imprint_url'].filter((k) => !booking.settings()[k]),
    }));

    // Bilder kommen als Rohdaten
    r.addContentTypeParser(['image/png', 'image/jpeg', 'image/webp'], { parseAs: 'buffer', bodyLimit: MAX_IMAGE }, (req, body, done) => done(null, body));
    r.post('/media', { bodyLimit: MAX_IMAGE }, async (req) => {
      const type = Buffer.isBuffer(req.body) ? imageType(req.body) : null;
      if (!type) throw new UserError(400, 'Bitte lade ein Bild als JPG, PNG oder WebP hoch.');
      const hash = sha256(req.body);
      db.run('INSERT OR IGNORE INTO media (hash, type, data) VALUES (?, ?, ?)', hash, type, req.body);
      return { hash };
    });

    // Events
    const eventBody = {
      name: line(120, 1), date_text: line(120), image: { type: ['string', 'null'], pattern: '^[0-9a-f]{64}$' }, description: text(8000), content_warning: text(2000),
      fsk: { enum: [null, ...FSK] }, is_live: bool, location_name: line(120), street: line(120), zipcode: line(12), city: line(80),
    };
    const eventRow = (e) => ({ ...e, is_live: Boolean(e.is_live) });
    const checkImage = (hash) => {
      if (hash && !db.get('SELECT 1 FROM media WHERE hash = ?', hash)) throw new UserError(400, 'Das Bild ist nicht hochgeladen.');
    };
    r.get('/events', async () => db.all('SELECT id, slug, name, date_text, image, is_live FROM events ORDER BY id DESC').map(eventRow));
    r.post('/events', { schema: { body: object({ ...eventBody, slug: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 60 } }, ['name', 'slug']) } }, async (req, reply) => {
      const b = req.body;
      checkImage(b.image);
      if (db.get('SELECT 1 FROM events WHERE slug = ?', b.slug)) throw new UserError(409, 'Diese Kurzform gibt es schon.');
      const { lastInsertRowid } = db.run('INSERT INTO events (slug, name, date_text, image) VALUES (?, ?, ?, ?)', b.slug, b.name, b.date_text ?? '', b.image ?? null);
      return reply.code(201).send({ id: Number(lastInsertRowid) });
    });
    r.get('/events/:id', { schema: { params } }, async (req) => {
      const e = mustExist('events', num(req), 'Das Event');
      return {
        ...eventRow(e),
        types: db.all('SELECT id, name, price, category, note FROM ticket_types WHERE event_id = ? ORDER BY category, price DESC, id', e.id),
        shows: db.all('SELECT id, name, date, entry, start, end, disabled, plan IS NOT NULL AS hasPlan FROM shows WHERE event_id = ? ORDER BY starts_at', e.id).map((s) => ({ ...s, disabled: Boolean(s.disabled), hasPlan: Boolean(s.hasPlan) })),
      };
    });
    r.patch('/events/:id', { schema: { params, body: object(eventBody, []) } }, async (req) => {
      const e = mustExist('events', num(req), 'Das Event');
      checkImage(req.body.image);
      const values = { ...req.body, is_live: req.body.is_live === undefined ? undefined : Number(req.body.is_live) };
      patch(db, 'events', e.id, values, Object.keys(eventBody));
      return { ok: true };
    });

    // Preise
    const typeBody = { name: line(80, 1), price, category, note: line(200) };
    r.post('/events/:id/types', { schema: { params, body: object(typeBody, ['name', 'price', 'category']) } }, async (req, reply) => {
      const e = mustExist('events', num(req), 'Das Event');
      const b = req.body;
      db.run('INSERT INTO ticket_types (event_id, name, price, category, note) VALUES (?, ?, ?, ?, ?)', e.id, b.name, b.price, b.category, b.note ?? '');
      return reply.code(201).send({ ok: true });
    });
    r.patch('/types/:id', { schema: { params, body: object(typeBody, []) } }, async (req) => {
      mustExist('ticket_types', num(req), 'Die Preisart');
      patch(db, 'ticket_types', num(req), req.body, Object.keys(typeBody));
      return { ok: true };
    });
    // Verkaufte Karten behalten Name und Preis, sie sind dort mitgespeichert
    r.delete('/types/:id', { schema: { params } }, async (req) => {
      mustExist('ticket_types', num(req), 'Die Preisart');
      db.run('DELETE FROM ticket_types WHERE id = ?', num(req));
      return { ok: true };
    });

    // Termine
    const showBody = object({ name: line(80, 1), date, entry: time, start: time, end: time, disabled: bool });
    const checkShow = (b) => {
      const at = startsAt(b.date, b.start);
      if (Number.isNaN(at) || new Date(`${b.date}T00:00:00Z`).toISOString().slice(0, 10) !== b.date) throw new UserError(400, 'Dieses Datum gibt es nicht.');
      if (b.entry > b.start) throw new UserError(400, 'Der Einlass muss vor dem Beginn liegen.');
      return at;
    };
    r.post('/events/:id/shows', { schema: { params, body: showBody } }, async (req, reply) => {
      const e = mustExist('events', num(req), 'Das Event');
      const b = req.body;
      const { lastInsertRowid } = db.run('INSERT INTO shows (event_id, name, date, entry, start, end, starts_at, disabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        e.id, b.name, b.date, b.entry, b.start, b.end, checkShow(b), Number(b.disabled));
      return reply.code(201).send({ id: Number(lastInsertRowid) });
    });
    r.put('/shows/:id', { schema: { params, body: showBody } }, async (req) => {
      booking.getShow(num(req));
      const b = req.body;
      patch(db, 'shows', num(req), { ...b, starts_at: checkShow(b), disabled: Number(b.disabled) }, ['name', 'date', 'entry', 'start', 'end', 'starts_at', 'disabled']);
      return { ok: true };
    });
    r.delete('/shows/:id', { schema: { params } }, async (req) => {
      booking.getShow(num(req));
      db.tx(() => {
        if (db.get('SELECT 1 FROM orders WHERE show_id = ? LIMIT 1', num(req)) || db.get('SELECT 1 FROM requests WHERE show_id = ? LIMIT 1', num(req))) {
          throw new UserError(409, 'Für diesen Termin gibt es Bestellungen oder Anfragen. Deaktiviere ihn, statt ihn zu löschen.');
        }
        db.run('DELETE FROM shows WHERE id = ?', num(req));
      });
      return { ok: true };
    });
    r.get('/shows/:id/plan', { schema: { params } }, async (req) => {
      const show = booking.getShow(num(req));
      return { name: show.name, plan: show.plan && JSON.parse(show.plan), taken: booking.taken(show.id) };
    });
    r.put('/shows/:id/plan', { schema: { params, body: object({ rows: { type: 'array', minItems: 12, maxItems: 12, items: object({ label: line(1, 1), cells: line(27, 27) }) } }) } }, async (req) => {
      booking.savePlan(num(req), req.body);
      return { ok: true };
    });

    // Bestellungen
    r.get('/orders', { schema: { querystring: object({ event: idText, show: idText }, []) } }, async (req) => {
      const { event, show } = req.query;
      return db.all(
        `SELECT o.*, s.name AS show_name, e.name AS event_name FROM orders o JOIN shows s ON s.id = o.show_id JOIN events e ON e.id = s.event_id
         WHERE (? IS NULL OR e.id = ?) AND (? IS NULL OR s.id = ?) ORDER BY o.created_at DESC LIMIT 5000`,
        ...[event, event, show, show].map((v) => (v ? Number(v) : null)),
      ).map(orderRow);
    });
    r.get('/orders/:id', { schema: { params: orderParams } }, async (req) => fullOrder(booking.getOrder(req.params.id)));
    r.patch('/orders/:id', { schema: { params: orderParams, body: object({ name: personName, surname: personName, email: emailOrEmpty, phone, note: text(2000) }, []) } }, async (req) => {
      const o = booking.getOrder(req.params.id);
      patch(db, 'orders', o.id, req.body, ['name', 'surname', 'email', 'phone', 'note']);
      live.changed(o.show_id);
      return fullOrder(booking.getOrder(o.id));
    });
    r.post('/orders/:id/verify', { schema: { params: orderParams } }, async (req) => {
      const o = booking.verify(req.params.id);
      send(mails.confirmed(o, config.publicUrl));
      return fullOrder(o);
    });
    r.post('/orders/:id/resend', { schema: { params: orderParams } }, async (req) => {
      const o = booking.getOrder(req.params.id);
      if (!o.email) throw new UserError(409, 'Zu dieser Bestellung gibt es keine E-Mail-Adresse.');
      if (o.status === 0) throw new UserError(409, 'Diese Bestellung ist storniert.');
      send((o.status === 1 ? mails.confirm : mails.confirmed)(o, config.publicUrl));
      return { ok: true };
    });

    // Anfragen
    r.get('/requests', async () => db.all(
      `SELECT r.id, r.code, r.show_id AS showId, r.seat, r.name, r.surname, r.email, r.phone, r.message, r.status, r.created_at AS createdAt, s.name AS showName, s.date, e.name AS eventName
       FROM requests r JOIN shows s ON s.id = r.show_id JOIN events e ON e.id = s.event_id ORDER BY r.status = 'open' DESC, r.created_at DESC LIMIT 1000`,
    ));
    r.patch('/requests/:id', { schema: { params, body: object({ status: { enum: ['open', 'done', 'declined'] } }) } }, async (req) => {
      mustExist('requests', num(req), 'Die Anfrage');
      db.run('UPDATE requests SET status = ? WHERE id = ?', req.body.status, num(req));
      return { ok: true };
    });

    // Einstellungen
    r.get('/settings', async () => booking.settings());
    r.put('/settings', { schema: { body: { type: 'object', maxProperties: 60, additionalProperties: { type: 'string', maxLength: 4000 } } } }, async (req) => {
      const entries = Object.entries(req.body);
      for (const [key, value] of entries) {
        const problem = checkSetting(key, value);
        if (problem) throw new UserError(400, problem);
      }
      db.tx(() => entries.forEach(([k, v]) => db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v)));
      return { ok: true };
    });
  });
}
