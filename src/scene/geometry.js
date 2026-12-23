import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Quader mit runden Kanten und genug Unterteilung, um ihn anschließend zu verformen. */
export function softBox(w, h, d, radius, [sx, sy, sz] = [8, 8, 3], deform) {
  let geo = new THREE.BoxGeometry(w, h, d, sx, sy, sz);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo, 1e-5);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const hx = w / 2 - radius;
  const hy = h / 2 - radius;
  const hz = Math.max(0, d / 2 - radius);
  // Unterteilungen zu den Kanten hin verdichten, damit die Rundung glatt wird
  const spread = (value, size, half, segments) => {
    const corner = segments >= 7 ? 3 : 1;
    if (segments < 3) return value;
    const i = Math.round((value / size + 0.5) * segments);
    const k = Math.min(i, segments - i);
    const sign = i * 2 < segments ? -1 : 1;
    const r = size / 2 - half;
    if (k <= corner) return sign * (half + r * Math.tan((Math.PI / 4) * (1 - k / corner)));
    return THREE.MathUtils.lerp(-half, half, (i - corner) / (segments - 2 * corner));
  };
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    v.set(spread(v.x, w, hx, sx), spread(v.y, h, hy, sy), spread(v.z, d, hz, sz));
    inner.set(THREE.MathUtils.clamp(v.x, -hx, hx), THREE.MathUtils.clamp(v.y, -hy, hy), THREE.MathUtils.clamp(v.z, -hz, hz));
    v.sub(inner);
    if (v.lengthSq() > 0) v.setLength(Math.min(radius, d / 2));
    v.add(inner);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 1) {
    uv[i * 2] = p.getX(i) / w + 0.5;
    uv[i * 2 + 1] = p.getY(i) / h + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (deform) {
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i);
      deform(v);
      p.setXYZ(i, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Quader mit Textur im Metermaß: gleiche Körnung, egal wie groß das Bauteil ist. */
export function box(w, h, d, x = 0, y = 0, z = 0, texel = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i += 1) {
    const [su, sv] = size[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * su * texel, uv.getY(i) * sv * texel);
  }
  return g.translate(x, y, z);
}

/** Rundstab zwischen zwei Punkten. */
export function rod(a, b, radius, radial = 6, endRadius = radius) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const dir = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(endRadius, radius, dir.length(), radial, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

/** Sich verjüngender Schlauch entlang einer Punktfolge, für Äste. */
function taperedTube(points, radii, radial = 5) {
  const position = [];
  const index = [];
  const uv = [];
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();
  const ref = new THREE.Vector3(0.31, 0.17, 0.93).normalize();
  points.forEach((p, i) => {
    t.copy(points[Math.min(i + 1, points.length - 1)]).sub(points[Math.max(i - 1, 0)]).normalize();
    n.crossVectors(t, ref).normalize();
    b.crossVectors(t, n);
    for (let k = 0; k < radial; k += 1) {
      const a = (k / radial) * Math.PI * 2;
      const c = Math.cos(a) * radii[i];
      const s = Math.sin(a) * radii[i];
      position.push(p.x + n.x * c + b.x * s, p.y + n.y * c + b.y * s, p.z + n.z * c + b.z * s);
      uv.push(k / radial, i);
      if (i < points.length - 1) {
        const q = i * radial + k;
        const r = i * radial + ((k + 1) % radial);
        index.push(q, r, q + radial, r, r + radial, q + radial);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Verzweigter kahler Ast. `spread` 0 bis 1 steuert, wie wild er wächst. */
export function branch(random, origin, direction, length, radius, depth = 4, spread = 0.7, flat = 0) {
  const out = [];
  const grow = (from, dir, len, rad, level) => {
    const steps = 5;
    const pts = [from.clone()];
    const radii = [rad];
    const d = dir.clone();
    const p = from.clone();
    for (let i = 1; i <= steps; i += 1) {
      d.x += (random() - 0.5) * spread * 0.75;
      d.y += (random() - 0.42) * spread * 0.55;
      d.z += (random() - 0.5) * spread * 0.75 * (1 - flat);
      d.normalize();
      p.addScaledVector(d, len / steps);
      pts.push(p.clone());
      radii.push(rad * (1 - 0.55 * (i / steps)));
      if (level > 0 && i > 1 && random() < 0.62) {
        const side = d.clone();
        side.x += (random() - 0.5) * 2.1;
        side.y += (random() - 0.3) * 1.3;
        side.z += (random() - 0.5) * 2.1 * (1 - flat);
        grow(p.clone(), side.normalize(), len * (0.45 + random() * 0.3), radii[i] * 0.72, level - 1);
      }
    }
    out.push(taperedTube(pts, radii, level > 1 ? 6 : 4));
  };
  grow(new THREE.Vector3(...origin), new THREE.Vector3(...direction).normalize(), length, radius, depth);
  return out;
}

/** Sammelt Teile je Material und fasst sie zu wenigen Zeichenaufrufen zusammen. */
export class Batch {
  constructor() {
    this.parts = new Map();
  }

  add(material, ...geometries) {
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(...geometries.flat());
    return this;
  }

  build({ cast = true, receive = true } = {}) {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      // Gemeinsame Eckpunkte bleiben gemeinsam. Extrudierte Körper haben keinen Index und bekommen einen fortlaufenden.
      for (const g of list) if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = cast && !material.userData.noShadow;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }
}
