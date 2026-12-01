import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/src/database/index.mjs';
import { openDiscovery } from '../server/src/discovery/engine.mjs';
import { seedPilotDatabaseIfEmpty } from '../server/src/seed-pilot.mjs';
import { syncAllMenusData } from '../server/src/menu-integration.mjs';
import { importRegionalReport } from '../server/src/regional-dashboard.mjs';
import {
  calculateTerritorialGrowth,
  classifyGrowthOrigin,
  buildTerritorialIntelligenceMap,
  getTerritoryIntelligenceDetail,
  listTerritorialAlerts,
  createTerritorialOpportunity
} from '../server/src/territorial-intelligence.mjs';
import { createRadarServer } from '../server/src/app.mjs';

test('Inteligência Territorial e Comercial (docs/RADAR_INTELIGENCIA_TERRITORIAL.md — Seção 12 Critérios de Aceite)', async () => {
  const db = openDatabase(':memory:');
  const disc = openDiscovery(':memory:');
  try {
    seedPilotDatabaseIfEmpty(db);
    syncAllMenusData(db, disc, { now: '2026-11-19T18:00:00.000Z', includeDemoFixtures: true });

    // 1. Cenário 1: Base 1.000, atual 1.420, mesma janela e métrica -> +42% e +420
    const g1 = calculateTerritorialGrowth(1000, 1420);
    assert.equal(g1.growth_pct, 42.0);
    assert.equal(g1.delta, 420);
    assert.equal(g1.formatted_pct, '+42,0%');

    // 2. Cenário 2: Base zero ou ausente -> Novo sinal ou indisponível; nunca infinito
    const gZero = calculateTerritorialGrowth(0, 350);
    assert.equal(gZero.status, 'new_signal');
    assert.equal(gZero.growth_pct, null);
    assert.equal(gZero.formatted_pct, 'Novo sinal territorial');

    const gMissing = calculateTerritorialGrowth(null, 350);
    assert.equal(gMissing.status, 'unavailable');
    assert.equal(gMissing.growth_pct, null);

    // 3. Cenário 6: Ausência de campanha conhecida -> Não rotular como orgânico confirmado (usar possivel_crescimento_espontaneo)
    const originNoCampaign = classifyGrowthOrigin({
      growthPct: 28.5,
      growingPlatformsCount: 2,
      hasKnownCampaign: false,
      isConfirmedOrganicReport: false
    });
    assert.equal(originNoCampaign.code, 'possivel_crescimento_espontaneo');
    assert.notEqual(originNoCampaign.code, 'organico_confirmado');

    // 4. Importa exemplo real controlado para Curitiba/PR (4106902) no Instagram: 1.000 -> 1.420 (+42%, +420)
    importRegionalReport(db, {
      talent_id: 't-anitta',
      network: 'Instagram',
      metric: 'followers',
      period_start: '2026-09-19',
      period_end: '2026-10-18',
      source: 'Instagram Insights',
      quality: 'verified',
      report_ref: 'rep-cwb-ig-prev',
      authorization_ref: 'auth-cwb-ig',
      coverage: 'complete',
      rows: [{ municipality_code: '4106902', value: 1000 }]
    });
    importRegionalReport(db, {
      talent_id: 't-anitta',
      network: 'Instagram',
      metric: 'followers',
      period_start: '2026-10-19',
      period_end: '2026-11-18',
      source: 'Instagram Insights',
      quality: 'verified',
      report_ref: 'rep-cwb-ig-curr',
      authorization_ref: 'auth-cwb-ig',
      coverage: 'complete',
      rows: [{ municipality_code: '4106902', value: 1420 }]
    });

    // 5. Cenário 4: Seleção de artista e Instagram -> Apenas indicadores compatíveis com ambos os filtros
    const mapDirectedIg = buildTerritorialIntelligenceMap(
      db,
      new URLSearchParams({ artist: 't-anitta', platform: 'Instagram', uf: 'PR' })
    );
    assert.equal(mapDirectedIg.operation_mode, 'directed');
    const cwbNode = mapDirectedIg.territories.find(t => t.territory_id === '4106902');
    assert.ok(cwbNode, 'Curitiba deve estar presente no mapa direcionado');
    assert.equal(cwbNode.lead_artist_id, 't-anitta');
    assert.equal(cwbNode.lead_platform, 'Instagram');
    assert.equal(cwbNode.lead_growth_pct, 42.0);
    assert.equal(cwbNode.lead_delta, 420);

    // 6. Cenário 3: Fonte apenas nacional -> Sem percentual atribuído à cidade
    // Uma cidade sem relatório municipal para t-anitta (ex.: Boa Vista/RR 1400100) deve ter data_status: 'indisponivel' e lead_growth_pct: null
    const mapAllUfs = buildTerritorialIntelligenceMap(
      db,
      new URLSearchParams({ artist: 't-anitta', platform: 'Instagram' })
    );
    const boaVistaNode = mapAllUfs.territories.find(t => t.territory_id === '1400100');
    assert.ok(boaVistaNode);
    assert.equal(boaVistaNode.data_status, 'indisponivel');
    assert.equal(boaVistaNode.lead_growth_pct, null);

    // 7. Cenário 5: Descoberta sem artista selecionado -> Sinais elegíveis surgem automaticamente no mapa e monitoramento
    const mapDiscovery = buildTerritorialIntelligenceMap(db, new URLSearchParams());
    assert.equal(mapDiscovery.operation_mode, 'discovery');
    assert.ok(mapDiscovery.alerts.length > 0, 'Deve detectar alertas territoriais automaticamente no modo descoberta');
    const alertsRes = listTerritorialAlerts(db, new URLSearchParams({ uf: 'PR' }));
    assert.ok(alertsRes.items.some(a => a.artist_id === 't-anitta' && a.territory_id === '4106902' && a.growth_pct === 42.0));

    // 8. Cenário 9: Seleção de município -> Painel mostra origem, artista, mídia, métrica, período e evidência (Ordem de prioridade 1 a 7)
    const cwbDetail = getTerritoryIntelligenceDetail(
      db,
      '4106902',
      new URLSearchParams({ artist: 't-anitta' })
    );
    assert.equal(cwbDetail.header.territory_id, '4106902');
    assert.equal(cwbDetail.header.name, 'Curitiba');
    assert.equal(cwbDetail.platform_indicators.Instagram.growth_pct, 42.0);
    assert.equal(cwbDetail.platform_indicators.Instagram.delta, 420);
    assert.equal(cwbDetail.platform_indicators.Instagram.source_ref, 'Instagram Insights');
    assert.equal(cwbDetail.radar_diagnosis.origin_class, 'possivel_crescimento_espontaneo');
    assert.ok(cwbDetail.evidences.length >= 1);
    assert.ok(cwbDetail.strategic_actions.length >= 3);
    assert.ok(cwbDetail.complementary_ibge_context.notice.includes('Camada complementar secundária'));

    // 9. Cenário 11: Dados de IBGE alterados -> Indicador de crescimento digital permanece inalterado
    db.prepare('UPDATE municipality_demographics SET population = 9999999, gdp_per_capita = 123456.78 WHERE municipality_code = ?').run('4106902');
    const cwbDetailAfterIbgeChange = getTerritoryIntelligenceDetail(
      db,
      '4106902',
      new URLSearchParams({ artist: 't-anitta' })
    );
    assert.equal(cwbDetailAfterIbgeChange.platform_indicators.Instagram.growth_pct, 42.0);
    assert.equal(cwbDetailAfterIbgeChange.platform_indicators.Instagram.delta, 420);

    // 10. Cenário 7 & 10: Prospecção iniciada e Reprocessamento do mesmo episódio -> Oportunidade vinculada ao alerta original, sem duplicar
    const opp1 = createTerritorialOpportunity(db, {
      artist_id: 't-anitta',
      territory_id: '4106902',
      platform: 'Instagram',
      action_type: 'prospeccao_comercial'
    });
    assert.equal(opp1.ok, true);
    assert.equal(opp1.created, true);
    assert.equal(opp1.opportunity.artist_id, 't-anitta');
    assert.equal(opp1.opportunity.territory_id, '4106902');

    const opp2 = createTerritorialOpportunity(db, {
      artist_id: 't-anitta',
      territory_id: '4106902',
      platform: 'Instagram',
      action_type: 'prospeccao_comercial'
    });
    assert.equal(opp2.ok, true);
    assert.equal(opp2.created, false);
    assert.equal(opp2.idempotent_reused, true);
    assert.equal(opp2.opportunity.opportunity_id, opp1.opportunity.opportunity_id);

    // 11. Valida rotas HTTP (/api/radar/territorial-map, /api/radar/territories/4106902, /api/radar/territorial-alerts, POST /api/radar/territorial-opportunities)
    const server = createRadarServer({ database: db, eventsOnly: true, combinedDashboard: true });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    try {
      const base = 'http://127.0.0.1:' + server.address().port;
      const rMap = await fetch(base + '/api/radar/territorial-map?artist=t-anitta&platform=Instagram');
      assert.equal(rMap.status, 200);
      const bMap = await rMap.json();
      assert.equal(bMap.ok, true);

      const rTerr = await fetch(base + '/api/radar/territories/4106902?artist=t-anitta');
      assert.equal(rTerr.status, 200);
      const bTerr = await rTerr.json();
      assert.equal(bTerr.platform_indicators.Instagram.growth_pct, 42.0);

      const rAlerts = await fetch(base + '/api/radar/territorial-alerts?uf=PR');
      assert.equal(rAlerts.status, 200);
      const bAlerts = await rAlerts.json();
      assert.ok(bAlerts.total >= 1);

      const rPostOpp = await fetch(base + '/api/radar/territorial-opportunities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist_id: 't-anitta',
          territory_id: '4106902',
          platform: 'Instagram',
          action_type: 'divulgacao_regional'
        })
      });
      assert.equal(rPostOpp.status, 201);
      const bPostOpp = await rPostOpp.json();
      assert.equal(bPostOpp.created, true);

      // 12. Valida Carteira de Artistas Monitorados (/api/radar/watchlist GET e POST)
      const rWlGet = await fetch(base + '/api/radar/watchlist');
      assert.equal(rWlGet.status, 200);
      const bWlGet = await rWlGet.json();
      assert.equal(bWlGet.ok, true);
      assert.ok(bWlGet.items.length >= 1, 'Deve retornar carteira inicial de artistas monitorados');

      const rWlAdd = await fetch(base + '/api/radar/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          talent_id: 't-anitta',
          action: 'add',
          tracking_status: 'alta_prioridade',
          notes: 'Monitoramento próximo de crescimento diário'
        })
      });
      assert.equal(rWlAdd.status, 200);
      const bWlAdd = await rWlAdd.json();
      assert.equal(bWlAdd.ok, true);
      assert.equal(bWlAdd.isMonitored, true);
      assert.equal(bWlAdd.watchlistMeta.tracking_status, 'alta_prioridade');
      assert.equal(bWlAdd.watchlistMeta.notes, 'Monitoramento próximo de crescimento diário');

      const rWlRem = await fetch(base + '/api/radar/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          talent_id: 't-anitta',
          action: 'remove'
        })
      });
      assert.equal(rWlRem.status, 200);
      const bWlRem = await rWlRem.json();
      assert.equal(bWlRem.isMonitored, false);
    } finally {
      await new Promise(r => server.close(r));
    }
  } finally {
    disc.close();
    db.close();
  }
});
