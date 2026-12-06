import * as THREE from 'three';
import { createAvatar } from './player-body.js';
import { ITEMS } from './constants.js';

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
    this.transport = info.transport || { request: roomRequest };
    this.players = new Map();
    this.zombies = new Map();
    this.edits = new Map();
    this.hits = [];
    this.sequence = 0;
    this.revision = info.revision;
    this.nextSync = 0;
    this.lastSuccess = performance.now();
    this.controller = new AbortController();
    world.onBlockEdit = (x, y, z, block) => this.edits.set([x,y,z].join(','), [x,y,z,block]);
    zombieManager.networkDamage = (zombie, amount) => {
      if (zombie.roomId) this.hits.push([zombie.roomId, Math.min(150, amount)]);
    };
  }

  close(leave = true) {
    if (this.closed) return;
    this.closed = true;
    this.controller.abort();
    for (const entry of this.players.values()) this.removePlayer(entry);
    this.players.clear();
    this.zombies.clear();
    this.zombieManager.clearAll();
    this.zombieManager.networkDamage = null;
    this.world.onBlockEdit = null;
    if (leave) {
      this.transport.request('leave', { code: this.info.code, token: this.info.token }, AbortSignal.timeout(1500))
        .catch(() => {}).finally(() => this.transport.close?.());
    }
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
    for (const state of states) {
      if (Math.hypot(state.x-position.x,state.z-position.z)>47) continue;
      visible.add(state.id);
      let entry = this.zombies.get(state.id);
      if (!entry) {
        const zombie = this.zombieManager.spawnZombie(state.x,state.z,'walker',state.y);
        if (!zombie) continue;
        zombie.roomId = state.id;
        entry = { zombie, state, phase: 0 };
        this.zombies.set(state.id, entry);
      }
      entry.state = state;
      entry.zombie.hp = state.hp;
      entry.zombie.hpBarGroup.visible = state.hp < 100;
      entry.zombie.hpFill.scale.x = Math.max(.02,state.hp / 100);
    }
    for (const [id, entry] of this.zombies) if (!visible.has(id)) {
      this.zombieManager.removeZombie(entry.zombie);
      this.zombies.delete(id);
    }
  }

  update(dt, state) {
    if (this.controller.signal.aborted) return;
    const position = new THREE.Vector3();
    const alpha = 1 - Math.exp(-dt * 16);
    for (const entry of this.players.values()) {
      const s = entry.state, a = entry.avatar;
      position.set(s.x, s.y, s.z);
      a.position.lerp(position, alpha);
      a.visible = Math.hypot(a.position.x - state.x, a.position.y - state.y, a.position.z - state.z) > 0.35;
      a.rotation.y += Math.atan2(Math.sin(s.yaw - a.rotation.y), Math.cos(s.yaw - a.rotation.y)) * alpha;
      a.scale.y = s.driving ? 0.90 : s.crouch ? 0.78 : 1;
      entry.phase += s.moving && !s.driving ? dt * 10 : 0;
      a.pose(s.moving && !s.driving ? entry.phase : 0, Boolean(s.driving), 0);
    }
    for (const entry of this.zombies.values()) {
      const s = entry.state, z = entry.zombie;
      position.set(s.x, s.y, s.z);
      z.group.position.lerp(position, alpha);
      z.group.rotation.y += Math.atan2(Math.sin(s.yaw - z.group.rotation.y), Math.cos(s.yaw - z.group.rotation.y)) * alpha;
      const moving = z.group.position.distanceToSquared(position) > 0.0009;
      entry.phase += moving ? dt * 8 : 0;
      const swing = moving ? Math.sin(entry.phase) * 0.5 : 0;
      z.leftLeg.rotation.x = swing;
      z.rightLeg.rotation.x = -swing;
    }
    const now = performance.now();
    if (this.inFlight || now < this.nextSync) return;
    this.nextSync = now + 100;
    this.inFlight = true;
    this.send(state);
  }

  async send(state) {
    if (!this.pending) {
      const blocks = [...this.edits.values()].slice(0, 48);
      for (const [x, y, z] of blocks) this.edits.delete([x, y, z].join(','));
      this.pending = { sequence: ++this.sequence, blocks, hits: this.hits.splice(0, 16) };
    }
    try {
      const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(8500)]);
      const result = await this.transport.request('tick', { code: this.info.code, token: this.info.token,
        revision: this.revision, state, ...this.pending }, signal);
      if (this.controller.signal.aborted) return;
      this.lastSuccess = performance.now();
      this.pending = null;
      this.revision = result.revision;
      for (const [x, y, z, block] of result.blocks) {
        if (!this.edits.has([x, y, z].join(','))) this.world.applyRoomBlock(x, y, z, block);
      }
      this.applyPlayers(result.players);
      this.applyZombies(result.zombies, state);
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
