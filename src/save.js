const SAVE_KEY = 'deadblock_survival_save_v1';
const SETTINGS_KEY = 'deadblock_survival_settings_v1';

const VALID_FPS_LIMITS = new Set([0, 60, 90, 120, 144, 165, 240]);

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const fpsLimit = VALID_FPS_LIMITS.has(parsed.fpsLimit) ? parsed.fpsLimit : 0;
      return {
        sensitivity: Number.isFinite(parsed.sensitivity) ? Math.max(0.2, Math.min(2.5, parsed.sensitivity)) : 1.0,
        volume: Number.isFinite(parsed.volume) ? Math.max(0, Math.min(1, parsed.volume)) : 0.65,
        fpsLimit,
        showFps: typeof parsed.showFps === 'boolean' ? parsed.showFps : true,
        turnUrl: typeof parsed.turnUrl === 'string' ? parsed.turnUrl : '',
        turnUser: typeof parsed.turnUser === 'string' ? parsed.turnUser : '',
        turnKey: typeof parsed.turnKey === 'string' ? parsed.turnKey : '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { sensitivity: 1.0, volume: 0.65, fpsLimit: 0, showFps: true, turnUrl: '', turnUser: '', turnKey: '' };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function hasSaveGame() {
  return loadGameData() !== null;
}

export function saveGameData(data) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    console.warn('Ошибка сохранения:', e);
    return false;
  }
}

export function parseSaveGame(raw) {
  try {
    const data = JSON.parse(raw);
    const player = data?.player;
    if (!player || typeof player !== 'object' || Array.isArray(player)) return null;
    if (!Number.isSafeInteger(Math.floor(player.x)) || !Number.isSafeInteger(Math.floor(player.z))) return null;
    if (typeof player.x !== 'number' || typeof player.z !== 'number') return null;
    return data;
  } catch {
    return null;
  }
}

export function loadGameData() {
  try {
    return parseSaveGame(localStorage.getItem(SAVE_KEY));
  } catch {
    return null;
  }
}

export function clearSaveGame() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}
