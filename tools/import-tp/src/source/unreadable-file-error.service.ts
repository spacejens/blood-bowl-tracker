import type { ImportError } from '@blood-bowl-tracker/import';
import { ImportResultService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type { TpSourceFile } from './tp-source-reader';

/** Builds the error a scan records for a file it cannot read or parse. */
@Injectable()
export class UnreadableFileErrorService {
  constructor(private readonly importResults: ImportResultService) {}

  build(
    file: Pick<
      TpSourceFile,
      'era' | 'competition' | 'folder' | 'type' | 'filename'
    >,
    error: unknown,
  ): ImportError {
    const label = file.type === 'other' ? 'unrecognised' : file.type;
    return this.importResults.error({
      item: {
        era: file.era,
        competition: file.competition,
        filename: file.filename,
      },
      message:
        `Could not parse ${label} file "${file.filename}" in ` +
        `"${file.folder}": ` +
        `${error instanceof Error ? error.message : String(error)}`,
    });
  }
}
