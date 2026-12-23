import { BLOCKED, CATEGORY_NAME, checkPlan, forSale, onRequest, sameSeats, seatName, seatsOf } from '../shared/plan.js';
import { BY_ADMIN, BY_EMAIL, BY_POS, BY_PRESALE, CANCELLED, MAX_SEATS, WAITING, money } from '../shared/order.js';
import { SETTINGS } from '../shared/settings.js';
import { notFound, UserError } from './errors.js';
import { code, same, token } from './secrets.js';

const MINUTE = 60_000;
/** Der Verkauf im Netz endet 15 Minuten vor Beginn. */
const SALE_ENDS = 15 * MINUTE;
/** Bis 12 Stunden vor Beginn ist die Absage kostenlos und selbst möglich, danach kostet sie ein Drittel. */
export const FREE_CANCEL = 12 * 60 * MINUTE;
const MAX_ATTEMPTS = 10;

/** Orte und Zeiten gelten in der Zeitzone des Servers (index.js setzt Europe/Berlin). */
export const startsAt = (date, start) => new Date(`${date}T${start}:00`).getTime();

/** Buchungslogik. Alles, was Plätze oder Geld betrifft, entscheidet diese Datei und nie der Browser. */
export function createBooking(db, { now = Date.now, onChange = () => {} } = {}) {
  const defaults = Object.fromEntries(SETTINGS.map((s) => [s.key, s.value]));
  const settings = () => ({ ...defaults, ...Object.fromEntries(db.all('SELECT key, value FROM settings').map((s) => [s.key, s.value])) });

  const planCache = new Map();
  /** Plätze eines Termins als Map; Pläne werden je Fassung nur einmal gelesen. */
  function seatMap(show) {
    const cached = planCache.get(show.id);
    if (cached?.plan === show.plan) return cached.seats;
    const seats = new Map(seatsOf(JSON.parse(show.plan)).map((s) => [s.id, s]));
    planCache.set(show.id, { plan: show.plan, seats });
    return seats;
  }

  function getShow(id) {
    const show = db.get('SELECT * FROM shows WHERE id = ?', id);
    if (!show) throw notFound('Den Termin');
    return show;
  }
  const taken = (showId) => db.all('SELECT seat FROM tickets WHERE show_id = ? AND cancelled_at IS NULL', showId).map((t) => t.seat);
  const isOpen = (show) => Boolean(show.plan) && !show.disabled && now() < show.starts_at - SALE_ENDS;

  const ticketRow = (t) => ({
    id: t.id, seat: t.seat, category: t.category, typeId: t.type_id, typeName: t.type_name, price: t.price,
    paid: t.paid_at !== null, cancelled: t.cancelled_at !== null, fee: t.fee,
  });

  function getOrder(id) {
    const o = db.get(
      `SELECT o.*, s.name AS show_name, s.date, s.entry, s.start, s.end, s.starts_at, e.name AS event_name, e.slug
       FROM orders o JOIN shows s ON s.id = o.show_id JOIN events e ON e.id = s.event_id WHERE o.id = ?`,
      id,
    );
    if (!o) throw notFound('Die Bestellung');
    const tickets = db.all('SELECT * FROM tickets WHERE order_id = ? ORDER BY id', id).map(ticketRow);
    return { ...o, tickets };
  }

  const isPaid = (tickets) => tickets.some((t) => t.paid && !t.cancelled);
  const canCancel = (o) =>
    [WAITING, BY_EMAIL, BY_ADMIN].includes(o.status) && !isPaid(o.tickets) && now() < o.starts_at - FREE_CANCEL;

  /** Was der Kunde über seine Bestellung sehen darf: ohne interne Notiz und ohne Bestätigungscode. */
  function publicOrder(o) {
    const { id, code: number, status, name, surname, email, phone } = o;
    return {
      id, code: number, status, name, surname, email, phone,
      createdAt: o.created_at, expiresAt: o.status === WAITING ? o.expires_at : null,
      event: o.event_name, show: { id: o.show_id, name: o.show_name, date: o.date, entry: o.entry, start: o.start, end: o.end },
      tickets: o.tickets.filter((t) => !t.cancelled || o.status === CANCELLED).map(({ seat, category, typeName, price }) => ({ seat, category, typeName, price })),
      canCancel: canCancel(o),
    };
  }

  /**
   * Bestellung anlegen. `actor` ist die angemeldete Person oder null für Kunden.
   * Preise kommen aus der Datenbank, `total` ist die angezeigte Summe zum Vergleich. Ein doppelter Platz scheitert spätestens am eindeutigen Index.
   */
  function create({ showId, seats, customer, note = '', paid = false, total }, actor = null) {
    const role = actor?.role ?? 'customer';
    const wanted = new Map(seats.map((s) => [s.seat, s.type]));
    if (wanted.size !== seats.length) throw new UserError(400, 'Ein Platz ist doppelt ausgewählt.');
    if (role !== 'admin' && seats.length > MAX_SEATS) throw new UserError(400, `Du kannst höchstens ${MAX_SEATS} Plätze auf einmal buchen.`);

    const id = token();
    db.tx(() => {
      const show = getShow(showId);
      const config = settings();
      if (!show.plan) throw new UserError(409, 'Für diesen Termin gibt es noch keinen Sitzplan.');
      if (role === 'customer' || role === 'presale') {
        const live = db.get('SELECT is_live FROM events WHERE id = ?', show.event_id).is_live;
        if (config.maintenance === '1') throw new UserError(503, 'Der Ticketshop wird gerade gewartet. Bitte versuche es später noch einmal.');
        if (!live || !isOpen(show)) throw new UserError(409, 'Für diesen Termin ist die Buchung geschlossen.');
      }

      const plan = seatMap(show);
      const types = new Map(db.all('SELECT * FROM ticket_types WHERE event_id = ?', show.event_id).map((t) => [t.id, t]));
      const rows = seats.map(({ seat, type }) => {
        const place = plan.get(seat);
        if (!place) throw new UserError(400, 'Diesen Platz gibt es nicht.');
        const { category } = place;
        const allowed = role === 'admin' || forSale(category) || (role === 'pos' && category !== BLOCKED);
        if (!allowed) {
          throw new UserError(409, onRequest(category) ? `${seatName(seat)} gibt es nur auf Anfrage.` : `${seatName(seat)} ist gesperrt.`);
        }
        const t = types.get(type);
        if (!t || (t.category !== category && category !== BLOCKED)) throw new UserError(400, `${seatName(seat)}: Diese Preisart passt nicht zum Platz.`);
        return { seat, category, type: t };
      });

      const busy = taken(showId).filter((s) => wanted.has(s));
      if (busy.length) {
        throw new UserError(409, busy.length > 1 ? 'Einige Plätze sind inzwischen vergeben.' : `${seatName(busy[0])} ist inzwischen vergeben.`, { taken: busy });
      }

      const sum = rows.reduce((s, r) => s + r.type.price, 0);
      if (total !== undefined && total !== sum) throw new UserError(409, `Die Preise haben sich geändert, die Plätze kosten jetzt ${money(sum)}. Lade die Seite bitte neu und wähle noch einmal.`);

      const time = now();
      const status = { customer: WAITING, presale: BY_PRESALE, admin: BY_ADMIN, pos: BY_POS }[role];
      db.run(
        `INSERT INTO orders (id, code, show_id, status, booked_by, booked_by_user, name, surname, email, phone, note, verification, created_at, expires_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, code(8), showId, status, role, actor?.username ?? '', customer.name, customer.surname, customer.email ?? '', customer.phone ?? '',
        actor ? note : '', code(8), time,
        status === WAITING ? Math.min(time + config.unconfirmed_minutes * MINUTE, show.starts_at) : null,
        status === WAITING ? null : time,
      );
      const settle = role === 'pos' && paid;
      for (const r of rows) {
        db.run(
          'INSERT INTO tickets (order_id, show_id, seat, category, type_id, type_name, price, paid_at, paid_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          id, showId, r.seat, r.category, r.type.id, r.type.name, r.type.price, settle ? time : null, settle ? actor.username : null,
        );
      }
    });
    onChange(showId);
    return getOrder(id);
  }

  /** Bestätigung mit dem Code aus der E-Mail. Nach zehn Fehlversuchen hilft nur noch die Verwaltung. */
  function confirm(id, given) {
    const o = getOrder(id);
    if (o.status === CANCELLED) throw new UserError(409, 'Diese Bestellung ist storniert oder verfallen.');
    if (o.status !== WAITING) return o;
    if (o.attempts >= MAX_ATTEMPTS) throw new UserError(429, 'Zu viele falsche Codes. Bitte wende dich an den Veranstalter.');
    if (!same(given.toUpperCase(), o.verification)) {
      db.run('UPDATE orders SET attempts = attempts + 1 WHERE id = ?', id);
      throw new UserError(400, 'Der Bestätigungscode stimmt nicht.');
    }
    return verify(id, BY_EMAIL);
  }

  function verify(id, status = BY_ADMIN) {
    const { changes } = db.run('UPDATE orders SET status = ?, verified_at = ?, expires_at = NULL WHERE id = ? AND status = ?', status, now(), id, WAITING);
    if (!Number(changes)) throw new UserError(409, 'Diese Bestellung wartet nicht auf eine Bestätigung.');
    const o = getOrder(id);
    onChange(o.show_id);
    return o;
  }

  const feeFor = (o, price) => (o.status !== WAITING && now() > o.starts_at - FREE_CANCEL ? Math.round(price / 3) : 0);

  function cancel(id, by, { asCustomer = false } = {}) {
    const o = db.tx(() => {
      const order = getOrder(id);
      if (order.status === CANCELLED) throw new UserError(409, 'Diese Bestellung ist schon storniert.');
      if (asCustomer && !canCancel(order)) {
        throw new UserError(409, 'Diese Bestellung kannst du hier nicht mehr stornieren. Bitte wende dich an den Veranstalter.');
      }
      if (isPaid(order.tickets)) throw new UserError(409, 'Bezahlte Karten lassen sich nicht stornieren.');
      for (const t of order.tickets) {
        if (!t.cancelled) db.run('UPDATE tickets SET cancelled_at = ?, fee = ? WHERE id = ?', now(), feeFor(order, t.price), t.id);
      }
      db.run('UPDATE orders SET status = ?, cancelled_at = ?, cancelled_by = ?, expires_at = NULL WHERE id = ?', CANCELLED, now(), by, id);
      return order;
    });
    onChange(o.show_id);
    return getOrder(id);
  }

  function openTicket(ticketId) {
    const t = db.get('SELECT * FROM tickets WHERE id = ?', ticketId);
    if (!t) throw notFound('Die Karte');
    if (t.cancelled_at !== null) throw new UserError(409, 'Diese Karte ist storniert.');
    if (t.paid_at !== null) throw new UserError(409, 'Diese Karte ist schon bezahlt.');
    return t;
  }

  function cancelTicket(ticketId) {
    const orderId = db.tx(() => {
      const t = openTicket(ticketId);
      const o = getOrder(t.order_id);
      if (o.tickets.filter((x) => !x.cancelled).length < 2) throw new UserError(409, 'Das ist die letzte Karte. Storniere stattdessen die ganze Bestellung.');
      db.run('UPDATE tickets SET cancelled_at = ?, fee = ? WHERE id = ?', now(), feeFor(o, t.price), ticketId);
      return o.id;
    });
    const o = getOrder(orderId);
    onChange(o.show_id);
    return o;
  }

  /** Anderer Platz derselben Kategorie oder andere Preisart */
  function changeTicket(ticketId, { seat, type }) {
    const orderId = db.tx(() => {
      const t = openTicket(ticketId);
      const show = getShow(t.show_id);
      if (seat !== undefined && seat !== t.seat) {
        const place = seatMap(show).get(seat);
        if (!place) throw new UserError(400, 'Diesen Platz gibt es nicht.');
        if (place.category !== t.category) throw new UserError(409, `Der neue Platz muss ebenfalls zur Kategorie „${CATEGORY_NAME[t.category]}“ gehören.`);
        if (taken(show.id).includes(seat)) throw new UserError(409, `${seatName(seat)} ist vergeben.`);
        db.run('UPDATE tickets SET seat = ? WHERE id = ?', seat, ticketId);
      }
      if (type !== undefined) {
        const kind = db.get('SELECT * FROM ticket_types WHERE id = ? AND event_id = ?', type, show.event_id);
        if (!kind || (kind.category !== t.category && t.category !== BLOCKED)) throw new UserError(400, 'Diese Preisart passt nicht zum Platz.');
        db.run('UPDATE tickets SET type_id = ?, type_name = ?, price = ? WHERE id = ?', kind.id, kind.name, kind.price, ticketId);
      }
      return t.order_id;
    });
    const o = getOrder(orderId);
    onChange(o.show_id);
    return o;
  }

  /** Eine zweite Kasse kann inzwischen kassiert oder die Preisart geändert haben: Dann stimmt der verlangte Betrag nicht. */
  const checkAmount = (asked, due) => {
    if (asked !== undefined && asked !== due) throw new UserError(409, `Der Betrag hat sich geändert: Offen sind jetzt ${money(due)}.`);
  };

  function payTicket(ticketId, username, amount) {
    const t = db.tx(() => {
      const ticket = openTicket(ticketId);
      checkAmount(amount, ticket.price);
      if (getOrder(ticket.order_id).status === WAITING) verifyAtDesk(ticket.order_id);
      db.run('UPDATE tickets SET paid_at = ?, paid_by = ? WHERE id = ?', now(), username, ticketId);
      return ticket;
    });
    onChange(t.show_id);
    return getOrder(t.order_id);
  }

  /** Alle offenen Karten samt Stornogebühren kassieren. Bei stornierten Karten bedeutet `paid_at`: Gebühr bezahlt. */
  function payOrder(id, username, amount) {
    const o = db.tx(() => {
      const order = getOrder(id);
      if (order.status === CANCELLED) throw new UserError(409, 'Diese Bestellung ist storniert.');
      checkAmount(amount, order.tickets.reduce((s, t) => s + (t.paid ? 0 : t.cancelled ? t.fee : t.price), 0));
      if (order.status === WAITING) verifyAtDesk(id);
      const { changes } = db.run(
        'UPDATE tickets SET paid_at = ?, paid_by = ? WHERE order_id = ? AND paid_at IS NULL AND (cancelled_at IS NULL OR fee > 0)', now(), username, id,
      );
      if (!Number(changes)) throw new UserError(409, 'Hier ist nichts mehr offen.');
      return order;
    });
    onChange(o.show_id);
    return getOrder(id);
  }
  // Wer an der Kasse zahlt, steht davor: Das ersetzt den Code aus der E-Mail.
  const verifyAtDesk = (id) => db.run('UPDATE orders SET status = ?, verified_at = ?, expires_at = NULL WHERE id = ?', BY_POS, now(), id);

  /** Unbestätigte Bestellungen nach Ablauf der Frist freigeben. */
  function expire() {
    const old = db.all('SELECT id, show_id FROM orders WHERE status = ? AND expires_at <= ?', WAITING, now());
    if (!old.length) return 0;
    db.tx(() => {
      for (const { id } of old) {
        db.run('UPDATE tickets SET cancelled_at = ? WHERE order_id = ? AND cancelled_at IS NULL', now(), id);
        db.run("UPDATE orders SET status = ?, cancelled_at = ?, cancelled_by = 'Frist abgelaufen', expires_at = NULL WHERE id = ?", CANCELLED, now(), id);
      }
    });
    for (const showId of new Set(old.map((o) => o.show_id))) onChange(showId);
    return old.length;
  }

  /** Plan speichern. Gibt es Karten, dürfen sich nur noch Kategorien freier Plätze ändern. */
  function savePlan(showId, input) {
    let plan;
    try {
      plan = checkPlan(input);
    } catch (error) {
      throw new UserError(400, error.message);
    }
    const seats = seatsOf(plan);
    db.tx(() => {
      const show = getShow(showId);
      const used = new Set(taken(showId));
      if (used.size) {
        if (!sameSeats(JSON.parse(show.plan), plan)) throw new UserError(409, 'Es gibt schon Karten für diesen Termin. Plätze lassen sich nicht mehr hinzufügen oder entfernen.');
        const before = seatMap(show);
        const changed = seats.find((s) => used.has(s.id) && before.get(s.id).category !== s.category);
        if (changed) throw new UserError(409, `${seatName(changed.id)} ist gebucht und kann die Kategorie nicht wechseln.`);
      }
      db.run('UPDATE shows SET plan = ?, for_sale = ? WHERE id = ?', JSON.stringify(plan), seats.filter((s) => forSale(s.category)).length, showId);
    });
    onChange(showId);
  }

  return {
    seatOf: (show, id) => seatMap(show).get(id),
    settings, getShow, taken, isOpen, getOrder, publicOrder, create, confirm, verify, cancel, cancelTicket, changeTicket, payTicket, payOrder, expire, savePlan,
  };
}
