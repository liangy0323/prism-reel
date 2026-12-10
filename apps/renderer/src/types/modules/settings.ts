import type { LucideIconName, SettingsSectionId } from './ui';
import type { ModelProviderId, ThemeMode } from '@prism-reel/shared';

/**
 * 设置弹窗左侧导航菜单项定义
 */
export interface SettingsNavItem {
  /**
   * 导航分区标识
   */
  id: SettingsSectionId;

  /**
   * 展示文案
   */
  label: string;

  /**
   * 对应 Lucide 图标名
   */
  icon: LucideIconName;
}

/**
 * 模型编辑表单本地状态
 */
export interface ModelFormState {
  /**
   * 正在编辑的模型记录 ID，新增时为空字符串
   */
  id: string;

  /**
   * 选中的提供商标识
   */
  provider: ModelProviderId;

  /**
   * 模型展示名称
   */
  name: string;

  /**
   * 接口基址
   */
  baseUrl: string;

  /**
   * 远端或本地模型标识符
   */
  modelId: string;

  /**
   * 新输入的明文 API Key
   */
  apiKey: string;

  /**
   * 编辑态下是否清除已有 API Key
   */
  clearApiKey: boolean;

  /**
   * 是否设为默认模型
   */
  isDefault: boolean;
}

/**
 * 颜色模式预览项结构
 */
export interface ThemeModeOption {
  /**
   * 主题模式标识
   */
  value: ThemeMode;

  /**
   * 卡片下方展示标签
   */
  label: string;
}
