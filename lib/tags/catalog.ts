import type { Locale } from "@/lib/i18n/config";
import { normalizeSearch } from "@/lib/normalize-search";

type TagConcept = {
  key: string;
  labels: Record<Locale, string>;
  aliases?: Partial<Record<Locale, readonly string[]>>;
};

export const tagCatalog = [
  {
    key: "laugh",
    labels: { en: "Laugh", "pt-BR": "Risada" },
    aliases: {
      en: ["laughter", "laughing"],
      "pt-BR": ["rindo", "gargalhada", "gargalhando"],
    },
  },
  {
    key: "funny",
    labels: { en: "Funny", "pt-BR": "Engraçado" },
    aliases: {
      en: ["humorous", "comedy"],
      "pt-BR": ["engraçada", "cômico", "cômica", "comédia"],
    },
  },
  {
    key: "applause",
    labels: { en: "Applause", "pt-BR": "Aplausos" },
    aliases: { en: ["clapping"], "pt-BR": ["palmas"] },
  },
  {
    key: "celebration",
    labels: { en: "Celebration", "pt-BR": "Comemoração" },
    aliases: {
      en: ["celebrating"],
      "pt-BR": ["celebração", "celebrando", "festa"],
    },
  },
  {
    key: "scream",
    labels: { en: "Scream", "pt-BR": "Grito" },
    aliases: { en: ["screaming"], "pt-BR": ["gritando"] },
  },
  {
    key: "shock",
    labels: { en: "Shock", "pt-BR": "Choque" },
    aliases: { en: ["shocked"], "pt-BR": ["chocado", "chocada"] },
  },
  {
    key: "crying",
    labels: { en: "Crying", "pt-BR": "Choro" },
    aliases: { en: ["cry"], "pt-BR": ["chorando"] },
  },
  {
    key: "sad",
    labels: { en: "Sad", "pt-BR": "Triste" },
    aliases: { en: ["sadness"], "pt-BR": ["tristeza"] },
  },
  {
    key: "angry",
    labels: { en: "Angry", "pt-BR": "Irritado" },
    aliases: {
      en: ["anger"],
      "pt-BR": ["irritada", "zangado", "zangada", "raiva"],
    },
  },
  {
    key: "music",
    labels: { en: "Music", "pt-BR": "Música" },
    aliases: { en: ["song"], "pt-BR": ["canção"] },
  },
  {
    key: "sound-effect",
    labels: { en: "Sound effect", "pt-BR": "Efeito sonoro" },
    aliases: {
      en: ["sound effects", "sfx"],
      "pt-BR": ["efeitos sonoros"],
    },
  },
  {
    key: "animal",
    labels: { en: "Animal", "pt-BR": "Animal" },
    aliases: { en: ["animals"], "pt-BR": ["animais"] },
  },
  {
    key: "reaction",
    labels: { en: "Reaction", "pt-BR": "Reação" },
    aliases: { en: ["react"], "pt-BR": ["reagir"] },
  },
  {
    key: "disbelief",
    labels: { en: "Disbelief", "pt-BR": "Incredulidade" },
    aliases: { "pt-BR": ["não acredito"] },
  },
  {
    key: "surprise",
    labels: { en: "Surprise", "pt-BR": "Surpresa" },
    aliases: { en: ["surprised"], "pt-BR": ["surpreso", "surpresa"] },
  },
  {
    key: "confused",
    labels: { en: "Confused", "pt-BR": "Confuso" },
    aliases: {
      en: ["confusion"],
      "pt-BR": ["confusa", "confusão"],
    },
  },
  {
    key: "excited",
    labels: { en: "Excited", "pt-BR": "Empolgado" },
    aliases: { "pt-BR": ["empolgada", "empolgação"] },
  },
  {
    key: "happy",
    labels: { en: "Happy", "pt-BR": "Feliz" },
    aliases: { en: ["happiness"], "pt-BR": ["felicidade"] },
  },
  {
    key: "greeting",
    labels: { en: "Greeting", "pt-BR": "Saudação" },
    aliases: { en: ["hello"], "pt-BR": ["olá", "oi"] },
  },
  {
    key: "warning",
    labels: { en: "Warning", "pt-BR": "Aviso" },
    aliases: { en: ["alert"], "pt-BR": ["alerta"] },
  },
] as const satisfies readonly TagConcept[];

const conceptsByTerm = buildConceptIndex();

export function canonicalTagName(input: string) {
  return uniqueConceptForTerm(input)?.key ?? input.trim().toLowerCase();
}

export function localizedTagName(input: string, locale: Locale) {
  return uniqueConceptForTerm(input)?.labels[locale] ?? input;
}

export function equivalentTagNormalizedNames(input: string) {
  const concept = uniqueConceptForTerm(input);
  return concept ? normalizedTerms(concept) : [];
}

export function tagSearchTerms(input: string) {
  const concept = uniqueConceptForTerm(input);
  return concept ? rawTerms(concept) : [input];
}

function uniqueConceptForTerm(input: string): TagConcept | undefined {
  const matches = conceptsByTerm.get(normalizeSearch(input));
  return matches?.size === 1 ? [...matches][0] : undefined;
}

function buildConceptIndex() {
  const index = new Map<string, Set<TagConcept>>();

  for (const concept of tagCatalog) {
    for (const term of normalizedTerms(concept)) {
      const matches = index.get(term) ?? new Set<TagConcept>();
      matches.add(concept);
      index.set(term, matches);
    }
  }

  return index;
}

function rawTerms(concept: TagConcept) {
  return [
    concept.key,
    ...Object.values(concept.labels),
    ...Object.values(concept.aliases ?? {}).flat(),
  ];
}

function normalizedTerms(concept: TagConcept) {
  return [...new Set(rawTerms(concept).map(normalizeSearch).filter(Boolean))];
}
