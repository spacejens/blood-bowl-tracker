import type { ExternalSystemCategory } from '@blood-bowl-tracker/domain-enums';
import { ExternalSystemsImportService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type {
  ExternalRef,
  ManualDataFile,
} from '../data-file/manual-data-file.schema';

@Injectable()
export class ExternalSystemsProcessor {
  constructor(
    private readonly externalSystemsImport: ExternalSystemsImportService,
  ) {}

  /** Every distinct external-system name referenced anywhere in the pooled data. */
  private collectSystemNames(data: ManualDataFile): string[] {
    const names = new Set<string>();
    const add = (ref: ExternalRef): void => {
      names.add(ref.system);
    };
    const addAll = (refs: readonly ExternalRef[]): void => {
      refs.forEach(add);
    };
    const addIfPresent = (ref: ExternalRef | undefined): void => {
      if (ref !== undefined) {
        add(ref);
      }
    };

    for (const entry of data.externalSystems) {
      names.add(entry.name);
    }
    for (const entry of data.rulesSets) {
      addAll(entry.externalIds);
    }
    for (const entry of data.leagues) {
      addAll(entry.externalIds);
    }
    for (const entry of data.eras) {
      addAll(entry.externalIds);
      addIfPresent(entry.league);
      addAll(entry.rulesSets);
    }
    for (const entry of data.races) {
      addAll(entry.externalIds);
      addAll(entry.eras);
    }
    for (const entry of data.positions) {
      addAll(entry.externalIds);
      for (const raceEra of entry.raceEras) {
        add(raceEra.race);
        add(raceEra.era);
      }
    }
    for (const entry of data.coaches) {
      addAll(entry.externalIds);
    }
    for (const entry of data.teams) {
      addAll(entry.externalIds);
      addIfPresent(entry.race);
      addIfPresent(entry.coach);
      for (const era of entry.eras) {
        add(era);
        addAll(era.externalIds ?? []);
      }
    }
    for (const entry of data.competitions) {
      addAll(entry.externalIds);
      addIfPresent(entry.era);
    }
    for (const entry of data.sppAwardValues) {
      add(entry.rulesSet);
      addIfPresent(entry.race);
    }
    for (const entry of data.positionRulesSetSkillCategories) {
      add(entry.position);
      add(entry.rulesSet);
    }
    for (const entry of data.advancementCosts) {
      add(entry.rulesSet);
      addIfPresent(entry.league);
      addIfPresent(entry.skill);
    }
    for (const entry of data.keywords) {
      addAll(entry.externalIds);
    }
    for (const entry of data.lastingInjuryRepairs) {
      add(entry.player);
    }
    for (const entry of data.incompletePlayerFills) {
      add(entry.player);
      for (const skill of entry.startingSkills) {
        add('skill' in skill ? skill.skill : skill);
      }
      for (const advancement of entry.advancements) {
        if ('skill' in advancement) {
          add(advancement.skill);
        }
      }
    }
    return [...names];
  }

  /**
   * Every declared system's category, by name. Throws if the same name is
   * declared twice with conflicting categories — the pooled data comes from
   * every `.json5` file in a directory, so the same well-known system (e.g.
   * "Name") is commonly declared in more than one file and must agree.
   */
  private collectCategories(
    data: ManualDataFile,
  ): Map<string, ExternalSystemCategory> {
    const categories = new Map<string, ExternalSystemCategory>();
    for (const entry of data.externalSystems) {
      const existing = categories.get(entry.name);
      if (existing !== undefined && existing !== entry.category) {
        throw new Error(
          `External system "${entry.name}" is declared with conflicting categories: "${existing}" and "${entry.category}"`,
        );
      }
      categories.set(entry.name, entry.category);
    }
    return categories;
  }

  /**
   * Bootstrap every external system referenced in the pooled data, returning a
   * name -> id map. Every referenced name must have a matching entry in the
   * pooled `externalSystems` list declaring its category — an undeclared name
   * throws rather than guessing, since a wrong guess (e.g. miscategorizing a
   * referenced-only system as an imported data source) would silently corrupt
   * statistics that depend on the category. Upserts are sequential; the first
   * failure rejects, aborting the run (a bootstrap that can't reach the API
   * can't import anything).
   */
  async bootstrap(data: ManualDataFile): Promise<Map<string, number>> {
    const categories = this.collectCategories(data);
    const systemIds = new Map<string, number>();
    for (const name of this.collectSystemNames(data)) {
      const category = categories.get(name);
      if (category === undefined) {
        throw new Error(
          `External system "${name}" is referenced but not declared in externalSystems`,
        );
      }
      systemIds.set(
        name,
        await this.externalSystemsImport.upsertExternalSystem(name, category),
      );
    }
    return systemIds;
  }
}
