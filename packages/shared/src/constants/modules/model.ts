import type { ModelProviderId, ModelProviderPreset } from '../../types/modules/model';

/**
 * 允许写入本地 SQLite 的合法模型提供商列表，供主进程与渲染端共用校验
 */
export const MODEL_PROVIDER_IDS: readonly ModelProviderId[] = [
  'deepseek',
  'qwen',
  'openai',
  'anthropic',
  'ollama',
  'openai-compatible',
] as const;

/**
 * 内置主流模型厂商预设清单，用于设置页一键填充端点与默认模型 ID
 */
export const MODEL_PROVIDER_PRESETS: readonly ModelProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModelId: 'deepseek-chat',
    requiresApiKey: true,
    placeholderApiKey: 'sk-...',
    description: '高性价比中文推理与代码生成，适合脚本与动效参数编排',
  },
  {
    id: 'qwen',
    name: '通义千问 (Qwen)',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModelId: 'qwen-plus',
    requiresApiKey: true,
    placeholderApiKey: 'sk-...',
    description: '阿里云百炼 OpenAI 兼容端点，国内访问稳定',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModelId: 'gpt-4o-mini',
    requiresApiKey: true,
    placeholderApiKey: 'sk-...',
    description: 'OpenAI 官方接口，支持 GPT-4o 系列结构化输出',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModelId: 'claude-sonnet-4-20250514',
    requiresApiKey: true,
    placeholderApiKey: 'sk-ant-...',
    description: 'Anthropic 官方接口，擅长创意视觉描述与复杂指令编排',
  },
  {
    id: 'ollama',
    name: '本地 Ollama',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModelId: 'qwen2.5:14b',
    requiresApiKey: false,
    placeholderApiKey: '本地运行可留空',
    description: '100% 离线本机推理，无需 API Key 即可使用',
  },
  {
    id: 'openai-compatible',
    name: '自定义 OpenAI 兼容',
    defaultBaseUrl: 'https://api.example.com/v1',
    defaultModelId: '',
    requiresApiKey: true,
    placeholderApiKey: '填写服务商提供的密钥',
    description: '对接任意兼容 OpenAI Chat Completions 协议的第三方网关',
  },
] as const;
