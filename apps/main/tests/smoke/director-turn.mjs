/**
 * 在打包工作台中为临时项目导入图片，经真实输入框发起复合导演请求，
 * 再重开项目，验证反思保图、复合声场、分镜独立保存与跨音源恢复。
 *
 * @param {string} imagePath 冒烟临时目录内的合法 PNG
 * @param {string} mockBaseUrl 仅监听本机的模型服务
 * @param {string} _theme 广义冒烟入口选用的主题
 * @param {string} audioPath 冒烟临时目录内实际可解码的 WAV 音轨
 */
export async function inspectDirectorTurn(imagePath, mockBaseUrl, _theme, audioPath) {
  const api = window.electronAPI;
  const waitUntil = async (check, label, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;
    while (!(await check())) {
      if (Date.now() >= deadline) throw new Error(label);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  await api.models.save({
    provider: 'deepseek',
    name: '本机导演测试',
    baseUrl: mockBaseUrl,
    modelId: 'director-smoke',
    apiKey: 'sk-prismreel-local-fixture',
    isDefault: true,
  });
  const project = await api.musicVisual.createProject({ name: '原图导演冒烟' });
  const original = await api.musicVisual.importImageAsset({ projectId: project.id, sourcePath: imagePath });
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 270;
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#101228';
  paint.fillRect(0, 0, 480, 270);
  paint.fillStyle = '#fff8da';
  paint.fillRect(160, 154, 160, 116);
  // 左上棋盘块在低分辨率采样后仍保持边缘对比，整块位于默认竖屏裁切框之外。
  paint.fillStyle = '#ffeecc';
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 7; col++) {
      if ((row + col) % 2 === 0) paint.fillRect(18 + col * 17, 16 + row * 12, 17, 12);
    }
  }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const asset = await api.musicVisual.importImageAsset({
    projectId: project.id,
    fileName: 'portrait-observation.png',
    bytes: new Uint8Array(await blob.arrayBuffer()),
  });
  const audio = {
    sourceId: 'initial-wav',
    fileName: 'ocean-echo.wav',
    localPath: audioPath,
    trackTitle: '回声',
    artist: '',
    durationSec: 18,
    trim: { startSec: 0, endSec: 0, fadeInSec: 2, fadeOutSec: 2 },
    enable8D: false,
    panSpeedHz: 0.16,
    reverbMix: 0.28,
    fxPreset: 'off',
    fxIntensity: 0.7,
    playbackRate: 1,
  };
  const prepared = await api.musicVisual.updateProject({
    id: project.id,
    audio,
    scene: { ...project.scene, shaderId: 'image-backdrop', aspectRatio: '16:9', backgroundImage: asset },
  });
  if (prepared.scene.backgroundImage?.assetId !== asset.assetId) throw new Error('初始项目未引用测试原图。');

  const enterRecentProject = async () => {
    await waitUntil(() => document.querySelector('.music-start'), '音乐项目列表未出现。');
    [...document.querySelectorAll('.music-start__tab')].find((el) => el.textContent.includes('最近项目'))?.click();
    await waitUntil(
      () => document.querySelector('.music-start__grid--projects .music-start__tile-trigger'),
      '测试项目未出现在列表。'
    );
    document.querySelector('.music-start__grid--projects .music-start__tile-trigger').click();
    await waitUntil(() => document.querySelector('.music-studio__ratio-switch'), '测试项目未打开。');
    document.querySelector('.music-studio__director-expand-btn')?.click();
    await waitUntil(() => document.querySelector('.director-panel__composer textarea'), '导演输入框未出现。');
  };
  location.hash = '#/music-visual';
  await enterRecentProject();
  const submit = async (prompt) => {
    const input = document.querySelector('.director-panel__composer textarea');
    input.value = prompt;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const send = document.querySelector('.director-panel__composer .prompt-composer__action--submit');
    await waitUntil(() => send && !send.disabled, '复合指令无法发送。');
    send.click();
  };
  await waitUntil(
    async () =>
      (await api.musicVisual.getProject(project.id)).audio?.durationSec > 0 &&
      Boolean(
        document.querySelector(
          '.music-studio__play-btn:not(:disabled), .director-panel__audio-card:not(.director-panel__audio-card--analyzing)'
        )
      ),
    '测试音轨未结束加载。'
  );
  let observationMs;
  const probeTiming = () => {
    const step = [...document.querySelectorAll('.director-progress__list li')].find((item) =>
      item.textContent.includes('正在分析参考图')
    );
    const detail = step?.querySelector('small')?.textContent;
    if (detail) observationMs = Number.parseInt(detail, 10);
  };
  const observationProbe = new MutationObserver(probeTiming);
  observationProbe.observe(document.body, { childList: true, subtree: true, characterData: true });
  await submit(`保留这张原图，改 9:16，再帮我找几张雨夜图。背景继续用 ${asset.fileName}`);
  let reply;
  await waitUntil(
    async () => {
      const messages = await api.musicVisual.listDirectorMessages(project.id);
      reply = messages.find((item) => item.role === 'assistant');
      return reply && !document.querySelector('.director-panel__ai-turn--streaming');
    },
    '模型回复或宿主动作未能完成。',
    60_000
  );
  observationProbe.disconnect();
  if (!Number.isFinite(observationMs) || observationMs > 15)
    throw new Error(`图片取样耗时超过 15 ms：${observationMs}`);
  if (
    reply.versionLabel !== 'V1' ||
    reply.sceneSnapshot?.backgroundImage?.assetId !== asset.assetId ||
    reply.sceneSnapshot.aspectRatio !== '9:16' ||
    !reply.actionTrace.some((item) => item.tool === 'update_scene' && item.status === 'applied') ||
    !reply.actionTrace.some((item) => item.tool === 'search_images' && item.status === 'failed')
  ) {
    throw new Error(`复合动作保存结果不符合预期：${JSON.stringify(reply)}`);
  }
  const rejected = reply.actionTrace.filter((item) => item.status === 'rejected');
  if (rejected.length !== 1 || !rejected[0].detail.includes('ink-landscape')) {
    throw new Error('修复第二条场景动作后，未保留第一条独立拒绝项。');
  }
  const ratio = (value) =>
    [...document.querySelectorAll('.music-studio__ratio-switch [role="radio"]')].find(
      (button) => button.textContent.trim() === value
    );
  await waitUntil(() => ratio('9:16')?.getAttribute('aria-checked') === 'true', '舞台未切换至竖屏。');
  ratio('1:1').click();
  await waitUntil(
    async () => (await api.musicVisual.getProject(project.id)).scene.aspectRatio === '1:1',
    '手动改动未保存。'
  );

  document.querySelector('.music-studio__back-btn').click();
  await enterRecentProject();
  const version = () =>
    [...document.querySelectorAll('.director-panel__version-card')].find((card) => card.textContent.includes('V1'));
  await waitUntil(
    () => version()?.querySelector('.director-panel__restore-btn:not(:disabled)'),
    '重开项目后原版本卡未能恢复。'
  );
  version().querySelector('.director-panel__restore-btn').click();
  await waitUntil(async () => {
    const saved = await api.musicVisual.getProject(project.id);
    return (
      saved.scene.aspectRatio === '9:16' &&
      saved.scene.backgroundImage?.assetId === asset.assetId &&
      ratio('9:16')?.getAttribute('aria-checked') === 'true'
    );
  }, '恢复后未回到同一原图和 9:16 画幅。');
  const history = await api.musicVisual.listDirectorMessages(project.id);
  if (
    history.filter((item) => item.sceneSnapshot).length !== 1 ||
    JSON.stringify(history.find((item) => item.id === reply.id)?.actionTrace) !== JSON.stringify(reply.actionTrace)
  ) {
    throw new Error('恢复历史版本改变了原有版本或动作轨迹。');
  }
  await submit('Windows 冒烟复合音频动作：加水印 T&M电台，慢放 0.88 倍，裁剪 2 到 14 秒，再生成整曲分镜');
  let compound;
  let storyboardVersion;
  await waitUntil(
    async () => {
      const messages = await api.musicVisual.listDirectorMessages(project.id);
      compound = messages.find((item) => item.versionLabel === 'V2');
      storyboardVersion = messages.find((item) => item.versionLabel === 'V3');
      return (
        compound?.actionTrace.some((item) => item.tool === 'plan_storyboard' && item.status === 'applied') &&
        storyboardVersion
      );
    },
    '即时动作和分镜未分别签发 V2、V3。',
    60_000
  );
  if (
    compound.sceneSnapshot.channelWatermark !== 'T&M电台' ||
    compound.sceneSnapshot.lyricScale !== 0.82 ||
    compound.sceneSnapshot.postFx.grain !== 0.72 ||
    compound.audioSnapshot.audioFx.playbackRate !== 0.88 ||
    compound.audioSnapshot.trim.startSec !== 2 ||
    compound.audioSnapshot.trim.endSec !== 14 ||
    !storyboardVersion.sceneSnapshot.storyboard.sections.every((section) => section.transition === 'zoom-cut')
  ) {
    throw new Error('复合工具、轻量音频快照或分镜转场写入错误。');
  }

  const assistantCount = (items) => items.filter((item) => item.role === 'assistant').length;
  const beforePure = assistantCount(await api.musicVisual.listDirectorMessages(project.id));
  await submit('Windows 冒烟保留原图分镜：保持原图不变，重新生成整曲分镜');
  let pure;
  await waitUntil(
    async () => {
      const messages = await api.musicVisual.listDirectorMessages(project.id);
      pure = messages.find((item) => item.versionLabel === 'V4');
      return (
        pure &&
        assistantCount(messages) === beforePure + 1 &&
        !document.querySelector('.director-panel__ai-turn--streaming')
      );
    },
    '纯原图分镜未以单条回复保存。',
    60_000
  );
  const imagePlan = pure.sceneSnapshot.storyboard;
  if (
    imagePlan.mode !== 'image-cinema' ||
    !imagePlan.sections.every(
      (section) =>
        section.scenePatch.shaderId === 'image-backdrop' &&
        section.scenePatch.backgroundImagePatch.assetId === asset.assetId
    )
  ) {
    throw new Error('模型返回的预设或越权素材替换了应保留的原图。');
  }

  await submit('Windows 冒烟当前分镜背景：当前播放的位置在显示什么？');
  await waitUntil(async () => {
    const messages = await api.musicVisual.listDirectorMessages(project.id);
    return messages.at(-1)?.content.includes('我看到了当前段落正在显示原图。');
  }, '追问缺少分镜接管或当前段落信息。');

  const restore = async (label) => {
    const button = () =>
      [...document.querySelectorAll('.director-panel__version-card')]
        .find(
          (card) =>
            card.querySelector('.director-panel__version-sub')?.textContent.includes(label) ||
            card.textContent.includes(label)
        )
        ?.querySelector('.director-panel__restore-btn:not(:disabled)');
    await waitUntil(() => button(), `未找到可恢复的 ${label}。`);
    button().click();
  };
  await restore('V2');
  await waitUntil(async () => {
    const saved = await api.musicVisual.getProject(project.id);
    return (
      saved.scene.storyboard?.enabled === false &&
      saved.scene.storyboard.sections.length === storyboardVersion.sceneSnapshot.storyboard.sections.length
    );
  }, '恢复基准后未暂停并保留分镜段落。');

  document.querySelector('.music-studio__back-btn').click();
  await waitUntil(() => document.querySelector('.music-start'), '未返回项目列表。');
  await api.musicVisual.updateProject({
    id: project.id,
    audio: { ...audio, sourceId: 'new-wav' },
    scene: { ...compound.sceneSnapshot, aspectRatio: '1:1' },
  });
  await enterRecentProject();
  await restore('V2');
  await waitUntil(async () => {
    const saved = await api.musicVisual.getProject(project.id);
    return (
      saved.scene.aspectRatio === '9:16' &&
      saved.audio.sourceId === 'new-wav' &&
      saved.audio.trim.startSec === 0 &&
      document.querySelector('.director-panel__layer-desc')?.textContent.includes('当前音轨与该版本不一致')
    );
  }, '换歌恢复时错误覆盖了当前裁剪或缺少提示。');
  /**
   * 重开项目会清除制作页位图缓存，确保恢复路径实际重新解码副图。
   */
  const openEnhanceDrawer = async () => {
    const trigger = () =>
      [...document.querySelectorAll('.music-studio__dock-btn')].find((button) =>
        button.textContent.includes('AI 增强')
      );
    await waitUntil(trigger, '制作页缺少 AI 增强入口。');
    trigger().click();
    await waitUntil(() => document.querySelector('.ai-enhance-drawer__body'), 'AI 增强抽屉未打开。');
  };
  const reopen = async (update) => {
    document.querySelector('.music-studio__back-btn').click();
    await waitUntil(() => document.querySelector('.music-start'), '未返回起始页。');
    if (update) await update();
    await enterRecentProject();
    await openEnhanceDrawer();
  };
  const loadProject = () => api.musicVisual.getProject(project.id);
  const mainImage = imagePlan.imageAssets.find((image) => image.assetId === asset.assetId);
  const secondImage = {
    ...mainImage,
    assetId: original.assetId,
    fileName: original.fileName,
    width: original.width,
    height: original.height,
  };
  const makeMultiImageStoryboard = (secondary, enabled) => ({
    ...imagePlan,
    enabled,
    imageAssets: [mainImage, secondary],
    sections: imagePlan.sections.map((section, index) => ({
      ...section,
      scenePatch: {
        ...section.scenePatch,
        backgroundImagePatch:
          index === 0
            ? { assetId: mainImage.assetId, fitMode: 'contain' }
            : { assetId: secondary.assetId, fitMode: 'cover', zoom: 1.3 },
      },
    })),
  });
  const saveStoryboardFixture = async (secondary, enabled) => {
    const saved = await loadProject();
    await api.musicVisual.updateProject({
      id: project.id,
      scene: {
        ...saved.scene,
        backgroundImage: {
          ...saved.scene.backgroundImage,
          fitMode: 'contain',
          dim: 0,
          blur: 0,
          zoom: 1,
          drift: 0,
          beatZoom: 0,
        },
        postFx: { ...saved.scene.postFx, preset: 'clean', bloom: 0, grain: 0, chromaticOnBeat: 0, cameraPunch: 0 },
        storyboard: makeMultiImageStoryboard(secondary, enabled),
      },
    });
  };

  await reopen(() => saveStoryboardFixture(secondImage, true));
  const pauseButton = () =>
    [...document.querySelectorAll('.ai-enhance-drawer__section')]
      .at(-1)
      ?.querySelector('.ai-enhance-drawer__ghost-pill:not(.ai-enhance-drawer__storyboard-resume)');
  await waitUntil(
    () => pauseButton() && document.querySelector('.music-studio__play-btn:not(:disabled)'),
    '多图分镜或音轨未就绪。'
  );
  pauseButton().click();
  await waitUntil(async () => (await loadProject()).scene.storyboard?.enabled === false, '未保存分镜暂停状态。');

  // 取样实际落盘的缩略图，检查用于识别主图的亮色块仍然存在。
  const thumbnail = new Image();
  thumbnail.src = (await loadProject()).coverDataUrl;
  await thumbnail.decode();
  const preview = document.createElement('canvas');
  preview.width = 48;
  preview.height = 30;
  const previewContext = preview.getContext('2d');
  previewContext.drawImage(thumbnail, 0, 0, 48, 30);
  const pixels = previewContext.getImageData(0, 0, 48, 30).data;
  let brightPixels = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset] >= 150 && pixels[offset + 1] >= 130 && pixels[offset + 2] >= 90) brightPixels += 1;
  }
  if (brightPixels < 30) throw new Error(`暂停原图分镜后，最近项目封面缺少原图的亮色块（采样 ${brightPixels} 像素）。`);

  await reopen();
  const resumeButton = () => document.querySelector('.ai-enhance-drawer__storyboard-resume:not(:disabled)');
  await waitUntil(resumeButton, '重开项目后多图原分镜未就绪。');
  resumeButton().click();
  await waitUntil(async () => {
    const saved = await loadProject();
    const rowText = [...document.querySelectorAll('.ai-enhance-drawer__storyboard-row')].map((row) => row.textContent);
    return (
      saved.scene.storyboard?.enabled &&
      rowText.some((text) => text.includes('原图全景')) &&
      rowText.some((text) => text.includes('原图推近')) &&
      saved.scene.storyboard.imageAssets.some((image) => image.assetId === secondImage.assetId)
    );
  }, '重开后未恢复多图分镜，或抽屉未展示原图运镜标签。');

  await reopen(() => saveStoryboardFixture({ ...secondImage, assetId: 'img-resume-missing-fixture' }, false));
  await waitUntil(resumeButton, '缺图分镜缺少恢复入口。');
  resumeButton().click();
  await waitUntil(
    () =>
      [...document.querySelectorAll('.ai-enhance-drawer__status-bar')].some((status) =>
        status.textContent.includes('分镜引用的本地图片缺失')
      ),
    '副图缺失时未显示分镜恢复失败原因。'
  );
  if ((await loadProject()).scene.storyboard.enabled || document.querySelector('.storyboard-ribbon')) {
    throw new Error('副图缺失时错误启用了分镜。');
  }

  // 从起始页一起交接提示词和音频，主动阻塞文件读取以复现实测竞态。
  const wave = await api.musicVisual.readAudioFile(audioPath);
  document.querySelector('.music-studio__back-btn').click();
  await waitUntil(() => document.querySelector('.music-start__composer'), '未返回起始页创作输入框。');
  const fileName = 'director-start-audio-wait.wav';
  const file = new File([wave.data], fileName, { type: 'audio/wav' });
  const transfer = new DataTransfer();
  transfer.items.add(file);
  const inputFile = document.querySelector('.music-start__composer input[type="file"]');
  inputFile.files = transfer.files;
  inputFile.dispatchEvent(new Event('change', { bubbles: true }));
  const startInput = document.querySelector('.music-start__composer textarea');
  startInput.value = 'Windows 冒烟起始页音频等待：以 8D 播放并保留 1 到 10 秒';
  startInput.dispatchEvent(new Event('input', { bubbles: true }));
  const startButton = () =>
    document.querySelector('.music-start__composer .prompt-composer__action--submit:not(:disabled)');
  await waitUntil(startButton, '起始页未接收音频与提示词。');
  let readStarted = false;
  let unlock;
  const waitForAudio = new Promise((resolve) => {
    unlock = resolve;
  });
  const originalRead = File.prototype.arrayBuffer;
  File.prototype.arrayBuffer = async function () {
    if (this.name === fileName) {
      readStarted = true;
      await waitForAudio;
    }
    return originalRead.call(this);
  };
  let importedProject;
  try {
    startButton().click();
    await waitUntil(() => readStarted && document.querySelector('.music-studio'), '起始页音频未进入解码流程。');
    await waitUntil(async () => {
      importedProject = (await api.musicVisual.listProjects()).find((item) => item.audio?.fileName === fileName);
      return importedProject;
    }, '起始页未持久化新项目。');
    await new Promise((resolve) => setTimeout(resolve, 250));
    if ((await api.musicVisual.listDirectorMessages(importedProject.id)).length) {
      throw new Error('起始页导演在音频读取完成前发送了回合。');
    }
  } finally {
    File.prototype.arrayBuffer = originalRead;
    unlock();
  }

  await waitUntil(
    async () => {
      const messages = await api.musicVisual.listDirectorMessages(importedProject.id);
      const clip = messages.find((item) => item.role === 'assistant');
      return (
        clip?.content.includes('音频已就绪') &&
        clip.audioSnapshot?.audioFx.fxPreset === '8d-orbit' &&
        clip.audioSnapshot?.trim.startSec === 1 &&
        clip.audioSnapshot?.trim.endSec === 10
      );
    },
    '音频就绪后自动导演未提交声场和裁剪版本。',
    60_000
  );

  return {
    versions: [reply.versionLabel, compound.versionLabel, storyboardVersion.versionLabel, pure.versionLabel],
    assetId: asset.assetId,
    originalAssetId: original.assetId,
    observationMs,
    startupAudioReady: true,
    originalThumbnailVerified: true,
    multiImageResumeVerified: true,
    playbackRate: compound.audioSnapshot.audioFx.playbackRate,
    trace: reply.actionTrace,
  };
}
