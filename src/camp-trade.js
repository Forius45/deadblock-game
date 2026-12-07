export const CAPS = 'bottle_cap';
export const SUPPLY_OFFER = { id: 'canned_food', count: 1, price: 4 };

export const CAMP_SHOPS = {
  supply: {
    title: 'Припасы Лиды',
    buy: [['water', 1, 4], ['canned_food', 1, 5], ['bandage', 1, 3], ['antibiotics', 1, 11],
      ['battery', 1, 6], ['hiking_bag', 1, 26], ['fuel_can', 1, 15]],
    sell: [['cloth', 2, 3], ['canned_food', 1, 2], ['raw_food', 2, 4], ['book', 1, 4]],
  },
  armory: {
    title: 'Оружейная Семёна',
    buy: [['machete', 1, 18], ['revolver', 1, 30], ['shotgun', 1, 42], ['carbine', 1, 65],
      ['ammo_pistol', 12, 8], ['ammo_shotgun', 6, 9], ['ammo_rifle', 12, 10]],
    sell: [['metal', 2, 5], ['nails', 8, 3], ['ammo_pistol', 12, 3], ['ammo_rifle', 12, 4]],
  },
};

export function tradeRecipe(itemId, count, price, buying) {
  return buying
    ? { inputs: [{ id: CAPS, count: price }], output: { id: itemId, count } }
    : { inputs: [{ id: itemId, count }], output: { id: CAPS, count: price } };
}
