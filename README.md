# Gemini 自动允许助手（Chrome 扩展）

自动检测并点击 Google Gemini 网页端（`https://gemini.google.com`）弹出的 MCP / 关联应用权限确认按钮（如 `Gemini Local Master Hub` 的「始终允许 / 允许一次」），同时提供实时点击计数、一键开关、快捷键与独立迷你控制小窗。

## 10 秒安装方法（加载到现有 Chrome）

1. 在 Chrome 地址栏输入 `chrome://extensions` 并回车；
2. 打开页面右上角的 **「开发者模式」**；
3. 点击左上角 **「加载已解压的扩展程序」**；
4. 选择本文件夹（或将下载并解压后的扩展文件夹拖入/选中）；
5. 建议点击地址栏右侧拼图图标，将 **「Gemini 自动允许助手」** 固定到工具栏，顺手刷新已打开的 Gemini 页面即可生效。

## 打包分发（ZIP）

- 若需分发给他人或上传到扩展商店，可将 `manifest.json`、`background.js`、`content.js`、`matcher.js`、`panel.html`、`panel.css`、`panel.js` 与 `icons/` 打包为 `.zip`（或从 GitHub Releases 下载对应版本的 `.zip` 包解压后加载）。

## 使用说明

- **实时角标**：开启状态为绿色角标，显示累计自动点击次数（尚未触发时显示 `ON`）；暂停时为灰色 `OFF`。
- **迷你可视化小窗**：点击工具栏图标打开控制面板，点击右上角 **「独立小窗 ↗」** 可弹出独立迷你窗口。
- **页面右下角悬浮胶囊**：在 Gemini 页面右下角实时显示状态与次数，可一键开关或点击 `−` 收起成极小图标。
- **快捷键**（可在 `chrome://extensions/shortcuts` 自定义）：
  - `Alt+Shift+G`：一键开启 / 暂停自动允许
  - `Alt+Shift+P`：快捷弹出 / 聚焦独立迷你控制小窗

## 安全边界

- 最小权限：仅申请 `storage`，内容脚本仅在 `https://gemini.google.com/*` 运行。
- 严格仅匹配 Gemini 权限确认卡片（`remy-confirmation-card-v2` / `remy-confirmation-card`）内的可见且未禁用允许按钮，拒绝类与未知按钮绝不误点。
- 请配合 `gemini-local-master-hub` 的目录白名单与权限档位一起使用，不需要无人值守时随时一键暂停。
