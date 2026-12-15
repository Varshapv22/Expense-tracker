import './bootstrap';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const state = {
	token: localStorage.getItem('expense-tracker-token'),
	user: null,
	period: 'month',
	dashboard: null,
	transactions: [],
	accounts: [],
	categories: [],
	budget: null,
	currency: 'INR',
	authMode: 'login',
	transactionPage: 1,
	lastPage: 1,
	planning: {},
};

const periodLabels = { day: 'today', week: 'this week', month: 'this month', year: 'this year' };
const categoryIcons = { food: '◉', groceries: '⌂', housing: '⌂', transport: '↗', shopping: '◇', health: '✳', salary: '↙', entertainment: '♫', utilities: 'ϟ', other: '◌' };
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[char]);
const money = (value, currency = state.currency) => {
	try {
		return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));
	} catch {
		return `${currency} ${Number(value || 0).toLocaleString('en-IN')}`;
	}
};

async function api(path, options = {}) {
	const headers = { Accept: 'application/json', ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers };
	if (state.token) headers.Authorization = `Bearer ${state.token}`;

	const response = await fetch(`/api${path}`, { ...options, headers });
	if (response.status === 204) return null;

	const result = await response.json().catch(() => ({}));
	if (!response.ok) {
		if (response.status === 401) signOut(false);
		const validationError = Object.values(result.errors || {}).flat()[0];
		throw new Error(validationError || result.message || 'Something went wrong. Please try again.');
	}

	return result;
}

function showToast(message) {
	const toast = $('#toast');
	toast.textContent = message;
	toast.classList.add('show');
	window.clearTimeout(showToast.timeout);
	showToast.timeout = window.setTimeout(() => toast.classList.remove('show'), 2800);
}

function setAuthMode(mode) {
	state.authMode = mode;
	const registering = mode === 'register';
	const resetting = mode === 'reset';
	$('#passwordField').hidden = mode === 'forgot';
	$('#authPassword').required = mode !== 'forgot';
	$('#forgotPasswordButton').hidden = mode !== 'login';
	$$('.auth-switch button').forEach((button) => button.classList.toggle('selected', button.dataset.authMode === mode));
	$('#nameField').hidden = !registering;
	$('#confirmField').hidden = !registering && !resetting;
	$('#authEyebrow').textContent = registering ? 'A FRESH START' : 'YOUR FINANCIAL HOME';
	$('#authHeading').textContent = registering ? 'Create your account' : 'Welcome back';
	$('#authDescription').textContent = registering ? 'Start bringing your finances into focus.' : 'Sign in to pick up where you left off.';
	$('#authSubmit').innerHTML = `${registering ? 'Create my account' : 'Sign in to your account'} <span>→</span>`;
	$('#authPassword').autocomplete = registering ? 'new-password' : 'current-password';
    if (mode === 'forgot' || resetting) {
        $('#authHeading').textContent = resetting ? 'Set a new password' : 'Recover your account';
        $('#authDescription').textContent = resetting ? 'Choose a new password for your account.' : 'Enter your email to receive a password reset link.';
        $('#authSubmit').textContent = resetting ? 'Reset password' : 'Send reset link';
    }
	$('#authMessage').textContent = '';
}

async function submitAuth(event) {
	event.preventDefault();
    if (['forgot', 'reset'].includes(state.authMode)) {
        const button = $('#authSubmit');
        button.disabled = true;
        try {
            const resetting = state.authMode === 'reset';
            const result = await api(resetting ? '/reset-password' : '/forgot-password', { method: 'POST', body: JSON.stringify({
                email: $('#authEmail').value.trim(), token: new URLSearchParams(location.search).get('reset_token'),
                password: $('#authPassword').value, password_confirmation: $('#authConfirm').value,
            }) });
            if (resetting) {
                history.replaceState({}, '', location.pathname);
                $('#authPassword').value = '';
                $('#authConfirm').value = '';
                setAuthMode('login');
            }
            $('#authMessage').textContent = result.message;
        } catch (error) { $('#authMessage').textContent = error.message; }
        finally { button.disabled = false; }
        return;
    }
	const registering = state.authMode === 'register';
	const message = $('#authMessage');
	message.textContent = '';

	const credentials = {
		email: $('#authEmail').value.trim(),
		password: $('#authPassword').value,
	};
	if (registering) {
		credentials.name = $('#authName').value.trim();
		credentials.password_confirmation = $('#authConfirm').value;
	}

	const submit = $('#authSubmit');
	submit.disabled = true;
	try {
		const result = await api(registering ? '/register' : '/login', {
			method: 'POST',
			body: JSON.stringify(credentials),
		});
		state.token = result.token;
		state.user = result.user;
		localStorage.setItem('expense-tracker-token', state.token);
		await enterApp();
	} catch (error) {
		message.textContent = error.message;
	} finally {
		submit.disabled = false;
	}
}

function signOut(revokeToken = true) {
	const token = state.token;
	state.token = null;
	state.user = null;
	localStorage.removeItem('expense-tracker-token');
	$('#appShell').hidden = true;
	$('#authScreen').hidden = false;
	if (revokeToken && token) {
		fetch('/api/logout', { method: 'POST', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } }).catch(() => {});
	}
}

async function enterApp() {
	$('#authScreen').hidden = true;
	$('#appShell').hidden = false;

	try {
		state.user = state.user || await api('/user');
		$('#userName').textContent = state.user.name;
		$('#userAvatar').textContent = (state.user.name || 'U').trim().slice(0, 1).toUpperCase();

		const [accounts, categoryRoots] = await Promise.all([api('/accounts'), api('/categories')]);
		state.accounts = accounts;
		state.categories = categoryRoots.flatMap((category) => [category, ...(category.children || [])]);

		if (!state.accounts.length) {
			state.accounts.push(await api('/accounts', {
				method: 'POST',
				body: JSON.stringify({ name: 'Cash', type: 'cash', opening_balance: 0, currency: 'INR' }),
			}));
		}

		if (!state.categories.length) {
			const defaults = [['Food', 'expense'], ['Housing', 'expense'], ['Transport', 'expense'], ['Shopping', 'expense'], ['Health', 'expense'], ['Entertainment', 'expense'], ['Salary', 'income'], ['Other', 'expense']];
			for (const [name, type] of defaults) {
				state.categories.push(await api('/categories', { method: 'POST', body: JSON.stringify({ name, type }) }));
			}
		}

		state.currency = state.accounts[0]?.currency || 'INR';
		updateTransactionOptions();
		await refreshDashboard();
	} catch (error) {
		showToast(error.message);
	}
}

async function refreshDashboard() {
	const [dashboard, transactions, budget] = await Promise.all([
		api(`/dashboard?period=${encodeURIComponent(state.period)}`),
		api(`/transactions?${transactionQuery()}`),
		api('/budget'),
	]);
	state.dashboard = dashboard;
	state.transactions = transactions.data || transactions;
	state.lastPage = transactions.last_page || 1;
	updatePagination();
	state.budget = budget;
	renderDashboard();
	await refreshPlanning();
}

function renderDashboard() {
	if (!state.dashboard) return;
	const data = state.dashboard;
	const now = new Date();
	const hour = now.getHours();
	const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
	$('#pageTitle').textContent = `${greeting}, ${state.user?.name?.trim().split(/\s+/)[0] || 'there'}`;
	$('#pageSubtitle').textContent = `Here’s your financial picture for ${periodLabels[data.period] || 'this month'}.`;

	$('#balanceValue').textContent = money(data.balance);
	$('#incomeValue').textContent = money(data.income_total);
	$('#expenseValue').textContent = money(data.expense_total);
	$('#netValue').textContent = money(data.net);
	$('#incomeNote').textContent = `Received ${periodLabels[data.period] || 'this month'}`;
	$('#expenseNote').textContent = `Spent ${periodLabels[data.period] || 'this month'}`;
	$('#savingsNote').textContent = data.savings_rate === null ? 'Income minus expenses' : `${data.savings_rate}% savings rate`;
	$('#savingsBadge').textContent = Number(data.net) >= 0 ? 'You’re in the green' : 'Spending is above income';

	const maxTotal = Math.max(Number(data.income_total), Number(data.expense_total), 1);
	$('#incomeTrack').style.width = `${Math.max(3, Number(data.income_total) / maxTotal * 100)}%`;
	$('#expenseTrack').style.width = `${Math.max(3, Number(data.expense_total) / maxTotal * 100)}%`;
	$('#netValue').style.color = Number(data.net) < 0 ? '#d28668' : '';

	renderChart(data.cash_flow || [], data.period);
	renderCategories(data.category_breakdown || []);
	renderTransactions($('#recentRows'), data.recent_transactions || [], false);
	renderTransactions($('#allRows'), state.transactions, true);
	renderAccounts();
	renderBudget(data);
	renderInsight(data);
}

function renderChart(rows, period) {
	const chart = $('#cashFlowChart');
	const labels = $('#chartLabels');
	if (!rows.length) {
		chart.innerHTML = '<div class="empty-state">Your cash flow will appear here as you add transactions.</div>';
		labels.innerHTML = '';
		return;
	}

	let points = rows;
	if (period !== 'year' && points.length > 14) {
		const stride = Math.ceil(points.length / 14);
		points = points.filter((_, index) => index % stride === 0 || index === points.length - 1);
	}
	const max = Math.max(1, ...points.flatMap((row) => [Number(row.income), Number(row.expense)]));
	chart.innerHTML = points.map((row) => `<div class="chart-column" title="${escapeHtml(row.date)}"><i class="chart-bar" style="height:${Math.max(2, Number(row.income) / max * 100)}%"></i><i class="chart-bar expense" style="height:${Math.max(2, Number(row.expense) / max * 100)}%"></i></div>`).join('');
	const selected = [points[0], points[Math.floor((points.length - 1) / 2)], points.at(-1)];
	labels.innerHTML = selected.map((row) => {
		const date = period === 'year' ? new Date(`${row.date}-01T00:00:00`) : new Date(`${row.date}T00:00:00`);
		const format = period === 'year' ? { month: 'short' } : { day: 'numeric', month: 'short' };
		return `<span>${date.toLocaleDateString('en-IN', format)}</span>`;
	}).join('');
}

function renderCategories(rows) {
	const root = $('#categoryBreakdown');
	if (!rows.length) {
		root.innerHTML = '<div class="empty-state">No expenses to break down yet.</div>';
		return;
	}
	const maximum = Math.max(...rows.map((row) => Number(row.total)));
	root.innerHTML = rows.slice(0, 6).map((row) => {
		const icon = categoryIcons[String(row.category).toLowerCase()] || '◌';
		const width = Math.max(4, Number(row.total) / maximum * 100);
		return `<div class="category-row"><span class="category-icon">${icon}</span><span class="category-name">${escapeHtml(row.category)}</span><span class="category-amount">${money(row.total)}</span><div class="category-progress"><i style="width:${width}%"></i></div></div>`;
	}).join('');
}

function renderTransactions(root, rows, deletable) {
	if (!rows?.length) {
		root.innerHTML = `<tr><td colspan="${deletable ? 6 : 5}" class="table-empty">No transactions yet. Add your first one to see it here.</td></tr>`;
		return;
	}

	root.innerHTML = rows.map((row) => {
		const category = typeof row.category === 'object' ? row.category?.name : row.category;
		const account = typeof row.account === 'object' ? row.account?.name : row.account;
		const date = row.transaction_date ? new Date(`${row.transaction_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
		const sign = row.type === 'income' ? '+' : row.type === 'transfer' ? '↔' : '−';
		const icon = row.type === 'income' ? '↙' : row.type === 'transfer' ? '⇄' : categoryIcons[String(category || '').toLowerCase()] || '◌';
		const deleteButton = deletable ? `<td><label class="link-button">${row.receipt_path ? 'Replace receipt' : 'Attach receipt'}<input type="file" hidden data-upload-receipt="${Number(row.id)}" accept="image/jpeg,image/png,application/pdf"></label>${row.receipt_path ? `<button class="link-button" data-download-receipt="${Number(row.id)}">Download receipt</button><button class="link-button" data-remove-receipt="${Number(row.id)}">Remove receipt</button>` : ''} <button class="link-button" data-delete-transaction="${Number(row.id)}">Delete</button></td>` : '';
		return `<tr><td><span class="transaction-cell"><span class="transaction-icon">${icon}</span><span class="transaction-meta"><strong>${escapeHtml(row.title)}</strong><small>${escapeHtml(row.note || row.type || '')}</small></span></span></td><td><span class="category-chip">${escapeHtml(category || row.type || 'General')}</span></td><td>${escapeHtml(date)}</td><td>${escapeHtml(account || '—')}</td><td class="amount-cell ${row.type === 'income' ? 'income' : ''}">${sign}${money(row.amount)}</td>${deleteButton}</tr>`;
	}).join('');
}

function renderAccounts() {
	const list = $('#accountList');
	const grid = $('#accountsGrid');
	if (!state.accounts.length) {
		list.innerHTML = '<div class="table-empty">No accounts yet.</div>';
		grid.innerHTML = list.innerHTML;
		return;
	}

	const rows = state.accounts.map((account) => {
		const glyph = account.type === 'cash' ? '◉' : account.type === 'credit_card' ? '▤' : '▣';
		return `<div class="account-row"><span class="account-glyph">${glyph}</span><span class="account-info"><strong>${escapeHtml(account.name)}</strong><small>${escapeHtml(String(account.type).replaceAll('_', ' '))} · ${escapeHtml(account.currency || 'INR')}</small></span><strong class="account-balance">${money(account.opening_balance, account.currency || state.currency)}</strong></div>`;
	});
	list.innerHTML = rows.join('');
	grid.innerHTML = state.accounts.map((account, index) => `<article class="account-card">${rows[index]}<div class="account-card-balance">${money(account.opening_balance, account.currency || state.currency)}</div><div class="account-card-label">Opening balance · ${escapeHtml(account.currency || 'INR')}</div></article>`).join('');
}

function renderBudget(data) {
	const limit = Number(state.budget?.monthly_limit ?? data.budget?.monthly_limit ?? 0);
	const spent = Number(state.budget?.spent || 0);
	const remaining = limit - spent;
	$('#budgetLimit').value = limit || '';
	$('#budgetSpent').textContent = money(spent);
	$('#budgetRemaining').textContent = limit ? (remaining >= 0 ? `${money(remaining)} left in your monthly budget.` : `${money(Math.abs(remaining))} over your monthly budget.`) : 'Set a budget to see your progress.';
	$('#budgetTrack').style.width = `${limit ? Math.min(100, spent / limit * 100) : 0}%`;
	$('#budgetTrack').style.background = spent > limit && limit ? '#d28668' : '';
}

function renderInsight(data) {
	const net = Number(data.net || 0);
	const content = !Number(data.income_total) && !Number(data.expense_total)
		? 'Add a transaction to see your progress for the month.'
		: net >= 0
			? `You’re keeping ${money(net)} of your income this period. That’s a little more breathing room for what matters to you.`
			: `You’ve spent ${money(Math.abs(net))} more than you earned this period. Your category breakdown can help you find where it went.`;
	$('#insightContent').innerHTML = `<span class="insight-emoji">${net < 0 ? '✳' : '🌱'}</span>${escapeHtml(content)}`;
}

function updateTransactionOptions() {
	const accountOptions = state.accounts.map((account) => `<option value="${Number(account.id)}">${escapeHtml(account.name)}</option>`).join('');
	$('#txnAccount').innerHTML = accountOptions;
	$('#txnToAccount').innerHTML = accountOptions;
    $('#recurringAccount').innerHTML = accountOptions;
    $('#filterAccount').innerHTML = '<option value="">All accounts</option>' + accountOptions;
    $('#filterCategory').innerHTML = '<option value="">All categories</option>' + state.categories.map((c) => `<option value="${Number(c.id)}">${escapeHtml(c.name)}</option>`).join('');
    $('#budgetCategory').innerHTML = state.categories.filter((c) => c.type === 'expense').map((c) => `<option value="${Number(c.id)}">${escapeHtml(c.name)}</option>`).join('');
    updateRecurringCategories();
	updateCategoryOptions();
}

function updateCategoryOptions() {
	const type = $('#txnType').value;
	const categories = state.categories.filter((category) => category.type === type);
	$('#txnCategory').innerHTML = '<option value="">Uncategorized</option>' + categories.map((category) => `<option value="${Number(category.id)}">${escapeHtml(category.name)}</option>`).join('');
}

function showModal(selector) {
	$(selector).classList.add('open');
}

function closeModals() {
	$$('.modal-backdrop').forEach((modal) => modal.classList.remove('open'));
}

function navigate(view) {
	const titles = {
		overview: ['OVERVIEW', `${new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'}, ${state.user?.name?.split(/\s+/)[0] || 'there'}`, `Here’s your financial picture for ${periodLabels[state.period] || 'this month'}.`],
		transactions: ['TRANSACTIONS', 'Your transactions', 'A clear view of where your money is going.'],
		accounts: ['ACCOUNTS', 'Your accounts', 'All the places you keep your money.'],
		bills: ['BILLS', 'Your bills', 'Keep upcoming payments in view.'],
		subscriptions: ['SUBSCRIPTIONS', 'Your subscriptions', 'Track your renewals.'],
		recurring: ['RECURRING', 'Regular income and expenses', 'Manage automatic entries.'],
		budget: ['MONTHLY BUDGET', 'A plan that feels right', 'Keep your spending aligned with your priorities.'],
	};
	$$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
	$$('.page-view').forEach((section) => { section.hidden = section.id !== `${view}View`; });
	const [section, title, subtitle] = titles[view] || titles.overview;
	$('#sectionName').textContent = section;
	$('#pageTitle').textContent = title;
	$('#pageSubtitle').textContent = subtitle;
}

async function submitTransaction(event) {
	event.preventDefault();
	const error = $('#transactionError');
	error.textContent = '';
	const type = $('#txnType').value;
	const payload = {
		type,
		title: $('#txnTitle').value.trim(),
		amount: Number($('#txnAmount').value),
		account_id: Number($('#txnAccount').value),
		transaction_date: $('#txnDate').value,
		note: $('#txnNote').value.trim() || null,
	};
	if (type !== 'transfer' && $('#txnCategory').value) payload.category_id = Number($('#txnCategory').value);
	if (type === 'transfer') payload.to_account_id = Number($('#txnToAccount').value);

	const submit = event.submitter;
	submit.disabled = true;
	try {
        const receipt = $('#txnReceipt').files[0];
        if (receipt && receipt.size > 5 * 1024 * 1024) throw new Error('Receipt must be 5 MB or smaller.');
        const transaction = await api('/transactions', { method: 'POST', body: JSON.stringify(payload) });
        if (receipt) {
            const form = new FormData(); form.append('receipt', receipt);
            try { await api(`/transactions/${transaction.id}/receipt`, { method: 'POST', body: form }); }
            catch (error) { window.setTimeout(() => showToast(`Transaction saved. Receipt upload failed: ${error.message}. Retry from the transactions list.`), 3000); }
        }
		closeModals();
		$('#transactionForm').reset();
		$('#txnDate').value = new Date().toISOString().slice(0, 10);
		$('#txnType').value = 'expense';
		$$('.type-switch button').forEach((button) => button.classList.toggle('selected', button.dataset.type === 'expense'));
		$('#toAccountField').hidden = true;
		$('#categoryField').hidden = false;
		updateCategoryOptions();
		await refreshDashboard();
		showToast('Transaction saved.');
	} catch (failure) {
		error.textContent = failure.message;
	} finally {
		submit.disabled = false;
	}
}

async function submitAccount(event) {
	event.preventDefault();
	const error = $('#accountError');
	error.textContent = '';
	const submit = event.submitter;
	submit.disabled = true;
	try {
		const account = await api('/accounts', {
			method: 'POST',
			body: JSON.stringify({
				name: $('#accountName').value.trim(),
				type: $('#accountType').value,
				opening_balance: Number($('#accountBalance').value || 0),
				currency: $('#accountCurrency').value,
			}),
		});
		state.accounts.push(account);
		state.currency = state.accounts[0]?.currency || 'INR';
		updateTransactionOptions();
		renderAccounts();
		closeModals();
		$('#accountForm').reset();
		$('#accountBalance').value = '0';
		await refreshDashboard();
		showToast('Account added.');
	} catch (failure) {
		error.textContent = failure.message;
	} finally {
		submit.disabled = false;
	}
}

async function submitBudget(event) {
	event.preventDefault();
	const message = $('#budgetMessage');
	message.textContent = '';
	try {
		await api('/budget', {
			method: 'POST',
			body: JSON.stringify({ monthly_limit: Number($('#budgetLimit').value) }),
		});
		state.budget = await api('/budget');
		renderBudget(state.dashboard);
		await refreshPlanning();
		showToast('Monthly budget saved.');
	} catch (failure) {
		message.textContent = failure.message;
	}
}

document.addEventListener('DOMContentLoaded', () => {
    setupFeatures();
    $('#authSubmit').disabled = false;
	$$('.auth-switch button').forEach((button) => button.addEventListener('click', () => setAuthMode(button.dataset.authMode)));
	$('#authForm').addEventListener('submit', submitAuth);
	$('#logoutButton').addEventListener('click', () => signOut());
	$('#periodSelect').addEventListener('change', async (event) => {
		state.period = event.target.value;
		$('#pageSubtitle').textContent = `Here’s your financial picture for ${periodLabels[state.period]}.`;
		try { await refreshDashboard(); } catch (error) { showToast(error.message); }
	});
	$('#addTransactionButton').addEventListener('click', () => showModal('#transactionModal'));
	$('#addTransactionButton2').addEventListener('click', () => showModal('#transactionModal'));
	$('#addAccountButton').addEventListener('click', () => showModal('#accountModal'));
	$$('[data-close-modal]').forEach((button) => button.addEventListener('click', closeModals));
	$$('.modal-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => { if (event.target === backdrop) closeModals(); }));
	$$('.type-switch button').forEach((button) => button.addEventListener('click', () => {
		$$('.type-switch button').forEach((item) => item.classList.toggle('selected', item === button));
		$('#txnType').value = button.dataset.type;
		const transfer = button.dataset.type === 'transfer';
		$('#toAccountField').hidden = !transfer;
		$('#categoryField').hidden = transfer;
		updateCategoryOptions();
	}));
	$('#transactionForm').addEventListener('submit', submitTransaction);
	$('#accountForm').addEventListener('submit', submitAccount);
	$('#budgetForm').addEventListener('submit', submitBudget);
	$('#txnDate').value = new Date().toISOString().slice(0, 10);
	$('#mainNav').addEventListener('click', (event) => {
		const button = event.target.closest('[data-view]');
		if (button) navigate(button.dataset.view);
	});
	$$('[data-open-view]').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.openView)));
	document.addEventListener('click', async (event) => {
		const button = event.target.closest('[data-delete-transaction]');
		if (!button || !window.confirm('Delete this transaction?')) return;
		try {
			await api(`/transactions/${button.dataset.deleteTransaction}`, { method: 'DELETE' });
			await refreshDashboard();
			showToast('Transaction deleted.');
		} catch (error) {
			showToast(error.message);
		}
	});

	if (state.token) enterApp();
	else {
		$('#authScreen').hidden = false;
		$('#appShell').hidden = true;
	}
});

function transactionQuery(includePage = true) {
    const query = new URLSearchParams();
    for (const [key, value] of new FormData($('#transactionFilters'))) if (value) query.set(key, value);
    if (includePage) query.set('page', state.transactionPage);
    return query;
}
function updatePagination() {
    $('#transactionPage').textContent = `Page ${state.transactionPage} of ${state.lastPage}`;
    $('#previousTransactions').disabled = state.transactionPage <= 1;
    $('#nextTransactions').disabled = state.transactionPage >= state.lastPage;
}
async function loadTransactions() {
    const data = await api(`/transactions?${transactionQuery()}`);
    state.transactions = data.data;
    state.lastPage = data.last_page;
    if (state.transactionPage > state.lastPage) { state.transactionPage = state.lastPage; return loadTransactions(); }
    renderTransactions($('#allRows'), state.transactions, true);
    updatePagination();
}
async function downloadFile(path, filename) {
    const response = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${state.token}`, Accept: 'application/json' } });
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(Object.values(error.errors || {}).flat()[0] || error.message || 'Download failed.');
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/)?.[1] || filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function updateRecurringCategories() {
    $('#recurringCategory').innerHTML = '<option value="">Uncategorized</option>' + state.categories.filter((c) => c.type === $('#recurringType').value).map((c) => `<option value="${Number(c.id)}">${escapeHtml(c.name)}</option>`).join('');
}
async function refreshPlanning() {
    const [bills, subscriptions, recurring, budgets, reminders] = await Promise.all([
        api('/bills'), api('/subscriptions'), api('/recurring-transactions'), api('/category-budgets'), api('/reminders'),
    ]);
    state.planning = { bills, subscriptions, recurring, budgets };
    const actions = (resource, row, active, label) => `<div><button class="link-button" data-toggle-resource="${resource}" data-id="${Number(row.id)}">${escapeHtml(label)}</button><button class="link-button" data-edit-resource="${resource}" data-id="${Number(row.id)}">Edit</button><button class="link-button" data-delete-resource="${resource}" data-id="${Number(row.id)}">Delete</button></div>`;
    $('#billsList').innerHTML = bills.map((r) => `<div class="feature-row"><div><strong>${escapeHtml(r.name)} · ${money(r.amount)}</strong><small>${escapeHtml(r.due_date)} · ${escapeHtml(r.recurrence)} · ${r.is_paid ? 'Paid' : 'Unpaid'}</small></div>${actions('bills', r, r.is_paid, r.is_paid ? 'Mark unpaid' : 'Mark paid')}</div>`).join('') || '<p>No bills yet.</p>';
    $('#subscriptionsList').innerHTML = subscriptions.map((r) => `<div class="feature-row"><div><strong>${escapeHtml(r.name)} · ${money(r.amount)}</strong><small>${escapeHtml(r.next_billing_date)} · ${escapeHtml(r.billing_cycle)} · ${r.is_active ? 'Active' : 'Paused'}</small></div>${actions('subscriptions', r, r.is_active, r.is_active ? 'Pause' : 'Resume')}</div>`).join('') || '<p>No subscriptions yet.</p>';
    $('#recurringList').innerHTML = recurring.map((r) => `<div class="feature-row"><div><strong>${escapeHtml(r.title)} · ${money(r.amount)}</strong><small>${escapeHtml(r.next_due_date)} · ${escapeHtml(r.frequency)} · ${r.is_active ? 'Active' : 'Paused'}</small></div>${actions('recurring-transactions', r, r.is_active, r.is_active ? 'Pause' : 'Resume')}</div>`).join('') || '<p>No recurring transactions yet.</p>';
    $('#categoryBudgetsList').innerHTML = budgets.map((r) => `<div class="feature-row"><div><strong>${escapeHtml(r.category?.name)}: ${money(r.spent)} / ${money(r.monthly_limit)}</strong><small>${r.alert === 'over' ? 'Budget reached or exceeded' : r.alert === 'near' ? 'At least 80% of budget spent' : 'Within budget'}</small></div><button class="link-button" data-delete-resource="category-budgets" data-id="${Number(r.id)}">Remove</button></div>`).join('') || '<p>No category budgets yet.</p>';
    const budgetAlerts = budgets.filter((r) => r.alert).map((r) => `<p class="feature-alert">${escapeHtml(r.category?.name)}: ${r.alert === 'over' ? 'budget reached or exceeded' : '80% of budget spent'} (${money(r.spent)} / ${money(r.monthly_limit)}).</p>`);
    if (Number(state.budget?.monthly_limit) > 0 && Number(state.budget.spent) >= Number(state.budget.monthly_limit) * .8) budgetAlerts.unshift('<p class="feature-alert">Your monthly spending has reached at least 80% of your total budget.</p>');
    $('#remindersList').innerHTML = [...budgetAlerts, ...reminders.map((r) => `<p class="feature-alert">${escapeHtml(r.kind)}: ${escapeHtml(r.name)} · ${money(r.amount)} · ${escapeHtml(r.date)}${r.date < new Date().toLocaleDateString('en-CA') ? ' (overdue)' : ''}</p>`)].join('') || '<p>No upcoming payments or budget alerts. Payments due in the next 7 days appear here.</p>';
}
function setupFeatures() {
    const safe = (fn) => async (event) => { try { await fn(event); } catch (error) { showToast(error.message); } };
    $('#forgotPasswordButton').addEventListener('click', () => setAuthMode('forgot'));
    const params = new URLSearchParams(location.search);
    if (params.has('reset_token')) { signOut(false); setAuthMode('reset'); $('#authEmail').value = params.get('email') || ''; }
    $('#transactionFilters').addEventListener('submit', safe(async (event) => { event.preventDefault(); state.transactionPage = 1; await loadTransactions(); }));
    $('#transactionFilters').addEventListener('reset', () => setTimeout(safe(async () => { state.transactionPage = 1; await loadTransactions(); }), 0));
    for (const [id, delta] of [['previousTransactions', -1], ['nextTransactions', 1]]) $( `#${id}`).addEventListener('click', safe(async () => { state.transactionPage += delta; await loadTransactions(); }));
    $('#exportTransactions').addEventListener('click', safe(() => downloadFile(`/transactions/export?${transactionQuery(false)}`, 'transactions.csv')));
    $('#recurringType').addEventListener('change', updateRecurringCategories);
    for (const [formId, resource] of [['billForm', 'bills'], ['subscriptionForm', 'subscriptions'], ['recurringForm', 'recurring-transactions'], ['categoryBudgetForm', 'category-budgets']]) {
        $(`#${formId}`).addEventListener('submit', safe(async (event) => {
            event.preventDefault();
            const form = event.target, button = event.submitter;
            const data = Object.fromEntries(new FormData(form));
            if (!data.category_id) delete data.category_id;
            button.disabled = true;
            try {
                const id = form.dataset.editId;
                await api(`/${resource}${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) });
                delete form.dataset.editId; form.reset(); button.textContent = button.dataset.originalText || button.textContent;
                updateRecurringCategories(); await refreshPlanning(); showToast('Saved.');
            } finally { button.disabled = false; }
        }));
    }
    document.addEventListener('change', safe(async (event) => {
        const input = event.target.closest('[data-upload-receipt]');
        if (!input?.files[0]) return;
        if (input.files[0].size > 5 * 1024 * 1024) throw new Error('Receipt must be 5 MB or smaller.');
        const body = new FormData(); body.append('receipt', input.files[0]);
        await api(`/transactions/${input.dataset.uploadReceipt}/receipt`, { method: 'POST', body });
        await loadTransactions(); showToast('Receipt saved.');
    }));
    document.addEventListener('click', safe(async (event) => {
        const download = event.target.closest('[data-download-receipt]');
        if (download) { await downloadFile(`/transactions/${download.dataset.downloadReceipt}/receipt`, `receipt-${download.dataset.downloadReceipt}`); return; }
        const remove = event.target.closest('[data-remove-receipt]');
        if (remove && confirm('Remove this receipt?')) { await api(`/transactions/${remove.dataset.removeReceipt}/receipt`, { method: 'DELETE' }); await loadTransactions(); return; }
        const button = event.target.closest('[data-delete-resource], [data-toggle-resource], [data-edit-resource]');
        if (!button) return;
        const resource = button.dataset.deleteResource || button.dataset.toggleResource || button.dataset.editResource;
        const group = { bills: 'bills', subscriptions: 'subscriptions', 'recurring-transactions': 'recurring', 'category-budgets': 'budgets' }[resource];
        const row = state.planning[group].find((r) => r.id === Number(button.dataset.id));
        if (button.dataset.editResource) {
            const form = $({ bills: '#billForm', subscriptions: '#subscriptionForm', 'recurring-transactions': '#recurringForm' }[resource]);
            form.dataset.editId = row.id;
            for (const input of form.elements) if (input.name && row[input.name] !== undefined) input.value = row[input.name] ?? '';
            if (resource === 'recurring-transactions') { updateRecurringCategories(); $('#recurringCategory').value = row.category_id || ''; }
            const submit = form.querySelector('button'); submit.dataset.originalText ||= submit.textContent; submit.textContent = 'Save changes'; form.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }
        if (button.dataset.deleteResource) {
            if (!confirm('Delete this item?')) return;
            await api(`/${resource}/${row.id}`, { method: 'DELETE' });
        } else {
            const field = resource === 'bills' ? 'is_paid' : 'is_active';
            await api(`/${resource}/${row.id}`, { method: 'PUT', body: JSON.stringify({ [field]: !row[field] }) });
        }
        await refreshPlanning(); showToast('Updated.');
    }));
}
