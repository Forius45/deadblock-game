import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { painted, boxModel } from './model-geometry.js';

const HALF_WIDTH = 0.88;
const HALF_LENGTH = 1.94;
const PAINT_PALETTE = [
  0x5b766c, // weathered sage green
  0x9e4438, // rusty crimson
  0x546d86, // slate blue
  0xc6a15c, // dusty ochre
  0x8b8272, // faded beige
  0x48515a, // charcoal navy
];
const VARIANTS = ['sedan', 'wagon', 'hatch'];
const bodyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
const bodies = new Map();
let wheelGeometry;
let steeringWheelGeometry;

const glassMaterial = new THREE.MeshPhongMaterial({
  color: 0xa6cad0,
  transparent: true,
  opacity: 0.32,
  depthWrite: false,
  side: THREE.DoubleSide,
  shininess: 80,
});

const headlightOffMat = new THREE.MeshLambertMaterial({ color: 0xc9be98 });
const headlightOnMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6 });
const taillightOffMat = new THREE.MeshLambertMaterial({ color: 0x6b1d19 });
const taillightOnMat = new THREE.MeshBasicMaterial({ color: 0xd92b20 });
const taillightBrakeMat = new THREE.MeshBasicMaterial({ color: 0xff3b24 });
const reverseOffMat = new THREE.MeshLambertMaterial({ color: 0x9aa09a });
const reverseOnMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff });

function carHash(id) {
  return Math.abs(String(id).split(',').reduce((n, v) => Math.imul(n, 31) + Number(v || 0), 17));
}

function shadeHex(hex, factor) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return c.getHex();
}

function makeBody(color, variant) {
  const dark = 0x2a2f2e;
  const trim = 0x3b4140;
  const chrome = 0xbec4bc;
  const interior = 0x454b49;
  const seat = 0x565d58;
  const bodyLow = shadeHex(color, 0.86);
  const bodyTop = shadeHex(color, 1.07);

  const isWagon = variant === 'wagon';
  const isHatch = variant === 'hatch';
  const roofZ = isWagon ? 0.48 : isHatch ? 0.36 : 0.22;
  const roofLen = isWagon ? 2.26 : isHatch ? 1.98 : 1.66;
  const rearPillarZ = isWagon ? 1.54 : isHatch ? 1.32 : 1.02;

  const parts = [
    // Narrow central chassis frame (keeps all 4 wheel arches open with zero tire clipping!)
    [0, 0.36, 0, 1.08, 0.22, 3.56, dark],
    // Front lower nose ahead of front wheel well
    [0, 0.56, -1.70, 1.70, 0.36, 0.34, bodyLow],
    // Center lower doors / rocker panel cleanly between front & rear wheel wells
    [0, 0.56, 0.0, 1.72, 0.38, 1.64, bodyLow],
    // Rear lower tail behind rear wheel well
    [0, 0.56, 1.70, 1.70, 0.36, 0.34, bodyLow],
    // Upper continuous beltline above wheel arches
    [0, 0.84, 0.0, 1.72, 0.22, 3.74, color],
    // Hood & subtle power bulge
    [0, 0.96, -1.24, 1.66, 0.14, 1.24, bodyTop],
    [0, 1.04, -1.16, 0.92, 0.06, 0.94, color],
    // Rear deck / trunk (shorter on wagon/hatch)
    ...(isWagon ? [] : [[0, 0.96, isHatch ? 1.58 : 1.48, 1.66, 0.15, isHatch ? 0.54 : 0.76, bodyTop]]),
    // Roof panel
    [0, 1.67, roofZ, 1.48, 0.11, roofLen, bodyTop],
    // Dashboard & illuminated instrument cluster
    [0, 1.02, -0.64, 1.48, 0.22, 0.28, dark],
    [-0.36, 1.08, -0.52, 0.42, 0.12, 0.06, 0x263a2e],
    // Center console & gear stick
    [0, 0.72, -0.15, 0.24, 0.26, 0.92, trim],
    [0, 0.96, -0.30, 0.04, 0.22, 0.04, chrome],
    [0, 1.07, -0.30, 0.07, 0.07, 0.07, dark],
    // Rear interior parcel shelf / back seat
    [0, 0.82, 0.82, 1.44, 0.32, 0.44, seat],
    [0, 1.12, 0.98, 1.42, 0.34, 0.14, seat],
    // Rearview mirror hanging from roof
    [0, 1.54, -0.56, 0.24, 0.065, 0.05, dark],
    // Front & rear bumpers with dark impact strips
    [0, 0.47, -1.89, 1.76, 0.15, 0.13, chrome],
    [0, 0.47, -1.94, 1.64, 0.07, 0.05, dark],
    [0, 0.47, 1.89, 1.76, 0.15, 0.13, chrome],
    [0, 0.47, 1.94, 1.64, 0.07, 0.05, dark],
    // Front radiator grille + horizontal slats
    [0, 0.75, -1.87, 0.84, 0.20, 0.06, dark],
    [0, 0.79, -1.89, 0.78, 0.03, 0.04, chrome],
    [0, 0.71, -1.89, 0.78, 0.03, 0.04, chrome],
    // License plates
    [0, 0.56, -1.91, 0.34, 0.11, 0.03, 0xd8d0b0],
    [0, 0.68, 1.88, 0.36, 0.12, 0.03, 0xd8d0b0],
    // Exhaust pipe
    [0.52, 0.34, 1.90, 0.10, 0.09, 0.18, chrome],
  ];

  // Wagon roof rack rails
  if (isWagon) {
    for (const side of [-1, 1]) {
      parts.push([side * 0.62, 1.76, 0.52, 0.06, 0.06, 1.96, dark]);
    }
    for (const z of [-0.25, 0.55, 1.32]) {
      parts.push([0, 1.76, z, 1.24, 0.04, 0.06, dark]);
    }
  }

  for (const side of [-1, 1]) {
    const x = side * 0.76;
    // Flared dark wheel-arch lips over front & rear wells
    for (const wz of [-1.22, 1.22]) {
      parts.push([side * 0.85, 0.72, wz, 0.08, 0.07, 0.78, trim]);
    }
    // Side body rub strip
    parts.push([side * 0.87, 0.64, 0.0, 0.04, 0.06, 1.60, trim]);
    // Cabin door sills & A/B/C pillars
    parts.push([x, 0.96, roofZ, 0.14, 0.14, roofLen + 0.12, color]);
    for (const pz of [-0.62, 0.24, rearPillarZ]) {
      parts.push([x, 1.32, pz, 0.09, 0.64, 0.10, color]);
    }
    if (isWagon) {
      parts.push([x, 1.32, 0.92, 0.08, 0.64, 0.08, trim]);
    }
    // Side mirrors
    parts.push([side * 0.94, 1.13, -0.52, 0.16, 0.11, 0.13, dark]);
    parts.push([side * 0.84, 1.11, -0.52, 0.10, 0.05, 0.06, trim]);
    // Door handles (front & rear)
    parts.push([side * 0.88, 0.92, 0.06, 0.04, 0.045, 0.14, chrome]);
    parts.push([side * 0.88, 0.92, 0.74, 0.04, 0.045, 0.14, chrome]);
    // Front bucket seats + headrests
    parts.push([side * 0.39, 0.78, 0.04, 0.50, 0.20, 0.48, interior]);
    parts.push([side * 0.39, 1.07, 0.24, 0.48, 0.42, 0.16, seat]);
    parts.push([side * 0.39, 1.34, 0.25, 0.28, 0.18, 0.13, seat]);
  }

  return boxModel(parts);
}

function getWheelGeometry() {
  if (!wheelGeometry) {
    const tire = painted(
      new THREE.CylinderGeometry(0.34, 0.34, 0.23, 14).rotateZ(Math.PI / 2),
      0x1f2220,
      0,
      0,
      0
    );
    const rim = painted(
      new THREE.CylinderGeometry(0.21, 0.21, 0.245, 10).rotateZ(Math.PI / 2),
      0x9aa09a,
      0,
      0,
      0
    );
    const hub = painted(
      new THREE.CylinderGeometry(0.09, 0.09, 0.26, 8).rotateZ(Math.PI / 2),
      0x434846,
      0,
      0,
      0
    );
    wheelGeometry = mergeGeometries([tire, rim, hub]);
    tire.dispose();
    rim.dispose();
    hub.dispose();
  }
  return wheelGeometry;
}

function getSteeringWheelGeometry() {
  if (!steeringWheelGeometry) {
    steeringWheelGeometry = boxModel([
      [0, 0.14, 0, 0.26, 0.04, 0.04, 0x222625],
      [0, -0.14, 0, 0.26, 0.04, 0.04, 0x222625],
      [-0.14, 0, 0, 0.04, 0.26, 0.04, 0x222625],
      [0.14, 0, 0, 0.04, 0.26, 0.04, 0x222625],
      [0, 0, 0, 0.24, 0.04, 0.035, 0x3b403e],
      [0, -0.06, 0, 0.045, 0.14, 0.035, 0x3b403e],
      [0, 0, 0.01, 0.08, 0.08, 0.04, 0x2c302e],
    ]);
  }
  return steeringWheelGeometry;
}

const frontGlassGeo = new THREE.PlaneGeometry(1.42, 0.66);
const rearGlassGeo = new THREE.PlaneGeometry(1.42, 0.62);
const sideGlassGeo = new THREE.PlaneGeometry(0.76, 0.54);
const lampGeo = new THREE.BoxGeometry(0.32, 0.15, 0.05);
const reverseLampGeo = new THREE.BoxGeometry(0.14, 0.10, 0.05);

function makeCarMesh(car) {
  const h = carHash(car.id);
  const color = PAINT_PALETTE[h % PAINT_PALETTE.length];
  const variant = VARIANTS[Math.floor(h / PAINT_PALETTE.length) % VARIANTS.length];
  const bodyKey = `${color}:${variant}`;
  if (!bodies.has(bodyKey)) bodies.set(bodyKey, makeBody(color, variant));

  const group = new THREE.Group();
  const bodyMesh = new THREE.Mesh(bodies.get(bodyKey), bodyMaterial);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Wheels: front wheels sit inside steerable pivot groups; rear wheels spin directly
  const wGeo = getWheelGeometry();
  const wheelMeshes = [];
  const frontPivots = [];
  for (const x of [-0.78, 0.78]) {
    for (const z of [-1.22, 1.22]) {
      const wheel = new THREE.Mesh(wGeo, bodyMaterial);
      wheel.castShadow = true;
      if (z < 0) {
        const pivot = new THREE.Group();
        pivot.position.set(x, 0.34, z);
        pivot.add(wheel);
        group.add(pivot);
        frontPivots.push(pivot);
      } else {
        wheel.position.set(x, 0.34, z);
        group.add(wheel);
      }
      wheelMeshes.push(wheel);
    }
  }

  // Interactive interior steering wheel
  const steeringWheel = new THREE.Mesh(getSteeringWheelGeometry(), bodyMaterial);
  steeringWheel.position.set(-0.37, 1.15, -0.45);
  steeringWheel.rotation.x = 0.36;
  group.add(steeringWheel);

  // Cabin glass: front windshield, rear glass, and left/right side windows
  const frontWin = new THREE.Mesh(frontGlassGeo, glassMaterial);
  frontWin.position.set(0, 1.33, -0.66);
  frontWin.rotation.x = -0.22;
  group.add(frontWin);

  const rearZ = variant === 'wagon' ? 1.56 : variant === 'hatch' ? 1.34 : 1.04;
  const rearTilt = variant === 'wagon' ? 0.08 : variant === 'hatch' ? 0.24 : 0.16;
  const rearWin = new THREE.Mesh(rearGlassGeo, glassMaterial);
  rearWin.position.set(0, 1.33, rearZ);
  rearWin.rotation.x = rearTilt;
  group.add(rearWin);

  for (const side of [-1, 1]) {
    const frontSide = new THREE.Mesh(sideGlassGeo, glassMaterial);
    frontSide.position.set(side * 0.76, 1.32, -0.19);
    frontSide.rotation.y = Math.PI / 2;
    group.add(frontSide);

    const backSide = new THREE.Mesh(sideGlassGeo, glassMaterial);
    backSide.position.set(side * 0.76, 1.32, variant === 'wagon' ? 0.62 : 0.63);
    backSide.rotation.y = Math.PI / 2;
    group.add(backSide);
  }

  // Working headlights, taillights/brake lights, and reverse lights
  const headlights = [];
  const taillights = [];
  const reverseLights = [];
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(lampGeo, headlightOffMat);
    hl.position.set(side * 0.63, 0.77, -1.87);
    group.add(hl);
    headlights.push(hl);

    const tl = new THREE.Mesh(lampGeo, taillightOffMat);
    tl.position.set(side * 0.63, 0.77, 1.87);
    group.add(tl);
    taillights.push(tl);

    const rl = new THREE.Mesh(reverseLampGeo, reverseOffMat);
    rl.position.set(side * 0.36, 0.77, 1.87);
    group.add(rl);
    reverseLights.push(rl);
  }

  group.userData = {
    variant,
    wheelMeshes,
    frontPivots,
    steeringWheel,
    headlights,
    taillights,
    reverseLights,
  };
  return group;
}

function rectangle(x, z, yaw, w, l) {
  return { x, z, c: Math.cos(yaw), s: Math.sin(yaw), w, l };
}

// Separating axes of both rectangles, including rotated bumper corners.
function overlaps(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [u, v] of [
    [a.c, -a.s],
    [a.s, a.c],
    [b.c, -b.s],
    [b.s, b.c],
  ]) {
    const radius = (r) => r.w * Math.abs(r.c * u - r.s * v) + r.l * Math.abs(r.s * u + r.c * v);
    if (Math.abs(dx * u + dz * v) >= radius(a) + radius(b) - 0.00001) return false;
  }
  return true;
}

function defaultCarStats(id) {
  const h = carHash(id);
  return {
    fuel: 48 + (h % 48), // 48..95% fuel
    condition: 74 + ((h >> 3) % 25), // 74..98% body/engine health
    engineOn: false,
    headlights: false,
    steerAngle: 0,
    braking: false,
    reversing: false,
    lastCrashImpact: 0,
  };
}

export class VehicleFleet {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.live = new Map();
    this.moved = new Map();
    this.driver = null;
    this.region = '';

    // Shared real headlight beams attached to the driven car when headlights are ON
    this.beamGroup = new THREE.Group();
    this.beamGroup.visible = false;
    this.beams = [];
    for (const side of [-0.62, 0.62]) {
      const beam = new THREE.SpotLight(0xfff4d2, 4.6, 36, Math.PI / 4.5, 0.45, 1.2);
      beam.position.set(side, 0.85, -1.9);
      const target = new THREE.Object3D();
      target.position.set(side * 1.4, 0.15, -16);
      this.beamGroup.add(beam);
      this.beamGroup.add(target);
      beam.target = target;
      this.beams.push(beam);
    }
    this.scene.add(this.beamGroup);
  }

  clear() {
    for (const car of this.live.values()) this.scene.remove(car.mesh);
    this.live.clear();
    this.moved.clear();
    this.driver = null;
    this.region = '';
    this.beamGroup.visible = false;
  }

  sync(position, force = false) {
    const key = [Math.floor(position.x / 8), Math.floor(position.z / 8), this.world.chunkData.size].join(',');
    if (!force && this.region === key) return;
    this.region = key;
    const near = (car) => Math.hypot(car.x - position.x, car.z - position.z) <= 52;
    const add = (data) => {
      if (this.live.has(data.id) || !near(data)) return;
      const defaults = defaultCarStats(data.id);
      const car = {
        ...defaults,
        ...data,
        speed: 0,
        steerAngle: 0,
        braking: false,
        reversing: false,
        lastCrashImpact: 0,
        mesh: makeCarMesh(data),
      };
      this.live.set(car.id, car);
      this.scene.add(car.mesh);
      this.draw(car);
    };
    for (const car of this.live.values())
      if (car !== this.driver && !near(car)) {
        this.scene.remove(car.mesh);
        this.live.delete(car.id);
      }
    for (const chunk of this.world.chunkData.values())
      for (const car of chunk.parking || []) if (!this.moved.has(car.id)) add(car);
    for (const car of this.moved.values()) add(car);
  }

  updateLights(car) {
    const parts = car.mesh.userData;
    if (!parts) return;
    const hlMat = car.headlights ? headlightOnMat : headlightOffMat;
    const tlMat = car.braking ? taillightBrakeMat : car.headlights ? taillightOnMat : taillightOffMat;
    const rlMat = car.reversing ? reverseOnMat : reverseOffMat;
    for (const m of parts.headlights) m.material = hlMat;
    for (const m of parts.taillights) m.material = tlMat;
    for (const m of parts.reverseLights) m.material = rlMat;

    if (car === this.driver) {
      this.beamGroup.visible = Boolean(car.headlights && car.condition > 0);
      this.beamGroup.position.set(car.x, car.y, car.z);
      this.beamGroup.rotation.y = car.yaw;
    } else if (!this.driver) {
      this.beamGroup.visible = false;
    }
  }

  draw(car) {
    car.mesh.position.set(car.x, car.y, car.z);
    car.mesh.rotation.y = car.yaw;
    const parts = car.mesh.userData;
    if (parts) {
      for (const pivot of parts.frontPivots) {
        pivot.rotation.y = -car.steerAngle * 0.42;
      }
      parts.steeringWheel.rotation.z = -car.steerAngle * 1.45;
    }
    this.updateLights(car);
  }

  remember(car) {
    const { id, x, y, z, yaw, fuel, condition, headlights } = car;
    this.moved.set(id, {
      id,
      x,
      y,
      z,
      yaw,
      fuel: Math.round(fuel * 10) / 10,
      condition: Math.round(condition),
      headlights: Boolean(headlights),
    });
  }

  restore(data, position) {
    for (const car of Array.isArray(data?.moved) ? data.moved : []) {
      if (/^-?\d+,-?\d+$/.test(car?.id) && [car.x, car.y, car.z, car.yaw].every(Number.isFinite)) {
        const clean = { id: car.id, x: car.x, y: car.y, z: car.z, yaw: car.yaw };
        if (Number.isFinite(car.fuel)) clean.fuel = THREE.MathUtils.clamp(car.fuel, 0, 100);
        if (Number.isFinite(car.condition)) clean.condition = THREE.MathUtils.clamp(car.condition, 0, 100);
        if (typeof car.headlights === 'boolean') clean.headlights = car.headlights;
        this.moved.set(car.id, clean);
      }
    }
    this.sync(position, true);
    this.driver = this.live.get(data?.driver) || null;
    if (this.driver) {
      this.driver.engineOn = this.driver.fuel > 0 && this.driver.condition > 0;
      this.draw(this.driver);
    }
  }

  serialize() {
    return { moved: [...this.moved.values()], driver: this.driver?.id || null };
  }

  nearest(position, maxRange = 3.2) {
    let best = null;
    let distance = maxRange;
    for (const car of this.live.values()) {
      const ray = new THREE.Vector3(car.x - position.x, car.y - position.y, car.z - position.z);
      const len = ray.length();
      if (Math.abs(ray.y) > 1.25 || len >= distance) continue;
      const eye = new THREE.Vector3(position.x, position.y + 0.95, position.z);
      if (len > 0.05 && this.world.raycast(eye, ray.clone().normalize(), Math.max(0.01, len - 0.5), true)) continue;
      best = car;
      distance = len;
    }
    return best;
  }

  touches(x, y, z, w = 0.29, h = 1.78, l = w, yaw = 0, ignore = null) {
    const area = rectangle(x, z, yaw, w, l);
    for (const car of this.live.values()) {
      if (
        car === ignore ||
        y >= car.y + 1.74 ||
        y + h <= car.y ||
        Math.abs(x - car.x) > w + l + 3 ||
        Math.abs(z - car.z) > w + l + 3
      )
        continue;
      if (overlaps(area, rectangle(car.x, car.z, car.yaw, HALF_WIDTH, HALF_LENGTH))) return car;
    }
    return false;
  }

  canDrive(car, x, z, yaw) {
    if (this.touches(x, car.y, z, HALF_WIDTH, 1.74, HALF_LENGTH, yaw, car)) return false;
    const area = rectangle(x, z, yaw, HALF_WIDTH, HALF_LENGTH);
    for (let bx = Math.floor(x - 2.2); bx <= Math.floor(x + 2.2); bx++)
      for (let bz = Math.floor(z - 2.2); bz <= Math.floor(z + 2.2); bz++) {
        if (!overlaps(area, rectangle(bx + 0.5, bz + 0.5, 0, 0.5, 0.5))) continue;
        if (
          !this.world.hasChunkAt(bx, bz) ||
          !this.world.isSolid(bx, car.y - 1, bz) ||
          this.world.isSolid(bx, car.y, bz) ||
          this.world.isSolid(bx, car.y + 1, bz)
        )
          return false;
      }
    return true;
  }

  toggleEngine(car = this.driver) {
    if (!car) return false;
    if (car.engineOn) {
      car.engineOn = false;
      return false;
    }
    if (car.fuel <= 0 || car.condition <= 0) {
      car.engineOn = false;
      return false;
    }
    car.engineOn = true;
    return true;
  }

  toggleHeadlights(car = this.driver) {
    if (!car) return false;
    car.headlights = !car.headlights;
    this.updateLights(car);
    this.remember(car);
    return car.headlights;
  }

  repair(car, amount = 25) {
    if (!car || car.condition >= 100) return false;
    car.condition = Math.min(100, car.condition + amount);
    this.remember(car);
    return true;
  }

  damage(car, amount) {
    if (!car || amount <= 0) return;
    car.condition = Math.max(0, car.condition - amount);
    if (car.condition <= 0) car.engineOn = false;
    this.remember(car);
  }

  drive(dt, throttle, steer, brake) {
    const car = this.driver;
    if (!car) return 0;
    const before = car.yaw;
    car.lastCrashImpact = 0;

    // Smooth steering wheel response (Project Zomboid style)
    const steerRate = steer ? 7.5 : 9.0;
    car.steerAngle += (steer - car.steerAngle) * Math.min(1, dt * steerRate);
    if (Math.abs(car.steerAngle) < 0.01 && !steer) car.steerAngle = 0;

    // Auto-start engine when pressing throttle if car has fuel & working engine
    if (throttle !== 0 && !car.engineOn && car.fuel > 0 && car.condition > 0) {
      car.engineOn = true;
    }
    if (car.fuel <= 0 || car.condition <= 0) {
      car.engineOn = false;
    }

    const canPower = car.engineOn && car.fuel > 0 && car.condition > 0;
    const condScale = car.condition < 30 ? 0.55 + (car.condition / 30) * 0.45 : 1.0;
    const maxForward = 15.2 * condScale;
    const maxReverse = -5.4 * condScale;

    // Fuel consumption (idling uses tiny fuel, driving uses gradual fuel)
    if (car.engineOn) {
      const burn = (throttle !== 0 ? 0.16 : 0.025) * dt;
      car.fuel = Math.max(0, car.fuel - burn);
      if (car.fuel <= 0) car.engineOn = false;
    }

    car.braking = Boolean(brake || (throttle !== 0 && throttle * car.speed < -0.5));
    car.reversing = car.speed < -0.25 || (throttle < 0 && canPower && car.speed <= 0.1);

    if (brake || !throttle || !canPower) {
      const decel = brake ? 21 : 3.4;
      car.speed = Math.sign(car.speed) * Math.max(0, Math.abs(car.speed) - decel * dt);
    } else {
      const reversingBrake = throttle * car.speed < 0;
      const power = reversingBrake ? 14.5 : throttle > 0 ? 7.4 * condScale : 4.8 * condScale;
      car.speed = THREE.MathUtils.clamp(car.speed + throttle * power * dt, maxReverse, maxForward);
    }

    const distance = car.speed * dt;
    const steps = Math.max(1, Math.ceil(Math.abs(distance) / 0.18));
    const handbrakeDrift = brake && Math.abs(car.speed) > 4.2 ? 1.38 : 1.0;
    for (let i = 0; i < steps; i++) {
      const turn = (-car.steerAngle * THREE.MathUtils.clamp(car.speed / 2.6, -1, 1) * 1.62 * handbrakeDrift * dt) / steps;
      const yaw = car.yaw + turn;
      const stepDist = distance / steps;
      const x = car.x - Math.sin(yaw) * stepDist;
      const z = car.z - Math.cos(yaw) * stepDist;

      if (this.canDrive(car, x, z, yaw)) {
        car.x = x;
        car.z = z;
        car.yaw = yaw;
      } else if (turn !== 0 && this.canDrive(car, car.x - Math.sin(car.yaw) * stepDist, car.z - Math.cos(car.yaw) * stepDist, car.yaw)) {
        // Allow grazing straight past an obstacle if only the turn corner clipped
        car.x -= Math.sin(car.yaw) * stepDist;
        car.z -= Math.cos(car.yaw) * stepDist;
      } else {
        const impact = Math.abs(car.speed);
        if (impact > 5.0) {
          car.lastCrashImpact = impact;
          this.damage(car, Math.min(18, Math.round((impact - 4.0) * 1.4)));
        }
        car.speed = 0;
        break;
      }

      const wheels = car.mesh.userData?.wheelMeshes || [];
      for (const wheel of wheels) wheel.rotation.x -= stepDist / 0.34;
    }

    this.draw(car);
    if (distance || car.lastCrashImpact) this.remember(car);
    return car.yaw - before;
  }

  exitPoint(blocked) {
    const car = this.driver;
    if (!car || Math.abs(car.speed) > 0.7) return null;
    for (const [side, along] of [
      [-1.42, 0],
      [1.42, 0],
      [-1.42, 0.8],
      [1.42, 0.8],
      [-1.42, -0.8],
      [1.42, -0.8],
      [0, 2.48],
      [0, -2.48],
    ]) {
      const dx = side * Math.cos(car.yaw) + along * Math.sin(car.yaw);
      const dz = -side * Math.sin(car.yaw) + along * Math.cos(car.yaw);
      const p = new THREE.Vector3(car.x + dx, car.y + 0.001, car.z + dz);
      const ray = new THREE.Vector3(dx, 0, dz);
      if (
        this.world.raycast(
          new THREE.Vector3(car.x, car.y + 0.95, car.z),
          ray.clone().normalize(),
          ray.length(),
          true
        )
      )
        continue;
      if (this.world.isSolid(Math.floor(p.x), car.y - 1, Math.floor(p.z)) && !blocked(p.x, p.y, p.z))
        return p;
    }
    return null;
  }
}
