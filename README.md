# Gemini 自动允许助手（Chrome 扩展）

自动检测并点击 Google Gemini 网页端（`https://gemini.google.com`）弹出的 MCP / 关联应用权限确认按钮（如 `Gemini Local Master Hub` 的「始终允许 / 允许一次」），同时提供实时点击计数、一键开关、快捷键与独立迷你控制小窗。

## 10 秒安装方法（加载到现有 Chrome）

1. 在 Chrome 地址栏输入 `chrome://extensions` 并回车；
2. 打开页面右上角的 **「开发者模式」**；
3. 点击左上角 **「加载已解压的扩展程序」**；
4. 选择本文件夹（或将下载并解压后的扩展文件夹拖入/选中）；
5. 建议点击地址栏右侧拼图图标，将 **「Gemini 自动允许助手」** 固定到工具栏，顺手刷新已打开的 Gemini 页面即可生效。

## 使用说明

- **实时角标**：开启状态为绿色角标，显示累计自动点击次数（尚未触发时显示 `ON`）；暂停时为灰色 `OFF`。
- **迷你可视化小窗**：点击工具栏图标打开控制面板，点击右上角 **「独立小窗 ↗」** 可弹出独立迷你窗口。
- **页面右下角悬浮胶囊**：在 Gemini 页面右下角实时显示状态与次数，可一键开关或点击 `−` 收起成极小图标。
- **快捷键**（可在 `chrome://extensions/shortcuts` 自定义）：
  - `Alt+Shift+G`：一键开启 / 暂停自动允许
  - `Alt+Shift+P`：快捷弹出 / 聚焦独立迷你控制小窗

## 实现功能

- **权限弹窗自动放行**：针对 `https://gemini.google.com/*` 页面监听权限确认卡片，自动识别并点击可点击的允许按钮，支持中英文按钮文案与主按钮优先策略。
- **状态与次数持久化同步**：通过 `chrome.storage.local` 跨 Popup、独立小窗、页面悬浮胶囊与 Service Worker 实时同步开关状态、累计点击次数及最近 5 条放行记录（应用名、工具名、按钮文案与时间戳）。
- **多形态交互控制**：提供工具栏弹出面板、可复用同套页面的独立迷你弹窗（`panel.html?mode=window`，窗口 ID 存于 `chrome.storage.session`）、页面右下角可收起悬浮胶囊与全局快捷键。
- **计数与日志重置**：支持一键清零累计点击次数与最近放行记录，开关与悬浮胶囊状态变更实时生效。

## 技术细节

- **架构与清单**：采用 **Manifest V3**（`manifest.json`），仅声明 `storage` 权限，内容脚本注入范围严格限定在 `https://gemini.google.com/*`（`run_at: "document_idle"`），搭配 `background.js` Service Worker 与 `matcher.js`、`content.js`、`panel.*`。
- **DOM 匹配与防误点机制（`matcher.js`）**：
  - 仅匹配顶层确认卡片（`remy-confirmation-card-v2`、`remy-confirmation-card` 及 `gem-banner[class*="remy-confirmation-card"]`），过滤嵌套子节点避免重复统计。
  - 先检查 `disabled`、`aria-disabled="true"` 及 `mat-mdc-button-disabled` / `gem-button-disabled` 等禁用态；通过 `DENY_PATTERNS` 与否定前缀兜底拦截拒绝/取消/关闭类按钮，再按“始终允许”优先于“单次允许/允许”的规则挑选目标按钮（同级优先命中 `gem-button.primary-button`）。
- **监听、防抖与状态兜底（`content.js` & `background.js`）**：
  - 结合 `MutationObserver`、`requestAnimationFrame` 合批扫描与 `1500ms` 轮询兜底；点击前设置 `150ms` 稳定延迟，点击后经 `380ms` 校验卡片移除、按钮禁用或不可见后再记账，并用 `WeakSet` / `WeakMap` 限制单卡重试次数（最多 2 次）防止死循环。
  - 页面右下角悬浮胶囊使用 **Shadow DOM** 隔离样式，避免与 Gemini 页面样式互相污染；`background.js` 通过串行写队列保障并发计数不丢，并在 Service Worker 休眠唤醒异常时支持内容脚本回退写入 `chrome.storage.local`。
- **单元测试**：`tests/matcher.test.mjs` 基于 `node:test` 模拟 Gemini 确认卡片 DOM 结构，可直接运行 `node --test` 验证卡片去重、按钮优先级、禁用态跳过与拒绝词防误点。

## 安全边界

- 最小权限：仅申请 `storage`，内容脚本仅在 `https://gemini.google.com/*` 运行。
- 严格仅匹配 Gemini 权限确认卡片（`remy-confirmation-card-v2` / `remy-confirmation-card`）内的可见且未禁用允许按钮，拒绝类与未知按钮绝不误点。
- 请配合 `gemini-local-master-hub` 的目录白名单与权限档位一起使用，不需要无人值守时随时一键暂停。
