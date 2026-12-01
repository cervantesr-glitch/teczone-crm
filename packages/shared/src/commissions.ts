import { z } from 'zod';
import { todayMx } from './dates';

// Cobranza y comisiones de cotizaciones facturadas.
// IMPORTANTE: la política de comisiones de ventas está PENDIENTE DE DEFINIR. Mientras tanto el
// cálculo es provisional: un % configurable (general, con excepción por vendedor) sobre el
// subtotal sin IVA en MXN de la versión vigente, con el % vigente al momento de consultar.

export interface CommissionSettings {
  // % general de comisión sobre el subtotal sin IVA.
  defaultPct: number;
}

export const DEFAULT_COMMISSION_SETTINGS: CommissionSettings = { defaultPct: 0 };

const pct = z
  .number({ invalid_type_error: 'Escribe un porcentaje' })
  .min(0, 'El porcentaje no puede ser negativo')
  .max(100, 'El porcentaje no puede pasar de 100');

export const commissionSettingsSchema = z.object({ defaultPct: pct });

// null: el vendedor usa el % general.
export const sellerCommissionSchema = z.object({ commissionPct: pct.nullable() });

// Fecha de pago (solo día, AAAA-MM-DD); no puede ser futura.
export const registerPaymentSchema = z.object({
  paidAt: z
    .string({ required_error: 'Indica la fecha de pago' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indica la fecha de pago')
    .refine((v) => !Number.isNaN(dayOnly(v).getTime()) && dayOnly(v).toISOString().startsWith(v), 'Fecha de pago inválida')
    .refine((v) => dayOnly(v) <= todayMx(), 'La fecha de pago no puede ser futura'),
});

// "AAAA-MM-DD" como fecha de solo día (medianoche UTC).
export const dayOnly = (v: string) => new Date(`${v}T00:00:00.000Z`);

export const commissionListQuerySchema = z.object({
  // pendiente: facturadas sin pago; pagada: con fecha de pago.
  status: z.enum(['pendiente', 'pagada', 'todas']).default('todas'),
  ownerId: z.string().uuid().optional(),
  // Periodo por fecha de pago (AAAA-MM-DD, inclusivo).
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type CommissionSettingsInput = z.infer<typeof commissionSettingsSchema>;
export type SellerCommissionInput = z.infer<typeof sellerCommissionSchema>;
export type RegisterPaymentInput = z.infer<typeof registerPaymentSchema>;
export type CommissionListQuery = z.infer<typeof commissionListQuerySchema>;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// % que aplica a un vendedor: el suyo o, si no tiene, el general.
export const effectiveCommissionPct = (sellerPct: number | null | undefined, settings: CommissionSettings) =>
  sellerPct ?? settings.defaultPct;

// Base de comisión: subtotal sin IVA en MXN (las de USD con el TC guardado en la versión).
export const commissionBaseMxn = (subtotal: number, currency: 'MXN' | 'USD', exchangeRate: number) =>
  round2(currency === 'USD' ? subtotal * exchangeRate : subtotal);

export const computeCommission = (baseMxn: number, pctValue: number) => round2((baseMxn * pctValue) / 100);

// Ciclo de generación de ingreso: días naturales desde que se elaboró la cotización (día en
// Ciudad de México) hasta la fecha de pago.
export function incomeCycleDays(createdAt: Date, paidAt: Date) {
  const start = todayMx(createdAt);
  const end = new Date(`${paidAt.toISOString().slice(0, 10)}T00:00:00.000Z`);
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}
