import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Texture } from 'three';
import { CAMP, CAMP_VERSION, isCampSafe } from '../src/camp.js';
import { CAMP_SHOPS, CAPS, tradeRecipe } from '../src/camp-trade.js';
import { CITY_GENERATOR_VERSION, RIVERSIDE_VERSION } from '../src/city.js';
import { CitySimulation } from '../src/city-npcs.js';
import { BLOCK, ITEMS } from '../src/constants.js';
import { Inventory } from '../src/inventory.js';
import { RoomService } from '../src/room-service.js';
import { VoxelWorld } from '../src/world.js';

function city(version) {
  const world = new VoxelWorld(new Scene(), new Texture());
  world.buildChunkMesh = () => {};
  world.generate(3030, null, 18, 8, version);
  return world;
}

test('new Riverside has an open camp gate, a closed perimeter and usable lodging', () => {
  const world = city(CAMP_VERSION);
  assert.equal(world.getBlock(14, 7, 9), BLOCK.AIR);
  assert.equal(world.getBlock(14, 7, 6), BLOCK.BARRICADE);
  assert.equal(world.getBlock(14, 8, 6), BLOCK.BARRICADE);
  assert.equal(world.getBlock(17, 7, 16), BLOCK.BED_HEAD_Z);
  assert.ok(world.isUnderRoof(17.5, 7, 16.5));
  assert.ok(isCampSafe({ ...CAMP, y: 7 }, CAMP_VERSION));
  assert.ok(!isCampSafe({ x: 8.5, y: 7, z: 8.5 }, CAMP_VERSION));
  assert.ok(!isCampSafe({ ...CAMP, y: 7 }, RIVERSIDE_VERSION));
  assert.notEqual(city(RIVERSIDE_VERSION).getBlock(14, 7, 6), BLOCK.BARRICADE);
});

test('patrols attack outside the camp, residents move and bandits do not immediately respawn', () => {
  const world = city(CAMP_VERSION);
  const sim = new CitySimulation();
  const bandit = sim.actors.get('bandit-0-0');
  const resident = sim.actors.get('resident-0');
  const start = { ...resident };
  Object.assign(bandit, { x: 11.6, y: 7.001, z: 9.5 });
  let attacks = 0;
  for (let frame = 0; frame < 60; frame++) {
    sim.update(0.1, world, [{ x: 15.5, y: 7, z: 9.5 }], 1, 0.5, () => true, () => attacks++);
  }
  assert.equal(attacks, 0);
  assert.ok(!isCampSafe(bandit, CAMP_VERSION));
  assert.ok(Math.hypot(resident.x - start.x, resident.z - start.z) > 1);
  Object.assign(bandit, { x: 11.5, z: 9.5 });
  sim.update(0.1, world, [{ x: 10.1, y: 7, z: 9.5 }], 1, 0.5, () => true, () => attacks++);
  assert.equal(attacks, 1);
  assert.equal(sim.hurt(bandit.id, 65, 1).itemId, CAPS);
  const reloaded = new CitySimulation();
  reloaded.restore(sim.serialize());
  reloaded.update(0.1, world, [], 1, 0.8, () => true, () => {});
  assert.ok(!reloaded.snapshots().some(({ id }) => id === bandit.id));
  reloaded.update(0.1, world, [], 2, 0.5, () => true, () => {});
  assert.ok(reloaded.snapshots().some(({ id }) => id === bandit.id));
});

test('trader payments are atomic and use the same caps for buying and selling', () => {
  const bag = new Inventory();
  bag.addItem(CAPS, 14);
  const buy = tradeRecipe(...CAMP_SHOPS.supply.buy[0], true);
  const sell = tradeRecipe(...CAMP_SHOPS.supply.sell[0], false);
  for (const shop of Object.values(CAMP_SHOPS)) {
    for (const [id] of [...shop.buy, ...shop.sell]) assert.ok(ITEMS[id], id);
  }
  bag.slots = bag.slots.map((slot) => slot || { id: 'cloth', count: 8 });
  assert.equal(bag.craftedSlots(buy, false), null);
  assert.equal(bag.countItem(CAPS), 14);
  bag.slots[2] = null;
  bag.slots = bag.craftedSlots(buy, false);
  assert.equal(bag.countItem(CAPS), 10);
  assert.equal(bag.countItem('water'), 1);
  bag.slots = bag.craftedSlots(sell, false);
  assert.equal(bag.countItem(CAPS), 13);
});

test('room shares the new camp and bandit loot and clears damage on entry to safety', () => {
  const service = new RoomService(1);
  const host = service.request('create', { name: 'Host' });
  const guest = service.request('join', { code: host.code, name: 'Guest' });
  const room = service.rooms.get(host.code);
  service.nextAdvance = Infinity;
  assert.equal(host.version, CITY_GENERATOR_VERSION);
  assert.deepEqual(host.npcs, guest.npcs);
  const bandit = room.city.actors.get('bandit-0-0');
  Object.assign(bandit, { x: 8.5, y: 7, z: -9.5 });
  const tick = (member, sequence, x, z, extra) => service.request('tick', {
    code: host.code, token: member.token, sequence, state: { x, y: 7, z, yaw: 0 }, ...extra,
  });
  const result = tick(host, 1, 8.5, -12.5, { npcHits: [[bandit.id, 65]] });
  assert.ok(!result.npcs.some(({ id }) => id === bandit.id));
  assert.ok(tick(guest, 1, 8.5, -12.5).drops.some(({ itemId }) => itemId === CAPS));
  const state = room.players.get(host.token);
  state.damage = 10;
  state.banditDamage = 8;
  const sheltered = tick(host, 2, 16.5, 6.5, { blocks: [[14, 7, 6, BLOCK.AIR]] });
  assert.equal(sheltered.damage + sheltered.banditDamage, 0);
  assert.equal(room.world.getBlock(14, 7, 6), BLOCK.BARRICADE);
});
