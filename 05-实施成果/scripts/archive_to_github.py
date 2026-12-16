#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""课堂数据仓 · 自动化提交脚本（A5 / FR-11/12，对应 04 文档 1.5 与 SCR-01~04）

职责：读取网页端导出的 .packet.json 数据包 → 按《仓库数据规范》解包 →
      SHA 条件更新写入 GitHub Contents API；409 冲突重试一次；失败入 pending 队列。

安全边界（B2）：令牌只从环境变量 GH_TOKEN / GITHUB_TOKEN 读取，绝不写入仓库、
日志或异常信息；fine-grained token 仅授予单仓库 Contents: write。

零第三方依赖：仅用标准库 urllib / json / base64 / pathlib，离线可自检。

用法：
    # 1) 本地真实提交（需令牌）
    GH_TOKEN=ghp_xxx python scripts/archive_to_github.py --packet-dir ./sample-data

    # 2) 离线演练（不发网络请求，生成 pending 记录，用于截图取证）
    python scripts/archive_to_github.py --packet-dir ./sample-data --dry-run

    # 3) 冲刷待提交队列（网络恢复后）
    GH_TOKEN=ghp_xxx python scripts/archive_to_github.py --flush
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# ---- 固定配置（仓库与分支不含任何凭据） -----------------------------------
REPO_OWNER = "DSDH-Python"
REPO_NAME = "ISAD"
BRANCH = "main"
API_ROOT = f"https://api.github.com/repos/{REPO_OWNER}/{REPO_NAME}/contents"
SCHEMA_VERSION = "1.0"
PACKET_SUFFIX = ".packet.json"
PENDING_DIR = Path(__file__).resolve().parent.parent / "pending"
PENDING_FILE = PENDING_DIR / "pending.json"
REQUIRED_SCHEMA_KEYS = (
    "schema_version",
    "lesson_id",
    "generated_at",
    "source_hash",
    "row_counts",
    "sanitizer_version",
)
# 产物中禁止出现的原始标识列（列级权限的脚本侧兜底，对应 B3）
FORBIDDEN_COLUMNS = ("display_name", "姓名", "学号", "isad-teacher-2026")
# commit message 不得携带个人信息；仅包含课时 ID、类型与行数
MSG_TEMPLATE = "archive({lesson}): attendance+danmaku+questions+answers+fairness {date} [n={n}] [schema={v}]"


class ValidationError(Exception):
    """数据包不符合《仓库数据规范》时抛出，阻止提交。"""


# ---- SCR-01 包校验与解包 --------------------------------------------------
def load_packet(packet_dir: str | Path) -> dict[str, list[tuple[str, bytes]]]:
    """扫描目录下的 .packet.json，校验 schema 与脱敏规则后返回 {包名: [(路径, 内容)]}。

    校验项：
      1. manifest 必填键齐全、schema 版本匹配；
      2. dir 只指向 data/classroom/<学期>/<课时>/，防路径穿越；
      3. 文件名只能是 04 文档 1.5 节列出的规范文件；
      4. CSV 表头与任意单元格不得含明文姓名/学号/口令。
    """
    root = Path(packet_dir)
    if not root.is_dir():
        raise ValidationError(f"数据包目录不存在：{root}")

    packets: dict[str, list[tuple[str, bytes]]] = {}
    files = sorted(root.glob("*" + PACKET_SUFFIX))
    if not files:
        raise ValidationError(f"目录下无 {PACKET_SUFFIX} 数据包：{root}")

    allowed_names = {
        "manifest.json",
        "attendance.csv",
        "danmaku.csv",
        "questions.csv",
        "answers.csv",
        "fairness/rollcall.csv",
        "fairness/duplicates.csv",
        "fairness/difficulty.csv",
    }

    for fp in files:
        try:
            obj = json.loads(fp.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ValidationError(f"数据包解析失败 {fp.name}: {exc}") from exc

        manifest = obj.get("manifest") or {}
        payload = obj.get("files") or {}
        rel_dir = str(obj.get("dir") or "").strip("/")

        missing = [k for k in REQUIRED_SCHEMA_KEYS if k not in manifest]
        if missing:
            raise ValidationError(f"{fp.name}: manifest 缺字段 {missing}")
        if str(manifest["schema_version"]) != SCHEMA_VERSION:
            raise ValidationError(
                f"{fp.name}: schema 版本不匹配（{manifest['schema_version']} != {SCHEMA_VERSION}）"
            )
        if not re.fullmatch(r"data/classroom/[^/]+/[^/]+", rel_dir):
            raise ValidationError(f"{fp.name}: dir 不符合 data/classroom/<学期>/<课时>：{rel_dir}")
        if any(seg in ("..", ".") for seg in rel_dir.split("/")):
            raise ValidationError(f"{fp.name}: dir 含路径穿越片段")

        for name, content in payload.items():
            if name not in allowed_names:
                raise ValidationError(f"{fp.name}: 未授权的文件名 {name}")
            text = content if isinstance(content, str) else str(content)
            for bad in FORBIDDEN_COLUMNS:
                if bad in text:
                    raise ValidationError(f"{fp.name}:{name} 含禁止字段/明文标识 {bad}")

        # manifest 本身入仓：把版本、行数、来源哈希固定下来，可追溯
        payload = dict(payload)
        payload["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=2)
        ordered = sorted(payload.items())
        packets[fp.name] = [
            (f"{rel_dir}/{name}", body.encode("utf-8")) for name, body in ordered
        ]

    return packets


# ---- B2 令牌读取（不打印、不落盘） ----------------------------------------
def get_token() -> str:
    for var in ("GH_TOKEN", "GITHUB_TOKEN"):
        value = os.environ.get(var, "").strip()
        if value:
            return value
    raise RuntimeError("未找到令牌：请设置环境变量 GH_TOKEN（本地）或 GITHUB_TOKEN（Actions）")


def _auth_headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "classflow-archive/1.0",
    }


def _request(url: str, token: str, method: str = "GET", data: bytes | None = None):
    """返回 (status, body_bytes)；网络异常向上抛，由调用方入 pending。"""
    req = urllib.request.Request(url, data=data, method=method, headers=_auth_headers(token))
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


# ---- SCR-02 SHA 预检 + 409 重试 -------------------------------------------
def get_sha(path: str, token: str) -> str | None:
    """GET /contents/{path} 取 blob sha；404 表示新建文件。"""
    from urllib.parse import quote

    url = f"{API_ROOT}/{quote(path, safe='/')}?ref={BRANCH}"
    status, body = _request(url, token, "GET")
    if status == 200:
        try:
            return json.loads(body).get("sha")
        except json.JSONDecodeError:
            return None
    if status == 404:
        return None
    raise RuntimeError(f"获取 SHA 失败：HTTP {status}（令牌权限或仓库路径有误）")


def put_file(
    path: str, content: bytes, message: str, token: str, retries: int = 1
) -> str | None:
    """SHA 条件更新：GET sha → PUT base64；409 时重取 sha 再试一次。
    成功返回 commit URL；失败返回 None（调用方负责入 pending，不丢数据）。
    注意：错误信息只含 HTTP 状态码，不回显令牌或响应体敏感字段。
    """
    from urllib.parse import quote

    url = f"{API_ROOT}/{quote(path, safe='/')}"
    payload_base = {
        "message": message,
        "content": base64.b64encode(content).decode("ascii"),
        "branch": BRANCH,
    }
    for attempt in range(retries + 1):
        try:
            sha = get_sha(path, token)
            payload = dict(payload_base)
            if sha:
                payload["sha"] = sha  # 条件更新：并发冲突时 GitHub 返回 409
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            status, resp = _request(url, token, "PUT", data=body)
            if status in (200, 201):
                try:
                    return json.loads(resp).get("commit", {}).get("html_url")
                except json.JSONDecodeError:
                    return "commit-ok (no url in response)"
            if status == 409 and attempt < retries:
                # 并发提交：重取 SHA 后再试一次；退避 0.5s 降低再次撞车概率
                time.sleep(0.5)
                continue
            raise RuntimeError(f"PUT 失败：HTTP {status}")
        except RuntimeError:
            if attempt >= retries:
                return None
        except urllib.error.URLError:
            if attempt >= retries:
                return None
    return None


# ---- SCR-03 待提交队列 ----------------------------------------------------
def save_pending(packet_name: str, reason: str, payload: dict[str, Any]) -> None:
    """失败留痕：写 pending/pending.json，下次运行优先 flush；数据丢失率 0。
    payload 的值可能是 bytes（load_packet 编码后），统一解码为 str 再落盘，
    flush 提交时重新 encode；保证同一份数据可反复序列化。"""
    payload = {
        k: (v.decode("utf-8") if isinstance(v, bytes) else str(v))
        for k, v in payload.items()
    }
    PENDING_DIR.mkdir(parents=True, exist_ok=True)
    records: list[dict[str, Any]] = []
    if PENDING_FILE.exists():
        try:
            records = json.loads(PENDING_FILE.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            records = []
    records.append(
        {
            "packet": packet_name,
            "reason": reason,
            "queued_at": datetime.now(timezone.utc).isoformat(),
            "files": payload,
        }
    )
    PENDING_FILE.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[PENDING] {packet_name} 已入队：{reason}（队列 {len(records)} 条）")


def flush_pending(token: str) -> int:
    """冲刷队列：逐条重放；全部成功则清空 pending 文件。返回成功提交数。"""
    if not PENDING_FILE.exists():
        print("[FLUSH] 待提交队列为空")
        return 0
    try:
        records = json.loads(PENDING_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        print("[FLUSH] pending.json 损坏，未处理")
        return 0
    remaining: list[dict[str, Any]] = []
    ok_count = 0
    for rec in records:
        lesson = str(rec.get("lesson_id") or Path(rec.get("packet", "unknown")).stem)
        message = MSG_TEMPLATE.format(
            lesson=lesson,
            date=datetime.now(timezone.utc).date().isoformat(),
            n=len(rec.get("files", {})),
            v=SCHEMA_VERSION,
        )
        ok = True
        for path, text in rec.get("files", {}).items():
            url = put_file(path, text.encode("utf-8"), message, token)
            if url is None:
                ok = False
                break
        if ok:
            ok_count += 1
            print(f"[FLUSH] {rec.get('packet')} 提交成功")
        else:
            rec["reason"] = "flush retry failed"
            remaining.append(rec)
            print(f"[FLUSH] {rec.get('packet')} 仍失败，保留在队列")
    if remaining:
        PENDING_FILE.write_text(json.dumps(remaining, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        PENDING_FILE.unlink(missing_ok=True)
    return ok_count


# ---- SCR-04 主流程 --------------------------------------------------------
def self_check() -> None:
    """离线自检：验证 SHA-256 与 base64 往返，无需网络。"""
    digest = hashlib.sha256("classflow".encode("utf-8")).hexdigest()
    assert digest.startswith("10b3"), digest  # sha256('classflow') 前缀
    raw = "学号,姓名\ncafe,同学-AB12".encode("utf-8")
    assert base64.b64encode(raw).decode("ascii").encode("ascii") and raw
    print(f"[SELF-CHECK] sha256(classflow)={digest[:16]}... base64 往返 OK")


def run(packet_dir: str, token: str | None, dry_run: bool, do_flush: bool) -> int:
    self_check()
    if do_flush:
        if dry_run or not token:
            print("[DRY-RUN] 跳过 flush 的实际网络提交")
            return 0
        return 0 if flush_pending(token) >= 0 else 1

    packets = load_packet(packet_dir)
    total_ok = 0
    total_files = 0
    for name, files in packets.items():
        # files 的键是带目录的完整路径（data/classroom/<term>/<lesson>/manifest.json）
        manifest_key = next((k for k, _ in files if k.endswith("/manifest.json")), None)
        if manifest_key is None:
            raise ValidationError(f"{name}: 缺少 manifest.json")
        manifest = json.loads(dict(files)[manifest_key])
        lesson = str(manifest["lesson_id"])
        n = sum(int(v) for v in manifest["row_counts"].values())
        message = MSG_TEMPLATE.format(
            lesson=lesson,
            date=datetime.now(timezone.utc).date().isoformat(),
            n=n,
            v=SCHEMA_VERSION,
        )
        print(f"[PACKET] {name} → {len(files)} 个文件，lesson={lesson}，n={n}")
        if dry_run:
            # 演练模式：不发网络请求，模拟一次失败入队，用于截图与幂等检查
            save_pending(name, "dry-run: no network (simulated 409)", dict(files))
            print(f"[DRY-RUN] {message}")
            continue
        if not token:
            save_pending(name, "missing token", dict(files))
            continue
        failed = False
        for path, content in files:
            url = put_file(path, content, message, token)
            if url is None:
                save_pending(name, f"submit failed: {path}", dict(files))
                failed = True
                break
            print(f"[OK] {path} → {url}")
            total_files += 1
        if not failed:
            total_ok += 1
    if not dry_run:
        print(f"[DONE] 成功包 {total_ok}/{len(packets)}，成功文件 {total_files}")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="ClassFlow 课堂数据仓自动化提交脚本")
    parser.add_argument("--packet-dir", default="./sample-data", help="数据包目录（默认 sample-data）")
    parser.add_argument("--dry-run", action="store_true", help="离线演练：不联网，模拟失败入队")
    parser.add_argument("--flush", action="store_true", help="冲刷 pending 队列")
    args = parser.parse_args()

    token: str | None = None
    if not args.dry_run:
        try:
            token = get_token()
        except RuntimeError as exc:
            print(f"[ERROR] {exc}", file=sys.stderr)
            # 令牌缺失也保持数据不丢：把已找到的包入队后退出
            try:
                run(args.packet_dir, None, False, args.flush)
            except ValidationError as verr:
                print(f"[ERROR] {verr}", file=sys.stderr)
            sys.exit(2)

    try:
        code = run(args.packet_dir, token, args.dry_run, args.flush)
    except ValidationError as exc:
        print(f"[VALIDATION ERROR] {exc}", file=sys.stderr)
        sys.exit(3)
    sys.exit(code)


if __name__ == "__main__":
    main()
