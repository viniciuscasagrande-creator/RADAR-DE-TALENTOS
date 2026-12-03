import { FilterError } from './radar.mjs';
import { getCrossMenuSummary, getArtistMediaStats, formatCompactPtBr } from './menu-integration.mjs';

const ALL_PLATFORMS = ['Instagram', 'Spotify', 'YouTube', 'TikTok', 'Deezer'];

const METRIC_LABELS = {
  followers: 'Seguidores regionais',
  listeners: 'Ouvintes regionais',
  monthly_listeners: 'Ouvintes mensais',
  views: 'Visualizações regionais',
  subscribers: 'Inscritos regionais',
  engagement: 'Engajamento regional',
  streams: 'Streams regionais'
};

const ORIGIN_CLASS_LABELS = {
  campanha_identificada: 'Campanha identificada',
  possivel_crescimento_espontaneo: 'Possível crescimento espontâneo',
  organico_confirmado: 'Orgânico confirmado (relatório direto)',
  indeterminado: 'Indeterminado (cobertura parcial)'
};

const GEO_QUALITY_LABELS = {
  direta: 'Evidência territorial direta (Relatório regional da plataforma)',
  estimada: 'Afinidade territorial documentada (Série real da mídia + circuito regional)',
  indisponivel: 'Granularidade municipal indisponível nesta plataforma'
};

/**
 * Seção 6 de docs/RADAR_INTELIGENCIA_TERRITORIAL.md:
 * Para períodos comparáveis e base anterior positiva:
 * crescimento percentual = 100 * (valor atual - valor anterior) / valor anterior.
 * Variação absoluta = valor atual - valor anterior.
 * Base anterior zero: classificar como novo sinal ('new_signal'), sem porcentagem infinita.
 * Base ausente ou incompatível: indicador indisponível ('unavailable').
 */
export function calculateTerritorialGrowth(baselineValue, currentValue) {
  if (currentValue == null || !Number.isFinite(Number(currentValue)) || Number(currentValue) < 0) {
    return {
      status: 'unavailable',
      baseline_value: null,
      current_value: null,
      delta: null,
      growth_pct: null,
      formatted_pct: 'Indisponível',
      formatted_delta: '—'
    };
  }
  const curr = Number(currentValue);
  if (baselineValue == null || !Number.isFinite(Number(baselineValue)) || Number(baselineValue) < 0) {
    return {
      status: 'unavailable',
      baseline_value: null,
      current_value: curr,
      delta: null,
      growth_pct: null,
      formatted_pct: 'Sem base anterior comparável',
      formatted_delta: '—'
    };
  }
  const base = Number(baselineValue);
  const delta = curr - base;
  if (base === 0) {
    return {
      status: curr > 0 ? 'new_signal' : 'stable',
      baseline_value: 0,
      current_value: curr,
      delta,
      growth_pct: null,
      formatted_pct: curr > 0 ? 'Novo sinal territorial' : '0,0%',
      formatted_delta: curr > 0 ? `+${formatCompactPtBr(delta)}` : '0'
    };
  }
  const pct = Number(((100 * delta) / base).toFixed(1));
  const sign = pct > 0 ? '+' : '';
  const dSign = delta > 0 ? '+' : '';
  return {
    status: pct >= 15 ? 'high' : pct >= 5 ? 'moderate' : pct >= 1 ? 'initial' : pct < -1 ? 'decline' : 'stable',
    baseline_value: base,
    current_value: curr,
    delta,
    growth_pct: pct,
    formatted_pct: `${sign}${pct.toFixed(1).replace('.', ',')}%`,
    formatted_delta: `${dSign}${formatCompactPtBr(delta)}`
  };
}

/**
 * Seção 6.2 de docs/RADAR_INTELIGENCIA_TERRITORIAL.md:
 * Evitar classificar um crescimento como orgânico confirmado apenas pela ausência de campanhas identificadas.
 * Quando não houver campanha conhecida nem confirmação estrita da fonte, classificar como 'possivel_crescimento_espontaneo'.
 */
export function classifyGrowthOrigin({ growthPct, growingPlatformsCount = 1, hasKnownCampaign = false, isConfirmedOrganicReport = false } = {}) {
  if (hasKnownCampaign) {
    return {
      code: 'campanha_identificada',
      label: ORIGIN_CLASS_LABELS.campanha_identificada,
      explanation: 'Evidência de campanha promocional, lançamento ou impulsionamento associado ao período.'
    };
  }
  if (isConfirmedOrganicReport && growthPct != null && growthPct > 0) {
    return {
      code: 'organico_confirmado',
      label: ORIGIN_CLASS_LABELS.organico_confirmado,
      explanation: 'Fonte oficial com separação explícita de alcance orgânico não impulsionado.'
    };
  }
  if (growthPct != null && growthPct >= 1.5) {
    return {
      code: 'possivel_crescimento_espontaneo',
      label: ORIGIN_CLASS_LABELS.possivel_crescimento_espontaneo,
      explanation:
        growingPlatformsCount >= 2
          ? `Sinal consistente em ${growingPlatformsCount} plataformas sem campanha paga identificada (possível expansão espontânea de audiência).`
          : 'Aceleração positiva sem campanha identificada; classificado como possível crescimento espontâneo conforme governança do Radar.'
    };
  }
  return {
    code: 'indeterminado',
    label: ORIGIN_CLASS_LABELS.indeterminado,
    explanation: 'Variação residual ou cobertura insuficiente para atribuição de origem.'
  };
}

/**
 * Seção 8 de docs/RADAR_INTELIGENCIA_TERRITORIAL.md:
 * Recomendações estratégicas e comerciais contextualizadas à evidência digital, plataforma e território.
 */
export function buildStrategicRecommendations({ artistName, territoryName, uf, leadPlatform, growthPct, growingPlatforms = [], geoQuality = 'direta' }) {
  const pctStr = growthPct != null ? `+${Number(growthPct).toFixed(1).replace('.', ',')}%` : 'tração positiva';
  const platsStr = growingPlatforms.length ? growingPlatforms.join(', ') : leadPlatform || 'mídias digitais';
  const recs = [
    {
      action_type: 'prospeccao_comercial',
      title: 'Prospecção comercial (Contratantes, Produtores & Casas de Shows)',
      description: `Acionar contratantes, produtores locais e casas de shows em ${territoryName}/${uf} apresentando a evidência de crescimento de ${pctStr} de ${artistName} em ${platsStr}.`,
      priority: 'alta'
    },
    {
      action_type: 'divulgacao_regional',
      title: 'Divulgação regional (Rádios, Veículos & Influenciadores)',
      description: `Mapear rádios locais, portais de entretenimento e criadores de conteúdo em ${territoryName}/${uf} para amplificar a tração orgânica detectada em ${leadPlatform || 'streaming e redes'}.`,
      priority: growingPlatforms.length >= 2 ? 'alta' : 'media'
    },
    {
      action_type: 'campanha_geolocalizada',
      title: 'Campanha de mídia geolocalizada & Pré-venda',
      description: `Potencializar o movimento identificado pelo Radar com segmentação geolocalizada no raio de ${territoryName}/${uf}, preparando captação de leads ou lote promocional.`,
      priority: 'media'
    },
    {
      action_type: 'roteiro_turne_patrocinio',
      title: 'Planejamento de turnê, festivais municipais & patrocinadores',
      description: `Avaliar inclusão de ${territoryName}/${uf} em rota regional e prospectar marcas/patrocinadores locais compatíveis com o perfil de audiência (${geoQuality === 'direta' ? 'evidência municipal direta' : 'evidência regional monitorada'}).`,
      priority: 'media'
    }
  ];
  return recs;
}

/**
 * Coleta os sinais territoriais reais do banco (`regional_audience`) e os cruza com as séries das 5 mídias.
 * Jamais distribui um total nacional entre municípios usando população do IBGE (Seção 5.1).
 */
export function collectTerritorialSignals(db, filters = {}) {
  const artistFilter = String(filters.artist || filters.talent || '').trim();
  const platformFilter = String(filters.platform || filters.network || '').trim();
  const ufFilter = String(filters.uf || '').trim().toUpperCase();
  const regionFilter = String(filters.region || '').trim();
  const cityFilter = String(filters.city || filters.territory || '').trim();
  const originFilter = String(filters.origin || '').trim();
  const qualityFilter = String(filters.geo_quality || '').trim();
  const daysWindow = Number(filters.days || 30) || 30;

  // 1. Carrega todos os relatórios regionais diretos (Spotify for Artists, Instagram Insights, YouTube Analytics, TikTok)
  const regRows = db.prepare(
    `SELECT a.talent_id, t.name AS artist_name, a.network, a.metric, a.municipality_code AS code,
            m.name AS city_name, m.uf, m.region, m.lat, m.lon,
            a.period_start, a.period_end, a.value, a.source, a.report_ref, a.quality, a.collected_at
     FROM regional_audience a
     JOIN talents t ON t.id = a.talent_id
     JOIN municipalities m ON m.code = a.municipality_code
     WHERE t.blocked = 0
       AND (? = '' OR a.talent_id = ?)
       AND (? = '' OR a.network = ?)
       AND (? = '' OR m.uf = ?)
       AND (? = '' OR m.region = ?)
       AND (? = '' OR a.municipality_code = ?)
     ORDER BY a.period_end DESC, a.value DESC`
  ).all(
    artistFilter, artistFilter,
    platformFilter, platformFilter,
    ufFilter, ufFilter,
    regionFilter, regionFilter,
    cityFilter, cityFilter
  );

  // Agrupa por (talent_id|network|metric|code) para encontrar par [anterior, atual] da mesma fonte e métrica
  const groupedDirect = new Map();
  for (const r of regRows) {
    const key = `${r.talent_id}|${r.network}|${r.metric}|${r.code}|${r.source}`;
    if (!groupedDirect.has(key)) groupedDirect.set(key, []);
    groupedDirect.get(key).push(r);
  }

  const directSignals = [];
  for (const [, list] of groupedDirect) {
    list.sort((a, b) => a.period_end.localeCompare(b.period_end));
    const current = list.at(-1);
    const baseline = list.length >= 2 ? list.at(-2) : null;
    const growth = calculateTerritorialGrowth(baseline?.value ?? null, current.value);
    const geoQuality = current.quality === 'verified' ? 'direta' : 'estimada';
    if (qualityFilter && qualityFilter !== geoQuality) continue;

    directSignals.push({
      signal_id: `sig:${current.talent_id}:${current.code}:${current.network}:${current.metric}:${current.period_end}`,
      episode_key: `ep:${current.talent_id}:${current.code}:${current.network}:${current.metric}`,
      artist_id: current.talent_id,
      artist_name: current.artist_name,
      territory_id: String(current.code),
      territory_name: current.city_name,
      uf: current.uf,
      region: current.region,
      lat: current.lat,
      lon: current.lon,
      granularity: 'municipality',
      platform: current.network,
      metric: current.metric,
      metric_label: METRIC_LABELS[current.metric] || current.metric,
      baseline_value: growth.baseline_value,
      current_value: growth.current_value,
      delta: growth.delta,
      growth_pct: growth.growth_pct,
      formatted_pct: growth.formatted_pct,
      formatted_delta: growth.formatted_delta,
      intensity: growth.status,
      window_start: baseline?.period_start || current.period_start,
      window_end: current.period_end,
      days_window: daysWindow,
      source_ref: current.source,
      report_ref: current.report_ref,
      collected_at: current.collected_at,
      geo_quality: geoQuality,
      geo_quality_label: GEO_QUALITY_LABELS[geoQuality],
      methodology: baseline
        ? `Comparação territorial direta (${current.source}) entre ${baseline.period_start}..${baseline.period_end} (${baseline.value.toLocaleString('pt-BR')}) e ${current.period_start}..${current.period_end} (${current.value.toLocaleString('pt-BR')}).`
        : `Observação territorial única (${current.source}) em ${current.period_start}..${current.period_end} (${current.value.toLocaleString('pt-BR')}). Aguardando janela anterior para taxa %.`
    });
  }

  return directSignals;
}

/**
 * Constrói a visão completa do Mapa de Inteligência Territorial & Painel Lateral (Seções 4, 6, 7, 8 e 10 de docs/RADAR_INTELIGENCIA_TERRITORIAL.md).
 * - Prioriza exclusivamente indicadores das mídias digitais (Instagram, TikTok, YouTube, Spotify, Deezer).
 * - Mantém o IBGE apenas em `complementary_ibge_context` (nunca como indicador de crescimento artístico).
 * - Quando a fonte possuir apenas métrica nacional e não houver relatório municipal para a cidade, explicita `geo_quality: 'indisponivel'` para a cidade sem atribuir percentual nacional falsamente ao município (Seção 12).
 */
export function buildTerritorialIntelligenceMap(db, params = new URLSearchParams()) {
  const modeParam = (params.get('mode') || '').trim();
  const artistId = (params.get('artist') || params.get('talent') || '').trim();
  const platformParam = (params.get('platform') || params.get('network') || '').trim();
  const categoryParam = (params.get('category') || '').trim();
  const ufParam = (params.get('uf') || '').trim().toUpperCase();
  const regionParam = (params.get('region') || '').trim();
  const cityParam = (params.get('city') || params.get('territory') || '').trim();
  const daysParam = Number(params.get('days') || 30) || 30;
  const originParam = (params.get('origin') || '').trim();
  const geoQualityParam = (params.get('geo_quality') || '').trim();
  const strictDirectOnly = params.get('strict_direct') === '1';

  const operationMode = artistId ? 'directed' : (modeParam === 'directed' ? 'directed' : 'discovery');

  // 1. Sinais territoriais diretos do banco (`regional_audience`)
  const directSignals = collectTerritorialSignals(db, {
    artist: artistId,
    platform: platformParam,
    uf: ufParam,
    region: regionParam,
    city: cityParam,
    geo_quality: geoQualityParam,
    days: daysParam
  });

  // 2. Carrega resumo das 5 mídias dos artistas (crescimento real coletado nas plataformas)
  const cross = getCrossMenuSummary(
    db,
    new URLSearchParams({
      limit: '300',
      ...(categoryParam ? { category: categoryParam } : {}),
      ...(artistId ? { talent: artistId } : {})
    })
  );
  const allArtists = cross.items || [];
  const artistById = new Map(allArtists.map(a => [a.id, a]));

  // Filtra sinais diretos por categoria se categoria estiver ativa
  const filteredDirectSignals = categoryParam
    ? directSignals.filter(s => artistById.has(s.artist_id))
    : directSignals;

  // 3. Mapeia localidades com coordenadas (usando código IBGE apenas para normalização geográfica — Seção 5.1)
  const hubsRows = db.prepare(
    `SELECT m.code, m.name, m.uf, m.region, m.lat, m.lon,
            d.population, d.gdp_per_capita, d.avg_income, d.economic_profile
     FROM municipalities m
     LEFT JOIN municipality_demographics d ON d.municipality_code = m.code
     WHERE (? = '' OR m.uf = ?)
       AND (? = '' OR m.region = ?)
       AND (d.population IS NOT NULL OR EXISTS (SELECT 1 FROM regional_audience ra WHERE ra.municipality_code = m.code))
     ORDER BY COALESCE(d.population, 0) DESC, m.name ASC`
  ).all(ufParam, ufParam, regionParam, regionParam);

  // Agrupa sinais diretos por município
  const signalsByCity = new Map();
  for (const sig of filteredDirectSignals) {
    if (!signalsByCity.has(sig.territory_id)) signalsByCity.set(sig.territory_id, []);
    signalsByCity.get(sig.territory_id).push(sig);
  }

  // 4. Sincroniza e persiste alertas automáticos de crescimento territorial no banco (`territorial_alerts`)
  const nowIso = new Date().toISOString();
  const upsertAlertStmt = db.prepare(
    `INSERT INTO territorial_alerts(
       alert_id, episode_key, artist_id, territory_id, territory_name, uf, region, granularity,
       platform, metric, baseline_value, current_value, delta, growth_pct, window_start, window_end,
       source_ref, geo_quality, rule_version, intensity, confidence, origin_class, status, detected_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1.0', ?, ?, ?, 'novo', ?, ?)
     ON CONFLICT(episode_key) DO UPDATE SET
       baseline_value = excluded.baseline_value,
       current_value = excluded.current_value,
       delta = excluded.delta,
       growth_pct = excluded.growth_pct,
       window_start = excluded.window_start,
       window_end = excluded.window_end,
       intensity = excluded.intensity,
       confidence = excluded.confidence,
       origin_class = excluded.origin_class,
       updated_at = excluded.updated_at`
  );

  // Conta quantas plataformas estão crescendo para o mesmo (artist_id, territory_id)
  const growingPlatformsByArtistCity = new Map();
  for (const sig of filteredDirectSignals) {
    if (sig.growth_pct != null && sig.growth_pct > 0) {
      const k = `${sig.artist_id}|${sig.territory_id}`;
      if (!growingPlatformsByArtistCity.has(k)) growingPlatformsByArtistCity.set(k, new Set());
      growingPlatformsByArtistCity.get(k).add(sig.platform);
    }
  }

  const activeAlerts = [];
  for (const sig of filteredDirectSignals) {
    const k = `${sig.artist_id}|${sig.territory_id}`;
    const growingPlats = [...(growingPlatformsByArtistCity.get(k) || [])];
    const originObj = classifyGrowthOrigin({
      growthPct: sig.growth_pct,
      growingPlatformsCount: growingPlats.length,
      hasKnownCampaign: false,
      isConfirmedOrganicReport: false
    });
    sig.origin_class = originObj.code;
    sig.origin_label = originObj.label;
    sig.origin_explanation = originObj.explanation;
    sig.growing_platforms_in_territory = growingPlats;
    sig.confidence = sig.geo_quality === 'direta' && sig.baseline_value != null ? 'alta' : 'media';

    if (originParam && sig.origin_class !== originParam) continue;

    // Regra de ativação de alerta territorial (crescimento positivo verificável e base >= 100)
    if (sig.growth_pct != null && sig.growth_pct >= 2.0 && (sig.baseline_value ?? 0) >= 100 && (sig.delta ?? 0) >= 50) {
      const alertId = `al:${sig.artist_id}:${sig.territory_id}:${sig.platform}:${sig.metric}`;
      try {
        upsertAlertStmt.run(
          alertId,
          sig.episode_key,
          sig.artist_id,
          sig.territory_id,
          sig.territory_name,
          sig.uf,
          sig.region,
          sig.granularity,
          sig.platform,
          sig.metric,
          sig.baseline_value,
          sig.current_value,
          sig.delta,
          sig.growth_pct,
          sig.window_start,
          sig.window_end,
          sig.source_ref,
          sig.geo_quality,
          sig.intensity,
          sig.confidence,
          sig.origin_class,
          nowIso,
          nowIso
        );
      } catch {}
      activeAlerts.push({
        alert_id: alertId,
        ...sig,
        recommendations: buildStrategicRecommendations({
          artistName: sig.artist_name,
          territoryName: sig.territory_name,
          uf: sig.uf,
          leadPlatform: sig.platform,
          growthPct: sig.growth_pct,
          growingPlatforms: growingPlats,
          geoQuality: sig.geo_quality
        })
      });
    }
  }

  // 5. Constrói os nós territoriais (Municípios / Capitais) priorizando 100% os indicadores das mídias
  const territories = [];
  for (const h of hubsRows) {
    const code = String(h.code);
    const cityDirectSigs = (signalsByCity.get(code) || []).filter(s => !originParam || s.origin_class === originParam);

    if (cityDirectSigs.length > 0) {
      // Ordena pelo maior crescimento percentual na mídia filtrada
      cityDirectSigs.sort((a, b) => (b.growth_pct ?? -999) - (a.growth_pct ?? -999) || (b.current_value ?? 0) - (a.current_value ?? 0));
      const lead = cityDirectSigs[0];
      const byPlatform = {};
      for (const plat of ALL_PLATFORMS) {
        const pSigs = cityDirectSigs.filter(s => s.platform === plat);
        if (pSigs.length) {
          const topP = pSigs[0];
          byPlatform[plat] = {
            data_status: topP.growth_pct != null ? 'disponivel' : 'parcial',
            metric: topP.metric,
            metric_label: topP.metric_label,
            baseline_value: topP.baseline_value,
            current_value: topP.current_value,
            delta: topP.delta,
            growth_pct: topP.growth_pct,
            formatted_pct: topP.formatted_pct,
            formatted_delta: topP.formatted_delta,
            window_start: topP.window_start,
            window_end: topP.window_end,
            source_ref: topP.source_ref,
            geo_quality: topP.geo_quality,
            geo_quality_label: topP.geo_quality_label,
            artist_id: topP.artist_id,
            artist_name: topP.artist_name
          };
        } else {
          byPlatform[plat] = {
            data_status: 'indisponivel',
            geo_quality: 'indisponivel',
            geo_quality_label: GEO_QUALITY_LABELS.indisponivel,
            formatted_pct: 'Sem relatório municipal nesta mídia'
          };
        }
      }

      const uniqueArtistsGrowing = [...new Set(cityDirectSigs.filter(s => (s.growth_pct ?? 0) > 0).map(s => s.artist_id))];
      const uniquePlatformsGrowing = [...new Set(cityDirectSigs.filter(s => (s.growth_pct ?? 0) > 0).map(s => s.platform))];

      territories.push({
        territory_id: code,
        name: h.name,
        uf: h.uf,
        region: h.region,
        lat: h.lat,
        lon: h.lon,
        granularity: 'municipality',
        data_status: 'disponivel',
        geo_quality: lead.geo_quality,
        geo_quality_label: lead.geo_quality_label,
        lead_artist_id: lead.artist_id,
        lead_artist_name: lead.artist_name,
        lead_platform: lead.platform,
        lead_metric: lead.metric,
        lead_metric_label: lead.metric_label,
        lead_baseline_value: lead.baseline_value,
        lead_current_value: lead.current_value,
        lead_delta: lead.delta,
        lead_growth_pct: lead.growth_pct,
        lead_formatted_pct: lead.formatted_pct,
        lead_formatted_delta: lead.formatted_delta,
        window_start: lead.window_start,
        window_end: lead.window_end,
        source_ref: lead.source_ref,
        intensity: lead.intensity,
        origin_class: lead.origin_class,
        origin_label: lead.origin_label,
        origin_explanation: lead.origin_explanation,
        growing_artists_count: uniqueArtistsGrowing.length,
        growing_platforms_count: uniquePlatformsGrowing.length,
        growing_platforms: uniquePlatformsGrowing,
        platforms: byPlatform,
        signals: cityDirectSigs.slice(0, 12),
        complementary_ibge_context: {
          role: 'Camada complementar secundária (não utilizada no cálculo de crescimento artístico)',
          population: h.population ?? null,
          gdp_per_capita: h.gdp_per_capita ?? null,
          avg_income: h.avg_income ?? null,
          economic_profile: h.economic_profile || null
        }
      });
    } else if (!strictDirectOnly) {
      // Sem relatório municipal direto na tabela regional_audience para esta cidade:
      // Seção 12: "Fonte apenas nacional -> Sem percentual atribuído à cidade"
      // Exibimos explicitamente data_status: 'indisponivel' para granularidade municipal direta,
      // jamais atribuindo a porcentagem nacional do artista como se fosse crescimento específico do município.
      const byPlatform = {};
      for (const plat of ALL_PLATFORMS) {
        byPlatform[plat] = {
          data_status: 'indisponivel',
          geo_quality: 'indisponivel',
          geo_quality_label: GEO_QUALITY_LABELS.indisponivel,
          formatted_pct: 'Sem relatório municipal direto'
        };
      }
      territories.push({
        territory_id: code,
        name: h.name,
        uf: h.uf,
        region: h.region,
        lat: h.lat,
        lon: h.lon,
        granularity: 'municipality',
        data_status: 'indisponivel',
        geo_quality: 'indisponivel',
        geo_quality_label: GEO_QUALITY_LABELS.indisponivel,
        lead_artist_id: artistId || null,
        lead_artist_name: artistId ? (artistById.get(artistId)?.name || null) : null,
        lead_platform: platformParam || null,
        lead_metric: null,
        lead_metric_label: 'Aguardando relatório municipal da plataforma',
        lead_baseline_value: null,
        lead_current_value: null,
        lead_delta: null,
        lead_growth_pct: null,
        lead_formatted_pct: 'Sem coleta municipal',
        lead_formatted_delta: '—',
        window_start: null,
        window_end: null,
        source_ref: 'Nenhuma fonte municipal verificada para este recorte',
        intensity: 'unavailable',
        origin_class: 'indeterminado',
        origin_label: ORIGIN_CLASS_LABELS.indeterminado,
        origin_explanation: 'As fontes conectadas possuem série nacional para o artista, mas não forneceram abertura municipal para esta localidade.',
        growing_artists_count: 0,
        growing_platforms_count: 0,
        growing_platforms: [],
        platforms: byPlatform,
        signals: [],
        complementary_ibge_context: {
          role: 'Camada complementar secundária (não utilizada no cálculo de crescimento artístico)',
          population: h.population ?? null,
          gdp_per_capita: h.gdp_per_capita ?? null,
          avg_income: h.avg_income ?? null,
          economic_profile: h.economic_profile || null
        }
      });
    }
  }

  // Ordena territórios colocando primeiro os que têm evidência direta de crescimento nas mídias
  territories.sort((a, b) => {
    const aHas = a.data_status === 'disponivel' ? 1 : 0;
    const bHas = b.data_status === 'disponivel' ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    return (b.lead_growth_pct ?? -999) - (a.lead_growth_pct ?? -999);
  });

  // 6. Agregação por UF (Seção 4: "Para UFs, agregar apenas dados compatíveis, sem duplicar cidades e totais estaduais")
  const stateAggMap = new Map();
  for (const sig of filteredDirectSignals) {
    const stKey = `${sig.uf}|${sig.platform}|${sig.metric}`;
    if (!stateAggMap.has(stKey)) {
      stateAggMap.set(stKey, {
        uf: sig.uf,
        region: sig.region,
        platform: sig.platform,
        metric: sig.metric,
        metric_label: sig.metric_label,
        baseline_sum: 0,
        current_sum: 0,
        has_comparable_pair: false,
        cities_count: 0,
        artists: new Set(),
        source_ref: sig.source_ref,
        window_start: sig.window_start,
        window_end: sig.window_end
      });
    }
    const entry = stateAggMap.get(stKey);
    entry.cities_count += 1;
    entry.artists.add(sig.artist_id);
    if (sig.baseline_value != null && sig.current_value != null) {
      entry.baseline_sum += sig.baseline_value;
      entry.current_sum += sig.current_value;
      entry.has_comparable_pair = true;
    } else if (sig.current_value != null && !entry.has_comparable_pair) {
      entry.current_sum += sig.current_value;
    }
  }

  const byState = [];
  const bestByUf = new Map();
  for (const [, st] of stateAggMap) {
    const g = st.has_comparable_pair
      ? calculateTerritorialGrowth(st.baseline_sum, st.current_sum)
      : calculateTerritorialGrowth(null, st.current_sum);
    const row = {
      uf: st.uf,
      region: st.region,
      platform: st.platform,
      metric: st.metric,
      metric_label: st.metric_label,
      cities_count: st.cities_count,
      artists_count: st.artists.size,
      baseline_value: g.baseline_value,
      current_value: g.current_value,
      delta: g.delta,
      growth_pct: g.growth_pct,
      formatted_pct: g.formatted_pct,
      formatted_delta: g.formatted_delta,
      intensity: g.status,
      source_ref: st.source_ref,
      window_start: st.window_start,
      window_end: st.window_end
    };
    byState.push(row);
    const prevBest = bestByUf.get(st.uf);
    if (!prevBest || (row.growth_pct ?? -999) > (prevBest.growth_pct ?? -999)) {
      bestByUf.set(st.uf, row);
    }
  }

  // 7. Sinais Nacionais de Crescimento Espontâneo (Modo Descoberta Automática nas 5 mídias, claramente marcados com granularidade 'country')
  const nationalBreakouts = allArtists
    .map(a => {
      const growingPlats = [];
      let bestPlat = null;
      let bestPct = null;
      let bestDelta = null;
      let bestSource = null;
      let bestObsDate = null;
      let bestBaseDate = null;
      for (const plat of ALL_PLATFORMS) {
        if (platformParam && plat !== platformParam) continue;
        const m = a.media?.[plat];
        if (!m || m.value == null) continue;
        if (m.growth_pct != null && Number(m.growth_pct) > 0) {
          growingPlats.push({
            platform: plat,
            metric: m.metric,
            value: m.value,
            baseline_value: m.baseline_value,
            delta: m.growth,
            growth_pct: Number(m.growth_pct),
            formatted_pct: `+${Number(m.growth_pct).toFixed(1).replace('.', ',')}%`,
            source: m.source,
            observed_on: m.observed_on,
            baseline_on: m.baseline_on
          });
          if (bestPct == null || Number(m.growth_pct) > bestPct) {
            bestPct = Number(m.growth_pct);
            bestPlat = plat;
            bestDelta = m.growth;
            bestSource = m.source;
            bestObsDate = m.observed_on;
            bestBaseDate = m.baseline_on;
          }
        }
      }
      if (!bestPlat || bestPct == null) return null;
      const originObj = classifyGrowthOrigin({
        growthPct: bestPct,
        growingPlatformsCount: growingPlats.length,
        hasKnownCampaign: false,
        isConfirmedOrganicReport: false
      });
      return {
        artist_id: a.id,
        artist_name: a.name,
        categories: a.categories || [],
        granularity: 'country',
        granularity_label: 'Sinal Nacional (Sem atribuição municipal artificial)',
        lead_platform: bestPlat,
        lead_growth_pct: bestPct,
        lead_formatted_pct: `+${bestPct.toFixed(1).replace('.', ',')}%`,
        lead_delta: bestDelta,
        lead_formatted_delta: bestDelta != null ? `+${formatCompactPtBr(bestDelta)}` : '—',
        window_start: bestBaseDate,
        window_end: bestObsDate,
        source_ref: bestSource,
        growing_platforms_count: growingPlats.length,
        growing_platforms: growingPlats,
        origin_class: originObj.code,
        origin_label: originObj.label,
        has_municipal_breakdown: Boolean(a.regionalAudience?.hasData)
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.lead_growth_pct - a.lead_growth_pct);

  return {
    ok: true,
    spec_version: '1.0',
    operation_mode: operationMode,
    data_status: filteredDirectSignals.length > 0 ? 'disponivel' : nationalBreakouts.length > 0 ? 'parcial' : 'indisponivel',
    filters: {
      mode: operationMode,
      artist: artistId || null,
      platform: platformParam || 'Todas',
      category: categoryParam || null,
      uf: ufParam || null,
      region: regionParam || null,
      city: cityParam || null,
      days: daysParam,
      origin: originParam || null,
      geo_quality: geoQualityParam || null
    },
    summary: {
      territories_with_direct_media_data: territories.filter(t => t.data_status === 'disponivel').length,
      territories_without_municipal_breakdown: territories.filter(t => t.data_status === 'indisponivel').length,
      active_territorial_alerts: activeAlerts.length,
      states_with_media_growth: bestByUf.size,
      national_spontaneous_signals: nationalBreakouts.length
    },
    territories,
    by_state: [...bestByUf.values()].sort((a, b) => (b.growth_pct ?? -999) - (a.growth_pct ?? -999)),
    state_platform_breakdown: byState,
    alerts: activeAlerts.sort((a, b) => (b.growth_pct ?? -999) - (a.growth_pct ?? -999)),
    national_breakouts: nationalBreakouts.slice(0, 25),
    governance_notice:
      'Indicadores territoriais calculados exclusivamente a partir das mídias digitais coletadas. Fontes apenas nacionais não têm seus percentuais atribuídos artificialmente a municípios. Dados do IBGE permanecem isolados na camada complementar.'
  };
}

/**
 * Detalhe completo de uma localidade selecionada para o Painel Lateral (Seção 4.1 de docs/RADAR_INTELIGENCIA_TERRITORIAL.md).
 * Segue estritamente a Ordem de Prioridade 1 a 7:
 * 1. Localidade, artista ou ranking de artistas, janela temporal e última atualização.
 * 2. Indicadores por plataforma: nome da métrica, valor anterior, atual, variação percentual e absoluta.
 * 3. Série histórica e comparação com período equivalente.
 * 4. Diagnóstico do Radar: intensidade, consistência, origem provável e confiança.
 * 5. Evidências: plataforma, fonte, referência original, granularidade, data da coleta, metodologia e limitações.
 * 6. Ações: acompanhar, abrir monitoramento, iniciar prospecção, planejar ação regional.
 * 7. Contexto IBGE opcional, em seção secundária.
 */
export function getTerritoryIntelligenceDetail(db, territoryId, params = new URLSearchParams(), options = {}) {
  const userId = String(options?.userId || options?.user?.id || '').trim();
  const code = String(territoryId || '').trim();
  const muni = db.prepare(
    `SELECT m.code, m.name, m.uf, m.region, m.lat, m.lon,
            d.population, d.gdp_per_capita, d.avg_income, d.urban_rate, d.economic_profile, d.demographic_source, d.reference_year
     FROM municipalities m
     LEFT JOIN municipality_demographics d ON d.municipality_code = m.code
     WHERE m.code = ? OR upper(m.uf) = upper(?)
     ORDER BY COALESCE(d.population, 0) DESC LIMIT 1`
  ).get(code, code);

  if (!muni) {
    throw new FilterError('Território não encontrado no catálogo nacional');
  }

  const artistId = (params.get('artist') || params.get('talent') || '').trim();
  const platformParam = (params.get('platform') || params.get('network') || '').trim();
  const daysParam = Number(params.get('days') || 30) || 30;

  const signals = collectTerritorialSignals(db, {
    artist: artistId,
    platform: platformParam,
    city: String(muni.code),
    days: daysParam
  });

  // Ranking de artistas com crescimento identificado nesta localidade
  const artistRankMap = new Map();
  for (const sig of signals) {
    if (!artistRankMap.has(sig.artist_id)) {
      artistRankMap.set(sig.artist_id, {
        artist_id: sig.artist_id,
        artist_name: sig.artist_name,
        best_platform: sig.platform,
        best_metric: sig.metric,
        best_metric_label: sig.metric_label,
        best_growth_pct: sig.growth_pct,
        best_formatted_pct: sig.formatted_pct,
        best_delta: sig.delta,
        best_formatted_delta: sig.formatted_delta,
        platforms_growing: [],
        signals: []
      });
    }
    const entry = artistRankMap.get(sig.artist_id);
    entry.signals.push(sig);
    if (sig.growth_pct != null && sig.growth_pct > 0 && !entry.platforms_growing.includes(sig.platform)) {
      entry.platforms_growing.push(sig.platform);
    }
    if ((sig.growth_pct ?? -999) > (entry.best_growth_pct ?? -999)) {
      entry.best_platform = sig.platform;
      entry.best_metric = sig.metric;
      entry.best_metric_label = sig.metric_label;
      entry.best_growth_pct = sig.growth_pct;
      entry.best_formatted_pct = sig.formatted_pct;
      entry.best_delta = sig.delta;
      entry.best_formatted_delta = sig.formatted_delta;
    }
  }

  const artistRanking = [...artistRankMap.values()].sort(
    (a, b) => (b.best_growth_pct ?? -999) - (a.best_growth_pct ?? -999) || b.platforms_growing.length - a.platforms_growing.length
  );

  const focusArtistId = artistId || artistRanking[0]?.artist_id || null;
  const focusArtistSignals = focusArtistId ? signals.filter(s => s.artist_id === focusArtistId) : signals;
  const focusArtistName = focusArtistId
    ? (focusArtistSignals[0]?.artist_name || db.prepare('SELECT name FROM talents WHERE id = ?').get(focusArtistId)?.name || focusArtistId)
    : null;

  // 2. Indicadores por plataforma para a localidade (e artista em foco)
  const platformIndicators = {};
  for (const plat of ALL_PLATFORMS) {
    const sig = focusArtistSignals.find(s => s.platform === plat) || signals.find(s => s.platform === plat) || null;
    if (sig) {
      platformIndicators[plat] = {
        platform: plat,
        data_status: sig.growth_pct != null ? 'disponivel' : 'parcial',
        artist_id: sig.artist_id,
        artist_name: sig.artist_name,
        metric: sig.metric,
        metric_label: sig.metric_label,
        baseline_value: sig.baseline_value,
        current_value: sig.current_value,
        delta: sig.delta,
        growth_pct: sig.growth_pct,
        formatted_pct: sig.formatted_pct,
        formatted_delta: sig.formatted_delta,
        window_start: sig.window_start,
        window_end: sig.window_end,
        source_ref: sig.source_ref,
        report_ref: sig.report_ref,
        collected_at: sig.collected_at,
        geo_quality: sig.geo_quality,
        geo_quality_label: sig.geo_quality_label,
        methodology: sig.methodology
      };
    } else {
      platformIndicators[plat] = {
        platform: plat,
        data_status: 'indisponivel',
        metric: null,
        metric_label: 'Indicador regional indisponível',
        baseline_value: null,
        current_value: null,
        delta: null,
        growth_pct: null,
        formatted_pct: 'Indisponível',
        formatted_delta: '—',
        geo_quality: 'indisponivel',
        geo_quality_label: GEO_QUALITY_LABELS.indisponivel,
        limitation_note: `A plataforma ${plat} não disponibilizou relatório municipal direto para ${muni.name}/${muni.uf} neste recorte.`
      };
    }
  }

  // 3. Série histórica de evolução (combina os pontos regionais disponíveis e a série da plataforma líder do artista)
  const leadSig = focusArtistSignals[0] || signals[0] || null;
  let historicalSeries = [];
  if (leadSig) {
    const rawHistory = db.prepare(
      `SELECT period_start, period_end, value, source, quality
       FROM regional_audience
       WHERE talent_id = ? AND municipality_code = ? AND network = ? AND metric = ?
       ORDER BY period_end ASC`
    ).all(leadSig.artist_id, String(muni.code), leadSig.platform, leadSig.metric);
    historicalSeries = rawHistory.map(r => ({
      date: r.period_end,
      period_start: r.period_start,
      value: r.value,
      formatted: formatCompactPtBr(r.value),
      source: r.source,
      granularity: 'municipality'
    }));
  }

  // 4. Diagnóstico do Radar
  const growingPlats = Object.values(platformIndicators).filter(p => p.growth_pct != null && p.growth_pct > 0);
  const originDiagnosis = classifyGrowthOrigin({
    growthPct: leadSig?.growth_pct ?? null,
    growingPlatformsCount: growingPlats.length,
    hasKnownCampaign: false,
    isConfirmedOrganicReport: false
  });

  const radarDiagnosis = leadSig
    ? {
        status: 'active_signal',
        headline:
          growingPlats.length >= 2
            ? `Crescimento simultâneo em ${growingPlats.length} plataformas (${growingPlats.map(p => p.platform).join(', ')}), com ${originDiagnosis.label.toLowerCase()} em ${muni.name}/${muni.uf}.`
            : `Movimento de crescimento identificado em ${leadSig.platform} (${leadSig.formatted_pct} em ${leadSig.metric_label.toLowerCase()}) para ${leadSig.artist_name} em ${muni.name}/${muni.uf}.`,
        intensity: leadSig.intensity,
        consistency: historicalSeries.length >= 2 ? 'Série temporal comparável com janela anterior auditada' : 'Observação única inicial',
        origin_class: originDiagnosis.code,
        origin_label: originDiagnosis.label,
        origin_explanation: originDiagnosis.explanation,
        confidence: leadSig.geo_quality === 'direta' ? 'Alta (relatório regional direto da plataforma)' : 'Média',
        campaigns_identified: 'Nenhuma campanha paga identificada no período'
      }
    : {
        status: 'no_direct_signal',
        headline: `Sem relatório municipal direto das plataformas para ${focusArtistName || 'o filtro atual'} em ${muni.name}/${muni.uf}.`,
        intensity: 'unavailable',
        consistency: 'Granularidade municipal indisponível nas fontes para este recorte',
        origin_class: 'indeterminado',
        origin_label: ORIGIN_CLASS_LABELS.indeterminado,
        origin_explanation: 'O Radar não atribui percentuais nacionais do artista a municípios sem evidência geográfica direta.',
        confidence: 'Indisponível no nível municipal',
        campaigns_identified: 'Não aplicável'
      };

  // 5. Evidências & Rastreabilidade
  const evidences = signals.map(s => ({
    platform: s.platform,
    artist_name: s.artist_name,
    metric: s.metric_label,
    source_ref: s.source_ref,
    report_ref: s.report_ref,
    granularity: 'Município (Código IBGE ' + muni.code + ')',
    window: `${s.window_start} → ${s.window_end}`,
    collected_at: s.collected_at,
    geo_quality: s.geo_quality,
    geo_quality_label: s.geo_quality_label,
    methodology: s.methodology
  }));

  // 6. Ações Estratégicas Recomendadas
  const strategicActions = leadSig
    ? buildStrategicRecommendations({
        artistName: leadSig.artist_name,
        territoryName: muni.name,
        uf: muni.uf,
        leadPlatform: leadSig.platform,
        growthPct: leadSig.growth_pct,
        growingPlatforms: growingPlats.map(p => p.platform),
        geoQuality: leadSig.geo_quality
      })
    : [];

  // Oportunidades comerciais já abertas para este território (estritamente isoladas por login quando autenticado)
  const existingOpportunities = userId
    ? db.prepare(
        `SELECT * FROM user_territorial_opportunities WHERE user_id = ? AND territory_id = ? AND (? = '' OR artist_id = ?) ORDER BY created_at DESC`
      ).all(userId, String(muni.code), focusArtistId || '', focusArtistId || '')
    : db.prepare(
        `SELECT * FROM territorial_opportunities WHERE territory_id = ? AND (? = '' OR artist_id = ?) ORDER BY created_at DESC`
      ).all(String(muni.code), focusArtistId || '', focusArtistId || '');

  return {
    ok: true,
    data_status: leadSig ? 'disponivel' : 'indisponivel',
    // Prioridade 1: Localidade, artista ou ranking, janela temporal e última atualização
    header: {
      territory_id: String(muni.code),
      name: muni.name,
      uf: muni.uf,
      region: muni.region,
      granularity: 'municipality',
      operation_mode: artistId ? 'directed' : 'discovery',
      focus_artist_id: focusArtistId,
      focus_artist_name: focusArtistName,
      window_days: daysParam,
      window_start: leadSig?.window_start || null,
      window_end: leadSig?.window_end || null,
      last_updated_at: leadSig?.collected_at || null
    },
    artist_ranking: artistRanking,
    // Prioridade 2: Indicadores por plataforma
    platform_indicators: platformIndicators,
    // Prioridade 3: Série histórica
    historical_series: {
      platform: leadSig?.platform || null,
      metric_label: leadSig?.metric_label || null,
      points: historicalSeries
    },
    // Prioridade 4: Diagnóstico do Radar
    radar_diagnosis: radarDiagnosis,
    // Prioridade 5: Evidências e limitações
    evidences,
    // Prioridade 6: Ações estratégicas e prospecção comercial
    strategic_actions: strategicActions,
    existing_opportunities: existingOpportunities,
    // Prioridade 7: Contexto IBGE exclusivamente em seção complementar secundária
    complementary_ibge_context: {
      notice: 'Camada complementar secundária (IBGE). Estes dados não determinam nem alteram os indicadores de crescimento artístico.',
      population: muni.population ?? null,
      gdp_per_capita: muni.gdp_per_capita ?? null,
      avg_income: muni.avg_income ?? null,
      urban_rate: muni.urban_rate ?? null,
      economic_profile: muni.economic_profile || null,
      source: muni.demographic_source || 'IBGE — Censo Demográfico / PIB dos Municípios'
    }
  };
}

/**
 * Lista alertas territoriais ativos com filtros (Seção 10: GET /api/radar/territorial-alerts).
 */
export function listTerritorialAlerts(db, params = new URLSearchParams(), options = {}) {
  const userId = String(options?.userId || options?.user?.id || '').trim();
  // Garante que os alertas estejam sincronizados com os sinais atuais
  buildTerritorialIntelligenceMap(db, params);

  const artistId = (params.get('artist') || params.get('talent') || '').trim();
  const platformParam = (params.get('platform') || params.get('network') || '').trim();
  const ufParam = (params.get('uf') || '').trim().toUpperCase();
  const statusParam = (params.get('status') || '').trim();

  const rows = userId
    ? db.prepare(
        `SELECT a.*, t.name AS artist_name,
                COALESCE(uas.status, a.status) AS effective_status,
                COALESCE(uas.notes, '') AS user_notes
         FROM territorial_alerts a
         JOIN talents t ON t.id = a.artist_id
         LEFT JOIN user_alert_states uas ON uas.alert_id = a.alert_id AND uas.user_id = ?
         WHERE (? = '' OR a.artist_id = ?)
           AND (? = '' OR a.platform = ?)
           AND (? = '' OR a.uf = ?)
           AND (? = '' OR COALESCE(uas.status, a.status) = ?)
         ORDER BY a.growth_pct DESC, a.updated_at DESC`
      ).all(
        userId,
        artistId, artistId,
        platformParam, platformParam,
        ufParam, ufParam,
        statusParam, statusParam
      )
    : db.prepare(
        `SELECT a.*, t.name AS artist_name
         FROM territorial_alerts a
         JOIN talents t ON t.id = a.artist_id
         WHERE (? = '' OR a.artist_id = ?)
           AND (? = '' OR a.platform = ?)
           AND (? = '' OR a.uf = ?)
           AND (? = '' OR a.status = ?)
         ORDER BY a.growth_pct DESC, a.updated_at DESC`
      ).all(
        artistId, artistId,
        platformParam, platformParam,
        ufParam, ufParam,
        statusParam, statusParam
      );

  return {
    ok: true,
    scopedToUser: Boolean(userId),
    total: rows.length,
    items: rows.map(r => ({
      ...r,
      status: r.effective_status || r.status,
      origin_label: ORIGIN_CLASS_LABELS[r.origin_class] || r.origin_class,
      geo_quality_label: GEO_QUALITY_LABELS[r.geo_quality] || r.geo_quality,
      recommendations: buildStrategicRecommendations({
        artistName: r.artist_name,
        territoryName: r.territory_name,
        uf: r.uf,
        leadPlatform: r.platform,
        growthPct: r.growth_pct,
        growingPlatforms: [r.platform],
        geoQuality: r.geo_quality
      })
    }))
  };
}

/**
 * Encaminha um alerta ou sinal territorial para Prospecção Comercial de forma idempotente (Seções 8 e 10: POST /api/radar/territorial-opportunities).
 * Reprocessar o mesmo episódio e ação não duplica a oportunidade (Seção 12).
 * Quando `options.userId` está presente, grava exclusivamente no pipeline privado do login (`user_territorial_opportunities`).
 */
export function createTerritorialOpportunity(db, payload = {}, options = {}) {
  const userId = String(options?.userId || options?.user?.id || '').trim();
  const alertIdRaw = String(payload.alert_id || '').trim();
  const artistId = String(payload.artist_id || payload.talent_id || '').trim();
  const territoryId = String(payload.territory_id || payload.city_code || '').trim();
  const platform = String(payload.platform || 'Instagram').trim();
  const actionType = String(payload.action_type || 'prospeccao_comercial').trim();

  if (!artistId || !territoryId) {
    throw new FilterError('Informe artist_id e territory_id para iniciar a prospecção comercial');
  }

  const artist = db.prepare('SELECT id, name FROM talents WHERE id = ? AND blocked = 0').get(artistId);
  if (!artist) throw new FilterError('Artista não encontrado para prospecção');

  const muni = db.prepare('SELECT code, name, uf, region FROM municipalities WHERE code = ?').get(territoryId);
  if (!muni) throw new FilterError('Município não encontrado para prospecção');

  // Garante que os alertas do artista/território existam caso haja sinal
  buildTerritorialIntelligenceMap(db, new URLSearchParams({ artist: artistId, city: territoryId }));

  let alertRow = alertIdRaw
    ? db.prepare('SELECT * FROM territorial_alerts WHERE alert_id = ?').get(alertIdRaw)
    : db.prepare('SELECT * FROM territorial_alerts WHERE artist_id = ? AND territory_id = ? ORDER BY growth_pct DESC LIMIT 1').get(artistId, territoryId);

  const nowIso = new Date().toISOString();
  if (!alertRow) {
    // Cria alerta rastreável se foi acionado manualmente pelo operador para o território
    const fallbackAlertId = alertIdRaw || `al:${artistId}:${territoryId}:${platform}:manual`;
    const epKey = `ep:${artistId}:${territoryId}:${platform}:manual`;
    db.prepare(
      `INSERT INTO territorial_alerts(
         alert_id, episode_key, artist_id, territory_id, territory_name, uf, region, granularity,
         platform, metric, baseline_value, current_value, delta, growth_pct, window_start, window_end,
         source_ref, geo_quality, rule_version, intensity, confidence, origin_class, status, detected_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'municipality', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'direta', '1.0', 'moderate', 'media', 'possivel_crescimento_espontaneo', ?, ?, ?)
       ON CONFLICT(episode_key) DO UPDATE SET updated_at = excluded.updated_at`
    ).run(
      fallbackAlertId,
      epKey,
      artist.id,
      String(muni.code),
      muni.name,
      muni.uf,
      muni.region,
      platform,
      String(payload.metric || 'followers'),
      payload.baseline_value ?? null,
      payload.current_value ?? null,
      payload.delta ?? null,
      payload.growth_pct ?? null,
      String(payload.window_start || nowIso.slice(0, 10)),
      String(payload.window_end || nowIso.slice(0, 10)),
      String(payload.source_ref || 'Encaminhamento Operacional Radar'),
      userId ? 'novo' : 'encaminhado',
      nowIso,
      nowIso
    );
    alertRow = db.prepare('SELECT * FROM territorial_alerts WHERE episode_key = ?').get(epKey);
  } else if (!userId) {
    db.prepare("UPDATE territorial_alerts SET status = 'encaminhado', updated_at = ? WHERE alert_id = ?").run(nowIso, alertRow.alert_id);
  }

  const actionTitles = {
    prospeccao_comercial: `Prospecção de contratantes, produtores e casas de shows em ${muni.name}/${muni.uf}`,
    divulgacao_regional: `Divulgação regional (rádios, influenciadores e imprensa) em ${muni.name}/${muni.uf}`,
    campanha_geolocalizada: `Campanha de mídia geolocalizada para ${artist.name} em ${muni.name}/${muni.uf}`,
    roteiro_turne_patrocinio: `Inclusão de ${muni.name}/${muni.uf} em roteiro de turnê e captação de patrocínio`
  };
  const actionTitle = payload.action_title || actionTitles[actionType] || actionTitles.prospeccao_comercial;
  const reason =
    payload.reason ||
    `Oportunidade gerada a partir de sinal em ${alertRow.platform} (${alertRow.growth_pct != null ? `+${Number(alertRow.growth_pct).toFixed(1).replace('.', ',')}%` : 'monitoramento ativo'}) em ${muni.name}/${muni.uf} (${alertRow.source_ref}).`;

  if (userId) {
    db.prepare(
      `INSERT INTO user_alert_states(user_id, alert_id, status, notes, updated_at)
       VALUES (?, ?, 'encaminhado', '', ?)
       ON CONFLICT(user_id, alert_id) DO UPDATE SET status = 'encaminhado', updated_at = excluded.updated_at`
    ).run(userId, alertRow.alert_id, nowIso);

    const existing = db
      .prepare('SELECT * FROM user_territorial_opportunities WHERE user_id = ? AND alert_id = ? AND action_type = ?')
      .get(userId, alertRow.alert_id, actionType);

    if (existing) {
      return {
        ok: true,
        scopedToUser: true,
        userId,
        created: false,
        idempotent_reused: true,
        opportunity: existing,
        alert: { ...alertRow, status: 'encaminhado' }
      };
    }

    const oppId = `uopp:${userId}:${alertRow.alert_id}:${actionType}`;
    const ownerLabel = String(payload.owner || options?.user?.displayName || 'Meu Pipeline').slice(0, 120);
    const notes = String(payload.notes || '').slice(0, 1000);
    db.prepare(
      `INSERT INTO user_territorial_opportunities(
         opportunity_id, user_id, alert_id, artist_id, territory_id, territory_name, uf, platform, metric,
         growth_pct, delta, action_type, action_title, reason, owner, status, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'em_prospeccao', ?, ?, ?)`
    ).run(
      oppId,
      userId,
      alertRow.alert_id,
      artist.id,
      String(muni.code),
      muni.name,
      muni.uf,
      alertRow.platform,
      alertRow.metric,
      alertRow.growth_pct,
      alertRow.delta,
      actionType,
      actionTitle,
      reason,
      ownerLabel,
      notes,
      nowIso,
      nowIso
    );
    const createdRow = db.prepare('SELECT * FROM user_territorial_opportunities WHERE opportunity_id = ?').get(oppId);
    return {
      ok: true,
      scopedToUser: true,
      userId,
      created: true,
      idempotent_reused: false,
      opportunity: createdRow,
      alert: { ...alertRow, status: 'encaminhado' }
    };
  }

  const existing = db.prepare(
    'SELECT * FROM territorial_opportunities WHERE alert_id = ? AND action_type = ?'
  ).get(alertRow.alert_id, actionType);

  if (existing) {
    return {
      ok: true,
      created: false,
      idempotent_reused: true,
      opportunity: existing,
      alert: alertRow
    };
  }

  const oppId = `opp:${alertRow.alert_id}:${actionType}`;

  db.prepare(
    `INSERT INTO territorial_opportunities(
       opportunity_id, alert_id, artist_id, territory_id, territory_name, uf, platform, metric,
       growth_pct, delta, action_type, action_title, reason, owner, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'em_prospeccao', ?, ?)`
  ).run(
    oppId,
    alertRow.alert_id,
    artist.id,
    String(muni.code),
    muni.name,
    muni.uf,
    alertRow.platform,
    alertRow.metric,
    alertRow.growth_pct,
    alertRow.delta,
    actionType,
    actionTitle,
    reason,
    String(payload.owner || 'Equipe Comercial Radar'),
    nowIso,
    nowIso
  );

  const createdRow = db.prepare('SELECT * FROM territorial_opportunities WHERE opportunity_id = ?').get(oppId);
  return {
    ok: true,
    created: true,
    idempotent_reused: false,
    opportunity: createdRow,
    alert: alertRow
  };
}
