'use strict';
/* RADAR — Painel Integrado da Visão Geral (Fluxo Unificado em 1 Única Tela):
   1. Barra de Filtros Operacionais (Artista, Categoria, Mídia, Faixa de Seguidores/Porte, Mín/Máx, Ordenação e Limite)
   2. Quadro Consolidado Multi-Mídia (Instagram, Spotify, YouTube, TikTok + Soma Consolidada + Variação ao lado) & Ranking Visual
   3. Ficha 360° do Artista Selecionado (4 Cards Lado a Lado com Curva de Evolução Histórica e Links Oficiais)
   4. Talentos em Crescimento / Aceleração (Foco em 100k–500k / até 2,5M e líderes de crescimento, sincronizado com Ficha 360° e Mapa)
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
  // BLOCO 1: CABEÇALHO & BARRA DE FILTROS DIRETOS (COM FAIXA DE SEGUIDORES)
  // =========================================================================
  const header = el('header', 'studio-header');
  header.id = 'studio-filters-bar';
  const heading = el('div');
  const activeFilterBanner = el('div', 'studio-active-filter');
  activeFilterBanner.hidden = true;
  heading.append(
    el('span', 'studio-eyebrow', 'VISÃO GERAL UNIFICADA · FILTROS POR PORTE, QUADRO MULTI-MÍDIA, FICHA 360° E TALENTOS EM CRESCIMENTO'),
    el('h2', null, 'Panorama de Talentos — 4 Mídias, Crescimento & Ficha 360°'),
    el(
      'p',
      null,
      'Filtre por categoria, mídia e faixa de seguidores (ex.: 100 mil a 500 mil para descobrir quem está crescendo), acompanhe o ganho ou perda de seguidores ao lado de cada rede e clique em qualquer artista para atualizar a Ficha 360° e o Mapa Geográfico.'
    ),
    activeFilterBanner
  );
  header.append(heading);

  const filterGrid = el('div', 'studio-filter-grid');
  filterGrid.style.display = 'grid';
  filterGrid.style.gridTemplateColumns = 'repeat(auto-fit, minmax(min(100%, 185px), 1fr))';
  filterGrid.style.gap = '10px';
  filterGrid.style.marginTop = '12px';
  filterGrid.style.padding = '12px';
  filterGrid.style.borderRadius = '12px';
  filterGrid.style.background = 'rgba(17, 11, 31, 0.85)';
  filterGrid.style.border = '1px solid rgba(168, 85, 247, 0.35)';

  const makeFilterBox = (labelTxt, controlEl) => {
    const lbl = el('label', 'filter-card');
    lbl.style.display = 'flex';
    lbl.style.flexDirection = 'column';
    lbl.style.gap = '4px';
    lbl.style.padding = '7px 10px';
    lbl.style.height = 'auto';
    const sp = el('span', 'filter-label', labelTxt);
    sp.style.fontSize = '10.5px';
    sp.style.color = '#d8b4fe';
    sp.style.fontWeight = '700';
    sp.style.textTransform = 'uppercase';
    lbl.append(sp, controlEl);
    return lbl;
  };

  // 1. Filtro de Artista (Sincronizado com toda a página)
  const artistPicker = el('select');
  artistPicker.id = 'studio-artist-picker';
  artistPicker.setAttribute('aria-label', 'Selecionar artista');

  // 2. Filtro de Categoria
  const categorySelect = el('select');
  categorySelect.id = 'studio-category-picker';
  categorySelect.setAttribute('aria-label', 'Filtrar por categoria');
  categorySelect.append(new Option('Todas as 8 categorias', ''));

  // 3. Filtro de Mídia
  const network = el('select');
  network.id = 'studio-network-picker';
  network.setAttribute('aria-label', 'Filtrar por mídia');
  for (const [val, txt] of [
    ['', 'Todas as 4 mídias (Consolidado)'],
    ['Instagram', 'Instagram (Seguidores)'],
    ['Spotify', 'Spotify (Ouvintes mensais)'],
    ['YouTube', 'YouTube (Inscritos)'],
    ['TikTok', 'TikTok (Seguidores)']
  ]) {
    network.append(new Option(txt, val));
  }

  // 4. Filtro de Faixa de Quantidade de Seguidores / Alcance
  const followerRange = el('select');
  followerRange.id = 'studio-follower-range';
  followerRange.setAttribute('aria-label', 'Faixa de quantidade de seguidores');
  for (const [val, txt] of [
    ['all', 'Todas as faixas de seguidores'],
    ['100k_500k', '100 mil a 500 mil (Emergentes / Expansão)'],
    ['300k_500k', '300 mil a 500 mil'],
    ['500k_1m', '500 mil a 1 milhão'],
    ['1m_2_5m', '1 milhão a 2,5 milhões'],
    ['above_2m', 'Acima de 2 milhões (Consolidados)'],
    ['custom', 'Personalizado (Mínimo / Máximo ao lado)']
  ]) {
    followerRange.append(new Option(txt, val));
  }

  // 5. Campos Mínimo e Máximo personalizados
  const minMaxWrap = el('div');
  minMaxWrap.style.display = 'grid';
  minMaxWrap.style.gridTemplateColumns = '1fr 1fr';
  minMaxWrap.style.gap = '6px';
  const minFollowersInp = el('input');
  minFollowersInp.type = 'number';
  minFollowersInp.min = '0';
  minFollowersInp.step = '50000';
  minFollowersInp.placeholder = 'Mín (ex: 100000)';
  minFollowersInp.setAttribute('aria-label', 'Mínimo de seguidores');
  const maxFollowersInp = el('input');
  maxFollowersInp.type = 'number';
  maxFollowersInp.min = '0';
  maxFollowersInp.step = '50000';
  maxFollowersInp.placeholder = 'Máx (ex: 500000)';
  maxFollowersInp.setAttribute('aria-label', 'Máximo de seguidores');
  minMaxWrap.append(minFollowersInp, maxFollowersInp);

  // 6. Ordenação
  const sortSelect = el('select');
  sortSelect.id = 'studio-sort-picker';
  sortSelect.setAttribute('aria-label', 'Ordenar artistas por');
  for (const [val, txt] of [
    ['total_reach', 'Maior Alcance Consolidado (Soma)'],
    ['growth_pct', 'Maior Crescimento Percentual (%)'],
    ['growth_abs', 'Maior Ganho de Seguidores (+Absoluto)'],
    ['media_reach', 'Maior Alcance na Mídia Selecionada']
  ]) {
    sortSelect.append(new Option(txt, val));
  }

  // 7. Quantidade exibida + Comparar 2º artista
  const limitSelect = el('select');
  limitSelect.id = 'studio-limit-picker';
  limitSelect.setAttribute('aria-label', 'Quantidade de artistas exibidos');
  for (const [val, txt] of [
    ['20', 'Exibir Top 20'],
    ['50', 'Exibir Top 50'],
    ['300', 'Exibir Todos do Recorte']
  ]) {
    limitSelect.append(new Option(txt, val));
  }
  limitSelect.value = '50';

  const comparePicker = el('select');
  comparePicker.id = 'studio-compare-picker';
  comparePicker.setAttribute('aria-label', 'Comparar com 2º artista na Ficha 360°');

  const actionsWrap = el('div');
  actionsWrap.style.display = 'flex';
  actionsWrap.style.gap = '6px';
  actionsWrap.style.alignItems = 'center';
  const clearFiltersBtn = el('button', 'secondary-button', '↺ Limpar Filtros');
  clearFiltersBtn.type = 'button';
  clearFiltersBtn.style.flex = '1';
  clearFiltersBtn.style.height = '32px';
  const refresh = el('button', 'studio-button', '↻ Atualizar');
  refresh.type = 'button';
  refresh.style.height = '32px';
  actionsWrap.append(clearFiltersBtn, refresh);

  filterGrid.append(
    makeFilterBox('1. Artista (Filtra Tela & Mapa)', artistPicker),
    makeFilterBox('2. Categoria Artística', categorySelect),
    makeFilterBox('3. Mídia Analisada', network),
    makeFilterBox('4. Faixa de Seguidores / Porte', followerRange),
    makeFilterBox('5. Seguidores (Mín / Máx)', minMaxWrap),
    makeFilterBox('6. Ordenar Ranking Por', sortSelect),
    makeFilterBox('7. Quantidade Exibida', limitSelect),
    makeFilterBox('8. Comparar 2º Artista (360°)', comparePicker),
    makeFilterBox('Ações Rápidas', actionsWrap)
  );
  header.append(filterGrid);

  // Atalhos rápidos de Faixa de Seguidores (Pills clicáveis de 1 clique)
  const rangeQuickBar = el('div');
  rangeQuickBar.style.display = 'flex';
  rangeQuickBar.style.flexWrap = 'wrap';
  rangeQuickBar.style.gap = '6px';
  rangeQuickBar.style.marginTop = '10px';
  rangeQuickBar.style.alignItems = 'center';
  const rangeLabel = el('small', null, 'Filtro rápido por porte:');
  rangeLabel.style.color = '#c4b5fd';
  rangeLabel.style.fontWeight = '700';
  rangeQuickBar.append(rangeLabel);

  const rangeQuickButtons = [];
  for (const [rVal, rText] of [
    ['all', 'Todos os portes'],
    ['100k_500k', '🌱 100 mil a 500 mil (Emergentes)'],
    ['300k_500k', '📈 300 mil a 500 mil'],
    ['500k_1m', '⚡ 500 mil a 1 milhão'],
    ['1m_2_5m', '🚀 1M a 2,5 milhões'],
    ['above_2m', '⭐ Acima de 2 milhões']
  ]) {
    const b = el('button', 'secondary-button', rText);
    b.type = 'button';
    b.dataset.rangePreset = rVal;
    b.style.height = '26px';
    b.style.padding = '0 10px';
    b.style.fontSize = '11px';
    b.addEventListener('click', () => {
      followerRange.value = rVal;
      applyRangePresetToInputs(rVal);
      render();
    });
    rangeQuickButtons.push(b);
    rangeQuickBar.append(b);
  }
  header.append(rangeQuickBar);

  // =========================================================================
  // BLOCO 2: QUADRO CONSOLIDADO MULTI-MÍDIA & RANKING VISUAL
  // =========================================================================
  const content = el('div', 'studio-content');
  content.id = 'studio-compare-content';

  const tableCard = el('article', 'studio-panel studio-table-panel');
  const tt = el('div', 'studio-panel-title');
  tt.style.display = 'flex';
  tt.style.justifyContent = 'space-between';
  tt.style.alignItems = 'center';
  tt.style.flexWrap = 'wrap';
  tt.style.gap = '8px';
  const ttTitle = el('h3', null, 'Quadro Consolidado Multi-Mídia (Instagram · Spotify · YouTube · TikTok + Soma & Crescimento)');
  const ttSub = el('span', 'studio-source', 'Quantidade atual + ganho/perda no período ao lado · Clique no artista para carregar Ficha 360° e Mapa');
  tt.append(ttTitle, ttSub);
  const tableWrap = el('div', 'studio-table-scroll');
  tableCard.append(tt, tableWrap);

  const chartCard = el('article', 'studio-panel studio-chart');
  const chartTitle = el('div', 'studio-panel-title');
  chartTitle.style.display = 'flex';
  chartTitle.style.justifyContent = 'space-between';
  chartTitle.style.alignItems = 'center';
  chartTitle.style.flexWrap = 'wrap';
  chartTitle.style.gap = '6px';
  const chartH3 = el('h3', null, 'Ranking Visual por Alcance & Crescimento');

  const chartNetTabs = el('div');
  chartNetTabs.style.display = 'flex';
  chartNetTabs.style.gap = '4px';
  chartNetTabs.style.flexWrap = 'wrap';
  const chartNetBtns = [];
  for (const [nVal, nLabel] of [
    ['', 'Consolidado'],
    ['Instagram', 'Instagram'],
    ['Spotify', 'Spotify'],
    ['YouTube', 'YouTube'],
    ['TikTok', 'TikTok']
  ]) {
    const nb = el('button', 'secondary-button', nLabel);
    nb.type = 'button';
    nb.dataset.netTab = nVal;
    nb.style.height = '24px';
    nb.style.padding = '0 8px';
    nb.style.fontSize = '10.5px';
    nb.addEventListener('click', () => {
      network.value = nVal;
      render();
    });
    chartNetBtns.push(nb);
    chartNetTabs.append(nb);
  }
  chartTitle.append(chartH3, chartNetTabs);
  const chartInfo = el('p', 'studio-note', 'Clique em qualquer barra para abrir a Ficha 360° e focar o artista no Mapa Geográfico.');
  const chart = el('div', 'studio-bars');
  chart.setAttribute('role', 'region');
  chart.setAttribute('aria-label', 'Gráfico de comparação por artista');
  chartCard.append(chartTitle, chartInfo, chart);

  content.append(tableCard, chartCard);

  // =========================================================================
  // BLOCO 3: FICHA 360° OFICIAL DO ARTISTA SELECIONADO (4 CARDS + GRÁFICO)
  // =========================================================================
  const fichaPanel = el('article', 'studio-panel studio-ficha-360');
  fichaPanel.id = 'studio-ficha-360';
  const fichaHead = el('div', 'studio-panel-title');
  const fichaHeadLeft = el('div');
  fichaHeadLeft.append(
    el('span', 'studio-eyebrow', 'FICHA 360° DO ARTISTA SELECIONADO · 4 MÍDIAS LADO A LADO COM EVOLUÇÃO HISTÓRICA'),
    el('h3', null, 'Instagram · Spotify · YouTube · TikTok (Indicadores & Curva de Crescimento)')
  );
  const fichaHeadRight = el('div', 'studio-ficha-actions');
  fichaHeadRight.style.display = 'flex';
  fichaHeadRight.style.gap = '8px';
  fichaHeadRight.style.flexWrap = 'wrap';
  const scrollToMapBtn = el('button', 'secondary-button', '⌖ Ver Audiência deste Artista no Mapa ↓');
  scrollToMapBtn.type = 'button';
  scrollToMapBtn.addEventListener('click', () => {
    document.getElementById('geography')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  fichaHeadRight.append(scrollToMapBtn);
  fichaHead.append(fichaHeadLeft, fichaHeadRight);
  const fichaBody = el('div', 'studio-ficha-body');
  const compareHost = el('div', 'studio-compare-host');
  compareHost.hidden = true;
  fichaPanel.append(fichaHead, fichaBody, compareHost);

  // =========================================================================
  // BLOCO 4: TALENTOS EM CRESCIMENTO / ACELERAÇÃO (INTEGRADO NA VISÃO GERAL)
  // =========================================================================
  const emergingPanel = el('article', 'studio-panel');
  emergingPanel.id = 'studio-emerging-panel';
  emergingPanel.style.marginTop = '14px';
  const emergingHead = el('div', 'studio-panel-title');
  emergingHead.style.display = 'flex';
  emergingHead.style.justifyContent = 'space-between';
  emergingHead.style.alignItems = 'center';
  emergingHead.style.flexWrap = 'wrap';
  emergingHead.style.gap = '8px';
  const emergingTitleBox = el('div');
  emergingTitleBox.append(
    el('span', 'studio-eyebrow', 'DESCOBERTA DE OPORTUNIDADES · TALENTOS EM EXPANSÃO E ALTO CRESCIMENTO NAS 4 MÍDIAS'),
    el('h3', null, '📈 Talentos em Crescimento & Aceleração (Clique no artista para abrir Ficha 360° e Mapa)')
  );
  const emergingTabs = el('div');
  emergingTabs.style.display = 'flex';
  emergingTabs.style.gap = '6px';
  emergingTabs.style.flexWrap = 'wrap';
  let activeEmergingBand = 'all_growing';
  const emergingTabBtns = [];
  for (const [bId, bText] of [
    ['all_growing', '🔥 Todos em Crescimento'],
    ['100k_500k', '🌱 Emergentes (100 mil a 500 mil)'],
    ['500k_2_5m', '⚡ Em Expansão (500 mil a 2,5M)'],
    ['above_2_5m', '⭐ Consolidados (+2,5M)']
  ]) {
    const eb = el('button', 'secondary-button', bText);
    eb.type = 'button';
    eb.dataset.emBand = bId;
    eb.style.height = '26px';
    eb.style.padding = '0 10px';
    eb.style.fontSize = '11px';
    eb.addEventListener('click', () => {
      activeEmergingBand = bId;
      renderEmergingTable();
    });
    emergingTabBtns.push(eb);
    emergingTabs.append(eb);
  }
  emergingHead.append(emergingTitleBox, emergingTabs);
  const emergingBody = el('div', 'studio-table-scroll');
  emergingPanel.append(emergingHead, emergingBody);

  const status = el('p', 'studio-status', 'Base Nacional Sincronizada.');
  status.setAttribute('role', 'status');

  // Ordem limpa na Visão Geral: 1. Filtros -> 2. Quadro Multi-Mídia & Ranking -> 3. Ficha 360° -> 4. Talentos em Crescimento -> (5. Mapa logo abaixo)
  section.append(header, content, fichaPanel, emergingPanel, status);
  const subbar = overview.querySelector('.subbar');
  if (subbar) subbar.after(section);
  else overview.append(section);

  const displayNames = {
    followers: 'Seguidores',
    subscribers: 'Inscritos',
    monthly_listeners: 'Ouvintes mensais',
    posts: 'Publicações',
    views: 'Visualizações',
    video_count: 'Vídeos',
    likes: 'Curtidas',
    streams: 'Streams'
  };
  const palette = { Instagram: '#f472b6', Spotify: '#4ade80', YouTube: '#38bdf8', TikTok: '#facc15' };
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
    activeCategoryId = '',
    activeCategoryName = '',
    filterTableToSelectedArtist = false,
    loadingId = 0,
    fichaReqId = 0,
    activeTalentId = '';

  const normQ = s =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim();

  function applyRangePresetToInputs(preset) {
    if (preset === '100k_500k') {
      minFollowersInp.value = '100000';
      maxFollowersInp.value = '500000';
    } else if (preset === '300k_500k') {
      minFollowersInp.value = '300000';
      maxFollowersInp.value = '500000';
    } else if (preset === '500k_1m') {
      minFollowersInp.value = '500000';
      maxFollowersInp.value = '1000000';
    } else if (preset === '1m_2_5m') {
      minFollowersInp.value = '1000000';
      maxFollowersInp.value = '2500000';
    } else if (preset === 'above_2m') {
      minFollowersInp.value = '2000000';
      maxFollowersInp.value = '';
    } else if (preset === 'all') {
      minFollowersInp.value = '';
      maxFollowersInp.value = '';
    }
  }

  function computeArtistSummaryMetrics(artist, selectedNet = '') {
    const nets = ['Instagram', 'Spotify', 'YouTube', 'TikTok'];
    let totalReach = 0;
    let totalGrowthAbs = 0;
    let totalBaseline = 0;
    let hasAnyGrowth = false;
    let bestGrowthPct = null;
    let bestGrowthNet = '';
    let bestGrowthAbs = null;
    let earliestBaselineDate = '';
    let latestObservedDate = '';

    for (const net of nets) {
      const m = artist.media?.[net];
      if (!m || m.value == null) continue;
      totalReach += Number(m.value) || 0;
      if (m.observed_on && (!latestObservedDate || m.observed_on > latestObservedDate)) {
        latestObservedDate = m.observed_on;
      }
      if (m.baseline_on && (!earliestBaselineDate || m.baseline_on < earliestBaselineDate)) {
        earliestBaselineDate = m.baseline_on;
      }
      if (m.growth != null && Number.isFinite(Number(m.growth))) {
        hasAnyGrowth = true;
        const g = Number(m.growth);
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
    const netObj = selectedNet ? artist.media?.[selectedNet] : null;
    const relevantReach = selectedNet ? Number(netObj?.value || 0) : Math.max(totalReach, Number(artist.maxNumericValue || 0));
    const maxSingleReach = Math.max(
      0,
      ...nets.map(n => Number(artist.media?.[n]?.value || 0))
    );
    const filterReach = selectedNet ? Number(netObj?.value || 0) : maxSingleReach;
    const relevantGrowthPct = selectedNet
      ? (netObj?.growth_pct != null ? Number(netObj.growth_pct) : -9999)
      : (totalGrowthPct != null ? totalGrowthPct : -9999);
    const relevantGrowthAbs = selectedNet
      ? (netObj?.growth != null ? Number(netObj.growth) : -999999999)
      : (hasAnyGrowth ? totalGrowthAbs : -999999999);

    // Classificação clara de estágio / porte conforme pedido pela Naila
    let stageBadge = { label: '⏳ Catálogo', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' };
    if (maxSingleReach > 0) {
      if (maxSingleReach >= 100_000 && maxSingleReach <= 500_000 && (bestGrowthPct || 0) >= 8) {
        stageBadge = { label: '⚡ Em aceleração (100k–500k)', color: '#4ade80', bg: 'rgba(34,197,94,0.18)' };
      } else if (maxSingleReach >= 50_000 && maxSingleReach <= 600_000) {
        stageBadge = { label: '🌱 Emergente (100k–500k)', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)' };
      } else if ((bestGrowthPct || 0) >= 12 || (totalGrowthPct || 0) >= 8) {
        stageBadge = { label: '📈 Alto crescimento', color: '#4ade80', bg: 'rgba(34,197,94,0.18)' };
      } else if (maxSingleReach <= 2_500_000) {
        stageBadge = { label: '🚀 Em expansão (500k–2,5M)', color: '#e879f9', bg: 'rgba(217,70,239,0.16)' };
      } else {
        stageBadge = { label: '⭐ Consolidado (+2,5M)', color: '#facc15', bg: 'rgba(250,204,21,0.14)' };
      }
    }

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
      stageBadge
    };
  }

  function syncArtistAcrossWholePage(talentId, scrollTarget = null) {
    if (!talentId) return;
    activeTalentId = talentId;
    if ([...artistPicker.options].some(o => o.value === talentId)) {
      artistPicker.value = talentId;
    }
    const found = crossArtists.find(a => a.id === talentId);
    const mainTalentSel = document.querySelector('#filters select[name="talent"]');
    if (mainTalentSel) {
      if (![...mainTalentSel.options].some(o => o.value === talentId) && found) {
        mainTalentSel.add(new Option(found.name, found.id));
      }
      mainTalentSel.value = talentId;
      mainTalentSel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const mapArtistSel = document.getElementById('map-direct-artist');
    if (mapArtistSel && [...mapArtistSel.options].some(o => o.value === talentId)) {
      mapArtistSel.value = talentId;
    }
    loadFicha360();
    if (scrollTarget) {
      scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function populateArtistPickers(searchQuery = '', forceFirstOfCategory = false) {
    // Sincroniza o seletor de categorias com #filters select[name="category"]
    const mainCatSel = document.querySelector('#filters select[name="category"]');
    if (mainCatSel && mainCatSel.options.length > 1 && categorySelect.options.length <= 1) {
      categorySelect.replaceChildren(new Option('Todas as 8 categorias', ''));
      for (const opt of mainCatSel.options) {
        if (opt.value) categorySelect.append(new Option(opt.textContent, opt.value));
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
    const prevA = forceFirstOfCategory ? '' : artistPicker.value || activeTalentId;
    const prevC = comparePicker.value;
    artistPicker.replaceChildren();
    artistPicker.append(new Option('Todos os artistas (Visão Geral)', ''));
    comparePicker.replaceChildren();
    comparePicker.append(new Option('Sem 2º artista', ''));
    for (const item of list) {
      artistPicker.append(new Option(item.hasCurrent ? `★ ${item.name}` : item.name, item.id));
      comparePicker.append(new Option(item.hasCurrent ? `★ ${item.name}` : item.name, item.id));
    }
    const qNorm = normQ(searchQuery);
    const matchedByQuery = qNorm
      ? list.find(x => normQ(x.name) === qNorm || normQ(x.id) === qNorm)?.id ||
        list.find(x => normQ(x.name).includes(qNorm) || normQ(x.id).includes(qNorm))?.id ||
        ''
      : '';
    if (matchedByQuery && byId.has(matchedByQuery)) {
      artistPicker.value = matchedByQuery;
      filterTableToSelectedArtist = true;
    } else if (prevA && byId.has(prevA)) {
      artistPicker.value = prevA;
    } else {
      artistPicker.value = '';
    }
    if (prevC && byId.has(prevC)) comparePicker.value = prevC;
    activeTalentId = artistPicker.value || (list.find(x => x.id === 't-gusttavo-lima' && x.hasCurrent)?.id || list[0]?.id || '');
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

  async function loadFicha360() {
    const tId = artistPicker.value || activeTalentId || crossArtists[0]?.id || '';
    if (!tId) {
      fichaBody.replaceChildren(
        el('p', 'studio-empty', 'Selecione um artista no Quadro Multi-Mídia ou nos filtros acima para abrir a Ficha 360°.')
      );
      compareHost.hidden = true;
      return;
    }
    const reqId = ++fichaReqId;
    fichaBody.replaceChildren(el('p', 'studio-note', 'Consultando Ficha 360° e séries verificadas do artista...'));
    try {
      const cmpId = comparePicker.value && comparePicker.value !== tId ? comparePicker.value : '';
      const [stats, cmpStats] = await Promise.all([
        fetch('/api/radar/media-stats?talent=' + encodeURIComponent(tId), { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)),
        cmpId
          ? fetch('/api/radar/media-stats?talent=' + encodeURIComponent(cmpId), { cache: 'no-store' }).then(r => (r.ok ? r.json() : null))
          : Promise.resolve(null)
      ]);
      if (reqId !== fichaReqId) return;
      if (!stats) {
        fichaBody.replaceChildren(el('p', 'studio-empty', 'Não foi possível carregar a Ficha 360° deste artista.'));
        return;
      }
      const currentForArtist = items.filter(x => x.talent_id === tId);
      renderFicha360Cards(stats, currentForArtist);
      renderFichaComparison(stats, cmpStats);
    } catch {
      if (reqId === fichaReqId) fichaBody.replaceChildren(el('p', 'studio-empty', 'Erro ao consultar a Ficha 360° do artista.'));
    }
  }

  window.selectRadarStudioArtist = function (talentId, scrollIntoView = true) {
    if (!talentId) return;
    if (![...artistPicker.options].some(o => o.value === talentId)) {
      const found = crossArtists.find(a => a.id === talentId);
      artistPicker.append(new Option(found ? `★ ${found.name}` : talentId, talentId));
    }
    activeTalentId = talentId;
    loadFicha360();
    if (scrollIntoView) {
      fichaPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  function renderFicha360Cards(stats, currentRows) {
    fichaBody.replaceChildren();
    const banner = el('div', 'studio-artist-banner');
    const verifiedNets = ['Instagram', 'Spotify', 'YouTube', 'TikTok'].filter(
      n => stats[n]?.has_verified_data || currentRows.some(r => r.network === n)
    );
    const crossArt = crossArtists.find(a => a.id === stats.talent_id);
    const sumMeta = crossArt ? computeArtistSummaryMetrics(crossArt) : null;

    banner.append(
      el('strong', null, stats.name),
      el('span', 'studio-badge-pill', `${verifiedNets.length} de 4 mídias com coleta verificada`),
      sumMeta?.totalReach
        ? el('span', 'studio-badge-pill', `Alcance Somado: ${format(sumMeta.totalReach)}${sumMeta.totalGrowthAbs != null ? ` (${signedCompact(sumMeta.totalGrowthAbs)} no período)` : ''}`)
        : el('span', 'studio-badge-pill', 'Monitoramento Ativo'),
      el('small', null, `Referência: ${stats.reference_end || 'Atual'}${crossArt?.categories?.length ? ` · Categoria: ${crossArt.categories.join(' · ')}` : ''}`)
    );
    fichaBody.append(banner);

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
          ['repertoire', 'Repertório', 'repertoire'],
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

      const card = el('div', 'studio-net-card');
      card.dataset.net = net;
      const top = el('div', 'studio-net-head');
      const netTitle = el('strong', null, net);
      netTitle.style.color = palette[net];
      const badge = el('span', 'studio-quality-badge', val != null ? classLabels[cls] || 'Verificado' : 'Sem coleta');
      top.append(netTitle, badge);
      card.append(top);

      const mainMetric = el('div', 'studio-net-main');
      mainMetric.append(
        el('span', 'studio-net-label', net === 'Spotify' && primaryObj.value == null && fallbackFollowers != null ? 'Seguidores' : sp.primaryLabel),
        el('strong', 'studio-net-val', val != null ? format(val) : 'Sem coleta')
      );
      card.append(mainMetric);

      const g7 = ns.growth_7d?.value != null ? ns.growth_7d.formatted : curPrimary?.change_7d ? fmtDelta(curPrimary.change_7d) : null;
      const g30 = ns.growth_30d?.value != null ? ns.growth_30d.formatted : curPrimary?.change_30d ? fmtDelta(curPrimary.change_30d) : null;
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
          el('small', 'studio-net-cities', `Principais cidades (${ns.top_cities.report?.source || 'Relatório verificado'}): ${ns.top_cities.statusLabel}`)
        );
      }

      const metaFoot = el('div', 'studio-net-foot');
      metaFoot.append(
        el('small', null, val != null ? `Ref.: ${obsDate || 'Atual'} · ${sourceText}` : 'Perfil oficial vinculado · Aguardando coleta.')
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
    fichaBody.append(grid);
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
      ['YouTube', 'subscribers', 'Inscritos'],
      ['TikTok', 'followers', 'Seguidores']
    ]) {
      const tr = el('tr');
      const tdN = el('td', null, `${net} · ${label}`);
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
    const selNet = network.value;
    const minVal = minFollowersInp.value !== '' && Number.isFinite(Number(minFollowersInp.value)) ? Number(minFollowersInp.value) : null;
    const maxVal = maxFollowersInp.value !== '' && Number.isFinite(Number(maxFollowersInp.value)) ? Number(maxFollowersInp.value) : null;
    const selectedTalentOnly = filterTableToSelectedArtist && artistPicker.value ? artistPicker.value : '';

    const enriched = crossArtists.map(a => ({
      artist: a,
      meta: computeArtistSummaryMetrics(a, selNet)
    }));

    const filtered = enriched.filter(({ artist, meta }) => {
      if (selectedTalentOnly && artist.id !== selectedTalentOnly) return false;
      if (selNet && artist.media?.[selNet]?.value == null && minVal != null) return false;
      if (minVal != null && meta.filterReach < minVal) return false;
      if (maxVal != null && (meta.filterReach > maxVal || meta.filterReach <= 0)) return false;
      if (!activeCategoryId && !selectedTalentOnly && minVal == null && maxVal == null) {
        return artist.hasCollectedMetric || Object.values(artist.media || {}).some(m => m?.value != null);
      }
      return true;
    });

    const listToUse = filtered.length ? filtered : enriched;
    const sortBy = sortSelect.value || 'total_reach';

    listToUse.sort((x, y) => {
      const aHas = x.artist.hasCollectedMetric ? 1 : 0;
      const bHas = y.artist.hasCollectedMetric ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (sortBy === 'growth_pct') {
        return y.meta.relevantGrowthPct - x.meta.relevantGrowthPct || y.meta.totalReach - x.meta.totalReach;
      }
      if (sortBy === 'growth_abs') {
        return y.meta.relevantGrowthAbs - x.meta.relevantGrowthAbs || y.meta.totalReach - x.meta.totalReach;
      }
      if (sortBy === 'media_reach') {
        return y.meta.relevantReach - x.meta.relevantReach || y.meta.totalReach - x.meta.totalReach;
      }
      return y.meta.totalReach - x.meta.totalReach || y.meta.maxSingleReach - x.meta.maxSingleReach || x.artist.name.localeCompare(y.artist.name, 'pt-BR');
    });

    return listToUse;
  }

  function renderEmergingTable() {
    emergingBody.replaceChildren();
    for (const eb of emergingTabBtns) {
      const isAct = eb.dataset.emBand === activeEmergingBand;
      eb.setAttribute('aria-pressed', String(isAct));
      eb.style.borderColor = isAct ? '#00f0ff' : '';
      eb.style.color = isAct ? '#a5f3fc' : '';
    }

    const allWithMeta = crossArtists
      .filter(a => a.hasCollectedMetric)
      .map(a => ({ artist: a, meta: computeArtistSummaryMetrics(a, network.value) }))
      .filter(({ meta }) => {
        if (activeEmergingBand === '100k_500k') {
          return meta.maxSingleReach >= 50_000 && meta.maxSingleReach <= 600_000;
        }
        if (activeEmergingBand === '500k_2_5m') {
          return meta.maxSingleReach > 500_000 && meta.maxSingleReach <= 2_600_000;
        }
        if (activeEmergingBand === 'above_2_5m') {
          return meta.maxSingleReach > 2_500_000;
        }
        return (meta.bestGrowthPct != null && meta.bestGrowthPct > 0) || (meta.maxSingleReach >= 50_000 && meta.maxSingleReach <= 2_500_000);
      })
      .sort((a, b) => {
        const ga = a.meta.bestGrowthPct ?? a.meta.totalGrowthPct ?? 0;
        const gb = b.meta.bestGrowthPct ?? b.meta.totalGrowthPct ?? 0;
        return gb - ga || (b.meta.totalGrowthAbs || 0) - (a.meta.totalGrowthAbs || 0) || b.meta.totalReach - a.meta.totalReach;
      });

    if (!allWithMeta.length) {
      emergingBody.append(el('p', 'studio-empty', 'Nenhum talento encontrado nesta faixa de crescimento. Selecione "Todos em Crescimento" acima.'));
      return;
    }

    const tbl = el('table', 'studio-table');
    const thead = el('thead'),
      trH = el('tr');
    for (const h of [
      'Artista / Talento',
      'Categoria',
      'Estágio & Porte',
      'Crescimento no Período',
      'Instagram',
      'Spotify',
      'YouTube',
      'TikTok',
      'Ficha 360° & Mapa'
    ]) {
      trH.append(el('th', null, h));
    }
    thead.append(trH);
    tbl.append(thead);
    const tb = el('tbody');

    for (const { artist: a, meta } of allWithMeta.slice(0, 25)) {
      const tr = el('tr');
      const tdName = el('td');
      const btn = el('button', 'studio-artist-btn', a.name);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        syncArtistAcrossWholePage(a.id, fichaPanel);
      });
      tdName.append(btn);
      tr.append(tdName);

      const tdCat = el('td', (a.categories || []).join(' · ') || 'Catálogo');
      tdCat.style.fontSize = '11px';
      tdCat.style.color = '#d8b4fe';
      tr.append(tdCat);

      const tdStage = el('td');
      const stagePill = el('span', 'studio-evo-chip', meta.stageBadge.label);
      stagePill.style.color = meta.stageBadge.color;
      stagePill.style.background = meta.stageBadge.bg;
      stagePill.style.borderColor = meta.stageBadge.color;
      tdStage.append(stagePill);
      tr.append(tdStage);

      const tdGrowth = el('td');
      if (meta.bestGrowthPct != null) {
        const gSign = meta.bestGrowthPct > 0 ? '+' : '';
        const gCol = meta.bestGrowthPct >= 0 ? '#4ade80' : '#f87171';
        const gStrong = el('strong', null, `${gSign}${meta.bestGrowthPct.toFixed(1).replace('.', ',')}% (${signedCompact(meta.bestGrowthAbs || 0)})`);
        gStrong.style.color = gCol;
        gStrong.style.display = 'block';
        const gSmall = el('small', null, `Líder em ${meta.bestGrowthNet}${meta.earliestBaselineDate ? ` · ${shortDate(meta.earliestBaselineDate)} a ${shortDate(meta.latestObservedDate)}` : ''}`);
        gSmall.style.fontSize = '10px';
        gSmall.style.color = '#a1a1aa';
        tdGrowth.append(gStrong, gSmall);
      } else {
        tdGrowth.textContent = formatCompact(meta.maxSingleReach);
      }
      tr.append(tdGrowth);

      for (const net of ['Instagram', 'Spotify', 'YouTube', 'TikTok']) {
        const tdN = el('td');
        const m = a.media?.[net];
        if (m?.value != null) {
          const st = el('strong', null, m.formatted || format(m.value));
          st.style.color = palette[net];
          st.style.display = 'block';
          tdN.append(st);
          if (m.growth != null) {
            const gSp = el('small', null, `${signedCompact(m.growth)}${m.growth_pct != null ? ` (${m.growth_pct > 0 ? '+' : ''}${m.growth_pct.toFixed(1).replace('.', ',')}%)` : ''}`);
            gSp.style.color = m.growth >= 0 ? '#4ade80' : '#f87171';
            gSp.style.fontSize = '9.8px';
            tdN.append(gSp);
          }
        } else {
          tdN.textContent = '—';
          tdN.style.color = '#71717a';
        }
        tr.append(tdN);
      }

      const tdAct = el('td');
      const actWrap = el('div');
      actWrap.style.display = 'flex';
      actWrap.style.gap = '5px';
      const fBtn = el('button', 'secondary-button', '◉ 360°');
      fBtn.type = 'button';
      fBtn.style.height = '24px';
      fBtn.style.padding = '0 8px';
      fBtn.style.fontSize = '10.5px';
      fBtn.addEventListener('click', () => syncArtistAcrossWholePage(a.id, fichaPanel));

      const mBtn = el('button', 'secondary-button', '⌖ Mapa');
      mBtn.type = 'button';
      mBtn.style.height = '24px';
      mBtn.style.padding = '0 8px';
      mBtn.style.fontSize = '10.5px';
      mBtn.addEventListener('click', () => syncArtistAcrossWholePage(a.id, document.getElementById('geography')));

      actWrap.append(fBtn, mBtn);
      tdAct.append(actWrap);
      tr.append(tdAct);
      tb.append(tr);
    }

    tbl.append(tb);
    emergingBody.append(tbl);
  }

  function render() {
    // Atualiza estado visual dos botões rápidos de faixa de seguidores e abas de mídia
    for (const b of rangeQuickButtons) {
      const isAct = b.dataset.rangePreset === followerRange.value;
      b.setAttribute('aria-pressed', String(isAct));
      b.style.borderColor = isAct ? '#00f0ff' : '';
      b.style.color = isAct ? '#a5f3fc' : '';
    }
    for (const nb of chartNetBtns) {
      const isAct = nb.dataset.netTab === network.value;
      nb.setAttribute('aria-pressed', String(isAct));
      nb.style.borderColor = isAct ? '#00f0ff' : '';
      nb.style.color = isAct ? '#a5f3fc' : '';
    }

    const filteredList = getFilteredAndSortedArtists();
    const limitN = Math.max(1, Number(limitSelect.value) || 50);
    const rowsToRender = filteredList.slice(0, limitN);

    // Banner de filtros ativos
    const activeChips = [];
    if (activeCategoryId) activeChips.push(`Categoria: ${activeCategoryName || activeCategoryId}`);
    if (network.value) activeChips.push(`Mídia: ${network.value}`);
    if (minFollowersInp.value || maxFollowersInp.value) {
      const minS = minFollowersInp.value ? formatCompact(Number(minFollowersInp.value)) : '0';
      const maxS = maxFollowersInp.value ? formatCompact(Number(maxFollowersInp.value)) : 'Sem limite';
      activeChips.push(`Porte: ${minS} a ${maxS}`);
    }
    if (filterTableToSelectedArtist && artistPicker.value) {
      const selArt = crossArtists.find(a => a.id === artistPicker.value);
      if (selArt) activeChips.push(`Artista Filtrado: ${selArt.name}`);
    }

    if (activeChips.length) {
      activeFilterBanner.hidden = false;
      activeFilterBanner.replaceChildren();
      activeFilterBanner.append(
        el('span', null, `🔍 Filtros Ativos (${filteredList.length} talentos encontrados): ${activeChips.join(' · ')}`),
        (() => {
          const clr = el('button', 'secondary-button', '✕ Mostrar Todos os Talentos');
          clr.type = 'button';
          clr.style.height = '24px';
          clr.style.padding = '0 9px';
          clr.style.fontSize = '11px';
          clr.addEventListener('click', () => resetAllStudioFilters());
          return clr;
        })()
      );
    } else {
      activeFilterBanner.hidden = true;
      activeFilterBanner.replaceChildren();
    }

    chart.replaceChildren();
    tableWrap.replaceChildren();

    // 1. Renderiza o Ranking Visual (Barras) com valor atual, variação no período e link para o perfil
    const barCandidates = rowsToRender.filter(({ meta }) => meta.relevantReach > 0).slice(0, 15);
    if (!barCandidates.length) {
      chart.append(
        el('p', 'studio-empty', 'Nenhum talento com métrica coletada nesta combinação de filtros. Ajuste a faixa de seguidores ou a mídia.')
      );
    } else {
      const maxBar = Math.max(1, ...barCandidates.map(x => x.meta.relevantReach));
      chartInfo.textContent = network.value
        ? `${network.value} · Top ${barCandidates.length} talentos no recorte (clique na barra para carregar Ficha 360° e Mapa).`
        : `Alcance Consolidado (4 Mídias) · Top ${barCandidates.length} talentos no recorte (clique na barra para carregar Ficha 360° e Mapa).`;

      for (const { artist: a, meta } of barCandidates) {
        const row = el('div', 'studio-barrow');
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

        row.append(label, track, el('b', 'studio-amount', formatCompact(meta.relevantReach)));
        row.style.cursor = 'pointer';
        row.addEventListener('click', () => {
          syncArtistAcrossWholePage(a.id, fichaPanel);
        });
        chart.append(row);
      }
    }

    // 2. Renderiza o Quadro Consolidado Multi-Mídia (Instagram, Spotify, YouTube, TikTok + Soma Consolidada & Variação ao lado)
    if (rowsToRender.length) {
      const t = el('table', 'studio-table'),
        head = el('thead'),
        tr = el('tr');
      for (const h of [
        'Artista & Estágio',
        'Instagram (Seguidores + Variação)',
        'Spotify (Ouvintes + Variação)',
        'YouTube (Inscritos + Variação)',
        'TikTok (Seguidores + Variação)',
        'Soma Consolidada & Crescimento',
        'Ficha & Mapa'
      ]) {
        tr.append(el('th', null, h));
      }
      head.append(tr);
      t.append(head);
      const body = el('tbody');

      for (const { artist: a, meta } of rowsToRender) {
        const trRow = el('tr');
        if (a.id === (artistPicker.value || activeTalentId)) {
          trRow.style.background = 'rgba(168, 85, 247, 0.16)';
        }

        const tdName = el('td');
        const btn = el('button', 'studio-artist-btn', a.name);
        btn.type = 'button';
        btn.addEventListener('click', () => {
          syncArtistAcrossWholePage(a.id, fichaPanel);
        });
        tdName.append(btn);
        const metaLine = el('div');
        metaLine.style.display = 'flex';
        metaLine.style.flexWrap = 'wrap';
        metaLine.style.gap = '4px';
        metaLine.style.marginTop = '3px';
        if (a.categories?.length) {
          const catSmall = el('small', null, a.categories.join(' · '));
          catSmall.style.fontSize = '9.5px';
          catSmall.style.color = '#c4b5fd';
          metaLine.append(catSmall);
        }
        const stBadge = el('small', null, `· ${meta.stageBadge.label}`);
        stBadge.style.fontSize = '9.5px';
        stBadge.style.color = meta.stageBadge.color;
        stBadge.style.fontWeight = '700';
        metaLine.append(stBadge);
        tdName.append(metaLine);
        trRow.append(tdName);

        for (const net of ['Instagram', 'Spotify', 'YouTube', 'TikTok']) {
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

            // Variação/crescimento ao lado do número!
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
            subLine.style.gap = '6px';
            subLine.style.alignItems = 'center';
            if (m.baseline_on && m.observed_on) {
              const dtSmall = el('small', null, `${shortDate(m.baseline_on)}→${shortDate(m.observed_on)}`);
              dtSmall.style.fontSize = '9px';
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

        // Coluna Soma Consolidada & Crescimento Total no Período
        const tdSum = el('td');
        if (meta.totalReach > 0) {
          const sumB = el('strong', null, formatCompact(meta.totalReach));
          sumB.style.color = '#ffffff';
          sumB.style.display = 'block';
          tdSum.append(sumB);
          if (meta.totalGrowthAbs != null) {
            const gTotal = el(
              'small',
              null,
              `${signedCompact(meta.totalGrowthAbs)}${meta.totalGrowthPct != null ? ` (${meta.totalGrowthPct > 0 ? '+' : ''}${meta.totalGrowthPct.toFixed(1).replace('.', ',')}%)` : ''}`
            );
            gTotal.style.color = meta.totalGrowthAbs >= 0 ? '#4ade80' : '#f87171';
            gTotal.style.fontWeight = '700';
            gTotal.style.fontSize = '10.5px';
            tdSum.append(gTotal);
          }
        } else {
          tdSum.textContent = '—';
          tdSum.style.color = '#71717a';
        }
        trRow.append(tdSum);

        // Coluna Ação Rápida: Ficha 360° e Mapa
        const tdAct = el('td');
        const actBox = el('div');
        actBox.style.display = 'flex';
        actBox.style.gap = '4px';
        const fBtn = el('button', 'secondary-button', '◉ 360°');
        fBtn.type = 'button';
        fBtn.style.height = '24px';
        fBtn.style.padding = '0 7px';
        fBtn.style.fontSize = '10.5px';
        fBtn.title = `Abrir Ficha 360° de ${a.name}`;
        fBtn.addEventListener('click', () => syncArtistAcrossWholePage(a.id, fichaPanel));

        const mapBtn = el('button', 'secondary-button', '⌖ Mapa');
        mapBtn.type = 'button';
        mapBtn.style.height = '24px';
        mapBtn.style.padding = '0 7px';
        mapBtn.style.fontSize = '10.5px';
        mapBtn.title = `Ver audiência geográfica de ${a.name} no Mapa`;
        mapBtn.addEventListener('click', () => syncArtistAcrossWholePage(a.id, document.getElementById('geography')));

        actBox.append(fBtn, mapBtn);
        tdAct.append(actBox);
        trRow.append(tdAct);

        body.append(trRow);
      }
      t.append(body);
      tableWrap.append(t);
    } else {
      tableWrap.append(el('p', 'studio-empty', 'Nenhum talento encontrado para os filtros selecionados.'));
    }

    // 3. Renderiza a Seção Integrada de Talentos em Crescimento / Aceleração
    renderEmergingTable();

    status.textContent = `Exibindo ${rowsToRender.length} de ${filteredList.length} talento(s) no recorte${activeCategoryName ? ` (${activeCategoryName})` : ''}. Clique em qualquer artista para carregar a Ficha 360° e o Mapa de Audiência Geográfica.`;
  }

  function resetAllStudioFilters() {
    filterTableToSelectedArtist = false;
    artistPicker.value = '';
    network.value = '';
    followerRange.value = 'all';
    minFollowersInp.value = '';
    maxFollowersInp.value = '';
    sortSelect.value = 'total_reach';
    limitSelect.value = '50';
    const quickInp = document.getElementById('artist-quick-search');
    if (quickInp) quickInp.value = '';
    const mainTalentSel = document.querySelector('#filters select[name="talent"]');
    if (mainTalentSel) mainTalentSel.value = '';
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
      for (const net of ['Instagram', 'Spotify', 'YouTube', 'TikTok']) {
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
      const [response, crossRes] = await Promise.all([
        fetch('/api/current-media', { cache: 'no-store' }).catch(() => null),
        fetch('/api/radar/cross-summary?' + cp, { cache: 'no-store' })
      ]);
      if (!crossRes || !crossRes.ok) throw Error(`API ${crossRes?.status || 503}`);
      const crossData = await crossRes.json();
      const currentData = response && response.ok ? await response.json().catch(() => ({ items: [] })) : { items: [] };
      if (id !== loadingId) return;

      crossArtists = Array.isArray(crossData?.items) ? crossData.items : [];
      catalogTalents = crossArtists.map(t => ({ id: t.id, name: t.name }));
      const rawCurrent = Array.isArray(currentData.items)
        ? currentData.items.filter(x => x && typeof x.name === 'string' && typeof x.network === 'string')
        : [];
      items = mergeCrossAndCurrent(crossArtists, rawCurrent);

      populateArtistPickers(q, forceFirstOfCategory);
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
    activeCategoryName = e.detail?.categoryName || '';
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

  network.addEventListener('change', render);
  followerRange.addEventListener('change', () => {
    applyRangePresetToInputs(followerRange.value);
    render();
  });
  minFollowersInp.addEventListener('input', () => {
    followerRange.value = 'custom';
    render();
  });
  maxFollowersInp.addEventListener('input', () => {
    followerRange.value = 'custom';
    render();
  });
  sortSelect.addEventListener('change', render);
  limitSelect.addEventListener('change', render);

  artistPicker.addEventListener('change', () => {
    filterTableToSelectedArtist = Boolean(artistPicker.value);
    activeTalentId = artistPicker.value || crossArtists[0]?.id || '';
    const found = crossArtists.find(a => a.id === artistPicker.value);
    const quickInp = document.getElementById('artist-quick-search');
    if (quickInp) quickInp.value = found ? found.name : '';
    const mainTalentSel = document.querySelector('#filters select[name="talent"]');
    if (mainTalentSel) {
      if (artistPicker.value && ![...mainTalentSel.options].some(o => o.value === artistPicker.value) && found) {
        mainTalentSel.add(new Option(found.name, found.id));
      }
      mainTalentSel.value = artistPicker.value;
      mainTalentSel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    render();
    loadFicha360();
  });

  comparePicker.addEventListener('change', loadFicha360);
  clearFiltersBtn.addEventListener('click', resetAllStudioFilters);
  refresh.addEventListener('click', () => load(false));

  document.getElementById('artist-quick-btn')?.addEventListener('click', () => {
    const q = document.getElementById('artist-quick-search')?.value?.trim() || '';
    filterTableToSelectedArtist = Boolean(q);
    load(false);
  });
  document.getElementById('artist-quick-search')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const q = document.getElementById('artist-quick-search')?.value?.trim() || '';
      filterTableToSelectedArtist = Boolean(q);
      load(false);
    }
  });
  document.getElementById('artist-quick-search')?.addEventListener('input', () => {
    const q = document.getElementById('artist-quick-search')?.value?.trim() || '';
    if (!q && filterTableToSelectedArtist) {
      filterTableToSelectedArtist = false;
      artistPicker.value = '';
      render();
    }
  });

  window.addEventListener('radar:socket-event', ev => {
    const t = ev?.detail?.topic || '';
    if (t === 'discovery.updated' || t === 'operations.sync_completed') load(false);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') load(false);
  });
  load(false);
})();
