const SB_AUTO_SYNC_KEY = "KR_IAPI_SB_AUTO_SYNC";

/* 여기에 본인의 Supabase Project URL과 Anon Key를 입력하세요. */
const SUPABASE_DEFAULT_CONFIG = {
  url: "https://ocghxynajjbkpbyljxzg.supabase.co/rest/v1/",
key:"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9jZ2h4eW5hampia3BieWxqeHpnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2OTg4MTksImV4cCI6MjA5MTI3NDgxOX0.weaiOCV0UMjsfSmEI_WU_0L4qJUOGRrtoWEwPKN26is",
  table: "engineer_weekly_schedules",
  metaTable: "schedule_app_meta"
};

let sbAutoSaveTimer = null;

function isPlaceholderSupabaseValue(val) {
  const s = String(val || "").trim();
  return !s || s.includes("YOUR-PROJECT-REF") || s.includes("YOUR_SUPABASE_ANON_KEY");
}

function readSupabaseConfig() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SB_CONF_KEY) || "{}");
  } catch (_) {
    saved = {};
  }

  const domUrl = document.getElementById("sbUrl")?.value.trim();
  const domKey = document.getElementById("sbKey")?.value.trim();
  const domTable = document.getElementById("sbTable")?.value.trim();

  const rawUrl = domUrl || saved.url || (!isPlaceholderSupabaseValue(SUPABASE_DEFAULT_CONFIG.url) ? SUPABASE_DEFAULT_CONFIG.url : "");
  const rawKey = domKey || saved.key || (!isPlaceholderSupabaseValue(SUPABASE_DEFAULT_CONFIG.key) ? SUPABASE_DEFAULT_CONFIG.key : "");
  const rawTable = domTable || saved.table || SUPABASE_DEFAULT_CONFIG.table || "engineer_weekly_schedules";

  const conf = {
    url: String(rawUrl || "").replace(/\/+$/, ""),
    key: String(rawKey || ""),
    table: String(rawTable || "engineer_weekly_schedules"),
    metaTable: SUPABASE_DEFAULT_CONFIG.metaTable || "schedule_app_meta"
  };

  if (conf.url || conf.key) {
    localStorage.setItem(SB_CONF_KEY, JSON.stringify({
      url: conf.url,
      key: conf.key,
      table: conf.table
    }));
  }
  return conf;
}

function hasValidSupabaseConfig() {
  const { url, key } = readSupabaseConfig();
  return Boolean(url && key && !isPlaceholderSupabaseValue(url) && !isPlaceholderSupabaseValue(key));
}

function getSupabaseHeaders(key, extra = {}) {
  return {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...extra
  };
}

async function saveWeekToSupabase(weekStart = toYMD(currentMonday), data = weekData) {
  const { url, key, table } = readSupabaseConfig();
  if (!hasValidSupabaseConfig()) throw new Error("Supabase Project URL과 Anon Key를 설정하세요.");

  const res = await fetch(`${url}/rest/v1/${table}?on_conflict=week_start`, {
    method: "POST",
    headers: getSupabaseHeaders(key, { Prefer: "resolution=merge-duplicates,return=representation" }),
    body: JSON.stringify([{
      week_start: weekStart,
      schedule_json: data || {},
      updated_at: new Date().toISOString()
    }])
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Supabase 저장 실패 (${res.status}): ${errText || res.statusText}`);
  }
  return await res.json();
}

async function loadWeekFromSupabase(weekStart = toYMD(currentMonday)) {
  const { url, key, table } = readSupabaseConfig();
  if (!hasValidSupabaseConfig()) return null;

  const res = await fetch(
    `${url}/rest/v1/${table}?week_start=eq.${encodeURIComponent(weekStart)}&select=schedule_json,updated_at`,
    { headers: getSupabaseHeaders(key), cache: "no-store" }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Supabase 불러오기 실패 (${res.status}): ${errText || res.statusText}`);
  }

  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  return {
    data: rows[0].schedule_json || {},
    updatedAt: rows[0].updated_at || ""
  };
}

async function saveEngineersMetaToSupabase(list = engineers) {
  const { url, key, metaTable } = readSupabaseConfig();
  if (!hasValidSupabaseConfig()) throw new Error("Supabase Project URL과 Anon Key를 설정하세요.");

  const res = await fetch(`${url}/rest/v1/${metaTable}?on_conflict=meta_key`, {
    method: "POST",
    headers: getSupabaseHeaders(key, { Prefer: "resolution=merge-duplicates" }),
    body: JSON.stringify([{
      meta_key: "engineers",
      meta_value: list || [],
      updated_at: new Date().toISOString()
    }])
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`인원 메타 저장 실패 (${res.status}): ${errText || res.statusText}`);
  }
}

async function loadEngineersMetaFromSupabase() {
  const { url, key, metaTable } = readSupabaseConfig();
  if (!hasValidSupabaseConfig()) return null;

  const res = await fetch(
    `${url}/rest/v1/${metaTable}?meta_key=eq.engineers&select=meta_value,updated_at`,
    { headers: getSupabaseHeaders(key), cache: "no-store" }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows?.[0]?.meta_value) ? rows[0].meta_value : null;
}

function isSupabaseAutoSyncEnabled() {
  const raw = localStorage.getItem(SB_AUTO_SYNC_KEY);
  if (raw === null) return true; // 기본값: 자동 동기화 ON
  return raw === "1";
}

async function syncCurrentStateToSupabase({ silent = false, weekStart = null, data = null } = {}) {
  if (!hasValidSupabaseConfig()) {
    if (!silent) alert("Supabase Project URL과 Anon Key를 먼저 입력하세요.");
    return;
  }
  try {
    const ws = weekStart || toYMD(currentMonday);
    const payload = data !== null ? data : weekData;
    await saveWeekToSupabase(ws, payload);
    await saveEngineersMetaToSupabase(engineers);
    if (!silent) alert("Supabase에 주간 일정 및 인원 설정을 저장했습니다.");
  } catch (err) {
    console.error(err);
    if (!silent) alert(err.message || "Supabase 저장 중 오류가 발생했습니다.");
  }
}

function scheduleSupabaseAutoSave(weekStart = null, data = null) {
  if (!isSupabaseAutoSyncEnabled() || !hasValidSupabaseConfig()) return;
  const ws = weekStart || toYMD(currentMonday);
  const snapshot = structuredClone(data !== null ? data : weekData);
  clearTimeout(sbAutoSaveTimer);
  sbAutoSaveTimer = setTimeout(() => {
    syncCurrentStateToSupabase({ silent: true, weekStart: ws, data: snapshot });
  }, 400);
}

async function autoPullWeekAndMetaFromSupabase(weekStart = toYMD(currentMonday)) {
  if (!isSupabaseAutoSyncEnabled() || !hasValidSupabaseConfig()) return false;
  try {
    const remoteEng = await loadEngineersMetaFromSupabase();
    if (Array.isArray(remoteEng) && remoteEng.length) {
      engineers = remoteEng.map(normalizeEngineerRecord);
      await setMeta("engineers", engineers);
    }

    const remoteWeek = await loadWeekFromSupabase(weekStart);
    if (remoteWeek && remoteWeek.data && Object.keys(remoteWeek.data).length > 0) {
      await saveWeekToDB(weekStart, remoteWeek.data);
      weekData = remoteWeek.data;
      return true;
    }
    return Boolean(Array.isArray(remoteEng) && remoteEng.length);
  } catch (err) {
    console.warn("Supabase 자동 불러오기 건너뜀:", err);
    return false;
  }
}

function bindSupabaseBackupUI() {
  const conf = readSupabaseConfig();
  const sbUrlEl = document.getElementById("sbUrl");
  const sbKeyEl = document.getElementById("sbKey");
  const sbTableEl = document.getElementById("sbTable");
  if (sbUrlEl && !sbUrlEl.value) sbUrlEl.value = conf.url || "";
  if (sbKeyEl && !sbKeyEl.value) sbKeyEl.value = conf.key || "";
  if (sbTableEl && !sbTableEl.value) sbTableEl.value = conf.table || "engineer_weekly_schedules";

  const panel = document.querySelector(".sb-sub-box");
  if (panel && !document.getElementById("sbAutoSyncToggle")) {
    const row = document.createElement("div");
    row.className = "field";
    row.style.marginTop = "10px";
    row.innerHTML = `
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
        <input type="checkbox" id="sbAutoSyncToggle" ${isSupabaseAutoSyncEnabled() ? "checked" : ""} />
        <span>자동 저장 및 자동 불러오기 사용 (Supabase)</span>
      </label>
    `;
    panel.appendChild(row);

    document.getElementById("sbAutoSyncToggle").addEventListener("change", (e) => {
      localStorage.setItem(SB_AUTO_SYNC_KEY, e.target.checked ? "1" : "0");
    });
  }

  const persistInputConfig = () => readSupabaseConfig();
  sbUrlEl?.addEventListener("change", persistInputConfig);
  sbKeyEl?.addEventListener("change", persistInputConfig);
  sbTableEl?.addEventListener("change", persistInputConfig);

  const pushBtn = document.getElementById("pushSbBtn");
  const pullBtn = document.getElementById("pullSbBtn");

  if (pushBtn) {
    pushBtn.onclick = async () => {
      pushBtn.disabled = true;
      try {
        await syncCurrentStateToSupabase({ silent: false });
      } finally {
        pushBtn.disabled = false;
      }
    };
  }

  if (pullBtn) {
    pullBtn.onclick = async () => {
      pullBtn.disabled = true;
      try {
        const ws = toYMD(currentMonday);
        const remoteWeek = await loadWeekFromSupabase(ws);
        const remoteEng = await loadEngineersMetaFromSupabase();

        if (Array.isArray(remoteEng) && remoteEng.length) {
          engineers = remoteEng.map(normalizeEngineerRecord);
          await setMeta("engineers", engineers);
        }
        if (remoteWeek && remoteWeek.data) {
          await saveWeekToDB(ws, remoteWeek.data);
        }
        await loadAndRender({ skipRemotePull: true });
        alert(remoteWeek || remoteEng ? "Supabase에서 데이터를 불러왔습니다." : "해당 주간 데이터가 없습니다.");
      } catch (err) {
        console.error(err);
        alert(err.message || "Supabase 불러오기 중 오류가 발생했습니다.");
      } finally {
        pullBtn.disabled = false;
      }
    };
  }
}

document.addEventListener("DOMContentLoaded", bindSupabaseBackupUI);
