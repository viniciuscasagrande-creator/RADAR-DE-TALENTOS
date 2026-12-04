// Correções manuais de perfis vinculados ao artista errado (conta vazia, homônimo ou link adivinhado).
// Aplicadas a cada boot nos dois bancos (radar.sqlite e discovery.sqlite) — idempotente.
// Para cada correção: o link errado é trocado pelo oficial (ou removido, quando url = null)
// e as métricas que vieram da conta errada são apagadas; a próxima coleta preenche o perfil certo.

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
  const wrong = wrongUrls.flatMap(urlVariants);
  const marks = wrong.map(() => '?').join(',');
  let changed = 0;

  // Métricas que vieram do perfil errado
  changed += Number(
    radarDb
      .prepare(`DELETE FROM media_metric_series WHERE talent_id = ? AND network = ? AND evidence_url IN (${marks})`)
      .run(talentId, network, ...wrong).changes
  );

  const target = url ? trimUrl(url) : null;
  const correctExists = target
    ? radarDb.prepare('SELECT id FROM commercial_accounts WHERE network = ? AND url = ?').get(network, target)
    : null;

  const commRows = radarDb
    .prepare(`SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = ? AND url IN (${marks})`)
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
    .prepare(`SELECT id FROM social_accounts WHERE talent_id = ? AND network = ? AND url IN (${marks})`)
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

function fixDiscovery(discoveryDb, { network, wrongUrls, url }) {
  const wrong = wrongUrls.flatMap(urlVariants);
  const marks = wrong.map(() => '?').join(',');
  const target = url ? trimUrl(url) : null;
  let changed = 0;
  const rows = discoveryDb.prepare(`SELECT id, candidate_id FROM profiles WHERE network = ? AND url IN (${marks})`).all(network, ...wrong);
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

/**
 * Aplica PROFILE_CORRECTIONS e remove links de Spotify fabricados. Idempotente; retorna quantos registros mudaram.
 */
export function applyProfileCorrections(radarDb, discoveryDb = null) {
  const discovery = discoveryDb
    ? inTransaction(discoveryDb, () => PROFILE_CORRECTIONS.reduce((n, c) => n + fixDiscovery(discoveryDb, c), 0))
    : 0;
  const radar = inTransaction(radarDb, () => {
    let n = 0;
    for (const c of PROFILE_CORRECTIONS) n += fixRadar(radarDb, c);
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
  return { radar, discovery, fabricatedSpotify: spotify };
}
