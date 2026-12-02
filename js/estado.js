/* Coleta: criação, rascunho local, exportação e respostas já codificadas. */
(function (global) {
  'use strict';
  const { VERSAO_FORMULARIO, campoVisivel } = global.Campos || require('./campos.js');
  const V = global.Verificacoes || require('./verificacoes.js');

  const resposta = (valor, origem = 'manual') => ({ valor, naoConsta: false, trechos: [], origem });
  const respostas = (objeto, origem) => Object.fromEntries(Object.entries(objeto || {}).map(
    ([k, v]) => [k, resposta(v !== null && typeof v === 'object' ? { ...v } : v, origem)]));
  const novoReu = (campos = {}) => ({ campos, crimes: {}, nomeIndevido: false, justificativaInclusao: '' });

  function novaColeta(processo) {
    return { processo: respostas(processo.prefill, 'prefill'),
      reus: Object.fromEntries(processo.reus.map((r) => [r.id, novoReu(respostas(r.prefill, 'prefill'))])),
      justificativas: {}, problemas: [], observacoes: '', temEmbargos: processo.decisoes.some((d) => d.tipo === 'embargos') };
  }

  function coletaDeReferencia(processo) {
    const ref = processo.referencia || { processo: {}, reus: {} };
    return { processo: respostas(ref.processo, 'referencia'),
      reus: Object.fromEntries(processo.reus.map((r) => {
        const dados = ref.reus[r.id] || { campos: {}, crimes: {} };
        const reu = novoReu(respostas(dados.campos, 'referencia'));
        reu.crimes = Object.fromEntries(Object.entries(dados.crimes).map(([c, o]) => [c, respostas(o, 'referencia')]));
        return [r.id, reu];
      })),
      justificativas: {}, problemas: [], observacoes: '', temEmbargos: processo.decisoes.some((d) => d.tipo === 'embargos') };
  }

  const comparavel = (v) => String(v).trim().replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  function divergencias(processo) {
    const ref = processo.referencia;
    if (!ref) return [];
    const pares = Object.entries(processo.prefill).map(([campo, v]) => ({ campo, raspagem: v, planilha: ref.processo[campo] }))
      .concat(processo.reus.flatMap((r) => Object.entries(r.prefill).map(
        ([campo, v]) => ({ campo, reuId: r.id, raspagem: v, planilha: ref.reus[r.id]?.campos[campo] }))));
    return pares.filter((p) => p.planilha !== undefined && comparavel(p.planilha) !== comparavel(p.raspagem));
  }

  function relatorioReferencia(pacote) {
    return pacote.processos.filter((p) => p.referencia).map((p) => {
      const coleta = coletaDeReferencia(p);
      return { numero: p.numero, alertas: V.verificar(coleta, pacote, p.numero),
        faltando: V.pendencias(coleta, pacote, p.numero).faltando, divergencias: divergencias(p) };
    });
  }

  function hash(texto) {
    let h = 2166136261;
    for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }

  /** Muda se o texto, o prefill, os réus ou o formulário mudarem: posições de trechos deixam de valer. */
  function chaveRascunho(pacote, numero) {
    const p = pacote.processos.find((x) => x.numero === numero);
    const dono = pacote.estagiario ? `:${pacote.estagiario}` : '';
    return `coleta:${VERSAO_FORMULARIO}:${numero}:${hash(JSON.stringify([p.prefill, p.reus, p.decisoes]))}${dono}`;
  }

  function salvar(armazenamento, chave, coleta) {
    try {
      armazenamento.setItem(chave, JSON.stringify(coleta));
      return true;
    } catch (e) {
      return false;
    }
  }

  function carregar(armazenamento, chave) {
    try {
      const c = JSON.parse(armazenamento.getItem(chave));
      if (!(c && c.processo && c.reus && c.justificativas && c.problemas)) return null;
      c.observacoes = String(c.observacoes ?? ''); // rascunhos anteriores ao campo
      return c;
    } catch (e) {
      return null;
    }
  }

  /** Rascunho mais recente do mesmo processo guardado sob outra versão do pacote ou do formulário. */
  function rascunhoAnterior(armazenamento, pacote, numero) {
    try {
      const atual = chaveRascunho(pacote, numero);
      const achados = [];
      for (let i = 0; i < armazenamento.length; i++) {
        const chave = armazenamento.key(i);
        const partes = String(chave).split(':');
        if (chave !== atual && partes[0] === 'coleta' && partes[2] === numero && (partes[4] || '') === (pacote.estagiario || '')) {
          const c = carregar(armazenamento, chave);
          if (c) achados.push(c);
        }
      }
      return achados.sort((a, b) => String(b.salvoEm || '').localeCompare(String(a.salvoEm || '')))[0] || null;
    } catch (e) {
      return null;
    }
  }

  /** Traz um rascunho anterior para o pacote atual. Trecho cuja posição deixou de bater é descartado e contado. */
  function reaproveitar(antiga, processo) {
    const copia = JSON.parse(JSON.stringify(antiga));
    const coleta = novaColeta(processo);
    let trechosPerdidos = 0;
    const juntar = (destino, origem) => {
      for (const [id, r] of Object.entries(origem)) {
        if (r.origem === 'prefill' && destino[id]) continue; // vale o dado atual do pacote
        r.trechos = (r.trechos || []).filter((t) => {
          const vale = processo.decisoes.find((d) => d.id === t.decisaoId)?.texto.slice(t.inicio, t.fim) === t.texto;
          if (!vale) trechosPerdidos++;
          return vale;
        });
        destino[id] = r;
      }
    };
    juntar(coleta.processo, copia.processo);
    let extra = 0;
    for (const reuAntigo of Object.values(copia.reus)) {
      const nome = comparavel(reuAntigo.campos.reu?.valor ?? '');
      const par = processo.reus.find((r) => comparavel(r.nome) === nome);
      let destino = par && coleta.reus[par.id];
      if (!destino) {
        do { extra++; } while (coleta.reus[`novo-${extra}`]);
        destino = coleta.reus[`novo-${extra}`] = novoReu();
        destino.justificativaInclusao = reuAntigo.justificativaInclusao || 'Estava no rascunho anterior e não está no pacote atual.';
      }
      juntar(destino.campos, reuAntigo.campos);
      for (const [codigo, respostasDoCrime] of Object.entries(reuAntigo.crimes)) {
        juntar(destino.crimes[codigo] = {}, respostasDoCrime);
      }
      destino.nomeIndevido = reuAntigo.nomeIndevido;
    }
    // Justificativas não são trazidas: os alertas são conferidos de novo.
    coleta.problemas = copia.problemas;
    coleta.observacoes = String(copia.observacoes ?? '');
    return { coleta, trechosPerdidos };
  }

  /** Decisão aberta de início: o mérito mais recente; sem mérito, a extinção; sem ambos, a última que não é embargos. */
  function decisaoInicial(processo) {
    const emOrdem = [...processo.decisoes].sort((a, b) => String(a.publicacao || '').localeCompare(String(b.publicacao || '')));
    const ultima = (aceita) => emOrdem.filter(aceita).pop();
    return (ultima((d) => d.tipo === 'merito') || ultima((d) => d.tipo === 'extincao')
      || ultima((d) => d.tipo !== 'embargos') || emOrdem.pop()).id;
  }

  /**
   * Pacote ou versão do formulário novos mudam a chave do rascunho. Traz o trabalho anterior para a chave atual,
   * para que não fique de fora das cópias e entregas. Nunca substitui um rascunho atual.
   */
  function migrarAnteriores(armazenamento, pacote) {
    const recuperados = [], naoGravados = [];
    let trechosPerdidos = 0;
    for (const processo of pacote.processos) {
      const chave = chaveRascunho(pacote, processo.numero);
      if (carregar(armazenamento, chave)) continue;
      const anterior = rascunhoAnterior(armazenamento, pacote, processo.numero);
      if (!anterior) continue;
      const r = reaproveitar(anterior, processo);
      const coleta = { ...r.coleta, salvoEm: anterior.salvoEm };
      trechosPerdidos += r.trechosPerdidos;
      if (salvar(armazenamento, chave, coleta)) recuperados.push(processo.numero);
      else naoGravados.push({ numero: processo.numero, coleta });
    }
    return { recuperados, naoGravados, trechosPerdidos };
  }

  /** Rótulo na tela: posição na fila da pessoa. O idCaso é igual nos dois pacotes e revelaria a leitura em dupla. */
  function rotuloCaso(pacote, numero) {
    const i = pacote.processos.findIndex((p) => p.numero === numero);
    return `${i + 1} de ${pacote.processos.length} · ${numero}`;
  }

  function validarPacote(p) {
    if (!p || p.versaoPacote !== 1 || !Array.isArray(p.processos) || !p.processos.length) {
      return 'Este arquivo não é um pacote de dados deste site.';
    }
    const completo = p.processos.every((x) => x && x.numero && x.prefill && Array.isArray(x.reus) && Array.isArray(x.decisoes) && x.decisoes.length);
    return completo && Array.isArray(p.crimes) && Array.isArray(p.ufs) && p.municipios ? null : 'O pacote está incompleto.';
  }

  /** Texto digitado → valor guardado. O que não der para interpretar é mantido, para a verificação apontar. */
  function lerValor(tipo, texto) {
    const t = String(texto).trim();
    if (!t) return null;
    if (tipo === 'data') {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
      return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t;
    }
    return (tipo === 'ano' || tipo === 'inteiro') && /^\d+$/.test(t) ? Number(t) : t;
  }

  function mostrarValor(tipo, valor) {
    if (valor === null || valor === undefined) return '';
    const m = tipo === 'data' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : String(valor);
  }

  function exportar(pacote, colecoes) {
    const processos = Object.entries(colecoes).map(([numero, original]) => {
      const p = pacote.processos.find((x) => x.numero === numero);
      const coleta = JSON.parse(JSON.stringify(original));
      const conjuntos = Object.values(coleta.reus).flatMap((r) => [r.campos, ...Object.values(r.crimes)]);
      for (const conjunto of conjuntos) {
        for (const id of ['cond_prisao_dias', 'pena_prisao']) {
          const r = conjunto[id];
          if (r && !r.naoConsta && r.valor !== null && r.valor !== '') r.penaTotalDias = V.penaEmDias(r.valor);
        }
      }
      const uf = coleta.processo.fato_local_estado?.valor;
      const cidade = String(coleta.processo.fato_local_cidade?.valor ?? '').trim().toLowerCase();
      return { numero, idCaso: p.idCaso, coleta,
        codigos: { fato_local_estado_ibge: pacote.ufs.find((u) => u.sigla === uf)?.codigo ?? null,
          fato_local_cidade_ibge: (pacote.municipios[uf] || []).find((m) => m.nome.toLowerCase() === cidade)?.codigo ?? null },
        pendencias: V.pendencias(original, pacote, numero) };
    });
    return { versaoFormulario: VERSAO_FORMULARIO, exportadoEm: new Date().toISOString(), processos };
  }

  const VERSAO_ARQUIVO = 1;

  /** Conteúdo do trabalho, sem a hora da última gravação. */
  function assinaturaDeTrabalho(coleta) {
    const { salvoEm, ...resto } = coleta;
    return JSON.stringify(resto);
  }

  const semTrabalho = (coleta, processo) => assinaturaDeTrabalho(coleta) === assinaturaDeTrabalho(novaColeta(processo));

  const cabecalho = (tipo, pacote) => ({ tipo, versaoArquivo: VERSAO_ARQUIVO, versaoFormulario: VERSAO_FORMULARIO,
    estagiario: pacote.estagiario ?? null, salvoEm: new Date().toISOString() });

  /** Cópia temporária: leva o trabalho como está, com pendências e erros. */
  function criarCopia(pacote, colecoes) {
    return { ...cabecalho('copia', pacote), rascunhos: Object.fromEntries(Object.entries(colecoes).map(
      ([numero, coleta]) => [numero, { chave: chaveRascunho(pacote, numero), coleta: JSON.parse(JSON.stringify(coleta)) }])) };
  }

  const coletaValida = (c) => !!(c && c.processo && c.reus && c.justificativas && c.problemas
    && Object.values(c.reus).every((r) => r && r.campos && r.crimes));

  function planejarRetomada(pacote, arquivo, locais) {
    if (arquivo?.tipo === 'entrega') return { erro: 'Este é um arquivo de entrega. Para retomar, escolha um arquivo que começa com "copia_".' };
    if (arquivo?.tipo !== 'copia') return { erro: 'Este arquivo não é uma cópia salva pelo site.' };
    if (arquivo.versaoArquivo !== VERSAO_ARQUIVO) return { erro: 'Esta cópia usa um formato que esta versão do site não conhece.' };
    if (arquivo.estagiario !== (pacote.estagiario ?? null)) return { erro: 'Esta cópia é de outro estagiário ou de outro pacote.' };
    const rascunhos = Object.entries(arquivo.rascunhos || {});
    if (!rascunhos.length || !rascunhos.every(([, r]) => r && coletaValida(r.coleta))) return { erro: 'A cópia está incompleta ou danificada.' };
    const itens = [], ignorados = [];
    for (const [numero, { chave, coleta: guardada }] of rascunhos) {
      const processo = pacote.processos.find((p) => p.numero === numero);
      if (!processo) { ignorados.push(numero); continue; }
      let coleta = JSON.parse(JSON.stringify(guardada)), trechosPerdidos = 0, refazerJustificativas = false;
      coleta.observacoes = String(coleta.observacoes ?? '');
      if (chave !== chaveRascunho(pacote, numero)) {
        const recuperada = reaproveitar(guardada, processo);
        refazerJustificativas = Object.keys(guardada.justificativas).length > 0;
        coleta = { ...recuperada.coleta, salvoEm: guardada.salvoEm };
        trechosPerdidos = recuperada.trechosPerdidos;
      }
      const local = locais[numero];
      let situacao = 'novo';
      if (local && assinaturaDeTrabalho(local) === assinaturaDeTrabalho(coleta)) situacao = 'igual';
      else if (local && !semTrabalho(local, processo)) {
        const daCopia = coleta.salvoEm || arquivo.salvoEm;
        situacao = local.salvoEm && daCopia && local.salvoEm <= daCopia ? 'substitui_mais_antigo' : 'substitui_mais_novo';
      }
      itens.push({ numero, situacao, coleta, trechosPerdidos, refazerJustificativas });
    }
    return itens.length ? { itens, ignorados } : { erro: 'Nenhum processo desta cópia está no pacote carregado.' };
  }

  function criarEntrega(pacote, colecoes) {
    const incluidos = [], deFora = [], situacoes = {};
    for (const processo of pacote.processos) {
      const { numero } = processo;
      const coleta = colecoes[numero];
      if (coleta && V.podeEnviar(coleta, pacote, numero)) situacoes[numero] = 'completo';
      else if (coleta?.problemas.some((p) => p.impedeLeitura)) situacoes[numero] = 'problema';
      else if (!coleta || semTrabalho(coleta, processo)) { deFora.push({ numero, motivo: 'sem preenchimento' }); continue; }
      else {
        const p = V.pendencias(coleta, pacote, numero);
        deFora.push({ numero, motivo: `faltam ${p.faltando.length} respostas e ${p.semTrecho.length} trechos; `
          + `${p.erros.length} erros; ${p.semJustificativa.length} justificativas` });
        continue;
      }
      incluidos.push(numero);
    }
    if (!incluidos.length) return { arquivo: null, incluidos, deFora };
    const { processos } = exportar(pacote, Object.fromEntries(incluidos.map((n) => [n, colecoes[n]])));
    return { arquivo: { ...cabecalho('entrega', pacote),
      processos: processos.map((p) => ({ ...p, situacao: situacoes[p.numero] })) }, incluidos, deFora };
  }

  function nomeArquivo(tipo, pacote, quando = new Date()) {
    const d = (n) => String(n).padStart(2, '0');
    const pessoa = String(pacote.estagiario || 'piloto').replace(/[^\p{L}\p{N}]+/gu, '-');
    return `${tipo}_${pessoa}_${quando.getFullYear()}-${d(quando.getMonth() + 1)}-${d(quando.getDate())}_${d(quando.getHours())}${d(quando.getMinutes())}.json`;
  }

  const api = { migrarAnteriores, rotuloCaso, hash, semTrabalho, assinaturaDeTrabalho, criarCopia, planejarRetomada, criarEntrega, nomeArquivo, resposta, novoReu, novaColeta, coletaDeReferencia, divergencias, relatorioReferencia,
    chaveRascunho, salvar, carregar, validarPacote, exportar, lerValor, mostrarValor, rascunhoAnterior, reaproveitar, decisaoInicial, campoVisivel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Estado = api;
})(globalThis);
