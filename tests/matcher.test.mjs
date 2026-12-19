import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const matcher = require("../matcher.js");

/**
 * 极简 DOM 节点模拟器：用于在不引入外部依赖的前提下，按真实 Gemini DOM 树结构验证匹配器
 */
function createElement(tagName, attrs = {}, children = []) {
  const el = {
    tagName: tagName.toUpperCase(),
    attributes: { ...attrs },
    className: attrs.class || "",
    disabled: Boolean(attrs.disabled),
    children: [],
    parentElement: null,
    get textContent() {
      if (typeof attrs.text === "string") return attrs.text;
      return this.children.map((c) => c.textContent).join("");
    },
    getAttribute(name) {
      if (name === "class") return this.className;
      return Object.prototype.hasOwnProperty.call(this.attributes, name)
        ? String(this.attributes[name])
        : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name) && this.attributes[name] !== false;
    },
    matches(selector) {
      return selector
        .split(",")
        .map((s) => s.trim())
        .some((part) => matchSingleSelector(this, part));
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  };

  for (const child of children) {
    child.parentElement = el;
    el.children.push(child);
  }
  return el;
}

function matchSingleSelector(el, selector) {
  if (selector.includes(" ")) {
    const parts = selector.split(/\s+/).filter(Boolean);
    const tail = parts[parts.length - 1];
    if (!matchSimpleSelector(el, tail)) return false;
    let ancestor = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (ancestor && !matchSimpleSelector(ancestor, parts[i])) {
        ancestor = ancestor.parentElement;
      }
      if (!ancestor) return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  }
  return matchSimpleSelector(el, selector);
}

function matchSimpleSelector(el, sel) {
  let rest = sel;

  const attrMatches = [...rest.matchAll(/\[([^\]=*]+)(\*?=)"([^"]+)"\]/g)];
  rest = rest.replace(/\[[^\]]+\]/g, "");

  const classes = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, "");

  const tag = rest.trim().toLowerCase();
  if (tag && el.tagName.toLowerCase() !== tag) return false;

  const classList = String(el.className || "").split(/\s+/).filter(Boolean);
  for (const cls of classes) {
    if (!classList.includes(cls)) return false;
  }

  for (const [, attr, op, val] of attrMatches) {
    const actual = el.getAttribute(attr);
    if (actual === null) return false;
    if (op === "=" && actual !== val) return false;
    if (op === "*=" && !actual.includes(val)) return false;
  }

  return true;
}

function buildRealGeminiCard({ appName, toolName, buttons }) {
  const gemButtons = buttons.map((b) =>
    createElement(
      "gem-button",
      {
        class: `${b.primary ? "primary-button" : "secondary-button"} gem-button ${b.disabled ? "gem-button-disabled" : ""}`,
        ...(b.disabled ? { "aria-disabled": "true" } : {})
      },
      [
        createElement("button", {
          class: `mdc-button ${b.disabled ? "mat-mdc-button-disabled" : ""}`,
          disabled: Boolean(b.disabled),
          ...(b.disabled ? { "aria-disabled": "true" } : {}),
          text: b.text
        })
      ]
    )
  );

  return createElement("remy-confirmation-card-v2", {}, [
    createElement("gem-banner", { class: "remy-confirmation-card-v2 lm-enabled variant-overlay" }, [
      createElement("div", { "data-test-id": "gem-banner-title-slot" }, [
        createElement("h3", { class: "header-text", text: ` ${appName} ` })
      ]),
      createElement("div", { "data-test-id": "gem-banner-description-slot" }, [
        createElement("div", { class: "body-row" }, [
          createElement("div", { class: "body-text" }, [
            createElement("span", { text: "要允许 Gemini 使用“" }),
            createElement("strong", { text: toolName }),
            createElement("span", { text: "”吗？" })
          ])
        ]),
        createElement("div", { class: "button-group" }, gemButtons)
      ])
    ])
  ]);
}

test("真实中文三按钮卡片：优先选中『始终允许』并提取应用和工具名", () => {
  const card = buildRealGeminiCard({
    appName: "Gemini Local Master Hub",
    toolName: "edit file",
    buttons: [
      { text: "不允许", primary: false, disabled: false },
      { text: "允许一次", primary: false, disabled: false },
      { text: "始终允许", primary: true, disabled: false }
    ]
  });

  const doc = createElement("body", {}, [card]);
  const cards = matcher.findConfirmationCards(doc);
  assert.equal(cards.length, 1, "外层卡片与内部 gem-banner 不应重复计为 2 张");

  const picked = matcher.pickAllowButton(cards[0]);
  assert.ok(picked);
  assert.equal(picked.rawText, "始终允许");
  assert.equal(picked.isPrimary, true);

  const meta = matcher.extractCardMeta(cards[0]);
  assert.deepEqual(meta, {
    appName: "Gemini Local Master Hub",
    toolName: "edit file"
  });
});

test("历史已处理卡片（disabled=true）：必须跳过不点击", () => {
  const card = buildRealGeminiCard({
    appName: "Gemini Local Master Hub",
    toolName: "run shell",
    buttons: [
      { text: "不允许", primary: false, disabled: true },
      { text: "允许一次", primary: false, disabled: true },
      { text: "始终允许", primary: true, disabled: true }
    ]
  });

  assert.equal(matcher.pickAllowButton(card), null);
});

test("英文 UI 卡片：优先匹配 Always allow，无则匹配 Allow once / Allow", () => {
  const cardAlways = buildRealGeminiCard({
    appName: "Gemini Local Master Hub",
    toolName: "write file",
    buttons: [
      { text: "Don’t allow", primary: false, disabled: false },
      { text: "Allow once", primary: false, disabled: false },
      { text: "Always allow", primary: true, disabled: false }
    ]
  });
  assert.equal(matcher.pickAllowButton(cardAlways)?.rawText, "Always allow");

  const cardOnce = buildRealGeminiCard({
    appName: "Gemini Local Master Hub",
    toolName: "run script",
    buttons: [
      { text: "Don't allow", primary: false, disabled: false },
      { text: "Allow once", primary: true, disabled: false }
    ]
  });
  assert.equal(matcher.pickAllowButton(cardOnce)?.rawText, "Allow once");
});

test("安全防护：仅有拒绝或未知按钮时绝不误点", () => {
  const cardDenyOnly = buildRealGeminiCard({
    appName: "Unknown App",
    toolName: "delete everything",
    buttons: [
      { text: "不允许", primary: true, disabled: false },
      { text: "Cancel", primary: false, disabled: false },
      { text: "查看详情", primary: true, disabled: false }
    ]
  });

  assert.equal(matcher.pickAllowButton(cardDenyOnly), null);
});
