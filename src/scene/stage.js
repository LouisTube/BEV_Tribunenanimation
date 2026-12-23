import * as THREE from 'three';
import { seeded } from '../random.js';
import { Batch, box, branch, rod } from './geometry.js';
import { concreteTexture, curtainTexture, woodTexture } from './textures.js';
import { ROOM } from './room.js';

const STAGE = { y: 0.55, front: -3.6, back: -13.4 };
export const LED = { width: 9.2, height: 9.2 / (1298 / 694), y: 3.55, z: -12.9 };

const std = (p) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...p });

/** Bühne: Dielenboden, LED-Wand, Podeste mit Treppen und Ästen, Drehscheibe mit Quadern. */
export function createStage() {
  const group = new THREE.Group();
  const b = new Batch();
  const quiet = new Batch();
  const random = seeded(2027);
  const Y = STAGE.y;

  const mat = {
    wood: std({ map: woodTexture([1, 1]), roughness: 0.55 }),
    disc: std({ map: woodTexture([1, 1], [112, 80, 62]), roughness: 0.5 }),
    concrete: std({ map: concreteTexture([1, 1], 150, 8), roughness: 0.85 }),
    black: std({ color: '#0b0b0e' }),
    drape: std({ map: curtainTexture([1, 1], [32, 32, 38]) }),
    panel: std({ map: concreteTexture([1, 1], 96, 12), color: '#8f9bb0' }),
    bark: std({ color: '#17120f', roughness: 0.95 }),
    twig: std({ color: '#6b5648', roughness: 0.8 }),
    steel: std({ color: '#3a2f2b', metalness: 0.4, roughness: 0.5 }),
    post: std({ map: woodTexture([1, 1], [100, 80, 70]) }),
    edge: std({ color: '#8f9299', metalness: 0.7, roughness: 0.4 }),
  };

  // Boden und Bühnenhaus
  const depth = STAGE.front - ROOM.front;
  b.add(mat.wood, box(2 * ROOM.halfWidth, 0.12, depth, 0, Y - 0.06, (STAGE.front + ROOM.front) / 2, 0.24));
  quiet.add(mat.black, box(2 * ROOM.halfWidth, Y - 0.1, 0.1, 0, (Y - 0.1) / 2, STAGE.front - 0.06));
  b.add(mat.edge, box(2 * ROOM.halfWidth, 0.05, 0.05, 0, Y - 0.03, STAGE.front + 0.01));
  quiet.add(mat.black, box(2 * ROOM.halfWidth, 11, 0.1, 0, 5.5, ROOM.front), box(2 * ROOM.halfWidth, 4, 0.3, 0, 9.6, STAGE.front - 0.2));
  quiet.add(mat.black, box(2 * ROOM.halfWidth, 0.1, depth, 0, 8.4, (STAGE.front + ROOM.front) / 2));
  for (const s of [-1, 1]) {
    quiet.add(mat.black, box(0.1, 9, depth, s * ROOM.halfWidth, 4.5, (STAGE.front + ROOM.front) / 2));
    for (const [z, x] of [[-4.1, 9.1], [-7.6, 9.0], [-11, 8.9]]) quiet.add(mat.drape, box(1.9, 7.9, 0.12, s * x, Y + 3.95, z, 0.32));
    b.add(mat.post, box(0.5, 7, 0.4, s * 5.15, Y + 3.5, -12.6, 0.4));
  }
  b.add(mat.post, box(14, 0.45, 0.4, 0, 6.62, -12.6, 0.4));

  // Podeste, Treppen, Geländer
  for (const s of [-1, 1]) {
    const h = 1.35;
    b.add(mat.concrete, box(2.5, h, 2.1, s * 6.6, Y + h / 2, -10.6, 0.5));
    b.add(mat.concrete, box(1.15, h, 1.2, s * 4.95, Y + h / 2, -11.05, 0.5));
    b.add(mat.wood, box(2.56, 0.07, 2.16, s * 6.6, Y + h + 0.035, -10.6, 0.4), box(1.2, 0.07, 1.25, s * 4.95, Y + h + 0.035, -11.05, 0.4));
    for (let i = 0; i < 5; i += 1) {
      const top = h - (i + 1) * (h / 6);
      b.add(mat.black, box(1.05, top, 0.3, s * 4.95, Y + top / 2, -10.3 + i * 0.3));
      b.add(mat.edge, box(1.05, 0.025, 0.03, s * 4.95, Y + top, -10.16 + i * 0.3));
    }
    for (const x of [4.45, 5.45]) {
      b.add(mat.steel, rod([s * x, Y + h + 0.9, -10.5], [s * x, Y + 0.95, -8.95], 0.02), rod([s * x, Y, -8.95], [s * x, Y + 0.95, -8.95], 0.02), rod([s * x, Y + h, -10.5], [s * x, Y + h + 0.9, -10.5], 0.02));
    }
    for (const dy of [0.45, 0.9]) {
      b.add(mat.steel, rod([s * 5.5, Y + h + dy, -9.6], [s * 7.8, Y + h + dy, -9.6], 0.018), rod([s * 7.8, Y + h + dy, -9.6], [s * 7.8, Y + h + dy, -11.6], 0.018));
    }
    for (const x of [5.5, 6.25, 7.0, 7.8]) b.add(mat.steel, rod([s * x, Y + h, -9.6], [s * x, Y + h + 0.9, -9.6], 0.018));

    // Astwerk auf dem Podest und als Relief davor
    for (let i = 0; i < 9; i += 1) {
      b.add(mat.twig, branch(random, [s * (4.75 + i * 0.36), Y + h + 0.05, -11.2 + random() * 0.8], [s * (random() - 0.6) * 1.2, 0.95, 0.3], 1.5 + random() * 0.5, 0.05, 3, 0.8));
    }
    for (let i = 0; i < 2; i += 1) {
      b.add(mat.bark, branch(random, [s * (7.75 - i * 0.2), Y + 0.35 + i * 0.35, -9.5], [-s, 0.25 - i * 0.2, 0], 1.5, 0.045, 3, 0.75, 1));
    }
    // Wandelemente links und rechts
    const flat = new THREE.Group();
    flat.position.set(s * 7.7, Y, -6.3);
    const fb = new Batch();
    fb.add(mat.black, box(2.2, 3.5, 0.3, 0, 1.75, 0)).add(mat.panel, box(1.15, 3.05, 0.05, -s * 0.36, 1.72, 0.18, 0.4));
    fb.add(mat.edge, box(0.012, 3.05, 0.055, -s * 0.36 + 0.58, 1.72, 0.18), box(0.012, 3.05, 0.055, -s * 0.36 - 0.58, 1.72, 0.18));
    const built = fb.build();
    flat.rotation.y = -s * 0.3;
    flat.add(built);
    built.children.forEach((m) => { m.matrixAutoUpdate = true; });
    group.add(flat);

    // Äste an der Bühnenkante
    for (const [x, n] of [[2.9, 5], [7.2, 5]]) {
      for (let i = 0; i < n; i += 1) {
        b.add(mat.bark, branch(random, [s * (x + (i - n / 2) * 0.32), Y, -4.0 - random() * 0.25], [(random() - 0.5) * 0.5, 1, 0], 0.75 + random() * 0.35, 0.02, 2, 0.62, 0.5));
      }
    }
  }

  // Drehscheibe mit Quadern
  b.add(mat.disc, new THREE.CylinderGeometry(2.15, 2.15, 0.1, 72).translate(0, Y + 0.05, -8));
  const top = Y + 0.1;
  b.add(mat.concrete, box(0.95, 0.95, 0.8, 0, top + 0.475, -8.35, 0.6), box(0.85, 0.5, 0.7, -0.98, top + 0.25, -8.15, 0.6), box(0.85, 0.5, 0.7, 0.98, top + 0.25, -8.15, 0.6), box(0.6, 0.55, 0.55, 0.02, top + 0.275, -7.5, 0.6));
  b.add(mat.bark, branch(random, [0.2, top + 0.3, -7.2], [0.9, 0.35, -0.15], 1.05, 0.025, 3, 0.7, 0.9), branch(random, [-0.2, top + 0.25, -7.72], [-1, 0.25, 0], 0.8, 0.02, 3, 0.7, 0.9));

  group.add(quiet.build({ cast: false }), b.build());

  const led = createLed();
  group.add(led.mesh);
  return { group, led };
}

/** Bild neben der laufenden Seite entpacken lassen, sonst stockt beim Wechsel die Kamerafahrt. */
async function loadImage(url) {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  try {
    texture.image = await createImageBitmap(texture.image, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
    texture.flipY = false;
  } catch {
    // Ältere Browser entpacken es beim ersten Zeichnen
  }
  return texture;
}

/** LED-Wand: zeigt das Plakatmotiv, aus der Nähe mit sichtbarem Pixelraster. */
function createLed() {
  const uniforms = { map: { value: null }, crop: { value: new THREE.Vector2(1, 1) }, uOn: { value: 0 }, uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform sampler2D map; uniform float uOn; uniform float uTime; uniform vec2 crop; varying vec2 vUv;
      void main(){
        vec2 px = vec2(460., 246.);
        vec2 g = vUv * px;
        vec3 c = texture2D(map, (vUv - .5) * crop + .5).rgb;
        // Raster nur dort zeigen, wo ein LED-Punkt mehrere Bildpunkte groß ist
        float w = max(fwidth(g.x), fwidth(g.y));
        vec2 d = abs(fract(g) - .5);
        float dots = 1. - smoothstep(.30, .46, max(d.x, d.y));
        c *= mix(1., .35 + .9 * dots, 1. - smoothstep(.12, .34, w));
        // Einschalten: Licht läuft schräg wie der Pinselstrich des Plakats über die Wand
        float sweep = vUv.x * .8 + vUv.y * .2;
        float on = smoothstep(sweep - .06, sweep + .1, uOn * 1.2);
        float head = on * (1. - smoothstep(sweep + .1, sweep + .32, uOn * 1.2));
        c = c * on + vec3(.61, .19, .32) * head * .5;
        c += vec3(.004, .004, .007);
        c *= .8 + .015 * sin(uTime * 1.7);
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const mesh = new THREE.Group();
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(LED.width, LED.height), material);
  screen.position.set(0, LED.y, LED.z);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(LED.width + 0.16, LED.height + 0.16, 0.12), std({ color: '#101013' }));
  frame.position.set(0, LED.y, LED.z - 0.07);
  mesh.add(frame, screen);
  /** Bild formatfüllend zeigen, überstehende Ränder fallen weg. Ohne Bild bleibt die Wand dunkel. */
  let latest = 0;
  const show = async (url) => {
    const call = (latest += 1);
    const next = url ? await loadImage(url).catch(() => null) : null;
    if (call !== latest) return next?.dispose(); // inzwischen wurde ein anderes Motiv gewählt
    if (next) {
      next.colorSpace = THREE.SRGBColorSpace;
      next.anisotropy = 16;
      const ratio = next.image.width / next.image.height / (LED.width / LED.height);
      uniforms.crop.value.set(Math.min(1, 1 / ratio), Math.min(1, ratio));
    }
    uniforms.map.value?.dispose();
    uniforms.map.value?.image.close?.();
    uniforms.map.value = next;
    return undefined;
  };
  return { mesh, uniforms, show };
}
