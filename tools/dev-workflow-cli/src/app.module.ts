import { DevWorkflowSharedModule } from '@blood-bowl-tracker/dev-workflow-shared';
import { Module } from '@nestjs/common';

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
import { RateLimitWaitTimeService } from './wait-for-pr-review/rate-limit-wait-time.service';
import { ReplyWindowService } from './wait-for-pr-review/reply-window.service';
import { ReviewRetriggerMergeService } from './wait-for-pr-review/review-retrigger-merge.service';
import { RollingCommentSignalsService } from './wait-for-pr-review/rolling-comment-signals.service';
import { ThreadReplyService } from './wait-for-pr-review/thread-reply.service';
import { WaitForPrReviewService } from './wait-for-pr-review/wait-for-pr-review.service';
import { WaitForPrReviewArgsService } from './wait-for-pr-review/wait-for-pr-review-args.service';
import { WaitForPrReviewFiltersService } from './wait-for-pr-review/wait-for-pr-review-filters.service';
import { WaitForPrReviewResultsService } from './wait-for-pr-review/wait-for-pr-review-results.service';

@Module({
  imports: [DevWorkflowSharedModule],
  providers: [
    CheckMainStrayService,
    CheckCoderabbitActivityService,
    CaptureCoderabbitCommentService,
    CaptureCoderabbitCommentArgsService,
    CoderabbitCommentLayoutService,
    CheckDependencyDashboardService,
    CheckDriftService,
    DriftDiffRedactionService,
    CheckStaleReferencesService,
    KnownReferencesService,
    ReferenceExtractorService,
    GithubItemStateService,
    ListStalePlansService,
    GitBranchFactsService,
    ListStaleWorktreesService,
    StaleWorktreeClassifierService,
    WorktreePorcelainParserService,
    DiffHunkMembershipService,
    ReviewLockStateService,
    ReviewLockService,
    ReviewLockArgsService,
    AcquireReviewLockOutcomeService,
    AcquireReviewLockCleanupService,
    PostReviewQuestionsService,
    PostReviewQuestionsArgsService,
    WaitForPrReviewService,
    WaitForPrReviewFiltersService,
    RateLimitWaitTimeService,
    ReplyWindowService,
    WaitForPrReviewResultsService,
    ProsePhraseService,
    RollingCommentSignalsService,
    PullRequestReviewCommentsService,
    ReviewRetriggerMergeService,
    ThreadReplyService,
    WaitForPrReviewArgsService,
    ScratchExclusionsService,
    ScratchFileSystemService,
    ScratchStatusParserService,
    ScratchDirectoryExpanderService,
    ScratchScanService,
    ScratchGroupingService,
    ListScratchFilesService,
    DeleteScratchFilesService,
  ],
})
export class AppModule {}
