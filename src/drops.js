import * as THREE from 'three';
import { BLOCK_INFO, ITEMS } from './constants.js';
import { ATLAS_TILES, TILE_PX } from './textures.js';
import { sound } from './audio.js';

const MAX_DROPS = 90;
const DROP_LIFETIME = 180; // seconds
const PICKUP_DELAY = 0.22;
const PICKUP_RADIUS = 2.8;
const MANUAL_PICKUP_RADIUS = 3.4;
const COLLECT_RADIUS = 0.92;
const DROP_MARGIN = 0.16;

export class DropManager {
  constructor(scene, world, atlasCanvas, itemIcons, itemModels = null) {
    this.scene = scene;
    this.world = world;
    this.atlasCanvas = atlasCanvas;
    this.itemIcons = itemIcons;
    this.itemModels = itemModels;
    this.drops = [];

    // Shared geometries (tiny GPU footprint)
    this.blockGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    this.itemGeo = new THREE.BoxGeometry(0.30, 0.30, 0.06);

    // Cached materials per itemId so drops never leak GPU memory
    this.matCache = new Map();
    this.onRoomDropPickup = null;
  }

  getMaterialForItem(itemId) {
    if (this.matCache.has(itemId)) return this.matCache.get(itemId);

    const def = ITEMS[itemId];
    let mat;

    if (def && def.type === 'block' && def.blockId && BLOCK_INFO[def.blockId]) {
      const info = BLOCK_INFO[def.blockId];
      const makeFaceMat = (tileIdx) => {
        const c = document.createElement('canvas');
        c.width = TILE_PX;
        c.height = TILE_PX;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const tx = (tileIdx % ATLAS_TILES) * TILE_PX;
        const ty = Math.floor(tileIdx / ATLAS_TILES) * TILE_PX;
        ctx.drawImage(this.atlasCanvas, tx, ty, TILE_PX, TILE_PX, 0, 0, TILE_PX, TILE_PX);
        const tex = new THREE.CanvasTexture(c);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.4 });
      };

      const sideTile = info.tile?.side ?? info.tile?.all ?? 0;
      const topTile = info.tile?.top ?? sideTile;
      const botTile = info.tile?.bottom ?? sideTile;

      if (sideTile === topTile && sideTile === botTile) {
        mat = makeFaceMat(sideTile);
      } else {
        const sideM = makeFaceMat(sideTile);
        const topM = makeFaceMat(topTile);
        const botM = makeFaceMat(botTile);
        mat = [sideM, sideM, topM, botM, sideM, sideM];
      }
    } else {
      // Non-block item: crisp 64x64 floating pixel icon card
      const imgSrc = this.itemIcons[itemId];
      const tex = new THREE.TextureLoader().load(imgSrc || '');
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      const sideEdge = new THREE.MeshLambertMaterial({ color: 0x2b2620 });
      const frontMat = new THREE.MeshLambertMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.35,
      });
      mat = [sideEdge, sideEdge, sideEdge, sideEdge, frontMat, frontMat];
    }

    this.matCache.set(itemId, mat);
    return mat;
  }

  spawn(itemId, count, x, y, z, { notify = false, throwDirection = null, ammo = 0, roomDropId = null } = {}) {
    if (!ITEMS[itemId] || count <= 0) return;

    // Merge into an existing nearby drop of the same item (just like Minecraft!)
    const maxStack = ITEMS[itemId].stack || 64;
    if (maxStack > 1 && !throwDirection && !roomDropId) {
      for (const d of this.drops) {
        if (d.itemId === itemId && !d.waitForDistance && !d.roomDropId && d.count + count <= maxStack) {
          const distSq = (d.pos.x - x) ** 2 + (d.pos.y - y) ** 2 + (d.pos.z - z) ** 2;
          if (distSq < 1.6 * 1.6) {
            d.count += count;
            d.life = DROP_LIFETIME;
            d.notify = d.notify || notify;
            return;
          }
        }
      }
    }

    const angle = Math.random() * Math.PI * 2;
    const speed = 0.65 + Math.random() * 0.85;
    const vel = throwDirection
      ? new THREE.Vector3(throwDirection.x * 5.2, Math.max(1.6, throwDirection.y * 3.8 + 2.0), throwDirection.z * 5.2)
      : roomDropId
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(Math.cos(angle) * speed, 2.9 + Math.random() * 1.1, Math.sin(angle) * speed);
    this.addDrop({
      itemId,
      count,
      pos: new THREE.Vector3(x, y, z),
      vel,
      notify,
      ammo,
      waitForDistance: Boolean(throwDirection),
      roomDropId,
    });
  }

  isEmbeddedSolid(pos, bx, by, bz) {
    if (!this.world.isSolid(bx, by, bz)) return false;
    const info = BLOCK_INFO[this.world.getBlock(bx, by, bz)];
    if (info?.isBed && pos.y >= by + 0.56) return false;
    return true;
  }

  rescueFromSolid(pos) {
    const bx = Math.floor(pos.x);
    const by = Math.floor(pos.y);
    const bz = Math.floor(pos.z);
    if (!this.isEmbeddedSolid(pos, bx, by, bz)) return;
    const candidates = [
      [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
      [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1], [0, -1, 0],
    ];
    const free = candidates
      .filter(([dx, dy, dz]) => !this.world.isSolid(bx + dx, by + dy, bz + dz))
      .sort((a, b) => {
        const distSq = ([dx, dy, dz]) => (bx + dx + 0.5 - pos.x) ** 2 + (by + dy + 0.5 - pos.y) ** 2 + (bz + dz + 0.5 - pos.z) ** 2;
        return distSq(a) - distSq(b);
      })[0];
    if (free) {
      pos.set(bx + free[0] + 0.5, by + free[1] + 0.25, bz + free[2] + 0.5);
    } else {
      pos.y = by + 1 + DROP_MARGIN;
    }
  }

  keepClearOfWalls(pos) {
    const bx = Math.floor(pos.x);
    const by = Math.floor(pos.y);
    const bz = Math.floor(pos.z);
    if (this.isEmbeddedSolid(pos, bx, by, bz)) {
      this.rescueFromSolid(pos);
      return;
    }
    if (pos.x - bx < DROP_MARGIN && this.isEmbeddedSolid(pos, bx - 1, by, bz)) pos.x = bx + DROP_MARGIN;
    else if (bx + 1 - pos.x < DROP_MARGIN && this.isEmbeddedSolid(pos, bx + 1, by, bz)) pos.x = bx + 1 - DROP_MARGIN;
    if (pos.z - bz < DROP_MARGIN && this.isEmbeddedSolid(pos, bx, by, bz - 1)) pos.z = bz + DROP_MARGIN;
    else if (bz + 1 - pos.z < DROP_MARGIN && this.isEmbeddedSolid(pos, bx, by, bz + 1)) pos.z = bz + 1 - DROP_MARGIN;
  }

  hasClearLine(dropPos, targetPos, dist) {
    if (dist <= 0.05) return true;
    const origin = new THREE.Vector3(dropPos.x, dropPos.y + 0.04, dropPos.z);
    if (this.world.isSolid(Math.floor(origin.x), Math.floor(origin.y), Math.floor(origin.z))) {
      origin.copy(dropPos);
    }
    const dir = new THREE.Vector3(targetPos.x - origin.x, targetPos.y - origin.y, targetPos.z - origin.z);
    const len = dir.length();
    if (len <= 0.05) return true;
    dir.divideScalar(len);
    const hit = this.world.raycast(origin, dir, Math.max(0.01, len - 0.05), true);
    if (!hit) return true;
    // Allow picking up drops resting on a stair step or bed top when unobstructed horizontally
    const info = BLOCK_INFO[hit.blockId];
    if ((info?.stair || info?.isBed) && hit.dist < 0.35) {
      const lifted = origin.clone().add(new THREE.Vector3(0, 0.35, 0));
      if (!this.world.isSolid(Math.floor(lifted.x), Math.floor(lifted.y), Math.floor(lifted.z))) {
        const dir2 = targetPos.clone().sub(lifted);
        const len2 = dir2.length();
        if (len2 <= 0.05) return true;
        return !this.world.raycast(lifted, dir2.divideScalar(len2), Math.max(0.01, len2 - 0.05), true);
      }
    }
    return false;
  }

  addDrop({ itemId, count, pos, vel, age = 0, life = DROP_LIFETIME, notify = false, ammo = 0, waitForDistance = false, roomDropId = null }) {
    if (this.drops.length >= MAX_DROPS) {
      const oldest = this.drops.shift();
      this.scene.remove(oldest.mesh);
    }

    const def = ITEMS[itemId];
    const isBlock = def.type === 'block' && def.blockId;
    const mesh = this.itemModels?.createDropMesh(def) ||
      new THREE.Mesh(isBlock ? this.blockGeo : this.itemGeo, this.getMaterialForItem(itemId));

    // A mined wall, low ceiling or a loaded save can leave loot inside a voxel.
    this.rescueFromSolid(pos);
    this.keepClearOfWalls(pos);
    mesh.position.copy(pos);
    this.scene.add(mesh);

    this.drops.push({
      itemId,
      count,
      mesh,
      pos,
      vel,
      age,
      life,
      ammo,
      waitForDistance,
      roomDropId,
      bobSeed: Math.random() * Math.PI * 2,
      onGround: false,
      notify,
    });
  }

  findRoomDrop(roomDropId) {
    return this.drops.find((d) => d.roomDropId === roomDropId) || null;
  }

  removeRoomDrop(roomDropId) {
    const idx = this.drops.findIndex((d) => d.roomDropId === roomDropId);
    if (idx === -1) return false;
    this.scene.remove(this.drops[idx].mesh);
    this.drops.splice(idx, 1);
    return true;
  }

  getNearestHint(playerPos, inventory, allowPickup = true) {
    if (!allowPickup || !this.drops.length) return null;
    const target = new THREE.Vector3(playerPos.x, playerPos.y + 0.9, playerPos.z);
    let best = null;
    let bestDist = MANUAL_PICKUP_RADIUS;
    for (const d of this.drops) {
      const dist = d.pos.distanceTo(target);
      if (dist >= bestDist) continue;
      if (!this.hasClearLine(d.pos, target, dist)) continue;
      bestDist = dist;
      best = {
        itemId: d.itemId,
        count: d.count,
        full: !inventory.hasRoomFor(d.itemId),
        waiting: d.waitForDistance,
      };
    }
    return best;
  }

  update(dt, playerPos, inventory, onPickedUp, manual = false, allowPickup = true) {
    let pickedUp = false;
    let claimed = false;
    const target = new THREE.Vector3(playerPos.x, playerPos.y + 0.9, playerPos.z);
    const radius = manual ? MANUAL_PICKUP_RADIUS : PICKUP_RADIUS;

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      d.life -= dt;

      // Ensure drops never remain embedded inside a newly placed or grazed solid block
      this.keepClearOfWalls(d.pos);

      // Despawn expired or super far drops
      const dxP = target.x - d.pos.x;
      const dyP = target.y - d.pos.y;
      const dzP = target.z - d.pos.z;
      const distSqP = dxP * dxP + dyP * dyP + dzP * dzP;

      if (d.life <= 0 || distSqP > 75 * 75) {
        this.scene.remove(d.mesh);
        this.drops.splice(i, 1);
        continue;
      }

      const dist = Math.sqrt(distSqP);
      let pullDirection = null;
      if (d.waitForDistance && (dist >= PICKUP_RADIUS || d.age >= 2)) d.waitForDistance = false;
      if (allowPickup && (manual || (!d.waitForDistance && d.age > PICKUP_DELAY)) &&
          dist < radius && inventory.hasRoomFor(d.itemId)) {
        if (this.hasClearLine(d.pos, target, dist)) {
          pullDirection = dist > 0.001 ? new THREE.Vector3(dxP / dist, dyP / dist, dzP / dist) : new THREE.Vector3(0, 1, 0);
        }
      }
      if (pullDirection) {
        if (manual || dist < COLLECT_RADIUS) {
          if (d.roomDropId) {
            const count = Math.min(d.count, inventory.remainingCapacity(d.itemId));
            if (count > 0 && this.onRoomDropPickup) {
              claimed = true;
              this.onRoomDropPickup(d.roomDropId, count, (granted) => {
                const picked = inventory.addItem(granted.itemId, granted.count, granted.ammo);
                if (picked > 0) {
                  sound.pickup();
                  onPickedUp?.(granted.itemId, picked, d.notify);
                }
                // Space may have been used by another pickup while the request was in flight.
                if (picked < granted.count) {
                  this.spawn(granted.itemId, granted.count - picked, d.pos.x, d.pos.y, d.pos.z, {
                    ammo: granted.ammo, notify: d.notify, throwDirection: new THREE.Vector3(),
                  });
                }
              });
            }
            continue;
          }
          const picked = inventory.addItem(d.itemId, d.count, d.ammo);
          if (picked > 0) {
            pickedUp = true;
            d.count -= picked;
            sound.pickup();
            onPickedUp?.(d.itemId, picked, d.notify);
          }
          if (d.count === 0) {
            this.scene.remove(d.mesh);
            this.drops.splice(i, 1);
            continue;
          }
        } else {
          const step = Math.min(dist, 12.0 * dt);
          const nx = d.pos.x + pullDirection.x * step;
          const ny = d.pos.y + pullDirection.y * step;
          const nz = d.pos.z + pullDirection.z * step;
          if (!this.world.isSolid(Math.floor(nx), Math.floor(d.pos.y), Math.floor(d.pos.z))) d.pos.x = nx;
          if (!this.world.isSolid(Math.floor(d.pos.x), Math.floor(ny), Math.floor(d.pos.z))) d.pos.y = ny;
          if (!this.world.isSolid(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(nz))) d.pos.z = nz;
          d.onGround = false;
        }
      } else {
        // Gravity & block collision physics with wall margin (frame-rate independent)
        d.vel.y -= 16 * dt;
        const dropDrag = Math.exp(-dt * 4.8);
        d.vel.x *= dropDrag;
        d.vel.z *= dropDrag;

        const nx = d.pos.x + d.vel.x * dt;
        const probeX = nx + Math.sign(d.vel.x) * DROP_MARGIN;
        if (!this.world.isSolid(Math.floor(probeX), Math.floor(d.pos.y), Math.floor(d.pos.z))) {
          d.pos.x = nx;
        } else {
          d.vel.x *= -0.3;
        }

        const nz = d.pos.z + d.vel.z * dt;
        const probeZ = nz + Math.sign(d.vel.z) * DROP_MARGIN;
        if (!this.world.isSolid(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(probeZ))) {
          d.pos.z = nz;
        } else {
          d.vel.z *= -0.3;
        }

        const ny = d.pos.y + d.vel.y * dt;
        const footBlockY = Math.floor(ny - DROP_MARGIN);
        if (d.vel.y > 0 && this.world.isSolid(Math.floor(d.pos.x), Math.floor(ny + DROP_MARGIN), Math.floor(d.pos.z))) {
          d.vel.y = 0;
        } else if (d.vel.y <= 0 && this.world.isSolid(Math.floor(d.pos.x), footBlockY, Math.floor(d.pos.z))) {
          const floorInfo = BLOCK_INFO[this.world.getBlock(Math.floor(d.pos.x), footBlockY, Math.floor(d.pos.z))];
          const topY = floorInfo?.isBed ? footBlockY + 0.56 : footBlockY + 1;
          d.pos.y = topY + DROP_MARGIN;
          d.vel.y = 0;
          d.onGround = true;
        } else {
          d.pos.y = ny;
          d.onGround = false;
        }
        this.keepClearOfWalls(d.pos);
      }

      // Spin & bob smoothly like Minecraft drops
      const bob = d.onGround ? Math.sin(d.age * 3.4 + d.bobSeed) * 0.08 + 0.08 : 0;
      d.mesh.position.set(d.pos.x, d.pos.y + bob, d.pos.z);
      d.mesh.rotation.y = d.age * 2.1 + d.bobSeed;
    }
    return { pickedUp, claimed };
  }

  serialize() {
    return this.drops.map((d) => ({
      id: d.itemId,
      count: d.count,
      pos: d.pos.toArray(),
      vel: d.vel.toArray(),
      age: d.age,
      life: d.life,
      ammo: d.ammo,
      notify: d.notify,
      waitForDistance: d.waitForDistance,
    }));
  }

  restore(data) {
    if (!Array.isArray(data)) return;
    const isVector = (values) => Array.isArray(values) && values.length === 3 && values.every(Number.isFinite);
    for (const drop of data.slice(-MAX_DROPS)) {
      if (!drop || !Object.hasOwn(ITEMS, drop.id) || !Number.isInteger(drop.count) || drop.count <= 0 ||
          !isVector(drop.pos) || !isVector(drop.vel) || !Number.isFinite(drop.life) || drop.life <= 0) continue;
      this.addDrop({
        itemId: drop.id,
        count: Math.min(drop.count, ITEMS[drop.id].stack),
        pos: new THREE.Vector3().fromArray(drop.pos),
        vel: new THREE.Vector3().fromArray(drop.vel),
        age: Number.isFinite(drop.age) ? drop.age : 0,
        life: Math.min(DROP_LIFETIME, drop.life),
        notify: Boolean(drop.notify),
        ammo: drop.ammo,
        waitForDistance: Boolean(drop.waitForDistance),
      });
    }
  }

  clear() {
    for (const d of this.drops) {
      this.scene.remove(d.mesh);
    }
    this.drops.length = 0;
  }
}
