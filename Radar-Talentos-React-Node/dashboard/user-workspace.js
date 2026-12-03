'use strict';
(() => {
  if (window.RadarUserWorkspace) return;

  const STATUS_WATCHLIST = [
    ['monitorando', 'Monitorando'],
    ['alta_prioridade', 'Alta Prioridade'],
    ['em_negociacao', 'Em Negociação'],
    ['observacao', 'Observação'],
    ['contratado', 'Contratado']
  ];

  const STATUS_OPP = [
    ['aberta', 'Aberta'],
    ['em_prospeccao', 'Em Prospecção'],
    ['negociacao', 'Negociação'],
    ['convertida', 'Convertida'],
    ['arquivada', 'Arquivada']
  ];

  const LIST_COLORS = ['#38bdf8', '#a855f7', '#22c55e', '#f59e0b', '#ec4899', '#ef4444', '#14b8a6', '#eab308'];

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  const fmtBRL = v => {
    const num = Number(v || 0);
    return 'R$ ' + Math.round(num).toLocaleString('pt-BR');
  };

  const fmtDate = iso => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    } catch {
      return String(iso).slice(0, 10);
    }
  };

  function ensureStyles() {
    if (document.getElementById('radar-workspace-styles')) return;
    const style = document.createElement('style');
    style.id = 'radar-workspace-styles';
    style.textContent = `
      .radar-ws-trigger{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(168,85,247,.55);background:linear-gradient(135deg,rgba(88,28,135,.45),rgba(14,116,144,.32));color:#f5eeff;font-size:11.5px;font-weight:700;cursor:pointer;transition:transform .12s ease,border-color .15s ease,box-shadow .15s ease}
      .radar-ws-trigger:hover{border-color:#38bdf8;box-shadow:0 0 12px rgba(56,189,248,.28);transform:translateY(-1px)}
      .radar-ws-badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#38bdf8;color:#082f49;font-size:10px;font-weight:800}
      #radar-user-workspace-modal,#radar-shortlist-picker-modal{width:min(980px,95vw);max-height:90vh;padding:0;border:1px solid rgba(168,85,247,.42);border-radius:16px;background:#0b0718;color:#f5eeff;box-shadow:0 24px 64px rgba(0,0,0,.72)}
      #radar-shortlist-picker-modal{width:min(520px,94vw)}
      #radar-user-workspace-modal::backdrop,#radar-shortlist-picker-modal::backdrop{background:rgba(4,2,12,.78);backdrop-filter:blur(4px)}
      .rws-shell{display:flex;flex-direction:column;max-height:90vh}
      .rws-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:16px 20px 12px;border-bottom:1px solid rgba(168,85,247,.22);background:linear-gradient(180deg,rgba(88,28,135,.22),rgba(11,7,24,0))}
      .rws-head h2{margin:3px 0 2px;font-size:18px;color:#fff}
      .rws-head p{margin:0;font-size:12px;color:#bca8dc}
      .rws-tabs{display:flex;gap:6px;flex-wrap:wrap;padding:10px 20px;border-bottom:1px solid rgba(168,85,247,.18);background:rgba(18,10,36,.72)}
      .rws-tab{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:8px;border:1px solid rgba(168,85,247,.25);background:rgba(255,255,255,.03);color:#d8ccf0;font-size:12px;font-weight:600;cursor:pointer}
      .rws-tab[aria-selected="true"]{background:linear-gradient(135deg,#7e22ce,#0284c7);border-color:#38bdf8;color:#fff}
      .rws-tab .rws-cnt{font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(0,0,0,.32)}
      .rws-body{padding:16px 20px 20px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;min-height:320px}
      .rws-card{border:1px solid rgba(168,85,247,.24);border-radius:12px;padding:12px 14px;background:rgba(24,14,44,.62);display:flex;flex-direction:column;gap:8px}
      .rws-row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
      .rws-title{font-size:14px;font-weight:700;color:#fff}
      .rws-sub{font-size:11.5px;color:#bca8dc}
      .rws-input,.rws-select,.rws-textarea{background:#120a24;border:1px solid rgba(168,85,247,.32);border-radius:8px;color:#f5eeff;padding:6px 10px;font-size:12px;font-family:inherit}
      .rws-textarea{width:100%;min-height:54px;resize:vertical}
      .rws-btn{height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(168,85,247,.38);background:rgba(126,34,206,.24);color:#f5eeff;font-size:11.5px;font-weight:600;cursor:pointer}
      .rws-btn:hover{border-color:#38bdf8;background:rgba(2,132,199,.32)}
      .rws-btn.primary{background:linear-gradient(135deg,#7e22ce,#0284c7);border-color:#38bdf8;color:#fff}
      .rws-btn.danger{border-color:rgba(239,68,68,.5);background:rgba(127,29,29,.28);color:#fecaca}
      .rws-empty{padding:26px 16px;text-align:center;border:1px dashed rgba(168,85,247,.32);border-radius:12px;color:#bca8dc;font-size:12.5px}
      .rws-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
      .rws-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(56,189,248,.14);border:1px solid rgba(56,189,248,.35);color:#bae6fd}
      .rws-pill.ok{background:rgba(34,197,94,.14);border-color:rgba(34,197,94,.4);color:#bbf7d0}
      .rws-pill.off{background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.35);color:#fecaca}
      .rws-color-dot{width:18px;height:18px;border-radius:999px;border:2px solid transparent;cursor:pointer;padding:0}
      .rws-color-dot[aria-pressed="true"]{border-color:#fff;transform:scale(1.12)}
      .rws-toast{position:fixed;right:18px;bottom:18px;z-index:99999;padding:10px 14px;border-radius:10px;border:1px solid rgba(56,189,248,.55);background:#0f172a;color:#f8fafc;font-size:12.5px;font-weight:600;box-shadow:0 12px 32px rgba(0,0,0,.55);max-width:360px}
      @media(max-width:640px){.rws-head,.rws-tabs,.rws-body{padding-left:12px;padding-right:12px}.rws-grid{grid-template-columns:1fr}}
    `;
    document.head.append(style);
  }

  function showToast(text, isError = false) {
    ensureStyles();
    const t = el('div', 'rws-toast', text);
    if (isError) t.style.borderColor = '#ef4444';
    document.body.append(t);
    setTimeout(() => t.remove(), 3400);
  }

  let workspaceData = null;
  let activeTab = 'watchlist';
  let wsDialog = null;
  let triggerBtn = null;
  let triggerBadge = null;

  async function apiJson(url, method = 'GET', body = null) {
    const opts = { method, cache: 'no-store', headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(url, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Erro HTTP ${r.status}`);
    return data;
  }

  function updateTriggerBadge() {
    if (!triggerBadge) return;
    const total = Number(workspaceData?.counts?.total || 0);
    triggerBadge.textContent = total > 99 ? '99+' : String(total);
    triggerBadge.hidden = total === 0;
  }

  function ensureTriggerButton() {
    ensureStyles();
    if (triggerBtn && document.body.contains(triggerBtn)) return;
    const authChip = document.getElementById('radar-user-auth-chip');
    const host = authChip?.parentElement || document.querySelector('.topbar-actions') || document.querySelector('.topbar');
    if (!host) return;
    const existing = document.getElementById('radar-user-workspace-btn');
    if (existing) {
      triggerBtn = existing;
      triggerBadge = existing.querySelector('.radar-ws-badge');
      return;
    }
    triggerBtn = el('button', 'radar-ws-trigger');
    triggerBtn.id = 'radar-user-workspace-btn';
    triggerBtn.type = 'button';
    triggerBtn.title = 'Abrir Meu Espaço Pessoal (Monitorados, Listas, Simulações P&L, Pipeline e Preferências salvas no seu login)';
    triggerBtn.append(el('span', null, '📁 Meu Espaço'));
    triggerBadge = el('span', 'radar-ws-badge', '0');
    triggerBadge.hidden = true;
    triggerBtn.append(triggerBadge);
    triggerBtn.addEventListener('click', () => openWorkspace(activeTab));
    if (authChip) {
      host.insertBefore(triggerBtn, authChip);
    } else {
      host.append(triggerBtn);
    }
    updateTriggerBadge();
  }

  function ensureDialog() {
    ensureStyles();
    if (wsDialog && document.body.contains(wsDialog)) return wsDialog;
    wsDialog = document.getElementById('radar-user-workspace-modal');
    if (!wsDialog) {
      wsDialog = el('dialog');
      wsDialog.id = 'radar-user-workspace-modal';
      wsDialog.addEventListener('click', e => {
        if (e.target === wsDialog) wsDialog.close();
      });
      document.body.append(wsDialog);
    }
    return wsDialog;
  }

  async function refreshWorkspace(silent = false) {
    try {
      const data = await apiJson('/api/profile/workspace');
      workspaceData = data;
      updateTriggerBadge();
      if (data?.preferences?.experienceMode) {
        try {
          localStorage.setItem('radar_experience_mode', data.preferences.experienceMode);
        } catch {}
        window.dispatchEvent(new CustomEvent('radar:workspace-preferences-updated', { detail: data.preferences }));
      }
      window.dispatchEvent(new CustomEvent('radar:workspace-loaded', { detail: data }));
      if (wsDialog?.open) renderWorkspaceDialog();
      return data;
    } catch (err) {
      if (!silent) showToast(err.message || 'Não foi possível carregar seu espaço pessoal.', true);
      return null;
    }
  }

  function openArtistInRadar(talentId) {
    if (!talentId) return;
    if (wsDialog?.open) wsDialog.close();
    if (typeof window.focusRadarArtistById === 'function') {
      window.focusRadarArtistById(talentId);
      return;
    }
    location.href = '/?talent=' + encodeURIComponent(talentId);
  }

  function renderWatchlistTab(body) {
    const items = workspaceData?.watchlist || [];
    if (!items.length) {
      body.append(el('div', 'rws-empty', 'Você ainda não fixou artistas no seu perfil. Clique em "★ Monitorar" em qualquer artista do Radar para salvar aqui de forma privada.'));
      return;
    }
    for (const item of items) {
      const card = el('div', 'rws-card');
      const top = el('div', 'rws-row');
      const left = el('div');
      left.append(
        el('div', 'rws-title', item.name || item.id),
        el('div', 'rws-sub', [item.category, item.media?.Instagram?.formatted ? `IG ${item.media.Instagram.formatted}` : null, item.media?.YouTube?.formatted ? `YT ${item.media.YouTube.formatted}` : null, item.media?.Spotify?.formatted ? `SP ${item.media.Spotify.formatted}` : null].filter(Boolean).join(' · ') || 'Artista monitorado no seu login')
      );
      const actions = el('div', 'rws-row');
      const sel = el('select', 'rws-select');
      for (const [val, lbl] of STATUS_WATCHLIST) {
        const opt = new Option(lbl, val);
        if ((item.watchlistMeta?.tracking_status || 'monitorando') === val) opt.selected = true;
        sel.append(opt);
      }
      const openBtn = el('button', 'rws-btn', '↗ Abrir Ficha');
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => openArtistInRadar(item.id));
      const remBtn = el('button', 'rws-btn danger', 'Remover');
      remBtn.type = 'button';
      remBtn.addEventListener('click', async () => {
        try {
          await apiJson('/api/radar/watchlist', 'POST', { talent_id: item.id, action: 'remove' });
          showToast(`${item.name} removido dos seus monitorados.`);
          await refreshWorkspace(true);
          window.dispatchEvent(new CustomEvent('radar:workspace-watchlist-changed'));
        } catch (err) {
          showToast(err.message, true);
        }
      });
      actions.append(sel, openBtn, remBtn);
      top.append(left, actions);

      const noteRow = el('div', 'rws-row');
      const noteInp = el('input', 'rws-input');
      noteInp.style.flex = '1';
      noteInp.placeholder = 'Suas anotações privadas sobre este artista (visíveis só no seu login)...';
      noteInp.value = item.watchlistMeta?.notes || '';
      const saveBtn = el('button', 'rws-btn primary', '💾 Salvar nota');
      saveBtn.type = 'button';
      const saveUpdate = async () => {
        try {
          await apiJson('/api/radar/watchlist', 'POST', {
            talent_id: item.id,
            action: 'update',
            tracking_status: sel.value,
            notes: noteInp.value
          });
          showToast(`Acompanhamento de ${item.name} salvo no seu perfil!`);
          await refreshWorkspace(true);
          window.dispatchEvent(new CustomEvent('radar:workspace-watchlist-changed'));
        } catch (err) {
          showToast(err.message, true);
        }
      };
      sel.addEventListener('change', saveUpdate);
      saveBtn.addEventListener('click', saveUpdate);
      noteRow.append(noteInp, saveBtn);
      card.append(top, noteRow);
      body.append(card);
    }
  }

  function renderShortlistsTab(body) {
    const createCard = el('div', 'rws-card');
    createCard.append(el('div', 'rws-title', '➕ Criar Nova Lista / Shortlist Privada'));
    const formRow = el('div', 'rws-row');
    const nameInp = el('input', 'rws-input');
    nameInp.style.flex = '1';
    nameInp.placeholder = 'Nome da lista (ex.: Line-up Festival Julho, Cotações Sul...)';
    const descInp = el('input', 'rws-input');
    descInp.style.flex = '1';
    descInp.placeholder = 'Descrição opcional';
    let chosenColor = LIST_COLORS[0];
    const colorBar = el('div', 'rws-row');
    colorBar.style.gap = '4px';
    const colorBtns = [];
    for (const c of LIST_COLORS) {
      const cb = el('button', 'rws-color-dot');
      cb.type = 'button';
      cb.style.background = c;
      cb.setAttribute('aria-pressed', String(c === chosenColor));
      cb.addEventListener('click', () => {
        chosenColor = c;
        colorBtns.forEach(b => b.setAttribute('aria-pressed', String(b === cb)));
      });
      colorBtns.push(cb);
      colorBar.append(cb);
    }
    const createBtn = el('button', 'rws-btn primary', 'Criar Lista');
    createBtn.type = 'button';
    createBtn.addEventListener('click', async () => {
      if (!nameInp.value.trim()) {
        showToast('Digite um nome para a lista.', true);
        return;
      }
      try {
        await apiJson('/api/profile/shortlists', 'POST', {
          name: nameInp.value.trim(),
          description: descInp.value.trim(),
          color: chosenColor
        });
        showToast('Lista criada no seu perfil!');
        await refreshWorkspace(true);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    formRow.append(nameInp, descInp, colorBar, createBtn);
    createCard.append(formRow);
    body.append(createCard);

    const lists = workspaceData?.shortlists || [];
    if (!lists.length) {
      body.append(el('div', 'rws-empty', 'Nenhuma lista personalizada criada ainda. Crie acima sua primeira lista para agrupar artistas por evento, cidade ou turnê.'));
      return;
    }

    for (const list of lists) {
      const card = el('div', 'rws-card');
      card.style.borderLeft = `4px solid ${list.color || '#38bdf8'}`;
      const head = el('div', 'rws-row');
      const left = el('div');
      left.append(
        el('div', 'rws-title', `${list.name} (${list.itemCount})`),
        el('div', 'rws-sub', list.description || `Atualizada em ${fmtDate(list.updatedAt)}`)
      );
      const delListBtn = el('button', 'rws-btn danger', 'Excluir Lista');
      delListBtn.type = 'button';
      delListBtn.addEventListener('click', async () => {
        try {
          await apiJson(`/api/profile/shortlists/${encodeURIComponent(list.id)}`, 'DELETE');
          showToast(`Lista "${list.name}" removida.`);
          await refreshWorkspace(true);
        } catch (err) {
          showToast(err.message, true);
        }
      });
      head.append(left, delListBtn);
      card.append(head);

      if (!list.items.length) {
        card.append(el('div', 'rws-sub', 'Nenhum artista adicionado nesta lista ainda. Abra qualquer artista no Radar e clique em "📋 + Lista".'));
      } else {
        for (const it of list.items) {
          const r = el('div', 'rws-row');
          r.style.padding = '6px 8px';
          r.style.borderRadius = '8px';
          r.style.background = 'rgba(255,255,255,.03)';
          const info = el('div');
          info.append(el('strong', null, it.artistName), it.notes ? el('div', 'rws-sub', it.notes) : el('span'));
          const btns = el('div', 'rws-row');
          const openBtn = el('button', 'rws-btn', 'Abrir');
          openBtn.type = 'button';
          openBtn.addEventListener('click', () => openArtistInRadar(it.talentId));
          const rmBtn = el('button', 'rws-btn danger', '✕');
          rmBtn.type = 'button';
          rmBtn.addEventListener('click', async () => {
            try {
              await apiJson(`/api/profile/shortlists/${encodeURIComponent(list.id)}/items/${encodeURIComponent(it.talentId)}`, 'DELETE');
              await refreshWorkspace(true);
            } catch (err) {
              showToast(err.message, true);
            }
          });
          btns.append(openBtn, rmBtn);
          r.append(info, btns);
          card.append(r);
        }
      }
      body.append(card);
    }
  }

  function renderSimulationsTab(body) {
    const sims = workspaceData?.simulations || [];
    if (!sims.length) {
      body.append(el('div', 'rws-empty', 'Nenhuma simulação de show salva ainda. Abra o "Simulador de Show (P&L)" em qualquer cidade do mapa e clique em "💾 Salvar no Meu Perfil".'));
      return;
    }
    for (const sim of sims) {
      const card = el('div', 'rws-card');
      const top = el('div', 'rws-row');
      const left = el('div');
      left.append(
        el('div', 'rws-title', `⚡ ${sim.title}`),
        el('div', 'rws-sub', `${sim.artistName} · ${sim.cityName}${sim.uf ? '/' + sim.uf : ''} · Raio ${sim.radiusKm} km · Salvo em ${fmtDate(sim.updatedAt)}`)
      );
      const btns = el('div', 'rws-row');
      const reopenBtn = el('button', 'rws-btn primary', '⚡ Reabrir no Simulador');
      reopenBtn.type = 'button';
      reopenBtn.addEventListener('click', () => {
        if (wsDialog?.open) wsDialog.close();
        if (typeof window.openRadarSavedSimulation === 'function') {
          window.openRadarSavedSimulation(sim);
        } else {
          location.href = '/?openSim=' + encodeURIComponent(sim.id);
        }
      });
      const copyBtn = el('button', 'rws-btn', '📋 Copiar');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(sim.summaryText || `${sim.title} — Resultado: ${fmtBRL(sim.operatingResult)}`);
          showToast('Resumo da simulação copiado!');
        } catch {}
      });
      const delBtn = el('button', 'rws-btn danger', 'Excluir');
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        try {
          await apiJson(`/api/profile/simulations/${encodeURIComponent(sim.id)}`, 'DELETE');
          showToast('Simulação removida do seu perfil.');
          await refreshWorkspace(true);
        } catch (err) {
          showToast(err.message, true);
        }
      });
      btns.append(reopenBtn, copyBtn, delBtn);
      top.append(left, btns);

      const metrics = el('div', 'rws-row');
      metrics.append(
        el('span', 'rws-pill', `Capacidade: ${Number(sim.capacity || 0).toLocaleString('pt-BR')} (${sim.occupancyPct}%)`),
        el('span', 'rws-pill', `Ingresso Base: ${fmtBRL(sim.baseTicket)}`),
        el('span', sim.operatingResult >= 0 ? 'rws-pill ok' : 'rws-pill off', `Resultado Líquido: ${fmtBRL(sim.operatingResult)} (${Number(sim.marginPct || 0).toFixed(1)}%)`),
        el('span', 'rws-pill', `Break-even: ${Number(sim.breakEvenTickets || 0).toLocaleString('pt-BR')} ing.`)
      );
      card.append(top, metrics);
      if (sim.notes) card.append(el('div', 'rws-sub', `Nota: ${sim.notes}`));
      body.append(card);
    }
  }

  function renderOpportunitiesTab(body) {
    const opps = workspaceData?.opportunities || [];
    if (!opps.length) {
      body.append(el('div', 'rws-empty', 'Seu pipeline comercial está vazio. Ao clicar em "Iniciar Prospecção" no Mapa Territorial, a oportunidade será salva exclusivamente no seu login.'));
      return;
    }
    for (const opp of opps) {
      const card = el('div', 'rws-card');
      const top = el('div', 'rws-row');
      const left = el('div');
      left.append(
        el('div', 'rws-title', `${opp.artist_name} · ${opp.territory_name}/${opp.uf}`),
        el('div', 'rws-sub', `${opp.action_title} · ${opp.platform} · ${fmtDate(opp.updated_at)}`)
      );
      const right = el('div', 'rws-row');
      const sel = el('select', 'rws-select');
      for (const [val, lbl] of STATUS_OPP) {
        const opt = new Option(lbl, val);
        if (opp.status === val) opt.selected = true;
        sel.append(opt);
      }
      const delBtn = el('button', 'rws-btn danger', 'Excluir');
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        try {
          await apiJson(`/api/profile/opportunities/${encodeURIComponent(opp.opportunity_id)}`, 'DELETE');
          showToast('Oportunidade removida do seu pipeline.');
          await refreshWorkspace(true);
        } catch (err) {
          showToast(err.message, true);
        }
      });
      right.append(sel, delBtn);
      top.append(left, right);

      const noteRow = el('div', 'rws-row');
      const noteInp = el('input', 'rws-input');
      noteInp.style.flex = '1';
      noteInp.placeholder = 'Anotação comercial privada (contato, cachê, data prevista)...';
      noteInp.value = opp.notes || '';
      const saveBtn = el('button', 'rws-btn primary', '💾 Salvar');
      saveBtn.type = 'button';
      const persist = async () => {
        try {
          await apiJson(`/api/profile/opportunities/${encodeURIComponent(opp.opportunity_id)}`, 'PATCH', {
            status: sel.value,
            notes: noteInp.value
          });
          showToast('Pipeline atualizado no seu perfil!');
          await refreshWorkspace(true);
        } catch (err) {
          showToast(err.message, true);
        }
      };
      sel.addEventListener('change', persist);
      saveBtn.addEventListener('click', persist);
      noteRow.append(noteInp, saveBtn);
      card.append(top, noteRow);
      body.append(card);
    }
  }

  function renderPreferencesTab(body) {
    const prefs = workspaceData?.preferences || {};
    const user = workspaceData?.user || {};

    // 1. Preferências sincronizadas entre PC, celular e APK
    const prefCard = el('div', 'rws-card');
    prefCard.append(
      el('div', 'rws-title', '⚙️ Preferências Sincronizadas no Seu Login (PC, Celular e APK)'),
      el('div', 'rws-sub', 'Estas preferências ficam gravadas no banco vinculadas ao seu usuário e acompanham você em qualquer dispositivo.')
    );
    const grid = el('div', 'rws-grid');

    const modeBox = el('label');
    modeBox.append(el('div', 'rws-sub', 'Modo de Experiência Padrão'));
    const modeSel = el('select', 'rws-select');
    modeSel.style.width = '100%';
    modeSel.append(new Option('Modo Simples (Objetivo)', 'simple'), new Option('Modo Avançado (Completo)', 'advanced'));
    modeSel.value = prefs.experienceMode === 'advanced' ? 'advanced' : 'simple';
    modeBox.append(modeSel);

    const ufBox = el('label');
    ufBox.append(el('div', 'rws-sub', 'UF Padrão (ex.: SP, PR, RJ)'));
    const ufInp = el('input', 'rws-input');
    ufInp.style.width = '100%';
    ufInp.maxLength = 2;
    ufInp.placeholder = 'Todas';
    ufInp.value = prefs.defaultUf || '';
    ufBox.append(ufInp);

    const netBox = el('label');
    netBox.append(el('div', 'rws-sub', 'Mídia Prioritária'));
    const netSel = el('select', 'rws-select');
    netSel.style.width = '100%';
    for (const [v, l] of [['', 'Todas as 5 Mídias'], ['Instagram', 'Instagram'], ['YouTube', 'YouTube'], ['Spotify', 'Spotify'], ['TikTok', 'TikTok'], ['Deezer', 'Deezer']]) {
      netSel.append(new Option(l, v));
    }
    netSel.value = prefs.defaultNetwork || '';
    netBox.append(netSel);

    grid.append(modeBox, ufBox, netBox);
    const savePrefBtn = el('button', 'rws-btn primary', '💾 Salvar Preferências no Perfil');
    savePrefBtn.type = 'button';
    savePrefBtn.style.alignSelf = 'flex-start';
    savePrefBtn.addEventListener('click', async () => {
      try {
        await apiJson('/api/profile/preferences', 'PUT', {
          experienceMode: modeSel.value,
          defaultUf: ufInp.value.trim().toUpperCase(),
          defaultNetwork: netSel.value
        });
        showToast('Preferências salvas e sincronizadas no seu login!');
        await refreshWorkspace(true);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    prefCard.append(grid, savePrefBtn);
    body.append(prefCard);

    // 2. Filtros & Telas Salvas (Bookmarks)
    const viewsCard = el('div', 'rws-card');
    viewsCard.append(el('div', 'rws-title', '🔖 Atalhos & Filtros Salvos'));
    const addViewRow = el('div', 'rws-row');
    const viewNameInp = el('input', 'rws-input');
    viewNameInp.style.flex = '1';
    viewNameInp.placeholder = 'Nome para salvar a tela/filtros atuais (ex.: Sertanejo em PR)...';
    const saveViewBtn = el('button', 'rws-btn primary', '💾 Salvar Tela Atual');
    saveViewBtn.type = 'button';
    saveViewBtn.addEventListener('click', async () => {
      const name = viewNameInp.value.trim() || `Atalho ${location.pathname}`;
      try {
        await apiJson('/api/profile/views', 'POST', {
          name,
          page: location.pathname || '/',
          queryString: (location.search || '') + (location.hash || '')
        });
        showToast(`Atalho "${name}" salvo no seu perfil!`);
        await refreshWorkspace(true);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    addViewRow.append(viewNameInp, saveViewBtn);
    viewsCard.append(addViewRow);

    const views = workspaceData?.savedViews || [];
    if (!views.length) {
      viewsCard.append(el('div', 'rws-sub', 'Nenhum atalho salvo ainda. Configure seus filtros no Radar e salve acima para reabrir em 1 clique.'));
    } else {
      for (const v of views) {
        const vr = el('div', 'rws-row');
        vr.style.padding = '6px 8px';
        vr.style.borderRadius = '8px';
        vr.style.background = 'rgba(255,255,255,.03)';
        const vInfo = el('div');
        vInfo.append(el('strong', null, v.name), el('div', 'rws-sub', `${v.page}${v.queryString || ''} · ${fmtDate(v.createdAt)}`));
        const vBtns = el('div', 'rws-row');
        const goBtn = el('button', 'rws-btn', '↗ Abrir');
        goBtn.type = 'button';
        goBtn.addEventListener('click', () => {
          location.href = (v.page || '/') + (v.queryString || '');
        });
        const dBtn = el('button', 'rws-btn danger', '✕');
        dBtn.type = 'button';
        dBtn.addEventListener('click', async () => {
          try {
            await apiJson(`/api/profile/views/${encodeURIComponent(v.id)}`, 'DELETE');
            await refreshWorkspace(true);
          } catch (err) {
            showToast(err.message, true);
          }
        });
        vBtns.append(goBtn, dBtn);
        vr.append(vInfo, vBtns);
        viewsCard.append(vr);
      }
    }
    body.append(viewsCard);

    // 2.5 Histórico Salvo de Buscas de Artistas (sincronizado com o Mapa e Busca Superior)
    const histItems = Array.isArray(prefs?.extra?.artistSearchHistory) ? prefs.extra.artistSearchHistory : [];
    const histCard = el('div', 'rws-card');
    const histHead = el('div', 'rws-row');
    histHead.append(el('div', 'rws-title', `🕒 Histórico Salvo de Buscas (${histItems.length})`));
    if (histItems.length) {
      const clrHistBtn = el('button', 'rws-btn danger', 'Limpar histórico');
      clrHistBtn.type = 'button';
      clrHistBtn.addEventListener('click', async () => {
        try {
          await savePreferences({ extra: { artistSearchHistory: [] } });
          try { localStorage.setItem('radar_artist_search_history_v1', '[]'); } catch {}
          window.dispatchEvent(new CustomEvent('radar:workspace-preferences-updated', { detail: { ...(workspaceData?.preferences || {}), extra: { ...(workspaceData?.preferences?.extra || {}), artistSearchHistory: [] } } }));
          showToast('Histórico de buscas limpo.');
          await refreshWorkspace(true);
        } catch (err) {
          showToast(err.message, true);
        }
      });
      histHead.append(clrHistBtn);
    }
    histCard.append(histHead);
    if (!histItems.length) {
      histCard.append(el('div', 'rws-sub', 'Suas buscas de artistas (no topo da página ou no Mapa Territorial) ficarão salvas automaticamente aqui no seu perfil.'));
    } else {
      for (const h of histItems) {
        const hr = el('div', 'rws-row');
        hr.style.padding = '5px 8px';
        hr.style.borderRadius = '8px';
        hr.style.background = 'rgba(255,255,255,.03)';
        const hInfo = el('div');
        hInfo.append(
          el('strong', null, h.name),
          el('div', 'rws-sub', [h.reachCompact ? `${h.reachCompact}${h.bestNet ? ' · ' + h.bestNet : ''}` : null, h.searchedAt ? `Buscado em ${fmtDate(h.searchedAt)}` : null].filter(Boolean).join(' · '))
        );
        const hBtn = el('button', 'rws-btn', '↗ Abrir');
        hBtn.type = 'button';
        hBtn.addEventListener('click', () => openArtistInRadar(h.talentId));
        hr.append(hInfo, hBtn);
        histCard.append(hr);
      }
    }
    body.append(histCard);

    // 3. Meus Acessos & Permissões do Perfil
    const accCard = el('div', 'rws-card');
    const accHead = el('div', 'rws-row');
    const accLeft = el('div');
    accLeft.append(
      el('div', 'rws-title', `🔐 Meus Acessos & Permissões (${user.roleLabel || user.role || 'Usuário'})`),
      el('div', 'rws-sub', `${user.displayName || ''} (@${user.username || ''})${user.email ? ' · ' + user.email : ''}`)
    );
    const pwdBtn = el('button', 'rws-btn', '🔑 Alterar Senha');
    pwdBtn.type = 'button';
    pwdBtn.addEventListener('click', () => {
      if (wsDialog?.open) wsDialog.close();
      if (typeof window.openRadarPasswordChangeModal === 'function') {
        window.openRadarPasswordChangeModal(false, user);
      }
    });
    accHead.append(accLeft, pwdBtn);
    accCard.append(accHead);

    const modGrid = el('div', 'rws-grid');
    for (const m of user.modules || []) {
      const pill = el('div', m.allowed ? 'rws-pill ok' : 'rws-pill off', `${m.allowed ? '✅' : '🔒'} ${m.label}`);
      pill.style.borderRadius = '8px';
      pill.style.padding = '6px 10px';
      modGrid.append(pill);
    }
    accCard.append(modGrid);
    body.append(accCard);
  }

  function renderWorkspaceDialog() {
    const dlg = ensureDialog();
    dlg.replaceChildren();
    const shell = el('div', 'rws-shell');

    const user = workspaceData?.user;
    const counts = workspaceData?.counts || {};

    const head = el('div', 'rws-head');
    const headLeft = el('div');
    headLeft.append(
      el('span', 'eyebrow', 'ESPAÇO PESSOAL PRIVADO · SINCRONIZADO COM SEU LOGIN'),
      el('h2', null, `📁 Meu Espaço — ${user?.displayName || 'Carregando...'}`),
      el('p', null, 'Tudo que você fixa, anota, lista ou simula fica salvo exclusivamente no seu perfil de login.')
    );
    const closeBtn = el('button', 'rws-btn', '✕ Fechar');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => dlg.close());
    head.append(headLeft, closeBtn);

    const tabs = el('div', 'rws-tabs');
    const tabDefs = [
      ['watchlist', '⭐ Monitorados', counts.watchlist || 0],
      ['shortlists', '📋 Minhas Listas', counts.shortlists || 0],
      ['simulations', '💰 Simulações P&L', counts.simulations || 0],
      ['opportunities', '🎯 Meu Pipeline', counts.opportunities || 0],
      ['preferences', '⚙️ Preferências & Acessos', counts.savedViews || 0]
    ];
    for (const [id, label, cnt] of tabDefs) {
      const tb = el('button', 'rws-tab');
      tb.type = 'button';
      tb.setAttribute('aria-selected', String(activeTab === id));
      tb.append(el('span', null, label));
      if (cnt > 0) tb.append(el('span', 'rws-cnt', String(cnt)));
      tb.addEventListener('click', () => {
        activeTab = id;
        renderWorkspaceDialog();
      });
      tabs.append(tb);
    }

    const body = el('div', 'rws-body');
    if (!workspaceData) {
      body.append(el('div', 'rws-empty', 'Carregando seu espaço pessoal...'));
    } else if (activeTab === 'watchlist') {
      renderWatchlistTab(body);
    } else if (activeTab === 'shortlists') {
      renderShortlistsTab(body);
    } else if (activeTab === 'simulations') {
      renderSimulationsTab(body);
    } else if (activeTab === 'opportunities') {
      renderOpportunitiesTab(body);
    } else {
      renderPreferencesTab(body);
    }

    shell.append(head, tabs, body);
    dlg.append(shell);
  }

  async function openWorkspace(tab = 'watchlist') {
    activeTab = tab || 'watchlist';
    const dlg = ensureDialog();
    if (!dlg.open) dlg.showModal();
    renderWorkspaceDialog();
    await refreshWorkspace(true);
  }

  async function openAddToShortlistModal(talentId, artistName) {
    if (!talentId) return;
    ensureStyles();
    if (!workspaceData) await refreshWorkspace(true);

    let picker = document.getElementById('radar-shortlist-picker-modal');
    if (!picker) {
      picker = el('dialog');
      picker.id = 'radar-shortlist-picker-modal';
      picker.addEventListener('click', e => {
        if (e.target === picker) picker.close();
      });
      document.body.append(picker);
    }

    const renderPicker = () => {
      picker.replaceChildren();
      const shell = el('div', 'rws-shell');
      const head = el('div', 'rws-head');
      const left = el('div');
      left.append(
        el('span', 'eyebrow', 'SALVAR EM MINHAS LISTAS (PRIVADO)'),
        el('h2', null, `📋 ${artistName || talentId}`),
        el('p', null, 'Escolha uma lista do seu perfil ou crie uma nova agora.')
      );
      const closeBtn = el('button', 'rws-btn', '✕');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => picker.close());
      head.append(left, closeBtn);

      const body = el('div', 'rws-body');
      body.style.minHeight = '180px';

      const noteInp = el('input', 'rws-input');
      noteInp.placeholder = 'Nota privada opcional sobre este artista na lista...';
      body.append(noteInp);

      const lists = workspaceData?.shortlists || [];
      for (const l of lists) {
        const hasItem = (l.items || []).some(i => i.talentId === talentId);
        const row = el('div', 'rws-row');
        row.className = 'rws-card';
        row.style.flexDirection = 'row';
        row.style.borderLeft = `4px solid ${l.color || '#38bdf8'}`;
        const info = el('div');
        info.append(el('div', 'rws-title', l.name), el('div', 'rws-sub', `${l.itemCount} artista(s)`));
        const btn = el('button', hasItem ? 'rws-btn danger' : 'rws-btn primary', hasItem ? '✓ Na Lista (Remover)' : '+ Adicionar');
        btn.type = 'button';
        btn.addEventListener('click', async () => {
          try {
            if (hasItem) {
              await apiJson(`/api/profile/shortlists/${encodeURIComponent(l.id)}/items/${encodeURIComponent(talentId)}`, 'DELETE');
              showToast(`Removido de "${l.name}".`);
            } else {
              await apiJson(`/api/profile/shortlists/${encodeURIComponent(l.id)}/items`, 'POST', {
                talentId,
                notes: noteInp.value.trim()
              });
              showToast(`Adicionado em "${l.name}"!`);
            }
            await refreshWorkspace(true);
            renderPicker();
          } catch (err) {
            showToast(err.message, true);
          }
        });
        row.append(info, btn);
        body.append(row);
      }

      const quickNew = el('div', 'rws-row');
      const newInp = el('input', 'rws-input');
      newInp.style.flex = '1';
      newInp.placeholder = 'Criar nova lista e já incluir artista...';
      const newBtn = el('button', 'rws-btn primary', '+ Criar e Salvar');
      newBtn.type = 'button';
      newBtn.addEventListener('click', async () => {
        if (!newInp.value.trim()) return;
        try {
          const created = await apiJson('/api/profile/shortlists', 'POST', { name: newInp.value.trim() });
          const slId = created?.shortlist?.id;
          if (slId) {
            await apiJson(`/api/profile/shortlists/${encodeURIComponent(slId)}/items`, 'POST', {
              talentId,
              notes: noteInp.value.trim()
            });
          }
          showToast(`Lista "${newInp.value.trim()}" criada com ${artistName || talentId}!`);
          await refreshWorkspace(true);
          renderPicker();
        } catch (err) {
          showToast(err.message, true);
        }
      });
      quickNew.append(newInp, newBtn);
      body.append(quickNew);

      shell.append(head, body);
      picker.append(shell);
    };

    renderPicker();
    if (!picker.open) picker.showModal();
  }

  async function saveSimulation(simPayload) {
    const res = await apiJson('/api/profile/simulations', 'POST', simPayload);
    showToast('Simulação P&L salva no seu perfil! Acesse em "📁 Meu Espaço".');
    await refreshWorkspace(true);
    return res;
  }

  async function savePreferences(patch) {
    try {
      const res = await apiJson('/api/profile/preferences', 'PUT', patch);
      if (workspaceData) workspaceData.preferences = res.preferences;
      return res.preferences;
    } catch {
      return null;
    }
  }

  window.RadarUserWorkspace = {
    open: openWorkspace,
    refresh: refreshWorkspace,
    saveSimulation,
    savePreferences,
    openAddToShortlistModal,
    getWorkspaceData: () => workspaceData,
    getPreferences: () => workspaceData?.preferences || null
  };

  function boot() {
    ensureTriggerButton();
    setTimeout(ensureTriggerButton, 600);
    setTimeout(ensureTriggerButton, 1800);
    refreshWorkspace(true).then(data => {
      const sp = new URLSearchParams(location.search || '');
      const denied = sp.get('denied');
      if (denied) {
        showToast(`Módulo "${denied}" não liberado no seu perfil. Solicite acesso ao Administrador.`, true);
      }
      const openSimId = sp.get('openSim');
      if (openSimId && data?.simulations?.length) {
        const found = data.simulations.find(s => s.id === openSimId);
        if (found) {
          let tries = 0;
          const timer = setInterval(() => {
            tries++;
            if (typeof window.openRadarSavedSimulation === 'function') {
              clearInterval(timer);
              window.openRadarSavedSimulation(found);
            } else if (tries > 25) {
              clearInterval(timer);
            }
          }, 300);
        }
      }
    });
  }

  window.addEventListener('radar:auth-updated', () => {
    refreshWorkspace(true);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
