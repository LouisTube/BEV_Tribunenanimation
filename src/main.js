import '@fontsource/fira-sans/400.css';
import '@fontsource/fira-sans/500.css';
import '@fontsource/fira-sans/600.css';
import '@fontsource/fira-sans/700.css';
import './style.css';
import hallData from './data/hall.json';
import bookings from './data/bookings.json';
import { bookedFrom, createHall } from './seating.js';
import { createStore } from './store.js';
import { createPanel } from './ui/panel.js';
import { createPlan } from './ui/plan.js';
import { seatName } from './ui/dom.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const params = new URLSearchParams(location.search);

let storage = null;
try {
  storage = window.localStorage;
} catch {
  // Speicher gesperrt: Reservierungen gelten dann nur bis zum Neuladen
}
const hall = createHall(hallData);
const store = createStore({ hall, booked: bookedFrom(hall, bookings), storage });

let scene = null;
let view = 'loading';
let seatOrigin = null;
let returnTo = null;

// Gleiche Bedingung wie in style.css: Bedienfeld unten statt rechts
const sheet = matchMedia('(max-width: 599px), (max-width: 899px) and (orientation: portrait)');
const panelEl = $('#panel');

function inset() {
  const open = view === 'select' || view === 'plan';
  if (!open) return { top: 0, right: 0, bottom: 0 };
  const r = panelEl.getBoundingClientRect();
  return sheet.matches ? { top: $('.legend').getBoundingClientRect().bottom, right: 0, bottom: r.height } : { top: 0, right: r.width, bottom: 0 };
}

function show(next) {
  view = next;
  app.dataset.view = next;
  for (const node of document.querySelectorAll('[data-show]')) node.hidden = !node.dataset.show.split(' ').includes(next);
  hideTooltip();
  if (scene && next !== 'plan') scene.rig.setInset(inset());
}

const tooltip = $('#tooltip');
function hideTooltip() {
  tooltip.hidden = true;
}
function onHover(id, x, y) {
  if (!id || x === undefined) return hideTooltip();
  const status = store.status(id);
  tooltip.dataset.status = status;
  const seat = hall.byId.get(id);
  tooltip.textContent = `${seatName(seat)}${seat.wheelchair ? ', Rollstuhlplatz' : ''}${{ free: '', booked: ', vergeben', blocked: ', gesperrt', selected: ', ausgewählt' }[status]}`;
  tooltip.hidden = false;
  const w = tooltip.offsetWidth;
  tooltip.style.transform = `translate(${Math.round(Math.min(Math.max(8, x - w / 2), innerWidth - w - 8))}px, ${Math.round(Math.max(8, y - 52))}px)`;
}

const toast = $('#toast');
let toastTimer;
function say(message) {
  toast.textContent = message;
  toast.hidden = false;
  $('#live').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3800);
}

function pick(id) {
  const seat = hall.byId.get(id);
  const result = store.toggle(id);
  if (result.ok) {
    // Erst jetzt umschalten: ein Tipp auf einen vergebenen Platz soll weder Ticket noch Formular schließen
    if (panel.step === 'ticket') panel.reset();
    else if (panel.step === 'details') panel.go('seats', false);
    $('#live').textContent = `${seatName(seat)} ${result.selected ? 'ausgewählt' : 'entfernt'}`;
  } else if (result.reason === 'booked') say(`${seatName(seat)} ist schon vergeben.`);
  else if (result.reason === 'blocked') say(`${seatName(seat)} ist gesperrt und nicht buchbar.`);
  else if (result.reason === 'limit') say(`Mehr als ${hall.maxSeats} Plätze pro Reservierung gehen nicht.`);
}

const panel = createPanel(panelEl, store, {
  onHighlight: (id) => scene?.seats.hover(id),
  onLookFrom(seat) {
    if (!scene) return;
    seatOrigin = view;
    returnTo = document.activeElement;
    $('#seat-caption').textContent = `Dein Blick von ${seatName(seat)}`;
    show('seat');
    scene.rig.toSeat(seat);
    $('.seatbar button').focus({ preventScroll: true });
  },
});
const plan = createPlan($('#plan'), store, { onPick: pick, onClose: () => enterSelect(true) });
// Auf schmalen Geräten ändert das Bedienfeld seine Höhe mit dem Inhalt
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--sheet', `${panelEl.offsetHeight}px`);
  if (scene && view === 'select') scene.rig.setInset(inset());
}).observe(panelEl);

window.addEventListener('storage', () => {
  const lost = store.sync();
  if (lost.length) say(`Inzwischen vergeben: ${lost.map((id) => seatName(hall.byId.get(id))).join('; ')}.`);
});

function enterSelect(keep = false) {
  if (!scene) return show('plan');
  const from = view;
  show('select');
  if (from === 'plan') return $('[data-action=plan]').focus();
  panel.focus();
  return scene.rig.toSelect({ keep });
}

const actions = {
  select: () => enterSelect(),
  plan() {
    show('plan');
    plan.focus();
  },
  tour() {
    show('tour');
    scene.rig.toTour();
    $('[data-action=select]').focus();
  },
  back() {
    show(seatOrigin === 'plan' ? 'plan' : 'select');
    scene.rig.toSelect({ keep: true });
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    else panel.focus();
  },
  'zoom-in': () => scene.rig.zoomBy(0.72),
  'zoom-out': () => scene.rig.zoomBy(1.4),
  'reset-view': () => scene.rig.toSelect(),
  'reset-demo'() {
    store.resetReservations();
    panel.reset();
    say('Testreservierungen gelöscht.');
  },
};
document.addEventListener('click', (e) => {
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action) actions[action]?.();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (view === 'seat') actions.back();
  else if (view === 'plan' && scene) enterSelect(true);
});

async function start() {
  try {
    // Nummern werden als Bild gezeichnet und brauchen die Schrift vorher
    await Promise.race([
      Promise.all(['600 90px "Fira Sans"', '700 90px "Fira Sans"'].map((f) => document.fonts.load(f, '0123456789'))),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
    const { createScene } = await import('./scene/index.js');
    scene = createScene($('#stage'), store, {
      onHover,
      onPick: pick,
      onReady: () => show('tour'),
      lockQuality: params.has('fix'),
    });
    if (import.meta.env.DEV) window.bev = { scene, store, hall, actions };
  } catch (error) {
    console.error(error);
    app.classList.add('no-3d');
    show('plan');
    say('Die 3D-Ansicht läuft auf diesem Gerät nicht. Wähle deine Plätze im Saalplan.');
  }
}
start();
