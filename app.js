(() => {
  const AVAILABLE = 48000;
  const BANK_LABELS = {
    sber: 'Сбербанк',
    alfa: 'Альфа‑Банк',
    vtb: 'ВТБ',
    tbank: 'Т‑Банк',
  };

  const SHIFTS = [
    { date: '2026-07-21', dayLabel: '21 июля', weekday: 'вторник', kind: 'weekday', from: '12:00', to: '22:00', hours: 10, gross: 9797, hold: 2939, net: 6858 },
    { date: '2026-07-20', dayLabel: '20 июля', weekday: 'понедельник', kind: 'weekday', from: '12:00', to: '22:00', hours: 10, gross: 9796, hold: 2939, net: 6857 },
    { date: '2026-07-19', dayLabel: '19 июля', weekday: 'воскресенье', kind: 'weekend', from: '12:00', to: '22:00', hours: 10, gross: 9796, hold: 2939, net: 6857 },
    { date: '2026-07-18', dayLabel: '18 июля', weekday: 'суббота', kind: 'weekend', from: '12:00', to: '22:00', hours: 10, gross: 9796, hold: 2939, net: 6857 },
    { date: '2026-07-17', dayLabel: '17 июля', weekday: 'пятница', kind: 'weekday', from: '12:00', to: '22:00', hours: 10, gross: 9796, hold: 2939, net: 6857 },
    { date: '2026-07-16', dayLabel: '16 июля', weekday: 'четверг', kind: 'weekday', from: '12:00', to: '22:00', hours: 10, gross: 9796, hold: 2939, net: 6857 },
    { date: '2026-07-15', dayLabel: '15 июля', weekday: 'среда', kind: 'weekday', from: '12:00', to: '22:00', hours: 10, gross: 9796, hold: 2939, net: 6857 },
  ];

  const FAIL_AFTER_MS = 2 * 60 * 1000;
  const STORAGE_KEY = 'cooper_cabinet_demo_v1';

  let balance = AVAILABLE;
  let requests = [];
  let selectedPeriod = 'week';
  let selectedDate = 'all';
  const failTimers = new Map();

  const panels = {
    home: document.getElementById('panel-home'),
    shifts: document.getElementById('panel-shifts'),
    profile: document.getElementById('panel-profile'),
    withdraw: document.getElementById('panel-withdraw'),
    history: document.getElementById('panel-history'),
  };

  const balanceDisplay = document.getElementById('balanceDisplay');
  const availableHint = document.getElementById('availableHint');
  const form = document.getElementById('withdrawForm');
  const amountInput = document.getElementById('amount');
  const cardInput = document.getElementById('card');
  const historyList = document.getElementById('historyList');
  const historyEmpty = document.getElementById('historyEmpty');
  const toast = document.getElementById('toast');
  const successModal = document.getElementById('successModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalText = document.getElementById('modalText');
  const modalIcon = document.getElementById('modalIcon');
  const modalClose = document.getElementById('modalClose');
  const submitBtn = document.getElementById('submitBtn');
  const loadingOverlay = document.getElementById('loadingOverlay');
  const dateFilters = document.getElementById('dateFilters');
  const periodFilters = document.getElementById('periodFilters');
  const activityFeed = document.getElementById('activityFeed');
  const shiftsEmpty = document.getElementById('shiftsEmpty');
  const filtersSummary = document.getElementById('filtersSummary');
  const activityTotalLabel = document.getElementById('activityTotalLabel');
  const activityTotalAmount = document.getElementById('activityTotalAmount');

  function formatRub(n) {
    return new Intl.NumberFormat('ru-RU').format(Math.max(0, Math.round(n)));
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ balance, requests }));
    } catch {}
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (typeof data.balance === 'number') balance = data.balance;
      if (Array.isArray(data.requests)) requests = data.requests;
    } catch {}
  }

  function updateBalanceUI() {
    balanceDisplay.textContent = `${formatRub(balance)} ₽`;
    availableHint.textContent = formatRub(balance);
  }

  function setLoading(on) {
    loadingOverlay.hidden = !on;
  }

  function openModal({ title, text, error = false }) {
    modalTitle.textContent = title;
    modalText.textContent = text;
    modalIcon.textContent = error ? '!' : '✓';
    modalIcon.classList.toggle('modal-icon--error', error);
    successModal.hidden = false;
  }

  function closeModal() {
    successModal.hidden = true;
  }

  function failRequest(id) {
    const item = requests.find((r) => r.id === id);
    if (!item || item.status !== 'processing') return;

    item.status = 'failed';
    item.error =
      'Принимаются только личные карты. Сначала снимите арест с карт, затем повторите вывод.';
    item.failedAt = new Date().toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    balance += item.amount;
    updateBalanceUI();
    saveState();
    renderHistory();

    openModal({
      error: true,
      title: 'Вывод отклонён',
      text: `Заявка ${item.id} отклонена. Принимаются только личные карты. Сначала необходимо снять арест, после этого вывод станет доступен.`,
    });
    showToast('Неудачная попытка вывода');
    setTab('history');
  }

  function scheduleFail(item) {
    if (item.status !== 'processing' || !item.failAt) return;
    const delay = Math.max(0, item.failAt - Date.now());
    if (failTimers.has(item.id)) clearTimeout(failTimers.get(item.id));
    const timer = setTimeout(() => failRequest(item.id), delay);
    failTimers.set(item.id, timer);
  }

  function setTab(tab) {
    closeUserMenu();
    Object.entries(panels).forEach(([key, el]) => {
      if (!el) return;
      el.classList.toggle('is-active', key === tab);
    });
    document.querySelectorAll('.nav-link').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const userMenuBtn = document.getElementById('userMenuBtn');
  const userDropdown = document.getElementById('userDropdown');
  const userMenuWrap = document.getElementById('userMenuWrap');

  function openUserMenu() {
    userDropdown.hidden = false;
    userMenuBtn.classList.add('is-open');
    userMenuBtn.setAttribute('aria-expanded', 'true');
  }

  function closeUserMenu() {
    if (!userDropdown) return;
    userDropdown.hidden = true;
    userMenuBtn.classList.remove('is-open');
    userMenuBtn.setAttribute('aria-expanded', 'false');
  }

  function toggleUserMenu() {
    if (userDropdown.hidden) openUserMenu();
    else closeUserMenu();
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove('is-visible'), 3200);
  }

  function getFilteredShifts() {
    return SHIFTS.filter((shift) => {
      if (selectedPeriod === 'weekend' && shift.kind !== 'weekend') return false;
      if (selectedPeriod === 'weekdays' && shift.kind !== 'weekday') return false;
      if (selectedDate !== 'all' && shift.date !== selectedDate) return false;
      return true;
    });
  }

  function renderDateFilters() {
    const chips = [
      { value: 'all', label: 'Все дни', sub: '' },
      ...SHIFTS.map((s) => ({
        value: s.date,
        label: s.dayLabel.replace(' июля', ''),
        sub: s.weekday.slice(0, 2),
      })),
    ];

    dateFilters.innerHTML = chips.map((chip) => `
      <button
        type="button"
        class="date-chip${selectedDate === chip.value ? ' is-active' : ''}"
        data-date="${chip.value}"
      >
        <span class="date-chip-day">${chip.label}</span>
        ${chip.sub ? `<span class="date-chip-sub">${chip.sub}</span>` : ''}
      </button>
    `).join('');

    dateFilters.querySelectorAll('[data-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDate = btn.dataset.date;
        renderDateFilters();
        renderShifts();
      });
    });
  }

  function renderShifts() {
    const items = getFilteredShifts();
    activityFeed.innerHTML = '';

    if (items.length === 0) {
      shiftsEmpty.classList.add('is-visible');
      document.getElementById('activityTotal').style.display = 'none';
      filtersSummary.textContent = 'Нет смен по выбранным фильтрам';
      return;
    }

    shiftsEmpty.classList.remove('is-visible');
    document.getElementById('activityTotal').style.display = '';

    const gross = items.reduce((sum, s) => sum + s.gross, 0);
    const hold = items.reduce((sum, s) => sum + s.hold, 0);
    const net = items.reduce((sum, s) => sum + s.net, 0);

    filtersSummary.innerHTML = `
      <span><strong>${items.length}</strong> ${items.length === 1 ? 'смена' : 'смен'}</span>
      <span>Начислено <strong>${formatRub(gross)} ₽</strong></span>
      <span>Удержано <strong>−${formatRub(hold)} ₽</strong></span>
    `;

    activityTotalLabel.textContent =
      selectedDate !== 'all'
        ? `Итого за ${items[0].dayLabel}`
        : selectedPeriod === 'weekend'
          ? 'Итого за выходные'
          : selectedPeriod === 'weekdays'
            ? 'Итого за будни'
            : 'Итого за период';

    activityTotalAmount.textContent = `${formatRub(net)} ₽`;

    items.forEach((shift) => {
      const wrap = document.createElement('div');
      wrap.className = 'activity-day';
      wrap.innerHTML = `
        <div class="activity-day-label">${shift.dayLabel}, ${shift.weekday}</div>
        <article class="shift-card">
          <div class="shift-top">
            <div>
              <div class="shift-title">Смена · Санкт‑Петербург</div>
              <div class="shift-time">${shift.from} – ${shift.to} · ${shift.hours} часов</div>
            </div>
            <span class="shift-badge">Завершена</span>
          </div>
          <div class="shift-money">
            <div class="shift-money-row">
              <span>Заработок за смену</span>
              <strong>${formatRub(shift.gross)} ₽</strong>
            </div>
            <div class="shift-money-row shift-money-row--hold">
              <span>Удержание 30% · аренда авто компании</span>
              <strong>−${formatRub(shift.hold)} ₽</strong>
            </div>
            <div class="shift-money-row shift-money-row--net">
              <span>К начислению</span>
              <strong>${formatRub(shift.net)} ₽</strong>
            </div>
          </div>
        </article>
      `;
      activityFeed.appendChild(wrap);
    });
  }

  function renderHistory() {
    historyList.innerHTML = '';
    if (requests.length === 0) {
      historyEmpty.classList.add('is-visible');
      return;
    }
    historyEmpty.classList.remove('is-visible');

    requests.forEach((item) => {
      const isFailed = item.status === 'failed';
      const statusHtml = isFailed
        ? '<div class="status-pill status-pill--failed">Неудачная попытка</div>'
        : '<div class="status-pill">В обработке</div>';

      const metaExtra = isFailed
        ? `Ошибка: ${item.error}<br />Отклонено: ${item.failedAt || '—'}`
        : `Проверка реквизитов · № ${item.id}`;

      const row = document.createElement('article');
      row.className = `history-item${isFailed ? ' history-item--failed' : ''}`;
      row.innerHTML = `
        <div class="history-item-title">${BANK_LABELS[item.bank]} · ${item.cardMasked}</div>
        <div class="history-item-amount ${isFailed ? 'history-item-amount--failed' : ''}">
          ${isFailed ? '' : '−'}${formatRub(item.amount)} ₽
        </div>
        ${statusHtml}
        <div class="history-item-meta">
          ${item.createdAt} · ${item.fio}<br />
          ${metaExtra}
        </div>
      `;
      historyList.appendChild(row);
    });
  }

  function onlyDigits(str) {
    return String(str || '').replace(/\D/g, '');
  }

  function maskCard(digits) {
    const d = onlyDigits(digits);
    if (d.length < 4) return '••••';
    return `•••• ${d.slice(-4)}`;
  }

  function formatCardInput(value) {
    const digits = onlyDigits(value).slice(0, 16);
    return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
  }

  document.querySelectorAll('[data-tab]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      setTab(el.dataset.tab);
    });
  });

  document.querySelectorAll('[data-open-withdraw]').forEach((el) => {
    el.addEventListener('click', () => setTab('withdraw'));
  });

  userMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleUserMenu();
  });

  userDropdown.addEventListener('click', (e) => e.stopPropagation());

  document.addEventListener('click', (e) => {
    if (!userMenuWrap.contains(e.target)) closeUserMenu();
  });

  periodFilters.querySelectorAll('[data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedPeriod = btn.dataset.period;
      selectedDate = 'all';
      periodFilters.querySelectorAll('[data-period]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderDateFilters();
      renderShifts();
    });
  });

  cardInput.addEventListener('input', () => {
    const pos = cardInput.selectionStart;
    const before = cardInput.value.length;
    cardInput.value = formatCardInput(cardInput.value);
    const after = cardInput.value.length;
    cardInput.setSelectionRange(pos + (after - before), pos + (after - before));
  });

  amountInput.addEventListener('input', () => {
    amountInput.value = onlyDigits(amountInput.value);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const amount = Number(onlyDigits(amountInput.value));
    const bank = form.bank.value;
    const cardDigits = onlyDigits(cardInput.value);
    const fio = form.fio.value.trim();

    if (!amount || amount <= 0) {
      showToast('Укажите корректную сумму');
      return;
    }
    if (amount > balance) {
      showToast(`Недостаточно средств. Доступно ${formatRub(balance)} ₽`);
      return;
    }
    if (cardDigits.length !== 16) {
      showToast('Введите 16-значный номер карты');
      return;
    }
    if (fio.length < 5) {
      showToast('Укажите ФИО получателя');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Отправляем…';
    setLoading(true);

    setTimeout(() => {
      const now = new Date();
      const createdAt = now.toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      const request = {
        id: `KP-${String(1000 + requests.length + 1)}`,
        amount,
        bank,
        fio,
        cardMasked: maskCard(cardDigits),
        createdAt,
        status: 'processing',
        failAt: Date.now() + FAIL_AFTER_MS,
      };

      requests.unshift(request);
      balance -= amount;
      updateBalanceUI();
      saveState();
      renderHistory();
      scheduleFail(request);

      cardInput.value = '';
      form.fio.value = 'Голубев Константин';
      form.bank.value = 'sber';
      amountInput.value = String(balance > 0 ? balance : 0);

      submitBtn.disabled = false;
      submitBtn.textContent = 'Поставить на вывод';
      setLoading(false);

      openModal({
        title: 'Заявка отправлена в обработку',
        text: `Заявка ${request.id} на ${formatRub(amount)} ₽ принята. Идёт проверка карты и банка. Статус можно смотреть в разделе «Заявки».`,
      });
      showToast('Заявка поставлена на вывод');
      setTab('history');
    }, 1200);
  });

  modalClose.addEventListener('click', closeModal);
  successModal.addEventListener('click', (e) => {
    if (e.target === successModal) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeUserMenu();
      if (!successModal.hidden) closeModal();
    }
  });

  loadState();
  updateBalanceUI();
  renderHistory();
  renderDateFilters();
  renderShifts();
  requests.filter((r) => r.status === 'processing').forEach(scheduleFail);
})();
