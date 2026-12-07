import { isCampSafe } from './camp.js';

const FLOOR = 7.001;
const campWalk = [[18.5, 8.5], [22.5, 8.5], [27.5, 8.5], [27.5, 12.5], [23.5, 12.5], [19.5, 12.5]];
const patrols = [
  [[7.5, -24.5], [7.5, -9.5], [-10.5, -9.5], [-41.5, -9.5], [-41.5, -24.5]],
  [[7.5, 88.5], [7.5, 72.5], [37.5, 72.5], [47.5, 72.5], [47.5, 89.5]],
  [[85.5, -20.5], [85.5, -9.5], [64.5, -9.5], [47.5, -9.5], [47.5, -24.5]],
];
const supplyRoute = [[21.5, 9.5], [12.5, 9.5], [8.5, 9.5], [8.5, -9.5], [-12.5, -9.5], [-30.5, -9.5]];

export const NPCS = [
  { id: 'supply', name: 'Лида', role: 'supply', face: 2, home: [20.5, 4.5], yaw: Math.PI },
  { id: 'armory', name: 'Семён', role: 'armory', face: 5, home: [27.5, 4.5], yaw: Math.PI },
  { id: 'medic', name: 'Надя', role: 'medic', face: 3, home: [26.5, 13.55], yaw: -0.5 },
  { id: 'guard-west', name: 'Илья', role: 'guard', face: 4, home: [15.5, 7.5], yaw: Math.PI / 2 },
  { id: 'guard-east', name: 'Рита', role: 'guard', face: 2, home: [15.5, 11.5], yaw: Math.PI / 2 },
  { id: 'guard-patrol', name: 'Данил', role: 'guard', face: 5, home: [29.5, 8.5],
    path: [[29.5, 8.5], [28.5, 12.5], [24.5, 12.5], [19.5, 12.5], [17.5, 9.5]] },
  ...['Зоя', 'Антон', 'Оля', 'Тимур', 'Вера', 'Павел', 'Лена', 'Макс'].map((name, index) => {
    const waypoint = index % campWalk.length;
    const path = campWalk.map(([x, z]) => [x + (index < campWalk.length ? -0.27 : 0.27), z + (index % 2 ? 0.22 : -0.22)]);
    return { id: 'resident-' + index, name, role: 'resident', face: index % 6,
      home: path[waypoint], path, waypoint, offset: index };
  }),
  { id: 'scout-kirill', name: 'Кирилл', role: 'scout', face: 0, home: [21.5, 9.5], path: supplyRoute },
  { id: 'scout-dasha', name: 'Даша', role: 'scout', face: 1, home: [19.5, 9.5],
    path: [[19.5, 9.5], [12.5, 9.5], [8.5, 9.5], [8.5, 25.5], [34.5, 25.5], [46.5, 25.5]] },
  ...patrols.flatMap((path, group) => [0, 1, 2].map((index) => ({
    id: `bandit-${group}-${index}`, name: 'Бандит', role: 'bandit', face: (group + index + 1) % 6,
    home: [path[0][0] + index * 0.64, path[0][1] + index * 1.4], path, offset: index,
  }))),
];
export const NPC_BY_ID = new Map(NPCS.map((npc) => [npc.id, npc]));

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const point = ([x, z]) => ({ x, y: FLOOR, z });
const MAX_BANDIT_HP = 65;

function canWalk(world, npc, x, z) {
  const pos = { x, y: npc.y, z };
  if (npc.role === 'bandit' && isCampSafe(pos, world.generatorVersion, 1)) return false;
  for (const [dx, dz] of [[-.23, 0], [.23, 0], [0, -.23], [0, .23]]) {
    const bx = Math.floor(x + dx), bz = Math.floor(z + dz);
    if (world.isSolid(bx, 7, bz) || world.isSolid(bx, 8, bz) || !world.isSolid(bx, 6, bz)) return false;
  }
  return true;
}

function turnAndWalk(world, npc, goal, speed, dt) {
  const length = distance(npc, goal);
  const amount = Math.min(length, speed * dt);
  if (amount < 0.0001) return 0;
  const dx = (goal.x - npc.x) * amount / length;
  const dz = (goal.z - npc.z) * amount / length;
  const yaw = Math.atan2(-dx, -dz) - npc.yaw;
  npc.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * (1 - Math.exp(-dt * 9));
  const x = npc.x, z = npc.z;
  if (canWalk(world, npc, x + dx, z)) npc.x += dx;
  if (canWalk(world, npc, npc.x, z + dz)) npc.z += dz;
  return Math.hypot(npc.x - x, npc.z - z);
}

export class CitySimulation {
  constructor() {
    this.actors = new Map(NPCS.map((definition) => {
      const { id, role, home, yaw = 0, offset = 0, waypoint = 0 } = definition;
      return [id, { id, role, ...point(home), yaw, task: 'Ожидает', hp: MAX_BANDIT_HP,
        deadUntil: 0, delay: offset * 0.3, waypoint, speed: 0, nextHit: 0 }];
    }));
    this.elapsed = 0;
  }

  snapshots() {
    return [...this.actors.values()].filter((npc) => npc.hp > 0).map(({ id, x, y, z, yaw, speed, task, hp }) =>
      ({ id, x, y, z, yaw, speed, task, hp }));
  }

  serialize() {
    return [...this.actors.values()].filter((npc) => npc.deadUntil).map(({ id, deadUntil }) => [id, deadUntil]);
  }

  restore(data) {
    for (const [id, day] of Array.isArray(data) ? data.filter(Array.isArray) : []) {
      const npc = this.actors.get(id);
      if (npc?.role !== 'bandit' || !Number.isSafeInteger(day) || day < 1) continue;
      npc.hp = 0;
      npc.deadUntil = day;
    }
  }

  hurt(id, damage, day) {
    const npc = this.actors.get(id);
    if (npc?.role !== 'bandit' || npc.hp <= 0) return null;
    npc.hp = Math.max(0, npc.hp - damage);
    if (npc.hp > 0) return null;
    npc.deadUntil = day + 1;
    return { itemId: 'bottle_cap', count: 6 + NPC_BY_ID.get(id).offset * 2, x: npc.x, y: npc.y + 0.6, z: npc.z };
  }

  update(dt, world, players, day, time, hasSight, onAttack, nearbyThreats = []) {
    this.elapsed += dt;
    const night = time < 0.25 || time > 0.78;
    const vulnerable = players.filter((player) => player.alive !== false && !player.driving && !isCampSafe(player, world.generatorVersion, 1));
    for (const npc of this.actors.values()) {
      const def = NPC_BY_ID.get(npc.id);
      npc.speed = 0;
      if (npc.deadUntil) {
        if (day < npc.deadUntil) continue;
        Object.assign(npc, point(def.home), { deadUntil: 0, hp: MAX_BANDIT_HP, waypoint: 0 });
      }
      if (!def.path) {
        npc.task = def.role === 'guard' ? 'На посту' : def.role === 'medic' ? 'У лазарета' : 'Торгует';
        if (def.role === 'guard') {
          const threat = nearbyThreats.find((target) => distance(npc, target) < 6);
          const heading = threat ? Math.atan2(npc.x - threat.x, npc.z - threat.z) : def.yaw;
          const turn = heading - npc.yaw;
          npc.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 9));
          if (threat) npc.task = 'Следит за угрозой у ворот';
        }
        continue;
      }
      // Only simulate collision in streamed areas. Far away, the time of day still sets the next activity.
      if (!world.hasChunkAt(npc.x, npc.z)) continue;
      let speed = def.role === 'bandit' ? 1.3 : 1.15;
      const goal = point(def.path[npc.waypoint]);
      if (def.role === 'bandit') {
        let target;
        let closest = night ? 15 : 11;
        for (const player of vulnerable) {
          const d = distance(npc, player);
          if (d >= closest || (player.crouch && d > 5) || Math.abs(player.y - npc.y) > 1.4 || !hasSight(npc, player)) continue;
          closest = d;
          target = player;
        }
        if (target) {
          npc.task = 'Преследует';
          if (closest <= 1.65) {
            if (npc.nextHit < this.elapsed) {
              npc.nextHit = this.elapsed + 1.65;
              onAttack(target, 9);
            }
            continue;
          }
          npc.speed = turnAndWalk(world, npc, target, 2.45, dt) / dt;
          continue;
        }
        npc.task = 'Патрулирует район';
      } else if (def.role === 'scout') {
        npc.task = !night ? 'Ищет припасы' :
          npc.waypoint === 0 && distance(npc, goal) < 0.55 ? 'Отдыхает' : 'Возвращается в «Маяк»';
        speed = 1.65;
      } else {
        npc.task = def.role === 'guard' ? 'Обходит лагерь' : night && distance(npc, goal) < 0.55 ? 'Отдыхает' : 'По делам';
      }
      if (distance(npc, goal) < 0.55) {
        if (def.role === 'resident' && night) continue;
        npc.delay -= dt;
        if (npc.delay <= 0) {
          npc.delay = 1.1 + (def.offset || 0) * 0.16;
          if (def.role === 'scout') {
            npc.waypoint = night ? Math.max(0, npc.waypoint - 1) : Math.min(def.path.length - 1, npc.waypoint + 1);
          } else {
            npc.waypoint = (npc.waypoint + 1) % def.path.length;
          }
        }
        continue;
      }
      npc.speed = turnAndWalk(world, npc, goal, speed, dt) / dt;
      if (npc.speed < 0.02) {
        npc.delay -= dt;
        if (npc.delay <= 0) {
          npc.delay = 1;
          if (def.role !== 'scout') npc.waypoint = (npc.waypoint + 1) % def.path.length;
        }
      }
    }
  }
}
