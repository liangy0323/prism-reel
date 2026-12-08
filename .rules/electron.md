# Electron 编码规范

## 目录职责划分（`apps/main/src/`）

| 目录      | 职责                 | 判断标准                                       |
| --------- | -------------------- | ---------------------------------------------- |
| `main.ts` | 极简应用入口         | 仅管理单实例锁、生命周期、窗口创建与 IPC 注册  |
| `constants/` | 主进程静态常量    | 窗口尺寸和应用标识等，统一通过 `index.ts` 导出 |
| `core/`   | 有状态的核心服务     | 持有单例或进程句柄（窗口、存储、密钥、FFmpeg） |
| `agent/`  | AI 导演与独立工作进程 | `bridge.ts` 负责懒启动，`worker.ts` 跑在 `UtilityProcess` |
| `ipc/`    | 主进程 ↔ 渲染进程桥接 | `ipcMain.handle` 注册，薄层委托给 `core/` 或 `agent/` |
| `types/`  | 主进程私有类型       | 导演进程端口、存储服务等内部契约，统一通过 `index.ts` 导出 |
| `utils/`  | 环境与路径工具       | 环境判断和开发、打包路径解析，统一通过 `index.ts` 导出 |

---

## 核心原则

1. **`main.ts` 极简**：禁止在 `main.ts` 中直接编写业务 `ipcMain.handle`，所有处理器必须按业务域拆分到 `ipc/modules/*.ts`，并由 `ipc/index.ts` 统一注册。
2. **Preload 纯桥接**：`packages/preload` 仅通过 `contextBridge.exposeInMainWorld('electronAPI', bridge)` 暴露最小安全 API，以及 `MessagePort` 原生透传，不承载任何业务逻辑。
3. **API 按模块分组**：`window.electronAPI` 必须为嵌套对象（`window` / `theme` / `store` / `app` / `file` / `export` / `agent` + 顶层 `on` / `off`），禁止平铺业务方法。
4. **类型与通道在 `shared` 统一声明**：IPC 通道常量与 `IpcBridge` 类型分别集中在 `packages/shared/src/constants/modules/ipc.ts` 和 `packages/shared/src/types/modules/electron.ts`。
5. **进程隔离与资源回收**：
   - AI 导演必须通过 `utilityProcess.fork(getAgentWorkerPath())` 按需懒启动，绝不阻塞主进程或冷启动；
   - FFmpeg 子进程与 `UtilityProcess` 必须在 `before-quit` 时统一销毁，不留僵尸进程。

---

## 编译与打包约定

- `apps/main` 使用 `TypeScript 6.0.3` + `CommonJS` 输出，编译后经 `tsc-alias` 还原 `@/` 路径别名。
- `packages/preload` 用 `tsc` 生成类型声明，用 esbuild 将共享常量与桥接代码打成单个 CommonJS 文件。`electron` 由沙箱运行时提供。
- `electron-builder` 通过 `extraResources` 聚合 `packages/preload/dist` 与 `apps/renderer/dist`；`apps/main/dist/agent/worker.js` 随主进程一并打包。
- 本地二进制工具（如 `ffmpeg-static`）必须配置 `asarUnpack` 并在 `utils/modules/paths.ts` 中处理 `app.asar → app.asar.unpacked` 路径替换。
