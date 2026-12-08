import * as THREE from 'three';
import { createAvatar } from './player-body.js';
import { ITEMS } from './constants.js';
import { sound } from './audio.js';

export async function roomRequest(action, data, signal) {
  if (!/^https?:$/.test(location.protocol)) throw new Error('Чтобы сыграть из этого файла, используйте приглашение.');
  const response = await fetch('/api/rooms/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal,
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Этот адрес не принимает коды серверных комнат. Войдите по приглашению.');
  }
  const info = await response.json();
  if (!response.ok) {
    const error = new Error(info.error);
    error.status = response.status;
    throw error;
  }
  return info;
}

function nameTag(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 52;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(24, 20, 16, 0.80)';
  ctx.fillRect(4, 6, canvas.width - 8, 40);
  ctx.strokeStyle = 'rgba(243, 214, 157, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 6, canvas.width - 8, 40);
  ctx.fillStyle = '#f3d69d';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(name, 128, 35, 236);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true }));
  tag.scale.set(1.05, 0.22, 1);
  tag.position.y = 2.12;
  return tag;
}

export class RoomClient {
  constructor(scene, world, zombieManager, info, handlers) {
    Object.assign(this, { scene, world, zombieManager, info, handlers });
    this.fleet = handlers.fleet || null;
    this.dropManager = handlers.dropManager || null;
    this.particles = handlers.particles || null;
    this.transport = info.transport || { request: roomRequest };
    this.players = new Map();
    this.zombies = new Map();
    this.edits = new Map();
    this.dirtyVehicles = new Map();
    this.claimedDrops = new Map();
    this.hits = [];
    this.npcHits = [];
    this.npcs = info.npcs || [];
    this.supply = info.supply;
    this.supplyOrder = null;
    this.sequence = 0;
    this.revision = info.revision;
    this.deathId = info.deathId || 0;
    this.nextSync = 0;
    this.lastSuccess = performance.now();
    this.controller = new AbortController();
    this.left = false;
    world.onBlockEdit = (x, y, z, block) => this.edits.set([x,y,z].join(','), [x,y,z,block]);
    zombieManager.networkDamage = (zombie, amount) => {
      if (zombie.roomId) this.hits.push([zombie.roomId, Math.min(150, amount)]);
    };
    if (this.fleet) {
      this.fleet.onVehicleChange = (car, changes) => {
        if (!car?.id) return;
        const previous = this.dirtyVehicles.get(car.id)?.changes;
        const snapshot = this.fleet.snapshot(car, car === this.fleet.driver);
        if (previous || changes) {
          snapshot.changes = {
            panelMask: (previous?.panelMask || 0) | (changes?.panelMask || 0),
            fuelDelta: (previous?.fuelDelta || 0) + (changes?.fuelDelta || 0),
            conditionDelta: (previous?.conditionDelta || 0) + (changes?.conditionDelta || 0),
          };
        }
        this.dirtyVehicles.set(car.id, snapshot);
      };
      if (Array.isArray(info.vehicles) && info.vehicles.length) {
        this.fleet.applyNetworkVehicles(info.vehicles, this.info.id, info.spawn);
      }
    }
    if (this.dropManager) {
      this.dropManager.onRoomDropPickup = (id, count, receive) => {
        if (count > 0 && !this.claimedDrops.has(id) && !this.pending?.dropReceivers?.has(id)) {
          this.claimedDrops.set(id, { count, receive });
        }
      };
      if (Array.isArray(info.drops) && info.drops.length) {
        this.applyDrops(info.drops);
      }
    }
  }

  close(leave = true) {
    if (!this.closed) {
      this.closed = true;
      this.controller.abort();
      this.settleSupply(false);
      for (const entry of this.players.values()) this.removePlayer(entry);
      this.players.clear();
      this.zombies.clear();
      this.dirtyVehicles.clear();
      this.claimedDrops.clear();
      this.zombieManager.clearAll();
      this.zombieManager.networkDamage = null;
      this.world.onBlockEdit = null;
      if (this.fleet) this.fleet.onVehicleChange = null;
      if (this.dropManager) this.dropManager.onRoomDropPickup = null;
    }
    if (leave && !this.left) {
      this.left = true;
      this.transport.request('leave', { code: this.info.code, token: this.info.token }, AbortSignal.timeout(1500))
        .catch(() => {}).finally(() => this.transport.close?.());
    }
  }

  attackNpc(id, amount) {
    this.npcHits.push([id, Math.min(150, amount)]);
  }

  buySupply(settle) {
    if (this.closed || this.supplyOrder) return false;
    this.supplyOrder = settle;
    return true;
  }

  settleSupply(accepted) {
    const settle = this.supplyOrder;
    this.supplyOrder = null;
    settle?.(accepted);
  }

  removePlayer(entry) {
    this.scene.remove(entry.avatar);
    entry.tag.material.map.dispose();
    entry.tag.material.dispose();
  }

  applyPlayers(players) {
    const alive = new Set();
    for (const state of players) {
      if (state.id === this.info.id || !state.alive) continue;
      alive.add(state.id);
      let entry = this.players.get(state.id);
      if (!entry) {
        const avatar = createAvatar();
        const tag = nameTag(state.name);
        avatar.add(tag);
        avatar.visible = true;
        avatar.position.set(state.x,state.y,state.z);
        avatar.rotation.y = state.yaw;
        this.scene.add(avatar);
        entry = { avatar, tag, state, phase: 0 };
        this.players.set(state.id, entry);
      }
      if (entry.face !== state.face) entry.avatar.setFace(state.face);
      if (entry.backpack !== state.backpack) entry.avatar.setBackpack(state.backpack);
      if (entry.held !== state.held) entry.avatar.setHeldItem(Object.hasOwn(ITEMS,state.held) ? ITEMS[state.held] : null);
      Object.assign(entry, { state, face: state.face, backpack: state.backpack, held: state.held });
    }
    for (const [id, entry] of this.players) if (!alive.has(id)) {
      this.removePlayer(entry);
      this.players.delete(id);
    }
    this.handlers.status('Комната ' + (this.info.displayCode || this.info.code) + ' · Игроки ' + players.length + '/6');
  }

  applyZombies(states, position) {
    const visible = new Set();
    const viewPos = position?.viewPos || position;
    for (const state of states) {
      if (Math.hypot(state.x - position.x, state.z - position.z) > 47) continue;
      visible.add(state.id);
      let entry = this.zombies.get(state.id);
      if (!entry) {
        const zombie = this.zombieManager.spawnZombie(state.x, state.z, state.variant || 'walker', state.y, true);
        if (!zombie) continue;
        zombie.roomId = state.id;
        zombie.maxHp = state.maxHp || zombie.maxHp || 100;
        zombie.group.rotation.y = state.yaw;
        entry = { zombie, state, phase: 0, gait: 0, lastServerHp: state.hp };
        this.zombies.set(state.id, entry);
      }
      if (state.maxHp) entry.zombie.maxHp = state.maxHp;
      if (entry.lastServerHp !== undefined && state.hp < entry.lastServerHp) {
        entry.zombie.hitFlash = 0.16;
      }
      entry.lastServerHp = state.hp;
      entry.state = state;
      this.zombieManager.updateHpBar(entry.zombie, state.hp);
      this.zombieManager.orientHpBar(entry.zombie, viewPos);
    }
    for (const [id, entry] of this.zombies) if (!visible.has(id)) {
      this.zombieManager.removeZombie(entry.zombie);
      this.zombies.delete(id);
    }
  }

  applyDeaths(deaths, position) {
    if (!Array.isArray(deaths) || !deaths.length) return;
    for (const death of deaths) {
      if (!death || Math.hypot(death.x - position.x, death.z - position.z) > 42) continue;
      sound.zombieDeath();
      this.particles?.burst(new THREE.Vector3(death.x, death.y + 1.0, death.z), 0x5a1010, 18, 4.2);
      if (death.variant === 'brute') this.handlers.onBruteKilled?.();
    }
  }

  applyDrops(drops) {
    if (!this.dropManager || !Array.isArray(drops)) return;
    const liveIds = new Set();
    for (const d of drops) {
      if (!d || !Number.isInteger(d.id) || !Object.hasOwn(ITEMS, d.itemId) || d.count <= 0) continue;
      liveIds.add(d.id);
      const existing = this.dropManager.findRoomDrop(d.id);
      if (!existing) {
        this.dropManager.spawn(d.itemId, d.count, d.x, d.y, d.z, {
          notify: true,
          ammo: d.ammo || 0,
          roomDropId: d.id,
        });
      } else {
        existing.count = d.count;
      }
    }
    for (const drop of [...this.dropManager.drops]) {
      if (drop.roomDropId && !liveIds.has(drop.roomDropId)) {
        this.dropManager.removeRoomDrop(drop.roomDropId);
      }
    }
  }

  update(dt, state) {
    if (this.controller.signal.aborted) return;
    this.fleet?.updateRemote(dt);
    const position = new THREE.Vector3();
    const alpha = 1 - Math.exp(-dt * 16);
    const viewPos = state.viewPos || state;
    for (const entry of this.players.values()) {
      const s = entry.state, a = entry.avatar;
      const car = s.driving && s.vehicleId ? this.fleet?.live.get(s.vehicleId) : null;
      if (car) {
        a.position.set(car.x - 0.36 * Math.cos(car.yaw), car.y + 0.02, car.z + 0.36 * Math.sin(car.yaw));
        a.rotation.y = car.yaw;
      } else {
        position.set(s.x, s.y, s.z);
        a.position.lerp(position, alpha);
        a.rotation.y += Math.atan2(Math.sin(s.yaw - a.rotation.y), Math.cos(s.yaw - a.rotation.y)) * alpha;
      }
      a.visible = Math.hypot(a.position.x - state.x, a.position.y - state.y, a.position.z - state.z) > 0.35;
      a.scale.y = s.driving ? 0.90 : s.crouch ? 0.78 : 1;
      entry.phase += s.moving && !s.driving ? dt * 10 : 0;
      a.pose(s.moving && !s.driving ? entry.phase : 0, Boolean(s.driving), 0);
    }
    for (const entry of this.zombies.values()) {
      const s = entry.state, z = entry.zombie;
      position.set(s.x, s.y, s.z);
      const oldX = z.group.position.x;
      const oldZ = z.group.position.z;
      z.group.position.lerp(position, 1 - Math.exp(-dt * 11));
      z.group.rotation.y += Math.atan2(Math.sin(s.yaw - z.group.rotation.y), Math.cos(s.yaw - z.group.rotation.y)) * alpha;
      const traveled = Math.hypot(z.group.position.x - oldX, z.group.position.z - oldZ);
      entry.phase = (entry.phase + traveled * 3.1) % (Math.PI * 4);
      entry.gait = THREE.MathUtils.damp(entry.gait, Math.min(1, traveled / (dt * z.speed)), 8, dt);
      const swing = Math.sin(entry.phase) * 0.65 * entry.gait;
      z.leftLeg.rotation.x = swing;
      z.rightLeg.rotation.x = -swing;
      const posture = z.isRunner ? -0.86 : z.isBrute ? -0.56 : -0.70;
      z.leftArm.rotation.x = posture + swing * 0.35;
      z.rightArm.rotation.x = posture - swing * 0.35;
      this.zombieManager.updateHitFlash(z, dt);
      this.zombieManager.orientHpBar(z, viewPos);
    }
    const now = performance.now();
    if (this.inFlight || now < this.nextSync) return;
    this.nextSync = now + 100;
    this.inFlight = true;
    this.send(state);
  }

  async send(state) {
    const netState = { ...state };
    delete netState.viewPos;
    if (!this.pending) {
      const blocks = [...this.edits.values()].slice(0, 48);
      for (const [x, y, z] of blocks) this.edits.delete([x, y, z].join(','));
      const vehicles = [];
      const driver = this.fleet?.driver;
      if (driver) {
        const snapshot = this.fleet.snapshot(driver, true);
        const changes = this.dirtyVehicles.get(driver.id)?.changes;
        if (changes) snapshot.changes = changes;
        vehicles.push(snapshot);
        this.dirtyVehicles.delete(driver.id);
      }
      for (const [id, snap] of this.dirtyVehicles) {
        if (vehicles.length >= 8) break;
        vehicles.push(snap);
        this.dirtyVehicles.delete(id);
      }
      const dropReceivers = new Map([...this.claimedDrops].slice(0, 32));
      for (const id of dropReceivers.keys()) this.claimedDrops.delete(id);
      this.pending = {
        sequence: ++this.sequence,
        blocks,
        hits: this.hits.splice(0, 16),
        npcHits: this.npcHits.splice(0, 16),
        buySupply: Boolean(this.supplyOrder),
        vehicles,
        claimedDrops: [...dropReceivers].map(([id, claim]) => [id, claim.count]),
        dropReceivers,
      };
    } else if (this.fleet?.driver) {
      const driverSnap = this.fleet.snapshot(this.fleet.driver, true);
      const changes = this.pending.vehicles?.find(v => v.id === driverSnap.id)?.changes;
      if (changes) driverSnap.changes = changes;
      const rest = (this.pending.vehicles || []).filter(v => v.id !== driverSnap.id);
      this.pending.vehicles = [driverSnap, ...rest].slice(0, 8);
    }
    try {
      const { dropReceivers, ...pending } = this.pending;
      const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(8500)]);
      const result = await this.transport.request('tick', {
        code: this.info.code,
        token: this.info.token,
        revision: this.revision,
        deathId: this.deathId,
        state: netState,
        ...pending,
      }, signal);
      if (this.controller.signal.aborted) return;
      this.lastSuccess = performance.now();
      this.pending = null;
      this.revision = result.revision;
      if (Number.isInteger(result.deathId)) this.deathId = Math.max(this.deathId, result.deathId);
      for (const [x, y, z, block] of result.blocks) {
        if (!this.edits.has([x, y, z].join(','))) this.world.applyRoomBlock(x, y, z, block);
      }
      if (this.fleet && Array.isArray(result.vehicles)) {
        const revoked = this.fleet.applyNetworkVehicles(result.vehicles, this.info.id, state, this.dirtyVehicles);
        if (revoked) this.handlers.vehicleRevoked?.(revoked);
      }
      this.applyPlayers(result.players);
      this.npcs = result.npcs || [];
      this.supply = result.supply;
      if (pending.buySupply) this.settleSupply(result.supplyPurchased === true);
      this.applyZombies(result.zombies, state);
      this.applyDeaths(result.deaths, state);
      for (const grant of result.dropGrants || []) dropReceivers.get(grant.id)?.receive(grant);
      this.applyDrops(result.drops);
      this.handlers.update(result);
    } catch (error) {
      if (this.controller.signal.aborted) return;
      this.handlers.status('Комната ' + (this.info.displayCode || this.info.code) + ' · Восстановление связи…');
      if (error.status === 404 || performance.now() - this.lastSuccess > 35000) this.handlers.disconnect();
    } finally {
      this.inFlight = false;
    }
  }
}
