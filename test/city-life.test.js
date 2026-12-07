import test from 'node:test';
import { createHash } from 'node:crypto';
import { cityVersionFromSave, CITY_GENERATOR_VERSION, MODERN_REAL_CITY_VERSION, PROCEDURAL_CITY_VERSION, REAL_CITY_VERSION } from '../src/city.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BLOCK, BLOCK_INFO } from '../src/constants.js';
import { VoxelWorld } from '../src/world.js';
import { VehicleFleet } from '../src/vehicles.js';
import { FACE_PRESETS, createAvatar, obstacleTop, walkAxis } from '../src/player-body.js';
import { DropManager } from '../src/drops.js';
import { Inventory } from '../src/inventory.js';
import { WildlifeManager } from '../src/wildlife.js';
import { AtmosphereSystem } from '../src/atmosphere.js';
import { makeFloorPlan } from '../src/city-building-plan.js';

function city(seed = 42019) {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, new THREE.Texture());
  world.seed = seed;
  world.generatorVersion = PROCEDURAL_CITY_VERSION;
  for (let x = -1; x <= 2; x++) for (let z = -1; z <= 2; z++) world.generateChunkData(x, z);
  return { world, scene };
}

test('two-cell bed is atomic across a chunk border and breaks from either end', () => {
  const { world } = city();
  for (const sign of [-1, 1]) {
    const x = sign > 0 ? 15 : 16;
    assert.equal(
      world.placeBed(x, 7, 8, sign, 0, (bx) => bx !== x),
      false
    );
    assert.equal(world.getBlock(x, 7, 8), BLOCK.AIR);
    assert.equal(world.placeBed(x, 7, 8, sign, 0), true);
    assert.equal(world.getBlock(15, 7, 8), BLOCK.BED_HEAD_X);
    assert.equal(world.getBlock(16, 7, 8), BLOCK.BED_FOOT_X);
    world.breakBed(x, 7, 8);
    assert.equal(world.getBlock(15, 7, 8), BLOCK.AIR);
    assert.equal(world.getBlock(16, 7, 8), BLOCK.AIR);
  }
});

test('generated stair flights can be walked from the approach to the landing', () => {
  let checked = new Set();
  for (const seed of [42019, 13699]) {
    const { world } = city(seed);
    for (let x = -14; x < 40; x++)
      for (let z = -14; z < 40; z++)
        for (let y = 7; y < world.sizeY - 4; y += 4) {
          const direction = BLOCK_INFO[world.getBlock(x, y, z)]?.stair;
          if (
            !direction ||
            BLOCK_INFO[world.getBlock(x - direction, y - 1, z)]?.stair ||
            !BLOCK_INFO[world.getBlock(x + direction, y + 1, z)]?.stair
          )
            continue;
          const p = { pos: new THREE.Vector3(x + 0.5 - direction, y + 0.001, z + 0.5), onGround: true };
          assert.equal(obstacleTop(world, p.pos.x, p.pos.y, p.pos.z), -Infinity);
          for (let i = 0; i < 100; i++) walkAxis(world, p, 'x', direction * 0.052, () => false);
          assert.ok(Math.abs(p.pos.y - y - 4) < 0.01, 'ceiling blocks stair flight');
          assert.ok((p.pos.x - x - 0.5) * direction >= 4, 'landing is obstructed');
          checked.add(direction);
        }
  }
  assert.equal(checked.size, 2);
});

test('a sedan drives, reverses, steers and stops at a wall, then survives a round trip through the save', () => {
  const { world, scene } = city();
  const fleet = new VehicleFleet(scene, world);
  const p = new THREE.Vector3(21.5, 7, 8.8);
  fleet.sync(p);
  const car = fleet.nearest(p);
  assert.equal(car.id, '21,10');
  fleet.driver = car;
  const start = car.x;
  for (let i = 0; i < 20; i++) fleet.drive(0.05, 1, 0, false);
  assert.ok(car.x < start - 3);
  for (let i = 0; i < 20; i++) fleet.drive(0.05, 0, 0, true);
  const stopped = car.x;
  for (let i = 0; i < 12; i++) fleet.drive(0.05, -1, 1, false);
  assert.ok(car.x > stopped && car.yaw > Math.PI / 2);
  car.speed = 0;
  car.yaw = Math.PI / 2;
  const wall = Math.floor(car.x) - 5;
  for (let z = 7; z <= 13; z++) world.setBlock(wall, 7, z, BLOCK.BRICK);
  for (let i = 0; i < 90; i++) fleet.drive(0.05, 1, 0, false);
  assert.ok(car.x >= wall + 1 + 1.93);
  assert.equal(car.speed, 0);
  const exit = fleet.exitPoint((x, y, z) => fleet.touches(x, y, z));
  assert.ok(exit);
  const saved = fleet.serialize();
  fleet.clear();
  fleet.restore(saved, exit);
  assert.equal(fleet.driver.x, car.x);
  assert.equal(fleet.live.get(car.id), fleet.driver);
  assert.equal(fleet.serialize().moved.length, 1);
});

test('a thrown item can be picked up in place, while a wall blocks manual collection', () => {
  const { scene, world } = city();
  const manager = new DropManager(scene, world, null, {});
  manager.getMaterialForItem = () => new THREE.MeshBasicMaterial();
  const inventory = new Inventory(),
    pos = new THREE.Vector3(8.5, 7.001, 8.5);
  manager.spawn('pistol', 1, 9.5, 7.8, 8.5, { throwDirection: new THREE.Vector3(1, 0, 0), ammo: 6 });
  for (let i = 0; i < 60; i++) manager.update(0.05, pos, inventory);
  assert.equal(inventory.slots[0].ammo, 6);
  manager.spawn('nails', 2, 10.5, 7.5, 8.5);
  world.setBlock(9, 7, 8, BLOCK.BRICK);
  manager.update(0, pos, inventory, null, true);
  assert.equal(inventory.countItem('nails'), 0);
  world.setBlock(9, 7, 8, BLOCK.AIR);
  manager.update(0, pos, inventory, null, true);
  assert.equal(inventory.countItem('nails'), 2);
});

test('intact parked cars in a saved city become drivable and dismantled cars stay dismantled', () => {
  const { world } = city();
  world.updateAround = () => world.generateChunkData(1, 0);
  world.generate(42019, {}, 21, 10, 2);
  assert.ok(world.chunkData.get('1,0').parking.some(car => car.id === '21,10'));
  assert.equal(world.getBlock(21, 7, 10), BLOCK.AIR);
  world.generate(42019, { '20,7,10': BLOCK.AIR }, 21, 10, 2);
  assert.equal(world.getBlock(21, 7, 10), BLOCK.CAR_CABIN_X);
  assert.ok(!world.chunkData.get('1,0').parking.some(car => car.id === '21,10'));
  world.generate(42019, { '20,7,10': BLOCK.BRICK }, 21, 10, 2, [{ id: '21,10' }]);
  assert.equal(world.getBlock(20, 7, 10), BLOCK.BRICK);
  assert.equal(world.getBlock(21, 7, 10), BLOCK.AIR);
});

test('drops against a wall seam stay clear and pickable, and drops rescue out of placed blocks', () => {
  const { scene, world } = city();
  const manager = new DropManager(scene, world, null, {});
  manager.getMaterialForItem = () => new THREE.MeshBasicMaterial();
  const inventory = new Inventory();
  world.setBlock(10, 7, 8, BLOCK.BRICK);
  // Spawn right on the seam against the wall at x=10.0
  manager.spawn('nails', 3, 9.999, 7.2, 8.5);
  assert.ok(manager.drops[0].pos.x <= 9.85, 'drop should stay clear of wall seam');
  manager.drops[0].age = 1;
  // Place a block directly on top of the drop and ensure update rescues it
  world.setBlock(9, 7, 8, BLOCK.STONE);
  manager.update(0.05, new THREE.Vector3(8.5, 7.001, 8.5), inventory);
  assert.equal(world.isSolid(Math.floor(manager.drops[0].pos.x), Math.floor(manager.drops[0].pos.y), Math.floor(manager.drops[0].pos.z)), false);
  // Clear stone and ensure drop is picked up cleanly
  world.setBlock(9, 7, 8, BLOCK.AIR);
  manager.update(0.05, new THREE.Vector3(8.5, 7.001, 8.5), inventory, null, true);
  assert.equal(inventory.countItem('nails'), 3);
});

test('every generated house door opens into an unobstructed interior entry cell', () => {
  for (const seed of [42019, 13699, 77321]) {
    const { world } = city(seed);
    let doorsChecked = 0;
    for (let x = -12; x < 42; x++) {
      for (let z = -12; z < 42; z++) {
        if (world.getBlock(x, 7, z) !== BLOCK.DOOR_CLOSED) continue;
        doorsChecked++;
        const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const clearSides = neighbors.filter(([dx, dz]) =>
          !world.isSolid(x + dx, 7, z + dz) && !world.isSolid(x + dx, 8, z + dz)
        );
        assert.ok(clearSides.length >= 2, `Door at ${x},${z} blocked inside or outside (seed ${seed})`);
      }
    }
    assert.ok(doorsChecked >= 4);
  }
});

test('Project Zomboid vehicle systems: ignition, headlights, fuel, steering wheel, damage and repair', () => {
  const { world, scene } = city();
  const fleet = new VehicleFleet(scene, world);
  const p = new THREE.Vector3(21.5, 7, 8.8);
  fleet.sync(p);
  const car = fleet.nearest(p);
  fleet.driver = car;

  assert.equal(car.engineOn, false);
  assert.equal(fleet.toggleEngine(car), true);
  assert.equal(fleet.toggleHeadlights(car), true);
  assert.equal(fleet.beamGroup.visible, true);

  const initialFuel = car.fuel;
  for (let i = 0; i < 15; i++) fleet.drive(0.05, 1, 1, false);
  assert.ok(car.fuel < initialFuel, 'driving should consume fuel');
  assert.ok(Math.abs(car.mesh.userData.steeringWheel.rotation.z) > 0.2, 'steering wheel should turn');
  assert.ok(Math.abs(car.mesh.userData.frontPivots[0].rotation.y) > 0.1, 'front wheels should steer');

  fleet.damage(car, 40);
  const damagedCond = car.condition;
  assert.equal(fleet.repair(car, 25), true);
  assert.equal(car.condition, Math.min(100, damagedCond + 25));

  const saved = fleet.serialize();
  fleet.clear();
  fleet.restore(saved, new THREE.Vector3(car.x, car.y, car.z));
  assert.equal(fleet.driver.headlights, true);
  assert.equal(fleet.driver.condition, car.condition);
});

test('all avatar face presets build valid 3D meshes and bed collision height is realistic', () => {
  const avatar = createAvatar();
  assert.ok(FACE_PRESETS.length >= 6);
  for (const preset of FACE_PRESETS) {
    avatar.setFace(preset.id);
    assert.ok(avatar.children[0].geometry.attributes.position.count > 100);
  }
  const { world } = city();
  assert.equal(world.placeBed(8, 7, 8, 1, 0), true);
  assert.ok(Math.abs(obstacleTop(world, 8.5, 7.0, 8.5) - 7.56) < 0.01);
});

test('overgrown jungle city generates varied buildings, vines, stations and rarer cars', () => {
  const { world } = city(42019);
  for (let x = -2; x <= 4; x++) for (let z = -2; z <= 4; z++) world.generateChunkData(x, z);
  const found = new Set();
  let totalCars = 0;
  for (const chunk of world.chunkData.values()) {
    totalCars += (chunk.parking || []).length;
    for (const b of chunk.blocks) found.add(b);
  }
  assert.ok(found.has(BLOCK.VINES), 'city should have hanging jungle vines');
  assert.ok(found.has(BLOCK.JUNGLE_BUSH), 'city should have lush overgrowth bushes');
  assert.ok(found.has(BLOCK.MOSSY_CONCRETE) || found.has(BLOCK.MOSSY_BRICK), 'buildings should have mossy facades');
  assert.ok(found.has(BLOCK.PLASTER) || found.has(BLOCK.ROOF_SHINGLES), 'city should have diverse cottage styles');
  assert.ok(found.has(BLOCK.CHEST) && found.has(BLOCK.WORKBENCH), 'city should generate chests and workbenches');
  // 49 chunks (~12 city blocks): rarer spawn should keep cars well below 1 per chunk
  assert.ok(totalCars >= 1 && totalCars <= 14, `expected rarer cars, got ${totalCars}`);
});

test('backpacks expand slots, increase max weight, reduce carried weight and survive save/load', () => {
  const inv = new Inventory();
  inv.addItem('hiking_bag', 1);
  inv.addItem('stone', 20);
  const baseWeight = inv.getTotalWeight();
  const baseSlots = inv.getSlotCount();
  const res = inv.equipBackpack(0);
  assert.equal(res.equipped, 'hiking_bag');
  assert.equal(inv.getSlotCount(), baseSlots + 12);
  assert.equal(inv.getWeightBonus(), 16);
  // Put stone into backpack slot (index >= 9) to verify weight reduction
  inv.slots[1] = null;
  inv.slots[10] = { id: 'stone', count: 20 };
  assert.ok(inv.getTotalWeight() < baseWeight);

  const restored = new Inventory();
  restored.deserialize(inv.serialize());
  assert.equal(restored.backpack, 'hiking_bag');
  assert.equal(restored.getSlotCount(), baseSlots + 12);

  const shelfLoot = inv.rollShelfLoot();
  assert.ok(shelfLoot.length >= 2);
});

test('furnace and workbench stations unlock smelting and advanced backpack crafting', () => {
  const inv = new Inventory();
  inv.addItem('stone', 6);
  inv.addItem('wood', 2);
  inv.addItem('cloth', 12);
  inv.addItem('metal', 4);
  inv.addItem('nails', 8);

  assert.equal(inv.craft('smelt_metal', { nearFurnace: false }), false);
  assert.equal(inv.craft('smelt_metal', { nearFurnace: true }), true);
  assert.equal(inv.countItem('metal'), 6);

  assert.equal(inv.craft('craft_military_bag', { nearWorkbench: false }), false);
  assert.equal(inv.craft('craft_military_bag', { nearWorkbench: true }), true);
  assert.equal(inv.countItem('military_bag'), 1);
});

test('wild animals spawn, react to hunting, and weather cycles are much slower', () => {
  const { world, scene } = city();
  const wildlife = new WildlifeManager(scene, world, null);
  const deer = wildlife.spawnAnimal(8.5, 11.5, 'deer_stag');
  const boar = wildlife.spawnAnimal(10.5, 11.5, 'boar');
  const rabbit = wildlife.spawnAnimal(12.5, 11.5, 'rabbit');
  assert.ok(deer && boar && rabbit);
  const hit = wildlife.raycastHit(new THREE.Vector3(8.5, 8.0, 9.5), new THREE.Vector3(0, 0, 1), 5);
  assert.equal(hit?.animal, deer);
  let killed = false;
  wildlife.damageAnimal(deer, 100, null, null, () => { killed = true; });
  assert.equal(killed, true);

  const atmo = new AtmosphereSystem(scene);
  assert.ok(atmo.weatherTimer >= 450);
  atmo.advanceWeather(630, () => {});
  assert.ok(atmo.weatherTimer >= 50 && atmo.weatherTimer <= 80);
  atmo.advanceWeather(80, () => {});
  assert.equal(atmo.weatherId, 'clear');
  assert.ok(atmo.weatherTimer >= 450);
});

test('old cities regenerate the exact blocks and parking from each release', () => {
  const variants = [
    [{ generatorVersion: 2 }, 'cabd08896d7db2772a1fd1e470749229996168218cd8c7c0503d02b70e16e4d0'],
    [{ generatorVersion: 3 }, '16b30b29afbef22d2d55b36b1e5bec39eff2671ee64587e82edef2246dca213e'],
    [{ generatorVersion: 3, lootedShelves: [], chests: {} }, 'f7f89f25b7b2dac6bba0dc992766468f9ef6bc3a8632035d7030cd3d6d7a6333'],
  ];
  for (const [save, expected] of variants) {
    const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
    world.updateAround = () => {};
    world.generate(42019, null, 8, 8, cityVersionFromSave(save));
    const hash = createHash('sha256');
    for (let cx = -2; cx <= 2; cx++) {
      for (let cz = -2; cz <= 2; cz++) {
        world.generateChunkData(cx, cz);
        const chunk = world.chunkData.get(`${cx},${cz}`);
        hash.update(chunk.blocks);
        hash.update(JSON.stringify(chunk.parking.map(car => [car.x - 0.5, car.z - 0.5])));
      }
    }
    assert.equal(hash.digest('hex'), expected);
  }
});

test('wildlife can spawn under trees and stays out of covered rooms', () => {
  const { world, scene } = city();
  const wildlife = new WildlifeManager(scene, world, null);
  world.setBlock(8, 11, 12, BLOCK.LEAVES_DEAD);
  assert.ok(wildlife.spawnAnimal(8.5, 12.5, 'deer_doe'));
  world.setBlock(9, 11, 12, BLOCK.CONCRETE);
  assert.equal(wildlife.spawnAnimal(9.5, 12.5, 'deer_doe'), null);
});


test('double chests pair across chunk boundaries and the unbroken half keeps its original position', () => {
  const { world } = city();
  world.setBlock(15, 7, 11, BLOCK.CHEST);
  world.setBlock(16, 7, 11, BLOCK.CHEST);
  world.joinChest(16, 7, 11);
  assert.deepEqual(world.chestParts(16, 7, 11), [[15, 7, 11], [16, 7, 11]]);
  world.setBlock(17, 7, 11, BLOCK.CHEST);
  world.joinChest(17, 7, 11);
  assert.deepEqual(world.chestParts(17, 7, 11), [[17, 7, 11]]);
  world.breakChest(15, 7, 11);
  assert.equal(world.getBlock(15, 7, 11), BLOCK.AIR);
  assert.equal(world.getBlock(16, 7, 11), BLOCK.CHEST);
});

test('street wrecks and trees leave a route north into the village', () => {
  const { world } = city();
  for (let z = -10; z < 0; z++) for (let x = -1; x <= 2; x++) world.generateChunkData(x, z);
  assert.equal(world.getBlock(12, 7, -15), BLOCK.VILLAGE_SIGN);
  assert.equal(world.getBlock(13, 7, -116), BLOCK.WORKBENCH);
  assert.equal(world.getBlock(15, 7, -116), BLOCK.CHEST);
  assert.equal(world.getBlock(8, 6, -116), BLOCK.DIRT);
  assert.ok([...world.chunkData.values()].some(chunk => chunk.blocks.includes(BLOCK.WRECK_CABIN_X)));
  assert.ok([33, 34].some(x => world.getBlock(x, 7, 10) === BLOCK.WOOD_LOG));
  for (let z = -116; z <= 8; z++) {
    assert.ok(world.isSolid(7, 6, z));
    assert.ok(!world.isSolid(7, 7, z) && !world.isSolid(7, 8, z), 'blocked northbound route at ' + z);
  }
});

test('v8 city generates new landmark buildings and full-scale 2-wide realistic wrecks with clean breakWreck', () => {
  const { world } = city(42019);
  for (let cx = -3; cx <= 4; cx++) for (let cz = -3; cz <= 4; cz++) world.generateChunkData(cx, cz);
  const found = new Set();
  for (const chunk of world.chunkData.values()) {
    for (const b of chunk.blocks) found.add(b);
  }
  assert.ok(found.has(BLOCK.POLICE_TILE), 'v8 city should generate Police Station');
  assert.ok(found.has(BLOCK.HOSPITAL_TILE), 'v8 city should generate Hospital / Fire Station trim');
  assert.ok(found.has(BLOCK.STEEL_BEAM), 'v8 city should generate Steel Beams (Gas Station / Glass Tower / Water Tower)');
  assert.ok(found.has(BLOCK.FUEL_PUMP), 'v8 city should generate Gas Station Fuel Pumps');
  assert.ok(found.has(BLOCK.GLASS_DARK), 'v8 city should generate Overgrown Glass Skyscrapers');
  assert.ok(found.has(BLOCK.WRECK_SIDE_LOW) && found.has(BLOCK.WRECK_SIDE_HIGH), 'v8 wrecks should span realistic 2-wide footprint');

  // Verify walkable realistic hood & roof heights on full-scale wreck and atomic paired removal
  world.setBlock(8, 7, 12, BLOCK.WRECK_HOOD_X);
  world.setBlock(8, 7, 13, BLOCK.WRECK_SIDE_LOW);
  world.setBlock(9, 7, 12, BLOCK.WRECK_CABIN_X);
  world.setBlock(9, 7, 13, BLOCK.WRECK_SIDE_HIGH);
  assert.ok(Math.abs(obstacleTop(world, 8.5, 7.0, 13.5) - 7.98) < 0.01);
  assert.ok(Math.abs(obstacleTop(world, 9.5, 7.0, 13.5) - 8.54) < 0.01);
  world.breakWreck(8, 7, 13);
  assert.equal(world.getBlock(8, 7, 12), BLOCK.AIR);
  assert.equal(world.getBlock(8, 7, 13), BLOCK.AIR);
  world.breakWreck(9, 7, 12);
  assert.equal(world.getBlock(9, 7, 12), BLOCK.AIR);
  assert.equal(world.getBlock(9, 7, 13), BLOCK.AIR);
});

test('a car under the crosshair can open separate Blender panels, while a wall blocks interaction', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, new THREE.Texture());
  world.generatorVersion = REAL_CITY_VERSION;
  world.generateChunkData(0, 0);
  const position = new THREE.Vector3(8.5, 7, 8.5);
  const eye = new THREE.Vector3(8.5, 8.5, 8.5);
  const fleet = new VehicleFleet(scene, world);
  fleet.sync(position, true);
  const car = fleet.live.get('11,12');
  const direction = new THREE.Vector3(car.x, 8.1, car.z).sub(eye).normalize();

  assert.equal(fleet.aimAt(eye, direction), car);
  world.setBlock(9, 8, 10, BLOCK.BRICK);
  assert.equal(fleet.aimAt(eye, direction), null);
  world.setBlock(9, 8, 10, BLOCK.AIR);

  for (const [part, axis] of [['hood', 'x'], ['trunk', 'x'], ['left_front', 'y'],
    ['right_front', 'y'], ['left_rear', 'y'], ['right_rear', 'y']]) {
    assert.equal(fleet.setPanel(car, part, true), true);
    fleet.updatePanels(1);
    assert.ok(Math.abs(car.mesh.userData.panels[part].rotation[axis]) > 0.9);
  }
  car.speed = 2;
  assert.equal(fleet.setPanel(car, 'hood', false), false);
  const saved = fleet.serialize();
  fleet.clear();
  fleet.restore(saved, position);
  const restored = fleet.live.get(car.id);
  assert.ok(fleet.panelOpen(restored, 'hood') && fleet.panelOpen(restored, 'trunk'));
});

test('the real city places a continuous Stone Bridge over the Iset with markings and parked vehicles nearby', () => {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.generatorVersion = REAL_CITY_VERSION;
  for (let cx = -7; cx <= 8; cx++) for (let cz = -6; cz <= 6; cz++) world.generateChunkData(cx, cz);
  for (let x = 108; x <= 123; x++) {
    const z = Math.floor(88.9 - (x - 107.7) * 3.2 / 15.8);
    assert.ok([BLOCK.ASPHALT, BLOCK.ASPHALT_LINE].includes(world.getBlock(x, 6, z)), `bridge gap at ${x},${z}`);
    assert.equal(world.getBlock(x, 7, z), BLOCK.AIR);
  }
  assert.equal(world.getBlock(115, 5, 87), BLOCK.WATER);
  assert.equal(world.getBlock(115, 6, 93), BLOCK.AIR);
  const chunks = [...world.chunkData.values()];
  assert.ok(chunks.some(chunk => chunk.blocks.includes(BLOCK.BRIDGE_RAIL_X)));
  assert.ok(chunks.some(chunk => chunk.blocks.includes(BLOCK.PARKING_LINE)));
  assert.ok(chunks.some(chunk => chunk.blocks.includes(BLOCK.WRECK_HOOD_X) || chunk.blocks.includes(BLOCK.WRECK_HOOD_Z)));
  assert.ok(chunks.flatMap(chunk => chunk.parking).filter(car => car.id !== '11,12').length >= 5);
});

test('the mapped Passage shopping center has an entrance, usable stairs, and furnished levels', () => {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.generatorVersion = REAL_CITY_VERSION;
  for (let cx = -6; cx <= -4; cx++) for (let cz = 0; cz <= 2; cz++) world.generateChunkData(cx, cz);
  assert.equal(world.getBlock(-57, 7, 20), BLOCK.DOOR_CLOSED);
  assert.equal(world.getBlock(-57, 8, 20), BLOCK.DOOR_TOP_CLOSED);
  assert.ok([-1, 1].some(sign =>
    !world.isSolid(-57 + sign, 7, 20) && !world.isSolid(-57 - sign, 7, 20) ||
    !world.isSolid(-57, 7, 20 + sign) && !world.isSolid(-57, 7, 20 - sign)));
  assert.ok(world.getSurfaceY(-70, 18) >= 30);

  const walker = { pos: new THREE.Vector3(-68.55, 7.001, 6.5), onGround: true };
  for (let i = 0; i < 80; i++) walkAxis(world, walker, 'x', 0.075, () => false);
  assert.ok(walker.pos.y >= 11 && walker.pos.x > -64);

  const chunks = [...world.chunkData.values()];
  assert.ok(chunks.some(chunk => chunk.blocks.includes(BLOCK.SHOP_COUNTER)));
  assert.ok(chunks.some(chunk => chunk.blocks.includes(BLOCK.SHELF)));
  const other = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  other.generatorVersion = REAL_CITY_VERSION;
  for (const { cx, cz } of [...chunks].reverse()) other.generateChunkData(cx, cz);
  for (const { cx, cz, blocks } of chunks) assert.deepEqual(blocks, other.chunkData.get(`${cx},${cz}`).blocks);
});

test('the improved real city gives facades an unobstructed view along their stored window axis', () => {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.generatorVersion = MODERN_REAL_CITY_VERSION;
  for (let cx = -8; cx <= 8; cx++) for (let cz = -8; cz <= 7; cz++) world.generateChunkData(cx, cz);
  let windows = 0;
  let frontDoors = 0;
  for (const { cx, cz, blocks } of world.chunkData.values()) {
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (block === BLOCK.DOOR_CLOSED) frontDoors++;
      const side = BLOCK_INFO[block]?.windowSide;
      if (side === undefined) continue;
      const x = cx * 16 + (i & 15);
      const z = cz * 16 + ((i >> 4) & 15);
      const y = i >> 8;
      const dx = side === 1 ? 1 : 0;
      const dz = 1 - dx;
      if (!world.hasChunkAt(x + dx, z + dz) || !world.hasChunkAt(x - dx, z - dz)) continue;
      assert.equal(world.propRotation(x, y, z, block), side);
      assert.ok(!world.isSolid(x + dx, y, z + dz), `blocked window at ${x},${y},${z}`);
      assert.ok(!world.isSolid(x - dx, y, z - dz), `blocked window at ${x},${y},${z}`);
      windows++;
    }
  }
  assert.ok(windows > 1500);
  assert.ok(frontDoors > 110);
  assert.equal(world.getBlock(115, 5, 87), BLOCK.WATER);
  assert.ok([BLOCK.ASPHALT, BLOCK.ASPHALT_LINE].includes(world.getBlock(115, 6, 87)));
  const walker = { pos: new THREE.Vector3(-80.55, 7.001, 28.5), onGround: true };
  for (let i = 0; i < 80; i++) walkAxis(world, walker, 'x', 0.075, () => false);
  assert.ok(walker.pos.y >= 11 && walker.pos.x > -75);
});

test('the fictional city has connected river crossings, street models and clear building facades', () => {
  const world = new VoxelWorld(new THREE.Scene(), new THREE.Texture());
  world.generatorVersion = CITY_GENERATOR_VERSION;
  for (let cx = -10; cx < 10; cx++) for (let cz = -7; cz < 9; cz++) world.generateChunkData(cx, cz);
  for (const x of [-82, 8, 86]) {
    assert.equal(world.getBlock(x, 5, 51), BLOCK.WATER);
    for (let z = 29; z <= 73; z++) {
      assert.ok([BLOCK.ASPHALT, BLOCK.ASPHALT_LINE].includes(world.getBlock(x, 6, z)));
    }
  }
  const seen = new Set();
  for (const { cx, cz, blocks } of world.chunkData.values()) {
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      seen.add(block);
      const side = BLOCK_INFO[block]?.windowSide;
      if (side === undefined) continue;
      const x = cx * 16 + (i & 15), z = cz * 16 + ((i >> 4) & 15), y = i >> 8;
      const dx = side === 1 ? 1 : 0, dz = 1 - dx;
      assert.ok(!world.isSolid(x + dx, y, z + dz) && !world.isSolid(x - dx, y, z - dz),
        `blocked fictional city window at ${x},${y},${z}`);
    }
  }
  for (const block of [BLOCK.TRANSIT_STOP, BLOCK.PLANTER, BLOCK.RECYCLING_BIN, BLOCK.STREETLIGHT, BLOCK.SHELF, BLOCK.STAIRS_EAST]) {
    assert.ok(seen.has(block), BLOCK_INFO[block].name);
  }
});

test('studio furniture is present near the door and farther into a narrow building, with a clear passage', () => {
  const building = { type: 'house', x0: 0, z0: 0, x1: 4, z1: 12, entry: { x: 0, z: 9, dx: -1, dz: 0 } };
  const plan = makeFloorPlan(building, 0);
  const props = [];
  for (let x = 1; x < 4; x++) for (let z = 1; z < 12; z++) {
    const id = plan.furniture(x, z);
    if (id) props.push({ x, z, id });
  }
  for (const x of [1, 2]) assert.equal(plan.furniture(x, 9), undefined);
  for (let z = 1; z < 12; z++) assert.equal(plan.furniture(2, z), undefined);
  assert.ok(props.some(({ id, z }) => id === BLOCK.SOFA && z >= 7));
  assert.ok(props.some(({ id, z }) => [BLOCK.BED_HEAD_X, BLOCK.BED_HEAD_Z].includes(id) && z < 6));
  assert.ok(props.some(({ id }) => id === BLOCK.DINING_TABLE));
});
