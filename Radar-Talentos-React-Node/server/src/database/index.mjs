import {ensurePersistentPath} from '../persistence.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));
const migrationsDirectory = new URL('../../../database/migrations/', import.meta.url);

export function databasePath() {
  const configured = process.env.RADAR_DATABASE_PATH || 'data/radar.sqlite';
  return configured === ':memory:' ? configured : resolve(projectRoot, configured);
}

export function openDatabase(filename = databasePath()) {
  ensurePersistentPath(filename,'RADAR_DATABASE_PATH');
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 30000;');
    try { db.exec('PRAGMA journal_mode = WAL;'); } catch {}
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ) STRICT;`);
    for (const name of readdirSync(migrationsDirectory).filter(name => /^\d+_.*\.sql$/.test(name)).sort()) {
      const sql = readFileSync(new URL(name, migrationsDirectory), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const preApplied = db.prepare('SELECT checksum FROM schema_migrations WHERE name = ?').get(name);
      if (preApplied) {
        if (preApplied.checksum !== checksum) throw new Error('Migração já aplicada foi alterada: ' + name);
        continue;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const applied = db.prepare('SELECT checksum FROM schema_migrations WHERE name = ?').get(name);
        if (applied && applied.checksum !== checksum) throw new Error('Migração já aplicada foi alterada: ' + name);
        if (!applied) {
          db.exec(sql);
          db.prepare('INSERT INTO schema_migrations(name, checksum) VALUES (?, ?)').run(name, checksum);
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS metric_current (
      account_id TEXT NOT NULL,
      talent_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      network TEXT NOT NULL CHECK(network IN ('Instagram','YouTube','Spotify','TikTok','Deezer')),
      metric TEXT NOT NULL,
      value INTEGER CHECK(value IS NULL OR value >= 0),
      observed_on TEXT,
      collected_at TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','pending_source','pending_auth','error')),
      status_detail TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(account_id, metric)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS talent_metadata (
      talent_id TEXT PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
      wikidata_id TEXT,
      musicbrainz_id TEXT,
      official_website TEXT,
      agenda_url TEXT,
      genres TEXT NOT NULL DEFAULT '[]',
      country TEXT DEFAULT 'BR',
      description TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS municipality_demographics (
      municipality_code TEXT PRIMARY KEY REFERENCES municipalities(code) ON DELETE CASCADE,
      population INTEGER CHECK(population IS NULL OR population >= 0),
      gdp_per_capita REAL CHECK(gdp_per_capita IS NULL OR gdp_per_capita >= 0),
      avg_income REAL CHECK(avg_income IS NULL OR avg_income >= 0),
      urban_rate REAL CHECK(urban_rate IS NULL OR (urban_rate >= 0 AND urban_rate <= 100)),
      economic_profile TEXT NOT NULL DEFAULT '',
      demographic_source TEXT NOT NULL,
      reference_year INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS event_metadata (
      event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
      price_info TEXT,
      source_type TEXT NOT NULL DEFAULT 'ticketeira' CHECK(source_type IN ('ticketeira','agenda_oficial')),
      official_agenda_url TEXT,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS media_metric_series (
      talent_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      network TEXT NOT NULL CHECK(network IN ('Instagram','YouTube','Spotify','TikTok','Deezer')),
      metric TEXT NOT NULL,
      observed_on TEXT NOT NULL,
      value INTEGER NOT NULL CHECK(value >= 0),
      source TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'observado' CHECK(source_type IN ('oficial','relatorio_autorizado','observado','calculado')),
      evidence_url TEXT NOT NULL,
      collected_at TEXT NOT NULL,
      methodology TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(talent_id, network, metric, observed_on, source)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS spotify_repertoire (
      talent_id TEXT PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
      albums_count INTEGER CHECK(albums_count IS NULL OR albums_count >= 0),
      singles_count INTEGER CHECK(singles_count IS NULL OR singles_count >= 0),
      latest_release_title TEXT,
      latest_release_date TEXT,
      top_tracks_json TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'oficial' CHECK(source_type IN ('oficial','relatorio_autorizado','observado')),
      evidence_url TEXT NOT NULL,
      observed_on TEXT NOT NULL,
      collected_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS deezer_repertoire (
      talent_id TEXT PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
      deezer_id TEXT,
      albums_count INTEGER CHECK(albums_count IS NULL OR albums_count >= 0),
      fans_count INTEGER CHECK(fans_count IS NULL OR fans_count >= 0),
      radio_enabled INTEGER NOT NULL DEFAULT 1 CHECK(radio_enabled IN (0,1)),
      top_tracks_json TEXT NOT NULL DEFAULT '[]',
      picture_url TEXT,
      source TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'oficial' CHECK(source_type IN ('oficial','relatorio_autorizado','observado')),
      evidence_url TEXT NOT NULL,
      observed_on TEXT NOT NULL,
      collected_at TEXT NOT NULL
    ) STRICT;`);

    db.prepare("INSERT OR IGNORE INTO network_metrics(network, metric) VALUES ('Deezer', 'followers'), ('Deezer', 'albums_count')").run();

    // Atualiza tabelas existentes em disco para aceitar 'Deezer' na restrição CHECK(network IN (...))
    const needsDeezerUpgrade = tableName => {
      const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(tableName);
      return Boolean(row?.sql && !row.sql.includes("'Deezer'"));
    };
    if (needsDeezerUpgrade('commercial_accounts') || needsDeezerUpgrade('metric_current') || needsDeezerUpgrade('media_metric_series')) {
      db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;');
      try {
        if (needsDeezerUpgrade('commercial_accounts')) {
          db.exec(`
            DROP VIEW IF EXISTS commercial_observations;
            CREATE TABLE commercial_accounts_new (
              id TEXT PRIMARY KEY,
              talent_id TEXT NOT NULL REFERENCES talents(id),
              network TEXT NOT NULL CHECK(network IN ('Instagram','YouTube','Spotify','TikTok','Deezer')),
              url TEXT NOT NULL,
              identity_source TEXT NOT NULL,
              UNIQUE(network,url)
            ) STRICT;
            INSERT INTO commercial_accounts_new SELECT id, talent_id, network, url, identity_source FROM commercial_accounts;
            DROP TABLE commercial_accounts;
            ALTER TABLE commercial_accounts_new RENAME TO commercial_accounts;
            CREATE VIEW commercial_observations AS
              SELECT a.talent_id,a.network,a.url,s.metric,s.observed_on,s.value,s.source
              FROM commercial_accounts a JOIN commercial_snapshots s ON s.account_id=a.id;
          `);
        }
        if (needsDeezerUpgrade('metric_current')) {
          db.exec(`
            CREATE TABLE metric_current_new (
              account_id TEXT NOT NULL,
              talent_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
              network TEXT NOT NULL CHECK(network IN ('Instagram','YouTube','Spotify','TikTok','Deezer')),
              metric TEXT NOT NULL,
              value INTEGER CHECK(value IS NULL OR value >= 0),
              observed_on TEXT,
              collected_at TEXT NOT NULL,
              source TEXT NOT NULL,
              status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','pending_source','pending_auth','error')),
              status_detail TEXT NOT NULL DEFAULT '',
              PRIMARY KEY(account_id, metric)
            ) STRICT;
            INSERT INTO metric_current_new SELECT account_id, talent_id, network, metric, value, observed_on, collected_at, source, status, status_detail FROM metric_current;
            DROP TABLE metric_current;
            ALTER TABLE metric_current_new RENAME TO metric_current;
          `);
        }
        if (needsDeezerUpgrade('media_metric_series')) {
          db.exec(`
            CREATE TABLE media_metric_series_new (
              talent_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
              network TEXT NOT NULL CHECK(network IN ('Instagram','YouTube','Spotify','TikTok','Deezer')),
              metric TEXT NOT NULL,
              observed_on TEXT NOT NULL,
              value INTEGER NOT NULL CHECK(value >= 0),
              source TEXT NOT NULL,
              source_type TEXT NOT NULL DEFAULT 'observado' CHECK(source_type IN ('oficial','relatorio_autorizado','observado','calculado')),
              evidence_url TEXT NOT NULL,
              collected_at TEXT NOT NULL,
              methodology TEXT NOT NULL DEFAULT '',
              PRIMARY KEY(talent_id, network, metric, observed_on, source)
            ) STRICT;
            INSERT INTO media_metric_series_new SELECT talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology FROM media_metric_series;
            DROP TABLE media_metric_series;
            ALTER TABLE media_metric_series_new RENAME TO media_metric_series;
          `);
        }
        db.exec('COMMIT; PRAGMA foreign_keys = ON;');
      } catch (e) {
        try { db.exec('ROLLBACK; PRAGMA foreign_keys = ON;'); } catch {}
        throw e;
      }
    }

    db.exec(`
    CREATE TABLE IF NOT EXISTS metric_review_quarantine (
      id TEXT PRIMARY KEY,
      talent_id TEXT NOT NULL,
      account_id TEXT,
      network TEXT NOT NULL,
      metric TEXT NOT NULL,
      observed_on TEXT,
      value INTEGER,
      source TEXT NOT NULL,
      evidence_ref TEXT,
      origin_table TEXT NOT NULL,
      reason TEXT NOT NULL,
      quarantined_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS radar_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0,1)),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      permissions_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS radar_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      impersonated_user_id TEXT REFERENCES radar_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS radar_access_logs (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      user_id TEXT,
      action TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS territorial_alerts (
      alert_id TEXT PRIMARY KEY,
      episode_key TEXT NOT NULL UNIQUE,
      artist_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      territory_id TEXT NOT NULL,
      territory_name TEXT NOT NULL,
      uf TEXT NOT NULL,
      region TEXT NOT NULL,
      granularity TEXT NOT NULL DEFAULT 'municipality' CHECK(granularity IN ('municipality','state','region','country')),
      platform TEXT NOT NULL CHECK(platform IN ('Instagram','YouTube','Spotify','TikTok','Deezer','Multi-Mídia')),
      metric TEXT NOT NULL,
      baseline_value INTEGER,
      current_value INTEGER,
      delta INTEGER,
      growth_pct REAL,
      window_start TEXT NOT NULL,
      window_end TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      geo_quality TEXT NOT NULL DEFAULT 'direta' CHECK(geo_quality IN ('direta','estimada','indisponivel')),
      rule_version TEXT NOT NULL DEFAULT '1.0',
      intensity TEXT NOT NULL CHECK(intensity IN ('high','moderate','initial','stable','decline')),
      confidence TEXT NOT NULL DEFAULT 'alta' CHECK(confidence IN ('alta','media','baixa')),
      origin_class TEXT NOT NULL DEFAULT 'possivel_crescimento_espontaneo' CHECK(origin_class IN ('campanha_identificada','possivel_crescimento_espontaneo','organico_confirmado','indeterminado')),
      status TEXT NOT NULL DEFAULT 'novo' CHECK(status IN ('novo','em_analise','acompanhado','encaminhado','encerrado')),
      detected_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS territorial_opportunities (
      opportunity_id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL REFERENCES territorial_alerts(alert_id) ON DELETE CASCADE,
      artist_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      territory_id TEXT NOT NULL,
      territory_name TEXT NOT NULL,
      uf TEXT NOT NULL,
      platform TEXT NOT NULL,
      metric TEXT NOT NULL,
      growth_pct REAL,
      delta INTEGER,
      action_type TEXT NOT NULL,
      action_title TEXT NOT NULL,
      reason TEXT NOT NULL,
      owner TEXT NOT NULL DEFAULT 'Radar Comercial',
      status TEXT NOT NULL DEFAULT 'aberta' CHECK(status IN ('aberta','em_prospeccao','negociacao','convertida','arquivada')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(alert_id, action_type)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS engine_auto_sync_config (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
      interval_seconds INTEGER NOT NULL DEFAULT 21600 CHECK(interval_seconds >= 15 AND interval_seconds <= 86400),
      batch_limit INTEGER NOT NULL DEFAULT 40 CHECK(batch_limit >= 1 AND batch_limit <= 50),
      auto_distribute_menus INTEGER NOT NULL DEFAULT 1 CHECK(auto_distribute_menus IN (0,1)),
      platforms_json TEXT NOT NULL DEFAULT '["Instagram","Spotify","YouTube","TikTok","Deezer","Wikidata","MusicBrainz"]',
      last_cycle_at TEXT,
      last_cycle_summary TEXT NOT NULL DEFAULT '',
      total_cycles INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS monitored_watchlist (
      talent_id TEXT PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
      tracking_status TEXT NOT NULL DEFAULT 'monitorando' CHECK(tracking_status IN ('monitorando','alta_prioridade','em_negociacao','contratado','observacao')),
      notes TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 1 CHECK(pinned IN (0,1)),
      added_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS user_watchlist (
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      talent_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      tracking_status TEXT NOT NULL DEFAULT 'monitorando' CHECK(tracking_status IN ('monitorando','alta_prioridade','em_negociacao','contratado','observacao')),
      notes TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 1 CHECK(pinned IN (0,1)),
      added_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, talent_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_user_watchlist_user_pinned ON user_watchlist(user_id, pinned, updated_at);
    CREATE TABLE IF NOT EXISTS user_profile_preferences (
      user_id TEXT PRIMARY KEY REFERENCES radar_users(id) ON DELETE CASCADE,
      experience_mode TEXT NOT NULL DEFAULT 'simple' CHECK(experience_mode IN ('simple','advanced')),
      default_uf TEXT NOT NULL DEFAULT '',
      default_region TEXT NOT NULL DEFAULT '',
      default_network TEXT NOT NULL DEFAULT '',
      default_category TEXT NOT NULL DEFAULT '',
      last_artist_id TEXT NOT NULL DEFAULT '',
      preferences_json TEXT NOT NULL DEFAULT '{}',
      legacy_migrated INTEGER NOT NULL DEFAULT 0 CHECK(legacy_migrated IN (0,1)),
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS user_territorial_opportunities (
      opportunity_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      alert_id TEXT NOT NULL REFERENCES territorial_alerts(alert_id) ON DELETE CASCADE,
      artist_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      territory_id TEXT NOT NULL,
      territory_name TEXT NOT NULL,
      uf TEXT NOT NULL,
      platform TEXT NOT NULL,
      metric TEXT NOT NULL,
      growth_pct REAL,
      delta INTEGER,
      action_type TEXT NOT NULL,
      action_title TEXT NOT NULL,
      reason TEXT NOT NULL,
      owner TEXT NOT NULL DEFAULT 'Meu Pipeline',
      status TEXT NOT NULL DEFAULT 'em_prospeccao' CHECK(status IN ('aberta','em_prospeccao','negociacao','convertida','arquivada')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, alert_id, action_type)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_user_opp_user_territory ON user_territorial_opportunities(user_id, territory_id, created_at);
    CREATE TABLE IF NOT EXISTS user_alert_states (
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      alert_id TEXT NOT NULL REFERENCES territorial_alerts(alert_id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'novo' CHECK(status IN ('novo','em_analise','acompanhado','encaminhado','encerrado')),
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, alert_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS user_saved_simulations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      talent_id TEXT REFERENCES talents(id) ON DELETE SET NULL,
      artist_name TEXT NOT NULL,
      territory_id TEXT NOT NULL DEFAULT '',
      city_name TEXT NOT NULL,
      uf TEXT NOT NULL DEFAULT '',
      radius_km INTEGER NOT NULL DEFAULT 100,
      capacity INTEGER NOT NULL DEFAULT 0,
      base_ticket REAL NOT NULL DEFAULT 0,
      occupancy_pct REAL NOT NULL DEFAULT 70,
      artist_fee REAL NOT NULL DEFAULT 0,
      other_costs REAL NOT NULL DEFAULT 0,
      tax_pct REAL NOT NULL DEFAULT 10,
      gross_revenue REAL NOT NULL DEFAULT 0,
      net_revenue REAL NOT NULL DEFAULT 0,
      operating_result REAL NOT NULL DEFAULT 0,
      margin_pct REAL NOT NULL DEFAULT 0,
      break_even_tickets INTEGER NOT NULL DEFAULT 0,
      score INTEGER,
      venue_type TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      summary_text TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_user_sims_user ON user_saved_simulations(user_id, updated_at);
    CREATE TABLE IF NOT EXISTS user_shortlists (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#38bdf8',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_user_shortlists_user ON user_shortlists(user_id, updated_at);
    CREATE TABLE IF NOT EXISTS user_shortlist_items (
      shortlist_id TEXT NOT NULL REFERENCES user_shortlists(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      talent_id TEXT NOT NULL REFERENCES talents(id) ON DELETE CASCADE,
      notes TEXT NOT NULL DEFAULT '',
      added_at TEXT NOT NULL,
      PRIMARY KEY (shortlist_id, talent_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_user_shortlist_items_user ON user_shortlist_items(user_id, talent_id);
    CREATE TABLE IF NOT EXISTS user_saved_views (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES radar_users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      page TEXT NOT NULL DEFAULT '/',
      query_string TEXT NOT NULL DEFAULT '',
      filters_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_user_saved_views_user ON user_saved_views(user_id, updated_at);`);
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT OR IGNORE INTO engine_auto_sync_config(id, enabled, interval_seconds, batch_limit, auto_distribute_menus, updated_at)
       VALUES (1, 1, 21600, 40, 1, ?)`
    ).run(nowIso);
    const uv = Number(db.prepare('PRAGMA user_version').get()?.user_version || 0);
    if (uv < 1) {
      db.prepare(
        `UPDATE engine_auto_sync_config
         SET interval_seconds = 21600,
             batch_limit = 40,
             updated_at = ?
         WHERE id = 1 AND interval_seconds <= 300`
      ).run(nowIso);
      db.exec('PRAGMA user_version = 1');
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
