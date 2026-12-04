import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../server/src/database/index.mjs';
import { applyProfileCorrections, fabricatedSpotifyUrl, isFabricatedSpotifyUrl } from '../server/src/profile-corrections.mjs';

test('reconhece ID de Spotify inventado mesmo atribuído a outro artista, sem confundir IDs reais', () => {
  assert.equal(isFabricatedSpotifyUrl(fabricatedSpotifyUrl('t-afonso-padilha')), true);
  assert.equal(isFabricatedSpotifyUrl('https://open.spotify.com/artist/tadrianavarejao0000000'), true);
  assert.equal(isFabricatedSpotifyUrl('https://open.spotify.com/artist/1X6ORK7IekgmyjV6IFPszP'), false);
  assert.equal(isFabricatedSpotifyUrl('https://open.spotify.com/artist/0A1oy7PC7fdzURgaLaWkL1'), false);
  const db = openDatabase(':memory:');
  try {
    db.prepare("INSERT INTO talents(id,name,entity_type) VALUES('t-jao','Jão','person')").run();
    db.prepare("INSERT INTO commercial_accounts(id,talent_id,network,url,identity_source) VALUES('t-jao-sp','t-jao','Spotify','https://open.spotify.com/artist/tadrianavarejao0000000','x')").run();
    assert.equal(applyProfileCorrections(db, null).fabricatedSpotify, 1);
    assert.equal(db.prepare("SELECT count(*) n FROM commercial_accounts").get().n, 0);
  } finally {
    db.close();
  }
});

function radarWithAfonso() {
  const db = openDatabase(':memory:');
  db.prepare("INSERT INTO talents(id,name,entity_type) VALUES('t-afonso-padilha','Afonso Padilha','person')").run();
  const acc = (id, net, url) => {
    db.prepare('INSERT INTO commercial_accounts(id,talent_id,network,url,identity_source) VALUES(?,?,?,?,?)').run(id, 't-afonso-padilha', net, url, 'x');
    if (['Instagram', 'YouTube', 'Spotify'].includes(net)) {
      db.prepare("INSERT INTO social_accounts(id,talent_id,network,url,external_id,identity_confirmed,identity_source,collection_state) VALUES(?,?,?,?,?,1,'x','collected')").run(id, 't-afonso-padilha', net, url, id);
    }
    db.prepare("INSERT INTO metric_current(account_id,talent_id,network,metric,value,observed_on,collected_at,source,status,status_detail) VALUES(?,?,?,'followers',114,'2026-12-01','2026-12-01T00:00:00Z','x','available','x')").run(id, 't-afonso-padilha', net);
    db.prepare("INSERT INTO commercial_snapshots(account_id,metric,observed_on,value,source,authorization_ref) VALUES(?,'followers','2026-12-01',114,'x','x')").run(id);
  };
  acc('t-afonso-padilha-in', 'Instagram', 'https://instagram.com/afonsopadilha');
  acc('t-afonso-padilha-yo', 'YouTube', 'https://youtube.com/@afonsopadilha');
  acc('yt-real', 'YouTube', 'https://youtube.com/channel/UCCqoc2as2nMEXoZPlwXei4g');
  acc('t-afonso-padilha-sp', 'Spotify', fabricatedSpotifyUrl('t-afonso-padilha'));
  db.prepare(
    "INSERT INTO media_metric_series(talent_id,network,metric,observed_on,value,source,source_type,evidence_url,collected_at,methodology) VALUES('t-afonso-padilha','Instagram','followers','2026-12-01',114,'x','observado','https://instagram.com/afonsopadilha','2026-12-01T00:00:00Z','x')"
  ).run();
  return db;
}

test('correção de perfil: troca link errado pelo oficial, apaga métricas da conta errada e remove Spotify inventado', () => {
  const db = radarWithAfonso();
  try {
    const res = applyProfileCorrections(db, null);
    assert.ok(res.radar > 0);
    assert.equal(res.fabricatedSpotify, 1);

    const ig = db.prepare("SELECT url FROM commercial_accounts WHERE id='t-afonso-padilha-in'").get();
    assert.equal(ig.url, 'https://instagram.com/oafonsopadilha');
    assert.equal(db.prepare("SELECT url FROM social_accounts WHERE id='t-afonso-padilha-in'").get().url, 'https://instagram.com/oafonsopadilha');
    const cur = db.prepare("SELECT value, status FROM metric_current WHERE account_id='t-afonso-padilha-in'").get();
    assert.equal(cur.value, null);
    assert.equal(cur.status, 'pending_source');
    assert.equal(db.prepare("SELECT count(*) n FROM commercial_snapshots WHERE account_id='t-afonso-padilha-in'").get().n, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM media_metric_series WHERE network='Instagram'").get().n, 0);

    // handle adivinhado do YouTube removido; canal oficial preservado
    assert.equal(db.prepare("SELECT count(*) n FROM commercial_accounts WHERE id='t-afonso-padilha-yo'").get().n, 0);
    assert.equal(db.prepare("SELECT value FROM metric_current WHERE account_id='yt-real'").get().value, 114);
    // Spotify inventado removido
    assert.equal(db.prepare("SELECT count(*) n FROM commercial_accounts WHERE network='Spotify'").get().n, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM social_accounts WHERE network='Spotify'").get().n, 0);

    // idempotente
    assert.deepEqual(applyProfileCorrections(db, null), { radar: 0, discovery: 0, fabricatedSpotify: 0 });
  } finally {
    db.close();
  }
});

test('correção de perfil também limpa a Prospecção (discovery.sqlite)', () => {
  const radar = openDatabase(':memory:');
  const disc = new DatabaseSync(':memory:');
  try {
    disc.exec(`
      CREATE TABLE candidates(id TEXT PRIMARY KEY, name TEXT, status TEXT, created_at TEXT, reviewed_at TEXT, reviewer TEXT, identity_evidence TEXT, radar_id TEXT);
      CREATE TABLE profiles(id TEXT PRIMARY KEY, candidate_id TEXT, network TEXT, url TEXT, source_id TEXT);
      CREATE TABLE observations(id TEXT PRIMARY KEY, profile_id TEXT, metric TEXT, value INTEGER, observed_at TEXT, source_id TEXT, evidence_url TEXT);
      INSERT INTO candidates(id,name,radar_id) VALUES('c1','Gustavo Mioto','t-gustavo-mioto'),('c2','Afonso Padilha','t-afonso-padilha');
      INSERT INTO profiles VALUES('p1','c1','Instagram','https://instagram.com/gustavopmioto','wikidata-cc0');
      INSERT INTO profiles VALUES('p2','c2','Spotify','${fabricatedSpotifyUrl('t-afonso-padilha')}','emerging-direct-discovery');
      INSERT INTO profiles VALUES('p3','c1','Spotify','https://open.spotify.com/artist/1X6ORK7IekgmyjV6IFPszP','x');
      INSERT INTO observations VALUES('o1','p1','followers',738,'2026-11-30','x','https://instagram.com/gustavopmioto');
      INSERT INTO observations VALUES('o2','p2','followers',1,'2026-11-30','x','x');
    `);
    applyProfileCorrections(radar, disc);
    assert.equal(disc.prepare("SELECT url FROM profiles WHERE id='p1'").get().url, 'https://instagram.com/gustavomioto');
    assert.equal(disc.prepare("SELECT count(*) n FROM observations").get().n, 0);
    assert.equal(disc.prepare("SELECT count(*) n FROM profiles WHERE id='p2'").get().n, 0);
    assert.equal(disc.prepare("SELECT count(*) n FROM profiles WHERE id='p3'").get().n, 1, 'Spotify real preservado');
  } finally {
    radar.close();
    disc.close();
  }
});
