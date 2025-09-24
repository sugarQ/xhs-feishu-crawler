class XHSDataCrawler {
  constructor() {
    this.crawledData = [];
    this.isCrawling = false;
    this.lastCrawlTime = 0;
    this.emptyCrawlCount = 0;
    this.processedUrls = new Set();

    // 新架构属性
    this.noteStatusMap = new Map(); // 存储笔记ID和状态 {id: string, status: 'pending|processed', element: Element, url: string, basicData: object}
    this.currentBatchNotes = []; // 当前批次的笔记ID数组
    this.previousBatchCount = 0; // 上一批次的笔记数量
    this.processingDetails = false;
    this.currentProcessingIndex = 0;

    // 选择器
    this.selectors = [
      '.note-item',
      '.feed-item',
      '.item-inner',
      '[class*="note"]',
      '[class*="feed"]',
      '.celadon',
      '.cover',
      '.note',
      '.note-card',
      '.feed-card'
    ];

    this.init();
  }

  init() {
    this.setupEventListeners();
    this.createFloatWindow();
  }

  setupEventListeners() {
    // 模式切换
    document.querySelectorAll('input[name="crawlMode"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        this.crawlMode = e.target.value;
        console.log('切换到模式:', this.crawlMode);
      });
    });

    // 控制按钮
    const startBtn = document.getElementById('startBtn');
    if (startBtn) {
      startBtn.addEventListener('click', () => this.startCrawling());
    }

    const stopBtn = document.getElementById('stopBtn');
    if (stopBtn) {
      stopBtn.addEventListener('click', () => this.stopCrawling());
    }

    const syncBtn = document.getElementById('syncBtn');
    if (syncBtn) {
      syncBtn.addEventListener('click', () => this.syncToFeishu());
    }
  }

  // 开始抓取
  startCrawling() {
    if (this.isCrawling) {
      console.log('已经在抓取中');
      return;
    }

    // 创建爬虫实例并挂载到全局
    window.xhsCrawler = this;

    console.log('开始抓取...');
    this.isCrawling = true;
    this.emptyCrawlCount = 0;
    this.crawlMode = document.querySelector('input[name="crawlMode"]:checked').value;
    this.startTime = Date.now();

    // 清空状态
    this.noteStatusMap.clear();
    this.currentBatchNotes = [];
    this.previousBatchCount = 0;

    // 更新悬浮窗UI
    if (document.getElementById('crawlStatus')) {
      document.getElementById('crawlStatus').textContent = '抓取中';
      document.getElementById('startBtn').style.display = 'none';
      document.getElementById('stopBtn').style.display = 'block';
      document.getElementById('progressItem').style.display = 'block';
    }

    this.addLog('开始抓取数据...', 'info');

    // 先收集当前页面的所有笔记
    this.collectPageNotes();
  }

  stopCrawling() {
    this.isCrawling = false;
    this.processingDetails = false;
    console.log('停止抓取，共抓取', this.crawledData.length, '条数据');

    // 更新悬浮窗UI状态
    if (document.getElementById('crawlStatus')) {
      document.getElementById('crawlStatus').textContent = '已停止';
      document.getElementById('startBtn').style.display = 'block';
      document.getElementById('stopBtn').style.display = 'none';
      document.getElementById('progressItem').style.display = 'none';
      this.addLog(`抓取结束，共抓取 ${this.crawledData.length} 条数据`, 'success');
    }

    chrome.runtime.sendMessage({
      action: 'crawlComplete',
      data: this.crawledData
    });
  }

  // ========== 新架构方法 ==========

  // 收集当前页面的所有笔记
  collectPageNotes() {
    console.log('🔍 [收集] 开始收集当前页面笔记...');

    const noteElements = document.querySelectorAll(this.selectors.join(', '));
    let newNotesCount = 0;

    noteElements.forEach(element => {
      // 生成笔记ID
      const noteId = this.generateId(element);

      // 如果还没有记录这个笔记
      if (!this.noteStatusMap.has(noteId)) {
        const url = this.extractNoteUrl(element);
        if (url) {
          const basicData = this.extractBasicNoteData(element);

          // 添加到状态映射
          this.noteStatusMap.set(noteId, {
            id: noteId,
            status: 'pending',
            element: element,
            url: url,
            basicData: basicData
          });

          // 添加到当前批次
          this.currentBatchNotes.push(noteId);
          newNotesCount++;

          console.log(`➕ [收集] 新笔记: ${basicData.title.substring(0, 30)}... (ID: ${noteId})`);
        }
      }
    });

    console.log(`📊 [收集] 完成，新增 ${newNotesCount} 个笔记，总共 ${this.noteStatusMap.size} 个笔记`);
    this.addLog(`收集到 ${newNotesCount} 个新笔记，总共 ${this.noteStatusMap.size} 个待处理`, 'info');

    // 开始处理笔记
    this.processCollectedNotes();
  }

  // 处理已收集的笔记
  async processCollectedNotes() {
    if (this.processingDetails) {
      console.log('⚠️ [处理] 正在处理中，跳过');
      return;
    }

    // 获取所有待处理的笔记
    const pendingNotes = Array.from(this.noteStatusMap.values()).filter(note => note.status === 'pending');

    if (pendingNotes.length === 0) {
      console.log('📄 [处理] 没有待处理的笔记');

      // 检查是否需要翻页
      if (this.currentBatchNotes.length > 0) {
        this.addLog('当前页面笔记处理完成，准备翻页...', 'info');
        this.scrollToNextPage();
      } else {
        // 连续没有新笔记，增加计数
        this.emptyCrawlCount++;
        if (this.emptyCrawlCount >= 3) {
          this.addLog('连续3次没有新笔记，抓取完成', 'success');
          this.stopCrawling();
        } else {
          this.addLog(`第 ${this.emptyCrawlCount} 次没有新笔记，继续滚动...`, 'info');
          this.scrollToNextPage();
        }
      }
      return;
    }

    console.log(`🔄 [处理] 开始处理 ${pendingNotes.length} 个待处理笔记`);
    this.processingDetails = true;
    this.emptyCrawlCount = 0; // 重置空计数

    // 逐个处理笔记
    for (let i = 0; i < pendingNotes.length; i++) {
      if (!this.isCrawling) break;

      const noteInfo = pendingNotes[i];
      this.currentProcessingIndex = i;

      console.log(`📝 [处理] ${i + 1}/${pendingNotes.length}: ${noteInfo.basicData.title.substring(0, 30)}...`);

      // 处理单个笔记
      await this.processSingleNoteById(noteInfo.id);

      // 更新进度
      const processedCount = Array.from(this.noteStatusMap.values()).filter(n => n.status === 'processed').length;
      const totalCount = this.noteStatusMap.size;
      this.updateProgressDetail(processedCount, totalCount);
    }

    // 当前批次处理完成
    console.log('✅ [处理] 当前批次处理完成');
    this.processingDetails = false;
    this.currentProcessingIndex = 0;

    // 检查是否还有待处理的
    const remainingPending = Array.from(this.noteStatusMap.values()).filter(note => note.status === 'pending');
    if (remainingPending.length === 0) {
      // 全部处理完成，准备翻页
      this.currentBatchNotes = []; // 清空当前批次
      this.previousBatchCount = this.noteStatusMap.size;
      this.addLog('所有笔记处理完成，准备翻页...', 'info');
      this.scrollToNextPage();
    }
  }

  // 根据ID处理单个笔记
  async processSingleNoteById(noteId) {
    const noteInfo = this.noteStatusMap.get(noteId);
    if (!noteInfo || noteInfo.status === 'processed') {
      return;
    }

    try {
      // 详细模式：点击获取详情
      if (this.crawlMode === 'detail') {
        // 先关闭任何已打开的弹窗
        this.closeAnyOpenModal();
        await this.sleep(300);

        // 点击笔记
        const clicked = this.clickNoteElement(noteInfo.element);
        if (!clicked) {
          console.log('❌ 点击失败，跳过');
          this.addLog(`笔记点击失败: ${noteInfo.basicData.title}`, 'warning');
          return;
        }

        // 等待弹窗出现
        await this.sleep(1500);

        // 查找弹窗
        const modal = document.getElementById('noteContainer');
        if (modal && modal.offsetParent !== null) {
          // 提取详情数据
          const detailData = await this.extractDetailFromModal(modal);

          // 合并数据
          const completeData = {
            ...noteInfo.basicData,
            ...detailData,
            id: noteId,
            url: noteInfo.url,
            crawlTime: new Date().toISOString()
          };

          // 保存数据
          this.crawledData.push(completeData);

          // 更新状态
          noteInfo.status = 'processed';

          console.log(`✅ [详情] 完成获取: ${completeData.title.substring(0, 30)}...`);
          this.addLog(`已获取详情: ${completeData.title.substring(0, 20)}...`, 'success');

          // 关闭弹窗
          await this.closeDetailModal(modal);
          await this.sleep(500);

        } else {
          console.log('❌ 弹窗未出现，跳过');
          this.addLog(`弹窗未出现: ${noteInfo.basicData.title}`, 'warning');
        }

      } else {
        // 快速模式：直接使用基本数据
        this.crawledData.push({
          ...noteInfo.basicData,
          id: noteId,
          url: noteInfo.url,
          crawlTime: new Date().toISOString()
        });

        // 更新状态
        noteInfo.status = 'processed';

        console.log(`✅ [快速] 完成: ${noteInfo.basicData.title.substring(0, 30)}...`);
      }

      // 更新悬浮窗
      this.updateFloatWindow(this.crawledData.length, 1, [this.crawledData[this.crawledData.length - 1]]);

    } catch (error) {
      console.error('处理笔记失败:', error);
      this.addLog(`处理失败: ${error.message}`, 'error');
    }
  }

  // 滚动到下一页
  scrollToNextPage() {
    console.log('📄 [翻页] 开始滚动到下一页...');

    // 滚动到底部
    window.scrollTo({
      top: document.body.scrollHeight,
      behavior: 'smooth'
    });

    // 等待新内容加载
    setTimeout(() => {
      // 尝试点击加载更多
      this.clickLoadMoreButton();

      // 等待加载
      setTimeout(() => {
        // 收集新页面的笔记
        this.collectPageNotes();
      }, 2000);
    }, 1000);
  }

  // 更新详细进度
  updateProgressDetail(processed, total) {
    if (document.getElementById('crawlProgress')) {
      const percentage = total > 0 ? Math.round((processed / total) * 100) : 0;
      document.getElementById('crawlProgress').textContent = `${processed}/${total} (${percentage}%)`;
    }
  }

  // ========== 辅助方法 ==========

  // 提取笔记URL
  extractNoteUrl(element) {
    const links = element.querySelectorAll('a');
    let url = null;

    if (links.length >= 2) {
      // 优先使用第二个链接（cover链接）
      const targetLink = links[1];
      url = targetLink.href;
      console.log('🎯 使用第二个链接（cover）:', url);
    } else if (links.length === 1) {
      const targetLink = links[0];
      url = targetLink.href;
      console.log('🎯 使用唯一链接:', url);
    }

    if (!url) {
      const exploreLink = element.querySelector('a[href*="/explore/"]');
      if (exploreLink) {
        url = exploreLink.href;
        console.log('🎯 使用 explore 链接:', url);
      }
    }

    return url;
  }

  // 提取基本笔记数据
  extractBasicNoteData(element) {
    const exploreLink = element.querySelector('a[href*="/explore/"]') || element.querySelector('a');
    const url = exploreLink?.href || window.location.href;

    const titleElement = element.querySelector('h3, h4, h5, h6, [class*="title"], [class*="subject"]');
    const title = titleElement ? titleElement.textContent.trim() : '';

    const authorElement = element.querySelector('[class*="author"], [class*="nickname"], [class*="user"]');
    const author = authorElement ? authorElement.textContent.trim() : '';

    const likeElement = element.querySelector('[class*="like"], [class*="heart"]');
    const likes = this.extractNumber(likeElement);

    return {
      url: url,
      title: title,
      author: author,
      likes: likes
    };
  }

  // 提取数字
  extractNumber(element) {
    if (!element) return 0;
    const text = element.textContent;

    if (text.includes('万')) {
      const num = parseFloat(text);
      return Math.floor(num * 10000);
    }

    const match = text.match(/\d+/);
    return match ? parseInt(match[0]) : 0;
  }

  // 生成ID
  generateId(element) {
    const link = element.querySelector('a') || element.closest('a');
    if (link && link.href) {
      const match = link.href.match(/\/explore\/([a-f0-9]+)/);
      if (match) {
        return match[1];
      }
    }

    return 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  }

  // 点击笔记元素
  clickNoteElement(element) {
    try {
      const links = element.querySelectorAll('a');
      let targetLink = null;

      if (links.length >= 2) {
        targetLink = links[1];
        console.log('🎯 使用第二个链接（cover）');
      } else if (links.length === 1) {
        targetLink = links[0];
        console.log('🎯 使用唯一链接');
      } else {
        targetLink = element;
        console.log('🎯 点击整个元素');
      }

      const clickEvent = new MouseEvent('click', {
        view: window,
        bubbles: true,
        cancelable: true
      });

      targetLink.dispatchEvent(clickEvent);
      console.log('✅ 点击事件已发送');
      return true;
    } catch (error) {
      console.error('点击笔记失败:', error);
      return false;
    }
  }

  // 关闭已打开的弹窗
  closeAnyOpenModal() {
    const modal = document.getElementById('noteContainer');
    if (modal && modal.offsetParent !== null) {
      this.closeDetailModal(modal);
    }
  }

  // 关闭详情弹窗
  closeDetailModal(modal) {
    const mask = modal.closest('.note-detail-mask');
    if (mask) {
      const closeButton = mask.querySelector('.close-circle, .close-mask-dark, .close-box, [class*="close"]');
      if (closeButton) {
        const rect = closeButton.getBoundingClientRect();

        const mousedown = new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, view: window,
          clientX: rect.left + 5, clientY: rect.top + 5
        });

        const mouseup = new MouseEvent('mouseup', {
          bubbles: true, cancelable: true, view: window,
          clientX: rect.left + 5, clientY: rect.top + 5
        });

        const click = new MouseEvent('click', {
          bubbles: true, cancelable: true, view: window,
          clientX: rect.left + 5, clientY: rect.top + 5
        });

        closeButton.dispatchEvent(mousedown);
        closeButton.dispatchEvent(mouseup);
        closeButton.dispatchEvent(click);

        return this.waitForModalClose(modal);
      }
    }

    // 备用方案：按ESC键
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      keyCode: 27,
      bubbles: true
    }));
  }

  // 等待弹窗关闭
  waitForModalClose(modal) {
    return new Promise((resolve) => {
      let attempts = 0;
      const maxAttempts = 20;

      const checkInterval = setInterval(() => {
        attempts++;

        if (modal.offsetParent === null || modal.style.display === 'none') {
          console.log('✅ 弹窗已关闭');
          clearInterval(checkInterval);
          resolve();
          return;
        }

        if (attempts >= maxAttempts) {
          console.log('⚠️ 等待弹窗关闭超时');
          clearInterval(checkInterval);
          resolve();
        }
      }, 100);
    });
  }

  // 点击加载更多按钮
  clickLoadMoreButton() {
    const selectors = [
      'button[class*="load"]',
      'button[class*="more"]',
      '[class*="load-more"]',
      '[data-testid="load-more"]'
    ];

    for (const selector of selectors) {
      const button = document.querySelector(selector);
      if (button && button.offsetParent !== null) {
        button.click();
        console.log('✅ 点击了加载更多按钮');
        return;
      }
    }
  }

  // 等待
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // 添加日志
  addLog(message, type = 'info') {
    const logContent = document.getElementById('logContent');
    if (!logContent) return;

    const logItem = document.createElement('div');
    logItem.className = `log-item ${type}`;

    const time = new Date().toLocaleTimeString();
    logItem.innerHTML = `<span class="log-time">[${time}]</span> ${message}`;

    logContent.appendChild(logItem);
    logContent.scrollTop = logContent.scrollHeight;

    // 限制日志数量
    while (logContent.children.length > 100) {
      logContent.removeChild(logContent.firstChild);
    }
  }

  // 更新悬浮窗
  updateFloatWindow(totalCount, newCount, newData) {
    if (document.getElementById('dataCount')) {
      document.getElementById('dataCount').textContent = totalCount;
    }

    // 更新预览
    const previewContent = document.getElementById('previewContent');
    if (previewContent && newData && newData.length > 0) {
      previewContent.innerHTML = newData.map(item => `
        <div class="preview-item">
          <div class="preview-title">${this.escapeHtml(item.title || '无标题')}</div>
          <div class="preview-meta">
            ${item.author ? `<span>${this.escapeHtml(item.author)}</span>` : ''}
            ${item.likes ? `<span>👍 ${item.likes}</span>` : ''}
          </div>
        </div>
      `).join('');
    }

    // 更新运行时间
    if (this.startTime && document.getElementById('runTime')) {
      const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;
      document.getElementById('runTime').textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;
    }
  }

  // HTML转义
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // 同步到飞书
  async syncToFeishu() {
    if (this.crawledData.length === 0) {
      this.addLog('没有数据可以同步', 'warning');
      return;
    }

    try {
      this.addLog(`准备同步 ${this.crawledData.length} 条数据...`, 'info');

      const response = await chrome.runtime.sendMessage({
        action: 'saveToFeishu',
        data: this.crawledData
      });

      const successCount = response.filter(r => r.success).length;
      const failCount = response.filter(r => !r.success).length;

      this.addLog(`同步完成：成功 ${successCount} 条，失败 ${failCount} 条`, 'success');

    } catch (error) {
      console.error('同步失败:', error);
      this.addLog('同步失败: ' + error.message, 'error');
    }
  }

  // 创建悬浮窗
  createFloatWindow() {
    if (document.getElementById('xhsFloatWindow')) {
      return;
    }

    const floatWindow = document.createElement('div');
    floatWindow.id = 'xhsFloatWindow';
    floatWindow.innerHTML = `
      <div class="float-window-header">
        <span class="window-title">📝 小红书数据抓取</span>
        <div class="window-controls">
          <button class="control-btn" id="toggleSize">−</button>
          <button class="control-btn" id="closeWindow">✕</button>
        </div>
      </div>
      <div class="float-window-content" id="windowContent">
        <div class="status-section">
          <div class="status-item">
            <span class="status-label">抓取状态:</span>
            <span class="status-value" id="crawlStatus">未开始</span>
          </div>
          <div class="status-item">
            <span class="status-label">已抓取:</span>
            <span class="status-value" id="dataCount">0</span>
          </div>
          <div class="status-item">
            <span class="status-label">运行时间:</span>
            <span class="status-value" id="runTime">00:00</span>
          </div>
          <div class="status-item" id="progressItem" style="display: none;">
            <span class="status-label">进度:</span>
            <span class="status-value" id="crawlProgress">0 条笔记</span>
          </div>
        </div>

        <div class="mode-section">
          <div class="mode-label">抓取模式：</div>
          <div class="mode-options">
            <label class="mode-option">
              <input type="radio" name="crawlMode" value="quick" checked>
              <span>快速抓取</span>
            </label>
            <label class="mode-option">
              <input type="radio" name="crawlMode" value="detail">
              <span>详细抓取</span>
            </label>
          </div>
        </div>

        <div class="control-section">
          <button class="action-btn" id="startBtn">开始抓取</button>
          <button class="action-btn" id="stopBtn" style="display: none;">停止抓取</button>
          <button class="action-btn" id="syncBtn">同步到飞书</button>
        </div>

        <div class="log-section">
          <div class="log-header">📊 抓取日志</div>
          <div class="log-content" id="logContent">
            <div class="log-item info">悬浮窗已就绪，点击开始抓取</div>
          </div>
        </div>

        <div class="preview-section">
          <div class="preview-header">📋 最新数据预览</div>
          <div class="preview-content" id="previewContent">
            <div class="no-data">暂无数据</div>
          </div>
        </div>
      </div>
      <div class="minimized-content" id="minimizedContent" style="display: none;">
        <div class="minimized-info">
          <span id="minimizedCount">0</span> 条数据
        </div>
      </div>
    `;

    floatWindow.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      width: 350px;
      max-height: 600px;
      background: #ffffff;
      border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      border: 1px solid #e0e0e0;
      transition: all 0.3s ease;
      pointer-events: all;
    `;

    document.body.appendChild(floatWindow);

    // 添加样式
    const style = document.createElement('style');
    style.textContent = `
      .float-window-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 16px;
        background: linear-gradient(135deg, #ff6b6b, #ff8787);
        color: white;
        border-radius: 12px 12px 0 0;
        cursor: move;
        user-select: none;
      }
      .window-title {
        font-size: 14px;
        font-weight: 600;
      }
      .window-controls {
        display: flex;
        gap: 8px;
      }
      .control-btn {
        width: 24px;
        height: 24px;
        border: none;
        background: rgba(255, 255, 255, 0.2);
        color: white;
        border-radius: 4px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.2s;
      }
      .control-btn:hover {
        background: rgba(255, 255, 255, 0.3);
      }
      .float-window-content {
        padding: 16px;
        max-height: 560px;
        overflow-y: auto;
      }
      .status-section {
        margin-bottom: 16px;
      }
      .status-item {
        display: flex;
        justify-content: space-between;
        margin-bottom: 8px;
        font-size: 14px;
      }
      .status-label {
        color: #666;
      }
      .status-value {
        font-weight: 500;
        color: #333;
      }
      .mode-section {
        margin-bottom: 16px;
        padding: 12px;
        background: #f8f9fa;
        border-radius: 8px;
      }
      .mode-label {
        font-size: 14px;
        font-weight: 500;
        margin-bottom: 8px;
        color: #333;
      }
      .mode-options {
        display: flex;
        gap: 16px;
      }
      .mode-option {
        display: flex;
        align-items: center;
        cursor: pointer;
        font-size: 14px;
      }
      .mode-option input[type="radio"] {
        margin-right: 4px;
      }
      .control-section {
        display: flex;
        gap: 8px;
        margin-bottom: 16px;
      }
      .action-btn {
        flex: 1;
        padding: 8px 16px;
        border: none;
        border-radius: 6px;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s;
      }
      .action-btn:first-child {
        background: #ff6b6b;
        color: white;
      }
      .action-btn:first-child:hover {
        background: #ff5252;
      }
      .action-btn:nth-child(2) {
        background: #f0f0f0;
        color: #666;
      }
      .action-btn:nth-child(2):hover {
        background: #e0e0e0;
      }
      .action-btn:last-child {
        background: #4CAF50;
        color: white;
      }
      .action-btn:last-child:hover {
        background: #45a049;
      }
      .log-section {
        margin-bottom: 16px;
      }
      .log-header {
        font-size: 14px;
        font-weight: 500;
        margin-bottom: 8px;
        color: #333;
      }
      .log-content {
        max-height: 200px;
        overflow-y: auto;
        background: #f8f9fa;
        border-radius: 6px;
        padding: 8px;
        font-size: 12px;
      }
      .log-item {
        margin-bottom: 4px;
        padding: 4px;
        border-radius: 4px;
      }
      .log-item.info {
        color: #1976d2;
      }
      .log-item.success {
        color: #388e3c;
      }
      .log-item.warning {
        color: #f57c00;
      }
      .log-item.error {
        color: #d32f2f;
      }
      .log-time {
        color: #999;
        margin-right: 8px;
      }
      .preview-section {
        margin-bottom: 16px;
      }
      .preview-header {
        font-size: 14px;
        font-weight: 500;
        margin-bottom: 8px;
        color: #333;
      }
      .preview-content {
        max-height: 150px;
        overflow-y: auto;
        background: #f8f9fa;
        border-radius: 6px;
        padding: 8px;
      }
      .preview-item {
        padding: 8px;
        border-bottom: 1px solid #e0e0e0;
      }
      .preview-item:last-child {
        border-bottom: none;
      }
      .preview-title {
        font-size: 13px;
        font-weight: 500;
        margin-bottom: 4px;
        color: #333;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .preview-meta {
        font-size: 12px;
        color: #666;
        display: flex;
        gap: 8px;
      }
      .no-data {
        text-align: center;
        color: #999;
        padding: 20px;
        font-size: 14px;
      }
      .minimized-content {
        padding: 8px 16px;
        background: linear-gradient(135deg, #ff6b6b, #ff8787);
        color: white;
        border-radius: 12px;
        cursor: pointer;
        text-align: center;
        font-size: 14px;
      }
    `;
    document.head.appendChild(style);

    // 绑定事件
    this.setupFloatWindowEvents();
  }

  // 设置悬浮窗事件
  setupFloatWindowEvents() {
    const floatWindow = document.getElementById('xhsFloatWindow');
    const header = floatWindow.querySelector('.float-window-header');
    const toggleBtn = document.getElementById('toggleSize');
    const closeBtn = document.getElementById('closeWindow');
    const minimizedContent = document.getElementById('minimizedContent');
    const windowContent = document.getElementById('windowContent');

    // 拖动功能
    let isDragging = false;
    let currentX;
    let currentY;
    let initialX;
    let initialY;

    header.addEventListener('mousedown', (e) => {
      isDragging = true;
      initialX = e.clientX - floatWindow.offsetLeft;
      initialY = e.clientY - floatWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (isDragging) {
        e.preventDefault();
        currentX = e.clientX - initialX;
        currentY = e.clientY - initialY;
        floatWindow.style.left = currentX + 'px';
        floatWindow.style.top = currentY + 'px';
      }
    });

    document.addEventListener('mouseup', () => {
      isDragging = false;
    });

    // 最小化/还原
    toggleBtn.addEventListener('click', () => {
      if (windowContent.style.display === 'none') {
        windowContent.style.display = 'block';
        toggleBtn.textContent = '−';
        minimizedContent.style.display = 'none';
      } else {
        windowContent.style.display = 'none';
        toggleBtn.textContent = '+';
        minimizedContent.style.display = 'block';
        document.getElementById('minimizedCount').textContent = this.crawledData.length;
      }
    });

    // 关闭窗口
    closeBtn.addEventListener('click', () => {
      floatWindow.remove();
    });

    // 点击最小化内容还原
    minimizedContent.addEventListener('click', () => {
      windowContent.style.display = 'block';
      toggleBtn.textContent = '−';
      minimizedContent.style.display = 'none';
    });
  }

  // 简化版的数据提取方法（从弹窗）
  async extractDetailFromModal(modal) {
    await this.sleep(800);

    const detailData = {
      title: this.extractModalTitle(modal),
      content: this.extractModalContent(modal),
      author: this.extractModalAuthor(modal),
      likes: this.extractModalLikes(modal),
      comments: this.extractModalCommentCount(modal),
      collects: this.extractModalCollectCount(modal),
      images: this.extractModalImages(modal),
      imageCount: this.extractModalImageCount(modal),
      tags: this.extractModalTags(modal),
      publishTime: this.extractModalPublishTime(modal)
    };

    return detailData;
  }

  extractModalTitle(modal) {
    const titleElement = modal.querySelector('#detail-title') || modal.querySelector('[class*="title"]');
    return titleElement ? titleElement.textContent.trim() : '';
  }

  extractModalContent(modal) {
    const descElement = modal.querySelector('#detail-desc') || modal.querySelector('[class*="content"]');
    return descElement ? descElement.textContent.trim() : '';
  }

  extractModalAuthor(modal) {
    const authorElement = modal.querySelector('[class*="author"] [class*="name"]') || modal.querySelector('[class*="author"]');
    return authorElement ? authorElement.textContent.trim() : '';
  }

  extractModalLikes(modal) {
    const engageBar = modal.querySelector('.engage-bar, [class*="engage"]');
    if (engageBar) {
      const likeWrapper = engageBar.querySelector('.like-wrapper');
      if (likeWrapper) {
        const countSpan = likeWrapper.querySelector('.count');
        if (countSpan) {
          return this.extractNumber(countSpan);
        }
      }
    }
    return 0;
  }

  extractModalCommentCount(modal) {
    const totalElement = modal.querySelector('.total');
    if (totalElement) {
      const text = totalElement.textContent.trim();
      const match = text.match(/共\s*(\d+)\s*条评论/);
      if (match) {
        return parseInt(match[1]);
      }
    }
    return 0;
  }

  extractModalCollectCount(modal) {
    const engageBar = modal.querySelector('.engage-bar, [class*="engage"]');
    if (engageBar) {
      const countSpans = engageBar.querySelectorAll('.count');
      if (countSpans.length >= 2) {
        return this.extractNumber(countSpans[1]);
      }
    }
    return 0;
  }

  extractModalImages(modal) {
    const images = [];
    const slideImages = modal.querySelectorAll('.swiper-slide .note-slider-img');
    slideImages.forEach(img => {
      const src = img.src || img.dataset.src;
      if (src && src.includes('xiaohongshu.com')) {
        const hdSrc = src.replace(/\/\d+x\d+/, '/original');
        images.push(hdSrc);
      }
    });
    return images;
  }

  extractModalImageCount(modal) {
    const images = this.extractModalImages(modal);
    return images.length;
  }

  extractModalTags(modal) {
    const tagElements = modal.querySelectorAll('[class*="tag"], a[href*="/tag/"]');
    const tags = new Set();
    tagElements.forEach(el => {
      const tag = el.textContent.trim().replace('#', '');
      if (tag && tag.length > 0 && tag.length < 20) {
        tags.add(tag);
      }
    });
    return Array.from(tags);
  }

  extractModalPublishTime(modal) {
    const timeElement = modal.querySelector('[class*="time"], time');
    return timeElement ? timeElement.textContent.trim() : '';
  }
}

// 初始化抓取器
try {
  console.log('小红书抓取器脚本已加载');

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      console.log('DOM加载完成，初始化抓取器');
      new XHSDataCrawler();
    });
  } else {
    console.log('DOM已加载，直接初始化抓取器');
    new XHSDataCrawler();
  }
} catch (error) {
  console.error('抓取器初始化失败:', error);
}