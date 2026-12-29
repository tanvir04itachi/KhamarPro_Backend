interface Box {
  readonly type: string;
  readonly body: Buffer;
}

/** The boxes of an MP4 container one after the other; stops at the first broken one. */
function* boxes(data: Buffer): Generator<Box> {
  let at = 0;
  while (at + 8 <= data.length) {
    let size = data.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > data.length) return;
      size = Number(data.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = data.length - at; // to the end of the file
    }
    if (size < header || at + size > data.length) return;
    yield { type: data.toString('latin1', at + 4, at + 8), body: data.subarray(at + header, at + size) };
    at += size;
  }
}

function find(data: Buffer, type: string): Buffer | null {
  for (const box of boxes(data)) if (box.type === type) return box.body;
  return null;
}

/** The length of an MP4 film from its header (moov/mvhd); null when it has none. */
export function mp4Seconds(file: Buffer): number | null {
  const moov = find(file, 'moov');
  const mvhd = moov && find(moov, 'mvhd');
  if (!mvhd || mvhd.length < 20) return null;
  const long = mvhd[0] === 1; // version 1 has 64-bit times
  if (long && mvhd.length < 32) return null;
  const timescale = mvhd.readUInt32BE(long ? 20 : 12);
  const duration = long ? Number(mvhd.readBigUInt64BE(24)) : mvhd.readUInt32BE(16);
  return timescale > 0 && duration > 0 ? duration / timescale : null;
}
