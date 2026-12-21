import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { HtmlService } from './html.service';
import { SectionRenderService } from './section-render.service';

describe('SectionRenderService', () => {
  let service: SectionRenderService;

  beforeEach(async () => {
    // HtmlService is passed real: it is pure markup assembly, and the test
    // asserts the exact failure note markup.
    const moduleRef = await Test.createTestingModule({
      providers: [SectionRenderService, HtmlService],
    }).compile();
    service = moduleRef.get(SectionRenderService);
  });

  describe('render', () => {
    it('returns the section output unchanged on success', async () => {
      expect(await service.render(() => Promise.resolve('<b>ok</b>'))).toBe(
        '<b>ok</b>',
      );
    });

    it('turns a rejection into a failure note carrying the error message', async () => {
      expect(
        await service.render(() => Promise.reject(new Error('boom'))),
      ).toBe('<p class="note">Rendering failed: boom</p>');
    });

    it('names the section in the note when given a label', async () => {
      expect(
        await service.render(
          () => Promise.reject(new Error('boom')),
          'Keywords',
        ),
      ).toBe('<p class="note">Rendering failed (Keywords): boom</p>');
    });

    it('stringifies a non-Error rejection and escapes it', async () => {
      // A non-Error rejection is the case under test.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      expect(await service.render(() => Promise.reject('<bad>'))).toBe(
        '<p class="note">Rendering failed: &lt;bad&gt;</p>',
      );
    });

    it('escapes the label', async () => {
      expect(
        await service.render(() => Promise.reject(new Error('x')), '<a>'),
      ).toBe('<p class="note">Rendering failed (&lt;a&gt;): x</p>');
    });
  });

  describe('renderPair', () => {
    it('returns both strings of a pair on success', async () => {
      expect(
        await service.renderPair(() => Promise.resolve(['a', 'b'])),
      ).toEqual(['a', 'b']);
    });

    it('puts the failure note in both slots of a failing pair', async () => {
      const note = '<p class="note">Rendering failed: boom</p>';

      expect(
        await service.renderPair(() => Promise.reject(new Error('boom'))),
      ).toEqual([note, note]);
    });

    it('names the section in both notes when given a label', async () => {
      const note = '<p class="note">Rendering failed (Costs): boom</p>';

      expect(
        await service.renderPair(
          () => Promise.reject(new Error('boom')),
          'Costs',
        ),
      ).toEqual([note, note]);
    });
  });
});
