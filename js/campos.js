/* Perguntas do formulário. Mudanças aqui exigem nova VERSAO_FORMULARIO. */
(function (global) {
  'use strict';
  const VERSAO_FORMULARIO = '1.0';
  const SIM_NAO = [[0, 'Não'], [1, 'Sim']];
  const campos = [];
  function add(nivel, grupo, id, rotulo, tipo, ajuda, extra = {}) {
    campos.push({ id, nivel, grupo, rotulo, tipo, ajuda, aceitaNaoConsta: true, exigeTrecho: false,
      ...(tipo === 'dummy' ? { opcoes: SIM_NAO } : {}), ...extra });
  }
  const fixo = { aceitaNaoConsta: false };
  const P = (...a) => add('processo', ...a);
  const R = (...a) => add('reu', ...a);
  const C = (...a) => add('crime', ...a);

  P('Identificação', 'processo', 'Número do processo', 'texto', 'Número CNJ.', fixo);
  P('Identificação', 'processo_ano', 'Ano de distribuição', 'ano', 'AAAA.');
  P('Tribunal de origem', 'tribunal_regional', 'Tribunal Regional Federal', 'opcoes', 'TRF de origem da ação penal.',
    { opcoes: [1, 2, 3, 4, 5, 6].map((n) => ['TRF' + n, 'TRF' + n]) });
  P('Tribunal de origem', 'tribunal', 'Tribunal ou seção judiciária', 'texto', 'TRF ou JF-UF, por exemplo JFES.');
  P('Tribunal de origem', 'tribunal_jurisdicao', 'Grau de jurisdição', 'opcoes', 'Grau de origem da ação.',
    { opcoes: [[0, '1º grau'], [1, '2º grau']] });
  P('Tribunal de origem', 'tribunal_origem', 'Vara de origem', 'texto', 'Órgão julgador da ação penal.');
  P('Datas da sentença', 'sentenca_data', 'Data da sentença', 'data', 'Data da decisão codificada.', { grupoGrifo: 'datas' });
  P('Datas da sentença', 'sentenca_data_publicacao', 'Data de publicação', 'data', 'Publicação da sentença.', { grupoGrifo: 'datas' });
  P('Datas da sentença', 'embargos_mudaram', 'Os embargos mudaram alguma resposta?', 'dummy', 'Compare com a aba dos embargos.', { somenteComEmbargos: true });
  P('Fato', 'fato_ano_inicio', 'Ano de início do fato', 'ano', 'AAAA.', { grupoGrifo: 'datas' });
  P('Fato', 'fato_ano_fim', 'Ano de fim do fato', 'ano', 'AAAA. Se o fato ocorreu num só ano, repita.', { grupoGrifo: 'datas' });
  P('Fato', 'fato_local_estado', 'Estado do fato', 'uf', 'Estado onde ocorreu o fato.');
  P('Fato', 'fato_local_cidade', 'Cidade do fato', 'cidade', 'Escolha o estado primeiro.');
  P('Fato', 'fato_local_unidadesamb', 'Ocorreu em unidade de conservação?', 'dummy', '');

  R('Réu', 'reu', 'Nome do réu', 'texto', '', fixo);
  R('Réu', 'reu_tipo', 'Tipo de pessoa', 'opcoes', '', { ...fixo, opcoes: [[0, 'Pessoa física'], [1, 'Pessoa jurídica']] });
  R('Réu', 'reu_dpu', 'Representado pela DPU?', 'dummy', 'Defensoria Pública da União.');
  const pf = { somentePF: true };
  R('Réu', 'reu_data_nascimento', 'Data de nascimento', 'data', '', pf);
  R('Réu', 'reu_idade_denuncia', 'Idade na denúncia', 'inteiro', 'Em anos.', pf);
  R('Réu', 'reu_escolaridade', 'Escolaridade', 'opcoes', '', { ...pf, opcoes: ['Sem instrução/analfabeto',
    'Fundamental incompleto', 'Fundamental completo', 'Médio incompleto', 'Médio completo', 'Superior incompleto',
    'Superior completo', 'Pós-graduação incompleta', 'Pós-graduação completa'].map((t, i) => [i, t]) });
  R('Réu', 'reu_profissao', 'Profissão', 'texto', '', pf);
  R('Denúncia', 'denuncia_data_oferecimento', 'Data de oferecimento da denúncia', 'data', '', { grupoGrifo: 'datas' });
  R('Denúncia', 'denuncia_data_recebimento', 'Data de recebimento da denúncia', 'data', '', { grupoGrifo: 'datas' });

  const prova = (id, rotulo, tipo = 'dummy', extra = {}) =>
    R('Provas', id, rotulo, tipo, '', { exigeTrecho: true, grupoGrifo: 'provas', ...extra });
  prova('prova_confissao', 'O réu confessou?');
  R('Provas', 'anpp', 'ANPP', 'dummy', 'Acordo de não persecução penal.', { grupoGrifo: 'resultado' });
  prova('prova_colabpremiada', 'Acordo de colaboração premiada?');
  prova('prova_busca_e_apreensao', 'Mandado de busca e apreensão?');
  prova('prova_intercpt_telefonica', 'Interceptação telefônica?');
  prova('prova_intercpt_telematica', 'Interceptação telemática?');
  prova('prova_depoimentos', 'Número de depoimentos', 'inteiro');
  prova('prova_laudopericial', 'Laudo técnico pericial?');
  prova('prova_laudopericial_emissor', 'Emissor do laudo', 'texto',
    { dependeDe: { campo: 'prova_laudopericial', valor: 1 } });
  prova('prova_aia_ibama', 'Auto de infração do IBAMA?');
  prova('prova_aia_icmbio', 'Auto de infração do ICMBio?');
  prova('prova_aia_estadual', 'Auto de infração de órgão estadual?');
  prova('prova_aia_municipal', 'Auto de infração de órgão municipal?');
  prova('prova_embargoamb', 'Termo de embargo ou interdição?');
  prova('prova_coaf_rif', 'Relatório de inteligência do COAF?');
  prova('prova_georef', 'Prova de geoprocessamento ou sensoriamento remoto?');
  prova('prova_totaldeprovasjuntadas', 'Total de provas juntadas', 'inteiro');

  const prisao = (id, rotulo) => R('Prisão', id, rotulo, 'dummy', '', { somentePF: true, exigeTrecho: true, grupoGrifo: 'prisao' });
  prisao('prisao_flagrante', 'Prisão em flagrante?');
  prisao('prisao_cautelar_preventiva', 'Prisão preventiva?');
  prisao('prisao_cautelar_temporaria', 'Prisão temporária?');

  const pena = { exigeTrecho: true, grupoGrifo: 'resultado' };
  R('Pena total do réu', 'cond_prisao', 'Condenado a pena de prisão?', 'dummy', '', { ...pena, somentePF: true });
  R('Pena total do réu', 'cond_prisao_dias', 'Duração total da prisão', 'pena', 'Como aparece na sentença.',
    { ...pena, somentePF: true, dependeDe: { campo: 'cond_prisao', valor: 1 } });
  R('Pena total do réu', 'cond_multa', 'Condenado a multa?', 'dummy', '', pena);
  const comMulta = { ...pena, dependeDe: { campo: 'cond_multa', valor: 1 } };
  R('Pena total do réu', 'cond_multa_dias_multa', 'Total de dias-multa', 'inteiro', '', comMulta);
  R('Pena total do réu', 'cond_multa_salario_minimo', 'Fração do salário mínimo', 'fracao', 'Por exemplo 1/30.', comMulta);
  R('Pena total do réu', 'cond_conv_direitos', 'Convertida em restritiva de direitos?', 'dummy', '', pena);
  R('Pena total do réu', 'reparacao', 'Reparação de danos (R$)', 'dinheiro', 'Valor, 0 ou "não fixado".', pena);
  R('Pena total do réu', 'penas_combinacao', 'Como as penas foram combinadas?', 'opcoes', '', { ...pena,
    opcoes: [['material', 'Concurso material'], ['formal', 'Concurso formal'], ['continuado', 'Crime continuado'],
      ['mista', 'Mais de uma forma'], ['nao_se_aplica', 'Não se aplica']] });

  C('Crime', 'den', 'Está na denúncia?', 'dummy', '', { exigeTrecho: true, grupoGrifo: 'crimes' });
  C('Crime', 'cond', 'Réu condenado por este crime?', 'dummy', '', pena);
  C('Crime', 'presc', 'Prescrição reconhecida?', 'dummy', '', pena);
  const seCond = { ...pena, dependeDe: { campo: 'cond', valor: 1 } };
  C('Crime', 'cond_prisao', 'Pena de prisão neste crime?', 'dummy', '', { ...seCond, somentePF: true });
  C('Crime', 'pena_prisao', 'Duração da prisão neste crime', 'pena', '', { ...pena, somentePF: true, dependeDe: { campo: 'cond_prisao', valor: 1 } });
  C('Crime', 'cond_multa', 'Multa neste crime?', 'dummy', '', seCond);
  C('Crime', 'dias_multa', 'Dias-multa neste crime', 'inteiro', '', { ...pena, dependeDe: { campo: 'cond_multa', valor: 1 } });

  const respondida = (r) => !!r && (r.naoConsta || (r.valor !== null && r.valor !== undefined && r.valor !== ''));

  function respostasDe(campo, coleta, idReu, codigo) {
    if (campo.nivel === 'processo') return coleta.processo;
    const reu = coleta.reus[idReu];
    return campo.nivel === 'reu' ? reu.campos : reu.crimes[codigo] || {};
  }

  /** Campo preenchido continua visível, para a pessoa poder corrigir o que um alerta apontar. */
  function campoVisivel(campo, coleta, idReu, codigo) {
    const respostas = respostasDe(campo, coleta, idReu, codigo);
    if (respondida(respostas[campo.id])) return true;
    if (campo.somenteComEmbargos && !coleta.temEmbargos) return false;
    if (campo.somentePF && coleta.reus[idReu].campos.reu_tipo?.valor === 1) return false;
    if (campo.dependeDe) return respostas[campo.dependeDe.campo]?.valor === campo.dependeDe.valor;
    return true;
  }

  const api = { VERSAO_FORMULARIO, CAMPOS: campos, campoVisivel, respondida };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Campos = api;
})(globalThis);
