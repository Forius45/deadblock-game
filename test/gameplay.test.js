import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BLOCK, CHUNK_SIZE, RECIPES } from '../src/constants.js';
import { DropManager } from '../src/drops.js';
import { INVENTORY_SIZE, Inventory } from '../src/inventory.js';
import { VoxelWorld } from '../src/world.js';
import { ZombieManager } from '../src/zombies.js';
import { ZomboidState } from '../src/zomboid.js';
import { CITY_BASE, CITY_GENERATOR_VERSION, CITY_GROUND, PROCEDURAL_CITY_VERSION } from '../src/city.js';
import { findZombieRoute } from '../src/zombie-navigation.js';
import { FurnaceManager } from '../src/stations.js';
import { loadSettings, parseSaveGame } from '../src/save.js';
import { daylightAtSunHeight, drainFlashlight, FLASHLIGHT_RUNTIME_SECONDS, replaceFlashlightBattery,
  savedFlashlightCharge } from '../src/flashlight.js';
import { movePlayerVertical } from '../src/player-body.js';
import { WildlifeManager } from '../src/wildlife.js';
import { RoomService } from '../src/room-service.js';

test('crafting keeps ingredients if there is only space for part of the result', () => {
  const inventory = new Inventory();
  inventory.slots.fill({ id: 'stone', count: 64 });
  inventory.slots[0] = { id: 'metal', count: 2 };
  inventory.slots[1] = { id: 'nails', count: 63 };
  const recipe = RECIPES.find(({ id }) => id === 'craft_nails');

  assert.equal(inventory.canCraft(recipe), false);
  assert.equal(inventory.craft(recipe.id), false);
  assert.equal(inventory.countItem('metal'), 2);
  assert.equal(inventory.countItem('nails'), 63);

  inventory.slots[0].count = 1;
  assert.equal(inventory.canCraft(recipe), true);
  assert.equal(inventory.craft(recipe.id), true);
  assert.equal(inventory.countItem('metal'), 0);
  assert.equal(inventory.countItem('nails'), 71);
});

test('legacy ammunition is migrated once and stays with its weapon', () => {
  const inventory = new Inventory();
  inventory.deserialize({
    slots: [{ id: 'pistol', count: 1 }, { id: 'pistol', count: 1 }],
    selected: 1,
    gunMag: { pistol: 7 },
  });
  assert.equal(inventory.slots[0].ammo, 0);
  assert.equal(inventory.slots[1].ammo, 7);

  inventory.swapSlots(1, 12);
  assert.equal(inventory.slots[12].ammo, 7);
  const restored = new Inventory();
  restored.deserialize(inventory.serialize());
  assert.equal(restored.slots[12].ammo, 7);
  assert.equal(restored.slots[0].ammo, 0);
});

function makeWorld() {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, new THREE.Texture());
  world.chunkData.set('0,0', {
    cx: 0, cz: 0,
    blocks: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * world.sizeY),
    lightKeys: new Set(),
  });
  return { scene, world };
}

function makeDrops(scene, world) {
  const drops = new DropManager(scene, world, null, {});
  const material = new THREE.MeshBasicMaterial();
  drops.getMaterialForItem = () => material;
  return drops;
}

function makeZombies(scene, world, particles = {}) {
  const context = {
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    putImageData() {},
    fillRect() {},
  };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    return new ZombieManager(scene, world, particles);
  } finally {
    delete globalThis.document;
  }
}

test('a partial pickup leaves the rest on the ground and saves it', () => {
  const { scene, world } = makeWorld();
  const drops = makeDrops(scene, world);
  const inventory = new Inventory();
  for (let i = 0; i < INVENTORY_SIZE; i++) inventory.slots[i] = { id: 'stone', count: 64 };
  inventory.slots[0] = { id: 'nails', count: 63 };
  drops.spawn('nails', 5, 8.5, 7.9, 8.5);
  drops.drops[0].age = 1;
  const picked = [];

  drops.update(0.02, new THREE.Vector3(8.5, 7, 8.5), inventory, (_id, count) => picked.push(count));
  assert.deepEqual(picked, [1]);
  assert.equal(inventory.countItem('nails'), 64);
  assert.equal(drops.drops[0].count, 4);

  const restored = makeDrops(scene, world);
  restored.restore(drops.serialize());
  inventory.slots[1] = null;
  restored.update(0.02, new THREE.Vector3(8.5, 7, 8.5), inventory, (_id, count) => picked.push(count));
  assert.deepEqual(picked, [1, 4]);
  assert.equal(restored.drops.length, 0);
});

test('dropped items stay on the ground until the player leaves pickup range', () => {
  const { scene, world } = makeWorld();
  const drops = makeDrops(scene, world);
  const inventory = new Inventory();
  const player = new THREE.Vector3(8.5, 7, 8.5);
  drops.spawn('pistol', 1, 8.5, 7.9, 8.5, { throwDirection: new THREE.Vector3(1, 0, 0), ammo: 7 });
  drops.drops[0].age = 1;
  drops.drops[0].vel.set(0, 0, 0);
  drops.update(0, player, inventory);
  assert.equal(inventory.countItem('pistol'), 0);

  drops.update(0, new THREE.Vector3(12.5, 7, 8.5), inventory);
  drops.update(0, player, inventory);
  assert.equal(inventory.slots[0].ammo, 7);
  assert.equal(drops.drops.length, 0);
});

test('doors share bash damage and only stop solid raycasts while closed', () => {
  const { scene, world } = makeWorld();
  const particles = { burst() {} };
  const zombies = makeZombies(scene, world, particles);
  const origin = new THREE.Vector3(7.5, 8.5, 8.5);
  const direction = new THREE.Vector3(1, 0, 0);
  assert.equal(world.placeDoor(8, 7, 8), true);
  zombies.tryBashBlock(8, 7, 8, {});
  zombies.tryBashBlock(8, 8, 8, {});
  assert.equal(world.blockDamage.get(world.damageKey(8, 8, 8)), 2);
  assert.equal(world.raycast(origin, direction, 2, true).blockId, BLOCK.DOOR_TOP_CLOSED);

  world.toggleDoor(8, 8, 8);
  assert.equal(world.raycast(origin, direction, 2, true), null);
  assert.equal(world.raycast(origin, direction, 2).blockId, BLOCK.DOOR_TOP_OPEN);
  world.toggleDoor(8, 7, 8);
  assert.equal(world.blockDamage.get(world.damageKey(8, 7, 8)), 2);
});

test('a zombie in melee range cannot bite through a solid wall', () => {
  const { scene, world } = makeWorld();
  world.setBlock(8, 6, 8, BLOCK.STONE);
  world.setBlock(10, 6, 8, BLOCK.STONE);
  world.setBlock(9, 7, 8, BLOCK.STONE);
  world.setBlock(9, 8, 8, BLOCK.STONE);
  const zombies = makeZombies(scene, world);
  assert.ok(zombies.spawnZombie(8.65, 8.5, 'brute'));
  const player = new THREE.Vector3(10.31, 7, 8.5);
  let bites = 0;
  const bite = () => bites++;

  zombies.update(0, player, false, 1, bite);
  assert.equal(bites, 0);
  world.setBlock(9, 7, 8, BLOCK.AIR);
  world.setBlock(9, 8, 8, BLOCK.AIR);
  zombies.update(0, player, false, 1, bite);
  assert.equal(bites, 1);
});

test('a vertical attack can hit a zombie at the edge of its hit box', () => {
  const { scene, world } = makeWorld();
  world.setBlock(8, 6, 8, BLOCK.STONE);
  const zombies = makeZombies(scene, world);
  const zombie = zombies.spawnZombie(8.5, 8.5);
  const direction = new THREE.Vector3(0, -1, 0);
  const hit = zombies.raycastHit(new THREE.Vector3(8.5 - 0.54, 11, 8.5), direction, 3);
  assert.equal(hit?.zombie, zombie);
  assert.ok(Number.isFinite(hit.dist));
  assert.equal(hit.headshot, true);
  assert.equal(zombies.raycastHit(new THREE.Vector3(8.5 - 0.55, 11, 8.5), direction, 3), null);
});

test('the active helicopter event keeps its remaining time after a save', () => {
  const state = new ZomboidState();
  state.helicopterTriggered = true;
  state.helicopterActiveTimer = 30;
  const restored = new ZomboidState();
  restored.deserialize(state.serialize());
  assert.equal(restored.helicopterTriggered, true);
  assert.equal(restored.helicopterActiveTimer, 30);
});

test('a ray crossing a diagonal seam hits the first wall even when the next cell is empty', () => {
  const { world } = makeWorld();
  world.setBlock(8, 8, 7, BLOCK.STONE);
  const origin = new THREE.Vector3(7.5, 8.5, 7.5);
  const direction = new THREE.Vector3(1, 0, 1).normalize();
  for (const solidOnly of [true, false]) {
    const hit = world.raycast(origin, direction, 4, solidOnly);
    assert.deepEqual([hit.x, hit.y, hit.z, hit.nx], [8, 8, 7, -1]);
    assert.ok(Math.abs(hit.dist - Math.SQRT1_2) < 1e-8);
  }
  world.setBlock(8, 8, 7, BLOCK.AIR);
  assert.equal(world.raycast(origin, direction, 4, true), null);
});

test('a ray along a voxel face sees solids on either side of the seam', () => {
  const { world } = makeWorld();
  const origin = new THREE.Vector3(8, 8.5, 7.5);
  const direction = new THREE.Vector3(0, 0, 1);
  for (const x of [7, 8]) {
    world.setBlock(x, 8, 8, BLOCK.STONE);
    const hit = world.raycast(origin, direction, 4, true);
    assert.deepEqual([hit.x, hit.y, hit.z, hit.nz], [x, 8, 8, -1]);
    world.setBlock(x, 8, 8, BLOCK.AIR);
  }
  assert.equal(world.raycast(origin, direction, 4, true), null);
});

test('city chunks join the same street grid and generate the same lots regardless of load order', () => {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  const other = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.generatorVersion = other.generatorVersion = PROCEDURAL_CITY_VERSION;
  for (const [x, z] of [[0, 0], [0, 1], [1, 1], [2, 1]]) world.generateChunkData(x, z);
  for (const [x, z] of [[2, 1], [1, 1], [0, 1], [0, 0]]) other.generateChunkData(x, z);
  for (const [key, chunk] of world.chunkData) assert.deepEqual(chunk.blocks, other.chunkData.get(key).blocks);

  assert.equal(world.getBlock(8, CITY_GROUND, 11), BLOCK.ASPHALT);
  assert.equal(world.getBlock(8, CITY_GROUND, 12), BLOCK.CROSSWALK_X);
  assert.equal(world.getBlock(4, CITY_GROUND, 15), BLOCK.SIDEWALK);
  for (const z of [15, 16, 23, 24, 26, 31]) assert.ok(
    [BLOCK.ASPHALT, BLOCK.ASPHALT_LINE, BLOCK.CROSSWALK_X].includes(world.getBlock(8, CITY_GROUND, z)),
  );
  assert.equal(world.getBlock(CITY_BASE.x, CITY_GROUND + 1, CITY_BASE.z), BLOCK.CAMPFIRE);
  for (const chunk of world.chunkData.values()) {
    assert.ok(chunk.blocks.some((cell) => cell === BLOCK.DOOR_CLOSED || cell === BLOCK.SIDEWALK));
  }
  assert.ok(world.getSurfaceY(30, 30) > CITY_GROUND + 4);
});

test('legacy saves preserve the original layout while city saves replay edited blocks', () => {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.updateAround = () => world.generateChunkData(0, 0);
  world.generate(42019, { '5,7,5': BLOCK.BARRICADE }, 8.5, 8.5, 1);
  assert.equal(world.generatorVersion, 1);
  assert.equal(world.getBlock(5, 7, 5), BLOCK.BARRICADE);
  assert.equal(world.getBlock(2, 7, 2), BLOCK.CAMPFIRE);
  assert.equal(world.getBlock(1, 7, 1), BLOCK.AIR);

  world.generate(42019, { '1,7,1': BLOCK.AIR }, 8.5, 8.5, CITY_GENERATOR_VERSION);
  assert.equal(world.generatorVersion, CITY_GENERATOR_VERSION);
  assert.equal(world.getBlock(1, 7, 1), BLOCK.AIR);
  assert.equal(world.lightBlocks.has('1,7,1'), false);
});

function makeNavigationWorld() {
  const { scene, world } = makeWorld();
  const blocks = world.chunkData.get('0,0').blocks;
  const set = (x, y, z, id) => { blocks[world.localIdx(x, y, z)] = id; };
  for (let x = 0; x < CHUNK_SIZE; x++) {
    for (let z = 0; z < CHUNK_SIZE; z++) set(x, 6, z, BLOCK.STONE);
  }
  return { scene, world, set };
}

test('a grounded player stays at the same height while walking at 60 to 360 Hz', () => {
  const { world } = makeNavigationWorld();
  for (const rate of [60, 120, 144, 240, 360]) {
    const dt = 1 / rate;
    const player = { pos: new THREE.Vector3(3.5, 7.001, 8.5), vel: new THREE.Vector3(), onGround: true };
    for (let frame = 0; frame < rate; frame++) {
      player.pos.x += 5 * dt;
      player.vel.y -= 22 * dt;
      movePlayerVertical(world, player, dt, () => null);
      assert.equal(player.onGround, true, `lost contact at ${rate} Hz`);
      assert.equal(player.pos.y, 7.001);
    }
    player.vel.y = 8.3;
    movePlayerVertical(world, player, dt, () => null);
    assert.ok(player.pos.y > 7.001);
    assert.equal(player.onGround, false);
  }
});

test('zombies search the area around a sound without being told the hidden player position', () => {
  const { scene, world, set } = makeNavigationWorld();
  for (let z = 2; z < 14; z++) for (let y = 7; y <= 9; y++) set(10, y, z, BLOCK.BRICK);
  const zombies = makeZombies(scene, world);
  const z = zombies.spawnZombie(6.5, 7.5);
  const hidden = new THREE.Vector3(12.5, 7, 7.5);
  const noise = z.group.position.clone();
  zombies.alertNear(noise);
  zombies.update(0.05, hidden, false, 1);
  assert.equal(z.seesPlayer, false);
  assert.ok(z.searchStep > 0);
  assert.ok(z.alertTimer > 0);
  assert.deepEqual(z.lastTarget.toArray(), noise.toArray());
  assert.ok(z.searchTarget.x < 10);
});

test('online zombies can hear a running player through a wall but lose a quiet hidden player', () => {
  const { world, set } = makeNavigationWorld();
  for (let z = 2; z < 14; z++) for (let y = 7; y <= 9; y++) set(8, y, z, BLOCK.BRICK);
  const service = new RoomService();
  const { code, token } = service.request('create', { name: 'Solo' });
  const room = service.rooms.get(code);
  room.world = world;
  room.spawnAt = Infinity;

  const z = { id: 1, x: 6.5, y: 7, z: 8.5, yaw: 0, route: [], planAt: 0 };
  room.zombies.set(z.id, z);
  const player = room.players.get(token);
  Object.assign(player, { x: 10.5, y: 7, z: 8.5, alive: true, moving: true, crouch: true });
  service.advance();
  assert.equal(z.target, null);

  player.crouch = false;
  service.nextAdvance = 0;
  service.advance();
  assert.deepEqual(z.target, { x: 10.5, y: 7, z: 8.5 });

  player.moving = false;
  player.z = 10.5;
  service.nextAdvance = 0;
  service.advance();
  assert.equal(z.target.z, 8.5);
});

test('a frightened deer skirts a wall instead of running straight into it', () => {
  const { world, scene, set } = makeNavigationWorld();
  for (let z = 4; z <= 9; z++) for (let y = 7; y <= 9; y++) set(8, y, z, BLOCK.BRICK);
  const wildlife = new WildlifeManager(scene, world, null);
  wildlife.spawnTimer = 100;
  const deer = wildlife.spawnAnimal(7.5, 7.5, 'deer_stag');
  const player = new THREE.Vector3(4.5, 7, 7.5);
  wildlife.alertNear(player);
  for (let frame = 0; frame < 25; frame++) wildlife.update(0.04, player, false, null);
  assert.ok(Math.abs(deer.group.position.z - 7.5) > 2);
  assert.ok(!wildlife.collidesAt(deer.group.position.x, 7, deer.group.position.z, deer.radius, deer.height));
});

test('a boar loses its charge at a wall and cannot hit through it or another floor', () => {
  const { world, scene, set } = makeNavigationWorld();
  const wildlife = new WildlifeManager(scene, world, null);
  wildlife.spawnTimer = 100;
  const boar = wildlife.spawnAnimal(7.6, 8.5, 'boar');
  const hunter = new THREE.Vector3(9.02, 7, 8.5);
  wildlife.damageAnimal(boar, 5, null, null, null, hunter);
  assert.ok(boar.chargeTimer > 0);
  for (let y = 7; y <= 9; y++) set(8, y, 8, BLOCK.BRICK);
  let hits = 0;
  wildlife.update(0.05, hunter, false, null, () => hits++);
  assert.equal(hits, 0);
  assert.equal(boar.chargeTimer, 0);

  const otherFloor = new THREE.Vector3(7.6, 8.5, 8.5);
  wildlife.damageAnimal(boar, 5, null, null, null, otherFloor);
  wildlife.update(0.05, otherFloor, false, null, () => hits++);
  assert.equal(hits, 0);
});

test('save transfer rejects non-game files and accepts old single-player saves', () => {
  assert.equal(parseSaveGame('{"inventory":{}}'), null);
  assert.equal(parseSaveGame('{"player":{"x":"8","z":8}}'), null);
  const old = { player: { x: 8.5, z: 8.5 }, generatorVersion: 3 };
  assert.deepEqual(parseSaveGame(JSON.stringify(old)), old);
});

test('zombies route around walls and prefer an open entrance over bashing a door', () => {
  const { world, set } = makeNavigationWorld();
  for (let z = 2; z < 14; z++) {
    if (z === 5) continue;
    for (let y = 7; y < 10; y++) set(8, y, z, BLOCK.BRICK);
  }
  set(8, 7, 8, BLOCK.DOOR_CLOSED);
  set(8, 8, 8, BLOCK.DOOR_TOP_CLOSED);
  const start = new THREE.Vector3(6.5, 7, 8.5);
  const target = new THREE.Vector3(10.5, 7, 8.5);
  const route = findZombieRoute(world, start, target);
  assert.ok(route.some(({ x, z }) => x === 8.5 && z === 5.5));
  assert.deepEqual(route.at(-1), { x: 10.5, y: 7, z: 8.5 });
});

test('zombies keep the heard location when the player moves behind a wall', () => {
  const { scene, world, set } = makeNavigationWorld();
  for (let y = 7; y < 10; y++) {
    for (let z = 4; z <= 12; z++) set(8, y, z, BLOCK.BRICK);
  }
  const zombies = makeZombies(scene, world);
  const zombie = zombies.spawnZombie(6.5, 8.5);
  const noise = new THREE.Vector3(10.5, 7, 8.5);
  const player = new THREE.Vector3(11.5, 7, 9.5);
  zombies.update(0.1, player, false, 1);
  assert.equal(zombie.seesPlayer, false);
  assert.equal(zombie.alertTimer, 0);
  zombies.alertNear(noise, 12);
  zombies.update(0.1, player, false, 1);
  assert.equal(zombie.seesPlayer, false);
  assert.deepEqual(zombie.lastTarget.toArray(), noise.toArray());
});

test('a pursuing zombie follows the route around a wall in the live update loop', () => {
  const { scene, world, set } = makeNavigationWorld();
  for (let z = 2; z < 14; z++) {
    if (z === 5) continue;
    for (let y = 7; y < 10; y++) set(8, y, z, BLOCK.BRICK);
  }
  const zombies = makeZombies(scene, world);
  zombies.spawnTimer = 100;
  const zombie = zombies.spawnZombie(6.5, 8.5);
  const receiver = new THREE.Vector3(10.5, 7, 8.5);
  zombies.alertNear(receiver, 15);
  let attack = false;
  for (let frame = 0; frame < 240 && !attack; frame++) {
    zombies.update(0.05, receiver, false, 1, () => { attack = true; });
  }
  assert.ok(zombie.group.position.x > 9);
  assert.ok(attack);
});


test('remote edits update streamed chunk data without building an offscreen mesh', () => {
  const { world } = makeWorld();
  const cx = 10;
  const x = cx * CHUNK_SIZE + 7;
  world.generateChunkData(cx, 0);

  world.applyRoomBlock(x, 8, 7, BLOCK.PLANKS);
  assert.equal(world.getBlock(x, 8, 7), BLOCK.PLANKS);
  assert.equal(world.modifiedBlocks.get(`${x},8,7`), BLOCK.PLANKS);
  assert.equal(world.chunkMeshes.has(`${cx},0`), false);

  world.updateAround(x, 7, 9, 45, 0, 0, true);
  assert.equal(world.chunkMeshes.has(`${cx},0`), true);
  assert.equal(world.getBlock(x, 8, 7), BLOCK.PLANKS);
});

test('windows have one pane and foliage ray picks the visible hanging face', () => {
  const { world } = makeWorld();
  world.setBlock(7, 8, 8, BLOCK.BRICK);
  world.setBlock(9, 8, 8, BLOCK.BRICK);
  world.setBlock(8, 8, 8, BLOCK.GLASS);
  world.buildChunkMesh(0, 0);
  assert.equal(world.chunkMeshes.get('0,0').glassMesh.geometry.attributes.position.count, 4);

  const alongGlass = new THREE.Vector3(1, 0, 0);
  const insideRecess = new THREE.Vector3(8.15, 8.45, 8.1);
  assert.equal(world.raycast(insideRecess, alongGlass, 0.4), null);
  const windowHit = world.raycast(new THREE.Vector3(8.5, 8.45, 7.25), new THREE.Vector3(0, 0, 1), 3);
  assert.equal(windowHit.blockId, BLOCK.GLASS);
  assert.ok(windowHit.dist > 1.1);

  world.setBlock(10, 7, 10, BLOCK.VINES);
  world.setBlock(10, 7, 9, BLOCK.WOOD_LOG);
  assert.equal(world.propRotation(10, 7, 10, BLOCK.VINES), 0);
  assert.equal(world.raycast(new THREE.Vector3(9.5, 7.5, 10.8), alongGlass, 2), null);
  assert.equal(world.raycast(new THREE.Vector3(9.5, 7.5, 10.2), alongGlass, 2).blockId, BLOCK.VINES);
});

test('dedicated FurnaceManager smelts stone, charcoal, and raw food in background and persists across save/load', () => {
  const mgr = new FurnaceManager();
  const key = '10,7,10';
  assert.equal(mgr.insertInto(key, 'input', 'stone', 4), 4);
  assert.equal(mgr.insertInto(key, 'fuel', 'wood', 1), 1);

  for (let i = 0; i < 120; i++) mgr.tick(0.1);
  const f = mgr.get(key);
  assert.equal(f.output?.id, 'metal');
  assert.ok(f.output.count >= 2);
  assert.equal(f.input, null);

  const inv = new Inventory();
  const moved = mgr.takeSlot(key, 'output', inv);
  assert.equal(moved, 2);
  assert.equal(inv.countItem('metal'), 2);

  // Smelt wood into charcoal, serialize & restore mid-burn
  assert.equal(mgr.insertInto(key, 'input', 'wood', 1), 1);
  mgr.tick(2.5);
  const saved = mgr.serialize();
  const restored = new FurnaceManager();
  restored.deserialize(saved);
  for (let i = 0; i < 60; i++) restored.tick(0.1);
  assert.equal(restored.get(key).output?.id, 'charcoal');
  assert.equal(restored.get(key).output?.count, 2);

  // Breaking furnace returns all remaining contents
  const drops = restored.removeFurnace(key);
  assert.equal(drops.some(d => d.id === 'charcoal' && d.count === 2), true);
  assert.equal(restored.furnaces.has(key), false);
});

test('a furnace advances only while burning and processes multiple batches across fuel changes', () => {
  const mgr = new FurnaceManager();
  const key = '8,7,10';
  mgr.insertInto(key, 'input', 'stone', 8);
  mgr.insertInto(key, 'fuel', 'cloth', 1);

  const first = mgr.tick(12, key);
  assert.equal(first.completed, 1);
  assert.equal(first.watchedSlotsChanged, true);
  assert.equal(mgr.get(key).cookTime, 0);
  assert.equal(mgr.isBurning(key), false);

  mgr.insertInto(key, 'fuel', 'cloth', 3);
  assert.equal(mgr.tick(16.5, key).completed, 3);
  assert.equal(mgr.get(key).output.count, 4);
  assert.equal(mgr.get(key).burnTime, 4.5);
});

test('a blocked furnace keeps its fuel and reports ignition for the watched slots', () => {
  const mgr = new FurnaceManager();
  const key = '8,7,10';
  mgr.deserialize({ [key]: {
    input: { id: 'raw_food', count: 2 },
    fuel: { id: 'wood', count: 1 },
    output: { id: 'metal', count: 4 },
  } });
  assert.equal(mgr.tick(8, key).watchedSlotsChanged, false);
  assert.equal(mgr.isBurning(key), false);
  assert.equal(mgr.get(key).fuel.count, 1);

  assert.equal(mgr.takeSlot(key, 'output', new Inventory()), 4);
  const started = mgr.tick(0.1, key);
  assert.equal(started.watchedSlotsChanged, true);
  assert.equal(started.completed, 0);
  assert.equal(mgr.get(key).fuel, null);
  assert.equal(mgr.isBurning(key), true);
});

test('workbench batch counts respect inventory space and never spend ingredients while previewing', () => {
  const inventory = new Inventory();
  inventory.slots.fill({ id: 'stone', count: 64 });
  inventory.slots[0] = { id: 'cloth', count: 30 };
  inventory.slots[1] = { id: 'nails', count: 16 };
  inventory.slots[2] = null;
  const recipe = RECIPES.find(({ id }) => id === 'craft_school_bag');
  const before = inventory.serialize();

  assert.equal(inventory.countCraftable(recipe, { nearWorkbench: true }, 99), 1);
  assert.deepEqual(inventory.serialize(), before);
  assert.equal(inventory.craft(recipe.id), true);
  assert.equal(inventory.countCraftable(recipe, { nearWorkbench: true }, 99), 0);
});

test('an unlit furnace does not replace a campfire for cooking', () => {
  const inventory = new Inventory();
  inventory.addItem('raw_food', 1);
  const recipe = RECIPES.find(({ id }) => id === 'craft_cooked_food');

  assert.equal(inventory.canCraft(recipe, { nearFurnace: true }), false);
  assert.equal(inventory.canCraft(recipe, { nearFurnace: true, nearBurningFurnace: true }), true);
  assert.equal(inventory.canCraft(recipe, { nearCampfire: true }), true);
});

test('workbench recipes and 60Hz-unlimited FPS settings defaults are configured', () => {
  const defaults = loadSettings();
  assert.equal(defaults.fpsLimit, 0);
  assert.equal(defaults.showFps, true);
  const inv = new Inventory();
  inv.addItem('metal', 5);
  inv.addItem('nails', 6);
  inv.addItem('cloth', 4);
  assert.equal(inv.craft('craft_repair_kit', { nearWorkbench: false }), false);
  assert.equal(inv.craft('craft_repair_kit', { nearWorkbench: true }), true);
  assert.equal(inv.countItem('repair_kit'), 1);
  assert.ok(RECIPES.every(r => typeof r.category === 'string' && r.category.length > 0));
});

test('darkness fades in around sunset and leaves daylight unchanged', () => {
  assert.equal(daylightAtSunHeight(1), 1);
  assert.equal(daylightAtSunHeight(0.35), 1);
  assert.ok(daylightAtSunHeight(0.08) > daylightAtSunHeight(0));
  assert.equal(daylightAtSunHeight(-0.1), 0);
  assert.equal(daylightAtSunHeight(-1), 0);
});

test('a flashlight uses charge only while on, switches off at zero, and reads older saves', () => {
  const player = { flashlightCharge: 0.3, flashlightOn: false };
  assert.equal(drainFlashlight(player, 1), false);
  assert.equal(player.flashlightCharge, 0.3);

  player.flashlightOn = true;
  assert.equal(drainFlashlight(player, 0.1), false);
  assert.equal(drainFlashlight(player, 0.1), false);
  assert.equal(drainFlashlight(player, 0.1), true);
  assert.equal(player.flashlightCharge, 0);
  assert.equal(player.flashlightOn, false);
  assert.equal(savedFlashlightCharge(undefined), FLASHLIGHT_RUNTIME_SECONDS);
  assert.equal(savedFlashlightCharge(0), 0);
  assert.equal(savedFlashlightCharge(13.5), 13.5);
});

test('batteries can be looted and replace the charge without spending a spare at full charge', () => {
  const inventory = new Inventory();
  inventory.giveStarterKit();
  assert.equal(inventory.countItem('battery'), 1);
  assert.ok(inventory.rollShelfLoot(() => 0.2).some(({ id }) => id === 'battery'));
  const index = inventory.slots.findIndex(slot => slot?.id === 'battery');
  const player = { flashlightCharge: 20, flashlightOn: false };
  assert.equal(replaceFlashlightBattery(player, inventory, 0), false);
  assert.equal(replaceFlashlightBattery(player, inventory, index), true);
  assert.equal(player.flashlightCharge, FLASHLIGHT_RUNTIME_SECONDS);
  assert.equal(player.flashlightOn, false);
  assert.equal(inventory.countItem('battery'), 0);
  inventory.addItem('battery', 1);
  assert.equal(replaceFlashlightBattery(player, inventory, inventory.slots.findIndex(slot => slot?.id === 'battery')), false);
  assert.equal(inventory.countItem('battery'), 1);
});
