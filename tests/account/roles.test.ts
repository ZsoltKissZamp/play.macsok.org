import { describe, expect, it } from 'vitest';
import { withoutBar, withoutManager } from '../../shared/account/roles';
import { aUser } from '../helpers/docs';

describe('a right taken at one location', () => {
  it('the bar: the others stay; with none left a plain user', () => {
    const u = aUser('a', { role: 'bar', barOf: ['l1', 'l2'], managerOf: ['l1'] });
    expect(withoutBar(u, 'l1')).toEqual({ ...u, barOf: ['l2'] });
    expect(withoutBar(withoutBar(u, 'l1'), 'l2')).toEqual({ ...u, role: 'user', barOf: undefined });
  });

  it('the bar: who is an admin by now stays one, and who does not work there is left alone', () => {
    const admin = aUser('a', { role: 'admin' });
    const bar = aUser('b', { role: 'bar', barOf: ['l2'] });
    expect(withoutBar(admin, 'l1')).toBe(admin);
    expect(withoutBar(bar, 'l1')).toBe(bar);
  });

  it('the local admin: the others stay; the bar is a right of its own', () => {
    const u = aUser('a', { role: 'bar', barOf: ['l1'], managerOf: ['l1', 'l2'] });
    expect(withoutManager(u, 'l1')).toEqual({ ...u, managerOf: ['l2'] });
    expect(withoutManager(withoutManager(u, 'l1'), 'l2')).toEqual({ ...u, managerOf: undefined });
    expect(withoutManager(u, 'l9')).toBe(u);
  });
});
