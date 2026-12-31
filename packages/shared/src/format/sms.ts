/** What a message costs (LocalizationGuide §8): Bangla goes out as UCS-2, plain Latin text as GSM-7. */
export interface SmsSize {
  readonly encoding: 'GSM_7' | 'UCS_2';
  /** In the units the limit counts: some GSM-7 characters take two. */
  readonly length: number;
  readonly segments: number;
}

const GSM_7 =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_7_DOUBLE = '\f^{}\\[~]|€';

const segmentsOf = (length: number, single: number, joined: number): number =>
  length <= single ? 1 : Math.ceil(length / joined);

export function smsSize(text: string): SmsSize {
  const chars = [...text];
  if (chars.every((c) => GSM_7.includes(c) || GSM_7_DOUBLE.includes(c))) {
    const length = chars.reduce((sum, c) => sum + (GSM_7_DOUBLE.includes(c) ? 2 : 1), 0);
    return { encoding: 'GSM_7', length, segments: segmentsOf(length, 160, 153) };
  }
  return { encoding: 'UCS_2', length: text.length, segments: segmentsOf(text.length, 70, 67) };
}
