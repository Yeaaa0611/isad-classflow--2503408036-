/* ==========================================================
   ClassFlow 题库悬浮屏（上课演示）
   - 居中悬浮小屏，浮在教材上
   - 左上角「＋上传」按钮：上传题目到某个库，库可新建并命名
   - 视图1 库列表：一条一条展示各题库（命名 + 题目数），点开进入
   - 视图2 库内题目：展示该库上传的题目
   - 数据用独立 localStorage key 存储，不污染 classflow.js 核心状态
   ========================================================== */
(function(){
  "use strict";
  var LS_KEY = "cf_quiz_bank_v1";

  function byId(id){ return document.getElementById(id); }
  function esc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function notify(msg, warn){
    var t = document.createElement("div");
    t.className = "cf-qz-notify" + (warn ? " warn" : "");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function(){ if(t.parentNode) t.parentNode.removeChild(t); }, 1800);
  }

  /* 数据层：{ banks:[{id, name, questions:[{id, stem, options:[], answer_index}]}] } */
  function seedData(){
    /* 预置三个有题目的题库（首次打开时写入） */
    return { banks: [
      {
        id: 1, name: "第1章 信息系统与智能体概述", questions: [
          { id: 1, stem: "信息系统的核心组成不包括下列哪一项？", options: ["硬件", "软件", "数据与人员", "财务报表"], answer_index: 3 },
          { id: 2, stem: "智能体（Agent）的基本特征包括：", options: ["自主性、反应性、社会性", "唯一性、封闭性、静态性", "确定性、无记忆、孤立", "仅感知、不决策"], answer_index: 0 },
          { id: 3, stem: "下列哪项属于信息系统的数据资源？", options: ["服务器", "操作系统", "客户记录", "网络协议"], answer_index: 2 }
        ]
      },
      {
        id: 2, name: "第3章 需求分析", questions: [
          { id: 1, stem: "需求分析阶段的核心产出是什么？", options: ["需求规格说明书", "项目计划", "测试报告", "用户手册"], answer_index: 0 },
          { id: 2, stem: "功能需求与非功能需求的主要区别在于：", options: ["前者描述系统做什么，后者描述系统的质量属性", "前者描述性能，后者描述功能", "两者没有区别", "前者是用户提的，后者是开发提的"], answer_index: 0 },
          { id: 3, stem: "用例图主要用于描述：", options: ["系统与外部的交互", "数据库表结构", "程序执行流程", "硬件部署"], answer_index: 0 }
        ]
      },
      {
        id: 3, name: "第4章 总体设计与架构", questions: [
          { id: 1, stem: "模块划分应遵循的主要原则是：", options: ["高内聚、低耦合", "低内聚、高耦合", "无内聚、无耦合", "越细越好"], answer_index: 0 },
          { id: 2, stem: "C/S 与 B/S 架构的本质区别在于：", options: ["客户端形态与业务逻辑分布", "是否有数据库", "是否联网", "编程语言不同"], answer_index: 0 },
          { id: 3, stem: "总体设计阶段确定的是系统的：", options: ["总体结构与模块划分", "每行代码实现", "测试用例", "用户培训方案"], answer_index: 0 }
        ]
      }
    ]};
  }
  function loadData(){
    try {
      var d = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if(d && Array.isArray(d.banks)) return d;
    } catch(e){}
    /* 首次：写入预置题库并返回 */
    var seed = seedData();
    saveData(seed);
    return seed;
  }
  function saveData(d){
    try { localStorage.setItem(LS_KEY, JSON.stringify(d)); } catch(e){}
  }
  function findBank(data, id){
    for(var i = 0; i < data.banks.length; i++){ if(String(data.banks[i].id) === String(id)) return data.banks[i]; }
    return null;
  }

  var panel = null;
  var currentBankId = null; /* 当前查看的库 id，null 表示库列表视图 */

  function ensurePanel(){
    if(panel) return panel;
    panel = document.createElement("div");
    panel.className = "cf-quiz-panel";
    panel.id = "cfQuizBankPanel";
    panel.hidden = true;
    panel.innerHTML =
      '<div class="cf-qz-card">' +
        '<div class="cf-qz-head"><b>📚 题库</b>' +
          '<div class="cf-qz-head-r">' +
            '<button type="button" class="cf-qz-upload" data-qb="upload">＋ 上传</button>' +
            '<button type="button" class="cf-qz-close" data-qb="close" aria-label="关闭">×</button>' +
          '</div>' +
        '</div>' +
        '<div class="cf-qz-body" id="cfQbBody"></div>' +
      '</div>';
    document.body.appendChild(panel);
    wirePanel();
    return panel;
  }

  function wirePanel(){
    panel.addEventListener("click", function(e){
      var t = e.target;
      var btn = t.closest ? t.closest("[data-qb]") : null;
      if(btn){
        var act = btn.getAttribute("data-qb");
        if(act === "close"){ panel.hidden = true; return; }
        if(act === "upload"){ openUpload(); return; }
        if(act === "back"){ currentBankId = null; renderBody(); return; }
        if(act === "openBank"){
          currentBankId = btn.getAttribute("data-id");
          renderBody();
          return;
        }
        if(act === "delBank"){
          var did = btn.getAttribute("data-id");
          var data = loadData();
          var b = findBank(data, did);
          if(b && confirm("确定删除题库「" + b.name + "」吗？其中 " + b.questions.length + " 道题将一并删除。")){
            data.banks = data.banks.filter(function(x){ return String(x.id) !== String(did); });
            saveData(data);
            if(String(currentBankId) === String(did)) currentBankId = null;
            renderBody();
            notify("已删除题库");
          }
          return;
        }
        if(act === "delQuestion"){
          var qid = btn.getAttribute("data-qid");
          var bid = btn.getAttribute("data-bid");
          var data = loadData();
          var bank = findBank(data, bid);
          if(bank){
            bank.questions = bank.questions.filter(function(q){ return String(q.id) !== String(qid); });
            saveData(data);
            renderBody();
            notify("已删除题目");
          }
          return;
        }
      }
    });
  }

  /* 上传弹窗独立绑定（uploadWin 是 body 级元素，不在 panel 内部） */
  function wireUpload(){
    uploadWin.addEventListener("click", function(e){
      var t = e.target;
      var ub = t.closest ? t.closest("[data-qb-upload]") : null;
      if(ub) handleUploadClick(ub.getAttribute("data-qb-upload"));
    });
    var fileInput = byId("cfQbDocFile");
    if(fileInput) fileInput.addEventListener("change", handleDocFileChange);
    var typeSel = byId("cfQbType");
    if(typeSel) typeSel.addEventListener("change", function(){
      var isShort = this.value === "short";
      byId("cfQbChoiceFields").style.display = isShort ? "none" : "";
      byId("cfQbShortFields").style.display = isShort ? "" : "none";
    });
  }

  /* ================= 文档识别 ================= */
  function answerToIndex(ans, opts){
    var a = String(ans == null ? "" : ans).trim();
    /* 形如「C　由相互联系…」：答案字母后紧跟答案文本，先取开头字母/序号 */
    var m = a.match(/^([A-Da-d])(?:[\s\u3000.、．:：]|$)/);
    if(m) return m[1].toUpperCase().charCodeAt(0) - 65;
    var n = a.match(/^([1-4])(?:[\s\u3000.、．:：]|$)/);
    if(n) return parseInt(n[1], 10) - 1;
    /* 去掉「A. 」类前缀后再与选项文本精确匹配 / 包含匹配 */
    var cleaned = a.replace(/^(?:[A-Da-d1-4])[\s\u3000.、．:：]+/, "").trim();
    for(var i = 0; i < opts.length; i++){ if(opts[i] === a || opts[i] === cleaned) return i; }
    for(var i = 0; i < opts.length; i++){ if(cleaned && cleaned.indexOf(opts[i]) >= 0) return i; }
    return 0;
  }

  /* 题型自动识别：有≥2个选项 → 选择题；否则（含题干提示或文本答案）→ 简答题 */
  var SHORT_HINT = /简答|简述|论述|试述|说明|什么是|为什么|如何|怎样|谈谈|阐述|列举|计算题?/;
  function detectType(stem, opts, ansText){
    if(opts && opts.length >= 2) return "choice";
    var a = String(ansText == null ? "" : ansText).trim();
    if(SHORT_HINT.test(String(stem || "")) || a.length > 1) return "short";
    return "short";
  }
  /* 规范化题目对象：兼容旧数据（无 type），保证 options 是数组、answer_index 是数字 */
  function normQuestion(q){
    q.options = q.options || [];
    if(q.type !== "short" && q.type !== "choice") q.type = detectType(q.stem, q.options, q.answer_text);
    if(q.type === "short"){
      q.answer_text = q.answer_text == null ? "" : String(q.answer_text);
      q.answer_index = 0;
    } else {
      if(typeof q.answer_index !== "number") q.answer_index = 0;
    }
    return q;
  }

  /* 题目数组 → 预览文本
     选择题：题干｜选项A｜…｜答案   简答题：简答｜题干｜答案文本 */
  function questionsToPreview(qs){
    return qs.map(function(q){
      if(q.type === "short") return "简答｜" + q.stem + "｜" + (q.answer_text || "");
      var parts = [q.stem].concat(q.options);
      parts.push("ABCD"[q.answer_index] || "A");
      return parts.join("｜");
    }).join("\n");
  }

  /* 预览文本 → 题目数组
     选择题：题干｜选项A｜…｜答案   简答题：简答｜题干｜答案文本 */
  function previewToQuestions(text){
    var out = [];
    String(text || "").split(/\r?\n/).forEach(function(line){
      var t = line.trim();
      if(!t) return;
      var parts = t.replace(/\|/g, "｜").split("｜").map(function(x){ return x.trim(); });
      /* 简答题：简答｜题干｜答案（答案可含 ｜，合并剩余段） */
      if(/^简答(题)?$/.test(parts[0])){
        var sStem = parts[1] || "";
        var sAns = parts.slice(2).join("｜").trim();
        if(sStem){ out.push(normQuestion({ type:"short", stem:sStem, options:[], answer_text:sAns })); }
        return;
      }
      if(parts.length < 3) return;
      var ans = parts.pop();
      var stem = parts.shift();
      var opts = parts.filter(function(x){ return x !== ""; });
      if(!stem || opts.length < 2) return;
      out.push(normQuestion({ type:"choice", stem:stem, options:opts, answer_index:answerToIndex(ans, opts) }));
    });
    return out;
  }

  /* Excel 二维数组 → 题目数组 */
  function parseQuestionsFromExcel(rows){
    var grid = (rows || []).filter(function(r){
      return r && r.some(function(c){ return String(c == null ? "" : c).trim() !== ""; });
    });
    if(!grid.length) return [];
    var headerRow = -1, stemCol = -1, optCols = [], ansCol = -1;
    for(var i = 0; i < grid.length && i < 10; i++){
      var sc = -1, oc = [], ac = -1;
      grid[i].forEach(function(c, j){
        var s = String(c == null ? "" : c).trim();
        if(!s) return;
        if(/答案|answer/i.test(s)){ if(ac < 0) ac = j; }
        else if(/题干|题目|问题|question|stem/i.test(s)){ if(sc < 0) sc = j; }
        else if(/^选项|^option|^[A-Da-d]$/i.test(s)){ oc.push(j); }
      });
      if(sc >= 0){ headerRow = i; stemCol = sc; optCols = oc; ansCol = ac; break; }
    }
    if(headerRow < 0){ headerRow = 0; stemCol = 0; optCols = [1, 2, 3, 4]; ansCol = 5; }
    /* 检测是否有「题型」列 */
    var typeCol = -1;
    grid[headerRow].forEach(function(c, j){
      if(/题型|类型|type/i.test(String(c == null ? "" : c).trim())) typeCol = j;
    });
    var qs = [];
    for(var r = headerRow + 1; r < grid.length; r++){
      var row = grid[r];
      var stem = stemCol >= 0 ? String(row[stemCol] == null ? "" : row[stemCol]).trim() : "";
      if(!stem) continue;
      var opts = [];
      if(optCols.length === 1){
        var cell = String(row[optCols[0]] == null ? "" : row[optCols[0]]);
        opts = cell.split(/[|｜\/、\r\n]+/).map(function(x){ return x.trim(); }).filter(Boolean);
      } else {
        opts = optCols.map(function(j){ return String(row[j] == null ? "" : row[j]).trim(); }).filter(Boolean);
      }
      var ansRaw = ansCol >= 0 ? String(row[ansCol] == null ? "" : row[ansCol]).trim() : "";
      var typeRaw = typeCol >= 0 ? String(row[typeCol] == null ? "" : row[typeCol]).trim() : "";
      var isShort = /简答|问答|填空|主观|short/i.test(typeRaw) || (opts.length < 2 && ansRaw.length > 1);
      if(isShort){
        qs.push(normQuestion({ type:"short", stem:stem, options:[], answer_text:ansRaw }));
      } else if(opts.length >= 2){
        qs.push(normQuestion({ type:"choice", stem:stem, options:opts, answer_index:answerToIndex(ansRaw, opts) }));
      }
    }
    return qs;
  }

  /* 纯文本 → 题目数组：优先按行分隔符，否则按「题干/A./答案：」块解析 */
  function parseQuestionsFromText(text){
    var lines = String(text || "").split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
    if(!lines.length) return [];
    var pipeCount = lines.filter(function(l){ return l.indexOf("｜") >= 0 || l.indexOf("|") >= 0; }).length;
    if(pipeCount >= Math.ceil(lines.length / 2)) return previewToQuestions(text);

    var qs = [], cur = null;
    function flush(){
      if(!cur) return;
      var opts = cur.options.filter(Boolean);
      if(opts.length >= 2){
        qs.push(normQuestion({ type:"choice", stem:cur.stem, options:opts, answer_index:answerToIndex(cur.ansRaw || "", opts) }));
      } else if(cur.ansRaw && cur.stem){
        qs.push(normQuestion({ type:"short", stem:cur.stem, options:[], answer_text:cur.ansRaw }));
      }
      cur = null;
    }
    lines.forEach(function(l){
      var mm = l.match(/^([A-Da-d])[.、．:：]\s*(.+)$/);
      if(mm){
        if(cur){ cur.options[mm[1].toUpperCase().charCodeAt(0) - 65] = mm[2].trim(); }
        return;
      }
      var am = l.match(/^答案[:：]?\s*(.+)$/);
      if(am){
        if(cur){ cur.ansRaw = am[1].trim(); flush(); }
        return;
      }
      /* 题干编号：支持「1.」单选与「S01.」主观题/简答题（字母前缀+数字） */
      var sm = l.match(/^(?:[A-Za-z]\s*)?\d+[.、．]\s*(.+)$/);
      if(sm){ flush(); cur = { stem: sm[1].trim(), options: [], ansRaw:"" }; return; }
      if(cur && !cur.stem) cur.stem = l;
    });
    flush();
    return qs;
  }

  function handleDocFileChange(e){
    var f = e.target.files && e.target.files[0];
    if(!f) return;
    var name = (f.name || "").toLowerCase();
    var tip = byId("cfQbDocTip");
    function apply(qs){
      if(!qs.length){
        byId("cfQbDocPreview").value = "";
        tip.textContent = "未能从「" + f.name + "」识别到题目，请检查格式（首行表头：题干｜选项A｜…｜答案）。";
        return;
      }
      byId("cfQbDocPreview").value = questionsToPreview(qs);
      tip.textContent = "已从「" + f.name + "」识别 " + qs.length + " 道题，核对后点「批量导入识别的题目」。";
      notify("识别到 " + qs.length + " 道题");
    }
    if(/\.(xlsx|xls)$/.test(name)){
      if(typeof XLSX === "undefined"){ notify("Excel 解析库未加载", true); return; }
      var r = new FileReader();
      r.onload = function(){
        try {
          var wb = XLSX.read(new Uint8Array(r.result), { type: "array" });
          var ws = wb.Sheets[wb.SheetNames[0]];
          var rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
          apply(parseQuestionsFromExcel(rows));
        } catch(err){ notify("解析 Excel 失败：" + (err && err.message ? err.message : err), true); }
      };
      r.readAsArrayBuffer(f);
    } else {
      var rt = new FileReader();
      rt.onload = function(){ apply(parseQuestionsFromText(String(rt.result || ""))); };
      rt.readAsText(f, "UTF-8");
    }
  }

  /* ================= 视图渲染 ================= */

  /* 库列表视图：一条一条展示题库 */
  function renderBankList(data){
    var head = '<div class="cf-qb-toolbar">' +
      '<div class="cf-qb-count">共 ' + data.banks.length + ' 个题库</div>' +
    '</div>';
    if(!data.banks.length){
      return head + '<div class="cf-qz-empty">还没有题库。点左上角「＋ 上传」新建一个题库并上传题目吧。</div>';
    }
    var items = data.banks.map(function(b){
      return '<div class="cf-qb-bank" data-qb="openBank" data-id="' + b.id + '">' +
        '<div class="cf-qb-bank-info">' +
          '<div class="cf-qb-bank-name">📚 ' + esc(b.name) + '</div>' +
          '<div class="cf-qb-bank-meta">' + b.questions.length + ' 道题</div>' +
        '</div>' +
        '<button type="button" class="cf-qz-btn sm danger" data-qb="delBank" data-id="' + b.id + '">删除</button>' +
      '</div>';
    }).join("");
    return head + '<div class="cf-qb-bank-list">' + items + '</div>';
  }

  /* 库内题目视图 */
  function renderBankDetail(data, bank){
    var head = '<div class="cf-qb-toolbar">' +
      '<button type="button" class="cf-qz-btn ghost" data-qb="back">← 返回题库</button>' +
      '<div class="cf-qb-count">' + esc(bank.name) + ' · ' + bank.questions.length + ' 道题</div>' +
    '</div>';
    if(!bank.questions.length){
      return head + '<div class="cf-qz-empty">这个题库还没有题目，点左上角「＋ 上传」添加。</div>';
    }
    var list = bank.questions.map(function(q){
      var isShort = q.type === "short";
      var typeTag = '<span style="font-size:11px;padding:1px 8px;border-radius:10px;' +
        (isShort ? 'background:#eef2ff;color:#3454d1;' : 'background:#e7f4f0;color:#1f6b5c;') + '">' +
        (isShort ? '简答' : '选择') + '</span>';
      var optHtml = isShort ? '' :
        '<div class="cf-qb-q-opts">' + q.options.map(function(o, i){ return '<span class="cf-qz-opt">' + "ABCD"[i] + ". " + esc(o) + '</span>'; }).join("") + '</div>';
      var ansHtml = isShort
        ? '<span class="cf-qz-ans">参考答案：' + esc(q.answer_text || '（未填）') + '</span>'
        : '<span class="cf-qz-ans">答案 ' + "ABCD"[q.answer_index] + '</span>';
      return '<div class="cf-qb-question">' +
        '<div class="cf-qb-q-stem">' + typeTag + ' ' + esc(q.stem) + '</div>' +
        optHtml +
        '<div class="cf-qb-q-foot">' +
          ansHtml +
          '<span class="cf-qb-sp"></span>' +
          '<button type="button" class="cf-qz-btn sm danger" data-qb="delQuestion" data-bid="' + bank.id + '" data-qid="' + q.id + '">删除</button>' +
        '</div>' +
      '</div>';
    }).join("");
    return head + '<div class="cf-qb-q-list">' + list + '</div>';
  }

  function renderBody(){
    var data = loadData();
    var body = byId("cfQbBody");
    if(currentBankId != null){
      var bank = findBank(data, currentBankId);
      if(!bank){ currentBankId = null; body.innerHTML = renderBankList(data); return; }
      body.innerHTML = renderBankDetail(data, bank);
    } else {
      body.innerHTML = renderBankList(data);
    }
  }

  /* ================= 上传弹窗 ================= */
  var uploadWin = null;
  function ensureUpload(){
    if(uploadWin) return uploadWin;
    uploadWin = document.createElement("div");
    uploadWin.className = "cf-rp-import";
    uploadWin.id = "cfQbUpload";
    uploadWin.hidden = true;
    uploadWin.innerHTML =
      '<div class="cf-rp-importwin" style="width:460px;">' +
        '<div class="cf-rp-importhead"><span>上传题目到题库</span><button type="button" class="cf-qz-close" data-qb-upload="cancel" aria-label="关闭">×</button></div>' +
        '<div class="cf-rp-importbody">' +
          '<label class="cf-rp-field"><span>选择题库（或下方新建）</span>' +
            '<select id="cfQbBankSelect"></select>' +
          '</label>' +
          '<label class="cf-rp-field"><span>新建题库名称（留空则用上方所选）</span>' +
            '<input id="cfQbNewName" type="text" maxlength="40" placeholder="例如：第3章 需求分析">' +
          '</label>' +

          /* 文档批量导入区 */
          '<div id="cfQbDocBox" style="border:1px solid #d8e0f5;background:#f7f9ff;border-radius:9px;padding:10px 12px;margin:10px 0;">' +
            '<div style="font-size:13px;font-weight:bold;color:#3454d1;margin-bottom:6px;">📄 文档批量导入（自动识别题目）</div>' +
            '<label class="cf-rp-field"><span>选择文档（Excel .xlsx/.xls 或 文本 .txt/.csv）</span>' +
              '<input type="file" id="cfQbDocFile" accept=".xlsx,.xls,.txt,.csv,text/csv">' +
            '</label>' +
            '<label class="cf-rp-field"><span>识别结果预览（每行一题：题干｜选项A｜选项B｜选项C｜选项D｜答案，可核对修改）</span>' +
              '<textarea id="cfQbDocPreview" rows="5" placeholder="选择文档后自动识别，这里可核对或修改"></textarea>' +
            '</label>' +
            '<button type="button" class="cf-qz-btn" data-qb-upload="batch" style="width:100%;">批量导入识别的题目</button>' +
            '<div id="cfQbDocTip" style="font-size:12px;color:#889;margin-top:6px;line-height:1.6;">选择题首行表头：题干｜选项A｜选项B｜选项C｜选项D｜答案；简答题：题干｜答案文本（或用「题型」列标注简答）。文件会自动识别题型。</div>' +
          '</div>' +
          '<div style="text-align:center;color:#889;font-size:12px;margin:8px 0;">— 或手动添加单题 —</div>' +

          '<label class="cf-rp-field"><span>题型</span>' +
            '<select id="cfQbType"><option value="choice">选择题</option><option value="short">简答题</option></select>' +
          '</label>' +
          '<label class="cf-rp-field"><span>题干</span>' +
            '<textarea id="cfQbStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea>' +
          '</label>' +
          '<div id="cfQbChoiceFields">' +
            '<label class="cf-rp-field"><span>选项（每行一个，对应 A/B/C/D）</span>' +
              '<textarea id="cfQbOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea>' +
            '</label>' +
            '<label class="cf-rp-field"><span>正确答案</span>' +
              '<select id="cfQbAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select>' +
            '</label>' +
          '</div>' +
          '<div id="cfQbShortFields" style="display:none;">' +
            '<label class="cf-rp-field"><span>参考答案（文本）</span>' +
              '<textarea id="cfQbAnsText" rows="3" placeholder="输入简答/论述题的参考答案要点"></textarea>' +
            '</label>' +
          '</div>' +
        '</div>' +
        '<div class="cf-rp-importfoot">' +
          '<button type="button" class="cf-qz-btn ghost" data-qb-upload="cancel">取消</button>' +
          '<button type="button" class="cf-qz-btn" data-qb-upload="save">上传</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(uploadWin);

    /* 限高 + 内容区滚动：弹窗再长也不会把顶部×顶出视口，随时能关掉 */
    var win = uploadWin.querySelector(".cf-rp-importwin");
    win.style.maxHeight = "88vh";
    win.style.display = "flex";
    win.style.flexDirection = "column";
    var head = uploadWin.querySelector(".cf-rp-importhead");
    var foot = uploadWin.querySelector(".cf-rp-importfoot");
    var body = uploadWin.querySelector(".cf-rp-importbody");
    head.style.flexShrink = "0";
    foot.style.flexShrink = "0";
    body.style.overflowY = "auto";
    body.style.flex = "1 1 auto";
    body.style.minHeight = "0";

    wireUpload();
    return uploadWin;
  }

  function refreshBankSelect(selectedId){
    var sel = byId("cfQbBankSelect");
    if(!sel) return;
    var data = loadData();
    sel.innerHTML = data.banks.map(function(b){
      return '<option value="' + b.id + '">' + esc(b.name) + '（' + b.questions.length + ' 题）</option>';
    }).join("") || '<option value="">（暂无题库，请在下方新建）</option>';
    if(selectedId != null) sel.value = String(selectedId);
  }

  function openUpload(){
    ensureUpload();
    refreshBankSelect(currentBankId);
    byId("cfQbNewName").value = "";
    byId("cfQbType").value = "choice";
    byId("cfQbStem").value = "";
    byId("cfQbOpts").value = "";
    byId("cfQbAnswer").value = "0";
    byId("cfQbAnsText").value = "";
    byId("cfQbChoiceFields").style.display = "";
    byId("cfQbShortFields").style.display = "none";
    byId("cfQbDocFile").value = "";
    byId("cfQbDocPreview").value = "";
    byId("cfQbDocTip").textContent = "选择题首行表头：题干｜选项A｜选项B｜选项C｜选项D｜答案；简答题：题干｜答案文本（或用「题型」列标注简答）。文件会自动识别题型。";
    uploadWin.hidden = false;
  }

  /* 确定目标库：优先新建名，其次下拉选中；返回 null 表示配置有误 */
  function resolveTargetBank(data){
    var newName = byId("cfQbNewName").value.trim();
    if(newName){
      var bank = { id: Date.now(), name: newName, questions: [] };
      data.banks.push(bank);
      return bank;
    }
    var selId = byId("cfQbBankSelect").value;
    var target = findBank(data, selId);
    if(!target) notify("请选择题库或填写新建题库名称", true);
    return target;
  }

  function nextQid(bank){
    return bank.questions.length ? (Math.max.apply(null, bank.questions.map(function(q){ return q.id; })) + 1) : 1;
  }

  function handleUploadClick(act){
    if(act === "cancel"){ uploadWin.hidden = true; return; }
    if(act === "batch"){
      var data = loadData();
      var qs = previewToQuestions(byId("cfQbDocPreview").value);
      if(!qs.length){ notify("没有识别到有效题目，请核对预览内容", true); return; }
      var target = resolveTargetBank(data);
      if(!target) return;
      var qid = nextQid(target);
      qs.forEach(function(q){ q.id = qid++; target.questions.push(q); });
      saveData(data);
      currentBankId = target.id;
      uploadWin.hidden = true;
      renderBody();
      notify("已批量导入 " + qs.length + " 道题到「" + target.name + "」");
      return;
    }
    if(act !== "save") return;
    data = loadData();
    var stem = byId("cfQbStem").value.trim();
    var qType = byId("cfQbType").value;
    if(!stem){ notify("请输入题干", true); return; }

    var newQ;
    if(qType === "short"){
      var ansText = byId("cfQbAnsText").value.trim();
      if(!ansText){ notify("请输入参考答案", true); return; }
      newQ = normQuestion({ type:"short", stem:stem, options:[], answer_text:ansText });
    } else {
      var opts = byId("cfQbOpts").value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
      if(opts.length < 2){ notify("至少填写两个选项", true); return; }
      newQ = normQuestion({ type:"choice", stem:stem, options:opts, answer_index:parseInt(byId("cfQbAnswer").value, 10) });
    }

    var targetBank = resolveTargetBank(data);
    if(!targetBank) return;

    newQ.id = nextQid(targetBank);
    targetBank.questions.push(newQ);
    saveData(data);
    currentBankId = targetBank.id;
    uploadWin.hidden = true;
    renderBody();
    notify("已上传到「" + targetBank.name + "」");
  }

  function open(){
    var p = ensurePanel();
    if(p.hidden){
      currentBankId = null;
      renderBody();
      p.hidden = false;
    }
  }

  window.ClassFlowQuizBankPanel = { open: open };
})();
