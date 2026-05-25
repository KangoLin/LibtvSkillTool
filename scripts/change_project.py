#!/usr/bin/env python3
"""切换当前 accessKey 绑定的项目（新增项目）：POST /openapi/session/change-project"""

import argparse
import json
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from _common import api_post, build_project_url


def change_project(project_name: str = "") -> dict:
    """
    切换当前 accessKey 绑定的项目（创建新项目）。
    若传入 project_name，则设置项目名称。
    返回 data: { projectUuid }。
    """
    body = {}
    if project_name:
        body["projectName"] = project_name
    resp = api_post("/openapi/session/change-project", body)
    return resp.get("data", {})


def main():
    parser = argparse.ArgumentParser(
        description="切换/创建新项目（画布），返回新项目的 UUID 和画布地址",
        epilog="""
示例:
  # 创建新项目（使用默认名称）
  python3 change_project.py

  # 创建新项目并设置名称
  python3 change_project.py --project-name "小猫视频"

  # 创建新项目并设置中文名称
  python3 change_project.py --project-name "用户-风景画"
        """,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--project-name",
        default="",
        help="项目名称（可选，设置后新画布会使用该名称）",
    )
    args = parser.parse_args()

    data = change_project(project_name=args.project_name or "")
    project_uuid = data.get("projectUuid", "")

    if not project_uuid:
        print("错误：未返回 projectUuid", file=sys.stderr)
        sys.exit(1)

    project_url = build_project_url(project_uuid)
    out = {
        "projectUuid": project_uuid,
        "projectName": args.project_name or "",
        "projectUrl": project_url,
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
