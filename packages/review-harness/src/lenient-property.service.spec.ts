import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { LenientPropertyService } from './lenient-property.service';

describe('LenientPropertyService', () => {
  let service: LenientPropertyService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [LenientPropertyService],
    }).compile();
    service = moduleRef.get(LenientPropertyService);
  });

  it('reads a field of an object, whatever its type', () => {
    expect(service.property({ a: { b: 1 } }, 'a')).toEqual({ b: 1 });
    expect(service.property({ a: null }, 'a')).toBeNull();
  });

  it('reads a missing key as undefined', () => {
    expect(service.property({ a: 1 }, 'b')).toBeUndefined();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'text'],
    ['a number', 3],
    ['a boolean', true],
  ])('reads any key of %s as undefined, without throwing', (_label, value) => {
    expect(service.property(value, 'a')).toBeUndefined();
  });

  it('reads inherited keys as any object, since only the value type is checked', () => {
    expect(service.property({}, 'constructor')).toBe(Object);
    expect(service.property({}, '__proto__')).toBe(Object.prototype);
  });

  it('reads an array by index key, as any object', () => {
    expect(service.property(['first'], '0')).toBe('first');
  });
});
