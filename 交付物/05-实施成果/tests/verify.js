/* 课堂数据仓 · 离线验证台（A5/A4 实测，对应 04 文档 NFR-05/09/10/11）
   用法：node tests/verify.js
   说明：用 vm 载入 classflow.js 并注入最小 DOM 桩，只调用 window.ClassFlow 上的纯函数；
        不触发 DOMContentLoaded，不访问网络。SHA-256 与 Node 原生 crypto 交叉校验。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const SRC = path.resolve(__dirname, "..", "classflow.js");
const code = fs.readFileSync(SRC, "utf8");

/* ---- 最小 DOM 桩：仅满足 IIFE 顶层不求值出错 ---- */
function noop() {}
const documentStub = {
  addEventListener: noop,
  getElementById: function () { return null; },
  querySelector: function () { return null; },
  querySelectorAll: function () { return []; },
  createElement: function () { return { style: {}, setAttribute: noop, appendChild: noop, addEventListener: noop }; },
  body: { appendChild: noop, removeChild: noop }
};
const sandbox = {
  window: {},
  document: documentStub,
  location: { pathname: "/index.html" },
  localStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
  sessionStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
  setTimeout: noop,
  clearTimeout: noop,
  console: console,
  Blob: function () {},
  URL: { createObjectURL: function () { return "blob:stub"; }, revokeObjectURL: noop },
  Math: Math, Date: Date, JSON: JSON, Promise: Promise, parseInt: parseInt, isNaN: isNaN,
  Array: Array, Object: Object, String: String, Number: Number, RegExp: RegExp, Error: Error
};
sandbox.window = sandbox; // 让 window.X 与全局 X 指向同一对象
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: "classflow.js" });
const CF = sandbox.ClassFlow;
if (!CF) { console.error("[FAIL] window.ClassFlow 未导出"); process.exit(1); }

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.error(`  [FAIL] ${name}${detail ? " → " + detail : ""}`); }
}

console.log("\n=== 1. SHA-256 与 Node 原生 crypto 交叉校验 ===");
const vectors = ["", "20260001", "张三", "classflow", "ISAD-2026-w15|abc"];
vectors.forEach(function (s) {
  const mine = CF.sha256(s);
  const std = crypto.createHash("sha256").update(s, "utf8").digest("hex");
  check(`sha256(${JSON.stringify(s).slice(0, 16)})`, mine === std, `mine=${mine} std=${std}`);
});

console.log("\n=== 2. 脱敏前后对照（NFR-05：display_name / 明文学号姓名不得出现）===");
const rawRoster = [
  { "序号": 1, "学号": "20260001", "姓名": "张三", "专业": "信管", "状态": "正常", "备注": "班长" },
  { "序号": 2, "学号": "20260002", "姓名": "李四", "专业": "信管", "状态": "请假", "备注": "手机13812345678" },
  { "序号": 3, "学号": "20260003", "姓名": "王五", "专业": "计科", "状态": "缺勤", "备注": "" }
];
const sRoster = CF.sanitizeRoster(rawRoster);
console.log("  原始第一条:", JSON.stringify(rawRoster[0]));
console.log("  脱敏第一条:", JSON.stringify(sRoster[0]));
check("脱敏后无明文学号", sRoster.every(function (r) { return !/2026000\d/.test(JSON.stringify(r)); }));
check("脱敏后无明文姓名", sRoster.every(function (r) { return !/张三|李四|王五/.test(JSON.stringify(r)); }));
check("备注长数字被过滤", !/13812345678/.test(JSON.stringify(sRoster)));
check("状态白名单保留", sRoster[1].status === "请假", JSON.stringify(sRoster[1]));
check("假名稳定可复现", CF.aliasOf("张三") === CF.aliasOf("张三"));
check("学号掩码为4位十六进制", /^[0-9A-F]{4}$/.test(CF.sidMask("20260001")), CF.sidMask("20260001"));

const rawAnswers = [
  { id: 1, question_id: 7, display_name: "张三", choice: 0, created_at: "2026-12-15T10:00:00Z" },
  { id: 2, question_id: 7, display_name: "李四", choice: 1, created_at: "2026-12-15T10:01:00Z" }
];
const sAnswers = CF.sanitizeAnswer(rawAnswers);
console.log("  答卷脱敏:", JSON.stringify(sAnswers[0]));
check("答卷无 display_name 字段", sAnswers.every(function (r) { return !("display_name" in r); }));
check("答卷无明文昵称", !/张三|李四/.test(JSON.stringify(sAnswers)));
check("答卷含 alias_hash", sAnswers.every(function (r) { return /^[0-9a-f]{12}$/.test(r.alias_hash); }));

console.log("\n=== 3. 可复现随机点名（NFR-09：同种子两次差异 = 0）===");
const a = CF.reproducibleRollCall("ISAD-2026w15-01", rawRoster);
const b = CF.reproducibleRollCall("ISAD-2026w15-01", rawRoster);
check("同输入两次结果完全一致", JSON.stringify(a) === JSON.stringify(b));
const seq1 = a.sequence.map(function (x) { return x.sidMask; }).join(",");
const seq2 = b.sequence.map(function (x) { return x.sidMask; }).join(",");
console.log("  种子:", a.seed.slice(0, 48) + "…");
console.log("  序列1:", seq1);
console.log("  序列2:", seq2);
check("点名序列差异数 = 0", seq1 === seq2);
const c = CF.reproducibleRollCall("ISAD-2026w15-02", rawRoster);
check("不同课时种子不同", c.seed !== a.seed);
check("点名结果只含假名/掩码", !/张三|李四|王五|2026000\d/.test(JSON.stringify(a.sequence)));

console.log("\n=== 4. 重复作答 / 代答识别（NFR-10：10/10）===");
const dupAnswers = [
  { question_id: 7, alias_hash: "aaaa11112222", session_hash: "S1" },
  { question_id: 7, alias_hash: "aaaa11112222", session_hash: "S1" },   // 同假名同题重复
  { question_id: 7, alias_hash: "bbbb33334444", session_hash: "S2" },
  { question_id: 8, alias_hash: "bbbb33334444", session_hash: "S2" },
  { question_id: 8, alias_hash: "cccc55556666", session_hash: "S2" },   // 同会话多假名
  { question_id: 8, alias_hash: "dddd77778888", session_hash: "S3" }
];
const dup = CF.detectDuplicates(dupAnswers);
console.log("  重复作答标记:", JSON.stringify(dup.duplicateRows));
console.log("  代答标记:", JSON.stringify(dup.flaggedAliases));
check("识别同假名同题重复 1 条", dup.duplicateRows.length === 1, JSON.stringify(dup.duplicateRows));
check("重复证据计数 = 2", dup.duplicateRows[0] && dup.duplicateRows[0].evidence_count === 2);
check("识别同会话多假名（S2 两个别名）", dup.flaggedAliases.length === 2, JSON.stringify(dup.flaggedAliases));
check("正常答卷未被误标", dup.duplicateRows.length + dup.flaggedAliases.length === 3);

console.log("\n=== 5. 正确率与难度分析（NFR-11：与手工复算误差 = 0）===");
const questions = [{ id: 7, stem: "需求阶段核心产出？", answer_index: 0 }];
const ans7 = [
  { question_id: 7, choice: 0 }, { question_id: 7, choice: 0 },
  { question_id: 7, choice: 1 }, { question_id: 7, choice: 2 }
];
const stats = CF.analyzeDifficulty(ans7, questions);
console.log("  统计:", JSON.stringify(stats[0]));
check("总作答数 = 4", stats[0].total === 4);
check("答对数 = 2", stats[0].correct === 2);
check("正确率 = 0.5（误差0）", stats[0].correctRate === 0.5, String(stats[0].correctRate));
check("难度系数 P = 正确率", stats[0].difficulty === stats[0].correctRate);
check("学情提示非空", !!stats[0].hint);
const empty = CF.analyzeDifficulty([], questions);
check("无作答时不报错且提示空状态", empty[0].total === 0 && /暂无/.test(empty[0].hint), JSON.stringify(empty[0]));

console.log("\n=== 5b. 哈希列不被长数字过滤误伤（回归 bug）===");
const hashCsv = CF.toCsv(
  [{ alias_hash: "808b4f123456", seed: "7ffa5368f5119ac5e", note: "手机13812345678" }],
  ["alias_hash", "seed", "note"], ["alias_hash", "seed"]
);
console.log("  CSV:", JSON.stringify(hashCsv));
check("alias_hash 12 位完整保留", hashCsv.indexOf("808b4f123456") > -1, hashCsv);
check("seed 哈希完整保留", hashCsv.indexOf("7ffa5368f5119ac5e") > -1, hashCsv);
check("普通字段长数字仍被过滤", /\[数字已过滤\]/.test(hashCsv) && !/13812345678/.test(hashCsv), hashCsv);

console.log("\n=== 6. CSV 白名单与转义 ===");
const csv = CF.toCsv([{ a: "x,y", b: '他说"你好"', c: "13800138000" }], ["a", "b"]);
console.log("  CSV:", JSON.stringify(csv));
check("只输出白名单列", csv.indexOf("c") === -1);
check("逗号字段被引号包裹", csv.indexOf('"x,y"') > -1);
check("引号被转义", csv.indexOf('""你好""') > -1);

console.log("\n=== 7. collectClassData 端到端（无云端环境，走降级分支）===");
CF.setRoster({ 课程: "信息系统分析与设计", 更新时间: "2026-12-15", 学生: rawRoster });
CF.setLessonId("ISAD-2026w15-01");
CF.collectClassData().then(function (packet) {
  console.log("  目录:", packet.dir);
  console.log("  manifest:", JSON.stringify(packet.manifest.row_counts));
  check("目录符合 1.5 节规范", packet.dir === "data/classroom/2026-w15/ISAD-2026w15-01/", packet.dir);
  /* 网页端产出 7 个数据文件；第 8 个 manifest.json 由脚本 SCR-01 从 manifest 生成后入仓 */
  check("产出 7 个数据文件（+脚本补 manifest.json=8）", Object.keys(packet.files).length === 7, Object.keys(packet.files).join(","));
  check("答案表无 display_name", !/display_name/.test(packet.files["answers.csv"]));
  check("降级包 answers.csv 保留表头", /^id,question_id,alias_hash/.test(packet.files["answers.csv"]));
  check("产物无明文学号", !/2026000\d/.test(JSON.stringify(packet.files)));
  check("产物无明文姓名", !/张三|李四|王五/.test(JSON.stringify(packet.files)));
  check("点云源失败被记录但不崩", !!packet.manifest.sources && typeof packet.manifest.sources === "object");
  console.log(`\n===== 合计：${pass} PASS / ${fail} FAIL =====\n`);
  process.exit(fail ? 1 : 0);
}).catch(function (err) {
  console.error("[FAIL] collectClassData 异常:", err && err.message);
  process.exit(1);
});
