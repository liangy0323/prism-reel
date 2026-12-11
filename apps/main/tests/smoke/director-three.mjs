/**
 * 打包态验证无图原创、真实 3D 唱片机、镜头分镜、重开与 60fps 音视频编码。
 */
export async function inspectDirectorThree(_imagePath, mockBaseUrl, _theme, audioPath) {
  const api = window.electronAPI;
  const waitUntil = async (read, label, timeoutMs = 20_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const result = await read();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(typeof label === 'function' ? label() : label);
  };
  await api.models.save({
    provider: 'deepseek',
    name: '本机 3D 导演冒烟',
    baseUrl: mockBaseUrl,
    modelId: 'prism-reel-3d',
    apiKey: 'sk-prismreel-local-fixture',
    isDefault: true,
  });
  const initial = await api.musicVisual.createProject({
    name: '3D 唱片机冒烟',
    audio: {
      sourceId: 'three-smoke-track',
      fileName: 'test-three.wav',
      localPath: audioPath,
      trackTitle: '午夜唱片',
      artist: '本机测试',
      durationSec: 18,
      trim: { startSec: 0, endSec: 0, fadeInSec: 0, fadeOutSec: 0 },
      enable8D: false,
      panSpeedHz: 0.16,
      reverbMix: 0.28,
      fxPreset: 'off',
      fxIntensity: 0.7,
      playbackRate: 1,
    },
  });
  if (!initial.audio) throw new Error('缺少冒烟音频。');

  const enterStudio = async () => {
    await waitUntil(() => document.querySelector('.music-start'), '音乐视效起始页未出现。');
    [...document.querySelectorAll('.music-start__tab')].find((tab) => tab.textContent.includes('最近项目'))?.click();
    const recent = await waitUntil(
      () => document.querySelector('.music-start__grid--projects .music-start__tile-trigger'),
      '最近项目缺少新增作品。'
    );
    recent.click();
    await waitUntil(() => document.querySelector('.music-studio__play-btn:not(:disabled)'), '打开项目后音轨未就绪。');
    document.querySelector('.music-studio__director-expand-btn')?.click();
    await waitUntil(() => document.querySelector('.director-panel__composer textarea'), '导演面板未出现。');
  };
  location.hash = '#/music-visual';
  await enterStudio();

  const submit = async (prompt) => {
    const composer = document.querySelector('.director-panel__composer textarea');
    composer.value = prompt;
    composer.dispatchEvent(new Event('input', { bubbles: true }));
    const trigger = await waitUntil(
      () => document.querySelector('.director-panel__composer .prompt-composer__action--submit:not(:disabled)'),
      '导演输入框无法发送。'
    );
    trigger.click();
  };
  const getProject = () => api.musicVisual.getProject(initial.id);
  const waitAssistant = async (predicate, failure) => {
    let last;
    return waitUntil(
      async () => {
        const history = await api.musicVisual.listDirectorMessages(initial.id);
        last = history.at(-1);
        return (
          last?.role === 'assistant' &&
          predicate(last) &&
          !document.querySelector('.director-panel__ai-turn--streaming') &&
          last
        );
      },
      () =>
        failure +
        ' ' +
        JSON.stringify({ trace: last?.actionTrace, status: last?.shaderStatus, content: last?.content }),
      60_000
    );
  };

  await submit('Windows 原创冒烟：根据歌曲，生成一个符合意境的 WebGL 画面');
  const glsl = await waitAssistant(
    (item) => item.sceneSnapshot?.shaderId === 'custom',
    '快捷预设未被修正为原创 GLSL。'
  );
  if (glsl.content.includes('午夜迷醉柔光') || glsl.versionTitle.includes('午夜迷醉柔光')) {
    throw new Error('界面泄漏了被拒绝的快捷预设名称。');
  }

  await submit('能不能3D建模一个唱片机');
  const model = await waitAssistant(
    (item) => item.sceneSnapshot?.shaderId === 'custom-3d',
    '3D 唱片机未通过真实舞台试渲染。'
  );
  if (model.shaderStatus !== 'custom-3d-ok' || !model.sceneSnapshot.custom3dScene.nodes.length) {
    throw new Error('3D 模型未保存在版本卡。');
  }
  const savedModel = await getProject();
  const thumbnail = new Image();
  thumbnail.src = savedModel.coverDataUrl;
  await thumbnail.decode();
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = thumbCanvas.height = 32;
  const context = thumbCanvas.getContext('2d');
  context.drawImage(thumbnail, 0, 0, 32, 32);
  const pixels = context.getImageData(0, 0, 32, 32).data;
  const colors = new Set();
  for (let pixel = 0; pixel < pixels.length; pixel += 4) {
    colors.add(((pixels[pixel] >> 4) << 8) | ((pixels[pixel + 1] >> 4) << 4) | (pixels[pixel + 2] >> 4));
  }
  if (colors.size < 12) throw new Error('3D 项目封面缺少真实舞台的颜色细节。');

  await submit('Windows 3D 冒烟分镜：保留这套 3D 唱片机，生成整曲镜头分镜');
  const planned = await waitAssistant(
    (item) => item.sceneSnapshot?.storyboard?.mode === 'song-custom-3d',
    '未生成 3D 镜头分镜。'
  );
  const sections = planned.sceneSnapshot.storyboard.sections;
  if (
    planned.sceneSnapshot.storyboard.advisor !== 'ai-director' ||
    sections.length < 2 ||
    !sections.every((section) => section.scenePatch.camera3dPatch) ||
    JSON.stringify(planned.sceneSnapshot.custom3dScene) !== JSON.stringify(model.sceneSnapshot.custom3dScene)
  ) {
    throw new Error('整曲分镜未复用原模型和有效镜头设定。');
  }

  document.querySelector('.music-studio__back-btn').click();
  await waitUntil(() => document.querySelector('.music-start'), '未返回最近项目。');
  const project = await getProject();
  const cut = sections[1].startSec;
  await api.musicVisual.updateProject({
    id: initial.id,
    audio: {
      ...project.audio,
      trim: { startSec: Math.max(0, cut - 0.8), endSec: cut + 1.2, fadeInSec: 0, fadeOutSec: 0 },
    },
  });
  await enterStudio();
  await waitUntil(() => document.querySelector('.storyboard-ribbon'), '重开后 3D 分镜没有正常预览。');

  const openExport = await waitUntil(
    () =>
      [...document.querySelectorAll('.music-studio__topbar-right button')].find(
        (button) => button.textContent.includes('导出 MP4') && !button.disabled
      ),
    '3D 项目导出按钮未就绪。'
  );
  openExport.click();
  await waitUntil(() => document.querySelector('.export-dialog'), '未打开 3D 导出对话框。');
  for (const option of ['720p', '60 fps', '标准']) {
    const segment = [...document.querySelectorAll('.export-dialog [role="radio"]')].find((radio) =>
      radio.textContent.includes(option)
    );
    if (!segment) throw new Error('缺少导出档位 ' + option);
    segment.click();
  }
  const begin = [...document.querySelectorAll('.export-dialog__btn--primary')].find((button) =>
    button.textContent.includes('开始导出 MP4')
  );
  begin.click();
  await waitUntil(
    () => document.querySelector('.export-dialog__done-title, .export-dialog__error'),
    '3D 跨段 MP4 导出未完成。',
    270_000
  );
  const failure = document.querySelector('.export-dialog__error');
  if (failure) throw new Error(failure.textContent);
  const exportedPath = document.querySelector('.export-dialog__result-path')?.getAttribute('title');
  if (!exportedPath) throw new Error('未得到真实 MP4 输出路径。');
  return {
    exportedPath,
    sections: sections.length,
    coverColors: colors.size,
    versions: [glsl.versionLabel, model.versionLabel, planned.versionLabel],
  };
}
