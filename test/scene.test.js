import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createHall } from '../src/seating.js';
import { Batch, box } from '../src/scene/geometry.js';
import { Seats } from '../src/scene/seats.js';

// Texturen brauchen eine Zeichenfläche aus dem Browser
vi.mock('../src/scene/textures.js', () => ({
  iconTexture: () => null,
  seatBackTexture: () => null,
  labelAtlas: (labels) => ({ texture: null, index: new Map(labels.map((l) => [l, [0, 0]])), scale: [1, 1] }),
}));

describe('Sitze', () => {
  const hall = createHall({ rows: [{ label: 'A', type: 'chair', seats: '1-2' }, { label: 'B', seats: '1-3' }] });
  const booked = new Set(['B-1', 'B-2']);
  const selected = new Set();
  const seats = new Seats(hall);
  seats.statusOf = (id) => (booked.has(id) ? 'booked' : selected.has(id) ? 'selected' : 'free');
  /** Lässt alle Übergänge auslaufen und sagt, ob dabei der Schatten neu gezeichnet werden müsste. */
  const settle = () => {
    seats.tilted = false;
    let moved = false;
    for (let i = 0; i < 200; i += 1) moved = seats.update(0.05) || moved;
    return { moved, tilted: seats.tilted };
  };

  it('erneuert den Schatten nur, wenn eine Sitzfläche klappt', () => {
    seats.refresh();
    expect(settle()).toEqual({ moved: true, tilted: false }); // nur Farbe und Licht
    seats.hover('B-1');
    expect(settle()).toEqual({ moved: true, tilted: false });
    seats.hover('B-3');
    expect(settle()).toEqual({ moved: true, tilted: true });
    seats.hover(null);
    expect(settle()).toEqual({ moved: true, tilted: true });
    selected.add('B-3');
    seats.refresh();
    expect(settle()).toEqual({ moved: true, tilted: true });
    expect(settle()).toEqual({ moved: false, tilted: false });
  });
  it('lässt die festen Stühle der ersten Reihe dabei außen vor', () => {
    selected.add('A-1');
    seats.refresh();
    expect(settle()).toEqual({ moved: true, tilted: false });
  });
});

describe('Batch', () => {
  it('fasst Teile mit und ohne Index zusammen, ohne Eckpunkte zu vervielfachen', () => {
    const material = new THREE.MeshBasicMaterial();
    const loose = box(1, 1, 1).toNonIndexed();
    const [mesh] = new Batch().add(material, box(1, 1, 1), loose).build().children;
    expect(mesh.geometry.attributes.position.count).toBe(24 + 36);
    expect(mesh.geometry.index.count).toBe(36 + 36);
  });
});
