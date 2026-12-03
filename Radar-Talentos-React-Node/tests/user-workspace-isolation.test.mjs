import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/src/database/index.mjs';
import { createRadarServer } from '../server/src/app.mjs';

function extractCookie(res) {
  const raw = res.headers.getSetCookie?.() || [res.headers.get('set-cookie')].filter(Boolean);
  for (const c of raw) {
    const m = /(radar_session=[^;]+)/.exec(c);
    if (m) return m[1];
  }
  return '';
}

async function loginAs(baseUrl, username, password) {
  const r = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(r.status, 200, `Login falhou para ${username}`);
  const cookie = extractCookie(r);
  assert.ok(cookie.startsWith('radar_session='), `Cookie de sessão ausente para ${username}`);
  return { cookie, data: await r.json() };
}

test('Espaço Pessoal por Login: isolamento total de Watchlist, Pipeline, Listas, Simulações P&L, Preferências, Impersonate e Permissões', async () => {
  const prevReqSession = process.env.RADAR_REQUIRE_SESSION;
  process.env.RADAR_REQUIRE_SESSION = '1';

  const db = openDatabase(':memory:');
  // Popula 2 artistas mínimos e 1 município IBGE para teste
  db.prepare("INSERT INTO talents(id, name, entity_type, blocked) VALUES ('art-a', 'Artista Alpha', 'person', 0)").run();
  db.prepare("INSERT INTO talents(id, name, entity_type, blocked) VALUES ('art-b', 'Artista Beta', 'person', 0)").run();
  db.prepare("INSERT INTO municipalities(code, name, uf, region, lat, lon, source, version) VALUES ('4106902', 'Curitiba', 'PR', 'Sul', -25.4284, -49.2733, 'IBGE', '2026')").run();

  const server = createRadarServer({ database: db });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Admin faz login (trigger seed + obtém sessão)
    const adminLogin = await loginAs(baseUrl, 'vinicius.casagrande', 'Disk@2026!');
    const adminCookie = adminLogin.cookie;

    // 2. Admin cria Usuário A (Produtor), Usuário B (Empresário) e Usuário C (Visitante restrito)
    async function createUser(username, displayName, role, permissions) {
      const tempPwd = 'Temp@2026!';
      const r = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ username, displayName, email: `${username}@teste.local`, password: tempPwd, role, mustChangePassword: true, permissions })
      });
      assert.equal(r.status, 201, `Criação de ${username} deveria retornar 201`);
      const d = await r.json();
      const loginRes = await loginAs(baseUrl, username, tempPwd);
      // Troca senha obrigatória no 1º acesso
      const ch = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: loginRes.cookie },
        body: JSON.stringify({ newPassword: 'Senha@2026!Fort3', confirmPassword: 'Senha@2026!Fort3' })
      });
      assert.equal(ch.status, 200);
      return { id: d.user.id, cookie: loginRes.cookie };
    }

    const userA = await createUser('produtor.a', 'Produtor Alpha', 'producer');
    const userB = await createUser('empresario.b', 'Empresário Beta', 'entrepreneur');
    const userC = await createUser('visitante.c', 'Visitante Restrito', 'visitor', {
      overview: true,
      rising: true,
      reports: true,
      events: false,
      commercial: false,
      simulator_pl: false,
      radar_ai: false,
      audience: false,
      acquisition: false,
      discovery: false,
      users: false
    });

    // 3. WATCHLIST PRIVADA: A fixa Artista Alpha com nota confidencial; B fixa Artista Beta
    const wlPostA = await fetch(`${baseUrl}/api/radar/watchlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ talent_id: 'art-a', action: 'add', tracking_status: 'em_negociacao', notes: 'Cachê secreto A: R$ 250k' })
    });
    assert.equal(wlPostA.status, 200);

    const wlPostB = await fetch(`${baseUrl}/api/radar/watchlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({ talent_id: 'art-b', action: 'add', tracking_status: 'alta_prioridade', notes: 'Agenda exclusiva B' })
    });
    assert.equal(wlPostB.status, 200);

    const wlA = await (await fetch(`${baseUrl}/api/radar/watchlist`, { headers: { Cookie: userA.cookie } })).json();
    const wlB = await (await fetch(`${baseUrl}/api/radar/watchlist`, { headers: { Cookie: userB.cookie } })).json();
    const wlAdmin = await (await fetch(`${baseUrl}/api/radar/watchlist`, { headers: { Cookie: adminCookie } })).json();

    assert.equal(wlA.total, 1);
    assert.equal(wlA.items[0].id, 'art-a');
    assert.equal(wlA.items[0].watchlistMeta.notes, 'Cachê secreto A: R$ 250k');

    assert.equal(wlB.total, 1);
    assert.equal(wlB.items[0].id, 'art-b');
    assert.equal(wlB.items[0].watchlistMeta.notes, 'Agenda exclusiva B');

    assert.equal(wlAdmin.items.some(i => i.watchlistMeta?.notes === 'Cachê secreto A: R$ 250k'), false);

    // cross-summary compartilhado nunca vaza notas privadas de outros usuários
    const crossForB = await (await fetch(`${baseUrl}/api/radar/cross-summary?limit=50`, { headers: { Cookie: userB.cookie } })).json();
    assert.equal(crossForB.items.some(i => i.watchlistMeta?.notes === 'Cachê secreto A: R$ 250k'), false);

    // 4. PIPELINE COMERCIAL PRIVADO: A cria oportunidade em Curitiba (4106902), B não vê e não pode editar/excluir
    const oppResA = await fetch(`${baseUrl}/api/radar/territorial-opportunities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ artist_id: 'art-a', territory_id: '4106902', platform: 'Instagram', action_type: 'prospeccao_comercial', notes: 'Contato casa Curitiba' })
    });
    assert.equal(oppResA.status, 201);
    const oppCreatedA = await oppResA.json();
    const oppIdA = oppCreatedA.opportunity.opportunity_id;

    const oppsA = await (await fetch(`${baseUrl}/api/profile/opportunities`, { headers: { Cookie: userA.cookie } })).json();
    const oppsB = await (await fetch(`${baseUrl}/api/profile/opportunities`, { headers: { Cookie: userB.cookie } })).json();
    assert.equal(oppsA.total, 1);
    assert.equal(oppsB.total, 0);

    // B não pode alterar nem apagar oportunidade de A
    const patchByB = await fetch(`${baseUrl}/api/profile/opportunities/${encodeURIComponent(oppIdA)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({ status: 'arquivada' })
    });
    assert.equal(patchByB.status, 400);

    const delByB = await fetch(`${baseUrl}/api/profile/opportunities/${encodeURIComponent(oppIdA)}`, {
      method: 'DELETE',
      headers: { Cookie: userB.cookie }
    });
    assert.equal(delByB.status, 404);

    // A atualiza sua própria oportunidade com sucesso
    const patchByA = await fetch(`${baseUrl}/api/profile/opportunities/${encodeURIComponent(oppIdA)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ status: 'negociacao', notes: 'Proposta enviada' })
    });
    assert.equal(patchByA.status, 200);
    assert.equal((await patchByA.json()).opportunity.status, 'negociacao');

    // 5. SIMULAÇÕES P&L, LISTAS/SHORTLISTS, ATALHOS E PREFERÊNCIAS SINCRONIZADAS
    const prefResA = await fetch(`${baseUrl}/api/profile/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({
        experienceMode: 'advanced',
        defaultUf: 'PR',
        defaultNetwork: 'Instagram',
        extra: {
          artistSearchHistory: [
            { talentId: 'art-a', name: 'Artista Alpha', reachCompact: '1,2 mi', bestNet: 'Instagram', searchedAt: '2026-12-03T13:00:00.000Z' }
          ]
        }
      })
    });
    assert.equal(prefResA.status, 200);

    const simResA = await fetch(`${baseUrl}/api/profile/simulations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({
        title: 'Show Alpha Curitiba',
        talentId: 'art-a',
        artistName: 'Artista Alpha',
        territoryId: '4106902',
        cityName: 'Curitiba',
        uf: 'PR',
        capacity: 5000,
        baseTicket: 120,
        occupancyPct: 85,
        artistFee: 180000,
        otherCosts: 90000,
        operatingResult: 190000,
        marginPct: 37.2,
        breakEvenTickets: 2500
      })
    });
    assert.equal(simResA.status, 201);
    const simIdA = (await simResA.json()).simulation.id;

    const slResA = await fetch(`${baseUrl}/api/profile/shortlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ name: 'Line-up Festival Sul', color: '#a855f7' })
    });
    assert.equal(slResA.status, 201);
    const slIdA = (await slResA.json()).shortlist.id;

    const slAddA = await fetch(`${baseUrl}/api/profile/shortlists/${encodeURIComponent(slIdA)}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ talentId: 'art-a', notes: 'Headliner sábado' })
    });
    assert.equal(slAddA.status, 200);

    const viewResA = await fetch(`${baseUrl}/api/profile/views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ name: 'Mapa Paraná', page: '/audience.html', queryString: '?uf=PR' })
    });
    assert.equal(viewResA.status, 201);

    // Conferência consolidada de Meu Espaço (A vs B)
    const wsA = await (await fetch(`${baseUrl}/api/profile/workspace`, { headers: { Cookie: userA.cookie } })).json();
    const wsB = await (await fetch(`${baseUrl}/api/profile/workspace`, { headers: { Cookie: userB.cookie } })).json();

    assert.equal(wsA.preferences.experienceMode, 'advanced');
    assert.equal(wsA.preferences.defaultUf, 'PR');
    assert.equal(wsA.preferences.extra?.artistSearchHistory?.length, 1);
    assert.equal(wsA.preferences.extra?.artistSearchHistory?.[0]?.name, 'Artista Alpha');
    assert.equal(wsA.counts.watchlist, 1);
    assert.equal(wsA.counts.shortlists, 1);
    assert.equal(wsA.counts.simulations, 1);
    assert.equal(wsA.counts.opportunities, 1);
    assert.equal(wsA.counts.savedViews, 1);

    assert.equal(wsB.preferences.experienceMode, 'simple');
    assert.equal(wsB.preferences.extra?.artistSearchHistory?.length || 0, 0);
    assert.equal(wsB.counts.watchlist, 1);
    assert.equal(wsB.counts.shortlists, 0);
    assert.equal(wsB.counts.simulations, 0);
    assert.equal(wsB.counts.opportunities, 0);
    assert.equal(wsB.counts.savedViews, 0);

    // B não pode excluir simulação ou lista de A
    assert.equal((await fetch(`${baseUrl}/api/profile/simulations/${encodeURIComponent(simIdA)}`, { method: 'DELETE', headers: { Cookie: userB.cookie } })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/profile/shortlists/${encodeURIComponent(slIdA)}`, { method: 'DELETE', headers: { Cookie: userB.cookie } })).status, 404);

    // 6. IMPERSONAÇÃO DE SUPORTE PELO ADMIN: vê espaço de A durante impersonate e volta ao próprio espaço ao sair
    const impOn = await fetch(`${baseUrl}/api/auth/impersonate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ userId: userA.id })
    });
    assert.equal(impOn.status, 200);

    const wsAdminAsA = await (await fetch(`${baseUrl}/api/profile/workspace`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(wsAdminAsA.user.id, userA.id);
    assert.equal(wsAdminAsA.counts.simulations, 1);
    assert.equal(wsAdminAsA.counts.shortlists, 1);

    const impOff = await fetch(`${baseUrl}/api/auth/impersonate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ userId: null })
    });
    assert.equal(impOff.status, 200);

    const wsAdminOwn = await (await fetch(`${baseUrl}/api/profile/workspace`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(wsAdminOwn.user.username, 'vinicius.casagrande');
    assert.equal(wsAdminOwn.counts.simulations, 0);
    assert.equal(wsAdminOwn.counts.shortlists, 0);

    // 7. BLINDAGEM ESTRITA DAS 11 PERMISSÕES NO BACKEND (Usuário C restrito)
    const cEventsApi = await fetch(`${baseUrl}/api/events/catalog`, { headers: { Cookie: userC.cookie } });
    assert.equal(cEventsApi.status, 403);
    const cCommApi = await fetch(`${baseUrl}/api/commercial/insights`, { headers: { Cookie: userC.cookie } });
    assert.equal(cCommApi.status, 403);
    const cAiApi = await fetch(`${baseUrl}/api/radar/ai-query?q=teste`, { headers: { Cookie: userC.cookie } });
    assert.equal(cAiApi.status, 403);
    const cReportsApi = await fetch(`${baseUrl}/api/reports/hub`, { headers: { Cookie: userC.cookie } });
    assert.equal(cReportsApi.status, 200);

    // Página HTML restrita redireciona para /?denied=events
    const cEventsHtml = await fetch(`${baseUrl}/events.html`, { headers: { Cookie: userC.cookie }, redirect: 'manual' });
    assert.equal(cEventsHtml.status, 302);
    assert.ok(String(cEventsHtml.headers.get('location') || '').includes('denied=events'));
  } finally {
    if (prevReqSession === undefined) delete process.env.RADAR_REQUIRE_SESSION;
    else process.env.RADAR_REQUIRE_SESSION = prevReqSession;
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
