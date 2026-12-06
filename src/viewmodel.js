import * as THREE from 'three';
import { BLOCK, BLOCK_INFO } from './constants.js';
import { ATLAS_TILES, TILE_PX } from './textures.js';

// True 3D Minecraft-style First-Person ViewModel (rendered in its own depth-cleared pass so it NEVER clips walls!)
export class ViewModel3D {
  constructor(atlasCanvas) {
    this.atlasCanvas = atlasCanvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.02, 20);

    // Lighting matching world day/night
    this.hemi = new THREE.HemisphereLight(0xdceaff, 0x4d453b, 0.9);
    this.scene.add(this.hemi);

    this.dirLight = new THREE.DirectionalLight(0xfff4df, 1.1);
    this.dirLight.position.set(1.5, 3.0, 2.0);
    this.scene.add(this.dirLight);

    this.flashLight = new THREE.PointLight(0xff9933, 0, 5);
    this.flashLight.position.set(0.2, -0.1, -0.8);
    this.scene.add(this.flashLight);

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.currentId = '__init__';
    this.equipT = 0; // Minecraft slot-switch equip rise animation
    this.modelCache = new Map();
    this.muzzleMesh = null;
    this.activeGroup = null;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setLighting(dayFactor, isNight, flashlightOn) {
    const base = isNight ? (flashlightOn ? 0.62 : 0.34) : 0.55 + dayFactor * 0.55;
    this.hemi.intensity = base;
    this.dirLight.intensity = isNight ? (flashlightOn ? 0.75 : 0.25) : 0.65 + dayFactor * 0.65;
  }

  addBox(parent, w, h, d, x, y, z, colorOrMat, rx = 0, ry = 0, rz = 0) {
    const mat =
      typeof colorOrMat === 'number'
        ? new THREE.MeshLambertMaterial({ color: colorOrMat })
        : colorOrMat;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  }

  makeTileMaterial(tileIdx) {
    const c = document.createElement('canvas');
    c.width = TILE_PX;
    c.height = TILE_PX;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const tx = (tileIdx % ATLAS_TILES) * TILE_PX;
    const ty = Math.floor(tileIdx / ATLAS_TILES) * TILE_PX;
    ctx.drawImage(this.atlasCanvas, tx, ty, TILE_PX, TILE_PX, 0, 0, TILE_PX, TILE_PX);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.4 });
  }

  makeMuzzleFlash(x, y, z, scale = 1.0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const outerMat = new THREE.MeshBasicMaterial({ color: 0xff7700, transparent: true, opacity: 0.9 });
    const innerMat = new THREE.MeshBasicMaterial({ color: 0xffee55 });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.addBox(g, 0.14 * scale, 0.14 * scale, 0.08 * scale, 0, 0, 0, outerMat);
    this.addBox(g, 0.24 * scale, 0.06 * scale, 0.06 * scale, 0, 0, 0, outerMat);
    this.addBox(g, 0.06 * scale, 0.24 * scale, 0.06 * scale, 0, 0, 0, outerMat);
    this.addBox(g, 0.09 * scale, 0.09 * scale, 0.09 * scale, 0, 0, -0.01, innerMat);
    this.addBox(g, 0.05 * scale, 0.05 * scale, 0.10 * scale, 0, 0, -0.02, coreMat);
    g.visible = false;
    return g;
  }

  buildModel(item) {
    const id = item ? item.id : '__hand__';
    if (this.modelCache.has(id)) return this.modelCache.get(id);

    const g = new THREE.Group();
    let muzzle = null;

    if (!item) {
      // Classic Minecraft Steve-style 3D right arm!
      const arm = new THREE.Group();
      arm.position.set(0.46, -0.44, -0.68);
      arm.rotation.set(0.32, -0.35, 0.22);
      this.addBox(arm, 0.18, 0.46, 0.18, 0, 0, 0, 0xc89b74); // forearm skin
      this.addBox(arm, 0.195, 0.22, 0.195, 0, -0.22, 0, 0x2d6e7a); // classic teal/survivor sleeve
      g.add(arm);
    } else if (item.id === 'axe') {
      // True 3D Minecraft Voxel Fire Axe!
      const axe = new THREE.Group();
      axe.position.set(0.44, -0.34, -0.66);
      axe.rotation.set(0.12, -0.22, 0.08);
      // Forearm holding handle
      this.addBox(axe, 0.13, 0.26, 0.13, 0.02, -0.24, 0.10, 0xc89b74, 0.45, 0, 0);
      this.addBox(axe, 0.145, 0.18, 0.145, 0.02, -0.38, 0.18, 0x2d6e7a, 0.45, 0, 0);
      // Wooden shaft + black grip tape
      this.addBox(axe, 0.055, 0.64, 0.055, 0, 0.08, 0, 0x855329);
      this.addBox(axe, 0.064, 0.18, 0.064, 0, -0.14, 0, 0x24262b);
      // Red fire-axe head (3D blocky)
      this.addBox(axe, 0.075, 0.17, 0.18, 0, 0.34, -0.06, 0xb82622);
      // Rear pickaxe spike
      this.addBox(axe, 0.045, 0.055, 0.12, 0, 0.35, 0.08, 0x99201c);
      this.addBox(axe, 0.032, 0.035, 0.06, 0, 0.35, 0.15, 0xd8e0e8);
      // Sharp silver beveled cutting blade
      this.addBox(axe, 0.042, 0.20, 0.06, 0, 0.34, -0.17, 0xe4ebf2);
      this.addBox(axe, 0.026, 0.19, 0.035, 0, 0.34, -0.21, 0xffffff);
      g.add(axe);
    } else if (item.id === 'pickaxe') {
      // True 3D Minecraft Iron Pickaxe!
      const p = new THREE.Group();
      p.position.set(0.44, -0.34, -0.66);
      p.rotation.set(0.12, -0.22, 0.08);
      this.addBox(p, 0.13, 0.24, 0.13, 0.02, -0.24, 0.10, 0xc89b74, 0.45, 0, 0);
      this.addBox(p, 0.052, 0.64, 0.052, 0, 0.06, 0, 0x855329);
      // Curved iron pick head
      this.addBox(p, 0.065, 0.075, 0.26, 0, 0.36, 0, 0xcfd8e3);
      this.addBox(p, 0.055, 0.065, 0.14, 0, 0.31, -0.16, 0xe4ebf2, 0.45, 0, 0);
      this.addBox(p, 0.055, 0.065, 0.14, 0, 0.31, 0.16, 0x9aa6b5, -0.45, 0, 0);
      g.add(p);
    } else if (item.id === 'shovel') {
      // True 3D Minecraft Shovel!
      const s = new THREE.Group();
      s.position.set(0.44, -0.34, -0.66);
      s.rotation.set(0.12, -0.22, 0.08);
      this.addBox(s, 0.13, 0.24, 0.13, 0.02, -0.24, 0.10, 0xc89b74, 0.45, 0, 0);
      this.addBox(s, 0.05, 0.60, 0.05, 0, 0.02, 0, 0x855329);
      this.addBox(s, 0.17, 0.20, 0.036, 0, 0.36, -0.01, 0xcfd8e3);
      this.addBox(s, 0.13, 0.06, 0.03, 0, 0.47, -0.01, 0xeef4fa);
      g.add(s);
    } else if (item.id === 'crowbar') {
      // True 3D Project Zomboid Red & Steel Crowbar!
      const c = new THREE.Group();
      c.position.set(0.43, -0.34, -0.64);
      c.rotation.set(0.15, -0.24, 0.10);
      this.addBox(c, 0.13, 0.24, 0.13, 0.02, -0.24, 0.10, 0xc89b74, 0.45, 0, 0);
      this.addBox(c, 0.048, 0.62, 0.048, 0, 0.06, 0, 0xc92a2a);
      // Curved steel hook on top
      this.addBox(c, 0.046, 0.05, 0.14, 0, 0.38, -0.06, 0xcfd8e3);
      this.addBox(c, 0.046, 0.08, 0.046, 0, 0.35, -0.13, 0x9aa6b5);
      // Flat steel pry bar bottom
      this.addBox(c, 0.06, 0.08, 0.03, 0, -0.26, 0.03, 0xcfd8e3, 0.35, 0, 0);
      g.add(c);
    } else if (item.id === 'hammer') {
      // True 3D PZ Claw Hammer!
      const h = new THREE.Group();
      h.position.set(0.44, -0.34, -0.64);
      h.rotation.set(0.14, -0.22, 0.08);
      this.addBox(h, 0.13, 0.24, 0.13, 0.02, -0.22, 0.10, 0xc89b74, 0.45, 0, 0);
      this.addBox(h, 0.052, 0.52, 0.052, 0, 0.04, 0, 0x996533);
      this.addBox(h, 0.085, 0.085, 0.22, 0, 0.30, -0.02, 0x6f7885);
      this.addBox(h, 0.075, 0.075, 0.05, 0, 0.30, -0.14, 0xbcc6d4); // hammer face
      this.addBox(h, 0.06, 0.05, 0.09, 0, 0.28, 0.12, 0x525963, -0.45, 0, 0); // claw
      g.add(h);
    } else if (item.id === 'knife') {
      // True 3D Silent Hunting Knife!
      const k = new THREE.Group();
      k.position.set(0.42, -0.34, -0.60);
      k.rotation.set(0.18, -0.28, 0.10);
      this.addBox(k, 0.13, 0.22, 0.13, 0.02, -0.18, 0.10, 0xc89b74, 0.45, 0, 0);
      this.addBox(k, 0.048, 0.18, 0.058, 0, -0.02, 0, 0x26292e);
      this.addBox(k, 0.085, 0.028, 0.095, 0, 0.08, 0, 0x7b838f); // crossguard
      this.addBox(k, 0.022, 0.28, 0.068, 0, 0.23, -0.01, 0xdce5f0); // sharp blade
      this.addBox(k, 0.014, 0.08, 0.045, 0, 0.40, -0.02, 0xffffff); // tip
      g.add(k);
    } else if (item.id === 'pistol') {
      // True 3D Minecraft Voxel 9mm Pistol!
      const gun = new THREE.Group();
      gun.position.set(0.32, -0.27, -0.56);
      // Slide & receiver
      this.addBox(gun, 0.085, 0.095, 0.36, 0, 0.04, -0.06, 0x3b414a);
      this.addBox(gun, 0.088, 0.042, 0.35, 0, 0.075, -0.06, 0x5c6472);
      // Barrel tip
      this.addBox(gun, 0.042, 0.042, 0.06, 0, 0.05, -0.26, 0x1e2126);
      // Tritium green iron sights (aligned cleanly in ADS!)
      this.addBox(gun, 0.016, 0.022, 0.02, -0.026, 0.105, 0.09, 0x1a1d22);
      this.addBox(gun, 0.016, 0.022, 0.02, 0.026, 0.105, 0.09, 0x1a1d22);
      this.addBox(gun, 0.012, 0.012, 0.012, -0.026, 0.108, 0.098, new THREE.MeshBasicMaterial({ color: 0x4dff70 }));
      this.addBox(gun, 0.012, 0.012, 0.012, 0.026, 0.108, 0.098, new THREE.MeshBasicMaterial({ color: 0x4dff70 }));
      this.addBox(gun, 0.016, 0.024, 0.02, 0, 0.106, -0.22, new THREE.MeshBasicMaterial({ color: 0xff6633 }));
      // Grip & trigger guard
      this.addBox(gun, 0.072, 0.20, 0.105, 0, -0.09, 0.06, 0x23262c, 0.22, 0, 0);
      this.addBox(gun, 0.026, 0.055, 0.09, 0, -0.03, -0.04, 0x23262c);
      // Blocky hands holding pistol
      this.addBox(gun, 0.12, 0.13, 0.13, 0, -0.10, 0.08, 0xc89b74);
      this.addBox(gun, 0.135, 0.135, 0.24, 0.06, -0.18, 0.24, 0x2d6e7a, 0.25, -0.2, 0);
      muzzle = this.makeMuzzleFlash(0, 0.05, -0.34, 0.85);
      gun.add(muzzle);
      g.add(gun);
    } else if (item.id === 'shotgun') {
      // True 3D Minecraft Voxel Pump Shotgun!
      const gun = new THREE.Group();
      gun.position.set(0.32, -0.28, -0.58);
      // Receiver
      this.addBox(gun, 0.095, 0.115, 0.28, 0, 0.02, 0.04, 0x2e333b);
      this.addBox(gun, 0.098, 0.035, 0.26, 0, 0.07, 0.04, 0x4c535f);
      // Twin blued-steel barrels + tube mag
      this.addBox(gun, 0.042, 0.042, 0.56, -0.024, 0.055, -0.32, 0x464e59);
      this.addBox(gun, 0.042, 0.042, 0.56, 0.024, 0.055, -0.32, 0x464e59);
      this.addBox(gun, 0.048, 0.044, 0.44, 0, 0.005, -0.26, 0x30353d);
      // Brass bead front sight
      this.addBox(gun, 0.016, 0.022, 0.018, 0, 0.085, -0.58, new THREE.MeshBasicMaterial({ color: 0xffd24c }));
      // Wooden pump forend & stock
      this.addBox(gun, 0.088, 0.075, 0.22, 0, -0.01, -0.26, 0x8a5427);
      this.addBox(gun, 0.082, 0.11, 0.28, 0, -0.04, 0.28, 0x73441e, -0.15, 0, 0);
      // Supporting hands
      this.addBox(gun, 0.11, 0.11, 0.12, -0.02, -0.06, -0.24, 0xc89b74);
      this.addBox(gun, 0.11, 0.12, 0.12, 0.02, -0.09, 0.16, 0xc89b74);
      muzzle = this.makeMuzzleFlash(0, 0.055, -0.66, 1.5);
      gun.add(muzzle);
      g.add(gun);
    } else if (item.id === 'rifle') {
      // True 3D Minecraft Voxel AK-74 Assault Rifle!
      const gun = new THREE.Group();
      gun.position.set(0.32, -0.28, -0.58);
      // Receiver + dust cover
      this.addBox(gun, 0.09, 0.115, 0.34, 0, 0.02, 0.02, 0x2b3038);
      this.addBox(gun, 0.084, 0.04, 0.30, 0, 0.085, 0.03, 0x464e59);
      // Rear sight block
      this.addBox(gun, 0.045, 0.03, 0.04, 0, 0.105, -0.12, 0x1d2026);
      this.addBox(gun, 0.01, 0.012, 0.01, -0.016, 0.118, -0.11, new THREE.MeshBasicMaterial({ color: 0x52ff77 }));
      this.addBox(gun, 0.01, 0.012, 0.01, 0.016, 0.118, -0.11, new THREE.MeshBasicMaterial({ color: 0x52ff77 }));
      // Wooden handguard & gas tube
      this.addBox(gun, 0.082, 0.09, 0.24, 0, 0.02, -0.26, 0x995528);
      this.addBox(gun, 0.044, 0.04, 0.24, 0, 0.068, -0.26, 0x3b414a);
      // Long barrel + hooded front sight post
      this.addBox(gun, 0.038, 0.038, 0.32, 0, 0.03, -0.52, 0x363c45);
      this.addBox(gun, 0.054, 0.054, 0.06, 0, 0.03, -0.66, 0x24282e);
      this.addBox(gun, 0.014, 0.07, 0.02, 0, 0.082, -0.60, 0x24282e);
      this.addBox(gun, 0.012, 0.014, 0.012, 0, 0.115, -0.60, new THREE.MeshBasicMaterial({ color: 0xff5533 }));
      // Curved bakelite banana magazine!
      this.addBox(gun, 0.056, 0.15, 0.085, 0, -0.10, -0.06, 0xa84b20, -0.18, 0, 0);
      this.addBox(gun, 0.056, 0.13, 0.085, 0, -0.21, -0.09, 0x964019, -0.38, 0, 0);
      // Wooden stock & pistol grip
      this.addBox(gun, 0.075, 0.11, 0.26, 0, -0.01, 0.30, 0x854921, -0.08, 0, 0);
      this.addBox(gun, 0.056, 0.14, 0.07, 0, -0.10, 0.11, 0x23262c, 0.25, 0, 0);
      // Hands
      this.addBox(gun, 0.105, 0.105, 0.11, -0.02, -0.05, -0.26, 0xc89b74);
      this.addBox(gun, 0.105, 0.11, 0.11, 0.02, -0.10, 0.12, 0xc89b74);
      muzzle = this.makeMuzzleFlash(0, 0.03, -0.74, 1.15);
      gun.add(muzzle);
      g.add(gun);
    } else if (item.id === 'torch') {
      // Classic Minecraft 3D Held Torch!
      const t = new THREE.Group();
      t.position.set(0.42, -0.34, -0.64);
      t.rotation.set(0.18, -0.25, 0.12);
      this.addBox(t, 0.07, 0.44, 0.07, 0, 0, 0, this.makeTileMaterial(11));
      this.addBox(t, 0.095, 0.11, 0.095, 0, 0.25, 0, new THREE.MeshBasicMaterial({ color: 0xffaa22 }));
      this.addBox(t, 0.06, 0.06, 0.06, 0, 0.28, 0, new THREE.MeshBasicMaterial({ color: 0xffffaa }));
      g.add(t);
    } else if (item.type === 'block' && item.blockId && BLOCK_INFO[item.blockId]) {
      // Iconic Minecraft 3D Held Block Cube (rotated 45 deg in bottom right)!
      const info = BLOCK_INFO[item.blockId];
      const sideTile = info.tile?.side ?? info.tile?.all ?? 0;
      const topTile = info.tile?.top ?? sideTile;
      const botTile = info.tile?.bottom ?? sideTile;
      const sideMat = this.makeTileMaterial(sideTile);
      const topMat = topTile === sideTile ? sideMat : this.makeTileMaterial(topTile);
      const botMat = botTile === sideTile ? sideMat : this.makeTileMaterial(botTile);
      const mats = [sideMat, sideMat, topMat, botMat, sideMat, sideMat];

      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), mats);
      cube.position.set(0.45, -0.34, -0.68);
      cube.rotation.set(0.22, Math.PI * 0.25, 0.08);
      g.add(cube);
    } else if (item.id === 'canned_food') {
      const c = new THREE.Group();
      c.position.set(0.42, -0.32, -0.62);
      c.rotation.set(0.2, -0.3, 0.1);
      this.addBox(c, 0.18, 0.24, 0.18, 0, 0, 0, 0xb0b8c2);
      this.addBox(c, 0.188, 0.15, 0.188, 0, 0, 0, 0xc73e28);
      this.addBox(c, 0.194, 0.055, 0.10, 0, 0, 0, 0xf2d06b);
      g.add(c);
    } else if (item.id === 'water') {
      const b = new THREE.Group();
      b.position.set(0.42, -0.32, -0.62);
      b.rotation.set(0.18, -0.28, 0.08);
      this.addBox(b, 0.15, 0.25, 0.15, 0, -0.02, 0, 0x3689d6);
      this.addBox(b, 0.09, 0.08, 0.09, 0, 0.14, 0, 0xd9e6f2);
      this.addBox(b, 0.10, 0.035, 0.10, 0, 0.19, 0, 0x1a5394);
      g.add(b);
    } else if (item.id === 'bandage') {
      const m = new THREE.Group();
      m.position.set(0.42, -0.33, -0.62);
      m.rotation.set(0.22, -0.45, 0.08);
      this.addBox(m, 0.28, 0.20, 0.14, 0, 0, 0, 0xe8eaed);
      this.addBox(m, 0.045, 0.12, 0.15, 0, 0, 0, 0xd92626);
      this.addBox(m, 0.12, 0.045, 0.15, 0, 0, 0, 0xd92626);
      g.add(m);
    } else if (item.id === 'antibiotics' || item.id === 'pills') {
      const p = new THREE.Group();
      p.position.set(0.42, -0.32, -0.60);
      p.rotation.set(0.18, -0.32, 0.08);
      const bodyCol = item.id === 'antibiotics' ? 0x2ea853 : 0xe8902a;
      this.addBox(p, 0.15, 0.22, 0.15, 0, -0.02, 0, bodyCol);
      this.addBox(p, 0.155, 0.09, 0.155, 0, -0.02, 0, 0xf2f5f8);
      this.addBox(p, 0.12, 0.06, 0.12, 0, 0.12, 0, 0xdfe5ec);
      g.add(p);
    } else {
      // Ammo / Cloth generic 3D voxel supply pack
      const p = new THREE.Group();
      p.position.set(0.42, -0.34, -0.64);
      p.rotation.set(0.22, -0.45, 0.08);
      const col = item.id === 'cloth' ? 0xcbc2a8 : item.id === 'ammo_shotgun' ? 0xb82b2b : 0x5c6b42;
      this.addBox(p, 0.22, 0.16, 0.16, 0, 0, 0, col);
      this.addBox(p, 0.23, 0.04, 0.17, 0, 0.03, 0, 0xd9a838);
      g.add(p);
    }

    const entry = { group: g, muzzle };
    this.modelCache.set(id, entry);
    return entry;
  }

  updateAndRender(renderer, dt, item, state) {
    const id = item ? item.id : '__hand__';
    if (id !== this.currentId) {
      if (this.activeGroup) this.root.remove(this.activeGroup);
      const entry = this.buildModel(item);
      this.activeGroup = entry.group;
      this.muzzleMesh = entry.muzzle;
      this.root.add(this.activeGroup);
      this.currentId = id;
      this.equipT = 1.0; // smooth Minecraft equip rise
    }

    if (this.equipT > 0) this.equipT = Math.max(0, this.equipT - dt * 5.5);

    const { bobX, bobY, swingT, recoilT, reloadT, muzzleFlash, aimT = 0 } = state;

    // Classic Minecraft smooth bob, swing arc, gun recoil, reload dip, & 3D ADS centering!
    const isGun = Boolean(item && item.type === 'gun');
    const adsOffsetX = isGun ? -0.32 * aimT : 0;
    const adsOffsetY = isGun ? 0.165 * aimT : 0;
    const adsOffsetZ = isGun ? 0.10 * aimT : 0;

    const bobScale = 1 - aimT * 0.78;
    const swingSin = Math.sin(swingT * Math.PI);

    this.root.position.set(
      adsOffsetX + bobX * 0.025 * bobScale - swingSin * 0.16,
      adsOffsetY - bobY * 0.022 * bobScale - this.equipT * 0.28 - reloadT * 0.24 - swingSin * 0.07,
      adsOffsetZ + recoilT * (item?.id === 'shotgun' ? 0.11 : 0.055) - swingSin * 0.10
    );

    this.root.rotation.set(
      recoilT * (item?.id === 'shotgun' ? 0.24 : 0.11) - swingSin * 0.78 - reloadT * 0.45,
      swingSin * 0.35,
      swingSin * 0.22 - reloadT * 0.25
    );

    if (this.muzzleMesh) {
      this.muzzleMesh.visible = muzzleFlash > 0;
      if (muzzleFlash > 0) {
        this.muzzleMesh.rotation.z = Math.random() * Math.PI;
      }
    }
    this.flashLight.intensity = muzzleFlash > 0 ? 4.5 : 0;

    // Second render pass with cleared depth buffer (never clips into blocks!)
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}
