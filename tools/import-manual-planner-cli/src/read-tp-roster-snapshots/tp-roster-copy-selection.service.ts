import { RosterCopyPrecedenceService } from '@blood-bowl-tracker/import-shared';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { TpIdOrderService } from '@blood-bowl-tracker/read-tp-files';
import { Injectable } from '@nestjs/common';

import type {
  TpRosterCopy,
  TpRosterCopyLocation,
} from './tp-roster-copy-reader.service';
import type { TpRosterCopyGroup } from './tp-roster-snapshots.schema';

export interface SelectRosterCopiesInput {
  copies: readonly TpRosterCopy[];
  /** Copies that could not be read, by the group they belong to. */
  unreadable: readonly TpRosterCopyLocation[];
}

interface Collected {
  era: string;
  /** The group's team key (TpIdShapeService's `teamKey`). */
  teamKey: string;
  copies: TpRosterCopy[];
  undetermined: boolean;
}

/**
 * Tells, per era directory and team, which downloaded copy the TP import
 * sends. The precedence is import-shared's RosterCopyPrecedenceService, the
 * rule the TP import applies; every tied copy counts as sent here, since
 * which one the import picks among them is not modelled. A team is grouped by its team key, as the
 * TP import groups it, so a copy read under its numeric id and one read under
 * its UUID fall in one group. A UUID's old numeric id comes from every
 * readable roster copy of it together, so copies of which only some name
 * that id still group as one; when copies claim different old ids, the
 * numerically lowest wins. Only roster copies are read for it: the import
 * also reads the old ids match files name, so a UUID whose old id only a
 * match names groups apart here. A group with an unreadable copy is
 * undetermined: no copy counts as sent. An unreadable copy is located by its
 * file name alone, so a UUID-named one joins its team's numeric-id group only
 * through a readable copy of the same UUID; with none, it stays a group of
 * its own.
 *
 * Pure decision logic, with no I/O.
 */
@Injectable()
export class TpRosterCopySelectionService {
  constructor(
    private readonly precedence: RosterCopyPrecedenceService,
    private readonly idOrder: TpIdOrderService,
    private readonly tpIds: TpIdShapeService,
  ) {}

  select(input: SelectRosterCopiesInput): TpRosterCopyGroup[] {
    const legacyIdsByUuid = this.tpIds.legacyIdsByUuid(
      input.copies.map((copy) => ({
        id: copy.rosterId,
        ...(copy.legacyId !== undefined && { legacyId: copy.legacyId }),
      })),
    );
    const groups = new Map<string, Collected>();
    const groupOf = (location: TpRosterCopyLocation): Collected => {
      const teamKey = this.tpIds.teamKey(location.rosterId, legacyIdsByUuid);
      const key = JSON.stringify([location.era, teamKey]);
      const known = groups.get(key);
      if (known !== undefined) {
        return known;
      }
      const created: Collected = {
        era: location.era,
        teamKey,
        copies: [],
        undetermined: false,
      };
      groups.set(key, created);
      return created;
    };
    for (const copy of input.copies) {
      groupOf(copy).copies.push(copy);
    }
    for (const location of input.unreadable) {
      groupOf(location).undetermined = true;
    }
    return [...groups.values()]
      .sort((a, b) => this.compareGroups(a, b))
      .map((group) => this.group(group));
  }

  private group({
    era,
    teamKey,
    copies,
    undetermined,
  }: Collected): TpRosterCopyGroup {
    const all = new Set(copies.flatMap((copy) => copy.playerIds));
    const base = { era, rosterId: teamKey };
    if (undetermined) {
      return {
        ...base,
        chosen: [],
        listed: [],
        listedElsewhere: this.ids(all),
      };
    }
    const chosen = this.precedence.newest({
      copies,
      finishedAt: (copy) => copy.finishedAt,
      ties: 'all',
    });
    const first = chosen.at(0);
    if (first === undefined) {
      throw new Error(`No copy was chosen of roster ${teamKey} in ${era}.`);
    }
    const listed = new Set(
      first.playerIds.filter((id) =>
        chosen.every((copy) => copy.playerIds.includes(id)),
      ),
    );
    return {
      ...base,
      chosen: chosen
        .map((copy) => copy.source)
        .sort((a, b) => this.compare(a, b)),
      listed: this.ids(listed),
      listedElsewhere: this.ids(
        new Set([...all].filter((id) => !listed.has(id))),
      ),
    };
  }

  private ids(ids: ReadonlySet<string>): string[] {
    return [...ids].sort((a, b) => this.idOrder.compare(a, b));
  }

  private compareGroups(a: Collected, b: Collected): number {
    return (
      this.compare(a.era, b.era) || this.idOrder.compare(a.teamKey, b.teamKey)
    );
  }

  /** Code-unit order, so the result does not depend on the runtime's locale. */
  private compare(a: string, b: string): number {
    if (a < b) {
      return -1;
    }
    return a > b ? 1 : 0;
  }
}
