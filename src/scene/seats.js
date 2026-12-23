import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../seating.js';
import { rod, softBox } from './geometry.js';
import { iconTexture, labelAtlas, seatBackTexture } from './textures.js';
import { HEARING, WHEELCHAIR } from '../ui/dom.js';

const UP = THREE.MathUtils.degToRad(74);
const DOWN = THREE.MathUtils.degToRad(4);
const RECLINE = THREE.MathUtils.degToRad(13);

const color = (hex) => new THREE.Color(hex);
/** Farbe, Leuchtkraft, Klappwinkel und Nummernfarbe je Zustand. */
const LOOK = {
  free: { color: color('#1f6cbd'), glow: 0.62, tilt: UP, label: color('#e9f4b8'), labelGlow: 0.95 },
  booked: { color: color('#1a2230'), glow: 0, tilt: UP, label: color('#2c3440'), labelGlow: 0.35 },
  blocked: { color: color('#17171d'), glow: 0, tilt: UP, label: color('#2c3440'), labelGlow: 0 },
  wheelchair: { color: color('#9b3f9c'), glow: 0.72, tilt: UP, label: color('#ffe9ff'), labelGlow: 0.95 },
  selected: { color: color('#a9d65f'), glow: 0.78, tilt: DOWN, label: color('#24401a'), labelGlow: 0.5 },
};
const HOVER = {
  free: { color: color('#3f9bef'), glow: 0.95, tilt: THREE.MathUtils.degToRad(48) },
  booked: { color: color('#232a36'), glow: 0.05 },
  blocked: { color: color('#1d1d25'), glow: 0.02 },
  wheelchair: { color: color('#c465c5'), glow: 0.95 },
  selected: { color: color('#b4de6c'), glow: 0.82 },
};

/** Standardmaterial, dessen Leuchten je Sitz einstellbar ist. */
function glowMaterial(params) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float facing = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
        totalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.35 + 0.65 * facing);`,
      )
      // Vergebene Plätze liegen im Schatten: Saallicht dort dämpfen und kühlen
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight *= mix(vec3(.34, .42, .62), vec3(1.), smoothstep(.02, .3, vGlow));\n#include <opaque_fragment>',
      );
  };
  return m;
}

function cinemaGeometry() {
  const back = softBox(0.53, 0.8, 0.12, 0.055, [10, 12, 4], (v) => {
    const t = v.y / 0.8 + 0.5;
    v.x *= 1 - 0.09 * t ** 3; // oben schmaler
    const side = Math.abs(v.x) / 0.265;
    if (v.z < 0) v.z -= 0.035 * side ** 4 * (1 - t * 0.5); // Seitenwangen
    v.z += 0.03 * Math.sin(t * Math.PI) - 0.03 * t ** 6; // Lendenmulde, Kopf leicht vor
  });
  back.rotateX(RECLINE).translate(0, 0.8, 0.1);

  // Nullpunkt der Sitzfläche ist ihr Scharnier; nach vorn geht es Richtung -z.
  const cushion = softBox(0.5, 0.13, 0.48, 0.05, [8, 4, 8], (v) => {
    if (v.y > 0) v.y += 0.012 * Math.cos((v.x / 0.5) * Math.PI);
  });
  cushion.translate(0, 0, -0.25);
  return { back, cushion, hinge: new THREE.Vector3(0, 0.44, 0.0) };
}

function chairGeometry() {
  const back = softBox(0.4, 0.56, 0.055, 0.026, [14, 14, 2], (v) => {
    // Kasten zur Ellipse ziehen
    const nx = v.x / 0.2;
    const ny = v.y / 0.28;
    v.x = 0.2 * nx * Math.sqrt(Math.max(0, 1 - (ny * ny) / 2));
    v.y = 0.28 * ny * Math.sqrt(Math.max(0, 1 - (nx * nx) / 2));
  });
  back.scale(1.12, 1.12, 1).rotateX(RECLINE * 0.7).translate(0, 0.78, 0.17);
  const cushion = softBox(0.44, 0.07, 0.42, 0.034, [8, 2, 8]);
  cushion.translate(0, 0, -0.2);

  const frame = [];
  for (const s of [-1, 1]) {
    frame.push(
      rod([s * 0.2, 0, -0.24], [s * 0.21, 0.43, -0.19], 0.012),
      rod([s * 0.2, 0, 0.26], [s * 0.21, 0.45, 0.14], 0.012),
      rod([s * 0.21, 0.45, 0.14], [s * 0.225, 0.76, 0.19], 0.012),
      rod([s * 0.21, 0.42, -0.2], [s * 0.21, 0.42, 0.15], 0.011),
    );
  }
  const loop = new THREE.TorusGeometry(0.225, 0.013, 6, 28, Math.PI);
  loop.scale(1, 1.42, 1).rotateX(RECLINE * 0.7).translate(0, 0.78, 0.185);
  frame.push(loop);
  return {
    back,
    cushion,
    hinge: new THREE.Vector3(0, 0.45, 0.12),
    frame: mergeGeometries(frame),
  };
}

/** Lehnenträger zwischen zwei Kinosesseln. */
function armGeometry() {
  const pad = softBox(0.062, 0.045, 0.36, 0.02, [2, 2, 6]).translate(0, 0.63, -0.08);
  const post = softBox(0.036, 0.6, 0.2, 0.015, [1, 4, 3], (v) => {
    v.z *= 1.25 - 0.4 * (v.y / 0.6 + 0.5);
  }).translate(0, 0.31, 0);
  const foot = softBox(0.05, 0.03, 0.34, 0.012, [1, 1, 3]).translate(0, 0.015, 0);
  return mergeGeometries([pad, post, foot]);
}

class SeatKind {
  constructor(seats, geo, materials, locked) {
    this.seats = seats;
    this.geo = geo;
    this.locked = locked;
    const n = seats.length;
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    this.glow.setUsage(THREE.DynamicDrawUsage);
    geo.back.setAttribute('aGlow', this.glow);
    geo.cushion.setAttribute('aGlow', this.glow);
    this.back = new THREE.InstancedMesh(geo.back, materials.back, n);
    this.cushion = new THREE.InstancedMesh(geo.cushion, materials.cushion, n);
    for (const mesh of [this.back, this.cushion]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    }
    const m = new THREE.Matrix4();
    seats.forEach((s, i) => {
      m.makeTranslation(s.x, s.y, s.z);
      this.back.setMatrixAt(i, m);
    });
    this.back.computeBoundingSphere();
    this.objects = [this.back, this.cushion];
    if (geo.frame) {
      const frame = new THREE.InstancedMesh(geo.frame, materials.metal, n);
      frame.instanceMatrix.copy(this.back.instanceMatrix);
      frame.castShadow = true;
      this.objects.push(frame);
    }
  }

  write(i, state) {
    const { seats, geo } = this;
    this.back.instanceColor.setXYZ(i, state.color.r, state.color.g, state.color.b);
    this.cushion.instanceColor.setXYZ(i, state.color.r, state.color.g, state.color.b);
    this.glow.setX(i, state.glow);
    const s = seats[i];
    M.makeRotationX(this.locked ? DOWN : state.tilt).setPosition(s.x + geo.hinge.x, s.y + geo.hinge.y, s.z + geo.hinge.z);
    this.cushion.setMatrixAt(i, M);
    this.back.instanceColor.needsUpdate = true;
    this.cushion.instanceColor.needsUpdate = true;
    this.cushion.instanceMatrix.needsUpdate = true;
    this.glow.needsUpdate = true;
  }
}
const M = new THREE.Matrix4();

export class Seats {
  constructor(hall) {
    this.hall = hall;
    this.group = new THREE.Group();
    this.hovered = null;
    this.active = new Set();
    this.tilted = false; // eine Sitzfläche hat sich bewegt, der Schattenwurf ist veraltet
    this.statusOf = () => 'free';

    const map = seatBackTexture();
    const materials = {
      back: glowMaterial({ map, bumpMap: map, bumpScale: 1.4, roughness: 0.92 }),
      cushion: glowMaterial({ roughness: 0.92 }),
      metal: new THREE.MeshStandardMaterial({ color: '#8b8d93', metalness: 0.75, roughness: 0.38 }),
    };
    const armMaterial = new THREE.MeshStandardMaterial({ color: '#3b3d42', roughness: 0.55, metalness: 0.15 });

    const cinema = hall.seats.filter((s) => s.type !== 'chair');
    const chairs = hall.seats.filter((s) => s.type === 'chair');
    this.kinds = [];
    if (cinema.length) this.kinds.push(new SeatKind(cinema, cinemaGeometry(), materials, false));
    if (chairs.length) this.kinds.push(new SeatKind(chairs, chairGeometry(), materials, true));
    for (const k of this.kinds) this.group.add(...k.objects);

    this.slot = new Map();
    for (const kind of this.kinds) kind.seats.forEach((s, i) => this.slot.set(s.id, { kind, i, seat: s }));

    this.#addArms(hall, armMaterial);
    this.#addLabels(hall);
    this.#addIcons(hall.seats.filter((s) => s.wheelchair), WHEELCHAIR);
    this.#addIcons(hall.seats.filter((s) => s.hearing), HEARING);
    this.#addPickBoxes(hall);

    this.states = new Map(
      hall.seats.map((s) => [
        s.id,
        { color: LOOK.booked.color.clone(), glow: 0, tilt: UP, label: LOOK.booked.label.clone(), labelGlow: 0, delay: 0 },
      ]),
    );
    this.states.forEach((state, id) => this.#write(id, state));
  }

  #addArms(hall, material) {
    const spots = [];
    for (const row of hall.rows) {
      if (row.type === 'chair') continue;
      row.seats.forEach((s, i) => {
        const next = row.seats[i + 1];
        if (i === 0) spots.push([s.x - LAYOUT.seatPitch / 2, s]);
        spots.push([s.x + LAYOUT.seatPitch / 2, s]);
        if (next && next.column - s.column > 1.01) spots.push([next.x - LAYOUT.seatPitch / 2, next]);
      });
    }
    if (!spots.length) return;
    const arms = new THREE.InstancedMesh(armGeometry(), material, spots.length);
    spots.forEach(([x, s], i) => arms.setMatrixAt(i, M.makeTranslation(x, s.y, s.z)));
    arms.castShadow = true;
    arms.receiveShadow = true;
    this.group.add(arms);
  }

  #addLabels(hall) {
    const names = [...new Set(hall.seats.map((s) => String(s.number)))];
    const atlas = labelAtlas(names);
    const n = hall.seats.length;
    const geo = new THREE.PlaneGeometry(0.17, 0.17);
    const offset = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    this.labelColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    geo.setAttribute('aOffset', offset);
    geo.setAttribute('aColor', this.labelColor);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: atlas.texture }, scale: { value: new THREE.Vector2(...atlas.scale) } },
      vertexShader: `attribute vec2 aOffset; attribute vec3 aColor; uniform vec2 scale; varying vec2 vUv; varying vec3 vC;
        void main(){ vUv = aOffset + uv * scale; vC = aColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vC;
        void main(){ float a = texture2D(map, vUv).a; if (a < .04) discard; gl_FragColor = vec4(vC, a); }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    this.labelIndex = new Map();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    hall.seats.forEach((s, i) => {
      const chair = s.type === 'chair';
      q.setFromEuler(e.set(chair ? -RECLINE * 0.7 : -RECLINE, Math.PI, 0, 'YXZ'));
      const at = chair ? new THREE.Vector3(s.x, s.y + 0.86, s.z + 0.135) : new THREE.Vector3(s.x, s.y + 1.045, s.z + 0.078);
      mesh.setMatrixAt(i, M.compose(at, q, one));
      offset.setXY(i, ...atlas.index.get(String(s.number)));
      this.labelIndex.set(s.id, i);
    });
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  #addIcons(seats, path) {
    if (!seats.length) return;
    const geo = new THREE.PlaneGeometry(0.17, 0.17).rotateY(Math.PI).rotateX(RECLINE * 0.7);
    const mat = new THREE.MeshBasicMaterial({
      map: iconTexture(path), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const icons = new THREE.InstancedMesh(geo, mat, seats.length);
    seats.forEach((s, i) => icons.setMatrixAt(i, (s.type === 'chair' ? M.makeTranslation(s.x, s.y + 0.67, s.z + 0.104) : M.makeTranslation(s.x, s.y + 0.86, s.z + 0.03))));
    icons.renderOrder = 2;
    this.group.add(icons);
  }

  #addPickBoxes(hall) {
    const geo = new THREE.BoxGeometry(LAYOUT.seatPitch, 0.95, 0.5).translate(0, 0.72, 0.03);
    this.pick = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), hall.seats.length);
    hall.seats.forEach((s, i) => this.pick.setMatrixAt(i, M.makeTranslation(s.x, s.y, s.z)));
    this.pick.computeBoundingSphere();
    this.pick.updateMatrixWorld();
  }

  #write(id, state) {
    const { kind, i } = this.slot.get(id);
    kind.write(i, state);
    const l = this.labelIndex.get(id);
    this.labelColor.setXYZ(l, state.label.r * state.labelGlow, state.label.g * state.labelGlow, state.label.b * state.labelGlow);
    this.labelColor.needsUpdate = true;
  }

  target(id) {
    let status = this.statusOf(id);
    const seat = this.hall.byId.get(id);
    if (status === 'free' && (seat.wheelchair || seat.hearing)) status = 'wheelchair';
    return this.hovered === id ? { ...LOOK[status], ...HOVER[status] } : LOOK[status];
  }

  /** Zustände neu lesen; `wave` lässt das Licht Reihe für Reihe angehen. */
  refresh({ wave = false, instant = false } = {}) {
    for (const s of this.hall.seats) {
      const state = this.states.get(s.id);
      if (wave) state.delay = 1.1 + 0.13 * s.rowIndex + Math.abs(s.x) * 0.05;
      if (instant) {
        const t = this.target(s.id);
        this.tilted = true;
        state.color.copy(t.color);
        state.label.copy(t.label);
        Object.assign(state, { glow: t.glow, tilt: t.tilt, labelGlow: t.labelGlow, delay: 0 });
        this.#write(s.id, state);
      } else this.active.add(s.id);
    }
  }

  hover(id) {
    if (this.hovered === id || (id && !this.slot.has(id))) return;
    const before = this.hovered;
    this.hovered = id;
    if (before) this.active.add(before);
    if (id) this.active.add(id);
  }

  /** Trifft der Strahl einen Sitz? Liefert dessen Kennung. */
  hit(raycaster) {
    const [first] = raycaster.intersectObject(this.pick, false);
    return first ? this.hall.seats[first.instanceId].id : null;
  }

  /** @returns {boolean} ob sich etwas bewegt hat */
  update(dt) {
    if (!this.active.size) return false;
    const k = 1 - Math.exp(-dt * 9);
    for (const id of this.active) {
      const state = this.states.get(id);
      if (state.delay > 0) {
        state.delay -= dt;
        continue;
      }
      const t = this.target(id);
      if (state.tilt !== t.tilt && !this.slot.get(id).kind.locked) this.tilted = true;
      state.color.lerp(t.color, k);
      state.label.lerp(t.label, k);
      state.glow += (t.glow - state.glow) * k;
      state.labelGlow += (t.labelGlow - state.labelGlow) * k;
      state.tilt += (t.tilt - state.tilt) * k;
      if (Math.abs(t.tilt - state.tilt) + Math.abs(t.glow - state.glow) < 0.004) {
        state.color.copy(t.color);
        state.label.copy(t.label);
        Object.assign(state, { glow: t.glow, tilt: t.tilt, labelGlow: t.labelGlow });
        this.active.delete(id);
      }
      this.#write(id, state);
    }
    return true;
  }
}
