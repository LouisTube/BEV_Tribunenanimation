/** Kleiner Helfer zum Bauen von Elementen. Text wird immer als Text eingesetzt, nie als HTML. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export const seatName = (s) => `Reihe ${s.row}, Platz ${s.number}`;
export const seatCount = (n) => (n === 1 ? '1 Platz' : `${n} Plätze`);
