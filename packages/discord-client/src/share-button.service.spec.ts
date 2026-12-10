import { Test } from '@nestjs/testing';
import type {
  APIMessageTopLevelComponent,
  RepliableInteraction,
} from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { EXPECTED_SHARE_ROW } from './share-button.test-helpers';

const DRILL_ROW = {
  type: 1,
  components: [
    { type: 2, style: 2, label: 'Orc', custom_id: 'deepdive:race:1' },
  ],
} as unknown as APIMessageTopLevelComponent;

const LINK_ROW = {
  type: 1,
  components: [{ type: 2, style: 5, label: 'Site', url: 'https://x.test' }],
} as unknown as APIMessageTopLevelComponent;

describe('ShareButtonService', () => {
  let service: ShareButtonService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ShareButtonService],
    }).compile();
    service = moduleRef.get(ShareButtonService);
  });

  it('builds a row holding only the secondary "Share publicly" button', () => {
    expect(service.row()).toEqual(EXPECTED_SHARE_ROW);
  });

  it('uses the reserved custom id', () => {
    expect(SHARE_BUTTON_CUSTOM_ID).toBe('discord-client:share-publicly');
  });

  describe('isShareClick', () => {
    it('recognises a click on the share button', () => {
      const click = {
        customId: SHARE_BUTTON_CUSTOM_ID,
      } as unknown as RepliableInteraction;
      expect(service.isShareClick(click)).toBe(true);
    });

    it('does not treat another button as a share click', () => {
      const click = {
        customId: 'deepdive:race:1',
      } as unknown as RepliableInteraction;
      expect(service.isShareClick(click)).toBe(false);
    });

    it('does not treat a button whose id only starts with the share id as a share click', () => {
      const click = {
        customId: `${SHARE_BUTTON_CUSTOM_ID}x`,
      } as unknown as RepliableInteraction;
      expect(service.isShareClick(click)).toBe(false);
    });

    it('does not treat a slash command as a share click', () => {
      const command = {
        commandName: 'insights',
      } as unknown as RepliableInteraction;
      expect(service.isShareClick(command)).toBe(false);
    });
  });

  describe('withoutShareRow', () => {
    it('removes the share row and keeps every other row in order', () => {
      expect(
        service.withoutShareRow([
          DRILL_ROW,
          EXPECTED_SHARE_ROW as unknown as APIMessageTopLevelComponent,
          LINK_ROW,
        ]),
      ).toEqual([DRILL_ROW, LINK_ROW]);
    });

    it('keeps a list without a share row unchanged', () => {
      expect(service.withoutShareRow([DRILL_ROW, LINK_ROW])).toEqual([
        DRILL_ROW,
        LINK_ROW,
      ]);
    });

    it('keeps a top-level component that is not an action row', () => {
      const text = {
        type: 10,
        content: 'hello',
      } as unknown as APIMessageTopLevelComponent;
      expect(service.withoutShareRow([text])).toEqual([text]);
    });
  });
});
