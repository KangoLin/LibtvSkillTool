# LibTV Desktop - 打包桌面版

## 项目结构

```
libtv-desktop/
├── package.json           # 项目配置
├── src/
│   ├── main/
│   │   ├── main.js       # Electron 主进程
│   │   ├── preload.js   # 预加载脚本
│   │   └── server.js    # Express 服务器
│   ├── renderer/
│   │   ├── index.html   # 前端页面
│   │   └── app.js       # 前端逻辑
│   ├── python/          # Python 环境（需下载）
│   └── ffmpeg/          # FFmpeg（需下载）
└── build/
    └── icon.ico         # 应用图标（需制作）
```

## 环境准备

### 1. 安装 Node.js 依赖

```powershell
cd libtv-desktop
npm install
```

### 2. 下载 Python 便携版

1. 访问 https://www.python.org/ftp/python/ 下载 Python 3.9 或 3.10 便携版
2. 解压到 `src/python/` 目录
3. 确保 `python.exe` 存在

**精简版（推荐）：**
- 可以使用 PyInstaller 打包后的版本
- 只保留 Pillow 库即可

### 3. 下载 FFmpeg

1. 访问 https://www.gyan.dev/ffmpeg/builds/
2. 下载 "ffmpeg-minimal-build"
3. 解压到 `src/ffmpeg/` 目录
4. 确保 `ffmpeg.exe` 存在

### 4. 准备图标（可选）

在 `build/` 目录放置 `icon.ico` 文件

## 运行开发版本

```powershell
npm run dev
```

## 打包发布

```powershell
npm run build
```

打包完成后，`dist/` 目录会生成 `LibTV Setup.exe` 安装文件。

## 功能说明

打包后的桌面版包含所有功能：
- ✅ 视频生成
- ✅ 参考图生图
- ✅ 图片压缩
- ✅ 视频拼接
- ✅ 截取尾帧

## 首次启动

1. 首次启动会弹出配置窗口
2. 输入 Access Key
3. 选择下载目录（默认 Documents/LibTV）
4. 点击"开始使用"

## 注意事项

- Python 和 FFmpeg 已内置，无需用户额外安装
- 配置文件保存在用户数据目录
- 下载目录可随时在设置中修改