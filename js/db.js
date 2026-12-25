function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(STORE_WEEKS)) idb.createObjectStore(STORE_WEEKS, { keyPath: "weekStart" });
      if (!idb.objectStoreNames.contains(STORE_META)) idb.createObjectStore(STORE_META, { keyPath: "key" });
    };
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onerror = () => reject(req.error);
  });
}

function getMeta(key) {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_META, "readonly");
    const req = tx.objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => resolve(null);
  });
}

function setMeta(key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, "readwrite");
    tx.objectStore(STORE_META).put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function deleteMeta(key) {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_META, "readwrite");
    tx.objectStore(STORE_META).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function loadWeekFromDB(weekStart) {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_WEEKS, "readonly");
    const req = tx.objectStore(STORE_WEEKS).get(weekStart);
    req.onsuccess = () => resolve(req.result ? req.result.data : null);
    req.onerror = () => resolve(null);
  });
}

function saveWeekToDB(weekStart, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_WEEKS, "readwrite");
    tx.objectStore(STORE_WEEKS).put({ weekStart, data, updatedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function getAllWeeksFromDB() {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_WEEKS, "readonly");
    const req = tx.objectStore(STORE_WEEKS).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
}

function updateFolderHint(text) {
  const el = document.getElementById("folderStatusHint");
  if (el) el.innerHTML = text;
}

async function clearSavedJsonDirHandle() {
  jsonDirHandle = null;
  await deleteMeta("jsonDirHandle");
  updateFolderHint(`폴더 연결이 초기화되었습니다. 저장/불러오기 시 루트 폴더(<code>root</code>)를 다시 선택하면 <code>root/${JSON_SUBFOLDER}/이름.json</code>으로 저장됩니다.`);
}

async function verifyDirHandleExists(handle) {
  try {
    const it = handle.entries();
    await it.next();
    return true;
  } catch (err) {
    return false;
  }
}

async function ensureJsonDirHandle(requestPrompt = true, forcePick = false) {
  if (!forcePick && jsonDirHandle) {
    try {
      let perm = await jsonDirHandle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted" && requestPrompt) {
        perm = await jsonDirHandle.requestPermission({ mode: "readwrite" });
      }
      if (perm === "granted") {
        const exists = await verifyDirHandleExists(jsonDirHandle);
        if (exists) {
          updateFolderHint(`연결된 루트 폴더: <strong>${jsonDirHandle.name}</strong> → 저장 경로: <code>${jsonDirHandle.name}/${JSON_SUBFOLDER}/이름.json</code>`);
          return jsonDirHandle;
        }
        await clearSavedJsonDirHandle();
      }
    } catch (_) {
      await clearSavedJsonDirHandle();
    }
  }
  if (!requestPrompt || !window.showDirectoryPicker) return null;
  try {
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    jsonDirHandle = handle;
    await setMeta("jsonDirHandle", handle);
    updateFolderHint(`연결된 루트 폴더: <strong>${handle.name}</strong> → 저장 경로: <code>${handle.name}/${JSON_SUBFOLDER}/이름.json</code>`);
    return handle;
  } catch (_) {
    return null;
  }
}

async function getTargetJsonDir(rootHandle, create = true) {
  if (rootHandle.name === JSON_SUBFOLDER) return rootHandle;
  return await rootHandle.getDirectoryHandle(JSON_SUBFOLDER, { create });
}

async function buildSinglePersonPayload(engName) {
  const eng = engineers.find((e) => e.name === engName) || {
    name: engName,
    role: "Operation",
    bl: "M&PC",
    team: "Drive",
    isLm: false,
    lmNames: []
  };
  const allWeeks = await getAllWeeksFromDB();
  const schedules = {};
  const holidays = {};
  for (const w of allWeeks) {
    const d = w.data || {};
    if (d._holidays) for (const [ymd, label] of Object.entries(d._holidays)) holidays[ymd] = label;
    if (d[engName]) schedules[w.weekStart] = d[engName];
  }
  return {
    name: eng.name,
    role: eng.role || "Operation",
    bl: eng.bl,
    team: eng.team,
    isLm: Boolean(eng.isLm),
    lmNames: Array.isArray(eng.lmNames) ? eng.lmNames : [],
    schedules,
    holidays
  };
}

async function writePersonJsonToDir(targetDir, engName) {
  const payload = await buildSinglePersonPayload(engName);
  const fh = await targetDir.getFileHandle(`${engName}.json`, { create: true });
  const wr = await fh.createWritable();
  await wr.write(JSON.stringify(payload, null, 2));
  await wr.close();
}

async function syncPersonJsonSilently(names) {
  if (!jsonDirHandle || !Array.isArray(names) || !names.length) return;
  try {
    if ((await jsonDirHandle.queryPermission({ mode: "readwrite" })) !== "granted") return;
    if (!(await verifyDirHandleExists(jsonDirHandle))) {
      await clearSavedJsonDirHandle();
      return;
    }
    const targetDir = await getTargetJsonDir(jsonDirHandle, true);
    for (const engName of Array.from(new Set(names))) {
      await writePersonJsonToDir(targetDir, engName);
    }
  } catch (err) {
    console.warn("자동 JSON 덮어쓰기 건너뜀:", err);
  }
}

async function saveSinglePersonJson(engName, btnEl) {
  const rootHandle = await ensureJsonDirHandle(true);
  if (rootHandle) {
    try {
      const targetDir = await getTargetJsonDir(rootHandle, true);
      await writePersonJsonToDir(targetDir, engName);
    } catch (err) {
      console.error(err);
      await clearSavedJsonDirHandle();
      alert(`폴더 접근에 실패했습니다. 폴더 연결을 초기화했으니 다시 저장해 주세요.\n(${err.message || err})`);
      return;
    }
  } else {
    const payload = await buildSinglePersonPayload(engName);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    a.download = `${engName}.json`;
    a.click();
  }
  if (btnEl) {
    btnEl.classList.add("saved");
    setTimeout(() => btnEl.classList.remove("saved"), 1000);
  }
}

async function applyPersonPayload(payload) {
  if (!payload || !payload.name) return;
  const idx = engineers.findIndex((e) => e.name === payload.name);
  const meta = {
    name: payload.name,
    role: payload.role || "Operation",
    bl: payload.bl || "M&PC",
    team: payload.team || "Drive",
    isLm: Boolean(payload.isLm),
    lmNames: Array.isArray(payload.lmNames)
      ? payload.lmNames
      : (payload.lm ? [payload.lm] : [])
  };
  if (idx === -1) engineers.push(meta);
  else engineers[idx] = { ...engineers[idx], ...meta };
  const weekMap = new Map();
  for (const [ws, daysObj] of Object.entries(payload.schedules || {})) {
    const wk = toYMD(alignMonday(parseYMD(ws)));
    if (!weekMap.has(wk)) weekMap.set(wk, (await loadWeekFromDB(wk)) || {});
    weekMap.get(wk)[payload.name] = daysObj;
  }
  for (const [ymd, label] of Object.entries(payload.holidays || {})) {
    const wk = toYMD(alignMonday(parseYMD(ymd)));
    if (!weekMap.has(wk)) weekMap.set(wk, (await loadWeekFromDB(wk)) || {});
    const d = weekMap.get(wk);
    if (!d._holidays) d._holidays = {};
    d._holidays[ymd] = label;
  }
  for (const [wk, d] of weekMap.entries()) await saveWeekToDB(wk, d);
}

async function saveAllPersonJsonFiles() {
  const rootHandle = await ensureJsonDirHandle(true);
  if (rootHandle) {
    try {
      const targetDir = await getTargetJsonDir(rootHandle, true);
      for (const eng of engineers) {
        await writePersonJsonToDir(targetDir, eng.name);
      }
      alert(`${engineers.length}명 인원의 ${rootHandle.name}/${JSON_SUBFOLDER}/이름.json 저장이 완료되었습니다.`);
    } catch (err) {
      console.error(err);
      await clearSavedJsonDirHandle();
      alert(`폴더 접근에 실패했습니다. 폴더 연결을 초기화했으니 다시 저장해 주세요.\n(${err.message || err})`);
    }
  } else {
    for (const eng of engineers) {
      const payload = await buildSinglePersonPayload(eng.name);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      a.download = `${eng.name}.json`;
      a.click();
    }
    alert(`${engineers.length}명 인원의 JSON 파일 다운로드가 완료되었습니다.`);
  }
}

async function autoLoadPersonJsonFiles() {
  let count = 0;
  const savedHandle = await getMeta("jsonDirHandle");
  if (savedHandle) {
    jsonDirHandle = savedHandle;
    try {
      if ((await jsonDirHandle.queryPermission({ mode: "readwrite" })) === "granted") {
        const exists = await verifyDirHandleExists(jsonDirHandle);
        if (!exists) {
          await clearSavedJsonDirHandle();
        } else {
          updateFolderHint(`연결된 루트 폴더: <strong>${jsonDirHandle.name}</strong> → 저장 경로: <code>${jsonDirHandle.name}/${JSON_SUBFOLDER}/이름.json</code>`);
          const targetDir = await getTargetJsonDir(jsonDirHandle, false);
          for await (const [name, entry] of targetDir.entries()) {
            if (entry.kind === "file" && name.endsWith(".json")) {
              await applyPersonPayload(JSON.parse(await (await entry.getFile()).text()));
              count++;
            }
          }
          if (count > 0) await setMeta("engineers", engineers);
          return count;
        }
      }
    } catch (_) {}
  }
  if (location.protocol !== "file:") {
    for (const eng of engineers) {
      try {
        const res = await fetch(`./${JSON_SUBFOLDER}/${encodeURIComponent(eng.name)}.json`, { cache: "no-store" });
        if (res.ok) {
          await applyPersonPayload(await res.json());
          count++;
        }
      } catch (_) {}
    }
  }
  return count;
}

function getSbConf() {
  const conf = {
    url: document.getElementById("sbUrl").value.trim().replace(/\/+$/, ""),
    key: document.getElementById("sbKey").value.trim(),
    table: document.getElementById("sbTable").value.trim() || "engineer_weekly_schedules"
  };
  localStorage.setItem(SB_CONF_KEY, JSON.stringify(conf));
  return conf;
}
