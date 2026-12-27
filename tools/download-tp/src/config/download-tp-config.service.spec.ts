import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DOWNLOAD_TP_CONFIG_PATH,
  DownloadTpConfigService,
} from './download-tp-config.service';

const VALID_CONFIG = `{
  // a comment
  connection: {
    frontendBaseUrl: 'https://tp.example/blood-bowl/',
    backendBaseUrl: 'https://tp.example/api/',
  },
  download: { tournaments: ['season-29', 'season-30'] },
}`;

describe('DownloadTpConfigService', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'download-tp-config-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function writeConfig(contents: string): string {
    const path = join(dir, 'download-tp-config.json5');
    writeFileSync(path, contents, 'utf8');
    return path;
  }

  function missingPath(): string {
    return join(dir, 'does-not-exist.json5');
  }

  async function makeService(
    configPath: string,
  ): Promise<DownloadTpConfigService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        DownloadTpConfigService,
        { provide: DOWNLOAD_TP_CONFIG_PATH, useValue: configPath },
      ],
    }).compile();
    return moduleRef.get(DownloadTpConfigService);
  }

  it('treats a missing file as an empty config', async () => {
    const service = await makeService(missingPath());
    expect(service.get('connection')).toBeUndefined();
    expect(service.get('download')).toBeUndefined();
  });

  it('throws with the file path when the file is not valid JSON5', async () => {
    const path = writeConfig('{ this is : not valid');
    await expect(makeService(path)).rejects.toThrow(path);
  });

  it('ignores a file whose top level is not an object', async () => {
    const path = writeConfig(`'just a string'`);
    const service = await makeService(path);
    expect(service.get('connection')).toBeUndefined();
  });

  it('parses JSON5 (comments, trailing commas, unquoted keys)', async () => {
    const service = await makeService(writeConfig(VALID_CONFIG));
    expect(service.getFrontendBaseUrl()).toBe('https://tp.example/blood-bowl/');
    expect(service.getBackendBaseUrl()).toBe('https://tp.example/api/');
    expect(service.getTournaments()).toEqual(['season-29', 'season-30']);
  });

  it('throws for both connection URLs when the file is missing', async () => {
    const service = await makeService(missingPath());
    expect(() => service.getFrontendBaseUrl()).toThrow(
      'connection is not set in download-tp-config.json5',
    );
    expect(() => service.getBackendBaseUrl()).toThrow(
      'connection is not set in download-tp-config.json5',
    );
  });

  it('throws when connection is not an object', async () => {
    const path = writeConfig(`{ connection: 'https://tp.example/' }`);
    const service = await makeService(path);
    expect(() => service.getFrontendBaseUrl()).toThrow(
      'connection is not set in download-tp-config.json5',
    );
  });

  it('throws when connection is null', async () => {
    const path = writeConfig(`{ connection: null }`);
    const service = await makeService(path);
    expect(() => service.getFrontendBaseUrl()).toThrow(
      'connection is not set in download-tp-config.json5',
    );
  });

  it('throws when frontendBaseUrl is missing', async () => {
    const path = writeConfig(
      `{ connection: { backendBaseUrl: 'https://tp.example/api/' } }`,
    );
    const service = await makeService(path);
    expect(() => service.getFrontendBaseUrl()).toThrow(
      'connection.frontendBaseUrl is not set in download-tp-config.json5',
    );
  });

  it('throws when frontendBaseUrl is an empty string', async () => {
    const path = writeConfig(`{ connection: { frontendBaseUrl: '' } }`);
    const service = await makeService(path);
    expect(() => service.getFrontendBaseUrl()).toThrow(
      'connection.frontendBaseUrl is not set in download-tp-config.json5',
    );
  });

  it('throws when backendBaseUrl is missing', async () => {
    const path = writeConfig(
      `{ connection: { frontendBaseUrl: 'https://tp.example/blood-bowl/' } }`,
    );
    const service = await makeService(path);
    expect(() => service.getBackendBaseUrl()).toThrow(
      'connection.backendBaseUrl is not set in download-tp-config.json5',
    );
  });

  it('throws when backendBaseUrl is not a string', async () => {
    const path = writeConfig(`{ connection: { backendBaseUrl: 42 } }`);
    const service = await makeService(path);
    expect(() => service.getBackendBaseUrl()).toThrow(
      'connection.backendBaseUrl is not set in download-tp-config.json5',
    );
  });

  it('throws when download is not set', async () => {
    const service = await makeService(writeConfig(`{}`));
    expect(() => service.getTournaments()).toThrow(
      'download is not set in download-tp-config.json5',
    );
  });

  it('throws when download is null', async () => {
    const service = await makeService(writeConfig(`{ download: null }`));
    expect(() => service.getTournaments()).toThrow(
      'download is not set in download-tp-config.json5',
    );
  });

  it('throws when tournaments is missing', async () => {
    const service = await makeService(writeConfig(`{ download: {} }`));
    expect(() => service.getTournaments()).toThrow(
      'download.tournaments is not set in download-tp-config.json5',
    );
  });

  it('throws when tournaments is not an array', async () => {
    const service = await makeService(
      writeConfig(`{ download: { tournaments: 'season-30' } }`),
    );
    expect(() => service.getTournaments()).toThrow(
      'download.tournaments is not set in download-tp-config.json5',
    );
  });

  it('throws when tournaments contains a non-string entry', async () => {
    const service = await makeService(
      writeConfig(`{ download: { tournaments: ['season-30', 30] } }`),
    );
    expect(() => service.getTournaments()).toThrow(
      'download.tournaments is not set in download-tp-config.json5',
    );
  });

  it('throws when tournaments contains an empty string', async () => {
    const service = await makeService(
      writeConfig(`{ download: { tournaments: [''] } }`),
    );
    expect(() => service.getTournaments()).toThrow(
      'download.tournaments is not set in download-tp-config.json5',
    );
  });

  describe('getRulesSets', () => {
    it('reads the configured rules sets', async () => {
      const service = await makeService(
        writeConfig(
          `{ download: { tournaments: [], rulesSets: ['BB2020', 'DB2021'] } }`,
        ),
      );
      expect(service.getRulesSets()).toEqual(['BB2020', 'DB2021']);
    });

    it('throws naming the key when the download group is missing', async () => {
      const service = await makeService(writeConfig(`{}`));
      expect(() => service.getRulesSets()).toThrow(/download is not set/v);
    });

    it('throws naming the key when rulesSets is missing entirely', async () => {
      const missing = await makeService(
        writeConfig(`{ download: { tournaments: [] } }`),
      );
      expect(() => missing.getRulesSets()).toThrow(/download\.rulesSets/v);
    });

    it('accepts an empty rulesSets list, skipping the official-teams download entirely', async () => {
      const empty = await makeService(
        writeConfig(`{ download: { tournaments: [], rulesSets: [] } }`),
      );
      expect(empty.getRulesSets()).toEqual([]);
    });
  });

  describe('getTournaments with the relaxed schema', () => {
    it('accepts an empty tournaments list', async () => {
      const service = await makeService(
        writeConfig(`{ download: { tournaments: [], rulesSets: ['BB2020'] } }`),
      );
      expect(service.getTournaments()).toEqual([]);
    });

    it('still throws when tournaments is absent entirely', async () => {
      const service = await makeService(
        writeConfig(`{ download: { rulesSets: ['BB2020'] } }`),
      );
      expect(() => service.getTournaments()).toThrow(/download\.tournaments/v);
    });
  });

  describe('full error messages', () => {
    it('explains how to set connection when it is missing', async () => {
      const service = await makeService(missingPath());
      const expected = new Error(
        'connection is not set in download-tp-config.json5. Set it to an object, ' +
          "e.g. { frontendBaseUrl: 'https://tourplay.net/en/blood-bowl/', " +
          "backendBaseUrl: 'https://tourplay.net/api/' }.",
      );
      expect(() => service.getFrontendBaseUrl()).toThrow(expected);
    });

    it('explains how to set frontendBaseUrl when it is missing', async () => {
      const service = await makeService(writeConfig(`{ connection: {} }`));
      expect(() => service.getFrontendBaseUrl()).toThrow(
        new Error(
          'connection.frontendBaseUrl is not set in download-tp-config.json5. Set it ' +
            "to a non-empty string, e.g. 'https://tourplay.net/en/blood-bowl/'.",
        ),
      );
    });

    it('explains how to set backendBaseUrl when it is missing', async () => {
      const service = await makeService(writeConfig(`{ connection: {} }`));
      expect(() => service.getBackendBaseUrl()).toThrow(
        new Error(
          'connection.backendBaseUrl is not set in download-tp-config.json5. Set it ' +
            "to a non-empty string, e.g. 'https://tourplay.net/api/'.",
        ),
      );
    });

    it('explains how to set download when it is missing', async () => {
      const service = await makeService(writeConfig(`{}`));
      const expected = new Error(
        'download is not set in download-tp-config.json5. Set it to an ' +
          "object, e.g. { tournaments: ['tloegbbl-sasong-30'], rulesSets: " +
          "['BB2020'] }.",
      );
      expect(() => service.getTournaments()).toThrow(expected);
      expect(() => service.getRulesSets()).toThrow(expected);
    });

    it('explains how to set download.tournaments when it is missing', async () => {
      const service = await makeService(
        writeConfig(`{ download: { rulesSets: [] } }`),
      );
      expect(() => service.getTournaments()).toThrow(
        new Error(
          'download.tournaments is not set in download-tp-config.json5. Set ' +
            'it to an array of tournament names, e.g. ' +
            "['tloegbbl-sasong-30'], or [] to skip the per-tournament scrape.",
        ),
      );
    });

    it('explains how to set download.rulesSets when it is missing', async () => {
      const service = await makeService(
        writeConfig(`{ download: { tournaments: [] } }`),
      );
      expect(() => service.getRulesSets()).toThrow(
        new Error(
          'download.rulesSets is not set in download-tp-config.json5. Set it ' +
            "to an array of rules set names, e.g. ['BB2020', 'DB2021', " +
            "'BB2025'], or [] to skip the official-teams download.",
        ),
      );
    });
  });
});
