import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Texture } from 'three';
import { BLOCK } from '../src/constants.js';
import { CITY_GENERATOR_VERSION } from '../src/city.js';
import { CitySimulation } from '../src/city-npcs.js';
import { RoomService } from '../src/room-service.js';
import { RoomClient } from '../src/multiplayer.js';
import { VoxelWorld } from '../src/world.js';

const unstreamed = {
  generatorVersion: CITY_GENERATOR_VERSION,
  hasChunkAt: () => false,
  isSolid() { assert.fail('an unloaded trip should not probe block collisions'); },
  generateChunkData() { assert.fail('a trip should never stream chunks'); },
};
const remote = { x: 180, y: 7, z: 180 };
const camp = { x: 17.5, y: 7, z: 9.5 };
const road = { x: -9.5, y: 7, z: -8.5 };
const tick = (sim, world, player, hours, dt = 0.1, day = 1) =>
  sim.update(dt, world, [player], day, hours / 24, () => false, () => {});

function city() {
  const world = new VoxelWorld(new Scene(), new Texture());
  world.buildChunkMesh = () => {};
  world.generate(3030, null, 8, 8, CITY_GENERATOR_VERSION);
  return world;
}

test('a trip in an unloaded district delivers stock that remains available when the player returns', () => {
  const sim = new CitySimulation();
  tick(sim, unstreamed, remote, 9.7);
  assert.equal(sim.supply.phase, 'outbound');
  tick(sim, unstreamed, remote, 13);
  assert.equal(sim.supply.phase, 'search');
  tick(sim, unstreamed, remote, 15);
  assert.equal(sim.supply.phase, 'return');
  assert.ok(sim.supply.serialize(sim.scouts).progress > 0);
  tick(sim, unstreamed, remote, 17.01);
  assert.deepEqual(sim.supply.market(), { stock: 6, lastDeliveryDay: 1, phase: 'rest' });
  tick(sim, city(), camp, 17.1);
  assert.equal(sim.supply.stock, 6);
  assert.equal(sim.snapshots().filter(({ id }) => id.startsWith('scout-')).length, 2);
});

test('saving mid-trip restores its time, segment and physical movement without respawning in camp', () => {
  const world = city();
  const sim = new CitySimulation();
  tick(sim, world, road, 10.1);
  const saved = JSON.parse(JSON.stringify(sim.supply.serialize(sim.scouts)));
  assert.equal(saved.phase, 'outbound');
  assert.ok(saved.segment > 0);
  const restored = new CitySimulation();
  restored.supply.restore(saved, restored.scouts);
  tick(restored, world, road, 10.1 + 1 / 3600);
  assert.equal(restored.supply.phase, saved.phase);
  for (const [i, npc] of restored.scouts.entries()) {
    assert.ok(npc.materialized);
    assert.ok(Math.hypot(npc.x - saved.scouts[i].x, npc.z - saved.scouts[i].z) <= 0.17);
    assert.ok(npc.x < camp.x - 6);
  }
});

test('reloading after a delivery preserves purchases and never repeats the same batch', () => {
  const sim = new CitySimulation();
  tick(sim, unstreamed, remote, 17.1);
  assert.ok(sim.supply.take());
  assert.ok(sim.supply.take());
  const restored = new CitySimulation();
  restored.supply.restore(JSON.parse(JSON.stringify(sim.supply.serialize(sim.scouts))), restored.scouts);
  for (const hours of [17.1, 17.2, 20]) tick(restored, unstreamed, remote, hours);
  assert.equal(restored.supply.stock, 4);
  tick(restored, unstreamed, remote, 17.1, 0.1, 2);
  assert.equal(restored.supply.stock, 10);
  assert.equal(restored.supply.lastDeliveryDay, 2);
});

test('observed scouts navigate around a blocked section without a position jump and return the same day', () => {
  const world = city();
  world.setBlock(12, 7, 9, BLOCK.BRICK);
  world.setBlock(12, 8, 9, BLOCK.BRICK);
  const sim = new CitySimulation();
  const dt = 0.1;
  for (let second = 0; second <= 280; second += dt) {
    const previous = sim.scouts.map(({ x, z, materialized }) => ({ x, z, materialized }));
    const observer = { x: previous[0].x, y: 7, z: previous[0].z };
    tick(sim, world, observer, 8 + second / 30, dt);
    for (const [i, npc] of sim.scouts.entries()) {
      if (!previous[i].materialized || !npc.materialized) continue;
      assert.ok(Math.hypot(npc.x - previous[i].x, npc.z - previous[i].z) <= dt * 1.65 + 1e-6);
      assert.ok(!world.isSolid(Math.floor(npc.x), 7, Math.floor(npc.z)));
    }
  }
  assert.ok(sim.scouts.every((npc) => npc.materialized));
  assert.equal(sim.supply.stock, 6, JSON.stringify(sim.supply.serialize(sim.scouts)));
});

test('waiting at the camp returns a delivery even when the mall chunks are never loaded', () => {
  const sim = new CitySimulation();
  const campChunks = { ...unstreamed,
    hasChunkAt: (x, z) => x >= 0 && x < 48 && z >= -16 && z < 32,
    isSolid: (x, y, z) => y === 6,
  };
  for (let second = 0; second <= 280; second += 0.1) tick(sim, campChunks, camp, 8 + second / 30);
  assert.equal(sim.supply.stock, 6);
});

test('two room buyers cannot both receive the last can, and retrying an accepted tick preserves its receipt', () => {
  const service = new RoomService(1);
  const host = service.request('create', { name: 'Host' });
  const guest = service.request('join', { code: host.code, name: 'Guest' });
  const room = service.rooms.get(host.code);
  service.nextAdvance = Infinity;
  tick(room.city, unstreamed, remote, 17.1);
  for (let i = 0; i < 5; i++) assert.ok(room.city.supply.take());
  const order = (info) => service.request('tick', {
    code: info.code, token: info.token, sequence: 1, buySupply: true,
    state: { x: 20.5, y: 7, z: 7.5, yaw: 0 },
  });
  assert.equal(order(host).supplyPurchased, true);
  const denied = order(guest);
  assert.equal(denied.supplyPurchased, false);
  assert.equal(denied.supply.stock, 0);
  assert.equal(order(host).supplyPurchased, true);
  assert.equal(room.city.supply.stock, 0);
});

test('room clients each get one purchase result when the winning response has to be retried', async () => {
  const service = new RoomService(1);
  const host = service.request('create', { name: 'Host' });
  const guest = service.request('join', { code: host.code, name: 'Guest' });
  service.nextAdvance = Infinity;
  const room = service.rooms.get(host.code);
  tick(room.city, unstreamed, remote, 17.1);
  for (let i = 0; i < 5; i++) room.city.supply.take();
  const settlements = [];
  let lostResponse = false;
  const clients = [host, guest].map((info) => {
    const transport = {
      async request(action, body) {
        const result = service.request(action, body);
        if (info.id === host.id && !lostResponse) {
          lostResponse = true;
          throw new Error('dropped response');
        }
        return result;
      },
    };
    const client = new RoomClient(new Scene(), {}, {}, { ...info, transport }, {
      status() {}, update() {}, disconnect() {},
    });
    client.applyPlayers = () => {};
    assert.ok(client.buySupply((accepted) => settlements.push([info.id, accepted])));
    return client;
  });
  const state = { x: 20.5, y: 7, z: 7.5, yaw: 0 };
  await Promise.all(clients.map((client) => client.send(state)));
  assert.deepEqual(settlements, [[guest.id, false]]);
  await clients[0].send(state);
  await clients[0].send(state);
  assert.deepEqual(settlements, [[guest.id, false], [host.id, true]]);
  assert.equal(clients[0].supply.stock, 0);
  assert.equal(clients[1].supply.stock, 0);
});
