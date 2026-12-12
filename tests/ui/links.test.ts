import { describe, expect, it } from 'vitest';
import { routeOf, scannedRoute } from '../../src/app/links';

const O = 'https://play.macsok.org';

describe('links', () => {
  it('maps the outside links to routes', () => {
    expect(routeOf('?t=abc')).toBe('/t/abc');
    expect(routeOf('?c=tok')).toBe('/c/tok');
    expect(routeOf('?e=ev1&i=sec')).toBe('/e/ev1?i=sec');
    expect(routeOf('?e=ev1')).toBe('/e/ev1');
    expect(routeOf('?verify=a.b')).toBe('/verify?token=a.b');
    expect(routeOf('?reset=x')).toBe('/reset?token=x');
    expect(routeOf('')).toBeNull();
    expect(routeOf('?t=a/../b')).toBe('/t/a%2F..%2Fb');
  });

  it('a scanned code opens only our own table, event and booking links', () => {
    expect(scannedRoute(`${O}/?t=q1`, O)).toBe('/t/q1');
    expect(scannedRoute(` ${O}/?e=ev1&i=s `, O)).toBe('/e/ev1?i=s');
    expect(scannedRoute(`${O}/?c=tok`, O)).toBe('/c/tok');
    // Not ours: another site, not a link, or a link a QR code should not carry.
    expect(scannedRoute('https://evil.example/?t=q1', O)).toBeNull();
    expect(scannedRoute('http://play.macsok.org/?t=q1', O)).toBeNull();
    expect(scannedRoute('hello', O)).toBeNull();
    expect(scannedRoute('javascript:alert(1)', O)).toBeNull();
    expect(scannedRoute(`${O}/?reset=x`, O)).toBeNull();
    expect(scannedRoute(`${O}/`, O)).toBeNull();
  });
});
