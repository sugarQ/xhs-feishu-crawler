# 飞书API更新说明

## 概述
本次更新将原来的`FeishuFormAPI`类升级为支持飞书多维表格（Bitable）、普通表格（Sheet）和表单（Form）的统一API接口。

## 主要改进

### 1. 链接类型识别
- **多维表格链接**：支持维基格式的链接（`/wiki/xxx?table=xxx`）和直接链接（`/bitable/xxx`）
- **普通表格链接**：支持`/sheets/xxx`格式的链接
- **表单链接**：支持`/form/xxx`格式的链接
- **自动识别**：根据URL模式自动识别链接类型

### 2. 新增核心方法

#### `identifyLinkType(url)`
- 识别飞书链接类型（bitable/sheet/form/wiki/unknown）
- 支持多种链接格式

#### `extractFeishuId(url)`
- 从链接中提取关键ID
- 支持不同类型链接的ID提取逻辑

#### `submitToBitable(tableUrl, record)`
- 专门处理多维表格数据提交
- 支持API方式和模拟方式

#### `submitToSheet(tableUrl, record)`
- 专门处理普通表格数据提交
- 支持API方式和模拟方式

#### `submitToForm(tableUrl, record)`
- 专门处理表单数据提交

### 3. API集成
- 使用飞书开放平台API
- 支持Tenant Access Token认证
- 错误处理和回退机制

### 4. 配置管理
- 支持访问令牌的保存和获取
- 扩展了配置项以支持API令牌
- 新增消息处理器支持令牌管理

## 使用方法

### 1. 链接识别示例
```javascript
const linkType = feishuAPI.identifyLinkType('https://xxx.feishu.cn/wiki/xxx?table=xxx');
// 返回: 'wiki'

const ids = feishuAPI.extractFeishuId('https://xxx.feishu.cn/wiki/xxx?table=xxx');
// 返回: { wikiId: 'xxx', tableId: 'xxx' }
```

### 2. 数据提交示例
```javascript
// 自动识别链接类型并提交
const result = await feishuAPI.submitFormData(tableUrl, records);

// 或者指定类型提交
const result = await feishuAPI.submitToBitable(tableUrl, record);
```

### 3. 配置访问令牌
```javascript
// 保存访问令牌
await feishuAPI.saveAccessToken('your_access_token');

// 获取访问令牌
const token = await feishuAPI.getAccessToken();
```

## 支持的飞书链接格式

### 1. 多维表格（维基格式）
```
https://xxx.feishu.cn/wiki/{wikiId}?table={tableId}&view={viewId}
```

### 2. 多维表格（直接链接）
```
https://xxx.feishu.cn/bitable/{appToken}
```

### 3. 普通表格
```
https://xxx.feishu.cn/sheets/{spreadsheetToken}
```

### 4. 表单
```
https://xxx.feishu.cn/form/{formId}
```

## API权限要求

### 多维表格权限
- `bitable:app:readonly`
- `bitable:app:write`

### 普通表格权限
- `sheets:readonly`
- `sheets:write`

## 字段映射

### 多维表格推荐字段
- 标题（文本）
- 内容（多行文本）
- 作者（文本）
- 点赞数（数字）
- 评论数（数字）
- 图片链接（文本）
- 来源链接（URL）
- 发布时间（日期）
- 标签（多选）
- 抓取时间（日期）

### 普通表格推荐字段
- 标题
- 内容
- 作者
- 点赞数
- 评论数
- 图片链接
- 来源链接
- 发布时间
- 标签
- 抓取时间

## 错误处理

### 1. API提交失败
- 自动回退到模拟提交
- 提供详细的错误信息
- 支持重试机制

### 2. 权限不足
- 清晰的错误提示
- 指导用户配置权限
- 支持模拟模式测试

### 3. 链接格式错误
- 自动识别链接类型
- 提供格式验证
- 详细的错误说明

## 测试

所有功能都经过了单元测试，包括：
- 链接类型识别测试
- ID提取测试
- 数据提交测试
- 错误处理测试

## 向后兼容性

- 保持原有API接口不变
- 新增功能作为扩展
- 支持旧版本的配置格式

## 注意事项

1. **API限制**：飞书API有调用频率限制，建议适当增加延迟
2. **权限配置**：确保应用有足够的权限访问目标表格
3. **字段名称**：确保表格字段名称与插件中的字段名称一致
4. **测试验证**：建议先使用测试链接验证配置是否正确

## 未来改进

1. 支持更多飞书产品类型
2. 优化API调用性能
3. 增加批量操作支持
4. 提供更详细的错误诊断