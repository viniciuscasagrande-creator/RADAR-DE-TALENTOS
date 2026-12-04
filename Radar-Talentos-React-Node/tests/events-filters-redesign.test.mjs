import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDatabase } from '../server/src/database/index.mjs';
import { importEvents, eventQuery } from '../server/src/events.mjs';

const readDashboard = file => readFileSync(new URL(`../dashboard/${file}`, import.meta.url), 'utf8');

function setupDb() {
  const db = openDatabase(':memory:');
  const ins = db.prepare('INSERT INTO municipalities(code,name,uf,region,lat,lon,source,version) VALUES(?,?,?,?,?,?,?,?)');
  ins.run('5208707', 'Goiânia', 'GO', 'Centro-Oeste', -16.6869, -49.2648, 'fixture', '1');
  ins.run('5201108', 'Anápolis', 'GO', 'Centro-Oeste', -16.3281, -48.953, 'fixture', '1');
  ins.run('4106902', 'Curitiba', 'PR', 'Sul', -25.4284, -49.2733, 'fixture', '1');
  return db;
}

test('backend: /api/events/trends aplica limites técnicos 1900-01-01/2199-12-31 quando datas são omitidas e rejeita datas inválidas', () => {
  const db = setupDb();
  try {
    importEvents(db, {
      platform: 'sympla',
      observed_on: '2026-12-04',
      source: 'fixture',
      items: [
        {
          external_id: 'ev-go-1',
          title: 'Show Sertanejo Goiânia',
          venue: 'Arena Goiânia',
          municipality_code: '5208707',
          event_date: '2027-02-15',
          url: 'https://example.org/go-1',
          modality_id: 'shows',
          artists: ['Gusttavo Lima']
        },
        {
          external_id: 'ev-go-2',
          title: 'Show Regional Anápolis',
          venue: 'Parque de Exposições',
          municipality_code: '5201108',
          event_date: '2027-02-20',
          url: 'https://example.org/go-2',
          modality_id: 'shows',
          artists: ['Jorge e Mateus']
        }
      ]
    });

    // Sem start/end na query -> backend assume tecnicamente 1900-01-01 .. 2199-12-31
    const all = eventQuery(db, '/api/events/trends', new URLSearchParams('basis=event_date'));
    assert.equal(all.total, 2);

    // Somente início informado
    const after = eventQuery(db, '/api/events/trends', new URLSearchParams('basis=event_date&start=2027-02-18'));
    assert.equal(after.total, 1);

    // Raio a partir do município (Goiânia +100 km inclui Anápolis ~55 km)
    const radiusRes = eventQuery(db, '/api/events/trends', new URLSearchParams('basis=event_date&center=5208707&radius=100'));
    assert.equal(radiusRes.total, 2);

    // Só a cidade (sem raio)
    const cityOnly = eventQuery(db, '/api/events/trends', new URLSearchParams('basis=event_date&city=5208707'));
    assert.equal(cityOnly.total, 1);

    // Data malformada continua falhando
    assert.throws(() => eventQuery(db, '/api/events/trends', new URLSearchParams('basis=event_date&start=invalida')));
  } finally {
    db.close();
  }
});

test('backend: /api/events/municipalities suporta filtro por região em cascata e busca textual', () => {
  const db = setupDb();
  try {
    const co = eventQuery(db, '/api/events/municipalities', new URLSearchParams('region=Centro-Oeste'));
    assert.equal(co.length, 2);
    assert.ok(co.every(m => m.region === 'Centro-Oeste'));

    const sul = eventQuery(db, '/api/events/municipalities', new URLSearchParams('region=Sul'));
    assert.equal(sul.length, 1);
    assert.equal(sul[0].name, 'Curitiba');

    const q = eventQuery(db, '/api/events/municipalities', new URLSearchParams('region=Centro-Oeste&q=goiania'));
    assert.equal(q.length, 1);
    assert.equal(q[0].code, '5208707');
  } finally {
    db.close();
  }
});

test('frontend: events.html substitui grade de 13 campos por barra principal + O quê / Onde / Quando + linha de filtros ativos', () => {
  const html = readDashboard('events.html');

  // Card unificado e barra principal com artista + Visões salvas + Consultar
  assert.match(html, /class="ev-filter-card"/);
  assert.match(html, /placeholder="Artista ou atração \(Gusttavo Lima\)"/);
  assert.match(html, /id="ev-saved-views-btn"[\s\S]*?Visões salvas/);
  assert.match(html, /id="ev-submit-btn"[^>]*type="submit">Consultar<\/button>/);

  // Três perguntas em caixa normal
  assert.match(html, /<span>O quê<\/span>/);
  assert.match(html, /<span>Onde<\/span>/);
  assert.match(html, /<span>Quando<\/span>/);

  // Região / estado em cascata + Município com busca integrada + atalhos de raio
  assert.match(html, /id="ev-geo-combo"/);
  assert.match(html, /Região \/ estado/);
  assert.match(html, /id="ev-city-combo"/);
  assert.match(html, /Município \(com busca\)/);
  assert.match(html, /data-radius="0"[^>]*>Só a cidade<\/button>/);
  assert.match(html, /data-radius="50"[^>]*>\+50 km<\/button>/);
  assert.match(html, /data-radius="100"[^>]*>\+100 km<\/button>/);
  assert.match(html, /data-radius="200"[^>]*>\+200 km<\/button>/);

  // Atalhos de período no bloco Quando + Sem início / Sem fim
  assert.match(html, /data-preset="all"[^>]*>Tudo<\/button>/);
  assert.match(html, /data-preset="next30"[^>]*>30 dias<\/button>/);
  assert.match(html, /data-preset="next90"[^>]*>90 dias<\/button>/);
  assert.match(html, /data-preset="year"[^>]*>Ano vigente<\/button>/);
  assert.match(html, /data-preset="custom"[^>]*>Personalizado<\/button>/);
  assert.match(html, /placeholder="Sem início"/);
  assert.match(html, /placeholder="Sem fim"/);

  // Linha de filtros ativos com contagem e Limpar
  assert.match(html, /class="ev-active-bar"/);
  assert.match(html, /Ativos:/);
  assert.match(html, /id="ev-active-chips"/);
  assert.match(html, /id="ev-result-count"/);
  assert.match(html, /id="ev-reset-filters"[^>]*>Limpar<\/button>/);

  // Elementos antigos removidos
  assert.doesNotMatch(html, /class="ev-quick-bar"/);
  assert.doesNotMatch(html, /<details class="filter-panel">/);
  assert.doesNotMatch(html, /Centro do raio/);
  assert.doesNotMatch(html, /Raio \(km\)/);
  assert.doesNotMatch(html, /Filtrar cidade\.\.\./);
});

test('frontend: events.css e dashboard.js preservam caixa normal, ocultam datas técnicas e integram raio ao município', () => {
  const css = readDashboard('events.css');
  const js = readDashboard('dashboard.js');

  assert.match(css, /\.ev-group-title[\s\S]*?text-transform:\s*none;/);
  assert.match(css, /\.ev-filter-card \.ev-field[\s\S]*?text-transform:\s*none;/);
  assert.match(css, /\.ev-filter-columns[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);

  // Sentinela técnica não vai para os inputs visíveis
  assert.match(js, /function cleanDateValue/);
  assert.match(js, /if \(selectedCity && selectedRadius > 0\)/);
  assert.match(js, /p\.set\('center', selectedCity\.code\)/);
  assert.match(js, /\/api\/profile\/views/);
});
