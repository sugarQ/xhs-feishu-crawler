// 小红书数据抓取扩展 - Background Script
console.log('小红书数据抓取扩展已启动');

// 存储抓取的数据
let crawledData = [];
let exportSettings = {
  autoExport: false,
  exportFormat: 'excel', // excel, json, csv
  includeImages: false,
  includeVideos: false
};

// 监听来自 content script 的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Background收到消息:', request);

  // 保存抓取的数据
  if (request.action === 'saveData') {
    const data = request.data;
    crawledData.push({
      ...data,
      timestamp: new Date().toISOString(),
      tabId: sender.tab.id
    });

    // 保存到 chrome.storage
    chrome.storage.local.set({
      crawledData: crawledData,
      lastUpdate: new Date().toISOString()
    });

    // 如果开启了自动导出
    if (exportSettings.autoExport) {
      exportToExcel([data]);
    }

    sendResponse({ success: true, count: crawledData.length });
    return true;
  }

  // 获取所有数据
  if (request.action === 'getAllData') {
    chrome.storage.local.get(['crawledData'], (result) => {
      const data = result.crawledData || [];
      sendResponse({ success: true, data: data });
    });
    return true;
  }

  // 清空数据
  if (request.action === 'clearData') {
    crawledData = [];
    chrome.storage.local.set({ crawledData: [] });
    sendResponse({ success: true });
    return true;
  }

  // 导出数据到 Excel
  if (request.action === 'exportToExcel') {
    chrome.storage.local.get(['crawledData'], (result) => {
      const data = result.crawledData || [];
      exportToExcel(data)
        .then(() => sendResponse({ success: true }))
        .catch(error => sendResponse({ success: false, error: error.message }));
    });
    return true;
  }

  // 更新设置
  if (request.action === 'updateSettings') {
    exportSettings = { ...exportSettings, ...request.settings };
    chrome.storage.local.set({ exportSettings: exportSettings });
    sendResponse({ success: true });
    return true;
  }

  // 获取设置
  if (request.action === 'getSettings') {
    chrome.storage.local.get(['exportSettings'], (result) => {
      const settings = result.exportSettings || exportSettings;
      sendResponse({ success: true, settings: settings });
    });
    return true;
  }

  // 打开数据查看器
  if (request.action === 'openDataViewer') {
    chrome.tabs.create({
      url: chrome.runtime.getURL('src/data-viewer.html')
    }, (tab) => {
      sendResponse({ success: true, tabId: tab.id });
    });
    return true; // 异步响应
  }
});

// 导出数据到 Excel
async function exportToExcel(data) {
  if (!data || data.length === 0) {
    throw new Error('没有数据可以导出');
  }

  // 创建一个新标签页来执行导出
  const tab = await chrome.tabs.create({
    url: chrome.runtime.getURL('src/export.html'),
    active: false
  });

  // 等待页面加载
  await new Promise(resolve => setTimeout(resolve, 500));

  // 发送数据到导出页面
  chrome.tabs.sendMessage(tab.id, {
    action: 'exportData',
    data: data,
    format: 'excel'
  });

  // 3秒后关闭标签页
  setTimeout(() => {
    chrome.tabs.remove(tab.id);
  }, 3000);
}

// 初始化
chrome.storage.local.get(['crawledData', 'exportSettings'], (result) => {
  if (result.crawledData) {
    crawledData = result.crawledData;
  }
  if (result.exportSettings) {
    exportSettings = { ...exportSettings, ...result.exportSettings };
  }
  console.log('初始化完成，数据条数:', crawledData.length);
});

console.log('Background script loaded');