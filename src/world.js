import * as THREE from 'three';
import {
  BLOCK,
  BLOCK_INFO,
  CHUNK_SIZE,
  WORLD_SIZE_Y,
} from './constants.js';
import { ATLAS_TILES } from './textures.js';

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

    // Infinite chunk maps
    this.chunkData = new Map(); // "cx,cz" -> { cx, cz, blocks: Uint8Array, lightKeys: Set<string> }
    this.chunkMeshes = new Map(); // "cx,cz" -> { opaqueMesh, glassMesh }

    // Persistent edits indexed by chunkKey for O(1) chunk load lookup
    this.modifiedBlocks = new Map(); // "x,y,z" -> blockId
    this.modifiedByChunk = new Map(); // "cx,cz" -> Map<"x,y,z", blockId>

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
      opacity: 0.72,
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
      this.modifiedBlocks.set(key, blockId);
      let cMap = this.modifiedByChunk.get(cKey);
      if (!cMap) {
        cMap = new Map();
        this.modifiedByChunk.set(cKey, cMap);
      }
      cMap.set(key, blockId);
    }

    this.buildChunkMesh(cx, cz);
    // Rebuild adjacent chunk if edited on chunk boundary
    if (lx === 0) this.buildChunkMesh(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.buildChunkMesh(cx + 1, cz);
    if (lz === 0) this.buildChunkMesh(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.buildChunkMesh(cx, cz + 1);
  }

  damageKey(x, y, z) {
    const isDoorTop = BLOCK_INFO[this.getBlock(x, y, z)]?.doorHalf === 'top';
    return `${x},${isDoorTop ? y - 1 : y},${z}`;
  }

  // True 2-block-tall Minecraft Door helpers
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

  generate(seed = 42019, savedDiffs = null, centerX = 8, centerZ = 8) {
    this.clearAll();
    this.seed = seed;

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
    const rand = mulberry32(chunkSeed(this.seed, cx, cz));

    const worldX0 = cx * CHUNK_SIZE;
    const worldZ0 = cz * CHUNK_SIZE;
    const roadY = 6;

    const isHighwayX = posMod(cx, 6) === 0;
    const isHighwayZ = posMod(cz, 6) === 0;
    const nearHighway =
      posMod(cx - 1, 6) === 0 ||
      posMod(cx + 1, 6) === 0 ||
      posMod(cz - 1, 6) === 0 ||
      posMod(cz + 1, 6) === 0;

    const setLocal = (lx, y, lz, b) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= this.sizeY) return;
      blocks[this.localIdx(lx, y, lz)] = b;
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

    // 6. Reapply any saved player/zombie modifications in this chunk
    const savedMap = this.modifiedByChunk.get(cKey);
    if (savedMap) {
      for (const [key, blockId] of savedMap.entries()) {
        const [wx, wy, wz] = key.split(',').map(Number);
        setLocal(wx - worldX0, wy, wz - worldZ0, blockId);
      }
    }

    this.chunkData.set(cKey, { cx, cz, blocks, lightKeys });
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

  pushBox(buf, x0, y0, z0, x1, y1, z1, tileIdx, shadeScale = 1.0) {
    const u0 = (tileIdx % ATLAS_TILES) / ATLAS_TILES + 0.0005;
    const v1 = 1 - Math.floor(tileIdx / ATLAS_TILES) / ATLAS_TILES - 0.0005;
    const u1 = u0 + 1 / ATLAS_TILES - 0.001;
    const v0 = v1 - 1 / ATLAS_TILES + 0.001;

    const faces = [
      { s: 1.0, pts: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]] },
      { s: 0.55, pts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] },
      { s: 0.78, pts: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]] },
      { s: 0.78, pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
      { s: 0.88, pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
      { s: 0.88, pts: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] },
    ];

    for (const f of faces) {
      const base = buf.positions.length / 3;
      const sh = f.s * shadeScale;
      const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (let i = 0; i < 4; i++) {
        buf.positions.push(f.pts[i][0], f.pts[i][1], f.pts[i][2]);
        buf.normals.push(0, 1, 0);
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

          if (info.customMesh === 'torch') {
            this.pushBox(opaque, x + 0.42, y, z + 0.42, x + 0.58, y + 0.62, z + 0.58, 11, 0.9);
            this.pushBox(opaque, x + 0.38, y + 0.62, z + 0.38, x + 0.62, y + 0.86, z + 0.62, 16, 1.35);
            continue;
          }
          if (info.customMesh === 'campfire') {
            // Detailed 3D Minecraft Campfire: ring of 8 cobblestones + 4 crossed logs + glowing ember bed + 3-layer flame!
            const rocks = [
              [0.06, 0.36], [0.06, 0.56], [0.80, 0.36], [0.80, 0.56],
              [0.36, 0.06], [0.56, 0.06], [0.36, 0.80], [0.56, 0.80],
            ];
            for (const [rx, rz] of rocks) {
              this.pushBox(opaque, x + rx, y, z + rz, x + rx + 0.14, y + 0.14, z + rz + 0.14, 5, 0.82);
            }
            // Ash & glowing ember core
            this.pushBox(opaque, x + 0.22, y, z + 0.22, x + 0.78, y + 0.12, z + 0.78, 16, 1.15);
            // 4 stacked crossed oak logs
            this.pushBox(opaque, x + 0.14, y + 0.04, z + 0.24, x + 0.86, y + 0.22, z + 0.42, 8, 0.86);
            this.pushBox(opaque, x + 0.14, y + 0.04, z + 0.58, x + 0.86, y + 0.22, z + 0.76, 8, 0.86);
            this.pushBox(opaque, x + 0.24, y + 0.16, z + 0.14, x + 0.42, y + 0.34, z + 0.86, 8, 0.90);
            this.pushBox(opaque, x + 0.58, y + 0.16, z + 0.14, x + 0.76, y + 0.34, z + 0.86, 8, 0.90);
            // Multi-layered glowing 3D pixel flames
            this.pushBox(opaque, x + 0.26, y + 0.24, z + 0.26, x + 0.74, y + 0.56, z + 0.74, 16, 1.40);
            this.pushBox(opaque, x + 0.34, y + 0.46, z + 0.34, x + 0.66, y + 0.76, z + 0.66, 16, 1.55);
            this.pushBox(opaque, x + 0.42, y + 0.68, z + 0.42, x + 0.58, y + 0.90, z + 0.58, 15, 1.65);
            continue;
          }
          if (info.customMesh === 'bed') {
            // Detailed 3D Minecraft Bed: 4 carved oak legs + oak headboard/footboard + quilted mattress + raised 3D white pillow!
            // 4 legs
            this.pushBox(opaque, x + 0.04, y, z + 0.04, x + 0.18, y + 0.20, z + 0.18, 8, 0.82);
            this.pushBox(opaque, x + 0.82, y, z + 0.04, x + 0.96, y + 0.20, z + 0.18, 8, 0.82);
            this.pushBox(opaque, x + 0.04, y, z + 0.82, x + 0.18, y + 0.20, z + 0.96, 8, 0.82);
            this.pushBox(opaque, x + 0.82, y, z + 0.82, x + 0.96, y + 0.20, z + 0.96, 8, 0.82);
            // Wooden frame base
            this.pushBox(opaque, x + 0.04, y + 0.18, z + 0.04, x + 0.96, y + 0.30, z + 0.96, 11, 0.90);
            // Raised oak headboard & low footboard
            this.pushBox(opaque, x + 0.04, y + 0.20, z + 0.02, x + 0.96, y + 0.78, z + 0.12, 8, 0.92);
            this.pushBox(opaque, x + 0.04, y + 0.20, z + 0.88, x + 0.96, y + 0.48, z + 0.98, 8, 0.88);
            // Plush red quilted blanket mattress
            this.pushBox(opaque, x + 0.08, y + 0.30, z + 0.12, x + 0.92, y + 0.50, z + 0.88, 22, 1.02);
            // Fluffy raised 3D white linen pillow at head end
            this.pushBox(opaque, x + 0.14, y + 0.48, z + 0.14, x + 0.86, y + 0.63, z + 0.40, 23, 1.05);
            continue;
          }
          if (info.isDoor) {
            // Auto-align sleek thin 2-block-tall Minecraft Oak Door with surrounding walls!
            const wallAlongX =
              (this.isSolid(x - 1, y, z) && !BLOCK_INFO[this.getBlock(x - 1, y, z)]?.isDoor) ||
              (this.isSolid(x + 1, y, z) && !BLOCK_INFO[this.getBlock(x + 1, y, z)]?.isDoor);
            const tile = info.doorHalf === 'top' ? 21 : 17;
            const isOpen = b === BLOCK.DOOR_OPEN || b === BLOCK.DOOR_TOP_OPEN;

            if (wallAlongX) {
              if (!isOpen) {
                this.pushBox(opaque, x, y, z + 0.41, x + 1, y + 1, z + 0.59, tile, 0.96);
              } else {
                this.pushBox(opaque, x, y, z, x + 0.18, y + 1, z + 1, tile, 0.96);
              }
            } else {
              if (!isOpen) {
                this.pushBox(opaque, x + 0.41, y, z, x + 0.59, y + 1, z + 1, tile, 0.96);
              } else {
                this.pushBox(opaque, x, y, z, x + 1, y + 1, z + 0.18, tile, 0.96);
              }
            }
            continue;
          }

          const target = b === BLOCK.GLASS ? glass : opaque;

          for (const face of FACES) {
            const nx = x + face.dir[0];
            const ny = y + face.dir[1];
            const nz = z + face.dir[2];
            const nb = this.getBlock(nx, ny, nz);
            const nInfo = BLOCK_INFO[nb];

            if (nb !== BLOCK.AIR && nInfo && !nInfo.transparent) continue;
            if (b === BLOCK.GLASS && nb === BLOCK.GLASS) continue;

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
              if (b !== BLOCK.GLASS) {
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
              const sh = face.shade * ao;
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

  // Exact Voxel DDA Raycast (works at any infinite coordinate!)
  raycast(origin, direction, maxDist = 5.2, solidOnly = false) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;

    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;

    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

    let tMaxX = dx !== 0 ? ((dx > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX) : Infinity;
    let tMaxY = dy !== 0 ? ((dy > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY) : Infinity;
    let tMaxZ = dz !== 0 ? ((dz > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ) : Infinity;

    let nx = 0;
    let ny = 0;
    let nz = 0;
    let dist = 0;

    while (dist <= maxDist) {
      const b = this.getBlock(x, y, z);
      if (b !== BLOCK.AIR && (!solidOnly || BLOCK_INFO[b]?.solid)) {
        return { x, y, z, nx, ny, nz, blockId: b, dist };
      }

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        dist = tMaxX;
        tMaxX += tDeltaX;
        x += stepX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        dist = tMaxY;
        tMaxY += tDeltaY;
        y += stepY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        z += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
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
