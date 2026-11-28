'use strict';
/* RADAR Home 3.0 — Fluxo Unificado na Visão Geral (1 Única Tela Executiva):
 * 1. Topo + KPIs Executivos + Categorias + Filtros por Faixa de Seguidores
 * 2. Quadro Consolidado Multi-Mídia & Ranking
 * 3. Ficha 360° Oficial do Artista Selecionado (4 Mídias + Curva de Evolução)
 * 4. Talentos em Crescimento / Aceleração
 * 5. Mapa de Audiência Geográfica do Artista (Estado -> Cidade -> Raio em km)
 */
(() => {
  const ready = () => {
    const main = document.querySelector('main.dashboard-main');
    const overview = document.getElementById('overview');
    const studio = document.getElementById('radar-intelligence-studio');
    if (!main || !overview || !studio || document.getElementById('home3-advanced')) return;
    document.body.classList.add('home3-enabled');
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

    const headline = overview.querySelector('.topline');
    const heroBanner = el('div', 'home3-hero-banner');
    const heroLeft = el('div', 'home3-hero-left');
    const heroArt = el('img', 'home3-hero-art');
    heroArt.src = '/radar-hero-banner.svg';
    heroArt.alt = 'Radar de Talentos — Inteligência de mercado';
    const heroText = el('div', 'home3-hero-text');
    const eyebrow = el('div', 'home3-intro-eyebrow', 'INTELIGÊNCIA ARTÍSTICA · VISÃO GERAL UNIFICADA');
    const copy = el(
      'p',
      'home3-intro-copy',
      'Filtre por categoria e faixa de seguidores, compare as 4 mídias (Instagram, Spotify, YouTube e TikTok) com variação no período, consulte a Ficha 360°, descubra talentos em crescimento e analise o Mapa Geográfico por Estado, Cidade e Raio.'
    );
    heroText.append(eyebrow, copy);
    heroLeft.append(heroArt, heroText);

    const quick = el('nav', 'home3-quick');
    quick.setAttribute('aria-label', 'Atalhos do painel executivo');
    const links = [
      ['🔍 Filtros & Porte', '#studio-filters-bar'],
      ['▥ Quadro & Ranking', '#studio-compare-content'],
      ['★ Ficha 360° do Artista', '#studio-ficha-360'],
      ['📈 Talentos em Crescimento', '#studio-emerging-panel'],
      ['⌖ Mapa Geográfico (UF · Cidade · Raio)', '#geography']
    ];
    links.forEach(([title, href]) => {
      const a = el('a', null, title);
      a.href = href;
      if (href.startsWith('#')) {
        a.addEventListener('click', e => {
          const target = document.querySelector(href);
          if (target) {
            e.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }
      quick.append(a);
    });
    heroBanner.append(heroLeft, quick);

    if (headline) headline.after(heroBanner);
    else overview.prepend(heroBanner);

    // Mantém os cards das 8 Categorias Nacionais logo abaixo dos 4 KPIs Executivos
    const execKpis = document.getElementById('executive-kpis');
    const catScope = document.getElementById('category-scope');
    const catKpis = document.getElementById('kpis');
    if (execKpis && catScope && catKpis) {
      const catWrap = el('div', 'home3-categories-bar');
      catWrap.append(catScope, catKpis);
      execKpis.after(catWrap);
    }

    // Oculta a 2ª Ficha 360° duplicada (#overview .overview-20-grid), tabela bruta auxiliar (#current-media) e blocos redundantes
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

    // Mantém os elementos de formulário legados (#filters, #message, #audience-kpis) sincronizados em background para o motor do mapa
    const hiddenSyncHost = el('div');
    hiddenSyncHost.id = 'home3-advanced';
    hiddenSyncHost.hidden = true;
    hiddenSyncHost.style.display = 'none';
    for (const sel of ['#overview .filter-panel', '#overview #audience-kpis']) {
      const node = document.querySelector(sel);
      if (node) hiddenSyncHost.append(node);
    }
    main.append(hiddenSyncHost);

    // Posiciona o Mapa de Audiência Geográfica no fechamento da Visão Geral (logo após o Painel Integrado)
    const geoGrid = document.querySelector('main > .geo-grid');
    const msgBanner = document.querySelector('#overview #message');
    if (geoGrid) {
      studio.after(geoGrid);
      if (msgBanner) {
        geoGrid.before(msgBanner);
      }
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
})();
