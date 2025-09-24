class DataViewer {
  constructor() {
    this.data = [];
    this.filteredData = [];
    this.currentPage = 1;
    this.pageSize = 10;
    this.searchTerm = '';
    this.likesFilter = '0';
    this.commentsFilter = '0';
    this.collectsFilter = '0';
    this.sortBy = 'crawlTime';
    this.currentImages = []; // 当前预览的图片列表
    this.currentImageIndex = 0; // 当前预览的图片索引
    this.searchHistory = this.loadSearchHistory();
    this.init();
  }

  init() {
    this.setupEventListeners();
    this.setupOtherEventListeners();
    this.setupImagePreviewEvents();
    this.loadData();
  }

  setupEventListeners() {
    document.getElementById('refreshBtn').addEventListener('click', () => {
      this.loadData();
    });

    document.getElementById('configBtn').addEventListener('click', () => {
      this.openConfigModal();
    });

    document.getElementById('syncBtn').addEventListener('click', () => {
      this.syncToFeishu();
    });

    document.getElementById('exportBtn').addEventListener('click', () => {
      this.exportData();
    });

    // 搜索相关事件
    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener('input', (e) => {
      this.searchTerm = e.target.value.toLowerCase();
      this.currentPage = 1;
      this.filterAndRenderData();
      this.showSearchHistory();
    });

    searchInput.addEventListener('focus', () => {
      this.showSearchHistory();
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.hideSearchHistory();
        if (this.searchTerm) {
          this.saveSearchTerm(this.searchTerm);
        }
      }
    });

    // 点击外部隐藏搜索历史
    document.addEventListener('click', (e) => {
      const wrapper = document.querySelector('.search-input-wrapper');
      if (!wrapper.contains(e.target)) {
        this.hideSearchHistory();
      }
    });

    
    document.getElementById('sortBy').addEventListener('change', (e) => {
      this.sortBy = e.target.value;
      this.currentPage = 1;
      this.filterAndRenderData();
    });

    // 互动数据筛选
    document.getElementById('likesFilter').addEventListener('change', (e) => {
      this.likesFilter = e.target.value;
      this.currentPage = 1;
      this.filterAndRenderData();
    });

    document.getElementById('commentsFilter').addEventListener('change', (e) => {
      this.commentsFilter = e.target.value;
      this.currentPage = 1;
      this.filterAndRenderData();
    });

    document.getElementById('collectsFilter').addEventListener('change', (e) => {
      this.collectsFilter = e.target.value;
      this.currentPage = 1;
      this.filterAndRenderData();
    });

    // 重置筛选
    document.getElementById('resetFiltersBtn').addEventListener('click', () => {
      this.resetAllFilters();
    });
  }

  // 其他事件监听器
  setupOtherEventListeners() {
    document.getElementById('modalClose').addEventListener('click', () => {
      this.closeModal();
    });

    // 点击模态框外部关闭
    document.getElementById('detailModal').addEventListener('click', (e) => {
      if (e.target.id === 'detailModal') {
        this.closeModal();
      }
    });

    // 配置模态框事件
    document.getElementById('configModalClose').addEventListener('click', () => {
      this.closeConfigModal();
    });

    document.getElementById('cancelConfig').addEventListener('click', () => {
      this.closeConfigModal();
    });

    document.getElementById('saveConfig').addEventListener('click', () => {
      this.saveConfig();
    });

    // 配置选项卡切换
    document.querySelectorAll('.config-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        const tabName = e.target.dataset.tab;
        this.switchConfigTab(tabName);
      });
    });

    // 字段映射按钮
    const autoDetectBtn = document.getElementById('autoDetectFields');
    if (autoDetectBtn) {
      autoDetectBtn.addEventListener('click', this.autoDetectFeishuFields.bind(this));
    }
    const useDefaultBtn = document.getElementById('useDefaultMapping');
    if (useDefaultBtn) {
      useDefaultBtn.addEventListener('click', this.useDefaultFieldMapping.bind(this));
    }
    const clearMappingBtn = document.getElementById('clearMapping');
    if (clearMappingBtn) {
      clearMappingBtn.addEventListener('click', this.clearFieldMapping.bind(this));
    }

    // 点击配置模态框外部关闭
    document.getElementById('configModal').addEventListener('click', (e) => {
      if (e.target.id === 'configModal') {
        this.closeConfigModal();
      }
    });
  }

  async loadData() {
    try {
      const [data, syncStatus] = await Promise.all([
        this.getLocalData(),
        this.getSyncStatus()
      ]);

      this.data = data.map(item => ({
        ...item,
        syncStatus: syncStatus[item.id] || 'pending'
      }));

      this.filterAndRenderData();
    } catch (error) {
      console.error('加载数据失败:', error);
      this.showError('加载数据失败');
    }
  }

  filterAndRenderData() {
    this.filteredData = this.data.filter(item => {
      // 搜索过滤 - 在标题、内容、作者中进行模糊查询
      if (this.searchTerm) {
        const searchText = [
          item.title || '',
          item.content || '',
          item.author || ''
        ].join(' ').toLowerCase();

        if (!searchText.includes(this.searchTerm)) {
          return false;
        }
      }

      // 点赞数过滤
      if (this.likesFilter) {
        if (!this.isInLikesRange(item)) {
          return false;
        }
      }

      // 评论数过滤
      if (this.commentsFilter) {
        if (!this.isInCommentsRange(item)) {
          return false;
        }
      }

      // 收藏数过滤
      if (this.collectsFilter) {
        if (!this.isInCollectsRange(item)) {
          return false;
        }
      }

      return true;
    });

    // 排序
    this.sortData();

    this.renderTable();
  }

  // 排序数据
  sortData() {
    this.filteredData.sort((a, b) => {
      let valueA, valueB;

      switch (this.sortBy) {
        case 'publishTime':
          valueA = a.publishTimeRaw || a.publishTime || '';
          valueB = b.publishTimeRaw || b.publishTime || '';
          return valueB.localeCompare(valueA);
        case 'likes':
          valueA = a.likes || 0;
          valueB = b.likes || 0;
          return valueB - valueA;
        case 'comments':
          valueA = a.comments || 0;
          valueB = b.comments || 0;
          return valueB - valueA;
        case 'collects':
          valueA = a.collects || 0;
          valueB = b.collects || 0;
          return valueB - valueA;
        case 'crawlTime':
        default:
          valueA = a.crawlTime || '';
          valueB = b.crawlTime || '';
          return valueB.localeCompare(valueA);
      }
    });
  }

  // 检查点赞数范围
  isInLikesRange(item) {
    const likes = item.likes || 0;
    const minValue = parseInt(this.likesFilter) || 0;
    return likes >= minValue;
  }

  // 检查评论数范围
  isInCommentsRange(item) {
    const comments = item.comments || 0;
    const minValue = parseInt(this.commentsFilter) || 0;
    return comments >= minValue;
  }

  // 检查收藏数范围
  isInCollectsRange(item) {
    const collects = item.collects || 0;
    const minValue = parseInt(this.collectsFilter) || 0;
    return collects >= minValue;
  }

  // 保存搜索词到历史记录
  saveSearchTerm(term) {
    if (!term || term.trim() === '') return;

    const history = this.searchHistory.filter(h => h !== term);
    history.unshift(term);

    // 只保留最近10个
    if (history.length > 10) {
      history.splice(10);
    }

    this.searchHistory = history;
    localStorage.setItem('xhsSearchHistory', JSON.stringify(history));
  }

  // 加载搜索历史
  loadSearchHistory() {
    try {
      const history = localStorage.getItem('xhsSearchHistory');
      return history ? JSON.parse(history) : [];
    } catch (error) {
      console.error('加载搜索历史失败:', error);
      return [];
    }
  }

  // 显示搜索历史
  showSearchHistory() {
    const dropdown = document.getElementById('searchHistoryDropdown');
    const currentValue = this.searchTerm;

    if (this.searchHistory.length === 0 || currentValue) {
      dropdown.classList.remove('show');
      return;
    }

    const html = this.searchHistory
      .slice(0, 8) // 最多显示8条
      .map(term => `
        <div class="search-history-item" data-term="${term}">
          ${term}
        </div>
      `).join('');

    dropdown.innerHTML = html;
    dropdown.classList.add('show');

    // 绑定点击事件
    dropdown.querySelectorAll('.search-history-item').forEach(item => {
      item.addEventListener('click', () => {
        const term = item.dataset.term;
        document.getElementById('searchInput').value = term;
        this.searchTerm = term.toLowerCase();
        this.currentPage = 1;
        this.filterAndRenderData();
        this.hideSearchHistory();
        this.saveSearchTerm(term);
      });
    });
  }

  // 隐藏搜索历史
  hideSearchHistory() {
    const dropdown = document.getElementById('searchHistoryDropdown');
    dropdown.classList.remove('show');
  }

  // 重置所有筛选条件
  resetAllFilters() {
    // 重置搜索
    document.getElementById('searchInput').value = '';
    this.searchTerm = '';

    // 重置互动数据筛选
    document.getElementById('likesFilter').value = '0';
    this.likesFilter = '0';
    document.getElementById('commentsFilter').value = '0';
    this.commentsFilter = '0';
    document.getElementById('collectsFilter').value = '0';
    this.collectsFilter = '0';

    // 重置排序
    document.getElementById('sortBy').value = 'crawlTime';
    this.sortBy = 'crawlTime';

    // 刷新数据
    this.currentPage = 1;
    this.filterAndRenderData();
  }

  renderTable() {
    const tableContent = document.getElementById('tableContent');
    const tableStats = document.getElementById('tableStats');

    // 更新统计信息
    tableStats.textContent = `共 ${this.filteredData.length} 条数据`;

    if (this.filteredData.length === 0) {
      tableContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📊</div>
          <div class="empty-state-text">暂无数据</div>
          <div>${this.data.length === 0 ? '请先使用插件抓取小红书数据' : '没有符合筛选条件的数据'}</div>
        </div>
      `;
      this.renderPagination();
      return;
    }

    // 分页数据
    const startIndex = (this.currentPage - 1) * this.pageSize;
    const endIndex = startIndex + this.pageSize;
    const pageData = this.filteredData.slice(startIndex, endIndex);

    const tableHTML = `
      <table>
        <thead>
          <tr>
            <th>标题</th>
            <th>作者</th>
            <th>类型</th>
            <th>点赞数</th>
            <th>评论数</th>
            <th>收藏数</th>
            <th>发布时间</th>
            <th>同步状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${pageData.map(item => this.renderTableRow(item)).join('')}
        </tbody>
      </table>
    `;

    tableContent.innerHTML = tableHTML;
    this.renderPagination();

    // 绑定行操作事件
    this.bindRowEvents();
  }

  renderTableRow(item) {
    const statusClass = `status-${item.syncStatus}`;
    const statusText = this.getStatusText(item.syncStatus);

    // 处理笔记类型显示
    const typeBadge = item.noteType === 'video'
      ? '<span class="type-badge video">🎥 视频</span>'
      : '<span class="type-badge image">📷 图片</span>';

    // 处理媒体信息显示
    let mediaInfo = '';
    if (item.noteType === 'video') {
      mediaInfo = `<div class="media-info">视频笔记</div>`;
    } else if (item.noteType === 'image') {
      const imageCount = item.imageCount || item.images?.length || 0;
      mediaInfo = `<div class="media-info">${imageCount} 张图片</div>`;
    }

    return `
      <tr data-id="${item.id}">
        <td>
          <div class="cell-content" title="${item.title}">
            ${item.title || '无标题'}
          </div>
        </td>
        <td>
          <div class="cell-content" title="${item.author}">
            ${item.author || '未知'}
          </div>
        </td>
        <td>
          ${typeBadge}
          ${mediaInfo}
        </td>
        <td>${item.likes || 0}</td>
        <td>${item.comments || 0}</td>
        <td>${item.collects || 0}</td>
        <td>
          <div class="cell-content" title="${item.publishTime}">
            ${item.publishTime || '未知'}
          </div>
        </td>
        <td>
          <span class="status-badge ${statusClass}">
            ${statusText}
          </span>
        </td>
        <td>
          <div class="action-buttons">
            <button class="action-btn view" data-action="view" data-id="${item.id}">
              查看
            </button>
            <button class="action-btn delete" data-action="delete" data-id="${item.id}">
              删除
            </button>
          </div>
        </td>
      </tr>
    `;
  }

  renderPagination() {
    const pagination = document.getElementById('pagination');
    const totalPages = Math.ceil(this.filteredData.length / this.pageSize);

    if (totalPages <= 1) {
      pagination.innerHTML = '';
      return;
    }

    let paginationHTML = '';

    // 上一页
    paginationHTML += `
      <button class="page-btn" ${this.currentPage === 1 ? 'disabled' : ''}
              onclick="dataViewer.goToPage(${this.currentPage - 1})">
        上一页
      </button>
    `;

    // 页码
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= this.currentPage - 2 && i <= this.currentPage + 2)) {
        paginationHTML += `
          <button class="page-btn ${i === this.currentPage ? 'active' : ''}"
                  onclick="dataViewer.goToPage(${i})">
            ${i}
          </button>
        `;
      } else if (i === this.currentPage - 3 || i === this.currentPage + 3) {
        paginationHTML += '<span>...</span>';
      }
    }

    // 下一页
    paginationHTML += `
      <button class="page-btn" ${this.currentPage === totalPages ? 'disabled' : ''}
              onclick="dataViewer.goToPage(${this.currentPage + 1})">
        下一页
      </button>
    `;

    pagination.innerHTML = paginationHTML;
  }

  goToPage(page) {
    const totalPages = Math.ceil(this.filteredData.length / this.pageSize);
    if (page >= 1 && page <= totalPages) {
      this.currentPage = page;
      this.renderTable();
    }
  }

  bindRowEvents() {
    // 查看详情
    document.querySelectorAll('[data-action="view"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.target.dataset.id;
        this.showDetail(id);
      });
    });

    // 删除数据
    document.querySelectorAll('[data-action="delete"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.target.dataset.id;
        this.deleteData(id);
      });
    });
  }

  showDetail(id) {
    console.log('查看详情，ID:', id);
    console.log('所有数据ID:', this.data.map(d => d.id));

    const item = this.data.find(d => d.id === id);
    if (!item) {
      console.error('未找到ID为', id, '的数据');
      return;
    }

    const modalBody = document.getElementById('modalBody');
    modalBody.innerHTML = `
      <div class="detail-layout">
        <!-- 左侧列：媒体内容 -->
        <div class="detail-column media-column">
          ${item.noteType === 'image' && item.images && item.images.length > 0 ? `
          <div class="media-section">
            <div class="media-header">
              <h4 class="section-title">📷 图片内容</h4>
              <span class="media-count">${item.images.length} 张</span>
            </div>
            <div class="image-gallery">
              ${item.images.map(img => `
                <img src="${img}" alt="配图" class="detail-image" loading="lazy">
              `).join('')}
            </div>
          </div>
          ` : ''}
          ${item.noteType === 'video' ? `
          <div class="media-section">
            <div class="media-header">
              <h4 class="section-title">🎥 视频笔记</h4>
            </div>
            <div class="video-notice" style="padding: 20px; background: #f8f9fa; border: 1px solid #e9ecef; border-radius: 8px; text-align: center;">
              <div style="font-size: 48px; margin-bottom: 12px;">📹</div>
              <div style="font-weight: bold; margin-bottom: 8px; color: #495057;">这是一个视频笔记</div>
              <div style="color: #6c757d; margin-bottom: 16px;">视频内容需要在小红书App或网页版中查看</div>
              ${item.url ? `
                <a href="${item.url}" target="_blank" style="display: inline-block; padding: 10px 20px; background: #ff2741; color: white; text-decoration: none; border-radius: 6px; font-weight: bold;">
                  🔗 跳转到原笔记查看
                </a>
              ` : ''}
            </div>
          </div>
          ` : ''}
        </div>

        <!-- 右侧列：所有其他信息 -->
        <div class="detail-column info-column">
          <!-- 基本信息 -->
          <div class="detail-section">
            <h4 class="section-title">📝 基本信息</h4>
            <div class="detail-item">
              <div class="detail-label">标题</div>
              <div class="detail-value">${item.title || '无标题'}</div>
            </div>
            <div class="detail-item">
              <div class="detail-label">内容</div>
              <div class="detail-value">${item.content || '无内容'}</div>
            </div>
          </div>

          <!-- 作者信息 -->
          <div class="detail-section">
            <h4 class="section-title">👤 作者信息</h4>
            <div class="detail-item">
              <div class="detail-label">作者</div>
              <div class="detail-value">${item.author || '未知'}</div>
            </div>
            ${item.authorId ? `
            <div class="detail-item">
              <div class="detail-label">作者ID</div>
              <div class="detail-value">${item.authorId}</div>
            </div>
            ` : ''}
            ${item.authorUrl ? `
            <div class="detail-item">
              <div class="detail-label">作者链接</div>
              <div class="detail-value">
                <a href="${item.authorUrl}" target="_blank">查看作者主页</a>
              </div>
            </div>
            ` : ''}
          </div>

          <!-- 互动数据 -->
          <div class="detail-section">
            <h4 class="section-title">📊 互动数据</h4>
            <div class="detail-item">
              <div class="detail-value stats-grid">
                <div class="stat-item">
                  <span class="stat-number">${item.likes || 0}</span>
                  <span class="stat-label">点赞</span>
                </div>
                <div class="stat-item">
                  <span class="stat-number">${item.comments || 0}</span>
                  <span class="stat-label">评论</span>
                </div>
                <div class="stat-item">
                  <span class="stat-number">${item.collects || 0}</span>
                  <span class="stat-label">收藏</span>
                </div>
                <div class="stat-item">
                  <span class="stat-number">${item.shares || 0}</span>
                  <span class="stat-label">分享</span>
                </div>
              </div>
            </div>
          </div>

          <!-- 标签和话题 -->
          ${(item.tags || item.topics) ? `
          <div class="detail-section">
            <h4 class="section-title">🏷️ 标签话题</h4>
            ${item.tags ? `
            <div class="detail-item">
              <div class="detail-label">标签</div>
              <div class="detail-value tag-container">
                ${item.tags.map(tag => `<span class="tag">#${tag}</span>`).join('')}
              </div>
            </div>
            ` : ''}
            ${item.topics ? `
            <div class="detail-item">
              <div class="detail-label">话题</div>
              <div class="detail-value tag-container">
                ${item.topics.map(topic => `<span class="tag topic">${topic}</span>`).join('')}
              </div>
            </div>
            ` : ''}
          </div>
          ` : ''}

          <!-- 时间和位置 -->
          <div class="detail-section">
            <h4 class="section-title">📍 时间位置</h4>
            <div class="detail-item">
              <div class="detail-label">发布时间</div>
              <div class="detail-value">
                <div class="time-info">${item.publishTime || '未知'}</div>
                ${item.publishTimeRaw ? `<div class="time-raw">${item.publishTimeRaw}</div>` : ''}
              </div>
            </div>
            ${item.location ? `
            <div class="detail-item">
              <div class="detail-label">位置</div>
              <div class="detail-value location-info">📍 ${item.location}</div>
            </div>
            ` : ''}
          </div>

          <!-- 相关链接 -->
          <div class="detail-section">
            <h4 class="section-title">🔗 相关链接</h4>
            <div class="detail-item">
              <div class="detail-label">来源链接</div>
              <div class="detail-value">
                <a href="${item.url}" target="_blank" class="external-link">查看原文 ↗</a>
              </div>
            </div>
            <div class="detail-item">
              <div class="detail-label">抓取时间</div>
              <div class="detail-value time-info">${this.formatDateTime(item.crawlTime)}</div>
            </div>
            <div class="detail-item">
              <div class="detail-label">同步状态</div>
              <div class="detail-value">
                <span class="status-badge status-${item.syncStatus}">
                  ${this.getStatusText(item.syncStatus)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('detailModal').style.display = 'block';

    // 绑定图片点击事件（使用setTimeout确保DOM已渲染）
    setTimeout(() => {
      this.bindImageClickEvents(item);
    }, 100);
  }


  // 格式化时间显示
  formatDateTime(dateTimeStr) {
    if (!dateTimeStr) return '未知';

    try {
      const date = new Date(dateTimeStr);

      // 检查日期是否有效
      if (isNaN(date.getTime())) return '未知';

      // 格式化为本地时间字符串
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const hours = String(date.getHours()).padStart(2, '0');
      const minutes = String(date.getMinutes()).padStart(2, '0');
      const seconds = String(date.getSeconds()).padStart(2, '0');

      return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
    } catch (error) {
      console.error('格式化时间失败:', error);
      return dateTimeStr; // 返回原始字符串
    }
  }

  // 显示通知消息
  showNotification(message, type = 'info') {
    // 创建通知元素
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;

    // 添加样式
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      padding: 12px 24px;
      background: ${type === 'error' ? '#ff4444' : '#444'};
      color: white;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      z-index: 10000;
      font-size: 14px;
      animation: slideDown 0.3s ease;
    `;

    // 添加到页面
    document.body.appendChild(notification);

    // 3秒后自动移除
    setTimeout(() => {
      notification.style.animation = 'slideUp 0.3s ease';
      setTimeout(() => {
        if (notification.parentNode) {
          notification.parentNode.removeChild(notification);
        }
      }, 300);
    }, 3000);
  }

  closeModal() {
    document.getElementById('detailModal').style.display = 'none';
  }

  // 绑定图片点击事件
  bindImageClickEvents(item) {
    // 只对图片类型的笔记绑定事件
    if (item.noteType === 'image' && item.images && item.images.length > 0) {
      const images = document.querySelectorAll('.image-gallery .detail-image');

      images.forEach((img, index) => {
        // 移除旧的事件监听器
        img.replaceWith(img.cloneNode(true));
      });

      // 重新获取图片元素（因为上面的操作会创建新元素）
      const newImages = document.querySelectorAll('.image-gallery .detail-image');

      newImages.forEach((img, index) => {
        img.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openImagePreview(item.images, index);
        });

        // 添加加载错误处理
        img.addEventListener('error', () => {
          img.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAwIiBoZWlnaHQ9IjIwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZGRkIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxNCIgZmlsbD0iIzk5OSIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPkltYWdlIE5vdCBGb3VuZDwvdGV4dD48L3N2Zz4=';
        });
      });
    }

  }

  async deleteData(id) {
    if (!confirm('确定要删除这条数据吗？')) {
      return;
    }

    try {
      // 从数据中移除
      this.data = this.data.filter(item => item.id !== id);
      this.filteredData = this.filteredData.filter(item => item.id !== id);

      // 保存到存储
      await chrome.storage.local.set({ crawledData: this.data });

      // 从同步状态中移除
      await this.removeSyncStatus(id);

      this.filterAndRenderData();
      this.showSuccess('数据已删除');

    } catch (error) {
      console.error('删除数据失败:', error);
      this.showError('删除数据失败');
    }
  }

  // 同步数据到飞书
  async syncToFeishu() {
    try {
      if (this.data.length === 0) {
        this.showError('没有数据可以同步');
        return;
      }

      // 检查飞书配置
      const config = await this.getFeishuConfig();
      if (!config || !config.url) {
        this.showError('请先配置飞书多维表格链接');
        // 自动打开配置模态框
        setTimeout(() => this.openConfigModal(), 1000);
        return;
      }

      // 显示同步中提示
      const syncBtn = document.getElementById('syncBtn');
      const originalText = syncBtn.textContent;
      syncBtn.textContent = '同步中...';
      syncBtn.disabled = true;

      // 使用过滤后的数据（如果有的话）
      const dataToSync = this.filteredData.length > 0 ? this.filteredData : this.data;

      console.log('准备同步数据:', {
        count: dataToSync.length,
        config: config,
        sampleData: dataToSync[0]
      });

      // 发送消息给background script进行同步（包含配置）
      const response = await chrome.runtime.sendMessage({
        action: 'saveToFeishu',
        data: dataToSync,
        config: {
          feishuTableUrl: config.url,  // 转换为后台脚本期望的格式
          autoSync: true
        }
      });

      if (response && response.success) {
        // response.data 是结果数组
        const results = response.data || [];
        const successCount = results.filter(r => r.success).length;
        const failCount = results.filter(r => !r.success).length;

        if (failCount === 0) {
          this.showSuccess(`同步完成：成功 ${successCount} 条`);
        } else {
          this.showWarning(`同步完成：成功 ${successCount} 条，失败 ${failCount} 条`);

          // 如果有失败的记录，显示详细错误信息
          if (response.results && response.results.length > 0) {
            const failedRecords = response.results.filter(r => !r.success);
            if (failedRecords.length > 0) {
              console.group('失败的记录详情:');
              failedRecords.forEach(record => {
                console.error(`记录: ${record.recordTitle || record.id}`);
                console.error(`错误: ${record.error}`);
                if (record.errorDetails) {
                  console.error('详细信息:', record.errorDetails);
                }
                console.error('---');
              });
              console.groupEnd();

              // 在界面上显示第一个失败的错误详情
              const firstFailed = failedRecords[0];
              this.showDetailedError(
                `同步失败详情 (${failedRecords.length}条记录失败)`,
                `记录: ${firstFailed.recordTitle || firstFailed.id}\n错误: ${firstFailed.error}`,
                firstFailed.errorDetails
              );
            }
          }
        }
      } else {
        console.error('同步响应错误:', response);
        throw new Error(response?.error || '同步失败：后台服务响应异常');
      }
    } catch (error) {
      console.error('同步失败:', error);
      this.showError('同步失败: ' + error.message);
    } finally {
      // 恢复按钮状态
      const syncBtn = document.getElementById('syncBtn');
      syncBtn.textContent = '同步到飞书';
      syncBtn.disabled = false;
    }
  }

  async exportData() {
    try {
      if (this.data.length === 0) {
        this.showError('没有数据可以导出');
        return;
      }

      const exportData = {
        exportTime: new Date().toISOString(),
        totalCount: this.data.length,
        data: this.data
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

      this.showSuccess(`成功导出 ${this.data.length} 条数据`);

    } catch (error) {
      console.error('导出数据失败:', error);
      this.showError('导出数据失败');
    }
  }

  getStatusText(status) {
    const statusMap = {
      'synced': '已同步',
      'pending': '待同步',
      'failed': '同步失败'
    };
    return statusMap[status] || status;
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

  async removeSyncStatus(id) {
    return new Promise((resolve) => {
      chrome.storage.local.get(['syncStatus'], (result) => {
        const syncStatus = result.syncStatus || {};
        delete syncStatus[id];
        chrome.storage.local.set({ syncStatus: syncStatus }, resolve);
      });
    });
  }

  showSuccess(message) {
    this.showMessage(message, 'success');
  }

  showError(message) {
    this.showMessage(message, 'error');
  }

  showInfo(message) {
    this.showMessage(message, 'info');
  }

  showDetailedError(title, message, details = null) {
    // 创建更详细的错误提示
    const errorContainer = document.createElement('div');
    errorContainer.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      max-width: 500px;
      background: white;
      border: 1px solid #ff4d4f;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(255, 77, 79, 0.15);
      z-index: 1002;
      animation: slideIn 0.3s ease;
    `;

    // 标题
    const titleDiv = document.createElement('div');
    titleDiv.style.cssText = `
      padding: 12px 16px;
      background: #fff2f0;
      border-bottom: 1px solid #ffccc7;
      font-weight: 600;
      color: #ff4d4f;
      border-radius: 8px 8px 0 0;
    `;
    titleDiv.textContent = title;

    // 内容
    const contentDiv = document.createElement('div');
    contentDiv.style.cssText = `
      padding: 16px;
      color: #333;
      white-space: pre-wrap;
      font-size: 13px;
      line-height: 1.5;
    `;
    contentDiv.textContent = message;

    // 详情（如果有）
    if (details) {
      const detailsDiv = document.createElement('details');
      detailsDiv.style.cssText = `
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid #f0f0f0;
      `;

      const summary = document.createElement('summary');
      summary.style.cssText = `
        cursor: pointer;
        color: #666;
        font-weight: 500;
        margin-bottom: 8px;
      `;
      summary.textContent = '技术详情（点击展开）';

      const pre = document.createElement('pre');
      pre.style.cssText = `
        background: #f5f5f5;
        padding: 8px;
        border-radius: 4px;
        font-size: 12px;
        overflow-x: auto;
        white-space: pre-wrap;
      `;
      pre.textContent = JSON.stringify(details, null, 2);

      detailsDiv.appendChild(summary);
      detailsDiv.appendChild(pre);
      contentDiv.appendChild(detailsDiv);
    }

    // 关闭按钮
    const closeBtn = document.createElement('button');
    closeBtn.style.cssText = `
      position: absolute;
      top: 8px;
      right: 8px;
      background: none;
      border: none;
      font-size: 18px;
      color: #999;
      cursor: pointer;
      padding: 4px;
      line-height: 1;
    `;
    closeBtn.innerHTML = '×';
    closeBtn.onclick = () => errorContainer.remove();

    errorContainer.appendChild(titleDiv);
    errorContainer.appendChild(contentDiv);
    errorContainer.appendChild(closeBtn);

    document.body.appendChild(errorContainer);

    // 10秒后自动关闭
    setTimeout(() => {
      if (errorContainer.parentNode) {
        errorContainer.style.opacity = '0';
        setTimeout(() => errorContainer.remove(), 300);
      }
    }, 10000);
  }

  showMessage(message, type) {
    const messageDiv = document.createElement('div');
    messageDiv.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      padding: 12px 20px;
      border-radius: 6px;
      color: white;
      font-size: 14px;
      z-index: 1001;
      transition: opacity 0.3s;
    `;

    if (type === 'success') {
      messageDiv.style.backgroundColor = '#52c41a';
    } else if (type === 'info') {
      messageDiv.style.backgroundColor = '#1890ff';
    } else {
      messageDiv.style.backgroundColor = '#ff4d4f';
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

  // 设置图片预览事件
  setupImagePreviewEvents() {
    // 关闭图片预览
    document.getElementById('imagePreviewClose').addEventListener('click', () => {
      this.closeImagePreview();
    });

    // 点击模态框外部关闭
    document.getElementById('imagePreviewModal').addEventListener('click', (e) => {
      if (e.target.id === 'imagePreviewModal') {
        this.closeImagePreview();
      }
    });

    // 上一张图片
    document.getElementById('prevImage').addEventListener('click', () => {
      this.showPrevImage();
    });

    // 下一张图片
    document.getElementById('nextImage').addEventListener('click', () => {
      this.showNextImage();
    });

    // 键盘事件
    document.addEventListener('keydown', (e) => {
      if (document.getElementById('imagePreviewModal').style.display === 'block') {
        if (e.key === 'ArrowLeft') {
          this.showPrevImage();
        } else if (e.key === 'ArrowRight') {
          this.showNextImage();
        } else if (e.key === 'Escape') {
          this.closeImagePreview();
        }
      }
    });
  }

  // 打开图片预览
  openImagePreview(images, index = 0) {
    this.currentImages = images;
    this.currentImageIndex = index;

    const modal = document.getElementById('imagePreviewModal');
    const previewImage = document.getElementById('previewImage');
    const currentIndexEl = document.getElementById('currentImageIndex');
    const totalImagesEl = document.getElementById('totalImages');

    // 更新图片
    previewImage.src = images[index];

    // 更新计数
    currentIndexEl.textContent = index + 1;
    totalImagesEl.textContent = images.length;

    // 更新按钮状态
    this.updateImageNavButtons();

    // 显示模态框
    modal.style.display = 'block';

    // 阻止背景滚动
    document.body.style.overflow = 'hidden';
  }

  // 关闭图片预览
  closeImagePreview() {
    const modal = document.getElementById('imagePreviewModal');
    modal.style.display = 'none';

    // 恢复背景滚动
    document.body.style.overflow = 'auto';

    // 清空当前图片
    this.currentImages = [];
    this.currentImageIndex = 0;
  }

  // 显示上一张图片
  showPrevImage() {
    if (this.currentImageIndex > 0) {
      this.currentImageIndex--;
      this.updatePreviewImage();
    }
  }

  // 显示下一张图片
  showNextImage() {
    if (this.currentImageIndex < this.currentImages.length - 1) {
      this.currentImageIndex++;
      this.updatePreviewImage();
    }
  }

  // 更新预览图片
  updatePreviewImage() {
    const previewImage = document.getElementById('previewImage');
    const currentIndexEl = document.getElementById('currentImageIndex');

    previewImage.src = this.currentImages[this.currentImageIndex];
    currentIndexEl.textContent = this.currentImageIndex + 1;

    this.updateImageNavButtons();
  }

  // 更新图片导航按钮状态
  updateImageNavButtons() {
    const prevBtn = document.getElementById('prevImage');
    const nextBtn = document.getElementById('nextImage');

    prevBtn.disabled = this.currentImageIndex === 0;
    nextBtn.disabled = this.currentImageIndex === this.currentImages.length - 1;
  }

  // 打开配置模态框
  openConfigModal() {
    const modal = document.getElementById('configModal');
    modal.style.display = 'block';

    // 加载已保存的配置
    this.loadConfig();

    // 初始化字段映射界面
    this.initFieldMapping();

    // 禁用背景滚动
    document.body.style.overflow = 'hidden';
  }

  // 关闭配置模态框
  closeConfigModal() {
    const modal = document.getElementById('configModal');
    modal.style.display = 'none';

    // 恢复背景滚动
    document.body.style.overflow = 'auto';
  }

  // 加载配置
  loadConfig() {
    chrome.storage.local.get(['feishuConfig'], (result) => {
      if (result.feishuConfig) {
        document.getElementById('feishuUrl').value = result.feishuConfig.url || '';
        document.getElementById('feishuWebhook').value = result.feishuConfig.webhook || '';
        document.getElementById('feishuApiToken').value = result.feishuConfig.apiToken || '';
      }
    });
  }

  // 保存配置
  saveConfig() {
    const url = document.getElementById('feishuUrl').value.trim();
    const webhook = document.getElementById('feishuWebhook').value.trim();
    const apiToken = document.getElementById('feishuApiToken').value.trim();

    if (!url) {
      this.showError('请输入飞书多维表格链接');
      return;
    }

    // 验证URL格式
    if (!url.includes('feishu.cn') && !url.includes('larksuite.com')) {
      this.showError('请输入有效的飞书链接');
      return;
    }

    const config = {
      url: url,
      webhook: webhook,
      apiToken: apiToken,
      updateTime: new Date().toISOString()
    };

    // 保存配置和字段映射
    Promise.all([
      new Promise(resolve => {
        chrome.storage.local.set({ feishuConfig: config }, resolve);
      }),
      this.saveFieldMapping()
    ]).then(() => {
      if (chrome.runtime.lastError) {
        this.showError('保存配置失败');
      } else {
        this.showSuccess('配置保存成功');
        this.closeConfigModal();
      }
    });
  }

  // 获取飞书配置
  async getFeishuConfig() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['feishuConfig'], (result) => {
        const config = result.feishuConfig || null;
        if (config && config.apiToken) {
          // 如果有 API Token，保存到后台脚本可以访问的地方
          chrome.runtime.sendMessage({
            action: 'saveFeishuAccessToken',
            token: config.apiToken
          });
        }
        resolve(config);
      });
    });
  }
}

// 初始化数据查看器
let dataViewer;
document.addEventListener('DOMContentLoaded', () => {
  dataViewer = new DataViewer();
  // 挂载到全局对象供分页按钮使用
  window.dataViewer = dataViewer;
});

// ==================== 字段映射相关方法 ====================

// 切换配置选项卡
DataViewer.prototype.switchConfigTab = function(tabName) {
  // 更新选项卡状态
  document.querySelectorAll('.config-tab').forEach(tab => {
    tab.classList.remove('active');
  });
  document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');

  // 更新面板显示
  document.querySelectorAll('.config-panel').forEach(panel => {
    panel.classList.remove('active');
  });
  document.getElementById(`${tabName}-panel`).classList.add('active');
};

// 初始化字段映射界面
DataViewer.prototype.initFieldMapping = function() {
  // 插件默认字段
  this.pluginFields = [
    { name: 'title', label: '标题', type: 'text', required: true },
    { name: 'content', label: '内容', type: 'text', required: true },
    { name: 'author', label: '作者', type: 'text', required: true },
    { name: 'likes', label: '点赞数', type: 'number', required: false },
    { name: 'comments', label: '评论数', type: 'number', required: false },
    { name: 'images', label: '图片链接', type: 'text', required: false },
    { name: 'url', label: '来源链接', type: 'text', required: false },
    { name: 'publishTime', label: '发布时间', type: 'text', required: false },
    { name: 'tags', label: '标签', type: 'text', required: false },
    { name: 'crawlTime', label: '抓取时间', type: 'text', required: false }
  ];

  // 显示插件字段
  this.renderSourceFields();

  // 加载已保存的字段映射
  this.loadFieldMapping();
};

// 渲染源字段（插件字段）
DataViewer.prototype.renderSourceFields = function() {
  const container = document.getElementById('sourceFields');
  container.innerHTML = '';

  this.pluginFields.forEach(field => {
    const fieldEl = document.createElement('div');
    fieldEl.className = 'field-item';
    fieldEl.draggable = true;
    fieldEl.dataset.fieldName = field.name;
    fieldEl.innerHTML = `
      <span class="field-name">${field.label}</span>
      <span class="field-type">${field.type}</span>
    `;

    // 添加拖拽事件
    fieldEl.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', field.name);
      fieldEl.classList.add('dragging');
    });

    fieldEl.addEventListener('dragend', () => {
      fieldEl.classList.remove('dragging');
    });

    container.appendChild(fieldEl);
  });
};

// 自动检测飞书表格字段
DataViewer.prototype.autoDetectFeishuFields = async function() {
  // 在事件监听器中，this 应该指向 DataViewer 实例
  if (!(this instanceof DataViewer)) {
    console.error('autoDetectFeishuFields called on non-DataViewer instance');
    return;
  }

  const config = await this.getFeishuConfig();
  if (!config || !config.url) {
    this.showError('请先配置飞书表格链接');
    return;
  }

  this.showInfo('正在检测飞书表格字段...');

  try {
    // 发送检测请求到后台脚本
    const response = await chrome.runtime.sendMessage({
      action: 'analyzeTableStructure',
      tableUrl: config.url
    });

    if (response && response.success) {
      // 根据分析结果显示字段
      let fields = [];
      if (response.analysis && response.analysis.recommendedFields) {
        fields = response.analysis.recommendedFields;
      } else if (response.analysis && response.analysis.detectedIds) {
        // 如果没有推荐字段，使用默认字段
        fields = this.getDefaultFeishuFields();
      }

      this.renderTargetFields(fields);
      this.showSuccess(`检测到 ${fields.length} 个字段`);
    } else {
      throw new Error(response?.message || '检测失败');
    }
  } catch (error) {
    console.error('自动检测字段失败:', error);
    this.showError('自动检测失败，将使用默认字段');
    // 使用默认字段
    this.renderTargetFields(this.getDefaultFeishuFields());
  }
};

// 获取默认的飞书字段
DataViewer.prototype.getDefaultFeishuFields = function() {
  return [
    { name: '标题', type: 'text' },
    { name: '内容', type: 'text' },
    { name: '作者', type: 'text' },
    { name: '点赞数', type: 'number' },
    { name: '评论数', type: 'number' },
    { name: '图片链接', type: 'text' },
    { name: '来源链接', type: 'text' },
    { name: '发布时间', type: 'text' },
    { name: '标签', type: 'text' },
    { name: '抓取时间', type: 'text' }
  ];
};

// 渲染目标字段（飞书字段）
DataViewer.prototype.renderTargetFields = function(fields) {
  const container = document.getElementById('targetFields');
  container.innerHTML = '';

  fields.forEach(field => {
    const fieldEl = document.createElement('div');
    fieldEl.className = 'field-item';
    fieldEl.dataset.fieldName = field.name;
    fieldEl.innerHTML = `
      <span class="field-name">${field.name}</span>
      <span class="field-type">${field.type || 'text'}</span>
    `;

    // 添加放置事件
    fieldEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      fieldEl.classList.add('drag-over');
    });

    fieldEl.addEventListener('dragleave', () => {
      fieldEl.classList.remove('drag-over');
    });

    fieldEl.addEventListener('drop', (e) => {
      e.preventDefault();
      fieldEl.classList.remove('drag-over');

      const sourceFieldName = e.dataTransfer.getData('text/plain');
      this.createMapping(sourceFieldName, field.name);
    });

    container.appendChild(fieldEl);
  });
};

// 创建字段映射
DataViewer.prototype.createMapping = function(sourceField, targetField) {
  // 获取或创建映射配置
  let mapping = this.fieldMapping || {};

  // 检查是否已存在映射
  const existingMapping = Object.keys(mapping).find(key => mapping[key] === targetField);
  if (existingMapping) {
    delete mapping[existingMapping];
  }

  // 创建新映射
  mapping[sourceField] = targetField;
  this.fieldMapping = mapping;

  // 更新显示
  this.updateMappingDisplay();
  this.showSuccess(`已映射: ${this.getFieldLabel(sourceField)} → ${targetField}`);
};

// 获取字段标签
DataViewer.prototype.getFieldLabel = function(fieldName) {
  const field = this.pluginFields.find(f => f.name === fieldName);
  return field ? field.label : fieldName;
};

// 更新映射显示
DataViewer.prototype.updateMappingDisplay = function() {
  const container = document.getElementById('mappingResult');
  if (!this.fieldMapping || Object.keys(this.fieldMapping).length === 0) {
    container.innerHTML = '<div style="color: #666; text-align: center;">暂无字段映射</div>';
    return;
  }

  let html = '<h5 style="margin: 0 0 10px 0; color: #333;">当前映射关系:</h5>';
  Object.entries(this.fieldMapping).forEach(([source, target]) => {
    html += `
      <div class="mapping-item">
        <span>${this.getFieldLabel(source)}</span>
        <span class="mapping-arrow">→</span>
        <span>${target}</span>
      </div>
    `;
  });
  container.innerHTML = html;
};

// 使用默认字段映射
DataViewer.prototype.useDefaultFieldMapping = function() {
  // 先确保目标字段已渲染
  if (document.querySelectorAll('#targetFields .field-item').length === 0) {
    this.renderTargetFields(this.getDefaultFeishuFields());
  }

  // 创建默认映射（同名映射）
  this.fieldMapping = {};
  this.pluginFields.forEach(field => {
    const targetField = document.querySelector(`#targetFields .field-item[data-field-name="${field.label}"]`);
    if (targetField) {
      this.fieldMapping[field.name] = field.label;
    }
  });

  this.updateMappingDisplay();
  this.showSuccess('已应用默认字段映射');
};

// 清空字段映射
DataViewer.prototype.clearFieldMapping = function() {
  this.fieldMapping = {};
  this.updateMappingDisplay();
  this.showInfo('已清空字段映射');
};

// 加载字段映射
DataViewer.prototype.loadFieldMapping = function() {
  chrome.storage.local.get(['fieldMapping'], (result) => {
    if (result.fieldMapping) {
      this.fieldMapping = result.fieldMapping;
      this.updateMappingDisplay();
    }
  });
};

// 保存字段映射（在saveConfig方法中调用）
DataViewer.prototype.saveFieldMapping = function() {
  return new Promise((resolve) => {
    chrome.storage.local.set({ fieldMapping: this.fieldMapping || {} }, () => {
      resolve();
    });
  });
};