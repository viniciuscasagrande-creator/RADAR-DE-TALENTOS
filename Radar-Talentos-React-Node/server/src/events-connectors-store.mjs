import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { ticketmaster, sympla, normalize } from './connectors.mjs';
import { importEvents } from './events.mjs';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

export const DEFAULT_SERPAPI_QUERY_TEMPLATE = 'shows e festas em {cidade}';
export const DEFAULT_SERPAPI_HTICHIPS = 'date:month';
export const ALLOWED_SERPAPI_HTICHIPS = new Set([
  '',
  'date:today',
  'date:tomorrow',
  'date:week',
  'date:weekend',
  'date:next_week',
  'date:month',
  'date:next_month'
]);

const UF_SERPAPI_STATE = {
  AC: 'Acre',
  AL: 'Alagoas',
  AP: 'Amapa',
  AM: 'Amazonas',
  BA: 'Bahia',
  CE: 'Ceara',
  DF: 'Federal District',
  ES: 'Espirito Santo',
  GO: 'Goias',
  MA: 'Maranhao',
  MT: 'Mato Grosso',
  MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais',
  PA: 'Para',
  PB: 'Paraiba',
  PR: 'Parana',
  PE: 'Pernambuco',
  PI: 'Piaui',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul',
  RO: 'Rondonia',
  RR: 'Roraima',
  SC: 'Santa Catarina',
  SP: 'Sao Paulo',
  SE: 'Sergipe',
  TO: 'Tocantins'
};

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim();
}

export function buildSerpApiLocation(cityName, ufCode = '') {
  const city = stripDiacritics(cityName);
  const state = UF_SERPAPI_STATE[String(ufCode || '').trim().toUpperCase()] || '';
  return [city, state, 'Brazil'].filter(Boolean).join(', ');
}

export function buildGoogleEventsSerpApiUrl({
  city,
  uf = '',
  apiKey,
  queryTemplate = DEFAULT_SERPAPI_QUERY_TEMPLATE,
  htichips = DEFAULT_SERPAPI_HTICHIPS,
  start = 0
} = {}) {
  const cleanCity = String(city || '').trim();
  const cleanUf = String(uf || '').trim().toUpperCase();
  const tpl = String(queryTemplate || DEFAULT_SERPAPI_QUERY_TEMPLATE).trim() || DEFAULT_SERPAPI_QUERY_TEMPLATE;
  const q = tpl
    .replace(/\{cidade\}/gi, cleanCity)
    .replace(/\{uf\}/gi, cleanUf)
    .replace(/\s+/g, ' ')
    .trim();
  const u = new URL('https://serpapi.com/search.json');
  u.searchParams.set('engine', 'google_events');
  u.searchParams.set('q', q);
  const location = buildSerpApiLocation(cleanCity, cleanUf);
  if (location) u.searchParams.set('location', location);
  u.searchParams.set('hl', 'pt');
  u.searchParams.set('gl', 'br');
  const cleanChips = ALLOWED_SERPAPI_HTICHIPS.has(String(htichips ?? DEFAULT_SERPAPI_HTICHIPS).trim())
    ? String(htichips ?? DEFAULT_SERPAPI_HTICHIPS).trim()
    : DEFAULT_SERPAPI_HTICHIPS;
  if (cleanChips) u.searchParams.set('htichips', cleanChips);
  u.searchParams.set('start', String(Math.max(0, Number(start) || 0)));
  u.searchParams.set('api_key', String(apiKey || '').trim());
  return u;
}

export const DEFAULT_GOOGLE_EVENTS_CITIES = [
  'Curitiba/PR',
  'São Paulo/SP',
  'Rio de Janeiro/RJ',
  'Belo Horizonte/MG',
  'Porto Alegre/RS',
  'Florianópolis/SC',
  'Brasília/DF',
  'Salvador/BA',
  'Fortaleza/CE',
  'Recife/PE',
  'Goiânia/GO',
  'Campinas/SP'
];

// Comparação pelo host (domínio exato ou subdomínio), nunca por substring da URL:
// links de redirecionamento podem citar outro domínio na query string.
const PLATFORM_DOMAIN_MAP = [
  ['diskingressos.com.br', 'diskingressos'],
  ['sympla.com.br', 'sympla'],
  ['eventim.com.br', 'eventim'],
  ['ticketmaster.com.br', 'ticketmaster'],
  ['ingresse.com', 'ingresse'],
  ['blueticket.com.br', 'blueticket'],
  ['uhuu.com', 'uhuu'],
  ['ticket360.com.br', 'ticket360'],
  ['ticketsports.com.br', 'ticketsports'],
  ['bilheteriadigital.com', 'bilheteriadigital']
];

// IDs nativos extraídos da URL pública, para casar com importações via API/manual da mesma plataforma.
const PLATFORM_NATIVE_ID = {
  sympla: [/\/evento\/[^/]+\/(\d+)/, /bileto\.sympla\.com\.br\/event\/(\d+)/],
  ticket360: [/\/evento\/(\d+)(?:\/|$)/]
};

const PT_MONTHS = {
  jan: '01',
  fev: '02',
  feb: '02',
  mar: '03',
  abr: '04',
  apr: '04',
  mai: '05',
  may: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  aug: '08',
  set: '09',
  sep: '09',
  out: '10',
  oct: '10',
  nov: '11',
  dez: '12',
  dec: '12'
};

export function eventsConnectorsSecretsPath(customPath = null) {
  if (customPath) return customPath;
  if (process.env.RADAR_EVENTS_CONNECTORS_PATH) {
    return resolve(projectRoot, process.env.RADAR_EVENTS_CONNECTORS_PATH);
  }
  const baseDir = process.env.RADAR_DATA_DIR
    ? resolve(process.env.RADAR_DATA_DIR, 'secrets')
    : resolve(projectRoot, 'data/secrets');
  return resolve(baseDir, 'events-connectors.json');
}

function maskSecret(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••';
  return `${s.slice(0, 4)}••••••${s.slice(-4)}`;
}

export function isSafePublicHttpsUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (
      !h ||
      h === 'localhost' ||
      h === '::1' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function loadEventsConnectorsStore(customPath = null, env = process.env) {
  const file = eventsConnectorsSecretsPath(customPath);
  let stored = {};
  if (existsSync(file)) {
    try {
      stored = JSON.parse(readFileSync(file, 'utf8')) || {};
    } catch {
      stored = {};
    }
  }
  const conn = stored.connectors || {};
  return {
    autoSyncEnabled: Boolean(stored.autoSyncEnabled),
    intervalHours: Math.max(6, Math.min(168, Number(stored.intervalHours || 24))),
    lastAutoRunAt: stored.lastAutoRunAt || null,
    connectors: {
      serpapi: {
        enabled: Boolean(conn.serpapi?.enabled),
        apiKey: String(conn.serpapi?.apiKey || env.SERPAPI_API_KEY || '').trim(),
        cities:
          Array.isArray(conn.serpapi?.cities) && conn.serpapi.cities.length
            ? conn.serpapi.cities.map(c => String(c).trim()).filter(Boolean).slice(0, 30)
            : [...DEFAULT_GOOGLE_EVENTS_CITIES],
        queryTemplate: String(conn.serpapi?.queryTemplate || DEFAULT_SERPAPI_QUERY_TEMPLATE).trim() || DEFAULT_SERPAPI_QUERY_TEMPLATE,
        htichips:
          conn.serpapi?.htichips !== undefined && ALLOWED_SERPAPI_HTICHIPS.has(String(conn.serpapi.htichips).trim())
            ? String(conn.serpapi.htichips).trim()
            : DEFAULT_SERPAPI_HTICHIPS,
        maxPages: Math.max(1, Math.min(5, Number(conn.serpapi?.maxPages || 1))),
        lastRunAt: conn.serpapi?.lastRunAt || null,
        lastStatus: conn.serpapi?.lastStatus || 'idle',
        lastSummary: conn.serpapi?.lastSummary || '',
        lastImported: Number(conn.serpapi?.lastImported || 0)
      },
      ticketmaster: {
        enabled: Boolean(conn.ticketmaster?.enabled),
        apiKey: String(conn.ticketmaster?.apiKey || env.TICKETMASTER_API_KEY || '').trim(),
        maxPages: Math.max(1, Math.min(10, Number(conn.ticketmaster?.maxPages || 5))),
        lastRunAt: conn.ticketmaster?.lastRunAt || null,
        lastStatus: conn.ticketmaster?.lastStatus || 'idle',
        lastSummary: conn.ticketmaster?.lastSummary || '',
        lastImported: Number(conn.ticketmaster?.lastImported || 0)
      },
      setlistfm: {
        enabled: Boolean(conn.setlistfm?.enabled),
        apiKey: String(conn.setlistfm?.apiKey || env.SETLISTFM_API_KEY || '').trim(),
        artistLimit: Math.max(1, Math.min(30, Number(conn.setlistfm?.artistLimit || 12))),
        lastRunAt: conn.setlistfm?.lastRunAt || null,
        lastStatus: conn.setlistfm?.lastStatus || 'idle',
        lastSummary: conn.setlistfm?.lastSummary || '',
        lastImported: Number(conn.setlistfm?.lastImported || 0)
      },
      diskingressos: {
        enabled: Boolean(conn.diskingressos?.enabled),
        feedUrl: String(conn.diskingressos?.feedUrl || env.DISKINGRESSOS_FEED_URL || '').trim(),
        bearerToken: String(conn.diskingressos?.bearerToken || env.DISKINGRESSOS_FEED_TOKEN || '').trim(),
        lastRunAt: conn.diskingressos?.lastRunAt || null,
        lastStatus: conn.diskingressos?.lastStatus || 'idle',
        lastSummary: conn.diskingressos?.lastSummary || '',
        lastImported: Number(conn.diskingressos?.lastImported || 0)
      },
      sympla: {
        enabled: Boolean(conn.sympla?.enabled),
        apiToken: String(conn.sympla?.apiToken || env.SYMPLA_API_TOKEN || '').trim(),
        maxPages: Math.max(1, Math.min(20, Number(conn.sympla?.maxPages || 10))),
        lastRunAt: conn.sympla?.lastRunAt || null,
        lastStatus: conn.sympla?.lastStatus || 'idle',
        lastSummary: conn.sympla?.lastSummary || '',
        lastImported: Number(conn.sympla?.lastImported || 0)
      }
    },
    updatedAt: stored.updatedAt || null
  };
}

export function saveEventsConnectorsStore(patch = {}, customPath = null, env = process.env) {
  const file = eventsConnectorsSecretsPath(customPath);
  const current = loadEventsConnectorsStore(customPath, env);
  const next = {
    ...current,
    ...(patch.autoSyncEnabled !== undefined ? { autoSyncEnabled: Boolean(patch.autoSyncEnabled) } : {}),
    ...(patch.intervalHours !== undefined ? { intervalHours: Math.max(6, Math.min(168, Number(patch.intervalHours) || 24)) } : {}),
    ...(patch.lastAutoRunAt !== undefined ? { lastAutoRunAt: patch.lastAutoRunAt } : {}),
    connectors: { ...current.connectors },
    updatedAt: new Date().toISOString()
  };

  if (patch.connectors && typeof patch.connectors === 'object') {
    for (const key of ['serpapi', 'ticketmaster', 'setlistfm', 'diskingressos', 'sympla']) {
      const p = patch.connectors[key];
      if (!p || typeof p !== 'object') continue;
      const cur = current.connectors[key];
      const merged = { ...cur };
      if (p.enabled !== undefined) merged.enabled = Boolean(p.enabled);
      if (p.apiKey !== undefined && String(p.apiKey).trim() !== '') merged.apiKey = String(p.apiKey).trim();
      if (p.clearKey === true) {
        if ('apiKey' in merged) merged.apiKey = '';
        if ('apiToken' in merged) merged.apiToken = '';
        if ('bearerToken' in merged) merged.bearerToken = '';
      }
      if (p.apiToken !== undefined && String(p.apiToken).trim() !== '') merged.apiToken = String(p.apiToken).trim();
      if (p.bearerToken !== undefined && String(p.bearerToken).trim() !== '') merged.bearerToken = String(p.bearerToken).trim();
      if (p.feedUrl !== undefined) {
        const cleanUrl = String(p.feedUrl).trim();
        if (cleanUrl && !isSafePublicHttpsUrl(cleanUrl)) {
          throw new Error('URL de feed inválida: use HTTPS público válido (bloqueado localhost/IP privado).');
        }
        merged.feedUrl = cleanUrl;
      }
      if (p.cities !== undefined) {
        const arr = Array.isArray(p.cities)
          ? p.cities
          : String(p.cities)
              .split(/[\n,;]+/)
              .map(s => s.trim())
              .filter(Boolean);
        if (arr.length) merged.cities = arr.slice(0, 30);
      }
      if (p.queryTemplate !== undefined) {
        const cleanTpl = String(p.queryTemplate).trim().slice(0, 120);
        merged.queryTemplate = cleanTpl || DEFAULT_SERPAPI_QUERY_TEMPLATE;
      }
      if (p.htichips !== undefined) {
        const cleanChips = String(p.htichips).trim();
        merged.htichips = ALLOWED_SERPAPI_HTICHIPS.has(cleanChips) ? cleanChips : DEFAULT_SERPAPI_HTICHIPS;
      }
      if (p.maxPages !== undefined) {
        const cap = key === 'serpapi' ? 5 : 20;
        const fallback = key === 'serpapi' ? 1 : 5;
        merged.maxPages = Math.max(1, Math.min(cap, Number(p.maxPages) || fallback));
      }
      if (p.artistLimit !== undefined) merged.artistLimit = Math.max(1, Math.min(30, Number(p.artistLimit) || 12));
      if (p.lastRunAt !== undefined) merged.lastRunAt = p.lastRunAt;
      if (p.lastStatus !== undefined) merged.lastStatus = p.lastStatus;
      if (p.lastSummary !== undefined) merged.lastSummary = p.lastSummary;
      if (p.lastImported !== undefined) merged.lastImported = Number(p.lastImported || 0);
      next.connectors[key] = merged;
    }
  }

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
  try {
    chmodSync(file, 0o600);
  } catch {}
  return next;
}

export function getEventsConnectorsPublicStatus(customPath = null, env = process.env) {
  const s = loadEventsConnectorsStore(customPath, env);
  const c = s.connectors;
  return {
    ok: true,
    autoSyncEnabled: s.autoSyncEnabled,
    intervalHours: s.intervalHours,
    lastAutoRunAt: s.lastAutoRunAt,
    updatedAt: s.updatedAt,
    connectors: [
      {
        id: 'serpapi',
        name: 'Google Events Multi-Ticketeira (SerpAPI)',
        badge: '⭐ Recomendado · 10 Ticketeiras',
        description: 'Agrega shows e eventos de Disk Ingressos, Sympla, Eventim, Ticketmaster, Blueticket, Uhuu, Ingresse e Ticket360 por cidade.',
        docsUrl: 'https://serpapi.com/google-events-api',
        configured: Boolean(c.serpapi.apiKey),
        enabled: c.serpapi.enabled,
        keyMasked: maskSecret(c.serpapi.apiKey),
        cities: c.serpapi.cities,
        queryTemplate: c.serpapi.queryTemplate,
        htichips: c.serpapi.htichips,
        maxPages: c.serpapi.maxPages,
        lastRunAt: c.serpapi.lastRunAt,
        lastStatus: c.serpapi.lastStatus,
        lastSummary: c.serpapi.lastSummary,
        lastImported: c.serpapi.lastImported
      },
      {
        id: 'ticketmaster',
        name: 'Ticketmaster Discovery API v2 (Brasil)',
        badge: 'Gratuito · 5.000 req/dia',
        description: 'Grandes turnês, estádios e arenas no Brasil com atrações estruturadas oficiais.',
        docsUrl: 'https://developer.ticketmaster.com/',
        configured: Boolean(c.ticketmaster.apiKey),
        enabled: c.ticketmaster.enabled,
        keyMasked: maskSecret(c.ticketmaster.apiKey),
        maxPages: c.ticketmaster.maxPages,
        lastRunAt: c.ticketmaster.lastRunAt,
        lastStatus: c.ticketmaster.lastStatus,
        lastSummary: c.ticketmaster.lastSummary,
        lastImported: c.ticketmaster.lastImported
      },
      {
        id: 'setlistfm',
        name: 'Setlist.fm (Histórico de Turnês Brasil)',
        badge: 'Gratuito · Recorrência Histórica',
        description: 'Consulta shows reais já realizados no Brasil pelos artistas do Radar para provar recorrência por cidade e casa de show.',
        docsUrl: 'https://api.setlist.fm/docs/1.0/index.html',
        configured: Boolean(c.setlistfm.apiKey),
        enabled: c.setlistfm.enabled,
        keyMasked: maskSecret(c.setlistfm.apiKey),
        artistLimit: c.setlistfm.artistLimit,
        lastRunAt: c.setlistfm.lastRunAt,
        lastStatus: c.setlistfm.lastStatus,
        lastSummary: c.setlistfm.lastSummary,
        lastImported: c.setlistfm.lastImported
      },
      {
        id: 'diskingressos',
        name: 'Disk Ingressos (Feed HTTPS / API Oficial)',
        badge: 'Catálogo Próprio',
        description: 'Conecta um endpoint JSON HTTPS oficial da Disk Ingressos para sincronização diária automática com lotes e preços.',
        docsUrl: '',
        configured: Boolean(c.diskingressos.feedUrl),
        enabled: c.diskingressos.enabled,
        feedUrl: c.diskingressos.feedUrl,
        keyMasked: maskSecret(c.diskingressos.bearerToken),
        lastRunAt: c.diskingressos.lastRunAt,
        lastStatus: c.diskingressos.lastStatus,
        lastSummary: c.diskingressos.lastSummary,
        lastImported: c.diskingressos.lastImported
      },
      {
        id: 'sympla',
        name: 'Sympla API Oficial (Produtor)',
        badge: 'API Oficial',
        description: 'Sincroniza eventos públicos da conta de produtor autorizada na Sympla.',
        docsUrl: 'https://developers.sympla.com.br/',
        configured: Boolean(c.sympla.apiToken),
        enabled: c.sympla.enabled,
        keyMasked: maskSecret(c.sympla.apiToken),
        maxPages: c.sympla.maxPages,
        lastRunAt: c.sympla.lastRunAt,
        lastStatus: c.sympla.lastStatus,
        lastSummary: c.sympla.lastSummary,
        lastImported: c.sympla.lastImported
      }
    ]
  };
}

function hostOf(rawUrl) {
  try {
    return new URL(String(rawUrl || '')).hostname.toLowerCase();
  } catch {
    return '';
  }
}

// Sem fallback implícito: link de domínio desconhecido não pode ser atribuído a outra ticketeira.
export function detectPlatformFromUrl(rawUrl, fallback = null) {
  const host = hostOf(rawUrl);
  for (const [domain, pid] of PLATFORM_DOMAIN_MAP) {
    if (host === domain || host.endsWith('.' + domain)) return pid;
  }
  return fallback;
}

export function googleListingExternalId(platformId, rawUrl) {
  const s = String(rawUrl || '');
  for (const re of PLATFORM_NATIVE_ID[platformId] || []) {
    const m = re.exec(s);
    if (m) return m[1];
  }
  // Sem data nem query string: remarcação vira revisão do mesmo anúncio, e parâmetros de rastreio não duplicam.
  const u = new URL(s);
  const path = u.pathname.replace(/\/+$/, '').toLowerCase();
  return 'g-' + createHash('sha1').update(`${platformId}|${u.hostname.replace(/^www\./, '')}${path}`).digest('hex').slice(0, 20);
}

// Último item do endereço do Google Events: "R. X, 970 - Bairro, Curitiba - PR" ou "Curitiba, PR, 80000-000, Brasil".
export function parseGoogleEventCity(address) {
  const lines = Array.isArray(address) ? address : [];
  const last = String(lines[lines.length - 1] || '')
    .replace(/,?\s*(brasil|brazil)\s*$/i, '')
    .replace(/,?\s*\d{5}-?\d{3}\s*$/, '')
    .trim();
  const m = /(?:^|[,\-–]\s*)([^,\-–]+?)\s*[-–,]\s*([A-Z]{2})$/.exec(last);
  return m ? { city: m[1].trim(), uf: m[2] } : null;
}

export function parseGoogleEventDate(dateObj, nowYear = new Date().getFullYear(), referenceDay = null) {
  const iso = parseGoogleEventDateRaw(dateObj, nowYear);
  const hasExplicitYear = /\d{4}/.test(String(dateObj?.start_date || dateObj?.when || ''));
  if (!iso || !referenceDay || hasExplicitYear) return iso;
  // Sem ano explícito: um "5 de jan." observado em dezembro é do ano seguinte.
  const cutoff = new Date(Date.parse(referenceDay) - 60 * 86400000).toISOString().slice(0, 10);
  return iso < cutoff ? `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}` : iso;
}

function parseGoogleEventDateRaw(dateObj, nowYear) {
  const rawStart = String(dateObj?.start_date || dateObj?.when || '').trim();
  if (!rawStart) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(rawStart)) return rawStart.slice(0, 10);

  // Formatos comuns do Google Events: "19 de dez.", "Dec 19", "sáb., 19 de dez., 21:00"
  const normTxt = normalize(rawStart);
  const ptMatch = /(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z.]*(?:\s+(?:de\s+)?(\d{4}))?/i.exec(normTxt);
  if (ptMatch) {
    const dd = ptMatch[1].padStart(2, '0');
    const mm = PT_MONTHS[ptMatch[2].toLowerCase().slice(0, 3)];
    const yyyy = ptMatch[3] || String(nowYear);
    const iso = `${yyyy}-${mm}-${dd}`;
    if (!isNaN(Date.parse(iso))) return iso;
  }
  const enMatch = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]*\s+(\d{1,2})(?:,\s*(\d{4}))?/i.exec(normTxt);
  if (enMatch) {
    const mm = PT_MONTHS[enMatch[1].toLowerCase().slice(0, 3)];
    const dd = enMatch[2].padStart(2, '0');
    const yyyy = enMatch[3] || String(nowYear);
    const iso = `${yyyy}-${mm}-${dd}`;
    if (!isNaN(Date.parse(iso))) return iso;
  }
  return null;
}

function parseSetlistFmDate(raw) {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(raw || '').trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return !isNaN(Date.parse(iso)) ? iso : null;
}

function findMunicipality(db, cityName, ufCode = '') {
  const cNorm = normalize(cityName);
  const uf = String(ufCode || '').trim().toUpperCase();
  if (!cNorm) return null;
  if (uf) {
    const rows = db.prepare('SELECT code, name, uf FROM municipalities WHERE uf = ?').all(uf);
    const exact = rows.find(r => normalize(r.name) === cNorm);
    if (exact) return exact;
  }
  const all = db.prepare('SELECT code, name, uf FROM municipalities').all();
  const matches = all.filter(r => normalize(r.name) === cNorm);
  return matches.length === 1 ? matches[0] : matches[0] || null;
}

function extractMatchedRadarArtists(db, title) {
  const tNorm = normalize(title);
  if (!tNorm) return [];
  const matched = [];
  try {
    const talents = db.prepare('SELECT id, name FROM talents WHERE blocked = 0').all();
    for (const t of talents) {
      const n = normalize(t.name);
      if (n.length >= 4 && new RegExp(`(?:^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).test(tNorm)) {
        matched.push({ name: t.name, id: t.id });
        if (matched.length >= 4) break;
      }
    }
  } catch {}
  return matched;
}

export async function runGoogleEventsSerpApi(db, cfg, { fetcher = fetch, day = new Date().toISOString().slice(0, 10) } = {}) {
  const apiKey = String(cfg?.apiKey || '').trim();
  if (!apiKey) throw new Error('Configure a chave SERPAPI_API_KEY antes de executar a coleta Google Events.');
  const cities = Array.isArray(cfg?.cities) && cfg.cities.length ? cfg.cities : DEFAULT_GOOGLE_EVENTS_CITIES;
  const groupedByPlatform = new Map();
  const seenEvents = new Set();
  const seenListings = new Set();
  const unmappedHosts = new Map();
  const unresolvedCities = [];
  const failedCities = [];
  let scannedCities = 0;
  let totalRawEvents = 0;
  let eventsWithoutPlatform = 0;
  let eventsOutsideCatalog = 0;
  let stopReason = '';
  const strictMunicipality = (name, uf) =>
    db.prepare('SELECT code, name, uf FROM municipalities WHERE uf = ?').all(uf).find(r => normalize(r.name) === normalize(name)) || null;

  const queryTemplate = String(cfg?.queryTemplate || DEFAULT_SERPAPI_QUERY_TEMPLATE).trim() || DEFAULT_SERPAPI_QUERY_TEMPLATE;
  const htichips = cfg?.htichips !== undefined ? String(cfg.htichips).trim() : DEFAULT_SERPAPI_HTICHIPS;
  const maxPages = Math.max(1, Math.min(5, Number(cfg?.maxPages || 1)));

  // O cofre aceita até 30 praças; antes só as 20 primeiras eram consultadas.
  for (const rawCity of cities.slice(0, 30)) {
    const [cityPart, ufPart = ''] = String(rawCity).split('/').map(s => s.trim());
    const muni = findMunicipality(db, cityPart, ufPart);
    if (!muni) {
      unresolvedCities.push(String(rawCity));
      continue;
    }
    scannedCities++;

    for (let page = 0; page < maxPages; page++) {
      const u = buildGoogleEventsSerpApiUrl({
        city: muni.name,
        uf: muni.uf,
        apiKey,
        queryTemplate,
        htichips,
        start: page * 10
      });

      const resp = await fetcher(u.toString(), { signal: AbortSignal.timeout(15000) });
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(`SerpAPI recusou a chave configurada (HTTP ${resp.status}).`);
      }
      const data = await resp.json().catch(() => ({}));
      // Busca sem resultados não é falha. Cota esgotada interrompe, mas o que já foi coletado ainda é importado.
      const apiError = data?.error && !/hasn.t returned any results/i.test(String(data.error)) ? String(data.error) : '';
      if (resp.status === 429 || /run out|limit|exceed/i.test(apiError)) {
        stopReason = `SerpAPI interrompeu a coleta: ${apiError || 'HTTP 429'}`;
        break;
      }
      if (apiError || (!resp.ok && !data?.error)) {
        if (page === 0) failedCities.push(`${muni.name}/${muni.uf}`);
        break;
      }

      const results = Array.isArray(data.events_results) ? data.events_results : [];
      totalRawEvents += results.length;

      for (const ev of results) {
        const title = String(ev.title || '').trim();
        const eventDate = parseGoogleEventDate(ev.date, Number(day.slice(0, 4)), day);
        // Data inexistente (ex.: 31 de fev.) faria importEvents rejeitar o lote inteiro da plataforma.
        if (!title || !eventDate || new Date(eventDate).toISOString().slice(0, 10) !== eventDate) continue;
        // Praças vizinhas costumam devolver o mesmo evento; contá-lo de novo distorceria cobertura e anúncios.
        const eventKey = [normalize(title), eventDate, normalize(ev.venue?.name || (Array.isArray(ev.address) ? ev.address.join('|') : ''))].join('|');
        if (seenEvents.has(eventKey)) continue;
        seenEvents.add(eventKey);

        // O Google devolve eventos de cidades vizinhas: vale o município do endereço, não o da consulta.
        let eventMuni = muni;
        const parsedCity = parseGoogleEventCity(ev.address);
        if (parsedCity) {
          eventMuni = strictMunicipality(parsedCity.city, parsedCity.uf);
          if (!eventMuni) {
            eventsOutsideCatalog++;
            continue;
          }
        }

        // Um anúncio por ticketeira cadastrada. O link do próprio Google e domínios desconhecidos não viram anúncio.
        const listingsByPlatform = new Map();
        for (const ti of Array.isArray(ev.ticket_info) ? ev.ticket_info : []) {
          if (!ti?.link || !isSafePublicHttpsUrl(ti.link)) continue;
          const platformId = detectPlatformFromUrl(ti.link);
          if (!platformId) {
            const host = hostOf(ti.link).replace(/^www\./, '');
            if (host) unmappedHosts.set(host, (unmappedHosts.get(host) || 0) + 1);
            continue;
          }
          if (!listingsByPlatform.has(platformId)) listingsByPlatform.set(platformId, ti.link);
        }
        if (!listingsByPlatform.size) {
          eventsWithoutPlatform++;
          continue;
        }

        const venue = String(ev.venue?.name || (Array.isArray(ev.address) ? ev.address[0] : '') || `Local em ${eventMuni.name}`).trim();
        const artists = extractMatchedRadarArtists(db, title);
        for (const [platformId, url] of listingsByPlatform) {
          const externalId = googleListingExternalId(platformId, url);
          // O mesmo anúncio pode aparecer em eventos com título ligeiramente diferente.
          const key = `${platformId}|${externalId}`;
          if (seenListings.has(key)) continue;
          seenListings.add(key);
          if (!groupedByPlatform.has(platformId)) groupedByPlatform.set(platformId, []);
          groupedByPlatform.get(platformId).push({
            external_id: externalId,
            title,
            venue,
            municipality_code: eventMuni.code,
            event_date: eventDate,
            url,
            // Sem modality_id: importEvents classifica por regra ('rule'/'unknown') em vez de marcar como informado pela fonte.
            status: 'listed',
            ...(artists.length ? { artists } : {})
          });
        }
      }

      if (results.length < 10) break;
    }

    if (stopReason) break;
  }

  let imported = 0;
  let conflicts = 0;
  const platformsTouched = [];
  for (const [platformId, items] of groupedByPlatform.entries()) {
    if (!items.length) continue;
    platformsTouched.push(platformId);
    imported += importEvents(
      db,
      {
        platform: platformId,
        observed_on: day,
        source: `Google Events Multi-Ticketeira (SerpAPI · ${scannedCities} praças)`,
        items
      },
      (_n, info) => {
        conflicts += info.conflicts;
      },
      { tolerateConflicts: true }
    );
  }

  const notes = [
    conflicts ? `${conflicts} conflito(s)` : '',
    eventsWithoutPlatform ? `${eventsWithoutPlatform} evento(s) sem ticketeira cadastrada` : '',
    eventsOutsideCatalog ? `${eventsOutsideCatalog} evento(s) em município não localizado` : '',
    failedCities.length ? `falha em ${failedCities.join(', ')}` : '',
    unresolvedCities.length ? `praça(s) não reconhecida(s): ${unresolvedCities.join(', ')}` : '',
    stopReason
  ].filter(Boolean);

  return {
    ok: true,
    connectorId: 'serpapi',
    partial: Boolean(stopReason || failedCities.length || unresolvedCities.length),
    scannedCities,
    totalRawEvents,
    imported,
    conflicts,
    platformsTouched,
    eventsWithoutPlatform,
    eventsOutsideCatalog,
    failedCities,
    unresolvedCities,
    unmappedDomains: [...unmappedHosts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([domain, links]) => ({ domain, links })),
    summary: `${imported} anúncio(s) importado(s) de ${scannedCities} praça(s) (${platformsTouched.length} ticketeira(s))${notes.length ? ` · ${notes.join(' · ')}` : ''}`
  };
}

export async function runSetlistFmCollector(db, cfg, { fetcher = fetch, day = new Date().toISOString().slice(0, 10) } = {}) {
  const apiKey = String(cfg?.apiKey || '').trim();
  if (!apiKey) throw new Error('Configure a chave SETLISTFM_API_KEY antes de executar a coleta de histórico de turnês.');
  const limit = Math.max(1, Math.min(30, Number(cfg?.artistLimit || 12)));

  // Garante plataforma técnica setlistfm no catálogo para rastreabilidade auditável
  try {
    db.prepare(
      "INSERT OR IGNORE INTO ticket_platforms(id, name) VALUES('setlistfm', 'Setlist.fm (Turnês Comprovadas)')"
    ).run();
  } catch {}

  const talents = db
    .prepare(
      `SELECT t.id, t.name
       FROM talents t
       WHERE t.blocked = 0
       ORDER BY t.name ASC
       LIMIT ?`
    )
    .all(limit);

  const items = [];
  let scannedArtists = 0;

  for (const t of talents) {
    scannedArtists++;
    const u = new URL('https://api.setlist.fm/rest/1.0/search/setlists');
    u.searchParams.set('artistName', t.name);
    u.searchParams.set('countryCode', 'BR');
    u.searchParams.set('p', '1');

    const resp = await fetcher(u.toString(), {
      headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(`Setlist.fm recusou a chave configurada (HTTP ${resp.status}).`);
    }
    if (resp.status === 404 || !resp.ok) continue;

    const data = await resp.json().catch(() => ({}));
    const list = Array.isArray(data.setlist) ? data.setlist.slice(0, 8) : [];
    for (const sl of list) {
      const eventDate = parseSetlistFmDate(sl.eventDate);
      const venueName = String(sl.venue?.name || '').trim();
      const cityName = String(sl.venue?.city?.name || '').trim();
      const ufCode = String(sl.venue?.city?.stateCode || '').trim();
      const url = String(sl.url || '').trim();
      if (!eventDate || !venueName || !cityName || !isSafePublicHttpsUrl(url)) continue;

      const muni = findMunicipality(db, cityName, ufCode);
      if (!muni) continue;

      const tourName = sl.tour?.name ? ` — ${sl.tour.name}` : '';
      items.push({
        external_id: String(sl.id || createHash('sha1').update(`${t.id}|${eventDate}|${venueName}`).digest('hex').slice(0, 16)),
        title: `${t.name}${tourName} (${venueName})`,
        venue: venueName,
        municipality_code: muni.code,
        event_date: eventDate,
        url,
        modality_id: 'shows',
        status: 'listed',
        artists: [{ name: t.name, id: t.id }]
      });
    }
  }

  let conflicts = 0;
  const imported = items.length
    ? importEvents(
        db,
        {
          platform: 'setlistfm',
          observed_on: day,
          source: `Setlist.fm API Oficial (${scannedArtists} artistas BR)`,
          items
        },
        (_n, info) => {
          conflicts = info.conflicts;
        },
        { tolerateConflicts: true }
      )
    : 0;

  return {
    ok: true,
    connectorId: 'setlistfm',
    scannedArtists,
    imported,
    conflicts,
    summary: `${imported} show(s) histórico(s) comprovado(s) para ${scannedArtists} artista(s) no Brasil`
  };
}

export async function runDiskIngressosFeedCollector(db, cfg, { fetcher = fetch, day = new Date().toISOString().slice(0, 10) } = {}) {
  const feedUrl = String(cfg?.feedUrl || '').trim();
  if (!feedUrl || !isSafePublicHttpsUrl(feedUrl)) {
    throw new Error('Configure uma URL HTTPS pública válida do feed JSON da Disk Ingressos.');
  }
  const headers = { Accept: 'application/json' };
  if (cfg?.bearerToken) headers.Authorization = `Bearer ${cfg.bearerToken}`;

  const resp = await fetcher(feedUrl, { headers, signal: AbortSignal.timeout(15000) });
  if (!resp.ok) throw new Error(`Feed Disk Ingressos respondeu HTTP ${resp.status}`);
  const data = await resp.json().catch(() => {
    throw new Error('Feed Disk Ingressos não retornou JSON válido.');
  });
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  if (!items.length) {
    return { ok: true, connectorId: 'diskingressos', imported: 0, conflicts: 0, summary: 'Feed conectado, 0 eventos no lote atual.' };
  }
  let conflicts = 0;
  const imported = importEvents(
    db,
    {
      platform: 'diskingressos',
      observed_on: data?.observed_on || day,
      source: data?.source || `Feed HTTPS Oficial Disk Ingressos (${new URL(feedUrl).hostname})`,
      items
    },
    (_n, info) => {
      conflicts = info.conflicts;
    },
    { tolerateConflicts: true }
  );
  return {
    ok: true,
    connectorId: 'diskingressos',
    imported,
    conflicts,
    summary: `${imported} evento(s) sincronizado(s) via Feed Disk Ingressos${conflicts ? ` · ${conflicts} conflito(s)` : ''}`
  };
}

export async function runSingleEventConnector(
  db,
  connectorId,
  { customPath = null, fetcher = fetch, env = process.env, testOnly = false } = {}
) {
  const store = loadEventsConnectorsStore(customPath, env);
  const cfg = store.connectors[connectorId];
  if (!cfg) throw new Error(`Conector de eventos desconhecido: ${connectorId}`);
  const day = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  try {
    let result;
    if (connectorId === 'serpapi') {
      if (testOnly) {
        if (!cfg.apiKey) throw new Error('Informe a SERPAPI_API_KEY.');
        const firstCity = String((cfg.cities && cfg.cities[0]) || 'Curitiba/PR');
        const [testCity = 'Curitiba', testUf = 'PR'] = firstCity.split('/').map(s => s.trim());
        const u = buildGoogleEventsSerpApiUrl({
          city: testCity || 'Curitiba',
          uf: testUf || 'PR',
          apiKey: cfg.apiKey,
          queryTemplate: cfg.queryTemplate,
          htichips: cfg.htichips,
          start: 0
        });
        const r = await fetcher(u.toString(), { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`SerpAPI respondeu HTTP ${r.status}`);
        const d = await r.json().catch(() => ({}));
        if (d?.error) throw new Error(d.error);
        result = {
          ok: true,
          connectorId,
          imported: 0,
          summary: `Conexão validada! ${(d.events_results || []).length} evento(s) retornado(s) na amostra de ${testCity}/${testUf} (${cfg.htichips || 'sem filtro'}).`
        };
      } else {
        result = await runGoogleEventsSerpApi(db, cfg, { fetcher, day });
      }
    } else if (connectorId === 'ticketmaster') {
      if (!cfg.apiKey) throw new Error('Informe a TICKETMASTER_API_KEY.');
      if (testOnly) {
        const u = new URL('https://app.ticketmaster.com/discovery/v2/events.json');
        u.searchParams.set('countryCode', 'BR');
        u.searchParams.set('size', '5');
        u.searchParams.set('apikey', cfg.apiKey);
        const r = await fetcher(u.toString(), { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`Ticketmaster recusou a chave (HTTP ${r.status}). Gere uma chave ativa em developer.ticketmaster.com.`);
        const d = await r.json().catch(() => ({}));
        result = {
          ok: true,
          connectorId,
          imported: 0,
          summary: `Chave Ticketmaster ativa! ${d.page?.totalElements ?? 0} evento(s) disponíveis no Brasil.`
        };
      } else {
        const batch = await ticketmaster(
          db,
          { tokenEnv: 'TM_VAULT_KEY', authorizationRef: 'Ticketmaster Discovery API v2', maxPages: cfg.maxPages || 5, splitByState: true },
          { env: { TM_VAULT_KEY: cfg.apiKey }, day, fetcher }
        );
        let conflicts = 0;
        const imported = batch.items.length
          ? importEvents(
              db,
              batch,
              (_n, info) => {
                conflicts = info.conflicts;
              },
              { tolerateConflicts: true }
            )
          : 0;
        result = {
          ok: true,
          connectorId,
          imported,
          conflicts,
          summary: `${imported} evento(s) coletado(s) da Ticketmaster Brasil${conflicts ? ` · ${conflicts} conflito(s)` : ''}`
        };
      }
    } else if (connectorId === 'setlistfm') {
      if (!cfg.apiKey) throw new Error('Informe a SETLISTFM_API_KEY.');
      if (testOnly) {
        const u = new URL('https://api.setlist.fm/rest/1.0/search/setlists?countryCode=BR&p=1');
        const r = await fetcher(u.toString(), {
          headers: { 'x-api-key': cfg.apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(10000)
        });
        if (!r.ok) throw new Error(`Setlist.fm respondeu HTTP ${r.status}`);
        const d = await r.json().catch(() => ({}));
        result = {
          ok: true,
          connectorId,
          imported: 0,
          summary: `Chave Setlist.fm validada! Base Brasil com ${Number(d.total || 0).toLocaleString('pt-BR')} shows históricos.`
        };
      } else {
        result = await runSetlistFmCollector(db, cfg, { fetcher, day });
      }
    } else if (connectorId === 'diskingressos') {
      if (testOnly) {
        if (!cfg.feedUrl || !isSafePublicHttpsUrl(cfg.feedUrl)) throw new Error('URL HTTPS pública inválida.');
        const headers = { Accept: 'application/json' };
        if (cfg.bearerToken) headers.Authorization = `Bearer ${cfg.bearerToken}`;
        const r = await fetcher(cfg.feedUrl, { headers, signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`Feed Disk Ingressos respondeu HTTP ${r.status}`);
        const d = await r.json().catch(() => {
          throw new Error('JSON inválido no feed');
        });
        const count = Array.isArray(d) ? d.length : Array.isArray(d?.items) ? d.items.length : 0;
        result = { ok: true, connectorId, imported: 0, summary: `Feed Disk Ingressos validado (${count} itens disponíveis).` };
      } else {
        result = await runDiskIngressosFeedCollector(db, cfg, { fetcher, day });
      }
    } else if (connectorId === 'sympla') {
      if (!cfg.apiToken) throw new Error('Informe o SYMPLA_API_TOKEN.');
      if (testOnly) {
        const u = new URL('https://api.sympla.com.br/public/v1.6.0/events?page_size=5');
        const r = await fetcher(u.toString(), { headers: { s_token: cfg.apiToken }, signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`Sympla respondeu HTTP ${r.status}`);
        const d = await r.json().catch(() => ({}));
        result = { ok: true, connectorId, imported: 0, summary: `Token Sympla validado (${(d.data || []).length} eventos na amostra).` };
      } else {
        const batch = await sympla(
          db,
          { tokenEnv: 'SYMPLA_VAULT_TOKEN', maxPages: cfg.maxPages || 10 },
          { env: { SYMPLA_VAULT_TOKEN: cfg.apiToken }, day, fetcher }
        );
        let conflicts = 0;
        const imported = batch.items.length
          ? importEvents(
              db,
              { ...batch, source: 'Sympla API Oficial (Produtor)' },
              (_n, info) => {
                conflicts = info.conflicts;
              },
              { tolerateConflicts: true }
            )
          : 0;
        result = { ok: true, connectorId, imported, conflicts, summary: `${imported} evento(s) coletado(s) da Sympla` };
      }
    }

    saveEventsConnectorsStore(
      {
        connectors: {
          [connectorId]: {
            lastRunAt: nowIso,
            lastStatus: 'ok',
            lastSummary: result.summary,
            ...(testOnly ? {} : { lastImported: result.imported || 0 })
          }
        }
      },
      customPath,
      env
    );
    return result;
  } catch (err) {
    saveEventsConnectorsStore(
      {
        connectors: {
          [connectorId]: {
            lastRunAt: nowIso,
            lastStatus: 'error',
            lastSummary: err?.message || 'Falha na conexão'
          }
        }
      },
      customPath,
      env
    );
    throw err;
  }
}

export async function runScheduledEventConnectorsCycle(db, { customPath = null, fetcher = fetch, env = process.env } = {}) {
  const store = loadEventsConnectorsStore(customPath, env);
  if (!store.autoSyncEnabled) return { ran: false, reason: 'disabled', results: [] };
  const intervalMs = store.intervalHours * 3600 * 1000;
  const lastMs = store.lastAutoRunAt ? Date.parse(store.lastAutoRunAt) : 0;
  if (lastMs && Date.now() - lastMs < intervalMs) {
    return { ran: false, reason: 'not_due', results: [] };
  }

  const results = [];
  for (const id of ['serpapi', 'ticketmaster', 'setlistfm', 'diskingressos', 'sympla']) {
    const c = store.connectors[id];
    const hasCred = Boolean(c?.apiKey || c?.apiToken || c?.feedUrl);
    if (!c?.enabled || !hasCred) continue;
    try {
      const r = await runSingleEventConnector(db, id, { customPath, fetcher, env, testOnly: false });
      results.push({ id, ok: true, imported: r.imported || 0, summary: r.summary });
    } catch (e) {
      results.push({ id, ok: false, error: e?.message || 'Falha' });
    }
  }
  saveEventsConnectorsStore({ lastAutoRunAt: new Date().toISOString() }, customPath, env);
  return { ran: true, results };
}
