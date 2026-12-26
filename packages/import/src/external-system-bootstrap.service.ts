import type { ExternalSystemCategory } from '@blood-bowl-tracker/domain-enums';
import { UpsertRecorderService } from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import { ExternalSystemsImportService } from './external-systems-import.service';
import type { ImportError } from './types';

interface ExternalSystemRef {
  name: string;
  category: ExternalSystemCategory;
}

/** One id per external system asked for, in the same order. */
type ExternalSystemIds<T extends readonly ExternalSystemRef[]> = {
  readonly [K in keyof T]: number;
};

export type ExternalSystemBootstrapResult<
  T extends readonly ExternalSystemRef[] = readonly ExternalSystemRef[],
> = { ok: true; ids: ExternalSystemIds<T> } | { ok: false; error: ImportError };

@Injectable()
export class ExternalSystemBootstrapService {
  constructor(
    private readonly externalSystemsImport: ExternalSystemsImportService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Upsert the external systems an import needs, in order, returning their ids
   * in the same order. On the first failure, returns a not-ok result carrying
   * the ImportError the caller should record before bailing with its own
   * early-return shape. `messagePrefix` is prepended to the failure message for
   * the callers (players, positions) that prefix it. A transport failure's
   * error is tagged `transport` and names its cause, like any recorded upsert.
   * An unreachable API is rethrown instead, so the run stops.
   */
  async bootstrap<const T extends readonly ExternalSystemRef[]>(
    names: T,
    messagePrefix?: string,
  ): Promise<ExternalSystemBootstrapResult<T>>;
  async bootstrap(
    names: readonly ExternalSystemRef[],
    messagePrefix = '',
  ): Promise<ExternalSystemBootstrapResult> {
    const ids: number[] = [];
    try {
      for (const { name, category } of names) {
        ids.push(
          await this.externalSystemsImport.upsertExternalSystem(name, category),
        );
      }
    } catch (error) {
      this.recorder.rethrowIfApiUnreachable(error);
      return {
        ok: false,
        error: this.recorder.toImportError(error, {
          item: { externalSystems: names.map((entry) => entry.name) },
          message: `${messagePrefix}${this.recorder.messageOf(error)}`,
        }),
      };
    }
    return { ok: true, ids };
  }
}
