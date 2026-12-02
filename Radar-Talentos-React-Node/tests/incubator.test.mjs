import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/src/database/index.mjs';
import { createRadarServer } from '../server/src/app.mjs';
import { syncAllMenusData } from '../server/src/menu-integration.mjs';
import {
  openIncubatorDatabase,
  sweepSubThresholdFromProduction,
  recordIncubatedCheckObservation,
  runSilentIncubatorCheckCycle,
  promoteTalentToProduction,
  getIncubatorStatus,
  exportIncubatorCsv
} from '../server/src/incubator.mjs';

function seedArtist(db, { id, name, reach, network = 'Deezer', observedOn = '2026-11-10', deezerId = '999001' }) {
  const now = '2026-11-10T12:00:00.000Z';
  db.prepare('INSERT INTO talents(id, name, blocked, created_at) VALUES (?, ?, 0, ?)').run(id, name, now);
  db.prepare('INSERT OR IGNORE INTO categories(name) VALUES (?)').run('Música');
  const cat = db.prepare('SELECT id FROM categories WHERE name = ?').get('Música');
  db.prepare('INSERT OR IGNORE INTO talent_categories(talent_id, category_id) VALUES (?, ?)').run(id, cat.id);
  const accId = `${id}-${network.toLowerCase()}`;
  const url = network === 'Deezer' ? `https://www.deezer.com/artist/${deezerId}` : `https://example.com/${id}`;
  if (['Instagram', 'YouTube', 'Spotify'].includes(network)) {
    db.prepare(
      `INSERT INTO social_accounts(id, talent_id, network, external_id, url, identity_confirmed, identity_source, collection_state)
       VALUES (?, ?, ?, ?, ?, 1, 'test', 'collected')`
    ).run(accId, id, network, deezerId, url);
  }
  db.prepare(
    `INSERT INTO commercial_accounts(id, talent_id, network, url, identity_source)
     VALUES (?, ?, ?, ?, 'test')`
  ).run(accId, id, network, url);
  db.prepare(
    `INSERT INTO metric_current(account_id, talent_id, network, metric, value, observed_on, collected_at, source, status)
     VALUES (?, ?, ?, 'followers', ?, ?, ?, 'Deezer Simple API', 'available')`
  ).run(accId, id, network, reach, observedOn, now);
  db.prepare(
    `INSERT INTO media_metric_series(talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology)
     VALUES (?, ?, 'followers', ?, ?, 'Deezer Simple API', 'oficial', ?, ?, 'Teste')`
  ).run(id, network, observedOn, reach, url, now);
}

test('Incubadora Silenciosa (Modo B): arquiva <= 100k fora da produção, preserva histórico e promove automaticamente > 100k', async () => {
  const radarDb = openDatabase(':memory:');
  const incDb = openIncubatorDatabase(':memory:');
  try {
    seedArtist(radarDb, { id: 'art-sub100', name: 'Artista Emergente 45k', reach: 45_000, deezerId: '123456' });
    // Visualizações (views) altas NÃO devem impedir o arquivamento quando seguidores/inscritos são <= 100k
    radarDb
      .prepare(
        `INSERT INTO metric_current(account_id, talent_id, network, metric, value, observed_on, collected_at, source, status)
         VALUES ('art-sub100-yt', 'art-sub100', 'YouTube', 'views', 5000000, '2026-11-10', '2026-11-10T12:00:00.000Z', 'YouTube Data API v3', 'available')`
      )
      .run();
    seedArtist(radarDb, { id: 'art-prod', name: 'Artista Producao 350k', reach: 350_000, deezerId: '654321' });

    // 1. Varredura move <= 100k para incubator.sqlite e mantém > 100k na produção
    const sweep = sweepSubThresholdFromProduction(radarDb, incDb, { force: true });
    assert.equal(sweep.archivedCount, 1);
    assert.equal(sweep.archived[0].talentId, 'art-sub100');

    assert.equal(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get('art-sub100'), undefined);
    assert.ok(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get('art-prod'));

    const st1 = getIncubatorStatus(incDb);
    assert.equal(st1.counts.incubating, 1);
    assert.equal(st1.items[0].talentId, 'art-sub100');
    assert.equal(st1.items[0].maxReach, 45_000);
    assert.ok(st1.items[0].historyPoints >= 1);

    // 2. Checagem silenciosa ainda abaixo de 100k (82k) grava histórico mas NÃO promove ainda
    const obs1 = recordIncubatedCheckObservation(radarDb, incDb, 'art-sub100', {
      network: 'Deezer',
      value: 82_000,
      observedOn: '2026-11-20',
      source: 'Deezer Simple API',
      evidenceUrl: 'https://www.deezer.com/artist/123456'
    });
    assert.equal(obs1.promoted, false);
    assert.equal(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get('art-sub100'), undefined);

    // 3. Ciclo silencioso via API simulada retorna 118.500 fãs -> PROMOÇÃO AUTOMÁTICA para produção com todo histórico!
    const fakeFetcher = async url => {
      assert.match(url, /api\.deezer\.com\/artist\/123456/);
      return {
        ok: true,
        async json() {
          return { id: 123456, nb_fan: 118_500, link: 'https://www.deezer.com/artist/123456' };
        }
      };
    };

    const cycle = await runSilentIncubatorCheckCycle(radarDb, incDb, { limit: 10, force: true, fetcher: fakeFetcher });
    assert.equal(cycle.checked, 1);
    assert.equal(cycle.promotedCount, 1);
    assert.equal(cycle.promoted[0].talentId, 'art-sub100');
    assert.equal(cycle.promoted[0].automatic, true);

    // Verifica restauração integral na produção incluindo histórico antigo (45k), intermediário (82k) e atual (118.5k)
    const restored = radarDb.prepare('SELECT * FROM talents WHERE id = ?').get('art-sub100');
    assert.ok(restored);
    const series = radarDb
      .prepare("SELECT observed_on, value FROM media_metric_series WHERE talent_id = ? AND metric = 'followers' ORDER BY observed_on ASC")
      .all('art-sub100');
    assert.equal(series.length, 3);
    assert.equal(series[0].value, 45_000);
    assert.equal(series[1].value, 82_000);
    assert.equal(series[2].value, 118_500);

    const csv = exportIncubatorCsv(incDb);
    assert.match(csv, /Artista Emergente 45k/);
    assert.match(csv, /promoted/);
  } finally {
    radarDb.close();
    incDb.close();
  }
});

test('Endpoints HTTP da Incubadora (/api/incubator/status, sweep, promote, export.csv)', async () => {
  const radarDb = openDatabase(':memory:');
  const incDb = openIncubatorDatabase(':memory:');
  seedArtist(radarDb, { id: 'art-http-low', name: 'Talento HTTP 28k', reach: 28_000, deezerId: '777888' });
  const server = createRadarServer({ database: radarDb, incubatorDatabase: incDb });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const swRes = await fetch(`${base}/api/incubator/sweep`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(swRes.status, 200);
    const swJson = await swRes.json();
    assert.equal(swJson.archivedCount, 1);

    const stRes = await fetch(`${base}/api/incubator/status`);
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.counts.incubating, 1);

    const csvRes = await fetch(`${base}/api/incubator/export.csv`);
    assert.equal(csvRes.status, 200);
    assert.match(await csvRes.text(), /Talento HTTP 28k/);

    // Promoção manual 1-clique via endpoint
    const prRes = await fetch(`${base}/api/incubator/promote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ talentId: 'art-http-low' })
    });
    assert.equal(prRes.status, 200);
    const prJson = await prRes.json();
    assert.equal(prJson.ok, true);
    assert.ok(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get('art-http-low'));
  } finally {
    await new Promise(resolve => server.close(resolve));
    radarDb.close();
    incDb.close();
  }
});

test('syncAllMenusData não falha com FK nem reinsere talento do catálogo arquivado na Incubadora', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-inc-sync-'));
  const incPath = path.join(tmpDir, 'incubator.sqlite');
  const prevEnv = process.env.RADAR_INCUBATOR_PATH;
  process.env.RADAR_INCUBATOR_PATH = incPath;

  const radarDb = openDatabase(':memory:');
  const incDb = openIncubatorDatabase(incPath);
  try {
    syncAllMenusData(radarDb, null, { seedOperationalMetrics: false });
    const targetId = 't-henrique-fogaca';
    assert.ok(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get(targetId));

    // Atribui métrica <= 100k para que o artista do catálogo seja arquivado na Incubadora
    radarDb
      .prepare(
        `INSERT OR REPLACE INTO metric_current(account_id, talent_id, network, metric, value, observed_on, collected_at, source, status)
         VALUES ('t-henrique-fogaca-in', ?, 'Instagram', 'followers', 42000, '2026-12-01', '2026-12-01T12:00:00.000Z', 'Teste', 'available')`
      )
      .run(targetId);

    const sweep = sweepSubThresholdFromProduction(radarDb, incDb, { force: true });
    assert.ok(sweep.archived.some(a => a.talentId === targetId));
    assert.equal(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get(targetId), undefined);

    // Reexecutar syncAllMenusData não pode lançar FOREIGN KEY constraint failed nem reinserir o incubado
    const res = syncAllMenusData(radarDb, null, { seedOperationalMetrics: false });
    assert.equal(res.ok, true);
    assert.equal(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get(targetId), undefined);
    assert.equal(radarDb.prepare('SELECT talent_id FROM talent_metadata WHERE talent_id = ?').get(targetId), undefined);
  } finally {
    radarDb.close();
    incDb.close();
    if (prevEnv === undefined) delete process.env.RADAR_INCUBATOR_PATH;
    else process.env.RADAR_INCUBATOR_PATH = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Regra multi-mídia > 100k via @handle Instagram promove artista preservando métricas < 100k de outras mídias (ex.: Camila Farani)', async () => {
  const radarDb = openDatabase(':memory:');
  const incDb = openIncubatorDatabase(':memory:');
  try {
    // Artista com apenas 99.900 inscritos no YouTube (abaixo de 100k), arquivada na Incubadora
    seedArtist(radarDb, { id: 't-camila-farani', name: 'Camila Farani', reach: 99_900, network: 'YouTube', deezerId: 'UCtestcamila' });
    const sweep = sweepSubThresholdFromProduction(radarDb, incDb, { force: true });
    assert.equal(sweep.archivedCount, 1);
    assert.equal(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get('t-camila-farani'), undefined);

    // Checagem silenciosa descobre @camilafarani no Instagram com 1.163.230 seguidores (> 100k)
    const cycle = await runSilentIncubatorCheckCycle(radarDb, incDb, {
      limit: 10,
      force: true,
      instagramLookup: async handle => {
        assert.equal(handle, 'camilafarani');
        return {
          username: 'camilafarani',
          name: 'Camila Farani',
          followersCount: 1_163_230,
          mediaCount: 5214,
          source: 'Meta Graph API v21.0 (Business Discovery)'
        };
      }
    });
    assert.equal(cycle.promotedCount, 1);
    assert.equal(cycle.promoted[0].talentId, 't-camila-farani');

    // Artista volta para o Radar com Instagram (1.163.230) E mantém os 99.900 do YouTube (mídia abaixo de 100k preservada!)
    assert.ok(radarDb.prepare('SELECT id FROM talents WHERE id = ?').get('t-camila-farani'));
    const igMetric = radarDb.prepare("SELECT value FROM metric_current WHERE talent_id = ? AND network = 'Instagram' AND metric = 'followers'").get('t-camila-farani');
    const ytMetric = radarDb.prepare("SELECT value FROM metric_current WHERE talent_id = ? AND network = 'YouTube'").get('t-camila-farani');
    const igAccount = radarDb.prepare("SELECT url FROM commercial_accounts WHERE talent_id = ? AND network = 'Instagram'").get('t-camila-farani');
    assert.equal(igMetric?.value, 1_163_230);
    assert.equal(ytMetric?.value, 99_900);
    assert.equal(igAccount?.url, 'https://instagram.com/camilafarani');
  } finally {
    radarDb.close();
    incDb.close();
  }
});
