'use client';

import { todayMx } from '@teczone/shared';
import { AlertTriangle, CalendarClock, HandCoins, Receipt, Timer } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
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
import { formatDate, formatDay, formatMoney } from '@/lib/format';
import { canEditCommissionSettings, canRegisterPayments, canSeeAllCommissions, canSeeCommissions } from '@/lib/permissions';
import type { CommissionReport, CommissionRow, CommissionSeller } from '@/lib/quotes';
import type { Ref } from '@/lib/leads';
import { useSession } from '@/lib/session';

const errorMessage = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.errors?.map((x) => x.message).join('. ') || e.message : fallback;

const mxn = (n: number) => formatMoney(n, 'MXN');
const today = () => todayMx().toISOString().slice(0, 10);
const days = (n: number | null) => (n === null ? '—' : `${n} día${n === 1 ? '' : 's'}`);

// Cobranza de cotizaciones facturadas: pago, comisiones y ciclo de generación de ingreso.
export default function CommissionsPage() {
  const user = useSession();
  const seeAll = canSeeAllCommissions(user);
  const canPay = canRegisterPayments(user);
  const [status, setStatus] = useState<'pendiente' | 'pagada' | 'todas'>('todas');
  const [ownerId, setOwnerId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<CommissionReport | null>(null);
  const [sellers, setSellers] = useState<Ref[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<CommissionRow | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ status });
    if (ownerId) params.set('ownerId', ownerId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    try {
      const report = await api<CommissionReport>(`/commissions?${params}`);
      setData(report);
      // Lista de vendedores para el filtro, acumulada de lo consultado.
      setSellers((prev) => {
        const map = new Map(prev.map((s) => [s.id, s]));
        for (const r of report.items) map.set(r.owner.id, r.owner);
        return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
      });
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cargar la cobranza'));
    }
  }, [status, ownerId, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  if (!canSeeCommissions(user)) return <ErrorText>No tienes acceso a cobranza y comisiones.</ErrorText>;

  async function clearPayment(row: CommissionRow) {
    if (!window.confirm(`¿Anular el pago registrado de la factura ${row.invoiceNumber}?`)) return;
    try {
      await api(`/commissions/${row.id}/payment`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo anular el pago'));
    }
  }

  const s = data?.summary;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cobranza y comisiones"
        description={
          seeAll
            ? 'Cotizaciones facturadas: registra la fecha de pago para calcular comisiones y el ciclo de generación de ingreso.'
            : 'Tus cotizaciones facturadas, su cobranza, tus comisiones y el ciclo de generación de ingreso.'
        }
      />

      <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          <strong>Política de comisiones pendiente de definir.</strong> Mientras tanto la comisión es un cálculo provisional: un % sobre el
          subtotal sin IVA en MXN de cada cotización pagada
          {data ? `, con ${data.settings.defaultPct}% general` : ''} y, si la gerencia lo indica, un % propio por vendedor. Se calcula con el %
          vigente al consultar.
        </span>
      </p>

      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Comisiones por pagar"
            value={mxn(s.commissionPayable)}
            icon={HandCoins}
            tone="good"
            hint={`${s.paidCount} factura${s.paidCount === 1 ? '' : 's'} pagada${s.paidCount === 1 ? '' : 's'} · ${mxn(s.paidBaseMxn)} sin IVA`}
          />
          <StatCard
            label="Facturado por cobrar"
            value={mxn(s.pendingBaseMxn)}
            icon={Receipt}
            tone="warn"
            hint={`${s.pendingCount} factura${s.pendingCount === 1 ? '' : 's'} sin pago · sin IVA`}
          />
          <StatCard
            label="Comisión en espera de cobro"
            value={mxn(s.commissionProjected)}
            icon={CalendarClock}
            tone="neutral"
            hint="Se vuelve por pagar al registrar el pago"
          />
          <StatCard
            label="Ciclo de generación de ingreso"
            value={s.avgCycleDays === null ? '—' : `${s.avgCycleDays} días`}
            icon={Timer}
            hint="Promedio desde que se elaboró la cotización hasta el pago"
          />
        </div>
      )}

      <Toolbar>
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Situación" className="w-full sm:w-auto">
          <option value="todas">Todas las facturadas</option>
          <option value="pendiente">Pendientes de pago</option>
          <option value="pagada">Pagadas</option>
        </Select>
        {seeAll && (
          <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} aria-label="Vendedor" className="w-full sm:w-auto">
            <option value="">Todos los vendedores</option>
            {sellers.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Pagadas del
          <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          al
          <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </label>
        {(from || to) && (
          <Button
            variant="ghost"
            onClick={() => {
              setFrom('');
              setTo('');
            }}
          >
            Quitar periodo
          </Button>
        )}
      </Toolbar>

      <ErrorText>{error}</ErrorText>

      {!data && !error && <LoadingTable />}
      {data &&
        (data.items.length ? (
          <div className="table-card overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Cotización / cliente</th>
                  <th className="px-4 py-2.5">Vendedor</th>
                  <th className="px-4 py-2.5">Factura</th>
                  <th className="px-4 py-2.5">Elaborada</th>
                  <th className="px-4 py-2.5">Pago</th>
                  <th className="px-4 py-2.5 text-right">Base sin IVA (MXN)</th>
                  <th className="px-4 py-2.5 text-right">Comisión</th>
                  <th className="px-4 py-2.5 text-right">Ciclo de ingreso</th>
                  {canPay && <th className="px-4 py-2.5" />}
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} className="table-row">
                    <td className="px-4 py-3">
                      <Link href={`/cotizaciones/${r.id}`} className="link font-mono text-xs">
                        {r.folio}
                      </Link>
                      <div className="font-medium text-slate-900">{r.account.name}</div>
                      <div className="text-xs text-slate-500">{r.company.name}</div>
                    </td>
                    <td className="px-4 py-3">{r.owner.name}</td>
                    <td className="px-4 py-3">
                      <div className="font-mono">{r.invoiceNumber ?? '—'}</div>
                      <div className="text-xs text-slate-500">{formatDate(r.invoicedAt)}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      {r.paidAt ? (
                        <>
                          <Badge className="bg-emerald-100 text-emerald-800">Pagada</Badge>
                          <div className="mt-0.5 text-xs whitespace-nowrap text-slate-500">{formatDay(r.paidAt)}</div>
                        </>
                      ) : (
                        <>
                          <Badge className="bg-amber-100 text-amber-800">Por cobrar</Badge>
                          {r.daysSinceInvoice !== null && (
                            <div className="mt-0.5 text-xs text-slate-500">Facturada hace {days(r.daysSinceInvoice)}</div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {mxn(r.baseMxn)}
                      {r.currency === 'USD' && <div className="text-xs text-slate-500">{formatMoney(r.subtotal, 'USD')}</div>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className={r.paidAt ? 'font-semibold text-slate-900' : 'text-slate-500'}>{mxn(r.commission)}</div>
                      <div className="text-xs text-slate-500">
                        {r.commissionPct}%{r.paidAt ? '' : ' · en espera'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">{days(r.cycleDays)}</td>
                    {canPay && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Button variant={r.paidAt ? 'ghost' : 'secondary'} onClick={() => setPaying(r)}>
                          {r.paidAt ? 'Cambiar fecha' : 'Registrar pago'}
                        </Button>
                        {r.paidAt && (
                          <Button variant="ghost" className="!text-red-600 hover:!bg-red-50" onClick={() => clearPayment(r)}>
                            Anular
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="table-foot">{data.items.length} cotizaciones facturadas</p>
          </div>
        ) : (
          <EmptyState title="No hay cotizaciones facturadas con estos filtros" icon={Receipt}>
            Una cotización aparece aquí cuando se marca como Facturado con su número de factura.
          </EmptyState>
        ))}

      {seeAll && s && s.bySeller.length > 0 && (
        <Card title="Resumen por vendedor">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-2">Vendedor</th>
                  <th className="px-2 py-2 text-right">Pagadas</th>
                  <th className="px-2 py-2 text-right">Cobrado sin IVA</th>
                  <th className="px-2 py-2 text-right">Comisión por pagar</th>
                  <th className="px-2 py-2 text-right">Por cobrar</th>
                  <th className="px-2 py-2 text-right">Comisión en espera</th>
                  <th className="py-2 pl-2 text-right">Ciclo promedio</th>
                </tr>
              </thead>
              <tbody>
                {s.bySeller.map((b) => (
                  <tr key={b.owner.id} className="border-b border-slate-100">
                    <td className="py-2 pr-2 font-medium">{b.owner.name}</td>
                    <td className="px-2 py-2 text-right">{b.paidCount}</td>
                    <td className="px-2 py-2 text-right">{mxn(b.paidBaseMxn)}</td>
                    <td className="px-2 py-2 text-right font-semibold">{mxn(b.commissionPayable)}</td>
                    <td className="px-2 py-2 text-right">{b.pendingCount}</td>
                    <td className="px-2 py-2 text-right text-slate-500">{mxn(b.commissionProjected)}</td>
                    <td className="py-2 pl-2 text-right">{b.avgCycleDays === null ? '—' : `${b.avgCycleDays} días`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {canEditCommissionSettings(user) && data && <CommissionSettingsCard defaultPct={data.settings.defaultPct} onChanged={load} />}

      {paying && (
        <PaymentModal
          row={paying}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function PaymentModal({ row, onClose, onSaved }: { row: CommissionRow; onClose: () => void; onSaved: () => void }) {
  const [paidAt, setPaidAt] = useState(row.paidAt ? row.paidAt.slice(0, 10) : today());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/commissions/${row.id}/payment`, { method: 'PUT', body: JSON.stringify({ paidAt }) });
      onSaved();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo registrar el pago'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={row.paidAt ? 'Cambiar fecha de pago' : 'Registrar pago'}
      description={`${row.folio} · factura ${row.invoiceNumber ?? '—'} · ${row.account.name}`}
      onClose={onClose}
    >
      <div className="space-y-3">
        <Field label="Fecha de pago de la factura *" hint={`La cotización se elaboró el ${formatDate(row.createdAt)}`}>
          <Input type="date" value={paidAt} max={today()} onChange={(e) => setPaidAt(e.target.value)} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={busy || !paidAt}>
            Guardar pago
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// % de comisión provisional: general y, opcionalmente, propio por vendedor.
function CommissionSettingsCard({ defaultPct, onChanged }: { defaultPct: number; onChanged: () => void }) {
  const [pct, setPct] = useState(String(defaultPct));
  const [sellers, setSellers] = useState<CommissionSeller[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    api<CommissionSeller[]>('/commissions/sellers')
      .then(setSellers)
      .catch((e) => setError(errorMessage(e, 'No se pudieron cargar los vendedores')));
  }, []);

  async function saveDefault() {
    try {
      await api('/commissions/settings', { method: 'PUT', body: JSON.stringify({ defaultPct: Number(pct) }) });
      setSaved('general');
      setError(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo guardar el porcentaje'));
    }
  }

  async function saveSeller(u: CommissionSeller, value: string) {
    const commissionPct = value.trim() === '' ? null : Number(value);
    if (commissionPct === u.commissionPct) return;
    try {
      await api(`/commissions/sellers/${u.id}`, { method: 'PUT', body: JSON.stringify({ commissionPct }) });
      setSellers((rows) => rows?.map((r) => (r.id === u.id ? { ...r, commissionPct } : r)) ?? null);
      setSaved(u.id);
      setError(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo guardar el porcentaje del vendedor'));
    }
  }

  return (
    <Card title="Porcentaje de comisión (provisional)">
      <p className="mb-3 text-sm text-slate-500">
        La política de comisiones aún no está definida. Estos porcentajes solo permiten estimar mientras se define; al cambiarlos se
        recalculan todas las comisiones mostradas.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="% general sobre el subtotal sin IVA">
          <Input type="number" min={0} max={100} step="0.1" value={pct} onChange={(e) => setPct(e.target.value)} className="w-40" />
        </Field>
        <Button onClick={saveDefault}>Guardar % general</Button>
        {saved === 'general' && <span className="pb-2 text-sm text-emerald-700">Guardado</span>}
      </div>
      <ErrorText>{error}</ErrorText>
      {sellers && sellers.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
          {sellers.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div>
                <div className="font-medium">{u.name}</div>
                <div className="text-xs text-slate-500">{u.email}</div>
              </div>
              <div className="flex items-center gap-2 text-sm">
                {saved === u.id && <span className="text-xs text-emerald-700">Guardado</span>}
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  className="w-28"
                  placeholder={`${defaultPct} (general)`}
                  defaultValue={u.commissionPct ?? ''}
                  onBlur={(e) => saveSeller(u, e.target.value)}
                  aria-label={`% de comisión de ${u.name}`}
                />
                <span className="text-slate-500">%</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
