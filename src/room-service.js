import * as THREE from 'three';
import { BLOCK_INFO, CHUNK_SIZE, DAY_LENGTH_SECONDS } from './constants.js';
import { CITY_GENERATOR_VERSION, CITY_GROUND } from './city.js';
import { VoxelWorld } from './world.js';
import { findZombieRoute } from './zombie-navigation.js';
import { rollZombieLoot } from './zombies.js';
import { isCampSafe } from './camp.js';
import { CitySimulation } from './city-npcs.js';

const PLAYER_LIMIT = 6;
const EDIT_LIMIT = 12000;
const DROP_LIMIT = 90;
const DROP_LIFETIME_MS = 180000;
const DEATH_RETENTION_MS = 20000;
const SPAWN_OFFSETS = [
  [8.5, 8.5],
  [6.5, 8.5],
  [10.5, 8.5],
  [8.5, 6.5],
  [8.5, 10.5],
  [6.5, 10.5],
];

function randomInt(min, max) {
  if (max === undefined) { max = min; min = 0; }
  return min + Math.floor(Math.random() * (max - min));
}

function randomHex(length) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)),
    byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function nearbyChunks(world, player, radius = 1) {
  const x = Math.floor(player.x / CHUNK_SIZE);
  const z = Math.floor(player.z / CHUNK_SIZE);
  for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
    world.generateChunkData(x + dx, z + dz);
  }
}

function groundOpen(world, x, y, z) {
  const bx = Math.floor(x), bz = Math.floor(z);
  return world.hasChunkAt(x, z) && world.isSolid(bx, y - 1, bz) &&
    !world.isSolid(bx, y, bz) && !world.isSolid(bx, y + 1, bz);
}

function clearSight(world, from, to, targetHeight = 1.3, fromHeight = 1.3) {
  const start = new THREE.Vector3(from.x, from.y + fromHeight, from.z);
  const direction = new THREE.Vector3(to.x, to.y + targetHeight, to.z).sub(start);
  const distance = direction.length();
  return distance < 0.001 || !world.raycast(start, direction.normalize(), distance, true);
}

function canHitZombie(world, player, victim) {
  const eyeHeight = player.crouch ? 1.24 : 1.62;
  return clearSight(world, player, victim, 1.3, 1.3) ||
    clearSight(world, player, victim, 1.62, eyeHeight) ||
    clearSight(world, player, victim, 0.85, eyeHeight);
}

function releasePlayerVehicles(room, playerId) {
  if (!playerId) return;
  for (const vehicle of room.vehicles.values()) {
    if (vehicle.driverId === playerId) {
      vehicle.driverId = null;
      vehicle.speed = 0;
      vehicle.engineOn = false;
      vehicle.braking = false;
      vehicle.reversing = false;
    }
  }
}

function vehicleView(v) {
  const { id, x, y, z, yaw, speed, steerAngle, headlights, braking, reversing, engineOn, panels, fuel, condition, driverId } = v;
  return { id, x, y, z, yaw, speed, steerAngle, headlights, braking, reversing, engineOn, panels, fuel, condition, driverId };
}

function nearbyVehicles(room, player) {
  const vehicles = [];
  for (const car of room.vehicles.values()) {
    const [originX, originZ] = car.id.split(',').map(Number);
    if (car.driverId === player.id ||
        Math.hypot(car.x - player.x, car.z - player.z) <= 68 ||
        Math.hypot(originX - player.x, originZ - player.z) <= 68) vehicles.push(vehicleView(car));
  }
  return vehicles;
}

function dropView(d) {
  const { id, itemId, count, ammo, x, y, z } = d;
  return { id, itemId, count, ammo, x, y, z };
}

function addRoomDrop(room, loot, now) {
  if (room.drops.size >= DROP_LIMIT) room.drops.delete(room.drops.keys().next().value);
  const id = ++room.nextDrop;
  let y = loot.y;
  if (room.world?.hasChunkAt?.(loot.x, loot.z)) {
    const bx = Math.floor(loot.x);
    const bz = Math.floor(loot.z);
    let floorY = Math.max(1, Math.min(room.world.sizeY - 1, Math.floor(loot.y)));
    while (floorY > 1 && !room.world.isSolid(bx, floorY - 1, bz)) floorY--;
    if (floorY > 1) y = Math.min(y, floorY + 0.14);
  }
  room.drops.set(id, { id, ...loot, y, ammo: loot.ammo || 0, createdAt: now });
}

function recordZombieDeath(room, victim, now) {
  const variant = victim.variant || 'walker';
  const deathId = ++room.nextDeath;
  room.deaths.push({ id: deathId, x: victim.x, y: victim.y, z: victim.z, variant, at: now });
  if (room.deaths.length > 48) room.deaths.splice(0, room.deaths.length - 48);
  for (const item of rollZombieLoot(variant)) {
    addRoomDrop(room, {
      itemId: item.id,
      count: item.count,
      ammo: item.ammo || 0,
      x: victim.x + (item.dx || 0),
      y: victim.y + (variant === 'brute' ? 0.8 : 0.7),
      z: victim.z + (item.dz || 0),
    }, now);
  }
}

function roomClock(room, now) {
  const days = .34 + (now - room.started) / 1000 / DAY_LENGTH_SECONDS;
  return { day: Math.floor(days) + 1, time: days % 1,
    weather: room.weather, remaining: Math.max(0, (room.weatherEnds - now) / 1000) };
}

function advanceRoom(room, now) {
  if (now >= room.weatherEnds) {
    const hazards = ['acid_rain', 'rad_storm', 'blizzard'];
    room.weather = room.weather === 'clear' ? hazards[randomInt(hazards.length)] : 'clear';
    room.weatherEnds = now + (room.weather === 'clear' ? randomInt(450,631) : randomInt(50,81)) * 1000;
  }
  for (const [token, player] of room.players) if (now - player.seen > 45000) {
    releasePlayerVehicles(room, player.id);
    room.players.delete(token);
  }
  for (const [dropId, drop] of room.drops) if (now - drop.createdAt > DROP_LIFETIME_MS) room.drops.delete(dropId);
  while (room.deaths.length && now - room.deaths[0].at > DEATH_RETENTION_MS) room.deaths.shift();
  const players = [...room.players.values()].filter(player => player.alive);
  const { world, zombies } = room;
  if (now >= room.pruneAt) {
    room.pruneAt = now + 5000;
    for (const [key, chunk] of world.chunkData) {
      if (players.some(p => Math.abs(Math.floor(p.x / CHUNK_SIZE) - chunk.cx) <= 4 &&
          Math.abs(Math.floor(p.z / CHUNK_SIZE) - chunk.cz) <= 4)) continue;
      for (const light of chunk.lightKeys) world.lightBlocks.delete(light);
      world.chunkData.delete(key);
    }
  }
  const { time: phase, day } = roomClock(room, now);
  const npcDt = Math.min(0.25, Math.max(0, now - room.npcStep) / 1000);
  room.npcStep = now;
  if (npcDt > 0) {
    room.city.update(npcDt, world, players, day, phase, (from, to) => clearSight(world, from, to),
      (target, damage) => { if (now >= target.protectedUntil) target.banditDamage += damage; }, [...room.zombies.values()]);
  }
  const night = phase < .25 || phase > .75;
  for (const [id, z] of zombies) {
    const ranked = players.map(player => ({ player, distance: Math.hypot(z.x - player.x, z.z - player.z) }));
    ranked.sort((a, b) => a.distance - b.distance);
    const victim = ranked[0];
    if (!victim || victim.distance > 54 || isCampSafe(z, world.generatorVersion, 0.6)) {
      zombies.delete(id);
      continue;
    }
    const nearby = ranked.find(({ player, distance }) => {
      if (isCampSafe(player, world.generatorVersion)) return false;
      const awareness = (night ? 28 : 20) * (player.crouch ? 0.5 : 1);
      return distance < awareness && Math.abs(z.y - player.y) < 9 &&
        clearSight(world, z, player, player.crouch ? 1 : 1.3);
    });
    const receiver = nearby?.player;
    if (receiver && nearby.distance <= 1.6 && Math.abs(z.y - receiver.y) < 1.25) {
      if (now > z.nextAttack && now >= receiver.protectedUntil && now >= receiver.nextHit) {
        receiver.damage += z.variant === 'brute' ? 20 : z.variant === 'runner' ? 11 : 13;
        receiver.nextHit = now + 1400;
        z.nextAttack = now + (z.variant === 'runner' ? 1150 : 1450);
      }
    }

    const heard = ranked.find(({ player, distance }) =>
      !isCampSafe(player, world.generatorVersion) && player.moving && !player.crouch &&
      Math.abs(z.y - player.y) < 4 && distance < (player.driving ? 13 : 6));
    const sensed = receiver || heard?.player;
    if (sensed) {
      if (!z.target) z.planAt = now;
      z.target = { x: sensed.x, y: sensed.y, z: sensed.z };
      z.memoryUntil = now + (receiver ? 6500 : 4000);
    }
    if (!z.target || now > z.memoryUntil) {
      z.target = null;
      z.route.length = 0;
      continue;
    }
    if (receiver && nearby.distance <= 1.4 && Math.abs(z.y - receiver.y) < 1.25) continue;
    if (now >= z.planAt) {
      z.route = findZombieRoute(world, z, z.target, false);
      z.planAt = now + 900;
    }
    const waypoint = z.route[0] || z.target;
    const dx = waypoint.x - z.x, dz = waypoint.z - z.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .25 && z.route.length) {
      z.route.shift();
      continue;
    }
    if (distance < .01) continue;
    const speedScale = z.variant === 'runner' ? 1.35 : z.variant === 'brute' ? 0.82 : 1;
    const amount = Math.min((night ? .25 : .19) * speedScale, distance);
    const x = z.x + dx * amount / distance, nextZ = z.z + dz * amount / distance;
    const y = [z.y, z.y + 1, z.y - 1].find(height => groundOpen(world, x, height, nextZ));
    const crowded = [...zombies.values()].some(other => other !== z && other.y === y &&
      Math.hypot(other.x - z.x, other.z - z.z) >= .55 && Math.hypot(other.x - x, other.z - nextZ) < .55);
    if (y !== undefined && !crowded && !isCampSafe({ x, y, z: nextZ }, world.generatorVersion, 0.6)) {
      z.x = x; z.y = y; z.z = nextZ;
      z.yaw = Math.atan2(dx, dz);
    }
  }
  if (now < room.spawnAt || zombies.size >= players.length * 4 + 2 || !players.length) return;
  room.spawnAt = now + 2400;
  const target = players[randomInt(players.length)];
  for (let attempt = 0; attempt < 12; attempt++) {
    const angle = Math.random() * 2 * Math.PI, distance = 17 + randomInt(9);
    const x = Math.floor(target.x + Math.cos(angle) * distance) + .5;
    const z = Math.floor(target.z + Math.sin(angle) * distance) + .5;
    const y = CITY_GROUND + 1;
    if (!groundOpen(world, x, y, z) || isCampSafe({ x, y, z }, world.generatorVersion, 0.6)) continue;
    if (players.some(p => Math.hypot(x - p.x, z - p.z) < 9)) continue;
    const roll = Math.random();
    const variant = roll < (night ? 0.14 : 0.06) ? 'brute' : roll < (night ? 0.44 : 0.22) ? 'runner' : 'walker';
    const maxHp = variant === 'brute' ? 220 : variant === 'runner' ? 65 : 100;
    const id = room.nextZombie++;
    zombies.set(id, { id, x, y, z, yaw: 0, hp: maxHp, maxHp, variant, route: [], planAt: now, nextAttack: now });
    break;
  }
}
function newRoom(rooms) {
  let code;
  do { code = randomHex(3); } while (rooms.has(code));
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.buildChunkMesh = () => {};
  world.seed = randomInt(10000, 910000);
  const room = { code, world, players: new Map(), zombies: new Map(), changes: new Map(),
    city: new CitySimulation(), npcStep: Date.now(),
    vehicles: new Map(), drops: new Map(), deaths: [],
    revision: 0, nextZombie: 1, nextDrop: 1, nextDeath: 0,
    spawnAt: Date.now() + 3300, pruneAt: 0, touched: Date.now(),
    started: Date.now(), weather: 'clear', weatherEnds: Date.now() + randomInt(450,631) * 1000 };
  rooms.set(code, room);
  return room;
}

function view(player) {
  const { id, name, x, y, z, yaw, face, crouch, moving, driving, vehicleId, held, backpack, alive } = player;
  return { id, name, x, y, z, yaw, face, crouch, moving, driving: Boolean(driving), vehicleId: vehicleId || null, held, backpack, alive };
}

function join(room, name) {
  const id = randomHex(16);
  const token = randomHex(16);
  const slot = room.nextSlot = ((room.nextSlot ?? -1) + 1) % SPAWN_OFFSETS.length;
  const player = { id, name, slot };
  room.players.set(token, player);
  return spawnPlayer(room, player, token);
}

function spawnPlayer(room, player, token) {
  const now = Date.now();
  const [sx, sz] = SPAWN_OFFSETS[player.slot % SPAWN_OFFSETS.length] || SPAWN_OFFSETS[0];
  const sy = CITY_GROUND + 1;
  releasePlayerVehicles(room, player.id);
  Object.assign(player, { x: sx, y: sy, z: sz, yaw: 0, face: 0, driving: false, vehicleId: null,
    alive: false, damage: 0, banditDamage: 0, kills: 0, sequence: 0, dropGrants: [], supplyPurchased: false,
    seen: now, nextHit: 0, protectedUntil: now + 15000 });
  room.touched = now;
  nearbyChunks(room.world, player);
  return { code: room.code, id: player.id, token, seed: room.world.seed, version: CITY_GENERATOR_VERSION,
    spawn: { x: sx, y: sy, z: sz },
    revision: room.revision, deathId: room.nextDeath,
    npcs: room.city.snapshots(),
    supply: room.city.supply.market(),
    blocks: Object.fromEntries(room.world.modifiedBlocks),
    vehicles: nearbyVehicles(room, player),
    drops: [...room.drops.values()].map(dropView) };
}

function updatePlayer(room, player, body) {
  const now = Date.now();
  const fresh = Number.isSafeInteger(body.sequence) && body.sequence > player.sequence;
  const priorDriver = room.vehicles.get(player.vehicleId)?.driverId === player.id ? player.vehicleId : null;
  const state = body.state;
  if (state && [state.x, state.y, state.z, state.yaw].every(Number.isFinite) &&
      Math.abs(state.x) < 16000 && Math.abs(state.z) < 16000 && state.y > -2 && state.y < 64) {
    for (const field of ['x','y','z','yaw']) player[field] = state[field];
    player.face = Number.isInteger(state.face) && state.face >= 0 && state.face < 6 ? state.face : 0;
    player.held = typeof state.held === 'string' ? state.held.slice(0, 32) : null;
    player.backpack = typeof state.backpack === 'string' ? state.backpack.slice(0, 32) : null;
    player.moving = Boolean(state.moving);
    player.crouch = Boolean(state.crouch);
    player.alive = state.alive !== false;
    const validVehicleId = typeof state.vehicleId === 'string' && /^-?\d+,-?\d+$/.test(state.vehicleId) ? state.vehicleId : null;
    player.vehicleId = player.alive && state.driving && validVehicleId ? validVehicleId : null;
    player.driving = Boolean(state.driving && player.alive);
  }
  if (!player.alive) {
    releasePlayerVehicles(room, player.id);
  } else {
    for (const vehicle of room.vehicles.values()) {
      if (vehicle.driverId === player.id && vehicle.id !== player.vehicleId) {
        vehicle.driverId = null;
        vehicle.speed = 0;
        vehicle.engineOn = false;
        vehicle.braking = false;
        vehicle.reversing = false;
      }
    }
  }
  for (const raw of Array.isArray(body.vehicles) ? body.vehicles.slice(0, 8) : []) {
    if (!raw || typeof raw.id !== 'string' || !/^-?\d+,-?\d+$/.test(raw.id)) continue;
    if (![raw.x, raw.y, raw.z, raw.yaw].every(Number.isFinite)) continue;
    if (Math.abs(raw.x) >= 16000 || Math.abs(raw.z) >= 16000 || raw.y <= -2 || raw.y >= 64) continue;
    const existing = room.vehicles.get(raw.id);
    if (existing && existing.driverId && existing.driverId !== player.id) continue;
    const wantsDrive = Boolean(raw.driving) && player.alive && player.vehicleId === raw.id;
    const authoritative = !existing || (priorDriver === raw.id && fresh);
    if (!fresh && !wantsDrive) continue;
    if (wantsDrive) {
      for (const other of room.vehicles.values()) {
        if (other.driverId === player.id && other.id !== raw.id) {
          other.driverId = null;
          other.speed = 0;
          other.engineOn = false;
          other.braking = false;
          other.reversing = false;
        }
      }
    }
    const entry = existing || { id: raw.id };
    if (authoritative) {
      entry.x = raw.x;
      entry.y = raw.y;
      entry.z = raw.z;
      entry.yaw = raw.yaw;
      entry.speed = wantsDrive && Number.isFinite(raw.speed) ? Math.max(-10, Math.min(24, raw.speed)) : 0;
      entry.steerAngle = Number.isFinite(raw.steerAngle) ? Math.max(-1.5, Math.min(1.5, raw.steerAngle)) : 0;
      entry.headlights = Boolean(raw.headlights);
      entry.braking = wantsDrive && Boolean(raw.braking);
      entry.reversing = wantsDrive && Boolean(raw.reversing);
      entry.engineOn = wantsDrive && Boolean(raw.engineOn);
      entry.panels = Number.isInteger(raw.panels) ? raw.panels & 63 : (existing?.panels ?? 0);
      entry.fuel = Number.isFinite(raw.fuel) ? Math.max(0, Math.min(100, raw.fuel)) : (existing?.fuel ?? 70);
      entry.condition = Number.isFinite(raw.condition) ? Math.max(0, Math.min(100, raw.condition)) : (existing?.condition ?? 85);
    } else if (fresh && raw.changes) {
      const { panelMask, fuelDelta, conditionDelta } = raw.changes;
      if (Number.isInteger(panelMask) && Number.isInteger(raw.panels)) {
        entry.panels = ((entry.panels & ~panelMask) | (raw.panels & panelMask)) & 63;
      }
      if (Number.isFinite(fuelDelta)) entry.fuel = THREE.MathUtils.clamp(entry.fuel + fuelDelta, 0, 100);
      if (Number.isFinite(conditionDelta)) entry.condition = THREE.MathUtils.clamp(entry.condition + conditionDelta, 0, 100);
    }
    if (wantsDrive && priorDriver !== raw.id) entry.panels = 0;
    entry.driverId = wantsDrive ? player.id : (existing?.driverId === player.id ? null : (existing?.driverId ?? null));
    entry.updatedAt = now;
    room.vehicles.set(raw.id, entry);
  }
  if (player.vehicleId) {
    const owned = room.vehicles.get(player.vehicleId);
    if (owned && owned.driverId && owned.driverId !== player.id) {
      player.driving = false;
      player.vehicleId = null;
    }
  }
  nearbyChunks(room.world, player);
  if (fresh) {
    player.sequence = body.sequence;
    player.dropGrants = [];
    const sanctuary = isCampSafe(player, room.world.generatorVersion);
    const trader = room.city.actors.get('supply');
    player.supplyPurchased = body.buySupply === true && sanctuary && player.alive && !player.driving &&
      Math.hypot(trader.x - player.x, trader.y - player.y, trader.z - player.z) <= 6 && room.city.supply.take();
    if (player.alive) {
      for (const change of Array.isArray(body.blocks) ? body.blocks.slice(0, 48) : []) {
        if (!Array.isArray(change) || change.length !== 4) continue;
        const [x,y,z,block] = change;
        if (![x,y,z,block].every(Number.isInteger) || !Object.hasOwn(BLOCK_INFO, block) || y < 1 || y >= room.world.sizeY ||
            isCampSafe({ x, y, z }, room.world.generatorVersion) ||
            Math.hypot(x+.5-player.x,y+.5-player.y,z+.5-player.z) > 8) continue;
        const key = [x,y,z].join(',');
        if (room.changes.size >= EDIT_LIMIT && !room.changes.has(key)) continue;
        room.world.setBlock(x,y,z,block);
        room.changes.set(key, { change, revision: ++room.revision });
      }
      for (const hit of Array.isArray(body.hits) ? body.hits.slice(0, 16) : []) {
        if (!Array.isArray(hit)) continue;
        const [id, damage] = hit;
        const victim = room.zombies.get(id);
        if (!victim || sanctuary || !Number.isFinite(damage) || damage < 1 || damage > 150 ||
            Math.hypot(victim.x-player.x, victim.y-player.y, victim.z-player.z) > 66 ||
            !canHitZombie(room.world, player, victim)) continue;
        victim.hp -= damage;
        if (victim.hp <= 0) {
          room.zombies.delete(id);
          player.kills = (player.kills || 0) + 1;
          recordZombieDeath(room, victim, now);
        }
      }
    }
    if (player.alive && !sanctuary && !player.driving) {
      const { day } = roomClock(room, now);
      for (const hit of Array.isArray(body.npcHits) ? body.npcHits.slice(0, 16) : []) {
        if (!Array.isArray(hit)) continue;
        const [id, damage] = hit;
        const victim = room.city.actors.get(id);
        if (!victim || !Number.isFinite(damage) || damage < 1 || damage > 150 ||
            Math.hypot(victim.x - player.x, victim.y - player.y, victim.z - player.z) > 66 ||
            !canHitZombie(room.world, player, victim)) continue;
        const loot = room.city.hurt(id, damage, day);
        if (loot) addRoomDrop(room, loot, now);
      }
    }
    for (const claim of Array.isArray(body.claimedDrops) ? body.claimedDrops.slice(0, 32) : []) {
      if (!Array.isArray(claim)) continue;
      const [dropId, taken] = claim;
      const drop = room.drops.get(dropId);
      if (!drop || !player.alive || player.driving || !Number.isInteger(taken) || taken < 1 ||
          Math.hypot(drop.x - player.x, drop.y - player.y - 0.9, drop.z - player.z) > 5.5) continue;
      const count = Math.min(taken, drop.count);
      player.dropGrants.push({ id: drop.id, itemId: drop.itemId, ammo: drop.ammo, count });
      drop.count -= count;
      if (drop.count <= 0) room.drops.delete(dropId);
    }
  }
  const after = Math.max(0, Number(body.revision) || 0);
  const afterDeath = Math.max(0, Number(body.deathId) || 0);
  const blocks = [...room.changes.values()].filter(edit => edit.revision > after).map(edit => edit.change);
  const deaths = room.deaths.filter(d => d.id > afterDeath).map(({ id, x, y, z, variant }) => ({ id, x, y, z, variant }));
  const drops = [...room.drops.values()]
    .filter(d => Math.hypot(d.x - player.x, d.z - player.z) <= 68)
    .map(dropView);
  const vehicles = nearbyVehicles(room, player);
  const safe = isCampSafe(player, room.world.generatorVersion);
  if (fresh) {
    player.lastOutcome = {
      damage: safe ? 0 : player.damage,
      banditDamage: safe ? 0 : player.banditDamage,
      kills: player.kills || 0,
    };
    player.damage = 0;
    player.banditDamage = 0;
    player.kills = 0;
  }
  const replay = !fresh && Number.isSafeInteger(body.sequence) && body.sequence === player.sequence
    ? player.lastOutcome
    : null;
  const damage = safe ? 0 : (fresh ? player.lastOutcome.damage : (replay?.damage ?? 0));
  const banditDamage = safe ? 0 : (fresh ? player.lastOutcome.banditDamage : (replay?.banditDamage ?? 0));
  const kills = fresh ? player.lastOutcome.kills : (replay?.kills ?? 0);
  return { clock: roomClock(room, now), revision: room.revision, deathId: room.nextDeath,
    players: [...room.players.values()].map(view), blocks, vehicles, deaths, drops, damage, banditDamage, kills,
    npcs: room.city.snapshots(),
    supply: room.city.supply.market(),
    supplyPurchased: body.sequence === player.sequence && player.supplyPurchased,
    dropGrants: body.sequence === player.sequence ? player.dropGrants : [],
    zombies: [...room.zombies.values()].map(({ id, x, y, z, yaw, hp, maxHp, variant }) =>
      ({ id, x, y, z, yaw, hp, maxHp: maxHp ?? 100, variant: variant || 'walker' })) };
}


export class RoomService {
  constructor(maxRooms = 16) {
    this.rooms = new Map();
    this.maxRooms = maxRooms;
    this.nextAdvance = 0;
  }

  advance() {
    const now = Date.now();
    if (now < this.nextAdvance) return;
    this.nextAdvance = now + 95;
    for (const [code, room] of this.rooms) {
      advanceRoom(room, now);
      if (!room.players.size && now - room.touched > 60000) this.rooms.delete(code);
    }
  }

  request(action, body) {
    const fail = (status, message) => {
      const error = new Error(message);
      error.status = status;
      throw error;
    };
    if (!body || typeof body !== 'object') fail(400, 'Некорректные данные.');
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 20) || 'Выживший' : 'Выживший';
    if (action === 'create') {
      if (this.rooms.size >= this.maxRooms) fail(409, 'Все комнаты заняты.');
      return join(newRoom(this.rooms), name);
    }
    const room = this.rooms.get(body.code);
    if (!room) fail(404, 'Комната не найдена.');
    if (action === 'join') {
      if (room.players.size >= PLAYER_LIMIT) fail(409, 'В комнате уже шесть игроков.');
      return join(room, name);
    }

    const player = room.players.get(body.token);
    if (!player) fail(404, 'Связь с комнатой потеряна.');
    if (action === 'leave') {
      releasePlayerVehicles(room, player.id);
      room.players.delete(body.token);
      return {};
    }
    if (action === 'respawn') {
      room.players.delete(body.token);
      const token = randomHex(16);
      room.players.set(token, player);
      return spawnPlayer(room, player, token);
    }
    if (action === 'tick') {
      player.seen = room.touched = Date.now();
      this.advance();
      return updatePlayer(room, player, body);
    }
    fail(404, 'Неизвестная команда.');
  }
}
