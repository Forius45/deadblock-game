import * as THREE from 'three';
import {
  BLOCK,
  BLOCK_INFO,
  DAY_LENGTH_SECONDS,
  ITEMS,
  MAX_CARRY_WEIGHT,
  RECIPES,
} from './constants.js';
import {
  createBlockAtlas,
  createBreakStageTextures,
  createItemIcons,
} from './textures.js';
import { VoxelWorld } from './world.js';
import { ParticleSystem, ZombieManager } from './zombies.js';
import { DropManager } from './drops.js';
import { AtmosphereSystem, renderMinimap } from './atmosphere.js';
import { ViewModel3D } from './viewmodel.js';
import {
  BODY_PARTS,
  PROFESSIONS,
  SKILL_DEFS,
  TRAITS,
  ZomboidState,
} from './zomboid.js';
import { HOTBAR_SIZE, INVENTORY_SIZE, Inventory } from './inventory.js';
import { sound } from './audio.js';
import {
  hasSaveGame,
  loadGameData,
  loadSettings,
  saveGameData,
  saveSettings,
} from './save.js';

// ---------------- DOM ELEMENTS ----------------
const el = {
  container: document.getElementById('game-container'),
  damageOverlay: document.getElementById('damage-overlay'),
  hud: document.getElementById('hud'),
  hudDay: document.getElementById('hud-day'),
  hudWeather: document.getElementById('hud-weather'),
  hudCoords: document.getElementById('hud-coords'),
  hudKills: document.getElementById('hud-kills'),
  hudFlashlight: document.getElementById('hud-flashlight'),
  pzMoodles: document.getElementById('pz-moodles'),
  minimapBox: document.getElementById('minimap-box'),
  minimapCanvas: document.getElementById('minimap-canvas'),
  hudBaseDist: document.getElementById('hud-base-dist'),
  controlsHint: document.getElementById('controls-hint'),
  hitmarker: document.getElementById('hitmarker'),
  targetInfo: document.getElementById('target-info'),
  mineProgress: document.getElementById('mine-progress'),
  mineProgressFill: document.getElementById('mine-progress-fill'),
  toasts: document.getElementById('toasts'),
  barHp: document.getElementById('bar-hp'),
  valHp: document.getElementById('val-hp'),
  barHunger: document.getElementById('bar-hunger'),
  valHunger: document.getElementById('val-hunger'),
  barThirst: document.getElementById('bar-thirst'),
  valThirst: document.getElementById('val-thirst'),
  barStamina: document.getElementById('bar-stamina'),
  valStamina: document.getElementById('val-stamina'),
  barFatigue: document.getElementById('bar-fatigue'),
  valFatigue: document.getElementById('val-fatigue'),
  valWeight: document.getElementById('val-weight'),
  heldName: document.getElementById('held-name'),
  ammoDisplay: document.getElementById('ammo-display'),
  reloadMsg: document.getElementById('reload-msg'),
  hotbar: document.getElementById('hotbar'),
  clickLockBanner: document.getElementById('click-lock-banner'),

  menuMain: document.getElementById('menu-main'),
  menuSettings: document.getElementById('menu-settings'),
  menuPause: document.getElementById('menu-pause'),
  menuCharCreate: document.getElementById('menu-charcreate'),
  menuInventory: document.getElementById('menu-inventory'),
  menuGameover: document.getElementById('menu-gameover'),
  menuExit: document.getElementById('menu-exit'),

  charPoints: document.getElementById('char-points'),
  profList: document.getElementById('prof-list'),
  traitList: document.getElementById('trait-list'),
  btnCharBack: document.getElementById('btn-char-back'),
  btnCharStart: document.getElementById('btn-char-start'),

  tabInv: document.getElementById('tab-inv'),
  tabHealth: document.getElementById('tab-health'),
  tabSkills: document.getElementById('tab-skills'),
  paneInv: document.getElementById('pane-inv'),
  paneHealth: document.getElementById('pane-health'),
  paneSkills: document.getElementById('pane-skills'),
  craftTitle: document.getElementById('craft-title'),
  bodyPartsList: document.getElementById('body-parts-list'),
  pzSummaryBox: document.getElementById('pz-summary-box'),
  skillsList: document.getElementById('skills-list'),

  btnContinue: document.getElementById('btn-continue'),
  btnNewGame: document.getElementById('btn-new-game'),
  btnMainSettings: document.getElementById('btn-main-settings'),
  btnExit: document.getElementById('btn-exit'),
  btnSettingsBack: document.getElementById('btn-settings-back'),
  btnResume: document.getElementById('btn-resume'),
  btnSave: document.getElementById('btn-save'),
  btnPauseSettings: document.getElementById('btn-pause-settings'),
  btnToMain: document.getElementById('btn-to-main'),
  btnCloseInv: document.getElementById('btn-close-inv'),
  btnRestart: document.getElementById('btn-restart'),
  btnGoMain: document.getElementById('btn-go-main'),
  btnExitBack: document.getElementById('btn-exit-back'),

  optSensitivity: document.getElementById('opt-sensitivity'),
  valSensitivity: document.getElementById('val-sensitivity'),
  optVolume: document.getElementById('opt-volume'),
  valVolume: document.getElementById('val-volume'),

  invGridBackpack: document.getElementById('inv-grid-backpack'),
  invGridHotbar: document.getElementById('inv-grid-hotbar'),
  invItemDesc: document.getElementById('inv-item-desc'),
  craftList: document.getElementById('craft-list'),

  gameoverReason: document.getElementById('gameover-reason'),
  goDays: document.getElementById('go-days'),
  goKills: document.getElementById('go-kills'),
  goBlocks: document.getElementById('go-blocks'),
};

const minimapCtx = el.minimapCanvas.getContext('2d');
minimapCtx.imageSmoothingEnabled = false;

// ---------------- THREE.JS SETUP ----------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x79a8ff);
scene.fog = new THREE.FogExp2(0x79a8ff, 0.014);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 128);
camera.rotation.order = 'YXZ';
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
el.container.appendChild(renderer.domElement);

// Lighting (with crisp real-time sun shadows!)
const hemiLight = new THREE.HemisphereLight(0xd9d2c2, 0x3b352e, 0.72);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffe6bd, 1.15);
sunLight.position.set(30, 50, 20);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 1024;
sunLight.shadow.mapSize.height = 1024;
sunLight.shadow.camera.near = 4;
sunLight.shadow.camera.far = 110;
const SHADOW_RANGE = 32;
sunLight.shadow.camera.left = -SHADOW_RANGE;
sunLight.shadow.camera.right = SHADOW_RANGE;
sunLight.shadow.camera.top = SHADOW_RANGE;
sunLight.shadow.camera.bottom = -SHADOW_RANGE;
sunLight.shadow.bias = -0.0014;
sunLight.shadow.normalBias = 0.06;
const sunTarget = new THREE.Object3D();
scene.add(sunTarget);
sunLight.target = sunTarget;
scene.add(sunLight);

// Blocky pixel Sun & Moon in the sky
const sunMesh = new THREE.Mesh(
  new THREE.BoxGeometry(5.5, 5.5, 5.5),
  new THREE.MeshBasicMaterial({ color: 0xffe694, fog: false })
);
scene.add(sunMesh);

const moonMesh = new THREE.Mesh(
  new THREE.BoxGeometry(4.2, 4.2, 4.2),
  new THREE.MeshBasicMaterial({ color: 0xd4e6ff, fog: false })
);
scene.add(moonMesh);

// Player Flashlight & Dynamic Gun Muzzle Flash Light
const flashlight = new THREE.SpotLight(0xfff5dc, 0, 28, Math.PI / 4.8, 0.42, 1.3);
flashlight.position.set(0.15, -0.1, 0);
const flashTarget = new THREE.Object3D();
flashTarget.position.set(0, 0, -10);
camera.add(flashlight);
camera.add(flashTarget);
flashlight.target = flashTarget;

const muzzleLight = new THREE.PointLight(0xff9933, 0, 14, 1.8);
muzzleLight.position.set(0.25, -0.15, -0.8);
camera.add(muzzleLight);

// Dynamic PointLight pool for nearest torches & campfires
const LIGHT_POOL_SIZE = 6;
const torchLights = [];
for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
  const pl = new THREE.PointLight(0xff9933, 0, 14, 1.6);
  scene.add(pl);
  torchLights.push(pl);
}

// Classic Minecraft black wireframe block outline + 8-stage 3D block crack overlay!
const selectGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006));
const selectMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.72 });
const selectionBox = new THREE.LineSegments(selectGeo, selectMat);
selectionBox.visible = false;
scene.add(selectionBox);

const breakStageTextures = createBreakStageTextures();
const crackMat = new THREE.MeshBasicMaterial({
  map: breakStageTextures[0],
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
});
const crackBox = new THREE.Mesh(new THREE.BoxGeometry(1.008, 1.008, 1.008), crackMat);
crackBox.visible = false;
scene.add(crackBox);

// ---------------- CORE SYSTEMS ----------------
const atlas = createBlockAtlas();
const itemIcons = createItemIcons(atlas.canvas);
const world = new VoxelWorld(scene, atlas.texture);
const particles = new ParticleSystem(scene);
const dropMgr = new DropManager(scene, world, atlas.canvas, itemIcons);
const atmosphere = new AtmosphereSystem(scene);
const viewModel = new ViewModel3D(atlas.canvas);
const zombieMgr = new ZombieManager(scene, world, particles);
const inventory = new Inventory();
const pz = new ZomboidState();

let selectedProf = 'firefighter';
let selectedTraits = new Set();
let activeInvTab = 'inv';
let heliSoundTimer = 0;
let forageCooldown = 0;
let sneakXpTimer = 0;

// ---------------- GAME STATE ----------------
let settings = loadSettings();
sound.setVolume(settings.volume);

let appState = 'menu'; // menu | playing | paused | inventory | settings | gameover | exit
let settingsReturnTo = 'menu';
let pointerLocked = false;
let hadPointerLockThisPlay = false;

const keys = {};
let mouseLeftDown = false;
let mouseRightDown = false;

const player = {
  pos: new THREE.Vector3(8.5, 8, 8.5),
  vel: new THREE.Vector3(),
  yaw: 0,
  pitch: 0,
  onGround: false,
  hp: 100,
  hunger: 100,
  thirst: 100,
  stamina: 100,
  exhausted: false, // prevents sprint-flickering at low stamina!
  fatigue: 100, // 100 = rested, 0 = exhausted (Project Zomboid)
  bleeding: false,
  infected: false,
  panic: 0, // 0..100
  crouching: false,
  underRoof: false,
  nearWarmth: false,
  weatherHurtTimer: 0,
  moodleTimer: 0,
  shoveCooldown: 0,
  flashlightOn: false,
  stepDist: 0,
  bobPhase: 0,
  attackCooldown: 0,
  swingT: 0,
  recoilT: 0,
  muzzleFlash: 0,
  aimT: 0,
  reloading: false,
  reloadTimer: 0,
  reloadDuration: 1,
  hurtFlash: 0,
  hitmarkerTimer: 0,
  screenShake: 0,
  campfireHealTimer: 0,
};

let baseWaypoint = { x: -8, z: -8 };
let minimapTimer = 0;

let mining = {
  active: false,
  key: null,
  x: 0,
  y: 0,
  z: 0,
  progress: 0,
  soundTimer: 0,
};

let worldStats = {
  day: 1,
  timeOfDay: 0.34, // 08:10 morning
  kills: 0,
  blocksMined: 0,
  announcedNight: false,
  autoSaveTimer: 0,
  menuAngle: 0,
};

let swapSlotIdx = null; // for clicking slots in inventory screen

// ---------------- HELPERS & TOASTS ----------------
function showToast(text) {
  const div = document.createElement('div');
  div.className = 'toast';
  div.textContent = text;
  el.toasts.appendChild(div);
  setTimeout(() => div.remove(), 2650);
}

function hideAllScreens() {
  el.menuMain.classList.add('hidden');
  el.menuCharCreate.classList.add('hidden');
  el.menuSettings.classList.add('hidden');
  el.menuPause.classList.add('hidden');
  el.menuInventory.classList.add('hidden');
  el.menuGameover.classList.add('hidden');
  el.menuExit.classList.add('hidden');
}

function setInvTab(tabName) {
  activeInvTab = tabName;
  el.tabInv.classList.toggle('primary', tabName === 'inv');
  el.tabHealth.classList.toggle('primary', tabName === 'health');
  el.tabSkills.classList.toggle('primary', tabName === 'skills');
  el.paneInv.classList.toggle('hidden', tabName !== 'inv');
  el.paneHealth.classList.toggle('hidden', tabName !== 'health');
  el.paneSkills.classList.toggle('hidden', tabName !== 'skills');
  if (tabName === 'inv') renderInventoryModal();
  else if (tabName === 'health') renderHealthPanel();
  else if (tabName === 'skills') renderSkillsPanel();
}

function renderCharCreate() {
  let pts = 4;
  for (const tid of selectedTraits) {
    const t = TRAITS.find((x) => x.id === tid);
    if (t) pts += t.points;
  }
  el.charPoints.textContent = `Очки черт: ${pts}`;
  el.charPoints.classList.toggle('negative', pts < 0);
  el.btnCharStart.disabled = pts < 0;

  el.profList.innerHTML = '';
  for (const p of Object.values(PROFESSIONS)) {
    const card = document.createElement('div');
    card.className = `prof-card${selectedProf === p.id ? ' selected' : ''}`;
    card.innerHTML = `
      <div class="card-top"><span>${p.icon} ${p.name}</span><span>Профессия</span></div>
      <div class="card-desc">${p.desc}</div>
    `;
    card.addEventListener('click', () => {
      selectedProf = p.id;
      renderCharCreate();
    });
    el.profList.appendChild(card);
  }

  el.traitList.innerHTML = '';
  for (const t of TRAITS) {
    const active = selectedTraits.has(t.id);
    const card = document.createElement('div');
    card.className = `trait-card${active ? ` selected ${t.positive ? 'pos' : 'neg'}` : ''}`;
    const sign = t.points > 0 ? `+${t.points}` : `${t.points}`;
    card.innerHTML = `
      <div class="card-top"><span>${t.name}</span><span>${sign} очк.</span></div>
      <div class="card-desc">${t.desc}</div>
    `;
    card.addEventListener('click', () => {
      if (selectedTraits.has(t.id)) selectedTraits.delete(t.id);
      else selectedTraits.add(t.id);
      renderCharCreate();
    });
    el.traitList.appendChild(card);
  }
}

function setAppState(nextState) {
  appState = nextState;
  hideAllScreens();
  mouseLeftDown = false;
  mouseRightDown = false;
  resetMining();

  if (nextState === 'menu') {
    el.hud.classList.add('hidden');
    el.menuMain.classList.remove('hidden');
    el.btnContinue.classList.toggle('hidden', !hasSaveGame());
    exitPointerLockSafe();
  } else if (nextState === 'charcreate') {
    el.hud.classList.add('hidden');
    el.menuCharCreate.classList.remove('hidden');
    renderCharCreate();
    exitPointerLockSafe();
  } else if (nextState === 'playing') {
    el.hud.classList.remove('hidden');
    el.clickLockBanner.classList.toggle('hidden', pointerLocked);
    updateHotbarUI();
    updateWeaponHUD();
  } else if (nextState === 'paused') {
    el.hud.classList.remove('hidden');
    el.menuPause.classList.remove('hidden');
    exitPointerLockSafe();
  } else if (nextState === 'inventory') {
    el.hud.classList.remove('hidden');
    el.menuInventory.classList.remove('hidden');
    swapSlotIdx = null;
    setInvTab(activeInvTab);
    exitPointerLockSafe();
  } else if (nextState === 'settings') {
    el.optSensitivity.value = settings.sensitivity.toFixed(1);
    el.valSensitivity.textContent = settings.sensitivity.toFixed(1);
    el.optVolume.value = Math.round(settings.volume * 100);
    el.valVolume.textContent = `${Math.round(settings.volume * 100)}%`;
    el.menuSettings.classList.remove('hidden');
    exitPointerLockSafe();
  } else if (nextState === 'gameover') {
    el.hud.classList.add('hidden');
    el.goDays.textContent = String(worldStats.day);
    el.goKills.textContent = String(worldStats.kills);
    el.goBlocks.textContent = String(worldStats.blocksMined);
    el.menuGameover.classList.remove('hidden');
    exitPointerLockSafe();
  } else if (nextState === 'exit') {
    el.hud.classList.add('hidden');
    el.menuExit.classList.remove('hidden');
    exitPointerLockSafe();
  }
}

function requestPointerLockSafe() {
  try {
    if (document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
      const p = renderer.domElement.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch {
    // ignore
  }
}

function exitPointerLockSafe() {
  try {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  } catch {
    // ignore
  }
}

function resetMining() {
  mining.active = false;
  mining.key = null;
  mining.progress = 0;
  crackBox.visible = false;
  el.mineProgress.classList.add('hidden');
}

// ---------------- GAME INIT / SAVE / LOAD ----------------
function startNewGame(profId = selectedProf, traitArr = Array.from(selectedTraits)) {
  sound.init();
  pz.reset(profId, traitArr);
  const seed = Math.floor(Math.random() * 900000) + 10000;
  world.generate(seed, null, 8, 8);
  particles.clear();
  dropMgr.clear();
  zombieMgr.clearAll();
  inventory.giveStarterKit(pz.getProfession(), pz.hasTrait('smoker'));

  const sy = world.getSurfaceY(8, 8);
  player.pos.set(8.5, sy + 0.1, 8.5);
  player.vel.set(0, 0, 0);
  player.yaw = 0.7;
  player.pitch = -0.05;
  player.hp = pz.getMaxHp();
  player.hunger = 100;
  player.thirst = 100;
  player.stamina = 100;
  player.exhausted = false;
  player.fatigue = 100;
  player.bleeding = false;
  player.infected = false;
  player.panic = 0;
  player.crouching = false;
  player.flashlightOn = false;
  player.reloading = false;
  player.hurtFlash = 0;
  atmosphere.setWeather('clear');

  worldStats = {
    day: 1,
    timeOfDay: 0.34,
    kills: 0,
    blocksMined: 0,
    announcedNight: false,
    autoSaveTimer: 0,
    menuAngle: 0,
  };
  baseWaypoint = { x: -8, z: -8 };

  // Spawn a few initial wandering zombies around the crossroads
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.4;
    const dist = 20 + Math.random() * 14;
    zombieMgr.spawnZombie(8.5 + Math.cos(angle) * dist, 8.5 + Math.sin(angle) * dist, false);
  }

  hadPointerLockThisPlay = false;
  setAppState('playing');
  requestPointerLockSafe();
  showToast('День 1: обыщите жёлтые ящики в руинах и укрепите убежище до ночи!');
}

function continueSavedGame() {
  const data = loadGameData();
  if (!data) {
    startNewGame();
    return;
  }
  sound.init();
  const px = data.player?.x ?? 8.5;
  const pz = data.player?.z ?? 8.5;
  world.generate(data.seed || 42019, data.modifiedBlocks || null, px, pz);
  particles.clear();
  dropMgr.clear();
  zombieMgr.clearAll();
  inventory.deserialize(data.inventory);
  if (data.pz) pz.deserialize(data.pz);
  else pz.reset('firefighter', []);

  player.pos.set(px, data.player?.y ?? world.getSurfaceY(px, pz) + 0.1, pz);
  player.vel.set(0, 0, 0);
  player.yaw = data.player.yaw || 0;
  player.pitch = data.player.pitch || 0;
  player.hp = data.player.hp ?? 100;
  player.hunger = data.player.hunger ?? 100;
  player.thirst = data.player.thirst ?? 100;
  player.stamina = data.player.stamina ?? 100;
  player.fatigue = data.player.fatigue ?? 100;
  player.bleeding = Boolean(data.player.bleeding);
  player.infected = Boolean(data.player.infected);
  player.panic = data.player.panic ?? 0;
  player.crouching = false;
  player.flashlightOn = Boolean(data.player.flashlightOn);
  player.reloading = false;
  player.hurtFlash = 0;
  if (data.weatherId) atmosphere.setWeather(data.weatherId);

  worldStats.day = data.worldStats?.day ?? 1;
  worldStats.timeOfDay = data.worldStats?.timeOfDay ?? 0.34;
  worldStats.kills = data.worldStats?.kills ?? 0;
  worldStats.blocksMined = data.worldStats?.blocksMined ?? 0;
  worldStats.announcedNight = false;
  worldStats.autoSaveTimer = 0;
  baseWaypoint = data.baseWaypoint || { x: -8, z: -8 };

  // Respawn some nearby zombies across the infinite world
  for (let i = 0; i < 6; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 20 + Math.random() * 16;
    zombieMgr.spawnZombie(player.pos.x + Math.cos(angle) * dist, player.pos.z + Math.sin(angle) * dist, Math.random() < 0.25);
  }

  hadPointerLockThisPlay = false;
  setAppState('playing');
  requestPointerLockSafe();
  showToast('Сохранение загружено!');
}

function performSave(silent = false) {
  const ok = saveGameData({
    seed: world.seed,
    modifiedBlocks: world.getModifiedBlocksObject(),
    inventory: inventory.serialize(),
    player: {
      x: player.pos.x,
      y: player.pos.y,
      z: player.pos.z,
      yaw: player.yaw,
      pitch: player.pitch,
      hp: player.hp,
      hunger: player.hunger,
      thirst: player.thirst,
      stamina: player.stamina,
      fatigue: player.fatigue,
      bleeding: player.bleeding,
      infected: player.infected,
      panic: player.panic,
      flashlightOn: player.flashlightOn,
    },
    weatherId: atmosphere.weatherId,
    pz: pz.serialize(),
    worldStats: {
      day: worldStats.day,
      timeOfDay: worldStats.timeOfDay,
      kills: worldStats.kills,
      blocksMined: worldStats.blocksMined,
    },
    baseWaypoint,
  });
  if (!silent) {
    showToast(ok ? 'Игра сохранена!' : 'Не удалось сохранить игру');
  }
}

// ---------------- UI RENDERING ----------------
function createSlotElement(slotIndex, showKey = false) {
  const slot = inventory.slots[slotIndex];
  const div = document.createElement('div');
  div.className = 'slot';
  if (showKey && slotIndex === inventory.selected) div.classList.add('active');
  if (swapSlotIdx === slotIndex) div.classList.add('selected-swap');

  if (showKey) {
    const k = document.createElement('span');
    k.className = 'slot-key';
    k.textContent = String(slotIndex + 1);
    div.appendChild(k);
  }

  if (slot && ITEMS[slot.id]) {
    const img = document.createElement('img');
    img.src = itemIcons[slot.id] || '';
    img.alt = ITEMS[slot.id].name;
    div.appendChild(img);

    if (slot.count > 1) {
      const cnt = document.createElement('span');
      cnt.className = 'slot-count';
      cnt.textContent = String(slot.count);
      div.appendChild(cnt);
    }
  }
  return div;
}

function updateHotbarUI() {
  el.hotbar.innerHTML = '';
  for (let i = 0; i < HOTBAR_SIZE; i++) {
    const div = createSlotElement(i, true);
    el.hotbar.appendChild(div);
  }
}

function updateWeaponHUD() {
  const item = inventory.getSelectedItem();
  el.heldName.textContent = item ? item.name : 'Пустые руки';
  if (item && item.type === 'gun') {
    const inMag = inventory.gunMag[item.id] ?? 0;
    const reserve = inventory.countItem(item.ammoItem);
    el.ammoDisplay.textContent = `${inMag} / ${reserve}`;
    el.ammoDisplay.classList.remove('hidden');
  } else {
    el.ammoDisplay.classList.add('hidden');
  }
  el.reloadMsg.classList.toggle('hidden', !player.reloading);
  el.hudFlashlight.textContent = `Фонарик [F]: ${player.flashlightOn ? 'ВКЛ' : 'ВЫКЛ'}`;
}

function renderInventoryModal() {
  el.invGridBackpack.innerHTML = '';
  el.invGridHotbar.innerHTML = '';

  const bindSlotEvents = (div, idx) => {
    div.addEventListener('mouseenter', () => {
      const s = inventory.slots[idx];
      if (s && ITEMS[s.id]) {
        el.invItemDesc.innerHTML = `<b>${ITEMS[s.id].name}</b> (x${s.count}) — ${ITEMS[s.id].desc}`;
      } else {
        el.invItemDesc.textContent = 'Пустой слот.';
      }
    });
    div.addEventListener('click', () => {
      if (swapSlotIdx === null) {
        if (inventory.slots[idx]) {
          swapSlotIdx = idx;
          renderInventoryModal();
        }
      } else {
        inventory.swapSlots(swapSlotIdx, idx);
        swapSlotIdx = null;
        sound.pickup();
        updateHotbarUI();
        updateWeaponHUD();
        renderInventoryModal();
      }
    });
  };

  for (let i = HOTBAR_SIZE; i < INVENTORY_SIZE; i++) {
    const div = createSlotElement(i, false);
    bindSlotEvents(div, i);
    el.invGridBackpack.appendChild(div);
  }

  for (let i = 0; i < HOTBAR_SIZE; i++) {
    const div = createSlotElement(i, true);
    bindSlotEvents(div, i);
    el.invGridHotbar.appendChild(div);
  }

  // Crafting recipes list (supports Campfire Cooking!)
  el.craftTitle.textContent = player.nearWarmth
    ? 'Рецепты крафта (🔥 У костра: доступна готовка!)'
    : 'Рецепты крафта (подойдите к Костру для готовки)';
  el.craftList.innerHTML = '';
  for (const r of RECIPES) {
    const outDef = ITEMS[r.output.id];
    const can = inventory.canCraft(r, player.nearWarmth);

    const row = document.createElement('div');
    row.className = 'craft-row';

    const info = document.createElement('div');
    info.className = 'craft-info';

    const img = document.createElement('img');
    img.src = itemIcons[r.output.id] || '';
    info.appendChild(img);

    const text = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'craft-name';
    name.textContent = `${outDef.name} ${r.output.count > 1 ? `x${r.output.count}` : ''}`;
    text.appendChild(name);

    const reqs = document.createElement('div');
    reqs.className = 'craft-reqs';
    const fireTag = r.needsCampfire
      ? `<span class="${player.nearWarmth ? 'req-ok' : 'req-no'}">🔥 Костёр</span> • `
      : '';
    reqs.innerHTML =
      fireTag +
      r.inputs
        .map((inp) => {
          const have = inventory.countItem(inp.id);
          const cls = have >= inp.count ? 'req-ok' : 'req-no';
          return `<span class="${cls}">${ITEMS[inp.id].name}: ${have}/${inp.count}</span>`;
        })
        .join(' • ');
    text.appendChild(reqs);
    info.appendChild(text);

    const btn = document.createElement('button');
    btn.className = 'btn small primary';
    btn.textContent = r.needsCampfire ? 'Приготовить' : 'Создать';
    btn.disabled = !can;
    btn.addEventListener('click', () => {
      if (inventory.craft(r.id, player.nearWarmth)) {
        sound.craft();
        gainSkillXp(r.needsCampfire ? 'cooking' : 'carpentry', 18);
        showToast(`${r.needsCampfire ? 'Приготовлено' : 'Создано'}: ${outDef.name} x${r.output.count}`);
        updateHotbarUI();
        updateWeaponHUD();
        renderInventoryModal();
      }
    });

    row.appendChild(info);
    row.appendChild(btn);
    el.craftList.appendChild(row);
  }
}

function gainSkillXp(skillId, amount) {
  pz.addSkillXp(skillId, amount, (def, lvl) => {
    sound.craft();
    showToast(`⭐ Навык повышен: ${def.icon} ${def.name} (Ур. ${lvl})!`);
  });
}

function renderHealthPanel() {
  el.bodyPartsList.innerHTML = '';
  const woundLabels = {
    scratch: 'Царапина',
    laceration: 'Рваная рана',
    bite: 'Укус зомби!',
    fracture: 'Перелом!',
  };

  for (const bp of BODY_PARTS) {
    const p = pz.body[bp.id];
    const row = document.createElement('div');
    const cls = !p.wound ? '' : p.bandaged ? 'bandaged' : 'wounded';
    row.className = `body-row ${cls}`;

    let statusText = '<span class="req-ok">Здоров</span>';
    if (p.wound) {
      const parts = [woundLabels[p.wound] || p.wound];
      if (p.bandaged) parts.push(p.dirty ? 'Грязная повязка!' : 'Перевязано');
      else parts.push(p.wound === 'fracture' ? 'Нужна Шина!' : 'Кровоточит!');
      if (p.infected) parts.push('☣ Заражено');
      statusText = `<span class="${p.bandaged && !p.dirty && !p.infected ? 'req-ok' : 'req-no'}">${parts.join(' • ')}</span>`;
    }

    const left = document.createElement('div');
    left.innerHTML = `<b>${bp.name}</b><div class="body-status">${statusText}</div>`;
    row.appendChild(left);

    const actions = document.createElement('div');
    actions.className = 'body-actions';

    if (p.wound && p.wound !== 'fracture' && (!p.bandaged || p.dirty)) {
      const bBtn = document.createElement('button');
      bBtn.className = 'btn small primary';
      bBtn.textContent = p.dirty ? 'Сменить бинт' : 'Бинт';
      bBtn.disabled = inventory.countItem('bandage') <= 0;
      bBtn.addEventListener('click', () => {
        if (inventory.removeItem('bandage', 1)) {
          pz.applyBandage(bp.id);
          const heal = Math.round(18 * (1 + pz.getSkillLevel('firstAid') * 0.15));
          player.hp = Math.min(pz.getMaxHp(), player.hp + heal);
          gainSkillXp('firstAid', 20);
          sound.consume();
          updateHotbarUI();
          renderHealthPanel();
        }
      });
      actions.appendChild(bBtn);
    }

    if (p.wound === 'fracture' && !p.bandaged) {
      const sBtn = document.createElement('button');
      sBtn.className = 'btn small primary';
      sBtn.textContent = 'Шина';
      sBtn.disabled = inventory.countItem('splint') <= 0;
      sBtn.addEventListener('click', () => {
        if (inventory.removeItem('splint', 1)) {
          pz.applySplint(bp.id);
          gainSkillXp('firstAid', 28);
          sound.consume();
          updateHotbarUI();
          renderHealthPanel();
        }
      });
      actions.appendChild(sBtn);
    }

    if (p.infected) {
      const aBtn = document.createElement('button');
      aBtn.className = 'btn small';
      aBtn.textContent = 'Антибиотики';
      aBtn.disabled = inventory.countItem('antibiotics') <= 0;
      aBtn.addEventListener('click', () => {
        if (inventory.removeItem('antibiotics', 1)) {
          pz.disinfectAll(bp.id);
          gainSkillXp('firstAid', 24);
          sound.consume();
          updateHotbarUI();
          renderHealthPanel();
        }
      });
      actions.appendChild(aBtn);
    }

    row.appendChild(actions);
    el.bodyPartsList.appendChild(row);
  }

  const prof = pz.getProfession();
  const traitNames = Array.from(pz.traits)
    .map((id) => TRAITS.find((t) => t.id === id)?.name)
    .filter(Boolean);

  el.pzSummaryBox.innerHTML = `
    <div><b>Профессия:</b> ${prof.icon} ${prof.name}</div>
    <div><b>Черты:</b> ${traitNames.length ? traitNames.join(', ') : 'Нет'}</div>
    <div><b>Макс. здоровье:</b> ${Math.ceil(player.hp)} / ${pz.getMaxHp()}</div>
    <div><b>Стресс:</b> ${Math.round(pz.stress)}%</div>
    <div><b>Паника:</b> ${Math.round(player.panic)}%</div>
    <div><b>Скука:</b> ${Math.round(pz.boredom)}%</div>
    <div><b>Тошнота / Болезнь:</b> ${Math.round(pz.sickness)}%</div>
    <div><b>Влажность:</b> ${Math.round(pz.wetness)}%</div>
    <div style="margin-top:8px; color:#b8ae9e; font-size:11px;">
      Совет: меняйте грязные повязки, иначе начнётся заражение. При падении с высоты возможен перелом ноги (лечится Шиной).
    </div>
  `;
}

function renderSkillsPanel() {
  el.skillsList.innerHTML = '';
  for (const def of SKILL_DEFS) {
    const sk = pz.skills[def.id];
    const needed = 60 + sk.level * 50;
    const pct = sk.level >= 5 ? 100 : Math.min(100, Math.round((sk.xp / needed) * 100));
    const stars = '★'.repeat(sk.level) + '☆'.repeat(5 - sk.level);

    const row = document.createElement('div');
    row.className = 'skill-row';
    row.innerHTML = `
      <div class="skill-top">
        <span>${def.icon} ${def.name}</span>
        <span style="color:#f2be42">${stars} (Ур. ${sk.level}/5)</span>
      </div>
      <div class="skill-bar"><div class="skill-fill" style="width:${pct}%"></div></div>
      <div class="card-desc">${def.desc}</div>
    `;
    el.skillsList.appendChild(row);
  }
}

// ---------------- PLAYER COLLISION & PHYSICS ----------------
function playerCollides(x, y, z) {
  const hw = 0.29;
  const h = 1.78;
  const minX = Math.floor(x - hw);
  const maxX = Math.floor(x + hw);
  const minY = Math.floor(y);
  const maxY = Math.floor(y + h);
  const minZ = Math.floor(z - hw);
  const maxZ = Math.floor(z + hw);
  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (world.isSolid(bx, by, bz)) return true;
      }
    }
  }
  return false;
}

function blockOverlapsPlayer(bx, by, bz) {
  const hw = 0.30;
  return (
    player.pos.x + hw > bx &&
    player.pos.x - hw < bx + 1 &&
    player.pos.y + 1.8 > by &&
    player.pos.y < by + 1 &&
    player.pos.z + hw > bz &&
    player.pos.z - hw < bz + 1
  );
}

function getCameraDir() {
  const dir = new THREE.Vector3(0, 0, -1);
  dir.applyEuler(camera.rotation);
  return dir.normalize();
}

// ---------------- COMBAT & INTERACTIONS ----------------
function startReload() {
  const item = inventory.getSelectedItem();
  if (!item || item.type !== 'gun' || player.reloading) return;
  const current = inventory.gunMag[item.id] ?? 0;
  if (current >= item.magSize) return;
  if (inventory.countItem(item.ammoItem) <= 0) {
    showToast('Нет патронов!');
    sound.emptyClick();
    return;
  }
  player.reloading = true;
  const reloadBonus = pz.getProfession().reloadBonus || 0;
  player.reloadDuration = item.reloadTime * (1 - reloadBonus);
  player.reloadTimer = player.reloadDuration;
  sound.reload();
  updateWeaponHUD();
}

function finishReload() {
  player.reloading = false;
  const item = inventory.getSelectedItem();
  if (!item || item.type !== 'gun') {
    updateWeaponHUD();
    return;
  }
  const current = inventory.gunMag[item.id] ?? 0;
  const need = item.magSize - current;
  const available = inventory.countItem(item.ammoItem);
  const load = Math.min(need, available);
  if (load > 0) {
    inventory.removeItem(item.ammoItem, load);
    inventory.gunMag[item.id] = current + load;
  }
  updateHotbarUI();
  updateWeaponHUD();
}

function onZombieKilled(zombie) {
  worldStats.kills++;
  el.hudKills.textContent = `Зомби убито: ${worldStats.kills}`;
  const p = zombie.group.position;
  // Brute drops guaranteed rich loot!
  if (zombie.isBrute) {
    dropMgr.spawn('metal', 2, p.x, p.y + 0.8, p.z, true);
    dropMgr.spawn('ammo_rifle', 12, p.x + 0.2, p.y + 0.8, p.z, true);
    if (Math.random() < 0.35 && inventory.countItem('rifle') === 0) {
      dropMgr.spawn('rifle', 1, p.x - 0.2, p.y + 0.9, p.z, true);
    } else {
      dropMgr.spawn('bandage', 1, p.x - 0.2, p.y + 0.8, p.z, true);
    }
    showToast('Громила повержен! Выпали ценные припасы.');
    return;
  }
  // Drop physical spinning 3D loot like in Minecraft!
  const r = Math.random();
  if (r < 0.30) {
    dropMgr.spawn('cloth', 1, p.x, p.y + 0.7, p.z, true);
  } else if (r < 0.58) {
    const ar = Math.random();
    const ammo = ar < 0.5 ? 'ammo_pistol' : ar < 0.78 ? 'ammo_rifle' : 'ammo_shotgun';
    const amt = ammo === 'ammo_rifle' ? 6 : ammo === 'ammo_pistol' ? 4 : 2;
    dropMgr.spawn(ammo, amt, p.x, p.y + 0.7, p.z, true);
  } else if (r < 0.74) {
    dropMgr.spawn('metal', 1, p.x, p.y + 0.7, p.z, true);
  } else if (r < 0.84) {
    dropMgr.spawn('bandage', 1, p.x, p.y + 0.7, p.z, true);
  }
}

function fireGun(item) {
  if (player.reloading || player.attackCooldown > 0) return;
  const inMag = inventory.gunMag[item.id] ?? 0;
  if (inMag <= 0) {
    sound.emptyClick();
    startReload();
    return;
  }

  inventory.gunMag[item.id] = inMag - 1;
  player.attackCooldown = item.cooldown;
  player.recoilT = 1.0;
  player.muzzleFlash = 0.07;
  const adsMult = player.aimT > 0.4 ? 0.55 : 1.0;
  player.pitch = Math.min(Math.PI / 2 - 0.05, player.pitch + item.recoil * adsMult);
  player.screenShake = Math.max(
    player.screenShake,
    item.id === 'shotgun' ? 0.17 : item.id === 'rifle' ? 0.055 : 0.08
  );

  if (item.id === 'shotgun') sound.shotgunShot();
  else if (item.id === 'rifle') sound.rifleShot();
  else sound.pistolShot();

  // Gunshot noise alerts zombies!
  zombieMgr.alertNear(player.pos, 46);

  const origin = camera.position.clone();
  const baseDir = getCameraDir();
  // Tracer starts slightly down-right from eye (muzzle position in world space)
  const rightVec = new THREE.Vector3(1, 0, 0).applyEuler(camera.rotation);
  const upVec = new THREE.Vector3(0, 1, 0).applyEuler(camera.rotation);
  const muzzleOrigin = origin
    .clone()
    .addScaledVector(baseDir, 0.55)
    .addScaledVector(rightVec, 0.18 * (1 - player.aimT * 0.7))
    .addScaledVector(upVec, -0.14);

  let hitAny = false;
  const aimSkill = pz.getSkillLevel('aiming');
  const panicSpreadMult = 1 + (player.panic / 100) * 0.75;
  const skillSpreadMult = Math.max(0.4, 1 - aimSkill * 0.12);
  const spread = item.spread * (player.aimT > 0.4 ? 0.45 : 1.0) * panicSpreadMult * skillSpreadMult;

  for (let p = 0; p < item.pellets; p++) {
    const dir = baseDir.clone();
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    const blockHit = world.raycast(origin, dir, item.range);
    const maxDist = blockHit ? blockHit.dist : item.range;
    const zHit = zombieMgr.raycastHit(origin, dir, maxDist);

    let tracerEnd;
    if (zHit) {
      hitAny = true;
      tracerEnd = zHit.point;
      const baseDmg = item.damage * (1 + aimSkill * 0.08);
      const dmg = zHit.headshot ? Math.round(baseDmg * 1.65) : Math.round(baseDmg);
      zombieMgr.damageZombie(zHit.zombie, dmg, zHit.point, dir, onZombieKilled);
    } else if (blockHit) {
      const impact = origin.clone().addScaledVector(dir, blockHit.dist - 0.05);
      tracerEnd = impact;
      particles.burst(impact, 0xc8c0a8, 4, 2.4);
      if (blockHit.blockId === BLOCK.GLASS) {
        world.setBlock(blockHit.x, blockHit.y, blockHit.z, BLOCK.AIR);
        sound.blockBreak();
      }
    } else {
      tracerEnd = origin.clone().addScaledVector(dir, Math.min(32, item.range));
    }
    atmosphere.spawnTracer(muzzleOrigin, tracerEnd);
  }

  if (hitAny) {
    player.hitmarkerTimer = 0.14;
    gainSkillXp('aiming', 8);
  }

  updateWeaponHUD();
  if (inventory.gunMag[item.id] === 0 && inventory.countItem(item.ammoItem) > 0) {
    setTimeout(() => {
      if (appState === 'playing') startReload();
    }, 180);
  }
}

function tryMeleeAttack(item) {
  if (player.attackCooldown > 0) return false;
  const range = item?.range || 2.3;
  const fatiguePenalty = player.fatigue < 25 ? 0.7 : 1.0;
  const skillMult = 1 + pz.getSkillLevel('melee') * 0.10 + (pz.hasTrait('strong') ? 0.15 : 0);
  const dmg = Math.round((item?.damage || 16) * fatiguePenalty * skillMult);
  const origin = camera.position.clone();
  const dir = getCameraDir();
  const blockHit = world.raycast(origin, dir, range);
  // Generous 0.25 tie-breaker so attacking a zombie on a lower block ALWAYS hits the zombie instead of digging beneath it!
  const zMaxDist = blockHit ? Math.min(range, blockHit.dist + 0.25) : range;
  const zHit = zombieMgr.raycastHit(origin, dir, zMaxDist);
  if (zHit) {
    player.attackCooldown = item?.cooldown || 0.42;
    player.swingT = 1.0;
    player.stamina = Math.max(0, player.stamina - 4);
    sound.swing();
    const hsMult = item?.headshotMult || 1.45;
    const finalDmg = zHit.headshot ? Math.round(dmg * hsMult) : dmg;
    const kbVec = dir.clone().multiplyScalar(item?.knockback || 1.0);
    zombieMgr.damageZombie(zHit.zombie, finalDmg, zHit.point, kbVec, onZombieKilled);
    gainSkillXp('melee', 7);
    if (!item?.silent) zombieMgr.alertNear(player.pos, 14);
    player.hitmarkerTimer = 0.15;
    return true;
  }
  return false;
}

function shoutPZ() {
  sound.shout();
  zombieMgr.alertNear(player.pos, 42);
  showToast('Вы крикнули: «ЭЙ! СЮДА!» (зомби поблизости услышали вас)');
}

function tryForage() {
  if (forageCooldown > 0) {
    showToast('Осмотритесь немного позже...');
    return;
  }
  const footBlock = world.getBlock(Math.floor(player.pos.x), Math.floor(player.pos.y - 0.5), Math.floor(player.pos.z));
  if (footBlock !== BLOCK.GRASS_DEAD && footBlock !== BLOCK.DIRT) {
    showToast('Собирательство работает на траве и земле (вне дорог и зданий).');
    return;
  }
  forageCooldown = 3.5;
  player.stamina = Math.max(0, player.stamina - 6);
  const lvl = pz.getSkillLevel('foraging');
  const roll = Math.random() + lvl * 0.06;
  let foundId = 'stone';
  let foundAmt = 1;
  if (roll < 0.30) { foundId = 'stone'; foundAmt = 1 + (Math.random() < 0.4 ? 1 : 0); }
  else if (roll < 0.56) { foundId = 'planks'; foundAmt = 1 + (Math.random() < 0.4 ? 1 : 0); }
  else if (roll < 0.78) { foundId = 'raw_food'; foundAmt = 1; }
  else if (roll < 0.94) { foundId = 'cloth'; foundAmt = 1 + (Math.random() < 0.35 ? 1 : 0); }
  else { foundId = 'antibiotics'; foundAmt = 1; }

  const dir = getCameraDir();
  dropMgr.spawn(foundId, foundAmt, player.pos.x + dir.x * 0.9, player.pos.y + 0.5, player.pos.z + dir.z * 0.9, true);
  gainSkillXp('foraging', 18);
  sound.pickup();
  showToast(`🌿 Найдено при поиске: ${ITEMS[foundId].name} x${foundAmt}`);
}

function tryShove() {
  if (player.shoveCooldown > 0 || player.stamina < 10) return;
  player.shoveCooldown = 0.65;
  player.swingT = 0.85;
  player.stamina = Math.max(0, player.stamina - 10);
  sound.swing();
  const pushed = zombieMgr.shoveNear(player.pos, getCameraDir());
  if (pushed > 0) {
    sound.zombieHit();
    player.hitmarkerTimer = 0.12;
  }
}

function trySleep(fromBed = false) {
  if (zombieMgr.hasZombieNear(player.pos, 13)) {
    showToast('Нельзя спать: рядом зомби!');
    return;
  }
  if (!fromBed && !player.underRoof && !player.nearWarmth) {
    showToast('Слишком опасно спать на открытом воздухе! Зайдите в здание или поставьте спальник.');
    return;
  }
  if (player.fatigue > 88 && !fromBed) {
    showToast('Вы ещё полны сил (бодрость > 88%).');
    return;
  }
  // Advance ~5 in-game hours safely!
  const prevTime = worldStats.timeOfDay;
  worldStats.timeOfDay = (worldStats.timeOfDay + 5 / 24) % 1.0;
  if (worldStats.timeOfDay < prevTime) {
    worldStats.day++;
    worldStats.announcedNight = false;
  }
  player.fatigue = 100;
  player.stamina = 100;
  player.panic = 0;
  if (!player.bleeding && !player.infected) {
    player.hp = Math.min(100, player.hp + 25);
  }
  player.hunger = Math.max(5, player.hunger - 12);
  player.thirst = Math.max(5, player.thirst - 15);
  sound.consume();
  performSave(true);
  showToast('Вы поспали 5 часов. Бодрость и силы восстановлены!');
}

function breakBlock(x, y, z, blockId) {
  const info = BLOCK_INFO[blockId];
  if (!info || !Number.isFinite(info.hardness)) return;

  if (info.isDoor) {
    world.breakDoorPair(x, y, z);
  } else {
    world.setBlock(x, y, z, BLOCK.AIR);
  }
  worldStats.blocksMined++;
  sound.blockBreak();
  particles.burst(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), 0x8f7958, 12, 3.2);

  // Spawn physical Minecraft-style spinning 3D drops!
  if (info.isCrate) {
    const drops = inventory.rollCrateLoot(false);
    for (const d of drops) {
      dropMgr.spawn(d.id, d.count, x + 0.5, y + 0.45, z + 0.5, true);
    }
    showToast('Ящик взломан! Соберите выпавшие припасы.');
  } else if (info.dropItem) {
    const chance = info.dropChance ?? 1.0;
    if (Math.random() <= chance) {
      dropMgr.spawn(info.dropItem, info.dropCount || 1, x + 0.5, y + 0.45, z + 0.5, false);
    }
  }
}

function dropSelectedItem() {
  const slot = inventory.getSelectedSlot();
  if (!slot) return;
  const itemId = slot.id;
  inventory.consumeSelected(1);
  const dir = getCameraDir();
  const sx = player.pos.x + dir.x * 1.15;
  const sy = player.pos.y + 1.35 + dir.y * 0.4;
  const sz = player.pos.z + dir.z * 1.15;
  dropMgr.spawn(itemId, 1, sx, sy, sz, false);
  // Toss it forward so it doesn't instantly snap back into inventory
  const latest = dropMgr.drops[dropMgr.drops.length - 1];
  if (latest) {
    latest.vel.set(dir.x * 4.8, Math.max(1.8, dir.y * 4.2 + 2.2), dir.z * 4.8);
    latest.age = -0.55; // brief grace before magnetic pickup
  }
  player.swingT = 0.6;
  sound.swing();
  updateHotbarUI();
  updateWeaponHUD();
}

function handleRightClick() {
  if (appState !== 'playing') return;
  const origin = camera.position.clone();
  const dir = getCameraDir();
  const hit = world.raycast(origin, dir, 5.0);

  // 1a. Toggle full 2-block-tall Minecraft Door if looking at either half!
  const item = inventory.getSelectedItem();

  // 1b. Hammer repairs damaged barricades/doors OR boards up GLASS windows with Planks + Nails!
  if (hit && item?.canRepair) {
    if (hit.blockId === BLOCK.GLASS) {
      if (inventory.countItem('planks') >= 1 && inventory.countItem('nails') >= 2) {
        inventory.removeItem('planks', 1);
        inventory.removeItem('nails', 2);
        world.setBlock(hit.x, hit.y, hit.z, BLOCK.BARRICADE);
        gainSkillXp('carpentry', 22);
        player.swingT = 0.8;
        sound.blockPlace();
        updateHotbarUI();
        showToast('Окно заколочено досками и гвоздями! (Project Zomboid)');
      } else {
        showToast('Чтобы заколотить окно, нужны 1 Доска и 2 Гвоздя!');
      }
      return;
    }
    if (BLOCK_INFO[hit.blockId]?.repairable) {
      const key = `${hit.x},${hit.y},${hit.z}`;
      const dmgTaken = world.blockDamage.get(key) || 0;
      if (dmgTaken > 0) {
        world.blockDamage.delete(key);
        gainSkillXp('carpentry', 14);
        player.swingT = 0.8;
        sound.craft();
        particles.burst(new THREE.Vector3(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5), 0xe6b84c, 8, 2.4);
        showToast('Укрепление отремонтировано молотком!');
        return;
      } else if (!BLOCK_INFO[hit.blockId]?.isDoor) {
        showToast('Баррикада уже целая.');
        return;
      }
    }
  }

  if (hit && BLOCK_INFO[hit.blockId]?.isDoor) {
    const dInfo = BLOCK_INFO[hit.blockId];
    const baseY = dInfo.doorHalf === 'top' ? hit.y - 1 : hit.y;
    const willClose = hit.blockId === BLOCK.DOOR_OPEN || hit.blockId === BLOCK.DOOR_TOP_OPEN;

    // Prevent getting stuck inside a door when closing it while standing in the doorway!
    if (willClose && (blockOverlapsPlayer(hit.x, baseY, hit.z) || blockOverlapsPlayer(hit.x, baseY + 1, hit.z))) {
      const wallAlongX =
        (world.isSolid(hit.x - 1, baseY, hit.z) && !BLOCK_INFO[world.getBlock(hit.x - 1, baseY, hit.z)]?.isDoor) ||
        (world.isSolid(hit.x + 1, baseY, hit.z) && !BLOCK_INFO[world.getBlock(hit.x + 1, baseY, hit.z)]?.isDoor);
      const candidates = wallAlongX
        ? [
            [hit.x + 0.5, hit.z + 1.38],
            [hit.x + 0.5, hit.z - 0.38],
          ]
        : [
            [hit.x + 1.38, hit.z + 0.5],
            [hit.x - 0.38, hit.z + 0.5],
          ];
      // Pick closest non-colliding exit side outside the doorway
      candidates.sort(
        (a, b) =>
          Math.hypot(a[0] - player.pos.x, a[1] - player.pos.z) -
          Math.hypot(b[0] - player.pos.x, b[1] - player.pos.z)
      );
      let pushedOut = false;
      for (const [tx, tz] of candidates) {
        if (!playerCollides(tx, player.pos.y, tz)) {
          player.pos.x = tx;
          player.pos.z = tz;
          pushedOut = true;
          break;
        }
      }
      if (!pushedOut) {
        showToast('Отойдите из дверного проёма, чтобы закрыть дверь!');
        return;
      }
    }

    world.toggleDoor(hit.x, hit.y, hit.z);
    sound.doorToggle();
    return;
  }

  // 1c. Sleep in Bed (ПКМ по кровати!)
  if (hit && hit.blockId === BLOCK.BED) {
    trySleep(true);
    return;
  }

  if (!item) return;

  // 2. Consume food / water / bandage / antibiotics / beta-blockers / splint / cigarettes / skill book
  if (item.type === 'consumable') {
    let used = false;
    const maxHp = pz.getMaxHp();

    if (item.stopsBleeding) {
      const partName = pz.applyBandage(null);
      if (partName) {
        gainSkillXp('firstAid', 18);
        showToast(`Перевязано: ${partName}`);
        used = true;
      }
    }
    if (item.fixesFracture) {
      const legName = pz.applySplint(null);
      if (legName) {
        gainSkillXp('firstAid', 28);
        showToast(`Шина наложена на: ${legName}!`);
        used = true;
      }
    }
    if (item.curesInfection) {
      if (pz.disinfectAll(null)) {
        gainSkillXp('firstAid', 24);
        used = true;
      }
    }
    if (item.clearsPanic && player.panic > 5) {
      player.panic = 0;
      used = true;
    }
    if (item.clearsStress && pz.stress > 5) {
      pz.stress = Math.max(0, pz.stress - 55);
      used = true;
    }
    if (item.clearsBoredom && pz.boredom > 5) {
      pz.boredom = Math.max(0, pz.boredom - item.clearsBoredom);
      used = true;
    }
    if (item.givesSkillXp) {
      const sk = SKILL_DEFS[Math.floor(Math.random() * SKILL_DEFS.length)];
      gainSkillXp(sk.id, 45);
      pz.boredom = Math.max(0, pz.boredom - 60);
      showToast(`📖 Прочитана книга: +45 опыта (${sk.name})!`);
      used = true;
    }
    if (item.fatigue && player.fatigue < 100) {
      player.fatigue = Math.min(100, player.fatigue + item.fatigue);
      used = true;
    }
    if (item.hp && player.hp < maxHp) {
      const healMult = item.stopsBleeding ? 1 + pz.getSkillLevel('firstAid') * 0.15 : 1;
      player.hp = Math.min(maxHp, player.hp + Math.round(item.hp * healMult));
      used = true;
    }
    if (item.hunger && player.hunger < 100) {
      const cookMult = item.id === 'cooked_food' ? 1 + pz.getSkillLevel('cooking') * 0.15 : 1;
      player.hunger = Math.min(100, player.hunger + Math.round(item.hunger * cookMult));
      used = true;
    }
    if (item.thirst && player.thirst < 100) {
      player.thirst = Math.min(100, player.thirst + item.thirst);
      used = true;
    }
    if (item.stamina && player.stamina < 100) {
      player.stamina = Math.min(100, player.stamina + item.stamina);
      used = true;
    }
    if (!used) {
      showToast('Сейчас в этом нет необходимости.');
      return;
    }
    if (item.poisonChance && Math.random() < item.poisonChance) {
      pz.sickness = Math.min(100, pz.sickness + 45);
      showToast('🤢 Пищевое отравление! Лучше готовить и кипятить у Костра.');
    }
    inventory.consumeSelected(1);
    player.swingT = 0.8;
    sound.consume();
    if (!item.givesSkillXp) showToast(`Использовано: ${item.name}`);
    updateHotbarUI();
    updateWeaponHUD();
    return;
  }

  // 3. Place block (or full 2-block-tall Minecraft Door!)
  if (item.type === 'block' && hit) {
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    if (!world.inBounds(px, py, pz) || world.getBlock(px, py, pz) !== BLOCK.AIR) return;
    const bInfo = BLOCK_INFO[item.blockId];
    if (bInfo?.solid && blockOverlapsPlayer(px, py, pz)) return;

    // Campfire CANNOT be placed indoors (under a roof!)
    if (item.blockId === BLOCK.CAMPFIRE && world.isUnderRoof(px + 0.5, py, pz + 0.5)) {
      showToast('🔥 Костёр нельзя ставить в доме (под крышей)! Поставьте его на улице.');
      return;
    }

    if (item.id === 'door') {
      if (blockOverlapsPlayer(px, py + 1, pz)) return;
      if (!world.placeDoor(px, py, pz)) {
        showToast('Для двери нужно 2 свободных блока по высоте!');
        return;
      }
    } else {
      world.setBlock(px, py, pz, item.blockId);
    }
    inventory.consumeSelected(1);
    gainSkillXp('carpentry', 6);
    player.swingT = 0.7;
    sound.blockPlace();
    updateHotbarUI();
    updateWeaponHUD();
  }
}

function handlePlayerDamage(amount, reason = 'Вас растерзали зомби.', fromZombie = false) {
  const isLiveSession =
    appState === 'playing' ||
    appState === 'inventory' ||
    appState === 'paused' ||
    appState === 'settings';
  if (!isLiveSession) return;
  player.hp = Math.max(0, player.hp - amount);
  player.hurtFlash = 0.85;
  player.screenShake = Math.max(player.screenShake, 0.22);
  sound.playerHurt();

  if (fromZombie) {
    const panicMult = pz.hasTrait('brave') ? 0.45 : pz.hasTrait('cowardly') ? 1.45 : 1.0;
    player.panic = Math.min(100, player.panic + 28 * panicMult);
    pz.inflictZombieWound(showToast);
    player.bleeding = pz.hasBleedingWound();
    player.infected = pz.hasInfectedWound();
    if (appState === 'inventory' && activeInvTab === 'health') {
      renderHealthPanel();
    }
  }

  if (player.hp <= 0) {
    el.gameoverReason.textContent = reason;
    setAppState('gameover');
  }
}

function renderMoodles() {
  const weather = atmosphere.getWeather();
  const list = [];

  if (pz.helicopterActiveTimer > 0) {
    list.push('<div class="moodle danger">🚁 ВЕРТОЛЁТ! Зомби сбегаются!</div>');
  }
  if (pz.hasBleedingWound()) {
    list.push('<div class="moodle danger">🩸 Кровотечение [T — тело / Бинт]</div>');
  }
  if (pz.hasInfectedWound()) {
    list.push('<div class="moodle toxic">☣ Заражение [Антибиотики]</div>');
  }
  if (pz.hasDirtyBandage()) {
    list.push('<div class="moodle warn">🩹 Грязная повязка [T — сменить]</div>');
  }
  if (pz.hasLegFracture()) {
    list.push('<div class="moodle danger">🦴 Перелом ноги [нужна Шина]</div>');
  }
  if (weather.needsShelter) {
    const protectedByWarmth = weather.warmthProtects && player.nearWarmth;
    if (player.underRoof || protectedByWarmth) {
      list.push(`<div class="moodle safe">🏠 Укрытие от: ${weather.name}</div>`);
    } else {
      list.push(`<div class="moodle danger">${weather.icon} ${weather.name} (-${weather.dps} HP/с)</div>`);
    }
  }
  if (player.panic >= 30) {
    list.push(`<div class="moodle warn">😨 Паника (${Math.round(player.panic)}%)</div>`);
  }
  if (pz.stress >= 35) {
    list.push(`<div class="moodle warn">😰 Стресс (${Math.round(pz.stress)}%) [Сигареты]</div>`);
  }
  if (pz.boredom >= 45) {
    list.push(`<div class="moodle info">😒 Скука (${Math.round(pz.boredom)}%) [Книга/улица]</div>`);
  }
  if (pz.sickness >= 35) {
    list.push(`<div class="moodle toxic">🤢 Тошнота (${Math.round(pz.sickness)}%)</div>`);
  }
  if (player.fatigue <= 30) {
    list.push('<div class="moodle warn">😴 Сильная усталость [Z — спать]</div>');
  }
  if (player.crouching) {
    list.push('<div class="moodle info">🤫 Скрытность (тихий шаг)</div>');
  }
  if (inventory.getTotalWeight() > pz.getMaxCarryWeight()) {
    list.push('<div class="moodle warn">🎒 Перегруз (замедление)</div>');
  }

  el.pzMoodles.innerHTML = list.join('');
}

// ---------------- DAY / NIGHT & LIGHTING ----------------
function updateDayNight(dt) {
  const prevTime = worldStats.timeOfDay;
  worldStats.timeOfDay = (worldStats.timeOfDay + dt / DAY_LENGTH_SECONDS) % 1.0;

  if (worldStats.timeOfDay < prevTime) {
    worldStats.day++;
    worldStats.announcedNight = false;
    showToast(`Наступил День ${worldStats.day}!`);
    performSave(true);
  }

  // Sun angle: 0.25 sunrise, 0.5 noon, 0.75 sunset, 0.0 midnight
  const angle = (worldStats.timeOfDay - 0.25) * Math.PI * 2;
  const sunY = Math.sin(angle);
  const sunX = Math.cos(angle);
  const isNight = sunY < -0.05;

  if (worldStats.timeOfDay > 0.72 && !worldStats.announcedNight) {
    worldStats.announcedNight = true;
    showToast('Наступает ночь! Зомби становятся быстрее и агрессивнее...');
  }

  // Position celestial bodies relative to player
  const skyDist = 72;
  sunMesh.position.set(
    player.pos.x + sunX * skyDist,
    player.pos.y + sunY * skyDist,
    player.pos.z - 22
  );
  moonMesh.position.set(
    player.pos.x - sunX * skyDist,
    player.pos.y - sunY * skyDist,
    player.pos.z - 22
  );

  // Snap sun shadow camera to integer grid around player to eliminate shadow shimmer!
  const snapX = Math.floor(player.pos.x / 2) * 2;
  const snapZ = Math.floor(player.pos.z / 2) * 2;
  sunTarget.position.set(snapX, 6, snapZ);
  sunLight.position.set(
    snapX + sunX * 42,
    6 + Math.max(12, sunY * 46),
    snapZ - 18
  );

  // Authentic vibrant Minecraft sky colors + hazardous weather atmosphere!
  const weather = atmosphere.getWeather();
  const wId = weather.id;
  const isHazardous = wId !== 'clear';

  const dayFactor = Math.max(0, Math.min(1, (sunY + 0.18) / 0.55));
  const sunsetFactor = Math.max(0, 1 - Math.abs(sunY) / 0.28);

  const nightColor = new THREE.Color(wId === 'rad_storm' ? 0x16220e : 0x0a1022);
  const dayHex =
    wId === 'acid_rain' ? 0x566e4e :
    wId === 'rad_storm' ? 0x7d7a3c :
    wId === 'blizzard' ? 0x9fb5cc :
    0x79a8ff;
  const dayColor = new THREE.Color(dayHex);
  const sunsetColor = new THREE.Color(0xe87b3a);

  const skyColor = nightColor.clone().lerp(dayColor, dayFactor);
  skyColor.lerp(sunsetColor, sunsetFactor * (isHazardous ? 0.22 : 0.65));

  scene.background.copy(skyColor);
  scene.fog.color.copy(skyColor);
  scene.fog.density =
    wId === 'rad_storm' ? 0.036 :
    wId === 'blizzard' ? 0.034 :
    wId === 'acid_rain' ? 0.026 :
    isNight ? 0.032 : 0.013;

  // Dynamic sun color
  const sunCol = new THREE.Color(0x88a8dd)
    .lerp(new THREE.Color(0xfff8ea), dayFactor)
    .lerp(new THREE.Color(0xff9b52), sunsetFactor * 0.65);
  sunLight.color.copy(sunCol);

  const weatherDim = isHazardous ? 0.74 : 1.0;
  hemiLight.color.setHex(
    wId === 'acid_rain' ? 0x99bd8c :
    wId === 'rad_storm' ? 0xc7c273 :
    wId === 'blizzard' ? 0xcce0f5 :
    0xcce0ff
  );
  hemiLight.intensity = (0.24 + dayFactor * 0.68) * weatherDim;
  sunLight.intensity = (0.10 + dayFactor * 1.18) * weatherDim;
  sunLight.castShadow = dayFactor > 0.08 && !isHazardous;
  flashlight.intensity = player.flashlightOn ? 3.5 : 0;
  muzzleLight.intensity = player.muzzleFlash > 0 ? 5.5 : 0;
  viewModel.setLighting(dayFactor, isNight, player.flashlightOn);

  // Update clouds, night stars, hazardous weather particles & bullet tracers
  atmosphere.update(dt, player.pos, dayFactor, sunsetFactor, (nextW) => {
    showToast(nextW.warn || 'Погода прояснилась: Ясно ☀');
  });

  // Format clock HH:MM
  const totalMins = Math.floor(worldStats.timeOfDay * 24 * 60);
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  el.hudDay.textContent = `День ${worldStats.day} • ${hh}:${mm} ${isNight ? '🌙' : weather.icon}`;

  // Attach dynamic flickering PointLights to nearest torches/campfires
  const flicker = 0.92 + Math.sin(performance.now() * 0.015) * 0.08 + Math.random() * 0.06;
  const nearby = [];
  let nearCampfire = false;
  let nearTorch = false;

  for (const lb of world.lightBlocks.values()) {
    const d2 =
      (lb.x + 0.5 - player.pos.x) ** 2 +
      (lb.y + 0.5 - player.pos.y) ** 2 +
      (lb.z + 0.5 - player.pos.z) ** 2;
    if (d2 < 34 * 34) {
      nearby.push({ lb, d2 });
      if (lb.blockId === BLOCK.CAMPFIRE && d2 < 36) nearCampfire = true;
      if (lb.blockId === BLOCK.TORCH && d2 < 12) nearTorch = true;
    }
  }
  nearby.sort((a, b) => a.d2 - b.d2);

  for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
    const pl = torchLights[i];
    if (i < nearby.length) {
      const { lb } = nearby[i];
      const info = BLOCK_INFO[lb.blockId];
      pl.position.set(lb.x + 0.5, lb.y + 0.85, lb.z + 0.5);
      pl.color.setHex(info.lightColor || 0xff9933);
      pl.distance = info.lightDist || 12;
      pl.intensity = (lb.blockId === BLOCK.CAMPFIRE ? 2.6 : 1.7) * flicker;
    } else {
      pl.intensity = 0;
    }
  }

  // Roof shelter & campfire warmth checks for weather protection!
  player.underRoof = world.isUnderRoof(player.pos.x, player.pos.y, player.pos.z);
  player.nearWarmth = nearCampfire || nearTorch;

  const shelterTag = weather.needsShelter
    ? (player.underRoof || (weather.warmthProtects && player.nearWarmth) ? ' [Укрытие ✓]' : ' [ОПАСНО!]')
    : '';
  el.hudWeather.textContent = `Погода: ${weather.name} ${weather.icon}${shelterTag}`;

  // Campfire warmth gentle healing & panic calming
  if (nearCampfire) {
    player.panic = Math.max(0, player.panic - 8 * dt);
    if (player.hp < 100 && player.hunger > 25 && player.thirst > 25 && !player.bleeding) {
      player.campfireHealTimer += dt;
      if (player.campfireHealTimer >= 2.5) {
        player.campfireHealTimer = 0;
        player.hp = Math.min(100, player.hp + 2);
      }
    }
  } else {
    player.campfireHealTimer = 0;
  }

  return isNight;
}

// ---------------- MAIN LOOP ----------------
let lastTime = performance.now();

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Live panoramic camera while on main menu / char create / exit
  if (appState === 'menu' || appState === 'charcreate' || appState === 'exit') {
    worldStats.menuAngle += dt * 0.14;
    atmosphere.update(dt, new THREE.Vector3(8.5, 8, 8.5), 1, 0, null);
    camera.position.set(
      8.5 + Math.cos(worldStats.menuAngle) * 20,
      14.5,
      8.5 + Math.sin(worldStats.menuAngle) * 20
    );
    camera.lookAt(8.5, 8, 8.5);
    renderer.render(scene, camera);
    return;
  }

  if (appState === 'gameover') {
    renderer.render(scene, camera);
    return;
  }

  // Keep world LIVE even when inventory, health panel, pause, or settings menus are open!
  const inControl = appState === 'playing';

  // 1. Update Day/Night & Lights
  const isNight = updateDayNight(dt);

  // 1b. Anti-stuck safety: if player ever overlaps a closed door block, gently slide them clear!
  const curBx = Math.floor(player.pos.x);
  const curBy = Math.floor(player.pos.y + 0.2);
  const curBz = Math.floor(player.pos.z);
  const footB = world.getBlock(curBx, curBy, curBz);
  if (footB === BLOCK.DOOR_CLOSED || footB === BLOCK.DOOR_TOP_CLOSED) {
    const wallAlongX =
      (world.isSolid(curBx - 1, curBy, curBz) && !BLOCK_INFO[world.getBlock(curBx - 1, curBy, curBz)]?.isDoor) ||
      (world.isSolid(curBx + 1, curBy, curBz) && !BLOCK_INFO[world.getBlock(curBx + 1, curBy, curBz)]?.isDoor);
    if (wallAlongX) {
      player.pos.z += (player.pos.z - (curBz + 0.5) >= 0 ? 1 : -1) * 4.5 * dt;
    } else {
      player.pos.x += (player.pos.x - (curBx + 0.5) >= 0 ? 1 : -1) * 4.5 * dt;
    }
  }

  // 2. Player Movement & Physics
  const forward = inControl
    ? (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0)
    : 0;
  const strafe = inControl
    ? (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0)
    : 0;
  const moving = forward !== 0 || strafe !== 0;

  const weather = atmosphere.getWeather();
  const weatherExposed =
    weather.needsShelter &&
    !player.underRoof &&
    !(weather.warmthProtects && player.nearWarmth);

  const carryWeight = inventory.getTotalWeight();
  const maxCarry = pz.getMaxCarryWeight();
  const overloaded = carryWeight > maxCarry;
  const legBroken = pz.hasLegFracture();

  // Proper stamina exhaustion hysteresis (locks sprint OFF until stamina recovers to >= 22!)
  if (player.stamina <= 0.5) player.exhausted = true;
  else if (player.exhausted && player.stamina >= 22) player.exhausted = false;

  const wantsSprint =
    inControl &&
    (keys['ShiftLeft'] || keys['ShiftRight']) &&
    forward > 0 &&
    !player.crouching &&
    !legBroken &&
    !player.exhausted &&
    player.stamina > 0.5 &&
    player.fatigue > 10;
  const sprinting = wantsSprint && moving;

  const staminaDrainMult = weatherExposed && weather.staminaMult ? weather.staminaMult : 1.0;
  if (sprinting) {
    player.stamina = Math.max(0, player.stamina - 22 * staminaDrainMult * dt);
    if (player.stamina <= 0.5) player.exhausted = true;
  } else {
    player.stamina = Math.min(100, player.stamina + (moving ? 9 : 16) * dt);
  }

  let moveSpeed = player.crouching ? 2.6 : sprinting ? 7.6 : 5.0;
  if (overloaded) moveSpeed *= 0.78;
  if (legBroken) moveSpeed *= 0.56;
  if (player.fatigue < 20) moveSpeed *= 0.82;
  let vx = 0;
  let vz = 0;
  if (moving) {
    const len = Math.hypot(forward, strafe);
    const nf = forward / len;
    const ns = strafe / len;
    const sinY = Math.sin(player.yaw);
    const cosY = Math.cos(player.yaw);
    vx = (-sinY * nf + cosY * ns) * moveSpeed;
    vz = (-cosY * nf - sinY * ns) * moveSpeed;
  }

  // Gravity & Jump
  player.vel.y -= 22 * dt;
  if (inControl && keys['Space'] && player.onGround && player.stamina >= 6) {
    player.vel.y = 8.3;
    player.onGround = false;
    player.stamina = Math.max(0, player.stamina - 6);
    sound.jump();
  }

  // Move X
  const nextX = player.pos.x + vx * dt;
  if (!playerCollides(nextX, player.pos.y, player.pos.z)) {
    player.pos.x = nextX;
  }
  // Move Z
  const nextZ = player.pos.z + vz * dt;
  if (!playerCollides(player.pos.x, player.pos.y, nextZ)) {
    player.pos.z = nextZ;
  }
  // Move Y (with Project Zomboid Fall Damage & Leg Fracture!)
  const nextY = player.pos.y + player.vel.y * dt;
  if (!playerCollides(player.pos.x, nextY, player.pos.z)) {
    player.pos.y = nextY;
    player.onGround = false;
  } else {
    if (player.vel.y < -14.2) {
      const fallDmg = Math.round(Math.abs(player.vel.y + 12) * 3.5);
      handlePlayerDamage(fallDmg, 'Вы разбились при падении.');
      if (player.vel.y < -15.5) pz.inflictLegFracture(showToast);
    }
    if (player.vel.y < 0) {
      player.pos.y = Math.floor(player.pos.y) + 0.001;
      player.onGround = true;
    }
    player.vel.y = 0;
  }

  // Footsteps & head bob (crouching is silent & stealthy like Project Zomboid!)
  if (moving && player.onGround) {
    const stepInc = moveSpeed * dt;
    player.stepDist += stepInc;
    player.bobPhase += dt * (sprinting ? 13 : player.crouching ? 6 : 9);
    if (!player.crouching && player.stepDist >= 2.1) {
      player.stepDist = 0;
      sound.step();
    }
  } else {
    player.bobPhase = 0;
  }

  // Camera position + stealth crouch eye height + subtle shake
  const eyeHeight = player.crouching ? 1.24 : 1.62;
  const bobOffsetY = moving && player.onGround ? Math.sin(player.bobPhase) * (player.crouching ? 0.025 : 0.055) : 0;
  let shakeX = 0;
  let shakeY = 0;
  if (player.screenShake > 0) {
    player.screenShake = Math.max(0, player.screenShake - dt * 1.4);
    shakeX = (Math.random() - 0.5) * player.screenShake;
    shakeY = (Math.random() - 0.5) * player.screenShake;
  }
  camera.position.set(player.pos.x + shakeX, player.pos.y + eyeHeight + bobOffsetY + shakeY, player.pos.z);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;

  // 3. Survival Stats Drain + Project Zomboid Health Conditions + Hazardous Weather Damage!
  const drainMult = sprinting ? 1.55 : 1.0;
  const metabMult = 1 - (pz.getProfession().metabolismBonus || 0);
  const hMult = (weatherExposed && weather.hungerMult ? weather.hungerMult : 1.0) * (pz.hasTrait('hearty_appetite') ? 1.3 : 1.0) * metabMult;
  const tMult = (weatherExposed && weather.thirstMult ? weather.thirstMult : 1.0) * metabMult;

  player.hunger = Math.max(0, player.hunger - 0.24 * drainMult * hMult * dt);
  player.thirst = Math.max(0, player.thirst - 0.30 * drainMult * tMult * dt);
  player.fatigue = Math.max(0, player.fatigue - (sprinting ? 0.22 : 0.10) * (pz.hasInfectedWound() ? 1.8 : 1.0) * dt);

  if (forageCooldown > 0) forageCooldown = Math.max(0, forageCooldown - dt);

  // Hazardous weather damage when exposed outside!
  if (weatherExposed && weather.dps > 0) {
    player.hp -= weather.dps * dt;
    if (weather.panicRate) player.panic = Math.min(100, player.panic + weather.panicRate * dt);
    player.weatherHurtTimer -= dt;
    if (player.weatherHurtTimer <= 0) {
      player.weatherHurtTimer = 1.8;
      player.hurtFlash = Math.max(player.hurtFlash, 0.45);
      sound.playerHurt();
    }
    if (player.hp <= 0) {
      const wDeath =
        weather.id === 'acid_rain' ? 'Вы погибли под кислотным дождём.' :
        weather.id === 'rad_storm' ? 'Вы погибли от радиационной бури.' :
        'Вы замёрзли насмерть в ледяную метель.';
      handlePlayerDamage(1, wDeath);
      return;
    }
  } else {
    player.weatherHurtTimer = 0;
  }

  if (player.hunger <= 0) {
    player.hp -= 1.8 * dt;
    if (player.hp <= 0) {
      handlePlayerDamage(1, 'Вы погибли от голода.');
      return;
    }
  }
  if (player.thirst <= 0) {
    player.hp -= 2.3 * dt;
    if (player.hp <= 0) {
      handlePlayerDamage(1, 'Вы погибли от жажды.');
      return;
    }
  }
  const maxHp = pz.getMaxHp();
  if (player.hunger > 75 && player.thirst > 75 && !pz.hasBleedingWound() && !pz.hasInfectedWound() && !weatherExposed && player.hp < maxHp) {
    player.hp = Math.min(maxHp, player.hp + 0.6 * dt);
  }

  // 4. Cooldowns & Reload
  if (player.attackCooldown > 0) player.attackCooldown -= dt;
  if (player.shoveCooldown > 0) player.shoveCooldown -= dt;
  if (player.swingT > 0) player.swingT = Math.max(0, player.swingT - dt * 4.0);
  if (player.recoilT > 0) player.recoilT = Math.max(0, player.recoilT - dt * 6.5);
  if (player.muzzleFlash > 0) player.muzzleFlash = Math.max(0, player.muzzleFlash - dt);
  if (player.hitmarkerTimer > 0) player.hitmarkerTimer -= dt;
  if (player.hurtFlash > 0) player.hurtFlash = Math.max(0, player.hurtFlash - dt * 2.2);

  if (player.reloading) {
    player.reloadTimer -= dt;
    if (player.reloadTimer <= 0) {
      finishReload();
    }
  }

  // 5. Block Raycast & Continuous Mining
  const origin = camera.position;
  const dir = getCameraDir();
  const blockHit = world.raycast(origin, dir, 5.0);

  if (blockHit) {
    selectionBox.visible = true;
    selectionBox.position.set(blockHit.x + 0.5, blockHit.y + 0.5, blockHit.z + 0.5);
    const bInfo = BLOCK_INFO[blockHit.blockId];
    if (blockHit.blockId === BLOCK.DOOR_CLOSED || blockHit.blockId === BLOCK.DOOR_TOP_CLOSED) {
      el.targetInfo.textContent = '[ПКМ] Открыть дверь';
      el.targetInfo.classList.remove('hidden');
    } else if (blockHit.blockId === BLOCK.DOOR_OPEN || blockHit.blockId === BLOCK.DOOR_TOP_OPEN) {
      el.targetInfo.textContent = '[ПКМ] Закрыть дверь';
      el.targetInfo.classList.remove('hidden');
    } else if (blockHit.blockId === BLOCK.BED) {
      el.targetInfo.textContent = '[ПКМ] Поспать (восстановит бодрость и HP)';
      el.targetInfo.classList.remove('hidden');
    } else if (blockHit.blockId === BLOCK.CRATE) {
      el.targetInfo.textContent = '[ЛКМ] Взломать ящик с припасами';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo) {
      const dmg = world.blockDamage.get(`${blockHit.x},${blockHit.y},${blockHit.z}`) || 0;
      const repHint = bInfo.repairable && dmg > 0 ? ' • [ПКМ Молотком — починить]' : '';
      el.targetInfo.textContent = bInfo.name + repHint;
      el.targetInfo.classList.remove('hidden');
    }
  } else {
    selectionBox.visible = false;
    el.targetInfo.classList.add('hidden');
  }

  const held = inventory.getSelectedItem();

  // Smooth ADS Zoom when holding RMB with a firearm
  const aiming = Boolean(inControl && mouseRightDown && held && held.type === 'gun' && !player.reloading);
  player.aimT += ((aiming ? 1 : 0) - player.aimT) * Math.min(1, dt * 12);
  const targetFov = 75 - player.aimT * 23;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }

  // Automatic fire for AK-74 rifle while holding LMB
  if (inControl && mouseLeftDown && held && held.type === 'gun' && held.auto) {
    fireGun(held);
  }

  if (inControl && mouseLeftDown && (!held || held.type !== 'gun')) {
    // Check melee zombie first (with 0.25 tie-breaker so enemies on lower blocks are ALWAYS hit before digging the floor under them!)
    const meleeRange = held?.range || 2.3;
    const zMaxDist = blockHit ? Math.min(meleeRange, blockHit.dist + 0.25) : meleeRange;
    const zHit = zombieMgr.raycastHit(origin, dir, zMaxDist);
    if (zHit) {
      resetMining();
      tryMeleeAttack(held);
    } else if (blockHit) {
      const bInfo = BLOCK_INFO[blockHit.blockId];
      if (bInfo && Number.isFinite(bInfo.hardness)) {
        const key = `${blockHit.x},${blockHit.y},${blockHit.z}`;
        if (mining.key !== key) {
          mining.active = true;
          mining.key = key;
          mining.x = blockHit.x;
          mining.y = blockHit.y;
          mining.z = blockHit.z;
          mining.progress = 0;
          mining.soundTimer = 0;
        }
        let speed = 1.0;
        if (held) {
          if (bInfo.isCrate && held.crateSpeed) speed = held.crateSpeed;
          else if (bInfo.stone && held.stoneSpeed) speed = held.stoneSpeed;
          else if (bInfo.dirt && held.dirtSpeed) speed = held.dirtSpeed;
          else if (bInfo.wood && held.woodSpeed) speed = held.woodSpeed;
          else if (held.mineSpeed) speed = held.mineSpeed;
        }
        if (player.fatigue < 25) speed *= 0.72;
        mining.progress += (dt * speed) / Math.max(0.1, bInfo.hardness);
        mining.soundTimer -= dt;
        if (mining.soundTimer <= 0) {
          mining.soundTimer = 0.24;
          player.swingT = 1.0;
          sound.mineHit();
          particles.burst(
            new THREE.Vector3(blockHit.x + 0.5, blockHit.y + 0.5, blockHit.z + 0.5),
            0xa8987c,
            3,
            1.8
          );
        }
        el.mineProgress.classList.remove('hidden');
        el.mineProgressFill.style.width = `${Math.min(100, mining.progress * 100)}%`;

        // Authentic Minecraft 3D crack stages overlay on the block being mined!
        const stageIdx = Math.min(breakStageTextures.length - 1, Math.floor(mining.progress * breakStageTextures.length));
        crackMat.map = breakStageTextures[stageIdx];
        crackMat.needsUpdate = true;
        crackBox.position.set(blockHit.x + 0.5, blockHit.y + 0.5, blockHit.z + 0.5);
        crackBox.visible = true;

        if (mining.progress >= 1.0) {
          breakBlock(blockHit.x, blockHit.y, blockHit.z, blockHit.blockId);
          resetMining();
        }
      } else {
        resetMining();
      }
    } else {
      resetMining();
    }
  } else {
    resetMining();
  }

  // 6. Infinite World Chunk Streaming + Zombies + 3D Drops + Particles
  world.updateAround(player.pos.x, player.pos.z, 2);
  el.hudCoords.textContent = `Координаты: X ${Math.floor(player.pos.x)}, Z ${Math.floor(player.pos.z)}`;

  const stealthFactor = Math.max(
    0.35,
    1 - pz.getSkillLevel('sneaking') * 0.10 - (pz.getProfession().stealthBonus || 0)
  );
  const nearbyThreats = zombieMgr.update(
    dt,
    player.pos,
    isNight,
    worldStats.day,
    (dmg) => {
      handlePlayerDamage(dmg, 'Вас растерзали зомби.', true);
    },
    player.crouching,
    stealthFactor
  );

  // Project Zomboid Sneaking XP when sneaking near zombies!
  if (player.crouching && moving && nearbyThreats > 0) {
    sneakXpTimer += dt;
    if (sneakXpTimer >= 2.0) {
      sneakXpTimer = 0;
      gainSkillXp('sneaking', 10);
    }
  }

  // Update complete Project Zomboid State (6-part wounds, stress, boredom, Helicopter, Power Outage!)
  const pzTick = pz.update(dt, {
    underRoof: player.underRoof,
    nearZombies: nearbyThreats,
    moving,
    weatherExposed,
    day: worldStats.day,
  });
  player.bleeding = pz.hasBleedingWound();
  player.infected = pz.hasInfectedWound();

  if (pzTick.woundDps > 0) {
    player.hp -= pzTick.woundDps * dt;
    if (player.hp <= 0) {
      handlePlayerDamage(1, 'Вы истекли кровью (перевязывайте раны в панели [T] или Бинтом!).');
      return;
    }
  }
  if (pzTick.infectionDps + pzTick.sicknessDps > 0) {
    player.hp -= (pzTick.infectionDps + pzTick.sicknessDps) * dt;
    if (player.hp <= 0) {
      handlePlayerDamage(1, 'Вы погибли от инфекции / отравления (нужны Антибиотики!).');
      return;
    }
  }
  if (pzTick.heliEventStart) {
    showToast('🚁 СЛЫШЕН РОКОТ ВЕРТОЛЁТА! Спрячьтесь в здании — орды зомби идут сюда!');
  }
  if (pzTick.heliActive) {
    heliSoundTimer -= dt;
    if (heliSoundTimer <= 0) {
      heliSoundTimer = 1.6;
      sound.helicopter();
      zombieMgr.alertNear(player.pos, player.underRoof ? 26 : 55);
    }
  }
  if (pzTick.powerOutageNow) {
    showToast('⚡ В городе отключилось электричество! Ночи стали ещё опаснее.');
  }

  // Project Zomboid Panic dynamics (respects Brave / Cowardly traits!)
  const panicMult = pz.hasTrait('brave') ? 0.45 : pz.hasTrait('cowardly') ? 1.45 : 1.0;
  if (nearbyThreats > 0) {
    player.panic = Math.min(100, player.panic + nearbyThreats * (isNight ? 7.5 : 4.5) * panicMult * dt);
  } else if (!weatherExposed) {
    player.panic = Math.max(0, player.panic - 6.0 * dt);
  }

  dropMgr.update(dt, player.pos, inventory, (itemId, count, notify) => {
    updateHotbarUI();
    updateWeaponHUD();
    if (notify && ITEMS[itemId]) {
      showToast(`Подобрано: ${ITEMS[itemId].name} x${count}`);
    }
  });
  particles.update(dt);

  // 7. Auto-save every 60s
  worldStats.autoSaveTimer += dt;
  if (worldStats.autoSaveTimer >= 60) {
    worldStats.autoSaveTimer = 0;
    performSave(true);
  }

  // 8. Update HUD Bars, Weight, & Project Zomboid Moodles
  el.barHp.style.width = `${Math.max(0, (player.hp / maxHp) * 100)}%`;
  el.valHp.textContent = String(Math.ceil(player.hp));
  el.barHunger.style.width = `${Math.max(0, player.hunger)}%`;
  el.valHunger.textContent = String(Math.ceil(player.hunger));
  el.barThirst.style.width = `${Math.max(0, player.thirst)}%`;
  el.valThirst.textContent = String(Math.ceil(player.thirst));
  el.barStamina.style.width = `${Math.max(0, player.stamina)}%`;
  el.valStamina.textContent = String(Math.ceil(player.stamina));
  el.barFatigue.style.width = `${Math.max(0, player.fatigue)}%`;
  el.valFatigue.textContent = String(Math.ceil(player.fatigue));
  el.valWeight.textContent = `🎒 Вес: ${carryWeight.toFixed(1)} / ${maxCarry} кг`;
  el.valWeight.classList.toggle('overloaded', overloaded);

  player.moodleTimer += dt;
  if (player.moodleTimer >= 0.25) {
    player.moodleTimer = 0;
    renderMoodles();
  }

  const lowHpPulse = player.hp < 28 ? 0.35 + Math.sin(now * 0.008) * 0.15 : 0;
  el.damageOverlay.style.opacity = String(Math.max(player.hurtFlash, lowHpPulse));
  el.hitmarker.classList.toggle('hidden', player.hitmarkerTimer <= 0);

  // 9. Periodic Minimap Radar
  minimapTimer += dt;
  if (minimapTimer >= 0.16 && !el.minimapBox.classList.contains('hidden')) {
    minimapTimer = 0;
    renderMinimap(
      minimapCtx,
      el.minimapCanvas.width,
      world,
      player.pos,
      player.yaw,
      zombieMgr.zombies,
      baseWaypoint
    );
    if (baseWaypoint) {
      const bDist = Math.round(Math.hypot(baseWaypoint.x - player.pos.x, baseWaypoint.z - player.pos.z));
      el.hudBaseDist.textContent = `База [B]: ${bDist}м`;
    }
  }

  // 10. Render 3D World + True 3D Minecraft First-Person ViewModel Pass!
  renderer.render(scene, camera);
  viewModel.updateAndRender(renderer, dt, held, {
    bobX: moving && player.onGround ? Math.cos(player.bobPhase * 0.5) : 0,
    bobY: moving && player.onGround ? Math.abs(Math.sin(player.bobPhase)) : 0,
    swingT: player.swingT,
    recoilT: player.recoilT,
    reloadT: player.reloading ? Math.sin((1 - player.reloadTimer / player.reloadDuration) * Math.PI) : 0,
    muzzleFlash: player.muzzleFlash,
    aimT: player.aimT,
  });
}

// ---------------- INPUT & EVENT LISTENERS ----------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  viewModel.resize(window.innerWidth, window.innerHeight);
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
  if (pointerLocked) {
    hadPointerLockThisPlay = true;
    el.clickLockBanner.classList.add('hidden');
  } else if (appState === 'playing') {
    if (hadPointerLockThisPlay) {
      // User pressed Esc to exit pointer lock -> open Pause menu!
      setAppState('paused');
    } else {
      el.clickLockBanner.classList.remove('hidden');
    }
  }
});

document.addEventListener('mousemove', (e) => {
  if (appState !== 'playing' || !pointerLocked) return;
  const sens = 0.0022 * settings.sensitivity;
  player.yaw -= e.movementX * sens;
  player.pitch -= e.movementY * sens;
  player.pitch = Math.max(-Math.PI / 2 + 0.04, Math.min(Math.PI / 2 - 0.04, player.pitch));
});

renderer.domElement.addEventListener('mousedown', (e) => {
  if (appState !== 'playing') return;
  sound.init();
  if (!pointerLocked) {
    requestPointerLockSafe();
    return;
  }
  if (e.button === 0) {
    mouseLeftDown = true;
    const item = inventory.getSelectedItem();
    if (item && item.type === 'gun') {
      fireGun(item);
    } else {
      tryMeleeAttack(item);
    }
  } else if (e.button === 2) {
    mouseRightDown = true;
    handleRightClick();
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    mouseLeftDown = false;
    resetMining();
  } else if (e.button === 2) {
    mouseRightDown = false;
  }
});

window.addEventListener('contextmenu', (e) => {
  if (appState === 'playing') e.preventDefault();
});

window.addEventListener('wheel', (e) => {
  if (appState !== 'playing') return;
  const dir = e.deltaY > 0 ? 1 : -1;
  inventory.selected = (inventory.selected + dir + HOTBAR_SIZE) % HOTBAR_SIZE;
  player.reloading = false;
  updateHotbarUI();
  updateWeaponHUD();
});

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;

  if (e.code === 'Escape') {
    if (appState === 'inventory') {
      setAppState('playing');
      requestPointerLockSafe();
    } else if (appState === 'paused') {
      setAppState('playing');
      requestPointerLockSafe();
    } else if (appState === 'settings') {
      setAppState(settingsReturnTo);
    } else if (appState === 'charcreate') {
      setAppState('menu');
    } else if (appState === 'playing' && !pointerLocked) {
      setAppState('paused');
    }
    return;
  }

  if (e.code === 'KeyE') {
    if (appState === 'playing') {
      activeInvTab = 'inv';
      setAppState('inventory');
    } else if (appState === 'inventory') {
      setAppState('playing');
      requestPointerLockSafe();
    }
    return;
  }

  if (e.code === 'KeyT') {
    if (appState === 'playing') {
      activeInvTab = 'health';
      setAppState('inventory');
    } else if (appState === 'inventory') {
      setAppState('playing');
      requestPointerLockSafe();
    }
    return;
  }

  if (appState !== 'playing') return;

  if (e.code === 'KeyR') {
    startReload();
  } else if (e.code === 'KeyQ') {
    dropSelectedItem();
  } else if (e.code === 'KeyC') {
    player.crouching = !player.crouching;
    renderMoodles();
  } else if (e.code === 'KeyV') {
    tryShove();
  } else if (e.code === 'KeyX') {
    shoutPZ();
  } else if (e.code === 'KeyG') {
    tryForage();
  } else if (e.code === 'KeyZ') {
    trySleep(false);
  } else if (e.code === 'KeyB') {
    baseWaypoint = { x: Math.round(player.pos.x), z: Math.round(player.pos.z) };
    sound.pickup();
    showToast(`Метка базы установлена: X ${baseWaypoint.x}, Z ${baseWaypoint.z}`);
  } else if (e.code === 'KeyM') {
    el.minimapBox.classList.toggle('hidden');
  } else if (e.code === 'KeyF') {
    player.flashlightOn = !player.flashlightOn;
    sound.flashlight();
    updateWeaponHUD();
  } else if (e.code === 'KeyH') {
    el.controlsHint.classList.toggle('hidden');
  } else if (e.code.startsWith('Digit')) {
    const n = parseInt(e.code.replace('Digit', ''), 10);
    if (n >= 1 && n <= HOTBAR_SIZE) {
      inventory.selected = n - 1;
      player.reloading = false;
      updateHotbarUI();
      updateWeaponHUD();
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

// ---------------- MENU BUTTONS ----------------
el.btnNewGame.addEventListener('click', () => setAppState('charcreate'));
el.btnCharBack.addEventListener('click', () => setAppState('menu'));
el.btnCharStart.addEventListener('click', () => startNewGame(selectedProf, Array.from(selectedTraits)));
el.tabInv.addEventListener('click', () => setInvTab('inv'));
el.tabHealth.addEventListener('click', () => setInvTab('health'));
el.tabSkills.addEventListener('click', () => setInvTab('skills'));
el.btnContinue.addEventListener('click', () => continueSavedGame());
el.btnMainSettings.addEventListener('click', () => {
  settingsReturnTo = 'menu';
  setAppState('settings');
});
el.btnExit.addEventListener('click', () => {
  setAppState('exit');
  window.close();
});
el.btnExitBack.addEventListener('click', () => setAppState('menu'));

el.btnSettingsBack.addEventListener('click', () => setAppState(settingsReturnTo));
el.optSensitivity.addEventListener('input', () => {
  settings.sensitivity = parseFloat(el.optSensitivity.value);
  el.valSensitivity.textContent = settings.sensitivity.toFixed(1);
  saveSettings(settings);
});
el.optVolume.addEventListener('input', () => {
  const pct = parseInt(el.optVolume.value, 10);
  settings.volume = pct / 100;
  el.valVolume.textContent = `${pct}%`;
  sound.setVolume(settings.volume);
  saveSettings(settings);
});

el.btnResume.addEventListener('click', () => {
  hadPointerLockThisPlay = false;
  setAppState('playing');
  requestPointerLockSafe();
});
el.btnSave.addEventListener('click', () => performSave(false));
el.btnPauseSettings.addEventListener('click', () => {
  settingsReturnTo = 'paused';
  setAppState('settings');
});
el.btnToMain.addEventListener('click', () => {
  performSave(true);
  setAppState('menu');
});

el.btnCloseInv.addEventListener('click', () => {
  hadPointerLockThisPlay = false;
  setAppState('playing');
  requestPointerLockSafe();
});

el.btnRestart.addEventListener('click', () => startNewGame());
el.btnGoMain.addEventListener('click', () => setAppState('menu'));

// ---------------- BOOTSTRAP ----------------
world.generate(42019, null, 8, 8);
setAppState('menu');
requestAnimationFrame(tick);
