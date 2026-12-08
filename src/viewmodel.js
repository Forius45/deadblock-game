import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BLOCK_INFO } from './constants.js';
import { ATLAS_TILES, TILE_PX } from './textures.js';
import { BLOCK_MODELS, doorModel } from './block-models.js';

const GLOVE = 0x855f46;
const SLEEVE = 0x36474c;
const TILE_COLORS = {
  5: 0x777d7a, 8: 0x735335, 11: 0x9d744b, 12: 0x876044, 15: 0xe9a337,
  16: 0xe88428, 17: 0x815334, 21: 0xa0784e, 22: 0xb64235, 23: 0xcac3ad, 27: 0x515553, 30: 0x333734,
};

const EQUIPMENT_DETAILS = {
  axe: [[0.077, 0.10, 0.08, 0, 0.30, 0, 0x672d25], [0.066, 0.035, 0.066, 0, -0.07, 0, 0xa59b72]],
  pickaxe: [[0.074, 0.14, 0.074, 0, 0.30, 0, 0x58666c], [0.065, 0.19, 0.065, 0, -0.13, 0, 0x393a31]],
  shovel: [[0.034, 0.18, 0.015, 0, 0.36, 0.015, 0x899599], [0.075, 0.055, 0.075, 0, -0.21, 0, 0x414847]],
  crowbar: [[0.055, 0.17, 0.055, 0, -0.06, 0, 0x783635], [0.031, 0.12, 0.015, 0, 0.13, 0.025, 0xdb6a52]],
  hammer: [[0.065, 0.16, 0.061, 0, -0.13, 0, 0x40382e], [0.065, 0.028, 0.094, 0, 0.255, 0.03, 0x3f484d]],
  knife: [[0.025, 0.17, 0.054, 0.008, 0.22, -0.005, 0x9ba8b1], [0.055, 0.035, 0.064, 0, -0.115, 0, 0x666452]],
  pistol: [[0.093, 0.022, 0.18, 0, 0.002, -0.08, 0x252b2e], [0.093, 0.014, 0.07, 0, 0.058, 0.05, 0x777e78]],
  shotgun: [[0.091, 0.084, 0.028, 0, -0.01, -0.20, 0x563923], [0.093, 0.080, 0.028, 0, -0.01, -0.29, 0x563923]],
  rifle: [[0.086, 0.092, 0.028, 0, 0.02, -0.19, 0x603e29], [0.085, 0.093, 0.025, 0, 0.02, -0.32, 0x603e29]],
};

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
    this.dropGeometry = new Map();
    this.dropMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.muzzleMesh = null;
    this.activeGroup = null;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setLighting(dayFactor, daylight, flashlightOn, nearbyGlow) {
    const bounce = Math.max(nearbyGlow, flashlightOn ? 1 - daylight : 0);
    this.hemi.intensity = (0.55 + dayFactor * 0.55) * daylight + bounce * 0.32;
    this.dirLight.intensity = (0.65 + dayFactor * 0.65) * daylight + bounce * 0.35;
    this.ambientVisible = daylight > 0.02 || bounce > 0.04;
    this.root.visible = this.ambientVisible;
  }

  addBox(parent, w, h, d, x, y, z, colorOrMat, rx = 0, ry = 0, rz = 0) {
    const mat =
      typeof colorOrMat === 'number'
        ? new THREE.MeshLambertMaterial({ color: colorOrMat })
        : colorOrMat;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    if (colorOrMat === GLOVE || colorOrMat === SLEEVE) mesh.userData.viewOnly = true;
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
    const material = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.4 });
    material.userData.dropColor = TILE_COLORS[tileIdx] ?? 0x746e5e;
    return material;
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
    g.traverse((part) => { part.userData.viewOnly = true; });
    g.visible = false;
    return g;
  }

  addCylinder(parent, radius, height, y, color, topRadius = radius) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(topRadius, radius, height, 8),
      new THREE.MeshLambertMaterial({ color }));
    mesh.position.y = y;
    parent.add(mesh);
  }

  buildSupply(item) {
    const group = new THREE.Group();
    group.position.set(0.42, -0.33, -0.62);
    group.rotation.set(0.21, -0.32, 0.09);
    const box = (...dimensions) => this.addBox(group, ...dimensions);
    if (item.id === 'water' || item.id === 'dirty_water') {
      const clean = item.id === 'water';
      this.addCylinder(group, 0.083, 0.23, -0.03, clean ? 0x5e98a7 : 0x797957);
      this.addCylinder(group, 0.083, 0.07, 0.117, clean ? 0x91c3cb : 0xa4a187, 0.042);
      this.addCylinder(group, 0.047, 0.045, 0.17, clean ? 0x285763 : 0x72552e);
      this.addCylinder(group, 0.086, 0.062, -0.040, clean ? 0xe0e0c7 : 0x99865a);
    } else if (item.id === 'canned_food' || item.id === 'cooked_food') {
      const stew = item.id === 'cooked_food';
      this.addCylinder(group, 0.104, 0.17, 0, stew ? 0x8a6946 : 0xa37c42, stew ? 0.13 : 0.104);
      this.addCylinder(group, stew ? 0.132 : 0.108, 0.022, 0.09, stew ? 0xbc9565 : 0xb8bdb4);
      this.addCylinder(group, 0.108, 0.016, -0.086, 0x8c8e82);
      box(0.045, 0.008, 0.034, 0.026, 0.105, 0, stew ? 0x7f5330 : 0x686d66);
      if (stew) box(0.10, 0.024, 0.048, 0.145, 0.06, 0, 0x6f5b43);
      else this.addCylinder(group, 0.108, 0.080, 0, 0xa04436);
    } else if (item.id === 'antibiotics' || item.id === 'pills') {
      this.addCylinder(group, 0.073, 0.17, -0.02, item.id === 'antibiotics' ? 0x597654 : 0x9a6740);
      this.addCylinder(group, 0.075, 0.063, -0.018, 0xd1caaf);
      this.addCylinder(group, 0.077, 0.054, 0.094, 0xb9b9a5);
    } else if (item.id === 'bandage') {
      box(0.24, 0.17, 0.11, 0, 0, 0, 0xc6c6ad);
      box(0.24, 0.036, 0.12, 0, -0.07, 0, 0x777a66);
      box(0.035, 0.11, 0.118, 0, 0.013, 0, 0xa54135);
      box(0.11, 0.035, 0.12, 0, 0.013, 0, 0xa54135);
    } else if (item.id === 'book') {
      box(0.21, 0.24, 0.062, 0, 0, 0, 0x555c55);
      box(0.185, 0.218, 0.065, 0.009, 0, 0, 0xc6b78e);
      box(0.215, 0.244, 0.012, 0, 0, 0.039, 0x5b6c62);
      box(0.025, 0.244, 0.085, -0.095, 0, 0, 0x434944);
      box(0.103, 0.048, 0.013, 0.012, 0.055, 0.041, 0x9d9a72);
    } else if (item.id === 'cloth' || item.id === 'splint') {
      if (item.id === 'cloth') {
        box(0.23, 0.08, 0.17, 0, 0, 0, 0xb6aa8d);
        box(0.20, 0.038, 0.16, 0.018, 0.050, 0, 0xcec2a4);
      } else {
        for (const x of [-0.045, 0.045]) box(0.064, 0.34, 0.036, x, 0, 0, 0xa07c55);
        for (const y of [-0.094, 0.094]) box(0.163, 0.052, 0.054, 0, y, 0, 0xc1b599);
      }
    } else if (item.id === 'nails') {
      for (const [x, tilt] of [[-0.06, -0.18], [0, 0.09], [0.063, 0.24]]) {
        box(0.024, 0.17, 0.024, x, 0, 0, 0x6f7978, 0, 0, tilt);
        box(0.049, 0.021, 0.049, x - 0.085 * tilt, 0.084, 0, 0xa4a79a);
      }
    } else if (item.id === 'cigarettes') {
      box(0.14, 0.19, 0.073, 0, 0, 0, 0x934e45);
      box(0.146, 0.050, 0.075, 0, 0.048, 0, 0xcdc4a7);
      for (const x of [-0.04, 0, 0.04]) box(0.026, 0.052, 0.026, x, 0.111, 0, 0xc69a5e);
    } else if (item.type === 'backpack') {
      const c = item.bagColor || 0x45583c;
      box(0.24, 0.28, 0.13, 0, 0, 0, c);
      box(0.18, 0.13, 0.06, 0, -0.05, 0.08, c);
      box(0.25, 0.06, 0.14, 0, 0.12, 0.01, 0x2d312e);
      for (const x of [-0.07, 0.07]) box(0.03, 0.22, 0.04, x, 0.02, -0.08, 0x2d312e);
    } else if (item.id === 'battery') {
      this.addCylinder(group, 0.045, 0.21, 0, 0x323837);
      this.addCylinder(group, 0.046, 0.12, -0.003, 0x71964d);
      this.addCylinder(group, 0.045, 0.016, 0.104, 0x8e9b97);
      this.addCylinder(group, 0.025, 0.024, 0.122, 0xc3cbc4);
      box(0.031, 0.008, 0.008, 0, -0.003, 0.044, 0xe0eaba);
      box(0.008, 0.031, 0.008, 0, -0.003, 0.044, 0xe0eaba);
    } else if (item.id === 'fuel_can') {
      box(.18,.20,.095,0,-.01,0,0xa44331);
      box(.10,.032,.036,-.01,.111,0,0xb9563a);
      box(.045,.045,.050,.065,.104,0,0x514d42);
      box(.029,.12,.008,0,-.01,.05,0xcf7150);
    } else if (item.id === 'coffee') {
      this.addCylinder(group,.064,.21,0,0x9b583e);
      box(.12,.05,.12,0,.118,0,0x899399);
    } else if (item.id === 'jerky' || item.id === 'berries') {
      const colors = item.id === 'jerky' ? [0x98583a,0x7e4130] : [0x99486c,0xb76280];
      box(.11,.087,.13,-.035,-.029,0,colors[0]);
      box(.08,.079,.09,.059,.018,.02,colors[1]);
    } else if (item.id === 'raw_food') {
      box(0.20, 0.09, 0.18, 0, 0, 0, 0x9a5048);
      box(0.15, 0.032, 0.14, 0.01, 0.059, 0.01, 0xb47468);
      box(0.045, 0.13, 0.19, -0.023, 0, 0, 0xc5b999, 0, 0, -0.14);
    } else if (item.id === 'charcoal') {
      box(0.14, 0.11, 0.13, -0.04, -0.01, 0.01, 0x26282a, 0.18, 0.24, -0.12);
      box(0.12, 0.09, 0.11, 0.06, 0.03, -0.02, 0x1e2022, -0.22, 0.36, 0.18);
      box(0.08, 0.07, 0.08, 0.0, 0.07, 0.04, 0x35383c, 0.12, -0.25, 0.22);
      box(0.035, 0.035, 0.035, 0.01, 0.04, 0.065, 0xd86026);
    } else if (item.id === 'repair_kit') {
      box(0.25, 0.15, 0.14, 0, -0.01, 0, 0x9c3228);
      box(0.26, 0.045, 0.15, 0, 0.07, 0, 0xb63f33);
      box(0.12, 0.028, 0.028, 0, 0.11, 0, 0x8d959b);
      box(0.055, 0.045, 0.018, 0, 0.045, 0.078, 0xd2b360);
      box(0.16, 0.032, 0.018, 0, -0.015, 0.076, 0xa8b0b5);
    } else if (item.id === 'bottle_cap') {
      this.addCylinder(group, 0.088, 0.022, 0, 0xb8382c);
      this.addCylinder(group, 0.082, 0.008, 0.014, 0xd8d8d0);
      this.addCylinder(group, 0.094, 0.009, -0.008, 0x9aa0a6);
    } else {
      const color = item.id === 'ammo_shotgun' ? 0x984b39 : item.id === 'ammo_rifle' ? 0x5b6546 : 0x77734f;
      box(0.23, 0.13, 0.17, 0, -0.025, 0, color);
      box(0.233, 0.034, 0.174, 0, 0.038, 0, 0x383e37);
      for (const x of [-0.061, 0, 0.061]) box(0.029, 0.031, 0.059, x, 0.064, 0, 0xb69b55);
    }
    return group;
  }

  createDropMesh(item) {
    if (!item || (item.type === 'block' && !BLOCK_INFO[item.blockId]?.customMesh)) return null;
    if (!this.dropGeometry.has(item.id)) {
      const { group } = this.buildModel(item);
      group.updateMatrixWorld(true);
      const inverse = group.matrixWorld.clone().invert();
      const parts = [];
      group.traverse((mesh) => {
        if (!mesh.isMesh || mesh.userData.viewOnly) return;
        const geometry = mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
        const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const color = material.userData.dropColor !== undefined
          ? new THREE.Color(material.userData.dropColor) : material.color;
        const vertexColors = new Float32Array(geometry.attributes.position.count * 3);
        for (let i = 0; i < vertexColors.length; i += 3) color.toArray(vertexColors, i);
        geometry.setAttribute('color', new THREE.BufferAttribute(vertexColors, 3));
        parts.push(geometry);
      });
      if (!parts.length) return null;
      const geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      if (!geometry) return null;
      geometry.center();
      geometry.computeBoundingBox();
      const size = geometry.boundingBox.getSize(new THREE.Vector3());
      const scale = 0.44 / Math.max(size.x, size.y, size.z);
      geometry.scale(scale, scale, scale);
      this.dropGeometry.set(item.id, geometry);
    }
    return new THREE.Mesh(this.dropGeometry.get(item.id), this.dropMaterial);
  }

  buildModel(item) {
    const id = item ? item.id : '__hand__';
    if (this.modelCache.has(id)) return this.modelCache.get(id);

    const g = new THREE.Group();
    let muzzle = null;

    if (!item) {
      // Padded glove and rolled jacket cuff.
      const arm = new THREE.Group();
      arm.position.set(0.46, -0.44, -0.68);
      arm.rotation.set(0.32, -0.35, 0.22);
      this.addBox(arm, 0.18, 0.46, 0.18, 0, 0, 0, GLOVE); // forearm skin
      this.addBox(arm, 0.195, 0.22, 0.195, 0, -0.22, 0, SLEEVE); // classic teal/survivor sleeve
      this.addBox(arm, 0.195, 0.070, 0.19, 0, -0.08, 0, 0x586469);
      this.addBox(arm, 0.154, 0.10, 0.028, 0, 0.15, 0.091, 0xa47f61);
      g.add(arm);
    } else if (item.id === 'axe') {
      // True 3D Minecraft Voxel Fire Axe!
      const axe = new THREE.Group();
      axe.position.set(0.44, -0.34, -0.66);
      axe.rotation.set(0.12, -0.22, 0.08);
      // Forearm holding handle
      this.addBox(axe, 0.13, 0.26, 0.13, 0.02, -0.24, 0.10, GLOVE, 0.45, 0, 0);
      this.addBox(axe, 0.145, 0.18, 0.145, 0.02, -0.38, 0.18, SLEEVE, 0.45, 0, 0);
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
      this.addBox(p, 0.13, 0.24, 0.13, 0.02, -0.24, 0.10, GLOVE, 0.45, 0, 0);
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
      this.addBox(s, 0.13, 0.24, 0.13, 0.02, -0.24, 0.10, GLOVE, 0.45, 0, 0);
      this.addBox(s, 0.05, 0.60, 0.05, 0, 0.02, 0, 0x855329);
      this.addBox(s, 0.17, 0.20, 0.036, 0, 0.36, -0.01, 0xcfd8e3);
      this.addBox(s, 0.13, 0.06, 0.03, 0, 0.47, -0.01, 0xeef4fa);
      g.add(s);
    } else if (item.id === 'crowbar') {
      // True 3D Project Zomboid Red & Steel Crowbar!
      const c = new THREE.Group();
      c.position.set(0.43, -0.34, -0.64);
      c.rotation.set(0.15, -0.24, 0.10);
      this.addBox(c, 0.13, 0.24, 0.13, 0.02, -0.24, 0.10, GLOVE, 0.45, 0, 0);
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
      this.addBox(h, 0.13, 0.24, 0.13, 0.02, -0.22, 0.10, GLOVE, 0.45, 0, 0);
      this.addBox(h, 0.052, 0.52, 0.052, 0, 0.04, 0, 0x996533);
      this.addBox(h, 0.085, 0.085, 0.22, 0, 0.30, -0.02, 0x6f7885);
      this.addBox(h, 0.075, 0.075, 0.05, 0, 0.30, -0.14, 0xbcc6d4); // hammer face
      this.addBox(h, 0.06, 0.05, 0.09, 0, 0.28, 0.12, 0x525963, -0.45, 0, 0); // claw
      g.add(h);
    } else if (item.id === 'machete' || item.id === 'bat') {
      const tool = new THREE.Group();
      tool.position.set(.42, -.34, -.64);
      tool.rotation.set(.25, -.28, -.22);
      this.addBox(tool, .11, .19, .12, 0, -.08, .02, GLOVE);
      this.addBox(tool, .058, .22, .075, 0, .02, 0, 0x624024);
      if (item.id === 'machete') {
        this.addBox(tool, .035, .49, .12, 0, .32, -.01, 0x89969b);
        this.addBox(tool, .018, .46, .025, 0, .32, -.083, 0xd4dce0);
      } else {
        this.addBox(tool, .083, .49, .088, 0, .32, 0, 0x916841);
        for (let i = 0; i < 5; i++) this.addBox(tool, .13, .018, .022, 0, .31 + i * .055, 0, 0x9eacae, 0, i, .15);
      }
      g.add(tool);
    } else if (item.id === 'revolver' || item.id === 'carbine') {
      const long = item.id === 'carbine';
      const gun = new THREE.Group();
      gun.position.set(.32, -.28, -.56);
      this.addBox(gun, .093, .106, long ? .39 : .21, 0, .035, 0, 0x555c61);
      this.addBox(gun, .046, .052, long ? .62 : .29, 0, .057, long ? -.44 : -.20, 0x353e47);
      this.addBox(gun, .084, .18, .10, 0, -.09, .075, 0x70462d, .23, 0, 0);
      if (long) {
        this.addBox(gun, .089, .08, .48, 0, -.02, -.11, 0x815033);
        this.addBox(gun, .087, .13, .30, 0, -.02, .26, 0x65412a);
        this.addBox(gun, .059, .059, .16, 0, .129, -.06, 0x383c41);
      } else this.addBox(gun, .12, .11, .137, 0, .049, -.046, 0x7c8388);
      this.addBox(gun, .12, .116, .12, 0, -.12, .11, GLOVE);
      muzzle = this.makeMuzzleFlash(0, .06, long ? -.78 : -.36, .93);
      gun.add(muzzle);
      g.add(gun);
    } else if (item.id === 'knife') {
      // True 3D Silent Hunting Knife!
      const k = new THREE.Group();
      k.position.set(0.42, -0.34, -0.60);
      k.rotation.set(0.18, -0.28, 0.10);
      this.addBox(k, 0.13, 0.22, 0.13, 0.02, -0.18, 0.10, GLOVE, 0.45, 0, 0);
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
      this.addBox(gun, 0.12, 0.13, 0.13, 0, -0.10, 0.08, GLOVE);
      this.addBox(gun, 0.135, 0.135, 0.24, 0.06, -0.18, 0.24, SLEEVE, 0.25, -0.2, 0);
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
      this.addBox(gun, 0.11, 0.11, 0.12, -0.02, -0.06, -0.24, GLOVE);
      this.addBox(gun, 0.11, 0.12, 0.12, 0.02, -0.09, 0.16, GLOVE);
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
      this.addBox(gun, 0.105, 0.105, 0.11, -0.02, -0.05, -0.26, GLOVE);
      this.addBox(gun, 0.105, 0.11, 0.11, 0.02, -0.10, 0.12, GLOVE);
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
    } else if (BLOCK_MODELS[BLOCK_INFO[item.blockId]?.customMesh] || item.id === 'door') {
      const prop = new THREE.Group();
      prop.position.set(0.43, -0.32, -0.64);
      prop.rotation.set(0.25, 0.48, 0.12);
      let parts = item.id === 'door' ? doorModel(false, false, true) : BLOCK_MODELS[BLOCK_INFO[item.blockId].customMesh];
      if (item.id === 'bed') {
        parts = [BLOCK_MODELS.bed_head_z, BLOCK_MODELS.bed_foot_z].flatMap((half, index) =>
          half.map(([x,y,z,X,Y,Z,tile]) => [x,y,z+index-.5,X,Y,Z+index-.5,tile]));
        prop.scale.setScalar(.78);
      }
      for (const [x0, y0, z0, x1, y1, z1, tile] of parts) {
        this.addBox(prop, (x1 - x0) * 0.38, (y1 - y0) * 0.38, (z1 - z0) * 0.38,
          (x0 + x1 - 1) * 0.19, (y0 + y1 - 1) * 0.19, (z0 + z1 - 1) * 0.19, this.makeTileMaterial(tile));
      }
      g.add(prop);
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
    } else {
      g.add(this.buildSupply(item));
    }

    if (EQUIPMENT_DETAILS[id]) {
      for (const detail of EQUIPMENT_DETAILS[id]) this.addBox(g.children[0], ...detail);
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
      adsOffsetX + bobX * 0.014 * bobScale - swingSin * 0.16,
      adsOffsetY - bobY * 0.012 * bobScale - this.equipT * 0.28 - reloadT * 0.24 - swingSin * 0.07,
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
    this.root.visible = this.ambientVisible !== false || muzzleFlash > 0 || item?.id === 'torch';
    this.flashLight.intensity = muzzleFlash > 0 ? 4.5 : 0;

    // Second render pass with cleared depth buffer (never clips into blocks!)
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}
