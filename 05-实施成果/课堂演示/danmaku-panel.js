/* ==========================================================
   ClassFlow · 弹幕悬浮窗（教师端演示）
   点击悬浮条「弹幕」按钮 → 在教材页面左侧弹出一个透明弹幕框，
   像直播一样滚动显示学生提问/互动（虚拟数据，50+ 条）；
   再次点击按钮 → 隐藏。不做教师输入、不做禁止（教师端只读）。

   数据层：独立 localStorage key `cf_danmaku_pool_v1`，不污染核心状态。
   滚动实现：CSS 关键帧，逐条从底部进入向上飘移，循环播放。
   ========================================================== */
(function(){
  "use strict";

  var LS_KEY = "cf_danmaku_pool_v1";

  /* ---- 虚拟学生弹幕池（昵称 + 内容，共 60 条） ---- */
  var POOL = [
    ["林晓", "老师，需求分析的用例图和流程图有什么区别呀？"],
    ["陈一诺", "这个 ER 图能不能再讲一遍，我还是有点懵"],
    ["王梓", "第三章的作业 deadline 是这周五吗？"],
    ["李沐", "老师老师，请问 DFD 数据流图怎么画才规范？"],
    ["张雨桐", "系统分析里「可行性」到底要论证哪几方面？"],
    ["刘畅", "打卡，今天也没迟到！"],
    ["赵子涵", "请问「结构化分析」和「面向对象分析」怎么选？"],
    ["孙悦", "这个模块耦合度越低越好吗？"],
    ["周泽", "老师能举一个真实系统的例子吗，谢谢！"],
    ["吴桐", "需求规格说明书 SRS 一定要按国标写吗？"],
    ["郑好", "听懂了，谢谢老师！"],
    ["冯露", "请问关键成功因素 CSF 怎么找？"],
    ["褚天", "这个用例的「扩展点」是什么意思？"],
    ["卫蓝", "老师 PPT 能发群里吗？"],
    ["蒋一帆", "数据字典里的数据元素要写到什么粒度？"],
    ["沈鱼", "打卡打卡，前排围观"],
    ["韩雪", "系统边界的虚线应该怎么界定呀？"],
    ["杨帆", "请问 UML 里类图和对象图有啥区别？"],
    ["朱迪", "老师讲得好清楚，茅塞顿开！"],
    ["秦朗", "这个用例图里 include 和 extend 傻傻分不清"],
    ["尤佳", "请问功能点估算法 FP 具体怎么算？"],
    ["许墨", "有没有推荐的建模工具？"],
    ["何夕", "老师，需求评审会一般开多久？"],
    ["吕航", "打卡，今天继续学系统设计"],
    ["施雯", "状态图里的「守卫条件」是啥意思？"],
    ["张弛", "这个顺序图和协作图可以互换吗？"],
    ["孔晴", "老师，谢谢您耐心解答！"],
    ["曹阳", "请问系统设计的架构图用什么软件画？"],
    ["严语", "打卡打卡，一起卷！"],
    ["华筝", "这个「高内聚低耦合」能再通俗点吗？"],
    ["金铭", "老师，数据流图分几层比较合适？"],
    ["魏来", "请问实体关系图里「基数」怎么确定？"],
    ["陶然", "今天内容好充实，记笔记中"],
    ["姜甜", "老师，这个模块的接口要怎么设计？"],
    ["戚风", "用例描述里的「主成功场景」怎么写？"],
    ["谢安", "打卡，跟着老师思路走"],
    ["邹玲", "请问能不能讲下「业务流程重组」？"],
    ["苏哲", "这个部署图我有点跟不上，求再讲"],
    ["潘越", "老师，需求追踪矩阵是干嘛的？"],
    ["葛菲", "打卡，今天也是爱学习的一天"],
    ["范黎", "请问系统测试和验收测试的区别？"],
    ["彭皓", "这个活动图和流程图长得好像，怎么区分？"],
    ["鲁宁", "老师，原型法适合什么场景？"],
    ["韦一", "打卡，弹幕护体"],
    ["昌磊", "请问「敏捷开发」和传统瀑布怎么选？"],
    ["苗苗", "老师，这个「黑盒测试」和「白盒测试」……"],
    ["凤清", "打卡打卡，刷题中"],
    ["花晨", "请问设计模式在系统分析里常用吗？"],
    ["方磊", "这个类图的「关联」和「依赖」区别是？"],
    ["任航", "老师讲得太好了，已三连！"],
    ["袁梦", "请问非功能性需求怎么量化？"],
    ["杜康", "打卡，继续啃第三章"],
    ["阮青", "老师，这个「用例驱动」是什么意思？"],
    ["兰亭", "请问数据库表设计要注意什么？"],
    ["毕昇", "打卡打卡，向老师学习"],
    ["雷鸣", "这个「模块划分」有没有什么原则？"],
    ["段誉", "老师，系统架构分几层比较合适？"],
    ["南宫雪", "请问「容灾」和「高可用」是一回事吗？"],
    ["东方亮", "打卡，今天的知识点 get 到了！"],
    ["轩辕明", "老师辛苦了，受益匪浅！"]
  ];

  /* ---- 弹幕池读取（含用户自建，缺省用虚拟池） ---- */
  function loadPool(){
    try {
      var raw = localStorage.getItem(LS_KEY);
      if(raw){
        var arr = JSON.parse(raw);
        if(Array.isArray(arr) && arr.length) return arr;
      }
    } catch(e){}
    return POOL.map(function(x){ return {name:x[0], text:x[1]}; });
  }

  /* ---- 随机色（直播弹幕昵称彩色） ---- */
  var NICK_COLORS = ["#ff6b81","#ffa502","#2ed573","#1e90ff","#a55eea","#ff7f50","#20c997","#f368e0"];
  function pickColor(i){
    return NICK_COLORS[i % NICK_COLORS.length];
  }

  /* ---- 弹幕框 DOM（透明，左侧竖条） ---- */
  function ensureLayer(){
    var layer = document.getElementById("cfDanmakuPanel");
    if(layer) return layer;

    layer = document.createElement("div");
    layer.id = "cfDanmakuPanel";
    layer.className = "cf-dm-panel";
    layer.hidden = true;
    layer.setAttribute("aria-hidden", "true");

    layer.innerHTML =
      '<div class="cf-dm-panel-head">' +
        '<span class="cf-dm-dot"></span><b>学生弹幕</b>' +
        '<button type="button" class="cf-dm-panel-close" title="关闭弹幕">×</button>' +
      '</div>' +
      '<div class="cf-dm-panel-body"></div>';

    document.body.appendChild(layer);

    /* 关闭按钮（独立绑定，因 panel 是 body 子元素） */
    var closeBtn = layer.querySelector(".cf-dm-panel-close");
    closeBtn.addEventListener("click", function(e){
      e.stopPropagation();
      stop();
    });

    return layer;
  }

  /* ---- 弹幕滚动引擎 ---- */
  var state = { on:false, queue:[], timer:null, idx:0 };

  function start(){
    if(state.on) return;
    state.on = true;

    var layer = ensureLayer();
    layer.hidden = false;

    var pool = loadPool();
    state.queue = pool.slice();
    state.idx = 0;

    var body = layer.querySelector(".cf-dm-panel-body");
    body.innerHTML = "";

    /* 立即发第一条，之后每 1.6 秒一条 */
    shootNext();
    state.timer = setInterval(shootNext, 1600);

    syncBtn(true);
  }

  function stop(){
    state.on = false;
    if(state.timer){ clearInterval(state.timer); state.timer = null; }
    var layer = document.getElementById("cfDanmakuPanel");
    if(layer){ layer.hidden = true; var b = layer.querySelector(".cf-dm-panel-body"); if(b) b.innerHTML = ""; }
    syncBtn(false);
  }

  function toggle(){
    if(state.on) stop(); else start();
  }

  function appendItem(name, text, colorIdx, live){
    var layer = document.getElementById("cfDanmakuPanel");
    if(!layer) return;
    var body = layer.querySelector(".cf-dm-panel-body");
    if(!body) return;

    var row = document.createElement("div");
    row.className = "cf-dm-panel-item" + (live ? " live" : "");
    if(live) row.style.background = "rgba(79,110,247,.26)";

    var nick = document.createElement("span");
    nick.className = "cf-dm-panel-nick";
    nick.textContent = name + "：";
    nick.style.color = pickColor(colorIdx);

    var txt = document.createElement("span");
    txt.className = "cf-dm-panel-text";
    txt.textContent = text;

    row.appendChild(nick);
    row.appendChild(txt);
    body.appendChild(row);

    /* 控制同屏条数，超过 30 条移除最旧，避免 DOM 堆积 */
    while(body.childElementCount > 30){
      body.removeChild(body.firstChild);
    }
  }

  function shootNext(){
    if(!state.on) return;
    /* 循环取弹幕（循环播放），保持池子滚动不断 */
    if(!state.queue.length){ state.queue = loadPool(); state.idx = 0; }
    var item = state.queue[state.idx % state.queue.length];
    state.idx++;
    appendItem(item.name, item.text, state.idx, false);
  }

  /* 实时弹幕：学生通过联机课堂发来时立即插入教师弹幕框（未打开则自动打开） */
  function pushLive(name, text){
    if(!state.on) start();
    state.idx++;
    appendItem(name, text, state.idx, true);
  }

  /* 同步悬浮条按钮高亮 */
  function syncBtn(on){
    var btn = document.querySelector('#cfDock [data-cf="danmaku"]');
    if(btn){
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", String(on));
    }
  }

  /* ---- 对外接口 ---- */
  window.ClassFlowDanmakuPanel = {
    open: start,
    close: stop,
    toggle: toggle,
    pushLive: pushLive
  };

  /* 初始同步按钮状态（防止按钮残留高亮） */
  syncBtn(false);
})();
