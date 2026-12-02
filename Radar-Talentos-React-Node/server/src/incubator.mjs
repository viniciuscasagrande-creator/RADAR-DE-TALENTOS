import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { requirePersistentPair } from './persistence.mjs';
import {
  fetchInstagramBusinessDiscovery,
  getInstagramOAuthPublicStatus,
  canConsumeInstagramBackgroundQuota
} from './instagram-oauth.mjs';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
export const DEFAULT_INCUBATOR_THRESHOLD = 100_000;

function normHandleText(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractInstagramHandle(accounts = [], fallbackName = '') {
  for (const acc of accounts) {
    if (acc?.network !== 'Instagram') continue;
    const rawUrl = String(acc?.url || '').trim();
    const mUrl = /instagram\.com\/@?([A-Za-z0-9_.]{1,30})(?:[/?#]|$)/i.exec(rawUrl);
    if (mUrl?.[1] && !['p', 'reel', 'reels', 'stories', 'explore', 'accounts'].includes(mUrl[1].toLowerCase())) {
      return { handle: mUrl[1].toLowerCase(), fromAccount: true };
    }
    const rawExt = String(acc?.external_id || '').trim().replace(/^@+/, '');
    if (/^[A-Za-z0-9_.]{2,30}$/.test(rawExt)) {
      return { handle: rawExt.toLowerCase(), fromAccount: true };
    }
  }
  const slug = normHandleText(fallbackName).replace(/\s+/g, '');
  if (slug.length >= 4 && slug.length <= 30) {
    return { handle: slug, fromAccount: false };
  }
  return null;
}

function instagramNameMatchesTalent(bdName, bdUsername, talentName) {
  const a = normHandleText(bdName);
  const b = normHandleText(talentName);
  if (!b) return false;
  if (a && (a === b || a.includes(b) || b.includes(a))) return true;
  const bSlug = b.replace(/\s+/g, '');
  const uSlug = String(bdUsername || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (bSlug.length >= 6 && uSlug === bSlug) return true;
  return false;
}

export function incubatorDatabasePath() {
  if (process.env.RADAR_INCUBATOR_PATH) {
    return process.env.RADAR_INCUBATOR_PATH === ':memory:'
      ? ':memory:'
      : resolve(projectRoot, process.env.RADAR_INCUBATOR_PATH);
  }
  if (process.env.RADAR_DATA_DIR) {
    return resolve(process.env.RADAR_DATA_DIR, 'incubator.sqlite');
  }
  if (process.env.RADAR_DATABASE_PATH && process.env.RADAR_DATABASE_PATH !== ':memory:') {
    return resolve(dirname(resolve(projectRoot, process.env.RADAR_DATABASE_PATH)), 'incubator.sqlite');
  }
  return resolve(projectRoot, 'data/incubator.sqlite');
}

export function openIncubatorDatabase(filename = incubatorDatabasePath()) {
  if (filename !== ':memory:') {
    requirePersistentPair(process.env);
    if (process.env.RADAR_PERSISTENT_REQUIRED === '1') {
      const root = resolve(process.env.RADAR_DATA_DIR || '/app/data');
      if (dirname(resolve(filename)) !== root) {
        throw new Error('Caminho da Incubadora fora do volume persistente configurado');
      }
    }
    mkdirSync(dirname(resolve(filename)), { recursive: true });
  }
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  try {
    db.exec('PRAGMA journal_mode = WAL;');
  } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS incubator_config (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
      mode TEXT NOT NULL DEFAULT 'silent_auto_promote' CHECK(mode IN ('frozen_vault','silent_auto_promote')),
      threshold_followers INTEGER NOT NULL DEFAULT 100000 CHECK(threshold_followers >= 100 AND threshold_followers <= 10000000),
      auto_sweep_production INTEGER NOT NULL DEFAULT 1 CHECK(auto_sweep_production IN (0,1)),
      auto_promote INTEGER NOT NULL DEFAULT 1 CHECK(auto_promote IN (0,1)),
      check_interval_hours INTEGER NOT NULL DEFAULT 24 CHECK(check_interval_hours >= 1 AND check_interval_hours <= 720),
      last_sweep_at TEXT,
      last_check_at TEXT,
      last_summary TEXT NOT NULL DEFAULT '',
      total_promoted INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS incubated_talents (
      talent_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      stage_name TEXT,
      max_reach INTEGER NOT NULL DEFAULT 0 CHECK(max_reach >= 0),
      primary_network TEXT NOT NULL DEFAULT '',
      categories_json TEXT NOT NULL DEFAULT '[]',
      modalities_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'incubating' CHECK(status IN ('incubating','promoted')),
      archived_reason TEXT NOT NULL DEFAULT '',
      archived_at TEXT NOT NULL,
      last_checked_at TEXT,
      promoted_at TEXT,
      snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS incubated_metric_history (
      talent_id TEXT NOT NULL REFERENCES incubated_talents(talent_id) ON DELETE CASCADE,
      network TEXT NOT NULL,
      metric TEXT NOT NULL,
      observed_on TEXT NOT NULL,
      value INTEGER NOT NULL CHECK(value >= 0),
      source TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'observado',
      evidence_url TEXT NOT NULL DEFAULT '',
      collected_at TEXT NOT NULL,
      methodology TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(talent_id, network, metric, observed_on, source)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS incubator_audit_log (
      id TEXT PRIMARY KEY,
      talent_id TEXT NOT NULL,
      talent_name TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('archived','checked','promoted_auto','promoted_manual','exported','config_updated')),
      reach_value INTEGER,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    ) STRICT;
  `);

  db.prepare(
    `INSERT OR IGNORE INTO incubator_config(
      id, enabled, mode, threshold_followers, auto_sweep_production, auto_promote, check_interval_hours, updated_at
    ) VALUES (1, 1, 'silent_auto_promote', ?, 1, 1, 24, ?)`
  ).run(DEFAULT_INCUBATOR_THRESHOLD, new Date().toISOString());

  return db;
}

export function getIncubatorConfig(incDb) {
  const row = incDb.prepare('SELECT * FROM incubator_config WHERE id = 1').get();
  if (!row) {
    return {
      enabled: true,
      mode: 'silent_auto_promote',
      thresholdFollowers: DEFAULT_INCUBATOR_THRESHOLD,
      autoSweepProduction: true,
      autoPromote: true,
      checkIntervalHours: 24,
      lastSweepAt: null,
      lastCheckAt: null,
      lastSummary: '',
      totalPromoted: 0,
      updatedAt: new Date().toISOString()
    };
  }
  return {
    enabled: Boolean(row.enabled),
    mode: row.mode,
    thresholdFollowers: Number(row.threshold_followers || DEFAULT_INCUBATOR_THRESHOLD),
    autoSweepProduction: Boolean(row.auto_sweep_production),
    autoPromote: Boolean(row.auto_promote),
    checkIntervalHours: Number(row.check_interval_hours || 24),
    lastSweepAt: row.last_sweep_at || null,
    lastCheckAt: row.last_check_at || null,
    lastSummary: row.last_summary || '',
    totalPromoted: Number(row.total_promoted || 0),
    updatedAt: row.updated_at
  };
}

export function updateIncubatorConfig(incDb, patch = {}) {
  const cur = getIncubatorConfig(incDb);
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : cur.enabled ? 1 : 0;
  const mode = ['frozen_vault', 'silent_auto_promote'].includes(patch.mode) ? patch.mode : cur.mode;
  const thresholdFollowers =
    patch.thresholdFollowers !== undefined
      ? Math.max(100, Math.min(10_000_000, Math.round(Number(patch.thresholdFollowers) || DEFAULT_INCUBATOR_THRESHOLD)))
      : cur.thresholdFollowers;
  const autoSweepProduction =
    patch.autoSweepProduction !== undefined ? (patch.autoSweepProduction ? 1 : 0) : cur.autoSweepProduction ? 1 : 0;
  const autoPromote = patch.autoPromote !== undefined ? (patch.autoPromote ? 1 : 0) : cur.autoPromote ? 1 : 0;
  const checkIntervalHours =
    patch.checkIntervalHours !== undefined
      ? Math.max(1, Math.min(720, Math.round(Number(patch.checkIntervalHours) || 24)))
      : cur.checkIntervalHours;
  const now = new Date().toISOString();

  incDb
    .prepare(
      `UPDATE incubator_config
       SET enabled=?, mode=?, threshold_followers=?, auto_sweep_production=?, auto_promote=?, check_interval_hours=?, updated_at=?
       WHERE id = 1`
    )
    .run(enabled, mode, thresholdFollowers, autoSweepProduction, autoPromote, checkIntervalHours, now);

  logAudit(incDb, 'system', 'Incubadora', 'config_updated', thresholdFollowers, `Modo=${mode} · Corte=${thresholdFollowers} · Ativo=${Boolean(enabled)}`);
  return getIncubatorConfig(incDb);
}

function logAudit(incDb, talentId, talentName, action, reachValue, detail = '') {
  incDb
    .prepare(
      `INSERT INTO incubator_audit_log(id, talent_id, talent_name, action, reach_value, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(randomUUID(), String(talentId), String(talentName || talentId), action, reachValue == null ? null : Math.round(Number(reachValue)), detail, new Date().toISOString());
}

function safeAll(db, sql, ...params) {
  try {
    return db.prepare(sql).all(...params);
  } catch {
    return [];
  }
}

function safeGet(db, sql, ...params) {
  try {
    return db.prepare(sql).get(...params);
  } catch {
    return null;
  }
}

/**
 * Calcula o maior alcance verificado do artista nas 5 plataformas no banco de produção.
 */
export function computeTalentMaxReach(radarDb, talentId) {
  const perNetwork = {};
  let hasAnyMetric = false;

  const register = (network, value) => {
    const num = Number(value);
    if (!network || !Number.isFinite(num) || num < 0) return;
    hasAnyMetric = true;
    if (perNetwork[network] == null || num > perNetwork[network]) {
      perNetwork[network] = num;
    }
  };

  const AUDIENCE_METRICS_SQL = "('followers','subscribers','monthly_listeners','fans')";

  for (const r of safeAll(
    radarDb,
    `SELECT network, MAX(value) AS v FROM metric_current WHERE talent_id = ? AND metric IN ${AUDIENCE_METRICS_SQL} AND value IS NOT NULL GROUP BY network`,
    talentId
  )) {
    register(r.network, r.v);
  }

  for (const r of safeAll(
    radarDb,
    `SELECT network, value FROM media_metric_series s
     WHERE s.talent_id = ?
       AND s.metric IN ${AUDIENCE_METRICS_SQL}
       AND s.observed_on = (
         SELECT MAX(s2.observed_on) FROM media_metric_series s2
         WHERE s2.talent_id = s.talent_id AND s2.network = s.network AND s2.metric = s.metric
       )`,
    talentId
  )) {
    register(r.network, r.value);
  }

  for (const r of safeAll(
    radarDb,
    `SELECT a.network, s.value FROM commercial_accounts a
     JOIN commercial_snapshots s ON s.account_id = a.id
     WHERE a.talent_id = ?
       AND s.metric IN ${AUDIENCE_METRICS_SQL}
       AND s.observed_on = (
         SELECT MAX(s2.observed_on) FROM commercial_snapshots s2
         WHERE s2.account_id = s.account_id AND s2.metric = s.metric
       )`,
    talentId
  )) {
    register(r.network, r.value);
  }

  for (const r of safeAll(
    radarDb,
    `SELECT a.network, s.value FROM social_accounts a
     JOIN metric_snapshots s ON s.account_id = a.id
     WHERE a.talent_id = ?
       AND s.metric IN ${AUDIENCE_METRICS_SQL}
       AND s.observed_on = (
         SELECT MAX(s2.observed_on) FROM metric_snapshots s2
         WHERE s2.account_id = s.account_id AND s2.metric = s.metric
       )`,
    talentId
  )) {
    register(r.network, r.value);
  }

  let maxReach = 0;
  let primaryNetwork = '';
  for (const [net, val] of Object.entries(perNetwork)) {
    if (val > maxReach) {
      maxReach = val;
      primaryNetwork = net;
    }
  }

  return { maxReach, primaryNetwork, hasAnyMetric, perNetwork };
}

/**
 * Extrai snapshot integral e sem perdas de todas as tabelas relacionadas a um artista no radar.sqlite.
 */
export function extractTalentFullSnapshot(radarDb, talentId) {
  const talent = safeGet(radarDb, 'SELECT * FROM talents WHERE id = ?', talentId);
  if (!talent) return null;

  const categories = safeAll(
    radarDb,
    `SELECT c.id, c.name FROM talent_categories tc JOIN categories c ON c.id = tc.category_id WHERE tc.talent_id = ?`,
    talentId
  );
  const topics = safeAll(
    radarDb,
    `SELECT t.id, t.category_id, t.name FROM talent_topics tt JOIN topics t ON t.id = tt.topic_id WHERE tt.talent_id = ?`,
    talentId
  );
  const modalities = safeAll(
    radarDb,
    `SELECT m.id, m.name FROM talent_modalities tm JOIN modalities m ON m.id = tm.modality_id WHERE tm.talent_id = ?`,
    talentId
  );
  const submodalities = safeAll(
    radarDb,
    `SELECT ts.modality_id, ts.submodality_id, s.name FROM talent_submodalities ts JOIN submodalities s ON s.id = ts.submodality_id WHERE ts.talent_id = ?`,
    talentId
  );
  const socialAccounts = safeAll(radarDb, 'SELECT * FROM social_accounts WHERE talent_id = ?', talentId);
  const socialIds = socialAccounts.map(a => a.id);
  const metricSnapshots = socialIds.length
    ? safeAll(
        radarDb,
        `SELECT * FROM metric_snapshots WHERE account_id IN (${socialIds.map(() => '?').join(',')})`,
        ...socialIds
      )
    : [];
  const metricCurrent = safeAll(radarDb, 'SELECT * FROM metric_current WHERE talent_id = ?', talentId);
  const commercialAccounts = safeAll(radarDb, 'SELECT * FROM commercial_accounts WHERE talent_id = ?', talentId);
  const commIds = commercialAccounts.map(a => a.id);
  const commercialSnapshots = commIds.length
    ? safeAll(
        radarDb,
        `SELECT * FROM commercial_snapshots WHERE account_id IN (${commIds.map(() => '?').join(',')})`,
        ...commIds
      )
    : [];
  const mediaMetricSeries = safeAll(radarDb, 'SELECT * FROM media_metric_series WHERE talent_id = ?', talentId);
  const talentMetadata = safeGet(radarDb, 'SELECT * FROM talent_metadata WHERE talent_id = ?', talentId);
  const spotifyRepertoire = safeGet(radarDb, 'SELECT * FROM spotify_repertoire WHERE talent_id = ?', talentId);
  const deezerRepertoire = safeGet(radarDb, 'SELECT * FROM deezer_repertoire WHERE talent_id = ?', talentId);
  const regionalAudience = safeAll(radarDb, 'SELECT * FROM regional_audience WHERE talent_id = ?', talentId);
  const regionalAuthorizations = safeAll(
    radarDb,
    'SELECT * FROM regional_report_authorizations WHERE talent_id = ?',
    talentId
  );
  const monitoredWatchlist = safeGet(radarDb, 'SELECT * FROM monitored_watchlist WHERE talent_id = ?', talentId);
  const territorialAlerts = safeAll(radarDb, 'SELECT * FROM territorial_alerts WHERE artist_id = ?', talentId);
  const territorialOpportunities = safeAll(
    radarDb,
    'SELECT * FROM territorial_opportunities WHERE artist_id = ?',
    talentId
  );

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    talent,
    categories,
    topics,
    modalities,
    submodalities,
    socialAccounts,
    metricSnapshots,
    metricCurrent,
    commercialAccounts,
    commercialSnapshots,
    mediaMetricSeries,
    talentMetadata,
    spotifyRepertoire,
    deezerRepertoire,
    regionalAudience,
    regionalAuthorizations,
    monitoredWatchlist,
    territorialAlerts,
    territorialOpportunities
  };
}

/**
 * Arquiva um único artista do radar.sqlite para incubator.sqlite (cópia atômica + verificação antes da remoção de produção).
 */
export function archiveTalentToIncubator(radarDb, incDb, talentId, { reason = 'Alcance abaixo do corte de produção (0 a 100 mil)', maxReach = null, primaryNetwork = '' } = {}) {
  const snap = extractTalentFullSnapshot(radarDb, talentId);
  if (!snap) return { ok: false, error: 'Artista não encontrado na produção' };

  const reachInfo = maxReach == null ? computeTalentMaxReach(radarDb, talentId) : { maxReach, primaryNetwork };
  const now = new Date().toISOString();
  const catNames = (snap.categories || []).map(c => c.name);
  const modNames = (snap.modalities || []).map(m => m.name);

  // 1. Grava integralmente no incubator.sqlite dentro de transação antes de remover da produção
  incDb.exec('BEGIN IMMEDIATE');
  try {
    incDb
      .prepare(
        `INSERT INTO incubated_talents(
          talent_id, name, stage_name, max_reach, primary_network,
          categories_json, modalities_json, status, archived_reason, archived_at, last_checked_at, promoted_at, snapshot_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'incubating', ?, ?, ?, NULL, ?)
        ON CONFLICT(talent_id) DO UPDATE SET
          name = excluded.name,
          stage_name = excluded.stage_name,
          max_reach = excluded.max_reach,
          primary_network = excluded.primary_network,
          categories_json = excluded.categories_json,
          modalities_json = excluded.modalities_json,
          status = 'incubating',
          archived_reason = excluded.archived_reason,
          archived_at = excluded.archived_at,
          last_checked_at = excluded.last_checked_at,
          promoted_at = NULL,
          snapshot_json = excluded.snapshot_json`
      )
      .run(
        talentId,
        snap.talent.name,
        snap.talent.stage_name || null,
        Math.max(0, Math.round(Number(reachInfo.maxReach || 0))),
        reachInfo.primaryNetwork || '',
        JSON.stringify(catNames),
        JSON.stringify(modNames),
        reason,
        now,
        now,
        JSON.stringify(snap)
      );

    const insHist = incDb.prepare(
      `INSERT INTO incubated_metric_history(
        talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(talent_id, network, metric, observed_on, source) DO UPDATE SET
        value = excluded.value,
        collected_at = excluded.collected_at,
        evidence_url = excluded.evidence_url`
    );

    for (const s of snap.mediaMetricSeries || []) {
      insHist.run(
        talentId,
        s.network,
        s.metric,
        s.observed_on,
        s.value,
        s.source,
        s.source_type || 'observado',
        s.evidence_url || '',
        s.collected_at || now,
        s.methodology || ''
      );
    }

    for (const m of snap.metricCurrent || []) {
      if (m.value == null || !m.observed_on) continue;
      insHist.run(
        talentId,
        m.network,
        m.metric,
        m.observed_on,
        m.value,
        m.source || 'metric_current',
        'observado',
        '',
        m.collected_at || now,
        'Snapshot atual preservado na incubação'
      );
    }

    const commAccMap = new Map((snap.commercialAccounts || []).map(a => [a.id, a]));
    for (const cs of snap.commercialSnapshots || []) {
      const acc = commAccMap.get(cs.account_id);
      if (!acc || cs.value == null) continue;
      insHist.run(
        talentId,
        acc.network,
        cs.metric,
        cs.observed_on,
        cs.value,
        cs.source || 'commercial_snapshot',
        'observado',
        acc.url || '',
        now,
        'Snapshot comercial preservado na incubação'
      );
    }

    logAudit(
      incDb,
      talentId,
      snap.talent.name,
      'archived',
      reachInfo.maxReach || 0,
      `${reason} (${reachInfo.primaryNetwork || 'sem rede líder'}: ${Number(reachInfo.maxReach || 0).toLocaleString('pt-BR')})`
    );
    incDb.exec('COMMIT');
  } catch (err) {
    try {
      incDb.exec('ROLLBACK');
    } catch {}
    throw err;
  }

  // 2. Confirma que o registro existe com integridade no incubator.sqlite antes de remover da produção
  const verified = incDb.prepare('SELECT talent_id FROM incubated_talents WHERE talent_id = ?').get(talentId);
  if (!verified) {
    throw new Error(`Falha ao verificar gravação de ${talentId} em incubator.sqlite`);
  }

  // 3. Remove de forma limpa das tabelas sem ON DELETE CASCADE e depois da tabela talents
  radarDb.exec('BEGIN IMMEDIATE');
  try {
    const commAccounts = safeAll(radarDb, 'SELECT id FROM commercial_accounts WHERE talent_id = ?', talentId);
    for (const ca of commAccounts) {
      radarDb.prepare('DELETE FROM commercial_snapshots WHERE account_id = ?').run(ca.id);
    }
    radarDb.prepare('DELETE FROM commercial_accounts WHERE talent_id = ?').run(talentId);
    radarDb.prepare('DELETE FROM regional_report_authorizations WHERE talent_id = ?').run(talentId);
    radarDb.prepare('DELETE FROM talents WHERE id = ?').run(talentId);
    radarDb.exec('COMMIT');
  } catch (err) {
    try {
      radarDb.exec('ROLLBACK');
    } catch {}
    throw err;
  }

  return {
    ok: true,
    talentId,
    name: snap.talent.name,
    maxReach: Number(reachInfo.maxReach || 0),
    primaryNetwork: reachInfo.primaryNetwork || ''
  };
}

/**
 * Varre o banco de produção e arquiva silenciosamente todos os artistas com métricas coletadas <= threshold (padrão 100.000).
 */
export function sweepSubThresholdFromProduction(radarDb, incDb, { threshold = null, force = false } = {}) {
  const cfg = getIncubatorConfig(incDb);
  if (!force && (!cfg.enabled || !cfg.autoSweepProduction)) {
    return { ok: true, skipped: true, archivedCount: 0, archived: [], threshold: cfg.thresholdFollowers };
  }

  const limit = threshold != null ? Number(threshold) : cfg.thresholdFollowers;
  const talents = radarDb.prepare('SELECT id, name FROM talents WHERE blocked = 0 ORDER BY name').all();
  const archived = [];

  const igReady = !force && getInstagramOAuthPublicStatus().readyForCollection;
  for (const t of talents) {
    const reach = computeTalentMaxReach(radarDb, t.id);
    if (!reach.hasAnyMetric) continue;
    // Regra multi-mídia: se QUALQUER mídia monitorada estiver acima do corte (> 100k), o artista permanece no Radar com todas as mídias (inclusive as < 100k).
    if (reach.maxReach > limit) continue;
    // Em varredura automática, não arquivar precocemente artista que possui Instagram vinculado ainda sem coleta concluída (evita arquivar artista >100k no IG quando apenas YT <100k foi coletado).
    if (!force && igReady && reach.perNetwork?.Instagram == null) {
      const hasPendingIg = safeGet(
        radarDb,
        `SELECT 1 AS ok FROM commercial_accounts ca
         LEFT JOIN metric_current mc ON mc.talent_id = ca.talent_id AND mc.network = 'Instagram' AND mc.metric = 'followers'
         WHERE ca.talent_id = ? AND ca.network = 'Instagram' AND ca.url LIKE '%instagram.com/%'
           AND (mc.collected_at IS NULL OR mc.status IN ('pending_source', 'pending_auth'))
         LIMIT 1`,
        t.id
      );
      if (hasPendingIg?.ok) continue;
    }
    if (reach.maxReach > 0 && reach.maxReach <= limit) {
      const r = archiveTalentToIncubator(radarDb, incDb, t.id, {
        reason: `Incubadora automática (alcance ≤ ${limit.toLocaleString('pt-BR')} em todas as mídias coletadas)`,
        maxReach: reach.maxReach,
        primaryNetwork: reach.primaryNetwork
      });
      if (r.ok) archived.push(r);
    }
  }

  const now = new Date().toISOString();
  const summary = `Varredura concluída (corte ≤ ${limit.toLocaleString('pt-BR')}): ${archived.length} artista(s) movido(s) para Incubadora.`;
  incDb
    .prepare('UPDATE incubator_config SET last_sweep_at = ?, last_summary = ?, updated_at = ? WHERE id = 1')
    .run(now, summary, now);

  return {
    ok: true,
    skipped: false,
    threshold: limit,
    archivedCount: archived.length,
    archived,
    summary
  };
}

/**
 * Promove um artista da Incubadora de volta para o radar.sqlite preservando TODO o histórico (inclusive novas coletas silenciosas).
 */
export function promoteTalentToProduction(radarDb, incDb, talentId, { automatic = false, newReach = null, newNetwork = '' } = {}) {
  const row = incDb.prepare('SELECT * FROM incubated_talents WHERE talent_id = ?').get(talentId);
  if (!row) return { ok: false, error: 'Artista não encontrado na Incubadora' };

  const snap = JSON.parse(row.snapshot_json);
  const extraHistory = incDb
    .prepare('SELECT * FROM incubated_metric_history WHERE talent_id = ? ORDER BY observed_on ASC')
    .all(talentId);
  const now = new Date().toISOString();

  radarDb.exec('BEGIN IMMEDIATE');
  try {
    const t = snap.talent;
    radarDb
      .prepare(
        `INSERT INTO talents(id, name, entity_type, blocked, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, entity_type = excluded.entity_type, blocked = 0`
      )
      .run(t.id, t.name, ['person', 'organization'].includes(t.entity_type) ? t.entity_type : 'person', 0, t.created_at || now);

    for (const c of snap.categories || []) {
      radarDb.prepare('INSERT OR IGNORE INTO categories(name) VALUES (?)').run(c.name);
      const catRow = radarDb.prepare('SELECT id FROM categories WHERE name = ?').get(c.name);
      if (catRow) {
        radarDb.prepare('INSERT OR IGNORE INTO talent_categories(talent_id, category_id) VALUES (?, ?)').run(t.id, catRow.id);
      }
    }

    for (const m of snap.modalities || []) {
      radarDb.prepare('INSERT OR IGNORE INTO modalities(id, name) VALUES (?, ?)').run(m.id, m.name);
      radarDb.prepare('INSERT OR IGNORE INTO talent_modalities(talent_id, modality_id) VALUES (?, ?)').run(t.id, m.id);
    }

    for (const sm of snap.submodalities || []) {
      const subRow = radarDb
        .prepare('SELECT id FROM submodalities WHERE modality_id = ? AND name = ?')
        .get(sm.modality_id, sm.name);
      if (subRow) {
        radarDb
          .prepare('INSERT OR IGNORE INTO talent_submodalities(talent_id, modality_id, submodality_id) VALUES (?, ?, ?)')
          .run(t.id, sm.modality_id, subRow.id);
      }
    }

    for (const sa of snap.socialAccounts || []) {
      if (!['Instagram', 'YouTube', 'Spotify'].includes(sa.network)) continue;
      try {
        radarDb
          .prepare(
            `INSERT INTO social_accounts(id, talent_id, network, external_id, url, identity_confirmed, identity_source, content_language, collection_state, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET url = excluded.url, external_id = excluded.external_id, identity_confirmed = excluded.identity_confirmed`
          )
          .run(
            sa.id,
            t.id,
            sa.network,
            sa.external_id || null,
            sa.url || 'https://www.wikidata.org',
            sa.identity_confirmed ?? 1,
            sa.identity_source || 'incubator-restore',
            sa.content_language || null,
            ['queued', 'collected', 'error', 'paused'].includes(sa.collection_state) ? sa.collection_state : 'collected',
            sa.created_at || now
          );
      } catch {}
    }

    for (const ms of snap.metricSnapshots || []) {
      try {
        radarDb
          .prepare(
            `INSERT OR IGNORE INTO metric_snapshots(account_id, network, metric, observed_on, value, source, collected_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(ms.account_id, ms.network, ms.metric, ms.observed_on, ms.value, ms.source, ms.collected_at || now);
      } catch {}
    }

    for (const mc of snap.metricCurrent || []) {
      try {
        radarDb
          .prepare(
            `INSERT INTO metric_current(account_id, talent_id, network, metric, value, observed_on, collected_at, source, status, status_detail)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(account_id, metric) DO UPDATE SET value = excluded.value, observed_on = excluded.observed_on, collected_at = excluded.collected_at`
          )
          .run(
            mc.account_id,
            t.id,
            mc.network,
            mc.metric,
            mc.value,
            mc.observed_on || null,
            mc.collected_at || now,
            mc.source || 'incubator-restore',
            mc.status || 'available',
            mc.status_detail || ''
          );
      } catch {}
    }

    for (const ca of snap.commercialAccounts || []) {
      try {
        radarDb
          .prepare(
            `INSERT OR IGNORE INTO commercial_accounts(id, talent_id, network, url, identity_source)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(ca.id, t.id, ca.network, ca.url, ca.identity_source);
      } catch {}
    }

    for (const cs of snap.commercialSnapshots || []) {
      try {
        radarDb
          .prepare(
            `INSERT OR IGNORE INTO commercial_snapshots(account_id, metric, observed_on, value, source)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(cs.account_id, cs.metric, cs.observed_on, cs.value, cs.source);
      } catch {}
    }

    const insSeries = radarDb.prepare(
      `INSERT INTO media_metric_series(talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(talent_id, network, metric, observed_on, source) DO UPDATE SET
         value = excluded.value, collected_at = excluded.collected_at`
    );

    for (const s of snap.mediaMetricSeries || []) {
      try {
        insSeries.run(
          t.id,
          s.network,
          s.metric,
          s.observed_on,
          s.value,
          s.source,
          s.source_type || 'observado',
          s.evidence_url || 'https://www.wikidata.org',
          s.collected_at || now,
          s.methodology || ''
        );
      } catch {}
    }

    // Reaplica TODA a série histórica acumulada enquanto estava na Incubadora
    for (const h of extraHistory) {
      if (!['Instagram', 'YouTube', 'Spotify', 'TikTok', 'Deezer'].includes(h.network)) continue;
      try {
        insSeries.run(
          t.id,
          h.network,
          h.metric,
          h.observed_on,
          h.value,
          h.source,
          ['oficial', 'relatorio_autorizado', 'observado', 'calculado'].includes(h.source_type) ? h.source_type : 'observado',
          h.evidence_url || 'https://api.deezer.com',
          h.collected_at || now,
          h.methodology || 'Histórico acumulado na Incubadora Silenciosa'
        );
        // Atualiza commercial_accounts / social_accounts e metric_current para refletir o perfil e o novo valor promovido
        const existingComm = (snap.commercialAccounts || []).find(a => a.network === h.network);
        const accId =
          existingComm?.id ||
          (snap.socialAccounts || []).find(a => a.network === h.network)?.id ||
          `${t.id}-${h.network.toLowerCase()}`;
        const accUrl = h.evidence_url || existingComm?.url || '';
        if (accUrl && /^https?:\/\//i.test(accUrl)) {
          radarDb
            .prepare(
              `INSERT INTO commercial_accounts(id, talent_id, network, url, identity_source)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET url = excluded.url`
            )
            .run(accId, t.id, h.network, accUrl, h.source || 'incubator-promote');
          if (['Instagram', 'YouTube', 'Spotify'].includes(h.network)) {
            const mIg = /instagram\.com\/@?([A-Za-z0-9_.]{1,30})/i.exec(accUrl);
            radarDb
              .prepare(
                `INSERT INTO social_accounts(id, talent_id, network, external_id, url, identity_confirmed, identity_source, collection_state, created_at)
                 VALUES (?, ?, ?, ?, ?, 1, ?, 'collected', ?)
                 ON CONFLICT(id) DO UPDATE SET url = excluded.url, external_id = COALESCE(excluded.external_id, social_accounts.external_id), identity_confirmed = 1, collection_state = 'collected'`
              )
              .run(accId, t.id, h.network, mIg?.[1] || null, accUrl, h.source || 'incubator-promote', now);
          }
        }
        radarDb
          .prepare(
            `INSERT INTO metric_current(account_id, talent_id, network, metric, value, observed_on, collected_at, source, status, status_detail)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'available', 'Promovido da Incubadora')
             ON CONFLICT(account_id, metric) DO UPDATE SET
               value = CASE WHEN excluded.observed_on >= COALESCE(metric_current.observed_on, '') THEN excluded.value ELSE metric_current.value END,
               observed_on = CASE WHEN excluded.observed_on >= COALESCE(metric_current.observed_on, '') THEN excluded.observed_on ELSE metric_current.observed_on END,
               collected_at = excluded.collected_at,
               status = 'available'`
          )
          .run(accId, t.id, h.network, h.metric, h.value, h.observed_on, h.collected_at || now, h.source);
      } catch {}
    }

    if (snap.talentMetadata) {
      const md = snap.talentMetadata;
      radarDb
        .prepare(
          `INSERT INTO talent_metadata(talent_id, wikidata_id, musicbrainz_id, official_website, agenda_url, genres, country, description, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(talent_id) DO UPDATE SET updated_at = excluded.updated_at`
        )
        .run(
          t.id,
          md.wikidata_id || null,
          md.musicbrainz_id || null,
          md.official_website || null,
          md.agenda_url || null,
          md.genres || '[]',
          md.country || 'BR',
          md.description || '',
          md.updated_at || now
        );
    }

    if (snap.spotifyRepertoire) {
      const sp = snap.spotifyRepertoire;
      radarDb
        .prepare(
          `INSERT OR IGNORE INTO spotify_repertoire(talent_id, albums_count, singles_count, latest_release_title, latest_release_date, top_tracks_json, source, source_type, evidence_url, observed_on, collected_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          t.id,
          sp.albums_count ?? null,
          sp.singles_count ?? null,
          sp.latest_release_title || null,
          sp.latest_release_date || null,
          sp.top_tracks_json || '[]',
          sp.source,
          sp.source_type || 'oficial',
          sp.evidence_url,
          sp.observed_on,
          sp.collected_at || now
        );
    }

    if (snap.deezerRepertoire) {
      const dz = snap.deezerRepertoire;
      radarDb
        .prepare(
          `INSERT OR IGNORE INTO deezer_repertoire(talent_id, deezer_id, albums_count, fans_count, radio_enabled, top_tracks_json, picture_url, source, source_type, evidence_url, observed_on, collected_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          t.id,
          dz.deezer_id || null,
          dz.albums_count ?? null,
          dz.fans_count ?? null,
          dz.radio_enabled ?? 1,
          dz.top_tracks_json || '[]',
          dz.picture_url || null,
          dz.source,
          dz.source_type || 'oficial',
          dz.evidence_url,
          dz.observed_on,
          dz.collected_at || now
        );
    }

    if (snap.monitoredWatchlist) {
      const wl = snap.monitoredWatchlist;
      radarDb
        .prepare(
          `INSERT OR IGNORE INTO monitored_watchlist(talent_id, tracking_status, notes, pinned, added_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(t.id, wl.tracking_status || 'monitorando', wl.notes || '', wl.pinned ?? 1, wl.added_at || now, now);
    }

    radarDb.exec('COMMIT');
  } catch (err) {
    try {
      radarDb.exec('ROLLBACK');
    } catch {}
    throw err;
  }

  const finalReach = newReach != null ? Number(newReach) : Number(row.max_reach || 0);
  const finalNet = newNetwork || row.primary_network || '';
  incDb.exec('BEGIN IMMEDIATE');
  try {
    incDb
      .prepare(
        `UPDATE incubated_talents
         SET status = 'promoted', max_reach = ?, primary_network = ?, promoted_at = ?, last_checked_at = ?
         WHERE talent_id = ?`
      )
      .run(Math.max(0, Math.round(finalReach)), finalNet, now, now, talentId);
    incDb
      .prepare('UPDATE incubator_config SET total_promoted = total_promoted + 1, updated_at = ? WHERE id = 1')
      .run(now);
    logAudit(
      incDb,
      talentId,
      row.name,
      automatic ? 'promoted_auto' : 'promoted_manual',
      finalReach,
      automatic
        ? `Promoção automática: ultrapassou o corte de produção (${finalNet}: ${finalReach.toLocaleString('pt-BR')})`
        : `Promoção manual pelo Administrador para produção (${finalReach.toLocaleString('pt-BR')})`
    );
    incDb.exec('COMMIT');
  } catch (err) {
    try {
      incDb.exec('ROLLBACK');
    } catch {}
    throw err;
  }

  return {
    ok: true,
    talentId,
    name: row.name,
    maxReach: finalReach,
    primaryNetwork: finalNet,
    automatic
  };
}

/**
 * Registra uma observação coletada silenciosamente para um artista na Incubadora e promove automaticamente se cruzar o corte (> threshold).
 */
export function recordIncubatedCheckObservation(
  radarDb,
  incDb,
  talentId,
  { network, metric = 'followers', value, observedOn = new Date().toISOString().slice(0, 10), source = 'Incubadora Silenciosa', sourceType = 'oficial', evidenceUrl = '', methodology = 'Verificação silenciosa de incubadora' }
) {
  const row = incDb.prepare('SELECT * FROM incubated_talents WHERE talent_id = ?').get(talentId);
  if (!row || row.status !== 'incubating') return { ok: false, skipped: true };
  const numVal = Math.round(Number(value));
  if (!Number.isFinite(numVal) || numVal < 0) return { ok: false, skipped: true };

  const cfg = getIncubatorConfig(incDb);
  const now = new Date().toISOString();

  incDb
    .prepare(
      `INSERT INTO incubated_metric_history(
        talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(talent_id, network, metric, observed_on, source) DO UPDATE SET
        value = excluded.value, collected_at = excluded.collected_at, evidence_url = excluded.evidence_url`
    )
    .run(talentId, network, metric, observedOn, numVal, source, sourceType, evidenceUrl, now, methodology);

  const newMax = Math.max(Number(row.max_reach || 0), numVal);
  const newNet = numVal >= Number(row.max_reach || 0) ? network : row.primary_network;

  incDb
    .prepare('UPDATE incubated_talents SET max_reach = ?, primary_network = ?, last_checked_at = ? WHERE talent_id = ?')
    .run(newMax, newNet, now, talentId);

  if (cfg.autoPromote && newMax > cfg.thresholdFollowers) {
    const promoted = promoteTalentToProduction(radarDb, incDb, talentId, {
      automatic: true,
      newReach: newMax,
      newNetwork: newNet
    });
    return { ok: true, promoted: true, ...promoted };
  }

  logAudit(
    incDb,
    talentId,
    row.name,
    'checked',
    numVal,
    `Verificação silenciosa (${network}: ${numVal.toLocaleString('pt-BR')} · abaixo do corte de ${cfg.thresholdFollowers.toLocaleString('pt-BR')})`
  );
  return { ok: true, promoted: false, talentId, name: row.name, maxReach: newMax, primaryNetwork: newNet };
}

/**
 * Executa checagem leve silenciosa nos artistas incubados (Deezer Simple API / YouTube API v3 quando disponíveis)
 * e promove automaticamente para produção quem cruzar o corte (> 100.000).
 */
export async function runSilentIncubatorCheckCycle(
  radarDb,
  incDb,
  { limit = 8, force = false, fetcher = fetch, instagramLookup = null } = {}
) {
  const cfg = getIncubatorConfig(incDb);
  if (!force && (!cfg.enabled || cfg.mode !== 'silent_auto_promote')) {
    return { ok: true, skipped: true, checked: 0, promoted: [] };
  }

  if (!force && cfg.lastCheckAt) {
    const elapsedMs = Date.now() - new Date(cfg.lastCheckAt).getTime();
    if (Number.isFinite(elapsedMs) && elapsedMs < cfg.checkIntervalHours * 3600 * 1000) {
      return { ok: true, skipped: true, reason: 'interval_not_elapsed', checked: 0, promoted: [] };
    }
  }

  const candidates = incDb
    .prepare(
      `SELECT * FROM incubated_talents
       WHERE status = 'incubating'
       ORDER BY COALESCE(last_checked_at, '') ASC, max_reach DESC
       LIMIT ?`
    )
    .all(Math.max(1, Math.min(50, Number(limit) || 8)));

  const today = new Date().toISOString().slice(0, 10);
  const ytKey = (process.env.YOUTUBE_API_KEY || '').trim();
  const igOAuthReady = Boolean(instagramLookup) || (fetcher === fetch && getInstagramOAuthPublicStatus().readyForCollection);
  let checked = 0;
  const promoted = [];

  for (const row of candidates) {
    checked++;
    let snap = null;
    try {
      snap = JSON.parse(row.snapshot_json);
    } catch {
      continue;
    }

    const accounts = [...(snap.socialAccounts || []), ...(snap.commercialAccounts || [])];
    const dzAcc = accounts.find(a => a.network === 'Deezer');
    const ytAcc = accounts.find(a => a.network === 'YouTube');
    let wasPromoted = false;

    // 0. Checagem oficial no Instagram pelo @handle (Meta Graph API Business Discovery)
    if (igOAuthReady) {
      const igInfo = extractInstagramHandle(accounts, row.name);
      if (igInfo?.handle && (instagramLookup || canConsumeInstagramBackgroundQuota().allowed)) {
        try {
          const bd = instagramLookup
            ? await instagramLookup(igInfo.handle)
            : await fetchInstagramBusinessDiscovery(igInfo.handle, { fetcher, trackQuota: true });
          const validMatch = igInfo.fromAccount || instagramNameMatchesTalent(bd?.name, bd?.username, row.name);
          if (validMatch && Number.isFinite(Number(bd?.followersCount)) && Number(bd.followersCount) >= 0) {
            const cleanUser = String(bd.username || igInfo.handle).replace(/^@+/, '');
            const obs = recordIncubatedCheckObservation(radarDb, incDb, row.talent_id, {
              network: 'Instagram',
              metric: 'followers',
              value: Number(bd.followersCount),
              observedOn: today,
              source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
              sourceType: 'oficial',
              evidenceUrl: `https://instagram.com/${cleanUser}`,
              methodology: 'Checagem automática da Incubadora pelo @ do Instagram'
            });
            if (obs.promoted) {
              promoted.push(obs);
              wasPromoted = true;
            }
          }
        } catch {}
      }
    }

    // 1. Checagem leve na Deezer Simple API (pública, sem chave, 50 req/5s)
    const dzIdMatch = !wasPromoted
      ? String(dzAcc?.external_id || dzAcc?.url || snap.deezerRepertoire?.deezer_id || '').match(/(\d{2,})/)
      : null;
    if (dzIdMatch) {
      try {
        const resp = await fetcher(`https://api.deezer.com/artist/${dzIdMatch[1]}`);
        if (resp?.ok) {
          const json = await resp.json();
          if (Number.isFinite(Number(json?.nb_fan)) && Number(json.nb_fan) >= 0) {
            const obs = recordIncubatedCheckObservation(radarDb, incDb, row.talent_id, {
              network: 'Deezer',
              metric: 'followers',
              value: Number(json.nb_fan),
              observedOn: today,
              source: 'Deezer Simple API',
              sourceType: 'oficial',
              evidenceUrl: json.link || `https://www.deezer.com/artist/${dzIdMatch[1]}`,
              methodology: 'Checagem silenciosa diária da Incubadora'
            });
            if (obs.promoted) {
              promoted.push(obs);
              wasPromoted = true;
            }
          }
        }
      } catch {}
    }

    // 2. Checagem leve no YouTube Data API v3 (se chave configurada e canal UC... confirmado)
    if (!wasPromoted && ytKey && ytAcc) {
      const chMatch = String(ytAcc.external_id || ytAcc.url || '').match(/(UC[A-Za-z0-9_-]{20,})/);
      if (chMatch) {
        try {
          const resp = await fetcher(
            `https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${encodeURIComponent(chMatch[1])}&key=${encodeURIComponent(ytKey)}`
          );
          if (resp?.ok) {
            const json = await resp.json();
            const stats = json?.items?.[0]?.statistics;
            if (stats && !stats.hiddenSubscriberCount && Number.isFinite(Number(stats.subscriberCount))) {
              const obs = recordIncubatedCheckObservation(radarDb, incDb, row.talent_id, {
                network: 'YouTube',
                metric: 'subscribers',
                value: Number(stats.subscriberCount),
                observedOn: today,
                source: 'YouTube Data API v3',
                sourceType: 'oficial',
                evidenceUrl: `https://www.youtube.com/channel/${chMatch[1]}`,
                methodology: 'Checagem silenciosa diária da Incubadora'
              });
              if (obs.promoted) {
                promoted.push(obs);
              }
            }
          }
        } catch {}
      }
    }

    if (!wasPromoted) {
      incDb
        .prepare('UPDATE incubated_talents SET last_checked_at = ? WHERE talent_id = ?')
        .run(new Date().toISOString(), row.talent_id);
    }
  }

  const now = new Date().toISOString();
  const summary = `Checagem silenciosa concluída: ${checked} verificado(s) · ${promoted.length} promovido(s) automaticamente (> ${cfg.thresholdFollowers.toLocaleString('pt-BR')}).`;
  incDb
    .prepare('UPDATE incubator_config SET last_check_at = ?, last_summary = ?, updated_at = ? WHERE id = 1')
    .run(now, summary, now);

  return {
    ok: true,
    skipped: false,
    checked,
    promotedCount: promoted.length,
    promoted,
    summary
  };
}

export function getIncubatedIdsAndNames(filename = incubatorDatabasePath()) {
  const ids = new Set();
  const names = new Set();
  if (!filename || filename === ':memory:' || !existsSync(filename)) {
    return { ids, names };
  }
  let db = null;
  try {
    db = new DatabaseSync(filename, { readOnly: true });
    const rows = db.prepare("SELECT talent_id, name FROM incubated_talents WHERE status = 'incubating'").all();
    for (const r of rows) {
      if (r.talent_id) ids.add(String(r.talent_id));
      if (r.name) names.add(String(r.name).toLowerCase().trim());
    }
  } catch {
  } finally {
    try {
      db?.close();
    } catch {}
  }
  return { ids, names };
}

export function getIncubatorStatus(incDb) {
  const config = getIncubatorConfig(incDb);
  const items = incDb
    .prepare(
      `SELECT talent_id, name, stage_name, max_reach, primary_network, categories_json, modalities_json,
              status, archived_reason, archived_at, last_checked_at, promoted_at,
              (SELECT count(*) FROM incubated_metric_history h WHERE h.talent_id = incubated_talents.talent_id) AS history_points
       FROM incubated_talents
       ORDER BY CASE WHEN status = 'incubating' THEN 0 ELSE 1 END, max_reach DESC, name ASC`
    )
    .all()
    .map(r => ({
      talentId: r.talent_id,
      name: r.name,
      stageName: r.stage_name || '',
      maxReach: Number(r.max_reach || 0),
      primaryNetwork: r.primary_network || '',
      categories: JSON.parse(r.categories_json || '[]'),
      modalities: JSON.parse(r.modalities_json || '[]'),
      status: r.status,
      archivedReason: r.archived_reason || '',
      archivedAt: r.archived_at,
      lastCheckedAt: r.last_checked_at || null,
      promotedAt: r.promoted_at || null,
      historyPoints: Number(r.history_points || 0)
    }));

  const incubatingCount = items.filter(i => i.status === 'incubating').length;
  const promotedCount = items.filter(i => i.status === 'promoted').length;
  const historyTotal = incDb.prepare('SELECT count(*) AS n FROM incubated_metric_history').get().n;
  const logs = incDb
    .prepare('SELECT * FROM incubator_audit_log ORDER BY created_at DESC LIMIT 30')
    .all();

  return {
    ok: true,
    config,
    counts: {
      incubating: incubatingCount,
      promoted: promotedCount,
      total: items.length,
      historyPoints: Number(historyTotal || 0)
    },
    items,
    logs
  };
}

export function exportIncubatorCsv(incDb) {
  const status = getIncubatorStatus(incDb);
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['talent_id', 'nome', 'status', 'alcance_maximo', 'rede_lider', 'categorias', 'pontos_historico', 'arquivado_em', 'ultima_checagem', 'promovido_em', 'motivo'].join(',')
  ];
  for (const item of status.items) {
    lines.push(
      [
        esc(item.talentId),
        esc(item.name),
        esc(item.status),
        item.maxReach,
        esc(item.primaryNetwork),
        esc(item.categories.join('; ')),
        item.historyPoints,
        esc(item.archivedAt),
        esc(item.lastCheckedAt || ''),
        esc(item.promotedAt || ''),
        esc(item.archivedReason)
      ].join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function exportIncubatorJsonBackup(incDb, targetDir = null) {
  const config = getIncubatorConfig(incDb);
  const talents = incDb.prepare('SELECT * FROM incubated_talents ORDER BY max_reach DESC').all();
  const history = incDb.prepare('SELECT * FROM incubated_metric_history ORDER BY talent_id, observed_on').all();
  const payload = {
    exportedAt: new Date().toISOString(),
    config,
    talents: talents.map(t => ({ ...t, snapshot: JSON.parse(t.snapshot_json) })),
    history
  };
  if (targetDir) {
    mkdirSync(targetDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const jsonPath = resolve(targetDir, `incubator-backup-${stamp}.json`);
    const csvPath = resolve(targetDir, `incubator-backup-${stamp}.csv`);
    writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');
    writeFileSync(csvPath, exportIncubatorCsv(incDb), 'utf8');
    return { payload, jsonPath, csvPath };
  }
  return { payload };
}
