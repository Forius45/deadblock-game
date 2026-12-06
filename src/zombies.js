import * as THREE from 'three';
import { BLOCK, BLOCK_INFO } from './constants.js';
import { createZombieTextures } from './textures.js';
import { sound } from './audio.js';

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

    this.walkerTex = createZombieTextures('walker');
    this.runnerTex = createZombieTextures('runner');
    this.bruteTex = createZombieTextures('brute');

    // Exact Minecraft Steve/Zombie proportions with clean non-overlapping joints (ZERO Z-fighting!)
    this.headGeo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
    this.bodyGeo = new THREE.BoxGeometry(0.48, 0.68, 0.24);
    this.armGeo = new THREE.BoxGeometry(0.21, 0.68, 0.21);
    this.armGeo.translate(0, -0.30, 0);
    this.legGeo = new THREE.BoxGeometry(0.22, 0.68, 0.22);
    this.legGeo.translate(0, -0.34, 0);
    this.helmetGeo = new THREE.BoxGeometry(0.56, 0.22, 0.56);
    this.shoulderGeo = new THREE.BoxGeometry(0.27, 0.20, 0.27);
    this.armorMat = new THREE.MeshLambertMaterial({ color: 0x333942 });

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

  spawnZombie(x, z, variant = 'walker') {
    // Support legacy boolean param too
    if (variant === true) variant = 'runner';
    if (variant === false) variant = 'walker';
    const isRunner = variant === 'runner';
    const isBrute = variant === 'brute';

    const y = this.world.getSurfaceY(x, z);
    if (y >= 24) return null;

    const group = new THREE.Group();
    const mats = this.makeMaterials(variant);

    // Clean non-overlapping joint coordinates + receiveShadow=false prevents shadow-acne flickering!
    const head = new THREE.Mesh(this.headGeo, mats.headMats);
    head.position.set(0, 1.65, 0);
    head.castShadow = true;
    head.receiveShadow = false;
    group.add(head);

    const body = new THREE.Mesh(this.bodyGeo, mats.bodyMat);
    body.position.set(0, 1.05, 0);
    body.castShadow = true;
    body.receiveShadow = false;
    group.add(body);

    const leftArm = new THREE.Mesh(this.armGeo, mats.skinMat);
    leftArm.position.set(-0.365, 1.32, 0);
    leftArm.rotation.x = -Math.PI * 0.45;
    leftArm.castShadow = true;
    leftArm.receiveShadow = false;
    group.add(leftArm);

    const rightArm = new THREE.Mesh(this.armGeo, mats.skinMat);
    rightArm.position.set(0.365, 1.32, 0);
    rightArm.rotation.x = -Math.PI * 0.45;
    rightArm.castShadow = true;
    rightArm.receiveShadow = false;
    group.add(rightArm);

    const leftLeg = new THREE.Mesh(this.legGeo, mats.legMat);
    leftLeg.position.set(-0.125, 0.69, 0);
    leftLeg.castShadow = true;
    leftLeg.receiveShadow = false;
    group.add(leftLeg);

    const rightLeg = new THREE.Mesh(this.legGeo, mats.legMat);
    rightLeg.position.set(0.125, 0.69, 0);
    rightLeg.castShadow = true;
    rightLeg.receiveShadow = false;
    group.add(rightLeg);

    // 3D extruded Minecraft armor pieces on Brute zombie (cleanly offset, zero Z-fighting!)
    if (isBrute) {
      const helmet = new THREE.Mesh(this.helmetGeo, this.armorMat);
      helmet.position.set(0, 1.82, 0);
      helmet.castShadow = true;
      helmet.receiveShadow = false;
      group.add(helmet);

      const padL = new THREE.Mesh(this.shoulderGeo, this.armorMat);
      padL.position.set(-0.37, 1.36, 0);
      padL.castShadow = true;
      padL.receiveShadow = false;
      group.add(padL);

      const padR = new THREE.Mesh(this.shoulderGeo, this.armorMat);
      padR.position.set(0.37, 1.36, 0);
      padR.castShadow = true;
      padR.receiveShadow = false;
      group.add(padR);
    }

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
    hpFill.position.z = 0.005;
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
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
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
      bashCooldown: 0,
      groanTimer: 2 + Math.random() * 8,
      hitFlash: 0,
      knockdownTimer: 0,
      alertTimer: 0,
      walkPhase: Math.random() * Math.PI * 2,
    };

    this.zombies.push(zombie);
    return zombie;
  }

  alertNear(pos, radius = 42) {
    for (const z of this.zombies) {
      if (z.group.position.distanceTo(pos) <= radius) {
        z.alertTimer = 14;
      }
    }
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
      const p = z.group.position;
      const dx = p.x - playerPos.x;
      const dz = p.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.7 || Math.abs(p.y - playerPos.y) > 2.0) continue;
      const dot = (dx / Math.max(0.01, dist)) * nx + (dz / Math.max(0.01, dist)) * nz;
      if (dot > 0.25) {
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
    let bestT = maxDist;

    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : Infinity;
    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : Infinity;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : Infinity;

    for (const z of this.zombies) {
      const p = z.group.position;
      const knocked = z.knockdownTimer > 0;
      const r = knocked ? 0.85 : z.isBrute ? 0.62 : 0.54;
      const topH = knocked ? 0.72 : z.isBrute ? 2.32 : 1.96;
      const headH = z.isBrute ? 1.58 : 1.32;

      const minX = p.x - r;
      const maxX = p.x + r;
      const minY = p.y - 0.05;
      const maxY = p.y + topH;
      const minZ = p.z - r;
      const maxZ = p.z + r;

      const tx1 = (minX - origin.x) * invX;
      const tx2 = (maxX - origin.x) * invX;
      let tmin = Math.min(tx1, tx2);
      let tmax = Math.max(tx1, tx2);

      const ty1 = (minY - origin.y) * invY;
      const ty2 = (maxY - origin.y) * invY;
      tmin = Math.max(tmin, Math.min(ty1, ty2));
      tmax = Math.min(tmax, Math.max(ty1, ty2));

      const tz1 = (minZ - origin.z) * invZ;
      const tz2 = (maxZ - origin.z) * invZ;
      tmin = Math.max(tmin, Math.min(tz1, tz2));
      tmax = Math.min(tmax, Math.max(tz1, tz2));

      if (tmax < 0.02 || tmin > tmax) continue;
      const t = tmin >= 0.02 ? tmin : tmax;
      if (t < 0.02 || t > bestT) continue;

      const hitY = origin.y + dir.y * t;
      bestT = t;
      best = {
        zombie: z,
        dist: t,
        headshot: knocked || hitY >= p.y + headH,
        point: new THREE.Vector3(
          origin.x + dir.x * t,
          hitY,
          origin.z + dir.z * t
        ),
      };
    }
    return best;
  }

  damageZombie(zombie, amount, hitPoint, knockDir, onKill) {
    // Project Zomboid Stomp / Grounded Finisher bonus (2.5x damage on knocked-down zombies!)
    const finalAmt = zombie.knockdownTimer > 0 ? Math.round(amount * 2.5) : amount;
    zombie.hp -= finalAmt;
    zombie.hitFlash = 0.16;
    zombie.alertTimer = 18;
    // Update floating 3D HP bar
    if (zombie.hp > 0) {
      zombie.hpBarGroup.visible = true;
      const ratio = Math.max(0.02, zombie.hp / zombie.maxHp);
      zombie.hpFill.scale.x = ratio;
      zombie.hpFill.position.x = -(1 - ratio) * 0.36;
    }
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
  }

  collidesAt(x, y, z) {
    const hw = 0.34;
    const minX = Math.floor(x - hw);
    const maxX = Math.floor(x + hw);
    const minY = Math.floor(y + 0.05);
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

  update(dt, playerPos, isNight, dayNum, onPlayerHit, isCrouching = false, stealthSkillFactor = 1.0) {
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
        this.spawnZombie(sx, sz, variant);
        break;
      }
    }

    // 2. Update each zombie (Project Zomboid stealth crouch + Sneaking skill reduces detection!)
    const baseAggro = (isNight ? 36 : 22) * stealthSkillFactor;
    const aggroDist = isCrouching ? baseAggro * 0.48 : baseAggro;
    let nearbyThreatCount = 0;

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const pos = z.group.position;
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
      if (z.bashCooldown > 0) z.bashCooldown -= dt;
      if (z.alertTimer > 0) z.alertTimer -= dt;

      // Hit flash red tint
      if (z.hitFlash > 0) {
        z.hitFlash -= dt;
        const c = z.hitFlash > 0 ? 0xff4444 : 0xffffff;
        z.mats.skinMat.color.setHex(c);
        z.mats.faceMat.color.setHex(c);
        z.mats.bodyMat.color.setHex(c);
      }

      // Groans when nearby
      z.groanTimer -= dt;
      if (z.groanTimer <= 0) {
        z.groanTimer = 6 + Math.random() * 9;
        if (dist < 18) sound.zombieGroan();
      }

      // Knocked down on ground (Project Zomboid knockdown state!)
      if (z.knockdownTimer > 0) {
        z.knockdownTimer -= dt;
        z.group.rotation.x = -Math.PI * 0.48;
        z.vel.x *= Math.max(0, 1 - dt * 7);
        z.vel.z *= Math.max(0, 1 - dt * 7);
        if (z.hpBarGroup.visible) {
          z.hpBarGroup.rotation.y = Math.atan2(dx, dz) - z.group.rotation.y;
        }
        continue;
      } else if (z.group.rotation.x !== 0) {
        z.group.rotation.x = 0;
      }

      const chasing = dist < aggroDist || z.alertTimer > 0;
      let moveX = 0;
      let moveZ = 0;

      if (chasing && dist > 0.85) {
        const spd = z.speed * (isNight ? 1.12 : 1.0);
        moveX = (dx / dist) * spd;
        moveZ = (dz / dist) * spd;
        z.group.rotation.y = Math.atan2(dx, dz);
      } else if (!chasing) {
        z.wanderTimer -= dt;
        if (z.wanderTimer <= 0) {
          z.wanderTimer = 2 + Math.random() * 4;
          z.wanderAngle = Math.random() * Math.PI * 2;
        }
        moveX = Math.sin(z.wanderAngle) * z.speed * 0.35;
        moveZ = Math.cos(z.wanderAngle) * z.speed * 0.35;
        z.group.rotation.y = z.wanderAngle;
      }

      // Blend knockback velocity
      z.vel.x *= Math.max(0, 1 - dt * 6);
      z.vel.z *= Math.max(0, 1 - dt * 6);
      z.vel.y -= 22 * dt;

      // Solid Zombie-to-Zombie separation so zombies NEVER merge inside each other!
      let sepX = 0;
      let sepZ = 0;
      for (let j = 0; j < this.zombies.length; j++) {
        if (j === i) continue;
        const other = this.zombies[j];
        const op = other.group.position;
        if (Math.abs(op.y - pos.y) > 1.5) continue;
        const sdx = pos.x - op.x;
        const sdz = pos.z - op.z;
        const minDist = (z.isBrute || other.isBrute) ? 1.02 : 0.84;
        const d2 = sdx * sdx + sdz * sdz;
        if (d2 < minDist * minDist) {
          const d = Math.sqrt(d2);
          const nx = d > 0.001 ? sdx / d : Math.cos(i * 1.7 + j);
          const nz = d > 0.001 ? sdz / d : Math.sin(i * 1.7 + j);
          const push = (minDist - d) * 6.5;
          sepX += nx * push;
          sepZ += nz * push;
        }
      }

      const totalVX = moveX + z.vel.x + sepX;
      const totalVZ = moveZ + z.vel.z + sepZ;

      // Move X with 1-block auto step-up or barricade bashing
      const nextX = pos.x + totalVX * dt;
      const hitX = this.collidesAt(nextX, pos.y, pos.z);
      if (!hitX) {
        pos.x = nextX;
      } else if (z.onGround && !this.collidesAt(nextX, pos.y + 1.05, pos.z)) {
        pos.x = nextX;
        pos.y += 1.02;
      } else if (chasing && z.bashCooldown <= 0) {
        this.tryBashBlock(hitX.bx, hitX.by, hitX.bz, z);
      }

      // Move Z
      const nextZ = pos.z + totalVZ * dt;
      const hitZ = this.collidesAt(pos.x, pos.y, nextZ);
      if (!hitZ) {
        pos.z = nextZ;
      } else if (z.onGround && !this.collidesAt(pos.x, pos.y + 1.05, nextZ)) {
        pos.z = nextZ;
        pos.y += 1.02;
      } else if (chasing && z.bashCooldown <= 0) {
        this.tryBashBlock(hitZ.bx, hitZ.by, hitZ.bz, z);
      }

      // Move Y (gravity — clean top-of-block landing with ZERO vertical jitter!)
      const nextY = pos.y + z.vel.y * dt;
      const hitY = this.collidesAt(pos.x, nextY, pos.z);
      if (!hitY) {
        pos.y = nextY;
        z.onGround = false;
      } else {
        if (z.vel.y <= 0) {
          pos.y = hitY.by + 1.001;
          z.onGround = true;
        }
        z.vel.y = 0;
      }

      // Limb walk animation
      const horizSpd = Math.hypot(moveX, moveZ);
      z.walkPhase += dt * (horizSpd * 3.1);
      const swing = Math.sin(z.walkPhase) * 0.65;
      z.leftLeg.rotation.x = swing;
      z.rightLeg.rotation.x = -swing;
      z.leftArm.rotation.x = -Math.PI * 0.45 + Math.sin(z.walkPhase * 0.7) * 0.14;
      z.rightArm.rotation.x = -Math.PI * 0.45 - Math.sin(z.walkPhase * 0.7) * 0.14;

      // Keep HP bar facing the player cleanly
      if (z.hpBarGroup.visible) {
        z.hpBarGroup.rotation.y = Math.atan2(dx, dz) - z.group.rotation.y;
      }

      if (dist < 10) nearbyThreatCount++;

      // Melee attack on player
      if (dist < (z.isBrute ? 1.75 : 1.55) && Math.abs(dy) < 1.9 && z.attackCooldown <= 0) {
        z.attackCooldown = z.isBrute ? 1.35 : z.isRunner ? 0.85 : 1.15;
        if (onPlayerHit) onPlayerHit(z.damage, z);
      }
    }
    return nearbyThreatCount;
  }

  tryBashBlock(bx, by, bz, zombie) {
    const b = this.world.getBlock(bx, by, bz);
    const info = BLOCK_INFO[b];
    // Zombies can break player defenses (planks, barricades, 2-tall doors, glass)
    if (
      b === BLOCK.BARRICADE ||
      b === BLOCK.PLANKS ||
      b === BLOCK.DOOR_CLOSED ||
      b === BLOCK.DOOR_TOP_CLOSED ||
      b === BLOCK.GLASS
    ) {
      zombie.bashCooldown = 1.25;
      const key = `${bx},${by},${bz}`;
      const hits = (this.world.blockDamage.get(key) || 0) + 1;
      const maxHits = info?.zombieHits || (b === BLOCK.GLASS ? 1 : 4);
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
