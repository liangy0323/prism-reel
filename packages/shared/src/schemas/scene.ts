import { z } from 'zod';

export const AspectRatioSchema = z.enum(['16:9', '9:16', '1:1']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ThemePaletteSchema = z.object({
  c1: z.string().min(4),
  c2: z.string().min(4),
  c3: z.string().min(4),
  bg: z.string().min(4),
  accent: z.string().min(4),
});
export type ThemePalette = z.infer<typeof ThemePaletteSchema>;

export const SceneSpecSchema = z.object({
  id: z.string().min(1),
  title: z.string().default('PrismReel Studio'),
  subtitle: z.string().default('60fps Local-first Motion Video'),
  aspectRatio: AspectRatioSchema.default('16:9'),
  fps: z.number().int().min(24).max(60).default(60),
  durationSec: z.number().positive().max(600).default(10),
  shaderId: z.string().min(1).default('aurora'),
  palette: ThemePaletteSchema.default({
    c1: '#7c5cff',
    c2: '#00d4ff',
    c3: '#ff4d94',
    bg: '#070711',
    accent: '#a78bfa',
  }),
});
export type SceneSpec = z.infer<typeof SceneSpecSchema>;

export const ScenePatchSchema = z.object({
  title: z.string().optional(),
  subtitle: z.string().optional(),
  aspectRatio: AspectRatioSchema.optional(),
  fps: z.number().int().min(24).max(60).optional(),
  durationSec: z.number().positive().max(600).optional(),
  shaderId: z.string().min(1).optional(),
  palette: ThemePaletteSchema.partial().optional(),
});
export type ScenePatch = z.infer<typeof ScenePatchSchema>;
