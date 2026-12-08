import { describe, it, expect } from 'vitest';
import { COUNTRY_CODES, countryOptions } from '../src/lib/countries';

describe('selector de país', () => {
  it('tiene los 249 códigos ISO 3166-1 alfa-2, sin repetidos y en el formato correcto', () => {
    expect(COUNTRY_CODES).toHaveLength(249); // nº de códigos oficialmente asignados (ISO 3166-1)
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    for (const c of COUNTRY_CODES) expect(c).toMatch(/^[A-Z]{2}$/);
  });

  it.each(['es', 'en'])('cada código tiene nombre legible en %s (nadie ve un código)', (locale) => {
    const names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
    for (const o of countryOptions(locale)) {
      expect(names.of(o.code), o.code).toBeTruthy();
      expect(o.name).not.toBe(o.code);
    }
  });

  it('España va primero y el resto por orden alfabético del idioma', () => {
    const es = countryOptions('es');
    expect(es[0]).toEqual({ code: 'ES', name: 'España' });
    expect(es).toHaveLength(249);
    expect(es.filter((o) => o.code === 'ES')).toHaveLength(1);
    const rest = es.slice(1).map((o) => o.name);
    expect(rest).toEqual([...rest].sort(new Intl.Collator('es').compare));

    const en = countryOptions('en');
    expect(en[0]).toEqual({ code: 'ES', name: 'Spain' });
    const restEn = en.slice(1).map((o) => o.name);
    expect(restEn).toEqual([...restEn].sort(new Intl.Collator('en').compare));
  });

  it('incluye los países habituales', () => {
    const codes = countryOptions('es').map((o) => o.code);
    for (const c of ['PT', 'FR', 'GB', 'US', 'MX', 'AR', 'CO', 'DE', 'IT']) expect(codes).toContain(c);
  });
});
