import type { AliasSource } from "@prisma/client";

import type { Locale } from "@/lib/i18n/config";
import { localizedTagName } from "@/lib/tags/catalog";

export type TagAssociation = {
  source: AliasSource;
  tag: {
    name: string;
  };
};

export function publicTagNames(tags: TagAssociation[], locale?: Locale) {
  return uniqueTagNames(
    tags.filter(({ source }) => source !== "AI"),
    locale,
  );
}

export function aiTagNames(tags: TagAssociation[], locale?: Locale) {
  return uniqueTagNames(
    tags.filter(({ source }) => source === "AI"),
    locale,
  );
}

function uniqueTagNames(
  tags: Array<{ tag: { name: string } }>,
  locale?: Locale,
) {
  return [
    ...new Set(
      tags.map(({ tag }) =>
        locale ? localizedTagName(tag.name, locale) : tag.name,
      ),
    ),
  ];
}
