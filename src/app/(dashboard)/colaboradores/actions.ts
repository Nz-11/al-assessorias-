"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso, formatarData, formatarMoeda, hoje, idade } from "@/lib/datas";
import { ROTULO_PARENTESCO } from "@/lib/rotulos";
import { salarioFamiliaDoAno } from "@/lib/dal/parametros";
import { soDigitos } from "@/lib/validacao/documentos";
import {
  lerMoeda,
  PARENTESCO_SALARIO_FAMILIA,
  schemaColaborador,
  schemaDependente,
} from "@/lib/validacao/cadastros";
import type { UsuarioAtual } from "@/lib/sessao";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

const erroCampo = (campo: string, msg: string, erro = msg) => ({ ok: false as const, erro, campos: { [campo]: [msg] } });

function eUnicoViolado(e: unknown) {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
}

export const salvarColaborador = acao({ schema: schemaColaborador, perfis: [...EQUIPE] }, async (d, usuario) => {
  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");

  const atual = d.id ? await db.colaborador.findUnique({ where: { id: d.id } }) : null;
  if (d.id && !atual) throw new ErroNegocio("Colaborador não encontrado.");
  if (atual && atual.empresaId !== d.empresaId) throw new ErroNegocio("Não é possível transferir o vínculo de empresa. Desligue e admita na nova empresa.");
  if (atual?.situacao === "DESLIGADO") throw new ErroNegocio("Vínculo encerrado não pode ser editado. Use “Readmitir” para criar um novo vínculo.");

  if (!atual) {
    const empresa = await db.empresa.findUnique({ where: { id: d.empresaId }, select: { ativa: true } });
    if (!empresa?.ativa) throw new ErroNegocio("Empresa inativa não aceita novas admissões.");
  }

  const cpf = soDigitos(d.cpf);

  // Um único vínculo não desligado por CPF na empresa (readmissão é permitida após o desligamento).
  const conflito = await db.colaborador.findFirst({
    where: { empresaId: d.empresaId, cpf, situacao: { not: "DESLIGADO" }, NOT: d.id ? { id: d.id } : undefined },
    select: { nome: true, matricula: true },
  });
  if (conflito) {
    return erroCampo("cpf", `CPF com vínculo ativo nesta empresa: ${conflito.nome}${conflito.matricula ? ` (mat. ${conflito.matricula})` : ""}.`, "Já existe um vínculo ativo para este CPF.");
  }

  let matricula = d.matricula.trim();
  if (matricula) {
    const repetida = await db.colaborador.findFirst({
      where: { empresaId: d.empresaId, matricula, NOT: d.id ? { id: d.id } : undefined },
      select: { nome: true },
    });
    if (repetida) return erroCampo("matricula", `Matrícula já usada por ${repetida.nome}.`, "Matrícula repetida.");
  } else if (!atual) {
    // Próxima matrícula numérica da empresa.
    const usadas = await db.colaborador.findMany({ where: { empresaId: d.empresaId, matricula: { not: null } }, select: { matricula: true } });
    const maior = usadas.reduce((m, c) => Math.max(m, /^\d+$/.test(c.matricula!) ? Number(c.matricula) : 0), 0);
    matricula = String(maior + 1).padStart(4, "0");
  }

  const salario = lerMoeda(d.salario);
  const dataAdmissao = deIso(d.dataAdmissao);
  const jornadaSemanalMin = Math.round(Number(d.jornadaSemanalHoras.replace(",", ".")) * 60);

  // Situação: este módulo só alterna entre Ativo e Em experiência.
  // Férias, afastamento e desligamento são controlados pelos módulos próprios.
  const situacao =
    !atual || atual.situacao === "ATIVO" || atual.situacao === "EXPERIENCIA"
      ? d.emExperiencia
        ? ("EXPERIENCIA" as const)
        : ("ATIVO" as const)
      : atual.situacao;

  const dados = {
    empresaId: d.empresaId,
    matricula: matricula || null,
    nome: d.nome,
    cpf,
    rg: d.rg || null,
    dataNascimento: d.dataNascimento ? deIso(d.dataNascimento) : null,
    sexo: d.sexo || null,
    email: d.email ? d.email.toLowerCase() : null,
    telefone: d.telefone || null,
    endereco: d.endereco || null,
    pis: d.pis ? soDigitos(d.pis) : null,
    cargo: d.cargo,
    cbo: d.cbo ? soDigitos(d.cbo) : null,
    departamento: d.departamento || null,
    salario,
    dataAdmissao,
    jornada: d.jornada,
    jornadaSemanalMin,
    situacao,
    diasExperiencia1: d.diasExperiencia1,
    diasExperiencia2: d.diasExperiencia2,
  };

  try {
    const id = await db.$transaction(async (tx) => {
      const historico: { data: Date; tipo: string; descricao: string }[] = [];
      const dataHoje = hoje();

      if (!atual) {
        const anterior = await tx.colaborador.findFirst({
          where: { empresaId: d.empresaId, cpf, situacao: "DESLIGADO" },
          orderBy: { dataDesligamento: "desc" },
          select: { dataDesligamento: true },
        });
        historico.push({
          data: dataAdmissao,
          tipo: "ADMISSAO",
          descricao: anterior
            ? `Readmissão como ${d.cargo} (vínculo anterior encerrado em ${formatarData(anterior.dataDesligamento)}).`
            : `Admissão como ${d.cargo}.`,
        });
      } else {
        if (Number(atual.salario) !== salario) {
          historico.push({ data: dataHoje, tipo: "ALTERACAO_SALARIAL", descricao: `Salário: ${formatarMoeda(atual.salario)} → ${formatarMoeda(salario)}.` });
        }
        if (atual.cargo !== d.cargo) {
          historico.push({ data: dataHoje, tipo: "ALTERACAO_CARGO", descricao: `Cargo: ${atual.cargo} → ${d.cargo}.` });
        }
        if (atual.jornada !== d.jornada || atual.jornadaSemanalMin !== jornadaSemanalMin) {
          historico.push({ data: dataHoje, tipo: "ALTERACAO_JORNADA", descricao: `Jornada: ${atual.jornada} → ${d.jornada} (${jornadaSemanalMin / 60}h/sem).` });
        }
        if (atual.situacao !== situacao) {
          historico.push({
            data: dataHoje,
            tipo: "ALTERACAO_SITUACAO",
            descricao: situacao === "ATIVO" ? "Contrato de experiência encerrado: passa a prazo indeterminado." : "Marcado como em contrato de experiência.",
          });
        }
      }

      const r = atual
        ? await tx.colaborador.update({ where: { id: atual.id }, data: dados })
        : await tx.colaborador.create({ data: dados });

      if (historico.length) {
        await tx.historicoColaborador.createMany({ data: historico.map((h) => ({ ...h, colaboradorId: r.id, usuarioId: usuario.id })) });
      }

      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: d.empresaId, entidade: "Colaborador", entidadeId: r.id, acao: atual ? "ATUALIZAR" : "CRIAR", antes: atual, depois: dados },
        tx,
      );
      return r.id;
    });

    revalidatePath("/colaboradores", "layout");
    revalidatePath("/empresas", "layout");
    return { ok: true as const, dados: { id }, mensagem: atual ? "Cadastro atualizado." : "Colaborador admitido." };
  } catch (e) {
    // Corrida com o índice parcial de vínculo ativo / CHECK de experiência.
    if (eUnicoViolado(e)) return erroCampo("cpf", "CPF com vínculo ativo nesta empresa.", "Já existe um vínculo ativo para este CPF.");
    throw e;
  }
});

// ───────────── Dependentes ─────────────

async function colaboradorDaEquipe(usuario: UsuarioAtual, colaboradorId: string) {
  const c = await db.colaborador.findUnique({ where: { id: colaboradorId }, select: { id: true, empresaId: true, situacao: true, salario: true } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Colaborador não encontrado.");
  return c;
}

export const salvarDependente = acao({ schema: schemaDependente, perfis: [...EQUIPE] }, async (d, usuario) => {
  const col = await colaboradorDaEquipe(usuario, d.colaboradorId);
  const nascimento = deIso(d.dataNascimento);
  if (nascimento > hoje()) return erroCampo("dataNascimento", "Data no futuro.");
  if (d.salarioFamilia && (!PARENTESCO_SALARIO_FAMILIA.has(d.parentesco) || idade(nascimento) >= 14)) {
    return erroCampo("salarioFamilia", "Salário-família só para filho, enteado ou tutelado menor de 14 anos.");
  }
  if (d.salarioFamilia) {
    // Parâmetros do ano vêm da tabela anual (Parâmetros legais), não do código.
    const ano = hoje().getUTCFullYear();
    const sf = await salarioFamiliaDoAno(ano);
    if (!sf) return erroCampo("salarioFamilia", `Parâmetros de salário-família de ${ano} não cadastrados (menu Parâmetros legais).`);
    if (Number(col.salario) > sf.limiteRemuneracao) {
      return erroCampo("salarioFamilia", `Salário de ${formatarMoeda(col.salario)} acima do limite de ${formatarMoeda(sf.limiteRemuneracao)} (${ano}).`);
    }
  }
  const cpf = d.cpf ? soDigitos(d.cpf) : null;
  if (cpf) {
    const repetido = await db.dependente.findFirst({ where: { colaboradorId: col.id, cpf, NOT: d.id ? { id: d.id } : undefined } });
    if (repetido) return erroCampo("cpf", "CPF já cadastrado para outro dependente deste colaborador.");
  }

  const dados = { nome: d.nome, cpf, dataNascimento: nascimento, parentesco: d.parentesco, deduzIrrf: d.deduzIrrf, salarioFamilia: d.salarioFamilia };

  await db.$transaction(async (tx) => {
    const antes = d.id ? await tx.dependente.findFirst({ where: { id: d.id, colaboradorId: col.id } }) : null;
    if (d.id && !antes) throw new ErroNegocio("Dependente não encontrado.");
    const r = antes
      ? await tx.dependente.update({ where: { id: antes.id }, data: dados })
      : await tx.dependente.create({ data: { ...dados, colaboradorId: col.id } });
    if (!antes) {
      await tx.historicoColaborador.create({
        data: { colaboradorId: col.id, data: hoje(), tipo: "CADASTRO", descricao: `Dependente incluído: ${d.nome} (${ROTULO_PARENTESCO[d.parentesco]}).`, usuarioId: usuario.id },
      });
    }
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: col.empresaId, entidade: "Dependente", entidadeId: r.id, acao: antes ? "ATUALIZAR" : "CRIAR", antes, depois: dados },
      tx,
    );
  });

  revalidatePath(`/colaboradores/${col.id}`);
  return { ok: true as const, mensagem: d.id ? "Dependente atualizado." : "Dependente incluído." };
});

export const excluirDependente = acao(
  { schema: z.object({ id: z.string().min(1), colaboradorId: z.string().min(1) }), perfis: [...EQUIPE] },
  async (d, usuario) => {
    const col = await colaboradorDaEquipe(usuario, d.colaboradorId);
    await db.$transaction(async (tx) => {
      const dep = await tx.dependente.findFirst({ where: { id: d.id, colaboradorId: col.id } });
      if (!dep) throw new ErroNegocio("Dependente não encontrado.");
      await tx.dependente.delete({ where: { id: dep.id } });
      await tx.historicoColaborador.create({
        data: { colaboradorId: col.id, data: hoje(), tipo: "CADASTRO", descricao: `Dependente removido: ${dep.nome}.`, usuarioId: usuario.id },
      });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: col.empresaId, entidade: "Dependente", entidadeId: dep.id, acao: "EXCLUIR", antes: dep }, tx);
    });
    revalidatePath(`/colaboradores/${col.id}`);
    return { ok: true as const, mensagem: "Dependente removido." };
  },
);
