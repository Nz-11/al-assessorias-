import "server-only";
import type { TipoAlerta } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { fimExperiencia, formatarData, formatarCompetenciaDb, hoje as hojeSp, paraIso, somarDias } from "@/lib/datas";
import { criarFeriados } from "@/lib/obrigacoes";
import { vencimentosNoMes } from "@/lib/calendario";
import { mesDeData, somarMeses } from "@/lib/periodo";
import { saldosPorPeriodo } from "@/lib/ferias";
import { ROTULO_TIPO_DOCUMENTO } from "@/lib/documentos";

type Desejado = {
  chave: string;
  tipo: TipoAlerta;
  titulo: string;
  descricao?: string;
  vencimento: Date;
  colaboradorId?: string;
  referenciaTipo?: string;
  referenciaId?: string;
};

// Etapas de rescisão em aberto (lista explícita: segura antes da migration de status).
const RESCISAO_ABERTA = ["AVISO_EM_CURSO", "EM_CALCULO", "CALCULO_CONFERIDO", "AGUARDANDO_PAGAMENTO"] as const;

/** Calcula os alertas que deveriam existir hoje para a empresa, a partir dos dados reais. */
export async function alertasDesejados(empresaId: string, hoje: Date = hojeSp()): Promise<Desejado[]> {
  const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { uf: true, ativa: true } });
  if (!empresa?.ativa) return [];

  const [colaboradores, ferias, afastamentos, rescisoes, documentos, obrigacoes, feriados] = await Promise.all([
    db.colaborador.findMany({
      where: { empresaId, situacao: { not: "DESLIGADO" } },
      select: { id: true, nome: true, situacao: true, dataAdmissao: true, diasExperiencia1: true, diasExperiencia2: true },
    }),
    db.ferias.findMany({
      where: { empresaId, status: { not: "CANCELADA" } },
      select: { id: true, colaboradorId: true, status: true, inicio: true, dias: true, diasAbono: true, dataLimiteAviso: true, dataLimitePagamento: true, periodoAquisitivo: { select: { inicio: true } } },
    }),
    db.afastamento.findMany({
      where: { empresaId, OR: [{ retornoEfetivo: null }, { retornoEfetivo: { gte: somarDias(hoje, -30) } }] },
      select: { id: true, colaboradorId: true, tipo: true, retornoPrevisto: true, retornoEfetivo: true, exigeAsoRetorno: true, colaborador: { select: { nome: true, situacao: true } } },
    }),
    db.rescisao.findMany({
      where: { empresaId, etapa: { in: [...RESCISAO_ABERTA] }, pagoEm: null },
      select: { id: true, colaboradorId: true, prazoPagamento: true, colaborador: { select: { nome: true } } },
    }),
    db.documento.findMany({
      where: { empresaId, validade: { not: null } },
      select: { id: true, tipo: true, nome: true, validade: true, criadoEm: true, colaboradorId: true, colaborador: { select: { nome: true, situacao: true } } },
      orderBy: { criadoEm: "desc" },
    }),
    db.obrigacaoConfig.findMany({ where: { empresaId, ativa: true } }),
    db.feriado.findMany({
      where: { data: { gte: somarDias(hoje, -60), lte: somarDias(hoje, 60) }, OR: [{ uf: null }, { uf: empresa.uf }] },
      select: { data: true },
    }),
  ]);

  const lista: Desejado[] = [];
  const nomeDe = new Map(colaboradores.map((c) => [c.id, c.nome]));

  // Experiência
  for (const c of colaboradores) {
    if (c.situacao !== "EXPERIENCIA") continue;
    const { fim1, fim2 } = fimExperiencia(c.dataAdmissao, c.diasExperiencia1, c.diasExperiencia2);
    const marcos: [Date | null, TipoAlerta, string][] = [
      [fim1, "EXPERIENCIA_1", "Fim do 1º período de experiência"],
      [fim2, "EXPERIENCIA_2", "Fim da prorrogação de experiência"],
    ];
    for (const [data, tipo, titulo] of marcos) {
      if (!data || data < somarDias(hoje, -30) || data > somarDias(hoje, 15)) continue;
      // Depois do fim do 1º período, só interessa a prorrogação.
      if (tipo === "EXPERIENCIA_1" && fim2 && hoje > fim1) continue;
      lista.push({
        chave: `${tipo}:${c.id}:${paraIso(data)}`,
        tipo,
        titulo: `${titulo}: ${c.nome}`,
        descricao: tipo === "EXPERIENCIA_1" ? "Decida entre prorrogar, efetivar ou encerrar o contrato." : "Efetive ou encerre o contrato de experiência.",
        vencimento: data,
        colaboradorId: c.id,
        referenciaTipo: "Colaborador",
        referenciaId: c.id,
      });
    }
  }

  // Férias: períodos vencidos/vencendo (saldo considera as férias já programadas)
  for (const c of colaboradores) {
    const usadas = ferias
      .filter((f) => f.colaboradorId === c.id)
      .map((f) => ({ inicioPeriodo: f.periodoAquisitivo.inicio, dias: f.dias, diasAbono: f.diasAbono }));
    for (const p of saldosPorPeriodo(c.dataAdmissao, hoje, usadas)) {
      if (p.saldo === 0) continue;
      const vencida = p.limiteConcessivo < hoje;
      if (!vencida && p.limiteConcessivo > somarDias(hoje, 90)) continue;
      const tipo: TipoAlerta = vencida ? "FERIAS_VENCIDA" : "FERIAS_VENCENDO";
      lista.push({
        chave: `${tipo}:${c.id}:${paraIso(p.inicio)}`,
        tipo,
        titulo: `${vencida ? "Férias vencidas" : "Férias a vencer"}: ${c.nome}`,
        descricao: `Período ${formatarData(p.inicio)} a ${formatarData(p.fim)} · saldo de ${p.saldo} dias · limite ${formatarData(p.limiteConcessivo)}${vencida ? " (pagamento em dobro)" : ""}.`,
        vencimento: p.limiteConcessivo,
        colaboradorId: c.id,
        referenciaTipo: "Colaborador",
        referenciaId: c.id,
      });
    }
  }

  // Férias programadas: aviso e pagamento
  for (const f of ferias) {
    const nome = nomeDe.get(f.colaboradorId);
    if (!nome) continue;
    if (f.status === "PROGRAMADA" && f.dataLimiteAviso <= somarDias(hoje, 10)) {
      lista.push({
        chave: `AVISO_FERIAS:${f.id}:${paraIso(f.dataLimiteAviso)}`,
        tipo: "AVISO_FERIAS",
        titulo: `Entregar aviso de férias: ${nome}`,
        descricao: `Férias de ${f.dias} dias a partir de ${formatarData(f.inicio)}. O aviso é obrigatório com 30 dias de antecedência.`,
        vencimento: f.dataLimiteAviso,
        colaboradorId: f.colaboradorId,
        referenciaTipo: "Ferias",
        referenciaId: f.id,
      });
    }
    if ((f.status === "PROGRAMADA" || f.status === "AVISADA") && f.dataLimitePagamento <= somarDias(hoje, 7)) {
      lista.push({
        chave: `PAGAMENTO_FERIAS:${f.id}:${paraIso(f.dataLimitePagamento)}`,
        tipo: "PAGAMENTO_FERIAS",
        titulo: `Pagar férias: ${nome}`,
        descricao: `Início em ${formatarData(f.inicio)}. O pagamento deve ocorrer até 2 dias antes.`,
        vencimento: f.dataLimitePagamento,
        colaboradorId: f.colaboradorId,
        referenciaTipo: "Ferias",
        referenciaId: f.id,
      });
    }
  }

  // Afastamentos: retorno e ASO de retorno
  for (const a of afastamentos) {
    if (a.colaborador.situacao === "DESLIGADO") continue;
    if (!a.retornoEfetivo && a.retornoPrevisto && a.retornoPrevisto <= somarDias(hoje, 7)) {
      lista.push({
        chave: `RETORNO_AFASTAMENTO:${a.id}:${paraIso(a.retornoPrevisto)}`,
        tipo: "RETORNO_AFASTAMENTO",
        titulo: `Retorno previsto de afastamento: ${a.colaborador.nome}`,
        descricao: "Confirme o retorno ou atualize a data prevista.",
        vencimento: a.retornoPrevisto,
        colaboradorId: a.colaboradorId,
        referenciaTipo: "Afastamento",
        referenciaId: a.id,
      });
    }
    if (a.exigeAsoRetorno) {
      const data = a.retornoEfetivo ?? a.retornoPrevisto;
      const asoDepois = documentos.some(
        (d) => d.tipo === "ASO" && d.colaboradorId === a.colaboradorId && a.retornoEfetivo && d.criadoEm >= somarDias(a.retornoEfetivo, -7),
      );
      if (data && data <= somarDias(hoje, 15) && !asoDepois) {
        lista.push({
          chave: `ASO_RETORNO:${a.id}`,
          tipo: "ASO_RETORNO",
          titulo: `ASO de retorno ao trabalho: ${a.colaborador.nome}`,
          descricao: "Exame obrigatório no primeiro dia de volta (NR-7).",
          vencimento: data,
          colaboradorId: a.colaboradorId,
          referenciaTipo: "Afastamento",
          referenciaId: a.id,
        });
      }
    }
  }

  // Rescisões: prazo de pagamento (10 dias após o término — art. 477 §6º)
  for (const r of rescisoes) {
    if (r.prazoPagamento > somarDias(hoje, 10)) continue;
    lista.push({
      chave: `PAGAMENTO_RESCISAO:${r.id}:${paraIso(r.prazoPagamento)}`,
      tipo: "PAGAMENTO_RESCISAO",
      titulo: `Pagar rescisão: ${r.colaborador.nome}`,
      descricao: "Prazo legal de 10 dias após o término do contrato.",
      vencimento: r.prazoPagamento,
      colaboradorId: r.colaboradorId,
      referenciaTipo: "Rescisao",
      referenciaId: r.id,
    });
  }

  // Documentos com validade: só o mais recente de cada tipo por colaborador (ou da empresa)
  const vistos = new Set<string>();
  for (const d of documentos) {
    const grupo = `${d.colaboradorId ?? "empresa"}:${d.tipo}:${d.tipo === "OUTRO" ? d.nome : ""}`;
    if (vistos.has(grupo)) continue;
    vistos.add(grupo);
    if (d.colaborador?.situacao === "DESLIGADO") continue;
    if (!d.validade || d.validade > somarDias(hoje, 30)) continue;
    const tipo: TipoAlerta = d.tipo === "ASO" ? "ASO_VENCENDO" : "DOCUMENTO_VENCENDO";
    const dono = d.colaborador?.nome ?? "empresa";
    lista.push({
      chave: `${tipo}:${d.id}`,
      tipo,
      titulo: `${d.validade < hoje ? "Vencido" : "A vencer"}: ${ROTULO_TIPO_DOCUMENTO[d.tipo]} · ${dono}`,
      descricao: `${d.nome} · validade ${formatarData(d.validade)}.`,
      vencimento: d.validade,
      colaboradorId: d.colaboradorId ?? undefined,
      referenciaTipo: "Documento",
      referenciaId: d.id,
    });
  }

  // Obrigações: vencimentos de 7 dias atrás até 5 dias à frente
  const daUf = criarFeriados(feriados.map((f) => f.data));
  const mesAtual = mesDeData(hoje);
  for (const o of obrigacoes) {
    for (const m of [somarMeses(mesAtual, -1), mesAtual, somarMeses(mesAtual, 1)]) {
      for (const v of vencimentosNoMes(o, m, daUf)) {
        if (v.vencimento < somarDias(hoje, -7) || v.vencimento > somarDias(hoje, 5)) continue;
        lista.push({
          chave: `OBRIGACAO:${o.id}:${paraIso(v.vencimento)}`,
          tipo: "OBRIGACAO",
          titulo: o.descricao,
          descricao: `Competência ${formatarCompetenciaDb(v.competencia)}.`,
          vencimento: v.vencimento,
          referenciaTipo: "ObrigacaoConfig",
          referenciaId: o.id,
        });
      }
    }
  }

  // Remove repetições de chave (ex.: o mesmo vencimento visto por dois meses)
  return [...new Map(lista.map((a) => [a.chave, a])).values()];
}

/**
 * Sincroniza a tabela de alertas da empresa com os dados atuais:
 * cria os novos, atualiza os pendentes e conclui automaticamente os que deixaram de valer
 * (ex.: férias pagas). Obrigações nunca são concluídas automaticamente. Nada é apagado.
 */
export async function sincronizarAlertas(empresaId: string): Promise<{ criados: number; atualizados: number; resolvidos: number }> {
  const desejados = await alertasDesejados(empresaId);
  const existentes = await db.alerta.findMany({
    where: { empresaId, OR: [{ status: "PENDENTE" }, { chave: { in: desejados.map((d) => d.chave) } }] },
    select: { id: true, chave: true, status: true, titulo: true, descricao: true, vencimento: true, tipo: true },
  });
  const porChave = new Map(existentes.map((e) => [e.chave, e]));
  const chavesDesejadas = new Set(desejados.map((d) => d.chave));

  const novos = desejados.filter((d) => !porChave.has(d.chave));
  if (novos.length) {
    await db.alerta.createMany({
      data: novos.map((d) => ({ ...d, empresaId, descricao: d.descricao ?? null })),
      skipDuplicates: true,
    });
  }

  let atualizados = 0;
  for (const d of desejados) {
    const e = porChave.get(d.chave);
    if (!e || e.status !== "PENDENTE") continue;
    if (e.titulo !== d.titulo || (e.descricao ?? undefined) !== d.descricao || e.vencimento.getTime() !== d.vencimento.getTime()) {
      await db.alerta.update({ where: { id: e.id }, data: { titulo: d.titulo, descricao: d.descricao ?? null, vencimento: d.vencimento } });
      atualizados++;
    }
  }

  const resolver = existentes.filter((e) => e.status === "PENDENTE" && e.tipo !== "OBRIGACAO" && !chavesDesejadas.has(e.chave));
  if (resolver.length) {
    await db.alerta.updateMany({
      where: { id: { in: resolver.map((e) => e.id) }, status: "PENDENTE" },
      data: { status: "CONCLUIDO", concluidoEm: new Date(), concluidoPorId: null },
    });
  }
  return { criados: novos.length, atualizados, resolvidos: resolver.length };
}

/** Versão para chamar depois de uma alteração: falha na geração não desfaz a operação principal. */
export async function sincronizarAlertasEmpresa(empresaId: string) {
  try {
    await sincronizarAlertas(empresaId);
  } catch (e) {
    console.error("[alertas] falha ao sincronizar", empresaId, e);
  }
}
