const MAX_GENERATED_TITLE_LENGTH = 20;

const tagRules = [
  {
    tags: ["laugh", "funny"],
    pattern:
      /\b(laugh(?:ter|ing|s|ed)?|chuckl(?:e|es|ing|ed)|giggl(?:e|es|ing|ed)|risada|rindo)\b/i,
  },
  {
    tags: ["applause", "celebration"],
    pattern: /\b(applause|clapping|claps|ovation|aplausos?)\b/i,
  },
  {
    tags: ["celebration"],
    pattern:
      /\b(cheering|cheers|crowd cheers|celebration|celebrating|victory)\b/i,
  },
  {
    tags: ["scream", "shock"],
    pattern: /\b(scream(?:s|ing|ed)?|shriek(?:s|ing|ed)?|screaming)\b/i,
  },
  {
    tags: ["shock"],
    pattern:
      /\b(gasp(?:s|ing|ed)?|shocked|disbelief|no way|what the (?:hell|fuck))\b/i,
  },
  {
    tags: ["crying", "sad"],
    pattern:
      /\b(cry(?:ing|s|ied)?|sob(?:bing|s|bed)?|weeping|choro|chorando)\b/i,
  },
  {
    tags: ["angry"],
    pattern: /\b(angry|furious|rage|shouting angrily|yelling angrily)\b/i,
  },
  {
    tags: ["music"],
    pattern: /\b(music|sing(?:s|ing|er)?|song|melody|instrumental)\b/i,
  },
  {
    tags: ["sound-effect"],
    pattern:
      /\b(sound effect|sfx|airhorn|air horn|impact sound|explosion|gunshot|door slam)\b/i,
  },
  {
    tags: ["animal"],
    pattern: /\b(dog bark|barking|cat meow|meowing|roar|animal sound)\b/i,
  },
] as const;

export const majorAudioTagNames = [
  "laugh",
  "funny",
  "applause",
  "celebration",
  "scream",
  "shock",
  "crying",
  "sad",
  "angry",
  "music",
  "sound-effect",
  "animal",
] as const;

export function normalizeTranscript(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function titleFromTranscript(transcript: string) {
  const normalized = normalizeTranscript(transcript)
    .replace(/^\[[^\]]+\]\s*/u, "")
    .trim();

  if (normalized.length <= MAX_GENERATED_TITLE_LENGTH) {
    return normalized;
  }

  const candidate = normalized.slice(0, MAX_GENERATED_TITLE_LENGTH - 1);
  const lastSpace = candidate.lastIndexOf(" ");
  const shortened =
    lastSpace >= 8 ? candidate.slice(0, lastSpace) : candidate.trimEnd();

  return `${shortened}…`;
}

export function inferMajorAudioTags(input: {
  transcript: string;
  title?: string;
}) {
  const searchable = `${input.title ?? ""}\n${input.transcript}`;
  const tags = new Set<string>();

  for (const rule of tagRules) {
    if (rule.pattern.test(searchable)) {
      rule.tags.forEach((tag) => tags.add(tag));
    }
  }

  return [...tags];
}
