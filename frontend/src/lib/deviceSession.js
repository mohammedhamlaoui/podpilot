const DEVICE_ID_STORAGE_KEY = "podpilot_device_id";
const DEVICE_LABEL = "PodPilot web upload control";
export const DEVICE_ALREADY_ACTIVE_CODE = "device_already_active";
export const DEVICE_SESSION_REVOKED_CODE = "device_session_revoked";
export const DEVICE_ALREADY_ACTIVE_MESSAGE = "PodPilot is already connected to another browser for upload automation.";
export const DEVICE_SWITCH_MESSAGE = DEVICE_ALREADY_ACTIVE_MESSAGE;
export const DEVICE_SESSION_REVOKED_MESSAGE = "This upload session was disconnected because upload control was switched to another device.";

function fallbackUuid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function getDeviceId() {
  if (typeof window === "undefined") return "";
  const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing && existing.trim()) return existing.trim();
  const next = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : fallbackUuid();
  localStorage.setItem(DEVICE_ID_STORAGE_KEY, next);
  return next;
}

// The local extension reads only this origin's stored device ID. No
// credentials or IDs are placed in page events.
export function notifyDeviceReady() {
  getDeviceId();
  window.dispatchEvent(new Event("podpilot:device-ready"));
}

export function checkLocalDevice() {
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("podpilot:device-checked", done);
      resolve();
    };
    const timer = setTimeout(done, 3000);
    window.addEventListener("podpilot:device-checked", done);
    window.dispatchEvent(new Event("podpilot:check-local-device"));
  });
}

export function devicePayload() {
  return {
    device_id: getDeviceId(),
    device_label: DEVICE_LABEL,
  };
}

export function getDeviceHeaders() {
  const deviceId = getDeviceId();
  return deviceId ? { "X-PodPilot-Device-Id": deviceId } : {};
}

export function parseDeviceError(error) {
  const detail = error?.response?.data?.detail || error?.detail || null;
  const code = detail?.code || error?.code || "";
  const message = detail?.message || error?.message || "";
  return { code, message };
}

export function isDeviceAlreadyActiveError(error) {
  return parseDeviceError(error).code === DEVICE_ALREADY_ACTIVE_CODE;
}

export function isDeviceSessionRevokedError(error) {
  return parseDeviceError(error).code === DEVICE_SESSION_REVOKED_CODE;
}
