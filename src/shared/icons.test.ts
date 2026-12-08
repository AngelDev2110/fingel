import { describe, expect, it } from 'vitest';
import { CONTAINER_ICON_GROUPS, CONTAINER_ICON_OPTIONS, resolveContainerIconKey } from './icons';

describe('container icon resolver', () => {
  it('returns valid icon keys unchanged', () => {
    for (const opt of CONTAINER_ICON_OPTIONS) {
      expect(resolveContainerIconKey(opt.key)).toBe(opt.key);
    }
  });

  it('migrates legacy v0.1 emoji icons cleanly to SVG keys', () => {
    expect(resolveContainerIconKey('📦')).toBe('box');
    expect(resolveContainerIconKey('🔌')).toBe('cable');
    expect(resolveContainerIconKey('🛏️')).toBe('bed');
    expect(resolveContainerIconKey('🧰')).toBe('briefcase');
    expect(resolveContainerIconKey('🔧')).toBe('wrench');
    expect(resolveContainerIconKey('💻')).toBe('cpu');
  });

  it('falls back to box on empty or unknown values', () => {
    expect(resolveContainerIconKey('')).toBe('box');
    expect(resolveContainerIconKey(null)).toBe('box');
    expect(resolveContainerIconKey('unknown-key')).toBe('box');
  });

  it('has unique icon keys and valid group assignments', () => {
    const keys = CONTAINER_ICON_OPTIONS.map((o) => o.key);
    expect(new Set(keys).size).toBe(keys.length);
    const validGroups = new Set(CONTAINER_ICON_GROUPS.map((g) => g.id));
    for (const opt of CONTAINER_ICON_OPTIONS) {
      expect(validGroups.has(opt.group)).toBe(true);
      expect(opt.label.trim().length).toBeGreaterThan(0);
    }
  });
});
