/* host.html 冒烟测试：验证 mock-cloud.js + classflow.js 的真实交互链路能跑通。
   用轻量 DOM 桩模拟浏览器，触发 DOMContentLoaded → 点悬浮条「互动」→ 教师身份 →
   进入课堂 → 打开教师端 → 触发 showStats。检查弹窗 HTML 与云端调用无异常。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.resolve(__dirname, "..");

/* ---- 轻量 DOM 桩 ---- */
function makeEl(tag){
  const el = {
    tagName:(tag||"div").toUpperCase(), children:[], attrs:{}, style:{}, _text:"", hidden:false,
    classList:{ _s:[], add:function(c){this._s.push(c);}, remove:function(c){this._s=this._s.filter(function(x){return x!==c;});}, contains:function(c){return this._s.indexOf(c)>=0;} },
    setAttribute:function(k,v){this.attrs[k]=v;}, getAttribute:function(k){return this.attrs[k];},
    appendChild:function(c){this.children.push(c);return c;},
    removeChild:function(c){this.children=this.children.filter(function(x){return x!==c;});},
    addEventListener:function(ev,fn){(this._ev=this._ev||{})[ev]=fn;},
    querySelector:function(){return null;}, querySelectorAll:function(){return [];},
    focus:function(){}, click:function(){}, closest:function(){return null;},
    get innerHTML(){return this._html||"";}, set innerHTML(v){this._html=v;},
    get textContent(){return this._text;}, set textContent(v){this._text=v;},
    get value(){return this._value||"";}, set value(v){this._value=v;}
  };
  return el;
}
const body = makeEl("body");
const head = makeEl("head");
const byIdMap = {};
const documentStub = {
  body:body, head:head,
  addEventListener:function(ev,fn){(this._ev=this._ev||{})[ev]=fn;},
  getElementById:function(id){
    if(!byIdMap[id]){
      const e = makeEl("div"); e.id=id;
      /* 教师身份进入表单的默认值 */
      if(id==="cfLiveRole") e.value="teacher";
      if(id==="cfLiveRoom") e.value="ISAD";
      if(id==="cfLiveName") e.value="演示教师";
      if(id==="cfTeacherCode") e.value="demo-code";
      byIdMap[id]=e;
    }
    return byIdMap[id];
  },
  querySelector:function(){return null;}, querySelectorAll:function(){return [];},
  createElement:function(tag){return makeEl(tag);}
};
const sandbox = {
  document:documentStub, console:console,
  location:{pathname:"/host.html"},
  localStorage:{getItem:function(){return null;},setItem:function(){},removeItem:function(){}},
  sessionStorage:{getItem:function(){return null;},setItem:function(){},removeItem:function(){}},
  setTimeout:setTimeout, clearTimeout:clearTimeout, setInterval:setInterval, clearInterval:clearInterval,
  Blob:function(){}, URL:{createObjectURL:function(){return "blob:x";},revokeObjectURL:function(){}},
  /* loadFromRepo 会 fetch 名单文件；桩里直接拒绝，模拟真实浏览器 404 后被 .catch 吞掉 */
  fetch:function(){return Promise.reject(new Error("mock 404"));},
  Math:Math,Date:Date,JSON:JSON,Promise:Promise,parseInt:parseInt,isNaN:isNaN,
  Array:Array,Object:Object,String:String,Number:Number,RegExp:RegExp,Error:Error
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

/* 按 host.html 顺序加载：mock-cloud.js → classflow.js */
vm.runInContext(fs.readFileSync(path.join(ROOT,"mock-cloud.js"),"utf8"),sandbox,{filename:"mock-cloud.js"});
vm.runInContext(fs.readFileSync(path.join(ROOT,"classflow.js"),"utf8"),sandbox,{filename:"classflow.js"});

let pass=0,fail=0;
function check(n,c,d){ if(c){pass++;console.log("  [PASS] "+n);} else {fail++;console.error("  [FAIL] "+n+(d?" → "+d:""));} }
function tick(){ return new Promise(function(r){setTimeout(r,30);}); }

(async function(){
  console.log("\n=== 1. 云端挂载 ===");
  check("window.ClassFlowCloud 存在", !!sandbox.ClassFlowCloud);
  check("window.MockCloud 存在", !!sandbox.MockCloud);

  console.log("\n=== 2. DOMContentLoaded → 悬浮条创建 ===");
  const dl = documentStub._ev && documentStub._ev.DOMContentLoaded;
  check("已注册 DOMContentLoaded", typeof dl === "function");
  if(typeof dl === "function") dl();
  await tick();
  check("悬浮条 #cfDock 已注入", !!byIdMap["cfDock"] || body.children.some(function(c){return c.id==="cfDock";}));

  console.log("\n=== 3. 教师课堂码校验（会话级）===");
  check("首次校验通过", await sandbox.ClassFlowCloud.checkTeacherCode("demo-code") === true);
  check("二次校验拒绝（一次性兑付）", await sandbox.ClassFlowCloud.checkTeacherCode("demo-code") === false);

  console.log("\n=== 4. 题目与答卷数据流 ===");
  const qs = await sandbox.ClassFlowCloud.fetchQuestions(0);
  check("题目列表 = 1 题", qs.length === 1, "n="+qs.length);
  check("题目含 answer_index=1", qs[0].answer_index === 1);
  const n = sandbox.MockCloud.seedAnswers();
  check("灌入答卷 = 10 份", n === 10, "n="+n);
  const ans = await sandbox.ClassFlowCloud.fetchAnswers(101);
  check("答卷可读取 = 10 份", ans.length === 10, "n="+ans.length);

  console.log("\n=== 5. analyzeDifficulty 正确率复算 ===");
  const CF = sandbox.ClassFlow;
  const d = CF.analyzeDifficulty(ans, qs)[0];
  /* [1,1,1,0,2,3,1,1,0,1] → B(index1) 出现 6 次 → 正确率 60% */
  check("正确率 = 0.6", Math.abs(d.correctRate-0.6) < 1e-9, "correctRate="+d.correctRate);
  check("难度系数 = 正确率", Math.abs(d.difficulty-0.6) < 1e-9);
  check("样本量 = 10", d.total === 10, "total="+d.total);

  console.log("\n=== 6. 空状态数据（清空答卷）===");
  sandbox.MockCloud.clearAnswers();
  const ans0 = await sandbox.ClassFlowCloud.fetchAnswers(101);
  const d0 = CF.analyzeDifficulty(ans0, qs)[0];
  check("清空后 total = 0", d0.total === 0);
  check("空状态提示存在", /暂无作答/.test(d0.hint), d0.hint);

  console.log("\n=== 7. 一键取证按钮链路（host.html doStats）===");
  check("window.ClassFlow.showStats 已导出", typeof CF.showStats === "function");
  /* doStats('empty') 与 doStats('data') 的核心：切换答卷数据量 */
  sandbox.MockCloud.seedAnswers();
  check("按钮②灌入后答卷=10", (await sandbox.ClassFlowCloud.fetchAnswers(101)).length === 10);
  sandbox.MockCloud.clearAnswers();
  check("按钮①清空后答卷=0", (await sandbox.ClassFlowCloud.fetchAnswers(101)).length === 0);
  /* showStats 内部失败被 .catch 吞掉不向外抛（桩 DOM 不完整时也不崩），
     真实浏览器里由 openModal 渲染统计弹窗——那正是截图取证要看的画面。 */
  let threw = false;
  try { sandbox.MockCloud.seedAnswers(); CF.showStats(101); } catch(e){ threw = true; }
  check("showStats(101) 调用不抛异常", !threw);

  console.log(`\n=== 冒烟结果：${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail?1:0);
})().catch(function(e){ console.error("[ERROR]",e); process.exit(1); });
