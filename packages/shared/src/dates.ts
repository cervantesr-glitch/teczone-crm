// Manejo de fechas. Hay dos tipos y no deben mezclarse:
// - Fechas de solo día (vigencia, cierre estimado, fecha estimada de compra): columnas @db.Date
//   que llegan como medianoche UTC ("2026-11-05T00:00:00.000Z"). Se muestran con su día UTC;
//   convertirlas a la hora de México las recorre al día anterior.
// - Instantes (envío, cierre real, seguimientos): se muestran en la hora de Ciudad de México.

export const MX_TIME_ZONE = 'America/Mexico_City';

type DateInput = string | Date;
type DateStyle = 'medium' | 'long';

// Día calendario de una fecha de solo día, sin depender de la zona horaria del equipo.
export function formatDayOnly(value: DateInput, dateStyle: DateStyle = 'medium') {
  return new Intl.DateTimeFormat('es-MX', { dateStyle, timeZone: 'UTC' }).format(new Date(value));
}

// Fecha (sin hora) de un instante, según el día que era en Ciudad de México.
export function formatInstantDate(value: DateInput, dateStyle: DateStyle = 'medium') {
  return new Intl.DateTimeFormat('es-MX', { dateStyle, timeZone: MX_TIME_ZONE }).format(new Date(value));
}

// Hoy en Ciudad de México como fecha de solo día (medianoche UTC), para comparar con columnas @db.Date.
export function todayMx(now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MX_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return new Date(`${parts}T00:00:00.000Z`);
}

// Suma días a una fecha de solo día.
export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000);
}

// Inicio del año y del mes en curso en Ciudad de México, como instantes, para filtrar fechas de cierre real.
export function mxPeriodStarts(now: Date = new Date()) {
  const [year, month] = todayMx(now).toISOString().slice(0, 7).split('-').map(Number) as [number, number];
  return {
    year,
    month,
    yearStart: mxMidnight(year, 1),
    monthStart: mxMidnight(year, month),
    nextYearStart: mxMidnight(year + 1, 1),
  };
}

// Inicio de un mes en Ciudad de México como instante; el mes 13 es enero del año siguiente.
export function mxMonthStart(year: number, month: number) {
  return month > 12 ? mxMidnight(year + 1, month - 12) : mxMidnight(year, month);
}

// Medianoche del día 1 del mes en Ciudad de México; respeta el desfase vigente en esa fecha.
function mxMidnight(year: number, month: number) {
  const guess = Date.UTC(year, month - 1, 1);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: MX_TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(new Date(guess))
      .map((x) => [x.type, Number(x.value)]),
  );
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess;
  return new Date(guess - offset);
}
