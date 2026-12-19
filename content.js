/**
 * Gemini 自动允许助手 - 内容脚本（仅运行在 https://gemini.google.com/*）
 * 职责：监听权限确认卡片并自动点击允许按钮 + 提供页面右下角可收起迷你胶囊（Shadow DOM 隔离）
 */
(function initGeminiAutoAllowContent() {
  "use strict";

  const matcher = globalThis.GeminiAutoAllowMatcher;
  if (!matcher) return;

  const CLICK_SETTLE_DELAY_MS = 150;
  const VERIFY_AFTER_CLICK_MS = 380;
  const FALLBACK_POLL_MS = 1500;
  const MAX_RETRIES_PER_CARD = 2;

  const state = {
    enabled: true,
    clickCount: 0,
    showOverlay: true,
    overlayCollapsed: false
  };

  const processedCards = new WeakSet();
  const pendingTimers = new Map(); // card -> timeoutId
  const retryCounts = new WeakMap();

  let scanRafId = null;
  let overlayRafId = null;
  let flashTimer = null;
  let overlayRefs = null;
  let contextInvalidated = false;

  function isExtensionAlive() {
    if (contextInvalidated) return false;
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      contextInvalidated = true;
      return false;
    }
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function cancelAllPendingClicks() {
    for (const timerId of pendingTimers.values()) {
      clearTimeout(timerId);
    }
    pendingTimers.clear();
  }

  async function reportClickToBackground(meta, buttonText) {
    if (!isExtensionAlive()) return;
    try {
      const res = await chrome.runtime.sendMessage({
        type: "RECORD_CLICK",
        payload: {
          appName: meta.appName,
          toolName: meta.toolName,
          buttonText
        }
      });
      if (res?.ok && res.state) {
        state.clickCount = res.state.clickCount;
        scheduleOverlayRender(true);
        return;
      }
    } catch {
      // 若 SW 偶发休眠唤醒失败，直接回退写入 storage
    }

    try {
      const stored = await chrome.storage.local.get(["clickCount", "recentLogs"]);
      const nextCount = (Number.isInteger(stored.clickCount) ? stored.clickCount : 0) + 1;
      const prevLogs = Array.isArray(stored.recentLogs) ? stored.recentLogs : [];
      const nextLogs = [
        {
          timestamp: Date.now(),
          appName: meta.appName,
          toolName: meta.toolName,
          buttonText
        },
        ...prevLogs
      ].slice(0, 5);
      await chrome.storage.local.set({ clickCount: nextCount, recentLogs: nextLogs });
      state.clickCount = nextCount;
      scheduleOverlayRender(true);
    } catch {
      contextInvalidated = true;
    }
  }

  function processCard(card) {
    if (!state.enabled) return;
    if (!card || !card.isConnected) return;
    if (processedCards.has(card) || pendingTimers.has(card)) return;

    const picked = matcher.pickAllowButton(card);
    if (!picked || !isElementVisible(picked.button)) return;

    const timerId = setTimeout(() => {
      pendingTimers.delete(card);
      if (!state.enabled || !card.isConnected || processedCards.has(card)) return;

      const freshPick = matcher.pickAllowButton(card);
      if (!freshPick || !isElementVisible(freshPick.button)) return;

      const meta = matcher.extractCardMeta(card);
      const targetButton = freshPick.button;

      try {
        targetButton.click();
      } catch (err) {
        console.warn("[Gemini自动允许] 点击按钮失败:", err);
        return;
      }

      const attempts = (retryCounts.get(card) || 0) + 1;
      retryCounts.set(card, attempts);

      // 点击后短暂确认按钮已禁用或卡片已移除，防止死循环与虚报计数
      setTimeout(() => {
        const settled =
          !card.isConnected ||
          !targetButton.isConnected ||
          matcher.isButtonDisabled(targetButton) ||
          !isElementVisible(targetButton);

        if (settled) {
          processedCards.add(card);
          reportClickToBackground(meta, freshPick.rawText || "允许");
        } else if (attempts >= MAX_RETRIES_PER_CARD) {
          processedCards.add(card);
        } else if (state.enabled) {
          scheduleScan();
        }
      }, VERIFY_AFTER_CLICK_MS);
    }, CLICK_SETTLE_DELAY_MS);

    pendingTimers.set(card, timerId);
  }

  function scanNow() {
    scanRafId = null;
    if (!state.enabled || !isExtensionAlive()) return;
    const cards = matcher.findConfirmationCards(document);
    for (const card of cards) {
      processCard(card);
    }
  }

  function scheduleScan() {
    if (!state.enabled || scanRafId !== null) return;
    scanRafId = requestAnimationFrame(scanNow);
  }

  function ensureOverlayMounted() {
    if (overlayRefs || !document.body) return;

    const host = document.createElement("div");
    host.id = "gemini-auto-allow-overlay-host";
    host.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483640;pointer-events:auto;";
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        color-scheme: light dark;
        font-family: "Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif;
      }
      .capsule {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-radius: 999px;
        border: 1px solid light-dark(rgba(15, 23, 42, 0.12), rgba(248, 250, 252, 0.14));
        background: light-dark(rgba(255, 255, 255, 0.94), rgba(24, 28, 36, 0.92));
        color: light-dark(#0f172a, #f1f5f9);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
        backdrop-filter: blur(10px);
        font-size: 12px;
        line-height: 1;
        user-select: none;
        transition: border-color 160ms ease, transform 160ms ease, box-shadow 160ms ease;
      }
      .capsule.flash {
        border-color: #22c55e;
        box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.25), 0 6px 20px rgba(0, 0, 0, 0.18);
        transform: translateY(-1px);
      }
      .capsule.hidden {
        display: none;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
        background: #94a3b8;
      }
      .dot.on {
        background: #22c55e;
        box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.22);
      }
      .label {
        font-weight: 600;
        white-space: nowrap;
      }
      .count {
        font-variant-numeric: tabular-nums;
        padding: 2px 6px;
        border-radius: 999px;
        font-weight: 700;
        background: light-dark(rgba(15, 23, 42, 0.07), rgba(255, 255, 255, 0.1));
      }
      .btn {
        appearance: none;
        border: none;
        border-radius: 999px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        color: light-dark(#0f172a, #f8fafc);
        background: light-dark(rgba(15, 23, 42, 0.08), rgba(255, 255, 255, 0.12));
        transition: background-color 140ms ease;
      }
      .btn:hover {
        background: light-dark(rgba(15, 23, 42, 0.15), rgba(255, 255, 255, 0.2));
      }
      .btn:focus-visible {
        outline: 2px solid #2563eb;
        outline-offset: 2px;
      }
      .btn-icon {
        padding: 4px 6px;
      }
      .capsule.collapsed {
        padding: 6px 9px;
        gap: 6px;
        cursor: pointer;
      }
      .capsule.collapsed .full-only {
        display: none;
      }
    `;

    const capsule = document.createElement("div");
    capsule.className = "capsule";
    capsule.setAttribute("role", "region");
    capsule.setAttribute("aria-label", "Gemini 自动允许助手状态");

    const dot = document.createElement("span");
    dot.className = "dot";

    const label = document.createElement("span");
    label.className = "label full-only";
    label.textContent = "自动允许";

    const count = document.createElement("span");
    count.className = "count";
    count.textContent = "0";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn full-only";
    toggleBtn.textContent = "暂停";
    toggleBtn.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (!isExtensionAlive()) return;
      try {
        await chrome.storage.local.set({ enabled: !state.enabled });
      } catch {
        contextInvalidated = true;
      }
    });

    const popoutBtn = document.createElement("button");
    popoutBtn.type = "button";
    popoutBtn.className = "btn btn-icon full-only";
    popoutBtn.title = "打开独立迷你小窗 (Alt+Shift+P)";
    popoutBtn.setAttribute("aria-label", "打开独立迷你小窗");
    popoutBtn.textContent = "↗";
    popoutBtn.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (!isExtensionAlive()) return;
      try {
        await chrome.runtime.sendMessage({ type: "OPEN_CONTROL_WINDOW" });
      } catch {
        contextInvalidated = true;
      }
    });

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "btn btn-icon full-only";
    collapseBtn.title = "收起悬浮胶囊";
    collapseBtn.setAttribute("aria-label", "收起悬浮胶囊");
    collapseBtn.textContent = "−";
    collapseBtn.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (!isExtensionAlive()) return;
      try {
        await chrome.storage.local.set({ overlayCollapsed: true });
      } catch {
        contextInvalidated = true;
      }
    });

    capsule.addEventListener("click", async () => {
      if (!state.overlayCollapsed || !isExtensionAlive()) return;
      try {
        await chrome.storage.local.set({ overlayCollapsed: false });
      } catch {
        contextInvalidated = true;
      }
    });

    capsule.append(dot, label, count, toggleBtn, popoutBtn, collapseBtn);
    shadow.append(style, capsule);
    document.body.appendChild(host);

    overlayRefs = { host, capsule, dot, label, count, toggleBtn };
  }

  function renderOverlayNow(flash) {
    overlayRafId = null;
    ensureOverlayMounted();
    if (!overlayRefs) return;

    const { capsule, dot, count, toggleBtn } = overlayRefs;
    capsule.classList.toggle("hidden", !state.showOverlay);
    capsule.classList.toggle("collapsed", state.overlayCollapsed);
    capsule.title = state.overlayCollapsed
      ? `Gemini 自动允许：${state.enabled ? "已开启" : "已关闭"}（已点 ${state.clickCount} 次），点击展开`
      : "";

    dot.classList.toggle("on", state.enabled);
    count.textContent = state.overlayCollapsed ? String(state.clickCount) : `${state.clickCount} 次`;
    toggleBtn.textContent = state.enabled ? "关闭" : "开启";
    toggleBtn.setAttribute("aria-pressed", String(state.enabled));

    if (flash) {
      capsule.classList.add("flash");
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        capsule.classList.remove("flash");
      }, 650);
    }
  }

  function scheduleOverlayRender(flash = false) {
    if (overlayRafId !== null && !flash) return;
    if (overlayRafId !== null) cancelAnimationFrame(overlayRafId);
    overlayRafId = requestAnimationFrame(() => renderOverlayNow(flash));
  }

  function applyStatePatch(patch) {
    if (typeof patch.enabled === "boolean") {
      state.enabled = patch.enabled;
      if (!state.enabled) {
        cancelAllPendingClicks();
      } else {
        scheduleScan();
      }
    }
    if (Number.isInteger(patch.clickCount) && patch.clickCount >= 0) {
      state.clickCount = patch.clickCount;
    }
    if (typeof patch.showOverlay === "boolean") {
      state.showOverlay = patch.showOverlay;
    }
    if (typeof patch.overlayCollapsed === "boolean") {
      state.overlayCollapsed = patch.overlayCollapsed;
    }
    scheduleOverlayRender(false);
  }

  async function bootstrap() {
    if (!isExtensionAlive()) return;
    try {
      const stored = await chrome.storage.local.get([
        "enabled",
        "clickCount",
        "showOverlay",
        "overlayCollapsed"
      ]);
      applyStatePatch({
        enabled: typeof stored.enabled === "boolean" ? stored.enabled : true,
        clickCount: Number.isInteger(stored.clickCount) ? stored.clickCount : 0,
        showOverlay: typeof stored.showOverlay === "boolean" ? stored.showOverlay : true,
        overlayCollapsed: typeof stored.overlayCollapsed === "boolean" ? stored.overlayCollapsed : false
      });
    } catch {
      contextInvalidated = true;
      return;
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      const patch = {};
      if (changes.enabled) patch.enabled = changes.enabled.newValue;
      if (changes.clickCount) patch.clickCount = changes.clickCount.newValue;
      if (changes.showOverlay) patch.showOverlay = changes.showOverlay.newValue;
      if (changes.overlayCollapsed) patch.overlayCollapsed = changes.overlayCollapsed.newValue;
      applyStatePatch(patch);
    });

    const observer = new MutationObserver(() => {
      if (state.enabled) {
        scheduleScan();
      }
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "class"]
      });
    }

    setInterval(() => {
      if (!isExtensionAlive()) return;
      if (state.enabled && !document.hidden) {
        scheduleScan();
      }
    }, FALLBACK_POLL_MS);

    scheduleScan();
  }

  bootstrap();
})();
