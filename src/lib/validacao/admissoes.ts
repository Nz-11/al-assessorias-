import { z } from "zod";
import { cpfValido } from "@/lib/validacao/documentos";
import { lerMoeda } from "@/lib/validacao/cadastros";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export const schemaAdmissao = z.object({
  id: z.string().optional(),
  empresaId: z.string().min(1, "Selecione a empresa."),
  nome: z.string().trim().min(3, "Informe o nome completo.").max(120),
  cpf: z.string().refine(cpfValido, "CPF inválido."),
  cargo: z.string().trim().min(2, "Informe o cargo.").max(80),
  salario: z.string().refine((v) => lerMoeda(v) > 0, "Informe um salário válido."),
  dataPrevista: z.string().regex(DATA_ISO, "Informe a data prevista de início."),
  jornada: z.string().trim().min(3, "Descreva a jornada.").max(80),
});
export type DadosAdmissao = z.infer<typeof schemaAdmissao>;

export const schemaItemChecklist = z.object({ id: z.string().min(1), feito: z.boolean() });

export const schemaNovoItem = z.object({
  admissaoId: z.string().min(1),
  descricao: z.string().trim().min(3, "Descreva o item.").max(160),
});

export const schemaIdAdmissao = z.object({ id: z.string().min(1) });

export const schemaCancelarAdmissao = z.object({
  id: z.string().min(1),
  motivo: z.string().trim().min(3, "Informe o motivo.").max(500),
});

export const schemaConcluirAdmissao = z
  .object({
    id: z.string().min(1),
    dataAdmissao: z.string().regex(DATA_ISO, "Informe a data de admissão."),
    matricula: z.string().trim().max(20),
    jornadaSemanalHoras: z.string().refine((v) => {
      const n = Number(v.replace(",", "."));
      return Number.isFinite(n) && n > 0 && n <= 44;
    }, "Entre 1 e 44 horas."),
    emExperiencia: z.boolean(),
    diasExperiencia1: z.number("Informe os dias.").int().min(1, "Mínimo 1 dia.").max(90),
    diasExperiencia2: z.number("Informe os dias.").int().min(0).max(89),
  })
  .refine((d) => d.diasExperiencia1 + d.diasExperiencia2 <= 90, {
    path: ["diasExperiencia2"],
    message: "Os dois períodos somam no máximo 90 dias (art. 445, CLT).",
  });
export type DadosConcluirAdmissao = z.infer<typeof schemaConcluirAdmissao>;
