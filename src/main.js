const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs   = require('fs');

// ── Base de datos (sql.js — WebAssembly, sin compilación nativa) ───────────────
let db;
let dbPath;
let SQL; // instancia del engine — se inicializa una sola vez

async function initDB() {
  const initSqlJs = require('sql.js');

  const wasmPath = path.join(
    app.getAppPath(),
    'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'
  );

  // Guardar la instancia para reutilizarla en restore (evita recompilar el WASM)
  SQL = await initSqlJs({ locateFile: () => wasmPath });

  const userDataPath = app.getPath('userData');
  dbPath = path.join(userDataPath, 'contabilidad.db');

  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      type      TEXT    NOT NULL,
      category  TEXT    NOT NULL,
      amount    REAL    NOT NULL,
      date      TEXT    NOT NULL,
      desc      TEXT    DEFAULT '',
      created   TEXT    DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS categories (
      id     INTEGER PRIMARY KEY AUTOINCREMENT,
      type   TEXT NOT NULL,
      name   TEXT NOT NULL,
      bucket TEXT DEFAULT 'sin asignar',
      UNIQUE(type, name)
    );
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Migración: agregar columna bucket si no existe (bases de datos existentes)
  try { db.run('ALTER TABLE categories ADD COLUMN bucket TEXT DEFAULT "sin asignar"'); } catch(e) {}

  // Configuración por defecto del plan de ahorro
  db.run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', ['plan_pct', JSON.stringify({nec:50,sav:30,des:20})]);

  const defaultCats = [
    ['ingreso','Salario'],['ingreso','Freelance'],['ingreso','Alquiler recibido'],
    ['ingreso','Inversiones'],['ingreso','Otros ingresos'],
    ['egreso','Alimentación','nec'],['egreso','Vivienda','nec'],['egreso','Transporte','nec'],
    ['egreso','Salud','nec'],['egreso','Educación','nec'],['egreso','Entretenimiento','des'],
    ['egreso','Ropa','des'],['egreso','Servicios','nec'],['egreso','Otros egresos','sin asignar'],
  ];
  defaultCats.forEach(([t, n, b]) =>
    db.run('INSERT OR IGNORE INTO categories (type, name, bucket) VALUES (?, ?, ?)', [t, n, b || 'sin asignar'])
  );
  persist();
}

function persist() {
  const data = db.export();
  fs.writeFileSync(dbPath, Buffer.from(data));
}

function query(sql, params = []) {
  const stmt = db.prepare(sql);
  const rows = [];
  stmt.bind(params);
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

// run() para operaciones individuales — persiste a disco cada vez (uso normal)
function run(sql, params = []) {
  db.run(sql, params);
  persist();
  return db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0][0];
}

// runNoSync() para operaciones dentro de una transacción manual — NO persiste
function runNoSync(sql, params = []) {
  db.run(sql, params);
  return db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0][0];
}

// ── Ventana principal ──────────────────────────────────────────────────────────
function createWindow() {
  const win = new BrowserWindow({
    width: 1100, height: 720, minWidth: 900, minHeight: 600,
    title: 'Contabilidad del Hogar',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.setMenuBarVisibility(false);
}

app.whenReady().then(async () => {
  try {
    await initDB();
    createWindow();
  } catch (err) {
    console.error('Error iniciando la base de datos:', err);
    app.quit();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC Handlers ───────────────────────────────────────────────────────────────
ipcMain.handle('tx:getAll', () =>
  query('SELECT * FROM transactions ORDER BY date DESC, id DESC')
);
ipcMain.handle('tx:getByMonth', (_, year, month) => {
  const from = `${year}-${String(month).padStart(2,'0')}-01`;
  const to   = `${year}-${String(month).padStart(2,'0')}-31`;
  return query('SELECT * FROM transactions WHERE date >= ? AND date <= ? ORDER BY date DESC', [from, to]);
});
ipcMain.handle('tx:add', (_, tx) => {
  const id = run(
    'INSERT INTO transactions (type, category, amount, date, desc) VALUES (?,?,?,?,?)',
    [tx.type, tx.category, tx.amount, tx.date, tx.desc || '']
  );
  return query('SELECT * FROM transactions WHERE id = ?', [id])[0];
});
ipcMain.handle('tx:delete', (_, id) => { run('DELETE FROM transactions WHERE id = ?', [id]); return { ok: true }; });
ipcMain.handle('tx:update', (_, tx) => {
  run('UPDATE transactions SET type=?, category=?, amount=?, date=?, desc=? WHERE id=?',
    [tx.type, tx.category, tx.amount, tx.date, tx.desc || '', tx.id]);
  return query('SELECT * FROM transactions WHERE id = ?', [tx.id])[0];
});
ipcMain.handle('cats:getAll', () => query('SELECT * FROM categories ORDER BY type, name'));
ipcMain.handle('cats:add', (_, type, name) => { run('INSERT OR IGNORE INTO categories (type, name) VALUES (?,?)', [type, name]); return { ok: true }; });
ipcMain.handle('cats:delete', (_, id) => { run('DELETE FROM categories WHERE id = ?', [id]); return { ok: true }; });
ipcMain.handle('cats:setBucket', (_, id, bucket) => {
  run('UPDATE categories SET bucket=? WHERE id=?', [bucket, id]);
  return { ok: true };
});

// Settings (plan de ahorro)
ipcMain.handle('settings:get', (_, key) => {
  const row = query('SELECT value FROM settings WHERE key=?', [key]);
  return row.length ? JSON.parse(row[0].value) : null;
});
ipcMain.handle('settings:set', (_, key, value) => {
  run('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)', [key, JSON.stringify(value)]);
  return { ok: true };
});
ipcMain.handle('stats:monthly', () => query(`
  SELECT strftime('%Y-%m', date) AS month, type, SUM(amount) AS total
  FROM transactions GROUP BY month, type ORDER BY month
`));
ipcMain.handle('stats:byCategory', (_, type) => query(
  'SELECT category, SUM(amount) AS total FROM transactions WHERE type = ? GROUP BY category ORDER BY total DESC',
  [type]
));

// ── Importar desde Excel (.xlsx / .xlsm) ───────────────────────────────────────
ipcMain.handle('import:excel', async (_, { year, mode }) => {
  // 1. Elegir archivo
  const { filePaths } = await dialog.showOpenDialog({
    title: 'Seleccionar archivo Excel',
    filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }],
    properties: ['openFile'],
  });
  if (!filePaths || filePaths.length === 0) return { cancelled: true };

  const filePath = filePaths[0];

  // 2. Leer con SheetJS (JS puro, sin compilación nativa)
  let workbook;
  try {
    const XLSX = require('xlsx');
    const buf  = fs.readFileSync(filePath);
    workbook   = XLSX.read(buf, { type: 'buffer', cellDates: false });
  } catch (e) {
    return { ok: false, error: `No se pudo leer el archivo: ${e.message}` };
  }

  // 3. Buscar la hoja de datos
  const sheetName =
    workbook.SheetNames.find(s => /^datos$/i.test(s)) ||
    workbook.SheetNames[0];

  const ws   = workbook.Sheets[sheetName];
  const rows = require('xlsx').utils.sheet_to_json(ws, { header: 1, defval: null });

  // 4. Encontrar fila de encabezados
  const MONTH_MAP = {
    enero:1,febrero:2,marzo:3,abril:4,mayo:5,junio:6,
    julio:7,agosto:8,septiembre:9,octubre:10,noviembre:11,diciembre:12
  };

  let headerRow = -1;
  let colTipo, colCat, colConcepto, colDia, colMes, colValor;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const tipoIdx = r.findIndex(c => String(c||'').trim().toLowerCase() === 'tipo');
    if (tipoIdx >= 0) {
      headerRow   = i;
      colTipo     = tipoIdx;
      colCat      = r.findIndex(c => String(c||'').trim().toLowerCase() === 'categoría' || String(c||'').trim().toLowerCase() === 'categoria');
      colConcepto = r.findIndex(c => String(c||'').trim().toLowerCase() === 'concepto');
      colDia      = r.findIndex(c => String(c||'').trim().toLowerCase() === 'día' || String(c||'').trim().toLowerCase() === 'dia');
      colMes      = r.findIndex(c => String(c||'').trim().toLowerCase() === 'mes');
      colValor    = r.findIndex(c => String(c||'').trim().toLowerCase() === 'valor');
      break;
    }
  }

  if (headerRow < 0) {
    return { ok: false, error: 'No se encontró la fila de encabezados (Tipo, Categoría, Mes, Valor) en el archivo.' };
  }

  // 5. Parsear filas de datos
  const parsed = [];
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r    = rows[i];
    const tipo = String(r[colTipo] || '').trim();
    if (tipo !== 'Ingreso' && tipo !== 'Egreso') continue;

    const cat      = String(r[colCat]      || '').trim();
    const concepto = String(r[colConcepto] || '').trim();
    const dia      = parseInt(r[colDia])   || 1;
    const mesStr   = String(r[colMes]      || '').trim().toLowerCase();
    const valor    = parseFloat(r[colValor]);

    if (!cat || !mesStr || isNaN(valor) || valor <= 0) continue;

    const mesNum = MONTH_MAP[mesStr];
    if (!mesNum) continue;

    const dateStr = `${year}-${String(mesNum).padStart(2,'0')}-${String(dia).padStart(2,'0')}`;
    const typeDB  = tipo === 'Ingreso' ? 'ingreso' : 'egreso';

    parsed.push({ type: typeDB, category: cat, amount: valor, date: dateStr, desc: concepto });
  }

  if (parsed.length === 0) {
    return { ok: false, error: 'No se encontraron transacciones válidas en el archivo.' };
  }

  // 6. Pre-cargar duplicados existentes en memoria (modo skip)
  //    Una sola query en vez de N queries dentro del loop
  let existingSet = new Set();
  if (mode === 'skip') {
    const existing = query(
      `SELECT date, category, amount, type FROM transactions
       WHERE date >= ? AND date <= ?`,
      [`${year}-01-01`, `${year}-12-31`]
    );
    existing.forEach(r => {
      existingSet.add(`${r.date}|${r.category}|${r.amount}|${r.type}`);
    });
  }

  // 7. Todo dentro de una sola transacción SQLite → un solo persist() al final
  db.run('BEGIN TRANSACTION');
  try {
    if (mode === 'replace') {
      db.run(
        `DELETE FROM transactions WHERE date >= ? AND date <= ?`,
        [`${year}-01-01`, `${year}-12-31`]
      );
    }

    let inserted = 0;
    let skipped  = 0;
    const newCats = new Set();

    for (const tx of parsed) {
      if (mode === 'skip') {
        const key = `${tx.date}|${tx.category}|${tx.amount}|${tx.type}`;
        if (existingSet.has(key)) { skipped++; continue; }
      }
      db.run(
        'INSERT INTO transactions (type, category, amount, date, desc) VALUES (?,?,?,?,?)',
        [tx.type, tx.category, tx.amount, tx.date, tx.desc]
      );
      newCats.add(`${tx.type}|||${tx.category}`);
      inserted++;
    }

    // Registrar categorías nuevas (también dentro de la transacción)
    for (const key of newCats) {
      const [type, name] = key.split('|||');
      db.run('INSERT OR IGNORE INTO categories (type, name) VALUES (?,?)', [type, name]);
    }

    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    return { ok: false, error: `Error al insertar datos: ${e.message}` };
  }

  // Un único persist() al final de toda la importación
  persist();

  const totalAfter = query('SELECT COUNT(*) AS c FROM transactions')[0]?.c ?? 0;
  return { ok: true, inserted: parsed.filter((_,i) => i < parsed.length).length,
           skipped: 0, total: parsed.length, totalInDB: totalAfter };
});

ipcMain.handle('export:csv', async () => {
  const { filePath } = await dialog.showSaveDialog({
    title: 'Exportar a CSV',
    defaultPath: `contabilidad_${new Date().toISOString().slice(0,10)}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (!filePath) return { ok: false };
  const rows = query('SELECT * FROM transactions ORDER BY date DESC');
  const header = 'ID,Tipo,Categoría,Monto,Fecha,Descripción\n';
  const body   = rows.map(r => `${r.id},"${r.type}","${r.category}",${r.amount},"${r.date}","${r.desc}"`).join('\n');
  fs.writeFileSync(filePath, '\ufeff' + header + body, 'utf8');
  shell.showItemInFolder(filePath);
  return { ok: true };
});

// ── Backup & Restauración ──────────────────────────────────────────────────────

function getAutoBackupDir() {
  const dir = path.join(app.getPath('userData'), 'backups');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function buildBackupFilename(label = '') {
  const ts  = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const sfx = label ? `_${label.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `backup_${ts}${sfx}.db`;
}

ipcMain.handle('backup:create', async () => {
  const { filePath } = await dialog.showSaveDialog({
    title: 'Guardar copia de seguridad',
    defaultPath: buildBackupFilename(),
    filters: [{ name: 'Base de datos SQLite', extensions: ['db'] }],
  });
  if (!filePath) return { cancelled: true };
  try {
    fs.copyFileSync(dbPath, filePath);
    return { ok: true, filePath };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('backup:auto', async () => {
  try {
    const dir  = getAutoBackupDir();
    const dest = path.join(dir, buildBackupFilename('auto'));
    fs.copyFileSync(dbPath, dest);
    _pruneAutoBackups(dir, 10);
    return { ok: true, filePath: dest };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Restaurar con picker de archivo
ipcMain.handle('backup:restore', async () => {
  const { filePaths } = await dialog.showOpenDialog({
    title: 'Seleccionar copia de seguridad',
    filters: [{ name: 'Base de datos SQLite', extensions: ['db'] }],
    properties: ['openFile'],
  });
  if (!filePaths || filePaths.length === 0) return { cancelled: true };
  return _doRestore(filePaths[0]);
});

// Restaurar desde path del listado
ipcMain.handle('backup:restoreFromPath', async (_, srcPath) => {
  return _doRestore(srcPath);
});

// Lógica de restauración compartida — reutiliza SQL ya inicializado
async function _doRestore(srcPath) {
  try {
    if (!fs.existsSync(srcPath)) return { ok: false, error: 'El archivo no existe.' };

    // Validar SQLite
    const magic = Buffer.alloc(16);
    const fd    = fs.openSync(srcPath, 'r');
    fs.readSync(fd, magic, 0, 16, 0);
    fs.closeSync(fd);
    if (!magic.toString('utf8').startsWith('SQLite format 3')) {
      return { ok: false, error: 'El archivo no es una base de datos SQLite válida.' };
    }

    // Copia de seguridad de la BD actual antes de restaurar
    const safeguard = path.join(
      getAutoBackupDir(),
      `antes_restauracion_${new Date().toISOString().replace(/[:.]/g,'-').slice(0,19)}.db`
    );
    fs.copyFileSync(dbPath, safeguard);

    // Copiar y recargar — reutilizamos la instancia SQL ya compilada (sin recompilar WASM)
    fs.copyFileSync(srcPath, dbPath);
    const buf = fs.readFileSync(dbPath);
    db = new SQL.Database(buf); // SQL ya está inicializado, esto es instantáneo

    const txCount  = db.exec('SELECT COUNT(*) FROM transactions')[0]?.values[0][0] ?? 0;
    const catCount = db.exec('SELECT COUNT(*) FROM categories')[0]?.values[0][0]  ?? 0;
    return { ok: true, transactions: txCount, categories: catCount };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

ipcMain.handle('backup:list', () => {
  try {
    const dir   = getAutoBackupDir();
    const files = fs.readdirSync(dir)
      .filter(f => f.endsWith('.db'))
      .map(f => {
        const full = path.join(dir, f);
        const stat = fs.statSync(full);
        return { name: f, filePath: full, size: stat.size, mtime: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.mtime.localeCompare(a.mtime));
    return { ok: true, files };
  } catch (e) {
    return { ok: false, files: [] };
  }
});

ipcMain.handle('backup:openFolder', () => {
  shell.openPath(getAutoBackupDir());
  return { ok: true };
});

ipcMain.handle('backup:delete', (_, filePath) => {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('backup:getSettings', () => {
  const row = query('SELECT value FROM settings WHERE key=?', ['backup_settings']);
  return row.length ? JSON.parse(row[0].value) : { autoOnClose: false };
});

ipcMain.handle('backup:saveSettings', (_, settings) => {
  run('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)', ['backup_settings', JSON.stringify(settings)]);
  return { ok: true };
});

function _pruneAutoBackups(dir, maxKeep) {
  try {
    const files = fs.readdirSync(dir)
      .filter(f => f.startsWith('backup_') && f.includes('_auto') && f.endsWith('.db'))
      .map(f => ({ full: path.join(dir, f), mtime: fs.statSync(path.join(dir, f)).mtime }))
      .sort((a, b) => b.mtime - a.mtime);
    files.slice(maxKeep).forEach(f => { try { fs.unlinkSync(f.full); } catch (_) {} });
  } catch (_) {}
}

app.on('before-quit', async () => {
  try {
    const row = query('SELECT value FROM settings WHERE key=?', ['backup_settings']);
    const cfg = row.length ? JSON.parse(row[0].value) : {};
    if (cfg.autoOnClose) {
      const dir  = getAutoBackupDir();
      const dest = path.join(dir, buildBackupFilename('auto'));
      fs.copyFileSync(dbPath, dest);
      _pruneAutoBackups(dir, 10);
    }
  } catch (_) {}
});

