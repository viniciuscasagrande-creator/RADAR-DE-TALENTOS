import { risingDiscoveries } from './rising-discoveries.mjs';
import { attachEdgeToEdgeSocketHub } from './realtime-socket.mjs';
import { accelerationDiscoveries } from './acceleration-discoveries.mjs';
import { distributeArtistStats } from './indicator-distribution.mjs';
import { currentDashboard } from './discovery/current-dashboard.mjs';
import {
  openIncubatorDatabase,
  getIncubatorStatus,
  updateIncubatorConfig,
  sweepSubThresholdFromProduction,
  runSilentIncubatorCheckCycle,
  promoteTalentToProduction,
  exportIncubatorCsv,
  exportIncubatorJsonBackup
} from './incubator.mjs';
import {
  getInstagramOAuthPublicStatus,
  saveInstagramOAuthStore,
  clearInstagramToken,
  loadInstagramOAuthStore,
  buildInstagramOAuthAuthorizeUrl,
  completeInstagramOAuthCallback,
  exchangeTokenForLongLived,
  refreshStoredInstagramToken,
  fetchInstagramBusinessDiscovery
} from './instagram-oauth.mjs';
import {
  acquisitionStatus,
  getEngineAutoSyncConfig,
  updateEngineAutoSyncConfig,
  testApiConnectorLive
} from './acquisition.mjs';
import {
  getCrossMenuSummary,
  getDemographicsSummary,
  getArtistMediaStats,
  answerRadarAiQuery,
  getMonitoredWatchlist,
  mutateMonitoredWatchlist,
  listRecentCollections
} from './menu-integration.mjs';
import {
  buildTerritorialIntelligenceMap,
  getTerritoryIntelligenceDetail,
  listTerritorialAlerts,
  createTerritorialOpportunity
} from './territorial-intelligence.mjs';
import { buildReportsHub, buildCsvDocument, runEngineExtractionForReports } from './reports.mjs';
import { handleDiscovery, triggerSingleApiConnector } from './discovery/http.mjs';
import { searchDeezerSimpleApi, DEEZER_API_SPEC } from './discovery/global-search.mjs';
import { handleUsersApi, resolveSessionContext, isAdminRole, hasUsersAdminPower } from './users.mjs';
import { handleUserWorkspaceApi, resolveEffectiveUserForRequest } from './user-workspace.mjs';
import { openDiscovery, listCandidates } from './discovery/engine.mjs';
import { discoveryStatus } from './discovery.mjs';
import { commercialCompatibility } from './commercial-compatibility.mjs';
import { commercialInsights } from './commercial-insights.mjs';
import { commercialQuery } from './commercial.mjs';
import { regionalDashboard } from './regional-dashboard.mjs';
import { operationsStatus, runOperations } from './operations.mjs';
import { readEventConfig } from './event-config.mjs';
import { authenticate } from './security.mjs';
import { opportunityQuery } from './opportunities.mjs';
import { audienceStatus } from './audience.mjs';
import { eventQuery, importEvents, parseCsvEvents, resolveEventConflict } from './events.mjs';
import {
  getEventsConnectorsPublicStatus,
  saveEventsConnectorsStore,
  runSingleEventConnector
} from './events-connectors-store.mjs';
import { radarQuery, FilterError } from './radar.mjs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { resolve, sep, extname } from 'node:path';

const dist = fileURLToPath(new URL('../../dashboard', import.meta.url));
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};
const compressibleExtensions = new Set(['.html', '.js', '.css', '.json', '.svg']);

function acceptsGzip(req) {
  const enc = String(req.headers?.['accept-encoding'] || '').toLowerCase();
  return enc.includes('gzip');
}

function sendBufferResponse(req, res, statusCode, headers, rawBuf, precomputedGz = null, compressible = true) {
  const outHeaders = { ...headers };
  const useGzip = compressible && rawBuf.length >= 1024 && acceptsGzip(req);
  if (useGzip) {
    const gz = precomputedGz || gzipSync(rawBuf, { level: 6 });
    outHeaders['Content-Encoding'] = 'gzip';
    outHeaders['Vary'] = 'Accept-Encoding';
    outHeaders['Content-Length'] = gz.length;
    res.writeHead(statusCode, outHeaders).end(req.method === 'HEAD' ? undefined : gz);
    return;
  }
  outHeaders['Content-Length'] = rawBuf.length;
  res.writeHead(statusCode, outHeaders).end(req.method === 'HEAD' ? undefined : rawBuf);
}

function isTrustedProxyAddress(addr = '') {
  const clean = String(addr).replace(/^::ffff:/, '');
  return (
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.') ||
    clean.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)
  );
}

export function resolveClientIp(req) {
  const remote = req.socket?.remoteAddress || 'unknown';
  if (process.env.RADAR_TRUST_PROXY !== '0' && isTrustedProxyAddress(remote)) {
    const cfIp = req.headers?.['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim() && cfIp.trim().length <= 64) {
      return cfIp.trim();
    }
    const xff = req.headers?.['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const first = xff.split(',')[0].trim();
      if (first && first.length <= 64) return first;
    }
    const realIp = req.headers?.['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim() && realIp.trim().length <= 64) {
      return realIp.trim();
    }
  }
  return remote;
}

export function createRadarServer({
  database,
  incubatorDatabase = null,
  instagramSecretsPath = null,
  instagramFetcher = fetch,
  eventsConnectorsPath = null,
  eventsConnectorFetcher = fetch,
  security = null,
  eventsOnly = false,
  combinedDashboard = false,
  syncConfig = readEventConfig,
  syncOptions = {}
} = {}) {
  const withIncubatorDb = fn => {
    if (incubatorDatabase) return fn(incubatorDatabase);
    const inc = openIncubatorDatabase();
    try {
      return fn(inc);
    } finally {
      inc.close();
    }
  };
  const withIncubatorDbAsync = async fn => {
    if (incubatorDatabase) return await fn(incubatorDatabase);
    const inc = openIncubatorDatabase();
    try {
      return await fn(inc);
    } finally {
      inc.close();
    }
  };
  const requests = new Map();
  const authRateRequests = new Map();
  let syncing = false;
  let lastSync = null;
  let socketHub = null;
  const readCacheEnabled = process.env.NODE_ENV === 'production';
  const readCache = new Map();
  const inFlightRefresh = new Set();
  const staticFileCache = new Map();
  const invalidateReadCache = (prefix = '') => {
    if (!prefix) {
      for (const k of [...readCache.keys()]) {
        if (!k.startsWith('/api/radar/geography') && !k.startsWith('/api/radar/municipalities') && !k.startsWith('/api/radar/modalities')) {
          readCache.delete(k);
        }
      }
      return;
    }
    for (const k of [...readCache.keys()]) {
      if (k.startsWith(prefix)) readCache.delete(k);
    }
  };
  const buildCachedJsonEntry = payload => {
    const buf = Buffer.from(JSON.stringify(payload), 'utf8');
    const gz = buf.length >= 1024 ? gzipSync(buf, { level: 6 }) : null;
    const hash = createHash('sha1').update(buf).digest('base64url').slice(0, 12);
    return { ts: Date.now(), buf, gz, etag: `W/"${buf.length}-${hash}"` };
  };
  const sendCachedJson = (req, res, cacheKey, ttlMs, computeFn, opts = {}) => {
    const browserCache = opts.browserCacheControl || 'no-store';
    const useEtag = Boolean(opts.useEtag);
    const sendEntry = entry => {
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': browserCache
      };
      if (useEtag && entry.etag) {
        headers['ETag'] = entry.etag;
        if (req.headers?.['if-none-match'] === entry.etag) {
          res.writeHead(304, headers).end();
          return;
        }
      }
      sendBufferResponse(req, res, 200, headers, entry.buf, entry.gz, true);
    };

    if (readCacheEnabled && (req.method === 'GET' || req.method === 'HEAD')) {
      const hit = readCache.get(cacheKey);
      if (hit) {
        const age = Date.now() - hit.ts;
        if (age < ttlMs) {
          sendEntry(hit);
          return;
        }
        // Stale-while-revalidate: entrega imediata (< 1 ms) e atualiza em segundo plano
        if (age < ttlMs * 3) {
          sendEntry(hit);
          if (!inFlightRefresh.has(cacheKey)) {
            inFlightRefresh.add(cacheKey);
            const t = setTimeout(() => {
              try {
                const fresh = buildCachedJsonEntry(computeFn());
                readCache.set(cacheKey, fresh);
              } catch {
              } finally {
                inFlightRefresh.delete(cacheKey);
              }
            }, 15);
            t.unref?.();
          }
          return;
        }
      }
    }
    const payload = computeFn();
    const entry = buildCachedJsonEntry(payload);
    if (readCacheEnabled && (req.method === 'GET' || req.method === 'HEAD')) {
      if (readCache.size > 120) invalidateReadCache();
      readCache.set(cacheKey, entry);
    }
    sendEntry(entry);
  };

  const server = createServer({ requestTimeout: 30000, headersTimeout: 15000, maxHeaderSize: 16384 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );

    const now = Date.now();
    const ip = resolveClientIp(req);
    let rawPath = '/';
    try {
      rawPath = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const rawHostEarly = String(req.headers?.host || '').toLowerCase().split(':')[0];
    const isLocalRequestEarly =
      !rawHostEarly || rawHostEarly === 'localhost' || rawHostEarly === '127.0.0.1' || rawHostEarly === '[::1]' || rawHostEarly === '::1';

    // Rate-limit rigoroso específico para rotas públicas de autenticação (anti brute-force)
    if (
      req.method === 'POST' &&
      (rawPath === '/api/auth/login' || rawPath === '/api/auth/register-request' || rawPath === '/api/auth/request-access')
    ) {
      if (authRateRequests.size > 5000) {
        for (const [k, v] of authRateRequests) {
          if (now - v.start >= 60000) authRateRequests.delete(k);
        }
      }
      let aRate = authRateRequests.get(ip);
      if (!aRate || now - aRate.start >= 60000) {
        aRate = { start: now, count: 0 };
        authRateRequests.set(ip, aRate);
      }
      if (++aRate.count > 25) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60' }).end(
          JSON.stringify({ error: 'Muitas tentativas de autenticação deste endereço. Aguarde 1 minuto.' })
        );
        return;
      }
    }

    if (requests.size > 10000) {
      for (const [k, v] of requests) {
        if (now - v.start >= 60000) requests.delete(k);
      }
    }
    let rate = requests.get(ip);
    if (!rate || now - rate.start >= 60000) {
      rate = { start: now, count: 0 };
      if (requests.size < 10000 || requests.has(ip)) {
        requests.set(ip, rate);
      } else {
        res.writeHead(429).end();
        return;
      }
    }
    const hasSessionCookie = /(?:^|;\s*)radar_session=/.test(String(req.headers?.cookie || ''));
    const maxReqPerMin = hasSessionCookie && (req.method === 'GET' || req.method === 'HEAD') ? 600 : 300;
    if (++rate.count > maxReqPerMin) {
      res.writeHead(429, { 'Retry-After': '60' }).end();
      return;
    }

    // Proteção CSRF em requisições de escrita externas: valida cabeçalho Origin e Sec-Fetch-Site
    if (!isLocalRequestEarly && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const secFetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase().trim();
      if (secFetchSite === 'cross-site') {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          JSON.stringify({ error: 'Requisição cross-site bloqueada (proteção CSRF).' })
        );
        return;
      }
      if (req.headers?.origin) {
        let originHost = '';
        try {
          originHost = new URL(String(req.headers.origin)).hostname.toLowerCase();
        } catch {}
        const allowedOriginHosts = new Set([
          rawHostEarly,
          'radardetalentos.net.br',
          'www.radardetalentos.net.br'
        ]);
        if (!originHost || !allowedOriginHosts.has(originHost)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify({ error: 'Origem não autorizada (proteção CSRF).' })
          );
          return;
        }
      }
    }

    // Blindagem Nível 1: em acesso externo (ou RADAR_REQUIRE_SESSION=1), TODAS as rotas /api/* exigem sessão válida (+ RBAC admin nas rotas administrativas)
    const enforceApiSession = (!isLocalRequestEarly || process.env.RADAR_REQUIRE_SESSION === '1') && rawPath.startsWith('/api/') && Boolean(database);
    if (enforceApiSession) {
      const publicApiPaths = new Set([
        '/api/health',
        '/api/auth/login',
        '/api/auth/logout',
        '/api/auth/me',
        '/api/auth/register-request',
        '/api/auth/request-access',
        '/api/instagram-oauth/callback'
      ]);
      if (!publicApiPaths.has(rawPath)) {
        const sessionCtx = resolveSessionContext(database, req);
        if (!sessionCtx?.authenticated || !sessionCtx?.effectiveUser) {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            req.method === 'HEAD'
              ? undefined
              : JSON.stringify({ error: 'Sessão obrigatória. Faça login para acessar a API do Radar.' })
          );
          return;
        }
        const isUsersAdminRoute = rawPath === '/api/users' || rawPath.startsWith('/api/users/');
        if (isUsersAdminRoute && !hasUsersAdminPower(sessionCtx.user)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            req.method === 'HEAD'
              ? undefined
              : JSON.stringify({ error: 'Acesso restrito a administradores de usuários.' })
          );
          return;
        }
        const isAdminOnlyApiRoute =
          rawPath === '/api/acquisition/auto-sync-config' ||
          rawPath === '/api/acquisition/trigger-connector' ||
          rawPath === '/api/acquisition/test-connector' ||
          rawPath.startsWith('/api/incubator/') ||
          (rawPath.startsWith('/api/instagram-oauth/') && rawPath !== '/api/instagram-oauth/callback') ||
          rawPath === '/api/operations/sync' ||
          rawPath === '/api/realtime/publish' ||
          rawPath === '/api/reports/extract-now' ||
          rawPath === '/api/events/import-batch' ||
          rawPath === '/api/events/conflicts/resolve' ||
          rawPath.startsWith('/api/events/connectors/') ||
          (rawPath.startsWith('/api/discovery/') && req.method !== 'GET' && req.method !== 'HEAD' && rawPath !== '/api/discovery/global-search');
        if (isAdminOnlyApiRoute && !isAdminRole(sessionCtx.user?.role)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            req.method === 'HEAD'
              ? undefined
              : JSON.stringify({ error: 'Operação administrativa restrita ao perfil Administrador.' })
          );
          return;
        }
        // Validação granular das 11 permissões do perfil logado (effectiveUser) diretamente na API
        const effUser = sessionCtx.effectiveUser;
        if (effUser && !isAdminRole(effUser.role)) {
          const perms = effUser.permissions || {};
          let deniedModule = null;
          if (rawPath.startsWith('/api/events/') && perms.events === false) deniedModule = 'events';
          else if (rawPath === '/api/radar/ai-query' && perms.radar_ai === false) deniedModule = 'radar_ai';
          else if (rawPath.startsWith('/api/reports/') && perms.reports === false) deniedModule = 'reports';
          else if (rawPath === '/api/commercial/compatibility' && perms.commercial === false && perms.simulator_pl === false) deniedModule = 'simulator_pl';
          else if (rawPath.startsWith('/api/commercial/') && perms.commercial === false) deniedModule = 'commercial';
          else if (rawPath.startsWith('/api/acquisition/') && perms.acquisition === false) deniedModule = 'acquisition';
          else if (rawPath.startsWith('/api/discovery/') && rawPath !== '/api/discovery/global-search' && perms.discovery === false) deniedModule = 'discovery';
          if (deniedModule) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              req.method === 'HEAD'
                ? undefined
                : JSON.stringify({ error: `Acesso ao módulo "${deniedModule}" não está liberado para este perfil.`, deniedModule })
            );
            return;
          }
        }
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      invalidateReadCache();
    }

    if ((security || req.url !== '/api/discovery/status') && (await handleDiscovery(req, res, { radar: database, security }))) {
      if (req.method === 'POST' && socketHub) {
        socketHub.broadcastEvent('discovery.updated', { url: req.url, updatedAt: new Date().toISOString() }, { sourceEdge: 'discovery-engine' });
      }
      return;
    }

    if (await handleUsersApi(req, res, { database, security, resolveClientIp, socketHub })) {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && socketHub) {
        socketHub.broadcastEvent('users.updated', { url: req.url, method: req.method, updatedAt: new Date().toISOString() }, { sourceEdge: 'iam-gateway' });
      }
      return;
    }

    if (await handleUserWorkspaceApi(req, res, { database, isLocalRequest: isLocalRequestEarly })) {
      return;
    }

    if (
      !['GET', 'HEAD'].includes(req.method) &&
      !(eventsOnly && req.method === 'POST' && req.url === '/api/operations/sync') &&
      !(req.method === 'POST' && req.url === '/api/realtime/publish') &&
      !(req.method === 'POST' && req.url === '/api/reports/extract-now') &&
      !(req.method === 'POST' && req.url === '/api/acquisition/auto-sync-config') &&
      !(req.method === 'POST' && (req.url === '/api/acquisition/test-connector' || req.url === '/api/acquisition/trigger-connector')) &&
      !(req.method === 'POST' && req.url?.startsWith('/api/radar/watchlist')) &&
      !(req.method === 'POST' && req.url?.startsWith('/api/incubator/')) &&
      !(req.method === 'POST' && req.url?.startsWith('/api/instagram-oauth/')) &&
      !(req.method === 'POST' && (req.url === '/api/events/import-batch' || req.url === '/api/events/conflicts/resolve' || req.url?.startsWith('/api/events/connectors/'))) &&
      !(req.method === 'POST' && (req.url?.startsWith('/api/radar/territorial-opportunities') || req.url?.startsWith('/api/radar/alerts/')))
    ) {
      res.writeHead(405, { Allow: 'GET, HEAD, POST' }).end();
      return;
    }

    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);

      if (path === '/api/health') {
        if (database) {
          try {
            database.prepare('SELECT 1').get();
          } catch {
            res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false }));
            return;
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: true }));
        return;
      }

      if (/^\/(.*\/)?tiktok[A-Za-z0-9_-]*\.txt$/i.test(path)) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : 'tiktok-developers-site-verification=f8787Q2dLcnUXfPyq8PnW85aKsPZRnZA');
        return;
      }

      const rawHost = String(req.headers?.host || '').toLowerCase().split(':')[0];
      const isLocalRequest = !rawHost || rawHost === 'localhost' || rawHost === '127.0.0.1' || rawHost === '[::1]' || rawHost === '::1';
      if (!isLocalRequest && process.env.RADAR_BLOCK_EXTERNAL === '1') {
        if (path.startsWith('/api/')) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ error: 'Acesso externo temporariamente bloqueado para manutenção e validação interna.' }));
          return;
        }
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(
          req.method === 'HEAD'
            ? undefined
            : `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Acesso Restrito — Ambiente em Manutenção</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070312;color:#f4f0ff;font-family:Inter,system-ui,sans-serif;padding:24px}.card{max-width:460px;width:100%;background:rgba(20,12,38,0.92);border:1.5px solid rgba(168,85,247,0.45);border-radius:16px;padding:32px 28px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.65)}.lock{width:48px;height:48px;margin:0 auto 14px;border-radius:12px;background:rgba(168,85,247,0.16);border:1px solid rgba(0,240,255,0.4);display:flex;align-items:center;justify-content:center;font-size:22px}.tag{display:inline-block;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#00f0ff;font-weight:700;margin-bottom:8px}h1{font-size:20px;margin:0 0 10px;color:#fff}p{font-size:13.5px;line-height:1.55;color:#c4b5fd;margin:0}</style></head><body><div class="card"><div class="lock">🔒</div><span class="tag">AMBIENTE PRIVADO &bull; ACESSO EXTERNO BLOQUEADO</span><h1>Sistema em Atualização Técnica</h1><p>O acesso externo está temporariamente bloqueado durante a validação e homologação interna de melhorias. Tente novamente mais tarde.</p></div></body></html>`
        );
        return;
      }

      if (!authenticate(req, security) && !['/terms.html', '/privacy.html'].includes(path)) {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Radar", charset="UTF-8"' }).end();
        return;
      }

      if (path === '/api/realtime/status') {
        const status = socketHub ? socketHub.getHubStatus() : { ok: false, activeConnections: 0 };
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(status)
        );
        return;
      }

      if (path === '/api/realtime/publish' && req.method === 'POST') {
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 65536) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
          return;
        }
        const topic = String(body.topic || 'edge.telemetry').slice(0, 80);
        const sourceEdge = String(body.sourceEdge || 'rest-edge-bridge').slice(0, 64);
        const eventId = body.eventId ? String(body.eventId).slice(0, 80) : null;
        const result = socketHub
          ? socketHub.broadcastEvent(topic, body.payload || {}, { sourceEdge, requiresAck: body.requiresAck !== false, eventId })
          : { eventId: null, duplicate: false, deliveredTo: 0 };
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          JSON.stringify({ ok: true, ...result })
        );
        return;
      }

      if (eventsOnly && ['/api/opportunities', '/api/audience/status', '/api/radar/ranking', '/api/radar/reports'].includes(path)) {
        res.writeHead(404).end();
        return;
      }

      if (eventsOnly && path === '/api/operations/sync' && req.method === 'POST') {
        const origin = req.headers.origin;
        let same = false;
        try {
          const parsedOrigin = new URL(origin);
          same = ['http:', 'https:'].includes(parsedOrigin.protocol) && parsedOrigin.host === req.headers.host;
        } catch {}
        if (!same || req.headers['x-radar-action'] !== 'sync') {
          res.writeHead(403).end();
          return;
        }
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        if (syncing) {
          res.writeHead(409, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Sincronização já em execução' }));
          return;
        }
        let config;
        try {
          config = await syncConfig();
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(
            JSON.stringify({ error: 'Configure as fontes antes de sincronizar (config/operations.json)' })
          );
          return;
        }
        const hasEnabledJob = config.jobs.some(
          j => j.enabled && (j.kind === 'events' || (combinedDashboard && ['audience', 'metrics'].includes(j.kind)))
        );
        if (!hasEnabledJob) {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(
            JSON.stringify({ error: 'Nenhuma fonte de eventos, audiência ou oportunidade comercial habilitada' })
          );
          return;
        }
        if (syncing) {
          res.writeHead(409).end();
          return;
        }
        syncing = true;
        lastSync = null;
        res.writeHead(202, { 'Content-Type': 'application/json' }).end(JSON.stringify({ accepted: true }));
        runOperations(database, config, {
          ...syncOptions,
          ignoreSchedule: true,
          inbox: syncOptions.inbox ?? process.env.RADAR_INBOX ?? 'data/inbox',
          secretsDir: syncOptions.secretsDir ?? process.env.RADAR_SECRETS_DIR ?? 'data/secrets'
        })
          .then(r => {
            lastSync = { runs: r };
            socketHub?.broadcastEvent('operations.sync_completed', { runsCount: Array.isArray(r) ? r.length : 0, finishedAt: new Date().toISOString() }, { sourceEdge: 'operations-worker' });
          })
          .catch(() => {
            lastSync = { error: 'Falha operacional; verifique banco e configuração' };
            socketHub?.broadcastEvent('operations.sync_failed', { error: lastSync.error, finishedAt: new Date().toISOString() }, { sourceEdge: 'operations-worker' });
          })
          .finally(() => {
            syncing = false;
          });
        return;
      }

      if (path === '/api/indicators/artist') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const p = new URL(req.url, 'http://localhost').searchParams;
        const talent = p.get('talent') || '';
        const end = p.get('end') || new Date().toISOString().slice(0, 10);
        if (!talent || talent.length > 150 || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Parâmetros inválidos' }));
          return;
        }
        let ddb = null;
        try {
          try {
            ddb = openDiscovery();
          } catch {}
          const source = getArtistMediaStats(database, talent, { end, discoveryDb: ddb });
          if (!source) {
            res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Artista não encontrado' }));
            return;
          }
          const data = distributeArtistStats(source, { end });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            req.method === 'HEAD' ? undefined : JSON.stringify(data)
          );
        } finally {
          ddb?.close();
        }
        return;
      }

      if (path === '/api/discoveries/rising' || path === '/api/rising') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const raw = new URL(req.url, 'http://localhost').searchParams.get('limit');
        const limit = raw === null ? 50 : Number(raw);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          res.writeHead(400).end();
          return;
        }
        const result = risingDiscoveries(database, { limit });
        const statsBuf = Buffer.from(JSON.stringify(result), 'utf8');
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          statsBuf,
          null,
          true
        );
        return;
      }

      if (path === '/api/discoveries/acceleration') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const raw = new URL(req.url, 'http://localhost').searchParams.get('limit');
        const limit = raw === null ? 50 : Number(raw);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          res.writeHead(400).end();
          return;
        }
        const result = accelerationDiscoveries(database, { limit });
        const statsBuf = Buffer.from(JSON.stringify(result), 'utf8');
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          statsBuf,
          null,
          true
        );
        return;
      }

      if (path === '/api/current-media') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const params = new URL(req.url, 'http://localhost').searchParams;
        const q = params.get('q') ?? '';
        const talent = params.get('talent') ?? '';
        if (q.length > 120 || talent.length > 150) {
          res.writeHead(400).end();
          return;
        }
        try {
          sendCachedJson(req, res, req.url, 45000, () => {
            const ddb = openDiscovery();
            try {
              return currentDashboard(ddb, database, { q, talent });
            } finally {
              ddb.close();
            }
          });
        } catch {
          res.writeHead(503, { 'Content-Type': 'application/json' }).end(
            JSON.stringify({ error: 'Indicadores atuais indisponíveis' })
          );
        }
        return;
      }

      if (path === '/api/acquisition/status') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = await acquisitionStatus(database, syncConfig);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify({ ...result, syncing })
        );
        return;
      }

      if (path === '/api/acquisition/auto-sync-config') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        if (req.method === 'POST') {
          const chunks = [];
          let totalBytes = 0;
          for await (const chunk of req) {
            totalBytes += chunk.length;
            if (totalBytes > 16384) {
              res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
              return;
            }
            chunks.push(chunk);
          }
          let body = {};
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
            return;
          }
          const updated = updateEngineAutoSyncConfig(database, body);
          if (typeof server.reconfigureAutoSyncTimer === 'function') {
            server.reconfigureAutoSyncTimer(updated);
          }
          socketHub?.broadcastEvent('engine.auto_sync_config_updated', updated, { sourceEdge: 'motor-de-dados' });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify({ ok: true, config: updated })
          );
          return;
        }
        const cfg = getEngineAutoSyncConfig(database);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify({ ok: true, config: cfg })
        );
        return;
      }

      if (path === '/api/acquisition/test-connector' && req.method === 'POST') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 16384) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
          return;
        }
        const result = await testApiConnectorLive(database, body.connectorId || 'all');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          JSON.stringify(result)
        );
        return;
      }

      if (path === '/api/acquisition/trigger-connector' && req.method === 'POST') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 16384) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
          return;
        }
        const ddb = openDiscovery();
        try {
          const result = await triggerSingleApiConnector(ddb, database, body.connectorId || 'all');
          invalidateReadCache();
          socketHub?.broadcastEvent('discovery.updated', { source: `manual-trigger:${body.connectorId || 'all'}`, ...result }, { sourceEdge: 'motor-de-dados' });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify(result)
          );
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({ ok: false, error: err?.message || 'Falha ao acionar conector' })
          );
        } finally {
          ddb.close();
        }
        return;
      }

      if (path === '/api/instagram-oauth/status') {
        const st = getInstagramOAuthPublicStatus(instagramSecretsPath);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(st)
        );
        return;
      }

      if (path === '/api/instagram-oauth/callback') {
        const qs = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`).searchParams;
        const errReason = qs.get('error_description') || qs.get('error');
        if (errReason) {
          res.writeHead(302, {
            Location: `/acquisition.html?ig_oauth=error&ig_msg=${encodeURIComponent(errReason)}#instagram-oauth-generator`,
            'Cache-Control': 'no-store'
          }).end();
          return;
        }
        try {
          await completeInstagramOAuthCallback({
            code: qs.get('code'),
            state: qs.get('state'),
            customPath: instagramSecretsPath,
            fetcher: instagramFetcher
          });
          socketHub?.broadcastEvent('instagram.oauth_updated', { connected: true, updatedAt: new Date().toISOString() }, { sourceEdge: 'instagram-oauth' });
          res.writeHead(302, {
            Location: '/acquisition.html?ig_oauth=connected#instagram-oauth-generator',
            'Cache-Control': 'no-store'
          }).end();
        } catch (err) {
          res.writeHead(302, {
            Location: `/acquisition.html?ig_oauth=error&ig_msg=${encodeURIComponent(err?.message || 'Falha OAuth Instagram')}#instagram-oauth-generator`,
            'Cache-Control': 'no-store'
          }).end();
        }
        return;
      }

      if (
        req.method === 'POST' &&
        [
          '/api/instagram-oauth/config',
          '/api/instagram-oauth/start',
          '/api/instagram-oauth/exchange',
          '/api/instagram-oauth/refresh',
          '/api/instagram-oauth/test',
          '/api/instagram-oauth/reveal-token',
          '/api/instagram-oauth/revoke'
        ].includes(path)
      ) {
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 32768) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
          return;
        }

        try {
          if (path === '/api/instagram-oauth/config') {
            const patch = {};
            if (body.appId !== undefined) patch.appId = String(body.appId).trim();
            if (body.appSecret !== undefined && String(body.appSecret).trim() !== '') patch.appSecret = String(body.appSecret).trim();
            if (body.redirectUri !== undefined) patch.redirectUri = String(body.redirectUri).trim();
            if (body.igBusinessAccountId !== undefined) patch.igBusinessAccountId = String(body.igBusinessAccountId).trim();
            saveInstagramOAuthStore(patch, instagramSecretsPath);
            const st = getInstagramOAuthPublicStatus(instagramSecretsPath);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify(st)
            );
            return;
          }
          if (path === '/api/instagram-oauth/start') {
            const fallbackOrigin = req.headers.origin || `http://${req.headers.host || '127.0.0.1:3000'}`;
            const redirectUri = String(body.redirectUri || `${fallbackOrigin}/api/instagram-oauth/callback`).trim();
            const started = buildInstagramOAuthAuthorizeUrl({ redirectUri, customPath: instagramSecretsPath });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify({ ok: true, authorizeUrl: started.authorizeUrl, redirectUri: started.redirectUri })
            );
            return;
          }
          if (path === '/api/instagram-oauth/exchange') {
            const st = await exchangeTokenForLongLived({
              shortLivedToken: body.shortLivedToken || body.token,
              appId: body.appId || '',
              appSecret: body.appSecret || '',
              igBusinessAccountId: body.igBusinessAccountId || '',
              customPath: instagramSecretsPath,
              fetcher: instagramFetcher
            });
            socketHub?.broadcastEvent('instagram.oauth_updated', { connected: st.hasToken, updatedAt: new Date().toISOString() }, { sourceEdge: 'instagram-oauth' });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify(st)
            );
            return;
          }
          if (path === '/api/instagram-oauth/refresh') {
            const st = await refreshStoredInstagramToken({ customPath: instagramSecretsPath, fetcher: instagramFetcher });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify(st)
            );
            return;
          }
          if (path === '/api/instagram-oauth/test') {
            const result = await fetchInstagramBusinessDiscovery(body.username || 'gusttavolima', {
              customPath: instagramSecretsPath,
              fetcher: instagramFetcher
            });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify(result)
            );
            return;
          }
          if (path === '/api/instagram-oauth/reveal-token') {
            const s = loadInstagramOAuthStore(instagramSecretsPath);
            if (!s.accessToken) {
              res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Nenhum token salvo.' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify({ ok: true, accessToken: s.accessToken, expiresAt: s.expiresAt })
            );
            return;
          }
          if (path === '/api/instagram-oauth/revoke') {
            clearInstagramToken(instagramSecretsPath);
            const st = getInstagramOAuthPublicStatus(instagramSecretsPath);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              JSON.stringify(st)
            );
            return;
          }
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify({ ok: false, error: err?.message || 'Erro no módulo OAuth do Instagram' })
          );
          return;
        }
      }

      if (path === '/api/incubator/status') {
        const status = withIncubatorDb(inc => getIncubatorStatus(inc));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(status)
        );
        return;
      }

      if (path === '/api/incubator/export.csv') {
        const csv = withIncubatorDb(inc => exportIncubatorCsv(inc));
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="radar-incubadora-0-100k.csv"',
          'Cache-Control': 'no-store'
        }).end(req.method === 'HEAD' ? undefined : csv);
        return;
      }

      if (path === '/api/incubator/export.json') {
        const { payload } = withIncubatorDb(inc => exportIncubatorJsonBackup(inc));
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="radar-incubadora-0-100k.json"',
          'Cache-Control': 'no-store'
        }).end(req.method === 'HEAD' ? undefined : JSON.stringify(payload, null, 2));
        return;
      }

      if (
        req.method === 'POST' &&
        ['/api/incubator/config', '/api/incubator/sweep', '/api/incubator/check', '/api/incubator/promote'].includes(path)
      ) {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 32768) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
          return;
        }

        if (path === '/api/incubator/config') {
          const config = withIncubatorDb(inc => updateIncubatorConfig(inc, body));
          socketHub?.broadcastEvent('incubator.updated', { action: 'config', config }, { sourceEdge: 'incubator' });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify({ ok: true, config })
          );
          return;
        }

        if (path === '/api/incubator/sweep') {
          const result = withIncubatorDb(inc =>
            sweepSubThresholdFromProduction(database, inc, {
              threshold: body.threshold != null ? Number(body.threshold) : null,
              force: true
            })
          );
          socketHub?.broadcastEvent('incubator.updated', { action: 'sweep', archivedCount: result.archivedCount }, { sourceEdge: 'incubator' });
          if (result.archivedCount > 0) {
            socketHub?.broadcastEvent('discovery.updated', { source: 'incubator-sweep', archivedCount: result.archivedCount }, { sourceEdge: 'incubator' });
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify(result)
          );
          return;
        }

        if (path === '/api/incubator/check') {
          const result = await withIncubatorDbAsync(inc =>
            runSilentIncubatorCheckCycle(database, inc, {
              limit: body.limit ? Number(body.limit) : 15,
              force: true
            })
          );
          socketHub?.broadcastEvent('incubator.updated', { action: 'check', promotedCount: result.promotedCount }, { sourceEdge: 'incubator' });
          if (result.promotedCount > 0) {
            socketHub?.broadcastEvent('discovery.updated', { source: 'incubator-auto-promote', promotedCount: result.promotedCount }, { sourceEdge: 'incubator' });
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify(result)
          );
          return;
        }

        if (path === '/api/incubator/promote') {
          const talentId = String(body.talentId || body.talent_id || '').trim();
          if (!talentId) {
            res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'talentId obrigatório' }));
            return;
          }
          const result = withIncubatorDb(inc => promoteTalentToProduction(database, inc, talentId, { automatic: false }));
          if (!result.ok) {
            res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
            return;
          }
          socketHub?.broadcastEvent('incubator.updated', { action: 'promote', talentId }, { sourceEdge: 'incubator' });
          socketHub?.broadcastEvent('discovery.updated', { source: 'incubator-manual-promote', talentId }, { sourceEdge: 'incubator' });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify(result)
          );
          return;
        }
      }

      if (path === '/api/operations/status') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const state = operationsStatus(database);
        if (eventsOnly) {
          const ids = new Set(
            state.jobs
              .filter(j => ['events', 'alerts'].includes(j.kind) || (combinedDashboard && ['audience', 'metrics'].includes(j.kind)))
              .map(j => j.id)
          );
          state.jobs = state.jobs.filter(j => ids.has(j.id));
          state.history = state.history.filter(r => ids.has(r.job_id));
          state.alerts = state.alerts.filter(a => a.kind === 'trend' || (a.kind === 'collection' && ids.has(a.subject)));
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify({ ...state, syncing, lastSync })
        );
        return;
      }

      if (path === '/api/opportunities') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = opportunityQuery(database, new URL(req.url, 'http://localhost').searchParams);
        const statsBuf = Buffer.from(JSON.stringify(result), 'utf8');
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          statsBuf,
          null,
          true
        );
        return;
      }

      if (path === '/api/audience/status') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(audienceStatus(database))
        );
        return;
      }

      if (path === '/api/discovery/status') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = discoveryStatus(database);
        const providers = {
          youtube: { configured: Boolean(process.env.YOUTUBE_API_KEY && String(process.env.YOUTUBE_API_KEY).trim()) },
          brave: { configured: Boolean(process.env.BRAVE_SEARCH_API_KEY && String(process.env.BRAVE_SEARCH_API_KEY).trim()) },
          wikidata: { configured: true },
          musicbrainz: { configured: true },
          deezer: { configured: true, spec: DEEZER_API_SPEC }
        };
        let extra = {
          sources: [],
          candidates: [],
          logs: [],
          providers,
          counts: { candidates: 0, profiles: 0, observations: 0, youtube_observations: 0, open_social_observations: 0 },
          funnel: { searched: 0, confirmed: 0, collected: 0, distributed: 0 }
        };
        try {
          const ddb = openDiscovery();
          try {
            const dc = (t, w = '') => ddb.prepare(`SELECT count(*) n FROM ${t} ${w}`).get().n;
            const rc = (t, w = '') => database.prepare(`SELECT count(*) n FROM ${t} ${w}`).get().n;
            const cands = listCandidates(ddb);
            extra = {
              sources: ddb.prepare('SELECT id,kind,enabled,history_allowed FROM sources').all(),
              candidates: cands,
              logs: ddb.prepare('SELECT * FROM collection_logs ORDER BY at DESC LIMIT 30').all(),
              providers,
              counts: {
                candidates: dc('candidates'),
                profiles: dc('profiles'),
                observations: dc('observations'),
                youtube_observations: dc('observations o JOIN profiles p ON p.id=o.profile_id', "WHERE p.network='YouTube'"),
                open_social_observations: dc('observations', "WHERE source_id='open-social-current'")
              },
              funnel: {
                searched: Math.max(rc('talents', 'WHERE blocked=0'), cands.length, dc('collection_jobs')),
                confirmed: Math.max(rc('talents', 'WHERE blocked=0'), cands.filter(c => ['approved', 'published'].includes(c.status)).length),
                collected: rc('metric_current', 'WHERE value IS NOT NULL'),
                distributed: rc('media_metric_series')
              }
            };
          } finally {
            ddb.close();
          }
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify({ ...result, ...extra })
        );
        return;
      }

      if (path === '/api/commercial/compatibility') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = commercialCompatibility(database, new URL(req.url, 'http://localhost').searchParams);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(result)
        );
        return;
      }

      if (path === '/api/commercial/insights') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = commercialInsights(database, new URL(req.url, 'http://localhost').searchParams);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(result)
        );
        return;
      }

      if (path === '/api/commercial') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = commercialQuery(database, new URL(req.url, 'http://localhost').searchParams);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(result)
        );
        return;
      }

      if (path === '/api/reports/extract-now' && req.method === 'POST') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 32768) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {}
        const result = await runEngineExtractionForReports(database, {
          limit: body.limit || 6,
          category: body.category || '',
          talentId: body.talentId || ''
        });
        socketHub?.broadcastEvent(
          'reports.extracted',
          { totalWithMetrics: result.kpis?.talentsWithExtractions || 0, finishedAt: new Date().toISOString() },
          { sourceEdge: 'reports-engine' }
        );
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          JSON.stringify(result)
        );
        return;
      }

      if (path === '/api/reports/export.csv') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const sp = new URL(req.url, 'http://localhost').searchParams;
        const hub = buildReportsHub(database, sp);
        const csv = buildCsvDocument(hub.activeReport.columns, hub.activeReport.rows);
        const fileName = `radar-relatorio-${hub.reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Cache-Control': 'no-store'
        }).end(req.method === 'HEAD' ? undefined : csv);
        return;
      }

      if (path === '/api/reports/hub') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const sp = new URL(req.url, 'http://localhost').searchParams;
        const hub = buildReportsHub(database, sp);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(hub)
        );
        return;
      }

      if (path === '/api/radar/deezer-search') {
        const sp = new URL(req.url, 'http://localhost').searchParams;
        const q = (sp.get('q') || '').trim();
        const index = Number(sp.get('index') || 0);
        const limit = Number(sp.get('limit') || 5);
        const output = (sp.get('output') || 'json').toLowerCase();
        if (!q || q.length < 2) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({ error: 'Informe o parâmetro q (nome do artista)', spec: DEEZER_API_SPEC })
          );
          return;
        }
        try {
          const result = await searchDeezerSimpleApi(q, { index, limit, output });
          if (output === 'xml' && sp.get('raw') === '1' && result.rawXml) {
            res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' }).end(
              req.method === 'HEAD' ? undefined : result.rawXml
            );
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            req.method === 'HEAD' ? undefined : JSON.stringify({ ...result, spec: DEEZER_API_SPEC })
          );
        } catch (err) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({ error: err.message || 'Falha ao consultar API Simples do Deezer', spec: DEEZER_API_SPEC })
          );
        }
        return;
      }

      if (path === '/api/radar/collections') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        sendCachedJson(req, res, req.url, 60000, () =>
          listRecentCollections(database, new URL(req.url, 'http://localhost').searchParams)
        );
        return;
      }

      if (path === '/api/radar/cross-summary') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        sendCachedJson(req, res, req.url, 60000, () =>
          getCrossMenuSummary(database, new URL(req.url, 'http://localhost').searchParams, { omitGlobalWatchlist: true })
        );
        return;
      }

      if (path === '/api/radar/watchlist') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const { user } = resolveEffectiveUserForRequest(database, req, { isLocalRequest: isLocalRequestEarly });
        const userScope = user?.id ? { userId: user.id, user } : {};
        if (req.method === 'POST') {
          const chunks = [];
          let totalBytes = 0;
          for await (const chunk of req) {
            totalBytes += chunk.length;
            if (totalBytes > 32768) {
              res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
              return;
            }
            chunks.push(chunk);
          }
          let body = {};
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
            return;
          }
          const result = mutateMonitoredWatchlist(database, body, userScope);
          invalidateReadCache('/api/radar/watchlist');
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify(result)
          );
          return;
        }
        const wlPayload = getMonitoredWatchlist(database, new URL(req.url, 'http://localhost').searchParams, userScope);
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          Buffer.from(JSON.stringify(wlPayload), 'utf8'),
          null,
          true
        );
        return;
      }

      if (path === '/api/radar/ai-query') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = answerRadarAiQuery(database, new URL(req.url, 'http://localhost').searchParams);
        const statsBuf = Buffer.from(JSON.stringify(result), 'utf8');
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          statsBuf,
          null,
          true
        );
        return;
      }

      if (path === '/api/radar/media-stats') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const sp = new URL(req.url, 'http://localhost').searchParams;
        const tId = sp.get('talent') || '';
        if (!tId) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({ error: 'Informe o parâmetro talent' })
          );
          return;
        }
        let ddb = null;
        try {
          ddb = openDiscovery();
        } catch {}
        let result = null;
        try {
          const startDay = sp.get('start') || '';
          const endDay = sp.get('end') || new Date().toISOString().slice(0, 10);
          result = getArtistMediaStats(database, tId, { start: startDay, end: endDay, discoveryDb: ddb });
        } finally {
          ddb?.close();
        }
        if (!result) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({ error: 'Artista não encontrado' })
          );
          return;
        }
        const statsBuf = Buffer.from(JSON.stringify(result), 'utf8');
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          statsBuf,
          null,
          true
        );
        return;
      }

      if (path === '/api/radar/demographics') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        sendCachedJson(req, res, req.url, 300000, () =>
          getDemographicsSummary(database, new URL(req.url, 'http://localhost').searchParams),
          { browserCacheControl: 'public, max-age=300, stale-while-revalidate=600', useEtag: true }
        );
        return;
      }

      if (path === '/api/radar/territorial-map' || path === '/api/radar/map') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        sendCachedJson(req, res, req.url, 120000, () =>
          buildTerritorialIntelligenceMap(database, new URL(req.url, 'http://localhost').searchParams)
        );
        return;
      }

      if (path.startsWith('/api/radar/territories/')) {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const territoryId = path.slice('/api/radar/territories/'.length);
        const { user } = resolveEffectiveUserForRequest(database, req, { isLocalRequest: isLocalRequestEarly });
        const userScope = user?.id ? { userId: user.id, user } : {};
        const detail = getTerritoryIntelligenceDetail(
          database,
          territoryId,
          new URL(req.url, 'http://localhost').searchParams,
          userScope
        );
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          Buffer.from(JSON.stringify(detail), 'utf8'),
          null,
          true
        );
        return;
      }

      if (path === '/api/radar/territorial-alerts' || path === '/api/radar/alerts') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const { user } = resolveEffectiveUserForRequest(database, req, { isLocalRequest: isLocalRequestEarly });
        const userScope = user?.id ? { userId: user.id, user } : {};
        const alertsPayload = listTerritorialAlerts(
          database,
          new URL(req.url, 'http://localhost').searchParams,
          userScope
        );
        sendBufferResponse(
          req,
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          Buffer.from(JSON.stringify(alertsPayload), 'utf8'),
          null,
          true
        );
        return;
      }

      if (
        (path === '/api/radar/territorial-opportunities' || /^\/api\/radar\/alerts\/[^/]+\/opportunities$/.test(path)) &&
        req.method === 'POST'
      ) {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 32768) {
            res.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Payload muito grande' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'JSON inválido' }));
          return;
        }
        if (path.startsWith('/api/radar/alerts/')) {
          const parts = path.split('/');
          body.alert_id = body.alert_id || parts[4];
        }
        const { user } = resolveEffectiveUserForRequest(database, req, { isLocalRequest: isLocalRequestEarly });
        const userScope = user?.id ? { userId: user.id, user } : {};
        const result = createTerritorialOpportunity(database, body, userScope);
        res.writeHead(result.created ? 201 : 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          JSON.stringify(result)
        );
        return;
      }

      if (path.startsWith('/api/regional/')) {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const result = regionalDashboard(database, path, new URL(req.url, 'http://localhost').searchParams);
        if (result !== undefined) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            req.method === 'HEAD' ? undefined : JSON.stringify(result)
          );
          return;
        }
      }

      if (path === '/api/events/connectors/status' && (req.method === 'GET' || req.method === 'HEAD')) {
        const st = getEventsConnectorsPublicStatus(eventsConnectorsPath);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify(st)
        );
        return;
      }

      if (
        req.method === 'POST' &&
        ['/api/events/connectors/config', '/api/events/connectors/test', '/api/events/connectors/run'].includes(path)
      ) {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 65536) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Payload muito grande.' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'JSON inválido.' }));
          return;
        }
        try {
          if (path === '/api/events/connectors/config') {
            saveEventsConnectorsStore(body, eventsConnectorsPath);
            const st = getEventsConnectorsPublicStatus(eventsConnectorsPath);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(st));
            return;
          }
          const connectorId = String(body.connectorId || '').trim();
          if (!connectorId) throw new FilterError('Informe o connectorId.');
          const testOnly = path === '/api/events/connectors/test';
          const result = await runSingleEventConnector(database, connectorId, {
            customPath: eventsConnectorsPath,
            fetcher: eventsConnectorFetcher,
            testOnly
          });
          if (!testOnly) {
            invalidateReadCache();
            socketHub?.broadcastEvent(
              'events.updated',
              { connectorId, imported: result.imported || 0, summary: result.summary, updatedAt: new Date().toISOString() },
              { sourceEdge: `events-connector:${connectorId}` }
            );
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify({
              ...result,
              status: getEventsConnectorsPublicStatus(eventsConnectorsPath)
            })
          );
          return;
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
            JSON.stringify({
              ok: false,
              error: err?.message || 'Erro no conector de ticketeiras',
              status: getEventsConnectorsPublicStatus(eventsConnectorsPath)
            })
          );
          return;
        }
      }

      if (path === '/api/events/template.csv' && (req.method === 'GET' || req.method === 'HEAD')) {
        const csvTemplate =
          '\uFEFFplatform,external_id,title,venue,city,uf,event_date,url,modality_id,artists,status,price_info\r\n' +
          'diskingressos,di-2026-001,Show Exemplo em Curitiba,Teatro Positivo,Curitiba,PR,2026-12-20,https://www.diskingressos.com.br/evento/exemplo,shows,Artista Exemplo,listed,A partir de R$ 90\r\n';
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="modelo-ticketeiras-radar.csv"',
          'Cache-Control': 'no-store'
        }).end(req.method === 'HEAD' ? undefined : csvTemplate);
        return;
      }

      if (path === '/api/events/import-batch' && req.method === 'POST') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 2 * 1024 * 1024) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }).end(
              JSON.stringify({ error: 'Arquivo/lote excede o limite de 2 MB.' })
            );
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'JSON inválido.' }));
          return;
        }
        let platform = String(body.platform || '').trim().toLowerCase();
        let items = Array.isArray(body.items) ? body.items : null;
        if (!items && typeof body.csv === 'string' && body.csv.trim()) {
          const parsed = parseCsvEvents(body.csv, platform);
          platform = platform || parsed.platform;
          items = parsed.items;
        }
        if (!platform) throw new FilterError('Selecione a plataforma/ticketeira de origem do lote.');
        if (!Array.isArray(items) || !items.length) throw new FilterError('Nenhum evento válido encontrado no lote enviado.');
        const observedOn = String(body.observed_on || new Date().toISOString().slice(0, 10)).trim();
        const source = String(body.source || `Importação direta no painel (${platform})`).trim().slice(0, 300);
        let meta = { accepted: [], conflicts: 0 };
        const imported = importEvents(
          database,
          { platform, observed_on: observedOn, source, items },
          (_n, info) => {
            meta = info;
          },
          { tolerateConflicts: true, acceptChanges: Boolean(body.acceptChanges) }
        );
        invalidateReadCache();
        socketHub?.broadcastEvent(
          'events.updated',
          { platform, imported, conflicts: meta.conflicts, observed_on: observedOn, updatedAt: new Date().toISOString() },
          { sourceEdge: 'events-importer' }
        );
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
          JSON.stringify({
            ok: true,
            platform,
            observed_on: observedOn,
            imported,
            conflicts: meta.conflicts,
            message: `Lote processado: ${imported} evento(s) importado(s)/atualizado(s)${meta.conflicts ? ` · ${meta.conflicts} alteração(ões) enviada(s) para revisão` : ''}.`
          })
        );
        return;
      }

      if (path === '/api/events/conflicts/resolve' && req.method === 'POST') {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of req) {
          totalBytes += chunk.length;
          if (totalBytes > 32768) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Payload muito grande.' }));
            return;
          }
          chunks.push(chunk);
        }
        let body = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'JSON inválido.' }));
          return;
        }
        const { user } = resolveEffectiveUserForRequest(database, req, { isLocalRequest: isLocalRequestEarly });
        const result = resolveEventConflict(database, {
          platform_id: String(body.platform_id || '').trim(),
          external_id: String(body.external_id || '').trim(),
          proposed_id: body.proposed_id ? String(body.proposed_id).trim() : null,
          action: body.action === 'dismiss' ? 'dismiss' : 'approve',
          reviewer: user?.username || 'admin'
        });
        invalidateReadCache();
        socketHub?.broadcastEvent('events.updated', { action: 'conflict_resolved', ...result, updatedAt: new Date().toISOString() }, { sourceEdge: 'events-review' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(result));
        return;
      }

      if (path.startsWith('/api/radar/') || path.startsWith('/api/events/')) {
        if (!database) {
          res.writeHead(503).end();
          return;
        }
        const params = new URL(req.url, 'http://localhost').searchParams;
        // Rotas geográficas estáticas do IBGE e modalidades: 1,2 MB de referência que não mudam durante a execução
        if (
          (req.method === 'GET' || req.method === 'HEAD') &&
          (path === '/api/radar/geography' || path === '/api/radar/municipalities' || path === '/api/radar/modalities')
        ) {
          sendCachedJson(
            req,
            res,
            req.url,
            86400000,
            () => radarQuery(database, path, params),
            {
              browserCacheControl: 'public, max-age=86400, stale-while-revalidate=604800',
              useEtag: true
            }
          );
          return;
        }
        const result = path.startsWith('/api/events/') ? eventQuery(database, path, params) : radarQuery(database, path, params);
        if (result !== undefined) {
          const buf = Buffer.from(JSON.stringify(result), 'utf8');
          sendBufferResponse(
            req,
            res,
            200,
            { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
            buf,
            null,
            true
          );
          return;
        }
      }

      if (path === '/api' || path.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'application/json' }).end(
          req.method === 'HEAD' ? undefined : '{"error":"Rota não encontrada"}'
        );
        return;
      }

      if (path.includes('\\') || path.includes('\0')) {
        res.writeHead(400).end();
        return;
      }

      // Em acesso externo (ou RADAR_REQUIRE_SESSION=1), páginas internas exigem sessão ativa + permissão do módulo no perfil do login
      const isProtectedHtmlPage =
        (path === '/' || path.endsWith('.html')) &&
        !['/login.html', '/terms.html', '/privacy.html'].includes(path);
      if ((!isLocalRequest || process.env.RADAR_REQUIRE_SESSION === '1') && isProtectedHtmlPage && database) {
        const htmlSession = resolveSessionContext(database, req);
        if (!htmlSession?.authenticated || !htmlSession?.effectiveUser) {
          const nextParam = path && path !== '/' ? `?next=${encodeURIComponent(req.url || path)}` : '';
          res.writeHead(302, {
            Location: `/login.html${nextParam}`,
            'Cache-Control': 'no-store'
          });
          res.end();
          return;
        }
        const htmlPermMap = {
          '/audience.html': 'audience',
          '/commercial.html': 'commercial',
          '/rising.html': 'rising',
          '/reports.html': 'reports',
          '/events.html': 'events',
          '/acquisition.html': 'acquisition',
          '/discovery.html': 'discovery',
          '/users.html': 'users'
        };
        const reqPerm = htmlPermMap[path];
        const effHtmlUser = htmlSession.effectiveUser;
        if (reqPerm && !isAdminRole(effHtmlUser.role) && effHtmlUser.permissions?.[reqPerm] === false) {
          res.writeHead(302, {
            Location: `/?denied=${encodeURIComponent(reqPerm)}`,
            'Cache-Control': 'no-store'
          });
          res.end();
          return;
        }
      }

      const file = resolve(dist, path === '/' ? (eventsOnly && !combinedDashboard ? 'events.html' : 'index.html') : '.' + path);
      if (!file.startsWith(dist + sep)) {
        res.writeHead(403).end();
        return;
      }
      const ext = extname(file).toLowerCase();
      const st = await stat(file);
      const etag = `W/"${st.size}-${Math.trunc(st.mtimeMs).toString(36)}"`;
      const hasVersionParam = /[?&]v=[^&]+/.test(req.url || '');
      const isImmutableAsset =
        hasVersionParam && ['.js', '.css', '.svg', '.png', '.webp', '.ico'].includes(ext);
      const cacheControl = isImmutableAsset
        ? 'public, max-age=604800, immutable'
        : ext === '.html' || ext === '.apk'
          ? 'no-cache'
          : 'public, max-age=300, must-revalidate';
      const baseHeaders = {
        'Content-Type': contentTypes[ext] ?? 'application/octet-stream',
        'Cache-Control': cacheControl,
        ETag: etag,
        'X-Content-Type-Options': 'nosniff'
      };
      if (req.headers?.['if-none-match'] === etag) {
        res.writeHead(304, baseHeaders).end();
        return;
      }
      const compressible = compressibleExtensions.has(ext);
      let cachedStatic = readCacheEnabled ? staticFileCache.get(file) : null;
      if (!cachedStatic || cachedStatic.etag !== etag) {
        const body = await readFile(file);
        const gz = compressible && body.length >= 1024 ? gzipSync(body, { level: 6 }) : null;
        cachedStatic = { etag, buf: body, gz };
        if (readCacheEnabled && body.length <= 524288) {
          if (staticFileCache.size > 60) staticFileCache.clear();
          staticFileCache.set(file, cachedStatic);
        }
      }
      sendBufferResponse(req, res, 200, baseHeaders, cachedStatic.buf, cachedStatic.gz, compressible);
    } catch (error) {
      if (error instanceof FilterError) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(
          req.method === 'HEAD' ? undefined : JSON.stringify({ error: error.message })
        );
        return;
      }
      const code = error instanceof URIError ? 400 : ['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code) ? 404 : 500;
      res.writeHead(code).end();
    }
  });

  socketHub = attachEdgeToEdgeSocketHub(server, { database, security, resolveClientIp });
  server.socketHub = socketHub;
  server.invalidateReadCache = invalidateReadCache;

  // Em produção, pré-aquece em memória (já serializado + gzip) as rotas estáticas do IBGE e resumos leves logo após o boot
  if (readCacheEnabled && database) {
    const warmTimer = setTimeout(() => {
      try {
        const emptyParams = new URLSearchParams();
        for (const p of ['/api/radar/geography', '/api/radar/municipalities', '/api/radar/modalities']) {
          if (!readCache.has(p)) {
            const payload = radarQuery(database, p, emptyParams);
            if (payload !== undefined) readCache.set(p, buildCachedJsonEntry(payload));
          }
        }
        if (!readCache.has('/api/radar/demographics')) {
          readCache.set('/api/radar/demographics', buildCachedJsonEntry(getDemographicsSummary(database, emptyParams)));
        }
      } catch {}
    }, 1500);
    warmTimer.unref?.();
  }

  return server;
}
