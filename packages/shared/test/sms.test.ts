import { describe, expect, it } from 'vitest';

import { smsSize } from '../src';

describe('smsSize (LocalizationGuide §8)', () => {
  it.each([
    ['a'.repeat(160), 'GSM_7', 160, 1],
    ['a'.repeat(161), 'GSM_7', 161, 2],
    ['a'.repeat(306), 'GSM_7', 306, 2],
    ['a'.repeat(307), 'GSM_7', 307, 3],
    [`${'a'.repeat(158)}€`, 'GSM_7', 160, 1],
    [`${'a'.repeat(159)}€`, 'GSM_7', 161, 2],
    ['ক'.repeat(70), 'UCS_2', 70, 1],
    ['ক'.repeat(71), 'UCS_2', 71, 2],
    ['ক'.repeat(134), 'UCS_2', 134, 2],
    ['ক'.repeat(135), 'UCS_2', 135, 3],
    [`${'a'.repeat(70)}৳`, 'UCS_2', 71, 2],
    ['😀'.repeat(35), 'UCS_2', 70, 1],
    ['', 'GSM_7', 0, 1],
  ] as const)('%s', (text, encoding, length, segments) => {
    expect(smsSize(text)).toEqual({ encoding, length, segments });
  });
});
