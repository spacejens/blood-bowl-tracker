import { Module } from '@nestjs/common';

import { DownloadTpConfigModule } from './config/download-tp-config.module';
import { DownloaderModule } from './downloader/downloader.module';
import { TpBlockedAbortService } from './tp-blocked-abort.service';

@Module({
  imports: [DownloadTpConfigModule, DownloaderModule],
  providers: [TpBlockedAbortService],
})
export class AppModule {}
