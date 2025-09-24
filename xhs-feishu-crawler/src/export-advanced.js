let exportData = [];

// 页面加载时获取数据
window.addEventListener('DOMContentLoaded', async () => {
    try {
        // 从 chrome.storage 获取数据
        const result = await chrome.storage.local.get('exportData');
        exportData = result.exportData || [];

        if (exportData.length > 0) {
            document.getElementById('infoText').textContent =
                `准备导出 ${exportData.length} 条数据`;
        } else {
            document.getElementById('infoText').textContent = '没有找到要导出的数据';
            document.getElementById('exportBtn').disabled = true;
        }
    } catch (error) {
        console.error('获取数据失败:', error);
        document.getElementById('infoText').textContent = '获取数据失败，请重试';
    }

    // 绑定导出按钮事件
    document.getElementById('exportBtn').addEventListener('click', handleExport);
});

// 导出数据函数
async function handleExport() {
    if (!exportData || exportData.length === 0) {
        showStatus('没有数据可以导出', 'error');
        return;
    }

    const format = document.querySelector('input[name="format"]:checked').value;
    const exportBtn = document.getElementById('exportBtn');

    exportBtn.disabled = true;
    exportBtn.innerHTML = '<span class="loading"></span> 正在导出...';

    try {
        switch (format) {
            case 'excel':
                await exportToExcel(exportData);
                showStatus('Excel 文件已开始下载', 'success');
                break;
            case 'csv':
                await exportToCSV(exportData);
                showStatus('CSV 文件已下载', 'success');
                break;
            case 'json':
                await exportToJSON(exportData);
                showStatus('JSON 文件已下载', 'success');
                break;
        }

        // 2秒后关闭窗口
        setTimeout(() => {
            window.close();
        }, 2000);

    } catch (error) {
        console.error('导出失败:', error);
        showStatus('导出失败: ' + error.message, 'error');
        exportBtn.disabled = false;
        exportBtn.textContent = '开始导出';
    }
}

// 导出为 CSV
async function exportToCSV(data) {
    const headers = [
        '标题', '内容', '作者', '点赞数', '收藏数', '评论数',
        '图片链接', '视频链接', '来源链接', '发布时间', '标签', '位置', '抓取时间'
    ];

    const csvContent = [
        headers.join(','),
        ...data.map(item => [
            `"${(item.title || '').replace(/"/g, '""')}"`,
            `"${(item.content || '').replace(/"/g, '""')}"`,
            `"${item.author || ''}"`,
            item.likes || 0,
            item.favorites || 0,
            item.comments || 0,
            `"${item.images ? item.images.join('\\n') : ''}"`,
            `"${item.video || ''}"`,
            `"${item.url || ''}"`,
            `"${item.publishTime || ''}"`,
            `"${item.tags ? item.tags.join(', ') : ''}"`,
            `"${item.location || ''}"`,
            `"${item.timestamp || new Date().toISOString()}"`
        ].join(','))
    ].join('\n');

    const content = '\ufeff' + csvContent; // 添加 BOM 以支持中文
    downloadFile(content, 'text/csv;charset=utf-8;',
        `小红书数据_${new Date().toISOString().split('T')[0]}.csv`);
}

// 导出为 JSON
async function exportToJSON(data) {
    const exportObj = {
        exportTime: new Date().toISOString(),
        count: data.length,
        data: data
    };

    const content = JSON.stringify(exportObj, null, 2);
    downloadFile(content, 'application/json;charset=utf-8;',
        `小红书数据_${new Date().toISOString().split('T')[0]}.json`);
}

// 导出为 Excel（使用 HTML 表格格式，可以保存为 .xlsx）
async function exportToExcel(data) {
    // 创建 HTML 表格
    const headers = [
        '标题', '内容', '作者', '点赞数', '收藏数', '评论数',
        '图片链接', '视频链接', '来源链接', '发布时间', '标签', '位置', '抓取时间'
    ];

    let html = `
        <table border="1">
            <thead>
                <tr>
                    ${headers.map(h => `<th>${h}</th>`).join('')}
                </tr>
            </thead>
            <tbody>
                ${data.map(item => `
                    <tr>
                        <td>${escapeHtml(item.title || '')}</td>
                        <td>${escapeHtml(item.content || '')}</td>
                        <td>${escapeHtml(item.author || '')}</td>
                        <td>${item.likes || 0}</td>
                        <td>${item.favorites || 0}</td>
                        <td>${item.comments || 0}</td>
                        <td>${escapeHtml(item.images ? item.images.join('\\n') : '')}</td>
                        <td>${escapeHtml(item.video || '')}</td>
                        <td>${escapeHtml(item.url || '')}</td>
                        <td>${escapeHtml(item.publishTime || '')}</td>
                        <td>${escapeHtml(item.tags ? item.tags.join(', ') : '')}</td>
                        <td>${escapeHtml(item.location || '')}</td>
                        <td>${escapeHtml(item.timestamp || new Date().toISOString())}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;

    // 创建一个 Blob
    const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);

    // 创建下载链接
    const a = document.createElement('a');
    a.href = url;
    a.download = `小红书数据_${new Date().toISOString().split('T')[0]}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// HTML 转义函数
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// 下载文件
function downloadFile(content, type, filename) {
    const blob = new Blob([content], { type: type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

// 显示状态
function showStatus(message, type) {
    const status = document.getElementById('status');
    status.textContent = message;
    status.className = `status ${type}`;
    status.style.display = 'block';
}