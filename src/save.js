const SAVE_KEY = 'deadblock_survival_save_v1';
const SETTINGS_KEY = 'deadblock_survival_settings_v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        sensitivity: typeof parsed.sensitivity === 'number' ? parsed.sensitivity : 1.0,
        volume: typeof parsed.volume === 'number' ? parsed.volume : 0.65,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { sensitivity: 1.0, volume: 0.65 };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function hasSaveGame() {
  try {
    return Boolean(localStorage.getItem(SAVE_KEY));
  } catch {
    return false;
  }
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

export function loadGameData() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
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
