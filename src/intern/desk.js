import { WAITING, dateName, money } from '../../shared/order.js';
import { CATEGORY_NAME, onRequest } from '../../shared/plan.js';
import { api, watchShow } from '../api.js';
import { createHall } from '../seating.js';
import { el, seatName } from '../ui/dom.js';
import { confirmButton, field, form } from '../ui/forms.js';
import { seatGrid } from '../ui/plan.js';
import { badge, head } from './parts.js';

/** Terminauswahl der Abendkasse, nach Events gruppiert */
export async function desksPage() {
  const shows = await api('GET', '/staff/shows');
  const events = Map.groupBy(shows, (s) => s.eventName);
  return [
    head('Abendkasse'),
    !shows.length && el('p', { class: 'empty' }, 'Es sind noch keine Termine angelegt.'),
    ...[...events].map(([name, list]) => el('section', {}, el('h2', {}, name),
      el('ul', { class: 'show-list' }, list.map((s) => el('li', {}, el('a', { href: `#/kasse/${s.id}`, 'aria-disabled': !s.hasPlan && 'true' },
        el('b', {}, dateName(s.date)), el('span', {}, `${s.name}, Beginn ${s.start} Uhr`),
        el('span', {}, s.hasPlan ? `${s.sold} Karten vergeben, ${s.forSale} Plätze im Verkauf` : 'Noch kein Sitzplan'),
        el('progress', { max: s.forSale || 1, value: s.sold, 'aria-label': 'Auslastung' }))))))),
  ].filter(Boolean);
}

/** Kassenplatz: Suche, Plan und Bestellung nebeneinander. Änderungen anderer Kassen erscheinen sofort. */
export async function deskPage({ user, say, args: [showId] }) {
  let data = await api('GET', `/staff/shows/${showId}/desk`);
  if (!data.plan) return el('p', {}, 'Für diesen Termin gibt es noch keinen Sitzplan.');
  const pos = user.role === 'pos';
  let hall = createHall(data.plan);
  let current = null; // offene Bestellung
  let moving = null; // Karte, die einen neuen Platz bekommt
  let search = '';
  let bySeat = new Map();
  const sale = new Map(); // neuer Verkauf: Platz → Preisart

  const index = () => {
    bySeat = new Map(data.orders.flatMap((o) => o.tickets.filter((t) => !t.cancelled).map((t) => [t.seat, { order: o, ticket: t }])));
    if (current) current = data.orders.find((o) => o.id === current.id) ?? null;
    for (const id of [...sale.keys()]) {
      if (bySeat.has(id)) {
        sale.delete(id);
        say(`${seatName(id)} wurde gerade anderweitig vergeben.`);
      }
    }
  };
  index();

  const status = (id) => {
    const hit = bySeat.get(id);
    if (sale.has(id) || (hit && hit.order === current)) return 'selected';
    if (hit) return hit.ticket.paid ? 'paid' : 'booked';
    return hall.byId.get(id).blocked ? 'blocked' : 'free';
  };
  const describe = (id) => {
    const hit = bySeat.get(id);
    return hit ? `, ${hit.order.name} ${hit.order.surname}${hit.ticket.paid ? ', bezahlt' : ''}` : '';
  };
  const words = { free: 'frei', booked: 'reserviert', paid: 'reserviert', blocked: 'gesperrt', selected: 'ausgewählt' };
  const typesFor = (seat) => data.types.filter((t) => t.category === seat.category || seat.blocked);

  async function act(method, path, body, message) {
    const result = await api(method, `/staff${path}`, body);
    await refresh({ own: true });
    if (message) say(message);
    return result;
  }
  const attempt = async (...args) => {
    try {
      return await act(...args);
    } catch (error) {
      await refresh({ own: true }).catch(() => render()); // Anzeige passt sonst nicht mehr zum Stand auf dem Server
      say(error.message);
      return null;
    }
  };

  function pick(id) {
    const hit = bySeat.get(id);
    if (moving) {
      const ticket = moving;
      moving = null;
      if (!hit) return attempt('PATCH', `/tickets/${ticket.id}`, { seat: id }, `Umgesetzt auf ${seatName(id)}.`);
    }
    if (hit) return open(hit.order);
    const seat = hall.byId.get(id);
    if (seat.blocked && pos) return say(`${seatName(id)} ist gesperrt.`);
    const [type] = typesFor(seat);
    if (!type) return say(`Für „${CATEGORY_NAME[seat.category]}“ ist kein Preis hinterlegt.`);
    current = null;
    if (!sale.delete(id)) sale.set(id, type);
    return render();
  }
  function open(order) {
    current = order;
    moving = null;
    sale.clear();
    render();
    side.querySelector('h2')?.focus({ preventScroll: true });
  }

  // ---- Suche
  const matches = () => {
    const q = search.trim().toLowerCase();
    const terms = q.split(/\s+/);
    return data.orders.filter((o) => !q || terms.every((t) => `${o.name} ${o.surname} ${o.code}`.toLowerCase().includes(t)));
  };
  const input = el('input', { id: 'search', type: 'search', autocomplete: 'off', placeholder: 'Name oder Bestellnummer', 'aria-label': 'Bestellung suchen', oninput: () => { search = input.value; renderList(); },
    // Handscanner tippen den QR-Code ein und drücken Enter
    onkeydown(e) {
      if (e.key !== 'Enter') return;
      const list = matches();
      const exact = list.find((o) => o.code === search.trim().toUpperCase());
      if (exact || list.length === 1) {
        open(exact ?? list[0]);
        input.select();
      } else say(list.length ? 'Mehrere Treffer, wähle einen aus der Liste.' : 'Keine Bestellung gefunden.');
    } });
  const list = el('ul', { class: 'order-list' });
  const renderList = () => {
    const found = matches();
    list.replaceChildren(...(found.length ? found.map((o) => {
      const active = o.tickets.filter((t) => !t.cancelled);
      const paid = active.length > 0 && active.every((t) => t.paid);
      return el('li', {}, el('button', { type: 'button', 'aria-current': o === current && 'true', onclick: () => open(o) },
        el('b', {}, `${o.surname}, ${o.name}`), el('span', {}, `${o.code}, ${active.length === 1 ? '1 Karte' : `${active.length} Karten`}`),
        paid ? el('i', { class: 'tag paid' }, 'Bezahlt') : o.status === WAITING && el('i', { class: 'tag waiting' }, 'Unbestätigt')));
    }) : [el('li', { class: 'empty' }, search ? 'Keine Bestellung gefunden.' : 'Noch keine Bestellungen.')]));
  };

  // ---- rechte Spalte
  const side = el('section', { class: 'desk-side', 'aria-label': 'Bestellung' });
  let noteFor = null;
  let note = null;
  const line = (label, value, strong) => el('p', { class: `cart-line${strong ? ' total' : ''}` }, el(strong ? 'b' : 'span', {}, label), el(strong ? 'b' : 'span', {}, value));
  const typeSelect = (types, value, label, onchange) => el('select', { 'aria-label': label, onchange: (e) => onchange(Number(e.target.value)) }, types.map((t) => el('option', { value: t.id, selected: t.id === value }, `${t.name}, ${money(t.price)}`)));

  function ticketRow(t, order) {
    const seat = hall.byId.get(t.seat);
    const name = seatName(t.seat);
    if (t.cancelled) return el('li', { class: 'gone' }, el('b', {}, name), el('span', {}, t.fee ? `Storniert, Gebühr ${money(t.fee)}${t.paid ? ' bezahlt' : ''}` : 'Storniert'));
    const types = seat ? typesFor(seat) : [];
    const last = order.tickets.filter((x) => !x.cancelled).length < 2;
    return el('li', {},
      el('b', {}, name),
      t.paid ? el('span', { class: 'tag paid' }, `Bezahlt, ${money(t.price)}`)
        : pos && types.length > 1 ? typeSelect(types, t.typeId, `Preis für ${name}`, (type) => attempt('PATCH', `/tickets/${t.id}`, { type }))
          : el('span', {}, `${t.typeName}, ${money(t.price)}`),
      !t.paid && el('div', { class: 'row' },
        pos && el('button', { class: 'btn outline small', type: 'button', onclick: (e) => { e.target.disabled = true; attempt('POST', `/tickets/${t.id}/pay`, { amount: t.price }); } }, 'Bezahlt'),
        !pos && el('button', { class: 'btn outline small', type: 'button', 'aria-pressed': String(moving?.id === t.id), onclick: () => { moving = moving?.id === t.id ? null : t; render(); } }, moving?.id === t.id ? 'Neuen Platz im Plan antippen' : 'Umsetzen'),
        !last && confirmButton('Stornieren', `${name} stornieren?`, 'Ja, stornieren', () => act('POST', `/tickets/${t.id}/cancel`))));
  }

  function orderSide() {
    const o = current;
    const active = o.tickets.filter((t) => !t.cancelled);
    const sum = (list, key = 'price') => list.reduce((s, t) => s + t[key], 0);
    const fees = o.tickets.filter((t) => t.cancelled && t.fee);
    const paid = sum(active.filter((t) => t.paid)) + sum(fees.filter((t) => t.paid), 'fee');
    const due = sum(active) + sum(fees, 'fee') - paid;
    if (noteFor !== o.id || note.value === note.defaultValue) {
      note = el('textarea', { id: 'note', rows: 2, maxlength: 2000 });
      note.value = note.defaultValue = o.note;
      noteFor = o.id;
    }
    return [
      el('h2', { tabindex: '-1' }, `${o.name} ${o.surname}`),
      el('p', {}, el('b', { class: 'code' }, o.code), ' ', badge(o.status)),
      (o.email || o.phone) && el('p', { class: 'note' }, [o.email, o.phone].filter(Boolean).join(', ')),
      el('ul', { class: 'tickets' }, o.tickets.map((t) => ticketRow(t, o))),
      line(active.length === 1 ? '1 Karte' : `${active.length} Karten`, money(sum(active))),
      fees.length > 0 && line('Stornogebühren', money(sum(fees, 'fee'))),
      paid > 0 && line('Schon bezahlt', `−${money(paid)}`),
      line('Offen', money(due), true),
      pos && due > 0 && el('button', { class: 'btn primary wide', type: 'button', onclick: (e) => { e.target.disabled = true; attempt('POST', `/orders/${o.id}/pay`, { amount: due }, `${money(due)} kassiert.`); } }, `${money(due)} kassieren`),
      el('div', { class: 'field' }, el('label', { for: 'note' }, 'Notiz'), note, el('button', { class: 'btn outline small', type: 'button', onclick: () => { const [box, text] = [note, note.value]; attempt('PATCH', `/orders/${o.id}/note`, { note: text }, 'Notiz gespeichert.').then((ok) => { if (ok) box.defaultValue = text; }); } }, 'Notiz speichern')),
      !active.some((t) => t.paid) && confirmButton('Bestellung stornieren', 'Alle Karten dieser Bestellung stornieren?', 'Ja, stornieren', async () => {
        const done = await act('POST', `/orders/${o.id}/cancel`);
        const fee = sum(done.tickets, 'fee');
        say(fee ? `Storniert. Stornogebühr: ${money(fee)}` : 'Bestellung storniert.');
      }),
      el('button', { class: 'link', type: 'button', onclick: () => { current = null; render(); } }, 'Schließen'),
    ];
  }

  const buyer = { name: '', surname: '', phone: '' };
  function saleSide() {
    const seats = [...sale];
    const total = seats.reduce((s, [, t]) => s + t.price, 0);
    const bind = (key) => ({ value: buyer[key], required: false, maxlength: 80, autocomplete: 'off', onInput: (v) => { buyer[key] = v; } });
    const sell = async (paid) => {
      const order = await api('POST', '/orders', {
        showId: data.show.id, consent: true, total, seats: seats.map(([seat, t]) => ({ seat, type: t.id })), ...(pos && { paid }),
        customer: { name: buyer.name.trim() || 'Abendkasse', surname: buyer.surname.trim() || 'Verkauf', phone: buyer.phone.trim() },
      });
      Object.assign(buyer, { name: '', surname: '', phone: '' });
      sale.clear();
      await refresh({ own: true });
      say(`${paid ? `${money(total)} kassiert` : 'Reserviert'}, Bestellnummer ${order.code}.`);
    };
    const { node, submit } = form([
      field('b-name', 'Vorname (freiwillig)', bind('name')), field('b-surname', 'Nachname (freiwillig)', bind('surname')), field('b-phone', 'Telefon (freiwillig)', { ...bind('phone'), type: 'tel' }),
    ], pos ? `${money(total)} kassieren` : 'Buchen, zahlt später', () => sell(pos));
    if (pos) submit.after(el('button', { class: 'btn outline wide', type: 'button', onclick: (e) => { e.target.disabled = true; sell(false).catch((error) => { e.target.disabled = false; say(error.message); }); } }, 'Nur reservieren'));
    return [
      el('h2', { tabindex: '-1' }, 'Neue Bestellung'),
      el('ul', { class: 'tickets' }, seats.map(([id, t]) => el('li', {}, el('b', {}, seatName(id)),
        typeSelect(typesFor(hall.byId.get(id)), t.id, `Preis für ${seatName(id)}`, (type) => { sale.set(id, data.types.find((x) => x.id === type)); render(); }),
        el('button', { class: 'link', type: 'button', onclick: () => { sale.delete(id); render(); } }, 'Entfernen')))),
      line('Gesamt', money(total), true),
      node,
      el('button', { class: 'link', type: 'button', onclick: () => { sale.clear(); render(); } }, 'Verwerfen'),
    ];
  }

  const count = el('p', { class: 'note' });
  const planBox = el('div', { class: 'plan-scroll' });
  let grid;
  const buildGrid = () => {
    grid = seatGrid(hall, { status, onPick: pick, describe, words, locked: pos ? ['blocked'] : [] });
    planBox.replaceChildren(grid.node);
  };
  function render() {
    renderList();
    grid.refresh();
    const free = hall.seats.filter((s) => status(s.id) === 'free' && !onRequest(s.category)).length;
    count.textContent = `${bySeat.size} Karten vergeben, ${free} Plätze frei`;
    side.replaceChildren(...(current ? orderSide() : sale.size ? saleSide() : [
      el('h2', { tabindex: '-1' }, 'Bereit'), el('p', {}, 'Suche eine Bestellung oder tippe im Plan auf einen Platz. Freie Plätze beginnen eine neue Bestellung.'),
    ]).filter(Boolean));
  }

  /** Nach jeder Änderung den ganzen Stand holen: eine kleine Anfrage, dafür nie veraltet. */
  let loading = null;
  let again = false;
  async function refresh({ own = false } = {}) {
    if (loading) again = true;
    loading ??= (async () => {
      do {
        again = false;
        data = await api('GET', `/staff/shows/${showId}/desk`);
      } while (again);
    })();
    try {
      await loading;
    } finally {
      loading = null;
    }
    const next = createHall(data.plan);
    if (JSON.stringify(next.seats) !== JSON.stringify(hall.seats)) {
      hall = next;
      buildGrid();
    }
    index();
    // Änderungen anderer Kassen dürfen niemandem das Formular oder eine offene Rückfrage wegnehmen
    const busy = side.querySelector('.confirm .danger') || (side.contains(document.activeElement) && document.activeElement.matches('input, textarea, select'));
    if (!own && busy && (current || sale.size)) {
      renderList();
      grid.refresh();
    } else render();
    return undefined;
  }
  buildGrid();
  render();
  let first = true;
  const leave = watchShow(showId, () => {
    if (first) first = false; // Begrüßung mit dem Stand, der gerade geladen wurde
    else refresh().catch((e) => say(e.message));
  });

  return {
    wide: true,
    leave,
    node: [
      el('div', { class: 'page-head' }, el('h1', {}, `${data.show.eventName}, ${data.show.name}`), el('p', {}, `${dateName(data.show.date)}, ${data.show.start} Uhr`), count, el('a', { href: '#/kasse' }, 'Anderer Termin')),
      el('div', { class: 'desk' },
        el('section', { class: 'desk-list', 'aria-label': 'Bestellungen' }, input, list),
        el('section', { class: 'desk-plan', 'aria-label': 'Sitzplan' }, planBox,
          el('ul', { class: 'key' }, [['free', 'frei'], ['special', 'Rollstuhl- oder Hörplatz'], ['booked', 'reserviert'], ['paid', 'bezahlt'], ['selected', 'ausgewählt']].map(([k, t]) => el('li', {}, el('i', { class: `dot ${k}` }), t)))),
        side),
    ],
  };
}
