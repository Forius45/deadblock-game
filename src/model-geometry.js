import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
