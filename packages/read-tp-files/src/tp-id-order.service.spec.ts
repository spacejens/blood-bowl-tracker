import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpIdOrderService } from './tp-id-order.service';

describe('TpIdOrderService', () => {
  let order: TpIdOrderService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpIdOrderService],
    }).compile();
    order = moduleRef.get(TpIdOrderService);
  });

  it('orders numeric ids numerically, not by text', () => {
    expect(['900', '1000', '95'].sort((a, b) => order.compare(a, b))).toEqual([
      '95',
      '900',
      '1000',
    ]);
  });

  it('puts every numeric id before every UUID', () => {
    const ids = [
      'bdc37d92-e867-4968-b3aa-ced1ff984414',
      '566088',
      '11106fa7-2679-4ed5-9846-8f8c0902c86e',
      '9',
    ];
    expect(ids.sort((a, b) => order.compare(a, b))).toEqual([
      '9',
      '566088',
      '11106fa7-2679-4ed5-9846-8f8c0902c86e',
      'bdc37d92-e867-4968-b3aa-ced1ff984414',
    ]);
  });

  it('is zero only for equal ids', () => {
    expect(order.compare('42', '42')).toBe(0);
    expect(order.compare('a', 'a')).toBe(0);
    expect(order.compare('a', 'b')).toBeLessThan(0);
    expect(order.compare('b', 'a')).toBeGreaterThan(0);
  });

  it('orders numeric ids beyond float precision by their exact value', () => {
    // Both parse to the same double, 9007199254740992, and the leading zero
    // would put the larger one first by text.
    expect(
      order.compare('09007199254740993', '9007199254740992'),
    ).toBeGreaterThan(0);
    expect(order.compare('9007199254740992', '09007199254740993')).toBeLessThan(
      0,
    );
    // Exactly equal as integers, so the tie is broken by text.
    expect(order.compare('09007199254740993', '9007199254740993')).toBeLessThan(
      0,
    );
  });

  it('breaks a numeric tie between differently written ids by text', () => {
    expect(order.compare('0042', '42')).toBeLessThan(0);
    expect(order.compare('42', '0042')).toBeGreaterThan(0);
  });
});
