/* ===========================================================
   本地取证专用 · 模拟云端（window.ClassFlowCloud）
   仅供 host.html 截图取证使用，不进仓库、不是交付系统的一部分。
   提供 classflow.js 所需的全部云端方法：身份 / 课堂码校验 / 轮询 /
   弹幕 / 题目 / 答卷。数据为内存假数据，刷新即重置，便于演示空状态→有数据。
   =========================================================== */
(function(){
  "use strict";

  var state = {
    identity: null,
    teacherSession: null,
    dm: [
      {id:1, room:"ISAD", nickname:"学生甲", content:"老师，这题是考生命周期吗？", visible:true, created_at:"2026-12-16 10:01"},
      {id:2, room:"ISAD", nickname:"学生乙", content:"懂了，谢谢！", visible:true, created_at:"2026-12-16 10:02"}
    ],
    questions: [
      {id:101, room:"ISAD", stem:"信息系统生命周期的第一个阶段是？", options:["需求分析","可行性研究","系统设计","系统实施"], answer_index:1, published:true, created_at:"2026-12-16 10:00"}
    ],
    answers: [],           /* 初始为空 → 用于截「空状态」；用 window.MockCloud.seedAnswers() 灌数据截「有数据」 */
    seq: 3
  };

  var CFG = {defaultRoom:"ISAD", pollMs:2000, endpoint:"local-mock://classflow"};

  function ok(v){ return Promise.resolve(v); }
  function clone(o){ return JSON.parse(JSON.stringify(o)); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  var api = {
    config: CFG,

    /* 身份 */
    setIdentity: function(role, room, nickname){
      state.identity = {role:role, room:room || CFG.defaultRoom, nickname:nickname};
      return ok(clone(state.identity));
    },
    getIdentity: function(){ return state.identity ? clone(state.identity) : null; },
    clearIdentity: function(){ state.identity = null; state.teacherSession = null; return ok(true); },

    /* 教师课堂码校验：本地演示接受任意非空码，发一次性会话令牌（不解析内容） */
    checkTeacherCode: function(code){
      if(!String(code || "").trim()) return ok(false);
      if(state.teacherSession) return ok(false);   /* 本会话仅兑付一次 */
      state.teacherSession = "demo-session-" + Date.now();
      return ok(true);
    },
    verifyTeacherCode: function(code){ return api.checkTeacherCode(code); },
    hasTeacherSession: function(){ return !!state.teacherSession; },

    /* 轮询：包装成定时器，返回停止函数 */
    poll: function(fn){
      var id = setInterval(function(){ Promise.resolve(fn()).catch(function(){}); }, CFG.pollMs);
      return function(){ clearInterval(id); };
    },

    /* 弹幕 */
    sendDanmaku: function(text){
      state.dm.push({id:state.seq++, room:roomOf(), nickname:(state.identity||{}).nickname||"匿名",
                     content:String(text), visible:true, created_at:new Date().toISOString()});
      return ok(true);
    },
    fetchDanmaku: function(after, limit){
      var rows = state.dm.filter(function(d){ return d.id > (after || 0); });
      if(limit) rows = rows.slice(0, limit);
      return ok(clone(rows));
    },
    hideDanmaku: function(id){
      state.dm.forEach(function(d){ if(String(d.id) === String(id)) d.visible = false; });
      return ok(true);
    },

    /* 题目 */
    publishQuestion: function(stem, options, answerIndex){
      state.questions.push({id:state.seq++, room:roomOf(), stem:stem,
        options:options, answer_index:parseInt(answerIndex,10), published:true, created_at:new Date().toISOString()});
      return ok(true);
    },
    fetchQuestions: function(after){
      return ok(clone(state.questions.filter(function(q){ return q.id > (after || 0); })));
    },
    withdrawQuestion: function(id){
      state.questions = state.questions.filter(function(q){ return String(q.id) !== String(id); });
      return ok(true);
    },

    /* 答卷 */
    submitAnswer: function(qid, choice){
      state.answers.push({id:state.seq++, question_id:String(qid),
        display_name:(state.identity||{}).nickname||"匿名", choice:parseInt(choice,10), created_at:new Date().toISOString()});
      return ok(true);
    },
    fetchAnswers: function(qid){
      return ok(clone(state.answers.filter(function(a){ return String(a.question_id) === String(qid); })));
    },

    /* 取证辅助：一键灌入 10 份答卷，让统计从「空状态」变为「有数据」 */
    seedAnswers: function(){
      state.answers = [];
      [1,1,1,0,2,3,1,1,0,1].forEach(function(c){
        state.answers.push({id:state.seq++, question_id:"101", display_name:"演示学生", choice:c,
                            created_at:"2026-12-16 10:10"});
      });
      return state.answers.length;
    },
    clearAnswers: function(){ state.answers = []; return 0; }
  };

  window.MockCloud = api;
  window.ClassFlowCloud = api;   /* classflow.js 从这里取云端 */
})();
