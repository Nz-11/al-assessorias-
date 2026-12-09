// Confirmação digitada de operações irreversíveis (sem dependências de servidor: usada também no cliente).

/** Compara o nome digitado: ignora espaços extras e maiúsculas/minúsculas, não ignora acentos. */
export function nomeConfere(digitado: string, nome: string): boolean {
  const n = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
  return n(digitado) !== "" && n(digitado) === n(nome);
}
