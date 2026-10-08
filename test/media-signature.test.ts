import { expect, it } from "vitest";
import { isPreviewMediaBody } from "@/lib/media/media-signature";
it("rejects advertising HTML even without a doctype or with a fake media content type", () => {
  for (const type of ["text/html", "application/octet-stream", "video/mp4"])
    expect(
      isPreviewMediaBody(
        Buffer.from("<head><script>advertising</script></head>"),
        type,
      ),
    ).toBe(false);
});
it("requires supported file signatures rather than trusting content types", () => {
  const mp4 = Buffer.alloc(20);
  mp4.write("ftyp", 4);
  expect(isPreviewMediaBody(mp4, "video/mp4")).toBe(true);
  expect(isPreviewMediaBody(mp4, "application/octet-stream")).toBe(true);
  expect(
    isPreviewMediaBody(
      Buffer.from("this is not a media file"),
      "application/octet-stream",
    ),
  ).toBe(false);
  const wav = Buffer.alloc(20);
  wav.write("RIFF");
  wav.write("WAVE", 8);
  expect(isPreviewMediaBody(wav, "audio/wav")).toBe(true);
});
