# 动画分镜平台 — 新电脑迁移与 Claude Code 部署手册

## 项目简介

这是一个本地运行的 AI 辅助动画分镜制作工具：
- 输入剧本后，由 LLM 自动拆分分镜并生成提示词
- 调用图像模型生成分镜图
- 项目数据、图片、参考素材保存在本地目录

当前项目结构：
- **前端**：Vue 3 + TypeScript + Vite，默认端口 `5173`
- **后端**：Node.js + Fastify + TypeScript，默认端口 `3001`
- **数据目录**：`projects/`
- **素材目录**：`assets/`

---

## 一、迁移到新电脑时必须带走的内容

请直接拷贝整个项目目录，而不是只拷源码。

至少要包含：

```text
0430/
├── backend/          # 后端服务
├── frontend/         # 前端页面
├── projects/         # 项目数据、生成图片、JSON
├── assets/           # 导入素材与资源
├── start.bat         # Windows 一键启动脚本
└── CLAUDE.md         # 本部署手册
```

### 为什么必须整目录拷贝

- `projects/` 里保存的是你的项目数据和已生成的图片，漏掉就相当于历史项目丢失
- `assets/` 里保存导入的素材资源，漏掉后部分引用会失效
- `backend/.env` 里保存运行配置和 API Key，不带走会导致 AI 能力不可用

---

## 二、新电脑需要预先安装的系统依赖

### 1. Node.js

必须安装：
- **Node.js 18 或以上**
- 推荐安装 **LTS 版本**

安装完成后，在终端执行：

```bash
node --version
npm --version
```

如果能正确输出版本号，说明 Node.js 环境可用。

### 2. 操作系统

本项目当前提供的是 **Windows 本地运行方案**，推荐：
- Windows 10 / Windows 11

原因：
- 项目自带 `start.bat`
- 当前路径配置和使用习惯以 Windows 为主

### 3. 不需要额外手动安装的内容

下面这些**不需要单独去官网安装**，因为会在 `npm install` 时自动装到项目里：
- Fastify
- TypeScript
- tsx
- Vite
- Vue 3
- Pinia
- Axios
- Fabric
- Tailwind CSS
- `@fastify/cors`
- `@fastify/multipart`
- `@fastify/static`
- `dotenv`
- `openai`
- `pino-pretty`

也就是说，**系统层面只需要先装 Node.js**。

---

## 三、项目运行依赖清单

### 后端依赖

来自 `backend/package.json`：

```text
生产依赖：
- fastify
- @fastify/cors
- @fastify/multipart
- @fastify/static
- dotenv
- nanoid
- openai
- pino-pretty

开发依赖：
- typescript
- tsx
- @types/node
```

### 前端依赖

来自 `frontend/package.json`：

```text
生产依赖：
- vue
- vue-router
- pinia
- axios
- fabric

开发依赖：
- vite
- @vitejs/plugin-vue
- typescript
- vue-tsc
- @types/node
- postcss
- autoprefixer
- tailwindcss
```

### 安装原则

不要直接复制旧电脑的 `node_modules/`，到新电脑后重新安装：

```bash
cd backend && npm install
cd ../frontend && npm install
```

这样更稳定，也能避免跨机器导致的依赖损坏问题。

---

## 四、新电脑目录建议

建议把项目放在一个简单、固定的英文路径下，例如：

```text
D:/storyboard/0430
```

或：

```text
F:/claude/0430
```

### 路径建议

- 路径尽量不要太深
- 尽量避免中文目录名
- `.env` 中路径统一使用正斜杠 `/`

例如：

```env
PROJECTS_DIR=D:/storyboard/0430/projects
ASSETS_DIR=D:/storyboard/0430/assets
```

---

## 五、新电脑首次部署步骤

### 第 1 步：拷贝项目目录

把整个 `0430/` 文件夹复制到新电脑目标位置，例如：

```text
D:/storyboard/0430
```

### 第 2 步：安装后端依赖

在项目根目录打开终端，执行：

```bash
cd backend && npm install
```

### 第 3 步：安装前端依赖

继续执行：

```bash
cd ../frontend && npm install
```

### 第 4 步：检查 `backend/.env`

确认 `backend/.env` 存在。

至少应包含这些关键项：

```env
PORT=3001
PROJECTS_DIR=D:/storyboard/0430/projects
ASSETS_DIR=D:/storyboard/0430/assets

LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=你的_LLM_API_KEY
LLM_MODEL=deepseek-chat

IMAGE_MODEL=plato_ai
PLATO_BASE_URL=https://api.platodata.ai/openai/v1
PLATO_AI_API_KEY=你的_PLATO_API_KEY
PLATO_AI_MODEL=nano-banana-pro
```

### 第 5 步：重点检查两个本地路径

必须确认这两个目录在新电脑真实存在：

- `PROJECTS_DIR`
- `ASSETS_DIR`

如果路径不对：
- 后端虽然能启动
- 但项目数据、图片、素材读写都会出问题

### 第 6 步：启动项目

#### 方式 A：双击启动脚本

直接双击项目根目录：

```text
start.bat
```

它会：
- 启动后端开发服务
- 启动前端开发服务

#### 方式 B：手动启动

开两个终端窗口。

终端 1：

```bash
cd backend
npm run dev
```

终端 2：

```bash
cd frontend
npm run dev
```

### 第 7 步：访问验证

浏览器打开：

- 前端：http://localhost:5173
- 后端：http://localhost:3001

验证标准：
- 前端页面能正常打开
- 后端服务可访问
- 已有项目能读出来
- 能正常生成/查看图片与素材

---

## 六、`.env` 配置说明

### 最少必配项

```env
PORT=3001
PROJECTS_DIR=D:/storyboard/0430/projects
ASSETS_DIR=D:/storyboard/0430/assets
LLM_API_KEY=...
PLATO_AI_API_KEY=...
```

### 常用完整模板

```env
PORT=3001
PROJECTS_DIR=D:/storyboard/0430/projects
ASSETS_DIR=D:/storyboard/0430/assets

# LLM（剧本解析）
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=你的_LLM_API_KEY
LLM_MODEL=deepseek-chat

# 图像生成
IMAGE_MODEL=plato_ai
PLATO_BASE_URL=https://api.platodata.ai/openai/v1
PLATO_AI_API_KEY=你的_PLATO_API_KEY
PLATO_AI_MODEL=nano-banana-pro

# 视频能力（不用可留空）
VIDEO_ENABLED=false
VIDEO_PLACEHOLDER=false
VIDEO_RESOLVE_TIMEOUT_MS=300000
```

### 注意事项

- `PROJECTS_DIR` 和 `ASSETS_DIR` 要改成新电脑上的真实绝对路径
- 不要保留旧电脑里的盘符路径，除非新电脑也完全一致
- API Key 属于敏感信息，不要发给无关人员

---

## 七、推荐给 Claude Code 的部署方式

如果你到新电脑后，想直接让 Claude Code 帮你部署，请这样做：

### 使用前准备

1. 先把整个项目目录复制到新电脑
2. 用 Claude Code 打开项目根目录 `0430/`
3. 确保新电脑已经安装好 Node.js

### 直接发给 Claude Code 的指令

你可以把下面这段话原样发给 Claude Code：

```text
请帮我部署这个项目到当前电脑，按下面顺序执行：
1. 检查 Node.js 和 npm 是否已安装并输出版本
2. 安装 backend 依赖
3. 安装 frontend 依赖
4. 检查 backend/.env 是否存在
5. 如果 backend/.env 中的 PROJECTS_DIR 和 ASSETS_DIR 不是当前电脑路径，请改成当前项目目录下的 projects 和 assets 绝对路径
6. 检查需要的 API Key 是否已配置
7. 启动 backend 和 frontend
8. 验证 http://localhost:3001 和 http://localhost:5173 是否可访问
9. 如果失败，直接排查并修复启动问题
10. 最后告诉我还缺什么
```

### 更稳的补充说法

如果你希望 Claude Code 更明确地按本项目执行，可以再补一句：

```text
这是一个 Windows 本地项目，后端在 backend，前端在 frontend，数据目录是 projects，素材目录是 assets，默认端口分别是 3001 和 5173。
```

---

## 八、常见问题排查

### 1. `node` 或 `npm` 命令不存在

说明 Node.js 没装好，或者没有加入系统 PATH。

处理方法：
- 重新安装 Node.js LTS
- 安装后重新打开终端再试

### 2. 后端启动成功，但读不到项目数据

优先检查：
- `backend/.env` 的 `PROJECTS_DIR` 是否写对
- 目标目录是否真实存在

### 3. 素材列表为空或导入异常

优先检查：
- `backend/.env` 的 `ASSETS_DIR` 是否写对
- `assets/` 是否已经从旧电脑完整复制过来

### 4. 前端白屏或请求失败

检查顺序：
1. 后端是否已启动
2. `http://localhost:3001` 是否可访问
3. 前端是否运行在 `5173`
4. 终端里是否有 TypeScript 或依赖报错

### 5. AI 解析或生图失败

检查：
- `LLM_API_KEY` 是否有效
- `PLATO_AI_API_KEY` 是否有效
- 账号额度是否充足
- `LLM_BASE_URL`、`PLATO_BASE_URL` 是否配置正确

### 6. 端口被占用

如果 3001 或 5173 被占用，在 Windows 终端执行：

```bash
netstat -ano | findstr :3001
netstat -ano | findstr :5173
taskkill /PID <PID> /F
```

---

## 九、迁移时的最小成功标准

只要满足下面 6 条，就说明新电脑迁移基本完成：

1. Node.js / npm 可用
2. `backend` 依赖安装完成
3. `frontend` 依赖安装完成
4. `backend/.env` 中路径与 API Key 正确
5. `http://localhost:3001` 可访问
6. `http://localhost:5173` 可打开并正常使用

---

## 十、给 Claude Code 的简版执行清单

如果 Claude Code 只需要最短执行目标，就按这个顺序：

1. 检查 `node --version` 与 `npm --version`
2. 运行 `cd backend && npm install`
3. 运行 `cd frontend && npm install`
4. 检查 `backend/.env`
5. 把 `PROJECTS_DIR` 改为 `<当前项目>/projects` 绝对路径
6. 把 `ASSETS_DIR` 改为 `<当前项目>/assets` 绝对路径
7. 确认 API Key 已填写
8. 启动后端
9. 启动前端
10. 验证页面和接口

完成后，如果仍有异常，优先排查 `.env` 路径、端口占用、依赖安装失败这三类问题。
