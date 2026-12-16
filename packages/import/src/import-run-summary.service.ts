import { Injectable } from '@nestjs/common';

import type { ImportError, ImportErrorKind, ImportResult } from './types';

/** What an import CLI prints, and the exit code it ends with. */
export interface ImportRunSummary {
  readonly stdout: string[];
  readonly stderr: string[];
  readonly exitCode: number;
}

const TRANSPORT_REMEDY =
  'kept records from being imported; re-running the import is expected to fix them:';

/**
 * Folds every step's `ImportResult` into the summary an import CLI prints,
 * grouping errors by kind (`data` when untagged). Any data error, or a step
 * that failed without reporting an error, ends the run with exit code 1.
 * Otherwise any transport failure ends it with exit code 2, since re-running
 * the import is expected to fix it. Otherwise the run succeeds with exit code
 * 0, warnings included. Every kind present beyond the leading one is listed
 * in its own section on stderr. Constructor-free and pure.
 */
@Injectable()
export class ImportRunSummaryService {
  summarize(results: readonly ImportResult[]): ImportRunSummary {
    const errors = results.flatMap((result) => result.errors);
    const data = this.ofKind(errors, 'data');
    const transport = this.ofKind(errors, 'transport');
    const warningErrors = this.ofKind(errors, 'warning');
    const warnings = this.section(
      `${warningErrors.length} warning(s):`,
      warningErrors,
    );
    if (data.length > 0 || this.hasUnexplainedFailure(results)) {
      return {
        stdout: [],
        stderr: [
          ...this.listing(`Import completed with ${data.length} errors:`, data),
          ...this.section(
            `${transport.length} transport failure(s) ${TRANSPORT_REMEDY}`,
            transport,
          ),
          ...warnings,
        ],
        exitCode: 1,
      };
    }
    if (transport.length > 0) {
      return {
        stdout: [],
        stderr: [
          ...this.listing(
            `Import finished without data errors, but ${transport.length} transport failure(s) ${TRANSPORT_REMEDY}`,
            transport,
          ),
          ...warnings,
        ],
        exitCode: 2,
      };
    }
    const imported = results.reduce((sum, result) => sum + result.imported, 0);
    return {
      stdout: [`Imported ${imported} record(s) successfully.`],
      stderr: warnings,
      exitCode: 0,
    };
  }

  private ofKind(
    errors: readonly ImportError[],
    kind: ImportErrorKind,
  ): ImportError[] {
    return errors.filter((error) => (error.kind ?? 'data') === kind);
  }

  /** A step that reports failure without any error to show for it. */
  private hasUnexplainedFailure(results: readonly ImportResult[]): boolean {
    return results.some(
      (result) => !result.success && result.errors.length === 0,
    );
  }

  private listing(header: string, errors: readonly ImportError[]): string[] {
    return [header, ...errors.map((error) => `  - ${error.message}`)];
  }

  /** A listing, or nothing when there are no errors to list. */
  private section(header: string, errors: readonly ImportError[]): string[] {
    return errors.length === 0 ? [] : this.listing(header, errors);
  }
}
