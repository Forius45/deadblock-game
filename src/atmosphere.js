import * as THREE from 'three';
import { BLOCK, WEATHER } from './constants.js';

export class AtmosphereSystem {
  constructor(scene) {
    this.scene = scene;

    // 1. Iconic crisp flat white Minecraft clouds!
    this.cloudGroup = new THREE.Group();
    this.cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.86,
      fog: true,
    });
    this.clouds = [];
    const cloudGeo = new THREE.BoxGeometry(1, 1.1, 1);
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(cloudGeo, this.cloudMat);
      const sx = 8 + Math.floor(Math.random() * 12);
      const sz = 5 + Math.floor(Math.random() * 8);
      m.scale.set(sx, 1, sz);
      this.clouds.push({
        mesh: m,
        ox: (Math.random() - 0.5) * 150,
        oy: 30 + (i % 2) * 1.2,
        oz: (Math.random() - 0.5) * 150,
        speed: 0.75 + Math.random() * 0.45,
      });
      this.cloudGroup.add(m);
    }
    this.scene.add(this.cloudGroup);

    // 2. Twinkling night starfield
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.42; // upper hemisphere
      const r = 84;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r;
      starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xdfe9ff,
      size: 1.4,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.stars);

    // 3. Atmospheric ash / rain particle field (1 draw call!)
    this.particleCount = 220;
    this.pOffsets = new Float32Array(this.particleCount * 3);
    for (let i = 0; i < this.particleCount; i++) {
      this.pOffsets[i * 3] = (Math.random() - 0.5) * 32;
      this.pOffsets[i * 3 + 1] = Math.random() * 16;
      this.pOffsets[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    this.pGeo = new THREE.BufferGeometry();
    this.pGeo.setAttribute('position', new THREE.BufferAttribute(this.pOffsets, 3));
    this.pMat = new THREE.PointsMaterial({
      color: 0xd6cfc2,
      size: 0.12,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(this.pGeo, this.pMat);
    this.scene.add(this.weatherPoints);

    // Dynamic weather state (calm long sunny stretches, rarer storms!)
    this.setWeather('clear');

    // Reusable scratch colors (zero per-frame GC allocations at 144–360Hz)
    this._cloudDay = new THREE.Color();
    this._cloudNight = new THREE.Color(0x1f2840);
    this._cloudSunset = new THREE.Color(0xff9e66);

    // 4. Bullet tracers
    this.tracers = [];
  }

  getWeather() {
    return WEATHER[this.weatherId] || WEATHER.clear;
  }

  setWeather(id, remaining) {
    this.weatherId = Object.hasOwn(WEATHER, id) ? id : 'clear';
    const clear = this.weatherId === 'clear';
    const baseDuration = clear ? 450 : 50;
    const spread = clear ? 180 : 30;
    this.weatherTimer = Number.isFinite(remaining) ? Math.max(0, remaining) : baseDuration + Math.random() * spread;
  }

  spawnTracer(startPos, endPos) {
    const geom = new THREE.BufferGeometry().setFromPoints([startPos, endPos]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffe07d,
      transparent: true,
      opacity: 0.9,
    });
    const line = new THREE.Line(geom, mat);
    this.scene.add(line);
    this.tracers.push({ line, mat, life: 0.075 });
  }

  advanceWeather(dt, onWeatherChange) {
    this.weatherTimer -= dt;
    if (this.weatherTimer > 0) return;
    const hazards = ['acid_rain', 'rad_storm', 'blizzard'];
    this.setWeather(this.weatherId === 'clear' ? hazards[Math.floor(Math.random() * hazards.length)] : 'clear');
    onWeatherChange(this.getWeather());
  }

  update(dt, playerPos, dayFactor, sunsetFactor, daylight = 1) {
    const wId = this.weatherId;
    const isHazardous = wId !== 'clear';

    // Clouds drift and wrap around player (tinted by active weather!)
    const cloudDayHex =
      wId === 'acid_rain' ? 0x6f8564 :
      wId === 'rad_storm' ? 0x998e54 :
      wId === 'blizzard' ? 0xcad9e8 :
      0xffffff;
    this._cloudDay.setHex(cloudDayHex);
    this.cloudMat.color.copy(this._cloudNight).lerp(this._cloudDay, dayFactor)
      .lerp(this._cloudSunset, sunsetFactor * (isHazardous ? 0.18 : 0.45))
      .multiplyScalar(daylight);

    const cloudWind = wId === 'blizzard' ? 3.2 : wId === 'rad_storm' ? 2.4 : 1.0;
    for (const c of this.clouds) {
      c.ox += c.speed * cloudWind * dt;
      if (c.ox > 75) c.ox -= 150;
      c.mesh.position.set(playerPos.x + c.ox, c.oy, playerPos.z + c.oz);
    }

    // Stars follow player sky dome and fade in at night during clear skies
    this.stars.position.set(playerPos.x, playerPos.y, playerPos.z);
    const starVis = isHazardous ? 0 : Math.max(0, 1 - dayFactor * 2.2);
    this.starMat.opacity = starVis * (0.75 + Math.sin(performance.now() * 0.003) * 0.2);

    // Weather-specific particle visuals!
    const arr = this.pGeo.attributes.position.array;
    let fallSpeed = 0.7;
    let windX = 0.6;
    let windZ = 0.0;

    if (wId === 'acid_rain') {
      this.pMat.color.setHex(0x88f255); // toxic acid rain drops!
      this.pMat.size = 0.18;
      this.pMat.opacity = 0.78;
      fallSpeed = 19.0;
      windX = 2.4;
    } else if (wId === 'rad_storm') {
      this.pMat.color.setHex(0xd4e84a); // glowing fallout spores!
      this.pMat.size = 0.16;
      this.pMat.opacity = 0.72;
      fallSpeed = 3.2;
      windX = 6.5;
      windZ = 2.0;
    } else if (wId === 'blizzard') {
      this.pMat.color.setHex(0xeef6ff); // icy snowstorm flakes!
      this.pMat.size = 0.22;
      this.pMat.opacity = 0.85;
      fallSpeed = 6.5;
      windX = 7.8;
      windZ = 2.5;
    } else {
      this.pMat.color.setHex(0xd8cfc0);
      this.pMat.size = 0.10;
      this.pMat.opacity = 0.35;
    }

    this.pMat.opacity *= isHazardous ? (0.45 + 0.55 * daylight) : daylight;

    const t = performance.now() * 0.001;
    for (let i = 0; i < this.particleCount; i++) {
      const idx = i * 3;
      let ox = arr[idx] + windX * dt;
      let oy = arr[idx + 1] - fallSpeed * dt;
      let oz = arr[idx + 2] + (windZ + Math.sin(t * 2 + i) * (wId === 'blizzard' ? 1.8 : 0.25)) * dt;

      if (oy < -1) oy += 16;
      if (ox > 16) ox -= 32;
      if (ox < -16) ox += 32;
      if (oz > 16) oz -= 32;
      if (oz < -16) oz += 32;

      arr[idx] = ox;
      arr[idx + 1] = oy;
      arr[idx + 2] = oz;
    }
    this.pGeo.attributes.position.needsUpdate = true;
    this.weatherPoints.position.set(playerPos.x, playerPos.y, playerPos.z);

    // Fade out bullet tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.mat.opacity = tr.life / 0.075;
      }
    }
  }
}

// Fast pixel Minimap / Radar Renderer
const MAP_COLORS = {
  [BLOCK.ASPHALT]: '#363940',
  [BLOCK.ASPHALT_LINE]: '#bfa038',
  [BLOCK.PARKING_LINE]: '#b2ae92',
  [BLOCK.WATER]: '#487278',
  [BLOCK.BRICK]: '#8a3d2f',
  [BLOCK.CONCRETE]: '#8b8e8a',
  [BLOCK.PLANKS]: '#9c7548',
  [BLOCK.BARRICADE]: '#b3813d',
  [BLOCK.WOOD_LOG]: '#4e3b29',
  [BLOCK.LEAVES_DEAD]: '#49782f',
  [BLOCK.CRATE]: '#f2c230',
  [BLOCK.CAR_BODY]: '#3c6175',
  [BLOCK.STONE]: '#75787c',
  [BLOCK.METAL]: '#6a7078',
  [BLOCK.TORCH]: '#ffaa33',
  [BLOCK.CAMPFIRE]: '#ff6611',
  [BLOCK.SIDEWALK]: '#8c8d83',
  [BLOCK.CROSSWALK_X]: '#807f73',
  [BLOCK.CROSSWALK_Z]: '#807f73',
  [BLOCK.STREETLIGHT]: '#c4a675',
  [BLOCK.BENCH]: '#947453',
  [BLOCK.DUMPSTER]: '#4b5d4c',
  [BLOCK.CAR_HOOD_X]: '#4a6d78',
  [BLOCK.CAR_CABIN_X]: '#52747c',
  [BLOCK.CAR_TRUNK_X]: '#4a6d78',
  [BLOCK.CAR_HOOD_Z]: '#4a6d78',
  [BLOCK.CAR_CABIN_Z]: '#52747c',
  [BLOCK.CAR_TRUNK_Z]: '#4a6d78',
  [BLOCK.DIRT]: '#7e583a',
  [BLOCK.GRASS_DEAD]: '#549635',
  [BLOCK.MOSSY_CONCRETE]: '#62845a',
  [BLOCK.MOSSY_BRICK]: '#6f5c3a',
  [BLOCK.PLASTER]: '#c2b499',
  [BLOCK.ROOF_SHINGLES]: '#733e32',
  [BLOCK.VINES]: '#4b8e30',
  [BLOCK.JUNGLE_BUSH]: '#59a637',
  [BLOCK.FURNACE]: '#d96b27',
  [BLOCK.WORKBENCH]: '#a67440',
  [BLOCK.CHEST]: '#b57b38',
  [BLOCK.WRECK_SIDE_LOW]: '#58626b',
  [BLOCK.WRECK_SIDE_HIGH]: '#58626b',
  [BLOCK.POLICE_TILE]: '#425b78',
  [BLOCK.HOSPITAL_TILE]: '#d9d8ce',
  [BLOCK.STEEL_BEAM]: '#555d66',
  [BLOCK.FUEL_PUMP]: '#c23a30',
  [BLOCK.GLASS_DARK]: '#366575',
};

export function renderMinimap(ctx, size, world, playerPos, playerYaw, zombies, baseWaypoint, vehicles = null, animals = null, keenHearing = false) {
  const radius = 28; // blocks from center
  const step = 1;
  const scale = size / (radius * 2);

  ctx.fillStyle = '#141210';
  ctx.fillRect(0, 0, size, size);

  const px = Math.floor(playerPos.x);
  const pz = Math.floor(playerPos.z);

  // Terrain pixels (north-up for easy cardinal orientation)
  for (let dz = -radius; dz < radius; dz += step) {
    for (let dx = -radius; dx < radius; dx += step) {
      const b = world.getTopBlockForMap(px + dx, pz + dz);
      ctx.fillStyle = MAP_COLORS[b] || '#5b583a';
      ctx.fillRect(
        Math.floor((dx + radius) * scale),
        Math.floor((dz + radius) * scale),
        Math.ceil(scale),
        Math.ceil(scale)
      );
    }
  }

  // Campfires / torches (warm orange dots)
  for (const lb of world.lightBlocks.values()) {
    const dx = lb.x - playerPos.x;
    const dz = lb.z - playerPos.z;
    if (Math.abs(dx) < radius && Math.abs(dz) < radius) {
      ctx.fillStyle = lb.blockId === BLOCK.CAMPFIRE ? '#ff7711' : '#ffcc44';
      ctx.fillRect((dx + radius) * scale - 2, (dz + radius) * scale - 2, 4, 4);
    }
  }

  // Drivable vehicles (cyan rectangles on radar!)
  if (vehicles && vehicles.live) {
    for (const car of vehicles.live.values()) {
      const dx = car.x - playerPos.x;
      const dz = car.z - playerPos.z;
      if (Math.abs(dx) < radius && Math.abs(dz) < radius) {
        ctx.save();
        ctx.translate((dx + radius) * scale, (dz + radius) * scale);
        ctx.rotate(-car.yaw);
        ctx.fillStyle = car === vehicles.driver ? '#68f2ff' : '#4fb7d6';
        ctx.fillRect(-2.2, -4.2, 4.4, 8.4);
        ctx.restore();
      }
    }
  }

  // Wildlife (soft amber-green dots on radar!)
  if (Array.isArray(animals)) {
    for (const a of animals) {
      const dx = a.group.position.x - playerPos.x;
      const dz = a.group.position.z - playerPos.z;
      if (Math.abs(dx) < radius && Math.abs(dz) < radius) {
        ctx.fillStyle = a.kind === 'boar' ? '#d49a52' : '#9be870';
        ctx.fillRect((dx + radius) * scale - 2, (dz + radius) * scale - 2, 4, 4);
      }
    }
  }

  // Zombies (red dots, larger orange-red for Brute; extended border blips with keenHearing)
  const maxZombieDist = keenHearing ? 44 : radius;
  for (const z of zombies) {
    const dx = z.group.position.x - playerPos.x;
    const dz = z.group.position.z - playerPos.z;
    if (Math.abs(dx) < radius && Math.abs(dz) < radius) {
      ctx.fillStyle = z.isBrute ? '#ff8800' : '#ff2e2e';
      const r = z.isBrute ? 3 : 2;
      ctx.fillRect((dx + radius) * scale - r, (dz + radius) * scale - r, r * 2, r * 2);
    } else if (keenHearing && Math.hypot(dx, dz) <= maxZombieDist) {
      const m = Math.max(Math.abs(dx), Math.abs(dz));
      const c = m > radius - 1.2 ? (radius - 1.2) / m : 1;
      ctx.fillStyle = z.isBrute ? '#ffb347' : '#ff7a7a';
      const r = z.isBrute ? 2.5 : 1.5;
      ctx.fillRect((dx * c + radius) * scale - r, (dz * c + radius) * scale - r, r * 2, r * 2);
    }
  }

  // Base Waypoint (bright green home marker, clamped to edge if far!)
  if (baseWaypoint) {
    let dx = baseWaypoint.x - playerPos.x;
    let dz = baseWaypoint.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > radius - 2) {
      dx = (dx / dist) * (radius - 2);
      dz = (dz / dist) * (radius - 2);
    }
    const bx = (dx + radius) * scale;
    const bz = (dz + radius) * scale;
    ctx.fillStyle = '#142616';
    ctx.fillRect(bx - 4, bz - 4, 8, 8);
    ctx.fillStyle = '#4bff66';
    ctx.fillRect(bx - 3, bz - 3, 6, 6);
  }

  // Player directional arrow at center
  const cx = size / 2;
  const cy = size / 2;
  ctx.save();
  ctx.translate(cx, cy);
  // Forward in world is (-sin(yaw), -cos(yaw)) -> on north-up map (+x right, +z down)
  ctx.rotate(-playerYaw);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(4, 5);
  ctx.lineTo(0, 2);
  ctx.lineTo(-4, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle compass N label
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 10px Consolas, monospace';
  ctx.fillText('С', size / 2 - 3, 10);
}
