import type { Role } from '@teczone/shared';
import type { AuthUser } from '../auth/types';

// Matriz de acceso a cuentas y oportunidades (propuesta, BRD v1.1 D11).
export const ACCOUNT_READ_ROLES: Role[] = [
  'ADMIN',
  'DIRECCION',
  'GERENTE_COMERCIAL',
  'SUPERVISOR',
  'EJECUTIVO_PYME',
  'EJECUTIVO_TECH',
  'PREVENTA',
  'CUSTOMER_SUCCESS',
];
export const ACCOUNT_WRITE_ROLES: Role[] = [
  'ADMIN',
  'GERENTE_COMERCIAL',
  'SUPERVISOR',
  'EJECUTIVO_PYME',
  'EJECUTIVO_TECH',
  'CUSTOMER_SUCCESS',
];
export const OPPORTUNITY_READ_ROLES: Role[] = [
  'ADMIN',
  'DIRECCION',
  'GERENTE_COMERCIAL',
  'SUPERVISOR',
  'EJECUTIVO_PYME',
  'EJECUTIVO_TECH',
  'PREVENTA',
];
export const OPPORTUNITY_WRITE_ROLES: Role[] = ['ADMIN', 'GERENTE_COMERCIAL', 'SUPERVISOR', 'EJECUTIVO_PYME', 'EJECUTIVO_TECH'];
// Ven todas las oportunidades; los ejecutivos solo las propias.
export const OPPORTUNITY_FULL_ROLES: Role[] = ['ADMIN', 'DIRECCION', 'GERENTE_COMERCIAL', 'SUPERVISOR', 'PREVENTA'];

export const hasAnyRole = (user: AuthUser, roles: readonly Role[]) => user.roles.some((r) => roles.includes(r));

// Cotizaciones (entrega 2): mismas reglas de visibilidad que la oportunidad.
export const QUOTE_READ_ROLES = OPPORTUNITY_READ_ROLES;
export const QUOTE_WRITE_ROLES = OPPORTUNITY_WRITE_ROLES;
export const QUOTE_FULL_ROLES = OPPORTUNITY_FULL_ROLES;
// Autorizan cotizaciones con margen bajo el mínimo y editan las de cualquier ejecutivo (FR-05).
export const QUOTE_APPROVER_ROLES: Role[] = ['ADMIN', 'GERENTE_COMERCIAL', 'SUPERVISOR'];
// Cambian los parámetros de cotización (NFR-08).
export const QUOTE_SETTINGS_ROLES: Role[] = ['ADMIN', 'GERENTE_COMERCIAL'];
export const PRODUCT_READ_ROLES: Role[] = [...OPPORTUNITY_READ_ROLES, 'COMPRAS_OPERACIONES'];
export const PRODUCT_WRITE_ROLES: Role[] = ['ADMIN', 'GERENTE_COMERCIAL', 'COMPRAS_OPERACIONES'];

// Catálogo de empresas emisoras: lo administra la gerencia, que también asigna la empresa por
// omisión de cada vendedor; gerencia y supervisión eligen con qué empresa cotizar y los
// ejecutivos usan la asignada.
export const COMPANY_MANAGE_ROLES: Role[] = ['ADMIN', 'GERENTE_COMERCIAL'];
export const COMPANY_PICK_ROLES: Role[] = ['ADMIN', 'GERENTE_COMERCIAL', 'SUPERVISOR'];

// Cobranza y comisiones: los ejecutivos ven solo lo propio; gerencia, supervisión y dirección
// ven todo. Registrar el pago es de gerencia y supervisión; el % de comisión lo fija la gerencia.
export const COMMISSION_READ_ROLES: Role[] = ['ADMIN', 'DIRECCION', 'GERENTE_COMERCIAL', 'SUPERVISOR', 'EJECUTIVO_PYME', 'EJECUTIVO_TECH'];
export const COMMISSION_FULL_ROLES: Role[] = ['ADMIN', 'DIRECCION', 'GERENTE_COMERCIAL', 'SUPERVISOR'];
export const PAYMENT_REGISTER_ROLES: Role[] = QUOTE_APPROVER_ROLES;
export const COMMISSION_SETTINGS_ROLES: Role[] = QUOTE_SETTINGS_ROLES;

// Tablero de productividad (FR-16): los ejecutivos ven solo sus indicadores; gerencia, supervisión y
// dirección ven a todo el equipo. La meta mensual de cada vendedor la fija la gerencia.
export const PRODUCTIVITY_READ_ROLES: Role[] = COMMISSION_READ_ROLES;
export const PRODUCTIVITY_FULL_ROLES: Role[] = COMMISSION_FULL_ROLES;
export const SALES_TARGET_ROLES: Role[] = QUOTE_SETTINGS_ROLES;
