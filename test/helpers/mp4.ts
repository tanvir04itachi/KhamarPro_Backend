/** A minimal MP4: ftyp and moov/mvhd with a length; enough for the checks, not for a player. */
export function mp4(
  seconds: number,
  options: { readonly long?: boolean; readonly brand?: string } = {},
): Buffer {
  const box = (type: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8, 0);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const mvhd = Buffer.alloc(100);
  if (options.long) {
    mvhd[0] = 1;
    mvhd.writeUInt32BE(1000, 20);
    mvhd.writeBigUInt64BE(BigInt(seconds * 1000), 24);
  } else {
    mvhd.writeUInt32BE(1000, 12);
    mvhd.writeUInt32BE(seconds * 1000, 16);
  }
  const ftyp = Buffer.from(`${options.brand ?? 'isom'}\0\0\0\0isom`, 'latin1');
  return Buffer.concat([box('ftyp', ftyp), box('free', Buffer.alloc(5)), box('moov', box('mvhd', mvhd))]);
}
