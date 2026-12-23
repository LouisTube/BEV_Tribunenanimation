import * as THREE from 'three';

const { clamp, lerp, degToRad } = THREE.MathUtils;
const TAU = Math.PI * 2;
const ease = (t) => t ** 3 * (10 - 15 * t + 6 * t * t);
/** Geht zwischen `from` und `to` fließend von a nach b über, außerhalb bleibt der Wert stehen. */
const ramp = (v, from, to, a, b) => lerp(a, b, THREE.MathUtils.smoothstep(v, from, to));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
/** Höchste Kameraposition unter Bindern und den vier Scheinwerfern über der Bühne. */
const underSpots = (z) => ramp(Math.abs(z + 4.6), 0.4, 2, 6.6, 7.2);

/** Blickrichtung als Gier- und Nickwinkel; yaw 0 schaut zur Bühne, π zur Tribüne. */
function lookAngles(pos, target) {
  const d = target.clone().sub(pos);
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Rundflug: beginnt hinten oben mit Blick über den ganzen Saal. Sekunden gelten bis zum nächsten Punkt. */
const TOUR = [
  { pos: V(2.2, 6.45, 12.2), look: V(-0.1, 2.3, -6), seconds: 12 },
  { pos: V(2.4, 5.7, 8.2), look: V(-0.2, 2.6, -9), seconds: 11 },
  { pos: V(-0.4, 4.1, 2.6), look: V(0, 2.9, -12), seconds: 11 },
  { pos: V(-2.6, 3.1, -2.8), look: V(1.8, 2.3, -11), seconds: 12 },
  { pos: V(-5.0, 3.5, -4.6), look: V(3.5, 2.5, 1.6), seconds: 10 },
  { pos: V(-0.8, 3.4, -5.6), look: V(-0.6, 3.3, 7), seconds: 12 },
  { pos: V(5.2, 5.2, -1.6), look: V(-1.6, 2.6, 6.6), seconds: 12 },
  { pos: V(8.0, 6.1, 5.4), look: V(-3, 1.7, 3), seconds: 15 },
];

function buildTour() {
  let previous = null;
  const keys = TOUR.map(({ pos, look, seconds }) => {
    const a = lookAngles(pos, look);
    // Fortlaufend drehen, immer in dieselbe Richtung wie der kürzere Weg
    if (previous !== null) a.yaw = previous + THREE.MathUtils.euclideanModulo(a.yaw - previous + Math.PI, TAU) - Math.PI;
    previous = a.yaw;
    return { pos, seconds, ...a };
  });
  const closing = previous + THREE.MathUtils.euclideanModulo(keys[0].yaw - previous + Math.PI, TAU) - Math.PI;
  const turn = closing - keys[0].yaw;
  const total = keys.reduce((s, k) => s + k.seconds, 0);
  const n = keys.length;
  const at = (i) => {
    const lap = Math.floor(i / n);
    const k = keys[((i % n) + n) % n];
    return { seconds: k.seconds, pos: k.pos, yaw: k.yaw + lap * turn, pitch: k.pitch };
  };
  // Hermite-Kurve: das Tempo an einem Punkt berücksichtigt, wie lang die Abschnitte davor und danach dauern
  const slope = (a, b, c, before, after) => (((b - a) / before) * after + ((c - b) / after) * before) / (before + after);
  const spline = (a, b, c, d, t, [ta, tb, tc]) => {
    const m0 = slope(a, b, c, ta, tb) * tb;
    const m1 = slope(b, c, d, tb, tc) * tb;
    return b + t * (m0 + t * (3 * (c - b) - 2 * m0 - m1 + t * (2 * (b - c) + m0 + m1)));
  };
  return {
    total,
    sample(time) {
      let t = THREE.MathUtils.euclideanModulo(time, total);
      let i = 0;
      while (t > keys[i].seconds) {
        t -= keys[i].seconds;
        i += 1;
      }
      t /= keys[i].seconds;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const times = [a.seconds, b.seconds, c.seconds];
      return {
        pos: V(...['x', 'y', 'z'].map((k) => spline(a.pos[k], b.pos[k], c.pos[k], d.pos[k], t, times))),
        yaw: spline(a.yaw, b.yaw, c.yaw, d.yaw, t, times),
        pitch: spline(a.pitch, b.pitch, c.pitch, d.pitch, t, times),
        fov: 54,
      };
    },
  };
}

/** Sekunde des Rundflugs mit den meisten beleuchteten Flächen im Bild, dort wird das Tempo gemessen. */
const HEAVIEST = 84;

/** Steuert die Kamera in drei Lagen: Rundflug, Platzwahl (drehen, zoomen, schieben) und Blick vom Sitz. */
export class CameraRig {
  constructor(element, bounds, { reducedMotion = false } = {}) {
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80);
    this.element = element;
    this.bounds = bounds;
    this.reducedMotion = reducedMotion;
    this.tour = buildTour();
    this.tourTime = 0;
    this.mode = 'tour';
    this.move = null;
    this.inset = { top: 0, right: 0, bottom: 0 };
    this.shift = { x: 0, y: 0 };
    this.pose = this.#tourPose();
    this.velocity = { pos: V(0, 0, 0), yaw: 0, pitch: 0 };
    this.selectFov = 46;
    this.home = { target: V(0, 2.15, 5.6), az: 0, el: degToRad(26), dist: 12 };
    this.fitted = this.fitDistance();
    this.goal = this.#homeState();
    this.orbit = this.#homeState();
    this.look = { yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0 };
    this.moved = true;
    this.#bind();
  }

  #homeState() {
    return { ...this.home, target: this.home.target.clone(), dist: this.fitDistance() };
  }

  /**
   * Kleinster Blickwinkel und Abstand, bei denen die ganze Bestuhlung in der freien Fläche liegt.
   * Der Raum begrenzt den Abstand, deshalb wird bei schmalen Fenstern der Blickwinkel weiter.
   */
  fitDistance() {
    const { clientWidth: w, clientHeight: h } = this.element;
    // Beim Start einer Fahrt mehrmals mit denselben Werten gefragt
    const key = [w, h, this.inset.top, this.inset.right, this.inset.bottom].join();
    if (this.fit?.key !== key || this.fit.bounds !== this.bounds) this.fit = { key, bounds: this.bounds, ...this.#searchFit(w, h) };
    this.selectFov = this.fit.fov;
    return this.fit.dist;
  }

  #searchFit(w, h) {
    const halfW = Math.max(150, w - this.inset.right) / 2 - 10;
    const halfH = Math.max(150, h - this.inset.top - this.inset.bottom) / 2 - 20;
    const inverse = new THREE.Matrix4();
    const eye = new THREE.Object3D();
    for (let fov = 40; fov <= 100; fov += 2) {
      const px = h / (2 * Math.tan(degToRad(fov / 2)));
      for (let dist = 9; dist <= 17; dist += 0.25) {
        const pose = this.#orbitPose({ ...this.home, dist });
        eye.position.copy(pose.pos);
        eye.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
        eye.updateMatrixWorld();
        inverse.copy(eye.matrixWorld).invert();
        const inside = this.bounds.corners.every((c) => {
          const v = V(...c).applyMatrix4(inverse);
          return v.z < 0 && Math.abs(v.x / v.z) * px <= halfW && Math.abs(v.y / v.z) * px <= halfH;
        });
        if (inside) {
          return { fov, dist };
        }
      }
    }
    return { fov: 100, dist: 17 };
  }

  setInset(inset) {
    this.inset = inset;
    this.#refit();
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.#refit();
  }

  /** Totale neu einpassen, aber einen selbst gewählten Ausschnitt nicht verändern. */
  #refit() {
    const atHome = Math.abs(this.goal.dist - this.fitted) < 0.01;
    this.fitted = this.fitDistance();
    if (atHome) this.goal.dist = this.fitted;
    this.moved = true;
  }

  /** Rundflug zum aktuellen Zeitpunkt. Im Hochformat weiter, damit der Saal seitlich nicht abgeschnitten wird. */
  #tourPose() {
    const { clientWidth: w, clientHeight: h } = this.element;
    const pose = this.tour.sample(this.tourTime);
    pose.fov += w < h ? Math.min(28, (h / w - 1) * 26) : 0;
    return pose;
  }

  /** Mitte der freien Fläche neben Bedienfeld und Legende. */
  #center() {
    const { clientWidth: w, clientHeight: h } = this.element;
    return { x: (w - this.inset.right) / 2, y: (h + this.inset.top - this.inset.bottom) / 2 };
  }

  #orbitPose(o) {
    const c = Math.cos(o.el);
    const pos = V(o.target.x + Math.sin(o.az) * c * o.dist, o.target.y + Math.sin(o.el) * o.dist, o.target.z - Math.cos(o.az) * c * o.dist);
    // Freier Luftraum: vor den Podesten, zwischen den Wandelementen, über den Lehnen, unter Bindern, Lampen und Scheinwerfern
    pos.z = clamp(pos.z, -9.1, 13);
    const side = ramp(pos.z, -3.9, -2.9, 6.1, 9.2);
    const floor = pos.z < -2 ? ramp(pos.z, -3.6, -2, 2.4, 1.5) : 1.5 + Math.max(0, 0.32 + 0.305 * (pos.z - 1.4));
    pos.x = clamp(pos.x, -side, side);
    pos.y = clamp(pos.y, floor, Math.min(underSpots(pos.z), ramp(pos.z, 0.2, 1.8, 7.2, 5.7)));
    return { pos, ...lookAngles(pos, o.target), fov: this.selectFov };
  }

  #go(mode, to, seconds) {
    const from = { ...this.pose, pos: this.pose.pos.clone(), velocity: this.velocity };
    const target = to();
    from.yaw = target.yaw + THREE.MathUtils.euclideanModulo(from.yaw - target.yaw + Math.PI, TAU) - Math.PI;
    this.mode = mode;
    this.moved = true;
    if (this.reducedMotion) {
      this.move = null;
      this.#fade();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.move?.resolve();
      this.move = { from, to, seconds, t: 0, resolve };
    });
  }

  /** Kamera für die Tempomessung an die teuerste Stelle setzen; das nächste `update` stellt sie zurück. */
  aimAtHeaviest() {
    const { pos, yaw, pitch } = this.tour.sample(HEAVIEST);
    this.camera.position.copy(pos);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.camera.updateMatrixWorld();
  }

  toTour() {
    this.tourTime = 0;
    return this.#go('tour', () => this.#tourPose(), 5.5);
  }

  toSelect({ keep = false } = {}) {
    if (!keep) {
      this.goal = this.#homeState();
      this.fitted = this.goal.dist;
    }
    this.orbit = { ...this.goal, target: this.goal.target.clone() };
    return this.#go('select', () => this.#orbitPose(this.goal), 4);
  }

  toSeat(seat) {
    const pos = V(seat.x, seat.y + 1.2, seat.z - 0.12);
    const base = { pos, ...lookAngles(pos, V(0, 2.7, -11)), fov: this.element.clientWidth < 700 ? 74 : 60 };
    this.seatPose = base;
    this.look = { yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0 };
    return this.#go('seat', () => base, 3.2);
  }

  /** Ab jetzt umblenden statt fahren: Das Gerät schafft keine flüssige Bewegung. */
  cutFromNowOn() {
    this.reducedMotion = true;
    this.moved = true;
    const { move } = this;
    if (!move) return;
    this.move = null;
    this.#fade();
    move.resolve();
  }

  #fade() {
    this.element.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' });
  }

  get busy() {
    return this.move !== null;
  }

  #bind() {
    const el = this.element;
    const pointers = new Map();
    let pinch = null;
    const mid = () => {
      const [a, b] = [...pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    el.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
      el.setPointerCapture(e.pointerId);
      pinch = pointers.size === 2 ? mid() : null;
    });
    el.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.mode === 'seat') {
        this.look.goalYaw = clamp(this.look.goalYaw + dx * 0.003, -1.1, 1.1);
        this.look.goalPitch = clamp(this.look.goalPitch + dy * 0.003, -0.5, 0.5);
      } else if (this.mode === 'select') {
        if (pointers.size === 2 && pinch) {
          const now = mid();
          this.#zoom(pinch.d / Math.max(20, now.d), now.x, now.y);
          this.#pan(now.x - pinch.x, now.y - pinch.y);
          pinch = now;
        } else if (pointers.size === 1) {
          if (p.button === 2 || p.button === 1 || p.shift) this.#pan(dx, dy);
          else {
            this.goal.az = clamp(this.goal.az + dx * 0.0042, -1.15, 1.15);
            this.goal.el = clamp(this.goal.el + dy * 0.0036, 0.1, 1.05);
          }
        }
      }
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      pinch = pointers.size === 2 ? mid() : null;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'select') return;
        e.preventDefault();
        const step = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -120, 120);
        this.#zoom(Math.exp(step * 0.0016), e.clientX, e.clientY);
      },
      { passive: false },
    );
  }

  zoomBy(factor) {
    const { x, y } = this.#center();
    this.#zoom(factor, x, y);
  }

  /** Zum Zeiger hin zoomen: die Mitte wandert um den entsprechenden Anteil mit. */
  #zoom(factor, x, y) {
    const before = this.goal.dist;
    this.goal.dist = clamp(before * factor, 2.6, Math.max(12, this.goal.dist, this.fitted));
    const k = 1 - this.goal.dist / before;
    const c = this.#center();
    if (k > 0) this.#pan((c.x - x) * k, (c.y - y) * k, before);
    else this.goal.target.lerp(this.home.target, Math.min(1, -k * 1.4));
  }

  #pan(dx, dy, dist = this.goal.dist) {
    const metres = (2 * Math.tan(degToRad(this.selectFov / 2)) * dist) / this.element.clientHeight;
    const { az } = this.goal;
    const t = this.goal.target;
    // Rechts im Bild ist -x, weil die Kamera zur Tribüne schaut. Hoch im Bild heißt: eine Reihe weiter hinten.
    t.x += dx * metres * Math.cos(az);
    t.z += dx * metres * Math.sin(az) + dy * metres * 1.15;
    t.y += dy * metres * 0.36;
    t.x = clamp(t.x, this.bounds.left, this.bounds.right);
    t.z = clamp(t.z, 0, 12);
    t.y = clamp(t.y, 0.8, 4.4);
  }

  update(dt) {
    let next;
    const o = this.orbit;
    if (this.mode === 'tour' && !this.reducedMotion) this.tourTime += dt;
    if (this.mode === 'select' && !this.move) {
      const g = this.goal;
      const rest = Math.abs(o.az - g.az) + Math.abs(o.el - g.el) + Math.abs(o.dist - g.dist) + o.target.distanceTo(g.target);
      if (rest > 0.0005) {
        const step = this.reducedMotion ? Infinity : dt; // ohne Fahrten gleich ans Ziel
        o.az = damp(o.az, g.az, 9, step);
        o.el = damp(o.el, g.el, 9, step);
        o.dist = damp(o.dist, g.dist, 7, step);
        o.target.lerp(g.target, 1 - Math.exp(-7 * step));
        this.moved = true;
      }
      next = this.#orbitPose(o);
    }
    if (this.move) {
      const m = this.move;
      m.t = Math.min(1, m.t + dt / m.seconds);
      const k = ease(m.t);
      const to = m.to();
      const v = m.from.velocity;
      const glide = m.t * m.seconds * (1 - m.t) ** 5; // bisherige Bewegung sanft ausklingen lassen
      const pos = m.from.pos.clone().lerp(to.pos, k).addScaledVector(v.pos, glide);
      // Leichter Bogen, soweit unter Bindern und Scheinwerfern Platz ist
      const room = clamp(6.6 - Math.max(m.from.pos.y, to.pos.y), 0, 0.5);
      pos.y += Math.sin(k * Math.PI) * room * Math.min(1, m.from.pos.distanceTo(to.pos) / 10);
      next = {
        pos,
        yaw: lerp(m.from.yaw, to.yaw, k) + v.yaw * glide,
        pitch: lerp(m.from.pitch, to.pitch, k) + v.pitch * glide,
        fov: lerp(m.from.fov, to.fov, k),
      };
      if (m.t >= 1) {
        this.move = null;
        this.orbit = { ...this.goal, target: this.goal.target.clone() };
        m.resolve();
      }
      this.moved = true;
    } else if (this.mode === 'tour') {
      next = this.#tourPose();
      if (!this.reducedMotion) this.moved = true;
    } else if (this.mode === 'seat') {
      const l = this.look;
      if (Math.abs(l.yaw - l.goalYaw) + Math.abs(l.pitch - l.goalPitch) > 1e-4) this.moved = true;
      l.yaw = damp(l.yaw, l.goalYaw, 8, dt);
      l.pitch = damp(l.pitch, l.goalPitch, 8, dt);
      next = { ...this.seatPose, yaw: this.seatPose.yaw + l.yaw, pitch: this.seatPose.pitch + l.pitch };
    }
    if (dt > 0) {
      const turn = next.yaw - this.pose.yaw;
      this.velocity = {
        pos: next.pos.clone().sub(this.pose.pos).divideScalar(dt).clampLength(0, 10),
        yaw: Math.abs(turn) < 1 ? turn / dt : 0, // volle Umdrehung am Schleifenende zählt nicht
        pitch: (next.pitch - this.pose.pitch) / dt,
      };
    }
    this.pose = next;

    // Bildmitte in die Fläche neben dem Bedienfeld rücken
    const slide = this.reducedMotion ? Infinity : dt;
    const sx = damp(this.shift.x, this.inset.right / 2, 5, slide);
    const sy = damp(this.shift.y, (this.inset.bottom - this.inset.top) / 2, 5, slide);
    if (Math.abs(sx - this.shift.x) + Math.abs(sy - this.shift.y) > 0.02) this.moved = true;
    this.shift = { x: sx, y: sy };

    const { clientWidth: w, clientHeight: h } = this.element;
    this.camera.position.copy(next.pos);
    this.camera.rotation.set(next.pitch, next.yaw, 0, 'YXZ');
    this.camera.fov = next.fov;
    this.camera.setViewOffset(w, h, sx, sy, w, h);
    this.camera.updateMatrixWorld();
    const moved = this.moved;
    this.moved = false;
    return moved;
  }
}
