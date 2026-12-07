export const FLASHLIGHT_RUNTIME_SECONDS = 240;
export const FLASHLIGHT_LOW_PERCENT = 15;

export function daylightAtSunHeight(sunHeight) {
  const dawn = Math.max(0, Math.min(1, (sunHeight + 0.035) / 0.17));
  return dawn * dawn * (3 - 2 * dawn);
}

export function savedFlashlightCharge(value) {
  return Number.isFinite(value) ? Math.min(FLASHLIGHT_RUNTIME_SECONDS, Math.max(0, value))
    : FLASHLIGHT_RUNTIME_SECONDS;
}

export function drainFlashlight(player, dt) {
  if (!player.flashlightOn) return false;
  player.flashlightCharge = Math.max(0, player.flashlightCharge - dt);
  if (player.flashlightCharge > 1e-8) return false;
  player.flashlightCharge = 0;
  player.flashlightOn = false;
  return true;
}

export function replaceFlashlightBattery(player, inventory, index) {
  if (player.flashlightCharge >= FLASHLIGHT_RUNTIME_SECONDS || inventory.slots[index]?.id !== 'battery') return false;
  if (!inventory.consumeSlot(index)) return false;
  player.flashlightCharge = FLASHLIGHT_RUNTIME_SECONDS;
  return true;
}
