import {
  PLAYER_CHARACTERISTICS,
  PLAYER_SKILL_SOURCES,
  SKILL_ACCESS_LEVELS,
} from '@blood-bowl-tracker/domain-enums';
import { z } from 'zod';

const gainSchema = z.union([
  z.object({ skill: z.string().min(1) }),
  z.object({
    characteristic: z.enum(PLAYER_CHARACTERISTICS),
    delta: z.number().int(),
  }),
]);

// JSON holds the time as text. An unreadable time (an invalid Date) is stored
// as null, and reads back as an invalid Date.
const timestampSchema = z
  .string()
  .nullable()
  .transform((text) => new Date(text ?? Number.NaN));

const messageIdSchema = z.string().regex(/^\d+$/v);

/**
 * One report of `reports.json`. The index writes only reports whose
 * advancement was understood, so what it gave and cost is always there.
 */
const tpFeedHistoryReportSchema = z.object({
  messageId: messageIdSchema,
  link: z.string(),
  timestamp: timestampSchema,
  teamName: z.string(),
  playerNumber: z.string(),
  playerName: z.string(),
  position: z.string(),
  botReacted: z.boolean(),
  rosterLink: z.string(),
  selection: z.enum(PLAYER_SKILL_SOURCES).extract(['random', 'chosen']),
  category: z.enum([...SKILL_ACCESS_LEVELS, 'characteristics']),
  gain: gainSchema,
  sppCost: z.number().int().nonnegative(),
  valueText: z.string(),
  rawValue: z.string(),
});

const tpFeedHistoryFiringSchema = z.object({
  messageId: messageIdSchema,
  link: z.string(),
  timestamp: timestampSchema,
  teamName: z.string(),
  playerNumber: z.string(),
  playerName: z.string(),
  position: z.string(),
  rosterLink: z.string(),
});

/**
 * `reports.json`: `reports` maps team name -> player key -> reports, oldest
 * first, and `fired` lists the fired players, oldest first. Both are
 * required, so a file without fired players' posts is refused rather than
 * read as saying nobody was fired.
 */
export const tpFeedHistoryEvidenceSchema = z.object({
  reports: z.record(
    z.string(),
    z.record(z.string(), z.array(tpFeedHistoryReportSchema)),
  ),
  fired: z.array(tpFeedHistoryFiringSchema),
});
