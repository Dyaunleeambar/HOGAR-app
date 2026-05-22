/* ── Estado global ─────────────────────────────────────────── */
let allTransactions = [];
let categories = { ingreso: [], egreso: [] };
let currentType = 'ingreso';
let txFilter = 'todos';
let pendingDeleteId = null;

let selectedYear  = new Date().getFullYear();
let selectedMonth = new Date().getMonth() + 1;

let barChartInst, pieChartInst, topChartInst, lineChartInst;

const MONTH_NAMES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
                     'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

const PALETTE = ['#4F46E5','#059669','#DC2626','#D97706','#7C3AED',
                 '#0891B2','#C026D3','#65A30D','#EA580C','#0284C7'];

/* ── Helpers ───────────────────────────────────────────────── */
function fmt(n) {
  return '$' + Math.abs(n).toLocaleString('es', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}
function fmtSigned(n) {
  return (n < 0 ? '-' : '+') + fmt(n);
}
function fmtDate(str) {
  const d = new Date(str + 'T12:00:00');
  return d.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}
function getMonthKey(dateStr) {
  const [y, m] = dateStr.split('-');
  return `${y}-${m}`;
}
function getLast6Months() {
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(selectedYear, selectedMonth - 1 - i, 1);
    months.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: `${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${String(d.getFullYear()).slice(2)}`
    });
  }
  return months;
}

/* ── Navegación ────────────────────────────────────────────── */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    document.getElementById(`tab-${tab}`).classList.add('active');
    if (tab === 'resumen')    { renderResumen(); renderPlan(); }
    if (tab === 'movimientos') renderList();
    if (tab === 'graficos')   renderCharts();
    if (tab === 'categorias') renderCats();
  });
});

/* ── Export ────────────────────────────────────────────────── */
document.getElementById('btnExport').addEventListener('click', async () => {
  const res = await window.api.exportCSV();
  if (res.ok) showMsg('Archivo exportado correctamente.');
});

/* ── Inicializar ───────────────────────────────────────────── */
async function init() {
  document.getElementById('dash-year-label').textContent = dashYear;
  allTransactions = await window.api.getAllTransactions();
  const cats = await window.api.getCategories();
  cats.forEach(c => {
    if (!categories[c.type]) categories[c.type] = [];
    categories[c.type].push(c);
  });
  updateCatSelect();
  renderResumen();
  await initPlan();
  document.getElementById('f-date').valueAsDate = new Date();
}

/* ── Estado del dashboard ──────────────────────────────────── */
let dashYear      = new Date().getFullYear();
let dashAllMonths = true;
let dashMonths    = new Set(); // meses seleccionados (1-12)
let donutInst     = null;

/* ── Helpers de tendencia ──────────────────────────────────── */
function trendHTML(current, prev, label = 'vs año anterior') {
  if (prev === 0) return `<span class="metric-trend"><span class="trend-dot neutral"></span>Sin datos anteriores</span>`;
  const pct = Math.round(((current - prev) / prev) * 100);
  const dir  = pct >= 0 ? 'up' : 'down';
  const sign = pct >= 0 ? '+' : '';
  return `<span class="metric-trend trend-${dir}"><span class="trend-dot ${dir}"></span>${sign}${pct}% ${label}</span>`;
}

/* ── Filtros de mes ────────────────────────────────────────── */
function dashSelectAll() {
  dashAllMonths = true;
  dashMonths.clear();
  document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
  document.getElementById('pill-all').classList.add('active');
  renderResumen();
}

function dashTogglePill(el) {
  const m = parseInt(el.dataset.m);
  document.getElementById('pill-all').classList.remove('active');
  dashAllMonths = false;
  if (dashMonths.has(m)) {
    dashMonths.delete(m);
    el.classList.remove('active');
  } else {
    dashMonths.add(m);
    el.classList.add('active');
  }
  if (dashMonths.size === 0) { dashSelectAll(); return; }
  renderResumen();
}

/* ── Resumen / Dashboard ───────────────────────────────────── */
function renderResumen() {
  const curYear  = dashYear;
  const prevYear = curYear - 1;

  // Filtrar transacciones del año actual según selección de meses
  function filterTx(txList, year, months) {
    return txList.filter(t => {
      const [y, mo] = t.date.split('-').map(Number);
      if (y !== year) return false;
      return months ? months.has(mo) : true;
    });
  }

  const activeTx   = filterTx(allTransactions, curYear,  dashAllMonths ? null : dashMonths);
  const prevAllTx  = filterTx(allTransactions, prevYear, null);

  const income  = activeTx.filter(t => t.type==='ingreso').reduce((s,t) => s+t.amount, 0);
  const expense = activeTx.filter(t => t.type==='egreso' ).reduce((s,t) => s+t.amount, 0);
  const balance = income - expense;

  const prevIncome  = prevAllTx.filter(t => t.type==='ingreso').reduce((s,t) => s+t.amount, 0);
  const prevExpense = prevAllTx.filter(t => t.type==='egreso' ).reduce((s,t) => s+t.amount, 0);
  const prevBalance = prevIncome - prevExpense;

  // Etiqueta del año
  document.getElementById('dash-year-label').textContent = curYear;

  // ── Gráfico de anillo ──
  const total   = income + expense;
  const incPct  = total ? Math.round(income  / total * 100) : 50;
  const expPct  = 100 - incPct;

  const donutCtx = document.getElementById('donutChart').getContext('2d');
  if (donutInst) donutInst.destroy();
  donutInst = new Chart(donutCtx, {
    type: 'doughnut',
    data: {
      labels: ['Ingresos','Egresos'],
      datasets: [{
        data: income + expense > 0 ? [income, expense] : [1, 1],
        backgroundColor: ['#34D39933','#F8717133'],
        borderColor:     ['#34D399',  '#F87171'],
        borderWidth: 2,
        hoverOffset: 6,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      cutout: '70%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ' ' + ctx.label + ': ' + fmt(ctx.parsed)
          }
        }
      }
    }
  });

  // Valores bajo el anillo
  const balSign = balance >= 0 ? '+' : '-';
  document.getElementById('donut-balance').textContent  = balSign + fmt(balance);
  document.getElementById('donut-balance').style.color  = balance >= 0 ? '#34D399' : '#F87171';
  document.getElementById('donut-inc').textContent      = fmt(income);
  document.getElementById('donut-exp').textContent      = fmt(expense);
  document.getElementById('donut-inc-pct').textContent  = incPct + '% del total';
  document.getElementById('donut-exp-pct').textContent  = expPct + '% del total';

  // ── Métricas ──
  document.getElementById('m-income').textContent  = fmt(income).replace('$','');
  document.getElementById('m-expense').textContent = fmt(expense).replace('$','');
  document.getElementById('m-count').textContent   = activeTx.length;

  const balEl = document.getElementById('m-balance');
  balEl.textContent  = fmt(balance).replace('$','');
  balEl.style.color  = balance >= 0 ? 'var(--income)' : 'var(--expense)';

  const tI = document.getElementById('trend-income');
  const tE = document.getElementById('trend-expense');
  const tB = document.getElementById('trend-balance');
  const tC = document.getElementById('trend-count');
  if (tI) tI.innerHTML = trendHTML(income,  prevIncome);
  if (tE) tE.innerHTML = trendHTML(expense, prevExpense);
  if (tB) {
    const dir = balance >= 0 ? 'up' : 'down';
    tB.innerHTML = `<span class="metric-trend trend-${dir}"><span class="trend-dot ${dir}"></span>${balance >= 0 ? 'Superávit' : 'Déficit'}</span>`;
  }
  if (tC) tC.innerHTML = `<span class="metric-trend"><span class="trend-dot neutral"></span>${activeTx.length} movimientos</span>`;

  // ── Barras por mes ──
  const monthsToShow = dashAllMonths
    ? Array.from({length:12}, (_,i) => i+1)
    : Array.from(dashMonths).sort((a,b)=>a-b);

  const barLabel = document.getElementById('bar-section-label');
  barLabel.textContent = dashAllMonths ? 'Ingresos por mes' : 'Comparativa de meses seleccionados';

  const barData = monthsToShow.map(mo => {
    const mk  = `${curYear}-${String(mo).padStart(2,'0')}`;
    const inc = allTransactions.filter(t => t.type==='ingreso' && getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
    const exp = allTransactions.filter(t => t.type==='egreso'  && getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
    return { label: MONTH_NAMES[mo-1].slice(0,3), inc, exp };
  }).filter(d => d.inc > 0 || d.exp > 0);

  const maxInc = Math.max(...barData.map(d => d.inc), 1);
  const barsEl = document.getElementById('month-bars');
  barsEl.innerHTML = barData.length ? barData.map(d => `
    <div class="month-bar-row">
      <div class="month-bar-meta">
        <span class="month-bar-name">${d.label}</span>
        <span class="month-bar-val">${fmt(d.inc)}</span>
      </div>
      <div class="bar-track">
        <div class="bar-fill-inc" style="width:${Math.round(d.inc/maxInc*100)}%"></div>
      </div>
    </div>`).join('')
    : '<p style="color:var(--label);font-size:13px;padding:8px 0;">Sin datos en el período seleccionado</p>';

  // ── Últimas transacciones ──
  const recentEl = document.getElementById('recent-list');
  const recent = activeTx.slice(0, 8);
  recentEl.innerHTML = recent.length ? recent.map(t => `
    <div class="tx-row ${t.type}">
      <div class="tx-info">
        <strong>${t.desc || t.category}</strong>
        <span class="tx-cat-badge">${t.category} · ${fmtDate(t.date)}</span>
      </div>
      <span class="${t.type==='ingreso'?'amount-pos':'amount-neg'}">${t.type==='ingreso'?'+':'-'}${fmt(t.amount)}</span>
    </div>`).join('')
    : '<p style="color:var(--label);padding:12px 0;font-size:13px;">Sin transacciones en el período seleccionado</p>';
}

/* ── Registrar ─────────────────────────────────────────────── */
function setType(type) {
  currentType = type;
  document.getElementById('btnIngreso').className = 'type-btn' + (type==='ingreso' ? ' active income-active' : '');
  document.getElementById('btnEgreso').className  = 'type-btn' + (type==='egreso'  ? ' active expense-active' : '');
  updateCatSelect();
}

function updateCatSelect() {
  const sel = document.getElementById('f-cat');
  const cats = categories[currentType] || [];
  sel.innerHTML = cats.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
}

function showMsg(text, color='var(--income)') {
  const el = document.getElementById('form-msg');
  el.textContent = text;
  el.style.color = color;
  setTimeout(() => { el.textContent = ''; }, 3000);
}

async function submitTransaction() {
  const amount = parseFloat(document.getElementById('f-amount').value);
  const date   = document.getElementById('f-date').value;
  const cat    = document.getElementById('f-cat').value;
  const desc   = document.getElementById('f-desc').value;

  if (!amount || amount <= 0) { showMsg('Ingresa un monto válido.', 'var(--expense)'); return; }
  if (!date)   { showMsg('Selecciona una fecha.', 'var(--expense)'); return; }
  if (!cat)    { showMsg('Selecciona una categoría.', 'var(--expense)'); return; }

  await window.api.addTransaction({ type: currentType, category: cat, amount, date, desc });

  // Recargar siempre desde la BD para garantizar consistencia visual
  allTransactions = await window.api.getAllTransactions();

  document.getElementById('f-amount').value = '';
  document.getElementById('f-desc').value   = '';
  showMsg('¡Transacción registrada exitosamente!');

  // Refrescar todas las vistas afectadas
  renderResumen();
  renderList();
}

/* ── Estado de Transacciones ───────────────────────────────── */
let txYear      = new Date().getFullYear();
let txAllMonths = true;
let txMonths    = new Set();
let montoSort   = 'none'; // 'none' | 'desc' | 'asc'

/* ── Filtros de mes (sección Transacciones) ────────────────── */
function txSelectAll() {
  txAllMonths = true;
  txMonths.clear();
  document.querySelectorAll('#tab-movimientos .pill').forEach(p => p.classList.remove('active'));
  document.getElementById('tx-pill-all').classList.add('active');
  renderList();
}

function txTogglePill(el) {
  const m = parseInt(el.dataset.m);
  document.getElementById('tx-pill-all').classList.remove('active');
  txAllMonths = false;
  if (txMonths.has(m)) {
    txMonths.delete(m);
    el.classList.remove('active');
  } else {
    txMonths.add(m);
    el.classList.add('active');
  }
  if (txMonths.size === 0) { txSelectAll(); return; }
  renderList();
}

/* ── Ordenamiento por monto ────────────────────────────────── */
function toggleMontoSort() {
  // Ciclo: none → desc (mayor→menor) → asc (menor→mayor) → none
  montoSort = montoSort === 'none' ? 'desc'
            : montoSort === 'desc' ? 'asc'
            : 'none';

  const arrow = document.getElementById('sort-arrow');
  if (montoSort === 'none') {
    arrow.className = 'sort-arrow sort-arrow--hidden';
  } else if (montoSort === 'desc') {
    arrow.className = 'sort-arrow sort-arrow--desc';  // ▲ flotante normal
  } else {
    arrow.className = 'sort-arrow sort-arrow--asc';   // ▼ flotante invertido
  }
  renderList();
}


function setFilter(f, btn) {
  txFilter = f;
  montoSort = 'none';
  const arrow = document.getElementById('sort-arrow');
  if (arrow) arrow.className = 'sort-arrow sort-arrow--hidden';
  document.querySelectorAll('#tab-movimientos .filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderList();
}

/* ── Render tabla Transacciones ────────────────────────────── */
function renderList() {
  document.getElementById('tx-year-label').textContent = txYear;
  const search = (document.getElementById('searchInput')?.value || '').toLowerCase();

  let list = allTransactions.filter(t => {
    const [y, mo] = t.date.split('-').map(Number);
    if (y !== txYear) return false;
    if (!txAllMonths && !txMonths.has(mo)) return false;
    return true;
  });

  if (txFilter !== 'todos') list = list.filter(t => t.type === txFilter);
  if (search) list = list.filter(t =>
    (t.desc || '').toLowerCase().includes(search) ||
    t.category.toLowerCase().includes(search)
  );

  // Ordenar: por monto si hay criterio activo, si no por fecha ascendente
  if (montoSort === 'desc') {
    list.sort((a, b) => b.amount - a.amount);          // mayor → menor
  } else if (montoSort === 'asc') {
    list.sort((a, b) => a.amount - b.amount);          // menor → mayor
  } else {
    list.sort((a, b) => a.date.localeCompare(b.date)); // orden por fecha (default)
  }

  // Contador de resultados + subtotales
  const sumInc = list.filter(t => t.type === 'ingreso').reduce((s, t) => s + t.amount, 0);
  const sumExp = list.filter(t => t.type === 'egreso' ).reduce((s, t) => s + t.amount, 0);
  const sumBal = sumInc - sumExp;

  const countEl = document.getElementById('tx-count-label');
  if (countEl) countEl.textContent = `${list.length} transacción${list.length !== 1 ? 'es' : ''} encontrada${list.length !== 1 ? 's' : ''}`;

  const elInc = document.getElementById('tx-sum-inc');
  const elExp = document.getElementById('tx-sum-exp');
  const elBal = document.getElementById('tx-sum-bal');
  if (elInc) elInc.textContent = fmt(sumInc);
  if (elExp) elExp.textContent = fmt(sumExp);
  if (elBal) {
    elBal.textContent = (sumBal >= 0 ? '+' : '-') + fmt(sumBal);
    elBal.style.color = sumBal >= 0 ? 'var(--income)' : 'var(--expense)';
  }

  const tbody = document.getElementById('tx-tbody');
  tbody.innerHTML = list.length ? list.map(t => `
    <tr class="row-${t.type}">
      <td>${fmtDate(t.date)}</td>
      <td><span class="badge-${t.type==='ingreso'?'income':'expense'}">${t.type==='ingreso'?'Ingreso':'Egreso'}</span></td>
      <td>${t.category}</td>
      <td style="color:var(--text-muted)">${t.desc || '—'}</td>
      <td class="${t.type==='ingreso'?'amount-pos':'amount-neg'}">${t.type==='ingreso'?'+':'-'}${fmt(t.amount)}</td>
      <td style="text-align:center;">
        <div style="display:flex;gap:6px;justify-content:center;">
          <button class="edit-btn" onclick="openEditModal(${t.id})">Editar</button>
          <button class="del-btn"  onclick="confirmDelete(${t.id})">Eliminar</button>
        </div>
      </td>
    </tr>`).join('')
    : `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--text-muted)">Sin transacciones en el período seleccionado</td></tr>`;
}

/* ── Modal Editar ──────────────────────────────────────────── */
let editingId   = null;
let editingType = 'ingreso';

function openEditModal(id) {
  const tx = allTransactions.find(t => t.id === id);
  if (!tx) return;
  editingId = id;

  // Precargar campos
  setEditType(tx.type);
  document.getElementById('edit-amount').value = tx.amount;
  document.getElementById('edit-date').value   = tx.date;
  document.getElementById('edit-desc').value   = tx.desc || '';
  document.getElementById('edit-msg').textContent = '';

  // Categoría — esperar a que el select esté poblado
  setTimeout(() => {
    const sel = document.getElementById('edit-cat');
    for (let i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === tx.category) { sel.selectedIndex = i; break; }
    }
  }, 10);

  document.getElementById('edit-modal').classList.remove('hidden');
}

function setEditType(type) {
  editingType = type;
  document.getElementById('edit-btnIngreso').className = 'type-btn' + (type==='ingreso' ? ' active income-active' : '');
  document.getElementById('edit-btnEgreso').className  = 'type-btn' + (type==='egreso'  ? ' active expense-active' : '');

  // Poblar categorías del tipo seleccionado
  const sel  = document.getElementById('edit-cat');
  const cats = categories[type] || [];
  sel.innerHTML = cats.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
}

function closeEditModal() {
  document.getElementById('edit-modal').classList.add('hidden');
  editingId = null;
}

async function saveEdit() {
  const amount = parseFloat(document.getElementById('edit-amount').value);
  const date   = document.getElementById('edit-date').value;
  const cat    = document.getElementById('edit-cat').value;
  const desc   = document.getElementById('edit-desc').value;
  const msgEl  = document.getElementById('edit-msg');

  if (!amount || amount <= 0) { msgEl.style.color='var(--expense)'; msgEl.textContent='Ingresa un monto válido.'; return; }
  if (!date)                  { msgEl.style.color='var(--expense)'; msgEl.textContent='Selecciona una fecha.'; return; }

  const updated = await window.api.updateTransaction({
    id: editingId, type: editingType, category: cat, amount, date, desc
  });

  // Actualizar en memoria
  const idx = allTransactions.findIndex(t => t.id === editingId);
  if (idx >= 0) allTransactions[idx] = updated;

  msgEl.style.color = 'var(--income)';
  msgEl.textContent = '¡Guardado correctamente!';
  setTimeout(() => {
    closeEditModal();
    renderList();
    renderResumen();
  }, 800);
}

function confirmDelete(id) {
  pendingDeleteId = id;
  document.getElementById('modal').classList.remove('hidden');
  document.getElementById('modal-confirm').onclick = async () => {
    await window.api.deleteTransaction(pendingDeleteId);
    allTransactions = allTransactions.filter(t => t.id !== pendingDeleteId);
    closeModal();
    renderList();
    renderResumen();
  };
}
function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  pendingDeleteId = null;
}

/* ── Gráficos ──────────────────────────────────────────────── */
async function renderCharts() {
  const catStats = await window.api.getCategoryStats('egreso');
  const monthly  = await window.api.getMonthlyStats();

  // Pie
  const pieLabels = catStats.map(c => c.category);
  const pieData   = catStats.map(c => c.total);
  const ctxPie = document.getElementById('pieChart').getContext('2d');
  if (pieChartInst) pieChartInst.destroy();
  pieChartInst = new Chart(ctxPie, {
    type: 'doughnut',
    data: { labels: pieLabels, datasets: [{ data: pieData, backgroundColor: PALETTE.slice(0, pieLabels.length) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, cutout: '55%' }
  });
  const total = pieData.reduce((a,b)=>a+b,0);
  document.getElementById('pie-legend').innerHTML = pieLabels.map((l,i)=>
    `<span><span class="leg-dot" style="background:${PALETTE[i]}"></span>${l} ${total?Math.round(pieData[i]/total*100):0}%</span>`
  ).join('');

  // Top horizontal bar
  const top = catStats.slice(0, 6);
  const ctxTop = document.getElementById('topChart').getContext('2d');
  if (topChartInst) topChartInst.destroy();
  topChartInst = new Chart(ctxTop, {
    type: 'bar',
    data: { labels: top.map(c=>c.category), datasets: [{ data: top.map(c=>c.total), backgroundColor: PALETTE.slice(0,top.length) }] },
    options: { indexAxis:'y', responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{x:{ticks:{callback:v=>'$'+v.toLocaleString()},grid:{color:'#e5e5e5'}}}}
  });

  // Line chart (balance mensual)
  const months = getLast6Months();
  const balances = months.map(m => {
    const inc = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===m.key).reduce((s,t)=>s+t.amount,0);
    const exp = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===m.key).reduce((s,t)=>s+t.amount,0);
    return inc - exp;
  });
  const ctxLine = document.getElementById('lineChart').getContext('2d');
  if (lineChartInst) lineChartInst.destroy();
  lineChartInst = new Chart(ctxLine, {
    type: 'line',
    data: {
      labels: months.map(m=>m.label),
      datasets: [{
        label: 'Balance',
        data: balances,
        borderColor: '#4F46E5',
        backgroundColor: 'rgba(79,70,229,0.07)',
        tension: 0.35,
        fill: true,
        pointBackgroundColor: '#4F46E5',
        pointRadius: 4,
      }]
    },
    options: { responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{y:{ticks:{callback:v=>'$'+v.toLocaleString()},grid:{color:'#e5e5e5'}}}}
  });
}

/* ── Categorías ────────────────────────────────────────────── */
function renderCats() {
  // Ingresos — sin cambios
  const ulI = document.getElementById('cats-ingreso');
  ulI.innerHTML = (categories['ingreso']||[]).map(c => `
    <li>
      <span>${c.name}</span>
      <button class="cat-del-btn" onclick="deleteCat(${c.id},'ingreso')">×</button>
    </li>`).join('');

  // Egresos — con selector de cubeta
  const ulE = document.getElementById('cats-egreso');
  ulE.innerHTML = (categories['egreso']||[]).map(c => `
    <li>
      <span>${c.name}</span>
      <div style="display:flex;align-items:center;gap:6px;">
        <select class="bucket-sel" onchange="setCatBucket(${c.id},this.value)" title="Asignar a cubeta">
          <option value="sin asignar" ${c.bucket==='sin asignar'||!c.bucket?'selected':''}>Sin asignar</option>
          <option value="nec" ${c.bucket==='nec'?'selected':''}>Necesidades</option>
          <option value="des" ${c.bucket==='des'?'selected':''}>Deseos</option>
        </select>
        <button class="cat-del-btn" onclick="deleteCat(${c.id},'egreso')">×</button>
      </div>
    </li>`).join('');
}

async function setCatBucket(id, bucket) {
  await window.api.setCatBucket(id, bucket);
  // Actualizar en memoria
  const cat = (categories['egreso']||[]).find(c=>c.id===id);
  if (cat) cat.bucket = bucket;
  renderPlan();
}

async function addCat(type) {
  const input = document.getElementById(`newCat${type.charAt(0).toUpperCase()+type.slice(1)}`);
  const name = input.value.trim();
  if (!name) return;
  await window.api.addCategory(type, name);
  const cats = await window.api.getCategories();
  categories = { ingreso: [], egreso: [] };
  cats.forEach(c => categories[c.type].push(c));
  input.value = '';
  renderCats();
  updateCatSelect();
}

async function deleteCat(id, type) {
  await window.api.deleteCategory(id);
  categories[type] = categories[type].filter(c => c.id !== id);
  renderCats();
  updateCatSelect();
}

/* ══════════════════════════════════════════════════════════════
   PLAN DE AHORRO
══════════════════════════════════════════════════════════════ */
let planYear  = new Date().getFullYear();
let planPct   = { nec: 50, des: 30, sav: 20 };
let projInst  = null;
let planHoriz = 6;

function planPrevYear() {
  planYear--;
  document.getElementById('plan-year-label').textContent = planYear;
  renderPlan();
}
function planNextYear() {
  planYear++;
  document.getElementById('plan-year-label').textContent = planYear;
  renderPlan();
}

/* ── Sliders ── */
function slideNec(v) {
  planPct.nec = +v;
  const rem   = 100 - planPct.nec;
  const ratio = (planPct.des + planPct.sav) > 0 ? planPct.des / (planPct.des + planPct.sav) : 0.6;
  planPct.des = Math.round(rem * ratio);
  planPct.sav = rem - planPct.des;
  savePlanPct();
  renderPlan();
}
function slideDes(v) {
  planPct.des = +v;
  const rem   = 100 - planPct.des;
  const ratio = (planPct.nec + planPct.sav) > 0 ? planPct.nec / (planPct.nec + planPct.sav) : 0.7;
  planPct.nec = Math.round(rem * ratio);
  planPct.sav = rem - planPct.nec;
  savePlanPct();
  renderPlan();
}
function slideSav(v) {
  planPct.sav = +v;
  const rem   = 100 - planPct.sav;
  const ratio = (planPct.nec + planPct.des) > 0 ? planPct.nec / (planPct.nec + planPct.des) : 0.62;
  planPct.nec = Math.round(rem * ratio);
  planPct.des = rem - planPct.nec;
  savePlanPct();
  renderPlan();
}
async function savePlanPct() {
  await window.api.setSetting('plan_pct', planPct);
}

function setHorizonte(m, btn) {
  planHoriz = m;
  document.querySelectorAll('.sc').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderPlan();
}

/* ── Render completo del plan ── */
function renderPlan() {
  document.getElementById('plan-year-label').textContent = planYear;

  // Transacciones del año del plan
  const yearTx = allTransactions.filter(t => t.date.startsWith(planYear));

  // Ingresos y egresos totales del año
  const totalInc = yearTx.filter(t => t.type==='ingreso').reduce((s,t) => s+t.amount, 0);
  const totalExp = yearTx.filter(t => t.type==='egreso' ).reduce((s,t) => s+t.amount, 0);

  document.getElementById('plan-income-label').textContent = 'Ingresos ' + planYear + ': ' + fmt(totalInc);

  // ── Sliders ──
  const sNec = document.getElementById('s-nec');
  const sDes = document.getElementById('s-des');
  const sSav = document.getElementById('s-sav');
  sNec.value = planPct.nec; sNec.style.setProperty('--pct', planPct.nec + '%');
  sDes.value = planPct.des; sDes.style.setProperty('--pct', planPct.des + '%');
  sSav.value = planPct.sav; sSav.style.setProperty('--pct', planPct.sav + '%');
  document.getElementById('b-nec').textContent = planPct.nec + '%';
  document.getElementById('b-des').textContent = planPct.des + '%';
  document.getElementById('b-sav').textContent = planPct.sav + '%';

  const total = planPct.nec + planPct.des + planPct.sav;
  const tEl   = document.getElementById('total-indicator');
  tEl.textContent = total === 100
    ? '✓ Suma 100% — válida'
    : `⚠ Suma ${total}% — ajusta hasta 100%`;
  tEl.className = total === 100 ? 'total-ok' : 'total-err';

  // Ideales anuales
  const idealNec = totalInc * planPct.nec / 100;
  const idealDes = totalInc * planPct.des / 100;
  const idealSav = totalInc * planPct.sav / 100;

  // Egresos reales por cubeta (según asignación de categorías)
  const realNec = yearTx.filter(t => t.type==='egreso' && (categories.egreso||[]).find(c=>c.name===t.category&&c.bucket==='nec')).reduce((s,t)=>s+t.amount,0);
  const realDes = yearTx.filter(t => t.type==='egreso' && (categories.egreso||[]).find(c=>c.name===t.category&&c.bucket==='des')).reduce((s,t)=>s+t.amount,0);
  const realSav = totalInc - totalExp;

  // Buckets
  function renderBucket(key, ideal, real) {
    document.getElementById('ideal-'+key).textContent = fmt(ideal);
    document.getElementById('real-'+key).textContent  = 'Real: ' + fmt(real);
    const w    = ideal > 0 ? Math.min(Math.round(real/ideal*100), 130) : 0;
    document.getElementById('fill-'+key).style.width  = w + '%';
    const dEl  = document.getElementById('delta-'+key);
    const over = real - ideal;
    if (key === 'sav') {
      dEl.textContent = real >= ideal ? '✓ Meta alcanzada' : 'Faltan ' + fmt(ideal-real);
      dEl.className   = 'bucket-delta ' + (real >= ideal ? 'ok' : 'bad');
    } else {
      dEl.textContent = over <= 0 ? '✓ Dentro del límite' : 'Excedido en ' + fmt(over);
      dEl.className   = 'bucket-delta ' + (over <= 0 ? 'ok' : 'bad');
    }
  }
  renderBucket('nec', idealNec, realNec);
  renderBucket('des', idealDes, realDes);
  renderBucket('sav', idealSav, realSav);

  // Chips de categorías asignadas
  const necCats = (categories.egreso||[]).filter(c=>c.bucket==='nec').map(c=>c.name);
  const desCats = (categories.egreso||[]).filter(c=>c.bucket==='des').map(c=>c.name);
  document.getElementById('cat-chips').innerHTML =
    necCats.map(n=>`<span class="chip nec">${n}</span>`).join('') +
    desCats.map(n=>`<span class="chip des">${n}</span>`).join('');

  // ── Opción 2: Meta mensual ──
  const curMonth = new Date().getMonth() + 1;
  const curMk    = `${planYear}-${String(curMonth).padStart(2,'0')}`;
  const curInc   = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===curMk).reduce((s,t)=>s+t.amount,0);
  const curExp   = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===curMk).reduce((s,t)=>s+t.amount,0);
  const curSav   = curInc - curExp;
  const metaMes  = Math.round(curInc * planPct.sav / 100);
  const progPct  = metaMes > 0 ? Math.min(Math.round(curSav/metaMes*100), 100) : 0;

  document.getElementById('meta-label').textContent   = `Derivada del ${planPct.sav}% de ahorro`;
  document.getElementById('meta-val').textContent     = fmt(metaMes) + ' / mes';
  document.getElementById('goal-fill').style.width    = progPct + '%';
  document.getElementById('goal-cur').textContent     = fmt(curSav) + ' actual';
  document.getElementById('goal-meta-lbl').textContent= fmt(metaMes) + ' meta';
  document.getElementById('gs-ahorrado').textContent  = fmt(curSav);

  const faltaEl = document.getElementById('gs-falta');
  if (curSav >= metaMes) { faltaEl.textContent='✓ Cumplida'; faltaEl.style.color='var(--income)'; }
  else { faltaEl.textContent=fmt(metaMes-curSav); faltaEl.style.color='var(--expense)'; }

  const pctEl = document.getElementById('gs-pct');
  pctEl.textContent = progPct + '%';
  pctEl.style.color = progPct>=100?'var(--income)':progPct>=60?'#FBBF24':'var(--expense)';

  // Historial mensual
  const histEl = document.getElementById('months-hist');
  histEl.innerHTML = Array.from({length:12}, (_,i) => {
    const m   = i + 1;
    const mk  = `${planYear}-${String(m).padStart(2,'0')}`;
    const inc = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
    const exp = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
    const meta= Math.round(inc * planPct.sav / 100);
    const sav = inc - exp;
    if (inc === 0 && exp === 0) {
      return `<div class="mp"><div class="mp-name">${MONTH_NAMES[i].slice(0,3)}</div><div class="mp-bar"></div><div class="mp-val" style="color:var(--label)">—</div></div>`;
    }
    const p   = meta > 0 ? Math.min(Math.round(sav/meta*100),100) : 0;
    const col = p>=100?'var(--income)':p>=60?'#FBBF24':'var(--expense)';
    const lbl = p>=100?'✓':p+'%';
    return `<div class="mp"><div class="mp-name">${MONTH_NAMES[i].slice(0,3)}</div>
      <div class="mp-bar"><div class="mp-fill" style="width:${p}%;background:${col}"></div></div>
      <div class="mp-val" style="color:${col}">${lbl}</div></div>`;
  }).join('');

  // ── Opción 3: Proyección por calendario real ──
  // Calcular promedio de ahorro mensual con los datos existentes del año del plan
  const mesesConDatos = Array.from({length:12},(_,i)=>i+1).map(m => {
    const mk  = `${planYear}-${String(m).padStart(2,'0')}`;
    const inc = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
    const exp = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
    return inc+exp > 0 ? inc-exp : null;
  }).filter(v=>v!==null);

  const avgSav = mesesConDatos.length
    ? mesesConDatos.reduce((a,b)=>a+b,0) / mesesConDatos.length
    : 0;

  // Construir puntos del calendario según horizonte:
  // 6  → Ene–Jun del año en curso
  // 12 → Ene–Dic del año en curso
  // 24 → Ene del año en curso → Dic del año siguiente
  function buildCalendarPoints(horiz) {
    const points = [];
    let acum     = 0;

    if (horiz === 6) {
      // Primeros 6 meses del planYear
      for (let m = 1; m <= 6; m++) {
        const mk   = `${planYear}-${String(m).padStart(2,'0')}`;
        const inc  = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
        const exp  = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
        const real = inc+exp > 0;
        acum += real ? (inc-exp) : Math.round(avgSav);
        points.push({
          label: MONTH_NAMES[m-1].slice(0,3),
          value: Math.max(acum, 0),
          isReal: real,
        });
      }
    } else if (horiz === 12) {
      // Todos los meses del planYear
      for (let m = 1; m <= 12; m++) {
        const mk   = `${planYear}-${String(m).padStart(2,'0')}`;
        const inc  = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
        const exp  = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
        const real = inc+exp > 0;
        acum += real ? (inc-exp) : Math.round(avgSav);
        points.push({
          label: MONTH_NAMES[m-1].slice(0,3),
          value: Math.max(acum, 0),
          isReal: real,
        });
      }
    } else {
      // 24 meses: planYear completo + planYear+1 completo
      for (let yr = planYear; yr <= planYear+1; yr++) {
        for (let m = 1; m <= 12; m++) {
          const mk   = `${yr}-${String(m).padStart(2,'0')}`;
          const inc  = allTransactions.filter(t=>t.type==='ingreso'&&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
          const exp  = allTransactions.filter(t=>t.type==='egreso' &&getMonthKey(t.date)===mk).reduce((s,t)=>s+t.amount,0);
          const real = inc+exp > 0;
          acum += real ? (inc-exp) : Math.round(avgSav);
          // En vista de 24 meses mostrar solo cada 2 meses para no saturar el eje X
          if (m % 2 === 0 || yr === planYear+1 && m === 12) {
            points.push({
              label: MONTH_NAMES[m-1].slice(0,3) + ' ' + String(yr).slice(2),
              value: Math.max(acum, 0),
              isReal: real,
            });
          }
        }
      }
    }
    return points;
  }

  const calPoints = buildCalendarPoints(planHoriz);
  const maxVal    = Math.max(...calPoints.map(p=>p.value), 1);

  const ctx = document.getElementById('projChart').getContext('2d');
  if (projInst) projInst.destroy();
  projInst = new Chart(ctx, {
    type: 'line',
    data: {
      labels: calPoints.map(p => p.label),
      datasets: [
        // Datos reales (sólido)
        {
          label: 'Real',
          data: calPoints.map(p => p.isReal ? p.value : null),
          borderColor: '#34D399',
          backgroundColor: 'transparent',
          borderWidth: 2,
          tension: 0.35,
          spanGaps: false,
          pointBackgroundColor: '#34D399',
          pointRadius: 4,
        },
        // Proyección (punteado)
        {
          label: 'Proyectado',
          data: calPoints.map((p, i) => {
            // Conectar desde el último punto real
            const lastReal = calPoints.reduce((li, pp, ii) => pp.isReal ? ii : li, -1);
            return (!p.isReal || i === lastReal) ? p.value : null;
          }),
          borderColor: '#8B83F0',
          backgroundColor: 'rgba(139,131,240,0.07)',
          borderWidth: 2,
          borderDash: [5, 4],
          tension: 0.35,
          spanGaps: true,
          fill: true,
          pointBackgroundColor: '#8B83F0',
          pointRadius: 3,
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => (ctx.dataset.label==='Real'?'  Real: ':'  Proyectado: ') + fmt(ctx.parsed.y)
          }
        }
      },
      scales: {
        x: { grid:{color:'#2E2E36'}, ticks:{color:'#55555F', font:{size:10}} },
        y: {
          grid:{color:'#2E2E36'},
          ticks:{color:'#55555F', font:{size:10}, callback: v=>'$'+Math.round(v).toLocaleString('es')}
        }
      }
    }
  });

  // Leyenda manual
  const labelHoriz = planHoriz===6
    ? `Ene–Jun ${planYear}`
    : planHoriz===12
    ? `Año ${planYear} completo`
    : `${planYear} – ${planYear+1}`;

  document.getElementById('pm-avg').textContent  = fmt(avgSav);
  document.getElementById('pm-proj').textContent = fmt(calPoints[calPoints.length-1]?.value || 0);
  const rateEl = document.getElementById('pm-rate');
  rateEl.textContent = planPct.sav + '%';
  rateEl.style.color = planPct.sav>=20?'var(--income)':planPct.sav>=10?'#FBBF24':'var(--expense)';

  const realCount = calPoints.filter(p=>p.isReal).length;
  document.getElementById('proj-note').textContent =
    `Período: ${labelHoriz}. ` +
    `Verde = ahorro real registrado (${realCount} mes${realCount!==1?'es':''}), ` +
    `morado = proyección basada en promedio de ${fmt(avgSav)}/mes. ` +
    (planPct.sav < 20
      ? `Subir la tasa al 20% acumularía ${fmt(curInc * 0.20 * planHoriz)} en el período.`
      : `¡Tu tasa del ${planPct.sav}% supera el 20% recomendado!`);
}

/* ── Init plan ── */
async function initPlan() {
  const saved = await window.api.getSetting('plan_pct');
  if (saved) planPct = saved;
  renderPlan();
}
function openImportModal() {
  // Poblar selector de año: año actual y los 5 anteriores
  const yearSel = document.getElementById('import-year');
  const curYear = new Date().getFullYear();
  yearSel.innerHTML = '';
  for (let y = curYear; y >= curYear - 5; y--) {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    yearSel.appendChild(opt);
  }
  // Resetear al paso 1
  document.getElementById('import-step-1').classList.remove('hidden');
  document.getElementById('import-step-2').classList.add('hidden');
  document.getElementById('import-modal').classList.remove('hidden');
}

function closeImportModal() {
  document.getElementById('import-modal').classList.add('hidden');
}

async function pickAndImport() {
  const year = parseInt(document.getElementById('import-year').value);
  const mode = document.getElementById('import-mode').value;

  // Mostrar paso 2 (progreso)
  document.getElementById('import-step-1').classList.add('hidden');
  document.getElementById('import-step-2').classList.remove('hidden');
  const progress = document.getElementById('import-progress');
  const closeBtn = document.getElementById('import-close-btn');
  closeBtn.disabled = true;
  progress.innerHTML = '⏳ Leyendo archivo Excel...';

  const res = await window.api.importExcel({ year, mode });

  if (res.cancelled) {
    closeImportModal();
    return;
  }

  if (!res.ok) {
    progress.innerHTML = `❌ <strong>Error:</strong> ${res.error}`;
    closeBtn.disabled = false;
    return;
  }

  progress.innerHTML = `
    ✅ <strong>Importación completada</strong><br><br>
    📂 Archivo leído correctamente<br>
    ✔️ Transacciones importadas: <strong>${res.inserted}</strong><br>
    ${res.skipped > 0 ? `⏭️ Omitidas (duplicadas): <strong>${res.skipped}</strong><br>` : ''}
    📊 Total procesadas: <strong>${res.total}</strong><br><br>
    <span style="color:var(--text-muted);font-size:12px;">
      Las nuevas categorías de tu Excel fueron agregadas automáticamente.
    </span>
  `;
  closeBtn.disabled = false;
}

async function finishImport() {
  closeImportModal();
  // Recargar todos los datos
  allTransactions = await window.api.getAllTransactions();
  const cats = await window.api.getCategories();
  categories = { ingreso: [], egreso: [] };
  cats.forEach(c => categories[c.type].push(c));
  updateCatSelect();
  renderResumen();
}

document.getElementById('btnImport').addEventListener('click', openImportModal);

/* ══════════════════════════════════════════════════════════════
   BACKUP & RESTAURACIÓN
══════════════════════════════════════════════════════════════ */

// Abrir modal
document.getElementById('btnBackup').addEventListener('click', openBackupModal);

async function openBackupModal() {
  document.getElementById('backup-modal').classList.remove('hidden');
  // Cargar preferencias guardadas
  const cfg = await window.api.backupGetSettings();
  document.getElementById('backup-auto-close').checked = !!cfg.autoOnClose;
  clearBackupMsg();
  await refreshBackupList();
}

function closeBackupModal() {
  document.getElementById('backup-modal').classList.add('hidden');
}

function setBackupMsg(text, color = 'var(--income)') {
  const el = document.getElementById('backup-msg');
  el.textContent = text;
  el.style.color  = color;
}
function clearBackupMsg() {
  const el = document.getElementById('backup-msg');
  el.textContent = '';
}

async function saveBackupSettings() {
  const autoOnClose = document.getElementById('backup-auto-close').checked;
  await window.api.backupSaveSettings({ autoOnClose });
  setBackupMsg(autoOnClose
    ? '✓ Se creará una copia automática al cerrar la app.'
    : 'Copia automática al cerrar desactivada.');
  setTimeout(clearBackupMsg, 3000);
}

// Crear backup manual
async function doBackupCreate() {
  setBackupMsg('⏳ Guardando copia...');
  const res = await window.api.backupCreate({});
  if (res.cancelled) { clearBackupMsg(); return; }
  if (res.ok) {
    setBackupMsg('✓ Copia guardada correctamente.');
    await refreshBackupList();
  } else {
    setBackupMsg('❌ Error: ' + res.error, 'var(--expense)');
  }
  setTimeout(clearBackupMsg, 4000);
}

// Restaurar — con confirmación
async function doBackupRestore(filePath) {
  const confirmed = await showRestoreConfirm();
  if (!confirmed) return;

  setBackupMsg('⏳ Restaurando...');
  const res = await window.api.backupRestore();
  if (res.cancelled) { clearBackupMsg(); return; }
  if (res.ok) {
    setBackupMsg(`✓ Restaurada — ${res.transactions} transacciones, ${res.categories} categorías. Recargando...`);
    setTimeout(async () => {
      closeBackupModal();
      // Recargar todos los datos en memoria
      allTransactions = await window.api.getAllTransactions();
      const cats = await window.api.getCategories();
      categories = { ingreso: [], egreso: [] };
      cats.forEach(c => categories[c.type].push(c));
      updateCatSelect();
      renderResumen();
      renderList();
    }, 1800);
  } else {
    setBackupMsg('❌ ' + res.error, 'var(--expense)');
    setTimeout(clearBackupMsg, 5000);
  }
}

// Restaurar desde un backup del listado automático
async function doRestoreFromList(filePath) {
  const confirmed = await showRestoreConfirm();
  if (!confirmed) return;

  setBackupMsg('⏳ Restaurando copia seleccionada...');
  const res = await window.api.backupRestoreFromPath(filePath);

  if (res.ok) {
    setBackupMsg(`✓ Restaurada — ${res.transactions} transacciones. Recargando...`);
    setTimeout(async () => {
      closeBackupModal();
      allTransactions = await window.api.getAllTransactions();
      const cats = await window.api.getCategories();
      categories = { ingreso: [], egreso: [] };
      cats.forEach(c => categories[c.type].push(c));
      updateCatSelect();
      renderResumen();
      renderList();
    }, 1800);
  } else {
    setBackupMsg('❌ ' + (res.error || 'Error desconocido'), 'var(--expense)');
    setTimeout(clearBackupMsg, 5000);
  }
}

// Confirmación antes de restaurar
function showRestoreConfirm() {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:2000;display:flex;align-items:center;justify-content:center;';
    overlay.innerHTML = `
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:28px 32px;max-width:380px;box-shadow:0 12px 40px rgba(0,0,0,.5);">
        <h2 style="font-size:15px;font-weight:600;margin-bottom:8px;color:var(--text);">¿Restaurar copia de seguridad?</h2>
        <p style="font-size:13px;color:var(--text-muted);margin-bottom:20px;line-height:1.6;">
          Los datos actuales serán reemplazados por los de la copia seleccionada.
          Se guardará automáticamente una copia de seguridad de los datos actuales antes de continuar.
        </p>
        <div style="display:flex;gap:10px;justify-content:flex-end;">
          <button id="rconf-cancel" style="padding:8px 18px;border:1px solid var(--border);background:var(--surface2);border-radius:8px;cursor:pointer;font-size:13px;color:var(--text);">Cancelar</button>
          <button id="rconf-ok" style="padding:8px 18px;background:var(--accent);color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;">Restaurar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#rconf-cancel').onclick = () => { document.body.removeChild(overlay); resolve(false); };
    overlay.querySelector('#rconf-ok').onclick     = () => { document.body.removeChild(overlay); resolve(true);  };
  });
}

// Eliminar un backup del listado
async function deleteBackupItem(filePath, btnEl) {
  btnEl.disabled = true;
  const res = await window.api.backupDelete(filePath);
  if (res.ok) {
    await refreshBackupList();
  } else {
    btnEl.disabled = false;
    setBackupMsg('❌ No se pudo eliminar.', 'var(--expense)');
    setTimeout(clearBackupMsg, 3000);
  }
}

// Refrescar listado de backups automáticos
async function refreshBackupList() {
  const container = document.getElementById('backup-list');
  const res = await window.api.backupList();
  if (!res.ok || res.files.length === 0) {
    container.innerHTML = '<div class="backup-empty">Sin copias automáticas todavía.<br><span style="font-size:11px;">Activa el auto-backup o crea una copia manualmente.</span></div>';
    return;
  }

  container.innerHTML = res.files.map((f, i) => {
    const date  = new Date(f.mtime);
    const fmtDt = date.toLocaleString('es', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
    const size  = f.size < 1024 * 1024
      ? (f.size / 1024).toFixed(1) + ' KB'
      : (f.size / (1024 * 1024)).toFixed(2) + ' MB';
    const isAuto    = f.name.includes('_auto');
    const isSafeguard = f.name.includes('antes_restauracion');
    const tag = isSafeguard
      ? '<span style="font-size:10px;background:#2D1515;color:#F87171;border:1px solid #4A2020;border-radius:4px;padding:1px 5px;margin-left:5px;">pre-restauración</span>'
      : isAuto
      ? '<span style="font-size:10px;background:#1a2035;color:#8B83F0;border:1px solid #2A2760;border-radius:4px;padding:1px 5px;margin-left:5px;">auto</span>'
      : '';
    return `
      <div class="backup-item">
        <div class="backup-item-info">
          <div class="backup-item-name">${f.name}${tag}</div>
          <div class="backup-item-meta">${fmtDt} · ${size}</div>
        </div>
        <div class="backup-item-actions">
          <button class="backup-restore-btn" onclick="doRestoreFromList('${f.filePath.replace(/\\/g, '/').replace(/'/g, "\\'")}')">Restaurar</button>
          <button class="backup-del-btn" onclick="deleteBackupItem('${f.filePath.replace(/\\/g,"/")}',this)" title="Eliminar">×</button>
        </div>
      </div>`;
  }).join('');
}

/* ── Iniciar ───────────────────────────────────────────────── */
// Inicializar tipo activo
setType('ingreso');
init();
