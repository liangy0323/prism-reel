import { safeStorage } from 'electron';

/**
 * 使用操作系统级安全存储加密敏感密钥并返回 Base64 密文
 *
 * 严格遵循安全红线：系统密钥存储不可用时直接拒绝落盘，绝不降级为明文保存。
 *
 * @param plaintext 待加密的明文 API Key
 */
export const encryptSecret = (plaintext: string): string => {
  const normalized = plaintext.trim();
  if (!normalized) {
    return '';
  }

  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统安全密钥存储不可用，为保障安全已拒绝明文保存 API Key。');
  }

  return safeStorage.encryptString(normalized).toString('base64');
};

/**
 * 将本地持久化的 Base64 密文解密为明文，仅供主进程在内存中向 AI 导演下发凭据
 *
 * @param encoded Base64 编码的密文字符串
 */
export const decryptSecret = (encoded: string): string => {
  if (!encoded) {
    return '';
  }

  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统安全密钥存储不可用，无法解密本地 API Key。');
  }

  return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
};

/**
 * 生成供设置页面回显的脱敏掩码，避免在任何界面或日志中暴露完整密钥
 *
 * @param apiKey 原始明文 API Key
 */
export const maskApiKey = (apiKey: string): string => {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return '';
  }

  if (trimmed.length <= 8) {
    return `••••${trimmed.slice(-2)}`;
  }

  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
};
