import {openDiscovery} from './discovery/engine.mjs';
import {autoDiscoverApproveAndSyncCycle} from './discovery/http.mjs';
import {getEngineAutoSyncConfig, recordEngineAutoSyncCycle} from './acquisition.mjs';
import {readDashboardConfig} from './event-config.mjs';
import { productionSecurity } from './security.mjs';
import { createRadarServer } from './app.mjs';
import { openDatabase } from './database/index.mjs';
import { seedPilotDatabaseIfEmpty } from './seed-pilot.mjs';
import { syncAllMenusData } from './menu-integration.mjs';
import {
  openIncubatorDatabase,
  sweepSubThresholdFromProduction,
  runSilentIncubatorCheckCycle,
  exportIncubatorJsonBackup
} from './incubator.mjs';
import { maybeAutoRenewInstagramToken } from './instagram-oauth.mjs';
import { runScheduledEventConnectorsCycle } from './events-connectors-store.mjs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRootDir = fileURLToPath(new URL('../../', import.meta.url));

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
  // Modo estrito: não semeia séries do catálogo e remove as já fabricadas (purgeFabricatedMetrics).
  syncAllMenusData(database, discoveryDb, { seedOperationalMetrics: false });
} finally {
  discoveryDb?.close();
}

// Incubadora Silenciosa (Modo B): arquiva fora da produção registros <= 100 mil preservando histórico e backup JSON/CSV
let bootIncubatorDb = null;
try {
  bootIncubatorDb = openIncubatorDatabase();
  const bootSweep = sweepSubThresholdFromProduction(database, bootIncubatorDb);
  if (bootSweep.archivedCount > 0) {
    try {
      exportIncubatorJsonBackup(bootIncubatorDb, resolve(projectRootDir, 'backups'));
    } catch {}
    console.log(`[Incubadora Silenciosa] ${bootSweep.summary}`);
  }
} catch (err) {
  console.warn('[Incubadora Silenciosa] Aviso na inicialização:', err?.message || err);
} finally {
  bootIncubatorDb?.close();
}
const server = createRadarServer({ database,security,eventsOnly:true,combinedDashboard:true,syncConfig:readDashboardConfig });

// Motor de Dados em segundo plano (coleta automática programada das APIs externas — padrão a cada 6 horas / 4 coletas por dia)
let engineCycling = false;
let engineInterval = null;
let initialTimer = null;

async function runBackgroundDataEngineCycle() {
  if (engineCycling || process.env.RADAR_DISABLE_AUTO_ENGINE === '1') return;
  const cfg = getEngineAutoSyncConfig(database);
  if (!cfg.enabled) return;
  engineCycling = true;
  let ddb = null;
  try {
    ddb = openDiscovery();
    const res = await autoDiscoverApproveAndSyncCycle(ddb, database, {
      limit: cfg.batchLimit || 40,
      force: false
    });
    // Nota: syncAllMenusData já executa na inicialização e autoDiscoverApproveAndSyncCycle já chama distributeVerifiedDiscoveryToRadar;
    // evitar reexecutar seed/IBGE síncrono durante o ciclo mantém o event loop HTTP responsivo (< 50ms).
    let incSummary = '';
    let incDb = null;
    try {
      incDb = openIncubatorDatabase();
      const sw = sweepSubThresholdFromProduction(database, incDb);
      const chk = await runSilentIncubatorCheckCycle(database, incDb, { limit: 15, force: false });
      const promotedNum = Number(chk.promotedCount || 0);
      if (sw.archivedCount > 0 || promotedNum > 0) {
        incSummary = ` · Incubadora: +${sw.archivedCount} arquiv. / ↑${promotedNum} promov.`;
      }
    } catch {
    } finally {
      incDb?.close();
    }
    try {
      await maybeAutoRenewInstagramToken();
    } catch {}
    try {
      const evCycle = await runScheduledEventConnectorsCycle(database);
      if (evCycle.ran && evCycle.results?.some(r => r.imported > 0)) {
        server.socketHub?.broadcastEvent(
          'events.updated',
          { source: 'scheduled-event-connectors', results: evCycle.results, updatedAt: new Date().toISOString() },
          { sourceEdge: 'motor-auto' }
        );
      }
    } catch {}
    const cycleTag = cfg.intervalLabel || `a cada ${cfg.intervalSeconds || 21600}s`;
    const summary = `Ciclo automático (${cycleTag}) concluído: YT=${res.youtubeCollected || 0} · SP=${res.spotifyCollected || 0} · DZ=${res.deezerCollected || 0} · IG=${res.instagramCollected || 0} · TT=${res.tiktokCollected || 0} · Distribuídos=${res.distributed || 0}${incSummary}`;
    recordEngineAutoSyncCycle(database, summary);
    server.invalidateReadCache?.();
    server.socketHub?.broadcastEvent(
      'discovery.updated',
      { source: 'auto-engine-scheduled', summary, updatedAt: new Date().toISOString() },
      { sourceEdge: 'motor-auto' }
    );
  } catch {
  } finally {
    ddb?.close();
    engineCycling = false;
  }
}

function setupAutoSyncTimer(customCfg = null) {
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
  if (engineInterval) {
    clearInterval(engineInterval);
    engineInterval = null;
  }
  const cfg = customCfg || getEngineAutoSyncConfig(database);
  if (!cfg.enabled) return;
  const intervalMs = Math.max(15000, Number(cfg.intervalSeconds || 21600) * 1000);
  const lastMs = cfg.lastCycleAt ? Date.parse(cfg.lastCycleAt) : NaN;
  const elapsedMs = Number.isFinite(lastMs) ? Math.max(0, Date.now() - lastMs) : intervalMs;
  const firstDelayMs = elapsedMs >= intervalMs ? 20000 : Math.max(20000, intervalMs - elapsedMs);

  initialTimer = setTimeout(() => {
    initialTimer = null;
    runBackgroundDataEngineCycle();
    engineInterval = setInterval(runBackgroundDataEngineCycle, intervalMs);
    engineInterval.unref?.();
  }, firstDelayMs);
  initialTimer.unref?.();
}

server.reconfigureAutoSyncTimer = setupAutoSyncTimer;
setupAutoSyncTimer();

server.once('close', () => {
  if (initialTimer) clearTimeout(initialTimer);
  if (engineInterval) clearInterval(engineInterval);
  database.close();
});
server.listen(port, host, () => {
  console.log('Radar Node.js em http://' + host + ':' + port);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
