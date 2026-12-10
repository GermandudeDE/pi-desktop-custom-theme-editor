(() => {
  "use strict";
  const bridge = window.pluginBridge;
  if (!bridge || typeof bridge.invoke !== "function") return;

  async function invoke(channel, payload) {
    const result = await bridge.invoke(channel, payload);
    if (result && result.ok === false) {
      const error = new Error(result.message || `Theme Creator request failed (${result.code || "ERROR"}).`);
      error.code = result.code;
      throw error;
    }
    return result;
  }

  window.PI_PLUGIN = {
    applyTheme: (theme) => invoke("tc.apply", { theme }),
    saveTheme: (theme) => invoke("tc.save", { theme }),
    removeTheme: (id) => invoke("tc.remove", { id }),
    getState: () => invoke("tc.hello", {}),
  };

  window.addEventListener("DOMContentLoaded", async () => {
    const api = window.ThemeCreator;
    if (!api) return;
    const label = document.getElementById("connectionLabel");
    const status = document.getElementById("connectionStatus");
    if (label) label.textContent = "Connected";
    if (status) status.title = "Connected to PI-Desktop. Apply theme changes the application theme immediately.";

    if (typeof api.onSave === "undefined" || api.onSave === null) {
      api.onSave = async (theme) => {
        try {
          await window.PI_PLUGIN.saveTheme(theme);
        } catch (error) {
          console.error("Theme Creator save failed:", error);
          api.onNotify?.(error.message || "Could not sync this theme to PI-Desktop settings.", "error");
        }
      };
    }

    try {
      const state = await window.PI_PLUGIN.getState();
      let hasLocalLibrary = false;
      try { hasLocalLibrary = Boolean(localStorage.getItem("pi-theme-creator.library.v1")); } catch { /* storage may be unavailable */ }
      if (!hasLocalLibrary && state?.draft && typeof api.setTheme === "function") {
        api.setTheme(state.draft, { silent: true });
      }
    } catch (error) {
      console.warn("Theme Creator could not load host state:", error);
    }
  });
})();
