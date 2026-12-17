/* ClassFlow 名单悬浮窗（桌面悬浮窗式，浮在教材之上）
   供 demo.html 与 roster.html 共用：多份命名名单 + 三态考勤 + 出勤内随机点名。
   注意：导入子窗与点名结果浮层挂在 body 上（而非悬浮窗内），
   避免父级 transform 把 position:fixed 子元素困在包含块内导致定位错乱。 */

(function(){
  var KEY = "cf_roster_sets_v1";
  var STATUS = ["出勤", "请假", "旷课"];

  function loadSets(){
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch(e){ return []; }
  }
  function saveSets(sets){
    try { localStorage.setItem(KEY, JSON.stringify(sets)); } catch(e){}
  }
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }

  var sets = loadSets();
  if(!sets.length){
    sets = [{ name:"演示班", list:[
      {学号:"20260001",姓名:"张雨",状态:"出勤"},{学号:"20260002",姓名:"李明",状态:"出勤"},
      {学号:"20260003",姓名:"王芳",状态:"请假"},{学号:"20260004",姓名:"赵磊",状态:"出勤"},
      {学号:"20260005",姓名:"陈静",状态:"旷课"},{学号:"20260006",姓名:"刘洋",状态:"出勤"},
      {学号:"20260007",姓名:"周敏",状态:"出勤"},{学号:"20260008",姓名:"吴昊",状态:"出勤"}
    ]}];
    saveSets(sets);
  }
  var currentIdx = -1;

  function hash(str){ var h=2166136261; for(var i=0;i<str.length;i++){ h^=str.charCodeAt(i); h=Math.imul(h,16777619);} return h>>>0; }
  function mulberry32(a){ return function(){ a|=0; a=(a+0x6D2B79F5)|0; var t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }

  function el(id){ return document.getElementById(id); }

  /* 注入悬浮窗主体（仅卡片本体，无浮层） */
  function ensurePanel(){
    if(el("cfRosterPanel")) return el("cfRosterPanel");
    var wrap = document.createElement("div");
    wrap.id = "cfRosterPanel";
    wrap.className = "cf-roster-panel";
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="cf-rp-card">' +
        '<div class="cf-rp-head"><b>👥 名单管理</b><button type="button" class="cf-rp-close" data-rp="close">×</button></div>' +
        '<div class="cf-rp-body">' +
          '<div class="cf-rp-view" data-rp-view="list">' +
            '<button type="button" class="cf-rp-btn cf-rp-full" data-rp="import">＋ 导入新名单</button>' +
            '<p class="cf-rp-hint">每个名单可自行命名，点开即可标记考勤；状态默认「出勤」。</p>' +
            '<ul class="cf-rp-setlist"></ul>' +
          '</div>' +
          '<div class="cf-rp-view" data-rp-view="open" style="display:none">' +
            '<div class="cf-rp-backrow"><button type="button" class="cf-rp-back" data-rp="back">← 返回</button></div>' +
            '<p class="cf-rp-title"></p><p class="cf-rp-meta"></p>' +
            '<div class="cf-rp-rollbar"><button type="button" class="cf-rp-roll" data-rp="roll">🎲 随机点名</button>' +
            '<span class="cf-rp-rolltip">仅从「出勤」的学生中抽取</span></div>' +
            '<ul class="cf-rp-stulist"></ul>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    /* 导入子窗 —— 挂在 body，独立定位 */
    var imp = document.createElement("div");
    imp.id = "cfRosterImport";
    imp.className = "cf-rp-import";
    imp.hidden = true;
    imp.innerHTML =
      '<div class="cf-rp-importwin">' +
        '<div class="cf-rp-importhead"><span>导入名单</span><button type="button" class="cf-rp-back" data-rp="importcancel">×</button></div>' +
        '<div class="cf-rp-importbody">' +
          '<label class="cf-rp-field"><span>名单名称（可自定义）</span><input type="text" data-rp-setname placeholder="例如：1班、周二第1节…"></label>' +
          '<label class="cf-rp-field"><span>粘贴名单（每行一人：学号,姓名 或 姓名）</span><textarea data-rp-setdata rows="8" placeholder="20260001,张雨&#10;20260002,李明"></textarea></label>' +
          '<label class="cf-rp-field"><span>或选择文件（.csv / .tsv / .txt）</span><input type="file" data-rp-setfile accept=".csv,.tsv,.txt,text/csv"></label>' +
        '</div>' +
        '<div class="cf-rp-importfoot"><button type="button" class="cf-rp-btn cf-rp-ghost" data-rp="importcancel2">取消</button>' +
        '<button type="button" class="cf-rp-btn" data-rp="importsave">保存名单</button></div>' +
      '</div>';
    document.body.appendChild(imp);

    /* 点名结果浮层 —— 挂在 body，独立定位 */
    var roll = document.createElement("div");
    roll.id = "cfRosterRoll";
    roll.className = "cf-rp-rolloverlay";
    roll.hidden = true;
    roll.innerHTML =
      '<div class="cf-rp-rollcard"><div class="cf-rp-lbl">🎲 随机点到</div>' +
      '<div class="cf-rp-who"></div><div class="cf-rp-sid2"></div>' +
      '<button type="button" class="cf-rp-btn" data-rp="rollagain">再抽一次</button>' +
      '<button type="button" class="cf-rp-btn cf-rp-ghost" data-rp="rollok">完成</button></div>';
    document.body.appendChild(roll);

    wirePanel(wrap, imp, roll);
    return wrap;
  }

  function q(sel){ return document.querySelector(sel); }

  function renderList(){
    var ul = el("cfRosterPanel").querySelector(".cf-rp-setlist");
    if(!sets.length){ ul.innerHTML = '<li class="cf-rp-empty">还没有名单，点上方「导入新名单」开始。</li>'; return; }
    var html = "";
    sets.forEach(function(s, i){
      var out = s.list.filter(function(x){ return x.状态 === "出勤"; }).length;
      html += '<li class="cf-rp-setitem" data-i="' + i + '">' +
        '<span class="cf-rp-nm">' + esc(s.name) + '</span>' +
        '<span class="cf-rp-cnt">' + s.list.length + ' 人 · 出勤 ' + out + '</span>' +
        '<button type="button" class="cf-rp-del" data-del="' + i + '">🗑</button></li>';
    });
    ul.innerHTML = html;
  }

  function renderOpen(){
    var panel = el("cfRosterPanel");
    var s = sets[currentIdx];
    panel.querySelector(".cf-rp-title").textContent = s.name;
    var out = s.list.filter(function(x){ return x.状态 === "出勤"; }).length;
    var leave = s.list.filter(function(x){ return x.状态 === "请假"; }).length;
    var absent = s.list.filter(function(x){ return x.状态 === "旷课"; }).length;
    panel.querySelector(".cf-rp-meta").textContent = "共 " + s.list.length + " 人 · 出勤 " + out + " · 请假 " + leave + " · 旷课 " + absent + "　（点击姓名切换考勤）";
    var html = "";
    s.list.forEach(function(x, i){
      html += '<li class="cf-rp-stu" data-stu="' + i + '">' +
        '<span class="cf-rp-name">' + esc(x.姓名) + '</span>' +
        '<span class="cf-rp-sid">' + esc(x.学号) + '</span>' +
        '<span class="cf-rp-status cf-rp-st-' + esc(x.状态) + '">' + esc(x.状态) + '</span></li>';
    });
    panel.querySelector(".cf-rp-stulist").innerHTML = html;
  }

  function showView(name){
    var panel = el("cfRosterPanel");
    panel.querySelector('[data-rp-view="list"]').style.display = name === "list" ? "" : "none";
    panel.querySelector('[data-rp-view="open"]').style.display = name === "open" ? "" : "none";
  }

  function toggleStatus(i){
    var s = sets[currentIdx].list[i];
    var idx = STATUS.indexOf(s.状态);
    s.状态 = STATUS[(idx + 1) % STATUS.length];
    saveSets(sets);
    renderOpen();
  }

  function doRoll(){
    var s = sets[currentIdx];
    var present = s.list.filter(function(x){ return x.状态 === "出勤"; });
    var who = el("cfRosterRoll").querySelector(".cf-rp-who");
    var sid = el("cfRosterRoll").querySelector(".cf-rp-sid2");
    if(!present.length){
      who.textContent = "—";
      sid.textContent = "当前没有「出勤」的学生，无法点名";
    } else {
      var picked = present[Math.floor(mulberry32(hash(s.name + "|" + Date.now()))() * present.length)];
      who.textContent = picked.姓名;
      sid.textContent = picked.学号 ? ("学号 " + picked.学号) : "";
    }
    el("cfRosterRoll").hidden = false;
  }

  function parseLines(text){
    var out = [];
    text.split(/\r?\n/).forEach(function(line){
      var t = line.trim();
      if(!t) return;
      var parts = t.split(/[,\t，]/).map(function(x){ return x.trim(); }).filter(Boolean);
      var sid = "", name = "";
      if(parts.length >= 2){ sid = parts[0]; name = parts[1]; }
      else if(parts.length === 1){ name = parts[0]; }
      if(name) out.push({ 学号:sid, 姓名:name, 状态:"出勤" });
    });
    return out;
  }

  function wirePanel(wrap, imp, roll){
    wrap.addEventListener("click", function(e){
      var t = e.target;
      var act = t.closest ? t.closest("[data-rp]") : null;
      if(act){
        var a = act.getAttribute("data-rp");
        if(a === "close"){ wrap.hidden = true; }
        else if(a === "import"){
          imp.querySelector('[data-rp-setname]').value = "";
          imp.querySelector('[data-rp-setdata]').value = "";
          imp.querySelector('[data-rp-setfile]').value = "";
          imp.hidden = false;
        }
        else if(a === "back"){ showView("list"); renderList(); }
        else if(a === "roll"){ doRoll(); }
        return;
      }
      var del = t.closest ? t.closest("[data-del]") : null;
      if(del){
        var i = parseInt(del.getAttribute("data-del"), 10);
        if(confirm('删除名单「' + sets[i].name + '」？')){ sets.splice(i, 1); saveSets(sets); renderList(); }
        return;
      }
      var item = t.closest ? t.closest(".cf-rp-setitem") : null;
      if(item && !t.closest("[data-del]")){
        currentIdx = parseInt(item.getAttribute("data-i"), 10);
        renderOpen();
        showView("open");
        return;
      }
      var stu = t.closest ? t.closest(".cf-rp-stu") : null;
      if(stu){ toggleStatus(parseInt(stu.getAttribute("data-stu"), 10)); }
    });

    /* 导入子窗事件 */
    imp.addEventListener("click", function(e){
      var t = e.target;
      var act = t.closest ? t.closest("[data-rp]") : null;
      if(!act) return;
      var a = act.getAttribute("data-rp");
      if(a === "importcancel" || a === "importcancel2"){ imp.hidden = true; }
      else if(a === "importsave"){
        var name = imp.querySelector('[data-rp-setname]').value.trim() || "未命名名单";
        var text = imp.querySelector('[data-rp-setdata]').value;
        if(!text.trim()){ alert("请先粘贴名单或选择文件"); return; }
        var list = parseLines(text);
        if(!list.length){ alert("没有读到有效行（每行：学号,姓名 或 姓名）"); return; }
        sets.push({ name:name, list:list });
        saveSets(sets);
        imp.hidden = true;
        renderList();
      }
    });
    imp.querySelector('[data-rp-setfile]').addEventListener("change", function(e){
      var f = e.target.files && e.target.files[0];
      if(!f) return;
      var r = new FileReader();
      r.onload = function(){ imp.querySelector('[data-rp-setdata]').value = String(r.result || ""); };
      r.readAsText(f, "UTF-8");
    });

    /* 点名结果浮层事件 */
    roll.addEventListener("click", function(e){
      var t = e.target;
      if(e.target === this){ this.hidden = true; return; }
      var act = t.closest ? t.closest("[data-rp]") : null;
      if(!act) return;
      var a = act.getAttribute("data-rp");
      if(a === "rollagain"){ doRoll(); }
      else if(a === "rollok"){ roll.hidden = true; }
    });
  }

  window.ClassFlowRosterPanel = {
    open: function(){
      ensurePanel();
      el("cfRosterPanel").hidden = false;
      renderList();
      showView("list");
    }
  };
})();
