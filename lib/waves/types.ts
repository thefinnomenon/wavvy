export type WavvCategory = {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
};

export type Wavv = {
  id: string;
  slug: string;
  title: string;
  transcript?: string;
  description?: string;
  language: string;
  category: WavvCategory;
  tags: string[];
  searchAliases: string[];
  situations: string[];
  speakerName?: string;
  sourceName?: string;
  sourceUrl?: string;
  imageUrl?: string;
  audioUrl: string;
  videoUrl?: string;
  durationSeconds: number;
  isFeatured: boolean;
  isTrending: boolean;
  status: "PUBLISHED" | "READY_FOR_REVIEW" | "DRAFT";
};

export type WavvSearchResult = {
  waves: Wavv[];
  nextCursor: string | null;
  total: number;
  source: "database" | "demo";
};
