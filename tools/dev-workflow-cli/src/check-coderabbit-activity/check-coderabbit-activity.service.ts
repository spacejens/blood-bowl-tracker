import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

const CHECK_CODERABBIT_ACTIVITY_USAGE =
  'Usage: node dist/main.js check-coderabbit-activity <pr-number>';

/**
 * Answers "has CodeRabbit ever said anything on this PR?" over the PR's whole
 * history — comments and reviews alike. Matches the login case-insensitively
 * by substring, the same way every CodeRabbit-login check in
 * `wait-for-pr-review-filters.service.ts` does, rather than pinning one exact
 * spelling of the bot's account name. Each `.author.login` is coalesced with
 * `// ""` — a deleted/ghost account reports `author: null`, and without the
 * fallback `test()` throws on that `null` instead of simply not matching it.
 */
const CODERABBIT_ACTIVITY_JQ =
  '{hasActivity: ([(.comments[]?.author.login // ""), (.reviews[]?.author.login // "")] | ' +
  'any(test("coderabbit"; "i"))), ' +
  'noReviewSeat: (([.comments[]? | select((.author.login // "") | test("coderabbit"; "i")) | ' +
  'select((.body // "") | (contains("<!-- This is an auto-generated comment: skip review by coderabbit.ai -->") and ' +
  'test("without an assigned coderabbit review seat|bot user detected"; "i"))) | .createdAt] | max) as $notice | ' +
  'if $notice == null then false else ' +
  '([.reviews[]? | select((.author.login // "") | test("coderabbit"; "i")) | .submittedAt] | all(. < $notice)) end)}';

/** What the jq program prints: both flags, nothing else is read. */
const CoderabbitActivitySchema = z.object({
  hasActivity: z.boolean(),
  noReviewSeat: z.boolean(),
});

export interface CheckCoderabbitActivityResult {
  readonly hasActivity: boolean;
  /**
   * True when CodeRabbit posted either of its bot skip notices: "authored by a
   * bot without an assigned CodeRabbit review seat", or "Bot user detected".
   * Both ask an organization administrator to give the bot a review seat.
   * Until then CodeRabbit refuses to review the PR, and also refuses a manual
   * `@coderabbitai review` request — so no review will ever arrive and waiting
   * for one is pointless.
   *
   * Only CodeRabbit's real skip-review comment counts — the one carrying its
   * "skip review" marker — so a walkthrough that merely quotes a phrase does
   * not. Its other skip reasons (a draft, an ignored title, no reviewable
   * changes) do not count either, since a later push can still be reviewed. A
   * CodeRabbit review submitted after that notice means a seat has since been
   * assigned, which clears the flag.
   */
  readonly noReviewSeat: boolean;
}

/**
 * Reports whether CodeRabbit has ever posted any comment or review on a pull
 * request, at any point in its history. Deliberately a read-only historical
 * check with no watermark or time window, and deliberately indifferent to
 * *what* the matched item was: any CodeRabbit-authored activity at all means
 * the automatic-review path has engaged with this PR at least once, so no
 * proactive `@coderabbitai review` nudge is needed.
 *
 * `finish-renovate-pr` is the only caller — Renovate opens its PRs under a
 * bot account, which CodeRabbit does not reliably auto-review. Skills working
 * on developer-authored PRs must not nudge unconditionally: that would fire
 * before CodeRabbit's normal automatic review had a chance, spending
 * review-rate-limit budget on PRs that would have been reviewed anyway.
 *
 * It also reports `noReviewSeat`, so that caller can tell a PR CodeRabbit
 * engaged with from one it refused to review because a bot opened it.
 */
@Injectable()
export class CheckCoderabbitActivityService {
  constructor(private readonly processRunner: ProcessRunnerService) {}

  async run(
    prNumber: string | undefined,
  ): Promise<CheckCoderabbitActivityResult> {
    if (prNumber === undefined || !/^[1-9]\d*$/v.test(prNumber)) {
      throw new Error(CHECK_CODERABBIT_ACTIVITY_USAGE);
    }

    const result = await this.processRunner.run('gh', [
      'pr',
      'view',
      prNumber,
      '--json',
      'comments,reviews',
      '--jq',
      CODERABBIT_ACTIVITY_JQ,
    ]);
    if (result.exitCode !== 0) {
      throw new Error(
        `gh pr view ${prNumber} failed (exit ${result.exitCode}): ` +
          result.stderr.trim(),
      );
    }

    const printed = result.stdout.trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(printed);
    } catch {
      parsed = undefined;
    }
    const activity = CoderabbitActivitySchema.safeParse(parsed);
    if (!activity.success) {
      // Fail closed rather than guessing: this gates whether a trigger
      // comment gets posted, and an unreadable answer is not a `false`.
      throw new Error(
        `gh pr view ${prNumber} printed unexpected output: '${printed}'`,
      );
    }
    return activity.data;
  }
}
