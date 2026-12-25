import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { DiscordBotConfigService } from './discord-bot-config.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  // SIGINT/SIGTERM (Fly sends SIGINT on deploy and restart) run Nest's
  // shutdown sequence, which lets running TP imports finish first.
  app.enableShutdownHooks();
  const config = app.get(DiscordBotConfigService);
  await app.listen(config.getPort());
}
bootstrap().catch((err: unknown) => {
  console.error('Fatal error during bootstrap:', err);
  process.exit(1);
});
