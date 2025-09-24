class PopupManager {
  constructor() {
    this.isCrawling = false;
    this.currentTab = null;
    this.dataCount = 0;
    this.init();
  }

  async init() {
    await this.getCurrentTab();
    this.setupEventListeners();
    this.updateStatus();
    this.loadSettings();
  }

  async getCurrentTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    this.currentTab = tabs[0];
  }

  setupEventListeners() {
    // 开始/停止抓取
    document.getElementById('startCrawlBtn').addEventListener('click', () => {
      this.startCrawling();
    });

    document.getElementById('stopCrawlBtn').addEventListener('click', () => {
      this.stopCrawling();
    });

    // 导出数据
    document.getElementById('exportBtn').addEventListener('click', () => {
      this.showExportOptions();
    });

    // 清空数据
    document.getElementById('clearBtn').addEventListener('click', () => {
      this.clearData();
    });

    // 查看数据
    document.getElementById('viewDataBtn').addEventListener('click', () => {
      this.viewData();
    });

    // 设置
    document.getElementById('settingsBtn').addEventListener('click', () => {
      this.openSettings();
    });

    // 设置开关
    document.getElementById('autoExportToggle').addEventListener('change', (e) => {
      this.updateSetting('autoExport', e.target.checked);
    });

    document.getElementById('includeImagesToggle').addEventListener('change', (e) => {
      this.updateSetting('includeImages', e.target.checked);
    });

    // 监听来自 background 的消息
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.action === 'dataUpdate') {
        this.updateStatus();
      }
    });
  }

  async startCrawling() {
    if (!this.currentTab || !this.currentTab.url.includes('xiaohongshu.com')) {
      this.showMessage('请在小红书页面使用此功能', 'error');
      return;
    }

    this.isCrawling = true;
    this.updateUI();

    // 向 content script 发送开始抓取的消息
    chrome.tabs.sendMessage(this.currentTab.id, {
      action: 'startCrawl'
    }, (response) => {
      if (chrome.runtime.lastError) {
        this.showMessage('无法启动抓取，请刷新页面后重试', 'error');
        this.isCrawling = false;
        this.updateUI();
      } else {
        this.showMessage('开始抓取数据...', 'info');
      }
    });
  }

  stopCrawling() {
    this.isCrawling = false;
    this.updateUI();

    // 向 content script 发送停止抓取的消息
    if (this.currentTab) {
      chrome.tabs.sendMessage(this.currentTab.id, {
        action: 'stopCrawl'
      });
    }

    this.showMessage('已停止抓取', 'info');
  }

  showExportOptions() {
    const exportOptions = document.getElementById('exportOptions');
    exportOptions.classList.toggle('hidden');

    // 如果没有数据，显示提示
    if (this.dataCount === 0) {
      this.showMessage('暂无数据可导出', 'warning');
    }
  }

  async exportData(format) {
    if (this.dataCount === 0) {
      this.showMessage('暂无数据可导出', 'warning');
      return;
    }

    try {
      // 获取所有数据
      const response = await chrome.runtime.sendMessage({
        action: 'getAllData'
      });

      if (response && response.success) {
        // 保存数据到 chrome.storage
        await chrome.storage.local.set({ 'exportData': response.data });

        // 打开高级导出页面
        const exportUrl = chrome.runtime.getURL('src/export-advanced.html');
        chrome.tabs.create({ url: exportUrl });

        this.showMessage('正在打开导出页面...', 'success');
      } else {
        this.showMessage('获取数据失败，请重试', 'error');
      }
    } catch (error) {
      this.showMessage('导出失败: ' + error.message, 'error');
    }

    // 隐藏导出选项
    document.getElementById('exportOptions').classList.add('hidden');
  }

  async clearData() {
    if (this.dataCount === 0) {
      this.showMessage('暂无数据需要清空', 'info');
      return;
    }

    if (confirm('确定要清空所有抓取的数据吗？此操作不可恢复。')) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'clearData'
        });

        if (response && response.success) {
          this.dataCount = 0;
          this.updateStatus();
          this.showMessage('数据已清空', 'success');
        }
      } catch (error) {
        this.showMessage('清空失败: ' + error.message, 'error');
      }
    }
  }

  viewData() {
    chrome.runtime.sendMessage({
      action: 'openDataViewer'
    });
  }

  openSettings() {
    chrome.runtime.openOptionsPage();
  }

  async updateStatus() {
    // 获取数据数量
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'getAllData'
      });

      if (response && response.success) {
        this.dataCount = response.data.length;
        document.getElementById('localDataCount').textContent = `${this.dataCount} 条`;
      }
    } catch (error) {
      console.error('获取数据失败:', error);
    }

    // 更新抓取状态
    document.getElementById('crawlStatus').textContent =
      this.isCrawling ? '抓取中...' : '未开始';
  }

  updateUI() {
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

  async loadSettings() {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'getSettings'
      });

      if (response && response.success) {
        const settings = response.settings;
        document.getElementById('autoExportToggle').checked = settings.autoExport || false;
        document.getElementById('includeImagesToggle').checked =
          settings.includeImages !== false; // 默认包含图片
      }
    } catch (error) {
      console.error('加载设置失败:', error);
    }
  }

  async updateSetting(key, value) {
    try {
      await chrome.runtime.sendMessage({
        action: 'updateSettings',
        settings: { [key]: value }
      });
    } catch (error) {
      console.error('更新设置失败:', error);
    }
  }

  showMessage(message, type = 'info') {
    // 创建消息提示
    const messageEl = document.createElement('div');
    messageEl.textContent = message;
    messageEl.style.cssText = `
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      padding: 10px 20px;
      border-radius: 4px;
      color: white;
      font-size: 14px;
      z-index: 1000;
      animation: slideDown 0.3s ease;
      background-color: ${type === 'error' ? '#f44336' :
                         type === 'success' ? '#4caf50' :
                         type === 'warning' ? '#ff9800' : '#2196f3'};
    `;

    document.body.appendChild(messageEl);

    // 3秒后自动移除
    setTimeout(() => {
      messageEl.remove();
    }, 3000);
  }
}

// 导出函数供HTML调用
function exportExcel() {
  popupManager.exportData('excel');
}

function exportCSV() {
  popupManager.exportData('csv');
}

function exportJSON() {
  popupManager.exportData('json');
}

// 添加动画样式
const style = document.createElement('style');
style.textContent = `
  @keyframes slideDown {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(-20px);
    }
    to {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  }
`;
document.head.appendChild(style);

// 初始化
const popupManager = new PopupManager();