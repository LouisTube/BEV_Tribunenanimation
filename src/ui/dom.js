/** Kleiner Helfer zum Bauen von Elementen. Text wird immer als Text eingesetzt, nie als HTML. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'style') node.style.cssText = value; // als Attribut würde die Inhaltsrichtlinie (CSP) es verwerfen
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export { seatName } from '../../shared/plan.js';

/** Rollstuhl-Zeichen (Material Symbols, Apache 2.0), 24 x 24. */
export const WHEELCHAIR =
  'M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM19 13v-2c-1.54.02-3.09-.75-4.07-1.83l-1.29-1.43c-.17-.19-.38-.34-.61-.45-.01 0-.01-.01-.02-.01H13c-.35-.2-.75-.3-1.19-.26C10.76 7.11 10 8.04 10 9.09V15c0 1.1.9 2 2 2h5v5h2v-5.5c0-1.1-.9-2-2-2h-3v-3.45c1.29 1.07 3.25 1.94 5 1.95zm-6.17 5c-.41 1.16-1.52 2-2.83 2-1.66 0-3-1.34-3-3 0-1.31.84-2.41 2-2.83V12.1c-2.28.46-4 2.48-4 4.9 0 2.76 2.24 5 5 5 2.42 0 4.44-1.72 4.9-4h-2.07z';

/** Ohr-Zeichen (Material Symbols, Apache 2.0), 24 x 24. */
export const HEARING =
  'M17 20c-.29 0-.56-.06-.76-.15-.71-.37-1.21-.88-1.71-2.38-.51-1.56-1.47-2.29-2.39-3-.79-.61-1.61-1.24-2.32-2.53C9.29 10.98 9 9.93 9 9c0-2.8 2.2-5 5-5s5 2.2 5 5h2c0-3.93-3.07-7-7-7S7 5.07 7 9c0 1.26.38 2.65 1.07 3.9.91 1.65 1.98 2.48 2.85 3.15.81.62 1.39 1.07 1.71 2.05.6 1.82 1.37 2.84 2.73 3.55.51.23 1.07.35 1.64.35 2.21 0 4-1.79 4-4h-2c0 1.1-.9 2-2 2zM7.64 2.64L6.22 1.22C4.23 3.21 3 5.96 3 9s1.23 5.79 3.22 7.78l1.41-1.41C6.01 13.74 5 11.49 5 9s1.01-4.74 2.64-6.36zM11.5 9c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5-1.12-2.5-2.5-2.5-2.5 1.12-2.5 2.5z';

const SVG = 'http://www.w3.org/2000/svg';
export function svgPath(d, size, className) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add(className);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
/** Zeichen für Plätze auf Anfrage, sonst nichts */
export const seatIcon = (seat) => (seat.wheelchair ? svgPath(WHEELCHAIR, 24, 'icon') : seat.hearing ? svgPath(HEARING, 24, 'icon') : null);

/** Absätze, Listen mit "- ", **fett** und *kursiv*. Baut Elemente statt HTML, eingegebener Code bleibt sichtbarer Text. */
export function richText(text) {
  const inline = (line) =>
    line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).filter(Boolean).map((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) return el('strong', {}, part.slice(2, -2));
      if (/^\*[^*]+\*$/.test(part)) return el('em', {}, part.slice(1, -1));
      return part;
    });
  return text.trim().split(/\n\s*\n/).filter(Boolean).map((block) => {
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*- /.test(l))) return el('ul', { class: 'bullets' }, lines.map((l) => el('li', {}, inline(l.replace(/^\s*- /, '')))));
    return el('p', {}, lines.flatMap((l, i) => (i ? [el('br'), ...inline(l)] : inline(l))));
  });
}

export const seatCount = (n) => (n === 1 ? '1 Platz' : `${n} Plätze`);
