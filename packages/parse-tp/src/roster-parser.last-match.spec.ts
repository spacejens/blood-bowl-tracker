import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { RosterParserService } from './roster-parser.service';
import { rosterBody } from './roster-parser.test-helpers';
import { TpIdShapeService } from './tp-id-shape.service';
import { TpSkillRefMapperService } from './tp-skill-ref-mapper.service';

describe('RosterParserService lastMatchFinishedAt', () => {
  let service: RosterParserService;

  beforeEach(async () => {
    // The mapper and id shaper are pure and dependency-free, so are passed real.
    const moduleRef = await Test.createTestingModule({
      providers: [
        RosterParserService,
        TpSkillRefMapperService,
        TpIdShapeService,
      ],
    }).compile();
    service = moduleRef.get(RosterParserService);
  });

  const finished = (...instants: unknown[]) => ({
    lastMatches: instants.map((finishInstant) => ({
      scores: [{ finishInstant }],
    })),
  });

  it('is the latest finishInstant across lastMatches', () => {
    const roster = service.parse(
      rosterBody(
        finished(
          '2026-02-24T19:14:21.4342804+00:00',
          '2026-05-25T10:00:00+00:00',
          '2026-03-01T10:00:00+00:00',
        ),
      ),
    );
    expect(roster.lastMatchFinishedAt).toEqual(
      new Date('2026-05-25T10:00:00Z'),
    );
  });

  it('is undefined without lastMatches', () => {
    expect(service.parse(rosterBody()).lastMatchFinishedAt).toBeUndefined();
  });

  it('is undefined when lastMatches carry no finish instants', () => {
    const roster = service.parse(
      rosterBody({
        lastMatches: [
          { scores: [] },
          { scores: [{ finishInstant: null }] },
          {},
        ],
      }),
    );
    expect(roster.lastMatchFinishedAt).toBeUndefined();
  });

  it('ignores an unparseable instant and a malformed lastMatches', () => {
    expect(
      service.parse(rosterBody(finished('not a date', '2026-05-25T10:00:00Z')))
        .lastMatchFinishedAt,
    ).toEqual(new Date('2026-05-25T10:00:00Z'));
    expect(
      service.parse(rosterBody({ lastMatches: 'oops' })).lastMatchFinishedAt,
    ).toBeUndefined();
  });
});
