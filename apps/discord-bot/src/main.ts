import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { DiscordBotConfigService } from './discord-bot-config.service';

async function bootstrap() {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class but documents a plain object
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  // SIGINT/SIGTERM (Fly sends SIGINT on deploy and restart) run Nest's
  // shutdown sequence, which lets running TP imports finish first. By default
  // Nest then ends the process by sending it the same signal again, which
  // Linux ignores when Node is PID 1, as in the Docker Compose container.
  // The empty list means every signal Nest supports.
  app.enableShutdownHooks([], { useProcessExit: true });
  const config = app.get(DiscordBotConfigService);
  await app.listen(config.getPort());
}
bootstrap().catch((err: unknown) => {
  console.error('Fatal error during bootstrap:', err);
  process.exit(1);
});
