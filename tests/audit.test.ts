// Regression checks for the audit fixes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWorld } from './helpers.ts';
import { distFmt, mmss, windFmt } from '../src/ui/dom.ts';
import { makeDay } from '../src/game/day.ts';
import { newSave, writeSave } from '../src/game/save.ts';
import { Tracks } from '../src/render/tracks.ts';

afterEach(() => { vi.unstubAllGlobals(); });

describe('formatting', () => {
  it('never prints sixty seconds', () => {
    expect(mmss(59.996)).toBe('1:00.00');
    expect(mmss(61.5)).toBe('1:01.50');
  });
  it('follows the chosen units', () => {
    expect(distFmt(100, 'metric')).toBe('100 m');
    expect(distFmt(100, 'imperial')).toBe('328 ft');
    expect(windFmt(10, 'metric')).toBe('36 km/h');
    expect(windFmt(10, 'imperial')).toBe('22 mph');
  });
});

describe('calendar', () => {
  it('storms the Sunday before a Monday powder day', () => {
    let seen = 0;
    for (let seed = 1; seed < 400 && seen < 5; seed++) {
      for (let day = 8; day <= 35; day += 7) {
        if (!makeDay(seed, day).powderDay) continue;
        const before = makeDay(seed, day - 1);
        if (before.powderDay) continue;
        expect(before.kind).toBe('storm');
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('world', () => {
  it('finds a trail from beyond its indexed margin', () => {
    const w = loadWorld(), t = w.trail('woodsmoke'), p = t.at(t.len / 2, 250);
    const hit = w.nearestOn(t, p.x, p.z, 400);
    expect(hit).not.toBeNull();
    expect(hit!.dist).toBeLessThan(400);
  });
});

describe('save', () => {
  it('keeps a good backup when the main save is corrupt', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
    const good = JSON.stringify(newSave());
    store.set('coldsmoke.save.bak', good);
    store.set('coldsmoke.save', '{broken');
    expect(writeSave(newSave())).toBe(true);
    expect(store.get('coldsmoke.save.bak')).toBe(good);
  });
});

describe('snow tracks', () => {
  it('keeps each rider on their own ribbon', () => {
    const T = new Tracks(16) as any, a = {}, b = {};
    const lay = (id: object, x: number, z: number) => T.lay(id, true, x, z, 0, 0, 0, 0.05, 0.5);
    lay(a, 100, 100); lay(b, 200, 100);
    lay(a, 100, 101); lay(b, 200, 101);
    expect(T.prev[2]).toBe(0);
    expect(T.prev[3]).toBe(1);
  });
});
