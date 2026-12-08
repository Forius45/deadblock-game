import { BLOCK_INFO } from './constants.js';
import { DataTexture, Group, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, NearestFilter } from 'three';
import { boxModel } from './model-geometry.js';

const radius = 0.29;
const height = 1.78;
const floorClearance = 0.001;

// Return the highest solid surface intersecting the player's volume.
export function obstacleTop(world, x, y, z) {
  let top = -Infinity;
  for (let bx = Math.floor(x - radius); bx <= Math.floor(x + radius); bx++) {
    for (let bz = Math.floor(z - radius); bz <= Math.floor(z + radius); bz++) {
      for (let by = Math.floor(y) - 1; by <= Math.floor(y + height); by++) {
        const info = BLOCK_INFO[world.getBlock(bx, by, bz)];
        if (!info?.solid) continue;
        let surface = by + 1;
        if (info.stair && (info.stair > 0 ? x + radius < bx + 0.5 : x - radius >= bx + 0.5)) {
          surface -= 0.5;
        } else if (info.isBed) {
          surface = by + 0.56;
        } else if (info.wreckHeight) {
          surface = by + info.wreckHeight;
        }
        if (surface > y) top = Math.max(top, surface);
      }
    }
  }
  return top;
}

export function walkAxis(world, player, axis, delta, blockedByCar) {
  if (!delta) return;
  const steps = Math.max(1, Math.ceil(Math.abs(delta) / 0.14));
  const stepDelta = delta / steps;
  for (let s = 0; s < steps; s++) {
    const x = player.pos.x + (axis === 'x' ? stepDelta : 0);
    const z = player.pos.z + (axis === 'z' ? stepDelta : 0);
    const y = player.pos.y;
    const hitCar = blockedByCar(x, y, z);
    if (hitCar) {
      const currentCar = blockedByCar(player.pos.x, y, player.pos.z);
      if (currentCar !== hitCar || !hitCar || typeof hitCar !== 'object' ||
          (x - hitCar.x) ** 2 + (z - hitCar.z) ** 2 <= (player.pos.x - hitCar.x) ** 2 + (player.pos.z - hitCar.z) ** 2) {
        return;
      }
    }
    const top = obstacleTop(world, x, y, z);
    if (top === -Infinity) {
      player.pos[axis] += stepDelta;
      continue;
    }
    if (player.onGround && top - y <= 0.5 + floorClearance && obstacleTop(world, x, top + floorClearance, z) === -Infinity) {
      player.pos[axis] += stepDelta;
      player.pos.y = top + floorClearance;
    } else {
      return;
    }
  }
}

export function movePlayerVertical(world, player, dt, vehicleAt) {
  const { pos, vel } = player;
  const nextY = pos.y + vel.y * dt;
  const descending = vel.y < 0;
  // Detect the floor through the clearance left by the last landing, even at high refresh rates.
  const checkY = descending ? nextY - floorClearance : nextY;
  const floor = obstacleTop(world, pos.x, checkY, pos.z);
  const car = vehicleAt(pos.x, checkY, pos.z);
  if (floor === -Infinity && !car) {
    pos.y = nextY;
    player.onGround = false;
    return 0;
  }

  const impact = descending ? -vel.y : 0;
  if (descending) {
    pos.y = Math.max(floor, car ? car.y + 1.74 : -Infinity) + floorClearance;
    player.onGround = true;
  }
  vel.y = 0;
  return impact;
}

export const FACE_PRESETS = [
  { id: 0, name: 'Выживший', skin: 0xd4a482, hair: 0x453528, coat: 0x566c54, eyes: 0x2f3b44, style: 'classic' },
  { id: 1, name: 'Бородач', skin: 0xb68462, hair: 0x262320, coat: 0x526474, eyes: 0x2b241e, style: 'beard' },
  { id: 2, name: 'Рыжая', skin: 0xe6b898, hair: 0x9b4d2e, coat: 0x8a6d56, eyes: 0x3b6e49, style: 'ponytail' },
  { id: 3, name: 'В очках', skin: 0xc99c7c, hair: 0x302b28, coat: 0x4b5c6b, eyes: 0x2a4f70, style: 'glasses' },
  { id: 4, name: 'Ветеран', skin: 0xc59272, hair: 0x362f2b, coat: 0x3f4448, eyes: 0x2e2a28, style: 'bandana', accent: 0xa8322c },
  { id: 5, name: 'В кепке', skin: 0xdcb08e, hair: 0xc59a4e, coat: 0x445972, eyes: 0x395c78, style: 'cap', accent: 0x3d5c41 },
];

const avatarMaterial = new MeshLambertMaterial({ vertexColors: true });
const bodies = [];
const propGeos = new Map();
const bagGeos = new Map();

// Neutral woven canvas modulates the vertex dye on each backpack style.
function canvasWeave() {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const raised = (x + (y >> 1)) % 4 < 2;
      const value = (raised ? 236 : 202) + ((x * 19 ^ y * 31) & 15);
      data.set([value, value, value, 255], (y * size + x) * 4);
    }
  }
  const map = new DataTexture(data, size, size);
  map.magFilter = NearestFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

const bagMaterial = new MeshLambertMaterial({ vertexColors: true, map: canvasWeave() });

function shadeHex(hex, factor) {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 255) * factor)));
  return (r << 16) | (g << 8) | b;
}

function hexCss(hex) {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export function renderFacePortrait(canvas, faceIndex) {
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const look = FACE_PRESETS[faceIndex] || FACE_PRESETS[0];
  const w = canvas.width;
  const h = canvas.height;
  const u = w / 16;

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#221f1c';
  ctx.fillRect(0, 0, w, h);

  // Shoulders / jacket collar
  ctx.fillStyle = hexCss(look.coat);
  ctx.fillRect(2 * u, 12.5 * u, 12 * u, 3.5 * u);
  ctx.fillStyle = hexCss(shadeHex(look.skin, 0.9));
  ctx.fillRect(6.5 * u, 11.5 * u, 3 * u, 2 * u);

  // Ponytail behind head
  if (look.style === 'ponytail') {
    ctx.fillStyle = hexCss(shadeHex(look.hair, 0.88));
    ctx.fillRect(11.5 * u, 5 * u, 2.5 * u, 6.5 * u);
  }

  // Ears & head
  ctx.fillStyle = hexCss(shadeHex(look.skin, 0.92));
  ctx.fillRect(2.5 * u, 6.2 * u, 1.2 * u, 2.5 * u);
  ctx.fillRect(12.3 * u, 6.2 * u, 1.2 * u, 2.5 * u);
  ctx.fillStyle = hexCss(look.skin);
  ctx.fillRect(3.5 * u, 3.2 * u, 9 * u, 8.8 * u);

  // Hair / Cap / Bandana
  if (look.style === 'cap') {
    ctx.fillStyle = hexCss(look.hair);
    ctx.fillRect(3.2 * u, 4.8 * u, 1.2 * u, 2.2 * u);
    ctx.fillRect(11.6 * u, 4.8 * u, 1.2 * u, 2.2 * u);
    ctx.fillStyle = hexCss(look.accent);
    ctx.fillRect(3 * u, 1.8 * u, 10 * u, 3.4 * u);
    ctx.fillStyle = hexCss(shadeHex(look.accent, 0.78));
    ctx.fillRect(2.2 * u, 4.4 * u, 11.6 * u, 1.2 * u);
  } else {
    ctx.fillStyle = hexCss(look.hair);
    ctx.fillRect(3.2 * u, 2.0 * u, 9.6 * u, 2.6 * u);
    ctx.fillRect(3.2 * u, 3.4 * u, 1.2 * u, 3.4 * u);
    ctx.fillRect(11.6 * u, 3.4 * u, 1.2 * u, 3.4 * u);
    if (look.style === 'ponytail') {
      ctx.fillRect(3.2 * u, 3.4 * u, 2.0 * u, 1.8 * u);
      ctx.fillRect(10.8 * u, 3.4 * u, 2.0 * u, 1.8 * u);
    }
    if (look.style === 'bandana') {
      ctx.fillStyle = hexCss(look.accent);
      ctx.fillRect(3.2 * u, 3.8 * u, 9.6 * u, 1.5 * u);
      ctx.fillRect(12.2 * u, 4.6 * u, 1.6 * u, 2.8 * u);
    }
  }

  // Eyebrows
  ctx.fillStyle = hexCss(shadeHex(look.hair, 0.82));
  ctx.fillRect(4.8 * u, 5.7 * u, 2.3 * u, 0.7 * u);
  ctx.fillRect(8.9 * u, 5.7 * u, 2.3 * u, 0.7 * u);

  // Eyes (whites + iris)
  ctx.fillStyle = '#ece8df';
  ctx.fillRect(5.0 * u, 6.7 * u, 2.0 * u, 1.3 * u);
  ctx.fillRect(9.0 * u, 6.7 * u, 2.0 * u, 1.3 * u);
  ctx.fillStyle = hexCss(look.eyes);
  ctx.fillRect(5.7 * u, 6.8 * u, 1.1 * u, 1.2 * u);
  ctx.fillRect(9.3 * u, 6.8 * u, 1.1 * u, 1.2 * u);

  // Glasses frames
  if (look.style === 'glasses') {
    ctx.strokeStyle = '#1e2226';
    ctx.lineWidth = Math.max(1.5, u * 0.55);
    ctx.strokeRect(4.5 * u, 6.3 * u, 2.9 * u, 2.1 * u);
    ctx.strokeRect(8.6 * u, 6.3 * u, 2.9 * u, 2.1 * u);
    ctx.fillStyle = '#1e2226';
    ctx.fillRect(7.4 * u, 7.0 * u, 1.2 * u, 0.5 * u);
  }

  // Scar across cheek
  if (look.style === 'bandana') {
    ctx.fillStyle = '#8b4642';
    ctx.fillRect(9.8 * u, 8.2 * u, 0.7 * u, 0.7 * u);
    ctx.fillRect(10.3 * u, 8.8 * u, 0.7 * u, 0.7 * u);
    ctx.fillRect(10.8 * u, 9.4 * u, 0.7 * u, 0.7 * u);
  }

  // Nose & mouth / beard
  ctx.fillStyle = hexCss(shadeHex(look.skin, 0.84));
  ctx.fillRect(7.4 * u, 7.9 * u, 1.2 * u, 1.3 * u);

  if (look.style === 'beard') {
    ctx.fillStyle = hexCss(look.hair);
    ctx.fillRect(3.6 * u, 9.2 * u, 8.8 * u, 3.0 * u);
    ctx.fillRect(5.8 * u, 9.0 * u, 4.4 * u, 0.9 * u);
    ctx.fillStyle = hexCss(shadeHex(look.skin, 0.72));
    ctx.fillRect(6.8 * u, 10.1 * u, 2.4 * u, 0.6 * u);
  } else {
    ctx.fillStyle = hexCss(shadeHex(look.skin, 0.66));
    ctx.fillRect(6.5 * u, 10.1 * u, 3.0 * u, 0.7 * u);
  }
}

export function createAvatar() {
  const group = new Group();
  const torso = new Mesh(undefined, avatarMaterial);
  group.add(torso);
  const legs = [];
  const shins = [];
  const arms = [];
  for (const side of [-1, 1]) {
    for (const [limbs, x, y] of [
      [legs, 0.135, 0.77],
      [arms, 0.35, 1.24],
    ]) {
      const limb = new Mesh(undefined, avatarMaterial);
      limb.position.set(x * side, y, 0);
      limbs.push(limb);
      group.add(limb);
    }
  }
  for (const leg of legs) {
    const shin = new Mesh(undefined, avatarMaterial);
    shin.position.y = -0.37;
    leg.add(shin);
    shins.push(shin);
  }

  // Simple 3rd-person held item indicator attached to the right arm
  const heldProp = new Mesh(undefined, avatarMaterial);
  heldProp.position.set(0, -0.44, -0.18);
  heldProp.visible = false;
  arms[1].add(heldProp);
  let hasHeldItem = false;
  let isSeated = false;

  // Dynamic 3rd-person equipped backpack on the survivor's back!
  const bagMesh = new Mesh(undefined, bagMaterial);
  bagMesh.visible = false;
  group.add(bagMesh);

  group.setBackpack = (bagId) => {
    if (!bagId) {
      bagMesh.visible = false;
      return;
    }
    if (!bagGeos.has(bagId)) {
      const color = bagId === 'school_bag' ? 0x3f6587 : bagId === 'hiking_bag' ? 0x9c4c34 : 0x4a5e3f;
      const w = bagId === 'military_bag' ? 0.48 : bagId === 'hiking_bag' ? 0.44 : 0.38;
      const h = bagId === 'military_bag' ? 0.56 : bagId === 'hiking_bag' ? 0.50 : 0.42;
      const d = bagId === 'military_bag' ? 0.24 : bagId === 'hiking_bag' ? 0.20 : 0.16;
      const parts = [
        [0, 1.08, 0.22 + d * 0.2, w, h, d, color],
        [0, 0.96, 0.22 + d * 0.72, w * 0.78, h * 0.42, 0.08, shadeHex(color, 1.15)],
        [0, 1.08 + h * 0.42, 0.22 + d * 0.2, w + 0.02, 0.07, d + 0.02, 0x2b2f2c],
        [-w * 0.32, 1.36, 0.01, 0.053, 0.07, 0.43, 0x333937],
        [w * 0.32, 1.36, 0.01, 0.053, 0.07, 0.43, 0x333937],
        [-w * 0.32, 1.19, -0.158, 0.048, 0.29, 0.03, 0x333937],
        [w * 0.32, 1.19, -0.158, 0.048, 0.29, 0.03, 0x333937],
        [0, 0.99, 0.28 + d * 0.73, w * 0.65, 0.022, 0.016, 0xa2a28d],
      ];
      if (bagId === 'hiking_bag') {
        // A rolled sleeping mat and two webbing loops change the scout's silhouette.
        parts.push([0, 1.39, 0.29, w + 0.14, 0.12, 0.15, 0x7d8261],
          [0, 1.39, 0.29, w + 0.13, 0.15, 0.11, 0x737856]);
        for (const side of [-1, 1]) {
          parts.push([side * 0.16, 1.39, 0.29, 0.035, 0.154, 0.154, 0x494639]);
        }
      } else if (bagId === 'military_bag') {
        for (const side of [-1, 1]) {
          parts.push([side * w * 0.49, 1.02, 0.265, 0.095, 0.22, 0.14, shadeHex(color, 0.86)],
            [side * w * 0.49, 1.105, 0.27, 0.106, 0.054, 0.16, color]);
        }
      }
      bagGeos.set(bagId, boxModel(parts));
    }
    bagMesh.geometry = bagGeos.get(bagId);
    bagMesh.visible = true;
  };

  group.setHeldItem = (item) => {
    if (!item) {
      hasHeldItem = false;
      heldProp.visible = false;
      return;
    }
    hasHeldItem = true;
    const kind = item.type === 'gun' ? item.id : item.type === 'melee' ? 'melee' : 'block';
    if (!propGeos.has(kind)) {
      if (kind === 'pistol' || kind === 'revolver') {
        propGeos.set(kind, boxModel([
          [0, 0.02, -0.12, 0.07, 0.08, 0.28, 0x3b414a],
          [0, -0.05, -0.02, 0.06, 0.14, 0.08, 0x22252a],
        ]));
      } else if (kind === 'shotgun' || kind === 'rifle' || kind === 'carbine') {
        propGeos.set(kind, boxModel([
          [0, 0.02, -0.22, 0.075, 0.09, 0.62, 0x343a42],
          [0, -0.02, 0.06, 0.07, 0.10, 0.24, 0x7c4c26],
        ]));
      } else if (kind === 'melee') {
        propGeos.set(kind, boxModel([
          [0, 0.16, -0.04, 0.05, 0.48, 0.05, 0x855329],
          [0, 0.36, -0.09, 0.07, 0.14, 0.16, 0xc8cfd6],
        ]));
      } else {
        propGeos.set(kind, boxModel([
          [0, 0.0, -0.06, 0.18, 0.18, 0.18, 0x9b7a52],
        ]));
      }
    }
    heldProp.geometry = propGeos.get(kind);
    heldProp.visible = !isSeated;
  };

  group.setFace = (index) => {
    const safeIdx = Number.isInteger(index) && index >= 0 && index < FACE_PRESETS.length ? index : 0;
    const look = FACE_PRESETS[safeIdx];
    const { skin, hair, coat, eyes, style, accent } = look;
    if (!bodies[safeIdx]) {
      const skinDark = shadeHex(skin, 0.84);
      const lipColor = shadeHex(skin, 0.68);
      const browColor = shadeHex(hair, 0.82);
      const parts = [
        // Head & ears
        [0, 1.53, 0, 0.43, 0.39, 0.40, skin],
        [0, 1.36, -0.014, 0.35, 0.10, 0.34, skin],
        [0, 1.30, 0.01, 0.18, 0.11, 0.19, skinDark],
        [-0.225, 1.50, 0.01, 0.04, 0.11, 0.09, skinDark],
        [0.225, 1.50, 0.01, 0.04, 0.11, 0.09, skinDark],
        // Torso & belt (backpack rendered separately when equipped!)
        [0, 1.12, 0, 0.55, 0.33, 0.31, coat],
        [0, 0.92, 0.014, 0.48, 0.21, 0.287, shadeHex(coat, 0.94)],
        [0, 0.765, 0.007, 0.47, 0.14, 0.29, 0x39454b],
        [0, 0.83, -0.003, 0.49, 0.044, 0.318, 0x3b352c],
        [0, 0.831, -0.171, 0.074, 0.053, 0.022, 0x918672],
        [0, 1.279, 0, 0.27, 0.052, 0.32, shadeHex(coat, 0.76)],
        [0, 1.074, -0.161, 0.018, 0.388, 0.022, shadeHex(coat, 0.63)],
        [-0.148, 1.153, -0.161, 0.14, 0.10, 0.025, shadeHex(coat, 1.16)],
        [0.143, 1.139, -0.164, 0.095, 0.043, 0.019, accent ?? shadeHex(coat, 1.25)],
        [-0.16, 0.976, -0.155, 0.12, 0.025, 0.025, shadeHex(coat, 0.72)],
        [0.16, 0.976, -0.155, 0.12, 0.025, 0.025, shadeHex(coat, 0.72)],
        // Nose & mouth
        [0, 1.45, -0.21, 0.075, 0.06, 0.04, skinDark],
        [0, 1.375, -0.208, 0.13, 0.032, 0.02, lipColor],
      ];

      // Eyes (whites + colored pupils) & eyebrows
      for (const side of [-1, 1]) {
        parts.push(
          [side * 0.105, 1.525, -0.206, 0.09, 0.052, 0.016, 0xeae5db],
          [side * 0.098, 1.525, -0.211, 0.048, 0.046, 0.014, eyes],
          [side * 0.105, 1.575, -0.209, 0.10, 0.026, 0.02, browColor]
        );
      }

      // Hair / headgear / facial features per preset
      if (style === 'cap') {
        parts.push(
          [0, 1.72, 0.0, 0.46, 0.15, 0.45, accent],
          [0, 1.66, -0.26, 0.44, 0.04, 0.18, shadeHex(accent, 0.8)],
          [0, 1.56, 0.18, 0.44, 0.24, 0.10, hair]
        );
      } else {
        parts.push(
          [0, 1.73, 0.01, 0.45, 0.13, 0.44, hair],
          [0, 1.57, 0.175, 0.45, 0.30, 0.11, hair]
        );
        for (const side of [-1, 1]) {
          parts.push([side * 0.21, 1.61, 0.02, 0.05, 0.19, 0.34, hair]);
        }
      }

      if (style === 'beard') {
        parts.push(
          [0, 1.34, -0.175, 0.41, 0.13, 0.12, hair],
          [0, 1.40, -0.212, 0.22, 0.038, 0.03, hair]
        );
      } else if (style === 'ponytail') {
        parts.push(
          [0, 1.45, 0.25, 0.24, 0.36, 0.12, hair],
          [0, 1.62, 0.23, 0.14, 0.06, 0.08, 0x8f342c]
        );
      } else if (style === 'glasses') {
        for (const side of [-1, 1]) {
          parts.push(
            [side * 0.105, 1.565, -0.218, 0.13, 0.02, 0.02, 0x1d2024],
            [side * 0.105, 1.485, -0.218, 0.13, 0.02, 0.02, 0x1d2024],
            [side * 0.165, 1.525, -0.218, 0.02, 0.09, 0.02, 0x1d2024],
            [side * 0.045, 1.525, -0.218, 0.02, 0.09, 0.02, 0x1d2024]
          );
        }
        parts.push([0, 1.53, -0.218, 0.08, 0.02, 0.02, 0x1d2024]);
      } else if (style === 'bandana') {
        parts.push(
          [0, 1.64, 0.0, 0.46, 0.085, 0.44, accent],
          [0.10, 1.54, 0.23, 0.09, 0.20, 0.05, accent],
          // Cheek scar
          [-0.12, 1.44, -0.212, 0.03, 0.09, 0.015, 0x8c4440]
        );
      }

      bodies[safeIdx] = {
        torso: boxModel(parts),
        leg: boxModel([
          [0, -0.192, 0, 0.228, 0.39, 0.255, 0x39454b],
          [0, -0.14, -0.13, 0.151, 0.13, 0.027, 0x465356],
        ]),
        shin: boxModel([
          [0, -0.117, 0.014, 0.205, 0.263, 0.218, 0x323d44],
          [0, -0.237, 0.014, 0.212, 0.115, 0.224, 0x3c3933],
          [0, -0.315, -0.045, 0.225, 0.105, 0.332, 0x3c3933],
          [0, -0.365, -0.046, 0.238, 0.041, 0.346, 0x252928],
          [0, -0.283, -0.125, 0.115, 0.016, 0.096, 0x88816d],
        ]),
        arm: boxModel([
          [0, -0.09, 0, 0.177, 0.26, 0.22, coat],
          [0, -0.24, 0.012, 0.147, 0.184, 0.19, shadeHex(coat, 0.94)],
          [0, -0.325, 0.006, 0.158, 0.06, 0.20, shadeHex(coat, 0.76)],
          [0, -0.406, -0.014, 0.133, 0.132, 0.152, skin],
          [0.049, -0.385, -0.068, 0.062, 0.072, 0.063, skinDark],
        ]),
      };
    }
    torso.geometry = bodies[safeIdx].torso;
    for (const leg of legs) leg.geometry = bodies[safeIdx].leg;
    for (const shin of shins) shin.geometry = bodies[safeIdx].shin;
    for (const arm of arms) arm.geometry = bodies[safeIdx].arm;
  };

  group.pose = (phase, seated, swing, walkWeight = 1) => {
    isSeated = Boolean(seated);
    const gait = isSeated ? 0 : walkWeight;
    const sway = Math.sin(phase) * gait;
    torso.rotation.y = sway * 0.075;
    torso.position.y = Math.sin(phase) ** 2 * gait * 0.022;
    bagMesh.rotation.y = torso.rotation.y;
    bagMesh.rotation.z = Math.sin(2 * phase) * gait * 0.014;
    bagMesh.position.y = torso.position.y - 0.009 * sway * sway;
    for (let i = 0; i < 2; i++) {
      const stride = Math.sin(phase) * (i ? 0.62 : -0.62) * walkWeight;
      legs[i].rotation.x = isSeated ? 1.4 : stride;
      shins[i].rotation.x = isSeated ? -1.32 : -Math.max(0, -stride) * 0.9;
      arms[i].rotation.x = isSeated ? 0.85 : -stride + (i ? swing * 0.9 : 0);
      arms[i].position.y = 1.24 + torso.position.y;
      arms[i].position.z = (i ? -0.35 : 0.35) * Math.sin(torso.rotation.y);
    }
    heldProp.visible = hasHeldItem && !isSeated;
  };
  group.setFace(0);
  group.visible = false;
  return group;
}
