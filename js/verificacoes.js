/* Verificações durante o preenchimento. "erro" bloqueia; "suspeita" aceita justificativa. */
(function (global) {
  'use strict';
  const { CAMPOS, campoVisivel, respondida } = global.Campos || require('./campos.js');
  const PROVAS_DOCUMENTAIS = ['prova_busca_e_apreensao', 'prova_intercpt_telefonica', 'prova_intercpt_telematica',
    'prova_laudopericial', 'prova_aia_ibama', 'prova_aia_icmbio', 'prova_aia_estadual', 'prova_aia_municipal',
    'prova_embargoamb', 'prova_coaf_rif', 'prova_georef']; // escolha provisória, a confirmar pela coordenação

  const inteiroNaoNegativo = (v) => /^\d+$/.test(String(v).trim());

  function penaEmDias(p) {
    if (p !== null && typeof p === 'object') return Number(p.anos || 0) * 365 + Number(p.meses || 0) * 30 + Number(p.dias || 0);
    return Number(p);
  }

  function dataValida(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 1500;
  }

  const numeroBR = (v) => typeof v === 'number' ? v
    : /^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(String(v).trim()) ? Number(String(v).trim().replace(/\./g, '').replace(',', '.')) : NaN;

  /** Mensagem de erro de formato, ou null. */
  function erroDeFormato(campo, v) {
    switch (campo.tipo) {
      case 'data': return dataValida(v) ? null : 'Data inexistente ou fora do formato.';
      case 'ano': return inteiroNaoNegativo(v) && +v >= 1500 && +v <= 2200 ? null : 'Informe o ano com 4 dígitos.';
      case 'inteiro': return inteiroNaoNegativo(v) ? null : 'Use um número inteiro, sem sinal negativo.';
      case 'pena': {
        const partes = typeof v === 'object' ? [v.anos, v.meses, v.dias].map((x) => x === '' || x == null ? 0 : x) : [v];
        return partes.every(inteiroNaoNegativo) ? null : 'Anos, meses e dias devem ser inteiros, sem sinal negativo.';
      }
      case 'dinheiro': {
        if (String(v).trim().toLowerCase() === 'não fixado') return null;
        const n = numeroBR(v);
        return n >= 0 ? null : 'Informe um valor (ex.: 1.500,00) ou "não fixado".';
      }
      case 'fracao': {
        const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(v).trim());
        return (m ? +m[2] > 0 : numeroBR(v) >= 0) ? null : 'Use uma fração (1/30) ou um número.';
      }
      case 'dummy':
      case 'opcoes': return campo.opcoes.some(([x]) => x === v) ? null : 'Opção inválida.';
      default: return null;
    }
  }

  const campoPorId = (nivel, id) => CAMPOS.find((c) => c.nivel === nivel && c.id === id);

  /** Todas as respostas aplicáveis: {caminho, campo, resposta, idReu, codigo}. */
  function percorrer(coleta) {
    const itens = [];
    const juntar = (nivel, respostas, base, idReu, codigo) => {
      for (const campo of CAMPOS.filter((c) => c.nivel === nivel)) {
        itens.push({ campo, idReu, codigo, caminho: `${base}.${campo.id}`, resposta: respostas[campo.id] });
      }
    };
    juntar('processo', coleta.processo, 'processo');
    for (const [idReu, reu] of Object.entries(coleta.reus)) {
      if (reu.nomeIndevido) continue;
      juntar('reu', reu.campos, `reu.${idReu}`, idReu);
      for (const [codigo, respostas] of Object.entries(reu.crimes)) {
        juntar('crime', respostas, `crime.${idReu}.${codigo}`, idReu, codigo);
      }
    }
    return itens;
  }

  function verificar(coleta, pacote, numero) {
    const alertas = [];
    const invalidos = new Set();
    const itens = percorrer(coleta);
    const porCaminho = new Map(itens.map((i) => [i.caminho, i]));
    const novo = (nivel, regra, mensagem, alvos, idReu, codigo) => {
      const assinatura = JSON.stringify(alvos.map((a) => {
        const r = porCaminho.get(a)?.resposta;
        return [a, r ? r.valor : null, r ? r.naoConsta : false];
      }));
      alertas.push({ chave: `${regra}|${idReu || ''}|${codigo || ''}`, nivel, mensagem, alvos, assinatura });
    };

    for (const { campo, caminho, resposta, idReu, codigo } of itens) {
      if (!resposta) continue;
      const temValor = resposta.valor !== null && resposta.valor !== undefined && resposta.valor !== '';
      if (!temValor) continue;
      const msg = resposta.naoConsta ? 'Há um valor e "não consta" ao mesmo tempo.' : erroDeFormato(campo, resposta.valor);
      if (msg) {
        invalidos.add(caminho);
        novo('erro', `formato:${campo.id}`, `${campo.rotulo}: ${msg}`, [caminho], idReu, codigo);
      }
    }

    /** Valor comparável: ausente, inválido ou "não consta" vira undefined. */
    const val = (caminho) => {
      const r = porCaminho.get(caminho)?.resposta;
      return !r || r.naoConsta || invalidos.has(caminho) || r.valor === '' || r.valor === null ? undefined : r.valor;
    };
    const ano = (v) => v === undefined ? undefined : Number(String(v).slice(0, 4));

    const pIni = 'processo.fato_ano_inicio', pFim = 'processo.fato_ano_fim';
    const [ini, fim] = [ano(val(pIni)), ano(val(pFim))];
    if (ini > fim) novo('suspeita', 'fato-ordem', 'O fato termina antes de começar.', [pIni, pFim]);
    const uf = val('processo.fato_local_estado'), cidade = val('processo.fato_local_cidade');
    if (uf !== undefined && cidade !== undefined && !(pacote.municipios[uf] || [])
      .some((m) => m.nome.toLowerCase() === String(cidade).trim().toLowerCase())) {
      novo('suspeita', 'cidade', 'A cidade não pertence ao estado escolhido.', ['processo.fato_local_estado', 'processo.fato_local_cidade']);
    }

    for (const [idReu, reu] of Object.entries(coleta.reus)) {
      if (reu.nomeIndevido) continue;
      const base = `reu.${idReu}`;
      const R = (id) => `${base}.${id}`;
      const alerta = (regra, mensagem, alvos, codigo) => novo('suspeita', regra, mensagem, alvos, idReu, codigo);
      const nome = reu.campos.reu?.valor || 'réu ' + idReu;

      // Cronologia: o ano do fato é comparado com a denúncia ou, na falta dela, com a sentença.
      const refDen = [R('denuncia_data_oferecimento'), R('denuncia_data_recebimento')].find((c) => val(c) !== undefined);
      const ref = refDen || (val('processo.sentenca_data') !== undefined ? 'processo.sentenca_data' : null);
      const alvoFato = fim !== undefined ? pFim : ini !== undefined ? pIni : null;
      if (ref && alvoFato) {
        const posteriores = [pIni, pFim].filter((c) => ano(val(c)) > ano(val(ref)));
        if (posteriores.length) {
          alerta('fato-denuncia', `O fato aparece depois da ${refDen ? 'denúncia' : 'sentença'} (${nome}).`, [...posteriores, ref]);
        }
      }
      const cadeia = [[R('denuncia_data_oferecimento'), 'oferecimento da denúncia'], [R('denuncia_data_recebimento'), 'recebimento da denúncia'],
        ['processo.sentenca_data', 'sentença'], ['processo.sentenca_data_publicacao', 'publicação']].filter(([c]) => val(c) !== undefined);
      for (let i = 1; i < cadeia.length; i++) {
        const [a, na] = cadeia[i - 1], [b, nb] = cadeia[i];
        if (val(a) > val(b)) alerta(`datas:${na}>${nb}`, `A data de ${na} é posterior à de ${nb} (${nome}).`, [a, b]);
      }

      const nasc = val(R('reu_data_nascimento'));
      let idadeCalculada;
      if (nasc !== undefined && refDen) {
        const d = val(refDen);
        idadeCalculada = ano(d) - ano(nasc) - (d.slice(5) < nasc.slice(5) ? 1 : 0);
      }
      const informada = val(R('reu_idade_denuncia'));
      if ([idadeCalculada, informada === undefined ? undefined : Number(informada)].some((x) => x < 18 || x > 90)) {
        alerta('idade', `Idade na denúncia menor que 18 ou maior que 90 (${nome}).`,
          [R('reu_idade_denuncia'), R('reu_data_nascimento'), ...(refDen ? [refDen] : [])]);
      }

      const crimes = Object.keys(reu.crimes);
      const K = (codigo, id) => `crime.${idReu}.${codigo}.${id}`;
      const positivo = (c) => { const v = val(c); return v !== undefined && penaEmDias(v) > 0; };
      if (val(R('reu_tipo')) === 1) {
        const alvos = ['reu_escolaridade', 'reu_data_nascimento'].map(R).filter((c) => val(c) !== undefined)
          .concat(['prisao_flagrante', 'prisao_cautelar_preventiva', 'prisao_cautelar_temporaria', 'cond_prisao', 'cond_prisao_dias'].map(R).filter(positivo))
          .concat(crimes.flatMap((c) => [K(c, 'cond_prisao'), K(c, 'pena_prisao')]).filter(positivo));
        if (alvos.length) alerta('pj', `Pessoa jurídica com campo próprio de pessoa física (${nome}).`, [R('reu_tipo'), ...alvos]);
      }

      for (const codigo of crimes) {
        const k = (id) => val(K(codigo, id));
        const rotulo = `${codigo}, ${nome}`;
        if (k('cond') === 1 && k('den') === 0) alerta('fora-denuncia', `Condenação por crime fora da denúncia (${rotulo}). Confira se houve nova classificação.`, [K(codigo, 'cond'), K(codigo, 'den')], codigo);
        if (k('cond') === 1 && k('presc') === 1) alerta('cond-presc', `Condenação e prescrição no mesmo crime (${rotulo}).`, [K(codigo, 'cond'), K(codigo, 'presc')], codigo);
        const pj = val(R('reu_tipo')) === 1;
        const semPrisao = k('cond_prisao') === 0 || (pj && k('cond_prisao') === undefined);
        const temDetalhe = positivo(K(codigo, 'pena_prisao')) || positivo(K(codigo, 'dias_multa'));
        if (k('cond') === 1 && semPrisao && k('cond_multa') === 0 && !temDetalhe) alerta('sem-pena', `Condenação sem nenhuma pena (${rotulo}).`, [K(codigo, 'cond'), K(codigo, 'cond_prisao'), K(codigo, 'cond_multa')], codigo);
        const penas = ['cond_prisao', 'cond_multa', 'pena_prisao', 'dias_multa'].map((id) => K(codigo, id)).filter(positivo);
        if (k('cond') === 0 && penas.length) alerta('pena-sem-cond', `Pena registrada sem condenação (${rotulo}).`, [K(codigo, 'cond'), ...penas], codigo);
      }
      const penasTotais = ['cond_prisao', 'cond_prisao_dias', 'cond_multa', 'cond_multa_dias_multa'].map(R).filter(positivo);
      if (penasTotais.length && crimes.length && crimes.every((c) => val(K(c, 'cond')) === 0)) {
        alerta('pena-sem-cond', `Pena total registrada sem condenação em nenhum crime (${nome}).`, [...penasTotais, ...crimes.map((c) => K(c, 'cond'))]);
      }
      for (const [id, tipo, texto] of [['cond_prisao', 'exclui-prisao', 'prisão'], ['cond_multa', 'exclui-multa', 'multa']]) {
        const com = crimes.filter((c) => val(K(c, id)) === 1);
        if (val(R(id)) === 0 && com.length) {
          novo('erro', tipo, `O total diz que não houve ${texto}, mas há ${texto} em um crime (${nome}).`, [R(id), ...com.map((c) => K(c, id))], idReu);
        }
      }

      // Detalhe de pena preenchido enquanto o campo que o controla diz "Não".
      const temPena = (c) => {
        const v = val(c);
        if (v === undefined) return false;
        if (typeof v === 'object' || typeof v === 'number') return penaEmDias(v) > 0;
        return !['0', '0,00', 'não fixado'].includes(String(v).trim().toLowerCase());
      };
      const pares = [[R('cond_prisao'), R('cond_prisao_dias')], [R('cond_multa'), R('cond_multa_dias_multa')],
        [R('cond_multa'), R('cond_multa_salario_minimo')],
        ...crimes.flatMap((c) => [[K(c, 'cond_prisao'), K(c, 'pena_prisao')], [K(c, 'cond_multa'), K(c, 'dias_multa')]])];
      for (const [controle, detalhe] of pares) {
        if (val(controle) === 0 && temPena(detalhe)) {
          const rotulo = porCaminho.get(detalhe).campo.rotulo;
          novo('erro', `exclui-detalhe:${detalhe}`, `"${rotulo}" está preenchido, mas a resposta que o controla é "Não" (${nome}). Corrija um dos dois.`,
            [controle, detalhe], idReu);
        }
      }

      const comb = val(R('penas_combinacao')), total = val(R('cond_prisao_dias'));
      const comPrisao = crimes.filter((c) => val(K(c, 'cond')) === 1 && val(K(c, 'cond_prisao')) !== 0);
      if (['material', 'formal', 'continuado'].includes(comb) && total !== undefined && comPrisao.length
        && comPrisao.every((c) => val(K(c, 'pena_prisao')) !== undefined)) {
        const partes = comPrisao.map((c) => penaEmDias(val(K(c, 'pena_prisao'))));
        const soma = partes.reduce((a, b) => a + b, 0), t = penaEmDias(total);
        if (comb === 'material' ? t !== soma : t < Math.max(...partes) || t > soma) {
          alerta('total', `Pena total de ${t} dias não combina com as penas por crime (${partes.join(' + ')}) (${nome}).`,
            [R('cond_prisao_dias'), R('penas_combinacao'), ...comPrisao.map((c) => K(c, 'pena_prisao'))]);
        }
      }

      if (val(R('prova_laudopericial_emissor')) !== undefined && val(R('prova_laudopericial')) === 0) {
        alerta('emissor', `Há emissor de laudo, mas o laudo está como "Não" (${nome}).`, [R('prova_laudopericial'), R('prova_laudopericial_emissor')]);
      }
      const marcadas = PROVAS_DOCUMENTAIS.map(R).filter((c) => val(c) === 1);
      const totalProvas = val(R('prova_totaldeprovasjuntadas'));
      if (totalProvas !== undefined && Number(totalProvas) < marcadas.length) {
        alerta('min-provas', `Total de provas (${totalProvas}) menor que as ${marcadas.length} marcadas como "Sim" (${nome}).`,
          [R('prova_totaldeprovasjuntadas'), ...marcadas]);
      }
    }
    return alertas;
  }

  function exigeTrechoAgora(campo, resposta) {
    if (!campo.exigeTrecho || !resposta || resposta.naoConsta || !respondida(resposta)) return false;
    const v = resposta.valor;
    if (campo.tipo === 'dummy') return v === 1;
    if (campo.id === 'penas_combinacao') return v !== 'nao_se_aplica';
    if (campo.tipo === 'pena') return penaEmDias(v) > 0;
    return !['0', 'não fixado'].includes(String(v).trim().toLowerCase());
  }

  function pendencias(coleta, pacote, numero) {
    const faltando = [], semTrecho = [];
    for (const { campo, caminho, resposta, idReu, codigo } of percorrer(coleta)) {
      if (!campoVisivel(campo, coleta, idReu, codigo)) continue;
      if (!respondida(resposta)) faltando.push(caminho);
      else if (exigeTrechoAgora(campo, resposta) && !(resposta.trechos || []).length) semTrecho.push(caminho);
    }
    for (const [idReu, reu] of Object.entries(coleta.reus)) {
      if (!reu.nomeIndevido && !Object.keys(reu.crimes).length) faltando.push(`reu.${idReu}.crimes`);
    }
    const alertas = verificar(coleta, pacote, numero);
    const semJustificativa = alertas.filter((a) => {
      const j = coleta.justificativas[a.chave];
      return a.nivel === 'suspeita' && !(j && j.assinatura === a.assinatura && j.texto.trim());
    });
    return { faltando, semTrecho, erros: alertas.filter((a) => a.nivel === 'erro'), semJustificativa };
  }

  const podeEnviar = (coleta, pacote, numero) =>
    Object.values(pendencias(coleta, pacote, numero)).every((lista) => !lista.length);

  const api = { penaEmDias, verificar, pendencias, podeEnviar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Verificacoes = api;
})(globalThis);
