import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SearchFormProps = {
  defaultQuery?: string;
  action?: string;
};

export function SearchForm({
  defaultQuery = "",
  action = "/search",
}: SearchFormProps) {
  return (
    <form
      action={action}
      className="flex flex-col gap-2 sm:flex-row sm:items-center"
    >
      <label className="relative block flex-1">
        <span className="sr-only">Search Wavvs</span>
        <Search
          className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[#635c54]"
          size={20}
        />
        <Input
          name="q"
          defaultValue={defaultQuery}
          placeholder="Search memes, quotes, emotions, or situations"
          className="h-12 pl-11"
        />
      </label>
      <Button type="submit" className="h-12 sm:min-w-32">
        Search
      </Button>
    </form>
  );
}
