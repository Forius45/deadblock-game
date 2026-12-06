import { ITEMS, RECIPES } from './constants.js';

export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 27; // 0..8 hotbar, 9..26 backpack

export class Inventory {
  constructor() {
    this.slots = new Array(INVENTORY_SIZE).fill(null);
    this.selected = 0; // 0..8
    this.gunMag = {
      pistol: ITEMS.pistol.magSize,
      shotgun: ITEMS.shotgun.magSize,
      rifle: ITEMS.rifle.magSize,
    };
  }

  giveStarterKit(profession = null, isSmoker = false) {
    this.slots.fill(null);
    this.selected = 0;
    this.gunMag = {
      pistol: ITEMS.pistol.magSize,
      shotgun: ITEMS.shotgun.magSize,
      rifle: ITEMS.rifle.magSize,
    };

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
    if (isSmoker) this.addItem('cigarettes', 8);
    else this.addItem('cigarettes', 3);
  }

  getTotalWeight() {
    let w = 0;
    for (const s of this.slots) {
      if (s && ITEMS[s.id]) {
        w += (ITEMS[s.id].weight || 0.2) * s.count;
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

  addItem(itemId, count = 1) {
    const def = ITEMS[itemId];
    if (!def || count <= 0) return false;
    let remaining = count;

    // 1. Stack onto existing slots
    if (def.stack > 1) {
      for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === itemId && s.count < def.stack) {
          const add = Math.min(remaining, def.stack - s.count);
          s.count += add;
          remaining -= add;
        }
      }
    }

    // 2. Empty slots
    for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
      if (!this.slots[i]) {
        const add = Math.min(remaining, def.stack);
        this.slots[i] = { id: itemId, count: add };
        remaining -= add;
      }
    }

    return remaining < count;
  }

  removeItem(itemId, count = 1) {
    if (this.countItem(itemId) < count) return false;
    let remaining = count;
    // Remove from backpack first, then hotbar
    for (let i = INVENTORY_SIZE - 1; i >= 0 && remaining > 0; i--) {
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
    const s = this.slots[this.selected];
    if (!s || s.count < count) return false;
    s.count -= count;
    if (s.count <= 0) this.slots[this.selected] = null;
    return true;
  }

  swapSlots(a, b) {
    if (a === b || a < 0 || b < 0 || a >= INVENTORY_SIZE || b >= INVENTORY_SIZE) return;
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

  canCraft(recipe, nearCampfire = false) {
    if (recipe.needsCampfire && !nearCampfire) return false;
    return recipe.inputs.every((req) => this.countItem(req.id) >= req.count);
  }

  craft(recipeId, nearCampfire = false) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe || !this.canCraft(recipe, nearCampfire)) return false;
    for (const req of recipe.inputs) {
      this.removeItem(req.id, req.count);
    }
    this.addItem(recipe.output.id, recipe.output.count);
    return true;
  }

  rollCrateLoot(autoAdd = false) {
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

    // Bonus PZ items: nails, cigarettes, skill books, raw food, or rare shotgun/rifle
    const rare = Math.random();
    if (rare < 0.11 && this.countItem('shotgun') === 0) {
      drops.push({ id: 'shotgun', count: 1 });
    } else if (rare >= 0.11 && rare < 0.19 && this.countItem('rifle') === 0) {
      drops.push({ id: 'rifle', count: 1 });
    } else if (rare < 0.36) {
      drops.push({ id: 'nails', count: 4 + Math.floor(Math.random() * 7) });
    } else if (rare < 0.52) {
      drops.push({ id: 'cigarettes', count: 2 + Math.floor(Math.random() * 4) });
    } else if (rare < 0.66) {
      drops.push({ id: 'book', count: 1 });
    } else if (rare < 0.80) {
      drops.push({ id: Math.random() < 0.6 ? 'raw_food' : 'dirty_water', count: 1 + Math.floor(Math.random() * 2) });
    } else {
      drops.push({ id: Math.random() < 0.5 ? 'cloth' : 'planks', count: 2 + Math.floor(Math.random() * 3) });
    }

    if (autoAdd) {
      for (const d of drops) {
        this.addItem(d.id, d.count);
      }
    }
    return drops;
  }

  serialize() {
    return {
      slots: this.slots,
      selected: this.selected,
      gunMag: this.gunMag,
    };
  }

  deserialize(data) {
    if (!data) return;
    this.slots = new Array(INVENTORY_SIZE).fill(null);
    if (Array.isArray(data.slots)) {
      for (let i = 0; i < Math.min(INVENTORY_SIZE, data.slots.length); i++) {
        const s = data.slots[i];
        if (s && ITEMS[s.id] && s.count > 0) {
          this.slots[i] = { id: s.id, count: s.count };
        }
      }
    }
    this.selected = Math.max(0, Math.min(HOTBAR_SIZE - 1, data.selected || 0));
    if (data.gunMag) {
      this.gunMag = {
        pistol: data.gunMag.pistol ?? ITEMS.pistol.magSize,
        shotgun: data.gunMag.shotgun ?? ITEMS.shotgun.magSize,
        rifle: data.gunMag.rifle ?? ITEMS.rifle.magSize,
      };
    }
  }
}
