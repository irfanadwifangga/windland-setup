//! Reading Windows' notification database (SQLite, WAL mode, kept open by Windows).

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use chrono::{DateTime, SecondsFormat};
use rusqlite::types::ValueRef;
use rusqlite::{Connection, OpenFlags};

use super::{Notification, toast};

pub fn path() -> PathBuf {
    if let Ok(path) = std::env::var("WINDLAND_WPN_DB") {
        return path.into();
    }
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    Path::new(&local).join(r"Microsoft\Windows\Notifications\wpndatabase.db")
}

/// A private copy of the database in the temp folder, deleted when this value is dropped.
/// (RAII: the cleanup is tied to the value's lifetime, so no early `return` can skip it.)
struct TempCopy {
    dir: PathBuf,
}

impl Drop for TempCopy {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// Opens the live database read-only. If Windows' lock blocks that, reads a private copy of
/// db + wal + shm instead (the copy must outlive the connection, hence the returned guard).
fn open(path: &Path) -> Result<(Option<TempCopy>, Connection), String> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if let Ok(db) = Connection::open_with_flags(path, flags)
        && db.query_row("SELECT 1 FROM Notification LIMIT 1", [], |_| Ok(())).is_ok()
    {
        return Ok((None, db));
    }

    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let dir = std::env::temp_dir().join(format!("windland-wpn-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let guard = TempCopy { dir: dir.clone() };
    let copy = dir.join("wpn.db");
    std::fs::copy(path, &copy).map_err(|e| e.to_string())?;
    for suffix in ["-wal", "-shm"] {
        let from = PathBuf::from(format!("{}{suffix}", path.display()));
        if from.exists() {
            let to = PathBuf::from(format!("{}{suffix}", copy.display()));
            std::fs::copy(from, to).map_err(|e| e.to_string())?;
        }
    }
    let db = Connection::open_with_flags(&copy, flags).map_err(|e| e.to_string())?;
    Ok((Some(guard), db))
}

fn columns(db: &Connection, table: &str) -> Result<HashSet<String>, rusqlite::Error> {
    let mut statement = db.prepare(&format!("PRAGMA table_info({table})"))?;
    let names = statement.query_map([], |row| row.get::<_, String>("name"))?;
    names.collect()
}

/// Windows FILETIME (100 ns ticks since 1601-01-01) -> ISO instant with milliseconds.
pub fn filetime_to_iso(filetime: i64) -> Option<String> {
    let unix_ms = filetime / 10_000 - 11_644_473_600_000;
    DateTime::from_timestamp_millis(unix_ms).map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, true))
}

pub fn read(limit: usize) -> Result<Vec<Notification>, String> {
    read_from(&path(), limit)
}

fn read_from(path: &Path, limit: usize) -> Result<Vec<Notification>, String> {
    if !path.exists() {
        return Err("no-database".into());
    }
    // `_guard` deletes the temp copy at the end of this function. It comes first, so it is dropped
    // last: Windows does not delete a file that the connection still has open.
    let (_guard, db) = open(path)?;

    let notification = columns(&db, "Notification").map_err(|e| e.to_string())?;
    let handler = columns(&db, "NotificationHandler").map_err(|e| e.to_string())?;
    let needed = ["Id", "HandlerId", "Type", "Payload", "ArrivalTime"];
    if !needed.iter().all(|c| notification.contains(*c)) || !handler.contains("RecordId") || !handler.contains("PrimaryId") {
        return Err("unsupported-schema".into());
    }

    let mut statement = db
        .prepare(
            "SELECT n.Id, n.Payload, n.ArrivalTime, h.PrimaryId
             FROM Notification n LEFT JOIN NotificationHandler h ON h.RecordId = n.HandlerId
             WHERE n.Type = 'toast'
             ORDER BY n.ArrivalTime DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows = statement
        .query_map([(limit * 2) as i64], |row| {
            let id: i64 = row.get(0)?;
            // Payload is a BLOB on most PCs, TEXT on some: accept both.
            let xml = match row.get_ref(1)? {
                ValueRef::Blob(bytes) | ValueRef::Text(bytes) => toast::xml_from_bytes(bytes),
                _ => String::new(),
            };
            let arrival: Option<i64> = row.get(2)?;
            let app: Option<String> = row.get(3)?;
            Ok((id, xml, arrival, app))
        })
        .map_err(|e| e.to_string())?;

    let mut notifications = Vec::new();
    for row in rows {
        let (id, xml, arrival, app) = row.map_err(|e| e.to_string())?;
        let mut texts = toast::texts(&xml).into_iter();
        let title = texts.next().unwrap_or_default();
        let body = texts.collect::<Vec<_>>().join(" \u{b7} ");
        if title.is_empty() && body.is_empty() {
            continue;
        }
        notifications.push(Notification {
            id: id.to_string(),
            app: toast::app_name(app.as_deref()),
            app_id: app,
            launch: toast::launch_uri(&xml),
            title,
            body,
            time: arrival.and_then(filetime_to_iso),
            claude: None,
        });
        if notifications.len() == limit {
            break;
        }
    }
    Ok(notifications)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_filetime() {
        // 2026-12-29T10:00:00.123Z
        let unix_ms: i64 = 1_798_538_400_123;
        let filetime = (unix_ms + 11_644_473_600_000) * 10_000 + 4_567; // sub-ms ticks are dropped
        assert_eq!(filetime_to_iso(filetime).as_deref(), Some("2026-12-29T10:00:00.123Z"));
    }

    /// A throwaway database file with the same tables Windows uses.
    fn fake_database(name: &str, sql: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("windland-test-{name}-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(sql).unwrap();
        path
    }

    #[test]
    fn reads_a_database_with_the_windows_layout() {
        let path = fake_database(
            "layout",
            "CREATE TABLE NotificationHandler (RecordId INTEGER, PrimaryId TEXT);
             CREATE TABLE Notification (Id INTEGER, HandlerId INTEGER, Type TEXT, Payload BLOB, ArrivalTime INTEGER);
             INSERT INTO NotificationHandler VALUES (1, 'MSTeams_8wekyb3d8bbwe!MSTeams');
             INSERT INTO Notification VALUES (7, 1, 'toast', CAST('<toast><text>Hi</text><text>there</text><text>!</text></toast>' AS BLOB), 1);
             INSERT INTO Notification VALUES (8, 1, 'toast', CAST('<toast><text></text></toast>' AS BLOB), 2);
             INSERT INTO Notification VALUES (9, 1, 'badge', CAST('<badge/>' AS BLOB), 3);",
        );
        let found = read_from(&path, 20).unwrap();
        let _ = std::fs::remove_file(&path);

        assert_eq!(found.len(), 1, "the empty toast and the badge are skipped");
        assert_eq!(found[0].app, "MSTeams");
        assert_eq!(found[0].title, "Hi");
        assert_eq!(found[0].body, "there \u{b7} !");
    }

    #[test]
    fn refuses_an_unknown_layout_and_leaves_no_copy_behind() {
        let path = fake_database("schema", "CREATE TABLE Notification (Id INTEGER); CREATE TABLE NotificationHandler (X INTEGER);");
        let result = read_from(&path, 20); // from a copy, as there is nothing in it
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.unwrap_err(), "unsupported-schema");

        let ours = format!("windland-wpn-{}-", std::process::id());
        let left = std::fs::read_dir(std::env::temp_dir()).unwrap().flatten();
        assert_eq!(left.filter(|entry| entry.file_name().to_string_lossy().starts_with(&ours)).count(), 0);
    }
}
