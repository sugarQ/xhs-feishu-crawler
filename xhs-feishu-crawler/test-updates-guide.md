# 详细抓取功能更新测试指南

## 已完成的修改

### 1. 数据提取方法更新
- ✅ 更新了 `extractDetailFromModal` 方法，增加了标题、作者、点赞数提取
- ✅ 添加了 `extractModalTitle` 方法（使用 #detail-title 选择器）
- ✅ 添加了 `extractModalAuthor` 方法（使用 .author-wrapper 和 .author-name）
- ✅ 添加了 `extractModalLikes` 方法（使用 .engage-bar-container）
- ✅ 更新了 `extractModalImages` 方法（优先查找 .swiper-slide .note-slider-img）
- ✅ 更新了评论和收藏数提取方法（使用 .engage-bar-container）

### 2. 详细模式逻辑修复
- ✅ 修改了 `extractNoteFromElement` 在详细模式下的行为
- ✅ 详细模式下现在会返回基本数据，让 newDataCount 正确计数
- ✅ 待处理列表现在包含 basicData 信息
- ✅ 更新了 `processSingleNote` 方法以接收 basicData 参数

## 测试步骤

### 1. 刷新扩展
1. 打开 Chrome 扩展管理页面
2. 点击 XHS-Crawler 扩展的刷新按钮
3. 刷新小红书页面

### 2. 测试详细抓取
1. 进入小红书用户页面（有多个笔记的页面）
2. 打开开发者工具（F12）
3. 在控制台输入以下代码测试：

```javascript
// 检查爬虫是否加载
if (window.XHSDataCrawler) {
  console.log('爬虫已加载');

  // 设置详细模式
  window.XHSDataCrawler.crawlMode = 'detail';

  // 查找笔记
  const notes = document.querySelectorAll('.note-item');
  console.log(`找到 ${notes.length} 个笔记`);

  // 测试提取第一个笔记
  if (notes.length > 0) {
    const result = window.XHSDataCrawler.extractNoteFromElement(notes[0]);
    console.log('提取结果:', result);
    console.log('待处理列表:', window.XHSDataCrawler.notesToProcess);
  }
}
```

### 3. 预期结果
- 控制台应该显示 "🎯 [详细模式] 发现笔记，添加到待处理列表"
- result 不应该是 null
- notesToProcess 数组应该包含一个元素，且有 basicData 属性

### 4. 开始实际抓取
1. 点击扩展图标
2. 选择"详细抓取"模式
3. 点击"开始抓取"
4. 观察是否：
   - 悬浮窗显示发现的笔记数量
   - 开始按顺序点击笔记
   - 每个笔记处理后数据增加
   - 当前页面处理完后自动翻页

## 调试信息

如果遇到问题，请查看控制台的以下日志：
- `🎯 [详细模式] 发现笔记，添加到待处理列表`
- `📄 [页面处理] 开始处理当前页面的 X 个笔记`
- `📝 [1/X] 笔记标题...`
- `✅ 找到弹窗: noteContainer`
- `✅ [详情提取] 获取到完整数据`
- `✅ [1] 笔记标题...`

## 常见问题

1. **如果点击后没有弹窗**
   - 检查 noteContainer ID 是否正确
   - 检查 clickNoteElement 方法是否工作

2. **如果有弹窗但没有数据**
   - 检查 extractDetailFromModal 的各个提取方法
   - 查看弹窗的 HTML 结构是否匹配

3. **如果数据不完整**
   - 检查各个提取方法的选择器
   - 调试 extractModalContent、extractModalImages 等方法

4. **如果没有自动翻页**
   - 检查 notesToProcess 是否正确清空
   - 检查 autoScroll 方法是否被正确调用