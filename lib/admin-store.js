import { SAMPLE_ID } from './sample.js';
import { code, hash, secret, toCode } from './crypto.js';
import { DAY, HOUR, MODES } from './store.js';

const SESSION_MS = 12 * HOUR;
const APPROVAL_MS = 10 * 60000;
const CODE_LENGTH = 12;
const letters = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const deviceCode = async (key) => toCode(await hash('device:' + key), CODE_LENGTH);

// Everything the admin dashboard reads or changes.
export function createAdminStore(db, store, { now = Date.now, storageBytes } = {}) {
  const one = async (sql, params = []) => (await db.query(sql, params))[0] ?? null;
  const today = () => Math.floor(now() / DAY);

  // Opens a session only if the password hash is current at that moment, so a
  // login cannot outlive a password that is being replaced.
  async function openSession(passwordHash) {
    const token = secret();
    const { changes } = await db.exec("INSERT INTO admin_sessions (token_hash, created_at, expires_at) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM meta WHERE key = 'admin_hash' AND value = ?)",
      [await hash(token), now(), now() + SESSION_MS, passwordHash]);
    return changes ? { token, seconds: SESSION_MS / 1000 } : null;
  }

  return {
    // A new device keeps a secret and shows a code worked out from it. Nothing is
    // stored until the owner approves the code through a channel only they
    // control, so strangers have no queue to fill.
    async newDevice() {
      const key = secret();
      return { secret: key, code: await deviceCode(key) };
    },
    async approveDevice(value) {
      const wanted = letters(value);
      if (wanted.length !== CODE_LENGTH) return false;
      await db.exec('INSERT INTO admin_devices (code, expires_at) VALUES (?, ?) ON CONFLICT (code) DO UPDATE SET expires_at = excluded.expires_at', [wanted, now() + APPROVAL_MS]);
      return true;
    },
    // Sets a fresh generated password and ends every other session.
    async claimDevice(value) {
      if (!/^[0-9a-f]{48}$/.test(String(value || ''))) return { status: 'waiting' };
      const wanted = await deviceCode(value);
      if (!await one('SELECT 1 AS ok FROM admin_devices WHERE code = ? AND expires_at > ?', [wanted, now()])) return { status: 'waiting' };
      const { changes } = await db.exec('DELETE FROM admin_devices WHERE code = ? AND expires_at > ?', [wanted, now()]);
      if (!changes) return { status: 'waiting' };
      // 25 characters from 31 symbols is about 123 random bits, so one fast hash is enough.
      const password = code(25).match(/.{5}/g).join('-');
      const stored = await hash(letters(password));
      await db.exec("INSERT INTO meta (key, value) VALUES ('admin_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [stored]);
      await db.exec('DELETE FROM admin_sessions');
      return { status: 'approved', password, session: await openSession(stored) };
    },
    login: async (password) => openSession(await hash(letters(password))),
    async hasSession(token) {
      return Boolean(token && await one('SELECT 1 AS ok FROM admin_sessions WHERE token_hash = ? AND expires_at > ?', [await hash(token), now()]));
    },
    logout: async (token) => db.exec('DELETE FROM admin_sessions WHERE token_hash = ?', [await hash(token || '')]),
    logoutAll: () => db.exec('DELETE FROM admin_sessions'),

    async overview() {
      const totals = await one(`SELECT (SELECT COUNT(*) FROM hunts) AS hunts, (SELECT COUNT(*) FROM hunts WHERE live_version IS NOT NULL) AS live,
        (SELECT COUNT(*) FROM hidden) AS hidden, (SELECT COUNT(*) FROM reports) AS reports,
        (SELECT COUNT(*) FROM runs WHERE practice = 0 AND updated_at > ?) AS activeGames, (SELECT value FROM meta WHERE key = 'mode') AS mode`, [now() - DAY]);
      const rows = await db.query('SELECT * FROM usage WHERE day > ? ORDER BY day', [today() - 14]);
      const days = Array.from({ length: 14 }, (_, i) => {
        const day = today() - 13 + i;
        const r = rows.find((x) => x.day === day);
        return { date: new Date(day * DAY).toISOString().slice(0, 10), games: r?.games ?? 0, finished: r?.finished ?? 0, hunts: r?.hunts ?? 0, reports: r?.reports ?? 0, refused: r?.refused ?? 0, failedLogins: r?.failed_logins ?? 0 };
      });
      return { ...totals, days, storage: { used: await store.usedBytes(), limit: storageBytes } };
    },
    async visitors() {
      return db.query(`SELECT v.address, MAX(v.country) AS country, SUM(v.games) AS games, SUM(v.hunts) AS hunts, SUM(v.reports) AS reports, SUM(v.refused) AS refused,
        SUM(v.failed_logins) AS failedLogins, MAX(v.last_seen) AS lastSeen, (SELECT action FROM rules r WHERE r.address = v.address AND (r.until IS NULL OR r.until > ?)) AS rule
        FROM visitors v GROUP BY v.address ORDER BY lastSeen DESC LIMIT 200`, [now()]);
    },
    events: () => db.query('SELECT at, kind, address, detail FROM events ORDER BY id DESC LIMIT 100'),
    rules: () => db.query('SELECT address, action, created_at AS createdAt, until FROM rules WHERE until IS NULL OR until > ? ORDER BY created_at DESC LIMIT 200', [now()]),
    async setRule(address, action, hours) {
      if (!action) return db.exec('DELETE FROM rules WHERE address = ?', [address]);
      return db.exec(`INSERT INTO rules (address, action, created_at, until) VALUES (?, ?, ?, ?)
        ON CONFLICT (address) DO UPDATE SET action = excluded.action, created_at = excluded.created_at, until = excluded.until`, [address, action, now(), hours ? now() + hours * HOUR : null]);
    },
    async setMode(mode) {
      if (!MODES.includes(mode)) return false;
      await db.exec("UPDATE meta SET value = ? WHERE key = 'mode'", [mode]);
      return true;
    },

    async hunts(find) {
      const rows = await db.query(`SELECT h.id, json_extract(h.draft, '$.title') AS title, h.live_version IS NOT NULL AS live, h.created_at AS createdAt, h.updated_at AS updatedAt,
        EXISTS (SELECT 1 FROM hidden WHERE hunt_id = h.id) AS hidden, (SELECT COUNT(*) FROM reports WHERE hunt_id = h.id) AS reports,
        (SELECT COUNT(*) FROM runs WHERE hunt_id = h.id AND practice = 0) AS games
        FROM hunts h WHERE ? = '' OR h.id = ? ORDER BY reports DESC, h.updated_at DESC LIMIT 100`, [find, find]);
      return rows.map((r) => ({ ...r, live: r.live === 1, hidden: r.hidden === 1, sample: r.id === SAMPLE_ID }));
    },
    async hunt(id) {
      const row = await one('SELECT h.draft, v.doc FROM hunts h LEFT JOIN versions v ON v.hunt_id = h.id AND v.version = h.live_version WHERE h.id = ?', [id]);
      if (!row) return null;
      const reports = await db.query('SELECT reason, note, address, at FROM reports WHERE hunt_id = ? ORDER BY id DESC', [id]);
      return { id, live: row.doc ? JSON.parse(row.doc) : null, draft: JSON.parse(row.draft), reports };
    },
    async setHidden(id, hidden) {
      if (!hidden) return db.exec('DELETE FROM hidden WHERE hunt_id = ?', [id]);
      return db.exec('INSERT OR IGNORE INTO hidden (hunt_id, at) SELECT id, ? FROM hunts WHERE id = ?', [now(), id]);
    },
    clearReports: (id) => db.exec('DELETE FROM reports WHERE hunt_id = ?', [id]),
  };
}
