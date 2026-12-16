import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ScratchStatusParserService } from './scratch-status-parser.service';

describe('ScratchStatusParserService', () => {
  let service: ScratchStatusParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ScratchStatusParserService],
    }).compile();
    service = moduleRef.get(ScratchStatusParserService);
  });

  it('returns nothing for empty output', () => {
    expect(service.parse('')).toEqual([]);
  });

  it('keeps untracked and ignored entries and drops tracked changes', () => {
    expect(
      service.parse('?? notes.md\0!! tools/review-race/output/\0 M src/a.ts\0'),
    ).toEqual([
      { status: '??', path: 'notes.md' },
      { status: '!!', path: 'tools/review-race/output/' },
    ]);
  });

  it('keeps paths with spaces and non-ASCII characters unquoted', () => {
    expect(service.parse('?? my notes/åäö.txt\0')).toEqual([
      { status: '??', path: 'my notes/åäö.txt' },
    ]);
  });

  it("skips a rename's source path field even when it looks like an entry", () => {
    expect(service.parse('R  new.ts\0?? fake.txt\0?? real.txt\0')).toEqual([
      { status: '??', path: 'real.txt' },
    ]);
  });

  it("skips a copy's source path field", () => {
    expect(service.parse('C  copy.ts\0orig.ts\0!! x.log\0')).toEqual([
      { status: '!!', path: 'x.log' },
    ]);
  });
});
