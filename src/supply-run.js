import { findZombieRoute } from './zombie-navigation.js';

export const SUPPLY_SCOUTS = ['scout-kirill', 'scout-dasha'];
export const SCOUT_VIEW_DISTANCE = 14;
const ROUTE = [[17.5, 9.5], [8.5, 9.5], [8.5, -8.5], [-30.5, -8.5], [-30.5, -4.5]];
const KNOTS = [0];
for (let i = 1; i < ROUTE.length; i++) {
  KNOTS.push(KNOTS[i - 1] + Math.hypot(ROUTE[i][0] - ROUTE[i - 1][0], ROUTE[i][1] - ROUTE[i - 1][1]));
}
const ROUTE_LENGTH = KNOTS.at(-1);
const MINUTES_PER_DAY = 1440;
const GATHER = 8 * 60 + 15;
const DEPART = 9 * 60;
const SEARCH = 11 * 60 + 15;
const RETURN = 14 * 60 + 30;
const DELIVERY = 17 * 60;
const CANS_PER_TRIP = 6;
const ACTIVE_DISTANCE = SCOUT_VIEW_DISTANCE + 1.5;
const AT_GOAL = 0.06;
const floor = 7.001;

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;

function scheduledLeg(minute) {
  if (minute < GATHER) return { phase: 'rest', progress: 0 };
  if (minute < DEPART) return { phase: 'gather', progress: 0 };
  if (minute < SEARCH) return { phase: 'outbound', progress: ROUTE_LENGTH * (minute - DEPART) / (SEARCH - DEPART) };
  if (minute < RETURN) return { phase: 'search', progress: ROUTE_LENGTH };
  return { phase: 'return', progress: ROUTE_LENGTH * clamp((DELIVERY - minute) / (DELIVERY - RETURN), 0, 1) };
}

function routePosition(progress, index) {
  const segment = Math.min(ROUTE.length - 2, KNOTS.findLastIndex((n) => n <= progress));
  const [x0, z0] = ROUTE[segment];
  const [x1, z1] = ROUTE[segment + 1];
  const fraction = (progress - KNOTS[segment]) / (KNOTS[segment + 1] - KNOTS[segment]);
  // Parallel tracks keep both residents visible at the rendezvous and on the street.
  const lane = index === 0 ? -0.43 : 0.43;
  return { x: lerp(x0, x1, fraction) + lane, y: floor, z: lerp(z0, z1, fraction) + lane, segment };
}

function homePosition(actor) {
  return { x: actor.homeX, y: floor, z: actor.homeZ };
}

function onRouteOrNearby(world, desired, canWalk) {
  if (canWalk(world, desired, desired.x, desired.z)) return desired;
  for (let radius = 1; radius <= 3; radius++) {
    for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
      const x = Math.floor(desired.x) + 0.5 + dx, z = Math.floor(desired.z) + 0.5 + dz;
      if (canWalk(world, desired, x, z)) return { ...desired, x, z };
    }
  }
  return null;
}

function setTask(npc, phase) {
  npc.task = {
    rest: 'Отдыхает в «Маяке»',
    gather: 'Собирается у ворот «Маяка»',
    outbound: 'Идёт к торговому центру',
    search: 'Ищет консервы у торгового центра',
    return: 'Несёт консервы Лиде',
  }[phase];
}

export class SupplyRun {
  constructor() {
    this.day = 0;
    this.minute = 0;
    this.phase = 'rest';
    this.progress = 0;
    this.collectedDay = 0;
    this.lastDeliveryDay = 0;
    this.stock = 0;
  }

  market() {
    return { stock: this.stock, lastDeliveryDay: this.lastDeliveryDay, phase: this.phase };
  }

  take() {
    if (this.stock <= 0) return false;
    this.stock--;
    return true;
  }

  deliver(day) {
    if (day <= this.lastDeliveryDay) return;
    this.lastDeliveryDay = day;
    this.stock += CANS_PER_TRIP;
  }

  serialize(scouts) {
    return { day: this.day, minute: this.minute, phase: this.phase, progress: this.progress,
      segment: routePosition(this.progress, 0).segment, collectedDay: this.collectedDay,
      lastDeliveryDay: this.lastDeliveryDay, stock: this.stock,
      scouts: scouts.map(({ x, z, yaw, travel, materialized }) => ({ x, z, yaw, travel, materialized })) };
  }

  restore(data, scouts) {
    if (!data || !Number.isSafeInteger(data.day) || data.day < 1) return;
    this.day = data.day;
    this.minute = Number.isFinite(data.minute) ? clamp(data.minute, 0, MINUTES_PER_DAY) : 0;
    this.phase = ['rest', 'gather', 'outbound', 'search', 'return'].includes(data.phase) ? data.phase : 'rest';
    this.progress = Number.isFinite(data.progress) ? clamp(data.progress, 0, ROUTE_LENGTH) : 0;
    this.collectedDay = Number.isSafeInteger(data.collectedDay) ? clamp(data.collectedDay, 0, this.day) : 0;
    this.lastDeliveryDay = Number.isSafeInteger(data.lastDeliveryDay) ? clamp(data.lastDeliveryDay, 0, this.day) : 0;
    this.stock = Number.isSafeInteger(data.stock) ? clamp(data.stock, 0, this.lastDeliveryDay * CANS_PER_TRIP) : 0;
    for (const [i, npc] of scouts.entries()) {
      const saved = data.scouts?.[i];
      if (!saved?.materialized || ![saved.x, saved.z, saved.yaw, saved.travel].every(Number.isFinite) ||
          saved.x < -35 || saved.x > 25 || saved.z < -13 || saved.z > 14) continue;
      Object.assign(npc, { x: saved.x, z: saved.z, yaw: saved.yaw,
        travel: clamp(saved.travel, 0, ROUTE_LENGTH), materialized: true, checkPlacement: true });
    }
  }

  update(dt, world, players, day, time, scouts, walk, canWalk) {
    const minute = time * MINUTES_PER_DAY;
    if (this.day && day > this.day && this.minute >= DEPART && this.lastDeliveryDay < this.day &&
        !scouts.some((npc) => npc.materialized && players.some((player) => distance(npc, player) <= ACTIVE_DISTANCE))) {
      this.deliver(this.day);
    }
    this.day = day;
    this.minute = minute;
    let { phase, progress } = this.lastDeliveryDay === day ? { phase: 'rest', progress: 0 } : scheduledLeg(minute);
    if (phase === 'return' && this.collectedDay !== day) {
      const site = routePosition(ROUTE_LENGTH, 0);
      const visibleTrip = players.some((player) => distance(player, site) <= ACTIVE_DISTANCE ||
        scouts.some((npc) => npc.materialized && distance(player, npc) <= ACTIVE_DISTANCE));
      if (visibleTrip) {
        phase = 'search';
        progress = ROUTE_LENGTH;
      } else {
        this.collectedDay = day;
      }
    }
    this.progress = progress;
    this.phase = phase;

    let arrived = true;
    let reachedSite = true;
    for (const [index, npc] of scouts.entries()) {
      npc.speed = 0;
      const planned = phase === 'rest' ? homePosition(npc) : routePosition(progress, index);
      const currentObserved = npc.materialized && players.some((player) => distance(player, npc) <= ACTIVE_DISTANCE);
      const plannedObserved = players.some((player) => distance(player, planned) <= ACTIVE_DISTANCE);
      if (!currentObserved && !plannedObserved) {
        Object.assign(npc, planned, { travel: progress, materialized: false, detour: null });
        setTask(npc, phase);
        continue;
      }

      if (!currentObserved || npc.checkPlacement) {
        const preferred = npc.checkPlacement && currentObserved ? npc : planned;
        const safe = onRouteOrNearby(world, preferred, canWalk) || onRouteOrNearby(world, planned, canWalk);
        if (!safe) {
          npc.materialized = false;
          arrived = false;
          reachedSite = false;
          continue;
        }
        const travel = safe === preferred && npc.checkPlacement ? npc.travel : progress;
        Object.assign(npc, { x: safe.x, y: floor, z: safe.z, travel, materialized: true, checkPlacement: false, detour: null });
      }

      const current = npc.travel ?? 0;
      const step = progress > current ? Math.min(progress, KNOTS.find((n) => n > current) ?? progress) :
        Math.max(progress, KNOTS.findLast((n) => n < current) ?? progress);
      const desired = phase === 'rest' && current === 0 ? planned : routePosition(step, index);
      const goal = world.hasChunkAt(desired.x, desired.z) ? onRouteOrNearby(world, desired, canWalk) ?? desired : desired;
      if (distance(npc, goal) > AT_GOAL) {
        const speed = this.walkAround(world, npc, goal, dt, walk);
        npc.speed = speed / Math.max(dt, 0.0001);
      }
      if (distance(npc, goal) <= AT_GOAL) npc.travel = step;
      if ((npc.travel ?? 0) > AT_GOAL || distance(npc, routePosition(0, index)) > 0.75) arrived = false;
      if ((npc.travel ?? 0) < ROUTE_LENGTH - AT_GOAL) reachedSite = false;
      setTask(npc, phase === 'search' && (npc.travel ?? 0) < ROUTE_LENGTH - AT_GOAL ? 'outbound' : phase);
    }
    if (phase === 'search' && minute >= RETURN && reachedSite) this.collectedDay = day;
    if (phase === 'return' && minute >= DELIVERY && arrived) {
      this.deliver(day);
      this.phase = 'rest';
      for (const npc of scouts) setTask(npc, 'rest');
    }
  }

  walkAround(world, npc, goal, dt, walk) {
    if (npc.detour?.length && distance(npc, npc.detour[0]) < 0.1) npc.detour.shift();
    const speed = walk(world, npc, npc.detour?.[0] ?? goal, 1.65, dt);
    npc.replan = Math.max(0, (npc.replan || 0) - dt);
    if (speed < dt * 0.03 && npc.replan === 0) {
      npc.detour = findZombieRoute(world, npc, goal, false, [0]);
      npc.replan = 0.65;
    }
    return speed;
  }
}
