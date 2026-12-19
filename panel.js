/**
 * Gemini 自动允许助手 - 控制面板（工具栏 Popup 与独立迷你小窗共用）
 */
(function initPanel() {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const isWindowMode = params.get("mode") === "window";

  const popoutBtn = document.getElementById("popoutBtn");
  const statusDot = document.getElementById("statusDot");
  const statusHeading = document.getElementById("statusHeading");
  const statusDesc = document.getElementById("statusDesc");
  const enabledToggle = document.getElementById("enabledToggle");
  const clickCountEl = document.getElementById("clickCount");
  const resetBtn = document.getElementById("resetBtn");
  const overlayToggle = document.getElementById("overlayToggle");
  const logsList = document.getElementById("logsList");
  const logsEmpty = document.getElementById("logsEmpty");

  if (isWindowMode) {
    document.body.classList.add("window-mode");
    popoutBtn.hidden = true;
  }

  function formatTime(timestamp) {
    try {
      const date = new Date(timestamp);
      const hh = String(date.getHours()).padStart(2, "0");
      const mm = String(date.getMinutes()).padStart(2, "0");
      const ss = String(date.getSeconds()).padStart(2, "0");
      return `${hh}:${mm}:${ss}`;
    } catch {
      return "--:--:--";
    }
  }

  function renderLogs(logs) {
    logsList.replaceChildren();
    const items = Array.isArray(logs) ? logs : [];
    logsEmpty.hidden = items.length > 0;

    for (const entry of items) {
      const li = document.createElement("li");
      li.className = "log-item";

      const main = document.createElement("div");
      main.className = "log-main";

      const tool = document.createElement("span");
      tool.className = "log-tool";
      tool.textContent = entry?.toolName || "权限请求";
      tool.title = `${entry?.appName || "Gemini 工具"} · ${entry?.toolName || "权限请求"}`;

      const badge = document.createElement("span");
      badge.className = "log-badge";
      badge.textContent = entry?.buttonText || "允许";

      const time = document.createElement("span");
      time.className = "log-time";
      time.textContent = formatTime(entry?.timestamp);

      main.append(tool, badge);
      li.append(main, time);
      logsList.appendChild(li);
    }
  }

  function renderState(state) {
    const enabled = Boolean(state.enabled);
    const clickCount = Number.isInteger(state.clickCount) ? state.clickCount : 0;
    const showOverlay = typeof state.showOverlay === "boolean" ? state.showOverlay : true;

    enabledToggle.checked = enabled;
    overlayToggle.checked = showOverlay;
    clickCountEl.textContent = String(clickCount);
    resetBtn.disabled = clickCount === 0 && (!Array.isArray(state.recentLogs) || state.recentLogs.length === 0);

    statusDot.classList.toggle("active", enabled);
    statusHeading.textContent = enabled ? "自动点击已开启" : "自动点击已暂停";
    statusDesc.textContent = enabled
      ? "正在监听 gemini.google.com 的权限确认弹窗"
      : "已暂停，弹窗出现时需要手动点击";

    renderLogs(state.recentLogs);
  }

  async function refreshState() {
    try {
      const stored = await chrome.storage.local.get([
        "enabled",
        "clickCount",
        "showOverlay",
        "recentLogs"
      ]);
      renderState({
        enabled: typeof stored.enabled === "boolean" ? stored.enabled : true,
        clickCount: Number.isInteger(stored.clickCount) ? stored.clickCount : 0,
        showOverlay: typeof stored.showOverlay === "boolean" ? stored.showOverlay : true,
        recentLogs: Array.isArray(stored.recentLogs) ? stored.recentLogs : []
      });
    } catch (err) {
      console.error("[Gemini自动允许] 读取状态失败:", err);
    }
  }

  enabledToggle.addEventListener("change", async () => {
    try {
      await chrome.storage.local.set({ enabled: enabledToggle.checked });
    } catch (err) {
      console.error("[Gemini自动允许] 切换开关失败:", err);
    }
  });

  overlayToggle.addEventListener("change", async () => {
    try {
      await chrome.storage.local.set({ showOverlay: overlayToggle.checked });
    } catch (err) {
      console.error("[Gemini自动允许] 切换悬浮胶囊失败:", err);
    }
  });

  resetBtn.addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "RESET_COUNT" });
      if (!res?.ok) {
        await chrome.storage.local.set({ clickCount: 0, recentLogs: [] });
      }
    } catch {
      await chrome.storage.local.set({ clickCount: 0, recentLogs: [] });
    }
  });

  popoutBtn.addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "OPEN_CONTROL_WINDOW" });
      if (res?.ok) {
        window.close();
      }
    } catch (err) {
      console.error("[Gemini自动允许] 打开独立小窗失败:", err);
    }
  });

  chrome.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName === "local") {
      refreshState();
    }
  });

  refreshState();
})();
