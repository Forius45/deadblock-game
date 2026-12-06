import { BLOCK, CHUNK_SIZE } from './constants.js';

export const CITY_GROUND = 6;
export const CITY_GENERATOR_VERSION = 2;
export const CITY_BASE = { x: 1, z: 1 };

const STREET_INTERVAL = 32;
const STREET_OFFSET = 8;
const FIRST_FLOOR = CITY_GROUND + 1;
const FLOOR_HEIGHT = 4;
const LOT_SPANS = [[6, 14], [18, 26]];

function nearestStreet(value) {
  const index = Math.round((value - STREET_OFFSET) / STREET_INTERVAL);
  const offset = value - (index * STREET_INTERVAL + STREET_OFFSET);
  return { offset, width: index % 2 === 0 ? 3 : 2 };
}

export function citySurface(x, z) {
  const streetX = nearestStreet(x);
  const streetZ = nearestStreet(z);
  const dx = Math.abs(streetX.offset);
  const dz = Math.abs(streetZ.offset);
  const roadX = dx <= streetX.width;
  const roadZ = dz <= streetZ.width;
  if (roadX || roadZ) {
    if (roadX && dz === streetZ.width + 1) return BLOCK.CROSSWALK_X;
    if (roadZ && dx === streetX.width + 1) return BLOCK.CROSSWALK_Z;
    const centerLine = (roadX && dz > streetZ.width + 2 && streetX.offset === 0 && (z & 3) < 2) ||
      (roadZ && dx > streetX.width + 2 && streetZ.offset === 0 && (x & 3) < 2);
    return centerLine ? BLOCK.ASPHALT_LINE : BLOCK.ASPHALT;
  }
  if (dx <= streetX.width + 2 || dz <= streetZ.width + 2 || dx >= 14 || dz >= 14) {
    return BLOCK.SIDEWALK;
  }
  return BLOCK.GRASS_DEAD;
}

function buildLot(set, x0, z0, x1, z1, front, type, floors, random) {
  const centerX = Math.floor((x0 + x1) / 2);
  const centerZ = Math.floor((z0 + z1) / 2);
  const doorX = front === 'west' ? x0 : front === 'east' ? x1 : centerX;
  const doorZ = front === 'north' ? z0 : front === 'south' ? z1 : centerZ;
  const facade = type === 'shops' ? BLOCK.CONCRETE : type === 'workshop' ? BLOCK.METAL : BLOCK.BRICK;
  const floor = type === 'homes' ? BLOCK.PLANKS : BLOCK.CONCRETE;
  const roof = CITY_GROUND + floors * FLOOR_HEIGHT;

  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      const sideX = x === x0 || x === x1;
      const sideZ = z === z0 || z === z1;
      const onWall = sideX || sideZ;
      const corner = sideX && sideZ;
      const windowBay = sideX ? (z - z0) % 3 !== 1 : (x - x0) % 3 !== 1;
      const onFront = front === 'west' ? x === x0 : front === 'east' ? x === x1 :
        front === 'north' ? z === z0 : z === z1;
      set(x, CITY_GROUND, z, floor);
      for (let level = 0; level < floors; level++) {
        const y = FIRST_FLOOR + level * FLOOR_HEIGHT;
        if (onWall) {
          const window = !corner && (windowBay || (type === 'shops' && onFront));
          const door = level === 0 && x === doorX && z === doorZ;
          set(x, y, z, door ? BLOCK.DOOR_CLOSED : corner ? BLOCK.CONCRETE : facade);
          set(x, y + 1, z, door ? BLOCK.DOOR_TOP_CLOSED : window ? BLOCK.GLASS : facade);
          set(x, y + 2, z, corner ? BLOCK.CONCRETE : facade);
        }
        set(x, y + 3, z, level === floors - 1 ? BLOCK.CONCRETE : floor);
      }
      if (onWall) set(x, roof + 1, z, BLOCK.CONCRETE);
    }
  }

  const outsideX = front === 'west' ? -1 : front === 'east' ? 1 : 0;
  const outsideZ = front === 'north' ? -1 : front === 'south' ? 1 : 0;
  for (let distance = 1; distance <= 2; distance++) {
    set(doorX + outsideX * distance, CITY_GROUND, doorZ + outsideZ * distance, BLOCK.SIDEWALK);
  }
  if (type === 'shops') {
    for (let i = -1; i <= 1; i++) {
      set(doorX + outsideX + i * outsideZ, FIRST_FLOOR + 2, doorZ + outsideZ + i * outsideX,
        outsideZ ? BLOCK.AWNING_X : BLOCK.AWNING_Z);
    }
  }

  for (let level = 0; level < floors; level++) {
    const y = FIRST_FLOOR + level * FLOOR_HEIGHT;
    if (level === 0 || random() < 0.7) set(x0 + 1, y, z0 + 1, BLOCK.CRATE);
    set(x1 - 1, y, z1 - 1, type === 'homes' ? BLOCK.BED : BLOCK.SHELF);
    set(x1 - 1, y, z0 + 1, BLOCK.TORCH);
    if (level === floors - 1) continue;
    const flightZ = z0 + (level % 2 === 0 ? 2 : 5);
    for (let step = 0; step < FLOOR_HEIGHT; step++) {
      for (let width = 0; width < 2; width++) {
        const x = x0 + 2 + step;
        const z = flightZ + width;
        for (let height = 0; height <= step; height++) set(x, y + height, z, floor);
        if (step === 1 || step === 2) set(x, y + FLOOR_HEIGHT - 1, z, BLOCK.AIR);
      }
    }
  }
  if (type !== 'homes') set(x1 - 1, roof + 1, z0 + 1, BLOCK.DUMPSTER);
}

function streetLamp(set, x, z) {
  set(x, FIRST_FLOOR, z, BLOCK.LAMP_POST);
  set(x, FIRST_FLOOR + 1, z, BLOCK.LAMP_POST);
  set(x, FIRST_FLOOR + 2, z, BLOCK.STREETLIGHT);
}

function park(set, x0, z0, x1, z1, starter) {
  const x = Math.floor((x0 + x1) / 2);
  const z = Math.floor((z0 + z1) / 2);
  for (let i = x0; i <= x1; i++) set(i, CITY_GROUND, z, BLOCK.SIDEWALK);
  for (let i = z0; i <= z1; i++) set(x, CITY_GROUND, i, BLOCK.SIDEWALK);
  for (const [treeX, treeZ] of [[x0 + 1, z0 + 1], [x1 - 1, z0 + 1], [x0 + 1, z1 - 1]]) {
    for (let dy = 0; dy < 3; dy++) set(treeX, FIRST_FLOOR + dy, treeZ, BLOCK.WOOD_LOG);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        set(treeX + dx, FIRST_FLOOR + 3, treeZ + dz, BLOCK.LEAVES_DEAD);
        if (Math.abs(dx) + Math.abs(dz) <= 1) set(treeX + dx, FIRST_FLOOR + 4, treeZ + dz, BLOCK.LEAVES_DEAD);
      }
    }
  }
  set(x + 1, FIRST_FLOOR, z - 1, BLOCK.BENCH);
  set(x - 1, FIRST_FLOOR, z + 1, BLOCK.BENCH);
  if (starter) {
    set(x1 - 1, FIRST_FLOOR, z1 - 1, BLOCK.CAMPFIRE);
    set(x, FIRST_FLOOR, z1 - 1, BLOCK.CRATE);
    set(x1 - 1, FIRST_FLOOR, z, BLOCK.TORCH);
  }
}

function buildCityBlock(set, bx, bz, randomAt) {
  const x = STREET_OFFSET + bx * STREET_INTERVAL;
  const z = STREET_OFFSET + bz * STREET_INTERVAL;
  const random = randomAt(bx + 1237, bz - 439);
  const district = randomAt(Math.floor(bx / 3) - 79, Math.floor(bz / 3) + 341)();
  const central = Math.abs(bx) <= 1 && Math.abs(bz) <= 1;
  for (let lotX = 0; lotX < 2; lotX++) {
    for (let lotZ = 0; lotZ < 2; lotZ++) {
      const [left, right] = LOT_SPANS[lotX];
      const [north, south] = LOT_SPANS[lotZ];
      const starter = bx === -1 && bz === -1 && lotX === 1 && lotZ === 1;
      const plaza = bx === 0 && bz === 0 && lotX === 0 && lotZ === 0;
      if (starter || plaza || random() < 0.10) {
        park(set, x + left, z + north, x + right, z + south, starter);
      } else {
        const type = central && (lotX === lotZ || random() < 0.5) ? 'shops' :
          district < 0.24 ? 'workshop' : district < 0.72 ? 'homes' : 'shops';
        const front = random() < 0.5 ? (lotX === 0 ? 'west' : 'east') : (lotZ === 0 ? 'north' : 'south');
        const floors = type === 'workshop' ? 1 : type === 'homes' ? 1 + Math.floor(random() * 2) : 2 + Math.floor(random() * 2);
        buildLot(set, x + left, z + north, x + right, z + south, front, type, floors, random);
      }
    }
  }

  streetLamp(set, x + 5, z + 5);
  streetLamp(set, x + 27, z + 27);
  if (central || random() < 0.7) {
    const carX = x + 12 + Math.floor(random() * 7);
    set(carX, FIRST_FLOOR, z + 2, BLOCK.CAR_HOOD_X);
    set(carX + 1, FIRST_FLOOR, z + 2, BLOCK.CAR_CABIN_X);
    set(carX + 2, FIRST_FLOOR, z + 2, BLOCK.CAR_TRUNK_X);
  }
  if (random() < 0.6) {
    const carZ = z + 14 + Math.floor(random() * 7);
    set(x + 2, FIRST_FLOOR, carZ, BLOCK.CAR_HOOD_Z);
    set(x + 2, FIRST_FLOOR, carZ + 1, BLOCK.CAR_CABIN_Z);
    set(x + 2, FIRST_FLOOR, carZ + 2, BLOCK.CAR_TRUNK_Z);
  }
  set(x + 16, FIRST_FLOOR, z + 24, BLOCK.DUMPSTER);
}

export function generateCityChunk(originX, originZ, setLocal, randomAt) {
  for (let lx = 0; lx < CHUNK_SIZE; lx++) {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      setLocal(lx, 0, lz, BLOCK.BEDROCK);
      for (let y = 1; y < CITY_GROUND; y++) setLocal(lx, y, lz, y <= 3 ? BLOCK.STONE : BLOCK.DIRT);
      setLocal(lx, CITY_GROUND, lz, citySurface(originX + lx, originZ + lz));
    }
  }
  const set = (x, y, z, block) => setLocal(x - originX, y, z - originZ, block);
  const firstX = Math.floor((originX - STREET_OFFSET) / STREET_INTERVAL);
  const firstZ = Math.floor((originZ - STREET_OFFSET) / STREET_INTERVAL);
  const lastX = Math.floor((originX + CHUNK_SIZE - 1 - STREET_OFFSET) / STREET_INTERVAL);
  const lastZ = Math.floor((originZ + CHUNK_SIZE - 1 - STREET_OFFSET) / STREET_INTERVAL);
  for (let bx = firstX; bx <= lastX; bx++) {
    for (let bz = firstZ; bz <= lastZ; bz++) buildCityBlock(set, bx, bz, randomAt);
  }
}
