import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BLOCK, CHUNK_SIZE, RECIPES } from '../src/constants.js';
import { DropManager } from '../src/drops.js';
import { INVENTORY_SIZE, Inventory } from '../src/inventory.js';
import { VoxelWorld } from '../src/world.js';
import { ZombieManager } from '../src/zombies.js';
import { ZomboidState } from '../src/zomboid.js';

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
