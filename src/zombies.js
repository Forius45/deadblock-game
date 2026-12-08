import * as THREE from 'three';
import { isCampSafe } from './camp.js';
import { bashableBlock, findZombieRoute } from './zombie-navigation.js';
import { PROCEDURAL_CITY_VERSION, CITY_GROUND } from './city.js';
import { BLOCK, BLOCK_INFO } from './constants.js';
import { createZombieTextures } from './textures.js';
import { sound } from './audio.js';

export function rollZombieLoot(variant = 'walker', random = Math.random, allowRifle = true) {
  if (variant === 'brute') {
    return [
      { id: 'metal', count: 2, dx: 0, dz: 0 },
      { id: 'ammo_rifle', count: 12, dx: 0.2, dz: 0 },
      { id: allowRifle && random() < 0.35 ? 'rifle' : 'bandage', count: 1, dx: -0.2, dz: 0 },
    ];
  }
  const r = random();
  if (r < 0.30) return [{ id: 'cloth', count: 1, dx: 0, dz: 0 }];
  if (r < 0.60) {
    const ar = random();
    const ammo = ar < 0.5 ? 'ammo_pistol' : ar < 0.78 ? 'ammo_rifle' : 'ammo_shotgun';
    const count = ammo === 'ammo_rifle' ? 6 : ammo === 'ammo_pistol' ? 4 : 2;
    return [{ id: ammo, count, dx: 0, dz: 0 }];
  }
  if (r < 0.78) return [{ id: 'metal', count: 1, dx: 0, dz: 0 }];
  if (r < 0.92) return [{ id: 'bandage', count: 1, dx: 0, dz: 0 }];
  return [{ id: 'battery', count: 1, dx: 0, dz: 0 }];
}

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.geom = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  }

  burst(pos, colorHex, count = 8, speed = 3.2) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const mesh = new THREE.Mesh(this.geom, mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * speed * 2,
          Math.random() * speed * 1.4 + 1.0,
          (Math.random() - 0.5) * speed * 2
        ),
        life: 0.35 + Math.random() * 0.25,
      });
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 13 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      p.mesh.scale.setScalar(Math.max(0.1, p.life * 2.2));
    }
  }

  clear() {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    this.particles.length = 0;
  }
}

export class ZombieManager {
  constructor(scene, world, particles) {
    this.scene = scene;
    this.world = world;
    this.particles = particles;
    this.zombies = [];
    this.spawnTimer = 2.0;
    this.carpentryLevel = 0;

    this.walkerTex = createZombieTextures('walker');
    this.runnerTex = createZombieTextures('runner');
    this.bruteTex = createZombieTextures('brute');

    this.partGeometries = new Map();
    this.modelMaterials = {
      boots: new THREE.MeshLambertMaterial({ color: 0x282c2b }),
      belt: new THREE.MeshLambertMaterial({ color: 0x37312c }),
      armor: new THREE.MeshLambertMaterial({ color: 0x394441 }),
      trim: new THREE.MeshLambertMaterial({ color: 0x79816b }),
      tape: new THREE.MeshLambertMaterial({ color: 0xae9051 }),
      hood: new THREE.MeshLambertMaterial({ color: 0x524443 }),
    };

    // Floating HP bar shared geometry
    this.hpBgGeo = new THREE.PlaneGeometry(0.76, 0.10);
    this.hpFillGeo = new THREE.PlaneGeometry(0.72, 0.065);
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: 0x161412, side: THREE.DoubleSide });
  }

  makeMaterials(variant) {
    const tex = variant === 'brute' ? this.bruteTex : variant === 'runner' ? this.runnerTex : this.walkerTex;
    const skinMat = new THREE.MeshLambertMaterial({ map: tex.skin });
    const faceMat = new THREE.MeshLambertMaterial({ map: tex.face });
    const headMats = [skinMat, skinMat, skinMat, skinMat, faceMat, skinMat];
    const bodyMat = new THREE.MeshLambertMaterial({ map: tex.shirt });
    const legMat = new THREE.MeshLambertMaterial({ map: tex.pants });
    return { skinMat, faceMat, headMats, bodyMat, legMat };
  }

  addModelPart(parent, mat, w, h, d, x, y, z, shadow = false) {
    const key = `${w},${h},${d}`;
    if (!this.partGeometries.has(key)) this.partGeometries.set(key, new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(this.partGeometries.get(key), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    parent.add(mesh);
    return mesh;
  }

  makeCharacter(group, mats, variant) {
    const { boots, belt, armor, trim, tape, hood } = this.modelMaterials;
    const brute = variant === 'brute';
    const runner = variant === 'runner';
    const head = new THREE.Group();
    head.position.set(0, 1.66, 0.026);
    group.add(head);
    this.addModelPart(head, mats.headMats, 0.44, 0.43, 0.43, 0, 0.018, 0, true);
    this.addModelPart(head, mats.skinMat, 0.33, 0.12, 0.32, 0, -0.17, 0.04);
    for (const side of [-1, 1]) this.addModelPart(head, mats.skinMat, 0.04, 0.10, 0.105, side * 0.23, 0, -0.01);

    this.addModelPart(group, mats.bodyMat, 0.45, 0.57, 0.26, 0, 1.08, 0, true);
    this.addModelPart(group, mats.legMat, 0.36, 0.16, 0.23, 0, 0.73, 0);
    this.addModelPart(group, belt, 0.44, 0.075, 0.28, 0, 0.80, 0);
    this.addModelPart(group, trim, 0.085, 0.052, 0.035, 0, 0.80, 0.146);
    if (brute) {
      this.addModelPart(head, armor, 0.55, 0.20, 0.54, 0, 0.17, -0.024, true);
      this.addModelPart(head, trim, 0.45, 0.044, 0.054, 0, 0.098, 0.248);
      this.addModelPart(group, armor, 0.51, 0.42, 0.115, 0, 1.12, 0.151);
      this.addModelPart(group, armor, 0.50, 0.36, 0.08, 0, 1.14, -0.15);
      for (const sx of [-0.30, 0.30]) this.addModelPart(group, armor, 0.16, 0.14, 0.28, sx, 1.38, 0.0);
      for (const x of [-0.13, 0, 0.13]) this.addModelPart(group, trim, 0.09, 0.16, 0.045, x, 1.04, 0.215);
      this.addModelPart(group, tape, 0.15, 0.028, 0.024, 0.01, 1.26, 0.22);
    } else if (runner) {
      this.addModelPart(head, hood, 0.49, 0.118, 0.485, 0, 0.176, -0.027);
      this.addModelPart(head, hood, 0.46, 0.26, 0.095, 0, 0.06, -0.21);
      this.addModelPart(group, hood, 0.36, 0.10, 0.27, 0, 1.38, -0.02);
      const stripe = this.addModelPart(group, tape, 0.071, 0.44, 0.02, -0.10, 1.10, 0.14);
      stripe.rotation.z = -0.21;
    } else {
      this.addModelPart(head, belt, 0.38, 0.059, 0.31, 0.022, 0.228, -0.051);
      this.addModelPart(group, hood, 0.115, 0.189, 0.035, 0.12, 1.18, 0.146);
      this.addModelPart(group, belt, 0.46, 0.06, 0.27, 0, 1.37, 0);
      this.addModelPart(group, trim, 0.05, 0.34, 0.275, -0.16, 1.16, 0);
    }

    const arms = [];
    const legs = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.31, 1.35, 0.006);
      const forearm = new THREE.Group();
      forearm.position.set(0, -0.29, 0);
      this.addModelPart(arm, brute ? armor : mats.bodyMat, brute ? 0.25 : 0.19, 0.31, 0.22, 0, -0.12, 0, true);
      this.addModelPart(forearm, mats.skinMat, 0.145, 0.26, 0.15, 0, -0.115, 0);
      this.addModelPart(forearm, brute ? trim : mats.skinMat, 0.16, 0.11, 0.155, 0, -0.27, 0.045);
      arm.add(forearm);
      group.add(arm);
      arms.push({ arm, forearm });

      const leg = new THREE.Group();
      leg.position.set(side * 0.117, 0.70, 0);
      this.addModelPart(leg, mats.legMat, 0.20, 0.60, 0.20, 0, -0.27, 0, true);
      this.addModelPart(leg, boots, 0.209, 0.166, 0.297, 0, -0.619, 0.04);
      this.addModelPart(leg, trim, 0.208, 0.032, 0.297, 0, -0.687, 0.04);
      group.add(leg);
      legs.push(leg);
    }
    return {
      head, leftArm: arms[0].arm, rightArm: arms[1].arm,
      leftForearm: arms[0].forearm, rightForearm: arms[1].forearm,
      leftLeg: legs[0], rightLeg: legs[1],
    };
  }

  spawnZombie(x, z, variant = 'walker', nearGround = null, authoritative = false) {
    if (isCampSafe({ x, y: nearGround ?? 7, z }, this.world.generatorVersion, 0.6)) return null;
    // Support legacy boolean param too
    if (variant === true) variant = 'runner';
    if (variant === false) variant = 'walker';
    const isRunner = variant === 'runner';
    const isBrute = variant === 'brute';

    if (!this.world.hasChunkAt(x, z)) return null;
    const maxH = this.world.sizeY - 2;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const isWaterAt = (h) =>
      this.world.getBlock(bx, h, bz) === BLOCK.WATER ||
      this.world.getBlock(bx, h + 1, bz) === BLOCK.WATER;
    let y = this.world.getSurfaceY(x, z);
    if (authoritative) {
      if (Number.isFinite(nearGround)) y = nearGround;
    } else {
      if (nearGround !== null) {
        const preferred = Math.max(1, Math.min(maxH, Math.floor(nearGround)));
        const ground = [0, -1, 1, -2, 2, -3, 3].map((offset) => preferred + offset)
          .find((height) => height > 0 && height <= maxH &&
            this.world.isSolid(bx, height - 1, bz) &&
            !isWaterAt(height) &&
            !this.collidesAt(x, height, z));
        if (ground === undefined) return null;
        y = ground;
      }
      if (y > maxH || isWaterAt(Math.floor(y)) || this.collidesAt(x, y, z)) return null;
    }

    const group = new THREE.Group();
    const mats = this.makeMaterials(variant);

    const character = this.makeCharacter(group, mats, variant);

    // Floating 3D HP bar (hidden until damaged)
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 2.08, 0);
    hpBarGroup.visible = false;
    const hpBg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    const hpFillMat = new THREE.MeshBasicMaterial({
      color: isBrute ? 0xff8822 : 0xd93030,
      side: THREE.DoubleSide,
    });
    const hpFill = new THREE.Mesh(this.hpFillGeo, hpFillMat);
    hpFill.position.z = 0.01;
    hpBarGroup.add(hpBg);
    hpBarGroup.add(hpFill);
    group.add(hpBarGroup);

    if (isRunner) {
      group.scale.set(0.92, 0.96, 0.92);
    } else if (isBrute) {
      group.scale.set(1.24, 1.22, 1.24);
    }

    group.position.set(x, y, z);
    this.scene.add(group);

    const maxHp = isBrute ? 220 : isRunner ? 65 : 100;
    const zombie = {
      group,
      ...character,
      hpBarGroup,
      hpFill,
      hpFillMat,
      mats,
      variant,
      isRunner,
      isBrute,
      hp: maxHp,
      maxHp,
      speed: isBrute ? 1.85 : isRunner ? 4.25 : 2.35,
      damage: isBrute ? 24 : isRunner ? 12 : 16,
      vel: new THREE.Vector3(),
      onGround: false,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimer: 1 + Math.random() * 3,
      attackCooldown: 0,
      attackMotion: 0,
      bashCooldown: 0,
      groanTimer: 2 + Math.random() * 8,
      hitFlash: 0,
      knockdownTimer: 0,
      alertTimer: 0,
      lastTarget: new THREE.Vector3(),
      searchTarget: new THREE.Vector3(),
      searchStep: 0,
      searchHeading: 0,
      sightTimer: 0,
      seesPlayer: false,
      route: [],
      routeIndex: 0,
      routeTimer: 0,
      blockedTime: 0,
      walkPhase: Math.random() * Math.PI * 2,
      walkWeight: 0,
    };

    this.zombies.push(zombie);
    return zombie;
  }

  alertNear(pos, radius = 42) {
    for (const z of this.zombies) {
      if (z.group.position.distanceTo(pos) <= radius) {
        this.rememberTarget(z, pos, 12);
      }
    }
  }

  rememberTarget(zombie, position, seconds) {
    if (zombie.alertTimer <= 0 || zombie.lastTarget.distanceToSquared(position) > 4) zombie.routeTimer = 0;
    if (zombie.searchStep > 0) zombie.routeTimer = 0;
    zombie.searchStep = 0;
    zombie.lastTarget.copy(position);
    zombie.alertTimer = Math.max(zombie.alertTimer, seconds);
  }

  lookAround(zombie) {
    if (zombie.searchStep === 0) zombie.searchHeading = zombie.group.rotation.y;
    const offsets = [-0.75, 0.8, 2.2, -2.35];
    const center = zombie.lastTarget;
    while (zombie.searchStep < offsets.length) {
      const angle = zombie.searchHeading + offsets[zombie.searchStep++];
      const radius = zombie.searchStep <= 2 ? 2.5 : 3.5;
      const x = Math.floor(center.x + Math.sin(angle) * radius) + 0.5;
      const z = Math.floor(center.z + Math.cos(angle) * radius) + 0.5;
      const y = Math.floor(center.y + 0.05);
      if (!this.world.hasChunkAt(x, z) || !this.world.isSolid(Math.floor(x), y - 1, Math.floor(z)) ||
          this.collidesAt(x, y, z)) continue;
      zombie.searchTarget.set(x, y, z);
      zombie.blockedTime = 0;
      zombie.routeTimer = 0;
      zombie.route = [];
      zombie.routeIndex = 0;
      return;
    }
    zombie.alertTimer = 0;
    zombie.searchStep = 0;
  }

  hasClearSight(from, to, fromHeight = 1.15, toHeight = 1.05) {
    const origin = new THREE.Vector3(from.x, from.y + fromHeight, from.z);
    const direction = new THREE.Vector3(to.x, to.y + toHeight, to.z).sub(origin);
    const distance = direction.length();
    return distance <= 0.001 || !this.world.raycast(origin, direction.normalize(), distance, true);
  }

  occupiesBlock(x, y, z) {
    return this.zombies.some((zombie) => {
      const pos = zombie.group.position;
      const radius = zombie.isBrute ? 0.43 : 0.34;
      const height = zombie.knockdownTimer > 0 ? 0.72 : zombie.isBrute ? 2.2 : 1.85;
      return pos.x + radius > x && pos.x - radius < x + 1 && pos.z + radius > z && pos.z - radius < z + 1 &&
        pos.y + height > y && pos.y < y + 1;
    });
  }

  hasZombieNear(pos, radius = 12) {
    const r2 = radius * radius;
    for (const z of this.zombies) {
      const p = z.group.position;
      const d2 = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2;
      if (d2 <= r2) return true;
    }
    return false;
  }

  // Project Zomboid Shove (V key): knocks back zombies directly in front of player!
  shoveNear(playerPos, camDir) {
    let pushed = 0;
    const fwdX = camDir.x;
    const fwdZ = camDir.z;
    const fLen = Math.hypot(fwdX, fwdZ) || 1;
    const nx = fwdX / fLen;
    const nz = fwdZ / fLen;

    for (const z of this.zombies) {
      if (z.roomId) continue;
      const p = z.group.position;
      const dx = p.x - playerPos.x;
      const dz = p.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.7 || Math.abs(p.y - playerPos.y) > 2.0) continue;
      const dot = (dx / Math.max(0.01, dist)) * nx + (dz / Math.max(0.01, dist)) * nz;
      if (dot > 0.25 && this.hasClearSight(playerPos, p, 1.25, z.knockdownTimer > 0 ? 0.45 : 1)) {
        const force = z.isBrute ? 4.5 : 8.5;
        z.vel.x += nx * force;
        z.vel.z += nz * force;
        z.vel.y = Math.max(z.vel.y, 3.2);
        z.attackCooldown = Math.max(z.attackCooldown, 1.2);
        z.hitFlash = 0.12;
        // Project Zomboid Knockdown! Shove knocks regular/runner zombies flat onto the ground!
        if (!z.isBrute && Math.random() < 0.72) {
          z.knockdownTimer = 3.2;
        }
        pushed++;
      }
    }
    return pushed;
  }

  // True 3D Ray-vs-AABB (Slab) intersection — hits zombies accurately from ANY angle (including straight down from above or knocked down!)
  raycastHit(origin, dir, maxDist) {
    let best = null;
    let bestDistanceSquared = maxDist * maxDist;
    const ray = new THREE.Ray(origin, dir);
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();

    for (const z of this.zombies) {
      const p = z.group.position;
      const knocked = z.knockdownTimer > 0;
      const r = knocked ? 0.85 : z.isBrute ? 0.62 : 0.54;
      const topH = knocked ? 0.72 : z.isBrute ? 2.32 : 1.96;
      const headH = z.isBrute ? 1.58 : 1.32;

      bounds.min.set(p.x - r, p.y - 0.05, p.z - r);
      bounds.max.set(p.x + r, p.y + topH, p.z + r);
      if (!ray.intersectBox(bounds, point)) continue;
      const distanceSquared = origin.distanceToSquared(point);
      if (distanceSquared < 0.02 ** 2 || distanceSquared > bestDistanceSquared) continue;

      bestDistanceSquared = distanceSquared;
      best = {
        zombie: z,
        dist: Math.sqrt(distanceSquared),
        headshot: knocked || point.y >= p.y + headH,
        point: point.clone(),
      };
    }
    return best;
  }

  updateHpBar(zombie, hp = zombie.hp) {
    zombie.hp = hp;
    const maxHp = zombie.maxHp || 100;
    const visible = hp > 0 && hp < maxHp;
    zombie.hpBarGroup.visible = visible;
    if (visible) {
      const ratio = Math.max(0.02, Math.min(1, hp / maxHp));
      zombie.hpFill.scale.x = ratio;
      zombie.hpFill.position.x = -(1 - ratio) * 0.36;
    }
  }

  orientHpBar(zombie, viewerPos) {
    if (!zombie.hpBarGroup.visible || !viewerPos) return;
    const pos = zombie.group.position;
    zombie.hpBarGroup.rotation.y = Math.atan2(viewerPos.x - pos.x, viewerPos.z - pos.z) - zombie.group.rotation.y;
  }

  updateHitFlash(zombie, dt) {
    if (zombie.hitFlash > 0) {
      zombie.hitFlash = Math.max(0, zombie.hitFlash - dt);
      const c = zombie.hitFlash > 0 ? 0xff4444 : 0xffffff;
      zombie.mats.skinMat.color.setHex(c);
      zombie.mats.faceMat.color.setHex(c);
      zombie.mats.bodyMat.color.setHex(c);
    }
  }

  damageZombie(zombie, amount, hitPoint, knockDir, onKill) {
    if (zombie.roomId && this.networkDamage) {
      this.networkDamage(zombie, amount);
      zombie.hitFlash = 0.16;
      this.updateHpBar(zombie, Math.max(1, zombie.hp - amount));
      this.particles.burst(
        hitPoint || zombie.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
        0x9c1414,
        10,
        3.5
      );
      sound.zombieHit();
      return false;
    }
    // Project Zomboid Stomp / Grounded Finisher bonus (2.5x damage on knocked-down zombies!)
    const finalAmt = zombie.knockdownTimer > 0 ? Math.round(amount * 2.5) : amount;
    zombie.hp -= finalAmt;
    zombie.hitFlash = 0.16;
    // Update floating 3D HP bar
    this.updateHpBar(zombie, zombie.hp);
    if (knockDir) {
      const kb = zombie.isBrute ? 1.6 : 4.5;
      zombie.vel.x += knockDir.x * kb;
      zombie.vel.z += knockDir.z * kb;
      zombie.vel.y = Math.max(zombie.vel.y, zombie.isBrute ? 1.2 : 2.5);
      // Heavy melee knockback can knock zombies down!
      if (!zombie.isBrute && knockDir.length() > 1.25 && Math.random() < 0.32) {
        zombie.knockdownTimer = 2.8;
      }
    }

    this.particles.burst(
      hitPoint || zombie.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
      0x9c1414,
      10,
      3.5
    );

    if (zombie.hp <= 0) {
      sound.zombieDeath();
      this.particles.burst(
        zombie.group.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
        0x5a1010,
        18,
        4.2
      );
      this.removeZombie(zombie);
      if (onKill) onKill(zombie);
      return true;
    } else {
      sound.zombieHit();
      return false;
    }
  }

  removeZombie(zombie) {
    const idx = this.zombies.indexOf(zombie);
    if (idx !== -1) this.zombies.splice(idx, 1);
    this.scene.remove(zombie.group);
    zombie.mats.skinMat.dispose();
    zombie.mats.faceMat.dispose();
    zombie.mats.bodyMat.dispose();
    zombie.mats.legMat.dispose();
    zombie.hpFillMat.dispose();
  }

  clearAll() {
    for (const z of [...this.zombies]) {
      this.removeZombie(z);
    }
    this.spawnTimer = 2;
  }

  collidesAt(x, y, z, footOffset = 0.05) {
    const car = this.vehicles?.touches(x,y,z,.34,1.72);
    if (car) return { car, top: car.y+1.74 };
    const hw = 0.34;
    const minX = Math.floor(x - hw);
    const maxX = Math.floor(x + hw);
    const minY = Math.floor(y + footOffset);
    const maxY = Math.floor(y + 1.72);
    const minZ = Math.floor(z - hw);
    const maxZ = Math.floor(z + hw);
    for (let bx = minX; bx <= maxX; bx++) {
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (this.world.isSolid(bx, by, bz)) return { bx, by, bz };
        }
      }
    }
    return null;
  }

  findBashableBlock(x, y, z, includeStep = false) {
    const hw = 0.34;
    const minX = Math.floor(x - hw);
    const maxX = Math.floor(x + hw);
    const minY = Math.floor(y + 0.05);
    const maxY = Math.floor(y + (includeStep ? 2.77 : 1.72));
    const minZ = Math.floor(z - hw);
    const maxZ = Math.floor(z + hw);
    for (let bx = minX; bx <= maxX; bx++) {
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (!this.world.isSolid(bx, by, bz)) continue;
          const b = this.world.getBlock(bx, by, bz);
          if (bashableBlock(b) && !isCampSafe({ x: bx, y: by, z: bz }, this.world.generatorVersion)) {
            return { bx, by, bz };
          }
        }
      }
    }
    return null;
  }

  update(dt, playerPos, isNight, dayNum, onPlayerHit, isCrouching = false, stealthSkillFactor = 1.0) {
    const safePlayer = isCampSafe(playerPos, this.world.generatorVersion);
    // 1. Spawning logic (more zombies & runners at night)
    const maxZombies = isNight ? Math.min(22, 12 + dayNum * 2) : Math.min(11, 7 + dayNum);
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.zombies.length < maxZombies) {
      this.spawnTimer = isNight ? 2.6 : 5.5;
      for (let tries = 0; tries < 6; tries++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = (isNight ? 18 : 22) + Math.random() * 18;
        const sx = playerPos.x + Math.cos(angle) * dist;
        const sz = playerPos.z + Math.sin(angle) * dist;
        const roll = Math.random();
        const bruteChance = isNight ? 0.16 : 0.08;
        const runnerChance = isNight ? 0.36 : 0.15;
        const variant = roll < bruteChance ? 'brute' : roll < bruteChance + runnerChance ? 'runner' : 'walker';
        const ground = this.world.generatorVersion >= PROCEDURAL_CITY_VERSION ? CITY_GROUND + 1 : playerPos.y;
        if (this.spawnZombie(sx, sz, variant, ground)) break;
      }
    }

    // 2. Update each zombie (Project Zomboid stealth crouch + Sneaking skill reduces detection!)
    const baseAggro = (isNight ? 36 : 22) * stealthSkillFactor;
    const aggroDist = isCrouching ? baseAggro * 0.48 : baseAggro;
    let nearbyThreatCount = 0;
    let pathBudget = 2;
    const crowd = this.zombies.map((zombie) => ({ zombie, position: zombie.group.position.clone() }));

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const pos = z.group.position;
      if (isCampSafe(pos, this.world.generatorVersion, 0.6)) {
        this.removeZombie(z);
        continue;
      }
      const dx = playerPos.x - pos.x;
      const dz = playerPos.z - pos.z;
      const dy = playerPos.y - pos.y;
      const distSq = dx * dx + dz * dz;
      const dist = Math.sqrt(distSq);

      // Despawn very far zombies so spawns stay fresh around player
      if (dist > 56) {
        this.removeZombie(z);
        continue;
      }

      if (z.attackCooldown > 0) z.attackCooldown -= dt;
      z.attackMotion = Math.max(0, z.attackMotion - dt * 3.8);
      if (z.bashCooldown > 0) z.bashCooldown -= dt;
      if (z.alertTimer > 0) z.alertTimer -= dt;

      // Hit flash red tint
      this.updateHitFlash(z, dt);

      // Groans when nearby
      z.groanTimer -= dt;
      if (z.groanTimer <= 0) {
        z.groanTimer = 6 + Math.random() * 9;
        if (dist < 18) sound.zombieGroan(dist);
      }

      // Knocked down on ground (Project Zomboid knockdown state!)
      const knocked = z.knockdownTimer > 0;
      if (knocked) {
        z.knockdownTimer -= dt;
        z.group.rotation.x = -Math.PI * 0.48;
      } else if (z.group.rotation.x !== 0) {
        z.group.rotation.x = 0;
      }

      let chasing = false;
      let moveX = 0;
      let moveZ = 0;
      if (!knocked) {
        z.sightTimer -= dt;
        if (z.sightTimer <= 0) {
          const facing = Math.sin(z.group.rotation.y) * dx + Math.cos(z.group.rotation.y) * dz;
          const canNotice = !safePlayer && dist < aggroDist && Math.abs(dy) < 11 && (dist < 6 || facing > -0.15 * dist || z.alertTimer > 0);
          z.seesPlayer = canNotice && this.hasClearSight(pos, playerPos, 1.6, isCrouching ? 0.94 : 1.35);
          if (z.seesPlayer) this.rememberTarget(z, playerPos, z.isRunner ? 9 : 7);
          z.sightTimer = 0.18 + Math.random() * 0.15;
        }
        const investigation = z.searchStep ? z.searchTarget : z.lastTarget;
        if (z.alertTimer > 0 && !z.seesPlayer && (pos.distanceToSquared(investigation) < 0.72 ||
            (z.searchStep > 0 && z.blockedTime > 0.85))) {
          this.lookAround(z);
        }
        chasing = z.alertTimer > 0;
        let heading = z.group.rotation.y;

        if (chasing) {
          const destination = z.searchStep ? z.searchTarget : z.lastTarget;
          const detour = !z.seesPlayer || Math.abs(pos.y - destination.y) > 0.8 || z.blockedTime > 0.20;
          z.routeTimer -= dt;
          if (detour && z.routeTimer <= 0 && pathBudget > 0 && z.onGround) {
            z.route = findZombieRoute(this.world, pos, destination);
            z.routeIndex = 0;
            z.routeTimer = 0.65 + Math.random() * 0.45;
            pathBudget--;
          }
          while (z.routeIndex < z.route.length && pos.distanceToSquared(z.route[z.routeIndex]) < 0.12) z.routeIndex++;
          const target = (detour && z.route[z.routeIndex]) || destination;
          const targetX = target.x - pos.x;
          const targetZ = target.z - pos.z;
          const targetDist = Math.hypot(targetX, targetZ);
          const spd = z.speed * (isNight ? 1.12 : 1.0) * (z.searchStep ? 0.65 : 1);
          if (targetDist > (target === destination ? 0.64 : 0.15)) {
            moveX = (targetX / targetDist) * spd;
            moveZ = (targetZ / targetDist) * spd;
            heading = Math.atan2(targetX, targetZ);
          }
        } else {
          z.wanderTimer -= dt;
          if (z.wanderTimer <= 0) {
            z.wanderTimer = 2 + Math.random() * 4;
            z.wanderAngle = Math.random() * Math.PI * 2;
          }
          moveX = Math.sin(z.wanderAngle) * z.speed * 0.35;
          moveZ = Math.cos(z.wanderAngle) * z.speed * 0.35;
          heading = z.wanderAngle;
        }
        const turn = heading - z.group.rotation.y;
        z.group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 10));
      }

      // Blend knockback velocity (frame-rate independent)
      const kbDrag = Math.exp(-dt * (knocked ? 7 : 6));
      z.vel.x *= kbDrag;
      z.vel.z *= kbDrag;
      z.vel.y -= 22 * dt;

      // Solid Zombie-to-Zombie separation so zombies NEVER merge inside each other!
      let sepX = 0;
      let sepZ = 0;
      if (!knocked) {
        for (const { zombie: other, position: op } of crowd) {
          if (other === z) continue;
          if (Math.abs(op.y - pos.y) > 1.5) continue;
          const sdx = pos.x - op.x;
          const sdz = pos.z - op.z;
          const minDist = (z.isBrute || other.isBrute) ? 1.02 : 0.84;
          const d2 = sdx * sdx + sdz * sdz;
          if (d2 < minDist * minDist) {
            const d = Math.sqrt(d2);
            if (d < 0.001) continue;
            const nx = sdx / d;
            const nz = sdz / d;
            const push = (minDist - d) * 6.5;
            sepX += nx * push;
            sepZ += nz * push;
          }
        }
      }

      const separationScale = 1 - Math.exp(-dt * 12);
      z.separationX = THREE.MathUtils.lerp(z.separationX || 0, sepX, separationScale);
      z.separationZ = THREE.MathUtils.lerp(z.separationZ || 0, sepZ, separationScale);
      const totalVX = moveX + z.vel.x + z.separationX;
      const totalVZ = moveZ + z.vel.z + z.separationZ;
      const oldX = pos.x;
      const oldZ = pos.z;

      // Move X with 1-block auto step-up or barricade bashing
      const nextX = pos.x + totalVX * dt;
      const hitX = this.collidesAt(nextX, pos.y, pos.z);
      const campX = isCampSafe({ x: nextX, y: pos.y, z: pos.z }, this.world.generatorVersion, 0.6);
      if (!hitX && !campX) {
        pos.x = nextX;
      } else if (!knocked && !campX && z.onGround && !this.collidesAt(nextX, pos.y + 1.05, pos.z)) {
        pos.x = nextX;
        pos.y += 1.02;
        z.onGround = false;
      } else if (!knocked && !campX && !hitX?.car && chasing && z.bashCooldown <= 0) {
        const bash = this.findBashableBlock(nextX, pos.y, pos.z, z.onGround);
        if (bash) this.tryBashBlock(bash.bx, bash.by, bash.bz, z);
      }

      // Move Z
      const nextZ = pos.z + totalVZ * dt;
      const hitZ = this.collidesAt(pos.x, pos.y, nextZ);
      const campZ = isCampSafe({ x: pos.x, y: pos.y, z: nextZ }, this.world.generatorVersion, 0.6);
      if (!hitZ && !campZ) {
        pos.z = nextZ;
      } else if (!knocked && !campZ && z.onGround && !this.collidesAt(pos.x, pos.y + 1.05, nextZ)) {
        pos.z = nextZ;
        pos.y += 1.02;
        z.onGround = false;
      } else if (!knocked && !campZ && !hitZ?.car && chasing && z.bashCooldown <= 0) {
        const bash = this.findBashableBlock(pos.x, pos.y, nextZ, z.onGround);
        if (bash) this.tryBashBlock(bash.bx, bash.by, bash.bz, z);
      }
      const moved = Math.hypot(pos.x - oldX, pos.z - oldZ);
      const wanted = Math.hypot(moveX, moveZ) * dt;
      if (!knocked) {
        z.blockedTime = wanted > 0 && moved < wanted * 0.35
          ? Math.min(2, z.blockedTime + dt)
          : Math.max(0, z.blockedTime - dt * 2);
      }

      // Move Y (gravity — clean top-of-block landing with ZERO vertical jitter!)
      const nextY = pos.y + z.vel.y * dt;
      const hitY = this.collidesAt(pos.x, nextY, pos.z, z.vel.y <= 0 ? -0.001 : 0.05);
      if (!hitY) {
        pos.y = nextY;
        z.onGround = false;
      } else {
        if (z.vel.y <= 0) {
          pos.y = (hitY.top ?? (hitY.by + 1)) + .001;
          z.onGround = true;
        }
        z.vel.y = 0;
      }

      // Limb walk animation
      if (!knocked) {
        z.walkPhase = (z.walkPhase + moved * 3.1) % (Math.PI * 4);
        const targetWalkWeight = dt > 0 ? Math.min(1, moved / (dt * z.speed)) : 0;
        z.walkWeight = THREE.MathUtils.damp(z.walkWeight, targetWalkWeight, 12, dt);
        const swing = Math.sin(z.walkPhase) * 0.65 * z.walkWeight;
        z.leftLeg.rotation.x = swing;
        z.rightLeg.rotation.x = -swing;
        const reach = Math.sin(z.attackMotion * Math.PI) * 0.85;
        const posture = z.isRunner ? -0.86 : z.isBrute ? -0.56 : -0.70;
        z.leftArm.rotation.x = posture + swing * 0.38 - reach;
        z.rightArm.rotation.x = posture - swing * 0.35 - reach * 0.84;
        z.leftForearm.rotation.x = -0.28 - reach * 0.2;
        z.rightForearm.rotation.x = -0.36 - reach * 0.3;
        z.head.rotation.z = Math.sin(z.walkPhase * 0.5) * 0.06 * z.walkWeight;
      }

      // Keep HP bar facing the player cleanly
      if (z.hpBarGroup.visible) {
        z.hpBarGroup.rotation.y = Math.atan2(dx, dz) - z.group.rotation.y;
      }

      if (dist < 10) nearbyThreatCount++;

      // Melee attack on player
      if (!knocked && !safePlayer && dist < (z.isBrute ? 1.75 : 1.55) && Math.abs(dy) < 1.9 && z.attackCooldown <= 0) {
        if (this.hasClearSight(pos, playerPos)) {
          z.attackCooldown = z.isBrute ? 1.35 : z.isRunner ? 0.85 : 1.15;
          z.attackMotion = 1;
          this.rememberTarget(z, playerPos, 8);
          onPlayerHit?.(z.damage, z);
        }
      }
    }
    return nearbyThreatCount;
  }

  tryBashBlock(bx, by, bz, zombie) {
    if (isCampSafe({ x: bx, y: by, z: bz }, this.world.generatorVersion)) return;
    const b = this.world.getBlock(bx, by, bz);
    const info = BLOCK_INFO[b];
    if (bashableBlock(b)) {
      zombie.bashCooldown = zombie.isBrute ? 0.85 : 1.25;
      zombie.attackMotion = 1;
      const key = this.world.damageKey(bx, by, bz);
      const hits = (this.world.blockDamage.get(key) || 0) + 1;
      const maxHits = info?.zombieHits ? info.zombieHits + (this.carpentryLevel || 0) * 2 : (info?.isWindow ? 1 : 4);
      sound.mineHit();
      this.particles.burst(new THREE.Vector3(bx + 0.5, by + 0.5, bz + 0.5), 0x8b6238, 5, 2.2);
      if (hits >= maxHits) {
        if (info?.isDoor) this.world.breakDoorPair(bx, by, bz);
        else this.world.setBlock(bx, by, bz, BLOCK.AIR);
        sound.blockBreak();
      } else {
        this.world.blockDamage.set(key, hits);
      }
    }
  }
}
