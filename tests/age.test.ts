import { describe, it, expect } from 'vitest';
import { canRegister, minimumAge, DEFAULT_MIN_AGE } from '../src/lib/age';

describe('edad mínima de registro', () => {
  it('España exige 14 años', () => {
    expect(minimumAge('ES')).toBe(14);
    expect(minimumAge('es')).toBe(14);
  });

  it('un usuario que declara menos de la edad mínima no puede registrarse', () => {
    expect(canRegister(13, 'ES')).toBe(false);
    expect(canRegister(14, 'ES')).toBe(true);
    expect(canRegister(40, 'ES')).toBe(true);
  });

  it('un país sin entrada aplica el valor por defecto prudente', () => {
    expect(minimumAge('XX')).toBe(DEFAULT_MIN_AGE);
    expect(canRegister(15, 'XX')).toBe(false);
  });

  it('rechaza edades no válidas', () => {
    expect(canRegister(Number.NaN, 'ES')).toBe(false);
    expect(canRegister(14.5, 'ES')).toBe(false);
  });
});
