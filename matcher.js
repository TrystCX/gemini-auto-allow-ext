/**
 * Gemini 工具权限确认弹窗匹配引擎（纯逻辑，浏览器内容脚本与 Node 单元测试共用）
 */
(function initMatcher(root) {
  "use strict";

  const CARD_SELECTOR = [
    "remy-confirmation-card-v2",
    "remy-confirmation-card",
    'gem-banner[class*="remy-confirmation-card"]'
  ].join(", ");

  // 严格拒绝黑名单：命中任意一项绝不点击
  const DENY_PATTERNS = [
    /^不允许$/,
    /^不允許$/,
    /^拒绝$/,
    /^拒絕$/,
    /^取消$/,
    /^关闭$/,
    /^關閉$/,
    /^don'?t\s*allow$/,
    /^do\s+not\s+allow$/,
    /^deny$/,
    /^decline$/,
    /^cancel$/,
    /^reject$/,
    /^never$/,
    /^block$/,
    /^stop$/,
    /^dismiss$/,
    /^close$/
  ];

  // 第一优先级：始终允许（减少后续弹窗）
  const ALWAYS_ALLOW_PATTERNS = [
    /^始终允许$/,
    /^始終允許$/,
    /^总是允许$/,
    /^總是允許$/,
    /^始终同意$/,
    /^始終同意$/,
    /^always\s+allow$/,
    /^always\s+approve$/
  ];

  // 第二优先级：单次允许 / 允许
  const SINGLE_ALLOW_PATTERNS = [
    /^允许一次$/,
    /^允許一次$/,
    /^允许$/,
    /^允許$/,
    /^同意$/,
    /^allow\s+once$/,
    /^allow$/,
    /^approve$/
  ];

  function normalizeLabel(raw) {
    return String(raw || "")
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function getButtonLabel(button) {
    if (!button) return "";
    const text = normalizeLabel(button.textContent);
    if (text) return text;
    return normalizeLabel(button.getAttribute?.("aria-label"));
  }

  function isButtonDisabled(button) {
    if (!button) return true;
    if (button.disabled === true) return true;
    if (button.hasAttribute?.("disabled")) return true;
    if (button.getAttribute?.("aria-disabled") === "true") return true;

    const cls = String(button.className || "");
    if (/\b(?:mat-mdc-button-disabled|gem-button-disabled)\b/.test(cls)) {
      return true;
    }

    const gemButton = button.closest?.("gem-button");
    if (gemButton) {
      if (gemButton.getAttribute?.("aria-disabled") === "true") return true;
      if (gemButton.hasAttribute?.("disabled")) return true;
      const hostCls = String(gemButton.className || "");
      if (/\bgem-button-disabled\b/.test(hostCls)) return true;
    }
    return false;
  }

  function isPrimaryGemButton(button) {
    const gemButton = button?.closest?.("gem-button");
    if (!gemButton) return false;
    return /\bprimary-button\b/.test(String(gemButton.className || ""));
  }

  function isDenyLabel(label) {
    if (!label) return true;
    if (DENY_PATTERNS.some((re) => re.test(label))) return true;
    // 额外兜底防误判：同时包含否定词和允许词
    if (/^(?:不|勿|不要|禁止|don'?t|do not|never)\b/.test(label)) return true;
    return false;
  }

  function matchesAny(label, patterns) {
    return patterns.some((re) => re.test(label));
  }

  /**
   * 仅收集顶层确认卡片，避免 remy-confirmation-card-v2 与内部 gem-banner 重复计数
   */
  function findConfirmationCards(doc) {
    if (!doc || typeof doc.querySelectorAll !== "function") return [];
    const nodes = Array.from(doc.querySelectorAll(CARD_SELECTOR));
    return nodes.filter((node) => {
      const parentCard = node.parentElement?.closest?.(CARD_SELECTOR);
      return !parentCard;
    });
  }

  /**
   * 从单张确认卡片中选出最合适的可点击“允许”按钮；若无合法按钮返回 null
   */
  function pickAllowButton(card) {
    if (!card || typeof card.querySelectorAll !== "function") return null;

    const buttons = Array.from(card.querySelectorAll("button"));
    if (buttons.length === 0) return null;

    const alwaysCandidates = [];
    const singleCandidates = [];

    for (const btn of buttons) {
      if (isButtonDisabled(btn)) continue;
      const label = getButtonLabel(btn);
      if (isDenyLabel(label)) continue;

      const entry = {
        button: btn,
        label,
        rawText: String(btn.textContent || btn.getAttribute?.("aria-label") || "").trim(),
        isPrimary: isPrimaryGemButton(btn)
      };

      if (matchesAny(label, ALWAYS_ALLOW_PATTERNS)) {
        alwaysCandidates.push(entry);
      } else if (matchesAny(label, SINGLE_ALLOW_PATTERNS)) {
        singleCandidates.push(entry);
      }
    }

    const pickBest = (list) => {
      if (list.length === 0) return null;
      return list.find((item) => item.isPrimary) || list[0];
    };

    return pickBest(alwaysCandidates) || pickBest(singleCandidates);
  }

  /**
   * 提取确认卡片的应用名与工具名，供控制面板最近记录展示
   */
  function extractCardMeta(card) {
    const titleEl = card?.querySelector?.('[data-test-id="gem-banner-title-slot"], .header-text');
    const appName = String(titleEl?.textContent || "").replace(/\s+/g, " ").trim() || "Gemini 工具";

    const strongEl = card?.querySelector?.(".body-row .body-text strong, [data-test-id=\"gem-banner-description-slot\"] strong");
    let toolName = String(strongEl?.textContent || "").replace(/\s+/g, " ").trim();

    if (!toolName) {
      const descEl = card?.querySelector?.('.body-row .body-text, [data-test-id="gem-banner-description-slot"]');
      const desc = String(descEl?.textContent || "").replace(/\s+/g, " ").trim();
      const quoted = desc.match(/[“"「『]([^”"」』]{1,60})[”"」』]/);
      if (quoted) {
        toolName = quoted[1].trim();
      }
    }

    return {
      appName,
      toolName: toolName || "权限请求"
    };
  }

  const api = {
    CARD_SELECTOR,
    normalizeLabel,
    isButtonDisabled,
    isDenyLabel,
    findConfirmationCards,
    pickAllowButton,
    extractCardMeta
  };

  if (root && typeof root === "object") {
    root.GeminiAutoAllowMatcher = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
