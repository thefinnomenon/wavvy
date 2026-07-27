const punctuationPattern = /[!"#$%&'()*+,./:;<=>?@[\\\]^_`{|}~-]/g;
const whitespacePattern = /\s+/g;

export function normalizeSearch(input: string) {
  return input
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(punctuationPattern, " ")
    .trim()
    .replace(whitespacePattern, " ");
}

export function searchMatches(query: string, values: string[]) {
  const normalizedQuery = normalizeSearch(query);

  if (!normalizedQuery) {
    return true;
  }

  return values.some((value) =>
    normalizeSearch(value).includes(normalizedQuery),
  );
}
