import * as THREE from 'three';
import { BLOCK_INFO, ITEMS } from './constants.js';

// 8x8 grid of 64x64 HD pixel-art tiles = 512x512 single atlas (~1 MB VRAM, 16x more pixels per block, 0 FPS drop!)
export const ATLAS_TILES = 8;
export const MODEL_ATLAS_TILE = 41;
export const TILE_PX = 64;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function shadeRgb(hex, d) {
  const r = clampByte(((hex >> 16) & 255) + d);
  const g = clampByte(((hex >> 8) & 255) + d);
  const b = clampByte((hex & 255) + d);
  return `rgb(${r},${g},${b})`;
}

// Fast multi-scale pixel grain using ImageData (super fast at startup, rich micro-detail)
function fillGrainTile(ctx, rand, baseHex, fineVar = 14, coarseVar = 16, blockScale = 2) {
  const size = TILE_PX;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const br = (baseHex >> 16) & 255;
  const bg = (baseHex >> 8) & 255;
  const bb = baseHex & 255;

  const grid = Math.ceil(size / blockScale);
  const coarse = new Int16Array(grid * grid);
  for (let i = 0; i < coarse.length; i++) {
    coarse[i] = Math.floor((rand() - 0.5) * 2 * coarseVar);
  }

  for (let y = 0; y < size; y++) {
    const gy = (y / blockScale) | 0;
    for (let x = 0; x < size; x++) {
      const gx = (x / blockScale) | 0;
      const d = coarse[gy * grid + gx] + Math.floor((rand() - 0.5) * 2 * fineVar);
      const p = (y * size + x) * 4;
      data[p] = clampByte(br + d);
      data[p + 1] = clampByte(bg + d);
      data[p + 2] = clampByte(bb + d);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function drawTile(atlasCtx, tileIndex, drawFn) {
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = TILE_PX;
  tileCanvas.height = TILE_PX;
  const c = tileCanvas.getContext('2d');
  c.imageSmoothingEnabled = false;
  drawFn(c, mulberry32(tileIndex * 9973 + 1337), TILE_PX);

  const tx = (tileIndex % ATLAS_TILES) * TILE_PX;
  const ty = Math.floor(tileIndex / ATLAS_TILES) * TILE_PX;
  atlasCtx.drawImage(tileCanvas, tx, ty);
}

function drawCrack(c, x, y, steps, rand, color = 'rgba(20,20,22,0.75)', width = 2) {
  c.fillStyle = color;
  let cx = x;
  let cy = y;
  for (let i = 0; i < steps; i++) {
    c.fillRect(cx, cy, width, width);
    cx += Math.floor((rand() - 0.4) * 5);
    cy += Math.floor(rand() * 4);
  }
}

export function createBlockAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_TILES * TILE_PX;
  canvas.height = ATLAS_TILES * TILE_PX;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // 0: Dirt (rich layered Minecraft dirt with warm clay flecks & pebbles)
  drawTile(ctx, 0, (c, r, S) => {
    fillGrainTile(c, r, 0x865d3f, 12, 16, 4);
    for (let i = 0; i < 60; i++) {
      const x = Math.floor(r() * (S - 4));
      const y = Math.floor(r() * (S - 4));
      const w = 2 + Math.floor(r() * 4);
      const h = 2 + Math.floor(r() * 3);
      c.fillStyle = r() < 0.52 ? '#5e3e27' : '#a87c56';
      c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(255,235,205,0.10)';
      c.fillRect(x, y, w, 1);
    }
    for (let i = 0; i < 16; i++) {
      const x = Math.floor(r() * (S - 4));
      const y = Math.floor(r() * (S - 4));
      c.fillStyle = '#9e9b95';
      c.fillRect(x, y, 3, 2);
      c.fillStyle = '#696661';
      c.fillRect(x, y + 2, 3, 1);
    }
  });

  // 1: Grass Top (lush vibrant Faithful Minecraft grass with pixel blades & highlights)
  drawTile(ctx, 1, (c, r, S) => {
    fillGrainTile(c, r, 0x61993c, 10, 15, 4);
    for (let i = 0; i < 120; i++) {
      const x = Math.floor(r() * (S - 2));
      const y = Math.floor(r() * (S - 4));
      c.fillStyle = r() < 0.45 ? '#48782b' : '#78b54a';
      c.fillRect(x, y, 2, 4);
      if (r() < 0.4) {
        c.fillStyle = '#97cf5d';
        c.fillRect(x, y, 2, 1);
      }
    }
    // Tiny subtle golden/emerald clover flecks
    for (let i = 0; i < 10; i++) {
      c.fillStyle = r() < 0.7 ? '#83c44b' : '#d6c86b';
      c.fillRect(Math.floor(r() * (S - 2)), Math.floor(r() * (S - 2)), 2, 2);
    }
  });

  // 2: Grass Side (iconic crisp Minecraft grass lip over rich brown dirt)
  drawTile(ctx, 2, (c, r, S) => {
    fillGrainTile(c, r, 0x865d3f, 12, 16, 4);
    for (let i = 0; i < 44; i++) {
      c.fillStyle = r() < 0.5 ? '#5e3e27' : '#a87c56';
      c.fillRect(Math.floor(r() * (S - 4)), 20 + Math.floor(r() * (S - 22)), 4, 2);
    }
    for (let i = 0; i < 10; i++) {
      c.fillStyle = '#999690';
      c.fillRect(Math.floor(r() * (S - 3)), 22 + Math.floor(r() * (S - 25)), 3, 2);
    }
    // Crisp jagged Minecraft grass overhang with sunlit top & shaded drop shadow
    for (let x = 0; x < S; x += 2) {
      const depth = 12 + Math.floor(Math.sin(x * 0.42) * 3.5 + r() * 7);
      for (let y = 0; y < depth; y += 2) {
        const topBoost = y < 4 ? 14 : 0;
        c.fillStyle = shadeRgb(0x61993c, topBoost + Math.floor((r() - 0.5) * 22));
        c.fillRect(x, y, 2, 2);
      }
      c.fillStyle = '#385e1f';
      c.fillRect(x, depth, 2, 2);
      c.fillStyle = 'rgba(25,15,8,0.38)';
      c.fillRect(x, depth + 2, 2, 2);
    }
  });

  // 3: Asphalt (rich weathered dark tarmac with oil sheen, aggregate pebbles & realistic fissures)
  drawTile(ctx, 3, (c, r, S) => {
    fillGrainTile(c, r, 0x383c41, 10, 9, 2);
    // Subtle dark tire-wear tracks
    c.fillStyle = 'rgba(18,20,24,0.16)';
    c.fillRect(10, 0, 12, S);
    c.fillRect(42, 0, 12, S);
    for (let i = 0; i < 140; i++) {
      c.fillStyle = r() < 0.48 ? '#4e535b' : r() < 0.8 ? '#272a2f' : '#636870';
      c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 2, r() < 0.35 ? 2 : 1);
    }
    drawCrack(c, 12, 6, 12, r, '#1d1f23', 1);
    drawCrack(c, 46, 28, 11, r, '#1d1f23', 1);
    // Tiny moss speck in crack
    c.fillStyle = 'rgba(82,126,52,0.45)';
    c.fillRect(14, 14, 3, 2);
  });

  // 4: Asphalt with weathered painted yellow highway stripe & chipped edge
  drawTile(ctx, 4, (c, r, S) => {
    fillGrainTile(c, r, 0x383c41, 10, 9, 2);
    for (let i = 0; i < 70; i++) {
      c.fillStyle = r() < 0.5 ? '#4c5058' : '#26292e';
      c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 2, 1);
    }
    for (let y = 5; y < S - 5; y++) {
      for (let x = 26; x < 38; x++) {
        if (r() > 0.10) {
          c.fillStyle = shadeRgb(0xe0b43c, Math.floor((r() - 0.5) * 20));
          c.fillRect(x, y, 1, 1);
        }
      }
    }
    c.fillStyle = 'rgba(255,248,200,0.28)';
    c.fillRect(28, 5, 2, S - 10);
    c.fillStyle = 'rgba(20,18,14,0.25)';
    c.fillRect(37, 5, 1, S - 10);
  });

  // 5: Cobblestone (classic interlocking irregular Minecraft cobblestone with highlights & mortar!)
  drawTile(ctx, 5, (c, r, S) => {
    fillGrainTile(c, r, 0x4b4e52, 8, 6, 2); // mortar crevices
    const stones = [
      [1, 1, 20, 14], [23, 1, 24, 14], [49, 1, 14, 14],
      [1, 17, 13, 14], [16, 17, 26, 14], [44, 17, 19, 14],
      [1, 33, 24, 14], [27, 33, 19, 14], [48, 33, 15, 14],
      [1, 49, 17, 14], [20, 49, 25, 14], [47, 49, 16, 14],
    ];
    for (const [x, y, w, h] of stones) {
      const d = Math.floor((r() - 0.5) * 28);
      c.fillStyle = shadeRgb(0x84878c, d);
      c.fillRect(x + 1, y + 1, w - 2, h - 2);
      // Inner stone texture
      for (let k = 0; k < 14; k++) {
        c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.16)';
        c.fillRect(x + 2 + Math.floor(r() * (w - 4)), y + 2 + Math.floor(r() * (h - 4)), 2, 2);
      }
      // Crisp 3D bevel highlight & shadow
      c.fillStyle = 'rgba(255,255,255,0.28)';
      c.fillRect(x + 1, y + 1, w - 2, 2);
      c.fillRect(x + 1, y + 1, 2, h - 2);
      c.fillStyle = 'rgba(25,27,30,0.42)';
      c.fillRect(x + 1, y + h - 3, w - 2, 2);
      c.fillRect(x + w - 3, y + 1, 2, h - 2);
    }
  });

  // 6: Brick (gorgeous clean Minecraft terracotta bricks with warm color variety & bright mortar)
  drawTile(ctx, 6, (c, r, S) => {
    fillGrainTile(c, r, 0xb8b2a8, 7, 5, 2); // crisp light Minecraft mortar
    const brickH = 16;
    const brickW = 32;
    const palette = [0x9e4b3a, 0xa85540, 0x8f4032, 0xb05d46, 0x944638];
    for (let row = 0; row < 4; row++) {
      const y = row * brickH;
      const off = row % 2 === 0 ? 0 : 16;
      for (let col = -1; col < 3; col++) {
        const x = col * brickW + off;
        const base = palette[Math.floor(r() * palette.length)];
        c.fillStyle = shadeRgb(base, Math.floor((r() - 0.5) * 14));
        c.fillRect(x + 2, y + 2, brickW - 4, brickH - 4);
        // Subtle clay grain inside each brick
        for (let k = 0; k < 20; k++) {
          c.fillStyle = r() < 0.5 ? 'rgba(45,15,10,0.14)' : 'rgba(255,215,185,0.14)';
          c.fillRect(
            x + 3 + Math.floor(r() * (brickW - 6)),
            y + 3 + Math.floor(r() * (brickH - 6)),
            2,
            2
          );
        }
        // Crisp sunlit top/left bevel & deep bottom/right edge
        c.fillStyle = 'rgba(255,220,190,0.26)';
        c.fillRect(x + 2, y + 2, brickW - 4, 2);
        c.fillRect(x + 2, y + 2, 2, brickH - 4);
        c.fillStyle = 'rgba(45,15,10,0.34)';
        c.fillRect(x + 2, y + brickH - 4, brickW - 4, 2);
        c.fillRect(x + brickW - 4, y + 2, 2, brickH - 4);
      }
    }
  });

  // 7: Smooth Architectural Stone / Concrete Blocks (weathered urban concrete with rain streaks & form ties)
  drawTile(ctx, 7, (c, r, S) => {
    fillGrainTile(c, r, 0x9aa0a6, 9, 10, 2);
    // Subtle vertical rain weathering streaks
    for (let i = 0; i < 12; i++) {
      c.fillStyle = 'rgba(46,52,56,0.12)';
      c.fillRect(Math.floor(r() * (S - 3)), 2, 2 + Math.floor(r() * 3), 14 + Math.floor(r() * 32));
    }
    // Clean beveled architectural panels
    c.fillStyle = '#656a70';
    c.fillRect(0, 0, S, 2);
    c.fillRect(0, 31, S, 2);
    c.fillRect(0, 0, 2, 32);
    c.fillRect(32, 32, 2, 32);
    // Crisp top highlights & bottom shadow lip
    c.fillStyle = 'rgba(255,255,255,0.28)';
    c.fillRect(2, 2, S - 4, 2);
    c.fillRect(2, 33, S - 4, 2);
    c.fillStyle = 'rgba(24,28,32,0.18)';
    c.fillRect(0, 29, S, 2);
    c.fillRect(0, S - 2, S, 2);
    drawCrack(c, 42, 6, 8, r, 'rgba(38,42,46,0.42)', 1);
    // Architectural form-tie rivets
    for (const [rx, ry] of [[8, 15], [52, 15], [16, 47], [46, 47]]) {
      c.fillStyle = '#5d6268';
      c.fillRect(rx, ry, 3, 3);
      c.fillStyle = 'rgba(255,255,255,0.25)';
      c.fillRect(rx, ry + 3, 3, 1);
    }
  });

  // 8: Oak Wood Log Side (deeply sculpted classic Minecraft oak bark!)
  drawTile(ctx, 8, (c, r, S) => {
    fillGrainTile(c, r, 0x6b4e31, 10, 10, 2);
    for (let x = 0; x < S; x += 4) {
      const ridge = (x / 4) % 2 === 0;
      for (let y = 0; y < S; y += 2) {
        const wave = Math.sin(y * 0.25 + x * 0.5) * 8;
        const d = (ridge ? 14 : -18) + wave + Math.floor((r() - 0.5) * 14);
        c.fillStyle = shadeRgb(0x63472c, d);
        c.fillRect(x, y, ridge ? 3 : 2, 2);
      }
    }
    for (let i = 0; i < 14; i++) {
      c.fillStyle = '#382515';
      c.fillRect(Math.floor(r() * (S - 4)), Math.floor(r() * S), 4, 2);
    }
  });

  // 9: Oak Wood Log Top (warm heartwood rings + dark bark border)
  drawTile(ctx, 9, (c, r, S) => {
    fillGrainTile(c, r, 0xa88454, 8, 8, 2);
    c.strokeStyle = '#4f3720';
    c.lineWidth = 6;
    c.strokeRect(3, 3, S - 6, S - 6);
    c.strokeStyle = '#735334';
    c.lineWidth = 2;
    c.strokeRect(7, 7, S - 14, S - 14);
    for (let rad = 5; rad <= 20; rad += 5) {
      c.strokeStyle = rad % 2 === 0 ? '#7d5c37' : '#8f6b41';
      c.lineWidth = 2;
      c.strokeRect(S / 2 - rad, S / 2 - rad, rad * 2, rad * 2);
    }
  });

  // 10: Oak Leaves (vibrant layered Minecraft leaf clusters with sunlit highlights!)
  drawTile(ctx, 10, (c, r, S) => {
    c.clearRect(0, 0, S, S);
    for (let i = 0; i < 270; i++) {
      const x = Math.floor(r() * (S - 5));
      const y = Math.floor(r() * (S - 5));
      const w = 4 + Math.floor(r() * 4);
      const h = 4 + Math.floor(r() * 4);
      const d = Math.floor((r() - 0.5) * 34);
      c.fillStyle = shadeRgb(0x47822e, d);
      c.fillRect(x, y, w, h);
      c.fillStyle = shadeRgb(0x6eb043, d);
      c.fillRect(x, y, w, 2);
      c.fillStyle = shadeRgb(0x2e591c, d);
      c.fillRect(x, y + h - 1, w, 1);
    }
  });

  // 11: Oak Planks (gorgeous warm golden Minecraft oak planks with silky woodgrain & bevels!)
  drawTile(ctx, 11, (c, r, S) => {
    fillGrainTile(c, r, 0xc2985d, 8, 6, 2);
    const plankH = 16;
    const plankTints = ['#c49a5e', '#b88e54', '#cca266', '#b3884e'];
    for (let row = 0; row < 4; row++) {
      const y = row * plankH;
      c.fillStyle = plankTints[row];
      c.fillRect(0, y + 1, S, plankH - 2);
      // Warm horizontal woodgrain streaks
      for (let g = 0; g < 20; g++) {
        c.fillStyle = r() < 0.5 ? 'rgba(92,60,28,0.18)' : 'rgba(255,232,185,0.20)';
        c.fillRect(
          Math.floor(r() * S),
          y + 2 + Math.floor(r() * (plankH - 4)),
          10 + Math.floor(r() * 22),
          1
        );
      }
      // Crisp sunlit top bevel & warm dark groove
      c.fillStyle = 'rgba(255,235,195,0.32)';
      c.fillRect(0, y + 2, S, 2);
      c.fillStyle = '#694926';
      c.fillRect(0, y, S, 2);
      // Vertical plank joint with subtle bevel & dowel pegs
      const jx = ((row * 21 + 16) % (S - 14)) + 7;
      c.fillRect(jx, y, 2, plankH);
      c.fillStyle = 'rgba(255,235,195,0.22)';
      c.fillRect(jx + 2, y + 2, 1, plankH - 3);
      c.fillStyle = '#4a3319';
      c.fillRect(jx - 4, y + 5, 2, 2);
      c.fillRect(jx - 4, y + 11, 2, 2);
      c.fillRect(jx + 4, y + 5, 2, 2);
      c.fillRect(jx + 4, y + 11, 2, 2);
    }
  });

  // 12: Barricade (crisp fortified oak cross-beams + riveted iron strap)
  drawTile(ctx, 12, (c, r, S) => {
    fillGrainTile(c, r, 0x7d5732, 10, 10, 2);
    for (let y = 0; y < S; y += 16) {
      c.fillStyle = '#472f19';
      c.fillRect(0, y, S, 2);
      c.fillStyle = 'rgba(255,225,180,0.18)';
      c.fillRect(0, y + 2, S, 2);
    }
    for (let i = 0; i < S; i++) {
      c.fillStyle = '#b0824d';
      c.fillRect(i - 4, i - 4, 8, 8);
      c.fillRect(S - 4 - i, i - 4, 8, 8);
      c.fillStyle = '#54381d';
      c.fillRect(i - 4, i + 4, 8, 2);
    }
    // Steel reinforcement bar with bolts
    c.fillStyle = '#4a5159';
    c.fillRect(0, 22, S, 20);
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.fillRect(0, 24, S, 2);
    c.fillStyle = '#282c30';
    c.fillRect(0, 22, S, 2);
    c.fillRect(0, 40, S, 2);
    for (let i = 0; i < 16; i++) {
      c.fillStyle = shadeRgb(0x964b26, Math.floor((r() - 0.5) * 24));
      c.fillRect(Math.floor(r() * (S - 4)), 26 + Math.floor(r() * 12), 4, 2);
    }
    for (const bx of [6, 20, 42, 56]) {
      c.fillStyle = '#1f2226';
      c.fillRect(bx - 1, 29, 6, 6);
      c.fillStyle = '#dce2e8';
      c.fillRect(bx, 30, 4, 4);
    }
  });

  // 13: Industrial Iron / Rusty Metal Block
  drawTile(ctx, 13, (c, r, S) => {
    fillGrainTile(c, r, 0x767d85, 10, 10, 2);
    for (let i = 0; i < 34; i++) {
      c.fillStyle = shadeRgb(0x964c28, Math.floor((r() - 0.5) * 28));
      const rw = 3 + Math.floor(r() * 7);
      const rh = 2 + Math.floor(r() * 5);
      const x = Math.floor(r() * (S - rw));
      const y = Math.floor(r() * (S - rh));
      // Narrow runoff beneath the pit, with bright exposed steel on the upper lip.
      c.fillRect(x, y, rw, rh);
      c.fillStyle = 'rgba(95,54,30,0.44)';
      c.fillRect(x + 1, y + rh, 1 + Math.floor(r() * 2), 2 + Math.floor(r() * 8));
      c.fillStyle = 'rgba(219,201,164,0.42)';
      c.fillRect(x + 1, y - 1, Math.max(1, rw - 3), 1);
    }
    c.fillStyle = '#383d42';
    c.fillRect(0, 0, S, 2);
    c.fillRect(0, 0, 2, S);
    c.fillRect(0, S - 2, S, 2);
    c.fillRect(S - 2, 0, 2, S);
    c.fillStyle = 'rgba(255,255,255,0.26)';
    c.fillRect(2, 2, S - 4, 2);
    c.fillRect(2, 2, 2, S - 4);
    for (const [rx, ry] of [[6, 6], [54, 6], [6, 54], [54, 54], [30, 6], [30, 54]]) {
      c.fillStyle = '#2d3136';
      c.fillRect(rx, ry, 4, 4);
      c.fillStyle = '#cfd6de';
      c.fillRect(rx, ry, 3, 3);
    }
  });

  // 14: Supply Crate (detailed oak supply chest with riveted steel corners & golden cross emblem)
  drawTile(ctx, 14, (c, r, S) => {
    fillGrainTile(c, r, 0xa87d45, 9, 8, 2);
    for (let y = 12; y < S - 12; y += 10) {
      c.fillStyle = '#694a24';
      c.fillRect(8, y, S - 16, 2);
      c.fillStyle = 'rgba(255,230,175,0.18)';
      c.fillRect(8, y + 2, S - 16, 1);
    }
    for (let i = 8; i < S - 14; i++) {
      c.fillStyle = '#805c2e';
      c.fillRect(i, i, 6, 4);
    }
    c.fillStyle = '#664622';
    c.fillRect(0, 0, S, 8);
    c.fillRect(0, S - 8, S, 8);
    c.fillRect(0, 0, 8, S);
    c.fillRect(S - 8, 0, 8, S);
    c.fillStyle = 'rgba(255,230,175,0.26)';
    c.fillRect(2, 2, S - 4, 2);
    c.fillRect(2, 2, 2, S - 4);
    // Steel corner brackets
    for (const [cx, cy] of [[0, 0], [S - 10, 0], [0, S - 10], [S - 10, S - 10]]) {
      c.fillStyle = '#474d54';
      c.fillRect(cx, cy, 10, 10);
      c.fillStyle = '#cfd6de';
      c.fillRect(cx + 3, cy + 3, 3, 3);
    }
    // Bright amber supply emblem
    c.fillStyle = '#2b2010';
    c.fillRect(18, 18, 28, 28);
    c.fillStyle = '#f5c538';
    c.fillRect(20, 20, 24, 24);
    c.fillStyle = '#fff3a8';
    c.fillRect(20, 20, 24, 3);
    c.fillStyle = '#2c2010';
    c.fillRect(29, 24, 6, 16);
    c.fillRect(24, 29, 16, 6);
  });

  // 15: Torch texture
  drawTile(ctx, 15, (c, r, S) => {
    fillGrainTile(c, r, 0x7d5830, 10, 8, 2);
    c.fillStyle = '#ff6600';
    c.fillRect(16, 4, 32, 24);
    c.fillStyle = '#ffbb22';
    c.fillRect(20, 8, 24, 16);
    c.fillStyle = '#fff8aa';
    c.fillRect(26, 12, 12, 8);
  });

  // 16: Campfire embers/glowing flame
  drawTile(ctx, 16, (c, r, S) => {
    fillGrainTile(c, r, 0x4a2c17, 12, 12, 2);
    c.fillStyle = '#d93800';
    c.fillRect(8, 8, 48, 48);
    c.fillStyle = '#ff7700';
    c.fillRect(14, 14, 36, 36);
    c.fillStyle = '#ffcc22';
    c.fillRect(20, 20, 24, 24);
    c.fillStyle = '#fff7a8';
    c.fillRect(26, 26, 12, 12);
    for (let i = 0; i < 20; i++) {
      c.fillStyle = r() < 0.5 ? '#ffaa00' : '#ffee66';
      c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 2, 2);
    }
  });

  // 17: Minecraft Oak Door — BOTTOM HALF (solid carved oak planks, hinges, recessed panels)
  drawTile(ctx, 17, (c, r, S) => {
    fillGrainTile(c, r, 0xa87b47, 8, 6, 2);
    // Vertical plank grooves
    for (const x of [16, 32, 48]) {
      c.fillStyle = '#634321';
      c.fillRect(x, 0, 2, S);
    }
    // Outer oak stiles & bottom rail
    c.fillStyle = '#7c562c';
    c.fillRect(0, 0, 8, S);
    c.fillRect(S - 8, 0, 8, S);
    c.fillRect(0, S - 8, S, 8);
    c.fillStyle = '#472e15';
    c.fillRect(0, 0, 2, S);
    c.fillRect(S - 2, 0, 2, S);
    c.fillRect(0, S - 2, S, 2);
    // Two recessed decorative lower panels
    for (const px of [12, 34]) {
      c.fillStyle = '#5c3c1d';
      c.fillRect(px, 10, 18, 42);
      c.fillStyle = '#bd8e57';
      c.fillRect(px + 3, 13, 12, 36);
      c.fillStyle = 'rgba(255,235,195,0.24)';
      c.fillRect(px + 3, 13, 12, 2);
    }
    // Iron bottom hinge on left
    c.fillStyle = '#33383e';
    c.fillRect(0, 38, 10, 10);
    c.fillStyle = '#8b949e';
    c.fillRect(3, 41, 4, 4);
  });

  // 18: Clean Minecraft Glass (crisp framed pane with classic diagonal pixel sparkle!)
  drawTile(ctx, 18, (c, r, S) => {
    c.fillStyle = 'rgba(185, 228, 245, 0.24)';
    c.fillRect(0, 0, S, S);
    // Crisp glass border frame
    c.fillStyle = '#b4d8e6';
    c.fillRect(0, 0, S, 3);
    c.fillRect(0, S - 3, S, 3);
    c.fillRect(0, 0, 3, S);
    c.fillRect(S - 3, 0, 3, S);
    c.fillStyle = '#6c8b99';
    c.fillRect(0, 0, S, 1);
    c.fillRect(0, S - 1, S, 1);
    c.fillRect(0, 0, 1, S);
    c.fillRect(S - 1, 0, 1, S);
    // Classic Minecraft diagonal white pixel glints
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = 0; i < 8; i++) {
      c.fillRect(10 + i * 2, 16 - i * 1, 2, 2);
      c.fillRect(38 + i * 2, 48 - i * 1, 2, 2);
    }
    c.fillRect(12, 44, 4, 4);
    c.fillRect(48, 12, 4, 4);
  });

  // 19: Wrecked Car Body (crisp weathered metallic blue body + rust + bumper + headlight)
  drawTile(ctx, 19, (c, r, S) => {
    fillGrainTile(c, r, 0x3f647a, 10, 8, 2);
    c.fillStyle = 'rgba(235,232,220,0.55)';
    c.fillRect(0, 28, S, 6);
    for (let i = 0; i < 32; i++) {
      c.fillStyle = shadeRgb(0x944824, Math.floor((r() - 0.5) * 28));
      c.fillRect(Math.floor(r() * (S - 6)), Math.floor(r() * (S - 6)), 6, 4);
    }
    c.fillStyle = '#25292e';
    c.fillRect(0, 50, S, 14);
    for (let vx = 18; vx < 46; vx += 6) {
      c.fillStyle = '#15171a';
      c.fillRect(vx, 53, 4, 8);
    }
    c.fillStyle = '#f0de86';
    c.fillRect(4, 16, 12, 8);
    c.fillStyle = '#ffffff';
    c.fillRect(6, 18, 4, 3);
  });

  // 20: Bedrock (dark indestructible stone)
  drawTile(ctx, 20, (c, r, S) => {
    fillGrainTile(c, r, 0x2a2a30, 18, 22, 4);
    for (let i = 0; i < 28; i++) {
      c.fillStyle = r() < 0.5 ? '#121216' : '#4a4a54';
      c.fillRect(Math.floor(r() * (S - 6)), Math.floor(r() * (S - 6)), 6, 4);
    }
  });

  // 21: Minecraft Oak Door — TOP HALF (iconic 4-pane windowed oak door + iron handle & hinge!)
  drawTile(ctx, 21, (c, r, S) => {
    fillGrainTile(c, r, 0xa87b47, 8, 6, 2);
    // Outer frame
    c.fillStyle = '#7c562c';
    c.fillRect(0, 0, S, 8);
    c.fillRect(0, 0, 8, S);
    c.fillRect(S - 8, 0, 8, S);
    c.fillRect(0, S - 12, S, 12);
    c.fillStyle = '#472e15';
    c.fillRect(0, 0, S, 2);
    c.fillRect(0, 0, 2, S);
    c.fillRect(S - 2, 0, 2, S);
    // Cut out 4 crisp Minecraft door windows (transparent!)
    const panes = [
      [12, 10, 17, 16],
      [35, 10, 17, 16],
      [12, 30, 17, 16],
      [35, 30, 17, 16],
    ];
    for (const [px, py, pw, ph] of panes) {
      c.fillStyle = '#4f3318';
      c.fillRect(px - 2, py - 2, pw + 4, ph + 4);
      c.clearRect(px, py, pw, ph);
      // Subtle translucent pane glint
      c.fillStyle = 'rgba(210, 240, 255, 0.22)';
      c.fillRect(px, py, pw, ph);
    }
    // Iron upper hinge on left
    c.fillStyle = '#33383e';
    c.fillRect(0, 14, 10, 10);
    c.fillStyle = '#8b949e';
    c.fillRect(3, 17, 4, 4);
    // Bright iron door handle near bottom-right of upper half (classic waist height!)
    c.fillStyle = '#2b3036';
    c.fillRect(48, 50, 12, 12);
    c.fillStyle = '#e2e8f0';
    c.fillRect(50, 54, 9, 4);
  });

  // 22: Classic Minecraft Red Bed / Sleeping Bag (white pillow + stitched red quilt + oak frame!)
  drawTile(ctx, 22, (c, r, S) => {
    fillGrainTile(c, r, 0xb82e2a, 10, 8, 2);
    // Crisp white pillow at top
    c.fillStyle = '#e8edf2';
    c.fillRect(6, 4, S - 12, 18);
    c.fillStyle = '#c4cdd6';
    c.fillRect(6, 18, S - 12, 4);
    // Quilt fold & stitching
    c.fillStyle = '#d94540';
    c.fillRect(4, 24, S - 8, 8);
    c.fillStyle = '#8a1e1b';
    c.fillRect(4, 32, S - 8, 2);
    // Oak wood frame border
    c.fillStyle = '#7c5329';
    c.fillRect(0, 0, S, 4);
    c.fillRect(0, S - 5, S, 5);
    c.fillRect(0, 0, 4, S);
    c.fillRect(S - 4, 0, 4, S);
  });

  // 23: Pale fabric and light lenses
  drawTile(ctx, 23, (c, r, S) => {
    fillGrainTile(c, r, 0xeaeef2, 6, 5, 2);
    c.strokeStyle = '#c2cad4';
    c.lineWidth = 3;
    c.strokeRect(2, 2, S - 4, S - 4);
    c.fillStyle = '#ffffff';
    c.fillRect(8, 8, S - 16, 10);
  });

  drawTile(ctx, 24, (c, r, S) => {
    fillGrainTile(c, r, 0x858782, 14, 11, 2);
    c.fillStyle = '#5e625f';
    c.fillRect(0, 0, S, 2);
    c.fillRect(0, 32, S, 2);
    c.fillRect(0, 0, 2, 32);
    c.fillRect(31, 32, 2, 32);
    c.fillStyle = '#9b9e94';
    c.fillRect(3, 2, S - 3, 1);
    c.fillRect(0, 34, S, 1);
  });
  for (const [tile, stripeX] of [[25, true], [26, false]]) {
    drawTile(ctx, tile, (c, r, S) => {
      fillGrainTile(c, r, 0x414446, 11, 11, 2);
      c.fillStyle = '#d3d1bd';
      for (const off of [5, 37]) {
        if (stripeX) c.fillRect(off, 0, 14, S);
        else c.fillRect(0, off, S, 14);
      }
      for (let i = 0; i < 38; i++) {
        c.fillStyle = 'rgba(59,60,57,0.34)';
        c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 1 + Math.floor(r() * 4), 1);
      }
    });
  }
  drawTile(ctx, 27, (c, r, S) => {
    fillGrainTile(c, r, 0x4e5451, 9, 13, 2);
    c.fillStyle = '#6a6b60';
    c.fillRect(0, 0, S, 3);
    c.fillRect(0, 0, 3, S);
    c.fillStyle = '#95654d';
    for (let i = 0; i < 18; i++) c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 1 + Math.floor(r() * 4), 2);
  });
  drawTile(ctx, 28, (c, r, S) => {
    fillGrainTile(c, r, 0x3d5044, 12, 12, 2);
    for (let x = 7; x < S; x += 12) {
      c.fillStyle = '#516253';
      c.fillRect(x, 4, 3, S - 8);
      c.fillStyle = '#303f37';
      c.fillRect(x + 3, 4, 2, S - 8);
    }
  });
  drawTile(ctx, 29, (c, r, S) => {
    fillGrainTile(c, r, 0x963b33, 13, 12, 2);
    c.fillStyle = '#c7b398';
    for (let x = 0; x < S; x += 16) c.fillRect(x, 0, 7, S);
    c.fillStyle = 'rgba(42,31,23,0.38)';
    c.fillRect(0, S - 7, S, 7);
    c.fillRect(0, 3, S, 2);
  });
  drawTile(ctx, 30, (c, r, S) => {
    fillGrainTile(c, r, 0x292b29, 7, 10, 2);
    c.fillStyle = '#3b3e3b';
    for (let x = 0; x < S; x += 10) c.fillRect(x, x % 7, 3, S - 8);
  });
  drawTile(ctx, 31, (c, r, S) => {
    fillGrainTile(c, r, 0x425a63, 12, 10, 2);
    c.fillStyle = '#63808a';
    c.fillRect(6, 10, S - 10, 5);
    c.fillRect(11, 15, 5, S - 22);
    c.fillStyle = 'rgba(20,30,34,0.45)';
    c.fillRect(0, S - 11, S, 11);
  });

  // 32: Mossy Overgrown Concrete (weathered urban concrete draped in vibrant emerald moss!)
  drawTile(ctx, 32, (c, r, S) => {
    fillGrainTile(c, r, 0x828680, 11, 13, 3);
    c.fillStyle = 'rgba(30,34,30,0.32)';
    c.fillRect(0, S - 3, S, 3);
    drawCrack(c, 16, 10, 12, r, 'rgba(26,30,26,0.65)', 2);
    // Lush creeping moss streaks & hanging patches (The Last of Us urban jungle look)
    for (let x = 0; x < S; x += 4) {
      const drop = 10 + Math.floor(r() * 34);
      c.fillStyle = r() < 0.45 ? '#3e7a2c' : '#589e38';
      c.fillRect(x, 0, 4, drop);
      c.fillStyle = '#73b848';
      c.fillRect(x + 1, Math.max(0, drop - 8), 2, 6);
    }
    for (let i = 0; i < 36; i++) {
      c.fillStyle = r() < 0.5 ? '#356b24' : '#65ab3f';
      c.fillRect(Math.floor(r() * (S - 5)), Math.floor(r() * (S - 5)), 4 + Math.floor(r() * 4), 4);
    }
  });

  // 33: Mossy Overgrown Brick (aged red urban brick covered in moss & ivy)
  drawTile(ctx, 33, (c, r, S) => {
    fillGrainTile(c, r, 0x8b4436, 11, 12, 2);
    c.fillStyle = '#6c685e';
    for (let y = 0; y < S; y += 16) {
      c.fillRect(0, y, S, 2);
      const off = (y / 16) % 2 === 0 ? 0 : 16;
      for (let x = off; x < S; x += 32) c.fillRect(x, y, 2, 16);
    }
    for (let i = 0; i < 42; i++) {
      c.fillStyle = r() < 0.5 ? '#3b7328' : '#5ea33a';
      const x = Math.floor(r() * (S - 6));
      const y = Math.floor(r() * (S - 6));
      c.fillRect(x, y, 4 + Math.floor(r() * 5), 3 + Math.floor(r() * 4));
    }
  });

  // 34: Warm Residential Stucco / Plaster Wall (textured Mediterranean plaster with cracks & trim)
  drawTile(ctx, 34, (c, r, S) => {
    fillGrainTile(c, r, 0xcabca3, 10, 12, 3);
    c.fillStyle = 'rgba(120,104,84,0.24)';
    for (let i = 0; i < 24; i++) {
      c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 6 + Math.floor(r() * 12), 2);
    }
    // Exposed brick peeking through chipped plaster patch
    c.fillStyle = '#8b4636';
    c.fillRect(10, 40, 10, 6);
    c.fillRect(15, 47, 8, 5);
    drawCrack(c, 44, 12, 10, r, 'rgba(92,78,60,0.45)', 1);
    c.fillStyle = '#92836c';
    c.fillRect(0, S - 5, S, 5);
    c.fillStyle = 'rgba(255,248,232,0.22)';
    c.fillRect(0, 0, S, 2);
  });

  // 35: Hanging Jungle Vines (transparent lush hanging ivy strands!)
  drawTile(ctx, 35, (c, r, S) => {
    c.clearRect(0, 0, S, S);
    for (let strand = 0; strand < 7; strand++) {
      let x = 4 + strand * 9 + Math.floor((r() - 0.5) * 4);
      const len = 34 + Math.floor(r() * 30);
      for (let y = 0; y < len; y += 4) {
        x = Math.max(2, Math.min(S - 6, x + Math.floor((r() - 0.5) * 3)));
        c.fillStyle = '#2d5c1e';
        c.fillRect(x, y, 3, 5);
        c.fillStyle = r() < 0.45 ? '#4c8f2f' : '#6cb83e';
        c.fillRect(x - 3, y + 1, 8, 4);
        if (r() < 0.5) {
          c.fillStyle = '#89cf52';
          c.fillRect(x - 1, y + 1, 3, 2);
        }
      }
    }
  });

  // 36: Terracotta / Slate Roof Shingles (pitched residential cottage roof)
  drawTile(ctx, 36, (c, r, S) => {
    fillGrainTile(c, r, 0x6b3a2e, 10, 10, 2);
    for (let row = 0; row < 4; row++) {
      const y = row * 16;
      c.fillStyle = '#47251d';
      c.fillRect(0, y + 13, S, 3);
      c.fillStyle = '#874b3b';
      c.fillRect(0, y, S, 2);
      const shift = (row % 2) * 8;
      for (let x = shift; x < S; x += 16) {
        c.fillStyle = '#522c23';
        c.fillRect(x, y, 2, 16);
      }
    }
  });

  // 37: Stone & Iron Furnace Front (with glowing ember fire hearth!)
  drawTile(ctx, 37, (c, r, S) => {
    fillGrainTile(c, r, 0x64676a, 12, 14, 3);
    c.fillStyle = '#3b3e42';
    c.fillRect(0, 0, S, 6);
    c.fillRect(0, S - 6, S, 6);
    // Firebox opening
    c.fillStyle = '#1b1816';
    c.fillRect(10, 28, S - 20, 26);
    c.fillStyle = '#d9531e';
    c.fillRect(14, 34, S - 28, 18);
    c.fillStyle = '#ffaa22';
    c.fillRect(18, 38, S - 36, 12);
    c.fillStyle = '#fff08a';
    c.fillRect(24, 42, S - 48, 6);
    // Iron grate bars
    c.fillStyle = '#26292d';
    for (let x = 16; x < S - 14; x += 8) c.fillRect(x, 28, 3, 26);
    // Upper stove vent
    c.fillStyle = '#25282c';
    c.fillRect(14, 12, S - 28, 8);
  });

  // 38: Workbench Tabletop (carpentry grid & tools)
  drawTile(ctx, 38, (c, r, S) => {
    fillGrainTile(c, r, 0x9b6e3e, 9, 8, 2);
    c.fillStyle = '#634321';
    c.fillRect(0, 0, S, 4);
    c.fillRect(0, S - 4, S, 4);
    c.fillRect(0, 0, 4, S);
    c.fillRect(S - 4, 0, 4, S);
    // 3x3 crafting grid lines
    c.fillStyle = '#52361a';
    for (const p of [22, 42]) {
      c.fillRect(8, p, S - 16, 2);
      c.fillRect(p, 8, 2, S - 16);
    }
    // Steel wrench / saw detail
    c.fillStyle = '#adb6c2';
    c.fillRect(10, 10, 10, 4);
    c.fillRect(46, 46, 10, 5);
  });

  // 39: Reinforced Wooden Storage Chest (iron straps + brass lock)
  drawTile(ctx, 39, (c, r, S) => {
    fillGrainTile(c, r, 0x8f5f31, 9, 8, 2);
    c.fillStyle = '#59391b';
    for (let y = 12; y < S; y += 12) c.fillRect(0, y, S, 2);
    // Dark iron frame & bands
    c.fillStyle = '#2e3236';
    c.fillRect(0, 0, S, 5);
    c.fillRect(0, S - 5, S, 5);
    c.fillRect(0, 0, 5, S);
    c.fillRect(S - 5, 0, 5, S);
    c.fillRect(0, 22, S, 4);
    // Brass latch
    c.fillStyle = '#e6b840';
    c.fillRect(26, 18, 12, 14);
    c.fillStyle = '#755714';
    c.fillRect(30, 24, 4, 5);
  });

  // 40: Lush Jungle Bush & Tall Grass (vibrant emerald ferns!)
  drawTile(ctx, 40, (c, r, S) => {
    c.clearRect(0, 0, S, S);
    for (let i = 0; i < 48; i++) {
      const bx = 3 + Math.floor(r() * (S - 8));
      const bh = 16 + Math.floor(r() * 44);
      const bw = 3 + Math.floor(r() * 4);
      c.fillStyle = r() < 0.35 ? '#295d1d' : r() < 0.72 ? '#49932e' : '#74bf46';
      c.fillRect(bx, S - bh, bw, bh);
      if (r() < 0.45) {
        c.fillStyle = '#9ce060';
        c.fillRect(bx, S - bh, bw, 4);
      }
      if (r() < 0.14) {
        c.fillStyle = '#e0d26c';
        c.fillRect(bx + 1, S - bh + 4, 2, 2);
      }
    }
  });

  drawTile(ctx, MODEL_ATLAS_TILE, (c, _rand, size) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, size, size);
  });

  // 42: Police Station Facade (slate-blue ashlar masonry + crisp precinct trim band!)
  drawTile(ctx, 42, (c, r, S) => {
    fillGrainTile(c, r, 0x415872, 9, 9, 2);
    // Ashlar stone joints
    c.fillStyle = '#28384a';
    for (let y = 0; y < S; y += 16) {
      c.fillRect(0, y, S, 2);
      const shift = ((y / 16) % 2) * 16;
      for (let x = shift; x < S; x += 32) c.fillRect(x, y, 2, 16);
      c.fillStyle = 'rgba(190,218,245,0.18)';
      c.fillRect(0, y + 2, S, 2);
      c.fillStyle = '#28384a';
    }
    // Iconic horizontal white & navy precinct accent stripe across mid-band
    c.fillStyle = '#d8e1ea';
    c.fillRect(0, 26, S, 4);
    c.fillStyle = '#1f3f70';
    c.fillRect(0, 30, S, 6);
    c.fillStyle = '#d8e1ea';
    c.fillRect(0, 36, S, 2);
    // Weathered grime flecks
    for (let i = 0; i < 24; i++) {
      c.fillStyle = 'rgba(20,28,36,0.22)';
      c.fillRect(Math.floor(r() * S), Math.floor(r() * S), 3, 2);
    }
  });

  // 43: Hospital Architectural Paneling (clean weathered off-white clinical cladding + seams!)
  drawTile(ctx, 43, (c, r, S) => {
    fillGrainTile(c, r, 0xd8dcd6, 7, 7, 2);
    // Architectural cladding grid
    c.fillStyle = '#9aa4a0';
    c.fillRect(0, 0, S, 2);
    c.fillRect(0, 31, S, 2);
    c.fillRect(0, 0, 2, S);
    c.fillRect(31, 0, 2, S);
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.fillRect(2, 2, S - 4, 2);
    c.fillRect(2, 33, S - 4, 2);
    // Subtle mint-teal hospital lower trim line
    c.fillStyle = '#5c918e';
    c.fillRect(0, 56, S, 4);
    // Subtle weathering rain streaks
    for (let i = 0; i < 10; i++) {
      c.fillStyle = 'rgba(84,96,92,0.14)';
      c.fillRect(4 + Math.floor(r() * (S - 8)), 2, 2, 12 + Math.floor(r() * 24));
    }
  });

  // 44: Structural Steel I-Beam Girder (riveted dark structural steel with light rust!)
  drawTile(ctx, 44, (c, r, S) => {
    fillGrainTile(c, r, 0x454d56, 10, 9, 2);
    // Recessed vertical center web channel
    c.fillStyle = '#2d333a';
    c.fillRect(16, 0, 32, S);
    c.fillStyle = '#22272d';
    c.fillRect(16, 0, 4, S);
    c.fillStyle = 'rgba(200,215,230,0.16)';
    c.fillRect(44, 0, 3, S);
    // Outer raised steel flanges + horizontal cross stiffener
    c.fillStyle = '#5d6772';
    c.fillRect(0, 0, 14, S);
    c.fillRect(50, 0, 14, S);
    c.fillRect(14, 28, 36, 8);
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.fillRect(2, 0, 3, S);
    c.fillRect(52, 0, 3, S);
    c.fillRect(14, 28, 36, 2);
    // Rivets along flanges
    for (let ry = 6; ry < S; ry += 12) {
      for (const rx of [6, 56]) {
        c.fillStyle = '#24292e';
        c.fillRect(rx - 1, ry - 1, 5, 5);
        c.fillStyle = '#b4c0cc';
        c.fillRect(rx, ry, 3, 3);
      }
    }
    // Weathered rust patches
    for (let i = 0; i < 20; i++) {
      c.fillStyle = shadeRgb(0x964b26, Math.floor((r() - 0.5) * 26));
      c.fillRect(Math.floor(r() * (S - 5)), Math.floor(r() * (S - 4)), 5, 3);
    }
  });

  // 45: Retro Fuel Pump Face (service-station crimson housing + cream price dial!)
  drawTile(ctx, 45, (c, r, S) => {
    fillGrainTile(c, r, 0xb8352a, 9, 8, 2);
    c.fillStyle = '#7e2018';
    c.fillRect(0, 0, S, 4);
    c.fillRect(0, S - 6, S, 6);
    c.fillStyle = '#e8dfd0';
    c.fillRect(10, 10, S - 20, 22);
    c.fillStyle = '#202428';
    c.fillRect(14, 15, S - 28, 10);
    c.fillStyle = '#d6e3cc';
    for (let dx = 17; dx <= 43; dx += 6) c.fillRect(dx, 17, 4, 6);
    c.fillStyle = '#cfd6de';
    c.fillRect(8, 38, S - 16, 4);
    c.fillStyle = '#e8dfd0';
    c.fillRect(18, 46, S - 36, 10);
  });

  // 46: Skyscraper Curtain-Wall Dark Tinted Glass (sleek modern teal-navy reflection + anodized frame!)
  drawTile(ctx, 46, (c, r, S) => {
    fillGrainTile(c, r, 0x2b5566, 6, 7, 4);
    // Anodized aluminum outer curtain-wall mullions
    c.fillStyle = '#1f2830';
    c.fillRect(0, 0, S, 4);
    c.fillRect(0, S - 4, S, 4);
    c.fillRect(0, 0, 4, S);
    c.fillRect(S - 4, 0, 4, S);
    c.fillStyle = '#5c707d';
    c.fillRect(4, 4, S - 8, 2);
    c.fillRect(4, 4, 2, S - 8);
    // Sleek diagonal skyscraper sky reflections
    c.fillStyle = 'rgba(165, 225, 245, 0.34)';
    for (let i = 0; i < 42; i += 2) {
      c.fillRect(8 + i, 52 - i, 10, 2);
    }
    c.fillStyle = 'rgba(220, 245, 255, 0.45)';
    for (let i = 0; i < 18; i += 2) {
      c.fillRect(12 + i, 28 - i, 5, 2);
    }
    // Horizontal spandrel bar
    c.fillStyle = 'rgba(20, 32, 40, 0.45)';
    c.fillRect(4, 30, S - 8, 4);
  });

  drawTile(ctx, 47, (c, r, S) => {
    c.fillStyle = '#40646a';
    c.fillRect(0, 0, S, S);
    for (let i = 0; i < 140; i++) {
      const px = Math.floor(r() * S);
      const py = Math.floor(r() * S);
      c.fillStyle = i % 3 ? '#4d7174' : '#355458';
      c.fillRect(px, py, 2 + Math.floor(r() * 12), 1 + Math.floor(r() * 2));
    }
  });

  drawTile(ctx, 48, (c, r, S) => {
    c.drawImage(canvas, 3 * TILE_PX, 0, TILE_PX, TILE_PX, 0, 0, S, S);
    c.fillStyle = '#c9c7aa';
    c.fillRect(S * 0.41, 0, S * 0.17, S);
    for (let i = 0; i < 32; i++) {
      c.fillStyle = r() < .5 ? '#7e7e69' : '#aaab92';
      c.fillRect(S * (0.41 + r() * 0.15), r() * S, 1 + r() * 4, 1 + r() * 3);
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  return { texture: tex, canvas };
}

// Authentic Minecraft 8-stage block-breaking crack overlay textures (destroy_stage_0..7)
export function createBreakStageTextures() {
  const stages = [];
  const S = 32;
  const branches = [
    [16, 16, 1, 0],
    [16, 16, -1, 0],
    [16, 16, 0, 1],
    [16, 16, 0, -1],
    [16, 16, 1, 1],
    [16, 16, -1, 1],
    [16, 16, 1, -1],
    [16, 16, -1, -1],
  ];

  for (let stage = 0; stage < 8; stage++) {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const rand = mulberry32(55123);

    const len = 3 + stage * 2;
    const thickness = stage >= 5 ? 2 : 1;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.42 + stage * 0.06})`;

    for (let b = 0; b < branches.length; b++) {
      if (b > 2 + stage) break;
      let [x, y, dx, dy] = branches[b];
      for (let step = 0; step < len; step++) {
        ctx.fillRect(Math.round(x), Math.round(y), thickness, thickness);
        if (stage >= 4 && step % 3 === 1) {
          ctx.fillRect(Math.round(x - dy * 2), Math.round(y + dx * 2), 1, 1);
        }
        x += dx + (rand() - 0.5) * 1.4;
        y += dy + (rand() - 0.5) * 1.4;
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    stages.push(tex);
  }
  return stages;
}

// 64x64 HD Pixel-Art Zombie Textures ('walker' | 'runner' | 'brute')
export function createZombieTextures(variant = 'walker') {
  const isRunner = variant === 'runner' || variant === true;
  const isBrute = variant === 'brute';
  const seed = isBrute ? 13371 : isRunner ? 8881 : 4441;

  const makeTex = (draw) => {
    const c = document.createElement('canvas');
    c.width = TILE_PX;
    c.height = TILE_PX;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    draw(ctx, mulberry32(seed), TILE_PX);
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  const skinBase = isBrute ? 0x5c6659 : isRunner ? 0x8f7a72 : 0x5c7d4b;
  const shirtBase = isBrute ? 0x2a2f36 : isRunner ? 0x6b2424 : 0x2e586e;
  const pantsBase = isBrute ? 0x22262b : isRunner ? 0x2d2828 : 0x333a4e;

  const face = makeTex((ctx, r, S) => {
    fillGrainTile(ctx, r, skinBase, 14, 14, 2);
    if (isBrute) {
      // Tactical steel helmet across forehead & sides
      ctx.fillStyle = '#2d333b';
      ctx.fillRect(0, 0, S, 20);
      ctx.fillStyle = '#4a5360';
      ctx.fillRect(4, 3, S - 8, 6);
      ctx.fillStyle = '#d49d2a'; // cracked riot stripe
      ctx.fillRect(0, 14, S, 3);
    } else {
      ctx.fillStyle = 'rgba(20,16,14,0.35)';
      ctx.fillRect(8, 16, 48, 4);
      ctx.fillStyle = '#5c1818';
      ctx.fillRect(42, 8, 10, 6);
    }
    // Deep dark eye sockets
    ctx.fillStyle = '#141010';
    ctx.fillRect(10, 20, 14, 12);
    ctx.fillRect(40, 20, 14, 12);
    // Glowing eerie pupils
    ctx.fillStyle = isBrute ? '#ff7b00' : isRunner ? '#ff2424' : '#d6ff4d';
    ctx.fillRect(14, 24, 8, 4);
    ctx.fillRect(42, 24, 8, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(17, 25, 2, 2);
    ctx.fillRect(45, 25, 2, 2);
    // Nose bridge
    ctx.fillStyle = shadeRgb(skinBase, -26);
    ctx.fillRect(28, 30, 8, 8);
    // Jaw / mouth with jagged teeth & blood
    ctx.fillStyle = '#240b0b';
    ctx.fillRect(14, 42, 36, 14);
    ctx.fillStyle = '#d6ceb8';
    for (let tx = 18; tx <= 44; tx += 6) {
      ctx.fillRect(tx, 42, 4, 4);
      ctx.fillRect(tx + 1, 52, 3, 4);
    }
    ctx.fillStyle = '#8f1616';
    ctx.fillRect(18, 52, 8, 10);
    ctx.fillRect(38, 48, 8, 12);
  });

  const skin = makeTex((ctx, r, S) => {
    fillGrainTile(ctx, r, skinBase, 14, 16, 2);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = r() < 0.5 ? '#591717' : shadeRgb(skinBase, -24);
      ctx.fillRect(Math.floor(r() * (S - 8)), Math.floor(r() * (S - 6)), 8, 5);
    }
    if (isBrute) {
      // Heavy bracers
      ctx.fillStyle = '#313740';
      ctx.fillRect(0, 38, S, 16);
      ctx.fillStyle = '#5a6370';
      ctx.fillRect(0, 38, S, 3);
    }
  });

  const shirt = makeTex((ctx, r, S) => {
    fillGrainTile(ctx, r, shirtBase, 12, 12, 2);
    if (isBrute) {
      // Heavy Kevlar armor plates, MOLLE webbing & ammo pouches
      ctx.fillStyle = '#3b424d';
      ctx.fillRect(8, 10, 48, 42);
      ctx.fillStyle = '#505a68';
      ctx.fillRect(10, 12, 44, 4);
      ctx.fillStyle = '#1b1f24';
      for (let y = 18; y <= 44; y += 6) ctx.fillRect(10, y, 44, 2);
      ctx.fillRect(8, 28, 48, 4);
      ctx.fillRect(30, 10, 4, 42);
      ctx.fillStyle = '#d49d2a'; // warning shoulder stripes
      ctx.fillRect(4, 4, 12, 6);
      ctx.fillRect(48, 4, 12, 6);
      ctx.fillStyle = '#5c1818';
      ctx.fillRect(14, 14, 12, 10);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      for (let y = 0; y < S; y += 4) ctx.fillRect(0, y, S, 1);
      // Jacket collar & central zipper seam
      ctx.fillStyle = shadeRgb(shirtBase, -26);
      ctx.fillRect(30, 10, 4, S - 10);
      ctx.fillStyle = shadeRgb(shirtBase, 18);
      ctx.fillRect(18, 0, 4, 14);
      ctx.fillRect(42, 0, 4, 14);
      ctx.fillStyle = shadeRgb(skinBase, -10);
      ctx.fillRect(22, 0, 20, 10);
      ctx.fillStyle = '#4c1313';
      ctx.fillRect(10, 18, 18, 12);
      ctx.fillRect(36, 38, 18, 16);
      ctx.fillStyle = '#23201e';
      ctx.fillRect(14, 46, 12, 8);
    }
  });

  const pants = makeTex((ctx, r, S) => {
    fillGrainTile(ctx, r, pantsBase, 10, 12, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, 0, S, 6);
    ctx.fillStyle = isBrute ? '#c99b32' : '#756f62';
    ctx.fillRect(26, 0, 12, 6);
    ctx.fillStyle = isBrute ? '#3a404a' : 'rgba(62,48,34,0.5)';
    ctx.fillRect(8, 34, 20, 16);
    ctx.fillRect(36, 38, 18, 14);
  });

  return { face, skin, shirt, pants };
}

// Crisp 64x64 HD Pixel-Art Item Icons for Hotbar & Crafting UI
export function createItemIcons(atlasCanvas) {
  const icons = {};

  function makeIcon(drawFn) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    drawFn(ctx);
    return c.toDataURL();
  }

  function extractBlockTile(blockId) {
    const info = BLOCK_INFO[blockId];
    const tileIdx = info?.tile?.side ?? info?.tile?.all ?? 0;
    const tx = (tileIdx % ATLAS_TILES) * TILE_PX;
    const ty = Math.floor(tileIdx / ATLAS_TILES) * TILE_PX;
    return makeIcon((ctx) => {
      ctx.drawImage(atlasCanvas, tx, ty, TILE_PX, TILE_PX, 4, 4, 56, 56);
      ctx.strokeStyle = '#181614';
      ctx.lineWidth = 3;
      ctx.strokeRect(3, 3, 58, 58);
    });
  }

  for (const [id, item] of Object.entries(ITEMS)) {
    if (item.type === 'block' && item.blockId) {
      icons[id] = extractBlockTile(item.blockId);
    }
  }

  icons.bottle_cap = makeIcon((c) => {
    c.fillStyle = '#522d21';
    c.fillRect(11, 18, 42, 34);
    c.fillRect(16, 13, 32, 42);
    c.fillStyle = '#ad5937';
    c.fillRect(11, 23, 42, 21);
    c.fillStyle = '#d78a56';
    c.fillRect(15, 17, 34, 26);
    c.fillStyle = '#e9b985';
    c.fillRect(22, 23, 20, 4);
    c.fillRect(19, 27, 4, 9);
    c.fillStyle = '#704434';
    for (let x = 14; x < 50; x += 6) c.fillRect(x, 44, 3, 5);
  });

  // Fire Axe (64x64 HD pixel)
  icons.axe = makeIcon((c) => {
    for (let i = 0; i < 42; i += 2) {
      c.fillStyle = '#8b5a2b';
      c.fillRect(10 + i, 52 - i, 7, 7);
      c.fillStyle = '#5c3818';
      c.fillRect(10 + i, 56 - i, 7, 3);
    }
    // Red fire-axe head
    c.fillStyle = '#b82925';
    c.fillRect(28, 8, 22, 16);
    c.fillRect(36, 22, 16, 10);
    c.fillStyle = '#7e1714';
    c.fillRect(28, 18, 16, 6);
    // Sharp metallic blade bevel
    c.fillStyle = '#e4ebf2';
    c.fillRect(46, 8, 8, 22);
    c.fillRect(50, 24, 6, 8);
    c.fillStyle = '#9aa6b5';
    c.fillRect(44, 8, 3, 20);
  });

  // Pistol 9mm (64x64 HD pixel)
  icons.pistol = makeIcon((c) => {
    c.fillStyle = '#2d3238';
    c.fillRect(10, 16, 44, 14);
    c.fillStyle = '#626a75';
    c.fillRect(10, 16, 44, 6);
    c.fillStyle = '#949eab';
    c.fillRect(12, 17, 40, 2);
    // Slide serrations
    c.fillStyle = '#1d2024';
    for (let sx = 14; sx <= 22; sx += 3) c.fillRect(sx, 18, 1, 9);
    // Grip & trigger guard
    c.fillStyle = '#202328';
    c.fillRect(14, 30, 13, 22);
    c.fillStyle = '#383d45';
    c.fillRect(16, 32, 9, 18);
    c.fillStyle = '#202328';
    c.fillRect(27, 30, 10, 8);
    c.fillStyle = '#141618';
    c.fillRect(29, 31, 6, 5);
  });

  // Shotgun (64x64 HD pixel)
  icons.shotgun = makeIcon((c) => {
    // Wooden stock
    c.fillStyle = '#7d4d25';
    c.fillRect(4, 34, 20, 15);
    c.fillRect(16, 30, 12, 12);
    c.fillStyle = '#5c3618';
    c.fillRect(4, 44, 20, 5);
    // Receiver & twin barrel
    c.fillStyle = '#323740';
    c.fillRect(20, 22, 40, 11);
    c.fillStyle = '#6b737f';
    c.fillRect(20, 22, 40, 4);
    // Wooden pump grip
    c.fillStyle = '#8b5628';
    c.fillRect(32, 33, 16, 7);
    c.fillStyle = '#593416';
    for (let px = 34; px < 48; px += 3) c.fillRect(px, 34, 1, 5);
  });

  // Pistol Ammo
  icons.ammo_pistol = makeIcon((c) => {
    for (const x of [12, 27, 42]) {
      c.fillStyle = '#d49a38';
      c.fillRect(x, 24, 10, 28);
      c.fillStyle = '#f2c86b';
      c.fillRect(x + 2, 24, 3, 28);
      c.fillStyle = '#b55228';
      c.fillRect(x + 1, 12, 8, 12);
      c.fillStyle = '#d97648';
      c.fillRect(x + 2, 12, 3, 10);
    }
  });

  // Shotgun Shells
  icons.ammo_shotgun = makeIcon((c) => {
    for (const x of [12, 36]) {
      c.fillStyle = '#c42b2b';
      c.fillRect(x, 12, 16, 28);
      c.fillStyle = '#e85858';
      c.fillRect(x + 3, 12, 4, 28);
      c.fillStyle = '#d6a636';
      c.fillRect(x, 40, 16, 12);
      c.fillStyle = '#f5d273';
      c.fillRect(x + 3, 40, 4, 12);
    }
  });

  // AK-74 Assault Rifle (64x64 HD pixel)
  icons.rifle = makeIcon((c) => {
    // Wooden stock
    c.fillStyle = '#8b4e24';
    c.fillRect(2, 26, 15, 11);
    c.fillStyle = '#5e3214';
    c.fillRect(2, 33, 15, 4);
    // Steel receiver & dust cover
    c.fillStyle = '#2c3038';
    c.fillRect(16, 23, 22, 11);
    c.fillStyle = '#5b6370';
    c.fillRect(17, 23, 20, 4);
    // Wooden handguard & gas tube
    c.fillStyle = '#99572a';
    c.fillRect(38, 24, 12, 8);
    // Barrel & front sight
    c.fillStyle = '#3a404a';
    c.fillRect(50, 25, 12, 4);
    c.fillRect(56, 20, 3, 6);
    // Curved banana magazine & pistol grip
    c.fillStyle = '#a34a20';
    c.fillRect(31, 34, 8, 14);
    c.fillRect(34, 44, 8, 8);
    c.fillStyle = '#25282e';
    c.fillRect(19, 34, 6, 11);
  });

  // 5.45mm Rifle Ammo
  icons.ammo_rifle = makeIcon((c) => {
    for (const x of [10, 26, 42]) {
      c.fillStyle = '#5c6b42'; // olive steel casing
      c.fillRect(x, 26, 10, 26);
      c.fillStyle = '#7e8f60';
      c.fillRect(x + 2, 26, 3, 26);
      c.fillStyle = '#c46a2d'; // copper spire tip
      c.fillRect(x + 2, 10, 6, 16);
      c.fillRect(x + 3, 6, 4, 6);
    }
  });

  // Canned Food
  icons.canned_food = makeIcon((c) => {
    c.fillStyle = '#a4acb5';
    c.fillRect(16, 10, 32, 44);
    c.fillStyle = '#dfe5ec';
    c.fillRect(18, 10, 28, 5);
    c.fillStyle = '#bf3d28';
    c.fillRect(16, 19, 32, 26);
    c.fillStyle = '#f2d06b';
    c.fillRect(22, 26, 20, 10);
    c.fillStyle = '#8f2919';
    c.fillRect(25, 29, 14, 4);
  });

  // Water Bottle
  icons.water = makeIcon((c) => {
    c.fillStyle = '#3388d6';
    c.fillRect(20, 20, 24, 36);
    c.fillStyle = '#7ac6ff';
    c.fillRect(23, 24, 7, 28);
    c.fillStyle = '#d6e4f2';
    c.fillRect(24, 10, 16, 10);
    c.fillStyle = '#1b5594';
    c.fillRect(24, 8, 16, 5);
  });

  // Bandage / Medkit
  icons.bandage = makeIcon((c) => {
    c.fillStyle = '#e6e9ed';
    c.fillRect(8, 16, 48, 36);
    c.fillStyle = '#bfc5ce';
    c.fillRect(8, 44, 48, 8);
    c.fillStyle = '#8b929c';
    c.fillRect(22, 10, 20, 6);
    c.fillStyle = '#d92626';
    c.fillRect(28, 22, 8, 20);
    c.fillRect(22, 28, 20, 8);
  });

  // Cloth
  icons.cloth = makeIcon((c) => {
    c.fillStyle = '#cbc3aa';
    c.fillRect(10, 16, 44, 32);
    c.fillStyle = '#a39980';
    c.fillRect(10, 36, 44, 12);
    c.fillStyle = '#e3dcc5';
    c.fillRect(14, 20, 36, 4);
    c.fillStyle = '#7d745f';
    c.fillRect(30, 16, 3, 32);
  });

  // Iron Pickaxe (64x64 HD pixel)
  icons.pickaxe = makeIcon((c) => {
    for (let i = 0; i < 42; i += 2) {
      c.fillStyle = '#8b5a2b';
      c.fillRect(10 + i, 52 - i, 6, 6);
    }
    c.fillStyle = '#cfd8e3';
    c.fillRect(18, 8, 28, 8);
    c.fillRect(42, 12, 10, 10);
    c.fillRect(48, 20, 8, 22);
    c.fillStyle = '#8f9aa8';
    c.fillRect(18, 13, 24, 3);
    c.fillRect(48, 22, 3, 20);
  });

  // Shovel (64x64 HD pixel)
  icons.shovel = makeIcon((c) => {
    for (let i = 0; i < 34; i += 2) {
      c.fillStyle = '#8b5a2b';
      c.fillRect(10 + i, 52 - i, 6, 6);
    }
    c.fillStyle = '#b9c4d1';
    c.fillRect(36, 8, 18, 18);
    c.fillRect(42, 6, 14, 14);
    c.fillStyle = '#7e8996';
    c.fillRect(36, 22, 18, 4);
    c.fillStyle = '#eef4fa';
    c.fillRect(44, 8, 10, 4);
  });

  // Crowbar (iconic PZ red & steel!)
  icons.crowbar = makeIcon((c) => {
    c.fillStyle = '#c92a2a';
    for (let i = 0; i < 36; i += 2) {
      c.fillRect(14 + i, 50 - i, 7, 7);
    }
    // Hooked steel claw & flat pry tip
    c.fillStyle = '#cfd8e3';
    c.fillRect(44, 8, 12, 8);
    c.fillRect(38, 6, 10, 6);
    c.fillRect(8, 48, 10, 8);
    c.fillStyle = '#7c8591';
    c.fillRect(46, 13, 10, 3);
  });

  // Claw Hammer (iconic PZ carpenter tool!)
  icons.hammer = makeIcon((c) => {
    for (let i = 0; i < 38; i += 2) {
      c.fillStyle = '#9c6833';
      c.fillRect(12 + i, 52 - i, 7, 7);
    }
    c.fillStyle = '#6c7582';
    c.fillRect(28, 10, 24, 12);
    c.fillStyle = '#aeb8c4';
    c.fillRect(28, 10, 24, 4);
    // Curved claw
    c.fillStyle = '#505761';
    c.fillRect(20, 12, 10, 6);
    c.fillRect(16, 16, 8, 6);
  });

  // Hunting Knife (silent fast blade)
  icons.knife = makeIcon((c) => {
    for (let i = 0; i < 16; i += 2) {
      c.fillStyle = '#2b2e33';
      c.fillRect(10 + i, 50 - i, 7, 7);
    }
    c.fillStyle = '#7c838c';
    c.fillRect(22, 30, 12, 6);
    // Sharp steel blade
    for (let i = 0; i < 24; i += 2) {
      c.fillStyle = '#d4dde8';
      c.fillRect(28 + i, 32 - i, 9, 8);
      c.fillStyle = '#ffffff';
      c.fillRect(28 + i, 30 - i, 4, 3);
    }
  });

  // Antibiotics (green/white medical bottle)
  icons.antibiotics = makeIcon((c) => {
    c.fillStyle = '#e8edf2';
    c.fillRect(18, 18, 28, 36);
    c.fillStyle = '#2ea853';
    c.fillRect(18, 26, 28, 20);
    c.fillStyle = '#ffffff';
    c.fillRect(29, 30, 6, 12);
    c.fillRect(26, 33, 12, 6);
    c.fillStyle = '#d49a38';
    c.fillRect(22, 10, 20, 8);
  });

  // Beta-blockers / Pills (calms PZ panic!)
  icons.pills = makeIcon((c) => {
    c.fillStyle = '#e8902a';
    c.fillRect(18, 18, 28, 36);
    c.fillStyle = '#f5f7fa';
    c.fillRect(20, 10, 24, 9);
    c.fillStyle = '#fff3d4';
    c.fillRect(20, 28, 24, 16);
    c.fillStyle = '#3b82d6';
    c.fillRect(24, 32, 7, 7);
    c.fillStyle = '#d93838';
    c.fillRect(33, 32, 7, 7);
  });

  // Nails (PZ Carpentry!)
  icons.nails = makeIcon((c) => {
    for (const [x, y] of [[14, 12], [28, 16], [42, 12]]) {
      c.fillStyle = '#b9c3cf';
      c.fillRect(x - 3, y, 10, 4);
      c.fillStyle = '#8b95a3';
      c.fillRect(x, y + 4, 4, 34);
      c.fillStyle = '#dfe6ee';
      c.fillRect(x, y + 4, 2, 30);
    }
  });

  // Splint (for leg fractures!)
  icons.splint = makeIcon((c) => {
    c.fillStyle = '#9c6e3b';
    c.fillRect(14, 8, 12, 48);
    c.fillRect(38, 8, 12, 48);
    c.fillStyle = '#e6e0d0';
    c.fillRect(10, 16, 44, 8);
    c.fillRect(10, 40, 44, 8);
  });

  // Cigarettes (PZ Smoker / Stress relief!)
  icons.cigarettes = makeIcon((c) => {
    c.fillStyle = '#c7342c';
    c.fillRect(14, 14, 36, 38);
    c.fillStyle = '#f2ede4';
    c.fillRect(14, 14, 36, 16);
    c.fillStyle = '#e6b84c';
    c.fillRect(20, 8, 6, 10);
    c.fillRect(29, 6, 6, 12);
    c.fillRect(38, 10, 6, 8);
  });

  // Skill Book (PZ Reading!)
  icons.book = makeIcon((c) => {
    c.fillStyle = '#36588c';
    c.fillRect(12, 10, 40, 46);
    c.fillStyle = '#253d63';
    c.fillRect(12, 10, 8, 46);
    c.fillStyle = '#f2e8cf';
    c.fillRect(46, 14, 6, 38);
    c.fillStyle = '#f0c246';
    c.fillRect(24, 20, 18, 6);
    c.fillRect(24, 30, 14, 4);
  });

  // Raw Food
  icons.raw_food = makeIcon((c) => {
    c.fillStyle = '#b84242';
    c.fillRect(12, 18, 40, 28);
    c.fillStyle = '#e68c8c';
    c.fillRect(18, 24, 28, 14);
    c.fillStyle = '#f5ede4';
    c.fillRect(28, 28, 8, 8);
  });

  // Cooked Stew
  icons.cooked_food = makeIcon((c) => {
    c.fillStyle = '#5c4028';
    c.fillRect(10, 28, 44, 24);
    c.fillStyle = '#c46c2b';
    c.fillRect(14, 22, 36, 14);
    c.fillStyle = '#f2b84b';
    c.fillRect(20, 24, 8, 6);
    c.fillRect(34, 26, 8, 6);
    // Warm steam wisps
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillRect(22, 10, 3, 10);
    c.fillRect(38, 8, 3, 12);
  });

  // Dirty Water
  icons.dirty_water = makeIcon((c) => {
    c.fillStyle = '#6b7a40';
    c.fillRect(20, 20, 24, 36);
    c.fillStyle = '#8fa354';
    c.fillRect(23, 24, 7, 28);
    c.fillStyle = '#c2c9b8';
    c.fillRect(24, 10, 16, 10);
    c.fillStyle = '#4c572b';
    c.fillRect(24, 8, 16, 5);
  });

  // Backpacks (School, Hiking, Military)
  const makeBagIcon = (main, dark, strap, pocket) => makeIcon((c) => {
    c.fillStyle = strap;
    c.fillRect(22, 8, 20, 8);
    c.fillStyle = dark;
    c.fillRect(14, 14, 36, 42);
    c.fillStyle = main;
    c.fillRect(16, 16, 32, 38);
    c.fillStyle = pocket;
    c.fillRect(20, 32, 24, 16);
    c.fillStyle = '#d9b54c';
    c.fillRect(24, 28, 4, 8);
    c.fillRect(36, 28, 4, 8);
  });
  icons.school_bag = makeBagIcon('#3f6587', '#263e54', '#2c3036', '#5482ab');
  icons.hiking_bag = makeBagIcon('#9c4c34', '#632e1e', '#3a342c', '#c26946');
  icons.military_bag = makeBagIcon('#4a5e3f', '#2e3b27', '#262b22', '#627852');

  // Revolver .357 (64x64 HD pixel art: chrome barrel, fluted cylinder, walnut grip!)
  icons.revolver = makeIcon((c) => {
    // Walnut wooden handle
    c.fillStyle = '#5e361c';
    c.fillRect(39, 32, 13, 21);
    c.fillStyle = '#874f2b';
    c.fillRect(41, 34, 8, 17);
    c.fillStyle = '#3f2210';
    c.fillRect(39, 49, 13, 4);
    // Steel frame & trigger guard
    c.fillStyle = '#5a636c';
    c.fillRect(24, 22, 22, 14);
    c.fillStyle = '#2d3238';
    c.fillRect(27, 35, 11, 8);
    c.fillStyle = '#14171a';
    c.fillRect(29, 36, 7, 5);
    // Fluted 6-shot cylinder
    c.fillStyle = '#8d97a1';
    c.fillRect(26, 21, 14, 13);
    c.fillStyle = '#474f57';
    c.fillRect(28, 24, 10, 2);
    c.fillRect(28, 29, 10, 2);
    c.fillStyle = '#d3dce3';
    c.fillRect(27, 21, 12, 3);
    // Long chrome barrel + rib + front sight
    c.fillStyle = '#737d87';
    c.fillRect(6, 17, 36, 9);
    c.fillStyle = '#cdd6df';
    c.fillRect(6, 17, 36, 4);
    c.fillStyle = '#eef4fa';
    c.fillRect(8, 18, 30, 2);
    c.fillStyle = '#2c3138';
    c.fillRect(8, 13, 5, 4); // front sight
    c.fillRect(43, 18, 5, 5); // hammer
  });

  // Scoped Carbine Rifle (64x64 HD pixel art!)
  icons.carbine = makeIcon((c) => {
    // Hunting walnut stock & forestock
    c.fillStyle = '#6c4223';
    c.fillRect(36, 33, 24, 11);
    c.fillRect(48, 38, 12, 12);
    c.fillStyle = '#915c34';
    c.fillRect(36, 33, 22, 4);
    c.fillRect(14, 32, 24, 7);
    // Blued steel barrel & receiver
    c.fillStyle = '#30363e';
    c.fillRect(4, 27, 42, 6);
    c.fillStyle = '#68727e';
    c.fillRect(4, 27, 40, 2);
    // Optical rifle scope & rings
    c.fillStyle = '#20242a';
    c.fillRect(22, 16, 20, 7);
    c.fillStyle = '#4e5864';
    c.fillRect(23, 17, 18, 2);
    c.fillStyle = '#6ec2e6';
    c.fillRect(21, 17, 2, 5); // scope lens glint
    c.fillStyle = '#1b1e23';
    c.fillRect(26, 23, 3, 4);
    c.fillRect(36, 23, 3, 4);
    // Bolt handle & trigger guard
    c.fillStyle = '#b9c4cf';
    c.fillRect(37, 30, 4, 6);
    c.fillStyle = '#23272d';
    c.fillRect(35, 38, 9, 5);
  });

  // Machete (64x64 HD curved jungle blade!)
  icons.machete = makeIcon((c) => {
    // Wrapped leather grip & guard
    for (let i = 0; i < 16; i += 2) {
      c.fillStyle = i % 4 === 0 ? '#5c3921' : '#3d2413';
      c.fillRect(42 + Math.floor(i * 0.7), 40 + Math.floor(i * 0.7), 8, 8);
    }
    c.fillStyle = '#333840';
    c.fillRect(36, 34, 12, 6);
    // Broad curved steel machete blade
    for (let i = 0; i < 32; i += 2) {
      const w = 12 + Math.floor(i * 0.25);
      c.fillStyle = '#8c96a0';
      c.fillRect(36 - i, 32 - i, w, 9);
      c.fillStyle = '#dbe4ec';
      c.fillRect(36 - i, 30 - i, w - 2, 4);
      c.fillStyle = '#ffffff';
      c.fillRect(36 - i, 30 - i, 4, 2);
    }
    // Spine fuller groove
    c.fillStyle = '#5b646e';
    for (let i = 4; i < 24; i += 2) c.fillRect(38 - i, 36 - i, 4, 3);
  });

  // Spiked Baseball Bat (64x64 HD!)
  icons.bat = makeIcon((c) => {
    for (let i = 0; i < 42; i += 2) {
      const thick = i < 16 ? 7 : 7 + Math.floor((i - 16) * 0.35);
      c.fillStyle = i < 14 ? '#282b30' : '#9c6c3e';
      c.fillRect(10 + i, 50 - i - Math.floor(thick * 0.4), thick, thick);
      if (i >= 14) {
        c.fillStyle = '#c4925e';
        c.fillRect(10 + i, 50 - i - Math.floor(thick * 0.4), thick, 2);
      }
    }
    // Steel spikes / barbed wire bands around bat barrel
    c.fillStyle = '#dce4ec';
    for (const [sx, sy] of [[34, 14], [42, 10], [48, 22], [38, 28], [46, 14]]) {
      c.fillRect(sx, sy, 8, 3);
      c.fillRect(sx + 2, sy - 3, 3, 9);
    }
    c.fillStyle = '#75808a';
    c.fillRect(34, 20, 18, 3);
    c.fillRect(39, 14, 16, 3);
  });

  // Smoked Jerky Strips (64x64 HD!)
  icons.jerky = makeIcon((c) => {
    const strips = [[12, 16, 14, 36], [26, 12, 14, 40], [40, 18, 12, 34]];
    for (const [x, y, w, h] of strips) {
      c.fillStyle = '#5c281c';
      c.fillRect(x, y, w, h);
      c.fillStyle = '#8f3f29';
      c.fillRect(x + 2, y + 2, w - 4, h - 4);
      c.fillStyle = '#c46f49';
      c.fillRect(x + 3, y + 4, 3, h - 10);
      c.fillStyle = '#e8b689';
      c.fillRect(x + 4, y + 8, 2, 6);
      c.fillRect(x + 6, y + 22, 3, 4);
    }
  });

  // Wild Forest Berries (64x64 HD!)
  icons.berries = makeIcon((c) => {
    // Emerald twig & leaves
    c.fillStyle = '#396e26';
    c.fillRect(28, 10, 4, 14);
    c.fillStyle = '#58a336';
    c.fillRect(14, 12, 16, 10);
    c.fillRect(32, 10, 18, 10);
    c.fillStyle = '#83cc52';
    c.fillRect(16, 14, 10, 3);
    c.fillRect(34, 12, 12, 3);
    // Glossy berry cluster
    for (const [bx, by, col, hi] of [
      [14, 24, '#7d204b', '#d96c9e'],
      [30, 22, '#5c2569', '#b570c7'],
      [22, 34, '#9c2550', '#f082ab'],
      [36, 34, '#6e1e52', '#cf6ba8'],
    ]) {
      c.fillStyle = '#330c20';
      c.fillRect(bx - 1, by - 1, 16, 16);
      c.fillStyle = col;
      c.fillRect(bx, by, 14, 14);
      c.fillStyle = hi;
      c.fillRect(bx + 3, by + 3, 4, 4);
    }
  });

  // Hot Coffee Thermos (64x64 HD!)
  icons.coffee = makeIcon((c) => {
    // Steam wisps
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillRect(24, 4, 3, 8);
    c.fillRect(36, 6, 3, 7);
    // Steel cup lid
    c.fillStyle = '#6f7c85';
    c.fillRect(20, 14, 24, 10);
    c.fillStyle = '#b4c0c9';
    c.fillRect(22, 15, 8, 8);
    // Insulated copper-red body + label band
    c.fillStyle = '#7d3924';
    c.fillRect(17, 24, 30, 32);
    c.fillStyle = '#a64f33';
    c.fillRect(19, 24, 12, 32);
    c.fillStyle = '#dfd2b4';
    c.fillRect(17, 34, 30, 10);
    c.fillStyle = '#4a291a';
    c.fillRect(25, 37, 14, 4);
  });

  icons.battery = makeIcon((c) => {
    c.fillStyle = '#242a29';
    c.fillRect(19, 16, 26, 40);
    c.fillStyle = '#8d9f9e';
    c.fillRect(26, 9, 12, 8);
    c.fillStyle = '#c9d0cb';
    c.fillRect(26, 9, 8, 3);
    c.fillStyle = '#677975';
    c.fillRect(19, 16, 26, 5);
    c.fillStyle = '#517640';
    c.fillRect(20, 23, 24, 21);
    c.fillStyle = '#a4bf73';
    c.fillRect(21, 23, 5, 21);
    c.fillStyle = '#d4e5ac';
    c.fillRect(29, 32, 11, 3);
    c.fillRect(33, 28, 3, 11);
    c.fillStyle = '#687977';
    c.fillRect(19, 52, 26, 4);
  });

  // Fuel Jerrycan (64x64 HD red steel can with embossed X & yellow nozzle!)
  icons.fuel_can = makeIcon((c) => {
    // Top handle & yellow spout
    c.fillStyle = '#85241b';
    c.fillRect(16, 10, 24, 10);
    c.fillStyle = '#181a1c';
    c.fillRect(20, 14, 14, 6);
    c.fillStyle = '#e6b836';
    c.fillRect(40, 10, 11, 10);
    c.fillStyle = '#b58a1c';
    c.fillRect(42, 17, 9, 4);
    // Main crimson steel body
    c.fillStyle = '#b83226';
    c.fillRect(12, 20, 40, 36);
    c.fillStyle = '#d94d3d';
    c.fillRect(14, 22, 12, 32);
    c.fillStyle = '#7d1e17';
    c.fillRect(12, 52, 40, 4);
    // Embossed Jerrycan X rib
    c.fillStyle = '#8c2219';
    for (let i = 0; i < 20; i += 2) {
      c.fillRect(20 + i, 27 + i, 5, 4);
      c.fillRect(40 - i, 27 + i, 5, 4);
    }
    c.fillStyle = '#e88b72';
    for (let i = 0; i < 18; i += 2) {
      c.fillRect(20 + i, 26 + i, 3, 2);
    }
  });

  // Charcoal (64x64 HD faceted charcoal lumps with warm ember glint!)
  icons.charcoal = makeIcon((c) => {
    c.fillStyle = '#181a1d';
    c.fillRect(10, 24, 28, 28);
    c.fillRect(28, 16, 26, 30);
    c.fillStyle = '#2b2f35';
    c.fillRect(12, 26, 22, 22);
    c.fillRect(30, 18, 20, 24);
    c.fillStyle = '#474d56';
    c.fillRect(14, 26, 14, 6);
    c.fillRect(32, 18, 14, 6);
    c.fillStyle = '#e86820';
    c.fillRect(22, 34, 6, 5);
    c.fillStyle = '#ffbe44';
    c.fillRect(24, 35, 3, 3);
  });

  // Auto Repair Kit (64x64 HD red steel mechanic toolbox with wrench!)
  icons.repair_kit = makeIcon((c) => {
    // Handle
    c.fillStyle = '#7a848e';
    c.fillRect(22, 10, 20, 8);
    c.fillStyle = '#181a1c';
    c.fillRect(26, 14, 12, 4);
    // Red steel toolbox
    c.fillStyle = '#9e2922';
    c.fillRect(8, 18, 48, 36);
    c.fillStyle = '#cc3e33';
    c.fillRect(10, 20, 44, 12);
    c.fillStyle = '#6b1914';
    c.fillRect(8, 31, 48, 3);
    // Brass latches
    c.fillStyle = '#ebbf49';
    c.fillRect(18, 28, 6, 8);
    c.fillRect(40, 28, 6, 8);
    // Silver wrench emblem
    c.fillStyle = '#d5dfe8';
    c.fillRect(22, 39, 20, 6);
    c.fillRect(18, 37, 7, 10);
    c.fillRect(39, 37, 7, 10);
    c.fillStyle = '#9e2922';
    c.fillRect(18, 40, 4, 4);
    c.fillRect(42, 40, 4, 4);
  });

  return icons;
}

// 256x192 HD 2D Pixel-Art First-Person Weapon / Hand Overlay Renderer
export function drawFirstPersonItem(ctx, w, h, item, state, atlasCanvas = null) {
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;

  const { bobX, bobY, swingT, recoilT, reloadT, muzzleFlash, aimT = 0 } = state;

  const ox = Math.round(bobX * (10 - aimT * 7) - aimT * 26);
  const oy = Math.round(bobY * (8 - aimT * 6) + reloadT * 52 - aimT * 10);

  ctx.save();
  ctx.translate(ox, oy);

  if (!item) {
    const sx = Math.round(-Math.sin(swingT * Math.PI) * 28);
    const sy = Math.round(Math.sin(swingT * Math.PI) * 20);
    ctx.translate(sx, sy);
    // Sleeve with folds
    ctx.fillStyle = '#36473c';
    ctx.fillRect(174, 132, 52, 64);
    ctx.fillStyle = '#26332b';
    ctx.fillRect(174, 132, 10, 64);
    // Blocky shaded hand
    ctx.fillStyle = '#c89b74';
    ctx.fillRect(166, 106, 46, 36);
    ctx.fillStyle = '#a37854';
    ctx.fillRect(166, 106, 8, 36);
    ctx.fillStyle = '#dfb590';
    ctx.fillRect(174, 106, 38, 6);
    ctx.restore();
    return;
  }

  if (item.id === 'axe') {
    const angle = -Math.sin(swingT * Math.PI) * 0.78;
    const sx = Math.round(-Math.sin(swingT * Math.PI) * 52);
    const sy = Math.round(Math.sin(swingT * Math.PI) * 24);
    ctx.translate(184 + sx, 168 + sy);
    ctx.rotate(angle);
    // Wooden handle with grain & grip tape
    ctx.fillStyle = '#7c4f26';
    ctx.fillRect(-8, -90, 14, 102);
    ctx.fillStyle = '#5c3818';
    ctx.fillRect(-8, -90, 4, 102);
    ctx.fillStyle = '#996536';
    ctx.fillRect(2, -90, 3, 102);
    // Black grip tape wraps
    ctx.fillStyle = '#242426';
    ctx.fillRect(-9, -24, 16, 26);
    ctx.fillStyle = '#38383c';
    ctx.fillRect(-9, -20, 16, 3);
    ctx.fillRect(-9, -10, 16, 3);
    // Red fire-axe head + pick spike on back
    ctx.fillStyle = '#b32420';
    ctx.fillRect(-38, -94, 48, 28);
    ctx.fillRect(8, -86, 12, 10);
    ctx.fillStyle = '#7e1714';
    ctx.fillRect(-38, -74, 46, 8);
    ctx.fillStyle = '#d93d38';
    ctx.fillRect(-34, -92, 40, 4);
    // Razor steel beveled edge + chips
    ctx.fillStyle = '#e5edf5';
    ctx.fillRect(-44, -94, 8, 30);
    ctx.fillStyle = '#a3b0bf';
    ctx.fillRect(-36, -94, 4, 28);
    ctx.fillStyle = '#851818'; // subtle blood stain on edge
    ctx.fillRect(-44, -76, 6, 8);
    // Hand gripping handle
    ctx.fillStyle = '#c89b74';
    ctx.fillRect(-12, -22, 24, 22);
    ctx.fillStyle = '#9e7450';
    ctx.fillRect(-12, -16, 24, 3);
    ctx.fillRect(-12, -8, 24, 3);
    ctx.restore();
    return;
  }

  if (item.id === 'pistol') {
    const kickY = Math.round(recoilT * 20);
    const kickX = Math.round(recoilT * 8);
    ctx.translate(kickX, kickY);
    if (muzzleFlash > 0) {
      ctx.fillStyle = '#ff7700';
      ctx.fillRect(122, 62, 48, 46);
      ctx.fillRect(114, 76, 64, 18);
      ctx.fillRect(136, 52, 20, 66);
      ctx.fillStyle = '#ffee44';
      ctx.fillRect(130, 70, 32, 30);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(138, 78, 16, 14);
    }
    // Slide top & bevels
    ctx.fillStyle = '#252930';
    ctx.fillRect(134, 94, 46, 34);
    ctx.fillStyle = '#5c6470';
    ctx.fillRect(138, 90, 38, 16);
    ctx.fillStyle = '#8a94a3';
    ctx.fillRect(140, 90, 34, 4);
    // Iron sights (glowing tritium dots!)
    ctx.fillStyle = '#181a1f';
    ctx.fillRect(148, 86, 18, 6);
    ctx.fillStyle = '#52ff77';
    ctx.fillRect(142, 92, 4, 3);
    ctx.fillRect(168, 92, 4, 3);
    ctx.fillStyle = '#14161a';
    ctx.fillRect(150, 92, 14, 8);
    // Grip, thumbs & sleeves
    ctx.fillStyle = '#1e2024';
    ctx.fillRect(146, 128, 30, 48);
    ctx.fillStyle = '#c89b74';
    ctx.fillRect(138, 134, 46, 34);
    ctx.fillStyle = '#a37854';
    ctx.fillRect(138, 146, 46, 4);
    ctx.fillRect(138, 156, 46, 4);
    ctx.fillStyle = '#36473c';
    ctx.fillRect(146, 164, 52, 36);
    ctx.restore();
    return;
  }

  if (item.id === 'shotgun') {
    const kickY = Math.round(recoilT * 32);
    ctx.translate(0, kickY);
    if (muzzleFlash > 0) {
      ctx.fillStyle = '#ff5500';
      ctx.fillRect(98, 38, 76, 68);
      ctx.fillRect(82, 58, 108, 28);
      ctx.fillStyle = '#ffdd33';
      ctx.fillRect(112, 50, 48, 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(124, 62, 24, 20);
    }
    // Heavy twin barrel + brass bead sight
    ctx.fillStyle = '#20242a';
    ctx.fillRect(122, 82, 38, 52);
    ctx.fillStyle = '#58606d';
    ctx.fillRect(126, 82, 13, 44);
    ctx.fillRect(143, 82, 13, 44);
    ctx.fillStyle = '#8b95a6';
    ctx.fillRect(128, 82, 4, 40);
    ctx.fillRect(145, 82, 4, 40);
    ctx.fillStyle = '#f2c94c';
    ctx.fillRect(139, 78, 4, 4);
    // Ribbed wooden pump & stock
    ctx.fillStyle = '#7c4c24';
    ctx.fillRect(126, 124, 34, 32);
    ctx.fillStyle = '#543114';
    for (let ry = 128; ry < 154; ry += 6) ctx.fillRect(126, ry, 34, 2);
    ctx.fillStyle = '#5e3819';
    ctx.fillRect(134, 154, 38, 44);
    // Supporting hand
    ctx.fillStyle = '#c89b74';
    ctx.fillRect(118, 136, 28, 26);
    ctx.fillStyle = '#a37854';
    ctx.fillRect(118, 144, 28, 3);
    ctx.restore();
    return;
  }

  if (item.id === 'rifle') {
    const kickY = Math.round(recoilT * 16);
    const kickX = Math.round((Math.random() - 0.5) * recoilT * 6);
    ctx.translate(kickX, kickY);
    if (muzzleFlash > 0) {
      ctx.fillStyle = '#ff7700';
      ctx.fillRect(108, 42, 62, 56);
      ctx.fillRect(94, 60, 90, 20);
      ctx.fillStyle = '#ffee44';
      ctx.fillRect(120, 52, 38, 34);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(130, 60, 18, 16);
    }
    // Barrel & front sight hood
    ctx.fillStyle = '#22262c';
    ctx.fillRect(133, 68, 14, 34);
    ctx.fillStyle = '#4e5561';
    ctx.fillRect(136, 68, 8, 30);
    ctx.fillStyle = '#181a1f';
    ctx.fillRect(131, 64, 18, 6);
    ctx.fillStyle = '#ff5232'; // bright front sight tip
    ctx.fillRect(138, 62, 4, 5);
    // Wooden upper/lower handguard
    ctx.fillStyle = '#915126';
    ctx.fillRect(126, 98, 28, 28);
    ctx.fillStyle = '#633416';
    ctx.fillRect(126, 112, 28, 4);
    ctx.fillStyle = '#b36b39';
    ctx.fillRect(130, 100, 20, 4);
    // Stamped steel receiver + rear sight
    ctx.fillStyle = '#252930';
    ctx.fillRect(124, 124, 36, 46);
    ctx.fillStyle = '#4f5763';
    ctx.fillRect(128, 124, 28, 16);
    ctx.fillStyle = '#6e7887';
    ctx.fillRect(132, 124, 20, 4);
    // Bakelite magazine peeking from below
    ctx.fillStyle = '#a34a20';
    ctx.fillRect(130, 166, 20, 28);
    // Hands & tactical sleeve
    ctx.fillStyle = '#c89b74';
    ctx.fillRect(114, 126, 22, 22);
    ctx.fillRect(142, 152, 24, 24);
    ctx.fillStyle = '#36473c';
    ctx.fillRect(144, 170, 52, 30);
    ctx.restore();
    return;
  }

  // Consumables & Held HD Blocks
  const sx = Math.round(-Math.sin(swingT * Math.PI) * 20);
  const sy = Math.round(Math.sin(swingT * Math.PI) * 16);
  ctx.translate(sx, sy);

  // Arm
  ctx.fillStyle = '#36473c';
  ctx.fillRect(184, 148, 48, 52);
  ctx.fillStyle = '#c89b74';
  ctx.fillRect(172, 128, 36, 32);

  if (item.id === 'canned_food') {
    ctx.fillStyle = '#aeb5bd';
    ctx.fillRect(150, 94, 42, 46);
    ctx.fillStyle = '#dce3eb';
    ctx.fillRect(154, 94, 34, 6);
    ctx.fillStyle = '#c7422c';
    ctx.fillRect(150, 104, 42, 28);
    ctx.fillStyle = '#f2d06b';
    ctx.fillRect(158, 112, 26, 10);
  } else if (item.id === 'water') {
    ctx.fillStyle = '#3689d6';
    ctx.fillRect(156, 88, 34, 54);
    ctx.fillStyle = '#84c9ff';
    ctx.fillRect(160, 96, 10, 38);
    ctx.fillStyle = '#d9e5f0';
    ctx.fillRect(164, 76, 18, 12);
    ctx.fillStyle = '#1b5594';
    ctx.fillRect(164, 72, 18, 6);
  } else if (item.id === 'bandage') {
    ctx.fillStyle = '#e8eaed';
    ctx.fillRect(146, 104, 50, 36);
    ctx.fillStyle = '#c4c9d1';
    ctx.fillRect(146, 132, 50, 8);
    ctx.fillStyle = '#d92b2b';
    ctx.fillRect(167, 110, 8, 22);
    ctx.fillRect(160, 117, 22, 8);
  } else if (item.id === 'torch') {
    ctx.fillStyle = '#6e4c29';
    ctx.fillRect(164, 92, 12, 52);
    ctx.fillStyle = '#ff6a00';
    ctx.fillRect(158, 66, 24, 26);
    ctx.fillStyle = '#ffe152';
    ctx.fillRect(162, 72, 16, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(166, 78, 8, 6);
  } else if (atlasCanvas && item.blockId && BLOCK_INFO[item.blockId]) {
    // Draw the actual crisp 64x64 block texture from the HD atlas!
    const info = BLOCK_INFO[item.blockId];
    const sideTile = info.tile?.side ?? info.tile?.all ?? 0;
    const topTile = info.tile?.top ?? sideTile;
    const stx = (sideTile % ATLAS_TILES) * TILE_PX;
    const sty = Math.floor(sideTile / ATLAS_TILES) * TILE_PX;
    const ttx = (topTile % ATLAS_TILES) * TILE_PX;
    const tty = Math.floor(topTile / ATLAS_TILES) * TILE_PX;

    ctx.drawImage(atlasCanvas, ttx, tty, TILE_PX, TILE_PX, 148, 92, 46, 16);
    ctx.drawImage(atlasCanvas, stx, sty, TILE_PX, TILE_PX, 148, 108, 46, 38);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(148, 108, 46, 38);
    ctx.strokeStyle = '#1e1914';
    ctx.lineWidth = 3;
    ctx.strokeRect(148, 92, 46, 54);
  }

  ctx.restore();
}
