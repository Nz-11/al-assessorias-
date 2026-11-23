// Constantes da seleção de empresa (usadas no proxy, no servidor e no cliente).
export const COOKIE_EMPRESA = "al_empresa";
export const PARAM_EMPRESA = "empresa";
export const TODAS = "todas";

/** Monta um link preservando a empresa selecionada (e parâmetros extras). */
export function comEmpresa(caminho: string, empresa: string | null | undefined, extras?: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  if (empresa) q.set(PARAM_EMPRESA, empresa);
  for (const [k, v] of Object.entries(extras ?? {})) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${caminho}?${s}` : caminho;
}
