# Radar de Inteligência Musical — Inteligência Territorial e Comercial

**Versão:** 1.0 | **Status:** especificação para implementação | **Destino sugerido:** `docs/RADAR_INTELIGENCIA_TERRITORIAL.md`

## 1. Instrução principal ao Gemini no VS Code

Leia integralmente este documento e inspecione o repositório antes de alterar código. Identifique a arquitetura, componentes do mapa, serviços de coleta, integrações, modelos de dados, autenticação, permissões, monitoramento e prospecção existentes. Reutilize-os. Não presuma nomes de arquivos, tecnologias, credenciais ou disponibilidade de APIs. Apresente o diagnóstico e um plano incremental; implemente as etapas compatíveis com a infraestrutura encontrada, execute testes e documente limitações reais. Não remova funcionalidades existentes, não sobrescreva alterações do usuário e não execute migrações destrutivas. Não introduza dados simulados em produção.

## 2. Objetivo e regra de negócio central

O mapa deve mostrar onde artistas estão efetivamente crescendo nas mídias digitais, em quais plataformas, quanto cresceram, em qual período e com quais evidências. Deve detectar movimentos relevantes sem depender de pesquisa manual e encaminhá-los ao monitoramento e à prospecção comercial.

O IBGE deve permanecer exclusivamente como camada complementar de contexto territorial e econômico. População, PIB e densidade demográfica não são evidências de crescimento artístico e não devem determinar a intensidade do mapa principal.

## 3. Escopo funcional

- Mapa nacional com navegação por região, UF, capital e município, inclusive grandes cidades do interior.
- Modo direcionado: artista selecionado pelo usuário.
- Modo descoberta: artistas abrangidos pelas fontes e permissões disponíveis, inclusive sem seleção manual.
- Coleta periódica, histórico de indicadores, detecção de crescimento, alertas e acompanhamento.
- Painel territorial com evidências, métricas e recomendações comerciais.
- Integração com o módulo de monitoramento e fluxo de prospecção existentes.

## 4. Interface do mapa

Preservar identidade visual, componentes cartográficos e navegação existentes. Priorizar o crescimento observado nas mídias. Disponibilizar filtros combináveis: artista (incluindo todos os elegíveis), gênero quando conhecido, plataforma, região, UF, município, período (7, 15, 30 e 90 dias), métrica, intensidade, origem do crescimento e confiança geográfica. Permitir limpar filtros e distinguir modo direcionado de descoberta.

Exibir mapa de calor ou marcadores conforme a biblioteca existente. Intensidade deve representar a métrica selecionada ou um índice normalizado explicitamente identificado. Não misturar percentuais de métricas diferentes como se fossem equivalentes. Legenda deve distinguir crescimento, estabilidade, queda e ausência de informação. Estado sem dados não significa crescimento zero. Agrupamentos e zoom não podem fabricar granularidade municipal. Para UFs, agregar apenas dados compatíveis, sem duplicar cidades e totais estaduais. Ao selecionar uma cidade, abrir painel lateral e manter filtros; oferecer acesso ao alerta correspondente e à oportunidade comercial.

### 4.1 Painel lateral

Ordem de prioridade:
1. Localidade, artista ou ranking de artistas, janela temporal e última atualização.
2. Indicadores por plataforma: nome da métrica, valor anterior, atual, variação percentual e absoluta.
3. Série histórica e comparação com período equivalente.
4. Diagnóstico do Radar: intensidade, consistência, origem provável e confiança.
5. Evidências: plataforma, fonte, referência original, granularidade, data da coleta, metodologia e limitações.
6. Ações: acompanhar, abrir monitoramento, iniciar prospecção, planejar ação regional.
7. Contexto IBGE opcional, em seção secundária.

Exemplo exclusivamente ilustrativo: Curitiba/PR, artista A, Instagram, métrica regional disponível: 1.000 interações no período anterior e 1.420 no atual, +42%, diferença +420; oportunidade sugerida: avaliar contratantes e divulgação regional. O exemplo não representa dado real nem garante acesso a essa métrica por cidade.

## 5. Coleta e capacidade das fontes

Criar ou adaptar conectores segundo os contratos reais das APIs e permissões concedidas. Antes de integrar, confirmar quais métricas, dimensões geográficas, janelas temporais e artistas cada fonte permite consultar. Instagram, TikTok, YouTube e Spotify são fontes candidatas, não promessa de disponibilidade de métricas municipais ou acesso universal.

Cada conector deve declarar capacidades e retornar observações padronizadas. Registrar fonte, endpoint ou relatório de origem (sem segredos), horário, janela de referência, identificador externo do artista, métrica, unidade, localidade, granularidade, método de localização e qualidade. Respeitar limites de requisições, termos de uso, privacidade e retenção. Aplicar reintentos com espera progressiva, paginação, checkpoint e deduplicação. Falhas devem gerar estado de coleta degradada, nunca zeros artificiais.

### 5.1 Qualidade territorial

Classificar evidência como direta (dimensão fornecida pela fonte), estimada (método documentado e validado), ou indisponível. Exibir essa classificação e permitir filtrar estimativas. Não confundir localização de publicação, sede do artista ou localização de um evento com localização da audiência. Não distribuir um total nacional ou estadual entre municípios usando população do IBGE. Não inferir localização individual sensível. Usar códigos IBGE apenas para normalização de localidades brasileiras, quando apropriado.

### 5.2 Identidade artística

Relacionar perfis externos a um identificador interno de artista; evitar fusões por nome apenas. Perfis ambíguos devem ser submetidos à validação. Descoberta automática deve respeitar o universo acessível pelas integrações existentes; não prometer monitorar todos os artistas do mercado sem cobertura comprovada.

## 6. Cálculo de crescimento e detecção

Para períodos comparáveis e base anterior positiva: crescimento percentual = 100 × (valor atual − valor anterior) / valor anterior. Variação absoluta = valor atual − valor anterior. Base anterior zero: classificar como novo sinal quando aplicável, sem porcentagem infinita. Base ausente ou incompatível: indicador indisponível. Métricas acumuladas, médias, taxas e contagens por período exigem tratamento específico. Taxas podem requerer diferença em pontos percentuais. Não somar ouvintes únicos de recortes sobrepostos.

Comparar janelas completas de mesma duração, granularidade, métrica, fonte e artista. Registrar fuso e cobertura; usar fuso de referência definido pelo projeto (sugestão America/Sao_Paulo para apresentação brasileira) e timestamps persistidos em padrão consistente.

### 6.1 Motor de detecção

Aplicar regras configuráveis por plataforma e métrica: crescimento mínimo, base mínima, variação absoluta mínima, qualidade geográfica, atualização e persistência do sinal. Detectar aceleração comparando taxas de janelas sucessivas; considerar sazonalidade e anomalias de coleta quando houver histórico suficiente. Evitar alertas por bases pequenas ou dados atrasados. Como configuração inicial apenas para testes: crescimento >= 25%, base >= 100 unidades e variação absoluta >= 50, quando a métrica for contagem compatível. Calibrar limites antes da produção; não tratá-los como regras definitivas.

### 6.2 Classificação da origem

- Campanha identificada: evidência de mídia paga ou ação promocional relacionada ao sinal.
- Possível crescimento espontâneo: sinal consistente sem campanha conhecida, mas sem comprovação de ausência de influência paga.
- Orgânico confirmado: somente quando a fonte e a evidência permitem confirmar a natureza orgânica da métrica.
- Indeterminado: cobertura insuficiente para atribuição.

Manter separadas a intensidade do crescimento, a confiança dos dados, a origem provável e a prioridade comercial. Um índice composto é opcional; se usado, publicar metodologia, versão, pesos e tratamento de dados ausentes, sem substituir os valores originais.

## 7. Fluxo automático do Radar

Coleta → normalização → validação → armazenamento histórico → cálculo → detecção → destaque no mapa → alerta → monitoramento → recomendação → prospecção.

Reutilizar scheduler, filas e serviços existentes; se ausentes, propor alternativa compatível. Frequência de coleta configurável conforme disponibilidade e limites de cada fonte. O processo deve ser idempotente e retomar falhas sem duplicar registros. Alertas devem possuir chave estável de agrupamento por artista, território, métrica/plataforma e episódio de crescimento. Atualizar episódio ativo com novas evidências; permitir reabertura de novo episódio após encerramento conforme regra configurável. Registrar versão da regra e alterações de status.

Estados sugeridos do monitoramento: novo, em análise, acompanhado, encaminhado, encerrado. Não confundir estado do alerta com estado da oportunidade comercial. Alertas não devem desaparecer silenciosamente quando a fonte falhar; indicar desatualização.

## 8. Prospecção comercial e outras ações

Ao detectar movimento relevante, recomendar ações contextualizadas: contratantes de shows, produtores, promotores, casas de shows, festivais e eventos, rádios, veículos, influenciadores, mídia geolocalizada, planejamento de apresentações e patrocinadores. Recomendações devem explicar a relação entre evidência digital, região e ação. Crescimento de audiência não garante demanda de shows ou receita.

Disponibilizar ação “Iniciar prospecção” que reutilize o módulo comercial e transfira artista, cidade/UF, alerta, fontes, métrica, período, variação, confiança, justificativa e ação sugerida. Registrar responsável, status e histórico quando disponíveis. Permitir acompanhar conversão do sinal em oportunidade e resultado comercial. Evitar duplicação de oportunidades ativas. Não inventar contatos ou enviar mensagens automaticamente sem autorização e regras próprias do módulo comercial.

## 9. Contrato lógico de dados (adaptar ao esquema existente)

| Entidade lógica | Campos essenciais |
|---|---|
| Perfil artístico | artist_id, platform, external_id, identity_status |
| Território | territory_id, country, uf, municipality_code, name, granularity |
| Observação | observation_id, artist_id, platform, metric, unit, territory_id, window_start/end, value, collected_at, source_ref, geo_method, quality |
| Crescimento | growth_id, current_observation_id, baseline_observation_id, delta, growth_pct nullable, calculation_version, quality |
| Alerta | alert_id, episode_key, artist_id, territory_id, growth_refs, rule_version, intensity, confidence, origin_class, status, detected_at, updated_at |
| Oportunidade | opportunity_id, alert_id, action_type, reason, owner, status, created_at |
| Execução de coleta | run_id, connector, started_at, finished_at, status, coverage, error_code |

Usar chaves estrangeiras ou relações equivalentes, índices para filtros por artista/território/plataforma/período e unicidade compatível com idempotência. Preservar referências às observações de origem. Não armazenar tokens no front-end, logs ou payloads públicos. Proteger acesso por usuário/organização conforme o modelo do projeto.

## 10. Interfaces de serviço sugeridas

Não criar rotas duplicadas caso existam equivalentes. Nomes abaixo são conceituais:

- `GET /radar/map`: filtros e agregações territoriais, indicadores e cobertura.
- `GET /radar/territories/{id}`: detalhes locais e artistas elegíveis.
- `GET /radar/alerts`: alertas paginados com filtros.
- `GET /radar/alerts/{id}`: evidências, histórico e recomendações.
- `POST /radar/alerts/{id}/opportunities`: encaminhamento idempotente à prospecção, sujeito a permissões.

Respostas devem explicitar `data_status` (disponível, parcial, indisponível, desatualizado), fonte, granularidade, janela e qualidade. Validar filtros, paginação, autorização e isolamento de organizações. Considerar cache com invalidação após coleta; não apresentar cache antigo como dado atual.

## 11. Plano incremental de implementação

1. Inventariar componentes existentes e capacidades de integração; documentar arquivos impactados e lacunas.
2. Definir contrato de dados, normalização geográfica, identidade e migrações aditivas, com estratégia de reversão.
3. Implementar/adaptar coleta e histórico; validar amostras reais autorizadas.
4. Implementar cálculo de crescimento, regras e deduplicação de alertas.
5. Alterar mapa e painel lateral, mantendo compatibilidade com o layout e filtros existentes.
6. Integrar alertas ao monitoramento e prospecção, preservando rastreabilidade.
7. Executar testes automatizados, regressão visual, verificação de permissões e observabilidade; habilitar por configuração ou feature flag quando suportado.
8. Entregar resumo de alterações, comandos de migração/teste, evidências de execução, configurações necessárias e itens bloqueados.

## 12. Critérios de aceite e testes

| Cenário | Resultado esperado |
|---|---|
| Base 1.000, atual 1.420, mesma janela e métrica | +42% e +420 |
| Base zero ou ausente | Novo sinal ou indisponível; nunca infinito |
| Fonte apenas nacional | Sem percentual atribuído à cidade |
| Seleção de artista e Instagram | Apenas indicadores compatíveis com ambos os filtros |
| Descoberta sem artista selecionado | Sinais elegíveis surgem automaticamente no mapa e monitoramento |
| Ausência de campanha conhecida | Não rotular como orgânico confirmado |
| Reprocessamento do mesmo episódio | Nenhum alerta ou oportunidade duplicados |
| Falha de integração | Estado degradado/desatualizado, sem dados fabricados |
| Seleção de município | Painel mostra origem, artista, mídia, métrica, período e evidência |
| Prospecção iniciada | Oportunidade vinculada ao alerta original, com contexto preservado |
| Dados de IBGE alterados | Indicador de crescimento digital permanece inalterado |
| Usuário sem permissão | Acesso e operações negados de acordo com autorização existente |
| Dados de teste | Isolados da produção e identificados como simulados |

Testar também limites de período, fusos, municípios homônimos, agregações sem duplicidade, filtros combinados, métricas incompatíveis, cobertura parcial, concorrência, queda de crescimento, estados vazios, acessibilidade de cores e responsividade. Não declarar testes executados sem execução real.

## 13. Definição de concluído

O mapa prioriza indicadores digitais rastreáveis; os dois modos funcionam com as fontes efetivamente disponíveis; alertas chegam ao monitoramento; oportunidades preservam evidências; ausência de dados é explícita; testes passam e funcionalidades anteriores compatíveis permanecem operacionais. Se faltar acesso a uma API, granularidade, credencial ou infraestrutura, registrar o bloqueio, entregar o que for possível e manter indisponíveis os recursos não comprovados. Não substituir integração real por simulação silenciosa.

## 14. Limitações e decisões pendentes

Esta especificação deriva dos requisitos discutidos com o usuário, não de inspeção do código-fonte. Stack, esquema físico, endpoints definitivos, permissões das APIs, cobertura real, frequência e limites de produção devem ser validados no repositório. Os contratos, estados, limiares de teste e caminhos sugeridos são propostas técnicas ajustáveis. A implementação deve preservar os módulos existentes e registrar qualquer desvio justificado desta especificação.
