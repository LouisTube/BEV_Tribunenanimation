import { STATUS_NAME } from '../../shared/order.js';
import { el } from '../ui/dom.js';

export const head = (title, ...side) => el('div', { class: 'page-head' }, el('h1', {}, title), side);
export const stamp = (ms) => new Date(ms).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' });
export const badge = (status) => el('span', { class: `badge s${status}` }, STATUS_NAME[status]);

/** Tabelle; `cells` liefert je Zeile die Inhalte, `href` macht die erste Zelle zum Link. */
export function table(columns, rows, cells, { empty = 'Noch nichts vorhanden.', href } = {}) {
  if (!rows.length) return el('p', { class: 'empty' }, empty);
  return el('div', { class: 'table' }, el('table', {},
    el('thead', {}, el('tr', {}, columns.map((c) => el('th', { scope: 'col' }, c)))),
    el('tbody', {}, rows.map((row) => el('tr', {}, cells(row).map((c, i) => el('td', {}, i === 0 && href ? el('a', { href: href(row) }, c) : c)))))));
}
export const select = (id, label, options, value, onchange) => el('div', { class: 'field' }, el('label', { for: id }, label),
  el('select', { id, onchange: (e) => onchange?.(e.target.value) }, options.map(([v, text]) => el('option', { value: v, selected: String(v) === String(value) }, text))));

/** "12,50" → 1250, sonst null */
export function cents(text) {
  const m = text.trim().match(/^(\d{1,4})(?:[.,](\d{1,2}))?\s*€?$/);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
export const euros = (value) => (value / 100).toFixed(2).replace('.', ',');
