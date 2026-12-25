const PL_STORAGE_KEY = "KR_IAPI_PL_BY_BL";
const PL_BL_LIST = ["M&PC", "PP&F", "M&M"];

let plByBL = {
  "M&PC": [],
  "PP&F": [],
  "M&M": []
};
let activePlBL = "M&PC";

function normalizePlRows(rows) {
  if (!Array.isArray(rows)) return [];
  const map = new Map();
  rows.forEach((r) => {
    if (!r || typeof r !== "object") return;
    const proj = String(
      r.proj ?? r.Proj ?? r["WBS No."] ?? r["WBS No"] ?? r.wbs ?? r.WBS ?? ""
    ).trim();
    if (!proj) return;
    const customer = String(
      r.customer ?? r["Customer Name"] ?? r.customerName ?? r["고객사"] ?? ""
    ).trim();
    const desc = String(
      r.desc ?? r["Proj Desc"] ?? r["Project Name"] ?? r.projDesc ?? r["프로젝트명"] ?? ""
    ).trim();
    map.set(proj, { proj, customer, desc });
  });
  return Array.from(map.values());
}

async function initProjectLists() {
  const savedMeta = typeof getMeta === "function" && db ? await getMeta("projectListsByBL") : null;
  let parsed = savedMeta;
  if (!parsed) {
    try {
      const raw = localStorage.getItem(PL_STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (_) {}
  }
  if (parsed && typeof parsed === "object") {
    PL_BL_LIST.forEach((bl) => {
      if (Array.isArray(parsed[bl])) {
        plByBL[bl] = normalizePlRows(parsed[bl]);
      }
    });
  }
  persistProjectLists();
}

function persistProjectLists() {
  try {
    localStorage.setItem(PL_STORAGE_KEY, JSON.stringify(plByBL));
  } catch (_) {}
  if (typeof setMeta === "function" && db) {
    setMeta("projectListsByBL", plByBL).catch(() => {});
  }
}

function getAllProjectRows(bl = null) {
  if (bl && Array.isArray(plByBL[bl]) && plByBL[bl].length > 0) {
    return plByBL[bl];
  }
  const merged = new Map();
  PL_BL_LIST.forEach((k) => {
    (plByBL[k] || []).forEach((item) => {
      if (item && item.proj && !merged.has(item.proj)) {
        merged.set(item.proj, item);
      }
    });
  });
  return Array.from(merged.values());
}

function findProjectByWbs(wbs, preferredBL = null) {
  const code = String(wbs || "").trim().toLowerCase();
  if (!code) return null;
  if (preferredBL && Array.isArray(plByBL[preferredBL])) {
    const found = plByBL[preferredBL].find((r) => String(r.proj || "").trim().toLowerCase() === code);
    if (found) return found;
  }
  for (const bl of PL_BL_LIST) {
    const found = (plByBL[bl] || []).find((r) => String(r.proj || "").trim().toLowerCase() === code);
    if (found) return found;
  }
  return null;
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuote = !inQuote;
    } else if (ch === "," && !inQuote) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

async function importProjectListFile(file, targetBL) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".json")) {
    const data = JSON.parse(await file.text());
    const rows = Array.isArray(data) ? data : (data[targetBL] || data.rows || []);
    return normalizePlRows(rows);
  }
  if (lower.endsWith(".csv")) {
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return [];
    const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
    const idxProj = headers.findIndex((h) => h.includes("proj") || h.includes("wbs"));
    const idxCust = headers.findIndex((h) => h.includes("customer"));
    const idxDesc = headers.findIndex((h) => h.includes("desc") || h.includes("project name"));
    const rows = lines.slice(1).map((line) => {
      const cols = parseCsvLine(line);
      return {
        proj: cols[idxProj >= 0 ? idxProj : 0] || "",
        customer: cols[idxCust >= 0 ? idxCust : 1] || "",
        desc: cols[idxDesc >= 0 ? idxDesc : 2] || ""
      };
    });
    return normalizePlRows(rows);
  }
  throw new Error(".csv 또는 .json 파일을 선택해 주세요.");
}

function openPlModal(bl) {
  activePlBL = PL_BL_LIST.includes(bl) ? bl : "M&PC";
  document.getElementById("plModalBanner").textContent = `PL for ${activePlBL} · Project List`;
  document.getElementById("plSearchInput").value = "";
  renderPlTable();
  document.getElementById("plModal").classList.add("open");
}

function renderPlTable() {
  const q = (document.getElementById("plSearchInput").value || "").trim().toLowerCase();
  const list = (plByBL[activePlBL] || []).filter((r) =>
    !q ||
    String(r.proj || "").toLowerCase().includes(q) ||
    String(r.customer || "").toLowerCase().includes(q) ||
    String(r.desc || "").toLowerCase().includes(q)
  );
  document.getElementById("plCountLabel").textContent = `총 ${list.length}건`;
  const tbody = document.getElementById("plTableBody");
  tbody.innerHTML = "";
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#64748b;padding:24px;">등록된 프로젝트가 없습니다. 파일 불러오기(.csv/.json)로 Import하세요.</td></tr>`;
    return;
  }
  list.forEach((r) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${escapeHtmlPl(r.proj)}</strong></td>
      <td>${escapeHtmlPl(r.customer || "-")}</td>
      <td>${escapeHtmlPl(r.desc)}</td>
      <td><button type="button" class="seg-btn pl-pick-btn">선택</button></td>
    `;
    tr.querySelector(".pl-pick-btn").addEventListener("click", () => {
      document.getElementById("plModal").classList.remove("open");
      if (typeof applyWbsSelectionToCellModal === "function") {
        applyWbsSelectionToCellModal(r.proj, activePlBL);
      }
    });
    tbody.appendChild(tr);
  });
}

function escapeHtmlPl(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

document.getElementById("plSearchInput").addEventListener("input", renderPlTable);
document.getElementById("closePlModal").onclick = () => document.getElementById("plModal").classList.remove("open");
document.getElementById("plUploadBtn").onclick = () => document.getElementById("plFileInput").click();
document.getElementById("plResetBtn").onclick = () => {
  if (!confirm(`PL for ${activePlBL} 목록을 비울까요?`)) return;
  plByBL[activePlBL] = [];
  persistProjectLists();
  renderPlTable();
  if (typeof populateWbsSelect === "function") populateWbsSelect();
};
document.getElementById("plFileInput").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const rows = await importProjectListFile(file, activePlBL);
    if (!rows.length) return alert("불러올 Proj 데이터가 없습니다.");
    plByBL[activePlBL] = rows;
    persistProjectLists();
    renderPlTable();
    if (typeof populateWbsSelect === "function") populateWbsSelect();
    alert(`PL for ${activePlBL}에 ${rows.length}건을 반영했습니다.`);
  } catch (err) {
    alert(err.message || String(err));
  } finally {
    e.target.value = "";
  }
});

document.getElementById("openPlMpcBtn").onclick = () => openPlModal("M&PC");
document.getElementById("openPlPpfBtn").onclick = () => openPlModal("PP&F");
document.getElementById("openPlMmBtn").onclick = () => openPlModal("M&M");
