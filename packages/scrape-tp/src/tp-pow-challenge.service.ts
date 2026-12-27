import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

/** A proof-of-work challenge TP's API attaches to a 403 response. */
export interface TpPowChallenge {
  nonce: string;
  /** Unix seconds after which the challenge is no longer accepted. */
  expires: number;
  /** Number of leading zero hex digits the proof's hash must start with. */
  difficulty: number;
  proofTtlMinutes: number;
  signature: string;
}

/** Name of the cookie the solved proof is sent back in. */
export const TP_POW_COOKIE = 'tp-pow';

/** Header marking a request as a retry after solving a challenge. */
export const TP_POW_RETRY_HEADER = 'x-tp-pow-retry';

/** Response header carrying the challenge. */
export const TP_POW_CHALLENGE_HEADER = 'x-tp-pow-challenge';

/**
 * TP's frontend refuses any challenge harder than this, and so do we: a
 * harder one would take a client minutes of CPU time.
 */
const MAX_DIFFICULTY = 6;

/** How many counters are tried before the search yields to the event loop. */
const BATCH_SIZE = 4096;

/** The challenge header's version prefix once decoded. */
const VERSION_PREFIX = 'v1.';

/** Base64 alphabet the header's characters are a substitution of. */
const STANDARD_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The header's own alphabet: the standard one, rotated by three places. */
const SCRAMBLED_ALPHABET =
  'defghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabc';

/** Key stream the decoded header bytes are XORed with, as in TP's frontend. */
const XOR_KEY = [
  58, 113, 196, 31, 139, 226, 71, 13, 153, 92, 166, 48, 219, 110, 241, 37, 123,
  24, 206, 67, 176, 90, 132, 47, 247, 12, 105, 211, 61, 161, 86, 232,
];

/**
 * Reads and solves the proof-of-work challenge TP's API answers with on a
 * 403, the way TP's own frontend does: the page's JavaScript decodes the
 * `X-TP-PoW-Challenge` header, searches for a counter whose hash meets the
 * difficulty, stores the result in a `tp-pow` cookie and repeats the request.
 * TP's operators have been asked and had no objections to clients solving it.
 */
@Injectable()
export class TpPowChallengeService {
  /**
   * Decodes the challenge header, or returns `undefined` when the value is not
   * a challenge this service understands (including one whose difficulty is
   * out of range, which it would refuse to solve).
   */
  parse(header: string | null): TpPowChallenge | undefined {
    if (!header) {
      return undefined;
    }
    const text = this.decodeHeader(header);
    if (!text?.startsWith(VERSION_PREFIX)) {
      return undefined;
    }
    const parts = text.slice(VERSION_PREFIX.length).split('.');
    if (parts.length !== 5) {
      return undefined;
    }
    const [nonce, expires, difficulty, proofTtlMinutes, signature] = parts;
    if (nonce === undefined || signature === undefined) {
      return undefined;
    }
    const challenge: TpPowChallenge = {
      nonce,
      expires: Number(expires),
      difficulty: Number(difficulty),
      proofTtlMinutes: Number(proofTtlMinutes),
      signature,
    };
    const valid =
      nonce !== '' &&
      signature !== '' &&
      Number.isFinite(challenge.expires) &&
      Number.isInteger(challenge.difficulty) &&
      challenge.difficulty >= 1 &&
      challenge.difficulty <= MAX_DIFFICULTY;
    return valid ? challenge : undefined;
  }

  /**
   * Finds the counter that solves the challenge and returns the `tp-pow`
   * cookie value to send back: `nonce.expires.difficulty.counter.signature`,
   * or `undefined` when the challenge expires before a proof is found (TP
   * would no longer accept it, and the request gate is held meanwhile).
   * Counters are tried in order; the search yields to the event loop every
   * {@link BATCH_SIZE} attempts so a hard challenge never stalls the process.
   */
  async solve(challenge: TpPowChallenge): Promise<string | undefined> {
    const prefix = '0'.repeat(challenge.difficulty);
    for (let counter = 0; ; counter++) {
      if (counter % BATCH_SIZE === 0 && this.isExpired(challenge)) {
        return undefined;
      }
      const hex = counter.toString(16);
      const hash = createHash('sha256')
        .update(challenge.nonce + hex)
        .digest('hex');
      if (hash.startsWith(prefix)) {
        return [
          challenge.nonce,
          challenge.expires,
          challenge.difficulty,
          hex,
          challenge.signature,
        ].join('.');
      }
      if ((counter + 1) % BATCH_SIZE === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
  }

  private isExpired(challenge: TpPowChallenge): boolean {
    return Date.now() / 1000 >= challenge.expires;
  }

  /**
   * Header value → decoded text: undo the alphabet rotation on the reversed
   * string, base64-decode, undo the byte interleaving, then XOR with the key.
   */
  private decodeHeader(header: string): string | undefined {
    let base64 = '';
    for (const char of Array.from(header).reverse()) {
      if (char === '=') {
        base64 += '=';
        continue;
      }
      const index = SCRAMBLED_ALPHABET.indexOf(char);
      if (index < 0) {
        return undefined;
      }
      base64 += STANDARD_ALPHABET.charAt(index);
    }
    const interleaved = [...Buffer.from(base64, 'base64')];
    const bytes = [
      ...interleaved.filter((_, i) => i % 2 === 0),
      ...interleaved.filter((_, i) => i % 2 === 1),
    ];
    return bytes
      .map((byte, i) =>
        String.fromCharCode(byte ^ this.keyByte(i) ^ ((93 * i) & 255)),
      )
      .join('');
  }

  /** The key byte for one position; the key repeats over the whole text. */
  private keyByte(position: number): number {
    const byte = XOR_KEY[position % XOR_KEY.length];
    if (byte === undefined) {
      throw new Error('The XOR key is empty.');
    }
    return byte;
  }
}
