import type { CheerioAPI } from 'cheerio';

/** A single BBL source page: its type, filename params, and lazy parsed HTML. */
export interface BblPage {
  type: string;
  /** Which params a page has depends on its filename, so any may be absent. */
  params: Partial<Record<string, string>>;
  /** Parse the page's HTML on demand. Consumers that only need `params` never pay for parsing. */
  load(): CheerioAPI;
}
