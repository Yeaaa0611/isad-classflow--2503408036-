# CHANGELOG · ClassFlow 课堂数据仓

> 项目：ClassFlow 课堂互动系统优化（课堂数据仓，方向 1 + 方向 2）
> 本文件记录 Week 15 系统实施的改动与验证，同时作为任务 C 要求的变更日志。
> 版本：v1.1（Week 15 实施） | 日期：2026-12-16

---

## [v1.1] - 2026-12-16 · Week 15 系统实施

### 改动文件

| 文件 | 位置 | 改动原因 |
|---|---|---|
| `classflow.js` | 作业根目录 + `05-实施成果/` | A4 答题统计增强与公平性机制；A5 数据仓采集/脱敏/导出 |
| `classflow-cloud.js` | 作业根目录 + `05-实施成果/` | A3 移除明文教师口令；补 `answer_index` 字段供正确率计算 |
| `scripts/archive_to_github.py` | `05-实施成果/scripts/` | A5 新增独立自动化提交脚本（SHA 预检 / 409 重试 / pending 队列） |
| `tests/verify.js` | `05-实施成果/tests/` | A4+A5 离线验证台（41 项断言） |
| `tests/make_sample_packet.js` | `05-实施成果/tests/` | 生成样例数据包，供脚本实测 |
| `docs/关键实现说明.md` | `05-实施成果/docs/` | 每项改动的模块、输入输出与验证方法 |
| `sample-data/*.packet.json` | `05-实施成果/sample-data/` | 实测产出的规范数据包 |
| `pending/pending.json` | `05-实施成果/pending/` | 失败入队证据（409/断网模拟） |

### 详细变更

**A5 · 课堂数据仓核心实现**
- 新增纯 JS `sha256/input` 及 `sidMask` / `aliasOf`：学号→哈希后 4 位掩码，姓名→课堂假名。
- 新增 `sanitizeRoster()` / `sanitizeAnswer()`：字段白名单，未知字段丢弃，`display_name` 不进产物。
- 新增 `toCsv(rows, fields, rawFields)`：CSV 转义 + ≥6 位长数字过滤；`rawFields` 保护哈希列不被误伤。
- 新增 `collectClassData()`：聚合名单/考勤、弹幕、题目、答卷与公平性结果，产出规范 packet；源失败不中断、写 `manifest.sources`。
- 新增 `exportPacket()`：网页端下载 `.packet.json` 信封，**不调用 GitHub API**。
- 悬浮条新增「归档」按钮（`data-cf="archive"`）。
- 新增 `scripts/archive_to_github.py`：`load_packet`（五重校验）/ `get_sha` / `put_with_retry` / `save_pending` / `flush_pending` / `main`，零第三方依赖，令牌只从环境变量读取。

**A4 · 答题统计增强 + 公平性机制**
- 改造 `showStats(qid)`：并行取答卷与题目，输出选项人数占比 + 正确率 + 难度系数 P + 学情提示；无作答显示空状态；新增「导出统计 CSV」按钮。
- 新增 `reproducibleRollCall(lessonId, roster, seed?)`：种子 = `lessonId + sha256(排序学号)`，xorshift32 + Fisher-Yates，同种子两次结果差异 = 0。
- 新增 `detectDuplicates(answers, aliases)`：同假名同题重复 + 同会话多假名代答识别。
- 新增 `analyzeDifficulty(answers, questions)` / `exportStatsCSV()`：按题正确率、难度系数、学情提示，导出 `difficulty.csv`。
- `classflow-cloud.js`：删除 `teacherCode: "isad-teacher-2026"`，`checkTeacherCode` 改为会话级校验骨架（服务端钩子优先）；`fetchQuestions` 增选 `answer_index`；`enterLive` 改 Promise 校验。

### 验证命令与预期输出

```bash
cd "E:\大二上\信息系统分析与设计\期末\05-实施成果"

# 1. JS 语法检查
node --check classflow.js        # 预期：无输出，退出码 0
node --check classflow-cloud.js  # 预期：无输出，退出码 0

# 2. Python 语法检查
python -m py_compile scripts/archive_to_github.py   # 预期：无输出，退出码 0

# 3. 纯函数离线验证台
node tests/verify.js             # 预期：41 PASS / 0 FAIL，退出码 0

# 3b. v1.0 五类功能回归检查（任务 B：不破坏原功能）
node tests/regression.js         # 预期：36 PASS / 0 FAIL，退出码 0

# 4. 生成样例数据包
node tests/make_sample_packet.js # 预期：8 个文件，行数 {attendance:4, danmaku:2, questions:2, answers:6, rollcall:4, duplicates:0}

# 5. 脚本离线演练（模拟 409 / 断网，无令牌）
python scripts/archive_to_github.py --packet-dir ./sample-data --dry-run
# 预期：[PACKET] … 8 个文件 / [PENDING] … 已入队 / [DRY-RUN] commit message；退出码 0

# 6. 校验拒绝测试（坏包含 display_name）
# 临时目录 tests/bad-data 已在清理时删除，重跑前先重建：
python -c "import json,glob,os; f=glob.glob('sample-data/*.packet.json')[0]; d=json.load(open(f,encoding='utf-8')); d['files']['answers.csv']=d['files']['answers.csv'].replace('alias_hash','display_name',1); os.makedirs('tests/bad-data',exist_ok=True); json.dump(d,open('tests/bad-data/bad.packet.json','w',encoding='utf-8'),ensure_ascii=False)"
python scripts/archive_to_github.py --packet-dir ./tests/bad-data --dry-run
# 预期：[VALIDATION ERROR] 含禁止字段 display_name；退出码 3
# 当时的实测输出保存在 tests/script-validation-output.txt（临时目录已清理）

# 7. 真实提交（需令牌，联网）
GH_TOKEN=<你的 fine-grained token> python scripts/archive_to_github.py --packet-dir ./sample-data
# 预期：[OK] <path> → commit URL；[DONE] 成功包 1/1

# 8. 冲刷待提交队列
GH_TOKEN=<token> python scripts/archive_to_github.py --flush
```

实际运行输出已保存在 `05-实施成果/tests/*.txt`。

### Git 版本记录（任务 C · 提交证据）

- 仓库初始化：`git init`（作业根目录原本非 Git 仓库）。
- 本地身份：`user.name=ClassFlow ISAD`，`user.email=classflow-isad@example.com`（仅仓库级配置）。
- `.gitignore`：排除 `__pycache__/`、`*.py[cod]`、`.env`、`*.token`、`token.txt`、`secrets.json` 等凭据与环境文件，令牌零入库。
- 首次语义化提交：`f073a20 feat(classflow): 实现课堂数据仓采集脱敏导出与公平性统计`
  - 一次提交纳入 21 个文件（4 份设计文档、两份改造源文件、脚本、说明、验证输出与样例包），6137 行新增。
  - 提交前全局扫描：源码无明文口令、无硬编码令牌；暂存区无凭据文件。
- 最新提交：`8761716 docs(evidence): 校准截图指引命名与 Windows 命令，与实际交付文件对齐`
- 复现命令：`git log --oneline` → 共 11 条语义化提交（完整清单如下）。
- 完整提交清单（`git log --oneline`，由新到旧）：

  | 哈希 | 提交信息 | 类别 |
  |---|---|---|
  | `8761716` | docs(evidence): 校准截图指引命名与 Windows 命令 | 文档 |
  | `0b9c995` | style(ui): 悬浮条按钮改为纯文字，去除重复单字图标 | 样式 |
  | `4a1537d` | fix(evidence): 修复 375px 窄屏悬浮条竖排换行 | 修复 |
  | `b7a783b` | sync: 根目录 classflow.js 同步取证导出 | 同步 |
  | `0a7d857` | refactor(evidence): 统计弹窗改一键取证，悬浮条挪至右下角 | 重构 |
  | `17ab906` | docs: 同步根目录截图指引 | 文档 |
  | `dc817e7` | test(evidence): 增加宿主页面与模拟云端 | 测试 |
  | `6276ccc` | docs(changelog): 补充回归命令与 Git 证据链 | 文档 |
  | `5cd2496` | test(evidence): 五类功能回归脚本与截图指引 | 测试 |
  | `681d61d` | docs(changelog): 补充 Git 证据与入仓规范 | 文档 |
  | `f073a20` | feat(classflow): 数据仓采集脱敏导出与公平性统计 | 功能 |

### 过程化课堂数据入仓规范（任务 C 必答）

**路径**：`data/classroom/<学期>/<课时ID>/`，本期实例 `data/classroom/2026-w15/ISAD-2026w15-01/`。
**格式**：JSON 信封 `.packet.json`（网页端导出）→ 脚本解包为 JSON + CSV 文本入仓；CSV 采用 CRLF 换行、UTF-8 编码、引号转义。
**字段口径**：

| 文件 | 字段 |
|---|---|
| `manifest.json` | `schema_version, lesson_id, generated_at, source_hash, row_counts, sanitizer_version, sources` |
| `attendance.csv` | `alias, sidMask, status, note, marked_at` |
| `danmaku.csv` | `id, alias, content, visible, created_at` |
| `questions.csv` | `id, stem, options, answer_index, difficulty, published` |
| `answers.csv` | `id, question_id, alias_hash, choice, created_at`（无 `display_name`） |
| `fairness/rollcall.csv` | `seq, alias, sidMask, seed, lesson_id` |
| `fairness/duplicates.csv` | `question_id, alias_hash, alias, session_hash, reason, evidence_count` |
| `fairness/difficulty.csv` | `question_id, correct_rate, difficulty, sample_size, hint` |

**提交频率**：每课时结束触发一次归档；同一课时重复提交走 SHA 条件更新（覆盖同一路径，不新建无关目录）；409 冲突重取 SHA 重试 1 次，仍失败写 `pending/` 待提交队列，下次运行优先 flush。
**commit message**：`archive(<lesson_id>): attendance+danmaku+questions+answers+fairness <日期> [n=<行数>] [schema=<版本>]`，不含个人信息。
**隐私边界**：学号→`sha256(学号)[-4:]`，姓名→课堂假名，`display_name` 禁止入仓；脚本侧二次校验拦截含明文标识的包（实测退出码 3）。

### 实测中修复的问题

1. 无云端环境下 `collectClassData()` 直接 reject → 改为降级产出包、缺失源写入 `manifest.sources`。
2. `toCsv` 的≥6 位数字过滤误伤 `alias_hash` / `seed` 哈希 → 增加 `rawFields` 参数并加回归断言。
3. `load_packet` 返回路径键导致 `run()` 找不到 `manifest.json` → 改为按后缀匹配。
4. `save_pending` 对 bytes 直接 `json.dumps` 报错 → 入队时统一解码为字符串。

### 未做项（边界）

- 未接入真实后端鉴权（W1）：课堂码走服务端钩子骨架，演示环境一次性兑付；生产须注入 `window.ClassFlowAuth.verifyTeacherCode`。
- 未做 AI 辅助点评/题目（W5）。
- 未引入 WebSocket、自建后端、PPT/小程序端（W2）。
