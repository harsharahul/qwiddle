import { SAMPLE_ID, SAMPLE_VERSION, sampleHunt } from './sample.js';
import { cleanHunt } from './schema.js';
import { code, hash, secret } from './crypto.js';

export const HOUR = 3600000;
export const DAY = 24 * HOUR;
const SCHEMA = '2';

// Backstops for the whole site. Per-visitor limits are in worker.js.
export const SITE = { huntsPerHour: 100, hunts: 1000, gamesPerHour: 3000, gamesPerHunt: 3000, storageBytes: 14 * 1048576, versionBytes: 96 * 1024 };
// How long things are kept without activity.
export const KEEP = { blankDraft: 2 * DAY, draft: 30 * DAY, game: 30 * DAY, unplayedGame: 2 * DAY, practiceGame: DAY, address: 7 * DAY, usage: 90 * DAY };
// Shares of the storage allowance. Hunts stop first, then new games, then visitor
// activity, so spam cannot stop players and the rest is kept for saved progress
// and admin logins.
const ROOM = { hunts: 0.7, games: 1, activity: 1.15 };
const MAX_REPORTS = 25;
const MAX_EVENTS = 5000;
const VISITORS_A_DAY = 3000;
export const MODES = ['open', 'no-hunts', 'locked'];

const TABLES = [
  `hunts (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, draft TEXT NOT NULL, rev INTEGER NOT NULL,
    live_version INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  'versions (hunt_id TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (hunt_id, version))',
  `runs (token_hash TEXT PRIMARY KEY, hunt_id TEXT NOT NULL, version INTEGER NOT NULL, nickname TEXT NOT NULL,
    practice INTEGER NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  'meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'limits (bucket TEXT NOT NULL, address TEXT NOT NULL, slot INTEGER NOT NULL, n INTEGER NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (bucket, address, slot))',
  `visitors (address TEXT NOT NULL, day INTEGER NOT NULL, country TEXT NOT NULL, games INTEGER NOT NULL DEFAULT 0, hunts INTEGER NOT NULL DEFAULT 0,
    reports INTEGER NOT NULL DEFAULT 0, refused INTEGER NOT NULL DEFAULT 0, failed_logins INTEGER NOT NULL DEFAULT 0, last_seen INTEGER NOT NULL, PRIMARY KEY (address, day))`,
  `usage (day INTEGER PRIMARY KEY, games INTEGER NOT NULL DEFAULT 0, finished INTEGER NOT NULL DEFAULT 0, hunts INTEGER NOT NULL DEFAULT 0,
    reports INTEGER NOT NULL DEFAULT 0, refused INTEGER NOT NULL DEFAULT 0, failed_logins INTEGER NOT NULL DEFAULT 0)`,
  'events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, address TEXT NOT NULL, detail TEXT NOT NULL)',
  'rules (address TEXT PRIMARY KEY, action TEXT NOT NULL, created_at INTEGER NOT NULL, until INTEGER)',
  'reports (id INTEGER PRIMARY KEY, hunt_id TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL, address TEXT NOT NULL, at INTEGER NOT NULL)',
  'hidden (hunt_id TEXT PRIMARY KEY, at INTEGER NOT NULL)',
  'admin_sessions (token_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)',
  'admin_devices (code TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)',
];
const INDEXES = ['runs_by_hunt ON runs (hunt_id, updated_at)', 'runs_by_created ON runs (created_at)', 'reports_by_hunt ON reports (hunt_id)', 'visitors_by_day ON visitors (day)'];
const UNPLAYED = "json_extract(state, '$.index') = 0 AND json_extract(state, '$.phase') = 'clue'";
const VISITOR_COUNTS = ['games', 'hunts', 'reports', 'refused', 'failed_logins'];

// Each database call commits on its own, so every change that matters is a
// single statement guarded by a revision number or a condition.
export function createStore(db, { now = Date.now, site = {} } = {}) {
  const limits = { ...SITE, ...site };
  const one = async (sql, params = []) => (await db.query(sql, params))[0] ?? null;
  const count = async (sql, params) => (await one(sql, params)).n;
  const today = () => Math.floor(now() / DAY);

  async function usedBytes() {
    const r = await one('SELECT (SELECT page_count FROM pragma_page_count()) AS pages, (SELECT freelist_count FROM pragma_freelist_count()) AS free, (SELECT page_size FROM pragma_page_size()) AS size');
    return (r.pages - r.free) * r.size;
  }
  const hasRoom = async (use) => (await usedBytes()) < limits.storageBytes * ROOM[use];

  async function addVersion(huntId, version, doc) {
    await db.exec('INSERT OR IGNORE INTO versions (hunt_id, version, doc) VALUES (?, ?, ?)', [huntId, version, JSON.stringify(doc)]);
  }
  // Keeps the live copy, the newest copy, and older copies while they fit the
  // allowance. Games on a dropped copy end with it.
  async function trimVersions(huntId) {
    await db.exec(`DELETE FROM versions WHERE hunt_id = ? AND version < (SELECT MAX(version) FROM versions WHERE hunt_id = ?)
      AND version IS NOT (SELECT live_version FROM hunts WHERE id = ?) AND version NOT IN (SELECT version FROM runs WHERE hunt_id = ?)`, [huntId, huntId, huntId, huntId]);
    const rows = await db.query(`SELECT version, octet_length(doc) AS size, version = (SELECT live_version FROM hunts WHERE id = ?) AS live
      FROM versions WHERE hunt_id = ? ORDER BY version DESC`, [huntId, huntId]);
    let used = rows.filter((r, i) => r.live || i === 0).reduce((sum, r) => sum + r.size, 0);
    for (const row of rows.slice(1)) {
      if (row.live) continue;
      used += row.size;
      if (used <= limits.versionBytes) continue;
      await db.exec('DELETE FROM runs WHERE hunt_id = ? AND version = ?', [huntId, row.version]);
      await db.exec('DELETE FROM versions WHERE hunt_id = ? AND version = ?', [huntId, row.version]);
    }
  }

  async function init() {
    for (const table of TABLES) await db.exec('CREATE TABLE IF NOT EXISTS ' + table);
    for (const index of INDEXES) await db.exec('CREATE INDEX IF NOT EXISTS ' + index);
    const sample = cleanHunt(sampleHunt);
    await addVersion(SAMPLE_ID, SAMPLE_VERSION, sample);
    await db.exec(`INSERT INTO hunts (id, key_hash, draft, rev, live_version, created_at, updated_at)
      VALUES (?, 'none', ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET draft = excluded.draft, rev = excluded.rev, live_version = excluded.live_version
      WHERE hunts.rev < excluded.rev`, [SAMPLE_ID, JSON.stringify(sample), SAMPLE_VERSION, SAMPLE_VERSION, now(), now()]);
    await db.exec("INSERT OR IGNORE INTO meta (key, value) VALUES ('mode', 'open'), ('cleaned_at', '0')");
    await db.exec("INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [SCHEMA + '.' + SAMPLE_VERSION]);
  }
  const readGate = (address) => one(`SELECT (SELECT value FROM meta WHERE key = 'schema') AS schema, (SELECT value FROM meta WHERE key = 'mode') AS mode,
    (SELECT value FROM meta WHERE key = 'cleaned_at') AS cleaned, (SELECT action FROM rules WHERE address = ? AND (until IS NULL OR until > ?)) AS action`, [address, now()]);

  const store = {
    init,
    usedBytes,
    hasRoom,

    // One query decides whether a request may continue. It also sets up the
    // database on first use and starts the hourly clean-up.
    async gate(address) {
      let row = null;
      try { row = await readGate(address); } catch (error) { if (!/no such table/i.test(String(error))) throw error; }
      if (row?.schema !== SCHEMA + '.' + SAMPLE_VERSION) { await init(); row = await readGate(address); }
      if (Number(row.cleaned) < now() - HOUR) {
        const { changes } = await db.exec("UPDATE meta SET value = ? WHERE key = 'cleaned_at' AND value = ?", [String(now()), row.cleaned]);
        if (changes) await store.clean();
      }
      return { mode: row.mode, blocked: row.action === 'block', trusted: row.action === 'trust' };
    },

    async clean() {
      const t = now();
      const steps = [
        // Addresses are personal data, so they go first and never wait for the rest.
        ['DELETE FROM visitors WHERE day <= ?', Math.floor((t - KEEP.address) / DAY)],
        ['DELETE FROM events WHERE at < ?', t - KEEP.address],
        ["UPDATE reports SET address = '' WHERE address <> '' AND at < ?", t - KEEP.address],
        ['DELETE FROM limits WHERE expires_at < ?', t],
        ['DELETE FROM rules WHERE until < ?', t],
        ['DELETE FROM admin_sessions WHERE expires_at < ?', t],
        ['DELETE FROM admin_devices WHERE expires_at < ?', t],
        ['DELETE FROM usage WHERE day < ?', Math.floor((t - KEEP.usage) / DAY)],
        ["DELETE FROM hunts WHERE live_version IS NULL AND updated_at < CASE json_array_length(draft, '$.checkpoints') WHEN 0 THEN ? ELSE ? END", t - KEEP.blankDraft, t - KEEP.draft],
        ['DELETE FROM runs WHERE updated_at < ? OR (practice = 1 AND updated_at < ?) OR (updated_at < ? AND ' + UNPLAYED + ')', t - KEEP.game, t - KEEP.practiceGame, t - KEEP.unplayedGame],
        ['DELETE FROM runs WHERE hunt_id NOT IN (SELECT id FROM hunts)'],
        ['DELETE FROM versions WHERE hunt_id NOT IN (SELECT id FROM hunts)'],
        [`DELETE FROM versions WHERE version IS NOT (SELECT live_version FROM hunts WHERE id = versions.hunt_id)
          AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.hunt_id = versions.hunt_id AND runs.version = versions.version)`],
        ['DELETE FROM reports WHERE hunt_id NOT IN (SELECT id FROM hunts)'],
        ['DELETE FROM hidden WHERE hunt_id NOT IN (SELECT id FROM hunts)'],
      ];
      for (const [sql, ...params] of steps) {
        try { await db.exec(sql, params); } catch (error) { console.error('Clean-up step failed', error); }
      }
    },

    // Counts one use and says whether it is allowed. The first refusal in a
    // period is reported once, so a flood cannot fill the log.
    async take(bucket, address, limit, periodMs) {
      const slot = Math.floor(now() / periodMs);
      const { changes } = await db.exec(`INSERT INTO limits (bucket, address, slot, n, expires_at) VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (bucket, address, slot) DO UPDATE SET n = n + 1 WHERE n <= ?`, [bucket, address, slot, (slot + 1) * periodMs, limit]);
      if (!changes) return { ok: false, first: false };
      const n = await count('SELECT n FROM limits WHERE bucket = ? AND address = ? AND slot = ?', [bucket, address, slot]);
      return { ok: n <= limit, first: n > limit };
    },
    // Keeps a bounded history. A failure here never fails the visitor's request.
    async record(visitor, field, kind, detail = '') {
      try {
        if (VISITOR_COUNTS.includes(field)) {
          const add = (address, always) => db.exec(`INSERT INTO visitors (address, day, country, ${field}, last_seen) SELECT ?, ?, ?, 1, ?
            WHERE ? OR EXISTS (SELECT 1 FROM visitors WHERE address = ? AND day = ?) OR (SELECT COUNT(*) FROM visitors WHERE day = ?) < ?
            ON CONFLICT (address, day) DO UPDATE SET ${field} = ${field} + 1, last_seen = excluded.last_seen, country = excluded.country`,
          [address, today(), address === visitor.address ? visitor.country : '', now(), always ? 1 : 0, address, today(), today(), VISITORS_A_DAY]);
          // Past the daily allowance, everyone else is counted together.
          const { changes } = await hasRoom('activity') ? await add(visitor.address, false) : { changes: 0 };
          if (!changes) await add('other', true);
          await store.countUsage(field);
        }
        if (!kind) return;
        const { lastId } = await db.exec('INSERT INTO events (at, kind, address, detail) VALUES (?, ?, ?, ?)', [now(), kind, visitor.address, String(detail).slice(0, 120)]);
        // Visitors cannot push admin actions out of the log.
        await db.exec("DELETE FROM events WHERE id <= ? AND kind NOT LIKE 'admin.%' AND kind <> 'login.ok'", [lastId - MAX_EVENTS]);
      } catch (error) { console.error('Activity was not recorded', error); }
    },
    async countUsage(field) {
      if (![...VISITOR_COUNTS, 'finished'].includes(field)) throw new Error('Unknown usage field');
      await db.exec(`INSERT INTO usage (day, ${field}) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET ${field} = ${field} + 1`, [today()]);
    },

    async createHunt(doc) {
      const recent = await count('SELECT COUNT(*) AS n FROM hunts WHERE created_at > ?', [now() - HOUR]);
      const total = await count('SELECT COUNT(*) AS n FROM hunts');
      if (recent >= limits.huntsPerHour || total >= limits.hunts) return null;
      const key = secret();
      for (let attempt = 0; attempt < 5; attempt++) {
        const id = code(6);
        const { changes } = await db.exec(
          'INSERT OR IGNORE INTO hunts (id, key_hash, draft, rev, live_version, created_at, updated_at) VALUES (?, ?, ?, 1, NULL, ?, ?)',
          [id, await hash(key), JSON.stringify(doc), now(), now()]);
        if (changes) return { id, key };
      }
      return null;
    },
    async openStudio(id, key) {
      const row = await one('SELECT h.*, x.hunt_id IS NOT NULL AS hidden FROM hunts h LEFT JOIN hidden x ON x.hunt_id = h.id WHERE h.id = ? AND h.key_hash = ?', [id, await hash(key || '')]);
      return row && { id: row.id, rev: row.rev, liveVersion: row.live_version, hidden: row.hidden === 1, draft: JSON.parse(row.draft) };
    },
    async saveDraft(id, rev, doc) {
      if (!Number.isInteger(rev)) return null;
      const text = JSON.stringify(doc);
      // When space is short, a save may shrink a hunt but not grow it.
      const { changes } = await db.exec('UPDATE hunts SET draft = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ? AND (? OR octet_length(draft) >= octet_length(?))',
        [text, now(), id, rev, await hasRoom('hunts') ? 1 : 0, text]);
      if (changes) return rev + 1;
      return (await one('SELECT rev FROM hunts WHERE id = ?', [id]))?.rev === rev ? 'full' : null;
    },
    async publish(id, rev, doc) {
      if (!await hasRoom('hunts')) return 'full';
      await addVersion(id, rev, doc);
      const { changes } = await db.exec('UPDATE hunts SET live_version = ?, updated_at = ? WHERE id = ? AND rev = ?', [rev, now(), id, rev]);
      await trimVersions(id);
      return changes ? 'ok' : 'stale';
    },
    async deleteHunt(id) {
      await db.exec('DELETE FROM hunts WHERE id = ?', [id]);
      for (const table of ['runs', 'versions', 'reports', 'hidden']) await db.exec(`DELETE FROM ${table} WHERE hunt_id = ?`, [id]);
    },
    async players(id) {
      const rows = await db.query('SELECT nickname, state, updated_at FROM runs WHERE hunt_id = ? AND practice = 0 ORDER BY updated_at DESC LIMIT 50', [id]);
      return rows.map((r) => {
        const s = JSON.parse(r.state);
        return { nickname: r.nickname, solved: s.index, done: s.phase === 'done', updatedAt: r.updated_at };
      });
    },

    async liveHunt(id) {
      const row = await one(`SELECT v.version, v.doc FROM hunts h JOIN versions v ON v.hunt_id = h.id AND v.version = h.live_version
        WHERE h.id = ? AND NOT EXISTS (SELECT 1 FROM hidden WHERE hunt_id = h.id)`, [id]);
      return row && { version: row.version, doc: JSON.parse(row.doc) };
    },
    async canStartGame(huntId, trusted) {
      const recent = await count('SELECT COUNT(*) AS n FROM runs WHERE created_at > ?', [now() - HOUR]);
      if (recent >= limits.gamesPerHour && !trusted) return false;
      const total = await count('SELECT COUNT(*) AS n FROM runs WHERE hunt_id = ?', [huntId]);
      if (total < limits.gamesPerHunt) return true;
      // A full hunt gives up games that were started and never played.
      const { changes } = await db.exec(`DELETE FROM runs WHERE token_hash IN (SELECT token_hash FROM runs
        WHERE hunt_id = ? AND updated_at < ? AND (practice = 1 OR (${UNPLAYED})) ORDER BY updated_at LIMIT 100)`, [huntId, now() - HOUR / 2]);
      return changes > 0;
    },
    // Lets an organizer rehearse an unpublished draft. Call canStartGame first.
    async snapshot(id, rev, doc) { await addVersion(id, rev, doc); await trimVersions(id); },
    async createRun(huntId, version, nickname, practice, state) {
      const token = secret();
      const { changes } = await db.exec(`INSERT INTO runs (token_hash, hunt_id, version, nickname, practice, state, rev, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, 1, ?, ? WHERE EXISTS (SELECT 1 FROM versions WHERE hunt_id = ? AND version = ?)`,
      [await hash(token), huntId, version, nickname, practice ? 1 : 0, JSON.stringify(state), now(), now(), huntId, version]);
      return changes ? token : null;
    },
    async getRun(token) {
      const row = await one(`SELECT r.*, v.doc, EXISTS (SELECT 1 FROM hidden WHERE hunt_id = r.hunt_id) AS hidden
        FROM runs r JOIN versions v ON v.hunt_id = r.hunt_id AND v.version = r.version WHERE r.token_hash = ?`, [await hash(token || '')]);
      return row && {
        id: row.token_hash, huntId: row.hunt_id, nickname: row.nickname, practice: row.practice === 1, hidden: row.hidden === 1,
        rev: row.rev, state: JSON.parse(row.state), hunt: JSON.parse(row.doc),
      };
    },
    async saveRun(run, state) {
      const { changes } = await db.exec('UPDATE runs SET state = ?, rev = rev + 1, updated_at = ? WHERE token_hash = ? AND rev = ?',
        [JSON.stringify(state), now(), run.id, run.rev]);
      return Boolean(changes);
    },

    async report(huntId, reason, note, address) {
      // One report for each address, so one visitor cannot use up the space.
      await db.exec(`INSERT INTO reports (hunt_id, reason, note, address, at) SELECT ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM reports WHERE hunt_id = ? AND address = ?) AND (SELECT COUNT(*) FROM reports WHERE hunt_id = ?) < ?`,
      [huntId, reason, note, address, now(), huntId, address, huntId, MAX_REPORTS]);
    },
  };
  return store;
}
