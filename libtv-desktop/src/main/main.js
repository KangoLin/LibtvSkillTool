const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// 全局变量
let mainWindow = null;
let serverProcess = null;
let config = null;

// 配置路径
const CONFIG_FILE = path.join(app.getPath('userData'), 'config.json');
const DEFAULT_DOWNLOAD_DIR = path.join(app.getPath('downloads'), 'libtv-results');

// 加载配置
function loadConfig() {
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
        }
    } catch (e) {
        console.error('加载配置失败:', e);
    }
    return {
        accessKey: '',
        downloadDir: DEFAULT_DOWNLOAD_DIR,
        latestSessionId: null
    };
}

// 保存配置
function saveConfig(cfg) {
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
    } catch (e) {
        console.error('保存配置失败:', e);
    }
}

// 初始化目录
function initDirectories() {
    const dirs = [
        config.downloadDir,
        path.join(app.getPath('userData'), 'uploads')
    ];
    dirs.forEach(dir => {
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    });
}

// 获取Python路径
function getPythonPath() {
    const pythonDir = path.join(__dirname, '../python');
    
    // 检查是否有内置Python
    const possiblePaths = [
        path.join(pythonDir, 'python.exe'),
        path.join(pythonDir, 'python3.exe'),
        'python' // 系统Python
    ];
    
    for (const p of possiblePaths) {
        if (p === 'python' || fs.existsSync(p)) {
            return p;
        }
    }
    return 'python';
}

// 获取FFmpeg路径
function getFFmpegPath() {
    const ffmpegDir = path.join(__dirname, '../ffmpeg');
    const possiblePaths = [
        path.join(ffmpegDir, 'ffmpeg.exe'),
        path.join(ffmpegDir, 'bin', 'ffmpeg.exe'),
        'ffmpeg' // 系统PATH
    ];

    for (const p of possiblePaths) {
        if (p === 'ffmpeg' || fs.existsSync(p)) {
            return p;
        }
    }
    return 'ffmpeg';
}

// 检查FFmpeg是否可用
function checkFFmpegAvailable() {
    const ffmpegDir = path.join(__dirname, '../ffmpeg');
    const possiblePaths = [
        path.join(ffmpegDir, 'ffmpeg.exe'),
        path.join(ffmpegDir, 'bin', 'ffmpeg.exe'),
        'ffmpeg'
    ];

    for (const p of possiblePaths) {
        if (p === 'ffmpeg') {
            // 检查系统PATH
            try {
                const result = require('child_process').spawnSync(p, ['-version'], { timeout: 3000 });
                if (result.status === 0) return true;
            } catch {}
        } else if (fs.existsSync(p)) {
            return true;
        }
    }
    return false;
}

// 启动Express服务器
function startServer() {
    return new Promise((resolve, reject) => {
        const serverPath = path.join(__dirname, 'server.js');
        
        // 设置环境变量
        const env = {
            ...process.env,
            ELECTRON: 'true',
            PYTHON_PATH: getPythonPath(),
            FFMPEG_PATH: getFFmpegPath(),
            USER_DATA_PATH: app.getPath('userData'),
            DOWNLOAD_DIR: config.downloadDir
        };
        
        serverProcess = spawn('node', [serverPath], {
            env: env,
            stdio: ['ignore', 'pipe', 'pipe']
        });
        
        serverProcess.stdout.on('data', (data) => {
            console.log('[Server]', data.toString());
            if (mainWindow && data.toString().includes('LibTV 视频生成工具已启动')) {
                mainWindow.webContents.send('server-ready');
            }
        });
        
        serverProcess.stderr.on('data', (data) => {
            console.error('[Server Error]', data.toString());
        });
        
        serverProcess.on('error', (err) => {
            console.error('服务器启动失败:', err);
            reject(err);
        });
        
        // 等待服务器启动
        setTimeout(() => {
            resolve();
        }, 2000);
    });
}

// 停止服务器
function stopServer() {
    if (serverProcess) {
        serverProcess.kill();
        serverProcess = null;
    }
}

// 创建主窗口
function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 1000,
        minHeight: 700,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        },
        icon: path.join(__dirname, '../build/icon.ico'),
        show: false
    });
    
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
    
    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });
    
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
    
    // 禁用右键菜单
    mainWindow.webContents.on('context-menu', (e) => {
        e.preventDefault();
    });
}

// IPC 处理器
function setupIPC() {
    // 获取配置
    ipcMain.handle('get-config', () => {
        return config;
    });
    
    // 保存配置
    ipcMain.handle('save-config', (event, newConfig) => {
        config = { ...config, ...newConfig };
        saveConfig(config);
        
        // 如果下载目录改变，重建目录
        if (newConfig.downloadDir) {
            initDirectories();
        }
        
        return { success: true };
    });
    
    // 选择下载目录
    ipcMain.handle('select-download-dir', async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
            properties: ['openDirectory']
        });
        
        if (!result.canceled && result.filePaths.length > 0) {
            const dir = result.filePaths[0];
            config.downloadDir = dir;
            saveConfig(config);
            initDirectories();
            return dir;
        }
        return null;
    });
    
    // 获取端口（由服务器分配，这里简单处理）
    ipcMain.handle('get-server-port', () => {
        return 3000;
    });
    
    // 检查Python是否可用
    ipcMain.handle('check-python', async () => {
        try {
            const pythonPath = getPythonPath();
            const result = await new Promise((resolve, reject) => {
                const proc = spawn(pythonPath, ['--version'], { shell: true });
                proc.on('close', (code) => {
                    resolve(code === 0);
                });
                proc.on('error', () => reject());
                setTimeout(() => reject(), 3000);
            });
            return { available: result, path: pythonPath };
        } catch (e) {
            return { available: false, path: getPythonPath() };
        }
    });
    
    // 检查FFmpeg是否可用
    ipcMain.handle('check-ffmpeg', async () => {
        try {
            const ffmpegPath = getFFmpegPath();
            const result = await new Promise((resolve, reject) => {
                const proc = spawn(ffmpegPath, ['-version'], { shell: true });
                proc.on('close', (code) => {
                    resolve(code === 0);
                });
                proc.on('error', () => reject());
                setTimeout(() => reject(), 3000);
            });
            return { available: result, path: ffmpegPath };
        } catch (e) {
            return { available: false, path: getFFmpegPath() };
        }
    });
}

// 应用就绪
app.whenReady().then(async () => {
    console.log('LibTV Desktop 启动中...');
    
    // 加载配置
    config = loadConfig();
    
    // 首次使用检查
    if (!config.accessKey) {
        console.log('首次启动，等待配置...');
    }
    
    // 初始化目录
    initDirectories();
    
    // 设置IPC
    setupIPC();
    
    // 启动服务器
    try {
        await startServer();
        console.log('服务器已启动');
    } catch (e) {
        console.error('服务器启动失败:', e);
    }
    
    // 创建窗口
    createWindow();
    
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// 窗口全部关闭
app.on('window-all-closed', () => {
    stopServer();
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// 退出前清理
app.on('before-quit', () => {
    stopServer();
});