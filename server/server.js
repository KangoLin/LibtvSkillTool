const express = require('express');
const multer = require('multer');
const cors = require('cors');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true, limit: '200mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, '../public')));

// 文件上传配置
const upload = multer({
    dest: path.join(__dirname, 'uploads/'),
    limits: { fileSize: 200 * 1024 * 1024 } // 200MB
});

// 确保上传目录存在
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// 配置
const SCRIPT_DIR = path.join(__dirname, '../scripts');
const CONFIG_FILE = path.join(__dirname, 'config.json');

// 默认下载目录
const DEFAULT_DOWNLOAD_DIR = path.join(process.env.USERPROFILE || process.env.HOME, 'Downloads', 'libtv-results');

// 读取或初始化配置
function loadConfig() {
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            const data = fs.readFileSync(CONFIG_FILE, 'utf-8');
            return JSON.parse(data);
        }
    } catch (e) {
        console.error('读取配置失败:', e);
    }
    return { 
        accessKey: 'sk-libtv-35e6acb717b74c12b3ecec19fa718cb9',
        downloadDir: DEFAULT_DOWNLOAD_DIR,
        latestSessionId: null
    };
}

function saveConfig(config) {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

let config = loadConfig();
let ACCESS_KEY = config.accessKey;
let DOWNLOAD_DIR = config.downloadDir || DEFAULT_DOWNLOAD_DIR;
let latestSessionId = config.latestSessionId || null;

// 确保下载目录存在
if (!fs.existsSync(DOWNLOAD_DIR)) {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

// 运行 Python 脚本的辅助函数
function runPythonScript(scriptName, args = []) {
    return new Promise((resolve, reject) => {
        const scriptPath = path.join(SCRIPT_DIR, scriptName);
        const child = spawn('python', [scriptPath, ...args], {
            env: { ...process.env, LIBTV_ACCESS_KEY: ACCESS_KEY }
        });

        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (data) => { stdout += data.toString(); });
        child.stderr.on('data', (data) => { stderr += data.toString(); });

        child.on('close', (code) => {
            if (code !== 0) {
                reject(new Error(stderr || `Script exited with code ${code}`));
            } else {
                try {
                    resolve(JSON.parse(stdout));
                } catch {
                    resolve(stdout);
                }
            }
        });

        child.on('error', reject);
    });
}

// 上传文件到 OSS
async function uploadToOSS(filePath) {
    const result = await runPythonScript('upload_file.py', [filePath]);
    return result.url;
}

// 创建会话并发送消息
async function createSession(message, projectUuid = null) {
    const args = [message];
    if (projectUuid) {
        args.push('--project-id', projectUuid);
    }
    const result = await runPythonScript('create_session.py', args);
    return result;
}

// 查询会话状态
async function querySession(sessionId) {
    const result = await runPythonScript('query_session.py', [sessionId]);
    return result;
}

// 下载结果
async function downloadResults(sessionId, outputDir, prefix) {
    const args = [sessionId, '--output-dir', outputDir];
    if (prefix) {
        args.push('--prefix', prefix);
    }
    const result = await runPythonScript('download_results.py', args);
    return result;
}

// 从会话消息中提取视频URL
function extractVideoUrls(messages) {
    const urls = [];
    messages.forEach(msg => {
        if (msg.role === 'tool' && msg.content) {
            const match = msg.content.match(/"previewPath":"(https:\/\/libtv-res[^"]+\.mp4)"/);
            if (match) urls.push(match[1]);
        }
    });
    return urls;
}

// 从会话消息中提取图片URL
function extractImageUrls(messages) {
    const urls = [];
    messages.forEach(msg => {
        if (msg.role === 'tool' && msg.content) {
            const match = msg.content.match(/"previewPath":"(https:\/\/libtv-res[^"]+\.(png|jpg|jpeg))"/);
            if (match) urls.push(match[1]);
            // 也尝试其他图片扩展名
            const match2 = msg.content.match(/"url":"(https:\/\/libtv-res[^"]+\.(png|jpg|jpeg))"/);
            if (match2 && !urls.includes(match2[1])) urls.push(match2[1]);
        }
    });
    return urls;
}

// 从会话消息中提取实际使用的模型
function extractModelUsed(messages) {
    let modelName = null;
    messages.forEach(msg => {
        if (msg.role === 'tool' && msg.content) {
            // 尝试从 tool message 中提取 modelName
            const match1 = msg.content.match(/"modelName":"([^"]+)"/);
            const match2 = msg.content.match(/"model":"([^"]+)"/);
            const match3 = msg.content.match(/modelName[":\s]+([^",}]+)/);
            
            if (match1) modelName = match1[1];
            else if (match2) modelName = match2[1];
            else if (match3) modelName = match3[1];
        }
    });
    return modelName;
}

// API: 上传文件到 OSS
app.post('/api/upload', upload.array('files', 10), async (req, res) => {
    try {
        const ossUrls = [];
        for (const file of req.files) {
            const url = await uploadToOSS(file.path);
            ossUrls.push(url);
            // 删除临时文件
            fs.unlinkSync(file.path);
        }
        res.json({ success: true, urls: ossUrls });
    } catch (error) {
        console.error('Upload error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 创建会话
app.post('/api/create-session', async (req, res) => {
    try {
        const { message } = req.body;
        
        if (!message) {
            return res.status(400).json({ success: false, error: '请输入消息' });
        }

        const result = await createSession(message);
        
        res.json({
            success: true,
            sessionId: result.sessionId,
            projectUuid: result.projectUuid,
            projectUrl: result.projectUrl
        });

    } catch (error) {
        console.error('Create session error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 生成视频（保持兼容）
app.post('/api/generate', async (req, res) => {
    try {
        const { prompt, referenceUrls } = req.body;

        if (!prompt) {
            return res.status(400).json({ success: false, error: '请输入视频描述' });
        }

        // 构建消息
        let message = prompt;
        if (referenceUrls && referenceUrls.length > 0) {
            const refs = referenceUrls.map((url) => `根据参考图生成，参考图：${url}`).join('\n');
            message = `${prompt}\n${refs}`;
        }

        // 创建会话
        console.log('Creating session with message:', message);
        const sessionResult = await createSession(message);
        const sessionId = sessionResult.sessionId;
        const projectUuid = sessionResult.projectUuid;

        console.log('Session created:', sessionId);

        // 轮询等待生成完成
        let attempts = 0;
        const maxAttempts = 45; // 约 6 分钟
        let videoUrls = [];
        let modelUsed = null;

        while (attempts < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, 8000));
            const queryResult = await querySession(sessionId);
            const messages = queryResult.messages || [];
            videoUrls = extractVideoUrls(messages);
            
            // 提取实际使用的模型
            if (!modelUsed) {
                modelUsed = extractModelUsed(messages);
            }

            if (videoUrls.length > 0) {
                console.log('Video generated:', videoUrls);
                console.log('Model used:', modelUsed);
                break;
            }
            attempts++;
            console.log(`Polling attempt ${attempts}/${maxAttempts}...`);
        }

        if (videoUrls.length === 0) {
            return res.json({
                success: true,
                status: 'timeout',
                sessionId,
                projectUrl: `https://www.liblib.tv/canvas?projectId=${projectUuid}`,
                message: '生成时间较长，请稍后通过项目画布查看'
            });
        }

        // 下载视频到本地
        console.log('Downloading videos...');
        const prefix = 'video';
        const downloadResult = await downloadResults(sessionId, DOWNLOAD_DIR, prefix);

        // 保存最新 sessionId
        latestSessionId = sessionId;
        config.latestSessionId = sessionId;
        saveConfig(config);

        res.json({
            success: true,
            status: 'completed',
            sessionId,
            projectUrl: `https://www.liblib.tv/canvas?projectId=${projectUuid}`,
            modelUsed: modelUsed,
            downloadedFiles: downloadResult.downloaded,
            outputDir: downloadResult.output_dir
        });

    } catch (error) {
        console.error('Generate error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 参考图生图
app.post('/api/image-gen', upload.single('reference'), async (req, res) => {
    try {
        const { prompt, model, downloadDir } = req.body;
        const referenceFile = req.file;

        if (!referenceFile) {
            return res.status(400).json({ success: false, error: '请上传参考图' });
        }

        if (!prompt) {
            return res.status(400).json({ success: false, error: '请输入图片描述' });
        }

        console.log('上传参考图:', referenceFile.originalname);
        
        // 上传到 OSS
        const ossUrl = await uploadToOSS(referenceFile.path);
        console.log('参考图 OSS URL:', ossUrl);

        // 删除临时文件
        fs.unlinkSync(referenceFile.path);

        // 构建消息（包含模型选择）
        let message = prompt;
        if (model) {
            message = `${prompt}\n使用 ${model} 模型生成`;
        }
        message += `\n参考图：${ossUrl}`;
        console.log('Creating image session with message:', message);

        // 创建会话
        const sessionResult = await createSession(message);
        const sessionId = sessionResult.sessionId;
        const projectUuid = sessionResult.projectUuid;

        console.log('Image session created:', sessionId);

        // 轮询等待生成完成
        let attempts = 0;
        const maxAttempts = 30; // 约 4 分钟
        let imageUrls = [];

        while (attempts < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, 8000));
            const queryResult = await querySession(sessionId);
            const messages = queryResult.messages || [];
            imageUrls = extractImageUrls(messages);

            if (imageUrls.length > 0) {
                console.log('Image generated:', imageUrls);
                break;
            }
            attempts++;
            console.log(`Polling image attempt ${attempts}/${maxAttempts}...`);
        }

        if (imageUrls.length === 0) {
            return res.json({
                success: true,
                status: 'timeout',
                sessionId,
                projectUrl: `https://www.liblib.tv/canvas?projectId=${projectUuid}`,
                message: '生成时间较长，请稍后通过项目画布查看'
            });
        }

        // 下载图片到本地
        const targetDir = downloadDir || DOWNLOAD_DIR;
        console.log('Downloading image to:', targetDir);
        const downloadResult = await downloadResults(sessionId, targetDir, 'image');

        res.json({
            success: true,
            status: 'completed',
            sessionId,
            projectUrl: `https://www.liblib.tv/canvas?projectId=${projectUuid}`,
            imageUrls: imageUrls,
            downloadedFiles: downloadResult.downloaded,
            outputDir: downloadResult.output_dir
        });

    } catch (error) {
        console.error('Image generate error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 检查状态
app.get('/api/status', (req, res) => {
    res.json({
        status: 'running',
        downloadDir: DOWNLOAD_DIR,
        hasAccessKey: !!ACCESS_KEY,
        latestSessionId: latestSessionId
    });
});

// API: 获取最新 session ID
app.get('/api/latest-session', (req, res) => {
    res.json({
        latestSessionId: latestSessionId
    });
});

// API: 查询会话进度
app.get('/api/query', async (req, res) => {
    try {
        let { sessionId, projectId } = req.query;
        
        // 如果没有提供 sessionId，使用最近的
        if (!sessionId) {
            if (!latestSessionId) {
                return res.status(400).json({ success: false, error: '没有会话记录，请提供 sessionId' });
            }
            sessionId = latestSessionId;
        }

        console.log('Querying session:', sessionId);
        
        // 调用 query_session.py
        const args = [sessionId];
        if (projectId) {
            args.push('--project-id', projectId);
        }
        const queryResult = await runPythonScript('query_session.py', args);
        
        // 提取消息
        const messages = queryResult.messages || [];
        
        // 检查是否有生成结果
        const videoUrls = extractVideoUrls(messages);
        const modelUsed = extractModelUsed(messages);
        
        let status = 'running';
        if (videoUrls.length > 0) {
            status = 'completed';
        } else if (messages.length > 0) {
            // 检查最后一条 assistant 消息
            const lastAssistant = messages.filter(m => m.role === 'assistant').pop();
            if (lastAssistant && lastAssistant.content) {
                status = 'processing';
            }
        }

        res.json({
            success: true,
            sessionId: sessionId,
            status: status,
            messageCount: messages.length,
            videoUrls: videoUrls,
            modelUsed: modelUsed,
            projectUrl: queryResult.projectUrl || `https://www.liblib.tv/canvas?projectId=${projectId || ''}`,
            messages: messages.map(m => ({
                role: m.role,
                content: m.content ? m.content.substring(0, 500) : ''
            }))
        });

    } catch (error) {
        console.error('Query error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 创建新项目（切换到新画布）
app.post('/api/new-project', async (req, res) => {
    try {
        console.log('Creating new project...');
        const result = await runPythonScript('change_project.py', []);
        
        console.log('New project created:', result.projectUuid);
        
        res.json({
            success: true,
            projectUuid: result.projectUuid,
            projectUrl: result.projectUrl
        });
    } catch (error) {
        console.error('Create new project error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 下载视频（根据 sessionId 或最新会话）
app.post('/api/download', async (req, res) => {
    try {
        const { sessionId, useLatest } = req.body;
        let targetSessionId = sessionId;

        // 如果指定使用最新会话
        if (useLatest || !targetSessionId) {
            if (!latestSessionId) {
                return res.status(400).json({ success: false, error: '没有最近的会话记录' });
            }
            targetSessionId = latestSessionId;
        }

        if (!targetSessionId) {
            return res.status(400).json({ success: false, error: '请提供 sessionId' });
        }

        // 下载视频
        console.log('Downloading videos for session:', targetSessionId);
        const downloadResult = await downloadResults(targetSessionId, DOWNLOAD_DIR, 'video');

        res.json({
            success: true,
            sessionId: targetSessionId,
            downloadedFiles: downloadResult.downloaded,
            outputDir: downloadResult.output_dir
        });

    } catch (error) {
        console.error('Download error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 更新下载目录
app.post('/api/download-dir', async (req, res) => {
    try {
        const { downloadDir: newDir } = req.body;
        
        if (!newDir || !newDir.trim()) {
            return res.status(400).json({ success: false, error: '请输入下载目录' });
        }

        // 确保目录存在
        if (!fs.existsSync(newDir)) {
            fs.mkdirSync(newDir, { recursive: true });
        }

        DOWNLOAD_DIR = newDir;
        config.downloadDir = newDir;
        saveConfig(config);

        console.log('Download directory updated:', newDir);
        res.json({ success: true, downloadDir: newDir });

    } catch (error) {
        console.error('Update download dir error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 获取 Access Key（返回部分 key）
app.get('/api/config', (req, res) => {
    let displayKey = '';
    if (ACCESS_KEY && ACCESS_KEY.length > 10) {
        const prefix = ACCESS_KEY.substring(0, 4);
        const suffix = ACCESS_KEY.substring(ACCESS_KEY.length - 4);
        displayKey = prefix + '...' + suffix;
    } else {
        displayKey = ACCESS_KEY || '';
    }
    res.json({
        hasAccessKey: !!ACCESS_KEY,
        accessKey: displayKey
    });
});

// API: 保存 Access Key
app.post('/api/config', (req, res) => {
    try {
        const { accessKey } = req.body;
        
        if (!accessKey || !accessKey.trim()) {
            return res.status(400).json({ success: false, error: '请输入 Access Key' });
        }

        ACCESS_KEY = accessKey.trim();
        saveConfig({ accessKey: ACCESS_KEY });
        
        console.log('Access Key 已更新');
        res.json({ success: true, message: 'Access Key 保存成功' });
    } catch (error) {
        console.error('保存配置失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 下载指定URL的图片
app.post('/api/download-url', async (req, res) => {
    try {
        const { url, downloadDir } = req.body;
        
        if (!url) {
            return res.status(400).json({ success: false, error: '请提供图片URL' });
        }
        
        const targetDir = downloadDir || DOWNLOAD_DIR;
        
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        
        const https = require('https');
        const http = require('http');
        const fileName = url.split('/').pop().split('?')[0] || 'image.jpg';
        const filePath = path.join(targetDir, fileName);
        
        const protocol = url.startsWith('https') ? https : http;
        
        const file = fs.createWriteStream(filePath);
        
        protocol.get(url, function(response) {
            response.pipe(file);
            file.on('finish', function() {
                file.close();
                console.log('图片已保存到:', filePath);
                res.json({ success: true, downloadedTo: filePath });
            });
        }).on('error', function(err) {
            fs.unlinkSync(filePath);
            res.status(500).json({ success: false, error: err.message });
        });
        
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 查找 FFmpeg 路径
function findFFmpeg() {
    const possiblePaths = [
        'C:\\Users\\xgame\\AppData\\Local\\JianyingPro\\Apps\\10.2.0.13877\\ffmpeg.exe',
        'C:\\Users\\xgame\\AppData\\Local\\JianyingPro\\Apps\\10.0.0.13832\\ffmpeg.exe',
        'C:\\Users\\xgame\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg\\ffmpeg\\bin\\ffmpeg.exe',
        'ffmpeg' // 系统 PATH 中的 ffmpeg
    ];
    
    for (const p of possiblePaths) {
        if (fs.existsSync(p)) {
            return p;
        }
    }
    return 'ffmpeg'; // 默认尝试 PATH 中的 ffmpeg
}

const FFMPEG_PATH = findFFmpeg();
console.log('FFmpeg 路径:', FFMPEG_PATH);

// API: 拼接视频
app.post('/api/concat', upload.array('files', 20), async (req, res) => {
    try {
        const files = req.files;
        
        if (!files || files.length < 2) {
            return res.status(400).json({ success: false, error: '需要至少2个视频文件' });
        }

        console.log('开始拼接视频，数量:', files.length, '使用 FFmpeg:', FFMPEG_PATH);

        // 创建临时 filelist.txt
        const tempDir = path.join(__dirname, 'uploads');
        const listFile = path.join(tempDir, 'concat_list.txt');
        let listContent = '';
        
        for (const file of files) {
            listContent += `file '${file.path.replace(/\\/g, '/')}'\n`;
        }
        
        fs.writeFileSync(listFile, listContent, 'utf-8');

        // 生成输出文件名
        const outputName = `concat_${Date.now()}.mp4`;
        const outputPath = path.join(tempDir, outputName);

        // 调用 FFmpeg 拼接
        await new Promise((resolve, reject) => {
            const ffmpeg = spawn(FFMPEG_PATH, [
                '-f', 'concat',
                '-safe', '0',
                '-i', listFile,
                '-c', 'copy',
                '-y',
                outputPath
            ], { shell: true });

            let stderr = '';
            ffmpeg.stderr.on('data', (data) => { stderr += data.toString(); });
            ffmpeg.on('close', (code) => {
                if (code !== 0) {
                    console.error('FFmpeg error:', stderr);
                    reject(new Error('FFmpeg 拼接失败: ' + stderr));
                } else {
                    resolve();
                }
            });
            ffmpeg.on('error', reject);
        });

        // 清理临时文件
        for (const file of files) {
            try { fs.unlinkSync(file.path); } catch {}
        }
        try { fs.unlinkSync(listFile); } catch {}

        console.log('视频拼接完成:', outputPath);

        res.json({
            success: true,
            outputPath: outputPath,
            outputName: outputName
        });

    } catch (error) {
        console.error('拼接视频失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 下载拼接后的视频
app.post('/api/concat-download', async (req, res) => {
    try {
        const { outputPath, downloadDir: newDir } = req.body;

        if (!outputPath) {
            return res.status(400).json({ success: false, error: '请提供视频路径' });
        }

        const targetDir = newDir || DOWNLOAD_DIR;

        if (!targetDir) {
            return res.status(400).json({ success: false, error: '请提供下载目录' });
        }

        // 确保目录存在
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }

        const fileName = path.basename(outputPath);
        const destPath = path.join(targetDir, fileName);

        // 复制文件
        fs.copyFileSync(outputPath, destPath);

        // 删除临时文件
        try { fs.unlinkSync(outputPath); } catch {}

        console.log('视频已复制到:', destPath);

        res.json({
            success: true,
            downloadedTo: destPath
        });

    } catch (error) {
        console.error('下载拼接视频失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 截取视频最后一帧
app.post('/api/extract-frame', upload.single('video'), async (req, res) => {
    try {
        const file = req.file;
        
        if (!file) {
            return res.status(400).json({ success: false, error: '请上传视频文件' });
        }

        console.log('截取视频最后一帧:', file.originalname);

        const inputPath = file.path;
        const outputName = `frame_${Date.now()}.jpg`;
        const outputPath = path.join(__dirname, 'uploads', outputName);

        // 使用 FFmpeg 截取最后一帧
        await new Promise((resolve, reject) => {
            // 先获取视频时长
            const ffprobe = spawn(FFMPEG_PATH, [
                '-i', inputPath,
                '-f', 'null',
                '-'
            ], { shell: true });
            
            let duration = 0;
            let ffprobeStderr = '';
            ffprobe.stderr.on('data', (data) => { ffprobeStderr += data.toString(); });
            ffprobe.on('close', (code) => {
                // 从输出中提取时长
                const durationMatch = ffprobeStderr.match(/Duration: (\d+):(\d+):(\d+)\.(\d+)/);
                if (durationMatch) {
                    duration = parseInt(durationMatch[1]) * 3600 + parseInt(durationMatch[2]) * 60 + parseInt(durationMatch[3]);
                }
                console.log('视频时长:', duration, '秒');
                
                // 截取最后一帧
                const extractFfmpeg = spawn(FFMPEG_PATH, [
                    '-ss', Math.max(0, duration - 0.01).toString(),
                    '-i', inputPath,
                    '-vframes', '1',
                    '-q:v', '2',
                    '-y',
                    outputPath
                ], { shell: true });
                
                let stderr = '';
                extractFfmpeg.stderr.on('data', (data) => { stderr += data.toString(); });
                extractFfmpeg.on('close', (code) => {
                    if (code !== 0) {
                        console.error('FFmpeg extract error:', stderr);
                        reject(new Error('截取帧失败: ' + stderr));
                    } else {
                        resolve();
                    }
                });
                extractFfmpeg.on('error', reject);
            });
            ffprobe.on('error', reject);
        });

        // 删除上传的原始视频
        try { fs.unlinkSync(inputPath); } catch {}

        console.log('帧截图完成:', outputPath);

        res.json({
            success: true,
            framePath: outputPath,
            frameName: outputName
        });

    } catch (error) {
        console.error('截取帧失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 下载帧截图
app.post('/api/frame-download', async (req, res) => {
    try {
        const { framePath, downloadDir: newDir } = req.body;

        if (!framePath) {
            return res.status(400).json({ success: false, error: '请提供图片路径' });
        }

        const targetDir = newDir || DOWNLOAD_DIR;

        if (!targetDir) {
            return res.status(400).json({ success: false, error: '请提供下载目录' });
        }

        // 确保目录存在
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }

        const fileName = path.basename(framePath);
        const destPath = path.join(targetDir, fileName);

        // 复制文件
        fs.copyFileSync(framePath, destPath);

        // 删除临时文件
        try { fs.unlinkSync(framePath); } catch {}

        console.log('图片已保存到:', destPath);

        res.json({
            success: true,
            downloadedTo: destPath
        });

    } catch (error) {
        console.error('保存图片失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API: 图片压缩
app.post('/api/compress', upload.single('image'), async (req, res) => {
    try {
        const file = req.file;
        const targetSizeKB = parseInt(req.body.targetSize) || 500;

        if (!file) {
            return res.status(400).json({ success: false, error: '请上传图片' });
        }

        console.log('压缩图片:', file.originalname, '目标:', targetSizeKB, 'KB');

        const inputPath = file.path;
        const outputName = `compressed_${Date.now()}.jpg`;
        const outputPath = path.join(__dirname, 'uploads', outputName);

        // 使用 Python 脚本压缩图片
        const { spawn } = require('child_process');
        const pythonArgs = [
            '-c',
            `import sys
from PIL import Image
import io

input_path = sys.argv[1]
output_path = sys.argv[2]
target_kb = int(sys.argv[3])

img = Image.open(input_path)
if img.mode != "RGB":
    img = img.convert("RGB")

quality = 95
while quality > 10:
    buffer = io.BytesIO()
    img.save(buffer, format="JPEG", quality=quality, optimize=True)
    size_kb = len(buffer.getvalue()) / 1024
    if size_kb <= target_kb or quality <= 10:
        break
    quality -= 5

img.save(output_path, format="JPEG", quality=quality, optimize=True)
print("OK")
`
        ];

        // 写入临时脚本文件更可靠
        const scriptPath = path.join(__dirname, 'compress_temp.py');
        const scriptContent = `from PIL import Image
import io
import sys

input_path = sys.argv[1]
output_path = sys.argv[2]
target_kb = int(sys.argv[3])

img = Image.open(input_path)
if img.mode != "RGB":
    img = img.convert("RGB")

quality = 95
while quality > 10:
    buffer = io.BytesIO()
    img.save(buffer, format="JPEG", quality=quality, optimize=True)
    size_kb = len(buffer.getvalue()) / 1024
    if size_kb <= target_kb or quality <= 10:
        break
    quality -= 5

img.save(output_path, format="JPEG", quality=quality, optimize=True)
print("OK")
`;
        fs.writeFileSync(scriptPath, scriptContent, 'utf-8');

        await new Promise((resolve, reject) => {
            const child = spawn('python', [scriptPath, inputPath, outputPath, targetSizeKB.toString()], { shell: true });
            let stderr = '';
            child.stderr.on('data', (data) => { stderr += data.toString(); });
            child.on('close', (code) => {
                try { fs.unlinkSync(scriptPath); } catch {}
                if (code !== 0) {
                    reject(new Error('压缩失败: ' + stderr));
                } else {
                    resolve();
                }
            });
            child.on('error', reject);
        });

        // 删除原始上传文件
        try { fs.unlinkSync(inputPath); } catch {}

        // 获取压缩后的文件大小
        const stats = fs.statSync(outputPath);
        const sizeKB = (stats.size / 1024).toFixed(1);

        console.log('压缩完成:', outputPath, sizeKB, 'KB');

        res.json({
            success: true,
            outputName: outputName,
            outputPath: outputPath,
            sizeKB: sizeKB,
            downloadUrl: `/uploads/${outputName}`
        });

    } catch (error) {
        console.error('���缩图片失败:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 启动服务器
const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(`LibTV 视频生成工具已启动`);
    console.log(`访问地址: http://localhost:${PORT}`);
    console.log(`视频将下载到: ${DOWNLOAD_DIR}`);
});

// 处理进程退出
process.on('SIGINT', () => {
    console.log('\n正在关闭服务器...');
    server.close(() => {
        console.log('服务器已关闭');
        process.exit(0);
    });
});