import { BLOCK, BLOCK_INFO } from './constants.js';

const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const HEIGHTS = [0, 1, -1, -2];
const MAX_VISITED = 240;
const MAX_RANGE = 24;

export function bashableBlock(id) {
  return id === BLOCK.PLANKS || BLOCK_INFO[id]?.isWindow || (BLOCK_INFO[id]?.solid && Boolean(BLOCK_INFO[id].zombieHits));
}

function stepCost(world, from, x, y, z, canBash) {
  const support = world.getBlock(x, y - 1, z);
  if (!BLOCK_INFO[support]?.solid || support === BLOCK.BARRICADE || BLOCK_INFO[support].isDoor) return Infinity;
  if (y > from.y && world.isSolid(from.x, from.y + 2, from.z)) return Infinity;
  let cost = 1 + Math.abs(y - from.y) * 0.35;
  const top = Math.max(from.y, y) + 1;
  for (let height = y; height <= top; height++) {
    const block = world.getBlock(x, height, z);
    if (!BLOCK_INFO[block]?.solid) continue;
    if (!canBash || !bashableBlock(block)) return Infinity;
    if (BLOCK_INFO[block].doorHalf === 'top' && world.getBlock(x, height - 1, z) === BLOCK.DOOR_CLOSED) continue;
    cost += BLOCK_INFO[block].isWindow ? 3 : 8;
  }
  return cost;
}

export function findZombieRoute(world, position, destination, canBash = true, heights = HEIGHTS) {
  const start = { x: Math.floor(position.x), y: Math.floor(position.y + 0.05), z: Math.floor(position.z) };
  const target = { x: Math.floor(destination.x), y: Math.floor(destination.y + 0.05), z: Math.floor(destination.z) };
  const distance = (x, y, z) => Math.abs(x - target.x) + Math.abs(z - target.z) + Math.abs(y - target.y) * 1.4;
  const key = (x, y, z) => `${x},${y},${z}`;
  const first = { ...start, cost: 0, priority: distance(start.x, start.y, start.z), parent: null };
  const pending = [first];
  const cheapest = new Map([[key(start.x, start.y, start.z), 0]]);
  let best = first;
  let bestDistance = first.priority;
  if (first.priority === 0) return [];

  for (let visited = 0; pending.length && visited < MAX_VISITED; visited++) {
    let pick = 0;
    for (let i = 1; i < pending.length; i++) {
      if (pending[i].priority < pending[pick].priority) pick = i;
    }
    const current = pending[pick];
    pending[pick] = pending[pending.length - 1];
    pending.pop();
    if (current.cost !== cheapest.get(key(current.x, current.y, current.z))) continue;
    const remaining = distance(current.x, current.y, current.z);
    if (remaining < bestDistance) {
      best = current;
      bestDistance = remaining;
      if (remaining === 0) break;
    }

    for (const [dx, dz] of DIRECTIONS) {
      const x = current.x + dx;
      const z = current.z + dz;
      if (Math.abs(x - start.x) > MAX_RANGE || Math.abs(z - start.z) > MAX_RANGE || !world.hasChunkAt(x, z)) continue;
      for (const height of heights) {
        const y = current.y + height;
        const cost = current.cost + stepCost(world, current, x, y, z, canBash);
        const nextKey = key(x, y, z);
        if (cost >= (cheapest.get(nextKey) ?? Infinity)) continue;
        cheapest.set(nextKey, cost);
        pending.push({ x, y, z, cost, priority: cost + distance(x, y, z) * 1.2, parent: current });
      }
    }
  }

  const route = [];
  for (let node = best; node.parent; node = node.parent) route.push({ x: node.x + 0.5, y: node.y, z: node.z + 0.5 });
  return route.reverse();
}
