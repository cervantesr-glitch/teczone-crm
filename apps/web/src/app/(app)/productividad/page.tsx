'use client';

import { currentYearMonth, type ProductivityKpis, type ProductivityReport, type SellerProductivity } from '@teczone/shared';
import {
  AlarmClock,
  BadgePercent,
  Flag,
  Hourglass,
  Pencil,
  Scale,
  Target,
  Timer,
  Trophy,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  EmptyState,
  ErrorText,
  Field,
  Input,
  LoadingTable,
  Modal,
  PageHeader,
  Select,
  StatCard,
  Toolbar,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Company } from '@/lib/companies';
import { formatDate } from '@/lib/format';
import { canSeeProductivity } from '@/lib/permissions';
import { useSession } from '@/lib/session';

type Report = ProductivityReport & { monthTargets: Record<string, number | null> };

const errorMessage = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.errors?.map((x) => x.message).join('. ') || e.message : fallback;

// Pesos sin centavos: en el tablero importa la magnitud.
const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const mxn = (n: number | null) => (n === null ? '—' : pesos.format(n));
const pctText = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`);
const daysText = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('es-MX', { maximumFractionDigits: 1 })} día${n === 1 ? '' : 's'}`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function monthName(year: number, month: number) {
  const name = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

// Tablero de productividad por vendedor (FR-16): ventas contra meta, cierre, margen, ciclos,
// pipeline ponderado, oportunidades estancadas, conversión y cobranza.
export default function ProductivityPage() {
  const user = useSession();
  const now = currentYearMonth();
  const [period, setPeriod] = useState(`${now.year}-${String(now.month).padStart(2, '0')}`);
  const [scope, setScope] = useState<'mes' | 'anio'>('mes');
  const [companyId, setCompanyId] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [data, setData] = useState<Report | null>(null);
  const [sellers, setSellers] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SellerProductivity | null>(null);

  const [year, month] = period.split('-').map(Number) as [number, number];

  const load = useCallback(async () => {
    if (!year || !month) return;
    const params = new URLSearchParams({ year: String(year), month: String(month), scope });
    if (companyId) params.set('companyId', companyId);
    if (ownerId) params.set('ownerId', ownerId);
    try {
      const report = await api<Report>(`/productivity?${params}`);
      setData(report);
      if (!ownerId) setSellers(report.sellers.map((s) => s.seller).sort((a, b) => a.name.localeCompare(b.name, 'es')));
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'No se pudieron cargar los indicadores'));
    }
  }, [year, month, scope, companyId, ownerId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api<Company[]>('/companies')
      .then((list) => setCompanies(list.filter((c) => c.active)))
      .catch(() => setCompanies([]));
  }, []);

  if (!canSeeProductivity(user)) return <ErrorText>No tienes acceso al tablero de productividad.</ErrorText>;

  const team = data?.seesTeam && !ownerId;
  const k: ProductivityKpis | undefined = data ? (team ? data.team : data.sellers[0]) : undefined;
  const periodLabel = data
    ? scope === 'anio'
      ? `Acumulado de enero a ${monthName(year, month).toLowerCase()}`
      : monthName(year, month)
    : '';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Productividad comercial"
        description={
          data?.seesTeam
            ? 'Indicadores de cada vendedor y del equipo: ventas contra meta, cierre, margen, ciclos y seguimiento.'
            : 'Tus indicadores: ventas contra meta, cierre, margen, ciclos y seguimiento.'
        }
      />

      <Toolbar>
        <Input
          type="month"
          value={period}
          max={`${now.year}-${String(now.month).padStart(2, '0')}`}
          onChange={(e) => e.target.value && setPeriod(e.target.value)}
          aria-label="Mes"
          className="w-full sm:w-44"
        />
        <Select value={scope} onChange={(e) => setScope(e.target.value as 'mes' | 'anio')} aria-label="Periodo" className="w-full sm:w-auto">
          <option value="mes">Solo el mes</option>
          <option value="anio">Acumulado del año</option>
        </Select>
        {companies.length > 1 && (
          <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} aria-label="Empresa" className="w-full sm:w-auto">
            <option value="">Todas las empresas</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        {data?.seesTeam && (
          <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} aria-label="Vendedor" className="w-full sm:w-auto">
            <option value="">Todo el equipo</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </Toolbar>

      <ErrorText>{error}</ErrorText>
      {!data && !error && <LoadingTable />}

      {data && k && (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              {team ? 'Equipo' : data.sellers[0]?.seller.name} · {periodLabel}
            </h2>
            {companyId && (
              <span className="text-xs text-slate-500">
                Solo cotizaciones de {companies.find((c) => c.id === companyId)?.name} y oportunidades cotizadas con esa empresa.
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Ventas contra meta"
              value={mxn(k.sales.amountMxn)}
              icon={Trophy}
              tone="good"
              hint={<TargetProgress kpis={k} />}
            />
            <StatCard
              label="Tasa de cierre"
              value={pctText(k.closeRate.pct)}
              icon={Target}
              hint={`${plural(k.closeRate.won, 'ganada', 'ganadas')} · ${plural(k.closeRate.lost, 'perdida', 'perdidas')}`}
            />
            <StatCard
              label="Pipeline ponderado"
              value={mxn(k.pipeline.weightedMxn)}
              icon={Wallet}
              hint={`${plural(k.pipeline.openCount, 'abierta', 'abiertas')} por ${mxn(k.pipeline.openMxn)} · ${k.pipeline.quotedCount} con cotización enviada`}
            />
            <StatCard
              label="Oportunidades estancadas"
              value={k.staleCount}
              icon={AlarmClock}
              tone={k.staleCount ? 'alert' : 'good'}
              hint={k.staleCount ? `Sin movimiento en ${data.staleDays} días o más` : 'Todas con movimiento reciente'}
            />
            <StatCard
              label="Margen promedio"
              value={pctText(k.margin.avgPct)}
              icon={BadgePercent}
              tone="neutral"
              hint={`En ${plural(k.margin.quotesSent, 'cotización enviada', 'cotizaciones enviadas')}`}
            />
            <StatCard
              label="Ticket promedio"
              value={mxn(k.avgTicketMxn)}
              icon={Scale}
              tone="neutral"
              hint={`${plural(k.sales.count, 'cotización ganada', 'cotizaciones ganadas')}, sin IVA`}
            />
            <StatCard label="Ciclo de venta" value={daysText(k.salesCycleDays)} icon={Timer} tone="neutral" hint="Del lead a la oportunidad ganada" />
            <StatCard
              label="Ciclo cotización → pago"
              value={daysText(k.quoteToPaymentDays)}
              icon={Hourglass}
              tone="neutral"
              hint="De la elaboración al pago de la factura"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            {team ? (
              <Card title="Avance contra meta" className="lg:col-span-3">
                <TargetBars sellers={data.sellers} />
              </Card>
            ) : (
              <Card title="Oportunidades estancadas" className="lg:col-span-3">
                <StaleList report={data} />
              </Card>
            )}
            <div className="space-y-4 lg:col-span-2">
              <Card title="Conversión">
                <Funnel kpis={k} />
              </Card>
              <Card title="Facturado y cobrado">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-2xl font-semibold tracking-tight tabular-nums">{pctText(k.invoicedPaid.pct)}</span>
                  <span className="text-right text-xs text-slate-500">
                    {mxn(k.invoicedPaid.paidMxn)} cobrado de {mxn(k.invoicedPaid.invoicedMxn)}
                  </span>
                </div>
                <Meter pct={k.invoicedPaid.pct ?? 0} />
                <p className="mt-2 text-xs text-slate-500">
                  {k.invoicedPaid.invoicedCount
                    ? `${plural(k.invoicedPaid.paidCount, 'factura pagada', 'facturas pagadas')} de ${k.invoicedPaid.invoicedCount} facturadas en el periodo, sin IVA.`
                    : 'Sin facturas en el periodo.'}{' '}
                  <Link href="/cobranza" className="text-brand hover:underline">
                    Ver cobranza
                  </Link>
                </p>
              </Card>
            </div>
          </div>

          {team && (
            <>
              <SellerTable report={data} onEdit={setEditing} />
              <Card title="Oportunidades estancadas">
                <StaleList report={data} showOwner />
              </Card>
            </>
          )}

          <p className="text-xs text-slate-500">
            Ventas: cotizaciones ganadas o facturadas cerradas en el periodo, subtotal sin IVA en MXN. Tasa de cierre: oportunidades
            ganadas entre ganadas y perdidas del periodo. Pipeline ponderado: oportunidades abiertas hoy por su probabilidad, con el subtotal sin IVA de su última cotización enviada (o el monto estimado si aún no se envía ninguna).
            {data.canEditTargets ? ' La meta mensual rige desde el mes en que se fija hasta que se cambie.' : ''}
          </p>
        </>
      )}

      {editing && data && (
        <TargetModal
          seller={editing.seller}
          year={year}
          month={month}
          current={data.monthTargets[editing.seller.id] ?? null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function Meter({ pct, done }: { pct: number; done?: boolean }) {
  return (
    <div className="mt-2 h-2 rounded-full bg-slate-100" role="presentation">
      <div
        className={`h-2 rounded-full ${done ? 'bg-emerald-500' : 'bg-brand-500'}`}
        style={{ width: `${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}%` }}
      />
    </div>
  );
}

function TargetProgress({ kpis }: { kpis: ProductivityKpis }) {
  const { targetMxn, attainmentPct } = kpis.sales;
  if (targetMxn === null) return <span>Sin meta definida</span>;
  return (
    <span className="block">
      <span>
        {pctText(attainmentPct)} de {mxn(targetMxn)}
      </span>
      <Meter pct={attainmentPct ?? 0} done={(attainmentPct ?? 0) >= 100} />
    </span>
  );
}

// Una barra por vendedor: avance contra su meta (o ventas, si no tiene meta).
function TargetBars({ sellers }: { sellers: SellerProductivity[] }) {
  if (!sellers.length) return <p className="py-6 text-center text-sm text-slate-500">No hay vendedores con datos en el periodo.</p>;
  const maxSales = Math.max(1, ...sellers.map((s) => s.sales.amountMxn));
  return (
    <ul className="space-y-3">
      {sellers.map((s) => {
        const pct = s.sales.attainmentPct;
        return (
          <li key={s.seller.id} title={`${s.seller.name}: ${mxn(s.sales.amountMxn)}${s.sales.targetMxn !== null ? ` de ${mxn(s.sales.targetMxn)}` : ''}`}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-slate-700">{s.seller.name}</span>
              <span className="shrink-0 tabular-nums">
                <span className="font-medium text-slate-900">{mxn(s.sales.amountMxn)}</span>
                <span className="ml-1.5 text-xs text-slate-500">
                  {s.sales.targetMxn === null ? 'sin meta' : `${pctText(pct)} de ${mxn(s.sales.targetMxn)}`}
                </span>
              </span>
            </div>
            <Meter pct={pct ?? (s.sales.amountMxn / maxSales) * 100} done={(pct ?? 0) >= 100} />
          </li>
        );
      })}
    </ul>
  );
}

function Funnel({ kpis }: { kpis: ProductivityKpis }) {
  const f = kpis.funnel;
  const steps = [
    { label: 'Leads recibidos', value: f.leads, rate: null as number | null },
    { label: 'Convertidos en oportunidad', value: f.opportunities, rate: f.leadToOpportunityPct },
    { label: 'Con cotización', value: f.quoted, rate: f.opportunityToQuotePct },
  ];
  const max = Math.max(1, f.leads);
  return (
    <ul className="space-y-3">
      {steps.map((s) => (
        <li key={s.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="text-slate-700">{s.label}</span>
            <span className="tabular-nums">
              <span className="font-medium text-slate-900">{s.value}</span>
              {s.rate !== null && <span className="ml-1.5 text-xs text-slate-500">{pctText(s.rate)}</span>}
            </span>
          </div>
          <Meter pct={(s.value / max) * 100} />
        </li>
      ))}
    </ul>
  );
}

function StaleList({ report, showOwner }: { report: Report; showOwner?: boolean }) {
  const items = report.staleOpportunities;
  if (!items.length) {
    return <p className="py-6 text-center text-sm text-slate-500">Ninguna oportunidad abierta lleva {report.staleDays} días o más sin movimiento.</p>;
  }
  return (
    <ul className="-my-2 divide-y divide-slate-100">
      {items.slice(0, 10).map((o) => (
        <li key={o.id} className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <Link href={`/oportunidades/${o.id}`} className="block truncate text-sm font-medium hover:text-brand">
              {o.name}
            </Link>
            <div className="truncate text-xs text-slate-500">
              {o.accountName}
              {showOwner ? ` · ${o.owner.name}` : ''}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-sm font-medium text-red-600 tabular-nums">{plural(o.idleDays, 'día', 'días')}</div>
            <div className="text-xs text-slate-500">desde {formatDate(o.lastMovementAt)}</div>
          </div>
        </li>
      ))}
      {items.length > 10 && <li className="pt-2.5 text-xs text-slate-500">Y {items.length - 10} más.</li>}
    </ul>
  );
}

function SellerTable({ report, onEdit }: { report: Report; onEdit: (s: SellerProductivity) => void }) {
  const edit = report.canEditTargets;
  return (
    <Card title="Indicadores por vendedor">
      {!report.sellers.length ? (
        <EmptyState title="Sin vendedores" icon={Flag}>
          No hay vendedores activos ni datos en el periodo.
        </EmptyState>
      ) : (
        <>
          {/* Escritorio: tabla. Móvil: una tarjeta por vendedor. */}
          <div className="-mx-5 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Vendedor</th>
                  <th className="px-4 py-2.5 text-right">Ventas</th>
                  <th className="px-4 py-2.5 text-right">Meta</th>
                  <th className="px-4 py-2.5 text-right">Avance</th>
                  <th className="px-4 py-2.5 text-right">Cierre</th>
                  <th className="px-4 py-2.5 text-right">Margen</th>
                  <th className="px-4 py-2.5 text-right">Ticket</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Ciclo venta</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Pipeline pond.</th>
                  <th className="px-4 py-2.5 text-right">Estancadas</th>
                  <th className="px-4 py-2.5 text-right">Cobrado</th>
                </tr>
              </thead>
              <tbody>
                {report.sellers.map((s) => (
                  <tr key={s.seller.id} className="table-row">
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{s.seller.name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{mxn(s.sales.amountMxn)}</td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                      {edit ? (
                        <button
                          type="button"
                          onClick={() => onEdit(s)}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-brand hover:bg-brand-50"
                          aria-label={`Fijar meta de ${s.seller.name}`}
                        >
                          {s.sales.targetMxn === null ? 'Fijar' : mxn(s.sales.targetMxn)} <Pencil className="size-3.5" aria-hidden />
                        </button>
                      ) : (
                        mxn(s.sales.targetMxn)
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{pctText(s.sales.attainmentPct)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{pctText(s.closeRate.pct)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{pctText(s.margin.avgPct)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{mxn(s.avgTicketMxn)}</td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{daysText(s.salesCycleDays)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{mxn(s.pipeline.weightedMxn)}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${s.staleCount ? 'font-medium text-red-600' : ''}`}>{s.staleCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{pctText(s.invoicedPaid.pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-3 md:hidden">
            {report.sellers.map((s) => (
              <li key={s.seller.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{s.seller.name}</span>
                  <span className="text-sm font-medium tabular-nums">{mxn(s.sales.amountMxn)}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{s.sales.targetMxn === null ? 'Sin meta' : `${pctText(s.sales.attainmentPct)} de ${mxn(s.sales.targetMxn)}`}</span>
                  {edit && (
                    <button type="button" onClick={() => onEdit(s)} className="inline-flex items-center gap-1 text-brand">
                      <Pencil className="size-3.5" aria-hidden /> Meta
                    </button>
                  )}
                </div>
                {s.sales.targetMxn !== null && <Meter pct={s.sales.attainmentPct ?? 0} done={(s.sales.attainmentPct ?? 0) >= 100} />}
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <Mini label="Cierre" value={pctText(s.closeRate.pct)} />
                  <Mini label="Margen" value={pctText(s.margin.avgPct)} />
                  <Mini label="Estancadas" value={String(s.staleCount)} alert={s.staleCount > 0} />
                  <Mini label="Ciclo venta" value={daysText(s.salesCycleDays)} />
                  <Mini label="Pipeline pond." value={mxn(s.pipeline.weightedMxn)} />
                  <Mini label="Cobrado" value={pctText(s.invoicedPaid.pct)} />
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function Mini({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className={`font-medium tabular-nums ${alert ? 'text-red-600' : 'text-slate-900'}`}>{value}</dd>
    </div>
  );
}

function TargetModal({
  seller,
  year,
  month,
  current,
  onClose,
  onSaved,
}: {
  seller: { id: string; name: string };
  year: number;
  month: number;
  current: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState(current === null ? '' : String(current));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(amountMxn: number) {
    setBusy(true);
    try {
      await api(`/productivity/targets/${seller.id}`, { method: 'PUT', body: JSON.stringify({ year, month, amountMxn }) });
      onSaved();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo guardar la meta'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={`Meta mensual de ${seller.name}`} description={`A partir de ${monthName(year, month).toLowerCase()}`} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Ventas sin IVA en MXN" hint="Rige este mes y los siguientes hasta que captures otra meta. Escribe 0 para dejarlo sin meta.">
          <Input type="number" min={0} step="1000" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => save(Number(amount))} disabled={busy || amount === '' || Number(amount) < 0}>
            Guardar meta
          </Button>
        </div>
      </div>
    </Modal>
  );
}
