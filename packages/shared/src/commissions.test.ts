import { describe, expect, it } from 'vitest';
import {
  commissionBaseMxn,
  computeCommission,
  effectiveCommissionPct,
  incomeCycleDays,
  registerPaymentSchema,
} from './commissions';

describe('comisiones (cálculo provisional)', () => {
  it('usa el % del vendedor o, si no tiene, el general', () => {
    expect(effectiveCommissionPct(null, { defaultPct: 3 })).toBe(3);
    expect(effectiveCommissionPct(0, { defaultPct: 3 })).toBe(0);
    expect(effectiveCommissionPct(5, { defaultPct: 3 })).toBe(5);
  });

  it('toma el subtotal sin IVA en MXN como base', () => {
    expect(commissionBaseMxn(1000, 'MXN', 18)).toBe(1000);
    expect(commissionBaseMxn(100.5, 'USD', 18.25)).toBe(1834.13);
    expect(computeCommission(1834.13, 2.5)).toBe(45.85);
  });
});

describe('incomeCycleDays', () => {
  it('cuenta días naturales desde el día de elaboración en Ciudad de México', () => {
    // 1 de noviembre 23:30 en CDMX (2 de noviembre 05:30 UTC) → pagada el 11 de noviembre.
    expect(incomeCycleDays(new Date('2026-11-02T05:30:00Z'), new Date('2026-11-11T00:00:00Z'))).toBe(10);
    expect(incomeCycleDays(new Date('2026-11-11T18:00:00Z'), new Date('2026-11-11T00:00:00Z'))).toBe(0);
  });
});

describe('registerPaymentSchema', () => {
  it('acepta AAAA-MM-DD y rechaza fechas futuras o inválidas', () => {
    expect(registerPaymentSchema.safeParse({ paidAt: '2026-01-15' }).success).toBe(true);
    expect(registerPaymentSchema.safeParse({ paidAt: '2999-01-01' }).success).toBe(false);
    expect(registerPaymentSchema.safeParse({ paidAt: '2026-02-31' }).success).toBe(false);
    expect(registerPaymentSchema.safeParse({ paidAt: '15/01/2026' }).success).toBe(false);
  });
});
