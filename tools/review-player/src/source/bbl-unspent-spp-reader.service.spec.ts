import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BblRawPlayerPageLoaderService } from './bbl-raw-player-page-loader.service';
import { BblUnspentSppReaderService } from './bbl-unspent-spp-reader.service';

function page(valueCell: string, bracketCell: string): string {
  return `
<table class="tblist"><tr><td><table>
  <tr><td class="small">Touchdowns:</td><td class="esmall">2</td><td></td></tr>
  <tr>
   <td class="small">Unspent SPP:</td>
   <td class="esmall" style="color:#404040" align="center">${valueCell}</td>
   <td class="esmall">${bracketCell}</td>
  </tr>
</table></td></tr></table>`;
}

const LINKED_TOTAL = `<span class="opaque50">(<a href='default.asp?p=mp&act=spp&pid=1020'>34</a>)</span>`;

async function makeService(pageBody: string | undefined): Promise<{
  service: BblUnspentSppReaderService;
  loader: MockProxy<BblRawPlayerPageLoaderService>;
}> {
  const loader = mock<BblRawPlayerPageLoaderService>();
  loader.loadPlayerPage.mockResolvedValue(pageBody);
  const moduleRef = await Test.createTestingModule({
    providers: [
      BblUnspentSppReaderService,
      { provide: BblRawPlayerPageLoaderService, useValue: loader },
    ],
  }).compile();
  return { service: moduleRef.get(BblUnspentSppReaderService), loader };
}

describe('BblUnspentSppReaderService', () => {
  it('reads the reported figure and the linked career total', async () => {
    const { service, loader } = await makeService(page('4', LINKED_TOTAL));

    expect(await service.read('1020')).toEqual({ unspent: 4, careerTotal: 34 });
    expect(loader.loadPlayerPage).toHaveBeenCalledWith('1020');
  });

  it('keeps a negative reported figure as BBL prints it', async () => {
    const { service } = await makeService(page('-4', LINKED_TOTAL));

    expect(await service.read('1020')).toEqual({
      unspent: -4,
      careerTotal: 34,
    });
  });

  it('reads a bracketed total that carries no link', async () => {
    const { service } = await makeService(
      page('0', '<span class="opaque50">(0)</span>'),
    );

    expect(await service.read('1020')).toEqual({ unspent: 0, careerTotal: 0 });
  });

  it('gives undefined figures when the value is not a whole number', async () => {
    const { service } = await makeService(page('&nbsp;', ''));

    expect(await service.read('1020')).toEqual({
      unspent: undefined,
      careerTotal: undefined,
    });
  });

  it('reads a figure of several digits', async () => {
    const { service } = await makeService(page('12', LINKED_TOTAL));

    expect((await service.read('1020'))?.unspent).toBe(12);
  });

  it.each(['4 spent', 'about 4'])(
    'gives an undefined figure for the non-numeric value "%s"',
    async (value) => {
      const { service } = await makeService(page(value, LINKED_TOTAL));

      const figures = await service.read('1020');

      expect(figures).toBeDefined();
      expect(figures?.unspent).toBeUndefined();
    },
  );

  it('gives undefined figures when the page has no Unspent SPP row', async () => {
    const { service } = await makeService('<table><tr><td>x</td></tr></table>');

    expect(await service.read('1020')).toEqual({
      unspent: undefined,
      careerTotal: undefined,
    });
  });

  it('returns undefined when the mirror has no page for the pid', async () => {
    const { service } = await makeService(undefined);

    expect(await service.read('1020')).toBeUndefined();
  });

  it('reads each page once per process', async () => {
    const { service, loader } = await makeService(page('4', LINKED_TOTAL));

    await service.read('1020');
    await service.read('1020');

    expect(loader.loadPlayerPage).toHaveBeenCalledTimes(1);
  });

  it('gives an undefined career total when the bracket is missing', async () => {
    const { service } = await makeService(page('4', ''));

    expect(await service.read('1020')).toEqual({
      unspent: 4,
      careerTotal: undefined,
    });
  });

  it('retries a page whose read failed instead of caching the failure', async () => {
    const { service, loader } = await makeService(page('4', LINKED_TOTAL));
    loader.loadPlayerPage.mockRejectedValueOnce(new Error('EIO'));

    await expect(service.read('1020')).rejects.toThrow('EIO');
    expect(await service.read('1020')).toEqual({ unspent: 4, careerTotal: 34 });
    expect(loader.loadPlayerPage).toHaveBeenCalledTimes(2);
  });
});
