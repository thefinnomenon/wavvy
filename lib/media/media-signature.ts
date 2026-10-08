// Provider URLs can serve advertising HTML with a successful HTTP status.
// Accept supported media signatures, including when a CDN uses octet-stream.
export function isPreviewMediaBody(body: Uint8Array, contentType: string) {
  if (body.byteLength < 12) return false;
  const type = contentType.toLowerCase();
  if (
    type.startsWith("text/") ||
    type.includes("html") ||
    type.includes("json")
  )
    return false;
  const bytes = Buffer.from(body.subarray(0, 32));
  const isMp4 = bytes.subarray(4, 8).toString("ascii") === "ftyp";
  const isWebm = bytes
    .subarray(0, 4)
    .equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const isAudio =
    bytes.subarray(0, 3).toString("ascii") === "ID3" ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) ||
    ["OggS", "fLaC"].includes(bytes.subarray(0, 4).toString("ascii")) ||
    (bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WAVE");
  return type.startsWith("video/")
    ? isMp4 || isWebm
    : isMp4 || isWebm || isAudio;
}
