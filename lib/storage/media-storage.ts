import {
  DeleteObjectCommand,
  GetObjectCommand,
  type GetObjectCommandOutput,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Readable } from "node:stream";

import { getR2Endpoint, isR2Configured, serverEnv } from "@/lib/env/server";

export type CreateUploadUrlInput = {
  key: string;
  contentType: string;
  contentLength?: number;
};

export type UploadTarget = {
  key: string;
  url: string;
  headers: Record<string, string>;
};

export type PutObjectInput = {
  key: string;
  body: Blob | string | Uint8Array;
  contentType: string;
};

export type StoredObject = {
  key: string;
  publicUrl: string;
};

export type PrivateObject = {
  body: ReadableStream;
  contentLength?: number;
  contentRange?: string;
  acceptRanges?: string;
  eTag?: string;
  lastModified?: Date;
  contentType?: string;
};

export interface MediaStorage {
  createUploadUrl(input: CreateUploadUrlInput): Promise<UploadTarget>;
  putObject(input: PutObjectInput): Promise<StoredObject>;
  deleteObject(key: string): Promise<void>;
  getObject(input: { key: string; range?: string | null }): Promise<PrivateObject>;
  getPrivateUrl(key: string): Promise<string>;
  getPublicUrl(key: string): string;
}

function createR2Client() {
  if (!isR2Configured()) {
    return null;
  }

  return new S3Client({
    region: "auto",
    endpoint: getR2Endpoint(),
    credentials: {
      accessKeyId: serverEnv.R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: serverEnv.R2_SECRET_ACCESS_KEY ?? "",
    },
  });
}

export class R2MediaStorage implements MediaStorage {
  private client = createR2Client();

  async createUploadUrl(input: CreateUploadUrlInput): Promise<UploadTarget> {
    const client = this.requireClient();
    const command = new PutObjectCommand({
      Bucket: serverEnv.R2_BUCKET_NAME,
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
    });

    return {
      key: input.key,
      url: await getSignedUrl(client, command, { expiresIn: 60 * 10 }),
      headers: {
        "content-type": input.contentType,
      },
    };
  }

  async putObject(input: PutObjectInput): Promise<StoredObject> {
    const client = this.requireClient();
    await client.send(
      new PutObjectCommand({
        Bucket: serverEnv.R2_BUCKET_NAME,
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
      }),
    );

    return {
      key: input.key,
      publicUrl: this.getPublicUrl(input.key),
    };
  }

  async deleteObject(key: string): Promise<void> {
    const client = this.requireClient();
    await client.send(
      new DeleteObjectCommand({
        Bucket: serverEnv.R2_BUCKET_NAME,
        Key: key,
      }),
    );
  }

  async getObject(input: {
    key: string;
    range?: string | null;
  }): Promise<PrivateObject> {
    const client = this.requireClient();
    const output = await client.send(
      new GetObjectCommand({
        Bucket: serverEnv.R2_BUCKET_NAME,
        Key: input.key,
        Range: input.range ?? undefined,
      }),
    );

    return {
      body: objectBodyToWebStream(output),
      contentLength: output.ContentLength,
      contentRange: output.ContentRange,
      acceptRanges: output.AcceptRanges,
      eTag: output.ETag,
      lastModified: output.LastModified,
      contentType: output.ContentType,
    };
  }

  async getPrivateUrl(key: string): Promise<string> {
    const client = this.requireClient();
    return getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: serverEnv.R2_BUCKET_NAME,
        Key: key,
      }),
      { expiresIn: 60 * 5 },
    );
  }

  getPublicUrl(key: string) {
    if (!serverEnv.R2_PUBLIC_BASE_URL) {
      return `/media/${key.split("/").at(-1) ?? key}`;
    }

    return `${serverEnv.R2_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key}`;
  }

  private requireClient() {
    if (!this.client) {
      throw new Error("Cloudflare R2 is not configured.");
    }

    return this.client;
  }
}

export const mediaStorage = new R2MediaStorage();

function objectBodyToWebStream(output: GetObjectCommandOutput): ReadableStream {
  const body = output.Body;

  if (!body) {
    throw new Error("R2 object response did not include a body.");
  }

  const webBody = body as {
    transformToWebStream?: () => ReadableStream;
  };

  if (typeof webBody.transformToWebStream === "function") {
    return webBody.transformToWebStream();
  }

  return Readable.toWeb(body as Readable) as unknown as ReadableStream;
}
