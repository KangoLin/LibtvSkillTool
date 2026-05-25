# AGENTS.md - LibTV Project

LibTV 本地视频生成工具 - 通过 liblib.tv AI 生成图片/视频。

## Structure

```
libtv-project/
├── server/           # Express.js 后端 (port 3000)
│   ├── server.js    # 主入口
│   ├── config.json # 敏感 (accessKey)
│   └── uploads/    # 临时上传
├── public/         # 前端静态页面
└── scripts/        # Python OpenAPI 脚本
```

## Developer Commands

```powershell
# 启动服务 (server 目录)
npm start

# 服务地址: http://localhost:3000
```

## Key Details

- **Access Key**: `sk-libtv-35e6acb717b74c12b3ecec19fa718cb9` (默认)
- **下载目录**: `~/Downloads/libtv-results`
- **Python 鉴权**: `LIBTV_ACCESS_KEY` 环境变量
- **上传限制**: 200MB
- **生成超时**: 轮询 8s/次，最多 45 次 (~6 分钟)

## API Flow

1. 前端上传参考文件 → Python 上传 OSS → 返回 URL
2. 前端发送 prompt + 参考 URL → `/openapi/session` 创建会话
3. 后端轮询 `/openapi/session/{sessionId}` 等待生成
4. 下载视频到本地

## Project Rules

- 引用文件时添加 `//` 前缀 (见 `.cursorrules`)
- **每次调整前端代码后**：用 Python 测试 `http://localhost:3000` 返回 HTML；用 node 检查 JS 语法

## Important Notes

- Python 脚本访问 `im.liblib.tv` (国内服务器)
- `server/config.json` 需添加到 `.gitignore`
- 服务绑定 `127.0.0.1` (非 `0.0.0.0`)
- 无 lint/typecheck/test 脚本