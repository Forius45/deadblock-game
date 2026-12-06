import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import packedModels from './urban-models.json' with { type: 'json' };

export function painted(geometry, color, x, y, z) {
  const tint = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const colors = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let i = 0; i < count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
  geometry.setAttribute('color', colors);
  return geometry.translate(x, y, z);
}

export function boxModel(parts) {
  const boxes = parts.map(([x, y, z, w, h, d, color]) =>
    painted(new THREE.BoxGeometry(w, h, d), color, x, y, z)
  );
  const merged = mergeGeometries(boxes);
  boxes.forEach((box) => box.dispose());
  return merged;
}

function decode(text) {
  return Uint8Array.from(atob(text), byte => byte.charCodeAt(0));
}

function srgbByteToLinear(byte) {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export const urbanModels = Object.fromEntries(Object.entries(packedModels).map(([name, model]) => [
  name,
  {
    p: Float32Array.from(new Int16Array(decode(model.p).buffer), value => value / 10000),
    n: Float32Array.from(new Int16Array(decode(model.n).buffer), value => value / 32767),
    c: Float32Array.from(decode(model.c), srgbByteToLinear),
    i: new Uint16Array(decode(model.i).buffer),
  },
]));

export function geometryFromModel({ p, n, c, i }, tintHex = null) {
  const geometry = new THREE.BufferGeometry();
  let colors = c;
  if (tintHex !== null) {
    const tint = new THREE.Color(tintHex);
    colors = new Float32Array(c.length);
    for (let k = 0; k < c.length; k += 3) {
      colors[k] = c[k] * tint.r;
      colors[k + 1] = c[k + 1] * tint.g;
      colors[k + 2] = c[k + 2] * tint.b;
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.Uint16BufferAttribute(i, 1));
  return geometry;
}

export function mergeModelGeometries(geometries) {
  const merged = mergeGeometries(geometries);
  for (const g of geometries) g.dispose();
  return merged;
}
