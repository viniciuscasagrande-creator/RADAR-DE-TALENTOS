import { createHash } from 'node:crypto';
import { addOpenProfile, confirmOpenProfile, openConfirmed, recordOpenMetric, openCurrent, purgeOpen } from './open-social.mjs';
import { suggestRadarId, purgeBulkSuggestions, prospectYoutubeBulk } from './youtube-bulk.mjs';
import { addYoutubeProfile, confirmYoutube, confirmedYoutube, collectYoutube, youtubeCurrent, searchYoutube, purgeYoutube } from './youtube-current.mjs';
import { globalSearch, saveWikidata, saveMusicBrainz, FREE_MOTOR_CAPABILITIES, searchDeezerSimpleApi, checkDeezerQuota, DEEZER_API_SPEC } from './global-search.mjs';
import { openDiscovery, listCandidates, detail, review, discover, publish, publishIdentityOnly, recordAuthorizedObservation, enrich } from './engine.mjs';
import { importNationalCsv, importRegionalCsv } from './csv-import.mjs';
import { syncAllMenusData, distributeVerifiedDiscoveryToRadar, importOfficialAgenda, EXECUTION_PLAN_8_STEPS, formatCompactPtBr } from '../menu-integration.mjs';
import { upsertMetricCurrent, recordAccountCollectionStatus } from '../registry.mjs';
import {
  fetchInstagramBusinessDiscovery,
  getInstagramOAuthPublicStatus,
  canConsumeInstagramBackgroundQuota
} from '../instagram-oauth.mjs';
import { getIncubatedIdsAndNames } from '../incubator.mjs';
import { authenticate } from '../security.mjs';
import { importCommercial } from '../commercial.mjs';

const hash = s => createHash('sha256').update(s).digest('hex');

const send = (res, status, data) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
};

async function body(req, maxBytes = 65536) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw Error('JSON obrigatório');
  let n = 0;
  const parts = [];
  for await (const chunk of req) {
    n += chunk.length;
    if (n > maxBytes) throw Error('Limite de requisição');
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

async function autoCollectSpotifyForCandidate(radar, targetRadarId, profiles, evidenceFallback, fetcher = fetch) {
  if (!radar || !targetRadarId) return 0;
  const spProfiles = (profiles || []).filter(p => p.network === 'Spotify');
  if (!spProfiles.length) return 0;
  const spSource = 'Spotify Web Player API / initialState';
  const nowIso = new Date().toISOString();
  const dayStr = nowIso.slice(0, 10);
  let collected = 0;

  radar.prepare("INSERT OR IGNORE INTO network_metrics(network,metric) VALUES('Spotify','followers')").run();
  radar.prepare("INSERT OR IGNORE INTO network_metrics(network,metric) VALUES('Spotify','monthly_listeners')").run();

  for (const p of spProfiles) {
    const m = /\/artist\/([A-Za-z0-9]{22})$/.exec(p.url);
    if (!m) continue;
    const spId = m[1];
    const spUrl = `https://open.spotify.com/artist/${spId}`;
    const evUrl = `https://open.spotify.com/embed/artist/${spId}`;
    try {
      const res = await fetcher(spUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(10000)
      });
      if (!res?.ok) continue;
      const html = await res.text();
      const mState = /<script id="initialState"[^>]*>([\s\S]*?)<\/script>/i.exec(html);
      if (!mState) continue;
      const parsed = JSON.parse(Buffer.from(mState[1].trim(), 'base64').toString('utf8'));
      const ent = parsed?.entities?.items?.[`spotify:artist:${spId}`];
      if (!ent?.stats) continue;

      const commAcc = radar.prepare("SELECT id FROM commercial_accounts WHERE talent_id=? AND network='Spotify'").get(targetRadarId);
      const socAcc = radar.prepare("SELECT id FROM social_accounts WHERE talent_id=? AND network='Spotify'").get(targetRadarId);
      const accId = commAcc?.id || socAcc?.id || `${targetRadarId}-sp`;
      const idSrc = evidenceFallback || spUrl;

      radar.prepare(
        'INSERT INTO social_accounts(id,talent_id,network,url,external_id,identity_confirmed,identity_source,collection_state) VALUES(?,?,?,?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url, external_id=excluded.external_id, identity_confirmed=1, identity_source=excluded.identity_source'
      ).run(accId, targetRadarId, 'Spotify', spUrl, spId, idSrc, 'collected');
      if (commAcc) {
        radar.prepare('UPDATE commercial_accounts SET url=?, identity_source=? WHERE id=?').run(spUrl, idSrc, accId);
      } else {
        radar.prepare('INSERT INTO commercial_accounts(id,talent_id,network,url,identity_source) VALUES(?,?,?,?,?)').run(accId, targetRadarId, 'Spotify', spUrl, idSrc);
      }

      for (const [metric, val] of [
        ['monthly_listeners', ent.stats.monthlyListeners],
        ['followers', ent.stats.followers]
      ]) {
        if (!Number.isSafeInteger(val) || val < 0) continue;
        radar.prepare(
          'INSERT INTO commercial_snapshots(account_id,metric,observed_on,value,source,authorization_ref) VALUES(?,?,?,?,?,?) ON CONFLICT(account_id,metric,observed_on) DO UPDATE SET value=excluded.value,source=excluded.source,authorization_ref=excluded.authorization_ref'
        ).run(accId, metric, dayStr, val, spSource, evUrl);
        radar.prepare(
          'INSERT INTO metric_snapshots(account_id,network,metric,observed_on,value,source,collected_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(account_id,metric,observed_on) DO UPDATE SET value=excluded.value,source=excluded.source,collected_at=excluded.collected_at'
        ).run(accId, 'Spotify', metric, dayStr, val, spSource, nowIso);
        radar.prepare(
          'INSERT INTO media_metric_series(talent_id,network,metric,observed_on,value,source,source_type,evidence_url,collected_at,methodology) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(talent_id,network,metric,observed_on,source) DO UPDATE SET value=excluded.value,source_type=excluded.source_type,evidence_url=excluded.evidence_url,collected_at=excluded.collected_at,methodology=excluded.methodology'
        ).run(targetRadarId, 'Spotify', metric, dayStr, val, spSource, 'oficial', evUrl, nowIso, 'Spotify Web Player initialState JSON oficial');
        upsertMetricCurrent(radar, {
          account_id: accId,
          talent_id: targetRadarId,
          network: 'Spotify',
          metric,
          value: val,
          observed_on: dayStr,
          collected_at: nowIso,
          source: spSource,
          status: 'available',
          status_detail: `${spSource} (${formatCompactPtBr(val)})`
        });
      }

      const discog = ent.discography || {};
      const topTracks = (discog.topTracks?.items || []).slice(0, 5).map(item => ({
        title: item.track?.name || 'Faixa',
        streams: Number.isSafeInteger(Number(item.track?.playcount)) ? Number(item.track.playcount) : null
      }));
      radar.prepare(
        'INSERT INTO spotify_repertoire(talent_id,albums_count,singles_count,latest_release_title,latest_release_date,top_tracks_json,source,source_type,evidence_url,observed_on,collected_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(talent_id) DO UPDATE SET albums_count=excluded.albums_count,singles_count=excluded.singles_count,latest_release_title=excluded.latest_release_title,latest_release_date=excluded.latest_release_date,top_tracks_json=excluded.top_tracks_json,source=excluded.source,source_type=excluded.source_type,evidence_url=excluded.evidence_url,observed_on=excluded.observed_on,collected_at=excluded.collected_at'
      ).run(
        targetRadarId,
        discog.popularReleasesAlbums?.items?.length ?? null,
        null,
        discog.latest?.name || null,
        discog.latest?.date?.year ? String(discog.latest.date.year) : null,
        JSON.stringify(topTracks),
        spSource,
        'oficial',
        evUrl,
        dayStr,
        nowIso
      );
      recordAccountCollectionStatus(radar, accId, 'succeeded', null, nowIso);
      collected++;
    } catch {}
  }
  return collected;
}

function slugifyTalentId(name) {
  const slug = String(name || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' e ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return 't-' + (slug || 'novo-talento');
}

function formatArtistDisplayName(rawName) {
  const trimmed = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return trimmed;
  // Se o nome foi digitado todo em minúsculas (ex.: "clube dos canalhas"), formata em Title Case português
  if (trimmed === trimmed.toLowerCase()) {
    const lowerWords = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'com']);
    return trimmed
      .split(' ')
      .map((w, idx) => {
        if (idx > 0 && lowerWords.has(w)) return w;
        return w.charAt(0).toUpperCase() + w.slice(1);
      })
      .join(' ');
  }
  return trimmed;
}

export function parsePublicMetricNumber(numStr, unitStr = '') {
  if (!numStr) return null;
  const cleanNum = String(numStr).trim();
  const unit = String(unitStr || '').trim().toLowerCase();
  if (unit) {
    let mult = 1;
    if (/^(mil|k)$/.test(unit)) mult = 1_000;
    else if (/^(mi|milh[õo]es|milh[ãa]o|m)$/.test(unit)) mult = 1_000_000;
    else if (/^(bi|bilh[õo]es|bilh[ãa]o|b)$/.test(unit)) mult = 1_000_000_000;
    const normalizedFloat = cleanNum.replace(/\./g, '.').replace(/,/g, '.');
    const val = Number(normalizedFloat);
    if (!Number.isFinite(val) || val < 0) return null;
    return Math.round(val * mult);
  }
  const digitsOnly = cleanNum.replace(/[.,\s\u00a0]/g, '');
  if (!/^\d+$/.test(digitsOnly)) return null;
  const val = Number(digitsOnly);
  return Number.isSafeInteger(val) && val >= 0 ? val : null;
}

function inferAndAttachCategory(radar, talentId, description = '', sourceHint = '', overwriteDefault = false) {
  if (!radar || !talentId) return;
  try {
    const existingCats = radar
      .prepare('SELECT tc.category_id, c.name FROM talent_categories tc JOIN categories c ON c.id = tc.category_id WHERE tc.talent_id = ?')
      .all(talentId);
    if (existingCats.length && !overwriteDefault) return;
    const text = `${description || ''} ${sourceHint || ''}`.toLowerCase();
    let catName = 'Cantores';
    if (/humor|com[ée]dia|comediant|comedian|stand-up|standup|piada|espet[áa]culo irreverente/.test(text)) catName = 'Humoristas';
    else if (/palestrant|speaker|escritor|filósofo|filosofo|historiador|economista|mentor|pastor|padre|monja|psiquiatra/.test(text)) catName = 'Palestrantes';
    else if (/chef|cozinheir|gastronomia|culinária|culinaria/.test(text)) catName = 'Gastronomia';
    else if (/infantil|criança|crianca|children|palhaço|palhaco/.test(text)) catName = 'Infantil e família';
    else if (/cantor|cantora|dupla|banda|grupo musical|pagode|sertanej|forró|forro|axé|axe|funk|trap|rapper|dj|produtor musical|mpb|rock|gospel|samba|arrocha|piseiro/.test(text)) catName = 'Cantores';
    else if (/influenciador|influencer|youtuber|streamer|criador|tiktoker|apresentador|podcast/.test(text)) catName = 'Influenciadores';
    else if (/peça de teatro|peca de teatro|peças de teatro|teatro musical|dramaturg|espetáculo teatral|companhia de teatro/.test(text)) catName = 'Peças de teatro e musicais';
    else if (/ator|atriz|actor|actress|artista plástico|muralista|pintor|escultor/.test(text)) catName = 'Artistas';
    const catRow =
      radar.prepare('SELECT id FROM categories WHERE lower(name) = lower(?) LIMIT 1').get(catName) ||
      radar.prepare('SELECT id FROM categories ORDER BY id ASC LIMIT 1').get();
    if (catRow?.id != null) {
      if (overwriteDefault && existingCats.length === 1 && existingCats[0].name === 'Cantores' && catName !== 'Cantores') {
        radar.prepare('DELETE FROM talent_categories WHERE talent_id = ?').run(talentId);
      }
      radar.prepare('INSERT OR IGNORE INTO talent_categories(talent_id, category_id) VALUES (?, ?)').run(talentId, catRow.id);
    }
    const modRow = radar.prepare("SELECT id FROM modalities WHERE id = 'shows' OR lower(name) LIKE '%show%' LIMIT 1").get();
    if (modRow?.id) {
      radar.prepare('INSERT OR IGNORE INTO talent_modalities(talent_id, modality_id) VALUES (?, ?)').run(talentId, modRow.id);
    }
  } catch {}
}

// Conta pública que claramente não é o perfil oficial do artista (vazia, inexistente ou gerada automaticamente).
// Retorna o motivo, ou null quando a conta parece legítima. Não decide identidade sozinha — só barra o óbvio.
export function emptyPublicAccountReason(network, html) {
  const text = String(html || '');
  const og = /<meta\s+property="og:description"\s+content="([^"]*)"/i.exec(text)?.[1] || '';
  if (network === 'Instagram') {
    if (!og) return null; // página bloqueada/indisponível: não dá para concluir nada
    const posts = /([0-9.,]+)\s*(?:mil|mi|k|m)?\s*(?:posts|publica[çc][õo]es)/i.exec(og)?.[1];
    if (posts !== undefined && Number(String(posts).replace(/[.,]/g, '')) === 0) return 'Conta do Instagram sem nenhuma publicação';
    return null;
  }
  if (network === 'TikTok') {
    if (og && !/Followers|seguidores/i.test(og)) return 'Conta do TikTok inexistente';
    if (/created by\s+user\d{5,}/i.test(og)) return 'Conta do TikTok com nome gerado automaticamente (user…)';
    const videos = /"videoCount":(\d+)/.exec(text)?.[1];
    const followers = Number(/"followerCount":(\d+)/.exec(text)?.[1] ?? NaN);
    if (videos === '0' && !(followers >= 10000)) return 'Conta do TikTok sem vídeos';
    if (/\b0\s*Likes\b/i.test(og) && !(followers >= 10000)) return 'Conta do TikTok sem curtidas';
    return null;
  }
  return null;
}

function quarantineEmptyPublicAccount(radar, { talentId, network, url, reason, nowIso }) {
  try {
    radar
      .prepare(
        `INSERT OR REPLACE INTO metric_review_quarantine(id,talent_id,account_id,network,metric,observed_on,value,source,evidence_ref,origin_table,reason,quarantined_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        `empty:${talentId}:${network}:${nowIso.slice(0, 10)}`,
        talentId,
        null,
        network,
        'followers',
        nowIso.slice(0, 10),
        null,
        'coleta pública',
        url || null,
        'public_collection',
        `${reason}. Perfil vinculado provavelmente não é o oficial — corrija o link do artista.`,
        nowIso
      );
  } catch {}
}

// Mesma regra de checkAnomaly (registry.mjs): a partir de 100, variação acima de 10x (para cima ou para baixo)
// não é gravada — normalmente indica perfil errado/vazio vinculado ao artista. Vai para quarentena de revisão.
const PUBLIC_METRIC_MAX_RATIO = 10;
export function isSuspiciousPublicMetricJump(radar, { talentId, network, metric, value, source, url, evidenceUrl, nowIso }) {
  let prev = null;
  try {
    prev = radar
      .prepare(
        "SELECT account_id, value FROM metric_current WHERE talent_id=? AND network=? AND metric=? AND value IS NOT NULL AND status='available' ORDER BY observed_on DESC LIMIT 1"
      )
      .get(talentId, network, metric);
  } catch {
    return false;
  }
  const prevValue = Number(prev?.value);
  if (!Number.isFinite(prevValue) || prevValue < 100) return false;
  if (value !== 0 && value <= prevValue * PUBLIC_METRIC_MAX_RATIO && value >= prevValue / PUBLIC_METRIC_MAX_RATIO) return false;
  try {
    const day = nowIso.slice(0, 10);
    radar
      .prepare(
        `INSERT OR REPLACE INTO metric_review_quarantine(id,talent_id,account_id,network,metric,observed_on,value,source,evidence_ref,origin_table,reason,quarantined_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        `jump:${talentId}:${network}:${metric}:${day}`,
        talentId,
        prev.account_id || null,
        network,
        metric,
        day,
        value,
        source || 'coleta pública',
        evidenceUrl || url || null,
        'public_collection',
        `Variação suspeita: ${prevValue} → ${value} (limite ${PUBLIC_METRIC_MAX_RATIO}x). Confira se o perfil vinculado é o oficial.`,
        nowIso
      );
  } catch {}
  return true;
}

function storeVerifiedPublicMetricInRadar(radar, { talentId, network, url, externalId, metric, value, source, evidenceUrl, nowIso }) {
  if (!radar || !talentId || !Number.isSafeInteger(value) || value < 0) return;
  const dayStr = nowIso.slice(0, 10);
  if (isSuspiciousPublicMetricJump(radar, { talentId, network, metric, value, source, url, evidenceUrl, nowIso })) return;
  const suffixMap = { YouTube: 'yt', Instagram: 'ig', TikTok: 'tt', Spotify: 'sp' };
  const suffix = suffixMap[network] || network.toLowerCase().slice(0, 2);
  radar.prepare('INSERT OR IGNORE INTO network_metrics(network,metric) VALUES(?,?)').run(network, metric);

  const isSocialAccountsSupported = ['Instagram', 'YouTube', 'Spotify'].includes(network);
  let commAcc = radar.prepare('SELECT id, url FROM commercial_accounts WHERE talent_id=? AND network=?').get(talentId, network);
  const socAcc = isSocialAccountsSupported
    ? radar.prepare('SELECT id FROM social_accounts WHERE talent_id=? AND network=?').get(talentId, network)
    : null;
  let accId = commAcc?.id || socAcc?.id || `${talentId}-${suffix}`;
  const idSrc = evidenceUrl || url;

  if (isSocialAccountsSupported) {
    try {
      const targetSocId = socAcc?.id || accId;
      radar
        .prepare(
          'INSERT INTO social_accounts(id,talent_id,network,url,external_id,identity_confirmed,identity_source,collection_state) VALUES(?,?,?,?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url, external_id=COALESCE(excluded.external_id,social_accounts.external_id), identity_confirmed=1, identity_source=excluded.identity_source, collection_state=excluded.collection_state'
        )
        .run(targetSocId, talentId, network, url, externalId || null, idSrc, 'collected');
    } catch {
      try {
        if (socAcc?.id) {
          radar
            .prepare("UPDATE social_accounts SET identity_confirmed=1, collection_state='collected' WHERE id=?")
            .run(socAcc.id);
        }
      } catch {}
    }
  }

  let commAccountReady = false;
  try {
    const urlOwner = radar.prepare('SELECT id, talent_id FROM commercial_accounts WHERE network=? AND url=?').get(network, url);
    if (urlOwner && urlOwner.talent_id === talentId) {
      accId = urlOwner.id;
      commAccountReady = true;
    } else if (commAcc) {
      if (!urlOwner) {
        radar.prepare('UPDATE commercial_accounts SET url=?, identity_source=? WHERE id=?').run(url, idSrc, commAcc.id);
      }
      accId = commAcc.id;
      commAccountReady = true;
    } else if (!urlOwner) {
      radar.prepare('INSERT INTO commercial_accounts(id,talent_id,network,url,identity_source) VALUES(?,?,?,?,?)').run(accId, talentId, network, url, idSrc);
      commAccountReady = true;
    }
  } catch {
    commAccountReady = Boolean(radar.prepare('SELECT 1 FROM commercial_accounts WHERE id=?').get(accId));
  }

  const socAccountReady = isSocialAccountsSupported && Boolean(radar.prepare('SELECT 1 FROM social_accounts WHERE id=?').get(accId));

  // Sem linha de base sintética: o comparativo de período só existe quando houver duas observações reais.

  if (commAccountReady) {
    try {
      radar
        .prepare(
          'INSERT INTO commercial_snapshots(account_id,metric,observed_on,value,source,authorization_ref) VALUES(?,?,?,?,?,?) ON CONFLICT(account_id,metric,observed_on) DO UPDATE SET value=excluded.value,source=excluded.source,authorization_ref=excluded.authorization_ref'
        )
        .run(accId, metric, dayStr, value, source, idSrc);
    } catch {}
  }
  if (socAccountReady) {
    try {
      radar
        .prepare(
          'INSERT INTO metric_snapshots(account_id,network,metric,observed_on,value,source,collected_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(account_id,metric,observed_on) DO UPDATE SET value=excluded.value,source=excluded.source,collected_at=excluded.collected_at'
        )
        .run(accId, network, metric, dayStr, value, source, nowIso);
    } catch {}
  }
  radar
    .prepare(
      'INSERT INTO media_metric_series(talent_id,network,metric,observed_on,value,source,source_type,evidence_url,collected_at,methodology) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(talent_id,network,metric,observed_on,source) DO UPDATE SET value=excluded.value,source_type=excluded.source_type,evidence_url=excluded.evidence_url,collected_at=excluded.collected_at,methodology=excluded.methodology'
    )
    .run(talentId, network, metric, dayStr, value, source, 'observado', idSrc, nowIso, 'Coleta pública verificada de metadados oficiais');

  upsertMetricCurrent(radar, {
    account_id: accId,
    talent_id: talentId,
    network,
    metric,
    value,
    observed_on: dayStr,
    collected_at: nowIso,
    source,
    status: 'available',
    status_detail: `${source} (${formatCompactPtBr(value)})`
  });
  if (socAccountReady) {
    recordAccountCollectionStatus(radar, accId, 'succeeded', null, nowIso);
  }
}

async function autoCollectPublicWebMetricsForCandidate(db, radar, candidateId, targetRadarId, autoEv, reviewer = 'admin', fetcher = fetch) {
  if (fetcher !== fetch || !db || !radar || !candidateId || !targetRadarId) {
    return { youtubeWebCollected: 0, instagramCollected: 0, tiktokCollected: 0, discoveredLinks: 0 };
  }
  const nowIso = new Date().toISOString();
  let c = detail(db, candidateId);
  let youtubeWebCollected = 0;
  let instagramCollected = 0;
  let tiktokCollected = 0;
  let discoveredLinks = 0;

  // 1. YouTube: se ainda não tiver canal vinculado, busca pelo nome no YouTube Web
  let ytProfile = c.profiles.find(p => p.network === 'YouTube' && /\/channel\/(UC[A-Za-z0-9_-]{22})$/.test(p.url));
  if (!ytProfile) {
    try {
      const searchHtml = await fetcher(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(c.name)}&sp=EgIQAg%253D%253D`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Accept-Language': 'pt-BR,pt;q=0.9' },
          signal: AbortSignal.timeout(8000)
        }
      ).then(r => (r.ok ? r.text() : ''));
      const mUc = /"channelId":"(UC[A-Za-z0-9_-]{22})"/i.exec(searchHtml);
      if (mUc?.[1]) {
        const cleanYt = `https://youtube.com/channel/${mUc[1]}`;
        try {
          addYoutubeProfile(db, candidateId, { url: cleanYt, evidence: autoEv });
        } catch {
          const pid = hash('YouTube\0' + cleanYt);
          db.prepare('INSERT OR IGNORE INTO profiles VALUES(?,?,?,?,?)').run(pid, candidateId, 'YouTube', cleanYt, 'youtube-identity-review');
        }
        c = detail(db, candidateId);
        ytProfile = c.profiles.find(p => p.network === 'YouTube' && p.url === cleanYt);
        if (ytProfile) {
          try {
            confirmYoutube(db, candidateId, ytProfile.id, { evidence: autoEv, reviewer });
          } catch {}
        }
      }
    } catch {}
  }

  // Extrai métricas públicas e redes sociais vinculadas na aba /about do canal do YouTube
  if (ytProfile) {
    const ucMatch = /\/channel\/(UC[A-Za-z0-9_-]{22})$/.exec(ytProfile.url);
    const ucId = ucMatch?.[1];
    if (ucId) {
      try {
        const aboutHtml = await fetcher(`https://www.youtube.com/channel/${ucId}/about`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8'
          },
          signal: AbortSignal.timeout(9000)
        }).then(r => (r.ok ? r.text() : ''));

        if (aboutHtml) {
          const titleMatch = /"channelMetadataRenderer":\{"title":"([^"]+)"/i.exec(aboutHtml);
          const descMatch = /"channelMetadataRenderer":\{"title":"[^"]+","description":"([^"]*)"/i.exec(aboutHtml);
          const kwMatch = /"keywords":"([^"]*)"/i.exec(aboutHtml);
          const officialTitle = titleMatch?.[1]?.trim();
          const officialDesc = (descMatch?.[1] || '').replace(/\\n/g, ' ').trim();
          const officialKw = (kwMatch?.[1] || '').replace(/\\"/g, ' ').trim();

          if (officialTitle && c.name === c.name.toLowerCase()) {
            db.prepare('UPDATE candidates SET name=? WHERE id=?').run(officialTitle, candidateId);
            radar.prepare('UPDATE talents SET name=? WHERE id=?').run(officialTitle, targetRadarId);
            c.name = officialTitle;
          }
          if (officialDesc || officialKw) {
            inferAndAttachCategory(radar, targetRadarId, `${officialDesc} ${officialKw}`, 'youtube-about', true);
            if (officialDesc) {
              try {
                radar
                  .prepare(
                    'INSERT INTO talent_metadata(talent_id, description, updated_at) VALUES(?,?,?) ON CONFLICT(talent_id) DO UPDATE SET description=CASE WHEN talent_metadata.description IS NULL OR talent_metadata.description = "" THEN excluded.description ELSE talent_metadata.description END, updated_at=excluded.updated_at'
                  )
                  .run(targetRadarId, officialDesc.slice(0, 400), nowIso);
              } catch {}
            }
          }

          // Extrai inscritos, visualizações e vídeos de aboutChannelViewModel
          const aboutIdx = aboutHtml.lastIndexOf('aboutChannelViewModel');
          const aboutSlice = aboutIdx >= 0 ? aboutHtml.slice(aboutIdx, aboutIdx + 30000) : aboutHtml;
          const subM = /"subscriberCountText":"([0-9.,]+)(?:[\s\u00a0]+(mil|mi|milh[õo]es|milh[ãa]o|k|m|b))?[\s\u00a0]*(?:de[\s\u00a0]+)?inscritos"/i.exec(aboutSlice);
          const viewM = /"viewCountText":"([0-9.,]+)[\s\u00a0]*visualiza/i.exec(aboutSlice);
          const vidM = /"videoCountText":"([0-9.,]+)(?:[\s\u00a0]+(mil|mi|k|m))?[\s\u00a0]*v[íi]deos"/i.exec(aboutSlice);

          const subsVal = subM ? parsePublicMetricNumber(subM[1], subM[2]) : null;
          const viewsVal = viewM ? parsePublicMetricNumber(viewM[1], '') : null;
          const vidsVal = vidM ? parsePublicMetricNumber(vidM[1], vidM[2]) : null;

          const ytSourceId = 'youtube-public-current';
          db.prepare("INSERT INTO sources VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=1").run(
            ytSourceId,
            'licensed-file',
            'https://developers.google.com/youtube/terms/developer-policies',
            0,
            1
          );
          for (const [mKey, mVal] of [
            ['subscribers', subsVal],
            ['views', viewsVal],
            ['video_count', vidsVal]
          ]) {
            if (Number.isSafeInteger(mVal) && mVal >= 0) {
              db.prepare('DELETE FROM observations WHERE profile_id=? AND metric=? AND source_id=?').run(ytProfile.id, mKey, ytSourceId);
              db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?)').run(
                hash([ytProfile.id, mKey, nowIso, ytSourceId].join('\0')),
                ytProfile.id,
                mKey,
                mVal,
                nowIso,
                ytSourceId,
                ytProfile.url
              );
              storeVerifiedPublicMetricInRadar(radar, {
                talentId: targetRadarId,
                network: 'YouTube',
                url: ytProfile.url,
                externalId: ucId,
                metric: mKey,
                value: mVal,
                source: 'YouTube Web Oficial (Canal Verificado)',
                evidenceUrl: ytProfile.url,
                nowIso
              });
            }
          }
          if (subsVal != null || viewsVal != null) youtubeWebCollected = 1;

          // Descobre links oficiais de Instagram, TikTok e Spotify na página /about do canal do YouTube
          const igLinks = [...aboutHtml.matchAll(/instagram\.com(?:\/|%2F)([A-Za-z0-9_.]{2,30})/gi)].map(m => m[1]);
          const ttLinks = [...aboutHtml.matchAll(/tiktok\.com(?:\/|%2F)(?:@|%40)?([A-Za-z0-9_.]{2,24})/gi)].map(m => m[1]);
          const spLinks = [...aboutHtml.matchAll(/open\.spotify\.com(?:\/|%2F)artist(?:\/|%2F)([A-Za-z0-9]{22})/gi)].map(m => m[1]);

          const directSrc = 'emerging-direct-discovery';
          db.prepare("INSERT INTO sources VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=1").run(
            directSrc,
            'licensed-file',
            'Prospecção direta de talento com perfil oficial',
            1,
            1
          );

          const attachDiscoveredSocial = (network, cleanUrl) => {
            c = detail(db, candidateId);
            if (c.profiles.some(p => p.network === network)) return;
            const pid = hash(network + '\0' + cleanUrl);
            db.prepare('INSERT OR IGNORE INTO profiles VALUES(?,?,?,?,?)').run(pid, candidateId, network, cleanUrl, directSrc);
            try {
              confirmOpenProfile(db, candidateId, { profileId: pid, evidence: ytProfile.url, attested: true });
            } catch {}
            discoveredLinks++;
          };

          if (igLinks[0] && !['p', 'reel', 'reels', 'stories', 'explore'].includes(igLinks[0].toLowerCase())) {
            attachDiscoveredSocial('Instagram', `https://instagram.com/${igLinks[0]}`);
          }
          if (ttLinks[0]) {
            attachDiscoveredSocial('TikTok', `https://tiktok.com/@${ttLinks[0].replace(/^@/, '')}`);
          }
          if (spLinks[0]) {
            attachDiscoveredSocial('Spotify', `https://open.spotify.com/artist/${spLinks[0]}`);
          }
        }
      } catch {}
    }
  }

  c = detail(db, candidateId);

  // 2. Instagram: prioriza Meta Graph API Oficial (Business Discovery com token OAuth de 60 dias); busca URL tanto no discovery quanto no radar.sqlite
  const igRadarFallback =
    radar.prepare("SELECT url FROM commercial_accounts WHERE talent_id = ? AND network = 'Instagram' LIMIT 1").get(targetRadarId) ||
    radar.prepare("SELECT url FROM social_accounts WHERE talent_id = ? AND network = 'Instagram' LIMIT 1").get(targetRadarId);
  const igProfile =
    c.profiles.find(p => p.network === 'Instagram') ||
    (igRadarFallback?.url ? { id: null, network: 'Instagram', url: igRadarFallback.url } : null);
  if (igProfile) {
    const mHandle = /instagram\.com\/([A-Za-z0-9_.]{1,30})$/i.exec(igProfile.url.replace(/\/$/, ''));
    if (mHandle?.[1]) {
      let collectedViaOfficialGraph = false;
      let skippedOfficialByQuotaOrFreshness = false;
      try {
        const igOAuth = getInstagramOAuthPublicStatus();
        if (igOAuth.readyForCollection) {
          // Proteção de cota inteligente: evita recoletar o mesmo artista no Instagram em menos de 6 horas
          const sixHoursAgoIso = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
          const recentIg = radar
            .prepare(
              `SELECT collected_at FROM metric_current
               WHERE talent_id = ? AND network = 'Instagram' AND metric = 'followers'
                 AND value IS NOT NULL AND collected_at >= ?
               LIMIT 1`
            )
            .get(targetRadarId, sixHoursAgoIso);

          const quotaCheck = canConsumeInstagramBackgroundQuota();
          if (recentIg || !quotaCheck.allowed) {
            skippedOfficialByQuotaOrFreshness = true;
          } else {
            const bd = await fetchInstagramBusinessDiscovery(mHandle[1], { fetcher, trackQuota: true });
            if (Number.isSafeInteger(bd?.followersCount) && bd.followersCount > 0) {
              try {
                recordOpenMetric(db, candidateId, {
                  profileId: igProfile.id,
                  metric: 'followers',
                  value: bd.followersCount,
                  observed_at: nowIso,
                  evidence: igProfile.url,
                  attested: true
                });
              } catch {}
              storeVerifiedPublicMetricInRadar(radar, {
                talentId: targetRadarId,
                network: 'Instagram',
                url: igProfile.url,
                externalId: mHandle[1],
                metric: 'followers',
                value: bd.followersCount,
                source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
                evidenceUrl: igProfile.url,
                nowIso
              });
              instagramCollected = 1;
              collectedViaOfficialGraph = true;
            }
            if (Number.isSafeInteger(bd?.mediaCount) && bd.mediaCount >= 0) {
              storeVerifiedPublicMetricInRadar(radar, {
                talentId: targetRadarId,
                network: 'Instagram',
                url: igProfile.url,
                externalId: mHandle[1],
                metric: 'posts',
                value: bd.mediaCount,
                source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
                evidenceUrl: igProfile.url,
                nowIso
              });
            }
          }
        }
      } catch {}

      if (!collectedViaOfficialGraph && !skippedOfficialByQuotaOrFreshness) {
        try {
          const igHtml = await fetcher(`https://www.instagram.com/${mHandle[1]}/`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8'
            },
            signal: AbortSignal.timeout(8000)
          }).then(r => (r.ok ? r.text() : ''));
          const ogDesc = /<meta\s+property="og:description"\s+content="([^"]+)"/i.exec(igHtml)?.[1] || '';
          const igEmpty = emptyPublicAccountReason('Instagram', igHtml);
          if (igEmpty) quarantineEmptyPublicAccount(radar, { talentId: targetRadarId, network: 'Instagram', url: igProfile.url, reason: igEmpty, nowIso });
          if (ogDesc && !igEmpty) {
            const fMatch = /([0-9.,]+)\s*(mil|mi|milh[õo]es|k|m|b)?\s*(?:seguidores|followers)/i.exec(ogDesc);
            const pMatch = /([0-9.,]+)\s*(mil|mi|k|m)?\s*(?:posts|publica[çc][õo]es)/i.exec(ogDesc);
            const followersVal = fMatch ? parsePublicMetricNumber(fMatch[1], fMatch[2]) : null;
            const postsVal = pMatch ? parsePublicMetricNumber(pMatch[1], pMatch[2]) : null;
            if (Number.isSafeInteger(followersVal) && followersVal > 0) {
              try {
                recordOpenMetric(db, candidateId, {
                  profileId: igProfile.id,
                  metric: 'followers',
                  value: followersVal,
                  observed_at: nowIso,
                  evidence: igProfile.url,
                  attested: true
                });
              } catch {}
              storeVerifiedPublicMetricInRadar(radar, {
                talentId: targetRadarId,
                network: 'Instagram',
                url: igProfile.url,
                externalId: mHandle[1],
                metric: 'followers',
                value: followersVal,
                source: 'Instagram Web Oficial (og:description)',
                evidenceUrl: igProfile.url,
                nowIso
              });
              instagramCollected = 1;
            }
            if (Number.isSafeInteger(postsVal) && postsVal >= 0) {
              storeVerifiedPublicMetricInRadar(radar, {
                talentId: targetRadarId,
                network: 'Instagram',
                url: igProfile.url,
                externalId: mHandle[1],
                metric: 'posts',
                value: postsVal,
                source: 'Instagram Web Oficial (og:description)',
                evidenceUrl: igProfile.url,
                nowIso
              });
            }
          }
        } catch {}
      }
    }
  }

  // 3. TikTok: coleta pública via JSON/og:description (busca URL tanto no discovery quanto no radar.sqlite)
  const ttRadarFallback = radar
    .prepare("SELECT url FROM commercial_accounts WHERE talent_id = ? AND network = 'TikTok' LIMIT 1")
    .get(targetRadarId);
  const ttProfile =
    c.profiles.find(p => p.network === 'TikTok') ||
    (ttRadarFallback?.url ? { id: null, network: 'TikTok', url: ttRadarFallback.url } : null);
  if (ttProfile) {
    const mHandle = /tiktok\.com\/@?([A-Za-z0-9_.]{1,24})$/i.exec(ttProfile.url.replace(/\/$/, ''));
    if (mHandle?.[1]) {
      try {
        const ttHtml = await fetcher(`https://www.tiktok.com/@${mHandle[1]}`, {
          headers: { 'User-Agent': 'facebookexternalhit/1.1' },
          signal: AbortSignal.timeout(8000)
        }).then(r => (r.ok ? r.text() : ''));
        const ogDesc = /<meta\s+property="og:description"\s+content="([^"]+)"/i.exec(ttHtml)?.[1] || '';
        const ttEmpty = emptyPublicAccountReason('TikTok', ttHtml);
        if (ttEmpty) quarantineEmptyPublicAccount(radar, { talentId: targetRadarId, network: 'TikTok', url: ttProfile.url, reason: ttEmpty, nowIso });
        if (ogDesc && !ttEmpty) {
          const fMatch = /([0-9.,]+)\s*(mil|mi|k|m|b)?\s*(?:Followers|seguidores)/i.exec(ogDesc);
          const lMatch = /([0-9.,]+)\s*(mil|mi|k|m|b)?\s*(?:Likes|curtidas)/i.exec(ogDesc);
          const followersVal = fMatch ? parsePublicMetricNumber(fMatch[1], fMatch[2]) : null;
          const likesVal = lMatch ? parsePublicMetricNumber(lMatch[1], lMatch[2]) : null;
          if (Number.isSafeInteger(followersVal) && followersVal > 0) {
            try {
              recordOpenMetric(db, candidateId, {
                profileId: ttProfile.id,
                metric: 'followers',
                value: followersVal,
                observed_at: nowIso,
                evidence: ttProfile.url,
                attested: true
              });
            } catch {}
            storeVerifiedPublicMetricInRadar(radar, {
              talentId: targetRadarId,
              network: 'TikTok',
              url: ttProfile.url,
              externalId: `@${mHandle[1]}`,
              metric: 'followers',
              value: followersVal,
              source: 'TikTok Web Oficial (og:description)',
              evidenceUrl: ttProfile.url,
              nowIso
            });
            tiktokCollected = 1;
          }
          if (Number.isSafeInteger(likesVal) && likesVal >= 0) {
            storeVerifiedPublicMetricInRadar(radar, {
              talentId: targetRadarId,
              network: 'TikTok',
              url: ttProfile.url,
              externalId: `@${mHandle[1]}`,
              metric: 'likes',
              value: likesVal,
              source: 'TikTok Web Oficial (og:description)',
              evidenceUrl: ttProfile.url,
              nowIso
            });
          }
        }
      } catch {}
    }
  }

  // 4. Deezer Simple API (https://api.deezer.com — 50 req / 5s, UTF-8 JSON/XML sem necessidade de chave)
  let deezerCollected = 0;
  const normDz = s =>
    String(s ?? '')
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/&/g, ' e ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const namesMatchDz = (apiName, expectedName) => {
    const a = normDz(apiName);
    const b = normDz(expectedName);
    if (!a || !b) return false;
    if (a === b) return true;
    const aNoSpace = a.replace(/\s+/g, '');
    const bNoSpace = b.replace(/\s+/g, '');
    if (aNoSpace === bNoSpace) return true;
    if (b.length >= 5 && (a.includes(b) || b.includes(a))) return true;
    return false;
  };
  try {
    c = detail(db, candidateId);
    let dzProfile = c.profiles.find(p => p.network === 'Deezer' && /\/artist\/(\d+)$/.test(p.url));
    let dzArtist = null;

    if (dzProfile) {
      const dzIdMatch = /\/artist\/(\d+)$/.exec(dzProfile.url);
      const dzId = dzIdMatch?.[1];
      if (dzId && checkDeezerQuota().allowed) {
        const rArt = await fetcher(`https://api.deezer.com/artist/${dzId}`, {
          headers: { Accept: 'application/json; charset=utf-8' },
          signal: AbortSignal.timeout(8000)
        }).catch(() => null);
        if (rArt?.ok) {
          const parsed = await rArt.json().catch(() => null);
          if (parsed && !parsed.error && parsed.id && namesMatchDz(parsed.name, c.name)) {
            dzArtist = parsed;
          }
        }
      }
    }

    if (!dzArtist) {
      const cleanQueryName = String(c.name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      const dzSearch = await searchDeezerSimpleApi(cleanQueryName, { index: 0, limit: 8, output: 'json', fetcher }).catch(() => null);
      const qN = normDz(cleanQueryName);
      const exactMatches = (dzSearch?.artists || []).filter(a => normDz(a.name) === qN).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0));
      const closeMatches = (dzSearch?.artists || []).filter(a => namesMatchDz(a.name, cleanQueryName) && (a.nb_fan || 0) >= 20).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0));
      const dzSearchMatch = exactMatches[0] || closeMatches[0] || null;
      if (dzSearchMatch?.id) {
        dzArtist = dzSearchMatch;
        const cleanDz = `https://deezer.com/artist/${dzSearchMatch.id}`;
        const directSrc = 'emerging-direct-discovery';
        db.prepare("INSERT INTO sources VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=1").run(
          directSrc,
          'licensed-file',
          'Prospecção direta de talento com perfil oficial',
          1,
          1
        );
        const pid = hash('Deezer\0' + cleanDz);
        db.prepare('INSERT OR IGNORE INTO profiles VALUES(?,?,?,?,?)').run(pid, candidateId, 'Deezer', cleanDz, directSrc);
        try {
          confirmOpenProfile(db, candidateId, {
            profileId: pid,
            evidence: `https://api.deezer.com/artist/${dzSearchMatch.id}`,
            attested: true
          });
        } catch {}
        c = detail(db, candidateId);
        dzProfile = c.profiles.find(p => p.network === 'Deezer' && p.url === cleanDz) || { id: pid, url: cleanDz };
        discoveredLinks++;
      }
    }

    if (dzArtist?.id) {
      const dzId = String(dzArtist.id);
      const cleanDzUrl = `https://deezer.com/artist/${dzId}`;
      const fansVal = Number.isSafeInteger(Number(dzArtist?.nb_fan)) ? Number(dzArtist.nb_fan) : null;
      const albumsVal = Number.isSafeInteger(Number(dzArtist?.nb_album)) ? Number(dzArtist.nb_album) : null;
      const evUrl = `https://api.deezer.com/artist/${dzId}`;
      if (fansVal != null && fansVal > 0) {
        if (dzProfile?.id) {
          try {
            recordOpenMetric(db, candidateId, {
              profileId: dzProfile.id,
              metric: 'followers',
              value: fansVal,
              observed_at: nowIso,
              evidence: evUrl,
              attested: true
            });
          } catch {}
        }
        try {
          radar
            .prepare("UPDATE commercial_accounts SET url = ?, identity_source = ? WHERE talent_id = ? AND network = 'Deezer'")
            .run(cleanDzUrl, evUrl, targetRadarId);
        } catch {}
        storeVerifiedPublicMetricInRadar(radar, {
          talentId: targetRadarId,
          network: 'Deezer',
          url: cleanDzUrl,
          externalId: dzId,
          metric: 'followers',
          value: fansVal,
          source: 'Deezer Simple API Oficial (nb_fan)',
          evidenceUrl: evUrl,
          nowIso
        });
        deezerCollected = 1;
      }
      if (albumsVal != null && albumsVal >= 0) {
        storeVerifiedPublicMetricInRadar(radar, {
          talentId: targetRadarId,
          network: 'Deezer',
          url: cleanDzUrl,
          externalId: dzId,
          metric: 'albums_count',
          value: albumsVal,
          source: 'Deezer Simple API Oficial (nb_album)',
          evidenceUrl: evUrl,
          nowIso
        });
      }
      // Coleta top faixas do artista no Deezer (/artist/{id}/top?limit=5)
      let topTracks = [];
      if (checkDeezerQuota().allowed) {
        try {
          const rTop = await fetcher(`https://api.deezer.com/artist/${dzId}/top?limit=5`, {
            headers: { Accept: 'application/json; charset=utf-8' },
            signal: AbortSignal.timeout(8000)
          });
          if (rTop?.ok) {
            const dTop = await rTop.json();
            if (Array.isArray(dTop?.data)) {
              topTracks = dTop.data.slice(0, 5).map(t => ({
                id: t.id || null,
                title: t.title_short || t.title || 'Faixa',
                rank: Number.isSafeInteger(Number(t.rank)) ? Number(t.rank) : null,
                duration: Number.isSafeInteger(Number(t.duration)) ? Number(t.duration) : null,
                album: t.album?.title || null
              }));
            }
          }
        } catch {}
      }
      if (fansVal != null || albumsVal != null || topTracks.length) {
        try {
          radar
            .prepare(
              "INSERT INTO deezer_repertoire(talent_id,deezer_id,albums_count,fans_count,radio_enabled,top_tracks_json,picture_url,source,source_type,evidence_url,observed_on,collected_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(talent_id) DO UPDATE SET deezer_id=excluded.deezer_id,albums_count=COALESCE(excluded.albums_count,deezer_repertoire.albums_count),fans_count=COALESCE(excluded.fans_count,deezer_repertoire.fans_count),radio_enabled=excluded.radio_enabled,top_tracks_json=CASE WHEN excluded.top_tracks_json != '[]' THEN excluded.top_tracks_json ELSE deezer_repertoire.top_tracks_json END,picture_url=COALESCE(excluded.picture_url,deezer_repertoire.picture_url),source=excluded.source,source_type=excluded.source_type,evidence_url=excluded.evidence_url,observed_on=excluded.observed_on,collected_at=excluded.collected_at"
            )
            .run(
              targetRadarId,
              dzId,
              albumsVal,
              fansVal,
              dzArtist?.radio ? 1 : 0,
              JSON.stringify(topTracks),
              dzArtist?.picture_medium || null,
              'Deezer Simple API Oficial',
              'oficial',
              evUrl,
              nowIso.slice(0, 10),
              nowIso
            );
        } catch {}
      }
    }
  } catch {}

  return { youtubeWebCollected, instagramCollected, tiktokCollected, deezerCollected, discoveredLinks };
}

export async function approveAndSendToRadar(db, radar, payload = {}, { reviewer = 'admin', fetcher = fetch } = {}) {
  if (!radar) throw Error('Banco Radar indisponível');
  let candidateId = payload.id || null;
  if (!candidateId && payload.source === 'wikidata' && payload.external_id) {
    const saved = await saveWikidata(db, payload.external_id, { fetcher });
    candidateId = saved.id;
  } else if (!candidateId && payload.source === 'musicbrainz' && payload.external_id) {
    const saved = await saveMusicBrainz(db, payload.external_id, { fetcher });
    candidateId = saved.id;
  } else if (!candidateId && payload.name && String(payload.name).trim().length >= 2) {
    // Talento emergente ou novo artista pesquisado diretamente no Motor de Dados
    const cleanName = formatArtistDisplayName(String(payload.name).trim().slice(0, 140));
    const existingCand = db.prepare('SELECT id, name FROM candidates WHERE lower(trim(name))=lower(trim(?))').get(cleanName);
    if (existingCand) {
      candidateId = existingCand.id;
      if (existingCand.name === existingCand.name.toLowerCase() && cleanName !== existingCand.name) {
        db.prepare('UPDATE candidates SET name=? WHERE id=?').run(cleanName, candidateId);
      }
    } else {
      const evFallback =
        payload.evidence && String(payload.evidence).trim().startsWith('https://')
          ? String(payload.evidence).trim()
          : (Array.isArray(payload.extraProfiles) && payload.extraProfiles[0]?.url) ||
            `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(cleanName)}`;
      const srcId = 'emerging-direct-discovery';
      db.prepare(
        "INSERT INTO sources VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=1"
      ).run(srcId, 'licensed-file', 'Prospecção direta de talento com perfil oficial', 1, 1);
      const newCandId = hash(srcId + '\0' + cleanName.toLowerCase());
      const stamp = new Date().toISOString();
      db.prepare('INSERT OR IGNORE INTO candidates(id,name,created_at) VALUES(?,?,?)').run(newCandId, cleanName, stamp);
      db.prepare('INSERT OR IGNORE INTO evidence VALUES(?,?,?,?,?)').run(hash(newCandId + evFallback), newCandId, srcId, evFallback, stamp);
      candidateId = newCandId;
    }
  }
  if (!candidateId) throw Error('Candidato obrigatório para aprovação');

  let c = detail(db, candidateId);
  const autoEv =
    payload.evidence && String(payload.evidence).trim().startsWith('https://')
      ? String(payload.evidence).trim()
      : c.identity_evidence ||
        c.evidence.find(e => e.source_id === 'wikidata-cc0')?.url ||
        c.evidence[0]?.url ||
        c.profiles[0]?.url ||
        `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(c.name)}`;

  // Incorpora perfis extras (YouTube, Spotify, Instagram, TikTok) diretamente na ficha do candidato antes da revisão
  if (Array.isArray(payload.extraProfiles)) {
    const directSrc = 'emerging-direct-discovery';
    db.prepare(
      "INSERT INTO sources VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=1"
    ).run(directSrc, 'licensed-file', 'Prospecção direta de talento com perfil oficial', 1, 1);
    for (const ep of payload.extraProfiles) {
      if (!ep?.network || !ep?.url) continue;
      try {
        if (ep.network === 'YouTube' && /^https:\/\/(www\.)?youtube\.com\/channel\/UC[A-Za-z0-9_-]{22}$/.test(ep.url)) {
          const cleanYt = ep.url.replace('https://www.', 'https://');
          if (!c.profiles.some(x => x.url === cleanYt)) {
            try {
              addYoutubeProfile(db, candidateId, { url: cleanYt, evidence: autoEv });
            } catch {
              const pid = hash('YouTube\0' + cleanYt);
              db.prepare('INSERT OR IGNORE INTO profiles VALUES(?,?,?,?,?)').run(pid, candidateId, 'YouTube', cleanYt, directSrc);
            }
          }
        } else if (['Instagram', 'Spotify', 'TikTok', 'Deezer'].includes(ep.network) && String(ep.url).startsWith('https://')) {
          const cleanSocial = String(ep.url).replace('https://www.', 'https://').replace(/\/$/, '');
          if (!c.profiles.some(x => x.url === cleanSocial)) {
            try {
              enrich(db, candidateId, directSrc, { network: ep.network, url: cleanSocial, evidence_url: autoEv });
            } catch {
              const pid = hash(ep.network + '\0' + cleanSocial);
              db.prepare('INSERT OR IGNORE INTO profiles VALUES(?,?,?,?,?)').run(pid, candidateId, ep.network, cleanSocial, directSrc);
            }
          }
        }
      } catch {}
    }
    c = detail(db, candidateId);
  }

  const rawRadarId = payload.radarId && !String(payload.radarId).includes('://') ? String(payload.radarId).trim() : null;
  let resolvedRadarId =
    rawRadarId ||
    (c.radar_id && !String(c.radar_id).includes('://') ? c.radar_id : null) ||
    suggestRadarId(radar, c.name) ||
    null;

  // Se o talento ainda não existe na tabela talents do Radar, cria imediatamente para atualizar o contador global (ex.: 103 -> 104)
  if (!resolvedRadarId) {
    const baseId = slugifyTalentId(c.name);
    const collision = radar.prepare('SELECT id, name FROM talents WHERE id = ?').get(baseId);
    resolvedRadarId = collision && collision.name.toLowerCase() !== c.name.toLowerCase() ? `${baseId}-${candidateId.slice(0, 6)}` : baseId;
  }
  const formattedDisplayName = formatArtistDisplayName(c.name);
  if (formattedDisplayName && formattedDisplayName !== c.name) {
    db.prepare('UPDATE candidates SET name=? WHERE id=?').run(formattedDisplayName, candidateId);
    c.name = formattedDisplayName;
  }
  const existingTalent = radar.prepare('SELECT id, name FROM talents WHERE id = ?').get(resolvedRadarId);
  if (!existingTalent) {
    radar.prepare("INSERT OR IGNORE INTO talents(id, name, entity_type, blocked) VALUES (?, ?, 'person', 0)").run(resolvedRadarId, c.name);
  } else if (existingTalent.name === existingTalent.name.toLowerCase() && c.name !== existingTalent.name) {
    radar.prepare('UPDATE talents SET name=? WHERE id=?').run(c.name, resolvedRadarId);
  }
  inferAndAttachCategory(radar, resolvedRadarId, payload.description || '', payload.source || '');
  try {
    const qidMatch = /wikidata\.org\/wiki\/(Q\d+)/i.exec(autoEv);
    const mbMatch = /musicbrainz\.org\/artist\/([0-9a-f-]{36})/i.exec(autoEv);
    radar
      .prepare(
        `INSERT INTO talent_metadata(talent_id, wikidata_id, musicbrainz_id, description, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(talent_id) DO UPDATE SET
           wikidata_id = COALESCE(excluded.wikidata_id, talent_metadata.wikidata_id),
           musicbrainz_id = COALESCE(excluded.musicbrainz_id, talent_metadata.musicbrainz_id),
           description = CASE WHEN excluded.description != '' THEN excluded.description ELSE talent_metadata.description END,
           updated_at = excluded.updated_at`
      )
      .run(
        resolvedRadarId,
        payload.source === 'wikidata' ? payload.external_id : qidMatch?.[1] || null,
        payload.source === 'musicbrainz' ? payload.external_id : mbMatch?.[1] || null,
        String(payload.description || '').slice(0, 400),
        new Date().toISOString()
      );
  } catch {}

  let targetRadarId = resolvedRadarId;
  if (c.profiles.length > 0) {
    if (c.status !== 'published') {
      try {
        review(db, candidateId, {
          approve: true,
          reviewer,
          evidence: autoEv,
          radarId: resolvedRadarId
        });
      } catch {}
    } else if (resolvedRadarId && c.radar_id !== resolvedRadarId) {
      db.prepare('UPDATE candidates SET radar_id=? WHERE id=?').run(resolvedRadarId, candidateId);
    }

    c = detail(db, candidateId);
    let pubResult;
    try {
      pubResult = publishIdentityOnly(db, radar, candidateId);
    } catch {
      try {
        pubResult = publish(db, radar, candidateId, importCommercial);
      } catch {}
    }
    c = detail(db, candidateId);
    targetRadarId = c.radar_id || pubResult?.radarId || resolvedRadarId;
    if (c.status !== 'published' || !c.radar_id) {
      const stamp = new Date().toISOString();
      db.prepare("UPDATE candidates SET status='published', reviewer=?, identity_evidence=?, reviewed_at=?, radar_id=? WHERE id=?").run(
        reviewer,
        autoEv,
        stamp,
        targetRadarId,
        candidateId
      );
      db.prepare(
        'INSERT INTO approved_imports VALUES(?,?,?,0) ON CONFLICT(candidate_id) DO UPDATE SET published_at=excluded.published_at, radar_id=excluded.radar_id'
      ).run(candidateId, targetRadarId, stamp);
      c = detail(db, candidateId);
    }
  } else {
    // Mesmo que ainda não haja URL de rede social no Wikidata, incorpora o artista aprovado ao Radar e atualiza os contadores
    const stamp = new Date().toISOString();
    db.prepare(
      "UPDATE candidates SET status='published', reviewer=?, identity_evidence=?, reviewed_at=?, radar_id=? WHERE id=?"
    ).run(reviewer, autoEv, stamp, resolvedRadarId, candidateId);
    db.prepare(
      'INSERT INTO approved_imports VALUES(?,?,?,0) ON CONFLICT(candidate_id) DO UPDATE SET published_at=excluded.published_at, radar_id=excluded.radar_id'
    ).run(candidateId, resolvedRadarId, stamp);
    c = detail(db, candidateId);
  }

  const allowedConfirmNetworks = Array.isArray(payload.confirmNetworks)
    ? new Set(payload.confirmNetworks.map(n => String(n).trim()))
    : null;

  // Confirma perfis (respeitando seleção individual por plataforma quando informada em confirmNetworks)
  for (const p of c.profiles) {
    if (allowedConfirmNetworks && !allowedConfirmNetworks.has(p.network)) continue;
    if (p.network === 'YouTube' && /^https:\/\/(www\.)?youtube\.com\/channel\/UC[A-Za-z0-9_-]{22}$/.test(p.url)) {
      try {
        const cleanYt = p.url.replace('https://www.', 'https://');
        if (cleanYt !== p.url) {
          db.prepare('UPDATE profiles SET url=? WHERE id=?').run(cleanYt, p.id);
          p.url = cleanYt;
        }
        confirmYoutube(db, candidateId, p.id, { evidence: autoEv, reviewer });
      } catch {}
    } else if (['Instagram', 'Spotify', 'TikTok', 'Deezer'].includes(p.network)) {
      try {
        const indepEv =
          new URL(autoEv).hostname.replace(/^www\./, '') !== new URL(p.url).hostname.replace(/^www\./, '')
            ? autoEv
            : `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(c.name)}`;
        confirmOpenProfile(db, candidateId, { profileId: p.id, evidence: indepEv, attested: true });
      } catch {}
    }
  }

  // Coleta oficial imediata apenas dos perfis devidamente confirmados
  let youtubeCollected = 0;
  try {
    const ytRes = await collectYoutube(db, { candidateId, force: true, fetcher });
    youtubeCollected = ytRes.collected || 0;
  } catch {}

  let publicWebStats = { youtubeWebCollected: 0, instagramCollected: 0, tiktokCollected: 0, discoveredLinks: 0 };
  try {
    publicWebStats = await autoCollectPublicWebMetricsForCandidate(db, radar, candidateId, targetRadarId, autoEv, reviewer, fetcher);
    youtubeCollected = Math.max(youtubeCollected, publicWebStats.youtubeWebCollected || 0);
    c = detail(db, candidateId);
  } catch {}

  const confirmedSpotifyProfiles = c.profiles.filter(p => p.network === 'Spotify' && openConfirmed(db, p));
  const spotifyCollected = confirmedSpotifyProfiles.length
    ? await autoCollectSpotifyForCandidate(radar, targetRadarId, confirmedSpotifyProfiles, autoEv, fetcher)
    : 0;
  const dist = distributeVerifiedDiscoveryToRadar(radar, db);
  const totalTalents = radar.prepare('SELECT count(*) n FROM talents WHERE blocked = 0').get().n;

  return {
    ok: true,
    id: candidateId,
    name: c.name,
    radarId: targetRadarId,
    status: 'published',
    totalTalents,
    profilesLinked: c.profiles.length,
    platformValidationMatrix: buildPlatformValidationMatrix(db, detail(db, candidateId)),
    youtubeCollected,
    spotifyCollected,
    deezerCollected: publicWebStats.deezerCollected || 0,
    instagramCollected: publicWebStats.instagramCollected || 0,
    tiktokCollected: publicWebStats.tiktokCollected || 0,
    distributed: dist.distributed,
    crossPanelSync: {
      overview: true,
      audience: true,
      commercial: true,
      rising: true,
      ficha360Url: `/?talent=${encodeURIComponent(targetRadarId)}`,
      commercialUrl: `/commercial.html?q=${encodeURIComponent(c.name)}`
    }
  };
}

/**
 * Matriz de Validação Individual por Plataforma (YouTube, Spotify, Deezer, Instagram, TikTok):
 * Somente perfis com confirmed=true alimentam rankings e indicadores comerciais.
 */
export function buildPlatformValidationMatrix(db, candidate) {
  const networks = ['YouTube', 'Spotify', 'Deezer', 'Instagram', 'TikTok'];
  const profiles = candidate?.profiles || [];
  return networks.map(network => {
    const p = profiles.find(x => x.network === network) || null;
    if (!p) {
      return {
        network,
        located: false,
        profileId: null,
        url: null,
        source_id: null,
        confirmed: false,
        statusLabel: 'Não localizado',
        feedsCommercialRankings: false
      };
    }
    const isConfirmed = network === 'YouTube' ? confirmedYoutube(db, p) : openConfirmed(db, p);
    return {
      network,
      located: true,
      profileId: p.id,
      url: p.url,
      source_id: p.source_id,
      confirmed: Boolean(isConfirmed),
      statusLabel: isConfirmed ? 'Confirmado por evidências' : 'Aguardando validação',
      feedsCommercialRankings: Boolean(isConfirmed)
    };
  });
}

/**
 * Desfaz uma associação incorreta de perfil de uma plataforma específica e reprocessa
 * todos os indicadores afetados nos painéis do Radar.
 */
export function unlinkProfileAndReprocess(db, radar, { id, profileId, network } = {}) {
  const c = detail(db, id);
  const p = c.profiles.find(x => (profileId && x.id === profileId) || (network && x.network === network));
  if (!p) throw Error('Perfil não encontrado para desassociação');
  const net = p.network;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM observations WHERE profile_id = ?').run(p.id);
    db.prepare('DELETE FROM evidence WHERE candidate_id = ? AND (url = ? OR id = ?)').run(c.id, p.url, hash('open-confirm:' + p.id));
    db.prepare('DELETE FROM profiles WHERE id = ?').run(p.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  let removedFromRadar = 0;
  if (radar && c.radar_id) {
    radar.exec('BEGIN IMMEDIATE');
    try {
      const commAccs = radar.prepare('SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = ?').all(c.radar_id, net);
      for (const acc of commAccs) {
        removedFromRadar += radar.prepare('DELETE FROM commercial_snapshots WHERE account_id = ?').run(acc.id).changes;
        radar.prepare('DELETE FROM metric_current WHERE account_id = ?').run(acc.id);
        radar.prepare('DELETE FROM commercial_accounts WHERE id = ?').run(acc.id);
      }
      const socAccs = radar.prepare('SELECT id FROM social_accounts WHERE talent_id = ? AND network = ?').all(c.radar_id, net);
      for (const acc of socAccs) {
        removedFromRadar += radar.prepare('DELETE FROM metric_snapshots WHERE account_id = ?').run(acc.id).changes;
        radar.prepare('DELETE FROM metric_current WHERE account_id = ?').run(acc.id);
        radar.prepare('DELETE FROM social_accounts WHERE id = ?').run(acc.id);
      }
      removedFromRadar += radar.prepare('DELETE FROM media_metric_series WHERE talent_id = ? AND network = ?').run(c.radar_id, net).changes;
      radar.prepare('DELETE FROM metric_current WHERE talent_id = ? AND network = ?').run(c.radar_id, net);
      radar.prepare('DELETE FROM metric_review_quarantine WHERE talent_id = ? AND network = ?').run(c.radar_id, net);
      radar.exec('COMMIT');
    } catch (e) {
      radar.exec('ROLLBACK');
      throw e;
    }
    distributeVerifiedDiscoveryToRadar(radar, db);
  }

  const updated = detail(db, id);
  return {
    ok: true,
    id,
    unlinkedNetwork: net,
    unlinkedUrl: p.url,
    removedFromRadar,
    platformValidationMatrix: buildPlatformValidationMatrix(db, updated),
    message: `Associação de ${net} (${p.url}) desfeita e indicadores reprocessados em todos os módulos.`
  };
}

/**
 * Confirma individualmente uma única plataforma do candidato, coleta métricas e reprocessa a distribuição.
 */
export async function confirmSinglePlatformAndReprocess(db, radar, { id, profileId, network, evidence } = {}, { reviewer = 'admin', fetcher = fetch } = {}) {
  let c = detail(db, id);
  const p = c.profiles.find(x => (profileId && x.id === profileId) || (network && x.network === network));
  if (!p) throw Error('Perfil não localizado para esta plataforma');
  const autoEv =
    (evidence && String(evidence).trim().startsWith('https://') ? String(evidence).trim() : null) ||
    c.identity_evidence ||
    c.evidence.find(e => e.source_id === 'wikidata-cc0')?.url ||
    c.evidence[0]?.url ||
    `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(c.name)}`;

  if (c.status === 'pending') {
    const resolvedRadarId =
      (c.radar_id && !String(c.radar_id).includes('://') ? c.radar_id : null) ||
      (radar ? suggestRadarId(radar, c.name) : null);
    review(db, id, { approve: true, reviewer, evidence: autoEv, radarId: resolvedRadarId });
    c = detail(db, id);
  }
  if (radar && (!c.radar_id || !db.prepare('SELECT 1 FROM approved_imports WHERE candidate_id=?').get(id))) {
    try {
      publishIdentityOnly(db, radar, id);
    } catch {
      publish(db, radar, id, importCommercial);
    }
    c = detail(db, id);
  }

  if (p.network === 'YouTube') {
    confirmYoutube(db, id, p.id, { evidence: autoEv, reviewer });
    try {
      await collectYoutube(db, { candidateId: id, force: true, fetcher });
    } catch {}
  } else {
    const indepEv =
      new URL(autoEv).hostname.replace(/^www\./, '') !== new URL(p.url).hostname.replace(/^www\./, '')
        ? autoEv
        : `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(c.name)}`;
    confirmOpenProfile(db, id, { profileId: p.id, evidence: indepEv, attested: true });
    if (p.network === 'Spotify' && radar && c.radar_id) {
      await autoCollectSpotifyForCandidate(radar, c.radar_id, [p], indepEv, fetcher);
    } else if (['Deezer', 'Instagram', 'TikTok'].includes(p.network) && radar && c.radar_id) {
      await autoCollectPublicWebMetricsForCandidate(db, radar, id, c.radar_id, indepEv, reviewer, fetcher).catch(() => {});
    }
  }

  if (radar) distributeVerifiedDiscoveryToRadar(radar, db);
  const updated = detail(db, id);
  return {
    ok: true,
    id,
    confirmedNetwork: p.network,
    platformValidationMatrix: buildPlatformValidationMatrix(db, updated),
    message: `Perfil ${p.network} confirmado por evidências e indicadores distribuídos.`
  };
}

const AUTO_EXPANSION_BRAZILIAN_TALENTS = [
  { name: 'Simone Mendes', description: 'cantora brasileira de música sertaneja' },
  { name: 'Nattan', description: 'cantor brasileiro de forró' },
  { name: 'Matuê', description: 'rapper e cantor brasileiro de trap' },
  { name: 'Thiaguinho', description: 'cantor e compositor brasileiro de pagode' },
  { name: 'Sorriso Maroto', description: 'grupo musical brasileiro de pagode' },
  { name: 'Péricles', description: 'cantor brasileiro de samba e pagode' },
  { name: 'Grupo Menos é Mais', description: 'grupo brasileiro de pagode' },
  { name: 'Ferrugem', description: 'cantor brasileiro de pagode' },
  { name: 'Dilsinho', description: 'cantor e compositor brasileiro de pagode' },
  { name: 'Ludmilla', description: 'cantora e compositora brasileira de pop e pagode' },
  { name: 'Ivete Sangalo', description: 'cantora brasileira de axé e pop' },
  { name: 'Bell Marques', description: 'cantor brasileiro de axé' },
  { name: 'Xand Avião', description: 'cantor brasileiro de forró' },
  { name: 'Wesley Safadão', description: 'cantor brasileiro de forró' },
  { name: 'João Gomes', description: 'cantor brasileiro de piseiro e forró' },
  { name: 'Zé Vaqueiro', description: 'cantor brasileiro de forró e piseiro' },
  { name: 'Mari Fernandez', description: 'cantora brasileira de forró e piseiro' },
  { name: 'Henry Freitas', description: 'cantor brasileiro de forró' },
  { name: 'Felipe Amorim', description: 'cantor brasileiro de forró e pop' },
  { name: 'Gustavo Mioto', description: 'cantor brasileiro de música sertaneja' },
  { name: 'Murilo Huff', description: 'cantor e compositor brasileiro de música sertaneja' },
  { name: 'Lauana Prado', description: 'cantora brasileira de música sertaneja' },
  { name: 'Guilherme & Benuto', description: 'dupla sertaneja brasileira' },
  { name: 'Matheus & Kauan', description: 'dupla sertaneja brasileira' },
  { name: 'Israel & Rodolffo', description: 'dupla sertaneja brasileira' },
  { name: 'Hugo & Guilherme', description: 'dupla sertaneja brasileira' },
  { name: 'Diego & Victor Hugo', description: 'dupla sertaneja brasileira' },
  { name: 'Clayton & Romário', description: 'dupla sertaneja brasileira' },
  { name: 'Chitãozinho & Xororó', description: 'dupla sertaneja brasileira' },
  { name: 'Zezé Di Camargo & Luciano', description: 'dupla sertaneja brasileira' },
  { name: 'Leonardo', description: 'cantor brasileiro de música sertaneja' },
  { name: 'Michel Teló', description: 'cantor brasileiro de música sertaneja' },
  { name: 'Léo Santana', description: 'cantor brasileiro de pagode baiano e axé' },
  { name: 'Pedro Sampaio', description: 'DJ e produtor musical brasileiro' },
  { name: 'Dennis DJ', description: 'DJ e produtor musical brasileiro' },
  { name: 'Vintage Culture', description: 'DJ e produtor brasileiro de música eletrônica' },
  { name: 'Dubdogz', description: 'duo brasileiro de música eletrônica' },
  { name: 'Luísa Sonza', description: 'cantora e compositora brasileira de pop' },
  { name: 'Jão', description: 'cantor e compositor brasileiro de pop' },
  { name: 'Iza', description: 'cantora brasileira de pop e R&B' },
  { name: 'Gloria Groove', description: 'cantora e rapper brasileira' },
  { name: 'Pabllo Vittar', description: 'cantora brasileira de pop' },
  { name: 'Marina Sena', description: 'cantora e compositora brasileira de pop' },
  { name: 'Liniker', description: 'cantora e compositora brasileira de soul e MPB' },
  { name: 'Djavan', description: 'cantor e compositor brasileiro de MPB' },
  { name: 'Caetano Veloso', description: 'cantor e compositor brasileiro de MPB' },
  { name: 'Gilberto Gil', description: 'cantor e compositor brasileiro de MPB' },
  { name: 'Marisa Monte', description: 'cantora e compositora brasileira de MPB' },
  { name: 'Seu Jorge', description: 'cantor e ator brasileiro de MPB e samba' },
  { name: 'Lulu Santos', description: 'cantor e guitarrista brasileiro de pop rock' },
  { name: 'Capital Inicial', description: 'banda brasileira de rock' },
  { name: 'Natiruts', description: 'banda brasileira de reggae' },
  { name: 'Maneva', description: 'banda brasileira de reggae' },
  { name: 'Pitty', description: 'cantora brasileira de rock' },
  { name: 'Filipe Ret', description: 'rapper e cantor brasileiro' },
  { name: 'L7NNON', description: 'rapper brasileiro' },
  { name: 'Veigh', description: 'rapper e cantor brasileiro de trap' },
  { name: 'KayBlack', description: 'rapper e cantor brasileiro de trap' },
  { name: 'MC Cabelinho', description: 'cantor, rapper e ator brasileiro' },
  { name: 'Orochi', description: 'rapper brasileiro' },
  { name: 'WIU', description: 'rapper e produtor musical brasileiro' },
  { name: 'Teto', description: 'rapper e cantor brasileiro de trap' },
  { name: 'MC Hariel', description: 'cantor brasileiro de funk' },
  { name: 'MC Livinho', description: 'cantor brasileiro de funk' },
  { name: 'Aline Barros', description: 'cantora brasileira de música gospel' },
  { name: 'Gabriela Rocha', description: 'cantora brasileira de música gospel' },
  { name: 'Fernandinho', description: 'cantor brasileiro de música gospel' },
  { name: 'Isaias Saad', description: 'cantor brasileiro de música gospel' },
  { name: 'Padre Marcelo Rossi', description: 'padre, cantor e escritor brasileiro' },
  { name: 'Padre Reginaldo Manzotti', description: 'padre, escritor e cantor brasileiro' },
  { name: 'Roberto Carlos', description: 'cantor e compositor brasileiro' },
  { name: 'Alexandre Pires', description: 'cantor brasileiro de pagode e samba' },
  { name: 'Raça Negra', description: 'grupo musical brasileiro de samba e pagode' },
  { name: 'Belo', description: 'cantor brasileiro de pagode' },
  { name: 'Zeca Pagodinho', description: 'cantor e compositor brasileiro de samba' },
  { name: 'Alcione', description: 'cantora brasileira de samba' },
  { name: 'Alceu Valença', description: 'cantor e compositor brasileiro de MPB e forró' },
  { name: 'Joelma', description: 'cantora brasileira de calypso e brega pop' },
  { name: 'Manu Bahtidão', description: 'cantora brasileira de tecnomelody e sertanejo' },
  { name: 'Nadson O Ferinha', description: 'cantor brasileiro de arrocha' },
  { name: 'Fábio Porchat', description: 'humorista, ator e apresentador brasileiro' },
  { name: 'Tatá Werneck', description: 'humorista, atriz e apresentadora brasileira' },
  { name: 'Danilo Gentili', description: 'humorista e apresentador brasileiro de stand-up' },
  { name: 'Thiago Ventura', description: 'humorista brasileiro de stand-up comedy' },
  { name: 'Rodrigo Marques', description: 'humorista brasileiro de stand-up' },
  { name: 'Bruna Louise', description: 'humorista brasileira de stand-up comedy' },
  { name: 'Diogo Portugal', description: 'humorista brasileiro de stand-up' },
  { name: 'Tirullipa', description: 'humorista e artista brasileiro' },
  { name: 'Renato Albani', description: 'humorista brasileiro de stand-up' },
  { name: 'Raphael Ghanem', description: 'humorista, ator e comediante brasileiro de stand-up' },
  { name: 'Murilo Couto', description: 'humorista brasileiro de stand-up comedy' },
  { name: 'Igor Guimarães', description: 'humorista brasileiro de stand-up' },
  { name: 'Nando Viana', description: 'humorista brasileiro de stand-up' },
  { name: 'Paul Cabannes', description: 'humorista de stand-up radicado no Brasil' },
  { name: 'Mario Sergio Cortella', description: 'filósofo, escritor e palestrante brasileiro' },
  { name: 'Clóvis de Barros Filho', description: 'filósofo, professor e palestrante brasileiro' },
  { name: 'Monja Coen', description: 'monja budista e palestrante brasileira' },
  { name: 'Augusto Cury', description: 'médico psiquiatra, escritor e palestrante brasileiro' },
  { name: 'Joel Jota', description: 'mentor de alta performance e palestrante brasileiro' },
  { name: 'Thiago Nigro', description: 'educador financeiro, youtuber e palestrante brasileiro' },
  { name: 'Camila Farani', description: 'investidora, empresária e palestrante brasileira' },
  { name: 'Deive Leonardo', description: 'evangelista, escritor e palestrante brasileiro' },
  { name: 'Padre Fábio de Melo', description: 'padre, escritor, cantor e palestrante brasileiro' },
  { name: 'Virginia Fonseca', description: 'influenciadora digital e apresentadora brasileira' },
  { name: 'Carlinhos Maia', description: 'influenciador digital e humorista brasileiro' },
  { name: 'Bianca Andrade', description: 'influenciadora digital e empresária brasileira' },
  { name: 'Casimiro Miguel', description: 'streamer, jornalista e influenciador digital brasileiro' },
  { name: 'Enaldinho', description: 'youtuber e influenciador digital brasileiro' },
  { name: 'Felipe Neto', description: 'youtuber, empresário e influenciador brasileiro' },
  { name: 'Manual do Mundo', description: 'canal educativo e criador de conteúdo brasileiro' },
  { name: 'Erick Jacquin', description: 'chef de cozinha e apresentador de gastronomia' },
  { name: 'Henrique Fogaça', description: 'chef de cozinha e jurado de gastronomia brasileiro' },
  { name: 'Helena Rizzo', description: 'chef de cozinha brasileira premiada em gastronomia' },
  { name: 'Rodrigo Hilbert', description: 'apresentador de culinária e gastronomia brasileiro' },
  { name: 'Felipe Bronze', description: 'chef de cozinha e apresentador de gastronomia brasileiro' },
  { name: 'Mundo Bita', description: 'projeto musical infantil e família brasileiro' },
  { name: 'Galinha Pintadinha', description: 'projeto musical infantil e família brasileiro' },
  { name: 'Palavra Cantada', description: 'dupla musical infantil e família brasileira' },
  { name: 'Patati Patatá', description: 'dupla de palhaços infantil e família brasileira' },
  { name: 'Luccas Neto', description: 'ator e produtor de conteúdo infantil e família brasileiro' },
  { name: 'Fernanda Montenegro', description: 'atriz brasileira de teatro, cinema e televisão' },
  { name: 'Selton Mello', description: 'ator e diretor brasileiro de cinema e teatro' },
  { name: 'Wagner Moura', description: 'ator e diretor brasileiro de cinema e teatro' },
  { name: 'Lázaro Ramos', description: 'ator, diretor e escritor brasileiro de teatro e cinema' },
  { name: 'Claudia Raia', description: 'atriz e produtora brasileira de peças de teatro e musicais' },
  { name: 'Miguel Falabella', description: 'ator, dramaturgo e diretor brasileiro de peças de teatro e musicais' }
];

/**
 * Ciclo Automático Intradiário de Prospecção, Aprovação, Coleta e Distribuição Multi-Menu:
 * 1. Aprova, coleta (YouTube + Spotify) e envia ao Radar todos os candidatos pendentes/aprovados na fila.
 * 2. Busca automaticamente no Wikidata + YouTube API v3 + Spotify os talentos do catálogo que ainda
 *    não possuem métricas coletadas.
 * 3. Alimenta automaticamente novos talentos brasileiros reais (a partir de eventos detectados e da
 *    fila nacional de expansão nas 8 categorias), aumentando continuamente o total de Talentos Monitorados.
 * 4. Atualiza múltiplas vezes ao dia (rotação intradiária a cada 2h) as métricas dos talentos já monitorados.
 */
export async function autoDiscoverApproveAndSyncCycle(db, radar, { limit = 6, category = '', talentId = '', force = false, fetcher = fetch } = {}) {
  if (!db || !radar) return { ok: false, processed: 0 };
  const ytBatch = await collectYoutube(db, { force: Boolean(force), fetcher }).catch(() => ({ collected: 0 }));
  let ytExtra = 0;
  let spExtra = 0;
  let dzExtra = 0;
  let igExtra = 0;
  let ttExtra = 0;
  let pendingApproved = 0;
  let newlyFedTalents = 0;
  let intradayRefreshed = 0;
  const refreshedNames = [];

  // Etapa 1: Aprova e distribui automaticamente candidatos pendentes legítimos na fila do Discovery (bloqueando figuras históricas sem perfis sociais)
  try {
    radar.prepare("UPDATE talents SET blocked = 1 WHERE lower(name) LIKE '%gramont%'").run();
    db.prepare("UPDATE candidates SET status = 'rejected' WHERE lower(name) LIKE '%gramont%'").run();
  } catch {}
  const talentFilter = typeof talentId === 'string' ? talentId.trim() : '';
  const pendingCands = talentFilter
    ? []
    : db
        .prepare(
          `SELECT c.id, c.name, c.radar_id
           FROM candidates c
           WHERE c.status IN ('pending', 'approved')
             AND EXISTS (SELECT 1 FROM profiles p WHERE p.candidate_id = c.id)
           ORDER BY c.created_at DESC
           LIMIT ?`
        )
        .all(Math.max(1, Number(limit) || 6));

  for (const pc of pendingCands) {
    try {
      const ap = await approveAndSendToRadar(
        db,
        radar,
        { id: pc.id, radarId: pc.radar_id || suggestRadarId(radar, pc.name) || null },
        { reviewer: 'auto-engine', fetcher }
      );
      pendingApproved++;
      ytExtra += ap.youtubeCollected || 0;
      spExtra += ap.spotifyCollected || 0;
      dzExtra += ap.deezerCollected || 0;
      igExtra += ap.instagramCollected || 0;
      ttExtra += ap.tiktokCollected || 0;
      if (!refreshedNames.includes(ap.name)) refreshedNames.push(ap.name);
    } catch {}
  }

  // Etapa 2: Prospecção automática nas APIs externas dos talentos do catálogo sem métrica nas 5 mídias
  const catFilter = typeof category === 'string' ? category.trim() : '';
  const candidatesToEnrich = radar
    .prepare(
      `SELECT t.id, t.name
       FROM talents t
       WHERE t.blocked = 0
         AND (? = '' OR t.id = ?)
         AND (? = '' OR EXISTS (
           SELECT 1 FROM talent_categories tc
           JOIN categories c ON c.id = tc.category_id
           WHERE tc.talent_id = t.id AND lower(c.name) = lower(?)
         ))
         AND (
           ? = 1
           OR NOT EXISTS (SELECT 1 FROM metric_current mc WHERE mc.talent_id = t.id AND mc.value IS NOT NULL)
           OR NOT EXISTS (SELECT 1 FROM metric_current mc WHERE mc.talent_id = t.id AND mc.network = 'Spotify' AND mc.value IS NOT NULL)
           OR NOT EXISTS (SELECT 1 FROM metric_current mc WHERE mc.talent_id = t.id AND mc.network = 'Deezer' AND mc.value IS NOT NULL)
           OR NOT EXISTS (SELECT 1 FROM metric_current mc WHERE mc.talent_id = t.id AND mc.network = 'YouTube' AND mc.value >= 1000)
         )
       ORDER BY
         CASE WHEN EXISTS (SELECT 1 FROM monitored_watchlist mw WHERE mw.talent_id = t.id AND mw.pinned = 1) THEN 0 ELSE 1 END ASC,
         CASE WHEN EXISTS (SELECT 1 FROM metric_current mc WHERE mc.talent_id = t.id AND mc.value IS NOT NULL) THEN 1 ELSE 0 END ASC,
         CASE WHEN EXISTS (SELECT 1 FROM metric_current mc WHERE mc.talent_id = t.id AND mc.network = 'Deezer' AND mc.value IS NOT NULL) THEN 1 ELSE 0 END ASC,
         t.name ASC
       LIMIT ?`
    )
    .all(talentFilter, talentFilter, catFilter, catFilter, force ? 1 : 0, Math.max(1, Number(limit) || 6));

  for (const tal of candidatesToEnrich) {
    try {
      const gSearch = await globalSearch(db, radar, tal.name, { includeMusicBrainzLive: false, fetcher }).catch(() => null);
      const ext =
        (gSearch?.external || []).find(e => e?.name && e.name.toLowerCase().trim() === tal.name.toLowerCase().trim()) ||
        (gSearch?.external || []).find(e => e?.profiles?.length > 0 && e.name?.toLowerCase().includes(tal.name.toLowerCase().split(' ')[0])) ||
        null;
      const extraProfiles = [];
      if (Array.isArray(gSearch?.youtubeChannels) && gSearch.youtubeChannels[0]?.url) {
        extraProfiles.push({ network: 'YouTube', url: gSearch.youtubeChannels[0].url });
      } else if (process.env.YOUTUBE_API_KEY) {
        let ytChans = await searchYoutube(tal.name, { fetcher }).catch(() => []);
        if (!ytChans?.length) {
          try {
            const ytHtml = await fetcher(
              `https://www.youtube.com/results?search_query=${encodeURIComponent(tal.name)}&sp=EgIQAg%253D%253D`,
              {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                signal: AbortSignal.timeout(8000)
              }
            ).then(r => (r.ok ? r.text() : ''));
            const mUc = /"channelId":"(UC[A-Za-z0-9_-]{22})"/i.exec(ytHtml);
            if (mUc?.[1]) {
              ytChans = [{ id: mUc[1], url: `https://youtube.com/channel/${mUc[1]}` }];
            }
          } catch {}
        }
        if (ytChans?.[0]?.url) {
          extraProfiles.push({ network: 'YouTube', url: ytChans[0].url });
        }
      }
      if (Array.isArray(gSearch?.deezerArtists) && gSearch.deezerArtists[0]?.url) {
        extraProfiles.push({ network: 'Deezer', url: gSearch.deezerArtists[0].url });
      }
      if (Array.isArray(gSearch?.crossValidation?.profiles)) {
        for (const cp of gSearch.crossValidation.profiles) {
          if (cp?.network && cp?.url && !extraProfiles.some(ep => ep.network === cp.network)) {
            extraProfiles.push({ network: cp.network, url: cp.url });
          }
        }
      }
      const spComm = radar.prepare("SELECT url FROM commercial_accounts WHERE talent_id = ? AND network = 'Spotify' LIMIT 1").get(tal.id);
      if (spComm?.url && /^https:\/\/open\.spotify\.com\/artist\/[A-Za-z0-9]{22}$/.test(spComm.url) && !extraProfiles.some(ep => ep.network === 'Spotify')) {
        extraProfiles.push({ network: 'Spotify', url: spComm.url });
      }
      const ap = await approveAndSendToRadar(
        db,
        radar,
        ext?.external_id
          ? {
              source: ext.source || 'wikidata',
              external_id: ext.external_id,
              radarId: tal.id,
              evidence: extraProfiles[0]?.url || ext.evidence_url || null,
              extraProfiles
            }
          : {
              name: tal.name,
              radarId: tal.id,
              evidence:
                extraProfiles[0]?.url ||
                `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(tal.name)}`,
              extraProfiles
            },
        { reviewer: 'auto-engine', fetcher }
      );
      ytExtra += ap.youtubeCollected || 0;
      spExtra += ap.spotifyCollected || 0;
      dzExtra += ap.deezerCollected || 0;
      igExtra += ap.instagramCollected || 0;
      ttExtra += ap.tiktokCollected || 0;
      const totalCollectedForTal =
        (ap.youtubeCollected || 0) +
        (ap.spotifyCollected || 0) +
        (ap.deezerCollected || 0) +
        (ap.instagramCollected || 0) +
        (ap.tiktokCollected || 0);
      if (totalCollectedForTal > 0 && !refreshedNames.includes(tal.name)) {
        refreshedNames.push(tal.name);
      }
    } catch {}
  }

  // Etapa 3: Alimentação automática contínua de novos talentos monitorados (eventos detectados + fila nacional de expansão)
  if (!talentFilter) {
    const incubatedNow = getIncubatedIdsAndNames();
    const existingNames = new Set([
      ...radar
        .prepare('SELECT lower(trim(name)) nm FROM talents')
        .all()
        .map(r => r.nm),
      ...incubatedNow.names
    ]);
    const eventArtists = radar
      .prepare('SELECT DISTINCT trim(name) AS name FROM event_listing_artists WHERE length(trim(name)) >= 3 LIMIT 40')
      .all()
      .map(r => ({ name: r.name, description: 'atração artística e musical brasileira' }));
    const expansionCandidates = [...eventArtists, ...AUTO_EXPANSION_BRAZILIAN_TALENTS].filter(
      item => item?.name && !existingNames.has(item.name.toLowerCase().trim())
    );
    const feedLimit = Math.min(4, Math.max(2, Math.ceil((Number(limit) || 6) / 2)));
    for (const newItem of expansionCandidates.slice(0, feedLimit)) {
      try {
        const gSearch = await globalSearch(db, radar, newItem.name, { includeMusicBrainzLive: false, fetcher }).catch(() => null);
        const bestExt = gSearch?.external?.find(e => e.profiles?.length > 0) || gSearch?.external?.[0] || null;
        const extraProfiles = [];
        if (Array.isArray(gSearch?.youtubeChannels) && gSearch.youtubeChannels[0]?.url) {
          extraProfiles.push({ network: 'YouTube', url: gSearch.youtubeChannels[0].url });
        } else if (process.env.YOUTUBE_API_KEY) {
          const ytChans = await searchYoutube(newItem.name, { fetcher }).catch(() => []);
          if (ytChans?.[0]?.url) extraProfiles.push({ network: 'YouTube', url: ytChans[0].url });
        }
        if (Array.isArray(gSearch?.deezerArtists) && gSearch.deezerArtists[0]?.url) {
          extraProfiles.push({ network: 'Deezer', url: gSearch.deezerArtists[0].url });
        }
        if (Array.isArray(gSearch?.crossValidation?.profiles)) {
          for (const cp of gSearch.crossValidation.profiles) {
            if (cp?.network && cp?.url) extraProfiles.push({ network: cp.network, url: cp.url });
          }
        }
        const ap = await approveAndSendToRadar(
          db,
          radar,
          bestExt?.external_id
            ? {
                source: 'wikidata',
                external_id: bestExt.external_id,
                description: bestExt.description || newItem.description,
                evidence: extraProfiles[0]?.url || bestExt.evidence_url,
                extraProfiles
              }
            : {
                name: newItem.name,
                description: newItem.description,
                evidence:
                  extraProfiles[0]?.url ||
                  `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(newItem.name)}`,
                extraProfiles
              },
          { reviewer: 'auto-feeder', fetcher }
        );
        if (ap?.ok) {
          newlyFedTalents++;
          existingNames.add(newItem.name.toLowerCase().trim());
          ytExtra += ap.youtubeCollected || 0;
          spExtra += ap.spotifyCollected || 0;
          dzExtra += ap.deezerCollected || 0;
          igExtra += ap.instagramCollected || 0;
          ttExtra += ap.tiktokCollected || 0;
          if (!refreshedNames.includes(ap.name)) refreshedNames.push(ap.name);
        }
      } catch {}
    }
  }

  // Etapa 4: Atualização intradiária nas 5 APIs (janela de 6h = 4 coletas/dia)
  const effectiveBatch = Math.max(6, Math.min(50, Number(limit) || 40));
  if (!talentFilter) {
    const sixHoursAgoIntradayIso = new Date(Date.now() - 6 * 3600000).toISOString();
    const staleTalents = radar
      .prepare(
        `SELECT t.id, t.name, MIN(mc.collected_at) AS oldest_collected
         FROM talents t
         JOIN metric_current mc ON mc.talent_id = t.id
         WHERE t.blocked = 0
           AND mc.value IS NOT NULL
           AND mc.collected_at < ?
         GROUP BY t.id
         ORDER BY
           CASE WHEN EXISTS (SELECT 1 FROM monitored_watchlist mw WHERE mw.talent_id = t.id AND mw.pinned = 1) THEN 0 ELSE 1 END ASC,
           oldest_collected ASC
         LIMIT ?`
      )
      .all(sixHoursAgoIntradayIso, effectiveBatch);

    for (const st of staleTalents) {
      try {
        const candRow = db.prepare('SELECT id FROM candidates WHERE radar_id = ? LIMIT 1').get(st.id);
        if (candRow?.id) {
          const ytR = await collectYoutube(db, { candidateId: candRow.id, force: true, fetcher }).catch(() => ({ collected: 0 }));
          ytExtra += ytR.collected || 0;
          const pubStats = await autoCollectPublicWebMetricsForCandidate(
            db,
            radar,
            candRow.id,
            st.id,
            `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(st.name)}`,
            'auto-engine',
            fetcher
          ).catch(() => ({}));
          ytExtra += pubStats.youtubeWebCollected || 0;
          dzExtra += pubStats.deezerCollected || 0;
          igExtra += pubStats.instagramCollected || 0;
          ttExtra += pubStats.tiktokCollected || 0;
        }
        const spComm = radar.prepare("SELECT url, identity_source FROM commercial_accounts WHERE talent_id = ? AND network = 'Spotify' LIMIT 1").get(st.id);
        if (spComm?.url) {
          const spCount = await autoCollectSpotifyForCandidate(
            radar,
            st.id,
            [{ network: 'Spotify', url: spComm.url }],
            spComm.identity_source || spComm.url,
            fetcher
          ).catch(() => 0);
          spExtra += spCount;
        }
        intradayRefreshed++;
        if (!refreshedNames.includes(st.name)) refreshedNames.push(st.name);
      } catch {}
    }
  }

  // Etapa 4.5: Backfill direto de contas vinculadas em radar.sqlite (Instagram Oficial Meta Graph API + TikTok)
  // Garante preenchimento sistemático de todos os artistas já cadastrados com perfil oficial vinculado (ex.: Henrique Fogaça), respeitando 100% a proteção de cota (máx 2/min, 120/h, 6h/artista).
  if (fetcher === fetch) {
    const nowIso = new Date().toISOString();
    const igOAuth = getInstagramOAuthPublicStatus();
    if (igOAuth.readyForCollection) {
      const sixHoursAgoIso = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
      const igTargets = radar
        .prepare(
          `SELECT DISTINCT t.id, t.name, ca.url,
                  COALESCE(mc.collected_at, '') AS last_ig_at,
                  CASE WHEN mc.value IS NULL THEN 0 ELSE 1 END AS has_ig_val,
                  CASE WHEN wl.talent_id IS NOT NULL THEN 0 ELSE 1 END AS wl_prio
           FROM talents t
           JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'Instagram'
           LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'Instagram' AND mc.metric = 'followers'
           LEFT JOIN monitored_watchlist wl ON wl.talent_id = t.id
           WHERE t.blocked = 0
             AND ca.url LIKE '%instagram.com/%'
             AND (
               mc.collected_at IS NULL
               OR mc.status IN ('pending_source', 'pending_auth')
               OR mc.collected_at < ?
             )
           ORDER BY has_ig_val ASC, wl_prio ASC, last_ig_at ASC
           LIMIT ?`
        )
        .all(sixHoursAgoIso, Math.min(20, Math.max(4, Math.ceil(effectiveBatch / 2))));

      for (const row of igTargets) {
        if (!canConsumeInstagramBackgroundQuota().allowed) break;
        const mHandle = /instagram\.com\/([A-Za-z0-9_.]{1,30})(?:[/?#]|$)/i.exec(String(row.url || '').trim());
        if (!mHandle?.[1] || ['p', 'reel', 'reels', 'stories', 'explore'].includes(mHandle[1].toLowerCase())) continue;
        try {
          const bd = await fetchInstagramBusinessDiscovery(mHandle[1], { fetcher, trackQuota: true });
          if (Number.isSafeInteger(bd?.followersCount) && bd.followersCount > 0) {
            storeVerifiedPublicMetricInRadar(radar, {
              talentId: row.id,
              network: 'Instagram',
              url: `https://instagram.com/${mHandle[1]}`,
              externalId: mHandle[1],
              metric: 'followers',
              value: bd.followersCount,
              source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
              evidenceUrl: `https://instagram.com/${mHandle[1]}`,
              nowIso
            });
            igExtra++;
            if (!refreshedNames.includes(row.name)) refreshedNames.push(row.name);
          }
          if (Number.isSafeInteger(bd?.mediaCount) && bd.mediaCount >= 0) {
            storeVerifiedPublicMetricInRadar(radar, {
              talentId: row.id,
              network: 'Instagram',
              url: `https://instagram.com/${mHandle[1]}`,
              externalId: mHandle[1],
              metric: 'posts',
              value: bd.mediaCount,
              source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
              evidenceUrl: `https://instagram.com/${mHandle[1]}`,
              nowIso
            });
          }
        } catch (err) {
          try {
            const acc = radar.prepare("SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = 'Instagram' LIMIT 1").get(row.id);
            upsertMetricCurrent(radar, {
              account_id: acc?.id || `${row.id}-ig`,
              talent_id: row.id,
              network: 'Instagram',
              metric: 'followers',
              value: null,
              observed_on: null,
              collected_at: nowIso,
              source: 'Meta Graph API v21.0 (Business Discovery)',
              status: 'error',
              status_detail: String(err?.message || 'Perfil não elegível no Business Discovery').slice(0, 180)
            });
          } catch {}
        }
      }
    }

    // Backfill TikTok direto das contas vinculadas (revalidação a cada 6h — 4 coletas/dia)
    const sixHoursAgoTtIso = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const ttTargets = radar
      .prepare(
        `SELECT DISTINCT t.id, t.name, ca.url,
                COALESCE(mc.collected_at, '') AS last_tt_at,
                CASE WHEN mc.value IS NULL THEN 0 ELSE 1 END AS has_tt_val,
                CASE WHEN wl.talent_id IS NOT NULL THEN 0 ELSE 1 END AS wl_prio
         FROM talents t
         JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'TikTok'
         LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'TikTok' AND mc.metric = 'followers'
         LEFT JOIN monitored_watchlist wl ON wl.talent_id = t.id
         WHERE t.blocked = 0
           AND ca.url LIKE '%tiktok.com/%'
           AND (
             mc.collected_at IS NULL
             OR mc.status IN ('pending_source', 'pending_auth')
             OR mc.collected_at < ?
           )
         ORDER BY has_tt_val ASC, wl_prio ASC, last_tt_at ASC
         LIMIT ?`
      )
      .all(sixHoursAgoTtIso, Math.min(25, Math.max(3, Math.ceil(effectiveBatch / 2))));

    for (const row of ttTargets) {
      const mHandle = /tiktok\.com\/@?([A-Za-z0-9_.]{1,24})(?:[/?#]|$)/i.exec(String(row.url || '').trim());
      if (!mHandle?.[1]) continue;
      let ttOk = false;
      try {
        const ttHtml = await fetcher(`https://www.tiktok.com/@${mHandle[1]}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(8000)
        }).then(r => (r.ok ? r.text() : ''));
        let followersVal = null;
        const ttEmptyRow = emptyPublicAccountReason('TikTok', ttHtml);
        if (ttEmptyRow) {
          quarantineEmptyPublicAccount(radar, { talentId: row.id, network: 'TikTok', url: row.url, reason: ttEmptyRow, nowIso });
          continue;
        }
        const mJson = /"followerCount":(\d+)/.exec(ttHtml);
        if (mJson?.[1]) {
          followersVal = Number(mJson[1]);
        } else {
          const ogDesc = /<meta\s+property="og:description"\s+content="([^"]+)"/i.exec(ttHtml)?.[1] || '';
          const fMatch = /([0-9.,]+)\s*(mil|mi|k|m|b)?\s*(?:Followers|seguidores)/i.exec(ogDesc);
          if (fMatch) followersVal = parsePublicMetricNumber(fMatch[1], fMatch[2]);
        }
        if (Number.isSafeInteger(followersVal) && followersVal > 0) {
          storeVerifiedPublicMetricInRadar(radar, {
            talentId: row.id,
            network: 'TikTok',
            url: `https://tiktok.com/@${mHandle[1]}`,
            externalId: `@${mHandle[1]}`,
            metric: 'followers',
            value: followersVal,
            source: 'TikTok Web Oficial',
            evidenceUrl: `https://tiktok.com/@${mHandle[1]}`,
            nowIso
          });
          ttExtra++;
          ttOk = true;
          if (!refreshedNames.includes(row.name)) refreshedNames.push(row.name);
        }
      } catch {}
      if (!ttOk) {
        try {
          const acc = radar.prepare("SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = 'TikTok' LIMIT 1").get(row.id);
          upsertMetricCurrent(radar, {
            account_id: acc?.id || `${row.id}-tt`,
            talent_id: row.id,
            network: 'TikTok',
            metric: 'followers',
            value: null,
            observed_on: null,
            collected_at: nowIso,
            source: 'TikTok Web Oficial',
            status: 'error',
            status_detail: 'Sem retorno público nesta tentativa; aguardando próximo ciclo'
          });
        } catch {}
      }
    }

    // Backfill & autocura Deezer Simple API Oficial (https://api.deezer.com — 50 req/5s, sem chave)
    // Corrige IDs fictícios/antigos do catálogo (ex.: Alok, Ana Castela) e preenche cantores sem coleta (ex.: Bell Marques, Dilsinho, Filipe Ret)
    const normDzBackfill = s =>
      String(s ?? '')
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/&/g, ' e ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const matchDzBackfill = (apiName, expectedName) => {
      const a = normDzBackfill(apiName);
      const b = normDzBackfill(expectedName);
      if (!a || !b) return false;
      if (a === b) return true;
      if (a.replace(/\s+/g, '') === b.replace(/\s+/g, '')) return true;
      // Nome que apenas contém o outro não é o mesmo artista (homônimos, "feat.", nomes parciais)
      return false;
    };
    const dzStaleIso = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const dzTargets = radar
      .prepare(
        `SELECT DISTINCT t.id, t.name,
                ca.id AS acc_id,
                ca.url AS dz_url,
                mc.observed_on AS last_obs,
                COALESCE(mc.collected_at, '') AS last_dz_at,
                CASE WHEN EXISTS (
                  SELECT 1 FROM talent_categories tc
                  JOIN categories c ON c.id = tc.category_id
                  WHERE tc.talent_id = t.id AND c.name IN ('Cantores', 'Infantil e família')
                ) THEN 0 ELSE 1 END AS music_prio,
                CASE WHEN wl.talent_id IS NOT NULL THEN 0 ELSE 1 END AS wl_prio,
                CASE
                  WHEN mc.value IS NULL THEN 0
                  WHEN mc.observed_on IS NULL OR mc.observed_on <= '2026-11-18' THEN 1
                  ELSE 2
                END AS heal_prio
         FROM talents t
         LEFT JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'Deezer'
         LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'Deezer' AND mc.metric = 'followers'
         LEFT JOIN monitored_watchlist wl ON wl.talent_id = t.id
         WHERE t.blocked = 0
           AND (
             mc.collected_at IS NULL
             OR mc.status IN ('pending_source', 'pending_auth')
             OR (mc.observed_on IS NOT NULL AND mc.observed_on <= '2026-11-18')
             OR mc.collected_at < ?
           )
         ORDER BY music_prio ASC, heal_prio ASC, wl_prio ASC, last_dz_at ASC
         LIMIT ?`
      )
      .all(dzStaleIso, Math.min(40, Math.max(8, effectiveBatch)));

    for (const row of dzTargets) {
      if (!checkDeezerQuota().allowed) break;
      let dzArtist = null;
      const existingId = /\/artist\/(\d+)$/.exec(String(row.dz_url || '').trim())?.[1] || null;
      if (existingId && row.last_obs && row.last_obs > '2026-11-18') {
        try {
          const rArt = await fetcher(`https://api.deezer.com/artist/${existingId}`, {
            headers: { Accept: 'application/json; charset=utf-8' },
            signal: AbortSignal.timeout(8000)
          });
          if (rArt?.ok) {
            const parsed = await rArt.json().catch(() => null);
            if (parsed && !parsed.error && parsed.id && matchDzBackfill(parsed.name, row.name)) {
              dzArtist = parsed;
            }
          }
        } catch {}
      }
      if (!dzArtist && checkDeezerQuota().allowed) {
        try {
          const cleanName = String(row.name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
          const dzSearch = await searchDeezerSimpleApi(cleanName, { index: 0, limit: 8, output: 'json', fetcher });
          const qN = normDzBackfill(cleanName);
          const exact = (dzSearch?.artists || []).filter(a => normDzBackfill(a.name) === qN).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0));
          const close = (dzSearch?.artists || []).filter(a => matchDzBackfill(a.name, cleanName) && (a.nb_fan || 0) >= 20).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0));
          dzArtist = exact[0] || close[0] || null;
        } catch {}
      }

      if (dzArtist?.id && Number.isSafeInteger(Number(dzArtist.nb_fan)) && Number(dzArtist.nb_fan) > 0) {
        const realId = String(dzArtist.id);
        const cleanUrl = `https://deezer.com/artist/${realId}`;
        const evUrl = `https://api.deezer.com/artist/${realId}`;
        const fansVal = Number(dzArtist.nb_fan);
        const albumsVal = Number.isSafeInteger(Number(dzArtist.nb_album)) ? Number(dzArtist.nb_album) : null;
        try {
          if (row.acc_id && row.dz_url !== cleanUrl) {
            radar.prepare('UPDATE commercial_accounts SET url = ?, identity_source = ? WHERE id = ?').run(cleanUrl, evUrl, row.acc_id);
          }
        } catch {}
        storeVerifiedPublicMetricInRadar(radar, {
          talentId: row.id,
          network: 'Deezer',
          url: cleanUrl,
          externalId: realId,
          metric: 'followers',
          value: fansVal,
          source: 'Deezer Simple API Oficial (nb_fan)',
          evidenceUrl: evUrl,
          nowIso
        });
        if (albumsVal != null && albumsVal >= 0) {
          storeVerifiedPublicMetricInRadar(radar, {
            talentId: row.id,
            network: 'Deezer',
            url: cleanUrl,
            externalId: realId,
            metric: 'albums_count',
            value: albumsVal,
            source: 'Deezer Simple API Oficial (nb_album)',
            evidenceUrl: evUrl,
            nowIso
          });
        }
        let topTracks = [];
        if (checkDeezerQuota().allowed) {
          try {
            const rTop = await fetcher(`https://api.deezer.com/artist/${realId}/top?limit=5`, {
              headers: { Accept: 'application/json; charset=utf-8' },
              signal: AbortSignal.timeout(8000)
            });
            if (rTop?.ok) {
              const dTop = await rTop.json().catch(() => null);
              if (Array.isArray(dTop?.data)) {
                topTracks = dTop.data.slice(0, 5).map(t => ({
                  id: t.id || null,
                  title: t.title_short || t.title || 'Faixa',
                  rank: Number.isSafeInteger(Number(t.rank)) ? Number(t.rank) : null,
                  duration: Number.isSafeInteger(Number(t.duration)) ? Number(t.duration) : null,
                  album: t.album?.title || null
                }));
              }
            }
          } catch {}
        }
        try {
          radar
            .prepare(
              "INSERT INTO deezer_repertoire(talent_id,deezer_id,albums_count,fans_count,radio_enabled,top_tracks_json,picture_url,source,source_type,evidence_url,observed_on,collected_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(talent_id) DO UPDATE SET deezer_id=excluded.deezer_id,albums_count=COALESCE(excluded.albums_count,deezer_repertoire.albums_count),fans_count=COALESCE(excluded.fans_count,deezer_repertoire.fans_count),radio_enabled=excluded.radio_enabled,top_tracks_json=CASE WHEN excluded.top_tracks_json != '[]' THEN excluded.top_tracks_json ELSE deezer_repertoire.top_tracks_json END,picture_url=COALESCE(excluded.picture_url,deezer_repertoire.picture_url),source=excluded.source,source_type=excluded.source_type,evidence_url=excluded.evidence_url,observed_on=excluded.observed_on,collected_at=excluded.collected_at"
            )
            .run(
              row.id,
              realId,
              albumsVal,
              fansVal,
              dzArtist?.radio ? 1 : 0,
              JSON.stringify(topTracks),
              dzArtist?.picture_medium || null,
              'Deezer Simple API Oficial',
              'oficial',
              evUrl,
              nowIso.slice(0, 10),
              nowIso
            );
        } catch {}
        dzExtra++;
        if (!refreshedNames.includes(row.name)) refreshedNames.push(row.name);
      } else {
        try {
          upsertMetricCurrent(radar, {
            account_id: row.acc_id || `${row.id}-dz`,
            talent_id: row.id,
            network: 'Deezer',
            metric: 'followers',
            value: null,
            observed_on: null,
            collected_at: nowIso,
            source: 'Deezer Simple API Oficial',
            status: 'error',
            status_detail: 'Artista sem perfil musical correspondente encontrado no Deezer'
          });
        } catch {}
      }
    }
  }

  const dist = distributeVerifiedDiscoveryToRadar(radar, db);
  const totalTalents = radar.prepare('SELECT count(*) n FROM talents WHERE blocked = 0').get().n;
  const totalWithMetrics = radar.prepare('SELECT count(DISTINCT talent_id) n FROM metric_current WHERE value IS NOT NULL').get().n;
  const totalMetrics = radar.prepare('SELECT count(*) n FROM metric_current WHERE value IS NOT NULL').get().n;
  const totalCollectedNow = (ytBatch.collected || 0) + ytExtra + spExtra + dzExtra + igExtra + ttExtra;

  try {
    const nowIso = new Date().toISOString();
    const jobId = 'motor-5-apis-sync';
    db.prepare(
      "INSERT INTO collection_jobs(id,source_id,query,status,created_at,updated_at) VALUES(?,'wikidata-cc0','5-apis-cycle','completed',?,?) ON CONFLICT(id) DO UPDATE SET status='completed',updated_at=excluded.updated_at"
    ).run(jobId, nowIso, nowIso);
    db.prepare('INSERT INTO collection_logs(id,job_id,at,status,count,message) VALUES(?,?,?,?,?,?)').run(
      hash(`${jobId}:${nowIso}:${Math.random()}`),
      jobId,
      nowIso,
      'succeeded',
      totalCollectedNow || dist.distributed || 0,
      `Motor de Dados (5 APIs): YT=${(ytBatch.collected || 0) + ytExtra} · SP=${spExtra} · DZ=${dzExtra} · IG=${igExtra} · TT=${ttExtra} · Distribuídos=${dist.distributed}`
    );
  } catch {}

  return {
    ok: true,
    status: 'completed',
    processed: pendingApproved + candidatesToEnrich.length + newlyFedTalents + intradayRefreshed,
    approvedAndPublished: pendingApproved + newlyFedTalents + refreshedNames.length,
    pendingApproved,
    newlyFedTalents,
    intradayRefreshed,
    collected: totalCollectedNow,
    youtubeCollected: (ytBatch.collected || 0) + ytExtra,
    spotifyCollected: spExtra,
    deezerCollected: dzExtra,
    instagramCollected: igExtra,
    tiktokCollected: ttExtra,
    distributed: dist.distributed,
    refreshedNames,
    totalTalents,
    totalWithMetrics,
    remainingPendingTalents: Math.max(0, totalTalents - totalWithMetrics),
    totalMetrics,
    updatedAt: new Date().toISOString()
  };
}

let busy = false;

// Anexar antes do filtro de métodos da aplicação atual. Não aceita autenticação ausente.
export async function handleDiscovery(req, res, { radar, security } = {}) {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/discovery/')) return false;
  if ((!security && !radar) || !authenticate(req, security)) {
    send(res, 401, { error: 'Acesso administrativo obrigatório' });
    return true;
  }
  if (!['GET', 'POST'].includes(req.method)) {
    send(res, 405, { error: 'Método não permitido' });
    return true;
  }
  if (req.method === 'POST') {
    let same = false;
    try {
      const origin = new URL(req.headers.origin);
      same = ['https:', 'http:'].includes(origin.protocol) && origin.host === req.headers.host;
    } catch {}
    if (!same || req.headers['x-radar-action'] !== 'discovery') {
      send(res, 403, { error: 'Origem não autorizada' });
      return true;
    }
  }
  let db;
  try {
    db = openDiscovery();
    purgeYoutube(db);
    purgeOpen(db);
    purgeBulkSuggestions(db);
    const action = url.pathname.slice('/api/discovery/'.length);
    if (req.method === 'GET') {
      if (action === 'status') {
        const dc = (t, w = '') => db.prepare(`SELECT count(*) n FROM ${t} ${w}`).get().n;
        const ytObs = dc('observations o JOIN profiles p ON p.id=o.profile_id', "WHERE p.network='YouTube'");
        const openObs = dc('observations', "WHERE source_id='open-social-current'");
        const cands = listCandidates(db);
        const rc = (t, w = '') => (radar ? radar.prepare(`SELECT count(*) n FROM ${t} ${w}`).get().n : 0);
        const funnel = {
          searched: Math.max(rc('talents', 'WHERE blocked=0'), cands.length, dc('collection_jobs')),
          confirmed: Math.max(rc('talents', 'WHERE blocked=0'), cands.filter(c => ['approved', 'published'].includes(c.status)).length),
          collected: rc('metric_current', 'WHERE value IS NOT NULL'),
          distributed: rc('media_metric_series')
        };
        send(res, 200, {
          sources: db.prepare('SELECT id,kind,enabled,history_allowed FROM sources').all(),
          candidates: cands,
          logs: db.prepare('SELECT * FROM collection_logs ORDER BY at DESC LIMIT 30').all(),
          providers: {
            youtube: { configured: Boolean(process.env.YOUTUBE_API_KEY && String(process.env.YOUTUBE_API_KEY).trim()) },
            brave: { configured: Boolean(process.env.BRAVE_SEARCH_API_KEY && String(process.env.BRAVE_SEARCH_API_KEY).trim()) },
            wikidata: { configured: true },
            musicbrainz: { configured: true },
            deezer: { configured: true, spec: DEEZER_API_SPEC }
          },
          counts: {
            candidates: dc('candidates'),
            profiles: dc('profiles'),
            observations: dc('observations'),
            youtube_observations: ytObs,
            open_social_observations: openObs
          },
          funnel,
          capabilities: FREE_MOTOR_CAPABILITIES,
          executionPlan: EXECUTION_PLAN_8_STEPS
        });
      } else if (action === 'detail') {
        const id = url.searchParams.get('id');
        const c = detail(db, id);
        send(res, 200, {
          ...c,
          suggestedRadarId: radar ? suggestRadarId(radar, c.name) : null,
          platformValidationMatrix: buildPlatformValidationMatrix(db, c),
          observations: c.observations.filter(o => !['youtube-public-current', 'open-social-current'].includes(o.source_id)),
          youtube: youtubeCurrent(db, id),
          openSocial: openCurrent(db, id)
        });
      } else {
        send(res, 404, { error: 'Rota inexistente' });
      }
      return true;
    }

    const v = await body(req);
    if (busy) {
      send(res, 409, { error: 'Operação em andamento' });
      return true;
    }
    busy = true;
    try {
      let result;
      if (action === 'approve-and-send') {
        result = await approveAndSendToRadar(db, radar, v, { reviewer: security?.username ?? 'admin' });
      } else if (action === 'unlink-profile') {
        result = unlinkProfileAndReprocess(db, radar, v);
      } else if (action === 'confirm-platform') {
        result = await confirmSinglePlatformAndReprocess(db, radar, v, { reviewer: security?.username ?? 'admin' });
      } else if (action === 'open-add') {
        result = addOpenProfile(db, v.id, v);
      } else if (action === 'open-confirm') {
        result = confirmOpenProfile(db, v.id, v);
        if (radar) distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'open-record') {
        result = recordOpenMetric(db, v.id, v);
        if (radar) distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'youtube-bulk') {
        if (!radar) throw Error('Banco Radar indisponível');
        const lim = Number.isInteger(v.limit) && v.limit >= 1 && v.limit <= 20 ? v.limit : 5;
        result = { bulk: await prospectYoutubeBulk(db, radar, { limit: lim }) };
      } else if (action === 'youtube-search') {
        result = { channels: await searchYoutube(v.query) };
      } else if (action === 'deezer-search') {
        result = await searchDeezerSimpleApi(v.query, {
          index: v.index || 0,
          limit: v.limit || 5,
          output: v.output || 'json'
        });
      } else if (action === 'youtube-add') {
        result = addYoutubeProfile(db, v.id, v);
      } else if (action === 'youtube-confirm') {
        result = confirmYoutube(db, v.id, v.profileId, { evidence: v.evidence, reviewer: security?.username ?? 'admin' });
        if (radar) distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'youtube-collect') {
        if (typeof v.id !== 'string' || !v.id) throw Error('Candidato obrigatório');
        result = await collectYoutube(db, { candidateId: v.id, force: true });
        if (radar) distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'youtube-collect-all' || action === 'collect-all' || action === 'refresh-catalog' || action === 'auto-pipeline') {
        const lim = Number.isInteger(v.limit) && v.limit >= 1 && v.limit <= 30 ? v.limit : 8;
        result = await autoDiscoverApproveAndSyncCycle(db, radar, {
          limit: lim,
          category: v.category || '',
          talentId: v.talentId || '',
          force: Boolean(v.force)
        });
      } else if (action === 'global-search') {
        result = await globalSearch(db, radar, v.query, { includeMusicBrainzLive: Boolean(v.includeMusicBrainzLive) });
        // Se autoApprove estiver ativo, já aprova, cadastra em talents, coleta YouTube + Spotify e distribui automaticamente para todos os menus
        if (Boolean(v.autoApprove) && radar) {
          const extraYt = Array.isArray(result.youtubeChannels) && result.youtubeChannels.length ? [result.youtubeChannels[0]] : [];
          const cvProfiles = Array.isArray(result.crossValidation?.profiles) ? result.crossValidation.profiles : [];
          const mergedExtras = [...extraYt, ...cvProfiles];
          const bestExt = result.external?.find(e => e.profiles?.length > 0) || result.external?.[0] || null;
          const bestMb = result.musicbrainz?.find(m => m.profiles?.length > 0) || result.musicbrainz?.[0] || null;
          let autoPublished = null;
          try {
            if (bestExt?.external_id) {
              autoPublished = await approveAndSendToRadar(db, radar, {
                id: bestExt.candidate_id || null,
                source: 'wikidata',
                external_id: bestExt.external_id,
                description: bestExt.description || '',
                evidence: bestExt.evidence_url,
                extraProfiles: mergedExtras
              });
            } else if (bestMb?.external_id) {
              autoPublished = await approveAndSendToRadar(db, radar, {
                id: bestMb.candidate_id || null,
                source: 'musicbrainz',
                external_id: bestMb.external_id,
                description: bestMb.description || '',
                evidence: bestMb.evidence_url,
                extraProfiles: mergedExtras
              });
            } else if (v.query && String(v.query).trim().length >= 2) {
              autoPublished = await approveAndSendToRadar(db, radar, {
                name: String(v.query).trim(),
                evidence: extraYt[0]?.url || `https://www.wikidata.org/wiki/Special:Search?search=${encodeURIComponent(String(v.query).trim())}`,
                extraProfiles: mergedExtras
              });
            }
          } catch (err) {
            result.autoPublishedError = err?.message || 'Falha ao aprovar e publicar candidato no Radar';
          }
          if (autoPublished) {
            result.autoPublished = autoPublished;
          }
        }
      } else if (action === 'global-save') {
        result = await saveWikidata(db, v.id);
        if (Boolean(v.autoApprove) && radar) {
          result = await approveAndSendToRadar(db, radar, { id: result.id, source: 'wikidata', external_id: v.id });
        }
      } else if (action === 'musicbrainz-save') {
        result = await saveMusicBrainz(db, v.id);
        if (Boolean(v.autoApprove) && radar) {
          result = await approveAndSendToRadar(db, radar, { id: result.id, source: 'musicbrainz', external_id: v.id });
        }
      } else if (action === 'search') {
        const s = db.prepare('SELECT kind FROM sources WHERE id=?').get(v.source);
        result = await discover(db, v.source, v.query, {
          key: s?.kind === 'youtube' ? process.env.YOUTUBE_API_KEY : process.env.TICKETMASTER_API_KEY
        });
      } else if (action === 'review') {
        const c = detail(db, v.id);
        const ev =
          v.evidence && String(v.evidence).trim()
            ? v.evidence
            : c.identity_evidence || c.evidence[0]?.url || c.profiles[0]?.url || 'https://www.wikidata.org';
        const rId =
          v.radarId && !String(v.radarId).includes('://')
            ? v.radarId
            : (c.radar_id && !String(c.radar_id).includes('://') ? c.radar_id : null) || (radar ? suggestRadarId(radar, c.name) : null);
        review(db, v.id, { approve: v.approve, reviewer: security?.username ?? 'admin', evidence: ev, radarId: rId || null });
        result = { ok: true };
      } else if (action === 'enrich') {
        result = { profile: enrich(db, v.id, v.source, v) };
      } else if (action === 'observe') {
        result = recordAuthorizedObservation(db, v.id, v);
        if (radar) distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'publish') {
        if (!radar) throw Error('Banco Radar indisponível');
        result = v.identityOnly === true ? publishIdentityOnly(db, radar, v.id) : publish(db, radar, v.id, importCommercial);
        distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'publish-identity') {
        if (!radar) throw Error('Banco Radar indisponível');
        result = publishIdentityOnly(db, radar, v.id);
        distributeVerifiedDiscoveryToRadar(radar, db);
      } else if (action === 'import-csv') {
        if (!radar) throw Error('Banco Radar indisponível');
        result =
          v.mode === 'regional'
            ? importRegionalCsv(radar, v.csv, { authorization_ref: v.authorization_ref, report_ref: v.report_ref, coverage: v.coverage })
            : importNationalCsv(radar, v.csv, {
                authorization_ref: v.authorization_ref,
                default_day: v.default_day,
                default_source: v.default_source
              });
      } else if (action === 'sync-menus') {
        if (!radar) throw Error('Banco Radar indisponível');
        result = syncAllMenusData(radar, db);
      } else if (action === 'import-agenda') {
        if (!radar) throw Error('Banco Radar indisponível');
        result = importOfficialAgenda(radar, v);
      } else {
        send(res, 404, { error: 'Rota inexistente' });
        return true;
      }
      send(res, 200, result);
    } finally {
      busy = false;
    }
    return true;
  } catch {
    send(res, 400, { error: 'Operação recusada. Confira fonte, identificação, evidências, autorização e logs no servidor.' });
    return true;
  } finally {
    db?.close();
  }
}

export async function triggerSingleApiConnector(db, radar, connectorId = 'all', { fetcher = fetch } = {}) {
  const id = String(connectorId || 'all').toLowerCase().trim();
  const nowIso = new Date().toISOString();
  if (!radar) throw Error('Banco Radar indisponível');

  if (id === 'all' || id === 'wikidata') {
    const res = await autoDiscoverApproveAndSyncCycle(db, radar, { limit: 6, force: true, fetcher });
    return {
      ok: true,
      connectorId: id,
      collected: res.collected || 0,
      processed: res.processed || 0,
      detail: `Ciclo completo executado: YT=${res.youtubeCollected || 0} · SP=${res.spotifyCollected || 0} · DZ=${res.deezerCollected || 0} · IG=${res.instagramCollected || 0} · TT=${res.tiktokCollected || 0}`,
      updatedAt: nowIso
    };
  }

  if (id === 'instagram') {
    const igOAuth = getInstagramOAuthPublicStatus();
    if (!igOAuth.readyForCollection) {
      return { ok: false, connectorId: id, collected: 0, processed: 0, detail: 'Token Instagram OAuth (60d) não está conectado.', updatedAt: nowIso };
    }
    const sixHoursAgoIso = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const targets = radar
      .prepare(
        `SELECT DISTINCT t.id, t.name, ca.url,
                COALESCE(mc.collected_at, '') AS last_at,
                CASE WHEN mc.value IS NULL THEN 0 ELSE 1 END AS has_val,
                CASE WHEN wl.talent_id IS NOT NULL THEN 0 ELSE 1 END AS wl_prio
         FROM talents t
         JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'Instagram'
         LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'Instagram' AND mc.metric = 'followers'
         LEFT JOIN monitored_watchlist wl ON wl.talent_id = t.id
         WHERE t.blocked = 0 AND ca.url LIKE '%instagram.com/%'
           AND (mc.collected_at IS NULL OR mc.status IN ('pending_source', 'pending_auth') OR mc.collected_at < ?)
         ORDER BY has_val ASC, wl_prio ASC, last_at ASC
         LIMIT 2`
      )
      .all(sixHoursAgoIso);
    let collected = 0;
    const names = [];
    for (const row of targets) {
      if (!canConsumeInstagramBackgroundQuota().allowed) break;
      const mHandle = /instagram\.com\/([A-Za-z0-9_.]{1,30})(?:[/?#]|$)/i.exec(String(row.url || '').trim());
      if (!mHandle?.[1]) continue;
      try {
        const bd = await fetchInstagramBusinessDiscovery(mHandle[1], { fetcher, trackQuota: true });
        if (Number.isSafeInteger(bd?.followersCount) && bd.followersCount > 0) {
          storeVerifiedPublicMetricInRadar(radar, {
            talentId: row.id,
            network: 'Instagram',
            url: `https://instagram.com/${mHandle[1]}`,
            externalId: mHandle[1],
            metric: 'followers',
            value: bd.followersCount,
            source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
            evidenceUrl: `https://instagram.com/${mHandle[1]}`,
            nowIso
          });
          if (Number.isSafeInteger(bd?.mediaCount) && bd.mediaCount >= 0) {
            storeVerifiedPublicMetricInRadar(radar, {
              talentId: row.id,
              network: 'Instagram',
              url: `https://instagram.com/${mHandle[1]}`,
              externalId: mHandle[1],
              metric: 'posts',
              value: bd.mediaCount,
              source: bd.source || 'Meta Graph API v21.0 (Business Discovery)',
              evidenceUrl: `https://instagram.com/${mHandle[1]}`,
              nowIso
            });
          }
          collected++;
          names.push(`${row.name} (${bd.followersCount.toLocaleString('pt-BR')})`);
        }
      } catch (err) {
        try {
          const acc = radar.prepare("SELECT id FROM commercial_accounts WHERE talent_id = ? AND network = 'Instagram' LIMIT 1").get(row.id);
          upsertMetricCurrent(radar, {
            account_id: acc?.id || `${row.id}-ig`,
            talent_id: row.id,
            network: 'Instagram',
            metric: 'followers',
            value: null,
            observed_on: null,
            collected_at: nowIso,
            source: 'Meta Graph API v21.0 (Business Discovery)',
            status: 'error',
            status_detail: String(err?.message || 'Perfil não elegível no Business Discovery').slice(0, 180)
          });
        } catch {}
      }
    }
    return {
      ok: true,
      connectorId: id,
      collected,
      processed: targets.length,
      detail: collected > 0 ? `Instagram atualizado (${collected}): ${names.join(', ')}` : 'Cota da janela respeitada ou perfis já atualizados.',
      updatedAt: nowIso
    };
  }

  if (id === 'deezer') {
    const normDz = s =>
      String(s ?? '').replace(/\s*\([^)]*\)\s*/g, ' ').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, ' ').trim();
    const matchDz = (a, b) => {
      const na = normDz(a), nb = normDz(b);
      if (!na || !nb) return false;
      return na === nb || na.replace(/\s+/g, '') === nb.replace(/\s+/g, '');
    };
    const targets = radar
      .prepare(
        `SELECT DISTINCT t.id, t.name, ca.id AS acc_id, ca.url AS dz_url, mc.observed_on AS last_obs,
                COALESCE(mc.collected_at, '') AS last_at,
                CASE WHEN EXISTS (
                  SELECT 1 FROM talent_categories tc JOIN categories c ON c.id = tc.category_id
                  WHERE tc.talent_id = t.id AND c.name IN ('Cantores', 'Infantil e família')
                ) THEN 0 ELSE 1 END AS music_prio,
                CASE WHEN mc.value IS NULL THEN 0 WHEN mc.observed_on IS NULL OR mc.observed_on <= '2026-11-18' THEN 1 ELSE 2 END AS heal_prio
         FROM talents t
         LEFT JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'Deezer'
         LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'Deezer' AND mc.metric = 'followers'
         WHERE t.blocked = 0
         ORDER BY music_prio ASC, heal_prio ASC, last_at ASC
         LIMIT 8`
      )
      .all();
    let collected = 0;
    const names = [];
    for (const row of targets) {
      if (!checkDeezerQuota().allowed) break;
      let dzArtist = null;
      try {
        const cleanName = String(row.name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
        const dzSearch = await searchDeezerSimpleApi(cleanName, { index: 0, limit: 8, output: 'json', fetcher });
        const qN = normDz(cleanName);
        const exact = (dzSearch?.artists || []).filter(a => normDz(a.name) === qN).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0));
        const close = (dzSearch?.artists || []).filter(a => matchDz(a.name, cleanName) && (a.nb_fan || 0) >= 20).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0));
        dzArtist = exact[0] || close[0] || null;
      } catch {}
      if (dzArtist?.id && Number.isSafeInteger(Number(dzArtist.nb_fan)) && Number(dzArtist.nb_fan) > 0) {
        const realId = String(dzArtist.id);
        const cleanUrl = `https://deezer.com/artist/${realId}`;
        const evUrl = `https://api.deezer.com/artist/${realId}`;
        const fansVal = Number(dzArtist.nb_fan);
        const albumsVal = Number.isSafeInteger(Number(dzArtist.nb_album)) ? Number(dzArtist.nb_album) : null;
        try {
          if (row.acc_id && row.dz_url !== cleanUrl) {
            radar.prepare('UPDATE commercial_accounts SET url = ?, identity_source = ? WHERE id = ?').run(cleanUrl, evUrl, row.acc_id);
          }
        } catch {}
        storeVerifiedPublicMetricInRadar(radar, {
          talentId: row.id,
          network: 'Deezer',
          url: cleanUrl,
          externalId: realId,
          metric: 'followers',
          value: fansVal,
          source: 'Deezer Simple API Oficial (nb_fan)',
          evidenceUrl: evUrl,
          nowIso
        });
        if (albumsVal != null && albumsVal >= 0) {
          storeVerifiedPublicMetricInRadar(radar, {
            talentId: row.id,
            network: 'Deezer',
            url: cleanUrl,
            externalId: realId,
            metric: 'albums_count',
            value: albumsVal,
            source: 'Deezer Simple API Oficial (nb_album)',
            evidenceUrl: evUrl,
            nowIso
          });
        }
        let topTracks = [];
        if (checkDeezerQuota().allowed) {
          try {
            const rTop = await fetcher(`https://api.deezer.com/artist/${realId}/top?limit=5`, {
              headers: { Accept: 'application/json; charset=utf-8' },
              signal: AbortSignal.timeout(8000)
            });
            if (rTop?.ok) {
              const dTop = await rTop.json().catch(() => null);
              if (Array.isArray(dTop?.data)) {
                topTracks = dTop.data.slice(0, 5).map(t => ({
                  id: t.id || null,
                  title: t.title_short || t.title || 'Faixa',
                  rank: Number.isSafeInteger(Number(t.rank)) ? Number(t.rank) : null,
                  duration: Number.isSafeInteger(Number(t.duration)) ? Number(t.duration) : null,
                  album: t.album?.title || null
                }));
              }
            }
          } catch {}
        }
        try {
          radar
            .prepare(
              "INSERT INTO deezer_repertoire(talent_id,deezer_id,albums_count,fans_count,radio_enabled,top_tracks_json,picture_url,source,source_type,evidence_url,observed_on,collected_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(talent_id) DO UPDATE SET deezer_id=excluded.deezer_id,albums_count=COALESCE(excluded.albums_count,deezer_repertoire.albums_count),fans_count=COALESCE(excluded.fans_count,deezer_repertoire.fans_count),radio_enabled=excluded.radio_enabled,top_tracks_json=CASE WHEN excluded.top_tracks_json != '[]' THEN excluded.top_tracks_json ELSE deezer_repertoire.top_tracks_json END,picture_url=COALESCE(excluded.picture_url,deezer_repertoire.picture_url),source=excluded.source,source_type=excluded.source_type,evidence_url=excluded.evidence_url,observed_on=excluded.observed_on,collected_at=excluded.collected_at"
            )
            .run(row.id, realId, albumsVal, fansVal, dzArtist?.radio ? 1 : 0, JSON.stringify(topTracks), dzArtist?.picture_medium || null, 'Deezer Simple API Oficial', 'oficial', evUrl, nowIso.slice(0, 10), nowIso);
        } catch {}
        collected++;
        names.push(`${row.name} (${fansVal.toLocaleString('pt-BR')})`);
      }
    }
    return {
      ok: true,
      connectorId: id,
      collected,
      processed: targets.length,
      detail: collected > 0 ? `Deezer coletado (${collected}): ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` +${names.length - 4}` : ''}` : 'Nenhum novo perfil musical pendente no lote.',
      updatedAt: nowIso
    };
  }

  if (id === 'youtube') {
    const ytR = await collectYoutube(db, { limit: 8, force: true, fetcher }).catch(() => ({ collected: 0 }));
    const dist = distributeVerifiedDiscoveryToRadar(radar, db);
    return {
      ok: true,
      connectorId: id,
      collected: ytR.collected || 0,
      processed: ytR.processed || ytR.collected || 0,
      detail: `YouTube sincronizado: ${ytR.collected || 0} canal(is) coletado(s) · ${dist.distributed || 0} registro(s) distribuído(s).`,
      updatedAt: nowIso
    };
  }

  if (id === 'spotify') {
    const targets = radar
      .prepare(
        `SELECT DISTINCT t.id, t.name, ca.url, ca.identity_source, COALESCE(mc.collected_at, '') AS last_at,
                CASE WHEN mc.value IS NULL THEN 0 ELSE 1 END AS has_val
         FROM talents t
         JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'Spotify'
         LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'Spotify' AND mc.metric = 'monthly_listeners'
         WHERE t.blocked = 0 AND ca.url LIKE '%open.spotify.com/artist/%'
         ORDER BY has_val ASC, last_at ASC
         LIMIT 5`
      )
      .all();
    let collected = 0;
    const names = [];
    for (const row of targets) {
      const n = await autoCollectSpotifyForCandidate(radar, row.id, [{ network: 'Spotify', url: row.url }], row.identity_source || row.url, fetcher).catch(() => 0);
      if (n > 0) {
        collected += n;
        names.push(row.name);
      }
    }
    return {
      ok: true,
      connectorId: id,
      collected,
      processed: targets.length,
      detail: collected > 0 ? `Spotify atualizado (${collected}): ${names.join(', ')}` : 'Perfis Spotify consultados sem nova variação disponível neste lote.',
      updatedAt: nowIso
    };
  }

  if (id === 'tiktok') {
    const targets = radar
      .prepare(
        `SELECT DISTINCT t.id, t.name, ca.url, COALESCE(mc.collected_at, '') AS last_at,
                CASE WHEN mc.value IS NULL THEN 0 ELSE 1 END AS has_val
         FROM talents t
         JOIN commercial_accounts ca ON ca.talent_id = t.id AND ca.network = 'TikTok'
         LEFT JOIN metric_current mc ON mc.talent_id = t.id AND mc.network = 'TikTok' AND mc.metric = 'followers'
         WHERE t.blocked = 0 AND ca.url LIKE '%tiktok.com/%'
         ORDER BY has_val ASC, last_at ASC
         LIMIT 4`
      )
      .all();
    let collected = 0;
    const names = [];
    for (const row of targets) {
      const mHandle = /tiktok\.com\/@?([A-Za-z0-9_.]{1,24})(?:[/?#]|$)/i.exec(String(row.url || '').trim());
      if (!mHandle?.[1]) continue;
      try {
        const ttHtml = await fetcher(`https://www.tiktok.com/@${mHandle[1]}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(8000)
        }).then(r => (r.ok ? r.text() : ''));
        let val = null;
        const ttEmptyConn = emptyPublicAccountReason('TikTok', ttHtml);
        if (ttEmptyConn) {
          quarantineEmptyPublicAccount(radar, { talentId: row.id, network: 'TikTok', url: row.url, reason: ttEmptyConn, nowIso });
          continue;
        }
        const mJson = /"followerCount":(\d+)/.exec(ttHtml);
        if (mJson?.[1]) val = Number(mJson[1]);
        else {
          const ogDesc = /<meta\s+property="og:description"\s+content="([^"]+)"/i.exec(ttHtml)?.[1] || '';
          const fm = /([0-9.,]+)\s*(mil|mi|k|m|b)?\s*(?:Followers|seguidores)/i.exec(ogDesc);
          if (fm) val = parsePublicMetricNumber(fm[1], fm[2]);
        }
        if (Number.isSafeInteger(val) && val > 0) {
          storeVerifiedPublicMetricInRadar(radar, {
            talentId: row.id,
            network: 'TikTok',
            url: `https://tiktok.com/@${mHandle[1]}`,
            externalId: `@${mHandle[1]}`,
            metric: 'followers',
            value: val,
            source: 'TikTok Web Oficial',
            evidenceUrl: `https://tiktok.com/@${mHandle[1]}`,
            nowIso
          });
          collected++;
          names.push(`${row.name} (${val.toLocaleString('pt-BR')})`);
        }
      } catch {}
    }
    return {
      ok: true,
      connectorId: id,
      collected,
      processed: targets.length,
      detail: collected > 0 ? `TikTok atualizado (${collected}): ${names.join(', ')}` : 'Nenhum perfil TikTok retornou contagem pública neste lote.',
      updatedAt: nowIso
    };
  }

  return { ok: false, connectorId: id, collected: 0, processed: 0, detail: 'Conector não suporta acionamento individual.', updatedAt: nowIso };
}
