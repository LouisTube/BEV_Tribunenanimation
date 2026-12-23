import * as THREE from 'three';
import { LAYOUT } from '../seating.js';
import { seeded } from '../random.js';
import { Batch, box, rod, softBox } from './geometry.js';
import { concreteTexture, curtainTexture, glowTexture, labelAtlas, plasterTexture } from './textures.js';

export const ROOM = { halfWidth: 10, front: -14, back: 15, eaves: 7.6, ridge: 10.8, stageFront: -3.6 };

const std = (p) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...p });

/** Saal: Boden, Wände, Dach mit Bindern, Tribünenbau, Technikinsel, Flugzeug und Lampen. */
export function createRoom(hall) {
  const group = new THREE.Group();
  const fine = new Batch();
  const shell = new Batch();
  const { halfWidth: W, back: B, front: F, eaves: E, ridge: R, stageFront: S } = ROOM;

  const mat = {
    floor: std({ map: concreteTexture([1, 1], 92), roughness: 0.5, metalness: 0.05 }),
    wall: std({ map: concreteTexture([1, 1], 205, 9, 0.022), color: '#d9cfae' }),
    stripe: std({ color: '#a0432c' }),
    base: std({ color: '#5d6750' }),
    plaster: std({ map: plasterTexture() }),
    red: std({ map: concreteTexture([1, 1], 235, 4, 0.03), color: '#b8432a', roughness: 0.75 }),
    steel: std({ color: '#26282d', roughness: 0.55, metalness: 0.5 }),
    roof: std({ color: '#b5b2a8', side: THREE.DoubleSide }),
    deck: std({ map: concreteTexture([1, 1], 62, 6), roughness: 0.7 }),
    path: std({ color: '#b9b2c2', roughness: 0.85 }),
    alu: std({ color: '#9b9ea6', metalness: 0.7, roughness: 0.42 }),
    black: std({ color: '#0d0d10' }),
    curtain: std({ map: curtainTexture([1, 1], [92, 92, 100]) }),
    edge: new THREE.MeshBasicMaterial({ color: new THREE.Color('#9b3f9c').multiplyScalar(1.5) }),
  };
  mat.edge.userData.noShadow = true;
  mat.roof.userData.noShadow = true;

  // Hülle
  shell.add(mat.floor, box(2 * W, 0.1, B - F, 0, -0.05, (B + F) / 2, 0.22));
  for (const s of [-1, 1]) {
    const len = B - S;
    const z = (B + S) / 2;
    shell.add(mat.wall, box(0.2, E - 1.5, len, s * (W + 0.1), 1.5 + (E - 1.5) / 2, z, 0.25));
    shell.add(mat.stripe, box(0.24, 0.32, len, s * (W + 0.1), 1.34, z));
    shell.add(mat.base, box(0.22, 1.18, len, s * (W + 0.1), 0.59, z));
    for (let pz = S + 1.2; pz < B; pz += 4.2) {
      shell.add(mat.wall, box(0.5, E, 0.6, s * (W - 0.15), E / 2, pz, 0.25));
      shell.add(mat.stripe, box(0.52, 0.32, 0.62, s * (W - 0.15), 1.34, pz));
    }
  }

  const gable = new THREE.Shape([[-W, 0], [W, 0], [W, E], [0, R], [-W, E]].map((p) => new THREE.Vector2(...p)));
  const gableGeo = new THREE.ShapeGeometry(gable);
  const guv = gableGeo.attributes.uv;
  for (let i = 0; i < guv.count; i += 1) guv.setXY(i, guv.getX(i) / (2 * W) + 0.5, guv.getY(i) / R);
  shell.add(mat.plaster, gableGeo.clone().rotateY(Math.PI).translate(0, 0, B));

  // Dachflächen und Sparren
  const slope = Math.atan2(R - E, W);
  const slopeLen = Math.hypot(W, R - E);
  for (const s of [-1, 1]) {
    // Endet an der Bühne, sonst ragen die Schrägen unter der Decke des Bühnenhauses hervor
    const pane = new THREE.PlaneGeometry(slopeLen, B - S, 1, 1).rotateX(Math.PI / 2);
    pane.rotateZ(-s * slope).translate((s * W) / 2, (E + R) / 2, (B + S) / 2);
    shell.add(mat.roof, pane);
  }

  // Stahlbinder
  for (let z = -1.4; z < B; z += 4.2) {
    const low = E - 0.05;
    fine.add(mat.steel, box(2 * W, 0.16, 0.14, 0, low, z));
    for (const s of [-1, 1]) {
      fine.add(mat.steel, rod([s * W, E + 0.05, z], [0, R - 0.12, z], 0.085, 4));
      const joints = [0.25, 0.5, 0.75].map((t) => [s * W * (1 - t), E + (R - E) * t - 0.1, z]);
      let last = [s * W * 0.875, low, z];
      joints.forEach((j, i) => {
        fine.add(mat.steel, rod(last, j, 0.045, 4));
        const foot = [s * W * (0.625 - i * 0.25), low, z];
        fine.add(mat.steel, rod(j, i === 2 ? [0, low, z] : foot, 0.045, 4));
        last = foot;
      });
    }
    fine.add(mat.steel, rod([0, low, z], [0, R - 0.1, z], 0.045, 4));
  }
  for (const x of [-W * 0.5, 0, W * 0.5]) {
    const y = R - (Math.abs(x) / W) * (R - E) - 0.16;
    fine.add(mat.steel, box(0.12, 0.2, B - S, x, y, (B + S) / 2));
  }

  // Tribünenbau
  const cinemaRows = hall.rows.filter((r) => r.type !== 'chair');
  if (!cinemaRows.length) cinemaRows.push({ y: LAYOUT.firstRowY, z: LAYOUT.firstRowZ, seats: hall.rows[0].seats }); // leere Tribüne
  const xs = cinemaRows.flatMap((r) => r.seats.map((s) => s.x));
  const left = Math.min(...xs) - 0.95;
  const right = Math.max(...xs) + 0.95;
  const stairs = right + 1.15;
  const last = cinemaRows.at(-1);
  const standBack = Math.max(last.z + 0.75, 12.3);
  cinemaRows.forEach((r, i) => {
    const z0 = r.z - 0.52;
    const depth = standBack - z0;
    const rise = i === 0 ? r.y : r.y - cinemaRows[i - 1].y;
    fine.add(mat.deck, box(right - left, rise, depth, (left + right) / 2, r.y - rise / 2, z0 + depth / 2, 0.5));
    fine.add(mat.alu, box(right - left, 0.035, 0.03, (left + right) / 2, r.y - 0.012, z0 - 0.012));
    // Seitentreppe mit Stufenlicht in der Hausfarbe
    for (const [k, h] of [[0, 0.5], [1, 1]]) {
      const sz = z0 - LAYOUT.rowPitch / 2 + k * (LAYOUT.rowPitch / 2) - 0.02;
      const sy = r.y - LAYOUT.rowRise * (1 - h);
      fine.add(mat.alu, box(stairs - right - 0.08, 0.05, LAYOUT.rowPitch / 2 + 0.03, (right + stairs) / 2, sy - 0.025, sz + 0.24));
      if (k === 1) shell.add(mat.edge, box(stairs - right - 0.14, 0.018, 0.012, (right + stairs) / 2, sy - 0.02, sz));
    }
  });
  // Seitenverkleidung und Geländer
  const first = cinemaRows[0];
  const skirt = new THREE.Shape();
  skirt.moveTo(first.z - 0.5, 0);
  skirt.lineTo(standBack, 0);
  skirt.lineTo(standBack, last.y - 0.02);
  skirt.lineTo(last.z - 0.5, last.y - 0.02);
  skirt.lineTo(first.z - 0.5, first.y - 0.06);
  for (const x of [stairs, left]) {
    const g = new THREE.ExtrudeGeometry(skirt, { depth: 0.05, bevelEnabled: false });
    fine.add(mat.black, g.rotateY(-Math.PI / 2).translate(x + 0.025, 0, 0));
    const a = [x, first.y + 0.95, first.z - 0.4];
    const b = [x, last.y + 0.95, last.z];
    fine.add(mat.alu, rod(a, b, 0.022, 8), rod([x, a[1] - 0.45, a[2]], [x, b[1] - 0.45, b[2]], 0.014));
    for (let t = 0; t <= 1.001; t += 0.2) {
      const y = THREE.MathUtils.lerp(first.y, last.y, t);
      const z = THREE.MathUtils.lerp(a[2], b[2], t);
      fine.add(mat.alu, rod([x, y - 0.1, z], [x, y + 0.95, z], 0.018));
    }
  }
  shell.add(mat.edge, box(right - left, 0.02, 0.012, (left + right) / 2, 0.05, first.z - 0.53));

  // Aufgang zwischen den Blöcken: heller Läufer über alle Stufen, Licht an jeder Kante
  for (const r of cinemaRows) {
    r.seats.slice(1).forEach((seat, i) => {
      const before = r.seats[i];
      if (seat.column - before.column < 1.9) return;
      const from = before.x + LAYOUT.seatPitch / 2 + 0.05;
      const w = seat.x - LAYOUT.seatPitch / 2 - 0.05 - from;
      const z0 = r.z - 0.52;
      const rise = r === cinemaRows[0] ? r.y : LAYOUT.rowRise;
      const cx = from + w / 2;
      const tread = r === last ? standBack - z0 : LAYOUT.rowPitch - 0.36;
      fine.add(mat.path, box(w, rise / 2, 0.36, cx, r.y - rise * 0.75, z0 - 0.18));
      fine.add(mat.path, box(w, 0.02, tread, cx, r.y + 0.011, z0 + tread / 2));
      shell.add(mat.edge, box(w, 0.035, 0.014, cx, r.y - 0.012, z0 - 0.034));
      shell.add(mat.edge, box(w, 0.035, 0.014, cx, r.y - rise / 2 - 0.022, z0 - 0.368));
    });
  }

  // Technikinsel hinter der letzten Reihe, neben der roten Wand
  {
    const from = 2.5;
    const y = last.y;
    const z0 = standBack + 0.15;
    const w = right - from - 1.4;
    const cx = from + w / 2;
    fine.add(mat.black, box(w, 1.18, 0.06, cx, y + 0.59, z0), box(w, 0.06, 0.8, cx, y + 1.15, z0 + 0.4));
    fine.add(mat.black, box(0.06, 1.18, 0.8, from, y + 0.59, z0 + 0.4));
    const screen = new THREE.MeshBasicMaterial({ color: new THREE.Color('#7f9fc4').multiplyScalar(0.55) });
    screen.userData.noShadow = true;
    for (let i = 0; i < 3; i += 1) {
      const x = from + 0.8 + i * ((w - 1.2) / 2.4);
      fine.add(mat.black, box(0.56, 0.36, 0.04, x, y + 1.42, z0 + 0.32), box(0.05, 0.14, 0.05, x, y + 1.24, z0 + 0.34));
      shell.add(screen, box(0.5, 0.3, 0.01, x, y + 1.42, z0 + 0.346));
    }
  }

  // Rote Wand mit Vorhang hinter der letzten Reihe
  const redL = left - 0.1;
  const redR = 2.2;
  const redY = last.y;
  fine.add(mat.red, box(redR - redL, 2.5, 0.9, (redL + redR) / 2, redY + 1.25, standBack + 0.5, 0.25));
  fine.add(mat.curtain, box(2.6, 2.1, 0.08, -0.9, redY + 1.05, standBack + 0.02, 0.38));
  fine.add(mat.alu, rod([-2.35, redY + 2.13, standBack - 0.02], [0.55, redY + 2.13, standBack - 0.02], 0.018));
  fine.add(mat.curtain, box(3.2, 3.4, 0.08, 5.6, redY + 3, B - 0.15, 0.3));
  fine.add(mat.deck, box(2 * W, last.y, B - standBack, 0, last.y / 2, (B + standBack) / 2, 0.4));

  group.add(shell.build({ cast: false }), fine.build());
  group.add(rowSigns(hall));
  group.add(createPlane());

  const lamps = createLamps();
  group.add(lamps.group);
  return { group, lamps, bounds: { left, right, corners: corners(hall) } };
}

/** Äußerste Punkte der Bestuhlung samt Reihenschildern, um die Totale einzupassen. */
function corners(hall) {
  return hall.rows.flatMap((r) => [
    [r.seats[0].x - 0.8, r.y, r.z - 0.4],
    [r.seats.at(-1).x + 0.8, r.y, r.z - 0.4],
    [r.seats[0].x - 0.8, r.y + 1.25, r.z],
    [r.seats.at(-1).x + 0.8, r.y + 1.25, r.z],
  ]);
}

/** Beleuchtete Reihennummern an beiden Enden jeder Reihe. */
function rowSigns(hall) {
  const atlas = labelAtlas(hall.rows.map((r) => r.label), { weight: 700 });
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ map: atlas.texture, transparent: true, depthWrite: false, color: '#efefef' });
  const plateMat = new THREE.MeshBasicMaterial({ color: '#5d3471' });
  const batch = new Batch();
  for (const row of hall.rows) {
    const [u, v] = atlas.index.get(row.label);
    const ends = [row.seats[0].x - 0.58, row.seats.at(-1).x + 0.58];
    for (const x of ends) {
      const g = new THREE.PlaneGeometry(0.27, 0.27);
      const uv = g.attributes.uv;
      for (let i = 0; i < 4; i += 1) uv.setXY(i, u + uv.getX(i) * atlas.scale[0], v + uv.getY(i) * atlas.scale[1]);
      g.rotateY(Math.PI).translate(x, row.y + 1.0, row.z + 0.08);
      batch.add(mat, g);
      batch.add(plateMat, new THREE.CircleGeometry(0.18, 28).rotateY(Math.PI).translate(x, row.y + 1.0, row.z + 0.1));
      batch.add(plateMat, box(0.03, 0.9, 0.02, x, row.y + 0.45, row.z + 0.12));
    }
  }
  const built = batch.build({ cast: false, receive: false });
  built.children.forEach((m) => {
    if (m.material === mat) m.renderOrder = 3;
  });
  group.add(built);
  return group;
}

/** Das Kleinflugzeug unter dem Dach, auf seine Silhouette reduziert. */
function createPlane() {
  const cream = std({ color: '#d8cfae', roughness: 0.6 });
  const yellow = std({ color: '#d2a02a', roughness: 0.55 });
  const dark = std({ color: '#2a2b30', roughness: 0.5 });
  const b = new Batch();
  const fuselage = softBox(5.4, 0.95, 0.85, 0.4, [18, 6, 6], (v) => {
    const t = THREE.MathUtils.clamp(v.x / 5.4 + 0.5, 0, 1); // 0 = Heck, 1 = Nase
    const k = t < 0.62 ? 0.22 + 0.78 * (t / 0.62) ** 0.85 : 1 - 0.32 * ((t - 0.62) / 0.38) ** 2;
    v.y = v.y * k + (1 - t) * 0.22;
    v.z *= k;
  });
  b.add(cream, fuselage);
  b.add(yellow, softBox(1.0, 0.8, 0.76, 0.3, [6, 6, 6]).translate(2.35, -0.02, 0));
  b.add(cream, softBox(1.35, 0.15, 8.4, 0.07, [6, 2, 12]).translate(0.75, 0.58, 0));
  b.add(yellow, softBox(1.36, 0.155, 0.9, 0.07, [6, 2, 4]).translate(0.75, 0.58, 3.78), softBox(1.36, 0.155, 0.9, 0.07, [6, 2, 4]).translate(0.75, 0.58, -3.78));
  b.add(cream, softBox(0.75, 0.07, 2.5, 0.033, [4, 1, 6]).translate(-2.45, 0.25, 0));
  b.add(yellow, softBox(0.8, 1.15, 0.08, 0.038, [5, 6, 1], (v) => { v.x -= v.y * 0.35; }).translate(-2.45, 0.75, 0));
  b.add(dark, box(0.9, 0.34, 0.8, 1.15, 0.36, 0), rod([2.85, 0, 0], [3.02, 0, 0], 0.1, 10), box(0.04, 1.7, 0.13, 2.98, 0, 0));
  for (const s of [-1, 1]) {
    b.add(dark, rod([0.9, -0.35, s * 0.35], [0.8, 0.53, s * 2.1], 0.03), rod([1.3, -0.35, s * 0.3], [1.35, -0.85, s * 0.8], 0.035));
    b.add(dark, new THREE.CylinderGeometry(0.24, 0.24, 0.13, 18).rotateX(Math.PI / 2).translate(1.35, -0.92, s * 0.82));
  }
  const g = b.build();
  g.rotation.set(0.16, Math.PI - 0.42, 0.1, 'YXZ');
  g.position.set(-4.2, 6.75, 10.4);
  g.scale.setScalar(0.82);
  g.children.forEach((m) => { m.matrixAutoUpdate = true; });
  return g;
}

/** Pendelleuchten wie über der Tribüne, dazu das Lichtgestell mit Moving Heads. */
function createLamps() {
  const group = new THREE.Group();
  const b = new Batch();
  const steel = std({ color: '#1b1c20', roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
  const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2b4').multiplyScalar(2.4) });
  bulb.userData.noShadow = true;
  const profile = [[0.05, 0.36], [0.09, 0.34], [0.1, 0.2], [0.16, 0.12], [0.27, 0]].map((p) => new THREE.Vector2(...p));
  const spots = [];
  for (const x of [-4.6, 0.4, 5.2]) for (const z of [2.4, 7, 11.2]) spots.push([x, z === 7 ? 6.5 : 6.3, z]);
  spots.splice(2, 1); // dort hängt das Flugzeug
  for (const [x, y, z] of spots) {
    b.add(steel, new THREE.LatheGeometry(profile, 18).translate(x, y, z), rod([x, y + 0.34, z], [x, 9, z], 0.012, 4));
    b.add(bulb, new THREE.SphereGeometry(0.1, 12, 8).translate(x, y + 0.08, z));
  }
  // Vier Scheinwerfer über der Bühne, die warm in den Saal leuchten
  const cans = new Batch();
  const pendants = spots.length;
  for (const x of [-5, -2.9, 2.9, 5]) {
    const can = [new THREE.CylinderGeometry(0.17, 0.13, 0.4, 16, 1, true), new THREE.CircleGeometry(0.15, 20).rotateX(-Math.PI / 2).translate(0, 0.17, 0)];
    can.forEach((g) => g.rotateX(1.95).translate(x, 7.25, -4.6));
    cans.add(steel, can[0], rod([x, 7.3, -4.6], [x, 8.4, -4.6], 0.02));
    cans.add(bulb, can[1]);
    spots.push([x, 7.15, -4.4]);
  }
  const glow = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#ffcf90', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
    spots.length,
  );
  glow.frustumCulled = false;

  // Traverse quer über der Bühnenkante
  const alu = std({ color: '#7c7f87', metalness: 0.75, roughness: 0.4 });
  const random = seeded(17);
  const z = -2.7;
  const y = 8.2;
  for (const [dy, dz] of [[0, -0.18], [0, 0.18], [0.32, 0]]) b.add(alu, rod([-6.5, y + dy, z + dz], [6.5, y + dy, z + dz], 0.028, 6));
  for (let x = -6.5; x < 6.4; x += 0.5) {
    b.add(alu, rod([x, y, z - 0.18], [x + 0.25, y + 0.32, z], 0.012, 4), rod([x + 0.25, y + 0.32, z], [x + 0.5, y, z + 0.18], 0.012, 4));
  }
  for (let x = -6; x <= 6.1; x += 1.5) {
    const yaw = (random() - 0.5) * 0.8;
    b.add(steel, box(0.3, 0.1, 0.24, x, y - 0.12, z), box(0.03, 0.34, 0.12, x - 0.17, y - 0.3, z), box(0.03, 0.34, 0.12, x + 0.17, y - 0.3, z));
    b.add(steel, softBox(0.27, 0.4, 0.27, 0.09, [5, 5, 5]).rotateX(0.55).rotateY(yaw).translate(x, y - 0.42, z));
  }
  const canGroup = cans.build({ cast: false });
  group.add(b.build({ cast: false }), canGroup, glow);

  const m = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const at = new THREE.Vector3();
  return {
    group,
    update(camera) {
      // Von der Bühne aus gesehen hingen die Scheinwerfer sonst groß im Bild
      canGroup.visible = camera.position.z > -4.2;
      glow.count = canGroup.visible ? spots.length : pendants;
      spots.forEach(([x, gy, gz], i) => {
        at.set(x, gy + 0.05, gz);
        // Beim Vorbeiflug würde der Lichthof das ganze Bild ausbleichen
        size.setScalar(1.5 * THREE.MathUtils.smoothstep(at.distanceTo(camera.position), 0.9, 2.8));
        glow.setMatrixAt(i, m.compose(at, camera.quaternion, size));
      });
      glow.instanceMatrix.needsUpdate = true;
    },
  };
}
