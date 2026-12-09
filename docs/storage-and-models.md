# PrismReel 本地数据存储与 AI 模型配置架构

> 本文档说明 PrismReel 桌面端的本地持久化分层方案、`node:sqlite` 数据库设计、BYOK 密钥加密红线，以及设置弹窗与通用创作输入框（`PromptComposer`）的跨进程数据流。

---

## 1. 本地持久化分层策略

PrismReel 坚持 **100% 开源本地优先、零外部数据库、零原生 C++ 编译依赖** 原则，主进程按读写时机与数据结构复杂度将本地持久化分为两层：

| 存储层                       | 文件位置（`app.getPath('userData')`） | 技术实现                                        | 适用场景                                                                                                        |
| ---------------------------- | ------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **轻量首帧配置**             | `config.json`                         | `electron-store`                                | 启动前同步读取的简单偏好（如 `themeMode`，用于冷启动零白屏底色）                                                |
| **结构化业务与模型数据库**   | `prism-reel.db`                       | **Electron 45 内置 Node 24 原生 `node:sqlite`** | AI 模型配置（`ai_models`）、音乐视效项目（`music_projects`）与个人模板（`music_templates`），以及后续会话历史表 |
| **敏感凭据加密（BYOK Key）** | 仅存密文至 `prism-reel.db`            | Electron `safeStorage`（DPAPI / Keychain 等）   | 所有第三方模型 API Key 必须先经系统级安全存储加密后再落库                                                       |

### 为什么选择内置 `node:sqlite`？

- 本仓运行时基线已锁定 **Node.js `24+` & Electron `45+`**（当前 `Electron 45.6.1` 内置 `Node 24.23.0`，原生启用 `node:sqlite` 的 `DatabaseSync`）。
- 相比 `better-sqlite3` 等第三方原生模块，无需 `node-gyp`、`electron-rebuild` 与平台二进制 `asarUnpack`，彻底规避跨平台打包与 ABI 漂移风险。
- 数据库连接由 [database-service.ts](../apps/main/src/core/database-service.ts) 按需懒打开，启用 `WAL` 模式、外键约束与 `5000ms` 忙等待，并在 [main.ts](../apps/main/src/main.ts) 的 `before-quit` 阶段统一安全关闭。

---

## 2. 数据库 Schema 与迁移机制

数据库通过 SQLite 原生 `PRAGMA user_version` 管理增量 Schema 迁移，启动初始化幂等执行。

### `v1`：`ai_models` 表

```sql
CREATE TABLE IF NOT EXISTS ai_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model_id TEXT NOT NULL,
  api_key_encrypted TEXT NOT NULL DEFAULT '',
  api_key_hint TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_models_default_updated
  ON ai_models (is_default DESC, updated_at DESC);
```

核心一致性约定（由 [model-service.ts](../apps/main/src/core/model-service.ts) 在单一事务内保证）：

1. 首次写入第一条模型时自动标记 `is_default = 1`。
2. 切换默认模型时在同一事务内先清零旧默认项再置位新默认项，防止出现多个默认模型。
3. 删除当前默认模型且仍有其余模型时，自动将最近更新的一条提升为新默认模型。
4. 编辑已有模型时，若未填写新 `apiKey` 且未显式勾选清除密钥，保留既有 `api_key_encrypted` 与 `api_key_hint`。

### `v2`：`music_projects` 与 `music_templates` 表

```sql
CREATE TABLE IF NOT EXISTS music_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scene_json TEXT NOT NULL,
  audio_json TEXT NOT NULL DEFAULT '',
  lyrics_json TEXT NOT NULL DEFAULT '[]',
  cover_data_url TEXT NOT NULL DEFAULT '',
  last_model_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS music_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scene_json TEXT NOT NULL,
  enable_8d INTEGER NOT NULL DEFAULT 0,
  cover_data_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

由 [music-project-service.ts](../apps/main/src/core/music-project-service.ts) 对所有写入载荷做边界校验（画幅、着色器标识、色板色值、数值区间与封面体积上限），历史或异常 JSON 读取时安全回退默认值，不阻塞工作台列表加载。

---

## 3. BYOK 密钥安全红线

严格落实 [.rules/security.md](../.rules/security.md)：

1. **绝不明文落盘**：[secret-service.ts](../apps/main/src/core/secret-service.ts) 在写入前检查 `safeStorage.isEncryptionAvailable()`；若当前系统无法提供安全密钥存储，直接拒绝写入并抛出可读提示，绝不降级为明文入库。
2. **绝不回传明文给渲染进程**：跨进程契约 `ModelProfile` 仅包含 `hasApiKey: boolean` 与脱敏掩码 `apiKeyHint`（例如 `sk-••••1a2b`）。渲染端 Pinia Store 仅保存脱敏视图，严禁写入 `localStorage`。
3. **仅主进程按需解密**：[model-service.ts](../apps/main/src/core/model-service.ts) 暴露内部方法 `getDecryptedModelCredentials(id)`，仅供主进程在内存态向 AI 导演 `UtilityProcess` 注入凭据，不对外暴露对应 IPC 通道。

---

## 4. 代码入口与跨进程调用链

```mermaid
flowchart LR
    Settings["SettingsDialog (设置弹窗)"] --> ModelStore["useModelStore (Pinia)"]
    Composer["PromptComposer (通用创作输入框)"] --> ModelStore
    ModelStore --> Preload["window.electronAPI.models (Preload)"]
    Preload --> IPC["apps/main/src/ipc/modules/models.ts"]
    IPC --> Service["model-service.ts (参数校验与事务)"]
    Service --> Secret["secret-service.ts (safeStorage)"]
    Service --> DB["database-service.ts (node:sqlite)"]
```

| 职责                      | 关键文件                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 共享类型、厂商预设与通道  | [model.ts (types)](../packages/shared/src/types/modules/model.ts) · [model.ts (constants)](../packages/shared/src/constants/modules/model.ts) · [ipc.ts](../packages/shared/src/constants/modules/ipc.ts)                                                                                                                           |
| 安全 Preload 桥接         | [packages/preload/src/index.ts](../packages/preload/src/index.ts)                                                                                                                                                                                                                                                                   |
| 主进程 SQLite、加密与服务 | [database-service.ts](../apps/main/src/core/database-service.ts) · [secret-service.ts](../apps/main/src/core/secret-service.ts) · [model-service.ts](../apps/main/src/core/model-service.ts) · [music-project-service.ts](../apps/main/src/core/music-project-service.ts)                                                           |
| 主进程 IPC 注册           | [models.ts (ipc)](../apps/main/src/ipc/modules/models.ts) · [music-visual.ts (ipc)](../apps/main/src/ipc/modules/music-visual.ts) · [ipc/index.ts](../apps/main/src/ipc/index.ts)                                                                                                                                                   |
| 渲染端状态与通用零件      | [models.ts (store)](../apps/renderer/src/stores/modules/models.ts) · [music-visual.ts (store)](../apps/renderer/src/stores/modules/music-visual.ts) · [settings-dialog](../apps/renderer/src/components/business/settings-dialog/index.vue) · [prompt-composer](../apps/renderer/src/components/business/prompt-composer/index.vue) |

> 纯浏览器调试模式（无 `window.electronAPI`）下，`useModelStore` 仅在当前页面会话内存中维护临时副本以便调试界面，刷新即重置，同样不落盘任何密钥。
