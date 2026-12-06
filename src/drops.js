import * as THREE from 'three';
import { BLOCK_INFO, ITEMS } from './constants.js';
import { ATLAS_TILES, TILE_PX } from './textures.js';
import { sound } from './audio.js';

const MAX_DROPS = 90;
const DROP_LIFETIME = 180; // seconds
const PICKUP_DELAY = 0.28;
const PICKUP_RADIUS = 2.6;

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

  spawn(itemId, count, x, y, z, { notify = false, throwDirection = null, ammo = 0 } = {}) {
    if (!ITEMS[itemId] || count <= 0) return;

    // Merge into an existing nearby drop of the same item (just like Minecraft!)
    const maxStack = ITEMS[itemId].stack || 64;
    if (maxStack > 1 && !throwDirection) {
      for (const d of this.drops) {
        if (d.itemId === itemId && !d.waitForDistance && d.count + count <= maxStack) {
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
    const speed = 1.1 + Math.random() * 1.3;
    const vel = throwDirection
      ? new THREE.Vector3(throwDirection.x * 5.8, Math.max(1.8, throwDirection.y * 4.2 + 2.2), throwDirection.z * 5.8)
      : new THREE.Vector3(Math.cos(angle) * speed, 3.4 + Math.random() * 1.4, Math.sin(angle) * speed);
    this.addDrop({ itemId, count, pos: new THREE.Vector3(x, y, z), vel, notify, ammo, waitForDistance: Boolean(throwDirection) });
  }

  addDrop({ itemId, count, pos, vel, age = 0, life = DROP_LIFETIME, notify = false, ammo = 0, waitForDistance = false }) {
    if (this.drops.length >= MAX_DROPS) {
      const oldest = this.drops.shift();
      this.scene.remove(oldest.mesh);
    }

    const def = ITEMS[itemId];
    const isBlock = def.type === 'block' && def.blockId;
    const mesh = this.itemModels?.createDropMesh(def) ||
      new THREE.Mesh(isBlock ? this.blockGeo : this.itemGeo, this.getMaterialForItem(itemId));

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
      bobSeed: Math.random() * Math.PI * 2,
      onGround: false,
      notify,
    });
  }

  update(dt, playerPos, inventory, onPickedUp) {
    const targetX = playerPos.x;
    const targetY = playerPos.y + 0.9;
    const targetZ = playerPos.z;

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      d.life -= dt;

      // Despawn expired or super far drops
      const dxP = targetX - d.pos.x;
      const dyP = targetY - d.pos.y;
      const dzP = targetZ - d.pos.z;
      const distSqP = dxP * dxP + dyP * dyP + dzP * dzP;

      if (d.life <= 0 || distSqP > 75 * 75) {
        this.scene.remove(d.mesh);
        this.drops.splice(i, 1);
        continue;
      }

      const dist = Math.sqrt(distSqP);
      let pullDirection = null;
      if (d.waitForDistance && dist >= PICKUP_RADIUS) d.waitForDistance = false;
      if (!d.waitForDistance && d.age > PICKUP_DELAY && dist < PICKUP_RADIUS && inventory.hasRoomFor(d.itemId)) {
        const direction = new THREE.Vector3(dxP, dyP, dzP).normalize();
        if (dist === 0 || !this.world.raycast(d.pos, direction, dist, true)) pullDirection = direction;
      }
      if (pullDirection) {
        if (dist < 0.72) {
          const picked = inventory.addItem(d.itemId, d.count, d.ammo);
          if (picked > 0) {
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
          d.pos.addScaledVector(pullDirection, Math.min(dist, 10.5 * dt));
          d.onGround = false;
        }
      } else {
        // Gravity & block collision physics
        d.vel.y -= 16 * dt;
        d.vel.x *= Math.max(0, 1 - dt * 4.5);
        d.vel.z *= Math.max(0, 1 - dt * 4.5);

        const nx = d.pos.x + d.vel.x * dt;
        if (!this.world.isSolid(Math.floor(nx), Math.floor(d.pos.y), Math.floor(d.pos.z))) {
          d.pos.x = nx;
        } else {
          d.vel.x *= -0.35;
        }

        const nz = d.pos.z + d.vel.z * dt;
        if (!this.world.isSolid(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(nz))) {
          d.pos.z = nz;
        } else {
          d.vel.z *= -0.35;
        }

        const ny = d.pos.y + d.vel.y * dt;
        const footBlockY = Math.floor(ny - 0.16);
        if (d.vel.y <= 0 && this.world.isSolid(Math.floor(d.pos.x), footBlockY, Math.floor(d.pos.z))) {
          d.pos.y = footBlockY + 1 + 0.16;
          d.vel.y = 0;
          d.onGround = true;
        } else {
          d.pos.y = ny;
          d.onGround = false;
        }
      }

      // Spin & bob smoothly like Minecraft drops
      const bob = d.onGround ? Math.sin(d.age * 3.4 + d.bobSeed) * 0.08 + 0.08 : 0;
      d.mesh.position.set(d.pos.x, d.pos.y + bob, d.pos.z);
      d.mesh.rotation.y = d.age * 2.1 + d.bobSeed;
    }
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
