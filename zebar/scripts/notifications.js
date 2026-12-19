// @bun
// scripts-src/notifications.ts
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, rmSync, watch } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
var LIMIT = 20;
var localAppData = process.env.LOCALAPPDATA ?? "";
var dbPath = process.env.WINDLAND_WPN_DB ?? join(localAppData, "Microsoft", "Windows", "Notifications", "wpndatabase.db");
var filetimeToMs = (ft) => Number(BigInt(ft) / 10000n) - 11644473600000;
function print(value) {
  process.stdout.write(JSON.stringify(value));
  process.exit(0);
}
function open() {
  try {
    const db = new Database(dbPath, { readonly: true });
    db.query("SELECT 1 FROM Notification LIMIT 1").get();
    return { db, cleanup: () => db.close() };
  } catch {
    const dir = mkdtempSync(join(tmpdir(), "windland-wpn-"));
    const copy = join(dir, "wpn.db");
    copyFileSync(dbPath, copy);
    for (const suffix of ["-wal", "-shm"]) {
      if (existsSync(dbPath + suffix))
        copyFileSync(dbPath + suffix, copy + suffix);
    }
    const db = new Database(copy, { readonly: true });
    return {
      db,
      cleanup: () => {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    };
  }
}
function columns(db, table) {
  const rows = db.query(`PRAGMA table_info(${table})`).all();
  return new Set(rows.map((r) => r.name));
}
var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(text) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === "#")
      return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  }).trim();
}
function xmlOf(payload) {
  if (!payload)
    return "";
  return typeof payload === "string" ? payload : new TextDecoder().decode(payload);
}
function launchUriOf(xml) {
  const toast = xml.match(/<toast\b[^>]*>/i)?.[0];
  if (!toast || !/activationType\s*=\s*"protocol"/i.test(toast))
    return null;
  const launch = toast.match(/\blaunch\s*=\s*"([^"]*)"/i)?.[1];
  return launch ? decode(launch) : null;
}
function textsOf(xml) {
  const texts = [];
  for (const match of xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)) {
    const value = decode(match[1]);
    if (value)
      texts.push(value);
  }
  return texts;
}
function appName(id) {
  if (!id)
    return "App";
  const known = {
    "microsoft.windows.explorer": "File Explorer",
    "windows.systemtoast.securityandmaintenance": "Keamanan Windows",
    chrome: "Chrome"
  };
  const lower = id.toLowerCase();
  if (known[lower])
    return known[lower];
  let name = id.split("!")[0].split("_")[0];
  if (name.includes("\\"))
    name = name.split("\\").pop().replace(/\.exe$/i, "");
  const parts = name.split(".");
  name = parts.length > 1 ? parts[parts.length - 1] : name;
  return name || id;
}
function read() {
  if (!existsSync(dbPath))
    return { ok: false, error: "no-database" };
  const { db, cleanup } = open();
  try {
    const n = columns(db, "Notification");
    const h = columns(db, "NotificationHandler");
    const needed = ["Id", "HandlerId", "Type", "Payload", "ArrivalTime"];
    if (!needed.every((c) => n.has(c)) || !h.has("RecordId") || !h.has("PrimaryId")) {
      return { ok: false, error: "unsupported-schema" };
    }
    const rows = db.query(`SELECT n.Id AS id, n.Payload AS payload, n.ArrivalTime AS arrival, h.PrimaryId AS app
         FROM Notification n LEFT JOIN NotificationHandler h ON h.RecordId = n.HandlerId
         WHERE n.Type = 'toast'
         ORDER BY n.ArrivalTime DESC
         LIMIT ${LIMIT * 2}`).all();
    const notifications = rows.map((row) => {
      const xml = xmlOf(row.payload);
      const [title = "", ...body] = textsOf(xml);
      return {
        id: String(row.id),
        app: appName(row.app),
        appId: row.app,
        launch: launchUriOf(xml),
        title,
        body: body.join(" \xB7 "),
        time: row.arrival ? new Date(filetimeToMs(row.arrival)).toISOString() : null
      };
    }).filter((item) => item.title || item.body).slice(0, LIMIT);
    return { ok: true, notifications };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    cleanup();
  }
}
function watchForever() {
  let last = "";
  const emit = () => {
    const line = JSON.stringify(read());
    if (line === last)
      return;
    last = line;
    process.stdout.write(line + `
`);
  };
  let timer;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(emit, 250);
  };
  emit();
  try {
    watch(dirname(dbPath), soon);
  } catch {}
  setInterval(emit, 5000);
  process.stdin.on("end", () => process.exit(0));
  process.stdin.on("close", () => process.exit(0));
  process.stdin.resume();
  const parent = process.ppid;
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      process.exit(0);
    }
  }, 5000);
}
var action = process.argv[2];
if (action === "watch")
  watchForever();
else if (action === "list")
  print(read());
else
  print({ ok: false, error: "unknown action" });
