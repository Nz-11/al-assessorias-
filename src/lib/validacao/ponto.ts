import { z } from "zod";
import { lerHoras } from "@/lib/ponto";

const horas = (msg: string, sinal = false) =>
  z.string().refine((v) => {
    const n = lerHoras(v);
    return Number.isFinite(n) && (sinal || n >= 0) && Math.abs(n) <= 744 * 60;
  }, msg);

export const schemaJornada = z.object({
  colaboradorId: z.string().min(1),
  jornada: z.string().trim().min(3, "Descreva os horários.").max(80),
  jornadaSemanalHoras: z.string().refine((v) => {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) && n > 0 && n <= 44;
  }, "Entre 1 e 44 horas."),
});
export type DadosJornada = z.infer<typeof schemaJornada>;

export const schemaAbrirPeriodo = z.object({
  empresaId: z.string().min(1),
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês inválido."),
});

export const schemaApuracao = z.object({
  periodoId: z.string().min(1),
  colaboradorId: z.string().min(1),
  horasExtras50: horas("Use h:mm, ex.: 2:30"),
  horasExtras100: horas("Use h:mm, ex.: 2:30"),
  bancoMovimento: horas("Use h:mm, com − para débito", true),
  faltasDias: z.number("Informe os dias.").int().min(0).max(31, "Máximo de 31."),
  atrasos: horas("Use h:mm, ex.: 0:45"),
});
export type DadosApuracao = z.infer<typeof schemaApuracao>;

export const schemaPeriodoStatus = z.object({ periodoId: z.string().min(1), fechar: z.boolean() });
