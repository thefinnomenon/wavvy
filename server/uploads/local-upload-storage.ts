import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export type StoredLocalUpload = {
  objectKey: string;
  absolutePath: string;
};

export async function storeLocalUpload(input: {
  submissionId: string;
  file: File;
}) {
  const filename = sanitizeFilename(input.file.name || "upload");
  const objectKey = `local/uploads/${input.submissionId}/${filename}`;
  const absolutePath = path.join(
    process.cwd(),
    ".local",
    "uploads",
    input.submissionId,
    filename,
  );

  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, Buffer.from(await input.file.arrayBuffer()));

  return {
    objectKey,
    absolutePath,
  } satisfies StoredLocalUpload;
}

export async function storeLocalDownloadedMedia(input: {
  submissionId: string;
  filename: string;
  body: Uint8Array;
}) {
  const filename = sanitizeFilename(input.filename || "source");
  const objectKey = `local/imports/${input.submissionId}/${filename}`;
  const absolutePath = path.join(
    process.cwd(),
    ".local",
    "imports",
    input.submissionId,
    filename,
  );

  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, input.body);

  return {
    objectKey,
    absolutePath,
  } satisfies StoredLocalUpload;
}

function sanitizeFilename(filename: string) {
  return filename
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}
