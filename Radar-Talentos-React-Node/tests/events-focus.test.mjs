import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/src/database/index.mjs';
import {importEvents,eventQuery,reviewArtists,classifyEvent} from '../server/src/events.mjs';
import {ticketmaster,sympla} from '../server/src/connectors.mjs';
import {runOperations,localDay,operationsStatus} from '../server/src/operations.mjs';
import {eventsOnlyConfig} from '../server/src/event-config.mjs';
import {createRadarServer} from '../server/src/app.mjs';
const setup=()=>{const db=openDatabase(':memory:');const s=db.prepare('INSERT INTO municipalities(code,name,uf,region,lat,lon,source,version) VALUES(?,?,?,?,?,?,?,?)');s.run('4106902','Curitiba','PR','Sul',-25.43,-49.27,'fixture','1');s.run('3550308','São Paulo','SP','Sudeste',-23.55,-46.63,'fixture','1');return db;};
const day=localDay(),end=new Date(Date.now()+90*864e5).toISOString().slice(0,10);
const e={external_id:'e1',title:'Show de música',venue:'Teatro da cidade',municipality_code:'4106902',event_date:end,url:'https://example.org/evento',modality_id:'shows',artists:[{name:'Atração Alfa',id:'id-a'},'Atração Beta']};
const q=(db,extra='')=>eventQuery(db,'/api/events/trends',new URLSearchParams('basis=event_date&start=1900-01-01&end=2199-12-31'+extra));
function load(db,platform,items,observed_on=day){return importEvents(db,{platform,observed_on,source:'fixture autorizada',items});}
test('ranking de artistas deriva somente de atrações explícitas e deduplica eventos',()=>{const db=setup();try{load(db,'sympla',[e,{...e,external_id:'e2',event_date:day,municipality_code:'3550308',artists:['Atração Alfa']},{...e,external_id:'e3',title:'Artista não confirmado no título',artists:undefined}]);load(db,'ticketmaster',[{...e,external_id:'other',artists:['atracao alfa']}]);const r=q(db);assert.equal(r.total,3);assert.equal(r.withArtists,2);assert.equal(r.artists[0].value,2);assert.equal(r.artists[0].cities,2);assert.equal(r.artists[0].platforms,2);assert.equal(q(db,'&center=4106902&radius=100').artists[0].value,1);assert.equal(q(db,'&artist=alfa').total,2);assert.equal(q(db,'&artist=alfa').artists.length,1);assert.equal(q(db,'&platform=ticketmaster').artists.length,1);assert.equal(q(db,'&artist=nao confirmado').total,0);assert.equal(r.items.find(x=>x.title===e.title&&x.municipality_code===e.municipality_code).sources.length,2);}finally{db.close()}});
test('revisão de atrações preservada na sincronização, sem alterar histórico de origem',()=>{const db=setup();try{load(db,'sympla',[e]);reviewArtists(db,{source:'revisão do anúncio original',items:[{platform:'sympla',external_id:'e1',artists:['Atração Gama']}]});load(db,'sympla',[{...e,artists:['Atração Beta']}]);assert.deepEqual(q(db).artists.map(a=>a.name).sort(),['Atração Beta','Atração Gama']);assert.equal(db.prepare("SELECT source_ref FROM event_listing_artists WHERE origin='reviewed'").get().source_ref,'revisão do anúncio original');assert.throws(()=>reviewArtists(db,{source:'fixture',items:[{platform:'sympla',external_id:'not-found',artists:['Inexistente']}]}));assert.equal(q(db).artists.length,2);}finally{db.close()}});
test('mudança de identidade não impede os demais anúncios na coleta automática',async()=>{const db=setup();try{load(db,'sympla',[e]);const job={id:'sympla-feed',kind:'events',provider:'sympla',adapter:'https',url:'https://example.org/feed',scope:'fixture',authorizationRef:'fixture',enabled:true};const result=await runOperations(db,{allowedHosts:['example.org'],jobs:[job]},{fetcher:async()=>new Response(JSON.stringify({platform:'sympla',observed_on:day,partial:false,items:[{...e,venue:'Local alterado'},{...e,external_id:'new',title:'Novo show',artists:['Atração Delta'] }]}))});assert.equal(result[0].state,'partial');assert.equal(result[0].records,1);assert.equal(q(db).total,2);assert.equal(eventQuery(db,'/api/events/conflicts',new URLSearchParams()).length,1);assert.equal(db.prepare('SELECT count(*) n FROM operation_event_observations').get().n,1);assert.match(operationsStatus(db).jobs[0].summary,/revisão/);}finally{db.close()}});
test('catálogo paginado, situação do anúncio e classificação mais específica',()=>{const db=setup();try{assert.equal(classifyEvent('Show de humor de um comediante'),'humor');assert.equal(classifyEvent('Corrida infantil'),'corridas');load(db,'sympla',Array.from({length:105},(_,i)=>({...e,title:'Evento '+i,external_id:String(i),status:i===0?'cancelled':'listed'})));assert.equal(q(db).total,105);assert.equal(q(db).items.length,100);assert.equal(q(db,'&offset=100').items.length,5);assert.equal(q(db,'&status=active').total,104);assert.equal(q(db,'&status=cancelled').total,1);assert.throws(()=>q(db,'&offset=-1'));}finally{db.close()}});
test('coleta Ticketmaster captura artistas estruturados e consulta estados quando a busca nacional excede limite',async()=>{const db=setup();try{const source={id:'tm-event',name:'Show musical',url:'https://example.org/event',dates:{start:{localDate:end}},_embedded:{venues:[{name:'Teatro',city:{name:'Curitiba'},state:{name:'Paraná'},country:{countryCode:'BR'}}],attractions:[{id:'tm-artist',name:'Atração Alfa'}]},classifications:[{segment:{name:'Music'},genre:{name:'Rock'}}]};const seen=[];const result=await ticketmaster(db,{tokenEnv:'TM_TEST',authorizationRef:'fixture',maxPages:1,splitByState:true},{env:{TM_TEST:'test'},day,sleep:async()=>{},fetcher:async url=>{const uf=url.searchParams.get('stateCode');seen.push(uf);return new Response(JSON.stringify({page:{totalPages:uf?(uf==='PR'?1:0):2,totalElements:1},_embedded:{events:!uf||uf==='PR'?[source]:[]}}));}});assert.equal(seen.length,28);assert.equal(new Set(seen.filter(Boolean)).size,27);assert.equal(result.items[0].artists[0].id,'tm-artist');assert.equal(result.items[0].municipality_code,'4106902');assert.equal(result.partial,false);assert.equal(result.items.length,1);}finally{db.close()}});
test('Sympla aceita identificador numérico e nome de estado sem estimar atrações pelo título',async()=>{const db=setup();try{const result=await sympla(db,{tokenEnv:'TOKEN'},{env:{TOKEN:'test'},day,fetcher:async()=>new Response(JSON.stringify({data:[{id:42,name:'Show de nome não confirmado',url:'https://example.org/42',start_date:end+'T10:00:00',private_event:0,published:1,cancelled:0,address:{name:'Local',city:'Curitiba',state:'Paraná',country:'Brasil'}}],pagination:{}}))});assert.equal(result.items[0].external_id,'42');assert.equal(result.items[0].artists,undefined);}finally{db.close()}});
test('configuração ativa só eventos e alertas, mantendo dados antigos no banco',()=>{const c=eventsOnlyConfig({jobs:[{id:'old-social',kind:'metrics',enabled:true},{id:'alert',kind:'alerts',provider:'radar',adapter:'internal',enabled:true,queries:[{network:'YouTube'}]}]});assert.equal(c.jobs.length,1);assert.deepEqual(c.jobs[0].queries,[])});
test('painel nativo e sincronização protegida: rota, autorização de origem, persistência e retorno',async()=>{const db=setup();const job={id:'feed',kind:'events',provider:'sympla',adapter:'https',url:'https://example.org/feed',scope:'fixture',authorizationRef:'fixture',enabled:true};const config={jobs:[job],allowedHosts:['example.org']};const server=createRadarServer({database:db,eventsOnly:true,syncConfig:async()=>config,syncOptions:{fetcher:async()=>new Response(JSON.stringify({platform:'sympla',observed_on:day,partial:false,items:[e]}))}});await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const base='http://127.0.0.1:'+server.address().port;assert.match(await (await fetch(base)).text(),/Ranking de artistas e atrações/);assert.equal((await fetch(base+'/dashboard.js')).status,200);assert.equal((await fetch(base+'/api/audience/status')).status,404);assert.equal((await fetch(base+'/api/operations/sync',{method:'POST',headers:{Origin:'https://example.org','X-Radar-Action':'sync'}})).status,403);assert.equal((await fetch(base+'/api/operations/sync',{method:'POST',headers:{Origin:base,'X-Radar-Action':'sync'}})).status,202);for(let i=0;i<100;i++){const s=await (await fetch(base+'/api/operations/status')).json();if(!s.syncing)break;await new Promise(r=>setTimeout(r,10));}const state=await (await fetch(base+'/api/operations/status')).json();assert.equal(state.lastSync.runs[0].state,'success');assert.equal(q(db).total,1);}finally{await new Promise(r=>server.close(r));db.close()}});

test('revisão explícita aceita mudança de data com rastreabilidade e cadastro por cidade e UF',()=>{const db=setup();try{load(db,'sympla',[e]);const changed={...e,municipality_code:undefined,city:'Curitiba',uf:'PR',event_date:day};assert.throws(()=>load(db,'sympla',[changed]),/Identidade alterada/);importEvents(db,{platform:'sympla',observed_on:day,source:'revisão autorizada',items:[changed]},null,{acceptChanges:true});assert.equal(q(db).total,1);assert.equal(q(db).items[0].event_date,day);assert.equal(db.prepare('SELECT count(*) n FROM event_listing_revisions').get().n,1);}finally{db.close()}});

test('Cockpit Ticketeiras v2: choque de datas (/api/events/date-check), match Radar 360°, lacunas por praça, importação CSV/JSON e resolução de conflitos', async () => {
  const db = setup();
  db.prepare('INSERT INTO municipalities(code,name,uf,region,lat,lon,source,version) VALUES(?,?,?,?,?,?,?,?)')
    .run('4125506', 'São José dos Pinhais', 'PR', 'Sul', -25.53, -49.2, 'fixture', '1');
  db.prepare("INSERT INTO talents(id,name,entity_type,blocked) VALUES('t-gusttavo','Gusttavo Lima','person',0)").run();

  const server = createRadarServer({ database: db, eventsOnly: true, combinedDashboard: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  try {
    // 1. Download do modelo CSV oficial
    const tplRes = await fetch(base + '/api/events/template.csv');
    assert.equal(tplRes.status, 200);
    const tplText = await tplRes.text();
    assert.match(tplText, /platform,external_id,title,venue,city,uf,event_date,url/);

    // 2. Importação direta por CSV (Disk Ingressos) com preço, artista do Radar e cidade vizinha no raio
    const csvPayload = [
      'platform,external_id,title,venue,city,uf,event_date,url,modality_id,artists,status,price_info',
      'diskingressos,di-1,Gusttavo Lima — Embaixador em Curitiba,Arena da Baixada,Curitiba,PR,2026-12-19,https://www.diskingressos.com.br/ev/di-1,shows,Gusttavo Lima,listed,A partir de R$ 120',
      'diskingressos,di-2,Festival Sertanejo de Verão,Teatro Positivo,Curitiba,PR,2026-12-19,https://www.diskingressos.com.br/ev/di-2,shows,Dupla Concorrente,listed,A partir de R$ 80',
      'diskingressos,di-3,Noite de Stand-up Regional,Teatro Municipal,São José dos Pinhais,PR,2026-12-21,https://www.diskingressos.com.br/ev/di-3,humor,Comediante Local,listed,R$ 60'
    ].join('\n');

    const impRes = await fetch(base + '/api/events/import-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'diskingressos', observed_on: '2026-12-03', csv: csvPayload })
    });
    assert.equal(impRes.status, 200);
    const impBody = await impRes.json();
    assert.equal(impBody.ok, true);
    assert.equal(impBody.imported, 3);
    assert.equal(impBody.conflicts, 0);

    // 3. Trends retorna match 360°, preço persistido, hotDatesCount e lacunas de mercado por praça
    const trRes = await fetch(base + '/api/events/trends?basis=event_date&start=1900-01-01&end=2199-12-31');
    assert.equal(trRes.status, 200);
    const tr = await trRes.json();
    assert.equal(tr.total, 3);
    assert.equal(tr.hotDatesCount, 1);
    assert.equal(tr.matchedArtistsCount, 1);
    const gl = tr.artists.find(a => a.name === 'Gusttavo Lima');
    assert.ok(gl?.matchedInRadar);
    assert.equal(gl.talentId, 't-gusttavo');
    assert.equal(gl.radarUrl, '/?talent=t-gusttavo');
    const glItem = tr.items.find(x => x.title.includes('Embaixador'));
    assert.equal(glItem.ticketPriceInfo, 'A partir de R$ 120');
    const curGap = tr.marketGaps.find(g => g.code === '4106902');
    assert.ok(curGap);
    assert.ok(curGap.missingModalities.includes('Humor / Stand-up'));

    // 4. Agenda de ticketeiras por artista (/api/events/artist-agenda)
    const agRes = await fetch(base + '/api/events/artist-agenda?talent=t-gusttavo');
    assert.equal(agRes.status, 200);
    const ag = await agRes.json();
    assert.equal(ag.total, 1);
    assert.equal(ag.items[0].city, 'Curitiba/PR');

    // 5. Verificador de choque de datas (/api/events/date-check): congestionada vs livre
    const clashBusy = await (await fetch(base + '/api/events/date-check?city=4106902&date=2026-12-19&window=7&radius=80')).json();
    assert.equal(clashBusy.verdict, 'congestionada');
    assert.equal(clashBusy.counts.sameDay, 2);
    assert.equal(clashBusy.counts.nearbyRadius, 1);

    const clashFree = await (await fetch(base + '/api/events/date-check?city=3550308&date=2027-03-10&window=7&radius=80')).json();
    assert.equal(clashFree.verdict, 'livre');
    assert.equal(clashFree.counts.totalWindow, 0);

    // 6. Conflito de remarcação gerado e aprovado pela API /api/events/conflicts/resolve
    const conflictRes = await fetch(base + '/api/events/import-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        platform: 'diskingressos',
        observed_on: '2026-12-04',
        items: [{
          external_id: 'di-1',
          title: 'Gusttavo Lima — Embaixador em Curitiba (Nova Data)',
          venue: 'Arena da Baixada',
          city: 'Curitiba',
          uf: 'PR',
          event_date: '2026-12-26',
          url: 'https://www.diskingressos.com.br/ev/di-1',
          modality_id: 'shows'
        }]
      })
    });
    const conflictBody = await conflictRes.json();
    assert.equal(conflictBody.conflicts, 1);

    const pendingConflicts = await (await fetch(base + '/api/events/conflicts')).json();
    assert.equal(pendingConflicts.length, 1);

    const approveRes = await fetch(base + '/api/events/conflicts/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform_id: 'diskingressos', external_id: 'di-1', action: 'approve' })
    });
    assert.equal(approveRes.status, 200);
    assert.equal((await (await fetch(base + '/api/events/conflicts')).json()).length, 0);
  } finally {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    db.close();
  }
});
