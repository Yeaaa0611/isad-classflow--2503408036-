/* 生成样例数据包到 sample-data/：复用 verify.js 的 DOM 桩载入 classflow.js，
   注入一批模拟课堂数据（名单/弹幕/题目/答卷），调用 collectClassData + 落盘。
   用法：node tests/make_sample_packet.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const code = fs.readFileSync(path.join(ROOT, "classflow.js"), "utf8");
const noop = function () {};
const doc = {
  addEventListener: noop, getElementById: function () { return null; },
  querySelector: function () { return null; }, querySelectorAll: function () { return []; },
  createElement: function () { return { style: {}, setAttribute: noop, appendChild: noop, addEventListener: noop }; },
  body: { appendChild: noop, removeChild: noop }
};
const sandbox = {
  document: doc, location: { pathname: "/index.html" },
  localStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
  sessionStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
  setTimeout: noop, clearTimeout: noop, console: console,
  Blob: function () {}, URL: { createObjectURL: function () { return ""; }, revokeObjectURL: noop },
  Math: Math, Date: Date, JSON: JSON, Promise: Promise, parseInt: parseInt, isNaN: isNaN,
  Array: Array, Object: Object, String: String, Number: Number, RegExp: RegExp, Error: Error
};
sandbox.window = sandbox;
/* 模拟云端：注入 ClassFlowCloud，提供 4 个只读接口（互动数据） */
sandbox.ClassFlowCloud = {
  config: { defaultRoom: "ISAD" },
  fetchQuestions: function () {
    return Promise.resolve([
      { id: 7, room: "ISAD", stem: "需求分析阶段的核心产出是什么？", options: '["需求规格说明书","项目计划","测试报告","用户手册"]', answer_index: 0, published: true },
      { id: 8, room: "ISAD", stem: "ER 图中的菱形表示？", options: '["实体","联系","属性","主键"]', answer_index: 1, published: true }
    ]);
  },
  fetchAnswers: function (qid) {
    if (String(qid) === "7") return Promise.resolve([
      { id: 1, question_id: 7, display_name: "张三", choice: 0, created_at: "2026-12-15T10:01:00Z" },
      { id: 2, question_id: 7, display_name: "李四", choice: 0, created_at: "2026-12-15T10:02:00Z" },
      { id: 3, question_id: 7, display_name: "王五", choice: 1, created_at: "2026-12-15T10:03:00Z" },
      { id: 4, question_id: 7, display_name: "赵六", choice: 0, created_at: "2026-12-15T10:04:00Z" }
    ]);
    return Promise.resolve([
      { id: 5, question_id: 8, display_name: "张三", choice: 1, created_at: "2026-12-15T10:05:00Z" },
      { id: 6, question_id: 8, display_name: "李四", choice: 2, created_at: "2026-12-15T10:06:00Z" }
    ]);
  },
  fetchDanmaku: function () {
    return Promise.resolve([
      { id: 1, room: "ISAD", content: "这题选 A 吧", nickname: "张三", visible: true, created_at: "2026-12-15T10:00:30Z" },
      { id: 2, room: "ISAD", content: "老师能再讲一下 ER 图吗", nickname: "李四", visible: true, created_at: "2026-12-15T10:02:30Z" }
    ]);
  }
};
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: "classflow.js" });
const CF = sandbox.ClassFlow;

const roster = [
  { "序号": 1, "学号": "20260001", "姓名": "张三", "专业": "信管", "状态": "正常", "备注": "班长" },
  { "序号": 2, "学号": "20260002", "姓名": "李四", "专业": "信管", "状态": "正常", "备注": "" },
  { "序号": 3, "学号": "20260003", "姓名": "王五", "专业": "计科", "状态": "请假", "备注": "病假" },
  { "序号": 4, "学号": "20260004", "姓名": "赵六", "专业": "信管", "状态": "正常", "备注": "" }
];
CF.setRoster({ 课程: "信息系统分析与设计", 更新时间: "2026-12-15", 学生: roster });
CF.setLessonId("ISAD-2026w15-01");

CF.collectClassData().then(function (packet) {
  const outDir = path.join(ROOT, "sample-data");
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, "classroom-ISAD-2026w15-01.packet.json");
  fs.writeFileSync(out, JSON.stringify(packet, null, 2), "utf8");
  console.log("[OK] 样例数据包已生成:", out);
  console.log("     目录:", packet.dir);
  console.log("     行数:", JSON.stringify(packet.manifest.row_counts));
  console.log("     文件:", Object.keys(packet.files).join(", "));
  console.log("     种子:", packet.rollcall.seed);
}).catch(function (err) {
  console.error("[FAIL]", err && err.stack || err);
  process.exit(1);
});
