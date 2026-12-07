import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import * as THREE from 'three';
import { handleMultiplayer } from '../multiplayer-server.mjs';
import { BLOCK, ITEMS } from '../src/constants.js';
import { RoomService } from '../src/room-service.js';
import { RoomClient } from '../src/multiplayer.js';
import { remoteRequests, servePeer } from '../src/peer-room.js';
import { createShortCode, formatShortCode, normalizeShortCode, buildIceServers, channelFor, DEFAULT_STUN_SERVERS } from '../src/internet-room.js';
import { VoxelWorld } from '../src/world.js';
import { VehicleFleet } from '../src/vehicles.js';
import { ZombieManager, rollZombieLoot } from '../src/zombies.js';
import { DropManager } from '../src/drops.js';
import { Inventory } from '../src/inventory.js';
import { createAvatar } from '../src/player-body.js';

test('two clients share a room seed, block edits and server clock', async () => {
  const server = http.createServer((req, res) => handleMultiplayer(req, res, req.url));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const request = async (action, body) => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/rooms/' + action,
        { method: 'POST', body: JSON.stringify(body) });
      return { status: response.status, data: await response.json() };
    };
    const { data: host } = await request('create', { name: 'Алиса' });
    const { data: guest } = await request('join', { name: 'Борис', code: host.code });
    assert.equal(guest.seed, host.seed);
    assert.notEqual(guest.token, host.token);
    const state = { x: 8.5, y: 7, z: 8.5, yaw: 0 };
    const first = await request('tick', {
      code: host.code, token: host.token, state, sequence: 1,
      blocks: [[8,7,6,BLOCK.CHEST], [100,7,100,BLOCK.CHEST]],
    });
    assert.deepEqual(first.data.blocks, [[8,7,6,BLOCK.CHEST]]);
    const second = await request('tick', { code: guest.code, token: guest.token, state, sequence: 1 });
    assert.deepEqual(second.data.blocks, first.data.blocks);
    assert.deepEqual(second.data.players.map(player => player.name), ['Алиса','Борис']);
    assert.equal(second.data.clock.weather, first.data.clock.weather);
    assert.ok(Math.abs(second.data.clock.time - first.data.clock.time) < .01);
    const { data: respawned } = await request('respawn', { code: guest.code, token: guest.token });
    assert.equal(respawned.id, guest.id);
    assert.notEqual(respawned.token, guest.token);
    assert.equal(respawned.blocks['8,7,6'], BLOCK.CHEST);
    const expired = await request('tick', { code: guest.code, token: guest.token });
    assert.equal(expired.status, 404);
    await request('leave', respawned);
    const after = await request('tick', { code: host.code, token: host.token, revision: second.data.revision });
    assert.equal(after.data.players.length, 1);
    assert.deepEqual(after.data.blocks, []);
    await request('leave', host);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('short internet room codes generate, format, and normalize cleanly', () => {
  const code = createShortCode();
  assert.equal(code.length, 8);
  const formatted = formatShortCode(code);
  assert.match(formatted, /^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
  assert.equal(normalizeShortCode(`  ${formatted.toLowerCase()}  `), code);
  assert.equal(normalizeShortCode('123'), null);
  assert.equal(normalizeShortCode('OOOO-0000'), null);
});

test('servePeer and remoteRequests synchronize join, block edits, and leave over framed peer channel', async () => {
  const service = new RoomService(1);
  const hostInfo = service.request('create', { name: 'Ведущий' });

  const hostChannel = new EventTarget();
  const guestChannel = new EventTarget();
  hostChannel.readyState = 'open';
  guestChannel.readyState = 'open';
  hostChannel.send = data => queueMicrotask(() => guestChannel.dispatchEvent(new MessageEvent('message', { data })));
  guestChannel.send = data => queueMicrotask(() => hostChannel.dispatchEvent(new MessageEvent('message', { data })));

  servePeer(hostChannel, service, hostInfo.code);
  const request = remoteRequests(guestChannel);
  const joined = await request('join', { name: 'Друг' });
  assert.equal(joined.seed, hostInfo.seed);

  const tick = await request('tick', {
    token: joined.token,
    revision: joined.revision,
    sequence: 1,
    state: { x: 8.5, y: 7, z: 8.5, yaw: 0 },
    blocks: [[8, 7, 6, BLOCK.CHEST]],
  });
  assert.deepEqual(tick.blocks, [[8, 7, 6, BLOCK.CHEST]]);
  assert.equal(tick.players.length, 2);

  await request('leave', { token: joined.token });
  assert.equal(service.rooms.get(hostInfo.code).players.size, 1);
});

test('internet multiplayer builds verified STUN/TURN servers, handles PeerJS NotOpenYet race, and separates spawn offsets', async () => {
  const servers = buildIceServers({
    urls: 'turn:relay.example.com:3478?transport=udp, turns:relay.example.com:5349?transport=tcp',
    username: 'u1',
    credential: 'p1',
  });
  assert.equal(servers.length, DEFAULT_STUN_SERVERS.length + 2);
  assert.ok(servers.some(s => s.urls === 'stun:global.stun.twilio.com:3478'));
  const turns = servers.filter(s => typeof s.urls === 'string' && s.urls.startsWith('turn'));
  assert.deepEqual(turns.map(t => t.urls), ['turn:relay.example.com:3478?transport=udp', 'turns:relay.example.com:5349?transport=tcp']);
  assert.equal(turns[0].username, 'u1');
  assert.equal(turns[0].credential, 'p1');

  // Simulate PeerJS DataConnection race: open=false initially, then open event fires later
  const listeners = new Map();
  const sent = [];
  const fakeConn = {
    open: false,
    dataChannel: { readyState: 'connecting', send: (d) => sent.push('dc:' + d) },
    on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
    emit(ev, ...args) { for (const fn of listeners.get(ev) || []) fn(...args); },
    send(d) {
      if (!this.open) {
        this.emit('error', { type: 'not-open-yet', message: 'Connection is not open' });
        return;
      }
      sent.push('conn:' + d);
    },
    close() {},
  };
  const ch = channelFor(fakeConn);
  ch.send('hello-before-open');
  assert.equal(sent.length, 0);
  // Transient not-open-yet error must NOT close the channel!
  let closed = false;
  ch.addEventListener('close', () => { closed = true; });
  fakeConn.emit('error', { type: 'not-open-yet' });
  assert.equal(closed, false);
  // Once open fires, queued payload flushes automatically
  fakeConn.open = true;
  fakeConn.emit('open');
  assert.deepEqual(sent, ['conn:hello-before-open']);

  // RoomService gives host and guests distinct spawn coordinates so avatars are immediately visible!
  const svc = new RoomService(2);
  const host = svc.request('create', { name: 'Хост' });
  const guest = svc.request('join', { code: host.code, name: 'Гость' });
  assert.ok(host.spawn && guest.spawn);
  assert.ok(Math.hypot(host.spawn.x - guest.spawn.x, host.spawn.z - guest.spawn.z) >= 1.5);
});

function makeStubCanvasDoc() {
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
  };
  return { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
}

test('multiplayer synchronizes driven vehicles, driver lock, seated avatar placement, and held item visibility', () => {
  const svc = new RoomService(2);
  const host = svc.request('create', { name: 'Водитель' });
  const guest = svc.request('join', { code: host.code, name: 'Пассажир' });

  // Player 1 enters and drives car "11,12" to a new position with headlights ON
  const drivenSnapshot = {
    id: '11,12', x: 24.5, y: 7, z: 18.25, yaw: Math.PI / 2,
    speed: 6.5, steerAngle: 0.25, headlights: true, braking: false,
    reversing: false, engineOn: true, panels: 0, fuel: 72, condition: 91, driving: true,
  };
  const hostTick = svc.request('tick', {
    code: host.code, token: host.token, sequence: 1, revision: host.revision,
    state: { x: 24.5, y: 7, z: 18.25, yaw: Math.PI / 2, driving: true, vehicleId: '11,12', alive: true },
    vehicles: [drivenSnapshot],
  });
  assert.equal(hostTick.vehicles.length, 1);
  assert.equal(hostTick.vehicles[0].driverId, host.id);

  // Player 2 cannot hijack Player 1's car while Player 1 is driving it
  const hijackAttempt = svc.request('tick', {
    code: host.code, token: guest.token, sequence: 1, revision: guest.revision,
    state: { x: 20, y: 7, z: 18, yaw: 0, driving: true, vehicleId: '11,12', alive: true },
    vehicles: [{ ...drivenSnapshot, x: 50, z: 50, driving: true }],
  });
  assert.equal(hijackAttempt.vehicles[0].driverId, host.id);
  assert.equal(hijackAttempt.vehicles[0].x, 24.5);

  // Late-joining Player 3 immediately receives the live vehicle on join!
  const late = svc.request('join', { code: host.code, name: 'Гость2' });
  assert.equal(late.vehicles.length, 1);
  assert.equal(late.vehicles[0].id, '11,12');
  assert.equal(late.vehicles[0].x, 24.5);

  // On Player 2's client, VehicleFleet + RoomClient render the car AND place Player 1 in the driver seat
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, new THREE.Texture());
  world.buildChunkMesh = () => {};
  world.generate(host.seed, null, 20, 18, host.version);
  const fleet = new VehicleFleet(scene, world);
  globalThis.document = makeStubCanvasDoc();
  try {
    const zombies = new ZombieManager(scene, world, { burst() {} });
    const client = new RoomClient(scene, world, zombies, guest, {
      fleet,
      status() {},
      update() {},
      disconnect() {},
    });
    fleet.applyNetworkVehicles(hijackAttempt.vehicles, guest.id, { x: 20, y: 7, z: 18 });
    const remoteCar = fleet.live.get('11,12');
    assert.ok(remoteCar, 'second player must see the car player 1 is sitting in');
    assert.equal(remoteCar.remoteDriverId, host.id);
    assert.equal(remoteCar.headlights, true);
    assert.ok(Math.abs(remoteCar.x - 24.5) < 0.01);

    client.applyPlayers(hijackAttempt.players);
    client.update(0.05, { x: 20, y: 7, z: 18, yaw: 0, alive: true });
    const driverEntry = client.players.get(host.id);
    assert.ok(driverEntry);
    assert.ok(Math.abs(driverEntry.avatar.position.x - (remoteCar.x - 0.36 * Math.cos(remoteCar.yaw))) < 0.01);
    assert.ok(Math.abs(driverEntry.avatar.position.z - (remoteCar.z + 0.36 * Math.sin(remoteCar.yaw))) < 0.01);
    client.close(false);
  } finally {
    delete globalThis.document;
  }

  // Exiting or leaving releases the driver lock cleanly
  svc.request('leave', { code: host.code, token: host.token });
  const afterLeave = svc.request('tick', {
    code: host.code, token: guest.token, sequence: 2, revision: hijackAttempt.revision,
    state: { x: 20, y: 7, z: 18, yaw: 0, driving: false, alive: true },
  });
  assert.equal(afterLeave.vehicles[0].driverId, null);

  // Avatar restores held item visibility after sitting in a car and exiting
  const avatar = createAvatar();
  avatar.setHeldItem(ITEMS.pistol);
  avatar.pose(0, true, 0);
  avatar.pose(0, false, 0);
  const rightArm = avatar.children[4];
  assert.equal(rightArm.children[0].visible, true);
});

test('zombie HP faces the viewer and shared loot is granted only once including request retry', async () => {
  // rollZombieLoot always drops valid items across the full probability range
  for (const variant of ['walker', 'runner', 'brute']) {
    for (const r of [0, 0.25, 0.55, 0.75, 0.88, 0.99]) {
      const items = rollZombieLoot(variant, () => r);
      assert.ok(items.length >= 1);
      for (const item of items) {
        assert.ok(Object.hasOwn(ITEMS, item.id), `invalid loot item ${item.id}`);
        assert.ok(item.count >= 1);
      }
    }
  }

  const svc = new RoomService(2);
  const host = svc.request('create', { name: 'Стрелок' });
  const guest = svc.request('join', { code: host.code, name: 'Напарник' });
  const room = svc.rooms.get(host.code);
  room.spawnAt = Infinity;
  // Activate players before injecting a zombie in front of them
  room.players.get(host.token).alive = true;
  room.players.get(guest.token).alive = true;
  const zState = { id: 77, x: 8.5, y: 7, z: 12.5, yaw: 0, hp: 100, maxHp: 100, variant: 'walker', route: [], planAt: Infinity, nextAttack: Infinity };
  room.zombies.set(zState.id, zState);

  // Hit zombie for 40 damage -> 60/100 HP remaining
  const damaged = svc.request('tick', {
    code: host.code, token: host.token, sequence: 1, revision: host.revision,
    state: { x: 8.5, y: 7, z: 8.5, yaw: 0, alive: true },
    hits: [[77, 40]],
  });
  assert.equal(damaged.zombies.length, 1);
  assert.equal(damaged.zombies[0].hp, 60);

  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, new THREE.Texture());
  world.buildChunkMesh = () => {};
  world.generate(host.seed, null, 8, 8, host.version);
  const drops = new DropManager(scene, world, null, {});
  const dummyMat = new THREE.MeshBasicMaterial();
  drops.getMaterialForItem = () => dummyMat;

  globalThis.document = makeStubCanvasDoc();
  try {
    const zombies = new ZombieManager(scene, world, { burst() {} });
    let lostResponse = false;
    const transport = {
      async request(action, body) {
        const result = svc.request(action, body);
        if (body.claimedDrops?.length && !lostResponse) {
          lostResponse = true;
          throw new Error('dropped response');
        }
        return result;
      },
    };
    const client = new RoomClient(scene, world, zombies, { ...guest, transport }, {
      dropManager: drops,
      particles: { burst() {} },
      status() {},
      update() {},
      disconnect() {},
    });
    const viewer = { x: 8.5, y: 7, z: 8.5, yaw: 0, alive: true };
    client.applyZombies(damaged.zombies, viewer);
    const entry = client.zombies.get(77);
    assert.ok(entry);
    // Zombie faces away (+Z, yaw=0) while viewer is at z=8.5 (-Z from zombie at z=12.5)
    entry.zombie.group.rotation.y = 0;
    client.inFlight = true;
    client.update(0.016, viewer);
    client.inFlight = false;
    assert.equal(entry.zombie.hpBarGroup.visible, true);
    assert.ok(Math.abs(entry.zombie.hpFill.scale.x - 0.6) < 0.001);
    assert.ok(Math.abs(entry.zombie.hpFill.position.x - (-(1 - 0.6) * 0.36)) < 0.001);
    const expectedRotY = Math.atan2(viewer.x - entry.zombie.group.position.x, viewer.z - entry.zombie.group.position.z) - entry.zombie.group.rotation.y;
    assert.ok(Math.abs(entry.zombie.hpBarGroup.rotation.y - expectedRotY) < 0.02);

    // Finish killing the zombie -> server emits death + loot drop visible to both players
    const killed = svc.request('tick', {
      code: host.code, token: host.token, sequence: 2, revision: damaged.revision, deathId: damaged.deathId,
      state: { x: 8.5, y: 7, z: 8.5, yaw: 0, alive: true },
      hits: [[77, 80]],
    });
    assert.equal(killed.kills, 1);
    assert.equal(killed.zombies.length, 0);
    assert.equal(killed.deaths.length, 1);
    assert.ok(killed.drops.length >= 1, 'killed multiplayer zombie must spawn loot drops');

    // Guest client spawns the synced drop into DropManager
    client.applyDrops(killed.drops);
    assert.equal(drops.drops.length, killed.drops.length);
    const syncedDrop = drops.drops[0];
    assert.equal(syncedDrop.roomDropId, killed.drops[0].id);

    const inv = new Inventory();
    syncedDrop.age = 1;
    drops.update(0.02, syncedDrop.pos.clone(), inv, () => {}, true, true);
    const shared = killed.drops[0];
    assert.equal(inv.countItem(shared.itemId), 0);
    assert.equal(client.claimedDrops.size, 1);
    const state = { x: 8.5, y: 7, z: 12.5, yaw: 0, alive: true };
    await client.send(state);
    assert.equal(room.drops.size, 0);
    assert.equal(inv.countItem(shared.itemId), 0);

    const competingClaim = svc.request('tick', {
      code: host.code, token: host.token, sequence: 3, state, claimedDrops: [[shared.id, shared.count]],
    });
    assert.deepEqual(competingClaim.dropGrants, []);
    await client.send(state);
    assert.equal(inv.countItem(shared.itemId), shared.count);
    assert.equal(drops.drops.length, 0);
    await client.send(state);
    assert.equal(inv.countItem(shared.itemId), shared.count);
    client.close(false);
  } finally {
    delete globalThis.document;
  }
});

test('parked cars merge independent actions and remain available beyond the old room limit', () => {
  const service = new RoomService(1);
  const host = service.request('create', { name: 'Driver' });
  const guest = service.request('join', { code: host.code, name: 'Guest' });
  const room = service.rooms.get(host.code);
  room.spawnAt = Infinity;
  const state = { x: 11.5, y: 7, z: 10.5, yaw: 0 };
  const tick = (player, sequence, car, at = state) => service.request('tick', {
    code: host.code, token: player.token, sequence, state: at, vehicles: car ? [car] : [],
  });
  const initial = { id: '11,12', x: 11.5, y: 7, z: 12.5, yaw: 0, fuel: 20, condition: 45, panels: 0 };
  tick(host, 1, initial);
  const guestCar = tick(guest, 1).vehicles[0];
  const refueled = { ...initial, fuel: 55, changes: { fuelDelta: 35, conditionDelta: 25 } };
  tick(host, 2, refueled);
  tick(host, 2, refueled);
  const opened = tick(guest, 2, { ...guestCar, panels: 1, changes: { panelMask: 1 } }).vehicles[0];
  assert.equal(opened.panels, 1);
  assert.equal(opened.fuel, 55);
  assert.equal(opened.condition, 70);
  for (let index = 1; index < 49; index++) {
    const x = 11 + 12 * index;
    const car = { ...initial, id: `${x},12`, x: x + 0.5 };
    tick(host, 2 + index, car, { ...state, x });
  }
  assert.equal(room.vehicles.size, 49);
  assert.ok(tick(guest, 3, null, { ...state, x: 587 }).vehicles.some((car) => car.id === '587,12'));
  assert.equal(tick(guest, 4).vehicles.find((car) => car.id === initial.id).fuel, 55);
});
