import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

/**
 * `https://tourplay.net/en/blood-bowl/roster/24801` -> `24801`; a newer
 * link names a lower-case UUID, which TP writes with or without hyphens.
 */
const ROSTER_ID =
  /\/roster\/([1-9]\d*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})\/?$/v;

/** Reads the team a TP feed notification is about from its roster link. Pure. */
@Injectable()
export class FeedRosterLinkService {
  constructor(private readonly idShape: TpIdShapeService) {}

  /** The roster id as stored (a UUID hyphenated), or undefined when the link names none. */
  rosterId(link: string): string | undefined {
    const linkedId = ROSTER_ID.exec(link)?.[1];
    return linkedId === undefined
      ? undefined
      : this.idShape.normalizeEventRosterId(linkedId);
  }
}
