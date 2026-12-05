'use strict';
/* RADAR DE TALENTOS 2.0 — Arquitetura de Navegação, Modo Simples / Avançado e Mapa sob Demanda:
 * - Seção 4: 4 Áreas do Ambiente de Descoberta (Descobrir Talentos, Artistas Monitorados, Rankings e Crescimento, Mapa de Oportunidades)
 * - Seção 9: Reorganização do Mapa com painel lateral sob demanda e abas limpas
 * - Seção 11: Alternância entre Modo Simples (Padrão) e Modo Avançado
 * - Seção 12: Menos elementos simultâneos na tela, menos ruído visual, mais inteligência nos resultados
 */
(() => {
  const ready = () => {
    const main = document.querySelector('main.dashboard-main');
    const overview = document.getElementById('overview');
    const studio = document.getElementById('radar-intelligence-studio');
    if (!main || !overview || !studio || document.getElementById('home3-advanced')) return;
    document.body.classList.add('home3-enabled');

    // 05/12: Modo Simples e Avançado unificados em um modo só (sem seletor no topo)
    const SHOW_MODE_SWITCHER = false;
    const savedMode = 'simple';
    document.body.dataset.radarMode = savedMode;

    const el = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    const mark = document.querySelector('.sidebar .radar-mark');
    if (mark && !mark.querySelector('svg') && !mark.querySelector('img')) {
      mark.textContent = '';
      const logoImg = el('img', 'brand-logo-img');
      logoImg.src = '/radar-logo-mark.svg';
      logoImg.alt = '';
      mark.append(logoImg);
    }

    // 1. Topo Limpo com Busca Inteligente + Alternador Modo Simples / Modo Avançado (Seção 11)
    const quickInp = document.getElementById('artist-quick-search');
    if (quickInp && !quickInp.getAttribute('placeholder')) {
      quickInp.setAttribute('placeholder', 'Buscar artista por nome ou descobrir novo talento...');
    }

    const topSearchBar = overview.querySelector('.top-search-bar');
    if (SHOW_MODE_SWITCHER && topSearchBar && !document.getElementById('radar-mode-switcher')) {
      const modeGroup = el('div', 'radar2-mode-switcher');
      modeGroup.id = 'radar-mode-switcher';
      modeGroup.setAttribute('role', 'group');
      modeGroup.setAttribute('aria-label', 'Camada de experiência (Modo Simples ou Avançado)');

      const btnSimple = el('button', 'radar2-mode-btn', 'Modo Simples');
      btnSimple.type = 'button';
      btnSimple.dataset.mode = 'simple';
      btnSimple.title = 'Experiência simplificada: busca, 4 filtros principais, resultados objetivos e Ficha 360°';

      const btnAdvanced = el('button', 'radar2-mode-btn', 'Modo Avançado');
      btnAdvanced.type = 'button';
      btnAdvanced.dataset.mode = 'advanced';
      btnAdvanced.title = 'Controle completo: todos os filtros avançados, comparativos, séries históricas e diagnósticos';

      const applyMode = (mode, persistRemote = false) => {
        const next = mode === 'advanced' ? 'advanced' : 'simple';
        document.body.dataset.radarMode = next;
        try {
          localStorage.setItem('radar_experience_mode', next);
        } catch {}
        btnSimple.setAttribute('aria-pressed', String(next === 'simple'));
        btnAdvanced.setAttribute('aria-pressed', String(next === 'advanced'));
        window.dispatchEvent(new CustomEvent('radar:experience-mode-change', { detail: { mode: next } }));
        if (persistRemote) {
          if (window.RadarUserWorkspace?.savePreferences) {
            window.RadarUserWorkspace.savePreferences({ experienceMode: next });
          } else {
            fetch('/api/profile/preferences', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ experienceMode: next })
            }).catch(() => {});
          }
        }
      };

      btnSimple.addEventListener('click', () => applyMode('simple', true));
      btnAdvanced.addEventListener('click', () => applyMode('advanced', true));
      modeGroup.append(btnSimple, btnAdvanced);
      topSearchBar.append(modeGroup);
      applyMode(savedMode, false);

      window.addEventListener('radar:workspace-preferences-updated', ev => {
        const remoteMode = ev?.detail?.experienceMode;
        if ((remoteMode === 'simple' || remoteMode === 'advanced') && document.body.dataset.radarMode !== remoteMode) {
          applyMode(remoteMode, false);
        }
      });
    }

    // 2. Mantém os cards das 8 Categorias Nacionais sincronizados (visíveis no Modo Avançado; no Modo Simples o Filtro 2 já cumpre esse papel sem duplicar)
    const execKpis = document.getElementById('executive-kpis');
    const catScope = document.getElementById('category-scope');
    const catKpis = document.getElementById('kpis');
    if (execKpis && catScope && catKpis) {
      const catWrap = el('div', 'home3-categories-bar');
      catWrap.append(catScope, catKpis);
      execKpis.after(catWrap);
    }

    // 3. Oculta blocos legados redundantes sem remover do DOM
    for (const duplicateSel of [
      '#overview .overview-20-grid',
      '#overview .subbar',
      'main > #current-media',
      'main > #coverage-panel',
      'main > .detail-grid'
    ]) {
      const dupNode = document.querySelector(duplicateSel);
      if (dupNode) {
        dupNode.hidden = true;
        dupNode.style.display = 'none';
      }
    }

    // 4. Mantém elementos de formulário legados (#filters, #audience-kpis) sincronizados em background para o motor geográfico
    const hiddenSyncHost = el('div');
    hiddenSyncHost.id = 'home3-advanced';
    hiddenSyncHost.hidden = true;
    hiddenSyncHost.style.display = 'none';
    for (const sel of ['#overview .filter-panel', '#overview #audience-kpis']) {
      const node = document.querySelector(sel);
      if (node) hiddenSyncHost.append(node);
    }
    main.append(hiddenSyncHost);

    // 5. Posiciona o Mapa de Oportunidades (#geography) e organiza seu painel lateral sob demanda (Seção 9)
    const geoGrid = document.querySelector('main > .geo-grid');
    const msgBanner = document.querySelector('#overview #message');
    if (geoGrid) {
      geoGrid.id = 'radar-map-opportunities-section';
      studio.after(geoGrid);
      if (msgBanner) {
        geoGrid.before(msgBanner);
      }

      const mapHead = geoGrid.querySelector('.map-panel-head');
      if (mapHead) {
        const h2 = mapHead.querySelector('h2');
        const p = mapHead.querySelector('p');
        if (h2) h2.textContent = 'Mapa de Inteligência Territorial — Crescimento nas Mídias & Oportunidades';
        if (p) p.textContent = 'Indicadores territoriais alimentados pelas coletas de Instagram, TikTok, YouTube, Spotify e Deezer. Selecione um Artista (Modo Direcionado) ou explore o Modo Descoberta Automática e clique em qualquer cidade/estado.';
      }

      // Organiza o painel lateral (.map-side) em 3 abas limpas priorizando os indicadores das mídias (Seção 4.1 de RADAR_INTELIGENCIA_TERRITORIAL.md)
      const mapSide = geoGrid.querySelector('.map-side');
      const regionsTitle = document.getElementById('side-regions-title');
      const regionsBox = document.getElementById('regions');
      const artistsTitle = document.getElementById('side-artists-title');
      const artistsBox = document.getElementById('region-artists');
      const statesTitle = document.getElementById('side-states-title');
      const statesBox = document.getElementById('states');
      const insightsBox = document.getElementById('map-side-talent-insights');

      if (mapSide && regionsBox && artistsBox && statesBox && !mapSide.querySelector('.radar2-map-side-tabs')) {
        const sideHead = el('div', 'radar2-map-side-head');
        sideHead.append(
          el('span', 'studio-eyebrow', 'INTELIGÊNCIA TERRITORIAL · MÍDIAS DIGITAIS & PROSPECÇÃO'),
          el('h3', null, 'Crescimento nas Mídias & Ações Estratégicas')
        );

        const tabsBar = el('div', 'radar2-map-side-tabs');
        const tabBtns = [
          { id: 'demographics', label: '📈 Mídias & Oportunidade' },
          { id: 'territory', label: '🗺 Crescimento por UF' },
          { id: 'artists', label: '🏛 Contexto IBGE (Secundário)' }
        ];

        const setSideTab = activeId => {
          for (const b of tabsBar.querySelectorAll('button')) {
            b.setAttribute('aria-pressed', String(b.dataset.sideTab === activeId));
          }
          const showTerritory = activeId === 'territory';
          const showArtists = activeId === 'artists';
          const showDemo = activeId === 'demographics';

          if (regionsTitle) regionsTitle.hidden = !showTerritory;
          regionsBox.hidden = !showTerritory;
          if (statesTitle) statesTitle.hidden = !showTerritory;
          statesBox.hidden = !showTerritory;

          if (artistsTitle) artistsTitle.hidden = !showArtists;
          artistsBox.hidden = !showArtists;

          if (insightsBox) insightsBox.hidden = !showDemo;
        };

        for (const t of tabBtns) {
          const b = el('button', 'radar2-side-tab-btn', t.label);
          b.type = 'button';
          b.dataset.sideTab = t.id;
          b.addEventListener('click', () => setSideTab(t.id));
          tabsBar.append(b);
        }

        mapSide.prepend(sideHead, tabsBar);
        setSideTab('demographics');

        // Quando o usuário seleciona um estado ou cidade no mapa ou nos seletores, exibe o painel secundário de oportunidade e demografia (Seção 4.4 e Seção 9)
        window.addEventListener('radar:territory-selected', () => {
          setSideTab('demographics');
        });
        const mapEl = document.getElementById('map');
        mapEl?.addEventListener('click', e => {
          if (e.target?.closest?.('circle, path, g.map-index-marker, g.map-callout-badge, [data-uf], [data-code]')) {
            setSideTab('demographics');
          }
        });
      }
    }

    // 6. Sincroniza os links do Menu Lateral (AMBIENTE DE DESCOBERTA) com as 4 áreas principais
    const navLinks = document.querySelectorAll('.sidebar nav a[data-radar-view]');
    navLinks.forEach(link => {
      link.addEventListener('click', e => {
        const view = link.dataset.radarView;
        if (!view) return;
        e.preventDefault();
        navLinks.forEach(l => {
          if (l === link) l.setAttribute('aria-current', 'page');
          else l.removeAttribute('aria-current');
        });
        window.dispatchEvent(new CustomEvent('radar:switch-discovery-view', { detail: { view } }));
      });
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
})();
