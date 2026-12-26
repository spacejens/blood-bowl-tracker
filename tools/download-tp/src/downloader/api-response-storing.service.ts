import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import type { TpRequest } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import { FileSystemService } from './file-system.service';

/**
 * The TP pages one download run has already visited successfully: each API
 * path, with the folders (under `data/`) holding its file. The first folder
 * is the one it was fetched into. No response body is kept.
 */
export type VisitedPages = Map<string, [string, ...string[]]>;

/** Where a request is made and stored, and the run's visited pages. */
export interface StoreTarget {
  session: TpFetchSession;
  /** The folder (under `data/`) the response is written to. */
  dirName: string;
  visitedPages: VisitedPages;
}

@Injectable()
export class ApiResponseStoringService {
  constructor(private readonly fileSystemService: FileSystemService) {}

  /**
   * Makes one TP request through the target's session and writes the
   * response to the target's folder (under `data/`), in the file named after
   * the request's API path (slashes become underscores, the layout
   * tools/import-tp reads), then records the visit. Returns the response so
   * the caller can find further requests to make in it. A failed request
   * writes and records nothing.
   */
  async fetchAndStore(
    target: StoreTarget,
    request: TpRequest,
  ): Promise<unknown> {
    const body = await target.session.fetch(request.url, {
      referer: request.referer,
    });
    this.fileSystemService.writeJsonFile(target.dirName, request.path, body);
    this.remember(target, request.path);
    return body;
  }

  /**
   * Stores a page whose body the caller does not need (a roster, a match, a
   * team list), visiting TP for it only once per run. A page not visited yet
   * is fetched and stored as {@link fetchAndStore} does. A page already
   * visited is not requested again: if its file is not in the target's
   * folder yet, the saved file is copied there, so every folder holds the
   * same files as a fetch would have written; otherwise nothing is written.
   */
  async storeOnce(target: StoreTarget, request: TpRequest): Promise<void> {
    const dirNames = target.visitedPages.get(request.path);
    if (dirNames === undefined) {
      await this.fetchAndStore(target, request);
      return;
    }
    if (!dirNames.includes(target.dirName)) {
      this.fileSystemService.copyJsonFile({
        fromDir: dirNames[0],
        toDir: target.dirName,
        fileName: request.path,
      });
      dirNames.push(target.dirName);
    }
  }

  /** Records that `path`'s file is now in the target's folder. */
  private remember(target: StoreTarget, path: string): void {
    const dirNames = target.visitedPages.get(path);
    if (dirNames === undefined) {
      target.visitedPages.set(path, [target.dirName]);
    } else if (!dirNames.includes(target.dirName)) {
      dirNames.push(target.dirName);
    }
  }
}
