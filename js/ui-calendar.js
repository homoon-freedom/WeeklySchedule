function formatSpacedName(name) {
  return String(name || "").trim().split("").join(" ");
}

function blClass(bl) {
  return bl === "M&PC" ? "bl-MPC" : bl === "PP&F" ? "bl-PPF" : "bl-MM";
}

function parseYMD(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function toYMD(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function enumerateYMD(sYMD, eYMD) {
  const s = parseYMD(sYMD);
  const e = parseYMD(eYMD);
  if (s > e) return null;
  const list = [];
  for (let cur = new Date(s); cur <= e; cur = addDays(cur, 1)) {
    list.push(toYMD(cur));
  }
  return list;
}

function alignMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  d.setHours(0, 0, 0, 0);
  return d;
}

function getISOWeek(date) {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  tmp.setUTCDate(tmp.getUTCDate() + 4 - (tmp.getUTCDay() || 7));
  return Math.ceil((((tmp - new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7);
}

function getWeekOfMonth(date) {
  return Math.floor((date.getDate() - 1 + ((new Date(date.getFullYear(), date.getMonth(), 1).getDay() + 6) % 7)) / 7) + 1;
}

function isNonWorkingHolidayOrWeekend(ymd, weekHolidaysMap) {
  const d = parseYMD(ymd);
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return true;
  if (HOLIDAYS_2027[ymd]) return true;
  if (weekHolidaysMap && weekHolidaysMap[ymd]) return true;
  return false;
}

const calBackdrop = document.getElementById("uiCalendarBackdrop");
const calPopover = document.getElementById("uiCalendarPopover");
const calTitle = document.getElementById("uiCalTitle");
const calDays = document.getElementById("uiCalDays");

let calState = {
  anchorBtn: null,
  selectedYMD: toYMD(new Date()),
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
  onSelect: null
};

function closeCalendarPopover() {
  calPopover.classList.remove("open");
  calBackdrop.classList.remove("open");
  if (calState.anchorBtn) calState.anchorBtn.classList.remove("open");
  calState.anchorBtn = null;
  calState.onSelect = null;
}

function renderCalendarPopover() {
  const { viewYear, viewMonth, selectedYMD } = calState;
  calTitle.textContent = `${viewYear}년 ${viewMonth + 1}월`;
  calDays.innerHTML = "";
  const start = alignMonday(new Date(viewYear, viewMonth, 1));
  const todayYMD = toYMD(new Date());
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    const ymd = toYMD(d);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ui-cal-day";
    btn.textContent = String(d.getDate());
    const dow = d.getDay();
    if (d.getMonth() !== viewMonth) btn.classList.add("outside");
    if (dow === 6) btn.classList.add("sat");
    if (dow === 0 || HOLIDAYS_2027[ymd]) btn.classList.add("hol");
    if (ymd === todayYMD) btn.classList.add("today");
    if (ymd === selectedYMD) btn.classList.add("selected");
    btn.addEventListener("click", async () => {
      const cb = calState.onSelect;
      closeCalendarPopover();
      if (cb) await cb(ymd);
    });
    calDays.appendChild(btn);
  }
}

function openCalendarPopover({ anchorBtn, initialYMD, onSelect }) {
  const alreadyOpen = calPopover.classList.contains("open") && calState.anchorBtn === anchorBtn;
  closeCalendarPopover();
  if (alreadyOpen) return;
  const base = parseYMD(initialYMD || toYMD(currentMonday));
  calState = { anchorBtn, selectedYMD: toYMD(base), viewYear: base.getFullYear(), viewMonth: base.getMonth(), onSelect };
  renderCalendarPopover();
  const rect = anchorBtn.getBoundingClientRect();
  calPopover.style.left = `${Math.min(window.innerWidth - 324, Math.max(12, rect.left))}px`;
  calPopover.style.top = `${window.innerHeight - rect.bottom - 12 >= 334 ? rect.bottom + 6 : Math.max(12, rect.top - 340)}px`;
  anchorBtn.classList.add("open");
  calBackdrop.classList.add("open");
  calPopover.classList.add("open");
}

document.getElementById("uiCalPrevBtn").onclick = () => {
  const d = new Date(calState.viewYear, calState.viewMonth - 1, 1);
  calState.viewYear = d.getFullYear();
  calState.viewMonth = d.getMonth();
  renderCalendarPopover();
};
document.getElementById("uiCalNextBtn").onclick = () => {
  const d = new Date(calState.viewYear, calState.viewMonth + 1, 1);
  calState.viewYear = d.getFullYear();
  calState.viewMonth = d.getMonth();
  renderCalendarPopover();
};
document.getElementById("uiCalTodayBtn").onclick = async () => {
  const cb = calState.onSelect;
  closeCalendarPopover();
  if (cb) await cb(toYMD(new Date()));
};
document.getElementById("uiCalCloseBtn").onclick = closeCalendarPopover;
calBackdrop.addEventListener("click", closeCalendarPopover);
