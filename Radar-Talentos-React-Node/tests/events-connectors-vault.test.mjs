import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import http from 'node:http';
import { openDatabase } from '../server/src/database/index.mjs';
import { createRadarServer } from '../server/src/app.mjs';
import { eventQuery } from '../server/src/events.mjs';
import {
  isSafePublicHttpsUrl,
  detectPlatformFromUrl,
  parseGoogleEventDate,
  runScheduledEventConnectorsCycle
} from '../server/src/events-connectors-store.mjs';

function setupDb() {
  const db = openDatabase(':memory:');
  const ins = db.prepare('INSERT INTO municipalities(code,name,uf,region,lat,lon,source,version) VALUES(?,?,?,?,?,?,?,?)');
  ins.run('4106902', 'Curitiba', 'PR', 'Sul', -25.43, -49.27, 'fixture', '1');
  ins.run('3550308', 'São Paulo', 'SP', 'Sudeste', -23.55, -46.63, 'fixture', '1');
  db.prepare("INSERT INTO talents(id,name,entity_type,blocked) VALUES('t-gusttavo','Gusttavo Lima','person',0)").run();
  return db;
}

function rawReq(port, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, agent: false, method, path, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

test('Cofre de Conectores de Ticketeiras: anti-SSRF, mascaramento, SerpAPI Google Events, Setlist.fm, Feed Disk Ingressos, Agendamento e RBAC', async () => {
  assert.equal(isSafePublicHttpsUrl('https://api.diskingressos.com.br/events.json'), true);
  assert.equal(isSafePublicHttpsUrl('http://api.diskingressos.com.br/events.json'), false);
  assert.equal(isSafePublicHttpsUrl('https://127.0.0.1/internal'), false);
  assert.equal(isSafePublicHttpsUrl('https://10.0.0.5/internal'), false);

  assert.equal(detectPlatformFromUrl('https://www.diskingressos.com.br/evento/123'), 'diskingressos');
  assert.equal(detectPlatformFromUrl('https://www.eventim.com.br/event/abc'), 'eventim');
  assert.equal(parseGoogleEventDate({ start_date: '19 de dez.' }, 2026), '2026-12-19');
  assert.equal(parseGoogleEventDate({ start_date: 'Dec 22, 2026' }, 2026), '2026-12-22');

  const tmpDir = mkdtempSync(join(tmpdir(), 'radar-ev-conn-'));
  const vaultFile = join(tmpDir, 'events-connectors.json');
  const db = setupDb();

  const mockFetcher = async (urlStr, opts = {}) => {
    const u = String(urlStr);
    if (u.startsWith('https://serpapi.com/search.json')) {
      return new Response(
        JSON.stringify({
          events_results: [
            {
              title: 'Gusttavo Lima — Buteco Curitiba',
              date: { start_date: '19 de dez.' },
              venue: { name: 'Pedreira Paulo Leminski' },
              ticket_info: [{ link: 'https://www.diskingressos.com.br/evento/gl-cwb' }]
            },
            {
              title: 'Festival Rock Brasil em Curitiba',
              date: { start_date: '20 de dez.' },
              venue: { name: 'Teatro Positivo' },
              ticket_info: [{ link: 'https://www.eventim.com.br/event/rock-cwb' }]
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.startsWith('https://api.setlist.fm/rest/1.0/search/setlists')) {
      assert.equal(opts.headers?.['x-api-key'], 'SLFM_SECRET_987654');
      return new Response(
        JSON.stringify({
          total: 1,
          setlist: [
            {
              id: 'sl-br-001',
              eventDate: '15-08-2026',
              url: 'https://www.setlist.fm/setlist/gusttavo-lima/2026/curitiba.html',
              tour: { name: 'Embaixador Tour' },
              venue: { name: 'Arena da Baixada', city: { name: 'Curitiba', stateCode: 'PR' } }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u === 'https://api.diskingressos.com.br/feeds/oficial.json') {
      assert.equal(opts.headers?.Authorization, 'Bearer DI_TOKEN_ABCD1234');
      return new Response(
        JSON.stringify({
          observed_on: '2026-12-03',
          items: [
            {
              external_id: 'di-feed-99',
              title: 'Stand-up Nacional em Curitiba',
              venue: 'Teatro Guaíra',
              city: 'Curitiba',
              uf: 'PR',
              event_date: '2026-12-27',
              url: 'https://www.diskingressos.com.br/evento/di-feed-99',
              modality_id: 'humor',
              price_info: 'R$ 70 a R$ 140'
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const server = createRadarServer({
    database: db,
    eventsOnly: true,
    combinedDashboard: true,
    eventsConnectorsPath: vaultFile,
    eventsConnectorFetcher: mockFetcher
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  try {
    // 1. Rejeita URL interna SSRF na configuração
    const ssrfRes = await rawReq(port, {
      method: 'POST',
      path: '/api/events/connectors/config',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectors: { diskingressos: { feedUrl: 'https://127.0.0.1/secret' } } })
    });
    assert.equal(ssrfRes.status, 400);

    // 2. Salva chaves válidas e verifica mascaramento (nunca retorna segredo em texto puro)
    const cfgRes = await rawReq(port, {
      method: 'POST',
      path: '/api/events/connectors/config',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        autoSyncEnabled: true,
        intervalHours: 24,
        connectors: {
          serpapi: { enabled: true, apiKey: 'SERP_SECRET_123456', cities: ['Curitiba/PR'] },
          setlistfm: { enabled: true, apiKey: 'SLFM_SECRET_987654', artistLimit: 5 },
          diskingressos: {
            enabled: true,
            feedUrl: 'https://api.diskingressos.com.br/feeds/oficial.json',
            bearerToken: 'DI_TOKEN_ABCD1234'
          }
        }
      })
    });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.text.includes('SERP_SECRET_123456'), false);
    assert.equal(cfgRes.text.includes('SLFM_SECRET_987654'), false);
    assert.equal(cfgRes.text.includes('DI_TOKEN_ABCD1234'), false);

    // 3. Executa SerpAPI Google Events -> importa 2 eventos em 2 plataformas (diskingressos + eventim) e casa Gusttavo Lima no Radar 360°
    const runSerp = await rawReq(port, {
      method: 'POST',
      path: '/api/events/connectors/run',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectorId: 'serpapi' })
    });
    assert.equal(runSerp.status, 200);
    assert.equal(runSerp.json.imported, 2);
    assert.deepEqual(runSerp.json.platformsTouched.sort(), ['diskingressos', 'eventim']);

    // 4. Executa Setlist.fm -> importa histórico real de turnê do Gusttavo Lima em Curitiba
    const runSetlist = await rawReq(port, {
      method: 'POST',
      path: '/api/events/connectors/run',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectorId: 'setlistfm' })
    });
    assert.equal(runSetlist.status, 200);
    assert.equal(runSetlist.json.imported, 1);

    // 5. Executa Feed Disk Ingressos -> importa evento de humor com preço
    const runDi = await rawReq(port, {
      method: 'POST',
      path: '/api/events/connectors/run',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectorId: 'diskingressos' })
    });
    assert.equal(runDi.status, 200);
    assert.equal(runDi.json.imported, 1);

    // Confirma consolidação unificada em /api/events/trends (4 eventos únicos de 3 plataformas, Gusttavo Lima com recorrência 2 em Curitiba!)
    const tr = eventQuery(db, '/api/events/trends', new URLSearchParams('basis=event_date&start=1900-01-01&end=2199-12-31'));
    assert.equal(tr.total, 4);
    const glRec = tr.artistCityRecurrence.find(x => x.artist === 'Gusttavo Lima');
    assert.ok(glRec);
    assert.equal(glRec.eventsCount, 2);

    // 6. Ciclo automático agendado roda na 1ª vez e respeita intervalo na 2ª
    const cycle1 = await runScheduledEventConnectorsCycle(db, { customPath: vaultFile, fetcher: mockFetcher });
    assert.equal(cycle1.ran, true);
    assert.equal(cycle1.results.length, 3);
    const cycle2 = await runScheduledEventConnectorsCycle(db, { customPath: vaultFile, fetcher: mockFetcher });
    assert.equal(cycle2.ran, false);
    assert.equal(cycle2.reason, 'not_due');

    // 7. RBAC externo: anônimo leva 401 em /api/events/connectors/status
    const extAnon = await rawReq(port, {
      path: '/api/events/connectors/status',
      headers: { Host: 'radardetalentos.net.br' }
    });
    assert.equal(extAnon.status, 401);
  } finally {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
