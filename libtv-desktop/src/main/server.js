const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// 环境变量
const IS_ELECTRON = process.env.ELECTRON === 'true';
const PYTHON_PATH = process.env.PYTHON_PATH || 'python';
const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg';
const USER_DATA_PATH = process.env.USER_DATA_PATH || path.join(__dirname, '../../');
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.join(USER_DATA_PATH, 'downloads');

const PORT = 3000;
const UPLOADS_DIR = path.join(USER_DATA_PATH, 'uploads');
const CONFIG_FILE = path.join(USER_DATA_PATH, 'config.json');

// 确保目录存在
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(DOWNLOAD_DIR)) {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

// 加载配置
let config = { accessKey: '', downloadDir: DOWNLOAD_DIR, latestSessionId: null };
if (fs.existsSync(CONFIG_FILE)) {
    try {
        config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    } catch (e) {}
}

const ACCESS_KEY = config.accessKey || '';
const LIBTV_DOWNLOAD_DIR = config.downloadDir || DOWNLOAD_DIR;

function saveConfig() {
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
    } catch (e) {
        console.error('保存配置失败:', e);
    }
}

// Express 应用
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../renderer')));
app.use('/uploads', express.static(UPLOADS_DIR));

// 文件上传配置
const upload = multer({
    dest: UPLOADS_DIR,
    limits: { fileSize: 200 * 1024 * 1024 }
});

// ============ API 路由 ============

// 状态检查
app.get('/api/status', (req, res) => {
    res.json({
        status: 'ok',
        accessKey: ACCESS_KEY ? '已设置' : '未设置',
        downloadDir: LIBTV_DOWNLOAD_DIR
    });
});

// 获取/保存配置
app.get('/api/config', (req, res) => {
    res.json({
        success: true,
        accessKey: ACCESS_KEY,
        downloadDir: LIBTV_DOWNLOAD_DIR,
        latestSessionId: config.latestSessionId
    });
});

app.post('/api/config', (req, res) => {
    const { accessKey, downloadDir } = req.body;
    if (accessKey !== undefined) {
        config.accessKey = accessKey;
    }
    if (downloadDir !== undefined) {
        if (!fs.existsSync(downloadDir)) {
            fs.mkdirSync(downloadDir, { recursive: true });
        }
        config.downloadDir = downloadDir;
    }
    saveConfig();
    res.json({ success: true });
});

// 更新下载目录
app.post('/api/download-dir', (req, res) => {
    const { downloadDir } = req.body;
    if (downloadDir) {
        config.downloadDir = downloadDir;
        saveConfig();
        res.json({ success: true });
    } else {
        res.json({ success: false });
    }
});

// 获取最新session
app.get('/api/latest-session', (req, res) => {
    res.json({ latestSessionId: config.latestSessionId });
});

// 上传文件
app.post('/api/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: '请上传文件' });
    }
    res.json({
        success: true,
        url: `/uploads/${req.file.filename}`,
        filename: req.file.filename,
        originalName: req.file.originalname
    });
});

// 创建会话（生成视频）
app.post('/openapi/session', async (req, res) => {
    const { prompt, reference, duration, resolution, isShortDrama, model } = req.body;
    
    if (!ACCESS_KEY) {
        return res.status(400).json({ success: false, error: '请先设置 Access Key' });
    }
    
    try {
        const sessionId = generateUUID();
        
        // 调用 Python 脚本（这里简化处理）
        const result = await createSession(prompt, reference, duration, resolution, isShortDrama, model);
        
        // 保存最新session
        config.latestSessionId = result.sessionId || sessionId;
        saveConfig();
        
        res.json({
            success: true,
            sessionId: result.sessionId || sessionId,
            projectUuid: result.projectUuid,
            projectUrl: result.projectUrl
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 查询会话
app.get('/openapi/session/:sessionId', async (req, res) => {
    const { sessionId } = req.params;
    
    try {
        // 模拟查询（实际调用Python脚本）
        const result = await querySession(sessionId);
        res.json(result);
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 下载视频
app.post('/api/download', async (req, res) => {
    const { sessionId } = req.body;
    
    if (!sessionId) {
        return res.status(400).json({ success: false, error: '请提供 sessionId' });
    }
    
    try {
        // 模拟下载（实际调用Python脚本）
        const downloadedFiles = await downloadVideo(sessionId, LIBTV_DOWNLOAD_DIR);
        
        res.json({
            success: true,
            sessionId: sessionId,
            outputDir: LIBTV_DOWNLOAD_DIR,
            downloadedFiles: downloadedFiles
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 图片压缩
app.post('/api/compress', upload.single('image'), async (req, res) => {
    const file = req.file;
    const targetSizeKB = parseInt(req.body.targetSize) || 500;
    
    if (!file) {
        return res.status(400).json({ success: false, error: '请上传图片' });
    }
    
    const inputPath = file.path;
    const outputName = `compressed_${Date.now()}.jpg`;
    const outputPath = path.join(UPLOADS_DIR, outputName);
    
    try {
        await compressImage(inputPath, outputPath, targetSizeKB);
        
        // 删除原文件
        try { fs.unlinkSync(inputPath); } catch {}
        
        const stats = fs.statSync(outputPath);
        const sizeKB = (stats.size / 1024).toFixed(1);
        
        res.json({
            success: true,
            outputName: outputName,
            outputPath: outputPath,
            sizeKB: sizeKB,
            downloadUrl: `/uploads/${outputName}`
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 视频拼接
app.post('/api/concat', upload.array('videos'), async (req, res) => {
    const files = req.files;
    
    if (files.length < 2) {
        return res.status(400).json({ success: false, error: '需要至少2个视频' });
    }
    
    const outputName = `concat_${Date.now()}.mp4`;
    const outputPath = path.join(UPLOADS_DIR, outputName);
    
    try {
        await concatVideos(files.map(f => f.path), outputPath);
        
        // 删除临时文件
        files.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
        
        res.json({
            success: true,
            outputName: outputName,
            outputPath: outputPath,
            downloadUrl: `/uploads/${outputName}`
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 截取尾帧
app.post('/api/extract-frame', upload.single('video'), async (req, res) => {
    const file = req.file;
    
    if (!file) {
        return res.status(400).json({ success: false, error: '请上传视频' });
    }
    
    const frameName = `frame_${Date.now()}.jpg`;
    const framePath = path.join(UPLOADS_DIR, frameName);
    
    try {
        await extractFrame(file.path, framePath);
        
        // 删除原视频
        try { fs.unlinkSync(file.path); } catch {}
        
        res.json({
            success: true,
            frameName: frameName,
            framePath: framePath
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 下载帧截图
app.post('/api/frame-download', async (req, res) => {
    const { framePath, downloadDir } = req.body;
    
    if (!framePath) {
        return res.status(400).json({ success: false, error: '请提供图片路径' });
    }
    
    const targetDir = downloadDir || LIBTV_DOWNLOAD_DIR;
    
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }
    
    const fileName = path.basename(framePath);
    const destPath = path.join(targetDir, fileName);
    
    try {
        fs.copyFileSync(framePath, destPath);
        try { fs.unlinkSync(framePath); } catch {}
        
        res.json({
            success: true,
            downloadedTo: destPath
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 下载拼接视频
app.post('/api/concat-download', async (req, res) => {
    const { videoPath, downloadDir } = req.body;
    
    if (!videoPath) {
        return res.status(400).json({ success: false, error: '请提供视频路径' });
    }
    
    const targetDir = downloadDir || LIBTV_DOWNLOAD_DIR;
    
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }
    
    const fileName = path.basename(videoPath);
    const destPath = path.join(targetDir, fileName);
    
    try {
        fs.copyFileSync(videoPath, destPath);
        try { fs.unlinkSync(videoPath); } catch {}
        
        res.json({
            success: true,
            downloadedTo: destPath
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 参考图生图
app.post('/api/image-gen', upload.single('reference'), async (req, res) => {
    const file = req.file;
    const { prompt, model } = req.body;
    
    if (!file) {
        return res.status(400).json({ success: false, error: '请上传参考图' });
    }
    if (!prompt) {
        return res.status(400).json({ success: false, error: '请输入描述' });
    }
    
    try {
        // 模拟生成（实际调用Python脚本）
        const imageUrls = await generateImage(file.path, prompt, model);
        
        res.json({
            success: true,
            imageUrls: imageUrls
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 下载URL图片
app.post('/api/download-url', async (req, res) => {
    const { url, downloadDir } = req.body;
    
    if (!url) {
        return res.status(400).json({ success: false, error: '请提供URL' });
    }
    
    const targetDir = downloadDir || LIBTV_DOWNLOAD_DIR;
    
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }
    
    try {
        const response = await fetch(url);
        const buffer = await response.arrayBuffer();
        
        const ext = path.extname(new URL(url).pathname) || '.jpg';
        const fileName = `image_${Date.now()}${ext}`;
        const destPath = path.join(targetDir, fileName);
        
        fs.writeFileSync(destPath, Buffer.from(buffer));
        
        res.json({
            success: true,
            downloadedTo: destPath
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============ 辅助函数 ============

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
}

// 图片压缩
function compressImage(inputPath, outputPath, targetKB) {
    return new Promise((resolve, reject) => {
        const scriptPath = path.join(__dirname, 'compress_temp.py');
        const script = `from PIL import Image
import io, sys
img = Image.open(sys.argv[1])
if img.mode != 'RGB': img = img.convert('RGB')
quality = 95
while quality > 10:
    buf = io.BytesIO()
    img.save(buf, format='JPEG', quality=quality, optimize=True)
    if len(buf.getvalue())/1024 <= int(sys.argv[3]) or quality <= 10: break
    quality -= 5
img.save(sys.argv[2], format='JPEG', quality=quality, optimize=True)
print('OK')`;
        
        fs.writeFileSync(scriptPath, script, 'utf-8');
        
        const child = spawn(PYTHON_PATH, [scriptPath, inputPath, outputPath, targetKB.toString()], { shell: true });
        
        child.on('close', (code) => {
            try { fs.unlinkSync(scriptPath); } catch {}
            if (code === 0) resolve();
            else reject(new Error('压缩失败'));
        });
        child.on('error', reject);
    });
}

// 视频拼接
function concatVideos(inputPaths, outputPath) {
    return new Promise((resolve, reject) => {
        const listFile = path.join(UPLOADS_DIR, `concat_${Date.now()}.txt`);
        const listContent = inputPaths.map(p => `file '${p}'`).join('\n');
        fs.writeFileSync(listFile, listContent, 'utf-8');
        
        const args = ['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outputPath];
        const child = spawn(FFMPEG_PATH, args, { shell: true });
        
        child.on('close', (code) => {
            try { fs.unlinkSync(listFile); } catch {}
            if (code === 0) resolve();
            else reject(new Error('拼接失败'));
        });
        child.on('error', reject);
    });
}

// 截取尾帧
function extractFrame(videoPath, outputPath) {
    return new Promise((resolve, reject) => {
        const args = ['-i', videoPath, '-vf', 'select=eq(n\\,0)', '-q:v', '2', outputPath];
        const child = spawn(FFMPEG_PATH, args, { shell: true });
        
        child.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error('截取失败'));
        });
        child.on('error', reject);
    });
}

// 模拟生成图片
async function generateImage(referencePath, prompt, model) {
    // 这里需要调用Python脚本
    // 暂时返回空结果
    await new Promise(r => setTimeout(r, 1000));
    return [];
}

// 模拟创建会话
async function createSession(prompt, reference, duration, resolution, isShortDrama, model) {
    const sessionId = generateUUID();
    return { sessionId, projectUuid: sessionId, projectUrl: '' };
}

// 模拟查询会话
async function querySession(sessionId) {
    return { status: 'processing' };
}

// 模拟下载视频
async function downloadVideo(sessionId, downloadDir) {
    return [];
}

// 启动服务器
const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(`LibTV 视频生成工具已启动`);
    console.log(`访问地址: http://localhost:${PORT}`);
    console.log(`视频将下载到: ${LIBTV_DOWNLOAD_DIR}`);
});

process.on('SIGINT', () => {
    console.log('\n正在关闭服务器...');
    server.close(() => {
        console.log('服务器已关闭');
        process.exit();
    });
});