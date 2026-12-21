import {
  ChildProcessService,
  GitRootsService,
  ProcessRunnerService,
} from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { AppModule } from './app.module';
import { CaptureCoderabbitCommentService } from './capture-coderabbit-comment/capture-coderabbit-comment.service';
import { CaptureCoderabbitCommentArgsService } from './capture-coderabbit-comment/capture-coderabbit-comment-args.service';
import { CoderabbitCommentLayoutService } from './capture-coderabbit-comment/coderabbit-comment-layout.service';
import { CheckCoderabbitActivityService } from './check-coderabbit-activity/check-coderabbit-activity.service';
import { CheckDependencyDashboardService } from './check-dependency-dashboard/check-dependency-dashboard.service';
import { CheckDriftService } from './check-drift/check-drift.service';
import { DriftDiffRedactionService } from './check-drift/drift-diff-redaction.service';
import { CheckMainStrayService } from './check-main-stray/check-main-stray.service';
import { CheckStaleReferencesService } from './check-stale-references/check-stale-references.service';
import { KnownReferencesService } from './check-stale-references/known-references.service';
import { ReferenceExtractorService } from './check-stale-references/reference-extractor.service';
import { GithubItemStateService } from './list-stale-plans/github-item-state.service';
import { ListStalePlansService } from './list-stale-plans/list-stale-plans.service';
import { GitBranchFactsService } from './list-stale-worktrees/git-branch-facts.service';
import { ListStaleWorktreesService } from './list-stale-worktrees/list-stale-worktrees.service';
import { StaleWorktreeClassifierService } from './list-stale-worktrees/stale-worktree-classifier.service';
import { WorktreePorcelainParserService } from './list-stale-worktrees/worktree-porcelain-parser.service';
import { DiffHunkMembershipService } from './post-review-questions/diff-hunk-membership.service';
import { PostReviewQuestionsService } from './post-review-questions/post-review-questions.service';
import { PostReviewQuestionsArgsService } from './post-review-questions/post-review-questions-args.service';
import { AcquireReviewLockCleanupService } from './review-lock/acquire-review-lock-cleanup.service';
import { AcquireReviewLockOutcomeService } from './review-lock/acquire-review-lock-outcome.service';
import { ReviewLockService } from './review-lock/review-lock.service';
import { ReviewLockArgsService } from './review-lock/review-lock-args.service';
import { ReviewLockStateService } from './review-lock/review-lock-state.service';
import { DeleteScratchFilesService } from './scratch-files/delete-scratch-files.service';
import { ListScratchFilesService } from './scratch-files/list-scratch-files.service';
import { ScratchDirectoryExpanderService } from './scratch-files/scratch-directory-expander.service';
import { ScratchExclusionsService } from './scratch-files/scratch-exclusions.service';
import { ScratchFileSystemService } from './scratch-files/scratch-file-system.service';
import { ScratchGroupingService } from './scratch-files/scratch-grouping.service';
import { ScratchScanService } from './scratch-files/scratch-scan.service';
import { ScratchStatusParserService } from './scratch-files/scratch-status-parser.service';
import { ProsePhraseService } from './wait-for-pr-review/prose-phrase.service';
import { PullRequestReviewCommentsService } from './wait-for-pr-review/pull-request-review-comments.service';
import { ReviewRetriggerMergeService } from './wait-for-pr-review/review-retrigger-merge.service';
import { RollingCommentSignalsService } from './wait-for-pr-review/rolling-comment-signals.service';
import { ThreadReplyService } from './wait-for-pr-review/thread-reply.service';
import { WaitForPrReviewService } from './wait-for-pr-review/wait-for-pr-review.service';
import { WaitForPrReviewArgsService } from './wait-for-pr-review/wait-for-pr-review-args.service';
import { WaitForPrReviewFiltersService } from './wait-for-pr-review/wait-for-pr-review-filters.service';

describe('AppModule', () => {
  it('wires every dev-workflow subcommand service with its dependencies resolved', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    expect(moduleRef.get(ProcessRunnerService)).toBeInstanceOf(
      ProcessRunnerService,
    );
    expect(moduleRef.get(GitRootsService)).toBeInstanceOf(GitRootsService);
    expect(moduleRef.get(CheckMainStrayService)).toBeInstanceOf(
      CheckMainStrayService,
    );
    expect(moduleRef.get(CheckCoderabbitActivityService)).toBeInstanceOf(
      CheckCoderabbitActivityService,
    );
    expect(moduleRef.get(CaptureCoderabbitCommentService)).toBeInstanceOf(
      CaptureCoderabbitCommentService,
    );
    expect(moduleRef.get(CaptureCoderabbitCommentArgsService)).toBeInstanceOf(
      CaptureCoderabbitCommentArgsService,
    );
    expect(moduleRef.get(CoderabbitCommentLayoutService)).toBeInstanceOf(
      CoderabbitCommentLayoutService,
    );
    expect(moduleRef.get(CheckDependencyDashboardService)).toBeInstanceOf(
      CheckDependencyDashboardService,
    );
    expect(moduleRef.get(CheckDriftService)).toBeInstanceOf(CheckDriftService);
    expect(moduleRef.get(DriftDiffRedactionService)).toBeInstanceOf(
      DriftDiffRedactionService,
    );
    expect(moduleRef.get(CheckStaleReferencesService)).toBeInstanceOf(
      CheckStaleReferencesService,
    );
    expect(moduleRef.get(KnownReferencesService)).toBeInstanceOf(
      KnownReferencesService,
    );
    expect(moduleRef.get(ReferenceExtractorService)).toBeInstanceOf(
      ReferenceExtractorService,
    );
    expect(moduleRef.get(GithubItemStateService)).toBeInstanceOf(
      GithubItemStateService,
    );
    expect(moduleRef.get(ListStalePlansService)).toBeInstanceOf(
      ListStalePlansService,
    );
    expect(moduleRef.get(GitBranchFactsService)).toBeInstanceOf(
      GitBranchFactsService,
    );
    expect(moduleRef.get(ListStaleWorktreesService)).toBeInstanceOf(
      ListStaleWorktreesService,
    );
    expect(moduleRef.get(StaleWorktreeClassifierService)).toBeInstanceOf(
      StaleWorktreeClassifierService,
    );
    expect(moduleRef.get(WorktreePorcelainParserService)).toBeInstanceOf(
      WorktreePorcelainParserService,
    );
    expect(moduleRef.get(DiffHunkMembershipService)).toBeInstanceOf(
      DiffHunkMembershipService,
    );
    expect(moduleRef.get(PostReviewQuestionsService)).toBeInstanceOf(
      PostReviewQuestionsService,
    );
    expect(moduleRef.get(PostReviewQuestionsArgsService)).toBeInstanceOf(
      PostReviewQuestionsArgsService,
    );
    expect(moduleRef.get(ReviewLockStateService)).toBeInstanceOf(
      ReviewLockStateService,
    );
    expect(moduleRef.get(ReviewLockService)).toBeInstanceOf(ReviewLockService);
    expect(moduleRef.get(ReviewLockArgsService)).toBeInstanceOf(
      ReviewLockArgsService,
    );
    expect(moduleRef.get(AcquireReviewLockOutcomeService)).toBeInstanceOf(
      AcquireReviewLockOutcomeService,
    );
    expect(moduleRef.get(AcquireReviewLockCleanupService)).toBeInstanceOf(
      AcquireReviewLockCleanupService,
    );
    expect(moduleRef.get(WaitForPrReviewService)).toBeInstanceOf(
      WaitForPrReviewService,
    );
    expect(moduleRef.get(ProsePhraseService)).toBeInstanceOf(
      ProsePhraseService,
    );
    expect(moduleRef.get(RollingCommentSignalsService)).toBeInstanceOf(
      RollingCommentSignalsService,
    );
    expect(moduleRef.get(WaitForPrReviewFiltersService)).toBeInstanceOf(
      WaitForPrReviewFiltersService,
    );
    expect(moduleRef.get(PullRequestReviewCommentsService)).toBeInstanceOf(
      PullRequestReviewCommentsService,
    );
    expect(moduleRef.get(ReviewRetriggerMergeService)).toBeInstanceOf(
      ReviewRetriggerMergeService,
    );
    expect(moduleRef.get(ThreadReplyService)).toBeInstanceOf(
      ThreadReplyService,
    );
    for (const scratchService of [
      ScratchExclusionsService,
      ScratchFileSystemService,
      ScratchStatusParserService,
      ScratchDirectoryExpanderService,
      ScratchScanService,
      ScratchGroupingService,
      ListScratchFilesService,
      DeleteScratchFilesService,
    ]) {
      expect(moduleRef.get(scratchService)).toBeInstanceOf(scratchService);
    }
    expect(moduleRef.get(WaitForPrReviewArgsService)).toBeInstanceOf(
      WaitForPrReviewArgsService,
    );
  });

  it('does not resolve ChildProcessService, which is production-ops-only', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    expect(() => moduleRef.get(ChildProcessService)).toThrow();
  });
});
