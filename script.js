// ==================== CONFIGURACIÓN INICIAL ====================
let db;
let exchangeRate = 50.0;      // tasa por defecto
let baseDate = '2023-01-01';
let baseIPC = 100;
let currentInflationIndex = 100; // se actualizará con una función

// ==================== ABRIR INDEXEDDB ====================
const request = indexedDB.open('BolivarContaDB', 2);

request.onerror = (e) => console.error('Error abriendo DB', e);
request.onsuccess = (e) => {
    db = e.target.result;
    loadSettings();       // cargar tasa, fecha base
    loadTransactions();   // mostrar últimas y calcular saldo
};

request.onupgradeneeded = (e) => {
    const db = e.target.result;
    if (!db.objectStoreNames.contains('transactions')) {
        const store = db.createObjectStore('transactions', { keyPath: 'id', autoIncrement: true });
        store.createIndex('date', 'date');
    }
    if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings');
    }
};

// ==================== FUNCIONES DE TRANSACCIONES ====================
function addTransaction(type, amount, category, description) {
    const transaction = db.transaction(['transactions'], 'readwrite');
    const store = transaction.objectStore('transactions');
    const newTxn = {
        type,           // 'income' o 'expense'
        amount: parseFloat(amount),
        category: category || (type === 'income' ? 'Venta' : 'Compra'),
        description: description || '',
        date: new Date().toISOString(),
        isInvestment: false
    };
    const request = store.add(newTxn);
    request.onsuccess = () => {
        loadTransactions();  // refrescar UI
    };
}

function loadTransactions() {
    const transaction = db.transaction(['transactions'], 'readonly');
    const store = transaction.objectStore('transactions');
    const index = store.index('date');
    const request = index.openCursor(null, 'prev'); // más recientes primero
    let transactions = [];
    request.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
            transactions.push(cursor.value);
            cursor.continue();
        } else {
            displayTransactions(transactions.slice(0, 10));
            updateBalance(transactions);
        }
    };
}

function displayTransactions(transactions) {
    const list = document.getElementById('transactionList');
    list.innerHTML = '';
    transactions.forEach(t => {
        const li = document.createElement('li');
        const sign = t.type === 'income' ? '🟢' : '🔴';
        li.innerHTML = `<span>${sign} ${t.category} - ${t.description || ''}</span><span>${t.amount.toFixed(2)} Bs.</span>`;
        list.appendChild(li);
    });
}

function updateBalance(transactions) {
    let totalIncome = 0, totalExpense = 0;
    transactions.forEach(t => {
        if (t.type === 'income') totalIncome += t.amount;
        else totalExpense += t.amount;
    });
    const balanceBs = totalIncome - totalExpense;
    const balanceUsd = balanceBs / exchangeRate;
    document.getElementById('balanceBs').innerText = balanceBs.toFixed(2) + ' Bs';
    document.getElementById('balanceUsd').innerText = balanceUsd.toFixed(2) + ' $';
}

// ==================== CONFIGURACIÓN (TASA, INFLACIÓN) ====================
function saveSettings(rate, baseDateValue, baseIpcValue) {
    exchangeRate = parseFloat(rate);
    const tx = db.transaction(['settings'], 'readwrite');
    const store = tx.objectStore('settings');
    store.put(exchangeRate, 'exchangeRate');
    store.put(baseDateValue, 'baseDate');
    store.put(parseFloat(baseIpcValue), 'baseIPC');
    loadSettings(); // recargar y refrescar UI
}

function loadSettings() {
    const tx = db.transaction(['settings'], 'readonly');
    const store = tx.objectStore('settings');
    const rateReq = store.get('exchangeRate');
    rateReq.onsuccess = () => { if (rateReq.result) exchangeRate = rateReq.result; updateBalanceFromStore(); };
    const dateReq = store.get('baseDate');
    dateReq.onsuccess = () => { if (dateReq.result) baseDate = dateReq.result; };
    const ipcReq = store.get('baseIPC');
    ipcReq.onsuccess = () => { if (ipcReq.result) baseIPC = ipcReq.result; };
}

function updateBalanceFromStore() {
    // Recargar transacciones para refrescar saldo en USD
    loadTransactions();
}

// ==================== REPORTE MENSUAL CON INFLACIÓN (simplificada) ====================
async function generateMonthlyReport() {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['transactions'], 'readonly');
        const store = tx.objectStore('transactions');
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const index = store.index('date');
        const range = IDBKeyRange.lowerBound(startOfMonth.toISOString());
        const request = index.openCursor(range);
        let totalIncome = 0, totalExpense = 0;
        request.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                const t = cursor.value;
                if (t.type === 'income') totalIncome += t.amount;
                else totalExpense += t.amount;
                cursor.continue();
            } else {
                const nominalProfit = totalIncome - totalExpense;
                // Simular inflación mensual (ejemplo: 15% para este mes)
                const monthlyInflation = 0.15;
                const realProfit = nominalProfit / (1 + monthlyInflation);
                resolve({ nominalProfit, realProfit, monthlyInflation });
            }
        };
        request.onerror = () => reject('Error generando reporte');
    });
}

// ==================== EVENTOS Y MODALES ====================
document.addEventListener('DOMContentLoaded', () => {
    const incomeBtn = document.getElementById('quickIncomeBtn');
    const expenseBtn = document.getElementById('quickExpenseBtn');
    const settingsBtn = document.getElementById('settingsBtn');
    const reportsBtn = document.getElementById('reportsBtn');
    const txnModal = document.getElementById('transactionModal');
    const settingsModal = document.getElementById('settingsModal');
    const reportsModal = document.getElementById('reportsModal');

    // Abrir modal de transacción
    incomeBtn.onclick = () => { document.getElementById('txnType').value = 'income'; txnModal.showModal(); };
    expenseBtn.onclick = () => { document.getElementById('txnType').value = 'expense'; txnModal.showModal(); };
    settingsBtn.onclick = () => {
        document.getElementById('exchangeRate').value = exchangeRate;
        document.getElementById('baseDate').value = baseDate;
        document.getElementById('baseIpc').value = baseIPC;
        settingsModal.showModal();
    };
    reportsBtn.onclick = async () => {
        const report = await generateMonthlyReport();
        document.getElementById('reportContent').innerHTML = `
            <p>Ingresos - Gastos = ${report.nominalProfit.toFixed(2)} Bs (nominal)</p>
            <p>Inflación estimada del mes: ${(report.monthlyInflation*100).toFixed(1)}%</p>
            <p><strong>Ganancia real (ajustada): ${report.realProfit.toFixed(2)} Bs</strong></p>
            <small>Nota: la inflación es un estimado. Para mayor precisión actualiza los datos manualmente.</small>
        `;
        reportsModal.showModal();
    };

    // Guardar transacción
    document.getElementById('saveTxnBtn').onclick = (e) => {
        e.preventDefault();
        const type = document.getElementById('txnType').value;
        const amount = document.getElementById('txnAmount').value;
        const category = document.getElementById('txnCategory').value;
        const description = document.getElementById('txnDesc').value;
        if (!amount) return alert('Ingresa un monto');
        addTransaction(type, amount, category, description);
        txnModal.close();
        document.getElementById('txnAmount').value = '';
        document.getElementById('txnCategory').value = '';
        document.getElementById('txnDesc').value = '';
    };

    document.getElementById('cancelModalBtn').onclick = () => txnModal.close();
    document.getElementById('closeReportBtn').onclick = () => reportsModal.close();

    // Guardar configuración
    document.getElementById('saveSettingsBtn').onclick = (e) => {
        e.preventDefault();
        const newRate = document.getElementById('exchangeRate').value;
        const newBaseDate = document.getElementById('baseDate').value;
        const newBaseIpc = document.getElementById('baseIpc').value;
        saveSettings(newRate, newBaseDate, newBaseIpc);
        settingsModal.close();
    };

    // Botón para obtener tasa desde API (ejemplo gratuita)
    document.getElementById('fetchRateBtn').onclick = async () => {
        try {
            // Usamos API gratuita de ExchangeRate-API o una específica para Venezuela
            // Como ejemplo, una API pública (puedes cambiarla)
            const res = await fetch('https://pydolarve.org/api/v1/dollar?monitor=enparalelovzla');
            const data = await res.json();
            const rate = data.price;
            document.getElementById('exchangeRate').value = rate;
        } catch (err) {
            alert('No se pudo obtener la tasa. Puedes ingresarla manualmente.');
        }
    };
});

// ==================== PWA: REGISTRAR SERVICE WORKER ====================
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(reg => console.log('Service Worker registrado', reg)).catch(err => console.log('Error SW', err));
}