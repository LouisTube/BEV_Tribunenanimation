import { dateName, money } from '../../shared/order.js';
import { api, prepareCaptcha, takeCaptcha } from '../api.js';
import { el, richText, seatCount, seatIcon, seatName } from './dom.js';
import { checkbox, contactFields, customerOf, emptyContact, field, form } from './forms.js';
import { cart, orderView } from './order.js';

const STEPS = [['show', 'Termin'], ['seats', 'Plätze'], ['details', 'Angaben'], ['check', 'Prüfen'], ['ticket', 'Ticket']];
const SAVED = 'bev.contact';

const link = (href, label) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
const when = (show) => `${dateName(show.date)}, ${show.start} Uhr`;

function loadContact() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED));
    const text = (k) => (typeof saved[k] === 'string' ? saved[k].slice(0, 254) : '');
    return { ...emptyContact(), name: text('name'), surname: text('surname'), email: text('email'), email2: text('email'), phone: text('phone') };
  } catch {
    return null;
  }
}
function saveContact(contact) {
  try {
    if (contact) localStorage.setItem(SAVED, JSON.stringify(contact));
    else localStorage.removeItem(SAVED);
  } catch {
    // Speicher gesperrt: dann eben nicht merken
  }
}

/**
 * Bedienfeld als Linienverlauf der Theaterlinie 49: fünf Halte, der aktuelle ist aufgeklappt.
 * Daneben gibt es drei Seiten ohne Verlauf: Bestellung suchen, Bestellung ansehen, Platz anfragen.
 */
export function createPanel(root, store, { settings, events, user, onShow, onEvent, onLookFrom, onHighlight, onOrder, onHome, onSay }) {
  const staff = Boolean(user);
  let page = 'route';
  let step = 'show';
  let event = events.length === 1 ? events[0] : null;
  let show = null;
  let order = null;
  let openForm = null; // geöffnetes Formular bleibt stehen, sonst geht beim Tippen der Fokus verloren
  let sending = false;
  const saved = staff ? null : loadContact();
  let contact = saved ?? emptyContact();
  let remember = Boolean(saved);

  const heading = el('header', { class: 'show' });
  const route = el('ol', { class: 'route' });
  const bodies = {};
  const stops = {};
  for (const [key, label] of STEPS) {
    bodies[key] = el('div', { class: 'stop-body' });
    stops[key] = el('li', { class: 'stop' }, el('h2', { tabindex: '-1' }, label), bodies[key]);
    route.append(stops[key]);
  }
  const single = el('section', { class: 'single' });
  root.append(heading, route, single);

  const focusTarget = () => (page === 'route' ? stops[step] : single).querySelector('h2');
  const focus = () => focusTarget()?.focus({ preventScroll: true });
  const title = (name, text) => heading.replaceChildren(el('p', { class: 'show-title' }, name), text ? el('p', {}, text) : '');

  function go(next, { quiet = false } = {}) {
    page = 'route';
    step = next;
    single.replaceChildren(); // sonst gäbe es Feldnamen doppelt
    openForm = null;
    if (step === 'details' && !staff) prepareCaptcha();
    render();
    renderShow();
    renderTicket();
    root.scrollTop = 0;
    if (!quiet) focus();
  }
  function open(name, label, ...content) {
    page = name;
    openForm = null;
    bodies.details.replaceChildren();
    bodies.check.replaceChildren();
    bodies.ticket.replaceChildren();
    single.replaceChildren(el('h2', { tabindex: '-1' }, label), ...content.flat().filter(Boolean));
    render();
    root.scrollTop = 0;
    focus();
  }
  const back = (label = 'Zurück zur Platzwahl') => el('button', { class: 'link', type: 'button', onclick: () => (show ? go('seats') : go('show')) }, label);

  // ---- Halt 1: Termin
  function renderShow() {
    const body = bodies.show;
    if (step !== 'show') {
      return body.replaceChildren(...(show ? [
        el('p', { class: 'done' }, `${show.name}, ${when(show)}`),
        step === 'seats' || step === 'details' ? el('button', { class: 'link', type: 'button', onclick: () => go('show') }, 'Termin ändern') : '',
      ] : []));
    }
    if (!events.length) return body.replaceChildren(el('p', {}, 'Gerade sind keine Karten im Verkauf.'));
    if (!event) {
      return body.replaceChildren(el('ul', { class: 'choices' }, events.map((e) => el('li', {}, el('button', { class: 'choice', type: 'button', onclick: () => chooseEvent(e) }, el('b', {}, e.name), e.dateText && el('span', {}, e.dateText))))));
    }
    const { name, street, zipcode, city } = event.location;
    const place = [name, street, `${zipcode} ${city}`.trim()].filter(Boolean).join(', ');
    return body.replaceChildren(...[
      event.shows.length
        ? el('ul', { class: 'choices' }, event.shows.map((s) =>
          el('li', {}, el('button', { class: 'choice', type: 'button', 'aria-current': s === show && 'true', onclick: (e) => chooseShow(s, e.currentTarget) },
            el('b', {}, dateName(s.date)), el('span', {}, s.name),
            el('span', {}, `Einlass ${s.entry}, Beginn ${s.start}, Ende ${s.end} Uhr`),
            el('span', { class: s.free ? 'free' : 'sold-out' }, s.free ? `${seatCount(s.free)} frei` : 'Ausgebucht')))))
        : el('p', {}, 'Für diese Veranstaltung gibt es gerade keine buchbaren Termine.'),
      event.description && el('div', { class: 'about' }, richText(event.description)),
      place && el('p', {}, el('b', {}, 'Ort: '), place),
      event.fsk !== null && el('p', {}, el('b', {}, 'Freigegeben: '), event.fsk ? `ab ${event.fsk} Jahren` : 'ohne Altersbeschränkung'),
      event.warning && el('div', { class: 'warning' }, el('b', {}, 'Hinweis zum Inhalt'), richText(event.warning)),
      events.length > 1 && el('button', { class: 'link', type: 'button', onclick: () => { event = null; go('show'); } }, 'Andere Veranstaltung'),
    ].filter(Boolean));
  }
  function chooseEvent(next) {
    event = next;
    onEvent(event);
    go('show');
  }
  async function chooseShow(next, button) {
    if (next === show && store.selected().length) return go('seats');
    button.disabled = true;
    try {
      if (!(await onShow(next))) {
        button.disabled = false;
        return undefined;
      }
      show = next;
      return go('seats');
    } catch (error) {
      button.disabled = false;
      return onSay(error.message);
    }
  }

  // ---- Halt 2: Plätze
  function remove(seat, index) {
    onHighlight(null);
    store.toggle(seat.id);
    const left = bodies.seats.querySelectorAll('.remove');
    (left[Math.min(index, left.length - 1)] ?? stops.seats.querySelector('h2')).focus({ preventScroll: true });
  }
  function seatItem(seat, index) {
    const types = store.typesFor(seat);
    const current = store.typeOf(seat.id);
    const price = types.length > 1
      ? el('select', { 'aria-label': `Preis für ${seatName(seat.id)}`, onchange: (e) => store.setType(seat.id, Number(e.target.value)) },
        types.map((t) => el('option', { value: t.id, selected: t === current }, `${t.name}, ${money(t.price)}`)))
      : el('span', { class: 'price' }, `${current.name}, ${money(current.price)}`);
    return el('li', { onmouseenter: () => onHighlight(seat.id), onmouseleave: () => onHighlight(null) },
      el('span', { class: 'seat-name' }, 'Reihe ', el('b', {}, seat.row), ' Platz ', el('b', {}, String(seat.number)), seatIcon(seat)),
      el('button', { class: 'link look', type: 'button', 'aria-label': `Blick zur Bühne von ${seatName(seat.id)}`, onclick: () => onLookFrom(seat) }, 'Blick'),
      el('button', { class: 'link remove', type: 'button', 'aria-label': `${seatName(seat.id)} entfernen`, onclick: () => remove(seat, index) }, 'Entfernen'),
      price);
  }
  function renderSeats(selected) {
    const body = bodies.seats;
    if (step === 'show' || step === 'ticket') return body.replaceChildren();
    if (step !== 'seats') {
      return body.replaceChildren(
        el('p', { class: 'done' }, selected.map((s) => seatName(s.id)).join('; ')),
        el('button', { class: 'link', type: 'button', onclick: () => go('seats') }, 'Plätze ändern'),
      );
    }
    if (!selected.length) {
      return body.replaceChildren(
        el('p', { class: 'hint' }, 'Tippe auf einen leuchtenden Sitz. Dunkle Sitze sind vergeben oder gesperrt.'),
        el('p', { class: 'free-count' }, `${seatCount(store.freeCount())} frei`),
        ...richText(settings.seat_note).map((n) => (n.classList.add('note'), n)),
      );
    }
    // Die Auswahlliste nicht unter dem Finger neu bauen, wenn nur ein Preis gewechselt wurde
    const focused = document.activeElement?.closest?.('.seat-list select')?.getAttribute('aria-label');
    body.replaceChildren(
      el('ul', { class: 'seat-list' }, selected.map(seatItem)),
      el('p', { class: 'cart-line total' }, el('b', {}, 'Gesamt'), el('b', {}, money(store.total()))),
      el('button', { class: 'btn primary wide', type: 'button', onclick: () => go('details') }, `Weiter mit ${selected.length === 1 ? '1 Platz' : `${selected.length} Plätzen`}`),
      el('button', { class: 'link', type: 'button', onclick: () => { store.clear(); focus(); } }, 'Auswahl leeren'),
    );
    if (focused) body.querySelector(`select[aria-label="${CSS.escape(focused)}"]`)?.focus();
    return undefined;
  }

  // ---- Halt 3: Angaben
  function renderDetails() {
    if (step === 'check') return bodies.details.replaceChildren(el('p', { class: 'done' }, `${contact.name} ${contact.surname}${contact.noEmail ? '' : `, ${contact.email}`}`), el('button', { class: 'link', type: 'button', onclick: () => go('details') }, 'Angaben ändern'));
    if (step !== 'details') return bodies.details.replaceChildren();
    if (openForm) return undefined;
    const fields = contactFields(contact, { emailOptional: staff });
    const keep = !staff && checkbox('remember', 'Angaben in diesem Browser merken', { checked: remember, onChange: (on) => { remember = on; if (!on) saveContact(null); } });
    openForm = form([...fields, keep].filter(Boolean), 'Weiter zur Prüfung', () => {
      if (remember && !staff) saveContact(customerOf(contact));
      go('check');
    });
    return bodies.details.replaceChildren(openForm.node);
  }

  // ---- Halt 4: Prüfen und bestellen
  const withLink = (before, label, href, after) => [before, href ? link(href, label) : label, after];
  function confirmations() {
    if (staff) return [checkbox('c-staff', 'Die Kundin oder der Kunde kennt Datenschutzerklärung, Stornoregeln, Altersfreigabe und Abholzeit.', { required: true })];
    const box = (id, ...text) => checkbox(id, el('span', {}, text.flat()), { required: true });
    return [
      box('c-privacy', withLink('Ich habe die ', 'Datenschutzerklärung', settings.privacy_url, ' gelesen und bin einverstanden, dass meine Angaben für diese Reservierung gespeichert werden.')),
      box('c-terms', withLink('Ich akzeptiere die ', 'AGB', settings.terms_url, ' und die Stornoregeln: kostenlos bis 12 Stunden vor Beginn. Danach geht es nur noch über den Veranstalter und kostet ein Drittel des Preises. Hole ich die Karten nicht ab, sind zwei Drittel fällig.')),
      (event.fsk !== null || event.warning) && box('c-age', `Ich habe ${[event.fsk !== null && 'die Altersfreigabe', event.warning && 'den Hinweis zum Inhalt'].filter(Boolean).join(' und ')} gelesen.`),
      box('c-pickup', 'Ich hole die Karten bis 20 Minuten vor Beginn ab. Danach darf die Kasse sie weiterverkaufen.'),
    ].filter(Boolean);
  }
  function renderCheck(selected) {
    if (step !== 'check') return bodies.check.replaceChildren();
    if (openForm) return undefined;
    const tickets = selected.map((s) => ({ seat: s.id, category: s.category, typeName: store.typeOf(s.id).name, price: store.typeOf(s.id).price }));
    openForm = form(confirmations(), staff ? 'Verbindlich buchen' : 'Zahlungspflichtig bestellen', send);
    return bodies.check.replaceChildren(
      cart(tickets),
      el('p', {}, 'Du bezahlst an der Abendkasse.'),
      event.fsk !== null ? el('p', { class: 'note' }, event.fsk ? `Freigegeben ab ${event.fsk} Jahren` : 'Ohne Altersbeschränkung') : '',
      ...(event.warning ? richText(event.warning) : []),
      openForm.node,
    );
  }
  async function send() {
    sending = true;
    try {
      const body = { showId: show.id, seats: store.seats(), total: store.total(), customer: customerOf(contact), consent: true };
      if (!staff) body.captcha = await takeCaptcha();
      setOrder(await api('POST', '/orders', body));
      sending = false;
      if (staff) contact = emptyContact();
      onOrder(order, { isNew: true });
      go('ticket');
    } catch (error) {
      // Abgebrochen, bevor die Antwort da war? Sind die Plätze jetzt vergeben, kam die Bestellung noch an.
      const now = error.status === 0 && (await api('GET', `/shows/${show.id}`).catch(() => null));
      const arrived = now && store.selected().every((s) => now.taken.includes(s.id));
      sending = false;
      if (!staff) prepareCaptcha();
      if (error.data?.taken) {
        store.setTaken([...store.taken, ...error.data.taken]);
        go('seats');
        onSay(`${error.message} Such dir dafür andere aus.`);
        return;
      }
      if (arrived) {
        store.clear();
        open('request', 'Verbindung abgebrochen', el('p', {}, `Deine Plätze sind jetzt vergeben, die Bestellung ist also wahrscheinlich angekommen. ${staff ? 'Suche sie bitte im internen Bereich' : 'Schau bitte in dein E-Mail-Postfach'}, bevor du es noch einmal versuchst.`), back());
        return;
      }
      throw error;
    }
  }

  // ---- Halt 5: Ticket
  function setOrder(next) {
    order = next;
    store.setOwn(order.status ? order.tickets.map((t) => t.seat) : []);
  }
  const orderPage = (code) => orderView(order, settings, {
    code, onSay,
    onChange(next) {
      setOrder(next);
      onOrder(order);
      if (page === 'order') showOrder(order);
      else go('ticket');
    },
  });
  function renderTicket() {
    if (step !== 'ticket' || page !== 'route') return bodies.ticket.replaceChildren();
    return bodies.ticket.replaceChildren(orderPage(''), el('button', { class: 'link', type: 'button', onclick: restart }, 'Weitere Karten bestellen'));
  }
  function restart() {
    page = 'route';
    order = null;
    store.setOwn([]);
    onOrder(null);
    go(show ? 'seats' : 'show');
  }

  // ---- Seiten ohne Verlauf
  function showOrder(next, code = '') {
    if (show?.id !== next.show.id) show = null; // der Saal zeigt jetzt den Termin der Bestellung, nicht mehr den gewählten
    setOrder(next);
    open('order', `Bestellung ${order.code}`, orderPage(code), el('button', { class: 'link', type: 'button', onclick: () => { restart(); onHome(); } }, 'Zur Startseite'));
  }
  function find() {
    const email = field('find-email', 'E-Mail', { type: 'email', autocomplete: 'email', maxlength: 254, message: 'Gib die E-Mail-Adresse deiner Bestellung ein.' });
    const number = field('find-code', 'Bestellnummer', { autocapitalize: 'characters', autocomplete: 'off', minlength: 4, maxlength: 20, message: 'Gib die Bestellnummer aus der E-Mail ein.' });
    open('find', 'Bestellung verwalten',
      el('p', {}, 'Karten ansehen, bestätigen oder stornieren. Beide Angaben stehen in deiner E-Mail.'),
      form([email, number], 'Bestellung öffnen', async () => {
        const { id } = await api('POST', '/orders/find', { email: email.value, code: number.value });
        const found = await api('GET', '/order', undefined, { order: id });
        onOrder(found);
        showOrder(found);
      }).node,
      el('button', { class: 'link', type: 'button', onclick: onHome }, 'Zur Startseite'));
  }
  function request(seat) {
    prepareCaptcha();
    const message = field('message', 'Was brauchst du?', { rows: 4, maxlength: 2000, message: 'Schreib uns kurz, was du brauchst.' });
    const privacy = checkbox('c-privacy', el('span', {}, withLink('Ich habe die ', 'Datenschutzerklärung', settings.privacy_url, ' gelesen und bin einverstanden, dass meine Angaben für diese Anfrage gespeichert werden.')), { required: true });
    open('request', `${seatName(seat.id)} anfragen`,
      el('p', { class: 'kind' }, seatIcon(seat), seat.wheelchair ? 'Rollstuhlplatz' : 'Platz für Menschen mit Hörbehinderung'),
      richText(settings.request_intro),
      form([...contactFields(contact), message, privacy], 'Anfrage senden', async () => {
        const { code } = await api('POST', '/requests', { showId: show.id, seat: seat.id, customer: customerOf(contact), message: message.value, consent: true, captcha: await takeCaptcha() });
        open('request', 'Anfrage gesendet', el('p', { class: 'status confirmed' }, `Nummer ${code}`), richText(settings.request_done), back());
      }).node,
      back());
  }

  function render() {
    if (sending) return;
    const selected = store.selected();
    if (['details', 'check'].includes(step) && !selected.length) {
      step = 'seats';
      openForm = null;
    }
    const inRoute = page === 'route';
    route.hidden = !inRoute;
    single.hidden = inRoute;
    root.dataset.step = inRoute ? step : page;
    root.dataset.empty = String(!selected.length);
    if (page === 'order') title(order.event, order.show.name);
    else if (event) title(event.name, event.dateText);
    else title('Karten reservieren');
    if (!inRoute) return;

    const at = STEPS.findIndex(([k]) => k === step);
    STEPS.forEach(([key], i) => {
      stops[key].dataset.state = i < at ? 'done' : i === at ? 'current' : 'next';
      if (i === at) stops[key].setAttribute('aria-current', 'step');
      else stops[key].removeAttribute('aria-current');
    });
    renderSeats(selected);
    renderDetails();
    renderCheck(selected);
  }
  // Termin und Ticket hängen nicht von der Platzwahl ab und werden nur beim Wechsel des Halts neu gebaut
  store.subscribe(render);
  go('show', { quiet: true });

  return {
    get step() { return page === 'route' ? step : page; },
    get show() { return show; },
    get sending() { return sending; },
    go, find, showOrder, request, focus, chooseEvent, restart,
  };
}
