import type { MusicVisualShaderId } from '@prism-reel/shared';

/**
 * 内置着色器键名联合类型（排除自定义 AI GLSL 模式）
 */
export type BuiltinMusicShaderId = Exclude<MusicVisualShaderId, 'custom'>;

/**
 * 全屏三角形顶点着色器（单三角形覆盖整幅画布，避免两三角形接缝与多余顶点开销）
 */
export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * 6 套首发电影级 WebGL2 GLSL 300 es 片段着色器注册表
 *
 * 所有内置与未来 AI 生成着色器共用同一套音频驱动 Uniform 接口：
 * - `uRes`：画布像素宽高
 * - `uTime`：确定性渲染时间戳（秒）
 * - `uBass / uMid / uHigh / uBeat`：低/中/高频能量与鼓点冲击（0~1）
 * - `uPan`：8D 声场左右方位（-1~1）
 * - `uBright`：全局亮度与响应系数
 * - `uC0 / uC1 / uC2`：场景暗底 / 中调 / 辉光三阶色板
 */
export const BUILTIN_FRAGMENT_SHADERS: Record<BuiltinMusicShaderId, string> = {
  'ocean-glow': `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float waveHeight(vec2 p) {
  float t = uTime * 0.45;
  float amp = 1.65 + uBass * 1.15 + uBeat * 0.25;
  float swell = sin((p.x + p.y) * 0.042 + t * 0.65) * 1.9;
  float w1 = sin(p.x * 0.095 + t * 1.55 + swell) * 0.62;
  float w2 = sin(p.y * 0.145 - t * 1.15 + cos(p.x * 0.05 + t * 0.4) * 1.3) * 0.52;
  float w3 = sin((p.x * 0.16 - p.y * 0.12) + t * 1.85) * 0.24;
  float w4 = cos((p.x * 0.31 + p.y * 0.27) - t * 2.2) * (0.09 + uMid * 0.08 + uHigh * 0.04);
  return (w1 + w2 + w3 + w4) * amp;
}

vec3 waveNormal(vec2 p, float dist) {
  float e = 0.08 + dist * 0.0015;
  float hL = waveHeight(p - vec2(e, 0.0));
  float hR = waveHeight(p + vec2(e, 0.0));
  float hD = waveHeight(p - vec2(0.0, e));
  float hU = waveHeight(p + vec2(0.0, e));
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

float starField(vec2 uv) {
  vec2 g = uv * 24.0;
  vec2 id = floor(g);
  vec2 gv = fract(g) - 0.5;
  float n = hash(id);
  if (n < 0.86) return 0.0;
  vec2 offs = vec2(hash(id + 13.7), hash(id + 41.3)) - 0.5;
  float d = length(gv - offs * 0.65);
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.8 + n * 3.0) + n * 50.0);
  return smoothstep(0.09, 0.0, d) * twinkle;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = vec3(uPan * 4.5, 13.5, 0.0);
  float pitch = -0.24 + uBass * 0.018;
  float yaw = uPan * 0.16;
  vec3 rd = normalize(vec3(uv.x, uv.y, 1.42));
  mat2 mp = mat2(cos(pitch), -sin(pitch), sin(pitch), cos(pitch));
  rd.yz = mp * rd.yz;
  mat2 my = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw));
  rd.xz = my * rd.xz;

  vec3 sunDir = normalize(vec3(uPan * 0.85, 0.2 + uBass * 0.04, 1.0));
  float horizonGrad = pow(clamp(1.0 - max(rd.y, 0.0) * 2.5, 0.0, 1.0), 2.4);
  vec3 skyCol = mix(uC0 * 0.28, uC1 * 0.68, horizonGrad);
  float sunHalo = pow(max(dot(rd, sunDir), 0.0), 10.0);
  float sunCore = pow(max(dot(rd, sunDir), 0.0), 180.0);
  skyCol += uC2 * sunHalo * (0.52 + uBass * 0.36 + uBeat * 0.12) + vec3(0.96, 1.0, 0.98) * sunCore * 0.95;

  if (rd.y > 0.015) {
    skyCol += vec3(0.86, 0.97, 1.0) * starField(rd.xz / (rd.y + 0.18)) * smoothstep(0.015, 0.2, rd.y) * 0.75;
  }

  vec3 col = skyCol;
  if (rd.y < 0.01) {
    float dist = 0.0;
    float prevDist = 0.0;
    bool hit = false;
    for (int i = 0; i < 96; i++) {
      vec3 p = ro + rd * dist;
      float d = p.y - waveHeight(p.xz);
      if (d <= 0.004 * dist + 0.01) {
        hit = true;
        break;
      }
      prevDist = dist;
      dist += max(d * 0.36, 0.05 + dist * 0.004);
      if (dist > 280.0) break;
    }
    if (hit) {
      float lo = prevDist;
      float hi = dist;
      for (int j = 0; j < 6; j++) {
        float mid = 0.5 * (lo + hi);
        vec3 pm = ro + rd * mid;
        if (pm.y - waveHeight(pm.xz) > 0.0) lo = mid;
        else hi = mid;
      }
      dist = 0.5 * (lo + hi);
      vec3 pos = ro + rd * dist;
      vec3 N = waveNormal(pos.xz, dist);
      vec3 V = -rd;
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.2);
      float diff = clamp(dot(N, sunDir) * 0.5 + 0.5, 0.0, 1.0);
      vec3 H = normalize(sunDir + V);
      float spec = pow(max(dot(N, H), 0.0), 72.0) * (1.4 + uBass * 1.1 + uBeat * 0.3);
      float sheen = pow(max(dot(N, H), 0.0), 12.0) * 0.46;

      vec3 waterBase = mix(uC0 * 0.32, uC1 * 0.92, diff * diff * (3.0 - 2.0 * diff));
      vec3 waterCol = waterBase + uC2 * (fresnel * 0.78 + sheen) + vec3(0.95, 1.0, 0.99) * spec;
      float fog = 1.0 - exp(-dist * 0.012);
      col = mix(waterCol, skyCol, clamp(fog, 0.0, 1.0));
    }
  }

  float vig = smoothstep(1.38, 0.26, length(uv * vec2(0.86, 1.05)));
  col *= (0.44 + 0.56 * vig) * uBright;
  col += (hash(gl_FragCoord.xy + fract(uTime) * 71.0) - 0.5) * 0.025;
  col = col / (col + vec3(0.82));
  outColor = vec4(pow(max(col, 0.0), vec3(0.92)), 1.0);
}`,

  'prism-aurora': `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.22;
  vec2 p = uv * 2.1 + vec2(uPan * 0.55, 0.0);

  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3 - t * 0.8)));
  vec2 r = vec2(
    fbm(p + 3.4 * q + vec2(1.7 + uBass * 0.55, 9.2 + t * 0.6)),
    fbm(p + 3.4 * q + vec2(8.3 - t * 0.5, 2.8 + uMid * 0.4 + uHigh * 0.15))
  );
  float f = fbm(p + 3.2 * r);

  float fx = fbm(p + 3.2 * r + vec2(0.03, 0.0)) - f;
  float fy = fbm(p + 3.2 * r + vec2(0.0, 0.03)) - f;
  vec3 N = normalize(vec3(-fx * 18.0, -fy * 18.0, 1.0));
  vec3 L = normalize(vec3(uPan * 0.9, 0.45, 0.8));
  float spec = pow(max(dot(N, L), 0.0), 14.0);

  vec3 col = mix(uC0 * 0.45, uC1 * 1.1, smoothstep(0.18, 0.82, f));
  col = mix(col, uC2 * 1.25, smoothstep(0.35, 0.92, length(q) * 0.72) * (0.55 + uBass * 0.45 + uBeat * 0.15));
  col += (uC2 * 0.65 + vec3(0.28, 0.32, 0.4)) * spec * (0.45 + uBass * 0.5);

  float orb = exp(-length(uv - vec2(uPan * 0.42, 0.08)) * 2.3);
  col += uC2 * orb * (0.34 + uBass * 0.42 + uBeat * 0.16);

  float vig = smoothstep(1.35, 0.2, length(uv * vec2(0.85, 1.0)));
  col *= (0.42 + 0.58 * vig) * uBright;
  col += (hash(gl_FragCoord.xy + fract(uTime) * 53.0) - 0.5) * 0.025;
  col = col / (col + vec3(0.88));
  outColor = vec4(col, 1.0);
}`,

  'rain-glass': `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 bokehDisc(vec2 uv, vec2 pos, float radius, vec3 tint, float intensity) {
  float d = length(uv - pos);
  float fill = smoothstep(radius, radius * 0.18, d);
  float rim = smoothstep(radius * 1.06, radius * 0.80, d) - smoothstep(radius * 0.78, radius * 0.45, d);
  float halo = exp(-d * d / max(radius * radius * 2.8, 0.0005));
  return tint * (fill * 0.40 + rim * 0.28 + halo * 0.34) * intensity;
}

vec3 sampleRainyCity(vec2 uv, float blur) {
  float horizon = -0.06;
  vec2 parallaxUv = uv + vec2(uPan * 0.07, 0.0);

  // 雨夜天际与远处城市柔雾
  float skyT = clamp((parallaxUv.y - horizon) * 1.65, 0.0, 1.0);
  vec3 skyCol = mix(uC1 * 0.64 + vec3(0.05, 0.04, 0.09), uC0 * 0.32, pow(skyT, 0.72));

  // 柔和虚化的远景城市天际线剪影（消除垂直硬边界）
  float bldgF = (parallaxUv.x + 2.0) * 6.5;
  float bldgI = floor(bldgF);
  float bldgT = smoothstep(0.18, 0.82, fract(bldgF));
  float bldgH =
    horizon + 0.08 + mix(hash12(vec2(bldgI, 3.1)), hash12(vec2(bldgI + 1.0, 3.1)), bldgT) * 0.22;
  float edgeSoft = mix(0.035, 0.095, blur);
  float skylineMask = smoothstep(bldgH + edgeSoft, bldgH - edgeSoft, parallaxUv.y) * step(horizon - 0.02, parallaxUv.y);
  skyCol = mix(skyCol, uC0 * 0.24, skylineMask * 0.45);

  // 湿润沥青路面与纵向拉丝倒影
  float roadMask = smoothstep(horizon + 0.04, horizon - 0.04, parallaxUv.y);
  vec3 roadCol = mix(uC1 * 0.36, uC0 * 0.16, clamp((horizon - parallaxUv.y) * 2.2, 0.0, 1.0));
  vec3 col = mix(skyCol, roadCol, roadMask);

  // 集中在视平线与街道层的真实大光圈景深焦外光斑
  vec3 warmAmber = vec3(1.0, 0.68, 0.34);
  vec3 coolCyan = vec3(0.32, 0.80, 0.96);
  vec3 neonRose = mix(uC2, vec3(0.96, 0.44, 0.72), 0.42);

  for (int i = 0; i < 15; i++) {
    float fi = float(i);
    vec2 rnd = hash22(vec2(fi * 1.73, 5.19));
    float lx = (rnd.x * 1.68 - 0.84) + sin(uTime * 0.12 + fi) * 0.02;
    float ly = horizon + (rnd.y * 0.42 - 0.09);
    float baseSize = 0.018 + hash12(vec2(fi, 9.7)) * 0.036;
    float radius = mix(baseSize * 0.70, baseSize * 2.35, blur) + uBass * 0.009 + uBeat * 0.005;

    vec3 tint = warmAmber;
    if (mod(fi, 3.0) > 1.5) tint = neonRose;
    else if (mod(fi, 3.0) > 0.5) tint = coolCyan;

    float pulse = 0.80 + 0.20 * sin(uTime * (0.7 + rnd.x * 1.1) + fi) + uBass * 0.28 + uMid * 0.10;
    col += bokehDisc(parallaxUv, vec2(lx, ly), radius, tint, pulse * 0.54);

    // 湿润路面的柔和水波倒影柱
    if (parallaxUv.y < horizon + 0.03) {
      float reflY = horizon - abs(ly - horizon) * 0.92;
      float ripple = (smoothNoise(vec2(parallaxUv.x * 12.0, parallaxUv.y * 30.0 + uTime * 0.35)) - 0.5) * 0.045;
      float dx = abs(parallaxUv.x - lx + ripple) / max(radius * 0.78, 0.018);
      float dy = abs(parallaxUv.y - reflY) / max(radius * 3.8, 0.10);
      float streak = exp(-(dx * dx + dy * dy * 0.72));
      col += tint * streak * roadMask * pulse * 0.28;
    }
  }

  float sweep = exp(-pow((parallaxUv.x - uPan * 0.48) * 2.0, 2.0)) * (0.14 + uBass * 0.16);
  col += mix(uC2, warmAmber, 0.38) * sweep;

  return col;
}

float staticMicroDrops(vec2 uv, float t) {
  vec2 st = uv * 22.0;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;
  vec2 n = hash22(id);
  vec2 offset = (n - 0.5) * 0.58;
  float d = length(gv - offset);
  float fade = fract(t * 0.03 + n.x);
  float lifecycle = smoothstep(0.0, 0.18, fade) * smoothstep(1.0, 0.62, fade);
  float size = 0.09 + n.y * 0.11;
  return smoothstep(size, size * 0.25, d) * lifecycle * step(0.56, n.x);
}

vec2 slidingRainLayer(vec2 uv, float t, float scale) {
  vec2 aspect = vec2(2.0, 1.0);
  vec2 st = uv * scale * aspect;
  st.y += t * 0.24;
  vec2 id = floor(st);
  float n = hash12(id);
  t += n * 6.28318;

  vec2 gv = fract(st) - 0.5;
  float y = -sin(t + sin(t + sin(t) * 0.5)) * 0.42;
  float wiggle = sin(uv.y * 12.0 + sin(uv.y * 24.0) * 0.5 + n * 18.0);
  float x = (n - 0.5) * 0.62 + wiggle * (0.11 - abs(n - 0.5) * 0.14);

  vec2 dropVec = (gv - vec2(x, y)) / aspect;
  float drop = smoothstep(0.056, 0.014, length(dropVec));

  vec2 trailPos = (gv - vec2(x, t * 0.24)) / aspect;
  trailPos.y = (fract(trailPos.y * 6.5) - 0.5) / 6.5;
  float trailBeads = smoothstep(0.022, 0.005, length(trailPos));
  float aboveDrop = smoothstep(-0.02, 0.03, gv.y - y);
  float topFade = smoothstep(0.48, y, gv.y);
  trailBeads *= aboveDrop * topFade;

  float fogTrail = smoothstep(0.052, 0.012, abs(dropVec.x)) * aboveDrop * topFade * 0.85;
  return vec2(max(drop, trailBeads * 0.62), max(drop, fogTrail));
}

vec2 evaluateGlassDrops(vec2 uv, float t) {
  float micro = staticMicroDrops(uv, t) * 0.48;
  vec2 layer1 = slidingRainLayer(uv, t * 0.70, 3.2);
  vec2 layer2 = slidingRainLayer(uv * 1.16 + vec2(1.73, 0.41), t * 0.92, 4.8) * vec2(0.72, 0.68);
  float height = max(max(micro, layer1.x), layer2.x);
  float clearMask = clamp(max(layer1.y, layer2.y) + micro * 0.4, 0.0, 1.0);
  return vec2(height, clearMask);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.72;

  vec2 dropInfo = evaluateGlassDrops(uv, t);
  float eps = 0.0032;
  float hX = evaluateGlassDrops(uv + vec2(eps, 0.0), t).x - dropInfo.x;
  float hY = evaluateGlassDrops(uv + vec2(0.0, eps), t).x - dropInfo.x;
  vec2 normal2d = vec2(hX, hY) * 11.5;

  // 凝雾玻璃与清晰水痕双层采景，水珠呈晶莹剔透折射而非暗点
  float localBlur = mix(0.88, 0.08, dropInfo.y);
  vec2 refractedUv = uv - normal2d * 0.22;
  vec3 col = sampleRainyCity(refractedUv, localBlur);

  vec3 mistTint = mix(uC0 * 0.46, uC1 * 0.56, 0.48) + vec3(0.025, 0.03, 0.05);
  col = mix(col, mistTint, (1.0 - dropInfo.y) * 0.14);

  // 柔和晶莹水珠顶边高光与极轻底部边缘阴影
  vec3 n3 = normalize(vec3(normal2d, 0.48));
  vec3 keyLight = normalize(vec3(0.36 + uPan * 0.35, 0.72, 0.60));
  float spec = pow(max(dot(n3, keyLight), 0.0), 22.0) * smoothstep(0.08, 0.48, dropInfo.x);
  float rimShadow = clamp(-normal2d.y * 0.24, 0.0, 0.12) * smoothstep(0.10, 0.45, dropInfo.x);
  col = col * (1.0 - rimShadow) + mix(vec3(0.95, 0.97, 1.0), uC2, 0.22) * spec * 0.82;
  col += col * smoothstep(0.15, 0.75, dropInfo.x) * 0.14;

  float vig = smoothstep(1.40, 0.26, length(uv * vec2(0.84, 1.04)));
  col *= (0.48 + 0.52 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 43.0) - 0.5) * 0.018;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`,

  'vinyl-orbit': `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.04 + vec2(3.1, 7.4);
    a *= 0.5;
  }
  return v;
}

vec3 sampleLensedCosmos(vec3 dir) {
  vec3 bg = uC0 * 0.22;
  vec2 sph = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0)));

  // 极淡银河尘埃带
  float band = exp(-pow(dir.y * 2.4 + dir.x * 0.35, 2.0) * 4.5);
  float dust = fbm2(sph * vec2(2.6, 4.2));
  bg += mix(uC1 * 0.12, uC2 * 0.06, dust) * band * dust;

  // 多尺度清晰深空星点（随引力弯曲自动呈现透镜畸变）
  vec3 g1 = dir * 95.0;
  vec3 id1 = floor(g1);
  vec3 f1 = fract(g1) - 0.5;
  float r1 = hash13(id1);
  if (r1 > 0.90) {
    vec3 offs = vec3(hash13(id1 + 5.1), hash13(id1 + 17.3), hash13(id1 + 31.7)) - 0.5;
    float d = length(f1 - offs * 0.52);
    float tw = 0.68 + 0.32 * sin(uTime * (1.8 + r1 * 3.0) + r1 * 50.0);
    float s = smoothstep(0.16, 0.0, d) * tw;
    vec3 starTint = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.88, 0.70), fract(r1 * 29.0));
    bg += starTint * s * 0.95;
  }

  vec3 g2 = dir * 165.0;
  vec3 id2 = floor(g2);
  vec3 f2 = fract(g2) - 0.5;
  float r2 = hash13(id2 + 73.0);
  if (r2 > 0.93) {
    float d2 = length(f2);
    bg += vec3(0.85, 0.9, 1.0) * smoothstep(0.14, 0.0, d2) * 0.55;
  }

  return bg;
}

vec4 sampleAccretionPlane(vec3 hitPos, vec3 rayDir, float distToCenter) {
  const float R_IN = 1.62;
  const float R_OUT = 5.45;
  if (distToCenter < R_IN || distToCenter > R_OUT) {
    return vec4(0.0);
  }

  float radialT = (distToCenter - R_IN) / (R_OUT - R_IN);
  float innerEdge = smoothstep(0.0, 0.08, radialT);
  float outerFade = pow(clamp(1.0 - radialT, 0.0, 1.0), 1.65);

  // 开普勒差速旋转 + 极坐标流体丝带（彻底告别单调同心圆）
  float angle = atan(hitPos.z, hitPos.x);
  float spin = uTime * (0.85 / pow(distToCenter, 0.85));
  float spiralA = angle + spin + 2.4 / max(distToCenter, 1.0);
  vec2 swirlUv = vec2(cos(spiralA), sin(spiralA)) * (distToCenter * 0.72);

  float streak1 = fbm2(swirlUv * 1.35 + vec2(distToCenter * 0.95, -uTime * 0.14));
  float streak2 = fbm2(vec2(spiralA * 2.0, log(distToCenter) * 4.2 - uTime * 0.20));
  float fineRings = 0.70 + 0.30 * sin(distToCenter * 9.5 - uTime * 1.05 + streak1 * 4.5);
  float density = innerEdge * outerFade * (0.34 + 0.66 * streak1) * (0.50 + 0.50 * streak2) * fineRings;

  // 相对论多普勒聚束：顺行侧炽热白金，退行侧深熔铜红
  vec3 vel = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
  float doppler = dot(vel, -rayDir) + uPan * 0.24;
  float beaming = clamp(1.0 + doppler * 0.62, 0.36, 1.78);

  float temp = clamp((1.0 - radialT) * 1.08 + streak1 * 0.32 + uBass * 0.22, 0.0, 1.0);
  vec3 col = mix(uC1 * 0.95, uC2 * 1.30, smoothstep(0.08, 0.68, temp));
  col = mix(col, vec3(1.0, 0.96, 0.86) * 1.55, smoothstep(0.68, 1.0, temp) * (0.58 + uBeat * 0.32));

  float energy = (1.12 + uBass * 0.48 + uMid * 0.18 + uBeat * 0.26) * beaming;
  float alpha = clamp(density * 1.38, 0.0, 0.92);
  return vec4(col * energy * alpha, alpha);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  // 10° 电影倾斜构图，星环斜掠深空
  float roll = -0.17;
  mat2 mRoll = mat2(cos(roll), -sin(roll), sin(roll), cos(roll));
  vec2 ruv = mRoll * uv;

  // 拉远电影长焦构图，完整框入漆黑视界球、上下双拱金环与深空星海
  vec3 ro = vec3(uPan * 1.55, 2.25 + uBass * 0.08, -18.2);
  vec3 target = vec3(0.0, -0.02, 0.0);
  vec3 forward = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 up = cross(forward, right);
  vec3 rd = normalize(forward * 1.92 + right * ruv.x + up * ruv.y);

  const float R_HORIZON = 1.02;
  vec3 pos = ro;
  vec3 dir = rd;
  vec3 hVec = cross(pos, dir);
  float h2 = dot(hVec, hVec);

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  float minRadius = 100.0;
  bool absorbed = false;

  for (int i = 0; i < 104; i++) {
    float r = length(pos);
    minRadius = min(minRadius, r);
    if (r < R_HORIZON) {
      absorbed = true;
      break;
    }
    if (r > 28.0) {
      break;
    }

    // 精细自适应测地线步长，彻底消除光子环边缘锯齿噪点
    float stepSize = clamp(r * 0.056, 0.030, 0.38);
    vec3 prevPos = pos;

    // 精确广义相对论零测地线加速度：d²r/dλ² = -1.5 * h² * r / |r|^5
    float r5 = r * r * r * r * r + 0.001;
    vec3 accel = -1.5 * h2 * pos / r5;
    dir = normalize(dir + accel * stepSize);
    pos += dir * stepSize;

    // 赤道面（y = 0）精确线性求交，渲染零条纹的炽热旋转吸积盘（正面盘 + 引力弯曲上下拱）
    if ((prevPos.y > 0.0 && pos.y <= 0.0) || (prevPos.y < 0.0 && pos.y >= 0.0)) {
      float frac = prevPos.y / (prevPos.y - pos.y);
      vec3 hitPos = mix(prevPos, pos, frac);
      float hitR = length(hitPos);
      vec4 disk = sampleAccretionPlane(hitPos, dir, hitR);
      if (disk.a > 0.001) {
        accum += disk.rgb * transmittance;
        transmittance *= (1.0 - disk.a * 0.80);
        if (transmittance < 0.02) {
          break;
        }
      }
    }
  }

  // 紧贴光子球（r ≈ 1.54）的顺滑暖金爱因斯坦细环与柔和引力大气辉光
  float photonRing = exp(-abs(minRadius - 1.54) * 18.0) * (0.95 + uBass * 0.48 + uBeat * 0.30);
  accum += mix(uC2, vec3(1.0, 0.95, 0.85), 0.55) * photonRing * transmittance * (absorbed ? 0.12 : 1.0);

  vec3 col = accum;
  if (!absorbed) {
    col += sampleLensedCosmos(dir) * transmittance;
  }

  float haloRing = exp(-abs(length(ruv) - 0.25) * 8.0) * (0.16 + uBass * 0.14 + uHigh * 0.05);
  col += uC1 * haloRing * (absorbed ? 0.04 : 0.9);

  float vig = smoothstep(1.45, 0.30, length(uv * vec2(0.84, 1.04)));
  col *= (0.55 + 0.45 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 47.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`,

  'sonic-terrain': `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 计算某条 3D 音频频谱山脊在世界坐标 (wx, wz) 处的瞬时声压高度
float sampleWaveRidge(float wx, float wz, float t) {
  // 对称多频段声场包络：中央低频主峰 + 中频双翼谐波 + 高频外缘余波
  float absX = abs(wx);
  float bassEnv = exp(-wx * wx * 0.095);
  float midEnv = exp(-pow(absX - 2.35, 2.0) * 0.36) * 0.68;
  float highEnv = exp(-pow(absX - 4.35, 2.0) * 0.44) * 0.30;
  float bandEnv = bassEnv + midEnv + highEnv;

  // 行级节拍律动：历史波形片从远端地平线持续推进至镜头前
  float rowId = floor(wz * 1.92);
  float rowRand = hash11(rowId * 1.37 + 4.1);
  float kickBeat = pow(0.5 + 0.5 * cos(wz * 1.18 - t * 1.85), 4.0);
  float beatPulse = 0.58 + 0.42 * kickBeat + rowRand * 0.22;

  // 锐利谐波峰（Ridged Harmonic Spikes）：还原真实音频示波器与频谱瞬态尖峰
  float phaseA = wz * 0.62 - t * 1.45 + rowRand * 2.4;
  float phaseB = wz * 1.08 + t * 2.15 - rowRand * 3.1;
  float spikeLow = pow(max(0.0, 1.0 - abs(sin(wx * 0.92 + phaseA))), 2.6);
  float spikeMid = pow(max(0.0, 1.0 - abs(sin(wx * 2.15 - phaseB))), 3.4);
  float spikeHigh = pow(0.5 + 0.5 * sin(wx * 4.85 + wz * 1.65 - t * 3.8), 2.5);

  float flowNoise = noise2(vec2(wx * 0.72, wz * 0.54));
  float detailNoise = noise2(vec2(wx * 2.05 + 11.4, wz * 1.15 - t * 0.4));

  float bassH = (0.36 + uBass * 0.88 + uBeat * 0.48) * bassEnv * beatPulse * (0.45 + 0.85 * spikeLow) * (0.55 + 0.75 * flowNoise);
  float midH = (0.24 + uMid * 0.68) * (midEnv + bassEnv * 0.42) * spikeMid * (0.42 + 0.88 * detailNoise);
  float highH = (0.06 + uHigh * 0.26) * bandEnv * spikeHigh;

  // 外缘干净衰减回零基线，呈现精密光学仪器轮廓
  float edgeMask = smoothstep(7.4, 1.05, absX);
  return max(bassH + midH + highH, 0.0) * edgeMask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float px = 1.0 / uRes.y;
  float t = uTime;

  const float FOV = 1.06;
  const float CAM_Y = 1.48;
  const float HORIZON_Y = 0.13;

  // 深黑曜石太空暗场：上方高对比度留白，歌词通透清晰
  float skyGrad = clamp((uv.y - HORIZON_Y) * 1.9, 0.0, 1.0);
  vec3 col = mix(uC0 * 0.72 + uC1 * 0.075, uC0 * 0.16, pow(skyGrad, 0.58));

  // 克制的地平线冷蓝大气散射窄带
  float horizonBand = exp(-pow((uv.y - HORIZON_Y) * 9.5, 2.0)) * (0.19 + uBass * 0.14 + uBeat * 0.08);
  col += mix(uC1, uC2, 0.35) * horizonBand;

  // 远空极微弱空间音频全息相位刻度弧（高阶声学仪器感，严格低亮度不抢歌词）
  if (uv.y > HORIZON_Y - 0.02) {
    vec2 hudPos = uv - vec2(uPan * 0.055, HORIZON_Y - 0.08);
    float r = length(hudPos);
    float ang = atan(hudPos.y, hudPos.x);
    float upperMask = smoothstep(HORIZON_Y - 0.01, HORIZON_Y + 0.09, uv.y) * smoothstep(0.54, 0.14, uv.y);

    float arc1 = 1.0 - smoothstep(0.55 * px, 1.55 * px, abs(r - 0.39));
    float arc2 = 1.0 - smoothstep(0.55 * px, 1.55 * px, abs(r - 0.50));
    float tickPhase = abs(fract(ang * 18.0 / 3.14159265 + 0.5) - 0.5);
    float tickMask = smoothstep(0.036, 0.009, tickPhase) * smoothstep(0.016, 0.011, abs(r - 0.445));
    float sweepAng = 1.570796 + sin(t * 0.48) * 0.78 + uPan * 0.35;
    float arcPulse = 0.55 + 0.45 * exp(-pow((ang - sweepAng) * 2.8, 2.0));

    col += mix(uC1, uC2, 0.72) * (arc1 * 0.15 + arc2 * 0.09 + tickMask * 0.18) * upperMask * arcPulse * (0.85 + uHigh * 0.35);

    // 极细腻深空声场尘埃微星点
    vec2 starGrid = (uv + vec2(uPan * 0.02, 0.0)) * 34.0;
    vec2 starCell = floor(starGrid);
    vec2 starF = fract(starGrid) - 0.5;
    float starRnd = hash12(starCell);
    if (starRnd > 0.84) {
      vec2 starOff = (vec2(hash12(starCell + 3.1), hash12(starCell + 8.7)) - 0.5) * 0.65;
      float starDot = smoothstep(0.09, 0.012, length(starF - starOff));
      float twinkle = 0.55 + 0.45 * sin(t * 2.2 + starRnd * 40.0);
      col += uC2 * starDot * twinkle * upperMask * 0.22;
    }
  }

  // 8D 空间激光雷达扫描平面位置
  float radarX = sin(t * 0.58) * 3.4 + uPan * 2.4;

  // 38 层真透视 3D 激光声浪山脊（由远及近绘制，精确暗面遮挡 + 屏幕像素级抗锯齿）
  const int LAYERS = 38;
  const float Z_MIN = 1.72;
  const float Z_STEP = 0.50;
  float scrollZ = fract(t * 1.05) * Z_STEP;
  float baseRowIndex = floor(t * 1.05);

  for (int i = LAYERS - 1; i >= 0; i--) {
    float fi = float(i);
    float z = Z_MIN + fi * Z_STEP - scrollZ;
    if (z < 1.25) continue;

    float depthNorm = clamp((z - Z_MIN) / (float(LAYERS) * Z_STEP), 0.0, 1.0);
    float proj = FOV / z;

    // 精确透视映射：d(wx) / d(uv.x) = z / FOV
    float wx = (uv.x - uPan * 0.055 * (1.0 - depthNorm)) / proj;
    float worldRowZ = (baseRowIndex + fi) * Z_STEP;

    float h = sampleWaveRidge(wx, worldRowZ, t);

    // 中心差分计算屏幕空间真实切线斜率，保证陡峭峰壁激光线均匀锐利
    float duv = px * 1.15;
    float dwx = duv / proj;
    float hLeft = sampleWaveRidge(wx - dwx, worldRowZ, t);
    float hRight = sampleWaveRidge(wx + dwx, worldRowZ, t);

    float baseY = HORIZON_Y - CAM_Y * proj;
    float ridgeY = baseY + h * proj * 1.12;
    float slope = min(abs((hRight - hLeft) * proj * 1.12) / (2.0 * duv), 5.5);
    float aaWidth = px * sqrt(1.0 + slope * slope);

    // 远景大气消隐与近景柔化，彻底消除生硬地平线截断
    float farFog = smoothstep(1.0, 0.16, depthNorm);
    float nearFade = smoothstep(1.25, 1.85, z);
    float layerVis = farFog * nearFade;

    // 1. 实体暗黑遮挡层 + 紧贴山脊下方的全息能量光幕
    float fillMask = smoothstep(ridgeY + aaWidth * 1.1, ridgeY - aaWidth * 1.1, uv.y);
    float belowDist = max(ridgeY - uv.y, 0.0);
    float underCurtain = exp(-belowDist * mix(26.0, 54.0, depthNorm));
    float energy = smoothstep(0.14, 1.05, h);

    // 精确屏幕像素级 1px 纵向 LiDAR 透视经线（无模糊竖条，随远距自动抗摩尔纹消隐）
    const float GRID_X = 0.88;
    float gx = abs(fract(wx / GRID_X + 0.5) - 0.5) * GRID_X;
    float gxPx = gx * proj / px;
    float longWire = (1.0 - smoothstep(0.45, 1.35, gxPx)) * smoothstep(14.5, 3.2, z);
    float wireMask = (underCurtain * 0.55 + (1.0 - energy) * exp(-belowDist * 16.0) * 0.28) * longWire;

    // 频率与能量色域：谷底电光钴蓝 → 坡面冰晶青蓝 → 峰顶电光白 + 极淡全息紫罗兰色散
    vec3 prismAccent = vec3(0.42, 0.36, 1.0);
    vec3 ridgeTint = mix(uC1 * 1.25, uC2 * 1.38, clamp(energy * 0.82 + (1.0 - depthNorm) * 0.18, 0.0, 1.0));
    ridgeTint = mix(ridgeTint, prismAccent * 1.28, smoothstep(0.55, 1.0, depthNorm) * 0.35);

    vec3 bodyCol = mix(uC0 * 0.32, uC0 * 0.58 + uC1 * 0.055, depthNorm);
    bodyCol += ridgeTint * (underCurtain * (0.16 + energy * 0.24 + uBass * 0.10) + wireMask * 0.42) * layerVis;

    col = mix(col, bodyCol, fillMask * smoothstep(1.0, 0.72, depthNorm));

    // 2. 亚像素级抗锯齿激光山脊轮廓线（外缘静谧暗弱，中央声浪峰锐利耀眼）
    float distToCrest = abs(uv.y - ridgeY) / max(aaWidth, px);
    float lineCore = 1.0 - smoothstep(0.38, 1.18, distToCrest);
    float lineHalo = exp(-distToCrest * 0.58);

    // 8D 雷达光束掠过时的瞬态白热高亮
    float radarHit = exp(-pow((wx - radarX) * 1.15, 2.0)) * (0.65 + uBeat * 0.72);
    float wingAtten = mix(0.28, 1.0, smoothstep(0.03, 0.24, h));
    float crestGain = (0.58 + energy * 1.05 + uBass * 0.34 + radarHit * 0.95) * wingAtten * layerVis;

    vec3 coreCol = mix(ridgeTint, vec3(0.92, 0.98, 1.0) * 1.55, clamp(energy * 0.58 + radarHit * 0.55, 0.0, 1.0));
    vec3 haloCol = mix(ridgeTint, prismAccent * 1.15, 0.22);
    col += (coreCol * lineCore * 1.32 + haloCol * lineHalo * 0.24) * crestGain;

    // 3. 音频峰值保持微光节点（Peak-Hold Telemetry Sparks）：仅浮于高能峰顶上方
    if (energy > 0.52 && z > 2.2 && z < 11.5) {
      float nodeCell = floor(wx * 1.45);
      float nodeCenter = (nodeCell + 0.5) / 1.45;
      float nodeSeed = hash12(vec2(nodeCell, baseRowIndex + fi));
      if (nodeSeed > 0.62) {
        float dxPx = abs(wx - nodeCenter) * proj / px;
        float floatOffset = (0.016 + 0.012 * fract(nodeSeed * 9.3)) * proj * 3.2;
        float dyPx = abs(uv.y - (ridgeY + floatOffset)) / px;
        float spark = exp(-(dxPx * dxPx + dyPx * dyPx) * 0.16);
        col += vec3(0.84, 0.96, 1.0) * spark * energy * layerVis * (0.72 + uHigh * 0.45);
      }
    }
  }

  // 轻柔暗角 + 电影级 ACES 色调映射
  float vig = smoothstep(1.45, 0.26, length(uv * vec2(0.82, 1.02)));
  col *= (0.48 + 0.52 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.014;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`,

  'spectrum-matrix': `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

const float CELL = 0.9;
const float HALF_COLS = 14.0;
const float Z_FAR = 40.0;
const float MAX_H = 5.2;
const float BAR_HALF = 0.27;

// 声谱瀑布整体沿 +Z 匀速后移的偏移量（每行内容固定，新行从镜头前方升起）
float gScroll;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 频率归一化坐标：0 为中央低音，1 为两翼高频（左右镜像对称频谱）
float freqOf(vec2 cell) {
  return clamp((abs(cell.x + 0.5) - 0.5) / (HALF_COLS - 1.0), 0.0, 1.0);
}

// 单根频谱柱高度：合成频谱包络 + 旋律峰游走 + 实时三频能量（越靠近镜头的新行响应越强）
float barHeight(vec2 cell) {
  float f = freqOf(cell);
  float tk = cell.y * 0.21;
  float base = noise2(vec2(f * 3.2, tk)) * 0.7 + noise2(vec2(f * 9.0 + 5.0, tk * 1.7)) * 0.3;
  float melody = exp(-pow((f - (0.45 + 0.3 * sin(cell.y * 0.17))) * 6.0, 2.0));
  float env = mix(1.0, 0.38, pow(f, 0.8));
  // 历史行中每 4 行一次的底鼓脉冲，让声谱瀑布呈现清晰的节拍韵律
  float kick = pow(0.5 + 0.5 * cos(cell.y * 1.5708), 6.0) * pow(1.0 - f, 2.0);
  float shape = env * (pow(base, 2.2) * 2.0 + melody * 0.5) + kick * 0.55;

  float zc = (cell.y + 0.5) * CELL + gScroll;
  float live = exp(-max(zc, 0.0) * 0.07);
  float band = mix(mix(uBass, uMid, smoothstep(0.0, 0.45, f)), uHigh, smoothstep(0.45, 1.0, f));
  float h = 0.1 + shape * 2.3 * (0.65 + band * 1.7 * live) + uBeat * env * live * 0.7;
  float rise = smoothstep(0.0, 3.0, zc) * smoothstep(Z_FAR, Z_FAR - 6.0, zc);
  return min(h, 4.6) * rise + 0.02;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

vec3 freqColor(float f) {
  return mix(uC1 * 1.5, uC2 * 1.15, smoothstep(0.0, 1.0, f));
}

// 网格 DDA + 单元内 SDF 混合步进：步长不超过当前单元边界，保证细柱阵不穿帮
float marchBars(vec3 ro, vec3 rd, float tMax, int maxSteps, out vec2 hitCell, out float hitH, inout vec3 glow) {
  hitCell = vec2(0.0);
  hitH = 0.0;
  float tt = 0.0;
  if (ro.y > MAX_H) {
    if (rd.y >= 0.0) return -1.0;
    tt = (ro.y - MAX_H) / -rd.y;
  }
  vec2 dirXZ = vec2(abs(rd.x) < 1e-4 ? 1e-4 : rd.x, abs(rd.z) < 1e-4 ? 1e-4 : rd.z);
  vec2 lastCell = vec2(1e5);
  float h = 0.0;
  bool valid = false;
  vec3 cellGlow = vec3(0.0);
  for (int i = 0; i < 180; i++) {
    if (i >= maxSteps || tt > tMax) break;
    vec3 p = ro + rd * tt;
    if (p.y > MAX_H + 0.01 && rd.y > 0.0) break;
    vec2 q = vec2(p.x, p.z - gScroll);
    vec2 cell = floor(q / CELL);
    if (cell != lastCell) {
      lastCell = cell;
      float zc = (cell.y + 0.5) * CELL + gScroll;
      valid = abs(cell.x + 0.5) < HALF_COLS && zc > 0.0 && zc < Z_FAR;
      h = valid ? barHeight(cell) : 0.0;
      cellGlow = valid ? freqColor(freqOf(cell)) * smoothstep(0.8, 3.6, h) : vec3(0.0);
    }
    vec2 local = q - (cell + 0.5) * CELL;
    float d = valid ? sdBox(vec3(local.x, p.y - h * 0.5, local.y), vec3(BAR_HALF, h * 0.5, BAR_HALF)) : 1e3;
    if (d < 0.0015 * tt + 0.001) {
      hitCell = cell;
      hitH = h;
      return tt;
    }
    vec2 wall = ((cell + step(0.0, dirXZ)) * CELL - q) / dirXZ;
    float stepLen = max(min(d, min(wall.x, wall.y) + 0.002), 0.002);
    // 高能柱顶端的体积霓虹辉光（近似泛光）
    glow += cellGlow * exp(-d * 6.0) * exp(-abs(p.y - h) * 2.2) * stepLen * 0.5;
    tt += stepLen;
  }
  return -1.0;
}

// 沿 Z 轴往复掠过柱阵与地面的激光扫描面，鼓点瞬态加亮
float laserScan(float z) {
  float scanZ = mod(uTime * 7.0, Z_FAR + 10.0) - 5.0;
  return exp(-abs(z - scanZ) * 2.5) * (0.45 + uBeat * 0.9);
}

// 自发光柱体：底部暗、顶部亮的能量渐变 + 全息线框棱边 + 高能顶盖
vec3 shadeBar(vec3 p, vec2 cell, float h, float tt) {
  vec2 q = vec2(p.x, p.z - gScroll);
  vec2 local = q - (cell + 0.5) * CELL;
  vec3 lp = vec3(local.x, p.y - h * 0.5, local.y);
  vec3 ext = vec3(BAR_HALF, max(h * 0.5, 0.001), BAR_HALF);
  vec3 dF = max(ext - abs(lp), 0.0);
  float a = min(dF.x, min(dF.y, dF.z));
  float b = max(dF.x, max(dF.y, dF.z));
  float second = dF.x + dF.y + dF.z - a - b;

  float f = freqOf(cell);
  vec3 fc = freqColor(f);
  float yN = clamp(p.y / max(h, 0.01), 0.0, 1.0);
  float heat = smoothstep(1.4, 3.8, h);
  vec3 hot = mix(fc, vec3(1.0, 0.92, 1.0), heat * 0.6);

  // 暗色玻璃柱体 + 自底向顶点亮的能量液位
  vec3 col = fc * (0.015 + 0.16 * yN * yN * yN);
  float px = 0.006 + tt * 0.0011;
  float edge = 1.0 - smoothstep(px, px * 2.6, second);
  col += hot * edge * (0.85 + heat * 0.9) * (0.35 + 0.65 * yN);
  if (dF.y <= a + 1e-4 && lp.y > 0.0) {
    col += hot * (0.16 + heat * 0.95 + uBeat * 0.4);
  }
  col += uC2 * laserScan(p.z) * 1.1;
  return col;
}

vec3 skyColor(vec3 rd) {
  vec3 col = mix(uC0 * 0.6 + uC1 * 0.05, uC0 * 0.25, smoothstep(0.0, 0.45, rd.y));
  col += mix(uC1, uC2, 0.5) * exp(-abs(rd.y) * 18.0) * (0.1 + uBass * 0.1);
  return col;
}

// 暗色镜面地台：单元网格细线 + 激光扫描 + 柱阵倒影
vec3 shadeFloor(vec3 p, vec3 rd, float tt) {
  vec2 q = vec2(p.x, p.z - gScroll);
  vec2 g = abs(fract(q / CELL) - 0.5);
  float lineD = (0.5 - max(g.x, g.y)) * CELL;
  float line = 1.0 - smoothstep(0.0, 0.01 + tt * 0.004, lineD);
  float inside = step(abs(p.x), HALF_COLS * CELL) * step(0.0, p.z) * step(p.z, Z_FAR);
  vec3 col = uC0 * 0.15 + mix(uC1, uC2, 0.6) * line * 0.22 * inside;
  col += uC2 * laserScan(p.z) * 0.8 * inside;

  vec3 rrd = reflect(rd, vec3(0.0, 1.0, 0.0));
  vec2 rc;
  float rh;
  vec3 rGlow = vec3(0.0);
  float tr = marchBars(p + vec3(0.0, 0.01, 0.0), rrd, 40.0, 90, rc, rh, rGlow);
  float fresnel = 0.18 + 0.5 * pow(1.0 - max(-rd.y, 0.0), 4.0);
  col += rGlow * fresnel;
  if (tr > 0.0) {
    vec3 rp = p + rrd * tr;
    col += shadeBar(rp, rc, rh, tt + tr) * fresnel * exp(-tr * 0.18);
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  gScroll = uTime * 1.4;

  // 高机位俯瞰声谱瀑布，随时间缓慢横移，8D 声像带动镜头左右偏移
  vec3 ro = vec3(sin(uTime * 0.08) * 2.2 + uPan * 1.8, 8.2 + uBass * 0.15, -9.5);
  vec3 ta = vec3(uPan * 0.6, 0.0, 14.0);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  vec3 rd = normalize(fw * 1.35 + rt * uv.x + up * uv.y);

  float tFloor = rd.y < 0.0 ? -ro.y / rd.y : 1e4;
  vec2 cell;
  float h;
  vec3 glow = vec3(0.0);
  float tHit = marchBars(ro, rd, min(tFloor, 120.0), 180, cell, h, glow);

  vec3 col;
  float tt;
  if (tHit > 0.0) {
    tt = tHit;
    col = shadeBar(ro + rd * tHit, cell, h, tHit);
  } else if (rd.y < 0.0) {
    tt = tFloor;
    col = shadeFloor(ro + rd * tFloor, rd, tFloor);
  } else {
    tt = 1e4;
    col = skyColor(rd);
  }
  col = mix(col, skyColor(rd), clamp(1.0 - exp(-tt * 0.032), 0.0, 1.0));
  col += glow * (0.8 + uBass * 0.6);

  float vig = smoothstep(1.45, 0.28, length(uv * vec2(0.84, 1.04)));
  col *= (0.5 + 0.5 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 59.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`,
};
