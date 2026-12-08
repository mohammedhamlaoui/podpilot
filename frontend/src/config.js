export const CHROME_WEB_STORE_URL = "https://chromewebstore.google.com/detail/haameiaijjompoafhljcadbchlfhejjj?utm_source=item-share-cb";
export const EXTENSION_ID = import.meta.env.VITE_EXTENSION_ID || "aloidebamibhnggbnlhoemnokkllkgdn";

// The published extension and the current unpacked development build have
// different Chrome IDs. Try the configured production ID first, then the
// unpacked build, without sending an upload command to more than one copy.
export const EXTENSION_IDS = [...new Set([
  EXTENSION_ID,
  "haameiaijjompoafhljcadbchlfhejjj",
  "aloidebamibhnggbnlhoemnokkllkgdn",
  "lglmgahflnmgjaiiomkgbmigfbponkki",
  "golbgbfcocibicknnclbolldmebfnckd",
].filter(Boolean))];

let selectedExtensionId = "";

export function sendPodPilotExtensionMessage(message) {
  if (!window.chrome?.runtime?.sendMessage) {
    return Promise.reject(new Error("Extension messaging is unavailable in this browser."));
  }
  const candidates = [...new Set([selectedExtensionId, ...EXTENSION_IDS].filter(Boolean))];
  return new Promise((resolve, reject) => {
    const tryNext = (index) => {
      if (index >= candidates.length) {
        reject(new Error("PodPilot extension is not connected. Reload the extension and this page."));
        return;
      }
      const id = candidates[index];
      try {
        window.chrome.runtime.sendMessage(id, message, (response) => {
          if (window.chrome.runtime.lastError) {
            if (selectedExtensionId === id) selectedExtensionId = "";
            tryNext(index + 1);
            return;
          }
          selectedExtensionId = id;
          resolve(response || { ok: true });
        });
      } catch {
        tryNext(index + 1);
      }
    };
    tryNext(0);
  });
}
