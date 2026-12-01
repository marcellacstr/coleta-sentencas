/* Grifos. Todas as posições se referem ao texto original. */
(function (global) {
  'use strict';
  /** Texto sem acentos e em minúsculas, com o mapa de volta para as posições originais. */
  function dobrar(texto) {
    let simples = '';
    const mapa = [];
    for (let i = 0; i < texto.length; i++) {
      for (const c of texto[i].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()) {
        simples += c;
        mapa.push(i);
      }
    }
    return { simples, mapa };
  }

  function achar(dobrado, texto, regex) {
    return [...dobrado.simples.matchAll(regex)].map((m) => {
      const inicio = dobrado.mapa[m.index];
      let fim = dobrado.mapa[m.index + m[0].length - 1] + 1;
      while (fim < texto.length && /\p{M}/u.test(texto[fim])) fim++;
      return { inicio, fim };
    });
  }

  const LIGACOES = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
  const SUFIXOS = /[\s,-]+(ltda|eireli|s\/?\.?a\.?|me|epp|mei)\.?$/;
  const EMPRESA = /\b(ltda|eireli|epp|cooperativa|associacao|companhia|industria|comercio|mineracao|mineradora|construtora|transportes|madeireira|empresa)\b|\bs\/?\.?a\.?$/;
  const GENERICAS = new Set(['junior', 'filho', 'neto', 'sobrinho', 'santos', 'silva', 'jose', 'maria', 'joao']);
  const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const palavrasDe = (nome) => dobrar(nome).simples.split(/\s+/).filter(Boolean);

  function variacoes(reu, outros) {
    const palavras = palavrasDe(reu.nome);
    const completo = palavras.join(' ');
    const lista = new Set([completo]);
    if (EMPRESA.test(completo)) {
      let curto = completo;
      while (SUFIXOS.test(curto)) curto = curto.replace(SUFIXOS, '');
      if (curto.includes(' ')) lista.add(curto);
    } else {
      const uteis = palavras.filter((p) => !LIGACOES.has(p));
      if (uteis.length > 1) {
        const primeiro = uteis[0], ultimo = uteis[uteis.length - 1];
        lista.add(`${primeiro} ${ultimo}`);
        lista.add(palavras.slice(0, palavras.indexOf(uteis[1]) + 1).join(' '));
        const alheias = new Set(outros.flatMap((o) => palavrasDe(o.nome)));
        for (const p of [primeiro, ultimo]) {
          if (p.length >= 4 && !GENERICAS.has(p) && !alheias.has(p)) lista.add(p);
        }
      }
    }
    return [...lista];
  }

  function marcarReus(texto, reus) {
    const dobrado = dobrar(texto);
    const donos = new Map();
    for (const reu of reus) {
      for (const v of variacoes(reu, reus.filter((r) => r !== reu))) {
        donos.set(v, (donos.get(v) || new Set()).add(reu.id));
      }
    }
    const candidatas = [];
    for (const [v, ids] of donos) {
      const padrao = v.split(' ').map(escapar).join('\\s+');
      for (const pos of achar(dobrado, texto, new RegExp(`(?<![\\p{L}\\p{N}])${padrao}(?![\\p{L}\\p{N}])`, 'gu'))) {
        candidatas.push({ ...pos, tipo: 'reu', reuId: ids.size === 1 ? [...ids][0] : null });
      }
    }
    // A correspondência mais longa vence; trecho ambíguo bloqueia as menores e não recebe cor.
    candidatas.sort((a, b) => (b.fim - b.inicio) - (a.fim - a.inicio) || a.inicio - b.inicio);
    const aceitas = [];
    for (const c of candidatas) {
      if (!aceitas.some((a) => c.inicio < a.fim && a.inicio < c.fim)) aceitas.push(c);
    }
    return aceitas.filter((m) => m.reuId !== null).sort((a, b) => a.inicio - b.inicio);
  }

  // Padrões sobre o texto sem acentos e em minúsculas.
  const MESES = 'janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro';
  const TERMOS = {
    provas: /\b(confess\w*|confiss\w*|colaboracao premiada|busca e apreensao|intercepta\w*|depoimento\w*|testemunha\w*|interrogatorio|laudo\w*|perici\w*|perit[oa]s?|auto de infracao|ibama|icmbio|embargo ambiental|termo de embargo|interdicao|coaf|georreferenc\w*|geoprocessamento|sensoriamento remoto|imagens? de satelite)\b/g,
    prisao: /\b(prisao (em flagrante|preventiva|temporaria|cautelar)|flagrante|preventiva|liberdade provisoria|alvara de soltura)\b/g,
    crimes: /\b(arts?\.\s*\d+(-[a-z])?|artigos?\s+\d+(-[a-z])?|lei\s+(n[.º°o]*\s*)?\d{1,2}\.?\d{3}(\/\d{2,4})?|codigo penal|denuncia\w*|prescri\w*)\b/g,
    resultado: /\b(condeno|condenar|condenacao|absolvo|absolver|absolvicao|julgo|extinta a punibilidade|extincao da punibilidade|dosimetria|pena (definitiva|privativa|base|total)|pena-base|dias?-multa|salario[- ]minimo|reclusao|detencao|restritivas? de direitos|reparacao|concurso (material|formal)|crime continuado|continuidade delitiva|acordo de nao persecucao|anpp)\b/g,
    datas: new RegExp(`\\b(\\d{1,2}[/.]\\d{1,2}[/.](19|20)\\d{2}|\\d{1,2}[ºo]?\\s+de\\s+(${MESES})\\s+de\\s+(19|20)\\d{2})\\b`, 'g'),
  };

  function marcarTermos(texto) {
    const dobrado = dobrar(texto);
    return Object.entries(TERMOS)
      .flatMap(([grupo, regex]) => achar(dobrado, texto, regex).map((p) => ({ ...p, tipo: 'termo', grupo })))
      .sort((a, b) => a.inicio - b.inicio);
  }

  function segmentar(texto, marcas, trechos, gruposAtivos) {
    const visiveis = marcas.filter((m) => gruposAtivos.has(m.tipo === 'reu' ? 'reu' : m.grupo));
    const cortes = new Set([0, texto.length]);
    for (const x of [...visiveis, ...trechos]) {
      for (const p of [x.inicio, x.fim]) if (p > 0 && p < texto.length) cortes.add(p);
    }
    const pontos = [...cortes].sort((a, b) => a - b);
    return pontos.slice(1).map((fim, i) => {
      const inicio = pontos[i];
      const cobre = (x) => x.inicio <= inicio && x.fim >= fim;
      return { inicio, fim, texto: texto.slice(inicio, fim), marcas: visiveis.filter(cobre), trechos: trechos.filter(cobre) };
    });
  }

  const api = { marcarReus, marcarTermos, segmentar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Grifos = api;
})(globalThis);
