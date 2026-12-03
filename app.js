<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>VIBRA APP | Controle de ASO — Gestão Ocupacional</title>
  <meta name="theme-color" content="#007934" />
  <meta name="description" content="Aplicativo corporativo padrão Vibra para controle de ASOs Periódicos e Semestrais com importação do SharePoint." />
  <link rel="manifest" href="manifest.json" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23007934'/%3E%3Crect x='10' y='10' width='44' height='44' rx='10' fill='%23ffffff'/%3E%3Ctext x='32' y='42' text-anchor='middle' font-family='Segoe UI,Arial,sans-serif' font-weight='900' font-size='30' fill='%23007934'%3EV%3C/text%3E%3C/svg%3E" />
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="app-shell">
    <!-- Vibra Corporate Top Header -->
    <header class="vibra-header">
      <div class="vibra-topbar">
        <div class="vibra-brand-group">
          <div class="vibra-logo-mark" aria-hidden="true">V</div>
          <span class="vibra-wordmark">VIBRA</span>
          <span class="vibra-app-pill">APP</span>
          <span class="vibra-divider" aria-hidden="true"></span>
          <div class="vibra-unit-group">
            <span class="vibra-unit-name" id="sidebarUnitName">Unidade Operacional</span>
            <span class="vibra-status-pill" title="Funcionários existentes só podem ser editados na ficha já criada">
              <span class="status-dot"></span>
              Controle ASO
            </span>
          </div>
        </div>
        <div class="vibra-top-actions">
          <span class="vibra-date-chip" id="todayDisplay"></span>
          <button class="btn btn-primary btn-sm" id="btnTopNewEmployee" type="button">
            + Novo Funcionário
          </button>
          <button class="btn btn-vibra-yellow" id="btnQuickImport" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span>Subir SharePoint</span>
          </button>
        </div>
      </div>

      <!-- Vibra Pill Navigation Strip -->
      <nav class="vibra-nav-strip" id="sidebar" aria-label="Menu principal">
        <div class="vibra-nav-pills">
          <button class="nav-item active" data-view="dashboard" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>
            <span>Painel Geral</span>
          </button>
          <button class="nav-item" data-view="employees" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            <span>Funcionários &amp; ASOs</span>
            <span class="nav-badge" id="navTotalBadge">0</span>
          </button>
          <button class="nav-item nav-alerts-pill" data-view="alerts" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            <span>Pendências e Vencidos</span>
            <span class="nav-badge danger" id="navAlertBadge">0</span>
          </button>
          <button class="nav-item" data-view="import" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span>Importar SharePoint</span>
          </button>
          <button class="nav-item" data-view="settings" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <span>Admin &amp; Backup</span>
          </button>
        </div>
      </nav>
    </header>

    <!-- Main Content -->
    <div class="main-area">
      <!-- Compact Search Strip -->
      <div class="search-toolbar">
        <div class="search-toolbar-inner">
          <div class="global-search-wrap">
            <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input
              type="search"
              id="globalSearchInput"
              class="global-search-input"
              placeholder="Procurar funcionário por nome, matrícula, CPF, UO ou cargo..."
              autocomplete="off"
            />
            <kbd class="search-kbd">Ctrl+K</kbd>
          </div>
          <div class="rule-badge-inline">
            <strong>Regra de Integridade:</strong> Funcionários já cadastrados só podem ser editados na aba existente.
          </div>
        </div>
      </div>

      <!-- Views Container -->
      <main class="content-wrap">
        <!-- VIEW 1: DASHBOARD -->
        <section class="view active" id="view-dashboard">
          <div class="view-header">
            <div>
              <h1>Painel de Controle de ASO</h1>
              <p class="subtitle">Acompanhamento corporativo de exames <strong>Periódicos (12 meses)</strong> e <strong>Semestrais (6 meses)</strong>.</p>
            </div>
            <div class="header-actions">
              <button class="btn btn-primary btn-sm" id="btnDashNewEmployee" type="button">+ Novo Funcionário</button>
              <button class="btn btn-secondary btn-sm" id="btnLoadSharePointSeed" type="button">Carregar Planilha SharePoint</button>
              <button class="btn btn-ghost btn-sm" id="btnLoadDemoData" type="button">Exemplo</button>
              <button class="btn btn-secondary btn-sm" id="btnExportUrgent" type="button">Exportar CSV</button>
            </div>
          </div>

          <!-- KPI Cards -->
          <div class="kpi-grid">
            <button class="kpi-card danger" data-kpi-filter="vencido" type="button">
              <div class="kpi-top">
                <span class="kpi-label">ASOs VENCIDOS</span>
                <span class="kpi-icon">!</span>
              </div>
              <div class="kpi-value" id="kpiVencidos">0</div>
              <div class="kpi-meta" id="kpiVencidosMeta">0 Periódico · 0 Semestral</div>
            </button>

            <button class="kpi-card warning" data-kpi-filter="vencendo" type="button">
              <div class="kpi-top">
                <span class="kpi-label">VENCENDO EM BREVE</span>
                <span class="kpi-icon">⏱</span>
              </div>
              <div class="kpi-value" id="kpiVencendo">0</div>
              <div class="kpi-meta" id="kpiVencendoMeta">Próximos 30 dias</div>
            </button>

            <button class="kpi-card pending" data-kpi-filter="pendente" type="button">
              <div class="kpi-top">
                <span class="kpi-label">PENDENTES</span>
                <span class="kpi-icon">⏳</span>
              </div>
              <div class="kpi-value" id="kpiPendentes">0</div>
              <div class="kpi-meta" id="kpiPendentesMeta">Sem data ou aguardando exame</div>
            </button>

            <button class="kpi-card success" data-kpi-filter="em_dia" type="button">
              <div class="kpi-top">
                <span class="kpi-label">EM DIA</span>
                <span class="kpi-icon">✓</span>
              </div>
              <div class="kpi-value" id="kpiEmDia">0</div>
              <div class="kpi-meta" id="kpiEmDiaMeta">0% de conformidade</div>
            </button>
          </div>

          <!-- Two Column Dashboard Breakdown -->
          <div class="dashboard-grid">
            <div class="card">
              <div class="card-header">
                <div>
                  <h2>Atenção Prioritária</h2>
                  <p class="card-subtitle">Funcionários com ASO vencido, vencendo ou pendente</p>
                </div>
                <button class="btn btn-secondary btn-sm" id="btnSeeAllAlerts" type="button">Ver todos →</button>
              </div>
              <div class="priority-list" id="priorityList"></div>
            </div>

            <div class="stack-col">
              <div class="card">
                <div class="card-header">
                  <div>
                    <h2>Resumo por Periodicidade</h2>
                    <p class="card-subtitle">Comparativo Periódico vs. Semestral</p>
                  </div>
                </div>
                <div id="periodicitySummary" class="periodicity-summary"></div>
              </div>

              <div class="card">
                <div class="card-header">
                  <div>
                    <h2>Pendências por UO</h2>
                    <p class="card-subtitle">UOs com maior volume de atenção</p>
                  </div>
                </div>
                <div id="sectorSummary" class="sector-summary"></div>
              </div>
            </div>
          </div>
        </section>

        <!-- VIEW 2: EMPLOYEES & SEARCH -->
        <section class="view" id="view-employees">
          <div class="view-header">
            <div>
              <h1>Efetivo &amp; Controle de ASO</h1>
              <p class="subtitle">Procure colaboradores, filtre por UO/cargo/periodicidade, cadastre novos ou edite a ficha existente.</p>
            </div>
            <div class="header-actions">
              <button class="btn btn-primary btn-sm" id="btnNewEmployee" type="button">+ Novo Funcionário</button>
              <button class="btn btn-secondary btn-sm" id="btnExportFiltered" type="button">Exportar CSV</button>
            </div>
          </div>

          <!-- Filter Bar -->
          <div class="card filter-card">
            <div class="status-tabs" id="statusFilterTabs">
              <button class="tab-chip active" data-status="all" type="button">Todos <span class="chip-count" id="countAll">0</span></button>
              <button class="tab-chip danger" data-status="vencido" type="button">Vencidos <span class="chip-count" id="countVencido">0</span></button>
              <button class="tab-chip warning" data-status="vencendo" type="button">Vencendo <span class="chip-count" id="countVencendo">0</span></button>
              <button class="tab-chip pending" data-status="pendente" type="button">Pendentes <span class="chip-count" id="countPendente">0</span></button>
              <button class="tab-chip success" data-status="em_dia" type="button">Em Dia <span class="chip-count" id="countEmDia">0</span></button>
            </div>

            <div class="filter-controls">
              <div class="input-group">
                <label for="tableSearchInput">Buscar funcionário</label>
                <input type="search" id="tableSearchInput" placeholder="Nome, matrícula, CPF, UO ou cargo..." />
              </div>
              <div class="input-group">
                <label for="filterPeriodicity">Periodicidade do ASO</label>
                <select id="filterPeriodicity">
                  <option value="all">Todas (Periódico e Semestral)</option>
                  <option value="periodico">Periódico (12 meses)</option>
                  <option value="semestral">Semestral (6 meses)</option>
                </select>
              </div>
              <div class="input-group">
                <label for="filterSector">UO (Unidade Operacional)</label>
                <select id="filterSector">
                  <option value="all">Todas as UOs</option>
                </select>
              </div>
              <div class="input-group">
                <label for="filterSort">Ordenar por</label>
                <select id="filterSort">
                  <option value="urgency">Urgência (Vencidos primeiro)</option>
                  <option value="due_asc">Próximo vencimento (mais cedo)</option>
                  <option value="name_asc">Nome (A–Z)</option>
                  <option value="sector_asc">UO (A–Z)</option>
                </select>
              </div>
            </div>
          </div>

          <!-- Employees Table -->
          <div class="card table-card">
            <div class="table-responsive">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Funcionário</th>
                    <th>UO</th>
                    <th>Cargo</th>
                    <th>Periodicidade</th>
                    <th>Último ASO</th>
                    <th>Próximo Vencimento</th>
                    <th>Status</th>
                    <th>Anexo ASO</th>
                    <th class="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody id="employeesTableBody"></tbody>
              </table>
            </div>
            <div class="empty-state hidden" id="employeesEmptyState">
              <div class="empty-icon">📋</div>
              <h3>Nenhum funcionário encontrado</h3>
              <p>Importe uma planilha do SharePoint ou clique em <strong>+ Novo Funcionário</strong> para cadastrar.</p>
            </div>
          </div>
        </section>

        <!-- VIEW 3: ALERTS (VENCIDOS / VENCENDO / PENDENTES) -->
        <section class="view" id="view-alerts">
          <div class="view-header">
            <div>
              <h1>Pendências, Vencendo e Vencidos</h1>
              <p class="subtitle">Visão direta para cobrança, agendamento e regularização dos exames ocupacionais.</p>
            </div>
            <div class="header-actions">
              <button class="btn btn-secondary btn-sm" id="btnPrintAlerts" type="button">Imprimir Relatório</button>
              <button class="btn btn-primary btn-sm" id="btnExportAlertsOnly" type="button">Exportar Pendências (CSV)</button>
            </div>
          </div>

          <div class="alerts-columns">
            <div class="card alert-col">
              <div class="alert-col-header danger">
                <h3>Vencidos</h3>
                <span class="badge danger" id="alertColVencidosCount">0</span>
              </div>
              <div class="alert-col-list" id="alertColVencidos"></div>
            </div>

            <div class="card alert-col">
              <div class="alert-col-header warning">
                <h3>Vencendo em breve</h3>
                <span class="badge warning" id="alertColVencendoCount">0</span>
              </div>
              <div class="alert-col-list" id="alertColVencendo"></div>
            </div>

            <div class="card alert-col">
              <div class="alert-col-header pending">
                <h3>Pendentes</h3>
                <span class="badge pending" id="alertColPendentesCount">0</span>
              </div>
              <div class="alert-col-list" id="alertColPendentes"></div>
            </div>
          </div>
        </section>

        <!-- VIEW 4: SHAREPOINT IMPORT WIZARD -->
        <section class="view" id="view-import">
          <div class="view-header">
            <div>
              <h1>Importar Dados do SharePoint</h1>
              <p class="subtitle">Suba sua planilha exportada do SharePoint (<code>.xlsx</code>, <code>.csv</code>) ou cole a tabela diretamente. O sistema organiza as colunas de UO, Cargo e Periodicidade e <strong>bloqueia duplicação de funcionários já existentes</strong>.</p>
            </div>
          </div>

          <div class="card import-step" id="importStepUpload">
            <div class="dropzone" id="importDropzone">
              <input type="file" id="importFileInput" accept=".xlsx,.csv,.tsv,.txt,.xls" hidden />
              <div class="dropzone-icon">📊</div>
              <h3>Arraste a planilha do SharePoint aqui ou clique para selecionar</h3>
              <p>Aceita arquivos <strong>Excel (.xlsx)</strong>, <strong>CSV (.csv)</strong> exportados do SharePoint ou texto tabulado.</p>
              <button type="button" class="btn btn-primary" id="btnSelectFile">Escolher Arquivo do SharePoint</button>
            </div>

            <div class="divider-text"><span>ou cole os dados copiados diretamente da lista do SharePoint / Excel</span></div>

            <div class="paste-box">
              <textarea id="importPasteTextarea" rows="5" placeholder="Cole aqui as células copiadas do SharePoint ou Excel (incluindo a linha de cabeçalho)..."></textarea>
              <div class="paste-actions">
                <button type="button" class="btn btn-secondary" id="btnParsePasted">Analisar Texto Colado</button>
              </div>
            </div>
          </div>

          <!-- Step 2: Sheet & Column Mapping -->
          <div class="card import-step hidden" id="importStepMapping">
            <div class="card-header">
              <div>
                <h2>1. Conferir Colunas da Planilha</h2>
                <p class="card-subtitle" id="importFileInfo">Arquivo carregado</p>
              </div>
              <div class="header-actions">
                <div class="sheet-selector hidden" id="sheetSelectorWrap">
                  <label for="sheetSelector">Aba do Excel:</label>
                  <select id="sheetSelector"></select>
                </div>
                <button class="btn btn-ghost btn-sm" id="btnResetImport" type="button">Trocar arquivo</button>
              </div>
            </div>

            <div class="mapping-grid" id="mappingGrid"></div>

            <div class="preview-box">
              <h4>Amostra das primeiras linhas detectadas</h4>
              <div class="table-responsive">
                <table class="data-table compact" id="importRawPreviewTable"></table>
              </div>
            </div>

            <div class="step-footer">
              <button class="btn btn-primary" id="btnAnalyzeImport" type="button">Analisar Duplicidades e Validar Dados →</button>
            </div>
          </div>

          <!-- Step 3: Conflict Resolution & Anti-Duplication Review -->
          <div class="card import-step hidden" id="importStepReview">
            <div class="card-header">
              <div>
                <h2>2. Validação e Proteção Contra Duplicidade</h2>
                <p class="card-subtitle">Funcionários já existentes no sistema são detectados automaticamente e <strong>não podem ser incluídos como duplicados</strong>.</p>
              </div>
              <button class="btn btn-ghost btn-sm" id="btnBackToMapping" type="button">← Ajustar colunas</button>
            </div>

            <div class="import-summary-pills" id="importSummaryPills"></div>

            <div class="import-policy-box">
              <div class="policy-info">
                <strong>Comportamento para funcionários já cadastrados no sistema:</strong>
                <p>Por padrão, registros já existentes são <strong>ignorados na importação</strong> para que você edite somente a ficha/aba já criada. Se quiser atualizar apenas a data/periodicidade de ASO dos registros já existentes (sem criar duplicado), escolha abaixo:</p>
              </div>
              <select id="existingPolicySelect" class="policy-select">
                <option value="skip">Ignorar existentes — manter apenas edição manual na aba criada (Recomendado)</option>
                <option value="update_aso">Atualizar somente dados de ASO nos existentes (nunca criar duplicado)</option>
              </select>
            </div>

            <div class="table-responsive">
              <table class="data-table compact">
                <thead>
                  <tr>
                    <th>Linha</th>
                    <th>Situação no Sistema</th>
                    <th>Nome</th>
                    <th>Matrícula / CPF</th>
                    <th>UO</th>
                    <th>Cargo</th>
                    <th>Periodicidade</th>
                    <th>Último ASO</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody id="importReviewBody"></tbody>
              </table>
            </div>

            <div class="step-footer">
              <button class="btn btn-ghost" id="btnCancelImport" type="button">Cancelar</button>
              <button class="btn btn-primary" id="btnConfirmImport" type="button">Confirmar Importação</button>
            </div>
          </div>
        </section>

        <!-- VIEW 5: SETTINGS & BACKUP -->
        <section class="view" id="view-settings">
          <div class="view-header">
            <div>
              <h1>Administração, Parâmetros e Backup</h1>
              <p class="subtitle">Configure prazos de alerta, nome da unidade, backup dos dados locais e histórico do SharePoint.</p>
            </div>
          </div>

          <div class="settings-grid">
            <div class="card">
              <h2>Sincronização entre aparelhos</h2>
              <p class="card-subtitle">Os registros ficam salvos neste aparelho e também na nuvem do projeto SSMA. Assim o que você editar no celular aparece no computador, e vice-versa.</p>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px">
                <span id="syncPill" style="display:inline-flex;align-items:center;gap:7px;padding:7px 13px;border-radius:999px;font-size:12.5px;font-weight:700;background:#EEF0F2;color:#5B636E">
                  <span id="syncDot" style="width:8px;height:8px;border-radius:50%;background:#8A968F;display:block"></span>
                  <span id="syncTxt">Verificando…</span>
                </span>
                <button class="btn btn-secondary btn-sm" id="btnSyncNow" type="button">Sincronizar agora</button>
              </div>
              <p style="font-size:12px;color:#64748b;margin-top:10px;line-height:1.5" id="syncInfo">Ainda não sincronizou neste aparelho.</p>
              <p style="font-size:12px;color:#64748b;line-height:1.5">Em caso de edições simultâneas, vale a última alteração salva. Sem internet, o app continua funcionando e envia quando a conexão voltar.</p>
            </div>

            <div class="card">
              <h2>Parâmetros de ASO</h2>
              <form id="settingsForm" class="form-stack">
                <div class="input-group">
                  <label for="settingUnitName">Nome da Unidade / UO</label>
                  <input type="text" id="settingUnitName" placeholder="Ex.: GASP / BAVGRU / Unidade Operacional" />
                </div>
                <div class="input-group">
                  <label for="settingWarningDays">Considerar "Vencendo" com quantos dias de antecedência?</label>
                  <select id="settingWarningDays">
                    <option value="15">15 dias antes do vencimento</option>
                    <option value="30">30 dias antes do vencimento (Padrão)</option>
                    <option value="45">45 dias antes do vencimento</option>
                    <option value="60">60 dias antes do vencimento</option>
                    <option value="90">90 dias antes do vencimento</option>
                  </select>
                </div>
                <div class="input-group">
                  <label>Regras de Periodicidade</label>
                  <div class="static-rules">
                    <div><strong>Periódico:</strong> vencimento calculado +12 meses após o último ASO.</div>
                    <div><strong>Semestral:</strong> vencimento calculado +6 meses após o último ASO.</div>
                  </div>
                </div>
                <button type="submit" class="btn btn-primary">Salvar Configurações</button>
              </form>
            </div>

            <div class="card">
              <h2>Backup e Restauração de Dados</h2>
              <p class="card-subtitle">Os dados ficam salvos localmente neste aplicativo no seu navegador/computador. Faça backups periódicos em JSON ou CSV.</p>
              <div class="backup-actions">
                <button class="btn btn-secondary" id="btnExportJsonBackup" type="button">Baixar Backup Completo (.json)</button>
                <button class="btn btn-secondary" id="btnImportJsonBackupTrigger" type="button">Restaurar Backup (.json)</button>
                <input type="file" id="importJsonBackupInput" accept=".json" hidden />
                <button class="btn btn-danger-outline" id="btnClearAllData" type="button">Limpar Todos os Dados</button>
              </div>
              <hr class="sep" />
              <h3>Últimas Importações do SharePoint</h3>
              <div id="importHistoryList" class="import-history-list"></div>
            </div>
          </div>
        </section>
      </main>
    </div>
  </div>

  <!-- MODAL 1: NEW EMPLOYEE (WITH STRICT ANTI-DUPLICATION GUARD) -->
  <div class="modal-backdrop hidden" id="newEmployeeModal" role="dialog" aria-modal="true" aria-labelledby="newEmpTitle">
    <div class="modal-card">
      <div class="modal-header">
        <div>
          <h2 id="newEmpTitle">Novo Funcionário</h2>
          <p class="modal-subtitle">Cadastro permitido somente se o funcionário ainda não existir no sistema.</p>
        </div>
        <button class="icon-btn" data-close-modal="newEmployeeModal" aria-label="Fechar" type="button">✕</button>
      </div>

      <!-- Duplicate Blocker Alert -->
      <div class="duplicate-blocker hidden" id="duplicateBlockerBanner">
        <div class="duplicate-blocker-icon">⛔</div>
        <div class="duplicate-blocker-body">
          <strong>Funcionário já existente no sistema!</strong>
          <p id="duplicateBlockerText">Não é permitido incluir dados de um funcionário que já possui cadastro. Você deve editar somente a ficha já criada.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btnOpenExistingFromDuplicate">
            Abrir e Editar Aba Já Criada →
          </button>
        </div>
      </div>

      <form id="newEmployeeForm" class="modal-body">
        <div class="form-grid">
          <div class="input-group span-2">
            <label for="newNome">Nome Completo \*</label>
            <input type="text" id="newNome" required placeholder="Ex.: Maria Aparecida Silva" />
          </div>
          <div class="input-group">
            <label for="newMatricula">Matrícula / RE</label>
            <input type="text" id="newMatricula" placeholder="Ex.: 10452" />
          </div>
          <div class="input-group">
            <label for="newCpf">CPF</label>
            <input type="text" id="newCpf" placeholder="000.000.000-00" maxlength="14" />
          </div>
          <div class="input-group">
            <label for="newSetor">UO (Unidade Operacional) \*</label>
            <input type="text" id="newSetor" required placeholder="Ex.: OP GASP / BAVGRU" list="sectorsDatalist" />
          </div>
          <div class="input-group">
            <label for="newCargo">Cargo / Função \*</label>
            <input type="text" id="newCargo" required placeholder="Ex.: Operador de Abastecimento" />
          </div>
          <div class="input-group">
            <label for="newPeriodicidade">Periodicidade do ASO \*</label>
            <select id="newPeriodicidade" required>
              <option value="periodico">Periódico (12 meses)</option>
              <option value="semestral">Semestral (6 meses)</option>
            </select>
          </div>
          <div class="input-group">
            <label for="newSituacaoAso">Situação Inicial do ASO</label>
            <select id="newSituacaoAso">
              <option value="realizado">Informar último ASO realizado</option>
              <option value="pendente">Pendente (sem ASO / aguardando)</option>
              <option value="agendado">Agendado (pendente realização)</option>
            </select>
          </div>
          <div class="input-group" id="newDataAsoWrap">
            <label for="newDataAso">Data do Último ASO</label>
            <input type="date" id="newDataAso" />
          </div>
          <div class="input-group hidden" id="newDataAgendadaWrap">
            <label for="newDataAgendada">Data Agendada</label>
            <input type="date" id="newDataAgendada" />
          </div>
          <div class="input-group span-2">
            <label for="newAttachmentFile">Anexar ASO (PDF ou Imagem — opcional)</label>
            <input type="file" id="newAttachmentFile" accept=".pdf,.png,.jpg,.jpeg,.webp" />
          </div>
          <div class="input-group span-2">
            <label for="newObs">Observações</label>
            <textarea id="newObs" rows="2" placeholder="Exames complementares, restrições, clínica..."></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" data-close-modal="newEmployeeModal">Cancelar</button>
          <button type="submit" class="btn btn-primary" id="btnSubmitNewEmployee">Cadastrar Funcionário</button>
        </div>
      </form>
    </div>
  </div>

  <!-- MODAL 2: EXISTING EMPLOYEE TABBED EDITOR ("EDITAR A ABA JÁ CRIADA") -->
  <div class="modal-backdrop hidden" id="editEmployeeModal" role="dialog" aria-modal="true" aria-labelledby="editEmpTitle">
    <div class="modal-card modal-lg">
      <div class="modal-header">
        <div>
          <div class="edit-title-row">
            <h2 id="editEmpTitle">Ficha do Funcionário</h2>
            <span class="badge" id="editEmpStatusBadge">Status</span>
          </div>
          <p class="modal-subtitle" id="editEmpSubtitle">Matrícula · UO · Cargo</p>
        </div>
        <button class="icon-btn" data-close-modal="editEmployeeModal" aria-label="Fechar" type="button">✕</button>
      </div>

      <!-- Tabs inside Existing Employee Record -->
      <div class="modal-tabs" role="tablist">
        <button type="button" class="modal-tab active" data-emp-tab="dados">Editar Ficha &amp; ASO Atual</button>
        <button type="button" class="modal-tab" data-emp-tab="renovar">Registrar Novo ASO (Renovação)</button>
        <button type="button" class="modal-tab" data-emp-tab="historico">Histórico de ASOs (<span id="editHistoryCount">0</span>)</button>
      </div>

      <!-- Tab 1: Edit Existing Record -->
      <form id="editEmployeeForm" class="modal-body emp-tab-panel active" data-panel="dados">
        <input type="hidden" id="editEmpId" />
        <div class="aso-summary-banner" id="editAsoSummaryBanner"></div>
        <div class="form-grid">
          <div class="input-group span-2">
            <label for="editNome">Nome Completo \*</label>
            <input type="text" id="editNome" required />
          </div>
          <div class="input-group">
            <label for="editMatricula">Matrícula / RE</label>
            <input type="text" id="editMatricula" />
          </div>
          <div class="input-group">
            <label for="editCpf">CPF</label>
            <input type="text" id="editCpf" maxlength="14" />
          </div>
          <div class="input-group">
            <label for="editSetor">UO (Unidade Operacional) \*</label>
            <input type="text" id="editSetor" required list="sectorsDatalist" />
          </div>
          <div class="input-group">
            <label for="editCargo">Cargo / Função</label>
            <input type="text" id="editCargo" placeholder="Informe o cargo do funcionário" />
          </div>
          <div class="input-group">
            <label for="editPeriodicidade">Periodicidade do ASO \*</label>
            <select id="editPeriodicidade" required>
              <option value="periodico">Periódico (12 meses)</option>
              <option value="semestral">Semestral (6 meses)</option>
            </select>
          </div>
          <div class="input-group">
            <label for="editSituacaoAso">Situação do ASO</label>
            <select id="editSituacaoAso">
              <option value="realizado">Realizado (com data)</option>
              <option value="pendente">Pendente (aguardando exame)</option>
              <option value="agendado">Agendado</option>
            </select>
          </div>
          <div class="input-group">
            <label for="editDataAso">Data do Último ASO</label>
            <input type="date" id="editDataAso" />
          </div>
          <div class="input-group">
            <label for="editDataAgendada">Data Agendada (se houver)</label>
            <input type="date" id="editDataAgendada" />
          </div>
          <div class="input-group">
            <label for="editStatusFuncional">Vínculo na Unidade</label>
            <select id="editStatusFuncional">
              <option value="ativo">Ativo</option>
              <option value="afastado">Afastado (INSS / Licença)</option>
              <option value="desligado">Desligado</option>
            </select>
          </div>
          <div class="input-group">
            <label for="editClinica">Clínica / Médico</label>
            <input type="text" id="editClinica" placeholder="Opcional" />
          </div>
          <div class="input-group span-2">
            <label for="editObs">Observações</label>
            <textarea id="editObs" rows="2"></textarea>
          </div>
        </div>

        <!-- Documento ASO Anexado -->
        <div class="attachment-panel" id="editAttachmentPanel"></div>
        <input type="file" id="editAttachmentInput" accept=".pdf,.png,.jpg,.jpeg,.webp" hidden />

        <div class="modal-footer between">
          <button type="button" class="btn btn-danger-outline btn-sm" id="btnDeleteEmployee">Excluir Funcionário</button>
          <div class="footer-right">
            <button type="button" class="btn btn-ghost" data-close-modal="editEmployeeModal">Fechar</button>
            <button type="submit" class="btn btn-primary">Salvar Alterações</button>
          </div>
        </div>
      </form>

      <!-- Tab 2: Renew ASO -->
      <form id="renewAsoForm" class="modal-body emp-tab-panel hidden" data-panel="renovar">
        <div class="info-callout">
          Ao registrar a renovação, o ASO anterior é preservado automaticamente na aba <strong>Histórico de ASOs</strong> e o novo vencimento é recalculado.
        </div>
        <div class="form-grid">
          <div class="input-group">
            <label for="renewTipo">Periodicidade do Exame</label>
            <select id="renewTipo">
              <option value="periodico">Periódico (12 meses)</option>
              <option value="semestral">Semestral (6 meses)</option>
            </select>
          </div>
          <div class="input-group">
            <label for="renewData">Data de Realização do Novo ASO \*</label>
            <input type="date" id="renewData" required />
          </div>
          <div class="input-group">
            <label for="renewResultado">Resultado / Parecer</label>
            <select id="renewResultado">
              <option value="Apto">Apto</option>
              <option value="Apto com restrições">Apto com restrições</option>
              <option value="Inapto temporário">Inapto temporário</option>
            </select>
          </div>
          <div class="input-group">
            <label for="renewClinica">Clínica / Médico</label>
            <input type="text" id="renewClinica" placeholder="Nome da clínica ou médico" />
          </div>
          <div class="input-group span-2">
            <label for="renewAttachmentFile">Anexar PDF / Imagem deste novo ASO (opcional)</label>
            <input type="file" id="renewAttachmentFile" accept=".pdf,.png,.jpg,.jpeg,.webp" />
          </div>
          <div class="input-group span-2">
            <label for="renewObs">Observações deste ASO</label>
            <textarea id="renewObs" rows="2" placeholder="Ex.: Audiometria, espirometria, retorno..."></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" data-close-modal="editEmployeeModal">Fechar</button>
          <button type="submit" class="btn btn-primary">Registrar Novo ASO</button>
        </div>
      </form>

      <!-- Tab 3: ASO History -->
      <div class="modal-body emp-tab-panel hidden" data-panel="historico">
        <div id="editHistoryList" class="history-list"></div>
        <input type="file" id="historyAttachmentInput" accept=".pdf,.png,.jpg,.jpeg,.webp" hidden />
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-close-modal="editEmployeeModal">Fechar</button>
        </div>
      </div>
    </div>
  </div>

  <!-- MODAL 3: INLINE ASO ATTACHMENT VIEWER (PDF / IMAGE) -->
  <div class="modal-backdrop hidden" id="attachmentViewerModal" role="dialog" aria-modal="true" aria-labelledby="viewerModalTitle">
    <div class="modal-card modal-xl">
      <div class="modal-header">
        <div>
          <h2 id="viewerModalTitle">Documento ASO</h2>
          <p class="modal-subtitle" id="viewerModalSubtitle"></p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="btnViewerOpenNewTab">Abrir em nova janela</button>
          <button type="button" class="btn btn-primary btn-sm" id="btnViewerDownload">Baixar Arquivo</button>
          <button class="icon-btn" data-close-modal="attachmentViewerModal" aria-label="Fechar" type="button">✕</button>
        </div>
      </div>
      <div class="modal-body">
        <div class="viewer-frame-wrap" id="viewerFrameWrap"></div>
      </div>
    </div>
  </div>

  <datalist id="sectorsDatalist"></datalist>
  <div class="toast-container" id="toastContainer" aria-live="polite"></div>
  <script src="xlsx-parser.js"></script>
  <script src="sharepoint-seed.js"></script>
  <script src="app.js"></script>
</body>
</html>
