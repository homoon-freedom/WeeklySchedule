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

const VIEW_MODE_KEY = "KR_IAPI_VIEW_MODE";
let manualViewMode = localStorage.getItem(VIEW_MODE_KEY) || "";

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

function resolveAutoViewMode() {
  if (window.innerWidth <= 680) return "mobile";
  if (window.innerWidth <= 1180) return "tablet";
  return "pc";
}

function syncMobileFilterSelects() {
  const rSel = document.getElementById("mRoleSelect");
  const bSel = document.getElementById("mBlSelect");
  const tSel = document.getElementById("mTeamSelect");
  const pSel = document.getElementById("mPersonSelect");

  if (rSel) rSel.value = filterRole;
  if (bSel) bSel.value = filterBL;
  if (tSel) tSel.value = filterTeam;

  if (pSel) {
    const candidates = engineers.filter((e) =>
      (filterRole === "ALL" || (e.role || "Operation") === filterRole) &&
      (filterBL === "ALL" || e.bl === filterBL) &&
      (filterTeam === "ALL" || e.team === filterTeam)
    );
    const validPerson = candidates.some((e) => e.name === filterPerson) ? filterPerson : "ALL";
    pSel.innerHTML = `<option value="ALL">전체</option>`;
    candidates.forEach((e) => {
      const opt = document.createElement("option");
      opt.value = e.name;
      opt.textContent = e.name;
      if (e.name === validPerson) opt.selected = true;
      pSel.appendChild(opt);
    });
  }
}

function applyViewMode(mode, saveManual = false) {
  const safeMode = (mode === "mobile" || mode === "tablet" || mode === "pc") ? mode : resolveAutoViewMode();
  document.body.dataset.viewMode = safeMode;
  if (saveManual) {
    manualViewMode = safeMode;
    localStorage.setItem(VIEW_MODE_KEY, safeMode);
  }
  document.querySelectorAll("#viewModeSwitch .vm-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === safeMode);
  });
  syncMobileFilterSelects();
  if (safeMode === "mobile") {
    const wrap = document.getElementById("pageWrap");
    if (wrap) wrap.style.zoom = "1";
    renderMobileCards();
  } else {
    applyZoomScale(zoomScale);
    requestAnimationFrame(syncRowEqualHeights);
  }
}

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const autoMode = resolveAutoViewMode();
    if (document.body.dataset.viewMode !== autoMode) {
      applyViewMode(autoMode, false);
    } else if (autoMode !== "mobile") {
      syncRowEqualHeights();
    }
  }, 120);
});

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

clearLeaveBadgeBtn?.addEventListener("click", () => {
  const wasFullLeave = Boolean(modalLeaveType && !/\((?:AM|PM)\)/i.test(modalLeaveType));
  modalLeaveType = "";
  if (wasFullLeave && isLeaveTaskText(taskInputEl.value)) {
    taskInputEl.value = "";
    autoResizeTaskInput();
  }
  syncLeaveStatusBadge();
});

function autoResizeTaskInput() {
  if (!taskInputEl) return;
  taskInputEl.style.height = "auto";
  const nextH = Math.max(62, taskInputEl.scrollHeight);
  taskInputEl.style.height = `${nextH}px`;
}
taskInputEl?.addEventListener("input", autoResizeTaskInput);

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
  if (!text || (!alwaysShow && !isElementOverflowing(targetEl))) { hideCellTooltip(); return; }
  const tone = targetEl.dataset.tooltipTone || "";
  cellTooltipEl.textContent = text;
  cellTooltipEl.className = `cell-custom-tooltip open${tone ? ` ${tone}` : ""}`;
  positionCellTooltip(e.clientX, e.clientY);
}
function hideCellTooltip() { cellTooltipEl.classList.remove("open"); cellTooltipEl.className = "cell-custom-tooltip"; }
function bindCustomTooltip(el, text, toneClass = "", { alwaysShow = false } = {}) {
  const clean = String(text || "").trim();
  if (!clean) return;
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

function syncRowEqualHeights() {
  if (document.body.dataset.viewMode === "mobile") return;
  document.querySelectorAll("#tbodyRows tr").forEach((tr) => {
    const cells = Array.from(tr.querySelectorAll(".day-cell"));
    if (!cells.length) return;
    cells.forEach((c) => { c.style.minHeight = ""; c.style.height = "auto"; });
    const maxH = Math.max(98, ...cells.map((c) => Math.max(c.scrollHeight, Math.ceil(c.getBoundingClientRect().height))));
    cells.forEach((c) => { c.style.minHeight = `${maxH}px`; c.style.height = `${maxH}px`; });
  });
}

function isLdmExcluded() { return false; }
function normalizeEngineerRecord(e) {
  const lmNames = Array.isArray(e.lmNames) ? e.lmNames.filter(Boolean) : (e.lm ? [e.lm] : []);
  return { role: "Operation", isLm: false, ...e, lmNames };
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
function isHalfLeaveEntry(entry) { return Boolean(getHalfLeaveHalf(entry)); }
function stripLeavePrefixLines(text) {
  return String(text || "").split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (!t) return false;
    return !LEAVE_OPTIONS.includes(t) && !/^(annual leave|replacement leave|other leave|leave|h-leave|r-leave|al|rl)(\((?:am|pm)\))?$/i.test(t);
  }).join("\n").trim();
}
function extractWorkNoteFromLegacy(entry) {
  if (!entry) return "";
  if (typeof entry.workNote === "string") return stripLeavePrefixLines(entry.workNote);
  const rawTask = (entry.task || "").trim();
  if (!rawTask || isLeaveTaskText(rawTask)) return "";
  return stripLeavePrefixLines(rawTask);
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
  const task = isFullLeave ? cleanLeaveType : (isHalf ? ([cleanWbs, cleanProj, cleanNote].filter(Boolean).join("\n") || cleanLeaveType) : [cleanWbs, cleanProj, cleanNote].filter(Boolean).join("\n"));
  if (!task && !cleanLoc && !cleanVehicle && !trip && !isLeave && !cleanWbs) return null;
  return { task, wbs: cleanWbs, projectName: cleanProj, workNote: cleanNote, leaveType: cleanLeaveType, loc: cleanLoc, vehicle: cleanVehicle, leave: isLeave, trip: Boolean(trip) };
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
    copiedSchedule = { task: (entry.task || "").trim(), loc: (entry.loc || "").trim(), vehicle: (entry.vehicle || "").trim(), trip: Boolean(entry.trip), wbs: entry.wbs || "", projectName: entry.projectName || "", workNote: extractWorkNoteFromLegacy(entry), leaveType };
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
    const payload = buildSchedulePayload({ wbs: copiedSchedule.wbs || "", projDesc: copiedSchedule.projectName || "", workNote: copiedSchedule.workNote ?? copiedSchedule.task ?? "", loc: copiedSchedule.loc || "", vehicle: copiedSchedule.vehicle || "", trip: Boolean(copiedSchedule.trip), leaveType: copiedSchedule.leaveType || "" });
    await applyScheduleToTargets([engName], [ymd], payload);
    await syncPersonJsonSilently([engName]);
    await loadAndRender({ skipRemotePull: true });
  });

  const cDelBtn = document.createElement("button");
  cDelBtn.type = "button";
  cDelBtn.className = "cell-action-btn danger";
  cDelBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>`;
  cDelBtn.addEventListener("click", async () => {
    await applyScheduleToTargets([engName], [ymd], null);
    await syncPersonJsonSilently([engName]);
    await loadAndRender({ skipRemotePull: true });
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
    taskDiv.innerHTML = `<span class="day-task-plain">${fullLeaveLabel}</span>`;
  } else if (wbs || proj || note || (isLeave && half)) {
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
      headerRow.appendChild(badge);
    }
    taskDiv.appendChild(headerRow);
    if (proj) {
      const projEl = document.createElement("div");
      projEl.className = "day-task-proj";
      projEl.textContent = proj;
      taskDiv.appendChild(projEl);
    }
    if (note) {
      const noteEl = document.createElement("div");
      noteEl.className = "day-task-note";
      noteEl.textContent = note;
      taskDiv.appendChild(noteEl);
    }
  } else if (entry.task) {
    taskDiv.innerHTML = `<span class="day-task-plain">${entry.task}</span>`;
  } else if (!entry.loc && !entry.vehicle && !isTrip && !cipType) {
    const lbl = isColHoliday || hol || (isWeekend ? "Holiday" : "");
    if (lbl) taskDiv.textContent = lbl;
  }
  cell.appendChild(taskDiv);

  const locDiv = document.createElement("div");
  locDiv.className = "day-loc";
  locDiv.textContent = locDisplay;
  if (locDisplay) bindCustomTooltip(locDiv, locDisplay, tone);
  cell.appendChild(locDiv);
}

function syncClipboardButtons() {
  const hasClip = Boolean(copiedSchedule);
  if (pasteBtn) pasteBtn.disabled = !hasClip;
  document.querySelectorAll(".cell-action-btn.paste-btn").forEach((btn) => { btn.disabled = !hasClip; });
}
function syncTripQuickBtn() {
  const btn = document.getElementById("tripQuickBtn");
  if (btn) btn.classList.toggle("active-trip", modalTripActive);
}
function applyZoomScale(nextScale) {
  zoomScale = Math.max(0.75, Math.min(1.35, Number(nextScale.toFixed(2))));
  localStorage.setItem(ZOOM_KEY, String(zoomScale));
  const isMobile = document.body.dataset.viewMode === "mobile";
  const wrap = document.getElementById("pageWrap");
  if (wrap) wrap.style.zoom = isMobile ? "1" : String(zoomScale);
  document.querySelectorAll(".modal").forEach((m) => { m.style.zoom = isMobile ? "1" : String(zoomScale); });
  const zoomLabel = document.getElementById("zoomLabel");
  if (zoomLabel) zoomLabel.textContent = `${Math.round(zoomScale * 100)}%`;
  requestAnimationFrame(syncRowEqualHeights);
}
document.getElementById("zoomOutBtn").onclick = () => applyZoomScale(zoomScale - 0.05);
document.getElementById("zoomInBtn").onclick = () => applyZoomScale(zoomScale + 0.05);
document.getElementById("zoomLabel").onclick = () => applyZoomScale(1);
document.getElementById("refreshBtn").onclick = async () => { await loadAndRender({ skipRemotePull: false }); };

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
  hpBackdrop?.classList.remove("open");
  hpBox?.classList.remove("open");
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

document.getElementById("holidayPopoverOk")?.addEventListener("click", async () => {
  if (!activeHolidayYMD) return;
  if (!weekData._holidays) weekData._holidays = {};
  const label = hpInput.value.trim();
  if (!label) delete weekData._holidays[activeHolidayYMD];
  else weekData._holidays[activeHolidayYMD] = label;
  closeHolidayPopover();
  await saveWeekToDB(toYMD(currentMonday), weekData);
  await syncPersonJsonSilently(engineers.map((e) => e.name));
  if (typeof scheduleSupabaseAutoSave === "function") scheduleSupabaseAutoSave(toYMD(currentMonday), weekData);
  await loadAndRender({ skipRemotePull: true });
});
document.getElementById("holidayPopoverCancel")?.addEventListener("click", closeHolidayPopover);
document.getElementById("holidayPopoverClear")?.addEventListener("click", async () => {
  if (!activeHolidayYMD) return;
  if (weekData._holidays) delete weekData._holidays[activeHolidayYMD];
  closeHolidayPopover();
  await saveWeekToDB(toYMD(currentMonday), weekData);
  await syncPersonJsonSilently(engineers.map((e) => e.name));
  if (typeof scheduleSupabaseAutoSave === "function") scheduleSupabaseAutoSave(toYMD(currentMonday), weekData);
  await loadAndRender({ skipRemotePull: true });
});
hpBackdrop?.addEventListener("click", closeHolidayPopover);

function renderScheduleHeaderDays(days, todayYMD) {
  const dayEn = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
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

    const top = document.createElement("div");
    top.className = "th-day-top";
    const dateSpan = document.createElement("span");
    dateSpan.textContent = `${d.getMonth() + 1}/${d.getDate()}(${dayEn[idx]})`;
    top.appendChild(dateSpan);

    if (isToday) {
      const todayDot = document.createElement("span");
      todayDot.className = "today-dot";
      todayDot.textContent = "오늘";
      top.appendChild(todayDot);
    }
    wrap.appendChild(top);

    if (displayHol) {
      const tag = document.createElement("span");
      tag.className = "th-hol-tag";
      tag.textContent = displayHol;
      wrap.appendChild(tag);
    }

    const holBtn = document.createElement("button");
    holBtn.type = "button";
    holBtn.className = `holiday-toggle-btn${colHol ? " active" : ""}`;
    holBtn.title = "휴일 설정";
    holBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`;
    holBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openHolidayPopover(ymd, holBtn);
    });
    wrap.appendChild(holBtn);

    th.appendChild(wrap);
    theadRow.appendChild(th);
  });
}

function renderMobileCards() {
  const listEl = document.getElementById("mobileCardList");
  if (!listEl) return;
  listEl.innerHTML = "";
  const visible = getFilteredEngineers();
  if (!visible.length) {
    listEl.innerHTML = `<div class="empty-row-cell">선택한 조건에 해당하는 인원이 없습니다.</div>`;
    return;
  }
  const days = Array.from({ length: 7 }, (_, i) => addDays(currentMonday, i));
  const dayKo = ["월", "화", "수", "목", "금", "토", "일"];
  const todayYMD = toYMD(new Date());

  visible.forEach((eng) => {
    const card = document.createElement("article");
    card.className = "m-eng-card";
    const hdr = document.createElement("div");
    hdr.className = `m-eng-card-hdr ${blClass(eng.bl)}`;
    hdr.innerHTML = `<div class="m-eng-info"><span class="m-eng-name">${eng.name}</span><span class="m-eng-meta">${eng.role || "Operation"} · ${eng.bl} · ${eng.team}</span></div><button type="button" class="seg-btn m-month-btn">월간</button>`;
    hdr.querySelector(".m-month-btn").addEventListener("click", () => openMonthModal(eng.name, currentMonday.getFullYear(), currentMonday.getMonth()));
    card.appendChild(hdr);

    const daysWrap = document.createElement("div");
    daysWrap.className = "m-eng-days";
    days.forEach((d, idx) => {
      const ymd = toYMD(d);
      const hol = HOLIDAYS_2027[ymd];
      const colHolLabel = getCustomHolidayLabel(ymd);
      const entry = (weekData[eng.name] && weekData[eng.name][ymd]) || { task: "", loc: "", vehicle: "", leave: false, leaveType: "", trip: false, wbs: "", projectName: "", workNote: "" };
      const isLeave = isLeaveEntry(entry);
      const isTrip = isTripEntry(entry);
      const cipType = getCipType(entry);
      const hasEntry = hasEntryContent(entry);
      const leaveType = extractLeaveType(entry);
      const locDisplay = formatLocationWithVehicle(entry.loc, entry.vehicle);

      const row = document.createElement("div");
      row.className = `m-day-row${colHolLabel ? " is-col-holiday" : ""}${hasEntry ? " has-entry" : ""}${isLeave ? " is-leave" : ""}${isTrip ? " is-trip" : ""}${cipType === "of" ? " is-cip-of" : ""}${cipType === "st" ? " is-cip-st" : ""}`;
      const dateDiv = document.createElement("div");
      dateDiv.className = `m-day-date${idx === 5 ? " is-sat" : ""}${idx === 6 ? " is-sun" : ""}${hol ? " is-hol" : ""}`;
      dateDiv.innerHTML = `<span>${d.getMonth() + 1}/${d.getDate()}(${dayKo[idx]})</span>${ymd === todayYMD ? '<span class="today-dot" style="align-self:flex-start;">오늘</span>' : ""}${(colHolLabel || hol) ? `<span style="font-size:11px;color:#dc2626;">${colHolLabel || hol}</span>` : ""}`;

      const bodyDiv = document.createElement("div");
      bodyDiv.className = "m-day-body";
      if (!hasEntry) {
        bodyDiv.innerHTML = `<span class="m-day-empty">일정 없음 (터치하여 입력)</span>`;
      } else {
        if (leaveType) bodyDiv.innerHTML += `<span class="half-leave-badge" style="align-self:flex-start;">${leaveType}</span>`;
        if (entry.wbs) bodyDiv.innerHTML += `<div class="m-day-wbs">${entry.wbs}</div>`;
        const noteText = extractWorkNoteFromLegacy(entry) || (!leaveType ? entry.task : "");
        if (noteText) bodyDiv.innerHTML += `<div class="m-day-task">${noteText}</div>`;
        if (locDisplay) bodyDiv.innerHTML += `<span class="m-day-loc">${locDisplay}</span>`;
      }
      row.append(dateDiv, bodyDiv);
      row.addEventListener("click", () => { selectedCell = { name: eng.name, ymd }; openCellModal(eng.name, ymd, entry); });
      daysWrap.appendChild(row);
    });
    card.appendChild(daysWrap);
    listEl.appendChild(card);
  });
}

async function loadAndRender({ skipRemotePull = false } = {}) {
  hideCellTooltip();
  currentMonday = alignMonday(currentMonday);
  const weekKey = toYMD(currentMonday);
  const todayYMD = toYMD(new Date());
  weekData = (await loadWeekFromDB(weekKey)) || {};

  if (!skipRemotePull && typeof autoPullWeekAndMetaFromSupabase === "function") {
    await autoPullWeekAndMetaFromSupabase(weekKey);
  }

  syncPersonSelect();
  syncMobileFilterSelects();

  const days = Array.from({ length: 7 }, (_, i) => addDays(currentMonday, i));
  const isoW = String(getISOWeek(currentMonday)).padStart(2, "0");

  document.getElementById("navDateText").textContent = `${currentMonday.getFullYear()}년 ${currentMonday.getMonth() + 1}월 ${currentMonday.getDate()}일 (월)`;
  document.getElementById("weekChipLabel").textContent = `${currentMonday.getFullYear()}년 ${currentMonday.getMonth() + 1}월 ${getWeekOfMonth(currentMonday)}주차 (W${isoW})`;
  document.getElementById("weekRangeLabel").textContent = `(${days[0].getMonth() + 1}/${days[0].getDate()} ~ ${days[6].getMonth() + 1}/${days[6].getDate()})`;

  renderScheduleHeaderDays(days, todayYMD);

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
      nameTd.innerHTML = `<div class="name-main">${eng.name}</div>`;
      nameTd.addEventListener("click", () => { filterPerson = filterPerson === eng.name ? "ALL" : eng.name; loadAndRender({ skipRemotePull: true }); });
      tr.appendChild(nameTd);

      days.forEach((d, idx) => {
        const ymd = toYMD(d);
        const isWeekend = idx >= 5;
        const hol = HOLIDAYS_2027[ymd];
        const colHolLabel = getCustomHolidayLabel(ymd);
        const entry = (weekData[eng.name] && weekData[eng.name][ymd]) || { task: "", loc: "", vehicle: "", leave: false, leaveType: "", trip: false, wbs: "", projectName: "", workNote: "" };
        const isLeave = isLeaveEntry(entry);
        const isHalf = isHalfLeaveEntry(entry);
        const isTrip = isTripEntry(entry);
        const cipType = getCipType(entry);
        const hasEntry = hasEntryContent(entry);
        const locDisplay = formatLocationWithVehicle(entry.loc, entry.vehicle);
        const td = document.createElement("td");
        const cell = document.createElement("div");
        cell.className = `day-cell${colHolLabel ? " is-col-holiday" : ""}${hasEntry ? " has-entry" : ""}${isLeave && !isHalf ? " is-leave" : ""}${hol ? " is-holiday" : ""}${cipType === "of" ? " is-cip-of" : ""}${cipType === "st" ? " is-cip-st" : ""}${isTrip ? " is-trip" : ""}${locDisplay ? " has-loc" : ""}`;
        renderCellContent(cell, entry, { engName: eng.name, ymd, isColHoliday: colHolLabel, hol, isWeekend, cipType, isTrip, locDisplay });
        cell.addEventListener("click", () => { selectedCell = { name: eng.name, ymd }; openCellModal(eng.name, ymd, entry); });
        td.appendChild(cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }
  syncClipboardButtons();
  if (document.body.dataset.viewMode === "mobile") renderMobileCards();
  else requestAnimationFrame(syncRowEqualHeights);
}

/* 필터 동기화 */
document.querySelectorAll("#roleFilterGroup .seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#roleFilterGroup .seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  filterRole = btn.dataset.role;
  loadAndRender({ skipRemotePull: true });
}));
document.querySelectorAll("#blFilterGroup .seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#blFilterGroup .seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  filterBL = btn.dataset.bl;
  loadAndRender({ skipRemotePull: true });
}));
document.querySelectorAll("#teamFilterGroup .seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#teamFilterGroup .seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  filterTeam = btn.dataset.team;
  loadAndRender({ skipRemotePull: true });
}));
document.getElementById("personSelect").addEventListener("change", (e) => { filterPerson = e.target.value; loadAndRender({ skipRemotePull: true }); });

document.getElementById("mRoleSelect")?.addEventListener("change", (e) => {
  filterRole = e.target.value;
  document.querySelectorAll("#roleFilterGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.role === filterRole));
  loadAndRender({ skipRemotePull: true });
});
document.getElementById("mBlSelect")?.addEventListener("change", (e) => {
  filterBL = e.target.value;
  document.querySelectorAll("#blFilterGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.bl === filterBL));
  loadAndRender({ skipRemotePull: true });
});
document.getElementById("mTeamSelect")?.addEventListener("change", (e) => {
  filterTeam = e.target.value;
  document.querySelectorAll("#teamFilterGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.team === filterTeam));
  loadAndRender({ skipRemotePull: true });
});
document.getElementById("mPersonSelect")?.addEventListener("change", (e) => {
  filterPerson = e.target.value;
  const pcSel = document.getElementById("personSelect");
  if (pcSel) pcSel.value = filterPerson;
  loadAndRender({ skipRemotePull: true });
});

document.querySelectorAll("#viewModeSwitch .vm-btn").forEach((btn) => {
  btn.addEventListener("click", () => applyViewMode(btn.dataset.mode, true));
});

/* 주차 이동 및 모달 기본 핸들러 */
document.getElementById("prevWeekBtn").onclick = () => { currentMonday = addDays(currentMonday, -7); loadAndRender(); };
document.getElementById("nextWeekBtn").onclick = () => { currentMonday = addDays(currentMonday, 7); loadAndRender(); };
document.getElementById("goTodayBtn").onclick = () => { currentMonday = alignMonday(new Date()); loadAndRender(); };
document.getElementById("weekPickerBtn").onclick = (e) => {
  e.stopPropagation();
  openCalendarPopover({ anchorBtn: document.getElementById("weekPickerBtn"), initialYMD: toYMD(currentMonday), onSelect: (ymd) => { currentMonday = alignMonday(parseYMD(ymd)); loadAndRender(); } });
};

const backupPanel = document.getElementById("backupPanel");
const toggleBackupPanelBtn = document.getElementById("toggleBackupPanelBtn");
const backupPanelArrow = document.getElementById("backupPanelArrow");

function setBackupPanelOpen(isOpen) {
  if (!backupPanel || !toggleBackupPanelBtn) return;
  backupPanel.classList.toggle("open", isOpen);
  toggleBackupPanelBtn.setAttribute("aria-expanded", String(isOpen));
  if (backupPanelArrow) backupPanelArrow.textContent = isOpen ? "▴" : "▾";
}

toggleBackupPanelBtn?.addEventListener("click", () => {
  setBackupPanelOpen(!backupPanel.classList.contains("open"));
});

document.getElementById("openSettingsBtn").onclick = () => {
  const conf = typeof readSupabaseConfig === "function" ? readSupabaseConfig() : JSON.parse(localStorage.getItem(SB_CONF_KEY) || "{}");
  const sbUrl = document.getElementById("sbUrl");
  const sbKey = document.getElementById("sbKey");
  const sbTable = document.getElementById("sbTable");
  if (sbUrl) sbUrl.value = conf.url || "";
  if (sbKey) sbKey.value = conf.key || "";
  if (sbTable) sbTable.value = conf.table || "engineer_weekly_schedules";
  setBackupPanelOpen(false);
  if (typeof bindSupabaseBackupUI === "function") bindSupabaseBackupUI();
  if (typeof renderEngList === "function") renderEngList();
  document.getElementById("settingsModal").classList.add("open");
};

document.getElementById("openSettingsBtnMobile")?.addEventListener("click", () => {
  document.getElementById("openSettingsBtn")?.click();
});

document.getElementById("saveSettingsBtn")?.addEventListener("click", async () => {
  await setMeta("engineers", engineers);
  await syncPersonJsonSilently(engineers.map((e) => e.name));
  if (typeof scheduleSupabaseAutoSave === "function") scheduleSupabaseAutoSave(toYMD(currentMonday), weekData);
  const btn = document.getElementById("saveSettingsBtn");
  const prevText = btn.textContent;
  btn.textContent = "저장됨";
  setTimeout(() => { btn.textContent = prevText; }, 900);
  await loadAndRender({ skipRemotePull: true });
});

document.getElementById("closeSettingsModal").onclick = () => document.getElementById("settingsModal").classList.remove("open");
document.getElementById("closeCellModal").onclick = () => document.getElementById("cellModal").classList.remove("open");
document.getElementById("closeMonthModal").onclick = () => document.getElementById("monthModal").classList.remove("open");
document.getElementById("closeCsvModal").onclick = () => document.getElementById("csvModal").classList.remove("open");

document.getElementById("saveAllPersonJsonBtn")?.addEventListener("click", async () => {
  if (typeof saveAllPersonJsonFiles === "function") await saveAllPersonJsonFiles();
});
document.getElementById("resetFolderHandleBtn")?.addEventListener("click", async () => {
  if (typeof clearSavedJsonDirHandle === "function") {
    await clearSavedJsonDirHandle();
    alert("저장 폴더 연결을 초기화했습니다.");
  }
});
document.getElementById("reconnectFolderBtn")?.addEventListener("click", async () => {
  if (typeof ensureJsonDirHandle === "function") await ensureJsonDirHandle(true, true);
});
document.getElementById("loadAllPersonJsonBtn")?.addEventListener("click", async () => {
  const rootHandle = typeof ensureJsonDirHandle === "function" ? await ensureJsonDirHandle(true) : null;
  if (!rootHandle) {
    document.getElementById("importFileInput")?.click();
    return;
  }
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
    await loadAndRender({ skipRemotePull: true });
    alert(`${count}명 인원의 ${rootHandle.name}/${JSON_SUBFOLDER}/이름.json을 불러왔습니다.`);
  } catch (err) {
    console.error(err);
    alert(`${rootHandle.name}/${JSON_SUBFOLDER} 폴더를 찾을 수 없거나 읽기에 실패했습니다.`);
  }
});
document.getElementById("exportJsonBtn")?.addEventListener("click", async () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ engineers, weeks: await getAllWeeksFromDB() }, null, 2)], { type: "application/json" })
  );
  a.download = `kr-iapi-schedule-backup-${toYMD(new Date())}.json`;
  a.click();
});
document.getElementById("importJsonBtn")?.addEventListener("click", () => {
  document.getElementById("importFileInput")?.click();
});
document.getElementById("importFileInput")?.addEventListener("change", async (e) => {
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
  await loadAndRender({ skipRemotePull: true });
  alert("JSON 복원이 완료되었습니다.");
  e.target.value = "";
});

function flashBtn(btn, cls = "copied") {
  if (!btn) return;
  btn.classList.add(cls);
  setTimeout(() => btn.classList.remove(cls), 700);
}

async function openMonthModal(engName, year, monthIndex) {
  monthModalEng = engName;
  monthModalYear = year;
  monthModalMonth = monthIndex;
  document.getElementById("monthModalBanner").textContent = `${formatSpacedName(engName)} · 월간 일정`;
  document.getElementById("monthModalTitle").textContent = `${year}년 ${monthIndex + 1}월`;
  document.getElementById("monthModal").classList.add("open");
}

function openCellModal(name, ymd, entry) {
  activeCell = { name, ymd };
  activeCellBL = (engineers.find((e) => e.name === name)?.bl) || "M&PC";
  document.getElementById("modalNameLabel").textContent = formatSpacedName(name);
  modalDates = { single: ymd, start: ymd, end: ymd, moveStart: ymd, moveEnd: ymd };
  syncModalDateTexts();
  modalLeaveType = extractLeaveType(entry);
  syncLeaveStatusBadge();
  taskInputEl.value = extractWorkNoteFromLegacy(entry);
  document.getElementById("locInput").value = entry.loc || "";
  document.getElementById("vehicleSelect").value = entry.vehicle || "";
  modalTripActive = Boolean(entry.trip);
  syncTripQuickBtn();
  document.getElementById("cellModal").classList.add("open");
  requestAnimationFrame(autoResizeTaskInput);
}

async function applyScheduleToTargets(names, dates, payload) {
  const weekMap = new Map();
  for (const ymd of dates) {
    const wk = toYMD(alignMonday(parseYMD(ymd)));
    if (!weekMap.has(wk)) weekMap.set(wk, structuredClone((await loadWeekFromDB(wk)) || {}));
    const d = weekMap.get(wk);
    for (const name of names) {
      if (!d[name]) d[name] = {};
      if (!payload) delete d[name][ymd];
      else d[name][ymd] = { ...payload };
    }
  }
  for (const [wk, d] of weekMap.entries()) {
    await saveWeekToDB(wk, d);
    if (typeof scheduleSupabaseAutoSave === "function") scheduleSupabaseAutoSave(wk, d);
  }
}

document.getElementById("saveCellBtn").onclick = async () => {
  if (!activeCell) return;
  const payload = buildSchedulePayload({
    wbs: document.getElementById("wbsSelect").value.trim(),
    projDesc: document.getElementById("projectNameDisplay").value.trim(),
    workNote: taskInputEl.value.trim(),
    loc: document.getElementById("locInput").value.trim(),
    vehicle: document.getElementById("vehicleSelect").value.trim(),
    trip: modalTripActive,
    leaveType: modalLeaveType
  });
  await applyScheduleToTargets([activeCell.name], [activeCell.ymd], payload);
  await syncPersonJsonSilently([activeCell.name]);
  document.getElementById("cellModal").classList.remove("open");
  await loadAndRender({ skipRemotePull: true });
};

(async function init() {
  applyViewMode(manualViewMode || resolveAutoViewMode(), false);
  currentMonday = alignMonday(new Date());
  await openDB();
  if (typeof initProjectLists === "function") await initProjectLists();
  const savedEng = await getMeta("engineers");
  engineers = Array.isArray(savedEng)
    ? savedEng.map(normalizeEngineerRecord)
    : structuredClone(DEFAULT_ENGINEERS).map(normalizeEngineerRecord);
  if (!Array.isArray(savedEng)) await setMeta("engineers", engineers);
  await autoLoadPersonJsonFiles();
  if (typeof bindSupabaseBackupUI === "function") bindSupabaseBackupUI();
  await loadAndRender({ skipRemotePull: false });
})();
