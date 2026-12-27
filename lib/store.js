import { SAMPLE_ID, SAMPLE_VERSION, sampleHunt } from './sample.js';
import { cleanHunt } from './schema.js';

const HOUR = 3600000;
export const LIMITS = { huntsPerHour: 40, hunts: 400, runsPerHour: 600, runsPerHunt: 2000 };
const CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const secret = () => Array.from(random(24), (b) => b.toString(16).padStart(2, '0')).join('');
const code = () => Array.from(random(6), (b) => CODE[b % CODE.length]).join('');
async function hash(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Each database call commits on its own, so every change that matters is a
// single statement guarded by a revision number.
export function createStore(db, now = Date.now) {
  const one = async (sql, params = []) => (await db.query(sql, params))[0] ?? null;
  const count = async (sql, params) => (await one(sql, params)).n;

  const addVersion = (huntId, version, doc) =>
    db.exec('INSERT OR IGNORE INTO versions (hunt_id, version, doc) VALUES (?, ?, ?)', [huntId, version, JSON.stringify(doc)]);

  return {
    async init() {
      await db.exec(`CREATE TABLE IF NOT EXISTS hunts (
        id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, draft TEXT NOT NULL, rev INTEGER NOT NULL,
        live_version INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
      await db.exec(`CREATE TABLE IF NOT EXISTS versions (
        hunt_id TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (hunt_id, version))`);
      await db.exec(`CREATE TABLE IF NOT EXISTS runs (
        token_hash TEXT PRIMARY KEY, hunt_id TEXT NOT NULL, version INTEGER NOT NULL, nickname TEXT NOT NULL,
        practice INTEGER NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
      await db.exec('CREATE INDEX IF NOT EXISTS runs_by_hunt ON runs (hunt_id, updated_at)');
      const sample = cleanHunt(sampleHunt);
      await addVersion(SAMPLE_ID, SAMPLE_VERSION, sample);
      await db.exec(`INSERT INTO hunts (id, key_hash, draft, rev, live_version, created_at, updated_at)
        VALUES (?, 'none', ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET draft = excluded.draft, rev = excluded.rev, live_version = excluded.live_version
        WHERE hunts.rev < excluded.rev`, [SAMPLE_ID, JSON.stringify(sample), SAMPLE_VERSION, SAMPLE_VERSION, now(), now()]);
      await db.exec('DELETE FROM runs WHERE practice = 1 AND updated_at < ?', [now() - 7 * 24 * HOUR]);
    },

    async createHunt(doc) {
      const recent = await count('SELECT COUNT(*) AS n FROM hunts WHERE created_at > ?', [now() - HOUR]);
      const total = await count('SELECT COUNT(*) AS n FROM hunts');
      if (recent >= LIMITS.huntsPerHour || total >= LIMITS.hunts) return null;
      const key = secret();
      for (let attempt = 0; attempt < 5; attempt++) {
        const id = code();
        const { changes } = await db.exec(
          'INSERT OR IGNORE INTO hunts (id, key_hash, draft, rev, live_version, created_at, updated_at) VALUES (?, ?, ?, 1, NULL, ?, ?)',
          [id, await hash(key), JSON.stringify(doc), now(), now()]);
        if (changes) return { id, key };
      }
      return null;
    },

    async openStudio(id, key) {
      const row = await one('SELECT * FROM hunts WHERE id = ? AND key_hash = ?', [id, await hash(key || '')]);
      return row && { id: row.id, rev: row.rev, liveVersion: row.live_version, draft: JSON.parse(row.draft) };
    },
    async saveDraft(id, rev, doc) {
      const { changes } = await db.exec('UPDATE hunts SET draft = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?',
        [JSON.stringify(doc), now(), id, rev]);
      return changes ? rev + 1 : null;
    },
    async publish(id, rev, doc) {
      await addVersion(id, rev, doc);
      const { changes } = await db.exec('UPDATE hunts SET live_version = ?, updated_at = ? WHERE id = ? AND rev = ?', [rev, now(), id, rev]);
      if (!changes) return false;
      await db.exec(`DELETE FROM versions WHERE hunt_id = ? AND version < ?
        AND version NOT IN (SELECT version FROM runs WHERE hunt_id = ?)`, [id, rev, id]);
      return true;
    },
    async deleteHunt(id) {
      await db.exec('DELETE FROM hunts WHERE id = ?', [id]);
      await db.exec('DELETE FROM runs WHERE hunt_id = ?', [id]);
      await db.exec('DELETE FROM versions WHERE hunt_id = ?', [id]);
    },
    async players(id) {
      const rows = await db.query('SELECT nickname, state, updated_at FROM runs WHERE hunt_id = ? AND practice = 0 ORDER BY updated_at DESC LIMIT 50', [id]);
      return rows.map((r) => {
        const s = JSON.parse(r.state);
        return { nickname: r.nickname, solved: s.index, done: s.phase === 'done', updatedAt: r.updated_at };
      });
    },

    async liveHunt(id) {
      const row = await one('SELECT v.version, v.doc FROM hunts h JOIN versions v ON v.hunt_id = h.id AND v.version = h.live_version WHERE h.id = ?', [id]);
      return row && { version: row.version, doc: JSON.parse(row.doc) };
    },
    // Lets an organizer rehearse an unpublished draft.
    snapshot: addVersion,
    async createRun(huntId, version, nickname, practice, state) {
      const recent = await count('SELECT COUNT(*) AS n FROM runs WHERE created_at > ?', [now() - HOUR]);
      const total = await count('SELECT COUNT(*) AS n FROM runs WHERE hunt_id = ?', [huntId]);
      if (recent >= LIMITS.runsPerHour || total >= LIMITS.runsPerHunt) return null;
      const token = secret();
      await db.exec('INSERT INTO runs (token_hash, hunt_id, version, nickname, practice, state, rev, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
        [await hash(token), huntId, version, nickname, practice ? 1 : 0, JSON.stringify(state), now(), now()]);
      return token;
    },
    async getRun(token) {
      const row = await one('SELECT r.*, v.doc FROM runs r JOIN versions v ON v.hunt_id = r.hunt_id AND v.version = r.version WHERE r.token_hash = ?', [await hash(token || '')]);
      return row && {
        id: row.token_hash, huntId: row.hunt_id, nickname: row.nickname, practice: row.practice === 1,
        rev: row.rev, state: JSON.parse(row.state), hunt: JSON.parse(row.doc),
      };
    },
    async saveRun(run, state) {
      const { changes } = await db.exec('UPDATE runs SET state = ?, rev = rev + 1, updated_at = ? WHERE token_hash = ? AND rev = ?',
        [JSON.stringify(state), now(), run.id, run.rev]);
      return Boolean(changes);
    },
  };
}
