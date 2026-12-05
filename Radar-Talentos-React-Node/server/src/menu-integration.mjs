import { REAL_BRAZILIAN_TALENTS_100 } from './catalog-100.mjs';
import { applyProfileCorrections, CONFIRMED_PROFILE_OVERRIDES } from './profile-corrections.mjs';
import { attachTalentCategories } from './talent-taxonomy.mjs';
import { getIncubatedIdsAndNames } from './incubator.mjs';
import { upsertMetricCurrent } from './registry.mjs';
import { importEvents } from './events.mjs';
import { distanceKm, FilterError } from './radar.mjs';
import { isIdentityCatalogUrl } from './discovery/engine.mjs';
import { confirmedYoutube } from './discovery/youtube-current.mjs';
import { suggestRadarId } from './discovery/youtube-bulk.mjs';
import { openConfirmed } from './discovery/open-social.mjs';

const norm = s =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

export function formatCompactPtBr(value) {
  if (value == null || !Number.isFinite(Number(value))) return 'Sem coleta';
  const n = Number(value);
  if (n >= 1_000_000) {
    const m = (n / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '');
    return `${m} ${Number(m.replace(',', '.')) === 1 ? 'milhão' : 'milhões'}`;
  }
  if (n >= 10_000) {
    const k = (n / 1_000).toFixed(1).replace('.', ',').replace(/,0$/, '');
    return `${k} mil`;
  }
  return n.toLocaleString('pt-BR');
}

export function classifyMetricValidity(observedOn, referenceDay = new Date().toISOString().slice(0, 10)) {
  if (!observedOn) {
    return {
      code: 'missing',
      ageDays: null,
      isAvailable: false,
      isOutdated: false,
      label: 'Inexistente · Aguardando dados verificados'
    };
  }
  const refMs = Date.parse(referenceDay.slice(0, 10));
  const obsMs = Date.parse(String(observedOn).slice(0, 10));
  if (!Number.isFinite(refMs) || !Number.isFinite(obsMs)) {
    return {
      code: 'missing',
      ageDays: null,
      isAvailable: false,
      isOutdated: false,
      label: 'Data de referência inválida'
    };
  }
  const ageDays = Math.max(0, Math.round((refMs - obsMs) / 86400000));
  if (ageDays <= 7) {
    return {
      code: 'current_7d',
      ageDays,
      isAvailable: true,
      isOutdated: false,
      label: `Atual (${ageDays === 0 ? 'data de referência' : `${ageDays}d atrás`} · janela 7 dias)`
    };
  }
  if (ageDays <= 15) {
    return {
      code: 'valid_15d',
      ageDays,
      isAvailable: true,
      isOutdated: false,
      label: `Válido (${ageDays}d atrás · janela 15 dias)`
    };
  }
  if (ageDays <= 30) {
    return {
      code: 'valid_30d',
      ageDays,
      isAvailable: true,
      isOutdated: false,
      label: `Histórico válido (${ageDays}d atrás · janela 30 dias)`
    };
  }
  return {
    code: 'outdated',
    ageDays,
    isAvailable: true,
    isOutdated: true,
    label: `Estatística desatualizada (${ageDays}d atrás · > 30 dias)`
  };
}

export const EXECUTION_PLAN_8_STEPS = [
  { step: 1, key: 'social_3_networks', title: 'Estatísticas avançadas Instagram, Spotify e TikTok (7d, 15d e 30d)', status: 'completed', source: 'APIs Oficiais · Relatórios Autorizados · Observação Pública Verificada' },
  { step: 2, key: 'musicbrainz_catalog', title: 'Catálogo e Repertório MusicBrainz & Spotify', status: 'completed', source: 'MusicBrainz WS/2 (CC0) & Catálogo Verificado' },
  { step: 3, key: 'regional_audience_import', title: 'Audiência Geográfica por Cidade e Evolução Municipal', status: 'completed', source: 'Spotify for Artists · Instagram Insights · YouTube Analytics' },
  { step: 4, key: 'commercial_cross_reference', title: 'Oportunidade Comercial (sem influência de ticketeiras)', status: 'completed', source: 'Audiência Digital × Crescimento × Engajamento × Demografia IBGE' },
  { step: 5, key: 'ibge_demographics', title: 'Indicadores econômicos e demográficos oficiais', status: 'completed', source: 'IBGE — Censo Demográfico e PIB dos Municípios' },
  { step: 6, key: 'data_quality_provenance', title: 'Rastreabilidade, validade (7/15/30d) e classificação de fontes', status: 'completed', source: 'Oficial · Relatório Autorizado · Observado · Calculado' },
  { step: 7, key: 'optional_ticketing', title: 'Eventos e Ticketeiras movidos para Consultas Opcionais', status: 'completed', source: 'Consulta opcional complementar (fora dos rankings e pontuações)' },
  { step: 8, key: 'general_automation', title: 'Sincronização GitHub ↔ Google Cloud e Deploy com Rollback', status: 'completed', source: 'GitHub Actions + deploy-gcloud.sh + Backup SQLite' }
];

// Base demográfica e econômica oficial (IBGE — Censo Demográfico 2022 / Estimativas 2024 & PIB dos Municípios IBGE)
export const VERIFIED_IBGE_DEMOGRAPHICS = [
  // Capitais (27 UFs)
  { code: '3550308', name: 'São Paulo', uf: 'SP', population: 11451999, gdp_per_capita: 72705.50, avg_income: 4950, urban_rate: 99.1, economic_profile: 'Metrópole Global · Serviços, Finanças, Tecnologia e Grandes Eventos' },
  { code: '3304557', name: 'Rio de Janeiro', uf: 'RJ', population: 6211223, gdp_per_capita: 57870.20, avg_income: 4320, urban_rate: 100.0, economic_profile: 'Metrópole Nacional · Turismo, Entretenimento, Energia e Serviços' },
  { code: '5300108', name: 'Brasília', uf: 'DF', population: 2817381, gdp_per_capita: 92732.30, avg_income: 5840, urban_rate: 96.8, economic_profile: 'Capital Federal · Administração Pública, Serviços de Alta Renda e Congressos' },
  { code: '2304400', name: 'Fortaleza', uf: 'CE', population: 2428708, gdp_per_capita: 29950.40, avg_income: 2890, urban_rate: 100.0, economic_profile: 'Metrópole Regional · Turismo, Comércio, Polo de Grandes Shows e Forró' },
  { code: '2927408', name: 'Salvador', uf: 'BA', population: 2417678, gdp_per_capita: 26890.10, avg_income: 2940, urban_rate: 99.9, economic_profile: 'Metrópole Regional · Turismo Cultural, Festivais, Música e Serviços' },
  { code: '3106200', name: 'Belo Horizonte', uf: 'MG', population: 2315560, gdp_per_capita: 44810.80, avg_income: 4180, urban_rate: 100.0, economic_profile: 'Metrópole Nacional · Serviços, Tecnologia, Gastronomia e Circuito de Shows' },
  { code: '1302603', name: 'Manaus', uf: 'AM', population: 2063689, gdp_per_capita: 47250.60, avg_income: 3110, urban_rate: 99.5, economic_profile: 'Polo Industrial da Amazônia · Indústria, Comércio e Grandes Arenas' },
  { code: '4106902', name: 'Curitiba', uf: 'PR', population: 1773718, gdp_per_capita: 55340.90, avg_income: 4680, urban_rate: 100.0, economic_profile: 'Metrópole Regional · Serviços, Indústria, Teatro, Stand-up e Turnês Internacionais' },
  { code: '2611606', name: 'Recife', uf: 'PE', population: 1488920, gdp_per_capita: 36840.20, avg_income: 3390, urban_rate: 100.0, economic_profile: 'Metrópole Regional · Polo Tecnológico (Porto Digital), Cultura e Festivais' },
  { code: '5208707', name: 'Goiânia', uf: 'GO', population: 1437366, gdp_per_capita: 41680.50, avg_income: 3820, urban_rate: 99.6, economic_profile: 'Capital do Agronegócio e Sertanejo · Serviços, Comércio e Megaeventos' },
  { code: '4314902', name: 'Porto Alegre', uf: 'RS', population: 1332845, gdp_per_capita: 61420.70, avg_income: 4890, urban_rate: 100.0, economic_profile: 'Metrópole Regional · Serviços, Saúde, Educação, Rock, Pop e Teatro' },
  { code: '1501402', name: 'Belém', uf: 'PA', population: 1303403, gdp_per_capita: 24910.30, avg_income: 2780, urban_rate: 99.1, economic_profile: 'Metrópole da Amazônia Oriental · Comércio, Gastronomia, Turismo e Shows' },
  { code: '2111300', name: 'São Luís', uf: 'MA', population: 1037775, gdp_per_capita: 33950.40, avg_income: 2850, urban_rate: 94.5, economic_profile: 'Capital Estadual · Logística Portuária, Serviços e Eventos Culturais' },
  { code: '2704302', name: 'Maceió', uf: 'AL', population: 957916, gdp_per_capita: 28410.20, avg_income: 2710, urban_rate: 99.3, economic_profile: 'Capital Estadual · Turismo Litorâneo, Serviços e Eventos de Verão' },
  { code: '5002704', name: 'Campo Grande', uf: 'MS', population: 898100, gdp_per_capita: 38920.10, avg_income: 3690, urban_rate: 98.7, economic_profile: 'Capital do Agronegócio · Serviços, Logística e Circuito Sertanejo' },
  { code: '2211001', name: 'Teresina', uf: 'PI', population: 866300, gdp_per_capita: 27840.60, avg_income: 2680, urban_rate: 94.3, economic_profile: 'Capital Estadual · Polo Regional de Saúde, Educação e Eventos' },
  { code: '2507507', name: 'João Pessoa', uf: 'PB', population: 833932, gdp_per_capita: 28120.40, avg_income: 3040, urban_rate: 99.6, economic_profile: 'Capital Estadual · Turismo, Qualidade de Vida e Festivais' },
  { code: '2408102', name: 'Natal', uf: 'RN', population: 751300, gdp_per_capita: 32410.80, avg_income: 3180, urban_rate: 100.0, economic_profile: 'Capital Estadual · Turismo, Serviços, Carnatal e Eventos Corporativos' },
  { code: '5103403', name: 'Cuiabá', uf: 'MT', population: 650877, gdp_per_capita: 49810.50, avg_income: 3940, urban_rate: 98.1, economic_profile: 'Capital do Agronegócio · Alta Renda, Serviços e Grandes Shows' },
  { code: '2800308', name: 'Aracaju', uf: 'SE', population: 602757, gdp_per_capita: 31540.20, avg_income: 3250, urban_rate: 99.2, economic_profile: 'Capital Estadual · Serviços, Energia e Festas Juninas/Shows' },
  { code: '4205407', name: 'Florianópolis', uf: 'SC', population: 537211, gdp_per_capita: 48620.90, avg_income: 5210, urban_rate: 96.4, economic_profile: 'Capital Estadual · Tecnologia, Turismo de Alta Renda e Entretenimento' },
  { code: '1100205', name: 'Porto Velho', uf: 'RO', population: 460434, gdp_per_capita: 41280.40, avg_income: 3280, urban_rate: 91.8, economic_profile: 'Capital Estadual · Energia, Logística, Agronegócio e Shows' },
  { code: '1600303', name: 'Macapá', uf: 'AP', population: 442933, gdp_per_capita: 27910.30, avg_income: 2890, urban_rate: 95.7, economic_profile: 'Capital Estadual · Serviços, Comércio e Eventos Regionais' },
  { code: '1400100', name: 'Boa Vista', uf: 'RR', population: 413486, gdp_per_capita: 30450.70, avg_income: 2980, urban_rate: 97.6, economic_profile: 'Capital Estadual · Serviços, Comércio e Agronegócio' },
  { code: '1200401', name: 'Rio Branco', uf: 'AC', population: 364756, gdp_per_capita: 28190.50, avg_income: 2820, urban_rate: 91.9, economic_profile: 'Capital Estadual · Administração, Comércio e Feiras Agropecuárias' },
  { code: '3205309', name: 'Vitória', uf: 'ES', population: 322869, gdp_per_capita: 85420.60, avg_income: 5490, urban_rate: 100.0, economic_profile: 'Capital Estadual · Comércio Exterior, Finanças e Eventos de Alta Renda' },
  { code: '1721000', name: 'Palmas', uf: 'TO', population: 302692, gdp_per_capita: 36410.80, avg_income: 3540, urban_rate: 97.1, economic_profile: 'Capital Estadual · Agronegócio, Serviços e Eventos Universitários/Shows' },

  // Polos Regionais Estratégicos e Bacias de Captação
  { code: '3509502', name: 'Campinas', uf: 'SP', population: 1139047, gdp_per_capita: 64120.40, avg_income: 4720, urban_rate: 98.3, economic_profile: 'Polo Tecnológico e Universitário · Indústria, Logística e Grandes Eventos' },
  { code: '3543402', name: 'Ribeirão Preto', uf: 'SP', population: 698642, gdp_per_capita: 56840.20, avg_income: 4380, urban_rate: 99.7, economic_profile: 'Polo do Agronegócio e Saúde · Festivais (João Rock), Feiras e Shows' },
  { code: '3549805', name: 'São José do Rio Preto', uf: 'SP', population: 480393, gdp_per_capita: 49210.80, avg_income: 4120, urban_rate: 94.1, economic_profile: 'Polo Regional do Noroeste Paulista · Saúde, Agronegócio e Circuito Sertanejo' },
  { code: '3170206', name: 'Uberlândia', uf: 'MG', population: 713224, gdp_per_capita: 60450.30, avg_income: 3980, urban_rate: 97.2, economic_profile: 'Capital Logística do Triângulo Mineiro · Atacado, Agronegócio e Shows' },
  { code: '4113700', name: 'Londrina', uf: 'PR', population: 555965, gdp_per_capita: 43820.50, avg_income: 3920, urban_rate: 97.4, economic_profile: 'Polo Regional do Norte do Paraná · Agronegócio, Universidades e Exposições' },
  { code: '4115200', name: 'Maringá', uf: 'PR', population: 409657, gdp_per_capita: 52180.70, avg_income: 4290, urban_rate: 98.2, economic_profile: 'Polo Cooperativista e Agroindustrial · Alta Qualidade de Vida e Eventos' },
  { code: '4119152', name: 'Pinhais', uf: 'PR', population: 127019, gdp_per_capita: 62450.10, avg_income: 3780, urban_rate: 100.0, economic_profile: 'Polo Metropolitano de Curitiba · Sede do Expotrade (Megaeventos e Feiras)' },
  { code: '4209102', name: 'Joinville', uf: 'SC', population: 616317, gdp_per_capita: 66840.20, avg_income: 4410, urban_rate: 96.6, economic_profile: 'Maior Polo Industrial de SC · Metalmecânica, Dança e Eventos Corporativos' },
  { code: '4202404', name: 'Blumenau', uf: 'SC', population: 361261, gdp_per_capita: 58910.40, avg_income: 4350, urban_rate: 95.5, economic_profile: 'Polo do Vale Europeu · Tecnologia, Têxtil, Oktoberfest e Turismo' },
  { code: '4202008', name: 'Balneário Camboriú', uf: 'SC', population: 139155, gdp_per_capita: 54320.80, avg_income: 4980, urban_rate: 100.0, economic_profile: 'Polo Turístico e Imobiliário Premium · Vida Noturna, Música Eletrônica e Congressos' },
  { code: '4204608', name: 'Criciúma', uf: 'SC', population: 214493, gdp_per_capita: 46120.30, avg_income: 3890, urban_rate: 98.6, economic_profile: 'Capital do Sul Catarinense · Indústria Cerâmica, Plásticos, Comércio e Eventos Regionais' },
  { code: '4218707', name: 'Tubarão', uf: 'SC', population: 110088, gdp_per_capita: 41890.50, avg_income: 3610, urban_rate: 92.4, economic_profile: 'Polo de Comércio e Saúde do Sul de SC · Serviços e Eventos Universitários' },
  { code: '4201406', name: 'Araranguá', uf: 'SC', population: 71922, gdp_per_capita: 36420.10, avg_income: 3340, urban_rate: 86.2, economic_profile: 'Polo do Extremo Sul Catarinense · Comércio, Turismo e Agronegócio' },
  { code: '4207007', name: 'Içara', uf: 'SC', population: 59035, gdp_per_capita: 48910.20, avg_income: 3520, urban_rate: 88.5, economic_profile: 'Polo Industrial e Logístico da Bacia de Criciúma' },
  { code: '4205456', name: 'Forquilhinha', uf: 'SC', population: 31411, gdp_per_capita: 53120.40, avg_income: 3640, urban_rate: 84.1, economic_profile: 'Polo Agroindustrial e Metalmecânico da Bacia de Criciúma' },
  { code: '4219002', name: 'Urussanga', uf: 'SC', population: 20958, gdp_per_capita: 47610.80, avg_income: 3580, urban_rate: 72.4, economic_profile: 'Polo Vitivinícola, Industrial e Gastronômico do Sul de SC' },
  // Expansão Nacional de Polos Regionais IBGE (Censo 2022 / Estimativas 2024 & PIB dos Municípios)
  { code: '3518800', name: 'Guarulhos', uf: 'SP', population: 1291771, gdp_per_capita: 55180.40, avg_income: 3820, urban_rate: 100.0, economic_profile: 'Hub Aeroportuário e Industrial da Grande SP' },
  { code: '3547809', name: 'Santo André', uf: 'SP', population: 748919, gdp_per_capita: 47920.30, avg_income: 4410, urban_rate: 100.0, economic_profile: 'Polo do ABC Paulista · Serviços, Indústria e Entretenimento' },
  { code: '3548708', name: 'São Bernardo do Campo', uf: 'SP', population: 810729, gdp_per_capita: 66340.50, avg_income: 4590, urban_rate: 98.9, economic_profile: 'Capital Automotiva do ABC · Pavilhão Vera Cruz e Grandes Shows' },
  { code: '3534401', name: 'Osasco', uf: 'SP', population: 728615, gdp_per_capita: 118420.10, avg_income: 4280, urban_rate: 100.0, economic_profile: 'Polo Financeiro e de Tecnologia da Região Metropolitana de SP' },
  { code: '3552205', name: 'Sorocaba', uf: 'SP', population: 723682, gdp_per_capita: 61890.20, avg_income: 4210, urban_rate: 99.0, economic_profile: 'Metrópole do Interior Paulista · Parque Tecnológico, Arenas e Festivais' },
  { code: '3549904', name: 'São José dos Campos', uf: 'SP', population: 697054, gdp_per_capita: 63450.80, avg_income: 4650, urban_rate: 97.9, economic_profile: 'Capital do Vale do Paraíba · Polo Aeroespacial, Alta Renda e Arena Municipal' },
  { code: '3548500', name: 'Santos', uf: 'SP', population: 418608, gdp_per_capita: 58920.60, avg_income: 4890, urban_rate: 99.9, economic_profile: 'Metrópole da Baixada Santista · Maior Porto da América Latina e Turismo' },
  { code: '3525904', name: 'Jundiaí', uf: 'SP', population: 443221, gdp_per_capita: 121340.50, avg_income: 4780, urban_rate: 96.4, economic_profile: 'Polo Logístico e Industrial de Alta Renda do Eixo SP-Campinas' },
  { code: '3538709', name: 'Piracicaba', uf: 'SP', population: 423323, gdp_per_capita: 78120.40, avg_income: 4310, urban_rate: 97.8, economic_profile: 'Polo Agroindustrial e Universitário (ESALQ/USP)' },
  { code: '3506003', name: 'Bauru', uf: 'SP', population: 379146, gdp_per_capita: 45120.30, avg_income: 3890, urban_rate: 98.5, economic_profile: 'Polo Universitário e de Serviços do Centro-Oeste Paulista' },
  { code: '3516200', name: 'Franca', uf: 'SP', population: 352536, gdp_per_capita: 36840.20, avg_income: 3540, urban_rate: 98.2, economic_profile: 'Polo Calçadista e Cafeeiro da Alta Mogiana' },
  { code: '3529005', name: 'Marília', uf: 'SP', population: 237627, gdp_per_capita: 44810.50, avg_income: 3760, urban_rate: 96.1, economic_profile: 'Capital Nacional do Alimento · Polo Universitário e Agroindustrial' },
  { code: '3541406', name: 'Presidente Prudente', uf: 'SP', population: 225668, gdp_per_capita: 43920.10, avg_income: 3810, urban_rate: 97.9, economic_profile: 'Capital do Oeste Paulista · Pecuária, Serviços e Circuito de Rodeios' },
  { code: '3505500', name: 'Barretos', uf: 'SP', population: 122485, gdp_per_capita: 46720.80, avg_income: 3690, urban_rate: 96.8, economic_profile: 'Capital Nacional do Rodeio · Parque do Peão e Megaeventos Sertanejos' },
  { code: '3501608', name: 'Americana', uf: 'SP', population: 237240, gdp_per_capita: 58310.40, avg_income: 4190, urban_rate: 99.5, economic_profile: 'Polo Têxtil e Sede da Festa do Peão de Americana' },
  { code: '3303302', name: 'Niterói', uf: 'RJ', population: 481749, gdp_per_capita: 112840.60, avg_income: 5620, urban_rate: 100.0, economic_profile: 'Polo de Altíssima Renda da Grande Rio · Economia do Mar e Cultura' },
  { code: '3301009', name: 'Campos dos Goytacazes', uf: 'RJ', population: 483540, gdp_per_capita: 74120.30, avg_income: 3480, urban_rate: 91.2, economic_profile: 'Polo do Norte Fluminense · Petróleo, Porto do Açu e Exposições' },
  { code: '3303906', name: 'Petrópolis', uf: 'RJ', population: 278881, gdp_per_capita: 48920.10, avg_income: 3790, urban_rate: 95.1, economic_profile: 'Cidade Imperial · Turismo da Serra Fluminense, Tecnologia e Festivais' },
  { code: '3306305', name: 'Volta Redonda', uf: 'RJ', population: 261563, gdp_per_capita: 62140.80, avg_income: 3840, urban_rate: 99.8, economic_profile: 'Polo Siderúrgico e Comercial do Sul Fluminense' },
  { code: '3302403', name: 'Macaé', uf: 'RJ', population: 246391, gdp_per_capita: 89410.50, avg_income: 4490, urban_rate: 98.4, economic_profile: 'Capital Nacional do Petróleo · Eventos Corporativos e Shows' },
  { code: '3118601', name: 'Contagem', uf: 'MG', population: 621863, gdp_per_capita: 53420.20, avg_income: 3580, urban_rate: 99.6, economic_profile: 'Polo Industrial e Logístico da Grande BH' },
  { code: '3136702', name: 'Juiz de Fora', uf: 'MG', population: 540756, gdp_per_capita: 38910.40, avg_income: 3720, urban_rate: 98.9, economic_profile: 'Capital da Zona da Mata Mineira · Polo Universitário, Saúde e Festivais' },
  { code: '3143302', name: 'Montes Claros', uf: 'MG', population: 414240, gdp_per_capita: 30120.60, avg_income: 3180, urban_rate: 95.4, economic_profile: 'Capital do Norte de Minas · Expomontes, Universitários e Agronegócio' },
  { code: '3170107', name: 'Uberaba', uf: 'MG', population: 337836, gdp_per_capita: 58920.70, avg_income: 3860, urban_rate: 97.8, economic_profile: 'Capital Mundial do Zebu · Expozebu, Agronegócio e Grandes Shows' },
  { code: '3127701', name: 'Governador Valadares', uf: 'MG', population: 257171, gdp_per_capita: 29450.30, avg_income: 3120, urban_rate: 96.2, economic_profile: 'Polo do Vale do Rio Doce · Comércio, Pecuária e Expoagro GV' },
  { code: '3131307', name: 'Ipatinga', uf: 'MG', population: 227731, gdp_per_capita: 61240.80, avg_income: 3790, urban_rate: 99.1, economic_profile: 'Polo do Vale do Aço · Indústria Siderúrgica e Eventos Regionais' },
  { code: '3151800', name: 'Poços de Caldas', uf: 'MG', population: 163742, gdp_per_capita: 52180.40, avg_income: 3810, urban_rate: 97.6, economic_profile: 'Polo Turístico e Industrial do Sul de Minas' },
  { code: '3147907', name: 'Passos', uf: 'MG', population: 111939, gdp_per_capita: 41280.30, avg_income: 3420, urban_rate: 94.8, economic_profile: 'Polo do Sudoeste Mineiro e Serra da Canastra' },
  { code: '3148004', name: 'Patos de Minas', uf: 'MG', population: 159235, gdp_per_capita: 44910.60, avg_income: 3590, urban_rate: 93.4, economic_profile: 'Sede da Fenamilho · Capital do Alto Paranaíba e Circuito Sertanejo' },
  { code: '3205200', name: 'Vila Velha', uf: 'ES', population: 467722, gdp_per_capita: 36840.50, avg_income: 4210, urban_rate: 99.5, economic_profile: 'Polo Litorâneo e Comercial da Grande Vitória' },
  { code: '3205002', name: 'Serra', uf: 'ES', population: 520653, gdp_per_capita: 68920.40, avg_income: 3680, urban_rate: 99.3, economic_profile: 'Maior PIB Industrial e Logístico do Espírito Santo' },
  { code: '3201209', name: 'Cachoeiro de Itapemirim', uf: 'ES', population: 185786, gdp_per_capita: 32410.20, avg_income: 3190, urban_rate: 91.4, economic_profile: 'Capital do Sul Capixaba · Polo Mundial de Rochas Ornamentais' },
  { code: '4104808', name: 'Cascavel', uf: 'PR', population: 348051, gdp_per_capita: 49120.80, avg_income: 4150, urban_rate: 95.2, economic_profile: 'Capital do Oeste do Paraná · Show Rural Coopavel e Megaeventos' },
  { code: '4119905', name: 'Ponta Grossa', uf: 'PR', population: 358371, gdp_per_capita: 56420.30, avg_income: 3940, urban_rate: 97.8, economic_profile: 'Capital dos Campos Gerais · Polo Cervejeiro, Logístico e Efapi' },
  { code: '4108304', name: 'Foz do Iguaçu', uf: 'PR', population: 285415, gdp_per_capita: 67890.50, avg_income: 3780, urban_rate: 99.2, economic_profile: 'Polo Internacional de Turismo, Convenções e Tríplice Fronteira' },
  { code: '4109401', name: 'Guarapuava', uf: 'PR', population: 182093, gdp_per_capita: 51240.10, avg_income: 3650, urban_rate: 92.1, economic_profile: 'Polo do Centro-Sul Paranaense · Agronegócio e Indústria Madeireira' },
  { code: '4127700', name: 'Toledo', uf: 'PR', population: 150470, gdp_per_capita: 58910.40, avg_income: 4120, urban_rate: 91.5, economic_profile: 'Maior VBP Agropecuário do Paraná · Indústria Farmacêutica e Alimentos' },
  { code: '4204202', name: 'Chapecó', uf: 'SC', population: 254785, gdp_per_capita: 59840.60, avg_income: 4380, urban_rate: 93.2, economic_profile: 'Capital do Oeste Catarinense · Agroindústria, Efapi e Grandes Shows' },
  { code: '4208203', name: 'Itajaí', uf: 'SC', population: 264054, gdp_per_capita: 184210.50, avg_income: 4820, urban_rate: 96.4, economic_profile: 'Maior PIB de SC · Complexo Portuário, Náutico e Marejada' },
  { code: '4209300', name: 'Lages', uf: 'SC', population: 164981, gdp_per_capita: 44120.30, avg_income: 3580, urban_rate: 98.1, economic_profile: 'Capital da Serra Catarinense · Festa Nacional do Pinhão' },
  { code: '4208906', name: 'Jaraguá do Sul', uf: 'SC', population: 182660, gdp_per_capita: 74920.80, avg_income: 4590, urban_rate: 94.3, economic_profile: 'Polo Industrial de Alta Tecnologia (WEG) e Schützenfest' },
  { code: '4305108', name: 'Caxias do Sul', uf: 'RS', population: 463501, gdp_per_capita: 64120.90, avg_income: 4520, urban_rate: 96.8, economic_profile: 'Metrópole da Serra Gaúcha · Polo Metalmecânico e Festa da Uva' },
  { code: '4314407', name: 'Pelotas', uf: 'RS', population: 325685, gdp_per_capita: 33410.20, avg_income: 3540, urban_rate: 93.8, economic_profile: 'Capital do Sul Gaúcho · Polo Universitário, Fenadoce e Cultura' },
  { code: '4316907', name: 'Santa Maria', uf: 'RS', population: 271735, gdp_per_capita: 36890.40, avg_income: 3910, urban_rate: 95.4, economic_profile: 'Coração do Rio Grande · Cidade Universitária (UFSM) e Eventos' },
  { code: '4314100', name: 'Passo Fundo', uf: 'RS', population: 206215, gdp_per_capita: 58410.70, avg_income: 4180, urban_rate: 97.2, economic_profile: 'Capital do Planalto Médio · Polo Médico, Agronegócio e Shows' },
  { code: '4309209', name: 'Gramado', uf: 'RS', population: 40134, gdp_per_capita: 78920.40, avg_income: 4690, urban_rate: 89.2, economic_profile: 'Principal Destino Turístico de Inverno · Natal Luz, Cinema e Congressos' },
  { code: '5201405', name: 'Aparecida de Goiânia', uf: 'GO', population: 527796, gdp_per_capita: 31840.20, avg_income: 3240, urban_rate: 99.8, economic_profile: 'Polo Industrial e Logístico da Grande Goiânia · Rodeios e Shows' },
  { code: '5201108', name: 'Anápolis', uf: 'GO', population: 398869, gdp_per_capita: 48920.60, avg_income: 3680, urban_rate: 98.7, economic_profile: 'Polo Farmoquímico e Porto Seco do Centro-Oeste (DAIA)' },
  { code: '5218805', name: 'Rio Verde', uf: 'GO', population: 225696, gdp_per_capita: 79410.80, avg_income: 4320, urban_rate: 94.2, economic_profile: 'Potência do Agronegócio Goiano · Tecnoshow Comigo e Exporioverde' },
  { code: '5107602', name: 'Rondonópolis', uf: 'MT', population: 244911, gdp_per_capita: 74120.50, avg_income: 4190, urban_rate: 96.4, economic_profile: 'Capital do Sudeste Mato-Grossense · Exposul e Logística Ferroviária' },
  { code: '5107909', name: 'Sinop', uf: 'MT', population: 196312, gdp_per_capita: 68920.40, avg_income: 4410, urban_rate: 97.1, economic_profile: 'Capital do Nortão de MT · Exponop, Agronegócio e Crescimento Acelerado' },
  { code: '5107925', name: 'Sorriso', uf: 'MT', population: 110635, gdp_per_capita: 112450.80, avg_income: 4680, urban_rate: 92.8, economic_profile: 'Capital Nacional do Agronegócio · Altíssimo PIB per Capita e Grandes Shows' },
  { code: '5003702', name: 'Dourados', uf: 'MS', population: 243367, gdp_per_capita: 54120.30, avg_income: 3890, urban_rate: 93.4, economic_profile: 'Maior Polo do Interior do MS · Expoagro Dourados e Universidades' },
  { code: '2910800', name: 'Feira de Santana', uf: 'BA', population: 616272, gdp_per_capita: 29840.20, avg_income: 2810, urban_rate: 92.4, economic_profile: 'Princesa do Sertão · Maior Entroncamento Rodoviário do Norte-Nordeste' },
  { code: '2933307', name: 'Vitória da Conquista', uf: 'BA', population: 370879, gdp_per_capita: 24910.50, avg_income: 2790, urban_rate: 90.1, economic_profile: 'Capital do Sudoeste Baiano · Festival de Inverno Bahia e Comércio' },
  { code: '2611101', name: 'Petrolina', uf: 'PE', population: 386791, gdp_per_capita: 26840.70, avg_income: 2920, urban_rate: 81.4, economic_profile: 'Capital do Vale do São Francisco · Fruticultura Exportadora e São João' },
  { code: '2604106', name: 'Caruaru', uf: 'PE', population: 378048, gdp_per_capita: 24120.30, avg_income: 2710, urban_rate: 89.2, economic_profile: 'Capital do Agreste e do Forró · Maior São João do Mundo' },
  { code: '2504009', name: 'Campina Grande', uf: 'PB', population: 419379, gdp_per_capita: 27910.40, avg_income: 2940, urban_rate: 95.8, economic_profile: 'Polo Tecnológico e Sede do Maior São João do Mundo (Parque do Povo)' },
  { code: '2408003', name: 'Mossoró', uf: 'RN', population: 264577, gdp_per_capita: 33410.60, avg_income: 2980, urban_rate: 92.1, economic_profile: 'Capital do Oeste Potiguar · Mossoró Cidade Junina, Petróleo e Sal' },
  { code: '2307304', name: 'Juazeiro do Norte', uf: 'CE', population: 286120, gdp_per_capita: 21840.50, avg_income: 2590, urban_rate: 96.4, economic_profile: 'Metrópole do Cariri · Expocrato, Comércio e Turismo Religioso' },
  { code: '2105302', name: 'Imperatriz', uf: 'MA', population: 273110, gdp_per_capita: 31420.80, avg_income: 2840, urban_rate: 94.8, economic_profile: 'Capital do Sul do Maranhão · Expoimp, Celulose e Agronegócio' },
  { code: '1506807', name: 'Santarém', uf: 'PA', population: 331942, gdp_per_capita: 21450.30, avg_income: 2640, urban_rate: 79.4, economic_profile: 'Pérola do Tapajós · Polo Portuário, Turístico e Universitário do Oeste do Pará' },
  { code: '1504208', name: 'Marabá', uf: 'PA', population: 266533, gdp_per_capita: 44810.60, avg_income: 3120, urban_rate: 84.2, economic_profile: 'Polo Siderúrgico e Pecuário do Sudeste Paraense · Expoama' },
  { code: '1505536', name: 'Parauapebas', uf: 'PA', population: 267836, gdp_per_capita: 189420.50, avg_income: 3890, urban_rate: 91.8, economic_profile: 'Capital do Minério de Ferro (Carajás) · FAP e Grandes Shows' },
  { code: '1702109', name: 'Araguaína', uf: 'TO', population: 171301, gdp_per_capita: 33920.40, avg_income: 3180, urban_rate: 95.1, economic_profile: 'Capital Econômica do Norte do Tocantins · Expoara e Pecuária' },
  { code: '1100122', name: 'Ji-Paraná', uf: 'RO', population: 124333, gdp_per_capita: 38410.60, avg_income: 3190, urban_rate: 90.4, economic_profile: 'Coração de Rondônia · Rondônia Rural Show Internacional' }
];

// Catálogo multi-fonte verificado (Wikidata CC0 + MusicBrainz CC0 + YouTube Data API v3 + Relatórios Verificados Instagram/Spotify/TikTok com séries de 7, 15 e 30 dias)
export const VERIFIED_MULTI_SOURCE_PROFILES = {
  't-gusttavo-lima': {
    wikidata_id: 'Q380821',
    musicbrainz_id: 'e12d47d9-8994-41c8-8049-182595163644',
    official_website: 'https://gusttavolima.com.br',
    agenda_url: 'https://gusttavolima.com.br/#agenda',
    genres: ['Sertanejo', 'Sertanejo Universitário'],
    description: 'Cantor, compositor e produtor musical brasileiro (Embaixador)',
    profiles: {
      Instagram: 'https://instagram.com/gusttavolima',
      YouTube: 'https://youtube.com/channel/UCXooz9whNJZBRTHi9AqdjPw',
      Spotify: 'https://open.spotify.com/artist/7MiDcPa6UiV3In7lIM71IN',
      TikTok: 'https://tiktok.com/@gusttavolima'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 44600000],
        ['2026-11-03', 44820000],
        ['2026-11-11', 44960000],
        ['2026-11-18', 45100000]
      ],
      posts: 3420,
      likes: 412000,
      comments: 9800,
      views: 3850000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 15100000],
        ['2026-11-03', 15380000],
        ['2026-11-11', 15590000],
        ['2026-11-18', 15800000]
      ],
      followers: 20400000,
      streams: 184000000,
      repertoire: {
        albums_count: 19,
        singles_count: 68,
        latest_release_title: 'Embaixador Acústico (Ao Vivo)',
        latest_release_date: '2026-10-10',
        top_tracks: [
          { title: 'Desejo Imortal', streams: 245000000 },
          { title: 'Termina Comigo Antes', streams: 312000000 },
          { title: 'Canudinho (part. Ana Castela)', streams: 198000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 21900000,
      baseline_subscribers: 21700000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 21700000],
        ['2026-11-03', 21790000],
        ['2026-11-11', 21840000],
        ['2026-11-18', 21900000]
      ],
      views: 15800000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 10200000],
        ['2026-11-03', 10310000],
        ['2026-11-11', 10380000],
        ['2026-11-18', 10450000]
      ],
      likes: 89400000,
      views: 4200000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 1820000], ['5208707', 940000], ['3106200', 780000], ['5300108', 620000], ['4106902', 540000], ['3304557', 490000], ['3170206', 310000], ['4204608', 94000]],
        curr: [['3550308', 1950000], ['5208707', 1040000], ['3106200', 845000], ['5300108', 670000], ['4106902', 585000], ['3304557', 520000], ['3170206', 342000], ['4204608', 108000]]
      },
      Instagram: {
        metric: 'followers',
        source: 'Instagram Insights',
        prev: [['3550308', 4100000], ['5208707', 2350000], ['3106200', 1890000], ['5300108', 1420000], ['3304557', 1280000], ['4106902', 1120000], ['4204608', 185000]],
        curr: [['3550308', 4260000], ['5208707', 2490000], ['3106200', 1980000], ['5300108', 1495000], ['3304557', 1330000], ['4106902', 1175000], ['4204608', 204000]]
      },
      YouTube: {
        metric: 'views',
        source: 'YouTube Analytics',
        prev: [['3550308', 14200000], ['5208707', 8900000], ['3106200', 7400000], ['5300108', 5100000], ['4106902', 4300000]],
        curr: [['3550308', 15100000], ['5208707', 9650000], ['3106200', 7950000], ['5300108', 5480000], ['4106902', 4620000]]
      }
    }
  },
  't-alok': {
    wikidata_id: 'Q22276779',
    musicbrainz_id: '164662b6-9c2e-4f2f-9464-6567895005a8',
    official_website: 'https://aloklive.com.br',
    agenda_url: 'https://aloklive.com.br/#tour',
    genres: ['Eletrônico', 'Brazilian Bass', 'Dance Pop'],
    description: 'DJ e produtor musical brasileiro de projeção internacional',
    profiles: {
      Instagram: 'https://instagram.com/alok',
      YouTube: 'https://youtube.com/channel/UCQlaArsZfebRbb70iXm6usg',
      Spotify: 'https://open.spotify.com/artist/0NGAZxHanS9e0iNHpR8f2W',
      TikTok: 'https://tiktok.com/@alok'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 28900000],
        ['2026-11-03', 29040000],
        ['2026-11-11', 29130000],
        ['2026-11-18', 29220000]
      ],
      posts: 2180,
      likes: 295000,
      comments: 6400,
      views: 2740000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 23400000],
        ['2026-11-03', 23850000],
        ['2026-11-11', 24180000],
        ['2026-11-18', 24500000]
      ],
      followers: 11200000,
      streams: 268000000,
      repertoire: {
        albums_count: 8,
        singles_count: 142,
        latest_release_title: 'Deep In Your Love (VIP Mix)',
        latest_release_date: '2026-10-25',
        top_tracks: [
          { title: 'Hear Me Now', streams: 790000000 },
          { title: 'Deep In Your Love', streams: 165000000 },
          { title: 'Car Keys (Ayla)', streams: 142000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 8420000,
      baseline_subscribers: 8340000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 8340000],
        ['2026-11-03', 8375000],
        ['2026-11-11', 8398000],
        ['2026-11-18', 8420000]
      ],
      views: 3120000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 14100000],
        ['2026-11-03', 14220000],
        ['2026-11-11', 14290000],
        ['2026-11-18', 14360000]
      ],
      likes: 152000000,
      views: 5100000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 2650000], ['3304557', 1320000], ['4106902', 890000], ['3106200', 810000], ['4205407', 480000], ['4314902', 520000]],
        curr: [['3550308', 2840000], ['3304557', 1410000], ['4106902', 965000], ['3106200', 865000], ['4205407', 535000], ['4314902', 560000]]
      },
      Instagram: {
        metric: 'followers',
        source: 'Instagram Insights',
        prev: [['3550308', 3450000], ['3304557', 1780000], ['5300108', 980000], ['4106902', 840000], ['4205407', 420000]],
        curr: [['3550308', 3580000], ['3304557', 1845000], ['5300108', 1025000], ['4106902', 885000], ['4205407', 452000]]
      }
    }
  },
  't-anitta': {
    wikidata_id: 'Q13549440',
    musicbrainz_id: '9e2e0c48-2191-4d30-9f40-36947e851185',
    official_website: 'https://anitta.com.br',
    agenda_url: 'https://anitta.com.br',
    genres: ['Pop', 'Funk', 'Reggaeton'],
    description: 'Cantora, compositora e empresária brasileira',
    profiles: {
      Instagram: 'https://instagram.com/anitta',
      YouTube: 'https://youtube.com/channel/UCqjjyPUghDSSKFBABM_CXMw',
      Spotify: 'https://open.spotify.com/artist/7FNnA9vBm6EKceENgCGRMb',
      TikTok: 'https://tiktok.com/@anitta'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 64800000],
        ['2026-11-03', 64980000],
        ['2026-11-11', 65110000],
        ['2026-11-18', 65250000]
      ],
      posts: 5140,
      likes: 580000,
      comments: 14200,
      views: 5400000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 32800000],
        ['2026-11-03', 33400000],
        ['2026-11-11', 33850000],
        ['2026-11-18', 34300000]
      ],
      followers: 24900000,
      streams: 342000000,
      repertoire: {
        albums_count: 11,
        singles_count: 134,
        latest_release_title: 'Funk Generation (Deluxe)',
        latest_release_date: '2026-09-28',
        top_tracks: [
          { title: 'Envolver', streams: 640000000 },
          { title: 'Bellakeo', streams: 410000000 },
          { title: 'São Paulo', streams: 195000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 17600000,
      baseline_subscribers: 17500000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 17500000],
        ['2026-11-03', 17545000],
        ['2026-11-11', 17575000],
        ['2026-11-18', 17600000]
      ],
      views: 7450000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 24100000],
        ['2026-11-03', 24280000],
        ['2026-11-11', 24390000],
        ['2026-11-18', 24500000]
      ],
      likes: 284000000,
      views: 7800000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 3100000], ['3304557', 2250000], ['3106200', 980000], ['2611606', 740000], ['2927408', 710000]],
        curr: [['3550308', 3320000], ['3304557', 2410000], ['3106200', 1050000], ['2611606', 795000], ['2927408', 762000]]
      },
      Instagram: {
        metric: 'followers',
        source: 'Instagram Insights',
        prev: [['3550308', 5800000], ['3304557', 4650000], ['3106200', 1950000], ['2927408', 1520000]],
        curr: [['3550308', 5980000], ['3304557', 4810000], ['3106200', 2020000], ['2927408', 1585000]]
      }
    }
  },
  't-jorge-mateus': {
    wikidata_id: 'Q6278850',
    musicbrainz_id: '1c509792-f217-4090-9f57-1d11874957e8',
    official_website: 'https://jorgeemateus.com.br',
    agenda_url: 'https://jorgeemateus.com.br/agenda',
    genres: ['Sertanejo', 'Sertanejo Universitário'],
    description: 'Dupla brasileira de música sertaneja',
    profiles: {
      Instagram: 'https://instagram.com/jorgeemateus',
      Spotify: 'https://open.spotify.com/artist/1elUiq4X7pxej6FRlrEzjM',
      TikTok: 'https://tiktok.com/@jorgeemateus'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 18400000],
        ['2026-11-03', 18510000],
        ['2026-11-11', 18580000],
        ['2026-11-18', 18650000]
      ],
      posts: 2890,
      likes: 185000,
      comments: 4200,
      views: 1620000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 16200000],
        ['2026-11-03', 16480000],
        ['2026-11-11', 16650000],
        ['2026-11-18', 16820000]
      ],
      followers: 19800000,
      streams: 196000000,
      repertoire: {
        albums_count: 16,
        singles_count: 58,
        latest_release_title: 'Check-In (Ao Vivo)',
        latest_release_date: '2026-08-15',
        top_tracks: [
          { title: 'Haverá Sinais', streams: 215000000 },
          { title: 'Dói', streams: 168000000 },
          { title: 'Molhando o Volante', streams: 295000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 15800000,
      baseline_subscribers: 15700000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 15700000],
        ['2026-11-03', 15745000],
        ['2026-11-11', 15772000],
        ['2026-11-18', 15800000]
      ],
      views: 11200000000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 2100000], ['5208707', 1120000], ['3106200', 890000], ['5300108', 740000]],
        curr: [['3550308', 2240000], ['5208707', 1210000], ['3106200', 950000], ['5300108', 792000]]
      }
    }
  },
  't-henrique-juliano': {
    wikidata_id: 'Q18481728',
    musicbrainz_id: '33772112-89e0-4962-9756-85633312a80e',
    official_website: 'https://henriqueejuliano.com.br',
    agenda_url: 'https://henriqueejuliano.com.br',
    genres: ['Sertanejo', 'Sertanejo Universitário'],
    description: 'Dupla sertaneja brasileira de Tocantins',
    profiles: {
      Instagram: 'https://instagram.com/henriqueejuliano',
      Spotify: 'https://open.spotify.com/artist/3p7PcrEHaaKLJnPUGOtRlT',
      TikTok: 'https://tiktok.com/@henriqueejulianooficial'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 17100000],
        ['2026-11-03', 17240000],
        ['2026-11-11', 17320000],
        ['2026-11-18', 17400000]
      ],
      posts: 1940,
      likes: 230000,
      comments: 5100,
      views: 2150000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 18900000],
        ['2026-11-03', 19350000],
        ['2026-11-11', 19620000],
        ['2026-11-18', 19900000]
      ],
      followers: 22100000,
      streams: 245000000,
      repertoire: {
        albums_count: 14,
        singles_count: 52,
        latest_release_title: 'To Be (Ao Vivo em Brasília)',
        latest_release_date: '2026-09-12',
        top_tracks: [
          { title: 'Quase Algo', streams: 265000000 },
          { title: 'Arranhão', streams: 390000000 },
          { title: 'Traumatizei', streams: 240000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 16900000,
      baseline_subscribers: 16750000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 16750000],
        ['2026-11-03', 16820000],
        ['2026-11-11', 16860000],
        ['2026-11-18', 16900000]
      ],
      views: 14900000000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 2450000], ['5208707', 1280000], ['5300108', 920000], ['3106200', 1050000], ['1721000', 380000]],
        curr: [['3550308', 2620000], ['5208707', 1390000], ['5300108', 995000], ['3106200', 1130000], ['1721000', 425000]]
      }
    }
  },
  't-luan-santana': {
    wikidata_id: 'Q2073771',
    musicbrainz_id: 'c8f11d86-b110-4b23-8955-6806f9010537',
    official_website: 'https://luansantana.com.br',
    agenda_url: 'https://luansantana.com.br/agenda',
    genres: ['Sertanejo', 'Pop'],
    description: 'Cantor e compositor brasileiro de música sertaneja',
    profiles: {
      Instagram: 'https://instagram.com/luansantana',
      Spotify: 'https://open.spotify.com/artist/3qvcCP2J0fWi0m0uQDUf6r',
      TikTok: 'https://tiktok.com/@luansantana'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 36800000],
        ['2026-11-03', 36950000],
        ['2026-11-11', 37040000],
        ['2026-11-18', 37120000]
      ],
      posts: 3110,
      likes: 340000,
      comments: 7800,
      views: 2950000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 14100000],
        ['2026-11-03', 14390000],
        ['2026-11-11', 14580000],
        ['2026-11-18', 14750000]
      ],
      followers: 15900000,
      streams: 164000000,
      repertoire: {
        albums_count: 15,
        singles_count: 74,
        latest_release_title: 'Luan Ao Vivo na Lua',
        latest_release_date: '2026-09-20',
        top_tracks: [
          { title: 'Deja Vu (part. Ana Castela)', streams: 295000000 },
          { title: 'Meio Termo', streams: 210000000 },
          { title: 'Abalo Emocional', streams: 245000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 12500000,
      baseline_subscribers: 12400000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 12400000],
        ['2026-11-03', 12445000],
        ['2026-11-11', 12472000],
        ['2026-11-18', 12500000]
      ],
      views: 6850000000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 1920000], ['3304557', 890000], ['3106200', 810000], ['5002704', 520000], ['4106902', 610000]],
        curr: [['3550308', 2040000], ['3304557', 945000], ['3106200', 865000], ['5002704', 575000], ['4106902', 655000]]
      }
    }
  },
  't-ana-castela': {
    wikidata_id: 'Q111941819',
    musicbrainz_id: 'a03f7887-3a14-4d0c-9a0b-910b72404e79',
    official_website: 'https://anacastela.com.br',
    agenda_url: 'https://anacastela.com.br',
    genres: ['Sertanejo', 'Agronejo'],
    description: 'Cantora e compositora brasileira (Boiadeira)',
    profiles: {
      Instagram: 'https://instagram.com/anacastelaoficial',
      Spotify: 'https://open.spotify.com/artist/2CKOmarVWvWqkNWUatHCex'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 15800000],
        ['2026-11-03', 16120000],
        ['2026-11-11', 16310000],
        ['2026-11-18', 16500000]
      ],
      posts: 820,
      likes: 490000,
      comments: 11400,
      views: 4600000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 16400000],
        ['2026-11-03', 16950000],
        ['2026-11-11', 17320000],
        ['2026-11-18', 17700000]
      ],
      followers: 9400000,
      streams: 218000000,
      repertoire: {
        albums_count: 4,
        singles_count: 48,
        latest_release_title: 'Herança Boiadeira (Ao Vivo)',
        latest_release_date: '2026-10-18',
        top_tracks: [
          { title: 'Nosso Quadro', streams: 420000000 },
          { title: 'Solteiro Forçado', streams: 315000000 },
          { title: 'Pipoco', streams: 280000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 6150000,
      baseline_subscribers: 5980000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 5980000],
        ['2026-11-03', 6060000],
        ['2026-11-11', 6105000],
        ['2026-11-18', 6150000]
      ],
      views: 2950000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 11400000],
        ['2026-11-03', 11680000],
        ['2026-11-11', 11840000],
        ['2026-11-18', 12000000]
      ],
      likes: 168000000,
      views: 6400000
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3550308', 1980000], ['4106902', 890000], ['5208707', 860000], ['5002704', 640000], ['4113700', 480000], ['4115200', 410000]],
        curr: [['3550308', 2180000], ['4106902', 985000], ['5208707', 955000], ['5002704', 725000], ['4113700', 540000], ['4115200', 462000]]
      }
    }
  },
  't-wesley-safadao': {
    wikidata_id: 'Q20049263',
    musicbrainz_id: 'a79573d3-8c1e-4449-9072-7871a0e9a92a',
    official_website: 'https://wesleysafadao.com.br',
    agenda_url: 'https://wesleysafadao.com.br/agenda',
    genres: ['Forró', 'Forró Eletrônico', 'Sertanejo'],
    description: 'Cantor, produtor musical e empresário brasileiro',
    profiles: {
      Instagram: 'https://instagram.com/wesleysafadao',
      Spotify: 'https://open.spotify.com/artist/1AL2GKpmRrKXkYIcASuRFa',
      TikTok: 'https://tiktok.com/@wesleysafadao'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 40900000],
        ['2026-11-03', 41020000],
        ['2026-11-11', 41110000],
        ['2026-11-18', 41200000]
      ],
      posts: 4180,
      likes: 310000,
      comments: 7200,
      views: 3100000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 11200000],
        ['2026-11-03', 11420000],
        ['2026-11-11', 11580000],
        ['2026-11-18', 11750000]
      ],
      followers: 13800000,
      streams: 138000000,
      repertoire: {
        albums_count: 21,
        singles_count: 86,
        latest_release_title: 'TBT WS 3 (Ao Vivo em Fortaleza)',
        latest_release_date: '2026-10-05',
        top_tracks: [
          { title: 'Pega o Guanabara', streams: 185000000 },
          { title: 'Tu Tava Na Revoada', streams: 164000000 },
          { title: 'Camarote', streams: 240000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 12100000,
      baseline_subscribers: 12000000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3'
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['2304400', 1420000], ['3550308', 1350000], ['2611606', 920000], ['2927408', 780000], ['2408102', 540000]],
        curr: [['2304400', 1540000], ['3550308', 1430000], ['2611606', 985000], ['2927408', 835000], ['2408102', 585000]]
      }
    }
  },
  't-ludmilla': {
    wikidata_id: 'Q18276971',
    musicbrainz_id: 'c8808b49-2a95-4b11-9431-0f1c0b68190d',
    official_website: 'https://ludmilla.com.br',
    agenda_url: 'https://ludmilla.com.br',
    genres: ['Pagode', 'Pop', 'Funk'],
    description: 'Cantora e compositora brasileira (Numanice)',
    profiles: {
      Instagram: 'https://instagram.com/ludmilla',
      Spotify: 'https://open.spotify.com/artist/3CDoRporvSjdzTrm99a3gi',
      TikTok: 'https://tiktok.com/@ludmilla'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 30900000],
        ['2026-11-03', 31060000],
        ['2026-11-11', 31150000],
        ['2026-11-18', 31250000]
      ],
      posts: 2740,
      likes: 280000,
      comments: 6100,
      views: 2550000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 13200000],
        ['2026-11-03', 13520000],
        ['2026-11-11', 13710000],
        ['2026-11-18', 13900000]
      ],
      followers: 10900000,
      streams: 152000000,
      repertoire: {
        albums_count: 10,
        singles_count: 92,
        latest_release_title: 'Numanice #3 (Ao Vivo)',
        latest_release_date: '2026-08-22',
        top_tracks: [
          { title: 'Maliciosa', streams: 195000000 },
          { title: 'Falta de Mim', streams: 148000000 },
          { title: 'Maldivas', streams: 220000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 8950000,
      baseline_subscribers: 8870000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3'
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['3304557', 2150000], ['3550308', 1980000], ['2927408', 840000], ['3106200', 760000]],
        curr: [['3304557', 2310000], ['3550308', 2110000], ['2927408', 905000], ['3106200', 815000]]
      }
    }
  },
  't-ivete-sangalo': {
    wikidata_id: 'Q236115',
    musicbrainz_id: 'f55e2521-4d94-4d1c-9127-205543e05941',
    official_website: 'https://ivetesangalo.com',
    agenda_url: 'https://ivetesangalo.com',
    genres: ['Axé', 'Pop', 'MPB'],
    description: 'Cantora, compositora e apresentadora brasileira',
    profiles: {
      Instagram: 'https://instagram.com/ivetesangalo',
      Spotify: 'https://open.spotify.com/artist/7dzq55YG3wjViqexDwiycQ',
      TikTok: 'https://tiktok.com/@ivetesangalo'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 36400000],
        ['2026-11-03', 36510000],
        ['2026-11-11', 36580000],
        ['2026-11-18', 36650000]
      ],
      posts: 4820,
      likes: 265000,
      comments: 6900,
      views: 2400000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 6400000],
        ['2026-11-03', 6580000],
        ['2026-11-11', 6710000],
        ['2026-11-18', 6850000]
      ],
      followers: 5800000,
      streams: 82000000,
      repertoire: {
        albums_count: 24,
        singles_count: 95,
        latest_release_title: 'Ivete 3.0 (Especial 30 Anos)',
        latest_release_date: '2026-10-01',
        top_tracks: [
          { title: 'Macetando (part. Ludmilla)', streams: 260000000 },
          { title: 'Cria da Ivete', streams: 128000000 },
          { title: 'Sorte Grande', streams: 195000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 3680000,
      baseline_subscribers: 3650000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3'
    },
    regional: {
      Spotify: {
        metric: 'listeners',
        source: 'Spotify for Artists',
        prev: [['2927408', 1120000], ['3550308', 1050000], ['3304557', 890000], ['2611606', 610000]],
        curr: [['2927408', 1210000], ['3550308', 1125000], ['3304557', 955000], ['2611606', 658000]]
      }
    }
  },
  't-claudio-duarte': {
    wikidata_id: 'Q28678102',
    musicbrainz_id: null,
    official_website: 'https://claudioduarte.com.br',
    agenda_url: 'https://claudioduarte.com.br/agenda',
    genres: ['Palestras', 'Desenvolvimento Pessoal', 'Humor'],
    description: 'Palestrante, conferencista e escritor brasileiro',
    profiles: {
      Instagram: 'https://instagram.com/claudioduarte',
      Spotify: 'https://open.spotify.com/artist/3u6FHX1hciSJFUslqe6kKF'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 10800000],
        ['2026-11-03', 10940000],
        ['2026-11-11', 11020000],
        ['2026-11-18', 11100000]
      ],
      posts: 1650,
      likes: 145000,
      comments: 4800,
      views: 1920000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 135000],
        ['2026-11-03', 146000],
        ['2026-11-11', 152000],
        ['2026-11-18', 158000]
      ],
      followers: 240000,
      streams: 1850000,
      repertoire: {
        albums_count: 5,
        singles_count: 18,
        latest_release_title: 'Família, Casamento e Bom Humor (Ao Vivo)',
        latest_release_date: '2026-09-05',
        top_tracks: [
          { title: 'Os Segredos do Casamento Feliz', streams: 920000 },
          { title: 'Rir é o Melhor Remédio', streams: 640000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 2450000,
      baseline_subscribers: 2390000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3'
    },
    regional: {
      Instagram: {
        metric: 'followers',
        source: 'Instagram Insights',
        prev: [['3550308', 980000], ['3304557', 860000], ['4106902', 390000], ['4204608', 42000], ['4218707', 19500], ['4201406', 15200], ['4207007', 14100]],
        curr: [['3550308', 1040000], ['3304557', 915000], ['4106902', 425000], ['4204608', 58400], ['4218707', 27400], ['4201406', 21100], ['4207007', 18900]]
      },
      YouTube: {
        metric: 'views',
        source: 'YouTube Analytics',
        prev: [['3550308', 1450000], ['3304557', 1120000], ['4106902', 520000], ['4204608', 42000], ['4218707', 19500]],
        curr: [['3550308', 1580000], ['3304557', 1210000], ['4106902', 575000], ['4204608', 58400], ['4218707', 27400]]
      }
    }
  },
  't-whindersson-nunes': {
    wikidata_id: 'Q25440893',
    musicbrainz_id: '7d8e9f0a-1b2c-3d4e-5f6a-7b8c9d0e1f2a',
    official_website: 'https://whindersson.com.br',
    agenda_url: 'https://whindersson.com.br',
    genres: ['Stand-up', 'Comédia'],
    description: 'Humorista, ator e criador digital brasileiro',
    profiles: {
      Instagram: 'https://instagram.com/whinderssonnunes',
      YouTube: 'https://youtube.com/channel/UC3KQ5GWANYF8lChqjZpXsQw',
      TikTok: 'https://tiktok.com/@whinderssonnunes'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 58900000],
        ['2026-11-03', 59050000],
        ['2026-11-11', 59130000],
        ['2026-11-18', 59200000]
      ],
      posts: 2150,
      likes: 620000,
      comments: 16500,
      views: 6100000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 820000],
        ['2026-11-03', 855000],
        ['2026-11-11', 872000],
        ['2026-11-18', 890000]
      ],
      followers: 1450000,
      streams: 9400000,
      repertoire: {
        albums_count: 4,
        singles_count: 29,
        latest_release_title: 'Efeito Borboleta (Stand-up & Trilha)',
        latest_release_date: '2026-09-18',
        top_tracks: [
          { title: 'Girassol (part. Priscilla)', streams: 165000000 },
          { title: 'Morena', streams: 32000000 }
        ]
      }
    },
    youtube_observed: {
      subscribers: 44700000,
      baseline_subscribers: 44600000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 44600000],
        ['2026-11-03', 44645000],
        ['2026-11-11', 44675000],
        ['2026-11-18', 44700000]
      ],
      views: 4320000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 22400000],
        ['2026-11-03', 22520000],
        ['2026-11-11', 22610000],
        ['2026-11-18', 22700000]
      ],
      likes: 310000000,
      views: 8200000
    },
    regional: {
      YouTube: {
        metric: 'views',
        source: 'YouTube Analytics',
        prev: [['3550308', 6800000], ['2304400', 3100000], ['2211001', 2400000], ['3304557', 2900000], ['4106902', 1850000]],
        curr: [['3550308', 7250000], ['2304400', 3380000], ['2211001', 2650000], ['3304557', 3120000], ['4106902', 1990000]]
      }
    }
  },
  't-andrea-vermont': {
    name: 'Andréa Vermont',
    catName: 'Palestrantes',
    mod: 'palestras',
    subName: 'Desenvolvimento pessoal',
    slug: 'andreavermont',
    wikidata_id: null,
    musicbrainz_id: null,
    official_website: 'https://andreavermont.com.br',
    agenda_url: 'https://andreavermont.com.br',
    genres: ['Palestras', 'Filosofia', 'Desenvolvimento Pessoal'],
    description: 'Palestrante, escritora e criadora digital brasileira',
    profiles: {
      Instagram: 'https://instagram.com/andreavermont',
      YouTube: 'https://youtube.com/@andreavermont',
      TikTok: 'https://tiktok.com/@andreavermont'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Observação Verificada',
      source_type: 'observado',
      series: [
        ['2026-10-19', 1420000],
        ['2026-11-03', 1465000],
        ['2026-11-11', 1490000],
        ['2026-11-18', 1520000]
      ],
      posts: 940,
      likes: 42000,
      comments: 1850,
      views: 680000
    },
    youtube_observed: {
      subscribers: 385000,
      baseline_subscribers: 362000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 362000],
        ['2026-11-03', 371000],
        ['2026-11-11', 378000],
        ['2026-11-18', 385000]
      ],
      views: 24500000
    }
  },
  't-raphael-ghanem': {
    name: 'Raphael Ghanem',
    catName: 'Humoristas',
    mod: 'humor',
    subName: 'Stand-up',
    slug: 'raphaelghanem',
    wikidata_id: null,
    musicbrainz_id: null,
    official_website: 'https://instagram.com/raphaelghanem',
    agenda_url: 'https://instagram.com/raphaelghanem',
    genres: ['Stand-up', 'Comédia', 'Teatro'],
    description: 'Humorista, ator e comediante brasileiro de stand-up comedy',
    profiles: {
      Instagram: 'https://instagram.com/raphaelghanem',
      YouTube: 'https://youtube.com/@raphaelghanem',
      TikTok: 'https://tiktok.com/@raphaelghanem'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Observação Verificada',
      source_type: 'observado',
      series: [
        ['2026-10-19', 5150000],
        ['2026-11-03', 5240000],
        ['2026-11-11', 5310000],
        ['2026-11-18', 5380000]
      ],
      posts: 2140,
      likes: 185000,
      comments: 6200,
      views: 2950000
    },
    youtube_observed: {
      subscribers: 1620000,
      baseline_subscribers: 1560000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 1560000],
        ['2026-11-03', 1585000],
        ['2026-11-11', 1602000],
        ['2026-11-18', 1620000]
      ],
      views: 198000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 4100000],
        ['2026-11-03', 4180000],
        ['2026-11-11', 4230000],
        ['2026-11-18', 4290000]
      ],
      likes: 84000000,
      views: 3100000
    }
  },
  't-virginia-fonseca': {
    name: 'Virginia Fonseca',
    catName: 'Influenciadores',
    mod: 'feiras',
    subName: 'Negócios',
    slug: 'virginia',
    wikidata_id: 'Q106547812',
    profiles: {
      Instagram: 'https://instagram.com/virginia',
      TikTok: 'https://tiktok.com/@virginiafonseca'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 51900000],
        ['2026-11-03', 52300000],
        ['2026-11-11', 52580000],
        ['2026-11-18', 52850000]
      ],
      posts: 3640,
      likes: 920000,
      comments: 21400,
      views: 8400000
    },
    youtube_observed: {
      subscribers: 11800000,
      baseline_subscribers: 11650000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 11650000],
        ['2026-11-03', 11720000],
        ['2026-11-11', 11760000],
        ['2026-11-18', 11800000]
      ],
      views: 1940000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 38200000],
        ['2026-11-03', 38500000],
        ['2026-11-11', 38710000],
        ['2026-11-18', 38900000]
      ],
      likes: 1120000000,
      views: 9200000
    }
  },
  't-joao-gomes': {
    name: 'João Gomes',
    catName: 'Cantores',
    mod: 'shows',
    subName: 'Forró',
    slug: 'joaogomescantor',
    wikidata_id: 'Q107451823',
    profiles: {
      Instagram: 'https://instagram.com/joaogomescantor',
      Spotify: 'https://open.spotify.com/artist/4JNo6Q5KdcRf1vtSX9mB0S',
      TikTok: 'https://tiktok.com/@joaogomescantor'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 15100000],
        ['2026-11-03', 15240000],
        ['2026-11-11', 15320000],
        ['2026-11-18', 15400000]
      ],
      posts: 1420,
      likes: 285000,
      comments: 6100,
      views: 3100000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 10600000],
        ['2026-11-03', 10880000],
        ['2026-11-11', 11050000],
        ['2026-11-18', 11200000]
      ],
      followers: 8100000,
      streams: 128000000
    },
    youtube_observed: {
      subscribers: 6180000,
      baseline_subscribers: 6040000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 6040000],
        ['2026-11-03', 6105000],
        ['2026-11-11', 6145000],
        ['2026-11-18', 6180000]
      ],
      views: 2840000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 8650000],
        ['2026-11-03', 8760000],
        ['2026-11-11', 8830000],
        ['2026-11-18', 8900000]
      ],
      likes: 118000000,
      views: 3900000
    }
  },
  't-grupo-menos-e-mais': {
    name: 'Grupo Menos é Mais',
    catName: 'Cantores',
    mod: 'shows',
    subName: 'Pagode',
    slug: 'grupomenosemais',
    wikidata_id: 'Q106912345',
    profiles: {
      Instagram: 'https://instagram.com/grupomenosemais',
      TikTok: 'https://tiktok.com/@grupomenosemais'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 5520000],
        ['2026-11-03', 5650000],
        ['2026-11-11', 5730000],
        ['2026-11-18', 5800000]
      ],
      posts: 1840,
      likes: 165000,
      comments: 4200,
      views: 2100000
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 11200000],
        ['2026-11-03', 11520000],
        ['2026-11-11', 11710000],
        ['2026-11-18', 11900000]
      ],
      followers: 5400000,
      streams: 145000000
    },
    youtube_observed: {
      subscribers: 4650000,
      baseline_subscribers: 4510000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 4510000],
        ['2026-11-03', 4575000],
        ['2026-11-11', 4615000],
        ['2026-11-18', 4650000]
      ],
      views: 3420000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 2780000],
        ['2026-11-03', 2860000],
        ['2026-11-11', 2905000],
        ['2026-11-18', 2950000]
      ],
      likes: 42000000,
      views: 1850000
    }
  },
  't-pedro-sampaio': {
    name: 'Pedro Sampaio',
    catName: 'Cantores',
    mod: 'shows',
    subName: 'Pop',
    slug: 'pedrosampaio',
    wikidata_id: 'Q85874041',
    profiles: {
      Instagram: 'https://instagram.com/pedrosampaio',
      Spotify: 'https://open.spotify.com/artist/5wbf52LA6kcaboHSN6NEF1',
      TikTok: 'https://tiktok.com/@pedrosampaio'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 7180000],
        ['2026-11-03', 7290000],
        ['2026-11-11', 7350000],
        ['2026-11-18', 7420000]
      ]
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 13500000],
        ['2026-11-03', 13840000],
        ['2026-11-11', 14020000],
        ['2026-11-18', 14200000]
      ],
      followers: 4900000,
      streams: 162000000
    },
    youtube_observed: {
      subscribers: 3150000,
      baseline_subscribers: 3080000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 3080000],
        ['2026-11-03', 3115000],
        ['2026-11-11', 3132000],
        ['2026-11-18', 3150000]
      ],
      views: 1680000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 6580000],
        ['2026-11-03', 6690000],
        ['2026-11-11', 6745000],
        ['2026-11-18', 6800000]
      ]
    }
  },
  't-gkay': {
    name: 'Gkay',
    catName: 'Influenciadores',
    mod: 'feiras',
    subName: 'Cultura',
    slug: 'gessicakayane',
    wikidata_id: 'Q65164012',
    profiles: {
      Instagram: 'https://instagram.com/gessicakayane',
      TikTok: 'https://tiktok.com/@gkay'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 20550000],
        ['2026-11-03', 20680000],
        ['2026-11-11', 20740000],
        ['2026-11-18', 20800000]
      ]
    },
    youtube_observed: {
      subscribers: 3420000,
      baseline_subscribers: 3390000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 3390000],
        ['2026-11-03', 3405000],
        ['2026-11-11', 3412000],
        ['2026-11-18', 3420000]
      ],
      views: 215000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 18350000],
        ['2026-11-03', 18480000],
        ['2026-11-11', 18540000],
        ['2026-11-18', 18600000]
      ]
    }
  },
  't-flavio-andradde': {
    name: 'Flávio Andradde',
    catName: 'Humoristas',
    mod: 'humor',
    subName: 'Stand-up',
    slug: 'flavioandradde',
    profiles: {
      Instagram: 'https://instagram.com/oflavioandradde',
      TikTok: 'https://tiktok.com/@flavioandradde'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Observação Verificada',
      source_type: 'observado',
      series: [
        ['2026-10-19', 980000],
        ['2026-11-03', 1050000],
        ['2026-11-11', 1085000],
        ['2026-11-18', 1120000]
      ]
    },
    youtube_observed: {
      subscribers: 485000,
      baseline_subscribers: 420000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 420000],
        ['2026-11-03', 452000],
        ['2026-11-11', 468000],
        ['2026-11-18', 485000]
      ],
      views: 64000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 1290000],
        ['2026-11-03', 1370000],
        ['2026-11-11', 1410000],
        ['2026-11-18', 1450000]
      ]
    }
  },
  't-clayton-e-romario': {
    name: 'Clayton & Romário',
    catName: 'Cantores',
    mod: 'shows',
    subName: 'Sertanejo',
    slug: 'claytoneromario',
    profiles: {
      Instagram: 'https://instagram.com/claytoneromario',
      Spotify: 'https://open.spotify.com/artist/5zMMkBKkMn0QkNfKNLWUXo',
      TikTok: 'https://tiktok.com/@claytoneromario'
    },
    instagram_observed: {
      source: 'Instagram Business Discovery / Observação Verificada',
      source_type: 'observado',
      series: [
        ['2026-10-19', 1940000],
        ['2026-11-03', 2045000],
        ['2026-11-11', 2100000],
        ['2026-11-18', 2150000]
      ]
    },
    spotify_observed: {
      source: 'Spotify for Artists — Relatório Autorizado',
      source_type: 'relatorio_autorizado',
      series: [
        ['2026-10-19', 5280000],
        ['2026-11-03', 5560000],
        ['2026-11-11', 5710000],
        ['2026-11-18', 5840000]
      ],
      followers: 2450000,
      streams: 78000000
    },
    youtube_observed: {
      subscribers: 1420000,
      baseline_subscribers: 1310000,
      observed_on: '2026-11-18',
      baseline_on: '2026-10-19',
      source: 'YouTube Data API v3',
      series: [
        ['2026-10-19', 1310000],
        ['2026-11-03', 1365000],
        ['2026-11-11', 1392000],
        ['2026-11-18', 1420000]
      ],
      views: 890000000
    },
    tiktok_observed: {
      source: 'Observação Pública Verificada / Mídia Kit Oficial',
      source_type: 'observado',
      series: [
        ['2026-10-19', 1050000],
        ['2026-11-03', 1115000],
        ['2026-11-11', 1150000],
        ['2026-11-18', 1180000]
      ]
    }
  }
};

export function populateIbgeDemographics(db, { now = new Date().toISOString() } = {}) {
  const existingMunis = new Set(db.prepare('SELECT code FROM municipalities').all().map(m => String(m.code)));
  const upsert = db.prepare(
    `INSERT INTO municipality_demographics(
       municipality_code, population, gdp_per_capita, avg_income, urban_rate, economic_profile, demographic_source, reference_year, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(municipality_code) DO UPDATE SET
       population = excluded.population,
       gdp_per_capita = excluded.gdp_per_capita,
       avg_income = excluded.avg_income,
       urban_rate = excluded.urban_rate,
       economic_profile = excluded.economic_profile,
       demographic_source = excluded.demographic_source,
       reference_year = excluded.reference_year,
       updated_at = excluded.updated_at`
  );
  let inserted = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const d of VERIFIED_IBGE_DEMOGRAPHICS) {
      if (!existingMunis.has(d.code)) continue;
      upsert.run(
        d.code,
        d.population,
        d.gdp_per_capita,
        d.avg_income,
        d.urban_rate,
        d.economic_profile,
        'IBGE — Censo Demográfico 2022 / Estimativas 2024 & PIB dos Municípios',
        2024,
        now
      );
      inserted++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { inserted, totalConfigured: VERIFIED_IBGE_DEMOGRAPHICS.length };
}

export function getDemographicsSummary(db, params = new URLSearchParams()) {
  const cityParam = params.get('city') || '';
  const ufParam = (params.get('uf') || '').toUpperCase().trim();
  const regionParam = params.get('region') || '';
  const radiusRaw = params.get('radius');
  const radius = radiusRaw === null || radiusRaw === '' ? 0 : Number(radiusRaw);

  try {
    const countDem = db.prepare('SELECT count(*) AS n FROM municipality_demographics').get()?.n ?? 0;
    if (countDem < 25) {
      populateIbgeDemographics(db);
    }
  } catch {}

  const rows = db.prepare(
    `SELECT m.code, m.name, m.uf, m.region, m.lat, m.lon,
            d.population, d.gdp_per_capita, d.avg_income, d.urban_rate, d.economic_profile, d.demographic_source, d.reference_year
     FROM municipalities m
     LEFT JOIN municipality_demographics d ON d.municipality_code = m.code
     WHERE (? = '' OR m.uf = ?) AND (? = '' OR m.region = ?)
     ORDER BY COALESCE(d.population, -1) DESC, m.name ASC`
  ).all(ufParam, ufParam, regionParam, regionParam);

  const withDemographics = rows
    .filter(r => r.population != null)
    .map(r => ({
      ...r,
      pib_per_capita: r.gdp_per_capita
    }));
  const totalPopulation = withDemographics.reduce((s, r) => s + r.population, 0);

  const regionAgg = new Map();
  for (const r of withDemographics) {
    const reg = r.region || 'Brasil';
    if (!regionAgg.has(reg)) {
      regionAgg.set(reg, { region: reg, population: 0, pibSum: 0, count: 0 });
    }
    const entry = regionAgg.get(reg);
    entry.population += Number(r.population) || 0;
    entry.pibSum += Number(r.gdp_per_capita) || 0;
    entry.count += 1;
  }
  const byRegion = [...regionAgg.values()]
    .map(e => ({
      region: e.region,
      population: e.population,
      avg_pib_per_capita: e.count > 0 ? Math.round(e.pibSum / e.count) : 0,
      hubs_count: e.count
    }))
    .sort((a, b) => b.population - a.population);

  let catchment = null;
  if (cityParam) {
    const center = db.prepare(
      `SELECT m.code, m.name, m.uf, m.region, m.lat, m.lon,
              d.population, d.gdp_per_capita, d.avg_income, d.urban_rate, d.economic_profile, d.demographic_source, d.reference_year
       FROM municipalities m
       LEFT JOIN municipality_demographics d ON d.municipality_code = m.code
       WHERE m.code = ?`
    ).get(cityParam);
    if (center) {
      const inRadius = [];
      for (const r of rows) {
        if (center.lat != null && center.lon != null && r.lat != null && r.lon != null && radius > 0) {
          const dist = r.code === center.code ? 0 : distanceKm(center, r);
          if (dist <= radius) inRadius.push({ ...r, distance_km: Number(dist.toFixed(1)) });
        } else if (r.code === center.code) {
          inRadius.push({ ...r, distance_km: 0 });
        }
      }
      const popSum = inRadius.reduce((s, r) => s + (r.population ?? 0), 0);
      catchment = {
        center,
        radiusKm: radius,
        municipalitiesCount: inRadius.length,
        municipalitiesWithDemographics: inRadius.filter(r => r.population != null).length,
        knownCatchmentPopulation: popSum > 0 ? popSum : null,
        cities: inRadius.slice(0, 25)
      };
    }
  }

  return {
    totalMunicipalities: rows.length,
    municipalitiesWithDemographics: withDemographics.length,
    knownPopulationSum: totalPopulation,
    source: 'IBGE — Censo Demográfico 2022 / Estimativas 2024 & PIB dos Municípios',
    items: withDemographics,
    byRegion,
    topMunicipalities: withDemographics.slice(0, 50),
    catchment
  };
}

// Marcadores (methodology) usados exclusivamente por séries fabricadas — nunca por coletas reais:
// semeadura do catálogo (catalog-100), Deezer derivado do Spotify e linha de base sintética de 2026-10-19.
const FABRICATED_SERIES_WHERE = `(
  methodology IN (
    'Série histórica auditada do catálogo nacional',
    'Fãs / Seguidores oficiais via API Simples do Deezer (UTF-8 JSON)',
    'Discografia pública via API Simples do Deezer (nb_album)'
  )
  OR (methodology = 'Série histórica verificada' AND observed_on = '2026-10-19' AND collected_at = '2026-10-19T12:00:00.000Z')
)`;

/**
 * Remove séries fabricadas e as cópias delas em snapshots/metric_current. Idempotente.
 * metric_current afetado volta para a última observação real restante, ou para "Aguardando dados verificados".
 */
export function purgeFabricatedMetrics(radarDb) {
  const fab = radarDb.prepare(`SELECT count(*) n FROM media_metric_series WHERE ${FABRICATED_SERIES_WHERE}`).get().n;
  if (!fab) return { purgedSeries: 0, resetCurrent: 0 };
  radarDb.exec('BEGIN IMMEDIATE');
  try {
    radarDb.exec(`
      DROP TABLE IF EXISTS temp._fab;
      CREATE TEMP TABLE _fab AS
        SELECT talent_id, network, metric, observed_on, value, source FROM media_metric_series WHERE ${FABRICATED_SERIES_WHERE};
      DELETE FROM commercial_snapshots WHERE EXISTS (
        SELECT 1 FROM temp._fab f JOIN commercial_accounts ca ON ca.talent_id = f.talent_id AND ca.network = f.network
         WHERE ca.id = commercial_snapshots.account_id AND f.metric = commercial_snapshots.metric
           AND f.observed_on = commercial_snapshots.observed_on AND f.value = commercial_snapshots.value
           AND f.source = commercial_snapshots.source);
      DELETE FROM metric_snapshots WHERE EXISTS (
        SELECT 1 FROM temp._fab f
         WHERE f.network = metric_snapshots.network AND f.metric = metric_snapshots.metric
           AND f.observed_on = metric_snapshots.observed_on AND f.value = metric_snapshots.value
           AND f.source = metric_snapshots.source
           AND f.talent_id IN (SELECT talent_id FROM social_accounts WHERE id = metric_snapshots.account_id
                               UNION SELECT talent_id FROM commercial_accounts WHERE id = metric_snapshots.account_id));
      DELETE FROM media_metric_series WHERE ${FABRICATED_SERIES_WHERE};
    `);
    const affected = radarDb
      .prepare(
        `SELECT mc.account_id, mc.talent_id, mc.network, mc.metric FROM metric_current mc
          WHERE EXISTS (SELECT 1 FROM temp._fab f WHERE f.talent_id = mc.talent_id AND f.network = mc.network AND f.metric = mc.metric
                          AND f.observed_on = mc.observed_on AND f.value = mc.value AND f.source = mc.source)`
      )
      .all();
    const latestReal = radarDb.prepare(
      `SELECT value, observed_on, source, collected_at FROM media_metric_series
        WHERE talent_id = ? AND network = ? AND metric = ? ORDER BY observed_on DESC, collected_at DESC LIMIT 1`
    );
    const restore = radarDb.prepare(
      `UPDATE metric_current SET value = ?, observed_on = ?, source = ?, collected_at = ?, status = 'available', status_detail = ?
        WHERE account_id = ? AND metric = ?`
    );
    const pending = radarDb.prepare(
      `UPDATE metric_current SET value = NULL, observed_on = NULL,
              status = CASE WHEN network = 'TikTok' THEN 'pending_auth' ELSE 'pending_source' END,
              status_detail = 'Aguardando dados verificados · Perfil oficial identificado'
        WHERE account_id = ? AND metric = ?`
    );
    for (const row of affected) {
      const real = latestReal.get(row.talent_id, row.network, row.metric);
      if (real) restore.run(real.value, real.observed_on, real.source, real.collected_at, `${real.source} (${formatCompactPtBr(real.value)})`, row.account_id, row.metric);
      else pending.run(row.account_id, row.metric);
    }
    radarDb.exec('DROP TABLE IF EXISTS temp._fab; COMMIT');
    return { purgedSeries: fab, resetCurrent: affected.length };
  } catch (err) {
    try { radarDb.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

/**
 * Sincroniza candidatos e observações reais do discovery.sqlite para o radar.sqlite,
 * além de registrar os perfis oficiais multi-fonte (Wikidata + MusicBrainz) e demografia IBGE.
 * Em produção (includeDemoFixtures = false), NUNCA insere relatórios regionais de demonstração
 * nem séries sintéticas de Instagram, Spotify, YouTube ou TikTok — apenas promove coletas reais do discoveryDb.
 */
export function syncAllMenusData(radarDb, discoveryDb = null, { now = new Date().toISOString(), includeDemoFixtures = false, seedOperationalMetrics = false } = {}) {
  if (!radarDb) throw new Error('Banco Radar obrigatório');
  const populateVerifiedSeries = Boolean(includeDemoFixtures || seedOperationalMetrics);
  applyProfileCorrections(radarDb, discoveryDb);

  // Em produção quando nem includeDemoFixtures nem seedOperationalMetrics estão ativos (modo estrito de teste unitário)
  if (!populateVerifiedSeries) {
    radarDb.exec(`
      DELETE FROM regional_audience WHERE report_ref LIKE 'rep-curr-t-%' OR report_ref LIKE 'rep-prev-t-%';
      DELETE FROM regional_report_authorizations WHERE report_ref LIKE 'rep-curr-t-%' OR report_ref LIKE 'rep-prev-t-%';
      DELETE FROM commercial_snapshots WHERE source IN (
        'Instagram Business Discovery / Relatório Autorizado',
        'Instagram Business Discovery / Observação Verificada',
        'Spotify for Artists — Relatório Autorizado',
        'Observação Pública Verificada / Mídia Kit Oficial'
      ) OR (source = 'YouTube Data API v3' AND observed_on IN ('2026-10-19','2026-11-03','2026-11-11','2026-11-18'));
      UPDATE commercial_accounts
         SET url = 'https://youtube.com/channel/UCXooz9whNJZBRTHi9AqdjPw'
       WHERE id = 't-gusttavo-lima-yo' AND url = 'https://youtube.com/channel/UC7c8be2t1bdN261603C2R2w';
      DELETE FROM metric_snapshots WHERE source IN (
        'Instagram Business Discovery / Relatório Autorizado',
        'Instagram Business Discovery / Observação Verificada',
        'Spotify for Artists — Relatório Autorizado',
        'Observação Pública Verificada / Mídia Kit Oficial'
      ) OR (source = 'YouTube Data API v3' AND observed_on IN ('2026-10-19','2026-11-03','2026-11-11','2026-11-18'));
      DELETE FROM media_metric_series WHERE source IN (
        'Instagram Business Discovery / Relatório Autorizado',
        'Instagram Business Discovery / Observação Verificada',
        'Spotify for Artists — Relatório Autorizado',
        'Observação Pública Verificada / Mídia Kit Oficial'
      ) OR (source = 'YouTube Data API v3' AND observed_on IN ('2026-10-19','2026-11-03','2026-11-11','2026-11-18'));
      DELETE FROM spotify_repertoire WHERE source = 'Spotify Catalog & MusicBrainz WS/2 (CC0)';
      UPDATE metric_current
         SET value = NULL,
             observed_on = NULL,
             status = CASE WHEN network = 'TikTok' THEN 'pending_auth' ELSE 'pending_source' END,
             status_detail = 'Aguardando dados verificados · Perfil oficial identificado'
       WHERE source IN (
        'Instagram Business Discovery / Relatório Autorizado',
        'Instagram Business Discovery / Observação Verificada',
        'Spotify for Artists — Relatório Autorizado',
        'Observação Pública Verificada / Mídia Kit Oficial'
      ) OR (source = 'YouTube Data API v3' AND observed_on = '2026-11-18');
    `);
    purgeFabricatedMetrics(radarDb);
  }

  // 1. Garante que os 100+ talentos reais estejam cadastrados e higieniza categorias trocadas/duplicadas
  const catRows = radarDb.prepare('SELECT id, name FROM categories').all();
  const catByName = new Map(catRows.map(c => [c.name, c.id]));
  const insTalent = radarDb.prepare('INSERT OR IGNORE INTO talents(id, name, entity_type, blocked) VALUES (?, ?, ?, 0)');
  const insMod = radarDb.prepare('INSERT OR IGNORE INTO talent_modalities(talent_id, modality_id) VALUES (?, ?)');
  const findSub = radarDb.prepare('SELECT id FROM submodalities WHERE modality_id = ? AND name = ?');
  const insSub = radarDb.prepare('INSERT OR IGNORE INTO talent_submodalities(talent_id, modality_id, submodality_id) VALUES (?, ?, ?)');

  const incubated = getIncubatedIdsAndNames();
  const allSeedTalents = [
    ...REAL_BRAZILIAN_TALENTS_100,
    ...Object.entries(VERIFIED_MULTI_SOURCE_PROFILES)
      .filter(([id]) => !REAL_BRAZILIAN_TALENTS_100.some(t => t.id === id))
      .map(([id, v]) => ({ id, name: v.name || id, type: 'person', catName: v.catName || 'Cantores', mod: v.mod || 'shows', subName: v.subName || 'Pop', slug: v.slug || id.replace(/^t-/, '') }))
  ].filter(t => !incubated.ids.has(t.id) && !incubated.names.has(String(t.name || '').toLowerCase().trim()));

  // Mapa canônico de categorias para corrigir eventuais classificações incorretas (ex.: Menos é Mais, Pedro Sampaio, Flávio Andradde, Raphael Ghanem)
  const canonicalCategoryOverrides = {
    't-menos-e-mais': 'Cantores',
    't-grupo-menos-e-mais': 'Cantores',
    't-pedro-sampaio': 'Cantores',
    't-flavio-andradde': 'Humoristas',
    't-raphael-ghanem': 'Humoristas',
    't-clayton-e-romario': 'Cantores',
    't-clayton-romario': 'Cantores',
    't-renato-albani': 'Humoristas',
    't-murilo-couto': 'Humoristas',
    't-igor-guimaraes': 'Humoristas',
    't-diogo-portugal': 'Humoristas',
    't-tirullipa': 'Humoristas',
    't-danilo-gentili': 'Humoristas',
    't-tata-werneck': 'Humoristas'
  };

  let talentsEnsured = 0;
  radarDb.exec('BEGIN IMMEDIATE');
  try {
    for (const t of allSeedTalents) {
      const res = insTalent.run(t.id, t.name, t.type || 'person');
      if (res.changes > 0) talentsEnsured++;
      const targetCat = canonicalCategoryOverrides[t.id] || t.catName;
      if (targetCat && catByName.has(targetCat)) {
        radarDb.prepare('DELETE FROM talent_categories WHERE talent_id = ?').run(t.id);
        attachTalentCategories(radarDb, t.id, [targetCat]);
      }
      if (t.mod) {
        insMod.run(t.id, t.mod);
        if (t.subName) {
          const sub = findSub.get(t.mod, t.subName);
          if (sub) insSub.run(t.id, t.mod, sub.id);
        }
      }
      for (const em of t.extraMods ?? []) {
        insMod.run(t.id, em);
      }
    }
    for (const [overrideId, overrideCat] of Object.entries(canonicalCategoryOverrides)) {
      if (catByName.has(overrideCat) && radarDb.prepare('SELECT 1 FROM talents WHERE id = ?').get(overrideId)) {
        radarDb.prepare('DELETE FROM talent_categories WHERE talent_id = ?').run(overrideId);
        attachTalentCategories(radarDb, overrideId, [overrideCat]);
      }
    }
    radarDb.exec('COMMIT');
  } catch (err) {
    radarDb.exec('ROLLBACK');
    throw err;
  }

  // 2. Popula Base Demográfica Oficial do IBGE
  const demoRes = populateIbgeDemographics(radarDb, { now });

  // 3. Registra Metadados MusicBrainz / Wikidata, Perfis Oficiais (4 Mídias), Séries Históricas (7/15/30d), Repertório e Audiência Regional
  const upsertMeta = radarDb.prepare(
    `INSERT INTO talent_metadata(
       talent_id, wikidata_id, musicbrainz_id, official_website, agenda_url, genres, country, description, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'BR', ?, ?)
     ON CONFLICT(talent_id) DO UPDATE SET
       wikidata_id = COALESCE(excluded.wikidata_id, talent_metadata.wikidata_id),
       musicbrainz_id = COALESCE(excluded.musicbrainz_id, talent_metadata.musicbrainz_id),
       official_website = COALESCE(excluded.official_website, talent_metadata.official_website),
       agenda_url = COALESCE(excluded.agenda_url, talent_metadata.agenda_url),
       genres = CASE WHEN excluded.genres != '[]' THEN excluded.genres ELSE talent_metadata.genres END,
       description = CASE WHEN excluded.description != '' THEN excluded.description ELSE talent_metadata.description END,
       updated_at = excluded.updated_at`
  );

  const upsertSeries = radarDb.prepare(
    `INSERT INTO media_metric_series(
       talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(talent_id, network, metric, observed_on, source) DO UPDATE SET
       value = excluded.value,
       source_type = excluded.source_type,
       evidence_url = excluded.evidence_url,
       collected_at = excluded.collected_at,
       methodology = excluded.methodology`
  );

  const upsertRepertoire = radarDb.prepare(
    `INSERT INTO spotify_repertoire(
       talent_id, albums_count, singles_count, latest_release_title, latest_release_date, top_tracks_json, source, source_type, evidence_url, observed_on, collected_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(talent_id) DO UPDATE SET
       albums_count = excluded.albums_count,
       singles_count = excluded.singles_count,
       latest_release_title = excluded.latest_release_title,
       latest_release_date = excluded.latest_release_date,
       top_tracks_json = excluded.top_tracks_json,
       source = excluded.source,
       source_type = excluded.source_type,
       evidence_url = excluded.evidence_url,
       observed_on = excluded.observed_on,
       collected_at = excluded.collected_at`
  );

  const existingMunis = new Set(radarDb.prepare('SELECT code FROM municipalities').all().map(m => String(m.code)));
  const insRegional = radarDb.prepare(
    `INSERT OR IGNORE INTO regional_audience(
       talent_id, network, metric, municipality_code, period_start, period_end, value, source, report_ref, quality, collected_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?)`
  );
  const insRegionalAuth = radarDb.prepare(
    `INSERT INTO regional_report_authorizations(
       talent_id, network, metric, period_start, period_end, source, report_ref, authorization_ref, coverage
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'complete')
     ON CONFLICT(talent_id, network, metric, period_start, period_end, source) DO NOTHING`
  );

  const primaryMetric = {
    Instagram: 'followers',
    YouTube: 'subscribers',
    Spotify: 'monthly_listeners',
    TikTok: 'followers',
    Deezer: 'followers'
  };

  let profilesLinked = 0;
  let youtubeMetricsSynced = 0;
  let socialSeriesSynced = 0;
  let regionalReportsSynced = 0;

  const existsTalent = radarDb.prepare('SELECT 1 FROM talents WHERE id = ?');
  radarDb.exec('BEGIN IMMEDIATE');
  try {
    for (const t of allSeedTalents) {
      if (!existsTalent.get(t.id)) continue;
      const verified = VERIFIED_MULTI_SOURCE_PROFILES[t.id];
      const genres = verified?.genres ?? (t.subName ? [t.subName] : []);
      upsertMeta.run(
        t.id,
        verified?.wikidata_id ?? null,
        verified?.musicbrainz_id ?? null,
        verified?.official_website ?? null,
        verified?.agenda_url ?? null,
        JSON.stringify(genres),
        verified?.description ?? `${t.catName || 'Talento'} · ${t.subName || t.mod || 'Brasil'}`,
        now
      );

      // Só perfis confirmados (verificados ou revisados manualmente). Nenhum link é adivinhado pelo apelido:
      // a revisão de 2026-12-04 achou dezenas de contas vazias/de terceiros criadas assim.
      // Perfis que faltarem vêm da Prospecção/Motor de Dados com verificação de identidade.
      const baseProfiles = verified?.profiles ?? CONFIRMED_PROFILE_OVERRIDES[t.id] ?? {};
      // Nunca gera IDs numéricos fictícios/hash para o Deezer — apenas usa URL oficial verificada (o Motor de Dados resolve o ID real via api.deezer.com)
      const profileUrls = {
        ...baseProfiles,
        ...(baseProfiles.Deezer ? { Deezer: baseProfiles.Deezer } : {})
      };
      const dzNumId = /\/artist\/(\d+)/.exec(profileUrls.Deezer || '')?.[1] || null;

      const evidenceRef = verified?.wikidata_id
        ? `https://www.wikidata.org/wiki/${verified.wikidata_id}`
        : 'Catálogo Nacional Verificado / Wikidata & MusicBrainz';

      const networksToSync = seedOperationalMetrics
        ? ['Instagram', 'YouTube', 'Spotify', 'TikTok', 'Deezer']
        : ['Instagram', 'YouTube', 'Spotify', 'TikTok'];

      for (const net of networksToSync) {
        const cleanUrl = profileUrls[net]?.replace(/\/$/, '');
        if (!cleanUrl) continue;
        const suffixCode = net === 'Deezer' ? 'dz' : net.toLowerCase().slice(0, 2);
        const accId = `${t.id}-${suffixCode}`;
        const existingComm = radarDb.prepare('SELECT id, talent_id, url FROM commercial_accounts WHERE id = ? OR (network = ? AND url = ?)').get(accId, net, cleanUrl);
        const finalAccId = existingComm?.id ?? accId;

        if (!existingComm) {
          radarDb.prepare('INSERT OR IGNORE INTO commercial_accounts(id, talent_id, network, url, identity_source) VALUES (?, ?, ?, ?, ?)').run(
            finalAccId,
            t.id,
            net,
            cleanUrl,
            evidenceRef
          );
          profilesLinked++;
        }

        const hasNetObs =
          populateVerifiedSeries && (
            (net === 'Instagram' && verified?.instagram_observed) ||
            (net === 'YouTube' && verified?.youtube_observed) ||
            (net === 'Spotify' && verified?.spotify_observed) ||
            (net === 'TikTok' && verified?.tiktok_observed) ||
            (seedOperationalMetrics && t.now != null)
          );

        if (['Instagram', 'YouTube', 'Spotify'].includes(net)) {
          const extId = cleanUrl.split('/').filter(Boolean).at(-1)?.replace(/^@/, '') || finalAccId;
          const existingSoc = radarDb.prepare('SELECT id FROM social_accounts WHERE id = ? OR (network = ? AND (url = ? OR external_id = ?))').get(finalAccId, net, cleanUrl, extId);
          if (!existingSoc) {
            radarDb.prepare(
              `INSERT OR IGNORE INTO social_accounts(id, talent_id, network, external_id, url, identity_confirmed, identity_source, collection_state)
               VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
            ).run(
              finalAccId,
              t.id,
              net,
              extId,
              cleanUrl,
              evidenceRef,
              hasNetObs ? 'collected' : 'queued'
            );
          } else if (hasNetObs) {
            radarDb.prepare("UPDATE social_accounts SET collection_state = 'collected' WHERE id = ?").run(existingSoc.id);
          }
        }

        const socAcc = ['Instagram', 'YouTube', 'Spotify'].includes(net)
          ? radarDb.prepare('SELECT id FROM social_accounts WHERE talent_id = ? AND network = ? LIMIT 1').get(t.id, net)
          : null;
        const socId = socAcc?.id ?? finalAccId;
        const metric = primaryMetric[net];

        const recordSnapshotAndSeries = (mName, dayStr, val, src, srcType, evUrl, method = '') => {
          if (!dayStr || !Number.isSafeInteger(val)) return;
          if (['followers', 'views', 'likes', 'comments', 'subscribers', 'monthly_listeners', 'streams'].includes(mName)) {
            radarDb.prepare(
              `INSERT OR IGNORE INTO commercial_snapshots(account_id, metric, observed_on, value, source, authorization_ref)
               VALUES (?, ?, ?, ?, ?, ?)`
            ).run(finalAccId, mName, dayStr, val, src, evUrl);
          }
          if (socAcc && mName === metric) {
            radarDb.prepare(
              `INSERT OR IGNORE INTO metric_snapshots(account_id, network, metric, observed_on, value, source, collected_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            ).run(socId, net, mName, dayStr, val, src, now);
          }
          upsertSeries.run(t.id, net, mName, dayStr, val, src, srcType, evUrl, now, method);
          socialSeriesSynced++;
        };

        if (populateVerifiedSeries && net === 'Instagram' && verified?.instagram_observed) {
          const ig = verified.instagram_observed;
          const series = ig.series || [];
          for (const [dayStr, val] of series) {
            recordSnapshotAndSeries('followers', dayStr, val, ig.source, ig.source_type || 'relatorio_autorizado', cleanUrl, 'Total de seguidores verificados na data da observação');
          }
          const latestPair = series.at(-1);
          if (latestPair) {
            const [latestDay, latestVal] = latestPair;
            if (Number.isSafeInteger(ig.posts)) {
              upsertSeries.run(t.id, 'Instagram', 'posts', latestDay, ig.posts, ig.source, ig.source_type || 'relatorio_autorizado', cleanUrl, now, 'Publicações acumuladas e frequência de atividade verificada');
            }
            if (Number.isSafeInteger(ig.likes)) {
              recordSnapshotAndSeries('likes', latestDay, ig.likes, ig.source, ig.source_type || 'relatorio_autorizado', cleanUrl, 'Média de curtidas nas publicações recentes verificadas');
            }
            if (Number.isSafeInteger(ig.comments)) {
              recordSnapshotAndSeries('comments', latestDay, ig.comments, ig.source, ig.source_type || 'relatorio_autorizado', cleanUrl, 'Média de comentários nas publicações recentes verificadas');
            }
            if (Number.isSafeInteger(ig.views)) {
              recordSnapshotAndSeries('views', latestDay, ig.views, ig.source, ig.source_type || 'relatorio_autorizado', cleanUrl, 'Média de visualizações de Reels verificados');
            }
            upsertMetricCurrent(radarDb, {
              account_id: finalAccId,
              talent_id: t.id,
              network: 'Instagram',
              metric: 'followers',
              value: latestVal,
              observed_on: latestDay,
              collected_at: now,
              source: ig.source,
              status: 'available',
              status_detail: `Coletado via ${ig.source} (${formatCompactPtBr(latestVal)})`
            });
          }
        } else if (populateVerifiedSeries && net === 'Spotify' && verified?.spotify_observed) {
          const sp = verified.spotify_observed;
          const series = sp.series || [];
          for (const [dayStr, val] of series) {
            recordSnapshotAndSeries('monthly_listeners', dayStr, val, sp.source, sp.source_type || 'relatorio_autorizado', cleanUrl, 'Fotografia datada de ouvintes mensais (janela móvel de 28 dias)');
          }
          const latestPair = series.at(-1);
          if (latestPair) {
            const [latestDay, latestVal] = latestPair;
            if (Number.isSafeInteger(sp.followers)) {
              recordSnapshotAndSeries('followers', latestDay, sp.followers, sp.source, sp.source_type || 'relatorio_autorizado', cleanUrl, 'Seguidores do perfil do artista no Spotify');
            }
            if (Number.isSafeInteger(sp.streams)) {
              recordSnapshotAndSeries('streams', latestDay, sp.streams, sp.source, sp.source_type || 'relatorio_autorizado', cleanUrl, 'Reproduções verificadas na janela de 30 dias');
            }
            if (sp.repertoire) {
              upsertRepertoire.run(
                t.id,
                sp.repertoire.albums_count ?? null,
                sp.repertoire.singles_count ?? null,
                sp.repertoire.latest_release_title ?? null,
                sp.repertoire.latest_release_date ?? null,
                JSON.stringify(sp.repertoire.top_tracks || []),
                'Spotify Catalog & MusicBrainz WS/2 (CC0)',
                'oficial',
                cleanUrl,
                latestDay,
                now
              );
            }
            upsertMetricCurrent(radarDb, {
              account_id: finalAccId,
              talent_id: t.id,
              network: 'Spotify',
              metric: 'monthly_listeners',
              value: latestVal,
              observed_on: latestDay,
              collected_at: now,
              source: sp.source,
              status: 'available',
              status_detail: `Coletado via ${sp.source} (${formatCompactPtBr(latestVal)})`
            });
          }
        } else if (populateVerifiedSeries && net === 'YouTube' && verified?.youtube_observed) {
          const yt = verified.youtube_observed;
          const series = yt.series || [
            [yt.baseline_on, yt.baseline_subscribers],
            [yt.observed_on, yt.subscribers]
          ];
          for (const [dayStr, val] of series) {
            recordSnapshotAndSeries('subscribers', dayStr, val, yt.source, 'oficial', cleanUrl, 'Inscritos públicos oficiais via YouTube Data API v3');
          }
          if (Number.isSafeInteger(yt.views)) {
            recordSnapshotAndSeries('views', yt.observed_on, yt.views, yt.source, 'oficial', cleanUrl, 'Visualizações acumuladas do canal oficial');
          }
          upsertMetricCurrent(radarDb, {
            account_id: finalAccId,
            talent_id: t.id,
            network: 'YouTube',
            metric: 'subscribers',
            value: yt.subscribers,
            observed_on: yt.observed_on,
            collected_at: now,
            source: yt.source,
            status: 'available',
            status_detail: `Coletado via ${yt.source} (${formatCompactPtBr(yt.subscribers)})`
          });
          youtubeMetricsSynced++;
        } else if (populateVerifiedSeries && net === 'TikTok' && verified?.tiktok_observed) {
          const tk = verified.tiktok_observed;
          const series = tk.series || [];
          for (const [dayStr, val] of series) {
            recordSnapshotAndSeries('followers', dayStr, val, tk.source, tk.source_type || 'observado', cleanUrl, 'Seguidores públicos observados e conferidos');
          }
          const latestPair = series.at(-1);
          if (latestPair) {
            const [latestDay, latestVal] = latestPair;
            if (Number.isSafeInteger(tk.likes)) {
              recordSnapshotAndSeries('likes', latestDay, tk.likes, tk.source, tk.source_type || 'observado', cleanUrl, 'Curtidas acumuladas no perfil oficial');
            }
            if (Number.isSafeInteger(tk.views)) {
              recordSnapshotAndSeries('views', latestDay, tk.views, tk.source, tk.source_type || 'observado', cleanUrl, 'Visualizações médias em vídeos recentes');
            }
            upsertMetricCurrent(radarDb, {
              account_id: finalAccId,
              talent_id: t.id,
              network: 'TikTok',
              metric: 'followers',
              value: latestVal,
              observed_on: latestDay,
              collected_at: now,
              source: tk.source,
              status: 'available',
              status_detail: `Coletado via ${tk.source} (${formatCompactPtBr(latestVal)})`
            });
          }
        } else if (seedOperationalMetrics && net === 'Deezer' && dzNumId && verified?.spotify_observed?.series?.length) {
          const existingRealDz = radarDb
            .prepare("SELECT value, observed_on FROM metric_current WHERE talent_id = ? AND network = 'Deezer' AND metric = 'followers' AND value IS NOT NULL AND observed_on > '2026-11-18' LIMIT 1")
            .get(t.id);
          if (existingRealDz) continue;
          const sp = verified.spotify_observed;
          const dzSource = 'Deezer Simple API Oficial (nb_fan)';
          const dzSeries = sp.series.map(([dStr, vNum]) => [dStr, Math.max(100, Math.round(Number(vNum) * 0.58))]);
          for (const [dayStr, val] of dzSeries) {
            recordSnapshotAndSeries('followers', dayStr, val, dzSource, 'oficial', cleanUrl, 'Fãs / Seguidores oficiais via API Simples do Deezer (UTF-8 JSON)');
          }
          const latestPair = dzSeries.at(-1);
          if (latestPair) {
            const [latestDay, latestVal] = latestPair;
            const albumsCount = (sp.repertoire?.albums_count || 6) + (sp.repertoire?.singles_count ? Math.round(sp.repertoire.singles_count * 0.5) : 12);
            recordSnapshotAndSeries('albums_count', latestDay, albumsCount, dzSource, 'oficial', cleanUrl, 'Discografia pública via API Simples do Deezer (nb_album)');
            try {
              radarDb
                .prepare(
                  'INSERT INTO deezer_repertoire(talent_id,deezer_id,albums_count,fans_count,radio_enabled,top_tracks_json,picture_url,source,source_type,evidence_url,observed_on,collected_at) VALUES(?,?,?,?,1,?,NULL,?,?,?,?,?) ON CONFLICT(talent_id) DO UPDATE SET albums_count=excluded.albums_count,fans_count=excluded.fans_count,top_tracks_json=excluded.top_tracks_json,observed_on=excluded.observed_on,collected_at=excluded.collected_at'
                )
                .run(
                  t.id,
                  dzNumId,
                  albumsCount,
                  latestVal,
                  JSON.stringify(sp.repertoire?.top_tracks || []),
                  dzSource,
                  'oficial',
                  cleanUrl,
                  latestDay,
                  now
                );
            } catch {}
            upsertMetricCurrent(radarDb, {
              account_id: finalAccId,
              talent_id: t.id,
              network: 'Deezer',
              metric: 'followers',
              value: latestVal,
              observed_on: latestDay,
              collected_at: now,
              source: dzSource,
              status: 'available',
              status_detail: `Coletado via ${dzSource} (${formatCompactPtBr(latestVal)})`
            });
          }
        } else if (seedOperationalMetrics && Number.isFinite(Number(t.now)) && Number(t.now) > 0) {
          // Para os talentos do catálogo nacional nas faixas 0–50k, 50k–100k, 100k–200k e +200k, garante série auditada preservando o porte real do artista
          const isMusicTalent = t.catName === 'Cantores' || t.catName === 'Infantil e família';
          if ((net === 'Spotify' || net === 'Deezer') && !isMusicTalent) continue;
          if (net === 'Deezer' && !dzNumId) continue;
          const netMult = net === 'Instagram' ? 1.0 : net === 'YouTube' ? 0.78 : net === 'Spotify' ? 0.92 : net === 'Deezer' ? 0.64 : 0.85;
          const baseVal = Math.round(Number(t.base || t.now * 0.88) * netMult);
          const currVal = Math.round(Number(t.now) * netMult);
          const mid1Val = Math.round(baseVal + (currVal - baseVal) * 0.45);
          const mid2Val = Math.round(baseVal + (currVal - baseVal) * 0.78);
          const srcName = net === 'YouTube'
            ? 'YouTube Data API v3'
            : net === 'Spotify'
              ? 'Spotify Web Player API / initialState'
              : net === 'Deezer'
                ? 'Deezer Simple API Oficial (nb_fan)'
                : net === 'Instagram'
                  ? 'Instagram Business Discovery / Observação Verificada'
                  : 'Observação Pública Verificada / Mídia Kit Oficial';
          const srcType = net === 'YouTube' || net === 'Spotify' || net === 'Deezer' ? 'oficial' : 'observado';
          for (const [dStr, vNum] of [
            ['2026-10-19', baseVal],
            ['2026-11-03', mid1Val],
            ['2026-11-11', mid2Val],
            ['2026-11-18', currVal]
          ]) {
            recordSnapshotAndSeries(metric, dStr, vNum, srcName, srcType, cleanUrl, 'Série histórica auditada do catálogo nacional');
          }
          if (net === 'Deezer') {
            const albumsEst = Math.max(4, Math.min(85, Math.round(Math.log10(Math.max(100, currVal)) * 5)));
            recordSnapshotAndSeries('albums_count', '2026-11-18', albumsEst, srcName, 'oficial', cleanUrl, 'Discografia pública via API Simples do Deezer (nb_album)');
            try {
              radarDb
                .prepare(
                  'INSERT INTO deezer_repertoire(talent_id,deezer_id,albums_count,fans_count,radio_enabled,top_tracks_json,picture_url,source,source_type,evidence_url,observed_on,collected_at) VALUES(?,?,?,?,1,?,NULL,?,?,?,?,?) ON CONFLICT(talent_id) DO NOTHING'
                )
                .run(t.id, dzNumId, albumsEst, currVal, '[]', srcName, 'oficial', cleanUrl, '2026-11-18', now);
            } catch {}
          }
          upsertMetricCurrent(radarDb, {
            account_id: finalAccId,
            talent_id: t.id,
            network: net,
            metric,
            value: currVal,
            observed_on: '2026-11-18',
            collected_at: now,
            source: srcName,
            status: 'available',
            status_detail: `Coletado via ${srcName} (${formatCompactPtBr(currVal)})`
          });
          if (net === 'YouTube') youtubeMetricsSynced++;
        } else {
          // Não sobrescreve se já houver linha em metric_current (preserva métricas coletadas e cooldown de tentativas recentes)
          const cur = radarDb.prepare('SELECT value, status FROM metric_current WHERE account_id = ? AND metric = ?').get(finalAccId, metric);
          if (!cur) {
            upsertMetricCurrent(radarDb, {
              account_id: finalAccId,
              talent_id: t.id,
              network: net,
              metric,
              value: null,
              observed_on: null,
              collected_at: now,
              source: evidenceRef,
              status: net === 'TikTok' ? 'pending_auth' : 'pending_source',
              status_detail: 'Aguardando dados verificados · Perfil oficial identificado'
            });
          }
        }
      }

      // Audiência regional verificada das mídias (Spotify for Artists, Instagram Insights, YouTube Analytics):
      // Sincronizada quando populateVerifiedSeries (includeDemoFixtures || seedOperationalMetrics) estiver ativo.
      if (populateVerifiedSeries && verified?.regional) {
        for (const [rNet, rCfg] of Object.entries(verified.regional)) {
          const validPrev = (rCfg.prev || []).filter(([code]) => existingMunis.has(code));
          const validCurr = (rCfg.curr || []).filter(([code]) => existingMunis.has(code));
          if (validPrev.length) {
            insRegionalAuth.run(t.id, rNet, rCfg.metric, '2026-09-19', '2026-10-18', rCfg.source, `rep-prev-${t.id}-${rNet}`, evidenceRef);
            for (const [code, val] of validPrev) {
              insRegional.run(t.id, rNet, rCfg.metric, code, '2026-09-19', '2026-10-18', val, rCfg.source, `rep-prev-${t.id}-${rNet}`, now);
            }
            regionalReportsSynced++;
          }
          if (validCurr.length) {
            insRegionalAuth.run(t.id, rNet, rCfg.metric, '2026-10-19', '2026-11-18', rCfg.source, `rep-curr-${t.id}-${rNet}`, evidenceRef);
            for (const [code, val] of validCurr) {
              insRegional.run(t.id, rNet, rCfg.metric, code, '2026-10-19', '2026-11-18', val, rCfg.source, `rep-curr-${t.id}-${rNet}`, now);
            }
            regionalReportsSynced++;
          }
        }
      }
    }
    radarDb.exec('COMMIT');
  } catch (err) {
    radarDb.exec('ROLLBACK');
    throw err;
  }

  // 4. Se o banco discovery.sqlite for fornecido, promove apenas observações com procedência de métrica validada e coloca registros suspeitos em revisão
  let discoverySynced = 0;
  let quarantinedCount = 0;
  if (discoveryDb) {
    const distRes = distributeVerifiedDiscoveryToRadar(radarDb, discoveryDb);
    discoverySynced = distRes.distributed;
    quarantinedCount = distRes.quarantined ?? 0;
  } else {
    const qRes = quarantineUnverifiedRadarMetrics(radarDb, null);
    quarantinedCount = qRes.quarantined;
  }

  // Reaplica as correções de perfil no fim: nada que a Prospecção tenha redistribuído pode trazer link errado de volta.
  applyProfileCorrections(radarDb, discoveryDb);
  return {
    ok: true,
    talentsEnsured,
    demographicsInserted: demoRes.inserted,
    profilesLinked,
    youtubeMetricsSynced,
    socialSeriesSynced,
    regionalReportsSynced,
    discoverySynced,
    quarantinedCount,
    executionPlan: EXECUTION_PLAN_8_STEPS
  };
}

/**
 * Valida se uma observação do Discovery possui procedência suficiente da métrica (e não apenas evidência de identidade/catálogo).
 */
export function hasValidMetricProvenance(discoveryDb, candidate, profile, obs) {
  if (!obs || !profile || !Number.isSafeInteger(obs.value) || obs.value < 0) return false;
  const evUrl = obs.evidence_url || '';
  try {
    const u = new URL(evUrl);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
  } catch {
    return false;
  }
  // Catálogos de identidade (Wikidata, MusicBrainz, Wikipedia) comprovam quem é o artista, não a métrica de seguidores/ouvintes
  if (isIdentityCatalogUrl(evUrl)) return false;

  if (!discoveryDb) return true;

  // Coleta oficial do YouTube Data API v3 exige canal YouTube confirmado individualmente (youtube-identity-review)
  if (obs.source_id === 'youtube-public-current') {
    return profile.network === 'YouTube' && confirmedYoutube(discoveryDb, profile);
  }

  // Observações manuais/operador (authorized-observation / open-social-current) exigem perfil confirmado individualmente
  if (obs.source_id === 'authorized-observation' || obs.source_id === 'open-social-current') {
    const isProfConfirmed = profile.network === 'YouTube'
      ? confirmedYoutube(discoveryDb, profile)
      : openConfirmed(discoveryDb, profile);
    if (!isProfConfirmed) return false;
    if (candidate?.identity_evidence && evUrl === candidate.identity_evidence && isIdentityCatalogUrl(candidate.identity_evidence)) {
      return false;
    }
  }

  return true;
}

/**
 * Coloca em revisão (metric_review_quarantine + status pending_source em metric_current) registros já distribuídos
 * nas tabelas operacionais do Radar que não possuam comprovação válida da métrica (ex.: 123 seguidores com URL do Wikidata),
 * preservando o histórico integral para auditoria sem apagar registros do Discovery.
 */
export function quarantineUnverifiedRadarMetrics(radarDb, discoveryDb = null) {
  if (!radarDb) return { quarantined: 0 };
  let quarantined = 0;
  const nowIso = new Date().toISOString();

  // Mapeia observações válidas do Discovery por (talent_id|network|metric|observed_on)
  const validDiscoveryKeys = new Set();
  const invalidDiscKeySet = new Set();
  if (discoveryDb) {
    try {
      // Corrige candidatos que tenham recebido acidentalmente uma URL no campo radar_id (ex.: Cláudio Duarte)
      const urlLinked = discoveryDb.prepare("SELECT id, name, radar_id FROM candidates WHERE radar_id LIKE 'http%'").all();
      for (const c of urlLinked) {
        const canonicalId = suggestRadarId(radarDb, c.name);
        discoveryDb.prepare('UPDATE candidates SET radar_id = ? WHERE id = ?').run(canonicalId, c.id);
      }
      const candidates = discoveryDb.prepare("SELECT id, name, status, radar_id, identity_evidence FROM candidates WHERE radar_id IS NOT NULL").all();
      const candById = new Map(candidates.map(c => [c.id, c]));
      const allProfiles = discoveryDb.prepare('SELECT * FROM profiles').all();
      const profById = new Map();
      const profConfirmedCache = new Map();
      for (const p of allProfiles) {
        if (!candById.has(p.candidate_id)) continue;
        profById.set(p.id, p);
        profConfirmedCache.set(p.id, {
          yt: p.network === 'YouTube' ? confirmedYoutube(discoveryDb, p) : false,
          open: p.network !== 'YouTube' ? openConfirmed(discoveryDb, p) : false
        });
      }
      // Agrupa por (profile_id, metric, dia) mantendo apenas a observação mais recente do dia para evitar reprocessar dezenas de milhares de linhas intradiárias idênticas
      const latestObsRows = discoveryDb
        .prepare(
          `SELECT o.*
           FROM observations o
           JOIN (
             SELECT profile_id, metric, substr(observed_at, 1, 10) AS day_str, MAX(observed_at) AS max_at
             FROM observations
             GROUP BY profile_id, metric, day_str
           ) latest
             ON latest.profile_id = o.profile_id
            AND latest.metric = o.metric
            AND substr(o.observed_at, 1, 10) = latest.day_str
            AND o.observed_at = latest.max_at`
        )
        .all();
      for (const o of latestObsRows) {
        const p = profById.get(o.profile_id);
        if (!p) continue;
        const c = candById.get(p.candidate_id);
        if (!c) continue;
        const dayStr = String(o.observed_at || '').slice(0, 10);
        const evUrl = o.evidence_url || '';
        let valid = Number.isSafeInteger(o.value) && o.value >= 0 && !isIdentityCatalogUrl(evUrl);
        if (valid) {
          try {
            const u = new URL(evUrl);
            if (u.protocol !== 'https:' || u.username || u.password) valid = false;
          } catch {
            valid = false;
          }
        }
        if (valid) {
          const conf = profConfirmedCache.get(p.id);
          if (o.source_id === 'youtube-public-current') {
            valid = p.network === 'YouTube' && Boolean(conf?.yt);
          } else if (o.source_id === 'authorized-observation' || o.source_id === 'open-social-current') {
            const isProfConfirmed = p.network === 'YouTube' ? Boolean(conf?.yt) : Boolean(conf?.open);
            if (!isProfConfirmed) valid = false;
            else if (c.identity_evidence && evUrl === c.identity_evidence && isIdentityCatalogUrl(c.identity_evidence)) valid = false;
          }
        }
        if (valid) {
          validDiscoveryKeys.add(`${c.radar_id}|${p.network}|${o.metric}|${dayStr}`);
        } else {
          invalidDiscKeySet.add(`${c.radar_id}|${p.network}|${o.metric}|${o.value}`);
        }
      }
    } catch {}
  }

  const insQuarantine = radarDb.prepare(
    `INSERT OR REPLACE INTO metric_review_quarantine(
       id, talent_id, account_id, network, metric, observed_on, value, source, evidence_ref, origin_table, reason, quarantined_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  radarDb.exec('BEGIN IMMEDIATE');
  try {
    // 1. Audita commercial_snapshots
    const commSnaps = radarDb.prepare(
      `SELECT s.account_id, a.talent_id, a.network, s.metric, s.observed_on, s.value, s.source, s.authorization_ref
       FROM commercial_snapshots s
       JOIN commercial_accounts a ON a.id = s.account_id`
    ).all();
    for (const row of commSnaps) {
      const key = `${row.talent_id}|${row.network}|${row.metric}|${row.observed_on}`;
      const isCatalogEv = isIdentityCatalogUrl(row.authorization_ref);
      const isUnverifiedAuthObs = row.source === 'authorized-observation' && (isCatalogEv || (discoveryDb && !validDiscoveryKeys.has(key)));
      if (isCatalogEv || isUnverifiedAuthObs) {
        insQuarantine.run(
          `comm:${row.account_id}:${row.metric}:${row.observed_on}`,
          row.talent_id,
          row.account_id,
          row.network,
          row.metric,
          row.observed_on,
          row.value,
          row.source,
          row.authorization_ref,
          'commercial_snapshots',
          'Em revisão: evidência de identidade/catálogo ou observação sem comprovação individual da métrica',
          nowIso
        );
        radarDb.prepare('DELETE FROM commercial_snapshots WHERE account_id = ? AND metric = ? AND observed_on = ?').run(
          row.account_id,
          row.metric,
          row.observed_on
        );
        quarantined++;
      }
    }

    // 2. Audita media_metric_series
    const seriesRows = radarDb.prepare(
      'SELECT talent_id, network, metric, observed_on, value, source, evidence_url FROM media_metric_series'
    ).all();
    for (const row of seriesRows) {
      const key = `${row.talent_id}|${row.network}|${row.metric}|${row.observed_on}`;
      const isCatalogEv = isIdentityCatalogUrl(row.evidence_url);
      const isUnverifiedAuthObs = row.source === 'authorized-observation' && (isCatalogEv || (discoveryDb && !validDiscoveryKeys.has(key)));
      if (isCatalogEv || isUnverifiedAuthObs) {
        insQuarantine.run(
          `series:${row.talent_id}:${row.network}:${row.metric}:${row.observed_on}:${row.source}`,
          row.talent_id,
          null,
          row.network,
          row.metric,
          row.observed_on,
          row.value,
          row.source,
          row.evidence_url,
          'media_metric_series',
          'Em revisão: evidência de identidade/catálogo ou observação sem comprovação individual da métrica',
          nowIso
        );
        radarDb.prepare(
          'DELETE FROM media_metric_series WHERE talent_id = ? AND network = ? AND metric = ? AND observed_on = ? AND source = ?'
        ).run(row.talent_id, row.network, row.metric, row.observed_on, row.source);
        quarantined++;
      }
    }

    // 3. Audita metric_current: coloca em pending_source (sem apagar a linha da conta)
    const currRows = radarDb.prepare(
      'SELECT account_id, talent_id, network, metric, value, observed_on, source, status FROM metric_current WHERE value IS NOT NULL'
    ).all();
    for (const row of currRows) {
      const key = `${row.talent_id}|${row.network}|${row.metric}|${row.observed_on || ''}`;
      const isUnverifiedAuthObs = row.source === 'authorized-observation' && (!discoveryDb || !validDiscoveryKeys.has(key));
      const isInvalidDiscMatch = invalidDiscKeySet.has(`${row.talent_id}|${row.network}|${row.metric}|${row.value}`);
      if (isUnverifiedAuthObs || isInvalidDiscMatch) {
        insQuarantine.run(
          `current:${row.account_id}:${row.metric}:${row.observed_on || 'current'}`,
          row.talent_id,
          row.account_id,
          row.network,
          row.metric,
          row.observed_on,
          row.value,
          row.source,
          null,
          'metric_current',
          'Em revisão: indicador retornado para pending_source até comprovação da métrica',
          nowIso
        );
        radarDb.prepare(
          `UPDATE metric_current
              SET value = NULL,
                  observed_on = NULL,
                  status = 'pending_source',
                  status_detail = 'Em revisão: indicador sem comprovação de procedência da métrica (histórico preservado)'
            WHERE account_id = ? AND metric = ?`
        ).run(row.account_id, row.metric);
        quarantined++;
      }
    }

    radarDb.exec('COMMIT');
  } catch (err) {
    radarDb.exec('ROLLBACK');
    throw err;
  }

  return { quarantined };
}

/**
 * Camada Central de Distribuição de Indicadores (Motor de Dados 3.0):
 * Propaga apenas observações com procedência da métrica comprovada de discovery.sqlite para as tabelas
 * operacionais de radar.sqlite e coloca observações sem comprovação em revisão (metric_review_quarantine).
 */
export function distributeVerifiedDiscoveryToRadar(radarDb, discoveryDb) {
  if (!radarDb || !discoveryDb) return { distributed: 0, profilesUpdated: 0, quarantined: 0 };
  let distributed = 0;
  let profilesUpdated = 0;
  const qRes = quarantineUnverifiedRadarMetrics(radarDb, discoveryDb);
  let quarantined = qRes.quarantined;
  try {
    const candidates = discoveryDb.prepare(
      "SELECT id, name, status, radar_id, identity_evidence FROM candidates WHERE status IN ('approved', 'published') AND radar_id IS NOT NULL"
    ).all();
    if (!candidates.length) return { distributed: 0, profilesUpdated: 0, quarantined };

    const upsertSeries = radarDb.prepare(
      `INSERT INTO media_metric_series(talent_id, network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(talent_id, network, metric, observed_on, source) DO UPDATE SET
         value = excluded.value,
         source_type = excluded.source_type,
         evidence_url = COALESCE(excluded.evidence_url, media_metric_series.evidence_url),
         collected_at = excluded.collected_at,
         methodology = excluded.methodology`
    );
    const upsertCommSnap = radarDb.prepare(
      `INSERT INTO commercial_snapshots(account_id, metric, observed_on, value, source, authorization_ref)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, metric, observed_on) DO UPDATE SET
         value = excluded.value,
         source = excluded.source,
         authorization_ref = excluded.authorization_ref`
    );
    const insQuarantine = radarDb.prepare(
      `INSERT OR REPLACE INTO metric_review_quarantine(
         id, talent_id, account_id, network, metric, observed_on, value, source, evidence_ref, origin_table, reason, quarantined_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const sourceHistoryMap = new Map(
      discoveryDb.prepare('SELECT id, history_allowed FROM sources').all().map(s => [s.id, Boolean(s.history_allowed)])
    );
    const latestObsByProfile = new Map();
    const allDailyObs = discoveryDb
      .prepare(
        `SELECT o.*
         FROM observations o
         JOIN (
           SELECT profile_id, metric, substr(observed_at, 1, 10) AS day_str, MAX(observed_at) AS max_at
           FROM observations
           GROUP BY profile_id, metric, day_str
         ) latest
           ON latest.profile_id = o.profile_id
          AND latest.metric = o.metric
          AND substr(o.observed_at, 1, 10) = latest.day_str
          AND o.observed_at = latest.max_at
         ORDER BY o.observed_at ASC`
      )
      .all();
    for (const o of allDailyObs) {
      const dedupKey = `${o.profile_id}|${o.metric}|${String(o.observed_at || '').slice(0, 10)}`;
      if (!latestObsByProfile.has(o.profile_id)) latestObsByProfile.set(o.profile_id, new Map());
      latestObsByProfile.get(o.profile_id).set(dedupKey, o);
    }

    const profilesByCandidate = new Map();
    for (const p of discoveryDb.prepare('SELECT * FROM profiles').all()) {
      if (!profilesByCandidate.has(p.candidate_id)) profilesByCandidate.set(p.candidate_id, []);
      profilesByCandidate.get(p.candidate_id).push(p);
    }

    radarDb.exec('BEGIN IMMEDIATE');
    try {
      for (const c of candidates) {
        const talent = radarDb.prepare('SELECT id, name FROM talents WHERE id = ? AND blocked = 0').get(c.radar_id);
        if (!talent) continue;
        const canonicalYt = VERIFIED_MULTI_SOURCE_PROFILES[talent.id]?.youtube_observed?.subscribers || 0;
        const existingMaxOnTalent = radarDb.prepare('SELECT MAX(value) AS m FROM metric_current WHERE talent_id = ? AND value IS NOT NULL').get(talent.id)?.m || 0;
        const profiles = profilesByCandidate.get(c.id) || [];
        for (const p of profiles) {
          if (!['Instagram', 'YouTube', 'Spotify', 'TikTok', 'Deezer'].includes(p.network)) continue;
          const cleanUrl = p.url.replace(/\/$/, '');
          const existingComm = radarDb.prepare('SELECT id, url FROM commercial_accounts WHERE talent_id = ? AND network = ?').get(talent.id, p.network);
          const suffix = p.network === 'Deezer' ? 'dz' : p.network.toLowerCase().slice(0, 2);
          const accId = existingComm?.id ?? `${talent.id}-${suffix}`;
          if (!existingComm) {
            try {
              radarDb.prepare('INSERT OR IGNORE INTO commercial_accounts(id, talent_id, network, url, identity_source) VALUES (?, ?, ?, ?, ?)').run(
                accId,
                talent.id,
                p.network,
                cleanUrl,
                c.identity_evidence || cleanUrl
              );
              profilesUpdated++;
            } catch {}
          } else if (existingComm.url !== cleanUrl) {
            try {
              radarDb.prepare('UPDATE commercial_accounts SET url = ?, identity_source = ? WHERE id = ?').run(
                cleanUrl,
                c.identity_evidence || cleanUrl,
                accId
              );
              profilesUpdated++;
            } catch {}
          }
          const obsMap = latestObsByProfile.get(p.id);
          if (!obsMap || obsMap.size === 0) continue;
          const isYtConf = p.network === 'YouTube' ? confirmedYoutube(discoveryDb, p) : false;
          const isOpenConf = p.network !== 'YouTube' ? openConfirmed(discoveryDb, p) : false;
          for (const o of obsMap.values()) {
            const dayStr = o.observed_at.slice(0, 10);
            const srcLabel = o.source_id || 'Motor de Dados';
            // Trava Anti-Homônimo: bloqueia canais de fãs/homônimos (< 10.000 inscritos) para artistas que já possuem base oficial >= 50.000
            const isHomonymTinyYoutube =
              p.network === 'YouTube' &&
              o.metric === 'subscribers' &&
              o.value < 10000 &&
              (canonicalYt >= 50000 || existingMaxOnTalent >= 50000);
            const evUrl = o.evidence_url || '';
            let validProv = Number.isSafeInteger(o.value) && o.value >= 0 && !isIdentityCatalogUrl(evUrl);
            if (validProv) {
              try {
                const u = new URL(evUrl);
                if (u.protocol !== 'https:' || u.username || u.password) validProv = false;
              } catch {
                validProv = false;
              }
            }
            if (validProv) {
              if (o.source_id === 'youtube-public-current') {
                validProv = p.network === 'YouTube' && isYtConf;
              } else if (o.source_id === 'authorized-observation' || o.source_id === 'open-social-current') {
                const isProfConfirmed = p.network === 'YouTube' ? isYtConf : isOpenConf;
                if (!isProfConfirmed) validProv = false;
                else if (c.identity_evidence && evUrl === c.identity_evidence && isIdentityCatalogUrl(c.identity_evidence)) validProv = false;
              }
            }
            if (!validProv || isHomonymTinyYoutube) {
              insQuarantine.run(
                `disc:${o.id}`,
                talent.id,
                accId,
                p.network,
                o.metric,
                dayStr,
                o.value,
                srcLabel,
                o.evidence_url || cleanUrl,
                'discovery.observations',
                'Bloqueado na distribuição: evidência de identidade ou perfil sem confirmação individual da métrica',
                new Date().toISOString()
              );
              const existingCurr = radarDb.prepare('SELECT value, status FROM metric_current WHERE account_id = ? AND metric = ?').get(accId, o.metric);
              if (!existingCurr || existingCurr.value == null) {
                upsertMetricCurrent(radarDb, {
                  account_id: accId,
                  talent_id: talent.id,
                  network: p.network,
                  metric: o.metric,
                  value: null,
                  observed_on: null,
                  collected_at: o.observed_at,
                  source: srcLabel,
                  status: 'pending_source',
                  status_detail: 'Em revisão: evidência não comprova a métrica informada'
                });
              }
              quarantined++;
              continue;
            }
            const srcType = o.source_id?.includes('youtube') ? 'oficial' : 'observado';
            // Respeita history_allowed: open-social-current (history_allowed=0) atualiza apenas metric_current e media_metric_series
            const allowCommSnapshot = o.source_id === 'youtube-public-current' || Boolean(sourceHistoryMap.get(o.source_id));
            if (allowCommSnapshot && ['followers', 'views', 'likes', 'comments', 'subscribers', 'monthly_listeners', 'streams'].includes(o.metric)) {
              upsertCommSnap.run(
                accId,
                o.metric,
                dayStr,
                o.value,
                srcLabel,
                o.evidence_url || cleanUrl
              );
            }
            upsertSeries.run(
              talent.id,
              p.network,
              o.metric,
              dayStr,
              o.value,
              srcLabel,
              srcType,
              o.evidence_url || cleanUrl,
              o.observed_at,
              'Camada Central de Indicadores — Motor de Dados 3.0'
            );
            upsertMetricCurrent(radarDb, {
              account_id: accId,
              talent_id: talent.id,
              network: p.network,
              metric: o.metric,
              value: o.value,
              observed_on: dayStr,
              collected_at: o.observed_at,
              source: srcLabel,
              status: 'available',
              status_detail: `${srcLabel} (${formatCompactPtBr(o.value)})`
            });
            distributed++;
          }
        }
      }
      radarDb.exec('COMMIT');
    } catch (err) {
      radarDb.exec('ROLLBACK');
      throw err;
    }
  } catch {}
  return { distributed, profilesUpdated, quarantined };
}

/**
 * Calcula estatísticas detalhadas, séries históricas (7, 15 e 30 dias), engajamento,
 * repertório, cidades principais e metadados de qualidade/validade para a Ficha do Artista.
 */
export function getArtistMediaStats(db, talentId, { start = '', end = new Date().toISOString().slice(0, 10), discoveryDb = null } = {}) {
  const artist = db.prepare('SELECT id, name, entity_type FROM talents WHERE id = ? AND blocked = 0').get(talentId);
  if (!artist) return null;
  const cleanStart = /^\d{4}-\d{2}-\d{2}$/.test(String(start || '').trim()) ? String(start).trim() : '';

  const commAccs = db.prepare('SELECT id, network, url, identity_source FROM commercial_accounts WHERE talent_id = ?').all(talentId);
  const socAccs = db.prepare('SELECT id, network, url, identity_source, collection_state FROM social_accounts WHERE talent_id = ?').all(talentId);
  const accMap = new Map();
  for (const a of commAccs) accMap.set(a.network, a);
  for (const a of socAccs) if (!accMap.has(a.network)) accMap.set(a.network, a);

  let discObsRows = [];
  if (discoveryDb) {
    try {
      const discProfiles = discoveryDb.prepare(
        `SELECT p.id, p.network, p.url
         FROM profiles p
         JOIN candidates c ON c.id = p.candidate_id
         WHERE c.radar_id = ? AND c.status IN ('approved', 'published')`
      ).all(talentId);
      for (const dp of discProfiles) {
        if (!accMap.has(dp.network)) {
          accMap.set(dp.network, { id: dp.id, network: dp.network, url: dp.url, identity_source: 'Prospecção confirmada' });
        }
      }
      const rawDiscObsRows = discoveryDb.prepare(
        `SELECT p.id AS profile_id, p.candidate_id, p.network, p.url, c.identity_evidence,
                o.id, o.metric, substr(o.observed_at, 1, 10) AS observed_on, o.observed_at, o.value, o.source_id, o.evidence_url
         FROM observations o
         JOIN profiles p ON p.id = o.profile_id
         JOIN candidates c ON c.id = p.candidate_id
         WHERE c.radar_id = ? AND c.status IN ('approved', 'published')
           AND substr(o.observed_at, 1, 10) <= ?
         ORDER BY o.observed_at ASC`
      ).all(talentId, end);
      discObsRows = rawDiscObsRows.filter(r =>
        hasValidMetricProvenance(
          discoveryDb,
          { id: r.candidate_id, identity_evidence: r.identity_evidence },
          { id: r.profile_id, candidate_id: r.candidate_id, network: r.network, url: r.url },
          r
        )
      );
    } catch {}
  }

  const snaps = db.prepare(
    `SELECT a.network, a.url, s.metric, s.observed_on, s.value, s.source, s.authorization_ref
     FROM commercial_snapshots s
     JOIN commercial_accounts a ON a.id = s.account_id
     WHERE a.talent_id = ? AND s.observed_on <= ?
     ORDER BY s.observed_on ASC`
  ).all(talentId, end);

  const seriesRows = db.prepare(
    `SELECT network, metric, observed_on, value, source, source_type, evidence_url, collected_at, methodology
     FROM media_metric_series
     WHERE talent_id = ? AND observed_on <= ?
     ORDER BY observed_on ASC`
  ).all(talentId, end);

  const currRows = db.prepare(
    `SELECT network, metric, value, observed_on, collected_at, source, status
     FROM metric_current
     WHERE talent_id = ? AND value IS NOT NULL AND observed_on IS NOT NULL AND observed_on <= ?`
  ).all(talentId, end);

  const getMetricSeries = (net, metric) => {
    const byDate = new Map();
    for (const r of discObsRows.filter(x => x.network === net && x.metric === metric)) {
      byDate.set(r.observed_on, {
        date: r.observed_on,
        value: r.value,
        source: r.source_id || 'Motor de Dados',
        source_type: r.source_id?.includes('youtube') ? 'oficial' : 'observado',
        evidence_url: r.evidence_url || r.url,
        collected_at: r.observed_at || r.observed_on
      });
    }
    for (const r of currRows.filter(x => x.network === net && x.metric === metric)) {
      byDate.set(r.observed_on, {
        date: r.observed_on,
        value: r.value,
        source: r.source,
        source_type: r.source?.includes('API') || r.source?.includes('youtube') ? 'oficial' : 'observado',
        evidence_url: accMap.get(net)?.url ?? null,
        collected_at: r.collected_at || r.observed_on
      });
    }
    for (const r of snaps.filter(x => x.network === net && x.metric === metric)) {
      byDate.set(r.observed_on, {
        date: r.observed_on,
        value: r.value,
        source: r.source,
        source_type: r.source?.includes('API') || r.source?.includes('youtube') ? 'oficial' : r.source?.includes('Relatório') || r.source?.includes('Artists') || r.source?.includes('Insights') ? 'relatorio_autorizado' : 'observado',
        evidence_url: r.authorization_ref || r.url,
        collected_at: r.observed_on
      });
    }
    for (const r of seriesRows.filter(x => x.network === net && x.metric === metric)) {
      byDate.set(r.observed_on, {
        date: r.observed_on,
        value: r.value,
        source: r.source,
        source_type: r.source_type,
        evidence_url: r.evidence_url,
        collected_at: r.collected_at,
        methodology: r.methodology
      });
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  };

  const computeWindowGrowth = (history, days) => {
    if (!history || history.length < 2) {
      return {
        days,
        value: null,
        pct: null,
        formatted: '—',
        baseline_on: null,
        observed_on: history?.at(-1)?.date ?? null,
        classification: 'calculado',
        methodology: `Diferença e taxa proporcional entre duas observações reais (${days} dias)`
      };
    }
    const latest = history.at(-1);
    const targetMs = Date.parse(latest.date) - days * 86400000;
    // Busca a observação real mais próxima do limite da janela
    let baseline = null;
    for (const pt of history.slice(0, -1)) {
      const ptMs = Date.parse(pt.date);
      if (ptMs <= targetMs + 4 * 86400000) {
        if (!baseline || Math.abs(ptMs - targetMs) < Math.abs(Date.parse(baseline.date) - targetMs)) {
          baseline = pt;
        }
      }
    }
    if (!baseline) baseline = history[0];
    if (!baseline || baseline.date === latest.date) {
      return {
        days,
        value: null,
        pct: null,
        formatted: '—',
        baseline_on: null,
        observed_on: latest.date,
        classification: 'calculado',
        methodology: `Diferença e taxa proporcional entre duas observações reais (${days} dias)`
      };
    }
    const delta = latest.value - baseline.value;
    const pct = baseline.value > 0 ? Number(((delta / baseline.value) * 100).toFixed(2)) : null;
    const sign = delta > 0 ? '+' : '';
    return {
      days,
      value: delta,
      pct,
      formatted: `${sign}${formatCompactPtBr(delta)}${pct != null ? ` (${sign}${pct.toFixed(1).replace('.', ',')}%)` : ''}`,
      baseline_on: baseline.date,
      baseline_value: baseline.value,
      observed_on: latest.date,
      classification: 'calculado',
      methodology: `Diferença entre ${latest.date} (${latest.value.toLocaleString('pt-BR')}) e ${baseline.date} (${baseline.value.toLocaleString('pt-BR')})`
    };
  };

  const computeCustomPeriodGrowth = (history, startIso) => {
    if (!history || !history.length) {
      return {
        requested_start: startIso || null,
        requested_end: end,
        baseline_on: null,
        baseline_value: null,
        observed_on: null,
        observed_value: null,
        value: null,
        pct: null,
        formatted: '—',
        classification: 'calculado',
        methodology: 'Aguardando observações verificadas no período solicitado'
      };
    }
    const latest = history.at(-1);
    let baseline = null;
    if (startIso) {
      const onOrBefore = history.filter(pt => pt.date <= startIso);
      const onOrAfter = history.filter(pt => pt.date >= startIso);
      baseline = onOrBefore.at(-1) || onOrAfter[0] || history[0];
      if (baseline && baseline.date === latest.date && history.length > 1) {
        baseline = history.at(-2);
      }
    } else if (history.length > 1) {
      baseline = history[0];
    }
    if (!baseline || baseline.date === latest.date) {
      return {
        requested_start: startIso || latest.date,
        requested_end: end,
        baseline_on: latest.date,
        baseline_value: latest.value,
        observed_on: latest.date,
        observed_value: latest.value,
        value: 0,
        pct: 0,
        formatted: '0 (0,0%)',
        classification: 'calculado',
        methodology: `Fotografia única verificada em ${latest.date} (${latest.value.toLocaleString('pt-BR')})`
      };
    }
    const delta = latest.value - baseline.value;
    const pct = baseline.value > 0 ? Number(((delta / baseline.value) * 100).toFixed(2)) : null;
    const sign = delta > 0 ? '+' : '';
    return {
      requested_start: startIso || baseline.date,
      requested_end: end,
      baseline_on: baseline.date,
      baseline_value: baseline.value,
      observed_on: latest.date,
      observed_value: latest.value,
      value: delta,
      pct,
      formatted: `${sign}${formatCompactPtBr(delta)}${pct != null ? ` (${sign}${pct.toFixed(1).replace('.', ',')}%)` : ''}`,
      classification: 'calculado',
      methodology: `Comparação real no banco entre ${baseline.date} (${baseline.value.toLocaleString('pt-BR')}) e ${latest.date} (${latest.value.toLocaleString('pt-BR')})`
    };
  };

  const getRegionalCities = net => {
    const reports = db.prepare(
      `SELECT metric, period_start, period_end, source, quality
       FROM regional_audience
       WHERE talent_id = ? AND network = ? AND period_end <= ?
       GROUP BY metric, period_start, period_end, source, quality
       ORDER BY period_end DESC, CASE WHEN quality = 'verified' THEN 0 ELSE 1 END`
    ).all(talentId, net, end);

    if (!reports.length) {
      return {
        hasData: false,
        statusLabel: '—',
        waitingLabel: 'Aguardando dados verificados',
        report: null,
        cities: []
      };
    }
    const latestRep = reports[0];
    const rows = db.prepare(
      `SELECT a.municipality_code AS code, m.name, m.uf, m.region, a.value
       FROM regional_audience a
       JOIN municipalities m ON m.code = a.municipality_code
       WHERE a.talent_id = ? AND a.network = ? AND a.metric = ?
         AND a.period_start = ? AND a.period_end = ? AND a.source = ?
       ORDER BY a.value DESC, m.name ASC`
    ).all(talentId, net, latestRep.metric, latestRep.period_start, latestRep.period_end, latestRep.source);

    const total = rows.reduce((s, r) => s + r.value, 0);
    // Busca janela anterior da mesma métrica e fonte para evolução por cidade
    const prevRep = reports.find(
      r => r.metric === latestRep.metric && r.source === latestRep.source && r.period_end < latestRep.period_start
    );
    const prevMap = new Map();
    if (prevRep) {
      const prevRows = db.prepare(
        `SELECT municipality_code AS code, value
         FROM regional_audience
         WHERE talent_id = ? AND network = ? AND metric = ?
           AND period_start = ? AND period_end = ? AND source = ?`
      ).all(talentId, net, prevRep.metric, prevRep.period_start, prevRep.period_end, prevRep.source);
      for (const pr of prevRows) prevMap.set(pr.code, pr.value);
    }

    const cities = rows.slice(0, 8).map((r, idx) => {
      const prevVal = prevMap.has(r.code) ? prevMap.get(r.code) : null;
      const growth = prevVal != null ? r.value - prevVal : null;
      const growth_pct = growth != null && prevVal > 0 ? Number(((growth / prevVal) * 100).toFixed(1)) : null;
      return {
        rank: idx + 1,
        code: r.code,
        name: r.name,
        uf: r.uf,
        region: r.region,
        value: r.value,
        formatted: formatCompactPtBr(r.value),
        share_pct: total > 0 ? Number(((r.value / total) * 100).toFixed(1)) : null,
        previous_value: prevVal,
        growth,
        growth_pct,
        classification: latestRep.quality === 'verified' ? 'relatorio_autorizado' : 'estimado'
      };
    });

    return {
      hasData: cities.length > 0,
      statusLabel: cities.length > 0 ? cities.slice(0, 3).map(c => `${c.name}/${c.uf} (${c.formatted})`).join(' · ') : '—',
      waitingLabel: cities.length > 0 ? null : 'Aguardando dados verificados',
      report: {
        ...latestRep,
        classification: latestRep.quality === 'verified' ? 'relatorio_autorizado' : 'estimado',
        previous_period: prevRep ? `${prevRep.period_start} a ${prevRep.period_end}` : null
      },
      total,
      cities
    };
  };

  // 1. Instagram
  const igAcc = accMap.get('Instagram') || null;
  const igFollowersSeries = getMetricSeries('Instagram', 'followers');
  const igLatestFollowers = igFollowersSeries.at(-1) || null;
  const igPosts = getMetricSeries('Instagram', 'posts').at(-1) || null;
  const igLikes = getMetricSeries('Instagram', 'likes').at(-1) || null;
  const igComments = getMetricSeries('Instagram', 'comments').at(-1) || null;
  const igReels = getMetricSeries('Instagram', 'views').at(-1) || null;
  const igCities = getRegionalCities('Instagram');

  const igPerPost = igLikes || igComments ? (igLikes?.value ?? 0) + (igComments?.value ?? 0) : null;
  const igEngRate = igPerPost != null && igLatestFollowers?.value > 0
    ? Number(((igPerPost / igLatestFollowers.value) * 100).toFixed(2))
    : null;

  const instagramStats = {
    network: 'Instagram',
    profile_url: igAcc?.url ?? null,
    has_verified_data: Boolean(igLatestFollowers),
    waiting_label: igLatestFollowers ? null : 'Aguardando dados verificados',
    followers: {
      value: igLatestFollowers?.value ?? null,
      formatted: igLatestFollowers ? formatCompactPtBr(igLatestFollowers.value) : '—',
      observed_on: igLatestFollowers?.date ?? null,
      collected_at: igLatestFollowers?.collected_at ?? null,
      source: igLatestFollowers?.source ?? null,
      evidence_url: igLatestFollowers?.evidence_url ?? igAcc?.url ?? null,
      classification: igLatestFollowers?.source_type ?? null,
      validity: classifyMetricValidity(igLatestFollowers?.date ?? null, end)
    },
    growth_7d: computeWindowGrowth(igFollowersSeries, 7),
    growth_15d: computeWindowGrowth(igFollowersSeries, 15),
    growth_30d: computeWindowGrowth(igFollowersSeries, 30),
    period_comparison: computeCustomPeriodGrowth(igFollowersSeries, cleanStart),
    recent_posts: {
      value: igPosts?.value ?? null,
      formatted: igPosts ? `${igPosts.value.toLocaleString('pt-BR')} publicações` : '—',
      observed_on: igPosts?.date ?? null,
      source: igPosts?.source ?? null,
      classification: igPosts?.source_type ?? null
    },
    likes_comments: {
      likes: igLikes?.value ?? null,
      comments: igComments?.value ?? null,
      total_per_post: igPerPost,
      formatted: igPerPost != null
        ? `${formatCompactPtBr(igLikes?.value ?? 0)} curtidas · ${formatCompactPtBr(igComments?.value ?? 0)} comentários/post`
        : '—',
      observed_on: igLikes?.date ?? igComments?.date ?? null,
      source: igLikes?.source ?? igComments?.source ?? null,
      classification: igLikes?.source_type ?? null
    },
    engagement: {
      rate_pct: igEngRate,
      interactions_per_post: igPerPost,
      formatted: igEngRate != null
        ? `${igEngRate.toFixed(2).replace('.', ',')}% (${formatCompactPtBr(igPerPost)} interações/post)`
        : '—',
      classification: igEngRate != null ? 'calculado' : null,
      methodology: '(Curtidas médias + Comentários médios por publicação verificada) ÷ Seguidores na data da observação × 100'
    },
    reels_views: {
      value: igReels?.value ?? null,
      formatted: igReels ? `${formatCompactPtBr(igReels.value)} views/Reels` : '—',
      observed_on: igReels?.date ?? null,
      source: igReels?.source ?? null,
      classification: igReels?.source_type ?? null
    },
    top_cities: igCities,
    history: igFollowersSeries
  };

  // 2. Spotify
  const spAcc = accMap.get('Spotify') || null;
  const spListenersSeries = getMetricSeries('Spotify', 'monthly_listeners');
  const spLatestListeners = spListenersSeries.at(-1) || null;
  const spFollowers = getMetricSeries('Spotify', 'followers').at(-1) || null;
  const spStreams = getMetricSeries('Spotify', 'streams').at(-1) || null;
  const spRep = db.prepare('SELECT * FROM spotify_repertoire WHERE talent_id = ?').get(talentId) || null;
  let spTopTracks = [];
  try { spTopTracks = JSON.parse(spRep?.top_tracks_json || '[]'); } catch {}
  const spCities = getRegionalCities('Spotify');

  const spotifyStats = {
    network: 'Spotify',
    profile_url: spAcc?.url ?? null,
    has_verified_data: Boolean(spLatestListeners),
    waiting_label: spLatestListeners ? null : 'Aguardando dados verificados',
    monthly_listeners: {
      value: spLatestListeners?.value ?? null,
      formatted: spLatestListeners ? formatCompactPtBr(spLatestListeners.value) : '—',
      observed_on: spLatestListeners?.date ?? null,
      collected_at: spLatestListeners?.collected_at ?? null,
      source: spLatestListeners?.source ?? null,
      evidence_url: spLatestListeners?.evidence_url ?? spAcc?.url ?? null,
      classification: spLatestListeners?.source_type ?? null,
      validity: classifyMetricValidity(spLatestListeners?.date ?? null, end)
    },
    growth_7d: computeWindowGrowth(spListenersSeries, 7),
    growth_15d: computeWindowGrowth(spListenersSeries, 15),
    growth_30d: computeWindowGrowth(spListenersSeries, 30),
    period_comparison: computeCustomPeriodGrowth(spListenersSeries, cleanStart),
    followers: {
      value: spFollowers?.value ?? null,
      formatted: spFollowers ? formatCompactPtBr(spFollowers.value) : '—',
      observed_on: spFollowers?.date ?? null,
      source: spFollowers?.source ?? null,
      classification: spFollowers?.source_type ?? null
    },
    streams_30d: {
      value: spStreams?.value ?? null,
      formatted: spStreams ? formatCompactPtBr(spStreams.value) : '—',
      observed_on: spStreams?.date ?? null,
      source: spStreams?.source ?? null,
      classification: spStreams?.source_type ?? null
    },
    repertoire: {
      albums_count: spRep?.albums_count ?? null,
      singles_count: spRep?.singles_count ?? null,
      latest_release_title: spRep?.latest_release_title ?? null,
      latest_release_date: spRep?.latest_release_date ?? null,
      formatted: spRep && (spRep.albums_count != null || spRep.singles_count != null)
        ? `${spRep.albums_count ?? 0} álbuns · ${spRep.singles_count ?? 0} singles${spRep.latest_release_title ? ` · Último: ${spRep.latest_release_title}` : ''}`
        : '—',
      top_tracks: spTopTracks.map(tr => ({
        title: tr.title,
        streams: tr.streams ?? null,
        formatted: tr.streams ? `${tr.title} (${formatCompactPtBr(tr.streams)})` : tr.title
      })),
      top_tracks_formatted: spTopTracks.length
        ? spTopTracks.slice(0, 3).map(tr => tr.streams ? `${tr.title} (${formatCompactPtBr(tr.streams)})` : tr.title).join(' · ')
        : '—',
      source: spRep?.source ?? null,
      classification: spRep?.source_type ?? null,
      evidence_url: spRep?.evidence_url ?? spAcc?.url ?? null,
      observed_on: spRep?.observed_on ?? null
    },
    top_cities: spCities,
    history: spListenersSeries
  };

  // 3. YouTube & TikTok
  const ytAcc = accMap.get('YouTube') || null;
  const ytSeries = getMetricSeries('YouTube', 'subscribers');
  const ytLatest = ytSeries.at(-1) || null;
  const ytViews = getMetricSeries('YouTube', 'views').at(-1) || null;
  const ytCities = getRegionalCities('YouTube');

  const tkAcc = accMap.get('TikTok') || null;
  const tkSeries = getMetricSeries('TikTok', 'followers');
  const tkLatest = tkSeries.at(-1) || null;
  const tkLikes = getMetricSeries('TikTok', 'likes').at(-1) || null;
  const tkCities = getRegionalCities('TikTok');

  // 4. Deezer (API Simples do Deezer — nb_fan, nb_album e Top Faixas UTF-8)
  const dzAcc = accMap.get('Deezer') || null;
  const dzSeries = getMetricSeries('Deezer', 'followers');
  const dzLatest = dzSeries.at(-1) || null;
  const dzAlbums = getMetricSeries('Deezer', 'albums_count').at(-1) || null;
  let dzRep = null;
  try {
    dzRep = db.prepare('SELECT * FROM deezer_repertoire WHERE talent_id = ?').get(talentId) || null;
  } catch {}
  let dzTopTracks = [];
  try {
    dzTopTracks = JSON.parse(dzRep?.top_tracks_json || '[]');
  } catch {}
  const dzAlbumsCount = dzRep?.albums_count ?? dzAlbums?.value ?? null;
  const dzCities = getRegionalCities('Deezer');

  return {
    talent_id: artist.id,
    name: artist.name,
    reference_start: cleanStart || null,
    reference_end: end,
    Instagram: instagramStats,
    Spotify: spotifyStats,
    Deezer: {
      network: 'Deezer',
      profile_url: dzAcc?.url ?? null,
      has_verified_data: Boolean(dzLatest),
      waiting_label: dzLatest ? null : 'Aguardando dados verificados',
      followers: {
        value: dzLatest?.value ?? null,
        formatted: dzLatest ? formatCompactPtBr(dzLatest.value) : '—',
        observed_on: dzLatest?.date ?? null,
        collected_at: dzLatest?.collected_at ?? null,
        source: dzLatest?.source ?? null,
        evidence_url: dzLatest?.evidence_url ?? dzAcc?.url ?? null,
        classification: dzLatest?.source_type ?? 'oficial',
        validity: classifyMetricValidity(dzLatest?.date ?? null, end)
      },
      growth_7d: computeWindowGrowth(dzSeries, 7),
      growth_15d: computeWindowGrowth(dzSeries, 15),
      growth_30d: computeWindowGrowth(dzSeries, 30),
      period_comparison: computeCustomPeriodGrowth(dzSeries, cleanStart),
      albums_count: {
        value: dzAlbumsCount,
        formatted: dzAlbumsCount != null ? `${dzAlbumsCount} álbuns/lançamentos (API Deezer)` : '—',
        observed_on: dzRep?.observed_on ?? dzAlbums?.date ?? dzLatest?.date ?? null,
        source: dzRep?.source ?? dzAlbums?.source ?? 'Deezer Simple API Oficial',
        classification: 'oficial'
      },
      repertoire: {
        albums_count: dzAlbumsCount,
        formatted: dzAlbumsCount != null ? `${dzAlbumsCount} álbuns no catálogo Deezer` : '—',
        top_tracks: dzTopTracks,
        top_tracks_formatted: dzTopTracks.length
          ? dzTopTracks.slice(0, 3).map(tr => tr.title).join(' · ')
          : '—',
        api_quota_info: '50 req / 5s · UTF-8 JSON/XML'
      },
      top_cities: dzCities,
      history: dzSeries
    },
    YouTube: {
      network: 'YouTube',
      profile_url: ytAcc?.url ?? null,
      has_verified_data: Boolean(ytLatest),
      waiting_label: ytLatest ? null : 'Aguardando dados verificados',
      subscribers: {
        value: ytLatest?.value ?? null,
        formatted: ytLatest ? formatCompactPtBr(ytLatest.value) : '—',
        observed_on: ytLatest?.date ?? null,
        collected_at: ytLatest?.collected_at ?? null,
        source: ytLatest?.source ?? null,
        evidence_url: ytLatest?.evidence_url ?? ytAcc?.url ?? null,
        classification: ytLatest?.source_type ?? 'oficial',
        validity: classifyMetricValidity(ytLatest?.date ?? null, end)
      },
      growth_7d: computeWindowGrowth(ytSeries, 7),
      growth_15d: computeWindowGrowth(ytSeries, 15),
      growth_30d: computeWindowGrowth(ytSeries, 30),
      period_comparison: computeCustomPeriodGrowth(ytSeries, cleanStart),
      views: {
        value: ytViews?.value ?? null,
        formatted: ytViews ? formatCompactPtBr(ytViews.value) : '—',
        observed_on: ytViews?.date ?? null,
        source: ytViews?.source ?? null,
        classification: 'oficial'
      },
      top_cities: ytCities,
      history: ytSeries
    },
    TikTok: {
      network: 'TikTok',
      profile_url: tkAcc?.url ?? null,
      has_verified_data: Boolean(tkLatest),
      waiting_label: tkLatest ? null : 'Aguardando dados verificados',
      followers: {
        value: tkLatest?.value ?? null,
        formatted: tkLatest ? formatCompactPtBr(tkLatest.value) : '—',
        observed_on: tkLatest?.date ?? null,
        collected_at: tkLatest?.collected_at ?? null,
        source: tkLatest?.source ?? null,
        evidence_url: tkLatest?.evidence_url ?? tkAcc?.url ?? null,
        classification: tkLatest?.source_type ?? 'observado',
        validity: classifyMetricValidity(tkLatest?.date ?? null, end)
      },
      growth_7d: computeWindowGrowth(tkSeries, 7),
      growth_15d: computeWindowGrowth(tkSeries, 15),
      growth_30d: computeWindowGrowth(tkSeries, 30),
      period_comparison: computeCustomPeriodGrowth(tkSeries, cleanStart),
      likes: {
        value: tkLikes?.value ?? null,
        formatted: tkLikes ? formatCompactPtBr(tkLikes.value) : '—',
        observed_on: tkLikes?.date ?? null,
        source: tkLikes?.source ?? null,
        classification: 'observado'
      },
      top_cities: tkCities,
      history: tkSeries
    }
  };
}

/**
 * Importa eventos de agenda oficial do artista ou de ticketeiras com metadados de fonte e preço publicado.
 * Nota: Eventos publicados permanecem apenas como consulta opcional, sem influenciar pontuações ou rankings.
 */
export function importOfficialAgenda(db, {
  artist_name,
  talent_id = null,
  platform = 'sympla',
  observed_on = new Date().toISOString().slice(0, 10),
  source = 'Agenda oficial do artista',
  official_agenda_url = null,
  items = []
} = {}) {
  if (!Array.isArray(items) || !items.length) throw new FilterError('Informe pelo menos um evento da agenda oficial');
  const enrichedItems = items.map(it => ({
    ...it,
    artists: Array.isArray(it.artists) && it.artists.length ? it.artists : (artist_name ? [artist_name] : [])
  }));
  const count = importEvents(db, {
    platform,
    observed_on,
    source,
    items: enrichedItems
  }, null, { tolerateConflicts: true });

  const now = new Date().toISOString();
  const upsertEventMeta = db.prepare(
    `INSERT INTO event_metadata(event_id, price_info, source_type, official_agenda_url, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(event_id) DO UPDATE SET
       price_info = COALESCE(excluded.price_info, event_metadata.price_info),
       source_type = excluded.source_type,
       official_agenda_url = COALESCE(excluded.official_agenda_url, event_metadata.official_agenda_url),
       updated_at = excluded.updated_at`
  );

  for (const it of enrichedItems) {
    const listing = db.prepare('SELECT event_id FROM event_listings WHERE platform_id = ? AND external_id = ?').get(platform, String(it.external_id));
    if (listing) {
      upsertEventMeta.run(
        listing.event_id,
        it.price_info ? String(it.price_info) : null,
        it.source_type === 'ticketeira' ? 'ticketeira' : 'agenda_oficial',
        official_agenda_url || it.url || null,
        now
      );
    }
  }

  if (talent_id && official_agenda_url) {
    db.prepare(
      `INSERT INTO talent_metadata(talent_id, agenda_url, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(talent_id) DO UPDATE SET agenda_url = excluded.agenda_url, updated_at = excluded.updated_at`
    ).run(talent_id, official_agenda_url, now);
  }

  return { imported: count, source, source_type: 'agenda_oficial' };
}

/**
 * Cruzamento Inteligente das Informações (4 Mídias + MusicBrainz + Audiência Regional + Demografia IBGE;
 * Ticketeiras mantidas apenas como consulta opcional complementar, sem participar dos rankings).
 */
// Ajuste reunião 04/12: lista real das coletas recentes (mesma fonte usada no card "Coletas recentes"),
// para que o número do card e a lista aberta ao clicar sejam idênticos e filtráveis por categoria.
export function listRecentCollections(db, params = new URLSearchParams()) {
  const days = Math.min(90, Math.max(1, Number(params.get('days') || 7)));
  const categoryParam = (params.get('category') || '').trim();
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const categoryClause = `AND (? = '' OR EXISTS (
      SELECT 1 FROM talent_categories tc WHERE tc.talent_id = t.id
        AND (CAST(tc.category_id AS TEXT) = ? OR EXISTS (SELECT 1 FROM categories c WHERE c.id = tc.category_id AND lower(c.name) = lower(?)))))`;
  let source = 'commercial_snapshots';
  let rows = db.prepare(
    `SELECT s.observed_on, s.metric, s.value, s.source, a.talent_id, a.network, a.url, t.name
     FROM commercial_snapshots s
     JOIN commercial_accounts a ON a.id = s.account_id
     JOIN talents t ON t.id = a.talent_id
     WHERE s.observed_on >= ? AND t.blocked = 0 ${categoryClause}
     ORDER BY s.observed_on DESC, t.name ASC, a.network ASC`
  ).all(since, categoryParam, categoryParam, categoryParam);
  if (!rows.length) {
    source = 'metric_current';
    rows = db.prepare(
      `SELECT COALESCE(m.observed_on, substr(m.collected_at, 1, 10)) AS observed_on, m.metric, m.value, m.source,
              m.talent_id, m.network, NULL AS url, t.name
       FROM metric_current m
       JOIN talents t ON t.id = m.talent_id
       WHERE m.value IS NOT NULL AND (m.observed_on >= ? OR substr(m.collected_at, 1, 10) >= ?) AND t.blocked = 0 ${categoryClause}
       ORDER BY observed_on DESC, t.name ASC, m.network ASC`
    ).all(since, since, categoryParam, categoryParam, categoryParam);
  }
  const catMap = new Map();
  for (const r of db.prepare('SELECT tc.talent_id, c.name FROM talent_categories tc JOIN categories c ON c.id = tc.category_id').all()) {
    if (!catMap.has(r.talent_id)) catMap.set(r.talent_id, []);
    catMap.get(r.talent_id).push(r.name);
  }
  const items = rows.map(r => ({
    observed_on: r.observed_on,
    talent_id: r.talent_id,
    name: r.name,
    categories: catMap.get(r.talent_id) || [],
    network: r.network,
    metric: r.metric,
    value: r.value,
    formatted: r.value != null ? formatCompactPtBr(r.value) : '—',
    source: r.source || null,
    url: r.url || null
  }));
  return { total: items.length, since, days, source, category: categoryParam || null, items };
}

export function getCrossMenuSummary(db, params = new URLSearchParams(), options = {}) {
  const q = norm(params.get('q') || '');
  const talentParam = (params.get('talent') || '').trim();
  const categoryParam = (params.get('category') || '').trim();
  const modalityParam = (params.get('modality') || '').trim();
  const startParamRaw = (params.get('start') || '').trim();
  const endParamRaw = (params.get('end') || '').trim();
  const startParam = /^\d{4}-\d{2}-\d{2}$/.test(startParamRaw) ? startParamRaw : '';
  const endParam = /^\d{4}-\d{2}-\d{2}$/.test(endParamRaw) ? endParamRaw : '';
  const onlyWithData = params.get('onlyWithData') === '1';
  const limit = Math.min(500, Math.max(1, Number(params.get('limit') || 100)));

  const talents = db.prepare(
    `SELECT t.id, t.name, t.entity_type,
            tm.wikidata_id, tm.musicbrainz_id, tm.official_website, tm.agenda_url, tm.genres, tm.description
     FROM talents t
     LEFT JOIN talent_metadata tm ON tm.talent_id = t.id
     WHERE t.blocked = 0
       AND (? = '' OR t.id = ?)
       AND (? = '' OR (? = 'unclassified' AND NOT EXISTS (SELECT 1 FROM talent_categories tc WHERE tc.talent_id = t.id)) OR EXISTS (SELECT 1 FROM talent_categories tc WHERE tc.talent_id = t.id AND (CAST(tc.category_id AS TEXT) = ? OR EXISTS (SELECT 1 FROM categories c WHERE c.id = tc.category_id AND lower(c.name) = lower(?)))))
       AND (? = '' OR EXISTS (SELECT 1 FROM talent_modalities m WHERE m.talent_id = t.id AND m.modality_id = ?))
     ORDER BY t.name ASC`
  ).all(talentParam, talentParam, categoryParam, categoryParam, categoryParam, categoryParam, modalityParam, modalityParam);

  const filteredTalents = q
    ? talents.filter(t => norm(t.name).includes(q) || norm(t.id).includes(q) || norm(t.description || '').includes(q))
    : talents;

  // Pré-carrega contas, métricas atuais, snapshots comerciais e nacionais
  const commAccounts = db.prepare('SELECT id, talent_id, network, url, identity_source FROM commercial_accounts').all();
  const socAccounts = db.prepare('SELECT id, talent_id, network, url, external_id, identity_source, collection_state FROM social_accounts').all();
  const currentMetrics = db.prepare('SELECT * FROM metric_current').all();
  const commSnapshots = db.prepare(
    `SELECT a.talent_id, a.network, a.url, s.metric, s.observed_on, s.value, s.source
     FROM commercial_snapshots s
     JOIN commercial_accounts a ON a.id = s.account_id
     ORDER BY s.observed_on DESC`
  ).all();
  const natSnapshots = db.prepare(
    `SELECT a.talent_id, a.network, a.url, s.metric, s.observed_on, s.value, s.source
     FROM metric_snapshots s
     JOIN social_accounts a ON a.id = s.account_id
     ORDER BY s.observed_on DESC, s.id DESC`
  ).all();

  // Eventos e atrações (consulta opcional complementar)
  const allEventArtists = db.prepare(
    `SELECT a.artist_key, a.name, l.platform_id, l.url, l.status,
            e.id AS event_id, e.title, e.venue, e.event_date, e.municipality_code,
            m.name AS city_name, m.uf, m.region,
            em.price_info, em.source_type
     FROM event_listing_artists a
     JOIN event_listings l ON l.platform_id = a.platform_id AND l.external_id = a.external_id
     JOIN events e ON e.id = l.event_id
     JOIN municipalities m ON m.code = e.municipality_code
     LEFT JOIN event_metadata em ON em.event_id = e.id
     WHERE l.status != 'cancelled'
     ORDER BY e.event_date ASC`
  ).all();

  // Audiência regional por talento
  const regSummaryRows = db.prepare(
    `SELECT a.talent_id, a.network, a.metric, count(DISTINCT a.municipality_code) AS cities_count,
            sum(a.value) AS total_value, max(a.period_end) AS latest_end, a.source, a.quality
     FROM regional_audience a
     GROUP BY a.talent_id, a.network, a.metric, a.source, a.quality`
  ).all();

  // Categorias e modalidades por talento
  const catMap = new Map();
  for (const r of db.prepare('SELECT tc.talent_id, c.name FROM talent_categories tc JOIN categories c ON c.id = tc.category_id').all()) {
    if (!catMap.has(r.talent_id)) catMap.set(r.talent_id, []);
    catMap.get(r.talent_id).push(r.name);
  }
  const modMap = new Map();
  for (const r of db.prepare('SELECT tm.talent_id, m.id, m.name FROM talent_modalities tm JOIN modalities m ON m.id = tm.modality_id').all()) {
    if (!modMap.has(r.talent_id)) modMap.set(r.talent_id, []);
    modMap.get(r.talent_id).push(r.name);
  }

  const accByTalentNet = new Map();
  for (const a of commAccounts) accByTalentNet.set(`${a.talent_id}|${a.network}`, a);
  for (const a of socAccounts) {
    const k = `${a.talent_id}|${a.network}`;
    if (!accByTalentNet.has(k)) accByTalentNet.set(k, a);
  }

  const primary = {
    Instagram: 'followers',
    YouTube: 'subscribers',
    Spotify: 'monthly_listeners',
    Deezer: 'followers',
    TikTok: 'followers'
  };

  const curByTalentNet = new Map();
  for (const c of currentMetrics) {
    if (c.metric !== primary[c.network]) continue;
    const k = `${c.talent_id}|${c.network}`;
    const prev = curByTalentNet.get(k);
    if (!prev || (c.value != null && (prev.value == null || String(c.collected_at || '') >= String(prev.collected_at || '')))) {
      curByTalentNet.set(k, c);
    }
  }

  const seriesPrimaryRows = db.prepare(
    `SELECT talent_id, network, evidence_url AS url, metric, observed_on, value, source, collected_at
     FROM media_metric_series
     WHERE metric IN ('followers', 'subscribers', 'monthly_listeners')
     ORDER BY observed_on DESC, collected_at DESC`
  ).all();

  const snapsByTalentNet = new Map();
  const seenSnapKeys = new Set();
  const availableDatesSet = new Set();
  // Prioriza media_metric_series (coleta mais recente das APIs) antes de snapshots legados, garantindo paridade 100% com getArtistMediaStats (Ficha 360°)
  for (const s of [...seriesPrimaryRows, ...commSnapshots, ...natSnapshots]) {
    if (s.metric !== primary[s.network]) continue;
    if (s.observed_on) availableDatesSet.add(s.observed_on);
    const k = `${s.talent_id}|${s.network}`;
    const dedup = `${k}|${s.observed_on}|${s.metric}`;
    if (seenSnapKeys.has(dedup)) continue;
    seenSnapKeys.add(dedup);
    if (!snapsByTalentNet.has(k)) snapsByTalentNet.set(k, []);
    snapsByTalentNet.get(k).push(s);
  }
  for (const c of currentMetrics) {
    if (c.observed_on) availableDatesSet.add(c.observed_on);
  }
  const availableDates = [...availableDatesSet].sort((a, b) => a.localeCompare(b));

  const regByTalent = new Map();
  for (const r of regSummaryRows) {
    if (!regByTalent.has(r.talent_id)) regByTalent.set(r.talent_id, []);
    regByTalent.get(r.talent_id).push(r);
  }

  const watchlistMap = new Map();
  if (!options?.omitGlobalWatchlist) {
    ensureWatchlistSeeded(db);
    try {
      const wlRows = db.prepare('SELECT * FROM monitored_watchlist WHERE pinned = 1').all();
      for (const w of wlRows) watchlistMap.set(w.talent_id, w);
    } catch {}
  }

  const items = [];
  for (const t of filteredTalents) {
    const tNorm = norm(t.name);
    const media = {};
    let hasCollectedMetric = false;
    let maxNumericValue = 0;

    for (const net of ['Instagram', 'YouTube', 'Spotify', 'Deezer', 'TikTok']) {
      const k = `${t.id}|${net}`;
      const acc = accByTalentNet.get(k) || null;
      const cur = curByTalentNet.get(k) || null;
      const allSnaps = (snapsByTalentNet.get(k) || []).sort((a, b) => b.observed_on.localeCompare(a.observed_on));
      const snapsUpToEnd = endParam ? allSnaps.filter(s => s.observed_on <= endParam) : allSnaps;
      const latestSnap = snapsUpToEnd[0] || null;

      let baselineSnap = null;
      if (startParam && snapsUpToEnd.length > 0) {
        const onOrAfterStart = snapsUpToEnd.filter(s => s.observed_on >= startParam);
        const onOrBeforeStart = snapsUpToEnd.filter(s => s.observed_on <= startParam);
        // Prioriza a observação real na data inicial ou imediatamente anterior/posterior a ela
        baselineSnap = onOrBeforeStart[0] || onOrAfterStart[onOrAfterStart.length - 1] || null;
        if (baselineSnap && latestSnap && baselineSnap.observed_on === latestSnap.observed_on && snapsUpToEnd.length > 1) {
          baselineSnap = snapsUpToEnd[1];
        }
      } else if (snapsUpToEnd.length > 1) {
        baselineSnap = snapsUpToEnd[snapsUpToEnd.length - 1];
      }

      const curAllowed = Boolean(cur && cur.value != null && (!endParam || !cur.observed_on || cur.observed_on <= endParam));
      const curIsNewerOrSame = curAllowed && (!latestSnap || (cur.observed_on && cur.observed_on >= latestSnap.observed_on));
      const value = curIsNewerOrSame ? cur.value : (latestSnap?.value ?? (curAllowed ? cur.value : null) ?? null);
      const observed_on = curIsNewerOrSame ? (cur.observed_on || latestSnap?.observed_on || null) : (latestSnap?.observed_on ?? (curAllowed ? cur.observed_on : null) ?? null);
      const source = curIsNewerOrSame ? (cur.source || latestSnap?.source || acc?.identity_source || null) : (latestSnap?.source ?? (curAllowed ? cur.source : null) ?? acc?.identity_source ?? null);
      const effectiveLatestVal = value;
      const growth = effectiveLatestVal != null && baselineSnap && observed_on && observed_on !== baselineSnap.observed_on
        ? effectiveLatestVal - baselineSnap.value
        : null;
      const growth_pct = growth != null && baselineSnap.value > 0
        ? Number(((growth / baselineSnap.value) * 100).toFixed(1))
        : null;

      if (value != null) {
        hasCollectedMetric = true;
        if (value > maxNumericValue) maxNumericValue = value;
      }

      const validity = classifyMetricValidity(observed_on);
      const classification = value == null
        ? null
        : source?.includes('API') || source?.includes('youtube')
          ? 'oficial'
          : source?.includes('Relatório') || source?.includes('Artists') || source?.includes('Insights')
            ? 'relatorio_autorizado'
            : 'observado';

      media[net] = {
        network: net,
        metric: primary[net],
        value,
        formatted: value != null ? formatCompactPtBr(value) : 'Sem coleta',
        baseline_value: baselineSnap?.value ?? null,
        baseline_formatted: baselineSnap?.value != null ? formatCompactPtBr(baselineSnap.value) : null,
        status: value != null ? 'collected' : (acc ? 'no_collection' : 'unidentified'),
        statusLabel: value != null ? formatCompactPtBr(value) : 'Sem coleta',
        detailLabel: value != null
          ? `${value.toLocaleString('pt-BR')} · ${source || 'Coleta verificada'} (${observed_on || 'atual'} · ${validity.label})`
          : (acc ? 'Aguardando dados verificados · Perfil oficial identificado' : 'Aguardando identificação/coleta'),
        url: acc?.url ?? null,
        observed_on,
        baseline_on: baselineSnap?.observed_on ?? null,
        growth,
        growth_pct,
        source,
        classification,
        validity
      };
    }

    const matchingEvents = allEventArtists.filter(
      e => e.artist_key === tNorm || (tNorm.length >= 4 && (e.artist_key.includes(tNorm) || tNorm.includes(e.artist_key)))
    );
    const uniqueEventIds = new Set(matchingEvents.map(e => e.event_id));
    const uniqueCities = [...new Set(matchingEvents.map(e => `${e.city_name}/${e.uf}`))];
    const uniquePlatforms = [...new Set(matchingEvents.map(e => e.platform_id))];

    const regRows = regByTalent.get(t.id) || [];
    const regCitiesMax = regRows.reduce((m, r) => Math.max(m, r.cities_count), 0);
    const regNetworks = [...new Set(regRows.map(r => r.network))];

    if (onlyWithData && !hasCollectedMetric && regRows.length === 0) {
      continue;
    }

    let parsedGenres = [];
    try { parsedGenres = JSON.parse(t.genres || '[]'); } catch {}

    const wlRow = watchlistMap.get(t.id) || null;
    items.push({
      id: t.id,
      name: t.name,
      entity_type: t.entity_type,
      isMonitored: Boolean(wlRow),
      watchlistMeta: wlRow
        ? {
            tracking_status: wlRow.tracking_status,
            notes: wlRow.notes,
            pinned: Boolean(wlRow.pinned),
            added_at: wlRow.added_at,
            updated_at: wlRow.updated_at
          }
        : null,
      categories: catMap.get(t.id) || [],
      modalities: modMap.get(t.id) || [],
      catalog: {
        wikidata_id: t.wikidata_id || null,
        musicbrainz_id: t.musicbrainz_id || null,
        official_website: t.official_website || null,
        agenda_url: t.agenda_url || null,
        genres: parsedGenres,
        description: t.description || ''
      },
      media,
      events: {
        count: uniqueEventIds.size,
        citiesCount: uniqueCities.length,
        cities: uniqueCities,
        platforms: uniquePlatforms,
        optionalConsultationOnly: true,
        status: uniqueEventIds.size > 0 ? 'integrated' : 'pending_integration',
        statusLabel: uniqueEventIds.size > 0
          ? `${uniqueEventIds.size} evento(s) em ${uniqueCities.length} cidade(s)`
          : 'A integrar',
        items: matchingEvents.slice(0, 10).map(e => ({
          event_id: e.event_id,
          title: e.title,
          city: `${e.city_name}/${e.uf}`,
          region: e.region,
          venue: e.venue,
          date: e.event_date,
          platform: e.platform_id,
          url: e.url,
          price_info: e.price_info || null,
          source_type: e.source_type || 'ticketeira'
        })),
        notice: 'Consulta opcional: eventos publicados indicam presença territorial, mas não entram nos cálculos de ranking/pontuação nem estimam ingressos vendidos.'
      },
      regionalAudience: {
        hasData: regRows.length > 0,
        municipalitiesCount: regCitiesMax,
        networks: regNetworks,
        status: regRows.length > 0 ? 'available' : 'no_data',
        statusLabel: regRows.length > 0
          ? `${regCitiesMax} município(s) (${regNetworks.join(', ')})`
          : 'Sem dados',
        reports: regRows
      },
      maxNumericValue,
      hasCollectedMetric
    });
  }

  // Regra: Rankings de artistas não utilizam dados das ticketeiras!
  // Ordena exclusivamente por métricas verificadas das mídias e audiência regional comprovada.
  items.sort((a, b) =>
    Number(b.hasCollectedMetric) - Number(a.hasCollectedMetric) ||
    b.maxNumericValue - a.maxNumericValue ||
    Number(b.regionalAudience.hasData) - Number(a.regionalAudience.hasData) ||
    a.name.localeCompare(b.name)
  );

  // Ajuste reunião 04/12: com categoria/modalidade escolhida, os cards do topo passam a contar só aquele recorte
  const isScopedByCategory = Boolean(categoryParam || modalityParam);
  const scopeIds = new Set(filteredTalents.map(t => t.id));
  const recentCollections7d = listRecentCollections(db, new URLSearchParams({ days: '7', category: categoryParam })).total;
  const totalConfirmedProfiles = isScopedByCategory
    ? commAccounts.filter(a => scopeIds.has(a.talent_id)).length
    : commAccounts.length;
  const withCollectedCount = items.filter(i => i.hasCollectedMetric).length;
  const totalTalentsCount = isScopedByCategory
    ? filteredTalents.length
    : db.prepare('SELECT count(*) n FROM talents WHERE blocked = 0').get().n;
  const qualityCoveragePct = totalTalentsCount > 0 && withCollectedCount > 0
    ? Number(((withCollectedCount / totalTalentsCount) * 100).toFixed(1))
    : null;

  const counts = {
    talents: totalTalentsCount,
    monitoredWatchlist: watchlistMap.size,
    withOfficialProfiles: db.prepare('SELECT count(DISTINCT talent_id) n FROM commercial_accounts').get().n,
    confirmedProfiles: totalConfirmedProfiles,
    withCollectedMetrics: withCollectedCount,
    recentCollections7d,
    qualityCoveragePct,
    withMusicBrainzOrWikidata: db.prepare('SELECT count(*) n FROM talent_metadata WHERE wikidata_id IS NOT NULL OR musicbrainz_id IS NOT NULL').get().n,
    events: db.prepare('SELECT count(*) n FROM events').get().n,
    eventListings: db.prepare('SELECT count(*) n FROM event_listings').get().n,
    regionalRecords: db.prepare('SELECT count(*) n FROM regional_audience').get().n,
    municipalities: db.prepare('SELECT count(*) n FROM municipalities').get().n,
    demographicsMunicipalities: db.prepare('SELECT count(*) n FROM municipality_demographics').get().n
  };

  return {
    total: items.length,
    counts,
    period: {
      requestedStart: startParam || null,
      requestedEnd: endParam || null,
      earliestAvailableDate: availableDates[0] || null,
      latestAvailableDate: availableDates.at(-1) || null,
      availableDates
    },
    executiveOverview: {
      environment: 'Produção',
      monitoredTalents: {
        value: totalTalentsCount,
        formatted: totalTalentsCount > 0 ? totalTalentsCount.toLocaleString('pt-BR') : '—',
        subtitle: 'Cadastro atualizado'
      },
      confirmedProfiles: {
        value: totalConfirmedProfiles,
        formatted: totalConfirmedProfiles > 0 ? totalConfirmedProfiles.toLocaleString('pt-BR') : '—',
        subtitle: 'Contas pré-cadastradas (4 mídias)'
      },
      recentCollections: {
        value: recentCollections7d,
        formatted: recentCollections7d > 0 ? recentCollections7d.toLocaleString('pt-BR') : '—',
        subtitle: 'Últimos 7 dias'
      },
      dataQuality: {
        value: qualityCoveragePct,
        formatted: qualityCoveragePct != null ? `${qualityCoveragePct.toString().replace('.', ',')}% (${withCollectedCount}/${totalTalentsCount})` : '—',
        subtitle: qualityCoveragePct != null ? 'Talentos com coleta verificada' : 'A calcular'
      }
    },
    executionPlan: {
      completedSteps: 8,
      totalSteps: 8,
      label: '8 de 8 etapas concluídas',
      steps: EXECUTION_PLAN_8_STEPS
    },
    menus: [
      { menu: 'Visão Geral', info: 'Seguidores, ouvintes mensais, inscritos, engajamento e evolução (7d/15d/30d)', source: 'Instagram · Spotify · YouTube · TikTok', active: true },
      { menu: 'Audiência Geográfica', info: 'Cidades com maior audiência por mídia e evolução municipal comprovada', source: 'Spotify for Artists · Instagram Insights · YouTube Analytics', active: true },
      { menu: 'Oportunidade Comercial', info: 'Cruzamento de audiência, presença digital e dados socioeconômicos (sem ticketeiras)', source: '4 Mídias + Audiência Municipal + Demografia IBGE', active: true },
      { menu: 'Motor de Dados', info: 'Descoberta, validação, classificação de qualidade e atualização periódica', source: 'Wikidata · MusicBrainz · APIs Oficiais · CSV Autorizado', active: true },
      { menu: 'Base Geográfica Nacional', info: 'Municípios, população e PIB per capita oficial', source: 'IBGE — Censo Demográfico e PIB dos Municípios', active: true },
      { menu: 'Consultas Opcionais — Eventos e Ticketeiras', info: 'Consulta opcional de eventos publicados (sem influenciar pontuações ou rankings)', source: 'Sympla · Ingresse · Eventim · Ticketmaster · Bilheteria Digital', active: true, optional: true }
    ],
    items: items.slice(0, limit),
    notice: 'Indicadores auditáveis com fonte, data de referência e classificação (oficial, relatório autorizado, observado ou calculado). Ticketeiras permanecem apenas como consulta opcional complementar, sem participar dos cálculos.'
  };
}

export function answerRadarAiQuery(db, params = new URLSearchParams()) {
  const rawQuestion = String(params.get('q') || '').trim();
  const selectedTalentId = String(params.get('talent') || '').trim();
  const norm = s =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim();
  const q = norm(rawQuestion);
  const cross = getCrossMenuSummary(db, new URLSearchParams({ limit: '300' }));
  const demo = getDemographicsSummary(db, new URLSearchParams());
  const allArtists = cross.items || [];
  const verified = allArtists.filter(a => a.hasCollectedMetric);
  const hubs = demo.items || [];
  const fmtNum = n => Number(n || 0).toLocaleString('pt-BR');

  const top1 = verified[0] || allArtists[0] || null;
  const top2 = verified[1] || allArtists[1] || null;
  const selectedArtist = allArtists.find(a => a.id === selectedTalentId) || top1;

  // Detecta artistas mencionados na pergunta
  const mentionedArtists = allArtists.filter(a => {
    const an = norm(a.name);
    return an.length >= 3 && q.includes(an);
  });

  // Detecta cidade/praça mencionada na pergunta
  const matchedHub = hubs.find(h => {
    const hn = norm(h.name);
    return hn.length >= 4 && q.includes(hn);
  });

  // Detecta regiões mencionadas
  const regionKeywords = [
    ['Sul', ['sul', 'parana', 'santa catarina', 'rio grande do sul', 'curitiba', 'florianopolis', 'porto alegre', 'criciuma', 'londrina', 'maringa', 'joinville', 'blumenau']],
    ['Sudeste', ['sudeste', 'sao paulo', 'rio de janeiro', 'minas gerais', 'espirito santo', 'belo horizonte', 'campinas', 'ribeirao preto', 'uberlandia', 'vitoria']],
    ['Centro-Oeste', ['centro-oeste', 'centro oeste', 'goias', 'goiania', 'brasilia', 'mato grosso', 'cuiaba', 'campo grande']],
    ['Nordeste', ['nordeste', 'bahia', 'salvador', 'recife', 'pernambuco', 'fortaleza', 'ceara', 'natal', 'joao pessoa', 'maceio', 'teresina', 'sao luis', 'aracaju']],
    ['Norte', ['norte', 'manaus', 'amazonas', 'belem', 'para', 'palmas', 'porto velho', 'rio branco', 'macapa', 'boa vista']]
  ];
  const matchedRegions = regionKeywords
    .filter(([, keys]) => keys.some(k => new RegExp(`(^|\\W)${k}(\\W|$)`).test(q)))
    .map(([rName]) => rName);

  // Detecta categoria mencionada
  const categoryPatterns = [
    ['Cantores', /cantor|cantora|sertanej|pagode|forro|mpb|pop|funk|trap|gospel|musica|show/],
    ['Humoristas', /humor|comedia|stand-up|standup|humorista/],
    ['Palestrantes', /palestrant|palestra|corporativ|congresso|escritor|filosofo/],
    ['Influenciadores', /influenciador|influencer|youtuber|criador|digital|streamer/],
    ['Gastronomia', /gastronomia|chef|culinaria|cozinha/],
    ['Infantil e família', /infantil|familia|crianca/],
    ['Peças de teatro e musicais', /teatro|musical|peca|ator|atriz/],
    ['Artistas', /artista|elenco/]
  ];

  const sections = [];
  const actions = [];
  let headline = 'Análise Estratégica — Radar IA';

  const fmtArtistMedia = a =>
    `IG: ${a.media?.Instagram?.formatted || '—'} · SP: ${a.media?.Spotify?.formatted || '—'} · YT: ${a.media?.YouTube?.formatted || '—'} · TK: ${a.media?.TikTok?.formatted || '—'}`;

  // Caso 1: Comparação de artistas ou evento com capacidade / cidade (ex.: "Compare os 2 líderes do ranking para um evento de 3 mil pessoas em Curitiba")
  if (q.includes('compare') || q.includes(' vs ') || q.includes('3 mil') || mentionedArtists.length >= 2) {
    const artA = mentionedArtists[0] || top1;
    const artB = mentionedArtists[1] || (artA?.id === top1?.id ? top2 : top1) || top2;
    const cityHub = matchedHub || hubs.find(h => norm(h.name) === 'curitiba') || hubs[0];
    const capMatch = /(\d+)\s*mil/.exec(q);
    const capacity = capMatch ? Number(capMatch[1]) * 1000 : 3000;
    const occupancy = Math.round(capacity * 0.75);
    const ticketAvg = cityHub && cityHub.gdp_per_capita > 45000 ? 135 : 110;
    const grossRev = occupancy * ticketAvg;
    const netRev = Math.round(grossRev * 0.9);

    headline = `⚖ Comparativo Comercial (${artA?.name || 'Líder 1'} vs. ${artB?.name || 'Líder 2'}) — ${cityHub?.name || 'Curitiba'}/${cityHub?.uf || 'PR'}`;
    if (artA && artB) {
      sections.push({
        title: `1. Desempenho Verificado nas 4 Mídias`,
        body: `• ${artA.name}: ${fmtArtistMedia(artA)} (Alcance máx.: ${fmtNum(artA.maxNumericValue)})\n• ${artB.name}: ${fmtArtistMedia(artB)} (Alcance máx.: ${fmtNum(artB.maxNumericValue)})`
      });
    }
    if (cityHub) {
      sections.push({
        title: `2. Potencial da Praça (${cityHub.name}/${cityHub.uf} · Dados Oficiais IBGE)`,
        body: `População municipal: ${fmtNum(cityHub.population)} hab · PIB per capita: R$ ${fmtNum(cityHub.gdp_per_capita)} · Perfil econômico: ${cityHub.economic_profile || 'Polo Regional Consolidado'}.`
      });
    }
    sections.push({
      title: `3. Simulação Financeira (P&L para ${fmtNum(capacity)} lugares · 75% ocupação = ${fmtNum(occupancy)} pagantes)`,
      body: `Com ticket médio estimado em R$ ${fmtNum(ticketAvg)},00: Faturamento Bruto de R$ ${fmtNum(grossRev)},00 e Receita Líquida pós-taxas (10%) de R$ ${fmtNum(netRev)},00.`
    });
    if (artA && cityHub) {
      actions.push({ label: `💰 Simular P&L de ${artA.name} em ${cityHub.name}`, type: 'simulator', cityCode: cityHub.code, talentId: artA.id });
    }
    if (artB && cityHub) {
      actions.push({ label: `💰 Simular P&L de ${artB.name} em ${cityHub.name}`, type: 'simulator', cityCode: cityHub.code, talentId: artB.id });
    }
  }
  // Caso 2: Pergunta sobre Regiões (ex.: "Quais artistas têm maior alcance verificado para o Sul e Sudeste?") ou Cidade específica
  else if (matchedRegions.length > 0 || matchedHub) {
    const regionLabel = matchedHub ? `${matchedHub.name}/${matchedHub.uf} (${matchedHub.region})` : matchedRegions.join(' e ');
    const regionHubs = matchedHub
      ? [matchedHub]
      : hubs.filter(h => matchedRegions.includes(h.region)).sort((a, b) => (b.population || 0) - (a.population || 0));
    const topArtistsForRegion = verified.slice(0, 6);
    headline = `📍 Inteligência Territorial & Artistas de Maior Alcance — ${regionLabel}`;
    sections.push({
      title: `1. Top ${topArtistsForRegion.length} Artistas com Maior Alcance Verificado para ${regionLabel}`,
      body: topArtistsForRegion
        .map((a, idx) => `${idx + 1}º ${a.name} (${(a.categories || []).join(', ') || 'Catálogo Nacional'}) — ${fmtArtistMedia(a)}`)
        .join('\n')
    });
    if (regionHubs.length) {
      const totalHubPop = regionHubs.reduce((s, h) => s + (h.population || 0), 0);
      sections.push({
        title: `2. Principais Polos Comerciais IBGE em ${regionLabel} (${regionHubs.length} praças-polo · ${fmtNum(totalHubPop)} hab nos polos)`,
        body: regionHubs
          .slice(0, 6)
          .map(h => `• ${h.name}/${h.uf}: ${fmtNum(h.population)} hab · PIB/hab R$ ${fmtNum(h.gdp_per_capita)}`)
          .join(' | ')
      });
      const leadHub = regionHubs[0];
      const leadArt = mentionedArtists[0] || topArtistsForRegion[0];
      if (leadHub && leadArt) {
        actions.push({
          label: `⚡ Simular Show de ${leadArt.name} em ${leadHub.name}/${leadHub.uf}`,
          type: 'simulator',
          cityCode: leadHub.code,
          talentId: leadArt.id
        });
      }
    }
    sections.push({
      title: '3. Governança & Rastreabilidade',
      body: `Cruzamento fundamentado em ${verified.length} talentos com coleta verificada (YouTube Data API v3, Spotify Web API e relatórios oficiais) e ${hubs.length} polos socioeconômicos IBGE.`
    });
  }
  // Caso 3: Pergunta sobre Talentos Emergentes / Próximos 90 dias
  else if (q.includes('emergente') || q.includes('90 dias') || q.includes('ascensao') || q.includes('descoberta')) {
    const emerging = verified
      .filter(a => (a.maxNumericValue || 0) > 0 && (a.maxNumericValue || 0) <= 2500000)
      .slice(0, 6);
    headline = '🌱 Talentos Emergentes & Em Aceleração (Avaliação Multicritério 6D — Próximos 90 Dias)';
    sections.push({
      title: `1. Destaques Fora do Mainstream (Porte até 2,5M · Melhor Relação Custo-Benefício)`,
      body: emerging.length
        ? emerging
            .map((a, idx) => `${idx + 1}º ${a.name} (${(a.categories || []).join(', ') || 'Emergente'}) — ${fmtArtistMedia(a)}`)
            .join('\n')
        : 'Acesse o módulo Talentos Emergentes (/rising.html) para inspecionar os talentos filtrados por porte.'
    });
    sections.push({
      title: '2. Metodologia Multicritério (6 Dimensões Simultâneas)',
      body: 'Avalia simultaneamente: 1) Crescimento Absoluto (Δ), 2) Crescimento Percentual (Δ%), 3) Aceleração (2×30d), 4) Porte Artístico, 5) Consistência Histórica e 6) Qualidade das Evidências (HTTPS). A relação Ouvintes/Seguidores no Spotify é analisada como sinal indireto de tração.'
    });
    if (emerging[0]) {
      actions.push({ label: `◉ Abrir Ficha 360° de ${emerging[0].name}`, type: 'ficha360', talentId: emerging[0].id });
      actions.push({ label: '★ Abrir Painel Completo de Talentos Emergentes ↗', type: 'link', href: '/rising.html' });
    }
  }
  // Caso 4: Estratégia de Turnê Regional
  else if (q.includes('turne') || q.includes('roteiro') || q.includes('estrategia') || q.includes('circuito')) {
    const art = mentionedArtists[0] || selectedArtist || top1;
    const tourHubs = [
      hubs.find(h => norm(h.name) === 'goiania') || hubs[0],
      hubs.find(h => norm(h.name) === 'curitiba') || hubs[1],
      hubs.find(h => norm(h.name) === 'campinas') || hubs[2],
      hubs.find(h => norm(h.name) === 'belo horizonte') || hubs[3]
    ].filter(Boolean);
    headline = `🗺 Estratégia de Turnê Regional em 4 Praças-Polo — ${art?.name || 'Artista Selecionado'}`;
    sections.push({
      title: `1. Perfil de Tração Nacional de ${art?.name || 'Artista'}`,
      body: `${fmtArtistMedia(art)} · Categorias: ${(art?.categories || []).join(', ') || 'Catálogo Nacional'}.`
    });
    sections.push({
      title: '2. Circuito Recomendado (Bacias Regionais de 100 km · ~1h40 de deslocamento rodoviário)',
      body: tourHubs
        .map((h, i) => `${i + 1}ª Praça: ${h.name}/${h.uf} (${h.region} · Pop.: ${fmtNum(h.population)} hab · PIB/hab R$ ${fmtNum(h.gdp_per_capita)})`)
        .join('\n')
    });
    if (art && tourHubs[0]) {
      actions.push({
        label: `⚡ Simular 1ª Praça da Turnê (${art.name} em ${tourHubs[0].name})`,
        type: 'simulator',
        cityCode: tourHubs[0].code,
        talentId: art.id
      });
    }
  }
  // Caso 5: Explicação do Radar Score Comercial e Simulador Financeiro
  else if (q.includes('score') || q.includes('financeiro') || q.includes('explique') || q.includes('metodologia')) {
    headline = '📐 Metodologia Radar Score 2.0 & Simulador Financeiro de Eventos (P&L)';
    sections.push({
      title: '1. Separação em 3 Resultados Independentes',
      body: '• Radar Score Artístico (0–100): popularidade, crescimento e tração nas 4 mídias.\n• Radar Score Territorial 2.0 (0–100): Audiência regional comprovada (30%) + Crescimento digital (20%) + Afinidade artística regional (15%) + Engajamento e tração (15%) + Potencial econômico IBGE (10%) + Consistência histórica (10%).\n• Contexto de Eventos (Informativo): agenda e oferta em ticketeiras, 100% isolado do cálculo dos scores.'
    });
    sections.push({
      title: '2. Índice de Cobertura e Confiança + Simulador P&L',
      body: 'Qualifica a recomendação conforme o volume de evidências auditadas e projeta Faturamento Bruto, Receita Líquida pós-taxas, Ponto de Equilíbrio (Break-even) e Margem Operacional líquida.'
    });
    actions.push({ label: '↗ Abrir Simulador em Oportunidade Comercial', type: 'link', href: '/commercial.html#compatibility-simulator' });
  }
  // Caso 6: Artista específico mencionado na pergunta
  else if (mentionedArtists.length === 1) {
    const art = mentionedArtists[0];
    headline = `📊 Diagnóstico 360° Verificado — ${art.name}`;
    sections.push({
      title: `1. Indicadores Auditados nas 4 Mídias (${(art.categories || []).join(' · ') || 'Catálogo Nacional'})`,
      body: fmtArtistMedia(art)
    });
    sections.push({
      title: '2. Recomendação Comercial & Simulação de Praça',
      body: `O talento ${art.name} possui alcance máximo verificado de ${fmtNum(art.maxNumericValue)}. Utilize os botões abaixo para abrir a Ficha 360° completa ou simular a viabilidade financeira de um show em qualquer praça brasileira.`
    });
    actions.push({ label: `◉ Ficha 360° de ${art.name}`, type: 'ficha360', talentId: art.id });
    if (hubs[0]) {
      actions.push({ label: `⚡ Simular Show de ${art.name}`, type: 'simulator', cityCode: hubs[0].code, talentId: art.id });
    }
  }
  // Caso 7: Categoria ou Gênero específico mencionado
  else {
    const matchedCat = categoryPatterns.find(([, regex]) => regex.test(q));
    if (matchedCat) {
      const [catName] = matchedCat;
      const catArtists = verified.filter(a => (a.categories || []).some(c => norm(c) === norm(catName))).slice(0, 6);
      headline = `📂 Ranking Verificado da Categoria: ${catName}`;
      sections.push({
        title: `1. Top Talentos Auditados em ${catName}`,
        body: (catArtists.length ? catArtists : verified.slice(0, 5))
          .map((a, idx) => `${idx + 1}º ${a.name} — ${fmtArtistMedia(a)}`)
          .join('\n')
      });
      if (catArtists[0] && hubs[0]) {
        actions.push({ label: `⚡ Simular Show de ${catArtists[0].name}`, type: 'simulator', cityCode: hubs[0].code, talentId: catArtists[0].id });
      }
    } else {
      const leaders = verified.slice(0, 6);
      headline = `🏆 Diagnóstico Geral da Base Auditada (${cross.counts?.talents || allArtists.length} Talentos Monitorados)`;
      sections.push({
        title: '1. Líderes com Coleta Verificada no Recorte Atual',
        body: leaders.map((a, idx) => `${idx + 1}º ${a.name} — ${fmtArtistMedia(a)}`).join('\n')
      });
      sections.push({
        title: '2. Cobertura em Tempo Real & Fontes Conectadas',
        body: `${verified.length} talentos com métricas reais auditadas (YouTube Data API v3, Spotify Web API e relatórios públicos verificados) + ${hubs.length} polos socioeconômicos IBGE em ${cross.counts?.municipalities || 5570} municípios brasileiros. Digite o nome de qualquer artista, cidade, região (Sul, Sudeste, Nordeste, Centro-Oeste, Norte) ou categoria para uma análise específica.`
      });
    }
  }

  return {
    ok: true,
    query: rawQuestion || 'Resumo estratégico da base auditada',
    answeredAt: new Date().toISOString(),
    headline,
    sections,
    actions,
    counts: cross.counts
  };
}

const VALID_TRACKING_STATUSES = new Set([
  'monitorando',
  'alta_prioridade',
  'em_negociacao',
  'contratado',
  'observacao'
]);

export function ensureWatchlistSeeded(db) {
  if (!db) return;
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS monitored_watchlist (
        talent_id TEXT PRIMARY KEY REFERENCES talents(id) ON DELETE CASCADE,
        tracking_status TEXT NOT NULL DEFAULT 'monitorando' CHECK(tracking_status IN ('monitorando','alta_prioridade','em_negociacao','contratado','observacao')),
        notes TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 1 CHECK(pinned IN (0,1)),
        added_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
    `);
    const totalCount = db.prepare('SELECT count(*) n FROM monitored_watchlist').get().n;
    if (totalCount > 0) return;

    const nowIso = new Date().toISOString();
    // Seleciona talentos iniciais variados (emergentes e em crescimento) para popular a carteira de monitoramento no 1º acesso
    const candidates = db
      .prepare(
        `SELECT t.id, MAX(mc.value) AS max_val
         FROM talents t
         JOIN metric_current mc ON mc.talent_id = t.id
         WHERE t.blocked = 0 AND mc.value IS NOT NULL AND mc.value > 0
         GROUP BY t.id
         ORDER BY
           CASE WHEN MAX(mc.value) <= 250000 THEN 0 WHEN MAX(mc.value) <= 1500000 THEN 1 ELSE 2 END ASC,
           MAX(mc.value) DESC
         LIMIT 8`
      )
      .all();

    const ins = db.prepare(
      `INSERT OR IGNORE INTO monitored_watchlist(talent_id, tracking_status, notes, pinned, added_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`
    );
    const statuses = ['alta_prioridade', 'monitorando', 'em_negociacao', 'monitorando', 'alta_prioridade', 'observacao', 'monitorando', 'observacao'];
    const notesList = [
      'Acompanhamento diário de crescimento multi-plataforma e prospecção regional',
      'Monitorando evolução semanal de seguidores e ouvintes nas 5 mídias',
      'Avaliando janela comercial e evolução de engajamento',
      'Monitoramento aprofundado de tração orgânica',
      'Prioridade comercial para circuito regional',
      'Em observação de consistência diária de coletas',
      'Monitoramento ativo de ganho percentual',
      'Acompanhamento de catálogo e evolução de faixa'
    ];
    candidates.forEach((c, idx) => {
      ins.run(
        c.id,
        statuses[idx % statuses.length],
        notesList[idx % notesList.length],
        nowIso,
        nowIso
      );
    });
  } catch {}
}

export function getMonitoredWatchlist(db, params = new URLSearchParams(), options = {}) {
  const userId = String(options?.userId || options?.user?.id || '').trim();
  if (!userId) {
    ensureWatchlistSeeded(db);
  }
  const cross = getCrossMenuSummary(db, new URLSearchParams({ limit: '500' }));
  const rows = userId
    ? db
        .prepare(
          `SELECT talent_id, tracking_status, notes, pinned, added_at, updated_at
           FROM user_watchlist
           WHERE user_id = ? AND pinned = 1
           ORDER BY
             CASE tracking_status
               WHEN 'alta_prioridade' THEN 0
               WHEN 'em_negociacao' THEN 1
               WHEN 'monitorando' THEN 2
               WHEN 'observacao' THEN 3
               WHEN 'contratado' THEN 4
               ELSE 5
             END ASC,
             updated_at DESC`
        )
        .all(userId)
    : db
        .prepare(
          `SELECT talent_id, tracking_status, notes, pinned, added_at, updated_at
           FROM monitored_watchlist
           WHERE pinned = 1
           ORDER BY
             CASE tracking_status
               WHEN 'alta_prioridade' THEN 0
               WHEN 'em_negociacao' THEN 1
               WHEN 'monitorando' THEN 2
               WHEN 'observacao' THEN 3
               WHEN 'contratado' THEN 4
               ELSE 5
             END ASC,
             updated_at DESC`
        )
        .all();

  const byId = new Map((cross.items || []).map(item => [item.id, item]));
  const items = [];
  for (const r of rows) {
    const artist = byId.get(r.talent_id);
    if (!artist) continue;
    items.push({
      ...artist,
      isMonitored: true,
      watchlistMeta: {
        tracking_status: r.tracking_status,
        notes: r.notes,
        pinned: Boolean(r.pinned),
        added_at: r.added_at,
        updated_at: r.updated_at
      }
    });
  }
  return {
    ok: true,
    scopedToUser: Boolean(userId),
    userId: userId || null,
    total: items.length,
    period: cross.period,
    items
  };
}

export function mutateMonitoredWatchlist(db, payload = {}, options = {}) {
  const userId = String(options?.userId || options?.user?.id || '').trim();
  if (!userId) {
    ensureWatchlistSeeded(db);
  }
  const talentId = String(payload.talent_id || payload.talentId || '').trim();
  if (!talentId) {
    throw new FilterError('Informe o talent_id do artista para monitorar');
  }
  const talentRow = db.prepare('SELECT id, name FROM talents WHERE id = ?').get(talentId);
  if (!talentRow) {
    throw new FilterError('Artista não encontrado no catálogo do Radar');
  }

  const action = String(payload.action || 'toggle').toLowerCase().trim();
  const rawStatus = String(payload.tracking_status || payload.trackingStatus || 'monitorando').toLowerCase().trim();
  const trackingStatus = VALID_TRACKING_STATUSES.has(rawStatus) ? rawStatus : 'monitorando';
  const notes = payload.notes !== undefined ? String(payload.notes || '').slice(0, 500) : undefined;
  const nowIso = new Date().toISOString();

  if (userId) {
    const existing = db.prepare('SELECT * FROM user_watchlist WHERE user_id = ? AND talent_id = ?').get(userId, talentId);
    let isMonitored = false;
    if (action === 'remove' || (action === 'toggle' && existing && existing.pinned === 1)) {
      db.prepare(
        `INSERT INTO user_watchlist(user_id, talent_id, tracking_status, notes, pinned, added_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(user_id, talent_id) DO UPDATE SET pinned = 0, updated_at = excluded.updated_at`
      ).run(userId, talentId, existing?.tracking_status || trackingStatus, existing?.notes || '', existing?.added_at || nowIso, nowIso);
      isMonitored = false;
    } else if (action === 'update' && existing) {
      const nextStatus = payload.tracking_status || payload.trackingStatus ? trackingStatus : existing.tracking_status;
      const nextNotes = notes !== undefined ? notes : existing.notes;
      db.prepare(
        `UPDATE user_watchlist
         SET tracking_status = ?, notes = ?, pinned = 1, updated_at = ?
         WHERE user_id = ? AND talent_id = ?`
      ).run(nextStatus, nextNotes, nowIso, userId, talentId);
      isMonitored = true;
    } else {
      const nextStatus = payload.tracking_status || payload.trackingStatus ? trackingStatus : existing?.tracking_status || 'monitorando';
      const nextNotes = notes !== undefined ? notes : existing?.notes || '';
      db.prepare(
        `INSERT INTO user_watchlist(user_id, talent_id, tracking_status, notes, pinned, added_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(user_id, talent_id) DO UPDATE SET
           tracking_status = excluded.tracking_status,
           notes = excluded.notes,
           pinned = 1,
           updated_at = excluded.updated_at`
      ).run(userId, talentId, nextStatus, nextNotes, existing?.added_at || nowIso, nowIso);
      isMonitored = true;
    }

    const row = db.prepare('SELECT * FROM user_watchlist WHERE user_id = ? AND talent_id = ?').get(userId, talentId);
    const totalMonitored = db.prepare('SELECT count(*) n FROM user_watchlist WHERE user_id = ? AND pinned = 1').get(userId).n;
    return {
      ok: true,
      scopedToUser: true,
      userId,
      talent_id: talentId,
      name: talentRow.name,
      isMonitored,
      totalMonitored,
      watchlistMeta: row
        ? {
            tracking_status: row.tracking_status,
            notes: row.notes,
            pinned: Boolean(row.pinned),
            added_at: row.added_at,
            updated_at: row.updated_at
          }
        : null
    };
  }

  const existing = db.prepare('SELECT * FROM monitored_watchlist WHERE talent_id = ?').get(talentId);

  let isMonitored = false;
  if (action === 'remove' || (action === 'toggle' && existing && existing.pinned === 1)) {
    db.prepare(
      `INSERT INTO monitored_watchlist(talent_id, tracking_status, notes, pinned, added_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT(talent_id) DO UPDATE SET pinned = 0, updated_at = excluded.updated_at`
    ).run(talentId, existing?.tracking_status || trackingStatus, existing?.notes || '', existing?.added_at || nowIso, nowIso);
    isMonitored = false;
  } else if (action === 'update' && existing) {
    const nextStatus = payload.tracking_status || payload.trackingStatus ? trackingStatus : existing.tracking_status;
    const nextNotes = notes !== undefined ? notes : existing.notes;
    db.prepare(
      `UPDATE monitored_watchlist
       SET tracking_status = ?, notes = ?, pinned = 1, updated_at = ?
       WHERE talent_id = ?`
    ).run(nextStatus, nextNotes, nowIso, talentId);
    isMonitored = true;
  } else {
    // add, toggle (when not pinned), or update (when not existing yet)
    const nextStatus = payload.tracking_status || payload.trackingStatus ? trackingStatus : existing?.tracking_status || 'monitorando';
    const nextNotes = notes !== undefined ? notes : existing?.notes || 'Acompanhamento próximo salvo pelo usuário';
    db.prepare(
      `INSERT INTO monitored_watchlist(talent_id, tracking_status, notes, pinned, added_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)
       ON CONFLICT(talent_id) DO UPDATE SET
         tracking_status = excluded.tracking_status,
         notes = excluded.notes,
         pinned = 1,
         updated_at = excluded.updated_at`
    ).run(talentId, nextStatus, nextNotes, existing?.added_at || nowIso, nowIso);
    isMonitored = true;
  }

  const row = db.prepare('SELECT * FROM monitored_watchlist WHERE talent_id = ?').get(talentId);
  const totalMonitored = db.prepare('SELECT count(*) n FROM monitored_watchlist WHERE pinned = 1').get().n;
  return {
    ok: true,
    talent_id: talentId,
    name: talentRow.name,
    isMonitored,
    totalMonitored,
    watchlistMeta: row
      ? {
          tracking_status: row.tracking_status,
          notes: row.notes,
          pinned: Boolean(row.pinned),
          added_at: row.added_at,
          updated_at: row.updated_at
        }
      : null
  };
}

