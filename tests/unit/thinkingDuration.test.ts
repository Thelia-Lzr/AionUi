/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { formatThinkingDuration } from '@/renderer/pages/conversation/Messages/components/MessageThinking';

describe('formatThinkingDuration', () => {
  it('returns null when duration is missing or non-positive so 0s is never shown', () => {
    expect(formatThinkingDuration(undefined, 's', 'm')).toBeNull();
    expect(formatThinkingDuration(0, 's', 'm')).toBeNull();
    expect(formatThinkingDuration(-120, 's', 'm')).toBeNull();
    expect(formatThinkingDuration(Number.NaN, 's', 'm')).toBeNull();
  });

  it('formats sub-second positive durations as <1s instead of 0s', () => {
    expect(formatThinkingDuration(150, 's', 'm')).toBe('<1s');
    expect(formatThinkingDuration(999, '秒', '分')).toBe('<1秒');
  });

  it('formats second and minute durations accurately', () => {
    expect(formatThinkingDuration(1000, 's', 'm')).toBe('1s');
    expect(formatThinkingDuration(4200, 's', 'm')).toBe('4s');
    expect(formatThinkingDuration(65_000, 's', 'm')).toBe('1m 5s');
  });
});
