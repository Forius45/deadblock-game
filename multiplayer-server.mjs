import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import * as THREE from 'three';
import { BLOCK_INFO, CHUNK_SIZE, DAY_LENGTH_SECONDS } from './src/constants.js';
import { CITY_GENERATOR_VERSION, CITY_GROUND } from './src/city.js';
import { VoxelWorld } from './src/world.js';
import { findZombieRoute } from './src/zombie-navigation.js';

const rooms = new Map();
const ROOM_LIMIT = 16;
const PLAYER_LIMIT = 6;
const EDIT_LIMIT = 12000;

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

function clearSight(world, from, to) {
  const start = new THREE.Vector3(from.x, from.y + 1.3, from.z);
  const direction = new THREE.Vector3(to.x, to.y + 1.3, to.z).sub(start);
  const distance = direction.length();
  return !world.raycast(start, direction.normalize(), distance, true);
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
  for (const [token, player] of room.players) if (now - player.seen > 25000) room.players.delete(token);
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
  for (const [id, z] of zombies) {
    const ranked = players.map(player => ({ player, distance: Math.hypot(z.x - player.x, z.z - player.z) }));
    ranked.sort((a, b) => a.distance - b.distance);
    const victim = ranked[0];
    if (!victim || victim.distance > 54) {
      zombies.delete(id);
      continue;
    }
    const receiver = victim.player;
    if (victim.distance <= 1.6 && Math.abs(z.y - receiver.y) < 1.25 && clearSight(world, z, receiver)) {
      if (now > z.nextAttack && now >= receiver.protectedUntil && now >= receiver.nextHit) {
        receiver.damage += 13;
        receiver.nextHit = now + 1400;
        z.nextAttack = now + 1450;
      }
      continue;
    }
    if (now > z.planAt) {
      z.route = findZombieRoute(world, z, receiver);
      z.planAt = now + 900;
    }
    const waypoint = z.route[0] || receiver;
    const dx = waypoint.x - z.x, dz = waypoint.z - z.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .25 && z.route.length) {
      z.route.shift();
      continue;
    }
    if (distance < .01) continue;
    const phase = roomClock(room, now).time;
    const amount = Math.min(phase < .25 || phase > .75 ? .25 : .19, distance);
    const x = z.x + dx * amount / distance, nextZ = z.z + dz * amount / distance;
    const y = [z.y, z.y + 1, z.y - 1].find(height => groundOpen(world, x, height, nextZ));
    const crowded = [...zombies.values()].some(other => other !== z && other.y === y &&
      Math.hypot(other.x - z.x, other.z - z.z) >= .55 && Math.hypot(other.x - x, other.z - nextZ) < .55);
    if (y !== undefined && !crowded) {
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
    if (!groundOpen(world, x, y, z)) continue;
    if (players.some(p => Math.hypot(x - p.x, z - p.z) < 9)) continue;
    const id = room.nextZombie++;
    zombies.set(id, { id, x, y, z, yaw: 0, hp: 100, route: [], planAt: now, nextAttack: now });
    break;
  }
}
const tick = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    advanceRoom(room, now);
    if (!room.players.size && now - room.touched > 60000) rooms.delete(code);
  }
}, 100);
tick.unref();

function newRoom() {
  let code;
  do { code = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.buildChunkMesh = () => {};
  world.seed = randomInt(10000, 910000);
  const room = { code, world, players: new Map(), zombies: new Map(), changes: new Map(),
    revision: 0, nextZombie: 1, spawnAt: Date.now() + 3300, pruneAt: 0, touched: Date.now(),
    started: Date.now(), weather: 'clear', weatherEnds: Date.now() + randomInt(450,631) * 1000 };
  rooms.set(code, room);
  return room;
}

function view(player) {
  const { id, name, x, y, z, yaw, face, crouch, moving, held, backpack, alive } = player;
  return { id, name, x, y, z, yaw, face, crouch, moving, held, backpack, alive };
}

function join(room, name) {
  const id = randomUUID();
  const token = randomUUID();
  const player = { id, name, x: 8.5, y: CITY_GROUND + 1, z: 8.5, yaw: 0, face: 0,
    alive: true, damage: 0, sequence: 0, seen: Date.now(), nextHit: 0, protectedUntil: Date.now() + 15000 };
  room.players.set(token, player);
  room.touched = player.seen;
  nearbyChunks(room.world, player);
  return { code: room.code, id, token, seed: room.world.seed, version: CITY_GENERATOR_VERSION,
    revision: room.revision, blocks: Object.fromEntries(room.world.modifiedBlocks) };
}

function updatePlayer(room, player, body) {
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
  }
  nearbyChunks(room.world, player);
  if (Number.isSafeInteger(body.sequence) && body.sequence > player.sequence) {
    player.sequence = body.sequence;
    for (const change of Array.isArray(body.blocks) ? body.blocks.slice(0, 48) : []) {
      if (!Array.isArray(change) || change.length !== 4) continue;
      const [x,y,z,block] = change;
      if (![x,y,z,block].every(Number.isInteger) || !Object.hasOwn(BLOCK_INFO, block) || y < 1 || y >= room.world.sizeY ||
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
      if (!victim || !Number.isFinite(damage) || damage < 1 || damage > 150 ||
          Math.hypot(victim.x-player.x, victim.y-player.y, victim.z-player.z) > 66 ||
          !clearSight(room.world, player, victim)) continue;
      victim.hp -= damage;
      if (victim.hp <= 0) {
        room.zombies.delete(id);
        player.kills = (player.kills || 0) + 1;
      }
    }
  }
  const after = Math.max(0, Number(body.revision) || 0);
  const blocks = [...room.changes.values()].filter(edit => edit.revision > after).map(edit => edit.change);
  const damage = player.damage;
  player.damage = 0;
  const kills = player.kills || 0;
  player.kills = 0;
  return { clock: roomClock(room, Date.now()), revision: room.revision, players: [...room.players.values()].map(view), blocks, damage, kills,
    zombies: [...room.zombies.values()].map(({ id, x, y, z, yaw, hp }) => ({ id, x, y, z, yaw, hp })) };
}

export async function handleMultiplayer(req, res, route) {
  if (!route.startsWith('/api/rooms/')) return false;
  const reply = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control':'no-store' }).end(JSON.stringify(data));
  if (req.method !== 'POST') {
    reply(405, { error: 'Используйте меню мультиплеера в игре.' });
    return true;
  }
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32768) { reply(413, { error: 'Слишком большой запрос.' }); return true; }
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object') { reply(400, { error: 'Некорректные данные.' }); return true; }
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 20) || 'Выживший' : 'Выживший';
    let room = rooms.get(body.code);
    const action = route.slice('/api/rooms/'.length);
    if (action === 'create') {
      if (rooms.size >= ROOM_LIMIT) reply(409, { error: 'Все комнаты сервера заняты.' });
      else reply(200, join(newRoom(), name));
    } else if (!room) {
      reply(404, { error: 'Комната не найдена.' });
    } else if (action === 'join') {
      if (room.players.size >= PLAYER_LIMIT) reply(409, { error: 'В комнате уже шесть игроков.' });
      else reply(200, join(room, name));
    } else {
      const player = room.players.get(body.token);
      if (!player) reply(404, { error: 'Связь с комнатой потеряна.' });
      else if (action === 'leave') {
        room.players.delete(body.token);
        reply(200, {});
      } else if (action === 'tick') {
        player.seen = room.touched = Date.now();
        reply(200, updatePlayer(room, player, body));
      } else reply(404, { error: 'Неизвестная команда.' });
    }
  } catch {
    if (!res.headersSent) reply(400, { error: 'Сервер не смог прочитать запрос.' });
  }
  return true;
}
