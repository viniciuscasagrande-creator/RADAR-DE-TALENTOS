import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../server/src/database/index.mjs';
import { createRadarServer } from '../server/src/app.mjs';

function rawRequest(port, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

test('Blindagem Nível 1: rotas /api/* externas exigem sessão (401), RBAC admin (403) e proteção CSRF Origin (403)', async () => {
  const db = openDatabase(':memory:');
  const server = createRadarServer({ database: db, eventsOnly: true, combinedDashboard: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  try {
    const extHost = { Host: 'radardetalentos.net.br' };

    // 1. Rotas públicas continuam acessíveis sem vazamento de usuário admin
    const health = await rawRequest(port, { path: '/api/health', headers: extHost });
    assert.equal(health.status, 200);
    assert.equal(health.json?.ok, true);

    const meAnon = await rawRequest(port, { path: '/api/auth/me', headers: extHost });
    assert.equal(meAnon.status, 200);
    assert.equal(meAnon.json?.authenticated, false);
    assert.equal(meAnon.json?.user, null);

    // 2. Rotas protegidas sem sessão retornam 401
    for (const [m, p] of [
      ['GET', '/api/radar/cross-summary?days=30'],
      ['GET', '/api/users'],
      ['POST', '/api/acquisition/trigger-connector'],
      ['POST', '/api/acquisition/auto-sync-config'],
      ['GET', '/api/incubator/status']
    ]) {
      const r = await rawRequest(port, {
        method: m,
        path: p,
        headers: { ...extHost, 'Content-Type': 'application/json' },
        body: m === 'POST' ? '{}' : null
      });
      assert.equal(r.status, 401, `Esperava 401 em ${m} ${p}, recebeu ${r.status}`);
    }

    // 3. Cria usuário produtor (não-admin) e faz login externo
    const createProd = await rawRequest(port, {
      method: 'POST',
      path: '/api/users',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'produtor.teste',
        displayName: 'Produtor Teste',
        email: 'produtor@teste.com',
        role: 'producer',
        password: 'Prod@2026!Secure'
      })
    });
    assert.equal(createProd.status, 201);

    const loginProd = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { ...extHost, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'produtor.teste', password: 'Prod@2026!Secure' })
    });
    assert.equal(loginProd.status, 200);
    const prodCookie = String(loginProd.headers['set-cookie']?.[0] || '').split(';')[0];
    assert.match(prodCookie, /^radar_session=/);

    // Produtor autenticado acessa leituras do Radar (200), mas é barrado em rotas admin (403)
    const prodRead = await rawRequest(port, {
      path: '/api/radar/cross-summary?days=30',
      headers: { ...extHost, Cookie: prodCookie }
    });
    assert.equal(prodRead.status, 200);

    const prodUsers = await rawRequest(port, {
      path: '/api/users',
      headers: { ...extHost, Cookie: prodCookie }
    });
    assert.equal(prodUsers.status, 403);

    const prodTrigger = await rawRequest(port, {
      method: 'POST',
      path: '/api/acquisition/trigger-connector',
      headers: { ...extHost, Cookie: prodCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectorId: 'deezer' })
    });
    assert.equal(prodTrigger.status, 403);

    // 4. Proteção CSRF bloqueia Origin de domínio terceiro com 403
    const csrfBad = await rawRequest(port, {
      method: 'POST',
      path: '/api/radar/watchlist',
      headers: {
        ...extHost,
        Cookie: prodCookie,
        Origin: 'https://evil-site.example.com',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ talentId: 't-1', action: 'add' })
    });
    assert.equal(csrfBad.status, 403);
  } finally {
    await new Promise(r => server.close(r));
    db.close();
  }
});
