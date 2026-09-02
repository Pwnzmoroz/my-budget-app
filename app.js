// ====== ЗАПОЛНИ ЭТИ ДВЕ СТРОКИ ДАННЫМИ ИЗ СВОЕГО ПРОЕКТА SUPABASE ======
const SUPABASE_URL = "";
const SUPABASE_ANON_KEY = "";
// ========================================================================

(function(){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY){
    document.getElementById('configWarning').style.display = 'block';
    return;
  }

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const MONTH_NAMES = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
  const DEFAULT_CATS = {
    income: ['Зарплата','Фриланс','Подарки','Дивиденды/инвестиции','Возврат/кэшбэк','Другое'],
    expense: ['Еда','Транспорт','Жильё','Развлечения','Здоровье','Одежда','Связь и интернет','Кредиты и подписки','Образование','Путешествия','Питомцы','Другое']
  };
  const DEFAULT_TICKERS = ['SBER','GAZP','LKOH','YDEX','GMKN'];
  const DONUT_PALETTE = ['#c9805e','#a9a26b','#8bb07a','#7fa8bb','#d9ac52','#b0789e','#7a9a5e','#9e7ab0','#5e9a9a','#a67a5e','#7a8fb0','#b0a67a'];

  let current = new Date();
  current.setDate(1);
  let currency = '₽';
  let categories = JSON.parse(JSON.stringify(DEFAULT_CATS));
  let tickers = [...DEFAULT_TICKERS];
  let entries = [];
  let openingBalance = {cash:0, card:0}; // остаток, перенесённый из всех месяцев ДО текущего
  let openingBalanceLoadedFor = null; // за какой месяц сейчас посчитан openingBalance (кэш)
  let user = null;
  let realtimeChannel = null;
  let authMode = 'signin';
  let dashboardType = 'expense';
  let dayFilter = null; // 'YYYY-MM-DD' или null
  let entrySortDesc = true; // true = сначала новые
  let marketsTimer = null;
  let topLoaded = false;
  let topLiquidData = [];
  let creditCards = [];
  let creditCharges = [];
  let ccLoaded = false;
  let editingCardId = null;
  let trendEntries = [];
  let trendLoadedMonth = null; // за какой месяц сейчас загружен trendEntries
  let trendEntriesAll = []; // вся история трат — только для гранулярности "по месяцам"
  let trendAllLoaded = false;
  let trendGranularity = 'month';
  const DEFAULT_BUDGET_CATS = ['Ипотека','Кредит','Рассрочки','Коммунальные услуги','Еда','Машина',
    'Маркетплейсы (Ozon, Wildberries)','Развлечения','Медицина','Одежда','Собака','Подписки',
    'Инвестиции','Дни рождения','Новый год','Отпуск'];
  let budgetCategories = [...DEFAULT_BUDGET_CATS];
  let budgetPlans = {}; // { категория: сумма } для текущего месяца
  let budgetPlansMonthLoaded = null; // какой месяц сейчас загружен
  let budgetSort = 'name'; // 'name' | 'amount'

  const $ = (sel) => document.querySelector(sel);
  const monthStr = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;

  function fmt(n){
    return Number(n).toLocaleString('ru-RU', {maximumFractionDigits:2}) + ' ' + currency;
  }
  function escapeHtml(s){
    if(s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Показывает спиннер и блокирует кнопку на время выполнения асинхронного действия
  async function withBusy(el, fn){
    if(!el){ return await fn(); }
    const prevDisabled = el.disabled;
    el.classList.add('btn-busy');
    el.disabled = true;
    try{
      return await fn();
    } finally {
      el.classList.remove('btn-busy');
      el.disabled = prevDisabled;
    }
  }

  // ---------- AUTH ----------
  $('#authSwitch').addEventListener('click', ()=>{
    authMode = authMode === 'signin' ? 'signup' : 'signin';
    $('#authTitle').textContent = authMode === 'signin' ? 'Вход' : 'Регистрация';
    $('#authSubmit').textContent = authMode === 'signin' ? 'Войти' : 'Создать аккаунт';
    $('#authSwitch').textContent = authMode === 'signin' ? 'Зарегистрироваться' : 'Войти';
    $('.switch').firstChild.textContent = authMode === 'signin' ? 'Нет аккаунта? ' : 'Уже есть аккаунт? ';
    $('#authMsg').textContent = '';
  });

  $('#authSubmit').addEventListener('click', async (ev)=>{
    const email = $('#authEmail').value.trim();
    const password = $('#authPassword').value;
    const msg = $('#authMsg');
    msg.className = 'auth-msg';
    msg.textContent = '';
    if(!email || !password){ msg.textContent = 'заполните оба поля'; msg.classList.add('err'); return; }
    await withBusy(ev.currentTarget, async ()=>{
      try{
        if(authMode === 'signin'){
          const {error} = await sb.auth.signInWithPassword({email, password});
          if(error) throw error;
        }else{
          const {error} = await sb.auth.signUp({email, password});
          if(error) throw error;
          msg.textContent = 'аккаунт создан, проверьте почту если нужно подтверждение';
          msg.classList.add('ok');
          return;
        }
      }catch(e){
        msg.textContent = e.message || 'ошибка входа';
        msg.classList.add('err');
      }
    });
  });

  $('#signOutBtn').addEventListener('click', async (ev)=>{
    await withBusy(ev.currentTarget, async ()=>{
      if(marketsTimer){ clearInterval(marketsTimer); marketsTimer = null; }
      if(clockTimer){ clearInterval(clockTimer); clockTimer = null; }
      if(realtimeChannel){ sb.removeChannel(realtimeChannel); realtimeChannel = null; }
      await sb.auth.signOut();
    });
  });

  sb.auth.onAuthStateChange((event, session)=>{
    user = session ? session.user : null;
    if(user){
      $('#authScreen').style.display = 'none';
      $('#appScreen').style.display = 'block';
      boot();
    }else{
      $('#appScreen').style.display = 'none';
      $('#authScreen').style.display = 'block';
    }
  });

  // ---------- DATA ----------
  let lastSettingsError = null;

  async function loadSettings(){
    const {data, error} = await sb.from('budget_settings').select('*').eq('user_id', user.id).maybeSingle();
    if(error){
      lastSettingsError = error;
      console.error('Не удалось загрузить настройки:', error);
      currency = '₽';
      categories = JSON.parse(JSON.stringify(DEFAULT_CATS));
      tickers = [...DEFAULT_TICKERS];
      budgetCategories = [...DEFAULT_BUDGET_CATS];
    }else if(data){
      currency = data.currency || '₽';
      categories = data.categories || DEFAULT_CATS;
      tickers = (data.tickers && data.tickers.length) ? data.tickers : [...DEFAULT_TICKERS];
      budgetCategories = (data.budget_categories && data.budget_categories.length) ? data.budget_categories : [...DEFAULT_BUDGET_CATS];
      // автозамена устаревшего тикера Яндекса (YNDX -> YDEX после смены компании в 2024)
      let migrated = false;
      tickers = tickers.map(t => { if(t==='YNDX'){ migrated = true; return 'YDEX'; } return t; });
      if(migrated){
        tickers = [...new Set(tickers)];
        await saveSettings();
      }
    }else{
      currency = '₽';
      categories = JSON.parse(JSON.stringify(DEFAULT_CATS));
      tickers = [...DEFAULT_TICKERS];
      budgetCategories = [...DEFAULT_BUDGET_CATS];
      const {error: insErr} = await sb.from('budget_settings').upsert({user_id:user.id, currency, categories, tickers, budget_categories:budgetCategories});
      if(insErr){ lastSettingsError = insErr; console.error('Не удалось создать настройки:', insErr); }
    }
    $('#currencyInput').value = currency;
  }

  async function saveSettings(){
    const {error} = await sb.from('budget_settings').upsert({user_id:user.id, currency, categories, tickers, budget_categories:budgetCategories});
    if(error){
      lastSettingsError = error;
      console.error('Не удалось сохранить настройки:', error);
      alert('Не удалось сохранить настройки (список акций/категории/валюта): ' + error.message + '\nПопробуйте обновить страницу и повторить.');
    }
    return !error;
  }

  async function loadMonth(){
    const {data, error} = await sb.from('budget_entries')
      .select('*').eq('user_id', user.id).eq('month', monthStr(current))
      .order('created_at', {ascending:true});
    entries = error ? [] : data;
  }

  // считает остаток наличных/карты, накопленный за ВСЕ месяцы ДО текущего —
  // чтобы баланс не обнулялся с началом нового месяца, а переносился как в жизни.
  // Кэшируется по месяцу: пересчёт идёт только при реальной смене месяца (навигация/импорт/старт),
  // а НЕ на каждое добавление/редактирование операции внутри текущего месяца — иначе
  // при большой истории каждое сохранение операции тормозит на полном пересканировании базы.
  async function ensureOpeningBalance(force){
    const monthKey = monthStr(current);
    if(!force && openingBalanceLoadedFor === monthKey) return;
    const {data, error} = await sb.from('budget_entries')
      .select('type,category,amount,payment_method,transfer_to_method,month')
      .eq('user_id', user.id).lt('month', monthKey);
    const bal = {cash:0, card:0};
    if(!error && data){
      data.forEach(e=>{
        ['cash','card'].forEach(method=>{
          if(e.category === 'Перевод'){
            if(e.transfer_to_method){
              if(e.payment_method === method) bal[method] -= Number(e.amount);
              if(e.transfer_to_method === method) bal[method] += Number(e.amount);
            }else if(e.payment_method === method){
              bal[method] += (e.type==='income' ? Number(e.amount) : -Number(e.amount));
            }
          }else if(e.payment_method === method){
            bal[method] += (e.type==='income' ? Number(e.amount) : -Number(e.amount));
          }
        });
      });
    }
    openingBalance = bal;
    openingBalanceLoadedFor = monthKey;
    renderStamp();
  }

  function subscribeRealtime(){
    if(realtimeChannel) sb.removeChannel(realtimeChannel);
    realtimeChannel = sb.channel('budget-entries-'+user.id)
      .on('postgres_changes', {event:'*', schema:'public', table:'budget_entries', filter:`user_id=eq.${user.id}`},
        async ()=>{ await loadMonth(); renderAll(); })
      .subscribe();
  }

  // ---------- RENDER: entries ----------
  function renderMonthLabel(){
    $('#monthLabel').textContent = `${MONTH_NAMES[current.getMonth()]} ${current.getFullYear()}`;
  }
  function populateCategorySelects(){
    ['income','expense'].forEach(type=>{
      const sel = $(`#cat-${type}`);
      const prev = sel.value;
      sel.innerHTML = '';
      categories[type].forEach(c=>{
        const opt = document.createElement('option');
        opt.value = c; opt.textContent = c;
        sel.appendChild(opt);
      });
      if(categories[type].includes(prev)) sel.value = prev;
    });
  }
  function renderCatList(type){
    const wrap = $(`#catlist-${type}`);
    wrap.innerHTML = categories[type].map((c,i)=>`
      <div class="cat-manage-row">
        <button class="cat-move-btn" data-action="up" data-type="${type}" data-idx="${i}" ${i===0?'disabled':''}>▲</button>
        <button class="cat-move-btn" data-action="down" data-type="${type}" data-idx="${i}" ${i===categories[type].length-1?'disabled':''}>▼</button>
        <span class="cat-manage-name">${escapeHtml(c)}</span>
        <button class="cat-del-btn" data-action="del" data-type="${type}" data-idx="${i}" title="удалить">×</button>
      </div>
    `).join('');
  }
  let editingId = null;

  function renderList(type){
    const wrap = $(`#list-${type}`);
    let items = entries.filter(e=>e.type===type && (type==='expense' || e.category!=='Перевод'));
    if(dayFilter){
      items = items.filter(e => (e.created_at||'').slice(0,10) === dayFilter);
    }
    items = items.slice().sort((a,b)=>{
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return entrySortDesc ? tb-ta : ta-tb;
    });
    if(items.length===0){
      wrap.innerHTML = `<div class="empty">${dayFilter ? 'за этот день записей нет' : 'пока пусто — добавьте первую запись'}</div>`;
      updateDayFilterTotal();
      return;
    }
    wrap.innerHTML = items.map(e=>{
      if(e.id === editingId) return renderEditRow(e, type);
      return `
      <div class="entry-row">
        <div class="entry-main">
          <span class="entry-cat">${escapeHtml(e.category)}</span>
          <div class="entry-meta">
            <span class="chip ${e.payment_method==='cash'?'cash':'card'}">${e.payment_method==='cash'?'💵 наличные':'💳 карта'}</span>
            ${e.transfer_to_method ? `<span class="chip">→ ${e.transfer_to_method==='cash'?'💵 наличные':'💳 карта'}</span>` : ''}
            ${e.person ? `<span class="chip">👤 ${escapeHtml(e.person)}</span>` : ''}
            ${e.note ? `<span class="entry-note">${escapeHtml(e.note)}</span>` : ''}
          </div>
        </div>
        <span class="entry-amt ${type}">${type==='income'?'+':'−'}${fmt(e.amount)}</span>
        <button class="entry-edit" data-id="${e.id}" title="редактировать">✎</button>
        <button class="entry-del" data-id="${e.id}" title="удалить">×</button>
      </div>
    `;
    }).join('');
    updateDayFilterTotal();
  }

  function updateDayFilterTotal(){
    const totalEl = $('#dayFilterTotal');
    if(!dayFilter){ totalEl.textContent = ''; return; }
    const activeType = document.querySelector('.tab.active')?.dataset.type;
    if(activeType!=='income' && activeType!=='expense'){ totalEl.textContent = ''; return; }
    const dayItems = entries.filter(e=>e.type===activeType && (activeType==='expense' || e.category!=='Перевод') && (e.created_at||'').slice(0,10)===dayFilter);
    const total = dayItems.reduce((s,e)=>s+Number(e.amount),0);
    totalEl.textContent = `за день: ${fmt(total)}`;
  }

  function renderEditRow(e, type){
    const catOptions = categories[type].map(c=>`<option value="${escapeHtml(c)}" ${c===e.category?'selected':''}>${escapeHtml(c)}</option>`).join('');
    return `
      <div class="entry-row entry-row-editing" data-editing-id="${e.id}">
        <div class="edit-form">
          <select class="edit-category">${catOptions}</select>
          <select class="edit-payment">
            <option value="card" ${e.payment_method!=='cash'?'selected':''}>💳 Карта</option>
            <option value="cash" ${e.payment_method==='cash'?'selected':''}>💵 Наличные</option>
          </select>
          <input class="edit-amount" type="number" step="0.01" min="0" value="${e.amount}">
          <input class="edit-person" type="text" placeholder="кто" value="${e.person ? escapeHtml(e.person) : ''}">
          <input class="edit-note" type="text" placeholder="заметка" value="${e.note ? escapeHtml(e.note) : ''}">
          <div class="edit-actions">
            <button class="edit-save" data-id="${e.id}" data-type="${type}">сохранить</button>
            <button class="edit-cancel" data-id="${e.id}">отмена</button>
          </div>
        </div>
      </div>
    `;
  }
  function renderStamp(){
    const income = entries.filter(e=>e.type==='income' && e.category!=='Перевод').reduce((s,e)=>s+Number(e.amount),0);
    const expense = entries.filter(e=>e.type==='expense' && e.category!=='Перевод').reduce((s,e)=>s+Number(e.amount),0);
    const openingTotal = openingBalance.cash + openingBalance.card;
    const balance = openingTotal + income - expense;
    const el = $('#stampAmt');
    el.classList.toggle('pos', balance>=0);
    el.classList.toggle('neg', balance<0);
    el.textContent = (balance>=0?'+':'−') + fmt(Math.abs(balance)).replace(currency,'').trim();

    ['cash','card'].forEach(method=>{
      let bal = openingBalance[method] || 0;
      entries.forEach(e=>{
        if(e.category === 'Перевод'){
          if(e.transfer_to_method){
            // новая модель: одна запись-расход с указанием, куда пришли деньги
            if(e.payment_method === method) bal -= Number(e.amount);
            if(e.transfer_to_method === method) bal += Number(e.amount);
          }else{
            // старая модель (записи до этого обновления): отдельная запись на каждый счёт
            if(e.payment_method === method) bal += (e.type==='income' ? Number(e.amount) : -Number(e.amount));
          }
        }else if(e.payment_method === method){
          bal += (e.type==='income' ? Number(e.amount) : -Number(e.amount));
        }
      });
      const target = $(method==='cash' ? '#cashBalanceAmt' : '#cardBalanceAmt');
      target.classList.toggle('pos', bal>=0);
      target.classList.toggle('neg', bal<0);
      target.textContent = (bal>=0?'+':'−') + fmt(Math.abs(bal)).replace(currency,'').trim();
    });
  }
  function renderAll(){
    renderMonthLabel(); renderList('income'); renderList('expense'); renderStamp();
    if($('#panel-dashboard').classList.contains('active')) renderDashboard();
  }
  function switchTab(type){
    document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active', t.dataset.type===type));
    document.querySelectorAll('.panel').forEach(p=>p.classList.remove('active'));
    const nextPanel = $(`#panel-${type}`);
    nextPanel.classList.add('active');
    nextPanel.classList.remove('panel-anim');
    requestAnimationFrame(()=> nextPanel.classList.add('panel-anim'));
    $('#dayFilterBar').style.display = (type==='income' || type==='expense') ? 'flex' : 'none';
    updateDayFilterTotal();
    if(type === 'dashboard'){ renderDashboard(); }
    if(type === 'markets'){ fetchMarkets(); if(!topLoaded) fetchTopLiquid(); }
    if(type === 'creditcards'){
      if(!ccLoaded){
        ccLoaded = true;
        $('#ccList').innerHTML = `<div class="empty">загружаем карты…</div>`;
        Promise.all([loadCreditCards(), loadCreditCharges()]).then(renderCreditCards);
      }else{
        renderCreditCards();
      }
    }
    if(type === 'trends'){
      ensureTrendsLoaded();
    }
    if(type === 'budget'){
      if(budgetPlansMonthLoaded !== monthStr(current)){
        $('#budgetList').innerHTML = `<div class="empty">загружаем план…</div>`;
      }
      ensureBudgetLoaded();
    }
  }

  $('#dayFilterInput').addEventListener('change', (ev)=>{
    dayFilter = ev.target.value || null;
    $('#dayFilterClear').style.display = dayFilter ? 'inline-block' : 'none';
    $('#dayFilterPlaceholder').style.display = dayFilter ? 'none' : 'block';
    renderList('income'); renderList('expense');
  });
  $('#dayFilterClear').addEventListener('click', ()=>{
    dayFilter = null;
    $('#dayFilterInput').value = '';
    $('#dayFilterPlaceholder').style.display = 'block';
    $('#dayFilterClear').style.display = 'none';
    renderList('income'); renderList('expense');
  });

  $('#sortToggle').addEventListener('click', (ev)=>{
    entrySortDesc = !entrySortDesc;
    ev.currentTarget.textContent = entrySortDesc ? '▼ сначала новые' : '▲ сначала старые';
    renderList('income'); renderList('expense');
  });

  // ---------- RENDER: dashboard ----------
  function buildDonut(type){
    const totals = {};
    entries.filter(e=>e.type===type && (type==='expense' || e.category!=='Перевод')).forEach(e=>{
      totals[e.category] = (totals[e.category]||0) + Number(e.amount);
    });
    const rows = Object.entries(totals).map(([cat,amt])=>({cat,amt})).sort((a,b)=>b.amt-a.amt);
    const total = rows.reduce((s,r)=>s+r.amt,0);
    return {rows, total};
  }

  function renderDashboard(){
    const {rows, total} = buildDonut(dashboardType);
    const donut = $('#donut');
    const legend = $('#donutLegend');
    $('#donutSub').textContent = dashboardType==='expense' ? 'расходов' : 'доходов';
    if(total===0 || rows.length===0){
      donut.style.background = 'conic-gradient(var(--surface-2) 0 100%)';
      $('#donutTotal').textContent = '0';
      legend.innerHTML = `<div class="empty">нет данных за месяц</div>`;
    }else{
      let cumulative = 0;
      const stops = [];
      const legendRows = [];
      rows.forEach((r,i)=>{
        const pct = r.amt/total*100;
        const color = DONUT_PALETTE[i % DONUT_PALETTE.length];
        stops.push(`${color} ${cumulative}% ${cumulative+pct}%`);
        cumulative += pct;
        legendRows.push(`
          <div class="donut-legend-row">
            <span class="donut-dot" style="background:${color}"></span>
            <span class="donut-legend-cat">${escapeHtml(r.cat)}</span>
            <span class="donut-legend-pct">${pct.toFixed(0)}%</span>
            <span class="donut-legend-amt">${fmt(r.amt)}</span>
          </div>
        `);
      });
      donut.style.background = `conic-gradient(${stops.join(', ')})`;
      $('#donutTotal').textContent = fmt(total);
      legend.innerHTML = legendRows.join('');
    }

    // наличные vs карта (для текущего типа: расход или доход)
    const relevant = entries.filter(e=>e.type===dashboardType && (dashboardType==='expense' || e.category!=='Перевод'));
    const cashTotal = relevant.filter(e=>e.payment_method==='cash').reduce((s,e)=>s+Number(e.amount),0);
    const cardTotal = relevant.filter(e=>e.payment_method!=='cash').reduce((s,e)=>s+Number(e.amount),0);
    const splitTotal = cashTotal + cardTotal;
    const cashPct = splitTotal ? (cashTotal/splitTotal*100) : 0;
    const cardPct = splitTotal ? (cardTotal/splitTotal*100) : 0;
    $('#paymentSplit').innerHTML = `
      <div class="split-card">
        <div class="lbl">💵 наличные</div>
        <div class="val">${fmt(cashTotal)}</div>
        <div class="split-bar"><div class="split-bar-fill cash" style="width:${cashPct.toFixed(0)}%"></div></div>
      </div>
      <div class="split-card">
        <div class="lbl">💳 карта</div>
        <div class="val">${fmt(cardTotal)}</div>
        <div class="split-bar"><div class="split-bar-fill card" style="width:${cardPct.toFixed(0)}%"></div></div>
      </div>
    `;

    // по людям
    const peopleTotals = {};
    relevant.forEach(e=>{
      if(!e.person) return;
      peopleTotals[e.person] = (peopleTotals[e.person]||0) + Number(e.amount);
    });
    const peopleRows = Object.entries(peopleTotals).map(([p,amt])=>({p,amt})).sort((a,b)=>b.amt-a.amt);
    const peopleTitle = $('#peopleTitle');
    const peopleWrap = $('#peopleBreakdown');
    if(peopleRows.length===0){
      peopleTitle.style.display = 'none';
      peopleWrap.innerHTML = '';
    }else{
      peopleTitle.style.display = 'block';
      const maxP = Math.max(...peopleRows.map(r=>r.amt));
      peopleWrap.innerHTML = peopleRows.map(r=>`
        <div class="person-row">
          <span class="person-name">${escapeHtml(r.p)}</span>
          <span class="person-track"><span class="person-fill" style="width:${(r.amt/maxP*100).toFixed(0)}%"></span></span>
          <span class="person-amt">${fmt(r.amt)}</span>
        </div>
      `).join('');
    }
  }

  document.querySelectorAll('.donut-toggle-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      dashboardType = btn.dataset.dtype;
      document.querySelectorAll('.donut-toggle-btn').forEach(b=>b.classList.toggle('active', b===btn));
      renderDashboard();
    });
  });

  // ---------- MARKETS ----------
  async function fetchMarkets(){
    const status = $('#marketsStatus');
    status.textContent = 'обновляем…';
    try{
      const fxRes = await fetch('https://www.cbr-xml-daily.ru/daily_json.js');
      const fxData = await fxRes.json();
      const usd = fxData.Valute.USD;
      $('#fxPrice').textContent = usd.Value.toFixed(2) + ' ₽';
      const fxDelta = usd.Value - usd.Previous;
      const fxChangeEl = $('#fxChange');
      fxChangeEl.textContent = (fxDelta>=0?'▲':'▼') + Math.abs(fxDelta).toFixed(2);
      fxChangeEl.className = 'markets-change ' + (fxDelta>=0?'up':'down');

      const kzt = fxData.Valute.KZT;
      if(kzt){
        const kztRate = kzt.Value / kzt.Nominal;
        const kztPrevRate = kzt.Previous / kzt.Nominal;
        $('#fxPriceKzt').textContent = kztRate.toFixed(2) + ' ₽';
        const kztDelta = kztRate - kztPrevRate;
        const kztChangeEl = $('#fxChangeKzt');
        kztChangeEl.textContent = (kztDelta>=0?'▲':'▼') + Math.abs(kztDelta).toFixed(2);
        kztChangeEl.className = 'markets-change ' + (kztDelta>=0?'up':'down');
      }
    }catch(e){
      $('#fxPrice').textContent = 'нет данных';
      $('#fxChange').textContent = '';
      $('#fxPriceKzt').textContent = 'нет данных';
      $('#fxChangeKzt').textContent = '';
    }

    const wrap = $('#tickerRows');
    if(tickers.length===0){
      wrap.innerHTML = `<div class="empty">список пуст — добавьте тикер ниже или из топа акций</div>`;
    }else{
      wrap.innerHTML = tickers.map(t=>`
        <div class="ticker-row" id="ticker-${escapeHtml(t)}">
          <div class="ticker-row-top">
            <div>
              <div class="ticker-code">${escapeHtml(t)}</div>
              <div class="ticker-fullname">…</div>
            </div>
          </div>
          <div class="ticker-row-bottom">
            <span class="ticker-price">…</span>
            <span class="ticker-change"></span>
            <button class="ticker-del" data-ticker="${escapeHtml(t)}" title="убрать из списка">×</button>
          </div>
        </div>
      `).join('');
      await Promise.all(tickers.map(async (t)=>{
        try{
          const res = await fetch(`https://iss.moex.com/iss/engines/stock/markets/shares/securities/${encodeURIComponent(t)}.json?iss.meta=off&securities.columns=SECID,SHORTNAME,SECNAME&marketdata.columns=SECID,BOARDID,LAST,LASTTOPREVPRICE`);
          const json = await res.json();
          const el = document.getElementById(`ticker-${t}`);
          if(!el) return;

          const secName = (json.securities && json.securities.data[0])
            ? (json.securities.data[0][json.securities.columns.indexOf('SECNAME')] || json.securities.data[0][json.securities.columns.indexOf('SHORTNAME')])
            : '';
          el.querySelector('.ticker-fullname').textContent = secName || 'название не найдено';

          const cols = json.marketdata.columns;
          const boardIdx = cols.indexOf('BOARDID');
          const lastIdx = cols.indexOf('LAST');
          const changeIdx = cols.indexOf('LASTTOPREVPRICE');
          const row = json.marketdata.data.find(r => r[boardIdx] === 'TQBR') || json.marketdata.data[0];
          if(!row || row[lastIdx]==null){
            el.querySelector('.ticker-price').textContent = 'нет данных';
            return;
          }
          el.querySelector('.ticker-price').textContent = Number(row[lastIdx]).toFixed(2) + ' ₽';
          const chg = row[changeIdx];
          const chgEl = el.querySelector('.ticker-change');
          if(chg!=null){
            chgEl.textContent = (chg>=0?'▲':'▼') + Math.abs(chg).toFixed(2) + '%';
            chgEl.className = 'ticker-change ' + (chg>=0?'up':'down');
          }
        }catch(e){
          const el = document.getElementById(`ticker-${t}`);
          if(el){
            el.querySelector('.ticker-price').textContent = 'ошибка';
            el.querySelector('.ticker-fullname').textContent = 'не удалось загрузить';
          }
        }
      }));
    }
    const now = new Date();
    status.textContent = 'обновлено ' + now.getHours().toString().padStart(2,'0')+':'+now.getMinutes().toString().padStart(2,'0');
  }

  $('#marketsRefresh').addEventListener('click', (ev)=> withBusy(ev.currentTarget, fetchMarkets));

  $('#addTickerBtn').addEventListener('click', async (ev)=>{
    const raw = $('#addTickerInput').value.trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
    if(!raw) return;
    await withBusy(ev.currentTarget, async ()=>{
      if(!tickers.includes(raw)){
        tickers.push(raw);
        const ok = await saveSettings();
        $('#addTickerInput').value = '';
        if(ok) await fetchMarkets();
      }else{
        $('#addTickerInput').value = '';
      }
    });
  });

  document.body.addEventListener('click', async (ev)=>{
    if(ev.target.classList.contains('ticker-del')){
      const t = ev.target.dataset.ticker;
      await withBusy(ev.target, async ()=>{
        tickers = tickers.filter(x=>x!==t);
        await saveSettings();
        await fetchMarkets();
      });
    }
  });

  // ---------- TOP LIQUID MOEX SHARES ----------
  async function fetchTopLiquid(){
    const status = $('#topStatus');
    status.textContent = 'загружаем список…';
    try{
      const url = 'https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json'
        + '?iss.meta=off&securities.columns=SECID,SHORTNAME,SECNAME&marketdata.columns=SECID,LAST,LASTTOPREVPRICE,VALTODAY';
      const res = await fetch(url);
      const json = await res.json();
      const secCols = json.securities.columns;
      const secIdIdx = secCols.indexOf('SECID');
      const shortIdx = secCols.indexOf('SHORTNAME');
      const fullIdx = secCols.indexOf('SECNAME');
      const names = {};
      json.securities.data.forEach(r=>{ names[r[secIdIdx]] = r[fullIdx] || r[shortIdx]; });

      const mdCols = json.marketdata.columns;
      const mdSecIdx = mdCols.indexOf('SECID');
      const lastIdx = mdCols.indexOf('LAST');
      const changeIdx = mdCols.indexOf('LASTTOPREVPRICE');
      const volIdx = mdCols.indexOf('VALTODAY');

      let rows = json.marketdata.data.map(r=>({
        secid: r[mdSecIdx],
        name: names[r[mdSecIdx]] || '',
        last: r[lastIdx],
        change: changeIdx>=0 ? r[changeIdx] : null,
        vol: volIdx>=0 ? r[volIdx] : null
      })).filter(r => r.last != null);

      if(volIdx>=0){
        rows.sort((a,b)=>(b.vol||0)-(a.vol||0));
      }else{
        rows.sort((a,b)=>a.secid.localeCompare(b.secid));
      }
      topLiquidData = rows.slice(0,100);
      topLoaded = true;
      status.textContent = `загружено ${topLiquidData.length} бумаг`;
      renderTopList();
    }catch(e){
      status.textContent = 'не удалось загрузить список, попробуйте обновить';
    }
  }

  function renderTopList(){
    const q = $('#topSearch').value.trim().toUpperCase();
    const wrap = $('#topList');
    const filtered = q
      ? topLiquidData.filter(r => r.secid.toUpperCase().includes(q) || r.name.toUpperCase().includes(q))
      : topLiquidData;
    if(filtered.length===0){
      wrap.innerHTML = `<div class="empty">ничего не найдено</div>`;
      return;
    }
    wrap.innerHTML = filtered.map((r,i)=>{
      const already = tickers.includes(r.secid);
      return `
      <div class="top-row">
        <div class="top-row-top">
          <span class="top-rank">${i+1}</span>
          <div>
            <span class="top-ticker">${escapeHtml(r.secid)}</span>
            <div class="top-shortname">${escapeHtml(r.name)}</div>
          </div>
        </div>
        <div class="top-row-bottom">
          <span class="top-price">${Number(r.last).toFixed(2)} ₽</span>
          <span class="top-change ${r.change>=0?'up':'down'}">${r.change!=null ? (r.change>=0?'▲':'▼')+Math.abs(r.change).toFixed(1)+'%' : ''}</span>
          <button class="top-add" data-secid="${escapeHtml(r.secid)}" ${already?'disabled':''} title="${already?'уже в списке':'добавить в отслеживаемые'}">${already?'✓':'+'}</button>
        </div>
      </div>
    `;
    }).join('');
  }

  $('#topSearch').addEventListener('input', renderTopList);
  $('#topRefresh').addEventListener('click', (ev)=> withBusy(ev.currentTarget, fetchTopLiquid));

  document.body.addEventListener('click', async (ev)=>{
    const btn = ev.target.closest('.top-add');
    if(!btn || btn.disabled) return;
    const secid = btn.dataset.secid;
    if(!tickers.includes(secid)){
      await withBusy(btn, async ()=>{
        tickers.push(secid);
        await saveSettings();
        renderTopList();
        await fetchMarkets();
      });
    }
  });

  // ---------- BUDGET PLANNING (план по категориям на месяц) ----------
  async function loadBudgetPlans(){
    const monthKey = monthStr(current);
    const {data, error} = await sb.from('budget_plans').select('*').eq('user_id', user.id).eq('month', monthKey);
    budgetPlans = {};
    if(!error && data){
      data.forEach(row=>{ budgetPlans[row.category] = Number(row.planned_amount); });
    }
    budgetPlansMonthLoaded = monthKey;
  }

  function factSpentFor(category){
    return entries.filter(e=>e.type==='expense' && e.category===category)
      .reduce((s,e)=>s+Number(e.amount),0);
  }

  function renderBudget(){
    $('#budgetMonthLbl').textContent = `Бюджет на ${MONTH_NAMES[current.getMonth()]} ${current.getFullYear()}`;

    let rows = budgetCategories.map(cat=>({
      cat,
      planned: budgetPlans[cat] || 0,
      fact: factSpentFor(cat)
    }));
    if(budgetSort === 'name'){
      rows.sort((a,b)=>a.cat.localeCompare(b.cat, 'ru'));
    }else{
      rows.sort((a,b)=>b.planned-a.planned);
    }

    const totalPlanned = rows.reduce((s,r)=>s+r.planned,0);
    const totalFact = rows.reduce((s,r)=>s+r.fact,0);
    $('#budgetSummary').innerHTML = `
      <div>запланировано<b>${fmt(totalPlanned)}</b></div>
      <div>потрачено по этим категориям<b>${fmt(totalFact)}</b></div>
    `;

    $('#budgetList').innerHTML = rows.map(r=>{
      const pct = r.planned>0 ? Math.min(100, (r.fact/r.planned)*100) : 0;
      const over = r.planned>0 && r.fact>r.planned;
      return `
        <div class="budget-row">
          <div class="budget-row-main">
            <div class="budget-row-name">${escapeHtml(r.cat)}</div>
            <div class="budget-row-fact ${over?'over':''}">
              потрачено: ${fmt(r.fact)}${r.planned>0 ? ` из ${fmt(r.planned)}` : ''}
            </div>
            ${r.planned>0 ? `<div class="budget-progress"><div class="budget-progress-fill ${over?'over':''}" style="width:${pct.toFixed(0)}%"></div></div>` : ''}
          </div>
          <input class="budget-row-input" type="number" step="0.01" min="0" placeholder="сумма"
            value="${r.planned>0 ? r.planned : ''}" data-cat="${escapeHtml(r.cat)}">
          <button class="budget-row-del" data-cat="${escapeHtml(r.cat)}" title="удалить категорию">×</button>
        </div>
      `;
    }).join('');
  }

  async function ensureBudgetLoaded(){
    if(budgetPlansMonthLoaded !== monthStr(current)){
      await loadBudgetPlans();
    }
    renderBudget();
    populateBudgetImportMonths();
  }

  document.body.addEventListener('change', async (ev)=>{
    if(ev.target.classList.contains('budget-row-input')){
      const cat = ev.target.dataset.cat;
      const val = parseFloat(ev.target.value) || 0;
      await withBusy(ev.target, async ()=>{
        const {error} = await sb.from('budget_plans').upsert(
          {user_id:user.id, month:monthStr(current), category:cat, planned_amount:val},
          {onConflict:'user_id,month,category'}
        );
        if(error){ alert('Не удалось сохранить план: ' + error.message); return; }
        budgetPlans[cat] = val;
        renderBudget();
      });
    }
  });

  document.body.addEventListener('click', async (ev)=>{
    if(ev.target.classList.contains('budget-row-del')){
      const cat = ev.target.dataset.cat;
      if(!confirm(`Убрать категорию «${cat}» из планирования бюджета?`)) return;
      await withBusy(ev.target, async ()=>{
        budgetCategories = budgetCategories.filter(c=>c!==cat);
        delete budgetPlans[cat];
        await saveSettings();
        await sb.from('budget_plans').delete().eq('user_id', user.id).eq('category', cat);
        renderBudget();
      });
      return;
    }
    if(ev.target.classList.contains('budget-sort-btn')){
      budgetSort = ev.target.dataset.sort;
      document.querySelectorAll('.budget-sort-btn').forEach(b=>b.classList.toggle('active', b===ev.target));
      renderBudget();
      return;
    }
  });

  $('#addBudgetCatBtn').addEventListener('click', async (ev)=>{
    const input = $('#newBudgetCatInput');
    const name = input.value.trim();
    if(!name) return;
    if(budgetCategories.includes(name)){ input.value=''; return; }
    await withBusy(ev.currentTarget, async ()=>{
      budgetCategories.push(name);
      await saveSettings();
      input.value = '';
      renderBudget();
    });
  });

  // ---------- ИМПОРТ ПЛАНА БЮДЖЕТА ИЗ EXCEL ----------
  function budgetImportStatus(text, cls){
    const el = $('#budgetImportStatus');
    el.textContent = text;
    el.className = 'budget-import-status show' + (cls ? ' '+cls : '');
  }

  // список месяцев для селекта импорта: не зависит от того, какой месяц открыт в приложении,
  // чтобы можно было загрузить план на сентябрь, даже просматривая август
  function populateBudgetImportMonths(){
    const sel = $('#budgetImportMonth');
    const prevVal = sel.value;
    const now = new Date();
    const opts = [];
    for(let i = -3; i <= 12; i++){
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      opts.push({value: monthStr(d), label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`});
    }
    sel.innerHTML = opts.map(o=>`<option value="${o.value}">${o.label}</option>`).join('');
    // по умолчанию — месяц, открытый сейчас в приложении, если он есть в списке; иначе текущий календарный
    const desired = prevVal && opts.some(o=>o.value===prevVal) ? prevVal
      : (opts.some(o=>o.value===monthStr(current)) ? monthStr(current) : monthStr(now));
    sel.value = desired;
  }

  $('#budgetTemplateBtn').addEventListener('click', ()=>{
    const targetMonth = $('#budgetImportMonth').value;
    const wsData = [
      ['Категория', 'Сумма', 'Месяц'],
      ...budgetCategories.map(c => [c, (targetMonth === monthStr(current) ? (budgetPlans[c]||0) : 0), targetMonth]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [{wch:32},{wch:12},{wch:10}];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Бюджет');
    XLSX.writeFile(wb, `бюджет-шаблон-${targetMonth}.xlsx`);
  });

  $('#budgetImportBtn').addEventListener('click', ()=>{
    $('#budgetImportFile').click();
  });

  // ищет значение по нескольким возможным названиям колонки (регистр не важен)
  function pickField(row, patterns){
    const keys = Object.keys(row);
    for(const k of keys){
      if(patterns.some(p => p.test(k))) return row[k];
    }
    return undefined;
  }

  function parseAmount(raw){
    if(raw === undefined || raw === null || raw === '') return null;
    if(typeof raw === 'number') return raw;
    const cleaned = String(raw).replace(/[^\d.,-]/g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return isNaN(n) ? null : n;
  }

  function parseMonthCell(raw, fallback){
    if(raw === undefined || raw === null || raw === '') return {month: fallback, guessed:false};
    const s = String(raw).trim().toLowerCase();
    let m = s.match(/^(\d{4})[.\-\/](\d{1,2})$/);
    if(m) return {month: `${m[1]}-${m[2].padStart(2,'0')}`, guessed:false};
    m = s.match(/^(\d{1,2})[.\-\/](\d{4})$/);
    if(m) return {month: `${m[2]}-${m[1].padStart(2,'0')}`, guessed:false};
    const yearMatch = s.match(/\d{4}/);
    if(yearMatch){
      const monthIdx = MONTH_NAMES.findIndex(mn => s.includes(mn.slice(0,4)));
      if(monthIdx >= 0) return {month: `${yearMatch[0]}-${String(monthIdx+1).padStart(2,'0')}`, guessed:false};
    }
    return {month: fallback, guessed:true};
  }

  $('#budgetImportFile').addEventListener('change', async (ev)=>{
    const file = ev.target.files[0];
    if(!file) return;
    budgetImportStatus('Читаем файл…');
    try{
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, {type:'array', cellDates:false});
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, {defval:''});

      const fallbackMonth = $('#budgetImportMonth').value;
      const parsed = [];
      let invalidCount = 0;
      let guessedMonthCount = 0;

      rawRows.forEach(row=>{
        const catRaw = pickField(row, [/категор/i, /category/i]);
        const amtRaw = pickField(row, [/сумм/i, /план/i, /amount/i, /planned/i]);
        const monthRaw = pickField(row, [/месяц/i, /month/i]);
        const cat = (catRaw ?? '').toString().trim();
        const amt = parseAmount(amtRaw);
        if(!cat || amt === null){ invalidCount++; return; }
        const {month, guessed} = parseMonthCell(monthRaw, fallbackMonth);
        if(guessed) guessedMonthCount++;
        parsed.push({category:cat, planned_amount:amt, month});
      });

      if(!parsed.length){
        budgetImportStatus('Не нашли ни одной валидной строки. Нужны колонки «Категория» и «Сумма» — проверьте шаблон.', 'err');
        ev.target.value = '';
        return;
      }

      budgetImportStatus(`Загружаем ${parsed.length} строк…`);
      const rowsToUpsert = parsed.map(p => ({
        user_id: user.id, month: p.month, category: p.category, planned_amount: p.planned_amount
      }));
      const {error} = await sb.from('budget_plans').upsert(rowsToUpsert, {onConflict:'user_id,month,category'});
      if(error){
        budgetImportStatus('Ошибка при сохранении: ' + error.message, 'err');
        ev.target.value = '';
        return;
      }

      // добавляем новые категории в общий список, если их не было
      const newCats = [...new Set(parsed.map(p=>p.category))].filter(c => !budgetCategories.includes(c));
      if(newCats.length){
        budgetCategories.push(...newCats);
        await saveSettings();
      }

      await loadBudgetPlans();
      renderBudget();

      const monthsTouched = [...new Set(parsed.map(p=>p.month))];
      // если импорт целиком по одному месяцу — сразу переключаем на него приложение,
      // чтобы сразу было видно результат (например выбрали сентябрь — открываем сентябрь)
      if(monthsTouched.length === 1 && monthsTouched[0] !== monthStr(current)){
        const [y, m] = monthsTouched[0].split('-').map(Number);
        current = new Date(y, m - 1, 1);
        renderMonthLabel();
        await loadMonth();
        await ensureOpeningBalance();
        budgetPlansMonthLoaded = null;
        await loadBudgetPlans();
        renderAll();
      }

      let msg = `Готово: импортировано ${parsed.length} категорий`;
      if(monthsTouched.length > 1) msg += ` на ${monthsTouched.length} мес.`;
      if(newCats.length) msg += `, добавлено новых категорий: ${newCats.length}`;
      if(invalidCount) msg += `. Пропущено строк без категории/суммы: ${invalidCount}`;
      if(guessedMonthCount) msg += `. У ${guessedMonthCount} строк не распознан месяц — применён текущий (${fallbackMonth})`;
      budgetImportStatus(msg, 'ok');
    }catch(e){
      budgetImportStatus('Не удалось прочитать файл: ' + (e.message || e), 'err');
    }
    ev.target.value = '';
  });

  // ---------- CREDIT CARDS ----------
  async function loadCreditCards(){
    const {data, error} = await sb.from('credit_cards').select('*').eq('user_id', user.id).order('created_at', {ascending:true});
    creditCards = error ? [] : data;
  }
  async function loadCreditCharges(){
    const {data, error} = await sb.from('credit_card_charges').select('*').eq('user_id', user.id).order('charge_date', {ascending:true});
    creditCharges = error ? [] : data;
  }

  let ccOwnerActive = null; // null = все владельцы

  function startOfToday(){
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }

  function nextPaymentInfo(day){
    if(!day) return null;
    const startToday = startOfToday();
    let candidate = new Date(startToday.getFullYear(), startToday.getMonth(), day);
    if(candidate < startToday) candidate = new Date(startToday.getFullYear(), startToday.getMonth()+1, day);
    const daysLeft = Math.ceil((candidate - startToday) / 86400000);
    return {date: candidate, daysLeft};
  }

  function nextStatementOnOrAfter(dateObj, statementDay){
    let candidate = new Date(dateObj.getFullYear(), dateObj.getMonth(), statementDay);
    if(candidate < dateObj) candidate = new Date(dateObj.getFullYear(), dateObj.getMonth()+1, statementDay);
    return candidate;
  }

  // дедлайн беспроцентного периода для карты целиком (по остатку долга)
  function cardGraceDeadline(statementDay, graceDays){
    if(!statementDay) return null;
    const today = startOfToday();
    let lastStatement = new Date(today.getFullYear(), today.getMonth(), statementDay);
    if(lastStatement > today) lastStatement = new Date(today.getFullYear(), today.getMonth()-1, statementDay);
    let deadline = new Date(lastStatement.getFullYear(), lastStatement.getMonth(), lastStatement.getDate() + Number(graceDays));
    if(deadline < today){
      const nextStatement = new Date(lastStatement.getFullYear(), lastStatement.getMonth()+1, statementDay);
      deadline = new Date(nextStatement.getFullYear(), nextStatement.getMonth(), nextStatement.getDate() + Number(graceDays));
    }
    const daysLeft = Math.round((deadline - today) / 86400000);
    return {deadline, daysLeft};
  }

  // дедлайн по конкретной обычной покупке: до расчётной даты после покупки + льготный период
  function regularChargeDeadline(chargeDateStr, statementDay, graceDays){
    const chargeDate = new Date(chargeDateStr);
    const statement = nextStatementOnOrAfter(chargeDate, statementDay);
    const deadline = new Date(statement.getFullYear(), statement.getMonth(), statement.getDate() + Number(graceDays));
    const daysLeft = Math.round((deadline - startOfToday()) / 86400000);
    return {deadline, daysLeft};
  }

  // дедлайн по покупке в рассрочку — фиксированная дата платежа
  function installmentDeadline(dueDateStr){
    const deadline = new Date(dueDateStr);
    const daysLeft = Math.round((deadline - startOfToday()) / 86400000);
    return {deadline, daysLeft};
  }

  function fmtShortDate(d){
    return d.toLocaleDateString('ru-RU', {day:'2-digit', month:'2-digit'});
  }

  function renderCcOwnerFilter(){
    const owners = [...new Set(creditCards.map(c=>c.owner_name).filter(Boolean))];
    const wrap = $('#ccOwnerFilter');
    if(owners.length===0){ wrap.style.display = 'none'; return; }
    wrap.style.display = 'flex';
    wrap.innerHTML = [`<button class="cc-owner-btn ${!ccOwnerActive?'active':''}" data-owner="">Все</button>`]
      .concat(owners.map(o=>`<button class="cc-owner-btn ${ccOwnerActive===o?'active':''}" data-owner="${escapeHtml(o)}">${escapeHtml(o)}</button>`))
      .join('');
  }

  function visibleCards(){
    return ccOwnerActive ? creditCards.filter(c=>c.owner_name===ccOwnerActive) : creditCards;
  }

  function renderCreditCards(){
    const cards = visibleCards();
    const totalDebt = cards.reduce((s,c)=>s+Number(c.balance||0),0);
    $('#ccTotalDebt').textContent = fmt(totalDebt);
    renderCcOwnerFilter();

    const wrap = $('#ccList');
    if(creditCards.length===0){
      wrap.innerHTML = `<div class="empty">пока нет добавленных карт — добавьте первую ниже</div>`;
      renderCcAnalytics();
      return;
    }
    if(cards.length===0){
      wrap.innerHTML = `<div class="empty">у этого владельца пока нет карт</div>`;
      renderCcAnalytics();
      return;
    }
    wrap.innerHTML = cards.map(c=>{
      if(c.id === editingCardId) return renderCcEditForm(c);

      const statementDay = c.statement_day || c.payment_day || null;
      const pay = nextPaymentInfo(c.payment_day);
      const payClass = pay && pay.daysLeft<=3 ? 'warn' : (pay && pay.daysLeft<=7 ? 'soon' : '');
      const grace = cardGraceDeadline(statementDay, c.grace_days);
      const limitPct = c.credit_limit ? Math.min(100, (Number(c.balance)/Number(c.credit_limit))*100) : null;

      const cardCharges = creditCharges.filter(ch=>ch.card_id===c.id).map(ch=>{
        const info = ch.charge_type === 'installment'
          ? installmentDeadline(ch.due_date || ch.charge_date)
          : regularChargeDeadline(ch.charge_date, statementDay, c.grace_days);
        return {...ch, ...info};
      }).sort((a,b)=>a.deadline-b.deadline);

      const regularCharges = cardCharges.filter(ch=>ch.charge_type!=='installment');
      const installmentCharges = cardCharges.filter(ch=>ch.charge_type==='installment');

      const chargeRowHtml = (ch)=>`
        <div class="cc-charge-row">
          <span class="cc-charge-amt">${fmt(ch.amount)}</span>
          <span class="cc-charge-note">${escapeHtml(ch.note||'')}</span>
          <span class="cc-charge-deadline ${ch.daysLeft<=5?'warn':''}">${ch.daysLeft<0 ? 'просрочено' : `до ${fmtShortDate(ch.deadline)} (${ch.daysLeft} дн.)`}</span>
          <button class="cc-charge-del" data-id="${ch.id}" title="убрать">×</button>
        </div>
      `;

      return `
        <div class="cc-card">
          <div class="cc-head">
            <div>
              <span class="cc-name">${escapeHtml(c.name)}</span>
              ${c.owner_name ? `<span class="chip cc-owner-chip">👤 ${escapeHtml(c.owner_name)}</span>` : ''}
            </div>
            <div class="cc-head-actions">
              <button class="cc-edit" data-id="${c.id}" title="редактировать">✎</button>
              <button class="cc-del" data-id="${c.id}" title="удалить карту">×</button>
            </div>
          </div>

          ${c.credit_limit ? `<div class="cc-limit-amt">Лимит: ${fmt(c.credit_limit)}</div>` : ''}
          <div class="cc-balance">${fmt(c.balance)} <span class="cc-balance-lbl">долг</span></div>
          ${c.credit_limit ? `<div class="cc-limit-bar"><div class="cc-limit-fill" style="width:${limitPct.toFixed(0)}%"></div></div>` : ''}

          ${grace ? `
            <div class="cc-grace-summary ${grace.daysLeft<=5?'warn':''}">
              Без процентов до ${fmtShortDate(grace.deadline)} ${grace.daysLeft<0 ? '(срок прошёл)' : `(${grace.daysLeft} дн.)`}
            </div>
          ` : ''}

          ${pay ? `
            <div class="cc-payment ${payClass}">
              <span>Платёж ${c.payment_day} числа</span>
              <span>${pay.daysLeft===0 ? 'сегодня!' : `через ${pay.daysLeft} дн.`}</span>
            </div>
          ` : ''}

          <div class="cc-grace-title">Обычные покупки (льготный период ${c.grace_days} дн.)</div>
          ${regularCharges.length===0 ? `<div class="empty">нет отслеживаемых покупок</div>` : regularCharges.map(chargeRowHtml).join('')}

          <div class="cc-grace-title">Рассрочка (фиксированная дата платежа)</div>
          ${installmentCharges.length===0 ? `<div class="empty">нет покупок в рассрочку</div>` : installmentCharges.map(chargeRowHtml).join('')}

          <div class="cc-charge-add">
            <select class="cc-type-select" data-card="${c.id}">
              <option value="regular">обычная покупка</option>
              <option value="installment">рассрочка</option>
            </select>
            <input type="number" step="0.01" min="0" placeholder="сумма" data-cc-amount>
            <input type="date" data-cc-date value="${new Date().toISOString().slice(0,10)}">
            <input type="date" data-cc-due placeholder="дата платежа" style="display:none">
            <input type="text" placeholder="заметка" data-cc-note>
            <button type="button" class="cc-charge-submit" data-card-id="${c.id}">+ добавить</button>
          </div>
        </div>
      `;
    }).join('');
    renderCcAnalytics();
  }

  function renderCcAnalytics(){
    const wrap = $('#ccAnalytics');
    const cards = visibleCards();
    if(cards.length===0){
      wrap.innerHTML = `<div class="empty">нет данных для анализа</div>`;
      return;
    }
    const cardIds = new Set(cards.map(c=>c.id));
    const relevantCharges = creditCharges.filter(ch=>cardIds.has(ch.card_id));
    const regularTotal = relevantCharges.filter(ch=>ch.charge_type!=='installment').reduce((s,ch)=>s+Number(ch.amount),0);
    const installmentTotal = relevantCharges.filter(ch=>ch.charge_type==='installment').reduce((s,ch)=>s+Number(ch.amount),0);

    const perCard = cards.map(c=>({
      name: c.name,
      total: creditCharges.filter(ch=>ch.card_id===c.id).reduce((s,ch)=>s+Number(ch.amount),0)
    })).sort((a,b)=>b.total-a.total);
    const maxCard = Math.max(1, ...perCard.map(c=>c.total));

    wrap.innerHTML = `
      <div class="split-row">
        <div class="split-card">
          <div class="lbl">обычные покупки</div>
          <div class="val">${fmt(regularTotal)}</div>
        </div>
        <div class="split-card">
          <div class="lbl">рассрочка</div>
          <div class="val">${fmt(installmentTotal)}</div>
        </div>
      </div>
      <div class="cc-analytics-per-card">
        ${perCard.map(c=>`
          <div class="person-row">
            <span class="person-name">${escapeHtml(c.name)}</span>
            <span class="person-track"><span class="person-fill" style="width:${(c.total/maxCard*100).toFixed(0)}%"></span></span>
            <span class="person-amt">${fmt(c.total)}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  document.body.addEventListener('click', (ev)=>{
    const btn = ev.target.closest('.cc-owner-btn');
    if(!btn) return;
    ccOwnerActive = btn.dataset.owner || null;
    renderCreditCards();
  });

  document.body.addEventListener('change', (ev)=>{
    if(ev.target.classList.contains('cc-type-select')){
      const row = ev.target.closest('.cc-charge-add');
      const dueInput = row.querySelector('[data-cc-due]');
      dueInput.style.display = ev.target.value === 'installment' ? 'block' : 'none';
    }
  });

  function renderCcEditForm(c){
    return `
      <div class="cc-card">
        <div class="add-form">
          <input type="text" class="cc-e-name" placeholder="название карты" value="${escapeHtml(c.name)}">
          <input type="text" class="cc-e-owner" placeholder="владелец карты" value="${c.owner_name ? escapeHtml(c.owner_name) : ''}">
          <input type="number" step="0.01" class="cc-e-balance" placeholder="долг" value="${c.balance}">
          <input type="number" step="0.01" class="cc-e-limit" placeholder="лимит" value="${c.credit_limit||''}">
          <input type="number" min="1" max="31" class="cc-e-statement" placeholder="расчётная дата" value="${c.statement_day||''}">
          <input type="number" min="1" max="31" class="cc-e-day" placeholder="день платежа (необязательно)" value="${c.payment_day||''}">
          <input type="number" min="1" class="cc-e-grace" placeholder="льготный период" value="${c.grace_days}">
        </div>
        <div class="edit-actions" style="margin-top:8px;">
          <button class="edit-save" data-id="${c.id}" data-action="cc-save">сохранить</button>
          <button class="edit-cancel" data-action="cc-cancel">отмена</button>
        </div>
      </div>
    `;
  }

  $('#form-creditcard').addEventListener('submit', async (ev)=>{
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const name = fd.get('name').trim();
    const limit = parseFloat(fd.get('limit'));
    const statementDay = parseInt(fd.get('statement_day'), 10);
    const paymentDayRaw = fd.get('payment_day');
    const paymentDay = paymentDayRaw ? parseInt(paymentDayRaw, 10) : null;
    if(!name){ alert('Укажите название карты'); return; }
    if(!limit || limit<=0){ alert('Укажите лимит карты — это обязательное поле'); return; }
    if(!statementDay || statementDay<1 || statementDay>31){ alert('Укажите расчётную дату от 1 до 31 — это обязательное поле'); return; }
    if(paymentDay!=null && (paymentDay<1 || paymentDay>31)){ alert('День платежа должен быть от 1 до 31'); return; }
    const submitBtn = ev.target.querySelector('button[type="submit"]');
    await withBusy(submitBtn, async ()=>{
      const row = {
        user_id: user.id,
        name,
        owner_name: (fd.get('owner_name')||'').trim() || null,
        balance: parseFloat(fd.get('balance')) || 0,
        credit_limit: limit,
        statement_day: statementDay,
        payment_day: paymentDay,
        grace_days: parseInt(fd.get('grace_days'), 10) || 55
      };
      const {error} = await sb.from('credit_cards').insert(row);
      if(error){ alert('Не удалось добавить карту: ' + error.message); return; }
      ev.target.reset();
      ev.target.querySelector('[name="grace_days"]').value = 55;
      await loadCreditCards();
      renderCreditCards();
    });
  });

  document.body.addEventListener('click', async (ev)=>{
    // добавить отслеживаемую покупку
    if(ev.target.classList.contains('cc-charge-submit')){
      const cardId = ev.target.dataset.cardId;
      const cardEl = ev.target.closest('.cc-card');
      const chargeType = cardEl.querySelector('.cc-type-select').value;
      const amount = parseFloat(cardEl.querySelector('[data-cc-amount]').value);
      const dateVal = cardEl.querySelector('[data-cc-date]').value;
      const dueVal = cardEl.querySelector('[data-cc-due]').value;
      const note = cardEl.querySelector('[data-cc-note]').value.trim();
      if(!amount || amount<=0){ alert('Укажите сумму покупки'); return; }
      if(chargeType==='installment' && !dueVal){ alert('Для рассрочки укажите дату платежа'); return; }
      await withBusy(ev.target, async ()=>{
        const {error} = await sb.from('credit_card_charges').insert({
          user_id:user.id, card_id:cardId, amount, charge_date: dateVal,
          charge_type: chargeType, due_date: chargeType==='installment' ? dueVal : null,
          note: note || null
        });
        if(error){ alert('Не удалось добавить: ' + error.message); return; }
        await loadCreditCharges();
        renderCreditCards();
      });
      return;
    }
    // удалить покупку
    if(ev.target.classList.contains('cc-charge-del')){
      await withBusy(ev.target, async ()=>{
        await sb.from('credit_card_charges').delete().eq('id', ev.target.dataset.id);
        await loadCreditCharges();
        renderCreditCards();
      });
      return;
    }
    // редактировать карту
    if(ev.target.classList.contains('cc-edit')){
      editingCardId = ev.target.dataset.id;
      renderCreditCards();
      return;
    }
    // удалить карту
    if(ev.target.classList.contains('cc-del')){
      if(!confirm('Удалить карту? Все отслеживаемые покупки по ней тоже удалятся.')) return;
      await withBusy(ev.target, async ()=>{
        await sb.from('credit_cards').delete().eq('id', ev.target.dataset.id);
        await loadCreditCards();
        await loadCreditCharges();
        renderCreditCards();
      });
      return;
    }
    // сохранить правки карты
    if(ev.target.dataset.action === 'cc-save'){
      const id = ev.target.dataset.id;
      const cardEl = ev.target.closest('.cc-card');
      const limitVal = cardEl.querySelector('.cc-e-limit').value;
      const statementVal = cardEl.querySelector('.cc-e-statement').value;
      const dayVal = cardEl.querySelector('.cc-e-day').value;
      if(!limitVal || parseFloat(limitVal)<=0){ alert('Лимит карты — обязательное поле'); return; }
      if(!statementVal || statementVal<1 || statementVal>31){ alert('Расчётная дата — обязательное поле (1-31)'); return; }
      await withBusy(ev.target, async ()=>{
        const updates = {
          name: cardEl.querySelector('.cc-e-name').value.trim(),
          owner_name: cardEl.querySelector('.cc-e-owner').value.trim() || null,
          balance: parseFloat(cardEl.querySelector('.cc-e-balance').value) || 0,
          credit_limit: parseFloat(limitVal),
          statement_day: parseInt(statementVal, 10),
          payment_day: dayVal ? parseInt(dayVal, 10) : null,
          grace_days: parseInt(cardEl.querySelector('.cc-e-grace').value, 10) || 55
        };
        if(!updates.name){ alert('Укажите название карты'); return; }
        const {error} = await sb.from('credit_cards').update(updates).eq('id', id);
        if(error){ alert('Не удалось сохранить: ' + error.message); return; }
        editingCardId = null;
        await loadCreditCards();
        renderCreditCards();
      });
      return;
    }
    // отмена правок карты
    if(ev.target.dataset.action === 'cc-cancel'){
      editingCardId = null;
      renderCreditCards();
      return;
    }
  });

  // ---------- TRENDS (траты по дням/неделям/месяцам, без переводов) ----------
  async function loadTrends(){
    const {data, error} = await sb.from('budget_entries')
      .select('amount, created_at, category, payment_method, person, note')
      .eq('user_id', user.id)
      .eq('type', 'expense')
      .eq('month', monthStr(current))
      .neq('category', 'Перевод')
      .order('created_at', {ascending:true});
    trendEntries = error ? [] : data;
  }

  // для гранулярности "по месяцам" нужен обзор по всей истории, а не только по одному месяцу
  async function loadTrendsAll(){
    const {data, error} = await sb.from('budget_entries')
      .select('amount, created_at')
      .eq('user_id', user.id)
      .eq('type', 'expense')
      .neq('category', 'Перевод')
      .order('created_at', {ascending:true});
    trendEntriesAll = error ? [] : data;
  }

  async function ensureTrendsLoaded(){
    const monthKey = monthStr(current);
    const tasks = [];
    if(trendLoadedMonth !== monthKey){ trendLoadedMonth = monthKey; tasks.push(loadTrends()); }
    if(!trendAllLoaded){ trendAllLoaded = true; tasks.push(loadTrendsAll()); }
    if(tasks.length) await Promise.all(tasks);
    hideTrendDayDetail();
    renderTrends();
  }

  function isoWeekStart(d){
    const day = d.getDay() || 7; // Пн=1 ... Вс=7
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 1);
    return monday;
  }

  function groupTrends(granularity){
    const source = granularity === 'month' ? trendEntriesAll : trendEntries;
    const map = {};
    source.forEach(e=>{
      const d = new Date(e.created_at);
      let key, sortKey;
      if(granularity === 'day'){
        key = `${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth()+1).padStart(2,'0')}`;
        sortKey = d.toISOString().slice(0,10);
      }else if(granularity === 'week'){
        const monday = isoWeekStart(d);
        key = `${String(monday.getDate()).padStart(2,'0')}.${String(monday.getMonth()+1).padStart(2,'0')}`;
        sortKey = monday.toISOString().slice(0,10);
      }else{
        key = `${MONTH_NAMES[d.getMonth()].slice(0,3)} '${String(d.getFullYear()).slice(2)}`;
        sortKey = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      }
      if(!map[sortKey]) map[sortKey] = {label:key, amount:0, date:sortKey};
      map[sortKey].amount += Number(e.amount);
    });
    const rows = Object.entries(map).sort((a,b)=>a[0].localeCompare(b[0])).map(([,v])=>v);
    // "по дням"/"по неделям" и так ограничены выбранным месяцем — резать не нужно;
    // "по месяцам" — обзор по всей истории, оставляем последние 18 месяцев
    const cap = granularity==='month' ? 18 : rows.length;
    return rows.slice(-cap);
  }

  let trendSelectedDate = null;

  function renderTrends(){
    const status = $('#trendStatus');
    const isDay = trendGranularity === 'day';
    const sourceEmpty = (trendGranularity === 'month' ? trendEntriesAll : trendEntries).length === 0;
    if(sourceEmpty){
      $('#trendChart').innerHTML = '';
      $('#trendSummary').innerHTML = '';
      status.textContent = trendGranularity === 'month' ? 'пока нет трат для анализа' : 'за этот месяц трат пока нет';
      hideTrendDayDetail();
      return;
    }
    const rows = groupTrends(trendGranularity);
    const total = rows.reduce((s,r)=>s+r.amount,0);
    const avg = rows.length ? total/rows.length : 0;
    const max = Math.max(1, ...rows.map(r=>r.amount));

    $('#trendSummary').innerHTML = `
      <div><div class="lbl">всего за период</div><div class="val">${fmt(total)}</div></div>
      <div><div class="lbl">в среднем</div><div class="val">${fmt(avg)}</div></div>
    `;

    $('#trendChart').innerHTML = rows.map(r=>`
      <div class="trend-bar-col ${isDay ? 'clickable' : ''} ${isDay && r.date===trendSelectedDate ? 'selected' : ''}" ${isDay ? `data-date="${r.date}"` : ''}>
        <div class="trend-bar-val">${r.amount>0 ? Math.round(r.amount).toLocaleString('ru-RU') : ''}</div>
        <div class="trend-bar" style="height:${Math.max(2, r.amount/max*120).toFixed(0)}px"></div>
        <div class="trend-bar-lbl">${escapeHtml(r.label)}</div>
      </div>
    `).join('');

    status.textContent = isDay ? `показано периодов: ${rows.length} · нажмите на день, чтобы увидеть траты` : `показано периодов: ${rows.length}`;

    if(!isDay || (trendSelectedDate && !rows.some(r=>r.date===trendSelectedDate))){
      hideTrendDayDetail();
    }else if(isDay && trendSelectedDate){
      renderTrendDayDetail(trendSelectedDate);
    }
  }

  function hideTrendDayDetail(){
    trendSelectedDate = null;
    const el = $('#trendDayDetail');
    if(el) el.style.display = 'none';
  }

  function renderTrendDayDetail(date){
    const items = trendEntries.filter(e => (e.created_at||'').slice(0,10) === date)
      .slice().sort((a,b)=> new Date(b.created_at) - new Date(a.created_at));
    const total = items.reduce((s,e)=>s+Number(e.amount),0);
    const [y,m,d] = date.split('-');
    const panel = $('#trendDayDetail');
    $('#trendDayDetailTitle').textContent = `Траты за ${d}.${m}.${y}`;
    $('#trendDayDetailTotal').textContent = fmt(total);
    $('#trendDayDetailList').innerHTML = items.length ? items.map(e=>`
      <div class="entry-row">
        <div class="entry-main">
          <span class="entry-cat">${escapeHtml(e.category)}</span>
          <div class="entry-meta">
            <span class="chip ${e.payment_method==='cash'?'cash':'card'}">${e.payment_method==='cash'?'💵 наличные':'💳 карта'}</span>
            ${e.person ? `<span class="chip">👤 ${escapeHtml(e.person)}</span>` : ''}
            ${e.note ? `<span class="entry-note">${escapeHtml(e.note)}</span>` : ''}
          </div>
        </div>
        <span class="entry-amt expense">−${fmt(e.amount)}</span>
      </div>
    `).join('') : `<div class="empty">за этот день трат не найдено</div>`;
    panel.style.display = 'block';
  }

  $('#trendChart').addEventListener('click', (ev)=>{
    const col = ev.target.closest('.trend-bar-col[data-date]');
    if(!col || trendGranularity !== 'day') return;
    const date = col.dataset.date;
    trendSelectedDate = (trendSelectedDate === date) ? null : date;
    renderTrends();
    if(trendSelectedDate){
      requestAnimationFrame(()=> $('#trendDayDetail').scrollIntoView({behavior:'smooth', block:'nearest'}));
    }
  });

  $('#trendDayDetailClose').addEventListener('click', ()=>{
    hideTrendDayDetail();
    renderTrends();
  });

  document.querySelectorAll('.trend-gran-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      trendGranularity = btn.dataset.gran;
      document.querySelectorAll('.trend-gran-btn').forEach(b=>b.classList.toggle('active', b===btn));
      hideTrendDayDetail();
      renderTrends();
    });
  });

  // ---------- ПРАЗДНОВАНИЕ ДОХОДА: котики + фейерверк ----------
  const CELEBRATE_CATS = [
    // рыжий кот, счастливые закрытые глазки
    `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
      <path d="M18 20 L28 6 L34 24 Z" fill="#e8a95c"/>
      <path d="M62 20 L52 6 L46 24 Z" fill="#e8a95c"/>
      <path d="M21 24 L27 12 L31 24 Z" fill="#7a4a28"/>
      <path d="M59 24 L53 12 L49 24 Z" fill="#7a4a28"/>
      <circle cx="40" cy="42" r="26" fill="#efb96b"/>
      <circle cx="27" cy="52" r="6" fill="#f0c9a0" opacity=".7"/>
      <circle cx="53" cy="52" r="6" fill="#f0c9a0" opacity=".7"/>
      <path d="M25 38 q6 -6 11 0" stroke="#5c3a1e" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M55 38 q-6 -6 -11 0" stroke="#5c3a1e" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M37 46 L43 46 L40 50 Z" fill="#c9615a"/>
      <path d="M40 50 q0 4 -5 5 M40 50 q0 4 5 5" stroke="#5c3a1e" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <g stroke="#c98a4a" stroke-width="1.4" stroke-linecap="round">
        <path d="M12 44 L26 46 M12 50 L26 49 M54 46 L68 44 M54 49 L68 50"/>
      </g>
    </svg>`,
    // серый кот с сердечками вместо глаз (от радости)
    `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
      <path d="M18 20 L26 5 L33 23 Z" fill="#9aa6ad"/>
      <path d="M62 20 L54 5 L47 23 Z" fill="#9aa6ad"/>
      <path d="M21 23 L26 12 L30 23 Z" fill="#5c666c"/>
      <path d="M59 23 L54 12 L50 23 Z" fill="#5c666c"/>
      <circle cx="40" cy="42" r="26" fill="#b7c1c7"/>
      <circle cx="27" cy="52" r="6" fill="#e5a9b0" opacity=".6"/>
      <circle cx="53" cy="52" r="6" fill="#e5a9b0" opacity=".6"/>
      <path d="M27 37 c2 -4 6 -4 8 0 c2 -4 -2 -8 -4 -4 c-2 -4 -6 0 -4 4Z" fill="#d9515f"/>
      <path d="M53 37 c2 -4 6 -4 8 0 c2 -4 -2 -8 -4 -4 c-2 -4 -6 0 -4 4Z" fill="#d9515f"/>
      <path d="M37 46 L43 46 L40 50 Z" fill="#5c666c"/>
      <path d="M40 50 q0 4 -5 5 M40 50 q0 4 5 5" stroke="#454e53" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <g stroke="#8b959b" stroke-width="1.4" stroke-linecap="round">
        <path d="M12 44 L26 46 M12 50 L26 49 M54 46 L68 44 M54 49 L68 50"/>
      </g>
    </svg>`,
    // кремовый кот подмигивает, язычок
    `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
      <path d="M18 20 L27 6 L33 24 Z" fill="#f3e2c0"/>
      <path d="M62 20 L53 6 L47 24 Z" fill="#f3e2c0"/>
      <path d="M21 24 L27 13 L31 24 Z" fill="#c99f6b"/>
      <path d="M59 24 L53 13 L49 24 Z" fill="#c99f6b"/>
      <circle cx="40" cy="42" r="26" fill="#f8ecd2"/>
      <circle cx="27" cy="52" r="6" fill="#f0c9a0" opacity=".7"/>
      <circle cx="53" cy="52" r="6" fill="#f0c9a0" opacity=".7"/>
      <path d="M25 37 q6 -6 11 0" stroke="#8a6a3a" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <circle cx="53" cy="38" r="3.4" fill="#3c2a17"/>
      <circle cx="54" cy="37" r="1" fill="#fff"/>
      <path d="M37 46 L43 46 L40 50 Z" fill="#c9615a"/>
      <path d="M40 51 q0 6 -4 6 q4 2 8 -1" fill="#e17a86"/>
      <g stroke="#c9a35f" stroke-width="1.4" stroke-linecap="round">
        <path d="M12 44 L26 46 M12 50 L26 49 M54 46 L68 44 M54 49 L68 50"/>
      </g>
    </svg>`
  ];

  function launchIncomeCelebration(amount){
    const layer = document.createElement('div');
    layer.className = 'celebrate-layer';
    document.body.appendChild(layer);

    const canvas = document.createElement('canvas');
    canvas.className = 'celebrate-canvas';
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    layer.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    // фиксированная «мощность» — не зависит от суммы дохода
    const burstCount = 7;
    const catCount = 4;

    const colors = ['#f2c34c','#e6704f','#8bb07a','#6fa3c7','#d488c2','#f2e5a4'];
    let particles = [];

    function spawnBurst(x, y){
      const n = 24 + Math.floor(Math.random()*12);
      for(let i=0;i<n;i++){
        const angle = (Math.PI*2/n)*i + Math.random()*0.25;
        const speed = 2 + Math.random()*3.2;
        particles.push({
          x, y,
          vx: Math.cos(angle)*speed,
          vy: Math.sin(angle)*speed,
          life: 1,
          color: colors[Math.floor(Math.random()*colors.length)],
          size: 2 + Math.random()*2.2
        });
      }
    }

    let startTime = null;
    const totalDuration = 4000; // мс — праздник подольше, но не мешает работать (не блокирует клики)
    const burstSpawnWindow = totalDuration - 900; // оставляем время частицам догореть до конца
    const catSpawnWindow = totalDuration - 1700; // оставляем время последнему котику доиграть анимацию

    for(let b=0; b<burstCount; b++){
      setTimeout(()=>{
        const x = canvas.width * (0.18 + Math.random()*0.64);
        const y = canvas.height * (0.14 + Math.random()*0.32);
        spawnBurst(x, y);
      }, (burstSpawnWindow / burstCount) * b);
    }

    for(let i=0; i<catCount; i++){
      setTimeout(()=>{
        const wrap = document.createElement('div');
        wrap.className = 'celebrate-cat';
        wrap.style.left = (10 + Math.random()*72) + '%';
        wrap.style.top = (14 + Math.random()*34) + '%';
        wrap.innerHTML = CELEBRATE_CATS[Math.floor(Math.random()*CELEBRATE_CATS.length)];
        layer.appendChild(wrap);
      }, (catSpawnWindow / catCount) * i);
    }

    function frame(ts){
      if(!startTime) startTime = ts;
      const elapsed = ts - startTime;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p=>{
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.05;
        p.life -= 0.018;
        if(p.life > 0){
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI*2);
          ctx.fill();
        }
      });
      particles = particles.filter(p=>p.life > 0);
      ctx.globalAlpha = 1;
      if(elapsed < totalDuration){
        requestAnimationFrame(frame);
      }else{
        layer.classList.add('celebrate-fade');
        setTimeout(()=> layer.remove(), 400);
      }
    }
    requestAnimationFrame(frame);
  }

  // ---------- EVENTS ----------
  document.querySelectorAll('.tab').forEach(t=> t.addEventListener('click', ()=>switchTab(t.dataset.type)) );

  ['income','expense'].forEach(type=>{
    $(`#form-${type}`).addEventListener('submit', async (ev)=>{
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const amount = parseFloat(fd.get('amount'));
      if(!amount || amount<=0) return;
      const submitBtn = ev.target.querySelector('button[type="submit"]');
      await withBusy(submitBtn, async ()=>{
        const row = {
          user_id: user.id, type, month: monthStr(current),
          category: fd.get('category'),
          amount,
          payment_method: fd.get('payment_method') || 'card',
          person: (fd.get('person')||'').trim() || null,
          note: (fd.get('note')||'').trim() || null
        };
        const {error} = await sb.from('budget_entries').insert(row);
        if(!error){
          ev.target.reset();
          await loadMonth(); renderAll();
          if(type === 'income') launchIncomeCelebration(amount);
        }
        else{ console.error(error); alert('Не удалось сохранить запись: ' + error.message); }
      });
    });
  });

  document.body.addEventListener('click', async (ev)=>{
    if(ev.target.classList.contains('entry-del')){
      const id = ev.target.dataset.id;
      await withBusy(ev.target, async ()=>{
        await sb.from('budget_entries').delete().eq('id', id);
        await loadMonth(); renderAll();
      });
      return;
    }
    if(ev.target.classList.contains('entry-edit')){
      editingId = ev.target.dataset.id;
      renderAll();
      return;
    }
    if(ev.target.classList.contains('edit-cancel') && ev.target.closest('.entry-row-editing')){
      editingId = null;
      renderAll();
      return;
    }
    if(ev.target.classList.contains('edit-save') && ev.target.closest('.entry-row-editing')){
      const id = ev.target.dataset.id;
      const row = ev.target.closest('.entry-row-editing');
      const amount = parseFloat(row.querySelector('.edit-amount').value);
      if(!amount || amount<=0){ alert('Укажите сумму больше нуля'); return; }
      await withBusy(ev.target, async ()=>{
        const updates = {
          category: row.querySelector('.edit-category').value,
          payment_method: row.querySelector('.edit-payment').value,
          amount,
          person: row.querySelector('.edit-person').value.trim() || null,
          note: row.querySelector('.edit-note').value.trim() || null
        };
        const {error} = await sb.from('budget_entries').update(updates).eq('id', id);
        if(error){ alert('Не удалось сохранить: ' + error.message); return; }
        editingId = null;
        await loadMonth(); renderAll();
      });
      return;
    }
  });

  document.querySelectorAll('.toggle-newcat').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const type = btn.dataset.type;
      const el = $(`#newcat-${type}`);
      const opening = el.style.display === 'none';
      el.style.display = opening ? 'flex' : 'none';
      if(opening) renderCatList(type);
    });
  });

  document.querySelectorAll('.newcat-add button').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      const type = btn.dataset.type;
      const input = btn.parentElement.querySelector('input');
      const name = input.value.trim();
      if(!name) return;
      await withBusy(btn, async ()=>{
        if(!categories[type].includes(name)) categories[type].push(name);
        input.value='';
        await saveSettings();
        populateCategorySelects();
        renderCatList(type);
        $(`#cat-${type}`).value = name;
      });
    });
  });

  document.body.addEventListener('click', async (ev)=>{
    const btn = ev.target.closest('.cat-move-btn, .cat-del-btn');
    if(!btn) return;
    const type = btn.dataset.type;
    const idx = Number(btn.dataset.idx);
    const action = btn.dataset.action;
    if(action === 'del' && !confirm(`Удалить категорию «${categories[type][idx]}»? Уже сохранённые записи с этой категорией не изменятся.`)) return;
    await withBusy(btn, async ()=>{
      if(action === 'up' && idx > 0){
        [categories[type][idx-1], categories[type][idx]] = [categories[type][idx], categories[type][idx-1]];
      }else if(action === 'down' && idx < categories[type].length-1){
        [categories[type][idx+1], categories[type][idx]] = [categories[type][idx], categories[type][idx+1]];
      }else if(action === 'del'){
        categories[type].splice(idx, 1);
      }else{
        return;
      }
      await saveSettings();
      populateCategorySelects();
      renderCatList(type);
    });
  });

  let transferDir = 'cash_to_card'; // или card_to_cash

  $('#transferDir').addEventListener('click', ()=>{
    transferDir = transferDir === 'cash_to_card' ? 'card_to_cash' : 'cash_to_card';
    $('#transferDir').textContent = transferDir === 'cash_to_card' ? '💵 Наличные → 💳 Карта' : '💳 Карта → 💵 Наличные';
  });

  $('#transferBtn').addEventListener('click', async (ev)=>{
    const amount = parseFloat($('#transferAmount').value);
    const hint = $('#transferHint');
    if(!amount || amount<=0){ alert('Укажите сумму перевода больше нуля'); return; }
    await withBusy(ev.currentTarget, async ()=>{
      const fromMethod = transferDir === 'cash_to_card' ? 'cash' : 'card';
      const toMethod = transferDir === 'cash_to_card' ? 'card' : 'cash';
      hint.textContent = 'переводим…';
      const month = monthStr(current);
      const row = {
        user_id:user.id, type:'expense', month, category:'Перевод', amount,
        payment_method:fromMethod, transfer_to_method:toMethod,
        note:'Перевод между своими счетами', person:null
      };
      const {error} = await sb.from('budget_entries').insert(row);
      if(error){
        alert('Не удалось выполнить перевод: ' + error.message);
        hint.textContent = 'Общий баланс не меняется — деньги просто переходят из одного «кошелька» в другой';
        return;
      }
      $('#transferAmount').value = '';
      await loadMonth(); renderAll();
      hint.textContent = 'Готово ✓ Общий баланс не меняется — деньги просто переходят из одного «кошелька» в другой';
    });
  });

  $('#currencyInput').addEventListener('change', async (ev)=>{
    ev.target.classList.add('btn-busy-input');
    currency = ev.target.value.trim() || '₽';
    await saveSettings();
    renderAll();
    ev.target.classList.remove('btn-busy-input');
  });

  $('#saveBtn').addEventListener('click', async (ev)=>{
    const status = $('#saveStatus');
    status.textContent = 'сохраняем…'; status.classList.remove('ok');
    await withBusy(ev.currentTarget, async ()=>{
    try{
      await saveSettings();
      await loadMonth();
      renderAll();
      const now = new Date();
      const t = now.getHours().toString().padStart(2,'0')+':'+now.getMinutes().toString().padStart(2,'0');
      status.textContent = `сохранено в базе ✓ ${t}`;
      status.classList.add('ok');
    }catch(e){
      status.textContent = 'не удалось сохранить, проверьте интернет';
    }
    });
  });

  $('#resetMonth').addEventListener('click', async (ev)=>{
    if(!confirm('Удалить все записи за этот месяц?')) return;
    await withBusy(ev.currentTarget, async ()=>{
      await sb.from('budget_entries').delete().eq('user_id', user.id).eq('month', monthStr(current));
      await loadMonth(); renderAll();
    });
  });

  // ---------- ОТЧЁТ ЗА МЕСЯЦ (PDF через печать) ----------
  function rpEscape(s){ return escapeHtml(s); }

  function buildMonthReportHtml(){
    const monthLbl = `${MONTH_NAMES[current.getMonth()]} ${current.getFullYear()}`;
    const real = entries.filter(e => e.category !== 'Перевод');
    const incomeItems = real.filter(e => e.type === 'income').sort((a,b)=> (a.created_at||'').localeCompare(b.created_at||''));
    const expenseItems = real.filter(e => e.type === 'expense').sort((a,b)=> (a.created_at||'').localeCompare(b.created_at||''));
    const incomeTotal = incomeItems.reduce((s,e)=>s+Number(e.amount),0);
    const expenseTotal = expenseItems.reduce((s,e)=>s+Number(e.amount),0);
    const balance = incomeTotal - expenseTotal;

    function catSummary(items){
      const totals = {};
      items.forEach(e=>{ totals[e.category] = (totals[e.category]||0) + Number(e.amount); });
      return Object.entries(totals).sort((a,b)=>b[1]-a[1]);
    }
    const incomeByCat = catSummary(incomeItems);
    const expenseByCat = catSummary(expenseItems);

    function opRows(items, type){
      if(!items.length) return `<div class="rp-empty">нет операций</div>`;
      return `<table class="rp-table"><thead><tr>
          <th>Дата</th><th>Категория</th><th>Способ</th><th>Кто</th><th>Заметка</th><th>Сумма</th>
        </tr></thead><tbody>
        ${items.map(e=>`<tr>
          <td>${e.created_at ? new Date(e.created_at).toLocaleDateString('ru-RU') : ''}</td>
          <td>${rpEscape(e.category)}</td>
          <td>${e.payment_method === 'cash' ? '💵 нал' : '💳 карта'}</td>
          <td>${rpEscape(e.person || '—')}</td>
          <td>${rpEscape(e.note || '')}</td>
          <td class="amt ${type}">${type==='income'?'+':'-'}${fmt(e.amount)}</td>
        </tr>`).join('')}
        </tbody></table>`;
    }
    function catRows(byCat, total, type){
      if(!byCat.length) return `<div class="rp-empty">нет данных</div>`;
      return `<table class="rp-cat-table"><tbody>
        ${byCat.map(([cat,amt])=>`<tr>
          <td>${rpEscape(cat)}</td>
          <td class="amt">${fmt(amt)} <span style="color:#999;font-weight:400;">(${total?Math.round(amt/total*100):0}%)</span></td>
        </tr>`).join('')}
        </tbody></table>`;
    }

    return `
      <div class="rp-wrap">
        <div class="rp-title">Отчёт по бюджету</div>
        <div class="rp-sub">${monthLbl} · сформировано ${new Date().toLocaleDateString('ru-RU')} в ${new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</div>

        <div class="rp-totals">
          <div class="rp-total-box income"><div class="lbl">Доходы</div><div class="val">${fmt(incomeTotal)}</div></div>
          <div class="rp-total-box expense"><div class="lbl">Расходы</div><div class="val">${fmt(expenseTotal)}</div></div>
          <div class="rp-total-box balance"><div class="lbl">Баланс за месяц</div><div class="val ${balance>=0?'pos':'neg'}">${balance>=0?'+':''}${fmt(balance)}</div></div>
        </div>

        <div class="rp-section-title">Сводка по категориям — доходы</div>
        ${catRows(incomeByCat, incomeTotal, 'income')}

        <div class="rp-section-title">Сводка по категориям — расходы</div>
        ${catRows(expenseByCat, expenseTotal, 'expense')}

        <div class="rp-section-title">Операции — доходы (${incomeItems.length})</div>
        ${opRows(incomeItems, 'income')}

        <div class="rp-section-title">Операции — расходы (${expenseItems.length})</div>
        ${opRows(expenseItems, 'expense')}

        <div class="rp-footer">Переводы между наличными и картой в отчёт не включены — это не доход и не расход, а перемещение внутри своих средств.</div>
      </div>`;
  }

  function openMonthReport(){
    $('#reportPrint').innerHTML = buildMonthReportHtml();
    window.print();
  }

  const exportReportBtnEl = $('#exportReportBtn');
  if(exportReportBtnEl) exportReportBtnEl.addEventListener('click', openMonthReport);

  $('#prevMonth').addEventListener('click', async (ev)=>{
    await withBusy(ev.currentTarget, async ()=>{
      current.setMonth(current.getMonth()-1);
      await loadMonth(); await ensureOpeningBalance(); renderAll();
      if($('#panel-budget').classList.contains('active')) await ensureBudgetLoaded();
      if($('#panel-trends').classList.contains('active')) await ensureTrendsLoaded();
    });
  });
  $('#nextMonth').addEventListener('click', async (ev)=>{
    await withBusy(ev.currentTarget, async ()=>{
      current.setMonth(current.getMonth()+1);
      await loadMonth(); await ensureOpeningBalance(); renderAll();
      if($('#panel-budget').classList.contains('active')) await ensureBudgetLoaded();
      if($('#panel-trends').classList.contains('active')) await ensureTrendsLoaded();
    });
  });

  let clockTimer = null;
  function updateClock(){
    const now = new Date();
    const fmtDate = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow', day:'2-digit', month:'2-digit'}).format(now);
    const fmtTime = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow', hour:'2-digit', minute:'2-digit'}).format(now);
    $('#mskClock').textContent = `Мск ${fmtTime} · ${fmtDate}`;
  }

  async function boot(){
    $('#loading').style.display = 'block';
    $('#content').style.display = 'none';
    ccLoaded = false; creditCards = []; creditCharges = []; editingCardId = null; ccOwnerActive = null;
    trendLoadedMonth = null; trendEntries = []; trendEntriesAll = []; trendAllLoaded = false;
    budgetPlansMonthLoaded = null; budgetPlans = {};
    dayFilter = null; $('#dayFilterInput').value = ''; $('#dayFilterClear').style.display = 'none'; $('#dayFilterPlaceholder').style.display = 'block';
    await loadSettings();
    await loadMonth();
    await ensureOpeningBalance();
    subscribeRealtime();
    populateCategorySelects();
    renderAll();
    $('#loading').style.display = 'none';
    $('#content').style.display = 'block';
    if(marketsTimer) clearInterval(marketsTimer);
    marketsTimer = setInterval(()=>{
      if($('#panel-markets').classList.contains('active')) fetchMarkets();
    }, 60000);
    updateClock();
    if(clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(updateClock, 1000);
  }

  sb.auth.getSession().then(({data:{session}})=>{
    if(!session){ $('#authScreen').style.display = 'block'; }
  });
})();
