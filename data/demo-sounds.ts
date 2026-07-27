export {
  demoCategories,
  demoWavvs as demoSounds,
  getDemoWavvBySlug as getSoundBySlug,
  getDemoWavvSlugs as getSoundSlugs,
} from "@/data/demo-waves";
export type { Wavv as DemoSound } from "@/lib/waves/types";

import { searchDemoWavvs } from "@/lib/search/wave-search";

export function searchSounds(query: string) {
  return searchDemoWavvs({ query });
}
