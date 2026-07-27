import os from "node:os";
import path from "node:path";

export function localDataDir(...segments: string[]) {
  const baseDir =
    process.env.WAVVY_LOCAL_DATA_DIR ??
    (process.env.VERCEL
      ? path.join(os.tmpdir(), "wavvy")
      : path.join(process.cwd(), ".local"));

  return path.join(baseDir, ...segments);
}
