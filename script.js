// =====================================================================
// 1. CONSTANTS, AUDIO ENGINE & INITIAL STATE
// =====================================================================
const MERCHANT_UPI_ID = '983939939@axl';
const MERCHANT_NAME = 'ColorTrade Pro';
const STORAGE_PREFIX = 'apextrade_colour_matrix_v5_';
const ACCOUNTS_REGISTRY_KEY = 'apextrade_accounts_v5';
const ACTIVE_PHONE_KEY = 'apextrade_active_phone_v5';
const SAVED_SESSION_KEY = 'apextrade_saved_session_v5';
const PENDING_PAYMENTS_KEY = 'apextrade_pending_upi_approvals_v5';
const ADMIN_AUTH_KEY = 'apextrade_admin_unlocked_v5';
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSCODE = 'APEX9839';
const SOUND_PREF_KEY = 'apextrade_sound_v5';

const SoundEngine = (() => {
    let ctx = null;
    let enabled = localStorage.getItem(SOUND_PREF_KEY) !== 'false';

    function ensureContext() {
        if (!enabled) return null;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!ctx) {
            ctx = new AudioCtx();
        }
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        return ctx;
    }

    function tone(freq, duration = 0.08, type = 'sine', gainPeak = 0.06, delay = 0) {
        try {
            const ac = ensureContext();
            if (!ac) return;
            const now = ac.currentTime + delay;
            const osc = ac.createOscillator();
            const gain = ac.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, now);
            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
            osc.connect(gain);
            gain.connect(ac.destination);
            osc.start(now);
            osc.stop(now + duration + 0.02);
        } catch (e) {}
    }

    return {
        click() { tone(620, 0.05, 'triangle', 0.045); },
        tick() { tone(880, 0.045, 'sine', 0.05); },
        win() {
            tone(523.25, 0.12, 'triangle', 0.07, 0);
            tone(659.25, 0.12, 'triangle', 0.07, 0.1);
            tone(783.99, 0.22, 'triangle', 0.08, 0.2);
        },
        isEnabled() { return enabled; },
        toggle() {
            enabled = !enabled;
            localStorage.setItem(SOUND_PREF_KEY, String(enabled));
            if (enabled) tone(700, 0.08, 'sine', 0.05);
            return enabled;
        }
    };
})();

function syncSoundUi() {
    const on = SoundEngine.isEnabled();
    const icon = document.getElementById('soundIcon');
    const label = document.getElementById('soundLabel');
    if (icon) {
        icon.className = on ? 'fa-solid fa-volume-high text-emerald-400' : 'fa-solid fa-volume-xmark text-slate-500';
    }
    if (label) {
        label.textContent = on ? 'SFX ON' : 'SFX OFF';
        label.className = on ? 'hidden sm:inline text-[10px] font-semibold text-emerald-300' : 'hidden sm:inline text-[10px] font-semibold text-slate-500';
    }
}

function toggleSound() {
    SoundEngine.toggle();
    syncSoundUi();
}

function getNumberMeta(num) {
    const n = Number(num);
    if (n === 0) return { num: 0, colours: ['Red', 'Violet'], primaryColour: 'Violet', size: 'Small', ballClass: 'ball-red-violet', textClass: 'text-violet-300' };
    if (n === 5) return { num: 5, colours: ['Green', 'Violet'], primaryColour: 'Violet', size: 'Big', ballClass: 'ball-green-violet', textClass: 'text-violet-300' };
    if ([1, 3, 7, 9].includes(n)) return { num: n, colours: ['Green'], primaryColour: 'Green', size: n >= 5 ? 'Big' : 'Small', ballClass: 'ball-green', textClass: 'text-emerald-300' };
    return { num: n, colours: ['Red'], primaryColour: 'Red', size: n >= 5 ? 'Big' : 'Small', ballClass: 'ball-red', textClass: 'text-rose-300' };
}

function createSeedHistory() {
    const seedNums = [7, 2, 5, 9, 4, 0, 8, 3, 6, 1, 5, 7, 2, 9, 4];
    return seedNums.map((num, idx) => {
        const meta = getNumberMeta(num);
        return {
            period: String(202612070001 + idx),
            number: num,
            colours: meta.colours,
            primaryColour: meta.primaryColour,
            size: meta.size,
            settledAt: 'Settled'
        };
    });
}

const INITIAL_STATE = {
    balance: 0,
    firstDepositClaimed: false,
    totalDeposited: 0,
    totalBonusReceived: 0,
    totalWithdrawn: 0,
    periodCounter: 16,
    history: createSeedHistory(),
    bets: [],
    transactions: []
};

let currentPhone = localStorage.getItem(ACTIVE_PHONE_KEY) || '';
let currentSessionId = localStorage.getItem(SAVED_SESSION_KEY) || '';
let currentUsername = '';
let state = currentPhone ? loadUserState(currentPhone) : JSON.parse(JSON.stringify(INITIAL_STATE));
let pendingApprovals = loadPendingApprovals();
let roundSeconds = 30;
let qrExpirySeconds = 300;
let qrTimerInterval = null;
let withdrawMethod = 'UPI';
let activeSlip = { category: 'Colour', selection: 'Green', payout: 2, unit: 10, qty: 1 };
let activeHistoryTab = 'game';

function loadAccountsRegistry() {
    try {
        const raw = localStorage.getItem(ACCOUNTS_REGISTRY_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (e) {
        return {};
    }
}

function saveAccountsRegistry(registry) {
    try {
        localStorage.setItem(ACCOUNTS_REGISTRY_KEY, JSON.stringify(registry));
    } catch (e) {}
}

function hashPasswordValue(password) {
    let hash = 2166136261;
    for (let i = 0; i < password.length; i++) {
        hash ^= password.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

function generateSessionId(phone, username) {
    const suffix = String(phone).slice(-4);
    const cleanUser = String(username || 'usr').replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase() || 'USR';
    const randPart = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `SID-${cleanUser}${suffix}-${randPart}`;
}

function getUserStorageKey(phone) {
    return `${STORAGE_PREFIX}${phone}`;
}

function loadUserState(phone) {
    try {
        const saved = localStorage.getItem(getUserStorageKey(phone));
        if (saved) return JSON.parse(saved);
    } catch (e) {}
    return JSON.parse(JSON.stringify(INITIAL_STATE));
}

function saveAppState() {
    if (!currentPhone) return;
    try {
        localStorage.setItem(getUserStorageKey(currentPhone), JSON.stringify(state));
    } catch (e) {}
}

function resetDemoState() {
    SoundEngine.click();
    state = JSON.parse(JSON.stringify(INITIAL_STATE));
    roundSeconds = 30;
    saveAppState();
    renderAll();
    showToast('Account ledger reset. Deposit min ₹200 for 100% first bonus.', 'info');
}

function loadPendingApprovals() {
    try {
        const raw = localStorage.getItem(PENDING_PAYMENTS_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) {
        return [];
    }
}

function savePendingApprovals() {
    try {
        localStorage.setItem(PENDING_PAYMENTS_KEY, JSON.stringify(pendingApprovals));
    } catch (e) {}
}

function syncPendingApprovalBadge() {
    const count = pendingApprovals.filter(p => p.status === 'Pending').length;
    const badge = document.getElementById('pendingApprovalBadge');
    const lockIcon = document.getElementById('adminLockBadgeIcon');
    const btnText = document.getElementById('adminApprovalsBtnText');
    const isAdmin = isAdminAuthenticated();
    if (badge) {
        badge.textContent = count;
    }
    if (lockIcon) {
        lockIcon.className = isAdmin ? 'fa-solid fa-user-shield text-emerald-300' : 'fa-solid fa-lock';
    }
    if (btnText) {
        btnText.textContent = isAdmin ? 'Approvals' : 'Admin';
    }
}

function isAdminAuthenticated() {
    try {
        return sessionStorage.getItem(ADMIN_AUTH_KEY) === 'true';
    } catch (e) {
        return false;
    }
}

function setAdminAuthenticated(flag) {
    try {
        if (flag) {
            sessionStorage.setItem(ADMIN_AUTH_KEY, 'true');
        } else {
            sessionStorage.removeItem(ADMIN_AUTH_KEY);
        }
    } catch (e) {}
    syncPendingApprovalBadge();
}

function handleApprovalsButtonClick() {
    SoundEngine.click();
    if (isAdminAuthenticated()) {
        openPendingApprovalsModal();
    } else {
        openAdminLoginModal();
    }
}

function openAdminLoginModal() {
    SoundEngine.click();
    const userInput = document.getElementById('adminUsernameInput');
    const passInput = document.getElementById('adminPasscodeInput');
    if (userInput) userInput.value = '';
    if (passInput) passInput.value = '';
    document.getElementById('adminLoginModal').classList.remove('hidden');
}

function closeAdminLoginModal() {
    SoundEngine.click();
    document.getElementById('adminLoginModal').classList.add('hidden');
}

function verifyAdminLogin() {
    SoundEngine.click();
    const enteredUser = (document.getElementById('adminUsernameInput').value || '').trim().toLowerCase();
    const enteredPass = (document.getElementById('adminPasscodeInput').value || '').trim();

    if (enteredUser !== ADMIN_USERNAME || enteredPass !== ADMIN_PASSCODE) {
        showToast('Invalid Admin ID or Passcode.', 'error');
        return;
    }

    setAdminAuthenticated(true);
    document.getElementById('adminLoginModal').classList.add('hidden');
    showToast('Admin authenticated. Payment Approval Queue unlocked.', 'success');
    openPendingApprovalsModal();
}

function lockAdminSession() {
    SoundEngine.click();
    setAdminAuthenticated(false);
    closePendingApprovalsModal();
    showToast('Admin session locked.', 'info');
}

function openPendingApprovalsModal() {
    SoundEngine.click();
    if (!isAdminAuthenticated()) {
        openAdminLoginModal();
        return;
    }
    renderPendingApprovalsList();
    document.getElementById('pendingApprovalsModal').classList.remove('hidden');
}

function closePendingApprovalsModal() {
    SoundEngine.click();
    document.getElementById('pendingApprovalsModal').classList.add('hidden');
}

function renderPendingApprovalsList() {
    const container = document.getElementById('pendingApprovalsList');
    if (!container) return;
    const pendingItems = pendingApprovals.filter(p => p.status === 'Pending');
    const recentReviewed = pendingApprovals.filter(p => p.status !== 'Pending').slice(0, 6);

    if (!pendingItems.length && !recentReviewed.length) {
        container.innerHTML = `
            <div class="bg-[#0b0f18] border border-white/10 rounded-2xl p-6 text-center text-xs text-slate-400">
                No UPI deposit requests waiting for approval right now.
            </div>
        `;
        return;
    }

    const pendingHtml = pendingItems.length ? pendingItems.map(item => `
        <div class="bg-[#0b0f18] border border-amber-400/35 rounded-2xl p-4 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 font-mono font-bold text-[10px]">PENDING UTR</span>
                        <span class="font-mono font-extrabold text-xs text-cyan-300">@${item.username} (+91 ${item.phone})</span>
                    </div>
                    <div class="font-mono text-xs text-slate-300 mt-1.5">
                        UTR: <strong class="text-white select-all">${item.utr}</strong> • UPI: <span class="text-emerald-300">${item.upiId}</span>
                    </div>
                    <div class="text-[11px] text-slate-400 mt-0.5">
                        Session: <span class="font-mono text-slate-300">${item.sessionId}</span> • ${item.submittedAt}
                    </div>
                </div>
                <div class="text-right">
                    <div class="text-[10px] text-slate-400">Payable: ${formatINR(item.depositAmount)}</div>
                    <div class="font-mono font-black text-base text-emerald-400">Credit ${formatINR(item.totalCredit)}</div>
                    ${item.bonusAmount > 0 ? `<div class="text-[10px] text-violet-300 font-mono">Includes +${formatINR(item.bonusAmount)} 1st Bonus</div>` : ''}
                </div>
            </div>
            <div class="grid grid-cols-2 gap-2.5 pt-1">
                <button onclick="approvePendingPayment('${item.id}')" class="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition active:scale-95 flex items-center justify-center gap-1.5">
                    <i class="fa-solid fa-check"></i>
                    <span>Approve &amp; Credit</span>
                </button>
                <button onclick="rejectPendingPayment('${item.id}')" class="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-extrabold text-xs transition active:scale-95 flex items-center justify-center gap-1.5">
                    <i class="fa-solid fa-xmark"></i>
                    <span>Reject UTR</span>
                </button>
            </div>
        </div>
    `).join('') : `
        <div class="bg-[#0b0f18] border border-white/10 rounded-2xl p-4 text-center text-xs text-slate-400">
            All pending UTR requests have been reviewed.
        </div>
    `;

    const reviewedHtml = recentReviewed.length ? `
        <div class="pt-2 space-y-2">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Recently Reviewed</div>
            ${recentReviewed.map(item => `
                <div class="bg-white/[0.02] border border-white/5 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div class="min-w-0">
                        <span class="font-mono font-bold text-slate-200">UTR ${item.utr}</span>
                        <span class="text-slate-400 font-mono text-[11px] ml-2">@${item.username}</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="font-mono font-bold text-white">${formatINR(item.totalCredit)}</span>
                        <span class="px-2 py-0.5 rounded font-mono text-[10px] font-bold ${item.status === 'Approved' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">${item.status}</span>
                    </div>
                </div>
            `).join('')}
        </div>
    ` : '';

    container.innerHTML = pendingHtml + reviewedHtml;
}

function approvePendingPayment(requestId) {
    SoundEngine.click();
    const reqIdx = pendingApprovals.findIndex(p => p.id === requestId && p.status === 'Pending');
    if (reqIdx === -1) return;

    const reqItem = pendingApprovals[reqIdx];
    reqItem.status = 'Approved';
    reqItem.reviewedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    savePendingApprovals();

    const targetState = (reqItem.phone === currentPhone) ? state : loadUserState(reqItem.phone);
    const bonusToApply = (!targetState.firstDepositClaimed && reqItem.bonusAmount > 0) ? reqItem.bonusAmount : 0;
    const finalCredit = Number((reqItem.depositAmount + bonusToApply).toFixed(2));

    targetState.balance = Number((targetState.balance + finalCredit).toFixed(2));
    targetState.totalDeposited = Number((targetState.totalDeposited + reqItem.depositAmount).toFixed(2));
    targetState.totalBonusReceived = Number((targetState.totalBonusReceived + bonusToApply).toFixed(2));
    if (!targetState.firstDepositClaimed && reqItem.depositAmount >= 200) {
        targetState.firstDepositClaimed = true;
    }

    targetState.transactions.unshift({
        id: 'DEP' + reqItem.utr.slice(-6),
        type: bonusToApply > 0 ? 'Deposit + 100% Bonus' : 'UPI Deposit',
        detail: `Approved UTR ${reqItem.utr} → ${reqItem.upiId}`,
        amount: finalCredit,
        status: 'Credited',
        time: reqItem.reviewedAt
    });

    if (reqItem.phone === currentPhone) {
        state = targetState;
        saveAppState();
        renderAll();
    } else {
        try {
            localStorage.setItem(getUserStorageKey(reqItem.phone), JSON.stringify(targetState));
        } catch (e) {}
    }

    syncPendingApprovalBadge();
    renderPendingApprovalsList();
    SoundEngine.win();
    if (bonusToApply > 0) fireWinConfetti();
    showToast(`Approved UTR ${reqItem.utr} • Credited ${formatINR(finalCredit)} to +91 ${reqItem.phone}!`, 'success');
}

function rejectPendingPayment(requestId) {
    SoundEngine.click();
    const reqItem = pendingApprovals.find(p => p.id === requestId && p.status === 'Pending');
    if (!reqItem) return;

    reqItem.status = 'Rejected';
    reqItem.reviewedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    savePendingApprovals();

    if (reqItem.phone === currentPhone) {
        state.transactions.unshift({
            id: 'REJ' + reqItem.utr.slice(-6),
            type: 'UPI Deposit Rejected',
            detail: `UTR ${reqItem.utr} • ${reqItem.upiId}`,
            amount: 0,
            status: 'Rejected',
            time: reqItem.reviewedAt
        });
        saveAppState();
        renderAll();
    }

    syncPendingApprovalBadge();
    renderPendingApprovalsList();
    showToast(`Rejected UTR ${reqItem.utr} for +91 ${reqItem.phone}.`, 'error');
}

// =====================================================================
// 2. PHONE + USERNAME + PASSWORD LOGIN & PERSISTENT SESSION ID ENGINE
// =====================================================================
function togglePasswordVisibility() {
    SoundEngine.click();
    const input = document.getElementById('loginPasswordInput');
    const icon = document.getElementById('passwordEyeIcon');
    if (!input || !icon) return;
    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'fa-solid fa-eye-slash text-xs text-emerald-400';
    } else {
        input.type = 'password';
        icon.className = 'fa-solid fa-eye text-xs';
    }
}

function refreshSavedSessionBanner() {
    const registry = loadAccountsRegistry();
    const savedSid = localStorage.getItem(SAVED_SESSION_KEY) || '';
    const card = document.getElementById('savedSessionResumeCard');
    const badge = document.getElementById('savedSessionBadge');
    const details = document.getElementById('savedSessionDetails');
    const preview = document.getElementById('activeSessionPreview');

    const matchedEntry = Object.values(registry).find(acc => acc.sessionId === savedSid);
    if (savedSid && matchedEntry && /^[6-9]\d{9}$/.test(matchedEntry.phone)) {
        card.classList.remove('hidden');
        badge.textContent = 'SESSION SAVED';
        badge.className = 'px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-300';
        details.textContent = `${savedSid} • @${matchedEntry.username} (+91 ${matchedEntry.phone})`;
        if (preview) preview.textContent = `Saved SID: ${savedSid}`;
    } else {
        card.classList.add('hidden');
        badge.textContent = 'NO SAVED SESSION';
        badge.className = 'px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[10px] font-mono font-bold text-cyan-300';
        if (preview) preview.textContent = 'Session ID: Generated on Sign In';
    }
}

function resumeWithSavedSessionId() {
    SoundEngine.click();
    const registry = loadAccountsRegistry();
    const savedSid = localStorage.getItem(SAVED_SESSION_KEY) || '';
    const matchedEntry = Object.values(registry).find(acc => acc.sessionId === savedSid);

    if (!matchedEntry) {
        showToast('Saved session not found. Please sign in with phone, username & password.', 'error');
        clearSavedSessionId();
        return;
    }

    currentPhone = matchedEntry.phone;
    currentUsername = matchedEntry.username;
    currentSessionId = matchedEntry.sessionId;
    localStorage.setItem(ACTIVE_PHONE_KEY, currentPhone);
    state = loadUserState(currentPhone);
    saveAppState();
    syncAuthGateVisibility();
    renderAll();
    SoundEngine.win();
    showToast(`Signed in via Session ID ${currentSessionId}`, 'success');
}

function clearSavedSessionId() {
    SoundEngine.click();
    localStorage.removeItem(SAVED_SESSION_KEY);
    currentSessionId = '';
    refreshSavedSessionBanner();
    showToast('Saved Session ID cleared.', 'info');
}

function syncAuthGateVisibility() {
    const gate = document.getElementById('otpAuthGate');
    const registry = loadAccountsRegistry();
    const activeRecord = currentPhone ? registry[currentPhone] : null;
    const sidText = currentSessionId || (activeRecord && activeRecord.sessionId) || '--';

    if (currentPhone && /^\d{10}$/.test(currentPhone) && sidText !== '--') {
        gate.classList.add('hidden');
        const userTag = (activeRecord && activeRecord.username) ? `@${activeRecord.username} • ` : '';
        document.getElementById('headerPhoneValue').textContent = `${userTag}+91 ${currentPhone}`;
        document.getElementById('headerSessionIdValue').textContent = sidText;
    } else {
        gate.classList.remove('hidden');
        document.getElementById('headerPhoneValue').textContent = 'LOCKED';
        document.getElementById('headerSessionIdValue').textContent = '--';
        refreshSavedSessionBanner();
    }
}

function loginWithCredentialsAndSession() {
    SoundEngine.click();
    const rawPhone = (document.getElementById('loginPhoneInput').value || '').replace(/[^0-9]/g, '');
    const rawUsername = (document.getElementById('loginUsernameInput').value || '').trim().toLowerCase();
    const password = document.getElementById('loginPasswordInput').value || '';

    if (!/^[6-9]\d{9}$/.test(rawPhone)) {
        showToast('Enter a valid 10-digit mobile number starting with 6–9.', 'error');
        return;
    }

    if (!/^[a-zA-Z0-9._-]{3,24}$/.test(rawUsername)) {
        showToast('Username must be 3–24 characters (letters, numbers, ., _, -).', 'error');
        return;
    }

    if (password.length < 6) {
        showToast('Password must be at least 6 characters long.', 'error');
        return;
    }

    const registry = loadAccountsRegistry();
    const existing = registry[rawPhone];
    const passHash = hashPasswordValue(password);

    let sessionIdToUse = '';
    if (existing) {
        if (existing.passwordHash !== passHash) {
            showToast('Incorrect password for this mobile number.', 'error');
            return;
        }
        if (existing.username && existing.username !== rawUsername) {
            showToast(`This number is registered with username @${existing.username}.`, 'error');
            return;
        }
        sessionIdToUse = existing.sessionId || generateSessionId(rawPhone, rawUsername);
        existing.sessionId = sessionIdToUse;
        existing.lastLoginAt = new Date().toISOString();
    } else {
        const usernameTaken = Object.values(registry).some(acc => acc.username === rawUsername && acc.phone !== rawPhone);
        if (usernameTaken) {
            showToast(`Username @${rawUsername} is already taken on another number.`, 'error');
            return;
        }
        sessionIdToUse = generateSessionId(rawPhone, rawUsername);
        registry[rawPhone] = {
            phone: rawPhone,
            username: rawUsername,
            passwordHash: passHash,
            sessionId: sessionIdToUse,
            createdAt: new Date().toISOString(),
            lastLoginAt: new Date().toISOString()
        };
    }

    saveAccountsRegistry(registry);

    currentPhone = rawPhone;
    currentUsername = rawUsername;
    currentSessionId = sessionIdToUse;

    localStorage.setItem(ACTIVE_PHONE_KEY, currentPhone);
    localStorage.setItem(SAVED_SESSION_KEY, currentSessionId);

    state = loadUserState(currentPhone);
    saveAppState();
    syncAuthGateVisibility();
    renderAll();

    SoundEngine.win();
    showToast(`Authenticated @${currentUsername} • Session ID ${currentSessionId} saved!`, 'success');
}

function logoutPhoneSession() {
    SoundEngine.click();
    currentPhone = '';
    currentUsername = '';
    localStorage.removeItem(ACTIVE_PHONE_KEY);
    document.getElementById('loginPasswordInput').value = '';
    syncAuthGateVisibility();
    showToast('Signed out. Use saved Session ID or sign in with credentials.', 'info');
}

function exportAccountSnapshot() {
    SoundEngine.click();
    const registry = loadAccountsRegistry();
    const activeAccount = currentPhone ? registry[currentPhone] : null;
    if (!currentPhone || !activeAccount) {
        showToast('Sign in first to generate a session backup snapshot.', 'error');
        return;
    }
    saveAppState();
    const payload = {
        account: activeAccount,
        walletState: state
    };
    try {
        const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
        const temp = document.createElement('textarea');
        temp.value = encoded;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
        showToast('Session & wallet backup copied! Paste on another phone to load.', 'success');
    } catch (e) {
        showToast('Could not create backup snapshot.', 'error');
    }
}

function restoreAccountSnapshot() {
    SoundEngine.click();
    const rawToken = (document.getElementById('snapshotTransferInput').value || '').trim();
    if (!rawToken) {
        showToast('Paste a backup snapshot token first.', 'error');
        return;
    }
    try {
        const decoded = JSON.parse(decodeURIComponent(escape(atob(rawToken))));
        const acc = decoded && decoded.account;
        const wState = decoded && decoded.walletState;
        if (!acc || !/^[6-9]\d{9}$/.test(String(acc.phone || '')) || !acc.sessionId || !wState) {
            showToast('Invalid snapshot format.', 'error');
            return;
        }
        const registry = loadAccountsRegistry();
        registry[acc.phone] = acc;
        saveAccountsRegistry(registry);
        localStorage.setItem(getUserStorageKey(acc.phone), JSON.stringify(wState));
        localStorage.setItem(ACTIVE_PHONE_KEY, acc.phone);
        localStorage.setItem(SAVED_SESSION_KEY, acc.sessionId);

        currentPhone = acc.phone;
        currentUsername = acc.username || '';
        currentSessionId = acc.sessionId;
        state = loadUserState(currentPhone);
        document.getElementById('snapshotTransferInput').value = '';
        syncAuthGateVisibility();
        renderAll();
        SoundEngine.win();
        showToast(`Restored @${currentUsername} (${currentSessionId})!`, 'success');
    } catch (e) {
        showToast('Invalid or corrupted snapshot token.', 'error');
    }
}

// =====================================================================
// 3. LIVE PAYOUT TICKER, TIMER & ROUND SETTLEMENT ENGINE
// =====================================================================
function formatINR(amount) {
    return '₹' + Number(amount || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function getCurrentPeriodString() {
    return String(202612070000 + state.periodCounter);
}

function renderLiveTicker() {
    const entries = [
        'SID-ARJUN42 won ₹1,840 on Green (2.0x)',
        'SID-PRIYA89 claimed +100% First Bonus (₹500 → ₹1,000)',
        'SID-ROHIT17 hit Number 5 • Violet (4.5x)',
        'UPI Settlement active on 983939939@axl • Min Deposit ₹200',
        'SID-NEHA64 withdrew ₹2,400 via Instant UPI (Min ₹500)',
        'SID-VIKAS31 won ₹3,600 on Number 7 (9.0x)'
    ];
    const doubled = [...entries, ...entries];
    const track = document.getElementById('liveTickerTrack');
    track.innerHTML = doubled.map(item =>
        `<span class="inline-flex items-center gap-2 shrink-0"><i class="fa-solid fa-sparkles text-emerald-400 text-[10px]"></i><span>${item}</span></span>`
    ).join('');
}

function startRoundLoop() {
    setInterval(() => {
        roundSeconds--;

        if (roundSeconds <= 5 && roundSeconds > 0) {
            SoundEngine.tick();
            document.getElementById('roundLockOverlay').classList.remove('hidden');
            document.getElementById('lockOverlayCounter').textContent = roundSeconds;
            document.getElementById('lockWarningLabel').textContent = 'Orders locked';
            document.getElementById('marketStatusText').textContent = 'LOCKED';
        } else if (roundSeconds > 5) {
            document.getElementById('roundLockOverlay').classList.add('hidden');
            document.getElementById('lockWarningLabel').textContent = 'Accepting contracts';
            document.getElementById('marketStatusText').textContent = 'LIVE';
        }

        if (roundSeconds <= 0) {
            settleCurrentRound();
            roundSeconds = 30;
            document.getElementById('roundLockOverlay').classList.add('hidden');
        }

        renderTimerDisplay();
    }, 1000);
}

function renderTimerDisplay() {
    const mins = String(Math.floor(roundSeconds / 60)).padStart(2, '0');
    const secs = String(roundSeconds % 60).padStart(2, '0');
    document.getElementById('timerMin1').textContent = mins[0];
    document.getElementById('timerMin2').textContent = mins[1];
    document.getElementById('timerSec1').textContent = secs[0];
    document.getElementById('timerSec2').textContent = secs[1];
    document.getElementById('currentPeriodId').textContent = getCurrentPeriodString();
}

function settleCurrentRound() {
    const settledPeriod = getCurrentPeriodString();
    const winningNumber = Math.floor(Math.random() * 10);
    const meta = getNumberMeta(winningNumber);

    const roundRecord = {
        period: settledPeriod,
        number: winningNumber,
        colours: meta.colours,
        primaryColour: meta.primaryColour,
        size: meta.size,
        settledAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };

    state.history.unshift(roundRecord);
    if (state.history.length > 40) state.history.pop();

    let totalRoundPayout = 0;
    let totalRoundStake = 0;
    let matchedBetsCount = 0;

    state.bets.forEach(bet => {
        if (bet.period === settledPeriod && bet.status === 'Pending') {
            totalRoundStake += bet.amount;
            let won = false;

            if (bet.category === 'Colour') {
                won = meta.colours.includes(bet.selection);
            } else if (bet.category === 'Number') {
                won = Number(bet.selection) === winningNumber;
            } else if (bet.category === 'Size') {
                won = bet.selection === meta.size;
            }

            if (won) {
                const payout = Number((bet.amount * bet.payout).toFixed(2));
                bet.status = 'Won';
                bet.payoutAmount = payout;
                totalRoundPayout += payout;
                matchedBetsCount++;
            } else {
                bet.status = 'Lost';
                bet.payoutAmount = 0;
            }
        }
    });

    if (totalRoundPayout > 0) {
        state.balance = Number((state.balance + totalRoundPayout).toFixed(2));
        state.transactions.unshift({
            id: 'WIN' + Math.floor(100000 + Math.random() * 900000),
            type: 'Trade Payout',
            detail: `Period ${settledPeriod} • Win #${winningNumber}`,
            amount: totalRoundPayout,
            status: 'Credited',
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });
        SoundEngine.win();
        fireWinConfetti();
    }

    state.periodCounter++;
    saveAppState();
    renderAll();

    if (totalRoundStake > 0 || matchedBetsCount > 0) {
        openSettlementModal(roundRecord, totalRoundStake, totalRoundPayout);
    }
}

function openSettlementModal(roundRecord, stake, payout) {
    const modal = document.getElementById('settlementModal');
    document.getElementById('settlementPeriodLabel').textContent = `Period ${roundRecord.period}`;
    document.getElementById('settlementHeadline').textContent = `Number ${roundRecord.number} • ${roundRecord.colours.join(' / ')}`;
    document.getElementById('settlementSubtext').textContent = `Size: ${roundRecord.size} • Settled at ${roundRecord.settledAt}`;

    const pill = document.getElementById('settlementOutcomePill');
    if (payout > 0) {
        pill.className = 'py-2.5 px-4 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 font-mono font-extrabold text-sm text-emerald-300';
        pill.textContent = `Won ${formatINR(payout)} (Stake ${formatINR(stake)})`;
    } else {
        pill.className = 'py-2.5 px-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 font-mono font-extrabold text-sm text-rose-300';
        pill.textContent = `No Win on ${formatINR(stake)} Stake`;
    }
    modal.classList.remove('hidden');
}

function closeSettlementModal() {
    SoundEngine.click();
    document.getElementById('settlementModal').classList.add('hidden');
}

// =====================================================================
// 4. ORDER TICKET & CONTRACT SELECTION
// =====================================================================
function renderNumberMatrix() {
    const grid = document.getElementById('numberBallsGrid');
    grid.innerHTML = '';
    for (let n = 0; n <= 9; n++) {
        const meta = getNumberMeta(n);
        const isSelected = activeSlip.category === 'Number' && Number(activeSlip.selection) === n;
        const btn = document.createElement('button');
        btn.onclick = () => selectContract('Number', n, 9);
        btn.className = `h-12 rounded-2xl font-mono font-black text-base text-white transition transform active:scale-95 flex items-center justify-center ${meta.ballClass} ${isSelected ? 'ring-2 ring-white scale-105' : 'opacity-90 hover:opacity-100'}`;
        btn.textContent = n;
        grid.appendChild(btn);
    }
}

function selectContract(category, selection, payout) {
    SoundEngine.click();
    activeSlip.category = category;
    activeSlip.selection = selection;
    activeSlip.payout = payout;
    renderNumberMatrix();
    renderOrderSlip();
}

function setBaseUnit(unit) {
    SoundEngine.click();
    activeSlip.unit = Number(unit);
    document.querySelectorAll('.unit-btn').forEach(btn => {
        const active = Number(btn.dataset.unit) === activeSlip.unit;
        btn.className = active
            ? 'unit-btn py-2 rounded-xl font-mono font-bold text-xs border border-emerald-500 bg-emerald-500/20 text-emerald-300 transition'
            : 'unit-btn py-2 rounded-xl font-mono font-bold text-xs border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 transition';
    });
    renderOrderSlip();
}

function setQuantity(qty) {
    SoundEngine.click();
    activeSlip.qty = Math.max(1, Math.min(500, Number(qty) || 1));
    document.getElementById('qtyInput').value = activeSlip.qty;
    renderOrderSlip();
}

function adjustQuantity(delta) {
    setQuantity((activeSlip.qty || 1) + delta);
}

function onQuantityInput(val) {
    activeSlip.qty = Math.max(1, Math.min(500, parseInt(val, 10) || 1));
    renderOrderSlip();
}

function renderOrderSlip() {
    const totalCost = activeSlip.unit * activeSlip.qty;
    const potentialWin = totalCost * activeSlip.payout;

    const titleEl = document.getElementById('slipSelectionTitle');
    const badgeEl = document.getElementById('slipCategoryBadge');

    if (activeSlip.category === 'Colour') {
        titleEl.textContent = `${activeSlip.selection} (${activeSlip.payout}.0x)`;
        titleEl.className = activeSlip.selection === 'Green'
            ? 'text-xl font-black text-emerald-400 mt-0.5'
            : activeSlip.selection === 'Violet'
                ? 'text-xl font-black text-violet-400 mt-0.5'
                : 'text-xl font-black text-rose-400 mt-0.5';
        badgeEl.textContent = 'COLOUR';
    } else if (activeSlip.category === 'Number') {
        titleEl.textContent = `Number ${activeSlip.selection} (9.0x)`;
        titleEl.className = 'text-xl font-black text-amber-300 mt-0.5';
        badgeEl.textContent = 'EXACT NUMBER';
    } else {
        titleEl.textContent = `${activeSlip.selection} (${activeSlip.payout}.0x)`;
        titleEl.className = 'text-xl font-black text-cyan-300 mt-0.5';
        badgeEl.textContent = 'SIZE';
    }

    document.getElementById('qtyMultiplierLabel').textContent = `${activeSlip.qty}x`;
    document.getElementById('slipTotalAmount').textContent = formatINR(totalCost);
    document.getElementById('slipPayoutRate').textContent = `${activeSlip.payout}x`;
    document.getElementById('slipPotentialWin').textContent = formatINR(potentialWin);
    document.getElementById('placeBetBtnText').textContent = `PLACE ORDER • ${formatINR(totalCost)}`;

    const lowPrompt = document.getElementById('lowBalancePrompt');
    if (state.balance < totalCost) {
        lowPrompt.classList.remove('hidden');
    } else {
        lowPrompt.classList.add('hidden');
    }
}

function placeTradeOrder() {
    SoundEngine.click();
    if (roundSeconds <= 5) {
        showToast('Orders are locked during the final 5 seconds of the round.', 'error');
        return;
    }

    const totalCost = activeSlip.unit * activeSlip.qty;
    if (totalCost <= 0) {
        showToast('Invalid order amount.', 'error');
        return;
    }

    if (state.balance < totalCost) {
        showToast('Insufficient wallet balance. Deposit minimum ₹200 first.', 'error');
        openDepositModal(Math.max(200, totalCost));
        return;
    }

    state.balance = Number((state.balance - totalCost).toFixed(2));
    const periodStr = getCurrentPeriodString();
    const betRecord = {
        id: 'ORD' + Math.floor(100000 + Math.random() * 900000),
        period: periodStr,
        category: activeSlip.category,
        selection: String(activeSlip.selection),
        amount: totalCost,
        payout: activeSlip.payout,
        payoutAmount: 0,
        status: 'Pending',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };

    state.bets.unshift(betRecord);
    if (state.bets.length > 60) state.bets.pop();

    state.transactions.unshift({
        id: betRecord.id,
        type: 'Trade Order',
        detail: `${betRecord.category}: ${betRecord.selection} (P${periodStr})`,
        amount: -totalCost,
        status: 'Active',
        time: betRecord.time
    });

    saveAppState();
    renderAll();
    showToast(`Order placed: ${formatINR(totalCost)} on ${betRecord.selection}`, 'success');
}

// =====================================================================
// 5. DYNAMIC UPI QR DEPOSIT MODAL (983939939@axl) & WITHDRAWAL
// =====================================================================
function openDepositModal(presetAmount) {
    SoundEngine.click();
    const input = document.getElementById('depositAmountInput');
    if (presetAmount) {
        input.value = Math.max(200, Number(presetAmount));
    } else if (Number(input.value) < 200) {
        input.value = 200;
    }
    onDepositAmountChange(input.value);
    startQrSessionTimer();
    document.getElementById('depositModal').classList.remove('hidden');
}

function closeDepositModal() {
    SoundEngine.click();
    document.getElementById('depositModal').classList.add('hidden');
    if (qrTimerInterval) {
        clearInterval(qrTimerInterval);
        qrTimerInterval = null;
    }
}

function startQrSessionTimer() {
    qrExpirySeconds = 300;
    updateQrTimerText();
    if (qrTimerInterval) clearInterval(qrTimerInterval);
    qrTimerInterval = setInterval(() => {
        qrExpirySeconds--;
        if (qrExpirySeconds <= 0) qrExpirySeconds = 300;
        updateQrTimerText();
    }, 1000);
}

function updateQrTimerText() {
    const m = String(Math.floor(qrExpirySeconds / 60)).padStart(2, '0');
    const s = String(qrExpirySeconds % 60).padStart(2, '0');
    const el = document.getElementById('qrSessionTimer');
    if (el) el.textContent = `${m}:${s}`;
}

function setDepositAmount(val) {
    SoundEngine.click();
    document.getElementById('depositAmountInput').value = val;
    onDepositAmountChange(val);
}

function onDepositAmountChange(rawVal) {
    const amt = Number(rawVal) || 0;
    const validMin = amt >= 200;
    const validationEl = document.getElementById('depositValidationMsg');

    if (!validMin) {
        validationEl.classList.remove('hidden');
    } else {
        validationEl.classList.add('hidden');
    }

    const isFirstBonusEligible = !state.firstDepositClaimed && validMin;
    const bonusAmt = isFirstBonusEligible ? amt : 0;
    const totalCredit = amt + bonusAmt;

    const bonusBadge = document.getElementById('modalBonusBadge');
    const bonusCalc = document.getElementById('modalBonusCalculation');

    if (!state.firstDepositClaimed) {
        bonusBadge.textContent = '100% First Deposit Match Active';
        bonusCalc.textContent = `Pay ${formatINR(amt)} → Bonus +${formatINR(bonusAmt)} → Total Credit ${formatINR(totalCredit)}`;
    } else {
        bonusBadge.textContent = 'Standard Deposit (1st Bonus Already Claimed)';
        bonusCalc.textContent = `Pay ${formatINR(amt)} → Bonus ₹0.00 → Total Credit ${formatINR(amt)}`;
    }

    document.getElementById('qrPayableAmountText').textContent = formatINR(amt);
    document.getElementById('qrTotalCreditText').textContent = formatINR(totalCredit);
    document.getElementById('confirmDepositBtnText').textContent = `Submit UTR for Approval • ${formatINR(totalCredit)}`;

    const safeAmt = Math.max(200, amt).toFixed(2);
    const upiUri = `upi://pay?pa=${encodeURIComponent(MERCHANT_UPI_ID)}&pn=${encodeURIComponent(MERCHANT_NAME)}&am=${encodeURIComponent(safeAmt)}&cu=INR&tn=${encodeURIComponent('Deposit_' + safeAmt)}`;
    document.getElementById('upiIntentLink').href = upiUri;

    renderDynamicQrCode(upiUri);
}

function renderDynamicQrCode(upiUri) {
    const mount = document.getElementById('qrCodeMount');
    if (!mount || typeof QRCode === 'undefined') return;
    mount.innerHTML = '';
    new QRCode(mount, {
        text: upiUri,
        width: 156,
        height: 156,
        colorDark: '#07090e',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
    });
}

function copyMerchantUpi() {
    SoundEngine.click();
    const temp = document.createElement('textarea');
    temp.value = MERCHANT_UPI_ID;
    document.body.appendChild(temp);
    temp.select();
    try {
        document.execCommand('copy');
        showToast(`Copied UPI ID: ${MERCHANT_UPI_ID}`, 'success');
    } catch (e) {
        showToast(`UPI ID: ${MERCHANT_UPI_ID}`, 'info');
    }
    document.body.removeChild(temp);
}

function autoFillDemoUtr() {
    SoundEngine.click();
    let utr = '';
    for (let i = 0; i < 12; i++) {
        utr += Math.floor(Math.random() * 10);
    }
    document.getElementById('utrNumberInput').value = utr;
    showToast('Generated 12-digit UTR reference number.', 'info');
}

function confirmUpiDeposit() {
    SoundEngine.click();
    const amt = Number(document.getElementById('depositAmountInput').value) || 0;
    const utr = (document.getElementById('utrNumberInput').value || '').replace(/[^0-9]/g, '');

    if (amt < 200) {
        showToast('Minimum deposit amount is ₹200.', 'error');
        return;
    }

    if (!/^\d{12}$/.test(utr)) {
        showToast('Please enter a valid 12-digit UPI UTR reference number.', 'error');
        return;
    }

    const isFirstBonus = !state.firstDepositClaimed;
    const bonusAmount = isFirstBonus ? amt : 0;
    const totalCredited = Number((amt + bonusAmount).toFixed(2));
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const approvalRequest = {
        id: 'PAY' + Date.now().toString().slice(-7) + Math.floor(Math.random() * 90 + 10),
        phone: currentPhone || '0000000000',
        username: currentUsername || 'user',
        sessionId: currentSessionId || '--',
        upiId: MERCHANT_UPI_ID,
        utr,
        depositAmount: amt,
        bonusAmount,
        totalCredit: totalCredited,
        status: 'Pending',
        submittedAt: nowTime
    };

    pendingApprovals.unshift(approvalRequest);
    savePendingApprovals();

    state.transactions.unshift({
        id: 'PND' + utr.slice(-6),
        type: isFirstBonus ? 'Deposit + 100% Bonus (Pending)' : 'UPI Deposit (Pending)',
        detail: `UTR ${utr} → ${MERCHANT_UPI_ID}`,
        amount: totalCredited,
        status: 'Pending Approval',
        time: nowTime
    });

    document.getElementById('utrNumberInput').value = '';
    saveAppState();
    closeDepositModal();
    renderAll();
    syncPendingApprovalBadge();
    showToast(`UTR ${utr} sent to Approvals queue. Balance credits after your approval.`, 'info');
}

// Withdrawal Modal Functions (Min ₹500)
function openWithdrawModal() {
    SoundEngine.click();
    document.getElementById('withdrawAvailableBalance').textContent = formatINR(state.balance);
    validateWithdrawForm();
    document.getElementById('withdrawModal').classList.remove('hidden');
}

function closeWithdrawModal() {
    SoundEngine.click();
    document.getElementById('withdrawModal').classList.add('hidden');
}

function setWithdrawMethod(method) {
    SoundEngine.click();
    withdrawMethod = method;
    const upiBtn = document.getElementById('wMethodUpiBtn');
    const bankBtn = document.getElementById('wMethodBankBtn');
    const upiFields = document.getElementById('withdrawUpiFields');
    const bankFields = document.getElementById('withdrawBankFields');

    if (method === 'UPI') {
        upiBtn.className = 'py-2.5 rounded-xl font-bold text-xs border border-amber-400 bg-amber-500/20 text-amber-200 transition';
        bankBtn.className = 'py-2.5 rounded-xl font-bold text-xs border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 transition';
        upiFields.classList.remove('hidden');
        bankFields.classList.add('hidden');
    } else {
        bankBtn.className = 'py-2.5 rounded-xl font-bold text-xs border border-amber-400 bg-amber-500/20 text-amber-200 transition';
        upiBtn.className = 'py-2.5 rounded-xl font-bold text-xs border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 transition';
        bankFields.classList.remove('hidden');
        upiFields.classList.add('hidden');
    }
}

function setWithdrawAmount(val) {
    SoundEngine.click();
    document.getElementById('withdrawAmountInput').value = val;
    validateWithdrawForm();
}

function setMaxWithdraw() {
    SoundEngine.click();
    document.getElementById('withdrawAmountInput').value = Math.floor(state.balance);
    validateWithdrawForm();
}

function validateWithdrawForm() {
    const amt = Number(document.getElementById('withdrawAmountInput').value) || 0;
    const msgEl = document.getElementById('withdrawValidationMsg');
    if (amt < 500) {
        msgEl.textContent = 'Minimum withdrawal amount is ₹500.';
        msgEl.classList.remove('hidden');
        return false;
    }
    if (amt > state.balance) {
        msgEl.textContent = `Insufficient balance (${formatINR(state.balance)} available).`;
        msgEl.classList.remove('hidden');
        return false;
    }
    msgEl.classList.add('hidden');
    return true;
}

function submitWithdrawalRequest() {
    SoundEngine.click();
    const amt = Number(document.getElementById('withdrawAmountInput').value) || 0;
    if (amt < 500) {
        showToast('Minimum withdrawal is ₹500.', 'error');
        validateWithdrawForm();
        return;
    }
    if (amt > state.balance) {
        showToast('Withdrawal amount exceeds available balance.', 'error');
        validateWithdrawForm();
        return;
    }

    let destination = '';
    if (withdrawMethod === 'UPI') {
        destination = (document.getElementById('withdrawUpiInput').value || '').trim();
        if (!destination.includes('@')) {
            showToast('Enter a valid beneficiary UPI ID.', 'error');
            return;
        }
    } else {
        const holder = (document.getElementById('withdrawHolderInput').value || '').trim();
        const acc = (document.getElementById('withdrawAccInput').value || '').trim();
        const ifsc = (document.getElementById('withdrawIfscInput').value || '').trim().toUpperCase();
        if (!holder || acc.length < 6 || ifsc.length < 8) {
            showToast('Enter complete bank account holder, account number, and IFSC.', 'error');
            return;
        }
        destination = `${ifsc} ••••${acc.slice(-4)}`;
    }

    state.balance = Number((state.balance - amt).toFixed(2));
    state.totalWithdrawn = Number((state.totalWithdrawn + amt).toFixed(2));
    state.transactions.unshift({
        id: 'WDR' + Math.floor(100000 + Math.random() * 900000),
        type: `Withdraw (${withdrawMethod})`,
        detail: destination,
        amount: -amt,
        status: 'Processed',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });

    saveAppState();
    closeWithdrawModal();
    renderAll();
    SoundEngine.win();
    showToast(`Withdrawal of ${formatINR(amt)} submitted via ${withdrawMethod}!`, 'success');
}

// =====================================================================
// 6. CHARTS, HISTORY TABLES & UI RENDERING
// =====================================================================
function openGitHubGuideModal() {
    SoundEngine.click();
    document.getElementById('githubGuideModal').classList.remove('hidden');
}

function closeGitHubGuideModal() {
    SoundEngine.click();
    document.getElementById('githubGuideModal').classList.add('hidden');
}

function refreshWalletAnimation() {
    SoundEngine.click();
    const icon = document.getElementById('walletSyncIcon');
    icon.classList.add('fa-spin');
    renderWalletAndBonusUi();
    setTimeout(() => icon.classList.remove('fa-spin'), 500);
    showToast('Wallet balance synced.', 'info');
}

function renderWalletAndBonusUi() {
    document.getElementById('walletBalanceDisplay').textContent = formatINR(state.balance);
    const pill = document.getElementById('firstBonusPill');
    const promoTitle = document.getElementById('promoTitle');
    const promoSub = document.getElementById('promoSubtitle');
    const promoCta = document.getElementById('promoCtaBtn');

    if (!state.firstDepositClaimed) {
        pill.textContent = '100% 1st Bonus Ready';
        pill.className = 'px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold';
        promoTitle.textContent = '100% FIRST DEPOSIT MATCH ACTIVE';
        promoSub.innerHTML = 'Deposit ₹200+ on UPI <span class="font-mono text-emerald-300">983939939@axl</span> and get an instant <strong class="text-emerald-300">100% extra bonus</strong> credited to your balance.';
        promoCta.textContent = 'Claim ₹200 → Get ₹400';
    } else {
        pill.textContent = '1st Bonus Claimed';
        pill.className = 'px-1.5 py-0.5 rounded bg-white/10 text-slate-300 text-[9px] font-bold';
        promoTitle.textContent = 'INSTANT UPI GATEWAY ACTIVE';
        promoSub.innerHTML = 'First deposit bonus claimed. Deposit ₹200+ anytime on <span class="font-mono text-emerald-300">983939939@axl</span> or withdraw ₹500+ to your UPI/Bank.';
        promoCta.textContent = 'Deposit ₹200+';
    }
}

function renderRecentBalls() {
    const strip = document.getElementById('recentBallsStrip');
    const latestTen = state.history.slice(0, 10);
    strip.innerHTML = latestTen.map(item => {
        const meta = getNumberMeta(item.number);
        return `<span title="Period ${item.period} • ${item.colours.join('/')}" class="w-7 h-7 rounded-full font-mono font-extrabold text-xs text-white flex items-center justify-center ${meta.ballClass}">${item.number}</span>`;
    }).join('');
}

function renderParityTrendChart() {
    const svg = document.getElementById('parityTrendSvg');
    const pointsData = [...state.history.slice(0, 15)].reverse();
    if (!pointsData.length) return;

    const width = 600;
    const height = 140;
    const padX = 28;
    const padY = 20;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    const coords = pointsData.map((item, idx) => {
        const x = padX + (pointsData.length === 1 ? usableW / 2 : (idx / (pointsData.length - 1)) * usableW);
        const y = padY + usableH - (Number(item.number) / 9) * usableH;
        return { x, y, item };
    });

    let gridLines = '';
    for (let g = 0; g <= 4; g++) {
        const gy = padY + (g / 4) * usableH;
        gridLines += `<line x1="${padX}" y1="${gy}" x2="${width - padX}" y2="${gy}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="4 4" />`;
    }

    const polylinePoints = coords.map(c => `${c.x},${c.y}`).join(' ');
    const nodes = coords.map(c => {
        const fill = c.item.colours.includes('Violet')
            ? '#a78bfa'
            : c.item.colours.includes('Green')
                ? '#34d399'
                : '#fb7185';
        return `
            <circle cx="${c.x}" cy="${c.y}" r="5.5" fill="${fill}" stroke="#07090e" stroke-width="2" />
            <text x="${c.x}" y="${c.y - 9}" text-anchor="middle" fill="#cbd5e1" font-size="10" font-family="JetBrains Mono, monospace" font-weight="700">${c.item.number}</text>
        `;
    }).join('');

    svg.innerHTML = `
        ${gridLines}
        <polyline fill="none" stroke="rgba(148,163,184,0.45)" stroke-width="2" points="${polylinePoints}" />
        ${nodes}
    `;
}

function switchHistoryTab(tabName) {
    SoundEngine.click();
    activeHistoryTab = tabName;
    document.querySelectorAll('.history-tab').forEach(btn => {
        btn.className = 'history-tab px-3.5 py-2 rounded-xl text-xs font-bold bg-white/5 text-slate-300 hover:bg-white/10 transition';
    });
    const activeBtn = document.getElementById(`tab-${tabName}`);
    if (activeBtn) {
        activeBtn.className = 'history-tab px-3.5 py-2 rounded-xl text-xs font-extrabold bg-emerald-500 text-slate-950 transition';
    }
    renderHistoryTable();
}

function renderHistoryTable() {
    const container = document.getElementById('historyTableContainer');
    const label = document.getElementById('historyCountLabel');

    if (activeHistoryTab === 'game') {
        const rows = state.history.slice(0, 12);
        label.textContent = `${rows.length} recent rounds`;
        container.innerHTML = `
            <table class="w-full text-left border-collapse text-xs">
                <thead>
                    <tr class="border-b border-white/10 text-slate-400 font-mono text-[11px]">
                        <th class="py-2.5 px-2">Period</th>
                        <th class="py-2.5 px-2">Number</th>
                        <th class="py-2.5 px-2">Colour</th>
                        <th class="py-2.5 px-2">Size</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-white/5">
                    ${rows.map(r => {
                        const meta = getNumberMeta(r.number);
                        const dots = r.colours.map(c => {
                            const cls = c === 'Green' ? 'bg-emerald-400' : c === 'Violet' ? 'bg-violet-400' : 'bg-rose-400';
                            return `<span class="inline-flex items-center gap-1 mr-2 font-semibold text-slate-200"><span class="w-2.5 h-2.5 rounded-full ${cls}"></span>${c}</span>`;
                        }).join('');
                        return `
                            <tr class="hover:bg-white/[0.02]">
                                <td class="py-2.5 px-2 font-mono font-bold text-slate-300">${r.period}</td>
                                <td class="py-2.5 px-2"><span class="w-6 h-6 rounded-full font-mono font-black text-xs text-white inline-flex items-center justify-center ${meta.ballClass}">${r.number}</span></td>
                                <td class="py-2.5 px-2">${dots}</td>
                                <td class="py-2.5 px-2 font-mono font-bold text-slate-300">${r.size}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    } else if (activeHistoryTab === 'bets') {
        const rows = state.bets.slice(0, 15);
        label.textContent = `${rows.length} trade orders`;
        if (!rows.length) {
            container.innerHTML = `<div class="text-center py-8 text-xs text-slate-400">No trade orders placed yet. Select Green, Violet, Red, a number, or Big/Small to trade.</div>`;
            return;
        }
        container.innerHTML = `
            <table class="w-full text-left border-collapse text-xs">
                <thead>
                    <tr class="border-b border-white/10 text-slate-400 font-mono text-[11px]">
                        <th class="py-2.5 px-2">Period</th>
                        <th class="py-2.5 px-2">Contract</th>
                        <th class="py-2.5 px-2">Stake</th>
                        <th class="py-2.5 px-2">Result</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-white/5">
                    ${rows.map(b => {
                        const badge = b.status === 'Won'
                            ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-mono font-bold">+${formatINR(b.payoutAmount)}</span>`
                            : b.status === 'Lost'
                                ? `<span class="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 font-mono font-bold">Lost</span>`
                                : `<span class="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 font-mono font-bold">Pending</span>`;
                        return `
                            <tr>
                                <td class="py-2.5 px-2 font-mono text-slate-300">${b.period}</td>
                                <td class="py-2.5 px-2 font-bold text-white">${b.selection} <span class="text-[10px] text-slate-400">(${b.payout}x)</span></td>
                                <td class="py-2.5 px-2 font-mono text-slate-200">${formatINR(b.amount)}</td>
                                <td class="py-2.5 px-2">${badge}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    } else {
        const rows = state.transactions.slice(0, 15);
        label.textContent = `${rows.length} ledger entries`;
        if (!rows.length) {
            container.innerHTML = `<div class="text-center py-8 text-xs text-slate-400">No deposits or withdrawals recorded yet.</div>`;
            return;
        }
        container.innerHTML = `
            <table class="w-full text-left border-collapse text-xs">
                <thead>
                    <tr class="border-b border-white/10 text-slate-400 font-mono text-[11px]">
                        <th class="py-2.5 px-2">Type</th>
                        <th class="py-2.5 px-2">Reference</th>
                        <th class="py-2.5 px-2">Amount</th>
                        <th class="py-2.5 px-2">Time</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-white/5">
                    ${rows.map(t => {
                        const positive = Number(t.amount) >= 0;
                        const amtStr = (positive ? '+' : '-') + formatINR(Math.abs(t.amount));
                        return `
                            <tr>
                                <td class="py-2.5 px-2 font-bold text-white">${t.type}</td>
                                <td class="py-2.5 px-2 font-mono text-[11px] text-slate-400">${t.detail}</td>
                                <td class="py-2.5 px-2 font-mono font-extrabold ${positive ? 'text-emerald-400' : 'text-amber-300'}">${amtStr}</td>
                                <td class="py-2.5 px-2 font-mono text-[11px] text-slate-400">${t.time}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    }
}

function renderAll() {
    renderWalletAndBonusUi();
    renderTimerDisplay();
    renderRecentBalls();
    renderNumberMatrix();
    renderOrderSlip();
    renderParityTrendChart();
    renderHistoryTable();
    syncPendingApprovalBadge();
}

function showToast(msg, type = 'info') {
    const stack = document.getElementById('toastStack');
    const el = document.createElement('div');
    const theme = {
        success: 'bg-[#0f131c] border-emerald-500/50 text-emerald-300',
        error: 'bg-[#0f131c] border-rose-500/50 text-rose-300',
        info: 'bg-[#0f131c] border-amber-500/50 text-amber-200'
    };
    const icons = {
        success: 'fa-circle-check text-emerald-400',
        error: 'fa-circle-exclamation text-rose-400',
        info: 'fa-circle-info text-amber-400'
    };
    el.className = `pointer-events-auto border ${theme[type]} backdrop-blur-xl px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 text-xs font-bold transition-all duration-300 translate-y-2 opacity-0`;
    el.innerHTML = `<i class="fa-solid ${icons[type]} text-base"></i><span>${msg}</span>`;
    stack.appendChild(el);
    requestAnimationFrame(() => el.classList.remove('translate-y-2', 'opacity-0'));
    setTimeout(() => {
        el.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => el.remove(), 300);
    }, 3600);
}

function fireWinConfetti() {
    if (typeof confetti === 'function') {
        confetti({ particleCount: 90, spread: 75, origin: { y: 0.6 } });
    }
}

// Initialize Terminal
window.addEventListener('DOMContentLoaded', () => {
    syncSoundUi();
    renderLiveTicker();
    syncAuthGateVisibility();
    renderAll();
    startRoundLoop();
});
```[cite: 1]