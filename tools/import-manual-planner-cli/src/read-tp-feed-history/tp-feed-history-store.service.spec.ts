import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { SnowflakeOrderService } from './snowflake-order.service';
import type {
  TpFeedHistoryFiring,
  TpFeedHistoryReports,
} from './tp-feed-history-index.service';
import { TpFeedHistoryStoreService } from './tp-feed-history-store.service';
import type { TpFeedMessage } from './tp-feed-message.schema';

const CHANNEL = '222';

function message(id: string): TpFeedMessage {
  return {
    id,
    timestamp: '2026-01-01T00:00:00.000+00:00',
    embeds: [],
    extra: 'kept',
  };
}

describe('TpFeedHistoryStoreService', () => {
  let service: TpFeedHistoryStoreService;
  let gitRoots: MockProxy<GitRootsService>;
  let worktreeRoot: string;
  let channelDir: string;

  beforeEach(async () => {
    worktreeRoot = mkdtempSync(join(tmpdir(), 'tp-feed-history-'));
    channelDir = join(
      worktreeRoot,
      'tools/import-manual-planner-cli/data/tp-feed-222',
    );
    gitRoots = mock<GitRootsService>();
    gitRoots.resolve.mockResolvedValue({
      mainRoot: worktreeRoot,
      worktreeRoot,
      isWorktree: false,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedHistoryStoreService,
        { provide: GitRootsService, useValue: gitRoots },
        // Pure and dependency-free, so passed real: the order asserted below is
        // its order.
        SnowflakeOrderService,
      ],
    }).compile();
    service = moduleRef.get(TpFeedHistoryStoreService);
  });

  afterEach(() => {
    if (existsSync(channelDir)) chmodSync(channelDir, 0o700);
    if (existsSync(join(channelDir, 'messages'))) {
      chmodSync(join(channelDir, 'messages'), 0o700);
    }
    rmSync(worktreeRoot, { recursive: true, force: true });
  });

  it('keeps each channel under the tool data directory of this checkout, resolving it once', async () => {
    await expect(service.directory(CHANNEL)).resolves.toBe(channelDir);
    await service.directory(CHANNEL);

    expect(gitRoots.resolve).toHaveBeenCalledTimes(1);
  });

  it('refuses a channel id that is not all digits', async () => {
    await expect(service.directory('../x')).rejects.toThrow(
      /Invalid Discord channel id/v,
    );
  });

  it.each(['123abc', 'abc123'])(
    'refuses the channel id %s that has digits only partly',
    async (channelId) => {
      await expect(service.directory(channelId)).rejects.toThrow(
        /Invalid Discord channel id/v,
      );
    },
  );

  describe('state', () => {
    it('reads no state before the first run', async () => {
      await expect(service.readState(CHANNEL)).resolves.toBeUndefined();
    });

    it('reads back the state it wrote', async () => {
      const state = {
        guildId: '111',
        newestId: '900',
        oldestId: '100',
        reachedStart: false,
        includesFired: true,
      };

      await service.writeState(CHANNEL, state);

      await expect(service.readState(CHANNEL)).resolves.toEqual(state);
    });

    it('reads a state saved without the fired marker as not including fired players', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(
        join(channelDir, 'state.json'),
        JSON.stringify({
          guildId: '111',
          newestId: '900',
          oldestId: '100',
          reachedStart: true,
        }),
      );

      await expect(service.readState(CHANNEL)).resolves.toEqual({
        guildId: '111',
        newestId: '900',
        oldestId: '100',
        reachedStart: true,
        includesFired: false,
      });
    });

    it('refuses a state file of the wrong shape, naming it', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(join(channelDir, 'state.json'), '{"newestId": 5}');

      await expect(service.readState(CHANNEL)).rejects.toThrow(
        /state\.json is not a valid TP feed history state file/v,
      );
    });

    it('refuses a truncated state file, naming it', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(join(channelDir, 'state.json'), '{"guildId": "1", "new');

      await expect(service.readState(CHANNEL)).rejects.toThrow(
        /state\.json is not valid JSON/v,
      );
    });

    it('replaces an existing state and leaves no temp file behind', async () => {
      const first = {
        guildId: '111',
        newestId: '900',
        oldestId: '100',
        reachedStart: false,
        includesFired: true,
      };
      const second = { ...first, oldestId: '50', reachedStart: true };
      await service.writeState(CHANNEL, first);

      await service.writeState(CHANNEL, second);

      await expect(service.readState(CHANNEL)).resolves.toEqual(second);
      expect(readdirSync(channelDir)).toEqual(['state.json']);
    });

    it('removes its temp file and propagates when the final rename fails', async () => {
      mkdirSync(join(channelDir, 'state.json'), { recursive: true });
      writeFileSync(join(channelDir, 'state.json', 'keep'), 'x');

      await expect(
        service.writeState(CHANNEL, {
          guildId: '1',
          newestId: null,
          oldestId: null,
          reachedStart: false,
          includesFired: true,
        }),
      ).rejects.toThrow();
      expect(readdirSync(channelDir)).toEqual(['state.json']);
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'reports the write failure itself when the temp file could not even be created',
      async () => {
        mkdirSync(channelDir, { recursive: true });
        chmodSync(channelDir, 0o500);

        try {
          await expect(
            service.writeState(CHANNEL, {
              guildId: '1',
              newestId: null,
              oldestId: null,
              reachedStart: false,
              includesFired: true,
            }),
          ).rejects.toThrow(/EACCES/v);
        } finally {
          chmodSync(channelDir, 0o700);
        }
      },
    );

    it('keeps the parse failure as the cause of the truncated state error', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(join(channelDir, 'state.json'), '{"guildId": "1", "new');

      await expect(service.readState(CHANNEL)).rejects.toHaveProperty(
        'cause',
        expect.any(SyntaxError),
      );
    });

    it('propagates a read failure other than a missing file', async () => {
      mkdirSync(join(channelDir, 'state.json'), { recursive: true });

      await expect(service.readState(CHANNEL)).rejects.toThrow(/EISDIR/v);
    });
  });

  describe('messages', () => {
    it('saves a new message verbatim and reports it as new', async () => {
      await expect(service.saveMessage(CHANNEL, message('5'))).resolves.toBe(
        true,
      );

      expect(
        JSON.parse(
          readFileSync(join(channelDir, 'messages/5.json'), 'utf8'),
        ) as unknown,
      ).toEqual(message('5'));
    });

    it('skips a message already saved, leaving the file untouched', async () => {
      mkdirSync(join(channelDir, 'messages'), { recursive: true });
      writeFileSync(join(channelDir, 'messages/5.json'), '{"id":"5","old":1}');

      await expect(service.saveMessage(CHANNEL, message('5'))).resolves.toBe(
        false,
      );
      expect(readFileSync(join(channelDir, 'messages/5.json'), 'utf8')).toBe(
        '{"id":"5","old":1}',
      );
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'propagates a write failure other than an existing file',
      async () => {
        mkdirSync(join(channelDir, 'messages'), { recursive: true });
        chmodSync(join(channelDir, 'messages'), 0o500);

        await expect(
          service.saveMessage(CHANNEL, message('5')),
        ).rejects.toThrow(/EACCES/v);
      },
    );

    it('reads no messages before the first save', async () => {
      await expect(service.readMessages(CHANNEL)).resolves.toEqual([]);
    });

    it('leaves no temp file after saving', async () => {
      await service.saveMessage(CHANNEL, message('5'));
      await service.saveMessage(CHANNEL, message('5'));

      expect(readdirSync(join(channelDir, 'messages'))).toEqual(['5.json']);
    });

    it('ignores leftover temp files when reading', async () => {
      await service.saveMessage(CHANNEL, message('5'));
      writeFileSync(join(channelDir, 'messages/.6.abc.tmp'), '{"trunc');
      writeFileSync(join(channelDir, 'messages/7.json.tmp'), '{"trunc');

      const messages = await service.readMessages(CHANNEL);

      expect(messages.map((m) => m.id)).toEqual(['5']);
    });

    it('ignores a file whose name only ends like a message file', async () => {
      await service.saveMessage(CHANNEL, message('5'));
      writeFileSync(join(channelDir, 'messages/x5.json'), '{"trunc');

      const messages = await service.readMessages(CHANNEL);

      expect(messages.map((m) => m.id)).toEqual(['5']);
    });

    it('names a corrupt message file in the error', async () => {
      mkdirSync(join(channelDir, 'messages'), { recursive: true });
      writeFileSync(join(channelDir, 'messages/5.json'), '{"id": "5", ');

      await expect(service.readMessages(CHANNEL)).rejects.toThrow(
        /messages\/5\.json is not valid JSON/v,
      );
    });

    it('names a message file of the wrong shape in the error', async () => {
      mkdirSync(join(channelDir, 'messages'), { recursive: true });
      writeFileSync(join(channelDir, 'messages/5.json'), '{"id": 5}');

      await expect(service.readMessages(CHANNEL)).rejects.toThrow(
        /messages\/5\.json is not a valid saved TP feed message/v,
      );
    });

    it('returns messages in numeric id order, whatever the id lengths', async () => {
      await service.saveMessage(CHANNEL, message('1000000000'));
      await service.saveMessage(CHANNEL, message('999999999'));
      await service.saveMessage(CHANNEL, message('1000000001'));

      const messages = await service.readMessages(CHANNEL);

      expect(messages.map((m) => m.id)).toEqual([
        '999999999',
        '1000000000',
        '1000000001',
      ]);
    });

    it('reads back every saved message, ignoring other files', async () => {
      await service.saveMessage(CHANNEL, message('5'));
      await service.saveMessage(CHANNEL, message('7'));
      writeFileSync(join(channelDir, 'messages/notes.txt'), 'ignore me');

      const messages = await service.readMessages(CHANNEL);

      expect(messages.map((m) => m.id)).toEqual(['5', '7']);
      expect(messages[0]).toHaveProperty('extra', 'kept');
    });

    it('propagates a listing failure other than a missing directory', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(join(channelDir, 'messages'), 'not a directory');

      await expect(service.readMessages(CHANNEL)).rejects.toThrow(/ENOTDIR/v);
    });
  });

  it('writes the reports and unparsed index files as indented JSON', async () => {
    const index = {
      reports: { Team: { '#1 A (B)': [] } },
      fired: [],
      unparsed: [{ reason: 'r', messageId: '5', link: 'l' }],
    };

    await service.writeIndex(CHANNEL, index);

    expect(readFileSync(join(channelDir, 'reports.json'), 'utf8')).toBe(
      `${JSON.stringify({ reports: index.reports, fired: [] }, null, 2)}\n`,
    );
    expect(readFileSync(join(channelDir, 'unparsed.json'), 'utf8')).toBe(
      `${JSON.stringify(index.unparsed, null, 2)}\n`,
    );
  });

  describe('readReports', () => {
    const REPORT = {
      messageId: '1057968552151359499',
      link: 'https://discord.com/channels/1/222/1057968552151359499',
      timestamp: new Date('2022-12-29T10:29:18.938000+00:00'),
      teamName: 'Firestarters',
      playerNumber: '13',
      playerName: 'Flame',
      position: 'Gnoblar Lineman',
      botReacted: false,
      rosterLink: 'https://tourplay.net/en/blood-bowl/roster/24801',
      selection: 'random',
      category: 'primary',
      gain: { skill: 'Safe Pair of Hands' },
      sppCost: 3,
      valueText: 'Random Primary Safe Pair of Hands ★3',
      rawValue: 'Random Primary ` Safe Pair of Hands ` ` ★3 `',
    } as const;
    const REPORTS: TpFeedHistoryReports = {
      Firestarters: {
        '#13 Flame (Gnoblar Lineman)': [
          REPORT,
          {
            ...REPORT,
            messageId: '1057968552151359500',
            category: 'characteristics',
            gain: { characteristic: 'MA', delta: 1 },
            sppCost: 18,
          },
        ],
      },
    };

    it('reads back the reports the index wrote', async () => {
      await service.writeIndex(CHANNEL, {
        reports: REPORTS,
        fired: [],
        unparsed: [],
      });

      await expect(service.readReports(CHANNEL)).resolves.toEqual({
        reports: REPORTS,
        fired: [],
      });
      expect(readFileSync(join(channelDir, 'reports.json'), 'utf8')).toContain(
        '"timestamp": "2022-12-29T10:29:18.938Z"',
      );
    });

    it('reads an unreadable report time back as an invalid Date', async () => {
      const reports: TpFeedHistoryReports = {
        Firestarters: {
          key: [{ ...REPORT, timestamp: new Date('not a date') }],
        },
      };
      await service.writeIndex(CHANNEL, { reports, fired: [], unparsed: [] });

      const read = await service.readReports(CHANNEL);

      expect(
        read.reports.Firestarters?.key?.[0]?.timestamp.getTime(),
      ).toBeNaN();
    });

    it("reads a report time written in Discord's own format", async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(
        join(channelDir, 'reports.json'),
        JSON.stringify({
          reports: {
            Firestarters: {
              key: [
                { ...REPORT, timestamp: '2022-12-29T10:29:18.938000+00:00' },
              ],
            },
          },
          fired: [],
        }),
        'utf8',
      );

      await expect(service.readReports(CHANNEL)).resolves.toEqual({
        reports: { Firestarters: { key: [REPORT] } },
        fired: [],
      });
    });

    it('reads back a report with a zero SPP cost, which the parser produces for a star of zero', async () => {
      const zeroCost: TpFeedHistoryReports = {
        Firestarters: {
          '#13 Flame (Gnoblar Lineman)': [{ ...REPORT, sppCost: 0 }],
        },
      };
      await service.writeIndex(CHANNEL, {
        reports: zeroCost,
        fired: [],
        unparsed: [],
      });

      await expect(service.readReports(CHANNEL)).resolves.toEqual({
        reports: zeroCost,
        fired: [],
      });
    });

    it('rejects a report with a negative SPP cost', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(
        join(channelDir, 'reports.json'),
        JSON.stringify({
          reports: { Firestarters: { key: [{ ...REPORT, sppCost: -1 }] } },
          fired: [],
        }),
        'utf8',
      );

      await expect(service.readReports(CHANNEL)).rejects.toThrow(
        `${join(channelDir, 'reports.json')} is not a valid TP feed reports file`,
      );
    });

    const FIRING: TpFeedHistoryFiring = {
      messageId: '1057968552151359501',
      link: 'https://discord.com/channels/1/222/1057968552151359501',
      timestamp: new Date('2023-02-01T10:00:00.000Z'),
      teamName: 'Firestarters',
      playerNumber: '13',
      playerName: 'Flame',
      position: 'Gnoblar Lineman',
      rosterLink: 'https://tourplay.net/en/blood-bowl/roster/24801',
    };

    it('reads back the fired players the index wrote', async () => {
      await service.writeIndex(CHANNEL, {
        reports: {},
        fired: [FIRING],
        unparsed: [],
      });

      await expect(service.readReports(CHANNEL)).resolves.toEqual({
        reports: {},
        fired: [FIRING],
      });
    });

    it('reads an unreadable fired time back as an invalid Date', async () => {
      await service.writeIndex(CHANNEL, {
        reports: {},
        fired: [{ ...FIRING, timestamp: new Date('not a date') }],
        unparsed: [],
      });

      const read = await service.readReports(CHANNEL);

      expect(read.fired[0]?.timestamp.getTime()).toBeNaN();
    });

    it.each([
      ['holding only the reports', REPORTS],
      ['with no fired section', { reports: REPORTS }],
    ])('refuses a file %s, saying how to renew it', async (_name, content) => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(
        join(channelDir, 'reports.json'),
        JSON.stringify(content),
        'utf8',
      );

      await expect(service.readReports(CHANNEL)).rejects.toThrow(
        `run read-tp-feed-history ${CHANNEL} again.`,
      );
    });

    it('says how to create a missing reports file', async () => {
      await expect(service.readReports(CHANNEL)).rejects.toThrow(
        `${join(channelDir, 'reports.json')} does not exist; run read-tp-feed-history ${CHANNEL} first.`,
      );
    });

    it.each(['x1057968552151359499', '1057968552151359499x'])(
      'rejects a report whose message id %s is not all digits',
      async (messageId) => {
        mkdirSync(channelDir, { recursive: true });
        writeFileSync(
          join(channelDir, 'reports.json'),
          JSON.stringify({
            reports: { Firestarters: { key: [{ ...REPORT, messageId }] } },
            fired: [],
          }),
          'utf8',
        );

        await expect(service.readReports(CHANNEL)).rejects.toThrow(
          'is not a valid TP feed reports file',
        );
      },
    );

    it('keeps the missing file error as the cause of the create-it-first hint', async () => {
      await expect(service.readReports(CHANNEL)).rejects.toHaveProperty(
        'cause',
        expect.objectContaining({ code: 'ENOENT' }),
      );
    });

    it('names a reports file that is not JSON', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(join(channelDir, 'reports.json'), '{', 'utf8');

      await expect(service.readReports(CHANNEL)).rejects.toThrow(
        `${join(channelDir, 'reports.json')} is not valid JSON`,
      );
    });

    it('names a reports file of the wrong shape', async () => {
      mkdirSync(channelDir, { recursive: true });
      writeFileSync(
        join(channelDir, 'reports.json'),
        JSON.stringify({
          reports: { Firestarters: { key: [{ ...REPORT, sppCost: null }] } },
          fired: [],
        }),
        'utf8',
      );

      await expect(service.readReports(CHANNEL)).rejects.toThrow(
        `${join(channelDir, 'reports.json')} is not a valid TP feed reports file`,
      );
    });

    it('propagates a read failure other than a missing file', async () => {
      mkdirSync(join(channelDir, 'reports.json'), { recursive: true });

      await expect(service.readReports(CHANNEL)).rejects.toThrow(/EISDIR/v);
    });

    it('refuses a channel id that is not all digits', async () => {
      await expect(service.readReports('../x')).rejects.toThrow(
        'Invalid Discord channel id: ../x',
      );
    });
  });
});
