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
    const path = (z >= 7 && z <= 10) || (x >= 18 && x <= 20 && z >= 11 && z <= 14) ||
      (x >= 26 && x <= 28 && z >= 11 && z <= 15);
    set(x, ground, z, path ? BLOCK.SIDEWALK : BLOCK.GRASS_DEAD);
    const fence = x === CAMP.west || x === CAMP.east || z === CAMP.north || z === CAMP.south;
    const entrance = x === CAMP.west && z >= 7 && z <= 11;
    if (fence && !entrance) {
      set(x, floor, z, BLOCK.BARRICADE);
      set(x, floor + 1, z, BLOCK.BARRICADE);
    }
  }

  function house(x0, z0, x1, z1, base, walls, door) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      set(x, ground, z, BLOCK.PLANKS);
      const pitch = Math.min(2, x - x0, x1 - x);
      set(x, floor + 3 + pitch, z, BLOCK.ROOF_SHINGLES);
      const edge = x === x0 || x === x1 || z === z0 || z === z1;
      if (!edge) continue;
      const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
      const doorway = z === z0 && x >= door && x <= door + 1;
      for (let h = 0; h < 3 + pitch; h++) {
        if (doorway && h < 2) continue;
        const window = !doorway && !corner && h === 1 &&
          (z === z0 || z === z1 ? (x - x0) % 3 === 1 : (z - z0) % 3 === 1);
        set(x, floor + h, z, window ? BLOCK.GLASS : corner ? BLOCK.WOOD_LOG : h === 0 ? base : walls);
      }
    }
    for (let z = z0; z <= z1; z++) {
      set(x0 - 1, floor + 3, z, BLOCK.ROOF_SHINGLES);
      set(x1 + 1, floor + 3, z, BLOCK.ROOF_SHINGLES);
    }
  }

  function stall(x0, x1, masonry) {
    for (let x = x0; x <= x1; x++) {
      for (let z = 2; z <= 6; z++) {
        set(x, ground, z, BLOCK.PLANKS);
        set(x, floor + 3, z, masonry === BLOCK.BRICK ? BLOCK.ROOF_SHINGLES : BLOCK.PLANKS);
        const post = (x === x0 || x === x1) && (z === 2 || z === 6);
        if (!post && z !== 2 && x !== x0 && x !== x1) continue;
        for (let h = 0; h < 3; h++) {
          set(x, floor + h, z, post ? BLOCK.WOOD_LOG : h === 1 && z !== 2 && z !== 6 ? BLOCK.GLASS : masonry);
        }
      }
      set(x, ground, 7, BLOCK.PLANKS);
      set(x, floor + 2, 7, BLOCK.AWNING_X);
    }
    for (let x = x0 + 2; x < x1; x++) set(x, floor, 5, BLOCK.SHOP_COUNTER);
    for (const x of [x0 + 1, x1 - 1]) set(x, floor, 3, BLOCK.SHELF);
    set(x0 + 1, floor, 6, BLOCK.TORCH);
  }

  stall(17, 22, BLOCK.PLANKS);
  stall(24, 29, BLOCK.BRICK);
  house(16, 14, 23, 19, BLOCK.MOSSY_BRICK, BLOCK.PLANKS, 18);
  house(25, 15, 29, 19, BLOCK.BRICK, BLOCK.PLASTER, 27);
  for (let z = 7; z <= 11; z++) set(14, floor + 3, z, BLOCK.WOOD_LOG);
  for (const z of [6, 12]) set(14, floor + 2, z, BLOCK.LAMP_POST);
  for (const [x, z] of [[17, 16], [20, 17], [22, 16]]) {
    set(x, floor, z, BLOCK.BED_HEAD_Z);
    set(x, floor, z + 1, BLOCK.BED_FOOT_Z);
  }
  set(26, floor, 16, BLOCK.BED_HEAD_Z);
  set(26, floor, 17, BLOCK.BED_FOOT_Z);
  set(28, floor, 18, BLOCK.SHELF);
  set(28, floor, 17, BLOCK.CHAIR);
  set(18, floor, 18, BLOCK.DINING_TABLE);
  for (const [x, z] of [[16, 6], [16, 12], [23, 7], [28, 12], [18, 15]]) set(x, floor, z, BLOCK.TORCH);
  set(23, floor, 11, BLOCK.CAMPFIRE);
  set(21, floor, 11, BLOCK.BENCH);
  set(25, floor, 11, BLOCK.BENCH);
  set(26, floor, 18, BLOCK.WORKBENCH);
}
