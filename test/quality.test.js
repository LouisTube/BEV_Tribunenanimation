import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/scene/camera.js';
import { Quality } from '../src/scene/quality.js';

/** Gerät, das ein Bild in `base + full * Auflösung²` ms zeichnet, bei einfacher Beleuchtung in knapp der halben Zeit. */
const device = (full, base = 3) => {
  const d = { load: 1 };
  d.time = (tier, ratio) => (base + full * ratio ** 2 * (tier === 'full' ? 1 : 0.45)) * d.load;
  return d;
};
/** Fahrt an einem Bildschirm mit 60 Hz: Bilder erscheinen nur im Takt. @returns {number[]} Abstände in ms */
const fly = (q, d, frames, options) => {
  const gaps = [];
  q.restart();
  for (let i = 0; i < frames && !q.cuts; i += 1) {
    const ms = Math.ceil(d.time(q.tier, q.moving) / 16.7) * 16.7;
    gaps.push(ms);
    q.frame(ms, options);
  }
  return gaps;
};
const fps = (gaps) => (1000 * gaps.length) / gaps.reduce((s, v) => s + v, 0);

describe('Tempo der Kamerafahrten', () => {
  it.each([[2, 5], [2, 25], [2, 60], [1, 12], [1, 40], [1, 100], [1, 180]])('hält auf Auflösung %f mit %i ms je Bild von Anfang an 25 Bilder je Sekunde', (max, full) => {
    const q = new Quality(max);
    const d = device(full);
    q.calibrate(d.time);
    expect(q.cuts).toBe(false);
    expect(Math.max(...fly(q, d, 1200, { steady: true }))).toBeLessThan(40);
    expect(q.resting).toBeGreaterThanOrEqual(q.moving);
  });
  it('lässt schnellen Geräten die volle Qualität', () => {
    const q = new Quality(2);
    q.calibrate(device(2).time);
    expect(q).toMatchObject({ tier: 'full', moving: 2, resting: 2, cuts: false });
  });
  it('blendet um, wenn auch die einfachste Darstellung zu langsam ist', () => {
    const q = new Quality(1);
    q.calibrate(device(800, 60).time);
    expect(q).toMatchObject({ tier: 'simple', cuts: true });
  });
  it.each([2, 4, 8])('fängt sich nach wenigen Bildern, wenn das Gerät mitten in der Fahrt auf ein %i-tel abbremst', (load) => {
    const q = new Quality(1);
    const d = device(15, 1);
    q.calibrate(d.time);
    fly(q, d, 60);
    d.load = load;
    const gaps = fly(q, d, 240);
    expect(gaps.filter((ms) => ms > 40).length).toBeLessThanOrEqual(12);
    expect(gaps.slice(20).every((ms) => ms < 40)).toBe(true);
  });
  it('bricht die Fahrt ab, wenn gar nichts mehr hilft', () => {
    const q = new Quality(1);
    const d = device(15);
    q.calibrate(d.time);
    d.load = 30;
    expect(fly(q, d, 240).length).toBeLessThan(25);
    expect(q.cuts).toBe(true);
  });
  it('schont die Schärfe bei einzelnen Aussetzern und im Stromsparmodus mit 30 Bildern', () => {
    const q = new Quality(2);
    q.restart();
    for (let i = 0; i < 300; i += 1) q.frame(i % 60 < 2 ? 300 : 16.7);
    for (let i = 0; i < 300; i += 1) q.frame(33.4);
    expect(q.moving).toBe(2);
  });
  it('tastet sich nur im Rundflug wieder nach oben', () => {
    const q = new Quality(2);
    q.calibrate(device(60).time);
    const start = q.moving;
    const fast = device(4);
    fly(q, fast, 300);
    expect(q.moving).toBe(start);
    expect(fps(fly(q, fast, 900, { steady: true }))).toBeGreaterThan(55);
    expect(q.moving).toBe(2);
  });
});

describe('Umblenden statt fahren', () => {
  it('beendet eine laufende Fahrt am Ziel und springt danach ohne Zwischenbilder', async () => {
    const rig = new CameraRig({ clientWidth: 1200, clientHeight: 800, addEventListener() {} }, { left: -6, right: 6, corners: [[-6, 0, 0], [6, 4, 8]] });
    const arrived = rig.toSelect();
    rig.update(0.05);
    expect(rig.busy).toBe(true);
    rig.cutFromNowOn();
    await arrived;
    rig.update(0.05);
    const at = rig.camera.position.clone();
    rig.update(0.05);
    expect(rig.busy).toBe(false);
    expect(rig.camera.position.distanceTo(at)).toBe(0);
    rig.toSeat({ x: 1, y: 1, z: 4 });
    rig.update(0.05);
    expect(rig.camera.position.toArray()).toEqual([1, 2.2, 3.88]);
  });
});
