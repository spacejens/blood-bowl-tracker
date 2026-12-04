import { createHash } from 'node:crypto';

import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpPowChallengeService } from './tp-pow-challenge.service';

const XOR_KEY = [
  58, 113, 196, 31, 139, 226, 71, 13, 153, 92, 166, 48, 219, 110, 241, 37, 123,
  24, 206, 67, 176, 90, 132, 47, 247, 12, 105, 211, 61, 161, 86, 232,
];
const STANDARD =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const SCRAMBLED =
  'defghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabc';

/** Encodes `text` the way TP's server does, i.e. the inverse of the decoder. */
function encodeHeader(text: string): string {
  const xored = [...text].map(
    (c, i) => c.charCodeAt(0) ^ XOR_KEY[i % XOR_KEY.length] ^ ((93 * i) & 255),
  );
  const half = Math.floor((xored.length + 1) / 2);
  const interleaved: number[] = [];
  for (let i = 0; i < half; i++) {
    interleaved.push(xored[i]);
    if (half + i < xored.length) {
      interleaved.push(xored[half + i]);
    }
  }
  const base64 = Buffer.from(interleaved).toString('base64');
  return [...base64]
    .map((c) => (c === '=' ? c : SCRAMBLED[STANDARD.indexOf(c)]))
    .reverse()
    .join('');
}

describe('TpPowChallengeService', () => {
  let service: TpPowChallengeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpPowChallengeService],
    }).compile();
    service = moduleRef.get(TpPowChallengeService);
  });

  describe('parse', () => {
    it.each([
      'v1.abcdef0123456789.1796380309.4.10.deadbeef',
      'v1.abc.1796380309.4.10.sig',
      'v1.abcdefghij.1796380309.1.45.s',
    ])('decodes %s', (text) => {
      const [, nonce, expires, difficulty, ttl, signature] = text.split('.');
      expect(service.parse(encodeHeader(text))).toEqual({
        nonce,
        expires: Number(expires),
        difficulty: Number(difficulty),
        proofTtlMinutes: Number(ttl),
        signature,
      });
    });

    it.each([
      ['a missing header', null],
      ['an empty header', ''],
      ['a character outside the alphabet', '!!!!'],
      ['text that is not a challenge', encodeHeader('hello world')],
      ['an unknown version', encodeHeader('v2.a.1796380309.4.10.s')],
      ['too few parts', encodeHeader('v1.a.1796380309.4.s')],
      ['an empty nonce', encodeHeader('v1..1796380309.4.10.s')],
      ['an empty signature', encodeHeader('v1.a.1796380309.4.10.')],
      ['a non-numeric expiry', encodeHeader('v1.a.soon.4.10.s')],
      ['a non-numeric difficulty', encodeHeader('v1.a.1796380309.x.10.s')],
      ['a difficulty of zero', encodeHeader('v1.a.1796380309.0.10.s')],
      [
        'a difficulty above the maximum',
        encodeHeader('v1.a.1796380309.7.10.s'),
      ],
    ])('rejects %s', (_name, header) => {
      expect(service.parse(header)).toBeUndefined();
    });
  });

  describe('solve', () => {
    it('returns a cookie value whose counter makes the hash start with the required zeros', () => {
      const proof = service.solve({
        nonce: 'c060004a4d3b0d7a',
        expires: 1796380309,
        difficulty: 3,
        proofTtlMinutes: 10,
        signature: 'sig',
      });

      const [nonce, expires, difficulty, counter, signature] = proof.split('.');
      expect([nonce, expires, difficulty, signature]).toEqual([
        'c060004a4d3b0d7a',
        '1796380309',
        '3',
        'sig',
      ]);
      expect(
        createHash('sha256')
          .update(nonce + counter)
          .digest('hex'),
      ).toMatch(/^000/);
    });

    it('finds the first counter that qualifies, counting in hex from 0', () => {
      let expected = '';
      for (let i = 0; expected === ''; i++) {
        const hex = i.toString(16);
        if (createHash('sha256').update(`n${hex}`).digest('hex')[0] === '0') {
          expected = hex;
        }
      }

      expect(
        service.solve({
          nonce: 'n',
          expires: 1,
          difficulty: 1,
          proofTtlMinutes: 10,
          signature: 's',
        }),
      ).toBe(`n.1.1.${expected}.s`);
    });
  });
});
