import {
  NAME_EXTERNAL_SYSTEM_NAME,
  PLAYER_CHARACTERISTICS,
} from '@blood-bowl-tracker/domain-enums';
import type { TableCell, TableRow } from '@blood-bowl-tracker/review-harness';
import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

import { BblPositionTypIdsService } from '../shared/bbl-position-typ-ids.service';
import { PositionExternalIdsService } from '../shared/position-external-ids.service';
import { RaceExternalIdsService } from '../shared/race-external-ids.service';
import { RacePositionsQueryService } from '../shared/race-positions-query.service';
import type { SampledRace } from '../shared/review.types';
import { BblRawPositionPageService } from '../source/bbl-raw-position-page.service';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import type { TpRawOfficialPosition } from '../source/tp-raw-official-teams-index.service';
import { TpRawOfficialTeamsIndexService } from '../source/tp-raw-official-teams-index.service';

const NONE = '—';

/**
 * The position-characteristics raw panel: each source's own view of one
 * position's MA/ST/AG/PA/AV, on its own terms. TP publishes plain numbers per
 * position; BBL publishes whatever its page shows, including the `+`
 * roll-target notation; the curated `position-characteristics.json5` and
 * `position-characteristics-gap-fill.json5` answer for the rules sets neither
 * source evidences numerically the same way the database stores them.
 *
 * Structured exactly like `PositionAvailabilityRawRendererService`: three
 * private `*Section(race)` methods returning `string | undefined`, joined by
 * `render`.
 */
@Injectable()
export class PositionCharacteristicsRawRendererService {
  constructor(
    private readonly query: RacePositionsQueryService,
    private readonly positionIds: PositionExternalIdsService,
    private readonly raceIds: RaceExternalIdsService,
    private readonly bbl: BblRawPositionPageService,
    private readonly tp: TpRawOfficialTeamsIndexService,
    private readonly manual: ManualRawDataService,
    private readonly typIds: BblPositionTypIdsService,
    private readonly html: HtmlService,
  ) {}

  async render(race: SampledRace): Promise<string> {
    const sections = [
      await this.bblSection(race),
      await this.tpSection(race),
      await this.manualSection(race),
    ].filter((section) => section !== undefined);
    if (sections.length === 0) {
      return this.html.note(
        `No raw position-characteristics data for race "${race.raceName}".`,
      );
    }
    return sections.join('\n');
  }

  private async bblSection(race: SampledRace): Promise<string | undefined> {
    const typIds = await this.typIds.forRace(race.raceId);
    if (typIds.size === 0) {
      return undefined;
    }
    const rows: TableRow[] = [];
    // Cells 0-1 are the position name and BBL typID, so the five
    // MA/ST/AG/PA/AV columns are cells 2-6, matching the headers below.
    for (const [positionName, typId] of typIds) {
      const page = await this.bbl.positionFor(typId);
      if (page === undefined) {
        rows.push(
          this.html.highlight(
            [
              positionName,
              typId,
              'page not in the mirror',
              NONE,
              NONE,
              NONE,
              NONE,
            ],
            [2, 3, 4, 5, 6],
          ),
        );
        continue;
      }
      if (page.characteristics === undefined) {
        rows.push(
          this.html.highlight(
            [
              positionName,
              typId,
              'no characteristics table on the page',
              NONE,
              NONE,
              NONE,
              NONE,
            ],
            [2, 3, 4, 5, 6],
          ),
        );
        continue;
      }
      const { move, strength, agility, passing, armour } = page.characteristics;
      rows.push([
        positionName,
        typId,
        move,
        strength,
        agility,
        passing ?? NONE,
        armour,
      ]);
    }
    return (
      this.html.subheading('BBL') +
      this.html.table(
        ['Position', 'BBL typID', ...PLAYER_CHARACTERISTICS],
        rows,
      )
    );
  }

  /**
   * Star players are excluded — this tool reviews ordinary positions only.
   *
   * A race's TP codes cover both its official (`teamRosterType === 0`) and its
   * legacy (`1`) rosters, and the two can carry different characteristics for
   * the same `(rules set, position)` — three BB2020 positions really do. The
   * importer keeps the official value there (`packages/import-tp-server`'s
   * `TpOfficialPositionsUpsertService`, which lets an official value win
   * over a legacy one regardless of listing order), so this panel shows the
   * official one too: deduping first-seen-wins would otherwise show the
   * legacy stat line
   * against a database holding the official one, and read as an importer bug
   * that isn't there. The rule is applied independently here, on this tool's
   * own reading of the files, not by importing the importer's.
   */
  private async tpSection(race: SampledRace): Promise<string | undefined> {
    const ids = await this.raceIds.forRace(race.raceId);
    const byKey = new Map<string, TpRawOfficialPosition>();
    for (const code of ids.tp) {
      const tpRace = await this.tp.raceFor(code);
      for (const position of tpRace?.positions ?? []) {
        if (position.isStar) {
          continue;
        }
        const key = `${position.rulesSet} ${position.name}`;
        const existing = byKey.get(key);
        if (
          existing === undefined ||
          (!existing.isOfficial && position.isOfficial)
        ) {
          byKey.set(key, position);
        }
      }
    }
    const rows: TableCell[][] = byKey
      .values()
      .map((position) => {
        const { move, strength, agility, passing, armour } =
          position.characteristics;
        return [
          position.name,
          position.rulesSet,
          String(move),
          String(strength),
          String(agility),
          String(passing),
          String(armour),
        ];
      })
      .toArray();
    if (rows.length === 0) {
      return undefined;
    }
    return (
      this.html.subheading('TP') +
      this.html.table(
        ['Position', 'Rules set', ...PLAYER_CHARACTERISTICS],
        rows,
      )
    );
  }

  private async manualSection(race: SampledRace): Promise<string | undefined> {
    const positions = await this.query.positionsFor(race.raceId);
    const byPosition = await this.positionIds.forPositions(
      positions.map((position) => position.positionId),
    );
    const nameById = new Map<string, string>();
    for (const position of positions) {
      for (const row of byPosition.get(position.positionId) ?? []) {
        if (row.systemName === NAME_EXTERNAL_SYSTEM_NAME) {
          nameById.set(row.externalId, position.positionName);
        }
      }
    }
    const rows: TableCell[][] = [];
    for (const entry of await this.manual.characteristics()) {
      const positionName =
        entry.position.system === NAME_EXTERNAL_SYSTEM_NAME
          ? nameById.get(entry.position.id)
          : undefined;
      if (positionName === undefined) {
        continue;
      }
      rows.push([
        positionName,
        entry.rulesSet.id,
        entry.move === undefined ? NONE : String(entry.move),
        entry.strength === undefined ? NONE : String(entry.strength),
        entry.agility === undefined ? NONE : String(entry.agility),
        entry.passing === undefined ? NONE : String(entry.passing),
        entry.armour === undefined ? NONE : String(entry.armour),
      ]);
    }
    if (rows.length === 0) {
      return undefined;
    }
    return (
      this.html.subheading('Manual curation') +
      this.html.table(
        ['Position', 'Rules set', ...PLAYER_CHARACTERISTICS],
        rows,
      )
    );
  }
}
