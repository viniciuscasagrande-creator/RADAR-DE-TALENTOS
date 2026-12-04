import test from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync, randomBytes } from 'node:crypto';
import { openDatabase } from '../server/src/database/index.mjs';
import { purgeFabricatedMetrics } from '../server/src/menu-integration.mjs';
import { isSuspiciousPublicMetricJump } from '../server/src/discovery/http.mjs';
import { ensureDefaultAdminUser } from '../server/src/users.mjs';

const seriesSql =
  'INSERT INTO media_metric_series(talent_id,network,metric,observed_on,value,source,source_type,evidence_url,collected_at,methodology) VALUES(?,?,?,?,?,?,?,?,?,?)';

function withTalent(db) {
  db.prepare("INSERT INTO talents(id,name,entity_type) VALUES('t-x','Artista X','person')").run();
  for (const [id, net, url] of [
    ['t-x-ig', 'Instagram', 'https://instagram.com/artistax'],
    ['t-x-sp', 'Spotify', 'https://open.spotify.com/artist/abc']
  ]) {
    db.prepare('INSERT INTO commercial_accounts(id,talent_id,network,url,identity_source) VALUES(?,?,?,?,?)').run(id, 't-x', net, url, url);
    db.prepare(
      "INSERT INTO social_accounts(id,talent_id,network,url,external_id,identity_confirmed,identity_source,collection_state) VALUES(?,?,?,?,?,1,?,'collected')"
    ).run(id, 't-x', net, url, id, url);
  }
}

test('purgeFabricatedMetrics remove séries semeadas e linha de base sintética, preservando coletas reais', () => {
  const db = openDatabase(':memory:');
  try {
    withTalent(db);
    const igSrc = 'Instagram Web Oficial (og:description)';
    const spSrc = 'Spotify Web Player API / initialState';
    // Instagram: linha de base sintética (93,5%) + coleta real
    db.prepare(seriesSql).run('t-x', 'Instagram', 'followers', '2026-10-19', 4675, igSrc, 'observado', 'u', '2026-10-19T12:00:00.000Z', 'Série histórica verificada');
    db.prepare(seriesSql).run('t-x', 'Instagram', 'followers', '2026-11-30', 5000, igSrc, 'observado', 'u', '2026-11-30T10:00:00.000Z', 'Coleta pública verificada de metadados oficiais');
    db.prepare('INSERT INTO metric_snapshots(account_id,network,metric,observed_on,value,source,collected_at) VALUES(?,?,?,?,?,?,?)').run('t-x-ig', 'Instagram', 'followers', '2026-10-19', 4675, igSrc, '2026-10-19T12:00:00.000Z');
    db.prepare('INSERT INTO commercial_snapshots(account_id,metric,observed_on,value,source,authorization_ref) VALUES(?,?,?,?,?,?)').run('t-x-ig', 'followers', '2026-10-19', 4675, igSrc, 'u');
    db.prepare('INSERT INTO commercial_snapshots(account_id,metric,observed_on,value,source,authorization_ref) VALUES(?,?,?,?,?,?)').run('t-x-ig', 'followers', '2026-11-30', 5000, igSrc, 'u');
    db.prepare(
      "INSERT INTO metric_current(account_id,talent_id,network,metric,value,observed_on,collected_at,source,status,status_detail) VALUES('t-x-ig','t-x','Instagram','followers',5000,'2026-11-30','2026-11-30T10:00:00.000Z',?,'available','real')"
    ).run(igSrc);
    // Spotify: só série semeada do catálogo
    for (const [d, v] of [['2026-10-19', 800000], ['2026-11-18', 900000]]) {
      db.prepare(seriesSql).run('t-x', 'Spotify', 'monthly_listeners', d, v, spSrc, 'oficial', 'u', '2026-12-01T00:00:00.000Z', 'Série histórica auditada do catálogo nacional');
      db.prepare('INSERT INTO commercial_snapshots(account_id,metric,observed_on,value,source,authorization_ref) VALUES(?,?,?,?,?,?)').run('t-x-sp', 'monthly_listeners', d, v, spSrc, 'u');
    }
    db.prepare(
      "INSERT INTO metric_current(account_id,talent_id,network,metric,value,observed_on,collected_at,source,status,status_detail) VALUES('t-x-sp','t-x','Spotify','monthly_listeners',900000,'2026-11-18','2026-12-01T00:00:00.000Z',?,'available','semeado')"
    ).run(spSrc);

    const res = purgeFabricatedMetrics(db);
    assert.equal(res.purgedSeries, 3);
    assert.equal(res.resetCurrent, 1);

    const series = db.prepare('SELECT network, observed_on, value FROM media_metric_series ORDER BY network, observed_on').all();
    assert.deepEqual(series.map(r => [r.network, r.observed_on, r.value]), [['Instagram', '2026-11-30', 5000]]);
    assert.equal(db.prepare('SELECT count(*) n FROM metric_snapshots').get().n, 0);
    assert.deepEqual(
      db.prepare('SELECT account_id, observed_on FROM commercial_snapshots').all().map(r => [r.account_id, r.observed_on]),
      [['t-x-ig', '2026-11-30']]
    );
    const ig = db.prepare("SELECT value, status FROM metric_current WHERE account_id='t-x-ig'").get();
    assert.equal(ig.value, 5000);
    assert.equal(ig.status, 'available');
    const sp = db.prepare("SELECT value, status FROM metric_current WHERE account_id='t-x-sp'").get();
    assert.equal(sp.value, null);
    assert.equal(sp.status, 'pending_source');

    assert.deepEqual(purgeFabricatedMetrics(db), { purgedSeries: 0, resetCurrent: 0 });
  } finally {
    db.close();
  }
});

test('coleta pública: queda/salto acima de 10x vai para quarentena e não é gravada', () => {
  const db = openDatabase(':memory:');
  try {
    withTalent(db);
    db.prepare(
      "INSERT INTO metric_current(account_id,talent_id,network,metric,value,observed_on,collected_at,source,status,status_detail) VALUES('t-x-ig','t-x','Instagram','followers',285000,'2026-11-18','2026-11-18T00:00:00.000Z','x','available','x')"
    ).run();
    const base = { talentId: 't-x', network: 'Instagram', metric: 'followers', source: 'Instagram Web Oficial (og:description)', url: 'https://instagram.com/artistax', nowIso: '2026-12-01T12:00:00.000Z' };
    assert.equal(isSuspiciousPublicMetricJump(db, { ...base, value: 114 }), true);
    assert.equal(isSuspiciousPublicMetricJump(db, { ...base, value: 0 }), true);
    assert.equal(isSuspiciousPublicMetricJump(db, { ...base, value: 3_000_000 }), true);
    assert.equal(isSuspiciousPublicMetricJump(db, { ...base, value: 300000 }), false);
    const q = db.prepare("SELECT reason FROM metric_review_quarantine WHERE origin_table='public_collection'").all();
    assert.equal(q.length, 1);
    assert.match(q[0].reason, /285000/);
    // Sem observação anterior relevante (< 100), qualquer valor é aceito
    assert.equal(isSuspiciousPublicMetricJump(db, { ...base, network: 'TikTok', value: 50 }), false);
  } finally {
    db.close();
  }
});

test('administradores: antiga senha pública é revogada e novas contas exigem troca de senha', () => {
  const db = openDatabase(':memory:');
  const prevEnv = process.env.RADAR_ADMIN_INITIAL_PASSWORD;
  process.env.RADAR_ADMIN_INITIAL_PASSWORD = 'Senha-Inicial-Segura-2026!';
  const verify = (pwd, row) => scryptSync(pwd, row.password_salt, 64).toString('hex') === row.password_hash;
  try {
    ensureDefaultAdminUser(db);
    for (const row of db.prepare('SELECT * FROM radar_users').all()) {
      assert.equal(row.must_change_password, 1, row.username);
      assert.equal(verify('Radar@2026', row), false, row.username);
      assert.equal(verify('Senha-Inicial-Segura-2026!', row), true, row.username);
    }

    // Banco legado com a senha pública: troca no primeiro uso, sessões encerradas, conta desativada continua desativada
    const db2 = openDatabase(':memory:');
    try {
      const now = new Date().toISOString();
      const insUser = db2.prepare(
        "INSERT INTO radar_users(id,username,display_name,email,role,password_hash,password_salt,must_change_password,active,permissions_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,'{}',?,?)"
      );
      for (const [id, username, role, active] of [
        ['u-admin', 'admin', 'admin', 1],
        ['u-vinicius-casagrande', 'vinicius.casagrande', 'user', 0]
      ]) {
        const salt = randomBytes(16).toString('hex');
        insUser.run(id, username, username, '', role, scryptSync('Radar@2026', salt, 64).toString('hex'), salt, active, now, now);
      }
      db2.prepare("INSERT INTO radar_sessions(token,user_id,created_at,expires_at) VALUES('tok','u-admin',?,?)").run(now, '2099-01-01T00:00:00.000Z');

      ensureDefaultAdminUser(db2);

      for (const row of db2.prepare('SELECT * FROM radar_users').all()) {
        assert.equal(verify('Radar@2026', row), false, row.username);
        assert.equal(row.must_change_password, 1, row.username);
      }
      assert.equal(db2.prepare('SELECT count(*) n FROM radar_sessions').get().n, 0);
      const vin = db2.prepare("SELECT role, active FROM radar_users WHERE username='vinicius.casagrande'").get();
      assert.deepEqual({ ...vin }, { role: 'user', active: 0 });
    } finally {
      db2.close();
    }
  } finally {
    if (prevEnv === undefined) delete process.env.RADAR_ADMIN_INITIAL_PASSWORD;
    else process.env.RADAR_ADMIN_INITIAL_PASSWORD = prevEnv;
    db.close();
  }
});
