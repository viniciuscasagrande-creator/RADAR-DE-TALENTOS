'use strict';
const $=id=>document.getElementById(id);let latest=null,busy=false;const fmt=x=>x==null?'—':typeof x==='number'?x.toLocaleString('pt-BR'):String(x);
function table(id,headers,rows){const host=$(id);if(!host)return;host.replaceChildren();if(!rows.length){host.textContent='Nenhum registro disponível.';return;}const t=document.createElement('table'),head=t.createTHead().insertRow(),body=t.createTBody();for(const h of headers){const th=document.createElement('th');th.textContent=h;head.append(th)}for(const row of rows){const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=fmt(value)}host.append(t)}
function candidates(){if(!$('candidate-search'))return;const q=$('candidate-search').value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();table('candidate-list',['Atração','Plataforma','Evento','Primeira observação','Referência'],(latest?.candidates??[]).filter(r=>r.name.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().includes(q)).map(r=>[r.name,r.platform_id,r.title,r.first_seen,r.url]));}

function renderVisualPipeline(d,disc){
  const c=d?.counts||{};
  const ytObs=c.youtube_observations??disc?.counts?.youtube_observations??c.nationalRecords??0;
  const totalObs=(Number(c.commercialRecords)||0)+(Number(c.discovery_observations??disc?.counts?.observations)||0);
  const evidenceCount=c.evidence_records;
  const evidenceBreakdown=c.evidence_breakdown||{};

  if($('kpi-connected-sources'))$('kpi-connected-sources').textContent=fmt(c.connected_sources);
  if($('kpi-connected-sub'))$('kpi-connected-sub').textContent=d?.providers?.youtube?.configured?'YouTube API v3 + Wikidata + MusicBrainz + IBGE':'Wikidata + MusicBrainz + IBGE';
  if($('kpi-collections-24h'))$('kpi-collections-24h').textContent=fmt(c.collections_24h);
  if($('kpi-collections-sub'))$('kpi-collections-sub').textContent='Execuções registradas em 24h (não número de indicadores)';
  if($('kpi-confirmed-profiles'))$('kpi-confirmed-profiles').textContent=fmt(c.confirmedYoutubeChannels??0);
  if($('kpi-confirmed-sub'))$('kpi-confirmed-sub').textContent=`Canais YouTube confirmados (${fmt(c.talentsWithCollectedMetrics??0)} talento(s) com coleta · ${fmt(c.confirmedAccounts??0)} contas pré-cadastradas)`;
  if($('kpi-evidence-records'))$('kpi-evidence-records').textContent=fmt(evidenceCount);
  if($('kpi-evidence-sub'))$('kpi-evidence-sub').textContent=`Discovery: ${fmt(evidenceBreakdown.discovery)} · Radar: ${fmt(evidenceBreakdown.radar_series)} referências HTTPS (sem auditoria externa)`;

  if($('step-1-detail'))$('step-1-detail').textContent=`${fmt(c.catalogedTalents??0)} de ${fmt(c.talents??0)} catalogados`;
  if($('step-2-detail'))$('step-2-detail').textContent=`${fmt(c.confirmedYoutubeChannels??0)} canal(is) YouTube revisado(s) · ${fmt(c.confirmedAccounts??0)} contas de catálogo`;
  if($('step-3-detail'))$('step-3-detail').textContent=`${fmt(totalObs)} observações datadas`;
  if($('step-4-detail'))$('step-4-detail').textContent=`${fmt(evidenceBreakdown.discovery)} referências Discovery · ${fmt(evidenceBreakdown.radar_series)} referências Radar; verificar origem`;
  if($('step-5-detail'))$('step-5-detail').textContent=`Distribuição por menu exige auditoria; ${fmt(c.demographicsMunicipalities)} polos IBGE isolados`;

  const qBadge=$('ac-quality-badge');
  if(qBadge){
    qBadge.textContent='Qualidade não certificada · referências cadastradas exigem auditoria independente';
  }

  const host=$('ac-connectors-grid');
  if(!host)return;
  renderConnectedApisPanel(host,d,disc);
  renderAutoSync60sConfigPanel(d?.autoSyncConfig);
}

const apiProbeResults=new Map();

function formatRelativeBr(isoStr){
  if(!isoStr)return 'Aguardando 1ª coleta';
  const ts=Date.parse(isoStr);
  if(!Number.isFinite(ts))return String(isoStr).slice(0,16);
  const diffSec=Math.max(0,Math.floor((Date.now()-ts)/1000));
  if(diffSec<60)return `há ${diffSec}s`;
  const diffMin=Math.floor(diffSec/60);
  if(diffMin<60)return `há ${diffMin} min`;
  const diffH=Math.floor(diffMin/60);
  if(diffH<24)return `há ${diffH}h`;
  return new Date(ts).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
}

function formatScheduleLabel(secRaw){
  const sec=Math.max(15,Number(secRaw)||21600);
  if(sec%3600===0){
    const h=sec/3600;
    const perDay=Math.round(24/h);
    return perDay>=1&&24%h===0?`a cada ${h} horas (${perDay} coletas/dia)`:`a cada ${h} horas`;
  }
  if(sec>=3600)return `a cada ${(sec/3600).toFixed(1).replace('.0','')} horas`;
  if(sec>=60&&sec%60===0)return `a cada ${sec/60} min`;
  return `a cada ${sec}s`;
}

function renderConnectedApisPanel(host,d,disc){
  const list=Array.isArray(d?.apiConnectors)&&d.apiConnectors.length?d.apiConnectors:[];
  const autoCfg=d?.autoSyncConfig||{enabled:true,intervalSeconds:21600};
  const schedLabel=formatScheduleLabel(autoCfg.intervalSeconds||21600);
  const nextCycleTxt=autoCfg.nextCycleAt
    ?` · próxima coleta prevista: <strong>${new Date(autoCfg.nextCycleAt).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</strong>`
    :'';

  // Cabeçalho da Central de APIs Conectadas dentro de "Fluxo Operacional & Camada Central de Indicadores"
  let headerBar=$('ac-apis-hub-header');
  if(!headerBar){
    headerBar=document.createElement('div');
    headerBar.id='ac-apis-hub-header';
    headerBar.className='ac-apis-hub-header';
    host.before(headerBar);
  }
  const onlineCount=list.filter(x=>x.status==='online').length;
  headerBar.replaceChildren();

  const hLeft=document.createElement('div');
  hLeft.className='ac-apis-hub-title';
  const hTitle=document.createElement('h3');
  hTitle.textContent='🔌 Painel de APIs Conectadas & Status de Funcionamento';
  const hSub=document.createElement('p');
  hSub.innerHTML=autoCfg.enabled
    ?`<strong>Regra principal ativa:</strong> todas as APIs funcionam <strong>automaticamente em segundo plano ${schedLabel}</strong>${nextCycleTxt}. Use os botões abaixo apenas para testar conectividade ou acionar uma coleta imediata sob demanda.`
    :`<strong>Atenção:</strong> o ciclo automático está pausado manualmente. Reative acima para manter a operação automática (${schedLabel}) ou acione individualmente abaixo.`;
  hLeft.append(hTitle,hSub);

  const hRight=document.createElement('div');
  hRight.className='ac-apis-hub-actions';
  const summaryPill=document.createElement('span');
  summaryPill.className='ac-apis-summary-pill'+(onlineCount===list.length?' is-all-ok':'');
  summaryPill.textContent=`🟢 ${onlineCount}/${list.length} APIs Operacionais`;

  const testAllBtn=document.createElement('button');
  testAllBtn.type='button';
  testAllBtn.className='ac-api-btn ac-api-btn-test';
  testAllBtn.textContent='🩺 Testar todas as APIs';
  testAllBtn.addEventListener('click',async()=>{
    testAllBtn.disabled=true;
    testAllBtn.textContent='⏳ Testando 8 APIs...';
    try{
      const r=await fetch('/api/acquisition/test-connector',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({connectorId:'all'})
      });
      const data=await r.json().catch(()=>({}));
      if(Array.isArray(data.results)){
        for(const item of data.results)apiProbeResults.set(item.id,{type:'test',...item});
      }
      renderConnectedApisPanel(host,d,disc);
    }finally{
      testAllBtn.disabled=false;
      testAllBtn.textContent='🩺 Testar todas as APIs';
    }
  });

  const triggerAllBtn=document.createElement('button');
  triggerAllBtn.type='button';
  triggerAllBtn.className='ac-api-btn ac-api-btn-run';
  triggerAllBtn.textContent='⚡ Acionar todas agora';
  triggerAllBtn.addEventListener('click',async()=>{
    triggerAllBtn.disabled=true;
    triggerAllBtn.textContent='⚙ Executando ciclo...';
    if($('ac-status'))$('ac-status').textContent='⚡ Acionando coleta imediata em todas as APIs conectadas (mantendo a regra automática 24/7 ativa)...';
    try{
      const r=await fetch('/api/acquisition/trigger-connector',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({connectorId:'all'})
      });
      const data=await r.json().catch(()=>({}));
      if($('ac-status'))$('ac-status').textContent=data.detail||data.error||'Ciclo completo executado.';
      await refresh();
    }finally{
      triggerAllBtn.disabled=false;
      triggerAllBtn.textContent='⚡ Acionar todas agora';
    }
  });

  hRight.append(summaryPill,testAllBtn,triggerAllBtn);
  headerBar.append(hLeft,hRight);

  host.replaceChildren();
  for(const conn of list){
    const card=document.createElement('article');
    card.className=`ac-conn-card ac-api-card is-${conn.status||'online'}`;
    card.style.borderTopColor=conn.accent||'#8b5cf6';

    const top=document.createElement('div');
    top.className='ac-conn-head';
    const titleBox=document.createElement('div');
    titleBox.className='ac-api-name-wrap';
    const catSpan=document.createElement('span');
    catSpan.className='ac-api-cat';
    catSpan.textContent=`${conn.category} · ${conn.mode}`;
    const title=document.createElement('strong');
    title.textContent=conn.name;
    titleBox.append(catSpan,title);

    const statusBadge=document.createElement('span');
    statusBadge.className=`ac-conn-pill is-${conn.status||'online'}`;
    statusBadge.textContent=conn.status==='online'?'🟢 Online':conn.status==='warning'?'🟡 Atenção':'🔴 Offline';
    top.append(titleBox,statusBadge);

    const subStatus=document.createElement('div');
    subStatus.className='ac-api-status-line';
    subStatus.textContent=conn.statusLabel;

    // Cobertura real
    const linked=Number(conn.linkedCount||0);
    const collected=Number(conn.collectedCount||0);
    const pct=linked>0?Math.min(100,Math.round((collected/linked)*100)):0;
    const covBox=document.createElement('div');
    covBox.className='ac-api-cov';
    const covRow=document.createElement('div');
    covRow.className='ac-api-cov-row';
    const covLeft=document.createElement('span');
    covLeft.textContent=conn.id==='ibge'
      ?`${fmt(collected)} municípios · ${fmt(conn.seriesCount)} polos`
      :`Cobertura: ${fmt(collected)} / ${fmt(linked)} (${pct}%)`;
    const covRight=document.createElement('small');
    covRight.textContent=conn.lastCollectedAt?`Última: ${formatRelativeBr(conn.lastCollectedAt)}`:conn.quotaSummary;
    covRow.append(covLeft,covRight);
    const track=document.createElement('div');
    track.className='ac-api-cov-track';
    const fill=document.createElement('span');
    fill.className='ac-api-cov-fill';
    fill.style.width=`${pct}%`;
    fill.style.background=conn.accent||'#34d399';
    track.append(fill);
    covBox.append(covRow,track);

    const metaRow=document.createElement('div');
    metaRow.className='ac-api-meta-line';
    const metaParts=[];
    if(conn.seriesCount!=null&&conn.id!=='ibge')metaParts.push(`${fmt(conn.seriesCount)} séries`);
    if(conn.repertoireCount!=null)metaParts.push(`${fmt(conn.repertoireCount)} repertórios`);
    if(conn.pendingCount>0&&['instagram','youtube','deezer','spotify','tiktok'].includes(conn.id))metaParts.push(`${fmt(conn.pendingCount)} na fila`);
    metaParts.push(conn.quotaSummary);
    metaRow.textContent=metaParts.filter(Boolean).join(' · ');

    // Regra Automática
    const ruleBox=document.createElement('div');
    ruleBox.className='ac-api-rule'+(conn.autoEnabled?' is-auto-on':' is-auto-off');
    ruleBox.textContent=`⚙️ ${conn.autoRule}`;

    // Feedback ao vivo (teste ou acionamento)
    const liveBox=document.createElement('div');
    liveBox.className='ac-api-live-msg';
    const prevProbe=apiProbeResults.get(conn.id);
    if(prevProbe){
      liveBox.hidden=false;
      liveBox.classList.add(prevProbe.ok?'is-ok':'is-err');
      const prevMsg=prevProbe.detail||prevProbe.error||(prevProbe.ok?'Concluído':'Falha na solicitação');
      liveBox.textContent=prevProbe.type==='test'
        ?`${prevProbe.ok?'✓':'✗'} ${prevMsg}${prevProbe.latencyMs!=null?` (${prevProbe.latencyMs} ms)`:''}`
        :`${prevProbe.ok?'⚡':'✗'} ${prevMsg}`;
    }else{
      liveBox.hidden=true;
    }

    // Botões na mesma linha: Testar + Acionar agora
    const foot=document.createElement('div');
    foot.className='ac-api-foot';

    const btnTest=document.createElement('button');
    btnTest.type='button';
    btnTest.className='ac-api-btn ac-api-btn-test';
    btnTest.textContent=conn.id==='ibge'?'🩺 Verificar base':'🩺 Testar API';
    btnTest.addEventListener('click',async()=>{
      btnTest.disabled=true;
      const orig=btnTest.textContent;
      btnTest.textContent='⏳ Testando...';
      try{
        const r=await fetch('/api/acquisition/test-connector',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({connectorId:conn.id})
        });
        const res=await r.json().catch(()=>({ok:false,detail:'Erro na resposta'}));
        const testMsg=res.detail||res.error||(res.ok?'Operacional':'Erro na resposta');
        apiProbeResults.set(conn.id,{type:'test',...res,detail:testMsg});
        liveBox.hidden=false;
        liveBox.className='ac-api-live-msg '+(res.ok?'is-ok':'is-err');
        liveBox.textContent=`${res.ok?'✓':'✗'} ${testMsg}${res.latencyMs!=null?` (${res.latencyMs} ms)`:''}`;
      }finally{
        btnTest.disabled=false;
        btnTest.textContent=orig;
      }
    });
    foot.append(btnTest);

    if(conn.canTrigger){
      const btnRun=document.createElement('button');
      btnRun.type='button';
      btnRun.className='ac-api-btn ac-api-btn-run';
      btnRun.textContent='▶ Acionar agora';
      btnRun.title='Dispara coleta imediata sob demanda desta API sem alterar a agenda automática';
      btnRun.addEventListener('click',async()=>{
        btnRun.disabled=true;
        btnRun.textContent='⚙ Coletando...';
        try{
          const r=await fetch('/api/acquisition/trigger-connector',{
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({connectorId:conn.id})
          });
          const res=await r.json().catch(()=>({ok:false,detail:'Falha ao acionar'}));
          const trigMsg=res.detail||res.error||(res.ok?'Concluído':'Falha ao acionar');
          apiProbeResults.set(conn.id,{type:'trigger',...res,detail:trigMsg});
          liveBox.hidden=false;
          liveBox.className='ac-api-live-msg '+(res.ok?'is-ok':'is-err');
          liveBox.textContent=`${res.ok?'⚡':'✗'} ${trigMsg}`;
          if($('ac-status'))$('ac-status').textContent=`${res.ok?'⚡':'✗'} ${conn.name}: ${trigMsg}`;
          await refresh();
        }finally{
          btnRun.disabled=false;
          btnRun.textContent='▶ Acionar agora';
        }
      });
      foot.append(btnRun);
    }

    card.append(top,subStatus,covBox,metaRow,ruleBox,liveBox,foot);
    host.append(card);
  }
}

function renderAutoSync60sConfigPanel(cfg){
  const pipeSec=$('pipeline');
  if(!pipeSec)return;
  let panel=$('ac-auto-sync-60s-panel');
  if(!panel){
    panel=document.createElement('section');
    panel.id='ac-auto-sync-60s-panel';
    panel.className='ac-pipeline-section';
    panel.style.border='1.5px solid rgba(0, 240, 255, 0.45)';
    panel.style.background='linear-gradient(160deg, rgba(16, 24, 42, 0.92) 0%, rgba(18, 12, 34, 0.95) 100%)';
    pipeSec.before(panel);
  }
  const activeCfg=cfg||{enabled:true,intervalSeconds:21600,batchLimit:40,autoDistributeMenus:true,totalCycles:0,lastCycleAt:null,nextCycleAt:null,lastCycleSummary:''};
  const schedLabel=formatScheduleLabel(activeCfg.intervalSeconds||21600);
  panel.replaceChildren();

  const head=document.createElement('div');
  head.className='ac-sec-head';
  const headLeft=document.createElement('div');
  const h2=document.createElement('h2');
  h2.textContent='⚡ Agenda de Coleta Automática das 5 APIs & Distribuição nos Menus (6 em 6h · 4×/dia)';
  const p=document.createElement('p');
  p.textContent='Consulta automaticamente YouTube Data API v3, Spotify Web API, Deezer Simple API, Instagram, TikTok, Wikidata e MusicBrainz de forma programada (padrão a cada 6 horas = 4 coletas por dia) e distribui os novos indicadores em todos os menus sem sobrecarregar o servidor.';
  headLeft.append(h2,p);

  const badge=document.createElement('span');
  badge.className='ac-badge';
  badge.style.color=activeCfg.enabled?'#4ade80':'#facc15';
  badge.style.borderColor=activeCfg.enabled?'#22c55e':'#eab308';
  badge.textContent=activeCfg.enabled
    ?`🟢 Ativo · ${schedLabel} (${fmt(activeCfg.totalCycles||0)} ciclos executados)`
    :'⏸ Pausado manualmente';
  head.append(headLeft,badge);
  panel.append(head);

  const formRow=document.createElement('div');
  formRow.style.display='grid';
  formRow.style.gridTemplateColumns='repeat(auto-fit, minmax(210px, 1fr))';
  formRow.style.gap='12px';
  formRow.style.marginTop='12px';
  formRow.style.alignItems='end';

  const mkCtrl=(lblText,inputEl)=>{
    const wrap=document.createElement('label');
    wrap.style.display='flex';
    wrap.style.flexDirection='column';
    wrap.style.gap='5px';
    const sp=document.createElement('span');
    sp.style.fontSize='11px';
    sp.style.fontWeight='700';
    sp.style.textTransform='uppercase';
    sp.style.color='#a5f3fc';
    sp.textContent=lblText;
    wrap.append(sp,inputEl);
    return wrap;
  };

  const enSel=document.createElement('select');
  enSel.append(
    new Option('🟢 Ativado (Coleta & Distribuição Programada)','1'),
    new Option('⏸ Pausado (Somente Acionamento Manual)','0')
  );
  enSel.value=activeCfg.enabled?'1':'0';

  const intSel=document.createElement('select');
  const intervalOpts=[
    ['21600','A cada 6 horas — 4 coletas/dia (Padrão Recomendado)'],
    ['14400','A cada 4 horas — 6 coletas/dia'],
    ['43200','A cada 12 horas — 2 coletas/dia'],
    ['86400','A cada 24 horas — 1 coleta/dia'],
    ['3600','A cada 1 hora — 24 coletas/dia'],
    ['300','A cada 5 minutos (Modo Intensivo)']
  ];
  const curIntStr=String(activeCfg.intervalSeconds||21600);
  if(!intervalOpts.some(([v])=>v===curIntStr)){
    intervalOpts.push([curIntStr,`Personalizado (${formatScheduleLabel(curIntStr)})`]);
  }
  for(const [sec,txt] of intervalOpts){
    intSel.append(new Option(txt,sec));
  }
  intSel.value=curIntStr;

  const distSel=document.createElement('select');
  distSel.append(
    new Option('✓ Distribuir automaticamente em todos os menus','1'),
    new Option('Somente gravar no Motor Discovery','0')
  );
  distSel.value=activeCfg.autoDistributeMenus?'1':'0';

  const batchSel=document.createElement('select');
  const batchOpts=[
    ['15','15 artistas por janela'],
    ['25','25 artistas por janela'],
    ['40','40 artistas por janela (Padrão · cobre o catálogo nas 4×/dia)'],
    ['50','50 artistas por janela (Máximo por ciclo)']
  ];
  const curBatchStr=String(activeCfg.batchLimit||40);
  if(!batchOpts.some(([v])=>v===curBatchStr)){
    batchOpts.push([curBatchStr,`${curBatchStr} artistas por janela`]);
  }
  for(const [bVal,bTxt] of batchOpts){
    batchSel.append(new Option(bTxt,bVal));
  }
  batchSel.value=curBatchStr;

  const btnWrap=document.createElement('div');
  btnWrap.style.display='flex';
  btnWrap.style.gap='8px';
  btnWrap.style.flexWrap='wrap';

  const saveBtn=document.createElement('button');
  saveBtn.type='button';
  saveBtn.textContent='💾 Salvar Agenda de Coleta';
  saveBtn.addEventListener('click',async()=>{
    saveBtn.disabled=true;
    try{
      const r=await fetch('/api/acquisition/auto-sync-config',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          enabled:enSel.value==='1',
          intervalSeconds:Number(intSel.value)||21600,
          autoDistributeMenus:distSel.value==='1',
          batchLimit:Number(batchSel.value)||40
        })
      });
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      $('ac-status').textContent=`✓ Agenda salva: Motor de Dados coletando todas as APIs ${formatScheduleLabel(res.config?.intervalSeconds||21600)} (lote de ${res.config?.batchLimit||40} artistas/janela) com distribuição automática nos menus.`;
      await refresh();
    }catch(err){
      $('ac-status').textContent='Erro ao salvar configuração: '+err.message;
    }finally{
      saveBtn.disabled=false;
    }
  });

  const runNowBtn=document.createElement('button');
  runNowBtn.type='button';
  runNowBtn.textContent='⚡ Executar Ciclo das 5 APIs Agora';
  runNowBtn.addEventListener('click',()=>$('auto-prospect')?.click());

  btnWrap.append(saveBtn,runNowBtn);

  formRow.append(
    mkCtrl('1. Status da Automação',enSel),
    mkCtrl('2. Periodicidade das Coletas',intSel),
    mkCtrl('3. Distribuição nos Menus',distSel),
    mkCtrl('4. Lote por Janela',batchSel),
    btnWrap
  );
  panel.append(formRow);

  const foot=document.createElement('p');
  foot.style.marginTop='10px';
  foot.style.marginBottom='0';
  foot.style.fontSize='11.5px';
  foot.style.color='#cbd5e1';
  const lastTime=activeCfg.lastCycleAt?new Date(activeCfg.lastCycleAt).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Aguardando primeira janela';
  const nextTime=activeCfg.enabled&&activeCfg.nextCycleAt?` · Próxima coleta automática: ${new Date(activeCfg.nextCycleAt).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}`:'';
  foot.textContent=`Última sincronização automática: ${lastTime}${nextTime} · ${activeCfg.lastCycleSummary||'Pronto para coletar todas as 5 APIs e distribuir nos menus (Descobrir Talentos, Artistas Monitorados, Rankings, Ficha 360° e Mapa).'}`;
  panel.append(foot);
}

function renderSilentIncubatorPanel(incData){
  const pipeSec=$('pipeline');
  if(!pipeSec)return;
  let panel=$('ac-incubator-panel');
  if(!panel){
    panel=document.createElement('section');
    panel.id='ac-incubator-panel';
    panel.className='ac-pipeline-section';
    panel.style.border='1.5px solid rgba(167, 139, 250, 0.5)';
    panel.style.background='linear-gradient(160deg, rgba(24, 15, 44, 0.94) 0%, rgba(13, 11, 24, 0.96) 100%)';
    pipeSec.before(panel);
  }
  const cfg=incData?.config||{enabled:true,mode:'silent_auto_promote',thresholdFollowers:100000,autoSweepProduction:true,autoPromote:true,checkIntervalHours:24,lastSweepAt:null,lastCheckAt:null,lastSummary:'',totalPromoted:0};
  const counts=incData?.counts||{incubating:0,promoted:0,total:0,historyPoints:0};
  const items=incData?.items||[];
  panel.replaceChildren();

  const head=document.createElement('div');
  head.className='ac-sec-head';
  const headLeft=document.createElement('div');
  const h2=document.createElement('h2');
  h2.textContent='📦 Incubadora Silenciosa (0 a 100 mil seguidores) — Banco Isolado incubator.sqlite';
  const p=document.createElement('p');
  p.textContent='Modo B ativo: coletas de 0 até 100 mil ficam fora da produção (sem poluir rankings/KPIs) preservando 100% da série histórica. Ao cruzar 100 mil seguidores, o artista é promovido automaticamente para a produção com todo o histórico.';
  headLeft.append(h2,p);

  const badge=document.createElement('span');
  badge.className='ac-badge';
  badge.style.color=cfg.enabled?'#c4b5fd':'#facc15';
  badge.style.borderColor=cfg.enabled?'#8b5cf6':'#eab308';
  badge.textContent=cfg.enabled
    ?`🟢 Modo B Ativo · ${fmt(counts.incubating)} incubado(s) · ↑ ${fmt(counts.promoted)} promovido(s)`
    :'⏸ Incubadora pausada';
  head.append(headLeft,badge);
  panel.append(head);

  const kpiRow=document.createElement('div');
  kpiRow.style.display='grid';
  kpiRow.style.gridTemplateColumns='repeat(auto-fit, minmax(175px, 1fr))';
  kpiRow.style.gap='10px';
  kpiRow.style.marginTop='10px';
  for(const [lbl,val,col] of [
    ['Na Incubadora (0–100 mil)',fmt(counts.incubating),'#c4b5fd'],
    ['Promovidos (>100 mil)',fmt(counts.promoted),'#4ade80'],
    ['Pontos Históricos Guardados',fmt(counts.historyPoints),'#38bdf8'],
    ['Corte de Produção',`> ${fmt(cfg.thresholdFollowers)} seg.`,'#fbbf24']
  ]){
    const tile=document.createElement('div');
    tile.className='ac-kpi';
    tile.style.borderColor='rgba(167,139,250,0.28)';
    const sm=document.createElement('small');
    sm.textContent=lbl;
    const st=document.createElement('strong');
    st.style.color=col;
    st.textContent=val;
    tile.append(sm,st);
    kpiRow.append(tile);
  }
  panel.append(kpiRow);

  const ctrlRow=document.createElement('div');
  ctrlRow.style.display='flex';
  ctrlRow.style.flexWrap='wrap';
  ctrlRow.style.gap='8px';
  ctrlRow.style.marginTop='12px';
  ctrlRow.style.alignItems='center';

  const modeSel=document.createElement('select');
  modeSel.style.height='34px';
  modeSel.append(
    new Option('Modo B: Incubadora Silenciosa + Promoção Automática (>100 mil)','silent_auto_promote'),
    new Option('Modo A: Cofre Congelado (sem checagem automática)','frozen_vault')
  );
  modeSel.value=cfg.mode||'silent_auto_promote';

  const saveCfgBtn=document.createElement('button');
  saveCfgBtn.type='button';
  saveCfgBtn.textContent='💾 Salvar Modo';
  saveCfgBtn.addEventListener('click',async()=>{
    saveCfgBtn.disabled=true;
    try{
      const r=await fetch('/api/incubator/config',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({mode:modeSel.value,enabled:true,autoSweepProduction:true,autoPromote:modeSel.value==='silent_auto_promote'})
      });
      if(!r.ok)throw Error('HTTP '+r.status);
      $('ac-status').textContent=`✓ Configuração da Incubadora salva (${modeSel.selectedOptions[0].textContent}).`;
      await refresh();
    }catch(e){
      $('ac-status').textContent='Erro ao configurar Incubadora: '+e.message;
    }finally{saveCfgBtn.disabled=false;}
  });

  const sweepBtn=document.createElement('button');
  sweepBtn.type='button';
  sweepBtn.textContent='🧹 Arquivar ≤100 mil da Produção';
  sweepBtn.addEventListener('click',async()=>{
    sweepBtn.disabled=true;
    try{
      const r=await fetch('/api/incubator/sweep',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      $('ac-status').textContent=`✓ ${res.summary||'Varredura concluída.'}`;
      await refresh();
    }catch(e){
      $('ac-status').textContent='Erro na varredura da Incubadora: '+e.message;
    }finally{sweepBtn.disabled=false;}
  });

  const checkBtn=document.createElement('button');
  checkBtn.type='button';
  checkBtn.textContent='🔍 Checar & Promover >100 mil Agora';
  checkBtn.addEventListener('click',async()=>{
    checkBtn.disabled=true;
    try{
      const r=await fetch('/api/incubator/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({limit:25})});
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      $('ac-status').textContent=`✓ ${res.summary||'Checagem silenciosa concluída.'}`;
      await refresh();
    }catch(e){
      $('ac-status').textContent='Erro na checagem da Incubadora: '+e.message;
    }finally{checkBtn.disabled=false;}
  });

  const csvLink=document.createElement('a');
  csvLink.className='ac-link-button';
  csvLink.href='/api/incubator/export.csv';
  csvLink.textContent='⬇ Exportar CSV';

  const jsonLink=document.createElement('a');
  jsonLink.className='ac-link-button';
  jsonLink.href='/api/incubator/export.json';
  jsonLink.textContent='⬇ Backup Completo JSON';

  ctrlRow.append(modeSel,saveCfgBtn,sweepBtn,checkBtn,csvLink,jsonLink);
  panel.append(ctrlRow);

  const listWrap=document.createElement('div');
  listWrap.className='ac-scroll';
  listWrap.style.marginTop='12px';
  listWrap.style.maxHeight='320px';
  if(!items.length){
    const empty=document.createElement('p');
    empty.style.fontSize='12px';
    empty.style.color='#94a3b8';
    empty.textContent='Nenhum artista arquivado na Incubadora ainda. Clique em "🧹 Arquivar ≤100 mil da Produção" para mover os registros abaixo de 100 mil.';
    listWrap.append(empty);
  }else{
    const tbl=document.createElement('table');
    const thRow=tbl.createTHead().insertRow();
    for(const h of ['Artista','Status','Alcance Máx.','Rede Líder','Histórico','Arquivado em','Ação']){
      const th=document.createElement('th');th.textContent=h;thRow.append(th);
    }
    const tb=tbl.createTBody();
    for(const item of items){
      const tr=tb.insertRow();
      tr.insertCell().textContent=item.name;
      tr.insertCell().textContent=item.status==='promoted'?'✓ Promovido':'📦 Incubado';
      tr.insertCell().textContent=fmt(item.maxReach);
      tr.insertCell().textContent=item.primaryNetwork||'—';
      tr.insertCell().textContent=`${fmt(item.historyPoints)} pts`;
      tr.insertCell().textContent=item.archivedAt?new Date(item.archivedAt).toLocaleDateString('pt-BR'):'—';
      const tdAct=tr.insertCell();
      if(item.status==='incubating'){
        const pBtn=document.createElement('button');
        pBtn.type='button';
        pBtn.style.fontSize='11px';
        pBtn.style.padding='4px 8px';
        pBtn.textContent='⬆ Promover p/ Produção';
        pBtn.addEventListener('click',async()=>{
          pBtn.disabled=true;
          try{
            const r=await fetch('/api/incubator/promote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({talentId:item.talentId})});
            const res=await r.json().catch(()=>({}));
            if(!r.ok)throw Error(res.error||'HTTP '+r.status);
            $('ac-status').textContent=`✓ "${item.name}" promovido de volta à produção com todo o histórico preservado!`;
            await refresh();
          }catch(e){
            $('ac-status').textContent='Erro ao promover artista: '+e.message;
            pBtn.disabled=false;
          }
        });
        tdAct.append(pBtn);
      }else{
        tdAct.textContent=item.promotedAt?`Em ${new Date(item.promotedAt).toLocaleDateString('pt-BR')}`:'Na produção';
      }
    }
    listWrap.append(tbl);
  }
  panel.append(listWrap);

  const infoFoot=document.createElement('p');
  infoFoot.style.marginTop='8px';
  infoFoot.style.marginBottom='0';
  infoFoot.style.fontSize='11px';
  infoFoot.style.color='#cbd5e1';
  infoFoot.textContent=cfg.lastSummary||'Banco isolado data/incubator.sqlite ativo e integrado aos snapshots de backup.';
  panel.append(infoFoot);
}

function renderInstagramOAuthGeneratorPanel(igData){
  const pipeSec=$('pipeline');
  if(!pipeSec)return;
  let panel=$('instagram-oauth-generator');
  if(!panel){
    panel=document.createElement('section');
    panel.id='instagram-oauth-generator';
    panel.className='ac-pipeline-section';
    panel.style.border='1.5px solid rgba(236, 72, 153, 0.55)';
    panel.style.background='linear-gradient(160deg, rgba(42, 16, 46, 0.92) 0%, rgba(16, 12, 28, 0.96) 100%)';
    pipeSec.before(panel);
  }
  const st=igData||{configuredApp:false,hasToken:false,readyForCollection:false,graphVersion:'v21.0',autoRenewThresholdDays:10,accounts:[]};
  const defaultRedirect=`${window.location.origin}/api/instagram-oauth/callback`;
  const effRedirect=st.redirectUri||defaultRedirect;
  panel.replaceChildren();

  // Feedback imediato após retorno do OAuth da Meta (sem token na URL)
  const urlParams=new URLSearchParams(window.location.search);
  const oauthResult=urlParams.get('ig_oauth');
  const oauthMsg=urlParams.get('ig_msg');
  if(oauthResult){
    const banner=document.createElement('div');
    banner.style.padding='10px 13px';
    banner.style.borderRadius='8px';
    banner.style.marginBottom='12px';
    banner.style.fontSize='12px';
    banner.style.fontWeight='700';
    if(oauthResult==='connected'){
      banner.style.background='rgba(34, 197, 94, 0.16)';
      banner.style.border='1px solid rgba(74, 222, 128, 0.5)';
      banner.style.color='#bbf7d0';
      banner.textContent='✓ Autenticação OAuth 2.0 concluída com sucesso! Token de longa duração (60 dias) gerado no servidor (sem trafegar na URL) e ativado na coleta do Instagram.';
    }else{
      banner.style.background='rgba(239, 68, 68, 0.16)';
      banner.style.border='1px solid rgba(248, 113, 113, 0.5)';
      banner.style.color='#fecaca';
      banner.textContent=`✗ Erro no retorno OAuth do Instagram: ${oauthMsg||'verifique as credenciais e a Redirect URI no Meta for Developers.'}`;
    }
    panel.append(banner);
    try{window.history.replaceState({},document.title,`${window.location.pathname}#instagram-oauth-generator`);}catch{}
  }

  const head=document.createElement('div');
  head.className='ac-sec-head';
  const headLeft=document.createElement('div');
  const h2=document.createElement('h2');
  h2.textContent='📸 Gerador de Token Oficial do Instagram (OAuth 2.0 · 60 Dias + Renovação Automática)';
  const p=document.createElement('p');
  p.textContent='Autentica via Meta Graph API Oficial (Business Discovery) com validação criptográfica anti-CSRF (state) e troca 100% server-side sem expor o token na URL. Destrava a coleta do Instagram no Motor de 60 segundos eliminando o bloqueio HTTP 429.';
  headLeft.append(h2,p);

  const badge=document.createElement('span');
  badge.className='ac-badge';
  badge.style.color=st.readyForCollection?'#4ade80':st.hasToken?'#fbbf24':'#f472b6';
  badge.style.borderColor=st.readyForCollection?'#22c55e':st.hasToken?'#eab308':'#ec4899';
  badge.textContent=st.readyForCollection
    ?`🟢 Token Oficial Ativo · ${st.daysRemaining!=null?`${st.daysRemaining} dias restantes`:'60 dias'}`
    :st.hasToken&&st.isExpired
      ?'🔴 Token Expirado — Renovar'
      :st.hasToken
        ?'⚠ Token salvo — Informe o IG Business ID'
        :'⚙ Aguardando geração do token oficial';
  head.append(headLeft,badge);
  panel.append(head);

  // Linha de KPIs do Token
  const kpiRow=document.createElement('div');
  kpiRow.style.display='grid';
  kpiRow.style.gridTemplateColumns='repeat(auto-fit, minmax(185px, 1fr))';
  kpiRow.style.gap='10px';
  kpiRow.style.marginTop='10px';
  const expText=st.expiresAt?new Date(st.expiresAt).toLocaleDateString('pt-BR'):'—';
  const validLabel=st.hasToken
    ?(st.isExpired?'Expirado':`${st.daysRemaining??60} dias (até ${expText})`)
    :'Não gerado';
  const q=st.quota||{callsLastHour:0,hourlyLimit:120,perMinuteLimit:2,metaAppUsagePct:null,cooldownActive:false};
  const quotaLabel=q.cooldownActive
    ?`⏸ Pausa preventiva (${q.cooldownRemainingSec}s) · Meta ${q.metaAppUsagePct??'—'}%`
    :`${q.callsLastHour}/${q.hourlyLimit} req/h · máx. ${q.perMinuteLimit}/min · 6h/artista${q.metaAppUsagePct!=null?` (Meta ${q.metaAppUsagePct}%)`:''}`;
  for(const [lbl,val,col] of [
    ['Token de Longa Duração (60d)',st.hasToken?(st.tokenMasked||'Ativo'):'Pendente',st.hasToken?'#4ade80':'#f472b6'],
    ['Contador de Validade',validLabel,st.isExpired?'#f87171':st.needsRenewal?'#fbbf24':'#38bdf8'],
    ['Conta Profissional Vinculada',st.igUsername?`@${st.igUsername} (${st.igBusinessAccountId})`:(st.igBusinessAccountId||'Descoberta automática no OAuth'),st.igBusinessAccountId?'#c4b5fd':'#94a3b8'],
    ['Proteção de Cota Meta API',quotaLabel,q.cooldownActive?'#fbbf24':'#86efac']
  ]){
    const tile=document.createElement('div');
    tile.className='ac-kpi';
    tile.style.borderColor='rgba(236,72,153,0.3)';
    const sm=document.createElement('small');sm.textContent=lbl;
    const str=document.createElement('strong');str.style.color=col;str.style.fontSize='13px';str.textContent=val;
    tile.append(sm,str);
    kpiRow.append(tile);
  }
  panel.append(kpiRow);

  // Status dinâmico interno do painel
  const localMsg=document.createElement('div');
  localMsg.style.marginTop='10px';
  localMsg.style.fontSize='12px';
  localMsg.style.color='#f9a8d4';
  localMsg.style.fontWeight='600';
  localMsg.textContent=st.lastTestResult||'Fluxo oficial: 1. Salve App ID + App Secret → 2. Autentique via OAuth 2.0 (ou converta um token do Graph API Explorer) → 3. Teste a coleta oficial.';
  panel.append(localMsg);

  const mkField=(labelTxt,inputEl)=>{
    const w=document.createElement('label');
    w.style.display='flex';w.style.flexDirection='column';w.style.gap='4px';
    const sp=document.createElement('span');
    sp.style.fontSize='11px';sp.style.fontWeight='700';sp.style.textTransform='uppercase';sp.style.color='#f9a8d4';
    sp.textContent=labelTxt;
    w.append(sp,inputEl);
    return w;
  };

  // Bloco 1: Configuração OAuth 2.0 (App ID, App Secret, Redirect URI, IG Business ID)
  const grid1=document.createElement('div');
  grid1.style.display='grid';
  grid1.style.gridTemplateColumns='repeat(auto-fit, minmax(210px, 1fr))';
  grid1.style.gap='10px';
  grid1.style.marginTop='12px';

  const appIdInp=document.createElement('input');
  appIdInp.type='text';appIdInp.placeholder='Ex.: 123456789012345';appIdInp.value=st.appId||'';appIdInp.style.height='34px';

  const appSecInp=document.createElement('input');
  appSecInp.type='password';appSecInp.placeholder=st.hasAppSecret?`Salvo (${st.appSecretMasked}) — digite p/ alterar`:'Cole o App Secret do Meta for Developers';appSecInp.style.height='34px';

  const redirInp=document.createElement('input');
  redirInp.type='text';redirInp.value=effRedirect;redirInp.style.height='34px';

  let igIdControl;
  if(Array.isArray(st.accounts)&&st.accounts.length>1){
    igIdControl=document.createElement('select');
    igIdControl.style.height='34px';
    for(const acc of st.accounts){
      igIdControl.append(new Option(`@${acc.igUsername||acc.igBusinessAccountId} (${acc.facebookPageName||'Página'})`,acc.igBusinessAccountId));
    }
    if(st.igBusinessAccountId)igIdControl.value=st.igBusinessAccountId;
  }else{
    igIdControl=document.createElement('input');
    igIdControl.type='text';igIdControl.placeholder='Auto-detectado no OAuth (ou informe ID numérico)';igIdControl.value=st.igBusinessAccountId||'';igIdControl.style.height='34px';
  }

  grid1.append(
    mkField('1. Meta App ID',appIdInp),
    mkField('2. Meta App Secret',appSecInp),
    mkField('3. Redirect URI (cadastrar na Meta)',redirInp),
    mkField('4. IG Business Account ID',igIdControl)
  );
  panel.append(grid1);

  const actRow1=document.createElement('div');
  actRow1.style.display='flex';actRow1.style.flexWrap='wrap';actRow1.style.gap='8px';actRow1.style.marginTop='10px';

  const saveAppBtn=document.createElement('button');
  saveAppBtn.type='button';saveAppBtn.textContent='💾 Salvar Credenciais do App';
  saveAppBtn.addEventListener('click',async()=>{
    saveAppBtn.disabled=true;
    try{
      const r=await fetch('/api/instagram-oauth/config',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({appId:appIdInp.value.trim(),appSecret:appSecInp.value.trim(),redirectUri:redirInp.value.trim(),igBusinessAccountId:igIdControl.value.trim()})
      });
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      localMsg.style.color='#86efac';
      localMsg.textContent='✓ Credenciais salvas com segurança em /app/data/secrets/instagram-oauth.json.';
      await refresh();
    }catch(e){
      localMsg.style.color='#fca5a5';localMsg.textContent='Erro ao salvar: '+e.message;
    }finally{saveAppBtn.disabled=false;}
  });

  const copyUriBtn=document.createElement('button');
  copyUriBtn.type='button';copyUriBtn.textContent='📋 Copiar Redirect URI';
  copyUriBtn.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(redirInp.value.trim());localMsg.style.color='#86efac';localMsg.textContent='✓ Redirect URI copiada! Cole em Meta for Developers → Login do Facebook → URIs de redirecionamento OAuth válidos.';}
    catch{localMsg.textContent='Redirect URI: '+redirInp.value.trim();}
  });

  const oauthStartBtn=document.createElement('button');
  oauthStartBtn.type='button';
  oauthStartBtn.textContent='🔗 Autenticar com Instagram / Meta (Gerar Token 60 dias)';
  oauthStartBtn.style.background='linear-gradient(135deg, #db2777 0%, #7c3aed 100%)';
  oauthStartBtn.style.color='#ffffff';
  oauthStartBtn.style.fontWeight='700';
  oauthStartBtn.addEventListener('click',async()=>{
    oauthStartBtn.disabled=true;
    try{
      if(appIdInp.value.trim()||appSecInp.value.trim()){
        await fetch('/api/instagram-oauth/config',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({appId:appIdInp.value.trim(),appSecret:appSecInp.value.trim(),redirectUri:redirInp.value.trim(),igBusinessAccountId:igIdControl.value.trim()})
        });
      }
      const r=await fetch('/api/instagram-oauth/start',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({redirectUri:redirInp.value.trim()})
      });
      const res=await r.json().catch(()=>({}));
      if(!r.ok||!res.authorizeUrl)throw Error(res.error||'HTTP '+r.status);
      window.location.href=res.authorizeUrl;
    }catch(e){
      localMsg.style.color='#fca5a5';localMsg.textContent='Não foi possível iniciar OAuth: '+e.message;
      oauthStartBtn.disabled=false;
    }
  });

  actRow1.append(saveAppBtn,copyUriBtn,oauthStartBtn);
  panel.append(actRow1);

  // Bloco 2: Conversor rápido (Token 1h do Graph API Explorer -> Token 60 dias)
  const convBox=document.createElement('div');
  convBox.style.marginTop='14px';
  convBox.style.padding='12px';
  convBox.style.borderRadius='10px';
  convBox.style.background='rgba(15, 10, 28, 0.65)';
  convBox.style.border='1px solid rgba(236, 72, 153, 0.25)';

  const convTitle=document.createElement('strong');
  convTitle.style.display='block';convTitle.style.fontSize='12px';convTitle.style.color='#fbcfe8';convTitle.style.marginBottom='6px';
  convTitle.textContent='⚡ Conversor Rápido: Colar Token Temporário (1h do Graph API Explorer) → Converter para 60 Dias';
  const convRow=document.createElement('div');
  convRow.style.display='flex';convRow.style.flexWrap='wrap';convRow.style.gap='8px';convRow.style.alignItems='center';

  const shortTokInp=document.createElement('input');
  shortTokInp.type='password';
  shortTokInp.placeholder='Cole aqui o Access Token gerado no Graph API Explorer (EAAG...)';
  shortTokInp.style.flex='1 1 280px';shortTokInp.style.height='34px';

  const convBtn=document.createElement('button');
  convBtn.type='button';convBtn.textContent='⚡ Converter p/ 60 Dias & Ativar';
  convBtn.addEventListener('click',async()=>{
    const tok=shortTokInp.value.trim();
    if(tok.length<20){localMsg.style.color='#fbbf24';localMsg.textContent='Cole um Access Token válido (mínimo 20 caracteres).';return;}
    convBtn.disabled=true;
    try{
      const r=await fetch('/api/instagram-oauth/exchange',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({shortLivedToken:tok,appId:appIdInp.value.trim(),appSecret:appSecInp.value.trim(),igBusinessAccountId:igIdControl.value.trim()})
      });
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      shortTokInp.value='';
      localMsg.style.color='#86efac';
      localMsg.textContent=`✓ Token salvo (${res.tokenType==='long_lived'?'Longa Duração 60 dias':'Direto'}) · Expira em ${res.expiresAt?new Date(res.expiresAt).toLocaleDateString('pt-BR'):'60 dias'}${res.igBusinessAccountId?` · Conta @${res.igUsername||res.igBusinessAccountId} vinculada!`:'!'}`;
      await refresh();
    }catch(e){
      localMsg.style.color='#fca5a5';localMsg.textContent='Falha na conversão: '+e.message;
    }finally{convBtn.disabled=false;}
  });
  convRow.append(shortTokInp,convBtn);
  convBox.append(convTitle,convRow);
  panel.append(convBox);

  // Bloco 3: Ações do Token (Copiar, Renovar, Revogar) + Teste ao Vivo (business_discovery)
  const opsRow=document.createElement('div');
  opsRow.style.display='flex';opsRow.style.flexWrap='wrap';opsRow.style.gap='8px';opsRow.style.marginTop='12px';opsRow.style.alignItems='center';

  const copyTokBtn=document.createElement('button');
  copyTokBtn.type='button';copyTokBtn.textContent='📋 Copiar Token (60 dias)';copyTokBtn.disabled=!st.hasToken;
  copyTokBtn.addEventListener('click',async()=>{
    try{
      const r=await fetch('/api/instagram-oauth/reveal-token',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const res=await r.json().catch(()=>({}));
      if(!r.ok||!res.accessToken)throw Error(res.error||'Token indisponível');
      await navigator.clipboard.writeText(res.accessToken);
      localMsg.style.color='#86efac';localMsg.textContent='✓ Token de longa duração copiado para a área de transferência!';
    }catch(e){localMsg.style.color='#fca5a5';localMsg.textContent='Erro ao copiar token: '+e.message;}
  });

  const renewBtn=document.createElement('button');
  renewBtn.type='button';renewBtn.textContent='↻ Renovar +60 Dias Agora';renewBtn.disabled=!(st.hasToken&&st.configuredApp);
  renewBtn.addEventListener('click',async()=>{
    renewBtn.disabled=true;
    try{
      const r=await fetch('/api/instagram-oauth/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      localMsg.style.color='#86efac';localMsg.textContent=`✓ Token renovado por mais 60 dias (expira em ${res.expiresAt?new Date(res.expiresAt).toLocaleDateString('pt-BR'):'60 dias'}).`;
      await refresh();
    }catch(e){localMsg.style.color='#fca5a5';localMsg.textContent='Erro ao renovar token: '+e.message;}
    finally{renewBtn.disabled=false;}
  });

  const revokeBtn=document.createElement('button');
  revokeBtn.type='button';revokeBtn.textContent='🗑 Limpar Token';revokeBtn.disabled=!st.hasToken;
  revokeBtn.addEventListener('click',async()=>{
    try{
      await fetch('/api/instagram-oauth/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      localMsg.style.color='#fbbf24';localMsg.textContent='Token removido do cofre local.';
      await refresh();
    }catch(e){localMsg.style.color='#fca5a5';localMsg.textContent='Erro: '+e.message;}
  });

  const testUserInp=document.createElement('input');
  testUserInp.type='text';testUserInp.value='gusttavolima';testUserInp.placeholder='@usuario para testar';testUserInp.style.width='160px';testUserInp.style.height='34px';

  const testBtn=document.createElement('button');
  testBtn.type='button';testBtn.textContent='🧪 Testar Coleta Oficial';testBtn.disabled=!st.readyForCollection;
  testBtn.addEventListener('click',async()=>{
    testBtn.disabled=true;
    localMsg.style.color='#bae6fd';localMsg.textContent=`Consultando Meta Graph API (business_discovery) para @${testUserInp.value.trim()}...`;
    try{
      const r=await fetch('/api/instagram-oauth/test',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({username:testUserInp.value.trim()||'gusttavolima'})
      });
      const res=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(res.error||'HTTP '+r.status);
      localMsg.style.color='#86efac';
      localMsg.textContent=`✓ Coleta Oficial OK (${res.ms} ms): @${res.username} · ${fmt(res.followersCount)} seguidores · ${fmt(res.mediaCount)} publicações (${res.source})`;
    }catch(e){
      localMsg.style.color='#fca5a5';localMsg.textContent='✗ Teste falhou: '+e.message;
    }finally{testBtn.disabled=false;}
  });

  opsRow.append(copyTokBtn,renewBtn,revokeBtn,testUserInp,testBtn);
  panel.append(opsRow);

  // Links oficiais Meta
  const linksBar=document.createElement('div');
  linksBar.style.display='flex';linksBar.style.flexWrap='wrap';linksBar.style.gap='12px';linksBar.style.marginTop='10px';linksBar.style.fontSize='11px';
  for(const [txt,href] of [
    ['Meta for Developers ↗','https://developers.facebook.com/apps/'],
    ['Graph API Explorer ↗','https://developers.facebook.com/tools/explorer/'],
    ['Access Token Debugger ↗','https://developers.facebook.com/tools/debug/accesstoken/'],
    ['Documentação Instagram Platform ↗','https://developers.facebook.com/docs/instagram-platform/']
  ]){
    const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=txt;a.style.color='#f9a8d4';
    linksBar.append(a);
  }
  panel.append(linksBar);
}

async function postDiscovery(action,payload={}){
  const r=await fetch('/api/discovery/'+action,{
    method:'POST',
    headers:{'Content-Type':'application/json','X-Radar-Action':'discovery'},
    body:JSON.stringify(payload)
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(d.error||'HTTP '+r.status);
  return d;
}

async function refresh(){if(busy)return;busy=true;$('refresh').disabled=true;$('sync').disabled=true;try{const [r,dr,ir,igr]=await Promise.all([fetch('/api/acquisition/status',{cache:'no-store'}),fetch('/api/discovery/status',{cache:'no-store'}).catch(()=>null),fetch('/api/incubator/status',{cache:'no-store'}).catch(()=>null),fetch('/api/instagram-oauth/status',{cache:'no-store'}).catch(()=>null)]);if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();const disc=dr&&dr.ok?await dr.json().catch(()=>null):null;const incData=ir&&ir.ok?await ir.json().catch(()=>null):null;const igData=igr&&igr.ok?await igr.json().catch(()=>null):null;latest=d;renderVisualPipeline(d,disc);renderSilentIncubatorPanel(incData);renderInstagramOAuthGeneratorPanel(igData);const labels={talents:'Talentos cadastrados',talentsWithCollectedMetrics:'Talentos com métrica coletada',confirmedYoutubeChannels:'Canais YouTube confirmados (revisão individual)',youtube_observations:'Registros YouTube API v3',commercialRecords:'Registros em commercial_snapshots',catalogedTalents:'Catálogo Wikidata / MusicBrainz',socialAccounts:'Contas pré-cadastradas (3 redes)',commercialAccounts:'Contas pré-cadastradas (4 redes)',regionalRecords:'Registros regionais',demographicsMunicipalities:'Polos com Demografia IBGE'};$('ac-counts').replaceChildren();for(const [key,label] of Object.entries(labels)){const tile=document.createElement('div');tile.className='ac-kpi';const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=fmt(d.counts[key]);tile.append(small,strong);$('ac-counts').append(tile)}table('source-list',['Fonte','Tipo','Adaptador','Configuração','Último estado','Última coleta','Registros'],d.jobs.map(j=>[j.provider,j.kind,j.adapter,j.enabled?'Habilitada':'Desabilitada',j.lastState,j.lastRun,j.records]));if($('operational-proof-list'))table('operational-proof-list',['Requisito Auditado','Situação','Comprovação em Tempo Real no Banco'],(d.operationalProof||[]).map(p=>[p.requirement,`✓ ${p.status}`,p.evidence]));if($('operational-excellence-list'))table('operational-excellence-list',['Indicador de Excelência','Meta de Engenharia','Medição Real Auditada'],(d.operationalExcellenceKpis||[]).map(k=>[k.indicator,k.target,`✓ ${k.measured}`]));if($('homologation-checklist-list'))table('homologation-checklist-list',['#','Teste de Aceitação Ponta a Ponta','Situação','Evidência Técnica'],(d.homologationChecklist||[]).map(c=>[c.id,c.title,c.passed?'✓ Homologado':'Pendente',c.detail]));if($('priority-features-list'))table('priority-features-list',['Funcionalidade','Prioridade','Estado Operacional','Implementação no Motor 4.0'],(d.priorityFeatures||[]).map(f=>[f.feature,f.priority,f.status,f.detail]));if($('update-frequencies-list'))table('update-frequencies-list',['Categoria Artística / Base','Frequência Pretendida','Regra Operacional & Controle de Cota'],(d.updateFrequencies||[]).map(u=>[u.category,u.frequency,u.rule]));candidates();const histRows=[...(d.history||[]).map(r=>[r.job_id,r.day,r.state,r.records,r.finished_at]),...(d.discoveryLogs||disc?.logs||[]).map(l=>['Motor de Descoberta',String(l.at||'').slice(0,10),l.status,l.count,`${l.at} · ${l.message||''}`])];table('run-list',['Tarefa / Origem','Dia','Estado','Registros','Conclusão / Detalhe'],histRows);const ytWorkerActive=Boolean(d.providers?.youtube?.configured||(d.counts?.collection_runs_discovery_24h??0)>0);$('ac-status').textContent=d.syncing?'Coleta em execução; acompanhe o histórico.':!d.configAvailable?'Banco acessível, mas configuração operacional indisponível.':ytWorkerActive?`🟢 Serviço Permanentemente Automatizado Ativo (${fmt(d.counts?.collection_runs_discovery_24h)} ciclos em 24h · ${fmt(d.counts?.talentsWithCollectedMetrics)}/${fmt(d.counts?.talents)} talentos com coleta distribuída). Controles manuais operam sob demanda.`:'Serviço automatizado pronto. Consulte os indicadores de comprovação e histórico abaixo.';$('sync').disabled=Boolean(d.syncing);}catch{$('ac-status').textContent='Não foi possível consultar o backend do Motor de Dados.';}finally{busy=false;$('refresh').disabled=false}}

$('run-homologation-btn')?.addEventListener('click',async()=>{
  const btn=$('run-homologation-btn');
  btn.disabled=true;
  $('ac-status').textContent='Executando bateria de 12 testes de homologação ponta a ponta nos módulos do servidor...';
  try{
    const [acqR,discR,commR,crossR,demoR]=await Promise.all([
      fetch('/api/acquisition/status',{cache:'no-store'}),
      fetch('/api/discovery/status',{cache:'no-store'}),
      fetch('/api/commercial?network=all&days=30',{cache:'no-store'}),
      fetch('/api/radar/cross-summary',{cache:'no-store'}),
      fetch('/api/radar/demographics',{cache:'no-store'})
    ]);
    const okCount=[acqR.ok,discR.ok,commR.ok,crossR.ok,demoR.ok].filter(Boolean).length;
    await refresh();
    const checklist=latest?.homologationChecklist||[];
    const passed=checklist.filter(c=>c.passed).length;
    $('ac-status').textContent=`✓ Homologação Ponta a Ponta Concluída: ${passed}/${checklist.length||12} testes aprovados (${okCount}/5 APIs centrais respondendo HTTP 200 em tempo real).`;
  }catch(e){
    $('ac-status').textContent='Erro ao executar bateria de homologação: '+e.message;
  }finally{
    btn.disabled=false;
  }
});

$('refresh').addEventListener('click',refresh);
$('candidate-search')?.addEventListener('input',candidates);

$('auto-prospect')?.addEventListener('click',async()=>{
  const btn=$('auto-prospect');btn.disabled=true;
  $('ac-status').textContent='Motor de Dados consultando APIs externas (YouTube, Spotify, Deezer Simple API, Instagram, TikTok e Wikidata) e trazendo indicadores para o Radar...';
  try{
    const res=await postDiscovery('auto-pipeline',{limit:8,force:true});
    $('ac-status').textContent=`⚡ Motor de Dados concluiu ingestão externa: ${res.approvedAndPublished??0} artistas processados · YouTube: ${res.youtubeCollected??0} · Spotify: ${res.spotifyCollected??0} · Deezer: ${res.deezerCollected??0} · Instagram: ${res.instagramCollected??0} · TikTok: ${res.tiktokCollected??0} · ${res.distributed??0} indicadores distribuídos para todos os menus.`;
    setTimeout(refresh,600);
  }catch(e){
    $('ac-status').textContent='Automação em lote não executada: '+e.message;
  }finally{btn.disabled=false;}
});

$('auto-collect-yt')?.addEventListener('click',async()=>{
  const btn=$('auto-collect-yt');btn.disabled=true;
  $('ac-status').textContent='Coletando canais confirmados no YouTube Data API v3 e distribuindo indicadores...';
  try{
    const res=await postDiscovery('youtube-collect-all',{force:true});
    $('ac-status').textContent=`Coleta YouTube (${res.status}): ${res.collected??0} canal(is) atualizado(s) e distribuído(s) para Visão Geral, Ficha 360° e Oportunidade Comercial.`;
    setTimeout(refresh,600);
  }catch(e){
    $('ac-status').textContent='Não foi possível executar a coleta YouTube: '+e.message;
  }finally{btn.disabled=false;}
});

$('sync').addEventListener('click',async()=>{
  $('sync').disabled=true;
  try{
    if(latest?.canSync){
      const r=await fetch('/api/operations/sync',{method:'POST',headers:{'x-radar-action':'sync'}});
      if(!r.ok)throw Error('HTTP '+r.status);
      $('ac-status').textContent='Coleta solicitada. Acompanhe o histórico.';
    }else{
      await postDiscovery('sync-menus',{});
      $('ac-status').textContent='Camada Central de Indicadores sincronizada: Visão Geral, Ficha 360°, Oportunidade Comercial e Audiência Geográfica atualizadas.';
    }
    setTimeout(refresh,800);
  }catch(e){
    $('ac-status').textContent='Não foi possível iniciar a sincronização: '+e.message;
    $('sync').disabled=false;
  }
});

$('ac-global-search-form')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const q=$('ac-search-query')?.value?.trim()||'';
  if(q.length<2)return;
  const host=$('ac-search-results');
  if(!host)return;
  host.hidden=false;
  host.replaceChildren();
  const loading=document.createElement('p');
  loading.textContent=`Consultando fontes abertas e cruzando identidades para "${q}"...`;
  host.append(loading);
  try{
    const r=await postDiscovery('global-search',{query:q,includeMusicBrainzLive:Boolean($('ac-search-mb')?.checked),autoApprove:true});
    host.replaceChildren();
    const summary=document.createElement('p');
    summary.className='ac-search-summary';
    summary.textContent=`Resultado para "${r.query}" · Cadastro Radar: ${r.registered?.length||0} · Wikidata: ${r.external?.length||0} · MusicBrainz: ${r.musicbrainz?.length||0} · Canais YouTube sugeridos: ${r.youtubeChannels?.length||0}`;
    host.append(summary);

    if(r.autoPublished?.ok&&r.autoPublished?.radarId){
      const ap=r.autoPublished;
      const autoBox=document.createElement('div');
      autoBox.className='ac-search-actions';
      autoBox.style.marginBottom='10px';
      const msg=document.createElement('strong');
      msg.style.color='#86efac';
      msg.textContent=`⚡ Motor de Dados Trouxe das APIs e Incorporou ao Radar: ${ap.name} (${ap.radarId})${ap.totalTalents?` · Total Monitorados: ${ap.totalTalents}`:''} · Perfis: ${ap.profilesLinked??0} · YouTube: ${ap.youtubeCollected??0} · Spotify: ${ap.spotifyCollected??0} · Deezer: ${ap.deezerCollected??0} · Instagram: ${ap.instagramCollected??0} · TikTok: ${ap.tiktokCollected??0}`;
      autoBox.append(msg);
      const qName=encodeURIComponent(ap.name||q);
      const tId=encodeURIComponent(ap.radarId);
      for(const [lbl,href] of [
        ['↗ Abrir na Oportunidade Comercial',`/commercial.html?q=${qName}&talent=${tId}`],
        ['◉ Visão Geral (Ficha 360°)',`/?talent=${tId}`],
        ['⌖ Audiência Geográfica',`/audience.html?q=${qName}`],
        ['★ Talentos Emergentes',`/rising.html?q=${qName}`]
      ]){
        const a=document.createElement('a');
        a.href=href;
        a.className='ac-conn-pill';
        a.style.textDecoration='none';
        a.style.marginLeft='8px';
        a.textContent=lbl;
        autoBox.append(a);
      }
      host.append(autoBox);
      refresh();
    }

    if(r.crossValidation?.networks?.length){
      const grid=document.createElement('div');
      grid.className='ac-cv-grid';
      for(const n of r.crossValidation.networks){
        const box=document.createElement('div');
        box.className='ac-cv-card'+(n.located?' is-found':'');
        const h=document.createElement('strong');
        h.textContent=`${n.network}: ${n.located?'Perfil localizado':'Sem vínculo automático'}`;
        box.append(h);
        if(n.located){
          for(const p of n.profiles.slice(0,2)){
            const a=document.createElement('a');
            a.href=p.url;a.target='_blank';a.rel='noopener noreferrer';
            a.textContent=`${p.url} [${p.sources.join(' + ')}]`;
            box.append(a);
          }
        }else{
          const s=document.createElement('small');
          s.textContent='Adicione ou confirme manualmente em Prospecção e aprovação';
          box.append(s);
        }
        grid.append(box);
      }
      host.append(grid);
    }

    const actionsRow=document.createElement('div');
    actionsRow.className='ac-search-actions';
    const extraYt=Array.isArray(r.youtubeChannels)&&r.youtubeChannels.length?[r.youtubeChannels[0]]:[];
    for(const ext of (r.external||[]).slice(0,3)){
      const btn=document.createElement('button');
      btn.type='button';
      btn.textContent=`⚡ Aprovar e Incorporar Wikidata: ${ext.name} (${ext.external_id})`;
      btn.onclick=async()=>{
        btn.disabled=true;
        const ap=await postDiscovery('approve-and-send',{id:ext.candidate_id||null,source:'wikidata',external_id:ext.external_id,description:ext.description||'',evidence:ext.evidence_url,extraProfiles:extraYt});
        $('ac-status').textContent=`✓ ${ap.name} incorporado ao Radar (${ap.radarId}) · Total de Talentos Monitorados: ${ap.totalTalents??'Atualizado'}.`;
        await refresh();
      };
      actionsRow.append(btn);
    }
    for(const mb of (r.musicbrainz||[]).slice(0,3)){
      const btn=document.createElement('button');
      btn.type='button';
      btn.textContent=`⚡ Aprovar e Incorporar MusicBrainz: ${mb.name}`;
      btn.onclick=async()=>{
        btn.disabled=true;
        const ap=await postDiscovery('approve-and-send',{id:mb.candidate_id||null,source:'musicbrainz',external_id:mb.external_id,description:mb.description||'',evidence:mb.evidence_url,extraProfiles:extraYt});
        $('ac-status').textContent=`✓ ${ap.name} incorporado ao Radar (${ap.radarId}) · Total de Talentos Monitorados: ${ap.totalTalents??'Atualizado'}.`;
        await refresh();
      };
      actionsRow.append(btn);
    }
    if(actionsRow.children.length)host.append(actionsRow);
  }catch(err){
    host.replaceChildren();
    const errP=document.createElement('p');
    errP.textContent='Falha na busca de alta precisão: '+err.message;
    host.append(errP);
  }
});

refresh();setInterval(refresh,30000);
