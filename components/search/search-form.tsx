"use client";

import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/components/i18n/locale-provider";

type SearchFormProps = {
  defaultQuery?: string;
  action?: string;
};

export function SearchForm({
  defaultQuery = "",
  action = "/search",
}: SearchFormProps) {
  const { href, t } = useI18n();

  return (
    <form
      action={href(action)}
      className="flex flex-col gap-2 sm:flex-row sm:items-center"
    >
      <label className="relative block flex-1">
        <span className="sr-only">{t("search.label")}</span>
        <Search
          className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[#635c54]"
          size={20}
        />
        <Input
          name="q"
          defaultValue={defaultQuery}
          placeholder={t("search.placeholder")}
          className="h-12 pl-11"
        />
      </label>
      <Button type="submit" className="h-12 sm:min-w-32">
        {t("search.submit")}
      </Button>
    </form>
  );
}
