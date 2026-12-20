import { Injectable } from '@nestjs/common';

import { HtmlService } from './html.service';

/**
 * Contains a rendering failure to the one section that raised it. The harness
 * replaces a whole panel with a failure note when a reviewer method rejects;
 * a reviewer that stacks several sections runs each through here so only the
 * failing section shows the note and the others still render.
 *
 * `label`, when given, names the section in the note, so a reader can tell
 * which section failed even where no sub-heading precedes it.
 */
@Injectable()
export class SectionRenderService {
  constructor(private readonly html: HtmlService) {}

  /** The section's output, or a failure note when it rejects. */
  async render(
    section: () => Promise<string>,
    label?: string,
  ): Promise<string> {
    try {
      return await section();
    } catch (error) {
      return this.failureNote(error, label);
    }
  }

  /**
   * A section that yields two strings placed apart in the panel. A rejection
   * puts the failure note in both places.
   */
  async renderPair(
    section: () => Promise<readonly [string, string]>,
    label?: string,
  ): Promise<readonly [string, string]> {
    try {
      return await section();
    } catch (error) {
      const note = this.failureNote(error, label);
      return [note, note];
    }
  }

  private failureNote(error: unknown, label: string | undefined): string {
    const message = error instanceof Error ? error.message : String(error);
    const prefix =
      label === undefined ? 'Rendering failed' : `Rendering failed (${label})`;
    return this.html.note(`${prefix}: ${message}`);
  }
}
