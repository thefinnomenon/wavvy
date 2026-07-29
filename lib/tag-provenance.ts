import type { AliasSource } from "@prisma/client";

export type TagAssociation = {
  source: AliasSource;
  tag: {
    name: string;
  };
};

export function publicTagNames(tags: TagAssociation[]) {
  return uniqueTagNames(tags.filter(({ source }) => source !== "AI"));
}

export function aiTagNames(tags: TagAssociation[]) {
  return uniqueTagNames(tags.filter(({ source }) => source === "AI"));
}

function uniqueTagNames(tags: Array<{ tag: { name: string } }>) {
  return [...new Set(tags.map(({ tag }) => tag.name))];
}
