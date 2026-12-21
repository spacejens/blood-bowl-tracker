import { Module } from '@nestjs/common';

import { GitRootsService } from './git-roots.service';
import { LocalDatabaseGuardService } from './local-database-guard.service';
import { ProcessRunnerService } from './process-runner.service';
import { WriteFileService } from './write-file.service';

/**
 * The worktree and development-workflow services the CLI tools share.
 * `ChildProcessService` is in its own `ChildProcessModule`, so only the CLI
 * that spawns detached processes resolves it.
 */
@Module({
  providers: [
    GitRootsService,
    LocalDatabaseGuardService,
    ProcessRunnerService,
    WriteFileService,
  ],
  exports: [
    GitRootsService,
    LocalDatabaseGuardService,
    ProcessRunnerService,
    WriteFileService,
  ],
})
export class DevWorkflowSharedModule {}
