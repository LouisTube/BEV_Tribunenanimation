import { el, seatName, wheelchairIcon } from './dom.js';

const WORD = { free: 'frei', booked: 'vergeben', blocked: 'gesperrt', selected: 'ausgewählt' };

/**
 * Saalplan in der Aufsicht, gleiche Ausrichtung wie der 3D-Blick von der Bühne.
 * Pfeiltasten wandern durch die Plätze, Eingabe oder Leertaste wählt.
 */
export function createPlan(root, store, { onPick, onClose }) {
  const { hall } = store;
  const buttons = new Map();
  const firstTier = hall.rows.find((r) => r.type !== 'chair');
  const width = hall.maxColumn - hall.minColumn + 1;
  const grid = el('div', { class: 'plan-grid', role: 'group', 'aria-label': 'Sitzplätze' });

  for (const row of [...hall.rows].reverse()) {
    const line = el('div', { class: `plan-row ${row.type}`, role: 'group', 'aria-label': `Reihe ${row.label}` });
    line.append(el('span', { class: 'plan-label', 'aria-hidden': 'true' }, row.label));
    const seats = [...row.seats].reverse();
    for (const seat of seats) {
      const b = el('button', { class: 'plan-seat', tabindex: '-1', style: `grid-column:${Math.round(hall.maxColumn - seat.column) + 2}`, onclick: () => onPick(seat.id) }, String(seat.number), seat.wheelchair && wheelchairIcon());
      b.classList.toggle('special', seat.wheelchair);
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

  root.append(
    el('div', { class: 'plan-head' }, el('h2', { id: 'plan-title', tabindex: '-1' }, 'Saalplan'), el('button', { class: 'btn outline', onclick: onClose }, 'Zum 3D-Saal')),
    el('div', { class: 'plan-scroll', tabindex: '-1' }, el('div', { class: 'plan-sheet', style: `--cols:${width}` }, grid, el('div', { class: 'plan-stage' }, 'Bühne'))),
  );

  let current = null;
  const setCurrent = (id, focus) => {
    if (current) buttons.get(current).tabIndex = -1;
    current = id;
    buttons.get(id).tabIndex = 0;
    if (focus) buttons.get(id).focus();
  };
  setCurrent((hall.seats.find((s) => store.status(s.id) === 'free') ?? hall.seats[0]).id);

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

  const render = () => {
    for (const [id, b] of buttons) {
      const status = store.status(id);
      if (b.dataset.status === status) continue;
      b.dataset.status = status;
      const seat = hall.byId.get(id);
      b.setAttribute('aria-label', `${seatName(seat)}${seat.wheelchair ? ', Rollstuhlplatz auf Anfrage' : ''}, ${WORD[status]}`);
      b.setAttribute('aria-pressed', String(status === 'selected'));
      b.setAttribute('aria-disabled', String(status === 'booked' || status === 'blocked'));
    }
  };
  store.subscribe(render);
  render();
  return { focus: () => root.querySelector('h2').focus({ preventScroll: true }) };
}
