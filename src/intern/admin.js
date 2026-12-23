import defaultPlan from '../data/hall.json';
import { FSK, STATUS_NAME, WAITING, dateName, money } from '../../shared/order.js';
import { CATEGORY_NAME, COLUMNS, seatsOf } from '../../shared/plan.js';
import { SETTINGS, checkSetting } from '../../shared/settings.js';
import { api } from '../api.js';
import { el, seatName } from '../ui/dom.js';
import { checkbox, confirmButton, field, form } from '../ui/forms.js';
import { badge, cents, euros, head, select, stamp, table } from './parts.js';

const staff = (method, path, body) => api(method, `/staff${path}`, body);
const section = (title, ...content) => el('section', { class: 'block' }, el('h2', {}, title), ...content);
/** Aufklappbares Formular, damit Listen ruhig bleiben */
const fold = (label, node) => el('details', { class: 'fold' }, el('summary', {}, label), node);

export async function overviewPage() {
  const [o, shows] = await Promise.all([staff('GET', '/overview'), staff('GET', '/shows')]);
  const names = { contact_email: 'E-Mail des Veranstalters', privacy_url: 'Datenschutzerklärung', terms_url: 'AGB', imprint_url: 'Impressum' };
  return [
    head('Übersicht'),
    o.missing.length > 0 && el('p', { class: 'hinweis' }, 'Vor dem Start fehlen noch: ', o.missing.map((k) => names[k]).join(', '), '. ', el('a', { href: '#/einstellungen' }, 'Einstellungen öffnen')),
    el('ul', { class: 'todo' },
      el('li', {}, el('a', { href: '#/anfragen' }, o.openRequests === 1 ? '1 offene Anfrage' : `${o.openRequests} offene Anfragen`)),
      el('li', {}, el('a', { href: '#/bestellungen' }, o.waiting === 1 ? '1 unbestätigte Bestellung' : `${o.waiting} unbestätigte Bestellungen`))),
    section('Termine', table(['Termin', 'Event', 'Beginn', 'Vergeben', ''], shows, (s) => [dateName(s.date), `${s.eventName}, ${s.name}`, `${s.start} Uhr`, s.hasPlan ? `${s.sold} von ${s.forSale}` : 'kein Sitzplan', s.disabled ? 'deaktiviert' : ''], { href: (s) => `#/bestellungen/termin/${s.id}` })),
  ].filter(Boolean);
}

// ---- Events
const slugOf = (name) => name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
function imageField(hash) {
  const preview = el('img', { class: 'preview', alt: '', hidden: !hash, src: hash && `/api/media/${hash}` });
  const input = el('input', { id: 'e-image', type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  const error = el('p', { class: 'error', role: 'alert', hidden: true });
  const f = {
    node: el('div', { class: 'field' }, el('label', { for: 'e-image' }, 'Bild für die LED-Wand'), el('p', { class: 'field-hint' }, 'JPG, PNG oder WebP bis 3 MB, am besten im Format 1300 × 695.'), input, error, preview),
    input, hash,
    check: () => error.hidden,
  };
  input.addEventListener('change', async () => {
    const [file] = input.files;
    if (!file) return;
    error.hidden = true;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('Das Bild ist größer als 3 MB.');
      ({ hash: f.hash } = await staff('POST', '/media', file));
      preview.src = `/api/media/${f.hash}`;
      preview.hidden = false;
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
  });
  return f;
}

export async function eventsPage({ say }) {
  const events = await staff('GET', '/events');
  const slug = field('e-slug', 'Kurzform für die Adresse', { maxlength: 60, message: 'Nur Kleinbuchstaben, Ziffern und Bindestriche.', valid: (v) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) });
  let own = false;
  slug.input.addEventListener('input', () => { own = true; });
  const name = field('e-name', 'Name', { maxlength: 120, onInput: (v) => { if (!own) slug.input.value = slugOf(v); } });
  const date = field('e-date', 'Zeitraum als Text', { maxlength: 120, required: false, placeholder: 'zum Beispiel: März 2027' });
  const image = imageField(null);
  return [
    head('Events'),
    table(['Name', 'Zeitraum', 'Sichtbar'], events, (e) => [e.name, e.date_text, e.is_live ? 'ja' : 'nein'], { href: (e) => `#/events/${e.id}`, empty: 'Noch kein Event. Lege unten das erste an.' }),
    fold('Neues Event anlegen', form([name, date, slug, image], 'Event anlegen', async () => {
      const { id } = await staff('POST', '/events', { name: name.value, slug: slug.value, date_text: date.value, image: image.hash });
      say('Event angelegt. Es wird erst sichtbar, wenn du es einschaltest.');
      location.hash = `#/events/${id}`;
    }).node),
  ];
}

const categories = [1, 2, 3, 5].map((c) => [c, CATEGORY_NAME[c]]);
function typeForm(t, label, save) {
  const id = t?.id ?? 'neu';
  const name = field(`t-name-${id}`, 'Name', { maxlength: 80, value: t?.name ?? '' });
  const price = field(`t-price-${id}`, 'Preis in Euro', { inputmode: 'decimal', value: t ? euros(t.price) : '', message: 'Gib einen Preis an, zum Beispiel 12,50.', valid: (v) => cents(v) !== null });
  const note = field(`t-note-${id}`, 'Hinweis (freiwillig)', { required: false, maxlength: 200, value: t?.note ?? '' });
  const category = select(`t-cat-${id}`, 'Kategorie', categories, t?.category ?? 1);
  return form([name, price, { node: category }, note], label, () => save({ name: name.value, price: cents(price.value), category: Number(category.querySelector('select').value), note: note.value }));
}
function showForm(s, label, save) {
  const id = s?.id ?? 'neu';
  const time = (key, text) => field(`s-${key}-${id}`, text, { type: 'time', value: s?.[key] ?? '', message: 'Gib eine Uhrzeit an.' });
  const name = field(`s-name-${id}`, 'Name', { maxlength: 80, value: s?.name ?? '', placeholder: 'zum Beispiel: Premiere' });
  const date = field(`s-date-${id}`, 'Datum', { type: 'date', value: s?.date ?? '', message: 'Gib ein Datum an.' });
  const [entry, start, end] = [time('entry', 'Einlass'), time('start', 'Beginn'), time('end', 'Ende')];
  const off = checkbox(`s-off-${id}`, 'Deaktiviert (nicht buchbar)', { checked: s?.disabled });
  return form([name, date, entry, start, end, off], label, () => save({ name: name.value, date: date.value, entry: entry.value, start: start.value, end: end.value, disabled: off.input.checked }));
}

export async function eventPage({ args: [id], say, reload }) {
  const e = await staff('GET', `/events/${id}`);
  const then = (message) => () => { say(message); reload(); };
  const f = (key, label, more = {}) => field(`e-${key}`, label, { value: e[key], required: false, maxlength: 120, ...more });
  const parts = {
    name: f('name', 'Name', { required: true }), date_text: f('date_text', 'Zeitraum als Text'), location_name: f('location_name', 'Spielort'), street: f('street', 'Straße und Hausnummer'), zipcode: f('zipcode', 'PLZ', { maxlength: 12 }), city: f('city', 'Ort', { maxlength: 80 }),
    description: f('description', 'Beschreibung', { rows: 6, maxlength: 8000, hint: 'Leere Zeile = neuer Absatz, **fett**, *kursiv*, „- “ am Zeilenanfang = Liste.' }),
    content_warning: f('content_warning', 'Hinweis zum Inhalt (leer = keiner)', { rows: 3, maxlength: 2000 }),
  };
  const fsk = select('e-fsk', 'Altersfreigabe', [['', 'keine Angabe'], ...FSK.map((n) => [n, n ? `ab ${n} Jahren` : 'ohne Altersbeschränkung'])], e.fsk ?? '');
  const isLive = checkbox('e-live', 'Auf der Ticketseite sichtbar', { checked: e.is_live });
  const image = imageField(e.image);
  return [
    head(e.name, el('a', { href: `#/bestellungen/event/${e.id}` }, 'Bestellungen')),
    el('div', { class: 'columns' },
      section('Angaben', form([isLive, parts.name, parts.date_text, image, parts.description, parts.content_warning, { node: fsk }, parts.location_name, parts.street, parts.zipcode, parts.city], 'Änderungen speichern', async () => {
        const age = fsk.querySelector('select').value;
        await staff('PATCH', `/events/${id}`, { ...Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.value])), fsk: age === '' ? null : Number(age), is_live: isLive.input.checked, image: image.hash });
        then('Änderungen gespeichert.')();
      }).node),
      el('div', {},
        section('Termine',
          !e.shows.length && el('p', { class: 'empty' }, 'Noch kein Termin.'),
          ...e.shows.map((s) => el('div', { class: 'item' },
            el('p', {}, el('b', {}, `${dateName(s.date)}, ${s.start} Uhr`), ` ${s.name}`, s.disabled && ' (deaktiviert)'),
            el('p', {}, el('a', { href: `#/termin/${s.id}/plan` }, s.hasPlan ? 'Sitzplan' : 'Sitzplan anlegen'), ' ', el('a', { href: `#/bestellungen/termin/${s.id}` }, 'Bestellungen')),
            fold('Bearbeiten', [showForm(s, 'Termin speichern', (b) => staff('PUT', `/shows/${s.id}`, b).then(then('Termin gespeichert.'))).node, confirmButton('Termin löschen', `${s.name} löschen?`, 'Ja, löschen', () => staff('DELETE', `/shows/${s.id}`).then(then('Termin gelöscht.')))]))),
          fold('Neuer Termin', showForm(null, 'Termin anlegen', (b) => staff('POST', `/events/${id}/shows`, b).then((r) => { say('Termin angelegt. Jetzt fehlt noch der Sitzplan.'); location.hash = `#/termin/${r.id}/plan`; })).node)),
        section('Preise',
          !e.types.length && el('p', { class: 'empty' }, 'Noch kein Preis. Ohne Preis lässt sich kein Platz buchen.'),
          ...e.types.map((t) => el('div', { class: 'item' },
            el('p', {}, el('b', {}, `${t.name}, ${money(t.price)}`), ` ${CATEGORY_NAME[t.category]}`, t.note && `, ${t.note}`),
            fold('Bearbeiten', [typeForm(t, 'Preis speichern', (b) => staff('PATCH', `/types/${t.id}`, b).then(then('Preis gespeichert. Verkaufte Karten behalten ihren alten Preis.'))).node, confirmButton('Preis löschen', `„${t.name}“ löschen? Verkaufte Karten behalten ihren Preis.`, 'Ja, löschen', () => staff('DELETE', `/types/${t.id}`).then(then('Preis gelöscht.')))]))),
          fold('Neuer Preis', typeForm(null, 'Preis anlegen', (b) => staff('POST', `/events/${id}/types`, b).then(then('Preis angelegt.'))).node)))),
  ];
}

// ---- Sitzplan malen
const BRUSHES = [['1', CATEGORY_NAME[1]], ['2', CATEGORY_NAME[2]], ['3', CATEGORY_NAME[3]], ['5', CATEGORY_NAME[5]], ['4', CATEGORY_NAME[4]], ['.', 'Kein Platz']];
export async function planPage({ args: [id], say }) {
  const [{ name, plan, taken }, shows] = await Promise.all([staff('GET', `/shows/${id}/plan`), staff('GET', '/shows')]);
  const show = shows.find((s) => String(s.id) === id);
  const cells = (plan ?? defaultPlan).rows.map((r) => [...r.cells]);
  const labels = defaultPlan.rows.map((r) => r.label);
  const used = new Set(taken);
  let brush = '1';
  let dirty = !plan;
  let painting = false;

  const buttons = [];
  const info = el('p', { class: 'note', role: 'status' });
  const current = () => ({ rows: labels.map((label, i) => ({ label, cells: cells[i].join('') })) });
  const refresh = () => {
    const seats = seatsOf(current());
    const at = new Map(seats.map((s) => [`${s.row}${s.column}`, s]));
    labels.forEach((label, r) => cells[r].forEach((cell, c) => {
      const b = buttons[r][c];
      const seat = at.get(`${label}${c}`);
      b.dataset.cell = cell;
      b.textContent = seat ? String(seat.number) : '';
      b.classList.toggle('used', Boolean(seat && used.has(seat.id)));
      b.setAttribute('aria-label', seat ? `${seatName(seat.id)}, ${CATEGORY_NAME[seat.category]}${used.has(seat.id) ? ', gebucht' : ''}` : `Reihe ${label}, Feld ${c + 1}, kein Platz`);
    }));
    info.textContent = `${seats.length} Plätze, davon ${seats.filter((s) => s.category < 3).length} frei buchbar.${dirty ? ' Noch nicht gespeichert.' : ''}`;
  };
  const paint = (r, c) => {
    if (cells[r][c] === brush) return;
    cells[r][c] = brush;
    dirty = true;
    refresh();
  };
  // Gleiche Ausrichtung wie Saalplan und 3D-Ansicht: Reihe L oben, Platz 1 rechts, Bühne unten
  const grid = el('div', { class: 'editor', role: 'group', 'aria-label': 'Sitzplan' });
  labels.forEach(() => buttons.push([]));
  for (let r = labels.length - 1; r >= 0; r -= 1) {
    grid.append(el('span', { class: 'plan-label dark' }, labels[r]));
    for (let c = COLUMNS - 1; c >= 0; c -= 1) {
      const b = el('button', { type: 'button', class: 'cell', tabindex: r === 11 && c === COLUMNS - 1 ? '0' : '-1',
        onpointerdown: (e) => { e.target.releasePointerCapture?.(e.pointerId); painting = true; paint(r, c); },
        onpointerenter: () => { if (painting) paint(r, c); },
        onclick: () => paint(r, c),
        onkeydown(e) {
          const step = { ArrowLeft: [0, 1], ArrowRight: [0, -1], ArrowUp: [1, 0], ArrowDown: [-1, 0] }[e.key];
          const next = step && buttons[r + step[0]]?.[c + step[1]];
          if (!next) return;
          e.preventDefault();
          b.tabIndex = -1;
          next.tabIndex = 0;
          next.focus();
        } });
      buttons[r][c] = b;
      grid.append(b);
    }
  }
  const stop = () => { painting = false; };
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  refresh();

  const failure = el('p', { class: 'error', role: 'alert', hidden: true });
  const source = select('copy', 'Vorlage übernehmen', [['', 'bitte wählen'], ['0', 'Standardplan mit 268 Plätzen'], ...shows.filter((s) => s.hasPlan && String(s.id) !== id).map((s) => [s.id, `${s.eventName}, ${s.name}, ${dateName(s.date)}`])], '', async (value) => {
    if (value === '') return;
    const { plan: other } = value === '0' ? { plan: defaultPlan } : await staff('GET', `/shows/${value}/plan`);
    other.rows.forEach((r, i) => { cells[i] = [...r.cells]; });
    dirty = true;
    refresh();
  });
  const save = el('button', { class: 'btn primary', type: 'button', async onclick() {
    failure.hidden = true;
    save.disabled = true;
    try {
      await staff('PUT', `/shows/${id}/plan`, current());
      dirty = false;
      refresh();
      say('Sitzplan gespeichert.');
    } catch (e) {
      failure.textContent = e.message;
      failure.hidden = false;
    }
    save.disabled = false;
  } }, 'Sitzplan speichern');
  return {
    wide: true,
    leave: () => { window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); },
    node: [
      head(`Sitzplan ${name}`, show && el('a', { href: `#/events/${show.eventId}` }, `Zurück zu ${show.eventName}`)),
      used.size > 0 && el('p', { class: 'hinweis' }, `Für diesen Termin gibt es ${used.size} Karten. Du kannst nur noch die Kategorie freier Plätze ändern.`),
      el('fieldset', { class: 'brushes' }, el('legend', {}, 'Wähle eine Kategorie und male im Plan'), BRUSHES.map(([value, label]) => el('label', {},
        el('input', { type: 'radio', name: 'brush', value, checked: value === brush, onchange: () => { brush = value; } }), el('i', { class: 'cell', 'data-cell': value }), label))),
      el('div', { class: 'scroll' }, grid, el('p', { class: 'editor-stage' }, 'Bühne')),
      info, failure,
      el('div', { class: 'row end' }, source, save),
    ].filter(Boolean),
  };
}

// ---- Bestellungen
export async function ordersPage({ args: [kind, id] }) {
  const query = kind ? `?${kind === 'event' ? 'event' : 'show'}=${id}` : '';
  const [orders, shows] = await Promise.all([staff('GET', `/orders${query}`), staff('GET', '/shows')]);
  const box = el('div');
  const counter = el('p', { class: 'note', role: 'status' });
  let search = '';
  let status = '';
  const render = () => {
    const terms = search.trim().toLowerCase().split(/\s+/);
    const found = orders.filter((o) => (status === '' || o.status === Number(status)) && terms.every((t) => `${o.name} ${o.surname} ${o.code}`.toLowerCase().includes(t)));
    counter.textContent = `${found.length === 1 ? '1 Bestellung' : `${found.length} Bestellungen`}${orders.length === 5000 ? ' unter den neuesten 5000. Ältere findest du, wenn du einen Termin wählst.' : ''}`;
    // Lange Listen in Portionen, sonst baut der Browser tausende Zeilen für eine Suche
    box.replaceChildren(table(['Nummer', 'Name', 'Termin', 'Status', 'Bestellt am'], found.slice(0, 300), (o) => [o.code, `${o.surname}, ${o.name}`, `${o.eventName}, ${o.showName}`, badge(o.status), stamp(o.createdAt)], { href: (o) => `#/bestellung/${o.id}`, empty: 'Keine Bestellung gefunden.' }),
      found.length > 300 ? el('p', { class: 'note' }, 'Gezeigt werden die neuesten 300. Suche nach Name oder Nummer, um weiter einzugrenzen.') : '');
  };
  render();
  return [
    head('Bestellungen'),
    el('div', { class: 'filters' },
      select('f-show', 'Termin', [['', 'Alle Termine'], ...(kind === 'event' ? [[`event/${id}`, `Alle Termine von ${shows.find((s) => String(s.eventId) === id)?.eventName ?? 'diesem Event'}`]] : []), ...shows.map((s) => [`termin/${s.id}`, `${dateName(s.date)}, ${s.eventName}, ${s.name}`])], kind ? `${kind}/${id}` : '', (v) => { location.hash = `#/bestellungen${v && `/${v}`}`; }),
      select('f-status', 'Status', [['', 'Alle'], ...Object.entries(STATUS_NAME)], '', (v) => { status = v; render(); }),
      field('f-search', 'Name oder Nummer', { type: 'search', required: false, autocomplete: 'off', onInput: (v) => { search = v; render(); } }).node),
    counter, box,
  ];
}

export async function orderPage({ args: [id], say, reload }) {
  const [o, event] = await staff('GET', `/orders/${id}`).then(async (order) => [order, await staff('GET', '/shows').then((all) => all.find((s) => s.id === order.showId))]);
  const { types } = await staff('GET', `/events/${event.eventId}`);
  const act = async (method, path, body, message) => {
    await staff(method, path, body);
    say(message);
    reload();
  };
  const active = o.tickets.filter((t) => !t.cancelled);
  const open = o.status !== 0;
  const f = (key, label, more) => field(`o-${key}`, label, { value: o[key], maxlength: 80, autocomplete: 'off', ...more });
  const parts = { name: f('name', 'Vorname'), surname: f('surname', 'Nachname'), email: f('email', 'E-Mail', { type: 'email', required: false, maxlength: 254, message: 'Diese Adresse ist nicht vollständig.' }), phone: f('phone', 'Telefon', { type: 'tel', required: false, maxlength: 30 }), note: f('note', 'Interne Notiz', { rows: 3, required: false, maxlength: 2000 }) };
  const button = (label, run) => el('button', { class: 'btn outline', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await run(); } catch (error) { say(error.message); e.target.disabled = false; } } }, label);

  const ticket = (t) => {
    const name = seatName(t.seat);
    if (t.cancelled) return el('li', { class: 'gone' }, el('b', {}, name), el('span', {}, `Storniert${t.fee ? `, Gebühr ${money(t.fee)}` : ''}`));
    const fitting = types.filter((x) => x.category === t.category || t.category === 4);
    const seat = field(`seat-${t.id}`, 'Neuer Platz', { maxlength: 4, placeholder: 'F-9', message: 'Reihe und Platz mit Bindestrich, zum Beispiel F-9.', valid: (v) => /^[A-L]-[1-9][0-9]?$/i.test(v.trim()) });
    return el('li', {}, el('b', {}, name), el('span', {}, `${CATEGORY_NAME[t.category]}, ${t.typeName}, ${money(t.price)}${t.paid ? ', bezahlt' : ''}`),
      !t.paid && fold('Ändern', [
        form([seat], 'Umsetzen', () => act('PATCH', `/tickets/${t.id}`, { seat: seat.value.toUpperCase() }, 'Platz geändert.')).node,
        fitting.length > 1 && select(`type-${t.id}`, 'Preis', fitting.map((x) => [x.id, `${x.name}, ${money(x.price)}`]), t.typeId, (v) => act('PATCH', `/tickets/${t.id}`, { type: Number(v) }, 'Preis geändert.').catch((e) => say(e.message))),
        active.length > 1 && confirmButton('Karte stornieren', `${name} stornieren?`, 'Ja, stornieren', () => act('POST', `/tickets/${t.id}/cancel`, undefined, 'Karte storniert.')),
      ].filter(Boolean)));
  };
  const facts = [['Status', badge(o.status)], ['Event', `${o.eventName}, ${o.showName}`], ['Termin', `${dateName(o.show.date)}, ${o.show.start} Uhr`], ['Bestellt am', stamp(o.createdAt)], ['Über', `${{ customer: 'Ticketseite', presale: 'Vorverkauf', admin: 'Verwaltung', pos: 'Abendkasse' }[o.bookedBy]}${o.bookedByUser ? ` (${o.bookedByUser})` : ''}`],
    o.verifiedAt && ['Bestätigt am', stamp(o.verifiedAt)], o.expiresAt && ['Verfällt am', stamp(o.expiresAt)], o.cancelledAt && ['Storniert am', `${stamp(o.cancelledAt)}, ${o.cancelledBy}`]].filter(Boolean);
  return [
    head(`Bestellung ${o.code}`, el('a', { href: `#/bestellungen/termin/${o.showId}` }, 'Alle Bestellungen des Termins')),
    el('div', { class: 'columns' },
      el('div', {},
        section('Überblick', el('dl', { class: 'facts' }, facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
          open && el('div', { class: 'row' },
            o.status === WAITING && button('Bestätigen', () => act('POST', `/orders/${id}/verify`, undefined, 'Bestellung bestätigt.')),
            o.email && button('E-Mail erneut senden', () => act('POST', `/orders/${id}/resend`, undefined, 'E-Mail verschickt.'))),
          open && confirmButton('Bestellung stornieren', 'Alle Karten stornieren? Der Kunde bekommt eine E-Mail.', 'Ja, stornieren', () => act('POST', `/orders/${id}/cancel`, undefined, 'Bestellung storniert.'))),
        section('Karten', el('ul', { class: 'tickets' }, o.tickets.map(ticket)), el('p', { class: 'cart-line total' }, el('b', {}, 'Gesamt'), el('b', {}, money(active.reduce((s, t) => s + t.price, 0)))))),
      section('Kontakt und Notiz', form(Object.values(parts), 'Speichern', () => act('PATCH', `/orders/${id}`, Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.value])), 'Gespeichert.')).node)),
  ];
}

// ---- Anfragen
export async function requestsPage({ say, reload }) {
  const requests = await staff('GET', '/requests');
  const label = { open: 'Offen', done: 'Erledigt', declined: 'Abgelehnt' };
  return [
    head('Anfragen'),
    el('p', { class: 'note' }, 'Anfragen für Rollstuhl- und Hörplätze. Den Platz buchst du danach selbst auf der Ticketseite oder an der Abendkasse.'),
    !requests.length && el('p', { class: 'empty' }, 'Keine Anfragen.'),
    ...requests.map((r) => el('article', { class: `item request ${r.status}` },
      el('h2', {}, `${seatName(r.seat)}, ${r.name} ${r.surname}`),
      el('p', { class: 'note' }, `Nummer ${r.code}, ${r.eventName}, ${r.showName} am ${dateName(r.date)}, eingegangen ${stamp(r.createdAt)}`),
      el('p', { class: 'message' }, r.message),
      el('p', {}, el('a', { href: `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(`Deine Anfrage ${r.code}`)}` }, r.email), r.phone && `, ${r.phone}`),
      select(`r-${r.id}`, 'Status', Object.entries(label), r.status, async (status) => {
        try {
          await staff('PATCH', `/requests/${r.id}`, { status });
          say('Status gespeichert.');
          reload();
        } catch (e) {
          say(e.message);
        }
      }))),
  ].filter(Boolean);
}

// ---- Einstellungen
export async function settingsPage({ say }) {
  const values = await staff('GET', '/settings');
  const fields = SETTINGS.map((s) => {
    const id = `set-${s.key}`;
    if (s.type === 'bool') {
      const box = checkbox(id, s.label, { checked: values[s.key] === '1' });
      return { ...box, s, read: () => (box.input.checked ? '1' : '0') };
    }
    const type = { number: 'number', email: 'email', url: 'url' }[s.type] ?? 'text';
    const f = field(id, s.label, { type, required: s.type === 'number', value: values[s.key], maxlength: s.type === 'text' ? 4000 : 300, min: s.min, max: s.max, valid: (v) => checkSetting(s.key, v.trim()) === null, ...(s.type === 'text' && { rows: 3 }), message: { url: 'Die Adresse muss mit https:// beginnen.', number: `Eine Zahl von ${s.min} bis ${s.max}.`, email: 'Diese Adresse ist nicht vollständig.' }[s.type] });
    return { node: f.node, input: f.input, check: f.check, s, read: () => f.value };
  });
  const { node, submit } = form(fields, 'Einstellungen speichern', async () => {
    const changed = fields.filter((f) => f.read() !== values[f.s.key]);
    if (changed.length) await staff('PUT', '/settings', Object.fromEntries(changed.map((f) => [f.s.key, f.read()])));
    changed.forEach((f) => { values[f.s.key] = f.read(); });
    say('Einstellungen gespeichert.');
  });
  for (const [group, list] of Map.groupBy(fields, (f) => f.s.group)) list[0].node.before(el('h2', {}, group));
  submit.classList.remove('wide');
  return [head('Einstellungen'), el('p', { class: 'note' }, 'In längeren Texten: leere Zeile = neuer Absatz, **fett**, *kursiv*, „- “ = Liste.'), el('div', { class: 'narrow' }, node)];
}
