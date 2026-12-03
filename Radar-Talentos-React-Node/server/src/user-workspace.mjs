import { randomUUID } from 'node:crypto';
import { FilterError } from './radar.mjs';
import { getMonitoredWatchlist } from './menu-integration.mjs';
import {
  RADAR_PERMISSIONS_CATALOG,
  ensureDefaultAdminUser,
  isAdminRole,
  resolveSessionContext
} from './users.mjs';

const VALID_EXPERIENCE_MODES = new Set(['simple', 'advanced']);
const VALID_OPP_STATUSES = new Set(['aberta', 'em_prospeccao', 'negociacao', 'convertida', 'arquivada']);
const VALID_ALERT_STATUSES = new Set(['novo', 'em_analise', 'acompanhado', 'encaminhado', 'encerrado']);
const VALID_COLORS = new Set(['#38bdf8', '#a855f7', '#22c55e', '#f59e0b', '#ec4899', '#ef4444', '#14b8a6', '#eab308']);

async function readJsonBody(req, maxBytes = 65536) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Payload muito grande');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('JSON inválido');
    err.statusCode = 400;
    throw err;
  }
}

function sendJson(res, status, data, isHead = false) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(isHead ? undefined : JSON.stringify(data));
}

function safeParseJson(text, fallback = {}) {
  try {
    const parsed = JSON.parse(String(text || ''));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function ensureUserPreferencesRow(db, userId) {
  if (!db || !userId) return null;
  const existing = db.prepare('SELECT * FROM user_profile_preferences WHERE user_id = ?').get(userId);
  if (existing) return existing;
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO user_profile_preferences(
       user_id, experience_mode, default_uf, default_region, default_network,
       default_category, last_artist_id, preferences_json, legacy_migrated, updated_at
     ) VALUES (?, 'simple', '', '', '', '', '', '{}', 0, ?)`
  ).run(userId, nowIso);
  return db.prepare('SELECT * FROM user_profile_preferences WHERE user_id = ?').get(userId);
}

/**
 * Migra dados legados globais (monitored_watchlist e territorial_opportunities)
 * uma única vez para o perfil Administrador principal, preservando 100% do histórico
 * pré-isolamento sem contaminar contas novas de outros usuários.
 */
export function ensureUserLegacyMigration(db, user) {
  if (!db || !user?.id) return;
  const pref = ensureUserPreferencesRow(db, user.id);
  if (!pref || pref.legacy_migrated === 1) return;

  const nowIso = new Date().toISOString();
  const shouldInheritLegacy = isAdminRole(user.role);

  if (shouldInheritLegacy) {
    try {
      const hasUserWl = db.prepare('SELECT count(*) AS n FROM user_watchlist WHERE user_id = ?').get(user.id)?.n || 0;
      if (hasUserWl === 0) {
        const legacyRows = db.prepare('SELECT * FROM monitored_watchlist WHERE pinned = 1').all();
        const ins = db.prepare(
          `INSERT OR IGNORE INTO user_watchlist(user_id, talent_id, tracking_status, notes, pinned, added_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const r of legacyRows) {
          ins.run(user.id, r.talent_id, r.tracking_status, r.notes || '', r.pinned, r.added_at || nowIso, r.updated_at || nowIso);
        }
      }
    } catch {}

    try {
      const hasUserOpp = db.prepare('SELECT count(*) AS n FROM user_territorial_opportunities WHERE user_id = ?').get(user.id)?.n || 0;
      if (hasUserOpp === 0) {
        const legacyOpps = db.prepare('SELECT * FROM territorial_opportunities').all();
        const insOpp = db.prepare(
          `INSERT OR IGNORE INTO user_territorial_opportunities(
             opportunity_id, user_id, alert_id, artist_id, territory_id, territory_name, uf,
             platform, metric, growth_pct, delta, action_type, action_title, reason, owner, status, notes, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
        );
        for (const o of legacyOpps) {
          insOpp.run(
            `uopp:${user.id}:${o.opportunity_id}`,
            user.id,
            o.alert_id,
            o.artist_id,
            o.territory_id,
            o.territory_name,
            o.uf,
            o.platform,
            o.metric,
            o.growth_pct,
            o.delta,
            o.action_type,
            o.action_title,
            o.reason,
            o.owner || user.displayName || 'Meu Pipeline',
            o.status || 'em_prospeccao',
            o.created_at || nowIso,
            o.updated_at || nowIso
          );
        }
      }
    } catch {}
  }

  db.prepare('UPDATE user_profile_preferences SET legacy_migrated = 1, updated_at = ? WHERE user_id = ?').run(nowIso, user.id);
}

export function getUserPreferences(db, userId) {
  const row = ensureUserPreferencesRow(db, userId);
  return {
    userId,
    experienceMode: row?.experience_mode || 'simple',
    defaultUf: row?.default_uf || '',
    defaultRegion: row?.default_region || '',
    defaultNetwork: row?.default_network || '',
    defaultCategory: row?.default_category || '',
    lastArtistId: row?.last_artist_id || '',
    extra: safeParseJson(row?.preferences_json, {}),
    updatedAt: row?.updated_at || new Date().toISOString()
  };
}

export function updateUserPreferences(db, userId, payload = {}) {
  const current = getUserPreferences(db, userId);
  const rawMode = String(payload.experienceMode ?? payload.experience_mode ?? current.experienceMode).trim().toLowerCase();
  const experienceMode = VALID_EXPERIENCE_MODES.has(rawMode) ? rawMode : current.experienceMode;
  const defaultUf = String(payload.defaultUf ?? payload.default_uf ?? current.defaultUf).trim().toUpperCase().slice(0, 4);
  const defaultRegion = String(payload.defaultRegion ?? payload.default_region ?? current.defaultRegion).trim().slice(0, 40);
  const defaultNetwork = String(payload.defaultNetwork ?? payload.default_network ?? current.defaultNetwork).trim().slice(0, 40);
  const defaultCategory = String(payload.defaultCategory ?? payload.default_category ?? current.defaultCategory).trim().slice(0, 60);
  const lastArtistId = String(payload.lastArtistId ?? payload.last_artist_id ?? current.lastArtistId).trim().slice(0, 120);

  let nextExtra = { ...current.extra };
  if (payload.extra && typeof payload.extra === 'object' && !Array.isArray(payload.extra)) {
    nextExtra = { ...nextExtra, ...payload.extra };
  }
  const extraJson = JSON.stringify(nextExtra).slice(0, 8192);
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE user_profile_preferences
     SET experience_mode = ?,
         default_uf = ?,
         default_region = ?,
         default_network = ?,
         default_category = ?,
         last_artist_id = ?,
         preferences_json = ?,
         updated_at = ?
     WHERE user_id = ?`
  ).run(experienceMode, defaultUf, defaultRegion, defaultNetwork, defaultCategory, lastArtistId, extraJson, nowIso, userId);

  return getUserPreferences(db, userId);
}

export function listUserSimulations(db, userId) {
  const rows = db
    .prepare(
      `SELECT * FROM user_saved_simulations
       WHERE user_id = ?
       ORDER BY updated_at DESC, created_at DESC
       LIMIT 100`
    )
    .all(userId);
  return rows.map(r => ({
    id: r.id,
    title: r.title,
    talentId: r.talent_id || '',
    artistName: r.artist_name,
    territoryId: r.territory_id || '',
    cityName: r.city_name,
    uf: r.uf || '',
    radiusKm: r.radius_km,
    capacity: r.capacity,
    baseTicket: r.base_ticket,
    occupancyPct: r.occupancy_pct,
    artistFee: r.artist_fee,
    otherCosts: r.other_costs,
    taxPct: r.tax_pct,
    grossRevenue: r.gross_revenue,
    netRevenue: r.net_revenue,
    operatingResult: r.operating_result,
    marginPct: r.margin_pct,
    breakEvenTickets: r.break_even_tickets,
    score: r.score,
    venueType: r.venue_type,
    notes: r.notes,
    summaryText: r.summary_text,
    payload: safeParseJson(r.payload_json, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
}

export function saveUserSimulation(db, userId, payload = {}) {
  const artistName = String(payload.artistName || payload.artist_name || '').trim().slice(0, 140);
  const cityName = String(payload.cityName || payload.city_name || '').trim().slice(0, 120);
  if (!artistName || !cityName) {
    throw new FilterError('Informe o artista e a cidade para salvar a simulação no seu perfil.');
  }
  const uf = String(payload.uf || '').trim().toUpperCase().slice(0, 4);
  const title = String(payload.title || `${artistName} em ${cityName}${uf ? '/' + uf : ''}`).trim().slice(0, 180);
  const rawTalentId = String(payload.talentId || payload.talent_id || '').trim();
  const talentExists = rawTalentId ? db.prepare('SELECT id FROM talents WHERE id = ?').get(rawTalentId) : null;
  const talentId = talentExists ? talentExists.id : null;
  const territoryId = String(payload.territoryId || payload.territory_id || '').trim().slice(0, 32);
  const radiusKm = Math.max(10, Math.min(2000, Math.round(Number(payload.radiusKm ?? payload.radius_km ?? 100) || 100)));
  const capacity = Math.max(0, Math.round(Number(payload.capacity) || 0));
  const baseTicket = Math.max(0, Number(payload.baseTicket ?? payload.base_ticket) || 0);
  const occupancyPct = Math.max(0, Math.min(100, Number(payload.occupancyPct ?? payload.occupancy_pct ?? 70) || 0));
  const artistFee = Math.max(0, Number(payload.artistFee ?? payload.artist_fee) || 0);
  const otherCosts = Math.max(0, Number(payload.otherCosts ?? payload.other_costs) || 0);
  const taxPct = Math.max(0, Math.min(95, Number(payload.taxPct ?? payload.tax_pct ?? 10) || 0));
  const grossRevenue = Number(payload.grossRevenue ?? payload.gross_revenue) || 0;
  const netRevenue = Number(payload.netRevenue ?? payload.net_revenue) || 0;
  const operatingResult = Number(payload.operatingResult ?? payload.operating_result) || 0;
  const marginPct = Number(payload.marginPct ?? payload.margin_pct) || 0;
  const breakEvenTickets = Math.max(0, Math.round(Number(payload.breakEvenTickets ?? payload.break_even_tickets) || 0));
  const score = payload.score != null && Number.isFinite(Number(payload.score)) ? Math.round(Number(payload.score)) : null;
  const venueType = String(payload.venueType || payload.venue_type || '').trim().slice(0, 140);
  const notes = String(payload.notes || '').trim().slice(0, 1000);
  const summaryText = String(payload.summaryText || payload.summary_text || '').slice(0, 4000);
  const payloadJson = JSON.stringify(payload.payload && typeof payload.payload === 'object' ? payload.payload : {}).slice(0, 8192);

  const nowIso = new Date().toISOString();
  const id = String(payload.id || '').trim() || `sim:${randomUUID().slice(0, 12)}`;
  const existing = db.prepare('SELECT id FROM user_saved_simulations WHERE id = ? AND user_id = ?').get(id, userId);

  if (existing) {
    db.prepare(
      `UPDATE user_saved_simulations
       SET title = ?, talent_id = ?, artist_name = ?, territory_id = ?, city_name = ?, uf = ?,
           radius_km = ?, capacity = ?, base_ticket = ?, occupancy_pct = ?, artist_fee = ?,
           other_costs = ?, tax_pct = ?, gross_revenue = ?, net_revenue = ?, operating_result = ?,
           margin_pct = ?, break_even_tickets = ?, score = ?, venue_type = ?, notes = ?,
           summary_text = ?, payload_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      title, talentId, artistName, territoryId, cityName, uf, radiusKm, capacity, baseTicket,
      occupancyPct, artistFee, otherCosts, taxPct, grossRevenue, netRevenue, operatingResult,
      marginPct, breakEvenTickets, score, venueType, notes, summaryText, payloadJson, nowIso,
      id, userId
    );
  } else {
    db.prepare(
      `INSERT INTO user_saved_simulations(
         id, user_id, title, talent_id, artist_name, territory_id, city_name, uf, radius_km,
         capacity, base_ticket, occupancy_pct, artist_fee, other_costs, tax_pct,
         gross_revenue, net_revenue, operating_result, margin_pct, break_even_tickets,
         score, venue_type, notes, summary_text, payload_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, userId, title, talentId, artistName, territoryId, cityName, uf, radiusKm,
      capacity, baseTicket, occupancyPct, artistFee, otherCosts, taxPct,
      grossRevenue, netRevenue, operatingResult, marginPct, breakEvenTickets,
      score, venueType, notes, summaryText, payloadJson, nowIso, nowIso
    );
  }

  return listUserSimulations(db, userId).find(s => s.id === id);
}

export function deleteUserSimulation(db, userId, simId) {
  const res = db.prepare('DELETE FROM user_saved_simulations WHERE id = ? AND user_id = ?').run(simId, userId);
  return { ok: true, deleted: res.changes > 0 };
}

export function listUserShortlists(db, userId) {
  const lists = db
    .prepare(
      `SELECT * FROM user_shortlists
       WHERE user_id = ?
       ORDER BY updated_at DESC, created_at DESC`
    )
    .all(userId);
  const items = db
    .prepare(
      `SELECT si.shortlist_id, si.talent_id, si.notes, si.added_at, t.name AS artist_name
       FROM user_shortlist_items si
       JOIN talents t ON t.id = si.talent_id
       WHERE si.user_id = ?
       ORDER BY si.added_at DESC`
    )
    .all(userId);

  const byList = new Map();
  for (const item of items) {
    if (!byList.has(item.shortlist_id)) byList.set(item.shortlist_id, []);
    byList.get(item.shortlist_id).push({
      talentId: item.talent_id,
      artistName: item.artist_name,
      notes: item.notes,
      addedAt: item.added_at
    });
  }

  return lists.map(l => {
    const listItems = byList.get(l.id) || [];
    return {
      id: l.id,
      name: l.name,
      description: l.description,
      color: l.color,
      itemCount: listItems.length,
      items: listItems,
      createdAt: l.created_at,
      updatedAt: l.updated_at
    };
  });
}

export function createUserShortlist(db, userId, payload = {}) {
  const name = String(payload.name || '').trim().slice(0, 80);
  if (!name) throw new FilterError('Informe um nome para a lista (ex.: Line-up Festival, Cotação Curitiba).');
  const description = String(payload.description || '').trim().slice(0, 300);
  const rawColor = String(payload.color || '#38bdf8').trim();
  const color = VALID_COLORS.has(rawColor) ? rawColor : '#38bdf8';
  const nowIso = new Date().toISOString();
  const id = `sl:${randomUUID().slice(0, 12)}`;

  db.prepare(
    `INSERT INTO user_shortlists(id, user_id, name, description, color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, name, description, color, nowIso, nowIso);

  return listUserShortlists(db, userId).find(l => l.id === id);
}

export function updateUserShortlist(db, userId, shortlistId, payload = {}) {
  const existing = db.prepare('SELECT * FROM user_shortlists WHERE id = ? AND user_id = ?').get(shortlistId, userId);
  if (!existing) throw new FilterError('Lista não encontrada neste perfil.');
  const name = payload.name !== undefined ? String(payload.name || '').trim().slice(0, 80) : existing.name;
  if (!name) throw new FilterError('O nome da lista não pode ficar vazio.');
  const description = payload.description !== undefined ? String(payload.description || '').trim().slice(0, 300) : existing.description;
  const rawColor = payload.color !== undefined ? String(payload.color).trim() : existing.color;
  const color = VALID_COLORS.has(rawColor) ? rawColor : existing.color;
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE user_shortlists SET name = ?, description = ?, color = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(name, description, color, nowIso, shortlistId, userId);

  return listUserShortlists(db, userId).find(l => l.id === shortlistId);
}

export function deleteUserShortlist(db, userId, shortlistId) {
  const res = db.prepare('DELETE FROM user_shortlists WHERE id = ? AND user_id = ?').run(shortlistId, userId);
  return { ok: true, deleted: res.changes > 0 };
}

export function upsertUserShortlistItem(db, userId, shortlistId, payload = {}) {
  const list = db.prepare('SELECT id FROM user_shortlists WHERE id = ? AND user_id = ?').get(shortlistId, userId);
  if (!list) throw new FilterError('Lista não encontrada neste perfil.');
  const talentId = String(payload.talentId || payload.talent_id || '').trim();
  if (!talentId) throw new FilterError('Informe o artista (talentId) para adicionar na lista.');
  const talent = db.prepare('SELECT id, name FROM talents WHERE id = ?').get(talentId);
  if (!talent) throw new FilterError('Artista não encontrado no catálogo do Radar.');
  const notes = String(payload.notes || '').trim().slice(0, 500);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO user_shortlist_items(shortlist_id, user_id, talent_id, notes, added_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(shortlist_id, talent_id) DO UPDATE SET notes = excluded.notes`
  ).run(shortlistId, userId, talentId, notes, nowIso);
  db.prepare('UPDATE user_shortlists SET updated_at = ? WHERE id = ? AND user_id = ?').run(nowIso, shortlistId, userId);

  return listUserShortlists(db, userId).find(l => l.id === shortlistId);
}

export function removeUserShortlistItem(db, userId, shortlistId, talentId) {
  const res = db
    .prepare('DELETE FROM user_shortlist_items WHERE shortlist_id = ? AND user_id = ? AND talent_id = ?')
    .run(shortlistId, userId, talentId);
  if (res.changes > 0) {
    db.prepare('UPDATE user_shortlists SET updated_at = ? WHERE id = ? AND user_id = ?').run(
      new Date().toISOString(),
      shortlistId,
      userId
    );
  }
  return { ok: true, deleted: res.changes > 0 };
}

export function listUserSavedViews(db, userId) {
  const rows = db
    .prepare(
      `SELECT * FROM user_saved_views
       WHERE user_id = ?
       ORDER BY updated_at DESC, created_at DESC
       LIMIT 60`
    )
    .all(userId);
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    page: r.page,
    queryString: r.query_string,
    filters: safeParseJson(r.filters_json, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
}

export function createUserSavedView(db, userId, payload = {}) {
  const name = String(payload.name || '').trim().slice(0, 90);
  if (!name) throw new FilterError('Informe um nome para o filtro salvo.');
  const rawPage = String(payload.page || '/').trim();
  const page = rawPage.startsWith('/') ? rawPage.slice(0, 80) : '/';
  const queryString = String(payload.queryString || payload.query_string || '').trim().slice(0, 1000);
  const filtersJson = JSON.stringify(payload.filters && typeof payload.filters === 'object' ? payload.filters : {}).slice(0, 4096);
  const nowIso = new Date().toISOString();
  const id = `view:${randomUUID().slice(0, 12)}`;

  db.prepare(
    `INSERT INTO user_saved_views(id, user_id, name, page, query_string, filters_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, name, page, queryString, filtersJson, nowIso, nowIso);

  return listUserSavedViews(db, userId).find(v => v.id === id);
}

export function deleteUserSavedView(db, userId, viewId) {
  const res = db.prepare('DELETE FROM user_saved_views WHERE id = ? AND user_id = ?').run(viewId, userId);
  return { ok: true, deleted: res.changes > 0 };
}

export function listUserOpportunities(db, userId) {
  const rows = db
    .prepare(
      `SELECT o.*, t.name AS artist_name
       FROM user_territorial_opportunities o
       LEFT JOIN talents t ON t.id = o.artist_id
       WHERE o.user_id = ?
       ORDER BY o.updated_at DESC, o.created_at DESC
       LIMIT 150`
    )
    .all(userId);
  return rows.map(r => ({
    opportunity_id: r.opportunity_id,
    alert_id: r.alert_id,
    artist_id: r.artist_id,
    artist_name: r.artist_name || r.artist_id,
    territory_id: r.territory_id,
    territory_name: r.territory_name,
    uf: r.uf,
    platform: r.platform,
    metric: r.metric,
    growth_pct: r.growth_pct,
    delta: r.delta,
    action_type: r.action_type,
    action_title: r.action_title,
    reason: r.reason,
    owner: r.owner,
    status: r.status,
    notes: r.notes || '',
    created_at: r.created_at,
    updated_at: r.updated_at
  }));
}

export function updateUserOpportunity(db, userId, oppId, payload = {}) {
  const existing = db
    .prepare('SELECT * FROM user_territorial_opportunities WHERE opportunity_id = ? AND user_id = ?')
    .get(oppId, userId);
  if (!existing) throw new FilterError('Oportunidade não encontrada no seu pipeline.');
  const rawStatus = payload.status !== undefined ? String(payload.status).trim().toLowerCase() : existing.status;
  const status = VALID_OPP_STATUSES.has(rawStatus) ? rawStatus : existing.status;
  const notes = payload.notes !== undefined ? String(payload.notes || '').slice(0, 1000) : existing.notes;
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE user_territorial_opportunities
     SET status = ?, notes = ?, updated_at = ?
     WHERE opportunity_id = ? AND user_id = ?`
  ).run(status, notes, nowIso, oppId, userId);

  return listUserOpportunities(db, userId).find(o => o.opportunity_id === oppId);
}

export function deleteUserOpportunity(db, userId, oppId) {
  const res = db
    .prepare('DELETE FROM user_territorial_opportunities WHERE opportunity_id = ? AND user_id = ?')
    .run(oppId, userId);
  return { ok: true, deleted: res.changes > 0 };
}

export function updateUserAlertState(db, userId, alertId, payload = {}) {
  const alert = db.prepare('SELECT alert_id FROM territorial_alerts WHERE alert_id = ?').get(alertId);
  if (!alert) throw new FilterError('Alerta territorial não encontrado.');
  const rawStatus = String(payload.status || 'acompanhado').trim().toLowerCase();
  const status = VALID_ALERT_STATUSES.has(rawStatus) ? rawStatus : 'acompanhado';
  const notes = String(payload.notes || '').slice(0, 800);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO user_alert_states(user_id, alert_id, status, notes, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, alert_id) DO UPDATE SET
       status = excluded.status,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(userId, alertId, status, notes, nowIso);

  return { ok: true, alert_id: alertId, status, notes, updated_at: nowIso };
}

export function getFullUserWorkspace(db, user) {
  ensureUserLegacyMigration(db, user);
  const preferences = getUserPreferences(db, user.id);
  const watchlistResult = getMonitoredWatchlist(db, new URLSearchParams(), { userId: user.id, user });
  const shortlists = listUserShortlists(db, user.id);
  const simulations = listUserSimulations(db, user.id);
  const opportunities = listUserOpportunities(db, user.id);
  const savedViews = listUserSavedViews(db, user.id);

  const perms = user.permissions || {};
  const modules = RADAR_PERMISSIONS_CATALOG.map(m => ({
    key: m.key,
    label: m.label,
    path: m.path,
    allowed: isAdminRole(user.role) || perms[m.key] !== false
  }));

  return {
    ok: true,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      email: user.email || '',
      role: user.role,
      roleLabel: user.roleLabel || user.role,
      defaultRoute: user.defaultRoute || '/',
      permissions: perms,
      modules
    },
    preferences,
    watchlist: watchlistResult.items || [],
    shortlists,
    simulations,
    opportunities,
    savedViews,
    counts: {
      watchlist: (watchlistResult.items || []).length,
      shortlists: shortlists.length,
      simulations: simulations.length,
      opportunities: opportunities.length,
      savedViews: savedViews.length,
      total:
        (watchlistResult.items || []).length +
        shortlists.length +
        simulations.length +
        opportunities.length +
        savedViews.length
    }
  };
}

export function resolveEffectiveUserForRequest(database, req, { isLocalRequest = false } = {}) {
  const ctx = resolveSessionContext(database, req);
  if (ctx?.authenticated && ctx?.effectiveUser) {
    ensureUserLegacyMigration(database, ctx.effectiveUser);
    return { user: ctx.effectiveUser, sessionCtx: ctx };
  }
  if (isLocalRequest && process.env.RADAR_REQUIRE_SESSION !== '1') {
    const fallback = ensureDefaultAdminUser(database);
    if (fallback) {
      ensureUserLegacyMigration(database, fallback);
      return { user: fallback, sessionCtx: ctx };
    }
  }
  return { user: null, sessionCtx: ctx };
}

export async function handleUserWorkspaceApi(req, res, { database, isLocalRequest = false } = {}) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const path = decodeURIComponent(urlObj.pathname);
  if (!path.startsWith('/api/profile/')) return false;
  if (!database) {
    sendJson(res, 503, { error: 'Banco indisponível' }, req.method === 'HEAD');
    return true;
  }

  const { user } = resolveEffectiveUserForRequest(database, req, { isLocalRequest });
  if (!user) {
    sendJson(res, 401, { error: 'Faça login para acessar seu espaço pessoal no Radar.' }, req.method === 'HEAD');
    return true;
  }

  try {
    const isHead = req.method === 'HEAD';

    if (path === '/api/profile/workspace' && (req.method === 'GET' || isHead)) {
      sendJson(res, 200, getFullUserWorkspace(database, user), isHead);
      return true;
    }

    if (path === '/api/profile/preferences') {
      if (req.method === 'GET' || isHead) {
        sendJson(res, 200, { ok: true, preferences: getUserPreferences(database, user.id) }, isHead);
        return true;
      }
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const preferences = updateUserPreferences(database, user.id, body);
        sendJson(res, 200, { ok: true, preferences });
        return true;
      }
    }

    if (path === '/api/profile/simulations') {
      if (req.method === 'GET' || isHead) {
        const items = listUserSimulations(database, user.id);
        sendJson(res, 200, { ok: true, total: items.length, items }, isHead);
        return true;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const simulation = saveUserSimulation(database, user.id, body);
        sendJson(res, 201, { ok: true, simulation });
        return true;
      }
    }

    const simMatch = /^\/api\/profile\/simulations\/([^/]+)$/.exec(path);
    if (simMatch && req.method === 'DELETE') {
      const result = deleteUserSimulation(database, user.id, simMatch[1]);
      sendJson(res, result.deleted ? 200 : 404, result);
      return true;
    }

    if (path === '/api/profile/shortlists') {
      if (req.method === 'GET' || isHead) {
        const items = listUserShortlists(database, user.id);
        sendJson(res, 200, { ok: true, total: items.length, items }, isHead);
        return true;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const shortlist = createUserShortlist(database, user.id, body);
        sendJson(res, 201, { ok: true, shortlist });
        return true;
      }
    }

    const slItemDelMatch = /^\/api\/profile\/shortlists\/([^/]+)\/items\/([^/]+)$/.exec(path);
    if (slItemDelMatch && req.method === 'DELETE') {
      const result = removeUserShortlistItem(database, user.id, slItemDelMatch[1], slItemDelMatch[2]);
      sendJson(res, result.deleted ? 200 : 404, result);
      return true;
    }

    const slItemsMatch = /^\/api\/profile\/shortlists\/([^/]+)\/items$/.exec(path);
    if (slItemsMatch && req.method === 'POST') {
      const body = await readJsonBody(req);
      const shortlist = upsertUserShortlistItem(database, user.id, slItemsMatch[1], body);
      sendJson(res, 200, { ok: true, shortlist });
      return true;
    }

    const slMatch = /^\/api\/profile\/shortlists\/([^/]+)$/.exec(path);
    if (slMatch) {
      if (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'POST') {
        const body = await readJsonBody(req);
        const shortlist = updateUserShortlist(database, user.id, slMatch[1], body);
        sendJson(res, 200, { ok: true, shortlist });
        return true;
      }
      if (req.method === 'DELETE') {
        const result = deleteUserShortlist(database, user.id, slMatch[1]);
        sendJson(res, result.deleted ? 200 : 404, result);
        return true;
      }
    }

    if (path === '/api/profile/views') {
      if (req.method === 'GET' || isHead) {
        const items = listUserSavedViews(database, user.id);
        sendJson(res, 200, { ok: true, total: items.length, items }, isHead);
        return true;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const view = createUserSavedView(database, user.id, body);
        sendJson(res, 201, { ok: true, view });
        return true;
      }
    }

    const viewMatch = /^\/api\/profile\/views\/([^/]+)$/.exec(path);
    if (viewMatch && req.method === 'DELETE') {
      const result = deleteUserSavedView(database, user.id, viewMatch[1]);
      sendJson(res, result.deleted ? 200 : 404, result);
      return true;
    }

    if (path === '/api/profile/opportunities' && (req.method === 'GET' || isHead)) {
      const items = listUserOpportunities(database, user.id);
      sendJson(res, 200, { ok: true, total: items.length, items }, isHead);
      return true;
    }

    const oppMatch = /^\/api\/profile\/opportunities\/([^/]+)$/.exec(path);
    if (oppMatch) {
      if (req.method === 'PATCH' || req.method === 'PUT' || req.method === 'POST') {
        const body = await readJsonBody(req);
        const opportunity = updateUserOpportunity(database, user.id, oppMatch[1], body);
        sendJson(res, 200, { ok: true, opportunity });
        return true;
      }
      if (req.method === 'DELETE') {
        const result = deleteUserOpportunity(database, user.id, oppMatch[1]);
        sendJson(res, result.deleted ? 200 : 404, result);
        return true;
      }
    }

    const alertStateMatch = /^\/api\/profile\/alerts\/([^/]+)\/status$/.exec(path);
    if (alertStateMatch && (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH')) {
      const body = await readJsonBody(req);
      const result = updateUserAlertState(database, user.id, alertStateMatch[1], body);
      sendJson(res, 200, result);
      return true;
    }

    sendJson(res, 405, { error: 'Método não permitido nesta rota de perfil.' });
    return true;
  } catch (err) {
    const code = err instanceof FilterError ? 400 : err.statusCode || 500;
    sendJson(res, code, { error: err.message || 'Falha ao processar dados do perfil.' });
    return true;
  }
}
