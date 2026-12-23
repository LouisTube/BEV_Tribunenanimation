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

/** Rollstuhl-Zeichen (Material Symbols, Apache 2.0), 24 x 24. */
export const WHEELCHAIR =
  'M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM19 13v-2c-1.54.02-3.09-.75-4.07-1.83l-1.29-1.43c-.17-.19-.38-.34-.61-.45-.01 0-.01-.01-.02-.01H13c-.35-.2-.75-.3-1.19-.26C10.76 7.11 10 8.04 10 9.09V15c0 1.1.9 2 2 2h5v5h2v-5.5c0-1.1-.9-2-2-2h-3v-3.45c1.29 1.07 3.25 1.94 5 1.95zm-6.17 5c-.41 1.16-1.52 2-2.83 2-1.66 0-3-1.34-3-3 0-1.31.84-2.41 2-2.83V12.1c-2.28.46-4 2.48-4 4.9 0 2.76 2.24 5 5 5 2.42 0 4.44-1.72 4.9-4h-2.07z';

export function wheelchairIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('wheelchair');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', WHEELCHAIR);
  svg.append(path);
  return svg;
}

export const seatName = (s) => `Reihe ${s.row}, Platz ${s.number}`;
export const seatCount = (n) => (n === 1 ? '1 Platz' : `${n} Plätze`);
