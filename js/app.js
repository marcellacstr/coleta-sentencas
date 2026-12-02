/* Única parte que mexe na página. Texto do pacote entra sempre por textContent. */
(function () {
  'use strict';
  const { CAMPOS, campoVisivel } = window.Campos;
  const V = window.Verificacoes, G = window.Grifos, E = window.Estado;
  const GRUPOS = { reu: 'Réus', provas: 'Provas', prisao: 'Prisão', crimes: 'Crimes e artigos', resultado: 'Resultado e pena', datas: 'Datas' };
  const $ = (id) => document.getElementById(id);

  let pacote = null, processo = null, coleta = null, referencia = false, abaAtual = null;
  let selecao = null, falhaAoSalvar = false;
  let caixas = new Map(), campos = new Map(), ciclos = new Map();
  const ativos = new Set(Object.keys(GRUPOS));
  const memoriaMarcas = new Map();
  const memoria = new Map(); // cópia dos rascunhos: nada se perde se o navegador não gravar
  const falhas = new Set();
  const semCopia = new Set(); // processos com trabalho que não está em nenhuma cópia baixada ou retomada
  const marcas = new Map();

  let armazem = null;
  try { armazem = window.localStorage; } catch (e) { armazem = null; }

  function el(tag, atributos = {}, ...filhos) {
    const no = document.createElement(tag);
    for (const [k, v] of Object.entries(atributos)) {
      if (k.startsWith('on')) no.addEventListener(k.slice(2), v);
      else if (v !== false && v !== null && v !== undefined) no.setAttribute(k, v === true ? '' : v);
    }
    no.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
    return no;
  }
  const botao = (rotulo, aoClicar, atributos = {}) => el('button', { type: 'button', ...atributos, onclick: aoClicar }, rotulo);
  const avisar = (mensagem) => { $('aviso').textContent = mensagem; };

  /* ---------- rascunho ---------- */
  function salvar() {
    if (referencia) return;
    memoria.set(processo.numero, coleta);
    coleta.salvoEm = new Date().toISOString();
    if (E.salvar(armazem, E.chaveRascunho(pacote, processo.numero), coleta)) falhas.delete(processo.numero);
    else falhas.add(processo.numero);
    falhaAoSalvar = falhas.has(processo.numero);
    conferirCopia(processo, coleta);
    mostrarCopia();
    $('salvo').textContent = falhaAoSalvar ? 'NÃO SALVO: clique em “Salvar cópia” antes de fechar' : 'salvo neste navegador';
    $('salvo').classList.toggle('falhou', falhaAoSalvar);
  }
  window.addEventListener('beforeunload', (ev) => {
    if (falhas.size || semCopia.size) { ev.preventDefault(); ev.returnValue = ''; }
  });

  /* ---------- cópia temporária ---------- */
  function lembrar(chave, valor) {
    marcas.set(chave, valor);
    try { armazem.setItem(chave, valor); } catch (e) { /* fica só na memória */ }
  }
  function lembrado(chave) {
    if (marcas.has(chave)) return marcas.get(chave);
    try { return armazem.getItem(chave); } catch (e) { return null; }
  }
  const chaveMarca = (numero) => 'copiada:' + E.chaveRascunho(pacote, numero);
  const chaveHora = () => 'copiaHora:' + (pacote.estagiario || 'piloto');
  const marcaDe = (c) => E.hash(E.assinaturaDeTrabalho(c));

  function conferirCopia(p, c) {
    if (c && !E.semTrabalho(c, p) && lembrado(chaveMarca(p.numero)) !== marcaDe(c)) semCopia.add(p.numero);
    else semCopia.delete(p.numero);
  }
  function mostrarCopia() {
    const hora = lembrado(chaveHora());
    $('copia').textContent = semCopia.size ? `há alterações sem cópia salva (${semCopia.size} processo${semCopia.size > 1 ? 's' : ''})`
      : hora ? `última cópia baixada aqui: ${hora}; confira em Downloads` : '';
    $('copia').classList.toggle('pendente', semCopia.size > 0);
  }
  function conferirTodas() {
    semCopia.clear();
    pacote.processos.forEach((p) => conferirCopia(p, rascunhoDe(p)));
    mostrarCopia();
  }

  /** Todo o trabalho deste pacote. Na visão de referência, vale o rascunho, nunca a referência. */
  function colecoes() {
    const todas = {};
    for (const p of pacote.processos) {
      const c = !referencia && p === processo ? coleta : rascunhoDe(p);
      if (c && !E.semTrabalho(c, p)) todas[p.numero] = c;
    }
    return todas;
  }

  function baixar(nome, objeto) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(objeto, null, 2)], { type: 'application/json' }));
    el('a', { href: url, download: nome }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function fecharPainel() {
    $('painel').hidden = true;
    $('painel').replaceChildren();
  }
  function abrirPainel(...conteudo) {
    $('painel').replaceChildren(...conteudo);
    $('painel').hidden = false;
  }
  const rotuloCaso = (numero) => E.rotuloCaso(pacote, numero);
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : 'data desconhecida');

  function aplicarCopia(arquivo, itens, ignorados) {
    let trechos = 0, justificar = false;
    for (const item of itens) {
      const p = pacote.processos.find((x) => x.numero === item.numero);
      if (item.situacao !== 'igual') {
        memoria.set(item.numero, item.coleta);
        if (E.salvar(armazem, E.chaveRascunho(pacote, item.numero), item.coleta)) falhas.delete(item.numero);
        else falhas.add(item.numero);
        trechos += item.trechosPerdidos;
        justificar = justificar || item.refazerJustificativas;
      }
      // Só conta como "tem cópia" se o que ficou na tela for exatamente o que está no arquivo.
      const noArquivo = arquivo.rascunhos[item.numero].coleta;
      const atual = rascunhoDe(p);
      if (atual && E.assinaturaDeTrabalho(atual) === E.assinaturaDeTrabalho(noArquivo)) lembrar(chaveMarca(item.numero), marcaDe(atual));
    }
    fecharPainel();
    referencia = false;
    abrir(processo.numero);
    conferirTodas();
    avisar([`Cópia aberta: ${itens.filter((i) => i.situacao !== 'igual').length} processo(s) atualizado(s).`,
      ignorados.length ? `Ignorados, por não estarem no pacote: ${ignorados.join(', ')}.` : '',
      trechos ? `Trechos que precisam ser vinculados de novo: ${trechos}.` : '',
      justificar ? 'O pacote mudou: refaça as justificativas.' : ''].filter(Boolean).join(' '));
  }

  function retomar(arquivo) {
    const plano = E.planejarRetomada(pacote, arquivo, colecoes());
    if (plano.erro) { avisar(plano.erro); return; }
    const conflitos = plano.itens.filter((i) => i.situacao.startsWith('substitui'));
    if (!conflitos.length) { aplicarCopia(arquivo, plano.itens, plano.ignorados); return; }
    // O plano é refeito no clique: a pessoa pode ter digitado enquanto o painel estava aberto.
    const refazer = () => E.planejarRetomada(pacote, arquivo, colecoes());
    const locais = colecoes();
    avisar('');
    const escolhas = new Map();
    const itensDaLista = conflitos.map((i) => {
      const telaMaisNova = i.situacao === 'substitui_mais_novo';
      const escolha = el('select', { 'aria-label': `O que manter em ${rotuloCaso(i.numero)}` },
        el('option', { value: 'tela' }, 'manter o que está na tela'), el('option', { value: 'copia' }, 'usar a cópia'));
      escolha.value = telaMaisNova ? 'tela' : 'copia'; // sugestão: o mais recente
      escolhas.set(i.numero, escolha);
      return el('li', {}, `${rotuloCaso(i.numero)} — tela: ${quando(locais[i.numero].salvoEm)}; cópia: ${quando(i.coleta.salvoEm)}. `
        + (telaMaisNova ? 'O da tela é mais novo. ' : 'A cópia é mais nova. '), escolha);
    });
    abrirPainel(el('strong', {}, 'A cópia é diferente do que está na tela. Escolha, caso a caso (já vem marcado o mais recente):'),
      el('ul', {}, ...itensDaLista),
      botao('aplicar as escolhas', () => {
        const usar = new Set([...escolhas].filter(([, s]) => s.value === 'copia').map(([numero]) => numero));
        let nome = null;
        if (usar.size) {
          nome = E.nomeArquivo('copia', pacote).replace('.json', '_antes-de-retomar.json');
          baixar(nome, E.criarCopia(pacote, colecoes()));
        }
        const atual = refazer();
        // Conflito que surgiu depois de o painel abrir não tem escolha: fica o da tela.
        aplicarCopia(arquivo, atual.itens.filter((i) => !i.situacao.startsWith('substitui') || usar.has(i.numero)), atual.ignorados);
        if (nome) avisar($('aviso').textContent + ` Pedi o download do que estava na tela (${nome}); confira se ele está em Downloads.`);
      }),
      botao('cancelar', () => { fecharPainel(); avisar('Nada foi alterado.'); }));
  }

  const rascunhoDe = (p) => memoria.get(p.numero) || E.carregar(armazem, E.chaveRascunho(pacote, p.numero));

  function abrir(numero) {
    processo = pacote.processos.find((p) => p.numero === numero);
    const salvo = rascunhoDe(processo);
    coleta = referencia ? E.coletaDeReferencia(processo) : salvo || E.novaColeta(processo);
    abaAtual = E.decisaoInicial(processo);
    selecao = null;
    avisar('');
    fecharPainel();
    $('selo-lote').hidden = !processo.foraDoLote;
    $('ver-referencia').textContent = referencia ? 'Voltar ao meu preenchimento' : 'Ver respostas já codificadas';
    $('ver-referencia').disabled = !processo.referencia;
    $('ver-referencia').hidden = !processo.referencia;
    $('concluir').disabled = referencia;
    $('salvo').textContent = referencia ? 'somente leitura' : salvo ? 'rascunho recuperado' : 'sem alterações';
    falhaAoSalvar = !referencia && falhas.has(numero);
    if (falhaAoSalvar) $('salvo').textContent = 'NÃO SALVO: clique em “Salvar cópia” antes de fechar';
    $('salvo').classList.toggle('falhou', falhaAoSalvar);
    montarFormulario();
    montarTexto();
    $('formulario').scrollTop = 0;
    $('texto').scrollTop = 0;
  }

  // Outra aba gravou este processo: carrega a versão dela, para uma não sobrescrever a outra com dados velhos.
  window.addEventListener('storage', (ev) => {
    if (!pacote || !ev.key) return;
    const afetado = pacote.processos.find((p) => E.chaveRascunho(pacote, p.numero) === ev.key);
    if (!afetado) return;
    memoria.delete(afetado.numero);
    conferirCopia(afetado, rascunhoDe(afetado));
    mostrarCopia();
    if (afetado === processo && !referencia) {
      const rolagem = $('formulario').scrollTop;
      abrir(processo.numero);
      $('formulario').scrollTop = rolagem;
      avisar('Este processo foi alterado em outra aba; a tela foi atualizada. Trabalhe em uma aba só.');
    }
  });

  /* ---------- texto e grifos ---------- */
  const reusAtuais = () => Object.entries(coleta.reus).map(([id, r]) => ({ id,
    nome: String(r.campos.reu?.valor || processo.reus.find((x) => x.id === id)?.nome || '') })).filter((r) => r.nome.trim());
  const cor = (idReu) => 'c' + (Object.keys(coleta.reus).indexOf(idReu) % 8);

  function marcasDe(decisao) {
    const reus = reusAtuais();
    const chave = processo.numero + '|' + decisao.id + '|' + JSON.stringify(reus);
    if (!memoriaMarcas.has(chave)) memoriaMarcas.set(chave, [...G.marcarReus(decisao.texto, reus), ...G.marcarTermos(decisao.texto)]);
    return memoriaMarcas.get(chave);
  }

  function trechosDaColeta() {
    const conjuntos = [coleta.processo, ...Object.values(coleta.reus).flatMap((r) => [r.campos, ...Object.values(r.crimes)])];
    return conjuntos.flatMap((c) => Object.values(c).flatMap((r) => r.trechos || []));
  }

  function montarTexto() {
    const nomes = { merito: 'Sentença de mérito', extincao: 'Extinção', embargos: 'Embargos', outra: 'Outra decisão' };
    $('abas').replaceChildren(...processo.decisoes.map((d) => botao(`${nomes[d.tipo]} ${E.mostrarValor('data', d.julgamento || d.publicacao)}`,
      () => { abaAtual = d.id; montarTexto(); $('texto').scrollTop = 0; }, { role: 'tab', 'aria-selected': String(d.id === abaAtual) })));
    $('grupos').replaceChildren(...Object.entries(GRUPOS).map(([g, rotulo]) => botao(rotulo,
      () => { ativos.has(g) ? ativos.delete(g) : ativos.add(g); montarTexto(); },
      { 'aria-pressed': String(ativos.has(g)), class: g === 'reu' ? 'mini' : 'mini g-' + g })));
    const decisao = processo.decisoes.find((d) => d.id === abaAtual);
    $('sem-integra').hidden = decisao.inteiroTeor;
    const trechos = trechosDaColeta().filter((t) => t.decisaoId === decisao.id);
    const rolagem = $('texto').scrollTop;
    // Só spans com o próprio texto: o textContent do painel é idêntico ao original.
    $('texto').replaceChildren(...G.segmentar(decisao.texto, marcasDe(decisao), trechos, ativos).map((s) => {
      const reu = s.marcas.find((m) => m.tipo === 'reu');
      const termo = s.marcas.find((m) => m.tipo === 'termo');
      const classes = [reu ? 'reu-marca ' + cor(reu.reuId) : termo ? 'g-' + termo.grupo : '', s.trechos.length ? 'vinculado' : ''].join(' ').trim();
      return el('span', { class: classes || null, 'data-inicio': s.inicio, 'data-fim': s.fim,
        'data-reu': reu?.reuId, 'data-grupos': s.marcas.map((m) => m.grupo || '').join(' ').trim() || null }, s.texto);
    }));
    $('texto').scrollTop = rolagem;
  }

  function mostrar(spans) {
    if (!spans.length) return false;
    spans[0].scrollIntoView({ block: 'center' });
    spans.forEach((s) => s.classList.add('piscar'));
    setTimeout(() => spans.forEach((s) => s.classList.remove('piscar')), 1500);
    return true;
  }

  function percorrerMarcas(chave, grupo, seletor) {
    if (!ativos.has(grupo)) { ativos.add(grupo); montarTexto(); }
    const todos = [...$('texto').querySelectorAll(seletor)];
    const inicios = todos.filter((s, i) => i === 0 || todos[i - 1] !== s.previousElementSibling);
    if (!inicios.length) { avisar('Nenhum trecho grifado deste tipo nesta decisão. Isso não significa que a informação não esteja no texto.'); return; }
    avisar('');
    const i = (ciclos.get(chave) ?? -1) + 1;
    ciclos.set(chave, i);
    mostrar([inicios[i % inicios.length]]);
  }

  function irAoTrecho(t) {
    if (abaAtual !== t.decisaoId) { abaAtual = t.decisaoId; montarTexto(); }
    mostrar([...$('texto').querySelectorAll('span')].filter((s) => +s.dataset.inicio < t.fim && +s.dataset.fim > t.inicio));
  }

  document.addEventListener('selectionchange', () => {
    const s = window.getSelection();
    if (!s.rangeCount || s.isCollapsed) return;
    const faixa = s.getRangeAt(0);
    const painel = $('texto');
    if (!painel.contains(faixa.startContainer) || !painel.contains(faixa.endContainer)) return;
    const antes = document.createRange();
    antes.selectNodeContents(painel);
    antes.setEnd(faixa.startContainer, faixa.startOffset);
    const inicio = antes.toString().length;
    const texto = faixa.toString();
    if (texto.trim()) selecao = { decisaoId: abaAtual, inicio, fim: inicio + texto.length, texto };
  });

  /* ---------- formulário ---------- */
  function campoNaTela(campo, respostas, caminho, idReu, codigo) {
    const obter = () => respostas[campo.id] || (respostas[campo.id] = { valor: null, naoConsta: false, trechos: [], origem: 'manual' });
    const prefill = (idReu ? processo.reus.find((r) => r.id === idReu)?.prefill : processo.prefill)?.[campo.id];
    const raiz = el('div', { class: 'campo', id: 'campo-' + caminho });
    const controle = el('div', { class: 'controle' });
    const lista = el('div');
    const corrigido = el('span', { class: 'corrigido' }, 'corrigido');
    const alertas = el('div');

    const aplicar = (valor) => {
      const r = obter();
      r.valor = valor;
      r.origem = 'manual';
      if (valor !== null) { r.naoConsta = false; if (caixaNC) caixaNC.checked = false; }
      salvar();
    };
    const desligar = referencia;
    let entradas = [], caixaNC = null, sincronizarCidades = null;
    const atual = respostas[campo.id]?.valor ?? null;

    if (campo.tipo === 'dummy' || campo.tipo === 'opcoes' || campo.tipo === 'uf' || campo.tipo === 'cidade') {
      const sel = el('select', { 'aria-label': campo.rotulo, disabled: desligar });
      const preencher = (opcoes, valor) => {
        const todas = valor !== null && !opcoes.some(([v]) => v === valor) ? [...opcoes, [valor, `${valor} (fora da lista)`]] : opcoes;
        sel.replaceChildren(el('option', { value: '' }, '— escolher —'), ...todas.map(([, t], i) => el('option', { value: String(i) }, t)));
        sel.value = valor === null ? '' : String(todas.findIndex(([v]) => v === valor));
        sel.opcoes = todas;
      };
      if (campo.tipo === 'cidade') {
        let ufMontada;
        sincronizarCidades = () => {
          const uf = coleta.processo.fato_local_estado?.valor ?? '';
          const v = respostas[campo.id]?.valor ?? null;
          if (uf === ufMontada) return;
          ufMontada = uf;
          const cidades = (pacote.municipios[uf] || []).map((m) => [m.nome, m.nome]);
          // grafia diferente só na caixa é a mesma cidade
          const igual = cidades.find(([n]) => v !== null && n.toLowerCase() === String(v).toLowerCase());
          preencher(igual ? cidades.map((c) => (c === igual ? [v, c[1]] : c)) : cidades, v);
        };
        sincronizarCidades();
      } else {
        preencher(campo.tipo === 'uf' ? pacote.ufs.map((u) => [u.sigla, `${u.sigla} — ${u.nome}`]) : campo.opcoes, atual);
      }
      sel.addEventListener('change', () => { aplicar(sel.value === '' ? null : sel.opcoes[+sel.value][0]); atualizar(); if (campo.id === 'reu_tipo') montarTexto(); });
      entradas = [sel];
    } else if (campo.tipo === 'pena' && (atual === null || typeof atual === 'object')) {
      entradas = ['anos', 'meses', 'dias'].map((parte) => el('input', { type: 'text', inputmode: 'numeric', class: 'curto', disabled: desligar,
        'aria-label': `${campo.rotulo}: ${parte}`, placeholder: parte, 'data-parte': parte, value: atual?.[parte] ?? '' }));
      const ler = () => {
        const v = Object.fromEntries(entradas.map((i) => [i.dataset.parte, E.lerValor('inteiro', i.value)]));
        aplicar(Object.values(v).every((x) => x === null) ? null : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x ?? 0])));
      };
      entradas.forEach((i) => { i.addEventListener('input', ler); i.addEventListener('change', atualizar); });
    } else {
      const dica = { data: 'DD-MM-AAAA', ano: 'AAAA', fracao: '1/30', dinheiro: '0,00' }[campo.tipo] || '';
      const entrada = el('input', { type: 'text', 'aria-label': campo.rotulo, placeholder: dica, disabled: desligar,
        size: campo.tipo === 'texto' ? 40 : 14, value: E.mostrarValor(campo.tipo, atual) });
      entrada.addEventListener('input', () => aplicar(E.lerValor(campo.tipo, entrada.value)));
      entrada.addEventListener('change', () => { atualizar(); if (campo.id === 'reu') montarTexto(); });
      entradas = [entrada];
    }
    controle.append(...entradas);
    if (campo.tipo === 'pena' && typeof atual === 'number') controle.append(el('span', {}, 'dias'));
    if (campo.tipo === 'dinheiro' && !referencia) {
      controle.append(botao('não fixado', () => { entradas[0].value = 'não fixado'; aplicar('não fixado'); atualizar(); }, { class: 'mini' }));
    }
    if (campo.aceitaNaoConsta) {
      caixaNC = el('input', { type: 'checkbox', disabled: desligar });
      caixaNC.checked = !!respostas[campo.id]?.naoConsta;
      caixaNC.addEventListener('change', () => {
        const r = obter();
        r.naoConsta = caixaNC.checked;
        r.origem = 'manual';
        if (r.naoConsta) { r.valor = null; r.trechos = []; entradas.forEach((i) => { i.value = ''; }); }
        salvar(); atualizar(); montarTexto();
      });
      controle.append(el('label', {}, caixaNC, ' não consta'));
    }
    if (campo.exigeTrecho && !referencia) {
      controle.append(botao('vincular trecho selecionado', () => {
        if (!selecao) { avisar('Selecione primeiro um trecho da sentença, à direita.'); return; }
        const r = obter();
        r.trechos.push({ ...selecao });
        selecao = null;
        window.getSelection().removeAllRanges();
        avisar('');
        salvar(); atualizar(); montarTexto();
      }, { class: 'mini' }));
    }
    controle.append(corrigido);

    const rotulo = botao(campo.rotulo, () => {
      if (campo.id === 'reu') percorrerMarcas(caminho, 'reu', `span[data-reu="${CSS.escape(idReu)}"]`);
      else if (campo.grupoGrifo) percorrerMarcas(caminho, campo.grupoGrifo, `span[data-grupos~="${campo.grupoGrifo}"]`);
    }, { class: 'rotulo', title: campo.grupoGrifo || campo.id === 'reu' ? 'Clique para percorrer os trechos relacionados' : null });
    raiz.append(rotulo, campo.ajuda ? el('span', { class: 'ajuda' }, campo.ajuda) : '', controle, lista, alertas);

    campos.set(caminho, { raiz, alertas, atualizar() {
      raiz.hidden = !campoVisivel(campo, coleta, idReu, codigo);
      sincronizarCidades?.();
      const r = respostas[campo.id];
      corrigido.hidden = referencia || prefill === undefined || !r || r.valor === prefill;
      lista.replaceChildren(...(r?.trechos || []).map((t, i) => el('span', { class: 'trecho' },
        botao(`“${t.texto.trim().slice(0, 60)}${t.texto.trim().length > 60 ? '…' : ''}”`, () => irAoTrecho(t), { class: 'mini' }),
        referencia ? null : botao('×', () => { r.trechos.splice(i, 1); salvar(); atualizar(); montarTexto(); }, { class: 'mini', 'aria-label': 'Remover trecho' }))));
    } });
    return raiz;
  }

  function porGrupo(nivel, respostas, base, idReu, codigo) {
    const nos = [];
    let grupo = null;
    for (const campo of CAMPOS.filter((c) => c.nivel === nivel)) {
      if (campo.grupo !== grupo && nivel !== 'crime') { grupo = campo.grupo; nos.push(el('h3', {}, grupo)); }
      nos.push(campoNaTela(campo, respostas, `${base}.${campo.id}`, idReu, codigo));
    }
    return nos;
  }

  function reconstruir() {
    const rolagem = $('formulario').scrollTop;
    salvar();
    montarFormulario();
    montarTexto();
    $('formulario').scrollTop = rolagem;
  }

  function blocoCrimes(idReu, reu) {
    const nome = (c) => pacote.crimes.find((x) => x.codigo === c)?.rotulo || c;
    const bloco = el('div', { id: `campo-reu.${idReu}.crimes` }, el('h3', {}, 'Crimes'));
    for (const [codigo, respostas] of Object.entries(reu.crimes)) {
      bloco.append(el('div', { class: 'crime' }, el('strong', {}, nome(codigo)), ' ',
        referencia ? null : botao('remover crime', () => {
          if (!window.confirm(`Remover ${nome(codigo)} e as respostas dele?`)) return;
          delete reu.crimes[codigo];
          reconstruir();
        }, { class: 'mini' }),
        ...porGrupo('crime', respostas, `crime.${idReu}.${codigo}`, idReu, codigo)));
    }
    if (!referencia) {
      const lista = el('select', { 'aria-label': 'Crime da lista' }, el('option', { value: '' }, '— crime da lista —'),
        ...pacote.crimes.filter((c) => !reu.crimes[c.codigo]).map((c) => el('option', { value: c.codigo }, c.rotulo)));
      const novo = el('input', { type: 'text', placeholder: 'ou novo código, ex.: 9605_a38', 'aria-label': 'Novo código de crime' });
      bloco.append(el('div', { class: 'controle' }, lista, novo, botao('adicionar crime', () => {
        const codigo = (lista.value || novo.value).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
        if (!codigo) { avisar('Escolha um crime da lista ou digite um código.'); return; }
        if (reu.crimes[codigo]) { avisar('Este crime já foi adicionado para o réu.'); return; }
        reu.crimes[codigo] = {};
        avisar('');
        reconstruir();
      })));
    }
    return bloco;
  }

  function blocoReu(idReu, reu) {
    const indevido = el('input', { type: 'checkbox', disabled: referencia });
    indevido.checked = reu.nomeIndevido;
    indevido.addEventListener('change', () => { reu.nomeIndevido = indevido.checked; reconstruir(); });
    const nome = reusAtuais().find((r) => r.id === idReu)?.nome || 'sem nome';
    return el('fieldset', { class: 'reu ' + cor(idReu) }, el('legend', {}, `Réu: ${nome}`),
      el('label', {}, indevido, ' este nome não é réu desta ação'),
      reu.justificativaInclusao ? el('p', { class: 'ajuda' }, `Incluído manualmente: ${reu.justificativaInclusao}`) : null,
      ...(reu.nomeIndevido ? [] : [...porGrupo('reu', reu.campos, `reu.${idReu}`, idReu), blocoCrimes(idReu, reu)]));
  }

  function blocoNovoReu() {
    const nome = el('input', { type: 'text', placeholder: 'Nome do réu que faltou', 'aria-label': 'Nome do réu que faltou' });
    const motivo = el('input', { type: 'text', size: 40, placeholder: 'Justificativa', 'aria-label': 'Justificativa da inclusão' });
    return el('fieldset', {}, el('legend', {}, 'Faltou um réu?'), el('div', { class: 'controle' }, nome, motivo, botao('incluir réu', () => {
      if (!nome.value.trim() || !motivo.value.trim()) { avisar('Informe o nome e a justificativa.'); return; }
      let n = 1;
      while (coleta.reus[`novo-${n}`]) n++;
      const reu = E.novoReu({ reu: E.resposta(nome.value.trim()) });
      reu.justificativaInclusao = motivo.value.trim();
      coleta.reus[`novo-${n}`] = reu;
      avisar('');
      reconstruir();
    })));
  }

  function blocoProblemas() {
    const tipo = el('select', { 'aria-label': 'Tipo de problema' }, ...['Texto cortado', 'Texto errado', 'A decisão aberta não é a que deve ser codificada',
      'Réu faltando ou sobrando', 'Outro'].map((t) => el('option', {}, t)));
    const descricao = el('input', { type: 'text', size: 40, placeholder: 'Descreva o problema', 'aria-label': 'Descrição do problema' });
    const impede = el('input', { type: 'checkbox' });
    return el('fieldset', {}, el('legend', {}, 'Reportar problema'),
      el('ul', {}, ...coleta.problemas.map((p, i) => el('li', {}, `${p.tipo}: ${p.descricao}${p.impedeLeitura ? ' (impede a leitura)' : ''} `,
        botao('remover', () => { coleta.problemas.splice(i, 1); reconstruir(); }, { class: 'mini' })))),
      el('div', { class: 'controle' }, tipo, descricao, el('label', {}, impede, ' impede a leitura'), botao('reportar', () => {
        if (!descricao.value.trim()) { avisar('Descreva o problema.'); return; }
        coleta.problemas.push({ tipo: tipo.value, descricao: descricao.value.trim(), impedeLeitura: impede.checked });
        avisar('');
        reconstruir();
      })));
  }

  function blocoReferencia() {
    const diferencas = E.divergencias(processo);
    return el('div', {}, el('div', { class: 'faixa' }, 'Respostas já codificadas na planilha. Somente leitura: seu rascunho não muda.'),
      el('fieldset', {}, el('legend', {}, 'Planilha × dados da raspagem'),
        diferencas.length ? el('table', {}, el('tr', {}, el('th', {}, 'Campo'), el('th', {}, 'Raspagem'), el('th', {}, 'Planilha')),
          ...diferencas.map((d) => el('tr', {}, el('td', {}, CAMPOS.find((c) => c.id === d.campo)?.rotulo || d.campo),
            el('td', {}, String(d.raspagem)), el('td', {}, String(d.planilha))))) : el('p', {}, 'Sem diferenças.')));
  }

  function blocoObservacoes() {
    const area = el('textarea', { rows: 5, 'aria-label': 'Observações gerais sobre este processo', disabled: referencia,
      placeholder: 'Dúvidas, trechos ilegíveis, algo que as perguntas não cobrem… (opcional)', style: 'width:100%' });
    area.value = coleta.observacoes ?? '';
    area.addEventListener('input', () => { coleta.observacoes = area.value; salvar(); });
    return el('fieldset', { id: 'observacoes' }, el('legend', {}, 'Observações gerais'),
      el('span', { class: 'ajuda' }, 'Opcional. Vale para o processo todo. Fica registrado na cópia e na entrega.'), area);
  }

  function montarFormulario() {
    campos = new Map();
    caixas = new Map();
    ciclos = new Map();
    const resumo = el('div', { id: 'resumo', class: 'ajuda', 'aria-live': 'polite' });
    $('formulario').replaceChildren(...[resumo, referencia ? blocoReferencia() : null,
      el('fieldset', {}, el('legend', {}, 'Processo'), ...porGrupo('processo', coleta.processo, 'processo')),
      ...Object.entries(coleta.reus).map(([id, r]) => blocoReu(id, r)),
      referencia ? null : blocoNovoReu(), referencia ? null : blocoProblemas(), blocoObservacoes()].filter(Boolean));
    atualizar();
  }

  /* ---------- alertas e pendências ---------- */
  function atualizarResumo() {
    const p = V.pendencias(coleta, pacote, processo.numero);
    $('resumo').textContent = referencia
      ? `${p.faltando.length} campos sem resposta · ${p.erros.length} erros · ${p.semJustificativa.length} situações a conferir`
      : `Faltam ${p.faltando.length} respostas · ${p.semTrecho.length} trechos · ${p.erros.length} erros · ${p.semJustificativa.length} justificativas`;
    return p;
  }

  function criarCaixa(a) {
    const caixa = el('div', { class: 'caixa ' + a.nivel }, el('div', {}, (a.nivel === 'erro' ? 'Erro: ' : 'Confira: ') + a.mensagem));
    if (a.nivel === 'suspeita' && !referencia) {
      const j = coleta.justificativas[a.chave];
      const vale = j && j.assinatura === a.assinatura;
      const area = el('textarea', { rows: 2, 'aria-label': 'Justificativa', placeholder: 'Confira o preenchimento. Para manter a resposta, justifique.' });
      area.value = vale ? j.texto : '';
      if (j && !vale) caixa.append(el('div', {}, `A resposta mudou; justifique novamente. Justificativa anterior: ${j.texto}`));
      area.addEventListener('input', () => {
        coleta.justificativas[a.chave] = { texto: area.value, assinatura: a.assinatura };
        salvar();
        atualizarResumo();
      });
      caixa.append(area);
    }
    return caixa;
  }

  function atualizar() {
    campos.forEach((c) => { c.atualizar(); c.raiz.classList.remove('marcado-erro', 'marcado-suspeita'); c.alertas.replaceChildren(); });
    const novas = new Map();
    for (const a of V.verificar(coleta, pacote, processo.numero)) {
      const alvos = a.alvos.map((x) => campos.get(x)).filter((c) => c && !c.raiz.hidden);
      alvos.forEach((c) => c.raiz.classList.add('marcado-' + a.nivel));
      const id = a.chave + a.assinatura;
      const caixa = caixas.get(id) || criarCaixa(a);
      novas.set(id, caixa);
      alvos[0]?.alertas.append(caixa);
    }
    caixas = novas;
    atualizarResumo();
  }

  /* ---------- barra ---------- */
  $('arquivo').addEventListener('change', async (ev) => {
    const arquivo = ev.target.files[0];
    ev.target.value = '';
    if (!arquivo) return;
    let novo = null;
    try { novo = JSON.parse(await arquivo.text()); } catch (e) { /* tratado abaixo */ }
    const problema = E.validarPacote(novo);
    if (problema) { avisar(problema); return; }
    if (falhas.size && !window.confirm('Há preenchimento não salvo, que será perdido. Carregar outro pacote mesmo assim?')) return;
    memoria.clear();
    falhas.clear();
    pacote = novo;
    referencia = false;
    memoriaMarcas.clear();
    $('processos').replaceChildren(...pacote.processos.map((p) => el('option', { value: p.numero }, E.rotuloCaso(pacote, p.numero))));
    $('processos').disabled = false;
    for (const id of ['salvar-copia', 'retomar-botao', 'entregar']) $(id).disabled = false;
    $('principal').hidden = false;
    marcas.clear();
    const migracao = E.migrarAnteriores(armazem, pacote);
    for (const { numero, coleta: recuperada } of migracao.naoGravados) {
      memoria.set(numero, recuperada);
      falhas.add(numero);
    }
    abrir(pacote.processos[0].numero);
    conferirTodas();
    const trazidos = migracao.recuperados.length + migracao.naoGravados.length;
    avisar((trazidos ? `O pacote ou o formulário mudou: o preenchimento anterior de ${trazidos} processo(s) foi trazido. Revise e refaça as justificativas.`
      + (migracao.trechosPerdidos ? ` Trechos a vincular de novo: ${migracao.trechosPerdidos}.` : '') + ' ' : '')
      + 'Se você trabalhou em outro computador depois, use “Retomar de uma cópia” com a cópia mais recente antes de continuar.');
  });
  $('processos').addEventListener('change', () => { referencia = false; abrir($('processos').value); });
  $('ver-referencia').addEventListener('click', () => {
    referencia = !referencia;
    abrir(processo.numero);
  });
  $('concluir').addEventListener('click', () => {
    atualizar();
    const p = atualizarResumo();
    const primeiro = [p.erros[0]?.alvos[0], p.faltando[0], p.semTrecho[0], p.semJustificativa[0]?.alvos[0]].find(Boolean);
    if (!primeiro) { avisar('Sem pendências neste processo. Para entregar, use “Exportar entrega”.'); return; }
    avisar('Ainda há pendências (veja o resumo no alto das perguntas). A primeira está destacada.');
    const alvo = document.getElementById('campo-' + primeiro) || document.getElementById('campo-' + primeiro.replace(/^crime\.([^.]+)\..*/, 'reu.$1.crimes'));
    if (alvo) { alvo.scrollIntoView({ block: 'center' }); alvo.classList.add('piscar'); setTimeout(() => alvo.classList.remove('piscar'), 1500); }
  });
  $('salvar-copia').addEventListener('click', () => {
    const todas = colecoes();
    if (!Object.keys(todas).length) { avisar('Ainda não há preenchimento para copiar.'); return; }
    const nome = E.nomeArquivo('copia', pacote);
    baixar(nome, E.criarCopia(pacote, todas));
    for (const [numero, c] of Object.entries(todas)) lembrar(chaveMarca(numero), marcaDe(c));
    lembrar(chaveHora(), new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
    conferirTodas();
    avisar(`Cópia baixada: ${nome}. Confira em Downloads e guarde na sua pasta do Drive. Ela não vale como entrega. Contém dados reais.`);
  });
  $('retomar-botao').addEventListener('click', () => $('retomar').click());
  $('retomar').addEventListener('change', async (ev) => {
    const escolhido = ev.target.files[0];
    ev.target.value = '';
    if (!escolhido || !pacote) return;
    let arquivo = null;
    try { arquivo = JSON.parse(await escolhido.text()); } catch (e) { /* tratado em planejarRetomada */ }
    fecharPainel();
    retomar(arquivo);
  });
  $('entregar').addEventListener('click', () => {
    const { arquivo, incluidos, deFora } = E.criarEntrega(pacote, colecoes());
    const nome = arquivo && E.nomeArquivo('entrega', pacote);
    if (arquivo) baixar(nome, arquivo);
    avisar('');
    abrirPainel(el('strong', {}, arquivo ? `Entrega baixada: ${nome}. Confira em Downloads e coloque na sua pasta de entrega.`
      : 'Nenhum processo pronto: nada foi baixado.'),
      incluidos.length ? el('div', {}, 'Incluídos:', el('ul', {}, ...incluidos.map((n) => el('li', {}, rotuloCaso(n))))) : '',
      deFora.length ? el('div', {}, 'Ficaram de fora:', el('ul', {}, ...deFora.map((x) => el('li', {}, `${rotuloCaso(x.numero)} — ${x.motivo}`)))) : '',
      botao('fechar', fecharPainel));
  });
})();
