import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { GameEventOriginContextService } from './game-event-origin-context.service';

describe('GameEventOriginContextService', () => {
  let service: GameEventOriginContextService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventOriginContextService],
    }).compile();
    service = moduleRef.get(GameEventOriginContextService);
  });

  it('has no origin outside run', () => {
    expect(service.current()).toBeUndefined();
  });

  it('exposes the origin to everything awaited inside run', async () => {
    const seen = await service.run('tp-live', async () => {
      await Promise.resolve();
      return service.current();
    });
    expect(seen).toBe('tp-live');
    expect(service.current()).toBeUndefined();
  });

  it('lets an inner run override and then restores the outer origin', async () => {
    await service.run('bot', async () => {
      await service.run('clock', () => {
        expect(service.current()).toBe('clock');
        return Promise.resolve();
      });
      expect(service.current()).toBe('bot');
    });
  });

  it('keeps concurrent runs apart', async () => {
    const [a, b] = await Promise.all([
      service.run('bbl-import', async () => {
        await new Promise((r) => setTimeout(r, 5));
        return service.current();
      }),
      service.run('tp-import', () => Promise.resolve(service.current())),
    ]);
    expect([a, b]).toEqual(['bbl-import', 'tp-import']);
  });

  it('shares one context between instances', async () => {
    const other = (
      await Test.createTestingModule({
        providers: [GameEventOriginContextService],
      }).compile()
    ).get(GameEventOriginContextService);
    await service.run('manual-import', () => {
      expect(other.current()).toBe('manual-import');
      return Promise.resolve();
    });
  });
});
