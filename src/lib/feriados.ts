// Feriados nacionais (fixos + móveis) e estaduais das UFs atendidas.
// Sem dependências: usado pelo seed e pelo cálculo de vencimentos.
// Datas sempre em UTC meia-noite (mesmo formato das colunas @db.Date).

const utc = (a: number, m: number, d: number) => new Date(Date.UTC(a, m - 1, d));

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
export function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(ano, mes, dia);
}

/** Feriados nacionais (Lei 662/49, 6.802/80, 14.759/23 e Sexta-feira Santa). Carnaval e Corpus Christi são ponto facultativo. */
export function feriadosNacionais(ano: number): { data: Date; nome: string }[] {
  const sextaSanta = new Date(pascoa(ano).getTime() - 2 * 86_400_000);
  return [
    { data: utc(ano, 1, 1), nome: "Confraternização Universal" },
    { data: sextaSanta, nome: "Sexta-feira Santa" },
    { data: utc(ano, 4, 21), nome: "Tiradentes" },
    { data: utc(ano, 5, 1), nome: "Dia do Trabalho" },
    { data: utc(ano, 9, 7), nome: "Independência do Brasil" },
    { data: utc(ano, 10, 12), nome: "Nossa Senhora Aparecida" },
    { data: utc(ano, 11, 2), nome: "Finados" },
    { data: utc(ano, 11, 15), nome: "Proclamação da República" },
    { data: utc(ano, 11, 20), nome: "Dia Nacional de Zumbi e da Consciência Negra" },
    { data: utc(ano, 12, 25), nome: "Natal" },
  ];
}

/** Feriados estaduais de data fixa das UFs das empresas atendidas. */
export const FERIADOS_ESTADUAIS: { uf: string; mes: number; dia: number; nome: string }[] = [
  { uf: "SP", mes: 7, dia: 9, nome: "Revolução Constitucionalista" },
  { uf: "PR", mes: 12, dia: 19, nome: "Emancipação Política do Paraná" },
];
