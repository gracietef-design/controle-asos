(function () {
  "use strict";

  const DB_NAME = "ControleASO_DB";
  const DB_VERSION = 2;
  const STORE_NAME = "app_state";
  const ATTACHMENT_STORE = "attachments";
  const LS_KEY = "controle_aso_state_v1";

  const DEFAULT_STATE = {
    employees: [],
    importHistory: [],
    settings: {
      unitName: "Unidade Operacional",
      warningDays: 30
    },
    removidos: {}
  };

  let state = structuredClone(DEFAULT_STATE);
  let activeView = "dashboard";
  let tableStatusFilter = "all";
  let importSession = null;
  let activeViewerUrl = null;
  let pendingHistoryAttach = null;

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
    const mimeType =
      file.type ||
      (/\.pdf$/i.test(file.name) ? "application/pdf" : "application/octet-stream");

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
      // Fallback to localStorage below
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
      // Ignore quota errors on mirror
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
    const employees = Array.isArray(raw.employees)
      ? raw.employees.map((e) => sanitizeEmployeeRecord(e))
      : [];
    return {
      employees,
      importHistory: Array.isArray(raw.importHistory) ? raw.importHistory : [],
      settings: {
        unitName: raw?.settings?.unitName || "Unidade Operacional",
        warningDays: Number(raw?.settings?.warningDays) || 30
      },
      removidos: raw && typeof raw.removidos === "object" && raw.removidos ? raw.removidos : {}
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

  // =========================================================================
  // AUXILIARY NORMALIZATION
  // =========================================================================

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

  function normalizeCpf(str) {
    return String(str || "").replace(/\D/g, "");
  }

  function formatCpfDisplay(cpf) {
    const d = normalizeCpf(cpf);
    if (d.length !== 11) return cpf || "";
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }

  function generateId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return "emp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isPeriodicityOnlyString(raw) {
    const n = normalizeText(raw);
    if (!n) return false;
    return [
      "semestral",
      "aso semestral",
      "periodico",
      "aso periodico",
      "anual",
      "aso anual",
      "6 meses",
      "12 meses",
      "semestral (6 meses)",
      "periodico (12 meses)"
    ].includes(n);
  }

  // =========================================================================
  // ASO STATUS ENGINE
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
      const detail = isScheduled
        ? `Agendado para ${formatDateBr(emp.dataAgendada)}`
        : "Sem registro de ASO / Pendente";
      return {
        status: "pendente",
        label: emp.situacaoAso === "agendado" ? "Pendente (Agendado)" : "Pendente",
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
      const detail =
        daysRemaining === 0
          ? "Vence hoje!"
          : daysRemaining === 1
          ? "Vence amanhã"
          : `Vence em ${daysRemaining} dias`;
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

  // =========================================================================
  // ANTI-DUPLICATION ENGINE
  // =========================================================================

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
  // TOASTS & NAVIGATION
  // =========================================================================

  function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3800);
  }

  function switchView(viewName) {
    activeView = viewName;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    document.querySelectorAll(".view").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    const sidebar = document.getElementById("sidebar");
    if (sidebar) sidebar.classList.remove("open");
    renderAll();
  }

  function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
  }

  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
    if (id === "attachmentViewerModal" && activeViewerUrl) {
      URL.revokeObjectURL(activeViewerUrl);
      activeViewerUrl = null;
      document.getElementById("viewerFrameWrap").innerHTML = "";
    }
  }

  // =========================================================================
  // RENDERING
  // =========================================================================

  function renderAll() {
    const today = new Date();
    document.getElementById("todayDisplay").textContent =
      "Hoje: " +
      today.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });

    document.getElementById("sidebarUnitName").textContent = state.settings.unitName || "Unidade Operacional";

    const enriched = state.employees.map((emp) => ({
      emp: sanitizeEmployeeRecord(emp),
      info: computeAsoInfo(emp)
    }));

    const activeOnly = enriched.filter((x) => x.info.status !== "desligado");

    const counts = {
      all: enriched.length,
      vencido: activeOnly.filter((x) => x.info.status === "vencido").length,
      vencendo: activeOnly.filter((x) => x.info.status === "vencendo").length,
      pendente: activeOnly.filter((x) => x.info.status === "pendente").length,
      em_dia: activeOnly.filter((x) => x.info.status === "em_dia").length
    };

    document.getElementById("navTotalBadge").textContent = counts.all;
    document.getElementById("navAlertBadge").textContent = counts.vencido + counts.vencendo + counts.pendente;

    renderDashboard(enriched, activeOnly, counts);
    renderEmployeesTable(enriched, counts);
    renderAlertsView(activeOnly);
    renderSettingsView();
    updateSectorOptions();
    updateAiAssistant(enriched, activeOnly, counts);
  }

  function renderDashboard(enriched, activeOnly, counts) {
    document.getElementById("kpiVencidos").textContent = counts.vencido;
    document.getElementById("kpiVencendo").textContent = counts.vencendo;
    document.getElementById("kpiPendentes").textContent = counts.pendente;
    document.getElementById("kpiEmDia").textContent = counts.em_dia;

    const vencidosPer = activeOnly.filter((x) => x.info.status === "vencido" && x.emp.periodicidade !== "semestral").length;
    const vencidosSem = activeOnly.filter((x) => x.info.status === "vencido" && x.emp.periodicidade === "semestral").length;
    document.getElementById("kpiVencidosMeta").textContent = `${vencidosPer} Periódico · ${vencidosSem} Semestral`;
    document.getElementById("kpiVencendoMeta").textContent = `Próximos ${state.settings.warningDays} dias`;

    const conformPct = activeOnly.length > 0 ? Math.round((counts.em_dia / activeOnly.length) * 100) : 0;
    document.getElementById("kpiEmDiaMeta").textContent = `${conformPct}% dos ativos em conformidade`;

    const urgent = activeOnly
      .filter((x) => x.info.status === "vencido" || x.info.status === "vencendo" || x.info.status === "pendente")
      .sort((a, b) => a.info.urgencyScore - b.info.urgencyScore)
      .slice(0, 10);

    const priorityEl = document.getElementById("priorityList");
    if (urgent.length === 0) {
      priorityEl.innerHTML =
        activeOnly.length === 0
          ? `<div class="empty-state"><p>Nenhum funcionário carregado ainda. Clique em <strong>+ Novo Funcionário</strong> ou <strong>Subir SharePoint</strong>.</p></div>`
          : `<div class="empty-state"><p>✅ Nenhum ASO vencido, vencendo ou pendente na unidade!</p></div>`;
    } else {
      priorityEl.innerHTML = urgent
        .map(
          ({ emp, info }) => `
        <div class="priority-row" data-open-emp="${escapeHtml(emp.id)}">
          <div class="priority-main">
            <div class="priority-name">${escapeHtml(emp.nome)}</div>
            <div class="priority-meta">
              ${escapeHtml(emp.setor || "Sem UO")}${emp.cargo ? " · " + escapeHtml(emp.cargo) : ""} · ${emp.periodicidade === "semestral" ? "Semestral (6m)" : "Periódico (12m)"}
            </div>
          </div>
          <div class="priority-right">
            <span class="badge ${info.badgeClass}">${escapeHtml(info.detail)}</span>
          </div>
        </div>`
        )
        .join("");
    }

    const periods = [
      { key: "periodico", title: "Periódico (12 meses)" },
      { key: "semestral", title: "Semestral (6 meses)" }
    ];

    document.getElementById("periodicitySummary").innerHTML = periods
      .map((p) => {
        const list = activeOnly.filter((x) => (x.emp.periodicidade || "periodico") === p.key);
        const total = list.length || 1;
        const ok = list.filter((x) => x.info.status === "em_dia").length;
        const warn = list.filter((x) => x.info.status === "vencendo").length;
        const exp = list.filter((x) => x.info.status === "vencido").length;
        const pend = list.filter((x) => x.info.status === "pendente").length;

        return `
          <div class="period-box">
            <div class="period-box-top">
              <strong>${p.title}</strong>
              <span class="badge neutral">${list.length} colaboradores</span>
            </div>
            <div class="progress-bar">
              <div class="progress-seg success" style="width:${(ok / total) * 100}%"></div>
              <div class="progress-seg warning" style="width:${(warn / total) * 100}%"></div>
              <div class="progress-seg danger" style="width:${(exp / total) * 100}%"></div>
              <div class="progress-seg pending" style="width:${(pend / total) * 100}%"></div>
            </div>
            <div class="period-stats">
              <span>🟢 ${ok} em dia</span>
              <span>🟡 ${warn} vencendo</span>
              <span>🔴 ${exp} vencidos</span>
              <span>🟣 ${pend} pendentes</span>
            </div>
          </div>`;
      })
      .join("");

    const sectorMap = new Map();
    for (const { emp, info } of activeOnly) {
      const sec = emp.setor || "Não informado";
      if (!sectorMap.has(sec)) sectorMap.set(sec, { total: 0, attention: 0, vencido: 0 });
      const entry = sectorMap.get(sec);
      entry.total++;
      if (info.status !== "em_dia") entry.attention++;
      if (info.status === "vencido") entry.vencido++;
    }

    const topSectors = Array.from(sectorMap.entries())
      .sort((a, b) => b[1].attention - a[1].attention || b[1].total - a[1].total)
      .slice(0, 6);

    const sectorEl = document.getElementById("sectorSummary");
    if (topSectors.length === 0) {
      sectorEl.innerHTML = `<p class="card-subtitle">Sem UOs cadastradas.</p>`;
    } else {
      sectorEl.innerHTML = topSectors
        .map(
          ([sec, d]) => `
        <div class="sector-row">
          <div>
            <strong>${escapeHtml(sec)}</strong>
            <div class="emp-cell-sub">${d.total} funcionário(s)</div>
          </div>
          <span class="badge ${d.vencido > 0 ? "danger" : d.attention > 0 ? "warning" : "success"}">
            ${d.attention > 0 ? `${d.attention} pendência(s)` : "100% em dia"}
          </span>
        </div>`
        )
        .join("");
    }
  }

  function getFilteredEmployees(enriched) {
    const search = normalizeText(document.getElementById("tableSearchInput").value);
    const period = document.getElementById("filterPeriodicity").value;
    const sector = document.getElementById("filterSector").value;
    const sort = document.getElementById("filterSort").value;

    let list = enriched.filter(({ emp, info }) => {
      if (tableStatusFilter !== "all" && info.status !== tableStatusFilter) return false;
      if (period !== "all" && (emp.periodicidade || "periodico") !== period) return false;
      if (sector !== "all" && (emp.setor || "Não informado") !== sector) return false;

      if (search) {
        const hay = normalizeText(
          `${emp.nome} ${emp.matricula || ""} ${emp.cpf || ""} ${emp.setor || ""} ${emp.cargo || ""}`
        );
        const searchDigits = normalizeCpf(search);
        const cpfMatch = searchDigits.length >= 3 && normalizeCpf(emp.cpf).includes(searchDigits);
        if (!hay.includes(search) && !cpfMatch) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === "name_asc") return a.emp.nome.localeCompare(b.emp.nome, "pt-BR");
      if (sort === "sector_asc") return (a.emp.setor || "").localeCompare(b.emp.setor || "", "pt-BR");
      if (sort === "due_asc") {
        const da = a.info.dueDate || "9999-12-31";
        const db = b.info.dueDate || "9999-12-31";
        return da.localeCompare(db);
      }
      return a.info.urgencyScore - b.info.urgencyScore;
    });

    return list;
  }

  function renderEmployeesTable(enriched, counts) {
    document.getElementById("countAll").textContent = counts.all;
    document.getElementById("countVencido").textContent = counts.vencido;
    document.getElementById("countVencendo").textContent = counts.vencendo;
    document.getElementById("countPendente").textContent = counts.pendente;
    document.getElementById("countEmDia").textContent = counts.em_dia;

    document.querySelectorAll("#statusFilterTabs .tab-chip").forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.status === tableStatusFilter);
    });

    const filtered = getFilteredEmployees(enriched);
    const tbody = document.getElementById("employeesTableBody");
    const emptyEl = document.getElementById("employeesEmptyState");

    if (filtered.length === 0) {
      tbody.innerHTML = "";
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    tbody.innerHTML = filtered
      .map(({ emp, info }) => {
        const periodLabel = emp.periodicidade === "semestral" ? "Semestral (6m)" : "Periódico (12m)";
        const periodClass = emp.periodicidade === "semestral" ? "semestral" : "periodico";
        const subParts = [];
        if (emp.matricula) subParts.push(`Mat. ${escapeHtml(emp.matricula)}`);
        if (emp.cpf) subParts.push(`CPF ${escapeHtml(formatCpfDisplay(emp.cpf))}`);
        if (emp.statusFuncional && emp.statusFuncional !== "ativo") {
          subParts.push(emp.statusFuncional.toUpperCase());
        }

        const attBadge = emp.anexoAtual
          ? `<button type="button" class="badge attachment" data-view-att="${escapeHtml(emp.anexoAtual.attachmentId)}" data-att-owner="${escapeHtml(emp.nome)}" title="${escapeHtml(emp.anexoAtual.fileName)}">📎 ${/pdf/i.test(emp.anexoAtual.mimeType || emp.anexoAtual.fileName) ? "PDF" : "Imagem"}</button>`
          : `<span class="emp-cell-sub">Sem anexo</span>`;

        const cargoDisplay = emp.cargo && emp.cargo.trim()
          ? `<strong>${escapeHtml(emp.cargo)}</strong>`
          : `<span class="emp-cell-sub" data-open-emp="${escapeHtml(emp.id)}" style="cursor:pointer;text-decoration:underline" title="Clique para informar o cargo">+ Informar cargo</span>`;

        return `
          <tr>
            <td>
              <div class="emp-cell-name">${escapeHtml(emp.nome)}</div>
              <div class="emp-cell-sub">${subParts.join(" · ") || "Sem matrícula/CPF"}</div>
            </td>
            <td>${escapeHtml(emp.setor || "Não informado")}</td>
            <td>${cargoDisplay}</td>
            <td><span class="badge ${periodClass}">${periodLabel}</span></td>
            <td>${emp.dataUltimoAso ? formatDateBr(emp.dataUltimoAso) : '<span class="emp-cell-sub">Não informado</span>'}</td>
            <td>
              <div>${info.dueDate ? formatDateBr(info.dueDate) : "—"}</div>
              <div class="emp-cell-sub">${escapeHtml(info.detail)}</div>
            </td>
            <td><span class="badge ${info.badgeClass}">${escapeHtml(info.label)}</span></td>
            <td>${attBadge}</td>
            <td class="text-right">
              <button class="btn btn-secondary btn-sm" data-open-emp="${escapeHtml(emp.id)}" type="button">Editar Aba</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  function renderAlertsView(activeOnly) {
    const groups = {
      vencido: activeOnly.filter((x) => x.info.status === "vencido").sort((a, b) => a.info.urgencyScore - b.info.urgencyScore),
      vencendo: activeOnly.filter((x) => x.info.status === "vencendo").sort((a, b) => a.info.urgencyScore - b.info.urgencyScore),
      pendente: activeOnly.filter((x) => x.info.status === "pendente").sort((a, b) => a.emp.nome.localeCompare(b.emp.nome, "pt-BR"))
    };

    const renderGroup = (items, containerId, countId, emptyMsg) => {
      document.getElementById(countId).textContent = items.length;
      const el = document.getElementById(containerId);
      if (items.length === 0) {
        el.innerHTML = `<div class="empty-state"><p>${emptyMsg}</p></div>`;
        return;
      }
      el.innerHTML = items
        .map(
          ({ emp, info }) => `
        <div class="alert-item-card" data-open-emp="${escapeHtml(emp.id)}">
          <div class="alert-item-top">
            <span>${escapeHtml(emp.nome)}</span>
            <span class="badge ${emp.periodicidade === "semestral" ? "semestral" : "periodico"}">
              ${emp.periodicidade === "semestral" ? "Semestral" : "Periódico"}
            </span>
          </div>
          <div class="alert-item-meta">${escapeHtml(emp.setor || "Sem UO")}${emp.cargo ? " · " + escapeHtml(emp.cargo) : ""} · ${escapeHtml(info.detail)}</div>
          ${info.dueDate ? `<div class="alert-item-meta">Vencimento: <strong>${formatDateBr(info.dueDate)}</strong></div>` : ""}
        </div>`
        )
        .join("");
    };

    renderGroup(groups.vencido, "alertColVencidos", "alertColVencidosCount", "Nenhum ASO vencido.");
    renderGroup(groups.vencendo, "alertColVencendo", "alertColVencendoCount", "Nenhum ASO vencendo no prazo.");
    renderGroup(groups.pendente, "alertColPendentes", "alertColPendentesCount", "Nenhum ASO pendente.");
  }

  function renderSettingsView() {
    document.getElementById("settingUnitName").value = state.settings.unitName || "";
    document.getElementById("settingWarningDays").value = String(state.settings.warningDays || 30);

    const histEl = document.getElementById("importHistoryList");
    if (!state.importHistory.length) {
      histEl.innerHTML = `<p class="card-subtitle">Nenhuma importação do SharePoint registrada ainda.</p>`;
      return;
    }
    histEl.innerHTML = state.importHistory
      .slice(0, 8)
      .map(
        (h) => `
      <div class="import-history-item">
        <strong>${escapeHtml(h.fileName)}</strong> — ${new Date(h.at).toLocaleString("pt-BR")}
        <div class="emp-cell-sub">Novos: ${h.created} · Existentes ignorados: ${h.skipped} · Atualizados: ${h.updated}</div>
      </div>`
      )
      .join("");
  }

  function updateSectorOptions() {
    const sectors = Array.from(
      new Set(state.employees.map((e) => (e.setor || "").trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const select = document.getElementById("filterSector");
    const current = select.value;
    select.innerHTML =
      `<option value="all">Todas as UOs</option>` +
      sectors.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
    if (sectors.includes(current)) select.value = current;

    document.getElementById("sectorsDatalist").innerHTML = sectors
      .map((s) => `<option value="${escapeHtml(s)}"></option>`)
      .join("");
  }

  // =========================================================================
  // NEW EMPLOYEE MODAL (STRICT ANTI-DUPLICATION GUARD)
  // =========================================================================

  let matchedExistingEmployeeId = null;

  function checkNewEmployeeDuplicate() {
    const nome = document.getElementById("newNome").value;
    const matricula = document.getElementById("newMatricula").value;
    const cpf = document.getElementById("newCpf").value;

    const match = findExistingEmployee({ nome, matricula, cpf });
    const banner = document.getElementById("duplicateBlockerBanner");
    const submitBtn = document.getElementById("btnSubmitNewEmployee");

    if (match) {
      matchedExistingEmployeeId = match.employee.id;
      document.getElementById("duplicateBlockerText").textContent =
        `${match.reason} Não é possível incluir novamente — clique abaixo para editar somente a aba já criada (${match.employee.nome} · ${match.employee.setor || "Sem UO"}).`;
      banner.classList.remove("hidden");
      submitBtn.disabled = true;
    } else {
      matchedExistingEmployeeId = null;
      banner.classList.add("hidden");
      submitBtn.disabled = false;
    }
  }

  function openNewEmployeeModal() {
    document.getElementById("newEmployeeForm").reset();
    document.getElementById("newDataAsoWrap").classList.remove("hidden");
    document.getElementById("newDataAgendadaWrap").classList.add("hidden");
    document.getElementById("duplicateBlockerBanner").classList.add("hidden");
    document.getElementById("btnSubmitNewEmployee").disabled = false;
    matchedExistingEmployeeId = null;
    openModal("newEmployeeModal");
    setTimeout(() => document.getElementById("newNome").focus(), 50);
  }

  // =========================================================================
  // EXISTING EMPLOYEE TABBED EDITOR ("EDITAR A ABA JÁ CRIADA")
  // =========================================================================

  function switchEmpModalTab(tabName) {
    document.querySelectorAll(".modal-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.empTab === tabName);
    });
    document.querySelectorAll(".emp-tab-panel").forEach((p) => {
      const isActive = p.dataset.panel === tabName;
      p.classList.toggle("active", isActive);
      p.classList.toggle("hidden", !isActive);
    });
  }

  function openEditEmployeeModal(empId, initialTab = "dados") {
    const emp = state.employees.find((e) => e.id === empId);
    if (!emp) return;
    sanitizeEmployeeRecord(emp);
    const info = computeAsoInfo(emp);

    document.getElementById("editEmpId").value = emp.id;
    document.getElementById("editEmpTitle").textContent = emp.nome;
    document.getElementById("editEmpSubtitle").textContent =
      [emp.matricula ? `Matrícula ${emp.matricula}` : null, emp.setor || "Sem UO", emp.cargo || "Sem cargo informado"]
        .filter(Boolean)
        .join(" · ");

    const badge = document.getElementById("editEmpStatusBadge");
    badge.className = `badge ${info.badgeClass}`;
    badge.textContent = info.label;

    document.getElementById("editAsoSummaryBanner").innerHTML = `
      <div>
        <strong>${emp.periodicidade === "semestral" ? "ASO Semestral (6 meses)" : "ASO Periódico (12 meses)"}</strong>
        <div class="emp-cell-sub">Último ASO: ${emp.dataUltimoAso ? formatDateBr(emp.dataUltimoAso) : "Não informado"} · Próximo vencimento: ${info.dueDate ? formatDateBr(info.dueDate) : "—"}</div>
      </div>
      <span class="badge ${info.badgeClass}">${escapeHtml(info.detail)}</span>
    `;

    document.getElementById("editNome").value = emp.nome || "";
    document.getElementById("editMatricula").value = emp.matricula || "";
    document.getElementById("editCpf").value = emp.cpf || "";
    document.getElementById("editSetor").value = emp.setor || "";
    document.getElementById("editCargo").value = emp.cargo || "";
    document.getElementById("editPeriodicidade").value = emp.periodicidade || "periodico";
    document.getElementById("editSituacaoAso").value = emp.situacaoAso || (emp.dataUltimoAso ? "realizado" : "pendente");
    document.getElementById("editDataAso").value = emp.dataUltimoAso || "";
    document.getElementById("editDataAgendada").value = emp.dataAgendada || "";
    document.getElementById("editStatusFuncional").value = emp.statusFuncional || "ativo";
    document.getElementById("editClinica").value = emp.clinica || "";
    document.getElementById("editObs").value = emp.observacoes || "";

    renderEditAttachmentPanel(emp);

    document.getElementById("renewTipo").value = emp.periodicidade || "periodico";
    document.getElementById("renewData").value = todayIso();
    document.getElementById("renewResultado").value = "Apto";
    document.getElementById("renewClinica").value = emp.clinica || "";
    document.getElementById("renewAttachmentFile").value = "";
    document.getElementById("renewObs").value = "";

    const history = Array.isArray(emp.historico) ? emp.historico : [];
    document.getElementById("editHistoryCount").textContent = history.length;
    const histEl = document.getElementById("editHistoryList");

    if (history.length === 0) {
      histEl.innerHTML = `<div class="empty-state"><p>Nenhum registro anterior no histórico deste funcionário.</p></div>`;
    } else {
      const sortedWithIdx = history
        .map((h, origIdx) => ({ h, origIdx }))
        .sort((a, b) => (b.h.data || "").localeCompare(a.h.data || ""));

      histEl.innerHTML = sortedWithIdx
        .map(({ h, origIdx }) => {
          const attControls = h.attachmentId
            ? `
              <button type="button" class="badge attachment" data-view-att="${escapeHtml(h.attachmentId)}" data-att-owner="${escapeHtml(emp.nome)}">📎 ${escapeHtml(h.attachmentName || "Ver ASO")}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-dl-att="${escapeHtml(h.attachmentId)}">Baixar</button>
            `
            : `<button type="button" class="btn btn-secondary btn-sm" data-attach-history-emp="${escapeHtml(emp.id)}" data-attach-history-idx="${origIdx}">+ Anexar PDF</button>`;

          return `
        <div class="history-item">
          <div class="history-item-main">
            <div class="alert-item-top">
              <span>Realizado em ${formatDateBr(h.data)}</span>
              <span class="badge ${h.tipo === "semestral" ? "semestral" : "periodico"}">
                ${h.tipo === "semestral" ? "Semestral" : "Periódico"}
              </span>
            </div>
            <div class="alert-item-meta">
              Resultado: <strong>${escapeHtml(h.resultado || "Apto")}</strong>
              ${h.clinica ? " · Clínica: " + escapeHtml(h.clinica) : ""}
              ${h.origem ? " · Origem: " + escapeHtml(h.origem) : ""}
            </div>
            ${h.obs ? `<div class="alert-item-meta">${escapeHtml(h.obs)}</div>` : ""}
          </div>
          <div class="attachment-actions">${attControls}</div>
        </div>`;
        })
        .join("");
    }

    switchEmpModalTab(initialTab);
    openModal("editEmployeeModal");
  }

  function renderEditAttachmentPanel(emp) {
    const panel = document.getElementById("editAttachmentPanel");
    const att = emp.anexoAtual;
    if (att && att.attachmentId) {
      const isPdf = /pdf/i.test(att.mimeType || att.fileName);
      panel.innerHTML = `
        <div class="attachment-info">
          <div class="attachment-icon">${isPdf ? "PDF" : "IMG"}</div>
          <div>
            <strong>${escapeHtml(att.fileName)}</strong>
            <div class="emp-cell-sub">${formatBytes(att.size)} · Anexado em ${new Date(att.uploadedAt).toLocaleDateString("pt-BR")}</div>
          </div>
        </div>
        <div class="attachment-actions">
          <button type="button" class="btn btn-primary btn-sm" data-view-att="${escapeHtml(att.attachmentId)}" data-att-owner="${escapeHtml(emp.nome)}">Visualizar</button>
          <button type="button" class="btn btn-secondary btn-sm" data-dl-att="${escapeHtml(att.attachmentId)}">Baixar</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btnTriggerAttachCurrent">Substituir</button>
          <button type="button" class="btn btn-danger-outline btn-sm" id="btnRemoveCurrentAttachment">Remover</button>
        </div>
      `;
    } else {
      panel.innerHTML = `
        <div class="attachment-info">
          <div class="attachment-icon">ASO</div>
          <div>
            <strong>Documento ASO (PDF ou Imagem)</strong>
            <div class="emp-cell-sub">Nenhum arquivo anexado ao ASO atual deste colaborador.</div>
          </div>
        </div>
        <div class="attachment-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btnTriggerAttachCurrent">📎 Anexar PDF / Imagem</button>
        </div>
      `;
    }
  }

  async function openAttachmentViewer(attachmentId, ownerName) {
    try {
      const rec = await getAttachmentRecord(attachmentId);
      if (!rec) {
        showToast("Arquivo anexo não encontrado no armazenamento local.", "error");
        return;
      }
      if (activeViewerUrl) {
        URL.revokeObjectURL(activeViewerUrl);
        activeViewerUrl = null;
      }
      const blob = new Blob([rec.data], { type: rec.mimeType || "application/pdf" });
      activeViewerUrl = URL.createObjectURL(blob);

      document.getElementById("viewerModalTitle").textContent = rec.fileName;
      document.getElementById("viewerModalSubtitle").textContent =
        `${ownerName ? ownerName + " · " : ""}${formatBytes(rec.size)}`;

      const wrap = document.getElementById("viewerFrameWrap");
      if ((rec.mimeType || "").startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(rec.fileName)) {
        wrap.innerHTML = `<img src="${activeViewerUrl}" alt="${escapeHtml(rec.fileName)}" />`;
      } else {
        wrap.innerHTML = `<iframe src="${activeViewerUrl}" title="${escapeHtml(rec.fileName)}"></iframe>`;
      }

      document.getElementById("btnViewerDownload").onclick = () => downloadAttachment(attachmentId);
      document.getElementById("btnViewerOpenNewTab").onclick = () => window.open(activeViewerUrl, "_blank");
      openModal("attachmentViewerModal");
    } catch (err) {
      showToast("Não foi possível abrir o anexo: " + err.message, "error");
    }
  }

  async function downloadAttachment(attachmentId) {
    const rec = await getAttachmentRecord(attachmentId);
    if (!rec) {
      showToast("Arquivo não encontrado.", "error");
      return;
    }
    const blob = new Blob([rec.data], { type: rec.mimeType || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = rec.fileName || "aso.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // =========================================================================
  // SHAREPOINT MESSY DATA IMPORT ENGINE
  // =========================================================================

  const IMPORT_FIELDS = [
    { key: "nome", label: "Nome do Funcionário *", required: true },
    { key: "nomeAlternativo", label: "Nome Alternativo (Contratado/Desligado)" },
    { key: "matricula", label: "Matrícula / RE" },
    { key: "cpf", label: "CPF" },
    { key: "setor", label: "UO / Setor / Área" },
    { key: "cargo", label: "Cargo / Função" },
    { key: "dataUltimoAso", label: "Data do Último ASO" },
    { key: "periodicidade", label: "Periodicidade do ASO (Periódico / Semestral)" },
    { key: "statusFuncional", label: "Vínculo (Ativo / Inativo / INSS)" },
    { key: "situacao", label: "Status / Situação (opcional)" },
    { key: "observacoes", label: "Observações / Clínica" }
  ];

  const HEADER_SYNONYMS = {
    nome: ["empregados", "empregado", "nome completo", "colaborador", "funcionario", "servidor", "trabalhador", "title", "nome"],
    nomeAlternativo: ["nome do contratado/desligado", "nome do contratado", "contratado/desligado", "desligado"],
    matricula: ["matricula", "re", "chapa", "registro", "id funcionario", "cracha", "cod", "codigo"],
    cpf: ["cpf", "documento", "nr cpf"],
    setor: ["uo", "setor", "area", "departamento", "depto", "unidade", "lotacao", "celula", "centro de custo", "regional"],
    cargo: ["cargo", "funcao", "ocupacao", "atividade", "profissao"],
    dataUltimoAso: ["data do aso", "ultimo aso", "data aso", "data realizacao", "realizacao", "data exame", "dt aso", "dt exame", "ultimo exame"],
    periodicidade: ["aso", "periodicidade", "tipo aso", "tipo de aso", "tipo de empregado", "frequencia", "ciclo", "regra"],
    statusFuncional: ["colaborador esta ativo ou inativo?inss", "ativo ou inativo", "status funcional", "vinculo", "inss"],
    situacao: ["status 1", "status", "situacao aso", "situacao", "pendencia", "estado"],
    observacoes: ["observacao", "observacoes", "obs", "ts responsavel", "clinica", "medico", "comentario", "detalhes"]
  };

  function detectHeaderRowIndex(rows) {
    const maxScan = Math.min(rows.length, 10);
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < maxScan; i++) {
      const cells = rows[i].map((c) => normalizeText(window.SharePointParser.decodeSharePointHexEntities(c)));
      let score = 0;
      for (const cell of cells) {
        if (!cell) continue;
        for (const syns of Object.values(HEADER_SYNONYMS)) {
          if (syns.some((s) => cell === s || cell.includes(s))) {
            score += 2;
            break;
          }
        }
      }
      const nonEmpty = cells.filter(Boolean).length;
      if (nonEmpty >= 2 && score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function autoMapColumns(headers) {
    const mapping = {};
    const usedCols = new Set();
    const cleanHeaders = headers.map((h) =>
      normalizeText(window.SharePointParser.decodeSharePointHexEntities(h))
    );

    for (const field of IMPORT_FIELDS) {
      const syns = HEADER_SYNONYMS[field.key] || [];
      let bestCol = -1;
      let bestWeight = 0;

      cleanHeaders.forEach((h, colIdx) => {
        if (!h || usedCols.has(colIdx)) return;
        for (const syn of syns) {
          if (field.key === "periodicidade" && syn === "aso" && h !== "aso") continue;
          if (h === syn && 10 > bestWeight) {
            bestWeight = 10;
            bestCol = colIdx;
          } else if (h.includes(syn) && 5 > bestWeight) {
            bestWeight = 5;
            bestCol = colIdx;
          }
        }
      });

      if (bestCol !== -1) {
        mapping[field.key] = bestCol;
        usedCols.add(bestCol);
      } else {
        mapping[field.key] = -1;
      }
    }
    return mapping;
  }

  function parseFlexibleDate(raw) {
    if (raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    if (!str) return null;

    const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(str);
    if (isoMatch) {
      const y = Number(isoMatch[1]);
      const m = Number(isoMatch[2]);
      const d = Number(isoMatch[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      }
    }

    const brMatch = /^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/.exec(str);
    if (brMatch) {
      let a = Number(brMatch[1]);
      let b = Number(brMatch[2]);
      let y = Number(brMatch[3]);
      if (y < 100) y += y >= 70 ? 1900 : 2000;
      let day = a;
      let month = b;
      if (b > 12 && a <= 12) {
        month = a;
        day = b;
      }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }

    const monthsPt = {
      jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
      jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
      feb: 2, apr: 4, may: 5, aug: 8, sep: 9, out: 10, dec: 12
    };
    const textMatch = /^(\d{1,2})[\s\/\-]+([a-zA-Zç]{3,})[\s\/\-]+(\d{2,4})/.exec(normalizeText(str));
    if (textMatch) {
      const d = Number(textMatch[1]);
      const mKey = textMatch[2].slice(0, 3);
      let y = Number(textMatch[3]);
      if (y < 100) y += 2000;
      if (monthsPt[mKey] && d >= 1 && d <= 31) {
        return `${y}-${String(monthsPt[mKey]).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      }
    }

    if (/^\d{4,5}(\.\d+)?$/.test(str)) {
      const serial = Number(str);
      if (serial > 30000 && serial < 70000) {
        return window.SharePointParser.excelSerialToIsoDate(serial);
      }
    }
    return null;
  }

  function parsePeriodicityValue(raw) {
    const n = normalizeText(raw);
    if (!n) return "periodico";
    if (n.includes("semestr") || n.includes("6 mes") || n === "6m" || n === "6" || n.includes("semi")) {
      return "semestral";
    }
    return "periodico";
  }

  function parseStatusFuncionalValue(raw) {
    const n = normalizeText(raw);
    if (!n) return "ativo";
    if (n.includes("inativo") || n.includes("deslig")) return "desligado";
    if (n.includes("inss") || n.includes("afast") || n.includes("licenc")) return "afastado";
    return "ativo";
  }

  function parseSituacaoHint(rawStatus, parsedDate) {
    const n = normalizeText(rawStatus);
    if (n.includes("pendent") || n.includes("aguard") || n.includes("nao realiz") || n.includes("sem aso") || n.includes("falta")) {
      return "pendente";
    }
    if (n.includes("agend")) {
      return "agendado";
    }
    return parsedDate ? "realizado" : "pendente";
  }

  function startImportWizard(parsed) {
    importSession = {
      fileName: parsed.fileName,
      sheets: parsed.sheets,
      selectedSheetIdx: 0,
      headerRowIdx: 0,
      mapping: {},
      analysis: []
    };

    const sheetWrap = document.getElementById("sheetSelectorWrap");
    const sheetSelect = document.getElementById("sheetSelector");
    if (parsed.sheets.length > 1) {
      sheetWrap.classList.remove("hidden");
      sheetSelect.innerHTML = parsed.sheets
        .map((s, idx) => `<option value="${idx}">${escapeHtml(s.name)} (${s.rows.length} linhas)</option>`)
        .join("");
    } else {
      sheetWrap.classList.add("hidden");
    }

    prepareMappingForSheet(0);
    document.getElementById("importStepUpload").classList.add("hidden");
    document.getElementById("importStepReview").classList.add("hidden");
    document.getElementById("importStepMapping").classList.remove("hidden");
  }

  function prepareMappingForSheet(sheetIdx) {
    importSession.selectedSheetIdx = sheetIdx;
    const sheet = importSession.sheets[sheetIdx];
    const headerRowIdx = detectHeaderRowIndex(sheet.rows);
    importSession.headerRowIdx = headerRowIdx;

    const rawHeaders = sheet.rows[headerRowIdx] || [];
    const headers = rawHeaders.map((h, i) =>
      window.SharePointParser.decodeSharePointHexEntities(h) || `Coluna ${i + 1}`
    );
    importSession.headers = headers;
    importSession.mapping = autoMapColumns(headers);

    document.getElementById("importFileInfo").textContent =
      `Arquivo: ${importSession.fileName} · Aba "${sheet.name}" · ${Math.max(0, sheet.rows.length - headerRowIdx - 1)} linhas de dados`;

    const grid = document.getElementById("mappingGrid");
    grid.innerHTML = IMPORT_FIELDS.map((field) => {
      const opts = [
        `<option value="-1">— Não importar / Ignorar —</option>`,
        ...headers.map(
          (h, idx) =>
            `<option value="${idx}" ${importSession.mapping[field.key] === idx ? "selected" : ""}>${escapeHtml(h)}</option>`
        )
      ].join("");

      return `
        <div class="input-group">
          <label for="map_${field.key}">${escapeHtml(field.label)}</label>
          <select id="map_${field.key}" data-map-field="${field.key}">${opts}</select>
        </div>`;
    }).join("");

    const previewRows = sheet.rows.slice(headerRowIdx, headerRowIdx + 5);
    const previewTable = document.getElementById("importRawPreviewTable");
    previewTable.innerHTML = previewRows
      .map((row, rIdx) => {
        const tag = rIdx === 0 ? "th" : "td";
        return `<tr>${headers.map((_, cIdx) => `<${tag}>${escapeHtml(row[cIdx] || "")}</${tag}>`).join("")}</tr>`;
      })
      .join("");
  }

  function analyzeImportRows() {
    if (!importSession) return;
    document.querySelectorAll("[data-map-field]").forEach((sel) => {
      importSession.mapping[sel.dataset.mapField] = parseInt(sel.value, 10);
    });

    if (importSession.mapping.nome < 0) {
      showToast("Selecione qual coluna representa o Nome do Funcionário.", "error");
      return;
    }

    const sheet = importSession.sheets[importSession.selectedSheetIdx];
    const dataRows = sheet.rows.slice(importSession.headerRowIdx + 1);
    const m = importSession.mapping;
    const getCell = (row, key) => (m[key] >= 0 ? String(row[m[key]] || "").trim() : "");

    const candidates = [];
    const seenInFile = new Map();

    dataRows.forEach((row, idx) => {
      const lineNum = importSession.headerRowIdx + idx + 2;
      const nome = getCell(row, "nome") || getCell(row, "nomeAlternativo");
      if (!nome) return;

      const matricula = getCell(row, "matricula");
      const cpf = getCell(row, "cpf");
      const setor = getCell(row, "setor") || "Não informado";
      let cargo = getCell(row, "cargo");
      let rawPeriod = getCell(row, "periodicidade");

      if (isPeriodicityOnlyString(cargo)) {
        if (!rawPeriod) rawPeriod = cargo;
        cargo = "";
      }

      const periodicidade = parsePeriodicityValue(rawPeriod);
      const rawDate = getCell(row, "dataUltimoAso");
      const parsedDate = parseFlexibleDate(rawDate);
      const rawStatus = getCell(row, "situacao");
      const situacaoAso = parseSituacaoHint(rawStatus, parsedDate);
      const rawStatusFunc = getCell(row, "statusFuncional");
      const statusFuncional = parseStatusFuncionalValue(rawStatusFunc);
      const observacoes = getCell(row, "observacoes");

      const fileKeys = [];
      if (normalizeCpf(cpf).length >= 6) fileKeys.push("cpf:" + normalizeCpf(cpf));
      if (normalizeMatricula(matricula)) fileKeys.push("mat:" + normalizeMatricula(matricula));
      fileKeys.push("name:" + normalizeText(nome));

      let existingInFileIdx = -1;
      for (const k of fileKeys) {
        if (seenInFile.has(k)) {
          existingInFileIdx = seenInFile.get(k);
          break;
        }
      }

      if (existingInFileIdx !== -1) {
        const prev = candidates[existingInFileIdx];
        if (!prev.cargo && cargo) prev.cargo = cargo;
        if (parsedDate) {
          if (!prev.dataUltimoAso || parsedDate > prev.dataUltimoAso) {
            if (prev.dataUltimoAso) {
              prev.extraHistory.push({
                data: prev.dataUltimoAso,
                tipo: prev.periodicidade,
                resultado: "Apto",
                obs: prev.rawPeriod ? `Tipo original: ${prev.rawPeriod}` : "",
                origem: "SharePoint"
              });
            }
            prev.dataUltimoAso = parsedDate;
            prev.periodicidade = periodicidade;
            prev.rawPeriod = rawPeriod;
            prev.situacaoAso = situacaoAso;
            if (rawStatusFunc) prev.statusFuncional = statusFuncional;
          } else {
            prev.extraHistory.push({
              data: parsedDate,
              tipo: periodicidade,
              resultado: "Apto",
              obs: rawPeriod ? `Tipo original: ${rawPeriod}` : "",
              origem: "SharePoint"
            });
          }
        }
        if (rawStatusFunc && statusFuncional !== "ativo" && parsedDate >= (prev.dataUltimoAso || "")) {
          prev.statusFuncional = statusFuncional;
        }
        prev.mergedLines.push(lineNum);
        return;
      }

      const dbMatch = findExistingEmployee({ nome, matricula, cpf });

      const item = {
        lineNum,
        mergedLines: [],
        nome,
        matricula,
        cpf,
        setor,
        cargo,
        periodicidade,
        rawPeriod,
        dataUltimoAso: parsedDate,
        situacaoAso,
        statusFuncional,
        observacoes,
        extraHistory: [],
        statusType: dbMatch ? "existing" : "new",
        existingEmployee: dbMatch ? dbMatch.employee : null,
        matchReason: dbMatch ? dbMatch.reason : null
      };

      const newIdx = candidates.length;
      candidates.push(item);
      for (const k of fileKeys) seenInFile.set(k, newIdx);
    });

    importSession.analysis = candidates;
    renderImportReview();
    document.getElementById("importStepMapping").classList.add("hidden");
    document.getElementById("importStepReview").classList.remove("hidden");
  }

  function renderImportReview() {
    const list = importSession.analysis;
    const newCount = list.filter((i) => i.statusType === "new").length;
    const existCount = list.filter((i) => i.statusType === "existing").length;
    const policy = document.getElementById("existingPolicySelect").value;

    document.getElementById("importSummaryPills").innerHTML = `
      <span class="badge success">${newCount} novo(s) funcionário(s) para incluir</span>
      <span class="badge danger">${existCount} já existente(s) no sistema (duplicidade bloqueada)</span>
    `;

    const tbody = document.getElementById("importReviewBody");
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9">Nenhuma linha válida encontrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = list
      .map((item) => {
        const isExisting = item.statusType === "existing";
        const badge = isExisting
          ? `<span class="badge danger">Já existe no sistema</span>`
          : `<span class="badge success">Novo cadastro</span>`;

        const actionCell = isExisting
          ? policy === "skip"
            ? `<button type="button" class="btn btn-secondary btn-sm" data-open-emp="${escapeHtml(item.existingEmployee.id)}">Editar Aba</button>`
            : `<span class="badge warning">Atualizar ASO existente</span>`
          : `<span class="badge success">Incluir novo</span>`;

        const mergedNote = item.mergedLines.length
          ? `<div class="emp-cell-sub">Mesclada c/ linha(s) ${item.mergedLines.join(", ")}</div>`
          : "";

        return `
          <tr>
            <td>${item.lineNum}${mergedNote}</td>
            <td>
              ${badge}
              ${item.matchReason ? `<div class="emp-cell-sub">${escapeHtml(item.matchReason)}</div>` : ""}
            </td>
            <td><strong>${escapeHtml(item.nome)}</strong></td>
            <td>${escapeHtml(item.matricula || "—")} ${item.cpf ? "<br><span class='emp-cell-sub'>" + escapeHtml(formatCpfDisplay(item.cpf)) + "</span>" : ""}</td>
            <td>${escapeHtml(item.setor)}</td>
            <td>${escapeHtml(item.cargo || "—")}</td>
            <td><span class="badge ${item.periodicidade === "semestral" ? "semestral" : "periodico"}">${item.periodicidade === "semestral" ? "Semestral" : "Periódico"}</span></td>
            <td>${item.dataUltimoAso ? formatDateBr(item.dataUltimoAso) : "Pendente"}</td>
            <td>${actionCell}</td>
          </tr>`;
      })
      .join("");
  }

  async function commitImport() {
    if (!importSession) return;
    const policy = document.getElementById("existingPolicySelect").value;
    let created = 0;
    let skipped = 0;
    let updated = 0;

    for (const item of importSession.analysis) {
      if (item.statusType === "new") {
        if (findExistingEmployee(item)) {
          skipped++;
          continue;
        }
        const historico = [...item.extraHistory];
        if (item.dataUltimoAso) {
          historico.push({
            data: item.dataUltimoAso,
            tipo: item.periodicidade,
            resultado: "Apto",
            obs: item.rawPeriod ? `Tipo original: ${item.rawPeriod}` : "",
            origem: `SharePoint (${importSession.fileName})`
          });
        }
        state.employees.push({
          id: generateId(),
          nome: item.nome,
          matricula: item.matricula,
          cpf: item.cpf,
          setor: item.setor,
          cargo: item.cargo || "",
          periodicidade: item.periodicidade,
          situacaoAso: item.situacaoAso,
          dataUltimoAso: item.dataUltimoAso || "",
          dataAgendada: "",
          statusFuncional: item.statusFuncional || "ativo",
          clinica: "",
          observacoes: item.observacoes,
          historico
        });
        created++;
      } else {
        if (policy === "update_aso" && item.existingEmployee) {
          const target = state.employees.find((e) => e.id === item.existingEmployee.id);
          if (target) {
            if (item.cargo && !target.cargo) target.cargo = item.cargo;
            if (item.dataUltimoAso && (!target.dataUltimoAso || item.dataUltimoAso > target.dataUltimoAso)) {
              target.dataUltimoAso = item.dataUltimoAso;
              target.situacaoAso = item.situacaoAso;
              target.historico = target.historico || [];
              if (!target.historico.some((h) => h.data === item.dataUltimoAso)) {
                target.historico.push({
                  data: item.dataUltimoAso,
                  tipo: item.periodicidade,
                  resultado: "Apto",
                  origem: `Atualização SharePoint (${importSession.fileName})`
                });
              }
            }
            if (item.periodicidade) target.periodicidade = item.periodicidade;
            updated++;
          }
        } else {
          skipped++;
        }
      }
    }

    state.importHistory.unshift({
      fileName: importSession.fileName,
      at: new Date().toISOString(),
      created,
      skipped,
      updated
    });
    state.importHistory = state.importHistory.slice(0, 20);

    await saveState();
    resetImportWizard();
    showToast(`Importação concluída: ${created} novo(s), ${skipped} existente(s) preservado(s), ${updated} atualizado(s).`, "success");
    switchView("employees");
  }

  function resetImportWizard() {
    importSession = null;
    document.getElementById("importFileInput").value = "";
    document.getElementById("importPasteTextarea").value = "";
    document.getElementById("importStepUpload").classList.remove("hidden");
    document.getElementById("importStepMapping").classList.add("hidden");
    document.getElementById("importStepReview").classList.add("hidden");
  }

  // =========================================================================
  // EXPORTS (CSV PT-BR / EXCEL-COMPATIBLE + JSON BACKUP)
  // =========================================================================

  function downloadBlob(content, fileName, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsvReport(items, filePrefix) {
    if (items.length === 0) {
      showToast("Não há registros para exportar neste filtro.", "warning");
      return;
    }
    const headers = [
      "Nome",
      "Matrícula",
      "CPF",
      "UO",
      "Cargo",
      "Periodicidade",
      "Último ASO",
      "Próximo Vencimento",
      "Status",
      "Detalhe",
      "Anexo ASO",
      "Vínculo",
      "Observações"
    ];
    const escapeCsv = (val) => `"${String(val || "").replace(/"/g, '""')}"`;
    const rows = items.map(({ emp, info }) => [
      emp.nome,
      emp.matricula || "",
      formatCpfDisplay(emp.cpf),
      emp.setor || "",
      emp.cargo || "",
      emp.periodicidade === "semestral" ? "Semestral (6 meses)" : "Periódico (12 meses)",
      emp.dataUltimoAso ? formatDateBr(emp.dataUltimoAso) : "",
      info.dueDate ? formatDateBr(info.dueDate) : "",
      info.label,
      info.detail,
      emp.anexoAtual ? emp.anexoAtual.fileName : "Sem anexo",
      emp.statusFuncional || "ativo",
      emp.observacoes || ""
    ]);
    const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(escapeCsv).join(";")).join("\r\n");
    downloadBlob(csv, `${filePrefix}_${todayIso()}.csv`, "text/csv;charset=utf-8;");
    showToast("Relatório exportado! Abra diretamente no Excel.", "success");
  }

  // =========================================================================
  // DEMO DATA
  // =========================================================================

  function shiftToday(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function loadDemoData() {
    if (state.employees.length > 0) {
      const ok = confirm("Já existem funcionários cadastrados. Deseja adicionar os dados de exemplo sem duplicar os existentes?");
      if (!ok) return;
    }
    const samples = [
      { nome: "Carlos Eduardo Mendes", matricula: "10042", cpf: "32165498700", setor: "OP GASP", cargo: "Operador de Abastecimento", periodicidade: "semestral", dataUltimoAso: shiftToday(-205), situacaoAso: "realizado" },
      { nome: "Fernanda Oliveira Souza", matricula: "10089", cpf: "45612378911", setor: "Laboratório", cargo: "Técnica Química", periodicidade: "semestral", dataUltimoAso: shiftToday(-170), situacaoAso: "realizado" },
      { nome: "Roberto Alves Lima", matricula: "10115", cpf: "78945612322", setor: "Manutenção", cargo: "Técnico de Manutenção", periodicidade: "periodico", dataUltimoAso: shiftToday(-390), situacaoAso: "realizado" },
      { nome: "Juliana Costa Ferreira", matricula: "10150", cpf: "14725836933", setor: "OP GASP", cargo: "Técnica em Segurança do Trabalho", periodicidade: "periodico", dataUltimoAso: shiftToday(-348), situacaoAso: "realizado" },
      { nome: "Marcos Vinícius Rocha", matricula: "10203", cpf: "25836914744", setor: "Operações", cargo: "Auxiliar de Operações", periodicidade: "semestral", dataUltimoAso: "", situacaoAso: "pendente" },
      { nome: "Patrícia Gomes Ribeiro", matricula: "10244", cpf: "36914725855", setor: "Qualidade", cargo: "Analista de Qualidade", periodicidade: "periodico", dataUltimoAso: "", situacaoAso: "agendado", dataAgendada: shiftToday(5) },
      { nome: "André Luiz Martins", matricula: "10310", cpf: "95175385266", setor: "Administrativo", cargo: "Assistente Administrativo", periodicidade: "periodico", dataUltimoAso: shiftToday(-120), situacaoAso: "realizado" },
      { nome: "Camila Santos Pereira", matricula: "10388", cpf: "75395145677", setor: "SSMA", cargo: "Engenheira de Segurança", periodicidade: "semestral", dataUltimoAso: shiftToday(-60), situacaoAso: "realizado" }
    ];
    let added = 0;
    for (const s of samples) {
      if (findExistingEmployee(s)) continue;
      state.employees.push({
        id: generateId(),
        nome: s.nome,
        matricula: s.matricula,
        cpf: s.cpf,
        setor: s.setor,
        cargo: s.cargo,
        periodicidade: s.periodicidade,
        situacaoAso: s.situacaoAso,
        dataUltimoAso: s.dataUltimoAso,
        dataAgendada: s.dataAgendada || "",
        statusFuncional: "ativo",
        clinica: "Clínica Ocupacional Unidade",
        observacoes: "",
        historico: s.dataUltimoAso
          ? [{ data: s.dataUltimoAso, tipo: s.periodicidade, resultado: "Apto", origem: "Exemplo" }]
          : []
      });
      added++;
    }
    await saveState();
    renderAll();
    showToast(`${added} funcionário(s) de exemplo cadastrado(s)!`, "success");
  }

  // =========================================================================
  // ROBÔ ASSISTENTE DE IA — MONITORAMENTO DE ASOS
  // =========================================================================

  let aiTeaserDismissed = false;
  let aiInitializedGreeting = false;

  function getAiContext() {
    const enriched = state.employees.map((emp) => ({
      emp: sanitizeEmployeeRecord(emp),
      info: computeAsoInfo(emp)
    }));
    const activeOnly = enriched.filter((x) => x.info.status !== "desligado");
    const vencidos = activeOnly.filter((x) => x.info.status === "vencido").sort((a, b) => a.info.urgencyScore - b.info.urgencyScore);
    const vencendo = activeOnly.filter((x) => x.info.status === "vencendo").sort((a, b) => a.info.urgencyScore - b.info.urgencyScore);
    const pendentes = activeOnly.filter((x) => x.info.status === "pendente");
    const emDia = activeOnly.filter((x) => x.info.status === "em_dia");
    return { enriched, activeOnly, vencidos, vencendo, pendentes, emDia };
  }

  function updateAiAssistant(enriched, activeOnly, counts) {
    const badge = document.getElementById("aiBotBadge");
    const teaser = document.getElementById("aiBotTeaser");
    const teaserText = document.getElementById("aiBotTeaserText");
    if (!badge || !teaser || !teaserText) return;

    const totalAlertas = counts.vencido + counts.vencendo + counts.pendente;
    if (totalAlertas > 0) {
      badge.textContent = totalAlertas;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    if (!aiTeaserDismissed && activeOnly.length > 0) {
      if (counts.vencido > 0 || counts.vencendo > 0) {
        teaserText.innerHTML = `
          <strong>🤖 Alerta do Assistente IA:</strong><br>
          Identifiquei <strong>${counts.vencido} ASO(s) vencido(s)</strong> e <strong>${counts.vencendo} vencendo em breve</strong>. Clique para ver a relação!
        `;
        teaser.classList.remove("hidden");
      } else if (counts.pendente > 0) {
        teaserText.innerHTML = `
          <strong>🤖 Assistente IA:</strong><br>
          Temos <strong>${counts.pendente} funcionário(s)</strong> com ASO pendente. Clique para revisar.
        `;
        teaser.classList.remove("hidden");
      } else {
        teaser.classList.add("hidden");
      }
    }

    if (!aiInitializedGreeting && activeOnly.length > 0) {
      aiInitializedGreeting = true;
      const msgContainer = document.getElementById("aiBotMessages");
      if (msgContainer && msgContainer.children.length === 0) {
        appendAiMessage(generateAiReply("resumo"), "bot");
      }
    }
  }

  function appendAiMessage(htmlOrText, sender = "bot") {
    const container = document.getElementById("aiBotMessages");
    if (!container) return;
    const div = document.createElement("div");
    div.className = `ai-msg ${sender}`;
    if (sender === "user") {
      div.textContent = htmlOrText;
    } else {
      div.innerHTML = htmlOrText;
    }
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  }

  function generateAiReply(query) {
    const q = normalizeText(query);
    const { activeOnly, vencidos, vencendo, pendentes, emDia } = getAiContext();

    if (activeOnly.length === 0) {
      return `Ainda não há funcionários ativos carregados. Clique em <strong>Subir SharePoint</strong> ou <strong>+ Novo Funcionário</strong> para eu começar a monitorar os ASOs!`;
    }

    if (q === "vencidos" || q.includes("vencido")) {
      if (vencidos.length === 0) {
        return `✅ Excelente notícia, Graci! Não há <strong>nenhum ASO vencido</strong> no momento.`;
      }
      const top = vencidos.slice(0, 6).map(({ emp, info }) =>
        `• <strong>${escapeHtml(emp.nome)}</strong> (${escapeHtml(emp.setor || "Sem UO")}) — <span style="color:#dc2626">${escapeHtml(info.detail)}</span> <button class="ai-msg-link" data-open-emp="${escapeHtml(emp.id)}">[Abrir ficha]</button>`
      ).join("<br>");
      const more = vencidos.length > 6 ? `<br><em>...e mais ${vencidos.length - 6} colaborador(es).</em>` : "";
      return `🔴 Atenção! Encontrei <strong>${vencidos.length} ASO(s) VENCIDO(S)</strong>:<br><br>${top}${more}`;
    }

    if (q === "vencendo" || q.includes("vencendo") || q.includes("proximo") || q.includes("prazo") || q.includes("30 dias")) {
      if (vencendo.length === 0) {
        return `🟢 Nenhum ASO vence nos próximos ${state.settings.warningDays} dias.`;
      }
      const top = vencendo.slice(0, 6).map(({ emp, info }) =>
        `• <strong>${escapeHtml(emp.nome)}</strong> (${escapeHtml(emp.setor || "Sem UO")}) — Vence em <strong>${formatDateBr(info.dueDate)}</strong> (${escapeHtml(info.detail)}) <button class="ai-msg-link" data-open-emp="${escapeHtml(emp.id)}">[Abrir]</button>`
      ).join("<br>");
      return `🟡 Temos <strong>${vencendo.length} ASO(s) vencendo nos próximos ${state.settings.warningDays} dias</strong>:<br><br>${top}`;
    }

    if (q === "pendentes" || q.includes("pendente") || q.includes("sem data") || q.includes("agendado")) {
      if (pendentes.length === 0) {
        return `✅ Não há funcionários com ASO pendente ou sem data.`;
      }
      const top = pendentes.slice(0, 6).map(({ emp, info }) =>
        `• <strong>${escapeHtml(emp.nome)}</strong> (${escapeHtml(emp.setor || "Sem UO")}) — ${escapeHtml(info.detail)} <button class="ai-msg-link" data-open-emp="${escapeHtml(emp.id)}">[Regularizar]</button>`
      ).join("<br>");
      return `⏳ Temos <strong>${pendentes.length} funcionário(s) pendente(s)</strong>:<br><br>${top}`;
    }

    if (q === "uo" || q.includes("uo") || q.includes("setor") || q.includes("unidade")) {
      const map = new Map();
      activeOnly.forEach(({ emp, info }) => {
        const uo = emp.setor || "Não informado";
        if (!map.has(uo)) map.set(uo, { vencido: 0, vencendo: 0, pendente: 0, total: 0 });
        const d = map.get(uo);
        d.total++;
        if (info.status === "vencido") d.vencido++;
        if (info.status === "vencendo") d.vencendo++;
        if (info.status === "pendente") d.pendente++;
      });
      const rows = Array.from(map.entries())
        .map(([uo, d]) => ({ uo, ...d, crit: d.vencido + d.vencendo + d.pendente }))
        .sort((a, b) => b.crit - a.crit);
      const text = rows.slice(0, 6).map((r) =>
        `• <strong>${escapeHtml(r.uo)}</strong>: ${r.vencido} vencido(s), ${r.vencendo} vencendo, ${r.pendente} pendente(s) <em>(Total: ${r.total})</em>`
      ).join("<br>");
      return `🏢 <strong>Situação por UO (Unidade Operacional):</strong><br><br>${text}`;
    }

    if (q === "resumo" || q.includes("resumo") || q.includes("situacao") || q.includes("status") || q.includes("bom dia") || q.includes("ola") || q.includes("oi")) {
      const pct = Math.round((emDia.length / activeOnly.length) * 100);
      return `
        👋 Olá, Graci! Aqui está o <strong>Boletim de ASOs (${escapeHtml(state.settings.unitName)})</strong>:<br><br>
        🔴 <strong>${vencidos.length}</strong> Vencido(s)<br>
        🟡 <strong>${vencendo.length}</strong> Vencendo (próx. ${state.settings.warningDays} dias)<br>
        ⏳ <strong>${pendentes.length}</strong> Pendente(s)<br>
        🟢 <strong>${emDia.length}</strong> Em dia (<strong>${pct}%</strong> de conformidade)<br><br>
        ${vencidos.length > 0 ? `⚠️ <strong>Prioridade imediata:</strong> regularizar os ${vencidos.length} exame(s) vencido(s).` : `✅ Nenhum exame vencido no momento!`}
      `;
    }

    const matches = activeOnly.filter(({ emp }) =>
      normalizeText(emp.nome).includes(q) ||
      normalizeText(emp.setor || "").includes(q) ||
      normalizeText(emp.cargo || "").includes(q)
    );

    if (matches.length > 0) {
      return matches.slice(0, 4).map(({ emp, info }) => `
        👤 <strong>${escapeHtml(emp.nome)}</strong><br>
        • <strong>UO:</strong> ${escapeHtml(emp.setor || "—")} | <strong>Cargo:</strong> ${escapeHtml(emp.cargo || "Não informado")}<br>
        • <strong>Periodicidade:</strong> ${emp.periodicidade === "semestral" ? "Semestral (6m)" : "Periódico (12m)"}<br>
        • <strong>Último ASO:</strong> ${emp.dataUltimoAso ? formatDateBr(emp.dataUltimoAso) : "—"} | <strong>Vencimento:</strong> ${info.dueDate ? formatDateBr(info.dueDate) : "—"}<br>
        • <strong>Status:</strong> <strong>${escapeHtml(info.label)}</strong> (${escapeHtml(info.detail)})<br>
        <button class="ai-msg-link" data-open-emp="${escapeHtml(emp.id)}">👉 Abrir Ficha deste Colaborador</button>
      `).join("<hr style='border:none;border-top:1px solid #e2e8f0;margin:8px 0'>");
    }

    return `Não encontrei nenhum funcionário com "<strong>${escapeHtml(query)}</strong>". Você pode clicar nos botões rápidos abaixo ou digitar o nome de um colaborador, UO ou cargo!`;
  }

  function speakAiSummary() {
    if (!("speechSynthesis" in window)) {
      showToast("Seu navegador não suporta leitura por voz.", "warning");
      return;
    }
    window.speechSynthesis.cancel();
    const { activeOnly, vencidos, vencendo, pendentes, emDia } = getAiContext();
    const texto = activeOnly.length === 0
      ? "Olá Graci! Ainda não há funcionários cadastrados para monitorar os ASOs."
      : `Olá Graci! Resumo de controle de ASOs da unidade. Temos ${activeOnly.length} colaboradores ativos. No momento, são ${vencidos.length} exames vencidos, ${vencendo.length} vencendo nos próximos dias, ${pendentes.length} pendentes e ${emDia.length} em dia.`;

    const utter = new SpeechSynthesisUtterance(texto);
    utter.lang = "pt-BR";
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  }

  function bindAiAssistantEvents() {
    const fab = document.getElementById("aiBotFab");
    const panel = document.getElementById("aiBotPanel");
    const closeBtn = document.getElementById("aiBotCloseBtn");
    const speakBtn = document.getElementById("aiBotSpeakBtn");
    const teaser = document.getElementById("aiBotTeaser");
    const teaserClose = document.getElementById("aiBotTeaserClose");
    const form = document.getElementById("aiBotForm");
    const input = document.getElementById("aiBotInput");

    if (!fab || !panel) return;

    const togglePanel = () => {
      const isHidden = panel.classList.toggle("hidden");
      if (!isHidden) {
        teaser.classList.add("hidden");
        aiTeaserDismissed = true;
        const msgContainer = document.getElementById("aiBotMessages");
        if (msgContainer && msgContainer.children.length === 0) {
          appendAiMessage(generateAiReply("resumo"), "bot");
        }
        setTimeout(() => input && input.focus(), 80);
      }
    };

    fab.addEventListener("click", togglePanel);
    if (closeBtn) closeBtn.addEventListener("click", () => panel.classList.add("hidden"));
    if (speakBtn) speakBtn.addEventListener("click", speakAiSummary);

    if (teaser) {
      teaser.addEventListener("click", (e) => {
        if (e.target.id === "aiBotTeaserClose") return;
        panel.classList.remove("hidden");
        teaser.classList.add("hidden");
        aiTeaserDismissed = true;
      });
    }
    if (teaserClose) {
      teaserClose.addEventListener("click", (e) => {
        e.stopPropagation();
        teaser.classList.add("hidden");
        aiTeaserDismissed = true;
      });
    }

    document.querySelectorAll("[data-ai-ask]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const ask = chip.dataset.aiAsk;
        appendAiMessage(chip.textContent, "user");
        appendAiMessage(generateAiReply(ask), "bot");
      });
    });

    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        appendAiMessage(text, "user");
        appendAiMessage(generateAiReply(text), "bot");
      });
    }
  }

  // =========================================================================
  // EVENT WIRING
  // =========================================================================

  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    const mobileMenuBtn = document.getElementById("mobileMenuBtn");
    if (mobileMenuBtn) {
      mobileMenuBtn.addEventListener("click", () => {
        const sidebar = document.getElementById("sidebar");
        if (sidebar) sidebar.classList.toggle("open");
      });
    }

    const globalSearch = document.getElementById("globalSearchInput");
    const tableSearch = document.getElementById("tableSearchInput");
    globalSearch.addEventListener("input", (e) => {
      tableSearch.value = e.target.value;
      if (activeView !== "employees" && e.target.value.trim().length > 0) {
        switchView("employees");
      } else {
        renderAll();
      }
    });
    tableSearch.addEventListener("input", (e) => {
      globalSearch.value = e.target.value;
      renderAll();
    });

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        globalSearch.focus();
      }
      if (e.key === "Escape") {
        closeModal("attachmentViewerModal");
        closeModal("newEmployeeModal");
        closeModal("editEmployeeModal");
      }
    });

    ["btnNewEmployee", "btnTopNewEmployee", "btnDashNewEmployee"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener("click", openNewEmployeeModal);
    });

    document.getElementById("btnQuickImport").addEventListener("click", () => switchView("import"));
    document.getElementById("btnSeeAllAlerts").addEventListener("click", () => switchView("alerts"));
    document.getElementById("btnLoadSharePointSeed").addEventListener("click", () => loadSharePointSeed({ silent: false }));
    document.getElementById("btnLoadDemoData").addEventListener("click", loadDemoData);

    document.querySelectorAll("[data-kpi-filter]").forEach((card) => {
      card.addEventListener("click", () => {
        tableStatusFilter = card.dataset.kpiFilter;
        switchView("employees");
      });
    });

    document.querySelectorAll("#statusFilterTabs .tab-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        tableStatusFilter = chip.dataset.status;
        renderAll();
      });
    });

    ["filterPeriodicity", "filterSector", "filterSort"].forEach((id) => {
      document.getElementById(id).addEventListener("change", renderAll);
    });

    document.addEventListener("click", async (e) => {
      const viewAttBtn = e.target.closest("[data-view-att]");
      if (viewAttBtn) {
        e.stopPropagation();
        await openAttachmentViewer(viewAttBtn.dataset.viewAtt, viewAttBtn.dataset.attOwner || "");
        return;
      }

      const dlAttBtn = e.target.closest("[data-dl-att]");
      if (dlAttBtn) {
        e.stopPropagation();
        await downloadAttachment(dlAttBtn.dataset.dlAtt);
        return;
      }

      const attachHistBtn = e.target.closest("[data-attach-history-emp]");
      if (attachHistBtn) {
        pendingHistoryAttach = {
          empId: attachHistBtn.dataset.attachHistoryEmp,
          histIdx: parseInt(attachHistBtn.dataset.attachHistoryIdx, 10)
        };
        document.getElementById("historyAttachmentInput").click();
        return;
      }

      if (e.target.closest("#btnTriggerAttachCurrent")) {
        document.getElementById("editAttachmentInput").click();
        return;
      }

      if (e.target.closest("#btnRemoveCurrentAttachment")) {
        const empId = document.getElementById("editEmpId").value;
        const emp = state.employees.find((x) => x.id === empId);
        if (emp && emp.anexoAtual) {
          const oldId = emp.anexoAtual.attachmentId;
          emp.anexoAtual = null;
          if (!(emp.historico || []).some((h) => h.attachmentId === oldId)) {
            await deleteAttachmentRecord(oldId);
          }
          await saveState();
          renderEditAttachmentPanel(emp);
          renderAll();
          showToast("Anexo removido do ASO atual.", "info");
        }
        return;
      }

      const target = e.target.closest("[data-open-emp]");
      if (target) {
        openEditEmployeeModal(target.dataset.openEmp);
      }

      const closeBtn = e.target.closest("[data-close-modal]");
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
      }
    });

    document.getElementById("editAttachmentInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const empId = document.getElementById("editEmpId").value;
      const emp = state.employees.find((x) => x.id === empId);
      if (!emp) return;
      try {
        const meta = await saveAttachmentFile(file);
        const oldId = emp.anexoAtual ? emp.anexoAtual.attachmentId : null;
        emp.anexoAtual = meta;
        if (oldId && !(emp.historico || []).some((h) => h.attachmentId === oldId)) {
          await deleteAttachmentRecord(oldId);
        }
        await saveState();
        renderEditAttachmentPanel(emp);
        renderAll();
        showToast(`Documento "${file.name}" anexado ao ASO de ${emp.nome}!`, "success");
      } catch (err) {
        showToast(err.message || "Erro ao anexar arquivo.", "error");
      }
    });

    document.getElementById("historyAttachmentInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file || !pendingHistoryAttach) return;
      const { empId, histIdx } = pendingHistoryAttach;
      pendingHistoryAttach = null;
      const emp = state.employees.find((x) => x.id === empId);
      if (!emp || !emp.historico || !emp.historico[histIdx]) return;
      try {
        const meta = await saveAttachmentFile(file);
        emp.historico[histIdx].attachmentId = meta.attachmentId;
        emp.historico[histIdx].attachmentName = meta.fileName;
        emp.historico[histIdx].attachmentType = meta.mimeType;
        emp.historico[histIdx].attachmentSize = meta.size;
        await saveState();
        openEditEmployeeModal(emp.id, "historico");
        renderAll();
        showToast("Documento anexado ao registro histórico!", "success");
      } catch (err) {
        showToast(err.message || "Erro ao anexar arquivo.", "error");
      }
    });

    ["newNome", "newMatricula", "newCpf"].forEach((id) => {
      document.getElementById(id).addEventListener("input", checkNewEmployeeDuplicate);
    });

    document.getElementById("newSituacaoAso").addEventListener("change", (e) => {
      const val = e.target.value;
      document.getElementById("newDataAsoWrap").classList.toggle("hidden", val === "pendente");
      document.getElementById("newDataAgendadaWrap").classList.toggle("hidden", val !== "agendado");
    });

    document.getElementById("btnOpenExistingFromDuplicate").addEventListener("click", () => {
      if (!matchedExistingEmployeeId) return;
      const targetId = matchedExistingEmployeeId;
      closeModal("newEmployeeModal");
      openEditEmployeeModal(targetId);
    });

    document.getElementById("newEmployeeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const nome = document.getElementById("newNome").value.trim();
      const matricula = document.getElementById("newMatricula").value.trim();
      const cpf = document.getElementById("newCpf").value.trim();
      const setor = document.getElementById("newSetor").value.trim();
      const cargo = document.getElementById("newCargo").value.trim();
      const periodicidade = document.getElementById("newPeriodicidade").value;
      const situacaoAso = document.getElementById("newSituacaoAso").value;
      const dataUltimoAso = situacaoAso === "pendente" ? "" : document.getElementById("newDataAso").value;
      const dataAgendada = situacaoAso === "agendado" ? document.getElementById("newDataAgendada").value : "";
      const observacoes = document.getElementById("newObs").value.trim();
      const newFile = document.getElementById("newAttachmentFile").files[0] || null;

      const dup = findExistingEmployee({ nome, matricula, cpf });
      if (dup) {
        checkNewEmployeeDuplicate();
        showToast("Inclusão bloqueada: funcionário já existe no sistema.", "error");
        return;
      }

      let anexoAtual = null;
      if (newFile) {
        try {
          anexoAtual = await saveAttachmentFile(newFile);
        } catch (err) {
          showToast(err.message || "Erro ao salvar anexo.", "error");
          return;
        }
      }

      const historico = [];
      if (dataUltimoAso) {
        historico.push({
          data: dataUltimoAso,
          tipo: periodicidade,
          resultado: "Apto",
          origem: "Cadastro Inicial",
          attachmentId: anexoAtual ? anexoAtual.attachmentId : undefined,
          attachmentName: anexoAtual ? anexoAtual.fileName : undefined
        });
      }

      state.employees.push({
        id: generateId(),
        nome,
        matricula,
        cpf,
        setor,
        cargo,
        periodicidade,
        situacaoAso,
        dataUltimoAso,
        dataAgendada,
        statusFuncional: "ativo",
        clinica: "",
        observacoes,
        anexoAtual,
        historico
      });

      await saveState();
      closeModal("newEmployeeModal");
      renderAll();
      showToast(`Funcionário ${nome} cadastrado com sucesso!`, "success");
    });

    document.querySelectorAll(".modal-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchEmpModalTab(tab.dataset.empTab));
    });

    document.getElementById("editEmployeeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("editEmpId").value;
      const emp = state.employees.find((x) => x.id === id);
      if (!emp) return;

      const nome = document.getElementById("editNome").value.trim();
      const matricula = document.getElementById("editMatricula").value.trim();
      const cpf = document.getElementById("editCpf").value.trim();

      const collision = findExistingEmployee({ nome, matricula, cpf }, id);
      if (collision) {
        showToast(`Conflito com outro cadastro: ${collision.reason}`, "error");
        return;
      }

      emp.nome = nome;
      emp.matricula = matricula;
      emp.cpf = cpf;
      emp.setor = document.getElementById("editSetor").value.trim();
      emp.cargo = document.getElementById("editCargo").value.trim();
      emp.periodicidade = document.getElementById("editPeriodicidade").value;
      emp.situacaoAso = document.getElementById("editSituacaoAso").value;
      emp.dataUltimoAso = document.getElementById("editDataAso").value;
      emp.dataAgendada = document.getElementById("editDataAgendada").value;
      emp.statusFuncional = document.getElementById("editStatusFuncional").value;
      emp.clinica = document.getElementById("editClinica").value.trim();
      emp.observacoes = document.getElementById("editObs").value.trim();

      await saveState();
      closeModal("editEmployeeModal");
      renderAll();
      showToast(`Ficha de ${emp.nome} atualizada!`, "success");
    });

    document.getElementById("renewAsoForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("editEmpId").value;
      const emp = state.employees.find((x) => x.id === id);
      if (!emp) return;

      const tipo = document.getElementById("renewTipo").value;
      const data = document.getElementById("renewData").value;
      const resultado = document.getElementById("renewResultado").value;
      const clinica = document.getElementById("renewClinica").value.trim();
      const obs = document.getElementById("renewObs").value.trim();
      const renewFile = document.getElementById("renewAttachmentFile").files[0] || null;

      if (!data) {
        showToast("Informe a data de realização do novo ASO.", "error");
        return;
      }

      let attMeta = null;
      if (renewFile) {
        try {
          attMeta = await saveAttachmentFile(renewFile);
        } catch (err) {
          showToast(err.message || "Erro ao salvar anexo.", "error");
          return;
        }
      }

      emp.historico = emp.historico || [];
      emp.historico.push({
        data,
        tipo,
        resultado,
        clinica,
        obs,
        origem: "Renovação",
        attachmentId: attMeta ? attMeta.attachmentId : undefined,
        attachmentName: attMeta ? attMeta.fileName : undefined
      });

      emp.periodicidade = tipo;
      emp.dataUltimoAso = data;
      emp.situacaoAso = "realizado";
      emp.dataAgendada = "";
      if (clinica) emp.clinica = clinica;
      if (attMeta) emp.anexoAtual = attMeta;

      await saveState();
      openEditEmployeeModal(emp.id, "historico");
      renderAll();
      showToast("Novo ASO registrado e vencimento recalculado!", "success");
    });

    document.getElementById("btnDeleteEmployee").addEventListener("click", async () => {
      const id = document.getElementById("editEmpId").value;
      const emp = state.employees.find((x) => x.id === id);
      if (!emp) return;
      if (!confirm(`Tem certeza que deseja excluir permanentemente ${emp.nome}?`)) return;

      if (emp.anexoAtual && emp.anexoAtual.attachmentId) {
        await deleteAttachmentRecord(emp.anexoAtual.attachmentId);
      }
      for (const h of emp.historico || []) {
        if (h.attachmentId) await deleteAttachmentRecord(h.attachmentId);
      }
      state.employees = state.employees.filter((x) => x.id !== id);
      await saveState();
      closeModal("editEmployeeModal");
      renderAll();
      showToast("Funcionário removido do sistema.", "info");
    });

    const dropzone = document.getElementById("importDropzone");
    const fileInput = document.getElementById("importFileInput");
    document.getElementById("btnSelectFile").addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("click", (e) => {
      if (e.target.id !== "btnSelectFile") fileInput.click();
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", async (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      const file = e.dataTransfer.files[0];
      if (file) await handleImportFile(file);
    });

    fileInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (file) await handleImportFile(file);
    });

    document.getElementById("btnParsePasted").addEventListener("click", () => {
      const text = document.getElementById("importPasteTextarea").value.trim();
      if (!text) {
        showToast("Cole os dados da tabela do SharePoint antes de analisar.", "warning");
        return;
      }
      try {
        const parsed = window.SharePointParser.parsePastedTable(text);
        startImportWizard(parsed);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("sheetSelector").addEventListener("change", (e) => {
      prepareMappingForSheet(parseInt(e.target.value, 10));
    });

    document.getElementById("btnResetImport").addEventListener("click", resetImportWizard);
    document.getElementById("btnAnalyzeImport").addEventListener("click", analyzeImportRows);
    document.getElementById("btnBackToMapping").addEventListener("click", () => {
      document.getElementById("importStepReview").classList.add("hidden");
      document.getElementById("importStepMapping").classList.remove("hidden");
    });

    document.getElementById("existingPolicySelect").addEventListener("change", renderImportReview);
    document.getElementById("btnCancelImport").addEventListener("click", resetImportWizard);
    document.getElementById("btnConfirmImport").addEventListener("click", commitImport);

    document.getElementById("btnExportUrgent").addEventListener("click", () => {
      const enriched = state.employees.map((emp) => ({ emp, info: computeAsoInfo(emp) }));
      const urgent = enriched.filter((x) => ["vencido", "vencendo", "pendente"].includes(x.info.status));
      exportCsvReport(urgent.length ? urgent : enriched, "relatorio_asos_pendencias");
    });

    document.getElementById("btnExportAlertsOnly").addEventListener("click", () => {
      const enriched = state.employees.map((emp) => ({ emp, info: computeAsoInfo(emp) }));
      const urgent = enriched.filter((x) => ["vencido", "vencendo", "pendente"].includes(x.info.status));
      exportCsvReport(urgent, "asos_vencidos_vencendo_pendentes");
    });

    document.getElementById("btnExportFiltered").addEventListener("click", () => {
      const enriched = state.employees.map((emp) => ({ emp, info: computeAsoInfo(emp) }));
      exportCsvReport(getFilteredEmployees(enriched), "lista_funcionarios_aso");
    });

    document.getElementById("btnPrintAlerts").addEventListener("click", () => window.print());

    document.getElementById("settingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      state.settings.unitName = document.getElementById("settingUnitName").value.trim() || "Unidade Operacional";
      state.settings.warningDays = parseInt(document.getElementById("settingWarningDays").value, 10) || 30;
      await saveState();
      renderAll();
      showToast("Configurações salvas!", "success");
    });

    document.getElementById("btnExportJsonBackup").addEventListener("click", async () => {
      const attachments = await exportAllAttachmentsForBackup();
      const payload = { ...state, attachments };
      downloadBlob(JSON.stringify(payload, null, 2), `backup_controle_aso_${todayIso()}.json`, "application/json");
      showToast(`Backup JSON gerado (${attachments.length} anexo(s) incluído(s)).`, "success");
    });

    const jsonBackupInput = document.getElementById("importJsonBackupInput");
    document.getElementById("btnImportJsonBackupTrigger").addEventListener("click", () => jsonBackupInput.click());
    jsonBackupInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!Array.isArray(parsed.employees)) throw new Error("Arquivo de backup inválido.");
        state = normalizeLoadedState(parsed);
        if (Array.isArray(parsed.attachments)) {
          await restoreAttachmentsFromBackup(parsed.attachments);
        }
        await saveState();
        renderAll();
        showToast(`Backup restaurado com ${state.employees.length} funcionário(s)!`, "success");
      } catch (err) {
        showToast("Erro ao restaurar backup: " + err.message, "error");
      }
      jsonBackupInput.value = "";
    });

    document.getElementById("btnClearAllData").addEventListener("click", async () => {
      if (!confirm("Isso apagará TODOS os funcionários, anexos e histórico salvos neste aplicativo. Deseja continuar?")) return;
      state = structuredClone(DEFAULT_STATE);
      await clearAttachmentsStore();
      await saveState();
      renderAll();
      showToast("Todos os dados foram removidos.", "info");
    });

    bindAiAssistantEvents();
  }

  async function handleImportFile(file) {
    try {
      const parsed = await window.SharePointParser.parseSpreadsheetFile(file);
      startImportWizard(parsed);
    } catch (err) {
      showToast(err.message || "Erro ao ler arquivo.", "error");
    }
  }

  // =========================================================================
  // BOOTSTRAP
  // =========================================================================

  async function loadSharePointSeed({ silent = false } = {}) {
    if (!window.SHAREPOINT_SEED_CSV || !window.SharePointParser) {
      if (!silent) showToast("Arquivo de carga SharePoint não encontrado.", "error");
      return;
    }

    const parsed = window.SharePointParser.parsePastedTable(window.SHAREPOINT_SEED_CSV);
    const sheet = parsed.sheets[0];
    const headerRowIdx = detectHeaderRowIndex(sheet.rows);
    const headers = (sheet.rows[headerRowIdx] || []).map((h, i) =>
      window.SharePointParser.decodeSharePointHexEntities(h) || `Coluna ${i + 1}`
    );
    const mapping = autoMapColumns(headers);
    const dataRows = sheet.rows.slice(headerRowIdx + 1);
    const getCell = (row, key) => (mapping[key] >= 0 ? String(row[mapping[key]] || "").trim() : "");

    const candidates = [];
    const seenInFile = new Map();

    dataRows.forEach((row) => {
      const nome = getCell(row, "nome") || getCell(row, "nomeAlternativo");
      if (!nome) return;

      const setor = getCell(row, "setor") || "Não informado";
      let cargo = getCell(row, "cargo");
      let rawPeriod = getCell(row, "periodicidade");

      if (isPeriodicityOnlyString(cargo)) {
        if (!rawPeriod) rawPeriod = cargo;
        cargo = "";
      }

      const periodicidade = parsePeriodicityValue(rawPeriod);
      const parsedDate = parseFlexibleDate(getCell(row, "dataUltimoAso"));
      const situacaoAso = parseSituacaoHint(getCell(row, "situacao"), parsedDate);
      const rawStatusFunc = getCell(row, "statusFuncional");
      const statusFuncional = parseStatusFuncionalValue(rawStatusFunc);
      const observacoes = getCell(row, "observacoes");

      const key = "name:" + normalizeText(nome);
      if (seenInFile.has(key)) {
        const prev = seenInFile.get(key);
        if (!prev.cargo && cargo) prev.cargo = cargo;
        if (parsedDate) {
          if (!prev.dataUltimoAso || parsedDate > prev.dataUltimoAso) {
            if (prev.dataUltimoAso) {
              prev.historico.push({
                data: prev.dataUltimoAso,
                tipo: prev.periodicidade,
                resultado: "Apto",
                obs: prev.rawPeriod ? `Tipo original: ${prev.rawPeriod}` : "",
                origem: "Planilha SharePoint"
              });
            }
            prev.dataUltimoAso = parsedDate;
            prev.periodicidade = periodicidade;
            prev.rawPeriod = rawPeriod;
            prev.situacaoAso = situacaoAso;
            if (rawStatusFunc) prev.statusFuncional = statusFuncional;
          } else {
            prev.historico.push({
              data: parsedDate,
              tipo: periodicidade,
              resultado: "Apto",
              obs: rawPeriod ? `Tipo original: ${rawPeriod}` : "",
              origem: "Planilha SharePoint"
            });
          }
        }
        if (rawStatusFunc && statusFuncional !== "ativo" && parsedDate >= (prev.dataUltimoAso || "")) {
          prev.statusFuncional = statusFuncional;
        }
        return;
      }

      const candidate = {
        nome,
        matricula: "",
        cpf: "",
        setor,
        cargo,
        periodicidade,
        rawPeriod,
        situacaoAso,
        dataUltimoAso: parsedDate || "",
        dataAgendada: "",
        statusFuncional,
        clinica: "",
        observacoes,
        anexoAtual: null,
        historico: []
      };
      seenInFile.set(key, candidate);
      candidates.push(candidate);
    });

    let created = 0;
    let skipped = 0;

    for (const c of candidates) {
      if (findExistingEmployee(c)) {
        skipped++;
        continue;
      }
      if (c.dataUltimoAso) {
        c.historico.push({
          data: c.dataUltimoAso,
          tipo: c.periodicidade,
          resultado: "Apto",
          obs: c.rawPeriod ? `Tipo original: ${c.rawPeriod}` : "",
          origem: "Planilha SharePoint"
        });
      }
      delete c.rawPeriod;
      c.id = generateId();
      state.employees.push(c);
      created++;
    }

    if (created > 0) {
      state.importHistory.unshift({
        fileName: "Planilha SharePoint (Carga Inicial)",
        at: new Date().toISOString(),
        created,
        skipped,
        updated: 0
      });
      state.importHistory = state.importHistory.slice(0, 20);
      await saveState();
      renderAll();
    }

    if (!silent) {
      showToast(
        created > 0
          ? `${created} colaborador(es) da planilha SharePoint carregado(s) (${skipped} já existente(s) preservado(s))!`
          : `Todos os ${skipped} colaboradores da planilha já estão cadastrados no sistema.`,
        created > 0 ? "success" : "info"
      );
    }
  }

  // =========================================================================
  // SINCRONIA ENTRE APARELHOS (Firebase Realtime Database — nó bavgru_aso)
  // =========================================================================

  const NUVEM_URL = "https://ssma-bavgru-default-rtdb.firebaseio.com/bavgru_aso";
  const NUVEM_ON = true;

  let estadoNuvem = { fase: "inicial", ultima: null };
  let timerNuvem = null;
  let nuvemPronta = false;
  let puxandoNuvem = false;
  let carimbarAtivo = true;
  let enviados = new Map();
  let snapshot = new Map();

  function digitalEmp(emp) {
    const copia = Object.assign({}, emp);
    delete copia.atualizadoEm;
    return JSON.stringify(copia);
  }

  function quandoEmp(emp) {
    const t = Date.parse((emp && emp.atualizadoEm) || "");
    return isNaN(t) ? 0 : t;
  }

  function chaveDoNome(nome) {
    return String(normalizeText(nome || "")).trim().replace(/[^a-z0-9]+/g, "_").slice(0, 120);
  }

  function chavesLocais() {
    const contagem = new Map();
    const mapa = new Map();
    state.employees.forEach((emp) => {
      let base = chaveDoNome(emp.nome);
      if (!base) base = "id_" + String(emp.id || "sem_nome").replace(/[^a-zA-Z0-9]+/g, "_");
      const n = (contagem.get(base) || 0) + 1;
      contagem.set(base, n);
      const k = n === 1 ? "n_" + base : "n_" + base + "__" + n;
      mapa.set(k, emp);
    });
    return mapa;
  }

  function marcarAlterados() {
    if (!carimbarAtivo || !state || !Array.isArray(state.employees)) return;
    const agora = new Date().toISOString();
    const atuais = chavesLocais();
    atuais.forEach((emp, k) => {
      const d = digitalEmp(emp);
      if (snapshot.get(k) !== d) {
        emp.atualizadoEm = agora;
        snapshot.set(k, d);
      }
    });
    Array.from(snapshot.keys()).forEach((k) => {
      if (!atuais.has(k)) snapshot.delete(k);
    });
  }

  function prepararSnapshot() {
    snapshot = new Map();
    chavesLocais().forEach((emp, k) => snapshot.set(k, digitalEmp(emp)));
  }

  function pintarNuvem() {
    const txt = document.getElementById("syncTxt");
    const dot = document.getElementById("syncDot");
    const pill = document.getElementById("syncPill");
    const info = document.getElementById("syncInfo");
    if (!txt || !dot || !pill) return;

    const mapa = {
      ok: ["Sincronizado", "#008542", "#E6F3EC", "#0B5D33"],
      enviando: ["Sincronizando…", "#C99A00", "#FFF6DA", "#7A5B00"],
      local: ["Só neste aparelho", "#8A968F", "#EEF0F2", "#5B636E"],
      erro: ["Sem conexão com a nuvem", "#C62828", "#FDECEC", "#8E1B1B"],
      inicial: ["Verificando…", "#8A968F", "#EEF0F2", "#5B636E"]
    };
    const m = mapa[estadoNuvem.fase] || mapa.inicial;
    txt.textContent = m[0];
    dot.style.background = m[1];
    pill.style.background = m[2];
    pill.style.color = m[3];

    if (info) {
      info.textContent = estadoNuvem.ultima
        ? "Última sincronia: " + new Date(estadoNuvem.ultima).toLocaleString("pt-BR")
        : "Ainda não sincronizou neste aparelho.";
    }
  }

  function aplicarRemotoNuvem(dados) {
    const remotos = dados && dados.funcionarios && typeof dados.funcionarios === "object" ? dados.funcionarios : {};
    const removidosRemotos = dados && dados.removidos && typeof dados.removidos === "object" ? dados.removidos : {};
    const removidos = Object.assign({}, removidosRemotos, state.removidos || {});

    const atuais = chavesLocais();
    const porNome = new Map();
    const chaveDe = new Map();
    atuais.forEach((emp, k) => { porNome.set(k, emp); chaveDe.set(emp, k); });

    let mudou = false;

    Object.keys(remotos).forEach((k) => {
      const remoto = sanitizeEmployeeRecord(remotos[k]);
      if (!remoto || typeof remoto !== "object" || !remoto.nome) return;
      const existente = porNome.get(k);
      if (!existente) {
        state.employees.push(remoto);
        mudou = true;
        return;
      }
      if (quandoEmp(remoto) > quandoEmp(existente)) {
        Object.assign(existente, remoto);
        mudou = true;
      }
    });

    const antes = state.employees.length;
    state.employees = state.employees.filter((emp) => {
      const carimbo = removidos[chaveDe.get(emp)];
      if (carimbo && (Date.parse(carimbo) || 0) >= quandoEmp(emp)) return false;
      return true;
    });
    if (state.employees.length !== antes) mudou = true;

    state.removidos = removidos;
    if (mudou) persistirLocalSemNuvem();
    return mudou;
  }

  async function persistirLocalSemNuvem() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch {}
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const req = tx.objectStore(STORE_NAME).put(state, "root");
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {}
  }

  async function carregarNuvem() {
    if (!NUVEM_ON || puxandoNuvem) return false;
    puxandoNuvem = true;
    try {
      const resp = await fetch(NUVEM_URL + ".json", { cache: "no-store" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const dados = await resp.json();
      const remotos = dados && dados.funcionarios && typeof dados.funcionarios === "object" ? dados.funcionarios : {};

      let mudou = false;
      if (dados && typeof dados === "object") mudou = aplicarRemotoNuvem(dados);

      snapshot = new Map();
      enviados = new Map();
      chavesLocais().forEach((emp, k) => {
        const d = digitalEmp(emp);
        snapshot.set(k, d);
        const remoto = remotos[k];
        if (remoto && digitalEmp(remoto) === d) enviados.set(k, d);
      });

      estadoNuvem.fase = "ok";
      estadoNuvem.ultima = new Date().toISOString();
      nuvemPronta = true;
      pintarNuvem();
      if (mudou) renderAll();
      return true;
    } catch (e) {
      estadoNuvem.fase = navigator.onLine === false ? "local" : "erro";
      nuvemPronta = true;
      pintarNuvem();
      return false;
    } finally {
      puxandoNuvem = false;
    }
  }

  function agendarEnvioNuvem() {
    if (!NUVEM_ON || !nuvemPronta) return;
    clearTimeout(timerNuvem);
    timerNuvem = setTimeout(() => { enviarNuvem(); }, 1200);
  }

  async function enviarNuvem() {
    if (!NUVEM_ON || !nuvemPronta) return;
    if (navigator.onLine === false) {
      estadoNuvem.fase = "local";
      pintarNuvem();
      return;
    }
    const lote = {};
    const atuais = chavesLocais();
    atuais.forEach((emp, k) => {
      const d = digitalEmp(emp);
      if (enviados.get(k) !== d) lote[k] = emp;
    });

    const agora = new Date().toISOString();
    const apagados = {};
    Array.from(enviados.keys()).forEach((k) => {
      if (!atuais.has(k)) {
        state.removidos[k] = state.removidos[k] || agora;
        apagados[k] = state.removidos[k];
      }
    });

    if (!Object.keys(lote).length && !Object.keys(apagados).length) return;

    estadoNuvem.fase = "enviando";
    pintarNuvem();

    try {
      if (Object.keys(lote).length) {
        const r1 = await fetch(NUVEM_URL + "/funcionarios.json", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(lote)
        });
        if (!r1.ok) throw new Error("HTTP " + r1.status);
        Object.keys(lote).forEach((k) => enviados.set(k, digitalEmp(lote[k])));
      }
      if (Object.keys(apagados).length) {
        const r2 = await fetch(NUVEM_URL + "/removidos.json", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(apagados)
        });
        if (!r2.ok) throw new Error("HTTP " + r2.status);
        Object.keys(apagados).forEach((k) => enviados.delete(k));
      }
      estadoNuvem.fase = "ok";
      estadoNuvem.ultima = new Date().toISOString();
      pintarNuvem();
    } catch (e) {
      estadoNuvem.fase = "erro";
      pintarNuvem();
    }
  }

  async function init() {
    carimbarAtivo = false;
    await loadState();
    if (state.employees.length === 0) {
      await loadSharePointSeed({ silent: true });
    }
    carimbarAtivo = true;
    prepararSnapshot();
    await carregarNuvem();
    bindEvents();
    renderAll();

    setTimeout(() => enviarNuvem(), 600);

    window.addEventListener("online", () => { carregarNuvem(); });
    window.addEventListener("offline", () => { estadoNuvem.fase = "local"; pintarNuvem(); });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") carregarNuvem();
    });

    const btnSync = document.getElementById("btnSyncNow");
    if (btnSync) {
      btnSync.addEventListener("click", async () => {
        showToast("Sincronizando com a nuvem…", "info");
        await carregarNuvem();
        await enviarNuvem();
        showToast(
          estadoNuvem.fase === "ok" ? "Sincronizado com a nuvem." : "Não foi possível sincronizar agora.",
          estadoNuvem.fase === "ok" ? "success" : "error"
        );
      });
    }

    pintarNuvem();

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
