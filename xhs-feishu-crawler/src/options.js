class OptionsManager {
  constructor() {
    this.fieldGuide = null;
    this.init();
  }

  init() {
    this.setupEventListeners();
    this.loadConfig();
    this.updateDataStats();
    this.loadFieldGuide();
  }

  setupEventListeners() {
    document.getElementById('saveConfigBtn').addEventListener('click', () => {
      this.saveConfig();
    });

    document.getElementById('testConnectionBtn').addEventListener('click', () => {
      this.testConnection();
    });

    document.getElementById('clearDataBtn').addEventListener('click', () => {
      this.clearData();
    });

    document.getElementById('exportDataBtn').addEventListener('click', () => {
      this.exportData();
    });

    document.getElementById('showFieldGuideBtn').addEventListener('click', () => {
      this.showFieldGuide();
    });

    document.getElementById('showWizardBtn').addEventListener('click', () => {
      this.showWizard();
    });

    document.getElementById('modalClose').addEventListener('click', () => {
      this.closeModal();
    });

    // 监听输入变化
    ['feishuTableUrl'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => {
        this.hideStatusMessage();
      });
    });
  }

  async loadConfig() {
    try {
      const config = await this.getConfig();

      document.getElementById('feishuTableUrl').value = config.feishuTableUrl || '';
      document.getElementById('autoSync').checked = config.autoSync || false;

      this.updateConfigStatus(config.feishuConfigured);
    } catch (error) {
      console.error('加载配置失败:', error);
      this.showStatusMessage('加载配置失败', 'error');
    }
  }

  async saveConfig() {
    try {
      const config = {
        feishuTableUrl: document.getElementById('feishuTableUrl').value.trim(),
        autoSync: document.getElementById('autoSync').checked,
        feishuConfigured: this.validateConfig()
      };

      if (!config.feishuTableUrl) {
        this.showStatusMessage('请填写飞书表格链接', 'error');
        return;
      }

      if (!this.isValidUrl(config.feishuTableUrl)) {
        this.showStatusMessage('请输入有效的URL链接', 'error');
        return;
      }

      await this.saveConfigToStorage(config);
      this.showStatusMessage('配置保存成功', 'success');
      this.updateConfigStatus(true);

    } catch (error) {
      console.error('保存配置失败:', error);
      this.showStatusMessage('保存配置失败: ' + error.message, 'error');
    }
  }

  async testConnection() {
    try {
      const config = await this.getConfig();

      if (!this.validateConfig()) {
        this.showStatusMessage('请先填写飞书表格链接', 'error');
        return;
      }

      this.showStatusMessage('正在测试连接...', 'info');
      document.getElementById('testConnectionBtn').disabled = true;

      const result = await chrome.runtime.sendMessage({
        action: 'testFeishuConnection',
        config: config
      });

      if (result.success) {
        this.showStatusMessage('连接测试成功！数据将写入到您的飞书表格中', 'success');
      } else {
        this.showStatusMessage(result.message, 'error');
      }

    } catch (error) {
      console.error('测试连接失败:', error);
      this.showStatusMessage('测试连接失败: ' + error.message, 'error');
    } finally {
      document.getElementById('testConnectionBtn').disabled = false;
    }
  }

  validateConfig() {
    const tableUrl = document.getElementById('feishuTableUrl').value.trim();
    return tableUrl && this.isValidUrl(tableUrl);
  }

  isValidUrl(string) {
    try {
      new URL(string);
      return true;
    } catch (_) {
      return false;
    }
  }

  updateConfigStatus(configured) {
    const saveBtn = document.getElementById('saveConfigBtn');
    const testBtn = document.getElementById('testConnectionBtn');

    if (configured) {
      saveBtn.textContent = '更新配置';
      testBtn.disabled = false;
    } else {
      saveBtn.textContent = '保存配置';
      testBtn.disabled = true;
    }
  }

  async clearData() {
    if (!confirm('确定要清空所有本地数据吗？此操作不可恢复。')) {
      return;
    }

    try {
      await chrome.storage.local.remove(['crawledData', 'syncStatus']);
      this.showStatusMessage('数据已清空', 'success');
      this.updateDataStats();
    } catch (error) {
      console.error('清空数据失败:', error);
      this.showStatusMessage('清空数据失败', 'error');
    }
  }

  async exportData() {
    try {
      const data = await this.getLocalData();

      if (data.length === 0) {
        this.showStatusMessage('没有数据可以导出', 'warning');
        return;
      }

      const exportData = {
        exportTime: new Date().toISOString(),
        totalCount: data.length,
        data: data
      };

      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json'
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `xhs-data-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      this.showStatusMessage(`成功导出 ${data.length} 条数据`, 'success');

    } catch (error) {
      console.error('导出数据失败:', error);
      this.showStatusMessage('导出数据失败: ' + error.message, 'error');
    }
  }

  async updateDataStats() {
    try {
      const data = await this.getLocalData();
      const syncStatus = await this.getSyncStatus();

      const totalCount = data.length;
      const syncedCount = Object.values(syncStatus).filter(status => status === 'synced').length;
      const pendingCount = totalCount - syncedCount;

      document.getElementById('totalDataCount').textContent = totalCount;
      document.getElementById('syncedDataCount').textContent = syncedCount;
      document.getElementById('pendingDataCount').textContent = pendingCount;

    } catch (error) {
      console.error('更新数据统计失败:', error);
    }
  }

  async loadFieldGuide() {
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'generateFieldGuide'
      });

      if (result.success) {
        this.fieldGuide = result;
        this.renderFieldGuide();
      }
    } catch (error) {
      console.error('加载字段指南失败:', error);
    }
  }

  renderFieldGuide() {
    if (!this.fieldGuide) return;

    const fieldList = document.getElementById('fieldList');
    fieldList.innerHTML = '';

    this.fieldGuide.fields.forEach(field => {
      const fieldItem = document.createElement('div');
      fieldItem.className = 'field-item';
      fieldItem.innerHTML = `
        <div class="field-name">
          ${field.name}
          ${field.required ? '<span class="field-required">*</span>' : ''}
        </div>
        <div class="field-type">${field.type}</div>
        <div class="field-description">${field.description}</div>
      `;
      fieldList.appendChild(fieldItem);
    });
  }

  showFieldGuide() {
    if (!this.fieldGuide) return;

    const modal = document.getElementById('fieldGuideModal');
    const content = document.getElementById('fieldGuideContent');

    content.innerHTML = `
      <div class="help-section">
        <div class="help-title">${this.fieldGuide.title}</div>
        <div class="help-content">${this.fieldGuide.description}</div>
      </div>

      <div class="field-guide">
        <div class="field-guide-title">详细字段配置</div>
        <div class="field-list">
          ${this.fieldGuide.fields.map(field => `
            <div class="field-item">
              <div class="field-name">
                ${field.name}
                ${field.required ? '<span class="field-required">*</span>' : ''}
              </div>
              <div class="field-type">${field.type}</div>
              <div class="field-description">${field.description}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="help-section">
        <div class="help-title">配置提示</div>
        <div class="help-content">
          <ul class="help-steps">
            ${this.fieldGuide.tips.map(tip => `<li>${tip}</li>`).join('')}
          </ul>
        </div>
      </div>

      <div class="wizard-section">
        <div class="wizard-title">📋 配置检查清单</div>
        <div style="background: white; padding: 15px; border-radius: 6px;">
          <div style="margin-bottom: 10px;">
            <input type="checkbox" id="check1" style="margin-right: 8px;">
            <label for="check1">已创建飞书多维表格</label>
          </div>
          <div style="margin-bottom: 10px;">
            <input type="checkbox" id="check2" style="margin-right: 8px;">
            <label for="check2">已添加所有建议字段</label>
          </div>
          <div style="margin-bottom: 10px;">
            <input type="checkbox" id="check3" style="margin-right: 8px;">
            <label for="check3">已设置表格为"公开可编辑"</label>
          </div>
          <div style="margin-bottom: 10px;">
            <input type="checkbox" id="check4" style="margin-right: 8px;">
            <label for="check4">已获取分享链接</label>
          </div>
          <div>
            <input type="checkbox" id="check5" style="margin-right: 8px;">
            <label for="check5">已在插件中配置链接</label>
          </div>
        </div>
      </div>
    `;

    modal.style.display = 'block';
  }

  showWizard() {
    // 显示配置向导
    const modal = document.getElementById('fieldGuideModal');
    const content = document.getElementById('fieldGuideContent');

    content.innerHTML = `
      <div class="wizard-section">
        <div class="wizard-title">🚀 详细配置向导</div>
        <div class="wizard-steps">
          <div class="wizard-step active">
            <div class="wizard-step-number">1</div>
            <div class="wizard-step-text">创建飞书表格</div>
          </div>
          <div class="wizard-step">
            <div class="wizard-step-number">2</div>
            <div class="wizard-step-text">配置字段</div>
          </div>
          <div class="wizard-step">
            <div class="wizard-step-number">3</div>
            <div class="wizard-step-text">分享设置</div>
          </div>
          <div class="wizard-step">
            <div class="wizard-step-number">4</div>
            <div class="wizard-step-text">插件配置</div>
          </div>
        </div>
      </div>

      <div class="help-section">
        <div class="help-title">第一步：创建飞书多维表格</div>
        <div class="help-content">
          <ol class="help-steps">
            <li>打开飞书，点击"工作台" → "多维表格"</li>
            <li>点击"新建表格"，选择"空白表格"</li>
            <li>给表格起个名字，如"小红书数据收集"</li>
            <li>点击"创建"完成表格创建</li>
          </ol>
        </div>
      </div>

      <div class="help-section">
        <div class="help-title">第二步：配置表格字段</div>
        <div class="help-content">
          <p>在表格中添加以下字段：</p>
          <div style="background: white; padding: 15px; border-radius: 6px; margin: 10px 0;">
            ${this.fieldGuide ? this.fieldGuide.fields.map(field => `
              <div style="margin-bottom: 8px; padding: 8px; background: #f8f9fa; border-radius: 4px;">
                <strong>${field.name}</strong> (${field.type}) - ${field.description}
                ${field.required ? ' <span style="color: #ff4d4f;">*</span>' : ''}
              </div>
            `).join('') : '<p>加载中...</p>'}
          </div>
        </div>
      </div>

      <div class="help-section">
        <div class="help-title">第三步：分享设置</div>
        <div class="help-content">
          <ol class="help-steps">
            <li>点击表格右上角的"分享"按钮</li>
            <li>选择"互联网上的任何人"</li>
            <li>权限设置为"可编辑"</li>
            <li>点击"创建链接"</li>
            <li>复制生成的分享链接</li>
          </ol>
          <div class="tips-section">
            <div class="tips-title">⚠️ 重要提醒</div>
            <ul class="tips-list">
              <li>必须设置为"可编辑"，插件才能写入数据</li>
              <li>请妥善保管分享链接，不要泄露给无关人员</li>
              <li>任何人有链接都可以编辑表格，请谨慎设置</li>
            </ul>
          </div>
        </div>
      </div>

      <div class="help-section">
        <div class="help-title">第四步：插件配置</div>
        <div class="help-content">
          <ol class="help-steps">
            <li>将复制的分享链接粘贴到插件的"飞书表格链接"输入框中</li>
            <li>点击"保存配置"</li>
            <li>点击"测试连接"验证配置是否正确</li>
            <li>配置完成后即可开始使用插件</li>
          </ol>
        </div>
      </div>
    `;

    modal.style.display = 'block';
  }

  closeModal() {
    document.getElementById('fieldGuideModal').style.display = 'none';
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

  async saveConfigToStorage(config) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({
        feishuTableUrl: config.feishuTableUrl,
        autoSync: config.autoSync,
        feishuConfigured: config.feishuConfigured
      }, () => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
        } else {
          resolve();
        }
      });
    });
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

  showStatusMessage(message, type) {
    const statusMessage = document.getElementById('statusMessage');
    statusMessage.className = `status-message status-${type}`;
    statusMessage.textContent = message;
    statusMessage.classList.remove('hidden');

    // 自动隐藏成功消息
    if (type === 'success') {
      setTimeout(() => {
        this.hideStatusMessage();
      }, 3000);
    }
  }

  hideStatusMessage() {
    const statusMessage = document.getElementById('statusMessage');
    statusMessage.classList.add('hidden');
  }
}

// 初始化设置管理器
document.addEventListener('DOMContentLoaded', () => {
  new OptionsManager();
});