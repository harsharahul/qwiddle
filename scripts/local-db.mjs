import { DatabaseSync } from 'node:sqlite';

// Same query/exec shape as the Docklets env.DB, backed by a local file.
export function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 3000');
  return {
    async query(sql, params = []) { return db.prepare(sql).all(...params).map((row) => ({ ...row })); },
    async exec(sql, params = []) {
      const { changes, lastInsertRowid } = db.prepare(sql).run(...params);
      return { changes: Number(changes), lastId: Number(lastInsertRowid) };
    },
    close: () => db.close(),
  };
}
