import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { createDirectorFenceReader } = require('../../dist/agent/modules/director-fences.js');
const {
  buildStudioReflectionMessages,
  buildMusicDirectorSystemPrompt,
  buildMusicDirectorUserPrompt,
  buildStoryboardPlanMessages,
  normalizeFragmentShaderSource,
  parseDirectorCompletion,
  parseStoryboardPlanCompletion,
} = require('../../dist/agent/modules/director-prompt.js');

const SAMPLE_SCENE = {
  aspectRatio: '16:9',
  fps: 60,
  shaderId: 'ocean-glow',
  palette: {
    bg: '#040a12',
    c1: '#153a5b',
    c2: '#4cc9f0',
    c3: '#091b2e',
    accent: '#72efdd',
  },
  intensity: 1.0,
  speed: 1.0,
  foregroundMode: 'minimal-cinema',
  lyricStyle: 'focus-depth',
  safeAreaPreset: 'none',
  channelWatermark: 'PRISMREEL STUDIO',
  moodPrompt: '',
};

describe('AI 视觉导演提示词与输出解析器（director-prompt）', () => {
  it('同轮内优先解析新协议中的画幅与搜图，保留普通 Markdown 代码示例', () => {
    const raw = [
      '我会调整 **画幅** 并找图。',
      '```js',
      'const ratio = "9:16";',
      '```',
      '```director-actions',
      JSON.stringify({
        summary: '竖屏雨夜',
        actions: [
          { tool: 'update_scene', args: { aspectRatio: '9:16' } },
          { tool: 'search_images', args: { query: 'night rain city' } },
        ],
      }),
      '```',
      '```scene-json',
      '{"shaderId":"custom"}',
      '```',
    ].join('\n');
    const result = parseDirectorCompletion(raw);
    assert.equal(result.actions.length, 2);
    assert.deepEqual(result.patch, { summary: '竖屏雨夜', aspectRatio: '9:16' });
    assert.equal(result.suggestedImageQuery, 'night rain city');
    assert.match(result.replyText, /const ratio/);
    assert.doesNotMatch(result.replyText, /director-actions|scene-json/);
    for (let cut = 0; cut <= raw.length; cut++) {
      let visible = '';
      const stages = [];
      const stream = createDirectorFenceReader({
        prose: (chunk) => {
          visible += chunk;
        },
        start: (name) => stages.push(name),
      });
      stream.push(raw.slice(0, cut));
      stream.push(raw.slice(cut));
      stream.finish();
      assert.equal(visible.trim(), result.replyText);
      assert.deepEqual(stages, ['director-actions', 'scene-json']);
    }
  });

  it('截断的新动作围栏既不泄漏协议文本，也不回退执行旧动作', () => {
    const result = parseDirectorCompletion(
      '我正在规划。\n```scene-json\n{"aspectRatio":"9:16"}\n```\n```director-actions\n{"actions":'
    );
    assert.equal(result.patch, null);
    assert.equal(result.replyText, '我正在规划。');
    assert.equal(result.rejectedActions[0].status, 'rejected');
  });

  it('讲解动作格式时普通 Markdown 示例中的嵌套围栏保持为正文', () => {
    const raw = '~~~markdown\n```director-actions\n{"actions":[]}\n```\n~~~';
    const parsed = parseDirectorCompletion(raw);
    assert.equal(parsed.replyText, raw);
    assert.deepEqual(parsed.actions, []);
    assert.equal(parsed.rejectedActions, undefined);
  });

  it('旧场景与搜图围栏归一化为工具动作，非法画幅与未知工具形成拒绝记录', () => {
    const legacy = parseDirectorCompletion(
      '```scene-json\n{"aspectRatio":"1:1"}\n```\n```image-search\n{"query":"forest mist"}\n```'
    );
    assert.deepEqual(
      legacy.actions.map(({ tool }) => tool),
      ['update_scene', 'search_images']
    );
    const invalid = parseDirectorCompletion(
      '```director-actions\n{"actions":[{"tool":"update_scene","args":{"aspectRatio":"3:4"}},{"tool":"unknown","args":{}}]}\n```'
    );
    assert.equal(invalid.patch, null);
    assert.deepEqual(invalid.actions, []);
    assert.equal(invalid.rejectedActions.length, 2);
  });

  it('同一场景动作保留合法字段，并对被丢弃的非法枚举和嵌套字段给出诊断', () => {
    const response = parseDirectorCompletion(
      '```director-actions\n{"actions":[{"tool":"update_scene","args":{"aspectRatio":"4:3","intensity":1.2,"postFx":{"preset":"invalid","grain":0.6},"lyricOffsetSec":8}}]}\n```'
    );
    assert.deepEqual(response.actions, [
      { tool: 'update_scene', args: { intensity: 1.2, postFx: { grain: 0.6 }, lyricOffsetSec: 5 } },
    ]);
    assert.equal(response.rejectedActions.length, 1);
    assert.match(response.rejectedActions[0].detail, /aspectRatio/);
    assert.match(response.rejectedActions[0].detail, /postFx\.preset/);
    assert.doesNotMatch(response.rejectedActions[0].detail, /lyricOffsetSec/);
  });

  it('反思提示给拒绝项编号，解析器保留有效动作和无效动作各自的反思序号', () => {
    const [, prompt] = buildStudioReflectionMessages({
      kind: 'action-validation',
      originalPrompt: '调整画面后找图',
      currentScene: SAMPLE_SCENE,
      validationErrors: ['update_scene：画幅不支持', 'search_images：缺少关键词'],
      allowedImageAssetIds: [],
      hasRealAudio: false,
    });
    assert.match(prompt.content, /1\. update_scene/);
    assert.match(prompt.content, /2\. search_images/);
    assert.match(prompt.content, /repairIndex/);
    const response = parseDirectorCompletion(
      '```director-actions\n{"actions":[{"repairIndex":1,"tool":"update_scene","args":{"aspectRatio":"9:16"}},{"repairIndex":2,"tool":"search_images","args":{}}]}\n```'
    );
    assert.equal(response.actions[0].repairIndex, 1);
    assert.equal(response.rejectedActions[0].repairIndex, 2);
  });

  it('将当前声场、裁剪、后期、歌词、水印、封面和分镜写成紧凑模型上下文', () => {
    const prompt = buildMusicDirectorUserPrompt(
      '再调小一点',
      {
        ...SAMPLE_SCENE,
        lyricScale: 0.86,
        lyricOffsetSec: -0.5,
        postFx: { preset: 'cinema', grain: 0.35, bloom: 0.3, chromaticOnBeat: 0, cameraPunch: 0.2 },
        cover: {
          enabled: true,
          style: 'corner-badge',
          dataUrl: 'data:image/png,private',
          placement: { anchor: 'top-left', scale: 1 },
        },
        storyboard: { enabled: false, sections: [{ id: 'intro' }] },
      },
      {
        trackTitle: '雨声',
        artist: '',
        durationSec: 45,
        bpm: 88,
        hasRealAudio: true,
        enable8D: false,
        fxPreset: 'slowed-reverb',
        fxIntensity: 0,
        playbackRate: 0.88,
        trim: { startSec: 12, endSec: 0, fadeInSec: 0, fadeOutSec: 2 },
      }
    );
    assert.match(prompt, /slowed-reverb.*强度：0.*0\.88x.*12s 至 曲尾.*淡出 2s/);
    assert.match(prompt, /歌词字号倍率：0\.86.*歌词偏移：-0\.5s.*PRISMREEL STUDIO/);
    assert.match(prompt, /cinema.*胶片颗粒 0\.35.*封面：开启（corner-badge.*分镜：关闭（1 段）/);
    assert.doesNotMatch(prompt, /data:image/);
  });

  it('解析内置着色器补丁时清洗代码块、校验色板并裁剪数值区间', () => {
    const raw = [
      '已将场景切换为深紫雨夜氛围，并放大了低频律动响应。',
      '',
      '```scene-json',
      JSON.stringify({
        summary: '深紫雨夜 · 强律动黑胶',
        shaderId: 'rain-glass',
        palette: {
          bg: '#06040f',
          c1: '#4c1d95',
          c2: 'not-a-color',
          accent: '#f472b6',
        },
        intensity: 4.5,
        speed: 0.1,
        foregroundMode: 'vinyl-disc',
        lyricStyle: 'cinema-line',
      }),
      '```',
    ].join('\n');

    const parsed = parseDirectorCompletion(raw);
    assert.equal(parsed.replyText, '已将场景切换为深紫雨夜氛围，并放大了低频律动响应。');
    assert.ok(parsed.patch);
    assert.equal(parsed.patch.summary, '深紫雨夜 · 强律动黑胶');
    assert.equal(parsed.patch.shaderId, 'rain-glass');
    assert.deepEqual(parsed.patch.palette, {
      bg: '#06040f',
      c1: '#4c1d95',
      accent: '#f472b6',
    });
    assert.equal(parsed.patch.intensity, 1.6);
    assert.equal(parsed.patch.speed, 0.3);
    assert.equal(parsed.patch.foregroundMode, 'vinyl-disc');
    assert.equal(parsed.patch.lyricStyle, 'cinema-line');
  });

  it('解析自定义 GLSL 代码块时强制切换到 custom 并把 #version 300 es 规整到首行', () => {
    const raw = [
      '为你创作了一套全新的赛博星尘光环背景。',
      '```scene-json',
      '{"summary":"星尘光环","shaderId":"ocean-glow","intensity":1.2}',
      '```',
      '```glsl',
      '// 前导注释应被剥离',
      '#version 300 es',
      'precision highp float;',
      'out vec4 outColor;',
      'void main() { outColor = vec4(0.1, 0.2, 0.3, 1.0); }',
      '```',
    ].join('\n');

    const parsed = parseDirectorCompletion(raw);
    assert.equal(parsed.replyText, '为你创作了一套全新的赛博星尘光环背景。');
    assert.equal(parsed.patch?.shaderId, 'custom');
    assert.ok(parsed.patch?.customFragmentShader?.startsWith('#version 300 es\n'));
    assert.ok(!parsed.replyText.includes('```'));
  });

  it('在仅返回 GLSL 修复块（无 scene-json）时仍可提取有效自定义着色器', () => {
    const raw = [
      '已修复第 9 行的整型与浮点混算问题。',
      '```glsl',
      'uniform vec2 uRes;',
      'out vec4 outColor;',
      'void main() { outColor = vec4(0.0, 0.0, 0.0, 1.0); }',
      '```',
    ].join('\n');

    const parsed = parseDirectorCompletion(raw);
    assert.equal(parsed.replyText, '已修复第 9 行的整型与浮点混算问题。');
    assert.equal(parsed.patch?.shaderId, 'custom');
    assert.ok(parsed.patch?.customFragmentShader?.startsWith('#version 300 es\nprecision highp float;\n'));
  });

  it('纯自然语言问答无结构化补丁时返回 patch=null', () => {
    const parsed = parseDirectorCompletion('你可以试试暗夜海面波光搭配三行景深歌词。');
    assert.equal(parsed.patch, null);
    assert.equal(parsed.replyText, '你可以试试暗夜海面波光搭配三行景深歌词。');
  });

  it('normalizeFragmentShaderSource 能处理空白和缺失版本头的源码', () => {
    assert.equal(normalizeFragmentShaderSource('   '), '');
    assert.equal(
      normalizeFragmentShaderSource('out vec4 outColor;'),
      '#version 300 es\nprecision highp float;\nout vec4 outColor;'
    );
  });

  it('系统提示词、用户上下文提示词与 GLSL 修复消息完整注入音频与错误日志', () => {
    const systemPrompt = buildMusicDirectorSystemPrompt();
    assert.ok(systemPrompt.includes('#version 300 es'));
    assert.ok(systemPrompt.includes('director-actions'));

    const userPrompt = buildMusicDirectorUserPrompt('加一点星云光晕', SAMPLE_SCENE, {
      trackTitle: '海浪回声',
      artist: 'PrismReel',
      durationSec: 185,
      bpm: 124,
      enable8D: true,
      lyricSnippet: '潮汐轻轻漫过海岸线',
    });
    assert.ok(userPrompt.includes('海浪回声'));
    assert.ok(userPrompt.includes('124 BPM'));
    assert.ok(userPrompt.includes('潮汐轻轻漫过海岸线'));

    const repairMessages = buildStudioReflectionMessages({
      type: 'studio-reflect',
      studioId: 'music-visual',
      kind: 'code-compile',
      originalPrompt: '画一片樱花雨',
      failedShader: '#version 300 es\nvoid main(){ float x = 1 + 0.5; }',
      compileError: "ERROR: 0:2: '+' : wrong operand types",
      currentScene: SAMPLE_SCENE,
    });
    assert.equal(repairMessages.length, 2);
    assert.ok(repairMessages[1].content.includes("ERROR: 0:2: '+' : wrong operand types"));
    assert.ok(repairMessages[1].content.includes('画一片樱花雨'));
  });

  it('AI 整曲情绪分镜提示词注入段落结构，解析器严格锁定起止时间戳并清洗非法着色器与隐藏歌词状态', () => {
    const detectedSections = [
      {
        id: 'sec-1',
        kind: 'intro',
        label: '前奏 · 静谧起势',
        startSec: 0,
        endSec: 4,
        avgEnergy: 0.18,
        peakBass: 0.24,
        lyricExcerpt: '夜色轻抚海面',
      },
      {
        id: 'sec-2',
        kind: 'chorus',
        label: '副歌 Drop · 情绪爆发',
        startSec: 4,
        endSec: 8.5,
        avgEnergy: 0.82,
        peakBass: 0.94,
        lyricExcerpt: '光浪瞬间点亮夜空',
      },
      {
        id: 'sec-3',
        kind: 'outro',
        label: '尾奏 · 渐暗收束',
        startSec: 8.5,
        endSec: 12,
        avgEnergy: 0.21,
        peakBass: 0.28,
      },
    ];

    const messages = buildStoryboardPlanMessages(
      SAMPLE_SCENE,
      {
        trackTitle: '海浪回声',
        artist: 'PrismReel',
        durationSec: 12,
        bpm: 126,
        enable8D: true,
      },
      detectedSections
    );
    assert.equal(messages.length, 2);
    assert.ok(messages[1].content.includes('离线切分出的情绪段落'));
    assert.ok(messages[1].content.includes('光浪瞬间点亮夜空'));

    const mockCompletion = JSON.stringify({
      summary: '暗夜深海前奏 → 全息声浪副歌强拍闪切 → 深海余韵尾奏',
      sections: [
        {
          id: 'sec-1',
          startSec: 999, // 模型幻觉时间应被严格忽略
          label: '深海静谧入场',
          shaderId: 'ocean-glow',
          lyricStyle: 'cinema-line',
          postFxPreset: 'cinema',
          intensity: 0.85,
          speed: 0.8,
          transition: 'crossfade',
          transitionSec: 0.7,
        },
        {
          id: 'sec-2',
          label: '副歌声浪核爆',
          transition: 'beat-flash',
          transitionSec: 0.55,
          scenePatch: {
            shaderId: 'sonic-terrain',
            palette: { c1: '#2563eb', c2: 'bad-hex', accent: '#38bdf8' },
            lyricStyle: 'editorial-kinetic',
            postFxPreset: 'live-punch',
            intensity: 9.9,
            speed: 1.3,
          },
        },
        {
          id: 'sec-3',
          label: '余韵微光收束',
          shaderId: 'non-existent-shader',
          lyricStyle: 'focus-depth',
          transition: 'invalid-transition',
        },
      ],
    });

    const parsed = parseStoryboardPlanCompletion(mockCompletion, detectedSections, false);
    assert.ok(parsed);
    assert.equal(parsed.enabled, true);
    assert.equal(parsed.advisor, 'ai-director');
    assert.equal(parsed.sections.length, 3);
    // 严格锁定离线分析的时间戳
    assert.equal(parsed.sections[0].startSec, 0);
    assert.equal(parsed.sections[0].endSec, 4);
    assert.equal(parsed.sections[0].scenePatch.shaderId, 'ocean-glow');
    assert.equal(parsed.sections[1].startSec, 4);
    assert.equal(parsed.sections[1].endSec, 8.5);
    assert.equal(parsed.sections[1].transition, 'beat-flash');
    assert.equal(parsed.sections[1].scenePatch.shaderId, 'sonic-terrain');
    assert.equal(parsed.sections[1].scenePatch.lyricStyle, 'editorial-kinetic');
    assert.equal(parsed.sections[1].scenePatch.intensity, 1.6);
    assert.deepEqual(parsed.sections[1].scenePatch.palette, { c1: '#2563eb', accent: '#38bdf8' });
    // 非法 shaderId 和转场被安全过滤/回退
    assert.equal(parsed.sections[2].transition, 'crossfade');
    assert.equal(parsed.sections[2].scenePatch.shaderId, undefined);

    // 若基准场景歌词为 hidden，解析器强制所有段落保持 hidden
    const hiddenParsed = parseStoryboardPlanCompletion(mockCompletion, detectedSections, true);
    assert.ok(hiddenParsed);
    assert.ok(hiddenParsed.sections.every((sec) => sec.scenePatch.lyricStyle === 'hidden'));
  });

  it('仅含 summary 且无实质视觉变更的回复返回 patch=null，避免误建空版本卡', () => {
    const raw = [
      '当前项目还没有导入目标图片，请点击左下角「选文件」添加该 PNG。',
      '```scene-json',
      '{"summary":"等待导入本地图片"}',
      '```',
    ].join('\n');

    const parsed = parseDirectorCompletion(raw);
    assert.equal(parsed.patch, null);
    assert.equal(parsed.replyText, '当前项目还没有导入目标图片，请点击左下角「选文件」添加该 PNG。');
  });

  it('能正确解析 image-backdrop 图片背景补丁并裁剪构图与律动参数区间', () => {
    const raw = [
      '已将指定图片设为舞台背景，保持人物居中并强化压暗与鼓点微推近。',
      '```scene-json',
      JSON.stringify({
        summary: '原图背景 · 暗场居中推近',
        shaderId: 'image-backdrop',
        backgroundImage: {
          assetId: 'img-a1b2c3d4',
          fitMode: 'cover',
          focalX: 0.5,
          focalY: 0.35,
          zoom: 3.5,
          dim: 0.95,
          blur: -0.2,
          drift: 0.3,
          beatZoom: 0.6,
          panParallax: 0.4,
        },
      }),
      '```',
    ].join('\n');

    const parsed = parseDirectorCompletion(raw);
    assert.ok(parsed.patch);
    assert.equal(parsed.patch.shaderId, 'image-backdrop');
    assert.deepEqual(parsed.patch.backgroundImage, {
      assetId: 'img-a1b2c3d4',
      fitMode: 'cover',
      focalX: 0.5,
      focalY: 0.35,
      zoom: 2.2,
      dim: 0.85,
      blur: 0,
      drift: 0.3,
      beatZoom: 0.6,
      panParallax: 0.4,
    });
  });

  it('用户提示词在无音轨时如实标注空音频，并注入已导入图片资产与新附加标记', () => {
    const userPrompt = buildMusicDirectorUserPrompt(
      '用这张图做背景',
      SAMPLE_SCENE,
      {
        hasRealAudio: false,
        trackTitle: '',
        artist: '',
        durationSec: 0,
        bpm: 120,
        enable8D: false,
      },
      [
        {
          assetId: 'img-hanfu001',
          fileName: 'hanfu-bridal-portrait-8k.png',
          mimeType: 'image/png',
          width: 2560,
          height: 1440,
          byteLength: 1024000,
        },
      ],
      ['img-hanfu001']
    );

    assert.ok(userPrompt.includes('尚未导入本地音频'));
    assert.ok(userPrompt.includes('assetId=img-hanfu001（本轮新附加）'));
    assert.ok(userPrompt.includes('hanfu-bridal-portrait-8k.png'));
  });

  it('能独立解析 image-search 意境配图推荐词而不触发场景补丁，并清洗回复中的内部提示标签', () => {
    const raw = [
      '已结合曲目氛围为你挑选几张免版权摄影配图，当前【项目已导入的图片素材】保持不变，点击下方图片即可设为背景。',
      '```image-search',
      '{"query": "romantic misty moonlight portrait soft light"}',
      '```',
    ].join('\n');

    const parsed = parseDirectorCompletion(raw);
    assert.equal(parsed.patch, null);
    assert.equal(parsed.suggestedImageQuery, 'romantic misty moonlight portrait soft light');
    assert.ok(!parsed.replyText.includes('【项目已导入的图片素材】'));
    assert.ok(parsed.replyText.includes('当前项目已导入的图片素材'));

    // 兼容模型把 searchImageQuery 误放进 scene-json 且无视觉改动的情况，绝不误判为场景补丁
    const rawCompat = [
      '给你找了一组暮色电影感配图。',
      '```scene-json',
      '{"searchImageQuery": "golden hour ocean sunset cinema"}',
      '```',
    ].join('\n');
    const parsedCompat = parseDirectorCompletion(rawCompat);
    assert.equal(parsedCompat.patch, null);
    assert.equal(parsedCompat.suggestedImageQuery, 'golden hour ocean sunset cinema');
  });

  it('系统提示词包含图片背景人像避让指引与意境搜图规范，且非法 assetId 不会被静默吞掉', () => {
    const systemPrompt = buildMusicDirectorSystemPrompt();
    assert.ok(systemPrompt.includes('minimal-cinema'));
    assert.ok(systemPrompt.includes('search_images'));

    const badAssetRaw = [
      '已切换图片背景。',
      '```scene-json',
      '{"shaderId":"image-backdrop","backgroundImage":{"assetId":"../bad/escape"}}',
      '```',
    ].join('\n');
    const parsed = parseDirectorCompletion(badAssetRaw);
    assert.equal(parsed.patch?.backgroundImage?.assetId, '../bad/escape');

    const searchPrompt = buildMusicDirectorUserPrompt('你能搜索一个合适的图片配我选择的歌嘛', SAMPLE_SCENE, {
      hasRealAudio: true,
      trackTitle: '到时说爱我',
      artist: '茜拉',
      durationSec: 201,
      bpm: 129,
      enable8D: true,
    });
    assert.ok(searchPrompt.includes('宿主内置搜图工具已就绪'));

    // P1 拒绝联网或仅用本地素材时，绝不能注入联网搜图引导
    const rejectedPrompt = buildMusicDirectorUserPrompt('不要联网找图片，先保留当前画面', SAMPLE_SCENE, {
      hasRealAudio: true,
      trackTitle: '测试曲目',
      artist: '测试歌手',
      durationSec: 120,
      bpm: 120,
      enable8D: false,
    });
    assert.ok(!rejectedPrompt.includes('宿主内置搜图工具已就绪'));
  });
});

describe('双模式分镜编排契约', () => {
  const detected = [
    { id: 's1', kind: 'intro', label: '前奏', startSec: 0, endSec: 4, avgEnergy: 0.35, peakBass: 0.4 },
    { id: 's2', kind: 'chorus', label: '副歌', startSec: 4, endSec: 8, avgEnergy: 0.85, peakBass: 0.9 },
  ];

  it('原图模式拒绝程序化替换和项目清单外的编号，并裁剪运镜参数', () => {
    const plan = parseStoryboardPlanCompletion(
      JSON.stringify({
        sections: [
          {
            id: 's1',
            shaderId: 'cosmic-nebula',
            backgroundImagePatch: { assetId: 'outside-project', zoom: 9, focalY: -1 },
          },
          { id: 's2', shaderId: 'custom', backgroundImagePatch: { assetId: 'image-project-2', dim: 0.95 } },
        ],
      }),
      detected,
      true,
      {
        storyboardMode: 'image-cinema',
        projectAssets: [{ assetId: 'image-project-2' }],
      }
    );
    assert.deepEqual(
      plan.sections.map((section) => section.scenePatch),
      [
        { shaderId: 'image-backdrop', lyricStyle: 'hidden', backgroundImagePatch: { zoom: 2.2, focalY: 0 } },
        {
          shaderId: 'image-backdrop',
          lyricStyle: 'hidden',
          backgroundImagePatch: { assetId: 'image-project-2', dim: 0.85 },
        },
      ]
    );
  });

  it('解析具名和旧式 GLSL 围栏，段落仅保留源码键', () => {
    const main = '#version 300 es\nprecision highp float;\nvoid main() {}';
    const chorus = '#version 300 es\nprecision highp float;\n// 高潮镜头';
    const json = JSON.stringify({
      sections: [
        { id: 's1', customShaderKey: 'main' },
        { id: 's2', customShaderKey: 'chorus' },
      ],
    });
    const text = ['```glsl', main, '```', '```json', json, '```', '```glsl:chorus', chorus, '```'].join('\n');
    const plan = parseStoryboardPlanCompletion(text, detected, false, { storyboardMode: 'song-custom' });
    assert.deepEqual(plan.customShaders, { main, chorus });
    assert.deepEqual(
      plan.sections.map((section) => section.scenePatch),
      [
        { shaderId: 'custom', customShaderKey: 'main' },
        { shaderId: 'custom', customShaderKey: 'chorus' },
      ]
    );
  });

  it('旧分镜实时显示其他背景时明确指出接管状态和回到基准原图的动作', () => {
    const prompt = buildMusicDirectorUserPrompt(
      '回到原图',
      {
        ...SAMPLE_SCENE,
        shaderId: 'image-backdrop',
        storyboard: { enabled: true, sections: detected },
      },
      { trackTitle: '测试', artist: '', durationSec: 9, bpm: 96, enable8D: false },
      undefined,
      undefined,
      undefined,
      { timeSec: 5.2, sectionLabel: '副歌', shaderId: 'cosmic-nebula' }
    );
    assert.match(prompt, /整曲分镜正在接管画面（2 段）/);
    assert.match(prompt, /5.2 秒.*副歌.*cosmic-nebula/);
    assert.match(prompt, /plan_storyboard.*disable/);
  });
});

describe('原创媒介与 3D 协议', () => {
  const action = (shaderId, args = {}) =>
    '```director-actions\n' +
    JSON.stringify({ actions: [{ tool: 'update_scene', args: { shaderId, ...args } }] }) +
    '\n```';
  const deck = {
    camera: { position: [5, 4, 6], lookAt: [0, 0, 0] },
    nodes: [
      { kind: 'box', geometry: { size: [4, 0.5, 3] }, material: { texture: 'walnut-wood' } },
      { kind: 'cylinder', animate: { rotateSpeed: [0, 1.5, 0] } },
    ],
  };
  const block = (value) => '\n```scene-3d\n' + JSON.stringify(value) + '\n```';

  it('移除快捷预设匹配并拒绝模型指定预设，独立画幅水印动作仍可执行', () => {
    const system = buildMusicDirectorSystemPrompt();
    assert.doesNotMatch(system, /velvet-bokeh|午夜迷醉柔光|neon-stage|港风霓虹雨街/);
    assert.match(system, /scene-3d/);
    const rejected = parseDirectorCompletion('现在选午夜迷醉柔光。\n' + action('velvet-bokeh'), 'prism-aurora');
    assert.equal(rejected.actions.length, 0);
    assert.doesNotMatch(rejected.replyText, /午夜迷醉柔光/);
    assert.match(rejected.rejectedActions[0].detail, /原创编写/);
    const edited = parseDirectorCompletion(
      action(undefined, { aspectRatio: '9:16', channelWatermark: '频道', postFx: { preset: 'cinema' } })
    );
    assert.deepEqual(edited.actions[0].args, {
      aspectRatio: '9:16',
      channelWatermark: '频道',
      postFx: { preset: 'cinema' },
    });
  });

  it('解析完整 3D 围栏并隐藏源码，截断、坏 JSON 和非法字段进入反思', () => {
    const safe = parseDirectorCompletion('先搭建设备。\n' + action('custom-3d') + block(deck));
    assert.equal(safe.replyText, '先搭建设备。');
    assert.deepEqual(safe.patch.custom3dScene, deck);
    for (const invalid of [
      action('custom-3d') + '\n```scene-3d\n{"nodes":',
      action('custom-3d') + '\n```scene-3d\n{"nodes": }\n```',
      action('custom-3d') + block({ nodes: [{ kind: 'box', script: 'invalid field' }] }),
    ]) {
      const result = parseDirectorCompletion(invalid);
      assert.equal(result.replyText, '');
      assert.equal(result.patch, null);
      assert.ok(result.rejectedActions.some((item) => item.tool === 'update_scene'));
      assert.ok(result.scene3dRepairSource?.includes('nodes'));
    }
  });

  it('把被拒绝的 3D 节点原文与诊断交给自动修正，支持常见节点别名', () => {
    const broken = { nodes: [{ kind: 'Turntable', id: '唱片机', geometry: {}, children: deck.nodes }] };
    const result = parseDirectorCompletion(action('custom-3d') + block(broken));
    assert.equal(result.patch, null);
    assert.match(result.rejectedActions[0].detail, /nodes\[0\]\.kind.*Turntable/);
    assert.deepEqual(JSON.parse(result.scene3dRepairSource), broken);
    const [system, prompt] = buildStudioReflectionMessages({
      kind: 'action-validation',
      originalPrompt: '能不能3D建模一个唱片机',
      currentScene: SAMPLE_SCENE,
      allowedImageAssetIds: [],
      hasRealAudio: true,
      validationErrors: result.rejectedActions.map((item) => `${item.tool}：${item.detail}`),
      scene3dRepairSource: result.scene3dRepairSource,
    });
    assert.match(system.content, /^修复一个被拒绝的声明式 3D 舞台/);
    assert.match(prompt.content, /直接提交一个完整闭合的 scene-3d 围栏/);
    assert.deepEqual(JSON.parse(prompt.content.split('\n').at(-1)), { previousScene3d: result.scene3dRepairSource });
    const fixed = parseDirectorCompletion(
      action('custom-3d') +
        block({
          nodes: [{ type: 'Group', name: '唱片机', children: deck.nodes }],
        })
    );
    assert.deepEqual(fixed.patch.custom3dScene.nodes, [{ kind: 'group', id: '唱片机', children: deck.nodes }]);
    assert.equal(fixed.scene3dRepairSource, undefined);
  });

  it('独立场景和内联场景都能应用，复合动作可保留其他参数', () => {
    const selfContained = parseDirectorCompletion(block(deck), 'prism-aurora');
    assert.equal(selfContained.patch.foregroundMode, 'minimal-cinema');
    assert.deepEqual(selfContained.patch.custom3dScene, deck);
    assert.equal(parseDirectorCompletion(block(deck), 'custom-3d').patch.foregroundMode, undefined);

    const inline = parseDirectorCompletion(action('custom-3d', { aspectRatio: '9:16', custom3dScene: deck }));
    assert.equal(inline.rejectedActions, undefined);
    assert.equal(inline.patch.aspectRatio, '9:16');
    assert.deepEqual(inline.patch.custom3dScene, deck);
    const invalidSource = { nodes: [{ kind: 'box', material: { url: 'https://invalid.example/a' } }] };
    const rejected = parseDirectorCompletion(action('custom-3d', { custom3dScene: invalidSource }));
    assert.equal(rejected.patch, null);
    assert.match(rejected.rejectedActions[0].detail, /material\.url/);
    assert.deepEqual(JSON.parse(rejected.scene3dRepairSource), invalidSource);
  });

  it('3D 整曲分镜复用原有舞台，首次创建时仅解析一份模型', () => {
    const detected = [
      { id: 'v1', kind: 'verse', label: '主歌', startSec: 0, endSec: 5, avgEnergy: 0.3, peakBass: 0.4 },
    ];
    const body = JSON.stringify({
      sections: [{ id: 'v1', camera3dPatch: { fov: 90, lightIntensity: 1.25, unknown: 7 } }],
    });
    const options = {
      storyboardMode: 'song-custom-3d',
      currentScene: { ...SAMPLE_SCENE, shaderId: 'custom-3d', custom3dScene: deck },
    };
    const reused = parseStoryboardPlanCompletion(body, detected, false, options);
    assert.equal(reused.custom3dScene, undefined);
    assert.deepEqual(reused.sections[0].scenePatch, {
      shaderId: 'custom-3d',
      camera3dPatch: { fov: 75, lightIntensity: 1.25 },
    });
    const fresh = parseStoryboardPlanCompletion(body + block(deck), detected, false, {
      ...options,
      currentScene: SAMPLE_SCENE,
    });
    assert.deepEqual(fresh.custom3dScene, deck);
    assert.equal(
      parseStoryboardPlanCompletion(body, detected, false, { ...options, currentScene: SAMPLE_SCENE }),
      null
    );
  });
});
