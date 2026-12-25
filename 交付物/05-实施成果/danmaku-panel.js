/* ===========================================================
   ClassFlow · 教师端弹幕框（透明悬浮，只读）
   点击悬浮条「弹幕」按钮 → 在教材页面左侧弹出透明弹幕框；
   仅显示联机学生通过「联机」实时发来的弹幕，不再内置虚拟弹幕。
   数据由 live-panel.js 的课堂房间 danmaku[] 经 pushLive() 投递。
   =========================================================== */
(function(){
  "use strict";

  var OLD_POOL_KEY = "cf_danmaku_pool_v1"; /* 旧版虚拟弹幕缓存，启动时清理 */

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

    var closeBtn = layer.querySelector(".cf-dm-panel-close");
    closeBtn.addEventListener("click", function(e){
      e.stopPropagation();
      stop();
    });

    return layer;
  }

  /* ---- 弹幕滚动引擎（仅真实弹幕，不自动生成） ---- */
  var state = { on:false, idx:0 };

  function bodyEl(){
    var layer = document.getElementById("cfDanmakuPanel");
    return layer ? layer.querySelector(".cf-dm-panel-body") : null;
  }

  function showPlaceholder(){
    var body = bodyEl();
    if(!body) return;
    var tip = document.createElement("div");
    tip.className = "cf-dm-panel-empty";
    tip.textContent = "等待学生发弹幕…";
    tip.style.cssText = "margin:auto 0;text-align:center;font-size:12px;color:rgba(255,255,255,.72);text-shadow:0 1px 4px rgba(0,0,0,.6);";
    body.appendChild(tip);
  }

  function clearPlaceholder(){
    var body = bodyEl();
    if(!body) return;
    var tip = body.querySelector(".cf-dm-panel-empty");
    if(tip) tip.remove();
  }

  function appendItem(name, text){
    var body = bodyEl();
    if(!body) return;

    var row = document.createElement("div");
    row.className = "cf-dm-panel-item live";
    row.style.background = "rgba(79,110,247,.26)";

    var nick = document.createElement("span");
    nick.className = "cf-dm-panel-nick";
    nick.textContent = name + "：";
    nick.style.color = pickColor(state.idx);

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

  function start(){
    if(state.on) return;
    state.on = true;
    var layer = ensureLayer();
    layer.hidden = false;
    var body = bodyEl();
    if(body) body.innerHTML = "";
    showPlaceholder();
    syncBtn(true);
  }

  function stop(){
    state.on = false;
    var layer = document.getElementById("cfDanmakuPanel");
    if(layer){ layer.hidden = true; var b = layer.querySelector(".cf-dm-panel-body"); if(b) b.innerHTML = ""; }
    syncBtn(false);
  }

  function toggle(){
    if(state.on) stop(); else start();
  }

  /* 实时弹幕：学生通过联机课堂发来时立即插入教师弹幕框（未打开则自动打开） */
  function pushLive(name, text){
    if(!state.on) start();
    clearPlaceholder();
    state.idx++;
    appendItem(name, text);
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

  /* 清理旧版虚拟弹幕缓存，并同步按钮状态 */
  try { localStorage.removeItem(OLD_POOL_KEY); } catch(e){}
  syncBtn(false);
})();
