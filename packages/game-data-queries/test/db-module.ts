import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';

@Module({})
class TestDbModule {}

/** Provides the DB token globally, the way the application's DbModule does. */
export function makeDbModule(db: Db): DynamicModule {
  return {
    module: TestDbModule,
    global: true,
    providers: [{ provide: DB, useValue: db }],
    exports: [DB],
  };
}
