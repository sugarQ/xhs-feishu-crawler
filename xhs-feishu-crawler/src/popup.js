class PopupManager {
  constructor() {
    this.isCrawling = false;
    this.currentTab = null;
    this.init();
  }

  async init() {
    await this.getCurrentTab();
    this.setupEventListeners();
    this.updateStatus();
    this.loadConfig();
  }

  async getCurrentTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    this.currentTab = tabs[0];
  }

  setupEventListeners() {
    document.getElementById('startCrawlBtn').addEventListener('click', () => {
      this.startCrawling();
    });

    document.getElementById('stopCrawlBtn').addEventListener('click', () => {
      this.stopCrawling();
    });

    document.getElementById('syncBtn').addEventListener('click', () => {
      this.syncToFeishu();
    });

    document.getElementById('viewDataBtn').addEventListener('click', () => {
      this.viewData();
    });

    document.getElementById('settingsBtn').addEventListener('click', () => {
      this.openSettings();
    });

    document.getElementById('helpBtn').addEventListener('click', () => {
      this.openHelp();
    });

    // 监听来自background的消息
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.action === 'statusUpdate') {
        this.updateStatus();
      } else if (request.action === 'dataUpdate') {
        // 收到数据更新通知
        console.log('收到数据更新通知');
        this.updateStatus();
      }
    });

    // 监听存储变化
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (changes.crawledData) {
        console.log('检测到本地数据变化');
        this.updateStatus();
      }
    });
  }

  async startCrawling() {
    console.log('=== 开始抓取流程 ===');
    console.log('当前标签页:', this.currentTab);

    if (!this.currentTab) {
      console.error('没有获取到当前标签页');
      this.showMessage('无法获取当前页面信息', 'error');
      return;
    }

    if (!this.currentTab.url.includes('xiaohongshu.com')) {
      console.error('当前不是小红书页面:', this.currentTab.url);
      this.showMessage('请先访问小红书页面', 'error');
      return;
    }

    try {
      console.log('准备向content script发送消息...');
      this.isCrawling = true;
      this.updateCrawlButtons();

      // 先测试content script是否响应
      try {
        const testResponse = await chrome.tabs.sendMessage(this.currentTab.id, {
          action: 'ping'
        });
        console.log('Content script 响应测试:', testResponse);
      } catch (pingError) {
        console.warn('Content script ping测试失败，可能未加载:', pingError);
      }

      // 向content script发送开始抓取消息
      const response = await chrome.tabs.sendMessage(this.currentTab.id, {
        action: 'startCrawl'
      });
      console.log('Content script 响应:', response);

      this.showMessage('开始抓取数据...', 'info');
    } catch (error) {
      console.error('启动抓取失败:', error);
      console.error('错误详情:', {
        message: error.message,
        stack: error.stack
      });

      // 提供更具体的错误信息
      let errorMessage = '启动抓取失败';
      if (error.message.includes('Could not establish connection')) {
        errorMessage = '无法连接到页面，请刷新页面后重试';
      } else if (error.message.includes('The message port closed')) {
        errorMessage = '页面脚本未响应，请重新加载扩展';
      }

      this.showMessage(errorMessage, 'error');
      this.isCrawling = false;
      this.updateCrawlButtons();
    }
  }

  async stopCrawling() {
    try {
      this.isCrawling = false;
      this.updateCrawlButtons();

      // 向content script发送停止抓取消息
      await chrome.tabs.sendMessage(this.currentTab.id, {
        action: 'stopCrawl'
      });

      this.showMessage('抓取已停止', 'info');
    } catch (error) {
      console.error('停止抓取失败:', error);
      this.showMessage('停止抓取失败', 'error');
    }
  }

  async syncToFeishu() {
    const config = await this.getConfig();
    if (!config.feishuConfigured) {
      this.showMessage('请先配置飞书表格链接', 'error');
      this.openSettings();
      return;
    }

    const data = await this.getLocalData();
    if (data.length === 0) {
      this.showMessage('没有数据需要同步', 'warning');
      return;
    }

    try {
      this.showProgress();
      this.updateProgress(0, '正在同步数据...');

      const syncStatus = await this.getSyncStatus();
      const unsyncedData = data.filter(item => {
        return !syncStatus[item.id] || syncStatus[item.id] !== 'synced';
      });

      if (unsyncedData.length === 0) {
        this.hideProgress();
        this.showMessage('所有数据已同步', 'info');
        return;
      }

      // 分批同步数据
      const batchSize = 5; // 减少批量大小以提高成功率
      const totalBatches = Math.ceil(unsyncedData.length / batchSize);

      for (let i = 0; i < totalBatches; i++) {
        const batch = unsyncedData.slice(i * batchSize, (i + 1) * batchSize);
        const progress = Math.round(((i + 1) / totalBatches) * 100);

        this.updateProgress(progress, `同步中... ${i + 1}/${totalBatches}`);

        try {
          const results = await chrome.runtime.sendMessage({
            action: 'saveToFeishu',
            data: batch,
            config: config
          });

          // 检查同步结果
          const successCount = results.filter(r => r.success).length;
          const failCount = results.filter(r => !r.success).length;

          if (failCount > 0) {
            console.warn(`批次 ${i + 1} 有 ${failCount} 条数据同步失败`);
          }

        } catch (batchError) {
          console.error(`批次 ${i + 1} 同步失败:`, batchError);
        }

        // 添加延迟避免请求过于频繁
        await this.delay(2000); // 增加延迟时间
      }

      this.hideProgress();
      this.showMessage(`数据同步完成，请查看飞书表格确认结果`, 'success');
      this.updateStatus();

    } catch (error) {
      console.error('同步失败:', error);
      this.hideProgress();
      this.showMessage('同步失败: ' + error.message, 'error');
    }
  }

  viewData() {
    // 打开数据查看页面
    chrome.tabs.create({
      url: chrome.runtime.getURL('src/data-viewer.html')
    });
  }

  openSettings() {
    chrome.runtime.openOptionsPage();
  }

  openHelp() {
    chrome.tabs.create({
      url: 'https://github.com/your-repo/xhs-feishu-crawler#readme'
    });
  }

  async updateStatus() {
    try {
      const data = await this.getLocalData();
      const syncStatus = await this.getSyncStatus();

      const localCount = data.length;
      const syncedCount = Object.values(syncStatus).filter(status => status === 'synced').length;

      document.getElementById('localDataCount').textContent = localCount;
      document.getElementById('syncedDataCount').textContent = syncedCount;
      document.getElementById('crawlStatus').textContent = this.isCrawling ? '抓取中' : '停止';

      const config = await this.getConfig();
      this.updateConnectionStatus(config.feishuConfigured);

    } catch (error) {
      console.error('更新状态失败:', error);
    }
  }

  updateConnectionStatus(connected) {
    const statusIndicator = document.getElementById('connectionStatus');
    const connectionText = document.getElementById('connectionText');

    if (connected) {
      statusIndicator.className = 'status-indicator status-connected';
      connectionText.textContent = '已连接';
    } else {
      statusIndicator.className = 'status-indicator status-disconnected';
      connectionText.textContent = '未配置';
    }
  }

  updateCrawlButtons() {
    const startBtn = document.getElementById('startCrawlBtn');
    const stopBtn = document.getElementById('stopCrawlBtn');

    if (this.isCrawling) {
      startBtn.classList.add('hidden');
      stopBtn.classList.remove('hidden');
    } else {
      startBtn.classList.remove('hidden');
      stopBtn.classList.add('hidden');
    }
  }

  showProgress() {
    document.getElementById('progressSection').classList.remove('hidden');
  }

  hideProgress() {
    document.getElementById('progressSection').classList.add('hidden');
  }

  updateProgress(percentage, text) {
    const progressFill = document.getElementById('progressFill');
    const progressText = document.getElementById('progressText');

    progressFill.style.width = `${percentage}%`;
    progressText.textContent = text;
  }

  showMessage(message, type = 'info') {
    // 创建消息提示
    const messageDiv = document.createElement('div');
    messageDiv.style.cssText = `
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      padding: 10px 20px;
      border-radius: 4px;
      color: white;
      font-size: 14px;
      z-index: 10000;
      transition: opacity 0.3s;
    `;

    switch (type) {
      case 'success':
        messageDiv.style.backgroundColor = '#52c41a';
        break;
      case 'error':
        messageDiv.style.backgroundColor = '#ff4d4f';
        break;
      case 'warning':
        messageDiv.style.backgroundColor = '#faad14';
        break;
      default:
        messageDiv.style.backgroundColor = '#1890ff';
    }

    messageDiv.textContent = message;
    document.body.appendChild(messageDiv);

    setTimeout(() => {
      messageDiv.style.opacity = '0';
      setTimeout(() => {
        document.body.removeChild(messageDiv);
      }, 300);
    }, 3000);
  }

  async getLocalData() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['crawledData'], (result) => {
        resolve(result.crawledData || []);
      });
    });
  }

  async getSyncStatus() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['syncStatus'], (result) => {
        const syncStatus = result.syncStatus || {};
        const statusMap = {};
        Object.keys(syncStatus).forEach(key => {
          statusMap[key] = syncStatus[key].status;
        });
        resolve(statusMap);
      });
    });
  }

  async getConfig() {
    return new Promise((resolve) => {
      chrome.storage.local.get([
        'feishuTableUrl',
        'autoSync',
        'feishuConfigured'
      ], (result) => {
        resolve({
          feishuTableUrl: result.feishuTableUrl || '',
          autoSync: result.autoSync || false,
          feishuConfigured: result.feishuConfigured || false
        });
      });
    });
  }

  async loadConfig() {
    const config = await this.getConfig();
    this.updateConnectionStatus(config.feishuConfigured);
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// 初始化popup管理器
document.addEventListener('DOMContentLoaded', () => {
  new PopupManager();
});