import type { CheerioAPI } from 'cheerio';

/** A parsed DOM node, in the type cheerio itself uses. */
export type AnyNode = ReturnType<
  CheerioAPI['root']
>[number]['children'][number];
