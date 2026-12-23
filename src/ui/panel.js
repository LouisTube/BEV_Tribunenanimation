import { el, seatCount, seatName, wheelchairIcon } from './dom.js';

const STEPS = [
  ['seats', 'Plätze'],
  ['details', 'Angaben'],
  ['ticket', 'Ticket'],
];

/**
 * Bedienfeld als Linienverlauf der Theaterlinie 49: drei Halte, der aktuelle ist aufgeklappt.
 */
export function createPanel(root, store, { onLookFrom, onHighlight, onStep }) {
  let step = 'seats';
  let reservation = null;
  const contact = { name: '', email: '' };

  const bodies = {};
  const stops = {};
  const heading = el('header', { class: 'show' }, el('p', { class: 'show-title' }, 'Greta – Faust ohne Faust'), el('p', {}, 'Das Musical, 2027'));
  const route = el('ol', { class: 'route' });
  for (const [key, label] of STEPS) {
    bodies[key] = el('div', { class: 'stop-body' });
    stops[key] = el('li', { class: 'stop' }, el('h2', { tabindex: '-1' }, label), bodies[key]);
    route.append(stops[key]);
  }
  root.append(heading, route);

  function go(next, focus = true) {
    step = next;
    render();
    onStep?.(step);
    if (focus) stops[step].querySelector('h2').focus({ preventScroll: true });
    root.scrollTop = 0;
  }

  /** Nach dem Entfernen steht der Fokus auf dem nächsten Platz, sonst auf der Überschrift. */
  function remove(seat, index) {
    onHighlight(null);
    store.toggle(seat.id);
    const left = bodies.seats.querySelectorAll('.remove');
    (left[Math.min(index, left.length - 1)] ?? stops[step].querySelector('h2')).focus({ preventScroll: true });
  }

  function seatItem(seat, index, editable) {
    const name = seatName(seat);
    return el(
      'li',
      { onmouseenter: () => onHighlight(seat.id), onmouseleave: () => onHighlight(null) },
      el('span', { class: 'seat-name' }, 'Reihe ', el('b', {}, seat.row), ' Platz ', el('b', {}, String(seat.number)), seat.wheelchair && [wheelchairIcon(), el('span', { class: 'sr-only' }, 'Rollstuhlplatz')]),
      editable && el('button', { class: 'link', 'aria-label': `Blick zur Bühne von ${name}`, onclick: () => onLookFrom(seat) }, 'Blick'),
      editable && el('button', { class: 'link remove', 'aria-label': `${name} entfernen`, onclick: () => remove(seat, index) }, 'Entfernen'),
    );
  }

  function renderSeats(selected) {
    const body = bodies.seats;
    if (step === 'ticket') return body.replaceChildren(el('p', { class: 'done' }, seatCount(reservation.seats.length)));
    if (step === 'details') {
      return body.replaceChildren(
        el('p', { class: 'done' }, selected.map(seatName).join('; ')),
        el('button', { class: 'link', onclick: () => go('seats') }, 'Plätze ändern'),
      );
    }
    if (!selected.length) {
      return body.replaceChildren(
        el('p', { class: 'hint' }, 'Tippe auf einen leuchtenden Sitz. Dunkle Sitze sind vergeben oder gesperrt.'),
        el('p', { class: 'free-count' }, `${store.freeCount()} Plätze sind frei.`),
        el('p', { class: 'note' }, 'Lass bitte keinen einzelnen Platz frei. Ab Reihe B beginnt die Tribüne mit Stufen, ein barrierefreier Zugang ist dort nicht gewährleistet.'),
      );
    }
    return body.replaceChildren(...[
      el('ul', { class: 'seat-list' }, selected.map((s, i) => seatItem(s, i, true))),
      selected.some((s) => s.wheelchair) && el('p', { class: 'note' }, 'Rollstuhlplätze vergeben wir auf Anfrage. Du bekommst dazu eine Rückmeldung.'),
      el('button', { class: 'btn primary wide', onclick: () => go('details') }, `Weiter mit ${selected.length === 1 ? '1 Platz' : `${selected.length} Plätzen`}`),
      el('button', { class: 'link', onclick: () => { store.clear(); go('seats'); } }, 'Auswahl leeren'),
    ].filter(Boolean));
  }

  function field(id, label, type, autocomplete, message) {
    const error = el('p', { class: 'error', id: `${id}-error`, hidden: true }, message);
    const input = el('input', { id, name: id, type, autocomplete, required: true, 'aria-describedby': `${id}-error` });
    input.value = contact[id];
    input.addEventListener('input', () => {
      contact[id] = input.value;
      if (!error.hidden) check();
    });
    const check = () => {
      const ok = input.value.trim() !== '' && input.checkValidity();
      error.hidden = ok;
      input.setAttribute('aria-invalid', String(!ok));
      return ok;
    };
    return { node: el('div', { class: 'field' }, el('label', { for: id }, label), input, error), input, check };
  }

  let submit = null;
  function renderDetails(selected) {
    if (step !== 'details') {
      submit = null;
      return bodies.details.replaceChildren();
    }
    const label = `${seatCount(selected.length)} reservieren`;
    // Offenes Formular behalten, sonst geht beim Tippen der Fokus verloren
    if (submit) {
      submit.disabled = false;
      submit.textContent = label;
      return undefined;
    }
    const name = field('name', 'Name', 'text', 'name', 'Gib den Namen an, auf den reserviert wird.');
    const email = field('email', 'E-Mail', 'email', 'email', 'Gib eine vollständige E-Mail-Adresse an, zum Beispiel name@beispiel.de.');
    const failure = el('p', { class: 'error', role: 'alert', hidden: true });
    submit = el('button', { class: 'btn primary wide', type: 'submit' }, label);
    const form = el('form', { novalidate: true }, name.node, email.node, failure, submit);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const bad = [name, email].filter((f) => !f.check());
      if (bad.length) return bad[0].input.focus();
      submit.disabled = true;
      try {
        pending = true;
        reservation = await store.reserve({ name: contact.name.trim(), email: contact.email.trim() });
        pending = false;
        go('ticket');
      } catch (err) {
        pending = false;
        if (!store.selected().length) go('seats');
        else render();
        const box = bodies[step].querySelector('[role=alert]') ?? bodies[step].appendChild(el('p', { class: 'error', role: 'alert' }));
        box.textContent = err.message;
        box.hidden = false;
      }
    });
    return bodies.details.replaceChildren(form);
  }

  function renderTicket() {
    if (step !== 'ticket') return bodies.ticket.replaceChildren();
    const seats = reservation.seats.map((id) => store.hall.byId.get(id));
    bodies.ticket.replaceChildren(
      el(
        'article',
        { class: 'ticket' },
        el('div', { class: 'ticket-head' }, el('span', { class: 'line-no' }, '49'), el('p', {}, el('b', {}, 'Greta – Faust ohne Faust'), 'Endhalt Bühne')),
        el('ul', { class: 'seat-list' }, seats.map((s, i) => seatItem(s, i, false))),
        el('dl', {}, el('dt', {}, 'Name'), el('dd', {}, reservation.name), el('dt', {}, 'Nummer'), el('dd', { class: 'code' }, reservation.code)),
        reservation.requested.length > 0 && el('p', { class: 'note' }, `Angefragt, noch nicht bestätigt: ${reservation.requested.map((id) => seatName(store.hall.byId.get(id))).join('; ')}`),
      ),
      el('p', { class: 'hint' }, 'Das ist ein Test. Es wurde nichts verschickt und kein echter Platz reserviert.'),
      el('button', { class: 'btn primary wide', onclick: () => window.print() }, 'Ticket drucken'),
      el('button', { class: 'link', onclick: () => reset(true) }, 'Weitere Plätze wählen'),
    );
  }

  function reset(focus = false) {
    if (reservation) contact.name = contact.email = '';
    reservation = null;
    go('seats', focus);
  }

  let pending = false;
  function render() {
    if (pending) return;
    const selected = store.selected();
    if (step === 'details' && !selected.length) step = 'seats';
    const at = STEPS.findIndex(([k]) => k === step);
    STEPS.forEach(([key], i) => {
      stops[key].dataset.state = i < at ? 'done' : i === at ? 'current' : 'next';
      if (i === at) stops[key].setAttribute('aria-current', 'step');
      else stops[key].removeAttribute('aria-current');
    });
    root.dataset.step = step;
    root.dataset.empty = String(!selected.length);
    renderSeats(selected);
    renderDetails(selected);
    renderTicket();
  }

  store.subscribe(render);
  render();
  return { get step() { return step; }, go, reset, focus: () => stops[step].querySelector('h2').focus({ preventScroll: true }) };
}
