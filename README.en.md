<div align="center">

<img src="./assets/prism-reel.svg" width="84" height="84" alt="PrismReel Logo" />

# PrismReel

**Open-source, local-first, watermark-free motion video studio for the desktop.**

Turn `WebGL2` shaders, `Canvas 2D` typography, and `Web Audio` spatial FX into frame-accurate 60fps MP4s — locally encoded via `FFmpeg` and optionally AI-directed (BYOK).

<p>
  <a href="https://github.com/liangy0323/prism-reel/releases/latest">
    <img src="https://img.shields.io/github/v/release/liangy0323/prism-reel?label=Release&color=42b883" alt="Latest Release" />
  </a>
  <a href="https://github.com/liangy0323/prism-reel/releases">
    <img src="https://img.shields.io/github/downloads/liangy0323/prism-reel/total?label=Downloads&color=3178C6" alt="Downloads" />
  </a>
  <a href="https://github.com/liangy0323/prism-reel/actions/workflows/ci.yml">
    <img src="https://github.com/liangy0323/prism-reel/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-42b883.svg" alt="License: MIT" />
  </a>
  <img src="https://img.shields.io/badge/Electron-45%2B-47848F?logo=electron&logoColor=white" alt="Electron 45+" />
  <img src="https://img.shields.io/badge/Vue-3.5%20%2B%20Rsbuild%202-42b883?logo=vuedotjs&logoColor=white" alt="Vue 3.5 + Rsbuild 2" />
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6.0" />
  <img src="https://img.shields.io/badge/WebGL2-OGL%20%2B%20GLSL%20300%20es-990000" alt="WebGL2" />
</p>

[简体中文](./README.md) · **English**

</div>

---

## Why PrismReel?

Creating cinematic music visualizers or motion videos for tracks, podcasts, and AI-generated songs (Suno / Udio) usually forces a trade-off between heavyweight nonlinear video editors or expensive cloud subscriptions with queues and watermarks.

**PrismReel** pairs a **framework-agnostic deterministic rendering core** with focused, domain-specific studios:

- **100% Local-First & Watermark-Free**: Audio DSP, WebGL2 rendering, FFmpeg encoding, and SQLite storage all run locally. Zero cloud uploads, zero subscriptions, zero external FFmpeg or database setup.
- **Deterministic Hybrid Render Engine**: Pure TypeScript `renderAt(t)` pipeline combining `OGL` (WebGL2) backgrounds and `Canvas 2D` foreground typography so live 60fps preview, scrubbing, and offline MP4 export stay 100% frame-identical.
- **BYOK AI Visual Director in an Isolated Process**: Bring your own API key for DeepSeek, Qwen, OpenAI, Anthropic Claude, custom OpenAI-compatible gateways, or run **100% offline with local Ollama**. Tune scenes in natural language or live-author custom GLSL 300 es shaders with automatic compile-error self-repair. API keys are encrypted via Electron `safeStorage`.
- **Hardware-Accelerated Export Pipeline**: GPU-packed YUV420p frames streamed over zero-copy `MessagePort` Transferables with credit-window backpressure into bundled `ffmpeg-static`, auto-selecting NVIDIA NVENC, AMD AMF, Intel QSV, MediaFoundation, or Apple VideoToolbox (with clean `libx264` fallback).

---

## Download & Install (Releases)

Download prebuilt, ready-to-run desktop installers from **[GitHub Releases (Latest)](https://github.com/liangy0323/prism-reel/releases/latest)** — FFmpeg and SQLite are bundled with zero extra runtime setup:

| Platform    | Architecture          | Package Artifacts                                   | Download                                                                   |
| ----------- | --------------------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| **Windows** | `x64` (Win 10 / 11)   | `*-win-x64-setup.exe` (Installer) / `*-win-x64.zip` | [Latest Release](https://github.com/liangy0323/prism-reel/releases/latest) |
| **macOS**   | Apple Silicon (M1–M4) | `*-mac-arm64.dmg` / `*-mac-arm64.zip`               | [Latest Release](https://github.com/liangy0323/prism-reel/releases/latest) |
| **macOS**   | Intel (`x64`)         | `*-mac-x64.dmg` / `*-mac-x64.zip`                   | [Latest Release](https://github.com/liangy0323/prism-reel/releases/latest) |

> **First-Launch Note (Unsigned Open-Source Builds)**
>
> - **Windows**: If SmartScreen warns about an unrecognized app, click **More info → Run anyway**.
> - **macOS**: After dragging `PrismReel.app` into Applications, if Gatekeeper reports the app is damaged or cannot be verified, run:
>   ```bash
>   xattr -cr /Applications/PrismReel.app
>   ```

---

See [FFmpeg distribution notes](./docs/ffmpeg.md) for the bundled encoder's license and source.

## Current Studio: Music Visual Studio

PrismReel ships with a complete end-to-end **Music Visual Studio** (UI currently in Simplified Chinese; i18n is on the roadmap):

### 1. Eight Genre-Tuned WebGL2 Shaders (GLSL 300 es)

Real-time shaders driven by offline-analyzed bass, mid, treble, beat impulse, and stereo pan:

| Genre Fit            | Scene Preset     | Visual Signature                                     |
| -------------------- | ---------------- | ---------------------------------------------------- |
| Pop / Ambient        | Prism Aurora     | Domain-warped liquid silk aurora and soft light      |
| EDM / Percussion     | Neon Stage       | Volumetric ice-cyan laser beams and wet reflections  |
| R&B / Slowed         | Velvet Bokeh     | Deep burgundy velvet mist and candlelight bokeh      |
| Hip-Hop / Trap       | Molten Obsidian  | Basalt magma veins and rising 808 ember sparks       |
| Folk / Acoustic      | Golden Dusk      | Twilight cloud sea with diagonal crepuscular rays    |
| Rock / Post-Rock     | Cosmic Nebula    | Gravitational-lens black hole and cobalt nebula      |
| Guofeng / Piano      | Ink Landscape    | Layered ink-wash mountains, jade mist, and moonlight |
| Lo-Fi / Retro / Jazz | Neon Rain Street | CineStill night film rain reflections and bokeh      |

### 2. Offline Audio Analysis, Waveform Trim & 7 Spatial Audio FX

- **Web Worker DSP**: Imports `MP3 / WAV / FLAC / M4A / AAC / OGG` and precomputes 60Hz logarithmic spectra, band envelopes, BPM, and beat timestamps off the main thread.
- **Visual Waveform Trimming**: One-click `15s Chorus` / `30s` / `Full Track` selection, dual-handle range trimming, and smooth 2s fade-in/fade-out.
- **7 Audio FX Presets (Identical in Live Playback & Offline Export)**:
  - `Original` · `8D Orbit` (panning coupled with visual light direction) · `Concert Hall` · `Lo-Fi Vinyl` · `Slowed + Reverb` (`0.86x` speed/pitch stretch with automatic lyric and video duration sync) · `Muffled Room / Car` · `Bass Boost`.

### 3. Cinematic PostFX, Smart Cover & Dynamic Lyrics

- **2-Pass FBO PostFX**: `Clean`, `Cinema`, and `Live Punch` presets controlling bloom, 35mm film grain, beat-triggered RGB chromatic aberration, and virtual camera punch.
- **Zero-Key Smart Cover & AI Composition**: Opt-in overlay with 4-level fallback (embedded MP3 ID3v2 / FLAC / M4A artwork, sibling image files, manual upload, and keyless public image fallback). Samples a 3×3 luminance grid of the live stage so AI places the artwork cleanly without obscuring the hero subject (`Floating Card`, `Vinyl Sleeve`, or `Corner Badge`), preserving the original background.
- **Synced Lyrics & Multi-Aspect Ratios**: Auto-loads sibling `.lrc` files (including word-timed karaoke timestamps) with `Focus Depth`, `Cinema Line`, `Editorial Kinetic`, and `Hidden` modes; supports `16:9`, `9:16`, `1:1` and preview safe-area overlays.

### 4. AI Visual Director & Full-Track Emotional Storyboard

- **Conversational Directing & GLSL Self-Repair**: Describe palettes, motion, or brand-new WebGL2 shaders in natural language. If generated GLSL fails WebGL2 compilation, real compiler logs are fed back automatically for silent repair, with version snapshots for one-click rollback.
- **Multi-Section Storyboarding**: Segments the track by audio energy (`intro`, `verse`, `pre-chorus`, `chorus`, `bridge`, `outro`) and directs per-section shaders, palettes, PostFX, and dual-shader transitions (`crossfade`, `beat-flash`, `zoom-cut`).

### 5. Local Watermark-Free MP4 Export

- `720p` / `1080p`, `30 fps` / `60 fps`, and `Standard / High / Master` VBR bitrate profiles.
- Produces universally playable `H.264 (yuv420p) + AAC (44.1kHz Stereo) + faststart` MP4 files with live FPS/ETA readouts, safe cancellation, and configurable default export directory.

---

## Architecture & Tech Stack

| Layer           | Stack                                                                           |
| --------------- | ------------------------------------------------------------------------------- |
| Workspace       | `pnpm 12+` Workspace + custom `scripts/*.mjs` orchestration                     |
| Runtime         | **Node.js `24+` (LTS)** (`.nvmrc` pinned to `24`)                               |
| Language        | **TypeScript `6.0.3` (`strict`)**                                               |
| Desktop Shell   | `Electron 45+` + `tsc` + `tsc-alias` + `electron-builder 26`                    |
| Renderer UI     | `Rsbuild 2` + `Vue 3.5` + `Pinia 4` + `SCSS (BEM)`                              |
| Render Engine   | Pure TS `OGL` (WebGL2 GLSL 300 es) + `Canvas 2D` + `Web Audio`                  |
| AI Director     | Native `fetch` + SSE in Electron `UtilityProcess` (BYOK multi-provider routing) |
| Local Storage   | Built-in Node 24 `node:sqlite` + Electron `safeStorage` + `electron-store`      |
| Video Encoding  | Bundled `ffmpeg-static` + GPU encoder probing + zero-copy backpressure          |
| Quality & Tests | `ESLint 10` + `Prettier 3` + `Husky` + `Commitlint` + `Rstest` + E2E smoke      |

```mermaid
flowchart TB
    Shared["packages/shared (Shared types & constants)"]
    Preload["packages/preload (contextBridge + MessagePort forwarding)"]

    subgraph Renderer["apps/renderer (Rsbuild 2 + Vue 3)"]
        UI["Vue 3 + Pinia UI (12fps throttled sync)"]
        Engine["Pure TS RenderEngine (Non-reactive rAF / OGL WebGL2 + Canvas 2D)"]
        AudioWorker["Web Worker (Offline 60Hz FFT / BPM / Beat analysis)"]
    end

    subgraph Main["apps/main (Electron Main Process)"]
        Window["WindowManager (Theme background + ready-to-show)"]
        Store["SQLite (node:sqlite) + safeStorage secret encryption"]
        ExportHost["ExportSessionRunner (Credit Window backpressure + atomic replace)"]
        AgentBridge["AgentBridge (Lazy UtilityProcess lifecycle)"]
    end

    AgentWorker["AI Director UtilityProcess (Pure Node + fetch / SSE)"]
    FFmpeg["FFmpeg Child Process (NVENC / AMF / QSV / VideoToolbox / x264)"]

    Shared --> Main
    Shared --> Renderer
    Shared --> Preload

    UI -- "Low-frequency scene updates" --> Engine
    Engine -- "12fps throttled snapshot" --> UI
    Engine <-- "Transferable Float32Array" --> AudioWorker

    Renderer <-- "Scoped IPC" --> Preload
    Preload <-- "Scoped IPC" --> Main

    Renderer -. "Zero-copy MessagePort frames + ACK credits" .-> ExportHost
    ExportHost -- "stdin pipe + offline mixed audio" --> FFmpeg

    AgentBridge -- "utilityProcess.fork + MessageChannelMain" --> AgentWorker
    Renderer -. "MessagePort SSE stream / patches / storyboard" .-> AgentWorker
```

### Engineering Guardrails

- **Pure Open-Source & Secret Hygiene**: No billing, accounts, or private keys. BYOK keys are encrypted via Electron `safeStorage` and never stored in plaintext or `localStorage`.
- **Zero Vue Reactivity in 60fps Loop**: `apps/renderer/src/engine/**` is enforced by ESLint to have zero imports from `vue`, `pinia`, `vue-router`, or `electron`.
- **Bounded Memory Exports**: Raw video frames travel via Transferable `ArrayBuffer` over `MessagePort` under a credit window, preventing OOM on 1080p/60fps exports.

---

## Quick Start

### Prerequisites

- **Node.js** `>= 24.0.0` (see `.nvmrc`)
- **pnpm** `>= 12.0.0`
- No external FFmpeg or database installation required.

### Development

```bash
git clone https://github.com/liangy0323/prism-reel.git
cd prism-reel
pnpm install
pnpm dev
```

> The renderer dev server defaults to port `3166` (override with `RENDERER_DEV_PORT`). Configure your AI provider in **Settings → AI Models** (local **Ollama** works completely offline without an API key).

### Common Commands

| Command                                       | Description                                                             |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm dev`                                    | Build desktop packages, start Rsbuild, and launch Electron              |
| `pnpm package`                                | Compile `shared → preload → renderer → main` and build installer        |
| `pnpm package --dir`                          | Compile and produce an unpacked desktop build in `release/`             |
| `pnpm lint`                                   | Run ESLint 10 syntax and architectural boundary checks                  |
| `pnpm format` / `pnpm format:check`           | Format or verify files with Prettier 3                                  |
| `pnpm typecheck`                              | Strict TypeScript 6.0 typecheck across all packages                     |
| `pnpm test`                                   | Run unit test suites across Shared, Renderer (Rstest), and Main         |
| `node apps/main/tests/smoke/packaged-app.mjs` | Run full end-to-end packaged app smoke test (including real MP4 export) |

> Set `PRISM_REEL_SMOKE_FORCE_CPU=1` to run the end-to-end smoke test under SwiftShader software WebGL2, matching headless CI environments.

---

## Roadmap

- [x] **Phase 1 — Music Visual Studio**: 8 genre WebGL2 shaders, Web Worker audio analysis, 7 spatial audio FX presets, 2-Pass FBO PostFX, smart cover & AI placement, synced dynamic lyrics, BYOK AI Director with GLSL self-repair, AI full-track storyboarding, and GPU-accelerated MP4 export
- [x] **Automated GitHub Releases**: Pushing `v*` tags builds and publishes Windows (`.exe` / `.zip`) and macOS (Apple Silicon & Intel `.dmg` / `.zip`) installers with `SHA256SUMS.txt`
- [ ] **Character Companion & Guofeng Stage Templates (v0.2)**: Transparent animated character overlays blended into live shader stages
- [ ] **Additional Domain Studios**: Kinetic Launch Studio (beat-synced promo typography) and Data Motion Studio (animated bar-chart races)
- [ ] **Internationalization (i18n)**: Full English and multi-language desktop UI support

---

## Documentation

- [Project Background & Vision (ZH)](./docs/background.md)
- [Tech Stack & Architecture (ZH)](./docs/tech-stack.md)
- [Local Storage & BYOK Models (ZH)](./docs/storage-and-models.md)
- [UI Design System & Multi-Theme Guide (ZH)](./docs/design.md)
- [Development & Architecture Guidelines (ZH)](./AGENTS.md)

---

## License

Released under the [MIT License](./LICENSE). Contributions, bug reports, and ideas are welcome!
