"use server";

import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { CATEGORIAS } from "@/lib/financeiro";
import { conferirChave } from "@/lib/notas";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { soDigitos } from "@/lib/validacao/documentos";
import { schemaCancelarNota, schemaDesvincularNota, schemaLancamentoDaNota, schemaNotaFiscal, schemaVincularNota } from "@/lib/validacao/financeiro-extra";
import { EQUIPE, eUnico, exigirEmpresaAtiva, exigirEstruturaCompleta, revalidarFinanceiro } from "@/lib/financeiro-servidor";
import type { UsuarioAtual } from "@/lib/sessao";

const erroCampo = (campo: string, msg: string) => ({ ok: false as const, erro: msg, campos: { [campo]: [msg] } });

async function notaDoUsuario(usuario: UsuarioAtual, id: string) {
  const n = await db.notaFiscal.findUnique({ where: { id } });
  if (!n || !(await podeAcessarEmpresa(usuario, n.empresaId))) throw new ErroNegocio("Nota fiscal não encontrada.");
  return n;
}

export const salvarNotaFiscal = acao({ schema: schemaNotaFiscal, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  await exigirEmpresaAtiva(usuario, d.empresaId);
  const empresa = await db.empresa.findUnique({ where: { id: d.empresaId }, select: { cnpj: true } });
  const emitente = soDigitos(d.cnpjEmitente);
  const destinatario = soDigitos(d.cnpjDestinatario);
  const chave = soDigitos(d.chaveAcesso) || null;
  // A nota precisa ser da empresa: recebida = destinatário; emitida = emitente (mesma raiz de CNPJ).
  const raiz = empresa!.cnpj.slice(0, 8);
  if (d.tipo === "ENTRADA" && destinatario.slice(0, 8) !== raiz) return erroCampo("cnpjDestinatario", "Em nota recebida, o destinatário deve ser a empresa (mesma raiz de CNPJ).");
  if (d.tipo === "SAIDA" && emitente.slice(0, 8) !== raiz) return erroCampo("cnpjEmitente", "Em nota emitida, o emitente deve ser a empresa (mesma raiz de CNPJ).");
  if (chave) {
    const div = conferirChave(chave, { cnpjEmitente: emitente, serie: d.serie, numero: d.numero });
    if (div) return erroCampo("chaveAcesso", div);
  }

  const atual = d.id ? await notaDoUsuario(usuario, d.id) : null;
  if (atual && atual.situacao === "CANCELADA") throw new ErroNegocio("Nota cancelada não pode ser editada.");
  if (atual && atual.empresaId !== d.empresaId) throw new ErroNegocio("A empresa da nota não pode ser alterada.");

  // Duplicidade: mesma chave, ou mesmo emitente + modelo + série + número entre as ativas
  const duplicada = await db.notaFiscal.findFirst({
    where: {
      empresaId: d.empresaId,
      NOT: atual ? { id: atual.id } : undefined,
      OR: [...(chave ? [{ chaveAcesso: chave }] : []), { situacao: "ATIVA", tipo: d.tipo, cnpjEmitente: emitente, modelo: d.modelo, serie: d.serie, numero: d.numero }],
    },
    select: { numero: true, serie: true, nomeParte: true, situacao: true },
  });
  if (duplicada) return erroCampo(chave ? "chaveAcesso" : "numero", `Nota já cadastrada: nº ${duplicada.numero}${duplicada.serie ? `/${duplicada.serie}` : ""} de ${duplicada.nomeParte}${duplicada.situacao === "CANCELADA" ? " (cancelada)" : ""}.`);

  const valor = lerMoeda(d.valorTotal);
  if (atual) {
    const vinculados = await db.lancamentoFinanceiro.aggregate({ where: { notaFiscalId: atual.id, status: { not: "CANCELADO" } }, _sum: { valor: true } });
    if (Number(vinculados._sum.valor ?? 0) > valor + 0.001) return erroCampo("valorTotal", "O valor ficaria menor que o total já lançado para esta nota.");
    if (atual.tipo !== d.tipo && Number(vinculados._sum.valor ?? 0) > 0) return erroCampo("tipo", "Nota com lançamentos vinculados não pode mudar de tipo.");
  }

  const dados = {
    tipo: d.tipo,
    modelo: d.modelo,
    numero: d.numero,
    serie: d.serie,
    chaveAcesso: chave,
    cnpjEmitente: emitente,
    cnpjDestinatario: destinatario,
    nomeParte: d.nomeParte,
    emissao: deIso(d.emissao),
    vencimento: d.vencimento ? deIso(d.vencimento) : null,
    valorTotal: valor.toFixed(2),
    observacao: d.observacao || null,
  };
  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      const r = atual ? await tx.notaFiscal.update({ where: { id: atual.id }, data: dados }) : await tx.notaFiscal.create({ data: { ...dados, empresaId: d.empresaId, criadoPorId: usuario.id } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "NotaFiscal", entidadeId: r.id, acao: atual ? "ATUALIZAR" : "CRIAR", antes: atual, depois: dados }, tx);
      return r.id;
    });
  } catch (e) {
    if (eUnico(e)) return erroCampo("numero", "Nota já cadastrada (mesma chave ou mesmo número/série do emitente).");
    throw e;
  }
  revalidarFinanceiro();
  return { ok: true as const, dados: { id }, mensagem: atual ? "Nota atualizada." : "Nota registrada." };
});

export const cancelarNotaFiscal = acao({ schema: schemaCancelarNota, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const n = await notaDoUsuario(usuario, d.id);
  if (n.situacao === "CANCELADA") throw new ErroNegocio("Nota já cancelada.");
  const pagos = await db.lancamentoFinanceiro.count({ where: { notaFiscalId: n.id, status: "PAGO" } });
  if (pagos > 0) throw new ErroNegocio("A nota tem lançamento pago vinculado. Trate o lançamento antes de cancelar a nota.");
  await db.$transaction(async (tx) => {
    await tx.notaFiscal.update({ where: { id: n.id }, data: { situacao: "CANCELADA" } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: n.empresaId, entidade: "NotaFiscal", entidadeId: n.id, acao: "STATUS", antes: { situacao: n.situacao }, depois: { situacao: "CANCELADA", motivo: d.motivo } }, tx);
  });
  revalidarFinanceiro();
  const pendentes = await db.lancamentoFinanceiro.count({ where: { notaFiscalId: n.id, status: "PENDENTE" } });
  return { ok: true as const, mensagem: pendentes ? `Nota cancelada. ${pendentes} lançamento(s) pendente(s) continuam vinculados — cancele-os no Financeiro se for o caso.` : "Nota cancelada." };
});

/** Gera a conta a pagar (nota recebida) ou a receber (nota emitida) pelo saldo ainda não lançado. */
export const gerarLancamentoDaNota = acao({ schema: schemaLancamentoDaNota, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const n = await notaDoUsuario(usuario, d.notaFiscalId);
  if (n.situacao === "CANCELADA") throw new ErroNegocio("Nota cancelada.");
  const tipo = n.tipo === "ENTRADA" ? ("DESPESA" as const) : ("RECEITA" as const);
  const proprias = await db.categoriaFinanceira.findMany({ where: { empresaId: n.empresaId, tipo, ativa: true }, select: { nome: true } });
  if (!CATEGORIAS[tipo].includes(d.categoria) && !proprias.some((c) => c.nome === d.categoria)) return erroCampo("categoria", "Categoria inválida para o tipo.");
  for (const [campo, id, modelo] of [["contaBancariaId", d.contaBancariaId, "conta"], ["centroCustoId", d.centroCustoId, "centro"]] as const) {
    if (!id) continue;
    const r = modelo === "conta" ? await db.contaBancaria.findUnique({ where: { id }, select: { empresaId: true } }) : await db.centroCusto.findUnique({ where: { id }, select: { empresaId: true } });
    if (!r || r.empresaId !== n.empresaId) return erroCampo(campo, "Cadastro de outra empresa.");
  }
  const lancado = await db.lancamentoFinanceiro.aggregate({ where: { notaFiscalId: n.id, status: { not: "CANCELADO" } }, _sum: { valor: true } });
  const saldo = Math.round((Number(n.valorTotal) - Number(lancado._sum.valor ?? 0)) * 100) / 100;
  if (saldo <= 0) throw new ErroNegocio("O valor total da nota já está lançado. Nada foi criado (evita duplicidade).");
  await db.$transaction(async (tx) => {
    const l = await tx.lancamentoFinanceiro.create({
      data: {
        empresaId: n.empresaId,
        tipo,
        descricao: `NF ${n.numero}${n.serie ? `/${n.serie}` : ""} · ${n.nomeParte}`.slice(0, 160),
        categoria: d.categoria,
        valor: saldo.toFixed(2),
        vencimento: deIso(d.vencimento),
        status: "PENDENTE",
        competencia: new Date(Date.UTC(n.emissao.getUTCFullYear(), n.emissao.getUTCMonth(), 1)),
        contaBancariaId: d.contaBancariaId || null,
        centroCustoId: d.centroCustoId || null,
        notaFiscalId: n.id,
        origem: "NOTA_FISCAL",
        criadoPorId: usuario.id,
      },
      select: { id: true },
    });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: n.empresaId, entidade: "LancamentoFinanceiro", entidadeId: l.id, acao: "CRIAR", depois: { origem: "NOTA_FISCAL", notaFiscalId: n.id, valor: saldo, vencimento: d.vencimento } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: `${tipo === "DESPESA" ? "Conta a pagar" : "Conta a receber"} criada (pendente).` };
});

export const vincularNotaLancamento = acao({ schema: schemaVincularNota, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const n = await notaDoUsuario(usuario, d.notaFiscalId);
  if (n.situacao === "CANCELADA") throw new ErroNegocio("Nota cancelada.");
  const l = await db.lancamentoFinanceiro.findUnique({ where: { id: d.lancamentoId }, select: { id: true, empresaId: true, tipo: true, valor: true, status: true, notaFiscalId: true } });
  if (!l || l.empresaId !== n.empresaId) throw new ErroNegocio("Lançamento não encontrado nesta empresa.");
  if (l.status === "CANCELADO") throw new ErroNegocio("Lançamento cancelado.");
  if (l.notaFiscalId) throw new ErroNegocio(l.notaFiscalId === n.id ? "Lançamento já vinculado a esta nota." : "Lançamento já vinculado a outra nota.");
  const esperado = n.tipo === "ENTRADA" ? "DESPESA" : "RECEITA";
  if (l.tipo !== esperado) throw new ErroNegocio(`Nota ${n.tipo === "ENTRADA" ? "recebida" : "emitida"} só se vincula a ${esperado === "DESPESA" ? "despesa" : "receita"}.`);
  const lancado = await db.lancamentoFinanceiro.aggregate({ where: { notaFiscalId: n.id, status: { not: "CANCELADO" } }, _sum: { valor: true } });
  if (Number(lancado._sum.valor ?? 0) + Number(l.valor) > Number(n.valorTotal) + 0.001) throw new ErroNegocio("A soma dos lançamentos passaria do valor total da nota.");
  await db.$transaction(async (tx) => {
    await tx.lancamentoFinanceiro.update({ where: { id: l.id }, data: { notaFiscalId: n.id }, select: { id: true } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: n.empresaId, entidade: "LancamentoFinanceiro", entidadeId: l.id, acao: "ATUALIZAR", antes: { notaFiscalId: null }, depois: { notaFiscalId: n.id, descricao: `Vinculado à NF ${n.numero}` } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Lançamento vinculado à nota." };
});

export const desvincularNotaLancamento = acao({ schema: schemaDesvincularNota, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const l = await db.lancamentoFinanceiro.findUnique({ where: { id: d.lancamentoId }, select: { id: true, empresaId: true, notaFiscalId: true, origem: true } });
  if (!l || !(await podeAcessarEmpresa(usuario, l.empresaId))) throw new ErroNegocio("Lançamento não encontrado.");
  if (!l.notaFiscalId) throw new ErroNegocio("Lançamento sem nota vinculada.");
  await db.$transaction(async (tx) => {
    await tx.lancamentoFinanceiro.update({ where: { id: l.id }, data: { notaFiscalId: null }, select: { id: true } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: l.empresaId, entidade: "LancamentoFinanceiro", entidadeId: l.id, acao: "ATUALIZAR", antes: { notaFiscalId: l.notaFiscalId }, depois: { notaFiscalId: null, descricao: "Desvinculado da nota fiscal" } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Vínculo removido. O lançamento continua no Financeiro." };
});
