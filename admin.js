(() => {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const CATEGORIES = (window.KEMUN_CATEGORIES || []).map((c) => ({ id: c.id, title: c.title.replace(/ Menu$/, '') }));
  const MEALS = window.KEMUN_MEAL_CLASSIFICATIONS || [];
  const KITFO_IDS = ['ln-kitfo', 'ln-gored-gored', 'ln-tibs-kitfo', 'ln-kemun-tibs', 'ln-awaze-tibs', 'ln-kemun-dekka'];

  const $ = (id) => document.getElementById(id);
  const state = { items: [], mealImages: {}, stats: null, year: null, editing: null, pendingImage: undefined };

  // ---------------- helpers ----------------
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function catTitle(id) {
    const c = CATEGORIES.find((x) => x.id === id);
    return c ? c.title : id;
  }
  /** Same fallback photo the public menu uses when a dish has no picture of its own. */
  function defaultDishPhoto(item) {
    if (item.category === 'breakfast') return 'assets/buna-breakfast.jpg';
    if (KITFO_IDS.includes(item.id)) return 'assets/kitfo-tibs.jpg';
    if (item.category === 'lunch' || item.category === 'fasting') return 'assets/hero-spread.jpg';
    return null;
  }

  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('is-error', isError);
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-visible'), 2600);
  }

  async function api(path, { method = 'GET', body, raw, contentType } = {}) {
    const headers = { 'X-Kemun-Admin': '1' };
    let payload;
    if (raw) {
      payload = raw;
      headers['Content-Type'] = contentType || 'application/octet-stream';
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.status === 401 && path !== '/api/admin/login') {
      showView('login');
      throw new Error('Your session ended. Please sign in again.');
    }
    if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
    return data;
  }

  function showView(which) {
    $('login-view').hidden = which !== 'login';
    $('offline-view').hidden = which !== 'offline';
    $('app-view').hidden = which !== 'app';
    if (which === 'login') setTimeout(() => $('login-password').focus(), 0);
  }

  // ---------------- boot & auth ----------------
  async function boot() {
    let me;
    try {
      const res = await fetch('/api/admin/me', { credentials: 'same-origin' });
      if (!res.ok) throw new Error();
      me = await res.json();
    } catch (_) {
      return showView('offline');
    }
    if (!me.authenticated) return showView('login');
    await enterApp();
  }

  async function enterApp() {
    showView('app');
    await Promise.all([loadMenu(), loadStats()]);
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    const password = $('login-password').value;
    try {
      await api('/api/admin/login', { method: 'POST', body: { password } });
      $('login-password').value = '';
      await enterApp();
    } catch (err) {
      $('login-error').textContent = err.message;
    }
  });

  $('btn-logout').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch (_) {}
    showView('login');
  });

  // ---------------- tabs ----------------
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
      document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.id !== `tab-${btn.dataset.tab}`; });
      if (btn.dataset.tab === 'dashboard') loadStats();
    });
  });

  // ---------------- dashboard ----------------
  async function loadStats() {
    try {
      state.stats = await api('/api/admin/stats');
    } catch (err) {
      return toast(err.message, true);
    }
    const thisYear = new Date().getFullYear();
    const years = new Set(Object.keys(state.stats.years).map(Number));
    years.add(thisYear);
    const sorted = [...years].sort((a, b) => b - a);
    if (!state.year || !years.has(state.year)) state.year = thisYear;
    $('year-select').innerHTML = sorted.map((y) => `<option value="${y}" ${y === state.year ? 'selected' : ''}>${y}</option>`).join('');
    renderDashboard();
  }

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.stats && !$('app-view').hidden) renderDashboard(); }, 150);
  });

  $('year-select').addEventListener('change', (e) => {
    state.year = Number(e.target.value);
    renderDashboard();
  });

  $('btn-toggle-table').addEventListener('click', (e) => {
    const showTable = $('monthly-table').hidden;
    $('monthly-table').hidden = !showTable;
    $('monthly-chart').hidden = showTable;
    e.currentTarget.textContent = showTable ? 'Show chart' : 'Show table';
    e.currentTarget.setAttribute('aria-pressed', String(showTable));
  });

  function monthRows(year) {
    const s = state.stats;
    return MONTHS.map((m, i) => {
      const key = `${year}-${String(i + 1).padStart(2, '0')}`;
      const v = s.months[key] || { visits: 0, unique: 0 };
      return { key, label: m, long: `${MONTHS_LONG[i]} ${year}`, visits: v.visits, unique: v.unique };
    });
  }

  function delta(cur, prev) {
    if (!prev) return '';
    const pct = Math.round(((cur - prev) / prev) * 100);
    const cls = pct >= 0 ? 'kpi__delta--up' : 'kpi__delta--down';
    return `<span class="kpi__delta ${cls}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span> `;
  }

  function renderDashboard() {
    const s = state.stats;
    const now = new Date(s.now);
    const curMonthKey = s.now.slice(0, 7);
    const prevDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const prevMonthKey = prevDate.toISOString().slice(0, 7);
    const curMonth = s.months[curMonthKey] || { visits: 0, unique: 0 };
    const prevMonth = s.months[prevMonthKey] || { visits: 0, unique: 0 };
    const yr = s.years[String(state.year)] || { visits: 0, unique: 0 };
    const prevYr = s.years[String(state.year - 1)] || { visits: 0, unique: 0 };
    const today = s.days[s.now.slice(0, 10)] || { visits: 0, unique: 0 };
    const monthName = MONTHS_LONG[now.getUTCMonth()];

    $('kpis').innerHTML = [
      { label: 'Customers today', value: today.unique, sub: `${fmt(today.visits)} visits` },
      { label: `Customers in ${monthName}`, value: curMonth.unique, sub: `${delta(curMonth.unique, prevMonth.unique)}${fmt(curMonth.visits)} visits` },
      { label: `Customers in ${state.year}`, value: yr.unique, sub: `${delta(yr.unique, prevYr.unique)}${fmt(yr.visits)} visits` },
      { label: 'All-time customers', value: s.total.unique, sub: `${fmt(s.total.visits)} visits` }
    ].map((k) => `
      <div class="kpi">
        <p class="kpi__label">${esc(k.label)}</p>
        <p class="kpi__value">${fmt(k.value)}</p>
        <p class="kpi__sub">${k.sub}</p>
      </div>`).join('');

    const rows = monthRows(state.year);
    $('monthly-title').textContent = `Customers per month · ${state.year}`;
    renderMonthlyChart(rows, curMonthKey);
    $('monthly-table').innerHTML = `
      <table>
        <thead><tr><th scope="col">Month</th><th scope="col" class="num">Customers</th><th scope="col" class="num">Visits</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${r.long}</td><td class="num">${fmt(r.unique)}</td><td class="num">${fmt(r.visits)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><th scope="row">Total ${state.year}</th><th class="num">${fmt(yr.unique)}</th><th class="num">${fmt(yr.visits)}</th></tr></tfoot>
      </table>`;

    const yearKeys = Object.keys(s.years).sort().reverse();
    $('yearly-table').innerHTML = yearKeys.length
      ? `<table>
          <thead><tr><th scope="col">Year</th><th scope="col" class="num">Customers</th><th scope="col" class="num">Visits</th><th scope="col" class="num">Avg. customers / month</th></tr></thead>
          <tbody>${yearKeys.map((y) => {
            const v = s.years[y];
            const activeMonths = Object.keys(s.months).filter((k) => k.startsWith(`${y}-`)).length || 1;
            return `<tr><td><strong>${y}</strong></td><td class="num">${fmt(v.unique)}</td><td class="num">${fmt(v.visits)}</td><td class="num">${fmt(Math.round(v.unique / activeMonths))}</td></tr>`;
          }).join('')}</tbody>
        </table>`
      : '<p class="chart-empty">No visits recorded yet. Visits appear here as soon as customers open the menu.</p>';
  }

  function niceMax(v) {
    if (v <= 5) return 5;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  function renderMonthlyChart(rows, curMonthKey) {
    const el = $('monthly-chart');
    const W = Math.max(520, Math.round(el.clientWidth || 760)), H = 260, padL = 44, padR = 8, padT = 22, padB = 28;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const max = niceMax(Math.max(...rows.map((r) => r.unique)));
    const band = plotW / rows.length;
    const barW = Math.min(24, band * 0.6);
    const y = (v) => padT + plotH - (v / max) * plotH;
    const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
    const maxRow = rows.reduce((a, b) => (b.unique > a.unique ? b : a), rows[0]);

    const barPath = (x, top, w, bottom) => {
      const h = bottom - top;
      if (h <= 0) return '';
      const r = Math.min(4, h, w / 2);
      return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${bottom} Z`;
    };

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Customers per month in ${state.year}">`;
    for (const t of ticks) {
      svg += `<line class="grid-line" x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}" />`;
      svg += `<text class="axis-label" x="${padL - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(Math.round(t))}</text>`;
    }
    rows.forEach((r, i) => {
      const cx = padL + band * i + band / 2;
      const isCur = r.key === curMonthKey;
      svg += `<g data-idx="${i}">`;
      svg += `<rect class="hover-band" x="${padL + band * i + 1}" y="${padT}" width="${band - 2}" height="${plotH}" opacity="0" />`;
      svg += `<path class="bar" d="${barPath(cx - barW / 2, y(r.unique), barW, y(0))}" />`;
      svg += `<rect class="hit" x="${padL + band * i}" y="${padT}" width="${band}" height="${plotH + padB}" />`;
      svg += `</g>`;
      svg += `<text class="axis-label ${isCur ? 'axis-label--current' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${r.label}</text>`;
      if ((r === maxRow && r.unique > 0) || (isCur && r.unique > 0)) {
        svg += `<text class="val-label" x="${cx}" y="${y(r.unique) - 6}" text-anchor="middle">${fmt(r.unique)}</text>`;
      }
    });
    svg += '</svg>';
    el.innerHTML = svg;

    const tip = $('chart-tip');
    el.querySelectorAll('g[data-idx]').forEach((g) => {
      const r = rows[Number(g.dataset.idx)];
      const bandEl = g.querySelector('.hover-band');
      g.addEventListener('mousemove', (e) => {
        bandEl.setAttribute('opacity', '1');
        tip.innerHTML = `<strong>${r.long}</strong>${fmt(r.unique)} customers<br>${fmt(r.visits)} visits`;
        tip.hidden = false;
        const tw = tip.offsetWidth;
        tip.style.left = `${Math.min(window.innerWidth - tw - 8, e.clientX + 14)}px`;
        tip.style.top = `${e.clientY - 12 - tip.offsetHeight}px`;
      });
      g.addEventListener('mouseleave', () => {
        bandEl.setAttribute('opacity', '0');
        tip.hidden = true;
      });
    });
  }

  // ---------------- menu items ----------------
  async function loadMenu() {
    try {
      const data = await api('/api/menu');
      state.items = data.items;
      state.mealImages = data.mealImages || {};
    } catch (err) {
      return toast(err.message, true);
    }
    renderItems();
    renderPictures();
  }

  const catOptions = CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('');
  $('item-category').insertAdjacentHTML('beforeend', catOptions);
  $('item-form-category').innerHTML = catOptions;
  $('item-search').addEventListener('input', renderItems);
  $('item-category').addEventListener('change', renderItems);

  function thumb(item) {
    const src = item.image || defaultDishPhoto(item);
    return src
      ? `<img class="thumb" src="${esc(src)}" alt="" loading="lazy" />`
      : '<span class="thumb thumb--none">None</span>';
  }

  function renderItems() {
    const q = $('item-search').value.trim().toLowerCase();
    const cat = $('item-category').value;
    const list = state.items.filter((i) =>
      (cat === 'all' || i.category === cat) &&
      (!q || `${i.name} ${i.amharic || ''} ${i.subSection || ''}`.toLowerCase().includes(q))
    );
    $('item-count').textContent = `${list.length} of ${state.items.length} items`;
    $('items-body').innerHTML = list.length ? list.map((i) => `
      <tr class="${i.available ? '' : 'is-off'}" data-id="${esc(i.id)}">
        <td>${thumb(i)}</td>
        <td>
          <div class="dish-name">${esc(i.name)}</div>
          <div class="dish-am">${esc(i.amharic || '')}${i.subSection ? ` · ${esc(i.subSection)}` : ''}</div>
        </td>
        <td><span class="cat-chip">${esc(catTitle(i.category))}</span></td>
        <td class="num"><input class="price-input" type="number" min="0" step="any" value="${Number(i.price)}" data-price aria-label="Price for ${esc(i.name)}" /></td>
        <td><label class="switch"><input type="checkbox" data-avail ${i.available ? 'checked' : ''} aria-label="${esc(i.name)} available" /><span></span></label></td>
        <td><div class="row-actions">
          <button type="button" class="btn btn--ghost btn--sm" data-edit>Edit</button>
          <button type="button" class="btn btn--danger btn--sm" data-remove>Remove</button>
        </div></td>
      </tr>`).join('')
      : '<tr><td colspan="6" class="chart-empty">No dishes match.</td></tr>';
  }

  async function patchItem(id, changes, okMsg) {
    try {
      const updated = await api(`/api/admin/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes });
      const idx = state.items.findIndex((i) => i.id === id);
      state.items[idx] = updated;
      renderItems();
      renderPictures();
      if (okMsg) toast(okMsg(updated));
      return updated;
    } catch (err) {
      toast(err.message, true);
      renderItems();
      throw err;
    }
  }

  $('items-body').addEventListener('change', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.matches('[data-price]')) {
      const price = Number(e.target.value);
      if (!Number.isFinite(price) || price < 0) return toast('Enter a valid price', true);
      patchItem(id, { price }, (u) => `${u.name} is now ETB ${fmt(u.price)}`).catch(() => {});
    } else if (e.target.matches('[data-avail]')) {
      patchItem(id, { available: e.target.checked }, (u) => `${u.name} marked ${u.available ? 'available' : 'sold out'}`).catch(() => {});
    }
  });

  $('items-body').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-price]')) e.target.blur();
  });

  $('items-body').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (!row) return;
    const item = state.items.find((i) => i.id === row.dataset.id);
    if (e.target.closest('[data-edit]')) openEditor(item);
    if (e.target.closest('[data-remove]')) removeItem(item);
  });

  function confirmDialog(title, text, okLabel = 'Remove') {
    const dlg = $('confirm-dialog');
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    $('confirm-ok').textContent = okLabel;
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true }));
  }

  async function removeItem(item) {
    if (!item) return;
    if (!(await confirmDialog(`Remove ${item.name}?`, 'It will disappear from the menu straight away.'))) return false;
    try {
      await api(`/api/admin/items/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      state.items = state.items.filter((i) => i.id !== item.id);
      renderItems();
      renderPictures();
      toast(`Removed ${item.name}`);
      return true;
    } catch (err) {
      toast(err.message, true);
      return false;
    }
  }

  // ---------------- item editor ----------------
  const form = $('item-form');
  const dialog = $('item-dialog');

  function setPreview(src) {
    $('item-photo-preview').innerHTML = src ? `<img src="${esc(src)}" alt="" />` : '';
  }

  function openEditor(item) {
    state.editing = item || null;
    state.pendingImage = undefined;
    $('item-error').textContent = '';
    $('item-dialog-title').textContent = item ? `Edit ${item.name}` : 'Add menu item';
    $('item-delete').hidden = !item;
    $('item-save').textContent = item ? 'Save changes' : 'Add to menu';
    const v = item || { category: $('item-category').value !== 'all' ? $('item-category').value : 'lunch', spice: 3, available: true, tags: [] };
    form.name.value = v.name || '';
    form.amharic.value = v.amharic || '';
    form.category.value = v.category;
    form.subSection.value = v.subSection || '';
    form.price.value = v.price ?? '';
    form.spice.value = String(v.spice || 3);
    form.description.value = v.description || '';
    form.available.checked = v.available !== false;
    form.signature.checked = (v.tags || []).includes('signature');
    form.fasting.checked = (v.tags || []).includes('fasting');
    form.priceUpdated.checked = Boolean(v.priceUpdated);
    setPreview(v.image || defaultDishPhoto(v));
    dialog.showModal();
  }

  $('btn-add-item').addEventListener('click', () => openEditor(null));
  dialog.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') || e.target === dialog) dialog.close();
  });

  async function uploadImage(file) {
    if (!file) return null;
    if (file.size > 5 * 1024 * 1024) throw new Error('That picture is over 5 MB');
    const res = await api('/api/admin/upload', { method: 'POST', raw: file, contentType: file.type });
    return res.path;
  }

  $('item-photo-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      $('item-photo-preview').style.opacity = '0.5';
      state.pendingImage = await uploadImage(file);
      setPreview(state.pendingImage);
    } catch (err) {
      $('item-error').textContent = err.message;
    } finally {
      $('item-photo-preview').style.opacity = '';
    }
  });

  $('item-photo-remove').addEventListener('click', () => {
    state.pendingImage = null;
    const base = state.editing || { category: form.category.value };
    setPreview(defaultDishPhoto({ ...base, category: form.category.value }));
  });

  $('item-delete').addEventListener('click', async () => {
    dialog.close();
    const ok = await removeItem(state.editing);
    if (!ok && state.editing) dialog.showModal();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('item-error').textContent = '';
    const keepTags = ((state.editing && state.editing.tags) || []).filter((t) => t !== 'signature' && t !== 'fasting');
    const tags = [...keepTags];
    if (form.signature.checked) tags.push('signature');
    if (form.fasting.checked) tags.push('fasting');
    const body = {
      name: form.name.value,
      amharic: form.amharic.value,
      category: form.category.value,
      subSection: form.subSection.value,
      price: Number(form.price.value),
      spice: Number(form.spice.value),
      description: form.description.value,
      available: form.available.checked,
      tags
    };
    if (state.pendingImage !== undefined) body.image = state.pendingImage;
    const btn = $('item-save');
    btn.disabled = true;
    try {
      if (state.editing) {
        // Explicit tag choice wins over the automatic "price updated" flag set by a price change.
        body.priceUpdated = form.priceUpdated.checked || (Number(state.editing.price) !== body.price);
        await patchItem(state.editing.id, body, (u) => `Saved ${u.name}`);
      } else {
        body.priceUpdated = form.priceUpdated.checked;
        const created = await api('/api/admin/items', { method: 'POST', body });
        state.items.unshift(created);
        renderItems();
        renderPictures();
        toast(`Added ${created.name} to the menu`);
      }
      dialog.close();
    } catch (err) {
      $('item-error').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  // ---------------- pictures ----------------
  function renderPictures() {
    $('meal-pictures').innerHTML = MEALS.map((m) => `
      <div class="meal-pic">
        <img src="${esc(state.mealImages[m.id] || m.image)}" alt="${esc(m.title)} card picture" />
        <div class="meal-pic__row">
          <span>${esc(m.title)}</span>
          <label class="btn btn--ghost btn--sm file-btn">Change
            <input type="file" accept="image/jpeg,image/png,image/webp" data-meal="${m.id}" aria-label="Change ${esc(m.title)} picture" />
          </label>
        </div>
      </div>`).join('');

    const dishes = state.items.filter((i) => i.category !== 'drinks' && i.category !== 'extras')
      .concat(state.items.filter((i) => i.category === 'drinks' || i.category === 'extras'));
    $('dish-pictures').innerHTML = dishes.map((i) => {
      const src = i.image || defaultDishPhoto(i);
      return `
        <button type="button" class="dish-pic" data-pic="${esc(i.id)}">
          ${src ? `<img src="${esc(src)}" alt="" loading="lazy" />` : '<span class="ph">No picture</span>'}
          <span class="dish-pic__name">${esc(i.name)}<span class="dish-pic__tag">${i.image ? 'Custom picture' : 'Default picture'}</span></span>
        </button>`;
    }).join('');
  }

  $('meal-pictures').addEventListener('change', async (e) => {
    const input = e.target.closest('[data-meal]');
    if (!input || !input.files[0]) return;
    const file = input.files[0];
    try {
      const p = await uploadImage(file);
      state.mealImages = await api('/api/admin/meal-images', { method: 'PUT', body: { [input.dataset.meal]: p } });
      renderPictures();
      toast('Picture updated');
    } catch (err) {
      toast(err.message, true);
    }
  });

  $('dish-pictures').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pic]');
    if (btn) openEditor(state.items.find((i) => i.id === btn.dataset.pic));
  });

  // ---------------- settings ----------------
  $('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    $('password-error').textContent = '';
    if (f.next.value !== f.repeat.value) {
      $('password-error').textContent = 'The new passwords do not match';
      return;
    }
    try {
      await api('/api/admin/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } });
      f.reset();
      toast('Password updated. Other devices were signed out.');
    } catch (err) {
      $('password-error').textContent = err.message;
    }
  });

  $('btn-reset-menu').addEventListener('click', async () => {
    if (!(await confirmDialog('Reset the whole menu?', 'All price changes, added dishes and new pictures will be lost.', 'Reset menu'))) return;
    try {
      const data = await api('/api/admin/reset-menu', { method: 'POST' });
      state.items = data.items;
      state.mealImages = data.mealImages;
      renderItems();
      renderPictures();
      toast('Menu reset to the original sheet');
    } catch (err) {
      toast(err.message, true);
    }
  });

  boot();
})();
