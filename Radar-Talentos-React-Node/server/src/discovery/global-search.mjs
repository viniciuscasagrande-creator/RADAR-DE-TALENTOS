import {createHash} from 'node:crypto';
import {configureSource,ingest,detail,profileUrl} from './engine.mjs';
import {fetchInstagramBusinessDiscovery,getInstagramOAuthPublicStatus} from '../instagram-oauth.mjs';
const WIKI='wikidata-cc0', MB='musicbrainz-cc0', BRAVE='brave-search';
const license={ [WIKI]:'https://www.wikidata.org/wiki/Wikidata:Licensing', [MB]:'https://musicbrainz.org/doc/About/Data_License', [BRAVE]:'https://api.search.brave.com/app/documentation/web-search/get-started' };
export const FREE_MOTOR_CAPABILITIES={
 Instagram:{locate_profile:true,identify_artist:true,official_link:true,followers:'Parcial (observação ou importação autorizada)',monthly_listeners:'—',automated_collection:'Limitada',municipal_audience:'Não (exige relatório fornecido pelo artista)'},
 YouTube:{locate_profile:true,identify_artist:true,official_link:true,subscribers:'Automático (YouTube Data API v3)',monthly_listeners:'—',automated_collection:'Operacional (inscritos e visualizações públicas)',municipal_audience:'Apenas com YouTube Analytics autorizado ou relatório do artista'},
 Spotify:{locate_profile:true,identify_artist:true,official_link:true,followers:'Limitado (observação ou importação autorizada)',monthly_listeners:'Parcial (observação ou relatório Spotify for Artists)',automated_collection:'Limitada',municipal_audience:'Não (exige relatório fornecido pelo artista)'},
 Deezer:{locate_profile:true,identify_artist:true,official_link:true,followers:'Automático (Deezer Simple API pública — nb_fan e nb_album, 50 req/5s UTF-8 JSON/XML)',monthly_listeners:'—',automated_collection:'Operacional (API aberta sem chave)',municipal_audience:'Não (API pública fornece indicadores nacionais e discografia)'},
 TikTok:{locate_profile:true,identify_artist:true,official_link:true,followers:'Parcial (observação ou importação autorizada)',monthly_listeners:'—',automated_collection:'Limitada',municipal_audience:'Não (exige relatório fornecido pelo artista)'}
};
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/^@/,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Mesma pessoa/grupo: nome igual sem acentos, pontuação, espaços e "&"/"e" — nunca "um nome contém o outro".
export const sameArtistName=(a,b)=>{const c=s=>norm(String(s??'').replace(/&/g,' e ')).replace(/\s+/g,'');const x=c(a),y=c(b);return Boolean(x)&&x===y;};
const hash=(source,id)=>createHash('sha256').update(source+'\0'+id).digest('hex');
const qid=id=>typeof id==='string'&&/^Q[1-9]\d{0,14}$/.test(id);
const mbid=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
function source(db,id){const old=db.prepare('SELECT * FROM sources WHERE id=?').get(id);if(old){if(!old.enabled||old.kind!=='licensed-file'||old.authorization!==license[id]||old.history_allowed)throw Error('Fonte aberta desabilitada ou divergente');return;}configureSource(db,{id,kind:'licensed-file',authorization:license[id],enabled:true,history_allowed:false});}
function queryText(q){if(typeof q!=='string'||q.trim().length<2||q.length>100||!norm(q))throw Error('Informe um nome entre 2 e 100 caracteres');return q.trim();}
function editDistance(a,b){
 if(a===b)return 0;
 if(!a.length)return b.length;
 if(!b.length)return a.length;
 if(Math.abs(a.length-b.length)>2)return 99;
 const dp=Array.from({length:a.length+1},(_,i)=>i);
 for(let j=1;j<=b.length;j++){
  let prev=dp[0];dp[0]=j;
  for(let i=1;i<=a.length;i++){
   const tmp=dp[i];
   dp[i]=a[i-1]===b[j-1]?prev:1+Math.min(prev,dp[i],dp[i-1]);
   prev=tmp;
  }
 }
 return dp[a.length];
}
function rank(name,q){
 const n=norm(name),s=norm(q);
 if(!n||!s)return 99;
 if(n===s)return 0;
 if(n.startsWith(s))return 1;
 if(n.includes(s))return 2;
 const qTokens=s.split(/\s+/).filter(Boolean);
 const nTokens=n.split(/\s+/).filter(Boolean);
 if(qTokens.length>1&&qTokens.every(qt=>nTokens.some(nt=>nt.includes(qt))))return 3;
 if(qTokens.every(qt=>qt.length>=4&&nTokens.some(nt=>editDistance(qt,nt)<=Math.min(2,Math.floor(qt.length/3)))))return 4;
 return 99;
}
function local(db,sql,q){if(!db)return [];let results=[];for(const r of db.prepare(sql).iterate()){const score=rank(r.name,q);if(score<99){results.push({...r,score});if(results.length>100)results.sort((a,b)=>a.score-b.score||a.name.localeCompare(b.name)).splice(40);}}return results.sort((a,b)=>a.score-b.score||a.name.localeCompare(b.name)).slice(0,40).map(({score,...r})=>r);}
async function api(params,fetcher){const u=new URL('https://www.wikidata.org/w/api.php');u.search=new URLSearchParams({format:'json',formatversion:'2',...params});const r=await fetcher(u,{headers:{'User-Agent':process.env.RADAR_WIKIDATA_USER_AGENT||'RadarDeTalentos/1.0 (https://radar-de-talentos-nu.vercel.app/)','Accept':'application/json'},signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('Wikidata HTTP '+r.status);const data=await r.json();if(data.error)throw Error('Wikidata indisponível');return data;}
function vals(e,p){return (e.claims?.[p]??[]).filter(c=>c.rank!=='deprecated'&&c.mainsnak?.snaktype==='value').map(c=>c.mainsnak.datavalue?.value);}
function profileHints(e){const out=[];const fields=[['Instagram','P2003',/^[A-Za-z0-9_.]{1,30}$/,'https://instagram.com/'],['YouTube','P2397',/^UC[A-Za-z0-9_-]{22}$/,'https://youtube.com/channel/'],['Spotify','P1902',/^[A-Za-z0-9]{22}$/,'https://open.spotify.com/artist/'],['TikTok','P7085',/^[A-Za-z0-9_.]{1,24}$/,'https://tiktok.com/@'],['Deezer','P2722',/^\d{1,15}$/,'https://deezer.com/artist/']];for(const [network,p,re,base] of fields){for(const v of vals(e,p)){if(typeof v==='string'&&re.test(v))out.push({network,url:base+v,observations:[]});}}return [...new Map(out.map(x=>[x.url,x])).values()];}
function officialWebsite(e){for(const v of vals(e,'P856')){if(typeof v==='string'){try{const u=new URL(v);if(u.protocol==='https:'&&!u.username&&!u.password)return u.href;}catch{}}}return null;}
function entity(e){if(!e||e.missing||!qid(e.id))return null;const types=vals(e,'P31').map(x=>x?.id);const occupations=vals(e,'P106');const profiles=profileHints(e);const site=officialWebsite(e);if(!types.some(x=>['Q5','Q215380','Q2088357','Q5741069','Q216337','Q43229'].includes(x))||types.includes('Q5')&&!occupations.length&&!profiles.length&&!site)return null;if(types.includes('Q5')&&!profiles.length){for(const d of vals(e,'P570')){const t=typeof d?.time==='string'?d.time:'';const m=/^[+-]?(\d{4})/.exec(t);if(m&&Number(m[1])>0&&Number(m[1])<1950)return null;}for(const b of vals(e,'P569')){const t=typeof b?.time==='string'?b.time:'';const m=/^[+-]?(\d{4})/.exec(t);if(m&&Number(m[1])>0&&Number(m[1])<1890)return null;}}const name=e.labels?.pt?.value??e.labels?.en?.value??Object.values(e.labels??{})[0]?.value;if(typeof name!=='string'||!name.trim()||name.length>500)return null;const desc=e.descriptions?.pt?.value??e.descriptions?.en?.value??'';if(!profiles.length&&/\b(marechal|duque|conde|bar[aã]o|imperador|rei de|rainha de|s[eé]culo [xiv]+|1[0-8]\d{2})\b/i.test(desc))return null;const mbids=vals(e,'P434').filter(mbid);return {external_id:e.id,name,description:desc,evidence_url:'https://www.wikidata.org/wiki/'+e.id,official_website:site,musicbrainz_id:mbids[0]??null,profiles,state:'pending_identity',source:WIKI};}
async function entities(ids,fetcher){if(!ids.length)return [];const data=await api({action:'wbgetentities',ids:ids.join('|'),props:'labels|descriptions|claims',languages:'pt|en',languagefallback:'1'},fetcher);if(!data.entities||typeof data.entities!=='object')throw Error('Resposta inválida');return ids.map(id=>entity(data.entities[id])).filter(Boolean);}

export function extractSocialProfileFromUrl(rawUrl){
 if(typeof rawUrl!=='string')return null;
 let u;try{u=new URL(rawUrl);}catch{return null;}
 if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
 const host=u.hostname.replace(/^www\./,'').toLowerCase();
 const segs=u.pathname.split('/').filter(Boolean);
 if(host==='instagram.com'&&segs.length===1&&/^[A-Za-z0-9_.]{1,30}$/.test(segs[0])&&!['p','reel','reels','stories','explore','accounts','about','legal'].includes(segs[0].toLowerCase())){
  return {network:'Instagram',url:`https://instagram.com/${segs[0]}`,observations:[]};
 }
 if(host==='youtube.com'){
  if(segs[0]==='channel'&&/^UC[A-Za-z0-9_-]{22}$/.test(segs[1]??''))return {network:'YouTube',url:`https://youtube.com/channel/${segs[1]}`,observations:[]};
  if(segs.length===1&&/^@[A-Za-z0-9_.-]{2,40}$/.test(segs[0]))return {network:'YouTube',url:`https://youtube.com/${segs[0]}`,observations:[]};
 }
 if(host==='open.spotify.com'&&segs[0]==='artist'&&/^[A-Za-z0-9]{22}$/.test(segs[1]??'')){
  return {network:'Spotify',url:`https://open.spotify.com/artist/${segs[1]}`,observations:[]};
 }
 if(host==='tiktok.com'&&segs.length===1&&/^@[A-Za-z0-9_.]{1,24}$/.test(segs[0])){
  return {network:'TikTok',url:`https://tiktok.com/${segs[0]}`,observations:[]};
 }
 if(host==='deezer.com'){
  const artIdx=segs.indexOf('artist');
  if(artIdx>=0&&/^\d{1,15}$/.test(segs[artIdx+1]??'')){
   return {network:'Deezer',url:`https://deezer.com/artist/${segs[artIdx+1]}`,observations:[]};
  }
 }
 return null;
}

// Controle de cota oficial da API Simples do Deezer: máximo de 50 solicitações a cada 5 segundos (UTF-8)
const deezerWindowTimestamps=[];
export function checkDeezerQuota(nowMs=Date.now()){
 while(deezerWindowTimestamps.length&&nowMs-deezerWindowTimestamps[0]>=5000){
  deezerWindowTimestamps.shift();
 }
 if(deezerWindowTimestamps.length>=50){
  return {allowed:false,remaining:0,windowMs:5000,limit:50};
 }
 deezerWindowTimestamps.push(nowMs);
 return {allowed:true,remaining:50-deezerWindowTimestamps.length,windowMs:5000,limit:50};
}

export const DEEZER_API_SPEC={
 baseUrl:'https://api.deezer.com',
 pattern:'https://api.deezer.com/version/service/id/method/?parameters',
 quota:{requests:50,perSeconds:5,description:'50 solicitações a cada 5 segundos'},
 encoding:'UTF-8',
 rfc:'http://tools.ietf.org/html/rfc2279',
 formats:{
  json:{accept:'application/json; charset=utf-8',ext:'.json'},
  jsonp:{accept:'application/json; charset=utf-8',ext:'.json'},
  xml:{accept:'application/xml, text/xml; charset=utf-8',ext:'.xml'},
  php:{accept:'application/xml, application/json; charset=utf-8',ext:'.php'}
 }
};

export async function searchDeezerSimpleApi(query,{index=0,limit=5,output='json',fetcher=fetch}={}){
 const q=queryText(query);
 const fmtKey=String(output||'json').toLowerCase();
 const fmtSpec=DEEZER_API_SPEC.formats[fmtKey]||DEEZER_API_SPEC.formats.json;
 const quota=checkDeezerQuota();
 if(!quota.allowed)throw Error('Cota da API Deezer excedida (máximo 50 solicitações a cada 5 segundos)');
 const u=new URL('https://api.deezer.com/search/artist/');
 const params=new URLSearchParams({q,index:String(Math.max(0,Number(index)||0)),limit:String(Math.min(50,Math.max(1,Number(limit)||5)))});
 if(fmtKey!=='json')params.set('output',fmtKey);
 u.search=params;
 const r=await fetcher(u,{
  headers:{
   'Accept':fmtSpec.accept,
   'Accept-Charset':'utf-8',
   'User-Agent':process.env.RADAR_WIKIDATA_USER_AGENT||'RadarDeTalentos/1.0'
  },
  signal:AbortSignal.timeout(8000)
 });
 if(!r.ok)throw Error('Deezer API HTTP '+r.status);
 if(fmtKey==='xml'){
  const xmlText=await r.text();
  const items=[];
  const tagVal=(blk,t)=>{const m=new RegExp(`<${t}>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))<\\/${t}>`,'i').exec(blk);return (m?.[1]??m?.[2]??'').trim();};
  for(const m of xmlText.matchAll(/<artist>([\s\S]*?)<\/artist>/gi)){
   const block=m[1];
   const id=tagVal(block,'id');
   const name=tagVal(block,'name');
   const link=tagVal(block,'link');
   const nbFan=tagVal(block,'nb_fan');
   const nbAlbum=tagVal(block,'nb_album');
   if(id&&/^\d+$/.test(id)){
    items.push({
     id:Number(id),
     name,
     url:`https://deezer.com/artist/${id}`,
     link:link||`https://www.deezer.com/artist/${id}`,
     nb_fan:nbFan&&/^\d+$/.test(nbFan)?Number(nbFan):null,
     nb_album:nbAlbum&&/^\d+$/.test(nbAlbum)?Number(nbAlbum):null,
     network:'Deezer',
     source:'deezer-simple-api-xml'
    });
   }
  }
  return {status:'ok',format:'xml',encoding:'UTF-8',quota,rawXml:xmlText,artists:items};
 }
 const data=await r.json();
 const list=Array.isArray(data?.data)?data.data:[];
 const artists=list
  .filter(x=>x?.id&&/^\d+$/.test(String(x.id)))
  .map(x=>({
   id:Number(x.id),
   name:String(x.name||'').trim(),
   url:`https://deezer.com/artist/${x.id}`,
   link:x.link||`https://www.deezer.com/artist/${x.id}`,
   nb_fan:Number.isSafeInteger(Number(x.nb_fan))?Number(x.nb_fan):null,
   nb_album:Number.isSafeInteger(Number(x.nb_album))?Number(x.nb_album):null,
   picture_medium:x.picture_medium||null,
   radio:Boolean(x.radio),
   tracklist:x.tracklist||`https://api.deezer.com/artist/${x.id}/top?limit=50`,
   network:'Deezer',
   source:'deezer-simple-api'
  }));
 return {status:'ok',format:fmtKey,encoding:'UTF-8',quota,total:data?.total??artists.length,artists};
}

function mbProfilesFromRelations(relations){
 const out=[];let officialSite=null;
 for(const rel of relations??[]){
  const target=rel?.url?.resource;if(typeof target!=='string')continue;
  const social=extractSocialProfileFromUrl(target);
  if(social)out.push(social);
  else if(rel.type==='official homepage'){
   try{const u=new URL(target);if(u.protocol==='https:'&&!u.username&&!u.password)officialSite=u.href;}catch{}
  }
 }
 return {profiles:[...new Map(out.map(x=>[x.url,x])).values()],officialSite};
}

export async function searchMusicBrainzLive(query,{fetcher=fetch,includeRelations=true}={}){
 const q=queryText(query);
 const u=new URL('https://musicbrainz.org/ws/2/artist/');
 const tokens=norm(q).split(/\s+/).filter(Boolean);
 const mbQuery=tokens.length>1?`artist:"${q}" OR (${tokens.map(t=>`artist:${t}~`).join(' AND ')})`:`artist:"${q}" OR artist:${q}~`;
 u.search=new URLSearchParams({query:mbQuery,fmt:'json',limit:'8'});
 const headers={'User-Agent':process.env.RADAR_MUSICBRAINZ_USER_AGENT||process.env.RADAR_WIKIDATA_USER_AGENT||'RadarDeTalentos/1.0 (https://radar-de-talentos-nu.vercel.app/)','Accept':'application/json'};
 const r=await fetcher(u,{headers,signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!r.ok)throw Error('MusicBrainz HTTP '+r.status);
 const data=await r.json();
 if(!Array.isArray(data.artists))throw Error('Resposta MusicBrainz inválida');
 const items=[];
 for(const a of data.artists.slice(0,5)){
  if(!mbid(a.id)||typeof a.name!=='string'||!a.name.trim())continue;
  const id=a.id.toLowerCase();
  let profiles=[],official_website=null;
  if(includeRelations&&Array.isArray(a.relations)){
   const parsed=mbProfilesFromRelations(a.relations);
   profiles=parsed.profiles;official_website=parsed.officialSite;
  }
  const descParts=[a.type,a.country,a.disambiguation].filter(Boolean);
  items.push({external_id:id,name:a.name.trim(),country:a.country||null,description:descParts.join(' · ')||'Artista musical (MusicBrainz)',evidence_url:'https://musicbrainz.org/artist/'+id,official_website,profiles,state:'pending_identity',source:MB});
 }
 return items;
}

export async function lookupMusicBrainzArtist(id,{fetcher=fetch}={}){
 if(!mbid(id))throw Error('Identificador MusicBrainz inválido');
 const cleanId=id.toLowerCase();
 const u=new URL(`https://musicbrainz.org/ws/2/artist/${cleanId}`);
 u.search=new URLSearchParams({inc:'url-rels',fmt:'json'});
 const headers={'User-Agent':process.env.RADAR_MUSICBRAINZ_USER_AGENT||process.env.RADAR_WIKIDATA_USER_AGENT||'RadarDeTalentos/1.0 (https://radar-de-talentos-nu.vercel.app/)','Accept':'application/json'};
 const r=await fetcher(u,{headers,signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!r.ok)throw Error('MusicBrainz HTTP '+r.status);
 const a=await r.json();
 if(!mbid(a?.id)||typeof a.name!=='string'||!a.name.trim())throw Error('Artista MusicBrainz inválido');
 const {profiles,officialSite}=mbProfilesFromRelations(a.relations);
 const descParts=[a.type,a.country,a.disambiguation].filter(Boolean);
 return {external_id:cleanId,name:a.name.trim(),country:a.country||null,description:descParts.join(' · ')||'Artista musical (MusicBrainz)',evidence_url:'https://musicbrainz.org/artist/'+cleanId,official_website:officialSite,profiles,state:'pending_identity',source:MB};
}

export async function searchBraveProfiles(query,{key=process.env.BRAVE_SEARCH_API_KEY,fetcher=fetch}={}){
 const q=queryText(query);
 if(!key||typeof key!=='string'||!key.trim())return {status:'not_configured',profiles:[],web_results:[]};
 const u=new URL('https://api.search.brave.com/res/v1/web/search');
 u.search=new URLSearchParams({q:`"${q}" (site:instagram.com OR site:youtube.com OR site:open.spotify.com/artist OR site:tiktok.com)`,count:'15',country:'BR'});
 const r=await fetcher(u,{headers:{'Accept':'application/json','X-Subscription-Token':key.trim()},signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!r.ok)throw Error('Brave Search HTTP '+r.status);
 const data=await r.json();
 const webResults=data?.web?.results;
 if(!Array.isArray(webResults))throw Error('Resposta Brave Search inválida');
 const profiles=[],items=[];
 for(const item of webResults){
  if(typeof item?.url!=='string')continue;
  const social=extractSocialProfileFromUrl(item.url);
  if(social){
   profiles.push({...social,title:String(item.title??'').slice(0,200),description:String(item.description??'').slice(0,300),evidence_url:social.url});
  }else{
   try{const parsed=new URL(item.url);if(parsed.protocol==='https:')items.push({title:String(item.title??'').slice(0,200),url:parsed.href,description:String(item.description??'').slice(0,300)});}catch{}
  }
 }
 return {status:'ok',profiles:[...new Map(profiles.map(x=>[x.url,x])).values()],web_results:items.slice(0,8)};
}

export function crossValidateIdentity({name,wikidata=[],musicbrainz=[],braveProfiles=[],localProfiles=[]}={}){
 const byNet=new Map();
 const add=(network,url,origin)=>{
  const k=`${network}|${url.toLowerCase()}`;
  const cur=byNet.get(k)??{network,url,sources:[],confidence:'single_source',verified_cross_source:false};
  if(!cur.sources.includes(origin))cur.sources.push(origin);
  cur.verified_cross_source=cur.sources.length>=2;
  cur.confidence=cur.sources.length>=2?'high_cross_validated':origin==='wikidata-cc0'||origin==='musicbrainz-cc0'||origin==='radar-catalog'?'catalog_indexed':'search_indexed';
  byNet.set(k,cur);
 };
 for(const w of wikidata)for(const p of w.profiles??[])add(p.network,p.url,WIKI);
 for(const m of musicbrainz)for(const p of m.profiles??[])add(p.network,p.url,MB);
 for(const b of braveProfiles)add(b.network,b.url,BRAVE);
 for(const lp of localProfiles)if(lp?.network&&lp?.url)add(lp.network,lp.url,lp.source||'radar-catalog');
 const profiles=[...byNet.values()];
 const networksCovered=['Instagram','YouTube','Spotify','Deezer','TikTok'].map(net=>({
  network:net,
  located:profiles.some(p=>p.network===net),
  profiles:profiles.filter(p=>p.network===net),
  capabilities:FREE_MOTOR_CAPABILITIES[net]
 }));
 return {artist:name,profiles,networks:networksCovered,crossValidatedCount:profiles.filter(p=>p.verified_cross_source).length};
}

export async function globalSearch(db,radar,query,{fetcher=fetch,includeMusicBrainzLive=false,braveKey=process.env.BRAVE_SEARCH_API_KEY,instagramLookup=null}={}){
 const rawQ=queryText(query);
 const igDirectHandleMatch=/^@([A-Za-z0-9_.]{2,30})$/.exec(rawQ)||/instagram\.com\/@?([A-Za-z0-9_.]{2,30})(?:[/?#]|$)/i.exec(rawQ);
 let q=rawQ;
 let instagramDirect=null;
 const canQueryIg=Boolean(instagramLookup)||(fetcher===fetch&&getInstagramOAuthPublicStatus().readyForCollection);
 if(igDirectHandleMatch?.[1]&&canQueryIg){
  const handle=igDirectHandleMatch[1].toLowerCase();
  try{
   const bd=instagramLookup?await instagramLookup(handle):await fetchInstagramBusinessDiscovery(handle,{fetcher,trackQuota:true});
   if(bd&&Number.isFinite(Number(bd.followersCount))){
    const cleanUser=String(bd.username||handle).replace(/^@+/,'');
    instagramDirect={
     username:cleanUser,
     name:String(bd.name||`@${cleanUser}`).trim(),
     followersCount:Number(bd.followersCount),
     mediaCount:Number.isFinite(Number(bd.mediaCount))?Number(bd.mediaCount):null,
     url:`https://instagram.com/${cleanUser}`,
     source:bd.source||'Meta Graph API v21.0 (Business Discovery)'
    };
    if(instagramDirect.name&&!instagramDirect.name.startsWith('@')&&instagramDirect.name.length>=2){
     q=instagramDirect.name;
    }else{
     q=cleanUser;
    }
   }
  }catch{}
 }
 const candidates=local(db,"SELECT id,name,status FROM candidates WHERE status!='rejected'",q);const registered=local(radar,'SELECT id,name FROM talents WHERE blocked=0',q);
 const localProfiles=[];
 if(instagramDirect){
  localProfiles.push({network:'Instagram',url:instagramDirect.url,source:'instagram-business-discovery'});
 }
 if(radar&&registered.length){
  try{
   // Só herda perfis de artista do Radar com nome IGUAL ao buscado (ex.: "Jão" não pode herdar os perfis de "Adriana Varejão")
   for(const reg of registered.filter(r=>sameArtistName(r.name,q)).slice(0,1)){
    for(const row of radar.prepare('SELECT network,url FROM commercial_accounts WHERE talent_id=?').all(reg.id))localProfiles.push({...row,source:'radar-catalog'});
   }
  }catch{}
 }
 if(db&&candidates.length){
  try{
   for(const cand of candidates.filter(c=>sameArtistName(c.name,q)).slice(0,1)){
    for(const row of db.prepare('SELECT network,url FROM profiles WHERE candidate_id=?').all(cand.id))localProfiles.push({...row,source:'discovery-candidate'});
   }
  }catch{}
 }
 const result={query:rawQ,resolvedQuery:q,instagramDirect,registered,candidates,external:[],musicbrainz:[],brave:{status:'not_configured',profiles:[],web_results:[]},crossValidation:null,capabilities:FREE_MOTOR_CAPABILITIES,sources:{local:'ok',wikidata:'not_run',musicbrainz:'not_imported',brave:'not_configured',instagram:instagramDirect?'ok':'not_run'},coverage:'partial'};
 const configured=db.prepare('SELECT enabled FROM sources WHERE id=?').get(WIKI);
 if(db.prepare('SELECT 1 FROM sources WHERE id=? AND enabled=1').get(MB))result.sources.musicbrainz='local_index';
 if(configured&&!configured.enabled){result.sources.wikidata='disabled';return result;}
 try{
  const ids=[];
  const cleanSearch=q.normalize('NFD').replace(/\p{M}/gu,'');
  const searchVariants=[...new Set([q,cleanSearch])];
  for(const language of ['pt','en']){
   const d=await api({action:'wbsearchentities',search:q,language,uselang:language,type:'item',limit:'15'},fetcher);
   if(!Array.isArray(d.search))throw Error('Resposta inválida');
   ids.push(...d.search.map(x=>x.id).filter(qid));
  }
  if(!ids.length&&searchVariants.length>1){
   for(const language of ['pt','en']){
    const d=await api({action:'wbsearchentities',search:cleanSearch,language,uselang:language,type:'item',limit:'15'},fetcher);
    if(Array.isArray(d.search))ids.push(...d.search.map(x=>x.id).filter(qid));
   }
  }
  const list=await entities([...new Set(ids)],fetcher);
  result.external=list.map(x=>({...x,candidate_id:db.prepare('SELECT id FROM candidates WHERE id=?').get(hash(WIKI,x.external_id))?.id??null}));
  result.sources.wikidata='ok';
 }catch{result.sources.wikidata='unavailable';}
 if(includeMusicBrainzLive){
  try{
   const mbList=await searchMusicBrainzLive(q,{fetcher});
   result.musicbrainz=mbList.map(x=>({...x,candidate_id:db.prepare('SELECT id FROM candidates WHERE id=?').get(hash(MB,x.external_id))?.id??null}));
   result.sources.musicbrainz=result.sources.musicbrainz==='local_index'?'local_and_api':'api_ok';
  }catch{
   if(result.sources.musicbrainz!=='local_index')result.sources.musicbrainz='unavailable';
  }
 }
 if(braveKey&&typeof braveKey==='string'&&braveKey.trim()){
  try{
   result.brave=await searchBraveProfiles(q,{key:braveKey,fetcher});
   result.sources.brave='ok';
  }catch{
   result.sources.brave='unavailable';
  }
 }
 const ytKey=process.env.YOUTUBE_API_KEY;
 if(ytKey&&typeof ytKey==='string'&&ytKey.trim()&&fetcher===fetch){
  try{
   const ytUrl=new URL('https://www.googleapis.com/youtube/v3/search');
   ytUrl.search=new URLSearchParams({part:'snippet',type:'channel',q,relevanceLanguage:'pt',maxResults:'5',key:ytKey.trim()});
   const yr=await fetcher(ytUrl,{headers:{'X-Goog-Api-Key':ytKey.trim()},signal:AbortSignal.timeout(8000),redirect:'error'});
   if(yr.ok){
    const yd=await yr.json();
    if(Array.isArray(yd.items)){
     result.youtubeChannels=yd.items
      .filter(x=>/^UC[A-Za-z0-9_-]{22}$/.test(x.id?.channelId??''))
      .map(x=>({network:'YouTube',id:x.id.channelId,title:x.snippet?.title??'',url:'https://youtube.com/channel/'+x.id.channelId,source:'youtube-api-search'}));
     for(const ch of result.youtubeChannels)localProfiles.push({network:'YouTube',url:ch.url,source:'youtube-api-search'});
    }
   }
  }catch{}
 }
   if(!result.youtubeChannels?.length&&fetcher===fetch){try{const ytHtml=await fetcher(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAg%253D%253D`,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'},signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.text():'');const mUc=/"channelId":"(UC[A-Za-z0-9_-]{22})"/i.exec(ytHtml);if(mUc?.[1]){const url=`https://youtube.com/channel/${mUc[1]}`;result.youtubeChannels=[{network:'YouTube',id:mUc[1],title:q,url,source:'youtube-web-channel'}];localProfiles.push({network:'YouTube',url,source:'youtube-web-channel'});}}catch{}}
   if(fetcher===fetch){
    try{
     const dzRes=await searchDeezerSimpleApi(q,{index:0,limit:5,output:'json',fetcher});
     if(dzRes?.artists?.length){
      result.deezerArtists=dzRes.artists;
      result.sources.deezer='ok';
      const bestDz=dzRes.artists.find(a=>sameArtistName(a.name,q))||null;
      if(bestDz)localProfiles.push({network:'Deezer',url:bestDz.url,source:'deezer-simple-api'});
     }
    }catch{
     result.sources.deezer='unavailable';
    }
   }
   // Se ainda não encontramos perfil do Instagram e o Meta Graph API está ativo, testa o @handle provável do nome buscado
   const hasIgAlready=localProfiles.some(p=>p.network==='Instagram')||result.external.some(e=>(e.profiles||[]).some(p=>p.network==='Instagram'))||result.brave.profiles.some(p=>p.network==='Instagram');
   if(!instagramDirect&&!hasIgAlready&&canQueryIg){
    const slug=norm(q).replace(/\s+/g,'');
    if(slug.length>=4&&slug.length<=30){
     try{
      const bd=instagramLookup?await instagramLookup(slug):await fetchInstagramBusinessDiscovery(slug,{fetcher,trackQuota:true});
      const bdNorm=norm(bd?.name||'');
      const qNorm=norm(q);
      if(bd&&Number.isFinite(Number(bd.followersCount))&&sameArtistName(bdNorm,qNorm)){
       const cleanUser=String(bd.username||slug).replace(/^@+/,'');
       instagramDirect={
        username:cleanUser,
        name:String(bd.name||q).trim(),
        followersCount:Number(bd.followersCount),
        mediaCount:Number.isFinite(Number(bd.mediaCount))?Number(bd.mediaCount):null,
        url:`https://instagram.com/${cleanUser}`,
        source:bd.source||'Meta Graph API v21.0 (Business Discovery)'
       };
       result.instagramDirect=instagramDirect;
       result.sources.instagram='ok';
       localProfiles.push({network:'Instagram',url:instagramDirect.url,source:'instagram-business-discovery'});
      }
     }catch{}
    }
   }
   if(instagramDirect){
    const igCard={
     external_id:`ig:${instagramDirect.username}`,
     name:instagramDirect.name,
     country:'BR',
     description:`Instagram Oficial @${instagramDirect.username} · ${Number(instagramDirect.followersCount).toLocaleString('pt-BR')} seguidores verificados (Meta Graph API)`,
     evidence_url:instagramDirect.url,
     profiles:[{network:'Instagram',url:instagramDirect.url,observations:[{metric:'followers',value:instagramDirect.followersCount}]}],
     state:'pending_identity',
     source:'instagram-business-discovery',
     candidate_id:null
    };
    result.external=[igCard,...result.external];
   }
   result.crossValidation=crossValidateIdentity({name:q,wikidata:result.external,musicbrainz:result.musicbrainz,braveProfiles:result.brave.profiles,localProfiles});
 return result;
}
export async function saveWikidata(db,id,{fetcher=fetch}={}){if(!qid(id))throw Error('Identificador Wikidata inválido');const [row]=await entities([id],fetcher);if(!row)throw Error('Entidade não elegível');source(db,WIKI);const candidateId=hash(WIKI,id);const prior=db.prepare('SELECT id FROM candidates WHERE id=?').get(candidateId);if(prior)return detail(db,candidateId); // não alterar perfil anterior sem revisão
// Perfis são apenas vínculos observados e continuam pendentes. Não registrar métricas.
ingest(db,WIKI,[row]);return detail(db,candidateId);}
export async function saveMusicBrainz(db,id,{fetcher=fetch}={}){if(!mbid(id))throw Error('Identificador MusicBrainz inválido');const row=await lookupMusicBrainzArtist(id,{fetcher});source(db,MB);const candidateId=hash(MB,row.external_id);const prior=db.prepare('SELECT id FROM candidates WHERE id=?').get(candidateId);if(prior)return detail(db,candidateId);ingest(db,MB,[row]);return detail(db,candidateId);}
export async function importMusicBrainz(db,lines,{country='BR',limit=100000}={}){if(country!==''&&!/^[A-Z]{2}$/.test(country))throw Error('País inválido');if(!Number.isInteger(limit)||limit<1||limit>1000000)throw Error('Limite inválido');source(db,MB);let scanned=0,matched=0,created=0,skipped=0,batch=[];const flush=()=>{if(batch.length){created+=ingest(db,MB,batch);batch=[];}};for await(const line of lines){if(!line.trim())continue;scanned++;if(line.length>8_000_000){skipped++;continue;}let a;try{a=JSON.parse(line)}catch{skipped++;continue;}if(!mbid(a.id)||typeof a.name!=='string'||!a.name.trim()||a.name.length>500){skipped++;continue;}if(country&&a.country!==country)continue;matched++;const id=a.id.toLowerCase();if(!db.prepare('SELECT id FROM candidates WHERE id=?').get(hash(MB,id)))batch.push({external_id:id,name:a.name,evidence_url:'https://musicbrainz.org/artist/'+id});if(batch.length>=500)flush();if(matched>=limit)break;}flush();return {scanned,matched,created,skipped,country:country||'all',limit,coverage:'partial'};}
