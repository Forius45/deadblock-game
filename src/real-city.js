import { BLOCK, CHUNK_SIZE } from './constants.js';
import ekaterinburg from './maps/ekaterinburg.json' with { type: 'json' };
import riverside from './maps/riverside.js';
import { buildingFacades, lotRectangle, makeFloorPlan } from './city-building-plan.js';

export const REAL_CITY_BASE = { x: 5, z: 6 };

function createCityPainter(map) {
  const [WEST, NORTH, EAST, SOUTH] = map.bounds;
  const FLOOR_HEIGHT = 4;
  const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function boundsOf(points, padding = 0) {
    const x = points.map(p => p[0]);
    const z = points.map(p => p[1]);
    return [Math.floor(Math.min(...x) - padding), Math.floor(Math.min(...z) - padding),
      Math.ceil(Math.max(...x) + padding), Math.ceil(Math.max(...z) + padding)];
  }

  function inRing(x, z, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, az] = points[i];
      const [bx, bz] = points[j];
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
    }
    return inside;
  }

  function bucketKey(x, z) {
    return `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
  }

  function indexFeatures(features) {
    const buckets = new Map();
    for (const feature of features) {
      const [x0, z0, x1, z1] = feature.bounds;
      for (let z = Math.floor(Math.max(z0, NORTH) / CHUNK_SIZE); z <= Math.floor(Math.min(z1, SOUTH - 1) / CHUNK_SIZE); z++) {
        for (let x = Math.floor(Math.max(x0, WEST) / CHUNK_SIZE); x <= Math.floor(Math.min(x1, EAST - 1) / CHUNK_SIZE); x++) {
          const key = `${x},${z}`;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(feature);
        }
      }
    }
    return buckets;
  }

  const roadSegments = map.roads.flatMap(([id, kind, halfWidth, bridge, points]) =>
    points.slice(1).map((end, i) => {
      const start = points[i];
      const [x, z] = start;
      const dx = end[0] - x;
      const dz = end[1] - z;
      return { id, kind, halfWidth, bridge, x, z, dx, dz, length: Math.hypot(dx, dz),
        bounds: boundsOf([start, end], halfWidth + 2) };
    }).filter(segment => segment.length > 0));
  const areaFeatures = map.areas.map(([type, points]) =>
    ({ type, points, bounds: boundsOf(points, type === 'parking' ? 3 : 0) }));
  const buildingFeatures = map.buildings.map(([id, type, levels, points]) =>
    ({ id, type, levels, points, bounds: boundsOf(points, 1) }));

  const segmentChunks = indexFeatures(roadSegments);
  const areaChunks = indexFeatures(areaFeatures);
  const buildingChunks = indexFeatures(buildingFeatures);
  const terrainCache = new Map();
  const propsByChunk = new Map();
  for (const prop of map.props || []) {
    const key = bucketKey(prop[0], prop[1]);
    if (!propsByChunk.has(key)) propsByChunk.set(key, []);
    propsByChunk.get(key).push(prop);
  }

  function areaAt(x, z, type, features) {
    return features.some(area => area.type === type && inRing(x, z, area.points));
  }

  function surfaceAt(x, z) {
    const key = bucketKey(x, z);
    const areas = areaChunks.get(key) || [];
    const water = areaAt(x, z, 'water', areas);
    const park = areaAt(x, z, 'park', areas);
    const parking = areaAt(x, z, 'parking', areas);
    let nearest = null;
    let priority = -Infinity;
    let distance = 0;
    let along = 0;
    for (const road of segmentChunks.get(key) || []) {
      if (water && !road.bridge) continue;
      const t = Math.max(0, Math.min(1, ((x - road.x) * road.dx + (z - road.z) * road.dz) / road.length ** 2));
      const offset = Math.hypot(x - road.x - t * road.dx, z - road.z - t * road.dz);
      const foot = road.kind === 'foot';
      if (offset > road.halfWidth + (foot ? 0.1 : 1.65)) continue;
      const score = road.halfWidth - offset + (road.bridge ? 1.8 : 0) + (foot ? 0 : 0.5);
      if (score <= priority) continue;
      nearest = road;
      priority = score;
      distance = offset;
      along = road.length * t;
    }

    if (nearest) {
      const paved = nearest.kind === 'street' && distance <= nearest.halfWidth;
      const dashed = paved && nearest.halfWidth >= 2.6 && distance < 0.47 &&
        ((Math.floor(along) + nearest.id) & 3) < 2;
      const rail = nearest.bridge && along > 1.8 && along < nearest.length - 1.8 &&
        distance > nearest.halfWidth + 0.4 && distance < nearest.halfWidth + 1.55
        ? Math.abs(nearest.dx) > Math.abs(nearest.dz) ? BLOCK.BRIDGE_RAIL_X : BLOCK.BRIDGE_RAIL_Z
        : null;
      const shoulderParking = parking && !paved && !water && !nearest.bridge;
      return { block: paved ? dashed ? BLOCK.ASPHALT_LINE : BLOCK.ASPHALT :
        shoulderParking ? BLOCK.ASPHALT : BLOCK.SIDEWALK,
        road: paved, nearRoad: true, bridge: nearest.bridge, rail, water, park: false, parking: shoulderParking,
        pier: nearest.bridge && distance < 1.1 && Math.floor(along) % 12 < 2 };
    }
    return { block: water ? BLOCK.WATER : parking ? BLOCK.ASPHALT : park ? BLOCK.GRASS_DEAD : BLOCK.SIDEWALK,
      water, park: park && !water, parking: parking && !water };
  }

  function terrainChunk(x0, z0) {
    const key = bucketKey(x0, z0);
    if (!terrainCache.has(key)) {
      const cells = [];
      for (let z = 0; z < CHUNK_SIZE; z++) for (let x = 0; x < CHUNK_SIZE; x++) {
        cells.push(surfaceAt(x0 + x + 0.5, z0 + z + 0.5));
      }
      terrainCache.set(key, cells);
    }
    return terrainCache.get(key);
  }

  function terrain(x, z) {
    const x0 = Math.floor(x / CHUNK_SIZE) * CHUNK_SIZE;
    const z0 = Math.floor(z / CHUNK_SIZE) * CHUNK_SIZE;
    return terrainChunk(x0, z0)[(z - z0) * CHUNK_SIZE + x - x0];
  }

  function findLayout(building) {
    if (building.layout) return building.layout;
    const [x0, z0, x1, z1] = building.bounds;
    const cells = [];
    const footprint = new Set();
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (x < WEST || x >= EAST || z < NORTH || z >= SOUTH) continue;
      const ground = terrain(x, z);
      if (ground.water || ground.road || ground.bridge || !inRing(x + 0.5, z + 0.5, building.points)) continue;
      footprint.add(`${x},${z}`);
      cells.push({ x, z });
    }
    const contains = (x, z) => footprint.has(`${x},${z}`);
    const isInterior = (x, z) => contains(x, z) && CARDINALS.every(([dx, dz]) => contains(x + dx, z + dz));
    let stair = null;
    let entry = null;
    let entryScore = -Infinity;

    for (const cell of cells) {
      const { x, z } = cell;
      cell.wall = !isInterior(x, z);
      if (cell.wall) {
        for (const [dx, dz] of CARDINALS) {
          if (contains(x + dx, z + dz) || !isInterior(x - dx, z - dz) || terrain(x + dx, z + dz).water) continue;
          const face = terrain(x + dx, z + dz);
          const centerDistance = Math.abs(x - (x0 + x1) / 2) + Math.abs(z - (z0 + z1) / 2);
          const score = (face.road || face.parking ? 10 : 0) - centerDistance * 0.12;
          if (score > entryScore) {
            entry = { x, z, dx, dz };
            entryScore = score;
          }
        }
      }
    }
    if (building.levels > 1) {
      for (const { x, z, wall } of cells) {
        if (wall) continue;
        let clear = true;
        for (let dz = 0; dz < 4 && clear; dz++) for (let dx = 0; dx < 6; dx++) {
          if (!isInterior(x + dx, z + dz)) { clear = false; break; }
        }
        if (clear && !(entry && insideFlight(entry.x - entry.dx, entry.z - entry.dz, { x, z }))) {
          stair = { x, z };
          break;
        }
      }
    }
    const bedSpace = (x, z) => isInterior(x, z) && !insideFlight(x, z, stair) &&
      Math.abs(x - entry.x) > 1 && Math.abs(z - entry.z) > 1;
    const bed = entry && building.type === 'house'
      ? cells.find(({ x, z }) => bedSpace(x, z) && bedSpace(x, z + 1)) : null;
    building.layout = { cells, footprint, entry, stair, bed };
    return building.layout;
  }

  function insideFlight(x, z, stair) {
    return stair && x >= stair.x && x <= stair.x + 5 && z >= stair.z && z <= stair.z + 3;
  }

  function finishStairs(set, stair, base, levels, floor) {
    for (let level = 0; level < levels - 1; level++) {
      const y = base + level * FLOOR_HEIGHT;
      const returning = level % 2 !== 0;
      const flightZ = stair.z + (returning ? 2 : 0);
      for (let row = flightZ; row < flightZ + 2; row++) {
        for (let step = 0; step < FLOOR_HEIGHT; step++) {
          const x = stair.x + (returning ? 4 - step : 1 + step);
          for (let dy = 0; dy <= FLOOR_HEIGHT + 1; dy++) set(x, y + dy, row, BLOCK.AIR);
          if (step > 0) set(x, y + step - 1, row, floor);
          set(x, y + step, row, returning ? BLOCK.STAIRS_WEST : BLOCK.STAIRS_EAST);
        }
        const landing = stair.x + (returning ? 0 : 5);
        set(landing, y + FLOOR_HEIGHT - 1, row, floor);
      }
    }
  }

  function decorateBuilding(building, set, base, chunk) {
    const { cells, footprint, entry, stair, bed } = findLayout(building);
    const indoor = cells.filter(cell => !cell.wall);
    if (!entry || indoor.length < 2) return;
    const mall = building.type === 'mall';
    const residence = building.type === 'house';
    const levels = stair ? building.levels : 1;
    const floor = residence ? BLOCK.PLANKS : BLOCK.CONCRETE;
    const walls = mall ? BLOCK.PLASTER : [BLOCK.BRICK, BLOCK.CONCRETE, BLOCK.PLASTER, BLOCK.MOSSY_BRICK][building.id % 4];
    const [x0, z0] = building.bounds;
    const x1 = chunk[0] + CHUNK_SIZE;
    const z1 = chunk[1] + CHUNK_SIZE;
    const localCells = cells.filter(({ x, z }) => x >= chunk[0] && z >= chunk[1] && x < x1 && z < z1);

    for (const { x, z, wall } of localCells) {
      const lx = x - x0;
      const lz = z - z0;
      const isEntry = x === entry.x && z === entry.z;
      const aisle = Math.abs(x - entry.x) <= 1 || Math.abs(z - entry.z) <= 1;
      const inStair = insideFlight(x, z, stair);
      const facadePattern = (lx + lz + building.id) % (mall ? 5 : 4);
      for (let level = 0; level < levels; level++) {
        const y = base + level * FLOOR_HEIGHT;
        set(x, y - 1, z, floor);
        if (wall) {
          for (let h = 0; h < FLOOR_HEIGHT - 1; h++) {
            const glass = (mall ? facadePattern !== 0 : facadePattern === 2) && h >= (mall && level === 0 ? 0 : 1);
            set(x, y + h, z, glass ? mall && level > 0 ? BLOCK.GLASS_DARK : BLOCK.GLASS : walls);
          }
          if (level === 0 && isEntry) {
            set(x, y, z, BLOCK.DOOR_CLOSED);
            set(x, y + 1, z, BLOCK.DOOR_TOP_CLOSED);
          }
        } else if (bed && x === bed.x && (z === bed.z || z === bed.z + 1)) {
          set(x, y, z, z === bed.z ? BLOCK.BED_HEAD_Z : BLOCK.BED_FOOT_Z);
        } else if (!inStair && !aisle) {
          // Leave openings between rooms and keep a continuous corridor from the entrance.
          if (indoor.length > 45 && ((lx % 8 === 0 && lz % 6 > 1) || (lz % 7 === 0 && lx % 7 > 2))) {
            set(x, y, z, walls);
            set(x, y + 1, z, walls);
          } else {
            const tag = Math.abs(Math.imul(lx, 13) ^ Math.imul(lz, 37) ^ (level * 41) ^ building.id) % 29;
            let prop = null;
            if (mall) prop = tag < 2 ? BLOCK.SHOP_COUNTER : tag < 5 ? BLOCK.SHELF : tag === 6 ? BLOCK.CHEST : null;
            else if (tag === 2) prop = BLOCK.DINING_TABLE;
            else if (tag === 4) prop = BLOCK.CHAIR;
            else if (tag === 7) prop = BLOCK.SOFA;
            else if (tag === 11) prop = residence ? BLOCK.CHEST : BLOCK.SHOP_COUNTER;
            if (prop) set(x, y, z, prop);
          }
        }
      }
      const roof = base + levels * FLOOR_HEIGHT - 1;
      set(x, roof, z, residence && levels < 3 ? BLOCK.ROOF_SHINGLES : BLOCK.CONCRETE);
      if (wall && (mall || levels > 2) && roof < 42) set(x, roof + 1, z, walls);
      if (wall && !isEntry && (lx * 11 + lz * 7 + building.id) % 31 === 0) {
        const facade = CARDINALS.find(([dx, dz]) => !footprint.has(`${x + dx},${z + dz}`));
        if (facade) {
          const [dx, dz] = facade;
          const outside = terrain(x + dx, z + dz);
          if (!outside.bridge && !outside.water && !outside.road && !buildingAt(x + dx, z + dz)) {
            for (let h = 2; h <= Math.min(7, levels * FLOOR_HEIGHT - 2); h++) {
              set(x + dx, base + h, z + dz, BLOCK.VINES);
            }
          }
        }
      }
    }
    if (stair) finishStairs(set, stair, base, levels, floor);
    const exitX = entry.x + entry.dx;
    const exitZ = entry.z + entry.dz;
    set(exitX, base - 1, exitZ, BLOCK.SIDEWALK);
    if (mall && levels > 1) {
      const acrossX = entry.dz !== 0;
      for (let offset = -1; offset <= 1; offset++) set(exitX + (acrossX ? offset : 0), base + 2,
        exitZ + (acrossX ? 0 : offset), acrossX ? BLOCK.AWNING_X : BLOCK.AWNING_Z);
    }
  }

  function buildingAt(x, z) {
    return (buildingChunks.get(bucketKey(x, z)) || []).some(building => inRing(x + 0.5, z + 0.5, building.points));
  }

  const modernMapWidth = EAST - WEST;
  const modernOwners = new Uint16Array(modernMapWidth * (SOUTH - NORTH));
  const doorApproaches = new Uint8Array(modernOwners.length);
  const modernBuildings = [];
  let modernChunks = null;

  function insideMap(x, z) {
    return x >= WEST && x < EAST && z >= NORTH && z < SOUTH;
  }

  function ownershipIndex(x, z) {
    return (z - NORTH) * modernMapWidth + x - WEST;
  }

  function modernOwner(x, z) {
    return insideMap(x, z) ? modernOwners[ownershipIndex(x, z)] : 0;
  }

  function isDoorApproach(x, z) {
    return insideMap(x, z) && doorApproaches[ownershipIndex(x, z)] !== 0;
  }

  function modernBuildingIndex() {
    if (modernChunks) return modernChunks;
    const occupied = new Uint8Array(modernOwners.length);
    const projects = [...buildingFeatures].sort((a, b) =>
      Number(b.type === 'mall') - Number(a.type === 'mall') || lotArea(b) - lotArea(a) || a.id - b.id);

    function lotArea({ bounds: [x0, z0, x1, z1] }) {
      return (x1 - x0) * (z1 - z0);
    }

    function isAvailable(x, z) {
      if (!insideMap(x, z) || occupied[ownershipIndex(x, z)]) return false;
      const ground = terrain(x, z);
      return !ground.water && !ground.bridge && !ground.road && !ground.parking;
    }

    for (const project of projects) {
      const { bounds: [x0, z0, x1, z1], points } = project;
      const lot = (x, z) => inRing(x + 0.5, z + 0.5, points);
      // Small lots may be squared out by one cell, without flattening streets or occupied space.
      const snug = lotRectangle(project.bounds, isAvailable, lot);
      const rect = snug || lotRectangle([x0 - 1, z0 - 1, x1 + 1, z1 + 1], isAvailable,
        (x, z) => lot(x, z) || CARDINALS.some(([dx, dz]) => inRing(x + 0.5 + dx * 0.65, z + 0.5 + dz * 0.65, points)), 4, 4);
      if (!rect) continue;
      const building = { ...project, ...rect, id: project.id, plans: [] };
      const number = modernBuildings.push(building);
      for (let z = rect.z0 - 1; z <= rect.z1 + 1; z++) for (let x = rect.x0 - 1; x <= rect.x1 + 1; x++) {
        if (!insideMap(x, z)) continue;
        const i = ownershipIndex(x, z);
        occupied[i] = 1;
        if (x >= rect.x0 && x <= rect.x1 && z >= rect.z0 && z <= rect.z1) modernOwners[i] = number;
      }
    }

    for (const b of modernBuildings) {
      let bestScore = -Infinity;
      for (const facade of buildingFacades(b)) {
        for (let step = facade.start; step <= facade.end; step++) {
          const [x, z] = facade.at(step);
          const { dx, dz } = facade;
          const outside = terrain(x + dx, z + dz);
          if (outside.water || outside.bridge || modernOwner(x + dx, z + dz)) continue;
          let score = -Math.abs(step - (facade.start + facade.end) / 2) * 0.4;
          for (let d = 1; d <= 6; d++) {
            const ax = x + d * dx, az = z + d * dz;
            if (modernOwner(ax, az) || terrain(ax, az).water) break;
            const ground = terrain(ax, az);
            score += ground.road || ground.parking ? 9 / d : 0.15;
          }
          if (score > bestScore) {
            b.entry = { x, z, dx, dz };
            bestScore = score;
          }
        }
      }
      const interiorWidth = b.x1 - b.x0 - 1;
      const interiorDepth = b.z1 - b.z0 - 1;
      if (b.entry && b.levels > 1 && interiorWidth >= 6 && interiorDepth >= 5 &&
          interiorWidth * interiorDepth >= 45) {
        b.stair = {
          x: b.entry.x - b.x0 < b.x1 - b.entry.x ? b.x1 - 6 : b.x0 + 1,
          z: b.entry.z - b.z0 < b.z1 - b.entry.z ? b.z1 - 4 : b.z0 + 1,
        };
      }
      if (b.entry) {
        const { x, z, dx, dz } = b.entry;
        for (let d = 1; d <= 3; d++) {
          const ax = x + d * dx, az = z + d * dz;
          if (!insideMap(ax, az) || modernOwner(ax, az)) break;
          doorApproaches[ownershipIndex(ax, az)] = 1;
        }
      }
      b.bounds = [b.x0, b.z0, b.x1, b.z1];
    }
    modernChunks = indexFeatures(modernBuildings.filter(b => b.entry));
    return modernChunks;
  }

  function finishModernBuilding(building, set, base, chunk) {
    const { x0, z0, x1, z1, entry, stair } = building;
    const residence = building.type === 'house';
    const mall = building.type === 'mall';
    const levels = stair ? building.levels : 1;
    const floor = residence ? BLOCK.PLANKS : BLOCK.CONCRETE;
    const wallBlock = mall ? BLOCK.PLASTER : [BLOCK.BRICK, BLOCK.CONCRETE, BLOCK.PLASTER, BLOCK.MOSSY_BRICK][building.id % 4];
    const trim = mall || levels >= 4 ? BLOCK.CONCRETE : wallBlock;
    for (let level = 0; level < levels; level++) {
      const variant = level % 3;
      building.plans[variant] ||= makeFloorPlan(building, variant);
    }

    for (let z = Math.max(z0, chunk[1]); z <= Math.min(z1, chunk[1] + CHUNK_SIZE - 1); z++) {
      for (let x = Math.max(x0, chunk[0]); x <= Math.min(x1, chunk[0] + CHUNK_SIZE - 1); x++) {
        const wall = x === x0 || x === x1 || z === z0 || z === z1;
        const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
        const isEntry = x === entry.x && z === entry.z;
        const dx = x === x0 ? -1 : x === x1 ? 1 : 0;
        const dz = z === z0 ? -1 : z === z1 ? 1 : 0;
        const span = dx ? z - z0 : x - x0;
        const windowCandidate = wall && !corner &&
          (mall ? span % 5 !== 0 : (span + building.id) % 4 < 2) &&
          Math.abs(x - entry.x) + Math.abs(z - entry.z) > 1 &&
          !modernOwner(x + dx, z + dz) && !modernOwner(x + 2 * dx, z + 2 * dz) &&
          !modernOwner(x + 3 * dx, z + 3 * dz);

        for (let level = 0; level < levels; level++) {
          const y = base + level * FLOOR_HEIGHT;
          const plan = building.plans[level % 3];
          set(x, y - 1, z, wall && level > 0 ? trim : floor);
          if (wall) {
            const ix = x - dx, iz = z - dz;
            const light = windowCandidate && !insideFlight(ix, iz, stair) &&
              !plan.partition(ix, iz) && !plan.partition(ix - dx, iz - dz) && !plan.furniture(ix, iz);
            const glass = dx ? BLOCK.WINDOW_Z : BLOCK.WINDOW_X;
            for (let h = 0; h < FLOOR_HEIGHT - 1; h++) {
              const window = light && (h === 1 || (mall && (level === 0 || h === 2)));
              set(x, y + h, z, window ? glass : corner ? trim : wallBlock);
            }
            if (level === 0 && isEntry) {
              set(x, y, z, BLOCK.DOOR_CLOSED);
              set(x, y + 1, z, BLOCK.DOOR_TOP_CLOSED);
            }
          } else if (plan.partition(x, z)) {
            for (let h = 0; h < FLOOR_HEIGHT - 1; h++) set(x, y + h, z, wallBlock);
          } else {
            const furniture = plan.furniture(x, z);
            if (furniture) set(x, y, z, furniture);
          }
        }
        const roof = base + levels * FLOOR_HEIGHT - 1;
        set(x, roof, z, residence && levels < 3 ? BLOCK.ROOF_SHINGLES : BLOCK.CONCRETE);
        if (wall && (mall || levels > 2) && roof < 42) set(x, roof + 1, z, trim);
      }
    }
    if (stair) finishStairs(set, stair, base, levels, floor);
  }

  function viableBay(x, z, alongX, improved) {
    let parkingCells = 0;
    for (let along = -2; along <= 2; along++) for (let cross = -1; cross <= 1; cross++) {
      const bx = x + (alongX ? along : cross);
      const bz = z + (alongX ? cross : along);
      const cell = terrain(bx, bz);
      if (cell.road || cell.water || cell.bridge || (improved ? modernOwner(bx, bz) || isDoorApproach(bx, bz) : buildingAt(bx, bz))) return false;
      if (cell.parking) parkingCells++;
    }
    return parkingCells >= 3;
  }

  function parkingBays(area, improved) {
    const cache = improved ? 'improvedBays' : 'bays';
    if (area[cache]) return area[cache];
    const [x0, z0, x1, z1] = boundsOf(area.points);
    const preferX = x1 - x0 > z1 - z0;
    const candidates = [];
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (!inRing(x + 0.5, z + 0.5, area.points) || !terrain(x, z).parking) continue;
      const distance = Math.abs(x + 0.5 - (x0 + x1) / 2) + Math.abs(z + 0.5 - (z0 + z1) / 2);
      candidates.push({ x, z, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const bays = [];
    const limit = Math.max(1, Math.min(7, Math.floor(candidates.length / 16)));
    for (const { x, z } of candidates) {
      if (bays.some(other => Math.abs(x - other.x) < 5 && Math.abs(z - other.z) < 5)) continue;
      const alongX = viableBay(x, z, preferX, improved) ? preferX : viableBay(x, z, !preferX, improved) ? !preferX : null;
      if (alongX === null) continue;
      bays.push({ x, z, alongX });
      if (bays.length >= limit) break;
    }
    area[cache] = bays;
    return bays;
  }

  function treeHasSpace(x, z) {
    // A tree's canopy must stay clear of both the wall and the cell in front of its windows.
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      if (modernOwner(x + dx, z + dz)) return false;
    }
    return true;
  }

  const yardCache = new Map();

  function hasCourtyard(x, z) {
    const x0 = Math.floor(x / 8) * 8, z0 = Math.floor(z / 8) * 8;
    const key = `${x0},${z0}`;
    if (!yardCache.has(key)) {
      let clear = (Math.imul(x0 >> 3, 83) ^ Math.imul(z0 >> 3, 131)) % 3 === 0;
      for (let dz = 1; dz < 7 && clear; dz++) for (let dx = 1; dx < 7; dx++) {
        const px = x0 + dx, pz = z0 + dz;
        const ground = terrain(px, pz);
        if (modernOwner(px, pz) || ground.nearRoad || ground.water || ground.parking || ground.park) {
          clear = false;
          break;
        }
      }
      yardCache.set(key, clear);
    }
    return yardCache.get(key);
  }

  return function paintCityChunk(originX, originZ, setLocal, ground, registerCar, plantTree, paintWreck, randomAt, improved = false) {
    if (originX < WEST || originX >= EAST || originZ < NORTH || originZ >= SOUTH) return false;
    const set = (x, y, z, block) => setLocal(x - originX, y, z - originZ, block);
    const key = bucketKey(originX, originZ);
    const cells = terrainChunk(originX, originZ);
    const rng = randomAt(originX + 421, originZ - 638);
    const buildings = (improved ? modernBuildingIndex() : buildingChunks).get(key) || [];
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = originX + lx;
      const z = originZ + lz;
      const cell = cells[lz * CHUNK_SIZE + lx];
      setLocal(lx, 0, lz, BLOCK.BEDROCK);
      for (let y = 1; y < ground; y++) setLocal(lx, y, lz, cell.water && y >= ground - 2
        ? y === ground - 1 ? BLOCK.WATER : cell.pier ? BLOCK.CONCRETE : BLOCK.DIRT
        : y <= 3 ? BLOCK.STONE : BLOCK.DIRT);

      const yardX = x & 7, yardZ = z & 7;
      const residentialYard = improved && yardX >= 1 && yardX <= 6 && yardZ >= 1 && yardZ <= 6 && hasCourtyard(x, z);
      let block = residentialYard ? BLOCK.GRASS_DEAD : cell.block;
      if (residentialYard && yardX === 4 && yardZ === 4) {
        if (treeHasSpace(x, z)) plantTree(set, x, ground + 1, z, rng);
        if (!isDoorApproach(x + 2, z)) set(x + 2, ground + 1, z, BLOCK.BENCH);
      }
      if (cell.water && !cell.bridge) block = BLOCK.AIR;
      if (cell.parking && ((x & 3) === 0 && (z & 7) < 6)) block = BLOCK.PARKING_LINE;
      setLocal(lx, ground, lz, block);
      if (cell.rail) setLocal(lx, ground + 1, lz, cell.rail);
      if (cell.park && rng() < 0.032 && (improved ? treeHasSpace(x, z) : !buildings.some(b => inRing(x + 0.5, z + 0.5, b.points)))) {
        if (lx >= 2 && lx <= 13 && lz >= 2 && lz <= 13) plantTree(set, x, ground + 1, z, rng);
      }
    }
    const parked = new Set();
    for (const area of areaChunks.get(key) || []) {
      if (area.type !== 'parking') continue;
      for (const { x, z, alongX } of parkingBays(area, improved)) {
        const bay = `${x},${z}`;
        if (parked.has(bay)) continue;
        parked.add(bay);
        const roll = randomAt(x + 331, z + 715)();
        if (roll < 0.37) {
          registerCar?.(x, ground + 1, z, alongX ? 1 : 0, alongX ? 0 : 1);
        } else if (roll < 0.77) {
          paintWreck(set, x - (alongX ? 1 : 0), z - (alongX ? 0 : 1), alongX);
        }
      }
    }
    // Clip each building to the current chunk without changing its floor plan.
    const build = improved ? finishModernBuilding : decorateBuilding;
    for (const building of buildings) build(building, set, ground + 1, [originX, originZ]);

    for (const [x, z, stack] of propsByChunk.get(key) || []) {
      const cell = terrain(x, z);
      if (cell.road || cell.water || cell.parking || modernOwner(x, z) || isDoorApproach(x, z) ||
          CARDINALS.some(([dx, dz]) => modernOwner(x + dx, z + dz))) continue;
      // Keep an installed object visible above grass or low vegetation.
      for (let y = ground + 1; y <= ground + stack.length; y++) set(x, y, z, stack[y - ground - 1]);
    }

    // A parked starting car in the public square gives every seed a drivable vehicle.
    if (originX === 0 && originZ === 0) {
      registerCar?.(11, ground + 1, 12, 0, 1);
      set(REAL_CITY_BASE.x, ground + 1, REAL_CITY_BASE.z, BLOCK.CAMPFIRE);
      set(REAL_CITY_BASE.x - 1, ground + 1, REAL_CITY_BASE.z, BLOCK.CRATE);
    }
    return true;
  };
}

export const REAL_CITY_BOUNDS = ekaterinburg.bounds;
export const RIVERSIDE_BOUNDS = riverside.bounds;
export const paintRealCityChunk = createCityPainter(ekaterinburg);
export const paintRiversideChunk = createCityPainter(riverside);
