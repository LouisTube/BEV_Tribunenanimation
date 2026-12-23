import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { LED } from './stage.js';

/** Sichtbarer Lichtkegel ohne echte Streuung: weich zum Rand, dünner mit der Entfernung. */
function beam(from, to, color, spread, strength) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(0.1, spread, len, 40, 1, true).translate(0, -len / 2, 0);
  const uniforms = { color: { value: new THREE.Color(color) }, strength: { value: strength }, len: { value: len } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vT; varying float vD; uniform float len;
      void main(){ vT = -position.y / len; vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float strength; varying vec3 vN; varying vec3 vV; varying float vT; varying float vD;
      void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.8); float fall = pow(1. - vT, 1.5) * smoothstep(0., .03, vT) * smoothstep(3., 9., vD);
        gl_FragColor = vec4(color * edge * fall * strength, 1.); }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), b.sub(a).normalize());
  mesh.renderOrder = 5;
  return { mesh, uniforms, rest: mesh.quaternion.clone(), strength };
}

function spot(color, intensity, from, to, angle, { shadow = 0, penumbra = 0.7, distance = 40 } = {}) {
  const l = new THREE.SpotLight(color, intensity, distance, angle, penumbra, 1.6);
  l.position.set(...from);
  l.target.position.set(...to);
  if (shadow) {
    l.castShadow = true;
    l.shadow.mapSize.set(shadow, shadow);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.03;
    l.shadow.radius = 5;
    l.shadow.camera.near = 1;
    l.shadow.camera.far = 30;
  }
  return l;
}

export function createLights() {
  RectAreaLightUniformsLib.init();
  const group = new THREE.Group();
  const add = (l) => {
    group.add(l);
    if (l.target) group.add(l.target);
    return l;
  };

  const base = add(new THREE.HemisphereLight('#c9c6d0', '#54473f', 0.85));

  // Saallicht: warm und gedimmt, damit die freien Sitze die Fläche dominieren
  const hall = add(spot('#ffe2c0', 170, [1.5, 9.4, -1.5], [0, 1.4, 6.5], 0.86, { shadow: 2048 }));
  add(new THREE.PointLight('#ffdcb6', 19, 13, 1.7)).position.set(-5.6, 5.6, 6);
  add(new THREE.PointLight('#ffdcb6', 19, 13, 1.7)).position.set(5.8, 6, 8.5);
  add(new THREE.PointLight('#ffb878', 9, 9, 1.8)).position.set(-1, 6.2, 11.4);

  // Bühnenlicht: vier warme Scheinwerfer als zwei Lichter, dazu Schein der LED-Wand
  const stage = add(spot('#ffe0c0', 150, [3.2, 8, -4.6], [0.4, 0.5, -8.6], 0.66, { shadow: 2048 }));
  const stageShadow = stage.shadow;
  stageShadow.autoUpdate = false; // auf der Bühne bewegt sich nichts, einmal zeichnen genügt
  stageShadow.needsUpdate = true;
  add(spot('#ffd9b4', 100, [-4.6, 8, -4.4], [-1.6, 0.5, -8.8], 0.85));
  const accents = [
    add(spot('#dfe3ff', 150, [-1.5, 8, -3], [-7.4, 2.2, -6.6], 0.42)),
    add(spot('#dfe3ff', 150, [1.5, 8, -3], [7.4, 2.2, -6.6], 0.42)),
    add(spot('#b48ad0', 90, [-6, 7.7, -3], [6.6, 1.6, -10.4], 0.36)),
    add(spot('#b4d98f', 70, [6, 7.7, -3], [-6.6, 1.6, -10.4], 0.36)),
  ];
  const wash = new THREE.RectAreaLight('#e4c9d6', 1.7, LED.width, LED.height);
  wash.position.set(0, LED.y, LED.z + 0.05);
  wash.lookAt(0, LED.y, 0);
  add(wash);

  // Lichtkegel in den Farben des Logos
  const beams = [
    beam([-6, 7.75, -2.7], [-3.4, 0.55, -8.6], '#9b3f9c', 1.6, 0.21),
    beam([6, 7.75, -2.7], [3.4, 0.55, -8.6], '#9b3f9c', 1.6, 0.21),
    beam([-3, 7.75, -2.7], [-6.4, 1.9, -10.4], '#85b762', 1.4, 0.15),
    beam([3, 7.75, -2.7], [6.4, 1.9, -10.4], '#85b762', 1.4, 0.15),
  ];
  const cones = new THREE.Group();
  cones.add(...beams.map((b) => b.mesh));
  group.add(cones);

  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  return {
    group,
    stageShadow,
    /** Einfache Beleuchtung für schwache Geräte: Jedes Licht und jeder Schatten kostet an jedem Bildpunkt Zeit. */
    setSimple(on) {
      for (const l of [...accents, wash]) l.visible = !on;
      for (const l of [hall, stage]) l.castShadow = !on;
      base.intensity = on ? 1 : 0.85;
    },
    update(time) {
      beams.forEach((b, i) => {
        e.set(Math.sin(time * 0.17 + i * 1.9) * 0.05, 0, Math.cos(time * 0.13 + i * 2.3) * 0.07);
        b.mesh.quaternion.copy(b.rest).multiply(q.setFromEuler(e));
      });
    },
    setLed(on) {
      wash.intensity = 1.7 * on;
      beams.forEach((b) => { b.uniforms.strength.value = b.strength * on; });
    },
  };
}
