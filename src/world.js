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
      opacity: 0.32,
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
    const lx = posMod(x, CHUNK_SIZE);
    const lz = posMod(z, CHUNK_SIZE);
    return chunk.blocks[this.localIdx(lx, y, lz)];
  }

  isSolid(x, y, z) {
    if (y < 0) return true;
    if (y >= this.sizeY) return false;
    const b = this.getBlock(x, y, z);
    return Boolean(BLOCK_INFO[b]?.solid);
  }

  isOpaqueForAO(x, y, z) {
    if (y < 0) return true;
    if (y >= this.sizeY) return false;
    const b = this.getBlock(x, y, z);
    if (b === BLOCK.AIR) return false;
    const info = BLOCK_INFO[b];
    return Boolean(info && info.solid && !info.transparent);
  }

  getTopBlockForMap(wx, wz) {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    for (let y = this.sizeY - 1; y >= 1; y--) {
      const b = this.getBlock(ix, y, iz);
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

    const lx = posMod(x, CHUNK_SIZE);
    const lz = posMod(z, CHUNK_SIZE);
    const key = `${x},${y},${z}`;

    chunk.blocks[this.localIdx(lx, y, lz)] = blockId;
    this.blockDamage.delete(key);

    if (BLOCK_INFO[blockId]?.light) {
      this.lightBlocks.set(key, { x, y, z, blockId });
      chunk.lightKeys.add(key);
    } else {
      this.lightBlocks.delete(key);
      chunk.lightKeys.delete(key);
    }

    if (recordDiff) {
      this.rememberBlock(x, y, z, blockId);
      this.onBlockEdit?.(x, y, z, blockId);
    }

    this.buildChunkMesh(cx, cz);
    // Rebuild adjacent chunk if edited on chunk boundary
    if (lx === 0) this.buildChunkMesh(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.buildChunkMesh(cx + 1, cz);
    if (lz === 0) this.buildChunkMesh(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.buildChunkMesh(cx, cz + 1);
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

    // Synchronously generate initial area around spawn so world is immediately visible
    this.updateAround(centerX, centerZ, 999);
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

    const setLocal = (lx, y, lz, b) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= this.sizeY) return;
      const index = this.localIdx(lx, y, lz);
      const wasLight = BLOCK_INFO[blocks[index]]?.light;
      blocks[index] = b;
      if (!wasLight && !BLOCK_INFO[b]?.light) return;
      const key = `${worldX0 + lx},${y},${worldZ0 + lz}`;
      if (BLOCK_INFO[b]?.light) {
        this.lightBlocks.set(key, { x: worldX0 + lx, y, z: worldZ0 + lz, blockId: b });
        lightKeys.add(key);
      } else if (lightKeys.has(key)) {
        this.lightBlocks.delete(key);
        lightKeys.delete(key);
      }
    };

    const getLocal = (lx, y, lz) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= this.sizeY) return BLOCK.AIR;
      return blocks[this.localIdx(lx, y, lz)];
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

    // 6. Reapply any saved player/zombie modifications in this chunk
    const savedMap = this.modifiedByChunk.get(cKey);
    if (savedMap) {
      for (const [key, blockId] of savedMap.entries()) {
        const [wx, wy, wz] = key.split(',').map(Number);
        setLocal(wx - worldX0, wy, wz - worldZ0, blockId);
      }
    }

    this.chunkData.set(cKey, { cx, cz, blocks, lightKeys, parking });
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

    // 4. Proper Architectural Minecraft Buildings (level foundations, 2-block-tall doors, roofs, clean interiors!)
    const isStarterRefuge = cx === -1 && cz === -1;
    const isSpawnTownCorner =
      (cx === -1 || cx === 1) && (cz === -1 || cz === 1);
    const ruinChance = isSpawnTownCorner ? 1.0 : nearHighway ? 0.44 : 0.16;

    if (!isHighwayX && !isHighwayZ && rand() < ruinChance) {
      const w = isStarterRefuge ? 8 : 7 + Math.floor(rand() * 3); // 7..9
      const d = isStarterRefuge ? 8 : 7 + Math.floor(rand() * 3);
      const bx = 3 + Math.floor(rand() * Math.max(1, CHUNK_SIZE - w - 5));
      const bz = 3 + Math.floor(rand() * Math.max(1, CHUNK_SIZE - d - 5));
      const wallH = 4;
      const isBrickHouse = isStarterRefuge ? true : rand() < 0.6;
      const wallBlock = isBrickHouse ? BLOCK.BRICK : BLOCK.CONCRETE;
      const pillarBlock = isBrickHouse ? BLOCK.WOOD_LOG : BLOCK.STONE;
      const roofBlock = isBrickHouse ? BLOCK.PLANKS : BLOCK.STONE;
      const floorBlock = isBrickHouse ? BLOCK.PLANKS : BLOCK.CONCRETE;

      // Match road elevation when near highway so buildings sit seamlessly flush with roads!
      const baseY = nearHighway
        ? roadY
        : this.terrainHeight(worldX0 + bx + Math.floor(w / 2), worldZ0 + bz + Math.floor(d / 2));

      // Orient door facing the nearest highway!
      let doorSide = 'S';
      if (posMod(cx + 1, 6) === 0) doorSide = 'E';
      else if (posMod(cx - 1, 6) === 0) doorSide = 'W';
      else if (posMod(cz + 1, 6) === 0) doorSide = 'S';
      else if (posMod(cz - 1, 6) === 0) doorSide = 'N';
      else doorSide = ['N', 'S', 'E', 'W'][Math.floor(rand() * 4)];

      // Smoothly level foundation pad (1 block margin around building)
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

      // Interior Floor + Cobblestone Foundation Rim
      for (let lx = bx; lx < bx + w; lx++) {
        for (let lz = bz; lz < bz + d; lz++) {
          const isBorder = lx === bx || lx === bx + w - 1 || lz === bz || lz === bz + d - 1;
          setLocal(lx, baseY, lz, isBorder ? BLOCK.STONE : floorBlock);
        }
      }

      const midX = bx + Math.floor(w / 2);
      const midZ = bz + Math.floor(d / 2);

      // Doorstep coordinates outside & clearance tile inside
      let doorX = midX;
      let doorZ = bz + d - 1;
      let outDX = 0;
      let outDZ = 1;
      if (doorSide === 'N') { doorX = midX; doorZ = bz; outDX = 0; outDZ = -1; }
      else if (doorSide === 'S') { doorX = midX; doorZ = bz + d - 1; outDX = 0; outDZ = 1; }
      else if (doorSide === 'W') { doorX = bx; doorZ = midZ; outDX = -1; outDZ = 0; }
      else if (doorSide === 'E') { doorX = bx + w - 1; doorZ = midZ; outDX = 1; outDZ = 0; }

      // Cobblestone doorstep outside doorway (always clear & walkable!)
      setLocal(doorX + outDX, baseY, doorZ + outDZ, BLOCK.STONE);
      setLocal(doorX + outDX, baseY + 1, doorZ + outDZ, BLOCK.AIR);
      setLocal(doorX + outDX, baseY + 2, doorZ + outDZ, BLOCK.AIR);
      setLocal(doorX + outDX, baseY + 3, doorZ + outDZ, BLOCK.AIR);

      // Build clean solid walls, corner pillars, framed glass windows & full 2-block-tall Oak Door!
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
              else setLocal(lx, y, lz, wallBlock); // solid lintel above door!
              continue;
            }
            if (isWindow && (dy === 2 || dy === 3)) {
              // Neat framed glass window (occasional broken upper pane for apocalypse vibe)
              if (dy === 3 && !isStarterRefuge && rand() < 0.25) continue;
              setLocal(lx, y, lz, BLOCK.GLASS);
              continue;
            }
            setLocal(lx, y, lz, wallBlock);
          }
        }
      }

      // Clean Architectural Roof (with 1-block wooden eaves overhang & zero floating orphan blocks!)
      const roofY = baseY + wallH + 1;
      for (let lx = bx - 1; lx <= bx + w; lx++) {
        for (let lz = bz - 1; lz <= bz + d; lz++) {
          const isOverhang = lx === bx - 1 || lx === bx + w || lz === bz - 1 || lz === bz + d;
          if (isOverhang) {
            setLocal(lx, roofY, lz, roofBlock);
          } else {
            // Solid ceiling + raised stepped roof cap in center
            setLocal(lx, roofY, lz, roofBlock);
            const isInner = lx > bx && lx < bx + w - 1 && lz > bz && lz < bz + d - 1;
            if (isInner && isBrickHouse) {
              setLocal(lx, roofY + 1, lz, BLOCK.PLANKS);
            }
          }
        }
      }

      // Interior Torch (so inside of houses is warm and readable!) + Supply Crates safely away from door!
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
      // Interior warm torch (campfires cannot be indoors!)
      setLocal(midX, baseY + 1, midZ, BLOCK.TORCH);
      if (isStarterRefuge) {
        setLocal(bx + 1, baseY + 1, midZ, BLOCK.BED);
      }
    } else if (!isHighwayX && !isHighwayZ) {
      // 5. Wasteland Nature: Dead Trees, Boulders, Scrap Metal & Outdoor Crates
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

      // Rocks / metal / occasional outdoor crate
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

  // Called every frame with player position: streams nearby chunks & unloads far chunks cleanly!
  updateAround(px, pz, maxMeshesPerFrame = 2) {
    const pcx = Math.floor(px / CHUNK_SIZE);
    const pcz = Math.floor(pz / CHUNK_SIZE);

    // 1. Ensure chunk block data exists within DATA_RADIUS (fast ~0.15ms each)
    let dataGenBudget = maxMeshesPerFrame > 10 ? 999 : 6;
    for (let r = 0; r <= DATA_RADIUS && dataGenBudget > 0; r++) {
      for (let dx = -r; dx <= r && dataGenBudget > 0; dx++) {
        for (let dz = -r; dz <= r && dataGenBudget > 0; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const cKey = `${cx},${cz}`;
          if (!this.chunkData.has(cKey)) {
            this.generateChunkData(cx, cz);
            dataGenBudget--;
          }
        }
      }
    }

    // 2. Build missing chunk meshes within RENDER_RADIUS (nearest first, budgeted to prevent stutters!)
    let meshBuilt = 0;
    for (let r = 0; r <= RENDER_RADIUS && meshBuilt < maxMeshesPerFrame; r++) {
      for (let dx = -r; dx <= r && meshBuilt < maxMeshesPerFrame; dx++) {
        for (let dz = -r; dz <= r && meshBuilt < maxMeshesPerFrame; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const cKey = `${cx},${cz}`;
          if (this.chunkMeshes.has(cKey)) continue;
          // Only mesh once chunk & its 4 immediate neighbors have data (zero border face holes!)
          if (
            this.chunkData.has(cKey) &&
            this.chunkData.has(`${cx + 1},${cz}`) &&
            this.chunkData.has(`${cx - 1},${cz}`) &&
            this.chunkData.has(`${cx},${cz + 1}`) &&
            this.chunkData.has(`${cx},${cz - 1}`)
          ) {
            this.buildChunkMesh(cx, cz);
            meshBuilt++;
          }
        }
      }
    }

    // 3. Unload far meshes (> RENDER_RADIUS + 1) to keep VRAM & draw calls constant
    for (const [cKey, m] of this.chunkMeshes.entries()) {
      const [cx, cz] = cKey.split(',').map(Number);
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
      }
    }

    // 4. Unload very far chunk data (> UNLOAD_RADIUS) to keep RAM constant forever
    for (const [cKey, data] of this.chunkData.entries()) {
      if (Math.max(Math.abs(data.cx - pcx), Math.abs(data.cz - pcz)) > UNLOAD_RADIUS) {
        for (const lk of data.lightKeys) {
          this.lightBlocks.delete(lk);
        }
        this.chunkData.delete(cKey);
      }
    }
  }

  propRotation(x, y, z, block) {
    if (block === BLOCK.VINES) {
      // The mesh trails down a single face, following the nearest trunk or wall.
      const neighbors = [[0,-1], [1,0], [0,1], [-1,0]];
      const attached = neighbors.findIndex(([dx,dz]) => {
        const support = this.getBlock(x + dx, y, z + dz);
        return support !== BLOCK.LEAVES_DEAD && Boolean(BLOCK_INFO[support]?.solid);
      });
      return attached >= 0 ? attached : (Math.imul(x,29) ^ Math.imul(z,19)) & 3;
    }
    const score = (dx, dz) => [-1,1].reduce((value, sign) => {
      const bx = x + dx * sign, bz = z + dz * sign;
      return value + (this.isSolid(bx,y,bz) ? 3 : 0) + (this.isSolid(bx,y+1,bz) ? 1 : 0) +
        (this.getBlock(bx + dx * sign,y,bz + dz * sign) === BLOCK.GLASS ? 1 : 0);
    }, 0);
    return score(1,0) >= score(0,1) ? 0 : 1;
  }

  propBounds(x, y, z, block) {
    const side = this.propRotation(x,y,z,block);
    const flat = block === BLOCK.VINES ? [.08,.31] : [.39,.60];
    const thickness = side >= 2 ? [1-flat[1],1-flat[0]] : flat;
    return side % 2 === 0
      ? [x,y,z+thickness[0],x+1,y+1,z+thickness[1]]
      : [x+1-thickness[1],y,z,x+1-thickness[0],y+1,z+1];
  }

  pushModel(buffer, {p,n,c,i:indices}, x, y, z, side = 0, tint = 1) {
    const u = ((MODEL_ATLAS_TILE % ATLAS_TILES) + .5) / ATLAS_TILES;
    const v = 1 - (Math.floor(MODEL_ATLAS_TILE / ATLAS_TILES) + .5) / ATLAS_TILES;
    const start = buffer.positions.length / 3;
    for (let i = 0; i < p.length; i += 3) {
      const px = p[i], pz = p[i+2], nx = n[i], nz = n[i+2];
      const localX = side === 0 ? px : side === 1 ? 1-pz : side === 2 ? 1-px : pz;
      const localZ = side === 0 ? pz : side === 1 ? px : side === 2 ? 1-pz : 1-px;
      buffer.positions.push(x+localX,y+p[i+1],z+localZ);
      buffer.normals.push(side === 0 ? nx : side === 1 ? -nz : side === 2 ? -nx : nz,
        n[i+1], side === 0 ? nz : side === 1 ? nx : side === 2 ? -nz : -nx);
      buffer.colors.push(c[i]*tint,c[i+1]*tint,c[i+2]*tint);
      buffer.uvs.push(u,v);
    }
    for (const index of indices) buffer.indices.push(start+index);
  }

  pushWindowPane(buffer, x, y, z, side) {
    const base = buffer.positions.length / 3;
    const u = ((MODEL_ATLAS_TILE % ATLAS_TILES) + .5) / ATLAS_TILES;
    const v = 1 - (Math.floor(MODEL_ATLAS_TILE / ATLAS_TILES) + .5) / ATLAS_TILES;
    for (const [h, height] of [[.07,.07],[.93,.07],[.93,.93],[.07,.93]]) {
      buffer.positions.push(x+(side ? .5 : h), y+height, z+(side ? h : .5));
      buffer.normals.push(side ? -1 : 0, 0, side ? 0 : 1);
      buffer.colors.push(.39,.58,.65);
      buffer.uvs.push(u,v);
    }
    buffer.indices.push(base,base+1,base+2,base,base+2,base+3);
  }

  pushBox(buf, x0, y0, z0, x1, y1, z1, tileIdx, shadeScale = 1.0) {
    const u0 = (tileIdx % ATLAS_TILES) / ATLAS_TILES + 0.0005;
    const v1 = 1 - Math.floor(tileIdx / ATLAS_TILES) / ATLAS_TILES - 0.0005;
    const u1 = u0 + 1 / ATLAS_TILES - 0.001;
    const v0 = v1 - 1 / ATLAS_TILES + 0.001;

    const faces = [
      { n: [0, 1, 0], s: 1.0, pts: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]] },
      { n: [0, -1, 0], s: 0.55, pts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] },
      { n: [1, 0, 0], s: 0.78, pts: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]] },
      { n: [-1, 0, 0], s: 0.78, pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
      { n: [0, 0, 1], s: 0.88, pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
      { n: [0, 0, -1], s: 0.88, pts: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] },
    ];

    for (const f of faces) {
      const base = buf.positions.length / 3;
      const sh = f.s * shadeScale;
      const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (let i = 0; i < 4; i++) {
        buf.positions.push(f.pts[i][0], f.pts[i][1], f.pts[i][2]);
        buf.normals.push(f.n[0], f.n[1], f.n[2]);
        buf.uvs.push(uvs[i][0], uvs[i][1]);
        buf.colors.push(sh, sh, sh);
      }
      buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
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

    const opaque = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
    const glass = { positions: [], normals: [], uvs: [], colors: [], indices: [] };

    const worldX0 = cx * CHUNK_SIZE;
    const worldZ0 = cz * CHUNK_SIZE;
    const blocks = chunk.blocks;

    for (let y = 0; y < this.sizeY; y++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const z = worldZ0 + lz;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const b = blocks[this.localIdx(lx, y, lz)];
          if (b === BLOCK.AIR) continue;
          const info = BLOCK_INFO[b];
          if (!info) continue;
          const x = worldX0 + lx;

          if (b === BLOCK.GLASS) {
            const side = this.propRotation(x,y,z,b);
            this.pushModel(opaque, urbanModels.window, x,y,z,side);
            this.pushWindowPane(glass,x,y,z,side);
            continue;
          }
          if (b === BLOCK.VINES) {
            this.pushModel(opaque, urbanModels.vine,x,y,z,this.propRotation(x,y,z,b));
            continue;
          }
          if (b >= BLOCK.WRECK_HOOD_X && b <= BLOCK.WRECK_TRUNK_Z) {
            const variant = b - BLOCK.WRECK_HOOD_X;
            const rotation = Number(variant >= 3);
            const part = variant % 3;
            const centerX = x + (rotation ? 0 : 1 - part);
            const centerZ = z + (rotation ? 1 - part : 0);
            const tint = .86 + ((Math.imul(centerX,13) ^ Math.imul(centerZ,31)) & 3) * .08;
            this.pushModel(opaque,urbanModels['wreck_' + WRECK_PARTS[part]],x,y,z,rotation,tint);
            continue;
          }

          let parts = BLOCK_MODELS[info.customMesh];
          if (info.isDoor) {
            const wallAlongX =
              (this.isSolid(x - 1, y, z) && !BLOCK_INFO[this.getBlock(x - 1, y, z)]?.isDoor) ||
              (this.isSolid(x + 1, y, z) && !BLOCK_INFO[this.getBlock(x + 1, y, z)]?.isDoor);
            parts = doorModel(info.doorHalf === 'top', !info.solid, wallAlongX);
          }
          if (parts) {
            for (const [x0, y0, z0, x1, y1, z1, tile, shade] of parts) {
              this.pushBox(opaque, x + x0, y + y0, z + z0, x + x1, y + y1, z + z1, tile, shade);
            }
            continue;
          }

          const target = opaque;
          const tone = 0.96 + ((Math.imul(x, 37) ^ Math.imul(y, 59) ^ Math.imul(z, 73)) & 7) * 0.01;

          for (const face of FACES) {
            const nx = x + face.dir[0];
            const ny = y + face.dir[1];
            const nz = z + face.dir[2];
            const nb = this.getBlock(nx, ny, nz);
            const nInfo = BLOCK_INFO[nb];

            if (nb !== BLOCK.AIR && nInfo && !nInfo.transparent) continue;

            const tileIdx = info.tile[face.name] ?? info.tile.all ?? 0;
            const u0 = (tileIdx % ATLAS_TILES) / ATLAS_TILES + 0.0005;
            const vTop = 1 - Math.floor(tileIdx / ATLAS_TILES) / ATLAS_TILES - 0.0005;
            const u1 = u0 + 1 / ATLAS_TILES - 0.001;
            const vBot = vTop - 1 / ATLAS_TILES + 0.001;

            const base = target.positions.length / 3;
            const aos = [1, 1, 1, 1];
            const fdx = face.dir[0];
            const fdy = face.dir[1];
            const fdz = face.dir[2];

            for (let ci = 0; ci < 4; ci++) {
              const c = face.corners[ci];
              target.positions.push(x + c[0], y + c[1], z + c[2]);
              target.normals.push(fdx, fdy, fdz);
              target.uvs.push(c[3] ? u1 : u0, c[4] ? vBot : vTop);

              // Minecraft-style per-vertex smooth Ambient Occlusion (0 FPS cost!)
              let ao = 1.0;
              {
                const sx = c[0] ? 1 : -1;
                const sy = c[1] ? 1 : -1;
                const sz = c[2] ? 1 : -1;
                let s1 = 0;
                let s2 = 0;
                let cr = 0;
                if (fdy !== 0) {
                  s1 = this.isOpaqueForAO(nx + sx, ny, nz) ? 1 : 0;
                  s2 = this.isOpaqueForAO(nx, ny, nz + sz) ? 1 : 0;
                  cr = this.isOpaqueForAO(nx + sx, ny, nz + sz) ? 1 : 0;
                } else if (fdx !== 0) {
                  s1 = this.isOpaqueForAO(nx, ny + sy, nz) ? 1 : 0;
                  s2 = this.isOpaqueForAO(nx, ny, nz + sz) ? 1 : 0;
                  cr = this.isOpaqueForAO(nx, ny + sy, nz + sz) ? 1 : 0;
                } else {
                  s1 = this.isOpaqueForAO(nx + sx, ny, nz) ? 1 : 0;
                  s2 = this.isOpaqueForAO(nx, ny + sy, nz) ? 1 : 0;
                  cr = this.isOpaqueForAO(nx + sx, ny + sy, nz) ? 1 : 0;
                }
                ao = (s1 && s2) ? 0.56 : 1.0 - (s1 + s2 + cr) * 0.145;
              }
              aos[ci] = ao;
              const sh = face.shade * ao * tone;
              target.colors.push(sh, sh, sh);
            }

            // Flip quad diagonal to eliminate AO interpolation artifacts
            if (aos[0] + aos[2] > aos[1] + aos[3]) {
              target.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
            } else {
              target.indices.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
            }
          }
        }
      }
    }

    const makeMesh = (buf, mat, castShadow) => {
      if (buf.positions.length === 0) return null;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
      geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
      geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
      geom.setIndex(buf.indices);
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
      if (blockId === BLOCK.AIR || (solidOnly && !BLOCK_INFO[blockId]?.solid)) return null;
      if (skipFoliage && (blockId === BLOCK.JUNGLE_BUSH || blockId === BLOCK.VINES)) return null;
      if (!solidOnly && (blockId === BLOCK.VINES || blockId === BLOCK.GLASS)) {
        const bounds = this.propBounds(x,y,z,blockId);
        let entry = distance, exit = maxDist;
        for (let axis = 0; axis < 3; axis++) {
          if (step[axis] === 0) {
            if (point[axis] < bounds[axis] || point[axis] > bounds[axis+3]) return null;
            continue;
          }
          const a = (bounds[axis]-point[axis])/vector[axis];
          const b = (bounds[axis+3]-point[axis])/vector[axis];
          const near = Math.min(a,b);
          exit = Math.min(exit,Math.max(a,b));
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
      // At an edge or corner, check every touched cell before stepping diagonally.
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
