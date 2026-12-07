import { describe, expect, it } from '@rstest/core';

import { getResolutionForAspect } from '@/engine';

describe('render engine helpers', () => {
  it('resolves expected pixel dimensions per aspect ratio', () => {
    expect(getResolutionForAspect('16:9')).toEqual({ width: 1280, height: 720 });
    expect(getResolutionForAspect('9:16')).toEqual({ width: 720, height: 1280 });
    expect(getResolutionForAspect('1:1')).toEqual({ width: 1080, height: 1080 });
  });
});
