/* v1.0 五类功能回归检查（任务 B：不破坏名单导入/考勤/上传/弹幕/练习）
   用法：node tests/regression.js
   说明：vm 载入改造后的 classflow.js，注入 DOM 桩。
        纯逻辑（名单解析、列映射、JSON 导出）实测；
        DOM 密集型功能（上传/弹幕/练习/考勤渲染）做函数存在性与事件绑定静态核对。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = path.resolve(__dirname, "..", "classflow.js");
const code = fs.readFileSync(SRC, "utf8");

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
  window: {}, document: documentStub,
  location: { pathname: "/index.html" },
  localStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
  sessionStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
  setTimeout: noop, clearTimeout: noop, console: console,
  Blob: function () {}, URL: { createObjectURL: function () { return "blob:stub"; }, revokeObjectURL: noop },
  Math: Math, Date: Date, JSON: JSON, Promise: Promise, parseInt: parseInt, isNaN: isNaN,
  Array: Array, Object: Object, String: String, Number: Number, RegExp: RegExp, Error: Error
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: "classflow.js" });
const CF = sandbox.ClassFlow;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.error(`  [FAIL] ${name}${detail ? " → " + detail : ""}`); }
}

console.log("\n=== 回归 1：名单导入（解析 + 列映射）===");
const csv = "学号,姓名,专业,状态\n20260001,张三,信管,正常\n20260002,李四,计科,请假";
const parsed = CF.parseText(csv);
check("CSV 表头识别", parsed.hasHeader && parsed.header.length === 4, JSON.stringify(parsed.header));
check("CSV 数据行数 = 2", parsed.rows.length === 2, "rows=" + parsed.rows.length);
const g = CF.guessMapping(parsed);
check("列映射：学号→0", g["学号"] === 0, JSON.stringify(g));
check("列映射：姓名→1", g["姓名"] === 1, JSON.stringify(g));
check("列映射：专业→2", g["专业"] === 2, JSON.stringify(g));
const tsv = "20260003\t王五\t软工\t正常";
const parsed2 = CF.parseText(tsv);
check("无表头 TSV 识别", parsed2.rows.length === 1 && !parsed2.hasHeader, JSON.stringify(parsed2));
const g2 = CF.guessMapping(parsed2);
check("无表头默认映射（序号/学号/姓名/专业）", g2["序号"] === 0 && g2["学号"] === 1 && g2["姓名"] === 2 && g2["专业"] === 3, JSON.stringify(g2));

console.log("\n=== 回归 2：名单 JSON 导出（上传源数据）===");
CF.setRoster({ 课程: "ISAD", 更新时间: "2026-12-16", 学生: [
  { 序号: 1, 学号: "20260001", 姓名: "张三", 专业: "信管", 状态: "正常", 备注: "" },
  { 序号: 2, 学号: "20260002", 姓名: "李四", 专业: "计科", 状态: "请假", 备注: "病假" }
] });
const j = JSON.parse(CF.rosterJson());
check("导出课程名保留", j["课程"] === "ISAD", j["课程"]);
check("导出学生数 = 2", j["学生"].length === 2, "n=" + j["学生"].length);
check("导出字段完整（含状态/备注）", "状态" in j["学生"][0] && "备注" in j["学生"][1], JSON.stringify(j["学生"][0]));
check("原始名单保留明文学号姓名（导出功能未破坏）", j["学生"][0]["学号"] === "20260001" && j["学生"][0]["姓名"] === "张三");

console.log("\n=== 回归 3：考勤状态枚举（六态保持）===");
const statusLine = code.split("\n")[17];
["正常", "请假", "缺勤", "迟到", "早退", "其他"].forEach(function (s) {
  check("状态码保留：" + s, statusLine.indexOf('"' + s + '"') >= 0, statusLine);
});

console.log("\n=== 回归 4：五类功能函数定义仍存在 ===");
[
  ["名单导入", "function confirmImport("],
  ["考勤渲染", "cf-status cf-s-"],
  ["上传", "function performUpload("],
  ["弹幕", "function startLiveSync("],
  ["练习", "function openPractice("]
].forEach(function (pair) {
  check(pair[0] + " 函数/逻辑未删除", code.indexOf(pair[1]) >= 0);
});

console.log("\n=== 回归 5：悬浮条五类按钮绑定未丢失 ===");
[
  ["名单按钮", 'data-cf="roster"'],
  ["互动按钮", 'data-cf="live"'],
  ["弹幕按钮", 'data-cf="danmaku"'],
  ["练习按钮", 'data-cf="practice"'],
  ["上传按钮", 'data-cf="export"']
].forEach(function (pair) {
  check(pair[0] + " 存在", code.indexOf(pair[1]) >= 0);
});
[
  ["名单分支", 'action === "roster"'],
  ["上传分支", 'action === "export"'],
  ["弹幕分支", 'action === "danmaku"'],
  ["练习分支", 'action === "practice"']
].forEach(function (pair) {
  check(pair[0] + " 事件绑定存在", code.indexOf(pair[1]) >= 0);
});

console.log("\n=== 回归 6：新增功能未挤掉原导出接口 ===");
["parseText", "guessMapping", "rosterJson", "getRoster", "setRoster"].forEach(function (k) {
  check("window.ClassFlow." + k + " 保留", typeof CF[k] === "function");
});

console.log(`\n=== 回归结果：${pass} PASS / ${fail} FAIL ===`);
process.exit(fail ? 1 : 0);
