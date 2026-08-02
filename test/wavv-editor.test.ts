import { describe, expect, it } from "vitest";

import {
  ownedWavvWhere,
  parseEditableWavvInput,
  parseOwnedWavvId,
  uniqueWavvObjectKeys,
} from "@/lib/waves/editor";

describe("account Wavv editor", () => {
  it("normalizes and deduplicates editable tags", () => {
    const result = parseEditableWavvInput(
      formData({
        wavvId: "wavv_123",
        title: "  A better title  ",
        tags: " Funny, wow, funny ",
      }),
    );

    expect(result).toEqual({
      ok: true,
      data: {
        wavvId: "wavv_123",
        title: "A better title",
        tags: ["funny", "wow"],
      },
    });
  });

  it("rejects a blank title", () => {
    const result = parseEditableWavvInput(
      formData({ wavvId: "wavv_123", title: " ", tags: "" }),
    );

    expect(result).toEqual({
      ok: false,
      message: "Add a title before saving.",
    });
  });

  it("rejects more than twelve tags", () => {
    const tags = Array.from({ length: 13 }, (_, index) => `tag-${index}`);
    const result = parseEditableWavvInput(
      formData({ wavvId: "wavv_123", title: "Title", tags: tags.join(",") }),
    );

    expect(result).toEqual({
      ok: false,
      message: "Use no more than 12 tags.",
    });
  });

  it("rejects tags longer than thirty-two characters", () => {
    const result = parseEditableWavvInput(
      formData({
        wavvId: "wavv_123",
        title: "Title",
        tags: "a".repeat(33),
      }),
    );

    expect(result).toEqual({
      ok: false,
      message: "Keep each tag under 32 characters.",
    });
  });

  it("scopes mutations to both the Wavv and owning user", () => {
    expect(ownedWavvWhere("user_123", "wavv_123")).toEqual({
      id: "wavv_123",
      uploaderId: "user_123",
    });
  });

  it("validates delete IDs and deduplicates media keys", () => {
    expect(parseOwnedWavvId(formData({ wavvId: "wavv_123" })).success).toBe(
      true,
    );
    expect(
      uniqueWavvObjectKeys(["audio.mp3", null, "audio.mp3", "image.jpg"]),
    ).toEqual(["audio.mp3", "image.jpg"]);
  });
});

function formData(values: Record<string, string>) {
  const data = new FormData();

  for (const [key, value] of Object.entries(values)) {
    data.set(key, value);
  }

  return data;
}
