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
    this.currentProcessingElement = null; // 当前正在处理的笔记元素

    // 保存全局引用
    window.xhsCrawler = this;

    // 加载已保存的数据
    this.loadSavedData();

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
    this.createFloatWindow();
    // 延迟绑定事件，确保DOM已完全加载
    setTimeout(() => {
      this.setupEventListeners();
    }, 100);
  }

  setupEventListeners() {
    // 控制按钮
    const startBtn = document.getElementById('startBtn');
    if (startBtn) {
      startBtn.addEventListener('click', () => this.startCrawling());
      console.log('开始抓取按钮事件已绑定');
    }

    const stopBtn = document.getElementById('stopBtn');
    if (stopBtn) {
      stopBtn.addEventListener('click', () => this.stopCrawling());
      console.log('停止抓取按钮事件已绑定');
    }

    const viewDataBtn = document.getElementById('viewDataBtn');
    if (viewDataBtn) {
      viewDataBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        console.log('查看数据按钮被点击');
        this.openDataViewer();
      });
      console.log('查看数据按钮事件已绑定');
    } else {
      console.error('未找到查看数据按钮');
    }
  }

  // 开始抓取
  startCrawling() {
    if (this.isCrawling) {
      return;
    }

    // 创建爬虫实例并挂载到全局
    window.xhsCrawler = this;

    this.isCrawling = true;
    this.emptyCrawlCount = 0;
    this.crawlMode = 'detail'; // 默认使用详细抓取模式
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

        }
      }
    });

    this.addLog(`收集到 ${newNotesCount} 个新笔记，总共 ${this.noteStatusMap.size} 个待处理`, 'info');

    // 开始处理笔记
    this.processCollectedNotes();
  }

  // 处理已收集的笔记
  async processCollectedNotes() {
    if (this.processingDetails) {
      return;
    }

    // 获取所有待处理的笔记
    const pendingNotes = Array.from(this.noteStatusMap.values()).filter(note => note.status === 'pending');

    if (pendingNotes.length === 0) {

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

    this.processingDetails = true;
    this.emptyCrawlCount = 0; // 重置空计数

    // 逐个处理笔记
    for (let i = 0; i < pendingNotes.length; i++) {
      if (!this.isCrawling) break;

      const noteInfo = pendingNotes[i];
      this.currentProcessingIndex = i;


      // 处理单个笔记
      await this.processSingleNoteById(noteInfo.id);

      // 更新进度
      const processedCount = Array.from(this.noteStatusMap.values()).filter(n => n.status === 'processed').length;
      const totalCount = this.noteStatusMap.size;
      this.updateProgressDetail(processedCount, totalCount);
    }

    // 当前批次处理完成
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
      // 保存当前处理的元素，用于获取发布时间等额外信息
      this.currentProcessingElement = noteInfo.element;
      // 默认使用详细模式：点击获取详情
      // 先关闭任何已打开的弹窗
      this.closeAnyOpenModal();
      await this.sleep(300);

      // 点击笔记
      const clicked = this.clickNoteElement(noteInfo.element);
      if (!clicked) {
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

        this.addLog(`已获取详情: ${completeData.title.substring(0, 20)}...`, 'success');

        // 关闭弹窗
        await this.closeDetailModal(modal);
        await this.sleep(500);

      } else {
        this.addLog(`弹窗未出现: ${noteInfo.basicData.title}`, 'warning');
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
    } else if (links.length === 1) {
      const targetLink = links[0];
      url = targetLink.href;
    }

    if (!url) {
      const exploreLink = element.querySelector('a[href*="/explore/"]');
      if (exploreLink) {
        url = exploreLink.href;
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
      } else if (links.length === 1) {
        targetLink = links[0];
      } else {
        targetLink = element;
      }

      const clickEvent = new MouseEvent('click', {
        view: window,
        bubbles: true,
        cancelable: true
      });

      targetLink.dispatchEvent(clickEvent);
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
          clearInterval(checkInterval);
          resolve();
          return;
        }

        if (attempts >= maxAttempts) {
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
    logItem.className = `xhs-log-item ${type}`;

    const time = new Date().toLocaleTimeString();
    logItem.innerHTML = `<span class="xhs-log-time">${time}</span><span class="xhs-log-message">${message}</span>`;

    logContent.appendChild(logItem);
    logContent.scrollTop = logContent.scrollHeight;

    // 限制日志数量
    while (logContent.children.length > 100) {
      logContent.removeChild(logContent.firstChild);
    }
  }

  // 保存数据到chrome.storage
  saveDataToStorage() {
    try {
      chrome.storage.local.set({ crawledData: this.crawledData }, () => {
        if (chrome.runtime.lastError) {
          console.error('保存数据失败:', chrome.runtime.lastError);
        } else {
        }
      });
    } catch (error) {
      console.error('保存数据时出错:', error);
    }
  }

  // 更新悬浮窗
  updateFloatWindow(totalCount, newCount, newData) {
    if (document.getElementById('dataCount')) {
      document.getElementById('dataCount').textContent = totalCount;
    }

    // 保存数据到chrome.storage
    this.saveDataToStorage();

    // 更新预览
    const previewContent = document.getElementById('previewContent');
    if (previewContent && newData && newData.length > 0) {
      previewContent.innerHTML = newData.map(item => `
        <div class="xhs-preview-item">
          <div class="xhs-preview-title">${this.escapeHtml(item.title || '无标题')}</div>
          <div class="xhs-preview-author">
            ${item.author ? `作者: ${this.escapeHtml(item.author)}` : ''}
            ${item.likes ? ` | 👍 ${item.likes}` : ''}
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

  // 打开数据查看器
  openDataViewer() {
    console.log('点击了查看数据按钮');
    this.addLog('正在打开数据查看器...', 'info');

    // 使用 chrome.tabs API 创建新标签页
    chrome.runtime.sendMessage({
      action: 'openDataViewer'
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('打开数据查看器失败:', chrome.runtime.lastError);
        this.addLog('打开数据查看器失败，请手动在扩展页面打开', 'error');
      } else {
        console.log('数据查看器打开成功:', response);
        this.addLog('数据查看器已在新标签页中打开', 'info');
      }
    });
  }

  // 创建悬浮窗
  createFloatWindow() {
    if (document.getElementById('xhsFloatWindow')) {
      return;
    }

    const floatWindow = document.createElement('div');
    floatWindow.id = 'xhsFloatWindow';
    floatWindow.className = 'xhs-float-window';
    floatWindow.innerHTML = `
      <div class="xhs-float-window-header">
        <span class="xhs-window-title">📝 小红书数据抓取</span>
        <div class="xhs-window-controls">
          <button class="xhs-control-btn" id="toggleSize">−</button>
          <button class="xhs-control-btn" id="closeWindow">✕</button>
        </div>
      </div>
      <div class="xhs-float-window-content" id="windowContent">
        <div class="xhs-status-section">
          <div class="xhs-status-item">
            <span class="xhs-status-label">抓取状态:</span>
            <span class="xhs-status-value" id="crawlStatus">未开始</span>
          </div>
          <div class="xhs-status-item">
            <span class="xhs-status-label">已抓取:</span>
            <span class="xhs-status-value" id="dataCount">0</span>
          </div>
          <div class="xhs-status-item">
            <span class="xhs-status-label">运行时间:</span>
            <span class="xhs-status-value" id="runTime">00:00</span>
          </div>
          <div class="xhs-status-item" id="progressItem" style="display: none;">
            <span class="xhs-status-label">进度:</span>
            <span class="xhs-status-value" id="crawlProgress">0 条笔记</span>
          </div>
        </div>

        <div class="xhs-control-section">
          <button class="xhs-action-btn primary" id="startBtn" style="font-size: 16px; padding: 14px 24px;">
            <span style="font-size: 20px; margin-right: 6px;">🚀</span>开始抓取
          </button>
          <button class="xhs-action-btn secondary" id="stopBtn" style="display: none;">停止抓取</button>
          <button class="xhs-action-btn secondary" id="viewDataBtn" style="font-size: 14px; padding: 12px 20px;">
            <span style="font-size: 16px; margin-right: 4px;">📊</span>查看数据
          </button>
        </div>

        <div class="xhs-log-section">
          <div class="xhs-log-header">📊 抓取日志</div>
          <div class="xhs-log-content" id="logContent">
            <div class="xhs-log-item info">
              <span class="xhs-log-time">${new Date().toLocaleTimeString()}</span>
              <span class="xhs-log-message">悬浮窗已就绪，点击开始抓取</span>
            </div>
          </div>
        </div>

        <div class="xhs-preview-section">
          <div class="xhs-preview-header">📋 最新数据预览</div>
          <div class="xhs-preview-content" id="previewContent">
            <div class="xhs-preview-item">
              <div class="xhs-preview-title">暂无数据</div>
              <div class="xhs-preview-author">请先开始抓取</div>
            </div>
          </div>
        </div>
      </div>
      <div class="xhs-minimized-content" id="minimizedContent" style="display: none;">
        <div class="xhs-minimized-info">
          <span id="minimizedCount">0</span> 条数据
        </div>
      </div>
    `;

    document.body.appendChild(floatWindow);

    // 绑定事件
    this.setupFloatWindowEvents();
  }

  // 设置悬浮窗事件
  setupFloatWindowEvents() {
    const floatWindow = document.getElementById('xhsFloatWindow');
    const header = floatWindow.querySelector('.xhs-float-window-header');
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
    let xOffset = 0;
    let yOffset = 0;

    const dragStart = (e) => {
      if (e.target.closest('.xhs-window-controls')) return;

      initialX = e.clientX - xOffset;
      initialY = e.clientY - yOffset;

      if (e.target.closest('.xhs-float-window-header')) {
        isDragging = true;
        floatWindow.classList.add('dragging');
      }
    };

    const dragEnd = () => {
      initialX = currentX;
      initialY = currentY;
      isDragging = false;
      floatWindow.classList.remove('dragging');
    };

    const drag = (e) => {
      if (isDragging) {
        e.preventDefault();
        currentX = e.clientX - initialX;
        currentY = e.clientY - initialY;

        xOffset = currentX;
        yOffset = currentY;

        floatWindow.style.transform = `translate(${currentX}px, ${currentY}px)`;
      }
    };

    document.addEventListener('mousedown', dragStart);
    document.addEventListener('mouseup', dragEnd);
    document.addEventListener('mousemove', drag);

    // 最小化/还原
    toggleBtn.addEventListener('click', () => {
      if (floatWindow.classList.contains('minimized')) {
        floatWindow.classList.remove('minimized');
        toggleBtn.textContent = '−';
        windowContent.style.display = 'block';
        minimizedContent.style.display = 'none';
      } else {
        floatWindow.classList.add('minimized');
        toggleBtn.textContent = '+';
        windowContent.style.display = 'none';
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
      floatWindow.classList.remove('minimized');
      toggleBtn.textContent = '−';
    });
  }

  // 简化版的数据提取方法（从弹窗）
  async extractDetailFromModal(modal) {
    await this.sleep(800);

    // 首先确定笔记类型
    const noteType = this.extractModalType(modal);

    let detailData = {
      title: this.extractModalTitle(modal),
      content: this.extractModalContent(modal),
      author: this.extractModalAuthor(modal),
      likes: this.extractModalLikes(modal),
      comments: this.extractModalCommentCount(modal),
      collects: this.extractModalCollectCount(modal),
      tags: this.extractModalTags(modal),
      publishTime: this.extractModalPublishTime(modal),
      location: this.extractModalLocation(modal), // 添加位置信息提取
      noteType: noteType // 图片或视频
    };

    // 打印调试信息

    // 根据类型提取不同的媒体数据
    if (noteType === 'video') {
      // 视频笔记不提取视频URL
      detailData.images = []; // 视频笔记图片数组为空
      detailData.imageCount = 0;
    } else {
      // 对于图片笔记，等待图片加载完成
      await this.sleep(500);

      // 尝试多次提取图片（处理懒加载）
      let images = this.extractModalImages(modal);
      if (images.length === 0) {
        await this.sleep(1000);
        images = this.extractModalImages(modal);
      }

      detailData.images = images;
      detailData.imageCount = images.length;
    }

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

    // 专注于笔记内容图片的选择器列表
    const imageSelectors = [
      '.swiper-slide .note-slider-img',  // 轮播图图片
      '.swiper-slide img',               // 轮播图中的所有图片
      '.note-slider-img',                // 笔记滑动图片
      '[class*="slider"] img',           // 任何滑动容器中的图片
      '[class*="carousel"] img',         // 轮播容器中的图片
      '[class*="gallery"] img',          // 图库容器中的图片
      '.note-content img',              // 笔记内容区域的图片
      '.note-detail img',               // 笔记详情的图片
      '.note-body img',                 // 笔记正文的图片
      '[class*="note-body"] img',       // 笔记正文容器中的图片
      '.feed-item img',                 // feed项中的图片（如果在详情中）
      '[class*="media"] img'            // 媒体容器中的图片
    ];

    // 使用所有选择器查找图片
    imageSelectors.forEach(selector => {
      const imageElements = modal.querySelectorAll(selector);
      imageElements.forEach(img => {
        // 获取图片地址
        let src = img.src || img.dataset.src || img.getAttribute('data-src');

        if (src) {
          // 过滤掉非内容图片
          const className = img.className || '';
          const alt = img.alt || '';
          const parent = img.parentElement;
          const parentClass = parent ? parent.className || '' : '';

          // 排除条件
          if (
            className.includes('avatar') ||     // 头像
            parentClass.includes('avatar') ||    // 父元素是头像
            alt.includes('头像') ||             // alt文本包含头像
            className.includes('icon') ||       // 图标
            src.includes('icon') ||            // src包含icon
            className.includes('logo') ||       // logo
            className.includes('badge') ||      // 徽章
            className.includes('emoji') ||      // 表情
            (img.width && img.width < 80) ||   // 宽度小于80px的图片
            (img.height && img.height < 80)     // 高度小于80px的图片
          ) {
            return; // 跳过这张图片
          }

          // 处理相对路径
          if (src.startsWith('//')) {
            src = 'https:' + src;
          } else if (src.startsWith('/')) {
            src = 'https://www.xiaohongshu.com' + src;
          }

          // 确保是小红书的图片
          if (src.includes('xiaohongshu.com') || src.includes('xhscdn.com')) {
            // 转换为高清图
            const hdSrc = src
              .replace(/\/\d+x\d+\//, '/original/') // 替换尺寸
              .replace(/_\d+x\d+\./, '.') // 移除尺寸后缀
              .replace(/!thumbnail$/, '') // 移除缩略图标记
              .replace(/!webp$/, ''); // 移除格式标记

            // 去重
            if (!images.includes(hdSrc)) {
              images.push(hdSrc);
            }
          }
        }
      });
    });

    // 如果没找到图片，尝试从背景图中提取
    if (images.length === 0) {
      const bgElements = modal.querySelectorAll('[style*="background-image"]');
      bgElements.forEach(el => {
        const style = el.getAttribute('style');
        const match = style.match(/url\(["']?(.*?)["']?\)/);
        if (match && match[1]) {
          let src = match[1];
          if (src.includes('xiaohongshu.com') || src.includes('xhscdn.com')) {
            if (!images.includes(src)) {
              images.push(src);
            }
          }
        }
      });
    }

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

  extractModalType(modal) {
    // 检查是否有视频元素
    const videoElement = modal.querySelector('video');
    const videoSource = modal.querySelector('source[src*="mp4"], source[src*="mov"]');

    if (videoElement || videoSource) {
      return 'video';
    }

    // 检查是否有视频播放按钮
    const playButton = modal.querySelector('[class*="play"], [class*="video-play"]');
    if (playButton) {
      return 'video';
    }

    // 检查是否有多个图片（轮播图）
    const images = modal.querySelectorAll('.swiper-slide .note-slider-img, [class*="slider"] img, [class*="carousel"] img');
    if (images.length > 1) {
      return 'image';
    }

    // 默认认为是单张图片
    return 'image';
  }

  
  
  extractModalPublishTime(modal) {
    // 从 bottom-container 中提取发布时间
    const bottomContainer = modal.querySelector('.bottom-container');
    if (!bottomContainer) {
      return '';
    }

    // 查找所有时间相关元素
    const timeElements = bottomContainer.querySelectorAll('[class*="time"], time, [class*="date"]');

    // 打印所有找到的时间文本
    timeElements.forEach((el, index) => {
      const text = el.textContent.trim();
    });

    // 查找包含日期格式（MM-DD）或相对时间（XX前）的文本
    for (const timeEl of timeElements) {
      const text = timeEl.textContent.trim();

      // 优先匹配 MM-DD 格式（如 "03-26"）
      if (/\d{1,2}-\d{1,2}/.test(text) && !text.includes('前')) {
        return text;
      }

      // 其次匹配相对时间（如 "3天前"）
      if (text.includes('前') || text.includes('昨天') || text.includes('今天')) {
        return text;
      }
    }

    return '';
  }

  // 提取位置信息
  extractModalLocation(modal) {
    // 从 bottom-container 中提取位置信息
    const bottomContainer = modal.querySelector('.bottom-container');
    if (!bottomContainer) {
      return '';
    }

    // 查找所有可能包含位置的元素
    const locationElements = bottomContainer.querySelectorAll('[class*="location"], [class*="geo"], [class*="place"], [class*="address"]');

    // 打印所有找到的可能包含位置的文本
    locationElements.forEach((el, index) => {
      const text = el.textContent.trim();
    });

    // 查找包含位置信息的文本
    for (const locEl of locationElements) {
      const text = locEl.textContent.trim();

      // 过滤掉明显不是位置的内容
      if (text &&
          !text.includes('前') && // 不是时间
          !text.includes('昨天') &&
          !text.includes('今天') &&
          !text.includes('点赞') &&
          !text.includes('收藏') &&
          !text.includes('评论') &&
          text.length > 1 && // 至少2个字符
          text.length < 20) { // 不超过20个字符

        // 如果文本中包含时间信息，尝试分离
        if (/(\d+[天分钟小时周月年前]+昨天今天)(.+)/.test(text)) {
          const locationMatch = text.match(/(\d+[天分钟小时周月年前]+昨天今天)(.+)/);
          if (locationMatch && locationMatch[2]) {
            const location = locationMatch[2].trim();
            return location;
          }
        }

        // 如果是纯位置文本
        return text;
      }
    }

    // 如果没有找到专门的位置元素，尝试从所有文本中查找
    const allTextElements = bottomContainer.querySelectorAll('div, span');
    for (const element of allTextElements) {
      const text = element.textContent.trim();

      // 查找符合位置特征的文本（排除时间和互动数据）
      if (text &&
          !element.querySelector('*') && // 确保是纯文本元素
          !text.includes('前') &&
          !text.includes('昨天') &&
          !text.includes('今天') &&
          !/\d{1,2}-\d{1,2}/.test(text) && // 不是日期格式
          !text.includes('00:00') && // 不是时长
          !text.includes('点赞') &&
          !text.includes('收藏') &&
          !text.includes('评论') &&
          text.length > 1 &&
          text.length < 20) {

        return text;
      }
    }

    return '';
  }

  // 加载已保存的数据
  loadSavedData() {
    try {
      chrome.storage.local.get(['crawledData'], (result) => {
        if (result.crawledData && result.crawledData.length > 0) {
          this.crawledData = result.crawledData;

          // 更新悬浮窗显示
          if (document.getElementById('dataCount')) {
            document.getElementById('dataCount').textContent = this.crawledData.length;
          }
        }
      });
    } catch (error) {
      console.error('加载保存的数据失败:', error);
    }
  }

}

// 初始化抓取器
try {

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      new XHSDataCrawler();
    });
  } else {
    new XHSDataCrawler();
  }
} catch (error) {
  console.error('抓取器初始化失败:', error);
}

// 添加消息监听器用于检测飞书表格字段
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'detectTableFields') {
    // 检查当前页面是否是飞书页面
    if (window.location.hostname.includes('feishu.cn')) {
      try {
        const fields = detectFeishuTableFields();
        sendResponse({ fields: fields });
      } catch (error) {
        sendResponse({ fields: [], error: error.message });
      }
    } else {
      sendResponse({ fields: [], error: '当前不是飞书页面' });
    }
    return true; // 保持消息通道开放
  }
});

// 检测飞书表格字段的函数
function detectFeishuTableFields() {
  const fields = [];

  try {
    // 查找表格头部单元格
    const headerCells = document.querySelectorAll([
      '.bitable-header-cell',
      '.sheet-header-cell',
      '[data-field-name]',
      '.field-name',
      '.table-header-cell',
      '[class*="header-cell"]',
      'th[aria-label]'
    ].join(', '));

    headerCells.forEach(cell => {
      const fieldName = cell.getAttribute('data-field-name') ||
                       cell.getAttribute('title') ||
                       cell.getAttribute('aria-label') ||
                       cell.textContent.trim();

      if (fieldName && !fields.some(f => f.name === fieldName)) {
        // 推断字段类型
        let fieldType = '文本';
        const text = fieldName.toLowerCase();
        const className = cell.className.toLowerCase();

        if (text.includes('时间') || text.includes('日期') || text.includes('time') || text.includes('date')) {
          fieldType = '日期';
        } else if (text.includes('数量') || text.includes('数') || className.includes('number')) {
          fieldType = '数字';
        } else if (text.includes('链接') || text.includes('url') || text.includes('link')) {
          fieldType = 'URL';
        } else if (text.includes('图片') || text.includes('image') || text.includes('附件')) {
          fieldType = '附件';
        } else if (text.includes('是') || text.includes('否') || className.includes('checkbox')) {
          fieldType = '勾选';
        }

        fields.push({
          name: fieldName,
          type: fieldType,
          required: className.includes('required') || cell.hasAttribute('required'),
          description: `检测到的字段: ${fieldName}`
        });
      }
    });

    // 如果没有检测到，尝试其他选择器
    if (fields.length === 0) {
      // 查找可能的字段名称元素
      const possibleFields = document.querySelectorAll([
        '[class*="field"]',
        '[class*="column"]',
        '.column-title',
        '.field-title'
      ].join(', '));

      possibleFields.forEach(elem => {
        const text = elem.textContent.trim();
        if (text && text.length < 50 && !fields.some(f => f.name === text)) {
          fields.push({
            name: text,
            type: '文本',
            required: false,
            description: '从页面元素检测到的字段'
          });
        }
      });
    }

    console.log('检测到的飞书表格字段:', fields);
    return fields;
  } catch (error) {
    console.error('检测飞书表格字段失败:', error);
    return [];
  }
}

