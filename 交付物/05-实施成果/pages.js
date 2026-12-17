/* ClassFlow 独立演示页 · 共享初始化
   1) 预置演示名单与固定课时（与 demo.html 一致，保证点名可复现）
   2) 悬浮条六个按钮：高亮当前页；点击跳转到对应独立演示页
   3) 提供 setActive(key) 供各页标记当前高亮 */
(function(){
  var roster = {
    "学生": [
      {学号:"20260001", 姓名:"张雨", 状态:"正常"}, {学号:"20260002", 姓名:"李明", 状态:"正常"},
      {学号:"20260003", 姓名:"王芳", 状态:"请假"}, {学号:"20260004", 姓名:"赵磊", 状态:"正常"},
      {学号:"20260005", 姓名:"陈静", 状态:"正常"}, {学号:"20260006", 姓名:"刘洋", 状态:"迟到"},
      {学号:"20260007", 姓名:"周敏", 状态:"正常"}, {学号:"20260008", 姓名:"吴昊", 状态:"正常"}
    ]
  };
  function init(){
    if(!window.ClassFlow) return;
    window.ClassFlow.setRoster(roster);
    window.ClassFlow.setLessonId("ISAD-2026W15-01");
    wireDock();
  }
  var PAGE_OF = {
    roster:"roster.html", live:"live.html", danmaku:"danmaku.html",
    practice:"practice.html", upload:"export.html", "export":"export.html",
    archive:"archive.html"
  };
  function wireDock(){
    var dock = document.getElementById("cfDock");
    if(!dock || dock.__wired) return;
    dock.__wired = true;
    var here = (location.pathname.split("/").pop() || "").toLowerCase();
    /* 子目录（如 tools/）里的页面跳转要退回上级 */
    var base = /\/tools\//i.test(location.pathname) ? "../" : "";
    var tools = dock.querySelectorAll(".cf-tool");
    for(var i=0;i<tools.length;i++){
      (function(btn){
        var key = btn.getAttribute("data-cf");
        var target = PAGE_OF[key];
        if(target && here === target.toLowerCase()){ btn.classList.add("on"); }
        /* 捕获阶段拦截，阻止 classflow.js 原有弹窗行为，改为页面跳转 */
        btn.addEventListener("click", function(e){
          e.preventDefault(); e.stopPropagation();
          if(target && here !== target.toLowerCase()) location.href = base + target;
        }, true);
      })(tools[i]);
    }
  }
  window.setActive = function(){};
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
