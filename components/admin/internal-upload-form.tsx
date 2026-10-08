"use client";

import {
  ArrowLeft,
  Check,
  Image as ImageIcon,
  Link2,
  LoaderCircle,
  PencilLine,
  Play,
  Scissors,
  Square,
  Upload,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type Dispatch,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Range } from "react-range";
import { useRouter } from "next/navigation";
import { analyticsHeaders, track } from "@/lib/analytics/client";

import { SubmissionProgress } from "@/components/create/submission-progress";
import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputLabel,
  TagsInputList,
} from "@/components/ui/tags-input";
import { detectMediaProvider } from "@/lib/media/source-adapters";
import {
  coverCropFromCornerDrag,
  coverCropSizeFromPinch,
  coverCropWidthRatio,
  DEFAULT_COVER_CROP_SIZE_RATIO,
  effectiveCoverCropSizeRatio,
  MAX_COVER_CROP_SIZE_RATIO,
  MIN_COVER_CROP_SIZE_RATIO,
  type MediaDimensions,
} from "@/lib/media/thumbnail-crop";
import { MAX_TRIM_SECONDS, MIN_TRIM_SECONDS } from "@/lib/media/trim";
import {
  canTrimUploadSource,
  getUploadStep,
  isLinkedVideoProvider,
} from "@/lib/media/upload-workflow";
import { toast } from "sonner";

const TRIM_STEP_SECONDS = 0.05;
type CoverCropCorner = "northwest" | "northeast" | "southwest" | "southeast";
type CoverCropPointer = {
  x: number;
  y: number;
};
const coverCropCorners: Array<{
  corner: CoverCropCorner;
  className: string;
}> = [
  {
    corner: "northwest",
    className: "-top-[22px] -left-[22px] cursor-nwse-resize",
  },
  {
    corner: "northeast",
    className: "-top-[22px] -right-[22px] cursor-nesw-resize",
  },
  {
    corner: "southwest",
    className: "-bottom-[22px] -left-[22px] cursor-nesw-resize",
  },
  {
    corner: "southeast",
    className: "-right-[22px] -bottom-[22px] cursor-nwse-resize",
  },
];
type PreviewState = {
  status: "idle" | "loading" | "error";
  message: string;
  code?: string;
};

export function InternalUploadForm({
  initialSourceUrl = "",
  initialSubmissionId = "",
}: {
  initialSourceUrl?: string;
  initialSubmissionId?: string;
}) {
  const { href, locale, t } = useI18n();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDirectUploading, setIsDirectUploading] = useState(false);
  const [pendingSubmissionId, setPendingSubmissionId] =
    useState(initialSubmissionId);
  const [filePreview, setFilePreview] = useState<{
    url: string;
    type: string;
    name: string;
  } | null>(null);
  const [sourceUrl, setSourceUrl] = useState(initialSourceUrl);
  const [linkedPreview, setLinkedPreview] = useState<LinkedPreview | null>(
    null,
  );
  const [previewState, setPreviewState] = useState<PreviewState>({
    status: "idle",
    message: "",
  });
  const [startSeconds, setStartSeconds] = useState("0");
  const [endSeconds, setEndSeconds] = useState("");
  const [thumbnailSeconds, setThumbnailSeconds] = useState("");
  const [coverCropX, setCoverCropX] = useState("0.5");
  const [coverCropY, setCoverCropY] = useState("0.5");
  const [coverCropSize, setCoverCropSize] = useState(
    String(DEFAULT_COVER_CROP_SIZE_RATIO),
  );
  const [isTrimConfirmed, setIsTrimConfirmed] = useState(false);
  const [isCoverConfirmed, setIsCoverConfirmed] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [mediaActions, setMediaActions] = useState<ReactNode>(null);
  const isSubmitting = isDirectUploading;
  const currentOrigin = useCurrentOrigin();
  const displaySourceUrl = sourceUrlForOrigin(sourceUrl, currentOrigin);
  const sourceProvider = detectProvider(displaySourceUrl);
  const suggestedTitle = suggestedWavvTitle({
    fileName: filePreview?.name,
    linkedTitle: linkedPreview?.title,
    linkedFilename: linkedPreview?.filename,
    sourceUrl: displaySourceUrl,
  });
  const hasValidSource =
    Boolean(filePreview) || isValidMediaSource(displaySourceUrl);
  const linkedPreviewFailed =
    previewState.status === "error" &&
    previewState.code !== "PREVIEW_UNAVAILABLE" &&
    !filePreview &&
    !linkedPreview &&
    Boolean(sourceUrl.trim());
  const showMediaStep = hasValidSource && !linkedPreviewFailed;
  const previewUnavailable = previewState.code === "PREVIEW_UNAVAILABLE";
  const canTrimSource = canTrimUploadSource({
    hasFilePreview: Boolean(filePreview),
    hasLinkedPreview: Boolean(linkedPreview),
    sourceProvider,
    previewUnavailable,
  });
  const sourceIsVideo =
    filePreview?.type.startsWith("video/") ||
    linkedPreview?.contentType.startsWith("video/") ||
    sourceProvider === "direct-video" ||
    isLinkedVideoProvider(sourceProvider) ||
    (Boolean(linkedPreview) && linkedPreview?.contentType !== "audio/mpeg");
  const activeStep = getUploadStep({
    showMediaStep,
    canTrimSource,
    isTrimConfirmed,
    sourceIsVideo,
    isCoverConfirmed,
  });
  const stepTitle = {
    source: t("create.addSource"),
    trim: t("create.trim"),
    cover: t("create.cover"),
    tags: t("create.details"),
  }[activeStep];
  const StepIcon = {
    source: Upload,
    trim: Scissors,
    cover: ImageIcon,
    tags: PencilLine,
  }[activeStep];
  const submissionTitle =
    suggestedTitle === "Wavv title" ? t("create.untitled") : suggestedTitle;

  const flowRef = useRef<string | null>(null);
  const trackedSteps = useRef(new Set<string>());
  useEffect(() => {
    if (pendingSubmissionId) return;
    const flowId = (flowRef.current ??= crypto.randomUUID());
    const record = (
      name:
        | "create_started"
        | "source_selected"
        | "preview_ready"
        | "preview_failed"
        | "trim_confirmed"
        | "cover_confirmed"
        | "details_viewed",
    ) => {
      if (trackedSteps.current.has(name)) return;
      trackedSteps.current.add(name);
      track(name, {
        flowId,
        metadata: { source: filePreview ? "file" : "link" },
      });
    };
    record("create_started");
    if (hasValidSource) record("source_selected");
    if (linkedPreview || filePreview) record("preview_ready");
    if (previewState.status === "error") record("preview_failed");
    if (isTrimConfirmed) record("trim_confirmed");
    if (isCoverConfirmed) record("cover_confirmed");
    if (activeStep === "tags") record("details_viewed");
  }, [
    activeStep,
    filePreview,
    hasValidSource,
    isCoverConfirmed,
    isTrimConfirmed,
    linkedPreview,
    pendingSubmissionId,
    previewState.status,
  ]);

  useEffect(() => {
    return () => {
      if (filePreview) {
        URL.revokeObjectURL(filePreview.url);
      }
    };
  }, [filePreview]);

  const showToast = useCallback(
    (type: "success" | "error", message: string) => {
      if (type === "success") {
        toast.success(message);
        return;
      }

      toast.error(message);
    },
    [],
  );

  const resetSourceSelection = useCallback(() => {
    flowRef.current = null;
    trackedSteps.current.clear();
    setFilePreview((current) => {
      if (current) {
        URL.revokeObjectURL(current.url);
      }

      return null;
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    setSourceUrl("");
    setLinkedPreview(null);
    setPreviewState({ status: "idle", message: "" });
    setStartSeconds("0");
    setEndSeconds("");
    setThumbnailSeconds("");
    setCoverCropX("0.5");
    setCoverCropY("0.5");
    setCoverCropSize(String(DEFAULT_COVER_CROP_SIZE_RATIO));
    setIsTrimConfirmed(false);
    setIsCoverConfirmed(false);
    setTags([]);
    setMediaActions(null);
  }, []);

  const handleSubmissionQueued = useCallback(
    (submission: CompleteUploadResponse) => {
      resetSourceSelection();
      setPendingSubmissionId(submission.submissionId);
      router.replace(
        href(
          `/create?${new URLSearchParams({
            submission: submission.submissionId,
          }).toString()}`,
        ),
        { scroll: false },
      );
      showToast("success", t("create.uploadComplete"));
    },
    [href, resetSourceSelection, router, showToast, t],
  );

  const handleCreateAnother = useCallback(() => {
    resetSourceSelection();
    setPendingSubmissionId("");
    router.replace(href("/create"), { scroll: false });
  }, [href, resetSourceSelection, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const formData = new FormData(form);
    const file = formData.get("mediaFile");

    event.preventDefault();
    if (isDirectUploading) return;
    track("submit_clicked", {
      flowId: flowRef.current ?? undefined,
      metadata: {
        source: file instanceof File && file.size > 0 ? "file" : "link",
      },
    });
    setIsDirectUploading(true);

    if (!(file instanceof File) || file.size <= 0) {
      try {
        const result = await submitSourceUrl(formData);
        handleSubmissionQueued(result);
      } catch (error) {
        track("upload_failed", {
          flowId: flowRef.current ?? undefined,
          metadata: { source: "link" },
        });
        const message =
          error instanceof Error && locale === "en"
            ? error.message
            : t("create.sourceFailed");
        showToast("error", message);
      } finally {
        setIsDirectUploading(false);
      }

      return;
    }

    try {
      const createResponse = await fetch("/api/uploads", {
        method: "POST",
        headers: {
          ...analyticsHeaders(flowRef.current ?? undefined),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          title: readFormString(formData, "title"),
          tags: parseTagInput(readFormString(formData, "tags")),
          startSeconds: readOptionalNumber(formData, "startSeconds"),
          endSeconds: readOptionalNumber(formData, "endSeconds"),
          thumbnailSeconds: readOptionalNumber(formData, "thumbnailSeconds"),
          coverCropX: readOptionalNumber(formData, "coverCropX"),
          coverCropY: readOptionalNumber(formData, "coverCropY"),
          coverCropSize: readOptionalNumber(formData, "coverCropSize"),
        }),
      });
      const uploadIntent = (await readJsonResponse(createResponse)) as
        UploadIntentResponse | ErrorResponse;

      if (
        createResponse.status === 503 &&
        "code" in uploadIntent &&
        uploadIntent.code === "R2_NOT_CONFIGURED"
      ) {
        const localUploadResponse = await fetch("/api/uploads/local", {
          method: "POST",
          headers: analyticsHeaders(flowRef.current ?? undefined),
          body: formData,
        });
        const localUploadResult = (await readJsonResponse(
          localUploadResponse,
        )) as CompleteUploadResponse | ErrorResponse;

        if (!localUploadResponse.ok || !("jobCount" in localUploadResult)) {
          throw new Error(
            "message" in localUploadResult
              ? locale === "en"
                ? localUploadResult.message
                : t("create.localQueueFailed")
              : t("create.localQueueFailed"),
          );
        }

        handleSubmissionQueued(localUploadResult);
        return;
      }

      if (!createResponse.ok || !("upload" in uploadIntent)) {
        throw new Error(
          "message" in uploadIntent
            ? locale === "en"
              ? uploadIntent.message
              : t("create.prepareFailed")
            : t("create.prepareFailed"),
        );
      }

      const uploadResponse = await uploadFileToStorage({
        file,
        upload: uploadIntent.upload,
      });

      if (!uploadResponse.ok) {
        throw new Error(`R2 upload failed: HTTP ${uploadResponse.status}.`);
      }

      const completeResponse = await fetch(
        `/api/uploads/${uploadIntent.submissionId}/complete`,
        {
          method: "POST",
          headers: analyticsHeaders(flowRef.current ?? undefined),
        },
      );
      const completeResult = (await completeResponse.json()) as
        CompleteUploadResponse | ErrorResponse;

      if (!completeResponse.ok || !("jobCount" in completeResult)) {
        throw new Error(
          "message" in completeResult
            ? locale === "en"
              ? completeResult.message
              : t("create.processingQueueFailed")
            : t("create.processingQueueFailed"),
        );
      }

      handleSubmissionQueued(completeResult);
    } catch (error) {
      track("upload_failed", {
        flowId: flowRef.current ?? undefined,
        metadata: { source: "file" },
      });
      const message =
        error instanceof Error && locale === "en"
          ? error.message
          : t("create.uploadFailed");
      showToast("error", message);
    } finally {
      setIsDirectUploading(false);
    }
  }

  async function submitSourceUrl(formData: FormData) {
    const response = await fetch("/api/source-submissions", {
      method: "POST",
      headers: {
        ...analyticsHeaders(flowRef.current ?? undefined),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sourceUrl: readFormString(formData, "sourceUrl"),
        sourceObjectKey: readFormString(formData, "sourceObjectKey"),
        title: readFormString(formData, "title"),
        tags: parseTagInput(readFormString(formData, "tags")),
        startSeconds: readOptionalNumber(formData, "startSeconds"),
        endSeconds: readOptionalNumber(formData, "endSeconds"),
        thumbnailSeconds: readOptionalNumber(formData, "thumbnailSeconds"),
        coverCropX: readOptionalNumber(formData, "coverCropX"),
        coverCropY: readOptionalNumber(formData, "coverCropY"),
        coverCropSize: readOptionalNumber(formData, "coverCropSize"),
      }),
    });
    const result = (await readJsonResponse(response)) as
      CompleteUploadResponse | ErrorResponse;

    if (!response.ok || !("jobCount" in result)) {
      throw new Error(
        "message" in result
          ? locale === "en"
            ? result.message
            : t("create.submitLinkFailed")
          : t("create.submitLinkFailed"),
      );
    }

    return result;
  }

  function handleTagInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Tab") {
      return;
    }

    const nextTag = normalizeTagValue(event.currentTarget.value);

    if (!nextTag) {
      return;
    }

    event.preventDefault();
    setTags((currentTags) => appendTag(currentTags, nextTag));
    event.currentTarget.value = "";
  }

  if (pendingSubmissionId) {
    return (
      <SubmissionProgress
        submissionId={pendingSubmissionId}
        onCreateAnother={handleCreateAnother}
      />
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="grid content-start gap-5"
    >
      <section className="border-border bg-card text-card-foreground grid content-start gap-4 rounded-[8px] border p-5">
        <div className="flex min-h-11 items-start justify-between gap-3 sm:items-center sm:gap-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <StepIcon size={18} className="text-[#ec4b36]" />
            <h2 className="text-card-foreground text-xl font-black">
              {stepTitle}
            </h2>
          </div>
          {showMediaStep ? (
            <div className="flex shrink-0 flex-nowrap justify-end gap-2">
              {mediaActions}
              {activeStep === "tags" ? (
                <Button
                  type="submit"
                  aria-label={
                    isSubmitting ? t("create.submitting") : t("create.submit")
                  }
                  className="h-11 w-11 rounded-full p-0"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <LoaderCircle size={16} className="animate-spin" />
                  ) : (
                    <Check size={16} />
                  )}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div
          className={
            activeStep === "source"
              ? "grid content-start gap-3 md:grid-cols-2"
              : "hidden"
          }
        >
          <label className="grid gap-2">
            <span className="text-muted-foreground text-sm font-black">
              {t("create.file")}
            </span>
            <Input
              ref={fileInputRef}
              name="mediaFile"
              type="file"
              accept="audio/*,video/*"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null;

                if (filePreview) {
                  URL.revokeObjectURL(filePreview.url);
                }

                setFilePreview(
                  file
                    ? {
                        url: URL.createObjectURL(file),
                        type: file.type,
                        name: file.name,
                      }
                    : null,
                );
                setLinkedPreview(null);
                setPreviewState({ status: "idle", message: "" });
                setStartSeconds("0");
                setEndSeconds("");
                setThumbnailSeconds("");
                setCoverCropX("0.5");
                setCoverCropY("0.5");
                setCoverCropSize(String(DEFAULT_COVER_CROP_SIZE_RATIO));
                setIsTrimConfirmed(false);
                setIsCoverConfirmed(false);
                setTags([]);
                setMediaActions(null);
              }}
            />
          </label>

          <div className="grid gap-2">
            <label
              htmlFor="sourceUrl"
              className="text-muted-foreground text-sm font-black"
            >
              {t("create.videoLink")}
            </label>
            <div className="relative">
              <Link2
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
                size={18}
              />
              <Input
                id="sourceUrl"
                name="sourceUrl"
                value={displaySourceUrl}
                onChange={(event) => {
                  setSourceUrl(event.target.value);
                  setLinkedPreview(null);
                  setPreviewState({ status: "idle", message: "" });
                  setStartSeconds("0");
                  setEndSeconds("");
                  setThumbnailSeconds("");
                  setCoverCropX("0.5");
                  setCoverCropY("0.5");
                  setCoverCropSize(String(DEFAULT_COVER_CROP_SIZE_RATIO));
                  setIsTrimConfirmed(false);
                  setIsCoverConfirmed(false);
                  setTags([]);
                  setMediaActions(null);
                }}
                placeholder={t("create.linkPlaceholder")}
                className="pl-11"
              />
            </div>
          </div>
        </div>

        {linkedPreviewFailed && previewState.message ? (
          <p className="text-sm font-semibold text-[#b12d22]">
            {previewState.message}
          </p>
        ) : null}

        {showMediaStep ? (
          <>
            <MediaPreview
              filePreview={filePreview}
              sourceUrl={displaySourceUrl}
              linkedPreview={linkedPreview}
              previewState={previewState}
              setLinkedPreview={setLinkedPreview}
              setPreviewState={setPreviewState}
              setTags={setTags}
              startSeconds={startSeconds}
              setStartSeconds={setStartSeconds}
              endSeconds={endSeconds}
              setEndSeconds={setEndSeconds}
              thumbnailSeconds={thumbnailSeconds}
              setThumbnailSeconds={setThumbnailSeconds}
              coverCropX={coverCropX}
              setCoverCropX={setCoverCropX}
              coverCropY={coverCropY}
              setCoverCropY={setCoverCropY}
              coverCropSize={coverCropSize}
              setCoverCropSize={setCoverCropSize}
              isTrimConfirmed={isTrimConfirmed}
              setIsTrimConfirmed={setIsTrimConfirmed}
              isCoverConfirmed={isCoverConfirmed}
              setIsCoverConfirmed={setIsCoverConfirmed}
              setMediaActions={setMediaActions}
              onResetSource={resetSourceSelection}
              disableActions={isSubmitting}
            />

            <input
              type="hidden"
              name="sourceObjectKey"
              value={linkedPreview?.objectKey ?? ""}
            />

            {activeStep === "tags" ? (
              <div className="grid gap-4">
                <label className="grid gap-2" htmlFor="title">
                  <span className="text-muted-foreground text-sm font-black">
                    {t("create.titleLabel")}
                  </span>
                  <Input
                    key={submissionTitle}
                    id="title"
                    name="title"
                    defaultValue={submissionTitle}
                    disabled={isSubmitting}
                  />
                </label>

                <TagsInput
                  name="tags"
                  addOnPaste
                  blurBehavior="add"
                  delimiter=","
                  editable
                  max={12}
                  disabled={isSubmitting}
                  onValidate={isValidTag}
                  onValueChange={(nextTags) =>
                    setTags(normalizeTagValues(nextTags))
                  }
                  value={tags}
                >
                  {({ value }) => (
                    <>
                      <div className="grid gap-1">
                        <TagsInputLabel>{t("create.tags")}</TagsInputLabel>
                        <p className="text-muted-foreground text-sm font-semibold">
                          {t("create.tagsHelp")}
                        </p>
                      </div>
                      <TagsInputList>
                        {value.map((tag) => (
                          <TagsInputItem key={tag} value={tag}>
                            {tag}
                          </TagsInputItem>
                        ))}
                        <TagsInputInput
                          placeholder={
                            value.length
                              ? t("create.addTag")
                              : t("create.tagExamples")
                          }
                          autoComplete="off"
                          disabled={isSubmitting}
                          onKeyDown={handleTagInputKeyDown}
                        />
                      </TagsInputList>
                    </>
                  )}
                </TagsInput>
              </div>
            ) : null}
          </>
        ) : null}

        <input type="hidden" name="startSeconds" value={startSeconds} />
        <input type="hidden" name="endSeconds" value={endSeconds} />
        <input type="hidden" name="thumbnailSeconds" value={thumbnailSeconds} />
        <input type="hidden" name="coverCropX" value={coverCropX} />
        <input type="hidden" name="coverCropY" value={coverCropY} />
        <input type="hidden" name="coverCropSize" value={coverCropSize} />
      </section>
    </form>
  );
}

function MediaPreview({
  filePreview,
  sourceUrl,
  linkedPreview,
  previewState,
  setLinkedPreview,
  setPreviewState,
  setTags,
  startSeconds,
  setStartSeconds,
  endSeconds,
  setEndSeconds,
  thumbnailSeconds,
  setThumbnailSeconds,
  coverCropX,
  setCoverCropX,
  coverCropY,
  setCoverCropY,
  coverCropSize,
  setCoverCropSize,
  isTrimConfirmed,
  setIsTrimConfirmed,
  isCoverConfirmed,
  setIsCoverConfirmed,
  setMediaActions,
  onResetSource,
  disableActions,
}: {
  filePreview: { url: string; type: string; name: string } | null;
  sourceUrl: string;
  linkedPreview: LinkedPreview | null;
  previewState: PreviewState;
  setLinkedPreview: Dispatch<SetStateAction<LinkedPreview | null>>;
  setPreviewState: Dispatch<SetStateAction<PreviewState>>;
  setTags: Dispatch<SetStateAction<string[]>>;
  startSeconds: string;
  setStartSeconds: Dispatch<SetStateAction<string>>;
  endSeconds: string;
  setEndSeconds: Dispatch<SetStateAction<string>>;
  thumbnailSeconds: string;
  setThumbnailSeconds: Dispatch<SetStateAction<string>>;
  coverCropX: string;
  setCoverCropX: Dispatch<SetStateAction<string>>;
  coverCropY: string;
  setCoverCropY: Dispatch<SetStateAction<string>>;
  coverCropSize: string;
  setCoverCropSize: Dispatch<SetStateAction<string>>;
  isTrimConfirmed: boolean;
  setIsTrimConfirmed: Dispatch<SetStateAction<boolean>>;
  isCoverConfirmed: boolean;
  setIsCoverConfirmed: Dispatch<SetStateAction<boolean>>;
  setMediaActions: Dispatch<SetStateAction<ReactNode>>;
  onResetSource: () => void;
  disableActions: boolean;
}) {
  const { locale, t } = useI18n();
  const provider = detectProvider(sourceUrl);
  const directLink =
    provider === "direct-video" || provider === "direct-audio"
      ? sourceUrl.trim()
      : "";
  const source = filePreview?.url ?? linkedPreview?.mediaUrl ?? directLink;
  const isVideo =
    filePreview?.type.startsWith("video/") ||
    linkedPreview?.contentType.startsWith("video/") ||
    provider === "direct-video" ||
    (Boolean(linkedPreview) && linkedPreview?.contentType !== "audio/mpeg");
  const isAudio =
    filePreview?.type.startsWith("audio/") ||
    linkedPreview?.contentType.startsWith("audio/") ||
    provider === "direct-audio";
  const needsLinkedPreview =
    sourceUrl.trim() &&
    provider &&
    provider !== "invalid-url" &&
    provider !== "direct-video" &&
    provider !== "direct-audio";

  if (!source) {
    const previewUnavailable =
      previewState.code === "PREVIEW_UNAVAILABLE" && previewState.message;

    return (
      <div className="border-border bg-muted grid min-h-48 content-center gap-3 rounded-[8px] border border-dashed p-5 text-center">
        <p className="text-muted-foreground text-sm font-bold">
          {previewUnavailable ? t("create.readyToSubmit") : t("create.preview")}
        </p>
        {previewUnavailable ? (
          <p className="text-muted-foreground mx-auto max-w-xl text-sm font-semibold">
            {locale === "pt-BR"
              ? t("create.previewUnavailable")
              : previewState.message}
          </p>
        ) : needsLinkedPreview ? (
          <LinkedPreviewLoader
            sourceUrl={sourceUrl}
            previewState={previewState}
            setLinkedPreview={setLinkedPreview}
            setPreviewState={setPreviewState}
            setTags={setTags}
          />
        ) : null}
      </div>
    );
  }

  return (
    <MediaScrubber
      key={source}
      source={source}
      isVideo={isVideo}
      isAudio={isAudio}
      label={
        filePreview?.name ??
        linkedPreview?.filename ??
        filenameFromSourceUrl(directLink) ??
        "source"
      }
      startSeconds={startSeconds}
      setStartSeconds={setStartSeconds}
      endSeconds={endSeconds}
      setEndSeconds={setEndSeconds}
      thumbnailSeconds={thumbnailSeconds}
      setThumbnailSeconds={setThumbnailSeconds}
      coverCropX={coverCropX}
      setCoverCropX={setCoverCropX}
      coverCropY={coverCropY}
      setCoverCropY={setCoverCropY}
      coverCropSize={coverCropSize}
      setCoverCropSize={setCoverCropSize}
      isTrimConfirmed={isTrimConfirmed}
      setIsTrimConfirmed={setIsTrimConfirmed}
      isCoverConfirmed={isCoverConfirmed}
      setIsCoverConfirmed={setIsCoverConfirmed}
      setMediaActions={setMediaActions}
      onResetSource={onResetSource}
      disableActions={disableActions}
    />
  );
}

function LinkedPreviewLoader({
  sourceUrl,
  previewState,
  setLinkedPreview,
  setPreviewState,
  setTags,
}: {
  sourceUrl: string;
  previewState: PreviewState;
  setLinkedPreview: Dispatch<SetStateAction<LinkedPreview | null>>;
  setPreviewState: Dispatch<SetStateAction<PreviewState>>;
  setTags: Dispatch<SetStateAction<string[]>>;
}) {
  const { locale, t } = useI18n();
  useEffect(() => {
    let isCancelled = false;

    async function loadPreview() {
      setPreviewState({
        status: "loading",
        message: t("create.preparingPreview"),
      });

      try {
        const response = await fetch("/api/source-previews", {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            url: sourceUrl.trim(),
          }),
        });
        const result = (await readJsonResponse(response)) as
          LinkedPreview | ErrorResponse;

        if (!response.ok) {
          if (isCancelled) {
            return;
          }

          const message =
            "message" in result && result.message
              ? locale === "en"
                ? result.message
                : t("create.previewFailed")
              : t("create.previewFailed");
          const code = "code" in result ? result.code : undefined;

          setPreviewState({
            status: "error",
            message,
            ...(code ? { code } : {}),
          });
          return;
        }

        if (isCancelled) {
          return;
        }

        if (!("mediaUrl" in result)) {
          throw new Error(t("create.previewFailed"));
        }

        setLinkedPreview(result);
        const suggestedTags = result.tags;

        if (suggestedTags?.length) {
          setTags((currentTags) =>
            currentTags.length
              ? currentTags
              : normalizeTagValues(suggestedTags),
          );
        }
        setPreviewState({
          status: "idle",
          message: "",
        });
      } catch (error) {
        if (isCancelled) {
          return;
        }

        setPreviewState({
          status: "error",
          message:
            error instanceof Error ? error.message : t("create.previewFailed"),
        });
      }
    }

    void loadPreview();

    return () => {
      isCancelled = true;
    };
  }, [locale, setLinkedPreview, setPreviewState, setTags, sourceUrl, t]);

  return (
    <div className="grid justify-items-center gap-2">
      <div className="border-border border-t-primary h-10 w-10 animate-spin rounded-full border-4" />
      {previewState.message ? (
        <p
          className={
            previewState.status === "error"
              ? "max-w-xl text-sm font-semibold text-[#b12d22]"
              : "text-muted-foreground max-w-xl text-sm font-semibold"
          }
        >
          {previewState.message}
        </p>
      ) : null}
    </div>
  );
}

function MediaScrubber({
  source,
  isVideo,
  isAudio,
  label,
  startSeconds,
  setStartSeconds,
  endSeconds,
  setEndSeconds,
  thumbnailSeconds,
  setThumbnailSeconds,
  coverCropX,
  setCoverCropX,
  coverCropY,
  setCoverCropY,
  coverCropSize,
  setCoverCropSize,
  isTrimConfirmed,
  setIsTrimConfirmed,
  isCoverConfirmed,
  setIsCoverConfirmed,
  setMediaActions,
  onResetSource,
  disableActions,
}: {
  source: string;
  isVideo: boolean;
  isAudio: boolean;
  label: string;
  startSeconds: string;
  setStartSeconds: Dispatch<SetStateAction<string>>;
  endSeconds: string;
  setEndSeconds: Dispatch<SetStateAction<string>>;
  thumbnailSeconds: string;
  setThumbnailSeconds: Dispatch<SetStateAction<string>>;
  coverCropX: string;
  setCoverCropX: Dispatch<SetStateAction<string>>;
  coverCropY: string;
  setCoverCropY: Dispatch<SetStateAction<string>>;
  coverCropSize: string;
  setCoverCropSize: Dispatch<SetStateAction<string>>;
  isTrimConfirmed: boolean;
  setIsTrimConfirmed: Dispatch<SetStateAction<boolean>>;
  isCoverConfirmed: boolean;
  setIsCoverConfirmed: Dispatch<SetStateAction<boolean>>;
  setMediaActions: Dispatch<SetStateAction<ReactNode>>;
  onResetSource: () => void;
  disableActions: boolean;
}) {
  const { t } = useI18n();
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const metadataPollRef = useRef<number | null>(null);
  const isLoopingSelectionRef = useRef(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlayingSelection, setIsPlayingSelection] = useState(false);
  const [mediaDimensions, setMediaDimensions] =
    useState<MediaDimensions | null>(null);
  const start = clampNumber(Number(startSeconds || 0), 0, duration || 0);
  const end = clampNumber(
    Number(endSeconds || Math.min(duration || 0, MAX_TRIM_SECONDS)),
    start,
    duration || 0,
  );
  const max = duration || 0;
  const thumbnail = clampNumber(Number(thumbnailSeconds || start), start, end);
  const cropX = clampNumber(Number(coverCropX || 0.5), 0, 1);
  const cropY = clampNumber(Number(coverCropY || 0.5), 0, 1);
  const cropSize = effectiveCoverCropSizeRatio({
    sizeRatio: Number(coverCropSize || DEFAULT_COVER_CROP_SIZE_RATIO),
  });
  const cropWidthRatio = coverCropWidthRatio({
    dimensions: mediaDimensions,
    sizeRatio: cropSize,
  });
  const cropAreaRef = useRef<HTMLDivElement | null>(null);
  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const cropDragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const cropResizeRef = useRef<{
    pointerId: number;
    anchorX: number;
    anchorY: number;
    directionX: -1 | 1;
    directionY: -1 | 1;
  } | null>(null);
  const cropTouchPointersRef = useRef(new Map<number, CoverCropPointer>());
  const cropPinchRef = useRef<{
    pointerIds: [number, number];
    startDistance: number;
    startSize: number;
  } | null>(null);
  const isCompactCoverPreview = isCoverConfirmed && isVideo;
  const mediaFrameStyle = getMediaFrameStyle(mediaDimensions);

  const syncLoadedMetadata = useCallback(() => {
    const media = mediaRef.current;
    const nextDuration = media?.duration ?? 0;

    if (!Number.isFinite(nextDuration) || nextDuration <= 0) {
      return;
    }

    setDuration(nextDuration);

    if (
      media instanceof HTMLVideoElement &&
      media.videoWidth > 0 &&
      media.videoHeight > 0
    ) {
      setMediaDimensions({
        width: media.videoWidth,
        height: media.videoHeight,
      });
    }

    setStartSeconds((value) => value || "0");
    setEndSeconds((value) =>
      value ? value : formatSeconds(Math.min(nextDuration, MAX_TRIM_SECONDS)),
    );
  }, [setEndSeconds, setStartSeconds]);

  const setMediaElement = useCallback(
    (element: HTMLMediaElement | null) => {
      mediaRef.current = element;

      if (metadataPollRef.current !== null) {
        window.clearTimeout(metadataPollRef.current);
        metadataPollRef.current = null;
      }

      if (!element) {
        return;
      }

      const media = element;
      let attempts = 0;

      function pollMetadata() {
        if (mediaRef.current !== media) {
          return;
        }

        if (media.readyState >= 1 && Number.isFinite(media.duration)) {
          syncLoadedMetadata();
          return;
        }

        if (attempts >= 50) {
          return;
        }

        attempts += 1;
        metadataPollRef.current = window.setTimeout(pollMetadata, 100);
      }

      metadataPollRef.current = window.setTimeout(pollMetadata, 0);
    },
    [syncLoadedMetadata],
  );

  useEffect(() => {
    const media = mediaRef.current;

    if (!media) {
      return;
    }

    media.addEventListener("loadedmetadata", syncLoadedMetadata);

    const interval = window.setInterval(() => {
      if (media.readyState >= 1 && Number.isFinite(media.duration)) {
        syncLoadedMetadata();
        window.clearInterval(interval);
      }
    }, 100);

    return () => {
      window.clearInterval(interval);
      media.removeEventListener("loadedmetadata", syncLoadedMetadata);
    };
  }, [source, syncLoadedMetadata]);

  useEffect(() => {
    return () => {
      if (metadataPollRef.current !== null) {
        window.clearTimeout(metadataPollRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isTrimConfirmed || !duration || !isVideo) {
      return;
    }

    const nextThumbnail = clampNumber(
      Number(thumbnailSeconds || start),
      start,
      end,
    );

    if (thumbnailSeconds !== formatSeconds(nextThumbnail)) {
      setThumbnailSeconds(formatSeconds(nextThumbnail));
    }
  }, [
    duration,
    end,
    isTrimConfirmed,
    isVideo,
    setThumbnailSeconds,
    start,
    thumbnailSeconds,
  ]);

  function handleLoadedMetadata() {
    syncLoadedMetadata();
  }

  const seekTo = useCallback(
    (value: number) => {
      const media = mediaRef.current;

      if (!media) {
        return;
      }

      media.currentTime = clampNumber(value, 0, max);
      setCurrentTime(media.currentTime);
    },
    [max],
  );

  const toggleSelectionPlayback = useCallback(() => {
    const media = mediaRef.current;

    if (!media || end <= start) {
      return;
    }

    if (isLoopingSelectionRef.current) {
      isLoopingSelectionRef.current = false;
      media.pause();
      media.currentTime = start;
      setCurrentTime(start);
      setIsPlayingSelection(false);
      return;
    }

    if (media.currentTime < start || media.currentTime >= end) {
      media.currentTime = start;
      setCurrentTime(start);
    }

    isLoopingSelectionRef.current = true;
    setIsPlayingSelection(true);
    void media.play().catch(() => {
      isLoopingSelectionRef.current = false;
      setIsPlayingSelection(false);
    });
  }, [end, start]);

  const confirmTrimSelection = useCallback(() => {
    const media = mediaRef.current;
    const nextThumbnail = isVideo
      ? clampNumber(media?.currentTime ?? start, start, end)
      : start;

    isLoopingSelectionRef.current = false;
    media?.pause();
    setIsPlayingSelection(false);
    setIsTrimConfirmed(true);
    setIsCoverConfirmed(false);
    setThumbnailSeconds(isVideo ? formatSeconds(nextThumbnail) : "");
    setCoverCropX("0.5");
    setCoverCropY("0.5");
    setCoverCropSize(String(DEFAULT_COVER_CROP_SIZE_RATIO));

    if (isVideo) {
      seekTo(nextThumbnail);
    }
  }, [
    end,
    isVideo,
    seekTo,
    setCoverCropX,
    setCoverCropY,
    setCoverCropSize,
    setIsCoverConfirmed,
    setIsTrimConfirmed,
    setThumbnailSeconds,
    start,
  ]);

  const editTrimSelection = useCallback(() => {
    isLoopingSelectionRef.current = false;
    mediaRef.current?.pause();
    setIsPlayingSelection(false);
    setIsTrimConfirmed(false);
    setIsCoverConfirmed(false);
    setThumbnailSeconds("");
    seekTo(start);
  }, [
    seekTo,
    setIsCoverConfirmed,
    setIsTrimConfirmed,
    setThumbnailSeconds,
    start,
  ]);

  function updateThumbnail(value: number) {
    const nextThumbnail = clampNumber(value, start, end);

    setThumbnailSeconds(formatSeconds(nextThumbnail));
    setIsCoverConfirmed(false);
    seekTo(nextThumbnail);
  }

  function setCoverCropPosition(
    centerX: number,
    centerY: number,
    sizeWidthRatio = cropWidthRatio,
  ) {
    const cropArea = cropAreaRef.current?.getBoundingClientRect();

    if (!cropArea) {
      return;
    }

    const halfWidth = (sizeWidthRatio * cropArea.width) / 2;
    const halfHeight = halfWidth;
    const nextX =
      clampNumber(
        centerX - cropArea.left,
        halfWidth,
        cropArea.width - halfWidth,
      ) / cropArea.width;
    const nextY =
      clampNumber(
        centerY - cropArea.top,
        halfHeight,
        cropArea.height - halfHeight,
      ) / cropArea.height;

    setCoverCropX(formatCropCoordinate(nextX));
    setCoverCropY(formatCropCoordinate(nextY));
    setIsCoverConfirmed(false);
  }

  function startCoverCropDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const cropBox = cropBoxRef.current?.getBoundingClientRect();

    if (!cropBox) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    if (event.pointerType === "touch") {
      const touchPointers = cropTouchPointersRef.current;
      touchPointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      if (touchPointers.size >= 2) {
        const [first, second] = [...touchPointers.entries()].slice(0, 2);

        cropPinchRef.current = {
          pointerIds: [first[0], second[0]],
          startDistance: pointDistance(first[1], second[1]),
          startSize: cropSize,
        };
        cropDragRef.current = null;
        return;
      }
    }

    cropDragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - (cropBox.left + cropBox.width / 2),
      offsetY: event.clientY - (cropBox.top + cropBox.height / 2),
    };
  }

  function dragCoverCrop(event: ReactPointerEvent<HTMLDivElement>) {
    if (
      event.pointerType === "touch" &&
      cropTouchPointersRef.current.has(event.pointerId)
    ) {
      cropTouchPointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      const pinch = cropPinchRef.current;

      if (pinch?.pointerIds.includes(event.pointerId)) {
        const first = cropTouchPointersRef.current.get(pinch.pointerIds[0]);
        const second = cropTouchPointersRef.current.get(pinch.pointerIds[1]);

        if (first && second) {
          event.preventDefault();
          updateCoverCropSize(
            coverCropSizeFromPinch({
              startSizeRatio: pinch.startSize,
              startDistance: pinch.startDistance,
              currentDistance: pointDistance(first, second),
            }),
          );
          return;
        }
      }
    }

    const drag = cropDragRef.current;

    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    setCoverCropPosition(
      event.clientX - drag.offsetX,
      event.clientY - drag.offsetY,
    );
  }

  function startCoverCropResize(
    event: ReactPointerEvent<HTMLButtonElement>,
    corner: CoverCropCorner,
  ) {
    if (event.pointerType === "touch") {
      return;
    }

    const cropBox = cropBoxRef.current?.getBoundingClientRect();

    if (!cropBox) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const fromLeft = corner === "northwest" || corner === "southwest";
    const fromTop = corner === "northwest" || corner === "northeast";

    cropResizeRef.current = {
      pointerId: event.pointerId,
      anchorX: fromLeft ? cropBox.right : cropBox.left,
      anchorY: fromTop ? cropBox.bottom : cropBox.top,
      directionX: fromLeft ? -1 : 1,
      directionY: fromTop ? -1 : 1,
    };
  }

  function resizeCoverCrop(event: ReactPointerEvent<HTMLButtonElement>) {
    const resize = cropResizeRef.current;
    const cropArea = cropAreaRef.current?.getBoundingClientRect();

    if (!resize || resize.pointerId !== event.pointerId || !cropArea) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const nextCrop = coverCropFromCornerDrag({
      area: {
        left: cropArea.left,
        top: cropArea.top,
        width: cropArea.width,
        height: cropArea.height,
      },
      anchor: {
        x: resize.anchorX,
        y: resize.anchorY,
      },
      pointer: {
        x: event.clientX,
        y: event.clientY,
      },
      directionX: resize.directionX,
      directionY: resize.directionY,
    });

    if (nextCrop) {
      updateCoverCropSize(nextCrop.sizeRatio, {
        x: nextCrop.centerX,
        y: nextCrop.centerY,
      });
    }
  }

  function updateCoverCropSize(value: number, center?: CoverCropPointer) {
    const nextSize = clampNumber(
      value,
      MIN_COVER_CROP_SIZE_RATIO,
      MAX_COVER_CROP_SIZE_RATIO,
    );
    const nextWidthRatio = coverCropWidthRatio({
      dimensions: mediaDimensions,
      sizeRatio: nextSize,
    });
    const cropArea = cropAreaRef.current?.getBoundingClientRect();

    setCoverCropSize(formatCropCoordinate(nextSize));
    setIsCoverConfirmed(false);

    if (cropArea) {
      setCoverCropPosition(
        center?.x ?? cropArea.left + cropX * cropArea.width,
        center?.y ?? cropArea.top + cropY * cropArea.height,
        nextWidthRatio,
      );
    }
  }

  function finishCoverCropPointer(event: ReactPointerEvent<HTMLElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const wasTouchPointer = cropTouchPointersRef.current.delete(
      event.pointerId,
    );

    if (
      wasTouchPointer &&
      cropPinchRef.current?.pointerIds.includes(event.pointerId)
    ) {
      cropPinchRef.current = null;
      const remainingTouch = [...cropTouchPointersRef.current.entries()][0];
      const cropBox = cropBoxRef.current?.getBoundingClientRect();

      if (remainingTouch && cropBox) {
        cropDragRef.current = {
          pointerId: remainingTouch[0],
          offsetX: remainingTouch[1].x - (cropBox.left + cropBox.width / 2),
          offsetY: remainingTouch[1].y - (cropBox.top + cropBox.height / 2),
        };
      }
    }

    if (cropDragRef.current?.pointerId === event.pointerId) {
      cropDragRef.current = null;
    }

    if (cropResizeRef.current?.pointerId === event.pointerId) {
      cropResizeRef.current = null;
    }
  }

  function moveCoverCropWithKeyboard(
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    const cropArea = cropAreaRef.current?.getBoundingClientRect();
    const step = event.shiftKey ? 0.05 : 0.01;
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const offset = offsets[event.key];

    if (!offset || !cropArea) {
      return;
    }

    event.preventDefault();
    setCoverCropPosition(
      cropArea.left + (cropX + offset[0]) * cropArea.width,
      cropArea.top + (cropY + offset[1]) * cropArea.height,
    );
  }

  function resizeCoverCropWithKeyboard(
    event: ReactKeyboardEvent<HTMLButtonElement>,
  ) {
    const grow = ["+", "=", "ArrowRight", "ArrowUp"].includes(event.key);
    const shrink = ["-", "_", "ArrowLeft", "ArrowDown"].includes(event.key);

    if (!grow && !shrink) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    updateCoverCropSize(cropSize + (grow ? 0.04 : -0.04));
  }

  const confirmCoverImage = useCallback(() => {
    setIsCoverConfirmed(true);
  }, [setIsCoverConfirmed]);

  const editCoverImage = useCallback(() => {
    setIsCoverConfirmed(false);
  }, [setIsCoverConfirmed]);

  function handleTimeUpdate() {
    const media = mediaRef.current;

    if (!media) {
      return;
    }

    setCurrentTime(media.currentTime);

    if (isPlayingSelection && media.currentTime >= end) {
      media.currentTime = start;
      setCurrentTime(start);
      void media.play().catch(() => {
        isLoopingSelectionRef.current = false;
        setIsPlayingSelection(false);
      });
    }
  }

  function handleEnded() {
    const media = mediaRef.current;

    if (!media || !isLoopingSelectionRef.current || end <= start) {
      setIsPlayingSelection(false);
      return;
    }

    media.currentTime = start;
    setCurrentTime(start);
    void media.play().catch(() => {
      isLoopingSelectionRef.current = false;
      setIsPlayingSelection(false);
    });
  }

  function handlePause() {
    if (!isLoopingSelectionRef.current) {
      setIsPlayingSelection(false);
    }
  }

  useEffect(() => {
    if (!duration) {
      setMediaActions(null);
      return;
    }

    if (isTrimConfirmed) {
      if (isCoverConfirmed && isVideo) {
        setMediaActions(
          <Button
            type="button"
            aria-label={t("create.backCover")}
            variant="outline"
            className="h-11 w-11 rounded-full p-0"
            disabled={!duration || disableActions}
            onClick={editCoverImage}
          >
            <ArrowLeft size={16} />
          </Button>,
        );
      } else {
        setMediaActions(
          <>
            <Button
              type="button"
              aria-label={t("create.backTrim")}
              variant="outline"
              className="h-11 w-11 rounded-full p-0"
              disabled={!duration || disableActions}
              onClick={editTrimSelection}
            >
              <ArrowLeft size={16} />
            </Button>
            {isVideo ? (
              <Button
                type="button"
                aria-label={t("create.confirmCover")}
                className="h-11 w-11 rounded-full p-0"
                disabled={!duration || disableActions}
                onClick={confirmCoverImage}
              >
                <Check size={16} />
              </Button>
            ) : null}
          </>,
        );
      }
    } else {
      setMediaActions(
        <>
          <Button
            type="button"
            aria-label={t("create.backSource")}
            variant="outline"
            className="h-11 w-11 rounded-full p-0"
            disabled={!duration || disableActions}
            onClick={onResetSource}
          >
            <ArrowLeft size={16} />
          </Button>
          <Button
            type="button"
            aria-label={t("create.confirmTrim")}
            className="h-11 w-11 rounded-full p-0"
            disabled={!duration || end <= start || disableActions}
            onClick={confirmTrimSelection}
          >
            <Check size={16} />
          </Button>
        </>,
      );
    }

    return () => setMediaActions(null);
  }, [
    confirmCoverImage,
    confirmTrimSelection,
    duration,
    editCoverImage,
    editTrimSelection,
    end,
    disableActions,
    isCoverConfirmed,
    isTrimConfirmed,
    isVideo,
    onResetSource,
    setMediaActions,
    start,
    t,
  ]);

  return (
    <div
      className={
        isCompactCoverPreview
          ? "relative w-full overflow-visible"
          : "border-border bg-card relative mx-auto overflow-hidden rounded-[8px] border"
      }
      style={isCompactCoverPreview ? undefined : mediaFrameStyle}
    >
      <div
        className={
          isCompactCoverPreview
            ? "border-border relative mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-[8px] border bg-black"
            : "relative h-full w-full overflow-hidden bg-[#1e1c19]"
        }
      >
        {isVideo ? (
          <video
            ref={setMediaElement}
            className={
              isCompactCoverPreview
                ? "pointer-events-none absolute h-px w-px opacity-0"
                : "pointer-events-none block h-full w-full object-fill"
            }
            src={source}
            playsInline
            preload="metadata"
            onCanPlay={handleLoadedMetadata}
            onDurationChange={handleLoadedMetadata}
            onLoadedData={handleLoadedMetadata}
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleEnded}
            onPause={handlePause}
          />
        ) : null}
        {isAudio && !isVideo ? (
          <div className="grid aspect-video w-full place-items-center bg-[#2f2c28]">
            <audio
              ref={setMediaElement}
              src={source}
              preload="metadata"
              onCanPlay={handleLoadedMetadata}
              onDurationChange={handleLoadedMetadata}
              onLoadedData={handleLoadedMetadata}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              onEnded={handleEnded}
              onPause={handlePause}
            />
            <p className="px-4 text-center text-lg font-black text-white">
              {label}
            </p>
          </div>
        ) : null}

        {isCoverConfirmed && isVideo ? (
          <CoverImagePreview
            source={source}
            start={start}
            end={end}
            thumbnail={thumbnail}
            cropX={cropX}
            cropY={cropY}
            cropSize={cropSize}
          />
        ) : null}

        {isTrimConfirmed && isVideo && !isCoverConfirmed ? (
          <div
            ref={cropAreaRef}
            aria-label={t("create.coverArea")}
            className="pointer-events-none absolute inset-0"
          >
            <div
              ref={cropBoxRef}
              aria-label={t("create.moveCover")}
              aria-description={t("create.moveCoverDescription")}
              data-cover-crop
              tabIndex={0}
              className="pointer-events-auto absolute z-30 aspect-square cursor-move touch-none rounded-[6px] border-2 border-[#ec4b36] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] outline-none focus-visible:ring-2 focus-visible:ring-[#ec4b36]/40"
              style={{
                left: `${cropX * 100}%`,
                top: `${cropY * 100}%`,
                width: `${cropWidthRatio * 100}%`,
                transform: "translate(-50%, -50%)",
              }}
              onPointerDown={startCoverCropDrag}
              onPointerMove={dragCoverCrop}
              onPointerUp={finishCoverCropPointer}
              onPointerCancel={finishCoverCropPointer}
              onLostPointerCapture={finishCoverCropPointer}
              onKeyDown={moveCoverCropWithKeyboard}
            >
              {coverCropCorners.map(({ corner, className }) => (
                <button
                  key={corner}
                  type="button"
                  aria-label={t(
                    corner === "northwest"
                      ? "create.resizeNorthwest"
                      : corner === "northeast"
                        ? "create.resizeNortheast"
                        : corner === "southwest"
                          ? "create.resizeSouthwest"
                          : "create.resizeSoutheast",
                  )}
                  aria-describedby="resize-cover-crop-help"
                  data-cover-crop-corner={corner}
                  className={`absolute z-10 grid size-11 touch-none place-items-center rounded-full bg-transparent focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none [@media(pointer:coarse)]:hidden ${className}`}
                  onPointerDown={(event) => startCoverCropResize(event, corner)}
                  onPointerMove={resizeCoverCrop}
                  onPointerUp={finishCoverCropPointer}
                  onPointerCancel={finishCoverCropPointer}
                  onLostPointerCapture={finishCoverCropPointer}
                  onKeyDown={resizeCoverCropWithKeyboard}
                >
                  <span className="block size-3.5 rounded-[3px] border-2 border-white bg-[#ec4b36] shadow-md" />
                </button>
              ))}
              <span id="resize-cover-crop-help" className="sr-only">
                {t("create.resizeHelp")}
              </span>
            </div>
            <p className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1.5 text-center text-xs font-black whitespace-nowrap text-white shadow-sm">
              <span className="[@media(pointer:coarse)]:hidden">
                {t("create.dragCorners")}
              </span>
              <span className="hidden [@media(pointer:coarse)]:inline">
                {t("create.dragPinch")}
              </span>
            </p>
          </div>
        ) : null}

        {duration && !isTrimConfirmed ? (
          <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center">
            <Button
              type="button"
              aria-label={
                isPlayingSelection ? t("create.stopTrim") : t("create.playTrim")
              }
              className="pointer-events-auto h-16 w-16 rounded-full p-0 shadow-lg ring-1 ring-white/30"
              disabled={!duration || end <= start}
              onClick={toggleSelectionPlayback}
            >
              {isPlayingSelection ? (
                <Square size={22} fill="currentColor" />
              ) : (
                <Play size={22} />
              )}
            </Button>
          </div>
        ) : null}

        {duration && !isCoverConfirmed ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 pt-10 pb-2 text-white sm:px-4">
            <div className="pointer-events-auto">
              {isTrimConfirmed && isVideo ? (
                <ThumbnailScrubber
                  start={start}
                  end={end}
                  thumbnail={thumbnail}
                  setThumbnail={updateThumbnail}
                />
              ) : (
                <TrimRangeSlider
                  duration={duration}
                  currentTime={currentTime}
                  start={start}
                  end={end}
                  setStartSeconds={setStartSeconds}
                  setEndSeconds={setEndSeconds}
                  seekTo={seekTo}
                />
              )}
            </div>
          </div>
        ) : null}

        {!duration ? (
          <div className="absolute inset-0 grid place-items-center bg-black/30">
            <p className="rounded-full bg-black/55 px-4 py-2 text-sm font-black text-white">
              {t("create.loadingControls")}
            </p>
          </div>
        ) : null}
      </div>
      <div className="sr-only" aria-live="polite">
        {t("create.trimStatus", {
          start: formatSeconds(start),
          end: formatSeconds(end),
          current: formatSeconds(currentTime),
          size: Math.round(cropSize * 100),
        })}
      </div>
    </div>
  );
}

function CoverImagePreview({
  source,
  start,
  end,
  thumbnail,
  cropX,
  cropY,
  cropSize,
}: {
  source: string;
  start: number;
  end: number;
  thumbnail: number;
  cropX: number;
  cropY: number;
  cropSize: number;
}) {
  const { t } = useI18n();
  const coverVideoRef = useRef<HTMLVideoElement | null>(null);
  const audioVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [coverDimensions, setCoverDimensions] =
    useState<MediaDimensions | null>(null);
  const coverFrameStyle = getCoverFrameStyle({
    dimensions: coverDimensions,
    cropX,
    cropY,
    cropSize,
  });

  useEffect(() => {
    const video = coverVideoRef.current;

    if (!video) {
      return;
    }

    const previewVideo = video;

    function syncCoverDimensions() {
      if (previewVideo.videoWidth <= 0 || previewVideo.videoHeight <= 0) {
        return;
      }

      setCoverDimensions({
        width: previewVideo.videoWidth,
        height: previewVideo.videoHeight,
      });
    }

    function seekPreviewFrame() {
      syncCoverDimensions();

      try {
        previewVideo.currentTime = thumbnail;
      } catch {
        // The preview frame will update once metadata is available.
      }
    }

    previewVideo.addEventListener("loadeddata", syncCoverDimensions);
    previewVideo.addEventListener("canplay", syncCoverDimensions);

    if (previewVideo.readyState >= 1) {
      seekPreviewFrame();
    } else {
      previewVideo.addEventListener("loadedmetadata", seekPreviewFrame, {
        once: true,
      });
    }

    return () => {
      previewVideo.removeEventListener("loadeddata", syncCoverDimensions);
      previewVideo.removeEventListener("canplay", syncCoverDimensions);
      previewVideo.removeEventListener("loadedmetadata", seekPreviewFrame);
    };
  }, [thumbnail]);

  useEffect(() => {
    const video = audioVideoRef.current;

    if (!video) {
      return;
    }

    const playbackVideo = video;

    function handleTimeUpdate() {
      if (playbackVideo.currentTime >= end) {
        playbackVideo.pause();
        playbackVideo.currentTime = start;
        setIsPlaying(false);
      }
    }

    function handleEnded() {
      playbackVideo.currentTime = start;
      setIsPlaying(false);
    }

    playbackVideo.addEventListener("timeupdate", handleTimeUpdate);
    playbackVideo.addEventListener("ended", handleEnded);

    return () => {
      playbackVideo.removeEventListener("timeupdate", handleTimeUpdate);
      playbackVideo.removeEventListener("ended", handleEnded);
    };
  }, [end, start]);

  function toggleAudioPlayback() {
    const video = audioVideoRef.current;

    if (!video) {
      return;
    }

    if (isPlaying) {
      video.pause();
      video.currentTime = start;
      setIsPlaying(false);
      return;
    }

    video.currentTime = start;
    setIsPlaying(true);
    void video.play().catch(() => {
      setIsPlaying(false);
    });
  }

  return (
    <div className="relative z-20 aspect-square w-full overflow-hidden bg-black">
      <div className="relative h-full w-full overflow-hidden bg-black">
        <video
          ref={coverVideoRef}
          aria-label={t("create.selectedCover")}
          className="pointer-events-none absolute max-h-none max-w-none object-fill"
          style={coverFrameStyle}
          src={source}
          muted
          playsInline
          preload="auto"
        />
        <video
          ref={audioVideoRef}
          className="pointer-events-none absolute h-px w-px opacity-0"
          src={source}
          playsInline
          preload="metadata"
        />
        <div className="absolute inset-0 grid place-items-center bg-black/10">
          <button
            type="button"
            aria-label={
              isPlaying ? t("create.stopAudio") : t("create.playAudio")
            }
            className="grid h-14 w-14 cursor-pointer place-items-center rounded-full bg-[#ec4b36] text-white shadow-lg ring-1 ring-white/30 transition-colors hover:bg-[#d83f2f] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            onClick={toggleAudioPlayback}
          >
            {isPlaying ? (
              <Square size={22} fill="currentColor" />
            ) : (
              <Play size={22} fill="currentColor" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function ThumbnailScrubber({
  start,
  end,
  thumbnail,
  setThumbnail,
}: {
  start: number;
  end: number;
  thumbnail: number;
  setThumbnail: (value: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex h-16 touch-none items-center px-6">
      <Range
        label={t("create.thumbnailFrame")}
        max={end}
        min={start}
        step={TRIM_STEP_SECONDS}
        values={[thumbnail]}
        onChange={(values) => setThumbnail(values[0] ?? start)}
        renderTrack={({ props, children, isDragged }) => {
          const { ref, ...trackProps } = props;

          return (
            <div
              {...trackProps}
              ref={ref}
              className="relative h-5 w-full touch-none rounded-full bg-[#e2dbd0]"
              style={{
                ...trackProps.style,
                cursor: isDragged ? "grabbing" : "grab",
              }}
            >
              {children}
            </div>
          );
        }}
        renderThumb={({ props, isDragged }) => {
          const { key, ...thumbProps } = props;

          return (
            <div
              key={key}
              {...thumbProps}
              aria-label={t("create.thumbnailFrame")}
              className={`grid h-12 w-5 cursor-ew-resize touch-none place-items-center rounded-sm bg-transparent outline-none ${
                isDragged ? "ring-2 ring-[#ec4b36]/40" : ""
              }`}
              style={{
                ...thumbProps.style,
                cursor: "ew-resize",
                zIndex: 30,
              }}
            >
              <span className="h-8 w-2 rounded-[2px] border-x-2 border-y-2 border-[#ec4b36]" />
            </div>
          );
        }}
      />
    </div>
  );
}

function TrimRangeSlider({
  duration,
  currentTime,
  start,
  end,
  setStartSeconds,
  setEndSeconds,
  seekTo,
}: {
  duration: number;
  currentTime: number;
  start: number;
  end: number;
  setStartSeconds: Dispatch<SetStateAction<string>>;
  setEndSeconds: Dispatch<SetStateAction<string>>;
  seekTo: (value: number) => void;
}) {
  const { t } = useI18n();
  const [trackElement, setTrackElement] = useState<HTMLDivElement | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const max = duration || 0;
  const selectionLeft = max ? clampNumber((start / max) * 100, 0, 100) : 0;
  const selectionWidth = max
    ? clampNumber(((end - start) / max) * 100, 0, 100)
    : 0;
  const selectionCenter = selectionLeft + selectionWidth / 2;
  const trimLength = Math.max(0, end - start);
  const playbackProgress = trimLength
    ? clampNumber(((currentTime - start) / trimLength) * 100, 0, 100)
    : 0;
  const selectedPixelWidth = trackWidth * (selectionWidth / 100);
  const showTrimLengthLabel = selectedPixelWidth >= 42;
  const dragTargetWidth = trackWidth
    ? Math.max(selectedPixelWidth, 44)
    : undefined;

  const setMeasuredTrackElement = useCallback(
    (element: HTMLDivElement | null) => {
      setTrackElement((current) => (current === element ? current : element));
    },
    [],
  );

  const updateRange = useCallback(
    (nextValues: number[]) => {
      const nextRange = normalizeTrimRange(nextValues, [start, end], max);

      setStartSeconds(formatSeconds(nextRange[0]));
      setEndSeconds(formatSeconds(nextRange[1]));
      seekTo(nextRange[0]);
    },
    [end, max, seekTo, setEndSeconds, setStartSeconds, start],
  );

  useEffect(() => {
    if (!trackElement) {
      return;
    }

    function updateTrackWidth() {
      setTrackWidth(trackElement?.getBoundingClientRect().width ?? 0);
    }

    updateTrackWidth();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateTrackWidth);

    resizeObserver?.observe(trackElement);
    window.addEventListener("resize", updateTrackWidth);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", updateTrackWidth);
    };
  }, [trackElement]);

  if (!duration) {
    return (
      <div className="border-border bg-muted text-muted-foreground grid h-16 place-items-center rounded-[8px] border border-dashed text-sm font-bold">
        {t("create.loadingControls")}
      </div>
    );
  }

  return (
    <div className="flex h-16 touch-none items-center px-6">
      <Range
        allowOverlap={false}
        draggableTrack
        label={t("create.trimRange")}
        max={max}
        min={0}
        step={TRIM_STEP_SECONDS}
        values={[start, end]}
        onChange={updateRange}
        renderTrack={({ props, children, isDragged }) => {
          const { onMouseDown, onTouchStart, ref, ...trackProps } = props;
          const barCursorClass = isDragged ? "cursor-grabbing" : "cursor-grab";

          return (
            <div
              {...trackProps}
              ref={(element) => {
                (ref as unknown as { current: HTMLDivElement | null }).current =
                  element;
                setMeasuredTrackElement(element);
              }}
              className="relative h-5 w-full touch-none rounded-full bg-[#e2dbd0]"
              style={{
                ...trackProps.style,
                cursor: "default",
              }}
            >
              <div
                className={`absolute top-0 z-10 h-full touch-none bg-[#ec4b36] ${barCursorClass}`}
                style={{
                  left: `${selectionLeft}%`,
                  width: `${selectionWidth}%`,
                  minWidth: selectedPixelWidth ? 16 : undefined,
                }}
                onMouseDown={onMouseDown}
                onTouchStart={onTouchStart}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none h-full bg-[#ff8a4d]"
                  style={{ width: `${playbackProgress}%` }}
                />
              </div>
              <div
                aria-hidden="true"
                className={`absolute top-1/2 z-20 h-11 -translate-x-1/2 -translate-y-1/2 touch-none ${barCursorClass}`}
                style={{
                  left: `${selectionCenter}%`,
                  width: dragTargetWidth,
                }}
                onMouseDown={onMouseDown}
                onTouchStart={onTouchStart}
              />
              {showTrimLengthLabel ? (
                <span
                  className={`absolute top-1/2 z-40 min-w-8 -translate-x-1/2 -translate-y-1/2 touch-none px-2 py-0.5 text-center text-[11px] leading-none font-black text-white ${barCursorClass}`}
                  style={{ left: `${selectionCenter}%` }}
                  onMouseDown={onMouseDown}
                  onTouchStart={onTouchStart}
                >
                  {formatDurationLabel(trimLength)}
                </span>
              ) : null}
              {children}
            </div>
          );
        }}
        renderThumb={({ props, index, isDragged }) => {
          const { key, ...thumbProps } = props;
          const cursor = index === 0 ? "w-resize" : "e-resize";
          const cursorClass =
            index === 0 ? "cursor-w-resize" : "cursor-e-resize";

          return (
            <div
              key={key}
              {...thumbProps}
              aria-label={
                index === 0 ? t("create.trimStart") : t("create.trimEnd")
              }
              className={`grid h-12 w-4 touch-none ${cursorClass} place-items-center rounded-sm bg-transparent outline-none ${
                isDragged ? "ring-2 ring-[#ec4b36]/40" : ""
              }`}
              style={{
                ...thumbProps.style,
                cursor,
                zIndex: 30,
              }}
            >
              <span
                className={`h-8 w-2 border-y-2 border-[#ec4b36] ${
                  index === 0
                    ? "rounded-l-[2px] border-l-2"
                    : "rounded-r-[2px] border-r-2"
                }`}
              />
            </div>
          );
        }}
      />
    </div>
  );
}

function detectProvider(input: string) {
  const trimmed = input.trim();

  if (!trimmed) {
    return null;
  }

  try {
    return detectMediaProvider(
      trimmed.startsWith("/") ? `http://localhost${trimmed}` : trimmed,
    );
  } catch {
    return "invalid-url";
  }
}

function isValidMediaSource(input: string) {
  const provider = detectProvider(input);

  return (
    provider === "direct-audio" ||
    provider === "direct-video" ||
    provider === "youtube" ||
    provider === "tiktok" ||
    provider === "instagram" ||
    provider === "facebook"
  );
}

function filenameFromSourceUrl(input: string) {
  if (!input) {
    return null;
  }

  try {
    const parsed = new URL(input, "http://localhost");
    const filename = parsed.pathname.split("/").filter(Boolean).at(-1);

    return filename ? decodeURIComponent(filename) : null;
  } catch {
    return null;
  }
}

function useCurrentOrigin() {
  return useSyncExternalStore(
    subscribeToOriginChanges,
    getCurrentOrigin,
    getServerOrigin,
  );
}

function subscribeToOriginChanges() {
  return () => {};
}

function getCurrentOrigin() {
  return window.location.origin;
}

function getServerOrigin() {
  return "";
}

function sourceUrlForOrigin(input: string, origin: string) {
  if (!input.startsWith("/") || !origin) {
    return input;
  }

  return `${origin}${input}`;
}

function suggestedWavvTitle(input: {
  fileName?: string;
  linkedTitle?: string;
  linkedFilename?: string;
  sourceUrl: string;
}) {
  return (
    cleanTitle(input.linkedTitle, { preserveCase: true }) ??
    cleanTitle(input.fileName) ??
    cleanTitle(input.linkedFilename) ??
    cleanTitle(filenameFromSourceUrl(input.sourceUrl) ?? undefined) ??
    "Wavv title"
  );
}

function cleanTitle(value?: string, options: { preserveCase?: boolean } = {}) {
  if (!value) {
    return null;
  }

  const withoutExtension = value.replace(/\.[^.]+$/, "");
  const normalized = withoutExtension
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return null;
  }

  return options.preserveCase ? normalized : toTitleCase(normalized);
}

function toTitleCase(value: string) {
  return value.replace(/\b[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (word) => {
    if (word.length <= 3 && word === word.toUpperCase()) {
      return word;
    }

    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
}

type LinkedPreview = {
  objectKey: string;
  provider: string;
  filename: string;
  title?: string;
  tags?: string[];
  sizeBytes: number;
  durationSeconds?: number;
  contentType: string;
  sourceUrl?: string;
  mediaUrl: string;
};

type UploadIntentResponse = {
  submissionId: string;
  objectKey: string;
  upload: {
    url: string;
    headers: Record<string, string>;
  };
};

type CompleteUploadResponse = {
  submissionId: string;
  status: string;
  jobCount: number;
};

type ErrorResponse = {
  code?: string;
  message: string;
};

function readFormString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseTagInput(input: string) {
  return normalizeTagValues(input.split(","));
}

function isValidTag(input: string) {
  const tag = normalizeTagValue(input);

  return tag.length > 0 && tag.length <= 32;
}

function normalizeTagValues(input: string[]) {
  return input.reduce<string[]>((tags, tag) => appendTag(tags, tag), []);
}

function appendTag(tags: string[], input: string) {
  const tag = normalizeTagValue(input);

  if (!tag || tags.includes(tag) || tags.length >= 12) {
    return tags;
  }

  return [...tags, tag];
}

function normalizeTagValue(input: string) {
  return input.trim().toLowerCase();
}

function readOptionalNumber(formData: FormData, key: string) {
  const value = readFormString(formData, key);

  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

async function readJsonResponse(response: Response) {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {
      message: response.ok
        ? "Preview returned an invalid response."
        : `Preview download failed: HTTP ${response.status}.`,
    };
  }
}

async function uploadFileToStorage(input: {
  file: File;
  upload: UploadIntentResponse["upload"];
}) {
  try {
    return await fetch(input.upload.url, {
      method: "PUT",
      headers: input.upload.headers,
      body: input.file,
    });
  } catch {
    throw new Error(
      "Upload failed before R2 accepted the file. Refresh and try again.",
    );
  }
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}

function normalizeTrimRange(
  nextValues: number[],
  previousValues: [number, number],
  max: number,
): [number, number] {
  const [previousStart, previousEnd] = previousValues;
  let [nextStart, nextEnd] = [...nextValues]
    .map((value) => clampNumber(value, 0, max))
    .sort((a, b) => a - b);
  const maxLength = Math.min(MAX_TRIM_SECONDS, max);

  if (nextEnd - nextStart > maxLength) {
    const startMoved = Math.abs(nextStart - previousStart);
    const endMoved = Math.abs(nextEnd - previousEnd);

    if (startMoved > endMoved) {
      nextStart = Math.max(0, nextEnd - maxLength);
    } else {
      nextEnd = Math.min(max, nextStart + maxLength);
    }
  }

  if (nextEnd - nextStart < MIN_TRIM_SECONDS && max >= MIN_TRIM_SECONDS) {
    if (Math.abs(nextStart - previousStart) > Math.abs(nextEnd - previousEnd)) {
      nextStart = Math.max(0, nextEnd - MIN_TRIM_SECONDS);
    } else {
      nextEnd = Math.min(max, nextStart + MIN_TRIM_SECONDS);
    }
  }

  return [roundToStep(nextStart), roundToStep(nextEnd)];
}

function roundToStep(value: number) {
  return Math.round(value / TRIM_STEP_SECONDS) * TRIM_STEP_SECONDS;
}

function formatSeconds(value: number) {
  if (!Number.isFinite(value)) {
    return "0";
  }

  return String(Math.round(value * 10) / 10);
}

function formatDurationLabel(value: number) {
  const rounded = Math.round(value * 10) / 10;

  if (!Number.isFinite(rounded)) {
    return "0s";
  }

  return Number.isInteger(rounded) ? `${rounded}s` : `${rounded.toFixed(1)}s`;
}

function pointDistance(first: CoverCropPointer, second: CoverCropPointer) {
  return Math.hypot(second.x - first.x, second.y - first.y);
}

function formatCropCoordinate(value: number) {
  return String(Math.round(clampNumber(value, 0, 1) * 1000) / 1000);
}

function getMediaFrameStyle(dimensions: MediaDimensions | null): CSSProperties {
  if (!dimensions) {
    return {
      aspectRatio: "16 / 9",
      width: "100%",
    };
  }

  const aspectRatio = `${dimensions.width} / ${dimensions.height}`;

  if (dimensions.height > dimensions.width) {
    const maxFrameHeight = "min(68vh, 42rem)";
    const frameRatio = dimensions.width / dimensions.height;

    return {
      aspectRatio,
      width: `min(100%, ${68 * frameRatio}vh, ${42 * frameRatio}rem)`,
      maxHeight: maxFrameHeight,
      maxWidth: "100%",
    };
  }

  return {
    aspectRatio,
    width: "100%",
  };
}

function getCoverFrameStyle(input: {
  dimensions: MediaDimensions | null;
  cropX: number;
  cropY: number;
  cropSize: number;
}): CSSProperties {
  if (!input.dimensions) {
    return {
      inset: 0,
      height: "100%",
      width: "100%",
    };
  }

  const sourceSize =
    Math.min(input.dimensions.width, input.dimensions.height) *
    effectiveCoverCropSizeRatio({ sizeRatio: input.cropSize });
  const widthScale = input.dimensions.width / sourceSize;
  const heightScale = input.dimensions.height / sourceSize;

  return {
    left: `${50 - input.cropX * widthScale * 100}%`,
    top: `${50 - input.cropY * heightScale * 100}%`,
    width: `${widthScale * 100}%`,
    height: `${heightScale * 100}%`,
  };
}
