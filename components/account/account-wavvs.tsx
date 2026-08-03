"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { Save, Trash2, TriangleAlert } from "lucide-react";

import { removeAccountWavv, saveAccountWavv } from "@/app/account/actions";
import type { AccountWavvActionState } from "@/app/account/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputLabel,
  TagsInputList,
} from "@/components/ui/tags-input";
import { WavvCoverCard } from "@/components/waves/wave-cover-card";
import { cn } from "@/lib/utils";
import {
  MAX_WAVV_TAG_LENGTH,
  MAX_WAVV_TAGS,
  MAX_WAVV_TITLE_LENGTH,
} from "@/lib/waves/editor";
import type { AccountWavv } from "@/server/services/account-wavvs";

type AccountWavvsProps = {
  wavvs: AccountWavv[];
  nextCursor: string | null;
  isLaterPage: boolean;
};

const initialAccountWavvActionState: AccountWavvActionState = {
  status: "idle",
  message: "",
};

export function AccountWavvs({
  wavvs,
  nextCursor,
  isLaterPage,
}: AccountWavvsProps) {
  return (
    <section className="grid gap-4" aria-labelledby="your-wavvs-heading">
      <div>
        <h2
          id="your-wavvs-heading"
          className="text-2xl font-black text-[#2f2c28]"
        >
          Your Wavvs
        </h2>
        <p className="mt-1 text-sm font-semibold text-[#635c54]">
          Edit how your Wavvs appear or remove ones you no longer want.
        </p>
      </div>

      {wavvs.length ? (
        <div className="grid gap-4">
          {wavvs.map((wavv, index) => (
            <AccountWavvEditor
              key={wavv.id}
              wavv={wavv}
              eagerImage={index === 0}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-[8px] border border-[#e2dbd0] bg-white p-6">
          <p className="font-black text-[#2f2c28]">
            {isLaterPage
              ? "There are no more Wavvs on this page."
              : "You have not created any Wavvs yet."}
          </p>
          {!isLaterPage ? (
            <Button asChild className="mt-4">
              <Link href="/create">Create your first Wavv</Link>
            </Button>
          ) : null}
        </div>
      )}

      {isLaterPage || nextCursor ? (
        <nav
          className="flex items-center justify-between gap-3"
          aria-label="Wavv pages"
        >
          <Button asChild variant="outline">
            <Link href="/account">First page</Link>
          </Button>
          {nextCursor ? (
            <Button asChild variant="outline">
              <Link href={`/account?cursor=${encodeURIComponent(nextCursor)}`}>
                Next
              </Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}

function AccountWavvEditor({
  wavv,
  eagerImage,
}: {
  wavv: AccountWavv;
  eagerImage: boolean;
}) {
  const router = useRouter();
  const saveFormId = `save-wavv-${wavv.id}`;
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [title, setTitle] = useState(wavv.title);
  const [tags, setTags] = useState(wavv.tags);
  const [saveState, saveAction, isSaving] = useActionState(
    saveAccountWavv,
    initialAccountWavvActionState,
  );
  const [deleteState, deleteAction, isDeleting] = useActionState(
    removeAccountWavv,
    initialAccountWavvActionState,
  );

  useEffect(() => {
    if (saveState.status === "success" || deleteState.status === "success") {
      router.refresh();
    }
  }, [deleteState.status, router, saveState.status]);

  return (
    <article className="grid gap-5 rounded-[8px] border border-[#e2dbd0] bg-white p-5 md:grid-cols-[11rem_minmax(0,1fr)] md:items-start">
      <WavvCoverCard
        wave={wavv}
        className="w-44 justify-self-center md:justify-self-start"
        imageSizes="176px"
        eagerImage={eagerImage}
      />

      <div className="grid min-w-0 gap-4">
        {wavv.status !== "PUBLISHED" ? (
          <div>
            <Badge>{formatStatus(wavv.status)}</Badge>
          </div>
        ) : null}

        <form id={saveFormId} action={saveAction} className="grid gap-4">
          <input type="hidden" name="wavvId" value={wavv.id} />
          <input type="hidden" name="tags" value={tags.join(",")} />

          <label className="grid gap-2" htmlFor={`title-${wavv.id}`}>
            <span className="text-sm font-black text-[#635c54]">Title</span>
            <Input
              id={`title-${wavv.id}`}
              name="title"
              value={title}
              maxLength={MAX_WAVV_TITLE_LENGTH}
              disabled={isSaving || isDeleting}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <TagsInput
            addOnPaste
            blurBehavior="add"
            delimiter=","
            editable
            max={MAX_WAVV_TAGS}
            disabled={isSaving || isDeleting}
            onValidate={isValidTag}
            onValueChange={(values) => setTags(normalizeTags(values))}
            value={tags}
          >
            {({ value }) => (
              <>
                <div className="grid gap-1">
                  <TagsInputLabel>Tags</TagsInputLabel>
                  <p className="text-sm font-semibold text-[#635c54]">
                    Separate tags with commas. Use up to {MAX_WAVV_TAGS}.
                  </p>
                </div>
                <TagsInputList>
                  {value.map((tag) => (
                    <TagsInputItem key={tag} value={tag}>
                      {tag}
                    </TagsInputItem>
                  ))}
                  <TagsInputInput
                    placeholder={value.length ? "Add tag" : "funny, wow"}
                    autoComplete="off"
                    disabled={isSaving || isDeleting}
                  />
                </TagsInputList>
              </>
            )}
          </TagsInput>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2dbd0] pt-4">
          <p
            role={saveState.status === "error" ? "alert" : "status"}
            aria-live="polite"
            className={cn(
              "min-h-5 text-sm font-bold",
              saveState.status === "error"
                ? "text-red-700 dark:text-red-300"
                : "text-[#0b765e] dark:text-[#70e0c4]",
            )}
          >
            {saveState.message}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              form={saveFormId}
              disabled={isSaving || isDeleting}
            >
              <Save aria-hidden="true" className="size-4" />
              {isSaving ? "Saving..." : "Save changes"}
            </Button>

            <Button
              ref={deleteTriggerRef}
              type="button"
              variant="ghost"
              disabled={isSaving || isDeleting}
              className="text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-300 dark:hover:bg-red-950/40"
              onClick={() => deleteDialogRef.current?.showModal()}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </Button>
          </div>
        </div>
      </div>

      <dialog
        ref={deleteDialogRef}
        aria-labelledby={`delete-wavv-title-${wavv.id}`}
        aria-describedby={`delete-wavv-description-${wavv.id}`}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-[12px] border border-[#e2dbd0] bg-white p-0 text-[#2f2c28] shadow-2xl backdrop:bg-black/45"
        onClose={() => deleteTriggerRef.current?.focus()}
      >
        <form action={deleteAction} className="grid gap-5 p-6">
          <input type="hidden" name="wavvId" value={wavv.id} />

          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700">
              <TriangleAlert aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2
                id={`delete-wavv-title-${wavv.id}`}
                className="text-xl font-black"
              >
                Delete this Wavv?
              </h2>
              <p
                id={`delete-wavv-description-${wavv.id}`}
                className="mt-1 text-sm font-semibold text-[#635c54]"
              >
                “{wavv.title}” and its media will be permanently deleted.
              </p>
            </div>
          </div>

          {deleteState.status === "error" ? (
            <p role="alert" className="text-sm font-bold text-red-700">
              {deleteState.message}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => deleteDialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isDeleting}
              className="bg-red-700 text-white hover:bg-red-800"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              {isDeleting ? "Deleting..." : "Delete Wavv"}
            </Button>
          </div>
        </form>
      </dialog>
    </article>
  );
}

function isValidTag(input: string) {
  const tag = input.trim().toLowerCase();
  return tag.length > 0 && tag.length <= MAX_WAVV_TAG_LENGTH;
}

function normalizeTags(values: string[]) {
  return [...new Set(values.map((tag) => tag.trim().toLowerCase()))]
    .filter(Boolean)
    .slice(0, MAX_WAVV_TAGS);
}

function formatStatus(status: AccountWavv["status"]) {
  return status
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
