import { describe, expect, it } from 'vitest';
import hallData from '../src/data/hall.json';
import { CameraRig } from '../src/scene/camera.js';
import { createHall } from '../src/seating.js';

const hall = createHall(hallData);
const corners = hall.rows.flatMap((r) => [
  [r.seats[0].x - 0.8, r.y, r.z - 0.4],
  [r.seats.at(-1).x + 0.8, r.y + 1.25, r.z],
]);
const rigFor = (clientWidth, clientHeight, options) =>
  new CameraRig({ clientWidth, clientHeight, addEventListener() {} }, { left: -6, right: 6, corners }, options);

const DT = 1 / 60;
/** Fährt `seconds` lang und liefert die größte Änderung je Bild: Tempo (m/s), Tempowechsel (m/s), Blickwinkel (Grad). */
function drive(rig, seconds) {
  const top = { speed: 0, jolt: 0, fov: 0 };
  let v = null;
  for (let t = 0; t < seconds; t += DT) {
    const p = rig.camera.position.clone();
    const { fov } = rig.camera;
    rig.update(DT);
    const now = rig.camera.position.clone().sub(p).divideScalar(DT);
    top.speed = Math.max(top.speed, now.length());
    top.fov = Math.max(top.fov, Math.abs(rig.camera.fov - fov));
    if (v) top.jolt = Math.max(top.jolt, now.distanceTo(v));
    v = now;
  }
  return top;
}

describe('Kamera', () => {
  it('fliegt den Rundflug samt Schleifenende ohne Ruck', () => {
    const rig = rigFor(1440, 900);
    rig.update(DT);
    const top = drive(rig, rig.tour.total + 2);
    expect(top.speed).toBeLessThan(1);
    expect(top.jolt).toBeLessThan(0.02);
  });
  it.each([[1440, 900], [390, 844]])('wechselt bei %i x %i ohne Sprung zwischen allen Ansichten', (w, h) => {
    const rig = rigFor(w, h);
    rig.update(DT);
    const steps = [() => rig.toSelect(), () => rig.toSeat(hall.rows.at(-1).seats[8]), () => rig.toSelect({ keep: true }), () => rig.toTour()];
    for (const step of steps) {
      step();
      const top = drive(rig, 6);
      expect(top.fov).toBeLessThan(1);
      expect(top.jolt).toBeLessThan(0.8);
    }
  });
  it('bremst nicht schlagartig, wenn eine Fahrt unterbrochen wird', () => {
    const rig = rigFor(1440, 900);
    rig.update(DT);
    rig.toSelect();
    drive(rig, 1.8);
    const p = rig.camera.position.clone();
    rig.update(DT);
    const before = rig.camera.position.clone().sub(p).divideScalar(DT);
    p.copy(rig.camera.position);
    rig.toTour();
    rig.update(DT);
    const after = rig.camera.position.clone().sub(p).divideScalar(DT);
    expect(after.distanceTo(before)).toBeLessThan(1.5);
  });
  it('meldet bei reduzierter Bewegung nur dann ein neues Bild, wenn sich die Ansicht ändert', () => {
    const rig = rigFor(1440, 900, { reducedMotion: true });
    expect(rig.update(DT)).toBe(true);
    expect(rig.update(DT)).toBe(false);
    rig.resize(1200, 800);
    expect(rig.update(DT)).toBe(true);
    rig.toSelect();
    expect(rig.update(DT)).toBe(true);
    expect(rig.update(DT)).toBe(false);
    rig.toTour();
    expect(rig.update(DT)).toBe(true);
    expect(rig.update(DT)).toBe(false);
  });
});
