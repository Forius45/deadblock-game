import * as THREE from 'three';
import { BLOCK, BLOCK_INFO } from './constants.js';
import { CITY_GROUND } from './city.js';
import { boxModel, geometryFromModel, urbanModels } from './model-geometry.js';
import { sound } from './audio.js';

const animalMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
const meshCache = new Map();

function blenderOrFallback(name, fallbackFn) {
  return urbanModels[name] ? geometryFromModel(urbanModels[name]) : fallbackFn();
}

function getAnimalParts(kind) {
  if (meshCache.has(kind)) return meshCache.get(kind);
  let spec;
  if (kind === 'deer_stag' || kind === 'deer_doe') {
    const stag = kind === 'deer_stag';
    const coat = stag ? 0x7c5234 : 0x8d6242;
    const belly = 0xcbb696;
    const dark = 0x2a231e;
    const antler = 0xd2be96;
    const body = blenderOrFallback(`${kind}_body`, () => boxModel([
      [0, 0.98, 0, 0.46, 0.44, 1.06, coat],
      [0, 0.80, 0, 0.40, 0.14, 0.92, belly],
      [0, 1.04, -0.58, 0.16, 0.22, 0.14, 0xeee8dc],
    ]));
    const head = blenderOrFallback(`${kind}_head`, () => {
      const headParts = [
        [0, 0.20, 0.08, 0.24, 0.46, 0.24, coat],
        [0, 0.44, 0.26, 0.26, 0.24, 0.40, coat],
        [0, 0.39, 0.47, 0.16, 0.14, 0.14, 0x5c3c26],
        [0, 0.42, 0.54, 0.08, 0.06, 0.04, dark],
        [-0.14, 0.48, 0.30, 0.03, 0.06, 0.06, dark],
        [0.14, 0.48, 0.30, 0.03, 0.06, 0.06, dark],
        [-0.16, 0.58, 0.14, 0.12, 0.14, 0.06, coat],
        [0.16, 0.58, 0.14, 0.12, 0.14, 0.06, coat],
      ];
      if (stag) {
        for (const side of [-1, 1]) {
          headParts.push(
            [side * 0.10, 0.68, 0.20, 0.05, 0.28, 0.05, antler],
            [side * 0.22, 0.82, 0.22, 0.22, 0.05, 0.05, antler],
            [side * 0.28, 0.94, 0.22, 0.05, 0.22, 0.05, antler],
            [side * 0.16, 0.86, 0.30, 0.04, 0.14, 0.04, antler]
          );
        }
      }
      return boxModel(headParts);
    });
    const leg = blenderOrFallback('deer_leg', () => boxModel([
      [0, -0.34, 0, 0.11, 0.68, 0.12, 0x6b452c],
      [0, -0.71, 0.01, 0.12, 0.10, 0.14, dark],
    ]));
    spec = {
      body,
      head,
      headOffset: [0, 1.12, 0.44],
      leg,
      legs: [
        [-0.15, 0.76, 0.36],
        [0.15, 0.76, 0.36],
        [-0.15, 0.76, -0.38],
        [0.15, 0.76, -0.38],
      ],
    };
  } else if (kind === 'boar') {
    const coat = 0x4b392c;
    const dark = 0x261e19;
    const tusk = 0xefe7cf;
    const body = blenderOrFallback('boar_body', () => boxModel([
      [0, 0.56, 0, 0.52, 0.46, 0.86, coat],
      [0, 0.78, 0.04, 0.14, 0.08, 0.62, dark],
      [0, 0.54, -0.46, 0.08, 0.14, 0.10, dark],
    ]));
    const head = blenderOrFallback('boar_head', () => boxModel([
      [0, 0.0, 0.14, 0.38, 0.34, 0.34, coat],
      [0, -0.05, 0.35, 0.24, 0.18, 0.16, 0x7b5c4d],
      [-0.14, -0.06, 0.36, 0.05, 0.16, 0.05, tusk],
      [0.14, -0.06, 0.36, 0.05, 0.16, 0.05, tusk],
      [-0.18, 0.08, 0.22, 0.04, 0.06, 0.06, dark],
      [0.18, 0.08, 0.22, 0.04, 0.06, 0.06, dark],
      [-0.17, 0.20, 0.06, 0.10, 0.12, 0.06, coat],
      [0.17, 0.20, 0.06, 0.10, 0.12, 0.06, coat],
    ]));
    const leg = blenderOrFallback('boar_leg', () => boxModel([
      [0, -0.18, 0, 0.12, 0.34, 0.13, 0x3b2c22],
      [0, -0.37, 0, 0.13, 0.08, 0.14, dark],
    ]));
    spec = {
      body,
      head,
      headOffset: [0, 0.56, 0.40],
      leg,
      legs: [
        [-0.17, 0.40, 0.26],
        [0.17, 0.40, 0.26],
        [-0.17, 0.40, -0.28],
        [0.17, 0.40, -0.28],
      ],
    };
  } else {
    // Rabbit
    const fur = 0x9b8a77;
    const white = 0xf0ece2;
    const dark = 0x262220;
    const body = blenderOrFallback('rabbit_body', () => boxModel([
      [0, 0.22, 0, 0.26, 0.24, 0.38, fur],
      [0, 0.22, -0.21, 0.12, 0.12, 0.10, white],
    ]));
    const head = blenderOrFallback('rabbit_head', () => boxModel([
      [0, 0.08, 0.10, 0.20, 0.19, 0.22, fur],
      [-0.06, 0.27, 0.05, 0.06, 0.22, 0.06, fur],
      [0.06, 0.27, 0.05, 0.06, 0.22, 0.06, fur],
      [-0.10, 0.10, 0.14, 0.02, 0.05, 0.05, dark],
      [0.10, 0.10, 0.14, 0.02, 0.05, 0.05, dark],
    ]));
    const leg = blenderOrFallback('rabbit_leg', () => boxModel([[0, -0.08, 0, 0.08, 0.16, 0.10, 0x7e6f5e]]));
    spec = {
      body,
      head,
      headOffset: [0, 0.26, 0.16],
      leg,
      legs: [
        [-0.09, 0.14, 0.11],
        [0.09, 0.14, 0.11],
        [-0.10, 0.14, -0.11],
        [0.10, 0.14, -0.11],
      ],
    };
  }
  meshCache.set(kind, spec);
  return spec;
}

export class WildlifeManager {
  constructor(scene, world, particles) {
    this.scene = scene;
    this.world = world;
    this.particles = particles;
    this.vehicles = null;
    this.animals = [];
    this.spawnTimer = 1.5;
  }

  clearAll() {
    for (const a of this.animals) this.scene.remove(a.group);
    this.animals.length = 0;
    this.spawnTimer = 1.5;
  }

  collidesAt(x, y, z, radius = 0.35, height = 1.3) {
    if (this.vehicles?.touches(x, y, z, radius, height)) return true;
    for (let bx = Math.floor(x - radius); bx <= Math.floor(x + radius); bx++) {
      for (let bz = Math.floor(z - radius); bz <= Math.floor(z + radius); bz++) {
        for (let by = Math.floor(y + 0.05); by <= Math.floor(y + height); by++) {
          if (this.world.isSolid(bx, by, bz)) return true;
        }
      }
    }
    return false;
  }

  spawnAnimal(x, z, kind = null) {
    if (!this.world.hasChunkAt(x, z)) return null;
    const chosen = kind || (Math.random() < 0.34 ? 'deer_stag' : Math.random() < 0.62 ? 'deer_doe' : Math.random() < 0.84 ? 'boar' : 'rabbit');
    const isDeer = chosen === 'deer_stag' || chosen === 'deer_doe';
    const isBoar = chosen === 'boar';
    const radius = isDeer ? 0.38 : isBoar ? 0.34 : 0.22;
    const height = isDeer ? 1.5 : isBoar ? 0.9 : 0.5;

    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const groundY = CITY_GROUND + 1;
    if (!this.world.isSolid(bx, groundY - 1, bz)) return null;
    for (let y = groundY + 2; y < this.world.sizeY; y++) {
      const block = this.world.getBlock(bx, y, bz);
      if (block !== BLOCK.LEAVES_DEAD && BLOCK_INFO[block]?.solid) return null;
    }
    if (this.collidesAt(x, groundY, z, radius, height)) return null;

    const spec = getAnimalParts(chosen);
    const group = new THREE.Group();
    const mat = animalMaterial.clone();
    const body = new THREE.Mesh(spec.body, mat);
    body.castShadow = true;
    group.add(body);

    const head = new THREE.Mesh(spec.head, mat);
    head.position.set(...spec.headOffset);
    head.castShadow = true;
    group.add(head);

    const legs = [];
    for (const [lx, ly, lz] of spec.legs) {
      const leg = new THREE.Mesh(spec.leg, mat);
      leg.position.set(lx, ly, lz);
      leg.castShadow = true;
      group.add(leg);
      legs.push(leg);
    }

    group.position.set(x, groundY, z);
    this.scene.add(group);

    const maxHp = isDeer ? 45 : isBoar ? 55 : 18;
    const animal = {
      kind: chosen,
      name: chosen === 'deer_stag' ? 'Олень' : chosen === 'deer_doe' ? 'Лань' : isBoar ? 'Кабан' : 'Заяц',
      group,
      head,
      legs,
      mat,
      radius,
      height,
      hp: maxHp,
      maxHp,
      walkSpeed: isDeer ? 1.8 : isBoar ? 1.9 : 2.2,
      fleeSpeed: isDeer ? 7.4 : isBoar ? 6.0 : 5.8,
      angle: Math.random() * Math.PI * 2,
      stateTimer: 2 + Math.random() * 4,
      grazing: Math.random() < 0.4,
      fleeTimer: 0,
      chargeTimer: 0,
      attackCooldown: 0,
      hitFlash: 0,
      walkPhase: Math.random() * Math.PI * 2,
      vel: new THREE.Vector3(),
    };
    this.animals.push(animal);
    return animal;
  }

  alertNear(pos, radius = 26) {
    for (const a of this.animals) {
      const p = a.group.position;
      const dx = p.x - pos.x;
      const dz = p.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius && dist > 0.01) {
        a.fleeTimer = Math.max(a.fleeTimer, 5.5);
        a.grazing = false;
        a.angle = Math.atan2(dx, dz) + (Math.random() - 0.5) * 0.45;
      }
    }
  }

  raycastHit(origin, dir, maxDist) {
    let best = null;
    let bestDistSq = maxDist * maxDist;
    const ray = new THREE.Ray(origin, dir);
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();

    for (const a of this.animals) {
      const p = a.group.position;
      const r = a.radius + 0.16;
      bounds.min.set(p.x - r, p.y - 0.05, p.z - r);
      bounds.max.set(p.x + r, p.y + a.height + 0.15, p.z + r);
      if (!ray.intersectBox(bounds, point)) continue;
      const d2 = origin.distanceToSquared(point);
      if (d2 < 0.04 || d2 > bestDistSq) continue;
      bestDistSq = d2;
      best = {
        animal: a,
        dist: Math.sqrt(d2),
        point: point.clone(),
      };
    }
    return best;
  }

  damageAnimal(animal, amount, hitPoint, knockDir, onKill) {
    animal.hp -= amount;
    animal.hitFlash = 0.18;
    animal.grazing = false;
    if (knockDir) {
      animal.vel.x += knockDir.x * 3.5;
      animal.vel.z += knockDir.z * 3.5;
    }
    if (animal.kind === 'boar' && animal.hp > 0 && Math.random() < 0.55) {
      animal.chargeTimer = 4.5;
    } else {
      animal.fleeTimer = 7.0;
    }

    this.particles?.burst(
      hitPoint || animal.group.position.clone().add(new THREE.Vector3(0, 0.7, 0)),
      0xa82020,
      8,
      3.0
    );

    if (animal.hp <= 0) {
      sound.zombieHit();
      const pos = animal.group.position.clone();
      this.removeAnimal(animal);
      this.alertNear(pos, 18);
      onKill?.(animal, pos);
      return true;
    }
    sound.zombieHit();
    this.alertNear(animal.group.position, 14);
    return false;
  }

  removeAnimal(animal) {
    const idx = this.animals.indexOf(animal);
    if (idx !== -1) this.animals.splice(idx, 1);
    this.scene.remove(animal.group);
    animal.mat.dispose();
  }

  update(dt, playerPos, isCrouching, drivingCar, onBoarHit, onCarKill) {
    // Keep up to 9 wild animals roaming the overgrown city around the player
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.animals.length < 9) {
      this.spawnTimer = 3.2;
      for (let tries = 0; tries < 8; tries++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 16 + Math.random() * 24;
        const sx = playerPos.x + Math.cos(angle) * dist;
        const sz = playerPos.z + Math.sin(angle) * dist;
        const floor = this.world.getBlock(Math.floor(sx), CITY_GROUND, Math.floor(sz));
        if (tries < 5 && floor !== BLOCK.GRASS_DEAD && floor !== BLOCK.DIRT) continue;
        if (this.spawnAnimal(sx, sz)) break;
      }
    }

    for (let i = this.animals.length - 1; i >= 0; i--) {
      const a = this.animals[i];
      const pos = a.group.position;
      const dx = playerPos.x - pos.x;
      const dz = playerPos.z - pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 56) {
        this.removeAnimal(a);
        continue;
      }

      if (a.attackCooldown > 0) a.attackCooldown -= dt;
      if (a.hitFlash > 0) {
        a.hitFlash -= dt;
        a.mat.color.setHex(a.hitFlash > 0 ? 0xff5555 : 0xffffff);
      }

      // Check vehicle collision (running over wildlife)
      if (drivingCar && Math.abs(drivingCar.speed) > 2.4 && this.vehicles?.touches(pos.x, pos.y, pos.z, a.radius) === drivingCar) {
        this.damageAnimal(a, 100, null, null, onCarKill);
        continue;
      }

      // Startle if player approaches closely (sneaking lets you get much closer for hunting!)
      const scareDist = drivingCar ? 13 : isCrouching ? 4.2 : 8.5;
      if (dist < scareDist && a.chargeTimer <= 0) {
        a.fleeTimer = Math.max(a.fleeTimer, 4.5);
        a.grazing = false;
        a.angle = Math.atan2(-dx, -dz);
      }

      let speed = 0;
      if (a.chargeTimer > 0) {
        a.chargeTimer -= dt;
        a.angle = Math.atan2(dx, dz);
        speed = a.fleeSpeed;
        if (dist < 1.5 && a.attackCooldown <= 0 && !drivingCar) {
          a.attackCooldown = 1.4;
          onBoarHit?.(8);
          a.chargeTimer = 0;
          a.fleeTimer = 3.0;
        }
      } else if (a.fleeTimer > 0) {
        a.fleeTimer -= dt;
        speed = a.fleeSpeed;
      } else {
        a.stateTimer -= dt;
        if (a.stateTimer <= 0) {
          a.grazing = !a.grazing && Math.random() < 0.55;
          a.stateTimer = a.grazing ? 2.5 + Math.random() * 3.5 : 3 + Math.random() * 4;
          a.angle += (Math.random() - 0.5) * 1.8;
        }
        speed = a.grazing ? 0 : a.walkSpeed;
      }

      const drag = Math.exp(-dt * 6);
      a.vel.x *= drag;
      a.vel.z *= drag;

      const vx = Math.sin(a.angle) * speed + a.vel.x;
      const vz = Math.cos(a.angle) * speed + a.vel.z;
      const nx = pos.x + vx * dt;
      const nz = pos.z + vz * dt;

      let blocked = false;
      if (this.world.hasChunkAt(nx, pos.z) && this.world.isSolid(Math.floor(nx), Math.floor(pos.y - 0.2), Math.floor(pos.z)) &&
          !this.collidesAt(nx, pos.y, pos.z, a.radius, a.height)) {
        pos.x = nx;
      } else {
        blocked = true;
      }
      if (this.world.hasChunkAt(pos.x, nz) && this.world.isSolid(Math.floor(pos.x), Math.floor(pos.y - 0.2), Math.floor(nz)) &&
          !this.collidesAt(pos.x, pos.y, nz, a.radius, a.height)) {
        pos.z = nz;
      } else {
        blocked = true;
      }
      if (blocked) a.angle += 1.2 + Math.random() * 1.1;

      a.group.rotation.y = a.angle;

      // Animate legs, grazing head dip, and rabbit hop!
      if (speed > 0.1) {
        a.walkPhase += dt * speed * (a.kind === 'rabbit' ? 2.8 : 2.1);
        const swing = Math.sin(a.walkPhase) * (a.fleeTimer > 0 ? 0.72 : 0.45);
        a.legs[0].rotation.x = swing;
        a.legs[1].rotation.x = -swing;
        a.legs[2].rotation.x = -swing;
        a.legs[3].rotation.x = swing;
        a.head.rotation.x = a.fleeTimer > 0 ? -0.12 : 0;
        if (a.kind === 'rabbit') {
          pos.y = CITY_GROUND + 1 + Math.abs(Math.sin(a.walkPhase)) * 0.28;
        }
      } else {
        const legDecay = Math.exp(-dt * 8);
        for (const l of a.legs) l.rotation.x *= legDecay;
        a.head.rotation.x = a.grazing ? 0.55 + Math.sin(performance.now() * 0.005) * 0.1 : 0;
        if (a.kind === 'rabbit') pos.y = CITY_GROUND + 1;
      }
    }
  }
}
