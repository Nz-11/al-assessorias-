// Schemas Zod de Empresas, Colaboradores, Dependentes, Obrigações e Folha.
// Os formulários trabalham com strings; a normalização (dígitos, datas, moeda) é feita no servidor.
import { z } from "zod";
import { cnpjValido, cpfValido, soDigitos } from "@/lib/validacao/documentos";
import { PARENTESCOS, REGIMES, STATUS_FOLHA, UFS } from "@/lib/rotulos";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

const texto = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max);
const opcional = (max: number) => z.string().trim().max(max);
const dataObrigatoria = (msg = "Informe a data.") => z.string().regex(DATA_ISO, msg);
const dataOpcional = z.string().refine((v) => v === "" || DATA_ISO.test(v), "Data inválida.");

/** "2.350,50" | "2350.5" | "2350" → 2350.5 (NaN se inválido). */
export function lerMoeda(valor: string): number {
  const v = valor.trim().replace(/[R$\s]/g, "");
  if (!v) return NaN;
  const normalizado = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  return /^\d+(\.\d{1,2})?$/.test(normalizado) ? Number(normalizado) : NaN;
}

const horasSemanais = z
  .string()
  .trim()
  .refine((v) => {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) && n > 0 && n <= 44;
  }, "Entre 1 e 44 horas.");

// ───────────── Empresa ─────────────

export const schemaEmpresa = z.object({
  id: z.string().optional(),
  razaoSocial: texto(3, 160, "Informe a razão social."),
  nomeFantasia: texto(2, 60, "Informe o nome fantasia."),
  cnpj: z.string().refine(cnpjValido, "CNPJ inválido."),
  regime: z.enum(REGIMES, "Selecione o regime."),
  cidade: texto(2, 80, "Informe a cidade."),
  uf: z.enum(UFS, "Selecione a UF."),
  jornadaPadrao: texto(3, 80, "Descreva a jornada padrão."),
  jornadaSemanalHoras: horasSemanais,
  sindicato: opcional(160),
  corAba: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida."),
  analistaResponsavelId: z.string(),
  ativa: z.boolean(),
});
export type DadosEmpresa = z.infer<typeof schemaEmpresa>;

// ───────────── Colaborador ─────────────

export const schemaColaborador = z
  .object({
    id: z.string().optional(),
    empresaId: z.string().min(1, "Selecione a empresa."),
    matricula: opcional(20),
    nome: texto(3, 120, "Informe o nome completo."),
    cpf: z.string().refine(cpfValido, "CPF inválido."),
    rg: opcional(20),
    dataNascimento: dataOpcional,
    sexo: z.enum(["", "F", "M"]),
    email: z.union([z.literal(""), z.email("E-mail inválido.").max(254)]),
    telefone: opcional(20),
    endereco: opcional(200),
    pis: z.string().refine((v) => v === "" || soDigitos(v).length === 11, "PIS/NIS deve ter 11 dígitos."),
    cargo: texto(2, 80, "Informe o cargo."),
    cbo: z.string().refine((v) => v === "" || soDigitos(v).length === 6, "CBO deve ter 6 dígitos."),
    departamento: opcional(80),
    salario: z.string().refine((v) => lerMoeda(v) > 0, "Informe um salário válido."),
    dataAdmissao: dataObrigatoria("Informe a data de admissão."),
    jornada: texto(3, 80, "Descreva a jornada."),
    jornadaSemanalHoras: horasSemanais,
    emExperiencia: z.boolean(),
    diasExperiencia1: z.number("Informe os dias.").int().min(1, "Mínimo 1 dia.").max(90),
    diasExperiencia2: z.number("Informe os dias.").int().min(0).max(89),
  })
  .superRefine((d, ctx) => {
    if (d.diasExperiencia1 + d.diasExperiencia2 > 90) {
      ctx.addIssue({ code: "custom", path: ["diasExperiencia2"], message: "Os dois períodos somam no máximo 90 dias (art. 445, CLT)." });
    }
    if (d.dataNascimento && d.dataNascimento >= d.dataAdmissao) {
      ctx.addIssue({ code: "custom", path: ["dataNascimento"], message: "Nascimento deve ser anterior à admissão." });
    }
  });
export type DadosColaborador = z.infer<typeof schemaColaborador>;

// ───────────── Dependente ─────────────

export const schemaDependente = z.object({
  id: z.string().optional(),
  colaboradorId: z.string().min(1),
  nome: texto(3, 120, "Informe o nome."),
  cpf: z.string().refine((v) => v === "" || cpfValido(v), "CPF inválido."),
  dataNascimento: dataObrigatoria("Informe a data de nascimento."),
  parentesco: z.enum(PARENTESCOS, "Selecione o parentesco."),
  deduzIrrf: z.boolean(),
  salarioFamilia: z.boolean(),
});
export type DadosDependente = z.infer<typeof schemaDependente>;

export const PARENTESCO_SALARIO_FAMILIA = new Set(["FILHO", "ENTEADO", "MENOR_TUTELADO"]);

// ───────────── Obrigação ─────────────

export const schemaObrigacao = z
  .object({
    id: z.string().optional(),
    empresaId: z.string().min(1),
    descricao: texto(3, 120, "Descreva a obrigação."),
    regra: z.enum(["DIA_FIXO", "DIA_UTIL", "DATA_ANUAL"]),
    dia: z.number("Informe o dia.").int().min(1, "Dia inválido.").max(31, "Dia inválido."),
    mes: z.number().int().min(1).max(12).nullable(),
    ajuste: z.enum(["ANTECIPAR", "POSTERGAR", "NENHUM"]),
    sabadoDiaUtil: z.boolean(),
    ativa: z.boolean(),
  })
  .superRefine((d, ctx) => {
    if (d.regra === "DIA_UTIL" && d.dia > 20) {
      ctx.addIssue({ code: "custom", path: ["dia"], message: "Use até o 20º dia útil." });
    }
    if (d.regra === "DATA_ANUAL" && !d.mes) {
      ctx.addIssue({ code: "custom", path: ["mes"], message: "Informe o mês." });
    }
  });
export type DadosObrigacao = z.infer<typeof schemaObrigacao>;

// ───────────── Folha ─────────────

export const schemaFolha = z.object({
  empresaId: z.string().min(1),
  competencia: dataObrigatoria(),
  status: z.enum(STATUS_FOLHA),
});

// ───────────── Parâmetros anuais ─────────────

export const schemaSalarioFamilia = z.object({
  /** Ano original quando é edição (o ano é a chave). */
  anoOriginal: z.number().int().nullable(),
  ano: z.number("Informe o ano.").int().min(2000, "Ano inválido.").max(2100, "Ano inválido."),
  cota: z.string().refine((v) => lerMoeda(v) > 0, "Informe o valor da cota."),
  limiteRemuneracao: z.string().refine((v) => lerMoeda(v) > 0, "Informe o limite de remuneração."),
  norma: opcional(160),
});
export type DadosSalarioFamilia = z.infer<typeof schemaSalarioFamilia>;
