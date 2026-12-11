import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire, Module } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const electronPath = require.resolve('electron');
const originalElectron = require.cache[electronPath];
let userData;
let database;
let projects;

before(async () => {
  userData = await mkdtemp(join(tmpdir(), 'prism-reel-director-db-'));
  // 只替换 Electron 的目录查询。数据库、迁移、事务和项目服务均走生产实现。
  const electron = new Module(electronPath);
  electron.exports = { app: { getPath: () => userData } };
  require.cache[electronPath] = electron;
  database = require('../../dist/core/database-service.js');
  projects = require('../../dist/core/music-project-service.js');
});

after(async () => {
  database?.closeDatabase();
  if (originalElectron) require.cache[electronPath] = originalElectron;
  else delete require.cache[electronPath];
  if (userData) await rm(userData, { recursive: true, force: true });
});

test('历史消息升级后保留场景和内容，空轨迹兼容 v3', async () => {
  const project = await projects.createMusicProject({ name: '旧项目' });
  projects.appendMusicDirectorMessage({
    projectId: project.id,
    role: 'assistant',
    content: '旧回复',
    versionLabel: 'V1',
    sceneSnapshot: project.scene,
  });
  database
    .getDatabase()
    .exec('ALTER TABLE music_director_messages DROP COLUMN action_trace_json; PRAGMA user_version = 3');
  database.closeDatabase();
  // 旧连接仍开着时最后一次写入只在 WAL 中，升级前的独立备份也须包含这条记录。
  const previousConnection = new DatabaseSync(database.getDatabasePath());
  let message;
  try {
    previousConnection
      .prepare('UPDATE music_director_messages SET content = ? WHERE project_id = ?')
      .run('最后一次旧回复', project.id);
    [message] = projects.listMusicDirectorMessages(project.id);
  } finally {
    previousConnection.close();
  }
  assert.deepEqual(message.sceneSnapshot, project.scene);
  assert.deepEqual(message.actionTrace, []);
  assert.equal(message.content, '最后一次旧回复');
  assert.equal(database.getDatabase().prepare('PRAGMA user_version').get().user_version, 4);
  const backupDir = join(userData, 'backups');
  const backupName = (await readdir(backupDir)).find((name) => name.includes('.v3.'));
  assert.ok(backupName, '升级前保留 v3 数据库快照');
  const backup = new DatabaseSync(join(backupDir, backupName), { readOnly: true });
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get().user_version, 3);
    assert.equal(
      backup.prepare('SELECT content FROM music_director_messages WHERE project_id = ?').get(project.id).content,
      '最后一次旧回复'
    );
  } finally {
    backup.close();
  }
});

test('场景与版本卡一起提交，消息写入失败则整轮回滚', async () => {
  const project = await projects.createMusicProject({ name: '回滚校验' });
  const patch = { scene: { ...project.scene, aspectRatio: '9:16' } };
  const message = {
    projectId: project.id,
    role: 'assistant',
    content: '将画幅切为竖屏',
    actionTrace: [
      { tool: 'update_scene', label: '切换画幅', status: 'applied' },
      { tool: 'search_images', label: '检索图片', status: 'running' },
    ],
  };
  const db = database.getDatabase();
  db.exec(`CREATE TRIGGER reject_message BEFORE INSERT ON music_director_messages
    BEGIN SELECT RAISE(ABORT, '消息写入失败'); END`);
  try {
    assert.throws(() => projects.commitMusicDirectorTurn({ patch, message }), /消息写入失败/);
    assert.deepEqual(projects.getMusicProject(project.id), project);
    assert.deepEqual(projects.listMusicDirectorMessages(project.id), []);
  } finally {
    db.exec('DROP TRIGGER reject_message');
  }
  const saved = projects.commitMusicDirectorTurn({ patch, message });
  assert.equal(saved.project.scene.aspectRatio, '9:16');
  assert.deepEqual(saved.message.sceneSnapshot, saved.project.scene);
  assert.equal(saved.message.versionLabel, 'V1');
  const traceInput = {
    projectId: project.id,
    messageId: saved.message.id,
    actionTrace: [message.actionTrace[0], { ...message.actionTrace[1], status: 'failed', detail: '图库超时' }],
  };
  assert.throws(() => projects.updateMusicDirectorMessageTrace({ ...traceInput, projectId: 'other' }), /找不到/);
  const traced = projects.updateMusicDirectorMessageTrace({ ...traceInput, content: '已切至竖屏，图库超时' });
  assert.equal(traced.id, saved.message.id);
  assert.deepEqual(traced.sceneSnapshot, saved.message.sceneSnapshot);
  assert.deepEqual(traced.actionTrace, traceInput.actionTrace);
  assert.deepEqual(projects.getMusicProject(project.id), saved.project);
  assert.equal(projects.listMusicDirectorMessages(project.id).length, 1);
});

test('纯搜图不建版本，进行中可刷新，重开数据库后以中断结果恢复', async () => {
  const project = await projects.createMusicProject({ name: '搜图' });
  const saved = projects.commitMusicDirectorTurn({
    message: {
      projectId: project.id,
      role: 'assistant',
      content: '正在检索图片',
      actionTrace: [{ tool: 'search_images', label: '检索图片', status: 'running' }],
    },
  });
  assert.equal(saved.message.sceneSnapshot, null);
  assert.equal(saved.message.versionLabel, '');
  assert.equal(projects.listMusicDirectorMessages(project.id)[0].actionTrace[0].status, 'running');
  database.closeDatabase();
  const [restored] = projects.listMusicDirectorMessages(project.id);
  assert.equal(restored.actionTrace[0].status, 'failed');
  assert.match(restored.actionTrace[0].detail, /中断/);
  assert.deepEqual(projects.getMusicProject(project.id), project);
});

test('声场和裁剪可以独立生成版本，重开后只从快照读取对应音源的参数', async () => {
  const project = await projects.createMusicProject({ name: '声场版本' });
  const audio = {
    sourceId: 'track-version-a',
    fileName: 'secret-song.wav',
    localPath: 'test/secret-song.wav',
    durationSec: 68,
    trim: { startSec: 0, endSec: 0, fadeInSec: 2, fadeOutSec: 2 },
    fxPreset: 'off',
  };
  projects.updateMusicProject({ id: project.id, audio });
  const saved = projects.commitMusicDirectorTurn({
    message: { projectId: project.id, role: 'assistant', content: '调整慢放和裁剪' },
    patch: {
      audio: {
        ...audio,
        fxPreset: 'slowed-reverb',
        playbackRate: 0.88,
        trim: { ...audio.trim, startSec: 12, endSec: 42 },
      },
    },
  });
  assert.equal(saved.message.versionLabel, 'V1');
  assert.equal(saved.message.audioSnapshot.audioSourceKey, 'id:track-version-a');
  assert.equal(saved.message.audioSnapshot.audioFx.playbackRate, 0.88);
  assert.equal(saved.message.audioSnapshot.trim.startSec, 12);
  const stored = database
    .getDatabase()
    .prepare('SELECT scene_snapshot_json FROM music_director_messages WHERE id = ?')
    .get(saved.message.id);
  assert.doesNotMatch(stored.scene_snapshot_json, /secret-song|localPath/);
  database.closeDatabase();
  assert.deepEqual(projects.listMusicDirectorMessages(project.id)[0].audioSnapshot, saved.message.audioSnapshot);
  assert.throws(
    () =>
      projects.commitMusicDirectorTurn({
        message: { projectId: project.id, role: 'assistant', content: '旧音轨发生竞态' },
        patch: { audio: { ...audio, sourceId: 'stale-audio' } },
      }),
    /当前音轨已更换/
  );
  assert.equal(projects.listMusicDirectorMessages(project.id).length, 1);
});

test('场景字段仅调整序列化顺序时不会写入新版本', async () => {
  const project = await projects.createMusicProject({ name: '无差异版本' });
  const reordered = Object.fromEntries(Object.entries(project.scene).reverse());
  reordered.palette = Object.fromEntries(Object.entries(project.scene.palette).reverse());
  assert.throws(
    () =>
      projects.commitMusicDirectorTurn({
        message: { projectId: project.id, role: 'assistant', content: '相同场景' },
        patch: { scene: reordered },
      }),
    /未产生版本/
  );
  assert.deepEqual(projects.listMusicDirectorMessages(project.id), []);
  assert.deepEqual(projects.getMusicProject(project.id), project);
});

test('两份专属着色器随项目和版本共用源码池，拒绝第三个键', async () => {
  const project = await projects.createMusicProject({ name: '歌曲专属分镜' });
  const shader = '#version 300 es\nprecision highp float;\nvoid main() {}';
  const scene = {
    ...project.scene,
    storyboard: {
      enabled: true,
      advisor: 'ai-director',
      mode: 'song-custom',
      customShaders: { main: shader, chorus: shader + '\n// 高潮画面', third: shader },
      sections: ['main', 'chorus', 'third'].map((key, index) => ({
        id: key,
        kind: 'verse',
        label: key,
        startSec: index * 4,
        endSec: index * 4 + 4,
        transition: 'crossfade',
        transitionSec: 0.5,
        avgEnergy: 0.7,
        scenePatch: { shaderId: 'custom', customShaderKey: key },
      })),
    },
  };
  projects.commitMusicDirectorTurn({
    message: { projectId: project.id, role: 'assistant', content: '专属分镜' },
    patch: { scene },
  });
  const persisted = projects.getMusicProject(project.id).scene.storyboard;
  assert.deepEqual(Object.keys(persisted.customShaders), ['main', 'chorus']);
  assert.deepEqual(
    persisted.sections.map((section) => section.scenePatch.customShaderKey),
    ['main', 'chorus', undefined]
  );
  assert.deepEqual(projects.listMusicDirectorMessages(project.id)[0].sceneSnapshot.storyboard, persisted);
});

test('3D 舞台、段落机位和模板完整落盘，模型键序变化不产生版本', async () => {
  const project = await projects.createMusicProject({ name: '三维导演版本' });
  const spec = {
    environment: { bgColor: '#171219', envPreset: 'warm-vinyl' },
    camera: { position: [5, 3, 6], fov: 40 },
    nodes: [{ kind: 'box', geometry: { size: [3, 0.4, 2] }, material: { texture: 'walnut-wood' } }],
  };
  const scene = {
    ...project.scene,
    shaderId: 'custom-3d',
    custom3dScene: spec,
    storyboard: {
      mode: 'song-custom-3d',
      enabled: true,
      advisor: 'ai-director',
      sections: [
        {
          id: 'verse',
          kind: 'verse',
          label: '唱针特写',
          startSec: 0,
          endSec: 6,
          avgEnergy: 0.6,
          transition: 'crossfade',
          transitionSec: 0.6,
          scenePatch: { shaderId: 'custom-3d', camera3dPatch: { fov: 28, lightIntensity: 1.2 } },
        },
      ],
    },
  };
  const message = { projectId: project.id, role: 'assistant', content: '木质唱片机', shaderStatus: 'custom-3d-ok' };
  const committed = projects.commitMusicDirectorTurn({ message, patch: { scene } });
  assert.deepEqual(projects.getMusicProject(project.id).scene.custom3dScene, spec);
  const [stored] = projects.listMusicDirectorMessages(project.id);
  assert.equal(stored.shaderStatus, 'custom-3d-ok');
  assert.deepEqual(stored.sceneSnapshot.storyboard, committed.project.scene.storyboard);
  const template = await projects.saveMusicTemplate({ name: '三维模板', scene: committed.project.scene });
  assert.deepEqual(template.scene.custom3dScene, spec);
  const reopened = await projects.createMusicProject({
    name: '基于三维模板',
    scene: template.scene,
    sourceTemplateId: template.id,
  });
  assert.deepEqual(reopened.scene.storyboard, stored.sceneSnapshot.storyboard);
  const reversed = {
    ...scene,
    custom3dScene: { nodes: spec.nodes, camera: spec.camera, environment: spec.environment },
  };
  assert.throws(() => projects.commitMusicDirectorTurn({ message, patch: { scene: reversed } }), /未产生版本/);
});
