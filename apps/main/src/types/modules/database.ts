import type { ModelProviderId } from '@prism-reel/shared';

/**
 * 主进程 SQLite `ai_models` 表原始行记录结构
 */
export interface ModelProfileRow {
  /**
   * 主键 UUID
   */
  id: string;

  /**
   * 模型展示名称
   */
  name: string;

  /**
   * 提供商标识
   */
  provider: ModelProviderId;

  /**
   * 接口基址
   */
  base_url: string;

  /**
   * 远端或本地模型标识符
   */
  model_id: string;

  /**
   * 经 Electron safeStorage 加密并 Base64 编码的密钥密文
   */
  api_key_encrypted: string;

  /**
   * 面向 UI 展示的脱敏密钥掩码
   */
  api_key_hint: string;

  /**
   * 默认标记（1 为默认模型，0 为普通模型）
   */
  is_default: number;

  /**
   * 创建时间戳（毫秒）
   */
  created_at: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updated_at: number;
}

/**
 * 仅供主进程与 AI 导演工作进程内部使用的解密后模型凭据，严禁经 IPC 传回渲染进程
 */
export interface ResolvedModelCredentials {
  /**
   * 模型配置记录唯一 ID
   */
  id: string;

  /**
   * 模型展示名称
   */
  name: string;

  /**
   * 模型提供商标识
   */
  provider: ModelProviderId;

  /**
   * 接口基址
   */
  baseUrl: string;

  /**
   * 接口侧模型标识符
   */
  modelId: string;

  /**
   * 解密后的明文 API Key（本地 Ollama 可为空字符串）
   */
  apiKey: string;
}

/**
 * 主进程 SQLite `music_projects` 表原始行记录结构
 */
export interface MusicProjectRow {
  /**
   * 主键 UUID
   */
  id: string;

  /**
   * 项目名称
   */
  name: string;

  /**
   * 序列化后的 MusicVisualScene JSON 字符串
   */
  scene_json: string;

  /**
   * 序列化后的 MusicVisualAudioMeta JSON 字符串，未绑定音频时为空字符串
   */
  audio_json: string;

  /**
   * 序列化后的 LyricLine[] JSON 字符串
   */
  lyrics_json: string;

  /**
   * 封面 Data URL（WebGL2 截帧产物）
   */
  cover_data_url: string;

  /**
   * 最近一次选用的模型配置 ID
   */
  last_model_id: string;

  /**
   * 创建时间戳（毫秒）
   */
  created_at: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updated_at: number;
}

/**
 * 主进程 SQLite `music_templates` 表原始行记录结构
 */
export interface MusicTemplateRow {
  /**
   * 主键 UUID
   */
  id: string;

  /**
   * 模板名称
   */
  name: string;

  /**
   * 模板说明文案
   */
  description: string;

  /**
   * 序列化后的 MusicVisualScene JSON 字符串
   */
  scene_json: string;

  /**
   * 是否默认开启 8D 环绕（1 为开启，0 为关闭）
   */
  enable_8d: number;

  /**
   * 模板封面 Data URL
   */
  cover_data_url: string;

  /**
   * 创建时间戳（毫秒）
   */
  created_at: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updated_at: number;
}

/**
 * 主进程 SQLite `music_director_messages` 表原始行记录结构
 */
export interface MusicDirectorMessageRow {
  /**
   * 主键 UUID
   */
  id: string;

  /**
   * 所属项目 ID
   */
  project_id: string;

  /**
   * 角色（user 或 assistant）
   */
  role: 'user' | 'assistant';

  /**
   * 对话文本内容
   */
  content: string;

  /**
   * 可选思考链文本
   */
  reasoning: string;

  /**
   * 版本标签（如 V1 / V2）
   */
  version_label: string;

  /**
   * 版本标题
   */
  version_title: string;

  /**
   * 场景快照 JSON，纯文本回复时为空字符串
   */
  scene_snapshot_json: string;

  /**
   * 当前导演消息的宿主动作执行轨迹
   */
  action_trace_json: string;

  /**
   * 着色器状态标记
   */
  shader_status: string;

  /**
   * 本轮使用的模型展示名
   */
  model_name: string;

  /**
   * 创建时间戳（毫秒）
   */
  created_at: number;
}
