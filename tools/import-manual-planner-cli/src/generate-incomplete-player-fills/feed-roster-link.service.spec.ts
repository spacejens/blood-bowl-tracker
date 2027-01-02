import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { FeedRosterLinkService } from './feed-roster-link.service';

const ROSTER = 'https://tourplay.net/en/blood-bowl/roster';
const UUID = '2fcc344e-9a18-4cd4-9e01-b588726f23ea';

describe('FeedRosterLinkService', () => {
  let service: FeedRosterLinkService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // TpIdShapeService is pure and dependency-free: passed real.
      providers: [FeedRosterLinkService, TpIdShapeService],
    }).compile();
    service = moduleRef.get(FeedRosterLinkService);
  });

  it.each([
    ['a numeric id', `${ROSTER}/24801`, '24801'],
    ['a trailing slash', `${ROSTER}/24801/`, '24801'],
    ['a UUID', `${ROSTER}/${UUID}`, UUID],
    ['a UUID without hyphens', `${ROSTER}/${UUID.replaceAll('-', '')}`, UUID],
  ])('reads %s', (_name, link, expected) => {
    expect(service.rosterId(link)).toBe(expected);
  });

  it.each([
    ['no roster', 'https://tourplay.net/en'],
    ['a path past the roster id', `${ROSTER}/24801/edit`],
    ['an id starting with zero', `${ROSTER}/024801`],
  ])('reads nothing from a link with %s', (_name, link) => {
    expect(service.rosterId(link)).toBeUndefined();
  });
});
