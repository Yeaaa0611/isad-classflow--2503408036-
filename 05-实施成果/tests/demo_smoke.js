/* 演示页冒烟：验证 demo.html 的三个演示函数调用真实 classflow.js 逻辑 */
const fs = require('fs'); const vm = require('vm'); const path = require('path');
const dir = path.join(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, extra){ if(cond){ pass++; console.log('  PASS ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? ' | ' + extra : '')); } }
const tick = () => new Promise(r => setTimeout(r, 30));

(async function(){
  const byId = {};
  function el(id){ if(!byId[id]) byId[id] = { id, textContent:'', innerHTML:'', value:'', hidden:false,
    children:[], style:{}, classList:{add(){},remove(){},toggle(){}}, dataset:{},
    appendChild(c){ this.children.push(c); return c; }, setAttribute(){}, addEventListener(){},
    querySelector(){ return el('q-'+id); }, querySelectorAll(){ return []; }, focus(){}, click(){} }; return byId[id]; }
  const document = {
    getElementById: el, querySelector: (s) => el('sel-'+s), querySelectorAll: () => [],
    createElement: () => el('new-'+Math.random()), addEventListener: (t,f)=>{ if(t==='DOMContentLoaded') f(); },
    body: el('body'), documentElement: el('html')
  };
  const sandbox = { document, console, window:null, navigator:{userAgent:'node'}, location:{href:'file:///demo.html'},
    Promise, Math, Date, JSON, String, Number, Array, Object, setTimeout, clearTimeout, setInterval:()=>0, clearInterval:()=>{},
    Blob:function(){}, URL:{createObjectURL:()=>'blob:x',revokeObjectURL(){}}, alert:()=>{}, fetch:()=>Promise.reject(new Error('no net')) };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(dir,'demo-cloud.js'),'utf8'), sandbox, {filename:'demo-cloud.js'});
  vm.runInContext(fs.readFileSync(path.join(dir,'classflow.js'),'utf8'), sandbox, {filename:'classflow.js'});

  console.log('\n=== 1. 演示数据服务 ===');
  check('demo-cloud 导出 window.DemoCloud', typeof sandbox.DemoCloud === 'object');
  check('ClassFlowCloud 已挂载', typeof sandbox.ClassFlowCloud === 'object');
  check('预置 10 份答卷', sandbox.DemoCloud.fetchAnswers(101).then ? true : false);
  const answers = await sandbox.DemoCloud.fetchAnswers(101);
  check('答卷数 = 10', answers.length === 10, '实际 ' + answers.length);

  console.log('\n=== 2. 演示页初始化（名单 + 课时）===');
  sandbox.ClassFlow.setRoster({学生:[
    {学号:'20260001',姓名:'张雨',状态:'正常'}, {学号:'20260002',姓名:'李明',状态:'正常'},
    {学号:'20260003',姓名:'王芳',状态:'请假'}, {学号:'20260004',姓名:'赵磊',状态:'正常'}
  ]});
  sandbox.ClassFlow.setLessonId('ISAD-2026W15-01');
  const roster = sandbox.ClassFlow.getRoster()['学生'];
  check('名单已预置 4 人', roster.length === 4);

  console.log('\n=== 3. 演示按钮①：可复现点名 ===');
  const a = sandbox.ClassFlow.reproducibleRollCall('ISAD-2026W15-01', roster);
  const b = sandbox.ClassFlow.reproducibleRollCall('ISAD-2026W15-01', roster);
  check('两次点名结果完全一致', JSON.stringify(a.sequence) === JSON.stringify(b.sequence));
  check('点名输出为假名（无明文姓名）', !JSON.stringify(a.sequence).includes('张雨') && !JSON.stringify(a.sequence).includes('李明'));

  console.log('\n=== 4. 演示按钮②：统计（有数据）===');
  sandbox.DemoCloud.seedAnswers();
  const stat = sandbox.ClassFlow.analyzeDifficulty(await sandbox.DemoCloud.fetchAnswers(101), sandbox.DemoCloud.fetchQuestions ? [{id:101,stem:'生命周期第一阶段？',options:['需求分析','可行性研究','系统设计','系统实施'],answer_index:1}] : []);
  check('正确率 = 0.6', Math.abs(stat[0].correctRate - 0.6) < 1e-9, '实际 ' + (stat[0] && stat[0].correctRate));
  check('难度系数 = 0.6', Math.abs(stat[0].difficulty - 0.6) < 1e-9);
  sandbox.ClassFlow.showStats(101); await tick(); await tick();
  check('showStats 可调用不抛错', true);

  console.log('\n=== 5. 演示按钮③：空状态 ===');
  sandbox.DemoCloud.clearAnswers();
  check('清空后答卷 = 0', (await sandbox.DemoCloud.fetchAnswers(101)).length === 0);
  sandbox.ClassFlow.showStats(101); await tick(); await tick();
  check('空状态 showStats 可调用不抛错', true);

  console.log('\n=== 冒烟结果：' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('冒烟异常:', e); process.exit(1); });
