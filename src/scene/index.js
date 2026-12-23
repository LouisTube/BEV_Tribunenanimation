import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CameraRig } from './camera.js';
import { createLights } from './lights.js';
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

  let ratio = Math.min(devicePixelRatio || 1, 2);
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    rig.resize(w, h);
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
  const rebuild = () => {
    hall = store.hall;
    for (const old of [room.group, seats.group]) {
      scene.remove(old);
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
    room = createRoom(hall);
    seats = new Seats(hall);
    seats.statusOf = store.status;
    scene.add(room.group, seats.group);
    rig.bounds = room.bounds;
    rig.setInset(rig.inset);
    renderer.shadowMap.needsUpdate = true;
  };
  store.subscribe(() => {
    if (store.hall !== hall) rebuild();
    seats.refresh();
    stale = true;
  });

  // Auftakt: LED-Wand geht an, danach leuchten die freien Plätze Reihe für Reihe auf
  let led = 0;
  let intro = false;
  const tick = (dt, time) => {
    let dirty = false;
    if (imageReady && !intro) {
      intro = true;
      onReady?.();
      seats.refresh({ wave: !reducedMotion, instant: reducedMotion });
      if (reducedMotion) led = 1;
      dirty = true;
    }
    if (rig.update(dt)) stale = dirty = true;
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
    if (seats.tilted) {
      seats.tilted = false;
      renderer.shadowMap.needsUpdate = true;
    }
    if (rig.mode !== 'select' && !reducedMotion) {
      lights.update(time);
      dirty = true;
    }
    return dirty;
  };

  // Langsame Geräte: erst Auflösung senken, dann das Leuchten abschalten
  let slow = 0;
  const watchSpeed = (dt) => {
    if (lockQuality || document.hidden) return;
    slow = dt > 0.034 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow < 45) return;
    slow = 0;
    if (ratio > 0.8) {
      ratio = Math.max(0.75, ratio * 0.78);
      resize();
    } else bloom.enabled = false;
  };

  let last = performance.now();
  let time = 0;
  let frames = 0;
  let redraw = false;
  let covered = false;
  renderer.shadowMap.needsUpdate = true;
  const render = () => {
    room.lamps.update(camera);
    composer.render();
  };
  // Nach einem Verlust des Grafikspeichers (Handy im Hintergrund, Treiberneustart) alles neu zeichnen
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = true;
    lights.stageShadow.needsUpdate = true;
    redraw = true;
  });
  renderer.setAnimationLoop((now) => {
    const real = (now - last) / 1000;
    last = now;
    const dt = Math.min(real, 0.05);
    time += dt;
    if (tick(dt, time) || frames < 3) redraw = true;
    if (redraw && !covered) {
      redraw = false;
      render();
      frames += 1;
      if (real < 0.5) watchSpeed(real);
    }
  });

  return {
    rig,
    get seats() { return seats; },
    renderer,
    async setImage(url) {
      await stage.led.show(url);
      if (!reducedMotion) led = 0; // Wand geht mit dem neuen Motiv wieder an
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
