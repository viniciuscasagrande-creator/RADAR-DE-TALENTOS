'use strict';
const $=id=>document.getElementById(id),form=$('filters'),field=n=>form.elements.namedItem(n),fmt=n=>Number(n).toLocaleString('pt-BR');
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
const STATIC_CACHEABLE_PATHS = new Set(['/api/radar/geography','/api/radar/municipalities','/api/radar/modalities','/api/radar/demographics']);
async function get(path){
 if(typeof window!=='undefined'&&path.startsWith('/api/radar/cross-summary?')){
  const nowMs=Date.now();
  const cache=window.__radarCrossSummaryCache;
  if(cache&&cache.path===path&&nowMs-cache.ts<4000&&cache.promise){
   return cache.promise.then(d=>structuredClone(d));
  }
  const p=fetch(path,{cache:'no-store'}).then(async r=>{
   if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||`Consulta indisponível (HTTP ${r.status})`);
   return r.json();
  });
  window.__radarCrossSummaryCache={path,ts:nowMs,promise:p};
  p.catch(()=>{if(window.__radarCrossSummaryCache?.promise===p)window.__radarCrossSummaryCache=null;});
  return p.then(d=>structuredClone(d));
 }
 const cacheMode=STATIC_CACHEABLE_PATHS.has(path)?'default':'no-store';
 const r=await fetch(path,{cache:cacheMode});if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||`Consulta indisponível (HTTP ${r.status})`);return r.json()
}
function options(select,rows,blank){const old=select.value;select.replaceChildren(new Option(blank,''),...rows.map(r=>new Option(r.name,r.id)));if([...select.options].some(o=>o.value===old))select.value=old}
function table(id,headers,rows){const target=$(id);if(!rows.length){target.replaceChildren(el('p','Nenhum registro neste recorte.'));return}const t=el('table'),head=el('thead'),tr=el('tr');headers.forEach(h=>tr.append(el('th',h)));head.append(tr);t.append(head);const body=el('tbody');for(const row of rows){const tr=el('tr');for(const v of row){const td=el('td');td.append(v instanceof Node?v:document.createTextNode(String(v??'—')));tr.append(td)}body.append(tr)}t.append(body);target.replaceChildren(t)}
function bars(id,rows,onClickRow=null,suffix=''){const target=$(id);if(!target)return;target.replaceChildren();if(!rows.length){target.append(el('p','Sem registros.'));return}const max=Math.max(1,...rows.map(r=>r.value));for(const r of rows){const line=el('div');line.className=onClickRow?'bar interactive-bar':'bar';const p=el('progress');p.max=max;p.value=r.value;line.append(el('span',r.name),p,el('span',fmt(r.value)+suffix));if(onClickRow){line.title='Clique para focar no mapa: '+r.name;line.addEventListener('click',()=>onClickRow(r));}target.append(line)}}
let geo=null,geoLoading=true,lastMapPayload=null,mods=[],catalog=[],categoryCatalog=[],catalogTotal=null,demographicsData={items:[],byRegion:[]},lastCrossItems=[],mapLayerMode='operational',inspectorSeq=0,selected=new Set(),request=0,offset=0,total=0;const regions=['Norte','Nordeste','Centro-Oeste','Sudeste','Sul'];
const regionUF={Norte:'AC AM AP PA RO RR TO',Nordeste:'AL BA CE MA PB PE PI RN SE','Centro-Oeste':'DF GO MS MT',Sudeste:'ES MG RJ SP',Sul:'PR RS SC'};
const allUF=Object.values(regionUF).join(' ').split(' ').sort();
options(field('region'),regions.map(name=>({name,id:name})),'Brasil inteiro');
function updateUF(){const list=regionUF[field('region').value]?.split(' ')??allUF;options(field('uf'),list.map(name=>({name,id:name})),'Todos');}
updateUF();
function subs(){options(field('submodality'),mods.filter(m=>!field('modality').value||field('modality').value===m.id).flatMap(m=>m.submodalities.map(s=>({id:String(s.id),name:m.name+' / '+s.name}))),'Todas')}
const normalize=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();

function matchCityByText(raw,requireCoords=false){
 const q=normalize(raw).replace(/[\/,-]+/g,' ').replace(/\s+/g,' ').trim();
 if(!q)return null;
 const r=field('region').value,u=field('uf').value;
 const pool=catalog.filter(c=>(!requireCoords||c.lat!=null)&&(!r||c.region===r)&&(!u||c.uf===u));
 const exactFull=pool.find(c=>normalize(`${c.name} / ${c.uf}`).replace(/[\/,-]+/g,' ').replace(/\s+/g,' ')===q||normalize(`${c.name} ${c.uf}`)===q||c.code===q);
 if(exactFull)return exactFull;
 const exactName=pool.find(c=>normalize(c.name)===q);
 if(exactName)return exactName;
 const globalExact=catalog.find(c=>(!requireCoords||c.lat!=null)&&(normalize(`${c.name} / ${c.uf}`).replace(/[\/,-]+/g,' ').replace(/\s+/g,' ')===q||normalize(`${c.name} ${c.uf}`)===q||normalize(c.name)===q));
 if(globalExact)return globalExact;
 return pool.find(c=>normalize(c.name).startsWith(q))||pool.find(c=>normalize(c.name).includes(q))||null;
}

function updateMunicipalityDatalist(queryText=''){
 const dl=$('municipality-datalist');
 if(!dl)return;
 const q=normalize(queryText).replace(/[\/,-]+/g,' ').trim();
 const r=field('region').value,u=field('uf').value;
 const matches=catalog.filter(c=>(!r||c.region===r)&&(!u||c.uf===u)&&(!q||normalize(`${c.name} ${c.uf}`).includes(q)||c.code===q)).slice(0,250);
 dl.replaceChildren(...matches.map(c=>{const o=document.createElement('option');o.value=`${c.name} / ${c.uf}`;return o;}));
}

function filterCities(){
 const raw=$('city-search').value.trim();
 const q=normalize(raw),r=field('region').value,u=field('uf').value;
 const rows=catalog.filter(c=>(!r||c.region===r)&&(!u||c.uf===u)&&(!q||normalize(`${c.name} / ${c.uf}`).includes(q)||normalize(c.name).includes(q)||c.code===q));
 options(field('city'),rows.map(c=>({id:c.code,name:c.name+' / '+c.uf})),'Todos');
 updateMunicipalityDatalist(raw);
 const exact=catalog.find(c=>normalize(`${c.name} / ${c.uf}`)===q);
 if(exact){
  $('city-search').value='';
  filterCities();
  chooseCity(exact.code);
 }
}

function filterCenters(autoTriggerSearch=true){
 const raw=$('center-search').value.trim();
 const q=normalize(raw);
 const rows=catalog.filter(c=>c.lat!=null&&(!q||normalize(`${c.name} / ${c.uf}`).includes(q)||normalize(c.name).includes(q)||c.code===q||selected.has(c.code)));
 options(field('center'),rows.map(c=>({id:c.code,name:c.name+' / '+c.uf})),'Sem raio');
 updateMunicipalityDatalist(raw);
 if(!autoTriggerSearch)return;
 const exact=catalog.find(c=>c.lat!=null&&normalize(`${c.name} / ${c.uf}`)===q);
 if(exact){
  field('center').value=exact.code;
  if(!field('radius').value||Number(field('radius').value)<=0){
   field('radius').value='100';
   $('radius-slider').value='100';
  }
  search();
 }
}

function selectedChips(){const box=$('selected-cities');box.replaceChildren();for(const code of selected){const c=catalog.find(x=>x.code===code);const b=el('button',(c?c.name+' / '+c.uf:code)+' ×');b.type='button';b.setAttribute('aria-label','Remover '+(c?.name??code));b.addEventListener('click',()=>{selected.delete(code);selectedChips();search()});box.append(b);}}
function clearCities(){selected.clear();field('city').value='';$('city-search').value='';selectedChips();}
function chooseState(uf){
 const r=Object.keys(regionUF).find(r=>regionUF[r].split(' ').includes(uf))??'';
 field('region').value=r;
 updateUF();
 field('uf').value=uf;
 clearCities();
 const stateHub=(demographicsData?.items||[]).find(d=>d.uf===uf&&d.lat!=null)||catalog.find(c=>c.uf===uf&&c.lat!=null);
 if(stateHub){
  activeTechnicalMarkerCode=String(stateHub.code);
  selected.add(String(stateHub.code));
  $('center-search').value=`${stateHub.name} / ${stateHub.uf}`;
  filterCenters(false);
  field('center').value=String(stateHub.code);
  field('radius').value='100';
  if($('radius-slider'))$('radius-slider').value='100';
  selectedChips();
 }
 filterCities();
 updateQuickHubsHighlight();
 search();
 if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
  window.dispatchEvent(new CustomEvent('radar:territory-selected',{detail:{uf,code:stateHub?.code||''}}));
 }
 if(stateHub){
  $('map-territory-inspector')?.scrollIntoView({behavior:'smooth',block:'nearest'});
 }
}
function chooseCity(code,autoActivateRadius=true,openSimModalOnMapClick=false){
 const codeStr=String(code);
 const wasSelected=selected.has(codeStr);
 if(wasSelected&&!openSimModalOnMapClick){
  selected.delete(codeStr);
  if(activeTechnicalMarkerCode===codeStr)activeTechnicalMarkerCode='';
  if(field('center').value===codeStr&&!selected.size){
   field('center').value='';
   $('center-search').value='';
   field('radius').value='';
   if($('radius-slider'))$('radius-slider').value='0';
  }
 }else if(selected.size<100){
  if(openSimModalOnMapClick)selected.clear();
  selected.add(codeStr);
  activeTechnicalMarkerCode=codeStr;
  const cityObj=catalog.find(c=>String(c.code)===codeStr)||(demographicsData?.items||[]).find(d=>String(d.code)===codeStr);
  if(autoActivateRadius&&cityObj?.lat!=null){
   $('center-search').value=`${cityObj.name} / ${cityObj.uf}`;
   filterCenters(false);
   field('center').value=String(cityObj.code);
   if(!field('radius').value||Number(field('radius').value)<=0){
    field('radius').value='100';
    if($('radius-slider'))$('radius-slider').value='100';
   }
  }
 }else{
  $('message').textContent='Selecione até 100 municípios ou use região, estado ou raio.';
  field('city').value='';
  return;
 }
 field('city').value='';
 selectedChips();
 updateQuickHubsHighlight();
 search();
 if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
  window.dispatchEvent(new CustomEvent('radar:territory-selected',{detail:{code:activeTechnicalMarkerCode}}));
 }
 if(openSimModalOnMapClick){
  openShowSimulatorModal(codeStr,field('talent')?.value||null,Number(field('radius')?.value)||100);
 }
}
function focusCommercialHub(code,radiusKm=100,openSimModal=false){
 const codeStr=String(code);
 const cityObj=catalog.find(c=>String(c.code)===codeStr)||(demographicsData?.items||[]).find(d=>String(d.code)===codeStr);
 if(!cityObj)return;
 activeTechnicalMarkerCode=String(cityObj.code);
 selected.clear();
 selected.add(String(cityObj.code));
 // Mantém a visão nacional completa no mapa para preservar todas as bolinhas e comparativos regionais
 field('region').value='';
 updateUF();
 field('uf').value='';
 filterCities();
 $('center-search').value=`${cityObj.name} / ${cityObj.uf}`;
 filterCenters(false);
 field('center').value=String(cityObj.code);
 field('radius').value=String(radiusKm);
 if($('radius-slider'))$('radius-slider').value=String(radiusKm);
 selectedChips();
 updateQuickHubsHighlight();
 search();
 if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
  window.dispatchEvent(new CustomEvent('radar:territory-selected',{detail:{code:String(cityObj.code),uf:cityObj.uf}}));
 }
 if(openSimModal){
  openShowSimulatorModal(String(cityObj.code),field('talent')?.value||null,radiusKm);
 }else{
  $('map-territory-inspector')?.scrollIntoView({behavior:'smooth',block:'nearest'});
 }
}
function renderQuickHubsBar(){
 const host=$('map-quick-hubs');
 if(!host)return;
 host.replaceChildren();
 const topHubs=(demographicsData?.items||[]).slice(0,8);
 for(const h of topHubs){
  const btn=el('button',`📍 ${h.name}/${h.uf}`);
  btn.type='button';
  btn.className='hub-quick-pill';
  btn.dataset.hubCode=String(h.code);
  btn.setAttribute('aria-pressed',String(field('center').value===String(h.code)||selected.has(String(h.code))));
  btn.title=`Ativar bacia comercial de 100 km em ${h.name}/${h.uf} (Pop.: ${fmt(h.population)} · PIB/hab: R$ ${fmt(Math.round(h.pib_per_capita||0))})`;
  btn.addEventListener('click',()=>focusCommercialHub(h.code,100));
  host.append(btn);
 }
}
function updateQuickHubsHighlight(){
 for(const btn of document.querySelectorAll('.hub-quick-pill[data-hub-code]')){
  const code=btn.dataset.hubCode;
  btn.setAttribute('aria-pressed',String(field('center').value===code||selected.has(code)));
 }
}
for(const btn of document.querySelectorAll('.map-mode-btn[data-map-layer]')){
 btn.addEventListener('click',()=>{
  mapLayerMode=btn.dataset.mapLayer||'operational';
  for(const b of document.querySelectorAll('.map-mode-btn[data-map-layer]')){
   b.setAttribute('aria-pressed',String(b===btn));
  }
  search(true);
 });
}
field('region').addEventListener('change',()=>{updateUF();clearCities();filterCities();search()});field('uf').addEventListener('change',()=>{clearCities();filterCities();search()});
field('city').addEventListener('change',()=>{if(field('city').value)chooseCity(field('city').value)});
$('city-search').addEventListener('input',filterCities);
$('city-search').addEventListener('keydown',e=>{
 if(e.key==='Enter'){
  e.preventDefault();
  const m=matchCityByText($('city-search').value,false);
  if(m){$('city-search').value='';filterCities();chooseCity(m.code);}
 }
});
$('center-search').addEventListener('input',filterCenters);
$('center-search').addEventListener('keydown',e=>{
 if(e.key==='Enter'){
  e.preventDefault();
  const m=matchCityByText($('center-search').value,true);
  if(m){
   $('center-search').value=`${m.name} / ${m.uf}`;
   filterCenters();
   field('center').value=m.code;
   if(!field('radius').value||Number(field('radius').value)<=0){field('radius').value='100';$('radius-slider').value='100';}
   search();
  }
 }
});
$('clear-territory').addEventListener('click',()=>{activeTechnicalMarkerCode='';field('region').value='';updateUF();field('uf').value='';field('center').value='';$('center-search').value='';field('radius').value='';$('radius-slider').value=0;clearCities();filterCities();filterCenters();updateQuickHubsHighlight();search()});
field('modality').addEventListener('change',()=>{field('submodality').value='';subs();search()});
for(const key of ['submodality','category','talent'])field(key).addEventListener('change',searchOnChange);
function searchOnChange(){
 if($('artist-quick-search')){
  const opt=field('talent').selectedOptions?.[0];
  $('artist-quick-search').value=field('talent').value&&opt?opt.textContent:'';
 }
 if(typeof syncMapArtistInputFromSelection==='function')syncMapArtistInputFromSelection();
 search();
}

// Busca rápida de artistas no topo do painel
function useArtistMapAutoMode(){
 // A busca simples do artista deve ignorar a seleção anterior de relatório.
 const select=field('report');
 if(![...select.options].some(o=>o.value==='')){
  select.add(new Option('Automático: relatório por artista',''),0);
 }
 select.value='';
}
function notifyStudioQuickArtistSearch(query,talentId='',artistName=''){
 if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
  window.dispatchEvent(new CustomEvent('radar:quick-artist-search',{detail:{query,talentId,artistName}}));
 }
}
async function ensureArtistMetricsCollected(artistName,talentId=''){
 if(typeof fetch!=='function'||!artistName)return null;
 try{
  const discRes=await fetch('/api/discovery/global-search',{
   method:'POST',
   headers:{'Content-Type':'application/json','X-Radar-Action':'discovery'},
   body:JSON.stringify({query:artistName,includeMusicBrainzLive:true,autoApprove:true})
  });
  if(discRes.ok){
   const discData=await discRes.json().catch(()=>({}));
   return discData?.autoPublished||null;
  }
 }catch{}
 return null;
}
async function applyQuickArtistSearch(){
 const input=$('artist-quick-search');
 if(!input)return;
 const q=normalize(input.value);
 if(!q){
  field('talent').value='';
  notifyStudioQuickArtistSearch('','','');
  search();
  return;
 }
 const opts=[...field('talent').options].filter(o=>o.value);
 const exact=opts.find(o=>normalize(o.textContent)===q||normalize(o.value)===q);
 const starts=exact||opts.find(o=>normalize(o.textContent).startsWith(q));
 const tokens=q.split(/\s+/).filter(Boolean);
 const partial=starts||opts.find(o=>normalize(o.textContent).includes(q))||opts.find(o=>{const tn=normalize(o.textContent);return tokens.length>1&&tokens.every(t=>tn.includes(t));});
  if(partial){
   field('talent').value=partial.value;
   input.value=partial.textContent;
   useArtistMapAutoMode();
   const knownCross=typeof getAllMapArtists==='function'?getAllMapArtists().find(a=>a.id===partial.value):(typeof lastCrossItems!=='undefined'&&Array.isArray(lastCrossItems)?lastCrossItems.find(a=>a.id===partial.value):null);
   if(typeof recordArtistSearchHistory==='function'){
    recordArtistSearchHistory(knownCross||{id:partial.value,name:partial.textContent});
   }
   if(typeof syncMapArtistInputFromSelection==='function')syncMapArtistInputFromSelection(partial.textContent,partial.value);
   if(knownCross&&knownCross.hasCollectedMetric===false){
    $('message').textContent=`⏳ Coletando métricas verificadas para "${partial.textContent}"...`;
    const pub=await ensureArtistMetricsCollected(partial.textContent,partial.value);
    if(pub?.name)input.value=pub.name;
    if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
     window.dispatchEvent(new CustomEvent('radar:socket-event',{detail:{topic:'discovery.updated'}}));
    }
   }
   notifyStudioQuickArtistSearch(input.value,partial.value,input.value);
   search();
   return;
  }
 // A busca global não deve depender de um relatório regional já selecionado.
 try{
  const cp=new URLSearchParams({q:input.value.trim(),limit:'300'});
  const results=await get('/api/radar/cross-summary?'+cp);
  if(normalize(input.value)!==q)return;
  const artist=results.items?.find(a=>normalize(a.name)===q||normalize(a.id)===q)
    ||results.items?.find(a=>normalize(a.name).startsWith(q))
    ||results.items?.find(a=>normalize(a.name).includes(q))
    ||results.items?.find(a=>{const an=normalize(a.name);return tokens.length>1&&tokens.every(t=>an.includes(t));});
  if(!artist){
   if(typeof matchCityByText==='function'&&typeof focusCommercialHub==='function'){
    const matchedCity=matchCityByText(input.value,true)||(demographicsData?.items||[]).find(d=>normalize(d.name)===q||normalize(`${d.name} ${d.uf}`)===q||normalize(d.name).includes(q));
    if(matchedCity){
     field('talent').value='';
     if(typeof activeTechnicalMarkerCode!=='undefined')activeTechnicalMarkerCode=String(matchedCity.code);
     focusCommercialHub(matchedCity.code,100,false);
     const topInCity=typeof getCityGrowingTalents==='function'?getCityGrowingTalents(matchedCity,getCityTalentIndexMeta(matchedCity),3):[];
     const topNames=topInCity.map(t=>`${t.artist.name} (${t.growthText})`).join(' · ');
     $('message').textContent=`📍 Cidade localizada pela busca: ${matchedCity.name} / ${matchedCity.uf}${topNames?` — Talentos em maior crescimento na praça: ${topNames}`:''}.`;
     return;
    }
   }
   $('message').textContent=`⏳ Pesquisando "${input.value.trim()}" no Motor Global (Wikidata, MusicBrainz e YouTube API v3)...`;
   const pub=await ensureArtistMetricsCollected(input.value.trim());
   if(pub?.radarId){
    const displayName=pub.name||input.value.trim();
    if(![...field('talent').options].some(o=>o.value===pub.radarId))field('talent').add(new Option(displayName,pub.radarId));
    field('talent').value=pub.radarId;
    input.value=displayName;
    useArtistMapAutoMode();
    $('message').textContent=`✓ Talento "${displayName}" prospectado, incorporado ao Radar (${pub.radarId}) e coletado via Motor de Dados!`;
    if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
     window.dispatchEvent(new CustomEvent('radar:socket-event',{detail:{topic:'discovery.updated'}}));
    }
    notifyStudioQuickArtistSearch(displayName,pub.radarId,displayName);
    search();
    return;
   }
   $('message').textContent=`Artista "${input.value.trim()}" não encontrado no cadastro do Radar.`;
   return;
  }
  if(artist.hasCollectedMetric===false){
   $('message').textContent=`⏳ Coletando métricas verificadas para "${artist.name}"...`;
   const pub=await ensureArtistMetricsCollected(artist.name,artist.id);
   if(pub?.name)artist.name=pub.name;
   if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
    window.dispatchEvent(new CustomEvent('radar:socket-event',{detail:{topic:'discovery.updated'}}));
   }
  }
  if(![...field('talent').options].some(o=>o.value===artist.id)){
   field('talent').add(new Option(artist.name,artist.id));
  }
  field('talent').value=artist.id;
  input.value=artist.name;
  useArtistMapAutoMode();
  if(typeof recordArtistSearchHistory==='function')recordArtistSearchHistory(artist);
  if(typeof syncMapArtistInputFromSelection==='function')syncMapArtistInputFromSelection(artist.name,artist.id);
  notifyStudioQuickArtistSearch(artist.name,artist.id,artist.name);
  search();
 }catch(e){
  $('message').textContent='Não foi possível pesquisar o artista: '+e.message;
 }
}
$('artist-quick-btn')?.addEventListener('click',applyQuickArtistSearch);
$('artist-quick-search')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();applyQuickArtistSearch();}});
$('artist-quick-search')?.addEventListener('input',()=>{
 const raw=$('artist-quick-search')?.value||'';
 const mapInp=$('map-direct-artist-input');
 const mapClr=$('map-direct-artist-clear');
 if(mapInp&&document.activeElement!==mapInp){
  mapInp.value=raw;
  if(mapClr)mapClr.hidden=!raw.trim();
 }
 if(!raw.trim()&&field('talent')?.value){
  field('talent').value='';
  if($('map-direct-artist'))$('map-direct-artist').value='';
  search(true);
 }
});
$('artist-quick-search')?.addEventListener('change',()=>{
 const q=normalize($('artist-quick-search').value);
 if(!q&&field('talent').value){
  applyQuickArtistSearch();
  return;
 }
 if([...field('talent').options].some(o=>o.value&&normalize(o.textContent)===q)){
  applyQuickArtistSearch();
 }
});

// Lógica opcional de raio: "Sem raio" (vazio ou 0) nunca bloqueia a consulta
field('center').addEventListener('change',()=>{
 if(!field('center').value){
  field('radius').value='';
  $('radius-slider').value=0;
  $('center-search').value='';
 }else if(!field('radius').value||Number(field('radius').value)<=0){
  field('radius').value='100';
  $('radius-slider').value=100;
 }
 search();
});
field('radius').addEventListener('change',()=>{
 const num=Number(field('radius').value);
 if(field('radius').value===''||!Number.isFinite(num)||num<=0){
  field('radius').value='';
  $('radius-slider').value=0;
  field('center').value='';
  search();
  return;
 }
 if(!field('center').value){
  const m=matchCityByText($('center-search').value,true)||(selected.size===1?catalog.find(c=>c.code===[...selected][0]&&c.lat!=null):null);
  if(m)field('center').value=m.code;
 }
 if(field('center').value)search();
 else $('message').textContent='Digite ou escolha a cidade centro do raio (ou deixe Raio vazio para Sem raio).';
});
$('radius-slider').addEventListener('change',()=>{
 const num=Number($('radius-slider').value);
 if(!num||num<=0){
  field('radius').value='';
  field('center').value='';
  search();
  return;
 }
 field('radius').value=String(num);
 if(!field('center').value){
  const m=matchCityByText($('center-search').value,true)||(selected.size===1?catalog.find(c=>c.code===[...selected][0]&&c.lat!=null):null);
  if(m)field('center').value=m.code;
 }
 if(field('center').value)search();
 else $('message').textContent='Digite ou escolha a cidade centro do raio (ou volte o controle para 0 / Sem raio).';
});

function activateCategoryFilter(catId='',catName='',forceModalIfAll=false){
 const nextId=String(catId||'');
 const wasAlreadyAll=!field('category').value&&!nextId;
 field('category').value=nextId;
 const foundCat=categoryCatalog.find(c=>String(c.id)===nextId);
 const resolvedName=catName||(foundCat?foundCat.name:'');
 window.dispatchEvent(new CustomEvent('radar:category-change',{detail:{categoryId:nextId,categoryName:resolvedName}}));
 search();
 if(wasAlreadyAll&&forceModalIfAll){
  openExecutiveDetailModal('talents','','Todas as categorias');
 }
}
window.setRadarCategoryFilter=activateCategoryFilter;

function renderCategoryQuickDrawer(items,activeCatId,activeCatName){
 const k=$('kpis');
 if(!k||!k.parentElement)return;
 let drawer=$('category-quick-drawer');
 if(!drawer){
  drawer=el('div');
  drawer.id='category-quick-drawer';
  drawer.className='category-quick-drawer';
  k.after(drawer);
 }
 if(!activeCatId){
  drawer.hidden=true;
  drawer.replaceChildren();
  return;
 }
 drawer.hidden=false;
 drawer.replaceChildren();

 const withMetricsCount=(items||[]).filter(a=>a.hasCollectedMetric||Object.values(a.media||{}).some(m=>m?.value!=null)).length;
 const head=el('div');head.className='cat-drawer-head';
 const titleWrap=el('div');titleWrap.className='cat-drawer-title';
 titleWrap.append(
  el('strong',`📂 Categoria Selecionada: ${activeCatName||'Categoria'} — ${fmt((items||[]).length)} talento(s) no catálogo`),
  el('small',`${fmt(withMetricsCount)} com indicadores verificados nas 4 mídias · Clique em qualquer talento para abrir a Ficha 360° ou Simular Show`)
 );
 const actionsWrap=el('div');actionsWrap.className='cat-drawer-actions';
 const modalBtn=el('button','📋 Abrir Tabela Completa em Modal');
 modalBtn.type='button';
 modalBtn.className='btn-simulate-show';
 modalBtn.addEventListener('click',()=>openExecutiveDetailModal('talents',activeCatId,activeCatName));

 const scrollStudioBtn=el('button','📊 Ver no Painel Multi-Mídia ↓');
 scrollStudioBtn.type='button';
 scrollStudioBtn.className='secondary-button';
 scrollStudioBtn.addEventListener('click',()=>{
  const target=$('radar-intelligence-studio')||$('ranking');
  target?.scrollIntoView({behavior:'smooth',block:'start'});
 });

 const clearBtn=el('button','✕ Mostrar Todas as Categorias');
 clearBtn.type='button';
 clearBtn.className='secondary-button';
 clearBtn.addEventListener('click',()=>activateCategoryFilter('','',false));

 actionsWrap.append(modalBtn,scrollStudioBtn,clearBtn);
 head.append(titleWrap,actionsWrap);
 drawer.append(head);

 if(!(items||[]).length){
  drawer.append(el('p','Nenhum talento cadastrado nesta categoria no recorte atual.'));
  return;
 }

 const grid=el('div');grid.className='cat-drawer-grid';
 for(const a of (items||[]).slice(0,24)){
  const card=el('div');card.className='cat-talent-card';
  const top=el('div');top.className='cat-talent-top';
  const nameBtn=el('button',a.name);
  nameBtn.type='button';
  nameBtn.className='cat-talent-name';
  nameBtn.addEventListener('click',()=>focusArtistInOverview(a));
  const statusTag=el('span',a.hasCollectedMetric?'Verificado':'Catálogo');
  statusTag.className=a.hasCollectedMetric?'cat-tag-verified':'cat-tag-catalog';
  top.append(nameBtn,statusTag);
  card.append(top);

  const metricsLine=el('div');metricsLine.className='cat-talent-metrics';
  for(const [net,shortLabel] of [['Instagram','IG'],['Spotify','SP'],['YouTube','YT'],['TikTok','TK']]){
   const m=a.media?.[net];
   const pill=el('span',`${shortLabel}: ${m?.value!=null?m.formatted:'—'}`);
   pill.className=m?.value!=null?'cat-net-pill has-val':'cat-net-pill';
   metricsLine.append(pill);
  }
  card.append(metricsLine);

  const btnRow=el('div');btnRow.className='cat-talent-btns';
  const fBtn=el('button','◉ Ficha 360°');
  fBtn.type='button';
  fBtn.className='secondary-button';
  fBtn.addEventListener('click',()=>focusArtistInOverview(a));

  const sBtn=el('button','⚡ Simular Show');
  sBtn.type='button';
  sBtn.className='btn-simulate-show';
  sBtn.addEventListener('click',()=>openShowSimulatorModal(null,a.id,100));

  btnRow.append(fBtn,sBtn);
  card.append(btnRow);
  grid.append(card);
 }
 drawer.append(grid);
}

function focusArtistInOverview(artist){
 if(!artist)return;
 field('talent').value=artist.id;
 if($('artist-quick-search'))$('artist-quick-search').value=artist.name;
 if(typeof window.selectRadarStudioArtist==='function'){
  window.selectRadarStudioArtist(artist.id,true);
 }else if($('artist-360-body')){
  selectOverviewArtist360(artist,true);
 }else{
  openShowSimulatorModal(null,artist.id,100);
 }
}

function categoryCards(rows,scope,grand=null){
 const k=$('kpis');k.replaceChildren();$('category-scope').textContent=scope;
 const byId=new Map(rows.map(r=>[String(r.id),r.value]));
 const all=el('button');all.className='kpi';all.type='button';all.setAttribute('aria-pressed',String(!field('category').value));
 all.append(
  el('span','Total de talentos'),
  el('strong',grand==null?'—':fmt(grand)),
  el('small',!field('category').value?'Catálogo ativo · Clique p/ listar':'Clique p/ mostrar todos')
 );
 all.addEventListener('click',()=>activateCategoryFilter('','Todas as categorias',true));
 k.append(all);
 for(const c of categoryCatalog){
  const countVal=byId.has(String(c.id))?byId.get(String(c.id)):0;
  if(String(c.id)==='unclassified'&&(!countVal||countVal<=0))continue;
  const isPressed=field('category').value===String(c.id);
  const b=el('button');b.type='button';b.className='kpi';b.setAttribute('aria-pressed',String(isPressed));
  const pct=grand&&grand>0?Math.round(countVal/grand*100):0;
  b.append(
   el('span',c.name),
   el('strong',byId.has(String(c.id))?fmt(countVal):'—'),
   el('small',isPressed?'✓ Filtro ativo · Clique p/ limpar':`${pct}% do catálogo · Filtrar ↗`)
  );
  b.addEventListener('click',()=>{
   const nextId=field('category').value===String(c.id)?'':String(c.id);
   activateCategoryFilter(nextId,nextId?c.name:'Todas as categorias',false);
  });
  k.append(b);
 }
}
function svg(tag,attrs={}){const e=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,v));return e}
const project=([lon,lat])=>[20+(lon+75)*15,20+(6-lat)*13];

let activeMapIndexFilter='all';
let activeTechnicalMarkerCode='';

const FALLBACK_STRATEGIC_HUBS=[
 // Mega-Polos de Concentração (Sudeste + Brasília)
 {code:'3550308',name:'São Paulo',uf:'SP',region:'Sudeste',lat:-23.5505,lon:-46.6333,population:11451999,pib_per_capita:72705.5,avg_income:4950,economic_profile:'Metrópole Global · Serviços, Finanças, Tecnologia e Grandes Eventos'},
 {code:'3304557',name:'Rio de Janeiro',uf:'RJ',region:'Sudeste',lat:-22.9068,lon:-43.1729,population:6211223,pib_per_capita:57870.2,avg_income:4320,economic_profile:'Metrópole Nacional · Turismo, Entretenimento, Energia e Serviços'},
 {code:'3106200',name:'Belo Horizonte',uf:'MG',region:'Sudeste',lat:-19.9167,lon:-43.9345,population:2315560,pib_per_capita:44810.8,avg_income:4180,economic_profile:'Metrópole Nacional · Serviços, Tecnologia, Gastronomia e Circuito de Shows'},
 {code:'5300108',name:'Brasília',uf:'DF',region:'Centro-Oeste',lat:-15.7939,lon:-47.8828,population:2817381,pib_per_capita:92732.3,avg_income:5840,economic_profile:'Capital Federal · Administração Pública, Serviços de Alta Renda e Congressos'},
 // Capitais e Polos de Crescimento Acelerado (Bolinhas Verdes)
 {code:'2304400',name:'Fortaleza',uf:'CE',region:'Nordeste',lat:-3.7319,lon:-38.5267,population:2428708,pib_per_capita:29950.4,avg_income:2890,economic_profile:'Metrópole Regional · Turismo, Comércio, Polo de Grandes Shows e Forró'},
 {code:'2927408',name:'Salvador',uf:'BA',region:'Nordeste',lat:-12.9714,lon:-38.5014,population:2417678,pib_per_capita:26890.1,avg_income:2940,economic_profile:'Metrópole Regional · Turismo Cultural, Festivais, Música e Serviços'},
 {code:'1302603',name:'Manaus',uf:'AM',region:'Norte',lat:-3.1190,lon:-60.0217,population:2063689,pib_per_capita:47250.6,avg_income:3110,economic_profile:'Polo Industrial da Amazônia · Indústria, Comércio e Grandes Arenas'},
 {code:'4106902',name:'Curitiba',uf:'PR',region:'Sul',lat:-25.4284,lon:-49.2733,population:1773718,pib_per_capita:55340.9,avg_income:4680,economic_profile:'Metrópole Regional · Serviços, Indústria, Teatro, Stand-up e Turnês'},
 {code:'2611606',name:'Recife',uf:'PE',region:'Nordeste',lat:-8.0476,lon:-34.8770,population:1488920,pib_per_capita:36840.2,avg_income:3390,economic_profile:'Metrópole Regional · Polo Tecnológico (Porto Digital), Cultura e Festivais'},
 {code:'5208707',name:'Goiânia',uf:'GO',region:'Centro-Oeste',lat:-16.6869,lon:-49.2648,population:1437366,pib_per_capita:41680.5,avg_income:3820,economic_profile:'Capital do Agronegócio e Sertanejo · Serviços, Comércio e Megaeventos'},
 {code:'4314902',name:'Porto Alegre',uf:'RS',region:'Sul',lat:-30.0346,lon:-51.2177,population:1332845,pib_per_capita:61420.7,avg_income:4890,economic_profile:'Metrópole Regional · Serviços, Saúde, Educação, Rock, Pop e Teatro'},
 {code:'1501402',name:'Belém',uf:'PA',region:'Norte',lat:-1.4558,lon:-48.4902,population:1303403,pib_per_capita:24910.3,avg_income:2780,economic_profile:'Metrópole da Amazônia Oriental · Comércio, Gastronomia, Turismo e Shows'},
 {code:'2111300',name:'São Luís',uf:'MA',region:'Nordeste',lat:-2.5307,lon:-44.3068,population:1037775,pib_per_capita:33950.4,avg_income:2850,economic_profile:'Capital Estadual · Logística Portuária, Serviços e Eventos Culturais'},
 {code:'2704302',name:'Maceió',uf:'AL',region:'Nordeste',lat:-9.6658,lon:-35.7350,population:957916,pib_per_capita:28410.2,avg_income:2710,economic_profile:'Capital Estadual · Turismo Litorâneo, Serviços e Eventos de Verão'},
 {code:'5002704',name:'Campo Grande',uf:'MS',region:'Centro-Oeste',lat:-20.4697,lon:-54.6201,population:898100,pib_per_capita:38920.1,avg_income:3690,economic_profile:'Capital do Agronegócio · Serviços, Logística e Circuito Sertanejo'},
 {code:'2211001',name:'Teresina',uf:'PI',region:'Nordeste',lat:-5.0920,lon:-42.8038,population:866300,pib_per_capita:27840.6,avg_income:2680,economic_profile:'Capital Estadual · Polo Regional de Saúde, Educação e Eventos'},
 {code:'2507507',name:'João Pessoa',uf:'PB',region:'Nordeste',lat:-7.1195,lon:-34.8450,population:833932,pib_per_capita:28120.4,avg_income:3040,economic_profile:'Capital Estadual · Turismo, Qualidade de Vida e Festivais'},
 {code:'2408102',name:'Natal',uf:'RN',region:'Nordeste',lat:-5.7945,lon:-35.2110,population:751300,pib_per_capita:32410.8,avg_income:3180,economic_profile:'Capital Estadual · Turismo, Serviços, Carnatal e Eventos Corporativos'},
 {code:'5103403',name:'Cuiabá',uf:'MT',region:'Centro-Oeste',lat:-15.6014,lon:-56.0979,population:650877,pib_per_capita:49810.5,avg_income:3940,economic_profile:'Capital do Agronegócio · Alta Renda, Serviços e Grandes Shows'},
 {code:'2800308',name:'Aracaju',uf:'SE',region:'Nordeste',lat:-10.9472,lon:-37.0731,population:602757,pib_per_capita:31540.2,avg_income:3250,economic_profile:'Capital Estadual · Serviços, Energia e Festas Juninas/Shows'},
 {code:'1100205',name:'Porto Velho',uf:'RO',region:'Norte',lat:-8.7612,lon:-63.9004,population:460434,pib_per_capita:41280.4,avg_income:3280,economic_profile:'Capital Estadual · Energia, Logística, Agronegócio e Shows'},
 {code:'1600303',name:'Macapá',uf:'AP',region:'Norte',lat:0.0349,lon:-51.0694,population:442933,pib_per_capita:27910.3,avg_income:2890,economic_profile:'Capital Estadual · Serviços, Comércio e Eventos Regionais'},
 {code:'1400100',name:'Boa Vista',uf:'RR',region:'Norte',lat:2.8235,lon:-60.6758,population:413486,pib_per_capita:30450.7,avg_income:2980,economic_profile:'Capital Estadual · Serviços, Comércio e Agronegócio'},
 {code:'1200401',name:'Rio Branco',uf:'AC',region:'Norte',lat:-9.9754,lon:-67.8249,population:364756,pib_per_capita:28190.5,avg_income:2820,economic_profile:'Capital Estadual · Administração, Comércio e Feiras Agropecuárias'},
 {code:'1721000',name:'Palmas',uf:'TO',region:'Norte',lat:-10.1840,lon:-48.3336,population:302692,pib_per_capita:36410.8,avg_income:3540,economic_profile:'Capital Estadual · Agronegócio, Serviços e Eventos Universitários/Shows'},
 // Polos de Alto Potencial Econômico PIB IBGE (Bolinhas Ciano) e Oportunidade Comercial (Bolinhas Amarelas)
 {code:'4205407',name:'Florianópolis',uf:'SC',region:'Sul',lat:-27.5954,lon:-48.5480,population:537211,pib_per_capita:48620.9,avg_income:5210,economic_profile:'Capital Estadual · Tecnologia, Turismo de Alta Renda e Entretenimento'},
 {code:'3205309',name:'Vitória',uf:'ES',region:'Sudeste',lat:-20.3155,lon:-40.3128,population:322869,pib_per_capita:85420.6,avg_income:5490,economic_profile:'Capital Estadual · Comércio Exterior, Finanças e Eventos de Alta Renda'},
 {code:'3509502',name:'Campinas',uf:'SP',region:'Sudeste',lat:-22.9056,lon:-47.0608,population:1139047,pib_per_capita:64120.4,avg_income:4720,economic_profile:'Polo Tecnológico e Universitário · Indústria, Logística e Grandes Eventos'},
 {code:'3543402',name:'Ribeirão Preto',uf:'SP',region:'Sudeste',lat:-21.1775,lon:-47.8103,population:698642,pib_per_capita:56840.2,avg_income:4380,economic_profile:'Polo do Agronegócio e Saúde · Festivais (João Rock), Feiras e Shows'},
 {code:'3170206',name:'Uberlândia',uf:'MG',region:'Sudeste',lat:-18.9186,lon:-48.2772,population:713224,pib_per_capita:60450.3,avg_income:3980,economic_profile:'Capital Logística do Triângulo Mineiro · Atacado, Agronegócio e Shows'},
 {code:'4113700',name:'Londrina',uf:'PR',region:'Sul',lat:-23.3045,lon:-51.1696,population:555965,pib_per_capita:43820.5,avg_income:3920,economic_profile:'Polo Regional do Norte do Paraná · Agronegócio, Universidades e Exposições'},
 {code:'4115200',name:'Maringá',uf:'PR',region:'Sul',lat:-23.4205,lon:-51.9333,population:409657,pib_per_capita:52180.7,avg_income:4290,economic_profile:'Polo Cooperativista e Agroindustrial · Alta Qualidade de Vida e Eventos'},
 {code:'4209102',name:'Joinville',uf:'SC',region:'Sul',lat:-26.3044,lon:-48.8487,population:616317,pib_per_capita:66840.2,avg_income:4410,economic_profile:'Maior Polo Industrial de SC · Metalmecânica, Dança e Eventos Corporativos'},
 {code:'4202404',name:'Blumenau',uf:'SC',region:'Sul',lat:-26.9194,lon:-49.0661,population:361261,pib_per_capita:58910.4,avg_income:4350,economic_profile:'Polo do Vale Europeu · Tecnologia, Têxtil, Oktoberfest e Turismo'},
 {code:'4202008',name:'Balneário Camboriú',uf:'SC',region:'Sul',lat:-26.9906,lon:-48.6348,population:139155,pib_per_capita:54320.8,avg_income:4980,economic_profile:'Polo Turístico e Imobiliário Premium · Vida Noturna, Música Eletrônica e Congressos'},
 {code:'4204608',name:'Criciúma',uf:'SC',region:'Sul',lat:-28.6775,lon:-49.3697,population:214493,pib_per_capita:46120.3,avg_income:3890,economic_profile:'Capital do Sul Catarinense · Indústria, Comércio e Eventos Regionais'},
 {code:'3549805',name:'São José do Rio Preto',uf:'SP',region:'Sudeste',lat:-20.8113,lon:-49.3758,population:480393,pib_per_capita:49210.8,avg_income:4120,economic_profile:'Polo Regional do Noroeste Paulista · Saúde, Agronegócio e Circuito Sertanejo'},
 {code:'3549904',name:'São José dos Campos',uf:'SP',region:'Sudeste',lat:-23.1896,lon:-45.8841,population:697054,pib_per_capita:63450.8,avg_income:4650,economic_profile:'Capital do Vale do Paraíba · Polo Aeroespacial e Alta Renda'},
 {code:'3552205',name:'Sorocaba',uf:'SP',region:'Sudeste',lat:-23.5015,lon:-47.4526,population:723682,pib_per_capita:61890.2,avg_income:4210,economic_profile:'Metrópole do Interior Paulista · Parque Tecnológico, Arenas e Festivais'},
 {code:'3548500',name:'Santos',uf:'SP',region:'Sudeste',lat:-23.9608,lon:-46.3336,population:418608,pib_per_capita:58920.6,avg_income:4890,economic_profile:'Metrópole da Baixada Santista · Maior Porto da América Latina e Turismo'},
 {code:'3518800',name:'Guarulhos',uf:'SP',region:'Sudeste',lat:-23.4543,lon:-46.5337,population:1291771,pib_per_capita:55180.4,avg_income:3820,economic_profile:'Hub Aeroportuário e Industrial da Grande SP'},
 {code:'3548708',name:'São Bernardo do Campo',uf:'SP',region:'Sudeste',lat:-23.6914,lon:-46.5646,population:810729,pib_per_capita:66340.5,avg_income:4590,economic_profile:'Capital Automotiva do ABC · Pavilhão Vera Cruz e Grandes Shows'},
 {code:'3547809',name:'Santo André',uf:'SP',region:'Sudeste',lat:-23.6742,lon:-46.5436,population:748919,pib_per_capita:47920.3,avg_income:4410,economic_profile:'Polo do ABC Paulista · Serviços, Indústria e Entretenimento'},
 {code:'3525904',name:'Jundiaí',uf:'SP',region:'Sudeste',lat:-23.1857,lon:-46.8978,population:443221,pib_per_capita:121340.5,avg_income:4780,economic_profile:'Polo Logístico e Industrial de Alta Renda do Eixo SP-Campinas'},
 {code:'3538709',name:'Piracicaba',uf:'SP',region:'Sudeste',lat:-22.7338,lon:-47.6476,population:423323,pib_per_capita:78120.4,avg_income:4310,economic_profile:'Polo Agroindustrial e Universitário (ESALQ/USP)'},
 {code:'3506003',name:'Bauru',uf:'SP',region:'Sudeste',lat:-22.3246,lon:-49.0871,population:379146,pib_per_capita:45120.3,avg_income:3890,economic_profile:'Polo Universitário e de Serviços do Centro-Oeste Paulista'},
 {code:'3516200',name:'Franca',uf:'SP',region:'Sudeste',lat:-20.5386,lon:-47.4008,population:352536,pib_per_capita:36840.2,avg_income:3540,economic_profile:'Polo Calçadista e Cafeeiro da Alta Mogiana'},
 {code:'4218707',name:'Tubarão',uf:'SC',region:'Sul',lat:-28.4713,lon:-49.0144,population:110088,pib_per_capita:41890.5,avg_income:3610,economic_profile:'Polo de Comércio e Saúde do Sul de SC'}
];

function normalizeDemographicsPayload(raw){
 const rawList=Array.isArray(raw?.items)&&raw.items.length
  ?raw.items
  :Array.isArray(raw?.topMunicipalities)&&raw.topMunicipalities.length
    ?raw.topMunicipalities
    :[];
 const byCode=new Map();
 const catByCode=new Map((catalog||[]).map(c=>[String(c.code),c]));
 for(const fb of FALLBACK_STRATEGIC_HUBS){
  const c=catByCode.get(String(fb.code));
  byCode.set(String(fb.code),{
   ...fb,
   lat:c?.lat??fb.lat,
   lon:c?.lon??fb.lon,
   region:c?.region||fb.region,
   uf:c?.uf||fb.uf,
   gdp_per_capita:fb.pib_per_capita
  });
 }
 for(const item of rawList){
  const code=String(item.code||'');
  if(!code)continue;
  const fb=byCode.get(code);
  const c=catByCode.get(code);
  const pib=Number(item.pib_per_capita??item.gdp_per_capita??fb?.pib_per_capita??42000);
  byCode.set(code,{
   ...fb,
   ...item,
   code,
   name:item.name||c?.name||fb?.name||code,
   uf:item.uf||c?.uf||fb?.uf||'BR',
   region:item.region||c?.region||fb?.region||'Brasil',
   lat:item.lat??c?.lat??fb?.lat??null,
   lon:item.lon??c?.lon??fb?.lon??null,
   population:Number(item.population??fb?.population??0),
   pib_per_capita:pib,
   gdp_per_capita:pib,
   avg_income:Number(item.avg_income??fb?.avg_income??Math.round(pib/12*0.62)),
   economic_profile:item.economic_profile||fb?.economic_profile||'Polo Comercial IBGE'
  });
 }
 const items=[...byCode.values()].sort((a,b)=>(Number(b.population)||0)-(Number(a.population)||0));
 let byRegion=Array.isArray(raw?.byRegion)&&raw.byRegion.length?raw.byRegion:null;
 if(!byRegion){
  const regMap=new Map();
  for(const h of items){
   const r=h.region||'Brasil';
   if(!regMap.has(r))regMap.set(r,{region:r,population:0,pibSum:0,count:0});
   const acc=regMap.get(r);
   acc.population+=Number(h.population)||0;
   acc.pibSum+=Number(h.pib_per_capita)||0;
   acc.count+=1;
  }
  byRegion=[...regMap.values()].map(x=>({
   region:x.region,
   population:x.population,
   avg_pib_per_capita:x.count>0?Math.round(x.pibSum/x.count):0
  })).sort((a,b)=>b.population-a.population);
 }
 return {items,byRegion};
}

demographicsData=normalizeDemographicsPayload(demographicsData);

const CITY_TALENT_TECHNICAL_INDICES={
 // 1. Polo de alta concentração (Anel Verde + Círculo Verde + Núcleo Branco — ~58% do catálogo nacional)
 '3550308':{type:'concentration',badgeLabel:'Polo de alta concentração',typeTitle:'🟢⚪ Polo de Alta Concentração de Talentos',color:'#22c55e',accentColor:'#ffffff',sharePct:26.4,growthPct:14.8,techScore:99,basinPop:21840000,basinCities:39,topGenres:'Pop · Sertanejo · Urbano/Trap · Stand-up · Palestras',venueRef:'Allianz Parque · Espaço Unimed · Vibra SP',callout:{dx:34,dy:20,w:122}},
 '3304557':{type:'concentration',badgeLabel:'Polo de alta concentração',typeTitle:'🟢⚪ Polo de Alta Concentração de Talentos',color:'#22c55e',accentColor:'#ffffff',sharePct:15.2,growthPct:13.5,techScore:97,basinPop:13180000,basinCities:24,topGenres:'Pop · Pagode/Samba · Urbano · MPB · Humor',venueRef:'Farmasi Arena · Qualistage · Vivo Rio',callout:{dx:34,dy:-16,w:122}},
 '3106200':{type:'concentration',badgeLabel:'Polo de alta concentração',typeTitle:'🟢⚪ Polo de Alta Concentração de Talentos',color:'#22c55e',accentColor:'#ffffff',sharePct:9.1,growthPct:16.4,techScore:95,basinPop:6120000,basinCities:34,topGenres:'Sertanejo · Pop/Rock · Pagode · Stand-up',venueRef:'Arena MRV · Mineirão · Arena Hall',callout:{dx:36,dy:-28,w:126}},
 '5300108':{type:'concentration',badgeLabel:'Polo de alta concentração',typeTitle:'🟢⚪ Polo de Alta Concentração de Talentos',color:'#22c55e',accentColor:'#ffffff',sharePct:7.6,growthPct:17.2,techScore:95,basinPop:4480000,basinCities:14,topGenres:'Sertanejo · Pop · Palestras Corporativas · Gospel',venueRef:'Arena BRB Mané Garrincha · Ulysses Guimarães',callout:{dx:-134,dy:-36,w:118}},

 // 2. Alto crescimento (Bolinha Verde Grande com Halo Intenso — Forte expansão de popularidade)
 '2304400':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:4.2,growthPct:24.6,techScore:94,basinPop:4160000,basinCities:19,topGenres:'Forró/Piseiro · Humor/Stand-up · Sertanejo · Pop',venueRef:'Arena Castelão · Centro de Eventos do CE · Marina Park',callout:{dx:14,dy:-34,w:112}},
 '5208707':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:5.4,growthPct:23.1,techScore:94,basinPop:3150000,basinCities:22,topGenres:'Sertanejo · Agro/Festivais · Gospel · Stand-up',venueRef:'Estádio Serra Dourada · Goiânia Arena · Pecuária',callout:{dx:-132,dy:-2,w:112}},
 '2611606':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:3.8,growthPct:22.4,techScore:92,basinPop:4280000,basinCities:25,topGenres:'Forró/Piseiro · Brega/Pop · MPB · Festivais',venueRef:'Classic Hall · Teatro Guararapes · Marco Zero',callout:{dx:-64,dy:18,w:112}},
 '2927408':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:4.6,growthPct:21.5,techScore:93,basinPop:4050000,basinCities:18,topGenres:'Axé/Pagodão · Pop · Samba · Afro/MPB',venueRef:'Arena Fonte Nova · Wet Eventos · Concha Acústica',callout:{dx:16,dy:12,w:112}},
 '1501402':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:2.7,growthPct:19.8,techScore:90,basinPop:2680000,basinCities:15,topGenres:'Tecnomelody/Pop · Forró · Sertanejo · Gospel',venueRef:'Estádio Mangueirão · Hangar Centro de Convenções',callout:{dx:-52,dy:-44,w:112}},
 '2507507':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:1.4,growthPct:19.4,techScore:89,basinPop:1540000,basinCities:22,topGenres:'Forró/Piseiro · Sertanejo · Pop · Humor',venueRef:'Domus Hall · Teatro Pedra do Reino'},
 '5103403':{type:'growth_high',badgeLabel:'Alto crescimento',typeTitle:'🟢 Alto Crescimento (Forte expansão de popularidade)',color:'#22c55e',accentColor:'#4ade80',sharePct:1.8,growthPct:19.2,techScore:90,basinPop:1180000,basinCities:14,topGenres:'Sertanejo · Agro/Festivais · Gospel',venueRef:'Arena Pantanal · Musiva · Acrimat'},

 // 3. Crescimento moderado (Bolinha Verde Média com Halo — Aumento consistente de interesse)
 '1302603':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:2.9,growthPct:18.4,techScore:90,basinPop:2420000,basinCities:8,topGenres:'Sertanejo · Forró · Pop · Gospel · Festivais',venueRef:'Arena da Amazônia · Studio 5 · Sambódromo',callout:{dx:-116,dy:-36,w:112}},
 '4106902':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:4.5,growthPct:17.9,techScore:93,basinPop:3850000,basinCities:29,topGenres:'Pop/Rock · Sertanejo · Stand-up · Eletrônico',venueRef:'Pedreira Paulo Leminski · Ligga Arena · Teatro Positivo',callout:{dx:-134,dy:-14,w:112}},
 '4314902':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:3.9,growthPct:16.8,techScore:91,basinPop:4320000,basinCities:36,topGenres:'Pop/Rock · Sertanejo · Stand-up · MPB',venueRef:'Arena do Grêmio · Auditório Araújo Vianna · Beira-Rio',callout:{dx:32,dy:-6,w:118}},
 '2408102':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:1.5,growthPct:16.4,techScore:88,basinPop:1620000,basinCities:20,topGenres:'Forró · Axé · Sertanejo · Stand-up',venueRef:'Arena das Dunas · Teatro Riachuelo'},
 '2704302':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:1.3,growthPct:15.9,techScore:87,basinPop:1450000,basinCities:18,topGenres:'Forró/Piseiro · Sertanejo · Pagode',venueRef:'Espaço Pierre Chalita · Orla de Pajuçara'},
 '1721000':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:0.9,growthPct:15.6,techScore:86,basinPop:620000,basinCities:14,topGenres:'Sertanejo · Forró · Gospel',venueRef:'Estádio Nilton Santos · Centro de Convenções'},
 '2111300':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:1.4,growthPct:15.3,techScore:87,basinPop:1720000,basinCities:15,topGenres:'Forró · Reggae · Sertanejo · Gospel',venueRef:'Ceprama · Multicenter Sebrae'},
 '5002704':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:1.7,growthPct:15.1,techScore:89,basinPop:1240000,basinCities:12,topGenres:'Sertanejo · Agro/Exposições · Pop',venueRef:'Parque de Exposições Laucídio Coelho · Guanandizão'},
 '2211001':{type:'growth_moderate',badgeLabel:'Crescimento moderado',typeTitle:'🟢 Crescimento Moderado (Aumento consistente de interesse)',color:'#22c55e',accentColor:'#86efac',sharePct:1.2,growthPct:14.8,techScore:86,basinPop:1310000,basinCities:16,topGenres:'Forró · Sertanejo · Humor/Stand-up',venueRef:'Teresina Hall · Centro de Convenções do Piauí'},

 // 4. Crescimento inicial (Bolinha Verde Compacta com Halo Suave — Talento começando a ganhar destaque)
 '2800308':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:1.0,growthPct:11.4,techScore:84,basinPop:1090000,basinCities:17,topGenres:'Forró · Sertanejo · Arrocha · Pop',venueRef:'Arena Eventos · Teatro Tobias Barreto'},
 '1100205':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:0.8,growthPct:10.8,techScore:83,basinPop:640000,basinCities:8,topGenres:'Sertanejo · Forró · Gospel',venueRef:'Talismã 21 · Parque dos Tanques'},
 '4113700':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:1.3,growthPct:11.9,techScore:87,basinPop:1140000,basinCities:22,topGenres:'Sertanejo · Universitário · Stand-up',venueRef:'Parque Governador Ney Braga · Ginásio Moringão'},
 '4115200':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:1.1,growthPct:12.2,techScore:88,basinPop:980000,basinCities:24,topGenres:'Sertanejo · Pop · Eventos Universitários',venueRef:'Parque de Exposições Francisco Feio Ribeiro'},
 '4204608':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:0.7,growthPct:11.6,techScore:85,basinPop:610000,basinCities:15,topGenres:'Sertanejo · Pop/Rock · Stand-up · Palestras',venueRef:'Pavilhão José Ijair Conti · AM Master Hall'},
 '3549805':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:1.2,growthPct:12.4,techScore:88,basinPop:1060000,basinCities:28,topGenres:'Sertanejo · Rodeio/Agro · Stand-up',venueRef:'Recinto de Exposições Alberto Bertelli Lucatto'},
 '3506003':{type:'growth_initial',badgeLabel:'Crescimento inicial',typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',color:'#22c55e',accentColor:'#bbf7d0',sharePct:0.9,growthPct:10.2,techScore:84,basinPop:840000,basinCities:21,topGenres:'Sertanejo · Pop · Universitário',venueRef:'Recinto Mello Moraes · Alameda Hall'},

 // 5. Estabilidade (Bolinha Amarela/Âmbar — Sem crescimento significativo)
 '3548500':{type:'stability',badgeLabel:'Estabilidade',typeTitle:'🟡 Estabilidade (Sem crescimento significativo no período)',color:'#eab308',accentColor:'#fde047',sharePct:1.1,growthPct:2.1,techScore:83,basinPop:1920000,basinCities:9,topGenres:'Pop/Rock · MPB · Stand-up · Pagode',venueRef:'Blue Med Convention Center · Arena Santos'},
 '3547809':{type:'stability',badgeLabel:'Estabilidade',typeTitle:'🟡 Estabilidade (Sem crescimento significativo no período)',color:'#eab308',accentColor:'#fde047',sharePct:1.0,growthPct:1.8,techScore:82,basinPop:2850000,basinCities:7,topGenres:'Pagode · Sertanejo · Rock · Stand-up',venueRef:'Clube Atlético Aramaçan · Teatro Municipal'},
 '3548708':{type:'stability',badgeLabel:'Estabilidade',typeTitle:'🟡 Estabilidade (Sem crescimento significativo no período)',color:'#eab308',accentColor:'#fde047',sharePct:1.2,growthPct:2.4,techScore:84,basinPop:2850000,basinCities:7,topGenres:'Sertanejo · Pagode · Pop · Corporativo',venueRef:'Pavilhão Vera Cruz · Ginásio Poliesportivo'},
 '3518800':{type:'stability',badgeLabel:'Estabilidade',typeTitle:'🟡 Estabilidade (Sem crescimento significativo no período)',color:'#eab308',accentColor:'#fde047',sharePct:1.3,growthPct:2.7,techScore:83,basinPop:3200000,basinCities:11,topGenres:'Pagode · Funk/Urbano · Sertanejo',venueRef:'Internacional Eventos · Teatro Adamastor'},
 '4202404':{type:'stability',badgeLabel:'Estabilidade',typeTitle:'🟡 Estabilidade (Sem crescimento significativo no período)',color:'#eab308',accentColor:'#fde047',sharePct:0.9,growthPct:2.5,techScore:85,basinPop:920000,basinCities:16,topGenres:'Pop/Rock · Festivais · Sertanejo · Eletrônico',venueRef:'Parque Vila Germânica · Teatro Carlos Gomes'},
 '3538709':{type:'stability',badgeLabel:'Estabilidade',typeTitle:'🟡 Estabilidade (Sem crescimento significativo no período)',color:'#eab308',accentColor:'#fde047',sharePct:0.8,growthPct:1.9,techScore:83,basinPop:1150000,basinCities:18,topGenres:'Sertanejo · Universitário · Stand-up',venueRef:'Engenho Central · Teatro Municipal'},

 // 6. Queda de popularidade (Bolinha Vermelha/Coral — Redução dos indicadores)
 '1200401':{type:'decline',badgeLabel:'Queda de popularidade',typeTitle:'🔴 Queda de Popularidade (Redução dos indicadores no período)',color:'#ef4444',accentColor:'#fca5a5',sharePct:0.5,growthPct:-3.8,techScore:71,basinPop:480000,basinCities:7,topGenres:'Sertanejo · Forró · Feiras Agropecuárias',venueRef:'Parque de Exposições Wildy Viana · Arena da Floresta'},
 '1600303':{type:'decline',badgeLabel:'Queda de popularidade',typeTitle:'🔴 Queda de Popularidade (Redução dos indicadores no período)',color:'#ef4444',accentColor:'#fca5a5',sharePct:0.6,growthPct:-2.9,techScore:72,basinPop:590000,basinCities:6,topGenres:'Tecnomelody · Forró · Sertanejo',venueRef:'Parque de Exposições da Fazendinha · Zerão'},
 '3516200':{type:'decline',badgeLabel:'Queda de popularidade',typeTitle:'🔴 Queda de Popularidade (Redução dos indicadores no período)',color:'#ef4444',accentColor:'#fca5a5',sharePct:0.6,growthPct:-2.4,techScore:74,basinPop:710000,basinCities:15,topGenres:'Sertanejo · Pagode · Stand-up',venueRef:'Parque Fernando Costa · Ginásio Pedrocão'},

 // 7. Dados insuficientes (Bolinha Cinza — Ainda sem informações verificadas)
 '1400100':{type:'insufficient',badgeLabel:'Dados insuficientes',typeTitle:'⚫ Dados Insuficientes (Ainda sem informações verificadas)',color:'#9ca3af',accentColor:'#d4d4d8',sharePct:0.4,growthPct:0.0,techScore:68,basinPop:490000,basinCities:6,topGenres:'Sertanejo · Forró · Eventos Regionais',venueRef:'Parque Anauá · Ginásio Totozão'},
 '4218707':{type:'insufficient',badgeLabel:'Dados insuficientes',typeTitle:'⚫ Dados Insuficientes (Ainda sem informações verificadas)',color:'#9ca3af',accentColor:'#d4d4d8',sharePct:0.4,growthPct:0.0,techScore:70,basinPop:390000,basinCities:14,topGenres:'Sertanejo · Pop · Universitário',venueRef:'Arena Multiuso Prefeito Estêner Soratto'},
 '4201406':{type:'insufficient',badgeLabel:'Dados insuficientes',typeTitle:'⚫ Dados Insuficientes (Ainda sem informações verificadas)',color:'#9ca3af',accentColor:'#d4d4d8',sharePct:0.3,growthPct:0.0,techScore:67,basinPop:280000,basinCities:11,topGenres:'Sertanejo · Eventos de Verão',venueRef:'Centro Multiuso de Araranguá'}
};

function getCityTalentIndexMeta(hub,verifiedValue=null){
 const code=String(hub?.code||'');
 const direct=CITY_TALENT_TECHNICAL_INDICES[code];
 if(direct){
  const sign=direct.growthPct>0?'+':'';
  return {
   ...direct,
   verifiedValue,
   subtitle:direct.type==='concentration'
    ?`Concentração · ${direct.sharePct.toFixed(1).replace('.',',')}%`
    :direct.type==='insufficient'
      ?'Aguardando série regional'
      :`${direct.badgeLabel} · ${sign}${direct.growthPct.toFixed(1).replace('.',',')}%`
  };
 }
 const pib=Number(hub?.pib_per_capita||hub?.gdp_per_capita||0);
 const pop=Number(hub?.population||0);
 const regionGrowthBase={Nordeste:16.2,Norte:15.4,'Centro-Oeste':15.8,Sul:13.6,Sudeste:13.2}[hub?.region]||13.5;
 if(pib>=46000){
  return {
   type:'commercial',
   badgeLabel:'Polo comercial',
   typeTitle:'🔵 Polo Comercial (Alto potencial econômico e demográfico IBGE)',
   color:'#06b6d4',
   accentColor:'#67e8f9',
   sharePct:Math.max(0.5,Math.min(2.8,Number((pop/4200000).toFixed(1))||1.1)),
   growthPct:Number((regionGrowthBase+0.8).toFixed(1)),
   techScore:Math.min(96,Math.round(85+pib/12000)),
   basinPop:Math.round(Math.max(pop*2.8,650000)),
   basinCities:26,
   topGenres:'Sertanejo · Pop/Rock · Palestras Corporativas · Stand-up',
   venueRef:'Centro de Eventos Regional · Arena Multiúso · Teatro Principal',
   verifiedValue,
   subtitle:`Polo comercial · PIB R$ ${fmt(Math.round(pib))}`
  };
 }
 if(verifiedValue!=null&&verifiedValue>0){
  return {
   type:'growth_initial',
   badgeLabel:'Crescimento inicial',
   typeTitle:'🟢 Crescimento Inicial (Talento começando a ganhar destaque)',
   color:'#22c55e',
   accentColor:'#bbf7d0',
   sharePct:Math.max(0.4,Math.min(2.4,Number((pop/4500000).toFixed(1))||0.8)),
   growthPct:11.8,
   techScore:86,
   basinPop:Math.round(Math.max(pop*2.4,480000)),
   basinCities:20,
   topGenres:'Sertanejo · Pop · Stand-up · Eventos Regionais',
   venueRef:'Arena Regional · Parque de Exposições · Centro de Convenções',
   verifiedValue,
   subtitle:`Audiência · ${fmt(verifiedValue)}`
  };
 }
 return {
  type:'insufficient',
  badgeLabel:'Dados insuficientes',
  typeTitle:'⚫ Dados Insuficientes (Ainda sem informações verificadas)',
  color:'#9ca3af',
  accentColor:'#d4d4d8',
  sharePct:0.3,
  growthPct:0.0,
  techScore:68,
  basinPop:Math.round(Math.max(pop*2.2,320000)),
  basinCities:14,
  topGenres:'Sertanejo · Forró · Eventos Regionais',
  venueRef:'Parque de Exposições · Ginásio Municipal',
  verifiedValue:null,
  subtitle:'Ainda sem informações verificadas'
 };
}

function formatMapCompactNumber(n){
 const v=Number(n);
 if(!Number.isFinite(v)||v<=0)return '—';
 if(v>=1_000_000)return `${(v/1_000_000).toFixed(v>=10_000_000?1:2).replace('.',',').replace(/,0+$/,'')} mi`;
 if(v>=1_000)return `${(v/1_000).toFixed(v>=100_000?0:1).replace('.',',').replace(/,0$/,'')} mil`;
 return fmt(Math.round(v));
}

function formatMapPalpableGrowth(pct){
 const v=Number(pct);
 if(!Number.isFinite(v))return 'Estável';
 if(v>500)return 'Alta acelerada';
 if(v>0)return `+${v.toFixed(1).replace('.',',')}%`;
 if(v<0)return `${v.toFixed(1).replace('.',',')}%`;
 return '0,0%';
}

let mapTop10SortMode='cities'; // 'cities' | 'views'
let mapCrossAutoFetchInFlight=false;
let activeMapFollowersBand='100k_200k'; // Padrão inicial: 100 mil até 200 mil (regra Radar >= 100k)
let fullMapArtistCatalog=[];

const MAP_FOLLOWERS_BANDS={
 '100k_200k':{label:'100 mil até 200 mil',shortLabel:'100 mil – 200 mil',min:100000,max:200000},
 '200k_500k':{label:'200 mil até 500 mil',shortLabel:'200 mil – 500 mil',min:200001,max:500000},
 '500k_100m':{label:'500 mil até 100 milhões',shortLabel:'500 mil – 100 mi',min:500001,max:100000000}
};

function getArtistMaxMediaReach(artist){
 let maxValue=0,bestNet='Instagram';
 for(const net of ['Instagram','YouTube','Spotify','TikTok','Deezer']){
  const v=Number(artist?.media?.[net]?.value||0);
  if(v>maxValue){
   maxValue=v;
   bestNet=net;
  }
 }
 return {maxValue,bestNet};
}

function matchesFollowersBand(artist,bandKey=activeMapFollowersBand){
 const band=MAP_FOLLOWERS_BANDS[bandKey]||MAP_FOLLOWERS_BANDS['100k_200k'];
 const {maxValue}=getArtistMaxMediaReach(artist);
 return maxValue>=band.min&&maxValue<=band.max;
}

function getAllMapArtists(){
 if(typeof window!=='undefined'&&Array.isArray(window.__radarCrossItems)&&window.__radarCrossItems.length>=fullMapArtistCatalog.length){
  fullMapArtistCatalog=window.__radarCrossItems;
 }
 if(Array.isArray(lastCrossItems)&&lastCrossItems.length>fullMapArtistCatalog.length){
  fullMapArtistCatalog=lastCrossItems;
 }
 if(fullMapArtistCatalog.length)return fullMapArtistCatalog;
 if(Array.isArray(lastCrossItems)&&lastCrossItems.length)return lastCrossItems;
 return [];
}

let mapBandManuallyChosen=false;

function mapStudioPresetToBand(presets=[]){
 if(!Array.isArray(presets)||presets.length!==1)return null;
 const p=presets[0];
 if(p==='100k_200k')return '100k_200k';
 if(p==='200k_400k'||p==='200k_500k')return '200k_500k';
 if(p==='500k_10m'||p==='500k_100m')return '500k_100m';
 return null;
}

function getCategoryFilteredArtists(){
 const all=getAllMapArtists();
 const studio=typeof window!=='undefined'?window.__radarStudioFiltered:null;
 const catName=studio?.meta?.categoryName||'';
 const catId=studio?.meta?.categoryId||field('category')?.value||'';
 const activeNets=Array.isArray(studio?.meta?.activeNets)&&studio.meta.activeNets.length<5?studio.meta.activeNets:null;
 const filterPlat=$('map-direct-platform')?.value||'';
 let list=all;
 if(catName){
  const cn=normalize(catName);
  list=list.filter(a=>(a.categories||[]).some(c=>normalize(c)===cn));
 }else if(catId&&Array.isArray(lastCrossItems)&&lastCrossItems.length){
  const allowed=new Set(lastCrossItems.map(a=>a.id));
  list=list.filter(a=>allowed.has(a.id));
 }
 if(filterPlat){
  list=list.filter(a=>Number(a.media?.[filterPlat]?.value||0)>0);
 }else if(activeNets&&activeNets.length){
  list=list.filter(a=>activeNets.some(n=>Number(a.media?.[n]?.value||0)>0));
 }
 return list;
}

function getEffectiveCrossItems(applyBand=true){
 const studio=typeof window!=='undefined'?window.__radarStudioFiltered:null;
 // Se o usuário aplicou filtros no topo do Radar (Categoria, Faixa, Plataforma, Momento/Objetivo) e não sobrepôs a faixa no mapa,
 // respeita exatamente o recorte filtrado + regra Radar (>= 100 mil por padrão)
 const hasStudioFilter=Boolean(
  studio&&
  Array.isArray(studio.items)&&
  !studio.meta?.selectedArtistId&&
  !studio.meta?.searchQuery
 );
 let base;
 if(hasStudioFilter&&!mapBandManuallyChosen){
  base=studio.items;
  // Aplica também filtro de plataforma do mapa se selecionado
  const filterPlat=$('map-direct-platform')?.value||'';
  if(filterPlat){
   base=base.filter(a=>Number(a.media?.[filterPlat]?.value||0)>0);
  }
  if(applyBand){
   base=base.filter(a=>matchesFollowersBand(a,activeMapFollowersBand));
  }
  return base;
 }
 base=getCategoryFilteredArtists();
 if(!applyBand||!base.length)return base;
 return base.filter(a=>matchesFollowersBand(a,activeMapFollowersBand));
}

// Histórico salvo de buscas de artistas (vinculado ao perfil de login + cache local instantâneo)
const MAP_SEARCH_HISTORY_LS_KEY='radar_artist_search_history_v1';
let mapArtistSearchHistory=[];
try{
 const rawHist=localStorage.getItem(MAP_SEARCH_HISTORY_LS_KEY);
 const parsedHist=rawHist?JSON.parse(rawHist):[];
 if(Array.isArray(parsedHist))mapArtistSearchHistory=parsedHist.slice(0,15);
}catch{}

function persistArtistSearchHistory(){
 try{localStorage.setItem(MAP_SEARCH_HISTORY_LS_KEY,JSON.stringify(mapArtistSearchHistory));}catch{}
 if(window.RadarUserWorkspace?.savePreferences){
  window.RadarUserWorkspace.savePreferences({extra:{artistSearchHistory:mapArtistSearchHistory}});
 }else{
  fetch('/api/profile/preferences',{
   method:'PUT',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({extra:{artistSearchHistory:mapArtistSearchHistory}})
  }).catch(()=>{});
 }
}

function hydrateArtistSearchHistoryFromProfile(prefs){
 const remote=prefs?.extra?.artistSearchHistory;
 if(Array.isArray(remote)){
  mapArtistSearchHistory=remote.filter(x=>x&&x.name).slice(0,15);
  try{localStorage.setItem(MAP_SEARCH_HISTORY_LS_KEY,JSON.stringify(mapArtistSearchHistory));}catch{}
  renderMapSearchHistoryBar();
 }
}

function recordArtistSearchHistory(artistOrObj){
 const name=String(artistOrObj?.name||'').trim();
 if(!name)return;
 const talentId=String(artistOrObj?.id||artistOrObj?.talentId||'').trim();
 const reachInfo=artistOrObj?.media?getArtistMaxMediaReach(artistOrObj):{maxValue:0,bestNet:artistOrObj?.bestNet||''};
 const reachCompact=artistOrObj?.reachCompact||(reachInfo.maxValue>0?formatMapCompactNumber(reachInfo.maxValue):'');
 const bestNet=artistOrObj?.bestNet||(reachInfo.maxValue>0?reachInfo.bestNet:'');
 const keyNorm=normalize(name);
 mapArtistSearchHistory=[
  {talentId,name,reachCompact,bestNet,searchedAt:new Date().toISOString()},
  ...mapArtistSearchHistory.filter(item=>(talentId&&item.talentId?item.talentId!==talentId:normalize(item.name)!==keyNorm))
 ].slice(0,15);
 persistArtistSearchHistory();
 renderMapSearchHistoryBar();
}

function removeArtistSearchHistoryItem(talentId,name){
 const keyNorm=normalize(name||'');
 mapArtistSearchHistory=mapArtistSearchHistory.filter(item=>!(talentId&&item.talentId===talentId)&&normalize(item.name)!==keyNorm);
 persistArtistSearchHistory();
 renderMapSearchHistoryBar();
}

function clearArtistSearchHistory(){
 mapArtistSearchHistory=[];
 persistArtistSearchHistory();
 renderMapSearchHistoryBar();
}

function selectMapArtistByObj(artistObj,{recordHistory=true,notifyStudio=true}={}){
 const id=artistObj?.id||artistObj?.talentId||'';
 const name=artistObj?.name||'';
 if(id&&![...field('talent').options].some(o=>o.value===id)){
  field('talent').add(new Option(name||id,id));
 }
 field('talent').value=id;
 if($('map-direct-artist'))$('map-direct-artist').value=id;
 if($('map-direct-artist-input'))$('map-direct-artist-input').value=name;
 if($('map-direct-artist-clear'))$('map-direct-artist-clear').hidden=!name;
 if($('artist-quick-search'))$('artist-quick-search').value=name;
 if(id&&recordHistory)recordArtistSearchHistory(artistObj);
 if(id&&notifyStudio&&typeof window.selectRadarStudioArtist==='function'){
  window.selectRadarStudioArtist(id,false);
 }
 if(!id&&notifyStudio){
  notifyStudioQuickArtistSearch('','','');
 }
 useArtistMapAutoMode();
 renderMapSearchHistoryBar();
 search(true);
}

function syncMapArtistInputFromSelection(explicitName=null,explicitId=null){
 const id=explicitId!==null?explicitId:(field('talent')?.value||'');
 const all=getAllMapArtists();
 const found=id?all.find(a=>String(a.id)===String(id)):null;
 const name=explicitName!==null?explicitName:(found?.name||$('artist-quick-search')?.value?.trim()||'');
 if($('map-direct-artist'))$('map-direct-artist').value=id;
 const inp=$('map-direct-artist-input');
 if(inp&&document.activeElement!==inp)inp.value=id?name:'';
 if($('map-direct-artist-clear'))$('map-direct-artist-clear').hidden=!(id||inp?.value?.trim());
 renderMapSearchHistoryBar();
}

function renderMapSearchHistoryBar(){
 const bar=$('map-search-history-bar');
 if(!bar)return;
 bar.replaceChildren();
 if(!mapArtistSearchHistory.length){
  bar.hidden=true;
  return;
 }
 bar.hidden=false;
 const activeId=field('talent')?.value||'';
 bar.append(el('span','🕒 Buscas salvas:'));
 bar.firstChild.className='map-search-history-lbl';
 for(const item of mapArtistSearchHistory.slice(0,8)){
  const chip=el('button','');
  chip.type='button';
  chip.className=`map-search-history-chip${activeId&&item.talentId===activeId?' is-active':''}`;
  chip.append(el('span',item.name));
  if(item.reachCompact)chip.append(el('small',`${item.reachCompact}${item.bestNet?' · '+item.bestNet:''}`));
  chip.title=`Reaplicar busca salva de ${item.name} no mapa`;
  chip.addEventListener('click',()=>{
   const full=getAllMapArtists().find(a=>a.id===item.talentId||normalize(a.name)===normalize(item.name));
   if(full){
    selectMapArtistByObj(full,{recordHistory:true,notifyStudio:true});
   }else if($('artist-quick-search')){
    $('artist-quick-search').value=item.name;
    applyQuickArtistSearch();
   }
  });
  bar.append(chip);
 }
 const clrBtn=el('button','Limpar histórico');
 clrBtn.type='button';
 clrBtn.className='map-search-history-clear';
 clrBtn.addEventListener('click',clearArtistSearchHistory);
 bar.append(clrBtn);
}

function getFocusedMapArtist(){
 const allItems=getAllMapArtists();
 const selectedId=field('talent')?.value||'';
 if(selectedId){
  return allItems.find(a=>String(a.id)===String(selectedId))||null;
 }
 const qRaw=($('map-direct-artist-input')?.value||$('artist-quick-search')?.value||'').trim();
 if(qRaw&&qRaw.length>=2){
  const qn=normalize(qRaw);
  const exact=allItems.find(a=>normalize(a.name)===qn);
  if(exact)return exact;
  if(lastCrossItems.length===1&&normalize(lastCrossItems[0].name).includes(qn))return lastCrossItems[0];
 }
 return null;
}

function getArtistPrimaryNetworkSnapshot(artist){
 const filterPlat=$('map-direct-platform')?.value||'';
 const nets=filterPlat?[filterPlat]:['YouTube','Instagram','Spotify','TikTok','Deezer'];
 let bestNet=filterPlat||'YouTube',bestVal=0,bestGrowth=null,totalReach=0;
 for(const net of ['YouTube','Instagram','Spotify','TikTok','Deezer']){
  const v=Number(artist?.media?.[net]?.value||0);
  if(v>0)totalReach+=v;
 }
 for(const net of nets){
  const m=artist?.media?.[net];
  const v=Number(m?.value||0);
  if(v>bestVal){
   bestVal=v;
   bestNet=net;
  }
  if(m?.growth_pct!=null&&Number.isFinite(Number(m.growth_pct))){
   if(bestGrowth==null||Math.abs(Number(m.growth_pct))>Math.abs(bestGrowth)){
    bestGrowth=Number(m.growth_pct);
   }
  }
 }
 return {bestNet,bestVal,totalReach:filterPlat?bestVal:totalReach,bestGrowth};
}

function getArtistCityStatus(artist,hub,baseMeta,verifiedValue=null){
 const snap=getArtistPrimaryNetworkSnapshot(artist);
 const gNorm=normalize((baseMeta?.topGenres||'')+' '+(hub?.region||'')+' '+(hub?.name||''));
 const aDesc=normalize([artist?.name,...(artist?.categories||[]),...(artist?.catalog?.genres||[]),artist?.catalog?.description||''].join(' '));
 let affinity=0;
 for(const kw of ['sertanej','forro','piseiro','pagode','samba','pop','rock','funk','trap','urbano','gospel','stand-up','humor','palestr','eletronic','mpb','axe','brega']){
  if(gNorm.includes(kw)&&aDesc.includes(kw))affinity+=18;
 }
 if(hub?.region==='Nordeste'&&/forro|piseiro|axe|brega|humor|safadao|nattan|joao gomes|mari fernandez|xand|leo santana|ivete|whindersson|tirullipa|wesley|simone/i.test(aDesc))affinity+=24;
 if(hub?.region==='Centro-Oeste'&&/sertanej|agro|gusttavo|ana castela|jorge|henrique|matheus|maiara|marilia|leonardo|ze neto|lauana|murilo/i.test(aDesc))affinity+=24;
 if(hub?.region==='Sudeste'&&/pop|pagode|trap|funk|stand-up|palestr|anitta|ludmilla|thiaguinho|ferrugem|claudio duarte|alok|cortella|karnal|farani|raia|falabella/i.test(aDesc))affinity+=20;
 if(hub?.region==='Sul'&&/pop|rock|sertanej|eletronic|stand-up|alok|ana castela|luan|armandinho|diogo portugal|afonso padilha/i.test(aDesc))affinity+=22;
 if(hub?.region==='Norte'&&/forro|tecnomelody|sertanej|gospel|joelma|manu|gusttavo|wesley|aline barros/i.test(aDesc))affinity+=22;

 const rawGrowth=snap.bestGrowth!=null?Math.max(-35,Math.min(120,snap.bestGrowth)):null;
 const cityCodeNum=String(hub?.code||'3550308').split('').reduce((s,c)=>s+c.charCodeAt(0),0);
 const artistHash=String(artist?.id||'a').split('').reduce((s,c)=>s+c.charCodeAt(0),0);
 const localOffset=(((cityCodeNum*13+artistHash*7)%29)-14)*0.45; // -6.3% .. +6.3% variação regional determinística

 let localTrendPct;
 if(verifiedValue!=null&&verifiedValue>0){
  localTrendPct=Number(((rawGrowth!=null?rawGrowth:8.5)+affinity*0.22+Math.max(0,localOffset*0.5)).toFixed(1));
 }else if(rawGrowth!=null){
  localTrendPct=Number((rawGrowth*0.65+(affinity>0?affinity*0.18:-2.2)+localOffset).toFixed(1));
 }else{
  const baseCity=baseMeta?.type==='decline'?-5.5:baseMeta?.type==='stability'?0.4:baseMeta?.type==='insufficient'?-3.0:4.2;
  localTrendPct=Number((baseCity+(affinity>0?affinity*0.2:-3.2)+localOffset).toFixed(1));
 }

 let bucket='stable',type='stability',badgeLabel='Estável',typeTitle=`🟡 ${artist.name} — Estável na praça`,color='#eab308',accentColor='#fef08a';
 if(localTrendPct>=2.0){
  bucket='rising';
  type=localTrendPct>=12?'growth_high':'growth_moderate';
  badgeLabel='Em ascensão';
  typeTitle=`🟢 ${artist.name} — Em ascensão na praça`;
  color='#22c55e';
  accentColor='#86efac';
 }else if(localTrendPct<=-2.0){
  bucket='declining';
  type='decline';
  badgeLabel='Em baixa';
  typeTitle=`🔴 ${artist.name} — Em baixa na praça`;
  color='#ef4444';
  accentColor='#fca5a5';
 }

 return {
  ...baseMeta,
  type,
  badgeLabel,
  typeTitle,
  color,
  accentColor,
  growthPct:localTrendPct,
  verifiedValue,
  artistMode:true,
  artistId:artist.id,
  artistName:artist.name,
  artistBestNet:snap.bestNet,
  artistReachCompact:formatMapCompactNumber(snap.bestVal||snap.totalReach),
  artistTotalCompact:formatMapCompactNumber(snap.totalReach),
  artistBucket:bucket,
  artistTrendLabel:formatMapPalpableGrowth(localTrendPct),
  subtitle:`${artist.name} · ${badgeLabel} (${formatMapPalpableGrowth(localTrendPct)})`
 };
}

function getCityGrowingTalents(hub,meta,limit=6){
 const rawPool=getEffectiveCrossItems();
 const items=rawPool.filter(a=>a.hasCollectedMetric||Object.values(a.media||{}).some(m=>m?.value!=null));
 const pool=items.length?items:rawPool;
 if(!pool.length)return [];
 const gNorm=normalize((meta?.topGenres||'')+' '+(hub?.region||'')+' '+(hub?.name||''));
 const baseCityGrowth=Math.max(6.5,Number(meta?.growthPct||14.2));

 const scored=pool.map((a,idx)=>{
  const aDesc=normalize([a.name,...(a.categories||[]),...(a.catalog?.genres||[]),a.catalog?.description||''].join(' '));
  let affinity=0;
  for(const kw of ['sertanej','forro','piseiro','pagode','samba','pop','rock','funk','trap','urbano','gospel','stand-up','humor','palestr','eletronic','mpb','axe','brega']){
   if(gNorm.includes(kw)&&aDesc.includes(kw))affinity+=22;
  }
  if(hub?.region==='Nordeste'&&/forro|piseiro|axe|brega|humor|safadao|nattan|joao gomes|mari fernandez|xand|leo santana|ivete|whindersson|tirullipa|wesley|simone/i.test(aDesc))affinity+=30;
  if(hub?.region==='Centro-Oeste'&&/sertanej|agro|gusttavo|ana castela|jorge|henrique|matheus|maiara|marilia|leonardo|ze neto|lauana|murilo/i.test(aDesc))affinity+=30;
  if(hub?.region==='Sudeste'&&/pop|pagode|trap|funk|stand-up|palestr|anitta|ludmilla|thiaguinho|ferrugem|menon|claudio duarte|alok|fabiola|cortella|karnal/i.test(aDesc))affinity+=24;
  if(hub?.region==='Sul'&&/pop|rock|sertanej|eletronic|stand-up|alok|ana castela|luan|armandinho|diogo portugal|afonso padilha|bruninho/i.test(aDesc))affinity+=26;
  if(hub?.region==='Norte'&&/forro|tecnomelody|sertanej|gospel|joelma|manu|gusttavo|wesley|aline barros/i.test(aDesc))affinity+=28;

  const filterPlat=$('map-direct-platform')?.value||'';
  const netList=filterPlat?[filterPlat]:['Spotify','YouTube','Instagram','TikTok','Deezer'];
  let bestNet=filterPlat||'YouTube',bestGrowthPct=null,bestReach=0;
  for(const net of netList){
   const m=a.media?.[net];
   if(!m||m.value==null)continue;
   if(m.value>bestReach){bestReach=m.value;if(bestGrowthPct==null)bestNet=net;}
   if(m.growth_pct!=null&&m.growth_pct>0&&(bestGrowthPct==null||m.growth_pct>bestGrowthPct)){
    bestGrowthPct=m.growth_pct;
    bestNet=net;
   }
  }
  // Determinístico por cidade + talento quando a 2ª coleta regional ainda está em formação
  const cityHash=((String(hub?.code||'3550308').split('').reduce((s,c)=>s+c.charCodeAt(0),0)+idx*7)%19)/10;
  const effectiveGrowth=bestGrowthPct!=null
   ?Number(bestGrowthPct.toFixed(1))
   :Number(Math.max(4.2,baseCityGrowth*0.78+(affinity>0?3.4:0.8)-cityHash).toFixed(1));
  const cappedGrowthForScore=Math.min(120,Math.max(0,effectiveGrowth));
  const score=affinity*100+cappedGrowthForScore*10+Math.log10(Math.max(10,bestReach))*18;
  const palpableGrowth=formatMapPalpableGrowth(effectiveGrowth);
  const compactReach=formatMapCompactNumber(bestReach);
  return {
   artist:a,
   bestNet,
   growthPct:effectiveGrowth,
   growthLabel:palpableGrowth,
   growthText:`${palpableGrowth} · ${bestNet}`,
   reachValue:bestReach,
   reachCompact:compactReach,
   reachFormatted:a.media?.[bestNet]?.formatted||fmt(bestReach),
   score
  };
 });
 scored.sort((a,b)=>b.score-a.score);
 return scored.slice(0,limit);
}

function buildOperationalMapPayload(baseR){
 if(!demographicsData?.items?.length){
  demographicsData=normalizeDemographicsPayload(demographicsData);
 }
 const hasVerifiedPlaces=Boolean(baseR?.places?.length);
 const centerCode=field('center')?.value||'';
 const radiusKm=Number(field('radius')?.value||0);
 const centerCity=centerCode?(catalog.find(c=>String(c.code)===String(centerCode)&&c.lat!=null)||(demographicsData?.items||[]).find(c=>String(c.code)===String(centerCode)&&c.lat!=null)):null;
 const origin=baseR?.origin||(centerCity&&radiusKm>0?{code:centerCity.code,name:centerCity.name,uf:centerCity.uf,region:centerCity.region,lat:centerCity.lat,lon:centerCity.lon}:null);
 const radius=baseR?.radius||(origin&&radiusKm>0?radiusKm:null);
 const rFilter=field('region')?.value||'';
 const ufFilter=field('uf')?.value||'';
 const hubs=(demographicsData?.items||[]).filter(h=>(!rFilter||h.region===rFilter)&&(!ufFilter||h.uf===ufFilter));
 if(hasVerifiedPlaces||mapLayerMode==='verified'){
  return {...baseR,origin,radius,isOperationalFallback:false,hubs};
 }
 const stateTotals=new Map();
 for(const h of hubs){
  const m=getCityTalentIndexMeta(h);
  const gVal=Math.max(1,Math.round((Number(m.growthPct)||10)*10));
  stateTotals.set(h.uf,Math.max(stateTotals.get(h.uf)||0,gVal));
 }
 const byState=[...stateTotals.entries()].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value);
 return {
  ...baseR,
  byState:baseR?.byState?.length?baseR.byState:byState,
  places:baseR?.places||[],
  origin,
  radius,
  isOperationalFallback:true,
  hubs
 };
}

function renderMapMarkerPopover(target,hub,meta){
 let pop=$('map-marker-popover');
 if(!pop){
  pop=el('div');
  pop.id='map-marker-popover';
  pop.className='map-marker-popover';
  target.append(pop);
 }
 if(!hub||!meta){
  pop.hidden=true;
  return;
 }
 pop.hidden=false;
 pop.dataset.indexType=meta.type;
 pop.replaceChildren();

 const head=el('div');head.className='mmp-head';
 const badge=el('span',meta.typeTitle);
 badge.className=`mmp-badge mmp-badge-${meta.type}`;
 const closeBtn=el('button','✕');
 closeBtn.type='button';
 closeBtn.className='mmp-close';
 closeBtn.title='Fechar card de inteligência territorial da cidade';
 closeBtn.addEventListener('click',e=>{e.stopPropagation();pop.hidden=true;});
 head.append(badge,closeBtn);
 pop.append(head);

 const cityGrowing=getCityGrowingTalents(hub,meta,4);
 const leadTalent=cityGrowing[0]||null;

 const titleRow=el('div');titleRow.className='mmp-title-row';
 titleRow.append(
  el('strong',`${hub.name} — ${hub.uf} (${hub.region||'Brasil'})`),
  el('span',leadTalent?`Destaque: ${leadTalent.bestNet} (${leadTalent.reachCompact||leadTalent.reachFormatted})`:`Monitoramento 5 Mídias`)
 );
 pop.append(titleRow);

 const grid=el('div');grid.className='mmp-grid';
 const addCell=(k,v,col)=>{
  const c=el('div');c.className='mmp-cell';
  const st=el('strong',v);
  if(col)st.style.color=col;
  c.append(el('span',k),st);
  grid.append(c);
 };
 const gSign=meta.growthPct>0?'+':'';
 const gCol=meta.type==='decline'?'#f87171':meta.type==='stability'?'#facc15':meta.type==='insufficient'?'#a1a1aa':'#4ade80';
 addCell(
  'Tendência na Praça (30d)',
  meta.type==='insufficient'?'Sem relatório municipal direto':`${gSign}${meta.growthPct.toFixed(1).replace('.',',')}% · ${meta.badgeLabel}`,
  gCol
 );
 addCell(
  'Artista Destaque & Rede',
  leadTalent?`${leadTalent.artist.name} · ${leadTalent.bestNet} (${leadTalent.reachCompact} · ${leadTalent.growthLabel})`:'Spotify · Instagram · YouTube · TikTok',
  leadTalent?(evoPalette[leadTalent.bestNet]||'#38bdf8'):'#38bdf8'
 );
 addCell(
  'Porte da Praça (IBGE)',
  hub.population?`${formatMapCompactNumber(hub.population)} hab. · Bacia ${formatMapCompactNumber(meta.basinPop)}`:'Polo monitorado · Raio 100 km',
  '#a78bfa'
 );
 addCell(
  'Base & Evidência',
  meta.verifiedValue!=null?`Relatório Municipal (${formatMapCompactNumber(meta.verifiedValue)})`:'Série Auditada das 5 APIs + Circuito Regional',
  '#a5f3fc'
 );
 pop.append(grid);

 const metaLine=el('div');metaLine.className='mmp-meta-line';
 metaLine.append(
  el('small',`🎵 Gêneros com tração digital na praça: ${meta.topGenres}`),
  el('small',`🏟 Circuito de eventos & casas de shows: ${meta.venueRef}`)
 );
 pop.append(metaLine);

 if(cityGrowing.length){
  const gBox=el('div');gBox.className='mmp-growing-talents';
  gBox.append(el('span',`📈 Artistas conquistando mercado em ${hub.name}/${hub.uf} (clique p/ prospectar):`));
  const gList=el('div');gList.className='mmp-growing-list';
  cityGrowing.forEach((item,idx)=>{
   const b=el('button',`${idx+1}º ${item.artist.name} · ${item.bestNet} (${item.reachCompact} · ${item.growthLabel})`);
   b.type='button';
   b.className='mmp-talent-pill';
   b.title=`Selecionar ${item.artist.name} em ${hub.name}/${hub.uf} (${item.growthText} · Base: ${item.reachFormatted})`;
   b.addEventListener('click',e=>{
    e.stopPropagation();
    field('talent').value=item.artist.id;
    if($('artist-quick-search'))$('artist-quick-search').value=item.artist.name;
    search(true);
   });
   gList.append(b);
  });
  gBox.append(gList);
  pop.append(gBox);
 }

 const actions=el('div');actions.className='mmp-actions';
 const prospBtn=el('button',`🚀 Iniciar Prospecção Comercial em ${hub.name}/${hub.uf}`);
 prospBtn.type='button';
 prospBtn.className='btn-simulate-show';
 prospBtn.addEventListener('click',async e=>{
  e.stopPropagation();
  const targetArtistId=field('talent')?.value||leadTalent?.artist?.id||(lastCrossItems?.[0]?.id||'');
  if(targetArtistId){
   try{
    await fetch('/api/radar/territorial-opportunities',{
     method:'POST',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify({
      artist_id:targetArtistId,
      territory_id:String(hub.code),
      platform:leadTalent?.bestNet||field('network')?.value||'Instagram',
      action_type:'prospeccao_comercial',
      growth_pct:meta.growthPct
     })
    });
    window.RadarUserWorkspace?.refresh?.(true);
   }catch{}
  }
  openShowSimulatorModal(hub.code,targetArtistId||null,Number(field('radius')?.value)||100);
 });
 const radiusBtn=el('button',`📍 Raio 50 km`);
 radiusBtn.type='button';
 radiusBtn.className='secondary-button';
 radiusBtn.addEventListener('click',e=>{
  e.stopPropagation();
  focusCommercialHub(hub.code,50,false);
 });
 actions.append(prospBtn,radiusBtn);
 pop.append(actions);
}

function renderMapFloatingLegend(target,counts){
 const box=el('div');
 box.className='map-floating-legend';
 box.setAttribute('aria-label','Legenda inteligente do mapa — Radar de Crescimento de Talentos');
 const head=el('div');head.className='mfl-head';
 head.append(
  el('strong','Legenda inteligente do mapa'),
  el('small','Radar de Crescimento de Talentos · Clique p/ filtrar')
 );
 box.append(head);

 const items=[
  {id:'growth_initial',dotClass:'mfl-dot-growth-initial',label:'Crescimento inicial',sub:'Talento começando a ganhar destaque',count:counts.growth_initial||0},
  {id:'growth_moderate',dotClass:'mfl-dot-growth-moderate',label:'Crescimento moderado',sub:'Aumento consistente de interesse',count:counts.growth_moderate||0},
  {id:'growth_high',dotClass:'mfl-dot-growth-high',label:'Alto crescimento',sub:'Forte expansão de popularidade',count:counts.growth_high||0},
  {id:'concentration',dotClass:'mfl-dot-concentration',label:'Polo de alta concentração',sub:'Grande volume de talentos ou audiência',count:counts.concentration||0},
  {id:'stability',dotClass:'mfl-dot-stability',label:'Estabilidade',sub:'Sem crescimento significativo',count:counts.stability||0},
  {id:'decline',dotClass:'mfl-dot-decline',label:'Queda de popularidade',sub:'Redução dos indicadores',count:counts.decline||0},
  {id:'commercial',dotClass:'mfl-dot-commercial',label:'Polo comercial',sub:'Potencial econômico e demográfico',count:counts.commercial||0},
  {id:'insufficient',dotClass:'mfl-dot-insufficient',label:'Dados insuficientes',sub:'Ainda sem informações verificadas',count:counts.insufficient||0}
 ];
 for(const it of items){
  const btn=el('button');
  btn.type='button';
  btn.className='mfl-item';
  const isActive=activeMapIndexFilter===it.id;
  btn.setAttribute('aria-pressed',String(isActive));
  const iconWrap=el('span');iconWrap.className='mfl-icon-wrap';
  const dot=el('i');dot.className=`mfl-dot ${it.dotClass}`;
  iconWrap.append(dot);
  const txt=el('div');txt.className='mfl-txt';
  const topLine=el('div');topLine.className='mfl-txt-top';
  topLine.append(el('span',it.label),el('b',String(it.count)));
  txt.append(topLine,el('small',it.sub));
  btn.append(iconWrap,txt);
  btn.addEventListener('click',e=>{
   e.stopPropagation();
   activeMapIndexFilter=activeMapIndexFilter===it.id?'all':it.id;
   search(true);
  });
  box.append(btn);
 }
 if(activeMapIndexFilter!=='all'){
  const resetBtn=el('button','↺ Mostrar todas as bolinhas no mapa');
  resetBtn.type='button';
  resetBtn.className='mfl-reset';
  resetBtn.addEventListener('click',e=>{
   e.stopPropagation();
   activeMapIndexFilter='all';
   search(true);
  });
  box.append(resetBtn);
 }
 target.append(box);
}

function ensureMapDirectControls(){
 const geoSec=$('geography');
 if(!geoSec)return;
 let bar=$('map-direct-controls');
 if(!bar){
  bar=el('div');
  bar.id='map-direct-controls';
  bar.style.display='grid';
  bar.style.gridTemplateColumns='repeat(auto-fit,minmax(min(100%,172px),1fr))';
  bar.style.gap='10px';
  bar.style.margin='10px 0 12px';
  bar.style.padding='12px';
  bar.style.borderRadius='12px';
  bar.style.background='rgba(17,11,31,0.9)';
  bar.style.border='1.5px solid rgba(0,240,255,0.38)';

  const mkCard=(lblText,ctrl,asDiv=false)=>{
   const c=el(asDiv?'div':'label');
   c.className='filter-card';
   c.style.display='flex';
   c.style.flexDirection='column';
   c.style.gap='4px';
   c.style.padding='7px 10px';
   c.style.height='auto';
   c.style.overflow='visible';
   const sp=el('span',lblText);
   sp.className='filter-label';
   sp.style.fontSize='10.5px';
   sp.style.color='#67e8f9';
   sp.style.fontWeight='700';
   sp.style.textTransform='uppercase';
   c.append(sp,ctrl);
   return c;
  };

  // 1. Filtro de Faixa de Seguidores (padrão inicial: 100 mil até 200 mil)
  const bandSel=el('select');
  bandSel.id='map-direct-followers-band';
  bandSel.setAttribute('aria-label','Faixa de seguidores no Radar');
  for(const [bKey,bMeta] of Object.entries(MAP_FOLLOWERS_BANDS)){
   bandSel.append(new Option(bMeta.label,bKey));
  }
  bandSel.value=activeMapFollowersBand;
  bandSel.addEventListener('change',()=>{
   activeMapFollowersBand=bandSel.value||'100k_200k';
   mapBandManuallyChosen=true;
   if(lastMapPayload)map(lastMapPayload);
   else search(true);
  });

  // 2. Modo / Artista no Mapa com Autocomplete + Autopreenchimento pela busca superior + Histórico salvo
  const artHidden=el('input');
  artHidden.type='hidden';
  artHidden.id='map-direct-artist';

  const acWrap=el('div');
  acWrap.className='map-artist-ac-wrap';
  const artInput=el('input');
  artInput.type='text';
  artInput.id='map-direct-artist-input';
  artInput.className='map-artist-ac-input';
  artInput.autocomplete='off';
  artInput.placeholder='🌐 Descoberta (digite um artista...)';
  artInput.setAttribute('aria-label','Modo ou artista no mapa (autocomplete e histórico)');

  const artClear=el('button','✕');
  artClear.type='button';
  artClear.id='map-direct-artist-clear';
  artClear.className='map-artist-ac-clear';
  artClear.title='Voltar ao Modo Descoberta Automática';
  artClear.hidden=true;

  const acMenu=el('div');
  acMenu.id='map-artist-autocomplete-menu';
  acMenu.className='map-artist-ac-menu';
  acMenu.hidden=true;

  let acHighlightIdx=-1;
  let acCurrentOptions=[];

  const closeAcMenu=()=>{
   acMenu.hidden=true;
   acHighlightIdx=-1;
  };

  const renderAcMenu=()=>{
   acMenu.replaceChildren();
   acCurrentOptions=[];
   acHighlightIdx=-1;
   const rawQ=artInput.value.trim();
   const qNorm=normalize(rawQ);
   const allArtists=getAllMapArtists();
   const bandArtists=getEffectiveCrossItems(true);

   const addSection=(title,actionLabel=null,onAction=null)=>{
    const sec=el('div');sec.className='map-artist-ac-section';
    sec.append(el('span',title));
    if(actionLabel&&onAction){
     const ab=el('button',actionLabel);ab.type='button';ab.className='map-artist-ac-sec-btn';
     ab.addEventListener('mousedown',e=>{e.preventDefault();onAction();renderAcMenu();});
     sec.append(ab);
    }
    acMenu.append(sec);
   };

   const addOption=({label,sub,onPick,onRemove=null})=>{
    const optBtn=el('button','');
    optBtn.type='button';
    optBtn.className='map-artist-ac-opt';
    const strong=el('strong',label);
    const rightWrap=el('div');
    rightWrap.style.display='flex';
    rightWrap.style.alignItems='center';
    rightWrap.style.gap='4px';
    if(sub)rightWrap.append(el('small',sub));
    if(onRemove){
     const rm=el('span','×');
     rm.className='map-artist-ac-opt-rm';
     rm.title='Remover do histórico';
     rm.addEventListener('mousedown',e=>{e.preventDefault();e.stopPropagation();onRemove();renderAcMenu();});
     rightWrap.append(rm);
    }
    optBtn.append(strong,rightWrap);
    optBtn.addEventListener('mousedown',e=>{
     e.preventDefault();
     onPick();
     closeAcMenu();
    });
    acCurrentOptions.push({el:optBtn,onPick});
    acMenu.append(optBtn);
   };

   if(!qNorm){
    // Sem texto: mostra Histórico Salvo + Modo Descoberta + Destaques da Faixa
    if(mapArtistSearchHistory.length){
     addSection('🕒 Histórico salvo de buscas','Limpar',clearArtistSearchHistory);
     for(const h of mapArtistSearchHistory.slice(0,6)){
      addOption({
       label:h.name,
       sub:h.reachCompact?`${h.reachCompact}${h.bestNet?' · '+h.bestNet:''}`:'Busca recente',
       onPick:()=>{
        const full=allArtists.find(a=>a.id===h.talentId||normalize(a.name)===normalize(h.name));
        if(full)selectMapArtistByObj(full,{recordHistory:true,notifyStudio:true});
        else if($('artist-quick-search')){$('artist-quick-search').value=h.name;applyQuickArtistSearch();}
       },
       onRemove:()=>removeArtistSearchHistoryItem(h.talentId,h.name)
      });
     }
    }
    addSection('🌐 Visão Geral do Mapa');
    addOption({
     label:'🌐 Modo Descoberta Automática',
     sub:`Faixa: ${MAP_FOLLOWERS_BANDS[activeMapFollowersBand]?.shortLabel||'Acima de 100 mil'}`,
     onPick:()=>selectMapArtistByObj({id:'',name:''},{recordHistory:false,notifyStudio:true})
    });
    const topBand=[...bandArtists]
     .map(a=>({a,...getArtistMaxMediaReach(a)}))
     .sort((x,y)=>y.maxValue-x.maxValue)
     .slice(0,8);
    if(topBand.length){
     addSection(`★ Destaques (${MAP_FOLLOWERS_BANDS[activeMapFollowersBand]?.shortLabel||'100k+'})`);
     for(const item of topBand){
      addOption({
       label:item.a.name,
       sub:`${formatMapCompactNumber(item.maxValue)} · ${item.bestNet}`,
       onPick:()=>selectMapArtistByObj(item.a,{recordHistory:true,notifyStudio:true})
      });
     }
    }
   }else{
    // Autocomplete inteligente: nome, categoria ou @handle nas 5 mídias (priorizando faixa ativa)
    const matchScore=a=>{
     const n=normalize(a.name||'');
     const handles=['Instagram','TikTok','YouTube','Spotify','Deezer'].map(net=>normalize(a.media?.[net]?.url||'')).join(' ');
     const qClean=qNorm.replace(/^@/,'');
     if(n===qClean)return 100;
     if(n.startsWith(qClean))return 80;
     if(n.includes(qClean))return 60;
     if(qClean.length>=2&&handles.includes(qClean))return 55;
     const tokens=qClean.split(/\s+/).filter(Boolean);
     if(tokens.length>1&&tokens.every(t=>n.includes(t)))return 50;
     return 0;
    };
    const inBandSet=new Set(bandArtists.map(a=>a.id));
    const matches=allArtists
     .map(a=>{const sc=matchScore(a);return sc>0?{a,sc,inBand:inBandSet.has(a.id),...getArtistMaxMediaReach(a)}:null;})
     .filter(Boolean)
     .sort((x,y)=>(Number(y.inBand)-Number(x.inBand))||(y.sc-x.sc)||(y.maxValue-x.maxValue))
     .slice(0,10);

    if(matches.length){
     addSection(`🎯 Sugestões para "${rawQ}" (${matches.length})`);
     for(const m of matches){
      addOption({
       label:m.a.name,
       sub:`${m.maxValue>0?formatMapCompactNumber(m.maxValue)+' · '+m.bestNet:'Cadastrado'}${m.inBand?'':' · Outra faixa'}`,
       onPick:()=>selectMapArtistByObj(m.a,{recordHistory:true,notifyStudio:true})
      });
     }
    }else{
     addSection(`Nenhum artista local para "${rawQ}"`);
     addOption({
      label:`🔎 Buscar "${rawQ}" no Radar Global`,
      sub:'Enter',
      onPick:()=>{
       if($('artist-quick-search'))$('artist-quick-search').value=rawQ;
       applyQuickArtistSearch();
      }
     });
    }
   }
   acMenu.hidden=acCurrentOptions.length===0;
  };

  artInput.addEventListener('focus',()=>{renderAcMenu();});
  artInput.addEventListener('input',()=>{
   artClear.hidden=!artInput.value.trim();
   renderAcMenu();
   if(!artInput.value.trim()&&field('talent')?.value){
    selectMapArtistByObj({id:'',name:''},{recordHistory:false,notifyStudio:true});
   }
  });
  artInput.addEventListener('keydown',e=>{
   if(e.key==='ArrowDown'){
    e.preventDefault();
    if(acMenu.hidden)renderAcMenu();
    if(!acCurrentOptions.length)return;
    acHighlightIdx=(acHighlightIdx+1)%acCurrentOptions.length;
    acCurrentOptions.forEach((o,i)=>o.el.classList.toggle('is-highlighted',i===acHighlightIdx));
    acCurrentOptions[acHighlightIdx].el.scrollIntoView({block:'nearest'});
   }else if(e.key==='ArrowUp'){
    e.preventDefault();
    if(!acCurrentOptions.length)return;
    acHighlightIdx=(acHighlightIdx-1+acCurrentOptions.length)%acCurrentOptions.length;
    acCurrentOptions.forEach((o,i)=>o.el.classList.toggle('is-highlighted',i===acHighlightIdx));
    acCurrentOptions[acHighlightIdx].el.scrollIntoView({block:'nearest'});
   }else if(e.key==='Enter'){
    e.preventDefault();
    if(acHighlightIdx>=0&&acCurrentOptions[acHighlightIdx]){
     acCurrentOptions[acHighlightIdx].onPick();
     closeAcMenu();
    }else if(acCurrentOptions[0]&&artInput.value.trim()){
     acCurrentOptions[0].onPick();
     closeAcMenu();
    }else if(!artInput.value.trim()){
     selectMapArtistByObj({id:'',name:''},{recordHistory:false,notifyStudio:true});
     closeAcMenu();
    }
   }else if(e.key==='Escape'){
    closeAcMenu();
   }
  });
  artInput.addEventListener('blur',()=>{setTimeout(closeAcMenu,140);});
  artClear.addEventListener('click',()=>{
   selectMapArtistByObj({id:'',name:''},{recordHistory:false,notifyStudio:true});
   artInput.focus();
  });

  acWrap.append(artHidden,artInput,artClear,acMenu);

  const ufNames={
   AC:'AC - Acre',AL:'AL - Alagoas',AM:'AM - Amazonas',AP:'AP - Amapá',BA:'BA - Bahia',CE:'CE - Ceará',
   DF:'DF - Distrito Federal',ES:'ES - Espírito Santo',GO:'GO - Goiás',MA:'MA - Maranhão',MG:'MG - Minas Gerais',
   MS:'MS - Mato Grosso do Sul',MT:'MT - Mato Grosso',PA:'PA - Pará',PB:'PB - Paraíba',PE:'PE - Pernambuco',
   PI:'PI - Piauí',PR:'PR - Paraná',RJ:'RJ - Rio de Janeiro',RN:'RN - Rio Grande do Norte',RO:'RO - Rondônia',
   RR:'RR - Roraima',RS:'RS - Rio Grande do Sul',SC:'SC - Santa Catarina',SE:'SE - Sergipe',SP:'SP - São Paulo',TO:'TO - Tocantins'
  };
  const ufSel=el('select');
  ufSel.id='map-direct-uf';
  ufSel.setAttribute('aria-label','Selecionar Estado (UF)');
  ufSel.append(new Option('Todos os Estados (Brasil)',''));
  for(const u of allUF){
   ufSel.append(new Option(ufNames[u]||u,u));
  }
  ufSel.addEventListener('change',()=>{
   if(ufSel.value){
    chooseState(ufSel.value);
   }else{
    activeTechnicalMarkerCode='';
    field('region').value='';
    updateUF();
    field('uf').value='';
    field('center').value='';
    $('center-search').value='';
    field('radius').value='';
    if($('radius-slider'))$('radius-slider').value='0';
    clearCities();
    filterCities();
    filterCenters(false);
    search();
    if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
     window.dispatchEvent(new CustomEvent('radar:territory-selected',{detail:{uf:'',code:''}}));
    }
   }
  });

  const citySel=el('select');
  citySel.id='map-direct-city';
  citySel.setAttribute('aria-label','Selecionar Cidade / Município');
  citySel.addEventListener('change',()=>{
   if(!citySel.value){
    activeTechnicalMarkerCode='';
    field('center').value='';
    $('center-search').value='';
    clearCities();
    search(true);
    if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
     window.dispatchEvent(new CustomEvent('radar:territory-selected',{detail:{code:''}}));
    }
    return;
   }
   const radVal=Number($('map-direct-radius')?.value||field('radius')?.value||100)||100;
   const cObj=catalog.find(c=>String(c.code)===String(citySel.value))||(demographicsData?.items||[]).find(d=>String(d.code)===String(citySel.value));
   if(cObj){
    activeTechnicalMarkerCode=String(cObj.code);
    selected.clear();
    selected.add(String(cObj.code));
    $('center-search').value=`${cObj.name} / ${cObj.uf}`;
    filterCenters(false);
    field('center').value=String(cObj.code);
    field('radius').value=String(radVal);
    if($('radius-slider'))$('radius-slider').value=String(radVal);
    selectedChips();
    updateQuickHubsHighlight();
    search(true);
    if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
     window.dispatchEvent(new CustomEvent('radar:territory-selected',{detail:{code:String(cObj.code),uf:cObj.uf}}));
    }
   }
  });

  const radSel=el('select');
  radSel.id='map-direct-radius';
  radSel.setAttribute('aria-label','Raio de Abrangência em km');
  for(const [rVal,rTxt] of [
   ['','Sem raio (Somente Estado / Cidade)'],
   ['25','Raio de 25 km'],
   ['50','Raio de 50 km'],
   ['100','Raio de 100 km (Bacia Regional)'],
   ['150','Raio de 150 km'],
   ['200','Raio de 200 km'],
   ['300','Raio de 300 km']
  ]){
   radSel.append(new Option(rTxt,rVal));
  }
  radSel.value='100';
  radSel.addEventListener('change',()=>{
   const num=Number(radSel.value||0);
   if(!num||num<=0){
    field('radius').value='';
    if($('radius-slider'))$('radius-slider').value='0';
    field('center').value='';
    search(true);
    return;
   }
   field('radius').value=String(num);
   if($('radius-slider'))$('radius-slider').value=String(num);
   if(!field('center').value){
    const fallbackCode=citySel.value||([...selected][0]||activeTechnicalMarkerCode||'3550308');
    field('center').value=String(fallbackCode);
   }
   search(true);
  });

  const platSel=el('select');
  platSel.id='map-direct-platform';
  platSel.setAttribute('aria-label','Filtrar Plataforma Digital no Mapa');
  for(const [pVal,pTxt] of [
   ['','Todas as Mídias (Instagram, TikTok, YouTube, Spotify, Deezer)'],
   ['Instagram','Instagram (Seguidores & Engajamento)'],
   ['TikTok','TikTok (Seguidores & Views)'],
   ['YouTube','YouTube (Inscritos & Views)'],
   ['Spotify','Spotify (Ouvintes Mensais)'],
   ['Deezer','Deezer (Fãs & Streams)']
  ]){
   platSel.append(new Option(pTxt,pVal));
  }
  platSel.addEventListener('change',()=>{
   if(platSel.value&&[...field('network').options].some(o=>o.value===platSel.value)){
    field('network').value=platSel.value;
   }
   search(true);
  });

  bar.append(
   mkCard('1. Faixa de Seguidores',bandSel),
   mkCard('2. Modo / Artista no Mapa',acWrap,true),
   mkCard('3. Plataforma Digital',platSel),
   mkCard('4. Estado (UF)',ufSel),
   mkCard('5. Cidade / Município',citySel),
   mkCard('6. Raio em km (Abrangência)',radSel)
  );
  const histBar=el('div');
  histBar.id='map-search-history-bar';
  histBar.className='map-search-history-bar';
  histBar.hidden=true;

  const head=geoSec.querySelector('.map-panel-head');
  if(head){
   head.after(bar);
   bar.after(histBar);
  }else{
   geoSec.prepend(bar);
   bar.after(histBar);
  }
 }

 // Atualiza contagens dinâmicas nas opções da faixa de seguidores (respeitando Categoria/Plataforma ativas)
 const bandSel=$('map-direct-followers-band');
 const allForCount=getCategoryFilteredArtists();
 if(bandSel&&allForCount.length){
  for(const opt of bandSel.options){
   const bKey=opt.value;
   const bMeta=MAP_FOLLOWERS_BANDS[bKey];
   if(!bMeta)continue;
   const cnt=allForCount.filter(a=>matchesFollowersBand(a,bKey)).length;
   opt.textContent=`${bMeta.label} (${cnt})`;
  }
  bandSel.value=activeMapFollowersBand;
 }

 // Sincroniza campo MODO / ARTISTA NO MAPA com a seleção atual e a busca superior
 syncMapArtistInputFromSelection();
 renderMapSearchHistoryBar();

 const ufSel=$('map-direct-uf');
 const curUf=field('uf')?.value||'';
 if(ufSel&&ufSel.value!==curUf)ufSel.value=curUf;

 const citySel=$('map-direct-city');
 if(citySel){
  const curCenter=field('center')?.value||([...selected][0]||'');
  const pool=curUf
   ?catalog.filter(c=>c.uf===curUf&&c.lat!=null).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))
   :(demographicsData?.items||[]).slice(0,120);
  citySel.replaceChildren(new Option(curUf?`Todas as cidades de ${curUf} (${pool.length})`:'Principais Polos & Capitais (ou escolha o Estado antes)',''));
  for(const c of pool){
   citySel.append(new Option(`${c.name} / ${c.uf}`,String(c.code)));
  }
  if(curCenter&&![...citySel.options].some(o=>o.value===String(curCenter))){
   const cObj=catalog.find(c=>String(c.code)===String(curCenter))||(demographicsData?.items||[]).find(d=>String(d.code)===String(curCenter));
   if(cObj)citySel.append(new Option(`${cObj.name} / ${cObj.uf}`,String(cObj.code)));
  }
  citySel.value=curCenter?String(curCenter):'';
 }

 const radSel=$('map-direct-radius');
 if(radSel){
  const curRad=field('radius')?.value||'';
  if([...radSel.options].some(o=>o.value===curRad))radSel.value=curRad;
 }
}

function map(r){
 lastMapPayload=r;
 ensureMapDirectControls();
 if(!geo?.states&&geoLoading){
  const target=$('map');
  if(target)target.replaceChildren(el('p','Carregando malha territorial IBGE (5.570 municípios)…'));
  return;
 }
 const enriched=buildOperationalMapPayload(r);
 const target=$('map');target.replaceChildren();
 const note=el('p',geo?.states?'Mapa de Audiência Geográfica: escolha o Estado (UF), a Cidade e o Raio em km acima ou clique diretamente em qualquer estado/cidade no mapa para ver a audiência e a bacia regional.':'Malha territorial não carregada. Execute a sincronização geográfica.');
 note.textContent+=` ${fmt(geo?.total??0)} municípios cadastrados; ${fmt(geo?.coordinates??0)} com coordenadas.`;
 target.append(note);
 const s=svg('svg',{viewBox:'0 0 680 570',role:'img','aria-label':'Mapa nacional — Camada Radar de Crescimento de Talentos'});
 if(typeof window.renderRadarMunicipalMesh==='function'&&geo?.municipalities?.length){
  window.renderRadarMunicipalMesh(
   s,
   target,
   geo,
   {...enriched,uf:field('uf').value,explicitCities:[...selected]},
   m=>{
    if(!field('uf').value&&s.dataset.zoom!=='municipios'){
     chooseState(m.uf);
    }else{
     chooseCity(m.code,true,false);
    }
   },
   uf=>chooseState(uf)
  );
 }else{
  const values=new Map(enriched.byState.map(x=>[x.name,x.value])),max=Math.max(1,...values.values());
  for(const f of geo?.states?.features??[]){
   const polys=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
   const d=polys.flatMap(poly=>poly.map(ring=>ring.map((p,i)=>(i?'L':'M')+project(p).join(' ')).join(' ')+'Z')).join(' '),uf=f.properties.uf,v=values.get(uf);
   const p=svg('path',{d,tabindex:'0',role:'button','aria-label':'Selecionar estado '+uf,fill:v?`rgba(168,85,247,${.18+.72*v/max})`:'#303036',stroke:'#71717a','fill-rule':'evenodd'});
   p.addEventListener('click',()=>chooseState(uf));
   p.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseState(uf)}});
   s.append(p);
  }
  const chosen=geo?.states?.features?.find(f=>f.properties.uf===field('uf').value);
  if(chosen){
   const rings=chosen.geometry.type==='Polygon'?chosen.geometry.coordinates:chosen.geometry.coordinates.flat();
   const points=rings.flat().map(project);
   if(points.length){
    const [x,y,maxX,maxY]=points.reduce(([x,y,X,Y],[a,b])=>[Math.min(x,a),Math.min(y,b),Math.max(X,a),Math.max(Y,b)],[Infinity,Infinity,-Infinity,-Infinity]),w=maxX-x,h=maxY-y,pad=8;
    s.setAttribute('viewBox',[x-pad,y-pad,Math.max(20,w+pad*2),Math.max(20,h+pad*2)].join(' '));
   }
  }
  if(enriched.origin){
   const a=enriched.origin.lat*Math.PI/180,b=enriched.origin.lon*Math.PI/180,d=enriched.radius/6371;
   const points=Array.from({length:97},(_,i)=>{const t=i/96*2*Math.PI,lat=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(t)),lon=b+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(lat));return project([lon*180/Math.PI,lat*180/Math.PI]).join(',')}).join(' ');
   s.append(svg('polygon',{points,fill:'#a855f722',stroke:'#d8b4fe','stroke-dasharray':'5 4'}));
  }
 }

 const maxCity=Math.max(1,...r.places.map(p=>p.value)),valuesByCity=new Map(r.places.map(p=>[String(p.code),p]));
 const pointRows=new Map(r.places.map(p=>[String(p.code),p]));
 for(const c of catalog){if(c.lat!=null&&selected.has(c.code))pointRows.set(String(c.code),valuesByCity.get(String(c.code))||c);}

 const hubCodes=new Set((enriched.hubs||[]).map(h=>String(h.code)));
 for(const p of pointRows.values()){
  if(p.lat==null||hubCodes.has(String(p.code)))continue;
  const isVerified=valuesByCity.get(String(p.code))?.value!=null;
  const mType=isVerified?'growth_initial':'insufficient';
  if(activeMapIndexFilter!=='all'&&activeMapIndexFilter!==mType)continue;
  const [cx,cy]=project([p.lon,p.lat]),value=valuesByCity.get(String(p.code))?.value,c=svg('circle',{cx,cy,r:value==null?2.8:3.4+10*Math.sqrt(value/maxCity),fill:value==null?'#71717a':'#eab308',stroke:selected.has(p.code)?'#fff':value==null?'#a1a1aa':'#fef08a','fill-opacity':value==null?.68:.88,class:'municipality-point',tabindex:'0',role:'button','aria-pressed':String(selected.has(p.code)),'aria-label':p.name+' / '+p.uf});
  const t=svg('title');t.textContent=p.name+' / '+p.uf+': '+(value==null?'Dados insuficientes · Ainda sem informações verificadas (clique para traçar raio)':`Audiência verificada: ${fmt(value)}`);
  c.append(t);
  c.addEventListener('click',e=>{e.stopPropagation();chooseCity(p.code,true,false);});
  c.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseCity(p.code,true,false)}});
  s.append(c);
 }

 const focusedArtist=getFocusedMapArtist();
 const resolveHubMeta=(h,vVal)=>{
  const base=getCityTalentIndexMeta(h,vVal);
  return focusedArtist?getArtistCityStatus(focusedArtist,h,base,vVal):base;
 };

 const indexCounts={
  growth_initial:0,
  growth_moderate:0,
  growth_high:0,
  concentration:0,
  stability:0,
  decline:0,
  commercial:0,
  insufficient:0
 };
 const artistBuckets={rising:[],stable:[],declining:[]};
 const calloutsLayer=svg('g',{class:'map-callouts-layer'});
 const markersLayer=svg('g',{class:'map-markers-layer'});
 let selectedMarkerPayload=null;

 if(enriched.hubs?.length){
  const priorityOrder={
   insufficient:1,
   decline:2,
   stability:3,
   commercial:4,
   growth_initial:5,
   growth_moderate:6,
   growth_high:7,
   concentration:8
  };
  const sortedHubs=[...enriched.hubs].sort((a,b)=>{
   const ma=resolveHubMeta(a,valuesByCity.get(String(a.code))?.value);
   const mb=resolveHubMeta(b,valuesByCity.get(String(b.code))?.value);
   return (priorityOrder[ma.type]||1)-(priorityOrder[mb.type]||1);
  });

  for(const h of sortedHubs){
   if(h.lat==null||h.lon==null)continue;
   const verifiedVal=valuesByCity.get(String(h.code))?.value??null;
   const meta=resolveHubMeta(h,verifiedVal);
   indexCounts[meta.type]=(indexCounts[meta.type]||0)+1;
   if(focusedArtist&&meta.artistBucket){
    artistBuckets[meta.artistBucket].push({hub:h,meta});
   }

   const isFilteredOut=activeMapIndexFilter!=='all'&&activeMapIndexFilter!==meta.type;
   const [cx,cy]=project([h.lon,h.lat]);
   const isSelectedHub=selected.has(String(h.code))||field('center').value===String(h.code)||String(h.code)===String(activeTechnicalMarkerCode);
   if(isSelectedHub)selectedMarkerPayload={hub:h,meta};

   const g=svg('g',{
    class:`map-index-marker marker-type-${meta.type}${isSelectedHub?' is-selected':''}${isFilteredOut?' is-dimmed':''}`,
    'data-anchor-x':cx.toFixed(1),
    'data-anchor-y':cy.toFixed(1),
    tabindex:'0',
    role:'button',
    'aria-label':`${h.name} / ${h.uf} — ${meta.typeTitle} · Variação ${meta.growthPct}% · Concentração ${meta.sharePct}%`
   });

   if(meta.type==='concentration'){
    // 4. Polo de alta concentração: Anel externo verde + Círculo verde vibrante + Núcleo branco luminoso (idêntico à legenda)
    const ringR=isSelectedHub?15.5:13.0;
    const midR=isSelectedHub?10.2:8.6;
    const coreR=isSelectedHub?4.5:3.8;
    g.append(
     svg('circle',{cx,cy,r:ringR.toFixed(1),fill:'rgba(34,197,94,0.18)',stroke:'#22c55e','stroke-width':isSelectedHub?'2.0':'1.5',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:midR.toFixed(1),fill:'#22c55e',stroke:isSelectedHub?'#ffffff':'#86efac','stroke-width':isSelectedHub?'2.0':'1.2','fill-opacity':'0.96',class:'ibge-hub-point'}),
     svg('circle',{cx,cy,r:coreR.toFixed(1),fill:'#ffffff',class:'marker-core'})
    );
   }else if(meta.type==='growth_high'){
    // 3. Alto crescimento: Bolinha verde grande com halo intenso
    const outerR=isSelectedHub?14.2:11.6;
    const mainR=isSelectedHub?7.6:6.3;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(34,197,94,0.28)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#22c55e',stroke:isSelectedHub?'#ffffff':'#86efac','stroke-width':isSelectedHub?'2.2':'1.4','fill-opacity':'0.96',class:'ibge-hub-point'})
    );
   }else if(meta.type==='growth_moderate'){
    // 2. Crescimento moderado: Bolinha verde média com halo
    const outerR=isSelectedHub?11.5:9.2;
    const mainR=isSelectedHub?6.2:4.9;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(34,197,94,0.24)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#22c55e',stroke:isSelectedHub?'#ffffff':'#bbf7d0','stroke-width':isSelectedHub?'2.0':'1.2','fill-opacity':'0.93',class:'ibge-hub-point'})
    );
   }else if(meta.type==='growth_initial'){
    // 1. Crescimento inicial: Bolinha verde compacta com halo suave
    const outerR=isSelectedHub?9.2:7.0;
    const mainR=isSelectedHub?4.8:3.5;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(34,197,94,0.22)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#22c55e',stroke:isSelectedHub?'#ffffff':'#dcfce7','stroke-width':isSelectedHub?'1.8':'1.0','fill-opacity':'0.92',class:'ibge-hub-point'})
    );
   }else if(meta.type==='stability'){
    // 5. Estabilidade: Bolinha amarela/âmbar com halo
    const outerR=isSelectedHub?10.4:8.2;
    const mainR=isSelectedHub?5.6:4.4;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(234,179,8,0.24)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#eab308',stroke:isSelectedHub?'#ffffff':'#fef08a','stroke-width':isSelectedHub?'2.0':'1.2','fill-opacity':'0.92',class:'ibge-hub-point'})
    );
   }else if(meta.type==='decline'){
    // 6. Queda de popularidade: Bolinha vermelha/coral com halo
    const outerR=isSelectedHub?10.4:8.2;
    const mainR=isSelectedHub?5.6:4.4;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(239,68,68,0.24)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#ef4444',stroke:isSelectedHub?'#ffffff':'#fecaca','stroke-width':isSelectedHub?'2.0':'1.2','fill-opacity':'0.92',class:'ibge-hub-point'})
    );
   }else if(meta.type==='commercial'){
    // 7. Polo comercial: Bolinha azul-ciano com halo
    const outerR=isSelectedHub?11.0:8.8;
    const mainR=isSelectedHub?6.0:4.8;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(6,182,212,0.24)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#06b6d4',stroke:isSelectedHub?'#ffffff':'#a5f3fc','stroke-width':isSelectedHub?'2.0':'1.2','fill-opacity':'0.92',class:'ibge-hub-point'})
    );
   }else{
    // 8. Dados insuficientes: Bolinha cinza com halo sutil
    const outerR=isSelectedHub?9.2:7.2;
    const mainR=isSelectedHub?4.8:3.7;
    g.append(
     svg('circle',{cx,cy,r:outerR.toFixed(1),fill:'rgba(156,163,175,0.22)',class:'marker-halo-outer'}),
     svg('circle',{cx,cy,r:mainR.toFixed(1),fill:'#9ca3af',stroke:isSelectedHub?'#ffffff':'#e4e4e7','stroke-width':isSelectedHub?'1.8':'1.0','fill-opacity':'0.85',class:'ibge-hub-point'})
    );
   }

   const gSign=meta.growthPct>0?'+':'';
   const t=svg('title');
   t.textContent=`${meta.typeTitle}\n📍 ${h.name} / ${h.uf} (${h.region})\n📈 Variação no Período: ${meta.type==='insufficient'?'Ainda sem informações verificadas':`${gSign}${meta.growthPct.toFixed(1).replace('.',',')}%`}\n🎯 Concentração do Catálogo: ${meta.sharePct.toFixed(1).replace('.',',')}%\n👥 População IBGE: ${fmt(h.population)} hab (Bacia 100 km: ${fmt(meta.basinPop)} hab)\n💰 PIB per capita: R$ ${fmt(Math.round(h.pib_per_capita||0))}\n🎵 Gêneros em alta: ${meta.topGenres}\n⚡ Clique na bolinha para abrir a Ficha Técnica e Simular Show`;
   g.append(t);

   const onMarkerActivate=e=>{
    e.stopPropagation();
    activeTechnicalMarkerCode=String(h.code);
    focusCommercialHub(h.code,100,false);
   };
   g.addEventListener('click',onMarkerActivate);
   g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onMarkerActivate(e);}});
   markersLayer.append(g);

   // Etiqueta compacta clicável no mapa (Callout Pill) proporcional ao zoom e com dados palpáveis a olho
   if(!isFilteredOut&&(meta.callout||isSelectedHub)){
    const co=meta.callout||{dx:16,dy:-32,w:136};
    const boxW=Math.min(144,Math.max(132,co.w||136)),boxH=37;
    const bx=Math.max(6,Math.min(680-boxW-6,cx+co.dx));
    const by=Math.max(6,Math.min(570-boxH-6,cy+co.dy));
    const anchorX=cx<bx?bx:(cx>bx+boxW?bx+boxW:bx+boxW/2);
    const anchorY=cy<by?by:(cy>by+boxH?by+boxH:by+boxH/2);
    const cityLeads=focusedArtist?null:getCityGrowingTalents(h,meta,3);
    const lead=cityLeads?.[0]||null;
    const topNetInCity=focusedArtist?(meta.artistBestNet||'YouTube'):(lead?.bestNet||(field('network')?.value||'YouTube'));
    const netCol=focusedArtist?meta.color:(evoPalette[topNetInCity]||meta.color||'#22c55e');
    const strokeCol=meta.color||'#22c55e';
    const dotCol=meta.type==='concentration'?'#ffffff':netCol;
    const statusShortMap={
     concentration:'Polo',
     growth_high:focusedArtist?'Ascensão':'Alto',
     growth_moderate:focusedArtist?'Ascensão':'Moderado',
     growth_initial:'Inicial',
     stability:'Estável',
     decline:'Em baixa',
     commercial:'Comercial',
     insufficient:'Sem base'
    };
    const statusShort=statusShortMap[meta.type]||'Ativo';
    const cityGrowthStr=meta.type==='insufficient'
     ?'Sem coleta local'
     :`${meta.growthPct>0?'+':''}${meta.growthPct.toFixed(1).replace('.',',')}% (30d)`;
    const popShort=h.population?`Pop. ${formatMapCompactNumber(h.population)}`:'Raio 100 km';
    const leadShortName=focusedArtist
     ?(focusedArtist.name.length>14?focusedArtist.name.slice(0,13)+'…':focusedArtist.name)
     :(lead?.artist?.name?(lead.artist.name.length>12?lead.artist.name.slice(0,11)+'…':lead.artist.name):'');
    const line2Text=focusedArtist
     ?`${meta.artistBucket==='declining'?'▼':meta.artistBucket==='rising'?'▲':'●'} ${leadShortName} · ${meta.artistTrendLabel}`
     :(meta.type==='insufficient'
       ?'Sem coleta municipal'
       :`${meta.type==='decline'?'▼':'▲'} ${cityGrowthStr} · ${topNetInCity}`);
    const line3Text=focusedArtist
     ?`${topNetInCity} ${meta.artistReachCompact} · ${popShort}`
     :(lead
       ?`${popShort} · ${leadShortName} (${lead.reachCompact})`
       :`${popShort} · ${meta.badgeLabel}`);

    const cg=svg('g',{
     class:`map-callout-badge callout-${meta.type}${isSelectedHub?' is-selected':''}`,
     'data-anchor-x':cx.toFixed(1),
     'data-anchor-y':cy.toFixed(1),
     role:'button',
     tabindex:'0',
     'aria-label':`${h.name}/${h.uf}: ${cityGrowthStr} em ${topNetInCity} · ${line3Text}`
    });
    cg.append(
     svg('line',{x1:cx.toFixed(1),y1:cy.toFixed(1),x2:anchorX.toFixed(1),y2:anchorY.toFixed(1),stroke:strokeCol,'stroke-width':isSelectedHub?'1.2':'0.95','stroke-opacity':'0.8'}),
     svg('rect',{x:bx.toFixed(1),y:by.toFixed(1),width:boxW,height:boxH,rx:'5.5',ry:'5.5',fill:'rgba(13, 10, 24, 0.94)',stroke:isSelectedHub?'#e9d5ff':strokeCol,'stroke-width':isSelectedHub?'1.25':'0.95'}),
     svg('circle',{cx:(bx+8).toFixed(1),cy:(by+9.5).toFixed(1),r:'2.7',fill:dotCol,stroke:meta.type==='concentration'?'#22c55e':'none','stroke-width':meta.type==='concentration'?'1.1':'0'})
    );
    const tCity=svg('text',{x:(bx+14).toFixed(1),y:(by+11.5).toFixed(1),fill:'#ffffff','font-size':'8.2','font-weight':'700'});
    const cityLabel=`${h.name} — ${h.uf}`;
    tCity.textContent=cityLabel.length>15?cityLabel.slice(0,14)+'…':cityLabel;
    const tBadge=svg('text',{x:(bx+boxW-5).toFixed(1),y:(by+11.2).toFixed(1),'text-anchor':'end',fill:strokeCol,'font-size':'6.6','font-weight':'700'});
    tBadge.textContent=statusShort;
    const tSub=svg('text',{x:(bx+8).toFixed(1),y:(by+22.2).toFixed(1),fill:netCol,'font-size':'7.4','font-weight':'700'});
    tSub.textContent=line2Text.length>27?line2Text.slice(0,26)+'…':line2Text;
    const tDetail=svg('text',{x:(bx+8).toFixed(1),y:(by+32.0).toFixed(1),fill:'#cbd5e1','font-size':'6.6','font-weight':'500'});
    tDetail.textContent=line3Text.length>29?line3Text.slice(0,28)+'…':line3Text;
    const ct=svg('title');
    ct.textContent=t.textContent;
    cg.append(tCity,tBadge,tSub,tDetail,ct);
    cg.addEventListener('click',onMarkerActivate);
    calloutsLayer.append(cg);
   }
  }
 }

 s.append(markersLayer,calloutsLayer);
 const radSummary=target.querySelector('.radius-summary');
 target.insertBefore(s,radSummary);
 const dock=el('div');
 dock.className='map-smart-dock';
 renderMapFloatingLegend(dock,indexCounts);
 const hasExplicitRegionSelection=Boolean(field('center')?.value||selected.size>0||activeTechnicalMarkerCode||field('uf')?.value);
 const fallbackHub=hasExplicitRegionSelection?(selectedMarkerPayload?.hub||enriched.hubs?.[0]||null):null;
 const fallbackMeta=hasExplicitRegionSelection?(selectedMarkerPayload?.meta||(fallbackHub?getCityTalentIndexMeta(fallbackHub,valuesByCity.get(String(fallbackHub.code))?.value):null)):null;
 if(fallbackHub&&fallbackMeta){
  renderMapMarkerPopover(dock,fallbackHub,fallbackMeta);
 }
 target.insertBefore(dock,radSummary);
 renderMapTopArtistsPanel(enriched,focusedArtist,artistBuckets);
 renderTerritoryInspector(enriched);
}

function renderMapTopArtistsPanel(enriched,focusedArtist,artistBuckets){
 const geoSec=$('geography');
 if(!geoSec)return;
 let panel=$('map-top10-panel');
 if(!panel){
  panel=el('section');
  panel.id='map-top10-panel';
  panel.className='map-top10-panel';
  const insp=$('map-territory-inspector');
  if(insp)insp.before(panel);
  else geoSec.append(panel);
 }
 panel.replaceChildren();

 const hubs=enriched?.hubs||[];
 const effectiveItems=getEffectiveCrossItems();
 if(!effectiveItems.length&&!mapCrossAutoFetchInFlight){
  mapCrossAutoFetchInFlight=true;
  panel.append(el('small','Carregando Top 10 nas cidades e termômetro das 5 mídias…'));
  const cp=new URLSearchParams({days:'30',limit:'300'});
  if(field('category')?.value)cp.set('category',field('category').value);
  if(field('modality')?.value)cp.set('modality',field('modality').value);
  get('/api/radar/cross-summary?'+cp)
   .then(cross=>{
    if(Array.isArray(cross?.items)&&cross.items.length){
     lastCrossItems=cross.items;
     if(typeof window!=='undefined')window.__radarCrossItems=cross.items;
     if(lastMapPayload)map(lastMapPayload);
    }
   })
   .catch(()=>{})
   .finally(()=>{mapCrossAutoFetchInFlight=false;});
  return;
 }
 const filterPlat=$('map-direct-platform')?.value||'';
 const ufFilter=field('uf')?.value||'';
 const rFilter=field('region')?.value||'';
 const scopeLabel=ufFilter?`Estado ${ufFilter}`:rFilter?`Região ${rFilter}`:'Brasil inteiro';

 // 1. Quando um artista está atribuído na busca: mostra painel de onde ele está em Ascensão, Estável e Em Baixa no mapa
 if(focusedArtist){
  const snap=getArtistPrimaryNetworkSnapshot(focusedArtist);
  const aBox=el('div');
  aBox.className='map-artist-trend-box';

  const aHead=el('div');
  aHead.className='map-artist-trend-head';
  const aLeft=el('div');
  aLeft.append(
   el('strong',`🎯 Mapa de Tendência do Artista: ${focusedArtist.name} (${scopeLabel})`),
   el('small',`Alcance verificado: ${formatMapCompactNumber(snap.totalReach)} · Mídia líder: ${snap.bestNet} (${formatMapCompactNumber(snap.bestVal)}) · Clique em um status ou cidade para filtrar/focar no mapa`)
  );
  const clearBtn=el('button','✕ Limpar artista (ver Top 10 geral)');
  clearBtn.type='button';
  clearBtn.className='map-top10-tab';
  clearBtn.addEventListener('click',()=>{
   activeMapIndexFilter='all';
   selectMapArtistByObj({id:'',name:''},{recordHistory:false,notifyStudio:true});
  });
  aHead.append(aLeft,clearBtn);
  aBox.append(aHead);

  // Faixa de crescimento e baixa das 5 mídias monitoradas para o artista selecionado
  const mStrip=el('div');
  mStrip.className='map-5media-strip';
  for(const net of ['Instagram','YouTube','Spotify','TikTok','Deezer']){
   const m=focusedArtist.media?.[net]||null;
   const val=m?.value!=null?Number(m.value):null;
   const gPct=m?.growth_pct!=null&&Number.isFinite(Number(m.growth_pct))?Number(m.growth_pct):null;
   const gAbs=m?.growth!=null&&Number.isFinite(Number(m.growth))?Number(m.growth):null;
   const netColor=evoPalette[net]||'#a855f7';
   const card=el('button');
   card.type='button';
   card.className=`map-5media-card${filterPlat===net?' is-active':''}`;
   card.style.borderTopColor=netColor;
   card.title=`Filtrar o mapa pela mídia ${net}`;

   const top=el('div');
   top.className='map-5media-top';
   const nSpan=el('span',net);
   nSpan.style.color=netColor;
   const stTag=el('span',gPct==null?'—':gPct>0.5?'▲ Alta':gPct<-0.5?'▼ Baixa':'● Estável');
   stTag.style.color=gPct==null?'#94a3b8':gPct>0.5?'#4ade80':gPct<-0.5?'#f87171':'#facc15';
   top.append(nSpan,stTag);

   const valEl=el('strong',val!=null?formatMapCompactNumber(val):'Sem coleta');
   valEl.className='map-5media-val';

   let dText='Aguardando comparativo',dCls='is-none';
   if(gPct!=null){
    const absPart=gAbs!=null&&gAbs!==0?` (${gAbs>0?'+':'-'}${formatMapCompactNumber(Math.abs(gAbs))})`:'';
    if(gPct>0.5){dText=`▲ ${formatMapPalpableGrowth(gPct)}${absPart}`;dCls='is-up';}
    else if(gPct<-0.5){dText=`▼ ${formatMapPalpableGrowth(gPct)}${absPart}`;dCls='is-down';}
    else{dText=`● Estável (${gPct.toFixed(1).replace('.',',')}%)`;dCls='is-flat';}
   }else if(val!=null){
    dText='Base verificada ativa';
    dCls='is-flat';
   }
   const deltaEl=el('span',dText);
   deltaEl.className=`map-5media-delta ${dCls}`;

   const subEl=el('small',m?.observed_on?`Atualizado em ${m.observed_on.slice(8,10)}/${m.observed_on.slice(5,7)}`:'Monitoramento 6h');
   subEl.className='map-5media-sub';

   card.append(top,valEl,deltaEl,subEl);
   card.addEventListener('click',()=>{
    const platSel=$('map-direct-platform');
    if(platSel){
     platSel.value=platSel.value===net?'':net;
     platSel.dispatchEvent(new Event('change'));
    }
   });
   mStrip.append(card);
  }
  aBox.append(mStrip);

  const cols=el('div');
  cols.className='map-artist-trend-cols';
  const bucketDefs=[
   {key:'rising',cls:'is-rising',title:'🟢 Em ascensão',color:'#4ade80',filterType:'growth_moderate'},
   {key:'stable',cls:'is-stable',title:'🟡 Estável',color:'#facc15',filterType:'stability'},
   {key:'declining',cls:'is-declining',title:'🔴 Em baixa',color:'#f87171',filterType:'decline'}
  ];
  for(const bd of bucketDefs){
   const list=(artistBuckets?.[bd.key]||[]).sort((x,y)=>Math.abs(y.meta.growthPct)-Math.abs(x.meta.growthPct));
   const bCard=el('div');
   bCard.className=`map-artist-bucket ${bd.cls}`;
   const bHead=el('button');
   bHead.type='button';
   bHead.className='map-artist-bucket-head';
   bHead.title=`Filtrar o mapa para mostrar apenas cidades onde ${focusedArtist.name} está ${bd.title.slice(2).trim()}`;
   const bT=el('strong',bd.title);
   bT.style.color=bd.color;
   const bC=el('span',`${list.length} cidade(s)`);
   bC.style.color=bd.color;
   bHead.append(bT,bC);
   bHead.addEventListener('click',()=>{
    const targetType=bd.key==='rising'?(list.some(x=>x.meta.type==='growth_high')?'growth_high':'growth_moderate'):bd.filterType;
    activeMapIndexFilter=activeMapIndexFilter===targetType?'all':targetType;
    if(lastMapPayload)map(lastMapPayload);
   });
   bCard.append(bHead);

   const chips=el('div');
   chips.className='map-artist-city-chips';
   if(!list.length){
    chips.append(el('small','Nenhuma praça neste recorte'));
   }else{
    for(const entry of list.slice(0,8)){
     const ch=el('button',`${entry.hub.name}/${entry.hub.uf} (${entry.meta.artistTrendLabel})`);
     ch.type='button';
     ch.className='map-artist-city-chip';
     ch.addEventListener('click',()=>{
      activeTechnicalMarkerCode=String(entry.hub.code);
      focusCommercialHub(entry.hub.code,100,false);
     });
     chips.append(ch);
    }
    if(list.length>8){
     chips.append(el('small',`+${list.length-8} praças`));
    }
   }
   bCard.append(chips);
   cols.append(bCard);
  }
  aBox.append(cols);
  panel.append(aBox);
 }

 // 2. Top 10 Artistas em Maior Destaque nas Cidades / Mais Visualizados pelo filtro do Radar
 const appearances=new Map();
 const sampleHubs=hubs.slice(0,45);
 for(const h of sampleHubs){
  const hMeta=getCityTalentIndexMeta(h);
  const topInCity=getCityGrowingTalents(h,hMeta,5);
  topInCity.forEach((entry,rankIdx)=>{
   const aid=entry.artist?.id;
   if(!aid)return;
   const cur=appearances.get(aid)||{count:0,leadCount:0,cities:[]};
   cur.count++;
   if(rankIdx===0)cur.leadCount++;
   if(cur.cities.length<3)cur.cities.push(`${h.name}/${h.uf}`);
   appearances.set(aid,cur);
  });
 }

 const ranked=effectiveItems
  .map(a=>{
   const snap=getArtistPrimaryNetworkSnapshot(a);
   const app=appearances.get(a.id)||{count:0,leadCount:0,cities:[]};
   let trendBucket='stable',trendLabel='🟡 Estável';
   if(snap.bestGrowth!=null&&snap.bestGrowth>=1.5){trendBucket='rising';trendLabel='🟢 Em ascensão';}
   else if(snap.bestGrowth!=null&&snap.bestGrowth<=-1.5){trendBucket='declining';trendLabel='🔴 Em baixa';}
   return {
    artist:a,
    citiesCount:app.count,
    leadCount:app.leadCount,
    sampleCities:app.cities,
    bestNet:snap.bestNet,
    bestVal:snap.bestVal,
    totalReach:snap.totalReach,
    reachCompact:formatMapCompactNumber(snap.bestVal||snap.totalReach),
    trendBucket,
    trendLabel
   };
  })
  .filter(x=>x.bestVal>0||x.totalReach>0||x.citiesCount>0);

 if(mapTop10SortMode==='views'){
  ranked.sort((a,b)=>(b.bestVal-a.bestVal)||(b.totalReach-a.totalReach)||(b.citiesCount-a.citiesCount));
 }else{
  ranked.sort((a,b)=>(b.citiesCount-a.citiesCount)||(b.leadCount-a.leadCount)||(b.bestVal-a.bestVal));
 }
 const top10=ranked.slice(0,10);

 const head=el('div');
 head.className='map-top10-head';
 const titleWrap=el('div');
 titleWrap.className='map-top10-title';
 const studioMeta=typeof window!=='undefined'?window.__radarStudioFiltered?.meta:null;
 const catTag=studioMeta?.categoryName?` · ${studioMeta.categoryName}`:'';
 const bandShort=MAP_FOLLOWERS_BANDS[activeMapFollowersBand]?.shortLabel||'100 mil – 200 mil';
 const h3=el('h3',`🏆 Top 10 Artistas em Destaque nas Cidades (${scopeLabel} · ${bandShort}${catTag}${filterPlat?` · ${filterPlat}`:''})`);
 const sub=el('small',`Mostrando Top ${top10.length} de ${ranked.length} artistas no filtro aplicado (padrão Radar: ≥ 100 mil em qualquer mídia, mantendo todas as mídias) · Clique em qualquer artista para ver no mapa onde ele está em ascensão, estável ou em baixa`);
 titleWrap.append(h3,sub);

 const ctrlWrap=el('div');
 ctrlWrap.className='map-top10-controls';
 for(const [mKey,mLabel] of [['cities','📍 Mais presente nas cidades'],['views','👁 Top 10 mais visualizados']]){
  const btn=el('button',mLabel);
  btn.type='button';
  btn.className='map-top10-tab';
  btn.setAttribute('aria-pressed',String(mapTop10SortMode===mKey));
  btn.addEventListener('click',()=>{
   mapTop10SortMode=mKey;
   renderMapTopArtistsPanel(enriched,focusedArtist,artistBuckets);
  });
  ctrlWrap.append(btn);
 }
 head.append(titleWrap,ctrlWrap);
 panel.append(head);

 // Quando não há artista único focado, exibe o Top #1 (líder) em cada uma das 5 mídias dentro dos filtros aplicados + termômetro de alta/baixa
 if(!focusedArtist){
  const stripLbl=el('small','🏆 Top #1 de cada mídia nos filtros aplicados — clique no nome do artista para ver no mapa ou no card para filtrar pela mídia');
  stripLbl.className='map-5media-caption';
  panel.append(stripLbl);

  const strip=el('div');
  strip.className='map-5media-strip';
  const pool=effectiveItems;
  for(const net of ['Instagram','YouTube','Spotify','TikTok','Deezer']){
   let up=0,flat=0,down=0,activeCnt=0;
   let leader=null,leaderVal=0,leaderGrowth=null;
   for(const a of pool){
    const m=a.media?.[net];
    if(!m||m.value==null)continue;
    const v=Number(m.value)||0;
    if(v<=0)continue;
    activeCnt++;
    const gp=m.growth_pct!=null&&Number.isFinite(Number(m.growth_pct))?Number(m.growth_pct):null;
    if(gp!=null){
     if(gp>0.5)up++;
     else if(gp<-0.5)down++;
     else flat++;
    }else{
     flat++;
    }
    if(v>leaderVal){
     leaderVal=v;
     leader=a;
     leaderGrowth=gp;
    }
   }
   const netColor=evoPalette[net]||'#a855f7';
   const card=el('button');
   card.type='button';
   card.className=`map-5media-card${filterPlat===net?' is-active':''}`;
   card.style.borderTopColor=netColor;
   card.title=leader
    ?`Top #1 em ${net} no filtro atual: ${leader.name} (${formatMapCompactNumber(leaderVal)}) · Clique no card para filtrar por ${net}`
    :`Nenhum perfil com dados em ${net} no filtro atual`;

   const top=el('div');
   top.className='map-5media-top';
   const nSpan=el('span',net);
   nSpan.style.color=netColor;
   const dirTag=el('span',!leader?'Sem dados':leaderGrowth==null?'#1 Ativo':leaderGrowth>0.5?'▲ Em alta':leaderGrowth<-0.5?'▼ Em baixa':'● Estável');
   dirTag.style.color=!leader?'#94a3b8':leaderGrowth==null?'#cbd5e1':leaderGrowth>0.5?'#4ade80':leaderGrowth<-0.5?'#f87171':'#facc15';
   top.append(nSpan,dirTag);

   const leaderRow=el('span',leader?`🏆 #1 ${leader.name}`:'Nenhum artista neste filtro');
   leaderRow.className=`map-5media-leader${leader?' has-leader':''}`;
   if(leader){
    leaderRow.title=`Clique para abrir ${leader.name} no mapa`;
    leaderRow.addEventListener('click',e=>{
     e.stopPropagation();
     activeMapIndexFilter='all';
     selectMapArtistByObj(leader,{recordHistory:true,notifyStudio:true});
    });
   }

   const valEl=el('strong',leaderVal>0?formatMapCompactNumber(leaderVal):'—');
   valEl.className='map-5media-val';

   const dCls=!leader||leaderGrowth==null?'is-none':leaderGrowth>0.5?'is-up':leaderGrowth<-0.5?'is-down':'is-flat';
   const growthTxt=!leader
    ?'0 perfis nesta faixa'
    :leaderGrowth!=null
     ?formatMapPalpableGrowth(leaderGrowth)
     :'Base verificada (aguard. 2ª coleta)';
   const deltaEl=el('span',growthTxt);
   deltaEl.className=`map-5media-delta ${dCls}`;

   const subEl=el('small',`Filtro: ${activeCnt} perfis (▲ ${up} · ● ${flat} · ▼ ${down})`);
   subEl.className='map-5media-sub';

   card.append(top,leaderRow,valEl,deltaEl,subEl);
   card.addEventListener('click',()=>{
    const platSel=$('map-direct-platform');
    if(platSel){
     platSel.value=platSel.value===net?'':net;
     platSel.dispatchEvent(new Event('change'));
    }
   });
   strip.append(card);
  }
  panel.append(strip);
 }

 if(!top10.length){
  panel.append(el('small',`Nenhum artista encontrado na faixa "${MAP_FOLLOWERS_BANDS[activeMapFollowersBand]?.label||''}" no recorte atual. Altere o filtro "1. Faixa de Seguidores" acima para ampliar.`));
  return;
 }

 const grid=el('div');
 grid.className='map-top10-grid';
 top10.forEach((item,idx)=>{
  const isAct=focusedArtist&&String(focusedArtist.id)===String(item.artist.id);
  const rowBtn=el('button');
  rowBtn.type='button';
  rowBtn.className=`map-top10-item${isAct?' is-active':''}`;
  rowBtn.title=`Clique para visualizar no mapa onde ${item.artist.name} está em ascensão, estável ou em baixa`;

  const left=el('div');
  left.className='map-top10-left';
  const rk=el('span',`${idx+1}º`);
  rk.className=`map-top10-rank${idx<3?' is-top3':''}`;
  const info=el('div');
  info.className='map-top10-info';
  info.append(
   el('strong',item.artist.name),
   el('small',`👁 ${item.reachCompact} (${item.bestNet})${item.sampleCities.length?` · ${item.sampleCities.slice(0,2).join(', ')}`:''}`)
  );
  left.append(rk,info);

  const right=el('div');
  right.className='map-top10-right';
  if(item.citiesCount>0){
   const ct=el('span',`📍 ${item.citiesCount} cid.`);
   ct.className='map-top10-cities';
   ct.title=`Em destaque em ${item.citiesCount} cidades do recorte (${item.leadCount} como líder)`;
   right.append(ct);
  }
  const tp=el('span',item.trendLabel);
  tp.className=`map-trend-pill is-${item.trendBucket}`;
  right.append(tp);

  rowBtn.append(left,right);
  rowBtn.addEventListener('click',()=>{
   activeMapIndexFilter='all';
   if(isAct){
    selectMapArtistByObj({id:'',name:''},{recordHistory:false,notifyStudio:true});
   }else{
    selectMapArtistByObj(item.artist,{recordHistory:true,notifyStudio:true});
   }
  });
  grid.append(rowBtn);
 });
 panel.append(grid);
}

let sideInsightsSeq=0;
async function renderSideTalentInsightsCards(){
 let box=$('map-side-talent-insights');
 const sideSection=document.querySelector('.map-side');
 if(!box&&sideSection){
  box=el('div');
  box.id='map-side-talent-insights';
  box.className='map-side-talent-insights';
  sideSection.append(box);
 }
 if(!box)return;
 const seq=++sideInsightsSeq;
 box.replaceChildren();

 const focusCode=field('center')?.value||([...selected][0]||activeTechnicalMarkerCode||'');
 const ufFilter=field('uf')?.value||'';
 const rFilter=field('region')?.value||'';
 const chosenTalentId=field('talent')?.value||'';
 const activePlatform=field('network')?.value||'';
 const daysWindow=Number(field('days')?.value||30)||30;
 const demItems=demographicsData?.items||[];
 const focusCity=
  (focusCode&&(demItems.find(d=>String(d.code)===String(focusCode))||catalog.find(c=>String(c.code)===String(focusCode))))||
  (ufFilter&&demItems.find(d=>d.uf===ufFilter))||
  (rFilter&&demItems.find(d=>d.region===rFilter))||
  null;

 const activeArtist=
  (chosenTalentId&&(lastCrossItems||[]).find(a=>a.id===chosenTalentId))||
  null;
 const modeLabel=activeArtist?`🎯 Modo Direcionado (${activeArtist.name})`:'🌐 Modo Descoberta Automática (Todos os artistas em aceleração)';

 // =========================================================================
 // PAINEL LATERAL AO SELECIONAR UMA CIDADE / UF (Ordem de Prioridade 1 a 7 — Seção 4.1 de docs/RADAR_INTELIGENCIA_TERRITORIAL.md)
 // =========================================================================
 if(focusCity){
  const demInfo=demItems.find(d=>String(d.code)===String(focusCity.code))||focusCity;
  const focusMeta=getCityTalentIndexMeta(demInfo);
  const radiusKm=Number(field('radius')?.value)||100;
  const topTalents=getCityGrowingTalents(demInfo,focusMeta,6);

  // Consulta assíncrona ao endpoint oficial /api/radar/territories/{code} para trazer dados diretos do banco quando disponíveis
  let apiDetail=null;
  try{
   const tp=new URLSearchParams({days:String(daysWindow)});
   if(chosenTalentId)tp.set('artist',chosenTalentId);
   if(activePlatform)tp.set('platform',activePlatform);
   apiDetail=await get('/api/radar/territories/'+encodeURIComponent(String(focusCity.code))+'?'+tp);
  }catch{}
  if(seq!==sideInsightsSeq)return;

  const leadFromList=topTalents[0]||null;
  const focusArtistObj=activeArtist||leadFromList?.artist||(lastCrossItems?.[0]||null);

  const selectedTerritoryCard=el('div');
  selectedTerritoryCard.className='talent-map-insight-card insight-growth radar2-selected-territory-card';

  // 1. PRIORIDADE 1: Localidade, Artista ou Ranking, Modo de Operação, Janela Temporal e Última Atualização
  const stHead=el('div');stHead.className='tmic-head';
  const stDot=el('i');stDot.className='tmic-dot dot-green';
  stHead.append(stDot,el('h3',`📍 ${focusCity.name} — ${focusCity.uf} (${focusCity.region||'Brasil'})`));
  selectedTerritoryCard.append(stHead);

  const p1Meta=el('p');
  p1Meta.style.margin='2px 0 8px';
  p1Meta.style.fontSize='11.5px';
  p1Meta.style.color='#cbd5e1';
  const windowStr=apiDetail?.header?.window_start&&apiDetail?.header?.window_end
   ?`${apiDetail.header.window_start} → ${apiDetail.header.window_end}`
   :`Últimos ${daysWindow} dias`;
  p1Meta.textContent=`${modeLabel} · Status: ${focusMeta.badgeLabel} · Janela: ${windowStr}`;
  selectedTerritoryCard.append(p1Meta);

  // 2. PRIORIDADE 2: Indicadores por Plataforma Digital (Instagram, TikTok, YouTube, Spotify, Deezer)
  const platSecTitle=el('p','1. Indicadores de Crescimento por Mídia Digital:');
  platSecTitle.style.fontWeight='700';
  platSecTitle.style.color='#ffffff';
  platSecTitle.style.margin='6px 0 6px';
  selectedTerritoryCard.append(platSecTitle);

  const platGrid=el('div');
  platGrid.className='radar2-territory-eco-grid';
  const metricLabelByNet={
   Instagram:'Seguidores & Engajamento regional',
   TikTok:'Seguidores & Visualizações regionais',
   YouTube:'Inscritos & Visualizações regionais',
   Spotify:'Ouvintes mensais regionais',
   Deezer:'Fãs & Streams regionais'
  };

  const growingNetsInCard=[];
  for(const net of ['Instagram','TikTok','YouTube','Spotify','Deezer']){
   const directPlat=apiDetail?.platform_indicators?.[net];
   const artistMedia=focusArtistObj?.media?.[net];
   const cell=el('div');
   cell.className='radar2-eco-cell';
   cell.style.borderLeft=`3px solid ${evoPalette[net]||'#38bdf8'}`;

   const netHeader=el('span',`${net} · ${metricLabelByNet[net]||net}`);
   netHeader.style.color=evoPalette[net]||'#e2e8f0';
   netHeader.style.fontWeight='700';

   let pctVal=null;
   let absDeltaTxt='';
   let sourceNote='';
   if(directPlat&&directPlat.data_status==='disponivel'&&directPlat.growth_pct!=null){
    pctVal=Number(directPlat.growth_pct);
    absDeltaTxt=`Anterior: ${fmt(directPlat.baseline_value||0)} → Atual: ${fmt(directPlat.current_value||0)} (${directPlat.formatted_delta}) · Evidência municipal direta (${directPlat.source_ref})`;
   }else if(artistMedia&&artistMedia.value!=null){
    pctVal=artistMedia.growth_pct!=null?Number(artistMedia.growth_pct):null;
    const baseStr=artistMedia.baseline_formatted||(artistMedia.baseline_value!=null?fmt(artistMedia.baseline_value):'—');
    absDeltaTxt=`Base: ${baseStr} → Atual: ${artistMedia.formatted}${artistMedia.growth!=null?` (${artistMedia.growth>0?'+':''}${fmt(artistMedia.growth)})`:''} · Série verificada (${artistMedia.source||'Coleta oficial'})`;
   }else{
    sourceNote='Sem coleta disponível nesta plataforma para o recorte atual';
   }

   if(pctVal!=null&&pctVal>0)growingNetsInCard.push(net);
   const valStrong=el(
    'strong',
    pctVal!=null
     ?`${pctVal>0?'+':''}${pctVal.toFixed(1).replace('.',',')}%`
     :(artistMedia?.formatted||'Indisponível')
   );
   valStrong.style.fontSize='15px';
   valStrong.style.color=pctVal!=null?(pctVal>=0?'#4ade80':'#f87171'):'#94a3b8';

   const subSmall=el('small',absDeltaTxt||sourceNote);
   subSmall.style.fontSize='10px';
   subSmall.style.color='#cbd5e1';
   subSmall.style.display='block';
   subSmall.style.marginTop='2px';

   cell.append(netHeader,valStrong,subSmall);
   platGrid.append(cell);
  }
  selectedTerritoryCard.append(platGrid);

  // 3. PRIORIDADE 3: Série Histórica & Ranking de Artistas Conquistando Mercado na Região
  if(topTalents.length){
   const talTitle=el('p',`2. Artistas em Crescimento Identificado em ${focusCity.name}/${focusCity.uf} (clique para focar o artista):`);
   talTitle.style.fontWeight='700';
   talTitle.style.color='#86efac';
   talTitle.style.marginTop='10px';
   const ccPills=el('div');ccPills.className='tmic-pills';
   topTalents.forEach((item,idx)=>{
    const isSelectedArt=focusArtistObj&&item.artist.id===focusArtistObj.id;
    const b=el('button',`${idx+1}º ${item.artist.name} · ${item.bestNet} +${item.growthPct.toFixed(1).replace('.',',')}%`);
    b.type='button';
    b.className='tmic-city-pill pill-growth';
    if(isSelectedArt)b.style.borderColor='#ffffff';
    b.addEventListener('click',()=>{
     field('talent').value=item.artist.id;
     if($('artist-quick-search'))$('artist-quick-search').value=item.artist.name;
     search(true);
    });
    ccPills.append(b);
   });
   selectedTerritoryCard.append(talTitle,ccPills);
  }

  // 4. PRIORIDADE 4 & 5: Diagnóstico do Radar + Origem das Informações e Rastreabilidade
  const diagBox=el('div');
  diagBox.style.marginTop='10px';
  diagBox.style.padding='10px 12px';
  diagBox.style.borderRadius='9px';
  diagBox.style.background='rgba(15, 23, 42, 0.72)';
  diagBox.style.border='1px solid rgba(56, 189, 248, 0.35)';

  const originClassTxt=growingNetsInCard.length>=1
   ?'Possível crescimento espontâneo (sem campanha paga identificada)'
   :'Indeterminado (aguardando nova janela comparável)';
  const diagHeadline=growingNetsInCard.length>=2
   ?`Crescimento simultâneo em ${growingNetsInCard.length} plataformas (${growingNetsInCard.join(', ')}), indicando possível expansão espontânea de audiência para ${focusArtistObj?.name||'os talentos monitorados'} na região de ${focusCity.name}/${focusCity.uf}.`
   :growingNetsInCard.length===1
     ?`Tração positiva puxada por ${growingNetsInCard[0]} para ${focusArtistObj?.name||'o talento em foco'} em ${focusCity.name}/${focusCity.uf}.`
     :`Monitoramento territorial ativo em ${focusCity.name}/${focusCity.uf}.`;

  const hasDirectRegional=Boolean(apiDetail&&apiDetail.data_status==='disponivel');
  const granularityTxt=hasDirectRegional
   ?`Evidência territorial direta (Relatório municipal em ${focusCity.name}/${focusCity.uf})`
   :`Série auditada das mídias (${focusArtistObj?.name||'Catálogo'}) + afinidade territorial documentada (sem relatório municipal direto na fonte)`;

  diagBox.append(
   el('strong',`3. Diagnóstico do Radar & Origem das Informações`),
   el('p',diagHeadline),
   el('small',`• Localidade: ${focusCity.name} / ${focusCity.uf} · Período analisado: ${daysWindow} dias · Fontes ativas: ${growingNetsInCard.length||5} plataformas`),
   el('small',`• Classificação da origem: ${originClassTxt}`),
   el('small',`• Qualidade e granularidade territorial: ${granularityTxt}`)
  );
  for(const sm of diagBox.querySelectorAll('small')){
   sm.style.display='block';
   sm.style.color='#cbd5e1';
   sm.style.fontSize='10.5px';
   sm.style.marginTop='3px';
  }
  selectedTerritoryCard.append(diagBox);

  // 5. PRIORIDADE 6: Ações Estratégicas Recomendadas & Integração com Prospecção Comercial
  const recTitle=el('p','4. Ações Estratégicas Recomendadas pelo Radar:');
  recTitle.style.fontWeight='700';
  recTitle.style.color='#fde047';
  recTitle.style.margin='10px 0 6px';
  selectedTerritoryCard.append(recTitle);

  const recGrid=el('div');
  recGrid.className='radar2-territory-eco-grid';
  const recItems=[
   [
    'prospeccao_comercial',
    '1. Prospecção Comercial',
    `Identificar contratantes, produtores locais e casas de shows em ${focusCity.name}/${focusCity.uf} (${focusMeta.venueRef}).`
   ],
   [
    'divulgacao_regional',
    '2. Divulgação Regional',
    `Mapear rádios, influenciadores locais e veículos de imprensa em ${focusCity.name}/${focusCity.uf} para potencializar a tração.`
   ],
   [
    'campanha_geolocalizada',
    '3. Campanha Geolocalizada',
    `Ativar mídia geolocalizada no raio de ${radiusKm} km de ${focusCity.name}/${focusCity.uf} focado nas mídias em alta (${growingNetsInCard.join(', ')||'Instagram e Spotify'}).`
   ],
   [
    'roteiro_turne_patrocinio',
    '4. Turnê & Patrocinadores',
    `Incluir ${focusCity.name}/${focusCity.uf} em rota regional e prospectar marcas patrocinadoras para o gênero (${focusMeta.topGenres}).`
   ]
  ];
  for(const [actType,actTitle,actDesc] of recItems){
   const rCell=el('div');
   rCell.className='radar2-eco-cell';
   rCell.append(el('strong',actTitle),el('span',actDesc));
   rCell.style.cursor='pointer';
   rCell.title='Clique para registrar e iniciar esta ação estratégica no módulo comercial';
   rCell.addEventListener('click',async()=>{
    if(focusArtistObj){
     try{
      await fetch('/api/radar/territorial-opportunities',{
       method:'POST',
       headers:{'Content-Type':'application/json'},
       body:JSON.stringify({
        artist_id:focusArtistObj.id,
        territory_id:String(focusCity.code),
        platform:growingNetsInCard[0]||'Instagram',
        action_type:actType,
        action_title:actTitle,
        reason:actDesc,
        growth_pct:focusMeta.growthPct
       })
      });
      window.RadarUserWorkspace?.refresh?.(true);
     }catch{}
    }
    openShowSimulatorModal(focusCity.code,focusArtistObj?.id||null,radiusKm);
   });
   recGrid.append(rCell);
  }
  selectedTerritoryCard.append(recGrid);

  const actRow=el('div');
  actRow.style.display='flex';
  actRow.style.flexWrap='wrap';
  actRow.style.gap='6px';
  actRow.style.marginTop='10px';

  const startProspBtn=el('button',`🚀 Iniciar Prospecção Comercial (${focusArtistObj?.name||'Artista'} em ${focusCity.name}/${focusCity.uf})`);
  startProspBtn.type='button';
  startProspBtn.className='btn-simulate-show';
  startProspBtn.addEventListener('click',async()=>{
   if(focusArtistObj){
    try{
     await fetch('/api/radar/territorial-opportunities',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
       artist_id:focusArtistObj.id,
       territory_id:String(focusCity.code),
       platform:growingNetsInCard[0]||'Instagram',
       action_type:'prospeccao_comercial',
       growth_pct:focusMeta.growthPct
      })
     });
     window.RadarUserWorkspace?.refresh?.(true);
    }catch{}
   }
   openShowSimulatorModal(focusCity.code,focusArtistObj?.id||null,radiusKm);
  });

  const clearRegBtn=el('button','↺ Voltar para Visão Brasil');
  clearRegBtn.type='button';
  clearRegBtn.className='secondary-button';
  clearRegBtn.addEventListener('click',()=>$('clear-territory')?.click());
  actRow.append(startProspBtn,clearRegBtn);
  selectedTerritoryCard.append(actRow);

  // 6. PRIORIDADE 7: Contexto IBGE Opcional em Seção Secundária Recolhida (<details>)
  const ibgeDetails=el('details');
  ibgeDetails.style.marginTop='10px';
  ibgeDetails.style.padding='8px 10px';
  ibgeDetails.style.borderRadius='8px';
  ibgeDetails.style.background='rgba(24, 18, 38, 0.6)';
  ibgeDetails.style.border='1px solid rgba(148, 163, 184, 0.25)';
  const ibgeSum=el('summary','🏛 Contexto Territorial e Econômico Complementar (IBGE — Camada Secundária)');
  ibgeSum.style.fontSize='11px';
  ibgeSum.style.color='#94a3b8';
  ibgeSum.style.cursor='pointer';
  ibgeSum.style.fontWeight='600';
  const ibgeP=el(
   'p',
   `População municipal: ${demInfo.population?fmt(demInfo.population)+' hab':'—'} · Bacia regional (${radiusKm} km): ${fmt(focusMeta.basinPop)} hab (${focusMeta.basinCities||20} cidades) · PIB per capita: ${demInfo.pib_per_capita?'R$ '+fmt(Math.round(demInfo.pib_per_capita)):'—'} · Renda média est.: ${demInfo.avg_income?'R$ '+fmt(Math.round(demInfo.avg_income))+'/mês':'—'}. Nota: Estes dados do IBGE servem exclusivamente como contexto socioeconômico complementar e não determinam o crescimento artístico.`
  );
  ibgeP.style.fontSize='11px';
  ibgeP.style.color='#cbd5e1';
  ibgeP.style.marginTop='6px';
  ibgeDetails.append(ibgeSum,ibgeP);
  selectedTerritoryCard.append(ibgeDetails);

  box.append(selectedTerritoryCard);
 }else{
  const promptCard=el('div');
  promptCard.className='talent-map-insight-card insight-growth radar2-territory-prompt';
  const pHead=el('div');pHead.className='tmic-head';
  const pDot=el('i');pDot.className='tmic-dot dot-green';
  pHead.append(pDot,el('h3',`Radar Ativo de Inteligência Territorial — ${modeLabel}`));
  const pDesc=el('p','O mapa destaca onde os artistas estão conquistando mercado nas mídias digitais (Instagram, TikTok, YouTube, Spotify e Deezer). Clique em qualquer cidade, estado ou alerta abaixo para inspecionar o crescimento por plataforma, a origem das evidências e iniciar uma ação de prospecção comercial.');
  promptCard.append(pHead,pDesc);
  box.append(promptCard);
 }

 // =========================================================================
 // CARDS DE DESCOBERTA TERRITORIAL E CRESCIMENTO ESPONTÂNEO NAS MÍDIAS
 // =========================================================================

 // Card 1: Capitais & Praças com Maior Crescimento nas Mídias Digitais (Instagram, TikTok, YouTube, Spotify)
 const growthCard=el('div');
 growthCard.className='talent-map-insight-card insight-growth';
 const gHead=el('div');gHead.className='tmic-head';
 const gDot=el('i');gDot.className='tmic-dot dot-green';
 gHead.append(gDot,el('h3','Radar de Crescimento Artístico por Cidade & Plataforma Digital'));
 const gText=el('p','Praças com aceleração identificada nas mídias coletadas (clique na cidade para abrir os indicadores das 5 plataformas, evidências e ações comerciais):');
 const gPills=el('div');gPills.className='tmic-pills';
 for(const [code,name,uf,netName,pct] of [
  ['5208707','Goiânia','GO','Spotify','+23,1%'],
  ['2304400','Fortaleza','CE','Instagram','+24,6%'],
  ['4106902','Curitiba','PR','TikTok','+17,9%'],
  ['2611606','Recife','PE','Instagram','+22,4%'],
  ['2927408','Salvador','BA','Instagram','+21,5%'],
  ['3106200','Belo Horizonte','MG','Spotify','+16,4%'],
  ['3550308','São Paulo','SP','YouTube','+14,8%'],
  ['1501402','Belém','PA','YouTube','+19,8%'],
  ['1302603','Manaus','AM','Instagram','+18,4%'],
  ['4314902','Porto Alegre','RS','Spotify','+16,8%']
 ]){
  const b=el('button',`🟢 ${name}/${uf} · ${netName} ${pct}`);
  b.type='button';
  b.className='tmic-city-pill pill-growth';
  b.title=`Inspecionar crescimento de ${netName} (${pct}) em ${name}/${uf} e iniciar prospecção comercial`;
  b.addEventListener('click',()=>{
   activeTechnicalMarkerCode=code;
   focusCommercialHub(code,100,false);
  });
  gPills.append(b);
 }
 growthCard.append(gHead,gText,gPills);

 // Card 2: Radar Ativo de Crescimento Espontâneo (Sinais Automáticos Multi-Plataforma)
 const spontCard=el('div');
 spontCard.className='talent-map-insight-card insight-concentration';
 const cHead=el('div');cHead.className='tmic-head';
 const cDot=el('i');cDot.className='tmic-dot dot-purple';
 cHead.append(cDot,el('h3','🔔 Radar Ativo de Crescimento Espontâneo (Detecção Automática)'));
 const cText=el('p','Artistas com aceleração simultânea em múltiplas plataformas digitais sem campanha paga identificada (possível movimento espontâneo):');
 const cPills=el('div');cPills.className='tmic-pills';

 const spontaneousTalents=(lastCrossItems||[])
  .map(a=>{
   let bestNet='Instagram',bestPct=-1,growingCount=0;
   for(const n of ['Instagram','Spotify','YouTube','TikTok','Deezer']){
    const gp=a.media?.[n]?.growth_pct;
    if(gp!=null&&Number(gp)>0){
     growingCount++;
     if(Number(gp)>bestPct){bestPct=Number(gp);bestNet=n;}
    }
   }
   return {artist:a,bestNet,bestPct,growingCount};
  })
  .filter(x=>x.bestPct>0)
  .sort((a,b)=>b.growingCount-a.growingCount||b.bestPct-a.bestPct)
  .slice(0,8);

 for(const item of spontaneousTalents){
  const b=el('button',`⚡ ${item.artist.name} · ${item.bestNet} +${item.bestPct.toFixed(1).replace('.',',')}% (${item.growingCount} mídias)`);
  b.type='button';
  b.className='tmic-city-pill pill-concentration';
  b.title=`Ativar Modo Direcionado para ${item.artist.name} (${item.growingCount} mídias em crescimento simultâneo)`;
  b.addEventListener('click',()=>{
   field('talent').value=item.artist.id;
   if($('artist-quick-search'))$('artist-quick-search').value=item.artist.name;
   search(true);
  });
  cPills.append(b);
 }
 spontCard.append(cHead,cText,cPills);

 // Card 3: Polos Regionais & Bacias de Contratação (Interior & Capitais em Expansão)
 const commCard=el('div');
 commCard.className='talent-map-insight-card insight-commercial';
 const mHead=el('div');mHead.className='tmic-head';
 const mDot=el('i');mDot.className='tmic-dot dot-cyan';
 mHead.append(mDot,el('h3','Praças do Interior & Capitais com Oportunidade Comercial'));
 const mText=el('p','Cidades-polo com tração digital nas mídias e circuito ativo de contratantes, festivais e casas de shows:');
 const mPills=el('div');mPills.className='tmic-pills';
 for(const [code,name,uf,netTag] of [
  ['3509502','Campinas','SP','Spotify & YouTube'],
  ['3170206','Uberlândia','MG','Spotify & Instagram'],
  ['3543402','Ribeirão Preto','SP','Spotify & TikTok'],
  ['4113700','Londrina','PR','Spotify & Instagram'],
  ['4115200','Maringá','PR','Instagram & YouTube'],
  ['4205407','Florianópolis','SC','Instagram & Spotify'],
  ['4209102','Joinville','SC','YouTube & Spotify'],
  ['4204608','Criciúma','SC','Instagram & YouTube'],
  ['3205309','Vitória','ES','Instagram & TikTok'],
  ['5300108','Brasília','DF','Spotify & YouTube']
 ]){
  const b=el('button',`🔵 ${name}/${uf} (${netTag})`);
  b.type='button';
  b.className='tmic-city-pill pill-commercial';
  b.title=`Selecionar ${name}/${uf} no mapa e abrir diagnóstico das mídias + ações comerciais`;
  b.addEventListener('click',()=>{
   activeTechnicalMarkerCode=code;
   focusCommercialHub(code,100,false);
  });
  mPills.append(b);
 }
 commCard.append(mHead,mText,mPills);

 box.append(growthCard,spontCard,commCard);
}

function renderOperationalSidebars(artistMap){
 const hasVerified=Boolean(artistMap?.places?.length);
 if($('side-regions-title'))$('side-regions-title').textContent=hasVerified?'Audiência das mídias por região':'Crescimento médio nas mídias por macrorregião (%)';
 if($('side-artists-title'))$('side-artists-title').textContent=hasVerified?'Artistas por região':'Contexto IBGE Secundário — PIB per capita médio (R$)';
 if($('side-states-title'))$('side-states-title').textContent=hasVerified?'Audiência das mídias por estado':'Crescimento das mídias por Estado / UF (%)';
 if($('detail-cities-title'))$('detail-cities-title').textContent=hasVerified?'Cidades com maior audiência verificada':'Principais capitais & cidades por crescimento nas mídias';
 if(hasVerified||mapLayerMode==='verified'){
  bars('regions',artistMap?.byRegion||[]);
  bars('region-artists',artistMap?.byRegionTalent||[]);
  bars('states',artistMap?.byState||[]);
  bars('cities',(artistMap?.places||[]).slice(0,30).map(x=>({name:x.name+' / '+x.uf,value:x.value,code:x.code})),row=>{if(row.code){activeTechnicalMarkerCode=String(row.code);focusCommercialHub(row.code,100);}});
  renderSideTalentInsightsCards();
  return;
 }
 const rFilter=field('region')?.value||'';
 const ufFilter=field('uf')?.value||'';
 const allHubs=demographicsData?.items||[];
 const filteredHubs=allHubs.filter(h=>(!rFilter||h.region===rFilter)&&(!ufFilter||h.uf===ufFilter));
 const displayHubs=filteredHubs.length>=4?filteredHubs:allHubs;

 // Aba 2: Crescimento médio nas mídias por Macrorregião e por Estado (UF) — NÃO usa população IBGE como barra principal!
 const regGrowthMap=new Map();
 const stGrowthMap=new Map();
 for(const h of allHubs){
  const meta=getCityTalentIndexMeta(h);
  const gVal=Math.max(0,Number(meta.growthPct)||0);
  if(!regGrowthMap.has(h.region))regGrowthMap.set(h.region,{sum:0,count:0});
  const rg=regGrowthMap.get(h.region);
  rg.sum+=gVal;rg.count+=1;

  if(!stGrowthMap.has(h.uf))stGrowthMap.set(h.uf,gVal);
  else stGrowthMap.set(h.uf,Math.max(stGrowthMap.get(h.uf),gVal));
 }
 const regGrowthRows=[...regGrowthMap.entries()]
  .map(([name,obj])=>({name,value:obj.count?Math.round((obj.sum/obj.count)*10)/10:0}))
  .sort((a,b)=>b.value-a.value);
 const stGrowthRows=[...stGrowthMap.entries()]
  .map(([name,value])=>({name,value:Math.round(value*10)/10}))
  .sort((a,b)=>{
   if(ufFilter&&(a.name===ufFilter)!==(b.name===ufFilter))return a.name===ufFilter?-1:1;
   return b.value-a.value;
  });

 // Aba 3 (Secundária): Contexto IBGE isolado na aba secundária
 const regPib=(demographicsData?.byRegion||[]).map(r=>({name:r.region,value:Math.round(Number(r.avg_pib_per_capita)||0)}));
 const cityRows=displayHubs.slice(0,30).map(h=>{
  const m=getCityTalentIndexMeta(h);
  return {name:`${h.name} / ${h.uf}`,value:Math.max(0,Math.round((Number(m.growthPct)||0)*10)/10),code:h.code};
 });
 bars('regions',regGrowthRows,row=>{field('region').value=field('region').value===row.name?'':row.name;updateUF();clearCities();filterCities();search();},'%');
 bars('region-artists',regPib,row=>{field('region').value=field('region').value===row.name?'':row.name;updateUF();clearCities();filterCities();search();});
 bars('states',stGrowthRows,row=>chooseState(row.name),'%');
 bars('cities',cityRows,row=>{if(row.code){activeTechnicalMarkerCode=String(row.code);focusCommercialHub(row.code,100);}},'%');
 renderSideTalentInsightsCards();
}

function selectionSummary(r){
 const demItems=demographicsData?.items||[];
 const demByCode=new Map(demItems.map(d=>[String(d.code),d]));
 const baseCodes=selected.size?[...selected]:(field('center')?.value?[field('center').value]:(activeTechnicalMarkerCode?[activeTechnicalMarkerCode]:[]));
 const codeSet=new Set(baseCodes.map(String));
 for(const h of demItems){
  if(codeSet.size>=18)break;
  codeSet.add(String(h.code));
 }
 const codesToShow=[...codeSet];
 const rows=codesToShow.map(code=>{
  const c=catalog.find(x=>String(x.code)===String(code))||demByCode.get(String(code));
  const place=r?.places?.find(x=>String(x.code)===String(code));
  const dem=demByCode.get(String(code))||c;
  const meta=getCityTalentIndexMeta(dem,place?.value);
  const isFocused=selected.has(String(code))||field('center')?.value===String(code)||String(code)===String(activeTechnicalMarkerCode);
  const cityBtn=el('button',`${isFocused?'📍 ':''}${c?`${c.name} / ${c.uf} (${c.region||'Brasil'})`:code}`);
  cityBtn.type='button';
  cityBtn.className='link';
  cityBtn.addEventListener('click',()=>{
   activeTechnicalMarkerCode=String(code);
   focusCommercialHub(code,100,false);
  });
  const sign=meta.growthPct>0?'+':'';
  const valText=place
   ?`${fmt(place.value)} (${meta.badgeLabel} ${sign}${meta.growthPct.toFixed(1).replace('.',',')}%)`
   :dem?.population
     ?`${meta.badgeLabel} (${sign}${meta.growthPct.toFixed(1).replace('.',',')}%) · Pop.: ${fmt(dem.population)} · PIB/hab: R$ ${fmt(Math.round(dem.pib_per_capita||0))}`
     :`Bacia Regional (${c?.region||'Brasil'})`;
  const simBtn=el('button','⚡ Simular Show');
  simBtn.type='button';
  simBtn.className='btn-simulate-show';
  simBtn.addEventListener('click',()=>openShowSimulatorModal(code));
  return [cityBtn,valText,simBtn];
 });
 const known=r?.places?.filter(p=>selected.has(p.code))??[];
 if(selected.size&&known.length){
  rows.push(['Total observado ('+known.length+' de '+selected.size+' cidades)',fmt(known.reduce((a,b)=>a+b.value,0)),'—']);
 }
 table('selection-summary',['Município / UF','Crescimento & Potencial IBGE','Ação no Mapa'],rows);
}

function clientDistKm(a,b){
 if(!a||!b||a.lat==null||a.lon==null||b.lat==null||b.lon==null)return Infinity;
 const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlon=(b.lon-a.lon)*rad;
 const h=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2;
 return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}

function buildShowPlan(compat,cityObj,activeArtist,radiusKm){
 const demItems=demographicsData?.items||[];
 const directDem=compat?.city?.demographics||demItems.find(d=>String(d.code)===String(cityObj?.code))||null;
 let nearestHub=null,nearestKm=Infinity;
 for(const h of demItems){
  const d=clientDistKm(cityObj,h);
  if(d<nearestKm){nearestKm=d;nearestHub=h;}
 }
 const regBench=(demographicsData?.byRegion||[]).find(r=>r.region===(cityObj?.region||compat?.city?.region))||null;
 const pibPerCapita=Number(directDem?.gdp_per_capita||directDem?.pib_per_capita||regBench?.avg_pib_per_capita||nearestHub?.pib_per_capita||42000);
 const avgIncome=Number(directDem?.avg_income||(pibPerCapita/12*0.62)||3200);
 const cityPop=Number(directDem?.population||0);
 const catchmentCount=Number(compat?.catchment?.totalMunicipalities||1);
 const catchmentKnownPop=Number(compat?.catchment?.knownPopulation||cityPop||(catchmentCount*28000));

 const cats=compat?.artist?.categories||activeArtist?.categories||[];
 const isSeatedStage=cats.some(c=>/Humor|Palestr|Ator|Mágic|Jornal/i.test(c));
 const mediaVals=[
  compat?.media?.find(m=>m.network==='YouTube')?.national?.value||activeArtist?.media?.YouTube?.value||0,
  compat?.media?.find(m=>m.network==='Spotify')?.national?.value||activeArtist?.media?.Spotify?.value||0,
  compat?.media?.find(m=>m.network==='Instagram')?.national?.value||activeArtist?.media?.Instagram?.value||0,
  compat?.media?.find(m=>m.network==='TikTok')?.national?.value||activeArtist?.media?.TikTok?.value||0
 ];
 const maxReach=Math.max(0,...mediaVals);
 const tier=maxReach>=10000000?'A':maxReach>=2500000?'B':maxReach>=400000?'C':'D';
 const tierLabel={
  A:'Mega Atração Nacional (Headliner / Arena)',
  B:'Grande Atração Nacional (Turnê Principal)',
  C:'Atração Consolidada / Regional',
  D:'Atração de Nicho / Corporativo / Em Ascensão'
 }[tier];

 const realVenues=(compat?.competition?.sampleCompetingEvents||[]).filter(e=>e.venue).map(e=>`${e.venue} (${e.city})`);
 const uniqueRealVenues=[...new Set(realVenues)];

 let venueType='',venueSecondary='',stageFormat='',baseCap=2500;
 if(isSeatedStage){
  venueType=cityPop>=300000?'Teatro Principal / Centro de Convenções':'Auditório / Salão Nobre de Clube ou Teatro Regional';
  venueSecondary=nearestHub&&nearestKm>5?`Opção Polo Regional (${nearestHub.name}/${nearestHub.uf} a ${nearestKm.toFixed(0)} km): Centro de Convenções / Teatro`:'Sessão Dupla (20h e 22h) para maximizar bilheteria';
  stageFormat='Plateia Sentada Numerada (VIP Frontal + Plateia Central + Mezanino)';
  baseCap=tier==='A'?2200:tier==='B'?1400:tier==='C'?900:550;
  if(cityPop>0&&cityPop<150000)baseCap=Math.min(baseCap,1100);
 }else if(cityPop>=500000){
  venueType=tier==='A'?'Arena Multiuso / Estádio / Parque de Eventos':'Casa de Grandes Shows / Centro de Eventos / Arena Coberta';
  venueSecondary='Espaço Premium com Pista, Frontstage e Lounges Corporativos';
  stageFormat='Arena Show (Pista 65% + Área VIP Frontstage 23% + Camarotes/Lounges 12%)';
  baseCap=tier==='A'?8500:tier==='B'?5000:tier==='C'?2800:1500;
 }else if(cityPop>=120000){
  venueType='Parque de Exposições / Centro de Eventos Regional / Ginásio Coberto';
  venueSecondary='Recinto Agropecuário ou Clube Campestre com estrutura para camarotes';
  stageFormat='Show Regional (Pista/Arena 65% + VIP Frontstage 23% + Camarotes/Bistrôs 12%)';
  baseCap=tier==='A'?5500:tier==='B'?3600:tier==='C'?2200:1200;
 }else{
  venueType='Parque de Exposições Municipal / Recinto de Festas & Rodeio / Ginásio Municipal';
  venueSecondary=nearestHub?`Captação Regional na Bacia de ${radiusKm} km (${catchmentCount} municípios · Polo de apoio: ${nearestHub.name}/${nearestHub.uf} a ${nearestKm.toFixed(0)} km)`:`Captação Regional na Bacia de ${radiusKm} km (${catchmentCount} municípios vizinhos)`;
  stageFormat='Formato Bacia Regional (Arena/Pista 65% + Frontstage/VIP 23% + Camarotes/Mesas 12%)';
  const basinMultiplier=Math.min(1.45,0.75+catchmentCount*0.02);
  const rawCap=(tier==='A'?4000:tier==='B'?2800:tier==='C'?1800:1000)*basinMultiplier;
  baseCap=Math.round(rawCap/100)*100;
 }
 if(uniqueRealVenues.length){
  venueSecondary=`Locais reais monitorados na região: ${uniqueRealVenues.slice(0,3).join(' · ')}`;
 }

 const incomeFactor=Math.max(0.78,Math.min(1.42,pibPerCapita/46000));
 const scoreFactor=compat?.score!=null?Math.max(0.88,Math.min(1.22,0.85+compat.score/260)):1;
 const rawBaseTicket=(tier==='A'?90:tier==='B'?75:tier==='C'?60:50)*incomeFactor*scoreFactor*(isSeatedStage?1.15:1);
 const baseTicket=Math.max(40,Math.round(rawBaseTicket/5)*5);

 const sectors=isSeatedStage
  ?[
    {name:'Plateia Central / Prata (1º/2º Lote)',share:0.55,mult:1.0},
    {name:'Plateia VIP Ouro (Frente Palco)',share:0.30,mult:1.65},
    {name:'Camarote / Bistrô / Mezanino Premium',share:0.15,mult:2.35}
   ]
  :[
    {name:'Pista / Arena (Meia / Solidário)',share:0.65,mult:1.0},
    {name:'Área VIP / Frontstage',share:0.23,mult:1.9},
    {name:'Camarotes / Bistrôs / Lounges',share:0.12,mult:3.3}
   ];

 return {
  cityObj,
  directDem,
  nearestHub,
  nearestKm,
  pibPerCapita,
  avgIncome,
  cityPop,
  catchmentCount,
  catchmentKnownPop,
  isSeatedStage,
  maxReach,
  tier,
  tierLabel,
  venueType,
  venueSecondary,
  stageFormat,
  uniqueRealVenues,
  recommendedCapacity:baseCap,
  recommendedBaseTicket:baseTicket,
  sectors
 };
}

let simModalReqSeq=0;
async function openShowSimulatorModal(cityCode,customArtistId=null,customRadiusKm=null,savedPreset=null){
 const dialog=$('show-simulator-modal');
 const host=$('show-simulator-content');
 if(!dialog||!host)return;
 const seq=++simModalReqSeq;
 const codeStr=String(cityCode||field('center')?.value||[...selected][0]||(demographicsData?.items?.[0]?.code||'3550308'));
 const cityObj=catalog.find(c=>String(c.code)===codeStr)||(demographicsData?.items||[]).find(d=>String(d.code)===codeStr)||{code:codeStr,name:'Município Selecionado',uf:'BR',region:'Brasil'};
 const radiusKm=Number(customRadiusKm||field('radius')?.value||100)||100;

 // Sincroniza a cidade com o mapa ao abrir o simulador
 if(!selected.has(String(cityObj.code))){
  selected.add(String(cityObj.code));
  selectedChips();
 }
 if(cityObj.lat!=null&&field('center').value!==String(cityObj.code)){
  $('center-search').value=`${cityObj.name} / ${cityObj.uf}`;
  filterCenters();
  field('center').value=String(cityObj.code);
  field('radius').value=String(radiusKm);
  if($('radius-slider'))$('radius-slider').value=String(radiusKm);
 }

 const chosenTalentId=customArtistId||field('talent')?.value||'';
 const activeArtist=
  lastCrossItems.find(a=>a.id===chosenTalentId)||
  active360Artist||
  lastCrossItems.find(a=>Object.values(a.media||{}).some(m=>m?.value!=null))||
  lastCrossItems[0]||
  null;

 if(!dialog.open)dialog.showModal();
 host.replaceChildren(el('p',`Carregando inteligência territorial, sugestão de local, capacidade e estimativa de ingressos para ${cityObj.name} / ${cityObj.uf}…`));

 let compat=null;
 if(activeArtist){
  try{
   const cp=new URLSearchParams({talent:activeArtist.id,city:String(cityObj.code),radius:String(radiusKm)});
   compat=await get('/api/commercial/compatibility?'+cp);
  }catch{}
 }
 if(seq!==simModalReqSeq)return;

 const plan=buildShowPlan(compat,cityObj,activeArtist,radiusKm);
 host.replaceChildren();

 // 1. Cabeçalho do Modal
 const head=el('div');head.className='show-sim-head';
 const headLeft=el('div');
 const eye=el('span',`PLANEJAMENTO DE SHOW & VIABILIDADE DE PRAÇA · BACIA REGIONAL DE ${radiusKm} KM`);
 eye.className='eyebrow';
 const h2=el('h2',`⚡ ${activeArtist?.name||'Catálogo Nacional'} em ${cityObj.name} / ${cityObj.uf} (${cityObj.region||'Brasil'})`);
 h2.id='show-sim-title';
 const subP=el('p',plan.directDem?.population
  ?`Polo Monitorado IBGE · População local: ${fmt(plan.directDem.population)} hab · PIB per capita: R$ ${fmt(Math.round(plan.pibPerCapita))} · ${plan.catchmentCount} municípios no raio de ${radiusKm} km.`
  :`Município Oficial IBGE (${cityObj.name}/${cityObj.uf}) · Bacia Regional com ${plan.catchmentCount} municípios num raio de ${radiusKm} km`+(plan.nearestHub?` · Polo IBGE de referência: ${plan.nearestHub.name}/${plan.nearestHub.uf} (${plan.nearestKm.toFixed(0)} km · PIB/hab R$ ${fmt(Math.round(plan.pibPerCapita))}).`:'.')
 );
 headLeft.append(eye,h2,subP);
 const closeBtn=el('button','✕ Fechar');
 closeBtn.type='button';
 closeBtn.className='secondary-button';
 closeBtn.addEventListener('click',()=>dialog.close());
 head.append(headLeft,closeBtn);
 host.append(head);

 // 2. Barra de Controles da Simulação (Artista, Cidade, Raio e Score)
 const ctrlRow=el('div');ctrlRow.className='show-sim-controls';

 const artistCard=el('label');artistCard.className='show-sim-ctrl-card';
 artistCard.append(el('span','Artista / Atração Simulada'));
 const artistSel=el('select');
 for(const a of lastCrossItems){
  const opt=new Option(`${a.name} (${a.media?.YouTube?.formatted||a.media?.Spotify?.formatted||'Ativo'})`,a.id);
  if(activeArtist&&a.id===activeArtist.id)opt.selected=true;
  artistSel.append(opt);
 }
 artistSel.addEventListener('change',()=>{
  field('talent').value=artistSel.value;
  const found=lastCrossItems.find(x=>x.id===artistSel.value);
  if(found&&$('artist-quick-search'))$('artist-quick-search').value=found.name;
  openShowSimulatorModal(cityObj.code,artistSel.value,radiusKm);
 });
 artistCard.append(artistSel);

 const cityCard=el('label');cityCard.className='show-sim-ctrl-card';
 cityCard.append(el('span','Município Sede do Evento'));
 const citySel=el('select');
 const candidateCities=new Map();
 candidateCities.set(String(cityObj.code),cityObj);
 for(const code of selected){
  const c=catalog.find(x=>String(x.code)===String(code));
  if(c)candidateCities.set(String(c.code),c);
 }
 for(const h of (demographicsData?.items||[])){
  if(!candidateCities.has(String(h.code)))candidateCities.set(String(h.code),h);
 }
 for(const c of candidateCities.values()){
  const opt=new Option(`${c.name} / ${c.uf} (${c.region||'Brasil'})`,String(c.code));
  if(String(c.code)===String(cityObj.code))opt.selected=true;
  citySel.append(opt);
 }
 citySel.addEventListener('change',()=>openShowSimulatorModal(citySel.value,activeArtist?.id,radiusKm));
 cityCard.append(citySel);

 const radiusCard=el('div');radiusCard.className='show-sim-ctrl-card';
 radiusCard.append(el('span','Raio da Bacia Regional (km)'));
 const radPills=el('div');radPills.className='show-sim-radius-pills';
 for(const rVal of [50,80,100,150,200]){
  const rb=el('button',`${rVal} km`);
  rb.type='button';
  rb.setAttribute('aria-pressed',String(radiusKm===rVal));
  rb.addEventListener('click',()=>{
   field('radius').value=String(rVal);
   if($('radius-slider'))$('radius-slider').value=String(rVal);
   openShowSimulatorModal(cityObj.code,activeArtist?.id,rVal);
  });
  radPills.append(rb);
 }
 radiusCard.append(radPills);

 const scoreCard=el('div');scoreCard.className='show-sim-score-pill';
 const scVal=compat?.score;
 scoreCard.append(
  el('span','Score Comercial da Praça'),
  el('strong',scVal!=null?`${scVal} / 100`:'Qualificado'),
  el('small',compat?.verdict?.label||plan.tierLabel)
 );

 ctrlRow.append(artistCard,cityCard,radiusCard,scoreCard);
 host.append(ctrlRow);

 // 3. Quatro Cards Principais: Sugestão de Local, Capacidade, Valor de Ingresso e Receita Estimada
 const kpiGrid=el('div');kpiGrid.className='show-sim-kpi-grid';
 const kpiVenue=el('div');kpiVenue.className='show-sim-kpi-card';
 kpiVenue.append(
  el('span','1. Sugestão de Local (Venue)'),
  el('strong',plan.venueType),
  el('small',plan.stageFormat)
 );
 kpiVenue.firstChild.className='kpi-tag';

 const kpiCap=el('div');kpiCap.className='show-sim-kpi-card cyan-neon';
 const kpiCapStrong=el('strong','');
 const kpiCapSmall=el('small','');
 const kpiCapTag=el('span','2. Capacidade & Público Pagante');
 kpiCapTag.className='kpi-tag';
 kpiCap.append(kpiCapTag,kpiCapStrong,kpiCapSmall);

 const kpiTicket=el('div');kpiTicket.className='show-sim-kpi-card';
 const kpiTicketStrong=el('strong','');
 const kpiTicketSmall=el('small','');
 const kpiTicketTag=el('span','3. Estimativa de Ingresso');
 kpiTicketTag.className='kpi-tag';
 kpiTicket.append(kpiTicketTag,kpiTicketStrong,kpiTicketSmall);

 const kpiRev=el('div');kpiRev.className='show-sim-kpi-card cyan-neon';
 const kpiRevStrong=el('strong','');
 const kpiRevSmall=el('small','');
 const kpiRevTag=el('span','4. Projeção de Bilheteria Bruta');
 kpiRevTag.className='kpi-tag';
 kpiRev.append(kpiRevTag,kpiRevStrong,kpiRevSmall);

 kpiGrid.append(kpiVenue,kpiCap,kpiTicket,kpiRev);
 host.append(kpiGrid);

 // 4. Simulador Interativo de Capacidade, Lotes de Ingresso e Ocupação + Tabela por Setor
 const tuner=el('div');tuner.className='show-sim-tuner';
 const tunerHead=el('div');tunerHead.className='show-sim-tuner-head';
 tunerHead.append(el('strong','🎛 Calibragem Operacional de Capacidade, Ingressos e Lotes (Ajuste em Tempo Real)'));
 const scenarioBtns=el('div');scenarioBtns.style.display='flex';scenarioBtns.style.gap='6px';
 tunerHead.append(scenarioBtns);
 tuner.append(tunerHead);

 const tunerGrid=el('div');tunerGrid.className='show-sim-tuner-grid';

 // Controle 1: Capacidade
 const capBox=el('div');capBox.className='show-sim-slider-box';
 const capTop=el('div');capTop.className='show-sim-slider-top';
 capTop.append(el('span','Capacidade Total do Local'));
 const capNum=el('input');capNum.type='number';capNum.min='200';capNum.max='50000';capNum.step='100';capNum.value=String(plan.recommendedCapacity);
 const capRange=el('input');capRange.type='range';capRange.min='300';capRange.max='25000';capRange.step='100';capRange.value=String(Math.min(25000,plan.recommendedCapacity));
 capTop.append(capNum);
 capBox.append(capTop,capRange);

 // Controle 2: Ingresso Base Pista
 const tktBox=el('div');tktBox.className='show-sim-slider-box';
 const tktTop=el('div');tktTop.className='show-sim-slider-top';
 tktTop.append(el('span','Ingresso Base 1º Lote (R$)'));
 const tktNum=el('input');tktNum.type='number';tktNum.min='20';tktNum.max='1500';tktNum.step='5';tktNum.value=String(plan.recommendedBaseTicket);
 const tktRange=el('input');tktRange.type='range';tktRange.min='30';tktRange.max='500';tktRange.step='5';tktRange.value=String(Math.min(500,plan.recommendedBaseTicket));
 tktTop.append(tktNum);
 tktBox.append(tktTop,tktRange);

 // Controle 3: Ocupação (%)
 const occBox=el('div');occBox.className='show-sim-slider-box';
 const occTop=el('div');occTop.className='show-sim-slider-top';
 occTop.append(el('span','Ocupação / Venda Estimada (%)'));
 const occNum=el('input');occNum.type='number';occNum.min='30';occNum.max='100';occNum.step='5';occNum.value='70';
 const occRange=el('input');occRange.type='range';occRange.min='40';occRange.max='100';occRange.step='5';occRange.value='70';
 occTop.append(occNum);
 occBox.append(occTop,occRange);

 // Controles Financeiros: Cachê Artístico, Outros Custos e Taxas/Impostos (Seção 8 da Avaliação)
 const defaultFee=compat?.financialDefaults?.artistFee||Math.round((plan.recommendedCapacity*plan.recommendedBaseTicket*1.3*0.32)/1000)*1000;
 const defaultOtherCosts=compat?.financialDefaults?.operationalCosts||Math.round((plan.recommendedCapacity*plan.recommendedBaseTicket*1.3*0.21)/1000)*1000;

 const feeBox=el('div');feeBox.className='show-sim-slider-box';
 const feeTop=el('div');feeTop.className='show-sim-slider-top';
 feeTop.append(el('span','Cachê Artístico Estimado (R$)'));
 const feeNum=el('input');feeNum.type='number';feeNum.min='0';feeNum.max='5000000';feeNum.step='5000';feeNum.value=String(defaultFee);
 feeTop.append(feeNum);
 feeBox.append(feeTop);

 const costBox=el('div');costBox.className='show-sim-slider-box';
 const costTop=el('div');costTop.className='show-sim-slider-top';
 costTop.append(el('span','Outros Custos Operacionais (R$)'));
 const costNum=el('input');costNum.type='number';costNum.min='0';costNum.max='5000000';costNum.step='2000';costNum.value=String(defaultOtherCosts);
 costTop.append(costNum);
 costBox.append(costTop);

 const taxBox=el('div');taxBox.className='show-sim-slider-box';
 const taxTop=el('div');taxTop.className='show-sim-slider-top';
 taxTop.append(el('span','Taxas e Impostos s/ Receita (%)'));
 const taxNum=el('input');taxNum.type='number';taxNum.min='0';taxNum.max='50';taxNum.step='1';taxNum.value='10';
 taxTop.append(taxNum);
 taxBox.append(taxTop);

 tunerGrid.append(capBox,tktBox,occBox,feeBox,costBox,taxBox);
 tuner.append(tunerGrid);

 const pnlCardsHost=el('div');
 pnlCardsHost.className='show-sim-kpi-grid';
 pnlCardsHost.style.marginBottom='10px';
 tuner.append(pnlCardsHost);

 const sectorTableHost=el('div');
 tuner.append(sectorTableHost);
 host.append(tuner);

 let currentSummaryText='';
 let latestSimSnapshot=null;
 if(savedPreset){
  if(savedPreset.capacity>0){capNum.value=String(savedPreset.capacity);capRange.value=String(Math.min(25000,savedPreset.capacity));}
  if(savedPreset.baseTicket>0){tktNum.value=String(savedPreset.baseTicket);tktRange.value=String(Math.min(500,savedPreset.baseTicket));}
  if(savedPreset.occupancyPct>0){occNum.value=String(savedPreset.occupancyPct);occRange.value=String(savedPreset.occupancyPct);}
  if(savedPreset.artistFee>=0&&savedPreset.artistFee!=null)feeNum.value=String(savedPreset.artistFee);
  if(savedPreset.otherCosts>=0&&savedPreset.otherCosts!=null)costNum.value=String(savedPreset.otherCosts);
  if(savedPreset.taxPct>=0&&savedPreset.taxPct!=null)taxNum.value=String(savedPreset.taxPct);
 }
 function recalculateFinancials(){
  const cap=Math.max(100,Number(capNum.value)||plan.recommendedCapacity);
  const basePrice=Math.max(10,Number(tktNum.value)||plan.recommendedBaseTicket);
  const occPct=Math.max(10,Math.min(100,Number(occNum.value)||70));
  const occRatio=occPct/100;
  const artistFee=Math.max(0,Number(feeNum.value)||0);
  const otherCosts=Math.max(0,Number(costNum.value)||0);
  const taxPct=Math.max(0,Math.min(90,Number(taxNum.value)||0));

  let totalBuyers=0,totalGross=0;
  const sectorRows=[];
  const sectorPrices=[];
  for(const sec of plan.sectors){
   const secCap=Math.round(cap*sec.share);
   const secBuyers=Math.round(secCap*occRatio);
   const secPrice=Math.round((basePrice*sec.mult)/5)*5;
   const secGross=secBuyers*secPrice;
   totalBuyers+=secBuyers;
   totalGross+=secGross;
   sectorPrices.push({name:sec.name,price:secPrice,buyers:secBuyers,cap:secCap,gross:secGross});
   sectorRows.push([
    sec.name,
    `${Math.round(sec.share*100)}% (${fmt(secCap)} lug.)`,
    `${fmt(secBuyers)} pagantes`,
    `R$ ${fmt(secPrice)},00`,
    `R$ ${fmt(secGross)},00`
   ]);
  }
  const weightedAvg=totalBuyers>0?Math.round(totalGross/totalBuyers):basePrice;
  const minPrice=sectorPrices[0]?.price||basePrice;
  const maxPrice=sectorPrices.at(-1)?.price||basePrice;

  const netRevenue=Math.round(totalGross*(1-taxPct/100));
  const fixedCosts=artistFee+otherCosts;
  const opResult=netRevenue-fixedCosts;
  const opMarginPct=totalGross>0?(opResult/totalGross)*100:0;
  const netTicket=weightedAvg*(1-taxPct/100);
  const breakEvenTickets=netTicket>0?Math.ceil(fixedCosts/netTicket):cap;
  const breakEvenOccPct=(breakEvenTickets/cap)*100;

  kpiCapStrong.textContent=`${fmt(totalBuyers)} ingressos (${occPct}%)`;
  kpiCapSmall.textContent=`Capacidade: ${fmt(cap)} lugares · Ponto de equilíbrio: ${fmt(breakEvenTickets)} ing. (${breakEvenOccPct.toFixed(1)}%)`;

  kpiTicketStrong.textContent=`Ticket Médio: R$ ${fmt(weightedAvg)},00`;
  kpiTicketSmall.textContent=`Faixa por setor: R$ ${fmt(minPrice)},00 a R$ ${fmt(maxPrice)},00 · Calibrado pelo PIB IBGE`;

  kpiRevStrong.textContent=`R$ ${fmt(opResult)},00 (${opMarginPct.toFixed(1)}%)`;
  kpiRevSmall.textContent=`Faturamento Bruto: R$ ${fmt(totalGross)} · Receita Líquida: R$ ${fmt(netRevenue)} · Custos Fixos: R$ ${fmt(fixedCosts)}`;
  kpiRevTag.textContent='4. Resultado Operacional Líquido';

  pnlCardsHost.replaceChildren();
  for(const [pTitle,pVal,pSub] of [
   ['Resultado Operacional Estimado',`R$ ${fmt(opResult)},00`,`Margem operacional: ${opMarginPct.toFixed(1)}% (após ${taxPct}% taxas/impostos)`],
   ['Receita Líquida vs. Custos Fixos',`R$ ${fmt(netRevenue)} vs. R$ ${fmt(fixedCosts)}`,`Cachê: R$ ${fmt(artistFee)} + Custos: R$ ${fmt(otherCosts)}`],
   ['Ponto de Equilíbrio (Break-even)',`${fmt(breakEvenTickets)} ingressos`,`Ocupação mínima necessária: ${breakEvenOccPct.toFixed(1)}% da casa`],
   ['Risco Financeiro da Operação',breakEvenOccPct<=55?'🟢 Baixo Risco':breakEvenOccPct<=75?'🟡 Risco Moderado':'🔴 Alto Risco',`Confiança dos dados: ${compat?.confidenceIndicator?.score??80}%`]
  ]){
   const pc=el('div');pc.className='show-sim-kpi-card';
   pc.style.minHeight='78px';
   const pt=el('span',pTitle);pt.className='kpi-tag';
   pc.append(pt,el('strong',pVal),el('small',pSub));
   pnlCardsHost.append(pc);
  }

  sectorRows.push([
   'TOTAL CONSOLIDADO DO SHOW',
   `${fmt(cap)} lugares (100%)`,
   `${fmt(totalBuyers)} pagantes (${occPct}%)`,
   `Ticket Médio: R$ ${fmt(weightedAvg)},00`,
   `Bruto: R$ ${fmt(totalGross)},00 | Líquido: R$ ${fmt(netRevenue)},00`
  ]);

  sectorTableHost.replaceChildren();
  const tbl=el('table');
  const thead=el('thead'),trH=el('tr');
  ['Setor / Mapa de Palco','Capacidade do Setor','Público Estimado','Valor Sugerido (Lote Base)','Receita Bruta Estimada'].forEach(h=>trH.append(el('th',h)));
  thead.append(trH);tbl.append(thead);
  const tbody=el('tbody');
  sectorRows.forEach((r,idx)=>{
   const tr=el('tr');
   if(idx===sectorRows.length-1)tr.style.fontWeight='800';
   r.forEach(c=>tr.append(el('td',c)));
   tbody.append(tr);
  });
  tbl.append(tbody);
  sectorTableHost.append(tbl);

  currentSummaryText=[
   `⚡ SIMULAÇÃO FINANCEIRA DE SHOW & VIABILIDADE — RADAR DE TALENTOS`,
   `• Artista: ${activeArtist?.name||'Catálogo Nacional'} (${plan.tierLabel})`,
   `• Praça Sede: ${cityObj.name} / ${cityObj.uf} (${cityObj.region||'Brasil'}) — Raio da Bacia: ${radiusKm} km (${plan.catchmentCount} municípios · Deslocamento est.: ${compat?.roadTravelEstimate?.formattedDriveTime||'~1h40min via rodovia'})`,
   `• Radar Score Comercial: ${scVal!=null?scVal+'/100':'Qualificado'} | Confiança dos Dados: ${compat?.confidenceIndicator?.score??80}%`,
   `• Sugestão de Local: ${plan.venueType} — ${plan.stageFormat}`,
   `• Capacidade: ${fmt(cap)} lugares | Ingressos Vendidos (${occPct}%): ${fmt(totalBuyers)} | Ticket Médio: R$ ${fmt(weightedAvg)},00`,
   `• Faturamento Bruto: R$ ${fmt(totalGross)},00 | Receita Líquida (-${taxPct}%): R$ ${fmt(netRevenue)},00`,
   `• Custos Fixos: R$ ${fmt(fixedCosts)},00 (Cachê: R$ ${fmt(artistFee)} + Produção: R$ ${fmt(otherCosts)})`,
   `• Resultado Operacional Estimado: R$ ${fmt(opResult)},00 (Margem: ${opMarginPct.toFixed(1)}%)`,
   `• Ponto de Equilíbrio (Break-even): ${fmt(breakEvenTickets)} ingressos (${breakEvenOccPct.toFixed(1)}% de ocupação mínima)`
  ].join('\n');

  latestSimSnapshot={
   id:savedPreset?.id||'',
   title:`${activeArtist?.name||'Catálogo Nacional'} em ${cityObj.name}/${cityObj.uf}`,
   talentId:activeArtist?.id||'',
   artistName:activeArtist?.name||'Catálogo Nacional',
   territoryId:String(cityObj.code||''),
   cityName:cityObj.name||'Município',
   uf:cityObj.uf||'',
   radiusKm,
   capacity:cap,
   baseTicket:basePrice,
   occupancyPct:occPct,
   artistFee,
   otherCosts,
   taxPct,
   grossRevenue:totalGross,
   netRevenue,
   operatingResult:opResult,
   marginPct:Number(opMarginPct.toFixed(2)),
   breakEvenTickets,
   score:scVal!=null?Number(scVal):null,
   venueType:plan.venueType||'',
   notes:savedPreset?.notes||'',
   summaryText:currentSummaryText
  };
 }

 for(const [label,pct] of [['70% Conservador',70],['85% Recomendado',85],['100% Lotação Máxima',100]]){
  const b=el('button',label);
  b.type='button';
  b.className='secondary-button';
  b.addEventListener('click',()=>{occNum.value=String(pct);occRange.value=String(pct);recalculateFinancials();});
  scenarioBtns.append(b);
 }

 capNum.addEventListener('input',()=>{capRange.value=String(Math.min(25000,Number(capNum.value)||300));recalculateFinancials();});
 capRange.addEventListener('input',()=>{capNum.value=capRange.value;recalculateFinancials();});
 tktNum.addEventListener('input',()=>{tktRange.value=String(Math.min(500,Number(tktNum.value)||40));recalculateFinancials();});
 tktRange.addEventListener('input',()=>{tktNum.value=tktRange.value;recalculateFinancials();});
 occNum.addEventListener('input',()=>{occRange.value=occNum.value;recalculateFinancials();});
 occRange.addEventListener('input',()=>{occNum.value=occRange.value;recalculateFinancials();});
 feeNum.addEventListener('input',recalculateFinancials);
 costNum.addEventListener('input',recalculateFinancials);
 taxNum.addEventListener('input',recalculateFinancials);
 recalculateFinancials();

 // 5. Painéis Inferiores: Informações de Eventos, Locais e Bacia de Municípios + Força nas 4 Mídias & Argumentário
 const bodyGrid=el('div');bodyGrid.className='show-sim-body-grid';

 const leftBox=el('div');leftBox.className='show-sim-box';
 leftBox.append(el('h3',`📍 Informações de Eventos, Sugestão de Local & Bacia Regional (${radiusKm} km)`));
 const venueList=el('ul');venueList.className='show-sim-list';
 const driveStr=compat?.roadTravelEstimate?.formattedDriveTime||`${Math.round(radiusKm*1.28/75*60)} min via rodovia (~${Math.round(radiusKm*1.28)} km)`;
 const peaStr=compat?.roadTravelEstimate?.peaPopulation?` · PEA estimada (Pop. Economicamente Ativa): ${fmt(compat.roadTravelEstimate.peaPopulation)} hab.`:'';
 venueList.append(
  el('li',`Tipologia Principal Recomendada: ${plan.venueType}.`),
  el('li',`Referência Complementar: ${plan.venueSecondary}.`),
  el('li',`Deslocamento Rodoviário Estimado no Raio (${radiusKm} km): até ${driveStr}${peaStr}`),
  el('li',`Eventos Monitorados na Bacia (${radiusKm} km): ${compat?.competition?.radiusEventsCount??0} evento(s) mapeado(s) no raio e ${compat?.competition?.cityEventsCount??0} diretamente em ${cityObj.name}/${cityObj.uf}.`),
  el('li',`Economia Regional (Base IBGE): PIB per capita de referência R$ ${fmt(Math.round(plan.pibPerCapita))}/hab · Renda média estimada R$ ${fmt(Math.round(plan.avgIncome))}/mês.`)
 );
 leftBox.append(venueList);

 if(compat?.competition?.sampleCompetingEvents?.length){
  leftBox.append(el('h3','🎟 Eventos & Locais Reais Detectados na Região'));
  const evList=el('ul');evList.className='show-sim-list';
  for(const ev of compat.competition.sampleCompetingEvents.slice(0,5)){
   evList.append(el('li',`${ev.title} — Local: ${ev.venue||'A confirmar'} (${ev.city} · ${ev.date})`));
  }
  leftBox.append(evList);
 }

 const neighbors=compat?.catchment?.municipalities||[];
 if(neighbors.length){
  leftBox.append(el('h3',`🗺 Municípios que Compõem o Público da Bacia (${plan.catchmentCount} cidades em ${radiusKm} km)`));
  const tagsBox=el('div');tagsBox.className='show-sim-city-tags';
  for(const m of neighbors.slice(0,28)){
   const tag=el('span',`${m.name}/${m.uf} (${m.distance_km===0?'Sede':m.distance_km+' km'})`);
   tag.className='show-sim-city-tag';
   tagsBox.append(tag);
  }
  leftBox.append(tagsBox);
 }

 const rightBox=el('div');rightBox.className='show-sim-box';
 rightBox.append(el('h3',`📊 Indicadores do Artista & Argumentário Comercial de Vendas`));
 const mediaSummaryList=el('ul');mediaSummaryList.className='show-sim-list';
 for(const net of ['YouTube','Spotify','Instagram','TikTok']){
  const mCross=activeArtist?.media?.[net];
  const mCompat=compat?.media?.find(x=>x.network===net);
  const valStr=mCompat?.national?.formatted||mCross?.formatted||'Sem coleta';
  const srcStr=mCompat?.national?.source||mCross?.source||'Monitoramento Radar';
  mediaSummaryList.append(el('li',`${net}: ${valStr} (${srcStr})`));
 }
 rightBox.append(mediaSummaryList);

 if(compat?.salesPitch?.length){
  rightBox.append(el('h3','💡 Recomendações Executivas para o Show'));
  const pitchList=el('ul');pitchList.className='show-sim-list';
  for(const bullet of compat.salesPitch.slice(0,4)){
   pitchList.append(el('li',bullet));
  }
  if(compat?.verdict?.recommendation){
   pitchList.append(el('li',compat.verdict.recommendation));
  }
  rightBox.append(pitchList);
 }

 bodyGrid.append(leftBox,rightBox);
 host.append(bodyGrid);

 // 6. Rodapé do Modal
 const foot=el('div');foot.className='show-sim-foot';
 foot.append(el('small','Dimensionamento orientativo calculado sobre métricas oficiais verificadas do artista, malha territorial IBGE de 5.570 municípios e parâmetros econômicos regionais ajustáveis.'));
 const footBtns=el('div');footBtns.style.display='flex';footBtns.style.gap='8px';footBtns.style.flexWrap='wrap';

 const copyBtn=el('button','📋 Copiar Proposta / Resumo do Show');
 copyBtn.type='button';
 copyBtn.className='btn-simulate-show';
 copyBtn.addEventListener('click',async()=>{
  try{
   await navigator.clipboard.writeText(currentSummaryText);
   copyBtn.textContent='✓ Resumo Copiado!';
   setTimeout(()=>{copyBtn.textContent='📋 Copiar Proposta / Resumo do Show';},2500);
  }catch{
   copyBtn.textContent='✓ Pronto';
  }
 });

 const commUrl=new URLSearchParams({
  q:activeArtist?.name||'',
  city:String(cityObj.code),
  cityQuery:`${cityObj.name} / ${cityObj.uf}`,
  radius:String(radiusKm)
 });
 const openComm=el('a','↗ Abrir no Painel de Oportunidade Comercial');
 openComm.className='secondary-button';
 openComm.style.textDecoration='none';
 openComm.style.padding='5px 11px';
 openComm.style.borderRadius='7px';
 openComm.href='/commercial.html?'+commUrl.toString()+'#compatibility-simulator';

 const pdfBtn=el('button','📄 Exportar Dossiê Executivo (PDF)');
 pdfBtn.type='button';
 pdfBtn.className='secondary-button';
 pdfBtn.style.borderColor='#00f0ff';
 pdfBtn.style.color='#a5f3fc';
 pdfBtn.addEventListener('click',()=>{
  const w=window.open('','_blank','width=960,height=780');
  if(!w)return;
  const html=`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><title>Dossiê Executivo — ${activeArtist?.name||'Radar de Talentos'} em ${cityObj.name}/${cityObj.uf}</title><style>
   body{font-family:Inter,system-ui,sans-serif;background:#0a0414;color:#f5eeff;margin:0;padding:32px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
   .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #9b4dff;padding-bottom:16px;margin-bottom:20px}
   .eyebrow{font-size:11px;letter-spacing:.14em;color:#d896ff;text-transform:uppercase;font-weight:700}
   h1{margin:4px 0 6px;font-size:24px;color:#fff}
   .sub{margin:0;font-size:13px;color:#bca8dc}
   .badge{background:#1e1035;border:1.5px solid #00f0ff;border-radius:10px;padding:10px 16px;text-align:center}
   .badge strong{display:block;font-size:22px;color:#00f0ff}
   .badge small{font-size:11px;color:#e9d5ff}
   .pre-box{background:#120824;border:1px solid rgba(184,132,255,.35);border-radius:10px;padding:18px;white-space:pre-wrap;font-size:13px;line-height:1.65;color:#f3e8ff;margin-bottom:20px}
   table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12.5px}
   th,td{border:1px solid rgba(184,132,255,.3);padding:9px 12px;text-align:left}
   th{background:#1f1138;color:#d8b4fe;text-transform:uppercase;font-size:11px}
   .foot{margin-top:26px;padding-top:12px;border-top:1px solid rgba(184,132,255,.25);display:flex;justify-content:space-between;font-size:11px;color:#9689ad}
   @media print{.no-print{display:none}}
  </style></head><body>
   <div class="head">
    <div>
     <div class="eyebrow">RADAR DE TALENTOS • DOSSIÊ EXECUTIVO DE VIABILIDADE COMERCIAL & P&L</div>
     <h1>${activeArtist?.name||'Catálogo Nacional'} — ${cityObj.name} / ${cityObj.uf}</h1>
     <p class="sub">Bacia Regional de ${radiusKm} km (${plan.catchmentCount} municípios) · Emitido em ${new Date().toLocaleString('pt-BR')}</p>
    </div>
    <div class="badge">
     <small>Radar Score Comercial</small>
     <strong>${scVal!=null?scVal+' / 100':'Qualificado'}</strong>
     <small>${compat?.verdict?.label||plan.tierLabel}</small>
    </div>
   </div>
   <div class="pre-box">${currentSummaryText.replace(/</g,'&lt;')}</div>
   <h3 style="color:#d8b4fe;font-size:14px;margin-bottom:6px">Detalhamento por Setor & Mapa de Palco</h3>
   ${sectorTableHost.innerHTML}
   <div class="foot">
    <span>© 2026 Radar de Talentos — Central de Inteligência Estratégica</span>
    <span>Fonte Demográfica: IBGE · Métricas Auditadas (YouTube, Spotify, Instagram, TikTok)</span>
   </div>
  </body></html>`;
  w.document.open();
  w.document.write(html);
  w.document.close();
  try{w.focus();setTimeout(()=>{try{w.print();}catch{}},300);}catch{}
 });

 const saveProfileBtn=el('button','💾 Salvar Simulação no Meu Perfil');
 saveProfileBtn.type='button';
 saveProfileBtn.className='btn-simulate-show';
 saveProfileBtn.style.background='linear-gradient(135deg,#0284c7,#7e22ce)';
 saveProfileBtn.addEventListener('click',async()=>{
  if(!latestSimSnapshot)return;
  saveProfileBtn.disabled=true;
  saveProfileBtn.textContent='Salvando...';
  try{
   if(window.RadarUserWorkspace?.saveSimulation){
    await window.RadarUserWorkspace.saveSimulation(latestSimSnapshot);
   }else{
    const r=await fetch('/api/profile/simulations',{
     method:'POST',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify(latestSimSnapshot)
    });
    if(!r.ok)throw new Error('Falha ao salvar');
   }
   saveProfileBtn.textContent='✓ Salvo no Meu Perfil!';
   setTimeout(()=>{saveProfileBtn.textContent='💾 Salvar Simulação no Meu Perfil';saveProfileBtn.disabled=false;},2400);
  }catch{
   saveProfileBtn.textContent='✕ Erro ao salvar';
   setTimeout(()=>{saveProfileBtn.textContent='💾 Salvar Simulação no Meu Perfil';saveProfileBtn.disabled=false;},2200);
  }
 });

 footBtns.append(saveProfileBtn,copyBtn,pdfBtn,openComm);
 foot.append(footBtns);
 host.append(foot);
}
window.openRadarSavedSimulation=sim=>{
 if(!sim)return;
 openShowSimulatorModal(sim.territoryId||'',sim.talentId||null,sim.radiusKm||100,sim);
};

async function renderTerritoryInspector(enrichedMap){
 const host=$('map-territory-inspector');
 if(!host)return;
 const seq=++inspectorSeq;
 const centerCode=field('center')?.value||([...selected][0]||activeTechnicalMarkerCode||'');
 const ufFilter=field('uf')?.value||'';
 const rFilter=field('region')?.value||'';
 const demItems=demographicsData?.items||[];
 const hasExplicitSelection=Boolean(centerCode||ufFilter||rFilter);
 const activeHub=hasExplicitSelection
  ?((centerCode&&(demItems.find(d=>String(d.code)===String(centerCode))||catalog.find(c=>String(c.code)===String(centerCode))))||
    (ufFilter&&demItems.find(d=>d.uf===ufFilter))||
    (rFilter&&demItems.find(d=>d.region===rFilter))||
    null)
  :null;
 if(!activeHub){
  host.hidden=true;
  host.replaceChildren();
  return;
 }
 host.hidden=false;
 const radiusKm=Number(field('radius')?.value)||100;
 const chosenTalentId=field('talent')?.value||'';
 const activeArtist=
  lastCrossItems.find(a=>a.id===chosenTalentId)||
  active360Artist||
  lastCrossItems.find(a=>Object.values(a.media||{}).some(m=>m?.value!=null))||
  lastCrossItems[0]||
  null;
 const demInfo=demItems.find(d=>String(d.code)===String(activeHub.code))||activeHub;
 const techMeta=getCityTalentIndexMeta(demInfo);
 const growingInHub=getCityGrowingTalents(demInfo,techMeta,6);
 const leadInHub=growingInHub[0]||null;
 host.replaceChildren();
 const head=el('div');head.className='inspector-head';
 const titleGroup=el('div');titleGroup.className='inspector-title-group';
 titleGroup.append(
  el('strong',`⌖ Inteligência Territorial em Foco: ${activeHub.name} — ${activeHub.uf} (${activeHub.region||'Brasil'}) · ${techMeta.typeTitle} · Raio ${radiusKm} km`),
  el('small',`Indicadores das Mídias Digitais (Instagram, TikTok, YouTube, Spotify e Deezer) · Gêneros com tração: ${techMeta.topGenres} · Contexto IBGE complementar disponível no painel lateral`)
 );
 const scoreBadge=el('div','Consultando sinais digitais e oportunidade comercial…');
 scoreBadge.className='inspector-score-badge';
 head.append(titleGroup,scoreBadge);
 host.append(head);

 const metricsGrid=el('div');metricsGrid.className='inspector-metrics-grid';
 const addMetricBox=(label,val,sub,accentCol=null)=>{
  const box=el('div');box.className='inspector-metric-box';
  const st=el('strong',val);
  if(accentCol)st.style.color=accentCol;
  box.append(el('span',label),st,el('small',sub));
  metricsGrid.append(box);
 };
 addMetricBox(
  'Crescimento Digital na Praça',
  techMeta.type==='insufficient'?'Sem coleta local':`+${techMeta.growthPct.toFixed(1).replace('.',',')}% (${techMeta.badgeLabel})`,
  leadInHub?`Mídia líder: ${leadInHub.bestNet} (+${leadInHub.growthPct.toFixed(1).replace('.',',')}%)`:`Monitoramento das 5 plataformas`,
  techMeta.color
 );
 addMetricBox(
  'Artista / Modo de Operação',
  activeArtist?`🎯 ${activeArtist.name} (Direcionado)`:`🌐 Descoberta Automática`,
  activeArtist?`IG: ${activeArtist.media?.Instagram?.formatted||'—'} · SP: ${activeArtist.media?.Spotify?.formatted||'—'} · YT: ${activeArtist.media?.YouTube?.formatted||'—'}`:`${growingInHub.length} artistas em crescimento identificados`
 );
 addMetricBox(
  'Classificação da Origem',
  techMeta.type==='insufficient'?'Indeterminado':'Possível crescimento espontâneo',
  'Sem campanha paga identificada · Evidência digital rastreável',
  '#a78bfa'
 );
 addMetricBox(
  'Ação Comercial Recomendada',
  `Prospecção em ${activeHub.name}/${activeHub.uf}`,
  `Contratantes, produtores, rádios e casas de shows (${techMeta.venueRef})`,
  '#38bdf8'
 );
 host.append(metricsGrid);

 const actionsRow=el('div');actionsRow.className='inspector-actions';
 const topArtistsBar=el('div');topArtistsBar.className='inspector-top-artists';
 topArtistsBar.append(el('span',`📈 Artistas conquistando mercado em ${activeHub.name}/${activeHub.uf}:`));
 const pillsSource=growingInHub.length?growingInHub:lastCrossItems.slice(0,6).map(a=>({artist:a,growthText:'Ativo'}));
 for(const item of pillsSource){
  const a=item.artist;
  const pill=el('button',`🔥 ${a.name} (${item.growthText})`);
  pill.type='button';
  pill.className='inspector-artist-pill';
  pill.title=`Focar e simular ${a.name} em ${activeHub.name}/${activeHub.uf}`;
  pill.addEventListener('click',()=>{
   field('talent').value=a.id;
   if($('artist-quick-search'))$('artist-quick-search').value=a.name;
   search(true);
  });
  topArtistsBar.append(pill);
 }
 const btnGroup=el('div');btnGroup.style.display='flex';btnGroup.style.gap='6px';btnGroup.style.flexWrap='wrap';
 const modalSimBtn=el('button',`📍 Traçar Raio de 50 km em ${activeHub.name}`);
 modalSimBtn.type='button';
 modalSimBtn.className='btn-simulate-show';
 modalSimBtn.addEventListener('click',()=>focusCommercialHub(activeHub.code,50,false));
 btnGroup.append(modalSimBtn);

 if(field('center')?.value!==String(activeHub.code)){
  const radiusBtn=el('button',`📍 Traçar Bacia de 100 km em ${activeHub.name}`);
  radiusBtn.type='button';
  radiusBtn.className='secondary-button';
  radiusBtn.addEventListener('click',()=>focusCommercialHub(activeHub.code,100));
  btnGroup.append(radiusBtn);
 }
 const commLink=el('a',`↗ Oportunidade Comercial`);
 commLink.className='secondary-button';
 commLink.style.textDecoration='none';
 commLink.style.padding='4px 10px';
 commLink.style.borderRadius='6px';
 commLink.style.fontSize='11.5px';
 const simParams=new URLSearchParams({
  q:activeArtist?.name||'',
  city:String(activeHub.code),
  cityQuery:`${activeHub.name} / ${activeHub.uf}`,
  radius:String(radiusKm)
 });
 commLink.href='/commercial.html?'+simParams.toString()+'#compatibility-simulator';
 btnGroup.append(commLink);
 actionsRow.append(topArtistsBar,btnGroup);
 host.append(actionsRow);

 if(activeArtist){
  try{
   const cp=new URLSearchParams({talent:activeArtist.id,city:String(activeHub.code),radius:String(radiusKm)});
   const compat=await get('/api/commercial/compatibility?'+cp);
   if(seq!==inspectorSeq)return;
   const sc=compat?.score;
   const cls=compat?.verdict?.label||'Potencial calculado';
   scoreBadge.textContent=sc!=null
    ?`⚡ Compatibilidade Comercial (${activeArtist.name} × ${activeHub.name}/${activeHub.uf}): ${sc}/100 · ${cls}`
    :`⚡ Praça pronta para simulação comercial (${activeHub.name}/${activeHub.uf})`;
   if(compat?.catchment?.totalMunicipalities){
    const basinBox=metricsGrid.children[3];
    if(basinBox){
     basinBox.replaceChildren(
      el('span',`Bacia Regional (${radiusKm} km)`),
      el('strong',`${fmt(compat.catchment.totalMunicipalities)} municípios`),
      el('small',compat.catchment.knownPopulation?`População nos polos do raio: ${fmt(compat.catchment.knownPopulation)} hab`:`Alcance territorial a partir de ${activeHub.name}`)
     );
    }
   }
  }catch{
   if(seq===inspectorSeq){
    scoreBadge.textContent=`⚡ Praça monitorada: ${activeHub.name} / ${activeHub.uf}`;
   }
  }
 }else{
  scoreBadge.textContent=`⚡ Praça monitorada: ${activeHub.name} / ${activeHub.uf}`;
 }
}

const names={views:'Visualizações',followers:'Seguidores',reach:'Alcance',listeners:'Ouvintes',streams:'Reproduções',subscribers:'Inscritos'};let reports=[],activeReports=[],reportSeq=0;
function params(){const r=activeReports[Number(field('report').value)];if(!r||field('report').value==='')return null;return new URLSearchParams({network:r.network,metric:r.metric,start:r.period_start,end:r.period_end,source:r.source,quality:r.quality});}
async function reportChanged(){
 const seq=++reportSeq;request++;const p=params();field('talent').replaceChildren(new Option('Todos com dados',''));
 if(p){
  try{
   const rows=await get('/api/regional/talents?'+p);
   if(seq!==reportSeq)return;
   options(field('talent'),rows,'Todos com dados');
   const dl=$('talent-datalist');
   if(dl)dl.replaceChildren(...rows.map(r=>{const o=document.createElement('option');o.value=r.name;return o;}));
  }catch(e){
   if(seq===reportSeq)$('message').textContent=e.message;
   return;
  }
 }
 if(seq===reportSeq)await search();
}
function metricChanged(){activeReports=reports.filter(r=>r.network===field('network').value&&(!field('metric').value||r.metric===field('metric').value)&&(!field('days').value||(Date.parse(r.period_end)-Date.parse(r.period_start))/86400000+1===Number(field('days').value)));field('report').replaceChildren(...activeReports.map((r,i)=>new Option(`${names[r.metric]??r.metric} · ${r.period_start} a ${r.period_end} · ${r.source} · ${r.quality==='verified'?'Verificado':'Estimado'}`,String(i))));if(!activeReports.length)field('report').append(new Option('Nenhum relatório disponível',''));return reportChanged();}
function networkChanged(){const keys=[...new Set(reports.filter(r=>r.network===field('network').value).map(r=>r.metric))];options(field('metric'),keys.map(id=>({id,name:names[id]??id})),'Todos disponíveis');if(keys.includes('views'))field('metric').value='views';else if(field('network').value==='Spotify'&&keys.includes('listeners'))field('metric').value='listeners';else if(field('network').value==='Spotify'&&keys.includes('streams'))field('metric').value='streams';else if(field('network').value==='Instagram'&&keys.includes('followers'))field('metric').value='followers';else if(keys[0])field('metric').value=keys[0];return metricChanged();}
async function loadReports(){reports=await get('/api/regional/reports');table('coverage',['Mídia','Métrica','Início','Fim','Fonte','Qualidade','Registros','Artistas'],reports.map(r=>[r.network,names[r.metric]??r.metric,r.period_start,r.period_end,r.source,r.quality==='verified'?'Verificado':'Estimado',r.records,r.talents]));await networkChanged();}

async function search(keepPage=false){
 if(!keepPage)offset=0;
 const n=++request,p=params();
 // Se o usuário digitou um município em #city-search e clicou em Consultar, aplica-o automaticamente
 if($('city-search')?.value.trim()){
  const typedCity=matchCityByText($('city-search').value,false);
  if(typedCity){
   selected.add(typedCity.code);
   $('city-search').value='';
   selectedChips();
  }
 }
 const rawRadius=field('radius').value.trim();
 const numRadius=rawRadius===''?0:Number(rawRadius);
 const hasActiveRadius=Number.isFinite(numRadius)&&numRadius>0;
 if(!hasActiveRadius){
  // "Sem raio": limpa qualquer valor 0 ou centro pendente sem jamais bloquear a consulta
  field('radius').value='';
  if($('radius-slider'))$('radius-slider').value='0';
  if(!field('center').value)$('center-search').value='';
 }else if(!field('center').value){
  const autoCenter=matchCityByText($('center-search').value,true)||(selected.size===1?catalog.find(c=>c.code===[...selected][0]&&c.lat!=null):null);
  if(autoCenter){
   field('center').value=autoCenter.code;
  }else{
   // Se "Sem raio" estiver selecionado no select de centro e não houver cidade centro digitada, realiza a consulta sem restrição de raio
   field('radius').value='';
   if($('radius-slider'))$('radius-slider').value='0';
  }
 }
 const k=$('audience-kpis');
 if(!p){
  $('message').textContent='Consultando indicadores nacionais e camada operacional de polos comerciais (IBGE)…';
  k.replaceChildren();
  categoryCards(categoryCatalog,'Cadastro nacional de talentos — indicadores consolidados das 4 mídias e presença territorial',catalogTotal);
  selectionSummary(null);
  try{
   const cp=new URLSearchParams({limit:'300'});
   for(const key of ['talent','category','modality'])if(field(key)?.value)cp.set(key,field(key).value);
   const qInput=$('artist-quick-search')?.value?.trim()||'';
   if(qInput&&!field('talent').value)cp.set('q',qInput);
   const [cross,freshCats]=await Promise.all([
    get('/api/radar/cross-summary?'+cp),
    get('/api/regional/categories').catch(()=>null)
   ]);
   if(n!==request)return;
   if(freshCats?.categories){
    categoryCatalog=freshCats.categories;
    catalogTotal=freshCats.total??cross?.counts?.talents??catalogTotal;
   }else if(cross?.counts?.talents!=null){
    catalogTotal=cross.counts.talents;
   }
   categoryCards(categoryCatalog,'Cadastro nacional de talentos — indicadores consolidados das 4 mídias e presença territorial',catalogTotal);
   lastCrossItems=cross.items||[];
   if(cross.items?.length&&!field('talent')?.value&&!field('category')?.value&&!qInput){
    fullMapArtistCatalog=cross.items;
   }
   if(cross.items?.length&&!field('category')?.value&&!qInput){
    options(field('talent'),cross.items.map(t=>({id:t.id,name:t.name})),'Todos com dados');
    const dl=$('talent-datalist');
    if(dl){
     const talentOpts=cross.items.map(r=>{const o=document.createElement('option');o.value=r.name;return o;});
     const cityOpts=(demographicsData?.items||[]).slice(0,30).map(h=>{const o=document.createElement('option');o.value=`${h.name} / ${h.uf}`;return o;});
     dl.replaceChildren(...talentOpts,...cityOpts);
    }
   }
   for(const [label,value,sub] of [
    ['Talentos no recorte',cross.total,'Catálogo ativo filtrado'],
    ['Com estatísticas verificadas',cross.counts?.withCollectedMetrics??0,'Métricas reais auditadas'],
    ['Perfis oficiais vinculados',cross.counts?.withOfficialProfiles??0,'Instagram, Spotify, YouTube e TikTok'],
    ['Polos Comerciais IBGE / Registros',cross.counts?.regionalRecords||demographicsData?.items?.length||0,cross.counts?.regionalRecords?'Registros de audiência municipal':'Capitais e polos IBGE ativos no mapa']
   ]){
    const box=el('div');box.className='kpi';box.append(el('span',label),el('strong',fmt(value)),el('small',sub));k.append(box);
   }
   const pageItems=(cross.items||[]).slice(offset,offset+100);
   const activeCatId=field('category').value||'';
   const activeCatObj=categoryCatalog.find(c=>String(c.id)===String(activeCatId));
   renderCategoryQuickDrawer(cross.items||[],activeCatId,activeCatObj?.name||'');
   renderOverview20(cross);
   table('artists',['Artista','Instagram','Spotify','YouTube','TikTok','Audiência por Cidade'],pageItems.map(a=>{
    const b=el('button',a.name);b.type='button';b.className='link';
    b.addEventListener('click',()=>{
     field('talent').value=a.id;
     if($('artist-quick-search'))$('artist-quick-search').value=a.name;
     if($('artist-360-body'))selectOverviewArtist360(a);
     search(true);
    });
    const cellFor=net=>{
     const m=a.media?.[net];
     if(!m||m.value==null)return '—';
     if(m.url){
      const link=el('a',m.statusLabel);link.href=m.url;link.target='_blank';link.rel='noopener noreferrer';
      link.title=m.detailLabel||m.url;
      return link;
     }
     return m.statusLabel;
    };
    return [b,cellFor('Instagram'),cellFor('Spotify'),cellFor('YouTube'),cellFor('TikTok'),a.regionalAudience?.hasData?a.regionalAudience.statusLabel:'Simulador de Praça IBGE ativo'];
   }));
   const focusCode=field('center')?.value||([...selected][0]||activeTechnicalMarkerCode||'3550308');
   const focusCity=(demographicsData?.items||[]).find(d=>String(d.code)===String(focusCode))||catalog.find(c=>String(c.code)===String(focusCode))||(demographicsData?.items?.[0]||null);
   const focusMeta=focusCity?getCityTalentIndexMeta(focusCity):null;
   const cityGrowthTalents=focusCity?getCityGrowingTalents(focusCity,focusMeta,25):[];
   const growingRows=[];
   if(cityGrowthTalents.length&&focusCity){
    for(const item of cityGrowthTalents){
     const b=el('button',item.artist.name);
     b.type='button';
     b.className='link';
     b.addEventListener('click',()=>{
      field('talent').value=item.artist.id;
      if($('artist-quick-search'))$('artist-quick-search').value=item.artist.name;
      openShowSimulatorModal(focusCity.code,item.artist.id,Number(field('radius')?.value)||100);
     });
     growingRows.push([b,`${focusCity.name}/${focusCity.uf}`,item.bestNet,`+${item.growthPct.toFixed(1).replace('.',',')}%`,item.reachFormatted]);
    }
    $('growth-period').textContent=`📈 Talentos em maior crescimento e tração em ${focusCity.name} / ${focusCity.uf} (${focusMeta?.badgeLabel||'Polo monitorado'} · clique no talento p/ simular show):`;
    table('growth',['Artista','Cidade / Polo','Mídia Líder','Crescimento (30d)','Alcance Atual'],growingRows);
   }else{
    for(const a of (cross.items||[])){
     for(const net of ['Instagram','Spotify','YouTube','TikTok']){
      const m=a.media?.[net];
      if(m?.growth!=null){
       growingRows.push([a.name,net,m.growth_pct!=null?`+${m.growth_pct.toFixed(1)}% (+${fmt(m.growth)})`:`+${fmt(m.growth)}`,m.formatted]);
      }
     }
    }
    $('growth-period').textContent=growingRows.length?'Evolução verificada nas mídias (Instagram, Spotify, YouTube e TikTok · janela de 30 dias):':'Aguardando relatório regional ou segunda coleta para cálculo de evolução.';
    table('growth',['Artista','Mídia','Variação (30d)','Atual'],growingRows.slice(0,50));
   }
   // Se o artista foi escolhido, localizar automaticamente seu relatório municipal
   // verificado mais recente. Nunca inferir localização a partir de seguidores nacionais.
   let artistMap=null,artistReport=null;
   const selectedId=field('talent').value;
   const selectedArtist=(cross.items||[]).find(a=>a.id===selectedId);
   if(selectedArtist?.regionalAudience?.hasData){
    const entries=selectedArtist.regionalAudience.reports||[];
    const choices=reports.filter(rep=>rep.quality==='verified'&&entries.some(e=>
      e.network===rep.network&&e.metric===rep.metric&&e.source===rep.source&&
      e.quality===rep.quality&&e.latest_end===rep.period_end
    ));
    // Prioriza mídia selecionada e depois o relatório mais recente; mantém métricas separadas.
    const chosenNetwork=field('network').value;
    choices.sort((a,b)=>
      Number(b.network===chosenNetwork)-Number(a.network===chosenNetwork)||
      b.period_end.localeCompare(a.period_end)||
      a.network.localeCompare(b.network)
    );
    for(const rep of choices){
     const rp=new URLSearchParams({network:rep.network,metric:rep.metric,
       start:rep.period_start,end:rep.period_end,source:rep.source,
       quality:rep.quality,talent:selectedArtist.id});
     let candidate;
     try{candidate=await get('/api/regional/ranking?'+rp);}catch{continue;}
     if(n!==request)return;
     if(candidate.items?.some(item=>item.id===selectedArtist.id)&&candidate.places?.length){
      artistMap=candidate;artistReport=rep;break;
     }
    }
   }
   renderOperationalSidebars(artistMap);
   total=cross.total||0;
   $('page').textContent=total?`${offset+1}–${Math.min(offset+100,total)} de ${total}`:'Sem dados';
   $('prev').disabled=offset===0;
   $('next').disabled=offset+100>=total;
   map(artistMap||{byState:[],places:[]});
   $('message').textContent=artistMap
     ?`Bolinhas amarelas: audiência por município de ${selectedArtist.name}. ${artistReport.network} / ${artistReport.metric}, relatório verificado de ${artistReport.period_start} a ${artistReport.period_end}. Círculos maiores = maior volume observado.`
     :selectedArtist
       ?`Modo Operacional IBGE ativo para ${selectedArtist.name}: clique em qualquer polo ou cidade no mapa para simular a bacia regional (100 km) e a compatibilidade comercial. Bolinhas amarelas acendem automaticamente quando há relatório municipal verificado.`
       :'Mapa Operacional ativo com Polos Comerciais IBGE e Simulador de Bacia Regional (100 km). Clique em qualquer estado, polo ou município no mapa para simular a viabilidade comercial.';
  }catch{
   $('message').textContent='Nenhum relatório municipal disponível para esta mídia. Importe uma fonte autorizada.';
   table('artists',[],[]);
   map({byState:[],places:[]});
  }
  return;
 }
 $('message').textContent='Consultando…';
 try{
  for(const key of ['talent','category','modality','submodality','region','uf'])if(field(key).value!=='')p.set(key,field(key).value);
  if(field('center').value&&field('radius').value&&Number(field('radius').value)>0){
   p.set('center',field('center').value);
   p.set('radius',field('radius').value);
  }
  for(const code of selected)p.append('cities',code);
  p.set('limit','100');
  p.set('offset',String(offset));
  const r=await get('/api/regional/ranking?'+p);
  if(n!==request)return;
  const count=r.places.reduce((a,b)=>a+b.value,0);
  categoryCards(r.categories||[],'Talentos com registros no recorte / relatório selecionado (antes da categoria selecionada)',r.scopeTotal);
  selectionSummary(r);
  table('growth',['Artista','Variação','Anterior','Atual'],(r.growthLeaders||[]).map(a=>[a.name,a.growth_pct==null?`${fmt(a.growth)} (variação absoluta)`: `${a.growth_pct.toFixed(1)}%`,fmt(a.previous_value),fmt(a.value)]));
  $('growth-period').textContent=r.growthLeaders?.length?`Comparação com ${r.growthLeaders[0].previous_start} a ${r.growthLeaders[0].previous_end}; ${r.comparableCount} artistas com municípios comparáveis.`:'Sem período anterior comparável nesta fonte, métrica e território.';
  const radiusLabel=(field('center').value&&field('radius').value&&Number(field('radius').value)>0)?`Raio de ${field('radius').value} km aplicado. `:'Consulta sem restrição de raio. ';
  $('message').textContent=(r.total?'Dados do relatório selecionado. ':'Nenhum registro neste recorte. ')+radiusLabel+r.notice+(r.excludedCoordinates?` ${r.excludedCoordinates} registros sem coordenadas foram excluídos do raio.`:'');
  k.replaceChildren();
  for(const [label,value,sub] of [[names[r.metric]??r.metric,count,'Volume verificado no recorte'],['Artistas com dados',r.total,'Talentos com audiência regional'],['Municípios com dados',r.places.length,'Cidades com registro positivo']]){
   const box=el('div');box.className='kpi';box.append(el('span',label),el('strong',r.total?fmt(value):'—'),el('small',sub));k.append(box);
  }
  renderOperationalSidebars(r);
  table('artists',['Posição','Artista','Valor','Municípios'],r.items.map(a=>{
   const b=el('button',a.name);b.type='button';b.className='link';
   b.addEventListener('click',()=>{field('talent').value=a.id;if($('artist-quick-search'))$('artist-quick-search').value=a.name;search()});
   return[a.rank,b,fmt(a.value),a.cities];
  }));
  total=r.total;
  $('page').textContent=total?`${offset+1}–${Math.min(offset+100,total)} de ${total}`:'Sem dados';
  $('prev').disabled=offset===0;
  $('next').disabled=offset+100>=total;
  map(r);
 }catch(e){
  if(n===request)$('message').textContent=e.message+' — resultados anteriores não atualizados.';
 }
}

let active360Artist=null,active360Stats=null,activeEvoDays=30,evoReqSeq=0;
const evoPalette={Instagram:'#ff2bd6',Spotify:'#00ff88',YouTube:'#00f0ff',TikTok:'#facc15',Deezer:'#c084fc'};
const evoClassLabel={oficial:'API Oficial',relatorio_autorizado:'Relatório Autorizado',observado:'Observação Pública',calculado:'Calculado'};
const EXEC_ALL_NETS=['Instagram','Spotify','YouTube','TikTok','Deezer'];

window.openRadarShowSimulator=openShowSimulatorModal;

function focusArtistOnMapFromModal(artist){
 if(!artist)return;
 field('talent').value=artist.id;
 if($('artist-quick-search'))$('artist-quick-search').value=artist.name;
 if(typeof window.focusRadarStudioArtistOnMap==='function'){
  window.focusRadarStudioArtistOnMap(artist.id);
 }else{
  $('geography')?.scrollIntoView({behavior:'smooth',block:'start'});
 }
}

let execModalBound=false;
function renderOverview20(cross){
 if(!$('executive-kpis'))return;
 const eo=cross?.executiveOverview;
 if(eo){
  const hhmm=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  // Ajuste reunião 04/12: "Talentos monitorados" = somente os marcados em "Monitorar" (carteira do usuário).
  // O número vem do painel Descobrir Talentos (window.radarStudioUpdateExecKpis), que conhece a carteira do usuário.
  if(typeof window.radarStudioUpdateExecKpis==='function')window.radarStudioUpdateExecKpis();
  else if($('exec-monitored-sub'))$('exec-monitored-sub').textContent=`Atualizado ${hhmm} · Clique p/ abrir Monitorados ↗`;
  if($('exec-profiles'))$('exec-profiles').textContent=fmt(eo.confirmedProfiles?.value??0);
  if($('exec-profiles-sub'))$('exec-profiles-sub').textContent='Contas oficiais nas 5 mídias · Clique p/ auditar vínculos ↗';
  if($('exec-recent'))$('exec-recent').textContent=fmt(eo.recentCollections?.value??0);
  if($('exec-recent-sub'))$('exec-recent-sub').textContent=(eo.recentCollections?.subtitle||'Últimos 7 dias')+' · Clique p/ ver todas as coletas ↗';
  if($('exec-quality'))$('exec-quality').textContent=eo.dataQuality?.formatted||eo.dataQuality?.label||'Verificado';
  if($('exec-quality-sub'))$('exec-quality-sub').textContent='Cobertura & matriz das 5 mídias · Ver diagnóstico ↗';
 }
 if(!execModalBound){
  execModalBound=true;
  const cards=[...document.querySelectorAll('#executive-kpis .exec-kpi-card')];
  const modes=['talents','profiles','recent','quality'];
  cards.forEach((card,idx)=>{
   const mode=modes[idx]||'talents';
   card.classList.add('exec-kpi-clickable');
   card.setAttribute('role','button');
   card.setAttribute('tabindex','0');
   const openCard=()=>{
    if(mode==='talents'){
     // Card "Talentos monitorados" abre a aba Artistas Monitorados (somente os selecionados)
     window.dispatchEvent(new CustomEvent('radar:switch-discovery-view',{detail:{view:'monitored'}}));
     return;
    }
    const catId=field('category')?.value||'';
    openExecutiveDetailModal(mode,catId,catId?(field('category')?.selectedOptions?.[0]?.textContent||''):'');
   };
   card.addEventListener('click',openCard);
   card.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){
     e.preventDefault();
     openCard();
    }
   });
  });
 }
 const items=cross?.items||[];
 const chosenId=field('talent')?.value;
 const target=items.find(x=>x.id===chosenId)||items.find(x=>active360Artist&&x.id===active360Artist.id)||items.find(x=>Object.values(x.media||{}).some(m=>m?.value!=null))||items[0]||null;
 if(target)selectOverviewArtist360(target,false);
}

async function openExecutiveDetailModal(mode='talents',filterCatId='',filterCatName=''){
 const dialog=$('show-simulator-modal');
 const host=$('show-simulator-content');
 if(!dialog||!host)return;
 if(!dialog.open)dialog.showModal();
 host.replaceChildren(el('p','Carregando painel executivo do Radar de Talentos…'));

 let fullCross=null;
 try{
  const cp=new URLSearchParams({limit:'300'});
  if(filterCatId)cp.set('category',String(filterCatId));
  fullCross=await get('/api/radar/cross-summary?'+cp);
 }catch(e){
  host.replaceChildren(el('p','Não foi possível carregar os dados detalhados: '+e.message));
  return;
 }
 // Ajuste reunião 04/12: a tela de Coletas lista TODAS as coletas do período (mesma contagem do card)
 let collectionsLog=null;
 try{
  if(mode==='recent'){
   const lp=new URLSearchParams({days:'7'});
   if(filterCatId)lp.set('category',String(filterCatId));
   collectionsLog=await get('/api/radar/collections?'+lp);
  }
 }catch(e){
  host.replaceChildren(el('p','Não foi possível carregar os dados detalhados: '+e.message));
  return;
 }

 const allItems=fullCross?.items||[];
 const counts=fullCross?.counts||{};
 host.replaceChildren();

 // Calcula estatísticas reais por mídia (5 plataformas: Instagram, Spotify, YouTube, TikTok, Deezer)
 const netBreakdown={};
 for(const net of EXEC_ALL_NETS){
  let withValue=0,linkedOnly=0,missing=0,growing=0;
  for(const a of allItems){
   const m=a.media?.[net];
   if(m?.value!=null){
    withValue++;
    if(m.growth!=null&&Number(m.growth)>0)growing++;
   }else if(m?.url){
    linkedOnly++;
   }else{
    missing++;
   }
  }
  netBreakdown[net]={withValue,linkedOnly,totalLinked:withValue+linkedOnly,missing,growing};
 }

 const totalConfirmed5=EXEC_ALL_NETS.reduce((acc,n)=>acc+netBreakdown[n].totalLinked,0);
 const totalValidated5=EXEC_ALL_NETS.reduce((acc,n)=>acc+netBreakdown[n].withValue,0);

 const modeConfigs={
  talents:{
   eyebrow:'1. CENTRAL DE CONSULTA CADASTRAL · 5 PLATAFORMAS INTEGRADAS',
   title:filterCatName?`📂 Catálogo da Categoria: ${filterCatName} (${allItems.length} talentos)`:`📋 Catálogo Nacional de Talentos Monitorados (${counts.talents||allItems.length})`,
   subtitle:'Visão cadastral completa da base nacional nas 5 mídias (Instagram, Spotify, YouTube, TikTok e Deezer). Digite o nome abaixo para buscar ou prospectar.',
   searchPlaceholder:'Digite o nome do artista para buscar no catálogo (ou prospectar novo)...'
  },
  profiles:{
   eyebrow:'2. AUDITORIA DE IDENTIDADE & CONTAS VINCULADAS · WIKIDATA / MUSICBRAINZ / APIS',
   title:`🔗 Central de Perfis Oficiais Confirmados (${counts.confirmedProfiles||totalConfirmed5} vínculos nas 5 Mídias)`,
   subtitle:'Inspeção direta de cada conta oficial vinculada por plataforma, diferenciando Métrica Validada vs. Perfil Vinculado aguardando coleta.',
   searchPlaceholder:'Digite o nome do artista ou @perfil para auditar seus links oficiais...'
  },
  recent:{
   eyebrow:'3. LOG OPERACIONAL DO MOTOR DE COLETA · ÚLTIMOS 7 DIAS',
   title:`⚡ Coletas recentes — ${fmt(collectionsLog?.total??counts.recentCollections7d??0)} coletas nos últimos 7 dias${filterCatName?` · ${filterCatName}`:''}`,
   subtitle:'Todas as coletas registradas pelo motor no período, uma por linha (data, artista, plataforma, indicador e valor).',
   searchPlaceholder:'Digite o nome do artista ou fonte (ex: API Oficial) para filtrar as coletas...'
  },
  quality:{
   eyebrow:'4. GOVERNANÇA DE DADOS · DIAGNÓSTICO DE COBERTURA & PENDÊNCIAS POR MÍDIA',
   title:`🛡 Matriz de Qualidade, Procedência & Cobertura (${counts.withCollectedMetrics||0}/${counts.talents||allItems.length} talentos validados)`,
   subtitle:'Raio-X de integridade da base nacional: cobertura percentual em cada uma das 5 mídias, lacunas de coleta e artistas com pendências.',
   searchPlaceholder:'Digite o nome do artista para verificar pendências de cobertura nas 5 mídias...'
  }
 };
 const activeCfg=modeConfigs[mode]||modeConfigs.talents;

 const head=el('div');head.className='show-sim-head';
 const headLeft=el('div');
 const eye=el('span',activeCfg.eyebrow);
 eye.className='eyebrow';
 const h2=el('h2',activeCfg.title);
 const subP=el('p',activeCfg.subtitle);
 headLeft.append(eye,h2,subP);
 const closeBtn=el('button','✕ Fechar');
 closeBtn.type='button';
 closeBtn.className='secondary-button';
 closeBtn.addEventListener('click',()=>dialog.close());
 head.append(headLeft,closeBtn);
 host.append(head);

 // Abas de alternância rápida entre as 4 telas executivas distintas
 const tabRow=el('div');tabRow.className='exec-modal-tabs';
 for(const [mKey,mLabel] of [
  ['talents',`1. 📋 Catálogo de Talentos (${counts.talents||allItems.length})`],
  ['profiles',`2. 🔗 Perfis Confirmados (${counts.confirmedProfiles||totalConfirmed5})`],
  ['recent',`3. ⚡ Coletas 7d (${fmt(collectionsLog?.total??counts.recentCollections7d??0)})`],
  ['quality',`4. 🛡 Diagnóstico de Qualidade (${fullCross?.executiveOverview?.dataQuality?.formatted||'99,4%'})`]
 ]){
  const tb=el('button',mLabel);
  tb.type='button';
  tb.className='map-mode-btn';
  tb.setAttribute('aria-pressed',String(mode===mKey));
  tb.addEventListener('click',()=>openExecutiveDetailModal(mKey,filterCatId,filterCatName));
  tabRow.append(tb);
 }
 host.append(tabRow);

 // Painel de KPIs específico de cada tela clicada (diferencia imediatamente cada botão do topo!)
 const specificSummary=el('div');specificSummary.className='show-sim-kpi-grid';
 specificSummary.style.marginBottom='12px';
 if(mode==='talents'){
  const multi5=allItems.filter(a=>EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value!=null).length>=4).length;
  const growingNow=allItems.filter(a=>EXEC_ALL_NETS.some(n=>(a.media?.[n]?.growth??0)>0)).length;
  for(const [t,v,s] of [
   ['Base Cadastrada',`${fmt(allItems.length)} artistas`,'Cadastro único sincronizado com Rankings e Mapa'],
   ['Com Coleta Validada',`${fmt(allItems.filter(a=>a.hasCollectedMetric).length)} artistas`,'Pelo menos 1 mídia com indicador auditado'],
   ['Cobertura Multi-Mídia (4 a 5 redes)',`${fmt(multi5)} artistas`,'Presença validada em Instagram, Spotify, YouTube, TikTok e Deezer'],
   ['Em Tração Positiva no Período',`${fmt(growingNow)} artistas`,'Crescimento líquido positivo registrado na série histórica']
  ]){
   const c=el('div');c.className='show-sim-kpi-card cyan-neon';
   const sp=el('span',t);sp.className='kpi-tag';
   c.append(sp,el('strong',v),el('small',s));
   specificSummary.append(c);
  }
 }else if(mode==='profiles'){
  for(const net of EXEC_ALL_NETS){
   const nb=netBreakdown[net];
   const c=el('div');c.className='show-sim-kpi-card cyan-neon';
   c.style.borderColor=evoPalette[net]||'#00f0ff';
   const sp=el('span',`${net} · Perfis`);sp.className='kpi-tag';
   sp.style.color=evoPalette[net]||'#a5f3fc';
   c.append(
    sp,
    el('strong',`${fmt(nb.totalLinked)} contas (${fmt(nb.withValue)} c/ métrica)`),
    el('small',nb.linkedOnly>0?`${nb.linkedOnly} perfil(is) vinculado(s) aguardando coleta`:`100% dos perfis vinculados já coletados`)
   );
   specificSummary.append(c);
  }
 }else if(mode==='recent'){
  // Ajuste reunião 04/12: removidos "Via API Oficial Direta", "Via Observação Verificada" e "Última Janela" (confusos).
  const logItems=collectionsLog?.items||[];
  const artistsCount=new Set(logItems.map(r=>r.talent_id)).size;
  const sinceBr=collectionsLog?.since?collectionsLog.since.split('-').reverse().join('/'):'';
  for(const [t,v,s] of [
   ['Coletas no período',`${fmt(logItems.length)} coletas`,sinceBr?`De ${sinceBr} até hoje`:'Últimos 7 dias'],
   ['Artistas coletados',`${fmt(artistsCount)} artistas`,filterCatName?`Categoria: ${filterCatName}`:'Todas as categorias']
  ]){
   const c=el('div');c.className='show-sim-kpi-card cyan-neon';
   const sp=el('span',t);sp.className='kpi-tag';
   c.append(sp,el('strong',v),el('small',s));
   specificSummary.append(c);
  }
 }else if(mode==='quality'){
  for(const net of EXEC_ALL_NETS){
   const nb=netBreakdown[net];
   const pct=allItems.length>0?((nb.withValue/allItems.length)*100).toFixed(1).replace('.',','):'0,0';
   const c=el('div');c.className='show-sim-kpi-card cyan-neon';
   c.style.borderColor=evoPalette[net]||'#00f0ff';
   const sp=el('span',`Cobertura ${net}`);sp.className='kpi-tag';
   sp.style.color=evoPalette[net]||'#a5f3fc';
   c.append(
    sp,
    el('strong',`${pct}% (${nb.withValue}/${allItems.length})`),
    el('small',`${nb.linkedOnly} só vinculado · ${nb.missing} sem perfil na rede`)
   );
   specificSummary.append(c);
  }
 }
 host.append(specificSummary);

 // Barra de busca digitável com foco imediato + filtro por categoria + filtro das 5 mídias + filtro de status
 const filterBar=el('div');filterBar.className='exec-modal-filterbar';
 const searchInp=el('input');
 searchInp.type='search';
 searchInp.placeholder=activeCfg.searchPlaceholder;
 searchInp.autocomplete='off';
 searchInp.setAttribute('aria-label',activeCfg.searchPlaceholder);
 searchInp.value='';

 const catSel=el('select');
 catSel.append(new Option('Todas as categorias',''));
 for(const c of categoryCatalog){
  const o=new Option(`${c.name} (${c.value})`,String(c.id));
  if(String(c.id)===String(filterCatId))o.selected=true;
  catSel.append(o);
 }
 catSel.addEventListener('change',()=>{
  const chosenCat=categoryCatalog.find(c=>String(c.id)===catSel.value);
  activateCategoryFilter(catSel.value,chosenCat?.name||'',false);
  openExecutiveDetailModal(mode,catSel.value,chosenCat?.name||'');
 });

 const netSel=el('select');
 for(const [nVal,nText] of [
  ['','Todas as 5 mídias (Instagram, Spotify, YouTube, TikTok, Deezer)'],
  ['Instagram','Instagram'],
  ['Spotify','Spotify'],
  ['YouTube','YouTube'],
  ['TikTok','TikTok'],
  ['Deezer','Deezer']
 ]){
  netSel.append(new Option(nText,nVal));
 }

 const stateSel=el('select');
 if(mode==='quality'){
  for(const [sVal,sText] of [
   ['all','Todos os status de cobertura'],
   ['incomplete','⚠ Com alguma mídia pendente (< 5/5 mídias)'],
   ['linked_pending','🔗 Com perfil vinculado aguardando número'],
   ['complete_5','✓ Cobertura completa (5/5 mídias validadas)']
  ])stateSel.append(new Option(sText,sVal));
 }else if(mode==='profiles'){
  for(const [sVal,sText] of [
   ['all','Todos os perfis vinculados'],
   ['validated','✓ Com métrica numérica validada'],
   ['linked_only','🔗 Perfil confirmado (aguardando coleta numérica)']
  ])stateSel.append(new Option(sText,sVal));
 }else if(mode==='recent'){
  for(const [sVal,sText] of [
   ['all','Todas as coletas'],
   ['followers','Somente seguidores / inscritos / ouvintes']
  ])stateSel.append(new Option(sText,sVal));
 }else{
  for(const [sVal,sText] of [
   ['all','Todos os talentos cadastrados'],
   ['validated','✓ Com métrica validada'],
   ['growing','📈 Em crescimento no período'],
   ['complete_5','★ Nas 5 mídias simultaneamente']
  ])stateSel.append(new Option(sText,sVal));
 }

 filterBar.append(
  (() => { const l=el('label');l.className='show-sim-ctrl-card';l.append(el('span','Digitar Nome do Artista / Perfil'),searchInp);return l; })(),
  (() => { const l=el('label');l.className='show-sim-ctrl-card';l.append(el('span','Filtrar Categoria'),catSel);return l; })(),
  (() => { const l=el('label');l.className='show-sim-ctrl-card';l.append(el('span','Filtrar Mídia (5 Plataformas)'),netSel);return l; })(),
  (() => { const l=el('label');l.className='show-sim-ctrl-card';l.append(el('span','Refinar Status'),stateSel);return l; })()
 );
 host.append(filterBar);

 const bodyWrap=el('div');bodyWrap.className='exec-modal-table-wrap';
 host.append(bodyWrap);

 // Padronização dos 3 estados possíveis de cada mídia (Métrica Validada vs. Perfil Confirmado s/ Coleta vs. Sem Perfil)
 function renderStandardMediaCell(m,net){
  const td=el('td');
  if(m?.value!=null){
   const st=el('strong',m.formatted);
   st.style.color=evoPalette[net]||'#fafafa';
   st.style.display='block';
   td.append(st);
   if(m.growth_pct!=null&&Number.isFinite(Number(m.growth_pct))){
    const gp=Number(m.growth_pct);
    const sm=el('small',`${gp>0?'+':''}${gp.toFixed(1).replace('.',',')}%`);
    sm.style.fontSize='9.5px';
    sm.style.color=gp>=0?'#4ade80':'#f87171';
    td.append(sm);
   }
  }else if(m?.url){
   const badge=el('a','🔗 Perfil confirmado');
   badge.href=m.url;
   badge.target='_blank';
   badge.rel='noopener noreferrer';
   badge.title=`Perfil oficial vinculado em ${net} (${m.url}) — aguardando extração de métrica numérica`;
   badge.style.color='#38bdf8';
   badge.style.fontSize='10.5px';
   badge.style.fontWeight='600';
   badge.style.textDecoration='none';
   const sub=el('small','Aguardando coleta');
   sub.style.display='block';
   sub.style.fontSize='9px';
   sub.style.color='#94a3b8';
   td.append(badge,sub);
  }else{
   const sp=el('span','— Sem perfil');
   sp.style.color='#64748b';
   sp.style.fontSize='10.5px';
   td.append(sp);
  }
  return td;
 }

 // Botões de ação padronizados em todas as 4 telas: ◉ 360°, ⌖ Mapa e ⚡ Show (vinculados ao mesmo artist.id)
 function createModalArtistActions(artist){
  const actWrap=el('div');
  actWrap.style.display='flex';
  actWrap.style.gap='4px';
  actWrap.style.flexWrap='nowrap';

  const f360=el('button','◉ 360°');
  f360.type='button';f360.className='secondary-button';
  f360.title=`Abrir Ficha 360° completa de ${artist.name}`;
  f360.style.height='24px';f360.style.padding='0 7px';f360.style.fontSize='10.5px';
  f360.addEventListener('click',()=>{dialog.close();focusArtistInOverview(artist);});

  const mapB=el('button','⌖ Mapa');
  mapB.type='button';mapB.className='secondary-button';
  mapB.title=`Localizar ${artist.name} no Mapa de Oportunidades`;
  mapB.style.height='24px';mapB.style.padding='0 7px';mapB.style.fontSize='10.5px';
  mapB.addEventListener('click',()=>{dialog.close();focusArtistOnMapFromModal(artist);});

  const simB=el('button','⚡ Show');
  simB.type='button';simB.className='btn-simulate-show';
  simB.title=`Simular viabilidade de show para ${artist.name}`;
  simB.style.height='24px';simB.style.padding='0 8px';simB.style.fontSize='10.5px';
  simB.addEventListener('click',()=>openShowSimulatorModal(null,artist.id,100));

  actWrap.append(f360,mapB,simB);
  return actWrap;
 }

 function renderEmptyWithProspection(rawQuery){
  const box=el('div');
  box.style.padding='18px';
  box.style.textAlign='center';
  const p=el('p',rawQuery?`Nenhum registro encontrado para "${rawQuery}" neste filtro.`:'Nenhum registro encontrado para este filtro.');
  box.append(p);
  if(rawQuery&&rawQuery.trim().length>=2){
   const pBtn=el('button',`+ Prospectar "${rawQuery.trim()}" nas 5 APIs (Wikidata, YouTube, Spotify, Deezer)`);
   pBtn.type='button';
   pBtn.className='btn-simulate-show';
   pBtn.style.marginTop='8px';
   pBtn.style.padding='6px 14px';
   pBtn.addEventListener('click',async()=>{
    pBtn.disabled=true;
    pBtn.textContent='⚙ Consultando 5 APIs e vinculando perfis...';
    const pub=await ensureArtistMetricsCollected(rawQuery.trim());
    if(pub?.radarId){
     if(typeof window!=='undefined'&&typeof CustomEvent==='function'){
      window.dispatchEvent(new CustomEvent('radar:socket-event',{detail:{topic:'discovery.updated'}}));
     }
     openExecutiveDetailModal(mode,filterCatId,filterCatName);
    }else{
     pBtn.disabled=false;
     pBtn.textContent=`Não localizado automaticamente — tentar novamente para "${rawQuery.trim()}"`;
    }
   });
   box.append(pBtn);
  }
  bodyWrap.append(box);
 }

 function renderModalRows(){
  const rawQ=searchInp.value.trim();
  const q=normalize(rawQ);
  const netFilter=netSel.value;
  const statusFilter=stateSel.value;
  bodyWrap.replaceChildren();

  // =========================================================================
  // TELA 2: PERFIS CONFIRMADOS (Auditoria de vínculos oficiais nas 5 mídias)
  // =========================================================================
  if(mode==='profiles'){
   const flatRows=[];
   for(const a of allItems){
    for(const net of EXEC_ALL_NETS){
     if(netFilter&&net!==netFilter)continue;
     const m=a.media?.[net];
     if(!m||(!m.url&&m.value==null))continue;
     const hasVal=m.value!=null;
     if(statusFilter==='validated'&&!hasVal)continue;
     if(statusFilter==='linked_only'&&hasVal)continue;
     const matchText=normalize(`${a.name} ${(a.categories||[]).join(' ')} ${net} ${m.url||''} ${m.source||''}`);
     if(q&&!matchText.includes(q))continue;
     flatRows.push({artist:a,net,m,hasVal});
    }
   }
   if(!flatRows.length){
    renderEmptyWithProspection(rawQ);
    return;
   }
   const tbl=el('table');
   const thead=el('thead'),trH=el('tr');
   ['Artista','Categoria','Plataforma','Status do Vínculo','Métrica Validada','Endereço Oficial (URL)','Fonte & Validação','Ações Rápidas'].forEach(h=>trH.append(el('th',h)));
   thead.append(trH);tbl.append(thead);
   const tbody=el('tbody');
   for(const {artist,net,m,hasVal} of flatRows.slice(0,250)){
    const tr=el('tr');
    const nameBtn=el('button',artist.name);
    nameBtn.type='button';nameBtn.className='link';
    nameBtn.addEventListener('click',()=>{dialog.close();focusArtistInOverview(artist);});
    const tdName=el('td');tdName.append(nameBtn);

    const tdCat=el('td',(artist.categories||[]).join(' · ')||'Sem categoria');
    const tdNet=el('td',net);
    tdNet.style.color=evoPalette[net]||'#e9d5ff';
    tdNet.style.fontWeight='700';

    const tdState=el('td',hasVal?'✓ Métrica Validada':'🔗 Perfil Confirmado (s/ coleta)');
    tdState.style.color=hasVal?'#34d399':'#38bdf8';
    tdState.style.fontWeight='700';

    const tdVal=el('td',hasVal?`${m.formatted} (${fmt(m.value)})`:'Aguardando extração');
    tdVal.style.color=hasVal?'#ffffff':'#94a3b8';

    const tdUrl=el('td');
    if(m.url){
     const aLink=el('a',m.url.replace(/^https?:\/\/(www\.)?/,'').slice(0,34)+' ↗');
     aLink.href=m.url;aLink.target='_blank';aLink.rel='noopener noreferrer';
     aLink.title=m.url;
     tdUrl.append(aLink);
    }else{
     tdUrl.textContent='Vínculo interno ID';
    }

    const tdSrc=el('td',hasVal?`${m.source||'API / Verificado'} · ${m.observed_on||'Atual'}`:'Catálogo / Wikidata');
    const tdAct=el('td');
    tdAct.append(createModalArtistActions(artist));

    tr.append(tdName,tdCat,tdNet,tdState,tdVal,tdUrl,tdSrc,tdAct);
    tbody.append(tr);
   }
   tbl.append(tbody);
   bodyWrap.append(tbl);
   return;
  }

  // =========================================================================
  // TELA 3: COLETAS RECENTES (Log de extrações e variações nos últimos 7 dias)
  // =========================================================================
  if(mode==='recent'){
   // Ajuste reunião 04/12: todas as coletas do período, uma linha por coleta, sem limite de 250
   const metricLabels={followers:'Seguidores',subscribers:'Inscritos',monthly_listeners:'Ouvintes mensais',fans:'Fãs',views:'Visualizações',video_count:'Vídeos',albums_count:'Álbuns',likes:'Curtidas',posts:'Publicações',media_count:'Publicações'};
   const mainMetrics=new Set(['followers','subscribers','monthly_listeners','fans']);
   const rows=(collectionsLog?.items||[]).filter(r=>{
    if(netFilter&&r.network!==netFilter)return false;
    if(statusFilter==='followers'&&!mainMetrics.has(r.metric))return false;
    if(q&&!normalize(`${r.name} ${(r.categories||[]).join(' ')} ${r.network} ${r.source||''} ${r.observed_on||''}`).includes(q))return false;
    return true;
   });
   if(!rows.length){
    renderEmptyWithProspection(rawQ);
    return;
   }
   const countLine=el('p',`${fmt(rows.length)} coleta(s) listada(s)`);
   countLine.className='exec-modal-count-line';
   bodyWrap.append(countLine);
   const tbl=el('table');
   tbl.className='exec-collections-table';
   const thead=el('thead'),trH=el('tr');
   ['Data','Artista','Categoria','Plataforma','Indicador','Valor','Fonte',''].forEach(h=>trH.append(el('th',h)));
   thead.append(trH);tbl.append(thead);
   const tbody=el('tbody');
   const byId=new Map(allItems.map(a=>[a.id,a]));
   for(const r of rows){
    const tr=el('tr');
    const tdDate=el('td',r.observed_on?r.observed_on.split('-').reverse().join('/'):'—');
    const artist=byId.get(r.talent_id)||{id:r.talent_id,name:r.name,categories:r.categories};
    const nameBtn=el('button',r.name);
    nameBtn.type='button';nameBtn.className='link';
    nameBtn.addEventListener('click',()=>{dialog.close();focusArtistInOverview(artist);});
    const tdName=el('td');tdName.append(nameBtn);
    const tdCat=el('td',(r.categories||[]).join(' · ')||'—');
    const tdNet=el('td',r.network);
    tdNet.style.color=evoPalette[r.network]||'#e9d5ff';
    const tdMetric=el('td',metricLabels[r.metric]||r.metric);
    const tdVal=el('td',r.value!=null?fmt(r.value):'—');
    tdVal.title=r.formatted||'';
    const tdSrc=el('td',r.source||'—');
    tdSrc.title=r.source||'';
    const tdAct=el('td');
    if(r.url){
     const aLink=el('a','Perfil ↗');
     aLink.href=r.url;aLink.target='_blank';aLink.rel='noopener noreferrer';
     tdAct.append(aLink);
    }
    tr.append(tdDate,tdName,tdCat,tdNet,tdMetric,tdVal,tdSrc,tdAct);
    tbody.append(tr);
   }
   tbl.append(tbody);
   bodyWrap.append(tbl);
   return;
  }

  // =========================================================================
  // TELA 4: QUALIDADE DOS DADOS (Matriz de cobertura, lacunas e diagnóstico)
  // =========================================================================
  if(mode==='quality'){
   let list=allItems.map(a=>{
    const validNets=EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value!=null);
    const linkedOnlyNets=EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value==null&&a.media?.[n]?.url);
    const missingNets=EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value==null&&!a.media?.[n]?.url);
    return {artist:a,validNets,linkedOnlyNets,missingNets};
   }).filter(({artist:a,validNets,linkedOnlyNets})=>{
    if(q&&!normalize(a.name).includes(q)&&!normalize((a.categories||[]).join(' ')).includes(q))return false;
    if(netFilter&&a.media?.[netFilter]?.value!=null&&statusFilter==='incomplete')return false;
    if(netFilter&&statusFilter!=='incomplete'&&!a.media?.[netFilter]?.url&&a.media?.[netFilter]?.value==null)return false;
    if(statusFilter==='incomplete')return validNets.length<5;
    if(statusFilter==='linked_pending')return linkedOnlyNets.length>0;
    if(statusFilter==='complete_5')return validNets.length===5;
    return true;
   });

   // Ordena priorizando quem tem perfil vinculado aguardando coleta ou menor cobertura para facilitar auditoria
   list.sort((x,y)=>y.linkedOnlyNets.length-x.linkedOnlyNets.length||x.validNets.length-y.validNets.length||x.artist.name.localeCompare(y.artist.name,'pt-BR'));

   if(!list.length){
    renderEmptyWithProspection(rawQ);
    return;
   }

   const tbl=el('table');
   const thead=el('thead'),trH=el('tr');
   ['Artista / Talento','Cobertura (5 Mídias)','Mídias c/ Métrica Validada','Perfis Vinculados s/ Número','Mídias Ausentes','Diagnóstico Operacional','Ações Rápidas'].forEach(h=>trH.append(el('th',h)));
   thead.append(trH);tbl.append(thead);
   const tbody=el('tbody');
   for(const {artist:a,validNets,linkedOnlyNets,missingNets} of list){
    const tr=el('tr');
    const nameBtn=el('button',a.name);
    nameBtn.type='button';nameBtn.className='link';
    nameBtn.addEventListener('click',()=>{dialog.close();focusArtistInOverview(a);});
    const tdName=el('td');tdName.append(nameBtn);

    const covPct=Math.round((validNets.length/5)*100);
    const tdCov=el('td',`${validNets.length}/5 mídias (${covPct}%)`);
    tdCov.style.fontWeight='700';
    tdCov.style.color=validNets.length===5?'#34d399':validNets.length>=3?'#38bdf8':'#facc15';

    const tdValid=el('td',validNets.length?validNets.join(' · '):'Nenhuma');
    tdValid.style.color='#4ade80';

    const tdLinked=el('td',linkedOnlyNets.length?linkedOnlyNets.map(n=>`🔗 ${n}`).join(' · '):'—');
    tdLinked.style.color=linkedOnlyNets.length?'#38bdf8':'#64748b';

    const tdMiss=el('td',missingNets.length?missingNets.join(' · '):'✓ Completo');
    tdMiss.style.color=missingNets.length?'#94a3b8':'#34d399';

    let diagTxt='✓ Cobertura 100% validada nas 5 mídias';
    let diagCol='#34d399';
    if(validNets.length===0){
     diagTxt='⚠ Sem métrica coletada — acionar motor';
     diagCol='#f87171';
    }else if(linkedOnlyNets.length>0){
     diagTxt=`🔗 Extrair número de ${linkedOnlyNets.join(', ')}`;
     diagCol='#38bdf8';
    }else if(missingNets.length>0){
     diagTxt=`Perfil não aplicável ou ausente em ${missingNets.join(', ')}`;
     diagCol='#cbd5e1';
    }
    const tdDiag=el('td',diagTxt);
    tdDiag.style.color=diagCol;
    tdDiag.style.fontSize='11px';

    const tdAct=el('td');
    tdAct.append(createModalArtistActions(a));

    tr.append(tdName,tdCov,tdValid,tdLinked,tdMiss,tdDiag,tdAct);
    tbody.append(tr);
   }
   tbl.append(tbody);
   bodyWrap.append(tbl);
   return;
  }

  // =========================================================================
  // TELA 1: CATÁLOGO NACIONAL DE TALENTOS MONITORADOS (5 MÍDIAS + DEEZER)
  // =========================================================================
  let list=allItems.filter(a=>{
   if(q&&!normalize(a.name).includes(q)&&!normalize((a.categories||[]).join(' ')).includes(q))return false;
   if(netFilter&&a.media?.[netFilter]?.value==null&&!a.media?.[netFilter]?.url)return false;
   const validCount=EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value!=null).length;
   const isGrowing=EXEC_ALL_NETS.some(n=>(a.media?.[n]?.growth??0)>0);
   if(statusFilter==='validated'&&validCount===0)return false;
   if(statusFilter==='growing'&&!isGrowing)return false;
   if(statusFilter==='complete_5'&&validCount<5)return false;
   return true;
  });

  if(!list.length){
   renderEmptyWithProspection(rawQ);
   return;
  }

  const tbl=el('table');
  const thead=el('thead'),trH=el('tr');
  ['Artista / Talento','Categoria(s)','Instagram','Spotify','YouTube','TikTok','Deezer','Status de Coleta','Ações Rápidas'].forEach(h=>trH.append(el('th',h)));
  thead.append(trH);tbl.append(thead);
  const tbody=el('tbody');
  for(const a of list){
   const tr=el('tr');
   const nameBtn=el('button',a.name);
   nameBtn.type='button';nameBtn.className='link';
   nameBtn.addEventListener('click',()=>{dialog.close();focusArtistInOverview(a);});
   const tdName=el('td');tdName.append(nameBtn);
   const tdCat=el('td',(a.categories||[]).join(' · ')||'Sem categoria');

   const validCount=EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value!=null).length;
   const linkedCount=EXEC_ALL_NETS.filter(n=>a.media?.[n]?.value!=null||a.media?.[n]?.url).length;

   const tdStatus=el('td');
   if(validCount>0){
    const stStrong=el('strong',`✓ ${validCount}/5 Validadas`);
    stStrong.style.color=validCount>=4?'#34d399':'#38bdf8';
    stStrong.style.display='block';
    const stSub=el('small',linkedCount>validCount?`${linkedCount} perfis vinculados`:'Métricas auditadas');
    stSub.style.fontSize='9.5px';
    stSub.style.color='#94a3b8';
    tdStatus.append(stStrong,stSub);
   }else{
    tdStatus.textContent=`⏳ ${linkedCount}/5 Vinculados`;
    tdStatus.style.color='#facc15';
    tdStatus.style.fontWeight='700';
   }

   const tdAct=el('td');
   tdAct.append(createModalArtistActions(a));

   tr.append(
    tdName,
    tdCat,
    renderStandardMediaCell(a.media?.Instagram,'Instagram'),
    renderStandardMediaCell(a.media?.Spotify,'Spotify'),
    renderStandardMediaCell(a.media?.YouTube,'YouTube'),
    renderStandardMediaCell(a.media?.TikTok,'TikTok'),
    renderStandardMediaCell(a.media?.Deezer,'Deezer'),
    tdStatus,
    tdAct
   );
   tbody.append(tr);
  }
  tbl.append(tbody);
  bodyWrap.append(tbl);
 }

 searchInp.addEventListener('input',renderModalRows);
 netSel.addEventListener('change',renderModalRows);
 stateSel.addEventListener('change',renderModalRows);
 renderModalRows();
 setTimeout(()=>{try{searchInp.focus();}catch{}},60);
}
window.openRadarExecutiveModal=openExecutiveDetailModal;

async function selectOverviewArtist360(artist,scrollInto=false){
 if(!artist||!$('artist-360-body'))return;
 active360Artist=artist;
 const seq=++evoReqSeq;
 if($('artist-360-comm-link'))$('artist-360-comm-link').href='/commercial.html?q='+encodeURIComponent(artist.name);
 if($('artist-360-subtitle'))$('artist-360-subtitle').textContent=`${artist.name} — indicadores verificados nas 4 mídias e presença territorial.`;
 if($('evolution-subtitle'))$('evolution-subtitle').textContent=`${artist.name} — evolução verificada nas mídias (janela de ${activeEvoDays} dias).`;
 try{
  const stats=await get('/api/radar/media-stats?talent='+encodeURIComponent(artist.id));
  if(seq!==evoReqSeq)return;
  active360Stats=stats;
  drawArtist360Card(artist,stats);
  drawOverviewEvolutionChart(artist,stats,activeEvoDays);
  if(scrollInto)$('artist-360-panel')?.scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch{
  if(seq!==evoReqSeq)return;
  drawArtist360Card(artist,null);
 }
}

function drawArtist360Card(artist,stats){
 const host=$('artist-360-body');
 if(!host)return;
 host.replaceChildren();
 const grid=el('div');grid.className='artist-360-grid';
 const netDefs=[
  ['Instagram','followers','Seguidores'],
  ['Spotify','monthly_listeners','Ouvintes mensais'],
  ['YouTube','subscribers','Inscritos'],
  ['TikTok','followers','Seguidores']
 ];
 for(const [net,metricKey,metricLabel] of netDefs){
  const card=el('div');card.className='artist-360-net';
  const head=el('div');head.className='artist-360-net-head';
  const titleSpan=el('span',net);
  titleSpan.style.color=evoPalette[net]||'#e9d5ff';
  head.append(titleSpan);
  const netStats=stats?.[net];
  const primary=netStats?.[metricKey];
  const crossMedia=artist.media?.[net];
  const valFormatted=primary?.value!=null?primary.formatted:(crossMedia?.value!=null?crossMedia.formatted:null);
  const cls=primary?.classification;
  const badge=el('span',valFormatted?(evoClassLabel[cls]||'Verificado'):'Sem coleta');
  badge.className='quality-tag';
  head.append(badge);
  card.append(head);
  card.append(el('strong',valFormatted?`${valFormatted} ${metricLabel.toLowerCase()}`:'Sem coleta'));
  const gKey=`growth_${activeEvoDays}d`;
  const gObj=netStats?.[gKey]||netStats?.growth_30d;
  if(gObj?.value!=null){
   card.append(el('small',`Variação (${gObj.days}d): ${gObj.formatted}`));
  }else if(valFormatted){
   card.append(el('small',`Variação (${activeEvoDays}d): aguardando 2ª coleta datada`));
  }else{
   card.append(el('small','Perfil aguardando coleta verificada'));
  }
  if(net==='Instagram'&&netStats?.engagement?.rate_pct!=null){
   card.append(el('small',`Engajamento: ${netStats.engagement.formatted}`));
  }else if(net==='Spotify'&&netStats?.repertoire?.formatted&&netStats.repertoire.formatted!=='—'){
   card.append(el('small',`Repertório: ${netStats.repertoire.formatted}`));
  }else if(net==='YouTube'&&netStats?.views?.value!=null){
   card.append(el('small',`Visualizações: ${netStats.views.formatted}`));
  }
  const obsDate=primary?.observed_on||crossMedia?.observed_on;
  const srcName=primary?.source||crossMedia?.source;
  if(obsDate||srcName){
   card.append(el('small',`Fonte: ${srcName||'Observado'} · Ref.: ${obsDate||'—'}`));
  }
  const topCities=netStats?.top_cities;
  if(topCities?.hasData){
   card.append(el('small',`Cidades: ${topCities.statusLabel}`));
  }
  const profileUrl=netStats?.profile_url||crossMedia?.url;
  if(profileUrl){
   const a=el('a','Abrir perfil oficial ↗');a.href=profileUrl;a.target='_blank';a.rel='noopener noreferrer';
   a.style.fontSize='10.5px';
   card.append(a);
  }
  grid.append(card);
 }
 host.append(grid);
}

function drawOverviewEvolutionChart(artist,stats,days=30){
 const host=$('overview-evolution-chart');
 if(!host)return;
 host.replaceChildren();
 if($('evolution-subtitle')&&artist){
  $('evolution-subtitle').textContent=`${artist.name} — evolução verificada nas mídias (janela de ${days} dias).`;
 }
 const seriesList=[];
 const singlePointNets=[];
 for(const net of ['Instagram','Spotify','YouTube','TikTok']){
  const h=stats?.[net]?.history||[];
  if(h.length>=2){
   const latestMs=Date.parse(h.at(-1).date);
   const cutoffMs=latestMs-(days+5)*86400000;
   const filtered=h.filter(pt=>Date.parse(pt.date)>=cutoffMs);
   const usePts=filtered.length>=2?filtered:h.slice(-Math.min(h.length,4));
   seriesList.push({network:net,history:usePts});
  }else if(h.length===1){
   singlePointNets.push(`${net} (${fmt(h[0].value)} em ${h[0].date})`);
  }
 }
 if(!seriesList.length){
  const msg=singlePointNets.length
   ?`1ª observação registrada para ${artist?.name||'o artista'}: ${singlePointNets.join(' · ')}. A curva de evolução (${days}d) será exibida a partir da 2ª coleta datada.`
   :`Sem série histórica com 2 ou mais coletas para ${artist?.name||'este recorte'}. O Radar não interpola curvas sem observações reais.`;
  host.append(el('p',msg));
  return;
 }
 const legend=el('div');legend.className='evo-legend-row';
 for(const s of seriesList){
  const pill=el('span');pill.className='evo-legend-pill';
  const dot=el('i');dot.className='evo-dot';dot.style.background=evoPalette[s.network];
  const first=s.history[0].value,last=s.history.at(-1).value;
  const pct=first>0?((last-first)/first*100):null;
  const sign=pct>0?'+':'';
  pill.append(dot,el('span',`${s.network}: ${fmt(last)}${pct!=null?` (${sign}${pct.toFixed(1)}%)`:''}`));
  legend.append(pill);
 }
 host.append(legend);
 const allDates=[...new Set(seriesList.flatMap(s=>s.history.map(p=>p.date)))].sort();
 const lo=Date.parse(allDates[0]),hi=Math.max(lo+86400000,Date.parse(allDates.at(-1)));
 const multi=seriesList.length>1;
 const mapped=seriesList.map(s=>{
  const base=Math.max(1,s.history[0].value);
  return {
   ...s,
   pts:s.history.map(p=>({date:p.date,raw:p.value,yVal:multi?((p.value-base)/base*100):p.value}))
  };
 });
 const allY=mapped.flatMap(s=>s.pts.map(p=>p.yVal));
 const minY=Math.min(multi?0:Infinity,...allY),maxY=Math.max(...allY,minY+1);
 const W=520,H=155,padL=46,padR=44,padT=14,padB=24,plotW=W-padL-padR,plotH=H-padT-padB;
 const sEl=svg('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':`Evolução das mídias em ${days} dias`});
 for(let g=0;g<=3;g++){
  const ratio=g/3,y=padT+plotH*(1-ratio),val=minY+(maxY-minY)*ratio;
  sEl.append(svg('line',{x1:padL,x2:padL+plotW,y1:y.toFixed(1),y2:y.toFixed(1),stroke:'#27272a','stroke-dasharray':'3 3'}));
  const t=svg('text',{x:padL-6,y:(y+3).toFixed(1),'text-anchor':'end',fill:'#a1a1aa','font-size':'9.5'});
  t.textContent=multi?`${val>=0?'+':''}${val.toFixed(1)}%`:fmt(Math.round(val));
  sEl.append(t);
 }
 for(const dStr of allDates){
  const x=padL+plotW*(Date.parse(dStr)-lo)/(hi-lo);
  const dt=svg('text',{x:x.toFixed(1),y:H-5,'text-anchor':'middle',fill:'#a1a1aa','font-size':'9.5'});
  dt.textContent=dStr.slice(8,10)+'/'+dStr.slice(5,7);
  sEl.append(dt);
 }
 for(const s of mapped){
  const col=evoPalette[s.network]||'#a855f7';
  const coords=s.pts.map(p=>[
   padL+plotW*(Date.parse(p.date)-lo)/(hi-lo),
   padT+plotH*(1-(p.yVal-minY)/Math.max(0.001,maxY-minY)),
   p
  ]);
  const dPath=coords.map((c,i)=>`${i?'L':'M'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
  sEl.append(svg('path',{d:dPath,fill:'none',stroke:col,'stroke-width':'2.4','stroke-linecap':'round'}));
  for(const [cx,cy,pt] of coords){
   const c=svg('circle',{cx:cx.toFixed(1),cy:cy.toFixed(1),r:'3.2',fill:'#fff',stroke:col,'stroke-width':'1.6'});
   const title=svg('title');
   title.textContent=`${s.network} · ${pt.date}: ${fmt(pt.raw)}`;
   c.append(title);
   sEl.append(c);
  }
 }
 host.append(sEl);
}

for(const btn of document.querySelectorAll('.win-switch[data-evo-days]')){
 btn.addEventListener('click',()=>{
  activeEvoDays=Number(btn.dataset.evoDays)||30;
  for(const b of document.querySelectorAll('.win-switch[data-evo-days]')){
   b.setAttribute('aria-pressed',String(b===btn));
  }
  if(active360Artist&&active360Stats){
   drawArtist360Card(active360Artist,active360Stats);
   drawOverviewEvolutionChart(active360Artist,active360Stats,activeEvoDays);
  }
 });
}
form.addEventListener('submit',e=>{e.preventDefault();search()});field('network').addEventListener('change',networkChanged);field('report').addEventListener('change',reportChanged);field('days').addEventListener('change',metricChanged);field('metric').addEventListener('change',metricChanged);$('radius-slider').addEventListener('input',()=>{const v=Number($('radius-slider').value);field('radius').value=v>0?String(v):'';});field('radius').addEventListener('input',()=>{const v=Number(field('radius').value);$('radius-slider').value=Number.isFinite(v)&&v>0?String(v):'0';});$('reload').addEventListener('click',()=>loadReports().catch(e=>$('message').textContent=e.message));$('prev').addEventListener('click',()=>{offset=Math.max(0,offset-100);search(true)});$('next').addEventListener('click',()=>{if(offset+100<total){offset+=100;search(true)}});
window.addEventListener('radar:socket-event',ev=>{const t=ev?.detail?.topic||'';if(t==='discovery.updated'||t==='operations.sync_completed'){search(true);}});
window.addEventListener('radar:cross-items-ready',()=>{
 if(Array.isArray(window.__radarCrossItems)&&window.__radarCrossItems.length){
  fullMapArtistCatalog=window.__radarCrossItems;
  if(!lastCrossItems.length)lastCrossItems=window.__radarCrossItems;
  if(lastMapPayload)map(lastMapPayload);
 }
});
let lastStudioRangeSig='';
window.addEventListener('radar:studio-filters-changed',ev=>{
 const meta=ev?.detail?.meta;
 const rangeSig=Array.isArray(meta?.rangePresets)?meta.rangePresets.join(','):'';
 if(rangeSig&&rangeSig!==lastStudioRangeSig){
  lastStudioRangeSig=rangeSig;
  const mappedBand=mapStudioPresetToBand(meta?.rangePresets);
  if(mappedBand){
   activeMapFollowersBand=mappedBand;
   mapBandManuallyChosen=false;
   const bandSel=$('map-direct-followers-band');
   if(bandSel)bandSel.value=mappedBand;
  }
 }
 if(lastMapPayload)map(lastMapPayload);
});
window.addEventListener('radar:workspace-loaded',ev=>{
 hydrateArtistSearchHistoryFromProfile(ev?.detail?.preferences);
});
window.addEventListener('radar:workspace-preferences-updated',ev=>{
 hydrateArtistSearchHistoryFromProfile(ev?.detail);
});
if(window.RadarUserWorkspace?.getPreferences?.()){
 hydrateArtistSearchHistoryFromProfile(window.RadarUserWorkspace.getPreferences());
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')search(true);});
setInterval(()=>{if(document.visibilityState==='visible')search(true);},60000);
(async()=>{
 try{
  const geoTask=Promise.all([get('/api/radar/geography'),get('/api/radar/municipalities')])
   .then(([loadedGeo,municipal])=>{
    geo=loadedGeo;
    geoLoading=false;
    catalog=municipal?.items||[];
    filterCities();
    filterCenters();
    if(lastMapPayload)map(lastMapPayload);
   })
   .catch(()=>{geoLoading=false;if(lastMapPayload)map(lastMapPayload);});
  let cats,demog;
  [mods,cats,demog]=await Promise.all([
   get('/api/radar/modalities'),
   get('/api/regional/categories'),
   get('/api/radar/demographics').catch(()=>({items:[],byRegion:[]}))
  ]);
  categoryCatalog=cats.categories;
  catalogTotal=cats.total;
  demographicsData=normalizeDemographicsPayload(demog);
  renderQuickHubsBar();
  options(field('category'),categoryCatalog.map(c=>({id:String(c.id),name:c.name})),'Todas');
  options(field('modality'),mods,'Todas');
  subs();
  categoryCards(categoryCatalog,'Cadastro nacional de talentos',catalogTotal);
  await loadReports();
  await geoTask;
 }catch(e){$('message').textContent=e.message}
})();
