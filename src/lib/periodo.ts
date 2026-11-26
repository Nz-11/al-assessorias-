// Período mensal na URL (?mes=AAAA-MM), usado pelo Financeiro e pelo Calendário.
// Sem dependências de servidor. Datas em UTC meia-noite (formato das colunas @db.Date).

export type Mes = { ano: number; mes: number }; // mes: 1–12

const NOMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/** Lê "AAAA-MM"; valor ausente ou inválido cai no mês padrão. */
export function lerMes(valor: string | string[] | undefined, padrao: Mes): Mes {
  const v = Array.isArray(valor) ? valor[0] : valor;
  const m = v?.match(/^(\d{4})-(\d{2})$/);
  if (!m) return padrao;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  if (ano < 2000 || ano > 2100 || mes < 1 || mes > 12) return padrao;
  return { ano, mes };
}

export function mesDeData(data: Date): Mes {
  return { ano: data.getUTCFullYear(), mes: data.getUTCMonth() + 1 };
}

export function mesIso({ ano, mes }: Mes): string {
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

export function somarMeses({ ano, mes }: Mes, n: number): Mes {
  const d = new Date(Date.UTC(ano, mes - 1 + n, 1));
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1 };
}

export function inicioDoMes({ ano, mes }: Mes): Date {
  return new Date(Date.UTC(ano, mes - 1, 1));
}

export function fimDoMes({ ano, mes }: Mes): Date {
  return new Date(Date.UTC(ano, mes, 0));
}

export function diasNoMes(m: Mes): number {
  return fimDoMes(m).getUTCDate();
}

/** "Novembro de 2026" */
export function rotuloMes({ ano, mes }: Mes): string {
  return `${NOMES[mes - 1]} de ${ano}`;
}

export function mesmoMes(a: Mes, b: Mes): boolean {
  return a.ano === b.ano && a.mes === b.mes;
}

/** Período de relatório a partir de ?de=&ate= (AAAA-MM). Sem parâmetros: mês atual. Datas invertidas são trocadas. */
export function lerPeriodo(de: string | string[] | undefined, ate: string | string[] | undefined, atual: Mes): { de: Mes; ate: Mes } {
  let a = lerMes(de, atual);
  let b = lerMes(ate, lerMes(de, atual));
  if (a.ano * 12 + a.mes > b.ano * 12 + b.mes) [a, b] = [b, a];
  return { de: a, ate: b };
}
