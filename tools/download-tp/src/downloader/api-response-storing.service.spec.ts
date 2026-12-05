import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import type { TpRequest } from '@blood-bowl-tracker/tp-paths';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { StoreTarget, VisitedPages } from './api-response-storing.service';
import { ApiResponseStoringService } from './api-response-storing.service';
import { FileSystemService } from './file-system.service';

const REQUEST: TpRequest = {
  path: 'tournament/s30/news',
  url: 'https://tp.example/api/tournament/s30/news',
  referer: 'https://tp.example/blood-bowl/s30/news',
};

const ROSTER: TpRequest = {
  path: 'rosters/21',
  url: 'https://tp.example/api/rosters/21',
  referer: 'https://tp.example/blood-bowl/roster/21',
};

describe('ApiResponseStoringService', () => {
  let service: ApiResponseStoringService;
  let fileSystemService: MockProxy<FileSystemService>;
  let session: MockProxy<TpFetchSession>;
  let visitedPages: VisitedPages;

  const target = (dirName: string): StoreTarget => ({
    session,
    dirName,
    visitedPages,
  });

  beforeEach(async () => {
    fileSystemService = mock<FileSystemService>();
    session = mock<TpFetchSession>();
    visitedPages = new Map();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ApiResponseStoringService,
        { provide: FileSystemService, useValue: fileSystemService },
      ],
    }).compile();
    service = moduleRef.get(ApiResponseStoringService);
  });

  describe('fetchAndStore', () => {
    it("fetches the request's URL with its referer", async () => {
      session.fetch.mockResolvedValue({});

      await service.fetchAndStore(target('s30'), REQUEST);

      expect(session.fetch).toHaveBeenCalledWith(
        'https://tp.example/api/tournament/s30/news',
        { referer: 'https://tp.example/blood-bowl/s30/news' },
      );
    });

    it('writes the response to the file named after its API path, and returns it', async () => {
      session.fetch.mockResolvedValue({ id: 1 });

      await expect(
        service.fetchAndStore(target('s30'), REQUEST),
      ).resolves.toEqual({ id: 1 });
      expect(fileSystemService.writeJsonFile).toHaveBeenCalledWith(
        's30',
        'tournament/s30/news',
        { id: 1 },
      );
    });

    it('records the visit with the folder its file was written to', async () => {
      session.fetch.mockResolvedValue({});

      await service.fetchAndStore(target('s30'), REQUEST);

      expect(visitedPages.get('tournament/s30/news')).toEqual(['s30']);
    });

    it('records each further folder a repeated fetch wrote to, once', async () => {
      session.fetch.mockResolvedValue({});

      await service.fetchAndStore(target('a'), REQUEST);
      await service.fetchAndStore(target('a'), REQUEST);
      await service.fetchAndStore(target('b'), REQUEST);

      expect(visitedPages.get('tournament/s30/news')).toEqual(['a', 'b']);
    });

    it('writes and records nothing when the request fails', async () => {
      session.fetch.mockRejectedValue(new Error('status 403'));

      await expect(
        service.fetchAndStore(target('s30'), REQUEST),
      ).rejects.toThrow('status 403');
      expect(fileSystemService.writeJsonFile).not.toHaveBeenCalled();
      expect(visitedPages.size).toBe(0);
    });
  });

  describe('storeOnce', () => {
    it('fetches and writes a page not visited yet', async () => {
      session.fetch.mockResolvedValue({ id: 21 });

      await service.storeOnce(target('s30'), ROSTER);

      expect(session.fetch).toHaveBeenCalledTimes(1);
      expect(fileSystemService.writeJsonFile).toHaveBeenCalledWith(
        's30',
        'rosters/21',
        { id: 21 },
      );
      expect(visitedPages.get('rosters/21')).toEqual(['s30']);
    });

    it('neither requests nor writes a page visited before into the same folder', async () => {
      session.fetch.mockResolvedValue({ id: 21 });

      await service.storeOnce(target('s30'), ROSTER);
      await service.storeOnce(target('s30'), ROSTER);

      expect(session.fetch).toHaveBeenCalledTimes(1);
      expect(fileSystemService.writeJsonFile).toHaveBeenCalledTimes(1);
      expect(fileSystemService.copyJsonFile).not.toHaveBeenCalled();
    });

    it('copies the saved file, without a request, into another folder it is visited for, once', async () => {
      session.fetch.mockResolvedValue({ id: 21 });

      await service.storeOnce(target('s29'), ROSTER);
      await service.storeOnce(target('s30'), ROSTER);
      await service.storeOnce(target('s30'), ROSTER);

      expect(session.fetch).toHaveBeenCalledTimes(1);
      expect(fileSystemService.writeJsonFile).toHaveBeenCalledTimes(1);
      expect(fileSystemService.copyJsonFile).toHaveBeenCalledTimes(1);
      expect(fileSystemService.copyJsonFile).toHaveBeenCalledWith({
        fromDir: 's29',
        toDir: 's30',
        fileName: 'rosters/21',
      });
      expect(visitedPages.get('rosters/21')).toEqual(['s29', 's30']);
    });

    it('requests a page again after its earlier visit failed', async () => {
      session.fetch
        .mockRejectedValueOnce(new Error('status 429'))
        .mockResolvedValueOnce({ id: 21 });

      await expect(service.storeOnce(target('s30'), ROSTER)).rejects.toThrow(
        'status 429',
      );
      await service.storeOnce(target('s30'), ROSTER);

      expect(session.fetch).toHaveBeenCalledTimes(2);
      expect(fileSystemService.writeJsonFile).toHaveBeenCalledTimes(1);
    });

    it('records nothing and retries the write when writing the response fails', async () => {
      session.fetch.mockResolvedValue({ id: 21 });
      fileSystemService.writeJsonFile.mockImplementationOnce(() => {
        throw new Error('disk full');
      });

      await expect(service.storeOnce(target('s30'), ROSTER)).rejects.toThrow(
        'disk full',
      );
      expect(visitedPages.has('rosters/21')).toBe(false);

      await service.storeOnce(target('s30'), ROSTER);

      expect(session.fetch).toHaveBeenCalledTimes(2);
      expect(visitedPages.get('rosters/21')).toEqual(['s30']);
    });

    it('does not record the folder and retries the copy when copying the saved file fails', async () => {
      session.fetch.mockResolvedValue({ id: 21 });
      fileSystemService.copyJsonFile.mockImplementationOnce(() => {
        throw new Error('copy failed');
      });

      await service.storeOnce(target('s29'), ROSTER);
      await expect(service.storeOnce(target('s30'), ROSTER)).rejects.toThrow(
        'copy failed',
      );
      expect(visitedPages.get('rosters/21')).toEqual(['s29']);

      await service.storeOnce(target('s30'), ROSTER);

      expect(session.fetch).toHaveBeenCalledTimes(1);
      expect(fileSystemService.copyJsonFile).toHaveBeenCalledTimes(2);
      expect(visitedPages.get('rosters/21')).toEqual(['s29', 's30']);
    });
  });
});
