import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../dashboard/${file}`, import.meta.url), 'utf8');

test('painéis do mapa (Top 10 e Top #1 por mídia) têm estilo em todas as páginas que os montam', () => {
  // audience-dashboard.js monta .map-5media-strip na Visão Geral e na Audiência.
  // Sem o CSS, os cards viravam botões inline sem quebra de linha, mais largos que a
  // tela, e o WebView do APK reduzia a página inteira.
  const css = read('map-panels.css');
  assert.match(css, /\.map-5media-strip\{display:grid/);
  assert.match(css, /@media\(max-width:900px\)\{[^\n]*\.map-5media-strip\{grid-template-columns:repeat\(2/);
  for (const page of ['index.html', 'audience.html']) {
    assert.match(read(page), /href="\/map-panels\.css(\?v=[^"]+)?"/, `${page} precisa carregar map-panels.css`);
  }
  assert.doesNotMatch(read('home3.css'), /\.map-5media-strip\{/, 'regras do mapa ficam só em map-panels.css');
});

test('celular: nada força a página a ficar mais larga que a tela', () => {
  const css = read('rising.css');
  // aviso de cobertura de Eventos encolhe dentro do banner
  assert.match(css, /\.ev-scope-banner > \.query-status \{\s*flex: 1 1 220px !important;/);
  // Região + Praça (Relatórios) dividem a largura do card
  assert.match(css, /\.filter-card \.filter-dual \{\s*display: grid;/);
  // mapa sem altura fixa de 592px no celular
  assert.match(css, /\.talent-home #map > svg \{\s*height: auto !important;/);
  // linhas do Panorama quebram em 2 linhas quando o card é estreito
  assert.match(css, /@container studio-bars \(max-width: 620px\)/);
});

test('Emergentes: no celular as tabelas viram cards com rótulo por campo', () => {
  const js = read('rising.js');
  // as três tabelas da tela passam por asMobileCards antes de entrar na página
  assert.equal(js.match(/append\(asMobileCards\(/g)?.length, 3);
  assert.match(js, /cell\.dataset\.label = heads\[i\]/);
  const css = read('rising.css');
  assert.match(css, /\.rising-page \.rising-table--cards thead \{\s*display: none;/);
  assert.match(css, /\.rising-page \.rising-table--cards td::before \{\s*content: attr\(data-label\);/);
});
