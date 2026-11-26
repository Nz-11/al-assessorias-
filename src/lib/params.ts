// Leitura de parâmetros de busca (?chave=valor) das páginas.

/** Primeiro valor de um parâmetro, ou "". */
export const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Valor do parâmetro se estiver entre os permitidos; senão, o padrão. */
export function umDe<T extends string>(v: string | string[] | undefined, permitidos: readonly T[], padrao: T | "" = ""): T | "" {
  const x = um(v);
  return (permitidos as readonly string[]).includes(x) ? (x as T) : padrao;
}
