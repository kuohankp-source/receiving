/* X 專案：三店點貨系統 前端（第 1 階段） */
(function () {
  'use strict';

  const CFG = window.X_CONFIG || {};
  const LS = {
    get: function (k) { try { return localStorage.getItem('x_' + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('x_' + k, v); } catch (e) { /* 無痕模式等 */ } },
    del: function (k) { try { localStorage.removeItem('x_' + k); } catch (e) { /* 忽略 */ } }
  };

  const state = {
    boot: null,
    store: LS.get('store') || '',
    staff: null,          // { code, name, role }
    staffAt: 0,
    busy: false
  };

  // ── 小工具 ──

  function $(sel) { return document.querySelector(sel); }

  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'onTap') onTap(el, v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /**
   * 裝置登記沿用店面知識系統（同在 kuohankp-source.github.io，瀏覽器共用 localStorage）。
   * 鍵名與格式要和知識系統一致：值是 JSON 字串。
   */
  const SHARED = { token: 'sanada_device_token', info: 'sanada_device_info' };
  const Shared = {
    get: function (k) { try { const v = localStorage.getItem(k); return v == null ? '' : JSON.parse(v); } catch (e) { return ''; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 無痕模式等 */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* 忽略 */ } }
  };
  function deviceToken() { return String(Shared.get(SHARED.token) || ''); }
  function forgetDevice() { Shared.del(SHARED.token); Shared.del(SHARED.info); }

  /**
   * 防誤觸點擊：放開時手指移動 < 10px、按壓 < 1.2 秒才算點擊；
   * 捲動清單時不會觸發。
   */
  function onTap(el, fn) {
    let sx = 0, sy = 0, st = 0, moved = false, active = false;
    el.addEventListener('pointerdown', function (e) {
      active = true; moved = false; sx = e.clientX; sy = e.clientY; st = Date.now();
    });
    el.addEventListener('pointermove', function (e) {
      if (active && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) moved = true;
    });
    el.addEventListener('pointercancel', function () { active = false; });
    el.addEventListener('click', function (e) {
      // 鍵盤操作（無 pointer 事件）也能用
      if (!active && e.detail === 0) { fn(e); return; }
      if (!active) return;
      active = false;
      if (moved || Date.now() - st > 1200 || el.disabled) return;
      fn(e);
    });
  }

  function toast(msg, ok) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = ok ? 'ok' : '';
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, ok ? 2500 : 5000);
  }

  // ── API ──

  function api(action, payload, extra) {
    if (!CFG.API_URL || CFG.API_URL.indexOf('http') !== 0) {
      return Promise.reject(new Error('尚未設定系統網址（config.js）'));
    }
    const body = Object.assign({
      action: action,
      deviceToken: deviceToken(),
      store: state.store,
      staff: state.staff ? state.staff.code : '',
      payload: payload || {}
    }, extra || {});
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok) throw new Error('連線失敗（' + r.status + '）');
      return r.json();
    }).then(function (res) {
      if (!res.ok) {
        const err = new Error(res.error || '發生錯誤');
        err.code = res.code;
        throw err;
      }
      return res;
    });
  }

  // ── 人員 ──

  function staffValid() {
    if (!state.staff) return false;
    const idle = (state.boot && state.boot.system.staff_idle_minutes) || 20;
    return Date.now() - state.staffAt < idle * 60 * 1000;
  }

  function touchStaff() { state.staffAt = Date.now(); }

  function renderStaffChip() {
    const chip = $('#top-staff');
    chip.textContent = staffValid() ? state.staff.code + ' ' + state.staff.name : '選擇人員';
  }

  function pickStaff() {
    return new Promise(function (resolve) {
      const list = (state.boot && state.boot.staff) || [];
      const grid = h('div', { class: 'staff-grid' }, list.map(function (s) {
        return h('button', {
          class: 'btn', type: 'button',
          onTap: function () {
            state.staff = s; touchStaff(); renderStaffChip(); close(); resolve(s);
          }
        }, [h('span', { class: 'code', text: s.code }), h('span', { text: s.name })]);
      }));
      const close = modal([
        h('h3', { text: '現在是誰在操作？' }),
        grid,
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); resolve(null); } }, ['取消'])
        ])
      ]);
    });
  }

  function ensureStaff() {
    if (staffValid()) { touchStaff(); return Promise.resolve(state.staff); }
    return pickStaff();
  }

  // ── 對話框 ──

  function modal(children) {
    const root = $('#modal-root');
    const backdrop = h('div', { class: 'backdrop' }, [h('div', { class: 'sheet', role: 'dialog' }, children)]);
    root.appendChild(backdrop);
    return function close() { if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); };
  }

  /**
   * 送出前的確認畫面。
   * opts: { title, lines[], confirmText, danger, needReason }
   * 確認鍵開啟後 0.6 秒才能按，避免前一個點擊連帶誤觸。
   */
  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      const reasonInput = opts.needReason ? h('input', { type: 'text', placeholder: '請填原因（必填）' }) : null;
      const okBtn = h('button', {
        class: 'btn primary' + (opts.danger ? ' danger solid' : ''), type: 'button', disabled: true,
        onTap: function () {
          const reason = reasonInput ? reasonInput.value.trim() : '';
          if (reasonInput && !reason) { reasonInput.focus(); toast('請填原因'); return; }
          close(); resolve({ ok: true, reason: reason });
        }
      }, [opts.confirmText || '確認送出']);
      const close = modal([
        h('h3', { text: opts.title || '確認送出' }),
        h('ul', {}, (opts.lines || []).map(function (l) { return h('li', { text: l }); })),
        reasonInput ? h('label', { text: '原因' }) : null,
        reasonInput,
        h('div', { class: 'who', text: '操作人員：' + state.staff.code + ' ' + state.staff.name }),
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); resolve({ ok: false }); } }, ['取消']),
          okBtn
        ])
      ]);
      setTimeout(function () { okBtn.disabled = false; }, 600);
    });
  }

  // ── 復原提示 ──

  let snackTimer = null;

  function showUndo(message, undoInfo, onUndone) {
    const bar = $('#snackbar');
    clearInterval(snackTimer);
    if (!undoInfo || !undoInfo.log_id) { toast(message, true); return; }
    const deadline = Date.now() + (undoInfo.undo_seconds || 10) * 1000;
    const label = h('span', { text: message });
    const btn = h('button', { class: 'undo', type: 'button' }, ['復原']);
    bar.innerHTML = '';
    bar.appendChild(label);
    bar.appendChild(btn);
    bar.hidden = false;

    function tick() {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 0) { clearInterval(snackTimer); bar.hidden = true; return; }
      btn.textContent = '復原（' + left + '）';
    }
    tick();
    snackTimer = setInterval(tick, 250);

    onTap(btn, function () {
      if (btn.disabled) return;
      btn.disabled = true;
      clearInterval(snackTimer);
      api('undo', { log_id: undoInfo.log_id }, { requestId: uuid() })
        .then(function (res) {
          bar.hidden = true;
          toast(res.message || '已復原', true);
          if (onUndone) onUndone();
        })
        .catch(function (err) { bar.hidden = true; toast(err.message); });
    });
  }

  /**
   * 統一的寫入流程：確認人員 → 確認畫面 → 送出（鎖按鈕、請求 ID）→ 復原提示。
   * 網路失敗時同一個請求 ID 可以安全重送（後端會擋重複）。
   */
  function runWrite(opts) {
    // quick：逐筆勾選這類小動作（SPEC §2.1 未列入確認畫面），不跳確認畫面、不鎖整個畫面，仍有人員確認與復原
    if (state.busy && !opts.quick) return Promise.resolve(null);
    return ensureStaff().then(function (staff) {
      if (!staff) return null;
      const ask = opts.quick ? Promise.resolve({ ok: true, reason: '' }) : confirmDialog(opts.confirm);
      return ask.then(function (c) {
        if (!c.ok) return null;
        const payload = Object.assign({}, opts.payload, c.reason ? { reason: c.reason } : {});
        const requestId = uuid();
        if (!opts.quick) state.busy = true;
        if (opts.button) opts.button.disabled = true;

        function send() {
          return api(opts.action, payload, { requestId: requestId })
            .then(function (res) {
              showUndo(res.message || '已完成', res.undo, opts.onUndone);
              return res;
            })
            .catch(function (err) {
              if (err.code) { toast(err.message); return null; }  // 後端回覆的錯誤，不重送
              return confirmDialog({
                title: '連線失敗',
                lines: ['資料可能還沒送出：' + err.message, '按「再試一次」不會重複寫入。'],
                confirmText: '再試一次'
              }).then(function (again) { return again.ok ? send() : null; });
            });
        }
        return send().finally(function () {
          if (!opts.quick) state.busy = false;
          if (opts.button) opts.button.disabled = false;
        });
      });
    });
  }

  // ── 畫面 ──

  function setMain(children) {
    const main = $('#app');
    main.innerHTML = '';
    children.forEach(function (c) { if (c) main.appendChild(c); });
    window.scrollTo(0, 0);
  }

  function features() {
    if (!staffValid() || !state.boot) return [];
    return state.boot.permissions[state.staff.role] || [];
  }

  function viewBind(errMsg) {
    $('#top-store').textContent = CFG.APP_NAME || '點貨系統';
    const codeInput = h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', placeholder: '裝置碼' });
    const btn = h('button', { class: 'btn primary block', type: 'button' }, ['登記這台裝置']);
    onTap(btn, function () {
      const code = codeInput.value.trim().toUpperCase();
      if (code.length < 4) { toast('請輸入完整的裝置碼'); return; }
      btn.disabled = true;
      api('register', {}, { deviceCode: code }).then(function (res) {
        Shared.set(SHARED.token, res.deviceToken);
        Shared.set(SHARED.info, res.deviceInfo);
        state.boot = res;
        route();
      }).catch(function (err) {
        btn.disabled = false;
        toast(err.message);
      });
    });
    setMain([
      h('div', { class: 'card' }, [
        h('h2', { text: '第一次使用：登記裝置' }),
        h('p', { class: 'muted', text: '請輸入這台手機或平板的裝置碼（和知識系統用的是同一組）。在知識系統登記過的裝置不用再輸入。一組裝置碼只能登記一台裝置。' }),
        errMsg ? h('p', { style: 'color:#b3261e', text: errMsg }) : null,
        h('label', { text: '裝置碼' }),
        codeInput,
        h('div', { style: 'height:14px' }),
        btn
      ])
    ]);
  }

  function viewPickStore() {
    setMain([
      h('div', { class: 'card' }, [
        h('h2', { text: '要看哪一家店？' }),
        h('div', { class: 'grid' }, Object.keys(state.boot.stores).map(function (k) {
          return h('button', {
            class: 'tile', type: 'button',
            onTap: function () { state.store = k; LS.set('store', k); location.hash = '#home'; route(); }
          }, [state.boot.stores[k]]);
        }))
      ])
    ]);
  }

  function header() {
    const b = state.boot;
    const storeName = b.stores[state.store] || '';
    $('#top-store').textContent = storeName + (b.device.store === 'ALL' ? ' ▾' : '');
    renderStaffChip();
  }

  function viewHome() {
    header();
    const f = features();
    const manager = state.boot.device.store === 'ALL' || f.indexOf('po_paste') >= 0;
    const go = function (hash) { return function () { location.hash = hash; }; };
    const mainNav = h('div', { class: 'nav' }, [
      h('button', { class: 'btn primary', type: 'button', onTap: go('#receive') }, ['點貨']),
      h('button', { class: 'btn primary', type: 'button', onTap: go('#check') }, ['核對'])
    ]);
    const managerNav = manager ? h('div', { class: 'nav' }, [
      h('button', { class: 'btn', type: 'button', onTap: go('#po-paste') }, ['店長：貼品項']),
      h('button', { class: 'btn', type: 'button', onTap: go('#po') }, ['店長：訂購批次'])
    ]) : null;
    const nav = h('div', { class: 'nav' }, [
      f.indexOf('system_test') >= 0 || !staffValid()
        ? h('button', { class: 'btn', type: 'button', onTap: go('#test') }, ['系統測試'])
        : null,
      f.indexOf('view_log') >= 0
        ? h('button', { class: 'btn', type: 'button', onTap: go('#log') }, ['操作紀錄'])
        : null
    ]);
    const grid = h('div', { class: 'grid' }, [h('p', { class: 'muted', text: '讀取待辦中…' })]);
    setMain([
      state.boot.system.test_mode ? h('p', {}, [h('span', { class: 'badge-test', text: '測試模式' })]) : null,
      mainNav,
      h('h2', { text: '今日待辦' }),
      grid,
      h('p', { class: 'muted', text: '分貨、收分貨在第 3 階段開放。' }),
      managerNav,
      nav
    ]);
    api('todo', {}).then(function (res) {
      grid.innerHTML = '';
      res.cards.forEach(function (c) {
        grid.appendChild(h('button', {
          class: 'tile', type: 'button', disabled: !c.go,
          onTap: c.go ? go('#' + c.go) : null
        }, [c.label, h('span', { class: 'count', text: c.count === null ? '－' : String(c.count) })]));
      });
    }).catch(function (err) { grid.innerHTML = ''; toast(err.message); });
  }

  function viewTest() {
    header();
    const input = h('input', { type: 'text', placeholder: '隨便輸入一段文字，例如：測試 1' });
    const addBtn = h('button', { class: 'btn primary', type: 'button' }, ['新增']);
    const list = h('div', { class: 'card' }, [h('p', { class: 'muted', text: '讀取中…' })]);

    function load() {
      api('test_list', {}).then(function (res) {
        list.innerHTML = '';
        if (!res.items.length) { list.appendChild(h('p', { class: 'muted', text: '目前沒有資料' })); return; }
        res.items.forEach(function (it) {
          list.appendChild(h('div', { class: 'list-item' }, [
            h('div', {}, [
              h('div', { text: it.note }),
              h('div', { class: 'muted', text: it.created_by + '・' + it.created_at })
            ]),
            h('button', {
              class: 'more-btn', type: 'button', 'aria-label': '更多',
              onTap: function () { moreMenu(it); }
            }, ['⋯'])
          ]));
        });
      }).catch(function (err) { toast(err.message); });
    }

    function moreMenu(it) {
      const close = modal([
        h('h3', { text: it.note }),
        h('p', { class: 'muted', text: '作廢後資料不會刪除，10 秒內可以復原。' }),
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); } }, ['返回']),
          h('button', {
            class: 'btn danger', type: 'button',
            onTap: function () {
              close();
              runWrite({
                action: 'test_void',
                payload: { test_id: it.test_id },
                confirm: { title: '確定要作廢？', lines: ['作廢：' + it.note], confirmText: '作廢', danger: true, needReason: true },
                onUndone: load
              }).then(function (res) { if (res) load(); });
            }
          }, ['作廢'])
        ])
      ]);
    }

    onTap(addBtn, function () {
      const note = input.value.trim();
      if (!note) { toast('請輸入內容'); input.focus(); return; }
      runWrite({
        action: 'test_create',
        button: addBtn,
        payload: { note: note },
        confirm: { title: '確認新增', lines: ['新增測試紀錄：' + note, '店別：' + state.boot.stores[state.store]] },
        onUndone: load
      }).then(function (res) { if (res) { input.value = ''; load(); } });
    });

    setMain([
      h('div', { class: 'nav' }, [
        h('button', { class: 'btn', type: 'button', onTap: function () { location.hash = '#home'; } }, ['← 回首頁'])
      ]),
      h('h2', { text: '系統測試' }),
      h('p', { class: 'muted', text: '用來確認：人員選擇、確認畫面、10 秒復原、作廢、連按不會重複寫入。' }),
      h('div', { class: 'card' }, [input, h('div', { style: 'height:12px' }), addBtn]),
      list
    ]);
    load();
  }

  function viewLog() {
    header();
    const box = h('div', { class: 'card' }, [h('p', { class: 'muted', text: '讀取中…' })]);
    setMain([
      h('div', { class: 'nav' }, [
        h('button', { class: 'btn', type: 'button', onTap: function () { location.hash = '#home'; } }, ['← 回首頁'])
      ]),
      h('h2', { text: '操作紀錄' }),
      box
    ]);
    ensureStaff().then(function (s) {
      if (!s) { location.hash = '#home'; return; }
      return api('log_list', { limit: 100 }).then(function (res) {
        box.innerHTML = '';
        if (!res.logs.length) { box.appendChild(h('p', { class: 'muted', text: '沒有紀錄' })); return; }
        res.logs.forEach(function (l) {
          box.appendChild(h('div', { class: 'list-item' }, [
            h('div', {}, [
              h('div', { text: l.at + '　' + l.staff + '　' + l.action + (l.undone ? '（已復原）' : '') }),
              h('div', { class: 'muted', text: l.target_table + '／' + l.target_id + '　' + l.after })
            ])
          ]));
        });
      });
    }).catch(function (err) { toast(err.message); });
  }

  // ── 第 2 階段：共用小元件 ──

  function backNav(hash, label) {
    return h('div', { class: 'nav' }, [
      h('button', { class: 'btn', type: 'button', onTap: function () { location.hash = hash; } }, [label || '← 回首頁'])
    ]);
  }

  function selectEl(options, value) {
    const s = h('select', {}, options.map(function (o) {
      const v = typeof o === 'string' ? o : o.value;
      const t = typeof o === 'string' ? o : o.text;
      return h('option', { value: v, selected: v === value ? true : null, text: t });
    }));
    return s;
  }

  /** 數量輸入：－／＋ 按鈕＋數字鍵盤 */
  function stepper(value, min) {
    const input = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', class: 'qty-input', value: String(value) });
    function set(v) { input.value = String(Math.max(min, v)); input.dispatchEvent(new Event('input')); }
    const minus = h('button', { class: 'btn step', type: 'button', onTap: function () { set((parseInt(input.value, 10) || 0) - 1); } }, ['－']);
    const plus = h('button', { class: 'btn step', type: 'button', onTap: function () { set((parseInt(input.value, 10) || 0) + 1); } }, ['＋']);
    return { el: h('div', { class: 'stepper' }, [minus, input, plus]), input: input, get: function () { return parseInt(input.value, 10); } };
  }

  function statusBadge(st) {
    const cls = { '點貨中': 'b-gray', '已勾實到': 'b-warn', '已登錄存貨本': 'b-blue', '已核對': 'b-ok' }[st] || 'b-gray';
    return h('span', { class: 'badge ' + cls, text: st });
  }

  function destText(code) {
    const d = (state.boot.lists.dests || []).filter(function (x) { return x.code === code; })[0];
    return d ? code + ' ' + d.label : code;
  }

  function itemText(it) {
    return [it.sku, it.model, it.name, it.color, it.size].filter(function (x) { return x !== '' && x !== null && x !== undefined; }).join(' ');
  }

  // ── 點貨（點貨單清單） ──

  function viewReceive() {
    header();
    const box = h('div', {}, [h('p', { class: 'muted', text: '讀取中…' })]);
    setMain([backNav('#home'), h('h2', { text: '點貨' }), box]);

    api('receipt_list', {}).then(function (res) {
      box.innerHTML = '';
      const pv = h('div', { class: 'card' }, [h('h3', { text: '待點貨（店長已顯示的品項）' })]);
      if (!res.pendingVendors.length) pv.appendChild(h('p', { class: 'muted', text: '目前沒有待點貨的品項' }));
      res.pendingVendors.forEach(function (v) {
        pv.appendChild(h('button', {
          class: 'list-btn', type: 'button', onTap: function () { createReceipt(v.vendor); }
        }, [h('span', { class: 'strong', text: v.vendor }), h('span', { class: 'muted', text: v.lines + ' 列・待到 ' + v.qty + ' 件　＋建立點貨單' })]));
      });
      pv.appendChild(h('div', { style: 'height:10px' }));
      pv.appendChild(h('button', { class: 'btn primary block', type: 'button', onTap: function () { createReceipt(''); } }, ['＋ 建立點貨單']));
      box.appendChild(pv);

      const op = h('div', { class: 'card' }, [h('h3', { text: '進行中的點貨單' })]);
      if (!res.open.length) op.appendChild(h('p', { class: 'muted', text: '沒有' }));
      res.open.forEach(function (r) { op.appendChild(receiptRow(r)); });
      box.appendChild(op);

      if (res.done.length) {
        const dn = h('div', { class: 'card' }, [h('h3', { text: '最近核對完成' })]);
        res.done.forEach(function (r) { dn.appendChild(receiptRow(r)); });
        box.appendChild(dn);
      }
    }).catch(function (err) { box.innerHTML = ''; toast(err.message); });
  }

  function receiptRow(r) {
    return h('button', { class: 'list-btn', type: 'button', onTap: function () { location.hash = '#r/' + r.receipt_id; } }, [
      h('span', {}, [h('span', { class: 'strong', text: r.receipt_id + '　' }), statusBadge(r.status)]),
      h('span', { class: 'muted', text: r.vendor + '・' + r.carrier + '・' + r.packages + ' 件・點貨 ' + r.counter + (r.checker ? '・核對 ' + r.checker : '') })
    ]);
  }

  function createReceipt(vendor) {
    const L = state.boot.lists;
    const vSel = selectEl([{ value: '', text: '請選廠商' }].concat(L.vendors.map(function (v) { return { value: v, text: v }; })), vendor);
    const cSel = selectEl([{ value: '', text: '請選貨運' }].concat(L.carriers.map(function (v) { return { value: v, text: v }; })), '');
    const nowH = Math.min(22, Math.max(11, new Date().getHours()));
    const hours = [];
    for (let i = 11; i <= 22; i++) hours.push({ value: String(i), text: i + ' 點' });
    const hSel = selectEl(hours, String(nowH));
    const pk = stepper(1, 1);
    const ok = h('button', { class: 'btn primary', type: 'button' }, ['下一步']);
    const close = modal([
      h('h3', { text: '建立點貨單' }),
      h('label', { text: '廠商' }), vSel,
      h('label', { text: '貨運' }), cSel,
      h('label', { text: '到貨時間' }), hSel,
      h('label', { text: '件數' }), pk.el,
      h('div', { class: 'row-actions' }, [
        h('button', { class: 'btn', type: 'button', onTap: function () { close(); } }, ['取消']),
        ok
      ])
    ]);
    onTap(ok, function () {
      const p = { vendor: vSel.value, carrier: cSel.value, arrival_hour: hSel.value, packages: pk.get() };
      if (!p.vendor) { toast('請選廠商'); return; }
      if (!p.carrier) { toast('請選貨運'); return; }
      if (!(p.packages >= 1)) { toast('件數要是正整數'); return; }
      close();
      runWrite({
        action: 'receipt_create',
        payload: p,
        confirm: { title: '確認建立點貨單', lines: ['店別：' + state.boot.stores[state.store], '廠商：' + p.vendor, '貨運：' + p.carrier + '・' + p.arrival_hour + ' 點・' + p.packages + ' 件'] },
        onUndone: function () { location.hash = '#receive'; }
      }).then(function (res) { if (res) location.hash = '#r/' + res.receipt_id; });
    });
  }

  // ── 點貨單（勾實到、登錄存貨本、核對） ──

  function viewReceipt(id) {
    header();
    const box = h('div', {}, [h('p', { class: 'muted', text: '讀取中…' })]);
    const sel = {};   // line_id → { qty, note, shelf_loc, stock_loc }
    let data = null;
    setMain([backNav('#receive', '← 點貨單清單'), box]);

    function load() {
      return api('receipt_detail', { receipt_id: id }).then(function (res) {
        data = res;
        Object.keys(sel).forEach(function (k) {
          if (!res.candidates.some(function (c) { return c.line_id === k; })) delete sel[k];
        });
        render();
      }).catch(function (err) { box.innerHTML = ''; box.appendChild(h('p', { class: 'muted', text: err.message })); });
    }

    function render() {
      const d = data, rc = d.receipt;
      box.innerHTML = '';
      box.appendChild(h('div', { class: 'card' }, [
        h('div', { class: 'title-row' }, [h('h2', { text: rc.receipt_id }), statusBadge(rc.status)]),
        h('div', { class: 'muted', text: rc.vendor + '・' + rc.carrier + '・' + rc.arrival_hour + ' 點到貨・' + rc.packages + ' 件' }),
        h('div', { class: 'muted', text: '點貨：' + rc.counter + (rc.checker ? '　核對：' + rc.checker + '（' + rc.checked_at + '）' : '') }),
        !d.arrivals.length ? h('div', { class: 'right' }, [
          h('button', { class: 'more-btn', type: 'button', 'aria-label': '更多', onTap: receiptMore }, ['⋯'])
        ]) : null
      ]));

      if (d.can.receive) box.appendChild(renderCandidates());
      box.appendChild(renderArrivals());

      if (d.can.check) {
        const btn = h('button', { class: 'btn primary block', type: 'button' }, ['核對完成，送出']);
        onTap(btn, function () {
          runWrite({
            action: 'check_submit', button: btn,
            payload: { receipt_id: id },
            confirm: {
              title: '確認核對',
              lines: ['點貨單：' + id, '本店入庫 ' + d.arrivals.filter(function (a) { return a.local; }).length + ' 筆都已對過紙本存貨本', '核對人員不能是點貨人員（' + d.counters.join('、') + '）']
            },
            onUndone: load
          }).then(function (res) { if (res) load(); });
        });
        box.appendChild(h('div', { class: 'card' }, [
          h('h3', { text: '核對（第二人）' }),
          h('p', { class: 'muted', text: '請另一位同事逐筆對紙本存貨本，確認都寫對了再送出。點貨人員：' + d.counters.join('、') }),
          btn
        ]));
      }
    }

    function renderCandidates() {
      const d = data;
      const card = h('div', { class: 'card' }, [h('h3', { text: '勾實到' }),
        h('p', { class: 'muted', text: '點一下品項＝實到剩餘數量；數量不同請按右邊的數字修改。' })]);
      if (!d.candidates.length) card.appendChild(h('p', { class: 'muted', text: '這個廠商沒有待點貨的品項（請店長確認批次已顯示）' }));
      d.candidates.forEach(function (c) {
        const s = sel[c.line_id];
        const tags = [];
        if (c.dest) tags.push(h('span', { class: 'tag tag-dest', text: '分貨→' + c.dest }));
        if (c.customer_order_id) tags.push(h('span', { class: 'tag tag-co', text: '客訂 ' + c.customer_order_id }));
        if (s && s.qty > c.remaining) tags.push(h('span', { class: 'tag tag-over', text: '多到 ' + (s.qty - c.remaining) }));
        const main = h('button', { class: 'pick-main', type: 'button', onTap: function () {
          if (sel[c.line_id]) delete sel[c.line_id]; else sel[c.line_id] = { qty: c.remaining };
          render();
        } }, [
          h('span', { class: 'check-box', text: s ? '✓' : '' }),
          h('span', { class: 'pick-text' }, [
            h('span', { class: 'strong', text: itemText(c) }),
            h('span', { class: 'muted', text: '訂 ' + c.qty_ordered + '・已到 ' + c.qty_received + '・剩 ' + c.remaining + '・' + c.order_date }),
            tags.length ? h('span', { class: 'tags' }, tags) : null
          ])
        ]);
        const qtyBtn = h('button', { class: 'qty-btn', type: 'button', onTap: function () { editQty(c); } }, [s ? String(s.qty) : '數量']);
        card.appendChild(h('div', { class: 'pick-row' + (s ? ' on' : '') }, [main, qtyBtn]));
      });
      const keys = Object.keys(sel);
      if (keys.length) {
        const total = keys.reduce(function (t, k) { return t + sel[k].qty; }, 0);
        const btn = h('button', { class: 'btn primary block sticky-submit', type: 'button' }, ['送出實到（' + keys.length + ' 列、共 ' + total + ' 件）']);
        onTap(btn, function () { submitArrivals(btn); });
        card.appendChild(btn);
      }
      return card;
    }

    function editQty(c) {
      const cur = sel[c.line_id] || { qty: c.remaining };
      const st = stepper(cur.qty, 0);
      const warn = h('p', { class: 'warn-text' });
      const note = h('input', { type: 'text', placeholder: '多到時必填，例如：廠商多送', value: cur.note || '' });
      const shelf = h('input', { type: 'text', placeholder: '選填', value: cur.shelf_loc || '' });
      const stock = h('input', { type: 'text', placeholder: '選填', value: cur.stock_loc || '' });
      function refresh() {
        const q = st.get();
        warn.textContent = q > c.remaining ? '⚠ 比剩餘數量多 ' + (q - c.remaining) + ' 件，請確認並填備註' : (q === 0 ? '0 件＝不勾這一列' : '');
      }
      st.input.addEventListener('input', refresh);
      refresh();
      const close = modal([
        h('h3', { text: itemText(c) }),
        h('p', { class: 'muted', text: '訂購 ' + c.qty_ordered + '・已到 ' + c.qty_received + '・剩 ' + c.remaining }),
        h('label', { text: '實到數量' }), st.el, warn,
        h('label', { text: '備註' }), note,
        h('label', { text: '架上位置' }), shelf,
        h('label', { text: '存貨位置' }), stock,
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); } }, ['取消']),
          h('button', { class: 'btn primary', type: 'button', onTap: function () {
            const q = st.get();
            if (isNaN(q) || q < 0) { toast('數量要是 0 以上的整數'); return; }
            if (q > c.remaining && !note.value.trim()) { toast('多到要填備註'); note.focus(); return; }
            if (q === 0) delete sel[c.line_id];
            else sel[c.line_id] = { qty: q, note: note.value.trim(), shelf_loc: shelf.value.trim(), stock_loc: stock.value.trim() };
            close(); render();
          } }, ['確定'])
        ])
      ]);
    }

    function submitArrivals(btn) {
      const d = data;
      const map = {};
      d.candidates.forEach(function (c) { map[c.line_id] = c; });
      const items = Object.keys(sel).map(function (k) { return Object.assign({ line_id: k }, sel[k]); });
      const total = items.reduce(function (t, i) { return t + i.qty; }, 0);
      const lines = ['點貨單：' + id, '勾選實到 ' + items.length + ' 列、共 ' + total + ' 件'];
      const dest = {};
      items.forEach(function (i) {
        const c = map[i.line_id];
        if (c.dest) dest[c.dest] = (dest[c.dest] || 0) + i.qty;
        if (i.qty > c.remaining) lines.push('⚠ 多到：' + c.sku + ' 多 ' + (i.qty - c.remaining) + ' 件（' + i.note + '）');
      });
      Object.keys(dest).forEach(function (k) { lines.push('分貨→' + destText(k) + '：' + dest[k] + ' 件'); });
      runWrite({
        action: 'arrival_submit', button: btn,
        payload: { receipt_id: id, items: items },
        confirm: { title: '確認送出實到', lines: lines },
        onUndone: load
      }).then(function (res) {
        if (res) { Object.keys(sel).forEach(function (k) { delete sel[k]; }); load(); }
      });
    }

    function renderArrivals() {
      const d = data;
      const local = d.arrivals.filter(function (a) { return a.local; });
      const done = local.filter(function (a) { return a.paperbook_checked; }).length;
      const card = h('div', { class: 'card' }, [
        h('h3', { text: '已點到（' + d.arrivals.length + ' 列）' }),
        local.length ? h('p', { class: 'muted', text: '登錄紙本存貨本：寫一筆勾一筆（' + done + '／' + local.length + '）' }) : null
      ]);
      if (!d.arrivals.length) card.appendChild(h('p', { class: 'muted', text: '還沒有實到' }));
      d.arrivals.forEach(function (a) {
        const tags = [];
        if (!a.local) tags.push(h('span', { class: 'tag tag-dest', text: '分貨→' + a.dest + '（第 3 階段處理）' }));
        if (a.customer_order_id) tags.push(h('span', { class: 'tag tag-co', text: '客訂 ' + a.customer_order_id }));
        if (a.qty > a.qty_ordered) tags.push(h('span', { class: 'tag tag-over', text: '多到' }));
        const info = h('span', { class: 'pick-text' }, [
          h('span', { class: 'strong', text: itemText(a) + '　× ' + a.qty }),
          a.note || a.shelf_loc || a.stock_loc ? h('span', { class: 'muted', text: [a.note, a.shelf_loc ? '架上 ' + a.shelf_loc : '', a.stock_loc ? '存貨 ' + a.stock_loc : ''].filter(Boolean).join('・') }) : null,
          tags.length ? h('span', { class: 'tags' }, tags) : null
        ]);
        let main;
        if (a.local && d.can.paperbook) {
          main = h('button', { class: 'pick-main', type: 'button', onTap: function () { togglePaper(a, main); } }, [
            h('span', { class: 'check-box', text: a.paperbook_checked ? '✓' : '' }), info
          ]);
        } else {
          main = h('div', { class: 'pick-main' }, [
            h('span', { class: 'check-box ' + (a.local ? '' : 'na'), text: a.local && a.paperbook_checked ? '✓' : (a.local ? '' : '－') }), info
          ]);
        }
        const canEdit = d.can.receive && !a.paperbook_checked;
        card.appendChild(h('div', { class: 'pick-row' + (a.local && a.paperbook_checked ? ' on' : '') }, [
          main,
          canEdit ? h('button', { class: 'more-btn', type: 'button', 'aria-label': '更多', onTap: function () { arrivalMore(a); } }, ['⋯']) : null
        ]));
      });
      return card;
    }

    function togglePaper(a, el) {
      const want = !a.paperbook_checked;
      a.paperbook_checked = want;            // 先在畫面上打勾，失敗再改回來
      el.querySelector('.check-box').textContent = want ? '✓' : '';
      el.parentNode.classList.toggle('on', want);
      runWrite({
        action: 'paperbook_set', quick: true,
        payload: { arrival_id: a.arrival_id, checked: want },
        onUndone: load
      }).then(function (res) {
        if (!res) { a.paperbook_checked = !want; render(); return; }
        if (res.receipt_status !== data.receipt.status) load();
      });
    }

    function arrivalMore(a) {
      const close = modal([
        h('h3', { text: itemText(a) + '　× ' + a.qty }),
        h('p', { class: 'muted', text: '登錄存貨本全部勾完之前都可以修改。' }),
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); editArrival(a); } }, ['改數量']),
          h('button', { class: 'btn danger', type: 'button', onTap: function () {
            close();
            runWrite({
              action: 'arrival_edit', payload: { arrival_id: a.arrival_id, void: true },
              confirm: { title: '確定作廢這筆實到？', lines: [itemText(a) + ' × ' + a.qty], confirmText: '作廢', danger: true, needReason: true },
              onUndone: load
            }).then(function (res) { if (res) load(); });
          } }, ['作廢'])
        ]),
        h('div', { class: 'row-actions' }, [h('button', { class: 'btn block', type: 'button', onTap: function () { close(); } }, ['返回'])])
      ]);
    }

    function editArrival(a) {
      const st = stepper(a.qty, 1);
      const note = h('input', { type: 'text', placeholder: '多到時必填', value: a.note || '' });
      const close = modal([
        h('h3', { text: '修改實到：' + itemText(a) }),
        h('label', { text: '實到數量' }), st.el,
        h('label', { text: '備註' }), note,
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); } }, ['取消']),
          h('button', { class: 'btn primary', type: 'button', onTap: function () {
            const q = st.get();
            if (!(q >= 1)) { toast('數量至少 1；要全部取消請用作廢'); return; }
            close();
            runWrite({
              action: 'arrival_edit', payload: { arrival_id: a.arrival_id, qty: q, note: note.value.trim() },
              confirm: { title: '確認修改實到', lines: [itemText(a), a.qty + ' 件 → ' + q + ' 件'] },
              onUndone: load
            }).then(function (res) { if (res) load(); });
          } }, ['下一步'])
        ])
      ]);
    }

    function receiptMore() {
      const close = modal([
        h('h3', { text: id }),
        h('p', { class: 'muted', text: '還沒有實到明細的點貨單可以作廢（開錯單時用）。' }),
        h('div', { class: 'row-actions' }, [
          h('button', { class: 'btn', type: 'button', onTap: function () { close(); } }, ['返回']),
          h('button', { class: 'btn danger', type: 'button', onTap: function () {
            close();
            runWrite({
              action: 'receipt_void', payload: { receipt_id: id },
              confirm: { title: '確定作廢點貨單？', lines: ['作廢：' + id], confirmText: '作廢', danger: true, needReason: true },
              onUndone: load
            }).then(function (res) { if (res) location.hash = '#receive'; });
          } }, ['作廢點貨單'])
        ])
      ]);
    }

    load();
  }

  // ── 核對清單 ──

  function viewCheck() {
    header();
    const box = h('div', { class: 'card' }, [h('p', { class: 'muted', text: '讀取中…' })]);
    setMain([backNav('#home'), h('h2', { text: '待核對' }),
      h('p', { class: 'muted', text: '已登錄存貨本、等第二人核對的點貨單。核對人員不能是點貨人員。' }), box]);
    api('receipt_list', {}).then(function (res) {
      box.innerHTML = '';
      const list = res.open.filter(function (r) { return r.status === '已登錄存貨本'; });
      if (!list.length) box.appendChild(h('p', { class: 'muted', text: '目前沒有待核對的點貨單' }));
      list.forEach(function (r) { box.appendChild(receiptRow(r)); });
    }).catch(function (err) { box.innerHTML = ''; toast(err.message); });
  }

  // ── 店長：貼品項 ──

  function viewPoPaste() {
    header();
    const L = state.boot.lists;
    const vSel = selectEl([{ value: '', text: '請選廠商' }].concat(L.vendors.map(function (v) { return { value: v, text: v }; })), '');
    const eta = h('input', { type: 'text', placeholder: '選填，例如：下週二' });
    const text = h('textarea', { rows: '8', wrap: 'off', placeholder: '從試算表複製多列直接貼上（可含標題列）\n訂貨日期｜編碼｜廠商｜型號｜品名｜顏色｜尺寸｜種類｜訂購數量｜分貨TO｜客訂單編號' });
    const previewBtn = h('button', { class: 'btn primary block', type: 'button' }, ['預覽']);
    const out = h('div', {});
    text.addEventListener('input', function () { out.innerHTML = ''; });
    vSel.addEventListener('change', function () { out.innerHTML = ''; });

    onTap(previewBtn, function () {
      if (!vSel.value) { toast('請選廠商'); return; }
      if (!text.value.trim()) { toast('請貼上品項'); return; }
      ensureStaff().then(function (s) {
        if (!s) return;
        previewBtn.disabled = true;
        return api('po_preview', { vendor: vSel.value, text: text.value }).then(showPreview);
      }).catch(function (err) { toast(err.message); }).finally(function () { previewBtn.disabled = false; });
    });

    function showPreview(res) {
      out.innerHTML = '';
      const head = ['#', '訂貨日期', '編碼', '型號', '品名', '顏色', '尺寸', '種類', '數量', '分貨TO', '客訂單'];
      const table = h('table', { class: 'preview' }, [
        h('thead', {}, [h('tr', {}, head.map(function (t) { return h('th', { text: t }); }))]),
        h('tbody', {}, [].concat.apply([], res.rows.map(function (r) {
          const tr = h('tr', { class: r.errors.length ? 'err' : '' }, [r.n, r.order_date, r.sku, r.model, r.name, r.color, r.size, r.category, r.qty_ordered, r.dest, r.customer_order_id]
            .map(function (v) { return h('td', { text: String(v === null || v === undefined ? '' : v) }); }));
          return r.errors.length ? [tr, h('tr', { class: 'err-msg' }, [h('td', { colspan: '11', text: '第 ' + r.n + ' 列：' + r.errors.join('；') })])] : [tr];
        })))
      ]);
      out.appendChild(h('div', { class: 'card' }, [
        h('h3', { text: '預覽：' + res.rows.length + ' 列、共 ' + res.totalQty + ' 件' }),
        res.errorCount ? h('p', { class: 'warn-text', text: '有 ' + res.errorCount + ' 列錯誤（紅色），請在試算表修正後重新貼上。' }) : h('p', { class: 'muted', text: '全部正確。建立後預設「隱藏」，接近到貨時再到「訂購批次」打開。' }),
        h('div', { class: 'table-wrap' }, [table])
      ]));
      if (!res.errorCount && res.rows.length) {
        const create = h('button', { class: 'btn primary block', type: 'button' }, ['建立訂購批次']);
        onTap(create, function () {
          runWrite({
            action: 'po_create', button: create,
            payload: { vendor: vSel.value, text: text.value, eta_note: eta.value.trim() },
            confirm: { title: '確認建立訂購批次', lines: [
              '收貨店：' + state.boot.stores[state.store], '廠商：' + res.vendor,
              '品項 ' + res.rows.length + ' 列、共 ' + res.totalQty + ' 件', '建立後預設隱藏，門市還看不到'
            ] },
            onUndone: function () { location.hash = '#po'; }
          }).then(function (r) { if (r) location.hash = '#po'; });
        });
        out.appendChild(create);
      }
    }

    setMain([
      backNav('#home'),
      h('h2', { text: '店長：貼品項' }),
      h('div', { class: 'card' }, [
        h('p', { class: 'muted', text: '收貨店：' + state.boot.stores[state.store] + (state.boot.device.store === 'ALL' ? '（點上方店名可切換）' : '') }),
        h('label', { text: '廠商' }), vSel,
        h('label', { text: '預計到貨' }), eta,
        h('label', { text: '品項' }), text,
        h('div', { style: 'height:12px' }),
        previewBtn
      ]),
      out
    ]);
  }

  // ── 店長：訂購批次（顯示／隱藏） ──

  function viewPoList() {
    header();
    const box = h('div', {}, [h('p', { class: 'muted', text: '讀取中…' })]);
    setMain([backNav('#home'), h('h2', { text: '訂購批次' }),
      h('p', { class: 'muted', text: '「顯示給門市」之後，門市點貨時才看得到這批品項。' }), box]);

    function load() {
      ensureStaff().then(function (s) {
        if (!s) { location.hash = '#home'; return; }
        return api('po_list', {}).then(function (res) {
          box.innerHTML = '';
          if (!res.batches.length) box.appendChild(h('div', { class: 'card' }, [h('p', { class: 'muted', text: '還沒有訂購批次' })]));
          res.batches.forEach(function (b) {
            const toggle = h('button', { class: 'btn ' + (b.visible ? '' : 'primary'), type: 'button' }, [b.visible ? '改成隱藏' : '顯示給門市']);
            onTap(toggle, function () {
              runWrite({
                action: 'po_set_visible', button: toggle,
                payload: { po_id: b.po_id, visible: !b.visible },
                confirm: { title: b.visible ? '隱藏這個批次？' : '顯示給門市？', lines: [b.po_id + '・' + b.vendor + '・' + b.stats.lines + ' 列',
                  b.visible ? '隱藏後門市點貨看不到還沒到的品項' : '顯示後門市點貨就看得到這批品項'] },
                onUndone: load
              }).then(function (r) { if (r) load(); });
            });
            box.appendChild(h('div', { class: 'card' }, [
              h('div', { class: 'title-row' }, [
                h('span', { class: 'strong', text: b.po_id + '　' + b.vendor }),
                h('span', { class: 'badge ' + (b.visible ? 'b-ok' : 'b-gray'), text: b.visible ? '已顯示' : '隱藏中' })
              ]),
              h('div', { class: 'muted', text: '訂貨 ' + b.order_date + (b.eta_note ? '・預計 ' + b.eta_note : '') + '・建立 ' + b.created_by }),
              h('div', { class: 'muted', text: b.stats.lines + ' 列・已到 ' + b.stats.received + '／' + b.stats.ordered + ' 件・到齊 ' + b.stats.done + ' 列' }),
              h('div', { class: 'row-actions' }, [
                h('button', { class: 'btn', type: 'button', onTap: function () { poDetail(b); } }, ['看品項']),
                toggle
              ])
            ]));
          });
        });
      }).catch(function (err) { box.innerHTML = ''; toast(err.message); });
    }

    function poDetail(b) {
      api('po_detail', { po_id: b.po_id }).then(function (res) {
        const rows = res.lines.map(function (l) {
          return h('div', { class: 'list-item' }, [h('div', {}, [
            h('div', { text: itemText(l) }),
            h('div', { class: 'muted', text: l.status + '・訂 ' + l.qty_ordered + '・到 ' + l.qty_received + (l.dest ? '・分貨→' + l.dest : '') + (l.customer_order_id ? '・客訂 ' + l.customer_order_id : '') })
          ])]);
        });
        const close = modal([
          h('h3', { text: b.po_id + '　' + b.vendor }),
          h('div', { class: 'scroll-list' }, rows),
          h('div', { class: 'row-actions' }, [
            h('button', { class: 'btn', type: 'button', onTap: function () { close(); } }, ['返回']),
            h('button', { class: 'btn danger', type: 'button', onTap: function () {
              close();
              runWrite({
                action: 'po_void', payload: { po_id: b.po_id },
                confirm: { title: '確定作廢整個批次？', lines: [b.po_id + '・' + b.stats.lines + ' 列', '已經有品項點過貨的批次不能作廢'], confirmText: '作廢', danger: true, needReason: true },
                onUndone: load
              }).then(function (r) { if (r) load(); });
            } }, ['作廢批次'])
          ])
        ]);
      }).catch(function (err) { toast(err.message); });
    }

    load();
  }

  // ── 路由與啟動 ──

  function route() {
    if (!deviceToken()) { viewBind(); return; }
    if (!state.boot) {
      api('bootstrap', {}).then(function (res) { state.boot = res; route(); }).catch(function (err) {
        if (['BAD_DEVICE', 'NO_DEVICE'].indexOf(err.code) >= 0) {
          forgetDevice();
          viewBind(err.message);
        } else {
          setMain([h('div', { class: 'card' }, [
            h('h2', { text: '無法連線' }),
            h('p', { text: err.message }),
            h('button', { class: 'btn primary', type: 'button', onTap: function () { route(); } }, ['重新整理'])
          ])]);
        }
      });
      return;
    }
    if (state.boot.device.store !== 'ALL') state.store = state.boot.device.store;
    if (!state.store) { viewPickStore(); return; }

    const page = (location.hash || '#home').slice(1);
    if (page.indexOf('r/') === 0) viewReceipt(decodeURIComponent(page.slice(2)));
    else if (page === 'receive') viewReceive();
    else if (page === 'check') viewCheck();
    else if (page === 'po-paste') viewPoPaste();
    else if (page === 'po') viewPoList();
    else if (page === 'test') viewTest();
    else if (page === 'log') viewLog();
    else if (page === 'store' && state.boot.device.store === 'ALL') viewPickStore();
    else viewHome();
  }

  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', function () {
    onTap($('#top-staff'), function () { if (state.boot) pickStaff(); });
    onTap($('#top-store'), function () {
      if (state.boot && state.boot.device.store === 'ALL') { location.hash = '#store'; }
    });
    route();
  });
})();
