import { normalizeSearch } from "@/lib/normalize-search";

export type DuplicateComparisonInput = {
  titleA?: string;
  titleB?: string;
  transcriptA?: string;
  transcriptB?: string;
  durationA?: number;
  durationB?: number;
  sourceUrlA?: string;
  sourceUrlB?: string;
  hashA?: string;
  hashB?: string;
};

export function scoreDuplicateCandidate(input: DuplicateComparisonInput) {
  if (input.hashA && input.hashA === input.hashB) {
    return 1;
  }

  if (input.sourceUrlA && input.sourceUrlA === input.sourceUrlB) {
    return 0.95;
  }

  const weightedScores = [
    weighted(
      similarity(input.titleA, input.titleB),
      0.3,
      input.titleA,
      input.titleB,
    ),
    weighted(
      similarity(input.transcriptA, input.transcriptB),
      0.5,
      input.transcriptA,
      input.transcriptB,
    ),
    input.durationA && input.durationB
      ? {
          score: Math.max(
            0,
            1 - Math.abs(input.durationA - input.durationB) / 5,
          ),
          weight: 0.2,
        }
      : null,
  ].filter((item): item is { score: number; weight: number } => Boolean(item));

  const weightTotal = weightedScores.reduce(
    (sum, item) => sum + item.weight,
    0,
  );

  if (weightTotal === 0) {
    return 0;
  }

  return Number(
    (
      weightedScores.reduce((sum, item) => sum + item.score * item.weight, 0) /
      weightTotal
    ).toFixed(3),
  );
}

function weighted(
  score: number,
  weight: number,
  left?: string,
  right?: string,
) {
  if (!left || !right) {
    return null;
  }

  return { score, weight };
}

function similarity(left?: string, right?: string) {
  const a = normalizeSearch(left ?? "");
  const b = normalizeSearch(right ?? "");

  if (!a || !b) {
    return 0;
  }

  if (a === b) {
    return 1;
  }

  const aTerms = new Set(a.split(" "));
  const bTerms = new Set(b.split(" "));
  const intersection = [...aTerms].filter((term) => bTerms.has(term)).length;
  const union = new Set([...aTerms, ...bTerms]).size;

  return union === 0 ? 0 : intersection / union;
}
