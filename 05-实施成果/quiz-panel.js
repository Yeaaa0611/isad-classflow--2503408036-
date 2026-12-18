/* ==========================================================
   ClassFlow 答题悬浮屏（上课演示 · 教师端为主）
   - 居中悬浮小屏，浮在教材上，无全屏黑遮罩
   - 发布题目（题干 + 选项A/B/C/D + 正确答案）
   - 已发布题目列表，点某题查看「答题统计」
   - 答题统计：本地模拟作答数据 + ClassFlow.analyzeDifficulty 真实统计
   - 数据用独立 localStorage key 存储，不污染 classflow.js 核心状态
   依赖：window.ClassFlow.analyzeDifficulty（classflow.js 已暴露）
   ========================================================== */
(function(){
  "use strict";
  var LS_KEY = "cf_quiz_v1";

  function byId(id){ return document.getElementById(id); }
  function esc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  /* 确定性 PRNG（可复现模拟作答） */
  function mulberry32(a){
    return function(){
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(s){
    var h = 2166136261;
    for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  /* 非阻塞轻量提示（替代 alert，避免打断上课流程） */
  function notify(msg, warn){
    var t = document.createElement("div");
    t.className = "cf-qz-notify" + (warn ? " warn" : "");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function(){ if(t.parentNode) t.parentNode.removeChild(t); }, 1800);
  }

  /* 数据层：{ questions:[{id, stem, options:[], answer_index}], answers:[{question_id, choice}] } */
  function loadData(){
    try {
      var d = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if(d && Array.isArray(d.questions) && Array.isArray(d.answers)) return d;
    } catch(e){}
    return { questions: [], answers: [] };
  }
  function saveData(d){
    try { localStorage.setItem(LS_KEY, JSON.stringify(d)); } catch(e){}
  }

  /* 读取题库数据（复用 quiz-bank-panel.js 的存储，实现答题↔题库勾连） */
  var BANK_LS_KEY = "cf_quiz_bank_v1";
  function loadBanks(){
    try {
      var d = JSON.parse(localStorage.getItem(BANK_LS_KEY) || "null");
      if(d && Array.isArray(d.banks)) return d.banks;
    } catch(e){}
    return [];
  }

  var panel = null, importShown = false;

  function ensurePanel(){
    if(panel) return panel;
    panel = document.createElement("div");
    panel.className = "cf-quiz-panel";
    panel.id = "cfQuizPanel";
    panel.hidden = true;
    panel.innerHTML =
      '<div class="cf-qz-card">' +
        '<div class="cf-qz-head"><b>📝 答题</b><button type="button" class="cf-qz-close" data-qz="close" aria-label="关闭">×</button></div>' +
        '<div class="cf-qz-body" id="cfQuizBody"></div>' +
      '</div>';
    document.body.appendChild(panel);
    wirePanel();
    return panel;
  }

  /* 发布题目表单视图 */
  function renderPublish(){
    return '' +
      '<div class="cf-qz-sec">' +
        '<h4 class="cf-qz-h4">发布随堂题</h4>' +
        '<div class="cf-qz-banksrc">' +
          '<button type="button" class="cf-qz-btn ghost" data-qz="fromBank">📚 从题库选择</button>' +
          '<span class="cf-qz-banksrc-tip">可挑选题库中的某题，或直接发布整个题库</span>' +
        '</div>' +
        '<label class="cf-qz-field"><span>题干</span><textarea id="cfQzStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea></label>' +
        '<label class="cf-qz-field"><span>选项（每行一个，对应 A/B/C/D）</span><textarea id="cfQzOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea></label>' +
        '<label class="cf-qz-field"><span>正确答案</span><select id="cfQzAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
        '<button type="button" class="cf-qz-btn" data-qz="publish">发布题目</button>' +
      '</div>' +
      '<div class="cf-qz-sec">' +
        '<h4 class="cf-qz-h4">已发布题目</h4>' +
        '<div id="cfQzList" class="cf-qz-list"></div>' +
      '</div>';
  }

  function renderList(data){
    var box = byId("cfQzList");
    if(!box) return;
    if(!data.questions.length){
      box.innerHTML = '<div class="cf-qz-empty">暂无已发布题目，先在上方发布一道吧。</div>';
      return;
    }
    box.innerHTML = data.questions.slice().reverse().map(function(q){
      var answered = data.answers.filter(function(a){ return String(a.question_id) === String(q.id); }).length;
      return '<div class="cf-qz-item">' +
        '<div class="cf-qz-stem">#' + esc(q.id) + " " + esc(q.stem) + '</div>' +
        '<div class="cf-qz-opts">' + q.options.map(function(o, i){ return '<span class="cf-qz-opt">' + "ABCD"[i] + ". " + esc(o) + '</span>'; }).join("") + '</div>' +
        '<div class="cf-qz-foot">' +
          '<span class="cf-qz-ans">答案 ' + "ABCD"[q.answer_index] + '</span>' +
          '<span class="cf-qz-cnt">已作答 ' + answered + ' 人</span>' +
          '<span class="cf-qz-sp"></span>' +
          '<button type="button" class="cf-qz-btn sm ghost" data-qz="mock" data-qid="' + q.id + '">模拟作答</button>' +
          '<button type="button" class="cf-qz-btn sm" data-qz="stats" data-qid="' + q.id + '">答题统计</button>' +
          '<button type="button" class="cf-qz-btn sm danger" data-qz="withdraw" data-qid="' + q.id + '">撤回</button>' +
        '</div>' +
      '</div>';
    }).join("");
  }

  /* 题库选择视图：从题库挑某题或发布整库 */
  function renderBankPicker(data){
    var banks = loadBanks();
    var html = '<div class="cf-qz-backrow"><button type="button" class="cf-qz-btn ghost" data-qz="back">← 返回发布</button></div>';
    html += '<h4 class="cf-qz-h4">从题库选择</h4>';
    if(!banks.length){
      html += '<div class="cf-qz-empty">题库为空。请先在「题库」中上传题目，再来这里挑选发布。</div>';
      return html;
    }
    html += '<div class="cf-qb-bank-list">' + banks.map(function(b){
      return '<div class="cf-qz-bank">' +
        '<div class="cf-qz-bank-top" data-qz="toggleBank" data-bank="' + b.id + '">' +
          '<div class="cf-qz-bank-info"><div class="cf-qz-bank-name">📚 ' + esc(b.name) + '</div>' +
          '<div class="cf-qz-bank-meta">' + b.questions.length + ' 道题</div></div>' +
          '<button type="button" class="cf-qz-btn sm" data-qz="publishBank" data-bank="' + b.id + '">发布整库</button>' +
        '</div>' +
        '<div class="cf-qz-bank-qs" data-bankqs="' + b.id + '" hidden></div>' +
      '</div>';
    }).join("") + '</div>';
    return html;
  }

  /* 展开某题库的题目列表 */
  function renderBankQuestions(bankId){
    var banks = loadBanks();
    var bank = null;
    for(var i = 0; i < banks.length; i++){ if(String(banks[i].id) === String(bankId)){ bank = banks[i]; break; } }
    var box = document.querySelector('[data-bankqs="' + bankId + '"]');
    if(!box || !bank) return;
    if(!box.hidden){ box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = bank.questions.map(function(q){
      var isShort = q.type === "short";
      if(isShort){
        return '<div class="cf-qz-bankq" style="opacity:.75;cursor:default;">' +
          '<span class="cf-qz-bankq-stem"><span style="font-size:11px;padding:1px 7px;border-radius:10px;background:#eef2ff;color:#3454d1;">简答</span> ' + esc(q.stem) + '</span>' +
          '<span class="cf-qz-ans">参考：' + esc(q.answer_text || '—') + '</span>' +
        '</div>';
      }
      return '<div class="cf-qz-bankq" data-qz="pickQuestion" data-stem="' + esc(q.stem) + '" data-opts="' + esc(q.options.join("\n")) + '" data-ans="' + q.answer_index + '">' +
        '<span class="cf-qz-bankq-stem">' + esc(q.stem) + '</span>' +
        '<span class="cf-qz-ans">答案 ' + "ABCD"[q.answer_index] + '</span>' +
      '</div>';
    }).join("");
  }

  /* 发布整库：把某库所有题加入已发布列表 */
  function publishWholeBank(data, bankId){
    var banks = loadBanks();
    var bank = null;
    for(var i = 0; i < banks.length; i++){ if(String(banks[i].id) === String(bankId)){ bank = banks[i]; break; } }
    if(!bank || !bank.questions.length){ notify("该题库没有题目", true); return; }
    var maxId = 0;
    data.questions.forEach(function(q){ if(q.id > maxId) maxId = q.id; });
    var added = 0, skipped = 0;
    bank.questions.forEach(function(q){
      /* 简答题不参与选择题模拟作答/统计，发布时跳过 */
      if(q.type === "short" || !q.options || q.options.length < 2){ skipped++; return; }
      maxId++;
      data.questions.push({ id: maxId, stem: q.stem, options: q.options.slice(), answer_index: q.answer_index });
      added++;
    });
    saveData(data);
    renderBody(data, "list");
    notify("已发布「" + bank.name + "」整库 " + added + " 题" + (skipped ? "（跳过 " + skipped + " 道简答题）" : ""));
  }

  /* 从题库选某题：回填发布表单 */
  function pickFromBank(stem, opts, ans){
    var s = byId("cfQzStem"), o = byId("cfQzOpts"), a = byId("cfQzAnswer");
    if(!s){ /* 不在发布视图，先回到发布视图 */ renderBody(loadData(), "list"); s = byId("cfQzStem"); o = byId("cfQzOpts"); a = byId("cfQzAnswer"); }
    s.value = stem;
    o.value = opts;
    a.value = String(ans);
    notify("已填入题干，确认后点「发布题目」");
  }

  /* 答题统计视图（复用 ClassFlow.analyzeDifficulty） */
  function renderStats(data, qid){
    var q = null;
    for(var i = 0; i < data.questions.length; i++){ if(String(data.questions[i].id) === String(qid)){ q = data.questions[i]; break; } }
    if(!q){
      var b = byId("cfQuizBody");
      b.innerHTML = '<div class="cf-qz-backrow"><button type="button" class="cf-qz-btn ghost" data-qz="back">← 返回</button></div>' +
        '<div class="cf-qz-empty">题目不存在，可能已被撤回。</div>';
      return;
    }
    var rows = data.answers.filter(function(a){ return String(a.question_id) === String(qid); });
    var stat;
    if(window.ClassFlow && typeof window.ClassFlow.analyzeDifficulty === "function"){
      stat = window.ClassFlow.analyzeDifficulty(rows, [{
        id: q.id, stem: q.stem, options: q.options, answer_index: q.answer_index
      }])[0] || {};
    } else {
      stat = {};
    }
    var total = stat.total != null ? stat.total : rows.length;
    var correct = stat.correct != null ? stat.correct : 0;
    var correctRate = stat.correctRate != null ? stat.correctRate : (total ? correct / total : 0);
    var difficulty = stat.difficulty != null ? stat.difficulty : correctRate;
    var hint = stat.hint || "暂无作答数据";
    var counts = stat.counts || [0,0,0,0];

    var html = '<div class="cf-qz-backrow"><button type="button" class="cf-qz-btn ghost" data-qz="back">← 返回</button></div>';
    html += '<div class="cf-qz-stat-head">题目 #' + esc(q.id) + " · " + esc(q.stem) + '</div>';
    html += '<div class="cf-qz-stat-sub">共 ' + total + ' 份作答 · 正确答案 ' + "ABCD"[q.answer_index] + '</div>';
    if(!total){
      html += '<div class="cf-qz-empty" role="status">暂无作答数据。可点击「模拟作答」生成演示数据后查看统计。</div>';
      byId("cfQuizBody").innerHTML = html;
      return;
    }
    html += '<div class="cf-qz-stats">' + ["A","B","C","D"].map(function(k, i){
      var pct = total ? Math.round(counts[i] * 100 / total) : 0;
      var isAns = i === q.answer_index;
      return '<div class="cf-qz-stat' + (isAns ? " ans" : "") + '">' +
        '<span class="cf-qz-stat-k">' + k + (isAns ? " ✓" : "") + '</span>' +
        '<b>' + counts[i] + '</b><span class="cf-qz-stat-p">' + pct + "%</span></div>";
    }).join("") + '</div>';
    html += '<div class="cf-qz-stats row">' +
      '<div class="cf-qz-stat"><span class="cf-qz-stat-k">正确率</span><b>' + Math.round(correctRate * 100) + "%</b></div>" +
      '<div class="cf-qz-stat"><span class="cf-qz-stat-k">难度系数 P</span><b>' + difficulty.toFixed(2) + "</b></div>" +
    '</div>';
    html += '<p class="cf-qz-hint">学情提示：' + esc(hint) + '</p>';
    html += '<p class="cf-qz-hint sub">统计口径：正确率 = 答对人数 / 有效作答数；难度系数 P = 正确率（P 越大越容易）；弃答与非法选项不计入分母。</p>';
    byId("cfQuizBody").innerHTML = html;
  }

  function renderBody(data, view, qid){
    var body = byId("cfQuizBody");
    if(view === "stats"){
      renderStats(data, qid);
      return;
    }
    if(view === "bank"){
      body.innerHTML = renderBankPicker(data);
      return;
    }
    body.innerHTML = renderPublish();
    renderList(data);
  }

  /* 模拟作答：确定性生成若干份答卷，多数选对、少量选错 */
  function mockAnswers(data, qid){
    var q = null;
    for(var i = 0; i < data.questions.length; i++){ if(String(data.questions[i].id) === String(qid)){ q = data.questions[i]; break; } }
    if(!q) return;
    var rng = mulberry32(hash(qid + "|" + Date.now()));
    var n = 6 + Math.floor(rng() * 15); // 6~20 人
    for(var k = 0; k < n; k++){
      var r = rng();
      var choice;
      if(r < 0.72){ choice = q.answer_index; } // 约72%答对
      else {
        var wrongs = [];
        for(var j = 0; j < q.options.length; j++){ if(j !== q.answer_index) wrongs.push(j); }
        choice = wrongs[Math.floor(rng() * wrongs.length)];
      }
      data.answers.push({ question_id: q.id, choice: choice, created_at: new Date().toISOString() });
    }
    saveData(data);
  }

  function wirePanel(){
    panel.addEventListener("click", function(e){
      var t = e.target;
      var btn = t.closest ? t.closest("[data-qz]") : null;
      if(!btn) return;
      var act = btn.getAttribute("data-qz");
      var data = loadData();
      if(act === "close"){
        panel.hidden = true;
        return;
      }
      if(act === "back"){
        renderBody(data, "list");
        return;
      }
      if(act === "fromBank"){
        renderBody(data, "bank");
        return;
      }
      if(act === "toggleBank"){
        renderBankQuestions(btn.getAttribute("data-bank"));
        return;
      }
      if(act === "publishBank"){
        publishWholeBank(data, btn.getAttribute("data-bank"));
        return;
      }
      if(act === "pickQuestion"){
        pickFromBank(btn.getAttribute("data-stem"), btn.getAttribute("data-opts"), btn.getAttribute("data-ans"));
        return;
      }
      if(act === "publish"){
        var stem = byId("cfQzStem"), opts = byId("cfQzOpts"), ans = byId("cfQzAnswer");
        if(!stem.value.trim()){ notify("请输入题干", true); return; }
        var list = opts.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ notify("至少填写两个选项", true); return; }
        var id = data.questions.length ? (Math.max.apply(null, data.questions.map(function(q){ return q.id; })) + 1) : 1;
        data.questions.push({ id: id, stem: stem.value.trim(), options: list, answer_index: parseInt(ans.value, 10) });
        saveData(data);
        renderBody(data, "list");
        notify("题目 #" + id + " 已发布");
        return;
      }
      if(act === "mock"){
        mockAnswers(data, btn.getAttribute("data-qid"));
        renderBody(data, "list");
        notify("已模拟 " + data.answers.filter(function(a){ return String(a.question_id) === btn.getAttribute("data-qid"); }).length + " 份作答");
        return;
      }
      if(act === "stats"){
        renderBody(data, "stats", btn.getAttribute("data-qid"));
        return;
      }
      if(act === "withdraw"){
        var qid = btn.getAttribute("data-qid");
        if(confirm("确定撤回题目 #" + qid + " 吗？相关作答将一并清除。")){
          data.questions = data.questions.filter(function(q){ return String(q.id) !== String(qid); });
          data.answers = data.answers.filter(function(a){ return String(a.question_id) !== String(qid); });
          saveData(data);
          renderBody(data, "list");
        }
        return;
      }
    });
  }

  function open(){
    var p = ensurePanel();
    if(p.hidden){
      renderBody(loadData(), "list");
      p.hidden = false;
    }
  }

  window.ClassFlowQuizPanel = {
    open: open,
    _data: loadData
  };
})();
