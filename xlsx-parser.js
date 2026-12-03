/**
 * SharePoint Spreadsheet Parser (Zero-Dependency, Offline-Ready)
 * Supports: .xlsx (OOXML ZIP), .csv / .tsv / .txt (UTF-8 & Windows-1252),
 * HTML/XML .xls exports from SharePoint, and pasted tabular text.
 */
(function (global) {
  "use strict";

  const EXCEL_BUILT_IN_DATE_FMTS = new Set([
    14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58
  ]);

  function decodeSharePointHexEntities(str) {
    if (!str) return "";
    return String(str).replace(/_x([0-9a-fA-F]{4})_/g, (_, hex) => {
      try {
        return String.fromCharCode(parseInt(hex, 16));
      } catch {
        return _;
      }
    });
  }

  function decodeBufferSmart(buffer) {
    const bytes = new Uint8Array(buffer);
    // Strip UTF-8 BOM if present
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder("utf-8").decode(bytes.subarray(3));
    }
    // UTF-16LE BOM
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder("utf-16le").decode(bytes.subarray(2));
    }
    // Try strict UTF-8 first, fallback to Windows-1252 (common in Brazilian Excel/SharePoint CSVs)
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }

  function detectDelimiter(text) {
    const sampleLines = text.split(/\r?\n/).slice(0, 10).filter((l) => l.trim().length > 0);
    const candidates = ["\t", ";", ","];
    let best = ";";
    let bestScore = -1;

    for (const delim of candidates) {
      const counts = sampleLines.map((line) => {
        let count = 0;
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') inQuotes = !inQuotes;
          else if (ch === delim && !inQuotes) count++;
        }
        return count;
      });
      if (counts.length === 0) continue;
      const minC = Math.min(...counts);
      const maxC = Math.max(...counts);
      const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
      if (avg > 0) {
        const consistencyBonus = minC === maxC ? 2 : 0;
        const score = avg + consistencyBonus;
        if (score > bestScore) {
          bestScore = score;
          best = delim;
        }
      }
    }
    return best;
  }

  function parseDelimitedText(text, forcedDelimiter) {
    const clean = text.replace(/^\uFEFF/, "");
    const delimiter = forcedDelimiter || detectDelimiter(clean);
    const rows = [];
    let currentRow = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentCell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          currentRow.push(currentCell.trim());
          currentCell = "";
        } else if (ch === "\r" && next === "\n") {
          currentRow.push(currentCell.trim());
          rows.push(currentRow);
          currentRow = [];
          currentCell = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          currentRow.push(currentCell.trim());
          rows.push(currentRow);
          currentRow = [];
          currentCell = "";
        } else {
          currentCell += ch;
        }
      }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
    }

    return rows.filter((r) => r.some((cell) => cell !== ""));
  }

  function parseHtmlOrXmlSpreadsheet(text) {
    const trimmed = text.trim();
    const parser = new DOMParser();

    // HTML table export (common in SharePoint .xls exports)
    if (/<table[\s>]/i.test(trimmed)) {
      const doc = parser.parseFromString(trimmed, "text/html");
      const table = doc.querySelector("table");
      if (table) {
        const rows = [];
        table.querySelectorAll("tr").forEach((tr) => {
          const row = [];
          tr.querySelectorAll("th, td").forEach((cell) => {
            row.push((cell.textContent || "").replace(/\s+/g, " ").trim());
          });
          if (row.some((v) => v !== "")) rows.push(row);
        });
        if (rows.length > 0) {
          return [{ name: "Planilha SharePoint", rows }];
        }
      }
    }

    // SpreadsheetML 2003 XML
    if (/<Workbook[\s>]/i.test(trimmed) && /<Worksheet[\s>]/i.test(trimmed)) {
      const doc = parser.parseFromString(trimmed, "text/xml");
      const sheets = [];
      const wsList = Array.from(doc.getElementsByTagName("*")).filter((el) => el.localName === "Worksheet");
      for (const ws of wsList) {
        const name = ws.getAttribute("ss:Name") || ws.getAttribute("Name") || "Aba";
        const rows = [];
        const rowEls = Array.from(ws.getElementsByTagName("*")).filter((el) => el.localName === "Row");
        for (const rEl of rowEls) {
          const row = [];
          let colIdx = 0;
          const cells = Array.from(rEl.children).filter((c) => c.localName === "Cell");
          for (const cEl of cells) {
            const idxAttr = cEl.getAttribute("ss:Index") || cEl.getAttribute("Index");
            if (idxAttr) {
              const targetIdx = parseInt(idxAttr, 10) - 1;
              while (colIdx < targetIdx) {
                row.push("");
                colIdx++;
              }
            }
            const dataEl = Array.from(cEl.children).find((ch) => ch.localName === "Data");
            let val = dataEl ? (dataEl.textContent || "").trim() : "";
            const typeAttr = dataEl ? (dataEl.getAttribute("ss:Type") || dataEl.getAttribute("Type")) : "";
            if (typeAttr === "DateTime" && /^\d{4}-\d{2}-\d{2}/.test(val)) {
              val = val.slice(0, 10);
            }
            row.push(val);
            colIdx++;
          }
          if (row.some((v) => v !== "")) rows.push(row);
        }
        if (rows.length > 0) sheets.push({ name, rows });
      }
      if (sheets.length > 0) return sheets;
    }

    return null;
  }

  // --- Pure-JS ZIP reader for .xlsx ---
  async function unzipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

    // Find End of Central Directory (0x06054b50)
    const minOffset = Math.max(0, bytes.length - 65557);
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error("Arquivo .xlsx inválido ou corrompido (assinatura ZIP não encontrada).");
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const centralDirOffset = view.getUint32(eocdOffset + 16, true);

    const entries = new Map();
    const decoder = new TextDecoder("utf-8");
    let ptr = centralDirOffset;

    for (let i = 0; i < totalEntries; i++) {
      if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
        break;
      }
      const compressionMethod = view.getUint16(ptr + 10, true);
      const compressedSize = view.getUint32(ptr + 20, true);
      const fileNameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
      ptr += 46 + fileNameLen + extraLen + commentLen;

      if (fileName.endsWith("/")) continue;

      if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        continue;
      }
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

      entries.set(fileName.replace(/^\/+/, ""), {
        compressionMethod,
        compressedSlice
      });
    }

    async function readEntryText(name) {
      const normalized = name.replace(/^\/+/, "");
      const entry = entries.get(normalized);
      if (!entry) return null;

      let rawBytes;
      if (entry.compressionMethod === 0) {
        rawBytes = entry.compressedSlice;
      } else if (entry.compressionMethod === 8) {
        if (typeof DecompressionStream === "undefined") {
          throw new Error("Seu navegador não suporta DecompressionStream para ler .xlsx. Exporte como CSV no SharePoint ou atualize o Edge/Chrome.");
        }
        const stream = new Blob([entry.compressedSlice]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        const decompressed = await new Response(stream).arrayBuffer();
        rawBytes = new Uint8Array(decompressed);
      } else {
        throw new Error(`Método de compressão ZIP não suportado (${entry.compressionMethod}).`);
      }

      return decoder.decode(rawBytes);
    }

    return { entries, readEntryText };
  }

  function colLettersToIndex(letters) {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function excelSerialToIsoDate(serial) {
    if (!Number.isFinite(serial) || serial < 1 || serial > 90000) return null;
    // Excel epoch (handles 1900 leap year bug: serial 60 is fake 1900-02-29)
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000;
    const d = new Date(utcMs);
    if (isNaN(d.getTime())) return null;
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function isCustomDateFormatCode(code) {
    if (!code) return false;
    const cleaned = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "");
    return /[dy]/i.test(cleaned) && !/^[0#.,%E+\s]+$/.test(cleaned);
  }

  function parseStylesDateSet(stylesXml) {
    const dateStyleIndices = new Set();
    if (!stylesXml) return dateStyleIndices;

    const parser = new DOMParser();
    const doc = parser.parseFromString(stylesXml, "text/xml");

    const customDateFmtIds = new Set();
    const numFmts = Array.from(doc.getElementsByTagName("*")).filter((el) => el.localName === "numFmt");
    for (const nf of numFmts) {
      const id = parseInt(nf.getAttribute("numFmtId") || "", 10);
      const code = nf.getAttribute("formatCode") || "";
      if (!isNaN(id) && isCustomDateFormatCode(code)) {
        customDateFmtIds.add(id);
      }
    }

    const cellXfsEl = Array.from(doc.getElementsByTagName("*")).find((el) => el.localName === "cellXfs");
    if (cellXfsEl) {
      const xfs = Array.from(cellXfsEl.children).filter((el) => el.localName === "xf");
      xfs.forEach((xf, index) => {
        const numFmtId = parseInt(xf.getAttribute("numFmtId") || "0", 10);
        if (EXCEL_BUILT_IN_DATE_FMTS.has(numFmtId) || customDateFmtIds.has(numFmtId)) {
          dateStyleIndices.add(index);
        }
      });
    }

    return dateStyleIndices;
  }

  function parseSharedStrings(xmlText) {
    if (!xmlText) return [];
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const sis = Array.from(doc.getElementsByTagName("*")).filter((el) => el.localName === "si");
    return sis.map((si) => {
      const tNodes = Array.from(si.getElementsByTagName("*")).filter((el) => el.localName === "t");
      return tNodes.map((t) => t.textContent || "").join("");
    });
  }

  function parseWorksheetXml(xmlText, sharedStrings, dateStyleIndices) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const rowEls = Array.from(doc.getElementsByTagName("*")).filter((el) => el.localName === "row");

    const grid = [];
    let maxCol = 0;

    for (const rEl of rowEls) {
      const rowArr = [];
      let nextCol = 0;
      const cellEls = Array.from(rEl.children).filter((el) => el.localName === "c");

      for (const cEl of cellEls) {
        const ref = cEl.getAttribute("r");
        let colIdx = nextCol;
        if (ref) {
          const match = /^([A-Z]+)/i.exec(ref);
          if (match) {
            colIdx = colLettersToIndex(match[1].toUpperCase());
          }
        }
        nextCol = colIdx + 1;

        while (rowArr.length <= colIdx) rowArr.push("");

        const type = cEl.getAttribute("t") || "";
        const styleAttr = cEl.getAttribute("s");
        const styleIdx = styleAttr !== null ? parseInt(styleAttr, 10) : -1;

        let value = "";
        if (type === "inlineStr") {
          const tNodes = Array.from(cEl.getElementsByTagName("*")).filter((el) => el.localName === "t");
          value = tNodes.map((t) => t.textContent || "").join("");
        } else {
          const vEl = Array.from(cEl.children).find((el) => el.localName === "v");
          const raw = vEl ? (vEl.textContent || "") : "";
          if (type === "s") {
            const sIdx = parseInt(raw, 10);
            value = !isNaN(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
          } else if (type === "b") {
            value = raw === "1" ? "Sim" : "Não";
          } else if (type === "str" || type === "e") {
            value = raw;
          } else {
            // Numeric or date serial
            if (raw !== "" && dateStyleIndices.has(styleIdx)) {
              const num = Number(raw);
              const iso = excelSerialToIsoDate(num);
              value = iso || raw;
            } else {
              value = raw;
            }
          }
        }

        rowArr[colIdx] = String(value).trim();
        if (colIdx + 1 > maxCol) maxCol = colIdx + 1;
      }

      if (rowArr.some((v) => v !== "")) {
        grid.push(rowArr);
      }
    }

    // Normalize row lengths
    return grid.map((r) => {
      const padded = r.slice(0, maxCol);
      while (padded.length < maxCol) padded.push("");
      return padded;
    });
  }

  async function parseXlsxBuffer(arrayBuffer) {
    const { entries, readEntryText } = await unzipEntries(arrayBuffer);

    const workbookXml = await readEntryText("xl/workbook.xml");
    const relsXml = await readEntryText("xl/_rels/workbook.xml.rels");
    const sharedStringsXml = await readEntryText("xl/sharedStrings.xml");
    const stylesXml = await readEntryText("xl/styles.xml");

    const sharedStrings = parseSharedStrings(sharedStringsXml);
    const dateStyleIndices = parseStylesDateSet(stylesXml);

    const relMap = new Map();
    if (relsXml) {
      const parser = new DOMParser();
      const relDoc = parser.parseFromString(relsXml, "text/xml");
      const rels = Array.from(relDoc.getElementsByTagName("*")).filter((el) => el.localName === "Relationship");
      for (const rel of rels) {
        const id = rel.getAttribute("Id");
        let target = rel.getAttribute("Target") || "";
        target = target.replace(/^\/+/, "");
        if (!target.startsWith("xl/")) target = "xl/" + target;
        if (id) relMap.set(id, target);
      }
    }

    const sheets = [];
    if (workbookXml) {
      const parser = new DOMParser();
      const wbDoc = parser.parseFromString(workbookXml, "text/xml");
      const sheetEls = Array.from(wbDoc.getElementsByTagName("*")).filter((el) => el.localName === "sheet");

      for (let i = 0; i < sheetEls.length; i++) {
        const sEl = sheetEls[i];
        const name = sEl.getAttribute("name") || `Aba ${i + 1}`;
        const rId =
          sEl.getAttribute("r:id") ||
          sEl.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
        const target = (rId && relMap.get(rId)) || `xl/worksheets/sheet${i + 1}.xml`;
        const wsXml = await readEntryText(target);
        if (wsXml) {
          const rows = parseWorksheetXml(wsXml, sharedStrings, dateStyleIndices);
          if (rows.length > 0) {
            sheets.push({ name, rows });
          }
        }
      }
    }

    // Fallback if workbook.xml lookup missed sheets
    if (sheets.length === 0) {
      for (const path of entries.keys()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(path)) {
          const wsXml = await readEntryText(path);
          if (wsXml) {
            const rows = parseWorksheetXml(wsXml, sharedStrings, dateStyleIndices);
            if (rows.length > 0) sheets.push({ name: path.split("/").pop(), rows });
          }
        }
      }
    }

    if (sheets.length === 0) {
      throw new Error("Nenhuma planilha com dados foi encontrada dentro do arquivo .xlsx.");
    }

    return sheets;
  }

  async function parseSpreadsheetFile(file) {
    const name = file.name || "planilha";
    const ext = name.split(".").pop().toLowerCase();
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    // Check ZIP magic bytes (PK\x03\x04) regardless of extension
    const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

    if (ext === "xlsx" || isZip) {
      const sheets = await parseXlsxBuffer(buffer);
      return { fileName: name, sheets };
    }

    // Check legacy binary BIFF8 .xls magic bytes (D0 CF 11 E0)
    const isLegacyBinaryXls =
      bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    if (isLegacyBinaryXls) {
      throw new Error(
        "Este arquivo está no formato binário antigo (.xls). No Excel/SharePoint, salve ou exporte como '.xlsx' ou '.csv' para importar."
      );
    }

    const text = decodeBufferSmart(buffer);
    const structuredSheets = parseHtmlOrXmlSpreadsheet(text);
    if (structuredSheets) {
      return { fileName: name, sheets: structuredSheets };
    }

    const rows = parseDelimitedText(text);
    if (rows.length === 0) {
      throw new Error("O arquivo está vazio ou não foi possível identificar linhas.");
    }
    return { fileName: name, sheets: [{ name: "Dados Importados", rows }] };
  }

  function parsePastedTable(text) {
    const rows = parseDelimitedText(text);
    if (rows.length < 2) {
      throw new Error("Cole pelo menos a linha de cabeçalho e uma linha de funcionário.");
    }
    return { fileName: "Dados Colados", sheets: [{ name: "Texto Colado", rows }] };
  }

  global.SharePointParser = {
    parseSpreadsheetFile,
    parsePastedTable,
    decodeSharePointHexEntities,
    excelSerialToIsoDate
  };
})(window);
