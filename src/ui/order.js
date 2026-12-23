import qrcode from 'qrcode-generator';
import { BY_PRESALE, CANCELLED, WAITING, dateName, groupTickets, money } from '../../shared/order.js';
import { CATEGORY_NAME } from '../../shared/plan.js';
import { api } from '../api.js';
import { el, richText, seatName, svgPath } from './dom.js';
import { confirmButton, field, form } from './forms.js';

/** QR-Code als Vektorpfad. Er enthält nur die Bestellnummer, die Kasse sucht damit. */
function qr(text) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (code.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return svgPath(d, n + 4, 'qr');
}

/** Karten nach Kategorie und Preis, mit Summe */
export function cart(tickets) {
  return el(
    'div',
    { class: 'cart' },
    groupTickets(tickets).map((g) =>
      el('div', { class: 'cart-group' },
        el('p', { class: 'cart-line' }, el('b', {}, `${g.seats.length} × ${g.typeName}`), el('span', {}, money(g.sum))),
        el('p', { class: 'note' }, `${CATEGORY_NAME[g.category]}: ${g.seats.map(seatName).join('; ')}`)),
    ),
    el('p', { class: 'cart-line total' }, el('b', {}, 'Gesamt'), el('b', {}, money(tickets.reduce((s, t) => s + t.price, 0)))),
  );
}

/** Uhrzeit, bei längeren Fristen mit Tag */
const clock = (ms) => new Date(ms).toLocaleString('de-DE', { ...(ms - Date.now() > 12 * 3_600_000 && { day: 'numeric', month: 'long' }), hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

/** Bestellung mit Status, Bestätigung, QR-Code und Storno. `onChange` bekommt den neuen Stand. */
export function orderView(order, settings, { code = '', onChange, onSay }) {
  const waiting = order.status === WAITING;
  const cancelled = order.status === CANCELLED;
  const call = async (path, body) => onChange(await api('POST', `/order/${path}`, body, { order: order.id }));

  let confirm = null;
  if (waiting) {
    const input = field('confirm-code', 'Bestätigungscode', { value: code, maxlength: 20, autocomplete: 'one-time-code', autocapitalize: 'characters', message: 'Gib den Code aus der E-Mail ein.' });
    const resend = el('button', { class: 'link', type: 'button', async onclick() {
      resend.disabled = true;
      try {
        await api('POST', '/order/resend', undefined, { order: order.id });
        onSay(`E-Mail noch einmal an ${order.email} geschickt.`);
      } catch (error) {
        onSay(error.message);
      }
      resend.disabled = false;
    } }, 'E-Mail noch einmal senden');
    confirm = [form([input], 'Bestätigen', () => call('confirm', { code: input.value })).node, resend];
  }
  const title = waiting ? 'Wartet auf deine Bestätigung' : cancelled ? 'Storniert' : 'Bestätigt';

  return el('div', { class: 'order' },
    el('p', { class: `status ${waiting ? 'waiting' : cancelled ? 'cancelled' : 'confirmed'}`, role: 'status' }, title),
    richText(settings[waiting ? 'order_waiting' : cancelled ? 'order_cancelled' : 'order_confirmed']),
    waiting && el('p', { class: 'note' }, `Bis ${clock(order.expiresAt)} Uhr halten wir die Plätze für dich frei.`),
    confirm,
    el('article', { class: 'ticket' },
      el('div', { class: 'ticket-head' }, el('span', { class: 'line-no' }, '49'), el('p', {}, el('b', {}, order.event), order.show.name)),
      !waiting && !cancelled && el('div', { class: 'qr-box' }, qr(order.code)),
      el('dl', {},
        el('dt', {}, 'Nummer'), el('dd', { class: 'code' }, order.code),
        el('dt', {}, 'Datum'), el('dd', {}, dateName(order.show.date)),
        el('dt', {}, 'Einlass'), el('dd', {}, `${order.show.entry} Uhr`),
        el('dt', {}, 'Beginn'), el('dd', {}, `${order.show.start} Uhr`),
        el('dt', {}, 'Name'), el('dd', {}, `${order.name} ${order.surname}`),
        order.email && [el('dt', {}, 'E-Mail'), el('dd', {}, order.email)],
        order.phone && [el('dt', {}, 'Telefon'), el('dd', {}, order.phone)]),
      cart(order.tickets)),
    !cancelled && el('p', { class: 'note' }, 'Du bezahlst an der Abendkasse. Hol deine Karten bis 20 Minuten vor Beginn ab.'),
    !cancelled && !waiting && el('button', { class: 'btn primary wide', type: 'button', onclick: () => window.print() }, 'Ticket drucken'),
    order.canCancel && confirmButton('Bestellung stornieren', 'Alle Plätze dieser Bestellung freigeben? Das lässt sich nicht rückgängig machen.', 'Ja, stornieren', () => call('cancel')),
    !order.canCancel && !cancelled && el('p', { class: 'note' }, order.status === BY_PRESALE ? 'Diese Karten sind aus dem Vorverkauf. Zum Stornieren wende dich bitte an den Veranstalter.' : 'Selbst stornieren geht bis 12 Stunden vor Beginn. Danach melde dich bitte beim Veranstalter.'));
}
