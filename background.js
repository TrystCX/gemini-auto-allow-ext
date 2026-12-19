/**
 * Gemini 自动允许助手 - Manifest V3 Service Worker
 * 严格无持久化内存状态：所有业务状态存 chrome.storage.local，窗口 ID 存 chrome.storage.session
 */

const DEFAULT_STATE = {
  enabled: true,
  clickCount: 0,
  showOverlay: true,
  overlayCollapsed: false,
  recentLogs: []
};

const MAX_RECENT_LOGS = 5;
const PANEL_WINDOW_WIDTH = 340;
const PANEL_WINDOW_HEIGHT = 440;

// 仅用于同一 SW 活跃周期内串行化写入，防止多标签页并发点击丢失计数
let storageWriteTail = Promise.resolve();

function enqueueStorageWrite(task) {
  const prev = storageWriteTail;
  const run = (async () => {
    try {
      await prev;
    } catch {
      // 上一次写入失败不影响后续队列执行
    }
    return await task();
  })();
  storageWriteTail = run;
  return run;
}

async function getState() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
  return {
    enabled: typeof stored.enabled === "boolean" ? stored.enabled : DEFAULT_STATE.enabled,
    clickCount: Number.isInteger(stored.clickCount) && stored.clickCount >= 0 ? stored.clickCount : 0,
    showOverlay: typeof stored.showOverlay === "boolean" ? stored.showOverlay : DEFAULT_STATE.showOverlay,
    overlayCollapsed: typeof stored.overlayCollapsed === "boolean" ? stored.overlayCollapsed : DEFAULT_STATE.overlayCollapsed,
    recentLogs: Array.isArray(stored.recentLogs) ? stored.recentLogs.slice(0, MAX_RECENT_LOGS) : []
  };
}

async function ensureDefaults() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
  const patch = {};
  for (const [key, fallback] of Object.entries(DEFAULT_STATE)) {
    if (stored[key] === undefined) {
      patch[key] = fallback;
    }
  }
  if (Object.keys(patch).length > 0) {
    await chrome.storage.local.set(patch);
  }
  return getState();
}

async function syncBadge(stateOverride) {
  try {
    const state = stateOverride || (await getState());
    if (state.enabled) {
      const badgeText = state.clickCount > 999
        ? "999+"
        : state.clickCount > 0
          ? String(state.clickCount)
          : "ON";
      await chrome.action.setBadgeText({ text: badgeText });
      await chrome.action.setBadgeBackgroundColor({ color: "#15803d" });
      await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
    } else {
      await chrome.action.setBadgeText({ text: "OFF" });
      await chrome.action.setBadgeBackgroundColor({ color: "#64748b" });
      await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
    }
  } catch (err) {
    console.warn("[Gemini自动允许] 更新角标失败:", err);
  }
}

async function toggleEnabled() {
  return enqueueStorageWrite(async () => {
    const state = await getState();
    const nextEnabled = !state.enabled;
    await chrome.storage.local.set({ enabled: nextEnabled });
    const updated = { ...state, enabled: nextEnabled };
    await syncBadge(updated);
    return updated;
  });
}

async function recordClick(payload) {
  return enqueueStorageWrite(async () => {
    const state = await getState();
    const nextCount = state.clickCount + 1;
    const entry = {
      timestamp: Date.now(),
      appName: String(payload?.appName || "Gemini 工具").slice(0, 60),
      toolName: String(payload?.toolName || "权限请求").slice(0, 60),
      buttonText: String(payload?.buttonText || "允许").slice(0, 30)
    };
    const nextLogs = [entry, ...state.recentLogs].slice(0, MAX_RECENT_LOGS);
    await chrome.storage.local.set({
      clickCount: nextCount,
      recentLogs: nextLogs
    });
    const updated = { ...state, clickCount: nextCount, recentLogs: nextLogs };
    await syncBadge(updated);
    return updated;
  });
}

async function resetCount() {
  return enqueueStorageWrite(async () => {
    const state = await getState();
    await chrome.storage.local.set({
      clickCount: 0,
      recentLogs: []
    });
    const updated = { ...state, clickCount: 0, recentLogs: [] };
    await syncBadge(updated);
    return updated;
  });
}

async function openOrFocusControlWindow() {
  try {
    const { panelWindowId } = await chrome.storage.session.get("panelWindowId");
    if (typeof panelWindowId === "number") {
      try {
        const existing = await chrome.windows.get(panelWindowId);
        if (existing && typeof existing.id === "number") {
          await chrome.windows.update(existing.id, { focused: true });
          return { ok: true, windowId: existing.id, reused: true };
        }
      } catch {
        // 原窗口已被用户关闭，继续新建
      }
    }

    const created = await chrome.windows.create({
      url: chrome.runtime.getURL("panel.html?mode=window"),
      type: "popup",
      width: PANEL_WINDOW_WIDTH,
      height: PANEL_WINDOW_HEIGHT,
      focused: true
    });

    if (created && typeof created.id === "number") {
      await chrome.storage.session.set({ panelWindowId: created.id });
      return { ok: true, windowId: created.id, reused: false };
    }
    return { ok: false, error: "创建控制小窗失败" };
  } catch (err) {
    console.error("[Gemini自动允许] 打开控制小窗失败:", err);
    return { ok: false, error: err?.message || String(err) };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const state = await ensureDefaults();
    await syncBadge(state);
  } catch (err) {
    console.error("[Gemini自动允许] 初始化失败:", err);
  }
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    const state = await ensureDefaults();
    await syncBadge(state);
  } catch (err) {
    console.error("[Gemini自动允许] 启动同步失败:", err);
  }
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.enabled || changes.clickCount) {
    await syncBadge();
  }
});

chrome.windows.onRemoved.addListener(async (removedWindowId) => {
  try {
    const { panelWindowId } = await chrome.storage.session.get("panelWindowId");
    if (panelWindowId === removedWindowId) {
      await chrome.storage.session.remove("panelWindowId");
    }
  } catch {
    // 忽略关闭清理中的偶发异常
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  try {
    if (command === "toggle-auto-allow") {
      await toggleEnabled();
    } else if (command === "open-control-window") {
      await openOrFocusControlWindow();
    }
  } catch (err) {
    console.error("[Gemini自动允许] 快捷键执行失败:", command, err);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case "GET_STATE": {
          const state = await getState();
          sendResponse({ ok: true, state });
          return;
        }
        case "RECORD_CLICK": {
          const state = await recordClick(message.payload);
          sendResponse({ ok: true, state });
          return;
        }
        case "TOGGLE_ENABLED": {
          const state = await toggleEnabled();
          sendResponse({ ok: true, state });
          return;
        }
        case "RESET_COUNT": {
          const state = await resetCount();
          sendResponse({ ok: true, state });
          return;
        }
        case "OPEN_CONTROL_WINDOW": {
          const result = await openOrFocusControlWindow();
          sendResponse(result);
          return;
        }
        default:
          sendResponse({ ok: false, error: "未知消息类型" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
