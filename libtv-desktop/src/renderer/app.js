// LibTV Desktop Frontend JavaScript
let selectedFiles = [];
let isGenerating = false;
let compressedFile = null;
let concatFiles = [];
let isConcat = false;
let concatOutputPath = null;
let concatOutputName = null;
let currentImageUrl = null;
let compressFiles = [];
let compressedResults = [];
let imageGenCompressFiles = [];
let imageGenCompressedResults = [];
let imageGenRefFiles = [];

// Helper to bind event safely
function bind(id, event, handler) {
    var el = document.getElementById(id);
    if (el) {
        el[event] = handler;
    }
}

function get(id) {
    return document.getElementById(id);
}

function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function escapeHtml(text) {
    var div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function printLine(text, type) {
    type = type || 'output';
    var terminal = get('terminal');
    if (!terminal) return;
    var line = document.createElement('div');
    line.className = 'line';
    line.innerHTML = '<span class="' + type + '">' + escapeHtml(text) + '</span>';
    terminal.appendChild(line);
    terminal.scrollTop = terminal.scrollHeight;
}

// 初始化
async function init() {
    console.log('LibTV Desktop: Initializing...');
    
    // 检查配置
    if (window.electronAPI) {
        const config = await window.electronAPI.getConfig();
        
        if (config && config.accessKey) {
            // 已配置，隐藏弹窗
            get('setupOverlay').classList.add('hidden');
            get('downloadDir').textContent = config.downloadDir || '默认目录';
            get('statusDownloadDir').textContent = '下载目录: ' + (config.downloadDir || '默认');
        } else {
            // 未配置，显示弹窗
            get('setupOverlay').classList.remove('hidden');
        }
    }
    
    // 绑定事件
    bindEvents();
    printLine('LibTV 桌面版已启动', 'success');
    
    // 检查环境
    if (window.electronAPI) {
        const pythonStatus = await window.electronAPI.checkPython();
        if (pythonStatus.available) {
            printLine('Python: 已就绪', 'success');
        } else {
            printLine('Python: 未找到', 'error');
        }
        
        const ffmpegStatus = await window.electronAPI.checkFFmpeg();
        if (ffmpegStatus.available) {
            printLine('FFmpeg: 已就绪', 'success');
        } else {
            printLine('FFmpeg: 未找到', 'error');
        }
    }
}

// 绑定事件
function bindEvents() {
    // 首次配置
    bind('selectDownloadDirBtn', 'onclick', async () => {
        if (window.electronAPI) {
            const dir = await window.electronAPI.selectDownloadDir();
            if (dir) {
                get('setupDownloadDir').value = dir;
            }
        }
    });
    
    bind('startAppBtn', 'onclick', async () => {
        const accessKey = get('setupAccessKey').value.trim();
        const downloadDir = get('setupDownloadDir').value.trim();
        
        if (!accessKey) {
            alert('请输入 Access Key');
            return;
        }
        
        if (window.electronAPI) {
            await window.electronAPI.saveConfig({
                accessKey: accessKey,
                downloadDir: downloadDir || null
            });
            
            get('setupOverlay').classList.add('hidden');
            get('downloadDir').textContent = downloadDir || '默认目录';
            get('statusDownloadDir').textContent = '下载目录: ' + (downloadDir || '默认');
            printLine('配置已保存', 'success');
        }
    });
    
    // 下载方式切换
    var radios = document.querySelectorAll('input[name="downloadMode"]');
    radios.forEach(function(radio) {
        radio.onchange = function() {
            var si = get('sessionInput');
            if (si) si.style.display = this.value === 'session' ? 'block' : 'none';
        };
    });
    
    // Access Key 保存
    bind('saveAccessKey', 'onclick', async function() {
        var accessKeyInput = get('accessKeyInput');
        var key = accessKeyInput ? accessKeyInput.value.trim() : '';
        if (!key) {
            var aks = get('accessKeyStatus');
            if (aks) { aks.textContent = '请输入'; aks.className = 'status error'; }
            return;
        }
        if (window.electronAPI) {
            await window.electronAPI.saveConfig({ accessKey: key });
            if (accessKeyInput) accessKeyInput.value = '';
            printLine('已保存', 'success');
        }
    });
    
    // 创建新项目
    bind('newProjectBtn', 'onclick', function() {
        printLine('创建项目...', 'info');
        fetch('/api/new-project', { method: 'POST' }).then(r => r.json()).then(function(data) {
            if (data.success) {
                printLine('完成!', 'success');
                printLine(data.projectUrl, 'result');
            }
        });
    });
    
    // ... 其他事件绑定（参考原app.js）
    // 为简化，这里先绑定最常用的功能
    
    // 文件上传
    bind('uploadArea', 'onclick', function() {
        var fi = get('fileInput');
        if (fi) fi.click();
    });
    
    bind('fileInput', 'onchange', function(e) {
        handleFiles(e.target.files);
        e.target.value = '';
    });
    
    // 视频生成
    bind('generateBtn', 'onclick', startGeneration);
    
    // 下载视频
    bind('downloadBtn', 'onclick', downloadVideo);
    
    // 时长限制
    var shortDramaMode = false;
    var normalDuration = 5;
    
    bind('shortDramaBtn', 'onclick', function() {
        var d = get('durationInput');
        if (!d) return;
        
        shortDramaMode = !shortDramaMode;
        
        if (shortDramaMode) {
            this.classList.add('active');
            this.style.background = 'linear-gradient(135deg, #6a5acd, #5a4abd)';
            d.min = 15;
            d.max = 600;
            if (parseInt(d.value) < 15) d.value = 15;
            printLine('漫剧模式已开启，时长15-600秒', 'info');
        } else {
            this.classList.remove('active');
            this.style.background = '';
            d.min = 5;
            d.max = 15;
            d.value = normalDuration < 15 ? normalDuration : 5;
            printLine('漫剧模式已关闭，时长5-15秒', 'info');
        }
    });
    
    bind('durationInput', 'onchange', function() {
        var val = parseInt(this.value);
        if (!shortDramaMode && val > 15) {
            this.value = 15;
            printLine('时长调整为15秒', 'info');
        } else if (!shortDramaMode && val < 5) {
            this.value = 5;
        }
        normalDuration = parseInt(this.value);
    });
    
    // 终端输入
    bind('terminalInput', 'keydown', function(e) {
        if (e.key === 'Enter') {
            var cmd = this.value.trim();
            if (cmd) {
                printLine(cmd, 'command');
                this.value = '';
            }
        }
    });
    
    // 图片压缩
    bind('selectCompressFileBtn', 'onclick', function() {
        var fi = get('compressFileInput');
        if (fi) fi.click();
    });
    
    // 更多功能绑定...
    console.log('LibTV: Events bound');
}

// 文件处理
function handleFiles(files) {
    for (var i = 0; i < files.length; i++) {
        var file = files[i];
        if (file.size > 200 * 1024 * 1024) {
            printLine('文件超过200MB', 'error');
            continue;
        }
        var exists = false;
        for (var j = 0; j < selectedFiles.length; j++) {
            if (selectedFiles[j].name === file.name && selectedFiles[j].size === file.size) {
                exists = true;
                break;
            }
        }
        if (!exists) selectedFiles.push(file);
    }
    renderFileList();
    printLine('已添加 ' + files.length + ' 个文件', 'info');
}

function renderFileList() {
    var fl = get('fileList');
    if (!fl) return;
    if (selectedFiles.length === 0) {
        fl.innerHTML = '';
        return;
    }
    var html = '';
    for (var i = 0; i < selectedFiles.length; i++) {
        var file = selectedFiles[i];
        var icon = file.type.indexOf('video') === 0 ? '🎬' : '🖼️';
        html += '<div class="file-item"><span>' + icon + '</span><span class="name">' + file.name + ' (' + formatFileSize(file.size) + ')</span><button class="btn-remove" onclick="removeFile(' + i + ')">×</button></div>';
    }
    fl.innerHTML = html;
}

function removeFile(index) {
    var removed = selectedFiles.splice(index, 1);
    printLine('移除: ' + removed[0].name, 'info');
    renderFileList();
}

// 生成视频
function startGeneration() {
    var prompt = get('promptInput').value.trim();
    if (!prompt) {
        printLine('请输入视频描述', 'error');
        return;
    }
    
    printLine('开始生成...', 'info');
    
    var model = get('modelSelect') ? get('modelSelect').value : '';
    var duration = get('durationInput') ? get('durationInput').value : '5';
    var resolution = get('resolutionSelect') ? get('resolutionSelect').value : '';
    var quality = get('qualitySelect') ? get('qualitySelect').value : '';
    var isShortDrama = get('shortDramaBtn') ? get('shortDramaBtn').classList.contains('active') : false;
    
    var formData = new FormData();
    formData.append('prompt', prompt);
    formData.append('duration', duration);
    if (model) formData.append('model', model);
    if (resolution) formData.append('resolution', resolution);
    if (quality) formData.append('quality', quality);
    formData.append('isShortDrama', isShortDrama);
    
    selectedFiles.forEach(function(file) {
        formData.append('files', file);
    });
    
    fetch('/openapi/session', {
        method: 'POST',
        body: formData
    }).then(r => r.json()).then(function(data) {
        if (data.success) {
            printLine('会话创建成功: ' + data.sessionId, 'success');
            printLine('项目地址: ' + data.projectUrl, 'info');
            printLine('请等待视频生成完成后下载', 'info');
        } else {
            printLine('生成失败: ' + data.error, 'error');
        }
    }).catch(function(e) {
        printLine('请求失败: ' + e.message, 'error');
    });
}

// 下载视频
function downloadVideo() {
    var sessionIdInput = get('sessionIdInput');
    var sessionId = sessionIdInput ? sessionIdInput.value.trim() : '';
    
    var mode = document.querySelector('input[name="downloadMode"]:checked').value;
    
    if (mode === 'session' && !sessionId) {
        printLine('请输入Session ID', 'error');
        return;
    }
    
    printLine('下载中...', 'info');
    fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            sessionId: mode === 'session' ? sessionId : null,
            useLatest: mode === 'latest'
        })
    }).then(r => r.json()).then(function(data) {
        if (data.success) {
            printLine('完成!', 'success');
            printLine('Session: ' + data.sessionId, 'info');
            printLine('目录: ' + data.outputDir, 'info');
            if (data.downloadedFiles) {
                data.downloadedFiles.forEach(function(f) {
                    printLine(f, 'result');
                });
            }
        } else {
            printLine(data.error || '失败', 'error');
        }
    }).catch(function(e) {
        printLine('失败: ' + e.message, 'error');
    });
}

// 启动
document.addEventListener('DOMContentLoaded', init);