import { ITEMS } from './constants.js';

export const FURNACE_RECIPES = [
  { inputId: 'raw_food', inputCount: 1, outputId: 'cooked_food', outputCount: 1, duration: 4.5, label: 'Горячее рагу' },
  { inputId: 'dirty_water', inputCount: 1, outputId: 'water', outputCount: 1, duration: 3.5, label: 'Чистая вода' },
  { inputId: 'stone', inputCount: 2, outputId: 'metal', outputCount: 1, duration: 5.5, label: 'Выплавка металла' },
  { inputId: 'wood', inputCount: 1, outputId: 'charcoal', outputCount: 2, duration: 4.0, label: 'Древесный уголь' },
  { inputId: 'berries', inputCount: 2, outputId: 'jerky', outputCount: 1, duration: 3.5, label: 'Сушёный паёк' },
];

export const FURNACE_FUELS = {
  charcoal: 40,
  wood: 22,
  workbench: 20,
  chest: 18,
  barricade: 16,
  door: 14,
  bed: 14,
  planks: 12,
  book: 8,
  cloth: 7,
};

export function findFurnaceRecipe(inputId) {
  return FURNACE_RECIPES.find((r) => r.inputId === inputId) || null;
}

export function getFuelBurnTime(itemId) {
  return FURNACE_FUELS[itemId] || 0;
}

function emptyFurnace() {
  return {
    input: null,
    fuel: null,
    output: null,
    burnTime: 0,
    burnMax: 0,
    cookTime: 0,
    cookDuration: 0,
  };
}

function canOutputAccept(output, itemId, addCount) {
  const def = ITEMS[itemId];
  if (!def) return false;
  if (!output) return addCount <= def.stack;
  return output.id === itemId && output.count + addCount <= def.stack;
}

function addToSlot(slot, itemId, count) {
  const def = ITEMS[itemId];
  if (!def || count <= 0) return { slot, added: 0 };
  if (!slot) {
    const added = Math.min(count, def.stack);
    return { slot: { id: itemId, count: added }, added };
  }
  if (slot.id !== itemId) return { slot, added: 0 };
  const added = Math.min(count, def.stack - slot.count);
  slot.count += added;
  return { slot, added };
}

export class FurnaceManager {
  constructor() {
    this.furnaces = new Map();
  }

  clear() {
    this.furnaces.clear();
  }

  getOrCreate(key) {
    if (!this.furnaces.has(key)) {
      this.furnaces.set(key, emptyFurnace());
    }
    return this.furnaces.get(key);
  }

  get(key) {
    return this.furnaces.get(key) || null;
  }

  isBurning(key) {
    const f = this.furnaces.get(key);
    return Boolean(f && f.burnTime > 0);
  }

  insertInto(key, target, itemId, count) {
    if (target !== 'input' && target !== 'fuel') return 0;
    if (target === 'input' && !findFurnaceRecipe(itemId)) return 0;
    if (target === 'fuel' && getFuelBurnTime(itemId) <= 0) return 0;
    const f = this.getOrCreate(key);
    const res = addToSlot(f[target], itemId, count);
    f[target] = res.slot;
    return res.added;
  }

  takeSlot(key, target, inventory) {
    const f = this.furnaces.get(key);
    if (!f || !f[target]) return 0;
    const slot = f[target];
    const taken = inventory.addItem(slot.id, slot.count);
    slot.count -= taken;
    if (slot.count <= 0) {
      f[target] = null;
      if (target === 'input') {
        f.cookTime = 0;
        f.cookDuration = 0;
      }
    }
    return taken;
  }

  removeFurnace(key) {
    const f = this.furnaces.get(key);
    if (!f) return [];
    const drops = [];
    for (const name of ['input', 'fuel', 'output']) {
      if (f[name] && f[name].count > 0) drops.push({ ...f[name] });
    }
    this.furnaces.delete(key);
    return drops;
  }

  tick(dt) {
    let anyChanged = false;
    let completed = 0;
    for (const f of this.furnaces.values()) {
      const recipe = f.input ? findFurnaceRecipe(f.input.id) : null;
      const canSmelt = Boolean(
        recipe &&
        f.input.count >= recipe.inputCount &&
        canOutputAccept(f.output, recipe.outputId, recipe.outputCount)
      );

      // Consume next fuel item automatically if needed and something can smelt
      if (f.burnTime <= 0 && canSmelt && f.fuel && f.fuel.count > 0) {
        const burn = getFuelBurnTime(f.fuel.id);
        if (burn > 0) {
          f.burnTime = burn;
          f.burnMax = burn;
          f.fuel.count--;
          if (f.fuel.count <= 0) f.fuel = null;
          anyChanged = true;
        }
      }

      if (f.burnTime > 0) {
        f.burnTime = Math.max(0, f.burnTime - dt);
        anyChanged = true;
        if (canSmelt) {
          f.cookDuration = recipe.duration;
          f.cookTime += dt;
          if (f.cookTime >= recipe.duration) {
            f.cookTime -= recipe.duration;
            f.input.count -= recipe.inputCount;
            if (f.input.count <= 0) f.input = null;
            const res = addToSlot(f.output, recipe.outputId, recipe.outputCount);
            f.output = res.slot;
            completed++;
          }
        } else {
          f.cookTime = Math.max(0, f.cookTime - dt * 1.5);
          if (!recipe) f.cookDuration = 0;
        }
      } else {
        if (f.cookTime > 0) {
          f.cookTime = Math.max(0, f.cookTime - dt * 2.0);
          anyChanged = true;
        }
        if (f.burnMax > 0) {
          f.burnMax = 0;
          anyChanged = true;
        }
      }
    }
    return { anyChanged, completed };
  }

  serialize() {
    const out = {};
    for (const [key, f] of this.furnaces.entries()) {
      if (!f.input && !f.fuel && !f.output && f.burnTime <= 0) continue;
      out[key] = {
        input: f.input ? { id: f.input.id, count: f.input.count } : null,
        fuel: f.fuel ? { id: f.fuel.id, count: f.fuel.count } : null,
        output: f.output ? { id: f.output.id, count: f.output.count } : null,
        burnTime: Math.round(f.burnTime * 100) / 100,
        burnMax: Math.round(f.burnMax * 100) / 100,
        cookTime: Math.round(f.cookTime * 100) / 100,
        cookDuration: Math.round(f.cookDuration * 100) / 100,
      };
    }
    return out;
  }

  deserialize(data) {
    this.clear();
    if (!data || typeof data !== 'object') return;
    const sanitizeSlot = (s) => {
      if (!s || !Object.hasOwn(ITEMS, s.id) || !Number.isInteger(s.count) || s.count <= 0) return null;
      return { id: s.id, count: Math.min(s.count, ITEMS[s.id].stack) };
    };
    for (const [key, raw] of Object.entries(data)) {
      if (!raw || typeof raw !== 'object') continue;
      const f = emptyFurnace();
      f.input = sanitizeSlot(raw.input);
      f.fuel = sanitizeSlot(raw.fuel);
      f.output = sanitizeSlot(raw.output);
      f.burnTime = Number.isFinite(raw.burnTime) ? Math.max(0, raw.burnTime) : 0;
      f.burnMax = Number.isFinite(raw.burnMax) ? Math.max(f.burnTime, raw.burnMax) : f.burnTime;
      f.cookTime = Number.isFinite(raw.cookTime) ? Math.max(0, raw.cookTime) : 0;
      f.cookDuration = Number.isFinite(raw.cookDuration) ? Math.max(0, raw.cookDuration) : 0;
      this.furnaces.set(key, f);
    }
  }
}
