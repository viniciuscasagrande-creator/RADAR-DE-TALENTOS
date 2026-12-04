// Correções manuais de perfis vinculados ao artista errado (conta vazia, homônimo ou link adivinhado).
// Aplicadas a cada boot nos dois bancos (radar.sqlite e discovery.sqlite) — idempotente.
// Para cada correção: o link errado é trocado pelo oficial (ou removido, quando url = null)
// e as métricas que vieram da conta errada são apagadas; a próxima coleta preenche o perfil certo.
import { readFileSync } from 'node:fs';

// Revisão completa de perfis (2026-12-04): cada link da produção foi aberto e conferido (existência, nome, conteúdo);
// substitutos e inclusões vêm de fontes oficiais (canal do artista no YouTube, Wikidata, MusicBrainz) com nome conferido.
export const REVIEW = JSON.parse(readFileSync(new URL('./data/profile-review-2026-12-04.json', import.meta.url), 'utf8'));

export const PROFILE_CORRECTIONS = [
  {
    talentId: 't-gustavo-mioto',
    network: 'Instagram',
    wrongUrls: ['https://instagram.com/gustavopmioto'],
    url: 'https://instagram.com/gustavomioto',
    // Wikidata (P2003) registra "gustavopmioto", uma conta vazia (0 posts); a oficial tem ~9 mi e 5,6 mil posts.
    evidence: 'https://www.instagram.com/gustavomioto/'
  },
  {
    talentId: 't-afonso-padilha',
    network: 'Instagram',
    wrongUrls: ['https://instagram.com/afonsopadilha'],
    url: 'https://instagram.com/oafonsopadilha',
    // Link oficial listado no canal de YouTube do artista (UCCqoc2as2nMEXoZPlwXei4g).
    evidence: 'https://www.youtube.com/channel/UCCqoc2as2nMEXoZPlwXei4g/about'
  },
  {
    talentId: 't-afonso-padilha',
    network: 'TikTok',
    wrongUrls: ['https://tiktok.com/@afonsopadilha'],
    url: 'https://tiktok.com/@oafonsopadilha',
    evidence: 'https://www.tiktok.com/@oafonsopadilha'
  },
  {
    talentId: 't-afonso-padilha',
    network: 'YouTube',
    // Handle adivinhado; o canal oficial (UCCqoc2as2nMEXoZPlwXei4g) já está vinculado pela Prospecção.
    wrongUrls: ['https://youtube.com/@afonsopadilha'],
    url: null,
    evidence: 'https://www.youtube.com/channel/UCCqoc2as2nMEXoZPlwXei4g'
  }
];

// Perfis oficiais confirmados manualmente para artistas do catálogo sem entrada em VERIFIED_MULTI_SOURCE_PROFILES.
// Substituem os links adivinhados a partir do apelido.
export const CONFIRMED_PROFILE_OVERRIDES = {
  't-afonso-padilha': {
    Instagram: 'https://instagram.com/oafonsopadilha',
    YouTube: 'https://youtube.com/channel/UCCqoc2as2nMEXoZPlwXei4g',
    TikTok: 'https://tiktok.com/@oafonsopadilha'
  }
};

// Formato do ID de Spotify que o catálogo inventava (id interno completado com zeros) — nunca existe no Spotify.
export function fabricatedSpotifyUrl(talentId) {
  return `https://open.spotify.com/artist/${String(talentId).replace(/[^a-zA-Z0-9]/g, '').padEnd(22, '0').slice(0, 22)}`;
}

// IDs reais do Spotify têm 22 caracteres base62 aleatórios (maiúsculas e minúsculas). Os inventados são o id
// interno em minúsculas ("t" + apelido) completado com zeros — e chegaram a ser atribuídos a outros artistas.
export function isFabricatedSpotifyUrl(url) {
  const id = /open\.spotify\.com\/artist\/([A-Za-z0-9]+)/.exec(String(url || ''))?.[1] || '';
  return id.length === 22 && /^t[a-z0-9]*?0{2,}$/.test(id);
}

const trimUrl = u => String(u || '').trim().replace(/\/+$/, '');
const urlVariants = u => {
  const base = trimUrl(u);
  const www = base.replace('://', '://www.');
  return [base, `${base}/`, www, `${www}/`];
};

function removeRadarAccount(radarDb, accountId) {
  radarDb.prepare('DELETE FROM commercial_snapshots WHERE account_id = ?').run(accountId);
  radarDb.prepare('DELETE FROM metric_current WHERE account_id = ?').run(accountId);
  radarDb.prepare('DELETE FROM commercial_accounts WHERE id = ?').run(accountId);
  radarDb.prepare('DELETE FROM social_accounts WHERE id = ?').run(accountId);
}

function fixRadar(radarDb, { talentId, network, wrongUrls, url }) {
  const wrong = [...new Set(wrongUrls.flatMap(urlVariants).map(u => u.toLowerCase()))]; // sem diferenciar maiúsculas
  const marks = wrong.map(() => '?').join(',');
  let changed = 0;

  // Métricas que vieram do perfil errado
  changed += Number(
    radarDb
      .prepare(`DELETE FROM media_metric_series WHERE talent_id = ? AND network = ? AND lower(evidence_url) IN (${marks})`)
      .run(talentId, network, ...wrong).changes
  );

  const target = url ? trimUrl(url) : null;
  const correctExists = target
    ? radarDb.prepare('SELECT id FROM commercial_accounts WHERE network = ? AND url = ?').get(network, target)
    : null;

  const commRows = radarDb
    .prepare(`SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = ? AND lower(url) IN (${marks})`)
    .all(talentId, network, ...wrong);
  for (const { id } of commRows) {
    if (!target || correctExists) {
      removeRadarAccount(radarDb, id);
    } else {
      radarDb.prepare('DELETE FROM commercial_snapshots WHERE account_id = ?').run(id);
      radarDb.prepare('UPDATE commercial_accounts SET url = ? WHERE id = ?').run(target, id);
      radarDb
        .prepare(
          `UPDATE metric_current SET value = NULL, observed_on = NULL,
                  status = CASE WHEN network = 'TikTok' THEN 'pending_auth' ELSE 'pending_source' END,
                  status_detail = 'Perfil corrigido · aguardando coleta do perfil oficial'
            WHERE account_id = ?`
        )
        .run(id);
    }
    changed++;
  }

  const socRows = radarDb
    .prepare(`SELECT id FROM social_accounts WHERE talent_id = ? AND network = ? AND lower(url) IN (${marks})`)
    .all(talentId, network, ...wrong);
  for (const { id } of socRows) {
    const stillCommercial = radarDb.prepare('SELECT 1 FROM commercial_accounts WHERE id = ?').get(id);
    if (!target || !stillCommercial) {
      radarDb.prepare('DELETE FROM social_accounts WHERE id = ?').run(id);
    } else {
      radarDb.prepare('DELETE FROM metric_snapshots WHERE account_id = ?').run(id);
      radarDb
        .prepare("UPDATE social_accounts SET url = ?, external_id = ?, collection_state = 'queued' WHERE id = ?")
        .run(target, target.split('/').filter(Boolean).at(-1).replace(/^@/, ''), id);
    }
    changed++;
  }
  return changed;
}

function fixDiscovery(discoveryDb, { talentId, network, wrongUrls, url, anyTalent = false }) {
  const wrong = [...new Set(wrongUrls.flatMap(urlVariants).map(u => u.toLowerCase()))]; // sem diferenciar maiúsculas
  const marks = wrong.map(() => '?').join(',');
  const target = url ? trimUrl(url) : null;
  let changed = 0;
  // Só no candidato ligado a ESTE artista: o mesmo link pode ser o oficial de outro artista
  // (ex.: o Instagram de Adriana Varejão estava no Jão — não pode sumir da própria Adriana).
  const rows = anyTalent
    ? discoveryDb.prepare(`SELECT id, candidate_id FROM profiles WHERE network = ? AND lower(url) IN (${marks})`).all(network, ...wrong)
    : discoveryDb
        .prepare(
          `SELECT p.id, p.candidate_id FROM profiles p JOIN candidates c ON c.id = p.candidate_id
            WHERE c.radar_id = ? AND p.network = ? AND lower(p.url) IN (${marks})`
        )
        .all(talentId, network, ...wrong);
  for (const row of rows) {
    discoveryDb.prepare('DELETE FROM observations WHERE profile_id = ?').run(row.id);
    const dup = target
      ? discoveryDb.prepare('SELECT 1 FROM profiles WHERE candidate_id = ? AND network = ? AND url = ?').get(row.candidate_id, network, target)
      : null;
    if (!target || dup) discoveryDb.prepare('DELETE FROM profiles WHERE id = ?').run(row.id);
    else discoveryDb.prepare('UPDATE profiles SET url = ? WHERE id = ?').run(target, row.id);
    changed++;
  }
  return changed;
}

function removeFabricatedSpotify(radarDb, discoveryDb) {
  let removed = 0;
  const rows = radarDb
    .prepare("SELECT id, talent_id, url FROM commercial_accounts WHERE network = 'Spotify' AND url LIKE 'https://open.spotify.com/artist/t%'")
    .all();
  const fakeUrls = [];
  for (const r of rows) {
    if (!isFabricatedSpotifyUrl(r.url)) continue;
    radarDb
      .prepare("DELETE FROM media_metric_series WHERE talent_id = ? AND network = 'Spotify' AND evidence_url IN (?, ?)")
      .run(r.talent_id, r.url, `${r.url}/`);
    removeRadarAccount(radarDb, r.id);
    fakeUrls.push(r.url);
    removed++;
  }
  for (const s of radarDb
    .prepare("SELECT id, talent_id, url FROM social_accounts WHERE network = 'Spotify' AND url LIKE 'https://open.spotify.com/artist/t%'")
    .all()) {
    if (isFabricatedSpotifyUrl(s.url)) {
      radarDb.prepare('DELETE FROM social_accounts WHERE id = ?').run(s.id);
      fakeUrls.push(s.url);
    }
  }
  if (discoveryDb) {
    for (const u of new Set(fakeUrls)) {
      for (const p of discoveryDb.prepare("SELECT id FROM profiles WHERE network = 'Spotify' AND url IN (?, ?)").all(u, `${u}/`)) {
        discoveryDb.prepare('DELETE FROM observations WHERE profile_id = ?').run(p.id);
        discoveryDb.prepare('DELETE FROM profiles WHERE id = ?').run(p.id);
      }
    }
  }
  return removed;
}

// Identidade do perfil a partir de uma URL (perfil ou evidência de API). null = não dá para afirmar (mantém o dado).
export function profileIdentity(network, url) {
  const u = String(url || '');
  let m;
  if (network === 'Instagram' && (m = /instagram\.com\/([A-Za-z0-9_.]+)/i.exec(u))) return 'ig:' + m[1].toLowerCase();
  if (network === 'TikTok' && (m = /tiktok\.com\/@?([A-Za-z0-9_.]+)/i.exec(u))) return 'tt:' + m[1].toLowerCase();
  if (network === 'YouTube') {
    if ((m = /youtube\.com\/channel\/(UC[\w-]{22})/i.exec(u))) return 'ytc:' + m[1];
    if ((m = /youtube\.com\/@([\w.-]+)/i.exec(u))) return 'yth:' + m[1].toLowerCase();
    return null;
  }
  if (network === 'Spotify' && (m = /spotify\.com\/(?:intl-[a-z]+\/)?artist\/([A-Za-z0-9]{22})/i.exec(u))) return 'sp:' + m[1];
  if (network === 'Deezer' && (m = /deezer\.com\/(?:[a-z]{2}\/)?artist\/(\d+)/i.exec(u))) return 'dz:' + m[1];
  return null;
}

/**
 * Remove métricas cuja origem (evidence_url) é um perfil diferente dos vinculados hoje ao artista naquela rede
 * — sobras de quando o link apontava para outra conta. Snapshots e valor atual correspondentes também saem;
 * o valor atual volta para a última coleta válida ou para "Aguardando dados verificados".
 */
function purgeMetricsFromUnlinkedProfiles(radarDb) {
  // O link oficial é o de commercial_accounts; a conta social de mesmo id segue esse link
  // (a redistribuição da Prospecção podia deixar a conta social apontando para um perfil antigo/errado).
  for (const s of radarDb
    .prepare(
      `SELECT s.id, c.url FROM social_accounts s JOIN commercial_accounts c ON c.id = s.id AND c.network = s.network
        WHERE lower(rtrim(s.url, '/')) <> lower(rtrim(c.url, '/'))`
    )
    .all()) {
    radarDb.prepare("UPDATE social_accounts SET url = ?, external_id = ?, collection_state = 'queued' WHERE id = ?").run(
      s.url,
      String(s.url).replace(/\/+$/, '').split('/').at(-1).replace(/^@/, ''),
      s.id
    );
  }
  // Valor atual sem nenhuma conta por trás (conta removida/link corrigido) nunca é um dado válido
  const orphanCurrent = Number(
    radarDb
      .prepare('DELETE FROM metric_current WHERE account_id NOT IN (SELECT id FROM commercial_accounts UNION SELECT id FROM social_accounts)')
      .run().changes
  );
  const linked = new Map();
  for (const r of radarDb.prepare('SELECT talent_id, network, url FROM commercial_accounts').all()) {
    const id = profileIdentity(r.network, r.url);
    if (!id) continue;
    const k = r.talent_id + '|' + r.network;
    if (!linked.has(k)) linked.set(k, new Set());
    linked.get(k).add(id);
  }
  const kindOf = id => id.slice(0, id.indexOf(':'));
  const isOrphan = (talentId, network, evidence) => {
    const id = profileIdentity(network, evidence);
    if (!id) return false;
    const set = linked.get(talentId + '|' + network);
    if (!set) return true; // nenhum perfil vinculado nessa rede: dado de perfil não vinculado
    if (set.has(id)) return false;
    // YouTube: @handle x channel/ID não são comparáveis sem consulta — só conclui com o mesmo tipo de identificador
    if (network === 'YouTube' && ![...set].some(s => kindOf(s) === kindOf(id))) return false;
    return true;
  };
  const orphans = radarDb
    .prepare("SELECT rowid, talent_id, network, metric, observed_on, value, source, evidence_url FROM media_metric_series WHERE network IN ('Instagram','TikTok','YouTube','Spotify','Deezer') AND evidence_url IS NOT NULL")
    .all()
    .filter(r => isOrphan(r.talent_id, r.network, r.evidence_url));
  const delSeries = radarDb.prepare('DELETE FROM media_metric_series WHERE rowid = ?');
  const delComm = radarDb.prepare(
    `DELETE FROM commercial_snapshots WHERE metric = ? AND observed_on = ? AND value = ? AND account_id IN
       (SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = ?)`
  );
  const delSnap = radarDb.prepare(
    `DELETE FROM metric_snapshots WHERE network = ? AND metric = ? AND observed_on = ? AND value = ? AND account_id IN
       (SELECT id FROM social_accounts WHERE talent_id = ? AND network = ?)`
  );
  const touched = new Set();
  for (const o of orphans) {
    delSeries.run(o.rowid);
    // só apaga snapshot se nenhuma série válida restante tiver o mesmo valor/data
    const stillValid = radarDb
      .prepare('SELECT 1 FROM media_metric_series WHERE talent_id = ? AND network = ? AND metric = ? AND observed_on = ? AND value = ? LIMIT 1')
      .get(o.talent_id, o.network, o.metric, o.observed_on, o.value);
    if (!stillValid) {
      delComm.run(o.metric, o.observed_on, o.value, o.talent_id, o.network);
      delSnap.run(o.network, o.metric, o.observed_on, o.value, o.talent_id, o.network);
    }
    touched.add(o.talent_id + '|' + o.network + '|' + o.metric);
  }
  // Valor atual: SEMPRE precisa de uma coleta válida igual (mesma data e valor) na série histórica;
  // senão volta para a última coleta válida ou fica aguardando. (Vale também para valores regravados depois
  // por caches de coleta de perfis que já foram desvinculados.)
  const latest = radarDb.prepare(
    'SELECT value, observed_on, source, collected_at FROM media_metric_series WHERE talent_id = ? AND network = ? AND metric = ? ORDER BY observed_on DESC, collected_at DESC LIMIT 1'
  );
  let unbacked = 0;
  {
    for (const cur of radarDb
      .prepare(
        "SELECT account_id, talent_id, network, metric, value, observed_on FROM metric_current WHERE value IS NOT NULL AND network IN ('Instagram','TikTok','YouTube','Spotify','Deezer')"
      )
      .all()) {
      const { talent_id: talentId, network, metric } = cur;
      const backed = radarDb
        .prepare('SELECT 1 FROM media_metric_series WHERE talent_id = ? AND network = ? AND metric = ? AND observed_on = ? AND value = ? LIMIT 1')
        .get(talentId, network, metric, cur.observed_on, cur.value);
      if (backed) continue;
      unbacked++;
      const real = latest.get(talentId, network, metric);
      if (real)
        radarDb
          .prepare("UPDATE metric_current SET value = ?, observed_on = ?, source = ?, collected_at = ?, status = 'available', status_detail = ? WHERE account_id = ? AND metric = ?")
          .run(real.value, real.observed_on, real.source, real.collected_at, `${real.source}`, cur.account_id, metric);
      else
        radarDb
          .prepare(
            `UPDATE metric_current SET value = NULL, observed_on = NULL,
                    status = CASE WHEN network = 'TikTok' THEN 'pending_auth' ELSE 'pending_source' END,
                    status_detail = 'Aguardando dados verificados do perfil oficial'
              WHERE account_id = ? AND metric = ?`
          )
          .run(cur.account_id, metric);
    }
  }
  return orphans.length + orphanCurrent + unbacked;
}

function inTransaction(db, fn) {
  if (!db) return 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

const SUFFIX = { Instagram: 'ig', YouTube: 'yt', Spotify: 'sp', TikTok: 'tt', Deezer: 'dz' };

// Inclui perfis oficiais verificados que faltavam. Não mexe em link já existente (de qualquer artista).
function addRadarProfile(radarDb, { talentId, network, url, evidence }) {
  const target = trimUrl(url);
  if (!radarDb.prepare('SELECT 1 FROM talents WHERE id = ?').get(talentId)) return 0;
  if (radarDb.prepare('SELECT 1 FROM commercial_accounts WHERE network = ? AND url IN (?, ?)').get(network, target, `${target}/`)) return 0;
  let id = `${talentId}-${SUFFIX[network] || network.toLowerCase().slice(0, 2)}`;
  for (let i = 2; radarDb.prepare('SELECT 1 FROM commercial_accounts WHERE id = ? UNION SELECT 1 FROM social_accounts WHERE id = ?').get(id, id); i++) {
    id = `${talentId}-${SUFFIX[network] || 'x'}-v${i}`;
  }
  const source = evidence ? `Revisão de perfis 2026-12-04 · ${evidence}` : 'Revisão de perfis 2026-12-04';
  radarDb.prepare('INSERT INTO commercial_accounts(id,talent_id,network,url,identity_source) VALUES(?,?,?,?,?)').run(id, talentId, network, target, source);
  if (['Instagram', 'YouTube', 'Spotify'].includes(network)) {
    const externalId = target.split('/').filter(Boolean).at(-1).replace(/^@/, '');
    radarDb
      .prepare(
        "INSERT OR IGNORE INTO social_accounts(id,talent_id,network,url,external_id,identity_confirmed,identity_source,collection_state) VALUES(?,?,?,?,?,1,?,'queued')"
      )
      .run(id, talentId, network, target, externalId, source);
  }
  return 1;
}

/**
 * Aplica PROFILE_CORRECTIONS + revisão de perfis (remoções, substituições, inclusões) e remove links de Spotify
 * fabricados. Idempotente; retorna quantos registros mudaram.
 */
export function applyProfileCorrections(radarDb, discoveryDb = null) {
  // Correções "anyTalent" (link inexistente/vazio) valem para qualquer artista que tenha o link
  const expand = db =>
    [...PROFILE_CORRECTIONS, ...REVIEW.corrections].flatMap(c => {
      if (!c.anyTalent) return [c];
      const urls = c.wrongUrls.flatMap(urlVariants).map(u => u.toLowerCase());
      const owners = db
        .prepare(`SELECT DISTINCT talent_id FROM commercial_accounts WHERE network = ? AND lower(url) IN (${urls.map(() => '?').join(',')})
                  UNION SELECT DISTINCT talent_id FROM social_accounts WHERE network = ? AND lower(url) IN (${urls.map(() => '?').join(',')})`)
        .all(c.network, ...urls, c.network, ...urls)
        .map(r => r.talent_id);
      return [...new Set([c.talentId, ...owners])].map(talentId => ({ ...c, talentId }));
    });
  const all = expand(radarDb);
  const discovery = discoveryDb
    ? inTransaction(discoveryDb, () => all.reduce((n, c) => n + fixDiscovery(discoveryDb, c), 0))
    : 0;
  const radar = inTransaction(radarDb, () => {
    let n = 0;
    for (const c of all) n += fixRadar(radarDb, c);
    for (const a of REVIEW.additions) n += addRadarProfile(radarDb, a);
    return n;
  });
  const spotify = inTransaction(radarDb, () => removeFabricatedSpotify(radarDb, null));
  if (discoveryDb) {
    // Perfis de Spotify fabricados copiados para a Prospecção (mesmo formato de URL)
    inTransaction(discoveryDb, () => {
      for (const p of discoveryDb
        .prepare("SELECT id, url FROM profiles WHERE network = 'Spotify' AND url LIKE 'https://open.spotify.com/artist/t%'")
        .all()) {
        if (!isFabricatedSpotifyUrl(p.url)) continue;
        discoveryDb.prepare('DELETE FROM observations WHERE profile_id = ?').run(p.id);
        discoveryDb.prepare('DELETE FROM profiles WHERE id = ?').run(p.id);
      }
    });
  }
  const orphanMetrics = inTransaction(radarDb, () => purgeMetricsFromUnlinkedProfiles(radarDb));
  return { radar, discovery, fabricatedSpotify: spotify, orphanMetrics };
}
