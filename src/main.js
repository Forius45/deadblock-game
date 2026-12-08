import * as THREE from 'three';
import { RoomClient, roomRequest } from './multiplayer.js';
import { EmbeddedHost, answerInvite } from './peer-room.js';
import { openInternetRoom, joinInternetRoom } from './internet-room.js';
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
import { VehicleFleet } from './vehicles.js';
import {
  FACE_PRESETS,
  createAvatar,
  movePlayerVertical,
  obstacleTop,
  renderFacePortrait,
  walkAxis,
} from './player-body.js';
import { VoxelWorld } from './world.js';
import { CITY_BASE, CITY_GENERATOR_VERSION, CITY_GROUND, MODERN_REAL_CITY_VERSION, REAL_CITY_VERSION, VILLAGE, cityVersionFromSave } from './city.js';
import { REAL_CITY_BASE } from './real-city.js';
import { CAMP, CAMP_VERSION, isCampSafe } from './camp.js';
import { CAMP_SHOPS, CAPS, SUPPLY_OFFER, tradeRecipe } from './camp-trade.js';
import { CitySimulation } from './city-npcs.js';
import { NpcScene } from './npc-scene.js';
import { ParticleSystem, ZombieManager, rollZombieLoot } from './zombies.js';
import { WildlifeManager } from './wildlife.js';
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
import { CHEST_SIZE, HOTBAR_SIZE, INVENTORY_SIZE, Inventory } from './inventory.js';
import { FURNACE_RECIPES, FurnaceManager, canFurnaceFitOutput, findFurnaceRecipe, getFuelBurnTime } from './stations.js';
import { geometryFromModel, urbanModels } from './model-geometry.js';
import {
  daylightAtSunHeight, drainFlashlight, FLASHLIGHT_LOW_PERCENT, FLASHLIGHT_RUNTIME_SECONDS,
  replaceFlashlightBattery, savedFlashlightCharge,
} from './flashlight.js';
import { sound } from './audio.js';
import {
  hasSaveGame,
  loadGameData,
  loadSettings,
  parseSaveGame,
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
  hudFps: document.getElementById('hud-fps'),
  pzMoodles: document.getElementById('pz-moodles'),
  minimapBox: document.getElementById('minimap-box'),
  minimapCanvas: document.getElementById('minimap-canvas'),
  radarCredit: document.getElementById('radar-credit'),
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
  vehicleHud: document.getElementById('vehicle-hud'),
  vehGear: document.getElementById('veh-gear'),
  vehSpeed: document.getElementById('veh-speed'),
  vehEngine: document.getElementById('veh-engine'),
  vehLights: document.getElementById('veh-lights'),
  vehFuelFill: document.getElementById('veh-fuel-fill'),
  vehFuelVal: document.getElementById('veh-fuel-val'),
  vehCondFill: document.getElementById('veh-cond-fill'),
  vehCondVal: document.getElementById('veh-cond-val'),
  hotbar: document.getElementById('hotbar'),
  clickLockBanner: document.getElementById('click-lock-banner'),

  menuMain: document.getElementById('menu-main'),
  menuSettings: document.getElementById('menu-settings'),
  menuPause: document.getElementById('menu-pause'),
  menuCharCreate: document.getElementById('menu-charcreate'),
  menuInventory: document.getElementById('menu-inventory'),
  menuChest: document.getElementById('menu-chest'),
  menuVehicle: document.getElementById('menu-vehicle'),
  vehicleWheel: document.getElementById('vehicle-wheel'),
  vehicleActions: document.getElementById('vehicle-actions'),
  vehicleCondition: document.getElementById('vehicle-condition'),
  btnVehicleRepair: document.getElementById('btn-vehicle-repair'),
  btnVehicleRefuel: document.getElementById('btn-vehicle-refuel'),
  btnCloseVehicle: document.getElementById('btn-close-vehicle'),
  menuFurnace: document.getElementById('menu-furnace'),
  menuWorkbench: document.getElementById('menu-workbench'),
  menuTrade: document.getElementById('menu-trade'),
  menuGameover: document.getElementById('menu-gameover'),
  menuExit: document.getElementById('menu-exit'),
  furnaceSlotInput: document.getElementById('furnace-slot-input'),
  furnaceSlotFuel: document.getElementById('furnace-slot-fuel'),
  furnaceSlotOutput: document.getElementById('furnace-slot-output'),
  furnaceFlameFill: document.getElementById('furnace-flame-fill'),
  furnaceBurnText: document.getElementById('furnace-burn-text'),
  furnaceProgressFill: document.getElementById('furnace-progress-fill'),
  furnaceRecipeLabel: document.getElementById('furnace-recipe-label'),
  furnaceRecipesStrip: document.getElementById('furnace-recipes-strip'),
  furnacePlayerGrid: document.getElementById('furnace-player-grid'),
  btnCloseFurnace: document.getElementById('btn-close-furnace'),
  btnFurnaceTakeAll: document.getElementById('btn-furnace-take-all'),
  furnaceModeAuto: document.getElementById('furnace-mode-auto'),
  furnaceModeInput: document.getElementById('furnace-mode-input'),
  furnaceModeFuel: document.getElementById('furnace-mode-fuel'),
  wbCategories: document.getElementById('wb-categories'),
  wbRecipeList: document.getElementById('wb-recipe-list'),
  wbDetail: document.getElementById('wb-detail'),
  wbPlayerGrid: document.getElementById('wb-player-grid'),
  btnCloseWorkbench: document.getElementById('btn-close-workbench'),
  chestGrid: document.getElementById('chest-grid'),
  chestPlayerGrid: document.getElementById('chest-player-grid'),
  btnCloseChest: document.getElementById('btn-close-chest'),
  btnChestTakeAll: document.getElementById('btn-chest-take-all'),
  backpackInfo: document.getElementById('backpack-info'),
  btnUnequipBag: document.getElementById('btn-unequip-bag'),

  charPoints: document.getElementById('char-points'),
  profList: document.getElementById('prof-list'),
  traitList: document.getElementById('trait-list'),
  charFacePicker: document.getElementById('char-face-picker'),
  settingsFacePicker: document.getElementById('settings-face-picker'),
  faceSelect: document.getElementById('face-select'),
  currentFace: document.getElementById('current-face'),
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
  btnExportSave: document.getElementById('btn-export-save'),
  saveFileInput: document.getElementById('save-file-input'),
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
  optFpsLimit: document.getElementById('opt-fps-limit'),
  optShowFps: document.getElementById('opt-show-fps'),

  invGridBackpack: document.getElementById('inv-grid-backpack'),
  invGridHotbar: document.getElementById('inv-grid-hotbar'),
  invCapacity: document.getElementById('inv-capacity'),
  invItemDesc: document.getElementById('inv-item-desc'),
  btnUseItem: document.getElementById('btn-use-item'),
  btnDropItem: document.getElementById('btn-drop-item'),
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
const chaseCamera = new THREE.PerspectiveCamera();
let renderCamera = camera;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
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
flashlight.shadow.mapSize.set(512, 512);
flashlight.shadow.camera.near = 0.16;
flashlight.shadow.camera.far = 36;
flashlight.shadow.bias = -0.0006;
flashlight.shadow.normalBias = 0.018;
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
const furnaceFlames = [];
const furnaceFlameGeometry = geometryFromModel(urbanModels.furnace_fire);
const furnaceFlameMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
  const pl = new THREE.PointLight(0xff9933, 0, 14, 1.6);
  const flame = new THREE.Mesh(furnaceFlameGeometry, furnaceFlameMaterial);
  flame.position.set(-0.5, -0.85, -0.5);
  flame.visible = false;
  pl.add(flame);
  scene.add(pl);
  torchLights.push(pl);
  furnaceFlames.push(flame);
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
const fleet = new VehicleFleet(scene,world);
const avatar = createAvatar();
scene.add(avatar);
const eye = new THREE.Vector3();
const particles = new ParticleSystem(scene);
const atmosphere = new AtmosphereSystem(scene);
const viewModel = new ViewModel3D(atlas.canvas);
const dropMgr = new DropManager(scene, world, atlas.canvas, itemIcons, viewModel);
const zombieMgr = new ZombieManager(scene, world, particles);
zombieMgr.vehicles = fleet;
const wildlifeMgr = new WildlifeManager(scene, world, particles);
wildlifeMgr.vehicles = fleet;
const npcScene = new NpcScene(scene);
let citySimulation;
let trader = null;
const campStatus = document.querySelector('#camp-status');
const campWallet = document.querySelector('#camp-wallet');
const tradeDelivery = document.querySelector('#trade-delivery');
const tradeDeliveryStatus = document.querySelector('#trade-delivery-status');
const buyDeliveryButton = document.querySelector('#btn-buy-delivery');
let announcedDelivery = 0;
const inventory = new Inventory();
const pz = new ZomboidState();
const partyStatus = document.querySelector('#party-status');
const netMenu = document.querySelector('#menu-multiplayer');
const netStatus = document.querySelector('#net-status');
const inviteMenu = document.querySelector('#menu-invite');
const inviteStatus = document.querySelector('#host-status');
const hostInviteCode = document.querySelector('#host-invite-code');
const hostAnswerCode = document.querySelector('#host-answer-code');
let embeddedHost = null;
let inviteBusy = false;
let guestConnection = null;
let internetLobby = null;
let party = null;
let joiningRoom = false;
const lootedShelves = new Set();
const chestStorage = new Map(); // "x,y,z" -> Array<slot|null> (length CHEST_SIZE)
const furnaceMgr = new FurnaceManager();
const SHELF_SIZE = 12;
const CAR_STORAGE = { glove: 6, trunk: 24 };
let openStorage = null;
let selectedVehicle = null;
let openFurnaceKey = null;
let furnaceInsertMode = 'auto'; // auto | input | fuel
let workbenchCategory = 'all';
let selectedWorkbenchRecipeId = RECIPES[0]?.id || null;
let stationScanTimer = 0;

let selectedProf = 'firefighter';
let selectedTraits = new Set();
let selectedFace = 0;
let activeInvTab = 'inv';
let heliSoundTimer = 0;
let forageCooldown = 0;
let sneakXpTimer = 0;
let screechCooldown = 0;
let hornCooldown = 0;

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

const playerDefaults = {
  yaw: 0,
  pitch: 0,
  cameraMode: 0, // 0 = 1st person, 1 = 3rd person rear, 2 = 3rd person front (face view)
  thirdPerson: false,
  face: 0,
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
  nearCampfire: false,
  nearFurnace: false,
  nearBurningFurnace: false,
  nearWorkbench: false,
  weatherHurtTimer: 0,
  moodleTimer: 0,
  shoveCooldown: 0,
  flashlightOn: false,
  flashlightCharge: FLASHLIGHT_RUNTIME_SECONDS,
  stepDist: 0,
  bobPhase: 0,
  bobWeight: 0,
  attackCooldown: 0,
  swingT: 0,
  recoilT: 0,
  muzzleFlash: 0,
  aimT: 0,
  reloading: null,
  reloadTimer: 0,
  reloadDuration: 1,
  hurtFlash: 0,
  hitmarkerTimer: 0,
  screenShake: 0,
  campfireHealTimer: 0,
};
const player = {
  ...playerDefaults,
  pos: new THREE.Vector3(8.5, 8, 8.5),
  vel: new THREE.Vector3(),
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
  if (el.menuChest) el.menuChest.classList.add('hidden');
  el.menuVehicle.classList.add('hidden');
  if (el.menuFurnace) el.menuFurnace.classList.add('hidden');
  if (el.menuWorkbench) el.menuWorkbench.classList.add('hidden');
  el.menuTrade.classList.add('hidden');
  netMenu.classList.add('hidden');
  inviteMenu.classList.add('hidden');
  el.menuGameover.classList.add('hidden');
  el.menuExit.classList.add('hidden');
}

function getMaxCarry() {
  return pz.getMaxCarryWeight() + inventory.getWeightBonus();
}

function getStationFlags() {
  return {
    nearCampfire: player.nearCampfire,
    nearFurnace: player.nearFurnace,
    nearBurningFurnace: player.nearBurningFurnace,
    nearWorkbench: player.nearWorkbench,
  };
}

function storageSlots(key, size) {
  if (!chestStorage.has(key)) {
    chestStorage.set(key, new Array(size).fill(null));
  }
  return chestStorage.get(key);
}

function storeIntoChest(chest, itemId, count, ammo = 0) {
  const def = ITEMS[itemId];
  if (!def || count <= 0) return 0;
  let remaining = count;
  if (def.stack > 1) {
    for (let i = 0; i < chest.length && remaining > 0; i++) {
      const s = chest[i];
      if (s && s.id === itemId && s.count < def.stack) {
        const add = Math.min(remaining, def.stack - s.count);
        s.count += add;
        remaining -= add;
      }
    }
  }
  for (let i = 0; i < chest.length && remaining > 0; i++) {
    if (!chest[i]) {
      const add = Math.min(remaining, def.stack);
      chest[i] = { id: itemId, count: add };
      if (def.type === 'gun') {
        chest[i].ammo = ammo || 0;
        ammo = 0;
      }
      remaining -= add;
    }
  }
  return count - remaining;
}

function takeFromStorage(slots, index) {
  const slot = slots[index];
  if (!slot) return false;
  const taken = inventory.addItem(slot.id, slot.count, slot.ammo || 0);
  slot.count -= taken;
  if (slot.count === 0) slots[index] = null;
  return taken > 0;
}

function storageChanged() {
  sound.pickup();
  updateHotbarUI();
  updateWeaponHUD();
  renderChestModal();
}

function renderChestModal() {
  if (!openStorage) return;
  const { title, parts, readOnly, car, compartment } = openStorage;
  document.querySelector('#storage-title').textContent = title;
  document.querySelector('#storage-capacity').textContent = parts.reduce((n, slots) => n + slots.length, 0) + ' ячеек';
  document.querySelector('#storage-inventory-title').textContent = readOnly ? 'Ваш инвентарь' : 'Ваш инвентарь · клик для переноса';
  const tabs = document.querySelector('#storage-tabs');
  tabs.classList.toggle('hidden', !car);
  tabs.replaceChildren();
  if (car) {
    for (const [key, label] of [['glove', 'Бардачок'], ['trunk', 'Багажник']]) {
      const tab = document.createElement('button');
      tab.className = 'btn small' + (key === compartment ? ' primary' : '');
      tab.textContent = label;
      tab.onclick = () => openVehicleStorage(car, key);
      tabs.append(tab);
    }
  }
  el.chestGrid.replaceChildren();
  for (const slots of parts) slots.forEach((slot, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'slot';
    button.disabled = !slot;
    if (slot && ITEMS[slot.id]) {
      const name = ITEMS[slot.id].name;
      button.title = button.ariaLabel = name + ' ×' + slot.count;
      const img = document.createElement('img');
      img.src = itemIcons[slot.id];
      img.alt = '';
      button.append(img);
      if (slot.count > 1) {
        const count = document.createElement('span');
        count.className = 'slot-count';
        count.textContent = slot.count;
        button.append(count);
      }
      button.onclick = () => {
        if (takeFromStorage(slots, index)) storageChanged();
        else showToast('Рюкзак полон.');
      };
    }
    el.chestGrid.append(button);
  });
  el.chestPlayerGrid.replaceChildren();
  for (let i = 0; i < inventory.slots.length; i++) {
    const slot = inventory.slots[i];
    const button = createSlotElement(i, i < HOTBAR_SIZE, true);
    button.disabled = readOnly || !slot;
    if (!button.disabled) button.onclick = () => {
      let moved = 0;
      for (const slots of parts) {
        moved += storeIntoChest(slots, slot.id, slot.count - moved, slot.ammo || 0);
        if (moved === slot.count) break;
      }
      if (!moved) {
        showToast('Хранилище заполнено.');
        return;
      }
      slot.count -= moved;
      if (!slot.count) inventory.slots[i] = null;
      storageChanged();
    };
    el.chestPlayerGrid.append(button);
  }
}

function openChest(x, y, z) {
  world.joinChest(x, y, z);
  const parts = world.chestParts(x, y, z).map(cell => storageSlots(cell.join(','), CHEST_SIZE));
  openStorage = { title: parts.length === 2 ? 'Двойной сундук' : 'Сундук', parts };
  setAppState('chest');
}

function renderStationSlotButton(button, slot, placeholder) {
  if (!button) return;
  button.replaceChildren();
  button.disabled = !slot;
  if (slot && ITEMS[slot.id]) {
    const def = ITEMS[slot.id];
    button.title = `${def.name} ×${slot.count} (клик — забрать)`;
    const img = document.createElement('img');
    img.src = itemIcons[slot.id] || '';
    img.alt = def.name;
    button.append(img);
    if (slot.count > 1) {
      const count = document.createElement('span');
      count.className = 'slot-count';
      count.textContent = String(slot.count);
      button.append(count);
    }
  } else {
    button.title = placeholder;
  }
}

function updateFurnaceProgressUI() {
  if (appState !== 'furnace' || !openFurnaceKey) return;
  const f = furnaceMgr.getOrCreate(openFurnaceKey);
  const burnPct = f.burnMax > 0 ? Math.min(100, (f.burnTime / f.burnMax) * 100) : 0;
  el.furnaceFlameFill.style.width = `${burnPct.toFixed(1)}%`;
  el.furnaceBurnText.textContent = f.burnTime > 0
    ? `🔥 Горит: ${Math.ceil(f.burnTime)} с`
    : 'Огонь погашен';
  const recipe = f.input ? findFurnaceRecipe(f.input.id) : null;
  const cookPct = f.cookDuration > 0 ? Math.min(100, (f.cookTime / f.cookDuration) * 100) : 0;
  el.furnaceProgressFill.style.width = `${cookPct.toFixed(1)}%`;
  if (!recipe) {
    el.furnaceRecipeLabel.textContent = 'Положите сырьё';
  } else if (f.input.count < recipe.inputCount) {
    el.furnaceRecipeLabel.textContent = `Нужно ещё ${recipe.inputCount - f.input.count} шт. (${ITEMS[recipe.inputId].name})`;
  } else if (!canFurnaceFitOutput(f.output, recipe)) {
    el.furnaceRecipeLabel.textContent = 'Заберите готовое, чтобы продолжить';
  } else if (f.burnTime > 0) {
    el.furnaceRecipeLabel.textContent = `${recipe.label} · ${Math.round(cookPct)}%`;
  } else if (!f.fuel) {
    el.furnaceRecipeLabel.textContent = 'Добавьте топливо (уголь, брёвна, доски)';
  } else {
    el.furnaceRecipeLabel.textContent = `${recipe.label} · розжиг`;
  }
}

function renderFurnaceSlots(f) {
  renderStationSlotButton(el.furnaceSlotInput, f.input, 'Пустой слот сырья');
  renderStationSlotButton(el.furnaceSlotFuel, f.fuel, 'Пустой слот топлива');
  renderStationSlotButton(el.furnaceSlotOutput, f.output, 'Пустой слот результата');
}

function renderFurnaceModal() {
  if (!openFurnaceKey || !el.menuFurnace) return;
  const f = furnaceMgr.getOrCreate(openFurnaceKey);
  renderFurnaceSlots(f);
  updateFurnaceProgressUI();

  el.furnaceModeAuto.classList.toggle('primary', furnaceInsertMode === 'auto');
  el.furnaceModeInput.classList.toggle('primary', furnaceInsertMode === 'input');
  el.furnaceModeFuel.classList.toggle('primary', furnaceInsertMode === 'fuel');

  el.furnaceRecipesStrip.replaceChildren();
  for (const r of FURNACE_RECIPES) {
    const inDef = ITEMS[r.inputId];
    const outDef = ITEMS[r.outputId];
    const have = inventory.countItem(r.inputId);
    const chip = document.createElement('div');
    chip.className = 'furnace-recipe-chip';
    const left = document.createElement('div');
    left.className = 'furnace-recipe-chip-left';
    const imgIn = document.createElement('img');
    imgIn.src = itemIcons[r.inputId] || '';
    const imgOut = document.createElement('img');
    imgOut.src = itemIcons[r.outputId] || '';
    const txt = document.createElement('span');
    txt.textContent = `${inDef.name} ×${r.inputCount} → ${outDef.name} ×${r.outputCount}`;
    left.append(imgIn, txt, imgOut);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small' + (have >= r.inputCount ? ' primary' : '');
    btn.textContent = have >= r.inputCount ? `Загрузить (${have})` : 'Нет сырья';
    btn.disabled = have < r.inputCount;
    btn.onclick = () => {
      const count = inventory.countItem(r.inputId);
      const inserted = furnaceMgr.insertInto(openFurnaceKey, 'input', r.inputId, count);
      if (inserted > 0) {
        inventory.removeItem(r.inputId, inserted);
        sound.pickup();
        updateHotbarUI();
        updateWeaponHUD();
        renderFurnaceModal();
      } else {
        showToast('Слот сырья занят другим предметом или заполнен.');
      }
    };
    chip.append(left, btn);
    el.furnaceRecipesStrip.append(chip);
  }

  el.furnacePlayerGrid.replaceChildren();
  for (let i = 0; i < inventory.slots.length; i++) {
    const slot = inventory.slots[i];
    const btn = createSlotElement(i, i < HOTBAR_SIZE, true);
    const isInput = slot ? Boolean(findFurnaceRecipe(slot.id)) : false;
    const isFuel = slot ? getFuelBurnTime(slot.id) > 0 : false;
    const usable = Boolean(slot && (
      (furnaceInsertMode === 'input' && isInput) ||
      (furnaceInsertMode === 'fuel' && isFuel) ||
      (furnaceInsertMode === 'auto' && (isInput || isFuel))
    ));
    btn.disabled = !usable;
    if (usable) {
      btn.onclick = () => {
        let target = furnaceInsertMode;
        if (target === 'auto') {
          if (isInput && !isFuel) target = 'input';
          else if (isFuel && !isInput) target = 'fuel';
          else target = (!f.fuel || f.fuel.id === slot.id) ? 'fuel' : 'input';
        }
        const inserted = furnaceMgr.insertInto(openFurnaceKey, target, slot.id, slot.count);
        if (inserted > 0) {
          slot.count -= inserted;
          if (slot.count <= 0) inventory.slots[i] = null;
          sound.pickup();
          updateHotbarUI();
          updateWeaponHUD();
          renderFurnaceModal();
        } else {
          showToast(target === 'fuel' ? 'Слот топлива занят.' : 'Слот сырья занят.');
        }
      };
    }
    el.furnacePlayerGrid.append(btn);
  }
}

function openFurnace(x, y, z) {
  openFurnaceKey = `${x},${y},${z}`;
  furnaceMgr.getOrCreate(openFurnaceKey);
  player.nearFurnace = true;
  setAppState('furnace');
}

const WB_CATEGORIES = [
  ['all', 'Всё'],
  ['weapons', 'Оружие'],
  ['tools', 'Инструменты'],
  ['gear', 'Рюкзаки'],
  ['base', 'База и стройка'],
  ['ammo', 'Патроны'],
  ['meds', 'Медицина'],
];

function renderWorkbenchModal() {
  if (!el.menuWorkbench) return;
  const stations = { ...getStationFlags(), nearWorkbench: true };
  el.wbCategories.replaceChildren();
  for (const [catId, label] of WB_CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small' + (workbenchCategory === catId ? ' primary' : '');
    btn.textContent = label;
    btn.onclick = () => {
      workbenchCategory = catId;
      renderWorkbenchModal();
    };
    el.wbCategories.append(btn);
  }

  const catalog = RECIPES.filter((r) => !r.needsCampfire && !r.needsFurnace &&
    (workbenchCategory === 'all' || r.category === workbenchCategory));
  if (!catalog.some((r) => r.id === selectedWorkbenchRecipeId)) {
    selectedWorkbenchRecipeId = catalog[0]?.id || null;
  }

  const scroll = el.wbRecipeList.scrollTop;
  el.wbRecipeList.replaceChildren();
  for (const r of catalog) {
    const outDef = ITEMS[r.output.id];
    const can = inventory.canCraft(r, stations);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `wb-recipe-item${r.id === selectedWorkbenchRecipeId ? ' selected' : ''}${can ? ' craftable' : ''}`;
    const left = document.createElement('div');
    left.className = 'wb-recipe-item-left';
    const img = document.createElement('img');
    img.src = itemIcons[r.output.id] || '';
    const title = document.createElement('span');
    title.textContent = `${outDef.name}${r.output.count > 1 ? ` ×${r.output.count}` : ''}`;
    left.append(img, title);
    const badge = document.createElement('span');
    badge.className = 'wb-badge';
    const hasIngredients = r.inputs.every(({ id, count }) => inventory.countItem(id) >= count);
    badge.textContent = can ? '✓ Готово' : hasIngredients ? 'Нет места' : 'Нет сырья';
    btn.append(left, badge);
    btn.onclick = () => {
      selectedWorkbenchRecipeId = r.id;
      renderWorkbenchModal();
    };
    el.wbRecipeList.append(btn);
  }
  el.wbRecipeList.scrollTop = scroll;

  el.wbDetail.replaceChildren();
  const active = catalog.find((r) => r.id === selectedWorkbenchRecipeId);
  if (active) {
    const outDef = ITEMS[active.output.id];
    const head = document.createElement('div');
    head.className = 'wb-detail-head';
    const img = document.createElement('img');
    img.src = itemIcons[active.output.id] || '';
    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'wb-detail-title';
    title.textContent = `${outDef.name}${active.output.count > 1 ? ` ×${active.output.count}` : ''}`;
    const desc = document.createElement('div');
    desc.className = 'wb-detail-desc';
    desc.textContent = outDef.desc || '';
    info.append(title, desc);
    head.append(img, info);

    const ingWrap = document.createElement('div');
    ingWrap.className = 'wb-ingredients';
    for (const req of active.inputs) {
      const have = inventory.countItem(req.id);
      const ok = have >= req.count;
      const card = document.createElement('div');
      card.className = `wb-ing-card ${ok ? 'ok' : 'missing'}`;
      const iImg = document.createElement('img');
      iImg.src = itemIcons[req.id] || '';
      const span = document.createElement('span');
      span.textContent = `${ITEMS[req.id].name}: ${have}/${req.count}`;
      card.append(iImg, span);
      ingWrap.append(card);
    }

    const actions = document.createElement('div');
    actions.className = 'wb-craft-actions';
    const maxN = inventory.countCraftable(active, stations, 99);
    const doCraft = (times) => {
      let made = 0;
      for (let t = 0; t < times; t++) {
        if (!inventory.craft(active.id, stations)) break;
        made++;
      }
      if (made > 0) {
        sound.craft();
        gainSkillXp('carpentry', 24 * made);
        showToast(`Создано на верстаке: ${outDef.name} ×${active.output.count * made}`);
        updateHotbarUI();
        updateWeaponHUD();
        renderWorkbenchModal();
      }
    };
    const actionsToShow = [['Создать ×1', 1]];
    if (maxN >= 5) actionsToShow.push(['×5', 5]);
    actionsToShow.push([`Макс. (×${maxN})`, maxN]);
    for (const [label, count] of actionsToShow) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small' + (label === 'Создать ×1' ? ' primary' : '');
      b.textContent = label;
      b.disabled = maxN <= 0;
      b.onclick = () => doCraft(count);
      actions.append(b);
    }
    el.wbDetail.append(head, ingWrap, actions);
  }

  el.wbPlayerGrid.replaceChildren();
  for (let i = 0; i < inventory.slots.length; i++) {
    const slotEl = createSlotElement(i, i < HOTBAR_SIZE, false);
    el.wbPlayerGrid.append(slotEl);
  }
}

function openWorkbench() {
  player.nearWorkbench = true;
  setAppState('workbench');
}

function renderTrade() {
  const shop = CAMP_SHOPS[trader?.role];
  if (!shop) return;
  document.querySelector('#trade-title').textContent = shop.title;
  document.querySelector('#trade-cap-icon').src = itemIcons[CAPS];
  document.querySelector('#trade-wallet').textContent = inventory.countItem(CAPS) + ' кр.';
  const wallet = inventory.countItem(CAPS);
  for (const [type, buying] of [['buy', true], ['sell', false]]) {
    const list = document.querySelector('#trade-' + type);
    list.replaceChildren(...shop[type].map(([id, count, price]) => {
      const recipe = tradeRecipe(id, count, price, buying);
      const label = ITEMS[id].name + (count > 1 ? ' × ' + count : '');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'camp-offer';
      const icon = document.createElement('img');
      icon.src = itemIcons[id];
      icon.alt = '';
      icon.width = icon.height = 31;
      const itemName = document.createElement('span');
      itemName.textContent = label;
      const amount = document.createElement('strong');
      amount.textContent = (buying ? '−' : '+') + price + ' кр.';
      button.append(icon, itemName, amount);
      button.setAttribute('aria-label', (buying ? 'Купить ' : 'Продать ') + label + ' за ' + price + ' крышечек');
      const missing = buying ? wallet < price : inventory.countItem(id) < count;
      if (missing) button.setAttribute('aria-disabled', 'true');
      button.addEventListener('click', () => {
        const feedback = document.querySelector('#trade-feedback');
        if (!isCampSafe(player.pos, world.generatorVersion)) return;
        const slots = inventory.craftedSlots(recipe, false);
        if (!slots) {
          feedback.textContent = missing ? (buying ? 'Не хватает крышечек.' : 'У вас нет нужного количества.') : 'В инвентаре нет места.';
          return;
        }
        inventory.slots = slots;
        updateHotbarUI();
        updateWeaponHUD();
        sound.pickup();
        renderTrade();
        list.children[shop[type].findIndex((offer) => offer[0] === id)]?.focus();
        feedback.textContent = (buying ? 'Куплено: ' : 'Продано: ') + label;
      });
      return button;
    }));
  }
  updateSupplyOffer();
}

function updateSupplyOffer() {
  const market = party ? party.supply : citySimulation.supply.market();
  const visible = trader?.role === 'supply' && Boolean(market);
  tradeDelivery.hidden = !visible;
  if (!visible) return;
  const { stock, lastDeliveryDay, phase } = market;
  const status = stock > 0 ? `Осталось в партии: ${stock}` :
    lastDeliveryDay === worldStats.day ? 'Сегодняшнюю партию разобрали.' :
    phase === 'return' ? 'Кирилл и Даша несут консервы в лагерь.' : 'Поставка ожидается около 17:00.';
  if (tradeDeliveryStatus.textContent !== status) tradeDeliveryStatus.textContent = status;
  const action = `Купить за ${SUPPLY_OFFER.price} кр.`;
  if (buyDeliveryButton.textContent !== action) buyDeliveryButton.textContent = action;
  buyDeliveryButton.disabled = stock <= 0 || Boolean(party?.supplyOrder);
}

function buySupplyDelivery() {
  if (trader?.role !== 'supply' || !isCampSafe(player.pos, world.generatorVersion)) return;
  const { id, count, price } = SUPPLY_OFFER;
  const feedback = document.querySelector('#trade-feedback');
  const slots = inventory.craftedSlots(tradeRecipe(id, count, price, true), false);
  if (!slots) {
    feedback.textContent = inventory.countItem(CAPS) < price ? 'Не хватает крышечек.' : 'В инвентаре нет места.';
    return;
  }
  if (!party) {
    if (!citySimulation.supply.take()) {
      updateSupplyOffer();
      return;
    }
    inventory.slots = slots;
    feedback.textContent = 'Куплены консервы из вылазки.';
    sound.pickup();
    updateHotbarUI();
    renderTrade();
    return;
  }
  if (!party.buySupply((accepted) => {
    const item = accepted ? id : CAPS;
    const quantity = accepted ? count : price;
    const left = quantity - inventory.addItem(item, quantity);
    if (left > 0) dropMgr.spawn(item, left, player.pos.x, player.pos.y + 0.6, player.pos.z);
    updateHotbarUI();
    if (appState === 'trade') {
      renderTrade();
      feedback.textContent = accepted ? 'Куплены консервы из вылазки.' : 'Покупка не прошла. Крышечки возвращены.';
    } else {
      showToast(accepted ? 'Куплены консервы из вылазки.' : 'Покупка не прошла. Крышечки возвращены.');
    }
    if (accepted) sound.pickup();
  })) return;
  inventory.removeItem(CAPS, price);
  feedback.textContent = 'Подтверждаем покупку…';
  renderTrade();
}

function talkToNpc(definition) {
  if (CAMP_SHOPS[definition.role] && isCampSafe(player.pos, world.generatorVersion)) {
    trader = definition;
    document.querySelector('#trade-feedback').textContent = '';
    setAppState('trade');
  } else if (definition.role === 'medic' && isCampSafe(player.pos, world.generatorVersion)) {
    trySleep();
  } else if (definition.role === 'guard') {
    showToast(definition.name + ': Койки за костром. На рынке можно обменять находки на крышечки.');
  } else if (definition.role === 'scout') {
    const task = npcScene.visible.get(definition.id)?.state.task;
    showToast(`${definition.name} · ${task || 'Собирается к торговому центру'}`);
  } else {
    showToast(definition.name + ': В «Маяке» можно передохнуть. За воротами держитесь настороже.');
  }
}

const VEHICLE_ACTIONS = [
  ['right_front', 'Правая передняя'],
  ['right_rear', 'Правая задняя'],
  ['glove', 'Бардачок'],
  ['trunk', 'Багажник'],
  ['left_rear', 'Левая задняя'],
  ['left_front', 'Левая передняя'],
  ['hood', 'Капот'],
];

function enterVehicle(car) {
  if (fleet.driver || Math.abs(car.speed) > 0.65) return false;
  if (car.remoteDriverId) {
    showToast('За рулём уже сидит другой игрок.');
    return false;
  }
  fleet.driver = car;
  car.networkConfirmed = false;
  car.panels = 0;
  world.claimedParking.add(car.id);
  if (car.fuel > 0 && car.condition > 0) {
    car.engineOn = true;
    sound.carStart();
    showToast('W/S — газ • A/D — руль • F — фары • Q — сигнал • N — заглушить');
  } else {
    car.engineOn = false;
    showToast(car.fuel <= 0 ? 'Бак пуст.' : 'Почините двигатель молотком и металлоломом.');
  }
  fleet.remember(car);
  fleet.draw(car);
  player.yaw = car.yaw;
  player.pitch = player.cameraMode === 1 ? -0.26 : -0.06;
  player.crouching = false;
  player.reloading = null;
  clearInput();
  updateWeaponHUD();
  return true;
}

function exitVehicle() {
  const car = fleet.driver;
  if (!car) return false;
  if (Math.abs(car.speed) > 0.7) {
    showToast('Остановите машину, чтобы выйти.');
    return false;
  }
  const exit = fleet.exitPoint((x, y, z) =>
    playerCollides(x, y, z) || zombieMgr.occupiesBlock(Math.floor(x), Math.floor(y), Math.floor(z)));
  if (!exit) {
    showToast('Выход перекрыт. Припаркуйтесь в другом месте.');
    return false;
  }
  player.pos.copy(exit);
  car.speed = 0;
  car.engineOn = false;
  car.braking = false;
  car.reversing = false;
  fleet.driver = null;
  fleet.updateLights(car);
  fleet.remember(car);
  sound.engine(null);
  updateFlashlightHUD();
  showToast('Вы вышли из машины.');
  return true;
}

function repairVehicle(car) {
  if (!car) return false;
  if (car.remoteDriverId) {
    showToast('Машиной управляет другой игрок.');
    return false;
  }
  if (Math.abs(car.speed) > 0.65) {
    showToast('Сначала остановите машину.');
    return false;
  }
  if (car.condition >= 100) return false;
  const held = inventory.getSelectedItem();
  if (held?.vehicleRepair || (!held?.canRepair && inventory.countItem('repair_kit') > 0)) {
    const kitIdx = held?.vehicleRepair
      ? inventory.selected
      : inventory.slots.findIndex((s) => s && ITEMS[s.id]?.vehicleRepair);
    if (kitIdx >= 0) {
      const kitItem = ITEMS[inventory.slots[kitIdx].id];
      fleet.repair(car, kitItem.vehicleRepair);
      inventory.consumeSlot(kitIdx);
      gainSkillXp('carpentry', 26);
      player.swingT = 0.8;
      sound.craft();
      particles.burst(new THREE.Vector3(car.x, car.y + 1.0, car.z), 0x8ef294, 14, 3.0);
      updateHotbarUI();
      updateWeaponHUD();
      showToast(`🔧 Машина отремонтирована ремкомплектом: кузов ${Math.round(car.condition)}%`);
      return true;
    }
  }
  if (inventory.countItem('metal') < 1) {
    showToast('Для ремонта нужен 1 металлолом или ремкомплект.');
    return false;
  }
  inventory.removeItem('metal', 1);
  fleet.repair(car, 25);
  gainSkillXp('carpentry', 18);
  player.swingT = 0.8;
  sound.craft();
  particles.burst(new THREE.Vector3(car.x, car.y + 1, car.z), 0xe6b84c, 10, 2.5);
  updateHotbarUI();
  updateWeaponHUD();
  showToast(`Состояние машины после ремонта ${Math.round(car.condition)}%`);
  return true;
}

function refuelVehicle(car) {
  if (car?.remoteDriverId) {
    showToast('Машиной управляет другой игрок.');
    return false;
  }
  if (!car || Math.abs(car.speed) > 0.65) {
    showToast('Сначала остановите машину.');
    return false;
  }
  if (car.fuel >= 100) {
    showToast('Бак уже полон.');
    return false;
  }
  const held = inventory.getSelectedItem();
  const fuelIdx = held?.fuel
    ? inventory.selected
    : inventory.slots.findIndex((s) => s && ITEMS[s.id]?.fuel);
  if (fuelIdx < 0) {
    showToast('Нужна канистра бензина.');
    return false;
  }
  const fuelItem = ITEMS[inventory.slots[fuelIdx].id];
  car.fuel = Math.min(100, car.fuel + fuelItem.fuel);
  inventory.consumeSlot(fuelIdx);
  fleet.remember(car, { fuelDelta: fuelItem.fuel });
  world.claimedParking.add(car.id);
  sound.consume();
  updateHotbarUI();
  updateWeaponHUD();
  showToast('Бак заправлен до ' + Math.round(car.fuel) + '%.');
  return true;
}

function canRepairFromMenu(car) {
  if (!car || car.remoteDriverId || car.condition >= 100) return false;
  const held = inventory.getSelectedItem();
  if (held?.vehicleRepair) return true;
  if (!fleet.panelOpen(car, 'hood')) return false;
  return Boolean(held?.canRepair || inventory.countItem('repair_kit') > 0);
}

function updateVehicleWheelStatus(car) {
  if (!car) return;
  el.vehicleCondition.textContent = `Бак ${Math.round(car.fuel)}% · Кузов ${Math.round(car.condition)}%`;
  el.btnVehicleRepair.classList.toggle('hidden', !canRepairFromMenu(car));
  if (el.btnVehicleRefuel) {
    el.btnVehicleRefuel.classList.toggle('hidden', car.fuel >= 100 || inventory.countItem('fuel_can') <= 0);
  }
}

function clearVehicleWheelHover() {
  if (!el.vehicleWheel) return;
  el.vehicleWheel.classList.remove('has-hover');
  for (const btn of el.vehicleActions.querySelectorAll('.vehicle-choice.is-hovered')) {
    btn.classList.remove('is-hovered');
  }
}

function setVehicleWheelHover(index) {
  if (!el.vehicleWheel) return;
  const buttons = el.vehicleActions.querySelectorAll('.vehicle-choice');
  if (index < 0 || index >= buttons.length) {
    clearVehicleWheelHover();
    return;
  }
  el.vehicleWheel.style.setProperty('--wheel-sector-start', `${index * 45 - 22.5}deg`);
  el.vehicleWheel.classList.add('has-hover');
  buttons.forEach((btn, i) => btn.classList.toggle('is-hovered', i === index));
}

function vehicleSectorAtPoint(clientX, clientY) {
  if (!el.vehicleWheel) return -1;
  const rect = el.vehicleWheel.getBoundingClientRect();
  const radius = rect.width * 0.5;
  if (radius <= 0) return -1;
  const dx = clientX - (rect.left + radius);
  const dy = clientY - (rect.top + radius);
  const ratio = Math.hypot(dx, dy) / radius;
  if (ratio <= 0.415 || ratio > 1.02) return -1;
  const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360 + 22.5) % 360;
  return Math.floor(deg / 45) % 8;
}

function renderVehicleActions(car, focusAction = null) {
  updateVehicleWheelStatus(car);
  clearVehicleWheelHover();
  el.vehicleActions.replaceChildren();
  const seatAction = fleet.driver === car ? ['exit', 'Выйти'] : ['seat', 'Сесть'];
  const actions = [seatAction, ...VEHICLE_ACTIONS];
  for (const [index, [action, label]] of actions.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vehicle-choice';
    button.dataset.vehicleAction = action;
    button.dataset.sectorIndex = String(index);
    const angle = index * Math.PI / 4;
    button.style.setProperty('--wheel-x', `${50 + Math.sin(angle) * 35}%`);
    button.style.setProperty('--wheel-y', `${50 - Math.cos(angle) * 38}%`);
    const toggle = action !== seatAction[0] && action !== 'trunk' && action !== 'glove';
    const isOpen = toggle && fleet.panelOpen(car, action);
    if (toggle) button.setAttribute('aria-pressed', String(isOpen));
    button.textContent = label;
    button.setAttribute('aria-label', toggle ? `${isOpen ? 'Закрыть' : 'Открыть'} ${label.toLowerCase()}` : label);
    button.onfocus = () => setVehicleWheelHover(index);
    button.onclick = () => {
      if (selectedVehicle !== car || fleet.live.get(car.id) !== car) { resumePlay(); return; }
      if (car.remoteDriverId) {
        showToast('Машиной управляет другой игрок.');
        resumePlay();
        return;
      }
      if (action === 'seat') {
        if (enterVehicle(car)) resumePlay();
      } else if (action === 'exit') {
        if (fleet.driver === car && exitVehicle()) resumePlay();
      } else if (action === 'trunk' || action === 'glove') {
        openVehicleStorage(car, action);
      } else if (Math.abs(car.speed) > 0.65) {
        showToast('Сначала остановите машину.');
      } else if (fleet.setPanel(car, action, !fleet.panelOpen(car, action))) {
        sound.pickup();
        renderVehicleActions(car, action);
      }
    };
    el.vehicleActions.append(button);
    if (action === focusAction) button.focus({ preventScroll: true });
  }
}

function openVehicleMenu(car) {
  if (car.remoteDriverId) {
    showToast('Машиной управляет другой игрок.');
    return;
  }
  if (car !== fleet.driver && Math.abs(car.speed) > 0.65) {
    showToast('Сначала остановите машину.');
    return;
  }
  selectedVehicle = car;
  renderVehicleActions(car);
  setAppState('vehicle');
}

function openVehicleStorage(car, compartment) {
  if (car.remoteDriverId) { showToast('Машиной управляет другой игрок.'); return; }
  if (Math.abs(car.speed) > 0.65) { showToast('Сначала остановите машину.'); return; }
  fleet.setPanel(car, 'trunk', compartment === 'trunk');
  const title = compartment === 'glove' ? 'Бардачок' : 'Багажник';
  const key = 'car:' + car.id + ':' + compartment;
  const fresh = !chestStorage.has(key);
  const slots = storageSlots(key, CAR_STORAGE[compartment]);
  if (fresh) {
    const roll = (world.seed ^ Math.imul(Math.floor(car.x), 191) ^ Math.imul(Math.floor(car.z), 277)) >>> 0;
    if (compartment === 'glove') {
      if (roll % 3 === 0) slots[1] = { id: 'revolver', count: 1, ammo: 0 };
      slots[4] = { id: 'ammo_pistol', count: 4 + roll % 5 };
      if (roll % 2 === 0) slots[2] = { id: 'battery', count: 1 };
    } else {
      slots[3] = { id: roll % 3 ? 'fuel_can' : 'metal', count: 1 };
      slots[11] = { id: 'jerky', count: 2 };
    }
  }
  openStorage = { title, car, compartment, parts: [slots] };
  setAppState('chest');
}

function equipBackpackFromSlot(index) {
  const res = inventory.equipBackpack(index);
  if (!res) return false;
  avatar.setBackpack(inventory.backpack);
  for (const extra of res.overflow) {
    dropMgr.spawn(extra.id, extra.count, player.pos.x, player.pos.y + 0.9, player.pos.z, { ammo: extra.ammo });
  }
  sound.pickup();
  const bagDef = ITEMS[res.equipped];
  showToast(`🎒 Надет ${bagDef.name} (+${bagDef.extraSlots} сл., +${bagDef.weightBonus} кг)!`);
  updateHotbarUI();
  updateWeaponHUD();
  if (appState === 'inventory' && activeInvTab === 'inv') renderInventoryModal();
  return true;
}

function unequipPlayerBackpack() {
  const res = inventory.unequipBackpack();
  if (!res) return false;
  avatar.setBackpack(null);
  for (const extra of res.overflow) {
    dropMgr.spawn(extra.id, extra.count, player.pos.x, player.pos.y + 0.9, player.pos.z, { ammo: extra.ammo });
  }
  sound.pickup();
  showToast('Рюкзак снят.');
  updateHotbarUI();
  updateWeaponHUD();
  if (appState === 'inventory' && activeInvTab === 'inv') renderInventoryModal();
  return true;
}

function searchShelf(x, y, z) {
  const key = 'shelf:' + [x, y, z].join(',');
  const slots = storageSlots(key, SHELF_SIZE);
  if (!lootedShelves.has(key.slice(6))) {
    lootedShelves.add(key.slice(6));
    let state = (world.seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 83492791) ^ Math.imul(z, 668265263)) >>> 0;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const positions = slots.map((_, index) => index);
    for (const item of inventory.rollShelfLoot(random, world.generatorVersion >= CAMP_VERSION)) {
      const [position] = positions.splice(Math.floor(random() * positions.length), 1);
      slots[position] = item;
    }
    gainSkillXp('foraging', 14);
  }
  openStorage = { title: 'Стеллаж', readOnly: true, parts: [slots] };
  setAppState('chest');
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

function renderFacePicker(container, activeFace, onSelect) {
  if (!container) return;
  container.innerHTML = '';
  for (const preset of FACE_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `face-card${preset.id === activeFace ? ' selected' : ''}`;
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    renderFacePortrait(canvas, preset.id);
    const label = document.createElement('span');
    label.textContent = preset.name;
    btn.append(canvas, label);
    btn.addEventListener('click', () => onSelect(preset.id));
    container.appendChild(btn);
  }
}

function setPlayerFace(faceIndex, notify = false) {
  const safe = ((Number(faceIndex) % FACE_PRESETS.length) + FACE_PRESETS.length) % FACE_PRESETS.length;
  player.face = safe;
  selectedFace = safe;
  avatar.setFace(safe);
  if (el.currentFace) el.currentFace.value = String(safe);
  if (el.faceSelect) el.faceSelect.value = String(safe);
  if (notify) {
    showToast(`Лицо персонажа: ${FACE_PRESETS[safe].name}`);
  }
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

  renderFacePicker(el.charFacePicker, selectedFace, (id) => {
    selectedFace = id;
    if (el.faceSelect) el.faceSelect.value = String(id);
    renderCharCreate();
  });
}

function setAppState(nextState) {
  if (nextState === 'menu' || nextState === 'multiplayer' || nextState === 'gameover' || nextState === 'exit') {
    sound.ambience(null);
  }
  if (appState === 'chest' && nextState !== 'chest' && openStorage?.compartment === 'trunk') {
    fleet.setPanel(openStorage.car, 'trunk', false);
  }
  if (nextState !== 'chest') openStorage = null;
  if (nextState !== 'furnace') openFurnaceKey = null;
  if (nextState !== 'vehicle') selectedVehicle = null;
  if (nextState !== 'trade') trader = null;
  appState = nextState;
  hideAllScreens();
  clearInput();

  if (nextState !== 'playing') sound.engine(null);
  if (nextState === 'menu' || nextState === 'multiplayer') {
    camera.fov = 75;
    camera.updateProjectionMatrix();
    player.aimT = 0;
    selectionBox.visible = false;
    fleet.beamGroup.visible = false;
    avatar.visible = false;
    atmosphere.setWeather('clear');
    for (let i = 0; i < torchLights.length; i++) {
      torchLights[i].intensity = 0;
      furnaceFlames[i].visible = false;
    }
  }
  if (nextState === 'menu') {
    guestConnection?.abort();
    internetLobby?.abort();
    internetLobby = null;
    guestConnection = null;
    party?.close(true);
    embeddedHost?.close();
    embeddedHost = null;
    party = null;
    partyStatus.classList.add('hidden');
    scene.background.setHex(0x79a8ff);
    scene.fog.color.copy(scene.background);
    scene.fog.density = 0.014;
    hemiLight.color.setHex(0xd9d2c2);
    hemiLight.intensity = 0.72;
    sunLight.color.setHex(0xffe6bd);
    sunLight.intensity = 1.15;
    sunLight.castShadow = true;
    sunMesh.visible = true;
    moonMesh.visible = false;
    flashlight.intensity = 0;
    flashlight.castShadow = false;
    muzzleLight.intensity = 0;
    el.hud.classList.add('hidden');
    el.menuMain.classList.remove('hidden');
    const saved = hasSaveGame();
    el.btnContinue.classList.toggle('hidden', !saved);
    el.btnExportSave.classList.toggle('hidden', !saved);
    exitPointerLockSafe();
  } else if (nextState === 'multiplayer') {
    el.hud.classList.add('hidden');
    netMenu.classList.remove('hidden');
    exitPointerLockSafe();
  } else if (nextState === 'invite') {
    el.hud.classList.toggle('hidden', !party);
    inviteMenu.classList.remove('hidden');
    exitPointerLockSafe();
  } else if (nextState === 'charcreate') {
    el.hud.classList.add('hidden');
    el.menuCharCreate.classList.remove('hidden');
    renderCharCreate();
    exitPointerLockSafe();
  } else if (nextState === 'playing') {
    el.hud.classList.remove('hidden');
    el.radarCredit.hidden = world.generatorVersion < REAL_CITY_VERSION || world.generatorVersion > MODERN_REAL_CITY_VERSION;
    el.clickLockBanner.classList.toggle('hidden', pointerLocked);
    el.hudKills.textContent = `Зомби убито: ${worldStats.kills}`;
    updateHotbarUI();
    updateWeaponHUD();
  } else if (nextState === 'paused') {
    el.hud.classList.remove('hidden');
    el.menuPause.classList.remove('hidden');
    el.btnSave.disabled = Boolean(party);
    document.querySelector('#btn-invite').classList.toggle('hidden', !embeddedHost);
    document.querySelector('#pause-room').hidden = !party;
    if (party) document.querySelector('#pause-room-code').value = party.info.displayCode || party.info.code;
    exitPointerLockSafe();
  } else if (nextState === 'inventory') {
    el.hud.classList.remove('hidden');
    el.menuInventory.classList.remove('hidden');
    swapSlotIdx = null;
    setInvTab(activeInvTab);
    exitPointerLockSafe();
  } else if (nextState === 'vehicle') {
    el.hud.classList.remove('hidden');
    el.menuVehicle.classList.remove('hidden');
    exitPointerLockSafe();
    el.btnCloseVehicle.focus({ preventScroll: true });
  } else if (nextState === 'trade') {
    el.hud.classList.remove('hidden');
    el.menuTrade.classList.remove('hidden');
    renderTrade();
    exitPointerLockSafe();
    document.querySelector('#btn-close-trade').focus({ preventScroll: true });
  } else if (nextState === 'chest') {
    el.hud.classList.remove('hidden');
    if (el.menuChest) el.menuChest.classList.remove('hidden');
    renderChestModal();
    exitPointerLockSafe();
  } else if (nextState === 'furnace') {
    el.hud.classList.remove('hidden');
    if (el.menuFurnace) el.menuFurnace.classList.remove('hidden');
    renderFurnaceModal();
    exitPointerLockSafe();
  } else if (nextState === 'workbench') {
    el.hud.classList.remove('hidden');
    if (el.menuWorkbench) el.menuWorkbench.classList.remove('hidden');
    renderWorkbenchModal();
    exitPointerLockSafe();
  } else if (nextState === 'settings') {
    const inSession = settingsReturnTo === 'paused';
    document.querySelector('#current-face-row').hidden = !inSession;
    if (el.currentFace) el.currentFace.value = String(player.face);
    if (inSession) {
      const refreshSettingsFaces = () =>
        renderFacePicker(el.settingsFacePicker, player.face, (id) => {
          setPlayerFace(id, true);
          refreshSettingsFaces();
        });
      refreshSettingsFaces();
    }
    el.optSensitivity.value = settings.sensitivity.toFixed(1);
    el.valSensitivity.textContent = settings.sensitivity.toFixed(1);
    el.optVolume.value = Math.round(settings.volume * 100);
    el.valVolume.textContent = `${Math.round(settings.volume * 100)}%`;
    if (el.optFpsLimit) el.optFpsLimit.value = String(settings.fpsLimit ?? 0);
    if (el.optShowFps) el.optShowFps.checked = settings.showFps !== false;
    el.menuSettings.classList.remove('hidden');
    exitPointerLockSafe();
  } else if (nextState === 'gameover') {
    if (fleet.driver) {
      const car = fleet.driver;
      car.speed = 0;
      car.engineOn = false;
      car.braking = false;
      car.reversing = false;
      fleet.driver = null;
      fleet.updateLights(car);
      fleet.remember(car);
    }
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

function clearInput() {
  for (const key of Object.keys(keys)) delete keys[key];
  mouseLeftDown = false;
  mouseRightDown = false;
  resetMining();
}

function resumePlay() {
  pointerLocked = document.pointerLockElement === renderer.domElement;
  hadPointerLockThisPlay = pointerLocked;
  setAppState('playing');
  requestPointerLockSafe();
}

// ---------------- GAME INIT / SAVE / LOAD ----------------
function resetSession() {
  sound.init();
  particles.clear();
  dropMgr.clear();
  fleet.clear();
  avatar.visible = false;
  avatar.setBackpack(null);
  zombieMgr.clearAll();
  wildlifeMgr.clearAll();
  npcScene.clear();
  citySimulation = new CitySimulation();
  announcedDelivery = 0;
  campStatus.classList.add('hidden');
  lootedShelves.clear();
  chestStorage.clear();
  furnaceMgr.clear();
  openStorage = null;
  openFurnaceKey = null;
  stationScanTimer = 0;
  Object.assign(player, playerDefaults);
  player.vel.set(0, 0, 0);
  activeInvTab = 'inv';
  forageCooldown = 0;
  sneakXpTimer = 0;
  heliSoundTimer = 0;
  minimapTimer = 0;
  el.damageOverlay.style.opacity = '0';
  el.hitmarker.classList.add('hidden');
  el.toasts.replaceChildren();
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
}

function startNewGame(profId = selectedProf, traitArr = Array.from(selectedTraits), room = null) {
  resetSession();
  setPlayerFace(el.faceSelect ? Number(el.faceSelect.value) : selectedFace);
  const validTraits = Array.isArray(traitArr) ? traitArr.filter((id) => TRAITS.some((t) => t.id === id)) : [];
  const traitBudget = 4 + validTraits.reduce((sum, id) => sum + (TRAITS.find((t) => t.id === id)?.points || 0), 0);
  pz.reset(profId, traitBudget >= 0 ? validTraits : []);
  zombieMgr.carpentryLevel = pz.getSkillLevel('carpentry');
  const seed = room?.seed ?? Math.floor(Math.random() * 900000) + 10000;
  const version = room?.version ?? Number(document.querySelector('#world-map').value);
  world.generate(seed, room?.blocks, 8, 8, version);
  const waypoint = world.generatorVersion >= CAMP_VERSION ? CAMP : world.generatorVersion >= REAL_CITY_VERSION ? REAL_CITY_BASE : CITY_BASE;
  baseWaypoint = { x: waypoint.x, z: waypoint.z };
  inventory.giveStarterKit(pz.getProfession(), pz.hasTrait('smoker'));
  if (world.generatorVersion >= CAMP_VERSION) inventory.addItem(CAPS, 14);

  const spawnX = Number.isFinite(room?.spawn?.x) ? room.spawn.x : 8.5;
  const spawnZ = Number.isFinite(room?.spawn?.z) ? room.spawn.z : 8.5;
  player.pos.set(spawnX, world.getSurfaceY(spawnX, spawnZ) + 0.1, spawnZ);
  player.yaw = 0.7;
  player.pitch = -0.05;
  player.hp = pz.getMaxHp();
  atmosphere.setWeather('clear');

  // Spawn a few initial wandering zombies around the crossroads
  for (let i = 0; !room && i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.4;
    const dist = 20 + Math.random() * 14;
    zombieMgr.spawnZombie(8.5 + Math.cos(angle) * dist, 8.5 + Math.sin(angle) * dist, false, CITY_GROUND + 1);
  }
  // Spawn initial wild animals roaming the overgrown jungle streets (deer, boars, rabbits!)
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + 0.9;
    const dist = 16 + Math.random() * 16;
    wildlifeMgr.spawnAnimal(8.5 + Math.cos(angle) * dist, 8.5 + Math.sin(angle) * dist, i < 2 ? 'deer_stag' : null);
  }

  if (room) {
    partyStatus.classList.remove('hidden');
    partyStatus.textContent = 'Комната ' + (room.displayCode || room.code);
    if (embeddedHost) embeddedHost.lobby = false;
    party = new RoomClient(scene, world, zombieMgr, room, {
      fleet,
      dropManager: dropMgr,
      particles,
      onBruteKilled: () => showToast('Громила повержен! Выпали ценные припасы.'),
      vehicleRevoked: (car) => {
        sound.engine(null);
        updateFlashlightHUD();
        if (car) {
          const exit = fleet.exitPoint((x, y, z) =>
            playerCollides(x, y, z) || zombieMgr.occupiesBlock(Math.floor(x), Math.floor(y), Math.floor(z)), car);
          if (exit) player.pos.copy(exit);
          else player.pos.set(car.x - 1.5, car.y + 0.01, car.z);
        }
        showToast('За руль уже сел другой игрок.');
      },
      status: message => { partyStatus.textContent = message; },
      update: result => {
        const clock = result.clock;
        if (clock) {
          if (clock.day !== worldStats.day) worldStats.announcedNight = false;
          worldStats.day = clock.day;
          worldStats.timeOfDay = clock.time;
          if (atmosphere.weatherId !== clock.weather) {
            atmosphere.setWeather(clock.weather, clock.remaining);
            showToast(atmosphere.getWeather().warn || 'Погода прояснилась.');
          }
        }
        if (result.damage && player.hp > 0 && !isCampSafe(player.pos, world.generatorVersion)) {
          if (fleet.driver) fleet.damage(fleet.driver, Math.ceil(result.damage / 5));
          else handlePlayerDamage(result.damage, 'Вас растерзали зомби.', true);
        }
        if (result.banditDamage) handlePlayerDamage(result.banditDamage, 'Вас одолели бандиты.');
        if (result.kills) {
          worldStats.kills += result.kills;
          el.hudKills.textContent = 'Зомби убито: ' + worldStats.kills;
        }
      },
      disconnect: () => {
        const activeParty = party;
        const activeHost = embeddedHost;
        party = null;
        embeddedHost = null;
        activeParty?.close();
        activeHost?.close();
        partyStatus.classList.add('hidden');
        setAppState('multiplayer');
        netStatus.textContent = 'Связь с комнатой прервалась. Попробуйте войти снова.';
      },
    });
    fleet.sync(player.pos, true);
  }
  resumePlay();
  showToast(world.generatorVersion >= CAMP_VERSION ? 'Лагерь «Маяк» отмечен на радаре. Вход со стороны проспекта.' :
    'День 1: проверьте лагерь в сквере по метке на карте. Ищите ящики с припасами в зданиях.');
}

function continueSavedGame() {
  const data = loadGameData();
  if (!data) {
    el.btnContinue.classList.add('hidden');
    showToast('Сохранение недоступно.');
    return;
  }
  resetSession();
  const saved = data.player;
  world.generate(Number.isInteger(data.seed) ? data.seed : 42019, data.modifiedBlocks, saved.x, saved.z, cityVersionFromSave(data), data.vehicles?.moved);
  inventory.deserialize(data.inventory);
  citySimulation.restore(data.cityNpcDeaths);
  if (world.generatorVersion >= CAMP_VERSION) citySimulation.supply.restore(data.citySupplyRun, citySimulation.scouts);
  avatar.setBackpack(inventory.backpack);
  if (Array.isArray(data.lootedShelves)) {
    for (const k of data.lootedShelves) if (typeof k === 'string') lootedShelves.add(k);
  }
  if (data.chests && typeof data.chests === 'object') {
    for (const [k, slots] of Object.entries(data.chests)) {
      if (!Array.isArray(slots)) continue;
      const compartment = /^car:-?\d+,-?\d+:(glove|trunk)$/.exec(k);
      const size = compartment ? CAR_STORAGE[compartment[1]] : k.startsWith('shelf:') ? SHELF_SIZE : CHEST_SIZE;
      const arr = new Array(size).fill(null);
      for (let i = 0; i < Math.min(size, slots.length); i++) {
        const s = slots[i];
        if (s && Object.hasOwn(ITEMS, s.id) && Number.isInteger(s.count) && s.count > 0) {
          arr[i] = { id: s.id, count: Math.min(s.count, ITEMS[s.id].stack), ...(ITEMS[s.id].type === 'gun' ? { ammo: s.ammo || 0 } : {}) };
        }
      }
      chestStorage.set(k, arr);
    }
  }
  furnaceMgr.deserialize(data.furnaces);
  dropMgr.restore(data.drops);
  if (data.pz) pz.deserialize(data.pz);
  else pz.reset('firefighter', []);
  zombieMgr.carpentryLevel = pz.getSkillLevel('carpentry');

  const surfaceY = world.getSurfaceY(saved.x, saved.z);
  const savedY = Number.isFinite(saved.y) && saved.y > 0 && saved.y <= world.sizeY + 3 ? saved.y : surfaceY + 0.1;
  player.pos.set(saved.x, savedY, saved.z);
  if (playerCollides(player.pos.x, player.pos.y, player.pos.z)) {
    player.pos.set(Math.floor(saved.x) + 0.5, surfaceY + 0.1, Math.floor(saved.z) + 0.5);
  }
  player.yaw = Number.isFinite(saved.yaw) ? saved.yaw : 0;
  player.pitch = Number.isFinite(saved.pitch) ? saved.pitch : 0;
  player.hp = Number.isFinite(saved.hp) ? Math.max(1, Math.min(saved.hp, pz.getMaxHp())) : pz.getMaxHp();
  for (const stat of ['hunger', 'thirst', 'stamina', 'fatigue', 'panic']) {
    if (Number.isFinite(saved[stat])) player[stat] = Math.max(0, Math.min(100, saved[stat]));
  }
  player.exhausted = Boolean(saved.exhausted);
  player.bleeding = pz.hasBleedingWound();
  player.infected = pz.hasInfectedWound();
  player.crouching = Boolean(saved.crouching);
  player.flashlightCharge = savedFlashlightCharge(saved.flashlightCharge);
  player.flashlightOn = Boolean(saved.flashlightOn) && player.flashlightCharge > 0;
  const loadedFace = Number.isInteger(saved.face) && saved.face >= 0 && saved.face < FACE_PRESETS.length ? saved.face : 0;
  setPlayerFace(loadedFace);
  player.cameraMode = [0, 1, 2].includes(saved.cameraMode) ? saved.cameraMode : (saved.thirdPerson ? 1 : 0);
  player.thirdPerson = player.cameraMode !== 0;
  fleet.restore(data.vehicles, player.pos);
  atmosphere.setWeather(data.weatherId, data.weatherRemaining);
  for (const [key, hits] of Object.entries(data.blockDamage || {})) {
    if (/^-?\d+,\d+,-?\d+$/.test(key) && Number.isInteger(hits) && hits > 0) world.blockDamage.set(key, hits);
  }

  const rawStats = data.worldStats || {};
  worldStats.day = Number.isInteger(rawStats.day) && rawStats.day >= 1 ? rawStats.day : 1;
  worldStats.timeOfDay = Number.isFinite(rawStats.timeOfDay)
    ? ((rawStats.timeOfDay % 1) + 1) % 1
    : 0.34;
  worldStats.kills = Number.isInteger(rawStats.kills) && rawStats.kills >= 0 ? rawStats.kills : 0;
  worldStats.blocksMined = Number.isInteger(rawStats.blocksMined) && rawStats.blocksMined >= 0 ? rawStats.blocksMined : 0;
  worldStats.announcedNight = Boolean(rawStats.announcedNight ?? worldStats.timeOfDay > 0.72);
  const wp = data.baseWaypoint;
  const defaultWp = world.generatorVersion >= CAMP_VERSION
    ? CAMP
    : world.generatorVersion >= REAL_CITY_VERSION
      ? REAL_CITY_BASE
      : world.generatorVersion >= 2
        ? CITY_BASE
        : { x: -8, z: -8 };
  baseWaypoint = wp && Number.isFinite(wp.x) && Number.isFinite(wp.z)
    ? { x: wp.x, z: wp.z }
    : { x: defaultWp.x, z: defaultWp.z };

  // Respawn some nearby zombies across the infinite world
  for (let i = 0; i < 6; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 20 + Math.random() * 16;
    zombieMgr.spawnZombie(player.pos.x + Math.cos(angle) * dist, player.pos.z + Math.sin(angle) * dist,
      Math.random() < 0.25, world.generatorVersion >= 2 ? CITY_GROUND + 1 : player.pos.y);
  }

  resumePlay();
  showToast('Сохранение загружено!');
}

function performSave(silent = false) {
  if (party || player.hp <= 0) return false;
  const ok = saveGameData({
    seed: world.seed,
    generatorVersion: world.generatorVersion,
    modifiedBlocks: world.getModifiedBlocksObject(),
    inventory: inventory.serialize(),
    cityNpcDeaths: citySimulation.serialize(),
    citySupplyRun: world.generatorVersion >= CAMP_VERSION ? citySimulation.supply.serialize(citySimulation.scouts) : undefined,
    drops: dropMgr.serialize(),
    vehicles: fleet.serialize(),
    lootedShelves: [...lootedShelves],
    chests: Object.fromEntries(chestStorage),
    furnaces: furnaceMgr.serialize(),
    blockDamage: Object.fromEntries(world.blockDamage),
    player: {
      x: player.pos.x,
      y: player.pos.y,
      z: player.pos.z,
      yaw: player.yaw,
      pitch: player.pitch,
      face: player.face,
      cameraMode: player.cameraMode,
      thirdPerson: player.thirdPerson,
      hp: player.hp,
      hunger: player.hunger,
      thirst: player.thirst,
      stamina: player.stamina,
      exhausted: player.exhausted,
      fatigue: player.fatigue,
      bleeding: player.bleeding,
      infected: player.infected,
      panic: player.panic,
      crouching: player.crouching,
      flashlightOn: player.flashlightOn,
      flashlightCharge: player.flashlightCharge,
    },
    weatherId: atmosphere.weatherId,
    weatherRemaining: atmosphere.weatherTimer,
    pz: pz.serialize(),
    worldStats: {
      day: worldStats.day,
      timeOfDay: worldStats.timeOfDay,
      kills: worldStats.kills,
      blocksMined: worldStats.blocksMined,
      announcedNight: worldStats.announcedNight,
    },
    baseWaypoint,
  });
  if (!silent) {
    showToast(ok ? 'Игра сохранена!' : 'Не удалось сохранить игру');
  }
  return ok;
}

// ---------------- UI RENDERING ----------------
function createSlotElement(slotIndex, showKey = false, interactive = false) {
  const slot = inventory.slots[slotIndex];
  const div = document.createElement(interactive ? 'button' : 'div');
  div.className = 'slot';
  if (interactive) {
    div.type = 'button';
    div.dataset.slotIndex = slotIndex;
    div.setAttribute('aria-label', slot ? `${ITEMS[slot.id].name}, ${slot.count} шт.` : 'Пустой слот');
    div.setAttribute('aria-pressed', String(swapSlotIdx === slotIndex));
  }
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
    img.alt = interactive ? '' : ITEMS[slot.id].name;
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
  const slot = inventory.getSelectedSlot();
  const item = inventory.getSelectedItem();
  if (player.reloading !== slot) player.reloading = null;
  el.heldName.textContent = item ? item.name : 'Пустые руки';
  if (item && item.type === 'gun') {
    const inMag = slot.ammo;
    const reserve = inventory.countItem(item.ammoItem);
    el.ammoDisplay.textContent = `${inMag} / ${reserve}`;
    el.ammoDisplay.classList.remove('hidden');
  } else {
    el.ammoDisplay.classList.add('hidden');
  }
  el.reloadMsg.classList.toggle('hidden', !player.reloading);
  updateFlashlightHUD();
}

function updateFlashlightHUD() {
  const percent = Math.ceil(player.flashlightCharge * 100 / FLASHLIGHT_RUNTIME_SECONDS);
  const key = fleet.driver ? 'Shift+F' : 'F';
  const state = player.flashlightOn ? 'ВКЛ' : 'ВЫКЛ';
  const label = `Фонарик [${key}]: ${state} · ${percent}%`;
  if (el.hudFlashlight.textContent === label) return;
  el.hudFlashlight.textContent = label;
  el.hudFlashlight.classList.toggle('low-charge', percent <= FLASHLIGHT_LOW_PERCENT);
}

function toggleFlashlight() {
  if (player.flashlightCharge <= 0) {
    showToast('Фонарик разряжен. Используйте батарейку из рюкзака.');
    return;
  }
  player.flashlightOn = !player.flashlightOn;
  sound.flashlight();
  updateFlashlightHUD();
}

function renderItemDetails(hoveredIndex = null) {
  const slot = inventory.slots[swapSlotIdx ?? hoveredIndex];
  const item = slot ? ITEMS[slot.id] : null;
  const selected = swapSlotIdx !== null && Boolean(item);
  const canUse = item && (item.type === 'consumable' || item.type === 'backpack');
  el.btnUseItem.classList.toggle('hidden', !selected || !canUse);
  el.btnDropItem.classList.toggle('hidden', !selected);
  if (!item) {
    el.invItemDesc.textContent = 'Выберите предмет. Второй щелчок по слоту переместит его.';
    return;
  }
  const name = document.createElement('strong');
  name.textContent = `${item.name} ×${slot.count}`;
  const magazine = item.type === 'gun' ? ` В магазине: ${slot.ammo}/${item.magSize}.` : '';
  el.invItemDesc.replaceChildren(name, ` · ${item.desc}${magazine}`);
  if (item.type === 'backpack') {
    el.btnUseItem.textContent = 'Надеть';
  } else if (item.type === 'consumable') {
    el.btnUseItem.textContent = item.id === 'battery' ? 'Зарядить фонарик'
      : item.givesSkillXp ? 'Прочитать'
      : item.thirst ? 'Выпить'
      : item.hunger ? 'Съесть'
      : 'Применить';
  }
}

function renderInventoryModal() {
  const scroll = el.craftList.scrollTop;
  const focused = document.activeElement;
  if (!inventory.slots[swapSlotIdx]) swapSlotIdx = null;
  const bagDef = inventory.getBackpackDef();
  if (el.backpackInfo && el.btnUnequipBag) {
    if (bagDef) {
      el.backpackInfo.textContent = `🎒 ${bagDef.name} (+${bagDef.extraSlots} сл., +${bagDef.weightBonus} кг, -${Math.round(bagDef.weightReduction * 100)}% веса)`;
      el.btnUnequipBag.classList.remove('hidden');
    } else {
      el.backpackInfo.textContent = '🎒 Рюкзак: не надет (ищите на стеллажах или скрафтите)';
      el.btnUnequipBag.classList.add('hidden');
    }
  }
  const carryWeight = inventory.getTotalWeight();
  const maxCarry = getMaxCarry();
  const overloaded = carryWeight > maxCarry;
  el.invCapacity.textContent = `${carryWeight.toFixed(1)} / ${maxCarry} кг${overloaded ? ' · перегруз' : ''}`;
  el.invCapacity.classList.toggle('overloaded', overloaded);
  renderItemDetails();
  el.invGridBackpack.innerHTML = '';
  el.invGridHotbar.innerHTML = '';

  const bindSlotEvents = (div, idx) => {
    div.addEventListener('mouseenter', () => renderItemDetails(idx));
    div.addEventListener('click', () => {
      if (swapSlotIdx === null) {
        if (inventory.slots[idx]) {
          swapSlotIdx = idx;
          renderInventoryModal();
        }
      } else {
        if (swapSlotIdx !== idx) {
          inventory.swapSlots(swapSlotIdx, idx);
          sound.pickup();
          updateHotbarUI();
          updateWeaponHUD();
        }
        swapSlotIdx = null;
        renderInventoryModal();
      }
    });
  };

  for (let i = HOTBAR_SIZE; i < inventory.slots.length; i++) {
    const div = createSlotElement(i, false, true);
    bindSlotEvents(div, i);
    el.invGridBackpack.appendChild(div);
  }

  for (let i = 0; i < HOTBAR_SIZE; i++) {
    const div = createSlotElement(i, true, true);
    bindSlotEvents(div, i);
    el.invGridHotbar.appendChild(div);
  }

  // Crafting recipes list (supports Campfire, Furnace & Workbench!)
  const stations = getStationFlags();
  const activeLabels = [];
  if (stations.nearCampfire) activeLabels.push('Костёр');
  if (stations.nearFurnace) activeLabels.push('Печка');
  if (stations.nearWorkbench) activeLabels.push('Верстак');
  el.craftTitle.textContent = activeLabels.length ? `Крафт · ${activeLabels.join(' + ')}` : 'Крафт';
  el.craftList.innerHTML = '';
  for (const r of RECIPES) {
    const outDef = ITEMS[r.output.id];
    const can = inventory.canCraft(r, stations);
    const stationOk = inventory.meetsStations(r, stations);
    const needsRoom = !can && stationOk &&
      r.inputs.every((input) => inventory.countItem(input.id) >= input.count);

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
    const stationTags = [];
    if (r.needsCampfire) {
      stationTags.push(`<span class="${stations.nearCampfire || stations.nearBurningFurnace ? 'req-ok' : 'req-no'}">Костёр / Горящая печка</span>`);
    }
    if (r.needsFurnace) {
      stationTags.push(`<span class="${stations.nearFurnace ? 'req-ok' : 'req-no'}">Печка</span>`);
    }
    if (r.needsWorkbench) {
      stationTags.push(`<span class="${stations.nearWorkbench ? 'req-ok' : 'req-no'}">Верстак</span>`);
    }
    const prefix = stationTags.length ? `${stationTags.join(' • ')} • ` : '';
    reqs.innerHTML =
      prefix +
      r.inputs
        .map((inp) => {
          const have = inventory.countItem(inp.id);
          const cls = have >= inp.count ? 'req-ok' : 'req-no';
          return `<span class="${cls}">${ITEMS[inp.id].name}: ${have}/${inp.count}</span>`;
        })
        .join(' • ');
    if (needsRoom) reqs.append(' • Нет места');
    text.appendChild(reqs);
    info.appendChild(text);

    const btn = document.createElement('button');
    btn.className = 'btn small primary';
    btn.dataset.recipeId = r.id;
    btn.textContent = r.needsFurnace ? 'Переплавить' : r.needsCampfire ? 'Приготовить' : 'Создать';
    btn.disabled = !can;
    btn.addEventListener('click', () => {
      if (inventory.craft(r.id, stations)) {
        sound.craft();
        const xp = stations.nearWorkbench ? 24 : 18;
        gainSkillXp(r.needsCampfire ? 'cooking' : 'carpentry', xp);
        showToast(`${r.needsFurnace ? 'Переплавлено' : r.needsCampfire ? 'Приготовлено' : 'Создано'}: ${outDef.name} x${r.output.count}`);
        updateHotbarUI();
        updateWeaponHUD();
        renderInventoryModal();
      }
    });

    row.appendChild(info);
    row.appendChild(btn);
    el.craftList.appendChild(row);
  }
  el.craftList.scrollTop = scroll;
  if (focused?.dataset.slotIndex !== undefined) {
    el.paneInv.querySelector(`[data-slot-index="${focused.dataset.slotIndex}"]`)?.focus({ preventScroll: true });
  } else if (focused?.dataset.recipeId) {
    el.craftList.querySelector(`[data-recipe-id="${focused.dataset.recipeId}"]`)?.focus({ preventScroll: true });
  }
}

function gainSkillXp(skillId, amount) {
  pz.addSkillXp(skillId, amount, (def, lvl) => {
    if (skillId === 'carpentry') zombieMgr.carpentryLevel = lvl;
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

  renderHealthSummary();
}

function renderHealthSummary() {
  const prof = pz.getProfession();
  const traitNames = Array.from(pz.traits)
    .map((id) => TRAITS.find((t) => t.id === id)?.name)
    .filter(Boolean);

  el.pzSummaryBox.innerHTML = `
    <div><b>Профессия:</b> ${prof.icon} ${prof.name}</div>
    <div><b>Черты:</b> ${traitNames.length ? traitNames.join(', ') : 'Нет'}</div>
    <div><b>Здоровье:</b> ${Math.ceil(player.hp)} / ${pz.getMaxHp()}</div>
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
  return obstacleTop(world,x,y,z) !== -Infinity || fleet.touches(x,y,z);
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
  if (!item || item.type !== 'gun' || player.reloading || fleet.driver) return;
  const slot = inventory.getSelectedSlot();
  const current = slot.ammo;
  if (current >= item.magSize) return;
  if (inventory.countItem(item.ammoItem) <= 0) {
    showToast('Нет патронов!');
    sound.emptyClick();
    return;
  }
  player.reloading = slot;
  const reloadBonus = pz.getProfession().reloadBonus || 0;
  player.reloadDuration = item.reloadTime * (1 - reloadBonus);
  player.reloadTimer = player.reloadDuration;
  sound.reload();
  updateWeaponHUD();
}

function finishReload() {
  const slot = player.reloading;
  player.reloading = null;
  const item = inventory.getSelectedItem();
  if (!item || item.type !== 'gun' || slot !== inventory.getSelectedSlot()) {
    updateWeaponHUD();
    return;
  }
  const current = slot.ammo;
  const need = item.magSize - current;
  const available = inventory.countItem(item.ammoItem);
  const load = Math.min(need, available);
  if (load > 0) {
    inventory.removeItem(item.ammoItem, load);
    slot.ammo = current + load;
    sound.reloadComplete();
  }
  updateHotbarUI();
  updateWeaponHUD();
  if (appState === 'inventory' && activeInvTab === 'inv') renderInventoryModal();
}

function onZombieKilled(zombie) {
  worldStats.kills++;
  el.hudKills.textContent = `Зомби убито: ${worldStats.kills}`;
  const p = zombie.group.position;
  const variant = zombie.variant || (zombie.isBrute ? 'brute' : zombie.isRunner ? 'runner' : 'walker');
  const drops = rollZombieLoot(variant, Math.random, inventory.countItem('rifle') === 0);
  const yOffset = variant === 'brute' ? 0.8 : 0.7;
  for (const item of drops) {
    dropMgr.spawn(item.id, item.count, p.x + (item.dx || 0), p.y + yOffset, p.z + (item.dz || 0), { notify: true });
  }
  if (variant === 'brute') {
    showToast('Громила повержен! Выпали ценные припасы.');
  }
}

function onAnimalKilled(animal, pos) {
  const meat = animal.kind === 'rabbit' ? 1 : animal.kind === 'boar' ? 2 : 2 + (Math.random() < 0.5 ? 1 : 0);
  const hide = animal.kind === 'rabbit' ? 1 : 2;
  dropMgr.spawn('raw_food', meat, pos.x, pos.y + 0.55, pos.z, { notify: true });
  dropMgr.spawn('cloth', hide, pos.x + 0.15, pos.y + 0.55, pos.z, { notify: true });
  gainSkillXp('foraging', 20);
  showToast(`🦌 Добыт ${animal.name}! Выпало сырое мясо (×${meat}) и шкура/ткань (×${hide}).`);
}

function fireGun(item) {
  if (isCampSafe(player.pos, world.generatorVersion)) return;
  if (player.reloading || player.attackCooldown > 0) return;
  const slot = inventory.getSelectedSlot();
  const inMag = slot.ammo;
  if (inMag <= 0) {
    sound.emptyClick();
    startReload();
    return;
  }

  slot.ammo--;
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
  else if (item.ammoItem === 'ammo_rifle') sound.rifleShot();
  else sound.pistolShot();

  // Gunshot noise alerts zombies & startles wild animals!
  zombieMgr.alertNear(player.pos, 46);
  wildlifeMgr.alertNear(player.pos, 44);

  const origin = eye.clone();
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

    const blockHit = world.raycast(origin, dir, item.range, true);
    const maxDist = blockHit ? Math.max(0, blockHit.dist - 0.00001) : item.range;
    const zHit = zombieMgr.raycastHit(origin, dir, maxDist);
    const aHit = wildlifeMgr.raycastHit(origin, dir, zHit ? zHit.dist : maxDist);
    const npcHit = npcScene.aimAt(origin, dir, Math.min(aHit?.dist ?? maxDist, zHit?.dist ?? maxDist), true);

    let tracerEnd;
    if (npcHit) {
      hitAny = true;
      tracerEnd = npcHit.point;
      damageBandit(npcHit, Math.round(item.damage * (1 + aimSkill * 0.08)));
    } else if (aHit && (!zHit || aHit.dist < zHit.dist)) {
      hitAny = true;
      tracerEnd = aHit.point;
      const dmg = Math.round(item.damage * (1 + aimSkill * 0.08));
      wildlifeMgr.damageAnimal(aHit.animal, dmg, aHit.point, dir, onAnimalKilled, player.pos);
    } else if (zHit) {
      hitAny = true;
      tracerEnd = zHit.point;
      const baseDmg = item.damage * (1 + aimSkill * 0.08);
      const dmg = zHit.headshot ? Math.round(baseDmg * 1.65) : Math.round(baseDmg);
      zombieMgr.damageZombie(zHit.zombie, dmg, zHit.point, dir, onZombieKilled);
    } else if (blockHit) {
      const impact = origin.clone().addScaledVector(dir, blockHit.dist - 0.05);
      tracerEnd = impact;
      particles.burst(impact, 0xc8c0a8, 4, 2.4);
      if (BLOCK_INFO[blockHit.blockId]?.isWindow && !isCampSafe(blockHit, world.generatorVersion)) {
        world.setBlock(blockHit.x, blockHit.y, blockHit.z, BLOCK.AIR);
        sound.blockBreak();
      }
    } else {
      tracerEnd = origin.clone().addScaledVector(dir, item.range);
    }
    atmosphere.spawnTracer(muzzleOrigin, tracerEnd);
  }

  if (hitAny) {
    player.hitmarkerTimer = 0.14;
    gainSkillXp('aiming', 8);
  }

  updateWeaponHUD();
  if (slot.ammo === 0 && inventory.countItem(item.ammoItem) > 0) {
    setTimeout(() => {
      if (appState === 'playing' && !fleet.driver && inventory.getSelectedSlot() === slot) startReload();
    }, 180);
  }
}

function findMeleeTarget(origin, direction, range) {
  const blockHit = world.raycast(origin, direction, range, true);
  const maxDistance = blockHit ? Math.max(0, blockHit.dist - 0.00001) : range;
  const hit = zombieMgr.raycastHit(origin, direction, maxDistance);
  if (!hit) return null;
  const zombiePos = hit.zombie.group.position;
  return zombieMgr.hasClearSight(origin, zombiePos, 0, hit.point.y - zombiePos.y) ? hit : null;
}

function findWildlifeMeleeTarget(origin, direction, range) {
  const blockHit = world.raycast(origin, direction, range, true);
  const maxDistance = blockHit ? Math.max(0, blockHit.dist - 0.001) : range;
  return wildlifeMgr.raycastHit(origin, direction, maxDistance);
}

function tryMeleeAttack(item, target) {
  if (player.attackCooldown > 0 || isCampSafe(player.pos, world.generatorVersion)) return false;
  const range = item?.range || 2.3;
  const fatiguePenalty = player.fatigue < 25 ? 0.7 : 1.0;
  const skillMult = 1 + pz.getSkillLevel('melee') * 0.10 + (pz.hasTrait('strong') ? 0.15 : 0);
  const dmg = Math.round((item?.damage || 16) * fatiguePenalty * skillMult);
  const origin = eye.clone();
  const dir = getCameraDir();
  const zHit = target ?? findMeleeTarget(origin, dir, range);
  const npcHit = aimAtNpc(origin, dir, range, true);
  const aHit = findWildlifeMeleeTarget(origin, dir, range);
  const closest = [
    npcHit ? { kind: 'npc', dist: npcHit.dist, hit: npcHit } : null,
    zHit ? { kind: 'zombie', dist: zHit.dist, hit: zHit } : null,
    aHit ? { kind: 'animal', dist: aHit.dist, hit: aHit } : null,
  ].filter(Boolean).sort((a, b) => a.dist - b.dist)[0];
  if (!closest) return false;
  if (closest.kind === 'npc') {
    player.attackCooldown = item?.cooldown || 0.42;
    player.swingT = 1;
    player.stamina = Math.max(0, player.stamina - 4);
    sound.swing();
    damageBandit(closest.hit, dmg);
    gainSkillXp('melee', 7);
    return true;
  }
  if (closest.kind === 'zombie') {
    player.attackCooldown = item?.cooldown || 0.42;
    player.swingT = 1.0;
    player.stamina = Math.max(0, player.stamina - 4);
    sound.swing();
    const hsMult = item?.headshotMult || 1.45;
    const finalDmg = closest.hit.headshot ? Math.round(dmg * hsMult) : dmg;
    const kbVec = dir.clone().multiplyScalar(item?.knockback || 1.0);
    zombieMgr.damageZombie(closest.hit.zombie, finalDmg, closest.hit.point, kbVec, onZombieKilled);
    gainSkillXp('melee', 7);
    zombieMgr.rememberTarget(closest.hit.zombie, player.pos, 9);
    if (!item?.silent) zombieMgr.alertNear(player.pos, 14);
    player.hitmarkerTimer = 0.15;
    return true;
  }
  player.attackCooldown = item?.cooldown || 0.42;
  player.swingT = 1.0;
  player.stamina = Math.max(0, player.stamina - 4);
  sound.swing();
  wildlifeMgr.damageAnimal(closest.hit.animal, dmg, closest.hit.point, dir, onAnimalKilled, player.pos);
  player.hitmarkerTimer = 0.15;
  return true;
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
  if (roll < 0.16) { foundId = 'berries'; foundAmt = 2; }
  else if (roll < 0.30) { foundId = 'stone'; foundAmt = 1 + (Math.random() < 0.4 ? 1 : 0); }
  else if (roll < 0.56) { foundId = 'planks'; foundAmt = 1 + (Math.random() < 0.4 ? 1 : 0); }
  else if (roll < 0.78) { foundId = 'raw_food'; foundAmt = 1; }
  else if (roll < 0.94) { foundId = 'cloth'; foundAmt = 1 + (Math.random() < 0.35 ? 1 : 0); }
  else { foundId = 'antibiotics'; foundAmt = 1; }

  const dir = getCameraDir();
  const start = player.pos.clone(); start.y += .5;
  const reach = world.raycast(start,dir,.9,true);
  start.addScaledVector(dir,reach ? Math.max(0,reach.dist-.18) : .9);
  dropMgr.spawn(foundId, foundAmt, start.x,start.y,start.z, { notify: true });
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

function trySleep(bed = null) {
  if (isCampSafe(player.pos, world.generatorVersion)) {
    player.fatigue = 100;
    player.stamina = 100;
    player.exhausted = false;
    player.panic = 0;
    player.hunger = Math.max(player.hunger, 60);
    player.thirst = Math.max(player.thirst, 60);
    player.hp = Math.max(player.hp, Math.ceil(pz.getMaxHp() * 0.7));
    sound.consume();
    performSave(true);
    showToast('Вы отдохнули в «Маяке». Бодрость и силы восстановлены.');
    return;
  }
  if (zombieMgr.hasZombieNear(player.pos, 13)) {
    showToast('Нельзя спать: рядом зомби!');
    return;
  }
  const sheltered = bed
    ? world.isUnderRoof(bed.x + 0.5, bed.y, bed.z + 0.5)
    : player.underRoof || player.nearCampfire;
  if (!sheltered) {
    showToast(bed ? 'Поставьте кровать под крышей.' : 'Для отдыха найдите крышу или костёр.');
    return;
  }
  if (player.fatigue > 88) {
    showToast('Вы ещё полны сил.');
    return;
  }
  // Advance time in a solo game.
  const prevTime = worldStats.timeOfDay;
  if (!party) worldStats.timeOfDay = (worldStats.timeOfDay + 5 / 24) % 1.0;
  if (worldStats.timeOfDay < prevTime) {
    worldStats.day++;
    worldStats.announcedNight = false;
  }
  player.fatigue = 100;
  player.stamina = 100;
  player.exhausted = false;
  player.panic = 0;
  if (!player.bleeding && !player.infected) {
    player.hp = Math.min(pz.getMaxHp(), player.hp + 25);
  }
  player.hunger = Math.max(0, player.hunger - 12);
  player.thirst = Math.max(0, player.thirst - 15);
  sound.consume();
  performSave(true);
  showToast(party ? 'Вы отдохнули. Бодрость и силы восстановлены.' : 'Вы поспали 5 часов. Бодрость и силы восстановлены!');
}

function breakBlock(x, y, z, blockId) {
  if (isCampSafe({ x, y, z }, world.generatorVersion)) return;
  const info = BLOCK_INFO[blockId];
  if (world.getBlock(x, y, z) !== blockId || !info || !Number.isFinite(info.hardness)) return;

  if (info.isBed) {
    world.breakBed(x,y,z);
  } else if (info.isChest) {
    world.breakChest(x, y, z);
  } else if (info.isDoor) {
    world.breakDoorPair(x, y, z);
  } else if (info.wreckHeight) {
    world.breakWreck(x, y, z);
  } else {
    world.setBlock(x, y, z, BLOCK.AIR);
  }
  const blockKey = `${x},${y},${z}`;
  lootedShelves.delete(blockKey);
  const storageKey = info.isShelf ? 'shelf:' + blockKey : blockKey;
  if ((info.isChest || info.isShelf) && chestStorage.has(storageKey)) {
    const stored = chestStorage.get(storageKey);
    for (const s of stored) {
      if (s && ITEMS[s.id]) {
        dropMgr.spawn(s.id, s.count, x + 0.5, y + 0.5, z + 0.5, { notify: true, ammo: s.ammo || 0 });
      }
    }
    chestStorage.delete(storageKey);
  }
  if (info.isFurnace) {
    for (const fDrop of furnaceMgr.removeFurnace(blockKey)) {
      dropMgr.spawn(fDrop.id, fDrop.count, x + 0.5, y + 0.5, z + 0.5, { notify: true });
    }
    if (openFurnaceKey === blockKey) {
      openFurnaceKey = null;
      if (appState === 'furnace') resumePlay();
    }
  }
  worldStats.blocksMined++;
  zombieMgr.alertNear(player.pos, 9);
  sound.blockBreak();
  particles.burst(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), 0x8f7958, 12, 3.2);

  // Spawn physical Minecraft-style spinning 3D drops!
  if ((blockId === BLOCK.WRECK_TRUNK_X || blockId === BLOCK.WRECK_TRUNK_Z) && Math.random() < .20) {
    dropMgr.spawn('fuel_can', 1, x + .5, y + .45, z + .5, { notify: true });
  }
  if (info.isCrate) {
    const drops = inventory.rollCrateLoot(false, world.generatorVersion >= CAMP_VERSION);
    for (const d of drops) {
      dropMgr.spawn(d.id, d.count, x + 0.5, y + 0.45, z + 0.5, { notify: true });
    }
    showToast('Ящик взломан! Соберите выпавшие припасы.');
  } else if (info.dropItem) {
    const chance = info.dropChance ?? 1.0;
    if (Math.random() <= chance) {
      dropMgr.spawn(info.dropItem, info.dropCount || 1, x + 0.5, y + 0.45, z + 0.5);
    }
  }
}

function updateDrops(dt, manual = false) {
  let refreshed = false;
  const { pickedUp, claimed } = dropMgr.update(dt, player.pos, inventory, (itemId, count, notify) => {
    refreshed = true;
    if ((notify || manual) && ITEMS[itemId]) {
      showToast(`Подобрано: ${ITEMS[itemId].name} x${count}`);
    }
    updateHotbarUI();
    updateWeaponHUD();
    if (appState === 'inventory') {
      if (activeInvTab === 'inv') renderInventoryModal();
      if (activeInvTab === 'health') renderHealthPanel();
    }
  }, manual, !fleet.driver) || {};
  if (manual && !pickedUp && !claimed && !refreshed) showToast('Рядом нет доступной добычи или рюкзак полон.');
}

function dropItem(index) {
  const slot = inventory.slots[index];
  if (!slot) return;
  inventory.consumeSlot(index);
  dropMgr.spawn(slot.id, 1, player.pos.x, player.pos.y + 1.35, player.pos.z, {
    throwDirection: getCameraDir(),
    ammo: slot.ammo,
  });
  player.swingT = 0.6;
  sound.swing();
  updateHotbarUI();
  updateWeaponHUD();
}

function aimAtNpc(origin, direction, range, hostileOnly = false) {
  if (!npcScene.visible.size || fleet.driver) return null;
  const hit = npcScene.aimAt(origin, direction, range, hostileOnly);
  return hit && !world.raycast(origin, direction, hit.dist, true) ? hit : null;
}

function damageBandit(hit, damage) {
  if (party) party.attackNpc(hit.definition.id, damage);
  else {
    const loot = citySimulation.hurt(hit.definition.id, damage, worldStats.day);
    if (loot) {
      npcScene.hide(hit.definition.id);
      dropMgr.spawn(loot.itemId, loot.count, loot.x, loot.y, loot.z, { notify: true });
      showToast('Бандит побеждён. Подберите крышечки.');
    }
  }
  particles.burst(hit.point, 0x7d2420, 6, 2.4);
  sound.zombieHit();
  player.hitmarkerTimer = 0.15;
}

function handleRightClick() {
  if (appState !== 'playing') return;
  const origin = eye.clone();
  const dir = getCameraDir();
  const npcHit = aimAtNpc(origin, dir, 4.5);
  if (npcHit) {
    talkToNpc(npcHit.definition);
    return;
  }
  const hit = world.raycast(origin, dir, 5.0, false, true);

  const car = fleet.aimAt(origin, dir);
  if (car) {
    openVehicleMenu(car);
    return;
  }

  // 1a. Toggle full 2-block-tall Minecraft Door if looking at either half!
  const item = inventory.getSelectedItem();

  // 1a2. Hammer repairs a nearby damaged vehicle using 1 Metal scrap (Project Zomboid Mechanics!)
  if (item?.canRepair) {
    const repairCar = fleet.nearest(player.pos, 3.2);
    if (repairCar && repairCar.condition < 100 && (!hit || hit.dist > 2.2)) {
      repairVehicle(repairCar);
      return;
    }
  }

  // 1b. Hammer repairs damaged barricades/doors OR boards up GLASS windows with Planks + Nails!
  if (hit && item?.canRepair) {
    if (BLOCK_INFO[hit.blockId]?.isWindow) {
      if (isCampSafe(hit, world.generatorVersion)) {
        showToast('В лагере нельзя менять постройки.');
        return;
      }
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
      const key = world.damageKey(hit.x, hit.y, hit.z);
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

    if (willClose && (blockOverlapsPlayer(hit.x, baseY, hit.z) || blockOverlapsPlayer(hit.x, baseY + 1, hit.z))) {
      showToast('Отойдите из дверного проёма, чтобы закрыть дверь.');
      return;
    }
    if (willClose && (zombieMgr.occupiesBlock(hit.x, baseY, hit.z) || zombieMgr.occupiesBlock(hit.x, baseY + 1, hit.z))) {
      showToast('Дверной проём занят.');
      return;
    }

    world.toggleDoor(hit.x, hit.y, hit.z);
    sound.doorToggle(willClose);
    return;
  }

  // 1c. Sleep in Bed (ПКМ по кровати!)
  if (hit && BLOCK_INFO[hit.blockId]?.isBed) {
    trySleep(hit);
    return;
  }

  // 1d. Searchable Shelf (ПКМ по стеллажу — обыск!)
  if (hit && BLOCK_INFO[hit.blockId]?.isShelf) {
    searchShelf(hit.x, hit.y, hit.z);
    return;
  }

  // 1e. Storage Chest (ПКМ по сундуку — открыть хранилище!)
  if (hit && BLOCK_INFO[hit.blockId]?.isChest) {
    openChest(hit.x, hit.y, hit.z);
    return;
  }

  // 1f. Furnace / Workbench (ПКМ — открыть отдельный интерфейс печки или верстака!)
  if (hit && BLOCK_INFO[hit.blockId]?.isFurnace) {
    openFurnace(hit.x, hit.y, hit.z);
    return;
  }
  if (hit && BLOCK_INFO[hit.blockId]?.isWorkbench) {
    openWorkbench();
    return;
  }

  if (!item) return;

  if (item.type === 'backpack') {
    equipBackpackFromSlot(inventory.selected);
    return;
  }

  if (item.type === 'consumable') {
    useConsumable(inventory.selected);
    return;
  }

  // 3. Place block (or full 2-block-tall Minecraft Door!)
  if (item.type === 'block' && hit) {
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    if (isCampSafe({ x: px, y: py, z: pz }, world.generatorVersion)) {
      showToast('В лагере нельзя застраивать проходы.');
      return;
    }
    if (!world.inBounds(px, py, pz) || world.getBlock(px, py, pz) !== BLOCK.AIR) return;
    const bInfo = BLOCK_INFO[item.blockId];
    if (bInfo?.solid && (blockOverlapsPlayer(px, py, pz) || zombieMgr.occupiesBlock(px, py, pz))) return;

    // Campfire CANNOT be placed indoors (under a roof!)
    if (item.blockId === BLOCK.CAMPFIRE && world.isUnderRoof(px + 0.5, py, pz + 0.5)) {
      showToast('🔥 Костёр нельзя ставить в доме (под крышей)! Поставьте его на улице.');
      return;
    }

    const occupied = (x, y, z) => blockOverlapsPlayer(x, y, z) || zombieMgr.occupiesBlock(x, y, z) ||
      fleet.touches(x + 0.5, y, z + 0.5, 0.5, 1) || isCampSafe({ x, y, z }, world.generatorVersion);
    if (fleet.touches(px + 0.5, py, pz + 0.5, 0.5, 1)) return;
    if (item.blockId === BLOCK.BED) {
      const dx = Math.abs(dir.x) > Math.abs(dir.z) ? Math.sign(dir.x) : 0;
      const dz = dx ? 0 : (Math.sign(dir.z) || -1);
      if (!world.placeBed(px, py, pz, dx, dz, occupied)) {
        showToast('Для кровати нужны две свободные клетки подряд с опорой под обеими.');
        return;
      }
    } else if (item.id === 'door') {
      if (blockOverlapsPlayer(px, py + 1, pz) || zombieMgr.occupiesBlock(px, py + 1, pz) ||
          isCampSafe({ x: px, y: py + 1, z: pz }, world.generatorVersion) ||
          fleet.touches(px + 0.5, py + 1, pz + 0.5, 0.5, 1)) return;
      if (!world.placeDoor(px, py, pz)) {
        showToast('Для двери нужно 2 свободных блока по высоте!');
        return;
      }
    } else {
      world.setBlock(px, py, pz, item.blockId);
      if (item.blockId === BLOCK.CHEST) world.joinChest(px, py, pz);
    }
    inventory.consumeSelected(1);
    gainSkillXp('carpentry', 6);
    player.swingT = 0.7;
    sound.blockPlace();
    updateHotbarUI();
    updateWeaponHUD();
  }
}

function useConsumable(index) {
  const slot = inventory.slots[index];
  const item = slot ? ITEMS[slot.id] : null;
  if (item?.type !== 'consumable') return false;
  if (item.id === 'battery') {
    if (!replaceFlashlightBattery(player, inventory, index)) {
      showToast('Фонарик уже полностью заряжен.');
      return false;
    }
    sound.flashlight();
    updateHotbarUI();
    updateWeaponHUD();
    updateFlashlightHUD();
    showToast('Батарейка заменена. Заряд фонарика 100%.');
    return true;
  }
  if (item.vehicleRepair) {
    const car = fleet.driver || fleet.nearest(player.pos, 3.4);
    if (car?.remoteDriverId) {
      showToast('Машиной управляет другой игрок.');
      return false;
    }
    if (!car || Math.abs(car.speed) > 0.7 || car.condition >= 100) {
      showToast('Нужна припаркованная повреждённая машина.');
      return false;
    }
    fleet.repair(car, item.vehicleRepair);
    inventory.consumeSlot(index);
    gainSkillXp('carpentry', 26);
    sound.craft();
    particles.burst(new THREE.Vector3(car.x, car.y + 1.0, car.z), 0x8ef294, 14, 3.0);
    updateHotbarUI();
    updateWeaponHUD();
    showToast(`🔧 Машина отремонтирована ремкомплектом: кузов ${Math.round(car.condition)}%`);
    return true;
  }
  if (item.fuel) {
    const car = fleet.driver || fleet.nearest(player.pos, 3.2);
    if (car?.remoteDriverId) {
      showToast('Машиной управляет другой игрок.');
      return false;
    }
    if (!car || Math.abs(car.speed) > .7 || car.fuel >= 100) {
      showToast('Нужна припаркованная машина с неполным баком.');
      return false;
    }
    car.fuel = Math.min(100, car.fuel + item.fuel);
    inventory.consumeSlot(index);
    fleet.remember(car, { fuelDelta: item.fuel });
    world.claimedParking.add(car.id);
    updateHotbarUI();
    updateWeaponHUD();
    showToast('Бак заправлен до ' + Math.round(car.fuel) + '%.');
    return true;
  }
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
    return false;
  }
  if (item.poisonChance && Math.random() < item.poisonChance) {
    pz.sickness = Math.min(100, pz.sickness + 45);
    showToast('🤢 Пищевое отравление! Лучше готовить и кипятить у Костра.');
  }
  inventory.consumeSlot(index);
  if (item.id === 'water' && world.generatorVersion >= CAMP_VERSION && inventory.addItem(CAPS, 1) === 0) {
    dropMgr.spawn(CAPS, 1, player.pos.x, player.pos.y + 0.8, player.pos.z);
  }
  player.swingT = 0.8;
  sound.consume();
  if (!item.givesSkillXp) showToast(`Использовано: ${item.name}`);
  updateHotbarUI();
  updateWeaponHUD();
  return true;
}

function handlePlayerDamage(amount, reason = 'Вас растерзали зомби.', fromZombie = false) {
  if (isCampSafe(player.pos, world.generatorVersion)) return;
  const isLiveSession =
    appState === 'playing' ||
    appState === 'vehicle' ||
    appState === 'trade' ||
    appState === 'inventory' ||
    appState === 'chest' ||
    appState === 'furnace' ||
    appState === 'workbench' ||
    appState === 'paused' ||
    (appState === 'invite' && Boolean(party)) ||
    (appState === 'settings' && settingsReturnTo === 'paused');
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
    const protectedByWarmth = weather.warmthProtects && (player.nearCampfire || player.nearBurningFurnace);
    if (isCampSafe(player.pos, world.generatorVersion)) {
      list.push('<div class="moodle safe">Лагерь защищает от непогоды</div>');
    } else if (player.underRoof || protectedByWarmth) {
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
  if (inventory.getTotalWeight() > getMaxCarry()) {
    list.push('<div class="moodle warn">🎒 Перегруз (замедление)</div>');
  }

  el.pzMoodles.innerHTML = list.join('');
}

// ---------------- DAY / NIGHT & LIGHTING ----------------
const _nightCol = new THREE.Color();
const _dayCol = new THREE.Color();
const _sunsetCol = new THREE.Color(0xe87b3a);
const _skyCol = new THREE.Color();
const _sunCol = new THREE.Color();
const _sunDayCol = new THREE.Color(0xfff8ea);
const _sunSetCol = new THREE.Color(0xff9b52);
const _darkSky = new THREE.Color(0x010204);
const _stationOrigin = new THREE.Vector3();
const _stationDir = new THREE.Vector3();
let _lastHudDay = '';
let _lastHudWeather = '';
let _lastHudCoords = '';

function footstepSurface() {
  const { x, y, z } = player.pos;
  if (fleet.touches(x, y - 0.12, z)) return 'metal';
  const id = world.getBlock(Math.floor(x), Math.floor(y - 0.12), Math.floor(z));
  const ground = BLOCK_INFO[id];
  if (id === BLOCK.GRASS_DEAD) return 'grass';
  if (ground?.wood) return 'wood';
  if (ground?.metal) return 'metal';
  return ground?.dirt ? 'dirt' : 'pavement';
}

function updateDayNight(dt) {
  if (drainFlashlight(player, dt)) showToast('Фонарик разрядился. Используйте батарейку из рюкзака.');
  updateFlashlightHUD();
  if (!party) atmosphere.advanceWeather(dt, (weather) => {
    showToast(weather.warn || 'Погода прояснилась.');
  });
  const prevTime = worldStats.timeOfDay;
  worldStats.timeOfDay = (worldStats.timeOfDay + dt / DAY_LENGTH_SECONDS) % 1.0;

  if (!party && worldStats.timeOfDay < prevTime) {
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
  const daylight = daylightAtSunHeight(sunY);

  if (worldStats.timeOfDay > 0.72 && !worldStats.announcedNight) {
    worldStats.announcedNight = true;
    showToast('Наступает ночь! Зомби становятся быстрее и агрессивнее...');
  }

  // Position celestial bodies relative to player
  const skyDist = 72;
  sunMesh.visible = daylight > 0;
  moonMesh.visible = isNight;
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

  _nightCol.setHex(wId === 'rad_storm' ? 0x16220e : 0x0a1022);
  const dayHex =
    wId === 'acid_rain' ? 0x566e4e :
    wId === 'rad_storm' ? 0x7d7a3c :
    wId === 'blizzard' ? 0x9fb5cc :
    0x79a8ff;
  _dayCol.setHex(dayHex);

  _skyCol.copy(_nightCol).lerp(_dayCol, dayFactor);
  _skyCol.lerp(_sunsetCol, sunsetFactor * (isHazardous ? 0.22 : 0.65)).lerp(_darkSky, 1 - daylight);

  scene.background.copy(_skyCol);
  scene.fog.color.copy(_skyCol);
  scene.fog.density =
    wId === 'rad_storm' ? 0.036 :
    wId === 'blizzard' ? 0.034 :
    wId === 'acid_rain' ? 0.026 :
    isNight ? 0.032 : 0.013;

  // Dynamic sun color (zero per-frame allocations)
  _sunCol.setHex(0x88a8dd)
    .lerp(_sunDayCol, dayFactor)
    .lerp(_sunSetCol, sunsetFactor * 0.65);
  sunLight.color.copy(_sunCol);

  const weatherDim = isHazardous ? 0.74 : 1.0;
  hemiLight.color.setHex(
    wId === 'acid_rain' ? 0x99bd8c :
    wId === 'rad_storm' ? 0xc7c273 :
    wId === 'blizzard' ? 0xcce0f5 :
    0xcce0ff
  );
  const ambientLight = pz.powerOutageTriggered ? 0.16 + dayFactor * 0.76 : 0.24 + dayFactor * 0.68;
  hemiLight.intensity = ambientLight * weatherDim * daylight;
  sunLight.intensity = (0.10 + dayFactor * 1.18) * weatherDim * daylight;
  sunLight.castShadow = daylight > 0.1 && dayFactor > 0.08 && !isHazardous;
  flashlight.intensity = player.flashlightOn ? THREE.MathUtils.lerp(35, 3.5, daylight) : 0;
  flashlight.distance = THREE.MathUtils.lerp(34, 28, daylight);
  flashlight.decay = THREE.MathUtils.lerp(1.05, 1.3, daylight);
  flashlight.castShadow = player.flashlightOn && daylight <= 0.1;
  muzzleLight.intensity = player.muzzleFlash > 0 ? THREE.MathUtils.lerp(17, 5.5, daylight) : 0;
  fleet.updateHeadlightBeams(player.pos, THREE.MathUtils.lerp(62, 8, daylight));

  // Update clouds, night stars, hazardous weather particles & bullet tracers
  atmosphere.update(dt, player.pos, dayFactor, sunsetFactor, daylight);
  sound.ambience(wId, player.underRoof, isNight);
  if (player.nearCampfire && Math.random() < dt * 1.35) sound.fireCrackle();

  // Format clock HH:MM (dirty-checked to avoid DOM thrash at 144–360Hz)
  const totalMins = Math.floor(worldStats.timeOfDay * 24 * 60);
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  const dayText = `День ${worldStats.day} • ${hh}:${mm} ${isNight ? '🌙' : weather.icon}`;
  if (dayText !== _lastHudDay) {
    _lastHudDay = dayText;
    el.hudDay.textContent = dayText;
  }

  // Attach dynamic flickering PointLights to nearest torches/campfires
  const fireTime = performance.now() * 0.001;
  const nearby = [];
  let nearCampfire = player.nearCampfire;
  let nearFurnace = player.nearFurnace;
  let nearBurningFurnace = player.nearBurningFurnace;
  let nearWorkbench = player.nearWorkbench;
  stationScanTimer -= dt;
  const runStationScan = stationScanTimer <= 0;
  if (runStationScan) {
    stationScanTimer = 0.24;
    nearCampfire = false;
    nearFurnace = false;
    nearBurningFurnace = false;
    nearWorkbench = false;
  }
  _stationOrigin.set(player.pos.x, player.pos.y + 1.35, player.pos.z);
  const stationReachable = (x, y, z, range) => {
    _stationDir.set(x + 0.5 - _stationOrigin.x, y + 0.5 - _stationOrigin.y, z + 0.5 - _stationOrigin.z);
    const distance = _stationDir.length();
    if (distance > range) return false;
    const blocker = world.raycast(_stationOrigin, _stationDir.divideScalar(distance || 1), distance, true);
    return !blocker || (blocker.x === x && blocker.y === y && blocker.z === z);
  };

  for (const [key, lb] of world.lightBlocks) {
    if (lb.blockId === BLOCK.STREETLIGHT && daylight >= 0.8) continue;
    const d2 =
      (lb.x + 0.5 - player.pos.x) ** 2 +
      (lb.y + 0.5 - player.pos.y) ** 2 +
      (lb.z + 0.5 - player.pos.z) ** 2;
    if (d2 < 34 * 34) {
      const burningFurnace = lb.blockId === BLOCK.FURNACE && furnaceMgr.isBurning(key);
      if (lb.blockId !== BLOCK.FURNACE || burningFurnace) nearby.push({ lb, d2 });
      if (runStationScan && (lb.blockId === BLOCK.CAMPFIRE || lb.blockId === BLOCK.FURNACE) && d2 < 36) {
        if (stationReachable(lb.x, lb.y, lb.z, 5.5)) {
          if (lb.blockId === BLOCK.CAMPFIRE) nearCampfire = true;
          if (lb.blockId === BLOCK.FURNACE) nearFurnace = true;
          if (burningFurnace) nearBurningFurnace = true;
        }
      }
    }
  }
  nearby.sort((a, b) => a.d2 - b.d2);

  // Throttled 4Hz workbench scan (eliminates 726 voxel lookups/frame at 240Hz!)
  if (runStationScan) {
    const pbx = Math.floor(player.pos.x);
    const pby = Math.floor(player.pos.y);
    const pbz = Math.floor(player.pos.z);
    for (let dx = -5; dx <= 5 && !nearWorkbench; dx++) {
      for (let dy = -2; dy <= 3 && !nearWorkbench; dy++) {
        for (let dz = -5; dz <= 5 && !nearWorkbench; dz++) {
          const x = pbx + dx, y = pby + dy, z = pbz + dz;
          if (world.getBlock(x, y, z) === BLOCK.WORKBENCH && stationReachable(x, y, z, 5.5)) {
            nearWorkbench = true;
          }
        }
      }
    }
  }

  let nearbyGlow = 0;
  for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
    const pl = torchLights[i];
    furnaceFlames[i].visible = nearby[i]?.lb.blockId === BLOCK.FURNACE;
    if (i < nearby.length) {
      const { lb, d2 } = nearby[i];
      const info = BLOCK_INFO[lb.blockId];
      const streetlight = lb.blockId === BLOCK.STREETLIGHT;
      const furnace = lb.blockId === BLOCK.FURNACE;
      pl.position.set(lb.x + (streetlight ? 0.82 : 0.5), lb.y + (furnace ? 0.85 : streetlight ? 0.38 : 0.66), lb.z + 0.5);
      pl.color.setHex(info.lightColor || 0xff9933);
      pl.distance = info.lightDist || 12;
      const phase = fireTime * 8 + lb.x * 0.9 + lb.z * 1.7;
      const flicker = 0.94 + Math.sin(phase) * 0.045 + Math.sin(phase * 2.73) * 0.02;
      pl.intensity = streetlight
        ? 74 * (1 - daylight)
        : (lb.blockId === BLOCK.CAMPFIRE ? 52 : furnace ? 34 : 24) * flicker;
      if (d2 < 64) nearbyGlow += pl.intensity / (18 * (1 + d2 * 0.46));
    } else {
      pl.intensity = 0;
    }
  }
  viewModel.setLighting(dayFactor, daylight, player.flashlightOn, Math.min(1, nearbyGlow));

  // Roof shelter & campfire/furnace warmth checks for weather protection!
  const warmSource = nearCampfire || nearBurningFurnace;
  player.underRoof = Boolean(fleet.driver) || world.isUnderRoof(player.pos.x, player.pos.y, player.pos.z);
  if (player.nearCampfire !== nearCampfire || player.nearFurnace !== nearFurnace ||
      player.nearBurningFurnace !== nearBurningFurnace || player.nearWorkbench !== nearWorkbench) {
    player.nearCampfire = nearCampfire;
    player.nearFurnace = nearFurnace;
    player.nearBurningFurnace = nearBurningFurnace;
    player.nearWorkbench = nearWorkbench;
    if (appState === 'inventory' && activeInvTab === 'inv') renderInventoryModal();
  }

  let shelterTag = '';
  if (weather.needsShelter) {
    if (isCampSafe(player.pos, world.generatorVersion)) shelterTag = ' [Защита лагеря]';
    else shelterTag = player.underRoof || (weather.warmthProtects && warmSource) ? ' [Укрытие ✓]' : ' [ОПАСНО!]';
  }
  const weatherText = `Погода: ${weather.name} ${weather.icon}${shelterTag}`;
  if (weatherText !== _lastHudWeather) {
    _lastHudWeather = weatherText;
    el.hudWeather.textContent = weatherText;
  }

  // Campfire / Furnace warmth gentle healing & panic calming
  if (warmSource) player.panic = Math.max(0, player.panic - 8 * dt);
  const maxHp = pz.getMaxHp();
  if (warmSource && player.hp < maxHp && player.hunger > 25 && player.thirst > 25 && !player.bleeding) {
    player.campfireHealTimer += dt;
    if (player.campfireHealTimer >= 2.5) {
      player.campfireHealTimer = 0;
      player.hp = Math.min(maxHp, player.hp + 2);
    }
  } else {
    player.campfireHealTimer = 0;
  }

  return isNight;
}

// ---------------- MAIN LOOP (60 Hz to Unlimited FPS) ----------------
let lastTime = performance.now();
let lastFrameRender = performance.now();
let lastLobbyRender = 0;
let fpsFrames = 0;
let fpsAccum = 0;
let currentFps = 60;
let smoothedFrameMs = 16.6;

function roomPlayerState(moving) {
  const car = fleet.driver;
  return {
    x: car ? car.x - 0.36 * Math.cos(car.yaw) : player.pos.x,
    y: car ? car.y + 0.02 : player.pos.y,
    z: car ? car.z + 0.36 * Math.sin(car.yaw) : player.pos.z,
    yaw: car ? car.yaw : player.yaw,
    face: player.face,
    crouch: player.crouching,
    moving: car ? Math.abs(car.speed) > 0.2 || Boolean(car.engineOn) : moving,
    driving: Boolean(car),
    vehicleId: car?.id || null,
    alive: player.hp > 0,
    held: inventory.getSelectedItem()?.id,
    backpack: inventory.backpack,
    viewPos: { x: renderCamera.position.x, z: renderCamera.position.z },
  };
}

function updateFpsBadge(now, frameDt) {
  if (!el.hudFps) return;
  const visible = settings.showFps !== false;
  el.hudFps.classList.toggle('hidden', !visible);
  if (!visible) return;
  fpsFrames++;
  fpsAccum += frameDt;
  smoothedFrameMs = smoothedFrameMs * 0.9 + (frameDt * 1000) * 0.1;
  if (fpsAccum >= 0.35) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    const capTag = settings.fpsLimit > 0 ? ` / ${settings.fpsLimit}` : ' · Макс.';
    el.hudFps.textContent = `${currentFps} FPS (${smoothedFrameMs.toFixed(1)} мс${capTag})`;
    fpsFrames = 0;
    fpsAccum = 0;
  }
}

function tick(now) {
  requestAnimationFrame(tick);

  // Accurate FPS pacing when user selects a specific refresh cap (60/90/120/144/165/240 Hz);
  // fpsLimit === 0 runs completely uncapped at native monitor refresh rate!
  if (settings.fpsLimit > 0) {
    const minInterval = 1000 / settings.fpsLimit;
    const elapsed = now - lastFrameRender;
    if (elapsed < minInterval - 0.6) return;
    lastFrameRender = now - (elapsed % minInterval);
  } else {
    lastFrameRender = now;
  }

  const rawDt = Math.max(0.0001, (now - lastTime) / 1000);
  const dt = Math.min(0.05, rawDt);
  lastTime = now;
  updateFpsBadge(now, rawDt);

  // Live panoramic camera while on main menu / char create / exit
  if (appState === 'menu' || appState === 'charcreate' || appState === 'multiplayer' || (appState === 'invite' && !party) || appState === 'exit' ||
      (appState === 'settings' && settingsReturnTo === 'menu')) {
    const lobby = appState === 'multiplayer' || appState === 'invite';
    if (lobby && now - lastLobbyRender < 80) return;
    const viewDt = lobby ? Math.min(.12, (now - lastLobbyRender) / 1000) : dt;
    lastLobbyRender = now;
    worldStats.menuAngle += viewDt * 0.14;
    atmosphere.update(viewDt, player.pos, 1, 0);
    camera.position.set(
      player.pos.x + Math.cos(worldStats.menuAngle) * 20,
      Math.max(world.generatorVersion >= 2 ? 23 : 14.5, player.pos.y + 6.5),
      player.pos.z + Math.sin(worldStats.menuAngle) * 20
    );
    camera.lookAt(player.pos);
    renderer.render(scene, camera);
    return;
  }

  if (appState === 'gameover') {
    party?.update(dt, roomPlayerState(false));
    renderer.render(scene, renderCamera);
    return;
  }

  // Keep world LIVE even when inventory, health panel, pause, or settings menus are open!
  const controlsActive = appState === 'playing' && pointerLocked;
  if (screechCooldown > 0) screechCooldown = Math.max(0, screechCooldown - dt);
  if (hornCooldown > 0) hornCooldown = Math.max(0, hornCooldown - dt);
  fleet.sync(player.pos);
  fleet.updatePanels(dt);
  if (appState === 'vehicle' && selectedVehicle) {
    const gone = fleet.live.get(selectedVehicle.id) !== selectedVehicle;
    const tooFar = selectedVehicle !== fleet.driver &&
      Math.hypot(selectedVehicle.x - player.pos.x, selectedVehicle.z - player.pos.z) > 6.5;
    if (gone || tooFar || selectedVehicle.remoteDriverId) {
      if (selectedVehicle.remoteDriverId) showToast('Машиной управляет другой игрок.');
      resumePlay();
    } else {
      updateVehicleWheelStatus(selectedVehicle);
    }
  }
  if (appState === 'chest' && openStorage?.car) {
    const car = openStorage.car;
    const gone = !fleet.live.has(car.id);
    const tooFar = Math.hypot(car.x - player.pos.x, car.z - player.pos.z) > 6.5;
    if (gone || tooFar || car.remoteDriverId) {
      if (car.remoteDriverId) showToast('Машиной управляет другой игрок.');
      resumePlay();
    }
  }
  const driving = fleet.driver;
  const inControl = controlsActive && !driving;
  if (driving) {
    const throttle = Number(Boolean(keys.KeyW || keys.ArrowUp)) - Number(Boolean(keys.KeyS || keys.ArrowDown));
    const steer = Number(Boolean(keys.KeyD || keys.ArrowRight)) - Number(Boolean(keys.KeyA || keys.ArrowLeft));
    const wasEngineOn = driving.engineOn;
    const braking = !controlsActive || Boolean(keys.Space);
    player.yaw += fleet.drive(dt, controlsActive ? throttle : 0, controlsActive ? steer : 0, braking);
    if (!wasEngineOn && driving.engineOn) sound.carStart();
    if (driving.lastCrashImpact > 0) {
      sound.carCrash();
      player.screenShake = Math.max(player.screenShake, Math.min(0.45, driving.lastCrashImpact * 0.03));
      particles.burst(
        new THREE.Vector3(driving.x - Math.sin(driving.yaw) * 1.8, driving.y + 0.75, driving.z - Math.cos(driving.yaw) * 1.8),
        0xffc857,
        12,
        4.2
      );
      zombieMgr.alertNear(player.pos, 32);
      if (driving.lastCrashImpact > 11.5) {
        handlePlayerDamage(Math.round((driving.lastCrashImpact - 10) * 3.5), 'Вы погибли в автокатастрофе.');
        if (player.hp <= 0) return;
      }
    }
    if (controlsActive && keys.Space && Math.abs(driving.speed) > 5.0 && screechCooldown <= 0) {
      screechCooldown = 0.28;
      sound.tireScreech();
    }
    player.pos.set(driving.x, driving.y + 0.001, driving.z);
    player.vel.set(0, 0, 0);
    if (appState === 'playing') sound.engine(driving.engineOn ? driving.speed : null);
    if (driving.engineOn) {
      driving.noiseTimer = (driving.noiseTimer || 0) - dt;
      if (driving.noiseTimer <= 0) {
        zombieMgr.alertNear(player.pos, 10 + Math.abs(driving.speed) * 1.7);
        driving.noiseTimer = 1;
      }
    }
    for (const zombie of [...zombieMgr.zombies]) {
      const p = zombie.group.position;
      if (Math.abs(driving.speed) < 2.0 || zombie.hitFlash > 0 || fleet.touches(p.x, p.y, p.z, 0.34) !== driving) continue;
      const spd = Math.abs(driving.speed);
      const push = new THREE.Vector3(-Math.sin(driving.yaw), 0, -Math.cos(driving.yaw)).multiplyScalar(Math.sign(driving.speed) * Math.min(2.6, 1.1 + spd * 0.14));
      if (!party && !zombie.roomId && !zombie.isBrute && spd >= 2.2) zombie.knockdownTimer = Math.max(zombie.knockdownTimer, 3.2);
      zombieMgr.damageZombie(zombie, Math.round(spd * 7.5), null, push, onZombieKilled);
      fleet.damage(driving, spd > 7 ? 2 : 1);
      driving.speed *= spd > 8 ? 0.84 : 0.72;
    }
  } else {
    sound.engine(null);
  }

  // Update Project Zomboid Vehicle Dashboard HUD
  if (el.vehicleHud) {
    el.vehicleHud.classList.toggle('hidden', !driving || appState !== 'playing');
    if (driving) {
      const kmh = Math.round(Math.abs(driving.speed) * 3.6);
      el.vehSpeed.textContent = String(kmh);
      el.vehGear.textContent = !driving.engineOn ? 'P' : driving.speed < -0.25 ? 'R' : driving.speed > 0.25 ? 'D' : 'N';
      el.vehEngine.textContent = `Двиг [N]: ${driving.engineOn ? 'ВКЛ' : 'ВЫКЛ'}`;
      el.vehEngine.classList.toggle('on', Boolean(driving.engineOn));
      el.vehLights.textContent = `Фары [F]: ${driving.headlights ? 'ВКЛ' : 'ВЫКЛ'}`;
      el.vehLights.classList.toggle('on', Boolean(driving.headlights));
      const fuelPct = Math.round(driving.fuel);
      const condPct = Math.round(driving.condition);
      el.vehFuelFill.style.width = `${fuelPct}%`;
      el.vehFuelVal.textContent = `${fuelPct}%`;
      el.vehCondFill.style.width = `${condPct}%`;
      el.vehCondVal.textContent = `${condPct}%`;
    }
  }

  // 1. Update Day/Night & Lights
  const isNight = updateDayNight(dt);

  // 1b. Anti-stuck safety: if player ever overlaps a closed door block, gently slide them clear!
  const curBx = Math.floor(player.pos.x);
  const curBy = Math.floor(player.pos.y + 0.2);
  const curBz = Math.floor(player.pos.z);
  const footB = world.getBlock(curBx, curBy, curBz);
  if (footB === BLOCK.DOOR_CLOSED || footB === BLOCK.DOOR_TOP_CLOSED) {
    const baseY = footB === BLOCK.DOOR_TOP_CLOSED ? curBy - 1 : curBy;
    let scoreX = 0;
    let scoreZ = 0;
    for (const by of [baseY, baseY + 1]) {
      if (by < 0 || by >= world.sizeY) continue;
      const xb1 = world.getBlock(curBx - 1, by, curBz);
      const xb2 = world.getBlock(curBx + 1, by, curBz);
      const zb1 = world.getBlock(curBx, by, curBz - 1);
      const zb2 = world.getBlock(curBx, by, curBz + 1);
      if (BLOCK_INFO[xb1]?.solid && !BLOCK_INFO[xb1]?.isDoor) scoreX++;
      if (BLOCK_INFO[xb2]?.solid && !BLOCK_INFO[xb2]?.isDoor) scoreX++;
      if (BLOCK_INFO[zb1]?.solid && !BLOCK_INFO[zb1]?.isDoor) scoreZ++;
      if (BLOCK_INFO[zb2]?.solid && !BLOCK_INFO[zb2]?.isDoor) scoreZ++;
    }
    if (scoreX >= scoreZ) {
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
    !isCampSafe(player.pos, world.generatorVersion) &&
    !player.underRoof &&
    !(weather.warmthProtects && (player.nearCampfire || player.nearBurningFurnace));

  const carryWeight = inventory.getTotalWeight();
  const maxCarry = getMaxCarry();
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

  const beforeWalkX = player.pos.x;
  const beforeWalkZ = player.pos.z;
  if (!driving) {
    player.vel.y -= 22 * dt;
    if (inControl && keys.Space && player.onGround && player.stamina >= 6) {
      player.vel.y = 8.3;
      player.onGround = false;
      player.stamina = Math.max(0, player.stamina - 6);
      sound.jump();
    }

    const vehicleAt = (x, y, z) => fleet.touches(x, y, z);
    walkAxis(world, player, 'x', vx * dt, vehicleAt);
    walkAxis(world, player, 'z', vz * dt, vehicleAt);
    const impact = movePlayerVertical(world, player, dt, vehicleAt);
    if (impact > 4) sound.land(footstepSurface(), impact);
    if (impact > 14.2) {
      handlePlayerDamage(Math.round((impact - 12) * 3.5), 'Вы разбились при падении.');
      if (player.hp <= 0) return;
      if (impact > 15.5) {
        pz.inflictLegFracture(showToast);
        if (appState === 'inventory' && activeInvTab === 'health') renderHealthPanel();
      }
    }
  }

  const walkDistance = player.onGround && !driving
    ? Math.hypot(player.pos.x - beforeWalkX, player.pos.z - beforeWalkZ)
    : 0;
  const walking = walkDistance > 0;
  const stride = Math.min(1, walkDistance / (moveSpeed * dt));
  player.bobWeight = THREE.MathUtils.damp(player.bobWeight, stride, 14, dt);
  player.bobPhase = (player.bobPhase + walkDistance * 1.8) % (4 * Math.PI);
  if (!player.crouching) {
    player.stepDist += walkDistance;
    if (player.stepDist >= 2.1) {
      player.stepDist -= 2.1;
      sound.step(footstepSurface(), sprinting);
      zombieMgr.alertNear(player.pos, (sprinting ? 12 : 5) * (1 - pz.getSkillLevel('sneaking') * 0.08));
      wildlifeMgr.alertNear(player.pos, sprinting ? 13 : 5);
    }
  }

  const eyeHeight = player.crouching ? 1.24 : 1.62;
  const bobOffsetY = Math.sin(player.bobPhase) * player.bobWeight * (player.crouching ? 0.015 : 0.032);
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
  eye.copy(camera.position);
  avatar.visible = player.thirdPerson;
  avatar.position.copy(player.pos);
  avatar.rotation.y = player.yaw;
  avatar.scale.y = player.crouching ? .78 : 1;
  if (driving) {
    eye.set(driving.x - .36*Math.cos(driving.yaw),driving.y+1.42,driving.z + .36*Math.sin(driving.yaw));
    camera.position.copy(eye);
    avatar.position.set(eye.x,driving.y+.02,eye.z);
    avatar.rotation.y=driving.yaw;
    avatar.scale.y=.90;
  }
  avatar.pose(walking ? player.bobPhase : 0, Boolean(driving), player.swingT);
  const campSafe = isCampSafe(player.pos, world.generatorVersion);
  campStatus.classList.toggle('hidden', !campSafe);
  if (campSafe) {
    const wallet = ' · ' + inventory.countItem(CAPS) + ' кр.';
    if (campWallet.textContent !== wallet) campWallet.textContent = wallet;
  }
  if (world.generatorVersion >= CAMP_VERSION) {
    if (!party) {
      citySimulation.update(dt, world, [{
        x: player.pos.x, y: player.pos.y, z: player.pos.z, alive: player.hp > 0, driving: Boolean(driving), crouch: player.crouching,
      }], worldStats.day, worldStats.timeOfDay, (from, to) => zombieMgr.hasClearSight(from, to),
      (_target, amount) => handlePlayerDamage(amount, 'Вас одолели бандиты.'),
      zombieMgr.zombies.map((zombie) => zombie.group.position));
    }
    npcScene.update(party ? party.npcs : citySimulation.snapshots(), dt, player.pos);
    const market = party ? party.supply : citySimulation.supply.market();
    if (campSafe && market?.lastDeliveryDay > announcedDelivery) {
      announcedDelivery = market.lastDeliveryDay;
      showToast(market.stock > 0 ? 'Кирилл и Даша принесли консервы. Ищите новую партию у Лиды.' : 'Сегодняшнюю поставку у Лиды уже разобрали.');
    }
    if (appState === 'trade' && trader?.role === 'supply') updateSupplyOffer();
  }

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
  if (!campSafe && weatherExposed && weather.dps > 0) {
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

  if (!campSafe && player.hunger <= 0) {
    player.hp -= 1.8 * dt;
    if (player.hp <= 0) {
      handlePlayerDamage(1, 'Вы погибли от голода.');
      return;
    }
  }
  if (!campSafe && player.thirst <= 0) {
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
  const origin = eye;
  const dir = getCameraDir();
  const blockHit = driving ? null : world.raycast(origin, dir, 5.0);
  const npcTarget = aimAtNpc(origin, dir, 4.5);

  const foliage = blockHit?.blockId === BLOCK.JUNGLE_BUSH || blockHit?.blockId === BLOCK.VINES;
  const interact = foliage ? world.raycast(origin, dir, 5, false, true) : null;
  const usable = interact && BLOCK_INFO[interact.blockId];
  const target = (usable?.isDoor || usable?.isShelf || usable?.isChest || usable?.isBed ||
    usable?.isFurnace || usable?.isWorkbench) ? interact : blockHit;
  if (target) {
    selectionBox.visible = true;
    const bInfo = BLOCK_INFO[target.blockId];
    if (bInfo?.isBed && bInfo.mate && world.getBlock(target.x + bInfo.dx, target.y, target.z + bInfo.dz) === bInfo.mate) {
      selectionBox.scale.set(bInfo.dx ? 2 : 1, 0.62, bInfo.dz ? 2 : 1);
      selectionBox.position.set(target.x + 0.5 + bInfo.dx * 0.5, target.y + 0.31, target.z + 0.5 + bInfo.dz * 0.5);
    } else if (target.blockId === BLOCK.VINES || bInfo?.isWindow) {
      const [x0,y0,z0,x1,y1,z1] = world.propBounds(target.x,target.y,target.z,target.blockId);
      selectionBox.scale.set(x1-x0,y1-y0,z1-z0);
      selectionBox.position.set((x0+x1)/2,(y0+y1)/2,(z0+z1)/2);
    } else {
      selectionBox.scale.set(1, 1, 1);
      selectionBox.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
    }
    const canRepair = bInfo?.repairable && inventory.getSelectedItem()?.canRepair &&
      world.blockDamage.has(world.damageKey(target.x, target.y, target.z));
    if (canRepair) {
      el.targetInfo.textContent = '[ПКМ] Починить укрепление';
      el.targetInfo.classList.remove('hidden');
    } else if (target.blockId === BLOCK.DOOR_CLOSED || target.blockId === BLOCK.DOOR_TOP_CLOSED) {
      el.targetInfo.textContent = '[ПКМ] Открыть дверь';
      el.targetInfo.classList.remove('hidden');
    } else if (target.blockId === BLOCK.DOOR_OPEN || target.blockId === BLOCK.DOOR_TOP_OPEN) {
      el.targetInfo.textContent = '[ПКМ] Закрыть дверь';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo?.isBed) {
      el.targetInfo.textContent = '[ПКМ] Поспать на кровати (восстановит бодрость и HP)';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo?.isShelf) {
      const shelfKey = `${target.x},${target.y},${target.z}`;
      el.targetInfo.textContent = lootedShelves.has(shelfKey) ? '[ПКМ] Открыть стеллаж' : '[ПКМ] Обыскать стеллаж';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo?.isChest) {
      el.targetInfo.textContent = world.chestParts(target.x, target.y, target.z).length === 2 ? '[ПКМ] Двойной сундук' : '[ПКМ] Открыть сундук';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo?.isFurnace) {
      el.targetInfo.textContent = '[ПКМ] Печка (готовка / переплавка металла)';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo?.isWorkbench) {
      el.targetInfo.textContent = '[ПКМ] Верстак (продвинутый крафт)';
      el.targetInfo.classList.remove('hidden');
    } else if (target.blockId === BLOCK.CRATE) {
      el.targetInfo.textContent = '[ЛКМ] Взломать ящик с припасами';
      el.targetInfo.classList.remove('hidden');
    } else if (bInfo) {
      const dmg = world.blockDamage.get(world.damageKey(target.x, target.y, target.z)) || 0;
      const repHint = bInfo.repairable && dmg > 0 ? ' • [ПКМ Молотком — починить]' : '';
      el.targetInfo.textContent = bInfo.name + repHint;
      el.targetInfo.classList.remove('hidden');
    }
  } else {
    selectionBox.visible = false;
    el.targetInfo.classList.add('hidden');
  }

  const held = inventory.getSelectedItem();
  avatar.setHeldItem(held);

  const aimedCar = inControl ? fleet.aimAt(origin, dir) : null;
  const targetInfo = BLOCK_INFO[target?.blockId];
  const isActionable = targetInfo && (targetInfo.isDoor || targetInfo.isBed || targetInfo.isShelf ||
    targetInfo.isChest || targetInfo.isFurnace || targetInfo.isWorkbench || targetInfo.isCrate);
  if (aimedCar) {
    selectionBox.visible = false;
    el.targetInfo.textContent = 'ПКМ — действия с машиной';
    el.targetInfo.classList.remove('hidden');
  } else if (driving) {
    el.targetInfo.classList.add('hidden');
  } else if (!isActionable) {
    const dropHint = dropMgr.getNearestHint(player.pos, inventory, !driving);
    if (dropHint && ITEMS[dropHint.itemId]) {
      const itemName = ITEMS[dropHint.itemId].name;
      el.targetInfo.textContent = dropHint.full
        ? `🎒 Рюкзак полон: ${itemName} ×${dropHint.count}`
        : `[J] Подобрать: ${itemName} ×${dropHint.count}`;
      el.targetInfo.classList.remove('hidden');
    }
  }

  // Smooth ADS Zoom when holding RMB with a firearm (frame-rate independent!)
  const aiming = Boolean(inControl && mouseRightDown && held && held.type === 'gun' && !player.reloading);
  player.aimT += ((aiming ? 1 : 0) - player.aimT) * (1 - Math.exp(-dt * 12));
  const targetFov = 75 - player.aimT * 23;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }

  // Automatic fire for AK-74 rifle while holding LMB
  if (inControl && mouseLeftDown && held && held.type === 'gun' && held.auto) {
    fireGun(held);
  }

  const hostileTarget = !npcTarget && aimAtNpc(origin, dir, 14, true);
  if (npcTarget) {
    const { definition, state } = npcTarget;
    const hint = CAMP_SHOPS[definition.role] ? 'Торговать' : definition.role === 'medic' ? 'Отдохнуть' : 'Поговорить';
    const activity = hint === 'Поговорить' ? ' · ' + state.task : '';
    el.targetInfo.textContent = `${definition.name}${activity} [ПКМ] ${hint}`;
    el.targetInfo.classList.remove('hidden');
  } else if (hostileTarget) {
    el.targetInfo.textContent = `Бандит · ${hostileTarget.state.task}`;
    el.targetInfo.classList.remove('hidden');
  }

  if (!campSafe && inControl && mouseLeftDown && (!held || held.type !== 'gun')) {
    const meleeRange = held?.range || 2.3;
    const zHit = findMeleeTarget(origin, dir, meleeRange);
    if (zHit || aimAtNpc(origin, dir, meleeRange, true) || findWildlifeMeleeTarget(origin, dir, meleeRange)) {
      resetMining();
      tryMeleeAttack(held, zHit);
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

  const watchedFurnace = appState === 'furnace' ? openFurnaceKey : null;
  const furnaceTick = furnaceMgr.tick(dt, watchedFurnace);
  if (furnaceTick.completed > 0) gainSkillXp('cooking', 14 * furnaceTick.completed);
  if (furnaceTick.watchedSlotsChanged) {
    const furnace = furnaceMgr.get(watchedFurnace);
    if (furnaceTick.watchedCompleted) sound.craft();
    renderFurnaceSlots(furnace);
  }
  if (furnaceTick.watchedChanged) updateFurnaceProgressUI();

  // 6. Zero-Stutter Time-Budgeted Infinite World Chunk Streaming + Zombies + 3D Drops + Particles
  const streamBudgetMs = currentFps >= 110 ? 1.6 : 2.6;
  const maxMeshes = currentFps >= 110 ? 1 : 2;
  const fwdX = driving ? -Math.sin(driving.yaw) * Math.sign(driving.speed || 1) : -Math.sin(player.yaw);
  const fwdZ = driving ? -Math.cos(driving.yaw) * Math.sign(driving.speed || 1) : -Math.cos(player.yaw);
  world.updateAround(player.pos.x, player.pos.z, maxMeshes, streamBudgetMs, fwdX, fwdZ);
  const coordsText = `Координаты: X ${Math.floor(player.pos.x)}, Z ${Math.floor(player.pos.z)}`;
  if (coordsText !== _lastHudCoords) {
    _lastHudCoords = coordsText;
    el.hudCoords.textContent = coordsText;
  }
  const villageHint = document.querySelector('#hud-village');
  villageHint.hidden = world.generatorVersion < 6 || world.generatorVersion >= REAL_CITY_VERSION;
  if (!villageHint.hidden) {
    const distance = Math.round(Math.hypot(VILLAGE.x - player.pos.x, VILLAGE.z - player.pos.z));
    villageHint.textContent = distance < 24 ? 'Деревня' : 'Деревня · шоссе на север · ' + distance + ' м';
  }

  const stealthFactor = Math.max(
    0.35,
    1 - pz.getSkillLevel('sneaking') * 0.10 - (pz.getProfession().stealthBonus || 0)
  );
  party?.update(dt, roomPlayerState(moving));
  const nearbyThreats = party ? zombieMgr.zombies.filter(z => z.group.position.distanceTo(player.pos) < 11).length : zombieMgr.update(
    dt,
    player.pos,
    isNight,
    worldStats.day,
    (dmg) => {
      if (fleet.driver) {
        // Inside a vehicle: car armor absorbs zombie hits instead of instant bite through closed doors!
        fleet.damage(fleet.driver, 3);
        sound.mineHit();
        player.screenShake = Math.max(player.screenShake, 0.09);
        if (fleet.driver.condition <= 0) {
          showToast('Двигатель заглох — машина разбита! Выбирайтесь!');
        }
        return;
      }
      handlePlayerDamage(dmg, 'Вас растерзали зомби.', true);
    },
    player.crouching,
    stealthFactor
  );
  if (player.hp <= 0) return;

  wildlifeMgr.update(
    dt,
    player.pos,
    player.crouching,
    driving,
    (dmg) => handlePlayerDamage(dmg, 'Вас забодал дикий кабан.'),
    onAnimalKilled
  );
  if (player.hp <= 0) return;

  // Project Zomboid Sneaking XP when sneaking near zombies!
  if (player.crouching && moving && nearbyThreats > 0) {
    sneakXpTimer += dt;
    if (sneakXpTimer >= 2.0) {
      sneakXpTimer = 0;
      gainSkillXp('sneaking', 10);
    }
  }

  // Update complete Project Zomboid State (6-part wounds, stress, boredom, Helicopter, Power Outage!)
  const viewingHealth = appState === 'inventory' && activeInvTab === 'health';
  const healthState = () => BODY_PARTS.map(({ id }) => {
    const part = pz.body[id];
    return `${part.wound}${part.bandaged}${part.dirty}${part.infected}`;
  }).join('|');
  const previousHealth = viewingHealth ? healthState() : null;
  const pzTick = pz.update(dt, {
    underRoof: player.underRoof,
    nearZombies: nearbyThreats,
    moving,
    weatherExposed,
    day: worldStats.day,
  });
  player.bleeding = pz.hasBleedingWound();
  player.infected = pz.hasInfectedWound();
  if (viewingHealth && healthState() !== previousHealth) renderHealthPanel();

  if (!campSafe && pzTick.woundDps > 0) {
    player.hp -= pzTick.woundDps * dt;
    if (player.hp <= 0) {
      handlePlayerDamage(1, 'Вы истекли кровью (перевязывайте раны в панели [T] или Бинтом!).');
      return;
    }
  }
  if (!campSafe && pzTick.infectionDps + pzTick.sicknessDps > 0) {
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

  updateDrops(dt);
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
    if (viewingHealth) renderHealthSummary();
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
      baseWaypoint,
      fleet,
      wildlifeMgr.animals,
      pz.hasTrait('keen_hearing')
    );
    if (baseWaypoint) {
      const bDist = Math.round(Math.hypot(baseWaypoint.x - player.pos.x, baseWaypoint.z - player.pos.z));
      el.hudBaseDist.textContent = `База [B]: ${bDist}м`;
    }
  }

  // 10. Render 3D World + True 3D Minecraft First-Person ViewModel Pass!
  renderCamera = camera;
  player.thirdPerson = player.cameraMode !== 0;
  avatar.visible = player.thirdPerson;
  if (player.thirdPerson) {
    const aim = getCameraDir();
    const frontView = player.cameraMode === 2;
    let offset;
    if (frontView) {
      // Front-facing face inspection camera (Minecraft F5 3rd mode!)
      offset = aim.clone().multiplyScalar(driving ? 3.8 : 2.35);
      offset.y = driving ? 0.55 : 0.12;
    } else {
      offset = aim.clone().multiplyScalar(driving ? -5.8 : -3.3);
      offset.y += driving ? 1.85 : 0.43;
      if (!driving) offset.addScaledVector(new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw)), 0.72);
    }
    const range = offset.length();
    offset.normalize();
    const wall = world.raycast(eye, offset, range + 0.24, true);
    const distance = wall ? Math.max(0, wall.dist - 0.24) : range;
    if (distance > (driving ? 1.8 : 0.6)) {
      chaseCamera.projectionMatrix.copy(camera.projectionMatrix);
      chaseCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      chaseCamera.position.copy(eye).addScaledVector(offset, distance);
      if (frontView) {
        chaseCamera.lookAt(eye.x, eye.y - (driving ? 0.12 : 0.08), eye.z);
      } else {
        const cover = blockHit || world.raycast(eye, aim, 48, true);
        const zombie = driving ? null : zombieMgr.raycastHit(eye, aim, Math.min(48, cover?.dist ?? 48));
        const focus = driving ? 4.5 : Math.max(0.25, zombie?.dist ?? cover?.dist ?? 24);
        chaseCamera.lookAt(eye.clone().addScaledVector(aim, focus));
      }
      renderCamera = chaseCamera;
    } else {
      avatar.visible = false;
    }
  }
  renderer.render(scene, renderCamera);
  if (!driving && !avatar.visible) viewModel.updateAndRender(renderer, dt, held, {
    bobX: Math.sin(player.bobPhase * 0.5) * player.bobWeight,
    bobY: (1 - Math.cos(player.bobPhase)) * 0.5 * player.bobWeight,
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
  pointerLocked = document.pointerLockElement === renderer.domElement;
  if (!pointerLocked) {
    requestPointerLockSafe();
    return;
  }
  if (fleet.driver) {
    if (e.button === 2) openVehicleMenu(fleet.driver);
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
  if (appState === 'playing' || appState === 'vehicle') e.preventDefault();
});

window.addEventListener('wheel', (e) => {
  if (appState !== 'playing' || !pointerLocked || e.deltaY === 0) return;
  const dir = e.deltaY > 0 ? 1 : -1;
  inventory.selected = (inventory.selected + dir + HOTBAR_SIZE) % HOTBAR_SIZE;
  resetMining();
  updateHotbarUI();
  updateWeaponHUD();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'F5' && appState === 'playing') e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;

  if (e.code === 'Escape') {
    if (appState === 'vehicle' || appState === 'trade' || appState === 'inventory' || appState === 'chest' || appState === 'furnace' || appState === 'workbench' || appState === 'paused') {
      resumePlay();
    } else if (appState === 'settings') {
      setAppState(settingsReturnTo);
    } else if (appState === 'invite') {
      closeInviteMenu();
    } else if (appState === 'charcreate' || appState === 'multiplayer') {
      setAppState('menu');
    } else if (appState === 'playing') {
      setAppState('paused');
    }
    return;
  }

  if (e.code === 'KeyE') {
    if (appState === 'playing') {
      activeInvTab = 'inv';
      setAppState('inventory');
    } else if (appState === 'chest' || appState === 'furnace' || appState === 'workbench') {
      resumePlay();
    } else if (appState === 'inventory') {
      if (activeInvTab === 'inv') resumePlay();
      else setInvTab('inv');
    }
    return;
  }

  if (e.code === 'KeyT') {
    if (appState === 'playing') {
      activeInvTab = 'health';
      setAppState('inventory');
    } else if (appState === 'inventory') {
      if (activeInvTab === 'health') resumePlay();
      else setInvTab('health');
    }
    return;
  }

  if (appState !== 'playing' || !pointerLocked) return;

  if (e.code === 'F5') {
    e.preventDefault();
    player.cameraMode = (player.cameraMode + 1) % 3;
    player.thirdPerson = player.cameraMode !== 0;
    const labels = [
      'Вид от первого лица',
      'Вид от третьего лица (сзади)',
      'Вид от третьего лица (вид на лицо)',
    ];
    showToast(labels[player.cameraMode]);
    return;
  }
  if (e.code === 'KeyU') {
    setPlayerFace(player.face + 1, true);
    return;
  }
  if (e.code === 'Enter') {
    if (fleet.driver) {
      exitVehicle();
    } else {
      const near = fleet.nearest(player.pos);
      if (near) enterVehicle(near);
    }
    return;
  }
  if (e.code === 'KeyK') {
    const car = fleet.driver || fleet.nearest(player.pos);
    if (car && Math.abs(car.speed) < .7) openVehicleStorage(car, fleet.driver ? 'glove' : 'trunk');
    else if (car) showToast('Остановите машину, чтобы открыть вещи.');
    return;
  }
  if (fleet.driver) {
    const car = fleet.driver;
    if (e.code === 'KeyN') {
      const started = fleet.toggleEngine(car);
      if (started) {
        sound.carStart();
        showToast('Двигатель заведён.');
      } else {
        sound.engine(null);
        showToast(car.fuel <= 0 ? 'Бак пуст!' : car.condition <= 0 ? 'Машина разбита!' : 'Двигатель заглушён (тихий режим).');
      }
    } else if (e.code === 'KeyF' && e.shiftKey) {
      toggleFlashlight();
    } else if (e.code === 'KeyF') {
      const on = fleet.toggleHeadlights(car);
      sound.flashlight();
      showToast(on ? 'Фары: ВКЛ' : 'Фары: ВЫКЛ');
    } else if (e.code === 'KeyQ' || e.code === 'KeyX') {
      if (hornCooldown <= 0) {
        hornCooldown = 0.45;
        sound.carHorn();
        zombieMgr.alertNear(player.pos, 58);
        wildlifeMgr.alertNear(player.pos, 52);
        showToast('📯 БИ-БИП! Зомби поблизости услышали сигнал!');
      }
    } else if (e.code === 'KeyZ') {
      if (Math.abs(car.speed) > 0.5) {
        showToast('Остановите машину, чтобы поспать в салоне.');
      } else {
        car.engineOn = false;
        sound.engine(null);
        trySleep();
      }
    } else if (e.code === 'KeyB') {
      baseWaypoint = { x: Math.round(player.pos.x), z: Math.round(player.pos.z) };
      sound.pickup();
      showToast(`Метка базы установлена: X ${baseWaypoint.x}, Z ${baseWaypoint.z}`);
    } else if (e.code === 'KeyM') {
      el.minimapBox.classList.toggle('hidden');
    } else if (e.code === 'KeyH') {
      el.controlsHint.classList.toggle('hidden');
    }
    return;
  }
  if (e.code === 'KeyJ') {
    updateDrops(0,true);
  } else if (e.code === 'KeyR') {
    startReload();
  } else if (e.code === 'KeyQ') {
    dropItem(inventory.selected);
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
    trySleep();
  } else if (e.code === 'KeyB') {
    baseWaypoint = { x: Math.round(player.pos.x), z: Math.round(player.pos.z) };
    sound.pickup();
    showToast(`Метка базы установлена: X ${baseWaypoint.x}, Z ${baseWaypoint.z}`);
  } else if (e.code === 'KeyM') {
    el.minimapBox.classList.toggle('hidden');
  } else if (e.code === 'KeyF') {
    toggleFlashlight();
  } else if (e.code === 'KeyH') {
    el.controlsHint.classList.toggle('hidden');
  } else if (e.code.startsWith('Digit')) {
    const n = parseInt(e.code.replace('Digit', ''), 10);
    if (n >= 1 && n <= HOTBAR_SIZE) {
      if (inventory.selected !== n - 1) resetMining();
      inventory.selected = n - 1;
      updateHotbarUI();
      updateWeaponHUD();
    }
  }
});

window.addEventListener('keyup', (e) => {
  delete keys[e.code];
});
window.addEventListener('blur', clearInput);

// ---------------- MENU BUTTONS ----------------
function relayCredentials() {
  const urls = document.querySelector('#net-turn-url').value.trim();
  const username = document.querySelector('#net-turn-user').value.trim();
  const credential = document.querySelector('#net-turn-key').value;
  settings.turnUrl = urls;
  settings.turnUser = username;
  settings.turnKey = credential;
  saveSettings(settings);
  if (!urls) return null;
  if (!/^turns?:[^\s]+$/i.test(urls)) throw new Error('Адрес ретранслятора должен начинаться с turn: или turns:.');
  return { urls, username, credential };
}

function setOnlineButtonsDisabled(disabled) {
  document.querySelector('#net-create').disabled = disabled;
  document.querySelector('#net-online-join').disabled = disabled;
}

async function connectOnline(create) {
  if (internetLobby || joiningRoom || guestConnection) return;
  const controller = new AbortController();
  internetLobby = controller;
  setOnlineButtonsDisabled(true);
  netStatus.textContent = create ? 'Регистрируем комнату в сети…' : 'Подключаемся к комнате…';
  let host = null;
  try {
    const turn = relayCredentials();
    if (create) {
      host = new EmbeddedHost(multiplayerName());
      embeddedHost = host;
      let lastPeerCount = 1;
      await openInternetRoom(host, turn, controller.signal, (count) => {
        if (embeddedHost !== host || count === lastPeerCount) return;
        const joined = count > lastPeerCount;
        lastPeerCount = count;
        inviteStatus.textContent = count > 1
          ? `Друг подключился! Игроков в комнате: ${count}/6`
          : 'Ожидаем подключения друзей по коду…';
        if (joined) sound.pickup();
      });
      if (controller.signal.aborted) return;
      netStatus.textContent = '';
      inviteStatus.textContent = 'Комната открыта в интернете! Отправьте 8-значный код другу.';
      showInviteMenu();
    } else {
      const code = document.querySelector('#net-short-code').value;
      const { info, transport } = await joinInternetRoom(code, multiplayerName(), turn, controller.signal, (msg) => {
        if (!controller.signal.aborted) netStatus.textContent = msg;
      });
      if (controller.signal.aborted || appState !== 'multiplayer') {
        transport.close();
        return;
      }
      netStatus.textContent = '';
      startRoom(info, transport);
    }
  } catch (error) {
    if (host && embeddedHost === host) {
      host.close();
      embeddedHost = null;
    }
    if (!controller.signal.aborted) netStatus.textContent = error.message;
  } finally {
    if (internetLobby === controller) internetLobby = null;
    setOnlineButtonsDisabled(false);
  }
}

function multiplayerName() {
  return document.querySelector('#net-name').value.trim();
}

function startRoom(info, transport) {
  if (info.version !== CITY_GENERATOR_VERSION) {
    (transport?.request || roomRequest)('leave', { code: info.code, token: info.token }, AbortSignal.timeout(1500))
      .catch(() => {}).finally(() => transport?.close?.());
    throw new Error('Для совместной игры обновите игру на обоих устройствах и создайте комнату заново.');
  }
  startNewGame(selectedProf, Array.from(selectedTraits), { ...info, transport });
}

function setInviteBusy(busy) {
  inviteBusy = busy;
  for (const id of ['host-new', 'host-accept', 'host-play']) document.querySelector('#' + id).disabled = busy;
}

async function createInviteCode() {
  const host = embeddedHost;
  if (!host || inviteBusy) return;
  setInviteBusy(true);
  inviteStatus.textContent = 'Готовим приглашение…';
  hostInviteCode.value = '';
  hostAnswerCode.value = '';
  try {
    const invite = await host.createInvite();
    if (embeddedHost !== host) return;
    hostInviteCode.value = invite;
    inviteStatus.textContent = '';
  } catch (error) {
    if (embeddedHost === host) inviteStatus.textContent = error.message;
  } finally {
    if (embeddedHost === host) setInviteBusy(false);
  }
}

function showInviteMenu() {
  const shortCode = embeddedHost.info.displayCode;
  document.querySelector('#host-online').hidden = !shortCode;
  document.querySelector('#host-local').hidden = Boolean(shortCode);
  document.querySelector('#host-short-code').value = shortCode || '';
  document.querySelector('#host-play').textContent = party ? 'Продолжить игру' : 'Начать игру';
  setAppState('invite');
  if (!shortCode && !hostInviteCode.value && !inviteBusy) createInviteCode();
}

function closeInviteMenu() {
  if (party) {
    setAppState('paused');
  } else {
    embeddedHost?.close();
    embeddedHost = null;
    hostInviteCode.value = '';
    inviteStatus.textContent = '';
    setInviteBusy(false);
    setAppState('multiplayer');
  }
}

async function acceptGuest() {
  const host = embeddedHost;
  if (!host || inviteBusy) return;
  setInviteBusy(true);
  inviteStatus.textContent = 'Подключаем игрока…';
  try {
    await host.accept(hostAnswerCode.value);
    if (embeddedHost !== host) return;
    hostInviteCode.value = '';
    hostAnswerCode.value = '';
    inviteStatus.textContent = 'Игрок подключён. Для следующего игрока создайте новое приглашение.';
  } catch (error) {
    if (embeddedHost !== host) return;
    if (!host.invite) hostInviteCode.value = '';
    inviteStatus.textContent = error.message;
  } finally {
    if (embeddedHost === host) setInviteBusy(false);
  }
}

async function prepareGuest() {
  if (guestConnection || joiningRoom || internetLobby) return;
  const controller = new AbortController();
  guestConnection = controller;
  const prepare = document.querySelector('#net-answer');
  const answerBox = document.querySelector('#net-answer-box');
  const answerCode = document.querySelector('#net-answer-code');
  prepare.disabled = true;
  answerBox.hidden = true;
  netStatus.textContent = 'Готовим ответ…';
  try {
    const connection = await answerInvite(document.querySelector('#net-invite-code').value, controller.signal);
    if (controller.signal.aborted) return;
    answerCode.value = connection.answer;
    answerBox.hidden = false;
    netStatus.textContent = 'Отправьте ответ ведущему и дождитесь подключения.';
    const { info, transport } = await connection.join(multiplayerName());
    if (controller.signal.aborted || appState !== 'multiplayer') {
      transport.close();
      return;
    }
    guestConnection = null;
    answerBox.hidden = true;
    netStatus.textContent = '';
    startRoom(info, transport);
  } catch (error) {
    if (!controller.signal.aborted) {
      controller.abort();
      netStatus.textContent = error.message;
    }
  } finally {
    if (guestConnection === controller) guestConnection = null;
    prepare.disabled = false;
  }
}

function copyRoomCode(input, status) {
  if (!input.value) return;
  input.focus();
  input.select();
  const fallback = () => {
    status.textContent = document.execCommand('copy') ? 'Код скопирован.' : 'Нажмите Ctrl+C, чтобы скопировать код.';
  };
  if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(() => {
    status.textContent = 'Код скопирован.';
  }, fallback);
  else fallback();
}

async function connectRoom(action) {
  if (joiningRoom || guestConnection || internetLobby) return;
  joiningRoom = true;
  const code = document.querySelector('#net-room').value.trim().toUpperCase();
  const name = multiplayerName();
  netStatus.textContent = 'Подключение…';
  try {
    const room = await roomRequest(action, { code, name }, AbortSignal.timeout(8000));
    if (appState !== 'multiplayer') {
      roomRequest('leave', { code: room.code, token: room.token }).catch(() => {});
      return;
    }
    netStatus.textContent = '';
    startRoom(room);
  } catch (error) {
    netStatus.textContent = error.message;
  } finally {
    joiningRoom = false;
  }
}

document.querySelector('#btn-multiplayer').addEventListener('click', () => {
  const isLocalHttp = location.protocol === 'http:' && !location.hostname.endsWith('github.io');
  document.querySelector('#net-server').hidden = !isLocalHttp;
  document.querySelector('#net-answer-box').hidden = true;
  document.querySelector('#net-turn-url').value = settings.turnUrl || '';
  document.querySelector('#net-turn-user').value = settings.turnUser || '';
  document.querySelector('#net-turn-key').value = settings.turnKey || '';
  netStatus.textContent = '';
  setAppState('multiplayer');
});
document.querySelector('#pause-room-code').addEventListener('focus', event => event.target.select());
document.querySelector('#net-back').addEventListener('click', () => setAppState('menu'));
document.querySelector('#net-create').addEventListener('click', () => connectOnline(true));
document.querySelector('#net-online-join').addEventListener('click', () => connectOnline(false));
document.querySelector('#net-short-code').addEventListener('keydown', event => {
  if (event.key === 'Enter') connectOnline(false);
});
document.querySelector('#host-short-copy').addEventListener('click', () => copyRoomCode(document.querySelector('#host-short-code'), inviteStatus));
document.querySelector('#net-lan-create').addEventListener('click', () => {
  if (guestConnection || joiningRoom || internetLobby) return;
  embeddedHost = new EmbeddedHost(multiplayerName());
  hostInviteCode.value = '';
  inviteStatus.textContent = '';
  showInviteMenu();
});
document.querySelector('#net-server-create').addEventListener('click', () => connectRoom('create'));
document.querySelector('#net-answer').addEventListener('click', prepareGuest);
document.querySelector('#net-copy-answer').addEventListener('click', () => copyRoomCode(document.querySelector('#net-answer-code'), netStatus));
document.querySelector('#btn-invite').addEventListener('click', showInviteMenu);
document.querySelector('#host-copy').addEventListener('click', () => copyRoomCode(hostInviteCode, inviteStatus));
document.querySelector('#host-new').addEventListener('click', createInviteCode);
document.querySelector('#host-accept').addEventListener('click', acceptGuest);
document.querySelector('#host-back').addEventListener('click', closeInviteMenu);
document.querySelector('#host-play').addEventListener('click', () => {
  if (party) resumePlay();
  else if (embeddedHost) startRoom(embeddedHost.info, embeddedHost.transport);
});
document.querySelector('#net-join').addEventListener('click', () => connectRoom('join'));
el.btnNewGame.addEventListener('click', () => setAppState('charcreate'));
el.btnCharBack.addEventListener('click', () => setAppState('menu'));
el.btnCharStart.addEventListener('click', () => startNewGame(selectedProf, Array.from(selectedTraits)));
el.tabInv.addEventListener('click', () => setInvTab('inv'));
el.tabHealth.addEventListener('click', () => setInvTab('health'));
el.tabSkills.addEventListener('click', () => setInvTab('skills'));
el.btnContinue.addEventListener('click', () => continueSavedGame());
el.btnExportSave.addEventListener('click', () => {
  const data = loadGameData();
  if (!data) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'DeadBlock-save.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.querySelector('#btn-import-save').addEventListener('click', () => el.saveFileInput.click());
el.saveFileInput.addEventListener('change', async () => {
  const [file] = el.saveFileInput.files;
  el.saveFileInput.value = '';
  if (!file) return;
  try {
    const data = parseSaveGame(await file.text());
    if (!data) {
      showToast('Не удалось прочитать сохранение «Мёртвого Блока».');
      return;
    }
    if (appState !== 'menu') return;
    if (hasSaveGame() && !window.confirm('Заменить текущее сохранение импортированным?')) return;
    if (!saveGameData(data)) {
      showToast('Не удалось записать сохранение.');
      return;
    }
    setAppState('menu');
    showToast('Сохранение импортировано.');
  } catch {
    showToast('Не удалось открыть файл сохранения.');
  }
});
el.btnMainSettings.addEventListener('click', () => {
  settingsReturnTo = 'menu';
  setAppState('settings');
});
el.btnExit.addEventListener('click', () => {
  setAppState('exit');
  window.close();
});
el.btnExitBack.addEventListener('click', () => setAppState('menu'));

document.querySelector('#current-face').addEventListener('change', (event) => {
  setPlayerFace(Number(event.target.value), true);
});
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
if (el.optFpsLimit) {
  el.optFpsLimit.addEventListener('change', () => {
    settings.fpsLimit = parseInt(el.optFpsLimit.value, 10) || 0;
    saveSettings(settings);
    showToast(settings.fpsLimit > 0 ? `Лимит кадров: ${settings.fpsLimit} FPS` : 'Лимит кадров снят (максимум монитора)');
  });
}
if (el.optShowFps) {
  el.optShowFps.addEventListener('change', () => {
    settings.showFps = el.optShowFps.checked;
    saveSettings(settings);
    if (el.hudFps) el.hudFps.classList.toggle('hidden', !settings.showFps);
  });
}

el.btnResume.addEventListener('click', resumePlay);
el.btnSave.addEventListener('click', () => performSave(false));
el.btnPauseSettings.addEventListener('click', () => {
  settingsReturnTo = 'paused';
  setAppState('settings');
});
el.btnToMain.addEventListener('click', () => {
  if (party || performSave(true) ||
      window.confirm('Не удалось сохранить игру. Выйти в главное меню без сохранения?')) {
    setAppState('menu');
  }
});

el.btnCloseInv.addEventListener('click', resumePlay);
el.btnCloseVehicle.addEventListener('click', resumePlay);
document.querySelector('#btn-close-trade').addEventListener('click', resumePlay);
buyDeliveryButton.addEventListener('click', buySupplyDelivery);
el.btnVehicleRepair.addEventListener('click', () => {
  const car = selectedVehicle;
  if (!car || !canRepairFromMenu(car)) return;
  if (Math.abs(car.speed) > 0.65) { showToast('Сначала остановите машину.'); return; }
  if (repairVehicle(car)) renderVehicleActions(car);
});
if (el.btnVehicleRefuel) {
  el.btnVehicleRefuel.addEventListener('click', () => {
    const car = selectedVehicle;
    if (!car) return;
    if (refuelVehicle(car)) renderVehicleActions(car);
  });
}
el.menuVehicle.addEventListener('click', (event) => {
  if (event.target === el.menuVehicle) resumePlay();
});
el.menuVehicle.addEventListener('mousedown', (event) => {
  if (event.button === 2) {
    event.preventDefault();
    resumePlay();
  }
});
if (el.vehicleWheel) {
  el.vehicleWheel.addEventListener('mousemove', (event) => {
    if (event.target.closest('.vehicle-wheel-center')) {
      clearVehicleWheelHover();
      return;
    }
    const direct = event.target.closest('.vehicle-choice');
    if (direct && direct.dataset.sectorIndex !== undefined) {
      setVehicleWheelHover(Number(direct.dataset.sectorIndex));
      return;
    }
    setVehicleWheelHover(vehicleSectorAtPoint(event.clientX, event.clientY));
  });
  el.vehicleWheel.addEventListener('mouseleave', clearVehicleWheelHover);
  el.vehicleWheel.addEventListener('click', (event) => {
    if (event.target.closest('.vehicle-choice') || event.target.closest('.vehicle-wheel-center')) return;
    const sector = vehicleSectorAtPoint(event.clientX, event.clientY);
    if (sector < 0) return;
    const button = el.vehicleActions.querySelector(`.vehicle-choice[data-sector-index="${sector}"]`);
    button?.click();
  });
}
el.menuVehicle.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) return;
  event.preventDefault();
  const buttons = [...el.vehicleActions.querySelectorAll('button')];
  const index = buttons.indexOf(document.activeElement);
  const step = event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 1;
  buttons[(index < 0 ? 0 : (index + step + buttons.length) % buttons.length)].focus();
});
if (el.btnCloseChest) el.btnCloseChest.addEventListener('click', resumePlay);
if (el.btnCloseFurnace) el.btnCloseFurnace.addEventListener('click', resumePlay);
if (el.btnCloseWorkbench) el.btnCloseWorkbench.addEventListener('click', resumePlay);
if (el.furnaceModeAuto) {
  for (const [btn, mode] of [[el.furnaceModeAuto, 'auto'], [el.furnaceModeInput, 'input'], [el.furnaceModeFuel, 'fuel']]) {
    btn.addEventListener('click', () => {
      furnaceInsertMode = mode;
      renderFurnaceModal();
    });
  }
}
function takeFurnaceSlot(slotName) {
  if (!openFurnaceKey) return;
  if (!furnaceMgr.get(openFurnaceKey)?.[slotName]) {
    showToast(slotName === 'output' ? 'В печке пока нет готовых предметов.' : 'Слот пуст.');
    return;
  }
  if (!furnaceMgr.takeSlot(openFurnaceKey, slotName, inventory)) {
    showToast('Рюкзак полон.');
    return;
  }
  sound.pickup();
  updateHotbarUI();
  updateWeaponHUD();
  renderFurnaceModal();
}

for (const [btn, slotName] of [[el.furnaceSlotInput, 'input'], [el.furnaceSlotFuel, 'fuel'], [el.furnaceSlotOutput, 'output']]) {
  btn?.addEventListener('click', () => takeFurnaceSlot(slotName));
}
el.btnFurnaceTakeAll?.addEventListener('click', () => takeFurnaceSlot('output'));
if (el.btnUnequipBag) el.btnUnequipBag.addEventListener('click', unequipPlayerBackpack);
if (el.btnChestTakeAll) {
  el.btnChestTakeAll.addEventListener('click', () => {
    if (!openStorage) return;
    let moved = false;
    for (const slots of openStorage.parts) {
      for (let i = 0; i < slots.length; i++) {
        if (takeFromStorage(slots, i)) moved = true;
      }
    }
    if (moved) storageChanged();
    else showToast('Хранилище пусто или рюкзак полон.');
  });
}
el.btnUseItem.addEventListener('click', () => {
  const slot = inventory.slots[swapSlotIdx];
  const item = slot ? ITEMS[slot.id] : null;
  if (item?.type === 'backpack') {
    equipBackpackFromSlot(swapSlotIdx);
    swapSlotIdx = null;
    renderInventoryModal();
  } else if (useConsumable(swapSlotIdx)) {
    renderInventoryModal();
  }
});
el.btnDropItem.addEventListener('click', () => {
  dropItem(swapSlotIdx);
  renderInventoryModal();
});

el.btnRestart.addEventListener('click', async () => {
  if (!party) { startNewGame(); return; }
  const previous = party;
  previous.close(false);
  el.btnRestart.disabled = true;
  try {
    const { code, token } = previous.info;
    const room = await previous.transport.request('respawn', { code, token }, AbortSignal.timeout(8000));
    if (party !== previous) {
      previous.transport.request('leave', { code, token: room.token }, AbortSignal.timeout(1500))
        .catch(() => {}).finally(() => previous.transport.close?.());
      return;
    }
    startRoom({ ...room, displayCode: previous.info.displayCode }, previous.transport);
  } catch (error) {
    if (party === previous) {
      previous.close(true);
      setAppState('menu');
      showToast(error.message);
    }
  } finally {
    el.btnRestart.disabled = false;
  }
});
el.btnGoMain.addEventListener('click', () => setAppState('menu'));

// ---------------- BOOTSTRAP ----------------
if (window.deadBlockDesktop) document.querySelector('#launcher-download').hidden = true;
world.generate(42019, null, 8, 8);
setAppState('menu');
requestAnimationFrame(tick);
