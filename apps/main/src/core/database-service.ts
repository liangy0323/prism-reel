import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { app } from 'electron';

/**
 * 应用本地 SQLite 数据库文件名（保存在 Electron userData 目录）
 */
const DATABASE_FILENAME = 'prism-reel.db';

/**
 * 当前数据库 Schema 版本号，后续新增项目表或会话表时在此按序增量迁移
 */
const CURRENT_SCHEMA_VERSION = 3;

let databaseInstance: DatabaseSync | null = null;

/**
 * 解析本地 SQLite 数据库文件绝对路径
 */
export const getDatabasePath = (): string => {
  return join(app.getPath('userData'), DATABASE_FILENAME);
};

/**
 * 读取 SQLite 内置 PRAGMA user_version 整数值
 */
const readUserVersion = (db: DatabaseSync): number => {
  const row = db.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined;
  return typeof row?.user_version === 'number' ? row.user_version : 0;
};

/**
 * 发生跨版本数据库 Schema 迁移前，将既有数据库快照备份至 userData/backups/（最多保留最近 3 份）
 *
 * 备份失败仅记录警告，不阻塞应用正常升级启动。
 */
const backupDatabaseBeforeMigration = (dbPath: string, fromVersion: number): void => {
  if (!existsSync(dbPath)) {
    return;
  }

  try {
    const backupsDir = join(dirname(dbPath), 'backups');
    mkdirSync(backupsDir, { recursive: true });
    const backupFile = join(backupsDir, `${DATABASE_FILENAME}.v${fromVersion}.${Date.now()}.bak`);
    copyFileSync(dbPath, backupFile);

    const existing = readdirSync(backupsDir)
      .filter((name) => name.startsWith(`${DATABASE_FILENAME}.v`) && name.endsWith('.bak'))
      .map((name) => {
        const fullPath = join(backupsDir, name);
        return { fullPath, mtimeMs: statSync(fullPath).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const stale of existing.slice(3)) {
      rmSync(stale.fullPath, { force: true });
    }
  } catch (error) {
    console.warn('[database] Schema 升级前自动备份失败，将继续执行幂等迁移:', error);
  }
};

/**
 * 执行幂等增量 Schema 迁移，确保冷启动与版本升级时表结构一致
 */
const applySchemaMigrations = (db: DatabaseSync, dbPath: string): void => {
  const version = readUserVersion(db);
  if (version > 0 && version < CURRENT_SCHEMA_VERSION) {
    backupDatabaseBeforeMigration(dbPath, version);
  }

  if (version < 1) {
    db.exec(`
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
    `);
    db.exec('PRAGMA user_version = 1');
  }

  if (version < 2) {
    db.exec(`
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

      CREATE INDEX IF NOT EXISTS idx_music_projects_updated
        ON music_projects (updated_at DESC, created_at DESC);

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

      CREATE INDEX IF NOT EXISTS idx_music_templates_updated
        ON music_templates (updated_at DESC, created_at DESC);
    `);
    db.exec('PRAGMA user_version = 2');
  }

  if (version < 3) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS music_director_messages (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        reasoning TEXT NOT NULL DEFAULT '',
        version_label TEXT NOT NULL DEFAULT '',
        version_title TEXT NOT NULL DEFAULT '',
        scene_snapshot_json TEXT NOT NULL DEFAULT '',
        shader_status TEXT NOT NULL DEFAULT 'none',
        model_name TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (project_id) REFERENCES music_projects (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_music_director_project_created
        ON music_director_messages (project_id, created_at ASC);
    `);
    db.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION}`);
  }
};

/**
 * 懒初始化并返回应用级 SQLite 数据库单例（基于 Electron 45 内置 Node 24 node:sqlite）
 */
export const getDatabase = (): DatabaseSync => {
  if (databaseInstance) {
    return databaseInstance;
  }

  const dbPath = getDatabasePath();
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  applySchemaMigrations(db, dbPath);

  databaseInstance = db;
  return db;
};

/**
 * 应用退出前安全关闭 SQLite 连接，确保 WAL 日志落盘且不残留文件句柄
 */
export const closeDatabase = (): void => {
  if (!databaseInstance) {
    return;
  }

  try {
    databaseInstance.close();
  } finally {
    databaseInstance = null;
  }
};
