import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/src/database/index.mjs';
import {
  buildSerpApiLocation,
  buildGoogleEventsSerpApiUrl,
  detectPlatformFromUrl,
  googleListingExternalId,
  parseGoogleEventCity,
  parseGoogleEventDate,
  runGoogleEventsSerpApi
} from '../server/src/events-connectors-store.mjs';

function setupDb() {
  const db = openDatabase(':memory:');
  const ins = db.prepare('INSERT INTO municipalities(code,name,uf,region,lat,lon,source,version) VALUES(?,?,?,?,?,?,?,?)');
  ins.run('4106902', 'Curitiba', 'PR', 'Sul', -25.43, -49.27, 'fixture', '1');
  ins.run('4119905', 'Ponta Grossa', 'PR', 'Sul', -25.09, -50.16, 'fixture', '1');
  ins.run('3550308', 'São Paulo', 'SP', 'Sudeste', -23.55, -46.63, 'fixture', '1');
  return db;
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('helpers: plataforma pelo host, ID nativo, município do endereço e virada de ano', () => {
  assert.equal(detectPlatformFromUrl('https://bileto.sympla.com.br/event/123'), 'sympla');
  assert.equal(detectPlatformFromUrl('https://allevents.in/curitiba/x'), null);
  assert.equal(detectPlatformFromUrl('https://www.google.com/url?q=https://www.sympla.com.br/evento/x/1'), null);

  assert.equal(googleListingExternalId('sympla', 'https://www.sympla.com.br/evento/show-x/3596614?utm_source=google'), '3596614');
  assert.equal(googleListingExternalId('ticket360', 'https://www.ticket360.com.br/evento/34357/ingressos-para-corrida'), '34357');
  assert.equal(
    googleListingExternalId('eventim', 'https://www.eventim.com.br/event/abc/?affiliate=GGL'),
    googleListingExternalId('eventim', 'https://eventim.com.br/event/abc')
  );

  assert.deepEqual(parseGoogleEventCity(['Teatro Guaíra', 'R. Conselheiro Laurindo, 175 - Centro, Curitiba - PR, 80060-100']), { city: 'Curitiba', uf: 'PR' });
  assert.deepEqual(parseGoogleEventCity(['Ópera de Arame', 'Curitiba, PR, Brasil']), { city: 'Curitiba', uf: 'PR' });
  assert.equal(parseGoogleEventCity(['Pedreira Paulo Leminski']), null);

  assert.equal(parseGoogleEventDate({ start_date: '5 de jan.' }, 2026, '2026-12-04'), '2027-01-05');
  assert.equal(parseGoogleEventDate({ start_date: 'Dec 19' }, 2026, '2026-12-04'), '2026-12-19');
  assert.equal(parseGoogleEventDate({ start_date: 'Jan 5, 2026' }, 2026, '2026-12-04'), '2026-01-05');
});

test('SerpAPI Google Events: um anúncio por ticketeira, sem atribuir links desconhecidos', async () => {
  const db = setupDb();
  const fetcher = async url => {
    const q = new URL(url).searchParams.get('q');
    if (q.includes('São Paulo')) return json({ error: "Google hasn't returned any results for this query." });
    return json({
      events_results: [
        {
          title: 'Show Multi Plataforma',
          date: { start_date: '19 de dez.' },
          address: ['Teatro Guaíra', 'R. Conselheiro Laurindo, 175 - Centro, Curitiba - PR'],
          venue: { name: 'Teatro Guaíra' },
          link: 'https://www.google.com/search?q=show',
          ticket_info: [
            { source: 'Disk Ingressos', link: 'https://www.diskingressos.com.br/evento/show-multi' },
            { source: 'Sympla', link: 'https://www.sympla.com.br/evento/show-multi/3600001' },
            { source: 'Sympla', link: 'https://www.sympla.com.br/evento/show-multi/3600001?utm=x' },
            { source: 'allevents.in', link: 'https://allevents.in/curitiba/show-multi' }
          ]
        },
        {
          title: 'Festa Só Agregador',
          date: { start_date: '20 de dez.' },
          address: ['Clube', 'Curitiba - PR'],
          ticket_info: [{ source: 'allevents.in', link: 'https://allevents.in/curitiba/festa' }]
        },
        {
          title: 'Show na Cidade Vizinha',
          date: { start_date: '5 de jan.' },
          address: ['Cine Teatro Ópera', 'Ponta Grossa - PR'],
          venue: { name: 'Cine Teatro Ópera' },
          ticket_info: [{ source: 'Eventim', link: 'https://www.eventim.com.br/event/vizinha-123/' }]
        }
      ]
    });
  };

  const r = await runGoogleEventsSerpApi(db, { apiKey: 'k', cities: ['Curitiba/PR', 'São Paulo/SP', 'Curitiba/PR'] }, { fetcher, day: '2026-12-04' });

  // 2 anúncios do evento 1 (Disk + Sympla, Sympla deduplicada) + 1 Eventim; a 2ª consulta de Curitiba não duplica nada.
  assert.equal(r.imported, 3);
  assert.deepEqual(r.platformsTouched.sort(), ['diskingressos', 'eventim', 'sympla']);
  assert.equal(r.eventsWithoutPlatform, 1);
  assert.deepEqual(r.unmappedDomains, [{ domain: 'allevents.in', links: 2 }]);
  assert.equal(r.partial, false, 'busca sem resultados não é falha');
  assert.equal(r.failedCities.length, 0);

  const listings = db.prepare('SELECT l.platform_id,l.external_id,e.municipality_code,e.event_date,e.classification FROM event_listings l JOIN events e ON e.id=l.event_id ORDER BY 1').all();
  assert.equal(listings.length, 3);
  const sympla = listings.find(l => l.platform_id === 'sympla');
  assert.equal(sympla.external_id, '3600001');
  const disk = listings.find(l => l.platform_id === 'diskingressos');
  assert.equal(disk.event_date, '2026-12-19');
  const eventim = listings.find(l => l.platform_id === 'eventim');
  assert.equal(eventim.municipality_code, '4119905', 'município do endereço, não da consulta');
  assert.equal(eventim.event_date, '2027-01-05', 'janeiro observado em dezembro é do ano seguinte');
  assert.ok(listings.every(l => l.classification !== 'provided'), 'modalidade inferida não é marcada como informada pela fonte');
  // Os dois anúncios do mesmo show apontam para um único evento.
  assert.equal(db.prepare('SELECT count(DISTINCT event_id) n FROM event_listings').get().n, 2);
  db.close();
});

test('SerpAPI Google Events: cota esgotada interrompe, mas importa o que já foi coletado', async () => {
  const db = setupDb();
  let calls = 0;
  const fetcher = async () => {
    calls++;
    if (calls === 1) {
      return json({
        events_results: [
          {
            title: 'Show Antes da Cota',
            date: { start_date: '19 de dez.' },
            address: ['Teatro', 'Curitiba - PR'],
            ticket_info: [{ link: 'https://www.diskingressos.com.br/evento/antes' }]
          }
        ]
      });
    }
    return json({ error: 'Your account has run out of searches.' }, 429);
  };
  const r = await runGoogleEventsSerpApi(db, { apiKey: 'k', cities: ['Curitiba/PR', 'São Paulo/SP', 'Ponta Grossa/PR'] }, { fetcher, day: '2026-12-04' });
  assert.equal(calls, 2);
  assert.equal(r.imported, 1);
  assert.equal(r.partial, true);
  assert.match(r.summary, /interrompeu/);

  await assert.rejects(
    runGoogleEventsSerpApi(db, { apiKey: 'k', cities: ['Curitiba/PR'] }, { fetcher: async () => json({ error: 'Invalid API key.' }, 401), day: '2026-12-04' }),
    /recusou a chave/
  );
  db.close();
});

test('SerpAPI Google Events: monta URL com q, location, hl, gl, htichips, start e paginação', async () => {
  assert.equal(buildSerpApiLocation('Curitiba', 'PR'), 'Curitiba, Parana, Brazil');
  assert.equal(buildSerpApiLocation('São Paulo', 'SP'), 'Sao Paulo, Sao Paulo, Brazil');
  assert.equal(buildSerpApiLocation('Goiânia', 'GO'), 'Goiania, Goias, Brazil');

  const u = buildGoogleEventsSerpApiUrl({
    city: 'Curitiba',
    uf: 'PR',
    apiKey: 'TEST_KEY_123',
    start: 0
  });
  assert.equal(u.origin + u.pathname, 'https://serpapi.com/search.json');
  assert.equal(u.searchParams.get('engine'), 'google_events');
  assert.equal(u.searchParams.get('q'), 'shows e festas em Curitiba');
  assert.equal(u.searchParams.get('location'), 'Curitiba, Parana, Brazil');
  assert.equal(u.searchParams.get('hl'), 'pt');
  assert.equal(u.searchParams.get('gl'), 'br');
  assert.equal(u.searchParams.get('htichips'), 'date:month');
  assert.equal(u.searchParams.get('start'), '0');
  assert.equal(u.searchParams.get('api_key'), 'TEST_KEY_123');

  // Paginação: avança start=0 -> start=10 quando página 0 traz 10 eventos e para na página 1 com <10
  const db = setupDb();
  const seenUrls = [];
  const fetcher = async url => {
    const parsed = new URL(url);
    seenUrls.push(parsed);
    const start = Number(parsed.searchParams.get('start') || 0);
    if (start === 0) {
      return json({
        events_results: Array.from({ length: 10 }, (_, i) => ({
          title: `Show Pag0 #${i + 1}`,
          date: { start_date: `${10 + i} de dez.` },
          address: ['Teatro', 'Curitiba - PR'],
          ticket_info: [{ link: `https://www.diskingressos.com.br/evento/pag0-${i + 1}` }]
        }))
      });
    }
    return json({
      events_results: [
        {
          title: 'Show Pag1 #11',
          date: { start_date: '25 de dez.' },
          address: ['Teatro', 'Curitiba - PR'],
          ticket_info: [{ link: 'https://www.diskingressos.com.br/evento/pag1-11' }]
        }
      ]
    });
  };

  const r = await runGoogleEventsSerpApi(
    db,
    { apiKey: 'TEST_KEY_123', cities: ['Curitiba/PR'], maxPages: 3 },
    { fetcher, day: '2026-12-04' }
  );
  assert.equal(seenUrls.length, 2);
  assert.equal(seenUrls[0].searchParams.get('start'), '0');
  assert.equal(seenUrls[1].searchParams.get('start'), '10');
  assert.equal(seenUrls[0].searchParams.get('location'), 'Curitiba, Parana, Brazil');
  assert.equal(seenUrls[0].searchParams.get('htichips'), 'date:month');
  assert.equal(r.imported, 11);
  db.close();
});
