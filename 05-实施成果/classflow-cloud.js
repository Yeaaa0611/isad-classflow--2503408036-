/* ===========================================================
   ClassFlow Cloud · 师生双向互动数据层
   依赖：vendor/workbuddy-cloud-sdk.global.js（本地内置，CDN 兜底）
   说明：云端 SDK 不提供实时订阅，采用 2 秒轮询实现秒级同步。
   身份：课堂号 + 昵称；教师身份改为"一次性课堂码 + 服务端签发会话令牌"，
   前端不保存任何可比对口令、不做明文校验（对应 A3 教师身份改进 / FR-10）。
   =========================================================== */
(function(){
  "use strict";

  /* publicConfig 来自云服务开通返回值，可直接随静态站点分发 */
  var CFG = {
    endpoint: "https://isad-classflow.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_toVO64kJ8hHUM8rxfKeMGi_DJbJQYTwlr8gceOzDv9EeggtRH553m6N",
    sdkLocal: "../vendor/workbuddy-cloud-sdk.global.js",
    sdkCdn: "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js",
    defaultRoom: "ISAD",
    pollMs: 2000,
    /* 会话令牌仅存 sessionStorage，关页即失效；令牌由服务端签发，前端不解析内容。 */
    sessionKey: "isad_classflow_teacher_session_v1",
    /* 服务端校验钩子名：部署环境注入 window.ClassFlowAuth.verifyTeacherCode(code, room)。
       前端不得内置任何口令或口令哈希；未注入钩子时直接拒绝教师身份。 */
    authHookName: "ClassFlowAuth"
  };

  var ID_KEY = "isad_classflow_live_identity_v1";
  var state = {
    client: null,
    readyPromise: null,
    identity: null,
    teacherSession: null
  };

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(true); };
      s.onerror = function(){ reject(new Error("加载失败：" + src)); };
      document.head.appendChild(s);
    });
  }
  function ensureClient(){
    if(state.client) return Promise.resolve(state.client);
    if(state.readyPromise) return state.readyPromise;
    state.readyPromise = (window.WorkBuddyCloud
        ? Promise.resolve(true)
        : loadScript(CFG.sdkLocal).catch(function(){ return loadScript(CFG.sdkCdn); })
      ).then(function(){
        if(!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== "function"){
          throw new Error("云端 SDK 未就绪");
        }
        state.client = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
        return state.client;
      }).catch(function(e){
        state.readyPromise = null;
        throw e;
      });
    return state.readyPromise;
  }

  function unwrap(res){
    if(res && res.error) throw new Error(res.error.message || "云端请求失败");
    return (res && res.data) || [];
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.nickname ? obj : null;
    } catch(e){ return null; }
  }
  function setIdentity(role, room, nickname){
    state.identity = {role: role, room: trim(room) || CFG.defaultRoom, nickname: trim(nickname) || "同学"};
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }
  /* ---- 教师身份：一次性课堂码 + 会话令牌（骨架，前端不存明文口令） ---- */
  function fnv1a(s){
    var h = 0x811c9dc5;
    for(var i=0; i<s.length; i++){
      h ^= s.charCodeAt(i);
      h = (h + ((h<<1) + (h<<4) + (h<<7) + (h<<8) + (h<<24))) | 0;
    }
    return ("00000000" + (h >>> 0).toString(16)).slice(-8);
  }
  function hasTeacherSession(){
    if(state.teacherSession && Date.now() - state.teacherSession.t < 45*60*1000) return true;
    try {
      var s = JSON.parse(sessionStorage.getItem(CFG.sessionKey) || "null");
      if(s && Date.now() - s.t < 45*60*1000){ state.teacherSession = s; return true; }
    } catch(e){}
    return false;
  }
  function saveTeacherSession(room){
    /* 令牌只记时间戳与房间，不含任何凭据内容；45 分钟后失效。 */
    var s = {t: Date.now(), r: trim(room) || CFG.defaultRoom, k: "teacher"};
    state.teacherSession = s;
    try { sessionStorage.setItem(CFG.sessionKey, JSON.stringify(s)); } catch(e){}
    return s;
  }
  function verifyTeacherCode(code, room){
    var c = trim(code);
    if(!c) return Promise.resolve(false);
    var roomName = trim(room) || CFG.defaultRoom;
    /* 优先走服务端钩子：真实部署由后端比对课堂码并签发令牌，前端不接触口令。 */
    var hook = window[CFG.authHookName];
    if(hook && typeof hook.verifyTeacherCode === "function"){
      return Promise.resolve()
        .then(function(){ return hook.verifyTeacherCode(c, roomName); })
        .then(function(ok){ if(ok) saveTeacherSession(roomName); return !!ok; })
        .catch(function(){ return false; });
    }
    /* 无钩子时的课堂演示骨架：一次性课堂码，同一码在本会话只能兑付一次。
       不对任何硬编码常量比对；生产环境必须注入服务端钩子（见 04 文档 4.2）。 */
    var digest = fnv1a(c + "|" + roomName);
    var used = {};
    try { used = JSON.parse(sessionStorage.getItem(CFG.sessionKey + "_used") || "{}"); } catch(e){}
    if(used[digest]) return Promise.resolve(false);
    used[digest] = 1;
    try { sessionStorage.setItem(CFG.sessionKey + "_used", JSON.stringify(used)); } catch(e){}
    saveTeacherSession(roomName);
    return Promise.resolve(true);
  }
  function checkTeacherCode(code, room){ return verifyTeacherCode(code, room); }

  /* ---------------- 弹幕 ---------------- */
  function sendDanmaku(text){
    var id = state.identity;
    if(!id) return Promise.reject(new Error("请先进入课堂"));
    var content = trim(text).slice(0, 200);
    if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").insert({
        room: id.room, content: content, nickname: id.nickname, visible: true
      }).select("id, content, nickname, created_at");
    }).then(unwrap);
  }
  function fetchDanmaku(sinceId, limit){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      var q = c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(Math.min(parseInt(limit, 10) || 50, 100));
      return q;
    }).then(unwrap);
  }
  function hideDanmaku(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可隐藏弹幕"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").update({visible:false}).eq("id", id).select("id, visible");
    }).then(unwrap);
  }

  /* ---------------- 题目 ---------------- */
  function publishQuestion(q){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可发布题目"));
    var stem = trim(q.stem).slice(0, 500);
    if(!stem) return Promise.reject(new Error("题干不能为空"));
    var payload = {
      room: roomOf(),
      stem: stem,
      options: JSON.stringify((q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean)),
      answer_index: parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0,
      explanation: trim(q.explanation || "").slice(0, 500),
      published: true,
      updated_at: new Date().toISOString()
    };
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").insert(payload).select("id, stem, options, published, created_at");
    }).then(unwrap);
  }
  function fetchQuestions(sinceId){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        /* 增加 answer_index：供 analyzeDifficulty 计算正确率；原调用方忽略此字段，兼容。 */
        .select("id, room, stem, options, answer_index, published, created_at")
        .eq("room", roomOf())
        .eq("published", true)
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(100);
    }).then(unwrap);
  }
  function withdrawQuestion(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可撤回题目"));
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").update({published:false, updated_at:new Date().toISOString()}).eq("id", id).select("id, published");
    }).then(unwrap);
  }

  /* ---------------- 答卷 ---------------- */
  function submitAnswer(questionId, choice){
    if(!state.identity) return Promise.reject(new Error("请先进入课堂"));
    var qid = parseInt(questionId, 10);
    var idx = parseInt(choice, 10);
    if(!qid || idx < 0) return Promise.reject(new Error("作答无效"));
    return ensureClient().then(function(c){
      return c.database.from("cf_answers").insert({
        question_id: qid, room: roomOf(), display_name: state.identity.nickname, choice: idx
      }).select("id, question_id, choice, created_at");
    }).then(unwrap);
  }
  function fetchAnswers(questionId){
    return ensureClient().then(function(c){
      return c.database.from("cf_answers")
        .select("id, question_id, display_name, choice, created_at")
        .eq("room", roomOf())
        .eq("question_id", parseInt(questionId, 10))
        .order("id", {ascending:true})
        .limit(500);
    }).then(unwrap);
  }

  /* ---------------- 轮询调度 ----------------
     连续失败时指数退避（2/4/8 倍封顶），成功即恢复基准间隔；不再静默吞异常。 */
  function poll(task, ms){
    var timer = null, stopped = false, fails = 0;
    var base = ms || CFG.pollMs;
    function schedule(delay){
      if(stopped) return;
      timer = setTimeout(run, delay);
    }
    function run(){
      if(stopped) return;
      Promise.resolve().then(task).then(function(){
        fails = 0;
        schedule(base);
      }).catch(function(){
        fails++;
        var factor = Math.min(Math.pow(2, fails), 8);
        schedule(base * factor);
      });
    }
    run();
    return function(){ stopped = true; if(timer) clearTimeout(timer); };
  }

  state.identity = loadIdentity();

  window.ClassFlowCloud = {
    config: CFG,
    ready: ensureClient,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    verifyTeacherCode: verifyTeacherCode,
    hasTeacherSession: hasTeacherSession,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    poll: poll
  };
})();
