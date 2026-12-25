let db = null;
let engineers = [];
let currentMonday = alignMonday(new Date());
let weekData = {};
let activeCell = null;
let activeCellBL = "M&PC";
let selectedCell = null;
let draggedEngName = null;
let copiedSchedule = null;
let selectedCompanions = new Set();
let jsonDirHandle = null;
let monthModalEng = null;
let monthModalYear = new Date().getFullYear();
let monthModalMonth = new Date().getMonth();
let activeHolidayYMD = null;
let filterRole = "ALL";
let filterBL = "ALL";
let filterTeam = "ALL";
let filterPerson = "ALL";
let zoomScale = Number(localStorage.getItem(ZOOM_KEY) || "1");
let modalTripActive = false;
let modalLeaveType = "";

let activeSettingsRowIdx = null;
let activeLmPickerEngIdx = null;
let editingEngIdx = null;

const copyBtn = document.getElementById("copyScheduleBtn");
const pasteBtn = document.getElementById("pasteScheduleBtn");
const clearIconBtn = document.getElementById("clearScheduleIconBtn");
const taskInputEl = document.getElementById("taskInput");
const leaveStatusBadge = document.getElementById("leaveStatusBadge");
const leaveStatusText = document.getElementById("leaveStatusText");
const clearLeaveBadgeBtn = document.getElementById("clearLeaveBadgeBtn");

const lmPickerMenu = document.getElementById("lmPickerMenu");
const lmPickerList = document.getElementById("lmPickerList");
const lmPickerTitle = document.getElementById("lmPickerTitle");
const clearLmPickerBtn = document.getElementById("clearLmPickerBtn");

function syncLeaveStatusBadge() {
  const val = String(modalLeaveType || "").trim();
  if (!leaveStatusBadge || !leaveStatusText) return;
  if (!val) {
    leaveStatusBadge.style.display = "none";
    leaveStatusText.textContent = "";
    return;
  }
  leaveStatusText.textContent = val;
  leaveStatusBadge.style.display = "inline-flex";
}

clearLeaveBadgeBtn.addEventListener("click", () => {
  const wasFullLeave = Boolean(modalLeaveType && !/\((?:AM|PM)\)/i.test(modalLeaveType));
  modalLeaveType = "";
  if (wasFullLeave && isLeaveTaskText(taskInputEl.value)) {
    taskInputEl.value = "";
    autoResizeTaskInput();
  }
  syncLeaveStatusBadge();
});

/* 업무 입력창 자동 높이 조절 */
function autoResizeTaskInput() {
  if (!taskInputEl) return;
  taskInputEl.style.height = "auto";
  const nextH = Math.max(62, taskInputEl.scrollHeight);
  taskInputEl.style.height = `${nextH}px`;
}
taskInputEl.addEventListener("input", autoResizeTaskInput);

/* 커스텀 심플 툴팁 초기화 */
const cellTooltipEl = (() => {
  const el = document.createElement("div");
  el.className = "cell-custom-tooltip";
  el.setAttribute("role", "tooltip");
  document.body.appendChild(el);
  return el;
})();

function isElementOverflowing(el) {
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}

function positionCellTooltip(clientX, clientY) {
  if (!cellTooltipEl.classList.contains("open")) return;
  const pad = 12;
  const rect = cellTooltipEl.getBoundingClientRect();
  let left = clientX + 12;
  let top = clientY + 14;
  if (left + rect.width > window.innerWidth - pad) left = Math.max(pad, clientX - rect.width - 12);
  if (top + rect.height > window.innerHeight - pad) top = Math.max(pad, clientY - rect.height - 14);
  cellTooltipEl.style.left = `${left}px`;
  cellTooltipEl.style.top = `${top}px`;
}

function showCellTooltip(targetEl, e) {
  const text = (targetEl.dataset.tooltip || "").trim();
  const alwaysShow = targetEl.dataset.tooltipAlways === "1";
  if (!text || (!alwaysShow && !isElementOverflowing(targetEl))) {
    hideCellTooltip();
    return;
  }
  const tone = targetEl.dataset.tooltipTone || "";
  cellTooltipEl.textContent = text;
  cellTooltipEl.className = `cell-custom-tooltip open${tone ? ` ${tone}` : ""}`;
  positionCellTooltip(e.clientX, e.clientY);
}

function hideCellTooltip() {
  cellTooltipEl.classList.remove("open");
  cellTooltipEl.className = "cell-custom-tooltip";
}

function bindCustomTooltip(el, text, toneClass = "", { alwaysShow = false } = {}) {
  const clean = String(text || "").trim();
  if (!clean) {
    delete el.dataset.tooltip;
    delete el.dataset.tooltipTone;
    delete el.dataset.tooltipAlways;
    return;
  }
  el.dataset.tooltip = clean;
  el.dataset.tooltipTone = toneClass;
  el.dataset.tooltipAlways = alwaysShow ? "1" : "0";
  if (el.dataset.tooltipBound) return;
  el.dataset.tooltipBound = "1";
  el.addEventListener("mouseenter", (e) => showCellTooltip(el, e));
  el.addEventListener("mousemove", (e) => showCellTooltip(el, e));
  el.addEventListener("mouseleave", hideCellTooltip);
}

window.addEventListener("scroll", hideCellTooltip, true);
document.addEventListener("mousedown", hideCellTooltip);

/* 같은 행(tr)의 셀들을 가장 높은 창 높이에 맞춰 동기화 */
function syncRowEqualHeights() {
  const rows = document.querySelectorAll("#tbodyRows tr");
  rows.forEach((tr) => {
    const cells = Array.from(tr.querySelectorAll(".day-cell"));
    if (!cells.length) return;
    cells.forEach((c) => {
      c.style.minHeight = "";
      c.style.height = "auto";
    });
    const maxH = Math.max(
      98,
      ...cells.map((c) => Math.max(c.scrollHeight, Math.ceil(c.getBoundingClientRect().height)))
    );
    cells.forEach((c) => {
      c.style.minHeight = `${maxH}px`;
      c.style.height = `${maxH}px`;
    });
  });
}

window.addEventListener("resize", () => requestAnimationFrame(syncRowEqualHeights));

function isLdmExcluded() {
  return false;
}

function normalizeEngineerRecord(e) {
  const lmNames = Array.isArray(e.lmNames)
    ? e.lmNames.filter(Boolean)
    : (e.lm ? [e.lm] : []);
  return {
    role: "Operation",
    isLm: false,
    ...e,
    lmNames
  };
}

function formatLocationWithVehicle(loc, vehicle) {
  const cleanLoc = String(loc || "").trim();
  const cleanVehicle = String(vehicle || "").trim();
  if (cleanLoc && cleanVehicle) return `${cleanLoc} (${cleanVehicle})`;
  if (cleanVehicle) return `(${cleanVehicle})`;
  return cleanLoc;
}

function extractLeaveType(entry) {
  if (!entry) return "";
  if (entry.leaveType) return String(entry.leaveType).trim();
  const candidates = [entry.workNote, entry.task].map((v) => String(v || "").trim()).filter(Boolean);
  for (const c of candidates) {
    const firstLine = c.split(/\r?\n/)[0].trim();
    if (LEAVE_OPTIONS.includes(firstLine)) return firstLine;
    const m = firstLine.match(/^(Annual Leave(?:\((?:AM|PM)\))?|Replacement Leave(?:\((?:AM|PM)\))?|Other Leave)/i);
    if (m) return m[1];
  }
  return "";
}

function formatHalfLeaveBadgeLabel(leaveType) {
  const t = String(leaveType || "").trim();
  if (/^annual leave\(am\)$/i.test(t)) return "AL(AM)";
  if (/^annual leave\(pm\)$/i.test(t)) return "AL(PM)";
  if (/^replacement leave\(am\)$/i.test(t)) return "RL(AM)";
  if (/^replacement leave\(pm\)$/i.test(t)) return "RL(PM)";
  return t;
}

function getHalfLeaveHalf(entry) {
  const lt = extractLeaveType(entry);
  if (/\(AM\)/i.test(lt)) return "AM";
  if (/\(PM\)/i.test(lt)) return "PM";
  return "";
}

function isHalfLeaveEntry(entry) {
  return Boolean(getHalfLeaveHalf(entry));
}

function stripLeavePrefixLines(text) {
  const lines = String(text || "").split(/\r?\n/);
  const filtered = lines.filter((line) => {
    const t = line.trim();
    if (!t) return false;
    return !LEAVE_OPTIONS.includes(t) && !/^(annual leave|replacement leave|other leave|leave|h-leave|r-leave|al|rl)(\((?:am|pm)\))?$/i.test(t);
  });
  return filtered.join("\n").trim();
}

function extractWorkNoteFromLegacy(entry) {
  if (!entry) return "";
  if (typeof entry.workNote === "string") return stripLeavePrefixLines(entry.workNote);
  const rawTask = (entry.task || "").trim();
  if (!rawTask) return "";
  if (isLeaveTaskText(rawTask)) return "";

  let cleaned = stripLeavePrefixLines(rawTask);
  const wbs = (entry.wbs || "").trim();
  const found = wbs && typeof findProjectByWbs === "function" ? findProjectByWbs(wbs, activeCellBL) : null;
  const prefixes = [
    wbs,
    found && found.customer ? found.customer : "",
    found && found.desc ? found.desc : ""
  ].filter(Boolean);

  prefixes.forEach((p) => {
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`(^|\\s*·\\s*)${escaped}(?=\\s*·\\s*|$)`, "g"), " · ");
  });
  cleaned = cleaned.replace(/^(?:\s*·\s*)+|(?:\s*·\s*)+$/g, "").trim();
  return cleaned;
}

function buildSchedulePayload({ wbs, projDesc, workNote, loc, vehicle, trip, leaveType }) {
  const cleanWbs = (wbs || "").trim();
  const cleanProj = (projDesc || "").trim();
  const cleanLeaveType = (leaveType || "").trim();
  const cleanNote = stripLeavePrefixLines(workNote);
  const cleanLoc = (loc || "").trim();
  const cleanVehicle = (vehicle || "").trim();
  const isHalf = /\((?:AM|PM)\)/i.test(cleanLeaveType);
  const isFullLeave = Boolean(cleanLeaveType && !isHalf);
  const isLeave = Boolean(cleanLeaveType || isLeaveTaskText(workNote));

  let task = "";
  if (isFullLeave) {
    task = cleanLeaveType;
  } else if (isHalf) {
    task = [cleanWbs, cleanProj, cleanNote].filter(Boolean).join("\n") || cleanLeaveType;
  } else {
    task = [cleanWbs, cleanProj, cleanNote].filter(Boolean).join("\n");
  }

  const isEmpty = !task && !cleanLoc && !cleanVehicle && !trip && !isLeave && !cleanWbs;
  if (isEmpty) return null;

  return {
    task,
    wbs: cleanWbs,
    projectName: cleanProj,
    workNote: cleanNote,
    leaveType: cleanLeaveType,
    loc: cleanLoc,
    vehicle: cleanVehicle,
    leave: isLeave,
    trip: Boolean(trip)
  };
}

function getTooltipToneClass({ isTrip, isLeave, cipType }) {
  if (isTrip) return "tone-trip";
  if (cipType === "of") return "tone-cip-of";
  if (cipType === "st") return "tone-cip-st";
  if (isLeave) return "tone-leave";
  return "";
}

function renderCellContent(cell, entry, { engName, ymd, isColHoliday, hol, isWeekend, cipType, isTrip, locDisplay }) {
  cell.innerHTML = "";

  const leaveType = extractLeaveType(entry);
  const half = getHalfLeaveHalf(entry);
  const isLeave = Boolean(leaveType || isLeaveEntry(entry));
  const tone = getTooltipToneClass({ isTrip, isLeave, cipType });

  const quickActions = document.createElement("div");
  quickActions.className = "cell-quick-actions";
  quickActions.addEventListener("click", (e) => e.stopPropagation());

  const cCopyBtn = document.createElement("button");
  cCopyBtn.type = "button";
  cCopyBtn.className = "cell-action-btn copy-btn";
  cCopyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;
  cCopyBtn.addEventListener("click", () => {
    copiedSchedule = {
      task: (entry.task || "").trim(),
      loc: (entry.loc || "").trim(),
      vehicle: (entry.vehicle || "").trim(),
      trip: Boolean(entry.trip),
      wbs: entry.wbs || "",
      projectName: entry.projectName || "",
      workNote: extractWorkNoteFromLegacy(entry),
      leaveType
    };
    syncClipboardButtons();
    flashBtn(cCopyBtn);
  });

  const cPasteBtn = document.createElement("button");
  cPasteBtn.type = "button";
  cPasteBtn.className = "cell-action-btn paste-btn";
  cPasteBtn.disabled = !copiedSchedule;
  cPasteBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1"></rect></svg>`;
  cPasteBtn.addEventListener("click", async () => {
    if (!copiedSchedule) return;
    const payload = buildSchedulePayload({
      wbs: copiedSchedule.wbs || "",
      projDesc: copiedSchedule.projectName || "",
      workNote: copiedSchedule.workNote ?? copiedSchedule.task ?? "",
      loc: copiedSchedule.loc || "",
      vehicle: copiedSchedule.vehicle || "",
      trip: Boolean(copiedSchedule.trip),
      leaveType: copiedSchedule.leaveType || ""
    });
    await applyScheduleToTargets([engName], [ymd], payload);
    await syncPersonJsonSilently([engName]);
    await loadAndRender();
  });

  const cDelBtn = document.createElement("button");
  cDelBtn.type = "button";
  cDelBtn.className = "cell-action-btn danger";
  cDelBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>`;
  cDelBtn.addEventListener("click", async () => {
    await applyScheduleToTargets([engName], [ymd], null);
    await syncPersonJsonSilently([engName]);
    await loadAndRender();
  });

  quickActions.append(cCopyBtn, cPasteBtn, cDelBtn);
  cell.appendChild(quickActions);

  const taskDiv = document.createElement("div");
  taskDiv.className = "day-task";

  const wbs = (entry.wbs || "").trim();
  const matchedProj = wbs && typeof findProjectByWbs === "function" ? findProjectByWbs(wbs, activeCellBL) : null;
  const proj = ((entry.projectName || "").trim()) || (matchedProj ? (matchedProj.desc || "").trim() : "");
  const note = extractWorkNoteFromLegacy(entry);
  const fullLeaveLabel = (leaveType || entry.task || "Leave").trim();

  if (isLeave && !half) {
    const span = document.createElement("span");
    span.className = "day-task-plain";
    span.textContent = fullLeaveLabel;
    taskDiv.appendChild(span);
    cell.appendChild(taskDiv);
  } else {
    const hasProjectHeader = Boolean(wbs || proj);
    if (hasProjectHeader || note || (isLeave && half)) {
      const headerRow = document.createElement("div");
      headerRow.className = "day-task-header-row";

      const wbsEl = document.createElement("div");
      wbsEl.className = "day-task-wbs";
      wbsEl.textContent = wbs || "";
      if (wbs) bindCustomTooltip(wbsEl, wbs, tone);
      headerRow.appendChild(wbsEl);

      if (isLeave && half) {
        const badge = document.createElement("span");
        badge.className = "half-leave-badge";
        badge.textContent = formatHalfLeaveBadgeLabel(leaveType);
        bindCustomTooltip(badge, leaveType, "tone-leave", { alwaysShow: true });
        headerRow.appendChild(badge);
      }

      taskDiv.appendChild(headerRow);

      const projEl = document.createElement("div");
      projEl.className = "day-task-proj";
      projEl.textContent = proj || "";
      if (proj) bindCustomTooltip(projEl, proj, tone);
      taskDiv.appendChild(projEl);

      if (note) {
        const noteEl = document.createElement("div");
        noteEl.className = `day-task-note${!hasProjectHeader && isTrip ? " is-bottom-note" : ""}`;
        noteEl.textContent = note;
        bindCustomTooltip(noteEl, note, tone);
        taskDiv.appendChild(noteEl);
      }
    } else if (entry.task) {
      const span = document.createElement("span");
      span.className = "day-task-plain";
      span.textContent = entry.task;
      taskDiv.appendChild(span);
    } else if (!entry.loc && !entry.vehicle && !isTrip && !cipType) {
      const lbl = isColHoliday || hol || (isWeekend ? "Holiday" : "");
      if (lbl) {
        taskDiv.textContent = lbl;
        taskDiv.classList.add("is-empty-label");
      }
    }
    cell.appendChild(taskDiv);
  }

  const locDiv = document.createElement("div");
  locDiv.className = "day-loc";
  locDiv.textContent = locDisplay;
  if (locDisplay) bindCustomTooltip(locDiv, locDisplay, tone);
  cell.appendChild(locDiv);
}

function syncClipboardButtons() {
  const hasClip = Boolean(copiedSchedule);
  pasteBtn.disabled = !hasClip;
  document.querySelectorAll(".cell-action-btn.paste-btn").forEach((btn) => {
    btn.disabled = !hasClip;
  });
}

function syncTripQuickBtn() {
  const btn = document.getElementById("tripQuickBtn");
  if (btn) btn.classList.toggle("active-trip", modalTripActive);
}

function applyZoomScale(nextScale) {
  zoomScale = Math.max(0.75, Math.min(1.35, Number(nextScale.toFixed(2))));
  localStorage.setItem(ZOOM_KEY, String(zoomScale));
  const wrap = document.getElementById("pageWrap");
  wrap.style.zoom = String(zoomScale);
  document.querySelectorAll(".modal").forEach((m) => {
    m.style.zoom = String(zoomScale);
  });
  document.getElementById("zoomLabel").textContent = `${Math.round(zoomScale * 100)}%`;
  requestAnimationFrame(syncRowEqualHeights);
}

document.getElementById("zoomOutBtn").onclick = () => applyZoomScale(zoomScale - 0.05);
document.getElementById("zoomInBtn").onclick = () => applyZoomScale(zoomScale + 0.05);
document.getElementById("zoomLabel").onclick = () => applyZoomScale(1);
document.getElementById("refreshBtn").onclick = async () => { await loadAndRender(); };

document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === "=" || e.key === "+") { e.preventDefault(); applyZoomScale(zoomScale + 0.05); }
  else if (e.key === "-") { e.preventDefault(); applyZoomScale(zoomScale - 0.05); }
  else if (e.key === "0") { e.preventDefault(); applyZoomScale(1); }
});

const initToday = toYMD(new Date());
let modalDates = { single: initToday, start: initToday, end: initToday, moveStart: initToday, moveEnd: initToday };
let csvDates = { start: toYMD(alignMonday(new Date())), end: toYMD(addDays(alignMonday(new Date()), 6)) };

function syncModalDateTexts() {
  document.getElementById("singleDateText").textContent = modalDates.single;
  document.getElementById("startDateText").textContent = modalDates.start;
  document.getElementById("endDateText").textContent = modalDates.end;
  document.getElementById("moveStartText").textContent = modalDates.moveStart;
  document.getElementById("moveEndText").textContent = modalDates.moveEnd;
  document.getElementById("csvStartText").textContent = csvDates.start;
  document.getElementById("csvEndText").textContent = csvDates.end;
}

function getFilteredEngineers() {
  return engineers.filter((e) =>
    (filterRole === "ALL" || (e.role || "Operation") === filterRole) &&
    (filterBL === "ALL" || e.bl === filterBL) &&
    (filterTeam === "ALL" || e.team === filterTeam) &&
    (filterPerson === "ALL" || e.name === filterPerson)
  );
}

function syncPersonSelect() {
  const sel = document.getElementById("personSelect");
  const candidates = engineers.filter((e) =>
    (filterRole === "ALL" || (e.role || "Operation") === filterRole) &&
    (filterBL === "ALL" || e.bl === filterBL) &&
    (filterTeam === "ALL" || e.team === filterTeam)
  );
  if (filterPerson !== "ALL" && !candidates.some((e) => e.name === filterPerson)) filterPerson = "ALL";
  sel.innerHTML = `<option value="ALL">전체 인원 (${candidates.length}명)</option>`;
  candidates.forEach((e) => {
    const o = document.createElement("option");
    o.value = e.name;
    o.textContent = `${e.name} (${e.role || "Operation"} · ${e.bl} · ${e.team})`;
    if (e.name === filterPerson) o.selected = true;
    sel.appendChild(o);
  });
}

function isLeaveTaskText(task) {
  const t = (task || "").trim();
  return Boolean(t) && (LEAVE_OPTIONS.includes(t) || /^(annual leave|replacement leave|other leave|leave|h-leave|r-leave|al|rl)(\((?:am|pm)\))?$/i.test(t));
}
function isLeaveEntry(entry) { return Boolean(entry && (entry.leaveType || entry.leave || isLeaveTaskText(entry.workNote || entry.task))); }
function isTripEntry(entry) { return Boolean(entry && entry.trip); }
function getCipType(entry) {
  const s = `${entry && entry.loc ? entry.loc : ""} ${entry && entry.task ? entry.task : ""}`.toLowerCase();
  if (s.includes("cip st") || s.includes("cip staging")) return "st";
  if (s.includes("cip of") || s.includes("cip office")) return "of";
  return "";
}
function hasEntryContent(entry) { return Boolean(entry && ((entry.task || "").trim() || (entry.wbs || "").trim() || (entry.loc || "").trim() || (entry.vehicle || "").trim() || (entry.leaveType || "").trim() || entry.trip)); }
function getCustomHolidayLabel(ymd) { return (weekData._holidays && weekData._holidays[ymd]) || ""; }

const hpBackdrop = document.getElementById("holidayPopoverBackdrop");
const hpBox = document.getElementById("holidayPopover");
const hpInput = document.getElementById("holidayPopoverInput");

function closeHolidayPopover() {
  activeHolidayYMD = null;
  hpBackdrop.classList.remove("open");
  hpBox.classList.remove("open");
}

function openHolidayPopover(ymd, anchorEl) {
  activeHolidayYMD = ymd;
  hpInput.value = getCustomHolidayLabel(ymd) || "Holiday";
  const rect = anchorEl.getBoundingClientRect();
  hpBox.style.left = `${Math.min(window.innerWidth - 492, Math.max(12, rect.right - 480))}px`;
  hpBox.style.top = `${Math.min(window.innerHeight - 80, rect.bottom + 8)}px`;
  hpBackdrop.classList.add("open");
  hpBox.classList.add("open");
  requestAnimationFrame(() => { hpInput.focus(); hpInput.select(); });
}

async function submitHolidayPopover() {
  if (!activeHolidayYMD) return;
  const ymd = activeHolidayYMD;
  const label = hpInput.value.trim();
  if (!weekData._holidays) weekData._holidays = {};
  if (!label) delete weekData._holidays[ymd];
  else weekData._holidays[ymd] = label;
  closeHolidayPopover();
  await saveWeekToDB(toYMD(currentMonday), weekData);
  await syncPersonJsonSilently(engineers.map((e) => e.name));
  await loadAndRender();
}

async function clearHolidayPopover() {
  if (!activeHolidayYMD) return;
  const ymd = activeHolidayYMD;
  if (weekData._holidays) delete weekData._holidays[ymd];
  closeHolidayPopover();
  await saveWeekToDB(toYMD(currentMonday), weekData);
  await syncPersonJsonSilently(engineers.map((e) => e.name));
  await loadAndRender();
}

document.getElementById("holidayPopoverOk").addEventListener("click", submitHolidayPopover);
document.getElementById("holidayPopoverCancel").addEventListener("click", closeHolidayPopover);
document.getElementById("holidayPopoverClear").addEventListener("click", clearHolidayPopover);
hpBackdrop.addEventListener("click", closeHolidayPopover);
hpInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); submitHolidayPopover(); }
  else if (e.key === "Escape") closeHolidayPopover();
});

function clearDragIndicators() {
  document.querySelectorAll("#tbodyRows tr").forEach((r) => r.classList.remove("drag-over-top", "drag-over-bottom", "dragging-row"));
}

async function reorderEngineers(sourceName, targetName, placeAfter) {
  if (!sourceName || !targetName || sourceName === targetName) return;
  const fromIdx = engineers.findIndex((e) => e.name === sourceName);
  if (fromIdx === -1) return;
  const [moved] = engineers.splice(fromIdx, 1);
  let toIdx = engineers.findIndex((e) => e.name === targetName);
  if (toIdx === -1) engineers.push(moved);
  else {
    if (placeAfter) toIdx += 1;
    engineers.splice(toIdx, 0, moved);
  }
  await setMeta("engineers", engineers);
  await loadAndRender();
}

async function loadAndRender() {
  hideCellTooltip();
  currentMonday = alignMonday(currentMonday);
  const weekKey = toYMD(currentMonday);
  const todayYMD = toYMD(new Date());
  weekData = (await loadWeekFromDB(weekKey)) || {};
  syncPersonSelect();

  const days = Array.from({ length: 7 }, (_, i) => addDays(currentMonday, i));
  const dayEn = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
  const isoW = String(getISOWeek(currentMonday)).padStart(2, "0");

  document.getElementById("navDateText").textContent = `${currentMonday.getFullYear()}년 ${currentMonday.getMonth() + 1}월 ${currentMonday.getDate()}일 (월)`;
  document.getElementById("weekChipLabel").textContent = `${currentMonday.getFullYear()}년 ${currentMonday.getMonth() + 1}월 ${getWeekOfMonth(currentMonday)}주차 (W${isoW})`;
  document.getElementById("weekRangeLabel").textContent = `(${days[0].getMonth() + 1}/${days[0].getDate()} ~ ${days[6].getMonth() + 1}/${days[6].getDate()})`;

  const theadRow = document.getElementById("theadRow");
  theadRow.innerHTML = `<th class="col-name">Name</th>`;
  days.forEach((d, idx) => {
    const ymd = toYMD(d);
    const hol = HOLIDAYS_2027[ymd];
    const colHolLabel = getCustomHolidayLabel(ymd);
    const colHol = Boolean(colHolLabel);
    const displayHol = colHolLabel || hol || "";
    const isToday = ymd === todayYMD;
    const th = document.createElement("th");
    if (idx === 5) th.classList.add("is-sat");
    if (idx === 6) th.classList.add("is-sun");
    if (hol) th.classList.add("is-hol");
    if (colHol) th.classList.add("is-col-holiday");
    if (isToday) th.classList.add("is-today");
    const wrap = document.createElement("div");
    wrap.className = "th-day-wrap";
    wrap.innerHTML = `<div class="th-day-top"><span>${d.getMonth() + 1}/${d.getDate()}(${dayEn[idx]})</span>${isToday ? '<span class="today-dot">오늘</span>' : ""}</div>${displayHol ? `<span class="th-hol-tag">${displayHol}</span>` : ""}`;
    const holBtn = document.createElement("button");
    holBtn.type = "button";
    holBtn.className = `holiday-toggle-btn${colHol ? " active" : ""}`;
    holBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`;
    holBtn.addEventListener("click", (e) => { e.stopPropagation(); openHolidayPopover(ymd, holBtn); });
    wrap.appendChild(holBtn);
    th.appendChild(wrap);
    theadRow.appendChild(th);
  });

  const tbody = document.getElementById("tbodyRows");
  tbody.innerHTML = "";
  const visible = getFilteredEngineers();
  if (!visible.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-row-cell">선택한 조건에 해당하는 인원이 없습니다.</td></tr>`;
  } else {
    visible.forEach((eng) => {
      const tr = document.createElement("tr");
      tr.dataset.engName = eng.name;
      const nameTd = document.createElement("td");
      nameTd.className = `name-cell ${blClass(eng.bl)}${filterPerson === eng.name ? " is-selected" : ""}`;

      const leftStack = document.createElement("div");
      leftStack.className = "name-left-stack";
      const calBtn = document.createElement("button");
      calBtn.type = "button";
      calBtn.className = "name-cal-btn";
      calBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`;
      calBtn.addEventListener("click", (e) => { e.stopPropagation(); openMonthModal(eng.name, currentMonday.getFullYear(), currentMonday.getMonth()); });

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "name-save-btn";
      saveBtn.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>`;
      saveBtn.addEventListener("click", async (e) => { e.stopPropagation(); await saveSinglePersonJson(eng.name, saveBtn); });
      leftStack.append(calBtn, saveBtn);

      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.draggable = true;
      handle.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"></line><line x1="4" y1="12" x2="20" y2="12"></line><line x1="4" y1="17" x2="20" y2="17"></line></svg>`;
      handle.addEventListener("click", (e) => e.stopPropagation());
      handle.addEventListener("dragstart", (e) => { draggedEngName = eng.name; tr.classList.add("dragging-row"); e.dataTransfer.setData("text/plain", eng.name); });
      handle.addEventListener("dragend", () => { draggedEngName = null; clearDragIndicators(); });
      tr.addEventListener("dragover", (e) => {
        if (!draggedEngName || draggedEngName === eng.name) return;
        e.preventDefault();
        const r = tr.getBoundingClientRect();
        clearDragIndicators();
        tr.classList.add(e.clientY > r.top + r.height / 2 ? "drag-over-bottom" : "drag-over-top");
      });
      tr.addEventListener("drop", async (e) => {
        e.preventDefault();
        const src = draggedEngName || e.dataTransfer.getData("text/plain");
        const r = tr.getBoundingClientRect();
        clearDragIndicators();
        await reorderEngineers(src, eng.name, e.clientY > r.top + r.height / 2);
      });

      const mainDiv = document.createElement("div");
      mainDiv.className = "name-main";
      mainDiv.textContent = eng.name;
      nameTd.append(leftStack, handle, mainDiv);
      nameTd.addEventListener("click", () => { filterPerson = filterPerson === eng.name ? "ALL" : eng.name; loadAndRender(); });
      tr.appendChild(nameTd);

      days.forEach((d, idx) => {
        const ymd = toYMD(d);
        const isWeekend = idx >= 5;
        const hol = HOLIDAYS_2027[ymd];
        const colHolLabel = getCustomHolidayLabel(ymd);
        const colHol = Boolean(colHolLabel);
        const entry = (weekData[eng.name] && weekData[eng.name][ymd]) || { task: "", loc: "", vehicle: "", leave: false, leaveType: "", trip: false, wbs: "", projectName: "", workNote: "" };
        const isLeave = isLeaveEntry(entry);
        const isHalf = isHalfLeaveEntry(entry);
        const isTrip = isTripEntry(entry);
        const cipType = getCipType(entry);
        const hasEntry = hasEntryContent(entry);
        const isCellSelected = Boolean(selectedCell && selectedCell.name === eng.name && selectedCell.ymd === ymd);
        const locDisplay = formatLocationWithVehicle(entry.loc, entry.vehicle);
        const td = document.createElement("td");
        const cell = document.createElement("div");
        cell.className = `day-cell${colHol ? " is-col-holiday" : ""}${hasEntry ? " has-entry" : ""}${isLeave && !isHalf ? " is-leave" : ""}${hol ? " is-holiday" : ""}${isWeekend ? " is-weekend" : ""}${cipType === "of" ? " is-cip-of" : ""}${cipType === "st" ? " is-cip-st" : ""}${isTrip ? " is-trip" : ""}${locDisplay ? " has-loc" : ""}${isCellSelected ? " is-cell-selected" : ""}`;

        renderCellContent(cell, entry, {
          engName: eng.name,
          ymd,
          isColHoliday: colHolLabel,
          hol,
          isWeekend,
          cipType,
          isTrip,
          locDisplay
        });

        cell.addEventListener("click", () => {
          selectedCell = { name: eng.name, ymd };
          openCellModal(eng.name, ymd, entry);
        });
        td.appendChild(cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }
  syncClipboardButtons();
  requestAnimationFrame(() => syncRowEqualHeights());
}

async function openMonthModal(engName, year, monthIndex) {
  monthModalEng = engName;
  monthModalYear = year;
  monthModalMonth = monthIndex;
  await renderMonthModal();
  document.getElementById("monthModal").classList.add("open");
}

async function renderMonthModal() {
  document.getElementById("monthModalBanner").textContent = `${formatSpacedName(monthModalEng)} · 월간 일정`;
  document.getElementById("monthModalTitle").textContent = `${monthModalYear}년 ${monthModalMonth + 1}월`;
  const firstOfMonth = new Date(monthModalYear, monthModalMonth, 1);
  const lastOfMonth = new Date(monthModalYear, monthModalMonth + 1, 0);
  const gridStart = alignMonday(firstOfMonth);
  const gridEnd = addDays(alignMonday(lastOfMonth), 6);
  const weekMap = new Map();
  for (let cur = new Date(gridStart); cur <= gridEnd; cur = addDays(cur, 7)) {
    const wk = toYMD(alignMonday(cur));
    if (!weekMap.has(wk)) weekMap.set(wk, (await loadWeekFromDB(wk)) || {});
  }
  const grid = document.getElementById("monthGrid");
  grid.innerHTML = "";
  for (let dayCur = new Date(gridStart); dayCur <= gridEnd; dayCur = addDays(dayCur, 1)) {
    const ymd = toYMD(dayCur);
    const wkData = weekMap.get(toYMD(alignMonday(dayCur))) || {};
    const entry = (wkData[monthModalEng] && wkData[monthModalEng][ymd]) || { task: "", loc: "", vehicle: "", leave: false, trip: false };
    const cipType = getCipType(entry);
    const card = document.createElement("div");
    card.className = `month-day-card${dayCur.getMonth() !== monthModalMonth ? " outside" : ""}${wkData._holidays && wkData._holidays[ymd] ? " is-col-holiday" : ""}${hasEntryContent(entry) ? " has-entry" : ""}${isLeaveEntry(entry) ? " is-leave" : ""}${cipType === "of" ? " is-cip-of" : ""}${cipType === "st" ? " is-cip-st" : ""}${isTripEntry(entry) ? " is-trip" : ""}`;
    const holLabel = (wkData._holidays && wkData._holidays[ymd]) || HOLIDAYS_2027[ymd] || "";
    const numDiv = document.createElement("div");
    numDiv.className = "month-day-num";
    numDiv.innerHTML = `<span>${dayCur.getDate()}</span>${holLabel ? `<span style="font-size:12px;color:#dc2626;">${holLabel}</span>` : ""}`;
    const taskDiv = document.createElement("div");
    taskDiv.className = "month-day-task";
    taskDiv.textContent = entry.task || "";
    card.append(numDiv, taskDiv);
    const locText = formatLocationWithVehicle(entry.loc, entry.vehicle);
    if (locText) {
      const locDiv = document.createElement("div");
      locDiv.className = "month-day-loc";
      locDiv.textContent = locText;
      card.appendChild(locDiv);
    }
    const captured = new Date(dayCur);
    card.addEventListener("click", () => {
      document.getElementById("monthModal").classList.remove("open");
      currentMonday = alignMonday(captured);
      selectedCell = { name: monthModalEng, ymd };
      openCellModal(monthModalEng, ymd, entry);
    });
    grid.appendChild(card);
  }
}

document.getElementById("prevMonthBtn").onclick = async () => {
  const d = new Date(monthModalYear, monthModalMonth - 1, 1);
  monthModalYear = d.getFullYear();
  monthModalMonth = d.getMonth();
  await renderMonthModal();
};
document.getElementById("nextMonthBtn").onclick = async () => {
  const d = new Date(monthModalYear, monthModalMonth + 1, 1);
  monthModalYear = d.getFullYear();
  monthModalMonth = d.getMonth();
  await renderMonthModal();
};
document.getElementById("closeMonthModal").onclick = () => document.getElementById("monthModal").classList.remove("open");

function bindBackdropClose(backdropId, onClose) {
  const backdrop = document.getElementById(backdropId);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) onClose(); });
}
bindBackdropClose("monthModal", () => document.getElementById("monthModal").classList.remove("open"));
bindBackdropClose("cellModal", () => { closeLeavePopover(); closeCompDropdown(); closeCalendarPopover(); document.getElementById("cellModal").classList.remove("open"); });
bindBackdropClose("csvModal", () => { closeCalendarPopover(); document.getElementById("csvModal").classList.remove("open"); });
bindBackdropClose("plModal", () => document.getElementById("plModal").classList.remove("open"));
bindBackdropClose("settingsModal", () => { closeLmPicker(); editingEngIdx = null; document.getElementById("settingsModal").classList.remove("open"); });

document.querySelectorAll("#roleFilterGroup .seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#roleFilterGroup .seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  filterRole = btn.dataset.role;
  loadAndRender();
}));
document.querySelectorAll("#blFilterGroup .seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#blFilterGroup .seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  filterBL = btn.dataset.bl;
  loadAndRender();
}));
document.querySelectorAll("#teamFilterGroup .seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#teamFilterGroup .seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  filterTeam = btn.dataset.team;
  loadAndRender();
}));
document.getElementById("personSelect").addEventListener("change", (e) => { filterPerson = e.target.value; loadAndRender(); });

function populateWbsSelect(selectedWbs = "") {
  const sel = document.getElementById("wbsSelect");
  if (!sel) return;
  const filterEl = document.getElementById("wbsFilterInput");
  const q = (filterEl ? filterEl.value : "").trim().toLowerCase();
  const rows = typeof getAllProjectRows === "function" ? getAllProjectRows(activeCellBL) : [];
  const filtered = rows.filter((r) => {
    if (!q) return true;
    const proj = String(r.proj || "").toLowerCase();
    const cust = String(r.customer || "").toLowerCase();
    const desc = String(r.desc || "").toLowerCase();
    return proj.includes(q) || cust.includes(q) || desc.includes(q);
  });

  const totalCount = rows.length;
  sel.innerHTML = totalCount === 0
    ? `<option value="">-- 등록된 프로젝트 없음 (상단 PL에서 Import) --</option>`
    : `<option value="">-- WBS No. 선택 (${filtered.length}/${totalCount}건) --</option>`;

  filtered.forEach((r) => {
    const opt = document.createElement("option");
    opt.value = r.proj;
    opt.textContent = `${r.proj} — ${r.desc || r.customer || ""}`;
    if (r.proj === selectedWbs) opt.selected = true;
    sel.appendChild(opt);
  });
}

function applyWbsSelectionToCellModal(wbs, preferredBL = null) {
  const sel = document.getElementById("wbsSelect");
  const found = typeof findProjectByWbs === "function" ? findProjectByWbs(wbs, preferredBL || activeCellBL) : null;
  if (found) {
    populateWbsSelect(found.proj);
    sel.value = found.proj;
    document.getElementById("customerNameDisplay").value = found.customer || "-";
    document.getElementById("projectNameDisplay").value = found.desc || "";
  } else {
    sel.value = "";
    document.getElementById("customerNameDisplay").value = "";
    document.getElementById("projectNameDisplay").value = "";
  }
}

document.getElementById("wbsFilterInput").addEventListener("input", () => {
  const currentVal = document.getElementById("wbsSelect").value;
  populateWbsSelect(currentVal);
});
document.getElementById("wbsSelect").addEventListener("change", (e) => {
  applyWbsSelectionToCellModal(e.target.value, activeCellBL);
});

function closeLmPicker() {
  activeLmPickerEngIdx = null;
  lmPickerMenu.classList.remove("open");
  document.querySelectorAll(".lm-select-btn.open").forEach((b) => b.classList.remove("open"));
}

function openLmPicker(engIdx, anchorBtn) {
  const targetEng = engineers[engIdx];
  if (!targetEng || isLdmExcluded(targetEng.name)) return;
  const alreadyOpen = activeLmPickerEngIdx === engIdx && lmPickerMenu.classList.contains("open");
  closeLmPicker();
  if (alreadyOpen) return;

  activeLmPickerEngIdx = engIdx;
  activeSettingsRowIdx = engIdx;
  anchorBtn.classList.add("open");
  lmPickerTitle.textContent = `${targetEng.name} · LM 선택`;

  const checkedLms = engineers.filter((e) => e.isLm && e.name !== targetEng.name);
  const candidates = checkedLms.length
    ? checkedLms
    : engineers.filter((e) => e.name !== targetEng.name && !isLdmExcluded(e.name));
  const currentSelected = new Set(targetEng.lmNames || []);
  lmPickerList.innerHTML = "";

  if (!candidates.length) {
    lmPickerList.innerHTML = `<div class="lm-picker-empty">선택 가능한 LM 인원이 없습니다.</div>`;
  } else {
    candidates.forEach((cand) => {
      const row = document.createElement("label");
      row.className = "lm-picker-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = currentSelected.has(cand.name);
      cb.addEventListener("change", async () => {
        const nextSet = new Set(engineers[engIdx].lmNames || []);
        if (cb.checked) nextSet.add(cand.name);
        else nextSet.delete(cand.name);
        engineers[engIdx].lmNames = Array.from(nextSet);
        await setMeta("engineers", engineers);
        await syncPersonJsonSilently([engineers[engIdx].name]);
        renderEngList();
      });
      const span = document.createElement("span");
      span.textContent = `${cand.name} (${cand.bl} · ${cand.team})`;
      row.append(cb, span);
      lmPickerList.appendChild(row);
    });
  }

  const rect = anchorBtn.getBoundingClientRect();
  const menuWidth = Math.max(240, rect.width);
  lmPickerMenu.style.width = `${menuWidth}px`;
  lmPickerMenu.style.left = `${Math.min(window.innerWidth - menuWidth - 12, Math.max(12, rect.left))}px`;
  lmPickerMenu.style.top = `${Math.min(window.innerHeight - 300, rect.bottom + 6)}px`;
  lmPickerMenu.classList.add("open");
}

clearLmPickerBtn.addEventListener("click", async () => {
  if (activeLmPickerEngIdx === null || !engineers[activeLmPickerEngIdx]) return;
  engineers[activeLmPickerEngIdx].lmNames = [];
  await setMeta("engineers", engineers);
  await syncPersonJsonSilently([engineers[activeLmPickerEngIdx].name]);
  renderEngList();
  closeLmPicker();
});

document.addEventListener("click", (e) => {
  if (lmPickerMenu.classList.contains("open") && !lmPickerMenu.contains(e.target) && !e.target.closest(".lm-select-btn")) {
    closeLmPicker();
  }
});

function applyAutoEngColumnWidths(box, rows) {
  if (!box) return;
  const measureCanvas = applyAutoEngColumnWidths._canvas || (applyAutoEngColumnWidths._canvas = document.createElement("canvas"));
  const ctx = measureCanvas.getContext("2d");
  ctx.font = '600 15px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

  const textWidth = (s, extra = 0) => ctx.measureText(String(s || "")).width + extra;
  let maxName = 140;
  let maxRole = 112;
  let maxBl = 96;
  let maxTeam = 100;
  let maxLm = 160;

  rows.forEach(({ eng }) => {
    const nameW = textWidth(eng.name, 96);
    if (nameW > maxName) maxName = nameW;

    const roleW = textWidth(eng.role || "Operation", 46);
    if (roleW > maxRole) maxRole = roleW;

    const blW = textWidth(eng.bl || "M&PC", 46);
    if (blW > maxBl) maxBl = blW;

    const teamW = textWidth(eng.team || "Drive", 46);
    if (teamW > maxTeam) maxTeam = teamW;

    const lmLabel = !eng.isLm ? "-" : ((eng.lmNames && eng.lmNames.length) ? eng.lmNames.join(", ") : "LM 선택");
    const lmW = textWidth(lmLabel, 48);
    if (lmW > maxLm) maxLm = lmW;
  });

  box.style.setProperty("--col-name", `${Math.ceil(maxName)}px`);
  box.style.setProperty("--col-role", `${Math.ceil(maxRole)}px`);
  box.style.setProperty("--col-bl", `${Math.ceil(maxBl)}px`);
  box.style.setProperty("--col-team", `${Math.ceil(maxTeam)}px`);
  box.style.setProperty("--col-lm", `${Math.ceil(Math.min(maxLm, 420))}px`);
}

function renderEngList() {
  const box = document.getElementById("engList");
  const selRole = document.getElementById("newEngRole").value;
  const selBL = document.getElementById("newEngBL").value;
  const selTeam = document.getElementById("newEngTeam").value;
  box.innerHTML = "";

  const filtered = engineers
    .map((eng, idx) => ({ eng: normalizeEngineerRecord(eng), idx }))
    .filter(({ eng }) =>
      (selRole === "ALL" || eng.role === selRole) &&
      (selBL === "ALL" || eng.bl === selBL) &&
      (selTeam === "ALL" || eng.team === selTeam)
    );

  applyAutoEngColumnWidths(box, filtered);

  if (!filtered.length) {
    box.innerHTML = `<div style="padding:14px;text-align:center;color:#64748b;font-size:15px;">해당 조건에 맞는 인원이 없습니다.</div>`;
    return;
  }

  filtered.forEach(({ eng, idx }) => {
    const isExcluded = isLdmExcluded(eng.name);
    const row = document.createElement("div");
    row.className = `eng-item${activeSettingsRowIdx === idx ? " is-active-row" : ""}`;
    row.addEventListener("click", () => {
      activeSettingsRowIdx = idx;
      box.querySelectorAll(".eng-item").forEach((el) => el.classList.remove("is-active-row"));
      row.classList.add("is-active-row");
    });

    const nameWrap = document.createElement("div");
    nameWrap.className = "eng-name-wrap";

    if (editingEngIdx === idx) {
      const editInput = document.createElement("input");
      editInput.type = "text";
      editInput.className = "eng-name-edit-input";
      editInput.value = eng.name;
      editInput.addEventListener("click", (e) => e.stopPropagation());

      const commitRename = async () => {
        const nextName = editInput.value.trim();
        editingEngIdx = null;
        if (!nextName || nextName === eng.name) { renderEngList(); return; }
        if (engineers.some((item, i) => i !== idx && item.name === nextName)) {
          alert("이미 등록된 이름입니다.");
          renderEngList();
          return;
        }
        const prevName = eng.name;
        engineers[idx].name = nextName;
        engineers.forEach((item) => {
          if (Array.isArray(item.lmNames)) {
            item.lmNames = item.lmNames.map((n) => (n === prevName ? nextName : n));
          }
        });
        await setMeta("engineers", engineers);
        renderEngList();
        await loadAndRender();
      };

      editInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); commitRename(); }
        else if (e.key === "Escape") { editingEngIdx = null; renderEngList(); }
      });
      editInput.addEventListener("blur", commitRename);
      nameWrap.appendChild(editInput);
      requestAnimationFrame(() => { editInput.focus(); editInput.select(); });
    } else {
      const nameSpan = document.createElement("strong");
      nameSpan.textContent = eng.name;
      nameWrap.appendChild(nameSpan);
    }

    const lmLabel = document.createElement("label");
    lmLabel.className = "eng-lm-check";
    lmLabel.addEventListener("click", (e) => e.stopPropagation());
    const lmCb = document.createElement("input");
    lmCb.type = "checkbox";
    lmCb.checked = Boolean(eng.isLm);
    lmCb.addEventListener("change", async () => {
      engineers[idx].isLm = lmCb.checked;
      await setMeta("engineers", engineers);
      await syncPersonJsonSilently([engineers[idx].name]);
      renderEngList();
    });
    lmLabel.append(lmCb, document.createTextNode("LM"));
    nameWrap.appendChild(lmLabel);

    const roleSel = document.createElement("select");
    roleSel.addEventListener("click", (e) => e.stopPropagation());
    ROLE_LIST.forEach((r) => {
      const o = document.createElement("option");
      o.value = r; o.textContent = r;
      if (eng.role === r) o.selected = true;
      roleSel.appendChild(o);
    });
    roleSel.onchange = async () => { engineers[idx].role = roleSel.value; await setMeta("engineers", engineers); await loadAndRender(); };

    const blSel = document.createElement("select");
    blSel.addEventListener("click", (e) => e.stopPropagation());
    BL_LIST.forEach((b) => {
      const o = document.createElement("option");
      o.value = b; o.textContent = b;
      if (eng.bl === b) o.selected = true;
      blSel.appendChild(o);
    });
    blSel.onchange = async () => { engineers[idx].bl = blSel.value; await setMeta("engineers", engineers); await loadAndRender(); };

    const teamSel = document.createElement("select");
    teamSel.addEventListener("click", (e) => e.stopPropagation());
    TEAM_LIST.forEach((t) => {
      const o = document.createElement("option");
      o.value = t; o.textContent = t;
      if (eng.team === t) o.selected = true;
      teamSel.appendChild(o);
    });
    teamSel.onchange = async () => { engineers[idx].team = teamSel.value; await setMeta("engineers", engineers); await loadAndRender(); };

    const lmBtn = document.createElement("button");
    lmBtn.type = "button";
    lmBtn.className = "lm-select-btn";
    lmBtn.disabled = isExcluded;
    const selectedNames = (eng.lmNames || []).filter(Boolean);
    const lmText = document.createElement("span");
    lmText.className = "lm-select-text";
    lmText.textContent = isExcluded ? "-" : (selectedNames.length ? selectedNames.join(", ") : "LM 선택");
    const caret = document.createElement("span");
    caret.textContent = "▾";
    lmBtn.append(lmText, caret);
    lmBtn.addEventListener("click", (e) => { e.stopPropagation(); openLmPicker(idx, lmBtn); });

    const actions = document.createElement("div");
    actions.className = "eng-action-group";
    actions.addEventListener("click", (e) => e.stopPropagation());

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "edit-icon-btn";
    editBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`;
    editBtn.onclick = () => { activeSettingsRowIdx = idx; editingEngIdx = idx; renderEngList(); };

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "trash-icon-btn";
    delBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>`;
    delBtn.onclick = async () => {
      if (!confirm(`"${eng.name}" 인원을 삭제할까요?`)) return;
      engineers.splice(idx, 1);
      if (activeSettingsRowIdx === idx) activeSettingsRowIdx = null;
      if (activeLmPickerEngIdx === idx) closeLmPicker();
      await setMeta("engineers", engineers);
      renderEngList();
      await loadAndRender();
    };

    actions.append(editBtn, delBtn);
    row.append(nameWrap, roleSel, blSel, teamSel, lmBtn, actions);
    box.appendChild(row);
  });
}

document.getElementById("newEngRole").addEventListener("change", renderEngList);
document.getElementById("newEngBL").addEventListener("change", renderEngList);
document.getElementById("newEngTeam").addEventListener("change", renderEngList);
document.getElementById("addEngBtn").onclick = async () => {
  const name = document.getElementById("newEngName").value.trim();
  const roleVal = document.getElementById("newEngRole").value;
  const blVal = document.getElementById("newEngBL").value;
  const teamVal = document.getElementById("newEngTeam").value;
  const isLm = document.getElementById("newEngIsLm").checked;
  if (!name) return alert("이름을 입력하세요.");
  if (engineers.some((e) => e.name === name)) return alert("이미 등록된 이름입니다.");
  engineers.push({
    name,
    role: roleVal === "ALL" ? "Operation" : roleVal,
    bl: blVal === "ALL" ? "M&PC" : blVal,
    team: teamVal === "ALL" ? "Drive" : teamVal,
    isLm,
    lmNames: []
  });
  await setMeta("engineers", engineers);
  document.getElementById("newEngName").value = "";
  document.getElementById("newEngIsLm").checked = false;
  renderEngList();
  await loadAndRender();
};

function flashBtn(btn, cls = "copied") {
  if (!btn) return;
  btn.classList.add(cls);
  setTimeout(() => btn.classList.remove(cls), 700);
}

copyBtn.addEventListener("click", () => {
  copiedSchedule = {
    task: taskInputEl.value.trim(),
    loc: document.getElementById("locInput").value.trim(),
    vehicle: document.getElementById("vehicleSelect").value.trim(),
    trip: modalTripActive,
    wbs: document.getElementById("wbsSelect").value.trim(),
    projectName: document.getElementById("projectNameDisplay").value.trim(),
    workNote: stripLeavePrefixLines(taskInputEl.value),
    leaveType: modalLeaveType
  };
  syncClipboardButtons();
  flashBtn(copyBtn);
});
pasteBtn.addEventListener("click", () => {
  if (!copiedSchedule) return;
  applyWbsSelectionToCellModal(copiedSchedule.wbs || "", activeCellBL);
  modalLeaveType = copiedSchedule.leaveType || "";
  syncLeaveStatusBadge();
  taskInputEl.value = copiedSchedule.workNote ?? copiedSchedule.task ?? "";
  document.getElementById("locInput").value = copiedSchedule.loc || "";
  document.getElementById("vehicleSelect").value = copiedSchedule.vehicle || "";
  modalTripActive = Boolean(copiedSchedule.trip);
  syncTripQuickBtn();
  autoResizeTaskInput();
  flashBtn(pasteBtn);
});
clearIconBtn.addEventListener("click", () => {
  closeLeavePopover();
  applyWbsSelectionToCellModal("", activeCellBL);
  modalLeaveType = "";
  syncLeaveStatusBadge();
  taskInputEl.value = "";
  document.getElementById("locInput").value = "";
  document.getElementById("vehicleSelect").value = "";
  modalTripActive = false;
  syncTripQuickBtn();
  autoResizeTaskInput();
});
document.getElementById("tripQuickBtn").addEventListener("click", () => {
  modalTripActive = !modalTripActive;
  syncTripQuickBtn();
});

const periodToggle = document.getElementById("periodToggle");
const periodToggleLabel = document.getElementById("periodToggleLabel");
const singleDateBtn = document.getElementById("singleDateBtn");
const periodRangeInputs = document.getElementById("periodRangeInputs");
const startDateBtn = document.getElementById("startDateBtn");
const endDateBtn = document.getElementById("endDateBtn");
const moveStartBtn = document.getElementById("moveStartBtn");
const moveEndBtn = document.getElementById("moveEndBtn");
const prevDayBtn = document.getElementById("prevDayBtn");
const nextDayBtn = document.getElementById("nextDayBtn");

function updatePeriodUI(isRange) {
  periodToggle.checked = isRange;
  periodToggleLabel.classList.toggle("active", isRange);
  singleDateBtn.style.display = isRange ? "none" : "inline-flex";
  periodRangeInputs.style.display = isRange ? "inline-flex" : "none";
  prevDayBtn.style.display = isRange ? "none" : "inline-flex";
  nextDayBtn.style.display = isRange ? "none" : "inline-flex";
}

async function switchModalDate(newYMD) {
  if (!activeCell || !newYMD) return;
  const wkData = (await loadWeekFromDB(toYMD(alignMonday(parseYMD(newYMD))))) || {};
  const entry = (wkData[activeCell.name] && wkData[activeCell.name][newYMD]) || { task: "", loc: "", vehicle: "", leave: false, leaveType: "", trip: false, wbs: "", projectName: "", workNote: "" };
  activeCell.ymd = newYMD;
  selectedCell = { name: activeCell.name, ymd: newYMD };
  modalDates.single = newYMD;
  modalDates.start = newYMD;
  if (modalDates.end < newYMD) modalDates.end = newYMD;
  modalDates.moveStart = newYMD;
  modalDates.moveEnd = newYMD;
  syncModalDateTexts();
  applyWbsSelectionToCellModal(entry.wbs || "", activeCellBL);
  modalLeaveType = extractLeaveType(entry);
  syncLeaveStatusBadge();
  taskInputEl.value = extractWorkNoteFromLegacy(entry);
  document.getElementById("locInput").value = entry.loc || "";
  document.getElementById("vehicleSelect").value = entry.vehicle || "";
  modalTripActive = Boolean(entry.trip);
  syncTripQuickBtn();
  requestAnimationFrame(autoResizeTaskInput);
}

prevDayBtn.onclick = () => activeCell && switchModalDate(toYMD(addDays(parseYMD(activeCell.ymd), -1)));
nextDayBtn.onclick = () => activeCell && switchModalDate(toYMD(addDays(parseYMD(activeCell.ymd), 1)));
singleDateBtn.onclick = (e) => { e.stopPropagation(); openCalendarPopover({ anchorBtn: singleDateBtn, initialYMD: modalDates.single, onSelect: switchModalDate }); };
startDateBtn.onclick = (e) => { e.stopPropagation(); openCalendarPopover({ anchorBtn: startDateBtn, initialYMD: modalDates.start, onSelect: async (ymd) => { modalDates.start = ymd; if (modalDates.end < ymd) modalDates.end = ymd; syncModalDateTexts(); await switchModalDate(ymd); } }); };
endDateBtn.onclick = (e) => { e.stopPropagation(); openCalendarPopover({ anchorBtn: endDateBtn, initialYMD: modalDates.end, onSelect: (ymd) => { if (ymd < modalDates.start) return alert("종료일은 시작일보다 빠를 수 없습니다."); modalDates.end = ymd; syncModalDateTexts(); } }); };
moveStartBtn.onclick = (e) => { e.stopPropagation(); openCalendarPopover({ anchorBtn: moveStartBtn, initialYMD: modalDates.moveStart, onSelect: (ymd) => { modalDates.moveStart = ymd; if (modalDates.moveEnd < ymd) modalDates.moveEnd = ymd; syncModalDateTexts(); } }); };
moveEndBtn.onclick = (e) => { e.stopPropagation(); openCalendarPopover({ anchorBtn: moveEndBtn, initialYMD: modalDates.moveEnd, onSelect: (ymd) => { if (ymd < modalDates.moveStart) return alert("이동 종료일은 시작일보다 빠를 수 없습니다."); modalDates.moveEnd = ymd; syncModalDateTexts(); } }); };
periodToggle.addEventListener("change", () => {
  if (periodToggle.checked && activeCell) {
    modalDates.start = activeCell.ymd;
    if (!modalDates.end || modalDates.end < activeCell.ymd) modalDates.end = activeCell.ymd;
    syncModalDateTexts();
  }
  updatePeriodUI(periodToggle.checked);
});

const leavePopover = document.getElementById("leavePopover");
const leavePopoverBtn = document.getElementById("leavePopoverBtn");
function closeLeavePopover() { leavePopover.classList.remove("open"); leavePopoverBtn.classList.remove("active-leave"); }
leavePopoverBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (leavePopover.classList.contains("open")) { closeLeavePopover(); return; }
  closeCompDropdown();
  closeCalendarPopover();
  const r = leavePopoverBtn.getBoundingClientRect();
  leavePopover.style.left = `${Math.min(window.innerWidth - 252, Math.max(12, r.left))}px`;
  leavePopover.style.top = `${Math.min(window.innerHeight - 310, r.bottom + 6)}px`;
  leavePopover.classList.add("open");
  leavePopoverBtn.classList.add("active-leave");
});
document.querySelectorAll("#leavePopover .leave-option-btn").forEach((btn) => btn.addEventListener("click", () => {
  const chosen = btn.dataset.leave;
  const isHalf = /\((?:AM|PM)\)/i.test(chosen);
  modalLeaveType = chosen;
  syncLeaveStatusBadge();
  if (!isHalf) {
    applyWbsSelectionToCellModal("", activeCellBL);
    taskInputEl.value = chosen;
    document.getElementById("locInput").value = "";
    document.getElementById("vehicleSelect").value = "";
    modalTripActive = false;
    syncTripQuickBtn();
  } else {
    taskInputEl.value = stripLeavePrefixLines(taskInputEl.value);
  }
  autoResizeTaskInput();
  closeLeavePopover();
}));

const compDropdownBtn = document.getElementById("compDropdownBtn");
const compDropdownMenu = document.getElementById("compDropdownMenu");
const compDropdownText = document.getElementById("compDropdownText");
const compMenuBody = document.getElementById("compMenuBody");
function closeCompDropdown() { compDropdownMenu.classList.remove("open"); compDropdownBtn.classList.remove("open"); }
function updateCompDropdownText() {
  const names = Array.from(selectedCompanions);
  compDropdownText.textContent = !names.length ? "선택 없음" : names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} 외 ${names.length - 2}명`;
}
function renderCompMenu(baseName) {
  compMenuBody.innerHTML = "";
  BL_LIST.forEach((bl) => {
    const groupEng = engineers.filter((e) => e.bl === bl && e.name !== baseName);
    if (!groupEng.length) return;
    const wrap = document.createElement("div");
    wrap.className = "comp-bl-group";
    const hdr = document.createElement("div");
    hdr.className = `comp-bl-header ${blClass(bl)}`;
    hdr.textContent = bl;
    wrap.appendChild(hdr);
    groupEng.forEach((eng) => {
      const row = document.createElement("label");
      row.className = "comp-person-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = selectedCompanions.has(eng.name);
      cb.addEventListener("change", () => {
        if (cb.checked) selectedCompanions.add(eng.name);
        else selectedCompanions.delete(eng.name);
        updateCompDropdownText();
      });
      row.append(
        cb,
        Object.assign(document.createElement("span"), { textContent: eng.name }),
        Object.assign(document.createElement("span"), { className: "comp-person-sub", textContent: `${eng.role || "Operation"} · ${eng.team}` })
      );
      wrap.appendChild(row);
    });
    compMenuBody.appendChild(wrap);
  });
  updateCompDropdownText();
}
compDropdownBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (compDropdownMenu.classList.contains("open")) { closeCompDropdown(); return; }
  closeLeavePopover();
  closeCalendarPopover();
  const r = compDropdownBtn.getBoundingClientRect();
  const w = Math.max(290, r.width);
  compDropdownMenu.style.width = `${w}px`;
  compDropdownMenu.style.left = `${Math.min(window.innerWidth - w - 12, Math.max(12, r.left))}px`;
  compDropdownMenu.style.top = `${window.innerHeight - r.bottom - 12 >= 220 ? r.bottom + 6 : Math.max(12, r.top - 290)}px`;
  compDropdownMenu.classList.add("open");
  compDropdownBtn.classList.add("open");
});
document.getElementById("clearCompBtn").addEventListener("click", () => {
  selectedCompanions.clear();
  compMenuBody.querySelectorAll("input[type='checkbox']").forEach((cb) => (cb.checked = false));
  updateCompDropdownText();
});
document.addEventListener("click", (e) => {
  if (!leavePopover.contains(e.target) && e.target !== leavePopoverBtn) closeLeavePopover();
  if (!compDropdownMenu.contains(e.target) && !compDropdownBtn.contains(e.target)) closeCompDropdown();
});

function openCellModal(name, ymd, entry) {
  closeLeavePopover();
  closeCompDropdown();
  closeCalendarPopover();
  hideCellTooltip();
  activeCell = { name, ymd };
  selectedCell = { name, ymd };
  selectedCompanions.clear();
  const engObj = engineers.find((e) => e.name === name);
  activeCellBL = (engObj && engObj.bl) || "M&PC";
  document.getElementById("modalNameLabel").textContent = formatSpacedName(name);
  modalDates = { single: ymd, start: ymd, end: ymd, moveStart: ymd, moveEnd: ymd };
  syncModalDateTexts();
  updatePeriodUI(false);
  document.getElementById("movePanel").classList.remove("open");
  document.getElementById("wbsFilterInput").value = "";
  populateWbsSelect(entry.wbs || "");
  applyWbsSelectionToCellModal(entry.wbs || "", activeCellBL);
  modalLeaveType = extractLeaveType(entry);
  syncLeaveStatusBadge();
  taskInputEl.value = extractWorkNoteFromLegacy(entry);
  document.getElementById("locInput").value = entry.loc || "";
  document.getElementById("vehicleSelect").value = entry.vehicle || "";
  modalTripActive = Boolean(entry.trip);
  syncTripQuickBtn();
  syncClipboardButtons();
  renderCompMenu(name);
  document.getElementById("cellModal").classList.add("open");
  requestAnimationFrame(autoResizeTaskInput);
}

document.querySelectorAll("[data-preset]").forEach((btn) => btn.addEventListener("click", () => {
  closeLeavePopover();
  if (btn.dataset.preset === "CLEAR") {
    applyWbsSelectionToCellModal("", activeCellBL);
    modalLeaveType = "";
    syncLeaveStatusBadge();
    taskInputEl.value = "";
    document.getElementById("locInput").value = "";
    document.getElementById("vehicleSelect").value = "";
    modalTripActive = false;
    syncTripQuickBtn();
    autoResizeTaskInput();
  } else {
    document.getElementById("locInput").value = btn.dataset.preset;
  }
}));
document.getElementById("closeCellModal").onclick = () => {
  closeLeavePopover();
  closeCompDropdown();
  closeCalendarPopover();
  document.getElementById("cellModal").classList.remove("open");
};

async function applyScheduleToTargets(names, dates, payload, { skipHolidaysAndWeekends = false } = {}) {
  const weekMap = new Map();
  for (const ymd of dates) {
    const wk = toYMD(alignMonday(parseYMD(ymd)));
    if (!weekMap.has(wk)) weekMap.set(wk, structuredClone((await loadWeekFromDB(wk)) || {}));
    const d = weekMap.get(wk);
    if (skipHolidaysAndWeekends && isNonWorkingHolidayOrWeekend(ymd, d._holidays)) continue;
    for (const name of names) {
      if (!d[name]) d[name] = {};
      if (!payload) delete d[name][ymd];
      else d[name][ymd] = { ...payload };
    }
  }
  for (const [wk, d] of weekMap.entries()) await saveWeekToDB(wk, d);
}

function getTargetDateRange() {
  return !periodToggle.checked ? [activeCell.ymd] : enumerateYMD(modalDates.start || activeCell.ymd, modalDates.end || modalDates.start || activeCell.ymd);
}

document.getElementById("saveCellBtn").onclick = async () => {
  if (!activeCell) return;
  closeLeavePopover();
  closeCompDropdown();
  closeCalendarPopover();
  const dates = getTargetDateRange();
  if (!dates) return alert("종료일은 시작일보다 빠를 수 없습니다.");
  const wbs = document.getElementById("wbsSelect").value.trim();
  const projDesc = document.getElementById("projectNameDisplay").value.trim();
  const rawNote = taskInputEl.value.trim();
  const leaveType = modalLeaveType || (isLeaveTaskText(rawNote) ? rawNote : "");
  const workNote = stripLeavePrefixLines(rawNote);
  const loc = document.getElementById("locInput").value.trim();
  const vehicle = document.getElementById("vehicleSelect").value.trim();
  const trip = modalTripActive;
  const payload = buildSchedulePayload({ wbs, projDesc, workNote, loc, vehicle, trip, leaveType });
  const targets = [activeCell.name, ...Array.from(selectedCompanions)];
  const skipHolidaysAndWeekends = periodToggle.checked && dates.length > 1 && Boolean(leaveType) && Boolean(payload);
  await applyScheduleToTargets(targets, dates, payload, { skipHolidaysAndWeekends });
  await syncPersonJsonSilently(targets);
  document.getElementById("cellModal").classList.remove("open");
  await loadAndRender();
};

document.getElementById("toggleMoveBtn").onclick = () => {
  closeLeavePopover();
  closeCompDropdown();
  document.getElementById("movePanel").classList.toggle("open");
};
document.getElementById("cancelMoveBtn").onclick = () => {
  closeCalendarPopover();
  document.getElementById("movePanel").classList.remove("open");
};
document.getElementById("confirmMoveBtn").onclick = async () => {
  if (!activeCell) return;
  const srcDates = getTargetDateRange();
  if (!srcDates) return alert("기존 기간의 종료일이 시작일보다 빠를 수 없습니다.");
  const dstDates = enumerateYMD(modalDates.moveStart, modalDates.moveEnd || modalDates.moveStart);
  if (!dstDates) return alert("이동 종료일이 시작일보다 빠를 수 없습니다.");
  const targets = [activeCell.name, ...Array.from(selectedCompanions)];
  const wbs = document.getElementById("wbsSelect").value.trim();
  const projDesc = document.getElementById("projectNameDisplay").value.trim();
  const rawNote = taskInputEl.value.trim();
  const leaveType = modalLeaveType || (isLeaveTaskText(rawNote) ? rawNote : "");
  const workNote = stripLeavePrefixLines(rawNote);
  const loc = document.getElementById("locInput").value.trim();
  const vehicle = document.getElementById("vehicleSelect").value.trim();
  const trip = modalTripActive;
  const payload = buildSchedulePayload({ wbs, projDesc, workNote, loc, vehicle, trip, leaveType });
  const skipHolidaysAndWeekends = dstDates.length > 1 && Boolean(leaveType) && Boolean(payload);
  await applyScheduleToTargets(targets, dstDates, payload, { skipHolidaysAndWeekends });
  await applyScheduleToTargets(targets, srcDates, null);
  await syncPersonJsonSilently(targets);
  currentMonday = alignMonday(parseYMD(modalDates.moveStart));
  closeCalendarPopover();
  document.getElementById("cellModal").classList.remove("open");
  await loadAndRender();
};

document.getElementById("prevWeekBtn").onclick = () => { currentMonday = addDays(currentMonday, -7); loadAndRender(); };
document.getElementById("nextWeekBtn").onclick = () => { currentMonday = addDays(currentMonday, 7); loadAndRender(); };
document.getElementById("goTodayBtn").onclick = () => { currentMonday = alignMonday(new Date()); loadAndRender(); };
document.getElementById("weekPickerBtn").onclick = (e) => {
  e.stopPropagation();
  openCalendarPopover({
    anchorBtn: document.getElementById("weekPickerBtn"),
    initialYMD: toYMD(currentMonday),
    onSelect: (ymd) => { currentMonday = alignMonday(parseYMD(ymd)); loadAndRender(); }
  });
};

const csvModal = document.getElementById("csvModal");
document.getElementById("exportCsvBtn").onclick = () => {
  const start = toYMD(currentMonday);
  const end = toYMD(addDays(currentMonday, 6));
  csvDates = { start, end };
  syncModalDateTexts();
  csvModal.classList.add("open");
};
document.getElementById("closeCsvModal").onclick = () => { closeCalendarPopover(); csvModal.classList.remove("open"); };
document.getElementById("csvStartBtn").onclick = (e) => {
  e.stopPropagation();
  openCalendarPopover({
    anchorBtn: document.getElementById("csvStartBtn"),
    initialYMD: csvDates.start,
    onSelect: (ymd) => { csvDates.start = ymd; if (csvDates.end < ymd) csvDates.end = ymd; syncModalDateTexts(); }
  });
};
document.getElementById("csvEndBtn").onclick = (e) => {
  e.stopPropagation();
  openCalendarPopover({
    anchorBtn: document.getElementById("csvEndBtn"),
    initialYMD: csvDates.end,
    onSelect: (ymd) => { if (ymd < csvDates.start) return alert("종료일은 시작일보다 빠를 수 없습니다."); csvDates.end = ymd; syncModalDateTexts(); }
  });
};

document.getElementById("confirmCsvBtn").onclick = async () => {
  const dates = enumerateYMD(csvDates.start, csvDates.end);
  if (!dates) return alert("종료일은 시작일보다 빠를 수 없습니다.");
  const scope = document.getElementById("csvScopeSelect").value;
  const includeHol = document.getElementById("csvIncludeHolidayLabel").checked;
  const targetEngineers = scope === "ALL" ? engineers : getFilteredEngineers();
  const weekMap = new Map();
  for (const ymd of dates) {
    const wk = toYMD(alignMonday(parseYMD(ymd)));
    if (!weekMap.has(wk)) weekMap.set(wk, (await loadWeekFromDB(wk)) || {});
  }
  const headers = dates.map((ymd) => {
    const d = parseYMD(ymd);
    const wkData = weekMap.get(toYMD(alignMonday(d))) || {};
    const holLabel = (wkData._holidays && wkData._holidays[ymd]) || HOLIDAYS_2027[ymd] || (d.getDay() === 0 || d.getDay() === 6 ? "Holiday" : "");
    return includeHol && holLabel ? `${ymd} (${holLabel})` : ymd;
  });
  const lines = [["Team", "BL", "구분", "Name", "LM", ...headers].join(",")];
  targetEngineers.forEach((eng) => {
    const lmText = (eng.lmNames || []).join(" / ");
    const row = [eng.role || "Operation", eng.bl, eng.team, eng.name, `"${lmText.replace(/"/g, '""')}"`];
    dates.forEach((ymd) => {
      const d = parseYMD(ymd);
      const wkData = weekMap.get(toYMD(alignMonday(d))) || {};
      const item = (wkData[eng.name] && wkData[eng.name][ymd]) || {};
      const holLabel = (wkData._holidays && wkData._holidays[ymd]) || HOLIDAYS_2027[ymd] || (d.getDay() === 0 || d.getDay() === 6 ? "Holiday" : "");
      const parts = [];
      const lt = extractLeaveType(item);
      if (lt) parts.push(lt);
      if (item.task && !isLeaveTaskText(item.task)) parts.push(item.task.replace(/\n+/g, " · "));
      else if (!lt && includeHol && holLabel) parts.push(holLabel);
      const locText = formatLocationWithVehicle(item.loc, item.vehicle);
      if (locText) parts.push(`[${locText}]`);
      row.push(`"${parts.join(" ").replace(/"/g, '""')}"`);
    });
    lines.push(row.join(","));
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" }));
  a.download = `schedule-${csvDates.start}-to-${csvDates.end}.csv`;
  a.click();
  closeCalendarPopover();
  csvModal.classList.remove("open");
};

const backupPanel = document.getElementById("backupPanel");
const toggleBackupPanelBtn = document.getElementById("toggleBackupPanelBtn");
const backupPanelArrow = document.getElementById("backupPanelArrow");
function setBackupPanelOpen(isOpen) {
  backupPanel.classList.toggle("open", isOpen);
  toggleBackupPanelBtn.setAttribute("aria-expanded", String(isOpen));
  backupPanelArrow.textContent = isOpen ? "▴" : "▾";
}
toggleBackupPanelBtn.addEventListener("click", () => setBackupPanelOpen(!backupPanel.classList.contains("open")));
document.getElementById("openSettingsBtn").onclick = () => {
  const conf = JSON.parse(localStorage.getItem(SB_CONF_KEY) || "{}");
  document.getElementById("sbUrl").value = conf.url || "";
  document.getElementById("sbKey").value = conf.key || "";
  document.getElementById("sbTable").value = conf.table || "engineer_weekly_schedules";
  document.getElementById("newEngRole").value = "ALL";
  document.getElementById("newEngBL").value = "ALL";
  document.getElementById("newEngTeam").value = "ALL";
  document.getElementById("newEngIsLm").checked = false;
  editingEngIdx = null;
  closeLmPicker();
  setBackupPanelOpen(false);
  renderEngList();
  document.getElementById("settingsModal").classList.add("open");
};
document.getElementById("saveSettingsBtn").onclick = async () => {
  await setMeta("engineers", engineers);
  await syncPersonJsonSilently(engineers.map((e) => e.name));
  const btn = document.getElementById("saveSettingsBtn");
  const prevText = btn.textContent;
  btn.textContent = "저장됨";
  setTimeout(() => { btn.textContent = prevText; }, 900);
  await loadAndRender();
};
document.getElementById("closeSettingsModal").onclick = () => { closeLmPicker(); editingEngIdx = null; document.getElementById("settingsModal").classList.remove("open"); };

document.getElementById("saveAllPersonJsonBtn").onclick = saveAllPersonJsonFiles;
document.getElementById("resetFolderHandleBtn").onclick = async () => {
  await clearSavedJsonDirHandle();
  alert("저장 폴더 연결을 초기화했습니다. 다음 저장 시 폴더를 새로 선택할 수 있습니다.");
};
document.getElementById("reconnectFolderBtn").onclick = async () => {
  await ensureJsonDirHandle(true, true);
};
document.getElementById("loadAllPersonJsonBtn").onclick = async () => {
  const rootHandle = await ensureJsonDirHandle(true);
  if (!rootHandle) { document.getElementById("importFileInput").click(); return; }
  try {
    const targetDir = await getTargetJsonDir(rootHandle, false);
    let count = 0;
    for await (const [name, entry] of targetDir.entries()) {
      if (entry.kind === "file" && name.endsWith(".json")) {
        await applyPersonPayload(JSON.parse(await (await entry.getFile()).text()));
        count++;
      }
    }
    await setMeta("engineers", engineers);
    await loadAndRender();
    alert(`${count}명 인원의 ${rootHandle.name}/${JSON_SUBFOLDER}/이름.json을 불러왔습니다.`);
  } catch (err) {
    console.error(err);
    alert(`${rootHandle.name}/${JSON_SUBFOLDER} 폴더를 찾을 수 없거나 읽기에 실패했습니다.`);
  }
};
document.getElementById("exportJsonBtn").onclick = async () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ engineers, weeks: await getAllWeeksFromDB() }, null, 2)], { type: "application/json" }));
  a.download = `kr-iapi-schedule-backup-${toYMD(new Date())}.json`;
  a.click();
};
document.getElementById("importJsonBtn").onclick = () => document.getElementById("importFileInput").click();
document.getElementById("importFileInput").onchange = async (e) => {
  for (const file of Array.from(e.target.files || [])) {
    const parsed = JSON.parse(await file.text());
    if (parsed.schedules) await applyPersonPayload(parsed);
    else {
      if (Array.isArray(parsed.engineers)) engineers = parsed.engineers.map(normalizeEngineerRecord);
      for (const r of (Array.isArray(parsed) ? parsed : (parsed.weeks || []))) {
        if (r.weekStart && r.data) await saveWeekToDB(r.weekStart, r.data);
      }
    }
  }
  await setMeta("engineers", engineers);
  await loadAndRender();
  alert("JSON 복원이 완료되었습니다.");
  e.target.value = "";
};

document.getElementById("pushSbBtn").onclick = async () => {
  const { url, key, table } = getSbConf();
  if (!url || !key) return alert("Supabase URL과 Anon Key를 입력하세요.");
  const res = await fetch(`${url}/rest/v1/${table}?on_conflict=week_start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}`, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify([{ week_start: toYMD(currentMonday), schedule_json: weekData }])
  });
  alert(res.ok ? "Supabase 업로드 완료" : `오류: ${res.status}`);
};
document.getElementById("pullSbBtn").onclick = async () => {
  const { url, key, table } = getSbConf();
  if (!url || !key) return alert("Supabase URL과 Anon Key를 입력하세요.");
  const ws = toYMD(currentMonday);
  const res = await fetch(`${url}/rest/v1/${table}?week_start=eq.${ws}&select=schedule_json`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }
  });
  if (!res.ok) return alert(`오류: ${res.status}`);
  const rows = await res.json();
  if (!rows.length) return alert("해당 주간 데이터가 없습니다.");
  await saveWeekToDB(ws, rows[0].schedule_json || {});
  await loadAndRender();
  alert("Supabase 불러오기 완료");
};

(async function init() {
  applyZoomScale(zoomScale);
  currentMonday = alignMonday(new Date());
  await openDB();
  if (typeof initProjectLists === "function") await initProjectLists();
  const savedEng = await getMeta("engineers");
  engineers = Array.isArray(savedEng)
    ? savedEng.map(normalizeEngineerRecord)
    : structuredClone(DEFAULT_ENGINEERS).map(normalizeEngineerRecord);
  if (!Array.isArray(savedEng)) await setMeta("engineers", engineers);
  await autoLoadPersonJsonFiles();
  await loadAndRender();
})();
