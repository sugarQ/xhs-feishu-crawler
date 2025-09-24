class FloatWindowManager {
    constructor() {
        this.isDragging = false;
        this.currentX = 0;
        this.currentY = 0;
        this.initialX = 0;
        this.initialY = 0;
        this.isMinimized = false;
        this.dataCount = 0;
        this.startTime = null;
        this.timerInterval = null;
        this.logCount = 0;
        this.maxLogItems = 20;

        this.init();
    }

    init() {
        this.setupEventListeners();
        this.updatePosition();
        this.addLog('悬浮窗已加载完成', 'success');
    }

    setupEventListeners() {
        const floatWindow = document.getElementById('floatWindow');
        const header = floatWindow.querySelector('.window-header');

        // 拖拽功能
        header.addEventListener('mousedown', this.dragStart.bind(this));
        document.addEventListener('mousemove', this.drag.bind(this));
        document.addEventListener('mouseup', this.dragEnd.bind(this));

        // 控制按钮
        document.getElementById('toggleSize').addEventListener('click', this.toggleMinimize.bind(this));
        document.getElementById('closeWindow').addEventListener('click', this.closeWindow.bind(this));
        document.getElementById('startBtn').addEventListener('click', this.startCrawling.bind(this));
        document.getElementById('stopBtn').addEventListener('click', this.stopCrawling.bind(this));

        // 最小化状态点击恢复
        document.getElementById('minimizedContent').addEventListener('click', this.toggleMinimize.bind(this));

        // 监听来自content script的消息
        window.addEventListener('message', this.handleMessage.bind(this));

        // 监听来自父窗口的消息（content script发送的）
        window.addEventListener('message', (event) => {
            if (event.data.type === 'FROM_CONTENT_SCRIPT') {
                if (event.data.action === 'updateDataCount') {
                    // 更新数据计数
                    document.getElementById('dataCount').textContent = event.data.count;
                    document.getElementById('targetCount').textContent = event.data.targetCount;
                }
            }
        });
    }

    dragStart(e) {
        if (e.target.closest('.window-controls')) return;

        this.initialX = e.clientX - this.currentX;
        this.initialY = e.clientY - this.currentY;
        this.isDragging = true;

        const floatWindow = document.getElementById('floatWindow');
        floatWindow.style.transition = 'none';
        floatWindow.style.cursor = 'grabbing';

        // 通知父窗口开始拖拽
        window.parent.postMessage({
            type: 'FROM_FLOAT_WINDOW_IFRAME',
            action: 'dragStart',
            data: {
                initialX: this.initialX,
                initialY: this.initialY
            }
        }, '*');
    }

    drag(e) {
        if (!this.isDragging) return;

        e.preventDefault();
        this.currentX = e.clientX - this.initialX;
        this.currentY = e.clientY - this.initialY;

        this.updatePosition();
    }

    dragEnd() {
        this.isDragging = false;
        const floatWindow = document.getElementById('floatWindow');
        floatWindow.style.transition = 'all 0.3s ease';
    }

    updatePosition() {
        const floatWindow = document.getElementById('floatWindow');
        floatWindow.style.transform = `translate(${this.currentX}px, ${this.currentY}px)`;
    }

    toggleMinimize() {
        this.isMinimized = !this.isMinimized;
        const windowContent = document.getElementById('windowContent');
        const minimizedContent = document.getElementById('minimizedContent');
        const toggleBtn = document.getElementById('toggleSize');

        if (this.isMinimized) {
            windowContent.style.display = 'none';
            minimizedContent.style.display = 'block';
            toggleBtn.textContent = '+';

            // 调整窗口大小
            const floatWindow = document.getElementById('floatWindow');
            floatWindow.style.width = '200px';
            floatWindow.style.height = 'auto';
        } else {
            windowContent.style.display = 'block';
            minimizedContent.style.display = 'none';
            toggleBtn.textContent = '−';

            // 恢复窗口大小
            const floatWindow = document.getElementById('floatWindow');
            floatWindow.style.width = '380px';
        }
    }

    closeWindow() {
        const floatWindow = document.getElementById('floatWindow');
        floatWindow.style.display = 'none';
        this.addLog('悬浮窗已关闭', 'info');
    }

    startCrawling() {
        const targetCount = parseInt(document.getElementById('targetCountInput').value) || 20;

        // 更新目标数量显示
        document.getElementById('targetCount').textContent = targetCount;

        this.addLog(`开始抓取数据，目标: ${targetCount} 条`, 'info');

        // 更新UI
        document.getElementById('crawlStatus').textContent = '抓取中';
        document.getElementById('startBtn').style.display = 'none';
        document.getElementById('stopBtn').style.display = 'block';

        // 禁用目标数量输入
        document.getElementById('targetCountInput').disabled = true;

        // 开始计时
        this.startTime = Date.now();
        this.startTimer();

        // 发送消息给content script
        window.postMessage({
            type: 'FROM_FLOAT_WINDOW',
            action: 'startCrawl',
            targetCount: targetCount
        }, '*');
    }

    stopCrawling() {
        this.addLog('停止抓取', 'warning');

        // 更新UI
        document.getElementById('crawlStatus').textContent = '已停止';
        document.getElementById('startBtn').style.display = 'block';
        document.getElementById('stopBtn').style.display = 'none';

        // 启用目标数量输入
        document.getElementById('targetCountInput').disabled = false;

        // 停止计时
        this.stopTimer();

        // 发送消息给content script
        window.postMessage({
            type: 'FROM_FLOAT_WINDOW',
            action: 'stopCrawl'
        }, '*');
    }

    
    startTimer() {
        this.timerInterval = setInterval(() => {
            const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
            const minutes = Math.floor(elapsed / 60);
            const seconds = elapsed % 60;
            document.getElementById('runTime').textContent =
                `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        }, 1000);
    }

    stopTimer() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
    }

    handleMessage(event) {
        if (event.source !== window || event.data.type !== 'FROM_CONTENT_SCRIPT') {
            return;
        }

        const { action, data } = event.data;

        switch (action) {
            case 'dataUpdate':
                this.updateDataCount(data.count);
                this.addLog(`新增 ${data.newCount} 条数据，总计 ${data.count} 条`, 'success');
                this.updatePreview(data.latestData);
                break;

            case 'log':
                this.addLog(data.message, data.type);
                break;

            case 'syncComplete':
                this.addLog(`同步完成：成功 ${data.success} 条，失败 ${data.failed} 条`, 'success');
                break;

            case 'error':
                this.addLog(data.message, 'error');
                break;
        }
    }

    updateDataCount(count) {
        this.dataCount = count;
        document.getElementById('dataCount').textContent = count;
        document.getElementById('minimizedCount').textContent = count;
    }

    addLog(message, type = 'info') {
        const logContent = document.getElementById('logContent');
        const logItem = document.createElement('div');
        logItem.className = `log-item ${type}`;

        const time = new Date().toLocaleTimeString();
        logItem.innerHTML = `<span style="color: #999;">[${time}]</span> ${message}`;

        logContent.appendChild(logItem);

        // 限制日志数量
        while (logContent.children.length > this.maxLogItems) {
            logContent.removeChild(logContent.firstChild);
        }

        // 自动滚动到底部
        logContent.scrollTop = logContent.scrollHeight;
    }

    updatePreview(data) {
        const previewContent = document.getElementById('previewContent');

        if (!data || data.length === 0) {
            previewContent.innerHTML = '<div class="no-data">暂无数据</div>';
            return;
        }

        // 只显示最新的3条数据
        const latestData = data.slice(-3).reverse();

        previewContent.innerHTML = latestData.map(item => `
            <div class="preview-item">
                <div class="preview-title">${this.escapeHtml(item.title || '无标题')}</div>
                <div class="preview-meta">
                    <span>👤 ${this.escapeHtml(item.author || '未知')}</span>
                    <span>❤️ ${item.likes || 0}</span>
                </div>
            </div>
        `).join('');
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// 初始化悬浮窗
document.addEventListener('DOMContentLoaded', () => {
    console.log('悬浮窗文档加载完成');
    const manager = new FloatWindowManager();

    // 通知父窗口悬浮窗已加载
    if (window.parent !== window) {
        window.parent.postMessage({
            type: 'FROM_FLOAT_WINDOW_IFRAME',
            action: 'loaded'
        }, '*');
    }
});