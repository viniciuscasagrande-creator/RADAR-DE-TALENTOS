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
  // BLOCO 1: CABEÇALHO & BARRA DE FILTROS REFORMULADA (BAIXA DENSIDADE + CHIPS)
  // =========================================================================
  const header = el('header', 'studio-header');
  header.id = 'studio-filters-bar';

  // 1. Linha Superior: Eyebrow + Título com Tooltip "?" à esquerda | "Limpar filtros" (link) + "Atualizar" (primário) à direita
  const headerTop = el('div', 'studio-top-row');
  const heading = el('div', 'studio-title-wrap');
  const eyebrowEl = el('span', 'studio-eyebrow', 'VISÃO GERAL · FOCO EM DESCOBERTA (0 A 200 MIL)');
  const h2El = el('h2', null, 'Panorama de Talentos — Descoberta em Crescimento ');
  const helpTip = el('span', 'studio-help-tip', '?');
  helpTip.tabIndex = 0;
  helpTip.setAttribute(
    'data-tip',
    'Escolha uma ou mais faixas de seguidores para descobrir quem está em crescimento antes do mainstream, ou consulte a base consolidada nas 5 mídias.'
  );
  helpTip.setAttribute(
    'aria-label',
    'Ajuda: Escolha uma ou mais faixas de seguidores para descobrir quem está em crescimento antes do mainstream, ou consulte a base consolidada.'
  );
  h2El.append(helpTip);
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

  // Controles principais: Artista, Período e Mídias (sempre visíveis em barra horizontal limpa)
  const artistPicker = el('select');
  artistPicker.id = 'studio-artist-picker';
  artistPicker.setAttribute('aria-label', 'Selecionar artista');

  const categorySelect = el('select');
  categorySelect.id = 'studio-category-picker';
  categorySelect.setAttribute('aria-label', 'Filtrar por categoria');
  categorySelect.append(new Option('Todas as 8 categorias', ''));

  // Mídias (1 a 5): Segmented control / Chips grandes com ponto colorido da marca
  const ALL_NETWORKS = ['Instagram', 'Spotify', 'Deezer', 'YouTube', 'TikTok'];
  const MEDIA_BRAND_COLORS = {
    Instagram: '#e1306c',
    Spotify: '#1db954',
    Deezer: '#a238ff',
    YouTube: '#ff0000',
    TikTok: '#25f4ee'
  };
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

  for (const netName of ALL_NETWORKS) {
    const chipBtn = el('button', 'studio-chip studio-media-chip is-checked');
    chipBtn.type = 'button';
    chipBtn.dataset.netCheck = netName;
    chipBtn.setAttribute('aria-pressed', 'true');
    chipBtn.style.setProperty('--c', MEDIA_BRAND_COLORS[netName] || '#a855f7');
    chipBtn.title = `Ativar/desativar ${netName} para filtrar e comparar mídias`;
    const dot = el('span', 'dot');
    const sp = el('span', null, netName);
    chipBtn.append(dot, sp);

    // Objeto compatível com .chk.checked para manter 100% de retrocompatibilidade
    const chkProxy = { checked: true };
    chipBtn.addEventListener('click', () => {
      if (selectedNetworks.has(netName)) {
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

  // Porte (seguidores): Linha única de chips sem duplicidade com "Faixa de seguidores"
  const selectedRangePresets = new Set(['0_50k', '50k_100k', '100k_200k']);
  const rangeCheckConfigs = [
    { id: '0_50k', label: '0 a 50 mil', min: 0, max: 50_000 },
    { id: '50k_100k', label: '50 a 100 mil', min: 50_000, max: 100_000 },
    { id: '100k_200k', label: '100 a 200 mil', min: 100_000, max: 200_000 },
    { id: 'custom', label: 'Personalizado', min: null, max: null },
    { id: 'consolidated', label: 'Consolidados (+200 mil)', min: 200_000, max: Infinity }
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
    ['multi_growth', 'Foco Descoberta: 0 a 200 mil (Em Crescimento)'],
    ['0_50k', '0 a 50 mil'],
    ['50k_100k', '50 a 100 mil'],
    ['100k_200k', '100 a 200 mil'],
    ['custom', 'Personalizado'],
    ['consolidated', 'Consolidados (+200 mil)'],
    ['all', 'Todos os portes']
  ]) {
    followerRange.append(new Option(txt, val));
  }
  followerRange.value = 'multi_growth';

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
  dateTriggerBtn.title = 'Clique para abrir o Calendário e selecionar Data Início e Data Final da pesquisa';
  const dateTriggerText = el('span', null, '📅 19/10/2026 → 18/11/2026');
  const dateTriggerBadge = el('span', 'studio-date-badge', '30 dias');
  dateTriggerBtn.append(dateTriggerText, dateTriggerBadge);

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
    const msDiff = Date.parse(eDate) - Date.parse(sDate);
    const days = Number.isFinite(msDiff) && msDiff >= 0 ? Math.max(1, Math.round(msDiff / 86400000)) : 30;
    dateTriggerBadge.textContent = periodStartDate || periodEndDate ? `${days}d (Ativo)` : `${days}d`;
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

  // Ordenação, Limite e Comparar 2º artista (recolhidos em "Mais filtros")
  const sortSelect = el('select');
  sortSelect.id = 'studio-sort-picker';
  sortSelect.setAttribute('aria-label', 'Ordenar artistas por');
  for (const [val, txt] of [
    ['growth_pct', 'Maior crescimento %'],
    ['growth_abs', 'Maior ganho absoluto (+seguidores)'],
    ['total_reach', 'Maior alcance consolidado (soma)'],
    ['media_reach', 'Maior alcance na mídia selecionada']
  ]) {
    sortSelect.append(new Option(txt, val));
  }
  sortSelect.value = 'growth_pct';

  const limitSelect = el('select');
  limitSelect.id = 'studio-limit-picker';
  limitSelect.setAttribute('aria-label', 'Quantidade de artistas exibidos no Top');
  for (const [val, txt] of [
    ['5', 'Top 5'],
    ['10', 'Top 10'],
    ['20', 'Top 20'],
    ['50', 'Top 50'],
    ['300', 'Todos']
  ]) {
    limitSelect.append(new Option(txt, val));
  }
  limitSelect.value = '20';

  const comparePicker = el('select');
  comparePicker.id = 'studio-compare-picker';
  comparePicker.setAttribute('aria-label', 'Comparar com 2º artista na Ficha 360°');

  // Helper para criar campo leve sem caixa pesada (label discreto + controle)
  const makeCleanField = (labelTxt, controlEl, extraCls = '') => {
    const wrap = el('div', `studio-field${extraCls ? ' ' + extraCls : ''}`);
    const lbl = el('span', 'studio-field-label', labelTxt);
    wrap.append(lbl, controlEl);
    return wrap;
  };

  // Linha Principal: Artista | Período | Mídias (1 a 5)
  const primaryRow = el('div', 'studio-primary-row');
  primaryRow.append(
    makeCleanField('Artista', artistPicker, 'studio-field-artist'),
    makeCleanField('Período', dateTriggerBtn, 'studio-field-period'),
    makeCleanField('Mídias (1 a 5)', mediaCheckRow, 'studio-field-medias')
  );

  // Segunda Linha: Porte (seguidores) — única linha de chips + campos Mín/Máx colapsáveis ao clicar em "Personalizado"
  const porteSection = el('div', 'studio-porte-section');
  porteSection.append(
    makeCleanField('Porte (seguidores)', porteChipsRow, 'studio-field-porte'),
    customRangeInlineRow
  );

  // Seção Colapsável "Mais filtros" (Categoria artística, Ordenar ranking por, Limite, Comparar com)
  const moreSection = el('div', 'studio-more-section');
  const moreToggleBtn = el('button', 'studio-more-toggle');
  moreToggleBtn.type = 'button';
  moreToggleBtn.id = 'studio-more-btn';
  moreToggleBtn.setAttribute('aria-expanded', 'false');
  const moreCaret = el('i', 'studio-more-caret', '▸');
  const moreBtnLabel = el('span', null, ' Mais filtros ');
  const moreSummarySpan = el('span', 'studio-more-summary', '(Todas as 8 categorias · Maior crescimento % · Top 20)');
  moreSummarySpan.id = 'studio-more-summary';
  moreToggleBtn.append(moreCaret, moreBtnLabel, moreSummarySpan);

  const moreBody = el('div', 'studio-more-body');
  moreBody.id = 'studio-more-body';
  moreBody.append(
    makeCleanField('Categoria artística', categorySelect),
    makeCleanField('Ordenar ranking por', sortSelect),
    makeCleanField('Limite', limitSelect),
    makeCleanField('Comparar com', comparePicker)
  );

  moreToggleBtn.addEventListener('click', () => {
    const isExpanded = moreToggleBtn.getAttribute('aria-expanded') === 'true';
    moreToggleBtn.setAttribute('aria-expanded', String(!isExpanded));
    moreBody.classList.toggle('is-open', !isExpanded);
  });
  moreSection.append(moreToggleBtn, moreBody);

  // Barra Unificada de Filtros Ativos (Chips removíveis com × + Contador de talentos encontrados)
  const activeFilterBanner = el('div', 'studio-status-bar');
  activeFilterBanner.setAttribute('role', 'status');
  activeFilterBanner.setAttribute('aria-live', 'polite');
  const activeTagsBox = el('div', 'studio-active-tags');
  activeTagsBox.id = 'studio-active-tags';
  const foundCountSpan = el('span', 'studio-found-count', '0 talentos encontrados');
  foundCountSpan.id = 'studio-found-count';
  activeFilterBanner.append(activeTagsBox, foundCountSpan);

  header.append(headerTop, primaryRow, porteSection, moreSection, activeFilterBanner);

  // =========================================================================
  // BLOCO 2: FICHA 360° OFICIAL DO ARTISTA SELECIONADO (4 CARDS + GRÁFICO)
  // =========================================================================
  const fichaPanel = el('article', 'studio-panel studio-ficha-360');
  fichaPanel.id = 'studio-ficha-360';
  const fichaHead = el('div', 'studio-panel-title');
  const fichaHeadLeft = el('div');
  fichaHeadLeft.append(
    el('span', 'studio-eyebrow', 'FICHA 360° DO ARTISTA EM DESTAQUE · CLIQUE EM QUALQUER ARTISTA NAS TABELAS ABAIXO PARA ALTERNAR'),
    el('h3', null, 'Instagram · Spotify · Deezer · YouTube · TikTok (Indicadores & Curva de Evolução)')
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
  // BLOCO 2.5: COMPARATIVO DIRETO ENTRE AS MÍDIAS SELECIONADAS (2, 3 OU 4 MÍDIAS)
  // =========================================================================
  const mediaComparePanel = el('article', 'studio-panel studio-media-compare-panel');
  mediaComparePanel.id = 'studio-media-compare-panel';
  mediaComparePanel.hidden = true;

  // =========================================================================
  // BLOCO 3: QUADRO CONSOLIDADO MULTI-MÍDIA (100% LARGURA)
  // =========================================================================
  const content = el('div', 'studio-content');
  content.id = 'studio-compare-content';

  const tableCard = el('article', 'studio-panel studio-table-panel');
  const tt = el('div', 'studio-panel-title');
  const ttTitle = el('h3', null, 'Quadro Consolidado Multi-Mídia (Instagram · Spotify · YouTube · TikTok + Soma & Crescimento ao Lado)');
  const ttSub = el('span', 'studio-source', 'Quantidade atual + ganho/perda no período ao lado de cada rede · Clique no artista para abrir Ficha 360° e Mapa');
  tt.append(ttTitle, ttSub);
  const tableWrap = el('div', 'studio-table-scroll');
  tableCard.append(tt, tableWrap);

  // =========================================================================
  // BLOCO 4: RANKING VISUAL + TALENTOS EM CRESCIMENTO / ACELERAÇÃO (LADO A LADO)
  // =========================================================================
  const bottomSplit = el('div', 'studio-bottom-split');

  const chartCard = el('article', 'studio-panel studio-chart');
  const chartTitle = el('div', 'studio-panel-title');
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
    ['Deezer', 'Deezer'],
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
  const chartInfo = el('p', 'studio-note', 'Clique em qualquer barra para abrir a Ficha 360° e focar o artista no Mapa Geográfico.');
  const chart = el('div', 'studio-bars');
  chart.setAttribute('role', 'region');
  chart.setAttribute('aria-label', 'Gráfico de comparação por artista');
  chartCard.append(chartTitle, chartInfo, chart);

  const emergingPanel = el('article', 'studio-panel');
  emergingPanel.id = 'studio-emerging-panel';
  const emergingHead = el('div', 'studio-panel-title');
  const emergingTitleBox = el('div');
  emergingTitleBox.append(
    el('span', 'studio-eyebrow', 'DESCOBERTA DE OPORTUNIDADES · TALENTOS EM EXPANSÃO E ACELERAÇÃO'),
    el('h3', null, '📈 Talentos em Crescimento & Aceleração')
  );
  const emergingTabs = el('div');
  emergingTabs.style.display = 'flex';
  emergingTabs.style.gap = '5px';
  emergingTabs.style.flexWrap = 'wrap';
  let activeEmergingBand = 'all_growing';
  const emergingTabBtns = [];
  for (const [bId, bText] of [
    ['all_growing', '🔥 Foco 0–200k'],
    ['0_50k', '🌱 0 a 50 mil'],
    ['50k_100k', '📈 50 mil a 100 mil'],
    ['100k_200k', '⚡ 100 mil a 200 mil'],
    ['consolidated', '⭐ Consolidados (+200k)']
  ]) {
    const eb = el('button', 'secondary-button', bText);
    eb.type = 'button';
    eb.dataset.emBand = bId;
    eb.style.height = '24px';
    eb.style.padding = '0 8px';
    eb.style.fontSize = '10.5px';
    eb.addEventListener('click', () => {
      activeEmergingBand = bId;
      const limitN = Math.max(1, Number(limitSelect.value) || 20);
      renderEmergingTable(getFilteredAndSortedArtists(), limitN);
    });
    emergingTabBtns.push(eb);
    emergingTabs.append(eb);
  }
  emergingHead.append(emergingTitleBox, emergingTabs);
  const emergingBody = el('div', 'studio-table-scroll');
  emergingPanel.append(emergingHead, emergingBody);

  bottomSplit.append(chartCard, emergingPanel);
  content.append(mediaComparePanel, tableCard, bottomSplit);

  const status = el('p', 'studio-status', 'Base Nacional Sincronizada.');
  status.setAttribute('role', 'status');

  section.append(header, fichaPanel, content, status);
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

    if (
      selectedRangePresets.size === 3 &&
      selectedRangePresets.has('0_50k') &&
      selectedRangePresets.has('50k_100k') &&
      selectedRangePresets.has('100k_200k')
    ) {
      followerRange.value = 'multi_growth';
      minFollowersInp.value = '0';
      maxFollowersInp.value = '200000';
      return;
    }

    if (selectedRangePresets.size === 1) {
      const only = [...selectedRangePresets][0];
      if (only === '0_50k') {
        followerRange.value = '0_50k';
        minFollowersInp.value = '0';
        maxFollowersInp.value = '50000';
        return;
      }
      if (only === '50k_100k') {
        followerRange.value = '50k_100k';
        minFollowersInp.value = '50000';
        maxFollowersInp.value = '100000';
        return;
      }
      if (only === '100k_200k') {
        followerRange.value = '100k_200k';
        minFollowersInp.value = '100000';
        maxFollowersInp.value = '200000';
        return;
      }
      if (only === 'consolidated') {
        followerRange.value = 'consolidated';
        minFollowersInp.value = '200001';
        maxFollowersInp.value = '';
        return;
      }
      if (only === 'custom') {
        followerRange.value = 'custom';
        minFollowersInp.value = quickCustomMinInp.value;
        maxFollowersInp.value = quickCustomMaxInp.value;
        return;
      }
    }

    if (selectedRangePresets.size === 0) {
      followerRange.value = 'all';
      minFollowersInp.value = '';
      maxFollowersInp.value = '';
      return;
    }

    // Combinação múltipla de checkboxes (ex.: 0-50k + 50k-100k ou com Editável)
    let minUnion = Infinity;
    let maxUnion = 0;
    let hasUnboundedMax = false;
    for (const id of selectedRangePresets) {
      if (id === '0_50k') {
        minUnion = Math.min(minUnion, 0);
        maxUnion = Math.max(maxUnion, 50_000);
      } else if (id === '50k_100k') {
        minUnion = Math.min(minUnion, 50_000);
        maxUnion = Math.max(maxUnion, 100_000);
      } else if (id === '100k_200k') {
        minUnion = Math.min(minUnion, 100_000);
        maxUnion = Math.max(maxUnion, 200_000);
      } else if (id === 'consolidated') {
        minUnion = Math.min(minUnion, 200_001);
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

  function applyRangePresetToInputs(preset) {
    selectedRangePresets.clear();
    if (preset === 'multi_growth') {
      selectedRangePresets.add('0_50k');
      selectedRangePresets.add('50k_100k');
      selectedRangePresets.add('100k_200k');
    } else if (preset === '0_50k' || preset === '50k_100k' || preset === '100k_200k' || preset === 'consolidated') {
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
      if (id === '0_50k' && reachValue >= 0 && reachValue <= 50_000) return true;
      if (id === '50k_100k' && reachValue >= 50_000 && reachValue <= 100_000) return true;
      if (id === '100k_200k' && reachValue >= 100_000 && reachValue <= 200_000) return true;
      if (id === 'consolidated' && reachValue > 200_000) return true;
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

    for (const net of activeNets) {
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

    let stageBadge = { label: '⏳ Catálogo', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' };
    if (maxSingleReach > 0) {
      if (maxSingleReach <= 50_000) {
        stageBadge = { label: '🌱 Descoberta (0 a 50 mil)', color: '#4ade80', bg: 'rgba(34,197,94,0.18)' };
      } else if (maxSingleReach <= 100_000) {
        stageBadge = { label: '📈 Em ascensão (50k a 100k)', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)' };
      } else if (maxSingleReach <= 200_000) {
        stageBadge = { label: '⚡ Em expansão (100k a 200k)', color: '#e879f9', bg: 'rgba(217,70,239,0.16)' };
      } else {
        stageBadge = { label: '⭐ Consolidado (+200 mil)', color: '#facc15', bg: 'rgba(250,204,21,0.14)' };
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

  function focusArtistFichaAndMap(talentId, scrollTarget = null) {
    if (!talentId) return;
    activeFichaTalentId = talentId;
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
      if (![...mapArtistSel.options].some(o => o.value === talentId) && found) {
        mapArtistSel.add(new Option(`★ ${found.name}`, found.id));
      }
      mapArtistSel.value = talentId;
      mapArtistSel.dispatchEvent(new Event('change', { bubbles: true }));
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
      categorySelect.replaceChildren(new Option('Todas as 8 categorias', ''));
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
    artistPicker.append(new Option('Todos os artistas (Visão Geral)', ''));
    comparePicker.replaceChildren();
    comparePicker.append(new Option('Comparar: sem 2º artista', ''));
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

  async function loadFicha360() {
    const tId = selectedFilterArtistId || activeFichaTalentId || crossArtists[0]?.id || '';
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
      const periodParams = [];
      if (periodStartDate) periodParams.push(`start=${encodeURIComponent(periodStartDate)}`);
      if (periodEndDate) periodParams.push(`end=${encodeURIComponent(periodEndDate)}`);
      const endQuery = periodParams.length ? `&${periodParams.join('&')}` : '';
      const [stats, cmpStats] = await Promise.all([
        fetch('/api/radar/media-stats?talent=' + encodeURIComponent(tId) + endQuery, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)),
        cmpId
          ? fetch('/api/radar/media-stats?talent=' + encodeURIComponent(cmpId) + endQuery, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null))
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
    activeFichaTalentId = talentId;
    render();
    loadFicha360();
    if (scrollIntoView) {
      fichaPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  function renderFicha360Cards(stats, currentRows) {
    fichaBody.replaceChildren();
    const banner = el('div', 'studio-artist-banner');
    const verifiedNets = ['Instagram', 'Spotify', 'Deezer', 'YouTube', 'TikTok'].filter(
      n => stats[n]?.has_verified_data || currentRows.some(r => r.network === n)
    );
    const crossArt = crossArtists.find(a => a.id === stats.talent_id);
    const sumMeta = crossArt ? computeArtistSummaryMetrics(crossArt) : null;
    const effStartIso = periodStartDate || stats.reference_start || sumMeta?.earliestBaselineDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || stats.reference_end || sumMeta?.latestObservedDate || availableCollectionDates.at(-1) || '2026-11-18';
    const effPeriodStr = `${formatBrDate(effStartIso)} a ${formatBrDate(effEndIso)}`;

    const periodPill = el('span', 'studio-badge-pill', `📅 Período Consultado: ${effPeriodStr}`);
    periodPill.style.borderColor = '#00f0ff';
    periodPill.style.color = '#a5f3fc';
    periodPill.style.background = 'rgba(0, 240, 255, 0.14)';

    banner.append(
      el('strong', null, stats.name),
      periodPill,
      el('span', 'studio-badge-pill', `${verifiedNets.length} de 5 mídias com coleta verificada`),
      sumMeta?.totalReach
        ? el('span', 'studio-badge-pill', `Alcance Somado em ${formatBrDate(effEndIso)}: ${format(sumMeta.totalReach)}${sumMeta.totalGrowthAbs != null ? ` (${signedCompact(sumMeta.totalGrowthAbs)} desde ${formatBrDate(effStartIso)})` : ''}`)
        : el('span', 'studio-badge-pill', 'Monitoramento Ativo'),
      el('small', null, `Base SQLite Verificada${crossArt?.categories?.length ? ` · Categoria: ${crossArt.categories.join(' · ')}` : ''}`)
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
        net: 'Deezer',
        primaryKey: 'followers',
        primaryLabel: 'Fãs / Seguidores',
        secondary: [
          ['albums_count', 'Discografia', 'albums_count'],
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

      const pComp = ns.period_comparison || null;
      const g7 = ns.growth_7d?.value != null ? ns.growth_7d.formatted : curPrimary?.change_7d ? fmtDelta(curPrimary.change_7d) : null;
      const g30 = ns.growth_30d?.value != null ? ns.growth_30d.formatted : curPrimary?.change_30d ? fmtDelta(curPrimary.change_30d) : null;

      if (pComp && pComp.baseline_value != null && pComp.observed_value != null) {
        const periodCompareBox = el('div');
        periodCompareBox.style.padding = '6px 8px';
        periodCompareBox.style.borderRadius = '7px';
        periodCompareBox.style.background = 'rgba(0, 240, 255, 0.08)';
        periodCompareBox.style.border = '1px solid rgba(0, 240, 255, 0.32)';
        periodCompareBox.style.display = 'flex';
        periodCompareBox.style.flexDirection = 'column';
        periodCompareBox.style.gap = '2px';

        const lineDates = el(
          'small',
          null,
          `📅 ${formatBrDate(pComp.baseline_on)}: ${format(pComp.baseline_value)} → ${formatBrDate(pComp.observed_on)}: ${format(pComp.observed_value)}`
        );
        lineDates.style.fontSize = '10px';
        lineDates.style.color = '#e2e8f0';
        lineDates.style.fontWeight = '600';

        const lineDelta = el('strong', null, `Variação no Período: ${pComp.formatted}`);
        lineDelta.style.fontSize = '11px';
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
      ['Deezer', 'followers', 'Fãs / Seguidores'],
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
      if (sortBy === 'media_reach') {
        return y.meta.relevantReach - x.meta.relevantReach || y.meta.totalReach - x.meta.totalReach;
      }
      return y.meta.totalReach - x.meta.totalReach || y.meta.maxSingleReach - x.meta.maxSingleReach || x.artist.name.localeCompare(y.artist.name, 'pt-BR');
    });

    return listToUse;
  }

  function renderEmergingTable(filteredFromTop = null, limitN = 20) {
    emergingBody.replaceChildren();
    for (const eb of emergingTabBtns) {
      const isAct = eb.dataset.emBand === activeEmergingBand;
      eb.setAttribute('aria-pressed', String(isAct));
      eb.style.borderColor = isAct ? '#00f0ff' : '';
      eb.style.color = isAct ? '#a5f3fc' : '';
    }

    const basePool = Array.isArray(filteredFromTop)
      ? filteredFromTop
      : getFilteredAndSortedArtists();

    const allWithMeta = basePool
      .filter(({ artist, meta }) => {
        if (!artist.hasCollectedMetric) return false;
        if (activeEmergingBand === '0_50k') {
          return meta.filterReach > 0 && meta.filterReach <= 50_000;
        }
        if (activeEmergingBand === '50k_100k') {
          return meta.filterReach > 50_000 && meta.filterReach <= 100_000;
        }
        if (activeEmergingBand === '100k_200k') {
          return meta.filterReach > 100_000 && meta.filterReach <= 200_000;
        }
        if (activeEmergingBand === 'consolidated') {
          return meta.filterReach > 200_000;
        }
        return true;
      });

    if (!allWithMeta.length) {
      emergingBody.append(el('p', 'studio-empty', 'Nenhum talento encontrado nesta faixa com os filtros ativos acima.'));
      return;
    }

    const effStartIso = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    const tbl = el('table', 'studio-table');
    const thead = el('thead'),
      trH = el('tr');
    for (const h of [
      'Artista / Categoria',
      'Estágio & Porte',
      `Crescimento (${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)})`,
      'Alcance nas Mídias',
      'Ação'
    ]) {
      trH.append(el('th', null, h));
    }
    thead.append(trH);
    tbl.append(thead);
    const tb = el('tbody');

    for (const { artist: a, meta } of allWithMeta.slice(0, limitN)) {
      const tr = el('tr');
      const tdName = el('td');
      const btn = el('button', 'studio-artist-btn', a.name);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        focusArtistFichaAndMap(a.id, fichaPanel);
      });
      tdName.append(btn);
      const catSm = el('small', null, (a.categories || []).join(' · ') || 'Catálogo');
      catSm.style.display = 'block';
      catSm.style.fontSize = '9.5px';
      catSm.style.color = '#c4b5fd';
      tdName.append(catSm);
      tr.append(tdName);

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
        const gSmall = el('small', null, `Líder em ${meta.bestGrowthNet}${meta.earliestBaselineDate ? ` · ${shortDate(meta.earliestBaselineDate)}→${shortDate(meta.latestObservedDate)}` : ''}`);
        gSmall.style.fontSize = '9.5px';
        gSmall.style.color = '#a1a1aa';
        tdGrowth.append(gStrong, gSmall);
      } else {
        tdGrowth.textContent = formatCompact(meta.maxSingleReach);
      }
      tr.append(tdGrowth);

      const tdNets = el('td');
      const netsWrap = el('div');
      netsWrap.style.display = 'flex';
      netsWrap.style.flexWrap = 'wrap';
      netsWrap.style.gap = '4px';
      for (const net of getActiveNetworksList()) {
        const m = a.media?.[net];
        if (m?.value != null) {
          const pill = el('span', 'studio-evo-chip', `${net}: ${formatCompact(m.value)}`);
          pill.style.borderColor = palette[net];
          pill.style.color = '#fafafa';
          netsWrap.append(pill);
        }
      }
      tdNets.append(netsWrap);
      tr.append(tdNets);

      const tdAct = el('td');
      const actWrap = el('div');
      actWrap.style.display = 'flex';
      actWrap.style.gap = '4px';
      const fBtn = el('button', 'secondary-button', '◉ 360°');
      fBtn.type = 'button';
      fBtn.style.height = '24px';
      fBtn.style.padding = '0 7px';
      fBtn.style.fontSize = '10px';
      fBtn.addEventListener('click', () => focusArtistFichaAndMap(a.id, fichaPanel));

      const mBtn = el('button', 'secondary-button', '⌖ Mapa');
      mBtn.type = 'button';
      mBtn.style.height = '24px';
      mBtn.style.padding = '0 7px';
      mBtn.style.fontSize = '10px';
      mBtn.addEventListener('click', () => focusArtistFichaAndMap(a.id, document.getElementById('geography')));

      actWrap.append(fBtn, mBtn);
      tdAct.append(actWrap);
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
      kpi.append(
        el('small', null, `${net} (${netCount} talentos no recorte)`),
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
      trH.append(el('th', null, `${net} (Base + Crescimento)`));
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

  function updateMoreFiltersSummary() {
    const catTxt = categorySelect.selectedOptions?.[0]?.textContent || 'Todas as 8 categorias';
    const ordTxt = sortSelect.selectedOptions?.[0]?.textContent || 'Maior crescimento %';
    const limTxt = limitSelect.selectedOptions?.[0]?.textContent || 'Top 20';
    const cmpVal = comparePicker.value;
    const cmpTxt = cmpVal
      ? ` · vs. ${(comparePicker.selectedOptions?.[0]?.textContent || '').replace(/^★\s*/, '').replace(/\s*\([^)]*\)$/, '')}`
      : '';
    moreSummarySpan.textContent = `(${catTxt} · ${ordTxt} · ${limTxt}${cmpTxt})`;
  }

  function render() {
    const activeNets = getActiveNetworksList();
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
      nb.style.borderColor = isAct ? '#00f0ff' : '';
      nb.style.color = isAct ? '#a5f3fc' : '';
    }

    const filteredList = getFilteredAndSortedArtists();
    const limitN = Math.max(1, Number(limitSelect.value) || 20);
    const rowsToRender = filteredList.slice(0, limitN);
    const topLabelTxt = limitN >= 300 ? `Todos (${rowsToRender.length})` : `Top ${limitN} (${rowsToRender.length} de ${filteredList.length})`;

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
    renderMediaComparisonPanel(rowsToRender);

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
          updateDateTriggerLabel();
          load(false);
        }
      });
    }

    // Mídias ativas como chips removíveis
    for (const netName of activeNets) {
      removableTags.push({
        label: netName,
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
        if (item.dotColor) {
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

    foundCountSpan.textContent =
      filteredList.length === 1 ? '1 talento encontrado' : `${filteredList.length} talentos encontrados`;

    chart.replaceChildren();
    tableWrap.replaceChildren();

    const effStartIso = periodStartDate || availableCollectionDates[0] || '2026-10-19';
    const effEndIso = periodEndDate || availableCollectionDates.at(-1) || '2026-11-18';
    const effPeriodLabel = `${formatBrDate(effStartIso)} até ${formatBrDate(effEndIso)}`;

    ttTitle.textContent = `Quadro Consolidado Multi-Mídia — ${topLabelTxt} · Período: ${effPeriodLabel}`;
    ttSub.textContent = `Fotografia real verificada na Data Início (${formatBrDate(effStartIso)}) vs. Data Final (${formatBrDate(effEndIso)}) + Ganho/Perda no período · Clique no artista para abrir Ficha 360° e Mapa`;
    chartH3.textContent = `Ranking Visual — ${topLabelTxt} (${formatBrDate(effStartIso)} → ${formatBrDate(effEndIso)})`;

    // 1. Renderiza o Ranking Visual (Barras) respeitando o Top selecionado (Top 5, Top 10, Top 20, Top 50)
    const barCandidates = rowsToRender.filter(({ meta }) => meta.relevantReach > 0).slice(0, limitN);
    if (!barCandidates.length) {
      chart.append(
        el('p', 'studio-empty', 'Nenhum talento com métrica coletada nesta combinação de filtros. Ajuste a faixa de seguidores ou a mídia.')
      );
    } else {
      const maxBar = Math.max(1, ...barCandidates.map(x => x.meta.relevantReach));
      chartInfo.textContent = network.value
        ? `${network.value} · Período ${effPeriodLabel} · Top ${barCandidates.length} talentos no recorte.`
        : `Alcance Consolidado · Período ${effPeriodLabel} · Top ${barCandidates.length} talentos no recorte.`;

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
        tr.append(el('th', null, netColTitles[net] || net));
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
        if (a.id === highlightedId) {
          trRow.style.background = 'rgba(168, 85, 247, 0.16)';
        }

        const tdName = el('td');
        const btn = el('button', 'studio-artist-btn', a.name);
        btn.type = 'button';
        btn.addEventListener('click', () => {
          focusArtistFichaAndMap(a.id, fichaPanel);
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
        const actBox = el('div');
        actBox.style.display = 'flex';
        actBox.style.gap = '4px';
        const fBtn = el('button', 'secondary-button', '◉ 360°');
        fBtn.type = 'button';
        fBtn.style.height = '24px';
        fBtn.style.padding = '0 7px';
        fBtn.style.fontSize = '10.5px';
        fBtn.title = `Abrir Ficha 360° de ${a.name}`;
        fBtn.addEventListener('click', () => focusArtistFichaAndMap(a.id, fichaPanel));

        const mapBtn = el('button', 'secondary-button', '⌖ Mapa');
        mapBtn.type = 'button';
        mapBtn.style.height = '24px';
        mapBtn.style.padding = '0 7px';
        mapBtn.style.fontSize = '10.5px';
        mapBtn.title = `Ver audiência geográfica de ${a.name} no Mapa`;
        mapBtn.addEventListener('click', () => focusArtistFichaAndMap(a.id, document.getElementById('geography')));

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

    renderEmergingTable(filteredList, limitN);

    status.textContent = `Recorte ativo: ${topLabelTxt} · Período consultado no banco: ${effPeriodLabel}${activeCategoryName ? ` · Categoria: ${activeCategoryName}` : ''}. Dados reais auditados por data de coleta.`;
  }

  function resetAllStudioFilters() {
    selectedFilterArtistId = '';
    activeSearchQuery = '';
    artistPicker.value = '';
    selectedNetworks.clear();
    for (const n of ALL_NETWORKS) selectedNetworks.add(n);
    network.value = '';
    periodStartDate = '';
    periodEndDate = '';
    updateDateTriggerLabel();
    selectedRangePresets.clear();
    selectedRangePresets.add('0_50k');
    selectedRangePresets.add('50k_100k');
    selectedRangePresets.add('100k_200k');
    quickCustomMinInp.value = '';
    quickCustomMaxInp.value = '';
    syncRangeControlsFromCheckboxes();
    sortSelect.value = 'growth_pct';
    limitSelect.value = '20';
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
      const [response, crossRes] = await Promise.all([
        fetch('/api/current-media', { cache: 'no-store' }).catch(() => null),
        fetch('/api/radar/cross-summary?' + cp, { cache: 'no-store' })
      ]);
      if (!crossRes || !crossRes.ok) throw Error(`API ${crossRes?.status || 503}`);
      const crossData = await crossRes.json();
      const currentData = response && response.ok ? await response.json().catch(() => ({ items: [] })) : { items: [] };
      if (id !== loadingId) return;

      if (Array.isArray(crossData?.period?.availableDates) && crossData.period.availableDates.length) {
        availableCollectionDates = crossData.period.availableDates;
      }
      updateDateTriggerLabel();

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

  window.addEventListener('radar:socket-event', ev => {
    const t = ev?.detail?.topic || '';
    if (t === 'discovery.updated' || t === 'operations.sync_completed') load(false);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') load(false);
  });
  load(false);
})();
