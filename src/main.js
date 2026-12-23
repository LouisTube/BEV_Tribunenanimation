import './fonts.css';
import './base.css';
import './style.css';
import defaultPlan from './data/hall.json';
import { MAX_SEATS } from '../shared/order.js';
import { api, watchShow } from './api.js';
import { createHall } from './seating.js';
import { createStore } from './store.js';
import { el, richText, seatName } from './ui/dom.js';
import { createPanel } from './ui/panel.js';
import { createPlan } from './ui/plan.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const params = new URLSearchParams(location.search);

// Pläne sind oft für mehrere Termine gleich: dann bleibt auch der 3D-Saal stehen
const halls = new Map();
const hallFor = (plan) => {
  const key = JSON.stringify(plan.rows);
  if (!halls.has(key)) halls.set(key, createHall(plan));
  return halls.get(key);
};
const store = createStore(hallFor(defaultPlan));

let program = null;
let scene = null;
let panel = null;
let plan = null;
let view = 'loading';
let seatOrigin = null;
let returnTo = null;

// Gleiche Bedingung wie in style.css: Bedienfeld unten statt rechts
const sheet = matchMedia('(max-width: 599px), (max-width: 899px) and (orientation: portrait)');
const panelEl = $('#panel');

function inset() {
  if (view !== 'select' && view !== 'plan') return { top: 0, right: 0, bottom: 0 };
  const box = app.getBoundingClientRect();
  const r = panelEl.getBoundingClientRect();
  return sheet.matches ? { top: Math.max(0, $('.legend').getBoundingClientRect().bottom - box.top), right: 0, bottom: r.height } : { top: 0, right: r.width, bottom: 0 };
}

function show(next) {
  view = next;
  app.dataset.view = next;
  for (const node of document.querySelectorAll('[data-show]')) node.hidden = !node.dataset.show.split(' ').includes(next);
  hideTooltip();
  scene?.setCovered(next === 'plan');
  if (scene && next !== 'plan') scene.rig.setInset(inset());
}

const tooltip = $('#tooltip');
function hideTooltip() {
  tooltip.hidden = true;
}
function onHover(id, x, y) {
  if (!id || x === undefined) return hideTooltip();
  const status = store.status(id);
  const seat = store.hall.byId.get(id);
  tooltip.dataset.status = status;
  const kind = seat.wheelchair ? ', Rollstuhlplatz' : seat.hearing ? ', Hörplatz' : '';
  tooltip.textContent = `${seatName(id)}${kind}${status === 'free' && seat.blocked ? ', sonst gesperrt' : ''}${{ free: '', booked: ', vergeben', blocked: ', gesperrt', selected: ', ausgewählt' }[status]}`;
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
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function pick(id) {
  if (!panel.show) return say('Wähle zuerst einen Termin.');
  if (['order', 'find'].includes(panel.step)) return undefined;
  const result = store.toggle(id);
  const name = seatName(id);
  if (result.ok) {
    if (panel.step === 'ticket') panel.restart();
    else if (panel.step !== 'seats') panel.go('seats', { quiet: true });
    $('#live').textContent = `${name} ${result.selected ? 'ausgewählt' : 'entfernt'}`;
    return undefined;
  }
  if (result.reason === 'request') return panel.request(store.hall.byId.get(id));
  return say({
    booked: `${name} ist schon vergeben.`,
    own: `${name} gehört zu deiner Bestellung.`,
    blocked: `${name} ist gesperrt und nicht buchbar.`,
    price: `Für ${name} ist noch kein Preis hinterlegt.`,
    limit: `Mehr als ${MAX_SEATS} Plätze pro Bestellung gehen nicht.`,
  }[result.reason]);
}

let unwatch = () => {};
let loads = 0;
/** Termin laden und seine Belegung mitlesen. @returns false, wenn inzwischen etwas anderes gewählt wurde */
async function loadShow({ id }) {
  const mine = (loads += 1);
  const data = await api('GET', `/shows/${id}`);
  if (mine !== loads) return false;
  unwatch();
  store.setShow({ hall: hallFor(data.plan), taken: data.taken, types: data.types });
  unwatch = watchShow(id, (taken) => {
    const lost = store.setTaken(taken);
    // Während des Absendens sind das die eigenen Plätze; ob es geklappt hat, sagt gleich die Antwort
    if (lost.length && !panel.sending) say(`Gerade vergeben: ${lost.map(seatName).join('; ')}. Such dir dafür einen anderen Platz aus.`);
  });
  return true;
}

/** Die Adresse zeigt auf die offene Bestellung, damit Neuladen und Lesezeichen funktionieren. */
function onOrder(order, { isNew = false } = {}) {
  history.replaceState(null, '', order ? `/bestellung#${order.id}` : `/${location.search}`);
  if (!order) loads += 1; // ein noch ladender Termin einer verlassenen Bestellung zählt nicht mehr
  else if (!isNew && panel?.show?.id !== order.show.id) loadShow(order.show).then((ok) => ok && store.setOwn(order.status ? order.tickets.map((t) => t.seat) : []), () => {});
}

async function openLinkedOrder() {
  const [, id, code = ''] = location.hash.match(/^#([\w-]{32})(?:\.([A-Z0-9]{4,20}))?$/) ?? [];
  if (!location.pathname.startsWith('/bestellung') || !id) return false;
  enterSelect();
  try {
    const order = await api('GET', '/order', undefined, { order: id });
    onOrder(order);
    panel.showOrder(order, code);
  } catch (error) {
    history.replaceState(null, '', '/');
    panel.find();
    say(error.message);
  }
  return true;
}

function enterSelect(keep = false) {
  if (!scene) return show('plan');
  const from = view;
  show('select');
  if (from === 'plan') return $('[data-action=plan]').focus();
  panel.focus();
  return scene.rig.toSelect({ keep });
}

const actions = {
  select() {
    panel.go(panel.show ? 'seats' : 'show', { quiet: true });
    enterSelect();
  },
  manage() {
    enterSelect();
    panel.find();
  },
  plan() {
    show('plan');
    plan.focus();
  },
  tour() {
    if (!scene) return;
    show('tour');
    scene.rig.toTour();
    $('.welcome button').focus();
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
  async logout() {
    await api('DELETE', '/session');
    location.reload();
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

/** Leisten ganz oben: Test, Wartung, Hinweis und wer angemeldet ist */
function renderNotices({ settings, user }) {
  const role = user && { admin: 'Verwaltung: alle Plätze buchbar, sofort bestätigt', presale: 'Vorverkauf: Buchungen sind sofort bestätigt', pos: 'Abendkasse: Buchungen gelten als verkauft' }[user.role];
  $('#notices').replaceChildren(...[
    settings.maintenance === '1' && el('p', { class: 'notice alert' }, 'Der Ticketshop wird gerade gewartet. Bestellungen sind im Moment nicht möglich.'),
    settings.testmode === '1' && el('p', { class: 'notice test' }, 'Testbetrieb: Bestellungen sind nicht gültig.'),
    settings.info_text && el('p', { class: 'notice' }, settings.info_text),
    user && el('p', { class: 'notice staff' }, role, user.role !== 'presale' && el('a', { href: '/intern' }, 'Interner Bereich'), el('button', { class: 'link', 'data-action': 'logout' }, 'Abmelden')),
  ].filter(Boolean));
}

function renderHome({ settings, events }) {
  const only = events.length === 1 ? events[0] : null;
  $('#welcome-title').textContent = settings.home_header;
  $('#welcome-text').replaceChildren(...(only ? [el('p', {}, [only.name, only.dateText].filter(Boolean).join('. '))] : []), ...richText(settings.home_text));
  const start = only
    ? [el('button', { class: 'btn primary large', 'data-action': 'select' }, 'Karten reservieren')]
    : events.map((e) => el('button', { class: 'btn primary large event', onclick: () => { panel.chooseEvent(e); enterSelect(); } }, el('b', {}, e.name), e.dateText && el('span', {}, e.dateText)));
  if (!events.length) $('#welcome-text').append(el('p', {}, 'Gerade sind keine Karten im Verkauf.'));
  $('#welcome-actions').replaceChildren(...start, el('button', { class: 'btn dark large', 'data-action': 'manage' }, 'Bestellung verwalten'));
  const links = [['Impressum', settings.imprint_url], ['Datenschutz', settings.privacy_url], ['AGB', settings.terms_url], ['Homepage', settings.website_url], ['Kontakt', settings.contact_email && `mailto:${settings.contact_email}`]];
  $('#links').replaceChildren(...links.filter(([, href]) => href).map(([label, href]) => el('a', { href, rel: 'noopener noreferrer' }, label)));
}

async function start() {
  const loading = api('GET', '/program');
  const sceneCode = import('./scene/index.js');
  sceneCode.catch(() => {});
  // Nummern werden als Bild gezeichnet und brauchen die Schrift vorher. Alles lädt gleichzeitig.
  const fonts = Promise.race([
    Promise.all(['600 90px "Fira Sans"', '700 90px "Fira Sans"'].map((f) => document.fonts.load(f, '0123456789'))),
    new Promise((r) => { setTimeout(r, 2500); }),
  ]);
  try {
    program = await loading;
  } catch (error) {
    $('#welcome-title').textContent = 'Der Ticketshop ist nicht erreichbar';
    $('#welcome-text').replaceChildren(el('p', {}, error.message));
    $('#welcome-actions').replaceChildren(el('button', { class: 'btn primary large', onclick: () => location.reload() }, 'Neu laden'));
    show('tour');
    return;
  }
  const { events, settings, user } = program;
  store.setRole(user?.role ?? null);
  renderNotices(program);
  renderHome(program);
  panel = createPanel(panelEl, store, {
    settings, events, user,
    onShow: loadShow,
    onEvent: (e) => scene?.setImage(e.image),
    onOrder,
    onHome: () => {
      history.replaceState(null, '', '/');
      if (scene) actions.tour();
      else panel.go('show');
    },
    onSay: say,
    onHighlight: (id) => scene?.seats.hover(id),
    onLookFrom(seat) {
      if (!scene) return;
      seatOrigin = view;
      returnTo = document.activeElement;
      $('#seat-caption').textContent = `Dein Blick von ${seatName(seat.id)}`;
      show('seat');
      scene.rig.toSeat(seat);
      $('.seatbar button').focus({ preventScroll: true });
    },
  });
  plan = createPlan($('#plan'), store, { onPick: pick, onClose: () => enterSelect(true) });
  // Auf schmalen Geräten ändert das Bedienfeld seine Höhe mit dem Inhalt
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--sheet', `${panelEl.offsetHeight}px`);
    if (scene && view === 'select') scene.rig.setInset(inset());
  }).observe(panelEl);

  const wanted = events.find((e) => e.slug === params.get('event'));
  try {
    const [{ createScene }] = await Promise.all([sceneCode, fonts]);
    scene = createScene($('#stage'), store, {
      image: (wanted ?? events[0])?.image,
      onHover,
      onPick: pick,
      async onReady() {
        show('tour');
        if (await openLinkedOrder()) return;
        if (wanted && events.length > 1) panel.chooseEvent(wanted);
      },
      lockQuality: params.has('fix'),
    });
    if (import.meta.env.DEV) window.bev = { get scene() { return scene; }, store, actions, get panel() { return panel; } };
  } catch (error) {
    console.error(error);
    app.classList.add('no-3d');
    show('plan');
    if (!(await openLinkedOrder())) say('Die 3D-Ansicht läuft auf diesem Gerät nicht. Wähle deine Plätze im Saalplan.');
  }
}
start();
