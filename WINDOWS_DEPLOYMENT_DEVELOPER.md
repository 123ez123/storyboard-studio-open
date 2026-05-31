# Windows 部署与开发维护说明

这份文档写给项目维护者，也就是需要拷贝、部署、排查 bug、修改配置和迭代版本的人看。普通使用者请看根目录的 `USER_GUIDE.md`。

## 1. 项目是什么

这是一个局域网动画分镜生产平台。它把下面这些流程串在一起：

1. 输入剧本
2. AI 解析剧本，生成分镜表格
3. 自动绑定角色、场景、道具资产
4. 批量生成故事版图片
5. 单镜头精修和导演审核
6. 九宫格、美术资产、Seedance2.0 视频卡片等扩展工作流
7. 导出剪辑包，给剪辑软件继续使用

当前正式主版本是 Vue 前端 + Node 后端：

```text
frontend/   前端页面，Vue 3 + Vite
backend/    后端服务，Fastify + TypeScript
projects/   项目数据、分镜、生成结果、本地数据库
assets/     导入的资产原图和素材
```

`frontend-react/` 只是实验版本或草稿，不是当前正式入口。

## 2. Windows 首次部署

### 2.1 先安装 Node.js

安装 Node.js 18 或以上，推荐 LTS 版本。

安装后在 Windows 终端检查：

```bat
node --version
npm --version
```

能看到版本号，说明 Node 环境正常。

### 2.2 拷贝整个项目目录

不要只拷贝 `backend` 或 `frontend`，要拷贝整个项目文件夹。

至少要带走：

```text
xkm/
├── backend/
├── frontend/
├── projects/
├── assets/
├── start.bat
├── package.json
└── package-lock.json
```

原因：

- `projects/` 保存项目数据和生成结果，漏掉会丢项目。
- `assets/` 保存资产库图片，漏掉会导致资产引用失效。
- `backend/.env` 保存本地路径、API Key、模型配置，漏掉会导致 AI 和生成服务不可用。

### 2.3 安装依赖

在项目根目录打开终端：

```bat
npm run install:all
```

等价于：

```bat
cd backend
npm install
cd ../frontend
npm install
```

如果根目录的依赖也缺了，可以额外执行：

```bat
npm install
```

### 2.4 修改 `backend/.env`

Windows 上必须重点改这两项：

```env
PROJECTS_DIR=D:/your-path/xkm/projects
ASSETS_DIR=D:/your-path/xkm/assets
```

路径要写你 Windows 电脑上的真实路径，建议用英文目录和正斜杠 `/`。

例如：

```env
PROJECTS_DIR=D:/storyboard/xkm/projects
ASSETS_DIR=D:/storyboard/xkm/assets
```

常用配置位置：

```text
backend/.env
```

常见配置项：

```env
PORT=3001
AUTH_DEV_BYPASS=false
PROJECTS_DIR=...
ASSETS_DIR=...

LLM_BASE_URL=...
LLM_API_KEY=...
LLM_MODEL=...

IMAGE_MODEL=...
PLATO_BASE_URL=...
PLATO_AI_API_KEY=...
PLATO_AI_MODEL=...

VIDEO_ENABLED=true
RUNNINGHUB_BASE_URL=https://www.runninghub.cn
RUNNINGHUB_API_KEY=...
RUNNINGHUB_IMAGE_MODEL=...
RUNNINGHUB_VIDEO_RESOLUTION=720p
```

不要把真实 API Key 写到群里或文档里。

## 3. 启动方式

### 3.1 推荐方式：双击 `start.bat`

Windows 上直接双击根目录：

```text
start.bat
```

它会启动：

- 后端：http://localhost:3001
- 前端：http://localhost:5173

当前 `start.bat` 还会自动打开浏览器访问：

```text
http://localhost:5173
```

### 3.2 单机测试免登录

当前 `start.bat` 里有：

```bat
set AUTH_DEV_BYPASS=true
set AUTH_DEV_USER=admin
```

意思是：通过这个 bat 启动时，临时免登录，默认进入管理员账号。

这个适合你自己测试，不适合多人正式使用。

### 3.3 局域网多人使用

如果要让同事登录使用，请删除或注释 `start.bat` 里的两行：

```bat
set AUTH_DEV_BYPASS=true
set AUTH_DEV_USER=admin
```

然后确认 `backend/.env` 里是：

```env
AUTH_DEV_BYPASS=false
```

重启后，其他人访问：

```text
http://你的电脑IP:5173
```

他们会进入登录页，需要用你在后台创建的账号密码登录。

## 4. 文件夹和文件分别代表什么

### 4.1 根目录

```text
start.bat
```

Windows 一键启动器。负责启动前后端，也可以自动打开浏览器。

```text
package.json
```

根目录启动脚本，常用命令：

```bat
npm run dev
npm run install:all
npm run build
```

```text
AGENTS.md
```

给 AI 开发助手看的项目规则和产品记忆。

```text
WINDOWS_DEPLOYMENT_DEVELOPER.md
```

你正在看的开发维护说明。

```text
USER_GUIDE.md
```

写给普通用户的使用说明。

### 4.2 `backend/`

后端服务，负责读写本地文件、调用 AI、提交生成任务、保存项目数据。

重要文件：

```text
backend/.env
```

最常改的配置文件。API Key、数据目录、模型、端口都在这里。

```text
backend/src/server.ts
```

后端入口，注册所有接口。

```text
backend/src/config.ts
```

读取 `.env` 并整理成后端配置。

```text
backend/src/routes/
```

接口路由。常见模块：

- `projects.ts`：项目增删改查
- `shots.ts`：分镜镜头接口
- `ai.ts`：AI 解析和提示词相关接口
- `assetCatalog.ts`：资产库接口
- `seedance.ts`：Seedance2.0 视频卡片接口
- `systemSettings.ts`：系统设置
- `auth.ts`：登录、用户管理

```text
backend/src/services/
```

核心业务逻辑。常见模块：

- `fileSystem.ts`：项目、镜头、图片文件读写
- `scriptParser.ts`：普通剧本拆分逻辑
- `imageGenerator.ts`：图片生成逻辑
- `videoGenerator.ts`：视频生成入口
- `runningHubClient.ts`：RunningHub 接口调用
- `seedanceParser.ts`：Seedance 剧本到视频卡片解析
- `seedanceStore.ts`：Seedance 卡片数据保存
- `seedanceEditingPackage.ts`：Seedance 剪辑包导出
- `authDb.ts`：用户账号数据库
- `collabDb.ts`：多人协作和编辑锁数据库

```text
backend/skills/
```

Seedance2.0 等 Agent/Skill 提示词文件。当前 Seedance 主流程看这里：

```text
backend/skills/seedance-workflow/script-to-seedance-storyboard/SKILL.md
backend/skills/seedance-workflow/reference-skills/seedance2-skill/zh/SKILL.md
```

### 4.3 `frontend/`

前端页面，用户实际操作的平台。

重要文件：

```text
frontend/src/router/index.ts
```

页面路由，决定 URL 对应哪个页面。

```text
frontend/src/views/
```

主要页面：

- `HomeView.vue`：项目列表
- `StoryboardView.vue`：故事板和分镜卡片
- `ShotEditView.vue`：单镜头精修
- `AssetManagementView.vue`：资产库
- `NineGridView.vue`：九宫格分镜
- `SeedanceView.vue`：Seedance2.0 视频工作台
- `SystemSettingsView.vue`：系统设置
- `UserManagementView.vue`：用户管理

```text
frontend/src/components/
```

复用组件，例如分镜卡片、提示词输入、任务栏、侧边栏。

```text
frontend/src/api/
```

前端调用后端接口的封装。页面不要直接写接口 URL，优先在这里加方法。

```text
frontend/src/stores/
```

Pinia 状态管理。例如项目数据、登录状态、任务状态。

### 4.4 `projects/`

本地项目数据目录。

常见内容：

```text
projects/<projectId>/project.json
projects/<projectId>/shots/
projects/<projectId>/_seedance/
projects/.auth/
projects/.collab/
projects/.system/
```

说明：

- `project.json`：项目基础信息和剧本。
- `shots/`：分镜镜头数据、生成图片、视频版本。
- `_seedance/`：Seedance 视频卡片、预览图、视频、报告。
- `.auth/`：用户账号数据库。
- `.collab/`：多人协作、编辑占用锁。
- `.system/`：启动器状态、重启请求等系统文件。

### 4.5 `assets/`

资产库素材目录。导入的人物、场景、道具图片会在这里或相关数据库里被引用。

### 4.6 `frontend-react/`

实验版或 V2 草稿。当前正式生产流程不要切到这里。

## 5. 项目运行链路

### 5.1 启动链路

```mermaid
flowchart LR
  A["双击 start.bat"] --> B["npm run dev"]
  B --> C["scripts/dev-launcher.mjs"]
  C --> D["启动 backend 3001"]
  C --> E["启动 frontend 5173"]
  C --> F["写入启动器状态"]
  A --> G["自动打开浏览器"]
  G --> H["访问 localhost:5173"]
```

### 5.2 普通分镜链路

```mermaid
flowchart TD
  A["输入剧本"] --> B["AI 解析剧本"]
  B --> C["生成分镜表格"]
  C --> D["自动绑定资产"]
  D --> E["批量生成故事版图片"]
  E --> F["分镜卡片查看"]
  F --> G["单镜头精修"]
  G --> H["导演审核"]
  H --> I["导出剪辑包"]
```

### 5.3 Seedance2.0 链路

```mermaid
flowchart TD
  A["项目剧本"] --> B["Seedance Skill 分步骤解析"]
  B --> C["生成视频卡片"]
  C --> D["绑定当前卡片资产"]
  D --> E["生成图片预览"]
  E --> F["编辑 Seedance 提示词"]
  F --> G["生成视频"]
  G --> H["沉浸查看 / hover 播放"]
  H --> I["导出达芬奇剪辑包"]
```

Seedance 相关中间报告会保存到：

```text
projects/<projectId>/_seedance/seedance_workflow_report.md
projects/<projectId>/_seedance/seedance_failed_workflow_report.md
```

如果你怀疑 Agent 步骤漏了，优先打开这些报告看。

## 6. 常用修改位置

### 6.1 API Key 在哪里改

改这里：

```text
backend/.env
```

常见项：

```env
LLM_API_KEY=...
PLATO_AI_API_KEY=...
RUNNINGHUB_API_KEY=...
```

改完后需要重启后端。最简单就是关闭 `start.bat` 窗口后重新双击。

### 6.2 普通剧本解析提示词

主要看：

```text
backend/src/services/scriptParser.ts
backend/src/services/promptLoader.ts
```

如果后台系统设置里提供了提示词编辑，则优先在后台改，避免直接改代码。

### 6.3 生图提示词和生成标准

主要看：

```text
backend/src/services/imageGenerator.ts
backend/src/routes/ai.ts
frontend/src/components/storyboard/ScriptInput.vue
frontend/src/components/storyboard/ShotTableEditor.vue
```

批量分镜、单镜头精修、资产生成可能走不同入口，修改前要确认是哪条链路。

### 6.4 Seedance2.0 Skill 和提示词

主要看：

```text
backend/skills/seedance-workflow/script-to-seedance-storyboard/SKILL.md
backend/skills/seedance-workflow/reference-skills/seedance2-skill/zh/SKILL.md
backend/src/services/seedanceParser.ts
```

原则：

- `SKILL.md` 是流程规则。
- `seedanceParser.ts` 是后端怎么调用这个流程、怎么解析 JSON、怎么生成卡片。
- 不要只改前端显示文字，否则生成逻辑不会变。

### 6.5 Seedance 页面交互

看这里：

```text
frontend/src/views/SeedanceView.vue
frontend/src/api/seedance.ts
backend/src/routes/seedance.ts
```

### 6.6 用户和权限

看这里：

```text
backend/src/routes/auth.ts
backend/src/services/authDb.ts
frontend/src/stores/authStore.ts
frontend/src/router/index.ts
```

后台页面：

```text
frontend/src/views/UserManagementView.vue
```

## 7. 常见 bug 怎么处理

### 7.1 页面打不开

检查顺序：

1. `start.bat` 窗口有没有报错。
2. 浏览器打开 `http://localhost:5173`。
3. 后端打开 `http://localhost:3001`。
4. 端口是否被占用。

Windows 查端口：

```bat
netstat -ano | findstr :5173
netstat -ano | findstr :3001
```

结束占用进程：

```bat
taskkill /PID 进程号 /F
```

### 7.2 登录不了

检查：

1. 是否开启了免登录。
2. `backend/.env` 里的 `AUTH_DEV_BYPASS`。
3. 用户是否在后台被禁用。
4. `projects/.auth/` 数据库是否跟项目一起拷贝了。

如果是单机测试，可以临时用 `start.bat` 开启：

```bat
set AUTH_DEV_BYPASS=true
set AUTH_DEV_USER=admin
```

多人正式使用不要开启免登录。

### 7.3 项目数据丢了或列表为空

优先检查：

```env
PROJECTS_DIR=...
```

这个路径必须指向真实的 `projects` 文件夹。

### 7.4 资产库为空

优先检查：

```env
ASSETS_DIR=...
```

同时确认 `assets/` 是否完整拷贝。

### 7.5 AI 解析失败

检查：

1. `LLM_API_KEY` 是否正确。
2. `LLM_BASE_URL` 是否能访问。
3. 账号余额或额度是否够。
4. 后端窗口是否有错误日志。

### 7.6 图片生成失败

检查：

1. `IMAGE_MODEL` 当前用哪个。
2. Plato 或 RunningHub 的 API Key 是否正确。
3. 模型名是否正确。
4. 外部平台后台是否有失败记录。

### 7.7 Seedance 生成卡片失败

优先看：

```text
projects/<projectId>/_seedance/seedance_failed_workflow_report.md
```

再看后端窗口输出和任务栏错误。

常见原因：

- 剧本文本太短或格式不清。
- LLM 返回不是合法 JSON。
- Skill 输出缺少必要字段。
- API Key 或网络失败。

### 7.8 Seedance 视频生成失败

检查：

1. 卡片是否绑定了资产图片。
2. 提示词里 `@图片1` 等编号是否对应当前卡片资产卡槽。
3. RunningHub API Key 是否可用。
4. RunningHub 后台任务是否成功。

### 7.9 修改代码后没有生效

如果是前端代码，Vite 通常会自动刷新。

如果是后端代码，`tsx watch` 通常会自动重启。

如果仍然没生效，直接关闭 `start.bat` 窗口后重新双击。

## 8. 如何迭代新版本

### 8.1 开发前

先确认当前分支和状态：

```bat
git status
git branch
```

如果有未提交内容，先确认是不是你要保留的工作。

### 8.2 修改后验证

至少跑：

```bat
cd backend
npm run build

cd ../frontend
npm run build
```

然后用浏览器走一遍相关主流程。

### 8.3 提交到 GitHub

确认要提交的文件：

```bat
git status
```

添加文件：

```bat
git add 文件路径
```

提交：

```bat
git commit -m "说明这次改了什么"
```

推送：

```bat
git push
```

### 8.4 新版本部署到 Windows

如果 Windows 电脑上已经有 Git：

```bat
git pull
npm run install:all
```

如果没有 Git：

1. 在开发电脑打包整个项目。
2. 拷贝到 Windows。
3. 保留旧的 `projects/`、`assets/`、`backend/.env`。
4. 覆盖代码目录。
5. 重新执行 `npm run install:all`。
6. 双击 `start.bat`。

### 8.5 升级时最重要的保护对象

升级前一定要备份：

```text
projects/
assets/
backend/.env
```

`projects/` 是最重要的，里面包含项目数据、用户账号、协作锁、生成结果。

## 9. 多人局域网使用建议

正式使用时：

1. 关闭免登录。
2. 后台给每个同事创建独立账号。
3. 不要所有人共用 admin。
4. 管理员只给少数人。
5. 导演负责审核和删除 Seedance 卡片。
6. 制作人员负责生成和精修。
7. 美术负责资产库。

局域网访问地址：

```text
http://主机电脑IP:5173
```

主机电脑需要保持 `start.bat` 窗口打开。

