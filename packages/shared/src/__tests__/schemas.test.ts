import { describe, expect, it } from '@rstest/core';
import { ScenePatchSchema, SceneSpecSchema } from '../schemas/scene';

describe('Scene schemas', () => {
  it('fills default values for minimal scene input', () => {
    const parsed = SceneSpecSchema.parse({ id: 'scene-1' });
    expect(parsed.aspectRatio).toBe('16:9');
    expect(parsed.fps).toBe(60);
    expect(parsed.shaderId).toBe('aurora');
  });

  it('rejects invalid aspectRatio in ScenePatch', () => {
    const res = ScenePatchSchema.safeParse({ aspectRatio: '4:3' });
    expect(res.success).toBe(false);
  });
});
