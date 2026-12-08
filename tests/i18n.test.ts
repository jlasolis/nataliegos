import { describe, it, expect } from 'vitest';
import es from '../src/i18n/es.json';
import en from '../src/i18n/en.json';
import { LOCALES, t } from '../src/i18n';

describe('i18n', () => {
  it('es y en tienen exactamente las mismas claves', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });

  it('ninguna traducción está vacía', () => {
    for (const locale of LOCALES) {
      for (const key of Object.keys(es) as (keyof typeof es)[]) {
        expect(t(locale, key).trim().length).toBeGreaterThan(0);
      }
    }
  });
});
