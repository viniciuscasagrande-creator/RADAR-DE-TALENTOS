'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const form = $('filters');
  const field = n => form.elements.namedItem(n);
  const fmt = n => Number(n).toLocaleString('pt-BR');
  const day = d => new Date(d).toISOString().slice(0, 10);
  const el = (tag, text, cls = '') => {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };

  const DEFAULT_START = '1900-01-01';
  const DEFAULT_END = '2199-12-31';
  const SAVED_VIEWS_STORAGE_KEY = 'radar_events_saved_views_v1';

  const REGION_STATES = {
    Norte: [
      ['AC', 'Acre'],
      ['AP', 'Amapá'],
      ['AM', 'Amazonas'],
      ['PA', 'Pará'],
      ['RO', 'Rondônia'],
      ['RR', 'Roraima'],
      ['TO', 'Tocantins']
    ],
    Nordeste: [
      ['AL', 'Alagoas'],
      ['BA', 'Bahia'],
      ['CE', 'Ceará'],
      ['MA', 'Maranhão'],
      ['PB', 'Paraíba'],
      ['PE', 'Pernambuco'],
      ['PI', 'Piauí'],
      ['RN', 'Rio Grande do Norte'],
      ['SE', 'Sergipe']
    ],
    'Centro-Oeste': [
      ['DF', 'Distrito Federal'],
      ['GO', 'Goiás'],
      ['MT', 'Mato Grosso'],
      ['MS', 'Mato Grosso do Sul']
    ],
    Sudeste: [
      ['ES', 'Espírito Santo'],
      ['MG', 'Minas Gerais'],
      ['RJ', 'Rio de Janeiro'],
      ['SP', 'São Paulo']
    ],
    Sul: [
      ['PR', 'Paraná'],
      ['RS', 'Rio Grande do Sul'],
      ['SC', 'Santa Catarina']
    ]
  };
  const REGIONS = Object.keys(REGION_STATES);
  const ALL_STATES = REGIONS.flatMap(region => REGION_STATES[region].map(([uf, name]) => ({ uf, name, region }))).sort((a, b) =>
    a.uf.localeCompare(b.uf)
  );
  const UF_TO_REGION = Object.fromEntries(ALL_STATES.map(s => [s.uf, s.region]));
  const UF_NAMES = Object.fromEntries(ALL_STATES.map(s => [s.uf, s.name]));
  const STATUS_LABELS = {
    all: 'Todas as publicações',
    active: 'Não cancelados',
    cancelled: 'Cancelados'
  };
  const BASIS_LABELS = {
    event_date: 'Realização do evento',
    first_seen: 'Primeira detecção',
    published_on: 'Publicação informada'
  };

  function cleanDateValue(v) {
    const s = String(v || '').trim();
    if (!s || s === DEFAULT_START || s === DEFAULT_END) return '';
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function formatDateBr(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  // Padrão inteligente: exibe todo o catálogo ordenado por data de realização sem datas técnicas na UI
  field('basis').value = 'event_date';
  if ($('imp-observed-on')) $('imp-observed-on').value = day(Date.now());
  if ($('clash-date')) $('clash-date').value = day(Date.now() + 14 * 864e5);

  async function get(path) {
    const r = await fetch(path, { cache: 'no-store' });
    if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || `Consulta indisponível (HTTP ${r.status})`);
    return r.json();
  }

  function options(select, rows, blank) {
    if (!select) return;
    const old = select.value;
    select.replaceChildren(new Option(blank, ''), ...rows.map(r => new Option(r.name, r.id)));
    if ([...select.options].some(o => o.value === old)) select.value = old;
  }

  function table(id, headers, rows, emptyMsg = 'Nenhum registro neste recorte.') {
    const target = $(id);
    if (!target) return;
    if (!rows.length) {
      target.replaceChildren(el('p', emptyMsg));
      return;
    }
    const t = el('table');
    const head = el('thead');
    const htr = el('tr');
    headers.forEach(h => htr.append(el('th', h)));
    head.append(htr);
    t.append(head);
    const body = el('tbody');
    for (const row of rows) {
      const tr = el('tr');
      for (const v of row) {
        const td = el('td');
        td.append(v instanceof Node ? v : document.createTextNode(String(v ?? '—')));
        tr.append(td);
      }
      body.append(tr);
    }
    t.append(body);
    target.replaceChildren(t);
  }

  function bars(id, rows, onClickRow = null) {
    const target = $(id);
    if (!target) return;
    target.replaceChildren();
    if (!rows.length) {
      target.append(el('p', 'Sem registros neste recorte.'));
      return;
    }
    const max = Math.max(1, ...rows.map(r => r.value));
    for (const r of rows) {
      const line = el('div', undefined, 'bar');
      const lbl = onClickRow ? el('button', r.name, 'link') : el('span', r.name);
      if (onClickRow) {
        lbl.type = 'button';
        lbl.addEventListener('click', () => onClickRow(r));
      }
      const p = el('progress');
      p.max = max;
      p.value = r.value;
      line.append(lbl, p, el('span', fmt(r.value)));
      target.append(line);
    }
  }

  // Controle de Abas Executivas
  function activateTab(tabName) {
    document.querySelectorAll('.ev-tab-btn').forEach(btn => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.ev-tab-panel').forEach(panel => {
      panel.hidden = panel.dataset.tabPanel !== tabName;
    });
  }

  document.querySelectorAll('.ev-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-nav-tab]').forEach(link => {
    link.addEventListener('click', e => {
      e.preventDefault();
      activateTab(link.dataset.navTab);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  $('ev-jump-connectors')?.addEventListener('click', () => {
    activateTab('catalog');
    $('ev-connectors-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('ev-jump-clash')?.addEventListener('click', () => {
    activateTab('concurrency');
    $('clash-city-search')?.focus();
  });
  $('ev-jump-import')?.addEventListener('click', () => {
    activateTab('catalog');
    $('ev-importer-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('ev-open-sources-btn')?.addEventListener('click', () => {
    activateTab('catalog');
    $('ev-connectors-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // =========================================================================
  // Estado dos Filtros (O quê / Onde / Quando + Chips Ativos + Visões Salvas)
  // =========================================================================
  let geo = null;
  let mods = [];
  let request = 0;
  let offset = 0;
  let total = 0;
  let activePreset = 'all';
  let selectedCity = null; // { code, name, uf, region }
  let selectedRadius = 0;
  let savedViews = [];
  let savedViewsSource = 'api';

  const startInput = $('ev-start-date');
  const endInput = $('ev-end-date');

  function getDateIso(which) {
    const inp = which === 'start' ? startInput : endInput;
    if (!inp) return '';
    if (inp.type === 'date') return cleanDateValue(inp.value);
    return cleanDateValue(inp.dataset.iso || '');
  }

  function syncDateInputVisual(inp, iso, editable) {
    if (!inp) return;
    const clean = cleanDateValue(iso);
    inp.dataset.iso = clean;
    inp.readOnly = !editable;
    inp.classList.toggle('is-locked', !editable);
    if (editable) {
      if (clean || document.activeElement === inp) {
        inp.type = 'date';
        inp.value = clean;
      } else {
        inp.type = 'text';
        inp.value = '';
      }
    } else if (clean) {
      inp.type = 'text';
      inp.value = formatDateBr(clean);
    } else {
      inp.type = 'text';
      inp.value = '';
    }
  }

  function setActivePreset(presetName) {
    activePreset = presetName || 'all';
    document.querySelectorAll('.ev-period-pills [data-preset]').forEach(p => {
      p.classList.toggle('is-active', p.dataset.preset === activePreset);
    });
  }

  function applyPreset(presetName, { triggerSearch = true, focusDate = false } = {}) {
    const now = Date.now();
    setActivePreset(presetName);
    if (presetName === 'all') {
      syncDateInputVisual(startInput, '', false);
      syncDateInputVisual(endInput, '', false);
    } else if (presetName === 'next30') {
      syncDateInputVisual(startInput, day(now), false);
      syncDateInputVisual(endInput, day(now + 30 * 864e5), false);
    } else if (presetName === 'next90') {
      syncDateInputVisual(startInput, day(now), false);
      syncDateInputVisual(endInput, day(now + 90 * 864e5), false);
    } else if (presetName === 'year') {
      const y = new Date().getFullYear();
      syncDateInputVisual(startInput, `${y}-01-01`, false);
      syncDateInputVisual(endInput, `${y}-12-31`, false);
    } else if (presetName === 'custom') {
      syncDateInputVisual(startInput, getDateIso('start'), true);
      syncDateInputVisual(endInput, getDateIso('end'), true);
      if (focusDate && startInput) {
        startInput.focus();
      }
    }
    renderActiveChips();
    if (triggerSearch && presetName !== 'custom') {
      search();
    }
  }

  syncDateInputVisual(startInput, '', false);
  syncDateInputVisual(endInput, '', false);

  document.querySelectorAll('.ev-period-pills [data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      applyPreset(p, { triggerSearch: p !== 'custom', focusDate: p === 'custom' });
    });
  });

  for (const inp of [startInput, endInput]) {
    if (!inp) continue;
    inp.addEventListener('click', () => {
      if (activePreset !== 'custom') {
        applyPreset('custom', { triggerSearch: false, focusDate: false });
      }
      if (inp.type !== 'date') {
        inp.type = 'date';
        inp.value = inp.dataset.iso || '';
      }
      inp.focus();
    });
    inp.addEventListener('focus', () => {
      if (activePreset !== 'custom') return;
      if (inp.type !== 'date') {
        inp.type = 'date';
        inp.value = inp.dataset.iso || '';
      }
    });
    inp.addEventListener('change', () => {
      if (activePreset !== 'custom') setActivePreset('custom');
      inp.dataset.iso = cleanDateValue(inp.value);
      renderActiveChips();
      scheduleSearch();
    });
    inp.addEventListener('blur', () => {
      const clean = cleanDateValue(inp.type === 'date' ? inp.value : inp.dataset.iso);
      inp.dataset.iso = clean;
      if (!clean) {
        inp.type = 'text';
        inp.value = '';
      }
    });
  }

  // Popovers helpers
  function closeAllPopovers(exceptId = null) {
    const pairs = [
      ['ev-geo-menu', 'ev-geo-trigger'],
      ['ev-city-menu', 'ev-city-trigger'],
      ['ev-saved-views-popover', 'ev-saved-views-btn']
    ];
    for (const [menuId, btnId] of pairs) {
      if (menuId === exceptId) continue;
      const menu = $(menuId);
      const btn = $(btnId);
      if (menu) menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  }

  document.addEventListener('click', e => {
    const inside = e.target.closest?.('#ev-geo-combo, #ev-city-combo, #ev-saved-views-wrap');
    if (!inside) closeAllPopovers();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeAllPopovers();
  });

  // Hidden native selects (mantêm compatibilidade com FormData e Ctrl+K global search)
  options(field('region'), REGIONS.map(name => ({ name, id: name })), 'Brasil inteiro');

  function syncNativeUfOptions(regionFilter = '') {
    const list = regionFilter && REGION_STATES[regionFilter]
      ? REGION_STATES[regionFilter].map(([uf]) => ({ id: uf, name: uf }))
      : ALL_STATES.map(s => ({ id: s.uf, name: s.uf }));
    options(field('uf'), list, 'Todos');
  }
  syncNativeUfOptions('');

  function updateGeoTriggerLabel() {
    const region = field('region').value;
    const uf = field('uf').value;
    const lbl = $('ev-geo-value');
    if (!lbl) return;
    if (uf) {
      lbl.textContent = `${uf} · ${UF_NAMES[uf] || uf}`;
    } else if (region) {
      lbl.textContent = region;
    } else {
      lbl.textContent = 'Brasil inteiro';
    }
  }

  function renderGeoMenu() {
    const regionsHost = $('ev-geo-regions');
    const statesHost = $('ev-geo-states');
    const statesHead = $('ev-geo-states-head');
    if (!regionsHost || !statesHost) return;

    const currentRegion = field('region').value;
    const currentUf = field('uf').value;

    regionsHost.replaceChildren();
    const allRegBtn = el('button', 'Brasil inteiro', `ev-geo-region-btn${!currentRegion && !currentUf ? ' is-active' : ''}`);
    allRegBtn.type = 'button';
    allRegBtn.addEventListener('click', () => {
      applyGeoSelection('', '', { closeMenu: true, triggerSearch: true });
    });
    regionsHost.append(allRegBtn);

    for (const reg of REGIONS) {
      const rb = el('button', reg, `ev-geo-region-btn${currentRegion === reg ? ' is-active' : ''}`);
      rb.type = 'button';
      rb.addEventListener('click', () => {
        const nextUf = currentUf && UF_TO_REGION[currentUf] === reg ? currentUf : '';
        applyGeoSelection(reg, nextUf, { closeMenu: false, triggerSearch: true });
      });
      regionsHost.append(rb);
    }

    const visibleStates = currentRegion && REGION_STATES[currentRegion]
      ? REGION_STATES[currentRegion].map(([uf, name]) => ({ uf, name, region: currentRegion }))
      : ALL_STATES;

    if (statesHead) {
      statesHead.textContent = currentRegion ? `Estados — ${currentRegion}` : 'Todos os estados';
    }

    statesHost.replaceChildren();
    const allStatesOpt = el('button', undefined, `ev-combo-opt${!currentUf ? ' is-selected' : ''}`);
    allStatesOpt.type = 'button';
    allStatesOpt.setAttribute('role', 'option');
    allStatesOpt.setAttribute('aria-selected', String(!currentUf));
    allStatesOpt.append(
      el('span', currentRegion ? `Todos de ${currentRegion}` : 'Brasil inteiro'),
      el('span', `${visibleStates.length} UFs`, 'ev-combo-opt-meta')
    );
    allStatesOpt.addEventListener('click', () => {
      applyGeoSelection(currentRegion, '', { closeMenu: true, triggerSearch: true });
    });
    statesHost.append(allStatesOpt);

    for (const st of visibleStates) {
      const btn = el('button', undefined, `ev-combo-opt${currentUf === st.uf ? ' is-selected' : ''}`);
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(currentUf === st.uf));
      btn.append(el('span', `${st.uf} · ${st.name}`), el('span', st.region, 'ev-combo-opt-meta'));
      btn.addEventListener('click', () => {
        applyGeoSelection(st.region, st.uf, { closeMenu: true, triggerSearch: true });
      });
      statesHost.append(btn);
    }
  }

  function applyGeoSelection(region, uf, { closeMenu = false, triggerSearch = true } = {}) {
    const resolvedRegion = uf ? UF_TO_REGION[uf] || region || '' : region || '';
    field('region').value = resolvedRegion;
    syncNativeUfOptions(resolvedRegion);
    field('uf').value = uf || '';

    // Limpa município se não pertencer ao novo recorte geográfico
    if (selectedCity) {
      const cityMismatchUf = uf && selectedCity.uf !== uf;
      const cityMismatchReg = !uf && resolvedRegion && (selectedCity.region || UF_TO_REGION[selectedCity.uf]) !== resolvedRegion;
      if (cityMismatchUf || cityMismatchReg) {
        clearCitySelection({ triggerSearch: false });
      }
    }

    updateGeoTriggerLabel();
    renderGeoMenu();
    if (closeMenu) closeAllPopovers();
    renderActiveChips();
    if (triggerSearch) scheduleSearch();
  }

  $('ev-geo-trigger')?.addEventListener('click', () => {
    const menu = $('ev-geo-menu');
    if (!menu) return;
    const willOpen = menu.hidden;
    closeAllPopovers(willOpen ? 'ev-geo-menu' : null);
    if (willOpen) {
      renderGeoMenu();
      menu.hidden = false;
      $('ev-geo-trigger')?.setAttribute('aria-expanded', 'true');
    } else {
      menu.hidden = true;
      $('ev-geo-trigger')?.setAttribute('aria-expanded', 'false');
    }
  });

  // Município (com busca dentro da lista) + Raio simplificado
  function updateCityTriggerLabel() {
    const lbl = $('ev-city-value');
    if (!lbl) return;
    lbl.textContent = selectedCity ? `${selectedCity.name} / ${selectedCity.uf}` : 'Todos';
  }

  function updateRadiusPills() {
    field('radius').value = String(selectedRadius);
    document.querySelectorAll('.ev-radius-pills [data-radius]').forEach(btn => {
      btn.classList.toggle('is-active', Number(btn.dataset.radius) === selectedRadius);
    });
    const hint = $('ev-radius-hint');
    if (hint) {
      hint.hidden = !(selectedRadius > 0 && !selectedCity);
    }
  }

  function selectCity(cityObj, { triggerSearch = true, syncGeo = true } = {}) {
    if (!cityObj || !cityObj.code) {
      clearCitySelection({ triggerSearch });
      return;
    }
    const cityUf = cityObj.uf || '';
    const cityReg = cityObj.region || UF_TO_REGION[cityUf] || '';
    selectedCity = { code: String(cityObj.code), name: cityObj.name, uf: cityUf, region: cityReg };
    options(field('city'), [{ id: selectedCity.code, name: `${selectedCity.name} / ${selectedCity.uf}` }], 'Todos');
    field('city').value = selectedCity.code;
    if (syncGeo && cityUf) {
      field('region').value = cityReg;
      syncNativeUfOptions(cityReg);
      field('uf').value = cityUf;
      updateGeoTriggerLabel();
    }
    updateCityTriggerLabel();
    updateRadiusPills();
    renderActiveChips();
    if (triggerSearch) search();
  }

  function clearCitySelection({ triggerSearch = true } = {}) {
    selectedCity = null;
    selectedRadius = 0;
    options(field('city'), [], 'Todos');
    field('city').value = '';
    updateCityTriggerLabel();
    updateRadiusPills();
    renderActiveChips();
    if (triggerSearch) search();
  }

  let cityFetchSeq = 0;
  let citySearchTimer = null;

  async function loadCityOptions(queryText = '') {
    const host = $('ev-city-options');
    if (!host) return;
    const seq = ++cityFetchSeq;
    host.replaceChildren(el('p', 'Buscando municípios…', 'ev-combo-empty'));
    try {
      const qs = new URLSearchParams();
      if (queryText.trim()) qs.set('q', queryText.trim());
      if (field('uf').value) qs.set('uf', field('uf').value);
      else if (field('region').value) qs.set('region', field('region').value);
      const rows = await get('/api/events/municipalities?' + qs);
      if (seq !== cityFetchSeq) return;

      host.replaceChildren();
      const allBtn = el('button', undefined, `ev-combo-opt${!selectedCity ? ' is-selected' : ''}`);
      allBtn.type = 'button';
      allBtn.setAttribute('role', 'option');
      allBtn.setAttribute('aria-selected', String(!selectedCity));
      allBtn.append(el('span', 'Todos'), el('span', field('uf').value || field('region').value || 'Brasil', 'ev-combo-opt-meta'));
      allBtn.addEventListener('click', () => {
        closeAllPopovers();
        clearCitySelection({ triggerSearch: true });
      });
      host.append(allBtn);

      if (!rows.length) {
        host.append(el('p', 'Nenhum município encontrado para esta busca.', 'ev-combo-empty'));
        return;
      }

      for (const r of rows) {
        const isSel = selectedCity && selectedCity.code === String(r.code);
        const opt = el('button', undefined, `ev-combo-opt${isSel ? ' is-selected' : ''}`);
        opt.type = 'button';
        opt.setAttribute('role', 'option');
        opt.setAttribute('aria-selected', String(Boolean(isSel)));
        opt.append(el('span', r.name), el('span', r.uf, 'ev-combo-opt-meta'));
        opt.addEventListener('click', () => {
          closeAllPopovers();
          selectCity(r, { triggerSearch: true, syncGeo: true });
        });
        host.append(opt);
      }
    } catch (e) {
      if (seq === cityFetchSeq) {
        host.replaceChildren(el('p', e.message || 'Erro ao buscar municípios.', 'ev-combo-empty'));
      }
    }
  }

  function openCityMenu() {
    const menu = $('ev-city-menu');
    if (!menu) return;
    closeAllPopovers('ev-city-menu');
    menu.hidden = false;
    $('ev-city-trigger')?.setAttribute('aria-expanded', 'true');
    const inp = $('ev-city-search-input');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    loadCityOptions('');
  }

  $('ev-city-trigger')?.addEventListener('click', () => {
    const menu = $('ev-city-menu');
    if (!menu) return;
    if (menu.hidden) openCityMenu();
    else closeAllPopovers();
  });

  $('ev-city-search-input')?.addEventListener('input', e => {
    clearTimeout(citySearchTimer);
    const val = e.target.value;
    citySearchTimer = setTimeout(() => loadCityOptions(val), 200);
  });

  document.querySelectorAll('.ev-radius-pills [data-radius]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedRadius = Number(btn.dataset.radius) || 0;
      updateRadiusPills();
      renderActiveChips();
      if (selectedRadius > 0 && !selectedCity) {
        openCityMenu();
        return;
      }
      search();
    });
  });

  // Submodalidades em cascata com Modalidade
  function subs() {
    const modVal = field('modality').value;
    options(
      field('submodality'),
      mods
        .filter(m => !modVal || modVal === m.id)
        .flatMap(m => m.submodalities.map(s => ({ id: String(s.id), name: modVal ? s.name : `${m.name} / ${s.name}` }))),
      'Todas'
    );
  }

  // =========================================================================
  // Linha de Filtros Ativos (chips removíveis com ×)
  // =========================================================================
  function getSelectLabel(selectName) {
    const sel = field(selectName);
    if (!sel || !sel.value) return '';
    const opt = sel.options[sel.selectedIndex];
    return opt ? opt.textContent : sel.value;
  }

  function renderActiveChips() {
    const host = $('ev-active-chips');
    if (!host) return;
    host.replaceChildren();
    const chips = [];

    const artistVal = (field('artist')?.value || '').trim();
    if (artistVal) {
      chips.push({
        label: `Artista: ${artistVal}`,
        clear: () => {
          field('artist').value = '';
          renderActiveChips();
          search();
        }
      });
    }

    const modVal = field('modality')?.value || '';
    const subVal = field('submodality')?.value || '';
    if (subVal) {
      const rawSub = getSelectLabel('submodality');
      const shortSub = rawSub.includes(' / ') ? rawSub.split(' / ').slice(1).join(' / ') : rawSub;
      chips.push({
        label: shortSub,
        clear: () => {
          field('submodality').value = '';
          field('modality').value = '';
          subs();
          renderActiveChips();
          search();
        }
      });
    } else if (modVal) {
      chips.push({
        label: getSelectLabel('modality'),
        clear: () => {
          field('modality').value = '';
          field('submodality').value = '';
          subs();
          renderActiveChips();
          search();
        }
      });
    }

    if (field('platform')?.value) {
      chips.push({
        label: getSelectLabel('platform'),
        clear: () => {
          field('platform').value = '';
          renderActiveChips();
          search();
        }
      });
    }

    const statusVal = field('status')?.value || 'all';
    if (statusVal !== 'all') {
      chips.push({
        label: STATUS_LABELS[statusVal] || statusVal,
        clear: () => {
          field('status').value = 'all';
          renderActiveChips();
          search();
        }
      });
    }

    // Chip geográfico unificado (ex.: GO · Goiânia +100 km)
    const regionVal = field('region')?.value || '';
    const ufVal = field('uf')?.value || '';
    if (selectedCity) {
      const radiusTxt = selectedRadius > 0 ? ` +${selectedRadius} km` : '';
      chips.push({
        label: `${selectedCity.uf} · ${selectedCity.name}${radiusTxt}`,
        clear: () => {
          clearCitySelection({ triggerSearch: false });
          applyGeoSelection('', '', { closeMenu: true, triggerSearch: false });
          search();
        }
      });
    } else if (ufVal) {
      chips.push({
        label: `${ufVal} · ${UF_NAMES[ufVal] || ufVal}`,
        clear: () => {
          applyGeoSelection('', '', { closeMenu: true, triggerSearch: false });
          search();
        }
      });
    } else if (regionVal) {
      chips.push({
        label: `Região ${regionVal}`,
        clear: () => {
          applyGeoSelection('', '', { closeMenu: true, triggerSearch: false });
          search();
        }
      });
    }

    // Chip de período
    const startIso = getDateIso('start');
    const endIso = getDateIso('end');
    if (activePreset === 'next30') {
      chips.push({
        label: 'Próximos 30 dias',
        clear: () => applyPreset('all', { triggerSearch: true })
      });
    } else if (activePreset === 'next90') {
      chips.push({
        label: 'Próximos 90 dias',
        clear: () => applyPreset('all', { triggerSearch: true })
      });
    } else if (activePreset === 'year') {
      chips.push({
        label: 'Ano vigente',
        clear: () => applyPreset('all', { triggerSearch: true })
      });
    } else if (startIso || endIso) {
      const dateLabel =
        startIso && endIso
          ? `${formatDateBr(startIso)} – ${formatDateBr(endIso)}`
          : startIso
            ? `A partir de ${formatDateBr(startIso)}`
            : `Até ${formatDateBr(endIso)}`;
      chips.push({
        label: dateLabel,
        clear: () => applyPreset('all', { triggerSearch: true })
      });
    }

    const basisVal = field('basis')?.value || 'event_date';
    if (basisVal !== 'event_date') {
      chips.push({
        label: `Data: ${BASIS_LABELS[basisVal] || basisVal}`,
        clear: () => {
          field('basis').value = 'event_date';
          renderActiveChips();
          search();
        }
      });
    }

    if (!chips.length) {
      host.append(el('span', 'Nenhum filtro ativo', 'ev-active-empty'));
      return;
    }

    for (const c of chips) {
      const btn = el('button', undefined, 'ev-active-chip');
      btn.type = 'button';
      btn.title = `Remover filtro: ${c.label}`;
      btn.append(el('span', c.label), el('span', '×', 'ev-active-chip-x'));
      btn.addEventListener('click', c.clear);
      host.append(btn);
    }
  }

  // =========================================================================
  // Visões Salvas (integração com /api/profile/views + fallback localStorage)
  // =========================================================================
  function getCurrentFilterSnapshot() {
    return {
      artist: (field('artist')?.value || '').trim(),
      modality: field('modality')?.value || '',
      submodality: field('submodality')?.value || '',
      platform: field('platform')?.value || '',
      status: field('status')?.value || 'all',
      region: field('region')?.value || '',
      uf: field('uf')?.value || '',
      city: selectedCity?.code || '',
      cityName: selectedCity?.name || '',
      cityUf: selectedCity?.uf || '',
      radius: selectedCity ? selectedRadius : 0,
      basis: field('basis')?.value || 'event_date',
      preset: activePreset,
      start: getDateIso('start'),
      end: getDateIso('end')
    };
  }

  function buildShareableQuery(snap) {
    const qs = new URLSearchParams();
    if (snap.artist) qs.set('artist', snap.artist);
    if (snap.modality) qs.set('modality', snap.modality);
    if (snap.submodality) qs.set('submodality', snap.submodality);
    if (snap.platform) qs.set('platform', snap.platform);
    if (snap.status && snap.status !== 'all') qs.set('status', snap.status);
    if (snap.region) qs.set('region', snap.region);
    if (snap.uf) qs.set('uf', snap.uf);
    if (snap.city) qs.set('city', snap.city);
    if (snap.city && snap.radius > 0) qs.set('radius', String(snap.radius));
    if (snap.basis && snap.basis !== 'event_date') qs.set('basis', snap.basis);
    if (snap.preset && snap.preset !== 'all') qs.set('preset', snap.preset);
    if (snap.preset === 'custom') {
      if (snap.start) qs.set('start', snap.start);
      if (snap.end) qs.set('end', snap.end);
    }
    const str = qs.toString();
    return str ? `?${str}` : '';
  }

  function describeSnapshot(snap = {}) {
    const parts = [];
    if (snap.artist) parts.push(snap.artist);
    if (snap.modality) {
      const m = mods.find(x => x.id === snap.modality);
      parts.push(m ? m.name : snap.modality);
    }
    if (snap.cityName) parts.push(`${snap.cityUf ? snap.cityUf + ' · ' : ''}${snap.cityName}${snap.radius > 0 ? ` +${snap.radius} km` : ''}`);
    else if (snap.uf) parts.push(snap.uf);
    else if (snap.region) parts.push(snap.region);
    if (snap.preset === 'next30') parts.push('30 dias');
    else if (snap.preset === 'next90') parts.push('90 dias');
    else if (snap.preset === 'year') parts.push('Ano vigente');
    else if (snap.start || snap.end) parts.push(`${snap.start ? formatDateBr(snap.start) : 'Sem início'} – ${snap.end ? formatDateBr(snap.end) : 'Sem fim'}`);
    return parts.join(' · ') || 'Todo o catálogo · Brasil inteiro';
  }

  async function applyFilterSnapshot(snap = {}, { triggerSearch = true } = {}) {
    field('artist').value = snap.artist || '';
    field('modality').value = snap.modality || '';
    subs();
    field('submodality').value = snap.submodality || '';
    field('platform').value = snap.platform || '';
    field('status').value = ['all', 'active', 'cancelled'].includes(snap.status) ? snap.status : 'all';
    field('basis').value = ['event_date', 'first_seen', 'published_on'].includes(snap.basis) ? snap.basis : 'event_date';

    applyGeoSelection(snap.region || '', snap.uf || '', { closeMenu: true, triggerSearch: false });

    if (snap.city) {
      let cityObj = snap.cityName
        ? { code: snap.city, name: snap.cityName, uf: snap.cityUf || snap.uf || '', region: snap.region || '' }
        : null;
      if (!cityObj) {
        try {
          const rows = await get('/api/events/municipalities?' + new URLSearchParams({ q: snap.city }));
          const hit = rows.find(r => String(r.code) === String(snap.city));
          if (hit) cityObj = hit;
        } catch {}
      }
      if (cityObj) {
        selectedRadius = [0, 50, 100, 200].includes(Number(snap.radius)) ? Number(snap.radius) : 0;
        selectCity(cityObj, { triggerSearch: false, syncGeo: true });
      } else {
        clearCitySelection({ triggerSearch: false });
      }
    } else {
      clearCitySelection({ triggerSearch: false });
    }

    const preset = snap.preset || (cleanDateValue(snap.start) || cleanDateValue(snap.end) ? 'custom' : 'all');
    if (preset === 'custom') {
      setActivePreset('custom');
      syncDateInputVisual(startInput, cleanDateValue(snap.start), true);
      syncDateInputVisual(endInput, cleanDateValue(snap.end), true);
    } else {
      applyPreset(preset, { triggerSearch: false });
    }

    renderActiveChips();
    if (triggerSearch) await search();
  }

  function readLocalViews() {
    try {
      const raw = localStorage.getItem(SAVED_VIEWS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalViews(list) {
    try {
      localStorage.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(list.slice(0, 40)));
    } catch {}
  }

  function renderSavedViewsList() {
    const listHost = $('ev-saved-views-list');
    const countBadge = $('ev-saved-views-count');
    if (countBadge) {
      countBadge.textContent = String(savedViews.length);
      countBadge.hidden = savedViews.length === 0;
    }
    if (!listHost) return;
    listHost.replaceChildren();
    if (!savedViews.length) {
      listHost.append(el('p', 'Nenhuma visão salva ainda. Configure seus filtros e salve acima para reabrir em 1 clique.', 'ev-combo-empty'));
      return;
    }
    for (const v of savedViews) {
      const row = el('div', undefined, 'ev-saved-view-row');
      const applyBtn = el('button', undefined, 'ev-saved-view-apply');
      applyBtn.type = 'button';
      const titleSpan = el('span', v.name);
      const subSmall = el('small', describeSnapshot(v.filters || {}));
      applyBtn.append(titleSpan, subSmall);
      applyBtn.addEventListener('click', () => {
        closeAllPopovers();
        applyFilterSnapshot(v.filters || parseSnapshotFromQuery(v.queryString || ''), { triggerSearch: true });
      });

      const delBtn = el('button', '×', 'ev-saved-view-del');
      delBtn.type = 'button';
      delBtn.title = `Excluir visão "${v.name}"`;
      delBtn.setAttribute('aria-label', `Excluir visão ${v.name}`);
      delBtn.addEventListener('click', async () => {
        try {
          if (savedViewsSource === 'api') {
            const r = await fetch(`/api/profile/views/${encodeURIComponent(v.id)}`, { method: 'DELETE' });
            if (!r.ok) throw Error(`HTTP ${r.status}`);
          }
          savedViews = savedViews.filter(item => item.id !== v.id);
          if (savedViewsSource !== 'api') writeLocalViews(savedViews);
          renderSavedViewsList();
        } catch (err) {
          showSavedViewsMsg(err.message || 'Erro ao excluir visão.');
        }
      });

      row.append(applyBtn, delBtn);
      listHost.append(row);
    }
  }

  function showSavedViewsMsg(text) {
    const msg = $('ev-saved-views-msg');
    if (!msg) return;
    msg.textContent = text || '';
    msg.hidden = !text;
  }

  async function loadSavedViews() {
    try {
      const data = await get('/api/profile/views');
      savedViewsSource = 'api';
      savedViews = (data.items || []).filter(v => v.page === '/events.html');
    } catch {
      savedViewsSource = 'local';
      savedViews = readLocalViews();
    }
    renderSavedViewsList();
  }

  $('ev-saved-views-btn')?.addEventListener('click', () => {
    const pop = $('ev-saved-views-popover');
    if (!pop) return;
    const willOpen = pop.hidden;
    closeAllPopovers(willOpen ? 'ev-saved-views-popover' : null);
    if (willOpen) {
      showSavedViewsMsg('');
      pop.hidden = false;
      $('ev-saved-views-btn')?.setAttribute('aria-expanded', 'true');
      renderSavedViewsList();
      $('ev-save-view-name')?.focus();
    } else {
      pop.hidden = true;
      $('ev-saved-views-btn')?.setAttribute('aria-expanded', 'false');
    }
  });

  $('ev-saved-views-close')?.addEventListener('click', () => closeAllPopovers());

  $('ev-save-view-submit')?.addEventListener('click', async () => {
    const nameInp = $('ev-save-view-name');
    const snap = getCurrentFilterSnapshot();
    const name = (nameInp?.value || '').trim() || describeSnapshot(snap).slice(0, 60);
    const queryString = buildShareableQuery(snap);
    showSavedViewsMsg('Salvando visão…');
    try {
      if (savedViewsSource === 'api') {
        const r = await fetch('/api/profile/views', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, page: '/events.html', queryString, filters: snap })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw Error(d.error || `HTTP ${r.status}`);
        if (d.view) savedViews = [d.view, ...savedViews.filter(x => x.id !== d.view.id)];
      } else {
        const view = {
          id: 'local:' + Date.now().toString(36),
          name,
          page: '/events.html',
          queryString,
          filters: snap,
          createdAt: new Date().toISOString()
        };
        savedViews = [view, ...savedViews];
        writeLocalViews(savedViews);
      }
      if (nameInp) nameInp.value = '';
      showSavedViewsMsg(`✓ Visão "${name}" salva.`);
      renderSavedViewsList();
    } catch (err) {
      // Fallback local se sessão expirou
      const view = {
        id: 'local:' + Date.now().toString(36),
        name,
        page: '/events.html',
        queryString,
        filters: snap,
        createdAt: new Date().toISOString()
      };
      savedViewsSource = 'local';
      savedViews = [view, ...readLocalViews()];
      writeLocalViews(savedViews);
      if (nameInp) nameInp.value = '';
      showSavedViewsMsg(`✓ Visão "${name}" salva localmente.`);
      renderSavedViewsList();
    }
  });

  $('ev-save-view-name')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('ev-save-view-submit')?.click();
    }
  });

  function parseSnapshotFromQuery(queryStr) {
    const qs = new URLSearchParams(queryStr || '');
    const start = cleanDateValue(qs.get('start'));
    const end = cleanDateValue(qs.get('end'));
    return {
      artist: qs.get('artist') || '',
      modality: qs.get('modality') || '',
      submodality: qs.get('submodality') || '',
      platform: qs.get('platform') || '',
      status: qs.get('status') || 'all',
      region: qs.get('region') || '',
      uf: qs.get('uf') || '',
      city: qs.get('city') || qs.get('center') || '',
      radius: Number(qs.get('radius') || 0),
      basis: qs.get('basis') || 'event_date',
      preset: qs.get('preset') || (start || end ? 'custom' : 'all'),
      start,
      end
    };
  }

  // Botão Limpar na linha de filtros ativos
  $('ev-reset-filters')?.addEventListener('click', () => {
    closeAllPopovers();
    form.reset();
    field('basis').value = 'event_date';
    field('status').value = 'all';
    selectedCity = null;
    selectedRadius = 0;
    applyGeoSelection('', '', { closeMenu: true, triggerSearch: false });
    clearCitySelection({ triggerSearch: false });
    subs();
    applyPreset('all', { triggerSearch: false });
    renderActiveChips();
    search();
  });

  // Auto-consulta suave ao alterar filtros
  let autoSearchTimer = null;
  function scheduleSearch() {
    clearTimeout(autoSearchTimer);
    autoSearchTimer = setTimeout(() => search(), 220);
  }

  field('modality').addEventListener('change', () => {
    field('submodality').value = '';
    subs();
    renderActiveChips();
    scheduleSearch();
  });

  for (const fname of ['submodality', 'platform', 'status', 'basis']) {
    field(fname)?.addEventListener('change', () => {
      renderActiveChips();
      scheduleSearch();
    });
  }

  // Sincronia caso Ctrl+K (layout.js) altere os selects ocultos de região/estado/município
  field('region')?.addEventListener('change', () => {
    applyGeoSelection(field('region').value, '', { closeMenu: true, triggerSearch: true });
  });
  field('uf')?.addEventListener('change', () => {
    const uf = field('uf').value;
    applyGeoSelection(uf ? UF_TO_REGION[uf] || '' : field('region').value, uf, { closeMenu: true, triggerSearch: true });
  });
  field('artist')?.addEventListener('input', () => {
    renderActiveChips();
    scheduleSearch();
  });

  renderActiveChips();

  function svg(tag, attrs = {}) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  }

  const project = ([lon, lat]) => [20 + (lon + 75) * 15, 20 + (6 - lat) * 13];

  function map(r) {
    const target = $('map');
    if (!target) return;
    target.replaceChildren();
    const note = el(
      'p',
      geo?.states
        ? 'Mapa da Base Geográfica Nacional com divisas municipais (use o scroll para zoom ou clique em uma cidade/UF).'
        : 'Malha territorial não carregada.'
    );
    note.textContent += ` ${fmt(geo?.total ?? 0)} municípios cadastrados; ${fmt(geo?.coordinates ?? 0)} com coordenadas.`;
    target.append(note);
    const s = svg('svg', {
      viewBox: '0 0 680 570',
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': 'Mapa nacional de eventos'
    });
    if (window.renderRadarMunicipalMesh) {
      window.renderRadarMunicipalMesh(
        s,
        target,
        geo,
        r,
        p => {
          selectCity({ code: p.code, name: p.name, uf: p.uf, region: p.region || UF_TO_REGION[p.uf] || '' }, { triggerSearch: true, syncGeo: true });
        },
        uf => {
          applyGeoSelection(UF_TO_REGION[uf] || '', uf, { closeMenu: true, triggerSearch: false });
          search();
        }
      );
    }
    const maxCity = Math.max(1, ...r.places.map(p => p.value));
    for (const p of r.places.filter(p => p.lat != null)) {
      const [cx, cy] = project([p.lon, p.lat]);
      const c = svg('circle', {
        cx,
        cy,
        r: 4 + 10 * Math.sqrt(p.value / maxCity),
        fill: '#eab308',
        stroke: '#fef08a',
        'fill-opacity': 0.85,
        class: 'city-bubble'
      });
      const t = svg('title');
      t.textContent = `${p.name} / ${p.uf}: ${fmt(p.value)} evento(s)`;
      c.append(t);
      c.addEventListener('click', () => {
        selectCity({ code: p.code, name: p.name, uf: p.uf, region: p.region || UF_TO_REGION[p.uf] || '' }, { triggerSearch: true, syncGeo: true });
      });
      s.append(c);
    }
    target.insertBefore(s, target.querySelector('.radius-summary'));
  }

  function renderMarketGaps(gaps = []) {
    const host = $('market-gaps');
    if (!host) return;
    host.replaceChildren();
    if (!gaps.length) {
      host.append(el('p', 'Nenhuma cidade com eventos no recorte para análise de lacunas.'));
      return;
    }
    for (const g of gaps) {
      const card = el('div', undefined, 'ev-gap-card');
      const h4 = el('h4');
      const cityBtn = el('button', g.city, 'link');
      cityBtn.type = 'button';
      cityBtn.addEventListener('click', () => {
        if ($('clash-city-select')) {
          options($('clash-city-select'), [{ id: g.code, name: g.city }], 'Selecione a cidade...');
          $('clash-city-select').value = g.code;
        }
        activateTab('concurrency');
        runDateClashCheck();
      });
      h4.append(cityBtn, el('span', `${fmt(g.totalEvents)} ev.`, 'ev-tab-badge'));
      card.append(h4);

      if (g.presentModalities?.length) {
        const lblHas = el('small', 'Com oferta anunciada:');
        lblHas.style.color = '#94a3b8';
        const rowHas = el('div', undefined, 'ev-chip-row');
        g.presentModalities.forEach(m => rowHas.append(el('span', m, 'ev-chip ev-chip-has')));
        card.append(lblHas, rowHas);
      }

      if (g.missingModalities?.length) {
        const lblGap = el('small', 'Espaço livre (0 anunciados):');
        lblGap.style.color = '#86efac';
        lblGap.style.display = 'block';
        lblGap.style.marginTop = '7px';
        const rowGap = el('div', undefined, 'ev-chip-row');
        g.missingModalities.slice(0, 5).forEach(m => rowGap.append(el('span', `+ ${m}`, 'ev-chip ev-chip-gap')));
        card.append(lblGap, rowGap);
      }
      host.append(card);
    }
  }

  function pressureBadge(level, count) {
    const cls = level === 'ALTA' ? 'ev-badge ev-badge-red' : level === 'MÉDIA' ? 'ev-badge ev-badge-yellow' : 'ev-badge ev-badge-green';
    return el('span', `${level} (${fmt(count)})`, cls);
  }

  function renderArtistCell(a) {
    const wrap = el('div');
    const b = el('button', a.name, 'link');
    b.type = 'button';
    b.addEventListener('click', () => {
      field('artist').value = a.name;
      renderActiveChips();
      search();
    });
    wrap.append(b);
    if (a.matchedInRadar && a.radarUrl) {
      const link360 = el('a', '★ Radar 360°', 'ev-badge ev-badge-radar');
      link360.href = a.radarUrl;
      link360.title = 'Abrir Ficha 360° deste artista no Radar';
      wrap.append(link360);
    }
    return wrap;
  }

  async function search(keepPage = false) {
    if (!keepPage) offset = 0;
    const n = ++request;
    const message = $('message');
    const resultCount = $('ev-result-count');
    message.className = 'query-status';
    message.textContent = 'Consultando…';
    if (resultCount) resultCount.textContent = 'Consultando…';
    try {
      const p = new URLSearchParams();
      const artistVal = (field('artist')?.value || '').trim();
      const modVal = field('modality')?.value || '';
      const subVal = field('submodality')?.value || '';
      const platVal = field('platform')?.value || '';
      const statusVal = field('status')?.value || 'all';
      const basisVal = field('basis')?.value || 'event_date';
      const startVal = getDateIso('start') || DEFAULT_START;
      const endVal = getDateIso('end') || DEFAULT_END;

      if (startVal > endVal) {
        message.className = 'error';
        message.textContent = 'A data de início deve ser anterior ou igual à data de fim.';
        if (resultCount) resultCount.textContent = 'Período inválido';
        return;
      }

      if (artistVal) p.set('artist', artistVal);
      if (modVal) p.set('modality', modVal);
      if (subVal) p.set('submodality', subVal);
      if (platVal) p.set('platform', platVal);
      if (statusVal) p.set('status', statusVal);
      p.set('basis', basisVal);
      p.set('start', startVal);
      p.set('end', endVal);

      if (selectedCity && selectedRadius > 0) {
        p.set('center', selectedCity.code);
        p.set('radius', String(selectedRadius));
      } else if (selectedCity) {
        p.set('city', selectedCity.code);
        if (field('uf')?.value) p.set('uf', field('uf').value);
        if (field('region')?.value) p.set('region', field('region').value);
      } else {
        if (field('uf')?.value) p.set('uf', field('uf').value);
        if (field('region')?.value) p.set('region', field('region').value);
      }

      p.set('offset', String(offset));
      const r = await get('/api/events/trends?' + p);
      if (n !== request) return;

      if (resultCount) {
        resultCount.textContent = `${fmt(r.total)} ${r.total === 1 ? 'evento' : 'eventos'}`;
      }

      message.textContent = r.total
        ? `${fmt(r.total)} evento(s) único(s) no recorte. ${r.notice}`
        : 'Nenhum evento encontrado neste recorte. Clique em "Tudo" ou importe um lote na aba Catálogo & Ticketeiras.';

      // Atualiza badges das abas
      if ($('badge-hot-dates')) $('badge-hot-dates').textContent = fmt(r.hotDatesCount ?? 0);
      if ($('badge-artists-count')) $('badge-artists-count').textContent = fmt(r.artists.length);
      if ($('badge-catalog-count')) $('badge-catalog-count').textContent = fmt(r.total);

      // KPIs executivos
      const k = $('kpis');
      k.replaceChildren();
      const sb = r.statusBreakdown || { active: r.total, cancelled: 0, postponed: 0, rescheduled: 0, multiPlatformDeduplicated: 0 };
      const activePlatforms = (r.byPlatform || []).filter(x => x.value > 0).length;
      const kpiItems = [
        {
          label: 'Eventos únicos',
          val: fmt(r.total),
          sub: `${fmt(r.listings)} anúncios · ${fmt(r.deduplicatedSavings ?? 0)} dup. removidas`
        },
        {
          label: 'Praças & Modalidades',
          val: `${fmt(r.places.length)} cid.`,
          sub: `${fmt(r.ranking.filter(x => x.value > 0).length)} modalidades · ${fmt((r.venueCapacities || []).length)} locais`
        },
        {
          label: 'Atrações em Turnê',
          val: fmt(r.artists.length),
          sub: `${fmt(r.matchedArtistsCount ?? 0)} vinculadas ao Radar 360°`,
          cls: 'accent-cyan'
        },
        {
          label: 'Datas com Choque (2+)',
          val: fmt(r.hotDatesCount ?? 0),
          sub: 'Mesmo dia e mesma cidade',
          cls: (r.hotDatesCount ?? 0) > 0 ? 'accent-warn' : ''
        },
        {
          label: 'Ciclo de Vida',
          val: `${fmt(sb.active)} ativos`,
          sub: `${fmt((sb.rescheduled || 0) + (sb.postponed || 0))} remarc./adiad. · ${fmt(sb.cancelled)} cancel.`
        },
        {
          label: 'Ticketeiras no Recorte',
          val: `${fmt(activePlatforms)} fontes`,
          sub: 'Com anúncios verificados'
        }
      ];

      for (const item of kpiItems) {
        const d = el('div', undefined, `ev-kpi-card ${item.cls || ''}`.trim());
        d.append(el('span', item.label), el('strong', item.val), el('small', item.sub));
        k.append(d);
      }

      // Aba 1: Mapa, regiões, modalidades, plataformas, lacunas, sazonalidade, estados/cidades
      bars('regions', r.byRegion, row => {
        applyGeoSelection(row.name, '', { closeMenu: true, triggerSearch: false });
        search();
      });
      bars('modality-bars', r.ranking.filter(x => x.value > 0));
      bars('platforms', (r.byPlatform || []).filter(x => x.value > 0));
      renderMarketGaps(r.marketGaps || []);
      bars('calendar', r.seasonality);
      bars('states', r.byState, row => {
        applyGeoSelection(UF_TO_REGION[row.name] || '', row.name, { closeMenu: true, triggerSearch: false });
        search();
      });
      bars('cities', r.byCity.slice(0, 20));
      map(r);

      // Aba 2: Concorrência de datas & locais
      table(
        'date-concurrency',
        ['Data de Realização', 'Cidade / UF', 'Pressão', 'Anúncios', 'Modalidades', 'Exemplos na Data', 'Ação'],
        (r.dateConcurrency || []).map(x => {
          const simBtn = el('button', 'Simular Data', 'ev-mini-btn');
          simBtn.type = 'button';
          simBtn.addEventListener('click', () => {
            if ($('clash-city-select') && x.municipality_code) {
              options($('clash-city-select'), [{ id: x.municipality_code, name: x.city }], 'Selecione a cidade...');
              $('clash-city-select').value = x.municipality_code;
            }
            if ($('clash-date')) $('clash-date').value = x.date;
            runDateClashCheck();
            $('date-clash-simulator')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          return [
            x.date,
            x.city,
            pressureBadge(x.pressure || (x.eventsCount >= 2 ? 'MÉDIA' : 'BAIXA'), x.eventsCount),
            x.listingsCount,
            x.modalities,
            x.sampleTitles,
            simBtn
          ];
        })
      );

      table(
        'venue-capacities',
        ['Local / Casa de Shows', 'Cidade / UF', 'Eventos no Recorte', 'Capacidade Comprovada', 'Referência / Classificação'],
        (r.venueCapacities || []).map(x => [
          x.venue,
          x.city,
          x.eventsCount,
          x.verifiedCapacity ? fmt(x.verifiedCapacity) + ' lugares' : 'Sob consulta',
          x.capacitySource
        ])
      );

      // Aba 3: Atrações & Modalidades
      table(
        'artists',
        ['Artista / atração', 'Eventos únicos', 'Cidades', 'Plataformas', 'Próxima Data', 'Praças'],
        r.artists.map(a => [renderArtistCell(a), a.value, a.cities, a.platforms, a.nextDate || '—', a.citiesList || '—'])
      );

      table(
        'artist-city-recurrence',
        ['Atração', 'Cidade / UF', 'Recorrência (Eventos)', 'Datas observadas'],
        (r.artistCityRecurrence || []).map(x => [x.artist, x.city, x.eventsCount, x.dates])
      );

      table(
        'modalities',
        ['Modalidade', 'Eventos únicos', 'Período anterior', 'Variação observada'],
        r.ranking.map(a => [
          a.name,
          a.value,
          a.previous,
          a.growth_pct == null || $('data-scope').dataset.manual === 'yes' ? '—' : a.growth_pct.toFixed(1) + '%'
        ])
      );

      table(
        'modality-regions',
        ['Região', 'Modalidade', 'Eventos únicos'],
        r.byModalityRegion.map(a => [a.region, a.name, a.value])
      );

      bars('submodalities', r.subcategories);

      // Aba 4: Catálogo deduplicado
      table(
        'events',
        ['Evento Único', 'Atrações', 'Cidade & Local (Capacidade)', 'Realização', 'Situação (Ciclo)', 'Modalidade & Ingressos', 'Anúncios / Fontes'],
        r.items.map(e => {
          const links = el('div');
          for (const source of e.sources) {
            const a = el('a', `${source.platform_id} · ${source.status}`);
            a.href = source.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            links.append(a, el('br'));
          }
          const artistWrap = el('div');
          if (e.artists.length) {
            const matchedByName = new Map((e.matchedTalents || []).map(m => [m.name, m.talentId]));
            e.artists.forEach((name, idx) => {
              if (idx > 0) artistWrap.append(document.createTextNode(', '));
              const tid = matchedByName.get(name);
              if (tid) {
                const a360 = el('a', `${name} ★`, 'link');
                a360.href = `/?talent=${encodeURIComponent(tid)}`;
                a360.title = 'Abrir Ficha 360° no Radar';
                artistWrap.append(a360);
              } else {
                artistWrap.append(document.createTextNode(name));
              }
            });
          } else {
            artistWrap.textContent = 'Não informada';
          }
          const capTxt = e.verifiedCapacity ? ` (${fmt(e.verifiedCapacity)} lug.)` : '';
          return [
            e.title,
            artistWrap,
            `${e.city_name}/${e.uf} · ${e.venue}${capTxt}`,
            e.event_date,
            e.lifecycleStatus || 'Ativo',
            `${e.modality_name} · ${e.ticketPriceInfo || 'Ver lote na fonte'}`,
            links
          ];
        })
      );

      total = r.total;
      $('page').textContent = r.total ? `${fmt(offset + 1)}–${fmt(Math.min(offset + r.pageSize, r.total))} de ${fmt(r.total)}` : '0 eventos';
      $('prev').disabled = offset === 0;
      $('next').disabled = offset + r.pageSize >= r.total;

      // Pré-popula o seletor de cidade do Verificador de Choque com as cidades do recorte se vazio
      const clashSel = $('clash-city-select');
      if (clashSel && clashSel.options.length <= 1 && r.places.length) {
        options(
          clashSel,
          r.places.map(pl => ({ id: pl.code, name: `${pl.name} / ${pl.uf}` })),
          'Selecione a cidade...'
        );
        clashSel.value = r.places[0].code;
      }
    } catch (e) {
      if (n === request) {
        message.className = 'error';
        message.textContent = e.message + ' — resultados anteriores não atualizados.';
        if (resultCount) resultCount.textContent = 'Erro na consulta';
      }
    }
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    search();
  });

  $('prev').addEventListener('click', () => {
    offset = Math.max(0, offset - 100);
    search(true);
  });
  $('next').addEventListener('click', () => {
    if (offset + 100 < total) {
      offset += 100;
      search(true);
    }
  });

  // Verificador de Choque de Datas (/api/events/date-check)
  let clashSearchTimer = null;
  $('clash-city-search')?.addEventListener('input', () => {
    clearTimeout(clashSearchTimer);
    clashSearchTimer = setTimeout(async () => {
      try {
        const q = $('clash-city-search').value.trim();
        const rows = await get('/api/events/municipalities?' + new URLSearchParams({ q }));
        options(
          $('clash-city-select'),
          rows.map(r => ({ id: r.code, name: `${r.name} / ${r.uf}` })),
          'Selecione a cidade...'
        );
        if (rows.length) $('clash-city-select').value = rows[0].code;
      } catch {}
    }, 250);
  });

  async function runDateClashCheck() {
    const city = $('clash-city-select')?.value || '';
    const dateVal = $('clash-date')?.value || '';
    const win = $('clash-window')?.value || '7';
    const rad = $('clash-radius')?.value || '80';
    const box = $('clash-result');
    if (!box) return;
    if (!city || !dateVal) {
      box.hidden = false;
      box.className = 'ev-clash-result';
      box.replaceChildren(el('p', 'Selecione a cidade e a data pretendida para verificar a concorrência.'));
      return;
    }
    box.hidden = false;
    box.className = 'ev-clash-result';
    box.replaceChildren(el('p', 'Analisando concorrência na praça e no raio regional…'));
    try {
      const qs = new URLSearchParams({ city, date: dateVal, window: win, radius: rad });
      const d = await get('/api/events/date-check?' + qs);
      box.className = `ev-clash-result verdict-${d.verdict}`;
      box.replaceChildren();

      const head = el('div', undefined, 'ev-verdict-head');
      const badgeCls =
        d.verdict === 'livre' ? 'ev-badge ev-badge-green' : d.verdict === 'atencao' ? 'ev-badge ev-badge-yellow' : 'ev-badge ev-badge-red';
      const titleGroup = el('div');
      titleGroup.append(
        el('span', d.verdictLabel, badgeCls),
        document.createTextNode(`  ${d.origin.name}/${d.origin.uf} · ${d.date} (±${d.windowDays}d · raio ${d.radiusKm} km)`)
      );
      const plLink = el('a', 'Abrir no Simulador P&L →', 'ev-secondary-btn');
      plLink.href = `/commercial.html?city=${encodeURIComponent(d.origin.name)}`;
      head.append(titleGroup, plLink);
      box.append(head);

      const rec = el('p', d.recommendation);
      rec.style.margin = '4px 0 10px';
      box.append(rec);

      const lists = [
        ['No mesmo dia na cidade', d.sameDay],
        [`Na mesma janela (±${d.windowDays} dias) na cidade`, d.sameWeekCity],
        [`No raio regional de ${d.radiusKm} km`, d.nearbyRadius]
      ];
      for (const [label, arr] of lists) {
        if (!arr.length) continue;
        const h = el('strong', `${label} (${arr.length}):`);
        h.style.display = 'block';
        h.style.marginTop = '8px';
        h.style.color = '#e9d5ff';
        const ul = el('ul');
        ul.style.margin = '4px 0';
        ul.style.paddingLeft = '18px';
        for (const ev of arr) {
          const distTxt = ev.distanceKm ? ` · ${ev.distanceKm} km` : '';
          ul.append(el('li', `${ev.event_date} — ${ev.title} (${ev.venue}, ${ev.city}${distTxt}) · ${ev.modality}`));
        }
        box.append(h, ul);
      }
      const foot = el('small', d.notice);
      foot.style.color = '#94a3b8';
      box.append(foot);
    } catch (e) {
      box.replaceChildren(el('p', e.message));
    }
  }

  $('clash-form')?.addEventListener('submit', e => {
    e.preventDefault();
    runDateClashCheck();
  });

  // Importador Direto CSV / JSON (/api/events/import-batch)
  $('imp-file')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      if ($('imp-text')) $('imp-text').value = txt;
      if ($('imp-msg')) $('imp-msg').textContent = `Arquivo "${file.name}" carregado (${fmt(txt.length)} caracteres). Clique em Importar.`;
    } catch (err) {
      if ($('imp-msg')) $('imp-msg').textContent = 'Erro ao ler arquivo: ' + err.message;
    }
  });

  $('ev-import-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('imp-submit-btn');
    const msg = $('imp-msg');
    const raw = ($('imp-text')?.value || '').trim();
    const platform = $('imp-platform')?.value || '';
    const observed_on = $('imp-observed-on')?.value || day(Date.now());
    const source = ($('imp-source')?.value || '').trim() || `Importação direta (${platform})`;
    const acceptChanges = Boolean($('imp-accept-changes')?.checked);

    if (!raw) {
      msg.textContent = 'Selecione um arquivo CSV/JSON ou cole os dados antes de importar.';
      msg.style.color = '#fca5a5';
      return;
    }

    btn.disabled = true;
    msg.style.color = '#38bdf8';
    msg.textContent = 'Validando IBGE e importando lote…';

    try {
      let payload = { platform, observed_on, source, acceptChanges };
      if (raw.startsWith('{') || raw.startsWith('[')) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          payload.items = parsed;
        } else {
          payload.platform = platform || parsed.platform || '';
          payload.observed_on = parsed.observed_on || observed_on;
          payload.source = parsed.source || source;
          payload.items = parsed.items;
        }
      } else {
        payload.csv = raw;
      }

      const r = await fetch('/api/events/import-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || `Falha na importação (HTTP ${r.status})`);

      msg.style.color = '#4ade80';
      msg.textContent = '✓ ' + (d.message || `${d.imported} evento(s) importado(s).`);
      if ($('imp-text')) $('imp-text').value = '';
      if ($('imp-file')) $('imp-file').value = '';
      await Promise.all([status(), conflicts(), search()]);
    } catch (err) {
      msg.style.color = '#fca5a5';
      msg.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  // Central de Conectores Automáticos (SerpAPI Google Events, Ticketmaster, Setlist.fm, Disk Ingressos, Sympla)
  async function loadConnectorsPanel() {
    const section = $('ev-connectors-section');
    const grid = $('ev-connectors-grid');
    if (!section || !grid) return;
    try {
      const data = await get('/api/events/connectors/status');
      section.hidden = false;
      if ($('ev-conn-autosync')) $('ev-conn-autosync').checked = Boolean(data.autoSyncEnabled);
      if ($('ev-conn-interval')) $('ev-conn-interval').value = String(data.intervalHours || 24);
      renderConnectorsGrid(data.connectors || []);
    } catch (err) {
      section.hidden = false;
      const errMsg = el('p', `Não foi possível carregar os conectores (${err?.message || 'verifique se está logado como Administrador'}).`);
      errMsg.style.color = '#fca5a5';
      const retryBtn = el('button', '↻ Tentar novamente', 'ev-mini-btn');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => loadConnectorsPanel());
      grid.replaceChildren(errMsg, retryBtn);
    }
  }

  function renderConnectorsGrid(list) {
    const grid = $('ev-connectors-grid');
    if (!grid) return;
    grid.replaceChildren();
    for (const c of list) {
      const card = el('div', undefined, `ev-conn-card ${c.configured ? 'is-configured' : ''}`.trim());
      const top = el('div', undefined, 'ev-conn-top');
      const titleBox = el('div');
      titleBox.append(el('h3', c.name), el('span', c.badge, 'ev-tab-badge'));
      const stateBadge = el(
        'span',
        c.configured ? (c.enabled ? '● Ativo' : '● Configurado') : '○ Pendente',
        c.configured ? 'ev-badge ev-badge-green' : 'ev-badge ev-badge-yellow'
      );
      top.append(titleBox, stateBadge);
      card.append(top);
      card.append(el('p', c.description, 'ev-conn-desc'));

      const fields = el('div', undefined, 'ev-conn-fields');
      const enableLbl = el('label');
      enableLbl.style.flexDirection = 'row';
      enableLbl.style.alignItems = 'center';
      enableLbl.style.gap = '6px';
      const enableChk = el('input');
      enableChk.type = 'checkbox';
      enableChk.checked = Boolean(c.enabled);
      enableLbl.append(enableChk, document.createTextNode('Incluir na coleta automática agendada'));
      fields.append(enableLbl);

      let keyInp = null;
      let urlInp = null;
      let citiesInp = null;
      let queryTplInp = null;
      let htichipsSel = null;
      let maxPagesInp = null;
      let limitInp = null;

      if (c.id === 'diskingressos') {
        const uLbl = el('label', 'URL HTTPS oficial do Feed JSON');
        urlInp = el('input');
        urlInp.type = 'url';
        urlInp.placeholder = 'https://api.diskingressos.com.br/feeds/events.json';
        urlInp.value = c.feedUrl || '';
        uLbl.append(urlInp);
        fields.append(uLbl);

        const tLbl = el('label', c.keyMasked ? `Bearer Token (atual: ${c.keyMasked})` : 'Bearer Token (opcional)');
        keyInp = el('input');
        keyInp.type = 'password';
        keyInp.autocomplete = 'off';
        keyInp.placeholder = 'Cole novo token se o feed exigir autenticação';
        tLbl.append(keyInp);
        fields.append(tLbl);
      } else {
        const kLbl = el('label', c.keyMasked ? `Chave / Token API (atual: ${c.keyMasked})` : 'Chave / Token API');
        keyInp = el('input');
        keyInp.type = 'password';
        keyInp.autocomplete = 'off';
        keyInp.placeholder = c.configured ? 'Deixe vazio para manter a chave atual' : 'Cole a chave oficial aqui...';
        kLbl.append(keyInp);
        fields.append(kLbl);
      }

      if (c.id === 'serpapi') {
        const cLbl = el('label', 'Praças monitoradas (Cidade/UF separadas por vírgula)');
        citiesInp = el('textarea');
        citiesInp.rows = 2;
        citiesInp.value = (c.cities || []).join(', ');
        cLbl.append(citiesInp);
        fields.append(cLbl);

        const qLbl = el('label', 'Consulta (q) — use {cidade} para preencher a praça');
        queryTplInp = el('input');
        queryTplInp.type = 'text';
        queryTplInp.placeholder = 'shows e festas em {cidade}';
        queryTplInp.value = c.queryTemplate || 'shows e festas em {cidade}';
        qLbl.append(queryTplInp);
        fields.append(qLbl);

        const hLbl = el('label', 'Janela de data (htichips)');
        htichipsSel = el('select');
        for (const [val, text] of [
          ['date:month', 'Este mês (date:month)'],
          ['date:next_month', 'Próximo mês (date:next_month)'],
          ['date:week', 'Esta semana (date:week)'],
          ['date:next_week', 'Próxima semana (date:next_week)'],
          ['date:weekend', 'Fim de semana (date:weekend)'],
          ['date:today', 'Hoje (date:today)'],
          ['', 'Sem filtro de janela']
        ]) {
          const opt = new Option(text, val);
          if ((c.htichips ?? 'date:month') === val) opt.selected = true;
          htichipsSel.append(opt);
        }
        hLbl.append(htichipsSel);
        fields.append(hLbl);

        const pLbl = el('label', 'Páginas por praça (start: 0, 10, 20... — 1 a 5)');
        maxPagesInp = el('input');
        maxPagesInp.type = 'number';
        maxPagesInp.min = '1';
        maxPagesInp.max = '5';
        maxPagesInp.value = String(c.maxPages || 1);
        pLbl.append(maxPagesInp);
        fields.append(pLbl);
      }

      if (c.id === 'setlistfm') {
        const lLbl = el('label', 'Artistas do Radar consultados por ciclo (1–30)');
        limitInp = el('input');
        limitInp.type = 'number';
        limitInp.min = '1';
        limitInp.max = '30';
        limitInp.value = String(c.artistLimit || 12);
        lLbl.append(limitInp);
        fields.append(lLbl);
      }

      card.append(fields);

      const statusLine = el('div', undefined, 'ev-conn-status');
      const setStatus = (txt, color = '#cbd5e1') => {
        statusLine.textContent = txt;
        statusLine.style.color = color;
      };
      if (c.lastSummary) {
        const dt = c.lastRunAt ? new Date(c.lastRunAt).toLocaleString('pt-BR') : '';
        setStatus(`${dt ? dt + ' · ' : ''}${c.lastSummary}`, c.lastStatus === 'error' ? '#fca5a5' : '#86efac');
      } else {
        setStatus('Nenhuma execução registrada ainda.');
      }

      const actions = el('div', undefined, 'ev-conn-actions');
      const saveBtn = el('button', 'Salvar', 'ev-mini-btn');
      saveBtn.type = 'button';
      const testBtn = el('button', 'Testar', 'ev-mini-btn');
      testBtn.type = 'button';
      const runBtn = el('button', '⚡ Coletar Agora', 'ev-mini-btn');
      runBtn.type = 'button';

      const buildPatch = () => {
        const patch = { enabled: enableChk.checked };
        if (c.id === 'diskingressos') {
          patch.feedUrl = urlInp.value.trim();
          if (keyInp.value.trim()) patch.bearerToken = keyInp.value.trim();
        } else if (c.id === 'sympla') {
          if (keyInp.value.trim()) patch.apiToken = keyInp.value.trim();
        } else {
          if (keyInp.value.trim()) patch.apiKey = keyInp.value.trim();
        }
        if (citiesInp) patch.cities = citiesInp.value;
        if (queryTplInp) patch.queryTemplate = queryTplInp.value.trim();
        if (htichipsSel) patch.htichips = htichipsSel.value;
        if (maxPagesInp) patch.maxPages = Number(maxPagesInp.value) || 1;
        if (limitInp) patch.artistLimit = Number(limitInp.value) || 12;
        return { connectors: { [c.id]: patch } };
      };

      const saveConfig = async () => {
        const r = await fetch('/api/events/connectors/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildPatch())
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw Error(d.error || `HTTP ${r.status}`);
        return d;
      };

      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        setStatus('Salvando configuração segura…', '#38bdf8');
        try {
          const d = await saveConfig();
          setStatus('✓ Configuração salva no cofre seguro.', '#4ade80');
          renderConnectorsGrid(d.connectors || []);
        } catch (err) {
          setStatus(err.message, '#fca5a5');
          saveBtn.disabled = false;
        }
      });

      testBtn.addEventListener('click', async () => {
        testBtn.disabled = true;
        runBtn.disabled = true;
        setStatus('Salvando e testando conexão oficial…', '#38bdf8');
        try {
          await saveConfig();
          const r = await fetch('/api/events/connectors/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ connectorId: c.id })
          });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw Error(d.error || `HTTP ${r.status}`);
          setStatus('✓ ' + (d.summary || 'Conexão OK'), '#4ade80');
          if (d.status?.connectors) renderConnectorsGrid(d.status.connectors);
        } catch (err) {
          setStatus('✕ ' + err.message, '#fca5a5');
          testBtn.disabled = false;
          runBtn.disabled = false;
        }
      });

      runBtn.addEventListener('click', async () => {
        runBtn.disabled = true;
        testBtn.disabled = true;
        setStatus('Coletando eventos reais e deduplicando…', '#38bdf8');
        try {
          await saveConfig();
          const r = await fetch('/api/events/connectors/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ connectorId: c.id })
          });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw Error(d.error || `HTTP ${r.status}`);
          setStatus('✓ ' + (d.summary || `${d.imported} evento(s) coletado(s)`), '#4ade80');
          if (d.status?.connectors) renderConnectorsGrid(d.status.connectors);
          await Promise.all([search(), status(), conflicts()]);
        } catch (err) {
          setStatus('✕ ' + err.message, '#fca5a5');
          runBtn.disabled = false;
          testBtn.disabled = false;
        }
      });

      actions.append(saveBtn, testBtn, runBtn);
      if (c.docsUrl) {
        const docA = el('a', 'Obter chave ↗', 'ev-mini-btn');
        docA.href = c.docsUrl;
        docA.target = '_blank';
        docA.rel = 'noopener noreferrer';
        docA.style.textDecoration = 'none';
        actions.append(docA);
      }
      card.append(actions, statusLine);
      grid.append(card);
    }
  }

  $('ev-conn-save-schedule')?.addEventListener('click', async () => {
    const msg = $('ev-conn-schedule-msg');
    if (msg) msg.textContent = 'Salvando…';
    try {
      const r = await fetch('/api/events/connectors/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoSyncEnabled: Boolean($('ev-conn-autosync')?.checked),
          intervalHours: Number($('ev-conn-interval')?.value || 24)
        })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || `HTTP ${r.status}`);
      if (msg) {
        msg.style.color = '#4ade80';
        msg.textContent = d.autoSyncEnabled ? `✓ Ciclo automático ativo (${d.intervalHours}h)` : '✓ Ciclo automático pausado';
      }
    } catch (err) {
      if (msg) {
        msg.style.color = '#fca5a5';
        msg.textContent = err.message;
      }
    }
  });

  // Central de Sincronização & Conflitos com ação real
  async function status() {
    try {
      const [data, platforms] = await Promise.all([get('/api/operations/status'), get('/api/events/platforms')]);
      $('worker').textContent = (data.workerRecent ? 'Agendador ativo. ' : 'Agendador pronto (aguardando fontes automáticas habilitadas). ') + data.notice;

      const activeRows = [];
      const inactiveRows = [];
      for (const p of platforms) {
        const jobs = data.jobs.filter(j => j.kind === 'events' && j.provider === p.id && j.enabled);
        const hasActivity = jobs.length > 0 || Number(p.imports || 0) > 0 || Number(p.active_events || 0) > 0;
        const row = [
          p.name,
          fmt(p.active_events || 0),
          p.last_import || '—',
          p.imports,
          jobs.length ? jobs.map(j => j.state ?? 'Aguardando').join(', ') : Number(p.imports || 0) > 0 ? 'Importação manual / lote' : 'Pronta para conectar',
          jobs.map(j => j.summary ?? '').filter(Boolean).join('; ') || (Number(p.active_events || 0) > 0 ? 'Dados ativos no catálogo' : 'Disponível via API ou Importador CSV/JSON')
        ];
        if (hasActivity) activeRows.push(row);
        else inactiveRows.push(row);
      }

      table(
        'sources',
        ['Ticketeira', 'Eventos Ativos', 'Última importação', 'Lotes', 'Estado', 'Resumo'],
        activeRows,
        'Nenhuma ticketeira com coleta ativa ainda. Use o Importador CSV/JSON acima ou habilite um conector.'
      );
      table(
        'inactive-sources',
        ['Ticketeira', 'Eventos Ativos', 'Última importação', 'Lotes', 'Estado', 'Resumo'],
        inactiveRows,
        'Todas as ticketeiras possuem atividade.'
      );
      if ($('inactive-sources-summary')) {
        $('inactive-sources-summary').textContent = `Outras ${inactiveRows.length} ticketeiras prontas para conectar (API oficial ou Upload CSV/JSON)`;
      }

      table(
        'audience-jobs',
        ['Mídia', 'Tarefa', 'Estado', 'Última coleta', 'Resumo'],
        data.jobs
          .filter(j => j.kind === 'audience')
          .map(j => [j.provider, j.id, j.enabled ? j.state ?? 'Aguardando' : 'Não habilitada', j.finished_at ?? '—', j.summary ?? '—'])
      );

      const a = $('alerts');
      a.replaceChildren();
      for (const x of data.alerts.filter(x => ['collection', 'trend'].includes(x.kind))) {
        a.append(el('p', `${x.day} · ${x.message} — ${x.subject}`));
      }
      if (!a.children.length) a.append(el('p', 'Nenhum alerta de tendência ou coleta no momento.'));
    } catch (e) {
      $('worker').textContent = e.message;
    }
  }

  async function resolveConflict(row, action) {
    try {
      const r = await fetch('/api/events/conflicts/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform_id: row.platform_id,
          external_id: row.external_id,
          proposed_id: row.proposed_id,
          action
        })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || `Erro HTTP ${r.status}`);
      await Promise.all([conflicts(), search(), status()]);
    } catch (e) {
      $('sync-msg').textContent = e.message;
    }
  }

  async function conflicts() {
    try {
      const rows = await get('/api/events/conflicts');
      table(
        'conflicts',
        ['Fonte', 'ID externo', 'Título atualizado', 'Data proposta', 'Observação', 'Ação'],
        rows.map(r => {
          const actions = el('div', undefined, 'ev-conflict-actions');
          const okBtn = el('button', '✓ Aprovar', 'ev-mini-btn');
          okBtn.type = 'button';
          okBtn.addEventListener('click', () => resolveConflict(r, 'approve'));
          const delBtn = el('button', '✕ Descartar', 'ev-mini-btn danger');
          delBtn.type = 'button';
          delBtn.addEventListener('click', () => resolveConflict(r, 'dismiss'));
          actions.append(okBtn, delBtn);
          return [r.platform_id, r.external_id, r.proposed_title, r.event_date, r.observed_on, actions];
        }),
        'Nenhuma alteração pendente de revisão.'
      );
    } catch (e) {
      $('conflicts').textContent = e.message;
    }
  }

  let wasSyncing = false;
  $('refresh').addEventListener('click', async () => {
    await Promise.all([status(), conflicts()]);
  });

  $('sync').addEventListener('click', async () => {
    const b = $('sync');
    b.disabled = true;
    $('sync-msg').textContent = 'Solicitando sincronização…';
    try {
      const r = await fetch('/api/operations/sync', { method: 'POST', headers: { 'X-Radar-Action': 'sync' } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || `Não foi possível iniciar (HTTP ${r.status})`);
      wasSyncing = true;
      await poll();
    } catch (e) {
      $('sync-msg').textContent = e.message;
      b.disabled = false;
    }
  });

  async function poll() {
    try {
      const r = await get('/api/operations/status');
      $('sync').disabled = r.syncing;
      if (r.syncing) {
        wasSyncing = true;
        $('sync-msg').textContent = 'Sincronização em execução. Acompanhe os estados na central.';
      } else if (wasSyncing) {
        wasSyncing = false;
        $('sync-msg').textContent =
          r.lastSync?.error ??
          (r.lastSync?.runs?.length
            ? 'Sincronização encerrada. Confira os resultados por fonte.'
            : 'Nenhuma tarefa elegível no momento.');
        await Promise.all([status(), conflicts(), search()]);
      }
    } catch (e) {
      $('sync').disabled = false;
      $('sync-msg').textContent = e.message;
    }
  }

  setInterval(status, 60000);
  setInterval(poll, 3000);
  conflicts();

  (async () => {
    try {
      const [p, m, g] = await Promise.all([
        get('/api/events/platforms'),
        get('/api/radar/modalities'),
        get('/api/radar/geography')
      ]);
      mods = m;
      geo = g;
      const manual = p.reduce((sum, x) => sum + Number(x.manual_records ?? 0), 0);
      const totalImports = p.reduce((sum, x) => sum + Number(x.imports ?? 0), 0);
      const activeWithData = p.filter(x => Number(x.active_events ?? 0) > 0).length;
      $('data-scope').dataset.manual = manual && totalImports <= 4 ? 'yes' : 'no';
      if (manual && totalImports <= 4) {
        $('ev-scope-wrap')?.classList.add('is-manual');
        $('data-scope').textContent = `Cobertura inicial (${activeWithData} fontes com ${manual} anúncios de referência). Importe lotes CSV/JSON da Disk Ingressos ou conecte novas APIs na aba Catálogo & Ticketeiras para expandir a cobertura ao vivo.`;
      } else {
        $('data-scope').textContent = `Cobertura ativa em ${activeWithData} ticketeira(s) com ${totalImports} lote(s) importado(s). Falta de registros em uma praça não implica ausência no mercado.`;
      }
      options(field('platform'), p, 'Todas');
      options($('imp-platform'), p, 'Selecione a ticketeira...');
      if ($('imp-platform') && [...$('imp-platform').options].some(o => o.value === 'diskingressos')) {
        $('imp-platform').value = 'diskingressos';
      }
      options(field('modality'), m, 'Todas');
      subs();
      if (window.location.search && window.location.search.length > 1) {
        await applyFilterSnapshot(parseSnapshotFromQuery(window.location.search), { triggerSearch: false });
      } else {
        renderActiveChips();
      }
      await Promise.all([search(), status(), loadConnectorsPanel(), loadSavedViews()]);
    } catch (e) {
      $('message').textContent = e.message;
      await Promise.all([status(), loadConnectorsPanel(), loadSavedViews()]);
    }
  })();
})();
