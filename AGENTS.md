# 动画分镜平台 — 新电脑迁移与 Codex 部署手册

## 项目简介

这是一个在局域网内运行的多人协作 3D 动画生产平台：
- 输入剧本后，由 LLM 自动拆分剧本内容，整理人物、道具、场景、对白和分镜提示词
- 根据拆分结果生成分镜表格，再根据分镜表格自动绑定相关资产
- 批量生成故事版卡片，并支持逐个分镜精修、导演审核和审核状态流转
- 项目数据、图片、参考素材保存在本地目录，适合团队在同一局域网内协作使用

当前项目结构：
- **前端主版本（V1）**：Vue 3 + TypeScript + Vite，默认端口 `5173`
- **后端**：Node.js + Fastify + TypeScript，默认端口 `3001`
- **数据目录**：`projects/`
- **素材目录**：`assets/`
- **React 版本说明**：如果存在 `frontend-react/`，它只作为实验版或 V2 草稿，不作为当前主流程替代品。没有明确迁移计划前，不要用 React 页面替换 Vue V1 的剧本、分镜表格、故事版卡片和精修流程。

## 项目产品记忆

### 产品定位

本项目不是单纯的图片生成工具，而是面向 3D 动画制作流程的生产协作平台。核心目标是把“剧本理解、资产整理、分镜生成、故事版卡片、精修、导演审核”串成一条完整流水线，让多人可以在局域网内围绕同一个动画项目协作。

### 核心工作流

1. **输入剧本**：用户录入或导入剧本文本。
2. **拆分剧本**：系统将剧本拆成结构化信息，包括人物、道具、场景、对白、镜头内容和分镜提示词。
3. **生成分镜表格**：把拆分后的内容整理成可编辑的分镜表格。
4. **自动绑定资产**：根据分镜表格里的角色、道具、场景等信息，自动匹配或绑定素材资产。
5. **批量生成故事版卡片**：系统按分镜表格批量生成故事版卡片，用于快速查看整条叙事节奏。
6. **精修每一个分镜**：用户可以针对单个分镜继续调整提示词、参考图、构图、角色和资产绑定。
7. **导演审核**：导演查看故事版卡片，给出通过、退回修改或备注意见。
8. **全部审核通过**：所有分镜通过后，项目进入下一阶段制作。

### 页面氛围与信息架构

整体页面应围绕三个主要区域组织：

1. **剧本生成区**：偏流程化和表格化，重点是剧本输入、拆分结果、人物/道具/场景/对白整理、分镜表格生成。
2. **导演审核区**：重点展示分镜故事版卡片，方便导演快速浏览、批注、通过或退回。
3. **分镜精修区**：参考 TapNow 的无线画布/无限画布设计，适合在大画布上摆放分镜卡片、参考图、资产、提示词和修改记录，支持自由缩放、拖拽和局部编辑。

### 协作与设计原则

- 默认按多人协作思路设计功能，注意角色分工、审核状态、修改记录和局域网访问。
- 复杂功能要用通俗中文解释，方便开发新手理解。
- 新增关键业务逻辑时，代码里尽量补充简短中文注释，说明“为什么这样做”和“这段逻辑负责什么”。
- UI 不要做成单纯展示页，要优先服务实际生产流程：可编辑、可审核、可追踪、可批量处理。
- **界面简洁和用户体验是每次修改都必须遵守的原则**：AI 工具的价值是提高效率，不要为了流程完整而增加无意义的逐项确认、重复点击或层层审核；已有结果能自动判断或复用时应自动处理，用户只处理真正需要决定的异常项。
- **页面操作必须围绕高频主任务组织**：批量生成、批量确认、批量忽略等高频动作应集中、醒目、可一次完成；低频配置、详细提示词和历史信息应折叠或次级展示，避免一屏堆满文字和按钮。
- **任何新增或调整功能交付前都要做体验检查**：用真实数量的卡片走一遍主流程，确认页面易扫读、步骤足够少、角色权限不会阻碍工作；如果功能正确但操作明显繁琐，应先优化交互再交付。
- 后续资产绑定不要只依赖名称匹配，应按 `docs/asset-management-and-binding.md` 的方向逐步升级为“资产实体、别名、变体、版本、置信度、人工确认记忆”的资产身份系统。
- 因为项目代码会越来越多，任何修改前都要先评估难易程度和影响范围；难度较大、涉及多文件链路、权限、数据保存、生成任务或多人协作的修改，必须先给出计划并等用户确认后再执行。
- 每次修改完成后必须做必要验证，例如前后端构建、关键接口测试或浏览器页面检查；验证无误后再交付结果。
- **每次修改完成后必须先由 Codex 自查再交付**：不能只根据“代码已改/构建通过”就让用户测试。交付前必须结合本次改动范围做实际检查，例如读取真实数据、调用相关接口、确认页面拿到的内容是否符合预期、确认旧数据兼容逻辑是否生效。尤其是提示词、资产绑定、生成任务、权限、协作状态这类会消耗用户测试时间和生成额度的功能，必须先抽样检查真实项目结果，发现问题继续修正，确认无明显问题后再交付。
- 每次较大的修改完成并验证通过后，需要主动询问用户是否要提交到 GitHub；未经用户确认，不要擅自提交或推送。
- 每完成一个较大的阶段性功能或大项目后，需要主动整理并压缩上下文：保留当前代码状态、已完成事项、未提交改动、验证结果、下一步建议和关键规则，丢掉重复过程、过期讨论和不再需要的细节，目的是节省算力和 token。

### 已确认的 V1 保留原则

当前阶段先回到 Vue V1 主版本，不做整站 React 替换。后续任何 UI 优化都必须保留 V1 已有主流程：

1. **剧本输入入口必须保留**：用户仍然从项目页输入剧本，并由系统解析剧本生成分镜。
2. **分镜表格必须保留**：解析结果先进入可编辑分镜表格，方便人工校对镜头、人物、道具、场景和对白。
3. **故事版卡片必须保留**：故事版卡片是导演审核和整体浏览的主视图，不能被单镜头画布替代。
4. **左侧图标导航必须保留**：项目列表、故事板、分镜表格、资产库、新建项目等入口不能消失。
5. **单镜头精修页可以优化**：TapNow 风格只优先用于单个分镜的精修体验，不影响剧本生成和故事版主流程。
6. **React 不作为当前主入口**：除非之后明确决定做 V2 迁移，否则不要把用户引导到 `frontend-react` 作为正式生产页面。

### 已确认的多人协作需求

这里说的多人协作不是多人同时在同一个精修画布里拖拽操作，而是多人在同一个项目中负责不同镜头，互不干扰：

1. **每个人负责不同镜头**：例如 A 精修第 1 个镜头，B 精修第 8 个镜头，导演在故事版页面审核。
2. **镜头应有负责人/占用状态**：故事版卡片上能看出该镜头是否未领取、正在精修、待审核、已通过或退回修改。
3. **互不覆盖修改**：如果一个镜头已被别人领取或正在编辑，其他人可以查看，但不应直接覆盖保存。
4. **导演审核在故事版卡片中体现**：审核状态优先显示在故事版卡片里。后续设计中，绿色框表示导演已通过，黄色可表示待审核，红色可表示退回修改。
5. **状态同步先简单后增强**：第一阶段可以用定时刷新同步状态，后续再升级 WebSocket 实时同步。
6. **不要为了协作强行换技术栈**：Vue 可以支持这种协作模式，当前不需要因为多人协作而整体替换成 React。

### 外部生成平台文档记忆

后续对接新的生图、视频或工作流模型时，优先参考 RunningHub 官方中文 OpenAPI 文档：

- RunningHub API 文档首页/模型页：https://www.runninghub.cn/runninghub-api-doc-cn/api-448183226
- 文件上传接口：https://www.runninghub.cn/runninghub-api-doc-cn/api-425749007
- 查询任务结果 V2：https://www.runninghub.cn/runninghub-api-doc-cn/api-425767306

当前已规划 RunningHub 接入方向：

- 标准模型 API 通常是“提交任务拿 `taskId`，再轮询 `/openapi/v2/query` 获取结果”。
- 本地图片作为图生图或图生视频输入时，先调用 `/openapi/v2/media/upload/binary` 上传，再把返回的 `download_url` 传给模型。
- 新增模型时不要直接写死在业务页面里，优先扩展后端模型适配表，再在前端生成面板暴露选择项。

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
└── AGENTS.md         # 本部署手册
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
F:/Codex/0430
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

## 七、推荐给 Codex 的部署方式

如果你到新电脑后，想直接让 Codex 帮你部署，请这样做：

### 使用前准备

1. 先把整个项目目录复制到新电脑
2. 用 Codex 打开项目根目录 `0430/`
3. 确保新电脑已经安装好 Node.js

### 直接发给 Codex 的指令

你可以把下面这段话原样发给 Codex：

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

如果你希望 Codex 更明确地按本项目执行，可以再补一句：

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

## 十、给 Codex 的简版执行清单

如果 Codex 只需要最短执行目标，就按这个顺序：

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
