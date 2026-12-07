import { ITEMS, RECIPES } from './constants.js';

export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 27; // 0..8 hotbar, 9..26 base backpack (expands with equipped backpack!)
export const CHEST_SIZE = 18;

function clampMagazine(rounds, item) {
  return Number.isInteger(rounds) ? Math.max(0, Math.min(rounds, item.magSize)) : 0;
}

function normalizeStations(stations) {
  if (typeof stations === 'boolean') {
    return { nearCampfire: stations, nearFurnace: false, nearWorkbench: false };
  }
  return {
    nearCampfire: Boolean(stations?.nearCampfire),
    nearFurnace: Boolean(stations?.nearFurnace),
    nearBurningFurnace: Boolean(stations?.nearBurningFurnace),
    nearWorkbench: Boolean(stations?.nearWorkbench),
  };
}

export class Inventory {
  constructor() {
    this.backpack = null; // null | 'school_bag' | 'hiking_bag' | 'military_bag'
    this.slots = new Array(INVENTORY_SIZE).fill(null);
    this.selected = 0; // 0..8
  }

  getBackpackDef() {
    return this.backpack && ITEMS[this.backpack]?.type === 'backpack' ? ITEMS[this.backpack] : null;
  }

  getSlotCount() {
    return INVENTORY_SIZE + (this.getBackpackDef()?.extraSlots || 0);
  }

  getWeightBonus() {
    return this.getBackpackDef()?.weightBonus || 0;
  }

  getWeightReduction() {
    return this.getBackpackDef()?.weightReduction || 0;
  }

  resizeSlots() {
    const target = this.getSlotCount();
    const overflow = [];
    while (this.slots.length < target) this.slots.push(null);
    while (this.slots.length > target) {
      const removed = this.slots.pop();
      if (removed) overflow.push(removed);
    }
    const spilled = [];
    for (const item of overflow) {
      const added = this.addItem(item.id, item.count, item.ammo || 0);
      if (added < item.count) {
        spilled.push({ id: item.id, count: item.count - added, ammo: item.ammo || 0 });
      }
    }
    return spilled;
  }

  equipBackpack(slotIndex) {
    const slot = this.slots[slotIndex];
    if (!slot || ITEMS[slot.id]?.type !== 'backpack') return null;
    const nextBag = slot.id;
    const prevBag = this.backpack;
    this.slots[slotIndex] = prevBag ? { id: prevBag, count: 1 } : null;
    this.backpack = nextBag;
    const overflow = this.resizeSlots();
    return { equipped: nextBag, swapped: prevBag, overflow };
  }

  unequipBackpack() {
    if (!this.backpack) return null;
    const oldBag = this.backpack;
    this.backpack = null;
    const overflow = this.resizeSlots();
    const added = this.addItem(oldBag, 1);
    if (added === 0) overflow.push({ id: oldBag, count: 1, ammo: 0 });
    return { removed: oldBag, overflow };
  }

  giveStarterKit(profession = null, isSmoker = false) {
    this.backpack = null;
    this.slots = new Array(INVENTORY_SIZE).fill(null);
    this.selected = 0;

    // Profession items first into hotbar
    if (profession && Array.isArray(profession.starterItems)) {
      for (const st of profession.starterItems) {
        this.addItem(st.id, st.count);
      }
    }

    // Core survival essentials (avoid duplicating tools already granted by profession)
    const ensureTool = (id) => {
      if (this.countItem(id) === 0) this.addItem(id, 1);
    };
    ensureTool('axe');
    ensureTool('pistol');
    ensureTool('pickaxe');
    ensureTool('crowbar');

    this.addItem('planks', 8);
    this.addItem('torch', 4);
    this.addItem('canned_food', 2);
    this.addItem('water', 2);
    this.addItem('bandage', 2);

    // Backpack Project Zomboid survival kit (fits comfortably under 20 kg!)
    if (this.countItem('ammo_pistol') < 24) this.addItem('ammo_pistol', 24 - this.countItem('ammo_pistol'));
    ensureTool('hammer');
    ensureTool('knife');
    this.addItem('nails', 8);
    this.addItem('antibiotics', 1);
    this.addItem('pills', 2);
    this.addItem('book', 1);
    this.addItem('bed', 1);
    this.addItem('battery', 1);
    if (isSmoker) this.addItem('cigarettes', 8);
    else this.addItem('cigarettes', 3);
    this.slots.find((slot) => slot?.id === 'pistol').ammo = ITEMS.pistol.magSize;
  }

  getTotalWeight() {
    const reduction = this.getWeightReduction();
    let w = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s && ITEMS[s.id]) {
        const mult = i >= HOTBAR_SIZE ? 1 - reduction : 1;
        w += (ITEMS[s.id].weight || 0.2) * s.count * mult;
      }
    }
    return Math.round(w * 10) / 10;
  }

  getSelectedSlot() {
    return this.slots[this.selected];
  }

  getSelectedItem() {
    const slot = this.slots[this.selected];
    return slot ? ITEMS[slot.id] : null;
  }

  countItem(itemId) {
    let total = 0;
    for (const s of this.slots) {
      if (s && s.id === itemId) total += s.count;
    }
    return total;
  }

  hasRoomFor(itemId) {
    return this.slots.some((slot) => !slot || (slot.id === itemId && slot.count < ITEMS[itemId].stack));
  }

  remainingCapacity(itemId) {
    const stack = ITEMS[itemId].stack;
    return this.slots.reduce((space, slot) => space + (!slot ? stack : slot.id === itemId ? stack - slot.count : 0), 0);
  }

  addItem(itemId, count = 1, magazine = 0) {
    if (!Object.hasOwn(ITEMS, itemId) || !Number.isInteger(count) || count <= 0) return 0;
    const def = ITEMS[itemId];
    let remaining = count;

    // 1. Stack onto existing slots
    if (def.stack > 1) {
      for (let i = 0; i < this.slots.length && remaining > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === itemId && s.count < def.stack) {
          const add = Math.min(remaining, def.stack - s.count);
          s.count += add;
          remaining -= add;
        }
      }
    }

    // 2. Empty slots
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      if (!this.slots[i]) {
        const add = Math.min(remaining, def.stack);
        this.slots[i] = { id: itemId, count: add };
        if (def.type === 'gun') {
          this.slots[i].ammo = clampMagazine(magazine, def);
          magazine = 0;
        }
        remaining -= add;
      }
    }

    return count - remaining;
  }

  removeItem(itemId, count = 1) {
    if (this.countItem(itemId) < count) return false;
    let remaining = count;
    // Remove from backpack first, then hotbar
    for (let i = this.slots.length - 1; i >= 0 && remaining > 0; i--) {
      const s = this.slots[i];
      if (s && s.id === itemId) {
        const take = Math.min(remaining, s.count);
        s.count -= take;
        remaining -= take;
        if (s.count <= 0) this.slots[i] = null;
      }
    }
    return true;
  }

  consumeSelected(count = 1) {
    return this.consumeSlot(this.selected, count);
  }

  consumeSlot(index, count = 1) {
    const s = this.slots[index];
    if (!s || s.count < count) return false;
    s.count -= count;
    if (s.count <= 0) this.slots[index] = null;
    return true;
  }

  swapSlots(a, b) {
    if (a === b || a < 0 || b < 0 || a >= this.slots.length || b >= this.slots.length) return;
    const sa = this.slots[a];
    const sb = this.slots[b];
    if (sa && sb && sa.id === sb.id) {
      const maxStack = ITEMS[sa.id].stack;
      const move = Math.min(sa.count, maxStack - sb.count);
      if (move > 0) {
        sb.count += move;
        sa.count -= move;
        if (sa.count <= 0) this.slots[a] = null;
        return;
      }
    }
    this.slots[a] = sb;
    this.slots[b] = sa;
  }

  meetsStations(recipe, stations) {
    const st = normalizeStations(stations);
    if (recipe.needsCampfire && !(st.nearCampfire || st.nearBurningFurnace)) return false;
    if (recipe.needsFurnace && !st.nearFurnace) return false;
    if (recipe.needsWorkbench && !st.nearWorkbench) return false;
    return true;
  }

  craftedSlots(recipe, stations) {
    if (!this.meetsStations(recipe, stations)) return null;
    if (!recipe.inputs.every((req) => this.countItem(req.id) >= req.count)) return null;
    const draft = new Inventory();
    draft.backpack = this.backpack;
    draft.slots = this.slots.map((slot) => (slot ? { ...slot } : null));
    for (const req of recipe.inputs) {
      if (!draft.removeItem(req.id, req.count)) return null;
    }
    const { id, count } = recipe.output;
    return draft.addItem(id, count) === count ? draft.slots : null;
  }

  canCraft(recipe, stations = false) {
    return this.craftedSlots(recipe, stations) !== null;
  }

  countCraftable(recipe, stations, limit) {
    const draft = new Inventory();
    draft.backpack = this.backpack;
    draft.slots = this.slots;
    let count = 0;
    while (count < limit) {
      const slots = draft.craftedSlots(recipe, stations);
      if (!slots) break;
      draft.slots = slots;
      count++;
    }
    return count;
  }

  craft(recipeId, stations = false) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return false;
    const slots = this.craftedSlots(recipe, stations);
    if (!slots) return false;
    this.slots = slots.map((slot, index) => {
      const existing = this.slots[index];
      return slot && existing?.id === slot.id && existing.count === slot.count ? existing : slot;
    });
    return true;
  }

  rollCrateLoot(autoAdd = false, caps = false) {
    const drops = [];
    // Guaranteed food, water, or PZ medical item
    const roll1 = Math.random();
    if (roll1 < 0.28) drops.push({ id: 'canned_food', count: 1 + (Math.random() < 0.35 ? 1 : 0) });
    else if (roll1 < 0.54) drops.push({ id: 'water', count: 1 + (Math.random() < 0.35 ? 1 : 0) });
    else if (roll1 < 0.74) drops.push({ id: 'bandage', count: 1 + (Math.random() < 0.3 ? 1 : 0) });
    else if (roll1 < 0.88) drops.push({ id: 'antibiotics', count: 1 });
    else drops.push({ id: 'pills', count: 1 + (Math.random() < 0.4 ? 1 : 0) });

    // Ammo or metal/planks
    const roll2 = Math.random();
    if (roll2 < 0.34) drops.push({ id: 'ammo_pistol', count: 6 + Math.floor(Math.random() * 9) });
    else if (roll2 < 0.56) drops.push({ id: 'ammo_shotgun', count: 3 + Math.floor(Math.random() * 5) });
    else if (roll2 < 0.78) drops.push({ id: 'ammo_rifle', count: 10 + Math.floor(Math.random() * 15) });
    else drops.push({ id: 'metal', count: 2 + Math.floor(Math.random() * 3) });

    // Bonus PZ items: nails, cigarettes, skill books, backpacks, or rare shotgun/rifle
    const rare = Math.random();
    if (rare < 0.10 && this.countItem('shotgun') === 0) {
      drops.push({ id: 'shotgun', count: 1 });
    } else if (rare >= 0.10 && rare < 0.18 && this.countItem('rifle') === 0) {
      drops.push({ id: 'rifle', count: 1 });
    } else if (rare >= 0.18 && rare < 0.27) {
      const bagRoll = Math.random();
      drops.push({ id: bagRoll < 0.55 ? 'school_bag' : bagRoll < 0.85 ? 'hiking_bag' : 'military_bag', count: 1 });
    } else if (rare < 0.44) {
      drops.push({ id: 'nails', count: 4 + Math.floor(Math.random() * 7) });
    } else if (rare < 0.58) {
      drops.push({ id: 'cigarettes', count: 2 + Math.floor(Math.random() * 4) });
    } else if (rare < 0.70) {
      drops.push({ id: 'book', count: 1 });
    } else if (rare < 0.84) {
      drops.push({ id: Math.random() < 0.6 ? 'raw_food' : 'dirty_water', count: 1 + Math.floor(Math.random() * 2) });
    } else {
      drops.push({ id: Math.random() < 0.5 ? 'cloth' : 'planks', count: 2 + Math.floor(Math.random() * 3) });
    }

    if (Math.random() < 0.42) drops.push({ id: 'battery', count: 1 });
    if (caps) drops.push({ id: 'bottle_cap', count: 2 + Math.floor(Math.random() * 5) });

    if (autoAdd) {
      for (const d of drops) {
        this.addItem(d.id, d.count);
      }
    }
    return drops;
  }

  rollShelfLoot(random = Math.random, caps = false) {
    const drops = [];
    const primary = random();
    if (primary < 0.26) drops.push({ id: 'canned_food', count: 1 + (random() < 0.35 ? 1 : 0) });
    else if (primary < 0.48) drops.push({ id: 'water', count: 1 + (random() < 0.3 ? 1 : 0) });
    else if (primary < 0.64) drops.push({ id: 'bandage', count: 1 + (random() < 0.3 ? 1 : 0) });
    else if (primary < 0.76) drops.push({ id: 'antibiotics', count: 1 });
    else if (primary < 0.88) drops.push({ id: 'pills', count: 1 });
    else drops.push({ id: 'book', count: 1 });

    const secondary = random();
    if (secondary < 0.14) {
      const bagRoll = random();
      drops.push({ id: bagRoll < 0.55 ? 'school_bag' : bagRoll < 0.86 ? 'hiking_bag' : 'military_bag', count: 1 });
    } else if (secondary < 0.36) {
      drops.push({ id: 'nails', count: 4 + Math.floor(random() * 6) });
    } else if (secondary < 0.54) {
      drops.push({ id: 'cloth', count: 2 + Math.floor(random() * 3) });
    } else if (secondary < 0.72) {
      const ar = random();
      drops.push({ id: ar < 0.5 ? 'ammo_pistol' : ar < 0.8 ? 'ammo_rifle' : 'ammo_shotgun', count: ar < 0.8 ? 6 : 3 });
    } else if (secondary < 0.86) {
      drops.push({ id: 'metal', count: 1 + Math.floor(random() * 2) });
    } else {
      drops.push({ id: 'cigarettes', count: 2 + Math.floor(random() * 3) });
    }
    const find = random();
    if (find < .06) drops.push({ id: 'carbine', count: 1 });
    else if (find < .13) drops.push({ id: 'revolver', count: 1 });
    else if (find < .22) drops.push({ id: 'machete', count: 1 });
    else if (find < .38) drops.push({ id: 'coffee', count: 1 });
    else if (find < .52) drops.push({ id: 'jerky', count: 2 });
    if (random() < 0.30) drops.push({ id: 'battery', count: 1 });
    if (caps && random() < 0.45) drops.push({ id: 'bottle_cap', count: 1 + Math.floor(random() * 4) });
    return drops;
  }

  serialize() {
    return {
      backpack: this.backpack,
      slots: this.slots,
      selected: this.selected,
    };
  }

  deserialize(data) {
    this.backpack = data?.backpack && ITEMS[data.backpack]?.type === 'backpack' ? data.backpack : null;
    const size = this.getSlotCount();
    this.slots = new Array(size).fill(null);
    this.selected = Number.isInteger(data?.selected) && data.selected >= 0 && data.selected < HOTBAR_SIZE
      ? data.selected
      : 0;
    const legacyMagazines = new Set();
    if (Array.isArray(data?.slots)) {
      for (let i = 0; i < Math.min(size, data.slots.length); i++) {
        const s = data.slots[i];
        if (!s || !Object.hasOwn(ITEMS, s.id) || !Number.isInteger(s.count) || s.count <= 0) continue;
        const def = ITEMS[s.id];
        this.slots[i] = { id: s.id, count: Math.min(s.count, def.stack) };
        if (def.type === 'gun') {
          this.slots[i].ammo = clampMagazine(s.ammo, def);
          if (!Number.isInteger(s.ammo) && data.gunMag) legacyMagazines.add(s.id);
        }
      }
    }
    for (const id of legacyMagazines) {
      const selected = this.getSelectedSlot();
      const matching = (slot) => slot?.id === id;
      const slot = matching(selected) ? selected : this.slots.find(matching);
      slot.ammo = clampMagazine(data.gunMag[id] ?? ITEMS[id].magSize, ITEMS[id]);
    }
  }
}
