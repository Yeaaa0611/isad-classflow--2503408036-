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
            '<p class="cf-rp-hint">点开名单标记考勤（默认出勤）；<b>右键名单</b>可重命名。</p>' +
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
          '<label class="cf-rp-field"><span>选择文件导入（支持 .xlsx / .xls / .csv，自动识别「学号」「姓名」列）</span><input type="file" data-rp-setfile accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv"></label>' +
          '<label class="cf-rp-field"><span>或粘贴名单（每行一人：学号,姓名 或 姓名）</span><textarea data-rp-setdata rows="8" placeholder="20260001,张雨&#10;20260002,李明"></textarea></label>' +
        '</div>' +
        '<div class="cf-rp-importfoot"><button type="button" class="cf-rp-btn cf-rp-ghost" data-rp="importcancel2">取消</button>' +
        '<button type="button" class="cf-rp-btn" data-rp="importsave">保存名单</button></div>' +
      '</div>';
    document.body.appendChild(imp);

    /* 重命名浮层 —— 挂在 body，复用导入窗样式 */
    var ren = document.createElement("div");
    ren.id = "cfRosterRename";
    ren.className = "cf-rp-import";
    ren.hidden = true;
    ren.innerHTML =
      '<div class="cf-rp-importwin">' +
        '<div class="cf-rp-importhead"><span>✏️ 重命名名单</span><button type="button" class="cf-rp-back" data-rp="renamecancel">×</button></div>' +
        '<div class="cf-rp-importbody">' +
          '<label class="cf-rp-field"><span>新名称</span><input type="text" data-rp-reninput placeholder="输入新的班级/名单名称" maxlength="40"></label>' +
          '<p class="cf-rp-hint" data-rp-renold style="margin:2px 0 0;"></p>' +
        '</div>' +
        '<div class="cf-rp-importfoot"><button type="button" class="cf-rp-btn cf-rp-ghost" data-rp="renamecancel2">取消</button>' +
        '<button type="button" class="cf-rp-btn" data-rp="renamesave">保存</button></div>' +
      '</div>';
    document.body.appendChild(ren);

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

    wirePanel(wrap, imp, roll, ren);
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

  /* 从 Excel 二维数组里识别「学号」「姓名」列，生成结构化名单 */
  function parseExcel(rows, fname){
    var imp = el("cfRosterImport");
    var nameInput = imp.querySelector('[data-rp-setname]');
    var dataInput = imp.querySelector('[data-rp-setdata]');

    // 过滤空行
    var grid = rows.filter(function(r){
      return r && r.some(function(c){ return String(c).trim() !== ""; });
    });
    if(!grid.length){ alert("这个 Excel 里没有读到内容"); return; }

    // 定位表头行：找同时含「学号」「姓名」的行；找不到就默认第一行是表头
    var headerRow = -1, sidCol = -1, nameCol = -1;
    for(var i=0;i<grid.length && i<10;i++){
      var sid = -1, nm = -1;
      grid[i].forEach(function(c, j){
        var s = String(c).trim();
        if(!s) return;
        if(sid < 0 && /学号|编号|工号|账号|student\s*id|sid|no\.?/i.test(s)) sid = j;
        if(nm < 0 && /姓名|名字|学生|name/i.test(s)) nm = j;
      });
      if(sid >= 0 || nm >= 0){ headerRow = i; sidCol = sid; nameCol = nm; break; }
    }
    if(headerRow < 0){ headerRow = 0; sidCol = 0; nameCol = grid[0].length > 1 ? 1 : -1; }

    // 若只识别到「姓名」没识别到「学号」，尝试从剩余列里找形如学号的值
    var start = headerRow + 1;
    var list = [];
    for(var r=start;r<grid.length;r++){
      var row = grid[r];
      var sid = sidCol >= 0 ? String(row[sidCol] == null ? "" : row[sidCol]).trim() : "";
      var nm  = nameCol >= 0 ? String(row[nameCol] == null ? "" : row[nameCol]).trim() : "";
      if(!nm) continue;
      // 学号可能是数字，规范化（去掉 Excel 自动加的 .0）
      if(sidCol < 0) sid = "";
      if(sid && /^\d+(\.0+)?$/.test(sid)) sid = sid.replace(/\.0+$/, "");
      list.push({ 学号:sid, 姓名:nm, 状态:"出勤" });
    }

    if(!list.length){ alert("没有识别到「学号 / 姓名」列，请确认 Excel 第一行是表头（含 学号、姓名 两列）"); return; }

    // 回填到粘贴框预览（学号,姓名 每行一条），并自动用文件名做名单名
    dataInput.value = list.map(function(x){ return x.学号 ? (x.学号 + "," + x.姓名) : x.姓名; }).join("\n");
    if(!nameInput.value.trim()){
      var base = (fname || "").replace(/\.[^.]+$/, "") || "导入名单";
      nameInput.value = base;
    }
    var msg = "已识别 " + list.length + " 名学生";
    if(sidCol < 0){ msg += "（未找到「学号」列，仅导入姓名）"; }
    else if(nameCol < 0){ msg += "（未找到「姓名」列）"; }
    alert(msg + "。确认无误后点「保存名单」。");
  }

  function wirePanel(wrap, imp, roll, ren){
    var renameIdx = -1;

    /* 右键名单项 → 打开重命名浮层 */
    wrap.addEventListener("contextmenu", function(e){
      var item = e.target.closest ? e.target.closest(".cf-rp-setitem") : null;
      if(!item) return; /* 不在名单项上，保留浏览器默认右键菜单 */
      e.preventDefault();
      renameIdx = parseInt(item.getAttribute("data-i"), 10);
      var s = sets[renameIdx];
      if(!s) return;
      ren.querySelector('[data-rp-reninput]').value = s.name;
      ren.querySelector('[data-rp-renold]').textContent = "原名称：" + s.name;
      ren.hidden = false;
      var input = ren.querySelector('[data-rp-reninput]');
      input.focus();
      input.select();
    });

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
        if(!text.trim()){ alert("请先选择 Excel/文本文件，或粘贴名单"); return; }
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
      var name = (f.name || "").toLowerCase();
      var isExcel = /\.(xlsx|xls)$/.test(name);
      if(isExcel){
        /* Excel：解析第一张工作表，按表头识别「学号」「姓名」列 */
        var r = new FileReader();
        r.onload = function(){
          try {
            var wb = XLSX.read(new Uint8Array(r.result), { type: "array" });
            var sn = wb.SheetNames[0];
            var ws = wb.Sheets[sn];
            var rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
            parseExcel(rows, f.name);
          } catch(err){
            alert("解析 Excel 失败：" + (err && err.message ? err.message : err));
          }
        };
        r.readAsArrayBuffer(f);
        return;
      }
      /* 文本类：直接读入粘贴框 */
      var rt = new FileReader();
      rt.onload = function(){ imp.querySelector('[data-rp-setdata]').value = String(rt.result || ""); };
      rt.readAsText(f, "UTF-8");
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

    /* 重命名浮层事件 */
    ren.addEventListener("click", function(e){
      var t = e.target;
      if(e.target === this){ this.hidden = true; return; }
      var act = t.closest ? t.closest("[data-rp]") : null;
      if(!act) return;
      var a = act.getAttribute("data-rp");
      if(a === "renamecancel" || a === "renamecancel2"){ ren.hidden = true; }
      else if(a === "renamesave"){
        var v = ren.querySelector('[data-rp-reninput]').value.trim();
        if(!v){ alert("名称不能为空"); return; }
        if(renameIdx < 0 || !sets[renameIdx]){ ren.hidden = true; return; }
        sets[renameIdx].name = v;
        saveSets(sets);
        ren.hidden = true;
        /* 若当前正打开这个名单，同步详情标题 */
        if(currentIdx === renameIdx){
          el("cfRosterPanel").querySelector(".cf-rp-title").textContent = v;
        }
        renderList();
      }
    });
    /* 重命名输入框：回车保存、Esc 取消 */
    ren.querySelector('[data-rp-reninput]').addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); ren.querySelector('[data-rp="renamesave"]').click(); }
      else if(e.key === "Escape"){ ren.hidden = true; }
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
