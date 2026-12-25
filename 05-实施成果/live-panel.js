/* ===========================================================
   ClassFlow · 课堂联机面板（独立脚本，不改 classflow.js）
   用途：右侧「联机」按钮 → 教师/学生身份 → 邀请码入课堂 → 答题互动
   同步：BroadcastChannel 实时广播 + localStorage/storage 事件兜底，
         同浏览器多标签页即可完整演示联机（零依赖、离线可用）。
   =========================================================== */
(function(){
  "use strict";

  var ROOM_KEY = "cf_online_classroom_v1";
  var TAB_KEY  = "cf_online_tabid_v1";
  var SESS_KEY = "cf_online_session_v1";
  var BANK_KEY = "cf_quiz_bank_v1";
  var CHANNEL  = "cf_online_classroom_v1";
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; /* 去掉易混淆 0/O/1/I */
  var WAVE_GAP_MS = 3 * 60 * 1000; /* 相邻弹幕间隔超过 3 分钟视为新一波时段 */
  var MAX_DM = 1000;               /* 单节课堂弹幕记录上限 */

  var state = {
    tabId: "",
    role: "",            /* teacher | student */
    nickname: "",
    code: "",
    view: "choose",      /* choose | teacherSetup | teacherRoom | studentJoin | studentRoom */
    channel: null,
    win: null,
    seenDm: {},          /* 已投递到教师弹幕框的消息去重 */
    dmCursor: 0          /* 兜底同步游标（storage 事件） */
  };

  /* ---------------- 工具 ---------------- */
  function esc(v){
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function byId(id){ return document.getElementById(id); }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function randCode(n){
    var s = "";
    for(var i = 0; i < (n || 6); i++){
      s += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }
    return s;
  }
  function tabId(){
    if(state.tabId) return state.tabId;
    try { state.tabId = sessionStorage.getItem(TAB_KEY) || ""; } catch(e){}
    if(!state.tabId){
      state.tabId = "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      try { sessionStorage.setItem(TAB_KEY, state.tabId); } catch(e){}
    }
    return state.tabId;
  }
  function loadRoom(){
    try {
      var r = JSON.parse(localStorage.getItem(ROOM_KEY) || "null");
      return r && r.code ? r : null;
    } catch(e){ return null; }
  }
  function saveRoom(room){
    try { localStorage.setItem(ROOM_KEY, JSON.stringify(room)); } catch(e){}
    if(state.channel){ try { state.channel.postMessage({ type:"sync", code:room.code }); } catch(e){} }
  }
  function updateRoom(fn){
    var room = loadRoom();
    if(!room) return null;
    fn(room);
    saveRoom(room);
    return room;
  }
  function sameRoom(code){
    return state.code && code && String(state.code).toUpperCase() === String(code).toUpperCase();
  }
  function notify(msg, warn){
    var old = byId("cfOnlineNotify");
    if(old) old.remove();
    var d = document.createElement("div");
    d.id = "cfOnlineNotify";
    d.className = "cf-qz-notify" + (warn ? " warn" : "");
    d.textContent = msg;
    document.body.appendChild(d);
    setTimeout(function(){ if(d.parentNode) d.remove(); }, 2600);
  }

  /* ---------------- 课堂房间信号：刷新弹幕 + 重绘 ---------------- */
  function onRoomSignal(room){
    room = room || loadRoom();
    if(room && state.role === "teacher" && sameRoom(room.code)) syncDanmaku(room);
    if(state.win && !state.win.hidden) render();
  }

  /* 把学生实时弹幕投递到教师端左侧弹幕框（去重，避免重复渲染） */
  function syncDanmaku(room){
    var list = room && room.danmaku;
    if(!list || !list.length) return;
    var p = window.ClassFlowDanmakuPanel;
    if(!p || !p.pushLive) return;
    list.forEach(function(d){
      var id = String(d.id || "");
      if(!id || state.seenDm[id]) return;
      state.seenDm[id] = true;
      p.pushLive(d.nickname || "同学", d.text || "");
    });
    state.dmCursor = list.length;
  }

  /* ---------------- 弹幕记录：按波次分时段 ---------------- */
  function parseAt(v){
    var d = new Date(v || 0);
    return isNaN(d.getTime()) ? Date.now() : d.getTime();
  }
  function fmtHM(ts){
    var d = new Date(ts);
    if(isNaN(d.getTime())) return "--:--";
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function groupDanmaku(list){
    var arr = (list || []).slice().sort(function(a, b){ return parseAt(a.at) - parseAt(b.at); });
    var waves = [];
    arr.forEach(function(d){
      var t = parseAt(d.at);
      var last = waves[waves.length - 1];
      if(!last || t - last.end > WAVE_GAP_MS){
        waves.push({ start: t, end: t, items: [d] });
      } else {
        last.end = t;
        last.items.push(d);
      }
    });
    return waves;
  }
  function waveRange(w){
    return fmtHM(w.start) + (w.end > w.start ? "–" + fmtHM(w.end) : "");
  }
  function danmakuRecordHtml(room){
    var list = (room && room.danmaku) || [];
    var waves = groupDanmaku(list);
    var head = '<div class="cf-on-card-t cf-on-rec-head"><span>本节课弹幕记录（' + list.length +
      ' 条 · ' + waves.length + ' 个时段）</span>' +
      (list.length ? '<span class="cf-on-rec-acts">' +
        '<button type="button" class="cf-on-btn ghost sm" data-online="copyDmLog">复制记录</button>' +
        '<button type="button" class="cf-on-btn ghost sm" data-online="exportDmLog">导出 TXT</button>' +
      '</span>' : '') + '</div>';
    if(!list.length){
      return '<div class="cf-on-card">' + head +
        '<div class="cf-on-empty">暂无弹幕记录，学生发送后会按时间段自动归档</div></div>';
    }
    var html = waves.map(function(w, i){
      return '<div class="cf-on-wave">' +
        '<div class="cf-on-wave-h">' +
          '<span class="cf-on-wave-tag">第 ' + (i + 1) + ' 波</span>' +
          '<span class="cf-on-wave-time">' + waveRange(w) + '</span>' +
          '<span class="cf-on-wave-cnt">' + w.items.length + ' 条</span>' +
        '</div>' +
        '<div class="cf-on-wave-list">' + w.items.map(function(d){
          return '<div class="cf-on-rec-item">' +
            '<span class="cf-on-rec-time">' + fmtHM(d.at) + '</span>' +
            '<b>' + esc(d.nickname || "同学") + '</b>' +
            '<span>' + esc(d.text || "") + '</span>' +
          '</div>';
        }).join("") + '</div>' +
      '</div>';
    }).join("");
    return '<div class="cf-on-card">' + head +
      '<div class="cf-on-sub" style="margin:-2px 0 8px;">按发送波次自动分段（相邻弹幕间隔超过 3 分钟记为新时段），记录保存在本节课堂中，新弹幕会实时追加。</div>' +
      html + '</div>';
  }
  function danmakuLogText(room){
    var list = (room && room.danmaku) || [];
    var waves = groupDanmaku(list);
    var lines = [
      "ClassFlow 课堂弹幕记录",
      "邀请码：" + ((room || {}).code || ""),
      "导出时间：" + new Date().toLocaleString("zh-CN"),
      "共 " + list.length + " 条 · " + waves.length + " 个时段",
      ""
    ];
    waves.forEach(function(w, i){
      lines.push("【第 " + (i + 1) + " 波 | " + waveRange(w) + " | " + w.items.length + " 条】");
      w.items.forEach(function(d){
        lines.push("  " + fmtHM(d.at) + " " + (d.nickname || "同学") + "：" + (d.text || ""));
      });
      lines.push("");
    });
    return lines.join("\n");
  }
  function fallbackCopy(text){
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;left:-9999px;top:0;";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); notify("弹幕记录已复制"); }
    catch(e){ notify("复制失败，请使用导出 TXT", true); }
    ta.remove();
  }

  /* 联机按钮上的邀请码角标（生成后保留，不遮挡右侧原有功能） */
  function syncBtn(code){
    var btn = byId("cfOnlineBtn");
    if(!btn) return;
    var tag = btn.querySelector(".cf-on-code-tag");
    if(code){
      if(!tag){
        tag = document.createElement("small");
        tag.className = "cf-on-code-tag";
        btn.appendChild(tag);
      }
      tag.textContent = code;
      btn.title = "课堂邀请码 " + code + "，点击管理联机课堂";
    } else {
      if(tag) tag.remove();
      btn.title = "课堂联机";
    }
  }

  function saveSession(){
    try {
      sessionStorage.setItem(SESS_KEY, JSON.stringify({
        role: state.role, code: state.code, nickname: state.nickname
      }));
    } catch(e){}
  }
  function restoreSession(){
    try {
      var s = JSON.parse(sessionStorage.getItem(SESS_KEY) || "null");
      if(!s) return;
      state.role = s.role || "";
      state.code = s.code || "";
      state.nickname = s.nickname || "";
      var room = loadRoom();
      if(state.role === "teacher" && (!room || room.code !== state.code)){
        state.role = ""; state.code = "";
      }
      if(state.role === "student" && (!room || room.code !== state.code)){
        state.role = ""; state.code = ""; state.view = "studentJoin";
      }
    } catch(e){}
  }

  /* ---------------- 跨标签页同步 ---------------- */
  function wireChannel(){
    if(typeof BroadcastChannel === "function"){
      try {
        state.channel = new BroadcastChannel(CHANNEL);
        state.channel.onmessage = function(e){
          if(e && e.data && e.data.type === "sync" && sameRoom(e.data.code)) onRoomSignal();
          if(e && e.data && e.data.type === "leave" && sameRoom(e.data.code)){
            updateRoom(function(r){ delete r.students[e.data.tabId]; });
            onRoomSignal();
          }
          if(e && e.data && e.data.type === "dm" && sameRoom(e.data.code)) onRoomSignal();
        };
      } catch(e){ state.channel = null; }
    }
    window.addEventListener("storage", function(e){
      if(e.key === ROOM_KEY) onRoomSignal();
    });
    window.addEventListener("beforeunload", function(){
      var room = loadRoom();
      if(room && state.role === "student" && sameRoom(room.code)){
        if(state.channel){
          try { state.channel.postMessage({ type:"leave", code:room.code, tabId:tabId() }); } catch(e){}
        }
      }
    });
  }

  /* ---------------- 题库读取（选择题） ---------------- */
  function bankChoices(){
    var out = [];
    try {
      var d = JSON.parse(localStorage.getItem(BANK_KEY) || "{}");
      (d.banks || []).forEach(function(b){
        (b.questions || []).forEach(function(q){
          if(q.type === "short" || !q.options || q.options.length < 2) return;
          out.push({ bank: b.name, stem: q.stem, options: q.options.slice(), answer_index: q.answer_index || 0 });
        });
      });
    } catch(e){}
    return out;
  }

  /* ---------------- 浮层 DOM ---------------- */
  function ensureWin(){
    if(state.win) return state.win;
    var win = document.createElement("div");
    win.id = "cfOnlineWin";
    win.className = "cf-online-mask";
    win.hidden = true;
    win.innerHTML =
      '<div class="cf-online-win" style="max-height:88vh;display:flex;flex-direction:column;">' +
        '<div class="cf-online-head" style="flex-shrink:0;">' +
          '<b>🔗 课堂联机</b>' +
          '<button type="button" class="cf-online-close" data-online="close" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="cf-online-body" id="cfOnlineBody" style="flex:1 1 auto;min-height:0;overflow-y:auto;"></div>' +
      '</div>';
    document.body.appendChild(win);
    win.addEventListener("click", function(e){
      var b = e.target.closest ? e.target.closest("[data-online]") : null;
      if(!b) return;
      handle(b.getAttribute("data-online"), b);
    });
    win.addEventListener("change", function(e){
      if(e.target.id === "cfOnSrc"){
        var isBank = e.target.value === "bank";
        byId("cfOnBankWrap").style.display = isBank ? "" : "none";
        byId("cfOnManualWrap").style.display = isBank ? "none" : "";
      }
    });
    win.addEventListener("keydown", function(e){
      if(e.key !== "Enter") return;
      if(e.target.id === "cfOnDm"){ e.preventDefault(); handle("sendDm"); }
      else if(e.target.id === "cfOnCode" || e.target.id === "cfOnNick"){ e.preventDefault(); handle("joinRoom"); }
    });
    state.win = win;
    return win;
  }

  /* ---------------- 各视图渲染 ---------------- */
  function renderChoose(){
    var room = loadRoom();
    var resumeTeacher = room && state.role === "teacher" && sameRoom(room.code);
    return '' +
      '<p class="cf-on-sub">选择身份进入课堂联机。教师生成邀请码后，学生输入邀请码即可加入并实时答题互动。</p>' +
      '<div class="cf-on-roles">' +
        '<button type="button" class="cf-on-role" data-online="pickTeacher">' +
          '<span class="cf-on-role-ico">👩‍🏫</span><b>教师身份</b>' +
          '<span class="cf-on-sub">生成邀请码 · 发布题目 · 实时查看作答</span>' +
        '</button>' +
        '<button type="button" class="cf-on-role" data-online="pickStudent">' +
          '<span class="cf-on-role-ico">🎓</span><b>学生身份</b>' +
          '<span class="cf-on-sub">输入邀请码 · 进入课堂 · 在线答题</span>' +
        '</button>' +
      '</div>' +
      (resumeTeacher ? '<p class="cf-on-tip">当前已有课堂 <b>' + esc(room.code) + '</b>，可直接返回管理。</p>' : '') +
      '<div class="cf-on-tip" style="margin-top:14px;">💡 演示方式：在同一浏览器新开一个标签页打开本 demo，一个选教师、一个选学生，即可看到实时联机效果。</div>';
  }

  function renderTeacherSetup(){
    return '' +
      '<p class="cf-on-sub">点击生成邀请码，开启本节课堂。学生凭邀请码加入后可接收你发布的题目并实时作答。</p>' +
      '<button type="button" class="cf-on-btn primary big" data-online="createRoom">生成邀请码</button>' +
      '<p class="cf-on-tip" style="margin-top:14px;">每次生成邀请码会开启一间新课堂，上一间的答题记录将被替换。</p>';
  }

  function teacherStatsHtml(room){
    var q = room.question;
    if(!q) return '<div class="cf-on-empty">尚未发布题目。可从题库选题或手动出题。</div>';
    var answers = room.answers || [];
    var counts = [];
    for(var i = 0; i < q.options.length; i++) counts.push(0);
    var correct = 0;
    answers.forEach(function(a){
      if(a.choice >= 0 && a.choice < counts.length) counts[a.choice]++;
      if(Number(a.choice) === Number(q.answer_index)) correct++;
    });
    var rate = answers.length ? Math.round(correct / answers.length * 100) : 0;
    var rows = q.options.map(function(o, i){
      var pct = answers.length ? Math.round(counts[i] / answers.length * 100) : 0;
      var isAns = i === Number(q.answer_index);
      return '<div class="cf-on-stat-row">' +
        '<span class="cf-on-stat-opt' + (isAns ? " right" : "") + '">' + "ABCD"[i] + '. ' + esc(o) + (isAns ? ' ✓' : '') + '</span>' +
        '<span class="cf-on-stat-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="cf-on-stat-num">' + counts[i] + ' 人 · ' + pct + '%</span>' +
      '</div>';
    }).join("");
    var who = answers.map(function(a){ return esc(a.nickname) + '→' + "ABCD"[a.choice]; }).join("、") || "暂无作答";
    return '<div class="cf-on-card">' +
      '<div class="cf-on-card-t">当前题目：' + esc(q.stem) + '</div>' +
      rows +
      '<div class="cf-on-sub" style="margin-top:8px;">已作答 ' + answers.length + ' 人 · 正确率 ' + rate + '%</div>' +
      '<div class="cf-on-sub" style="margin-top:4px;">作答明细：' + who + '</div>' +
    '</div>';
  }

  function renderTeacherRoom(){
    var room = loadRoom();
    if(!room || !sameRoom(room.code)){
      state.view = "teacherSetup";
      return renderTeacherSetup();
    }
    var students = Object.keys(room.students || {}).map(function(k){ return room.students[k].nickname; });
    var choices = bankChoices();
    var bankOpts = choices.map(function(q, i){
      return '<option value="' + i + '">[' + esc(q.bank) + '] ' + esc(q.stem.slice(0, 42)) + '</option>';
    }).join("");
    return '' +
      '<div class="cf-on-codebox">' +
        '<span class="cf-on-sub">课堂邀请码</span>' +
        '<div class="cf-on-code">' + esc(room.code) + '</div>' +
        '<button type="button" class="cf-on-btn ghost sm" data-online="copyCode">复制邀请码</button>' +
      '</div>' +
      '<div class="cf-on-card">' +
        '<div class="cf-on-card-t">在线学生（' + students.length + '）</div>' +
        (students.length ? '<div class="cf-on-stus">' + students.map(function(n){ return '<span class="cf-on-stu">' + esc(n) + '</span>'; }).join("") + '</div>'
                         : '<div class="cf-on-empty">等待学生输入邀请码加入…</div>') +
        '<div class="cf-on-tip" style="margin-top:8px;">学生发的弹幕会自动出现在左侧弹幕框，并按波次归档在下方「本节课弹幕记录」，可随时复制或导出；本窗口可关闭，右侧原有功能照常使用，点「联机」可回来查看。</div>' +
      '</div>' +
      danmakuRecordHtml(room) +
      '<div class="cf-on-card">' +
        '<div class="cf-on-card-t">发布题目</div>' +
        '<label class="cf-on-field"><span>题目来源</span>' +
          '<select id="cfOnSrc">' +
            '<option value="bank"' + (choices.length ? " selected" : "") + '>从题库选择' + (choices.length ? '（' + choices.length + ' 题）' : '（暂无）') + '</option>' +
            '<option value="manual"' + (choices.length ? "" : " selected") + '>手动出题</option>' +
          '</select>' +
        '</label>' +
        '<div id="cfOnBankWrap"' + (choices.length ? "" : ' style="display:none;"') + '>' +
          '<label class="cf-on-field"><span>选择题目</span><select id="cfOnBankQ">' + (bankOpts || '<option value="">题库暂无选择题</option>') + '</select></label>' +
        '</div>' +
        '<div id="cfOnManualWrap"' + (choices.length ? ' style="display:none;"' : "") + '>' +
          '<label class="cf-on-field"><span>题干</span><textarea id="cfOnStem" rows="2" placeholder="例如：信息系统生命周期的第一阶段是？"></textarea></label>' +
          '<label class="cf-on-field"><span>四个选项（每行一个，对应 A/B/C/D）</span><textarea id="cfOnOpts" rows="4" placeholder="可行性研究&#10;需求分析&#10;系统设计&#10;系统实施"></textarea></label>' +
          '<label class="cf-on-field"><span>正确答案</span><select id="cfOnAns"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
        '</div>' +
        '<button type="button" class="cf-on-btn primary" data-online="publish" style="margin-top:8px;">发布题目到课堂</button>' +
      '</div>' +
      teacherStatsHtml(room) +
      '<div style="display:flex;gap:8px;margin-top:12px;">' +
        '<button type="button" class="cf-on-btn ghost sm" data-online="backChoose">切换身份</button>' +
        '<button type="button" class="cf-on-btn danger sm" data-online="closeRoom">结束课堂</button>' +
      '</div>';
  }

  function renderStudentJoin(){
    return '' +
      '<p class="cf-on-sub">输入教师提供的邀请码，加入课堂后即可接收题目并实时答题。</p>' +
      '<label class="cf-on-field"><span>邀请码</span><input id="cfOnCode" type="text" maxlength="8" placeholder="例如：K7M2QP" style="text-transform:uppercase;letter-spacing:3px;font-size:18px;font-weight:bold;"></label>' +
      '<label class="cf-on-field"><span>昵称</span><input id="cfOnNick" type="text" maxlength="20" placeholder="例如：张三"></label>' +
      '<button type="button" class="cf-on-btn primary" data-online="joinRoom" style="margin-top:6px;">进入课堂</button>' +
      '<div style="margin-top:10px;"><button type="button" class="cf-on-btn ghost sm" data-online="backChoose">返回身份选择</button></div>' +
      '<p class="cf-on-tip" style="margin-top:12px;">邀请码由教师在「联机 → 教师身份」中生成。</p>';
  }

  function renderStudentRoom(){
    var room = loadRoom();
    if(!room || !sameRoom(room.code)){
      state.view = "studentJoin";
      return renderStudentJoin();
    }
    var q = room.question;
    var answered = null;
    (room.answers || []).forEach(function(a){
      if(a.tabId === tabId() && String(a.qid) === String(q ? q.id : "")) answered = a;
    });
    var students = Object.keys(room.students || {}).length;
    var body = '' +
      '<div class="cf-on-codebox compact">' +
        '<span>已在课堂 <b>' + esc(room.code) + '</b> · 在线 ' + students + ' 人 · 身份：' + esc(state.nickname) + '</span>' +
      '</div>';
    if(!q){
      body += '<div class="cf-on-empty" style="padding:28px 12px;">等待教师发布题目…<br><span class="cf-on-sub">题目发布后会自动出现在这里</span></div>';
    } else {
      body += '<div class="cf-on-card">' +
        '<div class="cf-on-card-t">#' + q.id + ' ' + esc(q.stem) + '</div>' +
        q.options.map(function(o, i){
          var picked = answered && Number(answered.choice) === i;
          return '<button type="button" class="cf-on-opt' + (picked ? " picked" : "") + '" data-online="answer" data-choice="' + i + '"' + (answered ? " disabled" : "") + '>' +
            '<b>' + "ABCD"[i] + '</b><span>' + esc(o) + '</span>' + (picked ? '<em>✓ 已提交</em>' : '') +
          '</button>';
        }).join("") +
        (answered ? '<div class="cf-on-tip" style="margin-top:10px;">已提交答案 ' + "ABCD"[answered.choice] + '，等待教师发布下一题…</div>' : '<div class="cf-on-sub" style="margin-top:8px;">点击选项即可提交答案</div>') +
      '</div>';
    }
    body += '<div class="cf-on-card" style="margin-top:10px;">' +
      '<div class="cf-on-card-t">发弹幕给老师</div>' +
      '<div class="cf-on-dmbar">' +
        '<input id="cfOnDm" type="text" maxlength="80" placeholder="输入提问或互动内容，回车发送…">' +
        '<button type="button" class="cf-on-btn sm" data-online="sendDm">发送</button>' +
      '</div>' +
      '<div class="cf-on-sub" style="margin:6px 0 0;">发送后会实时显示在教师端左侧弹幕框中</div>' +
    '</div>';
    body += '<div style="display:flex;gap:8px;margin-top:12px;">' +
      '<button type="button" class="cf-on-btn ghost sm" data-online="backChoose">切换身份</button>' +
      '<button type="button" class="cf-on-btn danger sm" data-online="leaveRoom">退出课堂</button>' +
    '</div>';
    return body;
  }

  function render(){
    var win = ensureWin();
    if(win.hidden) return;
    var body = byId("cfOnlineBody");
    var scroll = body ? body.scrollTop : 0;
    var dmInput = byId("cfOnDm");
    var keepDm = dmInput ? dmInput.value : "";
    if(state.view === "choose") body.innerHTML = renderChoose();
    else if(state.view === "teacherSetup") body.innerHTML = renderTeacherSetup();
    else if(state.view === "teacherRoom") body.innerHTML = renderTeacherRoom();
    else if(state.view === "studentJoin") body.innerHTML = renderStudentJoin();
    else if(state.view === "studentRoom") body.innerHTML = renderStudentRoom();
    var newDm = byId("cfOnDm");
    if(newDm && keepDm) newDm.value = keepDm;
    if(body) body.scrollTop = scroll;
  }

  function open(view){
    var win = ensureWin();
    state.view = view || "choose";
    win.hidden = false;
    render();
  }
  function close(){ if(state.win) state.win.hidden = true; }

  /* ---------------- 交互处理 ---------------- */
  function handle(act, el){
    var room = loadRoom();
    if(act === "close"){ close(); return; }
    if(act === "backChoose"){ state.view = "choose"; render(); return; }
    if(act === "pickTeacher"){
      state.role = "teacher";
      state.view = (room && sameRoom(room.code)) ? "teacherRoom" : "teacherSetup";
      render(); return;
    }
    if(act === "pickStudent"){
      state.role = "student";
      state.view = "studentJoin"; render(); return;
    }
    if(act === "createRoom"){
      var code = randCode(6);
      /* 避免与当前码重复 */
      while(room && room.code === code){ code = randCode(6); }
      var newRoom = {
        code: code, teacherTab: tabId(), createdAt: new Date().toISOString(),
        students: {}, question: null, answers: [], closed: false
      };
      state.code = code;
      saveRoom(newRoom);
      state.view = "teacherRoom";
      state.seenDm = {};
      syncBtn(code);
      saveSession();
      close(); /* 生成后收起联机窗，右侧原有功能立即可用 */
      notify("邀请码已生成：" + code + "（显示在右侧「联机」按钮上）");
      return;
    }
    if(act === "copyCode"){
      var c = (room || {}).code || "";
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(c).then(function(){ notify("已复制：" + c); }).catch(function(){ notify("邀请码：" + c); });
      } else notify("邀请码：" + c);
      return;
    }
    if(act === "copyDmLog"){
      var logText = danmakuLogText(room);
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(logText).then(function(){ notify("弹幕记录已复制"); }).catch(function(){ fallbackCopy(logText); });
      } else fallbackCopy(logText);
      return;
    }
    if(act === "exportDmLog"){
      var expText = danmakuLogText(room);
      var blob = new Blob(["\ufeff" + expText], { type:"text/plain;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "ClassFlow-弹幕记录-" + ((room || {}).code || "") + "-" + new Date().toISOString().slice(0, 10) + ".txt";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function(){ try { URL.revokeObjectURL(url); } catch(e){} }, 1000);
      notify("弹幕记录已导出 TXT");
      return;
    }
    if(act === "publish"){
      if(!room || !sameRoom(room.code)){ notify("课堂不存在或已结束", true); return; }
      var q = null;
      var src = byId("cfOnSrc") ? byId("cfOnSrc").value : "manual";
      if(src === "bank"){
        var list = bankChoices();
        var idx = parseInt(byId("cfOnBankQ").value, 10);
        q = list[idx] || null;
        if(!q){ notify("题库中暂无可发布的选择题", true); return; }
      } else {
        var stem = trim(byId("cfOnStem").value);
        var opts = byId("cfOnOpts").value.split(/\r?\n/).map(trim).filter(Boolean);
        var ans = parseInt(byId("cfOnAns").value, 10);
        if(!stem){ notify("请输入题干", true); return; }
        if(opts.length < 2){ notify("至少填写两个选项", true); return; }
        q = { stem: stem, options: opts.slice(0, 4), answer_index: Math.min(ans, opts.length - 1) };
      }
      updateRoom(function(r){
        r.question = { id: Date.now(), stem: q.stem, options: q.options, answer_index: q.answer_index, publishedAt: new Date().toISOString() };
        r.answers = [];
      });
      render();
      notify("题目已发布到课堂");
      return;
    }
    if(act === "closeRoom"){
      try { localStorage.removeItem(ROOM_KEY); } catch(e){}
      if(state.channel){ try { state.channel.postMessage({ type:"sync", code:"" }); } catch(e){} }
      state.code = "";
      state.seenDm = {};
      syncBtn("");
      saveSession();
      state.view = "teacherSetup";
      render();
      notify("课堂已结束");
      return;
    }
    if(act === "joinRoom"){
      var code = trim(byId("cfOnCode").value).toUpperCase();
      var nick = trim(byId("cfOnNick").value) || "同学";
      if(!code){ notify("请输入邀请码", true); return; }
      var target = loadRoom();
      if(!target || target.code !== code){ notify("邀请码无效或课堂已结束", true); return; }
      state.code = code;
      state.nickname = nick;
      updateRoom(function(r){
        r.students[tabId()] = { nickname: nick, joinedAt: new Date().toISOString() };
        r.danmaku = r.danmaku || [];
      });
      state.view = "studentRoom";
      saveSession();
      render();
      notify("已进入课堂：" + code);
      return;
    }
    if(act === "sendDm"){
      var r0 = loadRoom();
      if(!r0 || !sameRoom(r0.code)){ notify("课堂已结束，无法发送弹幕", true); return; }
      var inp = byId("cfOnDm");
      var text = trim(inp ? inp.value : "");
      if(!text){ notify("请输入弹幕内容", true); return; }
      var msg = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        tabId: tabId(), nickname: state.nickname || "同学", text: text,
        at: new Date().toISOString()
      };
      updateRoom(function(r){
        r.danmaku = r.danmaku || [];
        r.danmaku.push(msg);
        if(r.danmaku.length > MAX_DM) r.danmaku = r.danmaku.slice(-MAX_DM);
      });
      if(state.channel){ try { state.channel.postMessage({ type:"dm", code:r0.code }); } catch(e){} }
      if(inp) inp.value = "";
      notify("弹幕已发送给老师");
      return;
    }
    if(act === "answer"){
      var r2 = loadRoom();
      if(!r2 || !sameRoom(r2.code) || !r2.question){ notify("课堂或题目已失效", true); return; }
      var choice = parseInt(el.getAttribute("data-choice"), 10);
      var qid = r2.question.id;
      var dup = (r2.answers || []).some(function(a){ return a.tabId === tabId() && String(a.qid) === String(qid); });
      if(dup){ notify("该题已作答", true); return; }
      updateRoom(function(r){
        r.answers.push({ qid: qid, tabId: tabId(), nickname: state.nickname, choice: choice, at: new Date().toISOString() });
      });
      render();
      notify("已提交答案 " + "ABCD"[choice]);
      return;
    }
    if(act === "leaveRoom"){
      var r3 = loadRoom();
      if(r3 && sameRoom(r3.code)){
        updateRoom(function(r){ delete r.students[tabId()]; });
        if(state.channel){ try { state.channel.postMessage({ type:"leave", code:r3.code, tabId:tabId() }); } catch(e){} }
      }
      state.code = "";
      state.view = "studentJoin";
      saveSession();
      render();
      notify("已退出课堂");
      return;
    }
  }

  /* ---------------- 注入右侧「联机」按钮 ---------------- */
  function injectButton(){
    var tools = byId("cfTools");
    if(!tools || byId("cfOnlineBtn")) return false;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "cfOnlineBtn";
    btn.className = "cf-tool";
    btn.setAttribute("data-cf", "online");
    btn.setAttribute("data-iconed", "1");
    btn.innerHTML = '<span class="cf-ico">🔗</span><span>联机</span>';
    tools.appendChild(btn);
    syncBtn(state.code);
    return true;
  }
  document.addEventListener("click", function(e){
    var b = e.target.closest ? e.target.closest("#cfOnlineBtn") : null;
    if(!b) return;
    e.preventDefault(); e.stopPropagation();
    var room = loadRoom();
    if(state.role === "teacher" && state.code && sameRoom(room && room.code)) open("teacherRoom");
    else if(state.role === "student" && state.code && sameRoom(room && room.code)) open("studentRoom");
    else open("choose");
  }, true);

  /* ---------------- 启动 ---------------- */
  addStyle();
  restoreSession();
  wireChannel();
  var tries = 0;
  var timer = setInterval(function(){
    if(injectButton()) clearInterval(timer);
    else if(++tries > 40) clearInterval(timer);
  }, 150);

  function addStyle(){
    if(byId("cfOnlineStyle")) return;
    var s = document.createElement("style");
    s.id = "cfOnlineStyle";
    s.textContent =
      '.cf-online-mask{position:fixed;inset:0;background:rgba(20,28,45,.45);z-index:9700;display:flex;align-items:center;justify-content:center;}' +
      '.cf-online-mask[hidden]{display:none;}' +
      '.cf-online-win{width:520px;max-width:94vw;background:#fff;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.3);overflow:hidden;}' +
      '.cf-online-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #eef1f7;font-size:16px;color:#243;}' +
      '.cf-online-close{background:none;border:0;font-size:22px;color:#889;cursor:pointer;line-height:1;}' +
      '.cf-online-close:hover{color:#243;}' +
      '.cf-online-body{padding:16px 18px;}' +
      '.cf-on-sub{font-size:13px;color:#667;line-height:1.7;margin:0 0 12px;}' +
      '.cf-on-tip{font-size:12px;color:#889;line-height:1.7;background:#f7f9ff;border:1px solid #e4eaf8;border-radius:8px;padding:9px 12px;}' +
      '.cf-on-roles{display:flex;gap:12px;margin:14px 0;}' +
      '.cf-on-role{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:20px 10px;border:1px solid #dbe2f2;border-radius:12px;background:#fbfcff;cursor:pointer;text-align:center;transition:.15s;}' +
      '.cf-on-role:hover{border-color:#4f6ef7;background:#f0f4ff;transform:translateY(-2px);}' +
      '.cf-on-role-ico{font-size:30px;}' +
      '.cf-on-role b{font-size:15px;color:#243;}' +
      '.cf-on-role .cf-on-sub{margin:0;font-size:12px;}' +
      '.cf-on-btn{background:#4f6ef7;color:#fff;border:0;border-radius:7px;padding:9px 15px;font-size:13px;cursor:pointer;}' +
      '.cf-on-btn:hover{filter:brightness(1.06);}' +
      '.cf-on-btn.big{display:block;width:100%;padding:13px;font-size:15px;}' +
      '.cf-on-btn.ghost{background:#eef1fa;color:#334;}' +
      '.cf-on-btn.danger{background:#fdecec;color:#c0392b;}' +
      '.cf-on-btn.sm{padding:7px 12px;font-size:12px;}' +
      '.cf-on-codebox{text-align:center;background:linear-gradient(135deg,#eef2ff,#f6f8ff);border:1px solid #d8e0f8;border-radius:11px;padding:14px;margin-bottom:12px;}' +
      '.cf-on-codebox.compact{text-align:left;padding:9px 12px;font-size:12px;color:#556;}' +
      '.cf-on-code{font-size:30px;font-weight:bold;letter-spacing:6px;color:#3454d1;margin:4px 0 10px;font-family:Consolas,monospace;}' +
      '.cf-on-card{border:1px solid #e3e8f2;border-radius:10px;padding:12px 14px;margin-bottom:10px;}' +
      '.cf-on-card-t{font-size:14px;font-weight:bold;color:#243;margin-bottom:8px;line-height:1.5;}' +
      '.cf-on-empty{font-size:13px;color:#99a;text-align:center;padding:14px 0;}' +
      '.cf-on-stus{display:flex;flex-wrap:wrap;gap:6px;}' +
      '.cf-on-stu{background:#eaf0ff;color:#3454d1;border-radius:20px;padding:4px 11px;font-size:12px;}' +
      '.cf-on-field{display:block;margin:9px 0;}' +
      '.cf-on-field>span{display:block;font-size:12px;color:#556;margin-bottom:5px;}' +
      '.cf-on-field input,.cf-on-field textarea,.cf-on-field select{width:100%;box-sizing:border-box;border:1px solid #ccd3e2;border-radius:7px;padding:8px;font-size:13px;font-family:inherit;}' +
      '.cf-on-stat-row{display:flex;align-items:center;gap:8px;margin:7px 0;font-size:12px;color:#445;}' +
      '.cf-on-stat-opt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '.cf-on-stat-opt.right{color:#1a8a4b;font-weight:bold;}' +
      '.cf-on-stat-bar{width:90px;height:8px;border-radius:5px;background:#eef1f7;overflow:hidden;flex-shrink:0;}' +
      '.cf-on-stat-bar i{display:block;height:100%;background:#4f6ef7;}' +
      '.cf-on-stat-num{width:66px;text-align:right;color:#778;flex-shrink:0;}' +
      '.cf-on-opt{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid #dbe2f2;border-radius:8px;background:#fff;padding:10px 12px;margin:7px 0;cursor:pointer;font-size:13px;color:#334;}' +
      '.cf-on-opt:hover:not(:disabled){border-color:#4f6ef7;background:#f3f6ff;}' +
      '.cf-on-opt b{width:20px;height:20px;line-height:20px;text-align:center;border-radius:50%;background:#eef1fa;color:#456;flex-shrink:0;}' +
      '.cf-on-opt span{flex:1;}' +
      '.cf-on-opt em{font-style:normal;color:#1a8a4b;font-size:12px;}' +
      '.cf-on-opt.picked{border-color:#1a8a4b;background:#eefaf3;}' +
      '.cf-on-opt.picked b{background:#1a8a4b;color:#fff;}' +
      '.cf-on-opt:disabled{cursor:default;}' +
      '.cf-on-code-tag{display:block;font-size:10px;font-weight:bold;letter-spacing:1px;color:#3454d1;background:#eaf0ff;border-radius:4px;padding:1px 4px;margin-top:2px;font-family:Consolas,monospace;}' +
      '.cf-on-dmbar{display:flex;gap:8px;}' +
      '.cf-on-dmbar input{flex:1;min-width:0;box-sizing:border-box;border:1px solid #ccd3e2;border-radius:7px;padding:8px 10px;font-size:13px;font-family:inherit;}' +
      '.cf-on-dmbar button{flex-shrink:0;}' +
      '.cf-on-rec-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}' +
      '.cf-on-rec-acts{display:flex;gap:6px;flex-shrink:0;}' +
      '.cf-on-wave{border:1px solid #e6ebf6;border-radius:8px;margin-top:8px;overflow:hidden;}' +
      '.cf-on-wave-h{display:flex;align-items:center;gap:8px;background:#f4f7ff;border-bottom:1px solid #e6ebf6;padding:6px 10px;font-size:12px;}' +
      '.cf-on-wave-tag{background:#4f6ef7;color:#fff;border-radius:4px;padding:2px 7px;font-weight:bold;}' +
      '.cf-on-wave-time{color:#3454d1;font-weight:bold;font-family:Consolas,monospace;}' +
      '.cf-on-wave-cnt{margin-left:auto;color:#778;}' +
      '.cf-on-wave-list{padding:4px 10px;max-height:220px;overflow-y:auto;}' +
      '.cf-on-rec-item{display:flex;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px dashed #edf0f7;font-size:12px;color:#334;line-height:1.5;}' +
      '.cf-on-rec-item:last-child{border-bottom:0;}' +
      '.cf-on-rec-time{color:#99a;font-family:Consolas,monospace;flex-shrink:0;}' +
      '.cf-on-rec-item b{color:#3454d1;flex-shrink:0;}' +
      '.cf-on-rec-item span:last-child{word-break:break-word;}';
    document.head.appendChild(s);
  }

  window.ClassFlowOnlinePanel = { open: open, close: close };
})();
