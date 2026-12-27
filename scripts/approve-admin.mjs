// Approves an admin device on your own server:
//   npm run approve-admin -- ABCD-2345-WXYZ
// It opens the database file directly, so it needs access to the machine.
import { databasePath } from './server.mjs';
import { openDatabase } from './local-db.mjs';
import { createStore } from '../dist/lib/store.js';
import { createAdminStore } from '../dist/lib/admin-store.js';

const code = process.argv[2];
if (!code) {
  console.error('Usage: npm run approve-admin -- CODE');
  process.exit(1);
}
const db = openDatabase(databasePath());
const approved = await createAdminStore(db, createStore(db)).approveDevice(code);
db.close();
console.log(approved ? 'Approved. The waiting page shows the new password within a few seconds.' : 'Codes have 12 letters and numbers. Copy the whole code from the page.');
process.exit(approved ? 0 : 1);
