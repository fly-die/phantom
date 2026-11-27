import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings, Settings } from './settings';

describe('parseSettings', () => {
  it('falls back to the default for missing or broken data', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"theme":"sepia"}')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps a chosen theme', () => {
    expect(parseSettings('{"theme":"dark"}').theme).toBe('dark');
  });
});

describe('Settings', () => {
  it('tells listeners about updates', () => {
    const settings = new Settings();
    let calls = 0;
    settings.subscribe(() => calls++);
    settings.update({ theme: 'light' });
    expect(calls).toBe(1);
    expect(settings.value.theme).toBe('light');
  });
});
