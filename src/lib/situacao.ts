// Situação do colaborador ao fim de férias/afastamento (sem dependências de servidor).
import { fimExperiencia } from "@/lib/datas";

/**
 * Ao encerrar férias ou afastamento, volta para "Em experiência" se o contrato
 * de experiência (com a prorrogação) ainda estiver em curso; senão, "Ativo".
 */
export function situacaoAoRetornar(
  c: { dataAdmissao: Date; diasExperiencia1: number; diasExperiencia2: number },
  data: Date,
  estavaEmExperiencia: boolean,
): "ATIVO" | "EXPERIENCIA" {
  if (!estavaEmExperiencia) return "ATIVO";
  const { fim1, fim2 } = fimExperiencia(c.dataAdmissao, c.diasExperiencia1, c.diasExperiencia2);
  return (fim2 ?? fim1) >= data ? "EXPERIENCIA" : "ATIVO";
}
