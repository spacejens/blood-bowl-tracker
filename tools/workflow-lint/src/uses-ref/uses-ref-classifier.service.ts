import { Injectable } from '@nestjs/common';

/** `owner/repo[/path]@<40 lowercase hex>`: a remote action or reusable workflow. */
const PINNED_REMOTE = /^[^\/@\s]+\/[^@\s]+@[0-9a-f]{40}$/v;

/** `docker://image[:tag]@sha256:<64 lowercase hex>`. */
const PINNED_DOCKER = /^docker:\/\/[^@\s]+@sha256:[0-9a-f]{64}$/v;

/**
 * A release or prerelease tag with at least two version parts, optionally
 * followed by free text.
 */
const VERSION_LABEL = /^v?\d+(\.\d+)+(-[0-9A-Za-z.\-]+)?(\s|$)/v;

/**
 * Decides whether one workflow `uses:` value is immutable: a local path, a
 * remote reference by full commit SHA, or a Docker image by digest. Tags and
 * branches can be re-pointed upstream, so they never pass.
 */
@Injectable()
export class UsesRefClassifierService {
  isPinned(uses: string): boolean {
    if (uses.startsWith('./')) {
      return true;
    }
    if (uses.startsWith('docker://')) {
      return PINNED_DOCKER.test(uses);
    }
    return PINNED_REMOTE.test(uses);
  }

  /**
   * Whether a remote reference's comment names a release. Renovate tracks what
   * the label says: a bare major (`v7`) is a moving tag, whose digest-only
   * updates carry no release date and so never pass the minimum release age.
   * Local paths and Docker digests need no label.
   */
  isVersionLabelled(uses: string, comment: string | undefined): boolean {
    if (uses.startsWith('./') || uses.startsWith('docker://')) {
      return true;
    }
    return VERSION_LABEL.test(comment ?? '');
  }
}
