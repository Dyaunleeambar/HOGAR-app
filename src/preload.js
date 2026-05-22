const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Transacciones
  getAllTransactions:     ()         => ipcRenderer.invoke('tx:getAll'),
  getByMonth:            (y, m)     => ipcRenderer.invoke('tx:getByMonth', y, m),
  addTransaction:        (tx)       => ipcRenderer.invoke('tx:add', tx),
  deleteTransaction:     (id)       => ipcRenderer.invoke('tx:delete', id),
  updateTransaction:     (tx)       => ipcRenderer.invoke('tx:update', tx),

  // Categorías
  getCategories:         ()         => ipcRenderer.invoke('cats:getAll'),
  addCategory:           (t, n)     => ipcRenderer.invoke('cats:add', t, n),
  deleteCategory:        (id)       => ipcRenderer.invoke('cats:delete', id),
  setCatBucket:          (id, b)    => ipcRenderer.invoke('cats:setBucket', id, b),

  // Settings
  getSetting:            (key)      => ipcRenderer.invoke('settings:get', key),
  setSetting:            (key, val) => ipcRenderer.invoke('settings:set', key, val),

  // Estadísticas
  getMonthlyStats:       ()         => ipcRenderer.invoke('stats:monthly'),
  getCategoryStats:      (type)     => ipcRenderer.invoke('stats:byCategory', type),

  // Import / Export
  importExcel:           (opts)     => ipcRenderer.invoke('import:excel', opts),
  exportCSV:             ()         => ipcRenderer.invoke('export:csv'),

  // Backup & Restauración
  backupCreate:          ()         => ipcRenderer.invoke('backup:create'),
  backupAuto:            ()         => ipcRenderer.invoke('backup:auto'),
  backupRestore:         ()         => ipcRenderer.invoke('backup:restore'),
  backupRestoreFromPath: (p)        => ipcRenderer.invoke('backup:restoreFromPath', p),
  backupList:            ()         => ipcRenderer.invoke('backup:list'),
  backupDelete:          (p)        => ipcRenderer.invoke('backup:delete', p),
  backupOpenFolder:      ()         => ipcRenderer.invoke('backup:openFolder'),
  backupGetSettings:     ()         => ipcRenderer.invoke('backup:getSettings'),
  backupSaveSettings:    (s)        => ipcRenderer.invoke('backup:saveSettings', s),
});
