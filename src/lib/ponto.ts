// Jornada e apuração de ponto (sem dependências de servidor).

/** "8:30" | "08:30" | "-1:15" | "2" → minutos (NaN se inválido). Aceita sinal para banco de horas. */
export function lerHoras(valor: string): number {
  const v = valor.trim();
  if (!v) return 0;
  const m = /^([+-])?(\d{1,3})(?::([0-5]\d))?$/.exec(v);
  if (!m) return NaN;
  const total = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === "-" ? -total : total;
}

/** Minutos → "h:mm" (com sinal quando negativo; "+" opcional). */
export function formatarHoras(min: number, comSinal = false): string {
  const sinal = min < 0 ? "−" : comSinal && min > 0 ? "+" : "";
  const a = Math.abs(min);
  return `${sinal}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
}

/** Minutos semanais → "44h" / "36h30". */
export function formatarSemanal(min: number): string {
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h}h${String(r).padStart(2, "0")}` : `${h}h`;
}
