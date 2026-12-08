import * as THREE from 'three';
import { ITEMS } from './constants.js';
import { NPC_BY_ID } from './city-npcs.js';
import { createAvatar } from './player-body.js';
import { SCOUT_VIEW_DISTANCE } from './supply-run.js';

export class NpcScene {
  constructor(scene) {
    this.scene = scene;
    this.visible = new Map();
    this.models = new Map();
    this.bounds = new THREE.Box3();
    this.ray = new THREE.Ray();
    this.point = new THREE.Vector3();
  }

  clear() {
    for (const entry of this.visible.values()) entry.avatar.visible = false;
    this.visible.clear();
  }

  hide(id) {
    const entry = this.visible.get(id);
    if (!entry) return;
    entry.avatar.visible = false;
    this.visible.delete(id);
  }

  update(states, dt, observer) {
    const present = new Set();
    for (const state of states) {
      const definition = NPC_BY_ID.get(state.id);
      if (!definition) continue;
      const range = definition.role === 'scout' ? SCOUT_VIEW_DISTANCE : 49;
      if (Math.hypot(state.x - observer.x, state.z - observer.z) > range) continue;
      let entry = this.visible.get(state.id);
      if (!entry) {
        let avatar = this.models.get(state.id);
        if (!avatar) {
          avatar = createAvatar();
          avatar.setFace(definition.face);
          if (definition.role === 'bandit') avatar.setHeldItem(ITEMS.machete);
          if (definition.role === 'guard') avatar.setHeldItem(ITEMS.rifle);
          if (definition.role === 'scout') avatar.setBackpack('hiking_bag');
          if (definition.role === 'resident' && definition.offset % 3 === 1) avatar.setBackpack('school_bag');
          this.scene.add(avatar);
          this.models.set(state.id, avatar);
        }
        avatar.visible = true;
        avatar.position.set(state.x, state.y, state.z);
        avatar.rotation.y = state.yaw;
        entry = { avatar, phase: 0, motion: 0, definition };
        this.visible.set(state.id, entry);
      }
      present.add(state.id);
      const { avatar } = entry;
      avatar.position.x = THREE.MathUtils.damp(avatar.position.x, state.x, 13, dt);
      avatar.position.z = THREE.MathUtils.damp(avatar.position.z, state.z, 13, dt);
      const turn = state.yaw - avatar.rotation.y;
      avatar.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 13));
      entry.motion = THREE.MathUtils.damp(entry.motion, state.speed, 10, dt);
      if (entry.motion > 0.02) entry.phase += entry.motion * dt * 5;
      avatar.pose(entry.phase, false, 0, Math.min(1, entry.motion));
      entry.state = state;
    }
    for (const [id, entry] of this.visible) {
      if (present.has(id)) continue;
      entry.avatar.visible = false;
      this.visible.delete(id);
    }
  }

  aimAt(origin, direction, range, hostileOnly = false) {
    this.ray.set(origin, direction);
    let best = null;
    for (const { avatar, definition, state } of this.visible.values()) {
      if ((definition.role === 'bandit') !== hostileOnly || state?.hp <= 0) continue;
      const { x, y, z } = avatar.position;
      this.bounds.min.set(x - 0.33, y, z - 0.33);
      this.bounds.max.set(x + 0.33, y + 1.87, z + 0.33);
      if (!this.ray.intersectBox(this.bounds, this.point)) continue;
      const dist = this.point.distanceTo(origin);
      if (dist >= range) continue;
      range = dist;
      best = { definition, state, dist, point: this.point.clone() };
    }
    return best;
  }
}
