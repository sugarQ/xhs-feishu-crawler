class XHSDataCrawler {
  constructor() {
    this.crawledData = [];
    this.isCrawling = false;
    this.lastCrawlTime = 0;
    this.emptyCrawlCount = 0;
    this.processedUrls = new Set(); // 记录已处理的URL

    // 新架构属性
    this.noteStatusMap = new Map(); // 存储笔记ID和状态
    this.currentBatchNotes = []; // 当前批次的笔记ID数组
    this.previousBatchCount = 0; // 上一批次的笔记数量
    this.processingDetails = false;
    this.currentProcessingIndex = 0;

    this.init();
  }

  init() {
    this.setupEventListeners();
    this.observePageChanges();
    this.debugPageStructure();
    this.createFloatWindow();
  }

  debugPageStructure() {
    // 调试：输出页面结构信息
    console.log('=== 小红书页面调试信息 ===');
    console.log('当前URL:', window.location.href);

    // 查找所有包含图片的元素
    const allImages = document.querySelectorAll('img');
    console.log(`页面中共有 ${allImages.length} 张图片`);

    // 查找可能的笔记容器
    const possibleContainers = [
      '.note-item',
      '.feed-item',
      '[class*="note"]',
      '[class*="feed"]',
      '[class*="card"]',
      '.item',
      '[class*="item"]',
      '[class*="post"]',
      '.explore-feed',
      '.discover-feed',
      '.notes-list',
      '[class*="list"]',
      '[class*="wrapper"]',
      '.celadon',
      '.cover',
      '.note-item',
      '.item-inner',
      '.note',
      '[data-testid="note-item"]',
      '[role="listitem"]',
      '.note-card',
      '.feed-card'
    ];

    console.log('=== 查找笔记容器 ===');
    possibleContainers.forEach(selector => {
      const elements = document.querySelectorAll(selector);
      if (elements.length > 0) {
        console.log(`✅ 找到选择器 "${selector}": ${elements.length} 个元素`);
        if (elements[0]) {
          console.log('  第一个元素结构:', elements[0]);
          console.log('  父元素:', elements[0].parentElement);
          console.log('  包含的文本:', elements[0].textContent.substring(0, 100));
        }
      }
    });

    // 查找所有包含特定class的元素
    console.log('=== 查找特定class元素 ===');
    const specialClasses = ['cover', 'desc', 'title', 'author', 'like', 'bottom'];
    specialClasses.forEach(cls => {
      const elements = document.querySelectorAll(`[class*="${cls}"]`);
      if (elements.length > 0) {
        console.log(`找到 [class*="${cls}"]: ${elements.length} 个`);
      }
    });

    // 查找可能的笔记链接
    const noteLinks = document.querySelectorAll('a[href*="/explore/"]');
    console.log(`找到笔记链接: ${noteLinks.length} 个`);
    noteLinks.forEach((link, index) => {
      if (index < 3) { // 只显示前3个
        console.log(`  链接 ${index + 1}:`, link.href);
        console.log(`  父容器:`, link.closest('div'));
      }
    });
  }

  setupEventListeners() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      console.log('收到消息:', request);

      if (request.action === 'ping') {
        // 响应ping测试
        console.log('响应ping测试');
        sendResponse({ status: 'alive', crawler: this });
        return true;
      } else if (request.action === 'startCrawl') {
        this.startCrawling();
        sendResponse({ status: 'started' });
        return true;
      } else if (request.action === 'stopCrawl') {
        this.stopCrawling();
        sendResponse({ status: 'stopped' });
        return true;
      } else if (request.action === 'getCurrentPageData') {
        const data = this.extractCurrentPageData();
        sendResponse({ data: data });
        return true;
      }
    });
  }

  observePageChanges() {
    // 防抖函数，避免频繁触发
    let debounceTimer;
    const debouncedExtract = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (this.isCrawling) {
          console.log('触发页面变化，开始抓取...');
          this.extractCurrentPageData();
        }
      }, 1000); // 1秒防抖延迟
    };

    const observer = new MutationObserver((mutations) => {
      if (!this.isCrawling) return;

      // 检查是否有实质性的内容变化
      const hasSignificantChange = mutations.some(mutation => {
        return mutation.type === 'childList' &&
               mutation.addedNodes.length > 0 &&
               (mutation.target.querySelector('img') ||
                mutation.target.textContent.length > 10);
      });

      if (hasSignificantChange) {
        debouncedExtract();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false // 不监听属性变化，减少触发频率
    });

    // 监听滚动事件，用于懒加载内容
    let scrollTimer;
    window.addEventListener('scroll', () => {
      if (!this.isCrawling) return;

      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        // 滚动停止后抓取
        debouncedExtract();
      }, 500);
    }, { passive: true });
  }

  startCrawling() {
    this.isCrawling = true;
    this.crawledData = [];
    this.lastCrawlTime = 0;
    this.emptyCrawlCount = 0;
    this.processedUrls.clear();
    this.autoScrolling = false;
    this.scrollAttempt = 0;
    this.maxScrollAttempts = 50; // 最多尝试滚动50次
    this.totalNotesCount = 0; // 总笔记数
    this.expectedNotesCount = null; // 预期的笔记总数
    this.detailCrawlQueue = []; // 详细抓取队列（保留用于兼容）
    this.isDetailCrawling = false; // 是否正在详细抓取
    this.previousQueueLength = 0; // 上次的队列长度
    this.processingDetails = false; // 是否正在处理单个详情
    this.currentProcessingCount = 0; // 当前正在处理的数量
    this.pageProcessingScheduled = false; // 是否已调度页面完成检查
    this.notesToProcess = []; // 当前页面待处理的笔记列表
    this.currentProcessingIndex = 0; // 当前处理的索引

    // 获取抓取模式
    const selectedMode = document.querySelector('input[name="crawlMode"]:checked');
    this.crawlMode = selectedMode ? selectedMode.value : 'quick';

    console.log('=== 开始抓取小红书数据 ===');
    console.log(`抓取模式: ${this.crawlMode === 'quick' ? '快速抓取' : '详细抓取'}`);
    this.addLog(`开始${this.crawlMode === 'quick' ? '快速' : '详细'}抓取...`, 'info');

    if (this.crawlMode === 'detail') {
      this.addLog('详细模式将点击每个笔记获取完整数据', 'info');
    }

    // 滚动到页面顶部
    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
    this.addLog('已滚动到页面顶部，开始抓取...', 'info');

  
    // 检查是否在用户主页
    if (this.isUserPage()) {
      console.log('🔍 检测到用户主页，将尝试抓取所有笔记');
      this.expectedNotesCount = this.getExpectedNotesCount();
      if (this.expectedNotesCount) {
        console.log(`📊 预计笔记总数: ${this.expectedNotesCount}`);
        this.addLog(`预计笔记总数: ${this.expectedNotesCount}`, 'info');
      }
      // 如果是详细模式，先不开始自动滚动，等处理完当前页面
      if (this.crawlMode !== 'detail') {
        setTimeout(() => {
          this.startAutoScroll();
        }, 1000);
      }
    } else {
      // 非用户页面，等待一下后开始收集笔记
      setTimeout(() => {
        this.collectPageNotes();
      }, 1000);
    }
  }

  stopCrawling() {
    this.isCrawling = false;
    this.isDetailCrawling = false; // 停止详细抓取
    this.stopAutoScroll(); // 停止自动滚动
    console.log('停止抓取，共抓取', this.crawledData.length, '条数据');

    // 更新悬浮窗UI状态
    if (document.getElementById('crawlStatus')) {
      document.getElementById('crawlStatus').textContent = '已停止';
      document.getElementById('startBtn').style.display = 'block';
      document.getElementById('stopBtn').style.display = 'none';
      // 隐藏进度条
      document.getElementById('progressItem').style.display = 'none';
      this.addLog(`抓取结束，共抓取 ${this.crawledData.length} 条数据`, 'success');
    }

    chrome.runtime.sendMessage({
      action: 'crawlComplete',
      data: this.crawledData
    });
  }

  extractCurrentPageData() {
    try {
      console.log(`🔍 [${this.crawlMode}模式] extractCurrentPageData 被调用`);
      // 限制抓取频率，至少间隔2秒
      const now = Date.now();
      if (now - this.lastCrawlTime < 2000) {
        console.log(`⏰ [${this.crawlMode}模式] 抓取频率限制，跳过`);
        return [];
      }
      this.lastCrawlTime = now;

      const pageData = this.extractNoteData();
      console.log(`📊 [${this.crawlMode}模式] 提取到 ${pageData ? pageData.length : 0} 条数据`);

      // 详细模式下，使用 notesToProcess 的长度作为有效笔记数
      const validNotesCount = this.crawlMode === 'detail' ?
        this.notesToProcess.length :
        (pageData ? (pageData.validNotesCount || pageData.length) : 0);

      if (pageData && pageData.length > 0) {
        let newCount = 0;
        pageData.forEach(item => {
          // 使用URL作为唯一标识，避免重复
          if (!this.processedUrls.has(item.url)) {
            this.crawledData.push(item);
            this.processedUrls.add(item.url);
            newCount++;
          }
        });

        if (newCount > 0) {
          console.log(`新增 ${newCount} 条数据，总共 ${this.crawledData.length} 条`);
          this.emptyCrawlCount = 0; // 重置空计数

          // 立即发送数据到后台存储
          chrome.runtime.sendMessage({
            action: 'crawlComplete',
            data: pageData
          });

          // 更新悬浮窗
          this.updateFloatWindow(this.crawledData.length, newCount, pageData);
        } else {
          console.log('本次抓取到的都是重复数据');
        }
      } else {
        // 详细模式特殊处理：即使 pageData 为空，如果队列有增加，也不算空抓取
        if (this.crawlMode === 'detail' && validNotesCount > 0) {
          console.log(`详细模式：检测到 ${validNotesCount} 个笔记添加到队列`);
          this.emptyCrawlCount = 0; // 重置空计数
        } else {
          this.emptyCrawlCount++;
          console.log(`未抓取到新数据，连续 ${this.emptyCrawlCount} 次空抓取`);

          // 如果连续5次都抓取不到数据，自动停止
          if (this.emptyCrawlCount >= 5) {
            console.log('连续多次未抓取到新数据，自动停止抓取');
            this.stopCrawling();
            // 更新悬浮窗UI状态
            if (document.getElementById('crawlStatus')) {
              document.getElementById('crawlStatus').textContent = '已停止';
              document.getElementById('startBtn').style.display = 'block';
              document.getElementById('stopBtn').style.display = 'none';
              this.addLog('自动停止：连续5次未抓取到新数据', 'warning');
            }
          }
        }
      }
      return pageData;
    } catch (error) {
      console.error('数据抓取失败:', error);
      return [];
    }
  }

  extractNoteData() {
    const notes = [];

    // 小红书最新的选择器列表
    const selectors = [
      // 主要笔记容器
      '.note-item',
      '.feed-item',
      '.item-inner',
      '[class*="note"]',
      '[class*="feed"]',
      // 特定页面选择器
      '.celadon',
      '.cover',
      '.note',
      '.note-card',
      '.feed-card',
      // 通用容器
      '[data-testid="note-item"]',
      '[data-testid="feed-item"]',
      '[role="listitem"]',
      '[role="article"]',
      'article',
      // 其他可能的选择器
      '[class*="card"]',
      '[class*="item"]',
      '[class*="post"]',
      '[class*="container"]',
      '[class*="wrapper"]'
    ];

    console.log('=== 开始抓取笔记数据 ===');

    // 如果已经找到了有效的选择器，优先使用它
    const preferredSelector = this.getPreferredSelector();
    const selectorsToTry = preferredSelector ? [preferredSelector, ...selectors] : selectors;

    // 尝试每个选择器
    for (const selector of selectorsToTry) {
      const elements = document.querySelectorAll(selector);
      console.log(`尝试选择器 "${selector}": 找到 ${elements.length} 个元素`);

      let validNotes = 0;
      elements.forEach((element, index) => {
        try {
          // 跳过明显不是笔记的元素
          if (this.isNoteElement(element)) {
            const noteData = this.extractNoteFromElement(element);
            if (noteData && noteData.title) {
              // 快速模式：直接添加数据
              notes.push(noteData);
              validNotes++;
              console.log(`✅ 成功抓取笔记 ${validNotes}: ${noteData.title.substring(0, 30)}...`);
            }
          }
        } catch (error) {
          console.warn(`抓取元素失败 [${selector}][${index}]:`, error);
        }
      });

      // 如果找到了数据，就停止尝试其他选择器
      if (validNotes > 0) {
        console.log(`🎯 使用选择器 "${selector}" 成功抓取到 ${validNotes} 条笔记`);
        this.setPreferredSelector(selector); // 记住有效的选择器
        break;
      }
    }

    console.log(`📊 总共抓取到 ${notes.length} 条笔记（详细模式有效笔记数：${this.notesToProcess.length}）`);

    // 添加属性以返回有效笔记数量
    notes.validNotesCount = this.notesToProcess.length;
    return notes;
  }

  // 获取之前有效的选择器
  getPreferredSelector() {
    return localStorage.getItem('xhs_preferred_selector');
  }

  // 设置有效的选择器
  setPreferredSelector(selector) {
    localStorage.setItem('xhs_preferred_selector', selector);
  }

  // 创建悬浮窗
  createFloatWindow() {
    // 检查是否已存在悬浮窗
    if (document.getElementById('xhsFloatWindow')) {
      return;
    }

    // 创建悬浮窗div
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
        <!-- 状态信息 -->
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

        <!-- 抓取模式选择 -->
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

        <!-- 控制按钮 -->
        <div class="control-section">
          <button class="action-btn" id="startBtn">开始抓取</button>
          <button class="action-btn" id="stopBtn" style="display: none;">停止抓取</button>
          <button class="action-btn" id="syncBtn">同步到飞书</button>
        </div>

        <!-- 实时日志 -->
        <div class="log-section">
          <div class="log-header">📊 抓取日志</div>
          <div class="log-content" id="logContent">
            <div class="log-item info">悬浮窗已就绪，点击开始抓取</div>
          </div>
        </div>

        <!-- 最新数据预览 -->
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

    // 设置样式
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

    // 添加CSS样式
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
        border-radius: 6px;
        cursor: pointer;
        font-size: 14px;
        transition: all 0.2s;
      }
      .control-btn:hover {
        background: rgba(255, 255, 255, 0.3);
        transform: scale(1.1);
      }
      .float-window-content {
        max-height: 550px;
        overflow-y: auto;
        padding: 16px;
      }
      .status-section {
        background: #f8f9fa;
        border-radius: 8px;
        padding: 12px;
        margin-bottom: 16px;
      }
      .status-item {
        display: flex;
        justify-content: space-between;
        margin-bottom: 8px;
        font-size: 13px;
      }
      .status-item:last-child {
        margin-bottom: 0;
      }
      .status-label {
        color: #666;
      }
      .status-value {
        font-weight: 600;
        color: #333;
      }
      .control-section {
        display: flex;
        gap: 8px;
        margin-bottom: 16px;
      }
      .action-btn {
        flex: 1;
        padding: 10px;
        border: none;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s;
      }
      .action-btn#startBtn {
        background: #52c41a;
        color: white;
      }
      .action-btn#startBtn:hover {
        background: #73d13d;
        transform: translateY(-1px);
      }
      .action-btn#stopBtn {
        background: #ff4d4f;
        color: white;
      }
      .action-btn#stopBtn:hover {
        background: #ff7875;
        transform: translateY(-1px);
      }
      .action-btn#syncBtn {
        background: #1890ff;
        color: white;
      }
      .action-btn#syncBtn:hover {
        background: #40a9ff;
        transform: translateY(-1px);
      }
      .log-section {
        margin-bottom: 16px;
      }
      .log-header {
        font-size: 12px;
        font-weight: 600;
        color: #666;
        margin-bottom: 8px;
      }
      .log-content {
        background: #f5f5f5;
        border-radius: 8px;
        padding: 12px;
        max-height: 200px;
        overflow-y: auto;
        font-size: 12px;
        line-height: 1.5;
      }
      .log-item {
        margin-bottom: 6px;
        padding: 4px 0;
        border-bottom: 1px solid #e8e8e8;
      }
      .log-item:last-child {
        border-bottom: none;
        margin-bottom: 0;
      }
      .log-item.success { color: #52c41a; }
      .log-item.error { color: #ff4d4f; }
      .log-item.info { color: #1890ff; }
      .log-item.warning { color: #faad14; }
      .preview-section {
        margin-bottom: 16px;
      }
      .preview-header {
        font-size: 12px;
        font-weight: 600;
        color: #666;
        margin-bottom: 8px;
      }
      .preview-content {
        background: #f5f5f5;
        border-radius: 8px;
        padding: 12px;
        max-height: 200px;
        overflow-y: auto;
      }
      .preview-item {
        background: white;
        border-radius: 6px;
        padding: 10px;
        margin-bottom: 8px;
        font-size: 12px;
        border: 1px solid #e8e8e8;
      }
      .preview-item:last-child {
        margin-bottom: 0;
      }
      .preview-item .preview-title {
        font-weight: 600;
        color: #333;
        margin-bottom: 4px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .preview-item .preview-meta {
        color: #666;
        font-size: 11px;
        display: flex;
        justify-content: space-between;
      }
      .no-data {
        text-align: center;
        color: #999;
        font-style: italic;
        padding: 20px;
      }
      .minimized-content {
        padding: 8px 16px;
        background: linear-gradient(135deg, #ff6b6b, #ff8787);
        color: white;
        border-radius: 12px;
        cursor: pointer;
        display: flex;
        justify-content: center;
        align-items: center;
      }
      .minimized-info {
        font-size: 12px;
        font-weight: 600;
      }

      /* 抓取模式选择 */
      .mode-section {
        background: #f0f7ff;
        border-radius: 8px;
        padding: 12px;
        margin-bottom: 16px;
        border: 1px solid #d6e4ff;
      }

      .mode-label {
        font-size: 12px;
        font-weight: 600;
        color: #0050b3;
        margin-bottom: 8px;
      }

      .mode-options {
        display: flex;
        gap: 16px;
      }

      .mode-option {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 13px;
        cursor: pointer;
        color: #333;
      }

      .mode-option input[type="radio"] {
        cursor: pointer;
      }

      .mode-option:hover {
        color: #1890ff;
      }

      .mode-option input[type="radio"]:checked + span {
        color: #1890ff;
        font-weight: 600;
      }
    `;

    // 先添加样式
    document.head.appendChild(style);

    // 再添加悬浮窗
    document.body.appendChild(floatWindow);

    // 初始化拖拽功能
    this.initFloatWindowDrag(floatWindow);

    // 绑定事件
    this.bindFloatWindowEvents(floatWindow);

    console.log('悬浮窗已创建');
  }

  // 初始化悬浮窗拖拽
  initFloatWindowDrag(floatWindow) {
    const header = floatWindow.querySelector('.float-window-header');
    let isDragging = false;
    let currentX = 0;
    let currentY = 0;
    let initialX = 0;
    let initialY = 0;

    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('.window-controls')) return;

      isDragging = true;
      initialX = e.clientX - currentX;
      initialY = e.clientY - currentY;
      floatWindow.style.transition = 'none';
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;

      e.preventDefault();
      currentX = e.clientX - initialX;
      currentY = e.clientY - initialY;

      floatWindow.style.transform = `translate(${currentX}px, ${currentY}px)`;
    });

    document.addEventListener('mouseup', () => {
      isDragging = false;
      floatWindow.style.transition = 'all 0.3s ease';
    });
  }

  // 绑定悬浮窗事件
  bindFloatWindowEvents(floatWindow) {
    let isMinimized = false;
    let dataCount = 0;
    let startTime = null;
    let timerInterval = null;

    // 控制按钮
    document.getElementById('toggleSize').addEventListener('click', () => {
      isMinimized = !isMinimized;
      const content = document.getElementById('windowContent');
      const minimized = document.getElementById('minimizedContent');
      const toggleBtn = document.getElementById('toggleSize');

      if (isMinimized) {
        content.style.display = 'none';
        minimized.style.display = 'flex';
        toggleBtn.textContent = '+';
        floatWindow.style.width = '200px';
        floatWindow.style.height = 'auto';
      } else {
        content.style.display = 'block';
        minimized.style.display = 'none';
        toggleBtn.textContent = '−';
        floatWindow.style.width = '350px';
        floatWindow.style.height = 'auto';
      }
    });

    document.getElementById('closeWindow').addEventListener('click', () => {
      floatWindow.style.display = 'none';
      this.addLog('悬浮窗已关闭');
    });

    document.getElementById('startBtn').addEventListener('click', () => {
      this.startCrawling();
      document.getElementById('crawlStatus').textContent = '抓取中';
      document.getElementById('startBtn').style.display = 'none';
      document.getElementById('stopBtn').style.display = 'block';

      // 如果是用户主页，显示进度条
      if (this.isUserPage()) {
        document.getElementById('progressItem').style.display = 'flex';
      }

      startTime = Date.now();
      timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const minutes = Math.floor(elapsed / 60);
        const seconds = elapsed % 60;
        document.getElementById('runTime').textContent =
          `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
      }, 1000);
    });

    document.getElementById('stopBtn').addEventListener('click', () => {
      this.stopCrawling();
      if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
    });

    document.getElementById('syncBtn').addEventListener('click', () => {
      this.syncToFeishu();
    });

    // 添加日志方法
    window.addFloatLog = (message, type = 'info') => {
      const logContent = document.getElementById('logContent');
      const logItem = document.createElement('div');
      logItem.className = `log-item ${type}`;
      const time = new Date().toLocaleTimeString();
      logItem.innerHTML = `<span style="color: #999;">[${time}]</span> ${message}`;
      logContent.appendChild(logItem);
      while (logContent.children.length > 20) {
        logContent.removeChild(logContent.firstChild);
      }
      logContent.scrollTop = logContent.scrollHeight;
    };

    // 更新数据计数
    window.updateFloatDataCount = (count) => {
      dataCount = count;
      document.getElementById('dataCount').textContent = count;
      document.getElementById('minimizedCount').textContent = count;
    };

    // 更新预览
    window.updateFloatPreview = (data) => {
      const previewContent = document.getElementById('previewContent');
      if (!data || data.length === 0) {
        previewContent.innerHTML = '<div class="no-data">暂无数据</div>';
        return;
      }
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
    };
  }

  // 添加日志到悬浮窗
  addLog(message, type = 'info') {
    if (window.addFloatLog) {
      window.addFloatLog(message, type);
    }
  }

  // 更新悬浮窗数据
  updateFloatWindow(count, newCount, latestData) {
    if (window.updateFloatDataCount) {
      window.updateFloatDataCount(count);
    }
    if (window.updateFloatPreview) {
      window.updateFloatPreview(latestData);
    }
    this.addLog(`新增 ${newCount} 条数据，总计 ${count} 条`, 'success');
  }

  // 同步到飞书
  async syncToFeishu() {
    this.addLog('正在准备同步数据...', 'info');

    try {
      // 获取本地存储的数据
      const result = await chrome.storage.local.get(['crawledData']);
      const data = result.crawledData || [];

      if (data.length === 0) {
        this.addLog('没有数据需要同步', 'warning');
        return;
      }

      this.addLog(`找到 ${data.length} 条数据，开始同步...`, 'info');

      // 发送到background进行同步
      const response = await chrome.runtime.sendMessage({
        action: 'saveToFeishu',
        data: data
      });

      // 统计结果
      const successCount = response.filter(r => r.success).length;
      const failCount = response.filter(r => !r.success).length;

      this.addLog(`同步完成：成功 ${successCount} 条，失败 ${failCount} 条`, 'success');

    } catch (error) {
      console.error('同步失败:', error);
      this.addLog('同步失败: ' + error.message, 'error');
    }
  }

  // HTML转义
  // HTML转义
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // 检测是否在用户主页
  isUserPage() {
    const url = window.location.href;
    // 匹配用户主页URL格式
    return url.includes('/user/profile/') ||
           url.includes('/user/') ||
           document.querySelector('[class*="user-home"], [class*="user-page"]');
  }

  // 获取预期的笔记总数
  getExpectedNotesCount() {
    // 尝试从页面元素获取笔记总数
    const countElements = document.querySelectorAll([
      '[class*="count"]',
      '[class*="stat"]',
      '[class*="number"]',
      '[data-testid="note-count"]'
    ].join(', '));

    for (const el of countElements) {
      const text = el.textContent.trim();
      // 匹配数字，可能包含单位（如 1.2k）
      const match = text.match(/(\d+(?:\.\d+)?[kK]?)\s*笔记/);
      if (match) {
        let count = match[1];
        if (count.includes('k') || count.includes('K')) {
          return Math.floor(parseFloat(count) * 1000);
        }
        return parseInt(count);
      }
    }
    return null;
  }

  // 开始自动滚动
  startAutoScroll() {
    if (this.autoScrolling) return;

    this.autoScrolling = true;
    this.scrollAttempt = 0;
    this.addLog('开始自动滚动加载更多笔记...', 'info');

    // 立即执行一次滚动
    this.autoScroll();
  }

  // 停止自动滚动
  stopAutoScroll() {
    this.autoScrolling = false;
    this.scrollAttempt = 0;
    console.log('停止自动滚动');

    // 如果是详细模式且有待处理的队列，开始详细抓取
    if (this.crawlMode === 'detail' && this.detailCrawlQueue.length > 0 && !this.isDetailCrawling) {
      this.addLog(`自动滚动完成，开始详细抓取 ${this.detailCrawlQueue.length} 个笔记...`, 'info');
      this.startDetailCrawl();
    }
  }

  // 自动滚动实现
  autoScroll() {
    if (!this.isCrawling || !this.autoScrolling) {
      return;
    }

    // 检查是否达到最大尝试次数
    if (this.scrollAttempt >= this.maxScrollAttempts) {
      this.addLog('已达到最大滚动次数，停止抓取', 'warning');
      this.stopAutoScroll();
      this.stopCrawling();
      return;
    }

    // 记录当前数据量
    const currentDataCount = this.crawledData.length;

    // 滚动到底部
    window.scrollTo({
      top: document.body.scrollHeight,
      behavior: 'smooth'
    });

    // 等待新内容加载
    setTimeout(() => {
      // 尝试点击"加载更多"按钮
      this.clickLoadMoreButton();

      // 再次抓取数据
      setTimeout(() => {
        let newDataCount = 0;

        if (this.crawlMode === 'detail') {
          // 详细模式：计算队列中的新数据
          const previousQueueLength = this.previousQueueLength || 0;
          newDataCount = this.detailCrawlQueue.length - previousQueueLength;
          this.previousQueueLength = this.detailCrawlQueue.length;

          // 如果有新数据加入队列
          if (newDataCount > 0) {
            this.emptyCrawlCount = 0;
            this.addLog(`第 ${this.scrollAttempt + 1} 次滚动，发现 ${newDataCount} 个新笔记`, 'info');
          }
        } else {
          // 快速模式：正常提取数据
          const pageData = this.extractCurrentPageData();
          newDataCount = this.crawledData.length - currentDataCount;

          if (newDataCount > 0) {
            this.emptyCrawlCount = 0;
            this.addLog(`第 ${this.scrollAttempt + 1} 次滚动，新增 ${newDataCount} 条数据`, 'success');
          }
        }

        if (newDataCount === 0) {
          this.emptyCrawlCount++;
          this.addLog(`第 ${this.scrollAttempt + 1} 次滚动，未发现新数据`, 'info');
        }

        // 更新进度
        this.updateProgress();

        // 详细模式下，检查是否有待处理的笔记
        if (this.crawlMode === 'detail') {
          if (this.notesToProcess.length > 0 && !this.processingDetails) {
            // 有新发现的笔记，开始处理
            this.addLog(`发现 ${this.notesToProcess.length} 个新笔记，开始处理...`, 'info');
            this.processCurrentPageNotes();
            return; // 不继续滚动，等待处理完成
          } else if (this.processingDetails) {
            // 正在处理中，等待
            this.addLog(`正在处理第 ${this.currentProcessingIndex + 1} 个笔记...`, 'info');
            setTimeout(() => this.autoScroll(), 2000);
            return;
          }
        }

        // 检查是否应该停止
        if (this.shouldStopScrolling()) {
          this.stopAutoScroll();
          // 如果是详细模式且还有队列，等待详细抓取完成
          if (this.crawlMode === 'detail' && this.detailCrawlQueue.length > 0) {
            this.addLog('等待详细抓取完成...', 'info');
          } else {
            this.stopCrawling();
          }
        } else {
          // 继续下一次滚动
          this.scrollAttempt++;
          // 详细模式下使用更长的间隔
          const interval = this.crawlMode === 'detail' ? 5000 : 2000;
          setTimeout(() => this.autoScroll(), interval); // 根据模式调整间隔
        }
      }, 1500);
    }, 1000);
  }

  // 点击加载更多按钮
  clickLoadMoreButton() {
    // 常见的加载更多按钮选择器
    const selectors = [
      'button[class*="load"]',
      'button[class*="more"]',
      '[class*="load-more"]',
      '[data-testid="load-more"]',
      'button[aria-label*="加载"]',
      'button[aria-label*="更多"]',
      '.paginate-btn',  // 分页按钮
      '.next-page',     // 下一页
      '[class*="next"]' // 下一页
    ];

    // 查找所有可能的按钮
    const buttons = [];
    selectors.forEach(selector => {
      const elements = document.querySelectorAll(selector);
      elements.forEach(el => {
        if (el.offsetParent !== null && el.textContent.includes('更多')) {
          buttons.push(el);
        }
      });
    });

    // 去重
    const uniqueButtons = [...new Set(buttons)];

    if (uniqueButtons.length > 0) {
      console.log('找到加载更多按钮，点击它');
      uniqueButtons[0].click();
      return true;
    }

    return false;
  }

  // 更新进度
  updateProgress() {
    const progress = document.getElementById('crawlProgress');
    if (progress) {
      if (this.expectedNotesCount) {
        const percentage = Math.floor((this.crawledData.length / this.expectedNotesCount) * 100);
        progress.textContent = `${this.crawledData.length}/${this.expectedNotesCount} (${percentage}%)`;
      } else {
        progress.textContent = `${this.crawledData.length} 条笔记`;
      }
    }
  }

  // 判断是否应该停止滚动
  shouldStopScrolling() {
    // 达到预期数量
    if (this.expectedNotesCount && this.crawledData.length >= this.expectedNotesCount) {
      this.addLog('已抓取到预期数量的笔记', 'success');
      return true;
    }

    // 连续多次无新数据
    if (this.emptyCrawlCount >= 5) {
      // 检查是否到达页面底部
      if (this.isAtPageBottom()) {
        this.addLog('已到达页面底部，没有更多数据', 'info');
        return true;
      }

      // 详细模式特殊处理：如果连续5次滚动都没有新笔记添加到队列
      if (this.crawlMode === 'detail' && this.notesToProcess.length === 0) {
        this.addLog('连续5次滚动未发现新笔记，停止抓取', 'info');
        return true;
      }

      // 快速模式：连续5次无新数据直接停止
      if (this.crawlMode === 'quick') {
        this.addLog('连续5次滚动未发现新数据，停止抓取', 'info');
        return true;
      }
    }

    // 检查是否有"没有更多了"的提示
    if (this.hasNoMoreContent()) {
      this.addLog('检测到"没有更多内容"提示', 'info');
      return true;
    }

    // 检查是否达到最大滚动次数
    if (this.scrollAttempt >= this.maxScrollAttempts) {
      this.addLog(`已达到最大滚动次数 (${this.maxScrollAttempts}次)，停止抓取`, 'warning');
      return true;
    }

    return false;
  }

  // 检查是否到达页面底部
  isAtPageBottom() {
    const scrollHeight = document.body.scrollHeight;
    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    const clientHeight = document.documentElement.clientHeight;

    // 距离底部小于200px认为到达底部
    return scrollHeight - (scrollTop + clientHeight) < 200;
  }

  // 检查是否有"没有更多内容"的提示
  hasNoMoreContent() {
    const noMoreTexts = ['没有更多了', '已到底部', '全部加载完成', '没有更多内容'];
    const pageText = document.body.innerText;

    return noMoreTexts.some(text => pageText.includes(text));
  }

  // 添加到详细抓取队列
  addToDetailCrawlQueue(url, element) {
    if (!this.processedUrls.has(url)) {
      const basicData = this.extractBasicNoteData(element);
      this.detailCrawlQueue.push({
        url: url,
        element: element,
        basicData: basicData
      });
      this.processedUrls.add(url);
      console.log(`➕ [详细抓取] 添加到队列: ${basicData.title}, 队列长度: ${this.detailCrawlQueue.length}`);
    }
  }

  // 提取基本笔记数据（用于快速模式）
  extractBasicNoteData(element) {
    // 获取链接
    const exploreLink = element.querySelector('a[href*="/explore/"]') || element.querySelector('a');
    const url = exploreLink?.href || window.location.href;

    // 提取标题
    const titleElement = element.querySelector('h3, h4, h5, h6, [class*="title"], [class*="subject"]');
    const title = titleElement ? titleElement.textContent.trim() : '';

    // 提取作者
    const authorElement = element.querySelector('[class*="author"], [class*="nickname"], [class*="user"]');
    const author = authorElement ? authorElement.textContent.trim() : '';

    // 提取点赞数
    const likeElement = element.querySelector('[class*="like"], [class*="heart"]');
    const likes = this.extractNumber(likeElement);

    return {
      url: url,
      title: title,
      author: author,
      likes: likes
    };
  }

  // 开始详细抓取
  startDetailCrawl() {
    console.log(`🚀 [详细抓取] 开始详细抓取，队列长度: ${this.detailCrawlQueue.length}`);
    if (this.isDetailCrawling || this.detailCrawlQueue.length === 0) {
      console.log(`🚫 [详细抓取] 已在抓取中或队列为空`);
      return;
    }

    this.isDetailCrawling = true;
    this.processNextInQueue();
  }

  // 处理队列中的下一个
  async processNextInQueue() {
    console.log(`🔄 [详细抓取] 处理队列中的下一个，剩余队列: ${this.detailCrawlQueue.length}`);
    if (!this.isCrawling || this.detailCrawlQueue.length === 0) {
      console.log(`🛑 [详细抓取] 停止处理 - isCrawling: ${this.isCrawling}, 队列空: ${this.detailCrawlQueue.length === 0}`);
      this.isDetailCrawling = false;
      // 如果队列已处理完且自动滚动已停止，则完全停止抓取
      if (!this.autoScrolling) {
        this.addLog('详细抓取全部完成！', 'success');
        this.stopCrawling();
      }
      return;
    }

    const item = this.detailCrawlQueue.shift();
    console.log(`📝 [详细抓取] 处理笔记: ${item.basicData.title.substring(0, 30)}...`);
    this.addLog(`正在抓取详情: ${item.basicData.title.substring(0, 20)}...`, 'info');

    try {
      // 点击笔记元素打开详情层
      console.log(`🖱️ [详细抓取] 准备点击笔记元素...`);
      const clicked = this.clickNoteElement(item.element);
      console.log(`✅ [详细抓取] 点击结果: ${clicked}`);

      if (!clicked) {
        this.addLog('无法打开笔记详情，跳过', 'warning');
        // 继续处理下一个
        setTimeout(() => this.processNextInQueue(), 1000);
        return;
      }

      // 等待详情层加载
      await this.sleep(1000);

      // 查找详情层
      const modal = await this.waitForDetailModal();

      if (!modal) {
        this.addLog('未找到详情弹窗，跳过', 'warning');
        // 继续处理下一个
        setTimeout(() => this.processNextInQueue(), 1000);
        return;
      }

      // 提取详情数据
      const detailData = await this.extractDetailFromModal(modal);

      // 关闭详情层
      await this.closeDetailModal(modal);

      // 等待关闭动画
      await this.sleep(500);

      // 合并数据
      const completeData = {
        ...item.basicData,
        ...detailData
      };

      // 添加到抓取结果
      this.crawledData.push(completeData);
      this.addLog(`详情抓取完成: ${completeData.title}`, 'success');

      // 更新悬浮窗
      this.updateFloatWindow(this.crawledData.length, 1, this.crawledData.slice(-3));

    } catch (error) {
      console.error('详细抓取失败:', error);
      this.addLog(`详情抓取失败: ${error.message}`, 'error');

      // 尝试关闭可能打开的详情层
      this.closeAnyOpenModal();
    }

    // 继续处理下一个
    setTimeout(() => this.processNextInQueue(), 2000);
  }

  // 获取当前页面的所有笔记（仅基本信息）
  getCurrentPageNotes() {
    const notes = [];
    const noteElements = document.querySelectorAll(this.selectors.join(', '));

    noteElements.forEach(element => {
      // 跳过已经处理过的元素
      if (element.hasAttribute('data-processed')) {
        return;
      }

      const url = this.extractNoteUrl(element);
      if (url && !this.processedUrls.has(url)) {
        const basicData = this.extractBasicNoteData(element);
        basicData.url = url;

        notes.push({
          element: element,
          url: url,
          basicData: basicData
        });
      }
    });

    return notes;
  }

  // 提取笔记URL
  extractNoteUrl(element) {
    // 根据实际HTML结构，使用第二个链接（cover链接）
    const links = element.querySelectorAll('a');
    let url = null;

    if (links.length >= 2) {
      // 优先使用第二个链接（cover mask ld）
      const targetLink = links[1];
      url = targetLink.href;
      console.log('🎯 使用第二个链接（cover）:', url);
    } else if (links.length === 1) {
      // 如果只有一个链接，检查是否是/explore/链接
      const targetLink = links[0];
      url = targetLink.href;
      console.log('🎯 使用唯一链接:', url);
    }

    // 如果还是没有URL，尝试查找/explore/链接
    if (!url) {
      const exploreLink = element.querySelector('a[href*="/explore/"]');
      if (exploreLink) {
        url = exploreLink.href;
        console.log('🎯 使用 explore 链接:', url);
      }
    }

    return url;
  }

  // 顺序处理当前页面的笔记
  async processCurrentPageNotes() {
    if (this.processingDetails) {
      return;
    }

    // 获取当前页面的所有未处理笔记
    const currentPageNotes = this.getCurrentPageNotes();
    const totalCount = currentPageNotes.length;

    if (totalCount === 0) {
      console.log('📄 [页面处理] 当前页面没有新的笔记需要处理');
      // 没有新笔记，继续滚动
      this.emptyCrawlCount++;
      if (this.emptyCrawlCount >= 5) {
        this.addLog('连续5次没有新笔记，停止抓取', 'info');
        this.stopCrawling();
      } else {
        setTimeout(() => this.autoScroll(), 2000);
      }
      return;
    }

    console.log(`📄 [页面处理] 发现 ${totalCount} 个新笔记，开始处理...`);
    this.addLog(`发现 ${totalCount} 个新笔记，开始处理...`, 'info');
    this.processingDetails = true;
    this.emptyCrawlCount = 0; // 重置空计数

    // 逐个处理笔记
    for (let i = 0; i < totalCount; i++) {
      if (!this.isCrawling) break;

      const noteInfo = currentPageNotes[i];
      this.currentProcessingIndex = i;

      // 标记元素为已处理，避免重复
      noteInfo.element.setAttribute('data-processed', 'true');

      await this.processSingleNote(noteInfo.element, noteInfo.url, i + 1, totalCount, noteInfo.basicData);
    }

    // 当前页面处理完成
    console.log('📄 [页面完成] 当前页面所有笔记已处理完成');
    this.addLog(`当前页面 ${totalCount} 个笔记处理完成，准备翻页...`, 'info');

    // 重置状态
    this.currentProcessingIndex = 0;
    this.processingDetails = false;

    // 继续自动滚动获取下一页
    if (this.isCrawling) {
      this.addLog('开始自动滚动获取更多笔记...', 'info');
      this.autoScrolling = true;

      // 延迟一下再滚动，确保页面状态正确
      setTimeout(() => {
        this.autoScroll();
      }, 2000);
    }
  }

  // 处理单个笔记
  async processSingleNote(element, url, index, totalCount, basicData = null) {
    this.processingDetails = true;

    try {
      // 获取基本信息（如果没有传入）
      if (!basicData) {
        basicData = this.extractBasicNoteData(element);
      }
      console.log(`📝 [${index}/${totalCount}] ${basicData.title.substring(0, 30)}...`);

      // 先关闭任何已打开的弹窗
      this.closeAnyOpenModal();
      await this.sleep(300);

      // 点击笔记
      const clicked = this.clickNoteElement(element);
      if (!clicked) {
        console.log('❌ 点击失败，跳过');
        this.addLog(`第 ${index} 个笔记点击失败`, 'warning');
        return;
      }

      // 等待弹窗出现
      await this.sleep(1500);

      // 查找弹窗 - 使用您提供的ID
      const modal = document.getElementById('noteContainer');
      if (!modal) {
        console.log('❌ 未找到弹窗 noteContainer，跳过');
        this.addLog(`第 ${index} 个笔记未找到弹窗`, 'warning');
        return;
      }

      console.log('✅ 找到弹窗 noteContainer');

      // 提取详情
      const detailData = await this.extractDetailFromModal(modal);
      console.log(`✅ [详情提取] 获取到完整数据`);

      // 关闭弹窗
      await this.closeDetailModal(modal);
      await this.sleep(500);

      // 合并数据
      const completeData = {
        ...basicData,
        ...detailData
      };

      // 保存数据
      if (!this.processedUrls.has(url)) {
        this.crawledData.push(completeData);
        this.processedUrls.add(url);

        // 立即发送到后台保存
        chrome.runtime.sendMessage({
          action: 'crawlComplete',
          data: [completeData]
        });

        // 更新UI
        this.updateFloatWindow(this.crawledData.length, 1, this.crawledData.slice(-3));
        this.addLog(`✅ [${index}] ${completeData.title.substring(0, 20)}...`, 'success');
      }

    } catch (error) {
      console.error(`处理第 ${index} 个笔记失败:`, error);
      this.addLog(`第 ${index} 个笔记处理失败: ${error.message}`, 'error');
    } finally {
      this.processingDetails = false;
    }
  }

  // 检查当前页面是否处理完成
  checkIfPageComplete() {
    // 如果当前没有正在处理的详情，且距离上次处理已经超过2秒
    if (this.currentProcessingCount === 0 && !this.pageProcessingScheduled) {
      this.pageProcessingScheduled = true;
      setTimeout(() => {
        if (this.currentProcessingCount === 0) {
          console.log('📄 [页面完成] 当前页面所有笔记已处理完成');
          this.addLog('当前页面处理完成，准备翻页...', 'info');
          this.pageProcessingScheduled = false;
        }
      }, 2000);
    }
  }

  // 从当前页面提取详情数据
  async extractDetailDataFromCurrentPage() {
    // 等待页面完全加载
    await this.sleep(2000);

    const detailData = {
      content: this.extractNoteContent(document),
      tags: this.extractNoteTags(document),
      images: this.extractNoteImages(document),
      publishTime: this.extractPublishTime(document),
      comments: this.extractCommentCount(document),
      collects: this.extractCollectCount(document)
    };

    return detailData;
  }

  // 提取详情页数据（保留原方法用于兼容）
  async extractDetailData(tab) {
    return new Promise((resolve, reject) => {
      // 设置超时
      const timeout = setTimeout(() => {
        reject(new Error('详情页加载超时'));
      }, 10000);

      // 尝试从新标签页获取数据
      const checkInterval = setInterval(() => {
        try {
          if (tab.closed) {
            clearTimeout(timeout);
            clearInterval(checkInterval);
            reject(new Error('标签页已关闭'));
            return;
          }

          // 检查是否可以访问
          try {
            const content = tab.document.body.innerText;
            if (content && content.length > 100) {
              clearTimeout(timeout);
              clearInterval(checkInterval);

              // 提取详情数据
              const detailData = {
                content: this.extractNoteContent(tab.document),
                tags: this.extractNoteTags(tab.document),
                images: this.extractNoteImages(tab.document),
                publishTime: this.extractPublishTime(tab.document),
                comments: this.extractCommentCount(tab.document),
                collects: this.extractCollectCount(tab.document)
              };

              resolve(detailData);
            }
          } catch (e) {
            // 跨域限制，使用其他方法
          }
        } catch (e) {
          // 继续等待
        }
      }, 1000);
    });
  }

  // 提取笔记内容
  extractNoteContent(doc) {
    const selectors = [
      '[class*="content"]',
      '[class*="desc"]',
      '[class*="text"]',
      'article',
      '.note-text'
    ];

    for (const selector of selectors) {
      const element = doc.querySelector(selector);
      if (element && element.textContent.length > 10) {
        return element.textContent.trim();
      }
    }

    return '';
  }

  // 提取标签
  extractNoteTags(doc) {
    const tagElements = doc.querySelectorAll('[class*="tag"], a[href*="/tag/"]');
    const tags = [];

    tagElements.forEach(el => {
      const tag = el.textContent.trim().replace('#', '');
      if (tag && tag.length > 0 && tag.length < 20) {
        tags.push(tag);
      }
    });

    return tags;
  }

  // 提取所有图片
  extractNoteImages(doc) {
    const images = [];
    const imgElements = doc.querySelectorAll('img[src*="xiaohongshu"], img[src*="xhscdn"]');

    imgElements.forEach(img => {
      const src = img.src || img.dataset.src;
      if (src && !images.includes(src)) {
        images.push(src);
      }
    });

    return images;
  }

  // 提取发布时间
  extractPublishTime(doc) {
    const timeElements = doc.querySelectorAll('time, [class*="time"], [class*="date"]');

    for (const el of timeElements) {
      const timeText = el.textContent || el.getAttribute('datetime');
      if (timeText) {
        return timeText.trim();
      }
    }

    return '';
  }

  // 提取评论数
  extractCommentCount(doc) {
    const commentElement = doc.querySelector('[class*="comment"], [data-testid*="comment"]');
    return this.extractNumber(commentElement);
  }

  // 提取收藏数
  extractCollectCount(doc) {
    const collectElement = doc.querySelector('[class*="collect"], [class*="favorite"], [class*="star"]');
    return this.extractNumber(collectElement);
  }

  // 辅助函数：延时
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // 点击笔记元素
  clickNoteElement(element) {
    try {
      // 根据实际HTML结构，查找第二个链接（cover链接）
      const links = element.querySelectorAll('a');
      let targetLink = null;

      if (links.length >= 2) {
        // 优先使用第二个链接（cover mask ld）
        targetLink = links[1];
        console.log('🎯 使用第二个链接（cover）');
      } else if (links.length === 1) {
        // 如果只有一个链接，使用它
        targetLink = links[0];
        console.log('🎯 使用唯一链接');
      } else {
        // 如果没有链接，点击整个元素
        targetLink = element;
        console.log('🎯 点击整个元素');
      }

      // 记录点击信息
      console.log('🖱️ 准备点击:', targetLink.className || targetLink.tagName);
      if (targetLink.href) {
        console.log('🖱️ 链接:', targetLink.href);
      }

      // 模拟点击事件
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

  // 等待详情弹窗出现
  async waitForDetailModal() {
    let attempts = 0;
    const maxAttempts = 20; // 最多等待2秒

    while (attempts < maxAttempts) {
      // 直接使用 noteContainer ID
      const modal = document.getElementById('noteContainer');
      if (modal && modal.offsetParent !== null) {
        console.log('✅ 找到弹窗: noteContainer');
        return modal;
      }

      attempts++;
      await this.sleep(100);
    }

    return null;
  }

  // 从弹窗中提取详情数据
  async extractDetailFromModal(modal) {
    // 等待内容加载
    await this.sleep(800);

    console.log('🔍 开始提取弹窗详情数据...');

    const detailData = {
      // 基本信息
      title: this.extractModalTitle(modal),
      content: this.extractModalContent(modal),

      // 作者信息
      author: this.extractModalAuthor(modal),
      authorId: this.extractModalAuthorId(modal),
      authorUrl: this.extractModalAuthorUrl(modal),

      // 互动数据
      likes: this.extractModalLikes(modal),
      comments: this.extractModalCommentCount(modal),
      collects: this.extractModalCollectCount(modal),
      shares: this.extractModalShareCount(modal),

      // 媒体内容
      images: this.extractModalImages(modal),
      imageCount: this.extractModalImageCount(modal),
      video: this.extractModalVideo(modal),

      // 标签和话题
      tags: this.extractModalTags(modal),
      topics: this.extractModalTopics(modal),

      // 时间信息
      publishTime: this.extractModalPublishTime(modal),
      publishTimeRaw: this.extractModalPublishTimeRaw(modal),

      // 位置信息
      location: this.extractModalLocation(modal),

      // 其他信息
      noteType: this.extractModalNoteType(modal),
      music: this.extractModalMusic(modal),
      relatedNotes: this.extractModalRelatedNotes(modal),

      // 商品信息（如果有）
      products: this.extractModalProducts(modal),

      // URL
      url: this.extractModalUrl(modal)
    };

    console.log('✅ 弹窗详情数据提取完成:', {
      title: detailData.title?.substring(0, 30) + '...',
      author: detailData.author,
      likes: detailData.likes,
      comments: detailData.comments,
      images: detailData.images?.length || 0,
      tags: detailData.tags?.length || 0
    });

    return detailData;
  }

  // 从弹窗提取标题
  extractModalTitle(modal) {
    const titleElement = modal.querySelector('#detail-title');
    if (titleElement) {
      return titleElement.textContent.trim();
    }
    return '';
  }

  // 从弹窗提取内容
  extractModalContent(modal) {
    const descElement = modal.querySelector('#detail-desc');
    if (descElement) {
      const noteTexts = descElement.querySelectorAll('.note-text');
      if (noteTexts.length > 0) {
        return Array.from(noteTexts).map(el => el.textContent.trim()).join('\n');
      }
      return descElement.textContent.trim();
    }

    // 备用选择器
    const selectors = [
      '[class*="content"]',
      '[class*="desc"]',
      '[class*="text"]',
      'article',
      '.note-text',
      '[data-testid="content"]'
    ];

    for (const selector of selectors) {
      const element = modal.querySelector(selector);
      if (element && element.textContent.length > 10) {
        return element.textContent.trim();
      }
    }

    return '';
  }

  // 从弹窗提取标签
  extractModalTags(modal) {
    const tagElements = modal.querySelectorAll('[class*="tag"], a[href*="/tag/"], [data-testid="tag"]');
    const tags = new Set(); // 使用 Set 避免重复

    tagElements.forEach(el => {
      const tag = el.textContent.trim().replace('#', '');
      // 过滤掉明显的非标签内容
      if (tag && tag.length > 0 && tag.length < 20 &&
          !tag.includes('作者') && !tag.includes('发布') &&
          !tag.includes('评论') && !tag.includes('收藏')) {
        tags.add(tag);
      }
    });

    return Array.from(tags);
  }

  // 从弹窗提取图片
  extractModalImages(modal) {
    const images = [];

    // 优先查找 swiper-slide 中的图片
    const slideImages = modal.querySelectorAll('.swiper-slide .note-slider-img');
    slideImages.forEach(img => {
      const src = img.src || img.dataset.src;
      if (src && src.includes('xiaohongshu.com') && !images.includes(src)) {
        // 尝试获取高清图片
        const hdSrc = src.replace(/\/\d+x\d+/, '/original');
        images.push(hdSrc);
      }
    });

    // 备用：查找所有小红书图片
    if (images.length === 0) {
      const imgElements = modal.querySelectorAll('img[src*="xiaohongshu"], img[src*="xhscdn"]');
      imgElements.forEach(img => {
        const src = img.src || img.dataset.src;
        if (src && !images.includes(src)) {
          const hdSrc = src.replace(/\/\d+x\d+/, '/original');
          images.push(hdSrc);
        }
      });
    }

    return images;
  }

  // 从弹窗提取作者信息
  extractModalAuthor(modal) {
    // 尝试多种选择器
    const selectors = [
      '.author-wrapper .author-name',
      '.author-name',
      '[class*="author"] [class*="name"]',
      '.user-name',
      '[data-testid="author-name"]'
    ];

    for (const selector of selectors) {
      const nameElement = modal.querySelector(selector);
      if (nameElement && nameElement.textContent.trim()) {
        return nameElement.textContent.trim();
      }
    }

    // 如果还是没找到，尝试从作者链接中提取
    const authorLink = modal.querySelector('.author-wrapper a, [class*="author"] a');
    if (authorLink) {
      // 可能作者名在链接的文本中
      const text = authorLink.textContent.trim();
      if (text && text.length > 0 && text.length < 50) {
        return text;
      }
    }

    return '';
  }

  // 从弹窗提取点赞数
  extractModalLikes(modal) {
    // 1. 检查 engage-bar 区域的 like-wrapper（最准确的位置）
    const engageBar = modal.querySelector('.engage-bar, .engage-bar-container, [class*="engage"]');
    if (engageBar) {
      // 查找 like-wrapper 元素
      const likeWrapper = engageBar.querySelector('.like-wrapper');
      if (likeWrapper) {
        const countSpan = likeWrapper.querySelector('.count');
        if (countSpan) {
          const num = this.extractNumber(countSpan);
          if (num > 0) {
            return num;
          }
        }
      }

      // 备用：查找 engage-bar 中的所有 .count 元素，第一个通常是点赞数
      const countSpans = engageBar.querySelectorAll('.count');
      if (countSpans.length >= 3) {
        // 通常是：点赞数、收藏数、评论数
        const likesCount = this.extractNumber(countSpans[0]);
        if (likesCount > 0) {
          return likesCount;
        }
      }
    }

    // 3. 查找所有包含点赞信息的元素
    const likeContainers = modal.querySelectorAll('.info, [class*="info"], [class*="like-container"], [class*="interact"]');

    for (const container of likeContainers) {
      const text = container.textContent.trim();
      // 匹配各种可能的格式
      const patterns = [
        /赞\s*(\d+)/,
        /(\d+)\s*赞/,
        /喜欢\s*(\d+)/,
        /(\d+)\s*喜欢/,
        /❤️\s*(\d+)/,
        /♥\s*(\d+)/
      ];

      for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match) {
          return parseInt(match[1]);
        }
      }
    }

    // 4. 尝试其他选择器
    const selectors = [
      '.engage-bar-container button[class*="like"]',
      '.engage-bar-container button[class*="heart"]',
      '[class*="like"] button',
      '[class*="heart"] button',
      'button[aria-label*="喜欢"]',
      'button[data-testid="like"]',
      '[class*="like"] span',
      '[class*="heart"] span'
    ];

    for (const selector of selectors) {
      const element = modal.querySelector(selector);
      if (element) {
        const num = this.extractNumber(element);
        if (num > 0) {
          return num;
        }
      }
    }

    // 5. 查找图片容器上方的区域
    const imageContainer = modal.querySelector('.swiper, .slider, [class*="image"], [class*="photo"], .note-media');
    if (imageContainer) {
      // 向上查找可能包含点赞数的元素
      let current = imageContainer;
      while (current && current !== modal) {
        const prev = current.previousElementSibling;
        if (prev) {
          const text = prev.textContent.trim();
          if (text && text.match(/\d+/)) {
            const numbers = text.match(/\d+/);
            if (numbers && numbers.length > 0) {
              // 检查上下文是否表明这是点赞数
              if (text.includes('赞') || text.includes('喜欢') || text.length < 20) {
                return parseInt(numbers[0]);
              }
            }
          }
          break;
        }
        current = current.parentElement;
      }
    }

    // 6. 最后尝试：查找所有可能的数字元素
    const possibleNumbers = modal.querySelectorAll('span, div');
    for (const el of possibleNumbers) {
      const text = el.textContent.trim();
      if (text.match(/^\d+$/) && parseInt(text) < 10000) {
        // 检查是否在点赞相关的区域
        const parent = el.closest('.info, [class*="like"], [class*="interact"], [class*="bar"]');
        if (parent) {
          return parseInt(text);
        }
      }
    }

    // 7. 如果都没找到，检查评论区的点赞数（作为最后手段）
    const commentLikes = modal.querySelectorAll('.comment-item [class*="like"], .comment-item button');
    let totalCommentLikes = 0;
    let commentLikeCount = 0;

    for (const commentLike of commentLikes) {
      const num = this.extractNumber(commentLike);
      if (num > 0) {
        totalCommentLikes += num;
        commentLikeCount++;
      }
    }

    // 如果有评论点赞但没有主点赞数，可能是主笔记没有单独的点赞数显示
    if (commentLikeCount > 0) {
      console.log('只找到评论点赞数，未找到主笔记点赞数');
    }

    return 0;
  }

  // 从弹窗提取发布时间
  extractModalPublishTime(modal) {
    const timeElements = modal.querySelectorAll('time, [class*="time"], [class*="date"], [data-testid="publish-time"]');

    for (const el of timeElements) {
      const timeText = el.textContent || el.getAttribute('datetime');
      if (timeText) {
        return timeText.trim();
      }
    }

    return '';
  }

  // 从弹窗提取评论数
  extractModalCommentCount(modal) {
    // 新发现：评论数可能在 div.total 中，格式如 "共 48 条评论"
    const totalElement = modal.querySelector('.total');
    if (totalElement) {
      const text = totalElement.textContent.trim();
      const match = text.match(/共\s*(\d+)\s*条评论/);
      if (match) {
        return parseInt(match[1]);
      }
    }

    const engageBar = modal.querySelector('.engage-bar-container');
    if (engageBar) {
      const commentButton = engageBar.querySelector('button[class*="comment"]');
      if (commentButton) {
        return this.extractNumber(commentButton);
      }
    }
    // 备用选择器
    const commentElement = modal.querySelector('[class*="comment"], [data-testid*="comment"], button[aria-label*="评论"]');
    return this.extractNumber(commentElement);
  }

  // 从弹窗提取收藏数
  extractModalCollectCount(modal) {
    // 1. 检查 engage-bar 区域的收藏元素
    const engageBar = modal.querySelector('.engage-bar, .engage-bar-container, [class*="engage"]');
    if (engageBar) {
      // 查找收藏相关的 wrapper 或元素
      const collectWrapper = engageBar.querySelector('[id*="collect"], [class*="collect"], [class*="star"], [class*="favorite"]');
      if (collectWrapper) {
        const countSpan = collectWrapper.querySelector('.count');
        if (countSpan) {
          const num = this.extractNumber(countSpan);
          if (num > 0) {
            return num;
          }
        }
      }

      // 备用：查找 engage-bar 中的所有 .count 元素，第二个通常是收藏数
      const countSpans = engageBar.querySelectorAll('.count');
      if (countSpans.length >= 3) {
        // 通常是：点赞数、收藏数、评论数
        const collectCount = this.extractNumber(countSpans[1]);
        if (collectCount > 0) {
          return collectCount;
        }
      }
    }

    // 备用选择器
    const collectElement = modal.querySelector('[class*="collect"], [class*="favorite"], [class*="star"], button[aria-label*="收藏"]');
    return this.extractNumber(collectElement);
  }

  // 新增的弹窗数据提取方法

  // 从弹窗提取作者ID
  extractModalAuthorId(modal) {
    const authorLink = modal.querySelector('.author-wrapper a');
    if (authorLink && authorLink.href) {
      const match = authorLink.href.match(/\/user\/profile\/([a-f0-9]+)/);
      if (match) {
        return match[1];
      }
    }
    return '';
  }

  // 从弹窗提取作者URL
  extractModalAuthorUrl(modal) {
    const authorLink = modal.querySelector('.author-wrapper a');
    if (authorLink) {
      return authorLink.href;
    }
    return '';
  }

  // 从弹窗提取分享数
  extractModalShareCount(modal) {
    const shareElement = modal.querySelector('[class*="share"], button[aria-label*="分享"], [data-testid*="share"]');
    return this.extractNumber(shareElement);
  }

  // 从弹窗提取图片数量
  extractModalImageCount(modal) {
    // 查找分页指示器
    const pagination = modal.querySelector('.swiper-pagination, .pagination, [class*="indicator"]');
    if (pagination) {
      const text = pagination.textContent;
      const match = text.match(/(\d+)\s*\/\s*(\d+)/);
      if (match) {
        return parseInt(match[2]);
      }
    }
    // 备用：直接计算图片数量
    const images = modal.querySelectorAll('.swiper-slide img, .note-slider-img');
    return images.length;
  }

  // 从弹窗提取视频信息
  extractModalVideo(modal) {
    const videoElement = modal.querySelector('video');
    if (videoElement) {
      return {
        url: videoElement.src || videoElement.dataset.src,
        poster: videoElement.poster,
        duration: videoElement.duration,
        width: videoElement.videoWidth,
        height: videoElement.videoHeight
      };
    }
    return null;
  }

  // 从弹窗提取话题
  extractModalTopics(modal) {
    const topicElements = modal.querySelectorAll('a[href*="/topic/"], [class*="topic"]');
    const topics = [];
    topicElements.forEach(el => {
      const topic = el.textContent.trim().replace('#', '');
      if (topic && topic.length > 0 && !topics.includes(topic)) {
        topics.push(topic);
      }
    });
    return topics;
  }

  // 从弹窗提取原始发布时间文本
  extractModalPublishTimeRaw(modal) {
    const timeElement = modal.querySelector('[class*="time"], [class*="date"], time, [class*="publish"]');
    if (timeElement) {
      return timeElement.textContent.trim();
    }
    return '';
  }

  // 从弹窗提取位置信息
  extractModalLocation(modal) {
    const locationElement = modal.querySelector('[class*="location"], [class*="address"], [data-testid="location"]');
    if (locationElement) {
      return locationElement.textContent.trim();
    }
    return '';
  }

  // 从弹窗提取笔记类型
  extractModalNoteType(modal) {
    // 判断笔记类型
    if (modal.querySelector('video')) {
      return 'video';
    }
    const images = modal.querySelectorAll('.swiper-slide img, .note-slider-img');
    if (images.length > 1) {
      return 'multi_image';
    }
    if (images.length === 1) {
      return 'single_image';
    }
    return 'text';
  }

  // 从弹窗提取音乐信息
  extractModalMusic(modal) {
    const musicElement = modal.querySelector('[class*="music"], [data-testid="music"]');
    if (musicElement) {
      const title = musicElement.querySelector('[class*="title"]')?.textContent.trim() || '';
      const author = musicElement.querySelector('[class*="author"]')?.textContent.trim() || '';
      return {
        title: title,
        author: author,
        url: musicElement.querySelector('a')?.href || ''
      };
    }
    return null;
  }

  // 从弹窗提取相关笔记
  extractModalRelatedNotes(modal) {
    const relatedSection = modal.querySelector('[class*="related"], [data-testid="related"]');
    if (relatedSection) {
      const relatedNotes = [];
      const noteItems = relatedSection.querySelectorAll('[class*="note-item"], [class*="related-item"]');
      noteItems.forEach(item => {
        const title = item.querySelector('[class*="title"]')?.textContent.trim() || '';
        const url = item.querySelector('a')?.href || '';
        if (title && url) {
          relatedNotes.push({ title, url });
        }
      });
      return relatedNotes;
    }
    return [];
  }

  // 从弹窗提取商品信息
  extractModalProducts(modal) {
    const productElements = modal.querySelectorAll('[class*="product"], [class*="goods"], [data-testid="product"]');
    const products = [];
    productElements.forEach(el => {
      const title = el.querySelector('[class*="title"]')?.textContent.trim() || '';
      const price = el.querySelector('[class*="price"]')?.textContent.trim() || '';
      const url = el.querySelector('a')?.href || '';
      if (title) {
        products.push({ title, price, url });
      }
    });
    return products;
  }

  // 从弹窗提取笔记URL
  extractModalUrl(modal) {
    // 尝试从分享按钮或链接中提取
    const shareButton = modal.querySelector('[class*="share"], button[aria-label*="分享"]');
    if (shareButton) {
      // 点击分享按钮可能会显示URL
      // 这里只是一个示例，实际可能需要更复杂的逻辑
      const currentUrl = window.location.href;
      if (currentUrl.includes('/explore/')) {
        return currentUrl;
      }
    }
    // 从meta标签或其它地方提取
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      return canonical.href;
    }
    return window.location.href;
  }

  // 关闭详情弹窗
  closeDetailModal(modal) {
    console.log('🔄 正在关闭弹窗...');

    // 1. 首先尝试通过最外层的 note-detail-mask 查找
    const mask = modal.closest('.note-detail-mask');
    if (mask) {
      console.log('✅ 找到 note-detail-mask 层');

      // 在 mask 层查找关闭按钮 - 根据用户提供的HTML结构
      const closeButton = mask.querySelector('.close-circle') ||
                         mask.querySelector('.close-mask-dark') ||
                         mask.querySelector('.close-box') ||
                         mask.querySelector('[class*="close"]');

      if (closeButton) {
        console.log('✅ 在 mask 层找到关闭按钮，尝试点击');

        // 获取按钮位置
        const rect = closeButton.getBoundingClientRect();

        // 创建完整的鼠标事件序列（小红书需要完整的事件链）
        const mousedown = new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: rect.left + 5,
          clientY: rect.top + 5
        });

        const mouseup = new MouseEvent('mouseup', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: rect.left + 5,
          clientY: rect.top + 5
        });

        const click = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: rect.left + 5,
          clientY: rect.top + 5
        });

        // 依次触发事件
        closeButton.dispatchEvent(mousedown);
        closeButton.dispatchEvent(mouseup);
        closeButton.dispatchEvent(click);

        console.log('✅ 已触发完整点击事件序列');

        return this.waitForModalClose(modal);
      }

      // 如果没找到 close-circle，尝试查找带有 use#close 的 SVG
      const closeSvg = mask.querySelector('use[xlink:href="#close"]');
      if (closeSvg) {
        console.log('✅ 找到关闭 SVG，尝试点击父元素');
        const svgContainer = closeSvg.closest('div');
        if (svgContainer) {
          // 同样使用完整的事件序列
          const rect = svgContainer.getBoundingClientRect();

          const mousedown = new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: rect.left + 5,
            clientY: rect.top + 5
          });

          const mouseup = new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: rect.left + 5,
            clientY: rect.top + 5
          });

          const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: rect.left + 5,
            clientY: rect.top + 5
          });

          svgContainer.dispatchEvent(mousedown);
          svgContainer.dispatchEvent(mouseup);
          svgContainer.dispatchEvent(click);

          console.log('✅ 已触发SVG容器的完整点击事件序列');

          return this.waitForModalClose(modal);
        }
      }
    }

    // 备用：在 modal 内部查找
    const closeButton = modal.querySelector('.close-circle .close') ||
                       modal.querySelector('.close-mask-dark') ||
                       modal.querySelector('.close-circle') ||
                       modal.querySelector('.close-box');

    // 2. 查找其他可能的关闭按钮
    const closeButtons = modal.querySelectorAll([
      'button[class*="close"]',
      'button[aria-label*="关闭"]',
      'button[aria-label*="取消"]',
      '.close',
      '[data-testid="close"]',
      '.close-btn',
      '[class*="close-btn"]',
      '[class*="close-circle"]',
      '[class*="close-mask"]'
    ].join(', '));

    if (closeButtons.length > 0) {
      console.log('✅ 找到其他关闭按钮，点击关闭');
      closeButtons[0].click();
      return this.waitForModalClose(modal);
    }

    // 2. 尝试点击弹窗外部（如果有遮罩）
    const modalContainer = modal.closest('.modal-container, .dialog-container, [class*="container"]');
    if (modalContainer) {
      const overlay = modalContainer.querySelector('.overlay, .mask, [class*="overlay"], [class*="mask"]');
      if (overlay) {
        console.log('✅ 找到遮罩层，点击关闭');
        overlay.click();
        return this.waitForModalClose(modal);
      }
    }

    // 3. 尝试点击 modal 的父级关闭区域
    const parentModal = modal.parentElement;
    if (parentModal && parentModal !== document.body) {
      parentModal.click();
      return this.waitForModalClose(modal);
    }

    // 4. 尝试按ESC键
    console.log('⚠️ 尝试使用ESC键关闭');
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      keyCode: 27,
      bubbles: true
    }));

    // 5. 最后尝试：点击页面左上角（通常安全区域）
    setTimeout(() => {
      const safeClick = document.elementFromPoint(10, 10);
      if (safeClick && safeClick !== modal) {
        safeClick.click();
      }
    }, 100);
  }

  // 等待弹窗关闭
  waitForModalClose(modal) {
    return new Promise((resolve) => {
      let attempts = 0;
      const maxAttempts = 20;

      const checkInterval = setInterval(() => {
        attempts++;

        // 检查弹窗是否已隐藏
        if (modal.offsetParent === null || modal.style.display === 'none') {
          console.log('✅ 弹窗已关闭');
          clearInterval(checkInterval);
          resolve();
          return;
        }

        // 超时后强制解决
        if (attempts >= maxAttempts) {
          console.log('⚠️ 弹窗关闭超时，继续执行');
          clearInterval(checkInterval);
          resolve();
        }
      }, 100);
    });
  }

  // 关闭任何打开的弹窗
  closeAnyOpenModal() {
    const modals = document.querySelectorAll([
      '.modal',
      '.dialog',
      '.popup',
      '[class*="modal"]',
      '[class*="dialog"]',
      '[class*="popup"]'
    ].join(', '));

    modals.forEach(modal => {
      if (modal.offsetParent !== null) {
        this.closeDetailModal(modal);
      }
    });
  }

  // 判断元素是否是笔记
  isNoteElement(element) {
    // 检查元素是否包含图片
    const images = element.querySelectorAll('img');
    const hasImage = images.length > 0;

    // 检查是否有合适的文本长度（笔记通常有标题或描述）
    const text = element.textContent.trim();
    const hasText = text.length > 10 && text.length < 1000;

    // 检查是否有链接
    const hasLink = element.querySelector('a') !== null;

    // 检查是否包含特定的笔记特征class
    const hasNoteClass = element.className.match(/note|feed|card|celadon|cover/i);

    // 检查是否是导航、广告等非笔记元素
    const isNav = element.closest('nav, header, footer, [class*="nav"], [class*="menu"]') !== null;
    const isAd = element.className.match(/ad|banner|sponsor|promotion/i);
    const isButton = element.tagName === 'BUTTON';
    const isIcon = element.className.match(/icon|svg/);

    // 检查父元素是否是已知容器
    const parentClass = element.parentElement?.className || '';
    const isInList = parentClass.match(/list|grid|feed|note/i);

    // 综合判断
    const isLikelyNote = (hasImage && hasText) ||
                         (hasNoteClass && hasText) ||
                         (hasImage && isInList);

    return isLikelyNote && !isNav && !isAd && !isButton && !isIcon;
  }

  extractNoteFromElement(element) {
    console.log('=== 提取笔记数据 ===');
    // console.log('当前元素:', element);

    // 获取链接 - 根据实际结构，使用第二个链接（cover链接）
    const links = element.querySelectorAll('a');
    let targetLink = null;
    let url = window.location.href;

    if (links.length >= 2) {
      // 优先使用第二个链接（cover mask ld）
      targetLink = links[1];
      url = targetLink.href || window.location.href;
    } else if (links.length === 1) {
      // 如果只有一个链接，检查是否是/explore/链接
      targetLink = links[0];
      url = targetLink.href || window.location.href;
    }

    // 如果还是没有URL，尝试查找/explore/链接
    if (url === window.location.href) {
      const exploreLink = element.querySelector('a[href*="/explore/"]');
      if (exploreLink) {
        url = exploreLink.href;
      }
    }

    // 如果是详细抓取模式，只返回基本信息，不实际处理
    if (this.crawlMode === 'detail' && url && url !== window.location.href) {
      // 详细模式下，extractCurrentPageData 只负责发现笔记
      // 实际的处理由 processCurrentPageNotes 完成
      const basicData = this.extractBasicNoteData(element);
      basicData.url = url;
      return basicData;
    }

    // 提取标题 - 使用更多选择器
    const titleSelectors = [
      'h3', 'h4', 'h5', 'h6',
      '[class*="title"]', '[class*="subject"]', '[class*="heading"]',
      '[class*="text"]', '[class*="name"]',
      'div:not([class*="icon"]):not([class*="count"])',
      'span:not([class*="icon"]):not([class*="count"])'
    ];

    let titleElement = null;
    for (const selector of titleSelectors) {
      titleElement = element.querySelector(selector);
      if (titleElement && titleElement.textContent.trim().length > 0) {
        // 确保不是数字或纯符号
        const text = titleElement.textContent.trim();
        if (text.match(/[a-zA-Z\u4e00-\u9fa5]/)) {
          break;
        }
      }
    }

    // 提取内容/描述
    const contentSelectors = [
      '[class*="desc"]', '[class*="content"]', '[class*="body"]',
      'p', '[class*="text"]'
    ];

    let contentElement = null;
    for (const selector of contentSelectors) {
      contentElement = element.querySelector(selector);
      if (contentElement && contentElement !== titleElement) {
        break;
      }
    }

    // 提取作者信息
    const authorElement = element.querySelector('[class*="author"], [class*="nickname"], [class*="user"], [class*="name"], [class*="creator"]');

    // 提取互动数据
    const likeElement = element.querySelector('[class*="like"], [class*="heart"], [class*="favor"], [class*="love"], [data-testid*="like"]');
    const commentElement = element.querySelector('[class*="comment"], [class*="reply"], [class*="msg"], [data-testid*="comment"]');

    // 提取数据
    let title = '';
    let content = '';

    // 处理标题
    if (titleElement) {
      title = titleElement.textContent.trim();
      // 如果标题太长，可能是包含内容，需要分割
      if (title.length > 100 && !contentElement) {
        const lines = title.split('\n').filter(line => line.trim());
        if (lines.length > 1) {
          title = lines[0];
          content = lines.slice(1).join(' ');
        }
      }
    }

    // 处理内容
    if (contentElement && contentElement !== titleElement) {
      content = contentElement.textContent.trim();
    }

    // 如果没有找到标题，尝试从元素的第一个文本节点获取
    if (!title) {
      const textNodes = this.getTextNodes(element);
      if (textNodes.length > 0) {
        title = textNodes[0].trim();
      }
    }

    // 如果还是没有内容，尝试获取链接的title属性
    if (!title && exploreLink) {
      title = exploreLink.title || exploreLink.getAttribute('aria-label') || '';
    }

    console.log('标题:', title);
    console.log('内容:', content);

    // 验证数据有效性
    if (!title && !content) {
      console.log('跳过此元素：没有找到标题或内容');
      return null;
    }

    // 优化图片抓取
    const images = this.extractImages(element);
    console.log('找到图片数量:', images.length);

    const noteData = {
      id: this.generateId(element),
      title: title || content.substring(0, 50), // 如果没有标题，使用内容前50字符
      content: content,
      author: authorElement ? authorElement.textContent.trim() : '',
      likes: this.extractNumber(likeElement),
      comments: this.extractNumber(commentElement),
      images: images,
      mainImage: images.length > 0 ? images[0] : '',
      url: url,
      publishTime: this.extractPublishTime(element),
      tags: this.extractTags(element),
      crawlTime: new Date().toISOString()
    };

    console.log('成功提取笔记数据:', noteData);
    return noteData;
  }

  // 获取元素的文本节点
  getTextNodes(element) {
    const textNodes = [];
    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: function(node) {
          const text = node.textContent.trim();
          if (text.length > 5 && !node.parentElement.closest('script, style, [class*="icon"]')) {
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_REJECT;
        }
      }
    );

    while (walker.nextNode()) {
      textNodes.push(walker.currentNode.textContent.trim());
    }

    return textNodes;
  }

  extractNumber(element) {
    if (!element) return 0;
    const text = element.textContent;

    // 处理数字格式：1.2万、1200等
    if (text.includes('万')) {
      const num = parseFloat(text);
      return Math.floor(num * 10000);
    }

    const match = text.match(/\d+/);
    return match ? parseInt(match[0]) : 0;
  }

  extractImages(element) {
    const images = [];

    // 获取所有图片元素
    const imgElements = element.querySelectorAll('img');

    imgElements.forEach(img => {
      // 获取图片URL
      let src = img.src || img.dataset.src || img.dataset.lazySrc;

      // 如果是缩略图，尝试获取原图
      if (src) {
        // 处理小红书的图片URL
        if (src.includes('squad_xiaohongshu.com') || src.includes('xiaohongshu.com')) {
          // 移除缩略图参数
          src = src.replace(/\/\d+x\d+\//, '/origin/');
          src = src.replace(/\?.*$/, '');
        }

        // 确保是完整的URL
        if (src.startsWith('//')) {
          src = 'https:' + src;
        } else if (src.startsWith('/')) {
          src = window.location.origin + src;
        }

        if (src && !images.includes(src)) {
          images.push(src);
        }
      }
    });

    return images;
  }

  extractPublishTime(element) {
    const timeElement = element.querySelector('[class*="time"], [class*="date"], time, [class*="publish"]');
    if (timeElement) {
      return timeElement.textContent.trim();
    }
    return '';
  }

  extractTags(element) {
    const tagElements = element.querySelectorAll('[class*="tag"], a[href*="/tag/"], a[href*="/topic/"]');
    return Array.from(tagElements).map(tag => tag.textContent.trim());
  }

  generateId(element) {
    // 尝试从URL或数据属性中提取唯一ID
    const link = element.querySelector('a') || element.closest('a');
    if (link && link.href) {
      const match = link.href.match(/\/explore\/([a-f0-9]+)/);
      if (match) {
        return match[1];
      }
    }

    // 如果没有找到ID，生成一个
    return 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  }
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