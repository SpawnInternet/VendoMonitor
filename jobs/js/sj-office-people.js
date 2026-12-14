// Spawn Jobs command center — sj-11 People board (behind switch sj_cc_people).
// Wendell adds a person, changes a role, deactivates (phones logged out), sets a PIN. Every write asks for the owner PIN,
// which Wendell types himself; the PIN never stays in memory longer than the request. While the switch is off this file
// does nothing and js/sj-office.js keeps drawing the plain People list.
(function (root) {
  'use strict';
  var doc = root.document;
  var U = root.SJOfficeUI;
  if (!U || !doc) return;
  var h = U.h, clear = U.clear, pill = U.pill, btn = U.btn, rpc = U.rpc, act = U.act, failed = U.failed, toast = U.toast;
  var $ = function (id) { return doc.getElementById(id); };
  var P = { data: null, roleDraft: {} };
  var ROLE_WORD = { lineman: 'Lineman', field: 'Field (keys, pa-harvest)', office: 'Office', support: 'Support (Michael)', installer: 'Installer (box)' };

  function on() { return !!(P.data && P.data.people_on); }

  // the owner-PIN dialog: label, one password field, OK → cb(pin); the field is wiped the moment the value is read
  function askOwner(label, okText, cb) {
    var d = $('sjo-owner'); if (!d) { toast('Owner PIN box missing', true); return; }
    $('sjo-owner-label').textContent = label; $('sjo-owner-ok').textContent = okText; $('sjo-owner-pin').value = '';
    d._cb = cb; d.showModal(); $('sjo-owner-pin').focus();
  }
  function wireOwner() {
    var d = $('sjo-owner'); if (!d || d._wired) return; d._wired = true;
    $('sjo-owner-cancel').addEventListener('click', function () { d.close(); });
    d.addEventListener('close', function () { $('sjo-owner-pin').value = ''; });
    $('sjo-owner-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var pin = $('sjo-owner-pin').value; $('sjo-owner-pin').value = '';
      var cb = d._cb; d._cb = null; d.close();
      if (!pin) { toast('Enter the owner PIN', true); return; }
      if (cb) cb(pin); pin = null;
    });
  }

  function load() {
    return rpc('sj_office_people_v2', { p_by: U.by }).then(function (res) {
      if (failed(res)) { P.data = null; return { handled: false }; }
      P.data = res;
      if (!res.people_on) return { handled: false, people: res.people || [] };
      render();
      return { handled: true, people: res.people || [] };
    });
  }

  function loginWord(p) {
    if (p.active === false) return 'Inactive — cannot log in';
    if (p.role === 'office') return p.has_pin ? 'Office login set' : 'Office login: PIN set by the finance tool, not here';
    if (p.has_pin) return 'PIN set (' + p.login + ')';
    return 'No login yet — set a PIN';
  }

  function render() {
    var box = $('sjo-people'); if (!box) return; clear(box);
    wireOwner();
    var D = P.data, now = D.server_time || new Date().toISOString();

    // add a person
    // the half-typed name and role survive the board's periodic redraw
    var name = h('input', { type: 'text', id: 'sjo-pp-name', placeholder: 'Name as the person will type it to log in', maxlength: '40', autocomplete: 'off',
                            value: P.nameDraft || '', oninput: function () { P.nameDraft = name.value; } });
    var role = h('select', { id: 'sjo-pp-role', onchange: function () { P.roleDraftNew = role.value; } },
      (D.roles || []).map(function (r) { return h('option', { value: r, text: ROLE_WORD[r] || r, selected: r === (P.roleDraftNew || 'lineman') ? 'selected' : null }); }));
    box.appendChild(h('form', { class: 'add-person', onsubmit: function (ev) {
      ev.preventDefault();
      var n = name.value.trim(), r = role.value;
      if (n.length < 2) { toast('Type the name first', true); return; }
      askOwner('Add ' + n + ' as ' + (ROLE_WORD[r] || r) + ' — owner PIN', 'Add person', function (pin) {
        var body = { p_by: U.by, p_owner_pin: pin, p_name: n, p_role: r }; pin = null;
        act('sj_office_person_add_v1', body, n + ' added — now set a PIN so they can log in').then(function (res) { body = null; if (res) { P.nameDraft = ''; P.roleDraftNew = null; name.value = ''; } });
      });
    } }, [
      h('div', { class: 'row' }, [name, role, h('button', { type: 'submit', class: 'btn primary small', text: '+ Add person' })]),
      h('p', { class: 'meta', text: 'Adding puts them on the Spawn Jobs roster. A PIN is set separately (owner PIN each time). Office people get their PIN from the finance tool.' })
    ]));

    // the roster
    (D.people || []).forEach(function (p) {
      var inactive = p.active === false;
      var sel = h('select', { class: 'role-pick', 'aria-label': 'Role of ' + p.name, onchange: function () { P.roleDraft[p.name] = sel.value; saveBtn.hidden = sel.value === p.role; } },
        (D.roles || []).map(function (r) { return h('option', { value: r, text: ROLE_WORD[r] || r, selected: r === p.role ? 'selected' : null }); }));
      var saveBtn = btn('Save role', 'small', function () {
        var r = sel.value;
        askOwner('Change ' + p.name + ' to ' + (ROLE_WORD[r] || r) + ' — owner PIN', 'Change role', function (pin) {
          var body = { p_by: U.by, p_owner_pin: pin, p_name: p.name, p_active: null, p_role: r }; pin = null;
          act('sj_office_person_set_v1', body, p.name + ' is now ' + (ROLE_WORD[r] || r)).then(function () { body = null; });
        });
      });
      saveBtn.hidden = true;
      box.appendChild(h('article', { class: 'person-row' + (inactive ? ' inactive' : '') }, [
        h('div', { class: 'who' }, [h('strong', { text: p.name }), ' ', pill(p.role, 'role'), inactive ? pill('Inactive', 'st-resolved') : null]),
        h('p', { class: 'meta', text: loginWord(p) + ' · ' + (p.last_seen ? 'Last seen ' + U.ageLabel(p.last_seen, now) : 'Never seen') + ' · ' + (p.open_sessions || 0) + ' phone(s) logged in' }),
        h('div', { class: 'actions' }, [
          inactive ? null : (p.role === 'office' ? null : btn(p.has_pin ? 'Reset PIN' : 'Set PIN', 'ghost small', function () { if (U.openPin) U.openPin(p.name); })),
          inactive ? null : btn('Log out phone', 'ghost small', function () { act('sj_office_logout_v1', { p_by: U.by, p_name: p.name }, 'Logged out ' + p.name); }),
          inactive ? null : sel, inactive ? null : saveBtn,
          inactive
            ? btn('Reactivate', 'small', function () {
                askOwner('Reactivate ' + p.name + ' — owner PIN', 'Reactivate', function (pin) {
                  var body = { p_by: U.by, p_owner_pin: pin, p_name: p.name, p_active: true, p_role: null }; pin = null;
                  act('sj_office_person_set_v1', body, p.name + ' is active again').then(function () { body = null; });
                });
              })
            : btn('Deactivate', 'ghost small danger', function () {
                askOwner('Deactivate ' + p.name + ' (phones logged out, no more jobs) — owner PIN', 'Deactivate', function (pin) {
                  var body = { p_by: U.by, p_owner_pin: pin, p_name: p.name, p_active: false, p_role: null }; pin = null;
                  act('sj_office_person_set_v1', body, p.name + ' deactivated').then(function () { body = null; });
                });
              })
        ])
      ]));
    });

    // the log
    var log = D.log || [];
    box.appendChild(h('h3', { class: 'plog-h', text: 'Changes' + (log.length ? '' : ' — none yet') }));
    if (log.length) box.appendChild(h('ul', { class: 'plog' }, log.map(function (l) {
      var d = l.detail || {};
      var what = l.action === 'add' ? 'added as ' + (d.role || '?')
               : l.action === 'pin' ? (d.created ? 'PIN set, login created' : 'PIN reset')
               : (d.active === false ? 'deactivated' + (d.sessions_revoked ? ' (' + d.sessions_revoked + ' phone(s) logged out)' : '') : 'set to ' + (d.role || '?') + (d.active ? '' : ''));
      return h('li', { text: U.manilaTime(l.at) + ' · ' + l.by + ' · ' + l.person + ' ' + what });
    })));
  }

  root.SJOfficePeople = { load: load, on: on };
})(typeof window !== 'undefined' ? window : this);
