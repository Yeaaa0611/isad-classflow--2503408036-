/* ===========================================================
   本地演示数据服务（window.ClassFlowCloud）
   离线环境下为 classflow.js 提供模拟云端数据；身份、脱敏、统计、
   点名、识别等业务处理全部由交付源码 classflow.js 真实执行。
   本文件只解决"数据从哪来"，不含任何业务逻辑。
   =========================================================== */
(function(){
  "use strict";
  var state = {
    identity: null, teacherSession: null,
    dm: [
      {id:1, room:"ISAD", nickname:"学生甲", content:"老师，这题考的是生命周期吗？", visible:true, created_at:"2026-12-16 10:01"},
      {id:2, room:"ISAD", nickname:"学生乙", content:"懂了，谢谢老师！", visible:true, created_at:"2026-12-16 10:02"}
    ],
    questions: [
      {id:101, room:"ISAD", stem:"信息系统生命周期的第一个阶段是？", options:["需求分析","可行性研究","系统设计","系统实施"], answer_index:1, published:true, created_at:"2026-12-16 10:00"}
    ],
    /* 预置 10 份答卷，打开页面即可演示统计（正确率 60% / 难度系数 0.60） */
    answers: [1,1,1,0,2,3,1,1,0,1].map(function(c,i){
      return {id:100+i, question_id:"101", display_name:"演示学生"+(i+1), choice:c, created_at:"2026-12-16 10:10"};
    }),
    seq: 200
  };
  var CFG = {defaultRoom:"ISAD", pollMs:2000, endpoint:"local-demo://classflow"};
  function ok(v){ return Promise.resolve(v); }
  function clone(o){ return JSON.parse(JSON.stringify(o)); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }
  var api = {
    config: CFG,
    setIdentity: function(role, room, nickname){
      state.identity = {role:role, room:room || CFG.defaultRoom, nickname:nickname};
      return ok(clone(state.identity));
    },
    getIdentity: function(){ return state.identity ? clone(state.identity) : null; },
    clearIdentity: function(){ state.identity = null; state.teacherSession = null; return ok(true); },
    checkTeacherCode: function(code){
      if(!String(code || "").trim()) return ok(false);
      if(state.teacherSession) return ok(false);
      state.teacherSession = "demo-session-" + Date.now();
      return ok(true);
    },
    verifyTeacherCode: function(code){ return api.checkTeacherCode(code); },
    hasTeacherSession: function(){ return !!state.teacherSession; },
    poll: function(fn){
      var id = setInterval(function(){ Promise.resolve(fn()).catch(function(){}); }, CFG.pollMs);
      return function(){ clearInterval(id); };
    },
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
    publishQuestion: function(stem, options, answerIndex){
      state.questions.push({id:state.seq++, room:roomOf(), stem:stem, options:options,
        answer_index:parseInt(answerIndex,10), published:true, created_at:new Date().toISOString()});
      return ok(true);
    },
    fetchQuestions: function(after){
      return ok(clone(state.questions.filter(function(q){ return q.id > (after || 0); })));
    },
    withdrawQuestion: function(id){
      state.questions = state.questions.filter(function(q){ return String(q.id) !== String(id); });
      return ok(true);
    },
    submitAnswer: function(qid, choice){
      state.answers.push({id:state.seq++, question_id:String(qid),
        display_name:(state.identity||{}).nickname||"匿名", choice:parseInt(choice,10), created_at:new Date().toISOString()});
      return ok(true);
    },
    fetchAnswers: function(qid){
      return ok(clone(state.answers.filter(function(a){ return String(a.question_id) === String(qid); })));
    },
    /* 演示控制：清空 / 灌入答卷，用于展示空状态与有数据两种统计 */
    clearAnswers: function(){ state.answers = []; return 0; },
    seedAnswers: function(){
      state.answers = [1,1,1,0,2,3,1,1,0,1].map(function(c,i){
        return {id:300+i, question_id:"101", display_name:"演示学生"+(i+1), choice:c, created_at:"2026-12-16 10:10"};
      });
      return state.answers.length;
    }
  };
  window.DemoCloud = api;
  window.ClassFlowCloud = api;
})();
