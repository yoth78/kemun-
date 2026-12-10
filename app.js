(() => {
  'use strict';

  const STORAGE_MENU_KEY = 'kemun_addis_menu_v1';
  const STORAGE_VISITOR_KEY = 'kemun_addis_visitor_v1';
  const STORAGE_TRAY_KEY = 'kemun_addis_tray_v1';

  const deepClone = (obj) => JSON.parse(JSON.stringify(obj));

  // The live menu comes from the server (managed on admin.html). The last copy is cached so the
  // page paints instantly, and the built-in menu is used when the site is opened without the server.
  function loadMenu() {
    try {
      const saved = localStorage.getItem(STORAGE_MENU_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
          applyMealImages(parsed.mealImages);
          return parsed.items;
        }
      }
    } catch (_) {}
    return deepClone(window.KEMUN_DEFAULT_MENU);
  }

  function applyMealImages(mealImages) {
    if (!mealImages || !window.KEMUN_MEAL_CLASSIFICATIONS) return;
    window.KEMUN_MEAL_CLASSIFICATIONS.forEach((meal) => {
      if (typeof mealImages[meal.id] === 'string') meal.image = mealImages[meal.id];
    });
  }

  function fetchLiveMenu() {
    if (!window.fetch || window.location.protocol === 'file:') return;
    fetch('/api/menu', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.items)) return;
        state.menu = data.items;
        applyMealImages(data.mealImages);
        try {
          localStorage.setItem(STORAGE_MENU_KEY, JSON.stringify({ items: data.items, mealImages: data.mealImages }));
        } catch (_) {}
        renderMenu();
        renderTray();
      })
      .catch(() => {});
  }

  // Anonymous visit counter for the admin dashboard: one random id per browser, one visit per tab session.
  function recordVisit() {
    if (!window.fetch || window.location.protocol === 'file:') return;
    try {
      if (sessionStorage.getItem('kemun_addis_visit_sent')) return;
      let id = localStorage.getItem(STORAGE_VISITOR_KEY);
      if (!id) {
        id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `v-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        localStorage.setItem(STORAGE_VISITOR_KEY, id);
      }
      sessionStorage.setItem('kemun_addis_visit_sent', '1');
      fetch('/api/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId: id }),
        keepalive: true
      }).catch(() => {});
    } catch (_) {}
  }

  function loadTray() {
    try {
      const saved = localStorage.getItem(STORAGE_TRAY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  }

  const state = {
    menu: loadMenu(),
    tray: loadTray(),
    activeCategory: 'all',
    search: '',
    spiceFilter: 'all',
    onlyFasting: false,
    onlySignature: false,
    viewMode: 'cards', // 'cards' | 'list'
    langMode: 'en-am', // 'en-am' | 'am-en'
    tableNumber: '',
    includeEstimateExtras: false,
    modalDishId: null
  };

  const els = {
    menuRoot: document.getElementById('menu-root'),
    catTabs: document.getElementById('category-tabs'),
    searchInput: document.getElementById('search-input'),
    btnClearSearch: document.getElementById('btn-clear-search'),
    spiceFilter: document.getElementById('spice-filter'),
    filterFasting: document.getElementById('filter-fasting'),
    filterSignature: document.getElementById('filter-signature'),
    viewBtns: document.querySelectorAll('.view-switch__btn'),
    btnLangMode: document.getElementById('btn-lang-mode'),
    spiceLegend: document.getElementById('spice-legend-interactive'),
    timeServiceLabel: document.getElementById('time-service-label'),
    btnTimeService: document.getElementById('btn-time-service'),
    // Tray
    btnOpenTray: document.getElementById('btn-open-tray'),
    btnCloseTray: document.getElementById('btn-close-tray'),
    trayDrawer: document.getElementById('tray-drawer'),
    trayBody: document.getElementById('tray-body'),
    trayFooter: document.getElementById('tray-footer'),
    trayCountTop: document.getElementById('tray-count-top'),
    mobileTrayBar: document.getElementById('mobile-tray-bar'),
    btnMobileTray: document.getElementById('btn-mobile-tray'),
    mobileTrayCount: document.getElementById('mobile-tray-count'),
    mobileTrayTotal: document.getElementById('mobile-tray-total'),
    // Modals & Backdrop
    backdrop: document.getElementById('backdrop'),
    dishModal: document.getElementById('dish-modal'),
    dishModalContent: document.getElementById('dish-modal-content'),
    btnPrintMenu: document.getElementById('btn-print-menu'),
    btnReplayWelcome: document.getElementById('btn-replay-welcome'),
    welcomeSplash: document.getElementById('welcome-splash'),
    btnSkipWelcome: document.getElementById('btn-skip-welcome'),
    homePage: document.getElementById('home-page'),
    menuPage: document.getElementById('menu-page'),
    btnEnterMenu: document.getElementById('btn-enter-menu'),
    btnEnterSpice: document.getElementById('btn-enter-spice'),
    btnBackHome: document.getElementById('btn-back-home'),
    btnGoHome: document.getElementById('btn-go-home'),
    mealGrid: document.getElementById('meal-classification-grid'),
    btnShowAllMeals: document.getElementById('btn-show-all-meals'),
    navHomeLink: document.querySelector('[data-nav-home]'),
    navStoryLink: document.querySelector('[data-jump-story]'),
    toast: document.getElementById('toast')
  };

  function setActiveTopNav(activeSelector) {
    document.querySelectorAll('.topbar__link').forEach((a) => a.classList.remove('is-active'));
    if (activeSelector) {
      const el = document.querySelector(activeSelector);
      if (el) el.classList.add('is-active');
    }
  }

  function showHomePage({ updateHash = true } = {}) {
    if (els.homePage) els.homePage.hidden = false;
    if (els.menuPage) els.menuPage.hidden = true;
    setActiveTopNav('[data-nav-home]');
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (updateHash && window.location.hash !== '#home') {
      history.pushState(null, '', '#home');
    }
  }

  function showMenuPage({ category = null, scrollTargetId = null, updateHash = true } = {}) {
    if (category !== null) {
      state.activeCategory = category;
      renderMenu();
    }
    if (els.homePage) els.homePage.hidden = true;
    if (els.menuPage) els.menuPage.hidden = false;

    if (scrollTargetId === 'story') {
      setActiveTopNav('[data-jump-story]');
    } else if (scrollTargetId && scrollTargetId.startsWith('section-')) {
      const cat = scrollTargetId.replace('section-', '');
      setActiveTopNav(`[data-jump-cat="${cat}"]`);
    } else if (category && category !== 'all') {
      setActiveTopNav(`[data-jump-cat="${category}"]`);
    } else {
      setActiveTopNav(null);
    }

    if (updateHash) {
      const nextHash = scrollTargetId === 'story' ? '#story' : '#menu';
      if (window.location.hash !== nextHash) {
        history.pushState(null, '', nextHash);
      }
    }

    requestAnimationFrame(() => {
      if (scrollTargetId) {
        const target = document.getElementById(scrollTargetId);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth' });
          return;
        }
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    });
  }

  let splashTimer = null;

  function dismissWelcomeSplash() {
    if (!els.welcomeSplash || els.welcomeSplash.hidden) return;
    clearTimeout(splashTimer);
    els.welcomeSplash.classList.add('is-leaving');
    setTimeout(() => {
      if (els.welcomeSplash) els.welcomeSplash.hidden = true;
    }, 480);
  }

  function runWelcomeSplash() {
    if (!els.welcomeSplash) return;
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      els.welcomeSplash.hidden = true;
      return;
    }
    clearTimeout(splashTimer);
    els.welcomeSplash.classList.remove('is-leaving');
    els.welcomeSplash.hidden = false;
    // Restart CSS animations cleanly for replay
    const inner = els.welcomeSplash.querySelector('.welcome-splash__inner');
    if (inner) {
      const clone = inner.cloneNode(true);
      inner.parentNode.replaceChild(clone, inner);
    }
    splashTimer = setTimeout(dismissWelcomeSplash, 2000);
  }

  let toastTimer = null;

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
    }, 2600);
  }

  function formatETB(amount) {
    return Number(amount || 0).toLocaleString('en-US');
  }

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function saveTray() {
    try {
      localStorage.setItem(STORAGE_TRAY_KEY, JSON.stringify(state.tray));
    } catch (_) {}
  }

  // Exact 5 growing seed sizes from Brand Guidelines p. 13 (1.0x, 1.3x, 1.8x, 2.8x, 3.1x scaled cleanly for UI)
  const SEED_WIDTHS = [11, 14, 17, 22, 25];

  function renderSeedSVG(widthPx, onDark = false) {
    const heightPx = Math.round(widthPx * 0.42);
    const fill = onDark ? '#E7AB2D' : '#C98F1B';
    return `<svg class="spice-seed" width="${widthPx}" height="${heightPx}" viewBox="0 0 24 10" fill="none" aria-hidden="true">
      <path d="M0 5C6 1.5 18 1.5 24 5C18 8.5 6 8.5 0 5Z" fill="${fill}"/>
      <path d="M3 2.5C9 0.2 15 0.2 21 2.5C15 1.3 9 1.3 3 2.5Z" fill="${fill}"/>
      <path d="M3 7.5C9 9.8 15 9.8 21 7.5C15 8.7 9 8.7 3 7.5Z" fill="${fill}"/>
    </svg>`;
  }

  function renderSpiceScale(level, { showLabel = true, onDark = false, compactLabel = true } = {}) {
    const meta = window.KEMUN_SPICE_LEVELS.find((s) => s.level === Number(level)) || window.KEMUN_SPICE_LEVELS[0];
    let seeds = '';
    for (let i = 0; i < meta.level; i++) {
      seeds += renderSeedSVG(SEED_WIDTHS[i], onDark);
    }
    const shortEn = meta.label.split(',')[0].trim();
    const labelText = state.langMode === 'am-en' ? `${meta.level} · ${meta.amharic}` : `${meta.level} · ${compactLabel ? shortEn : meta.label}`;
    return `
      <div class="spice-scale" title="Spice Level ${meta.level}: ${escapeHTML(meta.label)} — ${escapeHTML(meta.note)}">
        <span class="spice-scale__seeds">${seeds}</span>
        ${showLabel ? `<span class="spice-scale__label" style="${onDark ? 'color:rgba(243,238,228,0.85);' : ''}">${escapeHTML(labelText)}</span>` : ''}
      </div>
    `;
  }

  function renderShortCuminLine() {
    return `
      <div class="cumin-line cumin-line--short cumin-line--compact" aria-hidden="true">
        <svg class="cumin-line__svg" viewBox="0 0 260 18" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g transform="translate(52,9) scale(0.46)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
          <g transform="translate(76,9) scale(0.62)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
          <g transform="translate(102,9) scale(0.84)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
          <g transform="translate(130,9) scale(1.06)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
          <g transform="translate(158,9) scale(0.84)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
          <g transform="translate(184,9) scale(0.62)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
          <g transform="translate(208,9) scale(0.46)"><path d="M-12 0C-6 -3.5 6 -3.5 12 0C6 3.5 -6 3.5 -12 0Z" fill="#E7AB2D"/><path d="M-9 -2.3C-3 -4.6 3 -4.6 9 -2.3C3 -3.4 -3 -3.4 -9 -2.3Z" fill="#E7AB2D"/><path d="M-9 2.3C-3 4.6 3 4.6 9 2.3C3 3.4 -3 3.4 -9 2.3Z" fill="#E7AB2D"/></g>
        </svg>
      </div>
    `;
  }

  function updateServiceWindow() {
    const hour = new Date().getHours();
    let label = 'Midday Service · Lunch Menu';
    let targetCat = 'lunch';
    if (hour >= 5 && hour < 11) {
      label = 'Morning Service · Breakfast Menu';
      targetCat = 'breakfast';
    } else if (hour >= 17 || hour < 5) {
      label = 'Evening Service · Dinner Menu';
      targetCat = 'dinner';
    }
    els.timeServiceLabel.textContent = label;
    els.btnTimeService.dataset.targetCat = targetCat;
  }

  function matchesCategory(item, cat) {
    if (cat === 'all') return true;
    if (cat === 'lunch' || cat === 'dinner') {
      return item.category === 'lunch' || item.category === 'fasting';
    }
    return item.category === cat;
  }

  function renderMealClassifications() {
    if (!els.mealGrid || !window.KEMUN_MEAL_CLASSIFICATIONS) return;
    const matchingAll = state.menu.filter(matchesNonCategoryFilters);

    els.mealGrid.innerHTML = window.KEMUN_MEAL_CLASSIFICATIONS.map((meal) => {
      const isActive = state.activeCategory === meal.id;
      const count = matchingAll.filter((i) => matchesCategory(i, meal.id)).length;
      const title = state.langMode === 'am-en' ? meal.amharic : meal.title;
      const secondary = state.langMode === 'am-en' ? meal.title : meal.amharic;

      return `
        <button
          type="button"
          class="meal-card ${isActive ? 'is-active' : ''}"
          data-meal-select="${meal.id}"
          aria-pressed="${isActive}">
          <div class="meal-card__media">
            <img src="${meal.image}" alt="${escapeHTML(meal.imageAlt)}" class="meal-card__img" />
            <span class="meal-card__badge">${isActive ? 'Selected · ' : ''}${count} dishes</span>
            <div class="meal-card__scrim">
              <span class="meal-card__eyebrow">${escapeHTML(meal.eyebrow)}</span>
              <div class="meal-card__headline">
                <strong>${escapeHTML(title)}</strong>
                <span class="meal-card__am">${escapeHTML(secondary)}</span>
              </div>
            </div>
          </div>
          <div class="meal-card__body">
            <span class="meal-card__hours">${escapeHTML(meal.hours)}</span>
            <p class="meal-card__desc">${escapeHTML(meal.subtitle)}</p>
          </div>
        </button>
      `;
    }).join('');

    if (els.btnShowAllMeals) {
      els.btnShowAllMeals.hidden = state.activeCategory === 'all';
    }
  }

  function matchesNonCategoryFilters(item) {
    if (state.search.trim()) {
      const q = state.search.trim().toLowerCase();
      const hay = `${item.name} ${item.amharic} ${item.description} ${item.subSection || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (state.spiceFilter !== 'all' && Number(item.spice) !== Number(state.spiceFilter)) {
      return false;
    }
    if (state.onlyFasting && !(item.tags || []).includes('fasting') && item.category !== 'fasting') {
      return false;
    }
    if (state.onlySignature && !(item.tags || []).includes('signature')) {
      return false;
    }
    return true;
  }

  function renderCategoryTabs() {
    const matchingAll = state.menu.filter(matchesNonCategoryFilters);
    const tabs = [
      { id: 'all', title: 'All Menu', amharic: 'ሁሉም', count: matchingAll.length },
      {
        id: 'breakfast',
        title: 'Breakfast',
        amharic: 'ቁርስ',
        count: matchingAll.filter((i) => matchesCategory(i, 'breakfast')).length
      },
      {
        id: 'lunch',
        title: 'Lunch',
        amharic: 'ምሳ',
        count: matchingAll.filter((i) => matchesCategory(i, 'lunch')).length
      },
      {
        id: 'dinner',
        title: 'Dinner',
        amharic: 'እራት',
        count: matchingAll.filter((i) => matchesCategory(i, 'dinner')).length
      },
      ...window.KEMUN_CATEGORIES.filter((c) => ['fasting', 'drinks', 'extras'].includes(c.id)).map((c) => ({
        id: c.id,
        title: c.title.replace(' Menu', ''),
        amharic: c.amharic,
        count: matchingAll.filter((i) => matchesCategory(i, c.id)).length
      }))
    ];

    els.catTabs.innerHTML = tabs
      .map((t) => {
        const label = state.langMode === 'am-en' ? `${t.amharic} · ${t.title}` : t.title;
        return `
          <button
            type="button"
            role="tab"
            aria-selected="${state.activeCategory === t.id}"
            class="cat-tab ${state.activeCategory === t.id ? 'is-active' : ''}"
            data-cat="${t.id}">
            <span>${escapeHTML(label)}</span>
            <span class="cat-tab__count">${t.count}</span>
          </button>
        `;
      })
      .join('');
  }

  function renderBadges(item) {
    const badges = [];
    if (!item.available) badges.push('<span class="badge badge--soldout">Sold Out</span>');
    if ((item.tags || []).includes('signature')) badges.push('<span class="badge badge--signature">Signature</span>');
    if ((item.tags || []).includes('fasting') || item.category === 'fasting') badges.push('<span class="badge badge--fasting">Fasting</span>');
    if (item.priceUpdated) badges.push('<span class="badge badge--updated">Price Updated</span>');
    if (Number(item.spice) >= 4) badges.push('<span class="badge badge--berbere">Spicy</span>');
    return badges.length ? `<div class="dish-card__badges">${badges.join('')}</div>` : '';
  }

  // A dish's own picture (set on the admin page), else a house photo for its kind of dish.
  const GRILL_IDS = ['ln-kitfo', 'ln-gored-gored', 'ln-tibs-kitfo', 'ln-kemun-tibs', 'ln-awaze-tibs', 'ln-kemun-dekka'];
  function dishPhoto(item) {
    if (item.image) return item.image;
    if (item.category === 'breakfast') return 'assets/buna-breakfast.jpg';
    const dinner = state.activeCategory === 'dinner';
    if (GRILL_IDS.includes(item.id)) return dinner ? 'assets/dinner-table.jpg' : 'assets/kitfo-tibs.jpg';
    if (item.category === 'lunch' || item.category === 'fasting') return dinner ? 'assets/dinner-table.jpg' : 'assets/hero-spread.jpg';
    return null;
  }

  function renderDishPhoto(item, cls) {
    const src = dishPhoto(item);
    if (!src) {
      return `<div class="${cls} ${cls}--placeholder" data-open-dish="${item.id}" aria-hidden="true">
        <img src="assets/submark-gold.png" alt="" loading="lazy" />
      </div>`;
    }
    return `<div class="${cls}" data-open-dish="${item.id}">
      <img src="${escapeHTML(src)}" alt="${escapeHTML(item.name)}" loading="lazy" />
    </div>`;
  }

  function renderDishCard(item) {
    const primaryTitle = state.langMode === 'am-en' ? (item.amharic || item.name) : item.name;
    const secondaryTitle = state.langMode === 'am-en' ? item.name : item.amharic;
    const showSpice = item.category !== 'drinks' || Number(item.spice) > 1;

    return `
      <article class="dish-card ${item.available ? '' : 'is-unavailable'}" data-dish-id="${item.id}">
        <div>
          ${renderDishPhoto(item, 'dish-card__photo')}
          ${renderBadges(item)}
          <div class="dish-card__top">
            <div>
              <h3 class="dish-card__title" data-open-dish="${item.id}">${escapeHTML(primaryTitle)}</h3>
              ${secondaryTitle ? `<p class="dish-card__amharic">${escapeHTML(secondaryTitle)}</p>` : ''}
            </div>
          </div>
          <p class="dish-card__desc">${escapeHTML(item.description)}</p>
        </div>

        <div>
          <div class="dish-card__footer">
            <div class="dish-card__meta-left">
              <div class="price-tag">
                <span class="price-tag__currency">ETB</span>
                <span class="price-tag__amount">${formatETB(item.price)}</span>
              </div>
              ${showSpice ? renderSpiceScale(item.spice) : '<span class="spice-scale__label">Chilled / Brewed</span>'}
            </div>

            <div class="dish-card__actions">
              <button type="button" class="btn-detail" data-open-dish="${item.id}">Details</button>
              <button type="button" class="btn-add" data-add-dish="${item.id}" ${item.available ? '' : 'disabled'}>
                ${item.available ? '+ Add' : 'Out'}
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderDishRow(item) {
    const primaryTitle = state.langMode === 'am-en' ? (item.amharic || item.name) : item.name;
    const secondaryTitle = state.langMode === 'am-en' ? item.name : item.amharic;
    const showSpice = item.category !== 'drinks' || Number(item.spice) > 1;

    return `
      <div class="dish-row ${item.available ? '' : 'is-unavailable'}" data-dish-id="${item.id}">
        ${renderDishPhoto(item, 'dish-row__photo')}
        <div class="dish-row__main">
          ${renderBadges(item)}
          <div class="dish-row__headline">
            <span class="dish-row__name" data-open-dish="${item.id}">${escapeHTML(primaryTitle)}</span>
            ${secondaryTitle ? `<span class="dish-row__amharic">${escapeHTML(secondaryTitle)}</span>` : ''}
          </div>
          <p class="dish-row__desc">${escapeHTML(item.description)}</p>
          ${showSpice ? renderSpiceScale(item.spice) : ''}
        </div>

        <div class="dish-row__right">
          <div class="price-tag">
            <span class="price-tag__currency">ETB</span>
            <span class="price-tag__amount">${formatETB(item.price)}</span>
          </div>
          <div class="dish-card__actions">
            <button type="button" class="btn-detail" data-open-dish="${item.id}">Details</button>
            <button type="button" class="btn-add" data-add-dish="${item.id}" ${item.available ? '' : 'disabled'}>
              ${item.available ? '+ Add' : 'Out'}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderMenu() {
    renderMealClassifications();
    renderCategoryTabs();

    const filtered = state.menu.filter((item) => {
      if (!matchesCategory(item, state.activeCategory)) return false;
      return matchesNonCategoryFilters(item);
    });

    const hasActiveFilters =
      state.search.trim() !== '' ||
      state.spiceFilter !== 'all' ||
      state.onlyFasting ||
      state.onlySignature ||
      state.activeCategory !== 'all';

    let html = '';

    if (hasActiveFilters) {
      const parts = [];
      if (state.activeCategory !== 'all') parts.push(`Category: ${state.activeCategory}`);
      if (state.spiceFilter !== 'all') parts.push(`Spice Level ${state.spiceFilter}`);
      if (state.onlyFasting) parts.push('Fasting / Vegan');
      if (state.onlySignature) parts.push('House Signatures');
      if (state.search.trim()) parts.push(`“${escapeHTML(state.search.trim())}”`);

      html += `
        <div class="status-banner">
          <span>Showing <strong>${filtered.length}</strong> ${filtered.length === 1 ? 'item' : 'items'} (${parts.join(' · ')})</span>
          <button type="button" id="btn-reset-filters" class="btn-detail">Clear Filters</button>
        </div>
      `;
    }

    if (filtered.length === 0) {
      html += `
        <div class="empty-state">
          <p class="eyebrow">NO MATCHING DISHES</p>
          <h3>Nothing in the pot matches that search.</h3>
          <p style="color:var(--addis-night-80); margin-bottom:18px;">Try clearing your spice or search filters to explore the full Kemun Addis menu.</p>
          <button type="button" id="btn-reset-filters-empty" class="hero__cta">Show Full Menu</button>
        </div>
      `;
      els.menuRoot.innerHTML = html;
      return;
    }

    const categoriesToShow = window.KEMUN_CATEGORIES.filter((cat) =>
      filtered.some((item) => item.category === cat.id)
    ).map((cat) => {
      if (state.activeCategory === 'dinner' && cat.id === 'lunch') {
        return {
          ...cat,
          id: 'dinner',
          sourceCategoryId: 'lunch',
          eyebrow: 'EVENING TABLE · እራት',
          title: 'Dinner Menu',
          amharic: 'የእራት ዝርዝር',
          subtitle: 'Candlelit platters, sizzling tibs, minced kitfo, and patient slow-simmered wots.'
        };
      }
      return { ...cat, sourceCategoryId: cat.id };
    });

    categoriesToShow.forEach((cat, idx) => {
      const catItems = filtered.filter((item) => item.category === cat.sourceCategoryId);
      if (idx > 0) {
        html += renderShortCuminLine();
      }

      html += `
        <section id="section-${cat.id}" class="menu-section" aria-labelledby="heading-${cat.id}">
          <header class="menu-section__header">
            <div>
              <p class="eyebrow">${escapeHTML(cat.eyebrow)}</p>
              <div class="menu-section__title-row">
                <h2 id="heading-${cat.id}" class="menu-section__title">${escapeHTML(state.langMode === 'am-en' ? cat.amharic : cat.title)}</h2>
                <span class="menu-section__amharic">${escapeHTML(state.langMode === 'am-en' ? cat.title : cat.amharic)}</span>
              </div>
              <p class="menu-section__subtitle">${escapeHTML(cat.subtitle)}</p>
            </div>
            <span class="service-pill">${catItems.length} ${catItems.length === 1 ? 'dish' : 'dishes'}</span>
          </header>
      `;

      // Group by subSection while preserving order
      const subOrder = [];
      catItems.forEach((item) => {
        const sub = item.subSection || '';
        if (!subOrder.includes(sub)) subOrder.push(sub);
      });

      subOrder.forEach((sub) => {
        const subItems = catItems.filter((item) => (item.subSection || '') === sub);
        if (sub && subOrder.length > 1) {
          html += `<h3 class="menu-subsection-label">${escapeHTML(sub)}</h3>`;
        }
        if (state.viewMode === 'cards') {
          html += `<div class="dish-grid">${subItems.map(renderDishCard).join('')}</div>`;
        } else {
          html += `<div class="dish-list">${subItems.map(renderDishRow).join('')}</div>`;
        }
      });

      html += `</section>`;
    });

    els.menuRoot.innerHTML = html;
  }

  function renderSpiceLegend() {
    els.spiceLegend.innerHTML = window.KEMUN_SPICE_LEVELS.map((s) => {
      const active = Number(state.spiceFilter) === s.level;
      return `
        <li class="spice-legend-row" style="cursor:pointer; padding:8px 10px; border-radius:8px; ${active ? 'background:rgba(231,171,45,0.16);' : ''}" data-legend-spice="${s.level}">
          <div>${renderSpiceScale(s.level, { showLabel: false, onDark: true })}</div>
          <div>
            <strong>${s.level} · ${escapeHTML(s.label)} (${escapeHTML(s.amharic)})</strong>
            <span>${escapeHTML(s.note)}</span>
          </div>
        </li>
      `;
    }).join('');
  }

  // ================= TABLE TRAY LOGIC =================
  function addToTray(dishId, { spicePref = null, note = '', qty = 1 } = {}) {
    const item = state.menu.find((m) => m.id === dishId);
    if (!item || !item.available) return;

    const cleanNote = note.trim();
    const key = `${dishId}__${spicePref || ''}__${cleanNote}`;
    const existing = state.tray.find((t) => t.key === key);
    if (existing) {
      existing.qty += qty;
    } else {
      state.tray.push({
        key,
        dishId,
        name: item.name,
        amharic: item.amharic,
        price: Number(item.price),
        spicePref: spicePref || null,
        note: cleanNote,
        qty
      });
    }
    saveTray();
    renderTray();
    showToast(`Added ${item.name} to Table Tray`);
  }

  function updateTrayQty(key, delta) {
    const idx = state.tray.findIndex((t) => t.key === key);
    if (idx === -1) return;
    state.tray[idx].qty += delta;
    if (state.tray[idx].qty <= 0) {
      state.tray.splice(idx, 1);
    }
    saveTray();
    renderTray();
  }

  function renderTray() {
    const totalCount = state.tray.reduce((acc, t) => acc + t.qty, 0);
    const subtotal = state.tray.reduce((acc, t) => acc + t.price * t.qty, 0);

    els.trayCountTop.textContent = totalCount;
    els.mobileTrayCount.textContent = totalCount;
    els.mobileTrayTotal.textContent = `ETB ${formatETB(subtotal)}`;
    els.mobileTrayBar.classList.toggle('has-items', totalCount > 0);

    if (state.tray.length === 0) {
      els.trayBody.innerHTML = `
        <div class="empty-state" style="margin-top:24px;">
          <p class="eyebrow">EMPTY TRAY</p>
          <h3>Your table tray is waiting.</h3>
          <p style="font-size:14px; color:var(--addis-night-80);">Tap <strong>+ Add</strong> on any breakfast, lunch, drink, or extra to build your order summary.</p>
        </div>
      `;
      els.trayFooter.innerHTML = `
        <button type="button" id="btn-tray-browse" class="hero__cta" style="width:100%; justify-content:center;">Browse Menu</button>
      `;
      return;
    }

    els.trayBody.innerHTML = `
      <div style="margin-bottom:14px;">
        <label style="display:block; font-size:12px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:var(--gold-text); margin-bottom:6px;">
          Table Number / Guest Name (Optional)
        </label>
        <input id="tray-table-input" type="text" value="${escapeHTML(state.tableNumber)}" placeholder="e.g. Table 4 or Takeaway" style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--addis-night-20); background:#fff; font-size:14px;" />
      </div>
      ${state.tray
        .map(
          (t) => `
          <div class="tray-item">
            <div>
              <h4 class="tray-item__title">${escapeHTML(t.name)}</h4>
              <div class="tray-item__sub">
                ${escapeHTML(t.amharic || '')}
                ${t.spicePref ? ` · Spice: ${escapeHTML(t.spicePref)}` : ''}
                ${t.note ? ` · Note: “${escapeHTML(t.note)}”` : ''}
              </div>
              <div style="font-size:13px; font-weight:700; margin-top:4px;">ETB ${formatETB(t.price * t.qty)}</div>
            </div>
            <div class="qty-ctrl">
              <button type="button" data-tray-dec="${escapeHTML(t.key)}" aria-label="Decrease quantity">−</button>
              <span style="min-width:18px; text-align:center; font-size:13px; font-weight:700;">${t.qty}</span>
              <button type="button" data-tray-inc="${escapeHTML(t.key)}" aria-label="Increase quantity">+</button>
            </div>
          </div>
        `
        )
        .join('')}
    `;

    const serviceCharge = state.includeEstimateExtras ? Math.round(subtotal * 0.1) : 0;
    const vat = state.includeEstimateExtras ? Math.round((subtotal + serviceCharge) * 0.15) : 0;
    const grandTotal = subtotal + serviceCharge + vat;

    els.trayFooter.innerHTML = `
      <label style="display:flex; align-items:center; gap:8px; font-size:12px; color:var(--addis-night-80); margin-bottom:12px; cursor:pointer;">
        <input type="checkbox" id="chk-estimate-tax" ${state.includeEstimateExtras ? 'checked' : ''} />
        Preview 10% Service + 15% VAT estimate
      </label>
      <div class="tray-summary-row">
        <span style="font-size:14px; color:var(--addis-night-80);">Subtotal (${totalCount} ${totalCount === 1 ? 'item' : 'items'})</span>
        <strong>ETB ${formatETB(subtotal)}</strong>
      </div>
      ${
        state.includeEstimateExtras
          ? `
        <div class="tray-summary-row" style="font-size:13px; color:var(--addis-night-60);">
          <span>Service (10%) + VAT (15%)</span>
          <span>ETB ${formatETB(serviceCharge + vat)}</span>
        </div>
        `
          : ''
      }
      <div class="tray-summary-row" style="font-size:18px; padding-top:8px; border-top:1px solid var(--addis-night-10); margin-bottom:14px;">
        <strong>Total Estimate</strong>
        <strong>ETB ${formatETB(grandTotal)}</strong>
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="btn-copy-order" class="hero__cta" style="flex:1; justify-content:center;">Copy Order for Waiter</button>
        <button type="button" id="btn-clear-tray" class="btn-detail">Clear</button>
      </div>
    `;
  }

  // ================= MODALS & DRAWERS =================
  function openBackdrop() {
    els.backdrop.hidden = false;
    requestAnimationFrame(() => els.backdrop.classList.add('is-open'));
  }

  function closeAllOverlays() {
    els.backdrop.classList.remove('is-open');
    els.dishModal.classList.remove('is-open');
    els.trayDrawer.classList.remove('is-open');
    setTimeout(() => {
      els.backdrop.hidden = true;
      els.dishModal.hidden = true;
      els.trayDrawer.hidden = true;
    }, 260);
  }

  function openTrayDrawer() {
    renderTray();
    openBackdrop();
    els.trayDrawer.hidden = false;
    requestAnimationFrame(() => els.trayDrawer.classList.add('is-open'));
  }

  function openDishModal(dishId) {
    const item = state.menu.find((m) => m.id === dishId);
    if (!item) return;
    state.modalDishId = dishId;

    const catObj = window.KEMUN_CATEGORIES.find((c) => c.id === item.category);
    const spiceMeta = window.KEMUN_SPICE_LEVELS.find((s) => s.level === Number(item.spice)) || window.KEMUN_SPICE_LEVELS[0];
    const pairingItems = (item.pairings || [])
      .map((pid) => state.menu.find((m) => m.id === pid))
      .filter(Boolean);
    const fallbackExtras = pairingItems.length
      ? pairingItems
      : state.menu.filter((m) => m.category === 'extras' && m.available).slice(0, 4);

    const modalPhoto = dishPhoto(item);

    els.dishModalContent.innerHTML = `
      ${modalPhoto ? `<img src="${modalPhoto}" alt="${escapeHTML(item.name)}" class="modal__photo" />` : ''}
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
        <div>
          <p class="eyebrow">${escapeHTML(catObj ? catObj.eyebrow : item.category)}</p>
          <h2 id="modal-dish-title" style="font-family:var(--font-display); font-size:32px; line-height:1.15; margin:6px 0 4px; font-weight:400;">
            ${escapeHTML(item.name)}
          </h2>
          ${item.amharic ? `<p style="font-family:var(--font-am-head); font-size:20px; color:var(--addis-night-80); margin:0 0 12px;">${escapeHTML(item.amharic)}</p>` : ''}
        </div>
        <button type="button" id="btn-close-dish-modal" class="btn-close btn-close--dark" aria-label="Close dish details">&times;</button>
      </div>

      ${renderBadges(item)}

      <p style="font-size:16px; line-height:1.6; color:var(--addis-night-80); margin:12px 0 18px;">
        ${escapeHTML(item.description)}
      </p>

      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; padding:14px 16px; background:var(--teff-tint); border-radius:10px; margin-bottom:18px;">
        <div>
          ${renderSpiceScale(item.spice, { compactLabel: false })}
          <div style="font-size:12px; color:var(--addis-night-80); margin-top:4px;">${escapeHTML(spiceMeta.note)}</div>
        </div>
        <div class="price-tag">
          <span class="price-tag__currency">ETB</span>
          <span class="price-tag__amount" style="font-size:24px;">${formatETB(item.price)}</span>
        </div>
      </div>

      ${
        item.category !== 'drinks' && item.category !== 'extras'
          ? `
        <div style="margin-bottom:14px;">
          <label style="display:block; font-size:12px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:var(--gold-text); margin-bottom:6px;">
            Heat Preference
          </label>
          <select id="modal-spice-pref" style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--addis-night-20); background:#fff; font-size:14px;">
            <option value="">House Standard (Level ${item.spice})</option>
            <option value="Mild / Light Chili">Mild / Light Chili</option>
            <option value="Extra Mitmita on the side">Extra Mitmita on the side</option>
            ${item.id === 'ln-kitfo' ? '<option value="Leb-leb (Lightly Warmed)">Leb-leb (Lightly Warmed)</option><option value="Well-Done (Betam Yebesele)">Well-Done (Betam Yebesele)</option>' : ''}
          </select>
        </div>
        `
          : ''
      }

      <div style="margin-bottom:18px;">
        <label style="display:block; font-size:12px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:var(--gold-text); margin-bottom:6px;">
          Kitchen Note (Optional)
        </label>
        <input id="modal-dish-note" type="text" placeholder="e.g. No butter / fasting oil, extra injera…" style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--addis-night-20); background:#fff; font-size:14px;" />
      </div>

      <button type="button" id="btn-modal-add" class="hero__cta" style="width:100%; justify-content:center;" ${item.available ? '' : 'disabled'}>
        ${item.available ? `Add to Table Tray · ETB ${formatETB(item.price)}` : 'Currently Sold Out'}
      </button>

      ${
        item.category !== 'extras' && fallbackExtras.length
          ? `
        <div style="margin-top:22px; padding-top:18px; border-top:1px solid var(--addis-night-10);">
          <p class="eyebrow">PAIR WITH EXTRAS &amp; DRINKS</p>
          <div class="pairing-grid">
            ${fallbackExtras
              .map(
                (ex) => `
              <button type="button" class="pairing-chip" data-quick-pair="${ex.id}">
                <span>+ ${escapeHTML(ex.name)}</span>
                <span style="color:var(--gold-text);">ETB ${formatETB(ex.price)}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>
        `
          : ''
      }
    `;

    openBackdrop();
    els.dishModal.hidden = false;
    requestAnimationFrame(() => els.dishModal.classList.add('is-open'));
  }

  // ================= EVENT WIRING =================
  els.searchInput.addEventListener('input', (e) => {
    state.search = e.target.value;
    els.btnClearSearch.hidden = state.search.length === 0;
    renderMenu();
  });

  els.btnClearSearch.addEventListener('click', () => {
    state.search = '';
    els.searchInput.value = '';
    els.btnClearSearch.hidden = true;
    renderMenu();
  });

  els.spiceFilter.addEventListener('change', (e) => {
    state.spiceFilter = e.target.value;
    renderMenu();
    renderSpiceLegend();
  });

  els.filterFasting.addEventListener('click', () => {
    state.onlyFasting = !state.onlyFasting;
    els.filterFasting.classList.toggle('is-active', state.onlyFasting);
    els.filterFasting.setAttribute('aria-pressed', String(state.onlyFasting));
    renderMenu();
  });

  els.filterSignature.addEventListener('click', () => {
    state.onlySignature = !state.onlySignature;
    els.filterSignature.classList.toggle('is-active', state.onlySignature);
    els.filterSignature.setAttribute('aria-pressed', String(state.onlySignature));
    renderMenu();
  });

  els.viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.view;
      els.viewBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
      renderMenu();
    });
  });

  els.btnLangMode.addEventListener('click', () => {
    state.langMode = state.langMode === 'en-am' ? 'am-en' : 'en-am';
    els.btnLangMode.textContent = state.langMode === 'en-am' ? 'EN · አማ' : 'አማ · EN';
    renderMenu();
  });

  els.catTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.cat-tab');
    if (!tab) return;
    state.activeCategory = tab.dataset.cat;
    renderMenu();
  });

  if (els.btnEnterMenu) {
    els.btnEnterMenu.addEventListener('click', () => {
      showMenuPage({ category: 'all' });
    });
  }

  if (els.btnEnterSpice) {
    els.btnEnterSpice.addEventListener('click', () => {
      showMenuPage({ scrollTargetId: 'story' });
    });
  }

  if (els.btnBackHome) {
    els.btnBackHome.addEventListener('click', () => showHomePage());
  }

  if (els.btnGoHome) {
    els.btnGoHome.addEventListener('click', (e) => {
      e.preventDefault();
      showHomePage();
    });
  }

  if (els.navHomeLink) {
    els.navHomeLink.addEventListener('click', (e) => {
      e.preventDefault();
      showHomePage();
    });
  }

  if (els.navStoryLink) {
    els.navStoryLink.addEventListener('click', (e) => {
      e.preventDefault();
      showMenuPage({ scrollTargetId: 'story' });
    });
  }

  if (els.mealGrid) {
    els.mealGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-meal-select]');
      if (!card) return;
      const mealId = card.dataset.mealSelect;
      state.activeCategory = state.activeCategory === mealId ? 'all' : mealId;
      renderMenu();
      const controls = document.getElementById('menu-controls');
      if (controls) controls.scrollIntoView({ behavior: 'smooth' });
    });
  }

  if (els.btnShowAllMeals) {
    els.btnShowAllMeals.addEventListener('click', () => {
      state.activeCategory = 'all';
      renderMenu();
    });
  }

  document.querySelectorAll('[data-jump-cat]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const cat = link.dataset.jumpCat;
      if (cat === 'dinner') {
        showMenuPage({ category: 'dinner', scrollTargetId: 'section-dinner' });
      } else {
        showMenuPage({ category: 'all', scrollTargetId: `section-${cat}` });
      }
    });
  });

  els.btnTimeService.addEventListener('click', () => {
    const cat = els.btnTimeService.dataset.targetCat || 'lunch';
    showMenuPage({ category: cat });
  });

  window.addEventListener('hashchange', () => {
    const h = window.location.hash;
    if (h === '#menu') showMenuPage({ updateHash: false });
    else if (h === '#story') showMenuPage({ scrollTargetId: 'story', updateHash: false });
    else if (h === '#home' || h === '') showHomePage({ updateHash: false });
  });

  els.spiceLegend.addEventListener('click', (e) => {
    const row = e.target.closest('[data-legend-spice]');
    if (!row) return;
    const lvl = row.dataset.legendSpice;
    state.spiceFilter = state.spiceFilter === lvl ? 'all' : lvl;
    els.spiceFilter.value = state.spiceFilter;
    renderMenu();
    renderSpiceLegend();
    document.getElementById('menu-controls').scrollIntoView({ behavior: 'smooth' });
  });

  // Delegated Menu Root clicks (Add, Detail, Reset Filters)
  els.menuRoot.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-add-dish]');
    if (addBtn) {
      addToTray(addBtn.dataset.addDish);
      return;
    }

    const detailBtn = e.target.closest('[data-open-dish]');
    if (detailBtn) {
      openDishModal(detailBtn.dataset.openDish);
      return;
    }

    if (e.target.id === 'btn-reset-filters' || e.target.id === 'btn-reset-filters-empty') {
      state.activeCategory = 'all';
      state.search = '';
      state.spiceFilter = 'all';
      state.onlyFasting = false;
      state.onlySignature = false;
      els.searchInput.value = '';
      els.btnClearSearch.hidden = true;
      els.spiceFilter.value = 'all';
      els.filterFasting.classList.remove('is-active');
      els.filterSignature.classList.remove('is-active');
      renderMenu();
      renderSpiceLegend();
      return;
    }
  });

  // Dish Modal events
  els.dishModalContent.addEventListener('click', (e) => {
    if (e.target.id === 'btn-close-dish-modal') {
      closeAllOverlays();
      return;
    }
    if (e.target.id === 'btn-modal-add' && state.modalDishId) {
      const prefEl = document.getElementById('modal-spice-pref');
      const noteEl = document.getElementById('modal-dish-note');
      addToTray(state.modalDishId, {
        spicePref: prefEl ? prefEl.value : '',
        note: noteEl ? noteEl.value : ''
      });
      closeAllOverlays();
      return;
    }
    const pairBtn = e.target.closest('[data-quick-pair]');
    if (pairBtn) {
      addToTray(pairBtn.dataset.quickPair);
    }
  });

  // Tray Drawer events
  els.btnOpenTray.addEventListener('click', openTrayDrawer);
  els.btnMobileTray.addEventListener('click', openTrayDrawer);
  els.btnCloseTray.addEventListener('click', closeAllOverlays);

  els.trayBody.addEventListener('click', (e) => {
    const dec = e.target.closest('[data-tray-dec]');
    if (dec) return updateTrayQty(dec.dataset.trayDec, -1);
    const inc = e.target.closest('[data-tray-inc]');
    if (inc) return updateTrayQty(inc.dataset.trayInc, 1);
  });

  els.trayBody.addEventListener('input', (e) => {
    if (e.target.id === 'tray-table-input') {
      state.tableNumber = e.target.value;
    }
  });

  els.trayFooter.addEventListener('click', (e) => {
    if (e.target.id === 'btn-tray-browse') {
      closeAllOverlays();
      return;
    }
    if (e.target.id === 'btn-clear-tray') {
      state.tray = [];
      saveTray();
      renderTray();
      showToast('Table Tray cleared');
      return;
    }
    if (e.target.id === 'btn-copy-order') {
      const subtotal = state.tray.reduce((acc, t) => acc + t.price * t.qty, 0);
      const lines = [
        'KEMUN ADDIS — TABLE ORDER',
        state.tableNumber ? `Table/Guest: ${state.tableNumber}` : null,
        '--------------------------------',
        ...state.tray.map(
          (t) =>
            `${t.qty}x ${t.name} (${t.amharic || ''}) — ETB ${formatETB(t.price * t.qty)}${
              t.spicePref ? ` [${t.spicePref}]` : ''
            }${t.note ? ` (Note: ${t.note})` : ''}`
        ),
        '--------------------------------',
        `Subtotal: ETB ${formatETB(subtotal)}`
      ].filter(Boolean);

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lines.join('\n')).then(
          () => showToast('Order summary copied to clipboard!'),
          () => showToast('Ready to show waiter!')
        );
      } else {
        showToast('Order ready to show waiter!');
      }
    }
  });

  els.trayFooter.addEventListener('change', (e) => {
    if (e.target.id === 'chk-estimate-tax') {
      state.includeEstimateExtras = e.target.checked;
      renderTray();
    }
  });

  els.btnPrintMenu.addEventListener('click', () => window.print());
  if (els.btnReplayWelcome) {
    els.btnReplayWelcome.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      runWelcomeSplash();
    });
  }
  if (els.welcomeSplash) {
    els.welcomeSplash.addEventListener('click', dismissWelcomeSplash);
  }
  document.addEventListener('click', (e) => {
    const heroDish = e.target.closest('.hero__photo-frame [data-open-dish]');
    if (heroDish) {
      openDishModal(heroDish.dataset.openDish);
    }
  });
  els.backdrop.addEventListener('click', closeAllOverlays);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      dismissWelcomeSplash();
      closeAllOverlays();
    }
  });

  // Initial Render
  fetchLiveMenu();
  recordVisit();
  runWelcomeSplash();
  updateServiceWindow();
  renderMenu();
  renderSpiceLegend();
  renderTray();
  if (window.location.hash === '#menu') {
    showMenuPage({ updateHash: false });
  } else if (window.location.hash === '#story') {
    showMenuPage({ scrollTargetId: 'story', updateHash: false });
  } else {
    showHomePage({ updateHash: false });
  }
})();
