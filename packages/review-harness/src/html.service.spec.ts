import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { HtmlService } from './html.service';

describe('HtmlService', () => {
  let service: HtmlService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [HtmlService],
    }).compile();
    service = moduleRef.get(HtmlService);
  });

  describe('escape', () => {
    it('escapes every character that could break out of markup', () => {
      expect(service.escape(`<a href="x">A & B's</a>`)).toBe(
        '&lt;a href=&quot;x&quot;&gt;A &amp; B&#39;s&lt;/a&gt;',
      );
    });

    it('leaves plain text untouched', () => {
      expect(service.escape('Round 3')).toBe('Round 3');
    });
  });

  describe('table', () => {
    it('renders escaped headers and cells', () => {
      const html = service.table(['A & B', 'C'], [['<x>', 'y']]);

      expect(html).toBe(
        '<table><thead><tr><th>A &amp; B</th><th>C</th></tr></thead>' +
          '<tbody><tr><td>&lt;x&gt;</td><td>y</td></tr></tbody></table>',
      );
    });

    it('concatenates several rows with nothing between them', () => {
      const html = service.table(
        ['A'],
        [['one'], service.highlight(['two']), ['three']],
      );

      expect(html).toBe(
        '<table><thead><tr><th>A</th></tr></thead><tbody>' +
          '<tr><td>one</td></tr>' +
          '<tr class="mismatch"><td>two</td></tr>' +
          '<tr><td>three</td></tr>' +
          '</tbody></table>',
      );
    });

    it('renders an empty-row note instead of a table when there are no rows', () => {
      expect(service.table(['A'], [])).toBe('<p class="note">No rows.</p>');
    });

    it('joins a string-array cell with a line break, escaping each segment', () => {
      const html = service.table(['A'], [[['x & y', '<z>']]]);

      expect(html).toContain('<td>x &amp; y<br>&lt;z&gt;</td>');
    });

    it('joins a string-array header with a line break, escaping each segment', () => {
      const html = service.table([['Action', 'Consequence & more']], [['x']]);

      expect(html).toContain('<th>Action<br>Consequence &amp; more</th>');
    });

    it('renders a pre-formatted cell in a <pre> block, escaped', () => {
      const html = service.table(['A'], [[{ pre: '{\n  "x": "<y>"\n}' }]]);

      expect(html).toContain(
        '<td><pre class="cell-pre">{\n  &quot;x&quot;: &quot;&lt;y&gt;&quot;\n}</pre></td>',
      );
    });
  });

  describe('details', () => {
    it('renders a collapsed disclosure with the escaped summary', () => {
      const html = service.table(['A'], [[service.details('expand', 'x & y')]]);

      expect(html).toContain(
        '<td><details><summary>expand</summary>x &amp; y</details></td>',
      );
    });

    it('escapes markup in the summary text', () => {
      const html = service.table(['A'], [[service.details('<b> & more', 'x')]]);

      expect(html).toContain('<summary>&lt;b&gt; &amp; more</summary>');
    });

    it('renders a pre body inside the disclosure, escaped as usual', () => {
      const html = service.table(
        ['A'],
        [[service.details('expand', { pre: '{\n  "x": "<y>"\n}' })]],
      );

      expect(html).toContain(
        '<td><details><summary>expand</summary>' +
          '<pre class="cell-pre">{\n  &quot;x&quot;: &quot;&lt;y&gt;&quot;\n}</pre>' +
          '</details></td>',
      );
    });

    it('is collapsed by default so long payloads do not dominate the panel', () => {
      const html = service.table(['A'], [[service.details('expand', 'body')]]);

      expect(html).not.toContain('<details open');
    });
  });

  describe('note', () => {
    it('renders escaped text in a note paragraph', () => {
      expect(service.note('missing <file>')).toBe(
        '<p class="note">missing &lt;file&gt;</p>',
      );
    });
  });

  describe('subheading', () => {
    it('renders the text in an h5, escaped', () => {
      expect(service.subheading('Source match 1830')).toBe(
        '<h5>Source match 1830</h5>',
      );
    });

    it('escapes markup in the subheading text', () => {
      expect(service.subheading('a & <b>')).toBe('<h5>a &amp; &lt;b&gt;</h5>');
    });
  });

  describe('highlight', () => {
    it('renders a highlighted row with the mismatch class', () => {
      const html = service.table(
        ['Player', 'Flag'],
        [service.highlight(['Betong Bengt', 'MISMATCH'])],
      );

      expect(html).toContain(
        '<tr class="mismatch"><td>Betong Bengt</td><td>MISMATCH</td></tr>',
      );
    });

    it('renders a plain array row without any class', () => {
      const html = service.table(['Player', 'Flag'], [['Betong Bengt', '—']]);

      expect(html).toContain('<tr><td>Betong Bengt</td><td>—</td></tr>');
      expect(html).not.toContain('class="mismatch"');
    });

    it('escapes cells inside a highlighted row like any other row', () => {
      const html = service.table(
        ['Player'],
        [service.highlight(['<script>&"'])],
      );

      expect(html).toContain(
        '<tr class="mismatch"><td>&lt;script&gt;&amp;&quot;</td></tr>',
      );
    });

    it('marks only the cell indices named as differing', () => {
      const html = service.table(
        ['Row', 'MA', 'ST'],
        [service.highlight(['Player', '7', '3'], [1])],
      );

      expect(html).toContain(
        '<tr class="mismatch"><td>Player</td>' +
          '<td class="mismatch-cell">7</td><td>3</td></tr>',
      );
    });

    it('marks several differing cells in one row', () => {
      const html = service.table(
        ['Action type', 'Recorded', 'Expected'],
        [service.highlight(['touchdown', '5', '3'], [1, 2])],
      );

      expect(html).toContain(
        '<tr class="mismatch"><td>touchdown</td>' +
          '<td class="mismatch-cell">5</td>' +
          '<td class="mismatch-cell">3</td></tr>',
      );
    });

    it('marks no cell at all when no differing indices are given', () => {
      const html = service.table(
        ['Row', 'MA'],
        [service.highlight(['Position baseline', 'missing'])],
      );

      expect(html).toContain('<tr class="mismatch">');
      expect(html).not.toContain('mismatch-cell');
    });

    it('marks no cell when an empty differing-index list is given', () => {
      const html = service.table(
        ['Row', 'MA'],
        [service.highlight(['Position baseline', 'missing'], [])],
      );

      expect(html).not.toContain('mismatch-cell');
    });

    it('escapes a marked cell like any other cell', () => {
      const html = service.table(
        ['Row', 'Note'],
        [service.highlight(['Player', '<b>&'], [1])],
      );

      expect(html).toContain('<td class="mismatch-cell">&lt;b&gt;&amp;</td>');
    });

    it('returns a row without a differingCells key when no indices are given', () => {
      expect(service.highlight(['Player'])).toStrictEqual({
        cells: ['Player'],
        highlight: true,
      });
    });

    it('returns a row carrying the given differing indices', () => {
      expect(service.highlight(['Player', '7'], [1])).toStrictEqual({
        cells: ['Player', '7'],
        highlight: true,
        differingCells: [1],
      });
    });
  });
});
