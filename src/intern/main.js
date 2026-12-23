import '../fonts.css';
import '../base.css';
import './intern.css';
import { api } from '../api.js';
import { el } from '../ui/dom.js';
import { field, form } from '../ui/forms.js';
import { eventPage, eventsPage, orderPage, ordersPage, overviewPage, planPage, requestsPage, settingsPage } from './admin.js';
import { deskPage, desksPage } from './desk.js';

const root = document.querySelector('#root');
const ROLE = { admin: 'Verwaltung', pos: 'Abendkasse', presale: 'Vorverkauf' };
const ROUTES = [
  [/^$/, overviewPage, ['admin']],
  [/^events$/, eventsPage, ['admin']],
  [/^events\/(\d+)$/, eventPage, ['admin']],
  [/^termin\/(\d+)\/plan$/, planPage, ['admin']],
  [/^bestellungen(?:\/(event|termin)\/(\d+))?$/, ordersPage, ['admin']],
  [/^bestellung\/([\w-]{32})$/, orderPage, ['admin']],
  [/^anfragen$/, requestsPage, ['admin']],
  [/^einstellungen$/, settingsPage, ['admin']],
  [/^kasse$/, desksPage, ['admin', 'pos']],
  [/^kasse\/(\d+)$/, deskPage, ['admin', 'pos']],
];
const NAV = [['', 'Übersicht'], ['events', 'Events'], ['bestellungen', 'Bestellungen'], ['anfragen', 'Anfragen'], ['kasse', 'Abendkasse'], ['einstellungen', 'Einstellungen']];

let user = null;
let leave = null; // räumt die verlassene Seite auf, zum Beispiel die Live-Verbindung der Kasse
let visit = 0;

const live = el('div', { class: 'toast', role: 'status', hidden: true });
let timer;
function say(message) {
  live.textContent = message;
  live.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { live.hidden = true; }, 4500);
}

function login(message) {
  leave?.();
  leave = null;
  user = null;
  const name = field('username', 'Benutzername', { autocomplete: 'username', maxlength: 80, message: 'Gib deinen Benutzernamen ein.' });
  const password = field('password', 'Passwort', { type: 'password', autocomplete: 'current-password', maxlength: 200, message: 'Gib dein Passwort ein.' });
  root.replaceChildren(
    el('main', { class: 'login' },
      el('img', { src: '/bev-logo.webp', width: 800, height: 302, alt: 'BEV, Bühnenersatzverkehr Theaterlinie 49 e.V.' }),
      el('h1', {}, 'Interner Bereich'),
      message && el('p', { class: 'note' }, message),
      form([name, password], 'Anmelden', async () => {
        ({ user } = await api('POST', '/session', { username: name.value, password: password.input.value }));
        enter();
      }).node,
      el('a', { href: '/' }, 'Zur Ticketseite')),
    live,
  );
  name.input.focus();
}

function enter() {
  if (user.role === 'presale') {
    location.href = '/';
    return;
  }
  const items = NAV.filter(([path]) => ROUTES.find(([pattern]) => pattern.test(path))[2].includes(user.role));
  root.replaceChildren(
    el('header', { class: 'bar' },
      el('span', { class: 'line-no' }, '49'),
      el('nav', { 'aria-label': 'Bereiche' }, items.map(([path, label]) => el('a', { href: `#/${path}` }, label))),
      el('span', { class: 'who' }, `${user.username}, ${ROLE[user.role]}`),
      user.role === 'admin' && el('a', { href: '/' }, 'Ticketseite'),
      el('button', { class: 'link', type: 'button', async onclick() { await api('DELETE', '/session').catch(() => {}); login(); } }, 'Abmelden')),
    el('main', { id: 'content', tabindex: '-1' }),
    live,
  );
  if (user.role === 'pos' && !location.hash.startsWith('#/kasse')) history.replaceState(null, '', '#/kasse');
  navigate();
}

async function navigate() {
  if (!user) return;
  const path = location.hash.replace(/^#\/?/, '');
  const content = document.querySelector('#content');
  const mine = (visit += 1);
  leave?.();
  leave = null;
  for (const a of document.querySelectorAll('.bar nav a')) {
    const target = a.getAttribute('href').slice(2);
    const at = target ? path.startsWith(target) || (target === 'events' && path.startsWith('termin')) || (target === 'bestellungen' && path.startsWith('bestellung')) : path === '';
    if (at) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const [pattern, page] = ROUTES.find(([p, , roles]) => p.test(path) && roles.includes(user.role)) ?? [];
  if (!page) {
    content.replaceChildren(el('p', {}, 'Diese Seite gibt es nicht.'));
    return;
  }
  try {
    const result = await page({ user, say, reload: navigate, args: path.match(pattern).slice(1) });
    if (mine !== visit) return result.leave?.(); // inzwischen weitergeklickt
    leave = result.leave ?? null;
    content.replaceChildren(...[result.node ?? result].flat());
    content.classList.toggle('wide', Boolean(result.wide));
    if (!content.contains(document.activeElement)) content.focus({ preventScroll: true });
  } catch (error) {
    if (mine !== visit) return undefined;
    if (error.status === 401) return login('Deine Anmeldung ist abgelaufen. Melde dich bitte neu an.');
    content.replaceChildren(el('p', { class: 'error', role: 'alert' }, error.message));
  }
  return undefined;
}

window.addEventListener('hashchange', navigate);
// Abgelaufene Anmeldung während der Arbeit: Meldung steht schon an der Stelle, Neuladen führt zur Anmeldung
({ user } = await api('GET', '/session').catch(() => ({ user: null })));
if (user) enter();
else login();
