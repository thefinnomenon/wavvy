import { describe, expect, it } from "vitest";

import { hasRole, canAccessAdmin } from "@/lib/auth/permissions";
import { generatedWavvMetadataSchema } from "@/lib/ai/metadata";
import { detectMediaProvider } from "@/lib/media/source-adapters";
import { canDownloadProvider } from "@/server/importers/media-downloader";
import { canTransitionSubmission } from "@/lib/media/processing-state";
import { scoreDuplicateCandidate } from "@/lib/media/duplicates";
import { originalUploadKey, wavvDerivativeKey } from "@/lib/storage/r2-keys";
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_SIZE_MB,
  validateUpload,
} from "@/lib/validation/upload";
import { slugify } from "@/lib/validation/slug";
import { buildCloudRunJobRunRequest } from "@/server/jobs/cloud-run-trigger";
import { implementedProcessingSteps } from "@/server/jobs/pipeline";

describe("production architecture helpers", () => {
  it("generates URL-safe slugs", () => {
    expect(slugify("Não é possível!")).toBe("nao-e-possivel");
  });

  it("detects media URL providers", () => {
    expect(detectMediaProvider("https://example.com/a/reaction.mp3")).toBe(
      "direct-audio",
    );
    expect(detectMediaProvider("https://youtu.be/demo")).toBe("youtube");
    expect(detectMediaProvider("https://www.instagram.com/reel/demo")).toBe(
      "instagram",
    );
    expect(detectMediaProvider("https://www.facebook.com/watch/?v=demo")).toBe(
      "facebook",
    );
    expect(detectMediaProvider("https://x.com/example/status/123")).toBe(
      "twitter",
    );
  });

  it("knows which media providers can be downloaded", () => {
    expect(canDownloadProvider("direct-audio")).toBe(true);
    expect(canDownloadProvider("direct-video")).toBe(true);
    expect(canDownloadProvider("youtube")).toBe(false);
    expect(canDownloadProvider("tiktok")).toBe(false);
    expect(canDownloadProvider("facebook")).toBe(false);
    expect(canDownloadProvider("twitter")).toBe(false);
    expect(canDownloadProvider("instagram")).toBe(false);
    expect(canDownloadProvider("generic-webpage")).toBe(false);
    expect(canDownloadProvider("unsupported")).toBe(false);
  });

  it("validates upload metadata", () => {
    expect(
      validateUpload({
        filename: "wave.mp3",
        mimeType: "audio/mpeg",
        sizeBytes: 1024,
        durationSeconds: 2,
      }).ok,
    ).toBe(true);
    expect(
      validateUpload({
        filename: "portrait-phone-video.mov",
        mimeType: "video/quicktime",
        sizeBytes: MAX_UPLOAD_BYTES,
      }).ok,
    ).toBe(true);
    expect(
      validateUpload({
        filename: "wave.exe",
        mimeType: "application/octet-stream",
        sizeBytes: 1024,
      }).ok,
    ).toBe(false);
    expect(
      validateUpload({
        filename: "too-big.mp4",
        mimeType: "video/mp4",
        sizeBytes: MAX_UPLOAD_BYTES + 1,
      }).errors,
    ).toContain(`File is larger than ${MAX_UPLOAD_SIZE_MB} MB.`);
  });

  it("checks processing-state transitions", () => {
    expect(canTransitionSubmission("PROCESSING", "READY_FOR_REVIEW")).toBe(
      true,
    );
    expect(canTransitionSubmission("PROCESSING", "PUBLISHED")).toBe(true);
    expect(canTransitionSubmission("PUBLISHED", "DRAFT")).toBe(false);
  });

  it("validates generated AI metadata", () => {
    const parsed = generatedWavvMetadataSchema.parse({
      title: "I'll be back",
      description: "A confident promise to return.",
      language: "en",
    });
    expect(parsed.confidence).toBe(0.5);
  });

  it("scores duplicate candidates", () => {
    expect(
      scoreDuplicateCandidate({
        hashA: "abc",
        hashB: "abc",
      }),
    ).toBe(1);
    expect(
      scoreDuplicateCandidate({
        transcriptA: "Não é possível",
        transcriptB: "nao e possivel!",
        durationA: 1.4,
        durationB: 1.5,
      }),
    ).toBeGreaterThan(0.8);
  });

  it("generates R2 object keys", () => {
    expect(
      originalUploadKey({
        userId: "user_1",
        submissionId: "sub_1",
        filename: "Tá Maluco?.MP3",
      }),
    ).toBe("uploads/originals/user_1/sub_1/ta-maluco-.mp3");
    expect(wavvDerivativeKey("wavv_1", "video")).toBe("wavvs/wavv_1/video.mp4");
  });

  it("enforces role hierarchy", () => {
    expect(hasRole("ADMIN", "REVIEWER")).toBe(true);
    expect(canAccessAdmin("USER")).toBe(false);
  });

  it("builds a one-submission Cloud Run job execution override", () => {
    expect(buildCloudRunJobRunRequest("sub_123")).toMatchObject({
      overrides: {
        containerOverrides: [
          {
            args: ["node", "dist/worker.cjs", "--submission-id=sub_123"],
            env: [{ name: "WAVVY_SUBMISSION_ID", value: "sub_123" }],
          },
        ],
        taskCount: 1,
      },
    });
  });

  it("enriches imported media before the worker publishes it", () => {
    expect(implementedProcessingSteps).toContain("TRANSCRIBE");
    expect(implementedProcessingSteps).toContain("GENERATE_METADATA");
    expect(implementedProcessingSteps.indexOf("TRANSCRIBE")).toBeLessThan(
      implementedProcessingSteps.indexOf("GENERATE_METADATA"),
    );
  });
});
