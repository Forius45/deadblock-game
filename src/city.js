import { BLOCK, CHUNK_SIZE, WORLD_SIZE_Y } from './constants.js';
import { buildLegacyCityBlock } from './city-legacy.js';

export const CITY_GROUND = 6;
export const CITY_GENERATOR_VERSION = 7;
export const ANTIGRAVITY_CITY_VERSION = 4;
const ANTIGRAVITY_WORLD_HEIGHT = 36;

// Both releases used 3 on disk. The jungle release always stores shelf and chest state.
export function cityVersionFromSave(save) {
  const version = save.generatorVersion ?? 1;
  return version === 3 && Array.isArray(save.lootedShelves) && save.chests
    ? ANTIGRAVITY_CITY_VERSION : version;
}

export function worldHeight(version) {
  return version <= 3 ? 28 : version === ANTIGRAVITY_CITY_VERSION ? ANTIGRAVITY_WORLD_HEIGHT : WORLD_SIZE_Y;
}
export const CITY_BASE = { x: 1, z: 1 };
export const VILLAGE = { x: 8, z: -115 };
const COUNTRY_START = -96;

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

function addTree(set, treeX, baseY, treeZ, tall = false, rand = null, limit = ANTIGRAVITY_WORLD_HEIGHT, giant = false, rooted = false) {
  const trunkH = giant ? 7 + Math.floor(rand() * 3) : tall ? 4 + (rand && rand() < 0.5 ? 1 : 0) : 3;
  if (baseY + trunkH + 2 >= limit) return;
  for (let dy = 0; dy < trunkH; dy++) set(treeX, baseY + dy, treeZ, BLOCK.WOOD_LOG);
  const crownR = giant ? 3 : tall ? 2 : 1;
  if (giant) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      set(treeX + dx, baseY, treeZ + dz, BLOCK.WOOD_LOG);
      if (!rooted) set(treeX + dx, baseY + 1, treeZ + dz, BLOCK.VINES);
    }
  }
  for (let dx = -crownR; dx <= crownR; dx++) {
    for (let dz = -crownR; dz <= crownR; dz++) {
      if (tall && Math.abs(dx) === crownR && Math.abs(dz) === crownR) continue;
      set(treeX + dx, baseY + trunkH, treeZ + dz, BLOCK.LEAVES_DEAD);
      if (Math.abs(dx) + Math.abs(dz) <= crownR) {
        set(treeX + dx, baseY + trunkH + 1, treeZ + dz, BLOCK.LEAVES_DEAD);
      }
      if (tall && Math.abs(dx) + Math.abs(dz) <= 1) {
        set(treeX + dx, baseY + trunkH + 2, treeZ + dz, BLOCK.LEAVES_DEAD);
      }
      // Hanging jungle vines beneath outer canopy leaves
      if (rand && (Math.abs(dx) === crownR || Math.abs(dz) === crownR) && rand() < 0.34) {
        const vineLen = 1 + Math.floor(rand() * (giant ? 5 : 2));
        for (let v = 1; v <= vineLen; v++) {
          if (baseY + trunkH - v > baseY) set(treeX + dx, baseY + trunkH - v, treeZ + dz, BLOCK.VINES);
        }
      }
    }
  }
}

function buildLot(set, x0, z0, x1, z1, front, type, floors, random, version, styleRand) {
  const sr = styleRand || random;
  const expanded = version >= 5;
  const limit = worldHeight(version);

  // Choose varied visual building archetypes in city v3
  let style = type;
  if (version >= 3) {
    const r = sr();
    if (type === 'homes') {
      style = r < 0.36 ? 'cottage' : r < 0.68 ? 'townhouse' : 'apartments';
    } else if (type === 'shops') {
      style = r < 0.30 ? 'tower' : r < 0.50 ? 'clinic' : r < 0.72 ? 'apartments' : 'shops';
    } else {
      style = 'workshop';
    }
  }

  let actualFloors = floors;
  if (version >= 3) {
    if (style === 'tower') actualFloors = 5 + Math.floor(sr() * 2); // 5-6 stories tall ruined skyscraper!
    else if (style === 'apartments') actualFloors = 3 + Math.floor(sr() * 2); // 3-4 stories
    else if (style === 'cottage') actualFloors = 1 + (sr() < 0.45 ? 1 : 0);
    else if (style === 'townhouse') actualFloors = 2 + (sr() < 0.35 ? 1 : 0);
    else if (style === 'clinic') actualFloors = 1 + (sr() < 0.5 ? 1 : 0);
  }
  if (expanded) {
    if (style === 'tower') actualFloors += front === 'east' || front === 'south' ? 2 : 1;
    if (actualFloors === 1 && style === 'cottage') { x0++; x1--; }
    if (actualFloors === 1 && style === 'clinic') { z0++; z1--; }
  }
  const centerX = Math.floor((x0 + x1) / 2);
  const centerZ = Math.floor((z0 + z1) / 2);
  const doorX = front === 'west' ? x0 : front === 'east' ? x1 : centerX;
  const doorZ = front === 'north' ? z0 : front === 'south' ? z1 : centerZ;
  const maxSafeFloors = Math.floor((limit - 4 - CITY_GROUND) / FLOOR_HEIGHT);
  actualFloors = Math.max(1, Math.min(actualFloors, maxSafeFloors));

  const isResidential = style === 'cottage' || style === 'townhouse' || style === 'apartments' || style === 'homes';
  const facadeBase =
    style === 'cottage' ? BLOCK.PLASTER :
    style === 'clinic' ? BLOCK.PLASTER :
    style === 'townhouse' ? BLOCK.BRICK :
    style === 'workshop' ? BLOCK.METAL :
    style === 'tower' || style === 'apartments' || style === 'shops' ? BLOCK.CONCRETE :
    BLOCK.BRICK;
  const mossyFacade =
    facadeBase === BLOCK.BRICK ? BLOCK.MOSSY_BRICK :
    facadeBase === BLOCK.CONCRETE ? BLOCK.MOSSY_CONCRETE :
    facadeBase;
  const cornerMat =
    style === 'cottage' ? BLOCK.WOOD_LOG :
    style === 'townhouse' ? BLOCK.BRICK :
    BLOCK.CONCRETE;
  const floor = isResidential ? BLOCK.PLANKS : BLOCK.CONCRETE;
  const roof = CITY_GROUND + actualFloors * FLOOR_HEIGHT;
  const stairsSouth = version >= 3 && front === 'north';
  const overgrown = version >= 3 && (style === 'tower' || style === 'apartments' || sr() < 0.78);
  const ruinedTop = version >= 3 && (style === 'tower' || (style === 'apartments' && sr() < 0.55));
  const ruinCornerX = sr() < 0.5 ? x0 : x1;
  const ruinCornerZ = sr() < 0.5 ? z0 : z1;

  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      const sideX = x === x0 || x === x1;
      const sideZ = z === z0 || z === z1;
      const onWall = sideX || sideZ;
      const corner = sideX && sideZ;
      const rel = sideX ? z - z0 : x - x0;
      const onFront = front === 'west' ? x === x0 : front === 'east' ? x === x1 :
        front === 'north' ? z === z0 : z === z1;

      const windowBay = version >= 3
        ? (style === 'shops' && onFront ? rel >= 2 && rel <= 6
          : style === 'tower' || style === 'apartments' ? (rel >= 1 && rel <= 7 && rel % 2 === 1)
          : style === 'clinic' ? (rel === 2 || rel === 4 || rel === 6)
          : (rel === 2 || rel === 6))
        : (rel % 3 !== 1);

      set(x, CITY_GROUND, z, floor);
      for (let level = 0; level < actualFloors; level++) {
        const y = FIRST_FLOOR + level * FLOOR_HEIGHT;
        if (onWall) {
          const isStairWall = version >= 3 && actualFloors > 1 && level < actualFloors - 1 &&
            ((stairsSouth && z === z1) || (!stairsSouth && z === z0)) && x >= x0 + 2 && x <= x0 + 5;
          const door = level === 0 && x === doorX && z === doorZ;
          const isRuinedCell = ruinedTop && level === actualFloors - 1 &&
            Math.abs(x - ruinCornerX) <= 3 && Math.abs(z - ruinCornerZ) <= 3 && !isStairWall;

          if (isRuinedCell) {
            set(x, y, z, sr() < 0.55 ? mossyFacade : BLOCK.AIR);
            set(x, y + 1, z, BLOCK.AIR);
            set(x, y + 2, z, BLOCK.AIR);
          } else {
            const window = !corner && !isStairWall && (windowBay || (style === 'shops' && onFront && level === 0));
            const brokenGlass = version >= 3 && window && overgrown && level >= 1 && sr() < 0.24;
            const pickWall = () => (overgrown && sr() < (style === 'tower' ? 0.52 : 0.34) ? mossyFacade : facadeBase);
            const bandBlock = (style === 'townhouse' || style === 'clinic') && level > 0 ? BLOCK.CONCRETE : pickWall();

            set(x, y, z, door ? BLOCK.DOOR_CLOSED : corner ? cornerMat : bandBlock);
            set(x, y + 1, z, door ? BLOCK.DOOR_TOP_CLOSED : window ? (brokenGlass ? BLOCK.AIR : BLOCK.GLASS) : corner ? cornerMat : pickWall());
            set(x, y + 2, z, corner ? cornerMat : pickWall());
          }
        } else {
          set(x, y, z, BLOCK.AIR);
          set(x, y + 1, z, BLOCK.AIR);
          set(x, y + 2, z, BLOCK.AIR);
        }

        const topSlab = level === actualFloors - 1
          ? (style === 'cottage' ? BLOCK.PLANKS : overgrown && sr() < 0.45 ? BLOCK.MOSSY_CONCRETE : BLOCK.CONCRETE)
          : floor;
        const ruinedCeiling = ruinedTop && level === actualFloors - 1 &&
          Math.abs(x - ruinCornerX) <= 2 && Math.abs(z - ruinCornerZ) <= 2;
        set(x, y + 3, z, ruinedCeiling ? BLOCK.AIR : topSlab);
      }

      if (onWall && !(ruinedTop && Math.abs(x - ruinCornerX) <= 3 && Math.abs(z - ruinCornerZ) <= 3)) {
        const parapet = style === 'cottage' ? BLOCK.ROOF_SHINGLES
          : overgrown && sr() < 0.5 ? BLOCK.MOSSY_CONCRETE : BLOCK.CONCRETE;
        set(x, roof + 1, z, parapet);
      }
    }
  }

  // Distinct Roof Styles + Urban Jungle Rooftop Overgrowth!
  if (version >= 3) {
    if (style === 'cottage') {
      // Classic pitched terracotta-shingle roof + brick chimney!
      for (let x = x0 + 1; x <= x1 - 1; x++) {
        for (let z = z0 + 1; z <= z1 - 1; z++) {
          const edge = x === x0 + 1 || x === x1 - 1 || z === z0 + 1 || z === z1 - 1;
          set(x, roof + 1, z, edge ? BLOCK.ROOF_SHINGLES : BLOCK.PLANKS);
          if (!edge && x >= x0 + 2 && x <= x1 - 2 && z >= z0 + 2 && z <= z1 - 2) {
            set(x, roof + 2, z, BLOCK.ROOF_SHINGLES);
          }
        }
      }
      set(x0 + 2, roof + 2, z0 + 2, BLOCK.BRICK);
      set(x0 + 2, roof + 3, z0 + 2, BLOCK.BRICK);
    } else if (style === 'tower' || style === 'apartments') {
      // Cantilevered concrete balcony/ledge on tall ruins (inspired by reference images 1 & 3!)
      const ledgeY = FIRST_FLOOR + Math.min(actualFloors - 1, 2) * FLOOR_HEIGHT - 1;
      if (front === 'south' || front === 'north') {
        const outZ = front === 'south' ? z1 + 1 : z0 - 1;
        for (let lx = x0 + 2; lx <= x1 - 2; lx++) {
          set(lx, ledgeY, outZ, BLOCK.MOSSY_CONCRETE);
          if (lx === x0 + 2 || lx === x1 - 2 || lx % 2 === 0) set(lx, ledgeY + 1, outZ, BLOCK.CONCRETE);
          if (sr() < 0.65) {
            for (let drop = 1; drop <= 3; drop++) set(lx, ledgeY - drop, outZ, BLOCK.VINES);
          }
        }
      }
      // Rooftop jungle grass, ferns, and a small tree reclaiming the high-rise!
      for (let x = x0 + 1; x <= x1 - 1; x++) {
        for (let z = z0 + 1; z <= z1 - 1; z++) {
          if (ruinedTop && Math.abs(x - ruinCornerX) <= 2 && Math.abs(z - ruinCornerZ) <= 2) continue;
          if (sr() < 0.55) set(x, roof, z, BLOCK.GRASS_DEAD);
          if (sr() < 0.35 && roof + 1 < limit) set(x, roof + 1, z, BLOCK.JUNGLE_BUSH);
        }
      }
      if (roof + 5 < limit) {
        const tx = ruinCornerX === x0 ? x1 - 2 : x0 + 2;
        const tz = ruinCornerZ === z0 ? z1 - 2 : z0 + 2;
        addTree(set, tx, roof + 1, tz, false, sr, limit);
      }
      if (expanded && style === 'tower') {
        // Broken mechanical penthouse with a slim antenna against the skyline.
        for (let x = centerX - 1; x <= centerX + 1; x++) {
          for (let z = centerZ - 1; z <= centerZ + 1; z++) {
            set(x, roof + 1, z, BLOCK.MOSSY_CONCRETE);
            if (x !== centerX || z === centerZ) set(x, roof + 2, z, BLOCK.CONCRETE);
          }
        }
        for (let h = 3; h <= 5; h++) set(centerX, roof + h, centerZ, BLOCK.LAMP_POST);
      }
    } else if (style === 'townhouse') {
      // Decorative gable ridge + green rooftop bushes
      for (let x = x0; x <= x1; x++) {
        set(x, roof + 1, z0, BLOCK.MOSSY_BRICK);
        set(x, roof + 1, z1, BLOCK.MOSSY_BRICK);
      }
      for (let x = x0 + 2; x <= x1 - 2; x++) {
        if (sr() < 0.45) set(x, roof + 1, z0 + 2, BLOCK.JUNGLE_BUSH);
      }
    }

    // Draping exterior Jungle Vines cascading down facades (just like the 3 reference photos!)
    if (overgrown) {
      const vineDensity = style === 'tower' ? 0.52 : style === 'apartments' ? 0.42 : 0.24;
      const sides = [
        { fixed: z0 - 1, axis: 'x', skip: front === 'north' },
        { fixed: z1 + 1, axis: 'x', skip: front === 'south' },
        { fixed: x0 - 1, axis: 'z', skip: front === 'west' },
        { fixed: x1 + 1, axis: 'z', skip: front === 'east' },
      ];
      for (const s of sides) {
        const start = s.axis === 'x' ? x0 : z0;
        const end = s.axis === 'x' ? x1 : z1;
        for (let p = start + 1; p < end; p++) {
          if (sr() > vineDensity) continue;
          const isDoorColumn = s.skip && Math.abs(p - (s.axis === 'x' ? doorX : doorZ)) <= 1;
          const topY = roof;
          const minY = isDoorColumn ? FIRST_FLOOR + 3 : FIRST_FLOOR + Math.floor(sr() * 2);
          const length = Math.min(topY - minY, 2 + Math.floor(sr() * (actualFloors * 3)));
          for (let dy = 0; dy < length; dy++) {
            const vy = topY - dy;
            if (vy < minY || vy >= limit) continue;
            if (s.axis === 'x') set(p, vy, s.fixed, BLOCK.VINES);
            else set(s.fixed, vy, p, BLOCK.VINES);
          }
        }
      }
    }
  }

  const outsideX = front === 'west' ? -1 : front === 'east' ? 1 : 0;
  const outsideZ = front === 'north' ? -1 : front === 'south' ? 1 : 0;
  for (let distance = 1; distance <= 2; distance++) {
    set(doorX + outsideX * distance, CITY_GROUND, doorZ + outsideZ * distance, BLOCK.SIDEWALK);
  }
  if (style === 'shops') {
    for (let i = -1; i <= 1; i++) {
      set(doorX + outsideX + i * outsideZ, FIRST_FLOOR + 2, doorZ + outsideZ + i * outsideX,
        outsideZ ? BLOCK.AWNING_X : BLOCK.AWNING_Z);
    }
  }

  for (let level = 0; level < actualFloors; level++) {
    const y = FIRST_FLOOR + level * FLOOR_HEIGHT;
    const hasFlightUp = level < actualFloors - 1;
    const hasFlightDown = level > 0;
    const crateZ = stairsSouth ? z0 + 2 : z1 - 1;

    if (level === 0 || random() < 0.72) set(x0 + 1, y, crateZ, BLOCK.CRATE);

    if (isResidential && version >= 3) {
      const bedZ = stairsSouth ? z0 + 1 : z1 - 1;
      const wallZ = stairsSouth ? z0 + 3 : z1 - 3;
      const doorRoomZ = stairsSouth ? z0 + 2 : z1 - 2;
      set(x1 - 2, y, bedZ, BLOCK.BED_HEAD_X);
      set(x1 - 1, y, bedZ, BLOCK.BED_FOOT_X);
      for (let h = 0; h < 3; h++) {
        for (let x = x1 - 3; x < x1; x++) {
          set(x, y + h, wallZ, h === 1 && x === x1 - 2 ? BLOCK.GLASS : BLOCK.PLANKS);
        }
        set(x1 - 3, y + h, bedZ, BLOCK.PLANKS);
        if (h === 2) set(x1 - 3, y + h, doorRoomZ, BLOCK.PLANKS);
      }
      // Varied interior props: storage chest, furnace, searchable shelf, or bench!
      const propZ = stairsSouth ? z0 + 1 : z1 - 1;
      if (front !== 'west' && !(x0 + 2 === doorX - outsideX && propZ === doorZ - outsideZ)) {
        if (level === 0 && style === 'cottage') {
          set(x0 + 2, y, propZ, BLOCK.FURNACE);
          if (x0 + 3 !== doorX - outsideX) set(x0 + 3, y, propZ, BLOCK.CHEST);
        } else if (level === 0 && style === 'townhouse') {
          set(x0 + 2, y, propZ, BLOCK.CHEST);
          if (x0 + 3 !== doorX - outsideX) set(x0 + 3, y, propZ, BLOCK.SHELF);
        } else {
          set(x0 + 2, y, propZ, sr() < 0.55 ? BLOCK.SHELF : BLOCK.BENCH);
        }
      }
    } else if ((style === 'shops' || style === 'clinic' || style === 'tower') && version >= 3) {
      const shelfZ = stairsSouth ? z0 + 1 : z1 - 1;
      set(x1 - 1, y, shelfZ, BLOCK.SHELF);
      set(x1 - 2, y, shelfZ, BLOCK.SHELF);
      if (style === 'shops' || style === 'clinic') {
        const midShelfZ = stairsSouth ? z0 + 2 : z1 - 2;
        if (!(x1 - 1 === doorX - outsideX && midShelfZ === doorZ - outsideZ)) {
          set(x1 - 1, y, midShelfZ, BLOCK.SHELF);
        }
      }
      if (level === 0 && front !== 'south' && !stairsSouth) set(x0 + 3, y, z1 - 1, BLOCK.SHELF);
      if (style === 'tower' && level === actualFloors - 1) set(x0 + 2, y, shelfZ, BLOCK.CHEST);
    } else if (style === 'workshop' && version >= 3) {
      set(x1 - 1, y, z1 - 1, BLOCK.WORKBENCH);
      set(x1 - 2, y, z1 - 1, BLOCK.FURNACE);
      set(x1 - 1, y, z0 + 1, BLOCK.SHELF);
      set(x1 - 2, y, z0 + 1, BLOCK.SHELF);
      if (front !== 'south') set(x0 + 2, y, z1 - 1, BLOCK.CHEST);
    } else {
      set(x1 - 1, y, z1 - 1, type === 'homes' ? BLOCK.BED : BLOCK.SHELF);
    }

    // Interior torch on clear wall corner
    const torchX = stairsSouth ? x0 + 1 : x1 - 1;
    const torchZ = stairsSouth ? z0 + 1 : z1 - 2;
    if (!(torchX === x1 - 1 && isResidential && version >= 3 && !stairsSouth)) {
      set(torchX, y, torchZ, BLOCK.TORCH);
    } else {
      set(x0 + 1, y, z1 - 2, BLOCK.TORCH);
    }

    // Safety guardrail along stairwell opening on top floor
    if (version >= 3 && hasFlightDown && !hasFlightUp) {
      const prevReturning = (level - 1) % 2 === 1;
      const railZ = stairsSouth
        ? (prevReturning ? z0 + 3 : z0 + 5)
        : (prevReturning ? z0 + 5 : z0 + 3);
      for (let rx = x0 + 2; rx <= x0 + 4; rx++) {
        set(rx, y, railZ, BLOCK.PLANKS);
      }
    }

    if (!hasFlightUp) continue;
    const returning = version >= 3 && level % 2 === 1;
    const flightZ = version >= 3
      ? (stairsSouth ? z0 + (returning ? 4 : 6) : z0 + (returning ? 3 : 1))
      : z0 + (level % 2 === 0 ? 2 : 5);
    for (let step = 0; step < FLOOR_HEIGHT; step++) {
      for (let width = 0; width < 2; width++) {
        const x = returning ? x0 + 5 - step : x0 + 2 + step;
        const z = flightZ + width;
        if (version >= 3) {
          for (let clearY = 0; clearY < FLOOR_HEIGHT; clearY++) set(x, y + clearY, z, BLOCK.AIR);
          if (step > 0) set(x, y + step - 1, z, floor);
          set(x, y + step, z, returning ? BLOCK.STAIRS_WEST : BLOCK.STAIRS_EAST);
        } else {
          for (let height = 0; height <= step; height++) set(x, y + height, z, floor);
          if (step === 1 || step === 2) set(x, y + FLOOR_HEIGHT - 1, z, BLOCK.AIR);
        }
      }
    }
    if (version >= 3) {
      const approachX = returning ? x0 + 6 : x0 + 1;
      const landingX = returning ? x0 + 1 : x0 + 6;
      for (let width = 0; width < 2; width++) {
        const z = flightZ + width;
        for (let h = 0; h < 3; h++) set(approachX, y + h, z, BLOCK.AIR);
        set(landingX, y + FLOOR_HEIGHT - 1, z, floor);
      }
    }
  }

  // Guarantee the cell directly inside & outside the front door is completely clear
  const insideDoorX = doorX - outsideX;
  const insideDoorZ = doorZ - outsideZ;
  if (version >= 3) {
    set(insideDoorX, FIRST_FLOOR, insideDoorZ, BLOCK.AIR);
    set(insideDoorX, FIRST_FLOOR + 1, insideDoorZ, BLOCK.AIR);
    set(insideDoorX, FIRST_FLOOR + 2, insideDoorZ, BLOCK.AIR);
    set(doorX + outsideX, FIRST_FLOOR, doorZ + outsideZ, BLOCK.AIR);
    set(doorX + outsideX, FIRST_FLOOR + 1, doorZ + outsideZ, BLOCK.AIR);
  }

  if (style === 'shops' || style === 'workshop') set(x1 - 1, roof + 1, z0 + 1, BLOCK.DUMPSTER);
}

function streetLamp(set, x, z) {
  set(x, FIRST_FLOOR, z, BLOCK.LAMP_POST);
  set(x, FIRST_FLOOR + 1, z, BLOCK.LAMP_POST);
  set(x, FIRST_FLOOR + 2, z, BLOCK.STREETLIGHT);
}

function park(set, x0, z0, x1, z1, starter, rand, version) {
  const x = Math.floor((x0 + x1) / 2);
  const z = Math.floor((z0 + z1) / 2);
  for (let i = x0; i <= x1; i++) set(i, CITY_GROUND, z, BLOCK.SIDEWALK);
  for (let i = z0; i <= z1; i++) set(x, CITY_GROUND, i, BLOCK.SIDEWALK);
  // Lush overgrown jungle park trees with hanging vines!
  const trees = [[x0 + 1, z0 + 1], [x1 - 1, z0 + 1], [x0 + 1, z1 - 1]];
  const giant = version >= 5 && !starter;
  for (const [index, [treeX, treeZ]] of trees.entries()) {
    addTree(set, treeX, FIRST_FLOOR, treeZ, true, rand, worldHeight(version), giant && index === 0, version >= 7);
  }
  // Wild ferns & jungle bushes reclaiming the park grass
  for (let px = x0; px <= x1; px++) {
    for (let pz = z0; pz <= z1; pz++) {
      if (px === x || pz === z) continue;
      if (version >= 5 && trees.some(([tx, tz]) => Math.abs(px - tx) + Math.abs(pz - tz) <= (giant ? 1 : 0))) continue;
      if (px >= x1 - 2 && pz >= z1 - 2 && starter) continue;
      if (rand && rand() < 0.34) set(px, FIRST_FLOOR, pz, BLOCK.JUNGLE_BUSH);
    }
  }
  set(x + 1, FIRST_FLOOR, z - 1, BLOCK.BENCH);
  set(x - 1, FIRST_FLOOR, z + 1, BLOCK.BENCH);
  if (starter) {
    set(x1 - 1, FIRST_FLOOR, z1 - 1, BLOCK.CAMPFIRE);
    set(x, FIRST_FLOOR, z1 - 1, BLOCK.CRATE);
    set(x1 - 1, FIRST_FLOOR, z, BLOCK.TORCH);
    set(x1 - 2, FIRST_FLOOR, z1 - 1, BLOCK.CHEST);
    set(x1 - 1, FIRST_FLOOR, z1 - 2, BLOCK.WORKBENCH);
  }
}

function paintVillage(set, randomAt) {
  const rng = randomAt(173, -81);
  const cottage = () => .14;
  for (const [x, z, front] of [[-9,-116,'east'],[-8,-130,'east'],[17,-111,'west'],[19,-128,'west']]) {
    const lot = randomAt(x - 50, z + 21);
    buildLot(set, x, z, x + 8, z + 8, front, 'homes', 1, lot, 6, cottage);
    const pathZ = z + 4;
    const from = front === 'east' ? x + 9 : 11;
    const to = front === 'east' ? 5 : x - 1;
    for (let px = from; px <= to; px++) set(px, CITY_GROUND, pathZ, BLOCK.SIDEWALK);
  }
  buildLot(set, -11, -148, -3, -140, 'east', 'workshop', 1, rng, 6, rng);
  for (let x = -2; x <= 5; x++) set(x, CITY_GROUND, -144, BLOCK.SIDEWALK);
  for (let x = 17; x <= 29; x++) {
    for (let z = -147; z <= -137; z++) {
      if (z === -137 || z === -147 || x === 17 || x === 29) {
        if (!(x === 17 && z === -142)) set(x, FIRST_FLOOR, z, BLOCK.BARRICADE);
      } else {
        set(x, CITY_GROUND, z, x % 3 ? BLOCK.DIRT : BLOCK.GRASS_DEAD);
        if (x % 3 === 0 && rng() < .58) set(x, FIRST_FLOOR, z, BLOCK.JUNGLE_BUSH);
      }
    }
  }
  set(14, FIRST_FLOOR, -116, BLOCK.CRATE);
  set(13, FIRST_FLOOR, -116, BLOCK.WORKBENCH);
  set(15, FIRST_FLOOR, -116, BLOCK.CHEST);
  set(15, FIRST_FLOOR, -117, BLOCK.CHEST);
  set(12, FIRST_FLOOR, -118, BLOCK.VILLAGE_SIGN);
}

function buildCountryChunk(originX, originZ, set, randomAt, version) {
  const cx = Math.floor(originX / CHUNK_SIZE), cz = Math.floor(originZ / CHUNK_SIZE);
  for (let bx = cx - 1; bx <= cx + 1; bx++) {
    for (let bz = cz - 1; bz <= cz + 1; bz++) {
      if (bz * CHUNK_SIZE >= COUNTRY_START) continue;
      const rng = randomAt(bx + 352, bz + 524);
      for (let i = 0; i < 10; i++) {
        const x = bx * CHUNK_SIZE + 1 + Math.floor(rng() * 14);
        const z = bz * CHUNK_SIZE + 1 + Math.floor(rng() * 14);
        if (Math.abs(x - VILLAGE.x) < 5 || (x >= -14 && x <= 32 && z >= -150 && z <= -100)) continue;
        addTree(set, x, FIRST_FLOOR, z, true, rng, WORLD_SIZE_Y, i < 2, version >= 7);
        if (rng() < .5) set(x + 1, FIRST_FLOOR, z, BLOCK.JUNGLE_BUSH);
      }
    }
  }
  if (originX >= -32 && originX <= 32 && originZ >= -160 && originZ <= -96) paintVillage(set, randomAt);
}

function streetWreck(set, x, z, alongX) {
  const parts = alongX
    ? [BLOCK.WRECK_HOOD_X, BLOCK.WRECK_CABIN_X, BLOCK.WRECK_TRUNK_X]
    : [BLOCK.WRECK_HOOD_Z, BLOCK.WRECK_CABIN_Z, BLOCK.WRECK_TRUNK_Z];
  parts.forEach((block, i) => set(x + (alongX ? i : 0), FIRST_FLOOR, z + (alongX ? 0 : i), block));
}

function buildCityBlock(set, bx, bz, randomAt, version, registerCar) {
  const x = STREET_OFFSET + bx * STREET_INTERVAL;
  const z = STREET_OFFSET + bz * STREET_INTERVAL;
  const random = randomAt(bx + 1237, bz - 439);
  const floraRand = randomAt(bx * 31 + 521, bz * 37 - 911);
  const district = randomAt(Math.floor(bx / 3) - 79, Math.floor(bz / 3) + 341)();
  const central = Math.abs(bx) <= 1 && Math.abs(bz) <= 1;
  const jungle = version >= 5 && !central && randomAt(bx + 309, bz - 913)() < 0.18;
  for (let lotX = 0; lotX < 2; lotX++) {
    for (let lotZ = 0; lotZ < 2; lotZ++) {
      const [left, right] = LOT_SPANS[lotX];
      const [north, south] = LOT_SPANS[lotZ];
      const starter = bx === -1 && bz === -1 && lotX === 1 && lotZ === 1;
      const plaza = bx === 0 && bz === 0 && lotX === 0 && lotZ === 0;
      const styleRand = randomAt(bx * 17 + lotX * 7 + 53, bz * 19 + lotZ * 11 - 29);
      if (starter || plaza || (jungle && lotX === 0) || random() < 0.16) {
        park(set, x + left, z + north, x + right, z + south, starter, styleRand, version);
      } else {
        const type = central && (lotX === lotZ || random() < 0.5) ? 'shops' :
          district < 0.24 ? 'workshop' : district < 0.72 ? 'homes' : 'shops';
        const front = random() < 0.5 ? (lotX === 0 ? 'west' : 'east') : (lotZ === 0 ? 'north' : 'south');
        const floors = type === 'workshop' ? 1 : type === 'homes' ? 1 + Math.floor(random() * 2) : 2 + Math.floor(random() * 2);
        buildLot(set, x + left, z + north, x + right, z + south, front, type, floors, random, version, styleRand);
      }
    }
  }

  // Urban jungle greenery creeping across sidewalks & alleyways!
  if (version >= 3) {
    for (let i = 0; i < 14; i++) {
      const gx = x + 4 + Math.floor(floraRand() * 24);
      const gz = z + 4 + Math.floor(floraRand() * 24);
      const onAlley = (gx >= x + 15 && gx <= x + 17) || (gz >= z + 15 && gz <= z + 17);
      const onCurb = gx === x + 4 || gx === x + 28 || gz === z + 4 || gz === z + 28;
      if (onAlley || onCurb) {
        if (onAlley && floraRand() < 0.65) set(gx, CITY_GROUND, gz, BLOCK.GRASS_DEAD);
        set(gx, FIRST_FLOOR, gz, BLOCK.JUNGLE_BUSH);
      }
    }
    // Occasional overgrown jungle tree along wide alley intersections
    if (floraRand() < 0.65) {
      addTree(set, x + 16, FIRST_FLOOR, z + 16, true, floraRand, worldHeight(version), jungle, version >= 7);
    }
  }

  streetLamp(set, x + 5, z + 5);
  streetLamp(set, x + 27, z + 27);

  // Much rarer car spawns (~3.5x rarer outside starter central block, keeping (0,0) deterministic for gameplay & tests!)
  const isStarterBlock = bx === 0 && bz === 0;
  const spawnHorizCar = isStarterBlock || random() < (version >= 5 ? 0.15 : 0.22);
  if (spawnHorizCar) {
    const carX = x + 12 + (isStarterBlock && version >= 3 ? 0 : Math.floor(random() * 7));
    if (!registerCar?.(carX + 1, FIRST_FLOOR, z + 2, 1, 0)) {
      set(carX, FIRST_FLOOR, z + 2, BLOCK.CAR_HOOD_X);
      set(carX + 1, FIRST_FLOOR, z + 2, BLOCK.CAR_CABIN_X);
      set(carX + 2, FIRST_FLOOR, z + 2, BLOCK.CAR_TRUNK_X);
    }
  }
  const spawnVertCar = !isStarterBlock && random() < (version >= 5 ? 0.11 : 0.16);
  if (spawnVertCar) {
    const carZ = z + 14 + Math.floor(random() * 7);
    if (!registerCar?.(x + 2, FIRST_FLOOR, carZ + 1, 0, 1)) {
      set(x + 2, FIRST_FLOOR, carZ, BLOCK.CAR_HOOD_Z);
      set(x + 2, FIRST_FLOOR, carZ + 1, BLOCK.CAR_CABIN_Z);
      set(x + 2, FIRST_FLOOR, carZ + 2, BLOCK.CAR_TRUNK_Z);
    }
  }
  set(x + 16, FIRST_FLOOR, z + 24, BLOCK.DUMPSTER);
  if (version >= 6) {
    const overgrowth = randomAt(bx + 222, bz - 197);
    if (version >= 7) {
      if (overgrowth() < .89) streetWreck(set, x + 7 + Math.floor(overgrowth() * 9), z - Math.floor(overgrowth() * 2), true);
      if (overgrowth() < .65) streetWreck(set, x + (overgrowth() < .60 ? -2 : 1), z + 14 + Math.floor(overgrowth() * 10), false);
      if (overgrowth() < .30) streetWreck(set, x + 22 + Math.floor(overgrowth() * 4), z - 2, true);
    } else {
      streetWreck(set, x + 7 + Math.floor(overgrowth() * 4), z, true);
      if (overgrowth() < .74) streetWreck(set, x, z + 17 + Math.floor(overgrowth() * 4), false);
      if (overgrowth() < .55) streetWreck(set, x + 23, z, true);
    }
    if (overgrowth() < .72 || isStarterBlock) {
      const tx = x + 25 + Math.floor(overgrowth() * 2), tz = z + 2;
      addTree(set, tx, FIRST_FLOOR, tz, true, overgrowth, worldHeight(version));
      set(tx, CITY_GROUND, tz, BLOCK.GRASS_DEAD);
    }
    if (bx === 0 && bz <= 0 && bz >= -3) set(x + 4, FIRST_FLOOR, z + 9, BLOCK.VILLAGE_SIGN);
  }
}

export function generateCityChunk(originX, originZ, setLocal, randomAt, version = CITY_GENERATOR_VERSION, registerCar) {
  for (let lx = 0; lx < CHUNK_SIZE; lx++) {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      setLocal(lx, 0, lz, BLOCK.BEDROCK);
      for (let y = 1; y < CITY_GROUND; y++) setLocal(lx, y, lz, y <= 3 ? BLOCK.STONE : BLOCK.DIRT);
      const x = originX + lx, z = originZ + lz;
      const surface = version >= 6 && z < COUNTRY_START
        ? Math.abs(x - VILLAGE.x) <= 2 ? BLOCK.DIRT : BLOCK.GRASS_DEAD
        : citySurface(x, z);
      setLocal(lx, CITY_GROUND, lz, surface);
    }
  }
  const set = (x, y, z, block) => setLocal(x - originX, y, z - originZ, block);
  if (version >= 6 && originZ < COUNTRY_START) {
    buildCountryChunk(originX, originZ, (x, y, z, block) => {
      if (z < COUNTRY_START) set(x, y, z, block);
    }, randomAt, version);
    return;
  }
  const firstX = Math.floor((originX - STREET_OFFSET) / STREET_INTERVAL);
  const firstZ = Math.floor((originZ - STREET_OFFSET) / STREET_INTERVAL);
  const lastX = Math.floor((originX + CHUNK_SIZE - 1 - STREET_OFFSET) / STREET_INTERVAL);
  const lastZ = Math.floor((originZ + CHUNK_SIZE - 1 - STREET_OFFSET) / STREET_INTERVAL);
  for (let bx = firstX; bx <= lastX; bx++) {
    for (let bz = firstZ; bz <= lastZ; bz++) {
      if (version <= 3) buildLegacyCityBlock(set, bx, bz, randomAt, version, registerCar);
      else buildCityBlock(set, bx, bz, randomAt, version, registerCar);
    }
  }
}
