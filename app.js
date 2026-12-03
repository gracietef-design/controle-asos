(function () {
  "use strict";

  const DB_NAME = "ControleASO_DB";
  const DB_VERSION = 2;
  const STORE_NAME = "app_state";
  const ATTACHMENT_STORE = "attachments";
  const LS_KEY = "controle_aso_state_v1";

  const DEFAULT_STATE = {
    employees: [], // ASO records
    trainings: [], // Training records (OPAV)
    importHistory: [], // ASO import history
    trainingImportHistory: [], // Training import history
    settings: {
      unitName: "Unidade Operacional",
      warningDays: 30
    },
    removidos: {},
    removidosTrainings: {}
  };

  let state = structuredClone(DEFAULT_STATE);
  let activeView = "dashboard";
  let activeDashboardSubTab = "aso"; // 'aso', 'treinamentos', 'both'
  let tableStatusFilter = "all";
  let importSession = null; // { fileName, sheets, selectedSheetIdx, headerRowIdx, mapping, analysis }
  let activeViewerUrl = null;
  let pendingHistoryAttach = null; // { empId, histIdx }

  // Predefined Catalogue Matrix
  const CATALOGUE_NORMAS = [
    { nome: 'ASO - Exame Médico Periódico (PCMSO)', base: 'NR-07 Ministério do Trabalho', freq: 'ANUAL', validade: 12, ch: 0 },
    { nome: 'ASO - Exame Médico Semestral (Audiometria/Toxicologia)', base: 'NR-07 / Diretriz Vibra', freq: 'SEMESTRAL', validade: 6, ch: 0 },
    { nome: 'NR 20 - Segurança e Saúde no Trabalho com Inflamáveis e Combustíveis', base: 'Portaria SEPRT n.º 915', freq: 'BIANUAL', validade: 24, ch: 16 },
    { nome: 'NR 35 - Trabalho em Altura', base: 'NR-35 Ministério do Trabalho', freq: 'BIANUAL', validade: 24, ch: 8 },
    { nome: 'NR 23 - Treinamento de Brigada de Combate a Incêndios', base: 'Instrução Técnica n.º 17', freq: 'ANUAL', validade: 12, ch: 12 },
    { nome: 'RTI - Resgate Técnico Industrial', base: 'Normas de SSMA Operacionais', freq: 'BIANUAL', validade: 24, ch: 16 },
    { nome: 'Fatores Humanos', base: 'RBAC 120 e Instruções SSMA', freq: 'QUINQUENAL', validade: 60, ch: 4 },
    { nome: 'Regras de Ouro da Vibra', base: 'Vibra SSMA Corporate', freq: 'ANUAL', validade: 12, ch: 4 },
    { nome: 'Equipamentos de Proteção Individual', base: 'NR-06 Diretrizes Internas', freq: 'QUINQUENAL', validade: 60, ch: 2 },
    { nome: 'Direção Defensiva em Aeroportos (DDA)', base: 'Regulamento de Segurança Aeroportuária', freq: 'BIANUAL', validade: 24, ch: 8 },
    { nome: 'SGSO - System de Gestão de Segurança Operacional', base: 'RBAC 120 / ANAC', freq: 'BIANUAL', validade: 24, ch: 12 }
  ];

  // =========================================================================
  // STORAGE (IndexedDB + localStorage fallback + Attachment Blob Store)
  // =========================================================================
  function openDb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(ATTACHMENT_STORE)) {
          db.createObjectStore(ATTACHMENT_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function saveAttachmentFile(file) {
    if (!file) return null;
    if (file.size > 20 * 1024 * 1024) {
      throw new Error("O arquivo excede o limite de 20 MB por anexo.");
    }
    const buffer = await file.arrayBuffer();
    const mimeType = file.type || (/\\.pdf$/i.test(file.name) ? "application/pdf" : "application/octet-stream");
    const record = {
      id: "att_" + generateId(),
      fileName: file.name,
      mimeType,
      size: file.size,
      data: buffer,
      uploadedAt: new Date().toISOString()
    };
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ATTACHMENT_STORE, "readwrite");
      const req = tx.objectStore(ATTACHMENT_STORE).put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return {
      attachmentId: record.id,
      fileName: record.fileName,
      mimeType: record.mimeType,
      size: record.size,
      uploadedAt: record.uploadedAt
    };
  }

  async function getAttachmentRecord(attachmentId) {
    if (!attachmentId) return null;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ATTACHMENT_STORE, "readonly");
      const req = tx.objectStore(ATTACHMENT_STORE).get(attachmentId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteAttachmentRecord(attachmentId) {
    if (!attachmentId) return;
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(ATTACHMENT_STORE, "readwrite");
        const req = tx.objectStore(ATTACHMENT_STORE).delete(attachmentId);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Ignore cleanup errors
    }
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToArrayBuffer(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  async function exportAllAttachmentsForBackup() {
    try {
      const db = await openDb();
      const all = await new Promise((resolve, reject) => {
        const tx = db.transaction(ATTACHMENT_STORE, "readonly");
        const req = tx.objectStore(ATTACHMENT_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      return all.map((r) => ({
        id: r.id,
        fileName: r.fileName,
        mimeType: r.mimeType,
        size: r.size,
        uploadedAt: r.uploadedAt,
        base64: arrayBufferToBase64(r.data)
      }));
    } catch {
      return [];
    }
  }

  async function restoreAttachmentsFromBackup(list) {
    if (!Array.isArray(list) || list.length === 0) return;
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ATTACHMENT_STORE, "readwrite");
      const store = tx.objectStore(ATTACHMENT_STORE);
      for (const item of list) {
        if (!item.id || !item.base64) continue;
        store.put({
          id: item.id,
          fileName: item.fileName || "aso.pdf",
          mimeType: item.mimeType || "application/pdf",
          size: item.size || 0,
          uploadedAt: item.uploadedAt || new Date().toISOString(),
          data: base64ToArrayBuffer(item.base64)
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function clearAttachmentsStore() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(ATTACHMENT_STORE, "readwrite");
        const req = tx.objectStore(ATTACHMENT_STORE).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Ignore
    }
  }

  async function loadState() {
    try {
      const db = await openDb();
      const loaded = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get("root");
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (loaded) {
        state = normalizeLoadedState(loaded);
        return;
      }
    } catch {
      // Fallback to localStorage
    }
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        state = normalizeLoadedState(JSON.parse(raw));
      }
    } catch {
      state = structuredClone(DEFAULT_STATE);
    }
  }

  async function saveState() {
    marcarAlterados();
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(state, "root");
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Fallback already persisted in localStorage
    }
    agendarEnvioNuvem();
  }

  function sanitizeEmployeeRecord(emp) {
    if (!emp || typeof emp !== "object") return emp;
    const rawCargo = String(emp.cargo || "").trim();
    if (isPeriodicityOnlyString(rawCargo)) {
      emp.periodicidade = parsePeriodicityValue(rawCargo);
      emp.cargo = "";
    }
    return emp;
  }

  function normalizeLoadedState(raw) {
    const employees = Array.isArray(raw.employees) ? raw.employees.map((e) => sanitizeEmployeeRecord(e)) : [];
    const trainings = Array.isArray(raw.trainings) ? raw.trainings : [];
    return {
      employees,
      trainings,
      importHistory: Array.isArray(raw.importHistory) ? raw.importHistory : [],
      trainingImportHistory: Array.isArray(raw.trainingImportHistory) ? raw.trainingImportHistory : [],
      settings: {
        unitName: raw?.settings?.unitName || "Unidade Operacional",
        warningDays: Number(raw?.settings?.warningDays) || 30
      },
      removidos: raw && typeof raw.removidos === "object" && raw.removidos ? raw.removidos : {},
      removidosTrainings: raw && typeof raw.removidosTrainings === "object" && raw.removidosTrainings ? raw.removidosTrainings : {}
    };
  }

  // =========================================================================
  // DATE & NORMALIZATION UTILITIES
  // =========================================================================
  function todayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseIsoParts(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const [y, m, d] = iso.split("-").map(Number);
    return { y, m, d };
  }

  function addMonthsIso(iso, months) {
    const parts = parseIsoParts(iso);
    if (!parts) return null;
    const targetMonthIndex = parts.m - 1 + months;
    const targetYear = parts.y + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
    const day = Math.min(parts.d, lastDayOfTargetMonth);
    return `${targetYear}-${String(normalizedMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function diffDays(fromIso, toIso) {
    const a = parseIsoParts(fromIso);
    const b = parseIsoParts(toIso);
    if (!a || !b) return null;
    const msA = Date.UTC(a.y, a.m - 1, a.d, 12, 0, 0);
    const msB = Date.UTC(b.y, b.m - 1, b.d, 12, 0, 0);
    return Math.round((msB - msA) / 86400000);
  }

  function formatDateBr(iso) {
    const p = parseIsoParts(iso);
    if (!p) return "—";
    return `${String(p.d).padStart(2, "0")}/${String(p.m).padStart(2, "0")}/${p.y}`;
  }

  function normalizeText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeMatricula(str) {
    const cleaned = String(str || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!cleaned) return "";
    return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+/, "") || "0" : cleaned;
  }

  // =========================================================================
  // ASO & TRAINING STATUS ENGINE
  // =========================================================================
  function getMonthsForPeriodicity(periodicity) {
    return periodicity === "semestral" ? 6 : 12;
  }

  function computeAsoInfo(emp) {
    const today = todayIso();
    const warningDays = Number(state.settings.warningDays) || 30;
    const months = getMonthsForPeriodicity(emp.periodicidade);
    const dueDate = emp.dataUltimoAso ? addMonthsIso(emp.dataUltimoAso, months) : null;
    const daysRemaining = dueDate ? diffDays(today, dueDate) : null;
    
    if (emp.statusFuncional === "desligado") {
      return {
        status: "desligado",
        label: "Desligado",
        detail: "Colaborador desligado",
        badgeClass: "neutral",
        dueDate,
        daysRemaining,
        urgencyScore: 999999
      };
    }

    if (emp.situacaoAso === "pendente" || emp.situacaoAso === "agendado" || !emp.dataUltimoAso) {
      const isScheduled = emp.situacaoAso === "agendado" && emp.dataAgendada;
      const detail = isScheduled ? `Agendado para ${formatDateBr(emp.dataAgendada)}` : "Sem data ou aguardando exame";
      return {
        status: "pendente",
        label: "Pendente",
        detail,
        badgeClass: "pending",
        dueDate,
        daysRemaining,
        urgencyScore: -1000
      };
    }

    if (daysRemaining < 0) {
      const overdue = Math.abs(daysRemaining);
      return {
        status: "vencido",
        label: "Vencido",
        detail: overdue === 1 ? "Venceu ontem" : `Vencido há ${overdue} dias`,
        badgeClass: "danger",
        dueDate,
        daysRemaining,
        urgencyScore: -10000 + daysRemaining
      };
    }

    if (daysRemaining <= warningDays) {
      const detail = daysRemaining === 0 ? "Vence hoje!" : daysRemaining === 1 ? "Vence amanhã" : `Vence em ${daysRemaining} dias`;
      return {
        status: "vencendo",
        label: "Vencendo",
        detail,
        badgeClass: "warning",
        dueDate,
        daysRemaining,
        urgencyScore: daysRemaining
      };
    }

    return {
      status: "em_dia",
      label: "Em Dia",
      detail: `Vence em ${daysRemaining} dias`,
      badgeClass: "success",
      dueDate,
      daysRemaining,
      urgencyScore: 10000 + daysRemaining
    };
  }

  function computeTrainingInfo(tr) {
    const today = new Date('2026-11-25');
    if (!tr.data_treinamento || tr.data_treinamento === 'nan' || tr.data_treinamento === '') {
      return { status: 'Sem vencimento', dias: 0, vencimento: '-' };
    }
    const trainDate = new Date(tr.data_treinamento);
    let addMonths = 12;
    if (tr.frequencia === 'BIANUAL') addMonths = 24;
    else if (tr.frequencia === 'TRIANUAL') addMonths = 36;
    else if (tr.frequencia === 'QUINQUENAL') addMonths = 60;
    else if (tr.frequencia === 'SEMESTRAL') addMonths = 6;
    else if (tr.frequencia === 'CONFORME LEGISLAÇÃO') {
      return { status: 'Sem vencimento', dias: 9999, vencimento: 'Conforme Legislação' };
    }

    const vencDate = new Date(trainDate);
    vencDate.setMonth(vencDate.getMonth() + addMonths);
    const diffDays = Math.ceil((vencDate - today) / (1000 * 60 * 60 * 24));
    
    let status = 'Válido';
    if (diffDays < 0) status = 'Vencido';
    else if (diffDays <= 30) status = 'Vence em 30 dias';
    else if (diffDays <= 60) status = 'Vence em 60 dias';
    else if (diffDays <= 90) status = 'Vence em 90 dias';

    return {
      status,
      dias: diffDays,
      vencimento: vencDate.toISOString().split('T')[0]
    };
  }

  function findExistingEmployee({ nome, matricula, cpf }, excludeId = null) {
    const normCpf = normalizeCpf(cpf);
    const normMat = normalizeMatricula(matricula);
    const normName = normalizeText(nome);
    for (const emp of state.employees) {
      if (excludeId && emp.id === excludeId) continue;
      if (normCpf && normCpf.length >= 6 && normalizeCpf(emp.cpf) === normCpf) {
        return { employee: emp, reason: `CPF (${formatCpfDisplay(emp.cpf)}) já cadastrado no sistema.` };
      }
      if (normMat && normalizeMatricula(emp.matricula) === normMat) {
        return { employee: emp, reason: `Matrícula (${emp.matricula}) já cadastrada no sistema.` };
      }
      if (normName && normalizeText(emp.nome) === normName) {
        return { employee: emp, reason: `Nome "${emp.nome}" já cadastrado no sistema.` };
      }
    }
    return null;
  }

  // =========================================================================
  // TOASTS, NAVIGATION & SUB-PANELS
  // =========================================================================
  function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer") || document.body;
    const toast = document.createElement("div");
    toast.className = `fixed bottom-4 right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg border border-slate-700 text-xs transition-all duration-300 transform translate-y-10 opacity-0`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.remove("translate-y-10", "opacity-0");
    }, 50);
    setTimeout(() => {
      toast.classList.add("translate-y-10", "opacity-0");
      setTimeout(() => toast.remove(), 300);
    }, 3800);
  }

  function switchTab(tabId) {
    activeView = tabId;
    document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
    const target = document.getElementById('view-' + tabId);
    if (target) target.classList.remove('hidden');
    
    document.querySelectorAll('nav button').forEach(el => {
      el.classList.remove('bg-white', 'text-slate-900', 'shadow-sm', 'active-tab-btn');
      el.classList.add('bg-emerald-900/60', 'text-emerald-100');
    });
    
    const activeBtn = document.getElementById('tab-' + tabId);
    if (activeBtn) {
      activeBtn.classList.add('bg-white', 'text-slate-900', 'shadow-sm', 'active-tab-btn');
      activeBtn.classList.remove('bg-emerald-900/60', 'text-emerald-100');
    }
    renderAll();
  }

  function switchDashboardSubPanel(panelType) {
    activeDashboardSubTab = panelType;
    const asoPanel = document.getElementById('dash-subpanel-aso');
    const trainPanel = document.getElementById('dash-subpanel-treinamentos');
    const btnAso = document.getElementById('subtab-aso');
    const btnTrain = document.getElementById('subtab-treinamentos');
    const btnBoth = document.getElementById('subtab-both');

    [btnAso, btnTrain, btnBoth].forEach(btn => {
      if (btn) {
        btn.classList.remove('bg-[#005c3d]', 'text-white', 'shadow');
        btn.classList.add('bg-slate-100', 'text-slate-700', 'hover:bg-slate-200');
      }
    });

    if (panelType === 'aso') {
      if (asoPanel) asoPanel.classList.remove('hidden');
      if (trainPanel) trainPanel.classList.add('hidden');
      if (btnAso) {
        btnAso.classList.add('bg-[#005c3d]', 'text-white', 'shadow');
        btnAso.classList.remove('bg-slate-100', 'text-slate-700');
      }
    } else if (panelType === 'treinamentos') {
      if (asoPanel) asoPanel.classList.add('hidden');
      if (trainPanel) trainPanel.classList.remove('hidden');
      if (btnTrain) {
        btnTrain.classList.add('bg-[#005c3d]', 'text-white', 'shadow');
        btnTrain.classList.remove('bg-slate-100', 'text-slate-700');
      }
    } else if (panelType === 'both') {
      if (asoPanel) asoPanel.classList.remove('hidden');
      if (trainPanel) trainPanel.classList.remove('hidden');
      if (btnBoth) {
        btnBoth.classList.add('bg-[#005c3d]', 'text-white', 'shadow');
        btnBoth.classList.remove('bg-slate-100', 'text-slate-700');
      }
    }
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove("hidden");
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add("hidden");
  }

  // =========================================================================
  // UNIFIED RENDER LOGIC
  // =========================================================================
  function renderAll() {
    if (ASO_DATABASE.length === 0) {
      generateASODataset();
    }

    const enrichedAso = ASO_DATABASE.map(a => ({
      emp: a,
      info: computeAsoInfo(a)
    }));

    const enrichedTrain = state.trainings.map(t => ({
      tr: t,
      info: computeTrainingInfo(t)
    }));

    // Update main metrics & tables
    updateDashboardStats(enrichedAso, enrichedTrain);
    renderASOTable(enrichedAso);
    renderSearchTable(enrichedTrain);
    renderFilaReciclagem(enrichedAso, enrichedTrain);
    renderCatalogueTable();
  }

  function updateDashboardStats(enrichedAso, enrichedTrain) {
    const uoFilter = document.getElementById('dash-uo-filter')?.value || 'ALL';

    // ASO stats
    let filteredAso = enrichedAso;
    if (uoFilter !== 'ALL') {
      filteredAso = enrichedAso.filter(x => x.emp.uo === uoFilter);
    }
    const asoVencidos = filteredAso.filter(x => x.info.status === 'vencido').length;
    const asoVencendo = filteredAso.filter(x => x.info.status === 'vencendo').length;
    const asoPendentes = filteredAso.filter(x => x.info.status === 'pendente').length;
    const asoEmDia = filteredAso.filter(x => x.info.status === 'em_dia').length;

    // Trainings stats
    let filteredTrain = enrichedTrain.filter(t => t.tr.situacao_colaborador === 'ATIVO');
    if (uoFilter !== 'ALL') {
      filteredTrain = filteredTrain.filter(x => x.tr.uo === uoFilter);
    }
    const trainVencidos = filteredTrain.filter(x => x.info.status === 'Vencido').length;
    const trainVencendo = filteredTrain.filter(x => x.info.status === 'Vence em 30 dias').length;
    const trainEmDia = filteredTrain.filter(x => x.info.status === 'Válido' || x.info.status === 'Sem vencimento').length;
    const trainCompliance = filteredTrain.length > 0 ? ((trainEmDia / filteredTrain.length) * 100).toFixed(1) : "100.0";

    // Inject to DOM safely
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setVal('kpi-compliance', trainCompliance + "%");
    setVal('kpi-valid', trainEmDia);
    setVal('kpi-expired', trainVencidos);
    setVal('kpi-30d', trainVencendo);

    // Charting trigger
    renderCharts(filteredTrain);
  }

  let statusChartInstance = null;
  let uoChartInstance = null;

  function renderCharts(filteredTrain) {
    const statusCanvas = document.getElementById('statusChart');
    if (statusCanvas) {
      const valid = filteredTrain.filter(x => x.info.status === 'Válido').length;
      const expired = filteredTrain.filter(x => x.info.status === 'Vencido').length;
      const v30 = filteredTrain.filter(x => x.info.status === 'Vence em 30 dias').length;
      
      const statusCtx = statusCanvas.getContext('2d');
      if (statusChartInstance) statusChartInstance.destroy();
      statusChartInstance = new Chart(statusCtx, {
        type: 'doughnut',
        data: {
          labels: ['Válidos', 'Vencidos', 'Vence em 30d'],
          datasets: [{
            data: [valid, expired, v30],
            backgroundColor: ['#10b981', '#ef4444', '#f59e0b'],
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 8, font: { size: 10, weight: 'bold' } } }
          },
          cutout: '70%'
        }
      });
    }
  }

  function renderASOTable(enrichedAso) {
    const tbody = document.getElementById('aso-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    const filterSt = document.getElementById('aso-filter-status')?.value || 'ALL';
    const filtered = enrichedAso.filter(a => filterSt === 'ALL' || a.info.status === filterSt);

    filtered.forEach(row => {
      const tr = document.createElement('tr');
      tr.className = "hover:bg-slate-50 transition border-b border-slate-100 text-xs";
      tr.innerHTML = `
        <td class="p-4 font-bold text-slate-900">${row.emp.uo}</td>
        <td class="p-4 text-slate-700 font-semibold">${row.emp.empregado}</td>
        <td class="p-4 text-slate-800 font-bold">${row.emp.exame_tipo}</td>
        <td class="p-4 text-[10px] uppercase font-bold text-slate-500">${row.emp.frequencia}</td>
        <td class="p-4 text-slate-600">${formatDateBr(row.emp.data_treinamento)}</td>
        <td class="p-4 font-semibold text-slate-700">${formatDateBr(row.calculated_vencimento)}</td>
        <td class="p-4">${statusBadges[row.info.status] || row.info.status}</td>
        <td class="p-4 text-right">
          <button onclick="triggerAgendamento('${row.emp.empregado}', '${row.emp.exame_tipo}')" class="text-xs text-[#005c3d] hover:text-emerald-900 font-bold bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-100 transition inline-flex items-center gap-1">
            <i class="fa-solid fa-notes-medical"></i> Agendar Exame
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderSearchTable(enrichedTrain) {
    const tbody = document.getElementById('results-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    const uo = document.getElementById('filter-uo')?.value || 'ALL';
    const status = document.getElementById('filter-status')?.value || 'ALL';
    const norma = document.getElementById('filter-norma')?.value || 'ALL';
    const situacao = document.getElementById('filter-situacao')?.value || 'ALL';

    const filtered = enrichedTrain.filter(row => {
      if (uo !== 'ALL' && row.tr.uo !== uo) return false;
      if (status !== 'ALL' && row.info.status !== status) return false;
      if (norma !== 'ALL' && row.tr.norma_treinamento !== norma) return false;
      if (situacao !== 'ALL' && row.tr.situacao_colaborador !== situacao) return false;
      return true;
    });

    const limit = parseInt(document.getElementById('pag-limit')?.value || '15', 10);
    const totalPages = Math.ceil(filtered.length / limit) || 1;
    const pageRows = filtered.slice((CURRENT_PAGE - 1) * limit, CURRENT_PAGE * limit);

    pageRows.forEach(row => {
      const tr = document.createElement('tr');
      tr.className = "hover:bg-slate-50 transition border-b border-slate-100 text-xs";
      tr.innerHTML = `
        <td class="p-4 font-bold text-slate-900">${row.tr.uo}</td>
        <td class="p-4 text-slate-700 font-semibold">${row.tr.empregado || 'Terceiro/Pendente'}</td>
        <td class="p-4 text-slate-800 font-bold max-w-[200px] truncate" title="${row.tr.norma_treinamento}">${row.tr.norma_treinamento}</td>
        <td class="p-4 text-[10px] uppercase font-bold text-slate-500">${row.tr.frequencia || 'N/A'}</td>
        <td class="p-4 text-slate-500">${row.tr.modulo || '-'}</td>
        <td class="p-4 text-slate-600">${formatDateBr(row.tr.data_treinamento)}</td>
        <td class="p-4 font-semibold text-slate-700">${formatDateBr(row.info.vencimento)}</td>
        <td class="p-4 font-bold ${row.info.dias < 0 ? 'text-red-600' : 'text-slate-700'}">${row.info.dias === 9999 ? '-' : row.info.dias}</td>
        <td class="p-4">${statusBadges[row.info.status] || row.info.status}</td>
        <td class="p-4 text-right">
          <button onclick="triggerAgendamento('${row.tr.empregado}', '${row.tr.norma_treinamento}')" class="text-xs text-emerald-700 hover:text-emerald-900 font-bold bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200 transition inline-flex items-center gap-1">
            <i class="fa-regular fa-calendar-check"></i> Agendar
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderFilaReciclagem(enrichedAso, enrichedTrain) {
    const tbody = document.getElementById('reciclagem-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    const highGroup = enrichedTrain.filter(r => r.info.status === 'Vencido' && r.tr.situacao_colaborador === 'ATIVO');
    const medGroup = enrichedTrain.filter(r => r.info.status === 'Vence em 30 dias' && r.tr.situacao_colaborador === 'ATIVO');

    const priorityList = [...highGroup, ...medGroup];

    priorityList.forEach(row => {
      const tr = document.createElement('tr');
      tr.className = "hover:bg-slate-50 transition border-b border-slate-100 text-xs";
      tr.innerHTML = `
        <td class="p-4 font-bold text-slate-500">${row.tr.tecnico_seguranca || 'Não atribuído'}</td>
        <td class="p-4 text-slate-900 font-bold">${row.tr.uo}</td>
        <td class="p-4 font-semibold text-slate-800">${row.tr.empregado || 'Pendente'}</td>
        <td class="p-4 text-slate-800 font-medium">${row.tr.norma_treinamento}</td>
        <td class="p-4 font-bold text-slate-700">${row.info.dias} d</td>
        <td class="p-4"><span class="text-red-700 bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-full font-bold">Urgência Crítica</span></td>
        <td class="p-4 text-[11px] text-slate-500 font-bold">Não agendado</td>
        <td class="p-4 text-right">
          <button onclick="triggerAgendamento('${row.tr.empregado}', '${row.tr.norma_treinamento}')" class="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-xl font-bold transition">
            Convocar
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderCatalogueTable() {
    const tbody = document.getElementById('catalogo-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    CATALOGUE_NORMAS.forEach(norm => {
      const tr = document.createElement('tr');
      tr.className = "hover:bg-slate-50 transition border-b border-slate-100 text-xs";
      tr.innerHTML = `
        <td class="p-4 font-bold text-slate-800">${norm.nome}</td>
        <td class="p-4 text-slate-500 font-medium">${norm.base}</td>
        <td class="p-4 font-semibold text-emerald-700">${norm.freq}</td>
        <td class="p-4 font-bold text-slate-700">${norm.validade > 0 ? norm.validade + ' meses' : 'N/A'}</td>
        <td class="p-4 font-bold text-slate-900 text-right">${norm.ch} horas</td>
      `;
      tbody.appendChild(tr);
    });
  }

  function generateASODataset() {
    const employees = [...new Set(state.trainings.map(r => r.empregado).filter(Boolean))];
    ASO_DATABASE = employees.map((emp, idx) => {
      const uo = state.trainings.find(r => r.empregado === emp)?.uo || 'BAVGRU';
      const isSemestral = idx % 5 === 0;
      return {
        uo: uo,
        empregado: emp,
        exame_tipo: 'ASO ' + (isSemestral ? 'Semestral' : 'Periódico'),
        frequencia: isSemestral ? 'SEMESTRAL' : 'ANUAL',
        data_treinamento: isSemestral ? '2026-06-03' : '2025-11-20',
        situacao_colaborador: 'ATIVO'
      };
    });
  }

  // =========================================================================
  // EVENT WIRING
  // =========================================================================
  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.view));
    });
  }

  async function init() {
    await loadState();
    CURRENT_DATABASE = state.trainings;
    bindEvents();
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
