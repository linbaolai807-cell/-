import Database from 'better-sqlite3';
const db = new Database('data/database.sqlite');

// Check task status
const tasks = db.prepare('SELECT id, status, errorMessage FROM tasks').all();
console.log('Tasks:');
tasks.forEach(t => console.log(`  ${t.status}: ${t.errorMessage || 'no error'}`));

// Reset all to pending
const r = db.prepare("UPDATE tasks SET status = 'pending', errorType = '', errorMessage = '', screenshotPath = '', completedAt = NULL").run();
console.log(`\nReset ${r.changes} tasks to pending`);

db.close();
