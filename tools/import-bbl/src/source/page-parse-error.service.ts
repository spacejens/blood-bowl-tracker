import {
  type ImportError,
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

/**
 * The ImportError every page-scanning import records when a page throws while
 * being parsed or imported. `pageDescription` names the kind of page
 * ("position", "team", "match list") and is the only part that varies. An
 * unreachable API is not the page's fault: `build` rethrows it instead, so
 * the run stops.
 */
@Injectable()
export class PageParseErrorService {
  constructor(
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  build(
    pageParams: unknown,
    pageDescription: string,
    error: unknown,
  ): ImportError {
    this.recorder.rethrowIfApiUnreachable(error);
    return this.importResults.error({
      item: { page: pageParams },
      message: `Failed to parse ${pageDescription} page ${JSON.stringify(pageParams)}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  }
}
