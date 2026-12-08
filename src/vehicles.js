import * as THREE from 'three';
import { geometryFromModel, mergeModelGeometries, urbanModels } from './model-geometry.js';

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
const panelMeshes = new Map();
const aimBounds = new THREE.Box3(new THREE.Vector3(-0.94, 0.30, -1.97), new THREE.Vector3(0.94, 1.77, 1.97));
const carAimRay = new THREE.Ray();
const carAimHit = new THREE.Vector3();

const PANEL_SPECS = {
  hood: { bit: 1, axis: 'x', open: 1.03 },
  trunk: { bit: 2, axis: 'x', open: -1.03 },
  left_front: { bit: 4, axis: 'y', open: -1.07 },
  right_front: { bit: 8, axis: 'y', open: 1.07 },
  left_rear: { bit: 16, axis: 'y', open: -1.07 },
  right_rear: { bit: 32, axis: 'y', open: 1.07 },
};
const ALL_PANELS = 63;
const PANEL_ENTRIES = Object.entries(PANEL_SPECS);
const LIVE_RANGE = 56;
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

function makeBody(color, variant) {
  const paintModel = urbanModels[`car_${variant}_paint`] || urbanModels.car_sedan_paint;
  const parts = [
    geometryFromModel(paintModel, color),
    geometryFromModel(urbanModels.car_base_trim),
  ];
  if (variant === 'wagon' && urbanModels.car_wagon_rack) {
    parts.push(geometryFromModel(urbanModels.car_wagon_rack));
  }
  return mergeModelGeometries(parts);
}

function getWheelGeometry() {
  if (!wheelGeometry) wheelGeometry = geometryFromModel(urbanModels.road_wheel);
  return wheelGeometry;
}

function getSteeringWheelGeometry() {
  if (!steeringWheelGeometry) steeringWheelGeometry = geometryFromModel(urbanModels.steering_wheel);
  return steeringWheelGeometry;
}

const frontGlassGeo = new THREE.PlaneGeometry(1.42, 0.66);
const rearGlassGeo = new THREE.PlaneGeometry(1.42, 0.62);
const sideGlassGeo = new THREE.PlaneGeometry(0.76, 0.54);
const lampGeo = new THREE.BoxGeometry(0.32, 0.15, 0.05);
const reverseLampGeo = new THREE.BoxGeometry(0.14, 0.10, 0.05);

function makePanel(parent, modelName, color, x, y, z) {
  const key = `${modelName}:${color}`;
  if (!panelMeshes.has(key)) panelMeshes.set(key, geometryFromModel(urbanModels[modelName], color));
  const hinge = new THREE.Group();
  hinge.position.set(x, y, z);
  const surface = new THREE.Mesh(panelMeshes.get(key), bodyMaterial);
  surface.position.set(-x, -y, -z);
  surface.castShadow = true;
  surface.receiveShadow = true;
  hinge.add(surface);
  parent.add(hinge);
  return hinge;
}

function attachGlass(parent, geometry, x, y, z, pitch, yaw = 0) {
  const pane = new THREE.Mesh(geometry, glassMaterial);
  pane.position.set(x, y, z);
  pane.rotation.set(pitch, yaw, 0);
  parent.add(pane);
}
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

  const rearZ = variant === 'wagon' ? 1.56 : variant === 'hatch' ? 1.42 : 1.04;
  const rearTilt = variant === 'wagon' ? 0.18 : variant === 'hatch' ? 0.24 : 0.16;
  const trunkY = variant === 'sedan' ? 1.03 : 1.62;
  const trunkZ = variant === 'sedan' ? 1.04 : rearZ - 0.19;
  const panels = {
    hood: makePanel(group, 'car_hood', color, 0, 1.02, -0.60),
    trunk: makePanel(group, `car_trunk_${variant}`, color, 0, trunkY, trunkZ),
  };
  attachGlass(group, frontGlassGeo, 0, 1.33, -0.66, -0.22);
  if (variant === 'sedan') attachGlass(group, rearGlassGeo, 0, 1.33, rearZ, rearTilt);
  else attachGlass(panels.trunk, rearGlassGeo, 0, 1.33 - trunkY, rearZ - trunkZ, rearTilt);

  for (const side of [-1, 1]) {
    const name = side < 0 ? 'left' : 'right';
    for (const [part, hingeZ, windowZ] of [['front', -0.64, -0.2], ['rear', 0.27, 0.675]]) {
      const key = `${name}_${part}`;
      const hinge = makePanel(group, `car_door_${key}`, color, side * 0.805, 0.95, hingeZ);
      panels[key] = hinge;
      attachGlass(hinge, sideGlassGeo, side * -0.041, 0.37, windowZ - hingeZ, 0, Math.PI / 2);
    }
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
    panels,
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
    panels: 0,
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
    this.onVehicleChange = null;

    // Reuse a single pair of beams for the nearest illuminated car.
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
    this.onVehicleChange = null;
    this.beamGroup.visible = false;
  }

  spawnLive(data) {
    const defaults = defaultCarStats(data.id);
    const car = {
      ...defaults,
      ...data,
      speed: data.speed || 0,
      steerAngle: data.steerAngle || 0,
      braking: Boolean(data.braking),
      reversing: Boolean(data.reversing),
      engineOn: Boolean(data.engineOn),
      remoteDriverId: data.remoteDriverId || null,
      netTarget: null,
      lastCrashImpact: 0,
      mesh: makeCarMesh(data),
    };
    this.live.set(car.id, car);
    this.scene.add(car.mesh);
    this.draw(car);
    this.drawPanels(car, 1);
    return car;
  }

  sync(position, force = false) {
    const key = [Math.floor(position.x / 8), Math.floor(position.z / 8), this.world.chunkData.size].join(',');
    if (!force && this.region === key) return;
    this.region = key;
    const near = (car, range = LIVE_RANGE) => Math.hypot(car.x - position.x, car.z - position.z) <= range;
    const add = (data) => {
      if (this.live.has(data.id) || !near(data)) return;
      this.spawnLive(data);
    };
    for (const car of this.live.values())
      if (car !== this.driver && !near(car, car.remoteDriverId ? LIVE_RANGE + 8 : LIVE_RANGE)) {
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
  }

  updateHeadlightBeams(position, intensity = this.beams[0].intensity) {
    let source = null;
    let closest = 45;
    for (const car of this.live.values()) {
      if (!car.headlights || car.condition <= 0) continue;
      const distance = Math.hypot(car.x - position.x, car.z - position.z);
      if (distance < closest) {
        source = car;
        closest = distance;
      }
    }
    this.beamGroup.visible = Boolean(source);
    if (!source) return;
    this.beamGroup.position.set(source.x, source.y, source.z);
    this.beamGroup.rotation.y = source.yaw;
    for (const beam of this.beams) beam.intensity = intensity;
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

  remember(car, changes = null) {
    const { id, x, y, z, yaw, fuel, condition, headlights, panels } = car;
    this.moved.set(id, {
      id,
      x,
      y,
      z,
      yaw,
      fuel: Math.round(fuel * 10) / 10,
      condition: Math.round(condition),
      headlights: Boolean(headlights),
      panels: (panels || 0) & ALL_PANELS,
    });
    this.onVehicleChange?.(car, changes);
  }

  snapshot(car, driving = car === this.driver) {
    return {
      id: car.id,
      x: Math.round(car.x * 1000) / 1000,
      y: Math.round(car.y * 1000) / 1000,
      z: Math.round(car.z * 1000) / 1000,
      yaw: Math.round(car.yaw * 1000) / 1000,
      speed: Math.round((car.speed || 0) * 100) / 100,
      steerAngle: Math.round((car.steerAngle || 0) * 100) / 100,
      headlights: Boolean(car.headlights),
      braking: Boolean(car.braking),
      reversing: Boolean(car.reversing),
      engineOn: Boolean(car.engineOn),
      panels: (car.panels || 0) & ALL_PANELS,
      fuel: Math.round(car.fuel * 10) / 10,
      condition: Math.round(car.condition),
      driving: Boolean(driving),
    };
  }

  applyNetworkVehicles(states, localPlayerId, playerPos, skipIds = null) {
    if (!Array.isArray(states)) return null;
    let revoked = null;
    const seen = new Set();
    for (const v of states) {
      if (!v || typeof v.id !== 'string' || ![v.x, v.y, v.z, v.yaw].every(Number.isFinite)) continue;
      seen.add(v.id);
      const remoteDriverId = v.driverId && v.driverId !== localPlayerId ? v.driverId : null;
      if (this.driver && this.driver.id === v.id) {
        if (remoteDriverId) {
          revoked = this.driver;
          this.driver = null;
          this.beamGroup.visible = false;
        } else {
          if (v.driverId === localPlayerId && !this.driver.networkConfirmed) {
            this.driver.networkConfirmed = true;
            Object.assign(this.driver, { x: v.x, y: v.y, z: v.z, yaw: v.yaw,
              fuel: v.fuel, condition: v.condition, panels: v.panels });
          }
          continue;
        }
      } else if (skipIds?.has(v.id) && !remoteDriverId) {
        continue;
      }

      const clean = {
        id: v.id,
        x: v.x,
        y: v.y,
        z: v.z,
        yaw: v.yaw,
        fuel: Number.isFinite(v.fuel) ? THREE.MathUtils.clamp(v.fuel, 0, 100) : defaultCarStats(v.id).fuel,
        condition: Number.isFinite(v.condition) ? THREE.MathUtils.clamp(v.condition, 0, 100) : defaultCarStats(v.id).condition,
        headlights: Boolean(v.headlights),
        panels: Number.isInteger(v.panels) ? v.panels & ALL_PANELS : 0,
      };
      this.moved.set(v.id, clean);
      this.world.claimedParking?.add(v.id);

      const dist = playerPos ? Math.hypot(v.x - playerPos.x, v.z - playerPos.z) : 0;
      const range = remoteDriverId ? LIVE_RANGE + 8 : LIVE_RANGE;
      if (dist <= range) {
        let car = this.live.get(v.id);
        const created = !car;
        if (created) {
          car = this.spawnLive({
            ...clean,
            speed: v.speed || 0,
            steerAngle: v.steerAngle || 0,
            braking: Boolean(v.braking),
            reversing: Boolean(v.reversing),
            engineOn: Boolean(v.engineOn),
            remoteDriverId,
          });
        }
        car.fuel = clean.fuel;
        car.condition = clean.condition;
        car.headlights = clean.headlights;
        car.panels = clean.panels;
        car.braking = Boolean(v.braking);
        car.reversing = Boolean(v.reversing);
        car.engineOn = Boolean(v.engineOn);
        car.speed = Number.isFinite(v.speed) ? v.speed : 0;
        car.remoteDriverId = remoteDriverId;
        car.netTarget = {
          x: v.x,
          y: v.y,
          z: v.z,
          yaw: v.yaw,
          speed: car.speed,
          steerAngle: Number.isFinite(v.steerAngle) ? v.steerAngle : 0,
        };
        if (created || Math.hypot(car.x - v.x, car.z - v.z) > 12) {
          car.x = v.x;
          car.y = v.y;
          car.z = v.z;
          car.yaw = v.yaw;
          car.steerAngle = car.netTarget.steerAngle;
          this.draw(car);
          this.drawPanels(car, 1);
        } else {
          this.updateLights(car);
        }
      } else {
        const car = this.live.get(v.id);
        if (car && car !== this.driver) {
          this.scene.remove(car.mesh);
          this.live.delete(v.id);
        }
      }
    }
    for (const [id, car] of this.live) {
      if (car !== this.driver && !seen.has(id)) {
        if (car.remoteDriverId) {
          car.remoteDriverId = null;
          car.netTarget = null;
        }
        if (playerPos && Math.hypot(car.x - playerPos.x, car.z - playerPos.z) > LIVE_RANGE) {
          this.scene.remove(car.mesh);
          this.live.delete(id);
        }
      }
    }
    return revoked;
  }

  updateRemote(dt) {
    const alpha = 1 - Math.exp(-dt * 14);
    for (const car of this.live.values()) {
      if (car === this.driver || !car.netTarget) continue;
      const t = car.netTarget;
      const oldX = car.x;
      const oldZ = car.z;
      car.x += (t.x - car.x) * alpha;
      car.y += (t.y - car.y) * alpha;
      car.z += (t.z - car.z) * alpha;
      car.yaw += Math.atan2(Math.sin(t.yaw - car.yaw), Math.cos(t.yaw - car.yaw)) * alpha;
      car.steerAngle += (t.steerAngle - car.steerAngle) * alpha;
      const moved = Math.hypot(car.x - oldX, car.z - oldZ);
      const forwardSign = Math.sign((-Math.sin(car.yaw)) * (car.x - oldX) + (-Math.cos(car.yaw)) * (car.z - oldZ)) || Math.sign(t.speed || 0);
      if (moved > 0.0005) {
        const wheels = car.mesh.userData?.wheelMeshes || [];
        for (const wheel of wheels) wheel.rotation.x -= (moved * forwardSign) / 0.34;
      }
      this.draw(car);
      if (!car.remoteDriverId && Math.hypot(t.x - car.x, t.z - car.z) < 0.005 && Math.abs(Math.sin(t.yaw - car.yaw)) < 0.005) {
        car.x = t.x;
        car.y = t.y;
        car.z = t.z;
        car.yaw = t.yaw;
        car.steerAngle = t.steerAngle;
        car.netTarget = null;
        this.draw(car);
      }
    }
  }

  restore(data, position) {
    for (const car of Array.isArray(data?.moved) ? data.moved : []) {
      if (/^-?\d+,-?\d+$/.test(car?.id) && [car.x, car.y, car.z, car.yaw].every(Number.isFinite)) {
        const clean = { id: car.id, x: car.x, y: car.y, z: car.z, yaw: car.yaw };
        if (Number.isFinite(car.fuel)) clean.fuel = THREE.MathUtils.clamp(car.fuel, 0, 100);
        if (Number.isFinite(car.condition)) clean.condition = THREE.MathUtils.clamp(car.condition, 0, 100);
        if (typeof car.headlights === 'boolean') clean.headlights = car.headlights;
        if (Number.isInteger(car.panels)) clean.panels = car.panels & ALL_PANELS;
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
    if (this.driver) {
      const { id, x, y, z, yaw, fuel, condition, headlights, panels } = this.driver;
      this.moved.set(id, {
        id,
        x,
        y,
        z,
        yaw,
        fuel: Math.round(fuel * 10) / 10,
        condition: Math.round(condition),
        headlights: Boolean(headlights),
        panels: (panels || 0) & ALL_PANELS,
      });
    }
    return { moved: [...this.moved.values()], driver: this.driver?.id || null };
  }

  aimAt(origin, direction, maxRange = 4.5) {
    let candidate = null;
    let closest = maxRange;
    for (const car of this.live.values()) {
      if (car === this.driver || Math.abs(car.x - origin.x) > maxRange + 2.2 ||
          Math.abs(car.z - origin.z) > maxRange + 2.2) continue;
      const cos = Math.cos(car.yaw);
      const sin = Math.sin(car.yaw);
      const dx = origin.x - car.x;
      const dz = origin.z - car.z;
      carAimRay.origin.set(dx * cos - dz * sin, origin.y - car.y, dx * sin + dz * cos);
      carAimRay.direction.set(direction.x * cos - direction.z * sin, direction.y, direction.x * sin + direction.z * cos);
      if (!carAimRay.intersectBox(aimBounds, carAimHit)) continue;
      const distance = carAimRay.origin.distanceTo(carAimHit);
      if (distance >= closest) continue;
      closest = distance;
      candidate = car;
    }
    return candidate && !this.world.raycast(origin, direction, closest, true) ? candidate : null;
  }

  panelOpen(car, name) {
    return Boolean(car.panels & PANEL_SPECS[name]?.bit);
  }

  setPanel(car, name, open) {
    const spec = PANEL_SPECS[name];
    if (!spec || Math.abs(car.speed) > 0.65 || this.live.get(car.id) !== car) return false;
    if (this.panelOpen(car, name) === open) return false;
    car.panels = open ? car.panels | spec.bit : car.panels & ~spec.bit;
    this.remember(car, { panelMask: spec.bit });
    return true;
  }

  drawPanels(car, blend) {
    for (const [name, spec] of PANEL_ENTRIES) {
      const rotation = car.mesh.userData.panels[name].rotation;
      const angle = car.panels & spec.bit ? spec.open : 0;
      const current = rotation[spec.axis];
      if (current !== angle) rotation[spec.axis] = Math.abs(current - angle) < 0.001 ? angle :
        THREE.MathUtils.lerp(current, angle, blend);
    }
  }

  updatePanels(dt) {
    const blend = 1 - Math.exp(-dt * 11);
    for (const car of this.live.values()) this.drawPanels(car, blend);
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
      this.remember(car);
      return false;
    }
    if (car.fuel <= 0 || car.condition <= 0) {
      car.engineOn = false;
      this.remember(car);
      return false;
    }
    car.engineOn = true;
    this.remember(car);
    return true;
  }

  toggleHeadlights(car = this.driver) {
    if (!car) return false;
    car.headlights = !car.headlights;
    this.updateLights(car);
    this.updateHeadlightBeams(car);
    this.remember(car);
    return car.headlights;
  }

  repair(car, amount = 25) {
    if (!car || car.condition >= 100) return false;
    car.condition = Math.min(100, car.condition + amount);
    this.remember(car, { conditionDelta: amount });
    return true;
  }

  damage(car, amount) {
    if (!car || amount <= 0) return;
    car.condition = Math.max(0, car.condition - amount);
    if (car.condition <= 0) car.engineOn = false;
    this.remember(car, { conditionDelta: -amount });
  }

  drive(dt, throttle, steer, brake) {
    const car = this.driver;
    if (!car) return 0;
    const before = car.yaw;
    const prevFuel = Math.round(car.fuel * 10);
    const prevEngine = Boolean(car.engineOn);
    car.lastCrashImpact = 0;

    // Smooth steering wheel response (frame-rate independent for 60Hz–360Hz+ monitors)
    const steerRate = steer ? 7.5 : 9.0;
    car.steerAngle += (steer - car.steerAngle) * (1 - Math.exp(-dt * steerRate));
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
    if (distance || car.lastCrashImpact || Math.round(car.fuel * 10) !== prevFuel ||
        Boolean(car.engineOn) !== prevEngine) {
      this.remember(car);
    }
    return car.yaw - before;
  }

  exitPoint(blocked, car = this.driver) {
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
