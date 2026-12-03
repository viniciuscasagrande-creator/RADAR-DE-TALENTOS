import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../server/src/database/index.mjs';
import { createRadarServer } from '../server/src/app.mjs';

function rawRequest(port, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, agent: false, method, path, headers }, res => {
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

    // 4. Proteção CSRF bloqueia Origin de domínio terceiro, sslip.io legado e Sec-Fetch-Site cross-site com 403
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

    const csrfSslip = await rawRequest(port, {
      method: 'POST',
      path: '/api/radar/watchlist',
      headers: {
        ...extHost,
        Cookie: prodCookie,
        Origin: 'https://radar.34.70.140.94.sslip.io',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ talentId: 't-1', action: 'add' })
    });
    assert.equal(csrfSslip.status, 403);

    const csrfCrossSite = await rawRequest(port, {
      method: 'POST',
      path: '/api/radar/watchlist',
      headers: {
        ...extHost,
        Cookie: prodCookie,
        'Sec-Fetch-Site': 'cross-site',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ talentId: 't-1', action: 'add' })
    });
    assert.equal(csrfCrossSite.status, 403);
  } finally {
    await new Promise(r => server.close(r));
    db.close();
  }
});

test('Blindagem Nível 2: CSP/Permissions-Policy, cookie Secure em HTTPS, revogação de sessões em troca/reset, /api/auth/me sem leak e WS Origin/Admin', async () => {
  const db = openDatabase(':memory:');
  const server = createRadarServer({ database: db, eventsOnly: true, combinedDashboard: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  try {
    const extHttps = { Host: 'radardetalentos.net.br', 'X-Forwarded-Proto': 'https' };

    // 1. Cabeçalhos CSP e Permissions-Policy presentes mesmo sem HTTP Basic Auth
    const health = await rawRequest(port, { path: '/api/health', headers: extHttps });
    assert.equal(health.status, 200);
    assert.match(String(health.headers['content-security-policy'] || ''), /default-src 'self'/);
    assert.match(String(health.headers['content-security-policy'] || ''), /script-src 'self'/);
    assert.match(String(health.headers['permissions-policy'] || ''), /camera=\(\)/);

    // 2. Cria uma solicitação pendente e valida que /api/auth/me anônimo não vaza pendingSignupsCount
    const signup = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/register-request',
      headers: { ...extHttps, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Visitante Pendente',
        email: 'pendente@empresa.com.br',
        phone: '41999998888',
        company: 'Produtora XYZ'
      })
    });
    assert.equal(signup.status, 201);

    const meAnon = await rawRequest(port, { path: '/api/auth/me', headers: extHttps });
    assert.equal(meAnon.status, 200);
    assert.equal(meAnon.json?.pendingSignupsCount, 0);

    // 3. Cria usuário produtor e faz dois logins HTTPS (cookie deve trazer atributo Secure)
    const createProd = await rawRequest(port, {
      method: 'POST',
      path: '/api/users',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'produtor.sec2',
        displayName: 'Produtor Sec2',
        email: 'sec2@teste.com',
        role: 'producer',
        password: 'Prod@2026!Secure',
        mustChangePassword: false
      })
    });
    assert.equal(createProd.status, 201);
    const prodUserId = createProd.json.user.id;

    const login1 = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { ...extHttps, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'produtor.sec2', password: 'Prod@2026!Secure' })
    });
    assert.equal(login1.status, 200);
    const rawSetCookie1 = String(login1.headers['set-cookie']?.[0] || '');
    assert.match(rawSetCookie1, /;\s*HttpOnly/i);
    assert.match(rawSetCookie1, /;\s*Secure/i);
    assert.match(rawSetCookie1, /;\s*SameSite=Lax/i);
    const cookie1 = rawSetCookie1.split(';')[0];

    const login2 = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { ...extHttps, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'produtor.sec2', password: 'Prod@2026!Secure' })
    });
    assert.equal(login2.status, 200);
    const cookie2 = String(login2.headers['set-cookie']?.[0] || '').split(';')[0];

    // Não-admin também não enxerga pendingSignupsCount em /api/auth/me
    const meProd = await rawRequest(port, { path: '/api/auth/me', headers: { ...extHttps, Cookie: cookie1 } });
    assert.equal(meProd.json?.pendingSignupsCount, 0);

    // 4. Troca voluntária de senha exige currentPassword e revoga outras sessões (cookie2 cai, cookie1 permanece)
    const chNoCurr = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/change-password',
      headers: { ...extHttps, Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword: 'Nova@2026!Forte', confirmPassword: 'Nova@2026!Forte' })
    });
    assert.equal(chNoCurr.status, 403);

    const chOk = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/change-password',
      headers: { ...extHttps, Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: 'Prod@2026!Secure',
        newPassword: 'Nova@2026!Forte',
        confirmPassword: 'Nova@2026!Forte'
      })
    });
    assert.equal(chOk.status, 200);

    const checkCookie2AfterChange = await rawRequest(port, {
      path: '/api/radar/cross-summary?days=30',
      headers: { ...extHttps, Cookie: cookie2 }
    });
    assert.equal(checkCookie2AfterChange.status, 401);

    const checkCookie1AfterChange = await rawRequest(port, {
      path: '/api/radar/cross-summary?days=30',
      headers: { ...extHttps, Cookie: cookie1 }
    });
    assert.equal(checkCookie1AfterChange.status, 200);

    // 5. Reset de senha pelo Admin revoga todas as sessões ativas do usuário imediatamente
    const resetRes = await rawRequest(port, {
      method: 'POST',
      path: '/api/users/reset-password',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: prodUserId, newPassword: 'TempReset@99' })
    });
    assert.equal(resetRes.status, 200);

    const checkCookie1AfterReset = await rawRequest(port, {
      path: '/api/radar/cross-summary?days=30',
      headers: { ...extHttps, Cookie: cookie1 }
    });
    assert.equal(checkCookie1AfterReset.status, 401);

    // 6. WebSocket externo rejeita Origin de terceiro (403) e impede PUBLISH_EDGE_EVENT de não-admin
    const login3 = await rawRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { ...extHttps, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'produtor.sec2', password: 'TempReset@99' })
    });
    assert.equal(login3.status, 200);
    const cookie3 = String(login3.headers['set-cookie']?.[0] || '').split(';')[0];

    const wsBadOriginStatus = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout aguardando 403 no WS Origin inválido')), 4000);
      const req = http.request({
        host: '127.0.0.1',
        port,
        agent: false,
        path: '/ws',
        headers: {
          Host: 'radardetalentos.net.br',
          Origin: 'https://evil-site.example.com',
          Cookie: cookie3,
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ=='
        }
      });
      req.on('response', res => {
        clearTimeout(timer);
        res.resume();
        req.destroy();
        resolve(res.statusCode);
      });
      req.on('upgrade', (_res, sock) => {
        clearTimeout(timer);
        sock.destroy();
        resolve(101);
      });
      req.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
      req.end();
    });
    assert.equal(wsBadOriginStatus, 403);

    // WebSocket autenticado como produtor (não-admin) recebe ERROR ao tentar PUBLISH_EDGE_EVENT
    const wsErrorPayload = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout aguardando resposta ERROR do WebSocket')), 5000);
      const req = http.request({
        host: '127.0.0.1',
        port,
        agent: false,
        path: '/ws',
        headers: {
          Host: 'radardetalentos.net.br',
          Origin: 'https://radardetalentos.net.br',
          Cookie: cookie3,
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ=='
        }
      });
      req.on('response', res => {
        clearTimeout(timer);
        reject(new Error(`Esperava 101 Upgrade no WS, recebeu HTTP ${res.statusCode}`));
      });
      req.on('upgrade', (_res, socket, head) => {
        let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
        const sendMaskedText = txt => {
          const payload = Buffer.from(txt, 'utf8');
          const mask = Buffer.from([1, 2, 3, 4]);
          const hdr = Buffer.alloc(2);
          hdr[0] = 0x81;
          hdr[1] = 0x80 | payload.length;
          const masked = Buffer.alloc(payload.length);
          for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
          socket.write(Buffer.concat([hdr, mask, masked]));
        };
        const checkBuf = () => {
          const str = buf.toString('utf8');
          if (str.includes('"type":"ERROR"') && str.includes('Administrador')) {
            clearTimeout(timer);
            try {
              socket.write(Buffer.from([0x88, 0x80, 1, 2, 3, 4]));
            } catch {}
            socket.end();
            socket.destroy();
            resolve(str);
          }
        };
        socket.on('data', chunk => {
          buf = Buffer.concat([buf, chunk]);
          checkBuf();
        });
        checkBuf();
        setTimeout(() => {
          sendMaskedText(JSON.stringify({ type: 'PUBLISH_EDGE_EVENT', topic: 'hacked', payload: {} }));
        }, 40);
      });
      req.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
      req.end();
    });
    assert.match(wsErrorPayload, /restrita ao perfil Administrador/i);
  } finally {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    db.close();
  }
});
