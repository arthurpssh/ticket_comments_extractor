(function () {
  const $ = (id) => document.getElementById(id);
  const state = { users: [], config: {}, rank: [], sortKey: 'tickets', sortDir: -1, chart: null };
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const ratioOf = (calls, tickets) => (tickets > 0 ? calls / tickets : null);
  const fmtRatio = (v) => (v === null ? '–' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  // Ícones Lucide (traço 2px)
  const ICONS = {
    pencil: ['M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z', 'm15 5 4 4'],
    check: ['M20 6 9 17l-5-5'],
    x: ['M18 6 6 18', 'm6 6 12 12'],
    trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2'],
  };
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const attrs = { viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    Object.entries(attrs).forEach(([k, v]) => svg.setAttribute(k, v));
    ICONS[name].forEach((d) => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    });
    return svg;
  }
  document.querySelectorAll('[data-icon]').forEach((el) => el.append(icon(el.dataset.icon)));

  /** Cria elementos sem innerHTML (os dados são sempre inseridos como texto). */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key === 'class') el.className = value;
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'value') el.value = value;
      else el.setAttribute(key, value === true ? '' : value);
    });
    children.flat().forEach((child) => el.append(child instanceof Node ? child : document.createTextNode(String(child))));
    return el;
  }

  async function api(path, { method = 'GET', body } = {}) {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) throw new Error((data && data.message) || `Erro ${response.status} ao comunicar com o servidor.`);
    return data;
  }

  let toastTimer;
  function toast(msg, isErr) {
    const t = $('toast');
    t.textContent = msg;
    t.className = `toast${isErr ? ' err' : ''}`;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.hidden = true;
    }, isErr ? 6000 : 2500);
  }

  // ---------- Config ----------
  function renderConfig() {
    document.querySelectorAll('[data-config]').forEach((box) => {
      box.querySelector('.config-value').textContent = fmt(state.config[box.dataset.config]);
    });
    $('globalUsed').textContent = `Usado hoje: ${fmt(state.config.global_used_today)} de ${fmt(state.config.global_daily_tickets)}`;
  }

  document.querySelectorAll('[data-config]').forEach((box) => {
    const key = box.dataset.config;
    const view = box.querySelector('.config-value');
    const editBtn = box.querySelector('[data-act="edit"]');
    const editor = box.querySelector('.editor');
    const input = editor.querySelector('input');

    const setEditing = (on) => {
      view.hidden = on;
      editBtn.hidden = on;
      editor.hidden = !on;
      if (on) {
        input.value = state.config[key];
        input.focus();
        input.select();
      }
    };

    editBtn.addEventListener('click', () => setEditing(true));
    editor.querySelector('[data-act="cancel"]').addEventListener('click', () => setEditing(false));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') editor.querySelector('[data-act="confirm"]').click();
      if (e.key === 'Escape') editor.querySelector('[data-act="cancel"]').click();
    });
    editor.querySelector('[data-act="confirm"]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        state.config = await api('/api/admin/config', { method: 'PUT', body: { [key]: input.value } });
        renderConfig();
        setEditing(false);
        toast('Configuração atualizada.');
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  });

  // ---------- Abas e URL ----------
  // A URL reflete a aba aberta e os filtros aplicados nela (?tab=analytics&start=…), para
  // recarregar, voltar/avançar e compartilhar o link sem perder o contexto.
  const TABS = ['users', 'analytics', 'ledger'];
  const FILTERS = {
    users: { q: 'userSearch' },
    analytics: { start: 'fStart', end: 'fEnd', user: 'fUser', status: 'fStatus' },
    ledger: { user: 'lUser', type: 'lType' },
  };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // Período padrão (últimos 7 dias): fica fora da URL, para um link salvo continuar mostrando os dias atuais
  const DEFAULTS = { fStart: ymd(new Date(Date.now() - 6 * 86400000)), fEnd: ymd(new Date()) };
  let activeTab = 'users';
  const applied = { users: {}, analytics: {}, ledger: {} }; // filtros em vigor por aba
  const loaded = {}; // filtros usados no último carregamento de cada aba

  const readInputs = (tab) => Object.fromEntries(Object.entries(FILTERS[tab]).map(([param, id]) => [param, $(id).value]));

  function setInput(id, value) {
    const el = $(id);
    // A lista de usuários só chega do servidor depois: garante que o da URL exista como opção
    if ((id === 'fUser' || id === 'lUser') && value && ![...el.options].some((o) => o.value === value)) {
      el.append(h('option', { value }, value));
    }
    el.value = value; // data ou opção inválida vira ''
    if (!el.value) el.value = DEFAULTS[id] || '';
  }

  function urlFor(tab) {
    const params = new URLSearchParams({ tab });
    const filters = applied[tab];
    // As datas andam juntas: se uma foi mudada, as duas vão para a URL e o período do link fica fixo
    const customPeriod = 'start' in filters && (filters.start !== DEFAULTS.fStart || filters.end !== DEFAULTS.fEnd);
    Object.entries(filters).forEach(([param, value]) => {
      const isDate = param === 'start' || param === 'end';
      if (value && (!isDate || customPeriod)) params.set(param, value);
    });
    return `${location.pathname}?${params}`;
  }

  function saveUrl() {
    const url = urlFor(activeTab);
    if (url !== location.pathname + location.search) history.pushState(null, '', url);
  }

  function showTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    TABS.forEach((t) => { $(`tab-${t}`).hidden = t !== tab; });
    const key = JSON.stringify(applied[tab]);
    if (tab === 'analytics' && loaded.analytics !== key) loadAnalytics();
    if (tab === 'ledger' && loaded.ledger !== key) loadLedger();
  }

  function applyUrl() {
    const params = new URLSearchParams(location.search);
    const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'users';
    TABS.forEach((t) => {
      Object.entries(FILTERS[t]).forEach(([param, id]) => {
        // Só a aba da URL lê os parâmetros ("user" existe nas duas); a outra mantém o que tinha
        if (t === tab) setInput(id, params.get(param) || DEFAULTS[id] || '');
        else setInput(id, applied[t][param] || DEFAULTS[id] || '');
      });
      applied[t] = readInputs(t);
    });
    renderUsers();
    showTab(tab);
    history.replaceState(null, '', urlFor(tab)); // normaliza parâmetros inválidos
  }

  document.querySelectorAll('.tab').forEach((b) => {
    b.addEventListener('click', () => { showTab(b.dataset.tab); saveUrl(); });
  });
  window.addEventListener('popstate', applyUrl);

  function apply(tab, load) {
    applied[tab] = readInputs(tab);
    saveUrl();
    load();
  }

  // ---------- Usuários ----------
  function userRow(u) {
    const stepper = h(
      'span',
      { class: 'stepper' },
      h('button', { class: 'icon-btn', dataset: { act: 'dec' }, 'aria-label': 'Diminuir 100', title: '−100' }, '−'),
      h('input', { type: 'number', min: '0', step: '1', class: 'num', dataset: { act: 'tickets' }, value: u.tickets_left }),
      h('button', { class: 'icon-btn', dataset: { act: 'inc' }, 'aria-label': 'Aumentar 100', title: '+100' }, '+')
    );
    const quota = h('input', {
      type: 'number', min: '0', step: '1', class: 'quota-input', dataset: { act: 'quota' }, placeholder: 'padrão',
      value: u.daily_quota === null ? '' : u.daily_quota,
    });
    const role = h(
      'select',
      { dataset: { act: 'role' } },
      h('option', { value: 'user', selected: u.role === 'user' }, 'user'),
      h('option', { value: 'admin', selected: u.role === 'admin' }, 'admin')
    );
    return h(
      'tr',
      { dataset: { user: u.user } },
      h('td', {}, u.user),
      h('td', { class: 'center' }, stepper),
      h('td', { class: 'center' }, quota),
      h('td', {}, role),
      h('td', { class: 'trash-col' }, h('button', { class: 'trash', dataset: { act: 'del' }, title: 'Excluir usuário', 'aria-label': 'Excluir usuário' }, icon('trash')))
    );
  }

  // Sem acento e sem caixa; "maria silva" encontra maria.silva@…
  const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function matchesSearch(email, query) {
    const text = `${plain(email)} ${plain(email).split('@')[0].replace(/[._-]+/g, ' ')}`;
    return plain(query).split(/\s+/).filter(Boolean).every((term) => text.includes(term));
  }
  // Digitar só substitui a URL atual, para não encher o histórico
  $('userSearch').addEventListener('input', () => {
    applied.users = readInputs('users');
    history.replaceState(null, '', urlFor('users'));
    renderUsers();
  });

  function renderUsers() {
    const tbody = $('usersTable').querySelector('tbody');
    tbody.replaceChildren();
    if (state.users.length === 0) {
      tbody.append(h('tr', {}, h('td', { colspan: '5', class: 'muted' }, 'Nenhum usuário.')));
      return;
    }
    const query = $('userSearch').value.trim();
    const found = state.users.filter((u) => matchesSearch(u.user, query));
    $('userCount').textContent = query ? `${fmt(found.length)} de ${fmt(state.users.length)}` : `${fmt(state.users.length)} no total`;
    if (found.length === 0) tbody.append(h('tr', {}, h('td', { colspan: '5', class: 'muted' }, 'Nenhum analista encontrado.')));
    found.forEach((u) => tbody.append(userRow(u)));
  }

  async function saveUser(user, patch, tr) {
    tr.classList.add('saving');
    try {
      await api('/api/admin/users', { method: 'PATCH', body: { user, ...patch } });
      const u = state.users.find((x) => x.user === user);
      if (u) {
        if ('tickets_left' in patch) u.tickets_left = Number(patch.tickets_left);
        if ('daily_quota' in patch) u.daily_quota = patch.daily_quota === '' ? null : Number(patch.daily_quota);
        if ('role' in patch) u.role = patch.role;
      }
    } catch (e) {
      toast(e.message, true);
      renderUsers();
    } finally {
      tr.classList.remove('saving');
    }
  }

  const saveTimers = {};
  function scheduleSave(tr, user, patch, timerKey) {
    clearTimeout(saveTimers[timerKey]);
    saveTimers[timerKey] = setTimeout(() => saveUser(user, patch, tr), 600);
  }

  const usersBody = $('usersTable').querySelector('tbody');
  usersBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const tr = btn.closest('tr');
    const { user } = tr.dataset;

    if (btn.dataset.act === 'inc' || btn.dataset.act === 'dec') {
      const input = tr.querySelector('input[data-act="tickets"]');
      const v = Math.max(0, (parseInt(input.value, 10) || 0) + (btn.dataset.act === 'inc' ? 100 : -100));
      input.value = v;
      scheduleSave(tr, user, { tickets_left: v }, `${user}:tickets`);
    } else if (btn.dataset.act === 'del') {
      if (!confirm(`Excluir o usuário ${user}?`)) return;
      tr.classList.add('saving');
      try {
        await api(`/api/admin/users?user=${encodeURIComponent(user)}`, { method: 'DELETE' });
        state.users = state.users.filter((u) => u.user !== user);
        renderUsers();
        toast('Usuário excluído.');
      } catch (err) {
        tr.classList.remove('saving');
        toast(err.message, true);
      }
    }
  });

  usersBody.addEventListener('change', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    const { user } = tr.dataset;

    if (e.target.dataset.act === 'tickets') {
      const v = parseInt(e.target.value, 10);
      if (Number.isNaN(v) || v < 0) {
        toast('Informe um inteiro maior ou igual a 0.', true);
        renderUsers();
        return;
      }
      e.target.value = v;
      scheduleSave(tr, user, { tickets_left: v }, `${user}:tickets`);
    } else if (e.target.dataset.act === 'quota') {
      const raw = e.target.value.trim();
      const v = parseInt(raw, 10);
      if (raw !== '' && (Number.isNaN(v) || v < 0)) {
        toast('Informe um inteiro maior ou igual a 0 (ou deixe vazio para o padrão).', true);
        renderUsers();
        return;
      }
      scheduleSave(tr, user, { daily_quota: raw === '' ? '' : v }, `${user}:quota`);
    } else if (e.target.dataset.act === 'role') {
      saveUser(user, { role: e.target.value }, tr);
    }
  });

  $('addBtn').addEventListener('click', async () => {
    const btn = $('addBtn');
    const msg = $('addMsg');
    btn.disabled = true;
    msg.className = 'msg';
    msg.textContent = 'Adicionando…';
    try {
      const r = await api('/api/admin/users', { method: 'POST', body: { raw: $('addInput').value } });
      state.users = r.users;
      $('userSearch').value = '';
      applied.users = readInputs('users');
      history.replaceState(null, '', urlFor(activeTab));
      renderUsers();
      const parts = [`${r.added.length} adicionado(s)`];
      if (r.duplicated.length) parts.push(`${r.duplicated.length} já existente(s)`);
      if (r.invalid.length) parts.push(`inválido(s): ${r.invalid.join(', ')}`);
      msg.className = `msg${r.invalid.length ? ' err' : ''}`;
      msg.textContent = parts.join(' · ');
      $('addInput').value = r.invalid.join(', ');
    } catch (e) {
      msg.className = 'msg err';
      msg.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Analytics ----------
  function fillUserSelect(select, users) {
    const current = select.value;
    select.replaceChildren(h('option', { value: '' }, 'Todos'));
    const all = current && !users.includes(current) ? [...users, current] : users;
    all.forEach((u) => select.append(h('option', { value: u }, u)));
    select.value = current;
  }

  // Períodos prontos; "Mês" vai do dia 1º até hoje
  const PRESETS = {
    today: () => [DEFAULTS.fEnd, DEFAULTS.fEnd],
    week: () => [DEFAULTS.fStart, DEFAULTS.fEnd],
    month: () => [`${DEFAULTS.fEnd.slice(0, 8)}01`, DEFAULTS.fEnd],
  };
  const presetButtons = [...document.querySelectorAll('[data-preset]')];
  function markPreset() {
    const { start, end } = applied.analytics;
    const match = Object.keys(PRESETS).find((name) => PRESETS[name]().join() === [start, end].join());
    presetButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === match)));
  }
  presetButtons.forEach((b) => b.addEventListener('click', () => {
    [$('fStart').value, $('fEnd').value] = PRESETS[b.dataset.preset]();
    apply('analytics', loadAnalytics);
  }));

  function setLoading(on) {
    $('analyticsResult').classList.toggle('loading', on);
    $('analyticsResult').setAttribute('aria-busy', String(on));
    $('fApply').disabled = on;
  }

  let analyticsSeq = 0; // descarta respostas antigas (voltar/avançar rápido)
  async function loadAnalytics() {
    const seq = ++analyticsSeq;
    markPreset();
    setLoading(true);
    loaded.analytics = JSON.stringify(applied.analytics);
    try {
      const r = await api(`/api/admin/analytics?${new URLSearchParams(applied.analytics)}`);
      if (seq !== analyticsSeq) return;
      fillUserSelect($('fUser'), r.users);
      fillUserSelect($('lUser'), r.users);
      $('kCalls').textContent = fmt(r.totals.calls);
      $('kTickets').textContent = fmt(r.totals.tickets);
      $('kApi').textContent = fmt(r.totals.api_calls);
      $('kRatio').textContent = fmtRatio(ratioOf(r.totals.ratio_api_calls, r.totals.ratio_tickets));
      $('kGran').textContent = `Granularidade: ${{ hour: 'hora', '6h': '6 horas', day: 'dia' }[r.granularity]}${r.granularity === 'hour' ? '' : ' · clique em um dia para ver hora a hora'}`;
      renderChart(r);
      state.rank = r.ranking.map((x) => ({ ...x, ratio: ratioOf(x.ratio_api_calls, x.ratio_tickets) }));
      renderRank();
    } catch (e) {
      if (seq !== analyticsSeq) return;
      delete loaded.analytics;
      toast(e.message, true);
    } finally {
      if (seq === analyticsSeq) setLoading(false);
    }
  }
  $('fApply').addEventListener('click', () => apply('analytics', loadAnalytics));

  // Clique na data (ou na coluna) de um dia: abre aquele dia hora a hora
  function dayAt(event) {
    const { chart, lastAnalytics: r } = state;
    if (!chart || !r || r.granularity === 'hour') return null;
    const { x } = chart.scales;
    const { offsetX, offsetY } = event;
    if (offsetX < x.left || offsetX > x.right || offsetY < x.top || offsetY > chart.chartArea.bottom) return null;
    const bucket = r.buckets[x.getValueForPixel(offsetX)];
    return bucket ? bucket.key.slice(0, 10) : null;
  }
  $('chart').addEventListener('mousemove', (e) => { $('chart').style.cursor = dayAt(e) ? 'pointer' : 'default'; });
  $('chart').addEventListener('click', (e) => {
    const day = dayAt(e);
    if (!day) return;
    $('fStart').value = day;
    $('fEnd').value = day;
    apply('analytics', loadAnalytics);
  });

  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  // Redesenha o gráfico com as cores do tema atual
  window.addEventListener('themechange', () => { if (state.lastAnalytics) renderChart(state.lastAnalytics); });

  function renderChart(r) {
    state.lastAnalytics = r;
    const bar = (label, key, color) => ({ type: 'bar', label, data: r.buckets.map((b) => b[key]), backgroundColor: color, stack: 'calls', yAxisID: 'y', order: 2 });
    const line = (label, data, color) => ({ type: 'line', label, data, borderColor: color, backgroundColor: color, yAxisID: 'y1', cubicInterpolationMode: 'monotone', pointRadius: 3, order: 1 });
    Chart.defaults.font.family = "'Hotmart Sans', Arial, sans-serif"; // eslint-disable-line no-undef
    Chart.defaults.color = token('--app-text-soft'); // eslint-disable-line no-undef
    const cfg = {
      data: {
        labels: r.buckets.map((b) => b.label),
        datasets: [
          bar('Sucesso', 'success', token('--cds-color-positive-light')),
          bar('Parcial', 'partial', token('--cds-color-attention')),
          bar('Falha', 'failed', token('--cds-color-negative')),
          bar('Processando', 'processing', token('--cds-base-color-neutral-300')),
          line('Tickets', r.buckets.map((b) => b.tickets), token('--app-tickets-line')),
          // Sem registro de chamadas (extrator antigo): não desenha ponto, para não parecer zero
          line('Chamadas à API', r.buckets.map((b) => (b.tickets > 0 && b.measured === 0 ? null : b.api_calls)), token('--cds-color-cta')),
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { position: 'top', stacked: true, grid: { color: token('--cds-color-border-light') }, ticks: { maxRotation: 60, autoSkip: true } },
          y: { stacked: true, beginAtZero: true, position: 'left', title: { display: true, text: 'Extrações' }, ticks: { precision: 0 } },
          y1: { beginAtZero: true, position: 'right', title: { display: true, text: 'Tickets e chamadas à API' }, grid: { drawOnChartArea: false }, ticks: { precision: 0 } },
        },
        plugins: {
          legend: { position: 'bottom' },
          tooltip: { backgroundColor: token('--cds-color-foreground'), titleColor: token('--cds-color-background'), bodyColor: token('--cds-color-background') },
        },
      },
    };
    if (state.chart) state.chart.destroy();
    state.chart = new Chart($('chart'), cfg); // eslint-disable-line no-undef
  }

  function renderRank() {
    const { sortKey, sortDir } = state;
    const rows = state.rank.slice().sort((a, b) => (a[sortKey] - b[sortKey]) * sortDir || a.user.localeCompare(b.user));
    const tbody = $('rankTable').querySelector('tbody');
    tbody.replaceChildren();
    if (rows.length === 0) {
      tbody.append(h('tr', {}, h('td', { colspan: '5', class: 'muted' }, 'Sem dados para o filtro.')));
    } else {
      rows.forEach((r) => tbody.append(h('tr', {}, h('td', {}, r.user), h('td', { class: 'center' }, fmt(r.calls)), h('td', { class: 'center' }, fmt(r.tickets)), h('td', { class: 'center' }, fmt(r.api_calls)), h('td', { class: 'center' }, fmtRatio(r.ratio)))));
    }
    document.querySelectorAll('#rankTable th.sortable').forEach((th) => {
      th.querySelector('i').textContent = th.dataset.sort === sortKey ? (sortDir === 1 ? '▲' : '▼') : '';
    });
  }
  document.querySelectorAll('#rankTable th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      state.sortDir = state.sortKey === th.dataset.sort ? -state.sortDir : -1;
      state.sortKey = th.dataset.sort;
      renderRank();
    });
  });

  // ---------- Movimentações (ledger) ----------
  const TYPE_LABELS = { consume: 'Consumo', refund: 'Devolução', transfer_out: 'Doação enviada', transfer_in: 'Doação recebida', admin_adjust: 'Ajuste de admin', reset: 'Reset diário' };

  let ledgerSeq = 0;
  async function loadLedger() {
    const btn = $('lApply');
    btn.disabled = true;
    const seq = ++ledgerSeq;
    loaded.ledger = JSON.stringify(applied.ledger);
    try {
      const rows = await api(`/api/admin/ledger?${new URLSearchParams(applied.ledger)}`);
      if (seq !== ledgerSeq) return;
      const tbody = $('ledgerTable').querySelector('tbody');
      tbody.replaceChildren();
      if (rows.length === 0) {
        tbody.append(h('tr', {}, h('td', { colspan: '5', class: 'muted' }, 'Nenhuma movimentação.')));
      }
      rows.forEach((r) => {
        const delta = Number(r.delta) || 0;
        const when = new Date(r.date);
        tbody.append(
          h(
            'tr',
            {},
            h('td', {}, Number.isNaN(when.getTime()) ? String(r.date) : when.toLocaleString('pt-BR')),
            h('td', {}, r.user),
            h('td', {}, TYPE_LABELS[r.type] || r.type),
            h('td', { class: `center ${delta < 0 ? 'neg' : 'pos'}` }, `${delta > 0 ? '+' : ''}${fmt(delta)}`),
            h('td', { class: 'muted' }, r.note || '')
          )
        );
      });
    } catch (e) {
      if (seq !== ledgerSeq) return;
      delete loaded.ledger;
      toast(e.message, true);
    } finally {
      if (seq === ledgerSeq) btn.disabled = false;
    }
  }
  $('lApply').addEventListener('click', () => apply('ledger', loadLedger));

  // ---------- Init ----------
  applyUrl();
  api('/api/admin/bootstrap')
    .then((r) => {
      $('userChip').textContent = r.email;
      state.users = r.users;
      state.config = r.config;
      renderConfig();
      renderUsers();
      fillUserSelect($('lUser'), r.users.map((u) => u.user).sort());
    })
    .catch((e) => toast(e.message, true));
})();
