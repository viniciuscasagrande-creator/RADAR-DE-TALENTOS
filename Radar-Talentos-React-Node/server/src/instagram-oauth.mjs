import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const GRAPH_VERSION = 'v21.0';
const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const AUTO_RENEW_THRESHOLD_DAYS = 10;
const DEFAULT_LONG_LIVED_SECONDS = 60 * 24 * 3600; // 60 dias
const MAX_IG_CALLS_PER_HOUR = 120; // 60% do limite padrão de 200 req/h da Meta (folga de segurança)
const MAX_IG_CALLS_PER_MINUTE = 2; // Máximo 2 consultas automáticas por ciclo de 60s
const META_USAGE_PAUSE_PCT = 75; // Pausa automática de 15 min se Meta x-app-usage >= 75%

// Mapa em memória para validação criptográfica anti-CSRF (single-use, TTL 10 min)
const pendingStates = new Map();

// Controle de cota em memória (janela deslizante de 1h + cabeçalho x-app-usage da Meta)
const igQuotaState = {
  timestamps: [],
  metaCallCountPct: null,
  cooldownUntilMs: 0
};

function pruneQuotaTimestamps(now = Date.now()) {
  const oneHourAgo = now - 3600 * 1000;
  while (igQuotaState.timestamps.length && igQuotaState.timestamps[0] < oneHourAgo) {
    igQuotaState.timestamps.shift();
  }
}

export function getInstagramQuotaStatus() {
  const now = Date.now();
  pruneQuotaTimestamps(now);
  const oneMinAgo = now - 60 * 1000;
  const callsLastMinute = igQuotaState.timestamps.filter(ts => ts >= oneMinAgo).length;
  const cooldownRemainingSec = igQuotaState.cooldownUntilMs > now ? Math.ceil((igQuotaState.cooldownUntilMs - now) / 1000) : 0;
  return {
    callsLastHour: igQuotaState.timestamps.length,
    hourlyLimit: MAX_IG_CALLS_PER_HOUR,
    callsLastMinute,
    perMinuteLimit: MAX_IG_CALLS_PER_MINUTE,
    metaAppUsagePct: igQuotaState.metaCallCountPct,
    cooldownActive: cooldownRemainingSec > 0,
    cooldownRemainingSec
  };
}

export function canConsumeInstagramBackgroundQuota() {
  const q = getInstagramQuotaStatus();
  if (q.cooldownActive) return { allowed: false, reason: `cooldown_meta_${q.cooldownRemainingSec}s` };
  if (q.callsLastHour >= q.hourlyLimit) return { allowed: false, reason: 'hourly_budget_reached' };
  if (q.callsLastMinute >= q.perMinuteLimit) return { allowed: false, reason: 'per_minute_cap_reached' };
  return { allowed: true, reason: 'ok' };
}

export function resetInstagramQuotaForTests() {
  igQuotaState.timestamps.length = 0;
  igQuotaState.metaCallCountPct = null;
  igQuotaState.cooldownUntilMs = 0;
}

function recordMetaUsageHeaders(resp) {
  try {
    const raw = resp?.headers?.get?.('x-app-usage') || resp?.headers?.get?.('x-business-use-case-usage');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    let pct = Number(parsed?.call_count);
    if (!Number.isFinite(pct) && parsed && typeof parsed === 'object') {
      const firstArr = Object.values(parsed).find(v => Array.isArray(v) && v[0]?.call_count != null);
      if (firstArr) pct = Number(firstArr[0].call_count);
    }
    if (Number.isFinite(pct) && pct >= 0) {
      igQuotaState.metaCallCountPct = Math.round(pct);
      if (pct >= META_USAGE_PAUSE_PCT) {
        igQuotaState.cooldownUntilMs = Date.now() + 15 * 60 * 1000;
      }
    }
  } catch {}
}

export function instagramSecretsPath(customPath = null) {
  if (customPath) return customPath;
  if (process.env.RADAR_INSTAGRAM_SECRETS_PATH) {
    return resolve(projectRoot, process.env.RADAR_INSTAGRAM_SECRETS_PATH);
  }
  const baseDir = process.env.RADAR_DATA_DIR
    ? resolve(process.env.RADAR_DATA_DIR, 'secrets')
    : resolve(projectRoot, 'data/secrets');
  return resolve(baseDir, 'instagram-oauth.json');
}

function maskSecret(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••••';
  return `${s.slice(0, 6)}••••••${s.slice(-4)}`;
}

export function loadInstagramOAuthStore(customPath = null) {
  const file = instagramSecretsPath(customPath);
  let stored = {};
  if (existsSync(file)) {
    try {
      stored = JSON.parse(readFileSync(file, 'utf8')) || {};
    } catch {
      stored = {};
    }
  }
  const appId = String(stored.appId || process.env.META_APP_ID || process.env.INSTAGRAM_APP_ID || '').trim();
  const appSecret = String(stored.appSecret || process.env.META_APP_SECRET || process.env.INSTAGRAM_APP_SECRET || '').trim();
  const accessToken = String(stored.accessToken || process.env.INSTAGRAM_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || '').trim();
  const igBusinessAccountId = String(
    stored.igBusinessAccountId || process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || process.env.IG_BUSINESS_ACCOUNT_ID || ''
  ).trim();

  return {
    appId,
    appSecret,
    redirectUri: String(stored.redirectUri || process.env.INSTAGRAM_REDIRECT_URI || '').trim(),
    graphVersion: stored.graphVersion || GRAPH_VERSION,
    accessToken,
    tokenType: stored.tokenType || (accessToken ? 'long_lived' : ''),
    expiresAt: stored.expiresAt || null,
    obtainedAt: stored.obtainedAt || null,
    refreshedAt: stored.refreshedAt || null,
    igBusinessAccountId,
    igUsername: String(stored.igUsername || '').trim(),
    facebookPageName: String(stored.facebookPageName || '').trim(),
    accounts: Array.isArray(stored.accounts) ? stored.accounts : [],
    lastTestAt: stored.lastTestAt || null,
    lastTestResult: stored.lastTestResult || '',
    updatedAt: stored.updatedAt || null
  };
}

export function saveInstagramOAuthStore(patch = {}, customPath = null) {
  const file = instagramSecretsPath(customPath);
  const current = loadInstagramOAuthStore(customPath);
  const merged = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(merged, null, 2), 'utf8');
  try {
    chmodSync(file, 0o600);
  } catch {}
  return merged;
}

export function clearInstagramToken(customPath = null) {
  return saveInstagramOAuthStore(
    {
      accessToken: '',
      tokenType: '',
      expiresAt: null,
      obtainedAt: null,
      refreshedAt: null,
      lastTestResult: 'Token revogado/removido pelo administrador.'
    },
    customPath
  );
}

export function computeDaysRemaining(expiresAtIso) {
  if (!expiresAtIso) return null;
  const ms = new Date(expiresAtIso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil(ms / (24 * 3600 * 1000)));
}

export function getInstagramOAuthPublicStatus(customPath = null) {
  const s = loadInstagramOAuthStore(customPath);
  const daysRemaining = computeDaysRemaining(s.expiresAt);
  const isExpired = s.expiresAt ? new Date(s.expiresAt).getTime() <= Date.now() : false;
  const hasToken = Boolean(s.accessToken);
  const readyForCollection = Boolean(hasToken && !isExpired && s.igBusinessAccountId);

  return {
    ok: true,
    configuredApp: Boolean(s.appId && s.appSecret),
    appId: s.appId,
    hasAppSecret: Boolean(s.appSecret),
    appSecretMasked: maskSecret(s.appSecret),
    redirectUri: s.redirectUri,
    graphVersion: s.graphVersion || GRAPH_VERSION,
    hasToken,
    tokenMasked: maskSecret(s.accessToken),
    tokenType: s.tokenType || '',
    expiresAt: s.expiresAt,
    daysRemaining,
    isExpired,
    needsRenewal: Boolean(hasToken && daysRemaining != null && daysRemaining <= AUTO_RENEW_THRESHOLD_DAYS),
    autoRenewThresholdDays: AUTO_RENEW_THRESHOLD_DAYS,
    obtainedAt: s.obtainedAt,
    refreshedAt: s.refreshedAt,
    igBusinessAccountId: s.igBusinessAccountId,
    igUsername: s.igUsername,
    facebookPageName: s.facebookPageName,
    accounts: s.accounts,
    readyForCollection,
    quota: getInstagramQuotaStatus(),
    lastTestAt: s.lastTestAt,
    lastTestResult: s.lastTestResult,
    updatedAt: s.updatedAt
  };
}

function pruneExpiredStates() {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (now - v.createdAt > STATE_TTL_MS) pendingStates.delete(k);
  }
}

export function buildInstagramOAuthAuthorizeUrl({ redirectUri = '', customPath = null } = {}) {
  const store = loadInstagramOAuthStore(customPath);
  if (!store.appId || !store.appSecret) {
    throw new Error('Configure primeiro o App ID e o App Secret do Meta for Developers.');
  }
  const effRedirect = String(redirectUri || store.redirectUri || '').trim();
  if (!effRedirect || !/^https?:\/\//i.test(effRedirect)) {
    throw new Error('Redirect URI inválida (deve começar com http:// ou https://).');
  }
  pruneExpiredStates();
  const state = randomBytes(24).toString('hex');
  pendingStates.set(state, { createdAt: Date.now(), redirectUri: effRedirect });

  const url = new URL(`https://www.facebook.com/${store.graphVersion || GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set('client_id', store.appId);
  url.searchParams.set('redirect_uri', effRedirect);
  url.searchParams.set('state', state);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'instagram_basic,instagram_manage_insights,pages_show_list,pages_read_engagement');

  return { authorizeUrl: url.toString(), state, redirectUri: effRedirect };
}

export function consumeValidatedState(stateInput) {
  pruneExpiredStates();
  const provided = String(stateInput || '').trim();
  if (!provided || provided.length < 16) {
    throw new Error('Parâmetro OAuth "state" ausente ou inválido (proteção anti-CSRF).');
  }
  const providedBuf = Buffer.from(provided, 'utf8');
  for (const [storedKey, meta] of pendingStates.entries()) {
    const keyBuf = Buffer.from(storedKey, 'utf8');
    if (keyBuf.length === providedBuf.length && timingSafeEqual(keyBuf, providedBuf)) {
      pendingStates.delete(storedKey);
      if (Date.now() - meta.createdAt > STATE_TTL_MS) {
        throw new Error('Sessão OAuth expirada (state vencido). Inicie a autenticação novamente.');
      }
      return meta;
    }
  }
  throw new Error('Falha na validação anti-CSRF (parâmetro state não reconhecido ou já utilizado).');
}

async function metaJsonFetch(url, options = {}, fetcher = fetch) {
  const resp = await fetcher(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(12000)
  });
  recordMetaUsageHeaders(resp);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.error) {
    if (resp.status === 429 || data?.error?.code === 4 || data?.error?.code === 17 || data?.error?.code === 32) {
      igQuotaState.cooldownUntilMs = Date.now() + 15 * 60 * 1000;
    }
    const msg = data?.error?.message || `Meta Graph API respondeu HTTP ${resp.status}`;
    const err = new Error(msg);
    err.status = resp.status;
    err.metaCode = data?.error?.code;
    throw err;
  }
  return data;
}

export async function discoverLinkedInstagramAccounts(accessToken, { graphVersion = GRAPH_VERSION, fetcher = fetch } = {}) {
  const url = new URL(`https://graph.facebook.com/${graphVersion}/me/accounts`);
  url.searchParams.set('fields', 'id,name,instagram_business_account{id,username,followers_count,media_count}');
  const data = await metaJsonFetch(
    url.toString(),
    { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } },
    fetcher
  );
  const accounts = [];
  for (const page of data?.data || []) {
    const ig = page?.instagram_business_account;
    if (ig?.id) {
      accounts.push({
        igBusinessAccountId: String(ig.id),
        igUsername: String(ig.username || ''),
        followersCount: ig.followers_count != null ? Number(ig.followers_count) : null,
        mediaCount: ig.media_count != null ? Number(ig.media_count) : null,
        facebookPageId: String(page.id || ''),
        facebookPageName: String(page.name || '')
      });
    }
  }
  return accounts;
}

export async function exchangeTokenForLongLived({
  shortLivedToken,
  appId = '',
  appSecret = '',
  igBusinessAccountId = '',
  customPath = null,
  fetcher = fetch
}) {
  const store = loadInstagramOAuthStore(customPath);
  const effAppId = String(appId || store.appId || '').trim();
  const effAppSecret = String(appSecret || store.appSecret || '').trim();
  const effShort = String(shortLivedToken || '').trim();
  if (!effShort || effShort.length < 20) {
    throw new Error('Informe um Access Token temporário válido gerado pelo Meta / Instagram.');
  }

  let finalToken = effShort;
  let expiresIn = DEFAULT_LONG_LIVED_SECONDS;
  let tokenType = 'direct';

  if (effAppId && effAppSecret) {
    const exUrl = new URL(`https://graph.facebook.com/${store.graphVersion || GRAPH_VERSION}/oauth/access_token`);
    exUrl.searchParams.set('grant_type', 'fb_exchange_token');
    exUrl.searchParams.set('client_id', effAppId);
    exUrl.searchParams.set('client_secret', effAppSecret);
    exUrl.searchParams.set('fb_exchange_token', effShort);

    const exData = await metaJsonFetch(exUrl.toString(), { headers: { Accept: 'application/json' } }, fetcher);
    if (!exData?.access_token) {
      throw new Error('A Meta API não retornou o token de longa duração.');
    }
    finalToken = String(exData.access_token).trim();
    expiresIn = Number(exData.expires_in) > 0 ? Number(exData.expires_in) : DEFAULT_LONG_LIVED_SECONDS;
    tokenType = 'long_lived';
  }

  let accounts = [];
  try {
    accounts = await discoverLinkedInstagramAccounts(finalToken, {
      graphVersion: store.graphVersion || GRAPH_VERSION,
      fetcher
    });
  } catch {}

  const chosen =
    accounts.find(a => a.igBusinessAccountId === String(igBusinessAccountId || store.igBusinessAccountId)) ||
    accounts[0] ||
    null;

  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  saveInstagramOAuthStore(
    {
      ...(effAppId ? { appId: effAppId } : {}),
      ...(effAppSecret ? { appSecret: effAppSecret } : {}),
      accessToken: finalToken,
      tokenType,
      expiresAt,
      obtainedAt: store.obtainedAt || nowIso,
      refreshedAt: nowIso,
      igBusinessAccountId: String(igBusinessAccountId || chosen?.igBusinessAccountId || store.igBusinessAccountId || '').trim(),
      igUsername: chosen?.igUsername || store.igUsername || '',
      facebookPageName: chosen?.facebookPageName || store.facebookPageName || '',
      accounts: accounts.length ? accounts : store.accounts
    },
    customPath
  );

  return getInstagramOAuthPublicStatus(customPath);
}

export async function completeInstagramOAuthCallback({ code, state, customPath = null, fetcher = fetch }) {
  const stateMeta = consumeValidatedState(state);
  const authCode = String(code || '').trim();
  if (!authCode) {
    throw new Error('Código de autorização OAuth ausente no retorno da Meta.');
  }

  const store = loadInstagramOAuthStore(customPath);
  if (!store.appId || !store.appSecret) {
    throw new Error('App ID ou App Secret não configurados no servidor.');
  }

  // Passo 1: code -> Access Token temporário (1 hora) server-side
  const shortUrl = new URL(`https://graph.facebook.com/${store.graphVersion || GRAPH_VERSION}/oauth/access_token`);
  shortUrl.searchParams.set('client_id', store.appId);
  shortUrl.searchParams.set('client_secret', store.appSecret);
  shortUrl.searchParams.set('redirect_uri', stateMeta.redirectUri);
  shortUrl.searchParams.set('code', authCode);

  const shortData = await metaJsonFetch(shortUrl.toString(), { headers: { Accept: 'application/json' } }, fetcher);
  if (!shortData?.access_token) {
    throw new Error('A Meta não retornou o token temporário para o código OAuth.');
  }

  // Passo 2: Access Token temporário (1h) -> Longa Duração (60 dias) + descoberta de conta profissional
  return exchangeTokenForLongLived({
    shortLivedToken: shortData.access_token,
    appId: store.appId,
    appSecret: store.appSecret,
    customPath,
    fetcher
  });
}

export async function refreshStoredInstagramToken({ customPath = null, fetcher = fetch } = {}) {
  const store = loadInstagramOAuthStore(customPath);
  if (!store.accessToken) {
    throw new Error('Nenhum token do Instagram salvo para renovar.');
  }
  if (!store.appId || !store.appSecret) {
    throw new Error('Configure App ID e App Secret para renovar o token automaticamente.');
  }
  return exchangeTokenForLongLived({
    shortLivedToken: store.accessToken,
    appId: store.appId,
    appSecret: store.appSecret,
    igBusinessAccountId: store.igBusinessAccountId,
    customPath,
    fetcher
  });
}

export async function maybeAutoRenewInstagramToken({ customPath = null, fetcher = fetch } = {}) {
  const status = getInstagramOAuthPublicStatus(customPath);
  if (!status.hasToken || !status.configuredApp || !status.needsRenewal) {
    return { renewed: false, status };
  }
  const updated = await refreshStoredInstagramToken({ customPath, fetcher });
  return { renewed: true, status: updated };
}

export async function fetchInstagramBusinessDiscovery(username, { customPath = null, fetcher = fetch, trackQuota = true } = {}) {
  const handle = String(username || '').trim().replace(/^@+/, '');
  if (!/^[A-Za-z0-9_.]{1,30}$/.test(handle)) {
    throw new Error('Nome de usuário do Instagram inválido.');
  }
  const store = loadInstagramOAuthStore(customPath);
  if (!store.accessToken) {
    throw new Error('Token oficial do Instagram ainda não foi gerado.');
  }
  if (!store.igBusinessAccountId) {
    throw new Error('ID da Conta Profissional do Instagram (IG Business Account ID) não configurado.');
  }
  if (trackQuota) {
    const now = Date.now();
    pruneQuotaTimestamps(now);
    igQuotaState.timestamps.push(now);
  }
  const url = new URL(`https://graph.facebook.com/${store.graphVersion || GRAPH_VERSION}/${encodeURIComponent(store.igBusinessAccountId)}`);
  url.searchParams.set('fields', `business_discovery.username(${handle}){id,username,name,followers_count,media_count}`);

  const t0 = Date.now();
  const data = await metaJsonFetch(
    url.toString(),
    { headers: { Authorization: `Bearer ${store.accessToken}`, Accept: 'application/json' } },
    fetcher
  );
  const bd = data?.business_discovery;
  if (!bd || !bd.username) {
    throw new Error(`Conta "${handle}" não retornada pelo Business Discovery (verifique se é conta Comercial/Criador pública).`);
  }
  const result = {
    ok: true,
    ms: Date.now() - t0,
    id: String(bd.id || ''),
    username: String(bd.username),
    name: String(bd.name || bd.username),
    followersCount: bd.followers_count != null ? Number(bd.followers_count) : null,
    mediaCount: bd.media_count != null ? Number(bd.media_count) : null,
    source: `Meta Graph API ${store.graphVersion || GRAPH_VERSION} (Business Discovery)`
  };
  saveInstagramOAuthStore(
    {
      lastTestAt: new Date().toISOString(),
      lastTestResult: `✓ @${result.username}: ${Number(result.followersCount || 0).toLocaleString('pt-BR')} seguidores (${result.ms} ms)`
    },
    customPath
  );
  return result;
}
