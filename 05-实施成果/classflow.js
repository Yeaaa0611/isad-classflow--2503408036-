/* ===========================================================
   ClassFlow · 《信息系统分析与设计》课堂悬浮条
   功能：名单导入 / 考勤状态标记 / 选课名单.json 生成 · 弹幕 · 练习入口
   依赖：无（原生 JS）；样式见 style.css 末尾 ClassFlow 段
   =========================================================== */
(function(){
  "use strict";

  var STORE_KEY  = "isad_classflow_roster_v1";
  var SESSION_KEY = "isad_classflow_prompted_v1";
  var ROSTER_URL = "../%E9%80%89%E8%AF%BE%E5%90%8D%E5%8D%95.json";
  var REPO_FILE = "选课名单.json";
  var XLSX_LIB = "../vendor/xlsx.full.min.js";
  var DB_NAME = "isad-classflow";
  var GH_API = "https://api.github.com/repos/DSDH-Python/ISAD";
  var GH_BRANCH = "main";
  var GH_TOKEN_KEY = "isad_classflow_github_token_v1";
  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var STATUS_CODE = {"正常":"normal", "请假":"leave", "缺勤":"absent", "迟到":"late", "早退":"early", "其他":"other"};
  /* ---- 课堂数据仓（A5 / 04 文档 1.5 节）---- */
  var SCHEMA_VERSION = "1.0";              /* 数据包 schema 版本，脚本据此校验 */
  var SANITIZER_VERSION = "sha256-mask-v1";/* 脱敏规则版本，随包入仓可追溯 */
  var TERM_DIR = "2026-w15";               /* 学期目录：data/classroom/<学期>/<lesson_id>/ */
  var PACKET_SUFFIX = ".packet.json";      /* 网页端只导出数据包文件，不调用 GitHub API */
  var SEEDS = [
    "欢迎来到《信息系统分析与设计》课堂",
    "ClassFlow 弹幕已开启，请文明发言",
    "有疑问可以课后在课程仓库提 Issue",
    "第 1—9 章实验共用同一项目主线",
    "记得保存学习进度与练习证据"
  ];

  var state = {
    roster: {课程:"信息系统分析与设计", 更新时间:"", 学生:[]},
    modal: null,
    lastFocus: null,
    toastTimer: null,
    danmakuOn: false,
    danmakuTimer: null,
    rosterView: {filter:"全部", keyword:""},
    xlsxPromise: null,
    githubToken: "",
    live: {dmStop:null, qStop:null, lastDm:0, lastQ:0, currentQ:0, dmList:[], answered:{}},
    /* 归档运行时状态：会话标识用于代答识别；lastStats 供 CSV 导出复用 */
    archive: {sessionId:"", lessonId:"", lastStats:null},
    /* 课堂码演示模式的一次性令牌已移至 classflow-cloud.js 会话层 */
    teacherSession: null
  };

  function cloud(){ return window.ClassFlowCloud || null; }

  /* ---------------- 通用工具 ---------------- */
  function esc(v){
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function byId(id){ return document.getElementById(id); }

  /* ==========================================================
     课堂数据仓 · 通用哈希与脱敏工具（A5，04 文档 1.5 / 1.6 节）
     纯 JS SHA-256，同步、零依赖，浏览器与 Node 通用：
     避免 crypto.subtle 的异步性与 Node 版本差异，便于 node --check 与脚本单测。
     ========================================================== */
  function sha256(input){
    var msg = String(input == null ? "" : input);
    var bytes = [];
    for(var i = 0; i < msg.length; i++){
      var c = msg.charCodeAt(i);
      if(c < 0x80) bytes.push(c);
      else if(c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else if(c >= 0xD800 && c <= 0xDBFF && i + 1 < msg.length){
        var c2 = msg.charCodeAt(++i);
        var cp = 0x10000 + (((c - 0xD800) << 10) | (c2 - 0xDC00));
        bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else {
        bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
      }
    }
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while(bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
    bytes.push((hi>>>24)&0xff, (hi>>>16)&0xff, (hi>>>8)&0xff, hi&0xff,
               (lo>>>24)&0xff, (lo>>>16)&0xff, (lo>>>8)&0xff, lo&0xff);
    var K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    var h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var w = new Array(64);
    function rotr(x, n){ return (x >>> n) | (x << (32 - n)); }
    for(var off = 0; off < bytes.length; off += 64){
      for(var t = 0; t < 16; t++){
        w[t] = ((bytes[off+t*4]<<24) | (bytes[off+t*4+1]<<16) | (bytes[off+t*4+2]<<8) | bytes[off+t*4+3]) | 0;
      }
      for(t = 16; t < 64; t++){
        var s0 = rotr(w[t-15],7) ^ rotr(w[t-15],18) ^ (w[t-15] >>> 3);
        var s1 = rotr(w[t-2],17) ^ rotr(w[t-2],19) ^ (w[t-2] >>> 10);
        w[t] = (w[t-16] + s0 + w[t-7] + s1) | 0;
      }
      var a=h[0], b=h[1], cc=h[2], d=h[3], e=h[4], f=h[5], g=h[6], hh=h[7];
      for(t = 0; t < 64; t++){
        var S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[t] + w[t]) | 0;
        var S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22);
        var maj = (a & b) ^ (a & cc) ^ (b & cc);
        var t2 = (S0 + maj) | 0;
        hh=g; g=f; f=e; e=(d + t1) | 0; d=cc; cc=b; b=a; a=(t1 + t2) | 0;
      }
      h[0]=(h[0]+a)|0; h[1]=(h[1]+b)|0; h[2]=(h[2]+cc)|0; h[3]=(h[3]+d)|0;
      h[4]=(h[4]+e)|0; h[5]=(h[5]+f)|0; h[6]=(h[6]+g)|0; h[7]=(h[7]+hh)|0;
    }
    return h.map(function(x){ return ("00000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
  }
  /* 学号 → 哈希后 4 位掩码；姓名 → 稳定课堂假名（同姓名同假名，不含明文） */
  function sidMask(sid){ return sha256(String(sid || "")).slice(-4).toUpperCase(); }
  function aliasOf(name){ return "同学-" + sha256(String(name || "")).slice(0, 4).toUpperCase(); }
  /* 确定性 PRNG：xorshift32，由 8 位十六进制种子初始化，保证同种子同序列 */
  function xorshift32(seedHex){
    var x = parseInt(String(seedHex || "0").slice(0, 8), 16) >>> 0;
    if(!x) x = 0x9e3779b9;
    return function(){
      x ^= x << 13; x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;  x >>>= 0;
      return x / 4294967296;
    };
  }
  function baseHref(){
    try { return decodeURIComponent(location.pathname).indexOf("html教材") > -1 ? "" : "../html教材/"; }
    catch(e){ return ""; }
  }
  function isHomepage(){
    return /index\.html$/.test(location.pathname) && decodeURIComponentSafe(location.pathname).indexOf("html教材") > -1;
  }
  function decodeURIComponentSafe(s){
    try { return decodeURIComponent(s); } catch(e){ return s; }
  }
  function toast(msg, type){
    var t = byId("cfToast");
    if(!t){
      t = document.createElement("div");
      t.id = "cfToast";
      t.className = "cf-toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "cf-toast show" + (type ? " " + type : "");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function(){ t.className = "cf-toast"; }, 3200);
  }

  /* ---------------- 名单解析 ---------------- */
  function detectDelimiter(line){
    var s = String(line || "");
    var tabs = (s.match(/\t/g) || []).length;
    var commas = (s.match(/,/g) || []).length;
    var cn = (s.match(/，/g) || []).length;
    var semi = (s.match(/;/g) || []).length;
    var best = null, max = 0;
    if(tabs > max){ best = "\t"; max = tabs; }
    if(commas > max){ best = ","; max = commas; }
    if(cn > max){ best = "，"; max = cn; }
    if(semi > max){ best = ";"; max = semi; }
    return best;
  }
  function parseCsvLine(line){
    var out = [], cur = "", quoted = false;
    for(var i = 0; i < line.length; i++){
      var c = line.charAt(i);
      if(c === '"'){
        if(quoted && line.charAt(i + 1) === '"'){ cur += '"'; i++; }
        else quoted = !quoted;
      }else if(c === "," && !quoted){
        out.push(cur.trim()); cur = "";
      }else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function splitLine(line, delim){
    if(delim === null) return line.trim().split(/\s{2,}/).map(trim);
    if(delim === ",") return parseCsvLine(line);
    return line.split(delim).map(trim);
  }
  function pick(o, keys){
    for(var i = 0; i < keys.length; i++){
      var v = o[keys[i]];
      if(v !== undefined && v !== null && v !== "") return v;
    }
    return "";
  }
  function normalizeData(data){
    var arr = Array.isArray(data) ? data : ((data && (data.学生 || data.students || data.data)) || []);
    if(!Array.isArray(arr)) return [];
    return arr.map(function(o){
      return {
        序号: pick(o, ["序号", "no", "NO", "index", "order"]),
        学号: pick(o, ["学号", "studentId", "student_id", "sid", "id", "ID"]),
        姓名: pick(o, ["姓名", "name", "Name"]),
        专业: pick(o, ["专业", "major", "Major", "院系"]),
        状态: pick(o, ["状态", "status", "statusText"]),
        备注: pick(o, ["备注", "note", "remark"])
      };
    });
  }
  function parseRosterText(text){
    var t = String(text || "").trim();
    if(!t) return {header:[], rows:[], hasHeader:false};
    if(t.charAt(0) === "[" || t.charAt(0) === "{"){
      var data;
      try { data = JSON.parse(t); }
      catch(e){ throw new Error("JSON 解析失败：" + e.message); }
      var arr = normalizeData(data);
      if(!arr.length) throw new Error("JSON 中没有读到学生记录");
      var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
      return {
        header: keys,
        rows: arr.map(function(s){ return keys.map(function(k){ return s[k] || ""; }); }),
        hasHeader: true,
        json: true
      };
    }
    var lines = t.split(/\r?\n/).filter(function(l){ return l.trim(); });
    var delim = detectDelimiter(lines[0]);
    var matrix = lines.map(function(l){ return splitLine(l, delim); });
    var width = 0;
    matrix.forEach(function(r){ if(r.length > width) width = r.length; });
    if(width > 12) width = 12;
    matrix.forEach(function(r){ while(r.length < width) r.push(""); });
    var hasHeader = matrix[0].some(function(c){
      return /学号|姓名|专业|序号|student|name|major|^id$|^no\.?$/i.test(trim(c));
    });
    var header = hasHeader ? matrix[0].slice(0, width) : [];
    if(!hasHeader){ for(var i = 0; i < width; i++) header.push("第" + (i + 1) + "列"); }
    var rows = hasHeader ? matrix.slice(1) : matrix;
    return {header:header, rows:rows, hasHeader:hasHeader, delimiter:delim};
  }
  function guessMapping(parsed){
    var g = {};
    var patterns = {
      学号: /学号|student\s*id|^id$|^sno$|^no\./i,
      姓名: /姓名|名字|^name$/i,
      专业: /专业|major|院系/i,
      状态: /状态|考勤|status/i,
      备注: /备注|说明|note|remark/i,
      序号: /序号|^no\.?$|编号|index|序/i
    };
    ["学号", "姓名", "专业", "状态", "备注", "序号"].forEach(function(k){
      for(var i = 0; i < parsed.header.length; i++){
        if(g[k] === undefined && patterns[k].test(trim(parsed.header[i]))) g[k] = i;
      }
    });
    if(!parsed.hasHeader){
      if(parsed.header.length >= 4){ g.序号 = 0; g.学号 = 1; g.姓名 = 2; g.专业 = 3; }
      else if(parsed.header.length === 3){ g.学号 = 0; g.姓名 = 1; g.专业 = 2; }
      else if(parsed.header.length === 2){ g.学号 = 0; g.姓名 = 1; }
    }
    return g;
  }

  /* ---------------- 存取与 JSON ---------------- */
  function loadLocal(){
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.学生) ? data : null;
    } catch(e){ return null; }
  }
  function saveLocal(){
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.roster));
      return true;
    } catch(e){
      toast("本机存储不可用，状态可能无法保留", "warn");
      return false;
    }
  }
  function hasRoster(){ return state.roster.学生.length > 0; }
  function rosterJson(){
    return JSON.stringify({
      课程: state.roster.课程 || "信息系统分析与设计",
      更新时间: state.roster.更新时间 || "",
      学生: state.roster.学生.map(function(s){
        return {
          序号: Number(s.序号) || 0,
          学号: String(s.学号 || ""),
          姓名: String(s.姓名 || ""),
          专业: String(s.专业 || ""),
          状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
          备注: String(s.备注 || "")
        };
      })
    }, null, 2);
  }
  function downloadJson(text){
    try {
      var blob = new Blob([text], {type:"application/json;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "选课名单.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ return false; }
  }
  /* ---- 导出到仓库：绑定目录后可一键写入 ---- */
  function openDb(){
    return new Promise(function(resolve, reject){
      if(!window.indexedDB){ reject(new Error("浏览器不支持目录记忆")); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function(){ req.result.createObjectStore("settings"); };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error || new Error("数据库打开失败")); };
    });
  }
  function getRepoHandle(){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var req = db.transaction("settings", "readonly").objectStore("settings").get("repoDir");
        req.onsuccess = function(){ resolve(req.result || null); };
        req.onerror = function(){ reject(req.error); };
      });
    }).catch(function(){ return null; });
  }
  function setRepoHandle(handle){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put(handle, "repoDir");
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ reject(tx.error); };
      });
    }).catch(function(){ return false; });
  }
  function canWrite(handle){
    if(!handle || !handle.queryPermission) return Promise.resolve(false);
    return handle.queryPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function askWrite(handle){
    if(!handle || !handle.requestPermission) return Promise.resolve(false);
    return handle.requestPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function writeToDir(handle, text){
    return handle.getFileHandle(REPO_FILE, {create:true})
      .then(function(fh){ return fh.createWritable(); })
      .then(function(w){ return w.write(text).then(function(){ return w.close(); }); });
  }
  function updateRepoState(){
    var el = byId("cfRepoState");
    if(!el) return;
    if(!window.showDirectoryPicker){ el.textContent = "本地目录：当前浏览器不支持直接写入，可使用下载方式。"; return; }
    getRepoHandle().then(function(h){
      if(!h){ el.textContent = "本地目录：尚未绑定，点「写入本地目录」时选择 ISAD 仓库根目录。"; return; }
      canWrite(h).then(function(ok){
        el.textContent = ok ? "本地目录：已绑定，可一键写入 " + REPO_FILE + "。" : "本地目录：已绑定，写入时会请求重新授权。";
      });
    });
  }
  function saveToRepo(forcePick){
    var text = rosterJson();
    if(!hasRoster()){ openImport(); return; }
    if(!window.showDirectoryPicker){
      downloadJson(text);
      toast("当前浏览器不支持直接写入目录，已下载 " + REPO_FILE);
      return;
    }
    getRepoHandle().then(function(handle){
      if(forcePick || !handle) return null;
      return canWrite(handle).then(function(ok){
        if(ok) return handle;
        return askWrite(handle).then(function(ok2){ return ok2 ? handle : null; });
      });
    }).then(function(handle){
      if(handle) return handle;
      return window.showDirectoryPicker({id:"isad-repo", mode:"readwrite"}).then(function(picked){
        return setRepoHandle(picked).then(function(){ return picked; });
      });
    }).then(function(handle){
      if(!handle) return;
      return writeToDir(handle, text).then(function(){
        toast("已写入仓库目录：" + REPO_FILE);
        updateRepoState();
      });
    }).catch(function(e){
      if(e && e.name === "AbortError"){ toast("已取消导出", "warn"); return; }
      downloadJson(text);
      toast("直接写入失败，已改为下载 JSON", "warn");
    });
  }
  function loadXlsxLib(){
    if(window.XLSX) return Promise.resolve(window.XLSX);
    if(state.xlsxPromise) return state.xlsxPromise;
    state.xlsxPromise = new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = XLSX_LIB;
      s.onload = function(){ window.XLSX ? resolve(window.XLSX) : reject(new Error("解析库未就绪")); };
      s.onerror = function(){ state.xlsxPromise = null; reject(new Error("解析库加载失败")); };
      document.head.appendChild(s);
    });
    return state.xlsxPromise;
  }
  function loadFromRepo(silent){
    return fetch(ROSTER_URL + "?t=" + Date.now(), {cache:"no-store"})
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(data){
        var arr = normalizeData(data);
        if(!arr.length) throw new Error("仓库名单为空");
        state.roster.学生 = arr.map(function(s, i){
          return {
            序号: s.序号 || (i + 1),
            学号: trim(s.学号),
            姓名: trim(s.姓名),
            专业: trim(s.专业),
            状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
            备注: trim(s.备注)
          };
        });
        state.roster.更新时间 = (data && data.更新时间) || new Date().toLocaleString("zh-CN");
        saveLocal();
        refreshRosterRows();
        if(!silent) toast("已从仓库载入 " + arr.length + " 人");
        return arr.length;
      })
      .catch(function(e){
        if(!silent) toast("读取仓库名单失败：" + e.message, "warn");
        throw e;
      });
  }

  /* ---------------- 上传到线上仓库（GitHub Contents API） ---------------- */
  function toBase64(str){
    if(window.TextEncoder){
      var bytes = new TextEncoder().encode(str), bin = "";
      for(var i = 0; i < bytes.length; i += 0x8000){
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function ghPath(){ return encodeURIComponent(REPO_FILE); }
  function getOnlineSha(token){
    return fetch(GH_API + "/contents/" + ghPath() + "?ref=" + GH_BRANCH, {headers:ghHeaders(token)})
      .then(function(r){
        if(r.status === 200) return r.json().then(function(j){ return j.sha || null; });
        if(r.status === 404) return null;
        if(r.status === 401) throw new Error("令牌无效或已过期");
        if(r.status === 403) throw new Error("没有访问权限或请求过于频繁");
        throw new Error("HTTP " + r.status);
      });
  }
  function putOnline(token, text, sha){
    var payload = {message:"ClassFlow: 更新选课名单", content:toBase64(text), branch:GH_BRANCH};
    if(sha) payload.sha = sha;
    return fetch(GH_API + "/contents/" + ghPath(), {
      method:"PUT", headers:ghHeaders(token), body:JSON.stringify(payload)
    }).then(function(r){
      return r.json().then(function(j){
        var failed = (typeof r.status === "number") ? (r.status >= 400) : !r.ok;
        if(failed) throw new Error(j.message || ("HTTP " + (r.status || "")));
        return j;
      });
    });
  }
  function getToken(){
    if(state.githubToken) return state.githubToken;
    try { return sessionStorage.getItem(GH_TOKEN_KEY) || ""; } catch(e){ return ""; }
  }
  function openUploadModal(){
    var token = getToken();
    var body =
      '<p class="cf-sub">将当前名单直接提交到线上仓库 <code>DSDH-Python/ISAD</code> → <code>' + REPO_FILE + '</code>（<code>' + GH_BRANCH + '</code> 分支）。</p>' +
      '<label class="cf-field"><span>GitHub Personal Access Token</span>' +
        '<input type="password" id="cfToken" autocomplete="off" spellcheck="false" placeholder="ghp_… 或 github_pat_…" value="' + esc(token) + '">' +
      '</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfRememberToken"' + (token ? " checked" : "") + '> 本次会话记住令牌（只存于浏览器会话，不写入本地文件）</label>' +
      '<p class="cf-sub">令牌需对该仓库有 Contents 写权限：经典 token 勾选 <code>repo</code>；fine-grained token 授予该仓库 <code>Contents: write</code>。' +
        '<a href="https://github.com/settings/tokens/new?scopes=repo&description=ISAD%20ClassFlow" target="_blank" rel="noopener noreferrer">创建令牌 →</a></p>' +
      '<p class="cf-sub" id="cfUploadStatus">令牌只用于调用 GitHub API，不会随名单内容上传。</p>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="doUpload">上传并提交</button>';
    openModal("上传到线上仓库", body, foot);
  }
  function performUpload(){
    var input = byId("cfToken");
    var token = input ? input.value.trim() : "";
    if(!token){ toast("请输入 GitHub 令牌", "warn"); return; }
    state.githubToken = token;
    try {
      if(byId("cfRememberToken").checked) sessionStorage.setItem(GH_TOKEN_KEY, token);
      else sessionStorage.removeItem(GH_TOKEN_KEY);
    } catch(e){}
    var status = byId("cfUploadStatus");
    status.textContent = "正在检查线上文件…";
    var text = rosterJson();
    getOnlineSha(token).then(function(sha){
      status.textContent = "正在提交到 GitHub…";
      return putOnline(token, text, sha);
    }).then(function(res){
      var url = res.html_url || ("https://github.com/DSDH-Python/ISAD/blob/" + GH_BRANCH + "/" + ghPath());
      status.innerHTML = '✓ 已上传并提交 · <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">查看线上文件 →</a>';
      status.className = "cf-sub cf-ok-inline";
      toast("已上传到线上仓库");
    }).catch(function(e){
      var msg = (e && e.message) || "未知错误";
      if(msg.indexOf("fetch") > -1 || msg.indexOf("Failed") > -1) msg = "网络请求失败，请检查网络后重试";
      status.textContent = "上传失败：" + msg;
      status.className = "cf-sub";
      toast("上传失败：" + msg, "warn");
    });
  }

  /* ---------------- 悬浮条 ---------------- */
  function initDock(){
    if(byId("cfDock")) return;
    var dock = document.createElement("aside");
    dock.id = "cfDock";
    dock.className = "cf-dock";
    dock.setAttribute("aria-label", "ClassFlow 课堂工具");
    dock.innerHTML =
      '<div class="cf-tools" id="cfTools" hidden>' +
        '<button type="button" class="cf-tool" data-cf="roster">名单</button>' +
        '<button type="button" class="cf-tool" data-cf="live">互动</button>' +
        '<button type="button" class="cf-tool" data-cf="danmaku" aria-pressed="false">弹幕</button>' +
        '<button type="button" class="cf-tool" data-cf="practice">练习</button>' +
        '<button type="button" class="cf-tool" data-cf="export" title="上传到线上仓库（GitHub）">上传</button>' +
        '<button type="button" class="cf-tool" data-cf="archive" title="导出课堂数据仓数据包（脱敏 JSON，交脚本提交）">归档</button>' +
      '</div>' +
      '<button type="button" class="cf-toggle" id="cfToggle" aria-expanded="false" aria-controls="cfTools" aria-label="展开 ClassFlow 课堂工具">' +
        '<span class="cf-mark">CF</span><span class="cf-name">ClassFlow</span><span class="cf-arrow" aria-hidden="true">›</span>' +
      '</button>';
    document.body.appendChild(dock);

    byId("cfToggle").addEventListener("click", function(){
      var tools = byId("cfTools");
      var open = tools.hidden;
      tools.hidden = !open;
      dock.classList.toggle("open", open);
      this.setAttribute("aria-expanded", String(open));
      this.setAttribute("aria-label", (open ? "收起" : "展开") + " ClassFlow 课堂工具");
      if(open && !hasRoster() && isHomepage()){
        var prompted = false;
        try { prompted = sessionStorage.getItem(SESSION_KEY) === "1"; } catch(e){}
        if(!prompted){
          try { sessionStorage.setItem(SESSION_KEY, "1"); } catch(e){}
          openImport();
        }
      }
    });

    dock.addEventListener("click", function(e){
      var btn = e.target.closest ? e.target.closest(".cf-tool") : null;
      if(!btn) return;
      var action = btn.getAttribute("data-cf");
      if(action === "roster"){ hasRoster() ? openRoster() : openImport(); }
      else if(action === "live") openLiveEntry();
      else if(action === "danmaku") toggleDanmaku(btn);
      else if(action === "practice") openPractice();
      else if(action === "export") openUploadModal();
      else if(action === "archive") exportPacket();
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function ensureModal(){
    if(state.modal) return state.modal;
    var m = document.createElement("div");
    m.className = "cf-modal";
    m.id = "cfModal";
    m.hidden = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cfModalTitle");
    m.innerHTML =
      '<div class="cf-modal-card">' +
        '<header class="cf-modal-head"><h3 class="cf-modal-title" id="cfModalTitle"></h3>' +
        '<button type="button" class="cf-modal-close" data-cf-modal="close" aria-label="关闭弹窗">×</button></header>' +
        '<div class="cf-modal-body"></div><footer class="cf-modal-foot"></footer>' +
      '</div>';
    document.body.appendChild(m);
    state.modal = m;
    m.addEventListener("click", function(e){
      if(e.target === m) closeModal();
    });
    m.querySelector(".cf-modal-close").addEventListener("click", closeModal);
    document.addEventListener("keydown", function(e){
      if(!state.modal || state.modal.hidden) return;
      if(e.key === "Escape"){ closeModal(); return; }
      if(e.key !== "Tab") return;
      var f = state.modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
      if(!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    });
    return m;
  }
  function wireFoot(){
    var foot = state.modal.querySelector(".cf-modal-foot");
    function handle(e){
      var b = e.target.closest ? e.target.closest("[data-cf-modal]") : null;
      if(!b) return;
      var a = b.getAttribute("data-cf-modal");
      if(a === "close") closeModal();
      else if(a === "liveEnter") enterLive();
      else if(a === "liveSwitch"){ cloud().clearIdentity(); stopLiveSync(); closeModal(); openLiveEntry(); }
      else if(a === "livePublish"){
        var stem = byId("cfQStem"), opts = byId("cfQOpts"), ans = byId("cfQAnswer");
        if(!stem || !stem.value.trim()){ toast("请输入题干", "warn"); return; }
        var list = opts.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ toast("至少填写两个选项", "warn"); return; }
        cloud().publishQuestion({stem:stem.value, options:list, answer_index:ans.value}).then(function(){
          toast("题目已发布给学生端"); stem.value = ""; opts.value = ""; refreshTeacherList();
        }).catch(function(err){ toast(err.message, "warn"); });
      }
      else if(a === "liveSend") sendLive();
      else if(a === "liveBack") openTeacherPanel(liveIdentity());
      else if(a === "exportStats") exportStatsCSV();
      else if(a === "archive") exportPacket();
      else if(a === "save") openUploadModal();
      else if(a === "doUpload") performUpload();
      else if(a === "localSave") saveToRepo();
      else if(a === "download"){ downloadJson(rosterJson()); toast("已下载 选课名单.json"); }
      else if(a === "roster") openRoster();
      else if(a === "import") openImport();
      else if(a === "reload") loadFromRepo(false).catch(function(){});
      else if(a === "rebind") saveToRepo(true);  /* 本地目录备用路径 */
      else if(a === "send"){
        var input = byId("cfDanmakuText");
        if(input && input.value.trim()){ shoot(input.value.trim()); input.value = ""; input.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
      else if(a === "stop"){
        var dockBtn = document.querySelector('#cfDock [data-cf="danmaku"]');
        closeModal();
        toggleDanmaku(dockBtn);
      }
      else if(a === "clear"){
        if(confirm("确定清空本机名单吗？仓库中的 JSON 文件不会被删除。")){
          state.roster.学生 = [];
          state.roster.更新时间 = "";
          saveLocal();
          closeModal();
          toast("名单已清空");
        }
      }
    }
    foot.onclick = handle;
    var mb = state.modal.querySelector(".cf-modal-body");
    if(mb) mb.addEventListener("click", handle);
  }
  function openModal(title, bodyHtml, footHtml){
    var m = ensureModal();
    state.lastFocus = document.activeElement;
    m.querySelector(".cf-modal-title").textContent = title;
    var oldBody = m.querySelector(".cf-modal-body");
    var freshBody = oldBody.cloneNode(false);
    oldBody.parentNode.replaceChild(freshBody, oldBody);
    freshBody.innerHTML = bodyHtml;
    m.querySelector(".cf-modal-foot").innerHTML = footHtml || "";
    m.hidden = false;
    document.body.classList.add("cf-lock");
    wireFoot();
    var f = m.querySelector(".cf-modal-body button, .cf-modal-body input, .cf-modal-body textarea, .cf-modal-body select");
    if(f) f.focus();
    return m;
  }
  function closeModal(){
    if(!state.modal || state.modal.hidden) return;
    state.modal.hidden = true;
    document.body.classList.remove("cf-lock");
    if(state.lastFocus && typeof state.lastFocus.focus === "function") state.lastFocus.focus();
    state.lastFocus = null;
  }

  /* ---------------- 导入名单 ---------------- */
  function openImport(){
    var body =
      '<p class="cf-sub">支持 Excel 复制粘贴（制表符分隔）、<b>.xls / .xlsx</b> 工作簿、CSV / TSV / TXT / JSON 文件；首行可以是表头。导入后生成 <code>选课名单.json</code>。</p>' +
      '<label class="cf-field"><span>粘贴名单</span><textarea id="cfInput" rows="8" spellcheck="false" placeholder="序号,学号,姓名,专业&#10;1,2503408001,张三,信息资源管理&#10;2,2503408002,李四,图书馆学"></textarea></label>' +
      '<label class="cf-field"><span>或选择文件（.xls / .xlsx / .csv / .tsv / .txt / .json）</span><input type="file" id="cfFile" accept=".xls,.xlsx,.csv,.tsv,.txt,.json,text/csv,application/json,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>' +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<div id="cfPreview" class="cf-preview" hidden></div>';
    var foot =
      '<label class="cf-check"><input type="radio" name="cfMode" value="replace" checked> 替换现有名单</label>' +
      '<label class="cf-check"><input type="radio" name="cfMode" value="append"' + (hasRoster() ? "" : " disabled") + '> 追加到现有名单</label>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" id="cfParse">解析并预览</button>';
    var m = openModal("导入选课名单", body, foot);
    updateRepoState();

    byId("cfFile").addEventListener("change", function(e){
      var file = e.target.files && e.target.files[0];
      if(!file) return;
      var name = file.name.toLowerCase();
      var reader = new FileReader();
      if(/\.(xls|xlsx)$/.test(name)){
        reader.onload = function(){
          loadXlsxLib().then(function(XLSX){
            var wb = XLSX.read(new Uint8Array(reader.result), {type:"array"});
            var sheet = wb.SheetNames[0];
            if(!sheet) throw new Error("工作簿中没有工作表");
            var csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheet], {blankrows:false});
            byId("cfInput").value = csv;
            toast("已读取工作表“" + sheet + "”，请点击“解析并预览”");
          }).catch(function(err){
            toast("Excel 读取失败：" + err.message + "；可另存为 CSV 后导入", "warn");
          });
        };
        reader.onerror = function(){ toast("文件读取失败", "warn"); };
        reader.readAsArrayBuffer(file);
        return;
      }
      reader.onload = function(){ byId("cfInput").value = String(reader.result || ""); toast("文件已读入，请点击“解析并预览”"); };
      reader.onerror = function(){ toast("文件读取失败", "warn"); };
      reader.readAsText(file, "UTF-8");
    });
    byId("cfParse").addEventListener("click", function(){
      var text = byId("cfInput").value;
      if(!text.trim()){ toast("请先粘贴名单或选择文件", "warn"); return; }
      var parsed;
      try { parsed = parseRosterText(text); }
      catch(err){ toast(err.message, "warn"); return; }
      if(!parsed.rows.length){ toast("没有读到数据行", "warn"); return; }
      renderPreview(parsed);
    });
  }
  function renderPreview(parsed){
    var box = byId("cfPreview");
    if(!box) return;
    var guess = guessMapping(parsed);
    var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
    var selects = parsed.header.map(function(h, i){
      return '<select data-col="' + i + '" aria-label="第' + (i + 1) + '列映射">' +
        '<option value="">不使用</option>' +
        keys.map(function(k){ return '<option value="' + k + '"' + (guess[k] === i ? " selected" : "") + '>' + k + "</option>"; }).join("") +
        "</select>";
    }).join("");
    var head = "<tr>" + selects + "</tr><tr>" + parsed.header.map(function(h){ return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>";
    var body = parsed.rows.slice(0, 8).map(function(row){
      return "<tr>" + row.map(function(c){ return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>";
    }).join("");
    box.innerHTML =
      '<div class="cf-preview-head">识别到 ' + parsed.rows.length + " 行 · 请在第一行下拉框确认列对应关系（下方预览前 8 行）</div>" +
      '<div class="cf-table-scroll"><table class="cf-table cf-preview-table"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>" +
      '<button type="button" class="cf-btn" id="cfConfirm">确认导入</button>';
    box.hidden = false;
    byId("cfConfirm").addEventListener("click", function(){ confirmImport(parsed); });
    box.scrollIntoView({behavior:"smooth", block:"nearest"});
  }
  function confirmImport(parsed){
    var mapping = {};
    var sels = byId("cfPreview").querySelectorAll("select[data-col]");
    Array.prototype.forEach.call(sels, function(s){
      if(s.value) mapping[s.value] = parseInt(s.getAttribute("data-col"), 10);
    });
    if(mapping.学号 === undefined && mapping.姓名 === undefined){
      toast("请至少指定“学号”或“姓名”列", "warn"); return;
    }
    var mode = "replace";
    var checked = document.querySelector('input[name="cfMode"]:checked');
    if(checked) mode = checked.value;
    if(mode === "append" && !hasRoster()) mode = "replace";

    /* ---- 导入校验（P5 / FR-02 / US-1 AC2）：重复学号、非法学号、专业缺失，定位行号并阻断 ---- */
    var ISSUE_LIMIT = 20;
    var issues = [];
    function addIssue(idx, reason){
      if(issues.length < ISSUE_LIMIT){
        /* 有表头时数据首行对应文件第 2 行 */
        issues.push({ line: idx + 1 + (parsed.hasHeader ? 1 : 0), reason: reason });
      }
    }
    var rowSeen = {};
    parsed.rows.forEach(function(row, idx){
      var sid = mapping.学号 !== undefined ? trim(row[mapping.学号]) : "";
      var name = mapping.姓名 !== undefined ? trim(row[mapping.姓名]) : "";
      if(!sid && !name) return; /* 全空行跳过，不校验 */
      if(sid){
        if(!/^[A-Za-z0-9\-_]{4,24}$/.test(sid)){
          addIssue(idx, "学号“" + sid + "”格式非法（需 4–24 位字母/数字/连字符）");
        }
        if(rowSeen[sid]) addIssue(idx, "学号“" + sid + "”重复");
        rowSeen[sid] = true;
      }
      if(mapping.专业 !== undefined && !trim(row[mapping.专业])){
        addIssue(idx, "专业缺失");
      }
    });
    if(issues.length){
      showImportIssues(issues);
      return;
    }

    var list = mode === "append" ? state.roster.学生.slice() : [];
    var seen = {};
    list.forEach(function(s){ if(s.学号) seen[String(s.学号)] = true; });
    var added = 0;
    parsed.rows.forEach(function(row){
      var sid = mapping.学号 !== undefined ? trim(row[mapping.学号]) : "";
      var name = mapping.姓名 !== undefined ? trim(row[mapping.姓名]) : "";
      if(!sid && !name) return;
      if(sid && seen[sid]) return;
      var rawStatus = mapping.状态 !== undefined ? trim(row[mapping.状态]) : "";
      var major = mapping.专业 !== undefined ? trim(row[mapping.专业]) : "";
      var remark = mapping.备注 !== undefined ? trim(row[mapping.备注]) : "";
      var no = mapping.序号 !== undefined ? trim(row[mapping.序号]) : "";
      list.push({
        序号: no || (list.length + 1),
        学号: sid || ("—" + (list.length + 1)),
        姓名: name || "（未填）",
        专业: major,
        状态: STATUS.indexOf(rawStatus) > -1 ? rawStatus : "正常",
        备注: remark
      });
      if(sid) seen[sid] = true;
      added++;
    });
    if(!added){ toast("没有可导入的有效行，请检查列映射", "warn"); return; }
    list.forEach(function(s, i){ s.序号 = i + 1; });
    state.roster.学生 = list;
    state.roster.更新时间 = new Date().toLocaleString("zh-CN");
    saveLocal();
    var json = rosterJson();
    downloadJson(json);
    showImportSuccess(added, json);
  }
  /* 导入校验未通过：在预览区列出问题行号并阻断写入（FR-02 / US-1 AC2） */
  function showImportIssues(issues){
    var box = byId("cfPreview");
    if(!box) return;
    var rows = issues.map(function(it){
      return "<li>第 " + it.line + " 行：" + esc(it.reason) + "</li>";
    }).join("");
    var more = issues.length >= 20 ? "<li class=\"cf-sub\">… 问题较多，仅显示前 20 条</li>" : "";
    box.innerHTML =
      '<div class="cf-import-issues" style="border:1px solid #e6b0b0;background:#fff5f5;color:#a33;border-radius:8px;padding:12px 14px;margin-bottom:10px;">' +
        "<b>导入已阻断：发现 " + issues.length + " 处问题</b>" +
        '<ul style="margin:8px 0 0;padding-left:20px;line-height:1.7;">' + rows + more + "</ul>" +
        '<p class="cf-sub" style="margin:8px 0 0;">请修正原文件中的对应行后重新上传；未写入任何数据。</p>' +
      "</div>";
    box.hidden = false;
    toast("导入被阻断：发现 " + issues.length + " 处数据问题", "warn");
    box.scrollIntoView({behavior:"smooth", block:"nearest"});
  }
  function showImportSuccess(added, json){
    var m = state.modal;
    m.querySelector(".cf-modal-title").textContent = "导入完成";
    m.querySelector(".cf-modal-body").innerHTML =
      '<div class="cf-ok"><b>✓ 已导入 ' + added + " 条记录</b>" +
      "<p>已生成 <code>选课名单.json</code>，包含序号、学号、姓名、专业（另含状态、备注），并自动下载了一份。</p>" +
      '<p class="cf-sub">点击下方「上传到线上仓库」，用有写权限的 GitHub 令牌即可把 <code>选课名单.json</code> 直接提交到线上仓库；也可写入本地目录或下载后手动提交。</p></div>' +
      '<pre class="cf-json-preview">' + esc(json.slice(0, 1200)) + (json.length > 1200 ? "\n…" : "") + "</pre>";
    m.querySelector(".cf-modal-foot").innerHTML =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到线上仓库</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">重新下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="roster">查看全班名单</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    wireFoot();
  }

  /* ---------------- 全班名单与考勤状态 ---------------- */
  function statsHtml(){
    var c = {全部:state.roster.学生.length};
    STATUS.forEach(function(s){ c[s] = 0; });
    state.roster.学生.forEach(function(s){
      var k = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      c[k]++;
    });
    var keys = ["全部"].concat(STATUS);
    return '<div class="cf-stats">' + keys.map(function(k){
      return '<span class="cf-stat">' + k + " <b>" + c[k] + "</b></span>";
    }).join("") + "</div>";
  }
  function rowsHtml(){
    var kw = state.rosterView.keyword.toLowerCase();
    var filter = state.rosterView.filter;
    var rows = [];
    state.roster.学生.forEach(function(s, i){
      if(filter !== "全部" && (STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常") !== filter) return;
      var hay = [s.序号, s.学号, s.姓名, s.专业, s.备注].join(" ").toLowerCase();
      if(kw && hay.indexOf(kw) < 0) return;
      rows.push({i:i, s:s});
    });
    if(!rows.length) return '<tr><td colspan="6" class="cf-empty">没有符合条件的学生</td></tr>';
    return rows.map(function(r){
      var s = r.s, st = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      return "<tr>" +
        "<td>" + esc(s.序号) + "</td>" +
        "<td>" + esc(s.学号) + "</td>" +
        "<td><b>" + esc(s.姓名) + "</b></td>" +
        "<td>" + esc(s.专业) + "</td>" +
        '<td><select class="cf-status cf-s-' + STATUS_CODE[st] + '" data-status="' + r.i + '" aria-label="' + esc(s.姓名) + '的考勤状态">' +
          STATUS.map(function(k){ return '<option value="' + k + '"' + (k === st ? " selected" : "") + ">" + k + "</option>"; }).join("") +
        "</select></td>" +
        '<td><input class="cf-remark" data-remark="' + r.i + '" value="' + esc(s.备注) + '" placeholder="备注" aria-label="' + esc(s.姓名) + '的备注"></td>' +
      "</tr>";
    }).join("");
  }
  function refreshRosterRows(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var body = m.querySelector(".cf-modal-body");
    var tbody = byId("cfRosterRows");
    if(!body || !tbody) return;
    tbody.innerHTML = rowsHtml();
    var stats = byId("cfStats");
    if(stats) stats.innerHTML = statsHtml();
    Array.prototype.forEach.call(body.querySelectorAll(".cf-chip"), function(chip){
      chip.classList.toggle("on", chip.getAttribute("data-filter") === state.rosterView.filter);
    });
  }
  function openRoster(){
    state.rosterView = {filter:"全部", keyword:""};
    var body =
      '<div id="cfStats">' + statsHtml() + "</div>" +
      '<div class="cf-toolbar"><input id="cfSearch" class="cf-search" type="search" placeholder="搜索学号 / 姓名 / 专业" aria-label="搜索名单">' +
      '<div class="cf-chips">' + ["全部"].concat(STATUS).map(function(k){
        return '<button type="button" class="cf-chip' + (k === "全部" ? " on" : "") + '" data-filter="' + k + '">' + k + "</button>";
      }).join("") + "</div></div>" +
      '<div class="cf-table-scroll"><table class="cf-table"><thead><tr>' +
        "<th>序号</th><th>学号</th><th>姓名</th><th>专业</th><th>状态</th><th>备注</th>" +
      "</tr></thead><tbody id=\"cfRosterRows\">" + rowsHtml() + "</tbody></table></div>" +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<p class="cf-sub">状态与备注保存在本机浏览器；上传到线上仓库后全班可见。更新时间：' + esc(state.roster.更新时间 || "—") + "</p>";
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到线上仓库</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="rebind">换本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="reload">从仓库载入</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="import">重新导入</button>' +
      '<button type="button" class="cf-btn danger" data-cf-modal="clear">清空名单</button>';
    var m = openModal("全班名单 · 考勤标记", body, foot);
    updateRepoState();
    var mb = m.querySelector(".cf-modal-body");
    mb.addEventListener("input", function(e){
      if(e.target.id === "cfSearch"){
        state.rosterView.keyword = e.target.value.trim();
        refreshRosterRows();
      }
      if(e.target.matches && e.target.matches("[data-remark]")){
        var i = parseInt(e.target.getAttribute("data-remark"), 10);
        if(state.roster.学生[i]){
          state.roster.学生[i].备注 = e.target.value;
          state.roster.更新时间 = new Date().toLocaleString("zh-CN");
          saveLocal();
        }
      }
    });
    mb.addEventListener("change", function(e){
      if(!e.target.matches || !e.target.matches("[data-status]")) return;
      var i = parseInt(e.target.getAttribute("data-status"), 10);
      var s = state.roster.学生[i];
      if(!s) return;
      s.状态 = e.target.value;
      s.备注 = s.备注 || "";
      state.roster.更新时间 = new Date().toLocaleString("zh-CN");
      saveLocal();
      e.target.className = "cf-status cf-s-" + (STATUS_CODE[s.状态] || "other");
      refreshRosterRows();
      toast(s.姓名 + " 已标记为“" + s.状态 + "”");
    });
    mb.addEventListener("click", function(e){
      var chip = e.target.closest ? e.target.closest("[data-filter]") : null;
      if(!chip) return;
      state.rosterView.filter = chip.getAttribute("data-filter");
      refreshRosterRows();
    });
  }

  /* ---------------- 云端师生互动 ---------------- */
  function hasCloud(){ return !!cloud(); }
  function liveIdentity(){ return hasCloud() ? cloud().getIdentity() : null; }

  function openLiveEntry(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var id = liveIdentity();
    if(id){ openLivePanel(); return; }
    var body =
      '<p class="cf-sub">输入课堂号与昵称即可进入；同一课堂号内学生弹幕与答题实时汇聚到教师端（约 2 秒同步）。</p>' +
      '<label class="cf-field"><span>身份</span><select id="cfLiveRole">' +
        '<option value="student">学生（发弹幕 / 答题）</option>' +
        '<option value="teacher">教师（发布题目 / 管理弹幕）</option>' +
      '</select></label>' +
      '<label class="cf-field"><span>课堂号</span><input id="cfLiveRoom" type="text" maxlength="24" value="' + esc(cloud().config.defaultRoom) + '" placeholder="ISAD"></label>' +
      '<label class="cf-field"><span>昵称 / 姓名</span><input id="cfLiveName" type="text" maxlength="40" placeholder="例如：张三"></label>' +
      '<div id="cfTeacherGate" hidden><label class="cf-field"><span>一次性课堂码</span><input id="cfTeacherCode" type="password" autocomplete="off" placeholder="向授课教师索取本次课堂码"></label>' +
      '<p class="cf-sub">身份由服务端校验并签发会话令牌（45 分钟有效）；前端不保存口令、不作明文比对，令牌不入仓库与日志。演示环境未注入校验服务时，课堂码仅本会话兑付一次。</p></div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveEnter">进入课堂</button>';
    openModal("进入课堂互动", body, foot);
    var role = byId("cfLiveRole");
    role.addEventListener("change", function(){ byId("cfTeacherGate").hidden = role.value !== "teacher"; });
  }
  function enterLive(){
    var role = byId("cfLiveRole").value;
    var room = byId("cfLiveRoom").value.trim();
    var name = byId("cfLiveName").value.trim();
    if(!name){ toast("请输入昵称", "warn"); return; }
    function grant(){
      cloud().setIdentity(role, room, name);
      startLiveSync();
      openLivePanel();
      toast("已进入课堂：" + (room || cloud().config.defaultRoom));
    }
    if(role !== "teacher"){ grant(); return; }
    /* 教师身份：课堂码交给会话层异步校验（服务端钩子优先），前端不比对明文 */
    Promise.resolve(cloud().checkTeacherCode(byId("cfTeacherCode").value, room))
      .then(function(ok){
        if(!ok){ toast("课堂码无效或已在本会话使用", "warn"); return; }
        grant();
      })
      .catch(function(err){ toast(err.message || "身份校验失败", "warn"); });
  }
  function stopLiveSync(){
    if(state.live.dmStop){ state.live.dmStop(); state.live.dmStop = null; }
    if(state.live.qStop){ state.live.qStop(); state.live.qStop = null; }
  }
  /* 增量游标持久化到会话存储（FR-17 / P3）：按课堂号隔离，刷新后不重复拉取历史。
     存 sessionStorage 而非内存：关页/刷新保留，换课堂号因 room 不同自动归零。 */
  var CURSOR_KEY = "isad_classflow_live_cursor_v1";
  function loadCursor(room){
    try {
      var c = JSON.parse(sessionStorage.getItem(CURSOR_KEY) || "null");
      if(c && c.room === room){
        return { dm: parseInt(c.lastDm, 10) || 0, q: parseInt(c.lastQ, 10) || 0 };
      }
    } catch(e){}
    return { dm: 0, q: 0 };
  }
  function saveCursor(room, dm, q){
    try { sessionStorage.setItem(CURSOR_KEY, JSON.stringify({room:room, lastDm:dm, lastQ:q})); } catch(e){}
  }
  function startLiveSync(){
    stopLiveSync();
    var id = liveIdentity();
    if(!id || !hasCloud()) return;
    var room = id.room || cloud().config.defaultRoom;
    var cursor = loadCursor(room);
    state.live.lastDm = cursor.dm;
    state.live.lastQ = cursor.q;
    state.live.dmStop = cloud().poll(function(){
      return cloud().fetchDanmaku(state.live.lastDm).then(function(rows){
        if(!rows.length) return;
        rows.forEach(function(r){
          state.live.lastDm = Math.max(state.live.lastDm, r.id);
          if(r.visible !== false && (id.role === "teacher" || r.nickname !== id.nickname)) shoot(r.content);
        });
        saveCursor(room, state.live.lastDm, state.live.lastQ);
        if(id.role === "teacher") refreshTeacherList();
      });
    });
    state.live.qStop = cloud().poll(function(){
      return cloud().fetchQuestions(state.live.lastQ).then(function(rows){
        if(!rows.length) return;
        rows.forEach(function(r){ state.live.lastQ = Math.max(state.live.lastQ, r.id); });
        saveCursor(room, state.live.lastDm, state.live.lastQ);
        if(id.role === "student") showIncomingQuestion(rows[rows.length - 1]);
        else refreshTeacherList();
      });
    });
  }
  function refreshTeacherList(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var box = byId("cfLiveDmList");
    if(box){
      cloud().fetchDanmaku(0, 100).then(function(rows){
        box.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(r.nickname) + "</span>" +
            '<span class="cf-dm-text">' + esc(r.content) + "</span>" +
            (r.visible !== false ? '<button type="button" class="cf-dm-hide" data-hide="' + r.id + '">隐藏</button>' : '<span class="cf-dm-hidden">已隐藏</span>') +
            "</div>";
        }).join("") : '<div class="cf-empty">暂无弹幕</div>';
      }).catch(function(){});
    }
    var qbox = byId("cfLiveQuestionList");
    if(qbox){
      cloud().fetchQuestions(0).then(function(rows){
        qbox.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          var opts = parseOptions(r.options);
          return '<div class="cf-q-row"><b>#' + r.id + " " + esc(r.stem) + "</b>" +
            '<span class="cf-sub">' + opts.map(function(o, i){ return "ABCD"[i] + ". " + esc(o); }).join(" · ") + "</span>" +
            '<button type="button" class="cf-btn ghost" data-stats="' + r.id + '">答题统计</button>' +
            '<button type="button" class="cf-btn ghost" data-withdraw="' + r.id + '">撤回</button></div>';
        }).join("") : '<div class="cf-empty">暂无已发布题目</div>';
      }).catch(function(){});
    }
  }
  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }

  /* ==========================================================
     A4 · 答题统计与公平性（FR-18/19/20/21，04 文档 4.4 节）
     ========================================================== */
  /* 按题聚合正确率与难度系数 P。answer_index 缺失时正确率记 0 并提示。
     输入 answers 为云端答卷行，questions 为题目行（含 answer_index）。 */
  function analyzeDifficulty(answers, questions){
    var list = Array.isArray(answers) ? answers : [];
    var qs = Array.isArray(questions) ? questions : [];
    var meta = {};
    qs.forEach(function(q){ meta[String(q.id)] = q; });
    if(!qs.length){
      var seen = {};
      list.forEach(function(a){ seen[String(a.question_id)] = true; });
      Object.keys(seen).forEach(function(k){ meta[k] = {id:k}; });
    }
    return Object.keys(meta).map(function(qid){
      var rows = list.filter(function(a){ return String(a.question_id) === qid; });
      var counts = [0, 0, 0, 0];
      rows.forEach(function(r){
        var c = parseInt(r.choice, 10);
        if(c >= 0 && c < 4) counts[c]++;
      });
      var total = counts[0] + counts[1] + counts[2] + counts[3];
      var q = meta[qid] || {};
      var ans = parseInt(q.answer_index, 10);
      var hasKey = !isNaN(ans) && ans >= 0;
      var correct = hasKey ? counts[ans] : 0;
      var rate = total ? correct / total : 0;
      var hint;
      if(!total) hint = "暂无作答数据";
      else if(!hasKey) hint = "题目缺少正确答案索引，无法判定正确率（数据质量问题）";
      else if(rate < 0.4) hint = "正确率偏低（<40%），建议课堂复讲该题知识点并复盘选项设计";
      else if(rate < 0.7) hint = "正确率中等（40%–70%），建议课后发布解析与同类练习";
      else hint = "掌握良好（≥70%），可进入拓展题";
      return {
        question_id: qid,
        stem: String(q.stem || "").slice(0, 200),
        counts: counts, total: total, correct: correct,
        correctRate: rate, difficulty: rate, hint: hint
      };
    });
  }
  /* 导出统计 CSV（FR-20 / UC-18）：按题一行，字段口径与 04 文档 difficulty.csv 一致。 */
  function exportStatsCSV(){
    var cached = state.archive.lastStats;
    if(!cached){
      toast("请先打开某题的答题统计", "warn"); return false;
    }
    var s = cached.stat;
    var rows = [{
      question_id: s.question_id, stem: s.stem,
      A: s.counts[0], B: s.counts[1], C: s.counts[2], D: s.counts[3],
      sample_size: s.total, correct_count: s.correct,
      correct_rate: Number(s.correctRate.toFixed(4)),
      difficulty: Number(s.difficulty.toFixed(4)), hint: s.hint
    }];
    var csv = toCsv(rows, ["question_id","stem","A","B","C","D","sample_size","correct_count","correct_rate","difficulty","hint"]);
    return downloadText("difficulty.csv", csv, "text/csv;charset=utf-8");
  }
  /* 可复现随机点名（FR-18 / NFR-09）：默认种子 = lessonId + sha256(排序后学号列表)。
     确定性 PRNG（xorshift32）+ Fisher-Yates，同种子同名单两次结果完全一致。 */
  function reproducibleRollCall(lessonId, roster, seed){
    var list = Array.isArray(roster) ? roster : [];
    var sids = list.map(function(s){ return String(s.学号 != null ? s.学号 : (s.sid || "")); });
    var sourceHash = sha256(sids.slice().sort().join(","));
    var finalSeed = seed || (String(lessonId || "") + "|" + sourceHash);
    var rnd = xorshift32(sha256(finalSeed));
    var idx = list.map(function(_, i){ return i; });
    for(var i = idx.length - 1; i > 0; i--){
      var j = Math.floor(rnd() * (i + 1));
      var tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
    }
    var sequence = idx.map(function(pos, n){
      var s = list[pos] || {};
      return {
        seq: n + 1,
        alias: s.alias || aliasOf(s.姓名 || s.name || ""),
        sidMask: s.sidMask || sidMask(s.学号 || s.sid || "")
      };
    });
    return {seed:finalSeed, sourceHash:sourceHash, lessonId:String(lessonId||""), sequence:sequence};
  }
  /* 重复作答 / 代答识别（FR-19 / NFR-10）：
     规则1 同假名同题多次提交；规则2 同会话标识关联多个假名。
     aliases 可选：{alias_hash: alias} 映射，用于回填可读标记（标记本身只含假名）。 */
  function detectDuplicates(answers, aliases){
    var list = Array.isArray(answers) ? answers : [];
    var map = aliases || {};
    var seen = {};
    var duplicateRows = [];
    list.forEach(function(a){
      var key = String(a.question_id) + "|" + String(a.alias_hash || a.alias || "");
      if(seen[key]){
        duplicateRows.push({
          question_id: a.question_id,
          alias_hash: a.alias_hash || "",
          alias: map[a.alias_hash] || "",
          reason: "same-alias-same-question@v1",
          evidence_count: seen[key].count + 1
        });
        seen[key].count++;
      } else {
        seen[key] = {count:1, alias:a.alias_hash || ""};
      }
    });
    var bySession = {};
    list.forEach(function(a){
      var sh = a.session_hash || "";
      if(!sh) return;
      bySession[sh] = bySession[sh] || {};
      bySession[sh][String(a.alias_hash || a.alias || "")] = true;
    });
    var flaggedAliases = [];
    Object.keys(bySession).forEach(function(sh){
      var names = Object.keys(bySession[sh]);
      if(names.length > 1){
        names.forEach(function(n){
          flaggedAliases.push({
            session_hash: sh, alias_hash: n, alias: map[n] || "",
            reason: "multi-alias-same-session@v1"
          });
        });
      }
    });
    return {duplicateRows:duplicateRows, flaggedAliases:flaggedAliases};
  }

  /* ==========================================================
     A5 · 课堂数据仓采集 / 脱敏 / 导出（FR-04/05/06，04 文档 1.5 节）
     网页端只产出规范数据包，绝不调用 GitHub API（提交由 Python 脚本负责）。
     ========================================================== */
  function stripLongDigits(s){
    /* 备注/弹幕中的长数字串（学号、手机号）一律去除，防止绕过掩码泄漏 */
    return String(s == null ? "" : s).replace(/[0-9]{6,}/g, "[数字已过滤]").slice(0, 200);
  }
  /* 学号→哈希后 4 位掩码、姓名→课堂假名；字段白名单，未知字段一律丢弃 */
  function sanitizeRoster(input){
    var list = Array.isArray(input) ? input : [];
    return list.map(function(s){
      return {
        alias: aliasOf(s.姓名 || s.name || ""),
        sidMask: sidMask(s.学号 || s.sid || ""),
        status: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
        note: stripLongDigits(s.备注 || s.note || ""),
        marked_at: String(s.更新时间 || s.marked_at || "")
      };
    });
  }
  /* 答卷脱敏：只保留 id / question_id / alias_hash / choice / created_at；
     原始 display_name（明文昵称）绝不出现在产物中。 */
  function sanitizeAnswer(input){
    var list = Array.isArray(input) ? input : [];
    return list.map(function(a){
      return {
        id: a.id,
        question_id: a.question_id,
        alias_hash: sha256(String(a.display_name || a.alias || "")).slice(0, 12),
        choice: parseInt(a.choice, 10) >= 0 ? parseInt(a.choice, 10) : -1,
        created_at: String(a.created_at || "")
      };
    });
  }
  /* 对象数组 → CSV：字段白名单 + 引号转义 + 长数字过滤。
     fields 指定列顺序，未列出的字段不输出（列级隔离的导出侧保障）。
     rawFields 列出的列跳过长数字过滤——哈希值（alias_hash/seed）本身可能含
     连续数字段，若被误伤会破坏可复现性与重复识别（见 tests/verify.js 断言）。 */
  function toCsv(rows, fields, rawFields){
    var list = Array.isArray(rows) ? rows : [];
    var cols = Array.isArray(fields) && fields.length ? fields : Object.keys(list[0] || {});
    var raw = {};
    (rawFields || []).forEach(function(k){ raw[k] = true; });
    function cell(v, col){
      var s = raw[col] ? String(v == null ? "" : v).slice(0, 500) : stripLongDigits(v);
      if(/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    }
    return [cols.join(",")].concat(list.map(function(r){
      return cols.map(function(c){ return cell(r[c], c); }).join(",");
    })).join("\r\n") + "\r\n";
  }
  function downloadText(filename, text, mime){
    try {
      var blob = new Blob([text], {type: mime || "text/plain;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ toast("导出失败：" + e.message, "warn"); return false; }
  }
  /* 聚合四类数据源（名单/考勤、弹幕、题目、答卷）+ 公平性结果。
     任一云端源失败时保留已采集部分，包内 sources 标记缺失，供脚本判断是否提交。 */
  function collectClassData(){
    var lessonId = state.archive.lessonId || ("ISAD-" + new Date().toISOString().slice(0, 10));
    state.archive.lessonId = lessonId;
    if(!state.archive.sessionId) state.archive.sessionId = sha256(String(Date.now()) + "-" + Math.random()).slice(0, 12);
    var roster = state.roster && Array.isArray(state.roster.学生) ? state.roster.学生 : [];
    var packet = {
      manifest: {
        schema_version: SCHEMA_VERSION,
        lesson_id: lessonId,
        generated_at: new Date().toISOString(),
        source_hash: sha256(JSON.stringify(roster)),
        row_counts: {},
        sanitizer_version: SANITIZER_VERSION,
        sources: {}
      },
      files: {},
      dir: "data/classroom/" + TERM_DIR + "/" + lessonId + "/"
    };
    var questions = [], answers = [], danmaku = [];
    function fail(source, err){
      packet.manifest.sources[source] = "error:" + (err && err.message ? err.message : "unknown");
    }
    var c = cloud();
    /* 无云端（如离线自检）也产出包：只含名单/考勤，缺失源在 manifest.sources 标注，
       保证 collectClassData 永不 reject，导出流程不中断（04 文档 NEW-01 降级要求）。 */
    if(!c) fail("cloud", new Error("cloud unavailable"));
    var chain = Promise.resolve();
    if(c){
      chain = chain.then(function(){
        return c.fetchQuestions(0).then(function(rows){ questions = rows || []; packet.manifest.sources.questions = "ok"; })
          .catch(function(e){ fail("questions", e); });
      });
    }
    return chain.then(function(){
      if(!c) return;
      return Promise.all(questions.map(function(q){
        return c.fetchAnswers(q.id).then(function(rows){ return rows || []; }).catch(function(e){ fail("answers:" + q.id, e); return []; });
      })).then(function(groups){ groups.forEach(function(g){ answers = answers.concat(g); }); });
    }).then(function(){
      if(!c) return;
      return c.fetchDanmaku(0, 100).then(function(rows){ danmaku = rows || []; packet.manifest.sources.danmaku = "ok"; })
        .catch(function(e){ fail("danmaku", e); });
    }).then(function(){
      /* 1.5 节字段白名单口径：全部产物只含假名/哈希，无 display_name、无原始学号姓名 */
      var sRoster = sanitizeRoster(roster);
      var sAnswers = sanitizeAnswer(answers);
      var sDanmaku = danmaku.map(function(d){
        return {id:d.id, alias:aliasOf(d.nickname || ""), content:stripLongDigits(d.content),
                visible:d.visible !== false, created_at:String(d.created_at || "")};
      });
      var qRows = questions.map(function(q){
        return {id:q.id, stem:String(q.stem||"").slice(0,200), options:String(q.options||""),
                answer_index:q.answer_index, difficulty:"", published:q.published !== false};
      });
      var difficulty = analyzeDifficulty(answers, questions);
      qRows.forEach(function(r){
        var d = difficulty.filter(function(x){ return String(x.question_id) === String(r.id); })[0];
        if(d) r.difficulty = Number(d.difficulty.toFixed(4));
      });
      var dup = detectDuplicates(sAnswers);
      var roll = reproducibleRollCall(lessonId, roster);
      packet.files["attendance.csv"] = toCsv(sRoster, ["alias","sidMask","status","note","marked_at"]);
      packet.files["danmaku.csv"] = toCsv(sDanmaku, ["id","alias","content","visible","created_at"]);
      packet.files["questions.csv"] = toCsv(qRows, ["id","stem","options","answer_index","difficulty","published"]);
      packet.files["answers.csv"] = toCsv(sAnswers, ["id","question_id","alias_hash","choice","created_at"], ["alias_hash"]);
      /* rollcall 每行补齐 seed 与 lesson_id，保证第三方拿到任一行都能独立复算；
         seed / sidMask 是哈希，跳过长数字过滤，否则复算会失败。 */
      packet.files["fairness/rollcall.csv"] = toCsv(roll.sequence.map(function(x){
        return {seq:x.seq, alias:x.alias, sidMask:x.sidMask, seed:roll.seed, lesson_id:lessonId};
      }), ["seq","alias","sidMask","seed","lesson_id"], ["seed","sidMask"]);
      packet.files["fairness/duplicates.csv"] = toCsv(
        dup.duplicateRows.concat(dup.flaggedAliases),
        ["question_id","alias_hash","alias","session_hash","reason","evidence_count"],
        ["alias_hash","session_hash"]
      );
      packet.files["fairness/difficulty.csv"] = toCsv(difficulty.map(function(d){
        return {question_id:d.question_id, correct_rate:Number(d.correctRate.toFixed(4)),
                difficulty:Number(d.difficulty.toFixed(4)), sample_size:d.total, hint:d.hint};
      }), ["question_id","correct_rate","difficulty","sample_size","hint"]);
      packet.manifest.row_counts = {
        attendance: sRoster.length, danmaku: sDanmaku.length, questions: qRows.length,
        answers: sAnswers.length, rollcall: roll.sequence.length,
        duplicates: dup.duplicateRows.length + dup.flaggedAliases.length
      };
      packet.rollcall = {seed:roll.seed, sourceHash:roll.sourceHash};
      return packet;
    });
  }
  /* 导出数据包（FR-05 / UC-04）：网页端下载单一 .packet.json 信封，
     内含 dir + files 路径映射；Python 脚本 load_packet() 按 1.5 节目录解包并提交。 */
  function exportPacket(packet){
    var p = packet || null;
    function save(pk){
      var name = "classroom-" + pk.manifest.lesson_id + PACKET_SUFFIX;
      var ok = downloadText(name, JSON.stringify(pk, null, 2), "application/json;charset=utf-8");
      if(ok) toast("已导出数据包 " + name + "（未上传，请交脚本提交）");
      return ok;
    }
    if(p) return save(p);
    return collectClassData().then(save).catch(function(err){ toast(err.message, "warn"); });
  }
  function openLivePanel(){
    var id = liveIdentity();
    if(!id) return openLiveEntry();
    if(id.role === "teacher") openTeacherPanel(id);
    else openStudentPanel(id);
  }
  function openTeacherPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge teacher">教师端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<h4 class="cf-h4">发布随堂题</h4>' +
      '<label class="cf-field"><span>题干</span><textarea id="cfQStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea></label>' +
      '<label class="cf-field"><span>选项（每行一个，A/B/C/D）</span><textarea id="cfQOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea></label>' +
      '<label class="cf-field"><span>正确答案</span><select id="cfQAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="livePublish">发布题目</button>' +
      '<h4 class="cf-h4">弹幕管理</h4><div id="cfLiveDmList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>' +
      '<h4 class="cf-h4">已发布题目</h4><div id="cfLiveQuestionList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>';
    var foot = '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂互动 · 教师端", body, foot);
    refreshTeacherList();
    var mb = state.modal.querySelector(".cf-modal-body");
    mb.addEventListener("click", function(e){
      var t = e.target;
      if(t.matches && t.matches("[data-hide]")){
        cloud().hideDanmaku(t.getAttribute("data-hide")).then(function(){ toast("已隐藏该弹幕"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-withdraw]")){
        cloud().withdrawQuestion(t.getAttribute("data-withdraw")).then(function(){ toast("题目已撤回"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-stats]")) showStats(t.getAttribute("data-stats"));
    });
  }
  /* 答题统计增强（A4 / FR-20）：每题选项人数占比 + 正确率 + 难度系数 + 学情提示。
     无作答时显示空状态而非报错；统计结果缓存供 exportStatsCSV 导出。 */
  function showStats(qid){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    Promise.all([
      cloud().fetchAnswers(qid),
      cloud().fetchQuestions(0)
    ]).then(function(res){
      var rows = res[0] || [];
      var questions = res[1] || [];
      var q = null;
      for(var i = 0; i < questions.length; i++){ if(String(questions[i].id) === String(qid)){ q = questions[i]; break; } }
      var stat = analyzeDifficulty(rows, q ? [q] : [])[0] || {
        question_id: qid, counts:[0,0,0,0], total:0, correct:0,
        correctRate:0, difficulty:0, hint:"暂无作答数据"
      };
      state.archive.lastStats = {qid:qid, stat:stat, rows:rows};
      var total = stat.total;
      var head = '<p class="cf-sub">题目 #' + esc(qid) + " · 共 " + total + " 份作答" +
        (q && q.stem ? " · " + esc(String(q.stem).slice(0, 60)) : "") + "</p>";
      if(!total){
        /* 空状态：不报错，给可操作的提示 */
        openModal("答题统计", head +
          '<div class="cf-empty" role="status">暂无作答数据。学生提交答案后，此处将显示各选项人数、正确率与难度系数。</div>',
          '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>');
        return;
      }
      var body = head +
        '<div class="cf-stats">' + ["A","B","C","D"].map(function(k, i){
          var pct = total ? Math.round(stat.counts[i] * 100 / total) : 0;
          return '<span class="cf-stat">' + k + " <b>" + stat.counts[i] + "</b> 人（" + pct + "%）</span>";
        }).join("") + "</div>" +
        '<div class="cf-stats">' +
          '<span class="cf-stat">正确率 <b>' + Math.round(stat.correctRate * 100) + "%</b></span>" +
          '<span class="cf-stat">难度系数 P <b>' + stat.difficulty.toFixed(2) + "</b></span>" +
        "</div>" +
        '<p class="cf-sub">学情提示：' + esc(stat.hint) + "</p>" +
        '<p class="cf-sub">统计口径：正确率 = 答对人数 / 有效作答数；难度系数 P = 正确率（P 越大越容易）；弃答与非法选项不计入分母。</p>';
      openModal("答题统计", body,
        '<button type="button" class="cf-btn" data-cf-modal="exportStats">导出统计 CSV</button>' +
        '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>');
    }).catch(function(err){ toast(err.message, "warn"); });
  }
  function openStudentPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge">学生端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<label class="cf-field"><span>发送弹幕到教师端</span><input id="cfLiveDmText" type="text" maxlength="200" placeholder="输入弹幕，回车发送"></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveSend">发送弹幕</button>' +
      '<h4 class="cf-h4">当前题目</h4><div id="cfLiveQuestion" class="cf-q-card"><div class="cf-empty">等待教师发布题目…</div></div>' +
      '<p class="cf-sub">弹幕与题目每 2 秒自动同步；无需刷新页面。</p>';
    openModal("课堂互动 · 学生端", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
    var f = byId("cfLiveDmText");
    f.addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); sendLive(); } });
  }
  function sendLive(){
    var f = byId("cfLiveDmText");
    if(!f || !f.value.trim()){ toast("请输入弹幕内容", "warn"); return; }
    var text = f.value.trim();
    cloud().sendDanmaku(text).then(function(){ f.value = ""; shoot(text); f.focus(); }).catch(function(err){ toast(err.message, "warn"); });
  }
  /* 作答幂等（FR-14 / P3 / NFR-10）：同一课堂同一题只提交一次，刷新后仍生效。
     存 sessionStorage 而非仅内存：关页重进不产生重复答卷；detectDuplicates 仍可分析历史归档数据。 */
  var ANSWERED_KEY = "isad_classflow_answered_v1";
  function answeredKey(qid){
    var id = liveIdentity();
    return (id && id.room ? id.room : "ISAD") + ":" + qid;
  }
  function isAnswered(qid){
    var key = answeredKey(qid);
    if(state.live.answered[key] !== undefined) return true;
    try {
      var m = JSON.parse(sessionStorage.getItem(ANSWERED_KEY) || "{}");
      return m[key] !== undefined;
    } catch(e){ return false; }
  }
  function markAnswered(qid, idx){
    var key = answeredKey(qid);
    state.live.answered[key] = idx;
    try {
      var m = JSON.parse(sessionStorage.getItem(ANSWERED_KEY) || "{}");
      m[key] = idx;
      sessionStorage.setItem(ANSWERED_KEY, JSON.stringify(m));
    } catch(e){}
  }
  function showIncomingQuestion(q){
    var box = byId("cfLiveQuestion");
    if(!box) return;
    if(state.live.currentQ === q.id) return;
    state.live.currentQ = q.id;
    var opts = parseOptions(q.options);
    var picked = -1;
    try {
      var m = JSON.parse(sessionStorage.getItem(ANSWERED_KEY) || "{}");
      var v = m[answeredKey(q.id)];
      if(v !== undefined) picked = parseInt(v, 10);
    } catch(e){}
    box.innerHTML = '<div class="cf-q-stem">#' + q.id + " " + esc(q.stem) + "</div>" +
      opts.map(function(o, i){
        return '<button type="button" class="cf-q-opt' + (i === picked ? " picked" : "") + '" data-answer="' + q.id + ":" + i + '"' + (picked >= 0 ? " disabled" : "") + '>' + "ABCD"[i] + ". " + esc(o) + "</button>";
      }).join("") +
      (picked >= 0 ? '<div class="cf-sub cf-q-answered-tip" style="margin-top:6px;">该题已作答：' + "ABCD"[picked] + "</div>" : "");
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(!mb) return;
    mb.onclick = function(e){
      var b = e.target.closest ? e.target.closest("[data-answer]") : null;
      if(!b) return;
      var parts = b.getAttribute("data-answer").split(":");
      var qid = parts[0], idx = parseInt(parts[1], 10);
      if(isAnswered(qid)){ toast("该题已作答，不能重复提交", "warn"); return; }
      cloud().submitAnswer(qid, idx).then(function(){
        markAnswered(qid, idx);
        toast("已提交答案 " + "ABCD"[idx]);
        Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){
          x.classList.remove("picked"); x.disabled = true;
        });
        b.classList.add("picked");
        var tip = box.querySelector(".cf-q-answered-tip");
        if(tip) tip.textContent = "该题已作答：" + "ABCD"[idx];
      }).catch(function(err){ toast(err.message, "warn"); });
    };
  }

  /* ---------------- 弹幕 ---------------- */
  function shoot(text){
    var layer = byId("cfDanmaku");
    if(!layer || layer.hidden || !text) return;
    var item = document.createElement("span");
    item.className = "cf-danmaku-item";
    item.textContent = text;
    item.style.top = (6 + Math.random() * 76) + "%";
    item.style.animationDuration = (10 + Math.random() * 5) + "s";
    layer.appendChild(item);
    item.addEventListener("animationend", function(){ item.remove(); });
  }
  function toggleDanmaku(btn){
    state.danmakuOn = !state.danmakuOn;
    var layer = byId("cfDanmaku");
    if(!layer){
      layer = document.createElement("div");
      layer.id = "cfDanmaku";
      layer.className = "cf-danmaku";
      layer.hidden = true;
      layer.setAttribute("aria-hidden", "true");
      document.body.appendChild(layer);
    }
    layer.hidden = !state.danmakuOn;
    if(btn){
      btn.classList.toggle("on", state.danmakuOn);
      btn.setAttribute("aria-pressed", String(state.danmakuOn));
    }
    if(state.danmakuOn){
      shoot("ClassFlow 弹幕已开启");
      state.danmakuTimer = setInterval(function(){
        shoot(SEEDS[Math.floor(Math.random() * SEEDS.length)]);
      }, 2800);
      openDanmakuInput();
    }else{
      clearInterval(state.danmakuTimer);
      state.danmakuTimer = null;
      layer.innerHTML = "";
      toast("弹幕已关闭");
    }
  }
  function openDanmakuInput(){
    var body =
      '<p class="cf-sub">弹幕仅在本机显示，不上传、不共享。输入内容后点击发送。</p>' +
      '<label class="cf-field"><span>弹幕内容</span><input id="cfDanmakuText" type="text" maxlength="60" placeholder="例如：这道题我选 B，对吗？"></label>';
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="send">发送弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="stop">关闭弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭面板</button>';
    openModal("课堂弹幕", body, foot);
    var f = byId("cfDanmakuText");
    f.addEventListener("keydown", function(e){
      if(e.key === "Enter"){
        e.preventDefault();
        if(f.value.trim()){ shoot(f.value.trim()); f.value = ""; f.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
    });
  }

  /* ---------------- 练习入口 ---------------- */
  function openPractice(){
    var titles = [
      "信息系统与智能体概述", "规划与可行性", "需求分析", "总体设计与架构",
      "知识库与提示词", "记忆与多模态", "工作流与多智能体", "低代码与 AI 编程", "实施测试与项目管理"
    ];
    var cards = titles.map(function(t, i){
      var n = i + 1 < 10 ? "0" + (i + 1) : String(i + 1);
      return '<a class="cf-practice-card" href="' + baseHref() + 'ch' + n + '.html"><b>第 ' + n + " 章</b>" + esc(t) + "</a>";
    }).join("");
    var body =
      '<p class="cf-sub">九章练习与实验入口均来自教材现有页面，点击即可打开。</p>' +
      '<div class="cf-practice-grid">' + cards +
        '<a class="cf-practice-card" href="' + baseHref() + 'lab-redesign.html"><b>实验体系</b>抗 AI 代做四机制</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + 'project-packs.html"><b>场景项目包</b>三套贯穿式项目</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + '课程实验环境.html"><b>实验环境</b>平台与工具说明</a>' +
      "</div>";
    openModal("练习入口", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
  }

  /* ---------------- 启动 ---------------- */
  document.addEventListener("DOMContentLoaded", function(){
    var local = loadLocal();
    if(local) state.roster = local;
    else loadFromRepo(true).catch(function(){});
    initDock();
    if(cloud() && cloud().getIdentity()){
      cloud().ready().then(startLiveSync).catch(function(){});
    }
  });

  /* 供自动化检查使用（含 A4/A5 纯函数，便于脱离 DOM 做复现与脱敏测试） */
  window.ClassFlow = {
    parseText: parseRosterText,
    guessMapping: guessMapping,
    rosterJson: rosterJson,
    getRoster: function(){ return state.roster; },
    setRoster: function(r){ state.roster = r; },
    sha256: sha256,
    sidMask: sidMask,
    aliasOf: aliasOf,
    sanitizeRoster: sanitizeRoster,
    sanitizeAnswer: sanitizeAnswer,
    toCsv: toCsv,
    analyzeDifficulty: analyzeDifficulty,
    reproducibleRollCall: reproducibleRollCall,
    detectDuplicates: detectDuplicates,
    collectClassData: collectClassData,
    /* 供本地取证页一键打开真实统计弹窗（host.html 两个截图按钮调用） */
    showStats: showStats,
    setLessonId: function(v){ state.archive.lessonId = v; }
  };
})();
