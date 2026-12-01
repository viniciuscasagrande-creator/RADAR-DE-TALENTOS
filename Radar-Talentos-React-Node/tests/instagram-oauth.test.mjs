import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../server/src/database/index.mjs';
import { createRadarServer } from '../server/src/app.mjs';
import {
  maybeAutoRenewInstagramToken,
  saveInstagramOAuthStore,
  canConsumeInstagramBackgroundQuota,
  resetInstagramQuotaForTests,
  fetchInstagramBusinessDiscovery
} from '../server/src/instagram-oauth.mjs';

function createMockMetaFetcher() {
  return async (url, options = {}) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/oauth/access_token')) {
      if (u.searchParams.get('grant_type') === 'fb_exchange_token') {
        return {
          ok: true,
          status: 200,
          async json() {
            return { access_token: 'EAAG_LONG_LIVED_60D_SECRET_TOKEN_9876543210', expires_in: 5184000 };
          }
        };
      }
      if (u.searchParams.get('code') === 'AUTH_CODE_OK') {
        return {
          ok: true,
          status: 200,
          async json() {
            return { access_token: 'EAAG_SHORT_LIVED_1H_TOKEN_123456', expires_in: 3600 };
          }
        };
      }
    }
    if (u.pathname.endsWith('/me/accounts')) {
      assert.match(String(options.headers?.Authorization || ''), /^Bearer EAAG_LONG_LIVED/);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: [
              {
                id: 'page_1001',
                name: 'Radar de Talentos Oficial',
                instagram_business_account: {
                  id: '17841400999888777',
                  username: 'radardetalentos.oficial',
                  followers_count: 15200,
                  media_count: 140
                }
              }
            ]
          };
        }
      };
    }
    if (u.pathname.endsWith('/17841400999888777')) {
      assert.match(u.searchParams.get('fields') || '', /business_discovery\.username\(gusttavolima\)/);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            business_discovery: {
              id: '17841401112223334',
              username: 'gusttavolima',
              name: 'Gusttavo Lima',
              followers_count: 45200000,
              media_count: 3420
            }
          };
        }
      };
    }
    return {
      ok: false,
      status: 400,
      async json() {
        return { error: { message: 'Endpoint mock não reconhecido: ' + url } };
      }
    };
  };
}

test('Gerador de Token OAuth 2.0 Instagram: anti-CSRF state, zero token na URL, troca 1h->60d, mascaramento e teste business_discovery', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'radar-ig-oauth-'));
  const secretFile = join(dir, 'instagram-oauth.json');
  const db = openDatabase(':memory:');
  const fetcher = createMockMetaFetcher();
  const server = createRadarServer({
    database: db,
    instagramSecretsPath: secretFile,
    instagramFetcher: fetcher
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Configura App ID e App Secret
    const cfgRes = await fetch(`${base}/api/instagram-oauth/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appId: '123456789012345',
        appSecret: 'SUPER_SECRET_META_KEY_ABCDE',
        redirectUri: `${base}/api/instagram-oauth/callback`
      })
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.configuredApp, true);
    assert.equal(cfgJson.appSecret, undefined); // nunca vaza App Secret em status público

    // 2. Inicia fluxo OAuth e captura state criptográfico
    const startRes = await fetch(`${base}/api/instagram-oauth/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirectUri: `${base}/api/instagram-oauth/callback` })
    });
    assert.equal(startRes.status, 200);
    const startJson = await startRes.json();
    const authUrl = new URL(startJson.authorizeUrl);
    const validState = authUrl.searchParams.get('state');
    assert.ok(validState && validState.length >= 32);

    // 3. Rejeita callback com state forjado (anti-CSRF)
    const badCb = await fetch(`${base}/api/instagram-oauth/callback?code=AUTH_CODE_OK&state=forged_state_1234567890`, {
      redirect: 'manual'
    });
    assert.equal(badCb.status, 302);
    assert.match(badCb.headers.get('location') || '', /ig_oauth=error/);
    assert.doesNotMatch(badCb.headers.get('location') || '', /EAAG_/);

    // 4. Callback válido troca code -> 1h -> 60d server-side e redireciona SEM token na URL
    const goodCb = await fetch(`${base}/api/instagram-oauth/callback?code=AUTH_CODE_OK&state=${encodeURIComponent(validState)}`, {
      redirect: 'manual'
    });
    assert.equal(goodCb.status, 302);
    const loc = goodCb.headers.get('location') || '';
    assert.equal(loc, '/acquisition.html?ig_oauth=connected#instagram-oauth-generator');
    assert.doesNotMatch(loc, /EAAG_/);

    // 5. Status público confirma 60 dias, conta descoberta e token mascarado
    const stRes = await fetch(`${base}/api/instagram-oauth/status`);
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.hasToken, true);
    assert.equal(stJson.readyForCollection, true);
    assert.equal(stJson.igBusinessAccountId, '17841400999888777');
    assert.equal(stJson.igUsername, 'radardetalentos.oficial');
    assert.ok(stJson.daysRemaining >= 59 && stJson.daysRemaining <= 60);
    assert.doesNotMatch(JSON.stringify(stJson), /EAAG_LONG_LIVED_60D_SECRET_TOKEN_9876543210/);

    // 6. Teste oficial business_discovery
    const testRes = await fetch(`${base}/api/instagram-oauth/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'gusttavolima' })
    });
    assert.equal(testRes.status, 200);
    const testJson = await testRes.json();
    assert.equal(testJson.ok, true);
    assert.equal(testJson.followersCount, 45200000);

    // 7. Renovação automática quando faltam <= 10 dias
    const expiringSoon = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    saveInstagramOAuthStore({ expiresAt: expiringSoon }, secretFile);
    const auto = await maybeAutoRenewInstagramToken({ customPath: secretFile, fetcher });
    assert.equal(auto.renewed, true);
    assert.ok(auto.status.daysRemaining >= 59);

    // 8. Controle inteligente de cota (máx 2/min + pausa preventiva ao atingir >=75% em x-app-usage)
    resetInstagramQuotaForTests();
    assert.equal(canConsumeInstagramBackgroundQuota().allowed, true);
    await fetchInstagramBusinessDiscovery('gusttavolima', { customPath: secretFile, fetcher, trackQuota: true });
    await fetchInstagramBusinessDiscovery('gusttavolima', { customPath: secretFile, fetcher, trackQuota: true });
    assert.equal(canConsumeInstagramBackgroundQuota().allowed, false);
    assert.equal(canConsumeInstagramBackgroundQuota().reason, 'per_minute_cap_reached');
    resetInstagramQuotaForTests();
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
