import { isTransientInfrastructureError } from './infrastructure-errors';

describe('isTransientInfrastructureError (DEC-015)', () => {
  it.each([
    ['statement timeout / query cancelled', Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })],
    ['lock timeout', Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' })],
    ['pool exhausted', new Error('timeout exceeded when trying to connect')],
    ['too many connections', Object.assign(new Error('sorry, too many clients already'), { code: '53300' })],
  ])('treats %s as transient (503)', (_label, err) => {
    expect(isTransientInfrastructureError(err)).toBe(true);
  });

  it.each([
    ['exclusion violation', Object.assign(new Error('conflicting key value'), { code: '23P01' })],
    ['programming error', new TypeError('x is undefined')],
    ['non-error value', 'boom'],
  ])('does not treat %s as transient', (_label, err) => {
    expect(isTransientInfrastructureError(err)).toBe(false);
  });
});
