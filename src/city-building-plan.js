import { BLOCK } from './constants.js';

const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function lotRectangle(bounds, isAvailable, belongsToLot, minWidth = 5, minDepth = 5) {
  const [x0, z0, x1, z1] = bounds;
  const width = x1 - x0;
  if (width < minWidth || z1 - z0 < minDepth) return null;
  let best = null;
  const heights = new Uint16Array(width);
  // A histogram of consecutive usable rows yields the largest rectangular part of each lot.
  for (let z = z0; z < z1; z++) {
    for (let i = 0; i < width; i++) {
      const x = x0 + i;
      heights[i] = isAvailable(x, z) && belongsToLot(x, z) ? heights[i] + 1 : 0;
    }
    const columns = [];
    for (let i = 0; i <= width; i++) {
      const height = i < width ? heights[i] : 0;
      let start = i;
      while (columns.length && columns.at(-1).height > height) {
        const column = columns.pop();
        const length = i - column.start;
        const depth = column.height;
        start = column.start;
        if (length < minWidth || depth < minDepth) continue;
        const score = length * depth + Math.min(length, depth);
        if (!best || score > best.score) best = {
          x0: x0 + start, z0: z - depth + 1, x1: x0 + i - 1, z1: z, score,
        };
      }
      if (!columns.length || columns.at(-1).height < height) columns.push({ start, height });
    }
  }
  return best;
}

export function buildingFacades(rect) {
  const { x0, z0, x1, z1 } = rect;
  return [
    { dx: 0, dz: -1, start: x0 + 1, end: x1 - 1, at: x => [x, z0] },
    { dx: 1, dz: 0, start: z0 + 1, end: z1 - 1, at: z => [x1, z] },
    { dx: 0, dz: 1, start: x0 + 1, end: x1 - 1, at: x => [x, z1] },
    { dx: -1, dz: 0, start: z0 + 1, end: z1 - 1, at: z => [x0, z] },
  ];
}

const itemGroups = {
  bedroom: [BLOCK.CHEST, BLOCK.CHAIR, BLOCK.DINING_TABLE],
  studio: [BLOCK.SOFA, BLOCK.DINING_TABLE, BLOCK.CHAIR, BLOCK.CHEST, BLOCK.SHELF],
  living: [BLOCK.SOFA, BLOCK.DINING_TABLE, BLOCK.CHAIR, BLOCK.CHAIR, BLOCK.SHELF],
  work: [BLOCK.DINING_TABLE, BLOCK.CHAIR, BLOCK.SHELF, BLOCK.CHEST],
  shop: [BLOCK.SHOP_COUNTER, BLOCK.SHELF, BLOCK.SHELF, BLOCK.DINING_TABLE, BLOCK.CHEST],
};

function roomPieces(kind, room, place, entryX, entryZ) {
  const { x0, z0, x1, z1 } = room;
  if (kind === 'bedroom' || kind === 'studio') {
    // Beds stay at a wall and away from the door, in whichever orientation fits the room.
    const beds = [];
    for (const x of [x1, x0]) for (let z = z0; z < z1; z++) {
      beds.push([[x, z, BLOCK.BED_HEAD_Z], [x, z + 1, BLOCK.BED_FOOT_Z]]);
    }
    for (const z of [z1, z0]) for (let x = x0; x < x1; x++) {
      beds.push([[x, z, BLOCK.BED_HEAD_X], [x + 1, z, BLOCK.BED_FOOT_X]]);
    }
    const distance = ([[x, z]]) => Math.abs(x - entryX) + Math.abs(z - entryZ);
    beds.sort((a, b) => distance(b) - distance(a));
    beds.some(place);
  }

  const choices = itemGroups[kind];
  const points = [];
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const wallDistance = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    points.push({ x, z, wallDistance });
  }
  const alongX = x1 - x0 > z1 - z0;
  const start = alongX ? x0 : z0, end = alongX ? x1 : z1;
  const entryAlong = alongX ? entryX : entryZ;
  const nearStart = Math.abs(entryAlong - start) <= Math.abs(entryAlong - end);
  const target = Math.min(choices.length, Math.max(1, Math.floor(points.length / 3)));
  let table = null;
  let count = 0;
  for (const block of choices) {
    const fraction = 0.14 + count * 0.72 / Math.max(1, target - 1);
    const anchor = start + (end - start) * (nearStart ? fraction : 1 - fraction);
    const score = ({ x, z, wallDistance }) => block === BLOCK.CHAIR && table
      ? Math.abs(x - table.x) + Math.abs(z - table.z)
      : Math.abs((alongX ? x : z) - anchor) + wallDistance;
    points.sort((a, b) => score(a) - score(b));
    const point = points.find(({ x, z }) => place([[x, z, block]]));
    if (point) {
      if (block === BLOCK.DINING_TABLE) table = point;
      if (++count >= target) break;
    }
  }
}

// Plan within the building coordinate system so floors never change at chunk edges.
export function makeFloorPlan(building, level) {
  const { x0, z0, x1, z1, entry, stair } = building;
  const inside = (x, z) => x > x0 && x < x1 && z > z0 && z < z1;
  const sizeX = x1 - x0 - 1;
  const sizeZ = z1 - z0 - 1;
  const ix0 = x0 + 1, iz0 = z0 + 1, ix1 = x1 - 1, iz1 = z1 - 1;
  const index = (x, z) => (z - iz0) * sizeX + x - ix0;
  const blocks = new Map();
  const reserved = new Set();
  const partitions = new Set();
  const stairOpening = new Set();
  const protect = (x, z) => { if (inside(x, z)) reserved.add(index(x, z)); };
  const entryX = entry.x - entry.dx;
  const entryZ = entry.z - entry.dz;
  const corridorAlongX = sizeX >= sizeZ;
  const midX = Math.floor((ix0 + ix1) / 2);
  const midZ = Math.floor((iz0 + iz1) / 2);
  const hall = corridorAlongX ? midZ : midX;
  protect(entryX, entryZ);

  if (corridorAlongX) {
    for (let x = ix0; x <= ix1; x++) protect(x, midZ);
    for (let z = Math.min(entryZ, midZ); z <= Math.max(entryZ, midZ); z++) protect(entryX, z);
  } else {
    for (let z = iz0; z <= iz1; z++) protect(midX, z);
    for (let x = Math.min(entryX, midX); x <= Math.max(entryX, midX); x++) protect(x, entryZ);
  }
  if (stair) {
    for (let z = stair.z; z <= stair.z + 3; z++) for (let x = stair.x + 1; x <= stair.x + 4; x++) {
      stairOpening.add(index(x, z));
    }
    for (let z = stair.z - 1; z <= stair.z + 4; z++) {
      for (let x = stair.x - 1; x <= stair.x + 6; x++) protect(x, z);
    }
    for (let z = Math.min(stair.z, midZ); z <= Math.max(stair.z, midZ); z++) protect(stair.x, z);
    for (let x = Math.min(stair.x, midX); x <= Math.max(stair.x, midX); x++) protect(x, stair.z);
  }

  const rooms = [];
  const longStart = corridorAlongX ? ix0 : iz0;
  const longEnd = corridorAlongX ? ix1 : iz1;
  const acrossStart = corridorAlongX ? iz0 : ix0;
  const acrossEnd = corridorAlongX ? iz1 : ix1;
  const toPoint = (along, across) => corridorAlongX ? [along, across] : [across, along];
  const wall = (along, across) => {
    const [x, z] = toPoint(along, across);
    if (!reserved.has(index(x, z))) partitions.add(index(x, z));
  };
  if (acrossEnd - acrossStart >= 6 && longEnd - longStart >= 6) {
    for (const side of [-1, 1]) {
      const start = side < 0 ? acrossStart : hall + 2;
      const end = side < 0 ? hall - 2 : acrossEnd;
      for (let from = longStart; from <= longEnd;) {
        const remaining = longEnd - from + 1;
        const to = remaining > 10 ? from + 6 : longEnd;
        const opening = Math.floor((from + to) / 2);
        for (let along = from; along <= to; along++) if (along !== opening) wall(along, hall + side);
        protect(...toPoint(opening, hall + side));
        protect(...toPoint(opening, hall + side * 2));
        if (to < longEnd) {
          for (let across = start; across <= end; across++) wall(to + 1, across);
          wall(to + 1, hall + side);
        }
        const [rx0, rz0] = toPoint(from, start);
        const [rx1, rz1] = toPoint(to, end);
        rooms.push({ x0: rx0, z0: rz0, x1: rx1, z1: rz1 });
        from = to + 2;
      }
    }
  } else {
    rooms.push({ x0: ix0, z0: iz0, x1: ix1, z1: iz1 });
  }

  function checkAccess() {
    const walkable = (x, z) => {
      const at = index(x, z);
      return inside(x, z) && !stairOpening.has(at) && !partitions.has(at) && !blocks.has(at);
    };
    const seen = new Uint8Array(sizeX * sizeZ);
    const queue = [[entryX, entryZ]];
    seen[index(entryX, entryZ)] = 1;
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i];
      for (const [dx, dz] of SIDES) {
        const nextX = x + dx, nextZ = z + dz;
        if (!walkable(nextX, nextZ)) continue;
        const at = index(nextX, nextZ);
        if (!seen[at]) {
          seen[at] = 1;
          queue.push([nextX, nextZ]);
        }
      }
    }
    return queue.length === sizeX * sizeZ - stairOpening.size - partitions.size - blocks.size;
  }

  if (!checkAccess()) partitions.clear();
  function place(pieces) {
    if (pieces.some(([x, z]) => !inside(x, z) || reserved.has(index(x, z)) ||
      partitions.has(index(x, z)) || blocks.has(index(x, z)))) return false;
    for (const [x, z, block] of pieces) blocks.set(index(x, z), block);
    if (checkAccess() && pieces.every(([x, z]) => SIDES.some(([dx, dz]) =>
      inside(x + dx, z + dz) && !stairOpening.has(index(x + dx, z + dz)) &&
      !partitions.has(index(x + dx, z + dz)) && !blocks.has(index(x + dx, z + dz))))) return true;
    for (const [x, z] of pieces) blocks.delete(index(x, z));
    return false;
  }

  for (const [i, room] of rooms.entries()) {
    const kind = building.type === 'mall' ? 'shop' : building.type === 'public' ? (i + level) % 3 === 0 ? 'shop' : 'work' :
      rooms.length === 1 ? 'studio' : (i + level) % 2 === 0 ? 'bedroom' : 'living';
    roomPieces(kind, room, place, entryX, entryZ);
  }

  return {
    furniture(x, z) { return inside(x, z) ? blocks.get(index(x, z)) : undefined; },
    partition(x, z) { return inside(x, z) && partitions.has(index(x, z)); },
  };
}
