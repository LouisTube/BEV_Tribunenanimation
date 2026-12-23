import * as THREE from 'three';
import { seeded } from '../random.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

function speckle(g, w, h, random, count, alpha, light = 255) {
  for (let i = 0; i < count; i += 1) {
    const v = random() > 0.5 ? light : 0;
    g.fillStyle = `rgba(${v},${v},${v},${alpha * random()})`;
    g.fillRect(random() * w, random() * h, 1 + random() * 2, 1 + random() * 2);
  }
}

/** Bühnenboden: Dielen quer versetzt, Laufrichtung zum Publikum. */
export function woodTexture(repeat, tone = [92, 68, 56]) {
  const [c, g] = canvas(1024, 1024);
  const random = seeded(7);
  const planks = 14;
  const w = c.width / planks;
  for (let i = 0; i < planks; i += 1) {
    let y = -random() * 500;
    while (y < c.height) {
      const len = 380 + random() * 420;
      const k = 0.72 + random() * 0.5;
      g.fillStyle = `rgb(${tone.map((v) => Math.round(v * k)).join(',')})`;
      g.fillRect(i * w, y, w, len);
      for (let s = 0; s < 26; s += 1) {
        g.strokeStyle = `rgba(${random() > 0.4 ? '20,10,6' : '190,140,105'},${0.05 + random() * 0.12})`;
        g.lineWidth = 0.6 + random() * 1.4;
        const x = i * w + random() * w;
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + random() * 6 - 3, y + len / 3, x + random() * 6 - 3, y + (2 * len) / 3, x, y + len);
        g.stroke();
      }
      g.fillStyle = 'rgba(8,4,3,.85)';
      g.fillRect(i * w, y, w, 2.5);
      y += len;
    }
    g.fillStyle = 'rgba(8,4,3,.9)';
    g.fillRect(i * w - 1.2, 0, 2.4, c.height);
  }
  return toTexture(c, { repeat });
}

export function concreteTexture(repeat, base = 120, seed = 3, mottle = 0.06) {
  const [c, g] = canvas(512, 512);
  const random = seeded(seed);
  g.fillStyle = `rgb(${base},${base},${base + 2})`;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 130; i += 1) {
    const x = random() * 512;
    const y = random() * 512;
    const r = 30 + random() * 110;
    const v = random() > 0.5 ? 255 : 0;
    // An den Rändern wiederholen, damit die Kachelung nicht auffällt
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
      const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      grad.addColorStop(0, `rgba(${v},${v},${v},${mottle})`);
      grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = grad;
      g.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
    }
  }
  speckle(g, 512, 512, random, 6000, 0.12);
  return toTexture(c, { repeat });
}

/** Rückwand: heller Putz, darunter kommt Ziegel hervor. */
export function plasterTexture() {
  const [c, g] = canvas(1024, 512);
  const random = seeded(21);
  for (let y = 0; y < 512; y += 12) {
    for (let x = (y / 12) % 2 ? -14 : 0; x < 1024; x += 28) {
      const k = 0.7 + random() * 0.45;
      g.fillStyle = `rgb(${[142, 88, 62].map((v) => Math.round(v * k)).join(',')})`;
      g.fillRect(x + 1, y + 1, 26, 10);
    }
  }
  const [p, pg] = canvas(1024, 512);
  pg.fillStyle = '#cdbf9c';
  pg.fillRect(0, 0, 1024, 512);
  speckle(pg, 1024, 512, random, 9000, 0.1);
  pg.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i += 1) {
    let x = random() * 1024;
    let y = random() * random() * 430;
    for (let k = 0; k < 14; k += 1) {
      pg.beginPath();
      pg.ellipse(x, y, 10 + random() * 40, 6 + random() * 22, random() * 3, 0, 7);
      pg.fill();
      x += random() * 60 - 30;
      y += random() * 34 - 17;
    }
  }
  g.drawImage(p, 0, 0);
  return toTexture(c);
}

/** Vorhang: senkrechte Falten als Helligkeit. */
export function curtainTexture(repeat, base = [150, 150, 158]) {
  const [c, g] = canvas(512, 8);
  const random = seeded(5);
  let phase = 0;
  for (let x = 0; x < 512; x += 1) {
    phase += 0.13 + 0.02 * Math.sin(x * 0.03) + (random() - 0.5) * 0.01;
    const k = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(phase)) ** 1.4;
    g.fillStyle = `rgb(${base.map((v) => Math.round(v * k)).join(',')})`;
    g.fillRect(x, 0, 1, 8);
  }
  return toTexture(c, { repeat });
}

/** Rückenlehne: Mittelbahn, Seitenwangen und zwei Quernähte wie bei den blauen Kinosesseln. */
export function seatBackTexture() {
  const [c, g] = canvas(512, 768);
  const random = seeded(11);
  g.fillStyle = '#e4e4e4';
  g.fillRect(0, 0, 512, 768);
  g.fillStyle = 'rgba(0,0,0,.07)';
  g.fillRect(0, 0, 112, 768);
  g.fillRect(400, 0, 112, 768);
  speckle(g, 512, 768, random, 15000, 0.1);
  const seam = (x1, y1, x2, y2, w = 5) => {
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,255,255,.35)';
    g.lineWidth = w + 5;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.62)';
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  };
  seam(112, 0, 112, 768, 4);
  seam(400, 0, 400, 768, 4);
  seam(150, 330, 362, 330);
  seam(150, 470, 362, 470);
  return toTexture(c);
}

/** Alle benötigten Beschriftungen in einem Bild; liefert dazu die Position jeder Beschriftung. */
export function labelAtlas(labels, { cols = 8, cell = 128, weight = 600 } = {}) {
  const rows = Math.ceil(labels.length / cols);
  const [c, g] = canvas(cols * cell, rows * cell);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const index = new Map();
  labels.forEach((label, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    g.font = `${weight} ${label.length > 2 ? cell * 0.5 : cell * 0.74}px "Fira Sans", sans-serif`;
    g.fillText(label, (col + 0.5) * cell, (row + 0.54) * cell);
    index.set(label, [col / cols, 1 - (row + 1) / rows]);
  });
  const texture = toTexture(c, { srgb: false, aniso: 16 });
  return { texture, index, scale: [1 / cols, 1 / rows] };
}

/** Weißes Zeichen aus einem SVG-Pfad mit 24er-Raster. */
export function iconTexture(path) {
  const [c, g] = canvas(128, 128);
  g.scale(128 / 24, 128 / 24);
  g.fillStyle = '#fff';
  g.fill(new Path2D(path));
  return toTexture(c);
}

export function glowTexture() {
  const [c, g] = canvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 16; i += 1) {
    const t = i / 16;
    grad.addColorStop(t, `rgba(255,255,255,${((1 - t) ** 3.2).toFixed(4)})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c);
}
