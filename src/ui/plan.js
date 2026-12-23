import { el, seatIcon, seatName } from './dom.js';

const WORD = { free: 'frei', booked: 'vergeben', blocked: 'gesperrt', selected: 'ausgewählt' };

/**
 * Sitzplan in der Aufsicht, gleiche Ausrichtung wie der Blick von der Bühne.
 * Pfeiltasten wandern durch die Plätze, Eingabe oder Leertaste wählt. Auch die Abendkasse nutzt ihn.
 */
export function seatGrid(hall, { status, onPick, describe = () => '', words = WORD, locked = ['booked', 'blocked'] }) {
  const buttons = new Map();
  const firstTier = hall.rows.find((r) => r.type !== 'chair');
  const grid = el('div', { class: 'plan-grid', role: 'group', 'aria-label': 'Sitzplätze' });

  for (const row of [...hall.rows].reverse()) {
    const line = el('div', { class: `plan-row ${row.type}`, role: 'group', 'aria-label': `Reihe ${row.label}` });
    line.append(el('span', { class: 'plan-label', 'aria-hidden': 'true' }, row.label));
    for (const seat of [...row.seats].reverse()) {
      const b = el('button', { class: 'plan-seat', type: 'button', tabindex: '-1', style: `grid-column:${hall.maxColumn - seat.column + 2}`, onclick: () => onPick(seat.id) }, String(seat.number), seatIcon(seat));
      b.classList.toggle('special', seat.wheelchair || seat.hearing);
      b.dataset.id = seat.id;
      buttons.set(seat.id, b);
      line.append(b);
    }
    // Aufgang zwischen den Blöcken
    row.seats.slice(1).forEach((seat, i) => {
      const left = row.seats[i];
      if (row.type === 'chair' || seat.column - left.column < 2) return;
      line.append(el('span', { class: 'plan-aisle', 'aria-hidden': 'true', style: `grid-column:${hall.maxColumn - seat.column + 3} / ${hall.maxColumn - left.column + 2}` }, row === firstTier ? 'Aufgang' : ''));
    });
    line.append(el('span', { class: 'plan-label end', 'aria-hidden': 'true' }, row.label));
    grid.append(line);
  }

  let current = null;
  const setCurrent = (id, focus) => {
    if (current) buttons.get(current).tabIndex = -1;
    current = id;
    buttons.get(id).tabIndex = 0;
    if (focus) buttons.get(id).focus();
  };
  setCurrent((hall.seats.find((s) => status(s.id) === 'free') ?? hall.seats[0]).id);

  grid.addEventListener('focusin', (e) => {
    if (e.target.dataset.id) setCurrent(e.target.dataset.id);
  });
  grid.addEventListener('keydown', (e) => {
    const seat = hall.byId.get(current);
    const row = hall.rows[seat.rowIndex];
    const i = row.seats.indexOf(seat);
    let next = null;
    if (e.key === 'ArrowLeft') next = row.seats[i + 1];
    else if (e.key === 'ArrowRight') next = row.seats[i - 1];
    else if (e.key === 'Home') next = row.seats.at(-1);
    else if (e.key === 'End') next = row.seats[0];
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const other = hall.rows[seat.rowIndex + (e.key === 'ArrowUp' ? 1 : -1)];
      if (other) next = other.seats.reduce((a, b) => (Math.abs(b.column - seat.column) < Math.abs(a.column - seat.column) ? b : a));
    } else return;
    e.preventDefault();
    if (next) setCurrent(next.id, true);
  });

  const refresh = () => {
    for (const [id, b] of buttons) {
      const now = status(id);
      const more = describe(id);
      if (b.dataset.status === now && b.dataset.more === more) continue;
      b.dataset.status = now;
      b.dataset.more = more;
      const seat = hall.byId.get(id);
      const kind = seat.wheelchair ? ', Rollstuhlplatz auf Anfrage' : seat.hearing ? ', Hörplatz auf Anfrage' : '';
      b.setAttribute('aria-label', `${seatName(id)}${kind}, ${words[now]}${more}`);
      b.setAttribute('aria-pressed', String(now === 'selected'));
      b.setAttribute('aria-disabled', String(locked.includes(now)));
    }
  };
  refresh();
  return {
    node: el('div', { class: 'plan-sheet', style: `--cols:${hall.maxColumn - hall.minColumn + 1}` }, grid, el('div', { class: 'plan-stage' }, 'Bühne')),
    refresh,
  };
}

/** Saalplan des Kundenbereichs, folgt dem Zustand und wechselt mit dem Termin. */
export function createPlan(root, store, { onPick, onClose }) {
  const scroll = el('div', { class: 'plan-scroll', tabindex: '-1' });
  root.append(el('div', { class: 'plan-head' }, el('h2', { id: 'plan-title', tabindex: '-1' }, 'Saalplan'), el('button', { class: 'btn outline', onclick: onClose }, 'Zum 3D-Saal')), scroll);
  let hall = null;
  let grid = null;
  const render = () => {
    if (store.hall === hall) return grid.refresh();
    hall = store.hall;
    grid = seatGrid(hall, { status: store.status, onPick });
    return scroll.replaceChildren(grid.node);
  };
  store.subscribe(render);
  render();
  return { focus: () => root.querySelector('h2').focus({ preventScroll: true }) };
}
