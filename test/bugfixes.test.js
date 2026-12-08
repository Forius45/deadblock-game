import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { AtmosphereSystem, renderMinimap } from '../src/atmosphere.js';
import { BLOCK_MODELS } from '../src/block-models.js';
import { CAMP_VERSION, isCampSafe } from '../src/camp.js';
import { CITY_GENERATOR_VERSION } from '../src/city.js';
import { BLOCK, BLOCK_INFO, ITEMS } from '../src/constants.js';
import { DropManager } from '../src/drops.js';
import { channelFor } from '../src/internet-room.js';
import { Inventory } from '../src/inventory.js';
import { RoomClient } from '../src/multiplayer.js';
import { servePeer } from '../src/peer-room.js';
import { FACE_PRESETS, createAvatar, obstacleTop } from '../src/player-body.js';
import { RoomService } from '../src/room-service.js';
import { VehicleFleet } from '../src/vehicles.js';
import { ViewModel3D } from '../src/viewmodel.js';
import { WildlifeManager } from '../src/wildlife.js';
import { VoxelWorld } from '../src/world.js';
import { ZombieManager } from '../src/zombies.js';
import { ZomboidState } from '../src/zomboid.js';

function makeDrops(scene, world) {
  const vm = { createDropMesh: () => null };
  const drops = new DropManager(scene, world, null, { cloth: {} }, vm);
  const material = new THREE.MeshBasicMaterial();
  drops.getMaterialForItem = () => material;
  return drops;
}

function makeZombies(scene, world, particles = { burst() {} }) {
  const context = {
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    putImageData() {},
    fillRect() {},
  };
  const hadDoc = Object.hasOwn(globalThis, 'document');
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    return new ZombieManager(scene, world, particles);
  } finally {
    if (hadDoc) globalThis.document = prevDoc;
    else delete globalThis.document;
  }
}

function flatWorld(version = CITY_GENERATOR_VERSION) {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.buildChunkMesh = () => {};
  world.generatorVersion = version;
  world.generateChunkData(0, 0);
  world.generateChunkData(-1, 0);
  world.generateChunkData(0, -1);
  world.generateChunkData(1, 0);
  return world;
}

test('ZomboidState enforces wound severity, infected healing invariant, splint cleanup, XP overflow, and clamping', () => {
  const pz = new ZomboidState();
  pz.reset('firefighter', []);

  // Multi-level skill XP rollover + cap at 5
  const ups = [];
  pz.addSkillXp('aiming', 60 + 110 + 10, (_def, lvl) => ups.push(lvl));
  assert.deepEqual(ups, [1, 2]);
  assert.equal(pz.getSkillLevel('aiming'), 2);
  pz.addSkillXp('aiming', 5000);
  assert.equal(pz.getSkillLevel('aiming'), 5);
  assert.equal(pz.skills.aiming.xp, 0);

  // applyBandage prioritizes bleeding over dirty bandaged wounds, and bite > scratch
  pz.body.leftArm.wound = 'scratch';
  pz.body.leftArm.bandaged = true;
  pz.body.leftArm.dirty = true;
  pz.body.rightArm.wound = 'scratch';
  pz.body.rightArm.bandaged = false;
  pz.body.torso.wound = 'bite';
  pz.body.torso.bandaged = false;
  pz.applyBandage(null);
  assert.equal(pz.body.torso.bandaged, true);
  assert.equal(pz.body.rightArm.bandaged, false);

  // Wound severity cannot be downgraded by a weaker zombie wound
  const origRandom = Math.random;
  try {
    pz.body.head.wound = 'bite';
    pz.body.head.healTimer = 140;
    let calls = 0;
    // Choose head (idx 0) and roll 'scratch' (0.5)
    Math.random = () => {
      calls++;
      return calls === 1 ? 0 : 0.5;
    };
    pz.inflictZombieWound();
    assert.equal(pz.body.head.wound, 'bite');

    // Fracture resets dirty flag on inflict and applySplint
    pz.body.leftArm.dirty = false;
    pz.body.leftLeg.dirty = true;
    pz.body.leftLeg.dirtyTimer = 12;
    Math.random = () => 0.1; // leftLeg
    pz.inflictLegFracture();
    assert.equal(pz.body.leftLeg.wound, 'fracture');
    assert.equal(pz.body.leftLeg.dirty, false);
    assert.equal(pz.hasDirtyBandage(), false);
    pz.body.leftLeg.dirty = true;
    pz.applySplint('leftLeg');
    assert.equal(pz.body.leftLeg.dirty, false);
  } finally {
    Math.random = origRandom;
  }

  // Infected bandaged wound cannot vanish cleanly while still infected
  pz.body.torso.wound = 'scratch';
  pz.body.torso.bandaged = true;
  pz.body.torso.infected = true;
  pz.body.torso.healTimer = 0.2;
  pz.update(2, { stamina: 100, wetFromWeather: false, indoors: true, panic: 0, boredomGain: 0, nearZombies: 0 });
  assert.equal(pz.body.torso.wound, 'scratch');
  assert.equal(pz.body.torso.healTimer, 1);

  pz.disinfectAll('torso');
  pz.update(2, { stamina: 100, wetFromWeather: false, indoors: true, panic: 0, boredomGain: 0, nearZombies: 0 });
  assert.equal(pz.body.torso.wound, null);
  assert.equal(pz.body.torso.infected, false);

  // Phantom infected flag without a wound is cleared
  pz.body.rightArm.wound = null;
  pz.body.rightArm.infected = true;
  pz.update(0.1, { stamina: 100, wetFromWeather: false, indoors: true, panic: 0, boredomGain: 0, nearZombies: 0 });
  assert.equal(pz.body.rightArm.infected, false);

  // Deserialize clamps corrupted save values
  pz.deserialize({
    skills: { carpentry: { level: 99, xp: 999 }, aiming: { level: -2, xp: -50 } },
    body: { head: { wound: 'laser', infected: true, bandaged: true, healTimer: -5 } },
    stress: 500,
    wetness: -10,
  });
  assert.equal(pz.skills.carpentry.level, 5);
  assert.equal(pz.skills.carpentry.xp, 0);
  assert.equal(pz.skills.aiming.level, 0);
  assert.equal(pz.skills.aiming.xp, 0);
  assert.equal(pz.body.head.wound, null);
  assert.equal(pz.body.head.infected, false);
  assert.equal(pz.stress, 100);
  assert.equal(pz.wetness, 0);
});

test('player-body handles wreck cabin roofs, revolver/carbine props, and face accent fallback', () => {
  const world = flatWorld();
  for (let x = 2; x <= 6; x++) for (let z = 2; z <= 6; z++) world.setBlock(x, 6, z, BLOCK.STONE);
  world.setBlock(4, 7, 4, BLOCK.WRECK_CABIN_X); // top sits at 7 + 1.54 = 8.54
  assert.ok(Math.abs(obstacleTop(world, 4.5, 8.53, 4.5) - 8.54) < 0.001);

  const avatar = createAvatar();
  assert.ok(FACE_PRESETS.slice(0, 4).every((preset) => preset.accent === undefined));
  assert.doesNotThrow(() => {
    for (let i = 0; i < FACE_PRESETS.length; i++) avatar.setFace(i);
    avatar.setHeldItem(ITEMS.revolver);
    const revGeo = avatar.getObjectByProperty('type', 'Group');
    avatar.setHeldItem(ITEMS.carbine);
    assert.ok(revGeo);
  });
});

test('zombies stay grounded across 60-240Hz, obey knockdown physics, avoid water and camp, and scale with carpentry', () => {
  const scene = new THREE.Scene();
  const world = flatWorld(CAMP_VERSION);
  const particles = { burst: () => {} };
  const zm = makeZombies(scene, world, particles);
  zm.carpentryLevel = 2;

  // Underwater spawn rejected; authoritative y >= 24 allowed
  world.setBlock(4, 6, 4, BLOCK.STONE);
  world.setBlock(4, 7, 4, BLOCK.WATER);
  assert.equal(zm.spawnZombie(4.5, 4.5, 'walker', 7, false), null);
  const highAuth = zm.spawnZombie(4.5, 4.5, 'walker', 28, true);
  assert.ok(highAuth);
  zm.removeZombie(highAuth);

  // High-FPS grounded stability + knockdown gravity
  for (let x = 2; x <= 9; x++) for (let z = 2; z <= 9; z++) {
    world.setBlock(x, 6, z, BLOCK.STONE);
    world.setBlock(x, 7, z, BLOCK.AIR);
    world.setBlock(x, 8, z, BLOCK.AIR);
  }
  const z = zm.spawnZombie(5.5, 5.5, 'walker', 7);
  assert.ok(z);
  for (const dt of [1 / 60, 1 / 120, 1 / 240]) {
    for (let i = 0; i < 30; i++) zm.update(dt, new THREE.Vector3(2, 7, 2), false, 1);
    assert.equal(z.onGround, true);
    assert.ok(Math.abs(z.group.position.y - 7.001) < 0.01);
  }

  // dt = 0 never produces NaN
  zm.update(0, new THREE.Vector3(2, 7, 2), false, 1);
  assert.ok(Number.isFinite(z.walkWeight) && Number.isFinite(z.group.position.x));

  // Knockdown moves under velocity/gravity rather than hovering
  z.group.position.y = 8.5;
  const beforeX = z.group.position.x;
  z.vel.set(4, 1, 0);
  z.knockdownTimer = 1.5;
  zm.update(0.1, new THREE.Vector3(2, 7, 2), false, 1);
  assert.ok(z.group.position.x > beforeX);
  assert.ok(z.group.position.y < 8.6);

  // Camp bash immunity and carpentryLevel hit scaling
  world.setBlock(14, 7, 6, BLOCK.BARRICADE);
  assert.ok(isCampSafe({ x: 14, y: 7, z: 6 }, CAMP_VERSION));
  zm.tryBashBlock(14, 7, 6, z);
  assert.equal(world.getBlock(14, 7, 6), BLOCK.BARRICADE);

  world.setBlock(6, 7, 6, BLOCK.BARRICADE);
  const expectedHits = BLOCK_INFO[BLOCK.BARRICADE].zombieHits + zm.carpentryLevel * 2;
  for (let i = 0; i < expectedHits - 1; i++) {
    z.bashCooldown = 0;
    zm.tryBashBlock(6, 7, 6, z);
  }
  // Carpentry boosts barricade durability, so it survives expectedHits - 1 hits and breaks on the last
  assert.equal(world.getBlock(6, 7, 6), BLOCK.BARRICADE);
  z.bashCooldown = 0;
  zm.tryBashBlock(6, 7, 6, z);
  assert.equal(world.getBlock(6, 7, 6), BLOCK.AIR);
});

test('drops rest cleanly on beds and report claimed/pickedUp flags', () => {
  const world = flatWorld();
  for (let x = 2; x <= 6; x++) for (let z = 2; z <= 6; z++) world.setBlock(x, 6, z, BLOCK.STONE);
  world.placeBed(4, 7, 4, 1, 0);
  const drops = makeDrops(new THREE.Scene(), world);
  const pos = new THREE.Vector3(4.5, 7.70, 4.5);
  drops.keepClearOfWalls(pos);
  assert.ok(Math.abs(pos.x - 4.5) < 0.01 && Math.abs(pos.z - 4.5) < 0.01);

  const bag = new Inventory();
  let claimCalls = 0;
  drops.onRoomDropPickup = () => { claimCalls++; };
  drops.spawn('cloth', 1, 3.5, 7.2, 4.5, { roomDropId: 99 });
  const res = drops.update(0.05, new THREE.Vector3(3.5, 7, 4.5), bag, () => {}, true, true);
  assert.equal(claimCalls, 1);
  assert.deepEqual(res, { pickedUp: false, claimed: true });
});

test('atmosphere keeps stars & storms visible at night, keenHearing widens minimap radar, and bottle_cap viewmodel renders cleanly', () => {
  const atm = new AtmosphereSystem(new THREE.Scene());
  atm.setWeather('clear');
  atm.update(0.016, new THREE.Vector3(0, 7, 0), 0, 0, 0);
  assert.ok(atm.starMat.opacity > 0.5);
  atm.setWeather('rad_storm');
  atm.update(0.016, new THREE.Vector3(0, 7, 0), 0, 0, 0);
  assert.ok(atm.pMat.opacity > 0.1);

  const rects = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    fillRect: (x, y, w, h) => rects.push({ x, y, w, h, color: ctx.fillStyle }),
    strokeRect() {},
    fillText() {},
    save() {}, translate() {}, rotate() {}, restore() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {}, fill() {}, stroke() {},
  };
  const farZombie = { group: { position: new THREE.Vector3(40, 7, 0) }, isBrute: false };
  renderMinimap(ctx, 112, { getTopBlockForMap: () => BLOCK.STONE, lightBlocks: new Map() },
    new THREE.Vector3(0, 7, 0), 0, [farZombie], null, null, null, false);
  const blipsNormal = rects.filter((r) => r.color === '#ff2e2e' || r.color === '#ff7a7a').length;
  rects.length = 0;
  renderMinimap(ctx, 112, { getTopBlockForMap: () => BLOCK.STONE, lightBlocks: new Map() },
    new THREE.Vector3(0, 7, 0), 0, [farZombie], null, null, null, true);
  const blipsKeen = rects.filter((r) => r.color === '#ff2e2e' || r.color === '#ff7a7a').length;
  assert.equal(blipsNormal, 0);
  assert.equal(blipsKeen, 1);

  const hadWin = Object.hasOwn(globalThis, 'window');
  const prevWin = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const vm = new ViewModel3D(null);
    assert.doesNotThrow(() => {
      const cap = vm.buildModel(ITEMS.bottle_cap);
      const cloth = vm.buildModel(ITEMS.cloth);
      const machete = vm.buildModel(ITEMS.machete);
      assert.ok(cap.group && cloth.group && machete.group);
    });
  } finally {
    if (hadWin) globalThis.window = prevWin;
    else delete globalThis.window;
  }
});

test('double chests keep outer bands and centered latch, world prevents unloaded door/evicted data, camp & textures are fixed', () => {
  const chestBands = BLOCK_MODELS.chest_start_x.filter(([, , , , , , tile]) => tile === 27);
  const chestLatch = BLOCK_MODELS.chest_start_x.filter(([, , , , , , tile]) => tile === 15);
  assert.equal(chestBands.length, 1);
  assert.ok(chestBands[0][3] <= 0.2);
  assert.equal(chestLatch.length, 1);
  assert.ok(chestLatch[0][0] >= 0.9);

  const world = flatWorld(CAMP_VERSION);
  world.generateChunkData(1, 1);
  assert.equal(world.placeDoor(200, 7, 200), false);
  const farKey = '0,0';
  // Have >2 far meshes so staggered mesh unloader leaves at least farKey in chunkMeshes during step 4
  world.chunkMeshes.set('12,0', {});
  world.chunkMeshes.set('13,0', {});
  world.chunkMeshes.set(farKey, {});
  world.updateAround(1200, 1200, false);
  assert.equal(world.chunkData.has(farKey), true);

  // Camp workbench no longer destroys eastern wall (25, 7, 17)
  assert.equal(world.getBlock(25, 7, 17), BLOCK.BRICK);
  assert.equal(world.getBlock(26, 7, 18), BLOCK.WORKBENCH);

  // Plank tints in textures.js use valid CSS strings instead of numeric hex
  const texSrc = readFileSync(new URL('../src/textures.js', import.meta.url), 'utf8');
  assert.ok(texSrc.includes("plankTints = ['#c49a5e'"));
});

test('vehicles persist idle fuel burn and evict remote cars beyond range', () => {
  const world = flatWorld(CITY_GENERATOR_VERSION);
  for (let x = 2; x <= 14; x++) for (let z = 2; z <= 14; z++) world.setBlock(x, 6, z, BLOCK.ASPHALT);
  const fleet = new VehicleFleet(new THREE.Scene(), world);
  const car = fleet.spawnLive({ id: '8,8', x: 8, y: 7, z: 8, yaw: 0, fuel: 50, condition: 100 });
  car.engineOn = true;
  fleet.driver = car;
  fleet.drive(4, 0, 0, true);
  assert.ok(car.fuel < 50);
  const saved = fleet.serialize().moved.find((v) => v.id === '8,8');
  assert.ok(saved && saved.fuel < 50);

  fleet.driver = null;
  const remote = fleet.spawnLive({ id: '70,8', x: 70, y: 7, z: 8, yaw: 0, fuel: 80, condition: 100 });
  assert.ok(fleet.live.has(remote.id));
  fleet.applyNetworkVehicles(
    [{ id: '70,8', x: 70, y: 7, z: 8, yaw: 0, fuel: 80, condition: 100 }],
    'local',
    { x: 0, y: 7, z: 0 }
  );
  assert.equal(fleet.live.has('70,8'), false);
});

test('multiplayer close(true) leaves after close(false), channelFor handles open dataChannel, servePeer notifies only join/leave, RoomService replays outcomes & snaps drops', async () => {
  const service = new RoomService(1);
  const host = service.request('create', { name: 'Хост' });
  const requests = [];
  let closed = false;
  const client = new RoomClient(new THREE.Scene(), flatWorld(), makeZombies(new THREE.Scene(), flatWorld(), { burst() {} }), {
    ...host,
    revision: 0,
    transport: {
      request: async (action, data) => { requests.push(action); return service.request(action, { ...data, code: host.code }); },
      close: () => { closed = true; },
    },
  }, { status() {}, update() {}, disconnect() {} });
  client.close(false);
  assert.deepEqual(requests, []);
  client.close(true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(requests, ['leave']);
  assert.equal(closed, true);

  // channelFor flushes over dataChannel even when connection.open is false, and relays dataChannel close
  const listeners = new Map();
  const sent = [];
  const fakeConn = {
    open: false,
    dataChannel: {
      readyState: 'open',
      send: (v) => sent.push(v),
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
    },
    on() {},
    close() {},
  };
  const ch = channelFor(fakeConn);
  ch.send('hello');
  assert.deepEqual(sent, ['hello']);
  let closedEvt = false;
  ch.addEventListener('close', () => { closedEvt = true; });
  for (const fn of listeners.get('close') || []) fn();
  assert.equal(closedEvt, true);

  // servePeer triggers onMemberChange only on join/leave, not tick
  const s2 = new RoomService(1);
  const h2 = s2.request('create', { name: 'Ведущий' });
  const peerCh = new EventTarget();
  peerCh.readyState = 'open';
  peerCh.send = () => {};
  let changes = 0;
  servePeer(peerCh, s2, h2.code, () => changes++);
  peerCh.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id: 1, action: 'join', data: { name: 'Гость' } }) }));
  assert.equal(changes, 1);
  const guest = [...s2.rooms.get(h2.code).players.values()].find((p) => p.name === 'Гость');
  peerCh.dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({ id: 2, action: 'tick', data: { token: guest.token, sequence: 1, state: { x: 8.5, y: 7, z: 8.5, yaw: 0 } } }),
  }));
  assert.equal(changes, 1);

  // RoomService replays kills on retried tick with same sequence and snaps drops onto solid floor
  const room = s2.rooms.get(h2.code);
  const [pToken, p] = [...room.players.entries()][0];
  p.kills = 2;
  const t1 = s2.request('tick', { code: h2.code, token: pToken, sequence: 5, state: { x: 8.5, y: 7, z: 8.5, yaw: 0 } });
  const t2 = s2.request('tick', { code: h2.code, token: pToken, sequence: 5, state: { x: 8.5, y: 7, z: 8.5, yaw: 0 } });
  const t3 = s2.request('tick', { code: h2.code, token: pToken, state: { x: 8.5, y: 7, z: 8.5, yaw: 0 } });
  assert.equal(t1.kills, 2);
  assert.equal(t2.kills, 2);
  assert.equal(t3.kills, 0);

  room.city.actors.get('bandit-0-0').x = 8.5;
  room.city.actors.get('bandit-0-0').y = 12;
  room.city.actors.get('bandit-0-0').z = 8.5;
  room.world.setBlock(8, 6, 8, BLOCK.STONE);
  const dropTick = s2.request('tick', {
    code: h2.code, token: pToken, sequence: 6,
    state: { x: 8.5, y: 7, z: 8.5, yaw: 0 },
    npcHits: [['bandit-0-0', 100]],
  });
  assert.ok(dropTick.drops[0].y <= 7.2);
});

test('wildlife refuses to spawn or walk into Camp Mayak', () => {
  const world = flatWorld(CAMP_VERSION);
  const wl = new WildlifeManager(new THREE.Scene(), world, { burst() {} });
  assert.equal(wl.spawnAnimal(20.5, 10.5, 'deer_stag'), null);
  assert.equal(wl.canStandAt({ groundY: 7, radius: 0.35, height: 1.4 }, 20.5, 10.5), false);
});
