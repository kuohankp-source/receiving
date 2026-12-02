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
    if (state.busy) return Promise.resolve(null);
    return ensureStaff().then(function (staff) {
      if (!staff) return null;
      return confirmDialog(opts.confirm).then(function (c) {
        if (!c.ok) return null;
        const payload = Object.assign({}, opts.payload, c.reason ? { reason: c.reason } : {});
        const requestId = uuid();
        state.busy = true;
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
          state.busy = false;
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
    const nav = h('div', { class: 'nav' }, [
      f.indexOf('system_test') >= 0 || !staffValid()
        ? h('button', { class: 'btn', type: 'button', onTap: function () { location.hash = '#test'; } }, ['系統測試'])
        : null,
      f.indexOf('view_log') >= 0
        ? h('button', { class: 'btn', type: 'button', onTap: function () { location.hash = '#log'; } }, ['操作紀錄'])
        : null
    ]);
    const grid = h('div', { class: 'grid' }, [h('p', { class: 'muted', text: '讀取待辦中…' })]);
    setMain([
      state.boot.system.test_mode ? h('p', {}, [h('span', { class: 'badge-test', text: '測試模式' })]) : null,
      h('h2', { text: '今日待辦' }),
      grid,
      h('p', { class: 'muted', text: '點貨、核對、分貨功能在第 2、3 階段開放。' }),
      nav
    ]);
    api('todo', {}).then(function (res) {
      grid.innerHTML = '';
      res.cards.forEach(function (c) {
        grid.appendChild(h('button', { class: 'tile', type: 'button', disabled: true }, [
          c.label, h('span', { class: 'count', text: c.count === null ? '－' : String(c.count) })
        ]));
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
    if (page === 'test') viewTest();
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
