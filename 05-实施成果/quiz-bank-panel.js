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
      return '<div class="cf-qb-question">' +
        '<div class="cf-qb-q-stem">' + esc(q.stem) + '</div>' +
        '<div class="cf-qb-q-opts">' + q.options.map(function(o, i){ return '<span class="cf-qz-opt">' + "ABCD"[i] + ". " + esc(o) + '</span>'; }).join("") + '</div>' +
        '<div class="cf-qb-q-foot">' +
          '<span class="cf-qz-ans">答案 ' + "ABCD"[q.answer_index] + '</span>' +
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
          '<label class="cf-rp-field"><span>题干</span>' +
            '<textarea id="cfQbStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea>' +
          '</label>' +
          '<label class="cf-rp-field"><span>选项（每行一个，对应 A/B/C/D）</span>' +
            '<textarea id="cfQbOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea>' +
          '</label>' +
          '<label class="cf-rp-field"><span>正确答案</span>' +
            '<select id="cfQbAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select>' +
          '</label>' +
        '</div>' +
        '<div class="cf-rp-importfoot">' +
          '<button type="button" class="cf-qz-btn ghost" data-qb-upload="cancel">取消</button>' +
          '<button type="button" class="cf-qz-btn" data-qb-upload="save">上传</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(uploadWin);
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
    byId("cfQbStem").value = "";
    byId("cfQbOpts").value = "";
    byId("cfQbAnswer").value = "0";
    uploadWin.hidden = false;
  }

  function handleUploadClick(act){
    if(act === "cancel"){ uploadWin.hidden = true; return; }
    if(act !== "save") return;
    var data = loadData();
    var newName = byId("cfQbNewName").value.trim();
    var stem = byId("cfQbStem").value.trim();
    var opts = byId("cfQbOpts").value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
    var ans = parseInt(byId("cfQbAnswer").value, 10);

    if(!stem){ notify("请输入题干", true); return; }
    if(opts.length < 2){ notify("至少填写两个选项", true); return; }

    /* 确定目标库：优先新建名，其次下拉选中 */
    var targetBank = null;
    if(newName){
      targetBank = { id: Date.now(), name: newName, questions: [] };
      data.banks.push(targetBank);
    } else {
      var selId = byId("cfQbBankSelect").value;
      targetBank = findBank(data, selId);
      if(!targetBank){ notify("请选择题库或填写新建题库名称", true); return; }
    }

    var qid = targetBank.questions.length ? (Math.max.apply(null, targetBank.questions.map(function(q){ return q.id; })) + 1) : 1;
    targetBank.questions.push({ id: qid, stem: stem, options: opts, answer_index: ans });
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
