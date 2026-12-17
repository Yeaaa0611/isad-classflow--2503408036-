/* 独立演示页顶部章节导航（六页共用） */
(function(){
  var items = [
    {k:"roster",   t:"名单", h:"roster.html"},
    {k:"live",     t:"互动", h:"live.html"},
    {k:"danmaku",  t:"弹幕", h:"danmaku.html"},
    {k:"practice", t:"练习", h:"practice.html"},
    {k:"export",   t:"上传", h:"export.html"},
    {k:"archive",  t:"归档", h:"archive.html"}
  ];
  var nav = document.getElementById("subnav");
  if(!nav) return;
  var here = (location.pathname.split("/").pop() || "").toLowerCase();
  var html = '<a class="back" href="demo.html">← 返回演示主页</a>';
  for(var i=0;i<items.length;i++){
    var it = items[i];
    html += '<a href="'+it.h+'"'+(here===it.h.toLowerCase()?' class="on"':'')+'>'+it.t+'</a>';
  }
  nav.innerHTML = html;
})();
