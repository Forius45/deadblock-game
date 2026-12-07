import { BLOCK } from '../constants.js';

const bounds = [-160, -112, 160, 144];
const avenues = [-126, -82, -42, 8, 47, 86, 126];
const crossStreets = [-85, -48, -9, 25, 72, 106, 136];
const crossings = new Set([-82, 8, 86]);
const roads = [];
const areas = [];
const buildings = [];
const props = [];

const rectangle = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const road = (points, width, bridge = false, kind = 'street') =>
  roads.push([roads.length + 1, kind, width, bridge, points]);
const area = (type, x0, z0, x1, z1) => areas.push([type, rectangle(x0, z0, x1, z1)]);
const building = (type, floors, x0, z0, x1, z1) =>
  buildings.push([buildings.length + 1, type, floors, rectangle(x0, z0, x1, z1)]);

// The river and its three bridge approaches follow the same street network.
areas.push(['water', [[-160, 42], [-115, 40], [-70, 47], [-24, 43], [27, 38], [72, 43], [118, 49], [160, 44],
  [160, 62], [116, 67], [71, 61], [28, 57], [-24, 64], [-72, 65], [-116, 56], [-160, 60]]]);
for (const x of avenues) {
  const width = crossings.has(x) ? 4 : 2.5;
  road([[x, -112], [x, 30]], width);
  road([[x, 72], [x, 144]], width);
  if (crossings.has(x)) road([[x, 30], [x, 72]], width, true);
}
for (const z of crossStreets) road([[-160, z], [160, z]], z === -9 || z === 72 ? 4 : 2.8);
road([[-146, 34], [-114, 32], [-70, 38], [-24, 34], [27, 30], [73, 35], [128, 40], [155, 35]], 1, false, 'foot');
road([[-154, -104], [-134, -92], [-101, -72], [-91, -49]], 2.8);

for (let column = 0; column < avenues.length - 1; column++) {
  for (let row = 0; row < crossStreets.length - 1; row++) {
    if (row === 3) continue; // River and its floodplain.
    const [west, east] = [avenues[column], avenues[column + 1]];
    const [north, south] = [crossStreets[row], crossStreets[row + 1]];
    const midX = Math.floor((west + east) / 2);
    const midZ = Math.floor((north + south) / 2);
    if (column === 3 && row === 2) {
      area('park', 2, 1, 23, 18);
      area('parking', 31, -2, 40, 15);
      building('public', 3, 25, 2, 31, 16);
      continue;
    }
    if (column === 2 && row === 2) {
      building('mall', 3, west + 7, north + 7, east - 8, midZ + 3);
      area('parking', west + 8, midZ + 4, east - 9, south - 5);
      continue;
    }
    const neighborhood = (column * 13 + row * 7) % 9;
    const tall = Math.abs(column - 2) < 2 && row < 3;
    building(tall ? 'public' : 'house', tall ? 4 + neighborhood % 4 : 2 + neighborhood % 2,
      west + 6, north + 6, midX - 2, midZ + 2);
    building('house', tall ? 4 : 2, midX + 3, north + 6, east - 6, midZ - 1);
    if (neighborhood % 3 === 0) area('park', west + 6, midZ + 4, midX, south - 5);
    else building('house', 2 + neighborhood % 3, west + 8, midZ + 5, midX - 2, south - 5);
    if (neighborhood % 2 === 0) area('parking', midX + 3, midZ + 3, east - 6, south - 5);
    else building('public', 2, midX + 3, midZ + 3, east - 6, south - 5);
  }
}

for (const x of crossings) {
  for (const z of [-78, -59, -35, -20, 1, 20, 78, 93, 112, 129]) {
    props.push([x - 6, z, [BLOCK.LAMP_POST, BLOCK.LAMP_POST, BLOCK.STREETLIGHT]]);
  }
}
for (const [x, z] of [[16, 1], [-30, -15], [38, 77], [-73, 78], [91, 112]]) {
  props.push([x, z, [BLOCK.TRANSIT_STOP]], [x + 1, z, [BLOCK.BENCH]]);
}
for (const [x, z] of [[14, 14], [-1, 14], [23, 75], [61, -42], [-32, 75], [-111, -46]]) {
  props.push([x, z, [BLOCK.PLANTER]], [x + 1, z, [BLOCK.RECYCLING_BIN]]);
}
props.push([15, 5, [BLOCK.LAMP_POST, BLOCK.LAMP_POST, BLOCK.STREETLIGHT]]);

export default { bounds, roads, areas, buildings, props };
