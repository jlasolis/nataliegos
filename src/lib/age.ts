// Edad mínima de consentimiento digital por país (spec, módulo Identidad).
// Solo constan en la spec los 14 años de España (LOPDGDD, art. 7). Cada país nuevo se añade
// aquí con su fuente. Para países sin entrada se aplica el valor por defecto del RGPD
// (art. 8.1: 16 años), el más prudente.
export const DEFAULT_MIN_AGE = 16;

const MIN_AGE_BY_COUNTRY: Record<string, number> = {
  ES: 14,
};

export function minimumAge(countryCode: string): number {
  return MIN_AGE_BY_COUNTRY[countryCode.toUpperCase()] ?? DEFAULT_MIN_AGE;
}

/** Un usuario solo puede completar el registro si declara tener al menos la edad mínima del país. */
export function canRegister(declaredAge: number, countryCode: string): boolean {
  return Number.isInteger(declaredAge) && declaredAge >= minimumAge(countryCode);
}
