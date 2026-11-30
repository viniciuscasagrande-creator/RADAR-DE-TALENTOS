import {openDiscovery} from './discovery/engine.mjs';
import {autoDiscoverApproveAndSyncCycle} from './discovery/http.mjs';
import {getEngineAutoSyncConfig, recordEngineAutoSyncCycle} from './acquisition.mjs';
import {readDashboardConfig} from './event-config.mjs';
import { productionSecurity } from './security.mjs';
import { createRadarServer } from './app.mjs';
import { openDatabase } from './database/index.mjs';
import { seedPilotDatabaseIfEmpty } from './seed-pilot.mjs';
import { syncAllMenusData } from './menu-integration.mjs';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const security = process.env.RADAR_REQUIRE_LOGIN === '1' ? productionSecurity() : null;
if (process.env.RADAR_REQUIRE_LOGIN === '1' && !security && !['127.0.0.1','::1','localhost'].includes(host)) {
  throw Error('Acesso externo exige autenticação');
}
const database = openDatabase();
seedPilotDatabaseIfEmpty(database);
let discoveryDb = null;
try {
  discoveryDb = openDiscovery();
  if (process.env.RADAR_PERSISTENT_REQUIRED === '1' && discoveryDb.prepare('PRAGMA quick_check').get().quick_check !== 'ok') {
    throw Error('Discovery inconsistente');
  }
  syncAllMenusData(database, discoveryDb, { seedOperationalMetrics: true });
} finally {
  discoveryDb?.close();
}
const server = createRadarServer({ database,security,eventsOnly:true,combinedDashboard:true,syncConfig:readDashboardConfig });

// Motor de Dados em segundo plano (traz continuamente dados de todas as APIs externas a cada 60 segundos e distribui nos menus automaticamente)
let engineCycling = false;
let engineInterval = null;

async function runBackgroundDataEngineCycle() {
  if (engineCycling || process.env.RADAR_DISABLE_AUTO_ENGINE === '1') return;
  const cfg = getEngineAutoSyncConfig(database);
  if (!cfg.enabled) return;
  engineCycling = true;
  let ddb = null;
  try {
    ddb = openDiscovery();
    const res = await autoDiscoverApproveAndSyncCycle(ddb, database, {
      limit: cfg.batchLimit || 6,
      force: false
    });
    if (cfg.autoDistributeMenus) {
      syncAllMenusData(database, ddb);
    }
    const summary = `Ciclo 60s concluído: YT=${res.youtubeCollected || 0} · SP=${res.spotifyCollected || 0} · DZ=${res.deezerCollected || 0} · IG=${res.instagramCollected || 0} · TT=${res.tiktokCollected || 0} · Distribuídos=${res.distributed || 0}`;
    recordEngineAutoSyncCycle(database, summary);
    server.socketHub?.broadcastEvent(
      'discovery.updated',
      { source: 'auto-engine-60s', summary, updatedAt: new Date().toISOString() },
      { sourceEdge: 'motor-60s' }
    );
  } catch {
  } finally {
    ddb?.close();
    engineCycling = false;
  }
}

function setupAutoSyncTimer(customCfg = null) {
  if (engineInterval) {
    clearInterval(engineInterval);
    engineInterval = null;
  }
  const cfg = customCfg || getEngineAutoSyncConfig(database);
  const intervalMs = Math.max(15000, Number(cfg.intervalSeconds || 60) * 1000);
  engineInterval = setInterval(runBackgroundDataEngineCycle, intervalMs);
  engineInterval.unref?.();
}

server.reconfigureAutoSyncTimer = setupAutoSyncTimer;

const initialTimer = setTimeout(runBackgroundDataEngineCycle, 10000);
initialTimer.unref?.();
setupAutoSyncTimer();

server.once('close', () => {
  clearTimeout(initialTimer);
  if (engineInterval) clearInterval(engineInterval);
  database.close();
});
server.listen(port, host, () => {
  console.log('Radar Node.js em http://' + host + ':' + port);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
