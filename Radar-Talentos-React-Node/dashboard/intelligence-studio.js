'use strict';
/* RADAR — Painel Integrado da Visão Geral (Fluxo Unificado em 1 Única Tela):
   1. Barra de Filtros Operacionais (Grade 4×2 uniforme: Artista, Categoria, Mídia, Faixa de Seguidores/Porte, Mín/Máx, Ordenação, Limite/Comparação e Ações)
   2. Ficha 360° Oficial do Artista Selecionado (4 Cards Lado a Lado com Curva de Evolução Histórica e Links Oficiais)
   3. Quadro Consolidado Multi-Mídia (100% Largura: Instagram, Spotify, YouTube, TikTok + Soma Consolidada + Variação ao lado)
   4. Ranking Visual por Alcance/Crescimento + Talentos em Crescimento & Aceleração (Lado a Lado)
*/
(() => {
  const main = document.querySelector('main.dashboard-main, main');
  const overview = document.getElementById('overview');
  if (!main || !overview || document.getElementById('radar-intelligence-studio')) return;

  const el = (tag, cls, text) => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text !== undefined) x.textContent = text;
    return x;
  };

  const section = el('section', 'radar-studio');
  section.id = 'radar-intelligence-studio';
  section.setAttribute('aria-label', 'Painel consolidado da Visão Geral, Ficha 360 e Talentos em Crescimento');

  // =========================================================================
  // BLOCO 1: CABEÇALHO, NAVEGAÇÃO DE ÁREAS (SEÇÃO 4) E 4 FILTROS PRINCIPAIS (SEÇÃO 5)
  // =========================================================================
  const header = el('header', 'studio-header');
  header.id = 'studio-filters-bar';

  // Navegação das 4 Áreas do Ambiente de Descoberta (Seção 4.1 a 4.4)
  let activeDiscoveryView = 'discover'; // 'discover' | 'monitored' | 'rankings' | 'map'
  // Ajuste reunião 04/12: a Ficha 360° não fica mais embutida abaixo dos filtros.
  // fichaExplicitlyOpen = "tela da Ficha 360° aberta" (substitui filtros e lista até clicar em Voltar).
  let fichaExplicitlyOpen = false;
  let fichaReturnScrollY = 0;

  const viewNavBar = el('div', 'studio-view-tabs');
  viewNavBar.setAttribute('role', 'tablist');
  viewNavBar.setAttribute('aria-label', 'Áreas do Ambiente de Descoberta');
  const viewTabConfigs = [
    { id: 'discover', label: '◉ Descobrir Talentos', desc: 'Busca inteligente, 4 filtros principais e oportunidades de crescimento' },
    { id: 'monitored', label: '★ Artistas Monitorados', desc: 'Catálogo monitorado, situação da coleta e inclusão de novos artistas' },
    { id: 'rankings', label: '📈 Rankings e Crescimento', desc: 'Rankings por plataforma, comparativos e evolução no período' },
    { id: 'map', label: '⌖ Mapa de Oportunidades', desc: 'Concentração regional, estados, cidades e polos comerciais' }
  ];
  const viewTabBtns = new Map();
  for (const vc of viewTabConfigs) {
    const vb = el('button', 'studio-view-tab', vc.label);
    vb.type = 'button';
    vb.dataset.viewTab = vc.id;
    vb.title = vc.desc;
    vb.setAttribute('aria-pressed', String(vc.id === activeDiscoveryView));
    vb.addEventListener('click', () => switchDiscoveryView(vc.id, true));
    viewTabBtns.set(vc.id, vb);
    viewNavBar.append(vb);
  }

  // 1. Linha Superior: Eyebrow + Título com Tooltip "?" à esquerda | "Limpar filtros" (link) + "Atualizar" (primário) à direita
  const headerTop = el('div', 'studio-top-row');
  // Alertas Inteligentes de Aceleração (Rankings): oculto por decisão de produto (04/12). Para reativar, troque para true.
  const SHOW_SMART_ALERTS = false;
  // Panorama visual (Rankings): oculto (04/12) — a informação fica concentrada no card do Ranking. Para reativar, troque para true.
  const SHOW_PANORAMA = false;

  const heading = el('div', 'studio-title-wrap');
  const eyebrowEl = el('span', 'studio-eyebrow', '');
  const h2TextSpan = el('span', null, 'Descobrir Talentos ');
  const h2El = el('h2', null);
  const helpTip = el('span', 'studio-help-tip', '?');
  helpTip.tabIndex = 0;
  helpTip.setAttribute(
    'data-tip',
    'Responde rapidamente: 1. Quais artistas estão crescendo? 2. Em quais plataformas? 3. Qual a velocidade? 4. Quais representam oportunidades de prospecção?'
  );
  helpTip.setAttribute(
    'aria-label',
    'Ajuda: Identifique rapidamente quais artistas estão crescendo, em quais plataformas, com qual velocidade e potencial de prospecção.'
  );
  h2El.append(h2TextSpan, helpTip);
  heading.append(eyebrowEl, h2El);

  const topActions = el('div', 'studio-top-actions');
  const clearFiltersBtn = el('button', 'studio-clear-link', 'Limpar filtros');
  clearFiltersBtn.type = 'button';
  clearFiltersBtn.id = 'studio-clear-filters-btn';
  const refresh = el('button', 'studio-button', '↻ Atualizar');
  refresh.type = 'button';
  refresh.id = 'studio-refresh-btn';
  topActions.append(clearFiltersBtn, refresh);
  headerTop.append(heading, topActions);

  // FILTRO 1 — O QUE VOCÊ PROCURA? (Produção acima de 100 mil como padrão inicial — registros 0 a 100 mil ficam na Incubadora Silenciosa com promoção automática ao cruzar 100 mil)
  const goalPicker = el('select');
  goalPicker.id = 'studio-goal-picker';
  goalPicker.setAttribute('aria-label', 'O que você procura?');
  for (const [val, txt] of [
    ['expanding_100k_200k', '100 mil a 200 mil seguidores'],
    ['range_200k_500k', '200 mil a 500 mil seguidores'],
    ['range_500k_1m', '500 mil a 1 milhão de seguidores'],
    ['range_1m_plus', 'Acima de 1 milhão de seguidores'],
    ['growth', '🔥 Artistas em crescimento (Todos os portes)'],
    ['high_acceleration', '🚀 Alta aceleração (+7,5% no período)'],
    ['multi_media_growth', '⚡ Crescimento simultâneo em 2+ mídias'],
    ['top_abs_gain', '📊 Maior ganho bruto de seguidores'],
    ['all', '📋 Todos os artistas do catálogo']
  ]) {
    goalPicker.append(new Option(txt, val));
  }
  goalPicker.value = 'all';

  // FILTRO 2 — CATEGORIA (Seção 5)
  const categorySelect = el('select');
  categorySelect.id = 'studio-category-picker';
  categorySelect.setAttribute('aria-label', 'Filtrar por categoria');
  categorySelect.append(new Option('Todas as categorias', ''));

  // Seletor de Artista específico (preservado nos Filtros Avançados e sincronizado com a busca)
  const artistPicker = el('select');
  artistPicker.id = 'studio-artist-picker';
  artistPicker.setAttribute('aria-label', 'Selecionar artista');

  // FILTRO 3 — PLATAFORMAS (Seção 5: Todas as mídias ou seleção individual/múltipla das 5 plataformas)
  const ALL_NETWORKS = ['Instagram', 'Spotify', 'YouTube', 'TikTok', 'Deezer'];
  const MEDIA_BRAND_COLORS = {
    Instagram: '#ff387d',
    Spotify: '#1ed760',
    YouTube: '#ff2222',
    TikTok: '#00f2fe',
    Deezer: '#b866ff'
  };
  const MEDIA_SVG_ICONS = {
    Instagram:
      '<svg class="studio-media-svg" viewBox="0 0 24 24" width="18" height="18" shape-rendering="geometricPrecision" aria-hidden="true" fill="none"><rect x="2.25" y="2.25" width="19.5" height="19.5" rx="5.5" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="4.3" stroke="currentColor" stroke-width="2.4"/><circle cx="17.6" cy="6.4" r="1.45" fill="currentColor"/></svg>',
    Spotify:
      '<svg class="studio-media-svg" viewBox="0 0 24 24" width="18" height="18" shape-rendering="geometricPrecision" aria-hidden="true" fill="none"><circle cx="12" cy="12" r="9.8" stroke="currentColor" stroke-width="2.1"/><path d="M7.0 9.6C10.5 8.4 14.7 8.7 17.6 10.3" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M7.9 13.1C10.8 12.2 14.1 12.5 16.5 13.8" stroke="currentColor" stroke-width="2.0" stroke-linecap="round"/><path d="M8.8 16.4C11.1 15.8 13.6 16.0 15.4 17.0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    YouTube:
      '<svg class="studio-media-svg" viewBox="0 0 24 24" width="18" height="18" shape-rendering="geometricPrecision" aria-hidden="true" fill="none"><rect x="1.2" y="4.2" width="21.6" height="15.6" rx="4.6" fill="currentColor"/><polygon fill="#ffffff" points="9.8,15.6 16.2,12 9.8,8.4"/></svg>',
    TikTok:
      '<svg class="studio-media-svg" viewBox="0 0 24 24" width="18" height="18" shape-rendering="geometricPrecision" aria-hidden="true" fill="currentColor"><path d="M13.2 2h3.4c.2 1.8 1.5 3.4 3.4 3.7v3.4c-1.4-.05-2.7-.5-3.8-1.2v6.6c0 3.7-3 6.5-6.6 6.5S3 18.2 3 14.5 6 8 9.6 8c.4 0 .8.05 1.2.15v3.5c-.4-.15-.8-.25-1.2-.25-1.7 0-3.1 1.4-3.1 3.1s1.4 3.1 3.1 3.1 3.1-1.4 3.1-3.1V2h.5z"/></svg>',
    Deezer:
      '<svg class="studio-media-svg" viewBox="0 0 24 24" width="18" height="18" shape-rendering="crispEdges" aria-hidden="true"><rect x="18" y="3" width="5" height="3" fill="#ff387d"/><rect x="6" y="7.5" width="5" height="3" fill="#ff9900"/><rect x="18" y="7.5" width="5" height="3" fill="#d946ef"/><rect x="6" y="12" width="5" height="3" fill="#facc15"/><rect x="12" y="12" width="5" height="3" fill="#ec4899"/><rect x="18" y="12" width="5" height="3" fill="#a855f7"/><rect x="0" y="16.5" width="5" height="3.2" fill="#22c55e"/><rect x="6" y="16.5" width="5" height="3.2" fill="#eab308"/><rect x="12" y="16.5" width="5" height="3.2" fill="#ec4899"/><rect x="18" y="16.5" width="5" height="3.2" fill="#8b5cf6"/></svg>'
  };

  function createMediaIconElement(netName, sizePx = 16) {
    const crispSize = Math.max(15, Number(sizePx) || 16);
    const wrap = el('span', 'studio-media-icon-wrap');
    wrap.dataset.mediaIcon = netName;
    wrap.style.color = MEDIA_BRAND_COLORS[netName] || '#a78bfa';
    const rawSvg = MEDIA_SVG_ICONS[netName];
    if (rawSvg) {
      wrap.innerHTML = rawSvg;
      const svgEl = wrap.querySelector('svg');
      if (svgEl) {
        svgEl.setAttribute('width', String(crispSize));
        svgEl.setAttribute('height', String(crispSize));
      }
    } else {
      const d = el('span', 'dot');
      d.style.background = MEDIA_BRAND_COLORS[netName] || '#a78bfa';
      wrap.append(d);
    }
    return wrap;
  }
  const selectedNetworks = new Set(ALL_NETWORKS);
  const mediaCheckRow = el('div', 'studio-chip-row');
  mediaCheckRow.id = 'studio-media-chips';
  const mediaCheckboxes = new Map();
  const network = { value: '' };

  function getActiveNetworksList() {
    if (selectedNetworks.size === 0 || selectedNetworks.size === ALL_NETWORKS.length) {
      return [...ALL_NETWORKS];
    }
    return ALL_NETWORKS.filter(n => selectedNetworks.has(n));
  }

  function isMediaSubsetActive() {
    return selectedNetworks.size > 0 && selectedNetworks.size < ALL_NETWORKS.length;
  }

  const allMediasChip = el('button', 'studio-chip studio-media-all-chip is-checked', 'Todas');
  allMediasChip.type = 'button';
  allMediasChip.id = 'studio-media-all-chip';
  allMediasChip.setAttribute('aria-pressed', 'true');
  allMediasChip.title = 'Selecionar todas as 5 plataformas simultaneamente';
  allMediasChip.addEventListener('click', () => {
    selectedNetworks.clear();
    for (const n of ALL_NETWORKS) selectedNetworks.add(n);
    network.value = '';
    render();
  });
  mediaCheckRow.append(allMediasChip);

  for (const netName of ALL_NETWORKS) {
    const chipBtn = el('button', 'studio-chip studio-media-chip is-checked');
    chipBtn.type = 'button';
    chipBtn.dataset.netCheck = netName;
    chipBtn.setAttribute('aria-pressed', 'true');
    chipBtn.style.setProperty('--c', MEDIA_BRAND_COLORS[netName] || '#a855f7');
    chipBtn.title = `Selecionar ${netName} (clique para focar ou combinar plataformas)`;
    const iconEl = createMediaIconElement(netName, 17);
    const sp = el('span', null, netName);
    chipBtn.append(iconEl, sp);

    const chkProxy = { checked: true };
    chipBtn.addEventListener('click', () => {
      // Se todas as 5 estavam marcadas e o usuário clica em uma plataforma, foca nela; se já era um subconjunto, alterna (multi-select)
      if (selectedNetworks.size === ALL_NETWORKS.length) {
        selectedNetworks.clear();
        selectedNetworks.add(netName);
      } else if (selectedNetworks.has(netName)) {
        selectedNetworks.delete(netName);
        if (selectedNetworks.size === 0) {
          for (const n of ALL_NETWORKS) selectedNetworks.add(n);
        }
      } else {
        selectedNetworks.add(netName);
      }
      network.value = selectedNetworks.size === 1 ? [...selectedNetworks][0] : '';
      render();
    });

    mediaCheckboxes.set(netName, { chk: chkProxy, lbl: chipBtn });
    mediaCheckRow.append(chipBtn);
  }

  // Porte (seguidores): Padrão inicial de produção acima de 100 mil (0 a 100 mil arquivados na Incubadora Silenciosa com promoção automática > 100 mil)
  // Ajuste reunião 04/12: "+100 mil" removido — ele puxava todos e mascarava as demais faixas.
  // Nenhuma faixa marcada = todos os portes. A faixa considera a MAIOR rede entre as plataformas selecionadas.
  const selectedRangePresets = new Set();
  const rangeCheckConfigs = [
    { id: '100k_200k', label: '100 a 200 mil', min: 100_000, max: 200_000 },
    { id: '200k_500k', label: '200 a 500 mil', min: 200_001, max: 500_000 },
    { id: '500k_1m', label: '500 mil a 1 milhão', min: 500_001, max: 1_000_000 },
    { id: '1m_plus', label: '+1 milhão', min: 1_000_001, max: Infinity },
    { id: 'custom', label: 'Personalizado', min: null, max: null }
  ];

  const rangeQuickCheckboxes = new Map();
  const porteChipsRow = el('div', 'studio-chip-row');
  porteChipsRow.id = 'studio-porte-chips';

  const quickCustomMinInp = el('input');
  quickCustomMinInp.type = 'number';
  quickCustomMinInp.min = '0';
  quickCustomMinInp.step = '10000';
  quickCustomMinInp.placeholder = '0';
  quickCustomMinInp.title = 'Quantidade mínima de seguidores na consulta personalizada';

  const quickCustomMaxInp = el('input');
  quickCustomMaxInp.type = 'number';
  quickCustomMaxInp.min = '0';
  quickCustomMaxInp.step = '10000';
  quickCustomMaxInp.placeholder = '200.000';
  quickCustomMaxInp.title = 'Quantidade máxima de seguidores na consulta personalizada';

  const customRangeInlineRow = el('div', 'studio-custom-range-row');
  customRangeInlineRow.id = 'studio-custom-range-row';
  customRangeInlineRow.append(
    el('span', null, 'Mín.'),
    quickCustomMinInp,
    el('span', null, 'até'),
    quickCustomMaxInp,
    el('span', null, 'seguidores')
  );

  for (const cfg of rangeCheckConfigs) {
    const isAct = selectedRangePresets.has(cfg.id);
    const chipBtn = el('button', `studio-chip studio-porte-chip${isAct ? ' is-checked' : ''}`, cfg.label);
    chipBtn.type = 'button';
    chipBtn.dataset.rangePreset = cfg.id;
    chipBtn.setAttribute('aria-pressed', String(isAct));

    const chkProxy = { checked: isAct };
    chipBtn.addEventListener('click', () => {
      if (selectedRangePresets.has(cfg.id)) {
        selectedRangePresets.delete(cfg.id);
      } else {
        selectedRangePresets.add(cfg.id);
      }
      syncRangeControlsFromCheckboxes();
      const filteredNow = getFilteredAndSortedArtists();
      if (!selectedFilterArtistId && filteredNow.length && !filteredNow.some(x => x.artist.id === activeFichaTalentId)) {
        activeFichaTalentId = filteredNow[0].artist.id;
        loadFicha360();
      }
      render();
    });

    rangeQuickCheckboxes.set(cfg.id, { chk: chkProxy, lbl: chipBtn, cfg });
    porteChipsRow.append(chipBtn);
  }

  // Select em memória para manter sincronia interna sem exibir caixa duplicada
  const followerRange = el('select');
  followerRange.id = 'studio-follower-range';
  for (const [val, txt] of [
    ['100k_200k', '100 a 200 mil'],
    ['200k_500k', '200 a 500 mil'],
    ['500k_1m', '500 mil a 1 milhão'],
    ['1m_plus', 'Acima de 1 milhão'],
    ['custom', 'Personalizado'],
    ['all', 'Todos os portes']
  ]) {
    followerRange.append(new Option(txt, val));
  }
  followerRange.value = 'all';

  const syncCustomFromInline = () => {
    selectedRangePresets.add('custom');
    const customEntry = rangeQuickCheckboxes.get('custom');
    if (customEntry) {
      customEntry.chk.checked = true;
      customEntry.lbl.classList.add('is-checked');
      customEntry.lbl.setAttribute('aria-pressed', 'true');
    }
    customRangeInlineRow.classList.add('is-open');
    minFollowersInp.value = quickCustomMinInp.value;
    maxFollowersInp.value = quickCustomMaxInp.value;
    followerRange.value = 'custom';
    render();
  };
  quickCustomMinInp.addEventListener('input', syncCustomFromInline);
  quickCustomMaxInp.addEventListener('input', syncCustomFromInline);

  // Período (Data Início e Data Final com Modal de Calendário Interativo)
  let periodStartDate = '';
  let periodEndDate = '';
  let availableCollectionDates = ['2026-10-19', '2026-11-03', '2026-11-11', '2026-11-18'];

  const dateTriggerBtn = el('button', 'studio-date-trigger');
  dateTriggerBtn.type = 'button';
  dateTriggerBtn.id = 'studio-date-modal-trigger';
  dateTriggerBtn.title = 'Clique para abrir o Calendário e selecionar Data Início e Data Final da Pesquisa';
  const dateTriggerText = el('span', null, '📅 19/10/2026 → 18/11/2026');
  dateTriggerBtn.append(dateTriggerText);

  // Mantém os inputs Mín/Máx sincronizados em memória e no checkbox Editável do topo
  const minFollowersInp = el('input');
  minFollowersInp.type = 'number';
  minFollowersInp.min = '0';
  minFollowersInp.step = '10000';
  minFollowersInp.value = '0';
  const maxFollowersInp = el('input');
  maxFollowersInp.type = 'number';
  maxFollowersInp.min = '0';
  maxFollowersInp.step = '10000';
  maxFollowersInp.value = '200000';

  function formatBrDate(iso) {
    if (!iso || String(iso).length < 10) return '—';
    const s = String(iso).slice(0, 10);
    return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  }

  function updateDateTriggerLabel() {
    const sDate = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    const eDate = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    dateTriggerText.textContent = `📅 ${formatBrDate(sDate)} → ${formatBrDate(eDate)}`;
  }

  // Modal de Calendário para Seleção de Data Início e Data Final
  const calendarModal = el('dialog', 'studio-calendar-dialog');
  calendarModal.id = 'studio-period-calendar-modal';
  document.body.append(calendarModal);

  let calViewYear = 2026;
  let calViewMonth = 10; // 0-indexed: 10 = Novembro, 9 = Outubro
  let tempStart = '';
  let tempEnd = '';
  let selectingField = 'start';

  function openPeriodCalendarModal() {
    tempStart = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    tempEnd = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    const refIso = tempEnd || '2026-11-18';
    calViewYear = Number(refIso.slice(0, 4)) || 2026;
    calViewMonth = (Number(refIso.slice(5, 7)) || 11) - 1;
    selectingField = 'start';
    renderPeriodCalendarModal();
    if (!calendarModal.open) calendarModal.showModal();
  }

  function renderPeriodCalendarModal() {
    calendarModal.replaceChildren();
    const head = el('div', 'studio-cal-head');
    const headLeft = el('div');
    headLeft.append(
      el('span', 'studio-eyebrow', 'FILTRO DE PERÍODO AUDITADO · SÉRIES HISTÓRICAS REAIS (4 MÍDIAS)'),
      el('h3', null, '📅 Selecionar Data Início e Data Final da Pesquisa'),
      el('p', null, 'Escolha o dia inicial e o dia final no calendário abaixo (os dias com ponto verde possuem coleta verificada gravada no banco) para consultar os números e o crescimento real no período.')
    );
    const closeBtn = el('button', 'secondary-button', '✕ Fechar');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => calendarModal.close());
    head.append(headLeft, closeBtn);
    calendarModal.append(head);

    // Atalhos rápidos de janela real
    const presetsRow = el('div', 'studio-cal-presets');
    const latestAvail = availableCollectionDates.at(-1) || '2026-11-18';
    const earliestAvail = availableCollectionDates[0] || '2026-10-19';
    const mid15Avail = availableCollectionDates.find(d => d >= '2026-11-01') || '2026-11-03';
    const mid7Avail = availableCollectionDates.find(d => d >= '2026-11-10') || '2026-11-11';

    for (const [lblTxt, pStart, pEnd] of [
      ['⚡ Últimos 7 dias verificados (11/11 → 18/11)', mid7Avail, latestAvail],
      ['📈 Últimos 15 dias verificados (03/11 → 18/11)', mid15Avail, latestAvail],
      ['🗓 Ciclo completo 30 dias (19/10 → 18/11)', earliestAvail, latestAvail],
      ['🔍 1ª Quinzena (19/10 → 03/11)', earliestAvail, mid15Avail]
    ]) {
      const pb = el('button', 'secondary-button', lblTxt);
      pb.type = 'button';
      pb.style.height = '26px';
      pb.style.fontSize = '11px';
      if (tempStart === pStart && tempEnd === pEnd) {
        pb.style.borderColor = '#00f0ff';
        pb.style.color = '#a5f3fc';
      }
      pb.addEventListener('click', () => {
        tempStart = pStart;
        tempEnd = pEnd;
        calViewYear = Number(pEnd.slice(0, 4));
        calViewMonth = Number(pEnd.slice(5, 7)) - 1;
        renderPeriodCalendarModal();
      });
      presetsRow.append(pb);
    }
    calendarModal.append(presetsRow);

    // Caixas de Data Início e Data Final
    const inputsRow = el('div', 'studio-cal-inputs-row');
    const boxStart = el('label', `studio-cal-input-box ${selectingField === 'start' ? 'is-selecting' : ''}`);
    boxStart.append(el('span', null, '1. Data Início (Base de Comparação)'));
    const inpStart = el('input');
    inpStart.type = 'date';
    inpStart.value = tempStart;
    inpStart.addEventListener('focus', () => {
      selectingField = 'start';
      boxStart.classList.add('is-selecting');
      boxEnd.classList.remove('is-selecting');
    });
    inpStart.addEventListener('change', () => {
      if (inpStart.value) {
        tempStart = inpStart.value;
        if (tempEnd && tempStart > tempEnd) tempEnd = tempStart;
        renderPeriodCalendarModal();
      }
    });
    boxStart.append(inpStart);

    const boxEnd = el('label', `studio-cal-input-box ${selectingField === 'end' ? 'is-selecting' : ''}`);
    boxEnd.append(el('span', null, '2. Data Final (Fotografia Alvo)'));
    const inpEnd = el('input');
    inpEnd.type = 'date';
    inpEnd.value = tempEnd;
    inpEnd.addEventListener('focus', () => {
      selectingField = 'end';
      boxEnd.classList.add('is-selecting');
      boxStart.classList.remove('is-selecting');
    });
    inpEnd.addEventListener('change', () => {
      if (inpEnd.value) {
        tempEnd = inpEnd.value;
        if (tempStart && tempEnd < tempStart) tempStart = tempEnd;
        renderPeriodCalendarModal();
      }
    });
    boxEnd.append(inpEnd);
    inputsRow.append(boxStart, boxEnd);
    calendarModal.append(inputsRow);

    // Navegação do Calendário Mensal Visual
    const navRow = el('div', 'studio-cal-nav');
    const prevMonthBtn = el('button', 'secondary-button', '◀ Mês Anterior');
    prevMonthBtn.type = 'button';
    prevMonthBtn.addEventListener('click', () => {
      calViewMonth--;
      if (calViewMonth < 0) {
        calViewMonth = 11;
        calViewYear--;
      }
      renderPeriodCalendarModal();
    });
    const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const monthTitle = el('strong', null, `${monthNames[calViewMonth]} de ${calViewYear}`);
    const nextMonthBtn = el('button', 'secondary-button', 'Próximo Mês ▶');
    nextMonthBtn.type = 'button';
    nextMonthBtn.addEventListener('click', () => {
      calViewMonth++;
      if (calViewMonth > 11) {
        calViewMonth = 0;
        calViewYear++;
      }
      renderPeriodCalendarModal();
    });
    navRow.append(prevMonthBtn, monthTitle, nextMonthBtn);
    calendarModal.append(navRow);

    // Grade de dias do calendário
    const calGrid = el('div', 'studio-cal-grid');
    for (const wd of ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']) {
      calGrid.append(el('div', 'studio-cal-weekday', wd));
    }

    const firstDayOfMonth = new Date(Date.UTC(calViewYear, calViewMonth, 1));
    const startWeekday = firstDayOfMonth.getUTCDay();
    const daysInMonth = new Date(Date.UTC(calViewYear, calViewMonth + 1, 0)).getUTCDate();
    const availSet = new Set(availableCollectionDates);

    for (let i = 0; i < startWeekday; i++) {
      const emptyCell = el('div', 'studio-cal-day is-outside', '');
      calGrid.append(emptyCell);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calViewYear}-${String(calViewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const classes = ['studio-cal-day'];
      if (availSet.has(iso)) classes.push('has-collection');
      if (tempStart && tempEnd && iso > tempStart && iso < tempEnd) classes.push('in-range');
      if (iso === tempStart) classes.push('is-start');
      if (iso === tempEnd) classes.push('is-end');

      const dayBtn = el('button', classes.join(' '), String(d));
      dayBtn.type = 'button';
      dayBtn.title = availSet.has(iso)
        ? `${formatBrDate(iso)} — Coleta verificada disponível no banco`
        : `${formatBrDate(iso)} — Clique para selecionar`;
      dayBtn.addEventListener('click', () => {
        if (selectingField === 'start') {
          tempStart = iso;
          if (tempEnd && tempStart > tempEnd) tempEnd = tempStart;
          selectingField = 'end';
        } else {
          if (tempStart && iso < tempStart) {
            tempEnd = tempStart;
            tempStart = iso;
          } else {
            tempEnd = iso;
          }
          selectingField = 'start';
        }
        renderPeriodCalendarModal();
      });
      calGrid.append(dayBtn);
    }
    calendarModal.append(calGrid);

    // Pílulas com as datas reais de coleta gravadas no banco SQLite
    const chipsBox = el('div', 'studio-cal-dates-chips');
    chipsBox.append(el('small', null, '🟢 Datas com fotografia verificada no banco:'));
    for (const dIso of availableCollectionDates) {
      const dbChip = el('button', 'secondary-button', formatBrDate(dIso));
      dbChip.type = 'button';
      dbChip.style.height = '22px';
      dbChip.style.padding = '0 8px';
      dbChip.style.fontSize = '10.5px';
      if (dIso === tempStart || dIso === tempEnd) {
        dbChip.style.borderColor = '#00f0ff';
        dbChip.style.color = '#a5f3fc';
      }
      dbChip.addEventListener('click', () => {
        if (selectingField === 'start') {
          tempStart = dIso;
          if (tempEnd && tempStart > tempEnd) tempEnd = tempStart;
          selectingField = 'end';
        } else {
          if (tempStart && dIso < tempStart) {
            tempEnd = tempStart;
            tempStart = dIso;
          } else {
            tempEnd = dIso;
          }
          selectingField = 'start';
        }
        calViewYear = Number(dIso.slice(0, 4));
        calViewMonth = Number(dIso.slice(5, 7)) - 1;
        renderPeriodCalendarModal();
      });
      chipsBox.append(dbChip);
    }
    calendarModal.append(chipsBox);

    // Rodapé do modal com botão Aplicar Consulta Real e Limpar Período
    const foot = el('div', 'studio-cal-foot');
    const resetPeriodBtn = el('button', 'secondary-button', '↺ Usar Ciclo Padrão (Todas as Datas)');
    resetPeriodBtn.type = 'button';
    resetPeriodBtn.addEventListener('click', () => {
      periodStartDate = '';
      periodEndDate = '';
      updateDateTriggerLabel();
      calendarModal.close();
      load(false);
    });

    const applyPeriodBtn = el('button', 'studio-button', `⚡ Consultar Período (${formatBrDate(tempStart)} → ${formatBrDate(tempEnd)})`);
    applyPeriodBtn.type = 'button';
    applyPeriodBtn.style.background = 'linear-gradient(135deg, #00f0ff, #9333ea)';
    applyPeriodBtn.style.borderColor = '#ffffff';
    applyPeriodBtn.style.fontWeight = '800';
    applyPeriodBtn.addEventListener('click', () => {
      periodStartDate = tempStart;
      periodEndDate = tempEnd;
      updateDateTriggerLabel();
      calendarModal.close();
      load(false);
    });
    foot.append(resetPeriodBtn, applyPeriodBtn);
    calendarModal.append(foot);
  }

  dateTriggerBtn.addEventListener('click', openPeriodCalendarModal);

  // FILTRO 4 — PERÍODO (Seção 5: Últimos 7, 15, 30, 90 dias ou Personalizado com modal de calendário)
  const periodSelect = el('select');
  periodSelect.id = 'studio-period-select';
  periodSelect.setAttribute('aria-label', 'Selecionar período de análise');
  for (const [val, txt] of [
    ['7', 'Últimos 7 dias'],
    ['15', 'Últimos 15 dias'],
    ['30', 'Últimos 30 dias'],
    ['90', 'Últimos 90 dias'],
    ['custom', 'Personalizado (Calendário)']
  ]) {
    periodSelect.append(new Option(txt, val));
  }
  periodSelect.value = '30';

  const periodControlWrap = el('div', 'studio-period-control-wrap');
  periodControlWrap.append(periodSelect, dateTriggerBtn);

  periodSelect.addEventListener('change', () => {
    const v = periodSelect.value;
    if (v === 'custom') {
      openPeriodCalendarModal();
      return;
    }
    const latestAvail = availableCollectionDates.at(-1) || '2026-11-18';
    const earliestAvail = availableCollectionDates[0] || '2026-10-19';
    if (v === '7') {
      periodStartDate = availableCollectionDates.find(d => d >= '2026-11-10') || '2026-11-11';
      periodEndDate = latestAvail;
    } else if (v === '15') {
      periodStartDate = availableCollectionDates.find(d => d >= '2026-11-01') || '2026-11-03';
      periodEndDate = latestAvail;
    } else if (v === '30' || v === '90') {
      periodStartDate = '';
      periodEndDate = '';
    }
    const mainDaysSel = document.querySelector('#filters select[name="days"]');
    if (mainDaysSel && [...mainDaysSel.options].some(o => o.value === v)) {
      mainDaysSel.value = v;
    }
    updateDateTriggerLabel();
    load(false);
  });

  // Ordenação, Limite, Comparar 2º artista e Localização Geográfica (recolhidos em "Filtros Avançados" — Seção 5.1)
  const sortSelect = el('select');
  sortSelect.id = 'studio-sort-picker';
  sortSelect.setAttribute('aria-label', 'Ordenar artistas por');
  for (const [val, txt] of [
    ['growth_pct', 'Maior crescimento %'],
    ['growth_abs', 'Maior ganho de seguidores'],
  ]) {
    sortSelect.append(new Option(txt, val));
  }
  sortSelect.value = 'growth_pct';

  const limitSelect = el('select');
  limitSelect.id = 'studio-limit-picker';
  limitSelect.setAttribute('aria-label', 'Limite de resultados');
  // Ajuste reunião 04/12: seletor de quantidade visível na barra de resumo (5 era pouco; agora padrão 20 e opção "Todos")
  for (const [val, txt] of [
    ['5', '5'],
    ['10', '10'],
    ['20', '20'],
    ['50', '50'],
    ['100000', 'Todos']
  ]) {
    limitSelect.append(new Option(txt, val));
  }
  limitSelect.value = '20';

  const comparePicker = el('select');
  comparePicker.id = 'studio-compare-picker';
  comparePicker.setAttribute('aria-label', 'Comparar com 2º artista na Ficha 360°');

  // Filtros geográficos nos Filtros Avançados (sincronizados com #filters)
  const geoRegionSelect = el('select');
  geoRegionSelect.id = 'studio-geo-region';
  geoRegionSelect.setAttribute('aria-label', 'Filtrar localização por região');
  for (const [val, txt] of [
    ['', 'Brasil inteiro (Todas as regiões)'],
    ['Sudeste', 'Sudeste'],
    ['Sul', 'Sul'],
    ['Nordeste', 'Nordeste'],
    ['Centro-Oeste', 'Centro-Oeste'],
    ['Norte', 'Norte']
  ]) {
    geoRegionSelect.append(new Option(txt, val));
  }

  const geoUfSelect = el('select');
  geoUfSelect.id = 'studio-geo-uf';
  geoUfSelect.setAttribute('aria-label', 'Filtrar localização por estado (UF)');
  geoUfSelect.append(new Option('Todos os estados (UF)', ''));
  for (const ufCode of ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO']) {
    geoUfSelect.append(new Option(ufCode, ufCode));
  }

  geoRegionSelect.addEventListener('change', () => {
    const mainReg = document.querySelector('#filters select[name="region"]');
    if (mainReg) {
      mainReg.value = geoRegionSelect.value;
      mainReg.dispatchEvent(new Event('change', { bubbles: true }));
    }
    render();
  });

  geoUfSelect.addEventListener('change', () => {
    const mainUf = document.querySelector('#filters select[name="uf"]');
    if (mainUf) {
      mainUf.value = geoUfSelect.value;
      mainUf.dispatchEvent(new Event('change', { bubbles: true }));
    }
    render();
  });

  // Helper para criar campo leve sem caixa pesada (label discreto + controle)
  const makeCleanField = (labelTxt, controlEl, extraCls = '') => {
    const wrap = el('div', `studio-field${extraCls ? ' ' + extraCls : ''}`);
    const lbl = el('span', 'studio-field-label', labelTxt);
    wrap.append(lbl, controlEl);
    return wrap;
  };

  // Linha Principal dos Filtros (Seção 5):
  // 1. O que você procura? | 2. Categoria | 3. Plataformas | 4. Período | Data Início e Data Final da Pesquisa
  const primaryRow = el('div', 'studio-primary-row');
  primaryRow.append(
    makeCleanField('Categoria', categorySelect, 'studio-field-category'),
    makeCleanField('Plataformas', mediaCheckRow, 'studio-field-medias'),
    makeCleanField('Período', periodSelect, 'studio-field-period'),
    makeCleanField('Datas', dateTriggerBtn, 'studio-field-daterange')
  );
  // Esboço 05/12: "Buscar artista" sai do topo e entra na linha dos filtros, depois do Período
  const quickSearchInput = document.getElementById('artist-quick-search');
  const quickSearchBtn = document.getElementById('artist-quick-btn');
  const quickSearchList = document.getElementById('talent-datalist');
  if (quickSearchInput && quickSearchBtn) {
    const searchWrap = el('div', 'studio-search-inline');
    searchWrap.append(quickSearchInput);
    if (quickSearchList) searchWrap.append(quickSearchList);
    searchWrap.append(quickSearchBtn);
    primaryRow.append(makeCleanField('Buscar artista', searchWrap, 'studio-field-search'));
  }
  // Menos é mais: o calendário só aparece quando o período é "Personalizado"
  const dateRangeField = primaryRow.querySelector('.studio-field-daterange');
  const syncDateFieldVisibility = () => {
    if (dateRangeField) dateRangeField.style.display = periodSelect.value === 'custom' ? '' : 'none';
  };
  syncDateFieldVisibility();
  periodSelect.addEventListener('change', syncDateFieldVisibility);

  // Área Recolhida "FILTROS AVANÇADOS" (Seção 5.1)
  const porteSection = el('div', 'studio-porte-section');
  porteSection.append(
    makeCleanField('Faixas de seguidores', porteChipsRow, 'studio-field-porte'),
    customRangeInlineRow
  );

  // Filtros Avançados sempre abertos (fixos) e destacados — não recolhem mais
  const moreSection = el('div', 'studio-more-section is-fixed');
  const moreToggleBtn = el('div', 'studio-more-toggle');
  moreToggleBtn.id = 'studio-more-btn';
  const moreCaret = el('i', 'studio-more-caret', '⚙');
  const moreBtnLabel = el('span', 'studio-more-title', ' Filtros Avançados ');
  const moreSummarySpan = el('span', 'studio-more-summary', '(Todos os portes · Maior crescimento % · Brasil)');
  moreSummarySpan.id = 'studio-more-summary';
  moreToggleBtn.append(moreCaret, moreBtnLabel, moreSummarySpan);

  const moreBody = el('div', 'studio-more-body is-open');
  moreBody.id = 'studio-more-body';
  const moreControlsGrid = el('div', 'studio-more-grid');
  moreControlsGrid.append(
    makeCleanField('Ordenar por', sortSelect),
    makeCleanField('Região geográfica', geoRegionSelect),
    makeCleanField('Estado (UF)', geoUfSelect)
  );
  porteSection.title = 'Nenhuma faixa marcada = todos os portes. Vale a maior rede entre as plataformas selecionadas.';
  moreBody.append(porteSection, moreControlsGrid);

  moreSection.append(moreToggleBtn, moreBody);

  // Barra Unificada de Filtros Ativos (Chips removíveis com × + Contador de talentos encontrados)
  const activeFilterBanner = el('div', 'studio-status-bar');
  activeFilterBanner.setAttribute('role', 'status');
  activeFilterBanner.setAttribute('aria-live', 'polite');
  const activeTagsBox = el('div', 'studio-active-tags');
  activeTagsBox.id = 'studio-active-tags';
  // Resumo da pesquisa em destaque: quantos atendem ao filtro, quantos ficaram fora e o total da base
  const foundCountSpan = el('div', 'studio-found-count');
  foundCountSpan.id = 'studio-found-count';
  const limitWrap = el('label', 'studio-limit-inline');
  limitWrap.append(el('span', null, 'Mostrar'), limitSelect);
  const summaryRight = el('div', 'studio-summary-right');
  summaryRight.append(foundCountSpan, limitWrap);
  activeFilterBanner.append(activeTagsBox, summaryRight);

  // Barra Executiva Exclusiva do MODO AVANÇADO (Telemetria Real + Atalhos + Exportação CSV instantânea)
  const advCommandBar = el('div', 'studio-advanced-bar');
  advCommandBar.id = 'studio-advanced-command-bar';
  advCommandBar.hidden = document.body.dataset.radarMode !== 'advanced';

  const advTopRow = el('div', 'studio-advanced-bar-top');
  const advTitleWrap = el('div', 'studio-advanced-title');
  advTitleWrap.append(
    el('span', 'studio-adv-pill', '⚡ MODO AVANÇADO ATIVO'),
    el('strong', null, 'Central Analítica Completa — Ficha 360°, Multi-Plataforma, Emergentes & Mapa Territorial')
  );

  const advActionsWrap = el('div', 'studio-advanced-actions');
  const mkAdvJump = (label, targetFn) => {
    const b = el('button', 'studio-adv-jump-btn', label);
    b.type = 'button';
    b.addEventListener('click', targetFn);
    return b;
  };
  const advExportCsvBtn = el('button', 'studio-button studio-btn-sm', '📥 Exportar CSV');
  advExportCsvBtn.type = 'button';
  advExportCsvBtn.title = 'Baixar planilha CSV (Excel / Google Sheets) com todos os artistas e métricas do recorte filtrado';

  advActionsWrap.append(
    mkAdvJump('◉ Ficha 360°', () => {
      const firstId = activeFichaTalentId || getFilteredAndSortedArtists()[0]?.artist?.id || crossArtists[0]?.id;
      openFichaScreen(firstId);
    }),
    mkAdvJump('📈 Gráfico Visual', () => {
      content.hidden = false;
      advVisualChartPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
    mkAdvJump('📊 Panorama & Multi-Mídia', () => {
      content.hidden = false;
      tableCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
    ...(SHOW_SMART_ALERTS
      ? [
          mkAdvJump('🚀 Emergentes', () => {
            content.hidden = false;
            emergingPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          })
        ]
      : []),
    mkAdvJump('🗺 Mapa Territorial', () => {
      const gSec = document.getElementById('radar-map-opportunities-section') || document.querySelector('main .geo-grid');
      if (gSec) {
        gSec.hidden = false;
        gSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }),
    advExportCsvBtn
  );
  advTopRow.append(advTitleWrap, advActionsWrap);

  const advMetricsStrip = el('div', 'studio-advanced-metrics');
  advMetricsStrip.id = 'studio-advanced-metrics';
  advCommandBar.append(advTopRow, advMetricsStrip);

  // Esboço 05/12: cards do Radar (indicadores + categorias) ficam abaixo dos filtros e só aparecem depois do Buscar
  const searchPrompt = el('div', 'studio-search-prompt');
  searchPrompt.id = 'studio-search-prompt';
  searchPrompt.setAttribute('role', 'status');
  searchPrompt.setAttribute('aria-live', 'polite');
  const resultCardsHost = el('div', 'studio-result-cards');
  resultCardsHost.id = 'studio-result-cards';
  header.append(viewNavBar, headerTop, primaryRow, moreSection, searchPrompt, resultCardsHost, activeFilterBanner, advCommandBar);

  function mountResultCards() {
    const execKpisEl = document.getElementById('executive-kpis');
    if (execKpisEl && execKpisEl.parentElement !== resultCardsHost) resultCardsHost.prepend(execKpisEl);
    const catBar = document.querySelector('.home3-categories-bar');
    if (catBar && catBar.parentElement !== resultCardsHost) resultCardsHost.append(catBar);
  }

  // 05/12: no Descobrir nada de resultado aparece antes do Buscar. O Buscar faz o Radar consultar as APIs de novo
  // e só depois mostra indicadores, categorias, resumo e lista.
  let searchSubmitted = false;
  let searchInProgress = false;
  function renderSearchPrompt() {
    searchPrompt.replaceChildren();
    if (searchInProgress) {
      searchPrompt.classList.add('is-loading');
      searchPrompt.append(
        el('span', 'studio-search-spinner'),
        el('strong', null, 'Buscando nas plataformas…'),
        el('span', null, 'O Radar está consultando Instagram, Spotify, YouTube, TikTok e Deezer para o seu filtro.')
      );
    } else {
      searchPrompt.classList.remove('is-loading');
      searchPrompt.append(
        el('strong', null, 'Escolha os filtros e clique em Buscar'),
        el('span', null, 'O Radar só consulta e mostra os artistas depois da sua busca.')
      );
    }
  }
  renderSearchPrompt();
  function setSearchSubmitted(on) {
    searchSubmitted = Boolean(on);
    document.body.classList.toggle('radar-search-submitted', searchSubmitted);
    if (searchSubmitted) mountResultCards();
  }
  async function runRadarSearch() {
    if (searchInProgress) return;
    searchInProgress = true;
    setSearchSubmitted(false);
    renderSearchPrompt();
    render();
    try {
      await load(false);
    } finally {
      searchInProgress = false;
      renderSearchPrompt();
      setSearchSubmitted(true);
      render();
    }
  }
  quickSearchBtn?.addEventListener('click', () => runRadarSearch());
  quickSearchInput?.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') runRadarSearch();
  });

  // =========================================================================
  // BLOCO 2: FICHA 360° DO ARTISTA (SEÇÃO 8: 4 SEÇÕES ESTRATÉGICAS)
  // =========================================================================
  const fichaPanel = el('article', 'studio-panel studio-ficha-360');
  fichaPanel.id = 'studio-ficha-360';
  fichaPanel.hidden = !fichaExplicitlyOpen;
  const fichaHead = el('div', 'studio-panel-title');
  const fichaHeadLeft = el('div');
  const fichaHeadTitle = el('h3', null, 'Ficha 360° do Artista');
  fichaHeadTitle.id = 'studio-ficha-360-title';
  fichaHeadLeft.append(fichaHeadTitle);
  const fichaHeadRight = el('div', 'studio-ficha-actions');
  fichaHeadRight.style.display = 'flex';
  fichaHeadRight.style.gap = '8px';
  fichaHeadRight.style.flexWrap = 'wrap';
  const scrollToMapBtn = el('button', 'secondary-button', '⌖ Ver no Mapa de Oportunidades ↓');
  scrollToMapBtn.type = 'button';
  scrollToMapBtn.addEventListener('click', () => {
    closeFichaScreen(false, false);
    switchDiscoveryView('map', true);
  });
  const closeFichaBtn = el('button', 'studio-ficha-close', '✕');
  closeFichaBtn.type = 'button';
  closeFichaBtn.title = 'Fechar a Ficha 360° (Esc)';
  closeFichaBtn.setAttribute('aria-label', 'Fechar a Ficha 360°');
  closeFichaBtn.addEventListener('click', () => closeFichaScreen());
  // "Comparar com 2º artista" removido da Ficha 360° (menos é mais); comparePicker fica só em memória, sem 2º artista
  fichaHeadRight.append(scrollToMapBtn, closeFichaBtn);
  fichaHead.append(fichaHeadLeft, fichaHeadRight);
  const fichaBody = el('div', 'studio-ficha-body');
  const compareHost = el('div', 'studio-compare-host');
  compareHost.hidden = true;
  fichaPanel.append(fichaHead, fichaBody, compareHost);

  // Ficha 360° em modal: fundo escurecido, fecha no ✕, no Esc ou clicando fora
  const fichaModal = el('div', 'studio-ficha-modal');
  fichaModal.id = 'studio-ficha-modal';
  fichaModal.hidden = !fichaExplicitlyOpen;
  fichaModal.setAttribute('role', 'dialog');
  fichaModal.setAttribute('aria-modal', 'true');
  fichaModal.setAttribute('aria-labelledby', 'studio-ficha-360-title');
  const fichaBackdrop = el('div', 'studio-ficha-backdrop');
  fichaBackdrop.addEventListener('click', () => closeFichaScreen());
  fichaModal.append(fichaBackdrop, fichaPanel);
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && fichaExplicitlyOpen) closeFichaScreen();
  });

  // =========================================================================
  // BLOCO 2.1: LISTA OBJETIVA DE RESULTADOS — DESCOBRIR TALENTOS (SEÇÃO 4.1 E SEÇÃO 7)
  // =========================================================================
  const discoveryListPanel = el('article', 'studio-panel studio-discovery-list-panel');
  discoveryListPanel.id = 'studio-discovery-list-panel';
  const discListHead = el('div', 'studio-panel-title');
  const discListHeadLeft = el('div');
  const discListTitle = el('h3', null, 'Artistas Encontrados — Priorizados por Oportunidade de Crescimento');
  const discListSub = el('span', 'studio-source', 'Clique em "Ficha 360°" em qualquer artista para inspecionar métricas por plataforma, evolução histórica e análise de oportunidade.');
  discListHeadLeft.append(discListTitle, discListSub);
  discListHead.append(discListHeadLeft);
  const discoveryListBody = el('div', 'studio-discovery-list-body');
  discoveryListPanel.append(discListHead, discoveryListBody);

  // =========================================================================
  // BLOCO 2.2: ARTISTAS MONITORADOS — CARTEIRA SALVA & EVOLUÇÃO APROFUNDADA (SEÇÃO 4.2)
  // =========================================================================
  const monitoredPanel = el('article', 'studio-panel studio-monitored-panel');
  monitoredPanel.id = 'studio-monitored-view';
  monitoredPanel.hidden = true;
  const monHead = el('div', 'studio-panel-title');
  const monHeadLeft = el('div');
  monHeadLeft.append(
    el('span', 'studio-eyebrow', 'CARTEIRA DE MONITORAMENTO APROFUNDADO · RELATÓRIO DE EVOLUÇÃO DIÁRIA · 5 PLATAFORMAS INTEGRADAS'),
    el('h3', null, '★ Artistas Monitorados — Acompanhamento Próximo, Inicial vs. Atual e Evolução Diária')
  );
  const monAddForm = el('form', 'studio-monitored-add-form');
  const monQuickSelect = el('select', 'studio-mon-quick-select');
  monQuickSelect.title = 'Selecionar um artista existente do catálogo para salvar na carteira de Monitoramento Aprofundado';
  monQuickSelect.append(new Option('+ Salvar artista do catálogo na carteira...', ''));
  const monFeedbackBar = el('div', 'studio-mon-feedback-bar');
  monFeedbackBar.hidden = true;
  let monFeedbackTimer = null;
  function showMonitoredFeedback(msg, tone = 'success') {
    if (!monFeedbackBar) return;
    monFeedbackBar.textContent = msg;
    monFeedbackBar.dataset.tone = tone;
    monFeedbackBar.hidden = false;
    if (monFeedbackTimer) clearTimeout(monFeedbackTimer);
    monFeedbackTimer = setTimeout(() => {
      monFeedbackBar.hidden = true;
    }, 6000);
  }

  monQuickSelect.addEventListener('change', async () => {
    const tId = monQuickSelect.value;
    if (!tId) return;
    const found = crossArtists.find(a => a.id === tId);
    monQuickSelect.value = '';
    const res = await toggleArtistWatchlist(tId, 'add');
    if (res?.ok) {
      activeMonitoredBand = 'saved_watchlist';
      showMonitoredFeedback(`★ ${found?.name || 'Artista'} salvo em Minha Carteira Salva!`, 'success');
      render();
    } else {
      showMonitoredFeedback('Não foi possível salvar o artista na carteira. Tente novamente.', 'error');
    }
  });

  const monAddInp = el('input');
  monAddInp.type = 'search';
  monAddInp.placeholder = 'Ou prospectar novo artista nas 5 APIs...';
  monAddInp.autocomplete = 'off';
  const monAddBtn = el('button', 'studio-button', '+ Prospectar & Salvar ★');
  monAddBtn.type = 'submit';
  monAddForm.append(monQuickSelect, monAddInp, monAddBtn);
  monAddForm.addEventListener('submit', e => {
    e.preventDefault();
    const typed = monAddInp.value.trim();
    monAddInp.value = '';
    openProspectAndSaveModal(typed, typed.length >= 2);
  });
  monHead.append(monHeadLeft, monAddForm);

  let activeMonitoredBand = 'saved_watchlist';
  const monTierCardsBar = el('div', 'studio-monitored-tiers-bar');
  const monTierBtns = new Map();
  const monTierConfigs = [
    { id: 'saved_watchlist', eyebrow: 'Carteira VIP', title: '★ Minha Carteira Salva', sub: 'Artistas salvos para monitoramento próximo e evolução diária', color: '#fbbf24' },
    { id: '0_50k', eyebrow: '0 a 50 mil', title: '1. Novos Talentos', sub: 'Descobertas iniciais acelerando rumo a 50 mil', color: '#4ade80' },
    { id: '50k_100k', eyebrow: '50 a 100 mil', title: '2. Em Ascensão', sub: 'Artistas rompendo a barreira de 50 a 100 mil', color: '#38bdf8' },
    { id: '100k_200k', eyebrow: '100 a 200 mil', title: '3. Em Expansão', sub: 'Tração forte rumo à consolidação nacional', color: '#e879f9' },
    { id: '200k_plus', eyebrow: '+200 mil', title: '4. Consolidados', sub: 'Artistas acima de 200 mil com crescimento monitorado', color: '#a78bfa' },
    { id: 'all_tiers', eyebrow: 'Todas as faixas', title: 'Todos por Faixa', sub: 'Todos os artistas monitorados, agrupados por faixa', color: '#f3f1f8' }
  ];

  for (const tc of monTierConfigs) {
    const tCard = el('button', 'studio-mon-tier-card');
    tCard.type = 'button';
    tCard.dataset.monTier = tc.id;
    tCard.style.setProperty('--tier-c', tc.color);
    tCard.setAttribute('aria-pressed', String(tc.id === activeMonitoredBand));
    const tHead = el('div', 'studio-mon-tier-head');
    const tEyebrow = el('span', 'studio-mon-tier-eyebrow', tc.eyebrow);
    const tCount = el('span', 'studio-mon-tier-count', '0 artistas');
    tHead.append(tEyebrow, tCount);
    const tTitle = el('strong', 'studio-mon-tier-title', tc.title);
    const tSub = el('small', null, tc.sub);
    tCard.append(tHead, tTitle, tSub);
    tCard.addEventListener('click', () => {
      activeMonitoredBand = tc.id;
      for (const [id, entry] of monTierBtns.entries()) {
        entry.btn.setAttribute('aria-pressed', String(id === activeMonitoredBand));
      }
      const effStartIso = periodStartDate || availableCollectionDates[0] || '2026-10-19';
      const effEndIso = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
      renderMonitoredView(effStartIso, effEndIso);
    });
    monTierBtns.set(tc.id, { btn: tCard, countEl: tCount, cfg: tc });
    monTierCardsBar.append(tCard);
  }

  const monitoredBody = el('div', 'studio-table-scroll');
  monitoredPanel.append(monHead, monFeedbackBar, monTierCardsBar, monitoredBody);

  // =========================================================================
  // BLOCO 2.5: COMPARATIVO DIRETO ENTRE AS MÍDIAS SELECIONADAS (2 A 4 MÍDIAS)
  // =========================================================================
  const mediaComparePanel = el('article', 'studio-panel studio-media-compare-panel');
  mediaComparePanel.id = 'studio-media-compare-panel';
  mediaComparePanel.hidden = true;

  // =========================================================================
  // BLOCO 3 & 4: RANKINGS E CRESCIMENTO (SEÇÃO 4.3)
  // =========================================================================
  const content = el('div', 'studio-content');
  content.id = 'studio-compare-content';

  const tableCard = el('article', 'studio-panel studio-table-panel');
  const tt = el('div', 'studio-panel-title');
  const ttTitle = el('h3', null, 'Visão Completa dos Artistas');
  const ttSub = el('span', 'studio-source', 'Indicadores respeitando a métrica original de cada plataforma · Clique no artista para abrir Ficha 360°');
  tt.append(ttTitle, ttSub);
  // 05/12: com um modo só, o Exportar CSV (antes exclusivo do Modo Avançado) fica no card Visão Completa
  const ttActions = el('div', 'studio-table-actions');
  tt.append(ttActions);
  const tableWrap = el('div', 'studio-table-scroll');
  tableCard.append(tt, tableWrap);

  const bottomSplit = el('div', 'studio-bottom-split');

  const chartCard = el('article', 'studio-panel studio-chart');
  const chartTitle = el('div', 'studio-panel-title');
  const chartH3 = el('h3', null, 'PANORAMA VISUAL GERAL');

  const chartNetTabs = el('div');
  chartNetTabs.style.display = 'flex';
  chartNetTabs.style.gap = '4px';
  chartNetTabs.style.flexWrap = 'wrap';
  const chartNetBtns = [];
  for (const [nVal, nLabel] of [
    ['', 'Todas'],
    ['Instagram', 'Instagram'],
    ['Spotify', 'Spotify'],
    ['YouTube', 'YouTube'],
    ['TikTok', 'TikTok'],
    ['Deezer', 'Deezer']
  ]) {
    const nb = el('button', 'secondary-button');
    nb.type = 'button';
    nb.dataset.netTab = nVal;
    nb.style.height = '24px';
    nb.style.padding = '0 8px';
    nb.style.fontSize = '10.5px';
    nb.style.display = 'inline-flex';
    nb.style.alignItems = 'center';
    nb.style.gap = '4px';
    if (nVal && MEDIA_SVG_ICONS[nVal]) {
      nb.append(createMediaIconElement(nVal, 11));
    }
    nb.append(el('span', null, nLabel));
    nb.addEventListener('click', () => {
      selectedNetworks.clear();
      if (!nVal) {
        for (const n of ALL_NETWORKS) selectedNetworks.add(n);
      } else {
        selectedNetworks.add(nVal);
      }
      network.value = nVal;
      render();
    });
    chartNetBtns.push(nb);
    chartNetTabs.append(nb);
  }
  chartTitle.append(chartH3, chartNetTabs);
  const chartInfo = el('p', 'studio-note', 'Clique em qualquer barra para abrir a Ficha 360° do artista.');
  const chart = el('div', 'studio-bars');
  chart.setAttribute('role', 'region');
  chart.setAttribute('aria-label', 'Gráfico de comparação por artista');
  chartCard.append(chartTitle, chartInfo, chart);

  const emergingPanel = el('article', 'studio-panel studio-smart-alerts-panel');
  emergingPanel.id = 'studio-emerging-panel';
  const emergingHead = el('div', 'studio-panel-title');
  const emergingTitleBox = el('div');
  const emergingEyebrow = el('span', 'studio-eyebrow', 'INTELIGÊNCIA DE MERCADO · DETECÇÃO DE OUTLIERS E ANOMALIAS POSITIVAS');
  const emergingH3 = el('h3', null, '🔔 Alertas Inteligentes de Aceleração (Fora do Padrão / Outliers)');
  const emergingNote = el('span', 'studio-source', 'Artistas do recorte atual com aceleração acima da mediana da categoria/filtro · Mesmo ID e ações sincronizadas (360° e Mapa).');
  emergingTitleBox.append(emergingEyebrow, emergingH3, emergingNote);
  emergingHead.append(emergingTitleBox);
  const emergingBody = el('div', 'studio-table-scroll');
  emergingPanel.append(emergingHead, emergingBody);

  // Painel de Gráfico Visual Interativo do Modo Avançado (mesmos dados das APIs do Modo Simples)
  const advVisualChartPanel = el('article', 'studio-panel studio-adv-chart-panel');
  advVisualChartPanel.id = 'studio-advanced-visual-chart';
  const advChartHead = el('div', 'studio-panel-title');
  const advChartTitleWrap = el('div');
  const advChartTitle = el('h3', null, '📈 Gráfico Analítico Multi-Plataforma (Dados Reais das 5 APIs)');
  const advChartSub = el('span', 'studio-source', 'Espelha 100% os mesmos artistas e números das APIs do Modo Simples · Clique em qualquer barra para abrir a Ficha 360°.');
  advChartTitleWrap.append(advChartTitle, advChartSub);

  let activeAdvChartMode = 'lines'; // 'lines' | 'bars' | 'growth'
  const advChartModeGroup = el('div', 'studio-adv-chart-tabs');
  const advChartModeBtns = [];
  for (const [mId, mLbl] of [
    ['lines', '📈 Evolução Histórica'],
    ['bars', '📊 Comparativo 5 APIs'],
    ['growth', '🚀 Crescimento %']
  ]) {
    const b = el('button', 'studio-adv-jump-btn', mLbl);
    b.type = 'button';
    b.dataset.advChartMode = mId;
    b.setAttribute('aria-pressed', String(mId === activeAdvChartMode));
    b.addEventListener('click', () => {
      activeAdvChartMode = mId;
      for (const x of advChartModeBtns) {
        x.setAttribute('aria-pressed', String(x.dataset.advChartMode === activeAdvChartMode));
      }
      renderAdvancedVisualChart(lastRenderedRows);
    });
    advChartModeBtns.push(b);
    advChartModeGroup.append(b);
  }
  advChartHead.append(advChartTitleWrap, advChartModeGroup);
  const advChartLegend = el('div', 'studio-adv-chart-legend');
  const advChartHost = el('div', 'studio-adv-chart-host');
  advVisualChartPanel.append(advChartHead, advChartLegend, advChartHost);

  let advChartResizeTimer = null;
  let advChartLastWidth = 0;
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      const cw = Math.round(advChartHost.clientWidth || 0);
      if (cw > 200 && Math.abs(cw - advChartLastWidth) > 24) {
        advChartLastWidth = cw;
        clearTimeout(advChartResizeTimer);
        advChartResizeTimer = setTimeout(() => {
          if (lastRenderedRows.length || lastLoadedFichaStats) renderAdvancedVisualChart(lastRenderedRows);
        }, 120);
      }
    });
    ro.observe(advChartHost);
  }

  // Cada card só entra se a sua chave estiver ligada; com apenas um, ele ocupa a largura toda
  const bottomCards = [...(SHOW_PANORAMA ? [chartCard] : []), ...(SHOW_SMART_ALERTS ? [emergingPanel] : [])];
  if (bottomCards.length === 1) bottomSplit.classList.add('is-single');
  bottomSplit.append(...bottomCards);
  content.append(advVisualChartPanel, mediaComparePanel, tableCard);
  if (bottomCards.length) content.append(bottomSplit);

  const status = el('p', 'studio-status', 'Base Nacional Sincronizada.');
  status.setAttribute('role', 'status');

  section.append(header, discoveryListPanel, monitoredPanel, content, status);
  document.body.append(fichaModal);
  const subbar = overview.querySelector('.subbar');
  if (subbar) subbar.after(section);
  else overview.append(section);

  const palette = { Instagram: '#f472b6', Spotify: '#4ade80', Deezer: '#c084fc', YouTube: '#38bdf8', TikTok: '#facc15' };
  const classLabels = {
    oficial: 'API Oficial',
    relatorio_autorizado: 'Relatório Verificado',
    observado: 'Observação Verificada',
    calculado: 'Calculado (Série Real)'
  };
  const format = n => Number(n).toLocaleString('pt-BR');
  const formatCompact = n => {
    if (n == null || !Number.isFinite(Number(n))) return '—';
    const abs = Math.abs(Number(n));
    const sign = Number(n) < 0 ? '-' : '';
    if (abs >= 1_000_000) {
      return `${sign}${(abs / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} mi`;
    }
    if (abs >= 1_000) {
      return `${sign}${(abs / 1_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} mil`;
    }
    return `${sign}${abs.toLocaleString('pt-BR')}`;
  };
  const signed = n => (n > 0 ? '+' : '') + format(n);
  const signedCompact = n => (n > 0 ? '+' : '') + formatCompact(n);
  const fmtDelta = c =>
    c && Number.isFinite(c.absolute)
      ? `${signed(c.absolute)}${c.percent != null ? ` (${c.percent > 0 ? '+' : ''}${c.percent.toFixed(1).replace('.', ',')}%)` : ''}`
      : null;
  const date = s => {
    if (!s) return 'Data indisponível';
    const d = new Date(s.length === 10 ? s + 'T12:00:00Z' : s);
    return Number.isFinite(+d) ? d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : s;
  };
  const shortDate = s => {
    if (!s || String(s).length < 10) return '';
    const str = String(s).slice(0, 10);
    return `${str.slice(8, 10)}/${str.slice(5, 7)}`;
  };

  let items = [],
    crossArtists = [],
    catalogTalents = [],
    lastRenderedRows = [],
    lastLoadedFichaStats = null,
    activeCategoryId = '',
    activeCategoryName = '',
    selectedFilterArtistId = '',
    activeSearchQuery = '',
    loadingId = 0,
    fichaReqId = 0,
    activeFichaTalentId = '';

  const normQ = s =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim();

  function artistMatchesSearchQuery(artist, rawQuery) {
    const qNorm = normQ(rawQuery);
    if (!qNorm) return true;
    const nName = normQ(artist?.name || '');
    const nId = normQ(artist?.id || '');
    if (nName.includes(qNorm) || nId.includes(qNorm)) return true;
    const tokens = qNorm.split(/\s+/).filter(Boolean);
    return tokens.length > 1 && tokens.every(t => nName.includes(t));
  }

  function scoreArtistSearchMatch(artist, rawQuery) {
    const qNorm = normQ(rawQuery);
    if (!qNorm) return 0;
    const nName = normQ(artist?.name || '');
    const nId = normQ(artist?.id || '');
    if (nName === qNorm || nId === qNorm) return 100;
    if (nName.startsWith(qNorm)) return 80;
    if (nName.includes(qNorm)) return 60;
    const tokens = qNorm.split(/\s+/).filter(Boolean);
    if (tokens.length > 1 && tokens.every(t => nName.includes(t))) return 40;
    return 0;
  }

  function syncRangeControlsFromCheckboxes() {
    for (const [id, entry] of rangeQuickCheckboxes.entries()) {
      const checked = selectedRangePresets.has(id);
      entry.chk.checked = checked;
      entry.lbl.classList.toggle('is-checked', checked);
      entry.lbl.setAttribute('aria-pressed', String(checked));
    }
    customRangeInlineRow.classList.toggle('is-open', selectedRangePresets.has('custom'));

    if (selectedRangePresets.size === 1) {
      const only = [...selectedRangePresets][0];
      if (only === '100k_200k') {
        followerRange.value = '100k_200k';
        goalPicker.value = 'expanding_100k_200k';
        minFollowersInp.value = '100000';
        maxFollowersInp.value = '200000';
        return;
      }
      if (only === '200k_500k') {
        followerRange.value = '200k_500k';
        goalPicker.value = 'range_200k_500k';
        minFollowersInp.value = '200001';
        maxFollowersInp.value = '500000';
        return;
      }
      if (only === '500k_1m') {
        followerRange.value = '500k_1m';
        goalPicker.value = 'range_500k_1m';
        minFollowersInp.value = '500001';
        maxFollowersInp.value = '1000000';
        return;
      }
      if (only === '1m_plus') {
        followerRange.value = '1m_plus';
        goalPicker.value = 'range_1m_plus';
        minFollowersInp.value = '1000001';
        maxFollowersInp.value = '';
        return;
      }
      if (only === 'custom') {
        followerRange.value = 'custom';
        goalPicker.value = 'all';
        minFollowersInp.value = quickCustomMinInp.value;
        maxFollowersInp.value = quickCustomMaxInp.value;
        return;
      }
    }

    if (selectedRangePresets.size === 0) {
      followerRange.value = 'all';
      if (!['growth', 'high_acceleration', 'multi_media_growth', 'top_abs_gain', 'all'].includes(goalPicker.value)) {
        goalPicker.value = 'growth';
      }
      minFollowersInp.value = '';
      maxFollowersInp.value = '';
      return;
    }

    // Combinação múltipla de faixas de porte (ou com Editável)
    let minUnion = Infinity;
    let maxUnion = 0;
    let hasUnboundedMax = false;
    for (const id of selectedRangePresets) {
      if (id === '100k_200k') {
        minUnion = Math.min(minUnion, 100_000);
        maxUnion = Math.max(maxUnion, 200_000);
      } else if (id === '200k_500k') {
        minUnion = Math.min(minUnion, 200_001);
        maxUnion = Math.max(maxUnion, 500_000);
      } else if (id === '500k_1m') {
        minUnion = Math.min(minUnion, 500_001);
        maxUnion = Math.max(maxUnion, 1_000_000);
      } else if (id === '1m_plus') {
        minUnion = Math.min(minUnion, 1_000_001);
        hasUnboundedMax = true;
      } else if (id === 'custom') {
        const cMin = quickCustomMinInp.value !== '' ? Number(quickCustomMinInp.value) : 0;
        const cMax = quickCustomMaxInp.value !== '' ? Number(quickCustomMaxInp.value) : null;
        if (Number.isFinite(cMin)) minUnion = Math.min(minUnion, cMin);
        if (cMax != null && Number.isFinite(cMax)) maxUnion = Math.max(maxUnion, cMax);
        else hasUnboundedMax = true;
      }
    }
    followerRange.value = 'custom';
    minFollowersInp.value = Number.isFinite(minUnion) ? String(minUnion) : '';
    maxFollowersInp.value = hasUnboundedMax ? '' : maxUnion > 0 ? String(maxUnion) : '';
  }

  goalPicker.addEventListener('change', () => {
    const g = goalPicker.value;
    selectedRangePresets.clear();
    if (g === 'expanding_100k_200k') {
      selectedRangePresets.add('100k_200k');
      sortSelect.value = 'growth_pct';
      activeMonitoredBand = '100k_200k';
    } else if (g === 'range_200k_500k') {
      selectedRangePresets.add('200k_500k');
      sortSelect.value = 'growth_pct';
      activeMonitoredBand = '200k_plus';
    } else if (g === 'range_500k_1m') {
      selectedRangePresets.add('500k_1m');
      sortSelect.value = 'growth_pct';
      activeMonitoredBand = '200k_plus';
    } else if (g === 'range_1m_plus') {
      selectedRangePresets.add('1m_plus');
      sortSelect.value = 'total_reach';
      activeMonitoredBand = '200k_plus';
    } else if (g === 'growth') {
      sortSelect.value = 'growth_pct';
      activeMonitoredBand = 'all_tiers';
    } else if (g === 'high_acceleration') {
      sortSelect.value = 'growth_pct';
      activeMonitoredBand = 'all_tiers';
    } else if (g === 'multi_media_growth') {
      sortSelect.value = 'growth_pct';
      activeMonitoredBand = 'all_tiers';
    } else if (g === 'top_abs_gain') {
      sortSelect.value = 'growth_abs';
      activeMonitoredBand = 'all_tiers';
    } else if (g === 'all') {
      selectedRangePresets.clear();
      activeMonitoredBand = 'all_tiers';
    }
    syncRangeControlsFromCheckboxes();
    goalPicker.value = g;
    render();
  });

  function applyRangePresetToInputs(preset) {
    selectedRangePresets.clear();
    if (['100k_200k', '200k_500k', '500k_1m', '1m_plus'].includes(preset)) {
      selectedRangePresets.add(preset);
    } else if (preset === 'custom') {
      selectedRangePresets.add('custom');
    }
    syncRangeControlsFromCheckboxes();
  }

  function artistMatchesSelectedRanges(reachValue) {
    if (!Number.isFinite(reachValue) || reachValue <= 0) return false;
    if (selectedRangePresets.size === 0) return true;

    for (const id of selectedRangePresets) {
      if (id === '100k_200k' && reachValue >= 100_000 && reachValue <= 200_000) return true;
      if (id === '200k_500k' && reachValue > 200_000 && reachValue <= 500_000) return true;
      if (id === '500k_1m' && reachValue > 500_000 && reachValue <= 1_000_000) return true;
      if (id === '1m_plus' && reachValue > 1_000_000) return true;
      if (id === 'custom') {
        const rawMin = quickCustomMinInp.value !== '' ? quickCustomMinInp.value : minFollowersInp.value;
        const rawMax = quickCustomMaxInp.value !== '' ? quickCustomMaxInp.value : maxFollowersInp.value;
        const cMin = rawMin !== '' && Number.isFinite(Number(rawMin)) ? Number(rawMin) : 0;
        const cMax = rawMax !== '' && Number.isFinite(Number(rawMax)) ? Number(rawMax) : Infinity;
        if (reachValue >= cMin && reachValue <= cMax) return true;
      }
    }
    return false;
  }
  syncRangeControlsFromCheckboxes();

  function computeArtistSummaryMetrics(artist) {
    const activeNets = getActiveNetworksList();
    let totalReach = 0;
    let totalGrowthAbs = 0;
    let totalBaseline = 0;
    let hasAnyGrowth = false;
    let bestGrowthPct = null;
    let bestGrowthNet = '';
    let bestGrowthAbs = null;
    let earliestBaselineDate = '';
    let latestObservedDate = '';
    let hasOfficialSource = false;
    const growingNetworks = [];

    for (const net of activeNets) {
      const m = artist.media?.[net];
      if (!m || m.value == null) continue;
      totalReach += Number(m.value) || 0;
      if (String(m.source || '').toLowerCase().includes('api') || String(m.source_type || '') === 'oficial') {
        hasOfficialSource = true;
      }
      if (m.observed_on && (!latestObservedDate || m.observed_on > latestObservedDate)) {
        latestObservedDate = m.observed_on;
      }
      if (m.baseline_on && (!earliestBaselineDate || m.baseline_on < earliestBaselineDate)) {
        earliestBaselineDate = m.baseline_on;
      }
      if (m.growth != null && Number.isFinite(Number(m.growth))) {
        hasAnyGrowth = true;
        const g = Number(m.growth);
        if (g > 0 && (m.growth_pct == null || Number(m.growth_pct) >= 0.5)) {
          growingNetworks.push(net);
        }
        totalGrowthAbs += g;
        const baseVal = Math.max(0, Number(m.value) - g);
        totalBaseline += baseVal;
        if (m.growth_pct != null && (bestGrowthPct == null || m.growth_pct > bestGrowthPct)) {
          bestGrowthPct = Number(m.growth_pct);
          bestGrowthNet = net;
          bestGrowthAbs = g;
        }
      }
    }

    const totalGrowthPct = hasAnyGrowth && totalBaseline > 0 ? Number(((totalGrowthAbs / totalBaseline) * 100).toFixed(1)) : bestGrowthPct;
    const singleNet = activeNets.length === 1 ? activeNets[0] : '';
    const netObj = singleNet ? artist.media?.[singleNet] : null;
    const maxSingleReach = Math.max(0, ...activeNets.map(n => Number(artist.media?.[n]?.value || 0)));
    const relevantReach = singleNet
      ? Number(netObj?.value || 0)
      : isMediaSubsetActive()
        ? totalReach
        : Math.max(totalReach, Number(artist.maxNumericValue || 0));
    const filterReach = singleNet ? Number(netObj?.value || 0) : maxSingleReach;
    const relevantGrowthPct = singleNet
      ? (netObj?.growth_pct != null ? Number(netObj.growth_pct) : -9999)
      : (totalGrowthPct != null ? totalGrowthPct : -9999);
    const relevantGrowthAbs = singleNet
      ? (netObj?.growth != null ? Number(netObj.growth) : -999999999)
      : (hasAnyGrowth ? totalGrowthAbs : -999999999);

    let stageBadge = { label: 'Catálogo', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' };
    if (maxSingleReach > 0) {
      if (maxSingleReach <= 50_000) {
        stageBadge = { label: 'Novo talento (0 a 50 mil)', color: '#4ade80', bg: 'rgba(34,197,94,0.16)' };
      } else if (maxSingleReach <= 100_000) {
        stageBadge = { label: 'Em ascensão (50k a 100k)', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)' };
      } else if (maxSingleReach <= 200_000) {
        stageBadge = { label: 'Em expansão (100k a 200k)', color: '#e879f9', bg: 'rgba(217,70,239,0.16)' };
      } else {
        stageBadge = { label: 'Alta concentração (+200 mil)', color: '#60a5fa', bg: 'rgba(96,165,250,0.16)' };
      }
    }

    // Classificação auditada de crescimento (Seção 6.3):
    // Não classificar um artista como em crescimento quando não houver histórico suficiente para comparação.
    let growthClassBadge = { label: 'Dados insuficientes', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)', statusKey: 'insufficient' };
    const evalPct = singleNet ? netObj?.growth_pct : totalGrowthPct;
    const evalAbs = singleNet ? netObj?.growth : (hasAnyGrowth ? totalGrowthAbs : null);
    if (evalPct != null && Number.isFinite(Number(evalPct))) {
      const p = Number(evalPct);
      if (p < -0.5 || (evalAbs != null && Number(evalAbs) < 0)) {
        growthClassBadge = { label: 'Queda de popularidade', color: '#f87171', bg: 'rgba(248,113,113,0.15)', statusKey: 'decline' };
      } else if (Math.abs(p) <= 0.8) {
        growthClassBadge = { label: 'Estabilidade', color: '#60a5fa', bg: 'rgba(96,165,250,0.15)', statusKey: 'stable' };
      } else if (p >= 7.5) {
        growthClassBadge = { label: 'Alto crescimento', color: '#4ade80', bg: 'rgba(74,222,128,0.18)', statusKey: 'high_growth' };
      } else if (p >= 3.0) {
        growthClassBadge = { label: 'Crescimento moderado', color: '#34d399', bg: 'rgba(52,211,153,0.16)', statusKey: 'moderate_growth' };
      } else {
        growthClassBadge = { label: 'Crescimento inicial', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)', statusKey: 'initial_growth' };
      }
    }

    const reliabilityLabel = hasOfficialSource
      ? '✓ Verificado (API Oficial)'
      : maxSingleReach > 0
        ? '✓ Observação Verificada'
        : 'Aguardando coleta';

    return {
      totalReach,
      maxSingleReach,
      filterReach,
      relevantReach,
      totalGrowthAbs: hasAnyGrowth ? totalGrowthAbs : null,
      totalGrowthPct,
      bestGrowthPct,
      bestGrowthNet,
      bestGrowthAbs,
      earliestBaselineDate,
      latestObservedDate,
      relevantGrowthPct,
      relevantGrowthAbs,
      stageBadge,
      growthClassBadge,
      reliabilityLabel,
      growingNetworks,
      growingNetworksCount: growingNetworks.length
    };
  }

  function focusArtistFichaAndMap(talentId, scrollTarget = null) {
    if (!talentId) return;
    activeFichaTalentId = talentId;
    const isMapTarget = Boolean(
      scrollTarget &&
      (scrollTarget.id === 'geography' || scrollTarget.id === 'radar-map-opportunities-section')
    );
    if (!isMapTarget) {
      // Clique no artista: abre a Ficha 360° em tela própria, sem disparar o redesenho do mapa (era o que travava o clique)
      openFichaScreen(talentId);
      return;
    }
    if (fichaExplicitlyOpen) closeFichaScreen(false, false);
    const found = crossArtists.find(a => a.id === talentId);
    const mainTalentSel = document.querySelector('#filters select[name="talent"]');
    if (mainTalentSel) {
      if (![...mainTalentSel.options].some(o => o.value === talentId) && found) {
        mainTalentSel.add(new Option(found.name, found.id));
      }
      mainTalentSel.value = talentId;
    }
    const mapArtistSel = document.getElementById('map-direct-artist');
    if (mapArtistSel) {
      // O campo de artista do Mapa hoje é um input oculto (não um select): antes isso quebrava o botão "Mapa"
      if (mapArtistSel.tagName === 'SELECT') {
        if (![...mapArtistSel.options].some(o => o.value === talentId) && found) {
          mapArtistSel.add(new Option(`★ ${found.name}`, found.id));
        }
      } else {
        const mapArtistInput = document.getElementById('map-direct-artist-input');
        if (mapArtistInput && found) mapArtistInput.value = found.name;
      }
      mapArtistSel.value = talentId;
      mapArtistSel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (isMapTarget) {
      switchDiscoveryView('map', true);
      loadFicha360();
      return;
    }
    render();
    loadFicha360();
    if (scrollTarget) {
      scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function populateArtistPickers(searchQuery = '', forceFirstOfCategory = false) {
    const mainCatSel = document.querySelector('#filters select[name="category"]');
    if (mainCatSel && mainCatSel.options.length > 1 && categorySelect.options.length <= 1) {
      categorySelect.replaceChildren(new Option('Todas as categorias', ''));
      for (const opt of mainCatSel.options) {
        if (opt.value && opt.value !== 'unclassified') categorySelect.append(new Option(opt.textContent, opt.value));
      }
    }
    if (categorySelect.value !== activeCategoryId) {
      categorySelect.value = activeCategoryId;
    }

    const byId = new Map();
    for (const a of crossArtists) {
      if (a.id && a.name) byId.set(a.id, { id: a.id, name: a.name, hasCurrent: Boolean(a.hasCollectedMetric), maxVal: a.maxNumericValue || 0 });
    }
    for (const a of items) {
      if (a.talent_id && a.name && !byId.has(a.talent_id)) {
        byId.set(a.talent_id, { id: a.talent_id, name: a.name, hasCurrent: true, maxVal: 0 });
      }
    }
    for (const t of catalogTalents) {
      if (t.id && t.name && !byId.has(t.id)) {
        byId.set(t.id, { id: t.id, name: t.name, hasCurrent: false, maxVal: 0 });
      }
    }
    const list = [...byId.values()].sort(
      (a, b) => (b.hasCurrent ? 1 : 0) - (a.hasCurrent ? 1 : 0) || b.maxVal - a.maxVal || a.name.localeCompare(b.name, 'pt-BR')
    );

    const prevC = comparePicker.value;
    artistPicker.replaceChildren();
    artistPicker.append(new Option('Todos os artistas', ''));
    comparePicker.replaceChildren();
    comparePicker.append(new Option('Sem 2º artista', ''));
    for (const item of list) {
      artistPicker.append(new Option(item.hasCurrent ? `★ ${item.name}` : item.name, item.id));
      comparePicker.append(new Option(item.hasCurrent ? `★ ${item.name}` : item.name, item.id));
    }

    const qNorm = normQ(searchQuery);
    const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    const matchedByQuery = qNorm
      ? list.find(x => normQ(x.name) === qNorm || normQ(x.id) === qNorm)?.id ||
        list.find(x => normQ(x.name).startsWith(qNorm))?.id ||
        list.find(x => normQ(x.name).includes(qNorm) || normQ(x.id).includes(qNorm))?.id ||
        list.find(x => {
          const xn = normQ(x.name);
          return qTokens.length > 1 && qTokens.every(t => xn.includes(t));
        })?.id ||
        ''
      : '';

    if (forceFirstOfCategory) {
      selectedFilterArtistId = '';
      activeSearchQuery = '';
      artistPicker.value = '';
      const filteredNow = getFilteredAndSortedArtists();
      activeFichaTalentId = filteredNow[0]?.artist?.id || list[0]?.id || '';
    } else if (selectedFilterArtistId && byId.has(selectedFilterArtistId)) {
      artistPicker.value = selectedFilterArtistId;
      activeFichaTalentId = selectedFilterArtistId;
    } else if (matchedByQuery && byId.has(matchedByQuery)) {
      selectedFilterArtistId = matchedByQuery;
      artistPicker.value = matchedByQuery;
      activeFichaTalentId = matchedByQuery;
    } else {
      selectedFilterArtistId = '';
      artistPicker.value = '';
      if (!activeFichaTalentId || !byId.has(activeFichaTalentId)) {
        const filteredNow = getFilteredAndSortedArtists();
        activeFichaTalentId = filteredNow[0]?.artist?.id || list[0]?.id || '';
      }
    }

    if (prevC && byId.has(prevC)) comparePicker.value = prevC;
  }

  function buildHistorySparkline(history, net) {
    if (!Array.isArray(history) || history.length < 2) return null;
    const pts = history.slice(-12);
    const vals = pts.map(p => Number(p.value) || 0);
    const min = Math.min(...vals),
      max = Math.max(...vals, min + 1);
    const W = 200,
      H = 46,
      pad = 6;
    const ns = 'http://www.w3.org/2000/svg',
      s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', `0 0 ${W} ${H}`);
    s.setAttribute('class', 'studio-spark-svg');
    s.setAttribute('aria-label', `Série histórica de ${net} (${pts.length} observações)`);
    const coords = vals.map((v, i) => [
      pad + (W - pad * 2) * (i / Math.max(1, vals.length - 1)),
      pad + (H - pad * 2) * (1 - (v - min) / Math.max(1, max - min)),
      pts[i]
    ]);
    const col = palette[net] || '#c084fc';
    const d = coords.map((c, i) => `${i ? 'L' : 'M'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', col);
    path.setAttribute('stroke-width', '2.2');
    path.setAttribute('stroke-linecap', 'round');
    s.append(path);
    for (const [cx, cy, pt] of coords) {
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', cx.toFixed(1));
      dot.setAttribute('cy', cy.toFixed(1));
      dot.setAttribute('r', '2.7');
      dot.setAttribute('fill', '#fff');
      dot.setAttribute('stroke', col);
      dot.setAttribute('stroke-width', '1.4');
      const title = document.createElementNS(ns, 'title');
      title.textContent = `${pt.date}: ${format(pt.value)} (${pt.source || 'Verificado'})`;
      dot.append(title);
      s.append(dot);
    }
    return s;
  }

  const mediaStatsClientCache = new Map();
  async function fetchMediaStatsCached(talentId, endQuery) {
    const key = `${talentId}|${endQuery}`;
    const hit = mediaStatsClientCache.get(key);
    if (hit && Date.now() - hit.ts < 15000) return hit.data;
    const data = await fetch('/api/radar/media-stats?talent=' + encodeURIComponent(talentId) + endQuery, {
      cache: 'no-store'
    }).then(r => (r.ok ? r.json() : null));
    if (data) {
      if (mediaStatsClientCache.size > 40) mediaStatsClientCache.clear();
      mediaStatsClientCache.set(key, { ts: Date.now(), data });
    }
    return data;
  }

  async function loadFicha360() {
    // Só consulta a Ficha 360° quando a tela dela está aberta (ou o gráfico de linhas de Rankings precisa da série)
    if (!fichaExplicitlyOpen && activeDiscoveryView !== 'rankings') return;
    const tId = fichaExplicitlyOpen
      ? activeFichaTalentId || selectedFilterArtistId || crossArtists[0]?.id || ''
      : selectedFilterArtistId || activeFichaTalentId || crossArtists[0]?.id || '';
    if (!tId) {
      fichaBody.replaceChildren(
        el('p', 'studio-empty', 'Clique em um artista na lista de resultados para abrir sua Ficha 360°.')
      );
      compareHost.hidden = true;
      return;
    }
    const reqId = ++fichaReqId;
    const periodParams = [];
    if (periodStartDate) periodParams.push(`start=${encodeURIComponent(periodStartDate)}`);
    if (periodEndDate) periodParams.push(`end=${encodeURIComponent(periodEndDate)}`);
    const endQuery = periodParams.length ? `&${periodParams.join('&')}` : '';
    const cmpId = comparePicker.value && comparePicker.value !== tId ? comparePicker.value : '';
    if (!mediaStatsClientCache.has(`${tId}|${endQuery}`)) {
      fichaBody.replaceChildren(el('p', 'studio-note', 'Consultando Ficha 360° e séries verificadas do artista...'));
    }
    try {
      const [stats, cmpStats] = await Promise.all([
        fetchMediaStatsCached(tId, endQuery),
        cmpId ? fetchMediaStatsCached(cmpId, endQuery) : Promise.resolve(null)
      ]);
      if (reqId !== fichaReqId) return;
      if (!stats) {
        const retryBtn = el('button', 'secondary-button studio-btn-sm', '↻ Tentar novamente');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => {
          mediaStatsClientCache.clear();
          loadFicha360();
        });
        const errWrap = el('div', 'studio-empty');
        errWrap.append(el('span', null, 'Não foi possível carregar a Ficha 360° deste artista. '), retryBtn);
        fichaBody.replaceChildren(errWrap);
        return;
      }
      const currentForArtist = items.filter(x => x.talent_id === tId);
      lastLoadedFichaStats = stats;
      renderFicha360Cards(stats, currentForArtist);
      renderFichaComparison(stats, cmpStats);
      if (activeAdvChartMode === 'lines') {
        renderAdvancedVisualChart(lastRenderedRows);
      }
    } catch {
      if (reqId === fichaReqId) {
        const retryBtn = el('button', 'secondary-button studio-btn-sm', '↻ Tentar novamente');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => {
          mediaStatsClientCache.clear();
          loadFicha360();
        });
        const errWrap = el('div', 'studio-empty');
        errWrap.append(el('span', null, 'Erro ao consultar a Ficha 360° do artista. '), retryBtn);
        fichaBody.replaceChildren(errWrap);
      }
    }
  }

  window.selectRadarStudioArtist = function (talentId, scrollIntoView = true) {
    if (!talentId) return;
    if (![...artistPicker.options].some(o => o.value === talentId)) {
      const found = crossArtists.find(a => a.id === talentId);
      artistPicker.append(new Option(found ? `★ ${found.name}` : talentId, talentId));
    }
    openFichaScreen(talentId, scrollIntoView);
  };

  function openFichaScreen(talentId, shouldScroll = true) {
    if (!talentId) return;
    if (!fichaExplicitlyOpen) fichaReturnScrollY = window.scrollY;
    activeFichaTalentId = talentId;
    fichaExplicitlyOpen = true;
    document.body.classList.add('radar-ficha-modal-open');
    const wantedHash = `#ficha-${encodeURIComponent(talentId)}`;
    if (location.hash !== wantedHash) {
      try {
        history.pushState({ radarFicha: talentId }, '', wantedHash);
      } catch {}
    }
    render();
    loadFicha360();
    fichaPanel.scrollTop = 0;
    closeFichaBtn.focus({ preventScroll: true });
  }

  function closeFichaScreen(fromHistory = false, restoreScroll = true) {
    if (!fichaExplicitlyOpen) return;
    fichaExplicitlyOpen = false;
    document.body.classList.remove('radar-ficha-modal-open');
    if (!fromHistory && location.hash.startsWith('#ficha-')) {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {}
    }
    render();
    if (restoreScroll) window.scrollTo(0, fichaReturnScrollY);
  }

  window.addEventListener('popstate', () => {
    const h = location.hash || '';
    if (h.startsWith('#ficha-')) {
      const id = decodeURIComponent(h.slice(7));
      if (id && id !== activeFichaTalentId) openFichaScreen(id);
    } else {
      closeFichaScreen(true);
    }
  });

  // Ajuste reunião 04/12: card "Talentos monitorados" = artistas marcados em "Monitorar" (respeita a categoria ativa)
  window.radarStudioUpdateExecKpis = function () {
    const valEl = document.getElementById('exec-monitored');
    if (!valEl || !crossArtists.length) return;
    const n = crossArtists.filter(a => a.isMonitored).length;
    valEl.textContent = n.toLocaleString('pt-BR');
    const subEl = document.getElementById('exec-monitored-sub');
    if (subEl) {
      subEl.textContent = `${activeCategoryName ? `${activeCategoryName} · ` : ''}Selecionados em "Monitorar" · Clique p/ abrir ↗`;
    }
  };

  window.focusRadarStudioArtistOnMap = function (talentId) {
    if (!talentId) return;
    focusArtistFichaAndMap(talentId, document.getElementById('geography'));
  };

  function renderFicha360Cards(stats, currentRows) {
    fichaBody.replaceChildren();
    const verifiedNets = ['Instagram', 'Spotify', 'YouTube', 'TikTok', 'Deezer'].filter(
      n => stats[n]?.has_verified_data || currentRows.some(r => r.network === n)
    );
    const crossArt = crossArtists.find(a => a.id === stats.talent_id);
    const sumMeta = crossArt ? computeArtistSummaryMetrics(crossArt) : null;
    const effStartIso = periodStartDate || stats.reference_start || sumMeta?.earliestBaselineDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || stats.reference_end || sumMeta?.latestObservedDate || availableCollectionDates.at(-1) || '2026-11-18';
    const effPeriodStr = `${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)}`;

    // Encontra localização regional quando disponível
    let knownLocation = 'Brasil (Cobertura Nacional)';
    for (const net of ['Instagram', 'Spotify', 'YouTube', 'TikTok', 'Deezer']) {
      if (stats[net]?.top_cities?.hasData && stats[net]?.top_cities?.statusLabel) {
        knownLocation = stats[net].top_cities.statusLabel;
        break;
      }
    }

    // HERO DO ARTISTA (identificação, selos e ações)
    const fmtPct = v => `${v > 0 ? '+' : ''}${Number(v).toFixed(1).replace('.', ',')}%`;
    const hero = el('div', 'fx-hero');
    const initials = String(stats.name || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0].toUpperCase())
      .join('');
    const avatar = el('div', 'fx-avatar', initials);
    const heroInfo = el('div', 'fx-hero-info');
    const heroName = el('h2', 'fx-name', stats.name);
    const heroTags = el('div', 'fx-tags');
    const growthPill = el('span', 'fx-tag', sumMeta?.growthClassBadge?.label || 'Monitoramento ativo');
    if (sumMeta?.growthClassBadge) {
      growthPill.style.color = sumMeta.growthClassBadge.color;
      growthPill.style.background = sumMeta.growthClassBadge.bg;
      growthPill.style.borderColor = sumMeta.growthClassBadge.color;
    }

    const isSavedInWatchlist = Boolean(crossArt?.isMonitored);
    const fichaWatchBtn = el(
      'button',
      `secondary-button studio-watch-toggle-btn${isSavedInWatchlist ? ' is-monitored' : ''}`,
      isSavedInWatchlist ? '★ Salvo em Monitorados' : '☆ Salvar em Monitorados'
    );
    fichaWatchBtn.type = 'button';
    fichaWatchBtn.style.height = '26px';
    fichaWatchBtn.style.padding = '0 10px';
    fichaWatchBtn.style.fontSize = '11px';
    fichaWatchBtn.addEventListener('click', async () => {
      fichaWatchBtn.disabled = true;
      await toggleArtistWatchlist(stats.talent_id, 'toggle', true);
      loadFicha360();
    });

    const fichaListBtn = el('button', 'secondary-button', '📋 + Lista');
    fichaListBtn.type = 'button';
    fichaListBtn.style.height = '26px';
    fichaListBtn.style.padding = '0 9px';
    fichaListBtn.style.fontSize = '11px';
    fichaListBtn.title = `Salvar ${stats.name} em uma das suas listas privadas (Meu Espaço)`;
    fichaListBtn.addEventListener('click', () => {
      if (window.RadarUserWorkspace?.openAddToShortlistModal) {
        window.RadarUserWorkspace.openAddToShortlistModal(stats.talent_id, stats.name);
      }
    });

    const fichaEvoBtn = el('button', 'studio-button studio-btn-sm studio-evo-report-btn', '📊 Relatório de Evolução Diária');
    fichaEvoBtn.type = 'button';
    fichaEvoBtn.style.height = '26px';
    fichaEvoBtn.style.padding = '0 10px';
    fichaEvoBtn.style.fontSize = '11px';
    fichaEvoBtn.addEventListener('click', () => {
      openArtistEvolutionReportModal(crossArt || { id: stats.talent_id, name: stats.name });
    });

    for (const fb of [fichaWatchBtn, fichaListBtn, fichaEvoBtn]) {
      fb.style.height = '';
      fb.style.padding = '';
      fb.style.fontSize = '';
      fb.classList.add('fx-action');
    }
    heroTags.append(
      el('span', 'fx-tag fx-tag-cat', (crossArt?.categories || []).join(' · ') || 'Artista'),
      el('span', 'fx-tag', sumMeta?.stageBadge?.label || 'Porte em apuração'),
      growthPill,
      el('span', 'fx-tag', `${verifiedNets.length}/5 plataformas`)
    );
    heroInfo.append(heroName, heroTags, el('small', 'fx-hero-sub', `⌖ ${knownLocation} · Período ${effPeriodStr}`));
    const heroActions = el('div', 'fx-hero-actions');
    heroActions.append(fichaWatchBtn, fichaListBtn, fichaEvoBtn);
    hero.append(avatar, heroInfo, heroActions);
    fichaHeadTitle.textContent = 'Ficha 360° do Artista';

    // INDICADORES PRINCIPAIS
    const kpiStrip = el('div', 'fx-kpis');
    const mkKpi = (label, value, sub, toneCls) => {
      const k = el('div', `fx-kpi${toneCls ? ' is-' + toneCls : ''}`);
      k.append(el('span', 'fx-kpi-label', label), el('strong', 'fx-kpi-val', value), el('small', 'fx-kpi-sub', sub || ''));
      return k;
    };
    const tone = v => (v == null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');

    // Valores de cada plataforma (alimentam a distribuição da audiência)
    const netValues = [];

    const grid = el('div', 'studio-ficha-grid');
    const specs = [
      {
        net: 'Instagram',
        primaryKey: 'followers',
        primaryLabel: 'Seguidores',
        secondary: [
          ['posts', 'Publicações', 'recent_posts'],
          ['engagement', 'Engajamento', 'engagement'],
          ['reels_views', 'Reels / Views', 'reels_views']
        ]
      },
      {
        net: 'Spotify',
        primaryKey: 'monthly_listeners',
        primaryLabel: 'Ouvintes mensais',
        secondary: [
          ['followers', 'Seguidores Spotify', 'followers'],
          ['repertoire', 'Discografia', 'repertoire'],
          ['top_tracks', 'Top Faixas', 'top_tracks_formatted']
        ]
      },
      {
        net: 'YouTube',
        primaryKey: 'subscribers',
        primaryLabel: 'Inscritos',
        secondary: [
          ['views', 'Visualizações acumuladas', 'views'],
          ['video_count', 'Vídeos públicos', null]
        ]
      },
      {
        net: 'TikTok',
        primaryKey: 'followers',
        primaryLabel: 'Seguidores',
        secondary: [
          ['likes', 'Curtidas totais', 'likes'],
          ['video_count', 'Vídeos', null]
        ]
      },
      {
        net: 'Deezer',
        primaryKey: 'followers',
        primaryLabel: 'Fãs',
        secondary: [
          ['albums_count', 'Discografia', 'albums_count'],
          ['top_tracks', 'Top Faixas', 'top_tracks_formatted']
        ]
      }
    ];

    for (const sp of specs) {
      const net = sp.net;
      const ns = stats[net] || {};
      const curRow = currentRows.find(r => r.network === net);
      const curPrimary = curRow?.metrics?.[sp.primaryKey];
      const primaryObj = ns[sp.primaryKey] || {};
      const fallbackFollowers = net === 'Spotify' && primaryObj.value == null ? ns.followers?.value : null;
      const val = primaryObj.value ?? curPrimary?.value ?? fallbackFollowers ?? null;
      const obsDate = primaryObj.observed_on || ns.followers?.observed_on || (curPrimary?.observed_at ? date(curPrimary.observed_at) : null);
      const sourceText = primaryObj.source || ns.followers?.source || curRow?.source || (val != null ? 'Observação verificada' : null);
      const cls = primaryObj.classification || (curRow?.source?.includes('API') ? 'oficial' : val != null ? 'observado' : null);

      if (val != null && Number(val) > 0) netValues.push({ net, val: Number(val) });
      const card = el('div', 'studio-net-card');
      card.dataset.net = net;
      const top = el('div', 'studio-net-head');
      const netTitleWrap = el('span', 'studio-net-title-wrap');
      netTitleWrap.append(createMediaIconElement(net, 15));
      const netTitle = el('strong', null, net);
      netTitle.style.color = palette[net];
      netTitleWrap.append(netTitle);
      const badge = el('span', 'studio-quality-badge', val != null ? classLabels[cls] || 'Verificado' : 'Sem coleta');
      top.append(netTitleWrap, badge);
      card.append(top);

      const mainMetric = el('div', 'studio-net-main');
      mainMetric.append(
        el('span', 'studio-net-label', net === 'Spotify' && primaryObj.value == null && fallbackFollowers != null ? 'Seguidores' : sp.primaryLabel),
        el('strong', 'studio-net-val', val != null ? format(val) : 'Sem coleta')
      );
      card.append(mainMetric);

      const pComp = ns.period_comparison || null;
      const g7 = ns.growth_7d?.value != null ? ns.growth_7d.formatted : curPrimary?.change_7d ? fmtDelta(curPrimary.change_7d) : null;
      const g30 = ns.growth_30d?.value != null ? ns.growth_30d.formatted : curPrimary?.change_30d ? fmtDelta(curPrimary.change_30d) : null;

      if (pComp && pComp.baseline_value != null && pComp.observed_value != null) {
        const periodCompareBox = el('div', 'studio-period-compare-box');
        const lineDates = el(
          'small',
          null,
          `${formatBrDate(pComp.baseline_on)}: ${format(pComp.baseline_value)} → ${formatBrDate(pComp.observed_on)}: ${format(pComp.observed_value)}`
        );
        const lineDelta = el('strong', null, `Evolução: ${pComp.formatted}`);
        lineDelta.style.color = (pComp.value || 0) >= 0 ? '#4ade80' : '#f87171';
        periodCompareBox.append(lineDates, lineDelta);
        card.append(periodCompareBox);
      }

      const evoRow = el('div', 'studio-net-evo');
      const chip7 = el('span', 'studio-evo-chip', `7d: ${g7 || '—'}`);
      const chip30 = el('span', 'studio-evo-chip', `30d: ${g30 || '—'}`);
      if (ns.growth_30d?.value > 0) chip30.style.color = '#4ade80';
      else if (ns.growth_30d?.value < 0) chip30.style.color = '#f87171';
      evoRow.append(chip7, chip30);
      card.append(evoRow);

      const spark = buildHistorySparkline(ns.history, net);
      if (spark) {
        card.append(spark);
      }

      const secList = el('div', 'studio-net-secondary');
      for (const [mKey, mLabel, statsField] of sp.secondary) {
        let secText = null;
        if (mKey === 'top_tracks' && ns.repertoire?.top_tracks_formatted && ns.repertoire.top_tracks_formatted !== '—') {
          secText = ns.repertoire.top_tracks_formatted;
        } else if (statsField && ns[statsField]?.formatted && ns[statsField].formatted !== '—') {
          secText = ns[statsField].formatted;
        } else if (curRow?.metrics?.[mKey]?.value != null) {
          secText = format(curRow.metrics[mKey].value);
        }
        if (secText) {
          secList.append(el('small', null, `${mLabel}: ${secText}`));
        }
      }
      if (secList.children.length) card.append(secList);

      if (ns.top_cities?.hasData) {
        card.append(
          el('small', 'studio-net-cities', `Cidades (${ns.top_cities.report?.source || 'Relatório verificado'}): ${ns.top_cities.statusLabel}`)
        );
      }

      const metaFoot = el('div', 'studio-net-foot');
      metaFoot.append(
        el('small', null, val != null ? `Coleta: ${obsDate || 'Atual'} · ${sourceText}` : 'Aguardando coleta verificada.')
      );
      const linksWrap = el('div', 'studio-net-links');
      if (ns.profile_url || curRow?.url) {
        const pl = el('a', null, 'Abrir perfil oficial ↗');
        pl.href = ns.profile_url || curRow.url;
        pl.target = '_blank';
        pl.rel = 'noopener noreferrer';
        linksWrap.append(pl);
      }
      if (linksWrap.children.length) metaFoot.append(linksWrap);
      card.append(metaFoot);
      grid.append(card);
    }
    const reachTotal = sumMeta?.totalReach || netValues.reduce((acc, x) => acc + x.val, 0);
    const biggest = [...netValues].sort((a, b) => b.val - a.val)[0];
    kpiStrip.append(
      mkKpi('Alcance total', reachTotal ? formatCompact(reachTotal) : '—', 'Soma das plataformas coletadas'),
      mkKpi(
        'Crescimento no período',
        sumMeta?.totalGrowthPct != null ? fmtPct(sumMeta.totalGrowthPct) : '—',
        sumMeta?.totalGrowthPct != null ? effPeriodStr : 'Aguardando 2ª coleta',
        tone(sumMeta?.totalGrowthPct)
      ),
      mkKpi(
        'Ganho de seguidores',
        sumMeta?.totalGrowthAbs != null ? signedCompact(sumMeta.totalGrowthAbs) : '—',
        'Variação absoluta no período',
        tone(sumMeta?.totalGrowthAbs)
      ),
      mkKpi(
        'Plataforma destaque',
        sumMeta?.bestGrowthNet || '—',
        sumMeta?.bestGrowthNet && sumMeta?.bestGrowthPct != null ? `${fmtPct(sumMeta.bestGrowthPct)} no período` : 'Maior aceleração',
        sumMeta?.bestGrowthNet ? 'up' : ''
      ),
      mkKpi('Maior rede', biggest ? biggest.net : '—', biggest ? `${formatCompact(biggest.val)} de audiência` : 'Sem coleta')
    );

    const dist = el('div', 'fx-dist');
    if (netValues.length) {
      const distTotal = netValues.reduce((acc, x) => acc + x.val, 0) || 1;
      const bar = el('div', 'fx-dist-bar');
      const legend = el('div', 'fx-dist-legend');
      for (const { net, val: v } of [...netValues].sort((a, b) => b.val - a.val)) {
        const share = (v / distTotal) * 100;
        const color = palette[net] || MEDIA_BRAND_COLORS[net] || '#a78bfa';
        const seg = el('span', 'fx-dist-seg');
        seg.style.width = `${Math.max(share, 1.5)}%`;
        seg.style.background = color;
        seg.title = `${net}: ${formatCompact(v)} (${share.toFixed(1).replace('.', ',')}%)`;
        bar.append(seg);
        const item = el('span', 'fx-dist-item');
        const dot = el('i', 'fx-dist-dot');
        dot.style.background = color;
        item.append(dot, el('b', null, net), el('span', null, `${formatCompact(v)} · ${share.toFixed(0)}%`));
        legend.append(item);
      }
      dist.append(bar, legend);
    } else {
      dist.append(el('p', 'studio-note', 'Aguardando a primeira coleta verificada das plataformas.'));
    }

    const mkSection = (num, title, sub) => {
      const h = el('div', 'fx-sec-title');
      h.append(el('span', 'fx-sec-num', num), el('strong', null, title));
      if (sub) h.append(el('small', null, sub));
      return h;
    };

    fichaBody.append(
      hero,
      kpiStrip,
      mkSection('1', 'Distribuição da audiência', 'Participação de cada plataforma no alcance total'),
      dist,
      mkSection('2', 'Desempenho por plataforma', 'Métrica principal, evolução no período, histórico e perfil oficial'),
      grid
    );

    // SEÇÃO 8.4 — ANÁLISE DE OPORTUNIDADE (Indicadores de crescimento, Plataformas de destaque, Tendências, Potencial de prospecção)
    const secOpportunityTitle = mkSection('3', 'Análise de oportunidade', 'Leitura do crescimento e potencial de prospecção');
    const oppGrid = el('div', 'studio-opportunity-analysis');

    const bestNetTxt = sumMeta?.bestGrowthNet
      ? `${sumMeta.bestGrowthNet} (+${sumMeta.bestGrowthPct.toFixed(1).replace('.', ',')}%)`
      : verifiedNets[0] || 'Em mapeamento';
    const growthSpeedTxt =
      sumMeta?.totalGrowthPct != null
        ? `${sumMeta.totalGrowthPct > 0 ? '+' : ''}${sumMeta.totalGrowthPct.toFixed(1).replace('.', ',')}% (${sumMeta.totalGrowthAbs != null ? signedCompact(sumMeta.totalGrowthAbs) : 'série real'})`
        : 'Aguardando 2ª fotografia temporal para calcular velocidade';
    const potentialTxt =
      sumMeta?.growthClassBadge?.statusKey === 'high_growth' || sumMeta?.growthClassBadge?.statusKey === 'moderate_growth'
        ? sumMeta.maxSingleReach <= 200_000
          ? 'Alta oportunidade de prospecção (em aceleração antes do mainstream)'
          : 'Artista em alta tração consolidada'
        : sumMeta?.growthClassBadge?.statusKey === 'initial_growth'
          ? 'Oportunidade em estágio inicial de expansão'
          : 'Acompanhamento de catálogo e praças regionais';

    const crossMediaTxt =
      sumMeta?.growingNetworksCount >= 2
        ? `Crescimento simultâneo em ${sumMeta.growingNetworksCount} plataformas (${sumMeta.growingNetworks.join(', ')})`
        : sumMeta?.growingNetworksCount === 1
          ? `Tração concentrada em ${sumMeta.growingNetworks[0]}`
          : `${verifiedNets.length} plataforma(s) monitorada(s)`;

    for (const [kTitle, kVal, kSub] of [
      ['Indicador de Crescimento & Aceleração', sumMeta?.growthClassBadge?.label || 'Monitorado', `Velocidade no período: ${growthSpeedTxt}`],
      ['Cruzamento entre Mídias', bestNetTxt, crossMediaTxt],
      ['Tendência Identificada', sumMeta?.stageBadge?.label || 'Catálogo', `Período auditado: ${effPeriodStr}`],
      ['Potencial de Prospecção', potentialTxt, `Confiabilidade: ${sumMeta?.reliabilityLabel || 'Verificado'}`]
    ]) {
      const oCard = el('div', 'studio-opp-card');
      oCard.append(el('small', null, kTitle), el('strong', null, kVal), el('span', null, kSub));
      oppGrid.append(oCard);
    }
    // PROCEDÊNCIA DOS DADOS
    const prov = el('div', 'fx-prov');
    const lastObs = sumMeta?.latestObservedDate ? formatBrDate(sumMeta.latestObservedDate) : formatBrDate(effEndIso);
    for (const [pk, pv] of [
      ['Período analisado', effPeriodStr],
      ['Última coleta', lastObs],
      ['Confiabilidade', sumMeta?.reliabilityLabel || 'Verificado'],
      ['Plataformas com dados', verifiedNets.length ? verifiedNets.join(', ') : 'Nenhuma ainda'],
      ['Localização', knownLocation]
    ]) {
      const it = el('div', 'fx-prov-item');
      it.append(el('small', null, pk), el('span', null, pv));
      prov.append(it);
    }
    fichaBody.append(
      secOpportunityTitle,
      oppGrid,
      mkSection('4', 'Procedência dos dados', 'Somente coletas verificadas; o Radar não exibe dados estimados'),
      prov
    );
  }

  function renderFichaComparison(s1, s2) {
    if (!s2 || s1.talent_id === s2.talent_id) {
      compareHost.hidden = true;
      compareHost.replaceChildren();
      return;
    }
    compareHost.hidden = false;
    compareHost.replaceChildren();
    compareHost.append(el('h4', null, `Comparação Direta: ${s1.name} vs. ${s2.name} (dados verificados)`));
    const tbl = el('table', 'studio-table');
    const thead = el('thead'),
      trH = el('tr');
    for (const h of ['Mídia / Indicador', s1.name, s2.name, 'Evolução no Período (30d / 7d)']) trH.append(el('th', null, h));
    thead.append(trH);
    tbl.append(thead);
    const tb = el('tbody');
    for (const [net, k, label] of [
      ['Instagram', 'followers', 'Seguidores'],
      ['Spotify', 'monthly_listeners', 'Ouvintes mensais'],
      ['Deezer', 'followers', 'Fãs / Seguidores'],
      ['YouTube', 'subscribers', 'Inscritos'],
      ['TikTok', 'followers', 'Seguidores']
    ]) {
      const tr = el('tr');
      const tdN = el('td');
      const tdNWrap = el('span', 'studio-th-media-wrap');
      tdNWrap.append(createMediaIconElement(net, 13), el('span', null, `${net} · ${label}`));
      tdN.append(tdNWrap);
      tdN.style.color = palette[net];
      const v1 = s1[net]?.[k]?.value != null ? format(s1[net][k].value) : 'Sem coleta';
      const v2 = s2[net]?.[k]?.value != null ? format(s2[net][k].value) : 'Sem coleta';
      const g1 =
        s1[net]?.growth_30d?.value != null
          ? s1[net].growth_30d.formatted
          : s1[net]?.growth_7d?.value != null
            ? s1[net].growth_7d.formatted
            : '—';
      const g2 =
        s2[net]?.growth_30d?.value != null
          ? s2[net].growth_30d.formatted
          : s2[net]?.growth_7d?.value != null
            ? s2[net].growth_7d.formatted
            : '—';
      tr.append(tdN, el('td', null, v1), el('td', null, v2), el('td', null, `${s1.name}: ${g1} | ${s2.name}: ${g2}`));
      tb.append(tr);
    }
    tbl.append(tb);
    compareHost.append(tbl);
  }

  function getFilteredAndSortedArtists() {
    const activeNets = getActiveNetworksList();
    const qNorm = normQ(activeSearchQuery);

    const enriched = crossArtists.map(a => ({
      artist: a,
      meta: computeArtistSummaryMetrics(a)
    }));

    const filtered = enriched.filter(({ artist, meta }) => {
      if (selectedFilterArtistId) {
        return artist.id === selectedFilterArtistId;
      }
      if (qNorm) {
        return artistMatchesSearchQuery(artist, qNorm);
      }
      const hasAnySelectedMedia = activeNets.some(n => artist.media?.[n]?.value != null);
      if (!hasAnySelectedMedia) return false;
      if (selectedRangePresets.size > 0) {
        if (!artistMatchesSelectedRanges(meta.filterReach)) return false;
      }
      const activeGoal = goalPicker.value || 'growth';
      if (activeGoal === 'high_acceleration') {
        return (meta.totalGrowthPct != null && meta.totalGrowthPct >= 7.5) || (meta.bestGrowthPct != null && meta.bestGrowthPct >= 7.5);
      }
      if (activeGoal === 'multi_media_growth') {
        return meta.growingNetworksCount >= 2;
      }
      return artist.hasCollectedMetric || hasAnySelectedMedia;
    });

    const listToUse = filtered;
    const sortBy = sortSelect.value || 'growth_pct';

    listToUse.sort((x, y) => {
      if (qNorm && !selectedFilterArtistId) {
        const sDiff = scoreArtistSearchMatch(y.artist, qNorm) - scoreArtistSearchMatch(x.artist, qNorm);
        if (sDiff !== 0) return sDiff;
      }
      const aHas = x.artist.hasCollectedMetric ? 1 : 0;
      const bHas = y.artist.hasCollectedMetric ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;

      if (sortBy === 'growth_pct') {
        return y.meta.relevantGrowthPct - x.meta.relevantGrowthPct || y.meta.totalReach - x.meta.totalReach;
      }
      if (sortBy === 'growth_abs') {
        return y.meta.relevantGrowthAbs - x.meta.relevantGrowthAbs || y.meta.totalReach - x.meta.totalReach;
      }
      if (sortBy === 'peak_net_pct') {
        const xPeak = x.meta.bestGrowthPct != null ? Number(x.meta.bestGrowthPct) : -9999;
        const yPeak = y.meta.bestGrowthPct != null ? Number(y.meta.bestGrowthPct) : -9999;
        return yPeak - xPeak || y.meta.relevantGrowthPct - x.meta.relevantGrowthPct;
      }
      if (sortBy === 'cross_media') {
        return (
          y.meta.growingNetworksCount - x.meta.growingNetworksCount ||
          y.meta.relevantGrowthPct - x.meta.relevantGrowthPct ||
          y.meta.totalReach - x.meta.totalReach
        );
      }
      if (sortBy === 'cost_benefit') {
        // Prioriza artistas na janela de contratação (0 a 200k) com alta aceleração % e múltiplas mídias crescendo
        const scoreSweetSpot = m => {
          const isSweetTier = m.maxSingleReach > 0 && m.maxSingleReach <= 200_000 ? 1 : 0;
          const gPct = m.relevantGrowthPct > -999 ? Math.max(0, m.relevantGrowthPct) : 0;
          return isSweetTier * 10000 + gPct * 10 + m.growingNetworksCount * 25;
        };
        return scoreSweetSpot(y.meta) - scoreSweetSpot(x.meta) || y.meta.relevantGrowthPct - x.meta.relevantGrowthPct;
      }
      if (sortBy === 'media_reach') {
        return y.meta.relevantReach - x.meta.relevantReach || y.meta.totalReach - x.meta.totalReach;
      }
      if (sortBy === 'smallest_reach') {
        const xR = x.meta.maxSingleReach > 0 ? x.meta.maxSingleReach : Infinity;
        const yR = y.meta.maxSingleReach > 0 ? y.meta.maxSingleReach : Infinity;
        return xR - yR || y.meta.relevantGrowthPct - x.meta.relevantGrowthPct;
      }
      if (sortBy === 'net_instagram') {
        return (Number(y.artist.media?.Instagram?.value) || -1) - (Number(x.artist.media?.Instagram?.value) || -1);
      }
      if (sortBy === 'net_spotify') {
        return (Number(y.artist.media?.Spotify?.value) || -1) - (Number(x.artist.media?.Spotify?.value) || -1);
      }
      if (sortBy === 'net_youtube') {
        return (Number(y.artist.media?.YouTube?.value) || -1) - (Number(x.artist.media?.YouTube?.value) || -1);
      }
      if (sortBy === 'net_tiktok') {
        return (Number(y.artist.media?.TikTok?.value) || -1) - (Number(x.artist.media?.TikTok?.value) || -1);
      }
      if (sortBy === 'net_deezer') {
        return (Number(y.artist.media?.Deezer?.value) || -1) - (Number(x.artist.media?.Deezer?.value) || -1);
      }
      if (sortBy === 'name_asc') {
        return x.artist.name.localeCompare(y.artist.name, 'pt-BR');
      }
      return y.meta.totalReach - x.meta.totalReach || y.meta.maxSingleReach - x.meta.maxSingleReach || x.artist.name.localeCompare(y.artist.name, 'pt-BR');
    });

    return listToUse;
  }

  async function toggleArtistWatchlist(talentId, action = 'toggle', rerender = true, extraPayload = {}) {
    if (!talentId) return null;
    try {
      const res = await fetch('/api/radar/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ talent_id: talentId, action, ...extraPayload })
      });
      if (!res.ok) return null;
      const data = await res.json();
      const target = crossArtists.find(a => a.id === talentId);
      if (target) {
        target.isMonitored = Boolean(data.isMonitored);
        target.watchlistMeta = data.watchlistMeta || null;
      }
      if (rerender) {
        populateWatchlistQuickSelect();
        render();
      }
      window.RadarUserWorkspace?.refresh?.(true);
      return data;
    } catch {
      return null;
    }
  }

  function openProspectAndSaveModal(initialQuery = '', autoRun = false) {
    const existing = document.getElementById('studio-prospect-modal-overlay');
    if (existing) existing.remove();

    const overlay = el('div', 'studio-evo-modal-overlay');
    overlay.id = 'studio-prospect-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Prospectar Novo Artista e Salvar na Carteira');

    const dialog = el('div', 'studio-evo-modal-dialog studio-prospect-modal-dialog');
    overlay.append(dialog);

    const closeModal = () => {
      overlay.remove();
      document.removeEventListener('keydown', onEscKey);
    };
    const onEscKey = ev => {
      if (ev.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onEscKey);
    overlay.addEventListener('click', ev => {
      if (ev.target === overlay) closeModal();
    });

    const head = el('div', 'studio-evo-modal-head');
    const headLeft = el('div', 'studio-evo-head-left');
    headLeft.append(el('span', 'studio-mon-avatar', '★'));
    const headTitles = el('div');
    headTitles.append(
      el('h3', null, 'Prospectar nas 5 APIs & Salvar na Carteira'),
      el('span', 'studio-source', 'Busque um artista no catálogo nacional ou prospecte um novo talento em tempo real (YouTube, Spotify, Deezer, Instagram e TikTok).')
    );
    headLeft.append(headTitles);
    const closeBtn = el('button', 'secondary-button', '✕ Fechar');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeModal);
    head.append(headLeft, closeBtn);

    const body = el('div', 'studio-evo-modal-body');

    const form = el('form', 'studio-prospect-form');
    const searchRow = el('div', 'studio-prospect-search-row');
    const queryInp = el('input', 'studio-prospect-input');
    queryInp.type = 'search';
    queryInp.placeholder = 'Digite o nome do artista, banda, cantor(a) ou palestrante...';
    queryInp.autocomplete = 'off';
    queryInp.value = initialQuery;

    const statusSel = el('select', 'studio-prospect-select');
    for (const [val, lbl] of [
      ['monitorando', 'Status: Monitorando'],
      ['alta_prioridade', 'Status: Alta Prioridade'],
      ['em_negociacao', 'Status: Em Negociação']
    ]) {
      statusSel.append(new Option(lbl, val));
    }

    const submitBtn = el('button', 'studio-button', '⚡ Prospectar nas 5 APIs & Salvar ★');
    submitBtn.type = 'submit';
    searchRow.append(queryInp, statusSel, submitBtn);

    const noteInp = el('input', 'studio-prospect-note-input');
    noteInp.type = 'text';
    noteInp.placeholder = 'Observação inicial opcional (ex.: potencial para festival em Curitiba, acompanhar crescimento 30d...)';
    noteInp.autocomplete = 'off';

    form.append(searchRow, noteInp);

    const statusBox = el('div', 'studio-prospect-status');
    statusBox.hidden = true;

    const resultHost = el('div', 'studio-prospect-result-host');
    resultHost.hidden = true;

    const catalogSection = el('div', 'studio-prospect-catalog-section');
    const catalogHead = el('div', 'studio-prospect-catalog-head');
    const catalogTitle = el('strong', null, 'Artistas já presentes no Catálogo Nacional');
    const catalogHint = el('small', null, 'Salve com 1 clique ou clique em "Prospectar nas 5 APIs & Salvar ★" para cadastrar um novo artista');
    catalogHead.append(catalogTitle, catalogHint);
    const catalogList = el('div', 'studio-prospect-catalog-list');
    catalogSection.append(catalogHead, catalogList);

    const normSearch = s =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const renderCatalogMatches = () => {
      const q = normSearch(queryInp.value);
      const matches = (q
        ? crossArtists.filter(a => normSearch(a.name).includes(q) || (a.categories || []).some(c => normSearch(c).includes(q)))
        : [...crossArtists].sort((a, b) => Number(Boolean(a.isMonitored)) - Number(Boolean(b.isMonitored)) || a.name.localeCompare(b.name, 'pt-BR'))
      ).slice(0, 12);

      catalogTitle.textContent = q
        ? `Correspondências no Catálogo Nacional (${matches.length})`
        : `Sugestões rápidas do Catálogo Nacional (${crossArtists.filter(a => !a.isMonitored).length} disponíveis para salvar)`;

      catalogList.replaceChildren();
      if (!matches.length) {
        catalogList.append(
          el(
            'p',
            'studio-note',
            `Nenhum artista encontrado com "${queryInp.value.trim()}" no catálogo local. Clique no botão roxo "⚡ Prospectar nas 5 APIs & Salvar ★" acima para buscar nas APIs externas e cadastrar agora mesmo.`
          )
        );
        return;
      }

      for (const artist of matches) {
        const row = el('div', 'studio-prospect-row');
        const left = el('div', 'studio-prospect-row-left');
        left.append(el('span', 'studio-mon-avatar', getInitials(artist.name)));
        const info = el('div', 'studio-prospect-row-info');
        const cat = (artist.categories || [])[0] || 'Artista';
        const verifiedCount = (artist.platforms || []).filter(p => p.currentValue != null).length;
        info.append(
          el('strong', null, artist.name),
          el('small', null, `${cat} · ${verifiedCount}/5 mídias com métricas validadas`)
        );
        left.append(info);

        const actions = el('div', 'studio-prospect-row-actions');
        if (artist.isMonitored) {
          const savedTag = el('span', 'studio-mon-pin-badge', '★ Já está na Carteira');
          const evoBtn = el('button', 'secondary-button studio-evo-report-btn', '📊 Evolução');
          evoBtn.type = 'button';
          evoBtn.addEventListener('click', () => {
            closeModal();
            openArtistEvolutionReportModal(artist);
          });
          actions.append(savedTag, evoBtn);
        } else {
          const saveBtn = el('button', 'secondary-button studio-watch-toggle-btn', '★ Salvar na Carteira');
          saveBtn.type = 'button';
          saveBtn.addEventListener('click', async () => {
            saveBtn.disabled = true;
            saveBtn.textContent = 'Salvando...';
            const saved = await toggleArtistWatchlist(artist.id, 'add', true, {
              status: statusSel.value,
              note: noteInp.value.trim()
            });
            if (saved?.ok) {
              activeMonitoredBand = 'saved_watchlist';
              showMonitoredFeedback(`★ ${artist.name} salvo em Minha Carteira Salva!`, 'success');
              render();
              renderCatalogMatches();
            } else {
              saveBtn.disabled = false;
              saveBtn.textContent = '★ Salvar na Carteira';
              statusBox.hidden = false;
              statusBox.dataset.tone = 'error';
              statusBox.textContent = `Não foi possível salvar ${artist.name}. Tente novamente.`;
            }
          });
          actions.append(saveBtn);
        }
        row.append(left, actions);
        catalogList.append(row);
      }
    };

    const runProspection = async () => {
      const q = queryInp.value.trim();
      if (q.length < 2) {
        statusBox.hidden = false;
        statusBox.dataset.tone = 'warn';
        statusBox.textContent = 'Digite pelo menos 2 letras com o nome do artista para prospectar nas 5 APIs (ou selecione um artista do catálogo abaixo).';
        queryInp.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = '⚙ Consultando 5 APIs...';
      statusBox.hidden = false;
      statusBox.dataset.tone = 'loading';
      statusBox.textContent = `⚙ Consultando YouTube, Spotify, Deezer, Instagram e TikTok para "${q}"... Aguarde alguns segundos.`;
      resultHost.hidden = true;
      resultHost.replaceChildren();

      try {
        const doFetch = () =>
          fetch('/api/discovery/global-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Radar-Action': 'discovery' },
            body: JSON.stringify({ query: q, includeMusicBrainzLive: false, autoApprove: true })
          });

        let res = await doFetch();
        if (res.status === 409) {
          statusBox.textContent = '⏳ O Motor de Dados está concluindo uma coleta automática. Tentando novamente em 2 segundos...';
          await new Promise(r => setTimeout(r, 2000));
          res = await doFetch();
        }

        const data = await res.json().catch(() => null);
        if (!res.ok) {
          statusBox.dataset.tone = 'error';
          statusBox.textContent = data?.error
            ? `Erro na prospecção (${res.status}): ${data.error}`
            : `Não foi possível concluir a prospecção nas APIs (HTTP ${res.status}).`;
          return;
        }

        const resolvedId =
          data?.autoPublished?.radarId ||
          data?.local?.[0]?.id ||
          crossArtists.find(a => normSearch(a.name) === normSearch(q))?.id ||
          null;

        if (!resolvedId) {
          statusBox.dataset.tone = 'warn';
          statusBox.textContent = data?.autoPublishedError
            ? `Busca concluída, mas houve um impedimento ao publicar no Radar: ${data.autoPublishedError}`
            : `A busca para "${q}" não retornou um identificador publicável. Tente informar o nome completo do artista.`;
          return;
        }

        const watchRes = await toggleArtistWatchlist(resolvedId, 'add', false, {
          status: statusSel.value,
          note: noteInp.value.trim()
        });

        activeMonitoredBand = 'saved_watchlist';
        await load(false);

        const refreshedArtist = crossArtists.find(a => a.id === resolvedId) || {
          id: resolvedId,
          name: data?.autoPublished?.name || q
        };

        const ap = data?.autoPublished || {};
        const collectedParts = [];
        if (ap.youtubeCollected) collectedParts.push('YouTube ✓');
        if (ap.spotifyCollected) collectedParts.push('Spotify ✓');
        if (ap.deezerCollected) collectedParts.push('Deezer ✓');
        if (ap.instagramCollected) collectedParts.push('Instagram ✓');
        if (ap.tiktokCollected) collectedParts.push('TikTok ✓');

        statusBox.dataset.tone = 'success';
        statusBox.textContent = watchRes?.ok
          ? `✓ "${refreshedArtist.name}" prospectado e salvo em ★ Minha Carteira Salva!`
          : `✓ "${refreshedArtist.name}" localizado no Radar!`;

        showMonitoredFeedback(`★ ${refreshedArtist.name} adicionado à Minha Carteira Salva!`, 'success');

        const card = el('div', 'studio-prospect-success-card');
        card.append(
          el('strong', null, `★ ${refreshedArtist.name} — Pronto para Monitoramento Próximo`),
          el(
            'p',
            null,
            collectedParts.length
              ? `Coleta imediata realizada: ${collectedParts.join(' · ')} (${ap.profilesLinked || 0} perfil(is) oficial(is) vinculado(s)). O ciclo automático de 60s continuará atualizando as 5 plataformas com prioridade máxima.`
              : `Artista integrado ao catálogo nacional (${ap.profilesLinked || (refreshedArtist.platforms || []).length} perfil(is) identificado(s)). O ciclo automático de 60s atualizará suas métricas com prioridade máxima.`
          )
        );
        const btnRow = el('div', 'studio-prospect-row-actions');
        const openEvoBtn = el('button', 'secondary-button studio-evo-report-btn', '📊 Abrir Relatório de Evolução');
        openEvoBtn.type = 'button';
        openEvoBtn.addEventListener('click', () => {
          closeModal();
          openArtistEvolutionReportModal(refreshedArtist);
        });
        const openFichaBtn = el('button', 'secondary-button', '◉ Abrir Ficha 360°');
        openFichaBtn.type = 'button';
        openFichaBtn.addEventListener('click', () => {
          closeModal();
          focusArtistFichaAndMap(refreshedArtist.id, fichaPanel);
        });
        const doneBtn = el('button', 'studio-button', '✓ Ver na Minha Carteira');
        doneBtn.type = 'button';
        doneBtn.addEventListener('click', () => {
          closeModal();
          activeMonitoredBand = 'saved_watchlist';
          render();
        });
        btnRow.append(openEvoBtn, openFichaBtn, doneBtn);
        card.append(btnRow);
        resultHost.append(card);
        resultHost.hidden = false;

        renderCatalogMatches();
      } catch (err) {
        statusBox.dataset.tone = 'error';
        statusBox.textContent = `Falha de conexão ao consultar o Motor de Dados: ${err?.message || 'erro inesperado'}.`;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = '⚡ Prospectar nas 5 APIs & Salvar ★';
      }
    };

    form.addEventListener('submit', ev => {
      ev.preventDefault();
      runProspection();
    });
    queryInp.addEventListener('input', renderCatalogMatches);

    body.append(form, statusBox, resultHost, catalogSection);
    dialog.append(head, body);
    document.body.append(overlay);

    renderCatalogMatches();
    setTimeout(() => {
      queryInp.focus();
      queryInp.select();
    }, 30);

    if (autoRun && initialQuery.trim().length >= 2) {
      runProspection();
    }
  }

  function populateWatchlistQuickSelect() {
    if (!monQuickSelect) return;
    monQuickSelect.replaceChildren(new Option('+ Salvar artista do catálogo na carteira...', ''));
    const sorted = [...crossArtists].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    for (const a of sorted) {
      const prefix = a.isMonitored ? '★ [Já Salvo] ' : '+ ';
      const cat = (a.categories || [])[0] ? ` (${a.categories[0]})` : '';
      monQuickSelect.append(new Option(`${prefix}${a.name}${cat}`, a.id));
    }
  }

  // Componentes Reutilizáveis Vinculados ao Mesmo ID do Artista (Fonte Única de Verdade em Toda a Tela):
  // Garante que Identidade, Crescimento, Pílulas de Mídia e Botões (★ Monitorar, 📊 Evolução, ◉ 360° e ⌖ Mapa) sejam idênticos em todas as seções.
  function createArtistActionButtons(artist, compact = true, includeEvolution = false) {
    const actWrap = el('div', 'studio-shared-actions');
    actWrap.style.display = 'flex';
    actWrap.style.gap = compact ? '4px' : '6px';
    actWrap.style.alignItems = 'center';
    actWrap.style.flexWrap = 'wrap';

    const isSaved = Boolean(artist.isMonitored);
    const wBtn = el(
      'button',
      `secondary-button studio-watch-toggle-btn${isSaved ? ' is-monitored' : ''}`,
      compact ? (isSaved ? '★ Salvo' : '☆ Salvar') : (isSaved ? '★ Monitorado' : '☆ Monitorar')
    );
    wBtn.type = 'button';
    if (compact) {
      wBtn.style.height = '24px';
      wBtn.style.padding = '0 7px';
      wBtn.style.fontSize = '10.5px';
    }
    wBtn.dataset.artistId = artist.id;
    wBtn.title = isSaved
      ? `${artist.name} está salvo em Artistas Monitorados (clique para remover da carteira)`
      : `Salvar ${artist.name} em Artistas Monitorados para acompanhamento aprofundado`;
    wBtn.addEventListener('click', async e => {
      e.stopPropagation();
      wBtn.disabled = true;
      await toggleArtistWatchlist(artist.id, 'toggle', true);
    });
    actWrap.append(wBtn);

    if (includeEvolution) {
      const evoBtn = el('button', 'studio-button studio-btn-sm studio-evo-report-btn', '📊 Evolução');
      evoBtn.type = 'button';
      if (compact) {
        evoBtn.style.height = '24px';
        evoBtn.style.padding = '0 8px';
        evoBtn.style.fontSize = '10.5px';
      }
      evoBtn.dataset.artistId = artist.id;
      evoBtn.title = `Abrir Relatório de Evolução Diária & Acompanhamento Aprofundado de ${artist.name}`;
      evoBtn.addEventListener('click', e => {
        e.stopPropagation();
        openArtistEvolutionReportModal(artist);
      });
      actWrap.append(evoBtn);
    }

    const fBtn = el('button', compact ? 'secondary-button' : 'studio-button studio-btn-sm', compact ? '◉ 360°' : '◉ Ficha 360°');
    fBtn.type = 'button';
    if (compact) {
      fBtn.style.height = '24px';
      fBtn.style.padding = '0 7px';
      fBtn.style.fontSize = '10.5px';
    }
    fBtn.dataset.artistId = artist.id;
    fBtn.title = `Abrir Ficha 360° de ${artist.name}`;
    fBtn.addEventListener('click', e => {
      e.stopPropagation();
      focusArtistFichaAndMap(artist.id, fichaPanel);
    });

    const mBtn = el('button', compact ? 'secondary-button' : 'secondary-button studio-btn-sm', '⌖ Mapa');
    mBtn.type = 'button';
    if (compact) {
      mBtn.style.height = '24px';
      mBtn.style.padding = '0 7px';
      mBtn.style.fontSize = '10.5px';
    }
    mBtn.dataset.artistId = artist.id;
    mBtn.title = `Abrir Mapa de Oportunidades focado em ${artist.name}`;
    mBtn.addEventListener('click', e => {
      e.stopPropagation();
      focusArtistFichaAndMap(artist.id, document.getElementById('geography'));
    });

    actWrap.append(fBtn, mBtn);
    return actWrap;
  }

  function createArtistIdentityCellContent(artist, meta) {
    const frag = document.createDocumentFragment();
    const btn = el('button', 'studio-artist-btn', artist.name);
    btn.type = 'button';
    btn.dataset.artistId = artist.id;
    btn.addEventListener('click', () => focusArtistFichaAndMap(artist.id, fichaPanel));
    frag.append(btn);

    const metaLine = el('div');
    metaLine.style.display = 'flex';
    metaLine.style.flexWrap = 'wrap';
    metaLine.style.gap = '4px';
    metaLine.style.marginTop = '3px';
    if (artist.categories?.length) {
      const catSmall = el('small', null, artist.categories.join(' · '));
      catSmall.style.fontSize = '9.5px';
      catSmall.style.color = '#c4b5fd';
      metaLine.append(catSmall);
    }
    const stBadge = el('small', null, `· ${meta.stageBadge.label}`);
    stBadge.style.fontSize = '9.5px';
    stBadge.style.color = meta.stageBadge.color;
    stBadge.style.fontWeight = '700';
    metaLine.append(stBadge);
    frag.append(metaLine);
    return frag;
  }

  function renderEmergingTable(rowsFromTop = null, limitN = 5) {
    emergingBody.replaceChildren();
    const allFiltered = getFilteredAndSortedArtists();
    const rowsToUse = Array.isArray(rowsFromTop)
      ? rowsFromTop.slice(0, limitN)
      : allFiltered.slice(0, limitN);

    if (!rowsToUse.length) {
      emergingBody.append(el('p', 'studio-empty', 'Nenhum talento encontrado para os filtros ativos acima.'));
      return;
    }

    const effStartIso = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    const activeNets = getActiveNetworksList();
    const singleNet = activeNets.length === 1 ? activeNets[0] : '';
    const highlightedId = selectedFilterArtistId || activeFichaTalentId;

    // Calcula a mediana e média de crescimento positivo do recorte atual para detectar outliers reais
    const positivePcts = allFiltered
      .map(({ artist, meta }) => {
        const gPct = singleNet ? artist.media?.[singleNet]?.growth_pct : meta.totalGrowthPct;
        return gPct != null && Number.isFinite(Number(gPct)) && Number(gPct) > 0 ? Number(gPct) : null;
      })
      .filter(v => v != null)
      .sort((a, b) => a - b);

    const medianPct = positivePcts.length
      ? positivePcts[Math.floor(positivePcts.length / 2)]
      : 5.0;
    const baselineRefPct = Math.max(1.5, medianPct);
    const avgPct = positivePcts.length
      ? positivePcts.reduce((acc, v) => acc + v, 0) / positivePcts.length
      : baselineRefPct;

    // Avalia cada artista do mesmo recorte (rowsToUse) quanto a anomalias positivas (Outliers)
    const evaluatedRows = rowsToUse.map(({ artist: a, meta }) => {
      const netObj = singleNet ? a.media?.[singleNet] : null;
      const gPct = singleNet ? netObj?.growth_pct : meta.totalGrowthPct;
      const gAbs = singleNet ? netObj?.growth : meta.totalGrowthAbs;
      const numPct = gPct != null && Number.isFinite(Number(gPct)) ? Number(gPct) : null;
      const multiplier = numPct != null && numPct > 0 ? numPct / baselineRefPct : 0;

      // Gatilhos de alerta fora do padrão:
      // 1) Explosão acima da mediana (>= 1.5x da mediana ou >= 15%)
      // 2) Efeito viral cruzado (>= 2 mídias crescendo simultaneamente)
      // 3) Descoberta emergente (0 a 200k seguidores com aceleração positiva relevante)
      const triggers = [];
      let severity = 'normal';
      let alertBadgeText = 'Dentro do padrão';
      let alertColor = '#94a3b8';
      let alertBg = 'rgba(148, 163, 184, 0.14)';

      if (multiplier >= 2.2 || (numPct != null && numPct >= 25)) {
        severity = 'critical';
        alertBadgeText = `🔥 Explosão ${multiplier >= 1.2 ? `${multiplier.toFixed(1).replace('.', ',')}x acima da mediana` : 'fora da curva'}`;
        alertColor = '#fbbf24';
        alertBg = 'rgba(251, 191, 36, 0.16)';
      } else if (multiplier >= 1.25 || (numPct != null && numPct >= 7.5)) {
        severity = 'high';
        alertBadgeText = `⚡ Aceleração ${multiplier >= 1.1 ? `${multiplier.toFixed(1).replace('.', ',')}x acima do padrão` : 'forte no período'}`;
        alertColor = '#4ade80';
        alertBg = 'rgba(74, 222, 128, 0.16)';
      } else if (meta.growingNetworksCount >= 2) {
        severity = 'cross';
        alertBadgeText = `🌐 Tração simultânea (${meta.growingNetworksCount} mídias)`;
        alertColor = '#38bdf8';
        alertBg = 'rgba(56, 189, 248, 0.16)';
      } else if (numPct != null && numPct > 0) {
        severity = 'moderate';
        alertBadgeText = '📈 Tração positiva monitorada';
        alertColor = '#a78bfa';
        alertBg = 'rgba(167, 139, 250, 0.15)';
      }

      if (!singleNet && meta.bestGrowthNet && meta.bestGrowthPct != null && meta.bestGrowthPct > 0) {
        triggers.push(`Puxado por ${meta.bestGrowthNet} (+${meta.bestGrowthPct.toFixed(1).replace('.', ',')}%)`);
      }
      if (meta.growingNetworksCount >= 2) {
        triggers.push(`Efeito cruzado em ${meta.growingNetworks.join(' + ')}`);
      }
      if (meta.maxSingleReach > 0 && meta.maxSingleReach <= 200_000 && numPct != null && numPct >= 3.0) {
        triggers.push(`Janela de contratação (${meta.stageBadge.label})`);
      }

      const isOutlier =
        severity === 'critical' ||
        severity === 'high' ||
        severity === 'cross' ||
        (meta.maxSingleReach <= 200_000 && numPct != null && numPct >= 2.5);

      return {
        artist: a,
        meta,
        gPct: numPct,
        gAbs,
        multiplier,
        severity,
        alertBadgeText,
        alertColor,
        alertBg,
        triggers,
        isOutlier
      };
    });

    const outliersOnly = evaluatedRows.filter(r => r.isOutlier);
    const listToDisplay = outliersOnly.length > 0 ? outliersOnly : evaluatedRows.filter(r => (r.gPct ?? 0) > 0);
    const finalRows = listToDisplay.length > 0 ? listToDisplay : evaluatedRows;

    // Barra de resumo executivo dos alertas do recorte atual
    const kpiStrip = el('div', 'studio-smart-alerts-kpis');
    const catLabel = activeCategoryName || 'Todas as categorias';
    const criticalCount = evaluatedRows.filter(r => r.severity === 'critical' || r.severity === 'high').length;
    const crossCount = evaluatedRows.filter(r => r.meta.growingNetworksCount >= 2).length;

    for (const [kLabel, kVal, kSub, kCol] of [
      [
        `Referência do Recorte (${catLabel})`,
        `Mediana: +${baselineRefPct.toFixed(1).replace('.', ',')}%`,
        `Média do filtro: +${avgPct.toFixed(1).replace('.', ',')}% (${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)})`,
        '#38bdf8'
      ],
      [
        'Outliers Fora do Padrão',
        `${criticalCount} artista(s) em disparo`,
        criticalCount > 0 ? 'Crescendo acima do ritmo normal da categoria' : 'Sem anomalias extremas neste filtro',
        '#fbbf24'
      ],
      [
        'Cruzamento Multi-Plataforma',
        `${crossCount} com efeito viral cruzado`,
        'Crescimento simultâneo em 2 ou mais mídias',
        '#4ade80'
      ]
    ]) {
      const box = el('div', 'studio-smart-alert-kpi');
      const lEl = el('small', null, kLabel);
      const vEl = el('strong', null, kVal);
      vEl.style.color = kCol;
      const sEl = el('span', null, kSub);
      box.append(lEl, vEl, sEl);
      kpiStrip.append(box);
    }
    emergingBody.append(kpiStrip);

    const tbl = el('table', 'studio-table');
    const thead = el('thead'),
      trH = el('tr');
    for (const h of [
      'Artista & Estágio',
      'Alerta Inteligente (Desvio vs. Padrão)',
      'Gatilho & Mídia Puxadora da Explosão',
      'Crescimento Consolidado',
      'Ficha & Mapa'
    ]) {
      trH.append(el('th', null, h));
    }
    thead.append(trH);
    tbl.append(thead);
    const tb = el('tbody');

    for (const row of finalRows) {
      const { artist: a, meta, gPct, gAbs, multiplier, alertBadgeText, alertColor, alertBg, triggers } = row;
      const tr = el('tr');
      tr.dataset.artistId = a.id;
      if (a.id === highlightedId) {
        tr.style.background = 'rgba(168, 85, 247, 0.16)';
      }

      const tdName = el('td');
      tdName.append(createArtistIdentityCellContent(a, meta));
      tr.append(tdName);

      // Coluna 2: Alerta Inteligente (Anomalia / Multiplicador acima da mediana)
      const tdAlert = el('td');
      const badge = el('span', 'studio-growth-class-badge', alertBadgeText);
      badge.style.color = alertColor;
      badge.style.background = alertBg;
      badge.style.borderColor = alertColor;
      tdAlert.append(badge);

      const benchSmall = el(
        'small',
        null,
        multiplier >= 1.05
          ? `Ritmo ${multiplier.toFixed(1).replace('.', ',')}x superior à mediana do recorte (+${baselineRefPct.toFixed(1).replace('.', ',')}%)`
          : `Comparado à mediana do recorte (+${baselineRefPct.toFixed(1).replace('.', ',')}%)`
      );
      benchSmall.style.display = 'block';
      benchSmall.style.marginTop = '4px';
      benchSmall.style.fontSize = '9.5px';
      benchSmall.style.color = '#cbd5e1';
      tdAlert.append(benchSmall);
      tr.append(tdAlert);

      // Coluna 3: Gatilho & Mídia que puxou a explosão
      const tdTrigger = el('td');
      const leadNet = singleNet || meta.bestGrowthNet || '';
      if (leadNet) {
        const netLine = el('div');
        netLine.style.display = 'flex';
        netLine.style.alignItems = 'center';
        netLine.style.gap = '6px';
        netLine.style.marginBottom = '3px';
        netLine.append(createMediaIconElement(leadNet, 13));
        const leadPct = a.media?.[leadNet]?.growth_pct;
        const leadAbs = a.media?.[leadNet]?.growth;
        const leadStrong = el(
          'strong',
          null,
          `${leadNet}: ${leadAbs != null ? signedCompact(leadAbs) : ''}${leadPct != null ? ` (+${Number(leadPct).toFixed(1).replace('.', ',')}%)` : ''}`
        );
        leadStrong.style.color = palette[leadNet] || '#ffffff';
        leadStrong.style.fontSize = '11.5px';
        netLine.append(leadStrong);
        tdTrigger.append(netLine);
      }
      const trigDetail = el(
        'small',
        null,
        triggers.length ? triggers.join(' · ') : 'Acompanhamento de série histórica verificada'
      );
      trigDetail.style.fontSize = '9.5px';
      trigDetail.style.color = '#cbd5e1';
      trigDetail.style.display = 'block';
      tdTrigger.append(trigDetail);
      tr.append(tdTrigger);

      // Coluna 4: Crescimento Consolidado (sincronizado 100% com Ranking Geral e Ranking Visual)
      const tdGrowth = el('td');
      if (gPct != null || gAbs != null) {
        const gSign = (gPct ?? gAbs ?? 0) > 0 ? '+' : '';
        const gCol = (gPct ?? gAbs ?? 0) >= 0 ? '#4ade80' : '#f87171';
        const pctTxt = gPct != null ? `${gSign}${gPct.toFixed(1).replace('.', ',')}%` : '';
        const absTxt = gAbs != null ? `${signedCompact(gAbs)}` : '';
        const mainTxt = pctTxt && absTxt ? `${absTxt} (${pctTxt})` : pctTxt || absTxt;
        const gStrong = el('strong', null, mainTxt);
        gStrong.style.color = gCol;
        gStrong.style.display = 'block';

        const reachSmall = el('small', null, `Base atual: ${formatCompact(meta.relevantReach)}`);
        reachSmall.style.fontSize = '9.5px';
        reachSmall.style.color = '#94a3b8';
        tdGrowth.append(gStrong, reachSmall);
      } else {
        tdGrowth.textContent = 'Sem histórico comparável';
        tdGrowth.style.color = '#94a3b8';
      }
      tr.append(tdGrowth);

      // Coluna 5: Mesmos botões ◉ 360° e ⌖ Mapa vinculados ao artist.id
      const tdAct = el('td');
      tdAct.append(createArtistActionButtons(a, true));
      tr.append(tdAct);
      tb.append(tr);
    }

    tbl.append(tb);
    emergingBody.append(tbl);
  }

  function renderMediaComparisonPanel(rowsToRender) {
    const activeNets = getActiveNetworksList();
    if (!rowsToRender.length || activeNets.length < 2 || activeNets.length === ALL_NETWORKS.length) {
      mediaComparePanel.hidden = true;
      mediaComparePanel.replaceChildren();
      return;
    }

    mediaComparePanel.hidden = false;
    mediaComparePanel.replaceChildren();

    const effStartIso = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    const titleBar = el('div', 'studio-panel-title');
    const leftTitle = el('div');
    leftTitle.append(
      el('span', 'studio-eyebrow', `COMPARATIVO ESPECÍFICO ENTRE ${activeNets.length} MÍDIAS · PERÍODO VERIFICADO: ${formatBrDate(effStartIso)} ATÉ ${formatBrDate(effEndIso)}`),
      el('h3', null, `⚖ Comparativo Direto de Desempenho & Tração (${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)}): ${activeNets.join(' vs. ')}`)
    );
    const resetMediaBtn = el('button', 'secondary-button', '↺ Voltar para Todas as 4 Mídias');
    resetMediaBtn.type = 'button';
    resetMediaBtn.style.height = '26px';
    resetMediaBtn.style.padding = '0 10px';
    resetMediaBtn.style.fontSize = '11px';
    resetMediaBtn.addEventListener('click', () => {
      for (const n of ALL_NETWORKS) selectedNetworks.add(n);
      network.value = '';
      render();
    });
    titleBar.append(leftTitle, resetMediaBtn);
    mediaComparePanel.append(titleBar);

    // KPIs agregados por mídia selecionada no recorte atual
    const kpiRow = el('div', 'studio-media-compare-summary');
    for (const net of activeNets) {
      let netReachSum = 0;
      let netGrowthSum = 0;
      let netCount = 0;
      let topArtistInNet = null;
      let topGrowthInNet = -9999;

      for (const { artist } of rowsToRender) {
        const m = artist.media?.[net];
        if (!m || m.value == null) continue;
        netCount++;
        netReachSum += Number(m.value) || 0;
        if (m.growth != null) netGrowthSum += Number(m.growth) || 0;
        if (m.growth_pct != null && m.growth_pct > topGrowthInNet) {
          topGrowthInNet = m.growth_pct;
          topArtistInNet = artist.name;
        }
      }

      const kpi = el('div', 'studio-media-compare-kpi');
      kpi.style.borderTop = `2.5px solid ${palette[net] || '#00f0ff'}`;
      const kpiHead = el('small', 'studio-th-media-wrap');
      kpiHead.append(createMediaIconElement(net, 12), el('span', null, `${net} (${netCount} talentos no recorte)`));
      kpi.append(
        kpiHead,
        el('strong', null, `${formatCompact(netReachSum)} alcance somado`),
        (() => {
          const sp = el(
            'span',
            null,
            `Variação: ${signedCompact(netGrowthSum)}${topArtistInNet ? ` · Líder: ${topArtistInNet} (+${topGrowthInNet.toFixed(1).replace('.', ',')}%)` : ''}`
          );
          sp.style.color = netGrowthSum >= 0 ? '#4ade80' : '#f87171';
          return sp;
        })()
      );
      kpiRow.append(kpi);
    }
    mediaComparePanel.append(kpiRow);

    // Tabela comparativa direta entre as 2 ou 3 mídias selecionadas
    const wrap = el('div', 'studio-table-scroll');
    const tbl = el('table', 'studio-table');
    const thead = el('thead');
    const trH = el('tr');
    trH.append(el('th', null, 'Talento / Categoria'));
    for (const net of activeNets) {
      const thM = el('th');
      const thMWrap = el('span', 'studio-th-media-wrap');
      thMWrap.append(createMediaIconElement(net, 13), el('span', null, `${net} (Base + Crescimento)`));
      thM.append(thMWrap);
      trH.append(thM);
    }
    trH.append(
      el('th', null, 'Mídia Líder em Alcance & Share (%)'),
      el('th', null, 'Mídia de Maior Tração (% Crescimento)'),
      el('th', null, 'Diferença / Diagnóstico entre Mídias')
    );
    thead.append(trH);
    tbl.append(thead);

    const tbody = el('tbody');
    for (const { artist: a, meta } of rowsToRender) {
      const tr = el('tr');
      const tdArt = el('td');
      const btn = el('button', 'studio-artist-btn', a.name);
      btn.type = 'button';
      btn.addEventListener('click', () => focusArtistFichaAndMap(a.id, fichaPanel));
      tdArt.append(btn);
      const sm = el('small', null, (a.categories || []).join(' · ') || 'Catálogo');
      sm.style.display = 'block';
      sm.style.fontSize = '9.5px';
      sm.style.color = '#c4b5fd';
      tdArt.append(sm);
      tr.append(tdArt);

      const mediaEntries = [];
      for (const net of activeNets) {
        const tdM = el('td');
        const m = a.media?.[net];
        if (m?.value != null) {
          mediaEntries.push({
            net,
            val: Number(m.value) || 0,
            growth: m.growth != null ? Number(m.growth) : 0,
            growthPct: m.growth_pct != null ? Number(m.growth_pct) : null
          });
          const b = el('strong', null, m.formatted || format(m.value));
          b.style.color = palette[net];
          b.style.display = 'block';
          tdM.append(b);
          if (m.growth != null) {
            const g = el(
              'small',
              null,
              `${signedCompact(m.growth)}${m.growth_pct != null ? ` (${m.growth_pct > 0 ? '+' : ''}${m.growth_pct.toFixed(1).replace('.', ',')}%)` : ''}`
            );
            g.style.color = m.growth >= 0 ? '#4ade80' : '#f87171';
            g.style.fontWeight = '700';
            g.style.fontSize = '10px';
            g.style.display = 'block';
            tdM.append(g);
          }
          if (m.baseline_on && m.observed_on) {
            const baseTxt = m.baseline_formatted || (m.baseline_value != null ? formatCompact(m.baseline_value) : '');
            const dtInfo = el(
              'small',
              null,
              baseTxt
                ? `📅 ${formatBrDate(m.baseline_on)} (${baseTxt}) → ${formatBrDate(m.observed_on)}`
                : `📅 ${formatBrDate(m.baseline_on)} → ${formatBrDate(m.observed_on)}`
            );
            dtInfo.style.fontSize = '9px';
            dtInfo.style.color = '#94a3b8';
            dtInfo.style.display = 'block';
            tdM.append(dtInfo);
          }
        } else {
          tdM.textContent = '—';
          tdM.style.color = '#71717a';
        }
        tr.append(tdM);
      }

      const byReach = [...mediaEntries].sort((x, y) => y.val - x.val);
      const byGrowth = [...mediaEntries].filter(x => x.growthPct != null).sort((x, y) => y.growthPct - x.growthPct);

      const tdLeaderReach = el('td');
      if (byReach.length) {
        const topR = byReach[0];
        const share = meta.totalReach > 0 ? ((topR.val / meta.totalReach) * 100).toFixed(0) : '100';
        const st = el('strong', null, `${topR.net} (${share}% do recorte)`);
        st.style.color = palette[topR.net];
        st.style.display = 'block';
        const sub = el('small', null, `${formatCompact(topR.val)} de ${formatCompact(meta.totalReach)} somados`);
        sub.style.fontSize = '9.5px';
        sub.style.color = '#cbd5e1';
        tdLeaderReach.append(st, sub);
      } else {
        tdLeaderReach.textContent = '—';
      }
      tr.append(tdLeaderReach);

      const tdLeaderGrowth = el('td');
      if (byGrowth.length) {
        const topG = byGrowth[0];
        const st = el('strong', null, `${topG.net}: +${topG.growthPct.toFixed(1).replace('.', ',')}%`);
        st.style.color = '#4ade80';
        st.style.display = 'block';
        const sub = el('small', null, `Ganho de ${signedCompact(topG.growth)} no período`);
        sub.style.fontSize = '9.5px';
        sub.style.color = '#cbd5e1';
        tdLeaderGrowth.append(st, sub);
      } else {
        tdLeaderGrowth.textContent = '—';
      }
      tr.append(tdLeaderGrowth);

      const tdDiff = el('td');
      if (byReach.length >= 2) {
        const first = byReach[0];
        const second = byReach[1];
        const ratio = second.val > 0 ? (first.val / second.val).toFixed(1).replace('.', ',') : '1,0';
        const diffAbs = first.val - second.val;
        const diffStrong = el('strong', null, `${first.net} supera ${second.net} em +${formatCompact(diffAbs)} (${ratio}×)`);
        diffStrong.style.color = '#e2e8f0';
        diffStrong.style.display = 'block';
        let diagTxt = `Equilíbrio multi-mídia entre ${activeNets.join(' e ')}`;
        if (byGrowth.length >= 2 && byGrowth[0].net !== first.net) {
          diagTxt = `⚡ ${byGrowth[0].net} acelera mais rápido (+${byGrowth[0].growthPct.toFixed(1).replace('.', ',')}%) que a base líder (${first.net})`;
        } else if (byGrowth.length >= 1) {
          diagTxt = `📈 Tração concentrada em ${byGrowth[0].net} (+${byGrowth[0].growthPct.toFixed(1).replace('.', ',')}%)`;
        }
        const diagSm = el('small', null, diagTxt);
        diagSm.style.fontSize = '9.5px';
        diagSm.style.color = '#a5f3fc';
        tdDiff.append(diffStrong, diagSm);
      } else {
        tdDiff.textContent = 'Dados disponíveis em 1 mídia do recorte';
        tdDiff.style.color = '#94a3b8';
      }
      tr.append(tdDiff);
      tbody.append(tr);
    }
    tbl.append(tbody);
    wrap.append(tbl);
    mediaComparePanel.append(wrap);
  }

  function switchDiscoveryView(viewId, shouldScroll = false) {
    activeDiscoveryView = ['discover', 'monitored', 'rankings', 'map'].includes(viewId) ? viewId : 'discover';
    for (const [id, btn] of viewTabBtns.entries()) {
      btn.setAttribute('aria-pressed', String(id === activeDiscoveryView));
    }
    const navLinks = document.querySelectorAll('.sidebar nav a[data-radar-view]');
    navLinks.forEach(l => {
      if (l.dataset.radarView === activeDiscoveryView) l.setAttribute('aria-current', 'page');
      else l.removeAttribute('aria-current');
    });

    const viewTitles = {
      discover: ['', 'Descobrir Talentos '],
      monitored: ['', 'Artistas Monitorados '],
      rankings: ['', 'Rankings e Crescimento '],
      map: ['AMBIENTE DE DESCOBERTA · INTELIGÊNCIA GEOGRÁFICA', 'Mapa de Oportunidades — Concentração & Crescimento Regional ']
    };
    const [ebTxt, h2Txt] = viewTitles[activeDiscoveryView] || viewTitles.discover;
    eyebrowEl.textContent = ebTxt;
    h2TextSpan.textContent = h2Txt;

    render();

    if (shouldScroll) {
      if (activeDiscoveryView === 'map') {
        document.getElementById('geography')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (activeDiscoveryView === 'monitored') {
        monitoredPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (activeDiscoveryView === 'rankings') {
        content.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  window.addEventListener('radar:switch-discovery-view', ev => {
    const v = ev?.detail?.view || 'discover';
    switchDiscoveryView(v, true);
  });

  let lastAdvancedFilteredList = [];
  ttActions.append(advExportCsvBtn);
  advExportCsvBtn.addEventListener('click', () => {
    const list = getFilteredAndSortedArtists();
    const escCsv = v => {
      const s = v == null ? '' : String(v);
      return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'Artista',
      'Categorias',
      'Estagio',
      'Instagram_Seguidores',
      'YouTube_Inscritos',
      'Spotify_Ouvintes',
      'Deezer_Fas',
      'TikTok_Seguidores',
      'Alcance_Consolidado',
      'Crescimento_Pct',
      'Crescimento_Absoluto',
      'Midias_Crescendo',
      'Monitorado'
    ];
    const csvRows = [headers.join(';')];
    for (const { artist: a, meta } of list) {
      csvRows.push(
        [
          a.name,
          (a.categories || []).join(' | '),
          meta.stageBadge?.label || '',
          a.media?.Instagram?.value ?? '',
          a.media?.YouTube?.value ?? '',
          a.media?.Spotify?.value ?? '',
          a.media?.Deezer?.value ?? '',
          a.media?.TikTok?.value ?? '',
          meta.totalReach || '',
          meta.totalGrowthPct != null ? meta.totalGrowthPct.toFixed(2).replace('.', ',') : '',
          meta.totalGrowthAbs != null ? meta.totalGrowthAbs : '',
          (meta.growingNetworks || []).join(' + '),
          a.isMonitored ? 'Sim' : 'Nao'
        ]
          .map(escCsv)
          .join(';')
      );
    }
    const blob = new Blob(['\uFEFF' + csvRows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `radar-modo-avancado-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  function renderAdvancedCommandMetrics(filteredList) {
    const isAdv = document.body.dataset.radarMode === 'advanced';
    advCommandBar.hidden = !isAdv;
    if (!isAdv) return;
    lastAdvancedFilteredList = filteredList;

    const totalNetCounts = { Instagram: 0, YouTube: 0, Spotify: 0, Deezer: 0, TikTok: 0 };
    for (const a of crossArtists) {
      for (const n of ALL_NETWORKS) {
        if (a.media?.[n]?.value != null) totalNetCounts[n]++;
      }
    }
    let crossGrowingCount = 0;
    let growthSum = 0;
    let growthN = 0;
    for (const { meta } of filteredList) {
      if (meta.growingNetworksCount >= 2) crossGrowingCount++;
      if (meta.totalGrowthPct != null && Number.isFinite(meta.totalGrowthPct)) {
        growthSum += meta.totalGrowthPct;
        growthN++;
      }
    }
    const avgGrowth = growthN > 0 ? growthSum / growthN : null;

    advMetricsStrip.replaceChildren();
    const mkStat = (label, value, sub, color = '#f8fafc') => {
      const box = el('div', 'studio-adv-stat');
      const lb = el('span', null, label);
      const vl = el('strong', null, value);
      vl.style.color = color;
      const sb = el('small', null, sub);
      box.append(lb, vl, sb);
      return box;
    };
    advMetricsStrip.append(
      mkStat('Recorte Ativo (Igual ao Simples)', `${filteredList.length} / ${crossArtists.length}`, 'Mesmos filtros e dados das APIs', '#a78bfa'),
      mkStat(
        'Base Conectada das 5 APIs',
        `YT ${totalNetCounts.YouTube} · DZ ${totalNetCounts.Deezer} · IG ${totalNetCounts.Instagram}`,
        `TT ${totalNetCounts.TikTok} · SP ${totalNetCounts.Spotify} artistas com coleta`,
        '#38bdf8'
      ),
      mkStat(
        'Tração Multi-Mídia',
        `${crossGrowingCount} artista(s)`,
        'Crescimento simultâneo em 2+ redes no recorte',
        '#4ade80'
      ),
      mkStat(
        'Crescimento Médio no Recorte',
        avgGrowth != null ? `${avgGrowth >= 0 ? '+' : ''}${avgGrowth.toFixed(1).replace('.', ',')}%` : 'Em coleta',
        growthN > 0 ? `Base de ${growthN} artista(s) com série real` : 'Aguardando 2ª janela',
        avgGrowth != null && avgGrowth >= 0 ? '#4ade80' : '#f8fafc'
      )
    );
  }

  function renderAdvancedVisualChart(rowsToRender) {
    const activeNets = getActiveNetworksList();
    advChartLegend.replaceChildren();
    advChartHost.replaceChildren();

    const makeSvg = (tag, attrs = {}) => {
      const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      return n;
    };

    if (activeAdvChartMode === 'bars') {
      const itemsChart = (rowsToRender || []).slice(0, 12);
      advChartTitle.textContent = `📊 Gráfico Comparativo das 5 APIs — ${itemsChart.length} artista(s) do recorte`;
      advChartSub.textContent = 'Mesmos valores verificados do Modo Simples (Instagram, YouTube, Spotify, Deezer e TikTok) · Clique em qualquer coluna para abrir a Ficha 360°.';

      for (const net of activeNets) {
        const lg = el('span', 'studio-adv-legend-item');
        const dot = el('i', 'studio-adv-legend-dot');
        dot.style.background = palette[net] || '#a78bfa';
        lg.append(dot, document.createTextNode(net));
        advChartLegend.append(lg);
      }

      if (!itemsChart.length) {
        advChartHost.append(el('p', 'studio-empty', 'Nenhum artista no recorte atual para desenhar o gráfico.'));
        return;
      }

      let maxVal = 1;
      for (const { artist: a } of itemsChart) {
        for (const net of activeNets) {
          const v = Number(a.media?.[net]?.value || 0);
          if (v > maxVal) maxVal = v;
        }
      }

      const W = Math.max(640, Math.round(advChartHost.clientWidth || advVisualChartPanel.clientWidth - 32 || 1240));
      advChartLastWidth = W;
      const H = 205;
      const padL = 62;
      const padR = 16;
      const padT = 12;
      const padB = 36;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const s = makeSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'studio-adv-svg', role: 'img', 'aria-label': 'Gráfico comparativo das 5 APIs por artista' });

      // Grade horizontal Y
      for (let i = 0; i <= 4; i++) {
        const ratio = i / 4;
        const y = padT + plotH - ratio * plotH;
        const tickVal = Math.round(maxVal * ratio);
        s.append(makeSvg('line', { x1: padL, y1: y, x2: W - padR, y2: y, stroke: 'rgba(148,163,184,0.16)', 'stroke-dasharray': i === 0 ? '' : '3 3' }));
        const lbl = makeSvg('text', { x: padL - 8, y: y + 3.5, 'text-anchor': 'end', fill: '#94a3b8', 'font-size': '10' });
        lbl.textContent = formatCompact(tickVal);
        s.append(lbl);
      }

      const groupW = plotW / itemsChart.length;
      const barGap = 2;
      const innerW = Math.max(16, groupW - 14);
      const barW = Math.max(4, Math.min(18, (innerW - barGap * (activeNets.length - 1)) / Math.max(1, activeNets.length)));

      itemsChart.forEach(({ artist: a }, idx) => {
        const g = makeSvg('g', { class: 'studio-adv-bar-group', style: 'cursor:pointer' });
        g.addEventListener('click', () => focusArtistFichaAndMap(a.id, fichaPanel));
        const gx = padL + idx * groupW;
        const totalBarsW = activeNets.length * barW + (activeNets.length - 1) * barGap;
        const startX = gx + (groupW - totalBarsW) / 2;

        // Fundo hover clicável
        const bgRect = makeSvg('rect', { x: gx + 3, y: padT, width: Math.max(8, groupW - 6), height: plotH, rx: 6, fill: a.id === (selectedFilterArtistId || activeFichaTalentId) ? 'rgba(168,85,247,0.12)' : 'transparent' });
        g.append(bgRect);

        const tipLines = [a.name];
        activeNets.forEach((net, nIdx) => {
          const v = Number(a.media?.[net]?.value || 0);
          tipLines.push(`${net}: ${v > 0 ? format(v) : 'Sem coleta'}`);
          if (v <= 0) return;
          const bh = Math.max(3, (v / maxVal) * plotH);
          const bx = startX + nIdx * (barW + barGap);
          const by = padT + plotH - bh;
          const rect = makeSvg('rect', { x: bx, y: by, width: barW, height: bh, rx: 2.5, fill: palette[net] || '#a78bfa' });
          g.append(rect);
        });

        const titleEl = makeSvg('title');
        titleEl.textContent = tipLines.join('\n');
        g.append(titleEl);

        const shortNm = a.name.length > 14 ? a.name.slice(0, 13) + '…' : a.name;
        const xLbl = makeSvg('text', {
          x: gx + groupW / 2,
          y: padT + plotH + 14,
          'text-anchor': 'middle',
          fill: a.id === (selectedFilterArtistId || activeFichaTalentId) ? '#e9d5ff' : '#cbd5e1',
          'font-size': '10.5',
          'font-weight': a.id === (selectedFilterArtistId || activeFichaTalentId) ? '700' : '500'
        });
        xLbl.textContent = shortNm;
        g.append(xLbl);

        const totalSum = activeNets.reduce((acc, n) => acc + Number(a.media?.[n]?.value || 0), 0);
        const sumLbl = makeSvg('text', {
          x: gx + groupW / 2,
          y: padT + plotH + 26,
          'text-anchor': 'middle',
          fill: '#94a3b8',
          'font-size': '9.5'
        });
        sumLbl.textContent = totalSum > 0 ? formatCompact(totalSum) : '—';
        g.append(sumLbl);

        s.append(g);
      });

      advChartHost.append(s);
      return;
    }

    if (activeAdvChartMode === 'lines') {
      const stats = lastLoadedFichaStats;
      const artistName = stats?.talent_name || crossArtists.find(a => a.id === (selectedFilterArtistId || activeFichaTalentId))?.name || 'Artista';
      advChartTitle.textContent = `📈 Evolução Histórica das 5 APIs — ${artistName}`;
      advChartSub.textContent = 'Séries reais datadas de Instagram, YouTube, Spotify, Deezer e TikTok (mesmos dados da Ficha 360°). Clique em outro artista para atualizar a curva.';

      if (!stats) {
        advChartHost.append(el('p', 'studio-note', 'Carregando série histórica da Ficha 360°...'));
        loadFicha360();
        return;
      }

      const seriesList = [];
      const allDatesSet = new Set();
      let maxVal = 1;
      for (const net of activeNets) {
        const hist = Array.isArray(stats?.[net]?.history) ? stats[net].history.filter(pt => pt && pt.date && Number.isFinite(Number(pt.value))) : [];
        if (!hist.length) continue;
        seriesList.push({ net, pts: hist });
        for (const pt of hist) {
          allDatesSet.add(pt.date);
          if (Number(pt.value) > maxVal) maxVal = Number(pt.value);
        }
        const lg = el('span', 'studio-adv-legend-item');
        const dot = el('i', 'studio-adv-legend-dot');
        dot.style.background = palette[net] || '#a78bfa';
        const latestV = hist.at(-1)?.value;
        lg.append(dot, document.createTextNode(`${net} (${formatCompact(latestV)})`));
        advChartLegend.append(lg);
      }

      const dates = [...allDatesSet].sort((a, b) => a.localeCompare(b));
      if (!seriesList.length || !dates.length) {
        advChartHost.append(el('p', 'studio-empty', `Ainda não há pontos históricos suficientes para ${artistName}.`));
        return;
      }

      const W = Math.max(640, Math.round(advChartHost.clientWidth || advVisualChartPanel.clientWidth - 32 || 1240));
      advChartLastWidth = W;
      const H = 205;
      const padL = 62;
      const padR = 22;
      const padT = 14;
      const padB = 28;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const s = makeSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'studio-adv-svg', role: 'img', 'aria-label': `Evolução histórica de ${artistName}` });

      const defs = makeSvg('defs');
      for (const { net } of seriesList) {
        const col = palette[net] || '#a78bfa';
        const lg = makeSvg('linearGradient', { id: `adv-area-${net.toLowerCase()}`, x1: '0', y1: '0', x2: '0', y2: '1' });
        lg.append(
          makeSvg('stop', { offset: '0%', 'stop-color': col, 'stop-opacity': '0.22' }),
          makeSvg('stop', { offset: '100%', 'stop-color': col, 'stop-opacity': '0.01' })
        );
        defs.append(lg);
      }
      s.append(defs);

      for (let i = 0; i <= 4; i++) {
        const ratio = i / 4;
        const y = padT + plotH - ratio * plotH;
        s.append(makeSvg('line', { x1: padL, y1: y, x2: W - padR, y2: y, stroke: 'rgba(148,163,184,0.16)', 'stroke-dasharray': i === 0 ? '' : '3 3' }));
        const lbl = makeSvg('text', { x: padL - 8, y: y + 3.5, 'text-anchor': 'end', fill: '#94a3b8', 'font-size': '10.5' });
        lbl.textContent = formatCompact(Math.round(maxVal * ratio));
        s.append(lbl);
      }

      const xForDate = d => {
        if (dates.length === 1) return padL + plotW / 2;
        const idx = dates.indexOf(d);
        return padL + (idx / (dates.length - 1)) * plotW;
      };
      const yForVal = v => padT + plotH - (Math.max(0, Number(v)) / maxVal) * plotH;

      const maxXTicks = Math.min(dates.length, Math.max(6, Math.min(12, Math.floor(plotW / 95))));
      for (let i = 0; i < maxXTicks; i++) {
        const dIdx = maxXTicks === 1 ? 0 : Math.round((i / (maxXTicks - 1)) * (dates.length - 1));
        const dStr = dates[dIdx];
        const x = xForDate(dStr);
        const xLbl = makeSvg('text', { x, y: padT + plotH + 18, 'text-anchor': 'middle', fill: '#94a3b8', 'font-size': '10.5' });
        xLbl.textContent = shortDate(dStr);
        s.append(xLbl);
      }

      const baseY = (padT + plotH).toFixed(1);
      for (const { net, pts } of seriesList) {
        const color = palette[net] || '#a78bfa';
        if (pts.length >= 2) {
          const coords = pts.map(pt => ({ x: xForDate(pt.date), y: yForVal(pt.value) }));
          let dPath = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
          for (let i = 1; i < coords.length; i++) {
            const prev = coords[i - 1];
            const curr = coords[i];
            const mx = ((prev.x + curr.x) / 2).toFixed(1);
            dPath += ` C${mx},${prev.y.toFixed(1)} ${mx},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
          }
          const areaPath = `${dPath} L${coords.at(-1).x.toFixed(1)},${baseY} L${coords[0].x.toFixed(1)},${baseY} Z`;
          s.append(makeSvg('path', { d: areaPath, fill: `url(#adv-area-${net.toLowerCase()})` }));
          s.append(makeSvg('path', { d: dPath, fill: 'none', stroke: color, 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        }
        for (const pt of pts) {
          const c = makeSvg('circle', { cx: xForDate(pt.date).toFixed(1), cy: yForVal(pt.value).toFixed(1), r: '4', fill: color, stroke: '#0f172a', 'stroke-width': '1.5' });
          const tt = makeSvg('title');
          tt.textContent = `${artistName} · ${net}\nData: ${formatBrDate(pt.date)}\nValor: ${format(pt.value)}`;
          c.append(tt);
          s.append(c);
        }
      }

      advChartHost.append(s);
      return;
    }

    // Modo 'growth': Gráfico horizontal de Velocidade de Crescimento %
    const growthItems = (rowsToRender || []).filter(x => x.meta.relevantGrowthPct > -999).slice(0, 12);
    advChartTitle.textContent = `🚀 Velocidade de Crescimento (%) — ${growthItems.length} artista(s) com série comparável`;
    advChartSub.textContent = 'Variação percentual real no período selecionado (verde = expansão · vermelho = retração).';

    if (!growthItems.length) {
      advChartHost.append(el('p', 'studio-empty', 'Nenhum artista com duas janelas comparáveis neste recorte.'));
      return;
    }
    const maxAbsPct = Math.max(1, ...growthItems.map(x => Math.abs(x.meta.relevantGrowthPct)));
    const rowH = 24;
    const W = Math.max(640, Math.round(advChartHost.clientWidth || advVisualChartPanel.clientWidth - 32 || 1240));
    advChartLastWidth = W;
    const H = Math.max(110, growthItems.length * rowH + 16);
    const labelW = 190;
    const valW = 155;
    const barMaxW = W - labelW - valW - 24;
    const s = makeSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'studio-adv-svg studio-adv-svg-growth', role: 'img', 'aria-label': 'Gráfico de crescimento percentual por artista' });

    growthItems.forEach(({ artist: a, meta }, idx) => {
      const y = 8 + idx * rowH;
      const pct = meta.relevantGrowthPct;
      const g = makeSvg('g', { style: 'cursor:pointer' });
      g.addEventListener('click', () => focusArtistFichaAndMap(a.id, fichaPanel));

      const nm = makeSvg('text', { x: labelW - 10, y: y + 14, 'text-anchor': 'end', fill: '#f8fafc', 'font-size': '10.5', 'font-weight': '600' });
      nm.textContent = a.name.length > 22 ? a.name.slice(0, 21) + '…' : a.name;
      g.append(nm);

      g.append(makeSvg('rect', { x: labelW, y: y + 4, width: barMaxW, height: 12, rx: 6, fill: '#231f33' }));
      const fillW = Math.max(6, (Math.abs(pct) / maxAbsPct) * barMaxW);
      const fillCol = pct >= 0 ? '#22c55e' : '#ef4444';
      g.append(makeSvg('rect', { x: labelW, y: y + 4, width: fillW, height: 12, rx: 6, fill: fillCol }));

      const valTxt = makeSvg('text', { x: labelW + barMaxW + 10, y: y + 14, fill: pct >= 0 ? '#4ade80' : '#f87171', 'font-size': '10.5', 'font-weight': '700' });
      const absTxt = meta.relevantGrowthAbs > -99999999 ? ` (${signedCompact(meta.relevantGrowthAbs)})` : '';
      valTxt.textContent = `${pct > 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%${absTxt}`;
      g.append(valTxt);

      const tt = makeSvg('title');
      tt.textContent = `${a.name}: ${pct > 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%${absTxt}`;
      g.append(tt);
      s.append(g);
    });
    advChartHost.append(s);
  }

  window.addEventListener('radar:experience-mode-change', ev => {
    const mode = ev?.detail?.mode || 'simple';
    if (mode === 'advanced') {
      if (!crossArtists.length) {
        load(false);
        return;
      }
      render();
    } else {
      render();
    }
  });

  function renderDiscoveryList(rowsToRender, effStartIso, effEndIso) {
    discoveryListBody.replaceChildren();
    const activeNets = getActiveNetworksList();
    const periodStr = `${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)}`;
    const locRegion = geoRegionSelect.value;
    const locUf = geoUfSelect.value;
    const defaultLocLabel = locUf ? `Estado: ${locUf}` : locRegion ? `Região: ${locRegion}` : 'Nacional (Brasil)';

    if (!rowsToRender.length) {
      discoveryListBody.append(
        el('p', 'studio-empty', 'Nenhum artista encontrado para esta combinação de filtros. Clique em "Limpar filtros" ou ajuste a busca.')
      );
      return;
    }

    const listWrap = el('div', 'studio-discovery-cards');
    const highlightedId = selectedFilterArtistId || activeFichaTalentId;

    for (const { artist: a, meta } of rowsToRender) {
      const card = el('div', `studio-disc-row${a.id === highlightedId && fichaExplicitlyOpen ? ' is-selected' : ''}`);

      // 1. Nome do artista + 2. Categoria
      const colIdentity = el('div', 'studio-disc-col studio-disc-identity');
      const nameBtn = el('button', 'studio-artist-btn', a.name);
      nameBtn.type = 'button';
      nameBtn.addEventListener('click', () => focusArtistFichaAndMap(a.id, fichaPanel));
      const catText = el('span', 'studio-disc-cat', (a.categories || []).join(' · ') || 'Artista');
      const stageText = el('small', 'studio-disc-stage', meta.stageBadge.label);
      stageText.style.color = meta.stageBadge.color;
      colIdentity.append(nameBtn, catText, stageText);

      // 3. Indicador de crescimento (Classificação Seção 6.3 + % + Absoluto)
      const colGrowth = el('div', 'studio-disc-col studio-disc-growth');
      const gBadge = el('span', 'studio-growth-pill', meta.growthClassBadge.label);
      gBadge.style.color = meta.growthClassBadge.color;
      gBadge.style.background = meta.growthClassBadge.bg;
      gBadge.style.borderColor = meta.growthClassBadge.color;
      const gValLine = el('strong', 'studio-disc-growth-val');
      if (meta.totalGrowthPct != null) {
        const pctStr = `${meta.totalGrowthPct > 0 ? '+' : ''}${meta.totalGrowthPct.toFixed(1).replace('.', ',')}%`;
        const absStr = meta.totalGrowthAbs != null ? ` (${signedCompact(meta.totalGrowthAbs)})` : '';
        gValLine.textContent = `${pctStr}${absStr}`;
        gValLine.style.color = (meta.totalGrowthPct || 0) >= 0 ? '#4ade80' : '#f87171';
      } else {
        gValLine.textContent = 'Sem histórico comparável';
        gValLine.style.color = '#94a3b8';
      }
      colGrowth.append(gBadge, gValLine);
      if (meta.growingNetworksCount >= 2) {
        const crossBadge = el(
          'span',
          'studio-cross-media-badge',
          `⚡ Crescimento simultâneo em ${meta.growingNetworksCount} mídias`
        );
        crossBadge.title = `Tração cruzada confirmada em: ${meta.growingNetworks.join(', ')}`;
        colGrowth.append(crossBadge);
      }

      // 4. Plataformas identificadas (respeitando a natureza de cada métrica)
      const colPlatforms = el('div', 'studio-disc-col studio-disc-platforms');
      const platPills = el('div', 'studio-disc-plat-pills');
      for (const net of activeNets) {
        const m = a.media?.[net];
        if (!m || m.value == null) continue;
        const pChip = el('span', 'studio-disc-plat-chip');
        const pIcon = createMediaIconElement(net, 13);
        const pTxt = el(
          'span',
          null,
          `${net}: ${m.formatted || formatCompact(m.value)}${m.growth_pct != null ? ` (${m.growth_pct > 0 ? '+' : ''}${m.growth_pct.toFixed(1).replace('.', ',')}%)` : ''}`
        );
        pChip.append(pIcon, pTxt);
        platPills.append(pChip);
      }
      if (!platPills.children.length) {
        platPills.append(el('small', null, 'Aguardando coleta de plataforma'));
      }
      colPlatforms.append(platPills);

      // 5. Período analisado + 6. Localização + 7. Data da última atualização + 8. Status de confiabilidade
      const colMeta = el('div', 'studio-disc-col studio-disc-meta');
      const lastUpd = meta.latestObservedDate ? formatBrDate(meta.latestObservedDate) : formatBrDate(effEndIso);
      colMeta.append(
        el('small', null, `📅 Período: ${periodStr}`),
        el('small', null, `⌖ Localização: ${defaultLocLabel}`),
        el('small', null, `🕒 Atualizado: ${lastUpd}`),
        (() => {
          const rel = el('small', 'studio-disc-reliability', meta.reliabilityLabel);
          rel.style.color = '#60a5fa';
          return rel;
        })()
      );

      // 9. Acesso à Ficha 360° e ao Mapa de Oportunidades (mesmo componente reutilizado em toda a tela)
      const colActions = el('div', 'studio-disc-col studio-disc-actions');
      colActions.append(createArtistActionButtons(a, false));

      // Menos é mais: Período, Localização, Atualizado e Verificado já aparecem no topo; a linha fica só com o essencial
      card.title = `Período: ${periodStr} · Atualizado: ${lastUpd} · ${meta.reliabilityLabel || ''}`;
      card.append(colIdentity, colGrowth, colPlatforms, colActions);
      listWrap.append(card);
    }
    discoveryListBody.append(listWrap);
  }

  function getMonitoredTierMeta(reachVal) {
    const r = Number(reachVal) || 0;
    if (r > 0 && r <= 50_000) {
      const pct = Math.min(100, Math.max(4, Math.round((r / 50_000) * 100)));
      const rem = Math.max(0, 50_000 - r);
      return {
        tierId: '0_50k',
        order: 1,
        badge: '0 a 50 mil (Novo Talento)',
        color: '#4ade80',
        bg: 'rgba(74,222,128,0.16)',
        progressPct: pct,
        nextStepLabel: rem > 0 ? `${pct}% da faixa · Faltam +${formatCompact(rem)} p/ subir a 50–100 mil` : 'Pronto p/ subir a 50–100 mil'
      };
    }
    if (r > 50_000 && r <= 100_000) {
      const pct = Math.min(100, Math.max(4, Math.round(((r - 50_000) / 50_000) * 100)));
      const rem = Math.max(0, 100_000 - r);
      return {
        tierId: '50k_100k',
        order: 2,
        badge: '50 mil a 100 mil (Em Ascensão)',
        color: '#38bdf8',
        bg: 'rgba(56,189,248,0.16)',
        progressPct: pct,
        nextStepLabel: rem > 0 ? `${pct}% da faixa · Faltam +${formatCompact(rem)} p/ subir a 100–200 mil` : 'Pronto p/ subir a 100–200 mil'
      };
    }
    if (r > 100_000 && r <= 200_000) {
      const pct = Math.min(100, Math.max(4, Math.round(((r - 100_000) / 100_000) * 100)));
      const rem = Math.max(0, 200_000 - r);
      return {
        tierId: '100k_200k',
        order: 3,
        badge: '100 mil a 200 mil (Em Expansão)',
        color: '#e879f9',
        bg: 'rgba(232,121,249,0.16)',
        progressPct: pct,
        nextStepLabel: rem > 0 ? `${pct}% da faixa · Faltam +${formatCompact(rem)} p/ Consolidado (+200 mil)` : 'Pronto p/ Consolidado (+200 mil)'
      };
    }
    if (r > 200_000) {
      const nextMilestone = r < 500_000 ? 500_000 : r < 1_000_000 ? 1_000_000 : r < 5_000_000 ? 5_000_000 : 10_000_000;
      const pct = Math.min(100, Math.max(8, Math.round((r / nextMilestone) * 100)));
      return {
        tierId: '200k_plus',
        order: 4,
        badge: '+200 mil (Consolidado)',
        color: '#a78bfa',
        bg: 'rgba(167,139,250,0.16)',
        progressPct: pct,
        nextStepLabel: `Alcance atual: ${formatCompact(r)} · Próximo marco: ${formatCompact(nextMilestone)}`
      };
    }
    return {
      tierId: '0_50k',
      order: 1,
      badge: '0 a 50 mil (Em Coleta Inicial)',
      color: '#94a3b8',
      bg: 'rgba(148,163,184,0.14)',
      progressPct: 5,
      nextStepLabel: 'Aguardando 1ª métrica para medir progressão na faixa 0–50 mil'
    };
  }

  function getInitials(name = '') {
    const parts = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return 'RT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  async function openArtistEvolutionReportModal(artistObj) {
    if (!artistObj?.id) return;
    const tId = artistObj.id;
    let existingOverlay = document.getElementById('studio-evolution-modal-overlay');
    if (existingOverlay) existingOverlay.remove();

    const overlay = el('div', 'studio-evo-modal-overlay');
    overlay.id = 'studio-evolution-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', `Relatório de evolução de ${artistObj.name || tId}`);

    const dialog = el('div', 'studio-evo-modal-dialog');
    overlay.append(dialog);

    const closeDialog = () => {
      overlay.remove();
      document.removeEventListener('keydown', onEscKey);
    };
    const onEscKey = ev => {
      if (ev.key === 'Escape') closeDialog();
    };
    document.addEventListener('keydown', onEscKey);
    overlay.addEventListener('click', ev => {
      if (ev.target === overlay) closeDialog();
    });

    const head = el('div', 'studio-evo-modal-head');
    const headLeft = el('div', 'studio-evo-head-left');
    const avatarEl = el('span', 'studio-mon-avatar', getInitials(artistObj.name));
    const headTitles = el('div');
    const hTitle = el('h3', null, `${artistObj.name} — Relatório de Evolução`);
    const hSub = el(
      'span',
      'studio-source',
      `Comparativo Inicial vs. Atual · Séries Verificadas nas 5 Plataformas · Histórico de Execução Diária`
    );
    headTitles.append(hTitle, hSub);
    headLeft.append(avatarEl, headTitles);

    const headRight = el('div', 'studio-evo-head-actions');
    const syncNowBtn = el('button', 'secondary-button studio-btn-sm', '⚙ Coletar Agora (5 APIs)');
    syncNowBtn.type = 'button';
    const open360Btn = el('button', 'secondary-button studio-btn-sm', '◉ Abrir Ficha 360°');
    open360Btn.type = 'button';
    open360Btn.addEventListener('click', () => {
      closeDialog();
      focusArtistFichaAndMap(tId, fichaPanel);
    });
    const closeBtn = el('button', 'studio-button studio-btn-sm', '✕ Fechar');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeDialog);
    headRight.append(syncNowBtn, open360Btn, closeBtn);
    head.append(headLeft, headRight);

    const bodyHost = el('div', 'studio-evo-modal-body');
    bodyHost.append(el('p', 'studio-note', 'Carregando séries históricas verificadas e histórico de execução diária...'));
    dialog.append(head, bodyHost);
    document.body.append(overlay);

    let activeChartMode = 'volume'; // 'volume' | 'percent' | 'daily'
    let activeDaysWindow = 7;

    const loadAndRenderReport = async () => {
      try {
        const periodParams = [];
        if (periodStartDate) periodParams.push(`start=${encodeURIComponent(periodStartDate)}`);
        if (periodEndDate) periodParams.push(`end=${encodeURIComponent(periodEndDate)}`);
        const qs = periodParams.length ? `&${periodParams.join('&')}` : '';
        const res = await fetch(`/api/radar/media-stats?talent=${encodeURIComponent(tId)}${qs}`, { cache: 'no-store' });
        if (!res.ok) throw Error(`Status ${res.status}`);
        const stats = await res.json();
        renderReportContent(stats);
      } catch (err) {
        bodyHost.replaceChildren(
          el('p', 'studio-empty', `Não foi possível carregar o relatório de evolução: ${err.message}`)
        );
      }
    };

    syncNowBtn.addEventListener('click', async () => {
      syncNowBtn.disabled = true;
      syncNowBtn.textContent = '⚙ Coletando 5 APIs...';
      try {
        await triggerDataEngineExternalFetch({ talentId: tId });
        await load(false);
        await loadAndRenderReport();
      } finally {
        syncNowBtn.disabled = false;
        syncNowBtn.textContent = '⚙ Coletar Agora (5 APIs)';
      }
    });

    const renderReportContent = stats => {
      bodyHost.replaceChildren();
      const crossArt = crossArtists.find(a => a.id === tId) || artistObj;
      const netSpecs = [
        { net: 'Instagram', key: 'followers', unit: 'seguidores', linkLabel: 'Abrir perfil ↗' },
        { net: 'YouTube', key: 'subscribers', unit: 'inscritos', linkLabel: 'Abrir canal ↗' },
        { net: 'Spotify', key: 'monthly_listeners', unit: 'ouvintes/seguidores', linkLabel: 'Abrir perfil ↗' },
        { net: 'TikTok', key: 'followers', unit: 'seguidores', linkLabel: 'Abrir perfil ↗' },
        { net: 'Deezer', key: 'followers', unit: 'fãs', linkLabel: 'Abrir perfil ↗' }
      ];

      let totalInitial = 0;
      let totalCurrent = 0;
      let networksWithData = 0;
      const platformModels = [];

      for (const sp of netSpecs) {
        const ns = stats[sp.net] || {};
        const crossM = crossArt?.media?.[sp.net] || {};
        const history = Array.isArray(ns.history) ? [...ns.history].sort((a, b) => String(a.date).localeCompare(String(b.date))) : [];
        const primaryObj = ns[sp.key] || {};
        const fallbackSp = sp.net === 'Spotify' && primaryObj.value == null ? ns.followers : null;
        const currentVal = primaryObj.value ?? fallbackSp?.value ?? crossM.value ?? (history.length ? history[history.length - 1].value : null);
        const currentDate =
          primaryObj.observed_on ??
          fallbackSp?.observed_on ??
          crossM.observed_on ??
          (history.length ? history[history.length - 1].date : null);

        const pComp = ns.period_comparison || null;
        const initialVal =
          pComp?.baseline_value ??
          crossM.baseline_value ??
          (history.length >= 2 ? history[0].value : currentVal);
        const initialDate =
          pComp?.baseline_on ??
          crossM.baseline_on ??
          (history.length >= 2 ? history[0].date : currentDate);

        const deltaAbs =
          currentVal != null && initialVal != null ? Number(currentVal) - Number(initialVal) : null;
        const deltaPct =
          deltaAbs != null && Number(initialVal) > 0
            ? Number(((deltaAbs / Number(initialVal)) * 100).toFixed(1))
            : crossM.growth_pct ?? null;

        if (currentVal != null) {
          networksWithData++;
          totalCurrent += Number(currentVal) || 0;
          totalInitial += Number(initialVal ?? currentVal) || 0;
        }

        platformModels.push({
          ...sp,
          hasData: currentVal != null,
          currentVal,
          currentDate,
          initialVal,
          initialDate,
          deltaAbs,
          deltaPct,
          profileUrl: ns.profile_url || crossM.url || null,
          source: primaryObj.source || crossM.source || 'Radar Verificado',
          history
        });
      }

      const totalDeltaAbs = totalCurrent - totalInitial;
      const totalDeltaPct = totalInitial > 0 ? Number(((totalDeltaAbs / totalInitial) * 100).toFixed(1)) : 0;

      // 1. TOP CARDS: RESUMO TOTAL + 5 PLATAFORMAS (inspirado em contato_3.jpg)
      const topCardsGrid = el('div', 'studio-evo-top-cards');

      const summaryCard = el('div', 'studio-evo-plat-card is-summary');
      const sumHead = el('div', 'studio-evo-plat-head');
      sumHead.append(el('span', 'studio-evo-plat-tag', 'RESUMO TOTAL'), el('small', null, `${networksWithData}/5 redes com dados`));
      const sumBig = el('strong', 'studio-evo-plat-big', totalCurrent > 0 ? format(totalCurrent) : 'Sem coleta');
      const sumSub = el('span', 'studio-evo-plat-sub', 'Público atual somado');
      const sumRows = el('div', 'studio-evo-plat-rows');
      const rInit = el('div', 'studio-evo-plat-row');
      rInit.append(el('span', null, 'Público inicial'), el('strong', null, totalInitial > 0 ? format(totalInitial) : '—'));
      const rVar = el('div', 'studio-evo-plat-row');
      const rVarVal = el(
        'strong',
        null,
        totalCurrent > 0 ? `${signed(totalDeltaAbs)} (${totalDeltaPct >= 0 ? '+' : ''}${totalDeltaPct.toFixed(1).replace('.', ',')}%)` : '—'
      );
      rVarVal.style.color = totalDeltaAbs >= 0 ? '#4ade80' : '#f87171';
      rVar.append(el('span', null, 'Variação no período'), rVarVal);
      sumRows.append(rInit, rVar);
      summaryCard.append(sumHead, sumBig, sumSub, sumRows);
      topCardsGrid.append(summaryCard);

      for (const pm of platformModels) {
        const pCard = el('div', `studio-evo-plat-card${pm.hasData ? '' : ' is-empty'}`);
        pCard.style.borderTop = `2.5px solid ${palette[pm.net] || '#a78bfa'}`;
        const pHead = el('div', 'studio-evo-plat-head');
        const pTitleWrap = el('span', 'studio-th-media-wrap');
        pTitleWrap.append(createMediaIconElement(pm.net, 14), el('strong', null, pm.net.toUpperCase()));
        pTitleWrap.style.color = palette[pm.net];

        const pDeltaBadge = el(
          'span',
          'studio-evo-delta-pill',
          pm.hasData && pm.deltaPct != null
            ? `${pm.deltaPct >= 0 ? '+' : ''}${pm.deltaPct.toFixed(1).replace('.', ',')}%`
            : pm.hasData
              ? 'Ativo'
              : 'Pendente'
        );
        if (pm.hasData) {
          pDeltaBadge.style.color = (pm.deltaAbs ?? 0) >= 0 ? '#4ade80' : '#f87171';
          pDeltaBadge.style.borderColor = (pm.deltaAbs ?? 0) >= 0 ? 'rgba(74,222,128,0.4)' : 'rgba(248,113,113,0.4)';
        }
        pHead.append(pTitleWrap, pDeltaBadge);
        pCard.append(pHead);

        if (pm.hasData) {
          const pRows = el('div', 'studio-evo-plat-rows');
          const row1 = el('div', 'studio-evo-plat-row');
          row1.append(
            el('span', null, `Público inicial (${pm.initialDate ? formatBrDate(pm.initialDate) : 'base'})`),
            el('strong', null, pm.initialVal != null ? format(pm.initialVal) : '—')
          );
          const row2 = el('div', 'studio-evo-plat-row');
          row2.append(
            el('span', null, `Público atual (${pm.currentDate ? formatBrDate(pm.currentDate) : 'atual'})`),
            el('strong', 'is-current-val', format(pm.currentVal))
          );
          const row3 = el('div', 'studio-evo-plat-row');
          const dVal = el(
            'strong',
            null,
            pm.deltaAbs != null
              ? `${signed(pm.deltaAbs)} ${pm.unit} (${pm.deltaPct != null ? `${pm.deltaPct >= 0 ? '+' : ''}${pm.deltaPct.toFixed(1).replace('.', ',')}%` : '0%'})`
              : `0 ${pm.unit} (0%)`
          );
          dVal.style.color = (pm.deltaAbs ?? 0) >= 0 ? '#4ade80' : '#f87171';
          row3.append(el('span', null, 'Crescimento'), dVal);
          pRows.append(row1, row2, row3);
          pCard.append(pRows);
        } else {
          pCard.append(
            el('p', 'studio-evo-waiting', 'Aguardando primeira coleta verificada para esta plataforma.')
          );
        }

        const pFoot = el('div', 'studio-evo-plat-foot');
        if (pm.profileUrl) {
          const aLink = el('a', 'studio-evo-profile-link', pm.linkLabel);
          aLink.href = pm.profileUrl;
          aLink.target = '_blank';
          aLink.rel = 'noopener noreferrer';
          pFoot.append(aLink);
        } else {
          pFoot.append(el('small', null, 'Perfil em mapeamento'));
        }
        pCard.append(pFoot);
        topCardsGrid.append(pCard);
      }
      bodyHost.append(topCardsGrid);

      // 2. SEÇÃO VISUAL CENTRAL: BARRAS INICIAL VS. ATUAL + CURVA DE EVOLUÇÃO DAS REDES (como em contato_3.jpg)
      const visualSplit = el('div', 'studio-evo-visual-split');

      // Lado Esquerdo: Comparativo Inicial vs. Atual por Plataforma
      const compareBox = el('div', 'studio-evo-subpanel');
      const cmpHead = el('div', 'studio-evo-subhead');
      cmpHead.append(
        el('strong', null, 'Comparativo Inicial vs. Atual por Plataforma'),
        el('small', null, 'Proporção visual da base inicial e evolução até a coleta mais recente')
      );
      compareBox.append(cmpHead);

      const barsList = el('div', 'studio-evo-init-curr-list');
      const maxValAcross = Math.max(1, ...platformModels.map(p => Math.max(Number(p.currentVal) || 0, Number(p.initialVal) || 0)));

      for (const pm of platformModels) {
        const itemRow = el('div', 'studio-evo-ic-item');
        const itemTop = el('div', 'studio-evo-ic-top');
        const netLbl = el('span', 'studio-th-media-wrap');
        netLbl.append(createMediaIconElement(pm.net, 13), el('strong', null, pm.net));
        netLbl.style.color = palette[pm.net];
        const rightDiff = el(
          'small',
          null,
          pm.hasData
            ? `${formatCompact(pm.initialVal ?? pm.currentVal)} → ${formatCompact(pm.currentVal)} (${pm.deltaPct != null ? `${pm.deltaPct >= 0 ? '+' : ''}${pm.deltaPct.toFixed(1).replace('.', ',')}%` : '0%'})`
            : 'Aguardando primeira coleta'
        );
        if (pm.hasData) rightDiff.style.color = (pm.deltaAbs ?? 0) >= 0 ? '#4ade80' : '#f87171';
        itemTop.append(netLbl, rightDiff);
        itemRow.append(itemTop);

        if (pm.hasData) {
          const initPct = Math.min(100, Math.max(6, Math.round(((Number(pm.initialVal ?? pm.currentVal) || 0) / maxValAcross) * 100)));
          const currPct = Math.min(100, Math.max(6, Math.round(((Number(pm.currentVal) || 0) / maxValAcross) * 100)));

          for (const [bLabel, bVal, bPct, isCurr] of [
            ['Inicial', pm.initialVal ?? pm.currentVal, initPct, false],
            ['Atual', pm.currentVal, currPct, true]
          ]) {
            const bLine = el('div', 'studio-evo-ic-barline');
            const bTag = el('span', 'studio-evo-ic-tag', bLabel);
            const bTrack = el('div', 'studio-evo-ic-track');
            const bFill = el('span', 'studio-evo-ic-fill');
            bFill.style.width = `${bPct}%`;
            bFill.style.background = isCurr ? palette[pm.net] : 'rgba(148, 163, 184, 0.45)';
            bTrack.append(bFill);
            const bNum = el('strong', 'studio-evo-ic-num', format(bVal));
            bLine.append(bTag, bTrack, bNum);
            itemRow.append(bLine);
          }
        }
        barsList.append(itemRow);
      }
      compareBox.append(barsList);

      // Lado Direito: Gráfico Multi-Série com Abas (Evolução das redes | Evolução em % | Evolução diária)
      const chartBox = el('div', 'studio-evo-subpanel');
      const chartHead = el('div', 'studio-evo-subhead');
      const chartTitleLeft = el('div');
      chartTitleLeft.append(
        el('strong', null, 'Curva de Evolução Multi-Plataforma'),
        el('small', null, 'Trajetória auditada das redes ao longo das datas coletadas')
      );
      const modeTabs = el('div', 'studio-evo-mode-tabs');
      for (const [mId, mLabel] of [
        ['volume', 'Evolução das redes'],
        ['percent', 'Evolução em %'],
        ['daily', 'Ganho no período']
      ]) {
        const mBtn = el('button', 'secondary-button studio-btn-sm', mLabel);
        mBtn.type = 'button';
        mBtn.setAttribute('aria-pressed', String(activeChartMode === mId));
        mBtn.addEventListener('click', () => {
          activeChartMode = mId;
          renderReportContent(stats);
        });
        modeTabs.append(mBtn);
      }
      chartHead.append(chartTitleLeft, modeTabs);
      chartBox.append(chartHead);

      const svgWrap = el('div', 'studio-evo-svg-wrap');
      const allDatesSet = new Set();
      for (const pm of platformModels) {
        for (const h of pm.history) if (h.date) allDatesSet.add(h.date);
        if (pm.initialDate) allDatesSet.add(pm.initialDate);
        if (pm.currentDate) allDatesSet.add(pm.currentDate);
      }
      const sortedDates = [...allDatesSet].sort((a, b) => a.localeCompare(b));

      const W = 540;
      const H = 210;
      const padL = 56;
      const padR = 20;
      const padT = 18;
      const padB = 34;
      const nsSvg = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(nsSvg, 'svg');
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.setAttribute('class', 'studio-evo-main-svg');

      const activePlats = platformModels.filter(p => p.hasData);
      const seriesByPlat = activePlats.map(pm => {
        const pts =
          pm.history.length >= 2
            ? pm.history.map(h => ({ date: h.date, value: Number(h.value) || 0 }))
            : [
                { date: pm.initialDate || sortedDates[0] || '2026-10-19', value: Number(pm.initialVal ?? pm.currentVal) || 0 },
                { date: pm.currentDate || sortedDates.at(-1) || '2026-11-18', value: Number(pm.currentVal) || 0 }
              ];
        const base0 = pts[0]?.value || 1;
        return {
          net: pm.net,
          color: palette[pm.net] || '#38bdf8',
          points: pts.map((p, idx) => ({
            date: p.date,
            rawVal: p.value,
            plotVal:
              activeChartMode === 'percent'
                ? Number((((p.value - base0) / Math.max(1, base0)) * 100).toFixed(2))
                : activeChartMode === 'daily'
                  ? idx === 0
                    ? 0
                    : p.value - pts[idx - 1].value
                  : p.value
          }))
        };
      });

      const allPlotVals = seriesByPlat.flatMap(s => s.points.map(p => p.plotVal));
      const minPlot = allPlotVals.length ? Math.min(0, ...allPlotVals) : 0;
      const maxPlot = allPlotVals.length ? Math.max(minPlot + 1, ...allPlotVals) : 100;

      // Linhas horizontais de grade
      for (let g = 0; g <= 3; g++) {
        const gy = padT + ((H - padT - padB) * g) / 3;
        const gVal = maxPlot - ((maxPlot - minPlot) * g) / 3;
        const line = document.createElementNS(nsSvg, 'line');
        line.setAttribute('x1', String(padL));
        line.setAttribute('y1', gy.toFixed(1));
        line.setAttribute('x2', String(W - padR));
        line.setAttribute('y2', gy.toFixed(1));
        line.setAttribute('stroke', 'rgba(148, 163, 184, 0.16)');
        line.setAttribute('stroke-dasharray', '3 3');
        svg.append(line);

        const lbl = document.createElementNS(nsSvg, 'text');
        lbl.setAttribute('x', String(padL - 6));
        lbl.setAttribute('y', (gy + 3).toFixed(1));
        lbl.setAttribute('text-anchor', 'end');
        lbl.setAttribute('fill', '#94a3b8');
        lbl.setAttribute('font-size', '9.5');
        lbl.textContent =
          activeChartMode === 'percent'
            ? `${gVal >= 0 ? '+' : ''}${gVal.toFixed(1)}%`
            : formatCompact(Math.round(gVal));
        svg.append(lbl);
      }

      for (const s of seriesByPlat) {
        const coords = s.points.map((pt, idx) => {
          const dIdx = sortedDates.indexOf(pt.date);
          const xRatio =
            sortedDates.length > 1 && dIdx >= 0
              ? dIdx / (sortedDates.length - 1)
              : idx / Math.max(1, s.points.length - 1);
          const cx = padL + (W - padL - padR) * xRatio;
          const cy = padT + (H - padT - padB) * (1 - (pt.plotVal - minPlot) / Math.max(1, maxPlot - minPlot));
          return { cx, cy, pt };
        });

        if (coords.length >= 2) {
          const path = document.createElementNS(nsSvg, 'path');
          path.setAttribute(
            'd',
            coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.cx.toFixed(1)},${c.cy.toFixed(1)}`).join(' ')
          );
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', s.color);
          path.setAttribute('stroke-width', '2.5');
          path.setAttribute('stroke-linecap', 'round');
          svg.append(path);
        }

        for (const c of coords) {
          const dot = document.createElementNS(nsSvg, 'circle');
          dot.setAttribute('cx', c.cx.toFixed(1));
          dot.setAttribute('cy', c.cy.toFixed(1));
          dot.setAttribute('r', '3.6');
          dot.setAttribute('fill', '#0f0b1a');
          dot.setAttribute('stroke', s.color);
          dot.setAttribute('stroke-width', '2');
          const tEl = document.createElementNS(nsSvg, 'title');
          tEl.textContent = `${s.net} (${formatBrDate(c.pt.date)}): ${format(c.pt.rawVal)}${
            activeChartMode === 'percent' ? ` (${c.pt.plotVal >= 0 ? '+' : ''}${c.pt.plotVal}%)` : ''
          }`;
          dot.append(tEl);
          svg.append(dot);
        }
      }

      // Rótulos de datas no eixo X
      if (sortedDates.length) {
        const step = Math.max(1, Math.ceil(sortedDates.length / 6));
        sortedDates.forEach((dStr, idx) => {
          if (idx !== 0 && idx !== sortedDates.length - 1 && idx % step !== 0) return;
          const xRatio = sortedDates.length > 1 ? idx / (sortedDates.length - 1) : 0.5;
          const tx = padL + (W - padL - padR) * xRatio;
          const tNode = document.createElementNS(nsSvg, 'text');
          tNode.setAttribute('x', tx.toFixed(1));
          tNode.setAttribute('y', String(H - 10));
          tNode.setAttribute('text-anchor', 'middle');
          tNode.setAttribute('fill', '#cbd5e1');
          tNode.setAttribute('font-size', '9.5');
          tNode.textContent = shortDate(dStr);
          svg.append(tNode);
        });
      }

      svgWrap.append(svg);

      const legendRow = el('div', 'studio-evo-legend');
      for (const pm of platformModels) {
        const lItem = el('span', 'studio-evo-legend-item');
        const lDot = el('i');
        lDot.style.background = palette[pm.net];
        lItem.append(
          lDot,
          el('span', null, `${pm.net}: ${pm.hasData ? formatCompact(pm.currentVal) : 'Sem coleta'}`)
        );
        legendRow.append(lItem);
      }
      chartBox.append(svgWrap, legendRow);

      visualSplit.append(compareBox, chartBox);
      bodyHost.append(visualSplit);

      // 3. SEÇÃO INFERIOR: HISTÓRICO DE EXECUÇÃO DIÁRIA & COBERTURA POR PLATAFORMA (como em contato_3.jpg)
      const dailyPanel = el('div', 'studio-evo-daily-panel');
      const dailyHead = el('div', 'studio-evo-subhead');
      const dailyTitleBox = el('div');
      dailyTitleBox.append(
        el('strong', null, 'Histórico de execução diária'),
        el('small', null, 'Acompanhamento de coletas diárias verificadas e cobertura por plataforma no período selecionado')
      );

      const windowControl = el('div', 'studio-evo-window-ctrl');
      windowControl.append(el('small', null, 'Período'));
      const winSel = el('select', 'studio-evo-win-select');
      for (const [wDays, wLbl] of [
        [7, 'Últimos 7 dias'],
        [15, 'Últimos 15 dias'],
        [30, 'Últimos 30 dias'],
        [90, 'Últimos 90 dias']
      ]) {
        const opt = new Option(wLbl, String(wDays));
        if (wDays === activeDaysWindow) opt.selected = true;
        winSel.append(opt);
      }
      winSel.addEventListener('change', () => {
        activeDaysWindow = Number(winSel.value) || 7;
        renderReportContent(stats);
      });
      windowControl.append(winSel);
      dailyHead.append(dailyTitleBox, windowControl);
      dailyPanel.append(dailyHead);

      // Cards de cobertura de coletas diárias por rede (ex: "X de Y datas com coletas reais no período")
      const coverageGrid = el('div', 'studio-evo-coverage-grid');
      for (const pm of platformModels) {
        const covCard = el('div', 'studio-evo-cov-card');
        const covHead = el('div', 'studio-evo-cov-head');
        const covNet = el('span', 'studio-th-media-wrap');
        covNet.append(createMediaIconElement(pm.net, 13), el('strong', null, pm.net.toUpperCase()));
        covNet.style.color = palette[pm.net];
        covHead.append(covNet);

        const uniqueObsDates = new Set(pm.history.map(h => h.date).filter(Boolean));
        if (pm.currentDate) uniqueObsDates.add(pm.currentDate);
        if (pm.initialDate) uniqueObsDates.add(pm.initialDate);
        const countDates = uniqueObsDates.size;

        const covBody = el(
          'p',
          null,
          countDates > 0
            ? `${countDates} data(s) com coleta verificada registrada (janela de ${activeDaysWindow} dias). Última: ${formatBrDate(pm.currentDate)}`
            : `0 de ${activeDaysWindow} datas com coletas reais — aguardando primeira coleta.`
        );
        covCard.append(covHead, covBody);
        coverageGrid.append(covCard);
      }
      dailyPanel.append(coverageGrid);

      // Tabela cronológica de registros auditados por data
      if (sortedDates.length > 0) {
        const dailyTblWrap = el('div', 'studio-table-scroll');
        const dTbl = el('table', 'studio-table studio-evo-daily-table');
        const dThead = el('thead');
        const dTrH = el('tr');
        dTrH.append(el('th', null, 'Data da Coleta'));
        for (const pm of platformModels) {
          const th = el('th');
          const thW = el('span', 'studio-th-media-wrap');
          thW.append(createMediaIconElement(pm.net, 12), el('span', null, pm.net));
          th.append(thW);
          dTrH.append(th);
        }
        dTrH.append(el('th', null, 'Total Consolidado na Data'));
        dThead.append(dTrH);
        dTbl.append(dThead);

        const dTbody = el('tbody');
        const descDates = [...sortedDates].reverse();
        for (const dStr of descDates) {
          const tr = el('tr');
          tr.append(el('td', null, formatBrDate(dStr)));
          let rowSum = 0;
          for (const pm of platformModels) {
            const td = el('td');
            const matchPt =
              pm.history.find(h => h.date === dStr) ||
              (pm.currentDate === dStr && pm.currentVal != null ? { value: pm.currentVal } : null) ||
              (pm.initialDate === dStr && pm.initialVal != null ? { value: pm.initialVal } : null);
            if (matchPt && matchPt.value != null) {
              rowSum += Number(matchPt.value) || 0;
              const st = el('strong', null, format(matchPt.value));
              st.style.color = palette[pm.net];
              td.append(st);
            } else {
              td.textContent = '—';
              td.style.color = '#64748b';
            }
            tr.append(td);
          }
          const tdSum = el('td');
          tdSum.append(el('strong', null, rowSum > 0 ? format(rowSum) : '—'));
          tr.append(tdSum);
          dTbody.append(tr);
        }
        dTbl.append(dTbody);
        dailyTblWrap.append(dTbl);
        dailyPanel.append(dailyTblWrap);
      }

      bodyHost.append(dailyPanel);
    };

    await loadAndRenderReport();
  }

  window.openRadarArtistEvolutionModal = function (talentId) {
    const found = crossArtists.find(a => a.id === talentId);
    if (found) openArtistEvolutionReportModal(found);
    else if (talentId) openArtistEvolutionReportModal({ id: talentId, name: talentId });
  };

  function renderMonitoredView(effStartIso, effEndIso) {
    monitoredBody.replaceChildren();
    const activeNets = getActiveNetworksList();
    const qNorm = normQ(activeSearchQuery);
    const periodStr = `${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)}`;

    const allWithMeta = crossArtists
      .filter(a => {
        if (selectedFilterArtistId && a.id !== selectedFilterArtistId) return false;
        if (qNorm && !artistMatchesSearchQuery(a, qNorm)) return false;
        if (activeCategoryName && !(a.categories || []).some(c => c.toLowerCase() === activeCategoryName.toLowerCase())) return false;
        // Ajuste reunião 04/12: a aba Monitorados mostra SOMENTE quem o usuário marcou em "Monitorar".
        // As faixas (0–50 mil, 50–100 mil…) agrupam apenas esses artistas; a categoria escolhida também filtra.
        return Boolean(a.isMonitored);
      })
      .map(artist => {
        const meta = computeArtistSummaryMetrics(artist);
        const tier = getMonitoredTierMeta(meta.filterReach);
        return { artist, meta, tier };
      });

    const savedWatchlistItems = allWithMeta.filter(x => x.artist.isMonitored);

    // Contabiliza quantos artistas estão na Carteira Salva e em cada degrau (0-50k, 50-100k, 100-200k, +200k)
    const tierCounts = {
      saved_watchlist: savedWatchlistItems.length,
      '0_50k': 0,
      '50k_100k': 0,
      '100k_200k': 0,
      '200k_plus': 0,
      all_tiers: allWithMeta.length
    };
    for (const item of allWithMeta) {
      tierCounts[item.tier.tierId] = (tierCounts[item.tier.tierId] || 0) + 1;
    }
    for (const [id, entry] of monTierBtns.entries()) {
      const cnt = tierCounts[id] || 0;
      entry.countEl.textContent = cnt === 1 ? '1 artista' : `${cnt} artistas`;
      entry.btn.setAttribute('aria-pressed', String(id === activeMonitoredBand));
    }

    const statusOrder = {
      alta_prioridade: 0,
      em_negociacao: 1,
      monitorando: 2,
      observacao: 3,
      contratado: 4
    };

    const filteredByBand = allWithMeta
      .filter(item => {
        if (activeMonitoredBand === 'saved_watchlist') return Boolean(item.artist.isMonitored);
        if (activeMonitoredBand === 'all_tiers') return true;
        return item.tier.tierId === activeMonitoredBand;
      })
      .sort((a, b) => {
        if (activeMonitoredBand === 'saved_watchlist') {
          const sA = statusOrder[a.artist.watchlistMeta?.tracking_status || 'monitorando'] ?? 5;
          const sB = statusOrder[b.artist.watchlistMeta?.tracking_status || 'monitorando'] ?? 5;
          if (sA !== sB) return sA - sB;
        }
        if (activeMonitoredBand === 'all_tiers' && a.tier.order !== b.tier.order) {
          return a.tier.order - b.tier.order;
        }
        return (b.meta.relevantGrowthPct - a.meta.relevantGrowthPct) || (b.meta.filterReach - a.meta.filterReach);
      });

    // Barra de KPIs Executivos da Carteira de Monitoramento (estilo Panorama dos Talentos / contato_3.jpg)
    const growingInFilter = filteredByBand.filter(x => (x.meta.totalGrowthPct ?? 0) > 0).length;
    const highPriorityCount = savedWatchlistItems.filter(
      x => (x.artist.watchlistMeta?.tracking_status || '') === 'alta_prioridade' || (x.artist.watchlistMeta?.tracking_status || '') === 'em_negociacao'
    ).length;
    const multiPlatformCount = filteredByBand.filter(x => x.meta.growingNetworksCount >= 2).length;

    const panoramaKpiBar = el('div', 'studio-mon-panorama-kpis');
    for (const [kLbl, kVal, kSub, kCol] of [
      [
        '★ Carteira Salva pelo Usuário',
        `${savedWatchlistItems.length} talento(s) monitorado(s)`,
        `${highPriorityCount} em Alta Prioridade / Negociação · Sincronizados a cada 60s`,
        '#fbbf24'
      ],
      [
        'Evolução Positiva no Período',
        `${growingInFilter} de ${filteredByBand.length} em ascensão`,
        `Janela comparativa: ${periodStr}`,
        '#4ade80'
      ],
      [
        'Tração Multi-Plataforma',
        `${multiPlatformCount} crescendo em 2+ redes`,
        'Clique em "📊 Evolução" para abrir o relatório diário completo',
        '#38bdf8'
      ]
    ]) {
      const kBox = el('div', 'studio-smart-alert-kpi');
      const sm = el('small', null, kLbl);
      const st = el('strong', null, kVal);
      st.style.color = kCol;
      const sp = el('span', null, kSub);
      kBox.append(sm, st, sp);
      panoramaKpiBar.append(kBox);
    }
    monitoredBody.append(panoramaKpiBar);

    if (!filteredByBand.length) {
      const emptyMsg =
        activeMonitoredBand === 'saved_watchlist'
          ? 'Sua carteira salva não possui artistas para este filtro. Use o seletor "+ Salvar artista do catálogo na carteira..." acima ou clique em "☆ Monitorar" em qualquer artista do Radar.'
          : 'Nenhum artista encontrado nesta faixa de porte com os filtros atuais. Selecione outra faixa acima ou inclua um novo artista.';
      monitoredBody.append(el('p', 'studio-empty', emptyMsg));
      return;
    }

    const buildMonitoredTableForList = rows => {
      const tbl = el('table', 'studio-table studio-mon-watchlist-table');
      const thead = el('thead');
      const trH = el('tr');
      for (const h of [
        '#',
        'Talento & Status Comercial',
        'Plataformas Conectadas (5 Mídias)',
        `Inicial → Atual & Variação (${periodStr})`,
        'Faixa de Porte & Progressão',
        'Coleta & Relatório de Evolução'
      ]) {
        trH.append(el('th', null, h));
      }
      thead.append(trH);
      tbl.append(thead);

      const tbody = el('tbody');
      rows.forEach(({ artist: a, meta, tier }, idx) => {
        const tr = el('tr');
        if (a.isMonitored) tr.classList.add('is-saved-watchlist-row');

        // Coluna 1: #
        const tdRank = el('td', 'studio-mon-rank-cell', String(idx + 1));
        tr.append(tdRank);

        // Coluna 2: Avatar + Nome + Categoria + Seletor de Status Comercial & Nota Rápida
        const tdName = el('td');
        const idWrap = el('div', 'studio-mon-identity-wrap');
        const avatar = el('span', 'studio-mon-avatar', getInitials(a.name));
        const infoCol = el('div', 'studio-mon-identity-info');
        const nameRow = el('div', 'studio-mon-name-row');
        const btn = el('button', 'studio-artist-btn', a.name);
        btn.type = 'button';
        btn.addEventListener('click', () => openArtistEvolutionReportModal(a));
        nameRow.append(btn);
        if (a.isMonitored) {
          const pinBadge = el('span', 'studio-mon-pin-badge', '★ Monitorado');
          nameRow.append(pinBadge);
        }
        const catSm = el('small', null, `${(a.categories || []).join(' · ') || 'Artista'} · ${tier.badge}`);
        catSm.style.display = 'block';
        catSm.style.fontSize = '10px';
        catSm.style.color = '#c4b5fd';

        // Seletor de Status de Acompanhamento persistido no banco
        const trackRow = el('div', 'studio-mon-track-controls');
        const statusSel = el('select', 'studio-mon-status-select');
        const curStatus = a.watchlistMeta?.tracking_status || 'monitorando';
        for (const [stVal, stLbl] of [
          ['alta_prioridade', '🎯 Alta Prioridade'],
          ['monitorando', '👁 Monitorando de Perto'],
          ['em_negociacao', '💬 Em Negociação'],
          ['observacao', '🔎 Em Observação'],
          ['contratado', '✓ Contratado / Realizado']
        ]) {
          const opt = new Option(stLbl, stVal);
          if (stVal === curStatus) opt.selected = true;
          statusSel.append(opt);
        }
        statusSel.addEventListener('change', async () => {
          await toggleArtistWatchlist(a.id, 'update', true, {
            tracking_status: statusSel.value,
            notes: a.watchlistMeta?.notes
          });
        });

        const noteInp = el('input', 'studio-mon-note-input');
        noteInp.type = 'text';
        noteInp.placeholder = 'Adicionar anotação comercial...';
        noteInp.value = a.watchlistMeta?.notes || '';
        noteInp.title = 'Digite uma observação e pressione Enter ou saia do campo para salvar automaticamente';
        const saveNote = async () => {
          const nextNote = noteInp.value.trim();
          if (nextNote === (a.watchlistMeta?.notes || '')) return;
          await toggleArtistWatchlist(a.id, 'update', false, {
            tracking_status: statusSel.value,
            notes: nextNote
          });
        };
        noteInp.addEventListener('change', saveNote);
        noteInp.addEventListener('keydown', ev => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            noteInp.blur();
          }
        });
        trackRow.append(statusSel, noteInp);

        infoCol.append(nameRow, catSm, trackRow);
        idWrap.append(avatar, infoCol);
        tdName.append(idWrap);
        tr.append(tdName);

        // Coluna 3: Plataformas Conectadas (com ícones SVG oficiais, valores e links diretos como em contato_3.jpg)
        const tdPlats = el('td');
        const monPlatsWrap = el('div', 'studio-disc-plat-pills');
        for (const n of ALL_NETWORKS) {
          const m = a.media?.[n];
          const hasVal = m?.value != null;
          if (!hasVal && !m?.url) continue;
          const mp = el(
            m?.url ? 'a' : 'span',
            `studio-disc-plat-chip${hasVal ? ' is-collected' : ' is-pending'}`
          );
          if (m?.url) {
            mp.href = m.url;
            mp.target = '_blank';
            mp.rel = 'noopener noreferrer';
          }
          const gTxt =
            hasVal && m.growth_pct != null
              ? ` (${m.growth_pct > 0 ? '+' : ''}${m.growth_pct.toFixed(1).replace('.', ',')}%)`
              : '';
          mp.append(
            createMediaIconElement(n, 12),
            el('span', null, hasVal ? `${formatCompact(m.value)}${gTxt} ✓` : `${n} (pendente)`)
          );
          monPlatsWrap.append(mp);
        }
        if (!monPlatsWrap.children.length) {
          monPlatsWrap.append(el('small', null, 'Aguardando 1ª coleta'));
        }
        tdPlats.append(monPlatsWrap);
        tr.append(tdPlats);

        // Coluna 4: Inicial → Atual & Variação Consolidada (estilo contato_3.jpg)
        const tdHist = el('td');
        let sumInit = 0;
        let sumCurr = 0;
        let countCompared = 0;
        for (const n of activeNets) {
          const m = a.media?.[n];
          if (m?.value != null) {
            sumCurr += Number(m.value) || 0;
            sumInit += Number(m.baseline_value ?? m.value) || 0;
            countCompared++;
          }
        }
        if (countCompared > 0) {
          const initCurrLine = el(
            'small',
            'studio-mon-init-curr-line',
            `Inicial: ${formatCompact(sumInit)} → Atual: ${formatCompact(sumCurr)}`
          );
          tdHist.append(initCurrLine);
        }
        if (meta.totalGrowthPct != null) {
          const sp = el(
            'strong',
            null,
            `${meta.totalGrowthPct > 0 ? '+' : ''}${meta.totalGrowthPct.toFixed(1).replace('.', ',')}% (${meta.totalGrowthAbs != null ? signedCompact(meta.totalGrowthAbs) : ''})`
          );
          sp.style.color = meta.growthClassBadge.color;
          sp.style.display = 'block';
          const clsSm = el('small', null, `${meta.growthClassBadge.label}${meta.bestGrowthNet ? ` · Líder: ${meta.bestGrowthNet}` : ''}`);
          clsSm.style.color = '#94a3b8';
          clsSm.style.fontSize = '10px';
          tdHist.append(sp, clsSm);
        } else {
          tdHist.append(el('small', null, 'Em coleta de 2ª janela'));
        }
        tr.append(tdHist);

        // Coluna 5: Faixa de Porte & Barra de Progressão
        const tdProg = el('td');
        const progWrap = el('div', 'studio-mon-progress-wrap');
        const progTrack = el('div', 'studio-mon-progress-track');
        const progFill = el('span', 'studio-mon-progress-fill');
        progFill.style.width = `${tier.progressPct}%`;
        progFill.style.background = tier.color;
        progTrack.append(progFill);
        const progTxt = el('small', null, tier.nextStepLabel);
        progWrap.append(progTrack, progTxt);
        tdProg.append(progWrap);
        tr.append(tdProg);

        // Coluna 6: Última Coleta + Botão 📊 Evolução + ◉ 360° + ⌖ Mapa + ★ Salvo
        const tdAct = el('td');
        const lastObs = meta.latestObservedDate ? formatBrDate(meta.latestObservedDate) : 'Atual';
        const colBadge = el('small', 'studio-mon-last-sync', `✓ Coleta: ${lastObs} · Ciclo 60s`);
        tdAct.append(colBadge, createArtistActionButtons(a, true, true));
        tr.append(tdAct);

        tbody.append(tr);
      });
      tbl.append(tbody);
      return tbl;
    };

    if (activeMonitoredBand === 'all_tiers') {
      const groupDefs = [
        { id: '0_50k', title: '🟢 Faixa 1: Artistas Crescendo de 0 a 50 mil Seguidores (Novos Talentos)', color: '#4ade80' },
        { id: '50k_100k', title: '🔵 Faixa 2: Artistas Crescendo de 50 mil a 100 mil Seguidores (Em Ascensão)', color: '#38bdf8' },
        { id: '100k_200k', title: '🟣 Faixa 3: Artistas Crescendo de 100 mil a 200 mil Seguidores (Em Expansão)', color: '#e879f9' },
        { id: '200k_plus', title: '⭐ Faixa 4: Artistas Consolidados Acima de 200 mil Seguidores em Crescimento', color: '#a78bfa' }
      ];
      for (const gd of groupDefs) {
        const groupRows = filteredByBand.filter(x => x.tier.tierId === gd.id);
        if (!groupRows.length) continue;
        const secWrap = el('div', 'studio-mon-tier-section');
        const secHead = el('div', 'studio-mon-tier-sec-head');
        secHead.style.borderLeft = `3.5px solid ${gd.color}`;
        secHead.append(
          el('strong', null, `${gd.title} — ${groupRows.length} artista(s)`),
          el('small', null, 'Ordenados por maior velocidade de crescimento % no período')
        );
        secWrap.append(secHead, buildMonitoredTableForList(groupRows));
        monitoredBody.append(secWrap);
      }
    } else {
      monitoredBody.append(buildMonitoredTableForList(filteredByBand));
    }
  }

  function updateMoreFiltersSummary() {
    const porteLabels = {
      '100k_200k': 'Porte 100–200 mil',
      '200k_500k': 'Porte 200–500 mil',
      '500k_1m': 'Porte 500 mil–1 mi',
      '1m_plus': 'Porte +1 mi',
      custom: 'Porte personalizado'
    };
    const porteTxt =
      selectedRangePresets.size === 0
        ? 'Todos os portes'
        : selectedRangePresets.size === 1
          ? porteLabels[[...selectedRangePresets][0]] || '1 faixa de porte'
          : `${selectedRangePresets.size} faixas de porte`;
    const ordTxt = sortSelect.selectedOptions?.[0]?.textContent || 'Maior crescimento %';
    const locTxt = geoUfSelect.value || geoRegionSelect.value || 'Brasil';
    const cmpVal = comparePicker.value;
    const cmpTxt = cmpVal
      ? ` · vs. ${(comparePicker.selectedOptions?.[0]?.textContent || '').replace(/^★\s*/, '').replace(/\s*\([^)]*\)$/, '')}`
      : '';
    moreSummarySpan.textContent = `(${porteTxt} · ${ordTxt} · ${locTxt}${cmpTxt})`;
  }

  function render() {
    const activeNets = getActiveNetworksList();
    const allSelected = selectedNetworks.size === 0 || selectedNetworks.size === ALL_NETWORKS.length;
    allMediasChip.classList.toggle('is-checked', allSelected);
    allMediasChip.setAttribute('aria-pressed', String(allSelected));

    for (const [netName, entry] of mediaCheckboxes.entries()) {
      const checked = selectedNetworks.has(netName);
      entry.chk.checked = checked;
      entry.lbl.classList.toggle('is-checked', checked);
      entry.lbl.setAttribute('aria-pressed', String(checked));
    }
    for (const [id, entry] of rangeQuickCheckboxes.entries()) {
      const checked = selectedRangePresets.has(id);
      entry.chk.checked = checked;
      entry.lbl.classList.toggle('is-checked', checked);
      entry.lbl.setAttribute('aria-pressed', String(checked));
    }
    customRangeInlineRow.classList.toggle('is-open', selectedRangePresets.has('custom'));

    for (const nb of chartNetBtns) {
      const isAct = (!nb.dataset.netTab && activeNets.length === ALL_NETWORKS.length) || (activeNets.length === 1 && nb.dataset.netTab === activeNets[0]);
      nb.setAttribute('aria-pressed', String(isAct));
      nb.style.borderColor = isAct ? '#a78bfa' : '';
      nb.style.color = isAct ? '#f3f1f8' : '';
    }

    const filteredList = getFilteredAndSortedArtists();
    if (typeof window !== 'undefined') {
      const studioFilteredItems = filteredList.map(x => x.artist);
      const presetsArr = [...selectedRangePresets].sort();
      const sig = `${activeCategoryId}|${presetsArr.join(',')}|${activeNets.join(',')}|${goalPicker.value || ''}|${selectedFilterArtistId || ''}|${activeSearchQuery || ''}|${studioFilteredItems.map(a => a.id).join(',')}`;
      window.__radarStudioFiltered = {
        items: studioFilteredItems,
        ids: new Set(studioFilteredItems.map(a => a.id)),
        meta: {
          categoryId: activeCategoryId || '',
          categoryName: activeCategoryName || '',
          rangePresets: presetsArr,
          activeNets: [...activeNets],
          goal: goalPicker.value || '',
          selectedArtistId: selectedFilterArtistId || '',
          searchQuery: activeSearchQuery || '',
          total: studioFilteredItems.length
        }
      };
      if (window.__radarStudioFilterSig !== sig) {
        window.__radarStudioFilterSig = sig;
        window.dispatchEvent(new CustomEvent('radar:studio-filters-changed', { detail: window.__radarStudioFiltered }));
      }
    }
    const limitN = Math.max(1, Number(limitSelect.value) || 5);
    const rowsToRender = filteredList.slice(0, limitN);
    const topLabelTxt = limitN >= 100000 ? `Todos (${rowsToRender.length})` : `Top ${limitN} (${rowsToRender.length} de ${filteredList.length})`;

    // Atualiza o seletor "Comparar 2º Artista" com os artistas que atendem aos filtros ativos acima
    const prevComp = comparePicker.value;
    comparePicker.replaceChildren();
    comparePicker.append(new Option('Sem 2º artista', ''));
    for (const { artist: a, meta } of filteredList) {
      const gInfo = meta.relevantGrowthPct > -999 ? ` (${meta.relevantGrowthPct > 0 ? '+' : ''}${meta.relevantGrowthPct.toFixed(1).replace('.', ',')}%)` : '';
      comparePicker.append(new Option(`★ ${a.name}${gInfo}`, a.id));
    }
    if (prevComp && [...comparePicker.options].some(o => o.value === prevComp)) {
      comparePicker.value = prevComp;
    }

    updateMoreFiltersSummary();
    lastRenderedRows = rowsToRender;
    renderAdvancedCommandMetrics(filteredList);
    renderAdvancedVisualChart(rowsToRender);
    renderMediaComparisonPanel(rowsToRender);

    const effStartIso = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    const effPeriodLabel = `${formatBrDate(effStartIso)} até ${formatBrDate(effEndIso)}`;

    // Renderiza a Lista Objetiva de Descoberta (Seção 7) e a Visão de Artistas Monitorados (Seção 4.2)
    discListTitle.textContent = `Artistas Encontrados (${rowsToRender.length} de ${filteredList.length}) — Priorizados por Oportunidade de Crescimento`;
    discListSub.textContent = `Período analisado: ${effPeriodLabel} · Clique em "Ficha 360°" para inspecionar métricas por plataforma e potencial de prospecção.`;
    renderDiscoveryList(rowsToRender, effStartIso, effEndIso);
    renderMonitoredView(effStartIso, effEndIso);
    window.radarStudioUpdateExecKpis();

    // Cards do topo (Monitorados, Perfis, Coletas, Qualidade) só aparecem depois que o usuário aplica algum filtro
    const userHasFilters = Boolean(
      activeCategoryId ||
      selectedRangePresets.size ||
      (selectedNetworks.size > 0 && selectedNetworks.size < ALL_NETWORKS.length) ||
      activeSearchQuery ||
      selectedFilterArtistId ||
      (goalPicker.value && goalPicker.value !== 'all') ||
      geoRegionSelect.value ||
      geoUfSelect.value
    );
    document.body.classList.toggle('radar-filters-active', userHasFilters);
    mountResultCards();

    // Controla visibilidade das seções conforme a Área Ativa (Seção 4) e o Modo Simples / Avançado (Seção 11)
    const isAdvancedMode = document.body.dataset.radarMode === 'advanced';
    fichaPanel.hidden = !fichaExplicitlyOpen;
    fichaModal.hidden = !fichaExplicitlyOpen;

    const geoSection =
      document.getElementById('radar-map-opportunities-section') ||
      document.querySelector('main .geo-grid');

    if (activeDiscoveryView === 'monitored') {
      discoveryListPanel.hidden = true;
      monitoredPanel.hidden = false;
      content.hidden = !isAdvancedMode;
      if (geoSection) geoSection.hidden = !isAdvancedMode;
    } else if (activeDiscoveryView === 'rankings') {
      discoveryListPanel.hidden = true;
      monitoredPanel.hidden = true;
      content.hidden = false;
      if (geoSection) geoSection.hidden = !isAdvancedMode;
    } else if (activeDiscoveryView === 'map') {
      discoveryListPanel.hidden = true;
      monitoredPanel.hidden = true;
      content.hidden = !isAdvancedMode;
      if (geoSection) geoSection.hidden = false;
    } else {
      // 'discover' — ajuste reunião 04/12: somente filtros (em cima) e lista de artistas (embaixo). "Mais nada nessa tela."
      // 05/12: a lista só aparece depois do Buscar
      discoveryListPanel.hidden = !searchSubmitted;
      monitoredPanel.hidden = true;
      content.hidden = true;
      if (geoSection) geoSection.hidden = true;
    }
    advCommandBar.hidden = !isAdvancedMode || activeDiscoveryView === 'discover';
    const isDiscoverBeforeSearch = activeDiscoveryView === 'discover' && !searchSubmitted;
    searchPrompt.style.display = isDiscoverBeforeSearch ? '' : 'none';
    activeFilterBanner.style.display = isDiscoverBeforeSearch ? 'none' : '';
    // Aviso de status do mapa acompanha a visibilidade do Mapa
    const mapStatusMsg = document.getElementById('message');
    if (mapStatusMsg) mapStatusMsg.style.display = geoSection && geoSection.hidden ? 'none' : '';

    // Barra de Status com Chips Removíveis (clique no × para tirar) e Contador de Talentos
    const removableTags = [];
    if (selectedFilterArtistId) {
      const selArt = crossArtists.find(a => a.id === selectedFilterArtistId);
      removableTags.push({
        label: selArt ? selArt.name : selectedFilterArtistId,
        onRemove: () => {
          selectedFilterArtistId = '';
          activeSearchQuery = '';
          artistPicker.value = '';
          const quickInp = document.getElementById('artist-quick-search');
          if (quickInp) quickInp.value = '';
          const mainTalentSel = document.querySelector('#filters select[name="talent"]');
          if (mainTalentSel) mainTalentSel.value = '';
          render();
          loadFicha360();
        }
      });
    } else if (activeSearchQuery) {
      removableTags.push({
        label: `Busca: "${activeSearchQuery}"`,
        onRemove: () => {
          activeSearchQuery = '';
          selectedFilterArtistId = '';
          artistPicker.value = '';
          const quickInp = document.getElementById('artist-quick-search');
          if (quickInp) quickInp.value = '';
          render();
          loadFicha360();
        }
      });
    }

    if (activeCategoryId) {
      removableTags.push({
        label: `Categoria: ${activeCategoryName || activeCategoryId}`,
        onRemove: () => {
          if (typeof window.setRadarCategoryFilter === 'function') {
            window.setRadarCategoryFilter('', '');
          } else {
            activeCategoryId = '';
            activeCategoryName = '';
            categorySelect.value = '';
            load(true);
          }
        }
      });
    }

    if (periodStartDate || periodEndDate) {
      const pLbl = `${formatBrDate(periodStartDate || availableCollectionDates[0])} → ${formatBrDate(periodEndDate || availableCollectionDates.at(-1))}`;
      removableTags.push({
        label: `Período: ${pLbl}`,
        onRemove: () => {
          periodStartDate = '';
          periodEndDate = '';
          periodSelect.value = '30';
          updateDateTriggerLabel();
          load(false);
        }
      });
    }

    if (geoRegionSelect.value) {
      removableTags.push({
        label: `Região: ${geoRegionSelect.value}`,
        onRemove: () => {
          geoRegionSelect.value = '';
          geoRegionSelect.dispatchEvent(new Event('change'));
        }
      });
    }

    if (geoUfSelect.value) {
      removableTags.push({
        label: `UF: ${geoUfSelect.value}`,
        onRemove: () => {
          geoUfSelect.value = '';
          geoUfSelect.dispatchEvent(new Event('change'));
        }
      });
    }

    // Mídias ativas como chips removíveis — só quando o usuário escolheu um subconjunto (todas = sem filtro)
    for (const netName of activeNets.length < ALL_NETWORKS.length ? activeNets : []) {
      removableTags.push({
        label: netName,
        mediaNet: netName,
        dotColor: MEDIA_BRAND_COLORS[netName],
        onRemove: () => {
          selectedNetworks.delete(netName);
          if (selectedNetworks.size === 0) {
            for (const n of ALL_NETWORKS) selectedNetworks.add(n);
          }
          network.value = selectedNetworks.size === 1 ? [...selectedNetworks][0] : '';
          render();
        }
      });
    }

    // Faixas de Porte ativas como chips removíveis
    for (const cfg of rangeCheckConfigs) {
      if (!selectedRangePresets.has(cfg.id)) continue;
      let rangeTagLabel = cfg.label;
      if (cfg.id === 'custom') {
        const minS = (quickCustomMinInp.value || minFollowersInp.value) ? formatCompact(Number(quickCustomMinInp.value || minFollowersInp.value)) : '0';
        const maxS = (quickCustomMaxInp.value || maxFollowersInp.value) ? formatCompact(Number(quickCustomMaxInp.value || maxFollowersInp.value)) : 'Sem limite';
        rangeTagLabel = `Personalizado (${minS}–${maxS})`;
      }
      removableTags.push({
        label: rangeTagLabel,
        onRemove: () => {
          selectedRangePresets.delete(cfg.id);
          syncRangeControlsFromCheckboxes();
          render();
        }
      });
    }

    activeTagsBox.replaceChildren();
    if (!removableTags.length) {
      activeTagsBox.append(el('span', 'studio-tags-empty', 'Nenhum filtro ativo. Mostrando todos os talentos.'));
    } else {
      for (const item of removableTags) {
        const tagEl = el('span', 'studio-tag');
        if (item.mediaNet) {
          tagEl.append(createMediaIconElement(item.mediaNet, 12));
        } else if (item.dotColor) {
          const d = el('span', 'studio-tag-dot');
          d.style.background = item.dotColor;
          tagEl.append(d);
        }
        tagEl.append(document.createTextNode(item.label));
        const rmBtn = el('button', null, '×');
        rmBtn.type = 'button';
        rmBtn.setAttribute('aria-label', `Remover ${item.label}`);
        rmBtn.title = `Remover filtro: ${item.label}`;
        rmBtn.addEventListener('click', item.onRemove);
        tagEl.append(rmBtn);
        activeTagsBox.append(tagEl);
      }
    }

    {
      const baseTotal = crossArtists.length;
      const outCount = Math.max(0, baseTotal - filteredList.length);
      const mk = (num, txt, cls) => {
        const s = el('span', `studio-sum-item ${cls}`);
        s.append(el('strong', null, Number(num).toLocaleString('pt-BR')), el('span', null, ` ${txt}`));
        return s;
      };
      foundCountSpan.replaceChildren(
        mk(filteredList.length, filteredList.length === 1 ? 'atende aos filtros' : 'atendem aos filtros', 'is-match'),
        mk(outCount, 'fora do filtro', 'is-out'),
        mk(baseTotal, 'na base', 'is-base')
      );
      foundCountSpan.title = 'Atendem aos filtros = perfis que se enquadram no recorte atual (categoria, plataformas e faixa de seguidores pela maior rede selecionada).';
    }

    chart.replaceChildren();
    tableWrap.replaceChildren();

    ttTitle.textContent = `Visão Completa dos Artistas — ${topLabelTxt} · Período: ${effPeriodLabel}`;
    ttSub.textContent = `Fotografia real verificada na Data Início (${formatBrDate(effStartIso)}) vs. Data Final (${formatBrDate(effEndIso)}) + Variação no período · Clique no artista para abrir Ficha 360°`;
    chartH3.textContent = 'Panorama visual';

    // 1. Renderiza o Ranking Visual (Barras) respeitando o Top selecionado (Top 5, Top 10, Top 20, Top 50)
    const barCandidates = rowsToRender.filter(({ meta }) => meta.relevantReach > 0).slice(0, limitN);
    if (!barCandidates.length) {
      chart.append(
        el('p', 'studio-empty', 'Nenhum talento com métrica coletada nesta combinação de filtros. Ajuste a faixa de seguidores ou a mídia.')
      );
    } else {
      const maxBar = Math.max(1, ...barCandidates.map(x => x.meta.relevantReach));
      chartInfo.textContent = network.value
        ? `Alcance no ${network.value} · clique na barra para abrir a Ficha 360°.`
        : 'Alcance consolidado · clique na barra para abrir a Ficha 360°.';

      const highlightedId = selectedFilterArtistId || activeFichaTalentId;
      for (const { artist: a, meta } of barCandidates) {
        const row = el('div', 'studio-barrow');
        row.dataset.artistId = a.id;
        if (a.id === highlightedId) {
          row.style.background = 'rgba(168, 85, 247, 0.16)';
          row.style.borderRadius = '8px';
          row.style.padding = '4px 6px';
        }
        const label = el('div', 'studio-bar-label');
        const netObj = network.value ? a.media?.[network.value] : null;
        const gVal = network.value ? netObj?.growth : meta.totalGrowthAbs;
        const gPct = network.value ? netObj?.growth_pct : meta.totalGrowthPct;
        const gStr = gVal != null ? ` (${signedCompact(gVal)}${gPct != null ? ` / ${gPct > 0 ? '+' : ''}${gPct.toFixed(1).replace('.', ',')}%` : ''})` : '';

        const titleRow = el('div');
        titleRow.style.display = 'flex';
        titleRow.style.alignItems = 'center';
        titleRow.style.gap = '6px';
        titleRow.append(el('strong', null, a.name));
        if (netObj?.url) {
          const extLink = el('a', null, '↗');
          extLink.href = netObj.url;
          extLink.target = '_blank';
          extLink.rel = 'noopener noreferrer';
          extLink.title = `Abrir perfil oficial de ${a.name} no ${network.value}`;
          extLink.style.color = '#00f0ff';
          extLink.style.fontSize = '11px';
          extLink.addEventListener('click', e => e.stopPropagation());
          titleRow.append(extLink);
        }
        const subSpan = el('span', null, `${(a.categories || [])[0] || 'Talento'}${gStr}`);
        if (gVal > 0) subSpan.style.color = '#4ade80';
        else if (gVal < 0) subSpan.style.color = '#f87171';
        label.append(titleRow, subSpan);

        const track = el('div', 'studio-track');
        const fill = el('span', 'studio-fill');
        fill.style.width = Math.max(4, (meta.relevantReach / maxBar) * 100) + '%';
        if (network.value && palette[network.value]) {
          fill.style.background = `linear-gradient(90deg, #6d28d9, ${palette[network.value]})`;
        }
        track.append(fill);

        const rightCol = el('div', 'studio-bar-right');
        // Botões Salvar/360°/Mapa ficam só no Ranking acima (sem repetir); a barra abre a Ficha 360°
        rightCol.append(el('b', 'studio-amount', formatCompact(meta.relevantReach)));

        row.append(label, track, rightCol);
        row.style.cursor = 'pointer';
        row.addEventListener('click', () => {
          focusArtistFichaAndMap(a.id, fichaPanel);
        });
        chart.append(row);
      }
    }

    // 2. Renderiza o Quadro Consolidado Multi-Mídia (100% largura)
    if (rowsToRender.length) {
      const t = el('table', 'studio-table'),
        head = el('thead'),
        tr = el('tr');
      const netColTitles = {
        Instagram: 'Instagram (Seguidores + Variação)',
        Spotify: 'Spotify (Ouvintes + Variação)',
        Deezer: 'Deezer (Fãs + Variação)',
        YouTube: 'YouTube (Inscritos + Variação)',
        TikTok: 'TikTok (Seguidores + Variação)'
      };
      tr.append(el('th', null, 'Artista & Estágio'));
      for (const net of activeNets) {
        const thNet = el('th');
        const thWrap = el('span', 'studio-th-media-wrap');
        thWrap.append(createMediaIconElement(net, 13), el('span', null, netColTitles[net] || net));
        thNet.append(thWrap);
        tr.append(thNet);
      }
      tr.append(
        el('th', null, isMediaSubsetActive() ? `Soma (${activeNets.join(' + ')}) & Crescimento` : 'Soma Consolidada & Crescimento'),
        el('th', null, 'Ficha & Mapa')
      );
      head.append(tr);
      t.append(head);
      const body = el('tbody');

      const highlightedId = selectedFilterArtistId || activeFichaTalentId;
      for (const { artist: a, meta } of rowsToRender) {
        const trRow = el('tr');
        trRow.dataset.artistId = a.id;
        if (a.id === highlightedId) {
          trRow.style.background = 'rgba(168, 85, 247, 0.16)';
        }

        const tdName = el('td');
        tdName.append(createArtistIdentityCellContent(a, meta));
        trRow.append(tdName);

        for (const net of activeNets) {
          const td = el('td');
          const m = a.media?.[net];
          if (m?.value != null) {
            const topLine = el('div');
            topLine.style.display = 'flex';
            topLine.style.alignItems = 'baseline';
            topLine.style.gap = '6px';
            topLine.style.flexWrap = 'wrap';

            const valB = el('strong', null, m.formatted || format(m.value));
            valB.style.color = palette[net] || '#fafafa';
            topLine.append(valB);

            if (m.growth != null) {
              const gSpan = el(
                'span',
                null,
                `${signedCompact(m.growth)}${m.growth_pct != null ? ` (${m.growth_pct > 0 ? '+' : ''}${m.growth_pct.toFixed(1).replace('.', ',')}%)` : ''}`
              );
              gSpan.style.fontSize = '10.5px';
              gSpan.style.fontWeight = '700';
              gSpan.style.color = m.growth >= 0 ? '#4ade80' : '#f87171';
              topLine.append(gSpan);
            }
            td.append(topLine);

            const subLine = el('div');
            subLine.style.display = 'flex';
            subLine.style.flexWrap = 'wrap';
            subLine.style.gap = '6px';
            subLine.style.alignItems = 'center';
            if (m.baseline_on && m.observed_on) {
              const baseValTxt = m.baseline_formatted || (m.baseline_value != null ? formatCompact(m.baseline_value) : '');
              const currValTxt = m.formatted || formatCompact(m.value);
              const dtSmall = el(
                'small',
                null,
                baseValTxt
                  ? `📅 ${formatBrDate(m.baseline_on)} (${baseValTxt}) → ${formatBrDate(m.observed_on)} (${currValTxt})`
                  : `📅 ${formatBrDate(m.baseline_on)} → ${formatBrDate(m.observed_on)}`
              );
              dtSmall.style.fontSize = '9.5px';
              dtSmall.style.color = '#cbd5e1';
              subLine.append(dtSmall);
            } else if (m.observed_on) {
              const dtSmall = el('small', null, `📅 Coleta: ${formatBrDate(m.observed_on)}`);
              dtSmall.style.fontSize = '9.5px';
              dtSmall.style.color = '#94a3b8';
              subLine.append(dtSmall);
            }
            if (m.url) {
              const l = el('a', null, 'Perfil ↗');
              l.href = m.url;
              l.target = '_blank';
              l.rel = 'noopener noreferrer';
              l.style.fontSize = '9.5px';
              subLine.append(l);
            }
            if (subLine.children.length) td.append(subLine);
          } else {
            const emptySpan = el('span', null, m?.url ? 'Aguardando coleta' : '—');
            emptySpan.style.color = '#71717a';
            emptySpan.style.fontSize = '10.5px';
            td.append(emptySpan);
          }
          trRow.append(td);
        }

        const tdSum = el('td');
        if (meta.totalReach > 0) {
          const sumTop = el('div');
          sumTop.style.display = 'flex';
          sumTop.style.alignItems = 'baseline';
          sumTop.style.gap = '6px';
          sumTop.style.flexWrap = 'wrap';
          const sumB = el('strong', null, formatCompact(meta.totalReach));
          sumB.style.color = '#ffffff';
          sumTop.append(sumB);
          if (meta.totalGrowthAbs != null) {
            const gTotal = el(
              'span',
              null,
              `${signedCompact(meta.totalGrowthAbs)}${meta.totalGrowthPct != null ? ` (${meta.totalGrowthPct > 0 ? '+' : ''}${meta.totalGrowthPct.toFixed(1).replace('.', ',')}%)` : ''}`
            );
            gTotal.style.color = meta.totalGrowthAbs >= 0 ? '#4ade80' : '#f87171';
            gTotal.style.fontWeight = '700';
            gTotal.style.fontSize = '10.5px';
            sumTop.append(gTotal);
          }
          tdSum.append(sumTop);
        } else {
          tdSum.textContent = '—';
          tdSum.style.color = '#71717a';
        }
        trRow.append(tdSum);

        const tdAct = el('td');
        tdAct.append(createArtistActionButtons(a, true));
        trRow.append(tdAct);

        body.append(trRow);
      }
      t.append(body);
      tableWrap.append(t);
    } else {
      tableWrap.append(el('p', 'studio-empty', 'Nenhum talento encontrado para os filtros selecionados.'));
    }

    if (SHOW_SMART_ALERTS) renderEmergingTable(rowsToRender, limitN);

    status.textContent = `Recorte ativo: ${topLabelTxt} · Período consultado no banco: ${effPeriodLabel}${activeCategoryName ? ` · Categoria: ${activeCategoryName}` : ''}. Dados reais auditados por data de coleta.`;
  }

  function resetAllStudioFilters() {
    selectedFilterArtistId = '';
    activeSearchQuery = '';
    artistPicker.value = '';
    goalPicker.value = 'all';
    periodSelect.value = '30';
    geoRegionSelect.value = '';
    geoUfSelect.value = '';
    selectedNetworks.clear();
    for (const n of ALL_NETWORKS) selectedNetworks.add(n);
    network.value = '';
    periodStartDate = '';
    periodEndDate = '';
    updateDateTriggerLabel();
    selectedRangePresets.clear();
    quickCustomMinInp.value = '';
    quickCustomMaxInp.value = '';
    syncRangeControlsFromCheckboxes();
    sortSelect.value = 'growth_pct';
    limitSelect.value = '20';
    const quickInp = document.getElementById('artist-quick-search');
    if (quickInp) quickInp.value = '';
    const mainTalentSel = document.querySelector('#filters select[name="talent"]');
    if (mainTalentSel) mainTalentSel.value = '';
    const mainReg = document.querySelector('#filters select[name="region"]');
    if (mainReg && mainReg.value) {
      mainReg.value = '';
      mainReg.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const mainUf = document.querySelector('#filters select[name="uf"]');
    if (mainUf && mainUf.value) {
      mainUf.value = '';
      mainUf.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (activeCategoryId && typeof window.setRadarCategoryFilter === 'function') {
      window.setRadarCategoryFilter('', '');
    } else {
      activeCategoryId = '';
      activeCategoryName = '';
      categorySelect.value = '';
      load(false);
    }
  }

  function mergeCrossAndCurrent(crossItems, currentItems) {
    const allowedIds = new Set(crossItems.map(a => a.id));
    const byKey = new Map();
    for (const c of currentItems) {
      if (!c?.talent_id || !c?.network || !allowedIds.has(c.talent_id)) continue;
      byKey.set(`${c.talent_id}|${c.network}`, c);
    }
    for (const artist of crossItems) {
      for (const net of ['Instagram', 'Spotify', 'Deezer', 'YouTube', 'TikTok']) {
        const m = artist.media?.[net];
        if (!m || m.value == null) continue;
        const k = `${artist.id}|${net}`;
        const existing = byKey.get(k);
        const obsIso = m.observed_on ? `${m.observed_on}T12:00:00.000Z` : new Date().toISOString();
        const metricEntry = {
          value: m.value,
          observed_at: obsIso,
          evidence_url: m.url || '',
          change_30d: m.growth != null ? { absolute: m.growth, percent: m.growth_pct } : null,
          observations: m.baseline_on ? 2 : 1
        };
        if (existing) {
          if (!existing.metrics) existing.metrics = {};
          if (!existing.metrics[m.metric]) existing.metrics[m.metric] = metricEntry;
        } else {
          byKey.set(k, {
            talent_id: artist.id,
            name: artist.name,
            network: net,
            url: m.url || `https://${net.toLowerCase()}.com`,
            source: m.source || 'Radar Verificado',
            metrics: { [m.metric]: metricEntry }
          });
        }
      }
    }
    return [...byKey.values()];
  }

  async function load(forceFirstOfCategory = false) {
    const id = ++loadingId;
    status.textContent = 'Consultando dados verificados do Radar...';
    refresh.disabled = true;
    try {
      const q = document.getElementById('artist-quick-search')?.value?.trim() || '';
      const catSelect = document.querySelector('#filters select[name="category"]');
      activeCategoryId = catSelect?.value || activeCategoryId || '';
      const cp = new URLSearchParams({ limit: '300' });
      if (activeCategoryId) cp.set('category', activeCategoryId);
      if (periodStartDate) cp.set('start', periodStartDate);
      if (periodEndDate) cp.set('end', periodEndDate);
      const crossPath = '/api/radar/cross-summary?' + cp;
      const fetchCrossShared = () => {
        const nowMs = Date.now();
        const cache = window.__radarCrossSummaryCache;
        if (cache && cache.path === crossPath && nowMs - cache.ts < 4000 && cache.promise) {
          return cache.promise.then(d => ({ ok: true, json: async () => structuredClone(d) }));
        }
        const p = fetch(crossPath, { cache: 'no-store' }).then(async r => {
          if (!r.ok) throw Error(`API ${r.status}`);
          return r.json();
        });
        window.__radarCrossSummaryCache = { path: crossPath, ts: nowMs, promise: p };
        p.catch(() => {
          if (window.__radarCrossSummaryCache?.promise === p) window.__radarCrossSummaryCache = null;
        });
        return p.then(d => ({ ok: true, json: async () => structuredClone(d) }));
      };
      const [response, crossRes, wlRes] = await Promise.all([
        fetch('/api/current-media', { cache: 'no-store' }).catch(() => null),
        fetchCrossShared().catch(err => ({ ok: false, status: err.message })),
        fetch('/api/radar/watchlist', { cache: 'no-store' }).catch(() => null)
      ]);
      if (!crossRes || !crossRes.ok) throw Error(`API ${crossRes?.status || 503}`);
      const crossData = await crossRes.json();
      const currentData = response && response.ok ? await response.json().catch(() => ({ items: [] })) : { items: [] };
      const wlData = wlRes && wlRes.ok ? await wlRes.json().catch(() => ({ items: [] })) : { items: [] };
      if (id !== loadingId) return;

      if (Array.isArray(crossData?.period?.availableDates) && crossData.period.availableDates.length) {
        availableCollectionDates = crossData.period.availableDates;
      }
      updateDateTriggerLabel();

      const userWatchlistById = new Map((Array.isArray(wlData?.items) ? wlData.items : []).map(w => [w.id, w.watchlistMeta || null]));
      crossArtists = (Array.isArray(crossData?.items) ? crossData.items : []).map(a => {
        const meta = userWatchlistById.get(a.id) || null;
        return {
          ...a,
          isMonitored: Boolean(meta?.pinned),
          watchlistMeta: meta
        };
      });
      if (typeof window !== 'undefined' && crossArtists.length) {
        window.__radarCrossItems = crossArtists;
        window.dispatchEvent(new CustomEvent('radar:cross-items-ready'));
      }
      catalogTalents = crossArtists.map(t => ({ id: t.id, name: t.name }));
      const rawCurrent = Array.isArray(currentData.items)
        ? currentData.items.filter(x => x && typeof x.name === 'string' && typeof x.network === 'string')
        : [];
      items = mergeCrossAndCurrent(crossArtists, rawCurrent);

      populateArtistPickers(q, forceFirstOfCategory);
      populateWatchlistQuickSelect();
      render();
      loadFicha360();
    } catch (e) {
      if (id === loadingId) {
        items = [];
        render();
        status.textContent = 'Não foi possível consultar a API: ' + e.message;
      }
    } finally {
      if (id === loadingId) refresh.disabled = false;
    }
  }

  window.addEventListener('radar:category-change', e => {
    activeCategoryId = e.detail?.categoryId || '';
    // Sem categoria escolhida o nome fica vazio (antes ficava "Todas as categorias" e zerava a aba Monitorados)
    activeCategoryName = activeCategoryId ? e.detail?.categoryName || '' : '';
    categorySelect.value = activeCategoryId;
    load(true);
  });

  categorySelect.addEventListener('change', () => {
    const nextCat = categorySelect.value;
    const catName = categorySelect.selectedOptions?.[0]?.textContent || '';
    if (typeof window.setRadarCategoryFilter === 'function') {
      window.setRadarCategoryFilter(nextCat, nextCat ? catName : '');
    } else {
      activeCategoryId = nextCat;
      activeCategoryName = nextCat ? catName : '';
      load(true);
    }
  });

  followerRange.addEventListener('change', () => {
    applyRangePresetToInputs(followerRange.value);
    const filteredNow = getFilteredAndSortedArtists();
    if (!selectedFilterArtistId && filteredNow.length && !filteredNow.some(x => x.artist.id === activeFichaTalentId)) {
      activeFichaTalentId = filteredNow[0].artist.id;
      loadFicha360();
    }
    render();
  });
  minFollowersInp.addEventListener('input', () => {
    quickCustomMinInp.value = minFollowersInp.value;
    selectedRangePresets.clear();
    selectedRangePresets.add('custom');
    followerRange.value = 'custom';
    render();
  });
  maxFollowersInp.addEventListener('input', () => {
    quickCustomMaxInp.value = maxFollowersInp.value;
    selectedRangePresets.clear();
    selectedRangePresets.add('custom');
    followerRange.value = 'custom';
    render();
  });
  sortSelect.addEventListener('change', render);
  limitSelect.addEventListener('change', render);

  artistPicker.addEventListener('change', () => {
    selectedFilterArtistId = artistPicker.value || '';
    const found = crossArtists.find(a => a.id === selectedFilterArtistId);
    activeSearchQuery = found ? found.name : '';
    if (selectedFilterArtistId) {
      activeFichaTalentId = selectedFilterArtistId;
    } else {
      const filteredNow = getFilteredAndSortedArtists();
      if (filteredNow[0]) activeFichaTalentId = filteredNow[0].artist.id;
    }
    const quickInp = document.getElementById('artist-quick-search');
    if (quickInp) quickInp.value = found ? found.name : '';
    const mainTalentSel = document.querySelector('#filters select[name="talent"]');
    if (mainTalentSel) {
      if (selectedFilterArtistId && ![...mainTalentSel.options].some(o => o.value === selectedFilterArtistId) && found) {
        mainTalentSel.add(new Option(found.name, found.id));
      }
      mainTalentSel.value = selectedFilterArtistId;
      mainTalentSel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    render();
    loadFicha360();
  });

  async function triggerDataEngineExternalFetch({ query = '', talentId = '' } = {}) {
    try {
      if (query && query.trim().length >= 2) {
        status.textContent = `⚙ Motor de Dados consultando APIs externas (YouTube, Spotify, Deezer, Instagram, TikTok) para "${query.trim()}"...`;
        const res = await fetch('/api/discovery/global-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Radar-Action': 'discovery' },
          body: JSON.stringify({ query: query.trim(), includeMusicBrainzLive: false, autoApprove: true })
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.autoPublished?.radarId) {
            selectedFilterArtistId = data.autoPublished.radarId;
            activeFichaTalentId = data.autoPublished.radarId;
          }
          return true;
        }
      } else {
        status.textContent = '⚙ Motor de Dados sincronizando indicadores nas APIs externas (YouTube, Spotify, Deezer, Instagram, TikTok)...';
        await fetch('/api/discovery/auto-pipeline', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Radar-Action': 'discovery' },
          body: JSON.stringify({
            limit: talentId ? 1 : 4,
            talentId: talentId || '',
            category: activeCategoryName || '',
            force: true
          })
        });
        return true;
      }
    } catch {}
    return false;
  }

  comparePicker.addEventListener('change', () => {
    updateMoreFiltersSummary();
    loadFicha360();
  });
  clearFiltersBtn.addEventListener('click', resetAllStudioFilters);
  clearFiltersBtn.addEventListener('click', () => {
    setSearchSubmitted(false);
    render();
  });
  refresh.addEventListener('click', async () => {
    refresh.disabled = true;
    refresh.textContent = '⚙ Coletando APIs...';
    await triggerDataEngineExternalFetch({
      query: !selectedFilterArtistId && activeSearchQuery ? activeSearchQuery : '',
      talentId: selectedFilterArtistId || ''
    });
    await load(false);
    refresh.textContent = 'Atualizado ✓';
    setTimeout(() => {
      refresh.textContent = '↻ Atualizar';
    }, 1200);
  });

  window.addEventListener('radar:quick-artist-search', async ev => {
    activeSearchQuery = ev?.detail?.query?.trim() || '';
    selectedFilterArtistId = ev?.detail?.talentId || '';
    if (!activeSearchQuery && !selectedFilterArtistId) {
      artistPicker.value = '';
      await load(false);
      return;
    }
    await load(false);
    const matchesNow = getFilteredAndSortedArtists();
    const firstMatch = matchesNow[0]?.artist;
    const missingAnyApi =
      !firstMatch ||
      !firstMatch.media?.Deezer?.value ||
      !firstMatch.media?.YouTube?.value;
    if (activeSearchQuery.length >= 2 && (!matchesNow.length || missingAnyApi)) {
      const pulled = await triggerDataEngineExternalFetch({ query: activeSearchQuery });
      if (pulled) await load(false);
    }
  });

  const handleQuickSearchInput = () => {
    const q = document.getElementById('artist-quick-search')?.value?.trim() || '';
    activeSearchQuery = q;
    selectedFilterArtistId = '';
    if (!q) {
      artistPicker.value = '';
      const mainTalentSel = document.querySelector('#filters select[name="talent"]');
      if (mainTalentSel && mainTalentSel.value) {
        mainTalentSel.value = '';
      }
      const filteredNow = getFilteredAndSortedArtists();
      if (filteredNow[0]) activeFichaTalentId = filteredNow[0].artist.id;
      render();
      loadFicha360();
      return;
    }
    const filteredNow = getFilteredAndSortedArtists();
    if (filteredNow.length === 1) {
      artistPicker.value = filteredNow[0].artist.id;
    } else {
      artistPicker.value = '';
    }
    render();
    if (filteredNow[0] && filteredNow[0].artist.id !== activeFichaTalentId) {
      activeFichaTalentId = filteredNow[0].artist.id;
      loadFicha360();
    }
  };
  document.getElementById('artist-quick-search')?.addEventListener('input', handleQuickSearchInput);
  document.getElementById('artist-quick-search')?.addEventListener('search', handleQuickSearchInput);

  async function syncUserWatchlistOverlay() {
    try {
      const r = await fetch('/api/radar/watchlist', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      const map = new Map((Array.isArray(d?.items) ? d.items : []).map(w => [w.id, w.watchlistMeta || null]));
      for (const a of crossArtists) {
        const meta = map.get(a.id) || null;
        a.isMonitored = Boolean(meta?.pinned);
        a.watchlistMeta = meta;
      }
      populateWatchlistQuickSelect();
      render();
      loadFicha360();
    } catch {}
  }

  window.focusRadarArtistById = talentId => {
    if (!talentId) return;
    const found = crossArtists.find(a => a.id === talentId);
    if (!found) return;
    activeFichaTalentId = found.id;
    if (artistPicker) artistPicker.value = found.id;
    const qInp = document.getElementById('artist-quick-search');
    if (qInp) qInp.value = found.name;
    render();
    loadFicha360();
    document.getElementById('radar-intelligence-studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  window.addEventListener('radar:auth-updated', syncUserWatchlistOverlay);
  window.addEventListener('radar:workspace-watchlist-changed', syncUserWatchlistOverlay);

  window.addEventListener('radar:socket-event', ev => {
    const t = ev?.detail?.topic || '';
    if (
      t === 'discovery.updated' ||
      t === 'operations.sync_completed' ||
      t === 'engine.auto_sync_config_updated' ||
      t === 'watchlist.updated'
    ) {
      load(false);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') load(false);
  });
  // Atualização automática sincronizada a cada 60 segundos com o ciclo do Motor de Dados
  setInterval(() => {
    if (document.visibilityState === 'visible') load(false);
  }, 60000);
  load(false);
})();
