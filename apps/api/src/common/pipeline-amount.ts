import { commissionBaseMxn, pipelineAmount } from '@teczone/shared';
import type { Prisma } from '@teczone/db';

// Cotizaciones de una oportunidad con su versión enviada más reciente, para el monto del pipeline (FR-16).
export const pipelineQuotesSelect = {
  where: { deletedAt: null },
  orderBy: { updatedAt: 'desc' },
  select: {
    updatedAt: true,
    status: true,
    versions: {
      where: { issuedAt: { not: null } },
      orderBy: { issuedAt: 'desc' },
      take: 1,
      select: { issuedAt: true, currency: true, exchangeRate: true, subtotal: true },
    },
  },
} satisfies Prisma.Opportunity$quotesArgs;

type PipelineQuote = Prisma.QuoteGetPayload<{ select: (typeof pipelineQuotesSelect)['select'] }>;

// Monto en MXN de una oportunidad abierta: subtotal de su última cotización enviada (con el tipo de
// cambio de esa versión) o, si no tiene, su monto estimado (con el tipo de cambio configurado).
export function opportunityPipelineAmount(
  opp: { amount: Prisma.Decimal | null; currency: 'MXN' | 'USD' | null; quotes: PipelineQuote[] },
  usdExchangeRate: number,
) {
  const estimated = opp.amount === null ? 0 : Number(opp.amount) * (opp.currency === 'USD' ? usdExchangeRate : 1);
  return pipelineAmount(
    estimated,
    opp.quotes.flatMap((q) =>
      q.versions.map((v) => ({
        quoteStatus: q.status,
        issuedAt: v.issuedAt!,
        subtotalMxn: commissionBaseMxn(Number(v.subtotal), v.currency, Number(v.exchangeRate)),
      })),
    ),
  );
}
