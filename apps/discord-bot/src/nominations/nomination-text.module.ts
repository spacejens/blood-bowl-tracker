import { Module } from '@nestjs/common';

import { NominationTextService } from './nomination-text.service';

/**
 * The wording shared by the nomination posts, announcements and commands, on
 * its own so each of their modules can import it without the others.
 */
@Module({
  providers: [NominationTextService],
  exports: [NominationTextService],
})
export class NominationTextModule {}
