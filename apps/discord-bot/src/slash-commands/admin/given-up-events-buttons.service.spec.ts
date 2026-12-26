import { Test } from '@nestjs/testing';
import { ButtonStyle, ComponentType } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
  GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
} from './admin-custom-ids';
import { GivenUpEventsButtonsService } from './given-up-events-buttons.service';

describe('GivenUpEventsButtonsService', () => {
  let service: GivenUpEventsButtonsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [GivenUpEventsButtonsService],
    }).compile();
    service = moduleRef.get(GivenUpEventsButtonsService);
  });

  it('builds a numbered Replay and Dismiss button per give-up, Replay row first', () => {
    expect(service.build([7, 9])).toEqual([
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Primary,
            label: 'Replay 1',
            custom_id: `${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}7`,
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Primary,
            label: 'Replay 2',
            custom_id: `${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}9`,
          },
        ],
      },
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: 'Dismiss 1',
            custom_id: `${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}7`,
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Secondary,
            label: 'Dismiss 2',
            custom_id: `${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}9`,
          },
        ],
      },
    ]);
  });

  it('puts at most five buttons in a row: ten give-ups give four rows', () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    const rows = service.build(ids);

    expect(rows.map((row) => row.components.length)).toEqual([5, 5, 5, 5]);
    expect(rows[1]?.components[0]?.label).toBe('Replay 6');
    expect(rows[2]?.components[0]?.label).toBe('Dismiss 1');
    expect(rows[3]?.components[4]).toMatchObject({
      label: 'Dismiss 10',
      custom_id: `${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}10`,
    });
  });

  it('starts the Dismiss buttons on a new row after a partial Replay row', () => {
    const rows = service.build([1, 2, 3, 4, 5, 6, 7]);

    expect(rows.map((row) => row.components.length)).toEqual([5, 2, 5, 2]);
    expect(rows[2]?.components[0]?.label).toBe('Dismiss 1');
  });

  it('builds no rows for no give-ups', () => {
    expect(service.build([])).toEqual([]);
  });
});
