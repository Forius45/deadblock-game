import * as THREE from 'three';
import {
  BLOCK,
  BLOCK_INFO,
  CHUNK_SIZE,
  WORLD_SIZE_Y,
} from './constants.js';
import { ATLAS_TILES, MODEL_ATLAS_TILE } from './textures.js';
import { urbanModels } from './model-geometry.js';
import { CITY_GENERATOR_VERSION, generateCityChunk, worldHeight } from './city.js';
import { BLOCK_MODELS, doorModel } from './block-models.js';

const WRECK_PARTS = ['hood', 'cabin', 'trunk'];
const RENDER_RADIUS = 3; // 7x7 = 49 active rendered chunks (~56 blocks radius, matches fog!)
const DATA_RADIUS = RENDER_RADIUS + 1;
const UNLOAD_RADIUS = RENDER_RADIUS + 3;

// Precomputed flat lookup tables (avoid object/hash lookups inside hot voxel loops!)
const LUT_SIZE = 256;
const SOLID_LUT = new Uint8Array(LUT_SIZE);
const OPAQUE_LUT = new Uint8Array(LUT_SIZE);
const TRANSPARENT_LUT = new Uint8Array(LUT_SIZE);
const LIGHT_LUT = new Uint8Array(LUT_SIZE);
TRANSPARENT_LUT[0] = 1;
for (const [idStr, info] of Object.entries(BLOCK_INFO)) {
  const id = Number(idStr);
  if (id >= 0 && id < LUT_SIZE && info) {
    if (info.solid) SOLID_LUT[id] = 1;
    if (info.transparent) TRANSPARENT_LUT[id] = 1;
    if (info.solid && !info.transparent) OPAQUE_LUT[id] = 1;
    if (info.light) LIGHT_LUT[id] = 1;
  }
}

// Reusable growable typed-array geometry builder (eliminates GC spikes during fast chunk streaming!)
class MeshScratch {
  constructor(initVerts = 8192, initIndices = 12288) {
    this.vCap = initVerts;
    this.iCap = initIndices;
    this.pos = new Float32Array(this.vCap * 3);
    this.nrm = new Float32Array(this.vCap * 3);
    this.uv = new Float32Array(this.vCap * 2);
    this.col = new Float32Array(this.vCap * 3);
    this.idx = new Uint32Array(this.iCap);
    this.vCount = 0;
    this.iCount = 0;
  }

  reset() {
    this.vCount = 0;
    this.iCount = 0;
  }

  ensureVerts(add) {
    const need = this.vCount + add;
    if (need <= this.vCap) return;
    let next = this.vCap;
    while (next < need) next <<= 1;
    const growF32 = (old, stride) => {
      const arr = new Float32Array(next * stride);
      arr.set(old.subarray(0, this.vCount * stride));
      return arr;
    };
    this.pos = growF32(this.pos, 3);
    this.nrm = growF32(this.nrm, 3);
    this.uv = growF32(this.uv, 2);
    this.col = growF32(this.col, 3);
    this.vCap = next;
  }

  ensureIndices(add) {
    const need = this.iCount + add;
    if (need <= this.iCap) return;
    let next = this.iCap;
    while (next < need) next <<= 1;
    const arr = new Uint32Array(next);
    arr.set(this.idx.subarray(0, this.iCount));
    this.idx = arr;
    this.iCap = next;
  }

  toGeometry() {
    if (this.vCount === 0 || this.iCount === 0) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.vCount * 3), 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, this.vCount * 3), 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, this.vCount * 2), 2));
    geom.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, this.vCount * 3), 3));
    if (this.vCount <= 65535) {
      const idx16 = new Uint16Array(this.iCount);
      for (let k = 0; k < this.iCount; k++) idx16[k] = this.idx[k];
      geom.setIndex(new THREE.BufferAttribute(idx16, 1));
    } else {
      geom.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.iCount), 1));
    }
    return geom;
  }
}

const SCRATCH_OPAQUE = new MeshScratch(16384, 24576);
const SCRATCH_GLASS = new MeshScratch(1024, 1536);

// Precomputed ring coordinate lists for fast chunk streaming without nested triple-loops
function makeRingOffsets(maxR) {
  const list = [];
  for (let dx = -maxR; dx <= maxR; dx++) {
    for (let dz = -maxR; dz <= maxR; dz++) {
      list.push([dx, dz, dx * dx + dz * dz, Math.max(Math.abs(dx), Math.abs(dz))]);
    }
  }
  list.sort((a, b) => a[2] - b[2]);
  return list;
}
const DATA_OFFSETS = makeRingOffsets(DATA_RADIUS);
const RENDER_OFFSETS = makeRingOffsets(RENDER_RADIUS);

function posMod(a, b) {
  return ((a % b) + b) % b;
}

function chunkSeed(worldSeed, cx, cz) {
  let h = (worldSeed ^ Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 6 cube faces with outward normal, 4 CCW vertices, and directional shading
const FACES = [
  {
    name: 'top',
    dir: [0, 1, 0],
    shade: 1.0,
    corners: [
      [0, 1, 1, 0, 1],
      [1, 1, 1, 1, 1],
      [1, 1, 0, 1, 0],
      [0, 1, 0, 0, 0],
    ],
  },
  {
    name: 'bottom',
    dir: [0, -1, 0],
    shade: 0.52,
    corners: [
      [0, 0, 0, 0, 0],
      [1, 0, 0, 1, 0],
      [1, 0, 1, 1, 1],
      [0, 0, 1, 0, 1],
    ],
  },
  {
    name: 'side',
    dir: [1, 0, 0],
    shade: 0.74,
    corners: [
      [1, 0, 1, 0, 1],
      [1, 0, 0, 1, 1],
      [1, 1, 0, 1, 0],
      [1, 1, 1, 0, 0],
    ],
  },
  {
    name: 'side',
    dir: [-1, 0, 0],
    shade: 0.74,
    corners: [
      [0, 0, 0, 0, 1],
      [0, 0, 1, 1, 1],
      [0, 1, 1, 1, 0],
      [0, 1, 0, 0, 0],
    ],
  },
  {
    name: 'side',
    dir: [0, 0, 1],
    shade: 0.86,
    corners: [
      [0, 0, 1, 0, 1],
      [1, 0, 1, 1, 1],
      [1, 1, 1, 1, 0],
      [0, 1, 1, 0, 0],
    ],
  },
  {
    name: 'side',
    dir: [0, 0, -1],
    shade: 0.86,
    corners: [
      [1, 0, 0, 0, 1],
      [0, 0, 0, 1, 1],
      [0, 1, 0, 1, 0],
      [1, 1, 0, 0, 0],
    ],
  },
];

// Optional Blender prop mesh mappings for custom blocks (used automatically when present in urbanModels)
const CUSTOM_PROP_MODEL = {
  furnace: 'furnace_prop',
  workbench: 'workbench_prop',
  chest: 'chest_prop',
  shelf: 'shelf_prop',
  campfire: 'campfire_prop',
  crate: 'crate_prop',
  dumpster: 'dumpster_prop',
  bench: 'bench_prop',
  lamp_post: 'lamp_post_prop',
  streetlight: 'streetlight_prop',
  fuel_pump: 'fuel_pump',
  bridge_rail_x: 'bridge_rail',
  bridge_rail_z: 'bridge_rail',
  dining_table: 'dining_table',
  chair: 'chair',
  sofa: 'sofa',
  counter: 'counter',
};

const MODEL_U = ((MODEL_ATLAS_TILE % ATLAS_TILES) + 0.5) / ATLAS_TILES;
const MODEL_V = 1 - (Math.floor(MODEL_ATLAS_TILE / ATLAS_TILES) + 0.5) / ATLAS_TILES;
const INV_ATLAS = 1 / ATLAS_TILES;

export class VoxelWorld {
  constructor(scene, atlasTexture) {
    this.scene = scene;
    this.sizeY = WORLD_SIZE_Y;
    this.seed = 42019;
    this.generatorVersion = CITY_GENERATOR_VERSION;

    // Infinite chunk maps
    this.chunkData = new Map(); // "cx,cz" -> { cx, cz, blocks: Uint8Array, lightKeys: Set<string> }
    this.chunkMeshes = new Map(); // "cx,cz" -> { opaqueMesh, glassMesh }

    // Persistent edits indexed by chunkKey for O(1) chunk load lookup
    this.modifiedBlocks = new Map(); // "x,y,z" -> blockId
    this.modifiedByChunk = new Map(); // "cx,cz" -> Map<"x,y,z", blockId>

    this.claimedParking = new Set();
    this.blockDamage = new Map(); // "x,y,z" -> hits taken
    this.lightBlocks = new Map(); // "x,y,z" -> { x, y, z, blockId }

    this.opaqueMaterial = new THREE.MeshLambertMaterial({
      map: atlasTexture,
      vertexColors: true,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });

    this.glassMaterial = new THREE.MeshLambertMaterial({
      map: atlasTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
  }

  localIdx(lx, y, lz) {
    return (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
  }

  inBounds(x, y, z) {
    return y >= 0 && y < this.sizeY;
  }

  hasChunkAt(x, z) {
    return this.chunkData.has(`${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`);
  }

  getBlock(x, y, z) {
    if (y < 0) return BLOCK.BEDROCK;
    if (y >= this.sizeY) return BLOCK.AIR;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.chunkData.get(`${cx},${cz}`);
    if (!chunk) return y <= 5 ? BLOCK.STONE : BLOCK.AIR;
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    return chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
  }

  isSolid(x, y, z) {
    if (y < 0) return true;
    if (y >= this.sizeY) return false;
    return SOLID_LUT[this.getBlock(x, y, z)] === 1;
  }

  isOpaqueForAO(x, y, z) {
    if (y < 0) return true;
    if (y >= this.sizeY) return false;
    return OPAQUE_LUT[this.getBlock(x, y, z)] === 1;
  }

  getTopBlockForMap(wx, wz) {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const chunk = this.chunkData.get(`${cx},${cz}`);
    if (!chunk) return BLOCK.GRASS_DEAD;
    const lx = ix - cx * CHUNK_SIZE;
    const lz = iz - cz * CHUNK_SIZE;
    const blocks = chunk.blocks;
    const colBase = lz * CHUNK_SIZE + lx;
    for (let y = this.sizeY - 1; y >= 1; y--) {
      const b = blocks[y * 256 + colBase];
      if (b !== BLOCK.AIR) return b;
    }
    return BLOCK.GRASS_DEAD;
  }

  // True shelter check: returns true if a solid roof block exists above the player!
  isUnderRoof(x, y, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const startY = Math.floor(y + 1.85);
    for (let by = startY; by < this.sizeY; by++) {
      if (this.isSolid(ix, by, iz)) return true;
    }
    return false;
  }

  rememberBlock(x, y, z, blockId) {
    const key = `${x},${y},${z}`;
    this.modifiedBlocks.set(key, blockId);
    const chunkKey = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
    if (!this.modifiedByChunk.has(chunkKey)) this.modifiedByChunk.set(chunkKey, new Map());
    this.modifiedByChunk.get(chunkKey).set(key, blockId);
  }

  applyRoomBlock(x, y, z, blockId) {
    this.rememberBlock(x, y, z, blockId);
    if (this.getBlock(x, y, z) !== blockId) this.setBlock(x, y, z, blockId, false);
  }

  setBlock(x, y, z, blockId, recordDiff = true) {
    if (y <= 0 || y >= this.sizeY) return;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const cKey = `${cx},${cz}`;
    const chunk = this.chunkData.get(cKey);
    if (!chunk) return;

    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const key = `${x},${y},${z}`;

    chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] = blockId;
    if (blockId !== BLOCK.AIR && y > chunk.maxY) chunk.maxY = y;
    this.blockDamage.delete(key);

    if (LIGHT_LUT[blockId]) {
      this.lightBlocks.set(key, { x, y, z, blockId });
      chunk.lightKeys.add(key);
    } else if (chunk.lightKeys.has(key)) {
      this.lightBlocks.delete(key);
      chunk.lightKeys.delete(key);
    }

    if (recordDiff) {
      this.rememberBlock(x, y, z, blockId);
      this.onBlockEdit?.(x, y, z, blockId);
    }

    if (this.chunkMeshes.has(cKey)) this.buildChunkMesh(cx, cz);
    // Keep already-rendered neighbors in sync at chunk boundaries (orthogonal + diagonal corner AO).
    const dx = lx === 0 ? -1 : lx === CHUNK_SIZE - 1 ? 1 : 0;
    const dz = lz === 0 ? -1 : lz === CHUNK_SIZE - 1 ? 1 : 0;
    if (dx && this.chunkMeshes.has(`${cx + dx},${cz}`)) this.buildChunkMesh(cx + dx, cz);
    if (dz && this.chunkMeshes.has(`${cx},${cz + dz}`)) this.buildChunkMesh(cx, cz + dz);
    if (dx && dz && this.chunkMeshes.has(`${cx + dx},${cz + dz}`)) this.buildChunkMesh(cx + dx, cz + dz);
  }

  chestParts(x, y, z) {
    const info = BLOCK_INFO[this.getBlock(x, y, z)];
    const cells = [[x, y, z]];
    if (info?.isChest && info.mate && this.getBlock(x + info.dx, y, z + info.dz) === info.mate) {
      cells.push([x + info.dx, y, z + info.dz]);
      if (info.dx < 0 || info.dz < 0) cells.reverse();
    }
    return cells;
  }

  joinChest(x, y, z) {
    if (this.getBlock(x, y, z) !== BLOCK.CHEST) return;
    const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]]
      .filter(([dx, dz]) => this.getBlock(x + dx, y, z + dz) === BLOCK.CHEST);
    if (neighbors.length !== 1) return;
    const [dx, dz] = neighbors[0];
    const cells = [[x, z], [x + dx, z + dz]];
    if (dx < 0 || dz < 0) cells.reverse();
    const [start, end] = dx ? [BLOCK.CHEST_X_START, BLOCK.CHEST_X_END] : [BLOCK.CHEST_Z_START, BLOCK.CHEST_Z_END];
    this.setBlock(cells[0][0], y, cells[0][1], start);
    this.setBlock(cells[1][0], y, cells[1][1], end);
  }

  breakChest(x, y, z) {
    for (const [bx, by, bz] of this.chestParts(x, y, z)) {
      this.setBlock(bx, by, bz, bx === x && bz === z ? BLOCK.AIR : BLOCK.CHEST);
    }
  }

  damageKey(x, y, z) {
    const isDoorTop = BLOCK_INFO[this.getBlock(x, y, z)]?.doorHalf === 'top';
    return `${x},${isDoorTop ? y - 1 : y},${z}`;
  }

  placeBed(x, y, z, dx, dz, occupied) {
    if (!Number.isInteger(dx) || !Number.isInteger(dz) || y <= 0 || y >= this.sizeY || Math.abs(dx) + Math.abs(dz) !== 1) return false;
    const cells = [[x, z], [x + dx, z + dz]];
    if (cells.some(([bx, bz]) => !this.hasChunkAt(bx, bz) || this.getBlock(bx, y, bz) !== BLOCK.AIR ||
      !this.isSolid(bx, y - 1, bz) || occupied?.(bx, y, bz))) return false;
    if (dx < 0 || dz < 0) cells.reverse();
    const [head, foot] = dx ? [BLOCK.BED_HEAD_X, BLOCK.BED_FOOT_X] : [BLOCK.BED_HEAD_Z, BLOCK.BED_FOOT_Z];
    this.setBlock(cells[0][0], y, cells[0][1], head);
    this.setBlock(cells[1][0], y, cells[1][1], foot);
    return true;
  }

  breakBed(x, y, z) {
    const info = BLOCK_INFO[this.getBlock(x, y, z)];
    if (!info?.isBed) return;
    if (info.mate && this.getBlock(x + info.dx, y, z + info.dz) === info.mate)
      this.setBlock(x + info.dx, y, z + info.dz, BLOCK.AIR);
    this.setBlock(x, y, z, BLOCK.AIR);
  }

  placeDoor(x, y, z) {
    if (!this.hasChunkAt(x, z)) return false;
    if (y <= 0 || y + 1 >= this.sizeY) return false;
    if (this.getBlock(x, y, z) !== BLOCK.AIR || this.getBlock(x, y + 1, z) !== BLOCK.AIR) {
      return false;
    }
    this.setBlock(x, y, z, BLOCK.DOOR_CLOSED);
    this.setBlock(x, y + 1, z, BLOCK.DOOR_TOP_CLOSED);
    return true;
  }

  toggleDoor(x, y, z) {
    const b = this.getBlock(x, y, z);
    const info = BLOCK_INFO[b];
    if (!info?.isDoor) return false;
    const baseY = info.doorHalf === 'top' ? y - 1 : y;
    const bot = this.getBlock(x, baseY, z);
    const top = this.getBlock(x, baseY + 1, z);
    const opening = bot === BLOCK.DOOR_CLOSED || top === BLOCK.DOOR_TOP_CLOSED;
    const key = this.damageKey(x, y, z);
    const damage = this.blockDamage.get(key);

    if (bot === BLOCK.DOOR_CLOSED || bot === BLOCK.DOOR_OPEN) {
      this.setBlock(x, baseY, z, opening ? BLOCK.DOOR_OPEN : BLOCK.DOOR_CLOSED);
    }
    if (top === BLOCK.DOOR_TOP_CLOSED || top === BLOCK.DOOR_TOP_OPEN) {
      this.setBlock(x, baseY + 1, z, opening ? BLOCK.DOOR_TOP_OPEN : BLOCK.DOOR_TOP_CLOSED);
    }
    if (damage) this.blockDamage.set(key, damage);
    return true;
  }

  breakDoorPair(x, y, z) {
    const b = this.getBlock(x, y, z);
    const info = BLOCK_INFO[b];
    if (!info?.isDoor) return;
    const baseY = info.doorHalf === 'top' ? y - 1 : y;
    const bot = this.getBlock(x, baseY, z);
    const top = this.getBlock(x, baseY + 1, z);
    if (BLOCK_INFO[bot]?.isDoor) this.setBlock(x, baseY, z, BLOCK.AIR);
    if (BLOCK_INFO[top]?.isDoor) this.setBlock(x, baseY + 1, z, BLOCK.AIR);
  }

  breakWreck(x, y, z) {
    const b = this.getBlock(x, y, z);
    if (b >= BLOCK.WRECK_HOOD_X && b <= BLOCK.WRECK_TRUNK_X) {
      this.setBlock(x, y, z, BLOCK.AIR);
      const side = this.getBlock(x, y, z + 1);
      if (side === BLOCK.WRECK_SIDE_LOW || side === BLOCK.WRECK_SIDE_HIGH) {
        this.setBlock(x, y, z + 1, BLOCK.AIR);
      }
      return;
    }
    if (b >= BLOCK.WRECK_HOOD_Z && b <= BLOCK.WRECK_TRUNK_Z) {
      this.setBlock(x, y, z, BLOCK.AIR);
      const side = this.getBlock(x - 1, y, z);
      if (side === BLOCK.WRECK_SIDE_LOW || side === BLOCK.WRECK_SIDE_HIGH) {
        this.setBlock(x - 1, y, z, BLOCK.AIR);
      }
      return;
    }
    if (b === BLOCK.WRECK_SIDE_LOW || b === BLOCK.WRECK_SIDE_HIGH) {
      this.setBlock(x, y, z, BLOCK.AIR);
      const north = this.getBlock(x, y, z - 1);
      if (north >= BLOCK.WRECK_HOOD_X && north <= BLOCK.WRECK_TRUNK_X) {
        this.setBlock(x, y, z - 1, BLOCK.AIR);
        return;
      }
      const east = this.getBlock(x + 1, y, z);
      if (east >= BLOCK.WRECK_HOOD_Z && east <= BLOCK.WRECK_TRUNK_Z) {
        this.setBlock(x + 1, y, z, BLOCK.AIR);
      }
      return;
    }
    this.setBlock(x, y, z, BLOCK.AIR);
  }

  getSurfaceY(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    for (let y = this.sizeY - 1; y >= 0; y--) {
      if (this.isSolid(ix, y, iz)) return y + 1;
    }
    return 7;
  }

  clearAll() {
    for (const m of this.chunkMeshes.values()) {
      if (m.opaqueMesh) {
        m.opaqueMesh.geometry.dispose();
        this.worldGroup.remove(m.opaqueMesh);
      }
      if (m.glassMesh) {
        m.glassMesh.geometry.dispose();
        this.worldGroup.remove(m.glassMesh);
      }
    }
    this.chunkMeshes.clear();
    this.chunkData.clear();
    this.blockDamage.clear();
    this.modifiedBlocks.clear();
    this.modifiedByChunk.clear();
    this.lightBlocks.clear();
  }

  generate(seed = 42019, savedDiffs = null, centerX = 8, centerZ = 8, generatorVersion = CITY_GENERATOR_VERSION, movedCars = []) {
    this.clearAll();
    this.seed = seed;
    this.claimedParking = new Set(Array.isArray(movedCars) ? movedCars.map(car => car?.id) : []);
    this.generatorVersion = Number.isInteger(generatorVersion) && generatorVersion >= 1 && generatorVersion <= CITY_GENERATOR_VERSION
      ? generatorVersion : 1;
    this.sizeY = worldHeight(this.generatorVersion);

    // Index saved diffs by chunk for instant lookup during infinite streaming
    if (savedDiffs && typeof savedDiffs === 'object') {
      for (const [key, blockId] of Object.entries(savedDiffs)) {
        const [x, y, z] = key.split(',').map(Number);
        if (Number.isSafeInteger(x) && Number.isSafeInteger(y) && Number.isSafeInteger(z) &&
            y > 0 && y < this.sizeY && Number.isInteger(blockId) && Object.hasOwn(BLOCK_INFO, blockId)) {
          this.modifiedBlocks.set(key, blockId);
          const cKey = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
          let cMap = this.modifiedByChunk.get(cKey);
          if (!cMap) {
            cMap = new Map();
            this.modifiedByChunk.set(cKey, cMap);
          }
          cMap.set(key, blockId);
        }
      }
    }

    // Fast non-blocking startup: build immediate 3x3 visible ring around spawn (~15ms),
    // then stream outer chunks smoothly across frames with zero main-thread freeze!
    this.updateAround(centerX, centerZ, 9, 45, 0, 0, true);
  }

  // Smooth infinite wasteland heightfield (blended flat onto repeating highway grid)
  terrainHeight(wx, wz) {
    const roadY = 6;
    const distRoadX = Math.abs(posMod(wx - 8 + 48, 96) - 48);
    const distRoadZ = Math.abs(posMod(wz - 8 + 48, 96) - 48);
    const distToHighway = Math.min(distRoadX, distRoadZ);

    if (distToHighway <= 4) return roadY;

    const s = this.seed * 0.001;
    const wave =
      Math.sin(wx * 0.065 + s) * 1.9 +
      Math.cos(wz * 0.06 - s * 1.3) * 1.9 +
      Math.sin((wx + wz) * 0.035 + s * 0.7) * 1.4 +
      Math.cos((wx - wz) * 0.11) * 0.6;

    const blend = Math.min(1, Math.max(0, (distToHighway - 4) / 14));
    const h = Math.round(roadY + wave * blend);
    return Math.max(4, Math.min(12, h));
  }

  generateChunkData(cx, cz) {
    const cKey = `${cx},${cz}`;
    if (this.chunkData.has(cKey)) return;

    const blocks = new Uint8Array(CHUNK_SIZE * this.sizeY * CHUNK_SIZE);
    const lightKeys = new Set();
    const worldX0 = cx * CHUNK_SIZE;
    const worldZ0 = cz * CHUNK_SIZE;
    const maxY = this.sizeY;
    let highestY = 0;

    const setLocal = (lx, y, lz, b) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= maxY) return;
      const index = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
      const prev = blocks[index];
      blocks[index] = b;
      if (b !== BLOCK.AIR && y > highestY) highestY = y;
      if (!LIGHT_LUT[prev] && !LIGHT_LUT[b]) return;
      const key = `${worldX0 + lx},${y},${worldZ0 + lz}`;
      if (LIGHT_LUT[b]) {
        this.lightBlocks.set(key, { x: worldX0 + lx, y, z: worldZ0 + lz, blockId: b });
        lightKeys.add(key);
      } else if (lightKeys.has(key)) {
        this.lightBlocks.delete(key);
        lightKeys.delete(key);
      }
    };

    const getLocal = (lx, y, lz) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= maxY) return BLOCK.AIR;
      return blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
    };

    const parking = [];
    if (this.generatorVersion >= 2) {
      generateCityChunk(worldX0, worldZ0, setLocal, (x, z) => mulberry32(chunkSeed(this.seed, x, z)),
        this.generatorVersion, (x, y, z, dx, dz) => {
          // Keep partially dismantled vehicles from earlier saves as salvage.
          if (this.generatorVersion === 2 && !this.claimedParking.has(`${x},${z}`) && [-1, 0, 1].some(i => this.modifiedBlocks.has(`${x + i * dx},${y},${z + i * dz}`))) return false;
          if (Math.floor(x / CHUNK_SIZE) === cx && Math.floor(z / CHUNK_SIZE) === cz)
            parking.push({ id: `${x},${z}`, x: x + 0.5, y, z: z + 0.5, yaw: dx ? Math.PI / 2 : 0 });
          return true;
        });
    } else {
      this.generateLegacyChunk(cx, cz, worldX0, worldZ0, setLocal, getLocal);
    }

    // Reapply any saved player/zombie modifications in this chunk
    const savedMap = this.modifiedByChunk.get(cKey);
    if (savedMap) {
      for (const [key, blockId] of savedMap.entries()) {
        const [wx, wy, wz] = key.split(',').map(Number);
        setLocal(wx - worldX0, wy, wz - worldZ0, blockId);
      }
    }

    this.chunkData.set(cKey, { cx, cz, blocks, lightKeys, parking, maxY: highestY });
  }

  generateLegacyChunk(cx, cz, worldX0, worldZ0, setLocal, getLocal) {
    const rand = mulberry32(chunkSeed(this.seed, cx, cz));

    const roadY = 6;

    const isHighwayX = posMod(cx, 6) === 0;
    const isHighwayZ = posMod(cz, 6) === 0;
    const nearHighway =
      posMod(cx - 1, 6) === 0 ||
      posMod(cx + 1, 6) === 0 ||
      posMod(cz - 1, 6) === 0 ||
      posMod(cz + 1, 6) === 0;

    // 1. Base Terrain + Endless Highway Grid
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = worldX0 + lx;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wz = worldZ0 + lz;
        const onRoadX = isHighwayX && lx >= 5 && lx <= 10;
        const onRoadZ = isHighwayZ && lz >= 5 && lz <= 10;

        const h = (onRoadX || onRoadZ) ? roadY : this.terrainHeight(wx, wz);

        setLocal(lx, 0, lz, BLOCK.BEDROCK);
        for (let y = 1; y < h; y++) {
          setLocal(lx, y, lz, y <= 3 ? BLOCK.STONE : BLOCK.DIRT);
        }

        if (onRoadX || onRoadZ) {
          const isLine =
            (onRoadX && !onRoadZ && lx === 8 && posMod(wz, 4) < 2) ||
            (onRoadZ && !onRoadX && lz === 8 && posMod(wx, 4) < 2);
          setLocal(lx, roadY, lz, isLine ? BLOCK.ASPHALT_LINE : BLOCK.ASPHALT);
        } else {
          setLocal(lx, h, lz, rand() < 0.08 ? BLOCK.DIRT : BLOCK.GRASS_DEAD);
        }
      }
    }

    // 2. Crossroads Spawn Chunk (0, 0): torch, outdoor campfire, starter crate, barricades
    if (cx === 0 && cz === 0) {
      setLocal(4, roadY + 1, 4, BLOCK.TORCH);
      setLocal(2, roadY + 1, 4, BLOCK.CRATE);
      setLocal(2, roadY + 1, 2, BLOCK.CAMPFIRE);
      setLocal(11, roadY + 1, 4, BLOCK.BARRICADE);
      setLocal(11, roadY + 1, 3, BLOCK.BARRICADE);
    }

    // 3. Wrecked Cars on Highways
    if ((isHighwayX || isHighwayZ) && !(cx === 0 && cz === 0) && rand() < 0.42) {
      const y = roadY + 1;
      if (isHighwayX && !isHighwayZ) {
        const clx = rand() < 0.5 ? 6 : 8;
        const clz = 4 + Math.floor(rand() * 7);
        for (let dz = 0; dz < 4; dz++) {
          setLocal(clx, y, clz + dz, BLOCK.CAR_BODY);
          setLocal(clx + 1, y, clz + dz, BLOCK.CAR_BODY);
        }
        setLocal(clx, y + 1, clz + 1, BLOCK.GLASS);
        setLocal(clx + 1, y + 1, clz + 1, BLOCK.GLASS);
        setLocal(clx, y + 1, clz + 2, BLOCK.CAR_BODY);
        setLocal(clx + 1, y + 1, clz + 2, BLOCK.CAR_BODY);
      } else if (isHighwayZ && !isHighwayX) {
        const clx = 4 + Math.floor(rand() * 7);
        const clz = rand() < 0.5 ? 6 : 8;
        for (let dx = 0; dx < 4; dx++) {
          setLocal(clx + dx, y, clz, BLOCK.CAR_BODY);
          setLocal(clx + dx, y, clz + 1, BLOCK.CAR_BODY);
        }
        setLocal(clx + 1, y + 1, clz, BLOCK.GLASS);
        setLocal(clx + 1, y + 1, clz + 1, BLOCK.GLASS);
        setLocal(clx + 2, y + 1, clz, BLOCK.CAR_BODY);
        setLocal(clx + 2, y + 1, clz + 1, BLOCK.CAR_BODY);
      }
    }

    // 4. Proper Architectural Minecraft Buildings
    const isStarterRefuge = cx === -1 && cz === -1;
    const isSpawnTownCorner =
      (cx === -1 || cx === 1) && (cz === -1 || cz === 1);
    const ruinChance = isSpawnTownCorner ? 1.0 : nearHighway ? 0.44 : 0.16;

    if (!isHighwayX && !isHighwayZ && rand() < ruinChance) {
      const w = isStarterRefuge ? 8 : 7 + Math.floor(rand() * 3);
      const d = isStarterRefuge ? 8 : 7 + Math.floor(rand() * 3);
      const bx = 3 + Math.floor(rand() * Math.max(1, CHUNK_SIZE - w - 5));
      const bz = 3 + Math.floor(rand() * Math.max(1, CHUNK_SIZE - d - 5));
      const wallH = 4;
      const isBrickHouse = isStarterRefuge ? true : rand() < 0.6;
      const wallBlock = isBrickHouse ? BLOCK.BRICK : BLOCK.CONCRETE;
      const pillarBlock = isBrickHouse ? BLOCK.WOOD_LOG : BLOCK.STONE;
      const roofBlock = isBrickHouse ? BLOCK.PLANKS : BLOCK.STONE;
      const floorBlock = isBrickHouse ? BLOCK.PLANKS : BLOCK.CONCRETE;

      const baseY = nearHighway
        ? roadY
        : this.terrainHeight(worldX0 + bx + Math.floor(w / 2), worldZ0 + bz + Math.floor(d / 2));

      let doorSide = 'S';
      if (posMod(cx + 1, 6) === 0) doorSide = 'E';
      else if (posMod(cx - 1, 6) === 0) doorSide = 'W';
      else if (posMod(cz + 1, 6) === 0) doorSide = 'S';
      else if (posMod(cz - 1, 6) === 0) doorSide = 'N';
      else doorSide = ['N', 'S', 'E', 'W'][Math.floor(rand() * 4)];

      for (let lx = bx - 1; lx <= bx + w; lx++) {
        for (let lz = bz - 1; lz <= bz + d; lz++) {
          for (let y = 1; y <= baseY; y++) {
            const topMat = y === baseY ? BLOCK.GRASS_DEAD : BLOCK.STONE;
            setLocal(lx, y, lz, topMat);
          }
          for (let y = baseY + 1; y <= baseY + wallH + 3; y++) {
            setLocal(lx, y, lz, BLOCK.AIR);
          }
        }
      }

      for (let lx = bx; lx < bx + w; lx++) {
        for (let lz = bz; lz < bz + d; lz++) {
          const isBorder = lx === bx || lx === bx + w - 1 || lz === bz || lz === bz + d - 1;
          setLocal(lx, baseY, lz, isBorder ? BLOCK.STONE : floorBlock);
        }
      }

      const midX = bx + Math.floor(w / 2);
      const midZ = bz + Math.floor(d / 2);

      let doorX = midX;
      let doorZ = bz + d - 1;
      let outDX = 0;
      let outDZ = 1;
      if (doorSide === 'N') { doorX = midX; doorZ = bz; outDX = 0; outDZ = -1; }
      else if (doorSide === 'S') { doorX = midX; doorZ = bz + d - 1; outDX = 0; outDZ = 1; }
      else if (doorSide === 'W') { doorX = bx; doorZ = midZ; outDX = -1; outDZ = 0; }
      else if (doorSide === 'E') { doorX = bx + w - 1; doorZ = midZ; outDX = 1; outDZ = 0; }

      setLocal(doorX + outDX, baseY, doorZ + outDZ, BLOCK.STONE);
      setLocal(doorX + outDX, baseY + 1, doorZ + outDZ, BLOCK.AIR);
      setLocal(doorX + outDX, baseY + 2, doorZ + outDZ, BLOCK.AIR);
      setLocal(doorX + outDX, baseY + 3, doorZ + outDZ, BLOCK.AIR);

      for (let lx = bx; lx < bx + w; lx++) {
        for (let lz = bz; lz < bz + d; lz++) {
          const isEdgeX = lx === bx || lx === bx + w - 1;
          const isEdgeZ = lz === bz || lz === bz + d - 1;
          if (!isEdgeX && !isEdgeZ) continue;
          const isCorner = isEdgeX && isEdgeZ;
          const isDoor = lx === doorX && lz === doorZ;

          const isWindow =
            !isCorner &&
            !isDoor &&
            ((isEdgeZ && Math.abs(lx - midX) === 2) || (isEdgeX && Math.abs(lz - midZ) === 2));

          for (let dy = 1; dy <= wallH; dy++) {
            const y = baseY + dy;
            if (isCorner) {
              setLocal(lx, y, lz, pillarBlock);
              continue;
            }
            if (isDoor) {
              if (dy === 1) setLocal(lx, y, lz, BLOCK.DOOR_CLOSED);
              else if (dy === 2) setLocal(lx, y, lz, BLOCK.DOOR_TOP_CLOSED);
              else setLocal(lx, y, lz, wallBlock);
              continue;
            }
            if (isWindow && (dy === 2 || dy === 3)) {
              if (dy === 3 && !isStarterRefuge && rand() < 0.25) continue;
              setLocal(lx, y, lz, BLOCK.GLASS);
              continue;
            }
            setLocal(lx, y, lz, wallBlock);
          }
        }
      }

      const roofY = baseY + wallH + 1;
      for (let lx = bx - 1; lx <= bx + w; lx++) {
        for (let lz = bz - 1; lz <= bz + d; lz++) {
          const isOverhang = lx === bx - 1 || lx === bx + w || lz === bz - 1 || lz === bz + d;
          if (isOverhang) {
            setLocal(lx, roofY, lz, roofBlock);
          } else {
            setLocal(lx, roofY, lz, roofBlock);
            const isInner = lx > bx && lx < bx + w - 1 && lz > bz && lz < bz + d - 1;
            if (isInner && isBrickHouse) {
              setLocal(lx, roofY + 1, lz, BLOCK.PLANKS);
            }
          }
        }
      }

      const inClearX = doorX - outDX;
      const inClearZ = doorZ - outDZ;
      const interiorSpots = [
        [bx + 1, bz + 1],
        [bx + w - 2, bz + 1],
        [bx + 1, bz + d - 2],
        [bx + w - 2, bz + d - 2],
      ].filter(([sx, sz]) => !(sx === inClearX && sz === inClearZ));

      const crateCount = Math.min(interiorSpots.length, 2 + (rand() < 0.45 ? 1 : 0));
      for (let i = 0; i < crateCount; i++) {
        const [sx, sz] = interiorSpots[i];
        setLocal(sx, baseY + 1, sz, BLOCK.CRATE);
      }
      if (interiorSpots.length > crateCount && rand() < 0.7) {
        const [mx, mz] = interiorSpots[crateCount];
        setLocal(mx, baseY + 1, mz, BLOCK.METAL);
      }
      setLocal(midX, baseY + 1, midZ, BLOCK.TORCH);
      if (isStarterRefuge) {
        setLocal(bx + 1, baseY + 1, midZ, BLOCK.BED);
      }
    } else if (!isHighwayX && !isHighwayZ) {
      const treeCount = 1 + Math.floor(rand() * 3);
      for (let t = 0; t < treeCount; t++) {
        const tx = 3 + Math.floor(rand() * (CHUNK_SIZE - 6));
        const tz = 3 + Math.floor(rand() * (CHUNK_SIZE - 6));
        let sy = -1;
        for (let y = this.sizeY - 1; y >= 1; y--) {
          const b = getLocal(tx, y, tz);
          if (b === BLOCK.GRASS_DEAD || b === BLOCK.DIRT) {
            sy = y;
            break;
          }
          if (b !== BLOCK.AIR) break;
        }
        if (sy < 0) continue;

        const trunkH = 4 + Math.floor(rand() * 3);
        for (let dy = 1; dy <= trunkH; dy++) {
          setLocal(tx, sy + dy, tz, BLOCK.WOOD_LOG);
        }
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            for (let dy = trunkH - 1; dy <= trunkH + 1; dy++) {
              if (Math.abs(dx) + Math.abs(dz) > 3) continue;
              if (dx === 0 && dz === 0 && dy <= trunkH) continue;
              if (rand() < 0.65 && getLocal(tx + dx, sy + dy, tz + dz) === BLOCK.AIR) {
                setLocal(tx + dx, sy + dy, tz + dz, BLOCK.LEAVES_DEAD);
              }
            }
          }
        }
      }

      if (rand() < 0.65) {
        const rx = 2 + Math.floor(rand() * (CHUNK_SIZE - 4));
        const rz = 2 + Math.floor(rand() * (CHUNK_SIZE - 4));
        let sy = -1;
        for (let y = this.sizeY - 1; y >= 1; y--) {
          if (getLocal(rx, y, rz) === BLOCK.GRASS_DEAD) {
            sy = y + 1;
            break;
          }
          if (getLocal(rx, y, rz) !== BLOCK.AIR) break;
        }
        if (sy > 0) {
          const r = rand();
          if (r < 0.45) setLocal(rx, sy, rz, BLOCK.STONE);
          else if (r < 0.8) setLocal(rx, sy, rz, BLOCK.METAL);
          else setLocal(rx, sy, rz, BLOCK.CRATE);
        }
      }
    }
  }

  // Time-budgeted, direction-prioritized infinite chunk streaming (eliminates frame stutters on 60–360+ Hz!)
  updateAround(px, pz, maxMeshesPerFrame = 2, budgetMs = 2.4, dirX = 0, dirZ = 0, initialSync = false) {
    const pcx = Math.floor(px / CHUNK_SIZE);
    const pcz = Math.floor(pz / CHUNK_SIZE);
    const t0 = performance.now();

    // 1. Ensure chunk block data exists (prioritize nearest chunks first; cap by frame time budget!)
    const dataMaxR = initialSync ? 2 : DATA_RADIUS;
    const dataCap = initialSync ? 25 : Math.max(2, maxMeshesPerFrame * 2);
    const dataBudget = initialSync ? budgetMs : budgetMs * 0.48;
    let dataBuilt = 0;

    for (let i = 0; i < DATA_OFFSETS.length; i++) {
      const [dx, dz, , cheb] = DATA_OFFSETS[i];
      if (cheb > dataMaxR) continue;
      const cx = pcx + dx;
      const cz = pcz + dz;
      const cKey = `${cx},${cz}`;
      if (this.chunkData.has(cKey)) continue;
      this.generateChunkData(cx, cz);
      dataBuilt++;
      if (!initialSync && (dataBuilt >= dataCap || (performance.now() - t0) >= dataBudget)) break;
    }

    // 2. Build missing chunk meshes within RENDER_RADIUS (nearest & forward-looking first, strict time budget!)
    const renderMaxR = initialSync ? 1 : RENDER_RADIUS;
    let meshBuilt = 0;
    const hasDir = Math.abs(dirX) + Math.abs(dirZ) > 0.1;

    // Collect only missing buildable chunks (typically 0..5 during fast driving)
    let candidates = null;
    for (let i = 0; i < RENDER_OFFSETS.length; i++) {
      const [dx, dz, d2, cheb] = RENDER_OFFSETS[i];
      if (cheb > renderMaxR) continue;
      const cx = pcx + dx;
      const cz = pcz + dz;
      const cKey = `${cx},${cz}`;
      if (this.chunkMeshes.has(cKey)) continue;
      if (
        this.chunkData.has(cKey) &&
        this.chunkData.has(`${cx + 1},${cz}`) &&
        this.chunkData.has(`${cx - 1},${cz}`) &&
        this.chunkData.has(`${cx},${cz + 1}`) &&
        this.chunkData.has(`${cx},${cz - 1}`)
      ) {
        if (!hasDir || initialSync) {
          this.buildChunkMesh(cx, cz);
          meshBuilt++;
          if (!initialSync && (meshBuilt >= maxMeshesPerFrame || (performance.now() - t0) >= budgetMs)) break;
        } else {
          if (!candidates) candidates = [];
          const forwardDot = dx * dirX + dz * dirZ;
          // Strongly prioritize chunks ahead of player/vehicle and immediate neighbor chunks
          const score = d2 - forwardDot * 1.65;
          candidates.push([score, cx, cz]);
        }
      }
    }

    if (candidates) {
      candidates.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < candidates.length; i++) {
        this.buildChunkMesh(candidates[i][1], candidates[i][2]);
        meshBuilt++;
        if (meshBuilt >= maxMeshesPerFrame || (performance.now() - t0) >= budgetMs) break;
      }
    }

    // 3. Staggered unloading of far meshes (> RENDER_RADIUS + 1) so GPU dispose never spikes frames!
    let unloaded = 0;
    const unloadLimit = initialSync ? 999 : 2;
    for (const [cKey, m] of this.chunkMeshes.entries()) {
      const comma = cKey.indexOf(',');
      const cx = Number(cKey.slice(0, comma));
      const cz = Number(cKey.slice(comma + 1));
      if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > RENDER_RADIUS + 1) {
        if (m.opaqueMesh) {
          m.opaqueMesh.geometry.dispose();
          this.worldGroup.remove(m.opaqueMesh);
        }
        if (m.glassMesh) {
          m.glassMesh.geometry.dispose();
          this.worldGroup.remove(m.glassMesh);
        }
        this.chunkMeshes.delete(cKey);
        if (++unloaded >= unloadLimit) break;
      }
    }

    // 4. Unload very far chunk data (> UNLOAD_RADIUS) to keep RAM constant forever
    let dataUnloaded = 0;
    for (const [cKey, data] of this.chunkData.entries()) {
      if (Math.max(Math.abs(data.cx - pcx), Math.abs(data.cz - pcz)) > UNLOAD_RADIUS) {
        if (this.chunkMeshes.has(cKey)) continue;
        for (const lk of data.lightKeys) {
          this.lightBlocks.delete(lk);
        }
        this.chunkData.delete(cKey);
        if (!initialSync && ++dataUnloaded >= 3) break;
      }
    }
  }

  propRotation(x, y, z, block) {
    const side = BLOCK_INFO[block]?.windowSide;
    if (side !== undefined) return side;
    if (block === BLOCK.VINES) {
      // The mesh trails down a single face, following the nearest trunk or wall.
      const neighbors = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      const attached = neighbors.findIndex(([dx, dz]) => {
        const support = this.getBlock(x + dx, y, z + dz);
        return support !== BLOCK.LEAVES_DEAD && SOLID_LUT[support] === 1;
      });
      return attached >= 0 ? attached : (Math.imul(x, 29) ^ Math.imul(z, 19)) & 3;
    }
    const score = (dx, dz) => [-1, 1].reduce((value, sign) => {
      const bx = x + dx * sign, bz = z + dz * sign;
      return value + (this.isSolid(bx, y, bz) ? 3 : 0) + (this.isSolid(bx, y + 1, bz) ? 1 : 0) +
        (this.getBlock(bx + dx * sign, y, bz + dz * sign) === BLOCK.GLASS ? 1 : 0);
    }, 0);
    return score(1, 0) >= score(0, 1) ? 0 : 1;
  }

  propBounds(x, y, z, block) {
    const side = this.propRotation(x, y, z, block);
    const flat = block === BLOCK.VINES ? [0.08, 0.31] : [0.39, 0.60];
    const thickness = side >= 2 ? [1 - flat[1], 1 - flat[0]] : flat;
    return side % 2 === 0
      ? [x, y, z + thickness[0], x + 1, y + 1, z + thickness[1]]
      : [x + 1 - thickness[1], y, z, x + 1 - thickness[0], y + 1, z + 1];
  }

  pushModel(buf, { p, n, c, i: indices }, x, y, z, side = 0, tint = 1) {
    const vertCount = p.length / 3;
    const idxCount = indices.length;
    buf.ensureVerts(vertCount);
    buf.ensureIndices(idxCount);

    const start = buf.vCount;
    const pos = buf.pos;
    const nrm = buf.nrm;
    const col = buf.col;
    const uv = buf.uv;
    let pOff = start * 3;
    let uOff = start * 2;

    if (side === 0) {
      for (let i = 0; i < p.length; i += 3) {
        pos[pOff] = x + p[i];
        pos[pOff + 1] = y + p[i + 1];
        pos[pOff + 2] = z + p[i + 2];
        nrm[pOff] = n[i];
        nrm[pOff + 1] = n[i + 1];
        nrm[pOff + 2] = n[i + 2];
        col[pOff] = c[i] * tint;
        col[pOff + 1] = c[i + 1] * tint;
        col[pOff + 2] = c[i + 2] * tint;
        uv[uOff] = MODEL_U;
        uv[uOff + 1] = MODEL_V;
        pOff += 3;
        uOff += 2;
      }
    } else if (side === 1) {
      for (let i = 0; i < p.length; i += 3) {
        pos[pOff] = x + 1 - p[i + 2];
        pos[pOff + 1] = y + p[i + 1];
        pos[pOff + 2] = z + p[i];
        nrm[pOff] = -n[i + 2];
        nrm[pOff + 1] = n[i + 1];
        nrm[pOff + 2] = n[i];
        col[pOff] = c[i] * tint;
        col[pOff + 1] = c[i + 1] * tint;
        col[pOff + 2] = c[i + 2] * tint;
        uv[uOff] = MODEL_U;
        uv[uOff + 1] = MODEL_V;
        pOff += 3;
        uOff += 2;
      }
    } else if (side === 2) {
      for (let i = 0; i < p.length; i += 3) {
        pos[pOff] = x + 1 - p[i];
        pos[pOff + 1] = y + p[i + 1];
        pos[pOff + 2] = z + 1 - p[i + 2];
        nrm[pOff] = -n[i];
        nrm[pOff + 1] = n[i + 1];
        nrm[pOff + 2] = -n[i + 2];
        col[pOff] = c[i] * tint;
        col[pOff + 1] = c[i + 1] * tint;
        col[pOff + 2] = c[i + 2] * tint;
        uv[uOff] = MODEL_U;
        uv[uOff + 1] = MODEL_V;
        pOff += 3;
        uOff += 2;
      }
    } else {
      for (let i = 0; i < p.length; i += 3) {
        pos[pOff] = x + p[i + 2];
        pos[pOff + 1] = y + p[i + 1];
        pos[pOff + 2] = z + 1 - p[i];
        nrm[pOff] = n[i + 2];
        nrm[pOff + 1] = n[i + 1];
        nrm[pOff + 2] = -n[i];
        col[pOff] = c[i] * tint;
        col[pOff + 1] = c[i + 1] * tint;
        col[pOff + 2] = c[i + 2] * tint;
        uv[uOff] = MODEL_U;
        uv[uOff + 1] = MODEL_V;
        pOff += 3;
        uOff += 2;
      }
    }

    const idx = buf.idx;
    let iOff = buf.iCount;
    for (let k = 0; k < idxCount; k++) idx[iOff + k] = start + indices[k];
    buf.vCount += vertCount;
    buf.iCount += idxCount;
  }

  pushWindowPane(buf, x, y, z, side) {
    buf.ensureVerts(4);
    buf.ensureIndices(6);
    const base = buf.vCount;
    let pOff = base * 3;
    let uOff = base * 2;
    const pos = buf.pos;
    const nrm = buf.nrm;
    const col = buf.col;
    const uv = buf.uv;
    const nx = side ? -1 : 0;
    const nz = side ? 0 : 1;
    const coords = [[0.07, 0.07], [0.93, 0.07], [0.93, 0.93], [0.07, 0.93]];
    for (let k = 0; k < 4; k++) {
      const h = coords[k][0];
      const ht = coords[k][1];
      pos[pOff] = x + (side ? 0.5 : h);
      pos[pOff + 1] = y + ht;
      pos[pOff + 2] = z + (side ? h : 0.5);
      nrm[pOff] = nx;
      nrm[pOff + 1] = 0;
      nrm[pOff + 2] = nz;
      col[pOff] = 0.39;
      col[pOff + 1] = 0.58;
      col[pOff + 2] = 0.65;
      uv[uOff] = MODEL_U;
      uv[uOff + 1] = MODEL_V;
      pOff += 3;
      uOff += 2;
    }
    const idx = buf.idx;
    const iOff = buf.iCount;
    idx[iOff] = base; idx[iOff + 1] = base + 1; idx[iOff + 2] = base + 2;
    idx[iOff + 3] = base; idx[iOff + 4] = base + 2; idx[iOff + 5] = base + 3;
    buf.vCount += 4;
    buf.iCount += 6;
  }

  pushBox(buf, x0, y0, z0, x1, y1, z1, tileIdx, shadeScale = 1.0) {
    buf.ensureVerts(24);
    buf.ensureIndices(36);
    const u0 = (tileIdx % ATLAS_TILES) * INV_ATLAS + 0.0005;
    const v1 = 1 - Math.floor(tileIdx / ATLAS_TILES) * INV_ATLAS - 0.0005;
    const u1 = u0 + INV_ATLAS - 0.001;
    const v0 = v1 - INV_ATLAS + 0.001;

    const pos = buf.pos;
    const nrm = buf.nrm;
    const col = buf.col;
    const uv = buf.uv;
    const idx = buf.idx;

    let base = buf.vCount;
    let pOff = base * 3;
    let uOff = base * 2;
    let iOff = buf.iCount;

    const emitFace = (nx, ny, nz, s, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
      const sh = s * shadeScale;
      pos[pOff] = ax; pos[pOff + 1] = ay; pos[pOff + 2] = az;
      nrm[pOff] = nx; nrm[pOff + 1] = ny; nrm[pOff + 2] = nz;
      col[pOff] = sh; col[pOff + 1] = sh; col[pOff + 2] = sh;
      uv[uOff] = u0; uv[uOff + 1] = v0;

      pos[pOff + 3] = bx; pos[pOff + 4] = by; pos[pOff + 5] = bz;
      nrm[pOff + 3] = nx; nrm[pOff + 4] = ny; nrm[pOff + 5] = nz;
      col[pOff + 3] = sh; col[pOff + 4] = sh; col[pOff + 5] = sh;
      uv[uOff + 2] = u1; uv[uOff + 3] = v0;

      pos[pOff + 6] = cx; pos[pOff + 7] = cy; pos[pOff + 8] = cz;
      nrm[pOff + 6] = nx; nrm[pOff + 7] = ny; nrm[pOff + 8] = nz;
      col[pOff + 6] = sh; col[pOff + 7] = sh; col[pOff + 8] = sh;
      uv[uOff + 4] = u1; uv[uOff + 5] = v1;

      pos[pOff + 9] = dx; pos[pOff + 10] = dy; pos[pOff + 11] = dz;
      nrm[pOff + 9] = nx; nrm[pOff + 10] = ny; nrm[pOff + 11] = nz;
      col[pOff + 9] = sh; col[pOff + 10] = sh; col[pOff + 11] = sh;
      uv[uOff + 6] = u0; uv[uOff + 7] = v1;

      idx[iOff] = base; idx[iOff + 1] = base + 1; idx[iOff + 2] = base + 2;
      idx[iOff + 3] = base; idx[iOff + 4] = base + 2; idx[iOff + 5] = base + 3;

      base += 4;
      pOff += 12;
      uOff += 8;
      iOff += 6;
    };

    emitFace(0, 1, 0, 1.0, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0);
    emitFace(0, -1, 0, 0.55, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
    emitFace(1, 0, 0, 0.78, x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1);
    emitFace(-1, 0, 0, 0.78, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0);
    emitFace(0, 0, 1, 0.88, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
    emitFace(0, 0, -1, 0.88, x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0);

    buf.vCount = base;
    buf.iCount = iOff;
  }

  buildChunkMesh(cx, cz) {
    const cKey = `${cx},${cz}`;
    const chunk = this.chunkData.get(cKey);
    if (!chunk) return;

    const old = this.chunkMeshes.get(cKey);
    if (old) {
      if (old.opaqueMesh) {
        old.opaqueMesh.geometry.dispose();
        this.worldGroup.remove(old.opaqueMesh);
      }
      if (old.glassMesh) {
        old.glassMesh.geometry.dispose();
        this.worldGroup.remove(old.glassMesh);
      }
    }

    // Pre-fetch 3x3 neighbor block arrays once so inner loop has ZERO string allocations or Map lookups!
    const nbGrid = [
      this.chunkData.get(`${cx - 1},${cz - 1}`)?.blocks || null,
      this.chunkData.get(`${cx},${cz - 1}`)?.blocks || null,
      this.chunkData.get(`${cx + 1},${cz - 1}`)?.blocks || null,
      this.chunkData.get(`${cx - 1},${cz}`)?.blocks || null,
      chunk.blocks,
      this.chunkData.get(`${cx + 1},${cz}`)?.blocks || null,
      this.chunkData.get(`${cx - 1},${cz + 1}`)?.blocks || null,
      this.chunkData.get(`${cx},${cz + 1}`)?.blocks || null,
      this.chunkData.get(`${cx + 1},${cz + 1}`)?.blocks || null,
    ];
    const maxY = this.sizeY;
    const fastBlock = (lx, y, lz) => {
      if (y < 0) return BLOCK.BEDROCK;
      if (y >= maxY) return BLOCK.AIR;
      const gx = lx < 0 ? 0 : lx >= 16 ? 2 : 1;
      const gz = lz < 0 ? 0 : lz >= 16 ? 2 : 1;
      const arr = nbGrid[gz * 3 + gx];
      if (!arr) return y <= 5 ? BLOCK.STONE : BLOCK.AIR;
      return arr[(y << 8) | ((lz & 15) << 4) | (lx & 15)];
    };
    const fastOpaque = (lx, y, lz) => {
      if (y < 0) return 1;
      if (y >= maxY) return 0;
      const gx = lx < 0 ? 0 : lx >= 16 ? 2 : 1;
      const gz = lz < 0 ? 0 : lz >= 16 ? 2 : 1;
      const arr = nbGrid[gz * 3 + gx];
      if (!arr) return y <= 5 ? 1 : 0;
      return OPAQUE_LUT[arr[(y << 8) | ((lz & 15) << 4) | (lx & 15)]];
    };
    const fastPropRotation = (lx, y, lz, wx, wz, block) => {
      if (block === BLOCK.VINES) {
        let s = fastBlock(lx, y, lz - 1);
        if (s !== BLOCK.LEAVES_DEAD && SOLID_LUT[s]) return 0;
        s = fastBlock(lx + 1, y, lz);
        if (s !== BLOCK.LEAVES_DEAD && SOLID_LUT[s]) return 1;
        s = fastBlock(lx, y, lz + 1);
        if (s !== BLOCK.LEAVES_DEAD && SOLID_LUT[s]) return 2;
        s = fastBlock(lx - 1, y, lz);
        if (s !== BLOCK.LEAVES_DEAD && SOLID_LUT[s]) return 3;
        return (Math.imul(wx, 29) ^ Math.imul(wz, 19)) & 3;
      }
      let sx = 0;
      if (SOLID_LUT[fastBlock(lx - 1, y, lz)]) sx += 3;
      if (SOLID_LUT[fastBlock(lx - 1, y + 1, lz)]) sx += 1;
      if (fastBlock(lx - 2, y, lz) === BLOCK.GLASS) sx += 1;
      if (SOLID_LUT[fastBlock(lx + 1, y, lz)]) sx += 3;
      if (SOLID_LUT[fastBlock(lx + 1, y + 1, lz)]) sx += 1;
      if (fastBlock(lx + 2, y, lz) === BLOCK.GLASS) sx += 1;

      let sz = 0;
      if (SOLID_LUT[fastBlock(lx, y, lz - 1)]) sz += 3;
      if (SOLID_LUT[fastBlock(lx, y + 1, lz - 1)]) sz += 1;
      if (fastBlock(lx, y, lz - 2) === BLOCK.GLASS) sz += 1;
      if (SOLID_LUT[fastBlock(lx, y, lz + 1)]) sz += 3;
      if (SOLID_LUT[fastBlock(lx, y + 1, lz + 1)]) sz += 1;
      if (fastBlock(lx, y, lz + 2) === BLOCK.GLASS) sz += 1;
      return sx >= sz ? 0 : 1;
    };

    const opaque = SCRATCH_OPAQUE;
    const glass = SCRATCH_GLASS;
    opaque.reset();
    glass.reset();

    const worldX0 = cx * CHUNK_SIZE;
    const worldZ0 = cz * CHUNK_SIZE;
    const blocks = chunk.blocks;
    const scanMaxY = Math.min(maxY, (chunk.maxY ?? (maxY - 1)) + 1);

    for (let y = 0; y < scanMaxY; y++) {
      const yBase = y << 8;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const z = worldZ0 + lz;
        const yzBase = yBase | (lz << 4);
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const b = blocks[yzBase | lx];
          if (b === BLOCK.AIR) continue;
          const info = BLOCK_INFO[b];
          if (!info) continue;
          const x = worldX0 + lx;

          if (info.isWindow) {
            const side = info.windowSide ?? fastPropRotation(lx, y, lz, x, z, b);
            this.pushModel(opaque, urbanModels.window, x, y, z, side);
            this.pushWindowPane(glass, x, y, z, side);
            continue;
          }
          if (b === BLOCK.VINES) {
            this.pushModel(opaque, urbanModels.vine, x, y, z, fastPropRotation(lx, y, lz, x, z, b));
            continue;
          }
          if (b >= BLOCK.WRECK_HOOD_X && b <= BLOCK.WRECK_TRUNK_Z) {
            const variant = b - BLOCK.WRECK_HOOD_X;
            const rotation = Number(variant >= 3);
            const part = variant % 3;
            const centerX = x + (rotation ? 0 : 1 - part);
            const centerZ = z + (rotation ? 1 - part : 0);
            const tint = 0.86 + ((Math.imul(centerX, 13) ^ Math.imul(centerZ, 31)) & 3) * 0.08;
            this.pushModel(opaque, urbanModels['wreck_' + WRECK_PARTS[part]], x, y, z, rotation, tint);
            continue;
          }
          if (info.wreckCollider) {
            // Side-lane solid collision proxy for full-scale 2-wide realistic wrecked cars (mesh drawn by main strip)
            continue;
          }

          // Upgraded Blender 3D models for survival stations & urban props when present
          const propModelName = info.customMesh ? CUSTOM_PROP_MODEL[info.customMesh] : null;
          if (propModelName && urbanModels[propModelName]) {
            const rot = info.customMesh === 'bridge_rail_z' ? 1 : 0;
            this.pushModel(opaque, urbanModels[propModelName], x, y, z, rot);
            continue;
          }
          if (info.customMesh && info.customMesh.startsWith('bed_') && urbanModels.bed_head_prop && urbanModels.bed_foot_prop) {
            const isHead = info.customMesh.startsWith('bed_head');
            const alongX = info.customMesh.endsWith('_x');
            this.pushModel(opaque, isHead ? urbanModels.bed_head_prop : urbanModels.bed_foot_prop, x, y, z, alongX ? 3 : 0);
            continue;
          }

          let parts = BLOCK_MODELS[info.customMesh];
          if (info.isDoor) {
            const baseY = info.doorHalf === 'top' ? y - 1 : y;
            let scoreX = 0;
            let scoreZ = 0;
            for (const by of [baseY, baseY + 1]) {
              if (by < 0 || by >= this.sizeY) continue;
              const xb1 = fastBlock(lx - 1, by, lz);
              const xb2 = fastBlock(lx + 1, by, lz);
              const zb1 = fastBlock(lx, by, lz - 1);
              const zb2 = fastBlock(lx, by, lz + 1);
              if (SOLID_LUT[xb1] === 1 && !BLOCK_INFO[xb1]?.isDoor) scoreX++;
              if (SOLID_LUT[xb2] === 1 && !BLOCK_INFO[xb2]?.isDoor) scoreX++;
              if (SOLID_LUT[zb1] === 1 && !BLOCK_INFO[zb1]?.isDoor) scoreZ++;
              if (SOLID_LUT[zb2] === 1 && !BLOCK_INFO[zb2]?.isDoor) scoreZ++;
            }
            parts = doorModel(info.doorHalf === 'top', !info.solid, scoreX >= scoreZ);
          }
          if (parts) {
            for (let pi = 0; pi < parts.length; pi++) {
              const p = parts[pi];
              this.pushBox(opaque, x + p[0], y + p[1], z + p[2], x + p[3], y + p[4], z + p[5], p[6], p[7]);
            }
            continue;
          }

          const tone = 0.96 + ((Math.imul(x, 37) ^ Math.imul(y, 59) ^ Math.imul(z, 73)) & 7) * 0.01;
          const tileDef = info.tile;
          const isDarkGlass = b === BLOCK.GLASS_DARK;
          const targetBuf = isDarkGlass ? glass : opaque;

          for (let fi = 0; fi < 6; fi++) {
            const face = FACES[fi];
            const fdx = face.dir[0];
            const fdy = face.dir[1];
            const fdz = face.dir[2];
            const nlx = lx + fdx;
            const nly = y + fdy;
            const nlz = lz + fdz;
            const nb = fastBlock(nlx, nly, nlz);

            if ((isDarkGlass && nb === BLOCK.GLASS_DARK) || (b === BLOCK.WATER && nb === BLOCK.WATER)) continue;
            if (nb !== BLOCK.AIR && !TRANSPARENT_LUT[nb]) continue;

            const tileIdx = tileDef[face.name] ?? tileDef.all ?? 0;
            const u0 = (tileIdx % ATLAS_TILES) * INV_ATLAS + 0.0005;
            const vTop = 1 - Math.floor(tileIdx / ATLAS_TILES) * INV_ATLAS - 0.0005;
            const u1 = u0 + INV_ATLAS - 0.001;
            const vBot = vTop - INV_ATLAS + 0.001;

            targetBuf.ensureVerts(4);
            targetBuf.ensureIndices(6);
            const base = targetBuf.vCount;
            let pOff = base * 3;
            let uOff = base * 2;
            const pos = targetBuf.pos;
            const nrm = targetBuf.nrm;
            const col = targetBuf.col;
            const uv = targetBuf.uv;
            const corners = face.corners;
            const baseShade = face.shade * tone;

            let ao0 = 1, ao1 = 1, ao2 = 1, ao3 = 1;
            for (let ci = 0; ci < 4; ci++) {
              const c = corners[ci];
              pos[pOff] = x + c[0];
              pos[pOff + 1] = y + c[1];
              pos[pOff + 2] = z + c[2];
              nrm[pOff] = fdx;
              nrm[pOff + 1] = fdy;
              nrm[pOff + 2] = fdz;
              uv[uOff] = c[3] ? u1 : u0;
              uv[uOff + 1] = c[4] ? vBot : vTop;

              // Fast zero-allocation Minecraft per-vertex Ambient Occlusion
              let ao = 1;
              if (!isDarkGlass) {
                const sx = c[0] ? 1 : -1;
                const sy = c[1] ? 1 : -1;
                const sz = c[2] ? 1 : -1;
                let s1, s2, cr;
                if (fdy !== 0) {
                  s1 = fastOpaque(nlx + sx, nly, nlz);
                  s2 = fastOpaque(nlx, nly, nlz + sz);
                  cr = fastOpaque(nlx + sx, nly, nlz + sz);
                } else if (fdx !== 0) {
                  s1 = fastOpaque(nlx, nly + sy, nlz);
                  s2 = fastOpaque(nlx, nly, nlz + sz);
                  cr = fastOpaque(nlx, nly + sy, nlz + sz);
                } else {
                  s1 = fastOpaque(nlx + sx, nly, nlz);
                  s2 = fastOpaque(nlx, nly + sy, nlz);
                  cr = fastOpaque(nlx + sx, nly + sy, nlz);
                }
                ao = (s1 && s2) ? 0.56 : 1.0 - (s1 + s2 + cr) * 0.145;
              }
              if (ci === 0) ao0 = ao;
              else if (ci === 1) ao1 = ao;
              else if (ci === 2) ao2 = ao;
              else ao3 = ao;

              const sh = baseShade * ao;
              col[pOff] = sh;
              col[pOff + 1] = sh;
              col[pOff + 2] = sh;
              pOff += 3;
              uOff += 2;
            }

            const idx = targetBuf.idx;
            const iOff = targetBuf.iCount;
            if (ao0 + ao2 > ao1 + ao3) {
              idx[iOff] = base; idx[iOff + 1] = base + 1; idx[iOff + 2] = base + 2;
              idx[iOff + 3] = base; idx[iOff + 4] = base + 2; idx[iOff + 5] = base + 3;
            } else {
              idx[iOff] = base + 1; idx[iOff + 1] = base + 2; idx[iOff + 2] = base + 3;
              idx[iOff + 3] = base + 1; idx[iOff + 4] = base + 3; idx[iOff + 5] = base;
            }
            targetBuf.vCount += 4;
            targetBuf.iCount += 6;
          }
        }
      }
    }

    const makeMesh = (buf, mat, castShadow) => {
      const geom = buf.toGeometry();
      if (!geom) return null;
      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.worldGroup.add(mesh);
      return mesh;
    };

    this.chunkMeshes.set(cKey, {
      opaqueMesh: makeMesh(opaque, this.opaqueMaterial, true),
      glassMesh: makeMesh(glass, this.glassMaterial, false),
    });
  }

  raycast(origin, direction, maxDist = 5.2, solidOnly = false, skipFoliage = false) {
    const epsilon = 1e-8;
    const point = [origin.x, origin.y, origin.z];
    const vector = [direction.x, direction.y, direction.z];
    const step = vector.map((value) => Math.abs(value) <= epsilon ? 0 : Math.sign(value));
    if (!step.some(Boolean)) return null;

    const cell = point.map((value, axis) => {
      const boundary = Math.round(value);
      if (Math.abs(value - boundary) <= epsilon) return step[axis] < 0 ? boundary - 1 : boundary;
      return Math.floor(value);
    });
    const delta = step.map((sign, axis) => sign ? Math.abs(1 / vector[axis]) : Infinity);
    const next = step.map((sign, axis) => sign
      ? Math.max(0, (cell[axis] + (sign > 0 ? 1 : 0) - point[axis]) / vector[axis])
      : Infinity);
    const seam = step.reduce((mask, sign, axis) => !sign && Math.abs(point[axis] - cell[axis]) <= epsilon
      ? mask | (1 << axis)
      : mask, 0);

    const probe = (x, y, z, normalAxis, distance) => {
      const blockId = this.getBlock(x, y, z);
      if (blockId === BLOCK.AIR || blockId === BLOCK.WATER || (solidOnly && !SOLID_LUT[blockId])) return null;
      if (skipFoliage && (blockId === BLOCK.JUNGLE_BUSH || blockId === BLOCK.VINES)) return null;
      if (!solidOnly && (blockId === BLOCK.VINES || BLOCK_INFO[blockId]?.isWindow)) {
        const bounds = this.propBounds(x, y, z, blockId);
        let entry = distance, exit = maxDist;
        for (let axis = 0; axis < 3; axis++) {
          if (step[axis] === 0) {
            if (point[axis] < bounds[axis] || point[axis] > bounds[axis + 3]) return null;
            continue;
          }
          const a = (bounds[axis] - point[axis]) / vector[axis];
          const b = (bounds[axis + 3] - point[axis]) / vector[axis];
          const near = Math.min(a, b);
          exit = Math.min(exit, Math.max(a, b));
          if (near > entry) { entry = near; normalAxis = axis; }
          if (entry > exit + epsilon) return null;
        }
        distance = entry;
      }
      return {
        x, y, z, blockId, dist: distance,
        nx: normalAxis === 0 ? -step[0] : 0,
        ny: normalAxis === 1 ? -step[1] : 0,
        nz: normalAxis === 2 ? -step[2] : 0,
      };
    };
    const probeSeam = (x, y, z, normalAxis, distance) => {
      for (let other = seam; ; other = (other - 1) & seam) {
        const hit = probe(x - (other & 1), y - ((other >> 1) & 1), z - ((other >> 2) & 1), normalAxis, distance);
        if (hit || other === 0) return hit;
      }
    };

    const initial = probeSeam(cell[0], cell[1], cell[2], -1, 0);
    if (initial) return initial;
    for (let distance = Math.min(...next); distance <= maxDist; distance = Math.min(...next)) {
      let crossing = 0;
      for (let axis = 0; axis < 3; axis++) {
        if (next[axis] - distance <= epsilon) crossing |= 1 << axis;
      }
      if ((crossing & (crossing - 1)) !== 0) {
        for (const mask of [1, 2, 4, 3, 5, 6]) {
          if ((mask & crossing) !== mask || mask === crossing) continue;
          const axis = mask & 1 ? 0 : mask & 2 ? 1 : 2;
          const hit = probeSeam(
            cell[0] + (mask & 1 ? step[0] : 0),
            cell[1] + (mask & 2 ? step[1] : 0),
            cell[2] + (mask & 4 ? step[2] : 0),
            axis, distance,
          );
          if (hit) return hit;
        }
      }
      for (let axis = 0; axis < 3; axis++) {
        if (!(crossing & (1 << axis))) continue;
        cell[axis] += step[axis];
        next[axis] += delta[axis];
      }
      const axis = crossing & 1 ? 0 : crossing & 2 ? 1 : 2;
      const hit = probeSeam(cell[0], cell[1], cell[2], axis, distance);
      if (hit) return hit;
    }
    return null;
  }

  getModifiedBlocksObject() {
    const obj = {};
    for (const [k, v] of this.modifiedBlocks.entries()) {
      obj[k] = v;
    }
    return obj;
  }
}
