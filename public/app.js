// LibTV Frontend JavaScript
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

// Helper to bind event safely
function bind(id, event, handler) {
    var el = document.getElementById(id);
    if (el) {
        el[event] = handler;
    }
}

// Helper to get element
function get(id) {
    return document.getElementById(id);
}

// Initialize
function init() {
    console.log('LibTV: Initializing...');
    
    fetch('/api/status').then(r => r.json()).then(data => {
        if (data.downloadDir) {
            var dd = get('downloadDir');
            if (dd) dd.textContent = data.downloadDir;
            var ddi = get('downloadDirInput');
            if (ddi) ddi.value = data.downloadDir;
            var sb = document.querySelector('.status-bar span:last-child');
            if (sb) sb.textContent = '下载目录: ' + data.downloadDir;
        }
        if (data.latestSessionId) {
            printLine('最近会话: ' + data.latestSessionId, 'info');
        }
    }).catch(e => {
        printLine('获取状态失败: ' + e.message, 'error');
    });
    
    fetch('/api/config').then(r => r.json()).then(data => {
        if (data.hasAccessKey) {
            var aks = get('accessKeyStatus');
            if (aks) {
                aks.textContent = '当前: ' + data.accessKey;
                aks.className = 'status success';
            }
        }
    });
    
    bindEvents();
    printLine('系统初始化完成', 'success');
    printLine('输入 help 查看可用命令', 'info');
}

// Bind all events
function bindEvents() {
    console.log('LibTV: Binding events...');
    
    // 视频生成 - 选择文件
    bind('selectFileBtn', 'onclick', function() {
        var fi = get('fileInput');
        if (fi) fi.click();
    });
    
    bind('fileInput', 'onchange', function(e) {
        handleFiles(e.target.files);
        e.target.value = '';
    });
    
    // 视频生成 - 开始生成
    bind('generateBtn', 'onclick', startGeneration);
    
// 视频生成 - 时长限制（漫剧模式）
    var shortDramaMode = false;
    var normalDuration = 5;
    
    bind('shortDramaBtn', 'onclick', function() {
        var d = get('durationInput');
        if (!d) return;
        
        shortDramaMode = !shortDramaMode;
        
        if (shortDramaMode) {
            // 进入漫剧模式
            this.classList.add('active');
            this.style.background = 'linear-gradient(135deg, #6a5acd, #5a4abd)';
            d.min = 15;
            d.max = 600;
            // 如果当前值小于15，恢复到15
            if (parseInt(d.value) < 15) d.value = 15;
            printLine('漫剧模式已开启，时长15-600秒', 'info');
        } else {
            // 退出漫剧模式
            this.classList.remove('active');
            this.style.background = '';
            d.min = 5;
            d.max = 15;
            // 恢复默认时长5s（如果原本就小于15s则保持）
            d.value = normalDuration < 15 ? normalDuration : 5;
            printLine('漫剧模式已关闭，时长5-15秒', 'info');
        }
    });
    
    // 初始设置时长限制
    var d = get('durationInput');
    if (d) {
        d.min = 5;
        d.max = 15;
        normalDuration = parseInt(d.value) || 5;
    }
    
    // 监听时长输入变化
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
    
    // 初始设置时长限制
    var d = get('durationInput');
    if (d) {
        d.min = 5;
        d.max = 15;
    }
    
    // 新建项目
    bind('newProjectBtn', 'onclick', createNewProject);
    
    // 保存 Access Key
    bind('saveAccessKey', 'onclick', saveAccessKey);
    bind('accessKeyInput', 'onkeydown', function(e) {
        if (e.key === 'Enter') saveAccessKey();
    });
    
    // 终端输入
    bind('terminalInput', 'onkeydown', function(e) {
        if (e.key === 'Enter' && this.value.trim()) {
            executeCommand(this.value.trim());
            this.value = '';
        }
    });
    
    // 下载视频
    bind('downloadBtn', 'onclick', downloadVideo);
    
    // 下载目录
    bind('downloadDirInput', 'onchange', function() {
        var dir = this.value.trim();
        if (!dir) return;
        fetch('/api/download-dir', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ downloadDir: dir })
        }).then(r => r.json()).then(data => {
            if (data.success) {
                var dd = get('downloadDir');
                if (dd) dd.textContent = dir;
                printLine('已更新下载目录', 'success');
            }
        });
    });
    
    // 下载模式
    var radios = document.querySelectorAll('input[name="downloadMode"]');
    radios.forEach(function(radio) {
        radio.onchange = function() {
            var si = get('sessionInput');
            if (si) si.style.display = this.value === 'session' ? 'block' : 'none';
        };
    });
    
    // 参考图生图 - 选择参考图（支持多图）
    var imageGenRefFiles = [];
    bind('selectImageGenRefBtn', 'onclick', function() {
        var fi = get('imageGenFileInput');
        if (fi) fi.click();
    });
    
    bind('imageGenFileInput', 'onchange', function(e) {
        if (e.target.files.length > 0) {
            // 追加新文件，而不是清空
            for (var i = 0; i < e.target.files.length; i++) {
                var file = e.target.files[i];
                if (file.type.indexOf('image') === 0 || file.name.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
                    // 检查是否已存在
                    var exists = false;
                    for (var j = 0; j < imageGenRefFiles.length; j++) {
                        if (imageGenRefFiles[j].name === file.name && imageGenRefFiles[j].size === file.size) {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) imageGenRefFiles.push(file);
                }
            }
            
            renderAllImageGenRefs();
            printLine('已选择 ' + imageGenRefFiles.length + ' 张参考图', 'info');
        }
    });
    
window.removeImageGenRef = function(index) {
        var removed = imageGenRefFiles.splice(index, 1);
        printLine('移除: ' + removed[0].name, 'info');
        
        // 重新显示文件列表和预览（只显示预览，不显示名字）
        var fileListDiv = get('imageGenFileList');
        if (fileListDiv) {
            if (imageGenRefFiles.length === 0) {
                fileListDiv.innerHTML = '';
                fileListDiv.style.display = 'none';
                // 重置按钮文字
                var selectBtn = get('selectImageGenRefBtn');
                if (selectBtn) selectBtn.textContent = '📂 选择参考图';
                // 清除文件输入以便可以重新选择相同文件
                var fi = get('imageGenFileInput');
                if (fi) fi.value = '';
            } else {
                renderAllImageGenRefs();
            }
        }
    };
    
    // 参考图生图 - 生成
    bind('imageGenBtn', 'onclick', function() {
        var prompt = get('imageGenPrompt').value.trim();
        var model = get('imageGenModel').value;
        
        // 使用第一张作为参考图
        if (imageGenRefFiles.length === 0) {
            printLine('请选择参考图', 'error');
            return;
        }
        if (!prompt) {
            printLine('请输入图片描述', 'error');
            return;
        }
        
        doImageGen(imageGenRefFiles[0], prompt, model);
    });
    
    function doImageGen(file, prompt, model, btn) {
        if (!btn) btn = get('imageGenBtn');
        if (btn) btn.disabled = true;
        
        printLine('正在生成图片...' + (model ? ' (' + model + ')' : ''), 'info');
        
        var formData = new FormData();
        formData.append('reference', file);
        formData.append('prompt', prompt);
        if (model) formData.append('model', model);
        
        fetch('/api/image-gen', {
            method: 'POST',
            body: formData
        }).then(r => r.json()).then(data => {
            if (btn) btn.disabled = false;
            if (data.success && data.imageUrls && data.imageUrls.length > 0) {
                currentImageUrl = data.imageUrls[0];
                var img = get('imageGenResultImg');
                if (img) img.src = currentImageUrl;
                var result = get('imageGenResult');
                if (result) result.style.display = 'block';
                printLine('图片生成完成', 'success');
            } else if (data.status === 'timeout') {
                printLine('图片生成时间较长，请稍后查看项目画布', 'info');
            } else {
                printLine('生成失败: ' + data.error, 'error');
            }
        }).catch(function(err) {
            if (btn) btn.disabled = false;
            printLine('生成失败: ' + err.message, 'error');
        });
    }
    
    // 参考图生图 - 下载
    bind('imageGenDownloadBtn', 'onclick', function() {
        if (!currentImageUrl) return;
        var dir = get('imageGenDownloadDir').value.trim();
        fetch('/api/download-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: currentImageUrl, downloadDir: dir })
        }).then(r => r.json()).then(data => {
            if (data.success) {
                printLine('图片已保存到: ' + data.downloadedTo, 'success');
            } else {
                printLine('保存失败: ' + data.error, 'error');
            }
        });
    });
    
    // 参考图生图 - 图片压缩选择
    bind('selectImageGenCompressBtn', 'onclick', function() {
        var fi = get('imageGenCompressFileInput');
        if (fi) fi.click();
    });
    
    var imageGenCompressFiles = [];
    bind('imageGenCompressFileInput', 'onchange', function(e) {
        if (e.target.files.length > 0) {
            for (var i = 0; i < e.target.files.length; i++) {
                var file = e.target.files[i];
                if (file.type.indexOf('image') === 0 || file.name.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
                    var exists = false;
                    for (var j = 0; j < imageGenCompressFiles.length; j++) {
                        if (imageGenCompressFiles[j].name === file.name && imageGenCompressFiles[j].size === file.size) {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) imageGenCompressFiles.push(file);
                }
            }
            
            renderImageGenCompressFileList();
            printLine('已选择 ' + imageGenCompressFiles.length + ' 张图片', 'info');
            var btn = get('compressImageGenBtn');
            if (btn) btn.disabled = imageGenCompressFiles.length === 0;
        }
    });
    
    function renderImageGenCompressFileList() {
        var resultDiv = get('imageGenCompressResult');
        if (!resultDiv) return;
        
        if (imageGenCompressFiles.length === 0) {
            resultDiv.innerHTML = '';
            resultDiv.style.display = 'none';
            return;
        }
        
        var html = '<div class="compress-file-list">';
        for (var i = 0; i < imageGenCompressFiles.length; i++) {
            var f = imageGenCompressFiles[i];
            html += '<div class="file-item" style="padding:6px 10px;"><span>🖼️</span><span class="name">' + f.name + ' (' + formatFileSize(f.size) + ')</span><button onclick="removeImageGenCompressFile(' + i + ')" style="background:none;border:none;color:#f44747;cursor:pointer;">×</button></div>';
        }
        html += '</div>';
        resultDiv.innerHTML = html;
        resultDiv.style.display = 'block';
    }
    
window.removeImageGenCompressFile = function(index) {
        var removed = imageGenCompressFiles.splice(index, 1);
        printLine('移除: ' + removed[0].name, 'info');
        renderImageGenCompressFileList();
        var btn = get('compressImageGenBtn');
        if (btn) btn.disabled = imageGenCompressFiles.length === 0;
        
        // 清除文件输入，以便可以重新选择相同文件
        var fi = get('imageGenCompressFileInput');
        if (fi) fi.value = '';
    };
    
    // 参考图生图 - 图片压缩选择后清除输入（仅在onchange中）
    // 原有的 bind 保持不变，onchange 中已清除
    bind('imageGenCompressFileInput', 'onchange', function(e) {
        // 清除之前先保存新选择的文件
        if (e.target.files.length > 0) {
            for (var i = 0; i < e.target.files.length; i++) {
                var file = e.target.files[i];
                if (file.type.indexOf('image') === 0 || file.name.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
                    var exists = false;
                    for (var j = 0; j < imageGenCompressFiles.length; j++) {
                        if (imageGenCompressFiles[j].name === file.name && imageGenCompressFiles[j].size === file.size) {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) imageGenCompressFiles.push(file);
                }
            }
            
            renderImageGenCompressFileList();
            printLine('已选择 ' + imageGenCompressFiles.length + ' 张图片', 'info');
            var btn = get('compressImageGenBtn');
            if (btn) btn.disabled = imageGenCompressFiles.length === 0;
        }
        // 清除输入以便重复选择相同文件
        e.target.value = '';
    });
    
    // 参考图生图 - 压缩按钮
    bind('compressImageGenBtn', 'onclick', function() {
        if (imageGenCompressFiles.length === 0) {
            printLine('请先选择图片', 'error');
            return;
        }
        
        var sizeInput = get('imageGenCompressSize');
        var targetSize = sizeInput ? parseInt(sizeInput.value) : 500;
        
        printLine('压缩 ' + imageGenCompressFiles.length + ' 张图片...', 'info');
        var btn = get('compressImageGenBtn');
        if (btn) btn.disabled = true;
        
        imageGenCompressedResults = [];
        
        function compressNext(index) {
            if (index >= imageGenCompressFiles.length) {
                printLine('压缩完成 ' + imageGenCompressedResults.length + ' 张', 'success');
                if (btn) btn.disabled = false;
                
                // 启用用作参考按钮
                var ucb = get('useImageGenCompressedBtn');
                if (ucb) ucb.disabled = imageGenCompressedResults.length === 0;
                
                // 显示压缩结果预览
                var resultDiv = get('imageGenCompressResult');
                if (resultDiv && imageGenCompressedResults.length > 0) {
                    var html = '<div style="margin-top:8px;">';
                    for (var i = 0; i < imageGenCompressedResults.length; i++) {
                        var r = imageGenCompressedResults[i];
                        html += '<div style="display:inline-block;margin:3px;text-align:center;"><img src="' + r.downloadUrl + '?t=' + Date.now() + '" style="max-width:60px;max-height:60px;border-radius:6px;border:1px solid var(--accent-cyan);"><div style="font-size:9px;color:#808080;">' + r.sizeKB + ' KB</div></div>';
                    }
                    html += '</div>';
                    resultDiv.innerHTML += html;
                }
                return;
            }
            
            var file = imageGenCompressFiles[index];
            var formData = new FormData();
            formData.append('image', file);
            formData.append('targetSize', targetSize);
            
            fetch('/api/compress', { method: 'POST', body: formData }).then(r => r.json()).then(function(data) {
                if (data.success) {
                    imageGenCompressedResults.push(data);
                    printLine('压缩完成: ' + file.name + ' -> ' + data.sizeKB + 'KB', 'success');
                } else {
                    printLine('压缩失败: ' + file.name, 'error');
                }
                compressNext(index + 1);
            }).catch(function(err) {
                printLine('压缩失败: ' + err.message, 'error');
                compressNext(index + 1);
            });
        }
        
        compressNext(0);
    });
    
// 参考图生图 - 压缩后用作参考
    bind('useImageGenCompressedBtn', 'onclick', function() {
        if (imageGenCompressedResults.length === 0) {
            printLine('无压缩文件', 'error');
            return;
        }
        
        printLine('使用 ' + imageGenCompressedResults.length + ' 个压缩文件作为参考图...', 'info');
        
        // 将压缩结果添加到imageGenRefFiles中
        var count = 0;
        function addNext(index) {
            if (index >= imageGenCompressedResults.length) {
                printLine('已添加 ' + count + ' 个压缩图为参考', 'success');
                // 重新渲染所有参考图预览
                renderAllImageGenRefs();
                return;
            }
            
            var r = imageGenCompressedResults[index];
            fetch(r.downloadUrl).then(function(res) { return res.blob(); }).then(function(blob) {
                var fileName = 'compressed_ref_' + Date.now() + '_' + index + '.jpg';
                var file = new File([blob], fileName, { type: 'image/jpeg' });
                // 标记为压缩图
                file._isCompressed = true;
                file._compressedSize = r.sizeKB + ' KB';
                file._downloadUrl = r.downloadUrl;
                imageGenRefFiles.push(file);
                count++;
                addNext(index + 1);
            }).catch(function(err) {
                printLine('添加失败: ' + err.message, 'error');
                addNext(index + 1);
            });
        }
        
        addNext(0);
    });
    
    // 渲染所有参考图（上传的图片 + 压缩的图片）- 按顺序从左到右
    function renderAllImageGenRefs() {
        var fileListDiv = get('imageGenFileList');
        if (!fileListDiv) return;
        
        if (imageGenRefFiles.length === 0) {
            fileListDiv.innerHTML = '';
            fileListDiv.style.display = 'none';
            // 重置按钮
            var selectBtn = get('selectImageGenRefBtn');
            if (selectBtn) selectBtn.textContent = '📂 选择参考图';
            return;
        }
        
        // 先显示空的容器
        fileListDiv.innerHTML = '<div style="margin-top:6px;"></div>';
        var container = fileListDiv.firstChild;
        
        // 更新按钮
        var selectBtn = get('selectImageGenRefBtn');
        if (selectBtn) selectBtn.textContent = '✅ 已选择 ' + imageGenRefFiles.length + ' 张参考图';
        
        // 依次渲染每张图片（保持顺序）
        function renderNext(index) {
            if (index >= imageGenRefFiles.length) return;
            
            var f = imageGenRefFiles[index];
            var isCompressed = f._isCompressed;
            var sizeStr = isCompressed ? f._compressedSize : formatFileSize(f.size);
            var borderColor = isCompressed ? 'var(--accent-cyan)' : 'var(--border-color)';
            
            if (isCompressed) {
                // 压缩图片直接显示
                var div = document.createElement('div');
                div.style.display = 'inline-block';
                div.style.margin = '3px';
                div.style.textAlign = 'center';
                div.style.position = 'relative';
                div.style.verticalAlign = 'top';
                
                var img = document.createElement('img');
                img.src = f._downloadUrl + '?t=' + Date.now();
                img.style.maxWidth = '60px';
                img.style.maxHeight = '60px';
                img.style.borderRadius = '6px';
                img.style.border = '1px solid ' + borderColor;
                img.style.display = 'block';
                
                var sizeDiv = document.createElement('div');
                sizeDiv.style.fontSize = '9px';
                sizeDiv.style.color = '#808080';
                sizeDiv.style.marginTop = '2px';
                sizeDiv.textContent = sizeStr;
                
                var removeBtn = document.createElement('button');
                removeBtn.textContent = '×';
                removeBtn.style.position = 'absolute';
                removeBtn.style.top = '-5px';
                removeBtn.style.right = '-5px';
                removeBtn.style.background = 'red';
                removeBtn.style.color = 'white';
                removeBtn.style.border = 'none';
                removeBtn.style.borderRadius = '50%';
                removeBtn.style.width = '16px';
                removeBtn.style.height = '16px';
                removeBtn.style.fontSize = '10px';
                removeBtn.style.cursor = 'pointer';
                removeBtn.style.lineHeight = '14px';
                removeBtn.onclick = function() { removeImageGenRef(index); };
                
                div.appendChild(img);
                div.appendChild(sizeDiv);
                div.appendChild(removeBtn);
                container.appendChild(div);
                
                renderNext(index + 1);
            } else {
                // 普通上传图片需要读取
                var reader = new FileReader();
                reader.onload = function(evt) {
                    var div = document.createElement('div');
                    div.style.display = 'inline-block';
                    div.style.margin = '3px';
                    div.style.textAlign = 'center';
                    div.style.position = 'relative';
                    div.style.verticalAlign = 'top';
                    
                    var img = document.createElement('img');
                    img.src = evt.target.result;
                    img.style.maxWidth = '60px';
                    img.style.maxHeight = '60px';
                    img.style.borderRadius = '6px';
                    img.style.border = '1px solid ' + borderColor;
                    img.style.display = 'block';
                    
                    var sizeDiv = document.createElement('div');
                    sizeDiv.style.fontSize = '9px';
                    sizeDiv.style.color = '#808080';
                    sizeDiv.style.marginTop = '2px';
                    sizeDiv.textContent = sizeStr;
                    
                    var removeBtn = document.createElement('button');
                    removeBtn.textContent = '×';
                    removeBtn.style.position = 'absolute';
                    removeBtn.style.top = '-5px';
                    removeBtn.style.right = '-5px';
                    removeBtn.style.background = 'red';
                    removeBtn.style.color = 'white';
                    removeBtn.style.border = 'none';
                    removeBtn.style.borderRadius = '50%';
                    removeBtn.style.width = '16px';
                    removeBtn.style.height = '16px';
                    removeBtn.style.fontSize = '10px';
                    removeBtn.style.cursor = 'pointer';
                    removeBtn.style.lineHeight = '14px';
                    removeBtn.onclick = function() { removeImageGenRef(index); };
                    
                    div.appendChild(img);
                    div.appendChild(sizeDiv);
                    div.appendChild(removeBtn);
                    container.appendChild(div);
                    
                    renderNext(index + 1);
                };
                reader.readAsDataURL(f);
            }
        }
        
        renderNext(0);
        fileListDiv.style.display = 'block';
    }
    
    // 视频拼接 - 拼接
    bind('concatBtn', 'onclick', concatVideos);
    
    // 视频拼接 - 下载
    bind('concatDownloadBtn', 'onclick', downloadConcatVideo);
    
    // 截取尾帧 - 选择视频
    bind('selectExtractVideoBtn', 'onclick', function() {
        var fi = get('extractFrameInput');
        if (fi) fi.click();
    });
    
    bind('extractFrameInput', 'onchange', function(e) {
        if (e.target.files.length > 0) {
            var btn = get('extractFrameBtn');
            if (btn) btn.disabled = false;
            printLine('已选择: ' + e.target.files[0].name, 'info');
            
            // 预览上传的视频
            var videoUrl = URL.createObjectURL(e.target.files[0]);
            var pv = get('extractInputVideo');
            var pvc = get('extractVideoPreview');
            if (pv && pvc) {
                pv.src = videoUrl;
                pvc.style.display = 'block';
            }
        }
    });
    
    // 截取尾帧 - 提取
    bind('extractFrameBtn', 'onclick', function() {
        var file = get('extractFrameInput').files[0];
        if (!file) return;
        
        printLine('正在截取视频最后一帧...', 'info');
        var btn = get('extractFrameBtn');
        if (btn) btn.disabled = true;
        
        var formData = new FormData();
        formData.append('video', file);
        
        fetch('/api/extract-frame', {
            method: 'POST',
            body: formData
        }).then(function(r) {
            return r.json().then(function(data) {
                if (!r.ok) {
                    // 即使HTTP错误也尝试处理
                    throw new Error(data.error || 'HTTP ' + r.status);
                }
                return data;
            });
        }).then(function(data) {
            if (btn) btn.disabled = false;
            if (data.success || data.framePath || data.frameName) {
                var img = get('extractFrameImg');
                if (img) img.src = '/uploads/' + data.frameName;
                var preview = get('extractPreview');
                if (preview) preview.style.display = 'block';
                window.currentFramePath = data.framePath;
                printLine('帧截图完成', 'success');
                
                // 启用下载按钮
                var dbtn = get('downloadFrameBtn');
                if (dbtn) dbtn.disabled = false;
                
                // 设置默认下载路径
                var dird = get('extractFrameDownloadDir');
                if (dird && !dird.value) {
                    var ddi = get('downloadDir');
                    if (ddi) dird.value = ddi.textContent;
                }
            } else {
                printLine('截取失败: ' + (data.error || '未知错误'), 'error');
            }
        }).catch(function(err) {
            if (btn) btn.disabled = false;
            printLine('截取失败: ' + err.message, 'error');
        });
    });
    
    // 截取尾帧 - 下载
    bind('downloadFrameBtn', 'onclick', function() {
        if (!window.currentFramePath) return;
        var dir = get('extractFrameDownloadDir').value.trim() || (get('downloadDirInput') ? get('downloadDirInput').value : '');
        fetch('/api/frame-download', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ framePath: window.currentFramePath, downloadDir: dir })
        }).then(r => r.json()).then(data => {
            if (data.success) {
                printLine('图片已保存到: ' + data.downloadedTo, 'success');
            } else {
                printLine('保存失败: ' + data.error, 'error');
            }
        });
    });
    
    // 文件拖放区域 - 上传
    bind('uploadArea', 'onclick', function() {
        var fi = get('fileInput');
        if (fi) fi.click();
    });
    
    // 视频拼接 - 点击区域选择文件
    bind('concatArea', 'onclick', function() {
        var fi = get('concatFileInput');
        if (fi) fi.click();
    });
    
    // 视频拼接 - 文件变化
    bind('concatFileInput', 'onchange', function(e) {
        handleConcatFiles(e.target.files);
        e.target.value = '';
    });
    
    // 图片压缩 - 选择文件
    bind('selectCompressFileBtn', 'onclick', function() {
        var fi = get('compressFileInput');
        if (fi) fi.click();
    });
    
    bind('compressFileInput', 'onchange', function(e) {
        if (e.target.files.length > 0) {
            for (var i = 0; i < e.target.files.length; i++) {
                var file = e.target.files[i];
                if (file.type.indexOf('image') === 0 || file.name.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
                    var exists = false;
                    for (var j = 0; j < compressFiles.length; j++) {
                        if (compressFiles[j].name === file.name && compressFiles[j].size === file.size) {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) compressFiles.push(file);
                }
            }
            renderCompressFileList();
            printLine('已选择 ' + compressFiles.length + ' 张图片', 'info');
        }
    });
    
    function renderCompressFileList() {
        var cfl = get('compressFileList');
        var cb = get('compressBtn');
        if (!cfl) return;
        
        if (compressFiles.length === 0) {
            cfl.innerHTML = '';
            cfl.style.display = 'none';
            if (cb) cb.disabled = true;
            return;
        }
        
        if (cb) cb.disabled = false;
        cfl.style.display = 'block';
        
        var html = '';
        for (var i = 0; i < compressFiles.length; i++) {
            var file = compressFiles[i];
            html += '<div class="file-item"><span>🖼️</span><span class="name">' + file.name + ' (' + formatFileSize(file.size) + ')</span><button class="btn-remove" onclick="removeCompressFile(' + i + ')">×</button></div>';
        }
        cfl.innerHTML = html;
    }
    
    window.removeCompressFile = function(index) {
        var removed = compressFiles.splice(index, 1);
        printLine('移除: ' + removed[0].name, 'info');
        renderCompressFileList();
    };
    
    // 图片压缩 - 压缩按钮
    bind('compressBtn', 'onclick', function() {
        if (compressFiles.length === 0) {
            printLine('请先选择图片', 'error');
            return;
        }
        
        var sizeInput = get('compressSize');
        var targetSize = sizeInput ? parseInt(sizeInput.value) : 500;
        
        printLine('压缩 ' + compressFiles.length + ' 张图片到 ' + targetSize + 'KB...', 'info');
        var btn = get('compressBtn');
        if (btn) btn.disabled = true;
        
        compressedResults = [];
        
        var count = 0;
        var total = compressFiles.length;
        
        function compressNext(index) {
            if (index >= total) {
                printLine('全部压缩完成 (' + compressedResults.length + ' 张)', 'success');
                if (btn) btn.disabled = false;
                
                // 显示所有压缩结果预览
                renderCompressedResults();
                
                // 启用"用作参考"按钮
                var ucb = get('useCompressedBtn');
                if (ucb) ucb.disabled = false;
                return;
            }
            
            var file = compressFiles[index];
            var formData = new FormData();
            formData.append('image', file);
            formData.append('targetSize', targetSize);
            
            fetch('/api/compress', {
                method: 'POST',
                body: formData
            }).then(function(r) { return r.json(); }).then(function(data) {
                if (data.success) {
                    compressedResults.push(data);
                    printLine('压缩完成: ' + file.name + ' -> ' + data.sizeKB + 'KB', 'success');
                } else {
                    printLine('压缩失败: ' + file.name, 'error');
                }
                compressNext(index + 1);
            }).catch(function(err) {
                printLine('压缩失败: ' + file.name + ' - ' + err.message, 'error');
                compressNext(index + 1);
            });
        }
        
        compressNext(0);
    });
    
    function renderCompressedResults() {
        var rp = get('compressResult');
        if (!rp) return;
        
        if (compressedResults.length === 0) {
            rp.innerHTML = '';
            rp.style.display = 'none';
            return;
        }
        
        // 创建多图预览
        var html = '';
        for (var i = 0; i < compressedResults.length; i++) {
            var r = compressedResults[i];
            var idx = i;
            html += '<div style="display:inline-block;margin:3px;position:relative;text-align:center;"><img src="' + r.downloadUrl + '?t=' + Date.now() + '" style="max-width:80px;max-height:80px;border-radius:6px;border:1px solid var(--accent-cyan);"><div style="font-size:9px;color:#808080;margin-top:2px;">' + r.sizeKB + ' KB</div><button onclick="removeCompressedResult(' + idx + ')" style="position:absolute;top:-5px;right:-5px;background:red;color:white;border:none;border-radius:50%;width:18px;height:18px;font-size:12px;cursor:pointer;line-height:16px;">×</button></div>';
        }
        rp.innerHTML = html;
        rp.style.display = 'block';
        
        // 隐藏原图预览
        var pp = get('compressPreview');
        if (pp) pp.style.display = 'none';
    }
    
    window.removeCompressedResult = function(index) {
        var removed = compressedResults.splice(index, 1);
        printLine('移除: ' + removed[0].sizeKB + ' KB', 'info');
        renderCompressedResults();
        
        // 禁用用作参考按钮
        var ucb = get('useCompressedBtn');
        if (ucb) ucb.disabled = compressedResults.length === 0;
    };
    
    // 图片压缩 - 用作参考
    bind('useCompressedBtn', 'onclick', function() {
        if (compressedResults.length === 0) {
            printLine('无压缩文件', 'error');
            return;
        }
        
        printLine('使用 ' + compressedResults.length + ' 个压缩文件作为参考...', 'info');
        
        var count = 0;
        
        function addNext(index) {
            if (index >= compressedResults.length) {
                printLine('已添加 ' + count + ' 个文件为参考', 'success');
                renderFileList(); // 渲染预览
                return;
            }
            
            var r = compressedResults[index];
            fetch(r.downloadUrl).then(function(res) { return res.blob(); }).then(function(blob) {
                var fileName = 'compressed_' + Date.now() + '_' + index + '.jpg';
                var file = new File([blob], fileName, { type: 'image/jpeg' });
                selectedFiles.push(file);
                count++;
                addNext(index + 1);
            }).catch(function(err) {
                printLine('添加失败: ' + err.message, 'error');
                addNext(index + 1);
            });
        }
        
        addNext(0);
    });
    
    // 滚动终端
    var terminal = get('terminal');
    if (terminal) {
        var userScrolling = false;
        terminal.onwheel = function() { userScrolling = true; };
        terminal.onmousedown = function() { userScrolling = true; };
        terminal.onmouseup = function() { userScrolling = false; };
        setInterval(function() {
            if (!userScrolling && terminal) terminal.scrollTop = terminal.scrollHeight;
        }, 100);
    }
    
    console.log('LibTV: Events bound');
}

// Print to terminal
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

function printCommand(text) {
    var terminal = get('terminal');
    if (!terminal) return;
    var line = document.createElement('div');
    line.className = 'line';
    line.innerHTML = '<span class="prompt">libtv@local</span>:<span class="info">~</span>$ <span class="command">' + escapeHtml(text) + '</span>';
    terminal.appendChild(line);
    terminal.scrollTop = terminal.scrollHeight;
}

function escapeHtml(text) {
    var div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// File handling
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
        // 清除预览
        var existingPreview = get('refFilesPreview');
        if (existingPreview) existingPreview.remove();
        return;
    }
    
    // 渲染文件列表
    var html = '';
    for (var i = 0; i < selectedFiles.length; i++) {
        var file = selectedFiles[i];
        var icon = file.type.indexOf('video') === 0 ? '🎬' : '🖼️';
        html += '<div class="file-item"><span>' + icon + '</span><span class="name">' + file.name + ' (' + formatFileSize(file.size) + ')</span><button class="btn-remove" onclick="removeFile(' + i + ')">×</button></div>';
    }
    fl.innerHTML = html;
    
    // 渲染图片预览（仅图片）
    var imageFiles = selectedFiles.filter(function(f) { return f.type.indexOf('image') === 0 || f.name.match(/\.(jpg|jpeg|png|gif|webp)$/i); });
    
    var existingPreview = get('refFilesPreview');
    if (existingPreview) existingPreview.remove();
    
    if (imageFiles.length > 0) {
        var fileList = get('fileList');
        if (fileList) {
            var previewContainer = document.createElement('div');
            previewContainer.id = 'refFilesPreview';
            previewContainer.style.display = 'flex';
            previewContainer.style.flexWrap = 'wrap';
            previewContainer.style.gap = '5px';
            previewContainer.style.marginBottom = '10px';
            previewContainer.style.maxHeight = '150px';
            previewContainer.style.overflowY = 'auto';
            
            for (var i = 0; i < imageFiles.length; i++) {
                var file = imageFiles[i];
                (function(f) {
                    var reader = new FileReader();
                    reader.onload = function(evt) {
                        var div = document.createElement('div');
                        div.style.display = 'inline-block';
                        div.style.textAlign = 'center';
                        
                        var img = document.createElement('img');
                        img.src = evt.target.result;
                        img.style.maxWidth = '60px';
                        img.style.maxHeight = '60px';
                        img.style.borderRadius = '6px';
                        img.style.border = '1px solid var(--border-color)';
                        img.style.display = 'block';
                        
                        var sizeSpan = document.createElement('div');
                        sizeSpan.style.fontSize = '9px';
                        sizeSpan.style.color = '#808080';
                        sizeSpan.style.marginTop = '2px';
                        sizeSpan.textContent = formatFileSize(f.size);
                        
                        div.appendChild(img);
                        div.appendChild(sizeSpan);
                        previewContainer.appendChild(div);
                    };
                    reader.readAsDataURL(f);
                })(file);
            }
            
            fileList.parentNode.insertBefore(previewContainer, fileList);
        }
    }
}

function removeFile(index) {
    var removed = selectedFiles.splice(index, 1);
    printLine('移除: ' + removed[0].name, 'info');
    renderFileList();
}

function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// Execute command
function executeCommand(input) {
    printCommand(input);
    var cmd = input.trim().toLowerCase();
    var parts = cmd.split(/\s+/);
    var mainCmd = parts[0];
    
    if (mainCmd === 'help' || mainCmd === '?') {
        printLine('命令: help, clear, status, generate, list, query', 'info');
        return;
    }
    if (mainCmd === 'clear' || mainCmd === 'cls') {
        var terminal = get('terminal');
        if (terminal) terminal.innerHTML = '';
        printLine('已清除', 'success');
        return;
    }
    if (mainCmd === 'status') {
        printLine('运行中', 'success');
        var dd = get('downloadDir');
        if (dd) printLine('下载: ' + dd.textContent, 'info');
        return;
    }
    if (mainCmd === 'query') {
        querySession(parts[1]);
        return;
    }
    if (mainCmd === 'generate' || mainCmd === 'gen') {
        startGeneration();
        return;
    }
    if (mainCmd === 'list' || mainCmd === 'ls') {
        if (selectedFiles.length === 0) printLine('无文件', 'info');
        else {
            printLine(selectedFiles.length + '个文件:', 'info');
            for (var i = 0; i < selectedFiles.length; i++) {
                printLine((i+1) + '. ' + selectedFiles[i].name, 'result');
            }
        }
        return;
    }
    printLine('开始生成...', 'info');
    startGenerationWithPrompt(input);
}

// Generate
function startGeneration() {
    var promptInput = get('promptInput');
    var prompt = promptInput ? promptInput.value.trim() : '';
    var modelSelect = get('modelSelect');
    var model = modelSelect ? modelSelect.value : '';
    
    if (!prompt && selectedFiles.length === 0) { printLine('需要描述或文件', 'error'); return; }
    if (!prompt) { printLine('需要描述', 'error'); return; }
    doGenerate(prompt, model);
}

function startGenerationWithPrompt(prompt) {
    var modelSelect = get('modelSelect');
    var model = modelSelect ? modelSelect.value : '';
    doGenerate(prompt, model);
}

function doGenerate(prompt, model) {
    if (isGenerating) { printLine('正在生成...', 'error'); return; }
    
    var durationInput = get('durationInput');
    var duration = durationInput ? durationInput.value : '';
    var resolutionSelect = get('resolutionSelect');
    var resolution = resolutionSelect ? resolutionSelect.value : '';
    var qualitySelect = get('qualitySelect');
    var quality = qualitySelect ? qualitySelect.value : '';
    var shortDramaBtn = get('shortDramaBtn');
    var isShortDrama = shortDramaBtn ? shortDramaBtn.classList.contains('active') : false;
    
    var finalPrompt = prompt;
    var suffixParts = [];
    
    if (isShortDrama) {
        finalPrompt = (duration ? '给我一个' + duration + '秒的漫剧，讲述' : '给我一个漫剧，讲述') + prompt;
        if (model) suffixParts.push('使用\'' + model + '\'进行视频生成');
        if (resolution) suffixParts.push(resolution + '比例');
        if (quality) suffixParts.push(quality + '清晰度');
    } else {
        if (model) suffixParts.push('使用\'' + model + '\'进行视频生成');
        if (resolution) suffixParts.push(resolution + '比例');
        if (quality) suffixParts.push(quality + '清晰度');
        if (duration) suffixParts.push('生成' + duration + '秒的视频');
    }
    
    if (suffixParts.length > 0) {
        finalPrompt += '\n' + suffixParts.join('，');
    }
    
    isGenerating = true;
    var generateBtn = get('generateBtn');
    if (generateBtn) generateBtn.disabled = true;
    var statusText = get('statusText');
    if (statusText) statusText.textContent = '生成中...';
    
    printLine('========================================', 'info');
    printLine('开始生成视频', 'info');
    printLine('模式: ' + (isShortDrama ? '漫剧模式' : '普通模式'), 'info');
    if (isShortDrama) printLine('时长: ' + duration + '秒', 'info');
    else printLine('时长: ' + (duration || '自动') + '秒', 'info');
    if (model) printLine('模型: ' + model, 'info');
    if (resolution) printLine('画幅: ' + resolution, 'info');
    if (quality) printLine('清晰度: ' + quality, 'info');
    printLine('----------------------------------------', 'info');
    printLine('完整提示词:', 'info');
    finalPrompt.split('\n').forEach(function(line) {
        printLine('  ' + line, 'result');
    });
    printLine('----------------------------------------', 'info');
    
    var doUpload = selectedFiles.length > 0 ? uploadFilesTerminal() : Promise.resolve([]);
    doUpload.then(function(urls) {
        var msg = finalPrompt;
        if (urls && urls.length > 0) {
            msg += '\n参考图: ' + urls.join(', ');
        }
        printLine('创建会话...', 'info');
        return fetch('/api/create-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg })
        });
    }).then(r => r.json()).then(function(data) {
        if (!data.success) throw new Error(data.error);
        
        var sessionId = data.sessionId;
        printLine('Session: ' + sessionId, 'info');
        printLine('开始轮询...', 'info');
        
        var pollCount = 0;
        var maxPoll = 45;
        var pollInterval = setInterval(function() {
            pollCount++;
            printLine('轮询 #' + pollCount + '...', 'info');
            
            fetch('/api/query?sessionId=' + sessionId).then(r => r.json()).then(function(q) {
                if (q.status === 'completed') {
                    clearInterval(pollInterval);
                    printLine('========================================', 'info');
                    printLine('视频生成完成!', 'success');
                    
                    if (q.videoUrls && q.videoUrls.length > 0) {
                        printLine('结果:', 'success');
                        q.videoUrls.forEach(function(u) {
                            printLine('  ' + u, 'result');
                        });
                    }
                    
                    printLine('下载视频...', 'info');
                    return fetch('/api/download', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ sessionId: sessionId, useLatest: false })
                    });
                } else if (pollCount >= maxPoll) {
                    clearInterval(pollInterval);
                    printLine('超时，请稍后查看画布', 'info');
                    if (data.projectUrl) printLine(data.projectUrl, 'result');
                }
            }).then(function(d) {
                if (d && d.json) return d.json();
            }).then(function(downloadData) {
                if (downloadData && downloadData.success && downloadData.downloadedFiles) {
                    printLine('已下载:', 'success');
                    downloadData.downloadedFiles.forEach(function(f) {
                        printLine('  ' + f, 'result');
                    });
                }
            }).catch(function(e) {
                printLine('轮询错误: ' + e.message, 'error');
            });
        }, 8000);
        
    }).catch(function(e) {
        printLine('失败: ' + e.message, 'error');
    }).finally(function() {
        isGenerating = false;
        var generateBtn = get('generateBtn');
        if (generateBtn) generateBtn.disabled = false;
        var statusText = get('statusText');
        if (statusText) statusText.textContent = '就绪';
    });
}

function uploadFilesTerminal() {
    var fd = new FormData();
    for (var i = 0; i < selectedFiles.length; i++) {
        fd.append('files', selectedFiles[i]);
    }
    return fetch('/api/upload', { method: 'POST', body: fd }).then(r => r.json()).then(function(data) {
        if (data.urls) data.urls.forEach(function(u) { printLine('已上传', 'result'); });
        return data.urls || [];
    });
}

function saveAccessKey() {
    var accessKeyInput = get('accessKeyInput');
    var key = accessKeyInput ? accessKeyInput.value.trim() : '';
    if (!key) {
        var aks = get('accessKeyStatus');
        if (aks) { aks.textContent = '请输入'; aks.className = 'status error'; }
        return;
    }
    fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey: key })
    }).then(r => r.json()).then(function(data) {
        if (data.success) {
            if (accessKeyInput) accessKeyInput.value = '';
            printLine('已保存', 'success');
        }
    });
}

function downloadVideo() {
    var sessionIdInput = get('sessionIdInput');
    var sessionId = sessionIdInput ? sessionIdInput.value.trim() : '';
    
    var mode = document.querySelector('input[name="downloadMode"]:checked').value;
    
    if (mode === 'session' && !sessionId) {
        printLine('请输入Session ID', 'error');
        return;
    }
    
    // 如果使用最新会话，先获取最新的sessionId
    if (mode === 'latest') {
        printLine('获取最近会话...', 'info');
        fetch('/api/latest-session').then(r => r.json()).then(function(sessData) {
            if (!sessData.latestSessionId) {
                printLine('无最近会话记录', 'error');
                return;
            }
            doDownloadVideo(sessData.latestSessionId);
        }).catch(function(e) {
            printLine('获取会话失败: ' + e.message, 'error');
        });
    } else {
        doDownloadVideo(sessionId);
    }
}

function doDownloadVideo(sessionId) {
    printLine('下载中...', 'info');
    fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            sessionId: sessionId,
            useLatest: false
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

function createNewProject() {
    printLine('创建项目...', 'info');
    fetch('/api/new-project', { method: 'POST' }).then(r => r.json()).then(function(data) {
        if (data.success) {
            printLine('完成!', 'success');
            printLine(data.projectUrl, 'result');
        }
    });
}

function querySession(sessionId) {
    printLine('查询中...', 'info');
    var url = sessionId ? '/api/query?sessionId=' + sessionId : '/api/query';
    fetch(url).then(r => r.json()).then(function(data) {
        if (!data.success) { printLine(data.error, 'error'); return; }
        printLine('Session: ' + data.sessionId, 'info');
        printLine('状态: ' + data.status, data.status === 'completed' ? 'success' : 'info');
        if (data.videoUrls && data.videoUrls.length > 0) {
            printLine('结果:', 'success');
            data.videoUrls.forEach(function(u) { printLine(u, 'result'); });
        }
        if (data.projectUrl) printLine(data.projectUrl, 'result');
    }).catch(function(e) { printLine('失败: ' + e.message, 'error'); });
}

// Concat
function handleConcatFiles(files) {
    for (var i = 0; i < files.length; i++) {
        var file = files[i];
        var isVideo = file.type.indexOf('video') === 0 || file.name.match(/\.(mp4|mov|webm)$/i);
        if (!isVideo) { printLine('跳过: ' + file.name, 'info'); continue; }
        var exists = false;
        for (var j = 0; j < concatFiles.length; j++) {
            if (concatFiles[j].name === file.name) { exists = true; break; }
        }
        if (!exists) concatFiles.push(file);
    }
    renderConcatList();
    // 预览第一个视频
    if (concatFiles.length > 0) {
        var videoUrl = URL.createObjectURL(concatFiles[0]);
        var pv = get('concatPreviewVideo');
        var pvc = get('concatVideoPreview');
        if (pv && pvc) {
            pv.src = videoUrl;
            pvc.style.display = 'block';
        }
    }
    printLine('已添加' + files.length + '个视频', 'info');
}

function renderConcatList() {
    var cl = get('concatList');
    var cb = get('concatBtn');
    if (!cl) return;
    if (concatFiles.length === 0) {
        cl.innerHTML = '';
        if (cb) cb.disabled = true;
        return;
    }
    if (cb) cb.disabled = concatFiles.length < 2;
    var html = '';
    for (var i = 0; i < concatFiles.length; i++) {
        html += '<div class="file-item"><span class="name">' + (i+1) + '. ' + concatFiles[i].name + '</span><button class="btn-remove" onclick="removeConcatFile(' + i + ')">×</button></div>';
    }
    cl.innerHTML = html;
}

function removeConcatFile(index) {
    concatFiles.splice(index, 1);
    renderConcatList();
    // 清除预览
    var pv = get('concatPreviewVideo');
    var pvc = get('concatVideoPreview');
    if (pv) pv.src = '';
    if (pvc) pvc.style.display = concatFiles.length > 0 ? 'block' : 'none';
    if (concatFiles.length > 0) {
        var videoUrl = URL.createObjectURL(concatFiles[0]);
        if (pv) pv.src = videoUrl;
    }
}

function concatVideos() {
    if (concatFiles.length < 2) { printLine('需要至少2个视频', 'error'); return; }
    if (isConcat) { printLine('正在拼接...', 'error'); return; }
    
    isConcat = true;
    var cb = get('concatBtn');
    if (cb) cb.disabled = true;
    var cp = get('concatProgress');
    var cpf = get('concatProgressFill');
    var cpt = get('concatProgressText');
    if (cp) cp.classList.add('show');
    if (cpf) cpf.style.width = '0%';
    if (cpt) cpt.textContent = '准备拼接...';
    printLine('开始拼接 ' + concatFiles.length + ' 个视频...', 'info');
    
    var fd = new FormData();
    for (var i = 0; i < concatFiles.length; i++) {
        fd.append('files', concatFiles[i]);
    }
    
    var progressInterval = setInterval(function() {
        var current = parseInt(get('concatProgressFill') ? get('concatProgressFill').style.width : '0') || 0;
        if (current < 90) {
            if (cpf) cpf.style.width = (current + 10) + '%';
            if (cpt) cpt.textContent = '上传中 ' + (current + 10) + '%';
        }
    }, 500);
    
    fetch('/api/concat', { method: 'POST', body: fd }).then(r => r.json()).then(function(data) {
        clearInterval(progressInterval);
        if (cpf) cpf.style.width = '100%';
        
        if (data.success) {
            concatOutputPath = data.outputPath;
            concatOutputName = data.outputName;
            printLine('拼接完成!', 'success');
            printLine('文件: ' + data.outputName, 'info');
            
            // 预览拼接后的视频
            var pv = get('concatPreviewVideo');
            var pvc = get('concatVideoPreview');
            if (pv && pvc) {
                pv.src = '/uploads/' + data.outputName;
                pvc.style.display = 'block';
                printLine('已生成预览', 'info');
            }
            
            var cdb = get('concatDownloadBtn');
            if (cdb) cdb.disabled = false;
        } else {
            printLine('拼接失败: ' + data.error, 'error');
        }
    }).catch(function(e) { 
        clearInterval(progressInterval);
        printLine('失败: ' + e.message, 'error'); 
    }).finally(function() {
        isConcat = false;
        var cb = get('concatBtn');
        if (cb) cb.disabled = false;
        setTimeout(function() { if (cp) cp.classList.remove('show'); }, 2000);
    });
}

function downloadConcatVideo() {
    if (!concatOutputPath) { printLine('无视频', 'error'); return; }
    
    var cdd = get('concatDownloadDir');
    var dir = cdd ? cdd.value.trim() : '';
    if (!dir) {
        var dd = get('downloadDir');
        dir = dd ? dd.textContent : '';
    }
    if (!dir) dir = 'C:/Users/xgame/Downloads/libtv-results';
    
    printLine('下载到: ' + dir, 'info');
    fetch('/api/concat-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outputPath: concatOutputPath, downloadDir: dir })
    }).then(r => r.json()).then(function(data) {
        if (data.success) {
            printLine('下载完成!', 'success');
            printLine('保存位置: ' + data.downloadedTo, 'info');
        } else {
            printLine('下载失败: ' + data.error, 'error');
        }
    }).catch(function(e) { printLine('失败: ' + e.message, 'error'); });
}

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', init);
console.log('LibTV: Script loaded');