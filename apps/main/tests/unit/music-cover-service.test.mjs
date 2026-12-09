import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  buildMoodSearchQuery,
  detectImageMime,
  extractEmbeddedCoverFromBuffer,
  resolveMusicCover,
} = require('../../dist/core/music-cover-service.js');
const { parseCoverPlacementAdvice } = require('../../dist/agent/modules/director-prompt.js');

/**
 * 构造最小合法 PNG 魔数字节流（含完整 8 字节 PNG 头）
 */
const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x01,
]);

/**
 * 构造最小合法 JPEG 魔数字节流
 */
const SAMPLE_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0xff, 0xd9,
]);

/**
 * 编码 28 位 ID3v2 synchsafe 整数
 */
const encodeSynchsafe = (value) =>
  Buffer.from([(value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f]);

/**
 * 构造单个 MP4/M4A box（4 字节大端长度 + 4 字节类型 + 载荷）
 */
const makeMp4Box = (type, payload) => {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, payload]);
};

describe('主进程 4 级零 Key 智能封面解析服务（music-cover-service）', () => {
  it('能按文件魔数精准识别 JPEG / PNG / WebP 并拦截非位图伪装载荷', () => {
    assert.equal(detectImageMime(SAMPLE_PNG_BYTES), 'image/png');
    assert.equal(detectImageMime(SAMPLE_JPEG_BYTES), 'image/jpeg');
    assert.equal(
      detectImageMime(Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1')),
      'image/webp'
    );
    assert.equal(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(detectImageMime(Buffer.from('<html>not image</html>')), null);
  });

  it('能原生二进制解析 MP3 ID3v2.3 APIC 内嵌专辑封面', () => {
    const apicPayload = Buffer.concat([
      Buffer.from([0x03]), // UTF-8
      Buffer.from('image/png\0', 'latin1'),
      Buffer.from([0x03]), // Front Cover
      Buffer.from('Cover\0', 'utf8'),
      SAMPLE_PNG_BYTES,
    ]);
    const frameHeader = Buffer.alloc(10);
    frameHeader.write('APIC', 0, 4, 'ascii');
    frameHeader.writeUInt32BE(apicPayload.length, 4);

    const id3Header = Buffer.concat([
      Buffer.from('ID3', 'ascii'),
      Buffer.from([3, 0, 0]),
      encodeSynchsafe(frameHeader.length + apicPayload.length),
    ]);
    const mp3Mock = Buffer.concat([id3Header, frameHeader, apicPayload]);

    const extracted = extractEmbeddedCoverFromBuffer(mp3Mock, '.mp3');
    assert.ok(extracted);
    assert.equal(extracted.mime, 'image/png');
    assert.deepEqual(Buffer.from(extracted.bytes), SAMPLE_PNG_BYTES);
  });

  it('能原生二进制解析 FLAC METADATA_BLOCK_PICTURE（块类型 6）内嵌封面', () => {
    const mimeBuf = Buffer.from('image/jpeg', 'ascii');
    const descBuf = Buffer.from('Front', 'utf8');
    const picBlock = Buffer.alloc(4 + 4 + mimeBuf.length + 4 + descBuf.length + 16 + 4 + SAMPLE_JPEG_BYTES.length);
    let pos = 0;
    picBlock.writeUInt32BE(3, pos);
    pos += 4;
    picBlock.writeUInt32BE(mimeBuf.length, pos);
    pos += 4;
    mimeBuf.copy(picBlock, pos);
    pos += mimeBuf.length;
    picBlock.writeUInt32BE(descBuf.length, pos);
    pos += 4;
    descBuf.copy(picBlock, pos);
    pos += descBuf.length;
    pos += 16; // width/height/depth/colors
    picBlock.writeUInt32BE(SAMPLE_JPEG_BYTES.length, pos);
    pos += 4;
    SAMPLE_JPEG_BYTES.copy(picBlock, pos);

    const blockHeader = Buffer.from([
      0x80 | 6, // isLast + PICTURE
      (picBlock.length >> 16) & 0xff,
      (picBlock.length >> 8) & 0xff,
      picBlock.length & 0xff,
    ]);
    const flacMock = Buffer.concat([Buffer.from('fLaC', 'ascii'), blockHeader, picBlock]);

    const extracted = extractEmbeddedCoverFromBuffer(flacMock, '.flac');
    assert.ok(extracted);
    assert.equal(extracted.mime, 'image/jpeg');
    assert.deepEqual(Buffer.from(extracted.bytes), SAMPLE_JPEG_BYTES);
  });

  it('能原生递归解析 M4A/MP4 moov -> udta -> meta -> ilst -> covr 内嵌封面', () => {
    const dataBox = makeMp4Box('data', Buffer.concat([Buffer.alloc(8), SAMPLE_PNG_BYTES]));
    const covrBox = makeMp4Box('covr', dataBox);
    const ilstBox = makeMp4Box('ilst', covrBox);
    const metaBox = makeMp4Box('meta', Buffer.concat([Buffer.alloc(4), ilstBox]));
    const udtaBox = makeMp4Box('udta', metaBox);
    const moovBox = makeMp4Box('moov', udtaBox);
    const ftypBox = makeMp4Box('ftyp', Buffer.from('M4A \x00\x00\x00\x00', 'latin1'));
    const m4aMock = Buffer.concat([ftypBox, moovBox]);

    const extracted = extractEmbeddedCoverFromBuffer(m4aMock, '.m4a');
    assert.ok(extracted);
    assert.equal(extracted.mime, 'image/png');
    assert.deepEqual(Buffer.from(extracted.bytes), SAMPLE_PNG_BYTES);
  });

  it('第 1 级离线瀑布流能优先读取音频同目录同名封面图并生成合法 Data URL', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-cover-unit-'));
    try {
      const wavPath = join(dir, 'midnight-demo.wav');
      const pngPath = join(dir, 'midnight-demo.png');
      await writeFile(wavPath, Buffer.alloc(64));
      await writeFile(pngPath, SAMPLE_PNG_BYTES);

      const resolved = await resolveMusicCover({
        localPath: wavPath,
        trackTitle: '午夜海浪',
        artist: 'PrismReel',
        allowOnline: false,
      });

      assert.equal(resolved.source, 'sibling');
      assert.ok(resolved.primary);
      assert.equal(resolved.candidates.length, 1);
      assert.ok(resolved.primary.dataUrl.startsWith('data:image/png;base64,'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('能将中文歌曲意象映射为英文摄影搜索词，并安全解析 AI 导演封面择位 JSON', () => {
    const rainQuery = buildMoodSearchQuery('', '雨夜霓虹小样', '');
    assert.match(rainQuery, /rainy|neon/i);

    const englishQuery = buildMoodSearchQuery('misty cyberpunk skyline minimal');
    assert.equal(englishQuery, 'misty cyberpunk skyline minimal');

    const advice = parseCoverPlacementAdvice(
      '```json\n{"style":"corner-badge","anchor":"top-left","xRatio":0.16,"yRatio":0.22,"scale":0.95,"moodQuery":"cosmic nebula minimal","reason":"避开中心黑洞奇点"}\n```'
    );
    assert.ok(advice);
    assert.equal(advice.style, 'corner-badge');
    assert.equal(advice.placement.anchor, 'top-left');
    assert.equal(advice.advisor, 'ai-director');
    assert.equal(advice.moodQuery, 'cosmic nebula minimal');
  });
});
