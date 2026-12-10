/* ============================================================
   喵汪星球 · 增强补丁  v1
   ------------------------------------------------------------
   ① 记住登录态：关掉网页 / 重启设备后自动登录，不用反复输密码
   ② 新增「宠物档案」：体重记录(含趋势图) / 开支记账 / 疫苗驱虫提醒
   ------------------------------------------------------------
   安装：把本文件传到 petdiary 仓库，
        在 index.html 的 </body> 前加一行：
        <script src="petdiary-patch.js"></script>
   ============================================================ */
(function () {
  'use strict';

  /* ---------- 基础工具（复用主程序逻辑，避免依赖） ---------- */
  function getData(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function setData(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; }
  function toast(msg, type) {
    var w = document.getElementById('toastWrap');
    if (!w) { w = document.createElement('div'); w.id = 'toastWrap'; document.body.appendChild(w); }
    var d = document.createElement('div');
    d.className = 'toast' + (type ? ' ' + type : '');
    d.textContent = msg; w.appendChild(d);
    setTimeout(function () { d.style.transition = '.3s'; d.style.opacity = '0'; setTimeout(function () { d.remove(); }, 300); }, 2200);
  }
  function avatarHTML(a) {
    if (a && (a.indexOf('data:') === 0 || a.indexOf('http') === 0))
      return '<img src="' + a + '" alt="" style="width:100%;height:100%;object-fit:cover">';
    return esc(a || '🐾');
  }

  /* ============================================================
     ① 记住登录态
     ============================================================ */
  var REMEMBER_KEY = 'petRemember';   // { user:'豆豆妈', ts:123 }
  var LASTUSER_KEY = 'petLastUser';

  function remember(u) {
    setData(REMEMBER_KEY, { user: u, ts: Date.now() });
    try { sessionStorage.setItem(LASTUSER_KEY, u); } catch (e) {}
  }
  function getRemembered() { var r = getData(REMEMBER_KEY, null); return r && r.user ? r.user : null; }
  function forget() { try { localStorage.removeItem(REMEMBER_KEY); sessionStorage.removeItem(LASTUSER_KEY); } catch (e) {} }

  // 拦截“退出”：不再清空记忆，只切回登录页并预填账号
  function patchLogout() {
    if (typeof window.logout !== 'function') return;
    var raw = window.logout.toString();
    if (raw.indexOf('__patched') >= 0) return;
    window.logout = function () {
      /*__patched*/
      var u = window.currentUser || '';
      try {
        if (tipInterval) { clearInterval(tipInterval); }
      } catch (e) {}
      window.currentUser = null;
      var ma = document.getElementById('mainApp'), lp = document.getElementById('loginPage');
      if (ma) ma.style.display = 'none';
      if (lp) lp.style.display = 'flex';
      var inp = document.getElementById('loginUser');
      if (inp) inp.value = u || getRemembered() || '';
      var p = document.getElementById('loginPass');
      if (p) p.value = '';
    };
  }

  // 自动登录：打开页面若记住过账号，直接进
  function tryAutoLogin() {
    var u = getRemembered();
    if (!u) return false;
    var us = getData('users', {});
    if (!us[u]) { forget(); return false; }
    if (typeof window.handleLogin !== 'function') return false;
    var pass = document.getElementById('loginPass');
    if (pass) pass.value = us[u].password || '';
    window.handleLogin();
    return true;
  }

  // 登录成功后写入记忆（包一层）
  function patchHandleLogin() {
    if (typeof window.handleLogin !== 'function') return;
    var orig = window.handleLogin;
    if (orig.toString().indexOf('__patched') >= 0) return;
    window.handleLogin = function () {
      /*__patched*/
      var r = orig.apply(this, arguments);
      var u = window.currentUser;
      if (u) remember(u);
      return r;
    };
  }

  /* ============================================================
     ② 宠物档案
     ============================================================ */
  var FILE_KEY = 'petFiles';           // { 用户名: {weights:[],expenses:[],vaccines:[]} }
  var EXP_CATS = [
    { k: 'food', n: '🍚 粮食', c: '#FF8FB1' },
    { k: 'snack', n: '🍖 零食', c: '#FFD66B' },
    { k: 'supply', n: '🧴 用品', c: '#7ED9C6' },
    { k: 'medical', n: '🏥 医疗', c: '#B79CFF' },
    { k: 'beauty', n: '✂️ 美容', c: '#FFA06B' },
    { k: 'other', n: '📦 其他', c: '#A29399' }
  ];
  var VAC_TYPES = ['💉 猫三联', '💉 犬六联', '🦠 狂犬疫苗', '🪱 体内驱虫', '🪱 体外驱虫', '🐱 猫白血病', '📋 体检', '📝 其他'];

  function getFile() {
    var all = getData(FILE_KEY, {});
    var u = window.currentUser || '_guest';
    if (!all[u]) all[u] = { weights: [], expenses: [], vaccines: [] };
    all[u].weights = all[u].weights || [];
    all[u].expenses = all[u].expenses || [];
    all[u].vaccines = all[u].vaccines || [];
    return { all: all, f: all[u], u: u };
  }
  function saveFile(f) { var o = getFile(); o.all[o.u] = f; setData(FILE_KEY, o.all); }

  var curTab = 'weight';

  function openPetFile() {
    var m = document.getElementById('petFileModal');
    if (!m) { buildModal(); m = document.getElementById('petFileModal'); }
    curTab = 'weight';
    m.style.display = 'flex';
    renderFile();
  }
  function closePetFile() { var m = document.getElementById('petFileModal'); if (m) m.style.display = 'none'; }

  function buildModal() {
    var m = document.createElement('div');
    m.id = 'petFileModal';
    m.className = 'modal-overlay';
    m.style.display = 'none';
    m.onclick = function (e) { if (e.target === m) closePetFile(); };
    m.innerHTML =
      '<div class="modal-box" style="max-width:520px;max-height:86vh;display:flex;flex-direction:column;padding:20px 18px 14px">' +
        '<h2 style="font-size:19px;margin-bottom:10px">🐾 宠物档案</h2>' +
        '<div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap" id="pfTabs"></div>' +
        '<div id="pfBody" style="flex:1;overflow-y:auto;min-height:120px;max-height:56vh"></div>' +
        '<div style="display:flex;gap:8px;margin-top:12px">' +
          '<button class="btn-cancel" style="flex:1;padding:10px;border-radius:14px" onclick="closePetFile()">关闭</button>' +
          '<button class="btn-confirm" style="flex:2;padding:10px;border-radius:14px" id="pfAddBtn">➕ 添加记录</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);

    var st = document.createElement('style');
    st.textContent =
      '.pf-tab{padding:6px 13px;border-radius:14px;font-size:13px;background:#FFF6F8;color:#A29399;border:1px solid #F7E1E8;cursor:pointer}' +
      '.pf-tab.on{background:linear-gradient(90deg,#FF8FB1,#F5638F);color:#fff;border-color:transparent;font-weight:600}' +
      '.pf-row{display:flex;align-items:center;gap:9px;padding:10px 0;border-bottom:1px solid #FBEFF3;font-size:14px}' +
      '.pf-row:last-child{border-bottom:none}' +
      '.pf-num{font-size:18px;font-weight:800;color:#F5638F}' +
      '.pf-del{color:#C9BCC1;font-size:12px;cursor:pointer;margin-left:auto}' +
      '.pf-lab{font-size:12px;color:#A29399}' +
      '.pf-card{background:#FFF9FB;border:1px solid #FBEFF3;border-radius:14px;padding:11px;margin-bottom:9px}' +
      '.pf-warn{background:#FFE8EF;color:#F5638F;font-weight:600}' +
      '.pf-ok{background:#E7F8F2;color:#2FA98C}' +
      '.pf-in{width:100%;padding:10px 12px;border-radius:12px;background:#FFF3F6;font-size:14px;margin-top:4px;margin-bottom:9px;border:none;outline:none}' +
      'svg.pf-chart{width:100%;height:150px;display:block}';
    document.head.appendChild(st);
  }

  function renderFile() {
    var tabs = [
      { k: 'weight', n: '⚖️ 体重' },
      { k: 'expense', n: '💰 开支' },
      { k: 'vaccine', n: '💉 疫苗' }
    ];
    document.getElementById('pfTabs').innerHTML = tabs.map(function (t) {
      return '<button class="pf-tab ' + (curTab === t.k ? 'on' : '') + '" onclick="__pfTab(\'' + t.k + '\')">' + t.n + '</button>';
    }).join('');
    var b = document.getElementById('pfBody');
    if (curTab === 'weight') b.innerHTML = viewWeight();
    else if (curTab === 'expense') b.innerHTML = viewExpense();
    else b.innerHTML = viewVaccine();
    var btn = document.getElementById('pfAddBtn');
    if (btn) btn.textContent = curTab === 'weight' ? '➕ 记录体重' : (curTab === 'expense' ? '➕ 记一笔' : '➕ 添加接种');
  }

  /* ---- 体重 ---- */
  function viewWeight() {
    var f = getFile().f;
    var list = f.weights.slice().sort(function (a, b) { return b.date.localeCompare(a.date); });
    var h = '';
    if (list.length) {
      var last = list[0], first = list[list.length - 1];
      var diff = (parseFloat(last.kg) - parseFloat(first.kg)).toFixed(2);
      var arrow = diff > 0 ? '📈 涨了' : (diff < 0 ? '📉 轻了' : '➖ 持平');
      h += '<div class="pf-card" style="text-align:center">' +
             '<div class="pf-num">' + esc(last.kg) + ' <span style="font-size:12px;color:#A29399">kg</span></div>' +
             '<div class="pf-lab">最近一次 · ' + esc(last.date) + '</div>' +
             '<div style="font-size:12px;margin-top:5px">' + arrow + ' ' + Math.abs(diff) + ' kg（共 ' + list.length + ' 条）</div>' +
           '</div>';
      h += chartSVG(list.slice().reverse());
    }
    h += '<div style="margin-top:10px">';
    if (!list.length) h += '<div style="text-align:center;padding:22px 0;color:#A29399;font-size:13px">还没有体重记录，称一下毛孩子吧 ⚖️</div>';
    h += list.map(function (r) {
      return '<div class="pf-row"><span style="font-size:17px">⚖️</span>' +
        '<div><div><b>' + esc(r.kg) + '</b> <span class="pf-lab">kg</span></div>' +
        '<div class="pf-lab">' + esc(r.date) + (r.note ? ' · ' + esc(r.note) : '') + '</div></div>' +
        '<span class="pf-del" onclick="__pfDel(\'weights\',\'' + r.id + '\')">🗑️</span></div>';
    }).join('');
    h += '</div>';
    return h;
  }

  function chartSVG(list) {
    if (!list.length) return '';
    var pts = list.map(function (r) { return { d: r.date, v: parseFloat(r.kg) }; }).filter(function (p) { return !isNaN(p.v); });
    if (pts.length < 1) return '';
    var W = 320, H = 140, pl = 34, pr = 10, pt = 12, pb = 22;
    var vs = pts.map(function (p) { return p.v; });
    var mx = Math.max.apply(null, vs), mn = Math.min.apply(null, vs);
    if (mx === mn) { mx = mx + 0.5; mn = Math.max(0, mn - 0.5); }
    var pad = (mx - mn) * 0.15; mx += pad; mn = Math.max(0, mn - pad);
    function X(i) { return pts.length === 1 ? (pl + (W - pl - pr) / 2) : pl + i * (W - pl - pr) / (pts.length - 1); }
    function Y(v) { return pt + (mx - v) * (H - pt - pb) / (mx - mn); }
    var line = pts.map(function (p, i) { return X(i) + ',' + Y(p.v).toFixed(1); }).join(' ');
    var area = 'M' + X(0) + ',' + (H - pb) + ' L' + line.split(' ').join(' L') + ' L' + X(pts.length - 1) + ',' + (H - pb) + ' Z';
    var g = '';
    [0, 0.5, 1].forEach(function (t) {
      var v = mn + (mx - mn) * t, y = Y(v);
      g += '<line x1="' + pl + '" y1="' + y.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + y.toFixed(1) + '" stroke="#FBEFF3" stroke-width="1"/>' +
           '<text x="2" y="' + (y + 3).toFixed(1) + '" font-size="9" fill="#A29399">' + v.toFixed(1) + '</text>';
    });
    var dots = pts.map(function (p, i) {
      return '<circle cx="' + X(i) + '" cy="' + Y(p.v).toFixed(1) + '" r="3" fill="#F5638F"/>' +
        '<text x="' + X(i) + '" y="' + (Y(p.v) - 7).toFixed(1) + '" font-size="9" fill="#F5638F" text-anchor="middle">' + p.v + '</text>';
    }).join('');
    var lb = '';
    if (pts.length <= 4) {
      lb = pts.map(function (p, i) {
        return '<text x="' + X(i) + '" y="' + (H - 6) + '" font-size="8.5" fill="#A29399" text-anchor="middle">' + esc(p.d.slice(5)) + '</text>';
      }).join('');
    }
    return '<svg class="pf-chart" viewBox="0 0 ' + W + ' ' + H + '">' +
      '<defs><linearGradient id="pfGrad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#FF8FB1" stop-opacity="0.28"/><stop offset="100%" stop-color="#FF8FB1" stop-opacity="0"/>' +
      '</linearGradient></defs>' + g +
      '<path d="' + area + '" fill="url(#pfGrad)"/>' +
      '<polyline points="' + line + '" fill="none" stroke="#F5638F" stroke-width="2" stroke-linejoin="round"/>' +
      dots + lb + '</svg>';
  }

  /* ---- 开支 ---- */
  function viewExpense() {
    var f = getFile().f;
    var list = f.expenses.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    var now = new Date(), ym = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2);
    var total = 0, month = 0, byCat = {};
    list.forEach(function (r) {
      var v = parseFloat(r.amount) || 0;
      total += v;
      if ((r.date || '').indexOf(ym) === 0) month += v;
      byCat[r.cat] = (byCat[r.cat] || 0) + v;
    });
    var h = '';
    if (list.length) {
      h += '<div class="pf-card"><div style="display:flex;gap:16px;text-align:center">' +
        '<div style="flex:1"><div class="pf-num">¥' + month.toFixed(0) + '</div><div class="pf-lab">本月</div></div>' +
        '<div style="flex:1"><div class="pf-num" style="color:#7ED9C6">¥' + total.toFixed(0) + '</div><div class="pf-lab">累计</div></div>' +
        '<div style="flex:1"><div class="pf-num" style="color:#B79CFF">' + list.length + '</div><div class="pf-lab">笔数</div></div>' +
        '</div>';
      var mx = Math.max.apply(null, Object.keys(byCat).map(function (k) { return byCat[k]; })) || 1;
      h += '<div style="margin-top:10px">' + Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; }).map(function (k) {
        var c = EXP_CATS.filter(function (x) { return x.k === k; })[0] || { n: k, c: '#A29399' };
        return '<div style="display:flex;align-items:center;gap:7px;font-size:12px;margin:5px 0">' +
          '<span style="width:62px;flex-shrink:0">' + esc(c.n) + '</span>' +
          '<span style="flex:1;height:7px;background:#FBEFF3;border-radius:4px;overflow:hidden">' +
          '<i style="display:block;height:100%;width:' + (byCat[k] / mx * 100).toFixed(0) + '%;background:' + c.c + '"></i></span>' +
          '<span style="color:#A29399">' + byCat[k].toFixed(0) + '</span></div>';
      }).join('') + '</div></div>';
    }
    h += '<div style="margin-top:10px">';
    if (!list.length) h += '<div style="text-align:center;padding:22px 0;color:#A29399;font-size:13px">还没有开支记录，养娃花钱要有数 💰</div>';
    h += list.map(function (r) {
      var c = EXP_CATS.filter(function (x) { return x.k === r.cat; })[0] || { n: '📦 其他', c: '#A29399' };
      return '<div class="pf-row"><span style="font-size:16px">' + esc(c.n.slice(0, 2)) + '</span>' +
        '<div style="flex:1;min-width:0"><div><b>¥' + esc(r.amount) + '</b> <span class="pf-lab">' + esc(c.n.slice(2)) + '</span></div>' +
        '<div class="pf-lab">' + esc(r.date) + (r.note ? ' · ' + esc(r.note) : '') + '</div></div>' +
        '<span class="pf-del" onclick="__pfDel(\'expenses\',\'' + r.id + '\')">🗑️</span></div>';
    }).join('');
    h += '</div>';
    return h;
  }

  /* ---- 疫苗 ---- */
  function daysTo(d) {
    if (!d) return null;
    var a = new Date(d + 'T00:00:00'), b = new Date(); b.setHours(0, 0, 0, 0);
    if (isNaN(a.getTime())) return null;
    return Math.round((a - b) / 86400000);
  }
  function viewVaccine() {
    var f = getFile().f;
    var list = f.vaccines.slice().sort(function (a, b) {
      var x = a.next || '9999', y = b.next || '9999';
      return x.localeCompare(y);
    });
    var h = '';
    var soon = list.filter(function (r) { var d = daysTo(r.next); return d !== null && d <= 30; });
    if (soon.length) {
      h += '<div class="pf-card pf-warn">⏰ ' + soon.length + ' 项快到期：' +
        esc(soon.map(function (r) { return r.name + (daysTo(r.next) === 0 ? '(今天)' : '(' + daysTo(r.next) + '天)'); }).join('、')) + '</div>';
    } else if (list.length) {
      h += '<div class="pf-card pf-ok" style="text-align:center">✅ 近 30 天没有待办，毛孩子很安全</div>';
    }
    h += '<div style="margin-top:10px">';
    if (!list.length) h += '<div style="text-align:center;padding:22px 0;color:#A29399;font-size:13px">还没有接种记录，记下来不怕忘 💉</div>';
    h += list.map(function (r) {
      var d = daysTo(r.next);
      var st = '';
      if (d !== null) {
        if (d < 0) st = '<span class="pf-lab" style="color:#F5638F">已过期 ' + Math.abs(d) + ' 天</span>';
        else if (d === 0) st = '<span class="pf-lab" style="color:#F5638F;font-weight:600">今天到期</span>';
        else if (d <= 30) st = '<span class="pf-lab" style="color:#F5A623;font-weight:600">还有 ' + d + ' 天</span>';
        else st = '<span class="pf-lab">还有 ' + d + ' 天</span>';
      }
      return '<div class="pf-row"><span style="font-size:16px">💉</span>' +
        '<div style="flex:1;min-width:0"><div><b>' + esc(r.name) + '</b></div>' +
        '<div class="pf-lab">接种 ' + esc(r.date || '-') + (r.place ? ' · ' + esc(r.place) : '') + '</div>' +
        '<div class="pf-lab">下次 ' + esc(r.next || '未设置') + ' ' + st + '</div></div>' +
        '<span class="pf-del" onclick="__pfDel(\'vaccines\',\'' + r.id + '\')">🗑️</span></div>';
    }).join('');
    h += '</div>';
    return h;
  }

  /* ---- 新增记录表单 ---- */
  function addRecord() {
    if (curTab === 'weight') {
      showForm('⚖️ 记录体重',
        '<div class="pf-lab">体重（kg）</div><input class="pf-in" id="pf_f1" type="number" step="0.01" min="0" max="100" placeholder="如 4.25">' +
        '<div class="pf-lab">日期</div><input class="pf-in" id="pf_f2" type="date">' +
        '<div class="pf-lab">备注（选填）</div><input class="pf-in" id="pf_f3" placeholder="如 绝育后复查">' +
        '<div class="tip-line" style="font-size:12px;color:#A29399;background:#FFF6F8;padding:8px;border-radius:10px">💡 建议固定时间称（如早起喂食前），数据更准。</div>',
        function () {
          var kg = parseFloat(document.getElementById('pf_f1').value);
          var d = document.getElementById('pf_f2').value;
          if (!kg || kg <= 0) { toast('请填写有效体重', 'err'); return false; }
          if (!d) { toast('请选择日期', 'err'); return false; }
          var o = getFile(), f = o.f;
          f.weights.push({ id: genId(), kg: kg.toFixed(2), date: d, note: (document.getElementById('pf_f3').value || '').trim() });
          saveFile(f); toast('体重已记录', 'ok'); return true;
        });
    } else if (curTab === 'expense') {
      showForm('💰 记一笔',
        '<div class="pf-lab">金额（元）</div><input class="pf-in" id="pf_f1" type="number" step="0.01" min="0" placeholder="如 128">' +
        '<div class="pf-lab">分类</div><select class="pf-in" id="pf_f2">' +
          EXP_CATS.map(function (c) { return '<option value="' + c.k + '">' + c.n + '</option>'; }).join('') + '</select>' +
        '<div class="pf-lab">日期</div><input class="pf-in" id="pf_f3" type="date">' +
        '<div class="pf-lab">说明（选填）</div><input class="pf-in" id="pf_f4" placeholder="如 买了两袋猫粮">',
        function () {
          var a = parseFloat(document.getElementById('pf_f1').value);
          var d = document.getElementById('pf_f3').value;
          if (!a || a <= 0) { toast('请填写有效金额', 'err'); return false; }
          if (!d) { toast('请选择日期', 'err'); return false; }
          var o = getFile(), f = o.f;
          f.expenses.push({ id: genId(), amount: a.toFixed(2), cat: document.getElementById('pf_f2').value, date: d, note: (document.getElementById('pf_f4').value || '').trim() });
          saveFile(f); toast('已记账', 'ok'); return true;
        });
    } else {
      showForm('💉 添加接种记录',
        '<div class="pf-lab">项目</div><select class="pf-in" id="pf_f1">' +
          VAC_TYPES.map(function (n) { return '<option>' + n + '</option>'; }).join('') + '</select>' +
        '<div class="pf-lab">接种日期</div><input class="pf-in" id="pf_f2" type="date">' +
        '<div class="pf-lab">下次日期（选填，用于提醒）</div><input class="pf-in" id="pf_f3" type="date">' +
        '<div class="pf-lab">地点/医院（选填）</div><input class="pf-in" id="pf_f4" placeholder="如 宠爱医院">',
        function () {
          var d = document.getElementById('pf_f2').value;
          if (!d) { toast('请选择接种日期', 'err'); return false; }
          var o = getFile(), f = o.f;
          f.vaccines.push({
            id: genId(), name: document.getElementById('pf_f1').value.replace(/^[^\s]+\s*/, ''),
            date: d, next: document.getElementById('pf_f3').value, place: (document.getElementById('pf_f4').value || '').trim()
          });
          saveFile(f); toast('已添加', 'ok'); return true;
        });
    }
  }

  function showForm(title, inner, onOk) {
    var old = document.getElementById('pfFormModal');
    if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'pfFormModal'; m.className = 'modal-overlay'; m.style.display = 'flex';
    m.innerHTML = '<div class="modal-box" style="max-width:400px">' +
      '<h2 style="font-size:18px;margin-bottom:8px">' + title + '</h2>' + inner +
      '<div class="btn-row"><button class="btn-cancel" id="pf_cancel">取消</button>' +
      '<button class="btn-confirm" id="pf_ok">保存</button></div></div>';
    document.body.appendChild(m);
    m.onclick = function (e) { if (e.target === m) m.remove(); };
    document.getElementById('pf_cancel').onclick = function () { m.remove(); };
    document.getElementById('pf_ok').onclick = function () {
      if (onOk() !== false) { m.remove(); renderFile(); }
    };
    var t = document.getElementById('pf_f2') || document.getElementById('pf_f1');
    if (t && t.type === 'date' && !t.value) t.value = new Date().toISOString().slice(0, 10);
    var d3 = document.getElementById('pf_f3');
    if (d3 && d3.type === 'date' && !d3.value && curTab === 'expense') d3.value = new Date().toISOString().slice(0, 10);
  }

  function delRec(type, id) {
    if (!confirm('确定删除这条记录吗？')) return;
    var o = getFile(), f = o.f;
    f[type] = f[type].filter(function (r) { return r.id !== id; });
    saveFile(f); renderFile(); toast('已删除');
  }

  /* ---- 暴露全局（供 inline onclick 调用） ---- */
  window.openPetFile = openPetFile;
  window.closePetFile = closePetFile;
  window.__pfTab = function (k) { curTab = k; renderFile(); };
  window.__pfAdd = addRecord;
  window.__pfDel = function (t, id) { delRec(t, id); };

  /* ============================================================
     注入入口：菜单项 + 按钮绑定
     ============================================================ */
  function injectMenu() {
    var menus = document.querySelectorAll('.me-menu');
    if (!menus.length) return false;
    if (document.getElementById('pfMenuItem')) return true;
    var target = menus[menus.length - 1];
    var row = document.createElement('div');
    row.className = 'row'; row.id = 'pfMenuItem';
    row.setAttribute('onclick', 'openPetFile()');
    row.innerHTML = '<span class="ico">🐾</span> 宠物档案<span class="val">体重/开支/疫苗</span><span class="arrow">›</span>';
    var exitRow = target.querySelector('.row[onclick*="logout"]');
    if (exitRow) target.insertBefore(row, exitRow); else target.appendChild(row);
    return true;
  }

  function bindAddBtn() {
    var b = document.getElementById('pfAddBtn');
    if (b && !b.dataset.bound) { b.dataset.bound = '1'; b.onclick = function () { addRecord(); }; }
  }

  function boot() {
    patchHandleLogin();
    patchLogout();
    var tried = false;
    function start() {
      var lp = document.getElementById('loginPage'), ma = document.getElementById('mainApp');
      if (!lp || !ma) return false;
      if (!tried) { tried = true; if (tryAutoLogin()) return true; }
      injectMenu();
      bindAddBtn();
      return true;
    }
    if (!start()) {
      var n = 0, t = setInterval(function () {
        n++;
        if (start() || n > 40) clearInterval(t);
      }, 200);
    }
    // 切换 tab 后菜单重建，补一次注入
    var mo = new MutationObserver(function () { injectMenu(); bindAddBtn(); });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
