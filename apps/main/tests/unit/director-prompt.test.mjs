import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  buildGlslRepairMessages,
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
    assert.ok(systemPrompt.includes('scene-json'));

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

    const repairMessages = buildGlslRepairMessages(
      '画一片樱花雨',
      '#version 300 es\nvoid main(){ float x = 1 + 0.5; }',
      "ERROR: 0:2: '+' : wrong operand types",
      SAMPLE_SCENE
    );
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
});
