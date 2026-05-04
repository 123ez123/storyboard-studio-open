# 动画分镜平台 — 部署说明

## 项目简介

本地运行的 AI 辅助动画分镜制作工具。用户输入剧本，由 DeepSeek 自动拆分分镜并生成提示词，再调用柏拉图 AI 生成分镜图片。

- **前端**：Vue 3 + TypeScript，开发服务器端口 5173
- **后端**：Node.js + Fastify，API 服务端口 3001
- **数据**：JSON 文件 + 图片，存储在 `projects/` 目录

---

## 首次部署步骤

### 前置条件

目标电脑需要安装 **Node.js v18 或以上**。
- 下载地址：https://nodejs.org（选 LTS 版本）
- 安装完后在终端执行 `node --version` 确认版本号

### 1. 安装依赖

在项目根目录执行：

```bash
cd backend && npm install
cd ../frontend && npm install
```

### 2. 检查环境配置

确认 `backend/.env` 文件存在且配置正确：

```bash
cat backend/.env
```

`.env` 应包含以下内容（如果文件不存在，根据下方模板创建）：

```env
PORT=3001
PROJECTS_DIR=f:/claude/0430/projects

# DeepSeek（剧本解析）
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=YOUR_LLM_API_KEY
LLM_MODEL=deepseek-chat

# 柏拉图AI（图片生成）
IMAGE_MODEL=plato_ai
PLATO_AI_API_KEY=YOUR_PLATO_AI_API_KEY
PLATO_AI_MODEL=nano-banana-pro
```

> **注意**：`PROJECTS_DIR` 要改成新电脑上实际的项目路径，例如 `D:/storyboard/projects`

### 3. 启动服务

**方式一：双击启动脚本（推荐）**

双击项目根目录的 `start.bat`，会自动打开两个终端窗口分别运行前后端。

**方式二：手动启动**

打开两个终端窗口：

```bash
# 终端1 — 后端
cd backend
npm run dev

# 终端2 — 前端
cd frontend
npm run dev
```

### 4. 访问

- 本机：http://localhost:5173
- 局域网：http://本机IP:5173

---

## 目录结构说明

```
0430/
├── backend/          # 后端服务
│   ├── src/          # 源码
│   ├── .env          # 环境变量配置（含 API 密钥）
│   └── package.json
├── frontend/         # 前端页面
│   ├── src/          # 源码
│   └── package.json
├── projects/         # 用户数据（项目 + 图片）
├── start.bat         # 一键启动脚本
└── CLAUDE.md         # 本文件
```

---

## 常见问题

**后端启动报错 `EADDRINUSE: address already in use 3001`**
端口被占用，执行：
```bash
# Windows
netstat -ano | findstr :3001
taskkill /PID <上面查到的PID> /F
```

**前端访问白屏 / API 请求失败**
确认后端已启动，访问 http://localhost:3001 应能看到响应。

**剧本解析没有反应**
检查 `backend/.env` 里的 `LLM_API_KEY` 是否正确，DeepSeek 余额是否充足。

**图片生成失败**
检查 `PLATO_AI_API_KEY` 是否有效，可在柏拉图 AI 控制台查看余额。

---

## 给 Claude Code 的指令

如果你是 Claude Code 正在帮用户部署这个项目，请按以下顺序执行：

1. 确认 Node.js 已安装（`node --version`）
2. 安装后端依赖：`cd backend && npm install`
3. 安装前端依赖：`cd frontend && npm install`
4. 检查 `backend/.env` 是否存在，不存在则根据上方模板创建
5. 确认 `PROJECTS_DIR` 路径在当前电脑上有效，必要时修改为正确路径
6. 启动后端：`cd backend && npm run dev`（后台运行）
7. 启动前端：`cd frontend && npm run dev`（后台运行）
8. 验证：访问 http://localhost:5173 确认页面正常加载
