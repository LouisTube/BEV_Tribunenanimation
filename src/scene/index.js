import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CameraRig } from './camera.js';
import { createLights } from './lights.js';
import { Quality } from './quality.js';
import { createRoom } from './room.js';
import { Seats } from './seats.js';
import { createStage } from './stage.js';

/**
 * Baut den Saal auf und hält ihn mit dem Buchungszustand im Gleichklang.
 * `image` ist das erste Motiv der LED-Wand. Ereignisse: onHover(id, x, y), onPick(id), onReady().
 */
export function createScene(container, store, { image, onHover, onPick, onReady, lockQuality = false }) {
  let { hall } = store;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  container.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050507');
  scene.fog = new THREE.FogExp2('#0a090d', 0.012);

  let room = createRoom(hall);
  let seats = new Seats(hall);
  seats.statusOf = store.status;
  const lights = createLights();
  let imageReady = false;
  const stage = createStage();
  stage.led.show(image).then(() => { imageReady = true; });
  scene.add(room.group, stage.group, seats.group, lights.group);

  const rig = new CameraRig(canvas, room.bounds, { reducedMotion });
  const { camera } = rig;

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.55, 0.78);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const quality = new Quality(Math.min(devicePixelRatio || 1, 2));
  let ratio = quality.max;
  const setRatio = (next) => {
    if (next === ratio) return;
    ratio = next;
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
  };
  let tier = 'full';
  const setTier = (next) => {
    if (next === tier) return;
    tier = next;
    const simple = tier === 'simple';
    lights.setSimple(simple);
    bloom.enabled = !simple;
    for (const t of [composer.renderTarget1, composer.renderTarget2]) {
      t.samples = simple ? 0 : 4;
      t.dispose();
    }
  };
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    rig.resize(w, h);
    quality.restart();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  // Zeiger: Schweben zeigt den Platz, Tippen oder Klicken wählt ihn, Ziehen dreht die Ansicht
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointer = null;
  let press = null;
  let stale = true; // Zeiger, Ansicht oder Belegung haben sich geändert: Platz unter dem Zeiger neu bestimmen
  let byPointer = false; // Hervorhebungen aus der Platzliste nicht überschreiben
  const idAt = (x, y) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return seats.hit(raycaster);
  };
  const setHover = (id, x, y) => {
    if (!id && !byPointer) return;
    byPointer = Boolean(id);
    seats.hover(id);
    canvas.style.cursor = id && ['free', 'selected'].includes(store.status(id)) ? 'pointer' : '';
    onHover(id, x, y);
  };
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel']) canvas.addEventListener(type, () => { stale = true; });
  canvas.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7) press.dragged = true;
    if (e.pointerType !== 'touch') pointer = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    setHover(null);
  });
  canvas.addEventListener('pointerdown', (e) => {
    press = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, dragged: false } : null;
  });
  canvas.addEventListener('pointercancel', () => { press = null; });
  canvas.addEventListener('pointerup', (e) => {
    const tap = press && !press.dragged;
    press = null;
    if (!tap || rig.mode !== 'select' || rig.busy) return;
    const id = idAt(e.clientX, e.clientY);
    if (id) onPick(id);
  });

  /** Anderer Termin mit anderem Sitzplan: nur Tribüne und Sitze neu bauen, Bühne und Licht bleiben. */
  let discarded = []; // erst nach dem nächsten Bild freigeben, sonst werden dieselben Shader neu übersetzt
  const discard = () => {
    for (const old of discarded) {
      old.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat()) {
          if (!m) continue;
          for (const v of [...Object.values(m), ...Object.values(m.uniforms ?? {}).map((u) => u.value)]) if (v?.isTexture) v.dispose();
          m.dispose();
        }
        if (o.isInstancedMesh) o.dispose();
      });
    }
    discarded = [];
  };
  const rebuild = () => {
    hall = store.hall;
    discarded.push(room.group, seats.group);
    scene.remove(room.group, seats.group);
    room = createRoom(hall);
    seats = new Seats(hall);
    seats.statusOf = store.status;
    scene.add(room.group, seats.group);
    rig.bounds = room.bounds;
    rig.setInset(rig.inset);
    renderer.shadowMap.needsUpdate = true;
  };
  const sync = () => {
    if (store.hall !== hall) {
      if (rig.busy) return; // Der Umbau dauert mehrere Bilder lang, `tick` holt ihn nach der Fahrt nach
      rebuild();
    }
    seats.refresh();
    stale = true;
  };
  store.subscribe(sync);

  // Auftakt: LED-Wand geht an, danach leuchten die freien Plätze Reihe für Reihe auf
  let led = 0;
  let intro = false;
  let moving = false; // Kamera in Bewegung
  const tick = (dt, time) => {
    let dirty = false;
    if (imageReady && !intro) {
      intro = true;
      if (!lockQuality) calibrate();
      onReady?.();
      const still = rig.reducedMotion;
      seats.refresh({ wave: !still, instant: still });
      if (still) led = 1;
      dirty = true;
    }
    if (store.hall !== hall && !rig.busy) sync();
    moving = rig.update(dt);
    if (moving) stale = dirty = true;
    if (intro && led < 1) {
      led = Math.min(1, led + dt / 2.4);
      dirty = true;
    }
    stage.led.uniforms.uOn.value = led;
    stage.led.uniforms.uTime.value = time;
    lights.setLed(led);

    if (stale && rig.mode === 'select' && !rig.busy) {
      const id = pointer && !press?.dragged ? idAt(pointer.x, pointer.y) : null;
      setHover(id, pointer?.x, pointer?.y);
      if (pointer && !id) canvas.style.cursor = press ? 'grabbing' : 'grab';
    } else if (stale) setHover(null);
    stale = false;

    if (seats.update(dt)) dirty = true;
    // Der Schattenwurf zeichnet alle Sitze noch einmal: nicht während einer Fahrt, im Rundflug nur einmal am Ende
    if (seats.tilted && !rig.busy && !(moving && seats.active.size)) {
      seats.tilted = false;
      renderer.shadowMap.needsUpdate = true;
    }
    // Bewegte Lichtkegel lohnen beim Blick vom Sitz nur, wenn sie die Schärfe nicht kosten
    if (rig.mode !== 'select' && !rig.reducedMotion && (moving || quality.moving === quality.resting)) {
      lights.update(time);
      dirty = true;
    }
    return dirty;
  };

  /** Einfache Beleuchtung im Hintergrund übersetzen, damit der Wechsel mitten in einer Fahrt nicht stockt. */
  let simple = 'none';
  const prepareSimple = () => {
    if (simple !== 'none' || tier === 'simple') return;
    simple = 'busy';
    const before = new Set(renderer.info.programs);
    lights.setSimple(true);
    renderer.setRenderTarget(composer.renderTarget1);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(null);
    lights.setSimple(false);
    const fresh = renderer.info.programs.filter((p) => !before.has(p));
    const wait = () => {
      if (fresh.every((p) => p.isReady())) simple = 'ready';
      else setTimeout(wait, 50);
    };
    wait();
  };

  const applyQuality = () => {
    setTier(quality.tier);
    if (quality.cuts && !rig.reducedMotion) {
      rig.cutFromNowOn();
      seats.refresh({ instant: true });
      led = 1;
    }
  };

  /** Hinter dem Ladebild: alles einmal in den Grafikspeicher laden, dann das Tempo an der teuersten Stelle messen. */
  const calibrate = () => {
    if (!container.clientWidth || !container.clientHeight) return;
    const gl = renderer.getContext();
    const pixel = new Uint8Array(4);
    const draw = () => {
      const start = performance.now();
      render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // wartet, bis die Grafikkarte fertig ist
      return performance.now() - start;
    };
    const culled = [];
    scene.traverse((o) => {
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
    });
    let warm = null;
    rig.aimAtHeaviest();
    quality.calibrate((next, size) => {
      setTier(next);
      setRatio(size);
      if (warm !== next) draw(); // erstes Bild übersetzt Shader und lädt Texturen
      warm = next;
      for (const o of culled) o.frustumCulled = true;
      const first = draw();
      return first > 150 ? first : Math.min(first, draw(), draw());
    });
    applyQuality();
    if (quality.moving < 1) prepareSimple();
  };

  let last = performance.now();
  let time = 0;
  let restAt = 0;
  let wasMoving = false;
  let redraw = false;
  let covered = false;
  renderer.shadowMap.needsUpdate = true;
  const render = () => {
    room.lamps.update(camera);
    composer.render();
    if (discarded.length) discard();
  };
  // Nach einem Verlust des Grafikspeichers (Handy im Hintergrund, Treiberneustart) alles neu zeichnen
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = true;
    lights.stageShadow.needsUpdate = true;
    redraw = true;
  });
  renderer.setAnimationLoop((now) => {
    const ms = now - last;
    last = now;
    const dt = Math.min(ms / 1000, 0.05);
    time += dt;
    if (tick(dt, time)) redraw = true;
    if (covered || !intro) {
      wasMoving = false;
      return;
    }
    if (moving) {
      // Gezählt werden nur Abstände zwischen zwei Bildern derselben Bewegung
      if (!wasMoving) quality.restart();
      else if (!lockQuality && !document.hidden && quality.frame(ms, { steady: rig.mode === 'tour' && !rig.busy, simpleReady: simple === 'ready' })) {
        applyQuality();
        prepareSimple();
      }
      setRatio(quality.moving);
      restAt = now + 150;
    } else if (ratio !== quality.resting && now > restAt) {
      setRatio(quality.resting);
      redraw = true;
    }
    wasMoving = moving;
    if (!redraw) return;
    redraw = false;
    render();
  });
  document.addEventListener('visibilitychange', () => { wasMoving = false; });

  return {
    rig,
    get seats() { return seats; },
    renderer,
    quality,
    async setImage(url) {
      await stage.led.show(url);
      if (!rig.reducedMotion) led = 0; // Wand geht mit dem neuen Motiv wieder an
      redraw = true;
    },
    /** Liegt der Saalplan davor, läuft alles weiter, wird aber erst danach wieder gezeichnet. */
    setCovered(on) {
      covered = on;
    },
    /** Nur für Prüfungen: Zustand sofort herstellen und ein Bild zeichnen. */
    settle(seconds = 0) {
      for (let t = 0; t < seconds; t += 0.05) tick(0.05, (time += 0.05));
      renderer.shadowMap.needsUpdate = true;
      render();
    },
    pause: () => renderer.setAnimationLoop(null),
    screenPosition(id) {
      const s = hall.byId.get(id);
      const v = new THREE.Vector3(s.x, s.y + 0.95, s.z).project(camera);
      return { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight };
    },
  };
}
