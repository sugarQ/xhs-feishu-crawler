// 飞书API提交类 - 支持多维表格和表单
class FeishuFormAPI {
  constructor() {
    this.apiBaseUrl = 'https://open.feishu.cn/open-apis';
  }

  // 识别飞书链接类型
  identifyLinkType(url) {
    if (url.includes('feishu.cn')) {
      if (url.includes('/bitable/')) {
        return 'bitable'; // 多维表格
      } else if (url.includes('/sheets/')) {
        return 'sheet'; // 普通表格
      } else if (url.includes('/form/')) {
        return 'form'; // 表单
      } else if (url.includes('/wiki/')) {
        // 检查是否包含表格参数
        if (url.includes('table=')) {
          return 'bitable'; // 维基中的多维表格
        }
        return 'wiki'; // 维基页面（可能包含表格）
      }
    }
    return 'unknown';
  }

  // 提取飞书链接中的ID
  extractFeishuId(url) {
    // 处理多维表格链接: https://xxx.feishu.cn/wiki/xxx?table=xxx&view=xxx
    if (url.includes('/wiki/')) {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const params = urlObj.searchParams;

      // 提取 Wiki ID
      const wikiMatch = pathname.match(/\/wiki\/([a-zA-Z0-9]+)/);
      const wikiId = wikiMatch ? wikiMatch[1] : null;

      // 检查是否有 table 参数
      const tableId = params.get('table');
      const viewId = params.get('view');

      if (tableId) {
        return {
          type: 'wiki-bitable',
          wikiId: wikiId,
          tableId: tableId,
          viewId: viewId,
          url: url
        };
      }

      return {
        type: 'wiki',
        wikiId: wikiId,
        viewId: viewId,
        url: url
      };
    }

    // 处理直接的多维表格链接: https://xxx.feishu.cn/base/xxx?table=xxx&view=xxx
    if (url.includes('/base/')) {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const params = urlObj.searchParams;

      // 提取 App Token
      const appMatch = pathname.match(/\/base\/([a-zA-Z0-9]+)/);
      const appToken = appMatch ? appMatch[1] : null;

      // 检查是否有 table 参数
      const tableId = params.get('table');
      const viewId = params.get('view');

      return {
        type: 'bitable',
        appToken: appToken,
        tableId: tableId,
        viewId: viewId,
        url: url
      };
    }

    // 处理电子表格链接: https://xxx.feishu.cn/sheets/xxx?sheet=xxx
    if (url.includes('/sheets/')) {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const params = urlObj.searchParams;

      // 提取 Spreadsheet Token
      const sheetMatch = pathname.match(/\/sheets\/([a-zA-Z0-9]+)/);
      const spreadsheetToken = sheetMatch ? sheetMatch[1] : null;

      // 检查是否有 sheet 参数
      const sheetId = params.get('sheet');

      return {
        type: 'sheet',
        spreadsheetToken: spreadsheetToken,
        sheetId: sheetId,
        url: url
      };
    }

    return null;
  }

  // 延迟函数
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // 获取访问令牌
  async getAccessToken() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['feishuAccessToken'], (result) => {
        resolve(result.feishuAccessToken || '');
      });
    });
  }

  // 分析表格结构
  async analyzeTableStructure(tableUrl) {
    try {
      console.log('开始分析表格结构:', tableUrl);

      const ids = this.extractFeishuId(tableUrl);
      if (!ids) {
        throw new Error('无法解析飞书链接');
      }

      const analysis = {
        type: ids.type,
        linkType: this.identifyLinkType(tableUrl),
        ids: ids,
        hasTableId: !!ids.tableId,
        hasViewId: !!ids.viewId,
        recommendedFields: [],
        apiRequirement: '未知',
        suggestions: []
      };

      // 根据不同类型进行分析
      if (ids.type === 'wiki' || ids.type === 'wiki-bitable') {
        analysis.suggestions.push('这是一个维基页面链接');
        if (ids.tableId) {
          analysis.suggestions.push('已指定表格ID，可以直接访问多维表格');
          analysis.apiRequirement = '需要API权限或使用表单提交';
        } else {
          analysis.suggestions.push('未指定表格ID，需要先在页面中查找表格');
          analysis.apiRequirement = '需要页面操作，建议使用模拟提交';
        }

        // 尝试检测真实的表格字段
        try {
          console.log('尝试检测Wiki多维表格字段...');
          const detectedFields = await this.getPublicBitableFields(ids);
          if (detectedFields && detectedFields.length > 0) {
            analysis.realFields = detectedFields;
            analysis.recommendedFields = detectedFields.map(field => ({
              name: field.name,
              type: this.mapFieldType(field.type),
              required: field.required || false,
              description: `字段类型: ${field.type}`
            }));
          }
        } catch (detectError) {
          console.log('字段检测失败，使用默认字段:', detectError.message);
          // 使用默认字段
          analysis.recommendedFields = [
            { name: '标题', type: '文本', required: true, description: '笔记标题' },
            { name: '内容', type: '多行文本', required: true, description: '笔记正文' },
            { name: '作者', type: '文本', required: true, description: '发布者昵称' },
            { name: '点赞数', type: '数字', required: false, description: '点赞数量' },
            { name: '收藏数', type: '数字', required: false, description: '收藏数量' },
            { name: '评论数', type: '数字', required: false, description: '评论数量' },
            { name: '图片链接', type: '文本', required: false, description: '图片URL，多个用逗号分隔' },
            { name: '视频链接', type: '文本', required: false, description: '视频URL' },
            { name: '来源链接', type: 'URL', required: false, description: '原始链接' },
            { name: '发布时间', type: '日期', required: false, description: '发布时间' },
            { name: '标签', type: '多选', required: false, description: '话题标签' },
            { name: '位置', type: '文本', required: false, description: '位置信息' },
            { name: '抓取时间', type: '日期', required: false, description: '抓取时间' }
          ];
        }
        analysis.apiRequirement = '可以尝试通过公开表单提交，不需要API权限';
      } else {
        analysis.type = '未知类型';
        analysis.error = '无法识别的链接格式';
      }
      return {
        success: true,
        analysis: analysis
      };
    } catch (error) {
      return { success: false, message: '分析表格结构失败: ' + error.message };
    }
  }

  // 获取公开多维表格的字段信息
  async getPublicBitableFields(ids) {
    console.log('尝试获取多维表格字段...');
    // 构造表格URL
    const baseUrl = 'https://kcn1s7iq0vec.feishu.cn';
    const tableUrl = ids.tableId
      ? `${baseUrl}/wiki/${ids.wikiId}?table=${ids.tableId}`
      : `${baseUrl}/wiki/${ids.wikiId}`;
    try {
      console.log('访问表格页面:', tableUrl);
      // 获取表格页面
      const response = await fetch(tableUrl);
      if (!response.ok) {
        throw new Error(`无法访问表格: ${response.status}`);
      }
      const html = await response.text();
      // 解析字段信息
      const fields = this.extractFieldsFromTableHTML(html);
      if (fields.length > 0) {
        console.log('检测到字段:', fields);
        return fields;
      } else {
        throw new Error('未找到表格字段');
      }
    } catch (error) {
      console.error('获取表格字段失败:', error);
      throw error;
    }
  }

  // 从表格HTML中提取字段信息
  extractFieldsFromTableHTML(html) {
    const fields = [];
    try {
      // 查找表头信息
      const headerPatterns = [
        /"field_name":"([^"]+)"/g,
        /"fieldName":"([^"]+)"/g,
        /"name":"([^"]+)".*?"type":"([a-zA-Z]+)/g,
        /<th[^>]*>([^<]+)<\/th>/g,
        /<div[^>]*class="[^"]*header[^"]*"[^>]*>([^<]+)<\/div>/g
      ];
      for (const pattern of headerPatterns) {
        let match;
        while ((match = pattern.exec(html)) !== null) {
          const fieldName = match[1].trim();
          // 过滤掉无效的字段名
          if (fieldName &&
              fieldName !== '' &&
              !fieldName.includes('操作') &&
              !fieldName.includes('checkbox') &&
              !fieldName.includes('选择') &&
              !fields.some(f => f.name === fieldName)) {
            // 推断字段类型
            let fieldType = 'text';
            const fieldTypeMatch = match[2];
            if (fieldTypeMatch) {
              if (fieldTypeMatch.includes('number') || fieldTypeMatch.includes('digit')) {
                fieldType = 'number';
              } else if (fieldTypeMatch.includes('date') || fieldTypeMatch.includes('time')) {
                fieldType = 'date';
              } else if (fieldTypeMatch.includes('url') || fieldTypeMatch.includes('link')) {
                fieldType = 'url';
              } else if (fieldTypeMatch.includes('image') || fieldTypeMatch.includes('attach')) {
                fieldType = 'attachment';
              } else if (fieldTypeMatch.includes('select') || fieldTypeMatch.includes('option')) {
                fieldType = 'select';
              }
            }
            // 根据字段名推断类型
            if (fieldName.includes('时间') || fieldName.includes('日期')) {
              fieldType = 'date';
            } else if (fieldName.includes('数量') || fieldName.includes('次数') || fieldName.includes('点赞')) {
              fieldType = 'number';
            } else if (fieldName.includes('链接') || fieldName.includes('URL')) {
              fieldType = 'url';
            } else if (fieldName.includes('图片') || fieldName.includes('附件')) {
              fieldType = 'attachment';
            }
            fields.push({
              name: fieldName,
              type: fieldType,
              required: false
            });
          }
        }
      }
      // 如果没找到，尝试查找列信息
      if (fields.length === 0) {
        // 查找列配置
        const columnPatterns = [
          /"columns":\s*\[([^\]]+)\]/g,
          /"fields":\s*\[([^\]]+)\]/g
        ];
        for (const pattern of columnPatterns) {
          const match = pattern.exec(html);
          if (match) {
            const columnsStr = match[1];
            // 提取字段名
            const fieldMatches = columnsStr.match(/"name":"([^"]+)"/g) || [];
            fieldMatches.forEach(fieldMatch => {
              const fieldName = fieldMatch.split(':')[1].replace(/"/g, '');
              if (fieldName && !fields.some(f => f.name === fieldName)) {
                fields.push({
                  name: fieldName,
                  type: 'text',
                  required: false
                });
              }
            });
          }
        }
      }
      return fields;
    } catch (error) {
      console.error('提取字段失败:', error);
      return [];
    }
  }

  // 映射字段类型
  mapFieldType(type) {
    const typeMap = {
      'text': '文本',
      'multi_text': '多行文本',
      'number': '数字',
      'date': '日期',
      'datetime': '日期时间',
      'url': 'URL',
      'attachment': '附件',
      'select': '单选',
      'multi_select': '多选',
      'user': '成员',
      'checkbox': '复选框',
      'currency': '货币',
      'percent': '百分比',
      'rating': '评分',
      'formula': '公式',
      'lookup': '关联',
      'rollup': '汇总'
    };
    return typeMap[type] || type;
  }

  // 生成字段配置指南
  async generateFieldGuide() {
    return {
      title: '小红书数据抓取字段配置指南',
      description: '请根据您的飞书表格类型创建相应字段',
      tableTypes: [
        {
          type: '多维表格',
          fields: [
            { name: '标题', type: '文本', required: true },
            { name: '内容', type: '多行文本', required: true },
            { name: '作者', type: '文本', required: true },
            { name: '点赞数', type: '数字', required: false },
            { name: '收藏数', type: '数字', required: false },
            { name: '评论数', type: '数字', required: false },
            { name: '图片链接', type: '文本', required: false },
            { name: '来源链接', type: 'URL', required: false },
            { name: '发布时间', type: '日期', required: false },
            { name: '标签', type: '多选', required: false }
          ]
        },
        {
          type: '普通表格',
          fields: [
            { name: '标题', type: '文本', required: true },
            { name: '内容', type: '文本', required: true },
            { name: '作者', type: '文本', required: true },
            { name: '点赞数', type: '数字', required: false },
            { name: '评论数', type: '数字', required: false },
            { name: '图片链接', type: '文本', required: false },
            { name: '来源链接', type: 'URL', required: false },
            { name: '发布时间', type: '日期', required: false },
            { name: '标签', type: '文本', required: false }
          ]
        }
      ]
    };
  }

  // 提交到多维表格
  async submitToBitable(tableUrl, record) {
    console.log('提交到多维表格:', tableUrl);

    try {
      // 首先尝试通过页面提交
      console.log('尝试通过页面提交...');
      return await this.submitViaBitablePage(tableUrl, record);
    } catch (pageError) {
      console.log('页面提交失败:', pageError.message);

      // 如果页面提交失败，尝试API提交
      try {
        console.log('尝试通过API提交...');
        return await this.submitToBitableAPI(tableUrl, record);
      } catch (apiError) {
        console.log('API提交失败:', apiError.message);

        // 最后尝试公开表单提交
        try {
          console.log('尝试通过公开表单提交...');
          const ids = this.extractFeishuId(tableUrl);
          return await this.submitToPublicForm(ids, record);
        } catch (formError) {
          throw new Error('所有提交方式都失败了: ' + formError.message);
        }
      }
    }
  }

  // 通过公开表单提交
  async submitToPublicForm(ids, record) {
    console.log('尝试通过公开表单提交...');

    try {
      // 构造表单URL
      const formUrl = `https://kcn1s7iq0vec.feishu.cn/share/form/form?url=${encodeURIComponent(ids.url)}`;

      // 准备表单数据
      const formData = new FormData();
      formData.append('title', record.title || '');
      formData.append('content', record.content || '');
      formData.append('author', record.author || '');
      formData.append('likes', record.likes || 0);
      formData.append('comments', record.comments || 0);
      formData.append('favorites', record.favorites || 0);
      formData.append('images', record.images ? record.images.join(',') : '');
      formData.append('url', record.url || '');
      formData.append('publishTime', record.publishTime || '');
      formData.append('tags', record.tags ? record.tags.join(',') : '');
      formData.append('location', record.location || '');
      formData.append('crawlTime', record.crawlTime || new Date().toISOString());

      // 提交表单
      const submitResponse = await fetch(formUrl, {
        method: 'POST',
        body: formData,
        headers: {
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });

      if (submitResponse.ok || submitResponse.status === 302) {
        return {
          success: true,
          message: '表单提交成功',
          recordId: 'form_' + Date.now()
        };
      } else {
        throw new Error(`表单提交失败: ${submitResponse.status}`);
      }
    } catch (error) {
      console.error('表单提交失败:', error);
      throw error;
    }
  }

  // 通过API提交到多维表格
  async submitToBitableAPI(tableUrl, record) {
    const ids = this.extractFeishuId(tableUrl);
    if (!ids) {
      throw new Error('无法解析表格链接');
    }

    // 首先尝试使用公开表单提交（不需要权限）
    try {
      console.log('尝试使用公开表单提交...');
      return await this.submitToPublicForm(ids, record);
    } catch (formError) {
      console.log('公开表单提交失败:', formError.message);

      // 如果有访问令牌，尝试使用API提交
      const accessToken = await this.getAccessToken();
      if (!accessToken) {
        throw new Error('未配置飞书访问令牌，且无法使用公开表单');
      }

      // 根据链接类型决定API调用方式
      let apiUrl, requestData;

      if (ids.wikiId && ids.tableId) {
      // 维基中的多维表格
      // 需要先获取表格信息，再写入数据
      apiUrl = `${this.apiBaseUrl}/bitable/v1/apps/${ids.wikiId}/tables/${ids.tableId}/records`;
    } else if (ids.appToken) {
      // 直接的多维表格链接
      apiUrl = `${this.apiBaseUrl}/bitable/v1/apps/${ids.appToken}/tables/tblXXXX/records`;
      // 需要先获取默认表格ID
      const tables = await this.getBitableTables(ids.appToken, accessToken);
      if (tables.length > 0) {
        apiUrl = `${this.apiBaseUrl}/bitable/v1/apps/${ids.appToken}/tables/${tables[0].table_id}/records`;
      }
    } else {
      throw new Error('不支持的链接格式');
    }

    // 构建数据
    const recordData = this.transformToBitableFormat(record);

    requestData = {
      fields: recordData
    };

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify(requestData)
    });

    const result = await response.json();

    if (result.code !== 0) {
      throw new Error(result.msg || '多维表格API提交失败');
    }

    return {
      success: true,
      message: '多维表格提交成功',
      recordId: result.data.record.record_id
    };
  }
  }

  // 统一的提交入口
  async submitToFeishu(url, record) {
    console.log('提交到飞书:', url);

    try {
      // 识别链接类型
      const linkType = this.identifyLinkType(url);
      console.log('链接类型:', linkType);

      // 根据类型选择提交方式
      switch (linkType) {
        case 'bitable':
          return await this.submitToBitable(url, record);
        case 'sheet':
          throw new Error('暂不支持普通表格提交');
        case 'form':
          throw new Error('暂不支持表单提交');
        case 'wiki':
          // 维基页面，尝试查找表格并提交
          return await this.submitToBitable(url, record);
        default:
          throw new Error('不支持的链接类型');
      }
    } catch (error) {
      console.error('提交失败:', error);
      throw error;
    }
  }

  // 通过页面提交到多维表格
  async submitViaBitablePage(tableUrl, record) {
    console.log('通过页面提交到多维表格:', tableUrl);

    // 创建或激活标签页
    const tab = await chrome.tabs.create({ url: tableUrl, active: false });

    // 等待页面加载
    await this.delay(3000);

    try {
      // 如果是 Wiki 页面，先查找表格
      if (tableUrl.includes('/wiki/') && !tableUrl.includes('table=')) {
        console.log('检测到 Wiki 页面，查找表格...');

        // 注入查找表格的函数
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            eval(findTableInWikiPageFunction);
            return findTableInWikiPage();
          }
        });

        // 执行查找
        const tableResults = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          function: () => {
            return typeof findTableInWikiPage === 'function' ? findTableInWikiPage() : null;
          }
        });

        if (tableResults && tableResults[0] && tableResults[0].result) {
          const foundTableUrl = tableResults[0].result;
          console.log('找到表格链接:', foundTableUrl);
          // 更新标签页到表格链接
          await chrome.tabs.update(tab.id, { url: foundTableUrl });
          await this.delay(2000);
        }
      }

      // 注入提交函数
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          eval(submitToBitableInPageFunction);
        }
      });

      // 执行提交
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        function: () => {
          return typeof submitToBitableInPage === 'function'
            ? submitToBitableInPage(JSON.stringify(record))
            : null;
        }
      });

      console.log('页面提交结果:', results);

      if (results && results[0] && results[0].result) {
        return results[0].result;
      }

      throw new Error('页面提交失败');
    } finally {
      // 关闭标签页
      await chrome.tabs.remove(tab.id);
    }
  }

  
  // 转换数据格式为多维表格格式
  transformToBitableFormat(record) {
    return {
      '标题': record.title || '',
      '内容': record.content || '',
      '作者': record.author || '',
      '点赞数': record.likes || 0,
      '评论数': record.comments || 0,
      '图片链接': record.images ? record.images.join(', ') : '',
      '视频链接': record.video || '',
      '来源链接': record.url || '',
      '发布时间': record.publishTime || '',
      '标签': record.tags ? record.tags.join(', ') : '',
      '位置': record.location || '',
      '抓取时间': record.crawlTime || new Date().toISOString()
    };
  }

  // 获取多维表格列表
  async getBitableTables(appToken, accessToken) {
    const apiUrl = `${this.apiBaseUrl}/bitable/v1/apps/${appToken}/tables`;

    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });

    const result = await response.json();

    if (result.code !== 0) {
      throw new Error(result.msg || '获取表格列表失败');
    }

    return result.data.items || [];
  }
}


// 查找Wiki页面中的表格 - 作为字符串存储，以便注入
const findTableInWikiPageFunction = `
function findTableInWikiPage() {
  console.log('在Wiki页面中查找表格...');

  // 查找多维表格链接
  const tableLinks = document.querySelectorAll('a[href*="table="]');
  for (const link of tableLinks) {
    const href = link.getAttribute('href');
    if (href && href.includes('table=')) {
      // 构造完整URL
      const fullUrl = href.startsWith('http') ? href : (window.location.origin + href);
      console.log('找到表格链接:', fullUrl);
      return fullUrl;
    }
  }

  // 查找iframe中的表格
  const iframes = document.querySelectorAll('iframe');
  for (const iframe of iframes) {
    try {
      const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
      const iframeTableLinks = iframeDoc.querySelectorAll('a[href*="table="]');
      for (const link of iframeTableLinks) {
        const href = link.getAttribute('href');
        if (href && href.includes('table=')) {
          const fullUrl = href.startsWith('http') ? href : (window.location.origin + href);
          console.log('在iframe中找到表格链接:', fullUrl);
          return fullUrl;
        }
      }
    } catch (e) {
      // 跨域iframe无法访问，忽略
    }
  }

  return null;
}
`;

// 在页面中提交到多维表格 - 作为字符串存储，以便注入
const submitToBitableInPageFunction = `
function submitToBitableInPage(record) {
  return new Promise((resolve) => {
    try {
      console.log('开始在页面中提交数据...');

      // 查找新建记录按钮
      const addBtnSelectors = [
        'button[aria-label*="新建记录"]',
        'button[aria-label*="添加记录"]',
        'button[title*="新建记录"]',
        'button[title*="添加记录"]',
        '.new-record-btn',
        '.add-record-btn',
        '[data-testid="new-record-btn"]',
        '[data-testid="add-record-btn"]',
        '.feishu-bitable-add-btn',
        '.lark-bitable-add-btn',
        '.bitable-toolbar button:first-child',
        '.bitable-header button:first-child',
        'button[class*="add"]',
        'button[class*="new"]',
        'button[class*="create"]'
      ];

      let addBtn = null;
      for (const selector of addBtnSelectors) {
        addBtn = document.querySelector(selector) || document.evaluate('//button[contains(text(), "新建记录")]', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
        if (addBtn) break;
      }

      if (!addBtn) {
        console.log('未找到新建记录按钮');
        resolve({ success: false, message: '未找到新建记录按钮' });
        return;
      }

      console.log('找到新建记录按钮，点击...');
      addBtn.click();

      // 等待表单加载
      setTimeout(() => {
        try {
          // 查找表单容器
          const formContainer = document.querySelector('.modal-content, .dialog-content, .feishu-form, .lark-form, [role="dialog"], .bitable-form');
          if (!formContainer) {
            console.log('未找到表单容器');
            resolve({ success: false, message: '未找到表单容器' });
            return;
          }

          console.log('找到表单容器，开始填写数据...');

          // 填写表单数据
          const fieldMappings = [
            { field: 'title', selectors: ['input[placeholder*="标题"]', 'input[name*="title"]', '[data-field="title"]'] },
            { field: 'content', selectors: ['textarea[placeholder*="内容"]', 'textarea[name*="content"]', '[data-field="content"]'] },
            { field: 'author', selectors: ['input[placeholder*="作者"]', 'input[name*="author"]', '[data-field="author"]'] },
            { field: 'likes', selectors: ['input[placeholder*="点赞"]', 'input[name*="likes"]', '[data-field="likes"]', 'input[type="number"]'] },
            { field: 'comments', selectors: ['input[placeholder*="评论"]', 'input[name*="comments"]', '[data-field="comments"]'] },
            { field: 'images', selectors: ['input[placeholder*="图片"]', 'input[name*="images"]', '[data-field="images"]'] },
            { field: 'url', selectors: ['input[placeholder*="链接"]', 'input[name*="url"]', '[data-field="url"]', 'input[type="url"]'] },
            { field: 'publishTime', selectors: ['input[placeholder*="时间"]', 'input[name*="time"]', '[data-field="time"]', 'input[type="date"]'] },
            { field: 'tags', selectors: ['input[placeholder*="标签"]', 'input[name*="tags"]', '[data-field="tags"]'] }
          ];

          for (const mapping of fieldMappings) {
            const value = record[mapping.field];
            if (value === undefined || value === null || value === '') continue;

            for (const selector of mapping.selectors) {
              const input = formContainer.querySelector(selector);
              if (input) {
                if (input.tagName === 'INPUT' || input.tagName === 'TEXTAREA') {
                  input.value = value;
                  input.dispatchEvent(new Event('input', { bubbles: true }));
                  input.dispatchEvent(new Event('change', { bubbles: true }));
                  console.log('填写字段 ' + mapping.field + ': ' + value);
                  break;
                }
              }
            }
          }

          // 查找提交按钮
          const submitBtnSelectors = [
            'button[type="submit"]',
            '.submit-btn',
            '.confirm-btn',
            '.save-btn',
            'button[aria-label*="提交"]',
            'button[aria-label*="确认"]',
            'button[aria-label*="保存"]',
            '[data-testid="submit-btn"]',
            '[data-testid="confirm-btn"]',
            '.form-footer button:last-child',
            '.modal-footer button:last-child'
          ];

          let submitBtn = null;
          for (const selector of submitBtnSelectors) {
            submitBtn = formContainer.querySelector(selector) || document.evaluate('//button[contains(text(), "提交")]', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
            if (submitBtn) break;
          }

          if (submitBtn) {
            console.log('找到提交按钮，准备提交');
            submitBtn.click();
            resolve({
              success: true,
              message: '数据已提交',
              recordId: 'record_' + Date.now()
            });
          } else {
            console.log('未找到提交按钮');
            resolve({ success: false, message: '未找到提交按钮' });
          }

        } catch (error) {
          console.error('表单填写失败:', error);
          resolve({ success: false, message: '表单填写失败: ' + error.message });
        }
      }, 5000); // 增加等待时间到5秒
    });

  } catch (error) {
    console.error('页面提交失败:', error);
    resolve({ success: false, message: error.message });
  }
}
`;


// 创建全局实例
const feishuAPI = new FeishuFormAPI();

// 监听来自content script的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Background收到消息:', request);

  if (request.action === 'submitToFeishu') {
    feishuAPI.submitToFeishu(request.url, request.data)
      .then(result => {
        console.log('提交成功:', result);
        sendResponse({ success: true, result: result });
      })
      .catch(error => {
        console.error('提交失败:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true; // 异步响应
  }

  if (request.action === 'analyzeTableStructure') {
    feishuAPI.analyzeTableStructure(request.url)
      .then(result => {
        console.log('分析完成:', result);
        sendResponse(result);
      })
      .catch(error => {
        console.error('分析失败:', error);
        sendResponse({ success: false, message: error.message });
      });
    return true; // 异步响应
  }

  if (request.action === 'generateFieldGuide') {
    feishuAPI.generateFieldGuide()
      .then(guide => {
        sendResponse({ success: true, guide: guide });
      })
      .catch(error => {
        sendResponse({ success: false, message: error.message });
      });
    return true; // 异步响应
  }

  if (request.action === 'getFeishuFields') {
    const ids = feishuAPI.extractFeishuId(request.url);
    if (ids && (ids.wikiId || ids.appToken)) {
      feishuAPI.getPublicBitableFields(ids)
        .then(fields => {
          sendResponse({ success: true, fields: fields });
        })
        .catch(error => {
          sendResponse({ success: false, message: error.message });
        });
    } else {
      sendResponse({ success: false, message: '无法解析飞书链接' });
    }
    return true; // 异步响应
  }

  // 导出方法供其他模块使用
  if (request.action === 'getFeishuAPI') {
    sendResponse({ success: true, api: feishuAPI });
  }
});

console.log('Feishu API background script loaded');