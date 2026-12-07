import { BLOCK } from './constants.js';

export const CAMP_VERSION = 12;
export const CAMP = { name: 'Маяк', x: 23, z: 9, west: 14, east: 30, north: 1, south: 20 };

export function isCampSafe(position, version, buffer = 0) {
  const { x, y, z } = position;
  return version >= CAMP_VERSION && y >= 6 && y < 15 &&
    x >= CAMP.west - buffer && x < CAMP.east + 1 + buffer &&
    z >= CAMP.north - buffer && z < CAMP.south + 1 + buffer;
}

export function paintCamp(originX, originZ, size, setLocal, ground, height) {
  const xStart = Math.max(originX, CAMP.west);
  const xEnd = Math.min(originX + size - 1, CAMP.east);
  const zStart = Math.max(originZ, CAMP.north);
  const zEnd = Math.min(originZ + size - 1, CAMP.south);
  if (xStart > xEnd || zStart > zEnd) return;
  const set = (x, y, z, block) => setLocal(x - originX, y, z - originZ, block);
  const floor = ground + 1;
  for (let z = zStart; z <= zEnd; z++) for (let x = xStart; x <= xEnd; x++) {
    for (let y = floor; y < height; y++) set(x, y, z, BLOCK.AIR);
    set(x, ground, z, z >= 7 && z <= 11 ? BLOCK.SIDEWALK : BLOCK.GRASS_DEAD);
    const fence = x === CAMP.west || x === CAMP.east || z === CAMP.north || z === CAMP.south;
    const entrance = x === CAMP.west && z >= 7 && z <= 11;
    if (fence && !entrance) {
      set(x, floor, z, BLOCK.BARRICADE);
      set(x, floor + 1, z, BLOCK.BARRICADE);
    }
  }

  function shelter(x0, z0, x1, z1, stall) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      set(x, ground, z, BLOCK.PLANKS);
      set(x, floor + 3, z, stall ? BLOCK.AWNING_X : BLOCK.ROOF_SHINGLES);
      const doorway = z === z0 && x >= x0 + 2 && x <= x0 + 3;
      const edge = x === x0 || x === x1 || z === z0 || z === z1;
      if ((!stall && edge && !doorway) || (stall && z === z0 && (x === x0 || x === x1))) {
        for (let y = floor; y < floor + 3; y++) {
          set(x, y, z, stall || y === floor + 1 ? BLOCK.WOOD_LOG : BLOCK.PLANKS);
        }
      }
    }
  }
  shelter(17, 2, 22, 6, true);
  shelter(24, 2, 29, 6, true);
  shelter(16, 14, 23, 19, false);
  shelter(25, 15, 29, 19, false);
  for (const [x, z] of [[17, 16], [20, 17], [22, 16]]) {
    set(x, floor, z, BLOCK.BED_HEAD_Z);
    set(x, floor, z + 1, BLOCK.BED_FOOT_Z);
  }
  for (const [x, z] of [[16, 6], [16, 12], [23, 7], [28, 12], [18, 15]]) set(x, floor, z, BLOCK.TORCH);
  set(23, floor, 11, BLOCK.CAMPFIRE);
  set(21, floor, 11, BLOCK.BENCH);
  set(25, floor, 11, BLOCK.BENCH);
  set(18, floor, 3, BLOCK.SHELF);
  set(24, floor, 3, BLOCK.SHELF);
  set(25, floor, 17, BLOCK.WORKBENCH);
}
