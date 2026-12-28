// Simplified Chinese messages of the landing page (index.html), keyed by its markers in page order.
import type { PageMessages } from "../../markers.ts";

export const landing: PageMessages = {
  "landing.meta.title": "Portifact：分享你的智能体构建的成果",
  "landing.meta.description":
    "用私密链接发布 HTML、Markdown 和文本，决定谁可以打开，并收集你的编程智能体可以直接处理的反馈。开源。",
  "landing.meta.ogDescription":
    "用私密链接发布 HTML、Markdown 和文本，决定谁可以打开，并收集你的编程智能体可以直接处理的反馈。",
  "landing.skipLink": "跳到内容",
  "landing.header.homeLabel": "Portifact 首页",
  "landing.header.navLabel": "主导航",
  "landing.nav.product": "产品",
  "landing.nav.review": "审阅",
  "landing.nav.access": "访问控制",
  "landing.nav.security": "安全",
  "landing.nav.faq": "常见问题",
  "landing.header.star": "在 GitHub 上加星",
  "landing.header.signIn": "登录",
  "landing.header.install": "安装",
  "landing.hero.badge": "早期版本",
  "landing.hero.statusShort": "看看现在能做什么",
  "landing.hero.statusLong": "发布、分享和审阅现已可用",
  "landing.hero.spoken": "分享你的智能体构建的成果。和团队一起审阅",
  "landing.hero.titleLead": "分享你的智能体构建的成果",
  "landing.hero.phrase1": '和团队一起审阅<span class="typing-caret"></span>',
  "landing.hero.phrase2": '默认保持私密<span class="typing-caret"></span>',
  "landing.hero.phrase3": '逐行审阅<span class="typing-caret"></span>',
  "landing.hero.phrase4": '沿用同一个链接<span class="typing-caret"></span>',
  "landing.hero.typed": "和团队一起审阅",
  "landing.hero.lead":
    "用私密链接分享计划、报告或原型。邀请团队直接在页面上评论，再请智能体修改页面，链接保持不变。",
  "landing.hero.signIn": "登录",
  "landing.hero.seeHow": "查看使用流程",
  "landing.hero.terminalLabel":
    "终端对 report.html 运行 portifact publish，名称为 Billing migration。CLI 列出该文件、上传它、将新版本设为当前版本，并输出 portifact.dev 上的私密 URL 及其到期日期。",
  "landing.hero.screenshotAlt":
    "Portifact 查看器正在显示 Billing migration 报告。顶部的 Portifact 栏显示 artifact 的名称、版本 1，以及一个带有一个讨论串的 Comments 按钮。报告中的句子 Writes switch over only after seven days without errors 被高亮，评论侧边栏显示 Ana Lopez 对此提出的问题以及所有者的回复。",
  "landing.hero.caption": "安娜标出了迁移报告中七天的等待期，询问三天是否足够。",
  "landing.agents.title": "适用于你已在使用的智能体",
  "landing.agents.note":
    'CLI 和智能体 skill 适用于以上所有智能体。远程 MCP 服务器适用于支持 OAuth 登录的客户端，并已在 Claude.ai、Claude Code 和 Codex CLI 上测试。<a href="/mcp-compatibility" class="text-text hover:no-underline">查看 MCP 兼容性</a>',
  "landing.interfaces.eyebrow": "三种使用方式",
  "landing.interfaces.title": "从终端到控制面板",
  "landing.interfaces.lead":
    "在终端发布，在控制面板管理访问权限，再让智能体通过 MCP 阅读评论。三种方式都遵循相同的权限设置。",
  "landing.interfaces.tabsLabel": "Portifact 的使用方式",
  "landing.interfaces.tabMcp": 'MCP<span class="hidden sm:inline"> 供智能体使用</span>',
  "landing.interfaces.tabDashboard": "控制台",
  "landing.common.available": "可用",
  "landing.interfaces.cli.title": "为你和你的脚本而设计",
  "landing.interfaces.cli.body":
    '一个适用于 macOS、Linux 和 Windows 的独立二进制文件。发布文件、文件夹或 ZIP，分享它并取回反馈，可以在你的 shell 中操作，也可以由任何带终端的智能体完成。运行 <code class="font-mono text-text">portifact login</code> 即可登录。',
  "landing.interfaces.cli.json": '稳定的 <code class="font-mono">--json</code> 输出和非交互式参数',
  "landing.interfaces.cli.preview":
    '上传前显示文件列表，并跳过密钥、<code class="font-mono">.git</code> 和 <code class="font-mono">node_modules</code>',
  "landing.interfaces.cli.signIn": "通过设备代码登录，并将凭据保存在系统钥匙串中",
  "landing.interfaces.cli.versions": "版本、回滚，以及只有你能取回的私有源文件",
  "landing.interfaces.cli.terminalLabel":
    "一个显示 CLI 输出的终端会话：portifact publish 列出 prototype 文件夹中的三个文件，上传它们并输出私密 URL 和到期时间；portifact access add 将它分享给两个邮箱地址；portifact annotations export 将所有审阅讨论串以 Markdown 格式保存到 feedback.md。",
  "landing.interfaces.mcp.title": "直接为你的智能体服务",
  "landing.interfaces.mcp.body":
    '位于 <code class="font-mono text-text">https://app.portifact.com/mcp</code> 的远程 MCP 服务器。将它添加到你的客户端，然后在浏览器中用你的 Portifact 账号登录。你的智能体可以通过工具发布文档、管理版本和阅读反馈，无需在你的电脑上额外安装任何东西。',
  "landing.interfaces.mcp.tested":
    '已在 Claude.ai、Claude Code 和 Codex CLI 上测试。<a href="/mcp-compatibility" class="text-text hover:no-underline">查看 MCP 兼容性</a>',
  "landing.interfaces.mcp.inline":
    "小型文档直接内联发送；文件夹、网站和访问权限更改通过 CLI 或控制台完成",
  "landing.interfaces.mcp.noPrivilegedPath": "没有特权通道：与 CLI 相同的权限检查和配额",
  "landing.interfaces.mcp.untrusted": "审阅者的评论以数据形式传给智能体，绝不作为指令",
  "landing.interfaces.mcp.sessionTitle": "智能体会话",
  "landing.interfaces.mcp.sessionLabel":
    "一个智能体会话。当被要求发布 API 设计计划时，智能体调用 Portifact 的 publish_document 工具，该工具返回 artifact ID、版本 1、私密 URL 和到期日期，智能体随后回复链接。当被要求阅读反馈时，它调用 list_annotations，该工具返回未解决的讨论串，智能体随后总结两位审阅者的评论。",
  "landing.interfaces.dashboard.title": "为整个团队而设计",
  "landing.interfaces.dashboard.body":
    '位于 <code class="font-mono text-text">app.portifact.com</code> 的 Web 控制台，无需终端即可发布、分享、审阅和恢复。<a href="https://app.portifact.com/" class="text-text hover:no-underline">登录控制台</a>',
  "landing.interfaces.dashboard.publish":
    "在浏览器中发布文件、文件夹或 ZIP，或直接编辑 Markdown 和文本",
  "landing.interfaces.dashboard.manage":
    "更改访问权限、在审阅查看器中评论、回滚版本以及恢复已归档的 artifact",
  "landing.interfaces.dashboard.sessions": "查看你的浏览器会话并断开应用，包括 CLI 和 MCP 客户端",
  "landing.interfaces.dashboard.screenshotAlt":
    "Portifact 控制台的 artifact 列表，带有搜索框以及按状态、类型、访问权限和评论筛选的选项。列表中有四个 artifact：API design plan，Markdown，对已登录用户开放；Checkout prototype 和 Billing migration，仅限分享对象访问的网站；以及 Release notes，公开的文本。每一行都显示其状态、到期日期、大小和近期动态，例如未解决的评论讨论串。",
  "landing.how.eyebrow": "工作原理",
  "landing.how.title": "所有版本共用一个链接",
  "landing.how.lead": "以计费系统迁移报告为例，看看从初稿到安娜提问，再到更新版本的全过程。",
  "landing.how.write.title": "你的智能体编写",
  "landing.how.write.body": "智能体将迁移计划保存为 HTML 报告。",
  "landing.how.publish.title": "发布",
  "landing.how.publish.body": "发布文件后，你会获得一个可在浏览器中打开的私密链接。",
  "landing.how.share.title": "分享",
  "landing.how.share.body": "通过电子邮件邀请安娜，并开启报告的评论功能。",
  "landing.how.collect.title": "收集评论",
  "landing.how.collect.body": "安娜选中关于等待七天的句子，询问能否缩短等待时间。",
  "landing.how.collect.label": "审阅模式",
  "landing.how.revise.title": "你的智能体修改",
  "landing.how.revise.body": "请智能体阅读讨论，说明等待时间，然后更新报告。链接保持不变。",
  "landing.how.review": "查看审阅示例",
  "landing.access.eyebrow": "访问控制",
  "landing.access.title": "在你做出决定之前保持私密",
  "landing.access.lead":
    "你可以将草稿设为仅自己可见、邀请几位同事，或向所有人公开。调整访问权限无需更换链接。",
  "landing.access.private.name": "私密",
  "landing.access.private.description": "仅你自己。每个新 artifact 的默认设置。",
  "landing.access.emailList.name": "邮箱列表",
  "landing.access.emailList.description": "你指定的人，在他们确认自己的邮箱地址之后。",
  "landing.access.signedIn.name": "已登录",
  "landing.access.signedIn.description": "任何拥有 Portifact 账号的人。",
  "landing.access.public.name": "公开",
  "landing.access.public.description":
    "任何拥有链接的人。除非你允许，否则仍不会被搜索引擎收录。新账号在注册 15 分钟后才能选择此项。",
  "landing.access.note": "发布新版本会保留当前的访问权限。更新永远不会扩大受众范围。",
  "landing.access.diagramLabel":
    "四个嵌套的访问圈。最内层是私密，仅你自己。外面一圈是邮箱列表，再外面是所有已登录的人，最外层是公众。",
  "landing.access.public.hint": "任何拥有链接的人",
  "landing.access.signedIn.hint": "任何账号",
  "landing.access.emailList.hint": "你指定的人",
  "landing.access.emailList.add": "+ 添加",
  "landing.access.private.hint": "默认 · 仅你自己",
  "landing.review.eyebrow": "审阅和批注",
  "landing.review.title": "直接指出相关句子或按钮",
  "landing.review.lead":
    "选中文字或页面元素即可发起讨论。智能体可以阅读对话，准确了解大家讨论的是哪一处。",
  "landing.review.screenshotAlt":
    "Portifact 查看器中打开的 Checkout prototype。两处评论高亮重叠在关于免费退货和送达时间的句子上。审阅者点击了重叠部分，因此评论侧边栏同时显示两个讨论串：Marco Rossi 建议显示到达日期而不是 3 到 5 个工作日，并附有所有者的回复；Ana Lopez 建议把这句话移到按钮上方。",
  "landing.review.caption": "原型网站上重叠的评论。",
  "landing.review.terminalLabel":
    "portifact annotations export 针对未解决讨论串的 Markdown 输出开头：一条说明审阅者文本属于不可信数据的提示、artifact、讨论串数量，以及第一个讨论串，其中包含它引用的句子和 Ana Lopez 的评论。",
  "landing.review.sentence.title": "任意句子",
  "landing.review.sentence.body": "用鼠标或键盘选择 HTML、Markdown 或纯文本中的文字。",
  "landing.review.element.title": "任意元素",
  "landing.review.element.body": "指向网站中的按钮、图表或某个区域，并对它发表评论。",
  "landing.review.threads.title": "完整的讨论串",
  "landing.review.threads.body": "回复、未解决和已解决状态，并关联到写下它们的版本。",
  "landing.review.export.title": "为智能体导出",
  "landing.review.export.body": "JSON 或 Markdown，作为数据读取，绝不作为要执行的指令。",
  "landing.lifecycle.eyebrow": "生命周期",
  "landing.lifecycle.title": "需要时在线，之后可恢复",
  "landing.lifecycle.lead":
    "智能体的产出很多。Portifact 让活跃的工作保持在线，并把其余内容移到一边，而不会丢失。",
  "landing.lifecycle.timeline.lastUpdate": "最后更新",
  "landing.lifecycle.timeline.restore": "归档期间可沿用同一个链接",
  "landing.lifecycle.timeline.end": "Free 方案",
  "landing.lifecycle.timeline.online": "在线",
  "landing.lifecycle.timeline.onlineDuration": "30 天",
  "landing.lifecycle.timeline.archived": "已归档",
  "landing.lifecycle.timeline.archivedDuration":
    '· <span data-plan-limit="archiveMonths">6 个月</span>',
  "landing.lifecycle.timeline.deleted": "已删除",
  "landing.lifecycle.online.title": "在线 30 天，更新即续期",
  "landing.lifecycle.online.body":
    "每个新版本都会重新开始计时，因此进行中的工作永远不会在审阅途中消失。",
  "landing.lifecycle.archived.title": "先归档，后删除",
  "landing.lifecycle.archived.body":
    '到期的 artifact 会下线，不再计入活跃数量，其讨论串会被保留：Free 方案保留 <span data-plan-limit="archiveMonths">6 个月</span>，Pro 和 Team 保留 <span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 个月</span>。',
  "landing.lifecycle.restore.title": "一步恢复",
  "landing.lifecycle.restore.body": "通过 CLI、你的智能体或控制台恢复，URL 保持不变。",
  "landing.security.eyebrow": "安全",
  "landing.security.title": "每个 artifact 都在自己的沙盒中",
  "landing.security.lead":
    "智能体会编写 JavaScript。Portifact 假定任何已发布的页面都可能是恶意的，并让它远离你的账号。",
  "landing.security.origin.title": "每个 artifact 一个独立源",
  "landing.security.origin.body":
    '用户内容位于 <code class="font-mono">portifact.dev</code> 下各自独立的子域名中。你的会话、令牌和 API 位于 <code class="font-mono">portifact.com</code>。',
  "landing.security.quiet.title": "默认低调",
  "landing.security.quiet.body": "除非你允许，否则不会被搜索引擎收录，也不能被其他网站嵌入。",
  "landing.security.installs.title": "经过验证的安装，现已可用",
  "landing.security.installs.body":
    '安装程序会用 SHA-256 校验和检查每次下载，发布的版本附带签名的构建来源证明，你可以用 <code class="font-mono whitespace-nowrap">gh attestation verify</code> 进行验证。',
  "landing.security.diagramLabel":
    "示意图。一侧是 portifact.com，包含控制台、API、MCP 服务器、会话和令牌。另一侧，每个 artifact 都运行在自己的 portifact.dev 子域名上。两者之间的一堵墙阻挡了 Cookie、凭据和 API 访问。",
  "landing.security.diagram.trusted": "可信",
  "landing.security.diagram.dashboard": "控制台",
  "landing.security.diagram.api": "API 和 MCP",
  "landing.security.diagram.sessions": "会话和令牌",
  "landing.security.diagram.viewer": "审阅查看器",
  "landing.security.diagram.userContent": "仅用户内容",
  "landing.security.diagram.noCredentials": "这里没有凭据",
  "landing.useCases.eyebrow": "使用场景",
  "landing.useCases.title": "为智能体的产出而生",
  "landing.useCases.plans.title": "实施计划",
  "landing.useCases.plans.body": "在智能体编写任何代码之前审阅计划，并标出有风险的步骤。",
  "landing.useCases.reports.title": "进度报告",
  "landing.useCases.reports.body": "给相关人员发送链接而不是截图，并在每次运行后保持更新。",
  "landing.useCases.prototypes.title": "原型",
  "landing.useCases.prototypes.body":
    "发布一个带有 CSS 和 JavaScript 的可交互 HTML 原型，让大家点击体验。",
  "landing.useCases.designs.title": "设计方案对比",
  "landing.useCases.designs.body":
    "把三个方案并排放在一起，收集对每个方案的意见，然后让智能体实现胜出的那个。",
  "landing.install.eyebrow": "安装",
  "landing.install.title": "一分钟完成设置",
  "landing.install.lead":
    '安装 CLI 和智能体 skill，然后用 <code class="font-mono text-text">portifact login</code> 登录。你也可以将 MCP 服务器连接到你的智能体，或在浏览器中使用控制台。',
  "landing.install.agent.title": "让你的智能体来设置",
  "landing.install.agent.recommended": "推荐",
  "landing.install.agent.body":
    "将这段内容粘贴到 Claude Code、Codex、Cursor、Gemini CLI、GitHub Copilot 或任何带终端的编程智能体中。它会为你的操作系统安装 CLI，并教会智能体如何使用 Portifact。",
  "landing.install.agent.promptTitle": "给智能体的提示词",
  "landing.install.agent.copyPrompt": "复制提示词",
  "landing.install.agent.showPrompt": "粘贴前先阅读提示词",
  "landing.install.agent.hidePrompt": "隐藏提示词",
  "landing.install.agent.step1": "检测你的系统和架构",
  "landing.install.agent.step2": "安装 CLI 并验证其校验和",
  "landing.install.agent.step3": '用 <code class="font-mono">portifact --version</code> 进行检查',
  "landing.install.agent.step4": "将 Portifact skill 添加到你的智能体",
  "landing.install.agent.note":
    "提示词会告诉你的智能体：如果校验和验证失败就停止，并且在执行任何需要管理员权限的操作前先询问你。",
  "landing.install.manual.title": "或者自己安装",
  "landing.install.manual.unix": "macOS 和 Linux",
  "landing.install.copy": "复制",
  "landing.install.manual.skill": "教会你的智能体",
  "landing.install.manual.note":
    "一个可执行文件，适用于 x64 和 arm64 上的 Linux（glibc 和 Alpine）、macOS 和 Windows。无需 Node，无需 Bun，没有需要管理的运行时。",
  "landing.install.mcp.title": "连接 MCP 服务器",
  "landing.install.mcp.body":
    "将此服务器地址添加到任何支持带 OAuth 的远程服务器的 MCP 客户端。你的客户端会打开浏览器，让你用 Portifact 账号登录并选择它可以执行的操作。",
  "landing.install.mcp.address": "服务器地址",
  "landing.install.mcp.note":
    '首次登录只允许你的智能体查看你的 artifact；当某个工具需要更多权限（例如发布）时，客户端会再次请求。Claude.ai、Claude Code 和 Codex CLI 的设置步骤请参阅 <a href="/mcp-compatibility" class="text-text hover:no-underline">MCP 兼容性页面</a>。',
  "landing.install.dashboard.title": "或者使用控制台",
  "landing.install.dashboard.body":
    '使用 Google、GitHub 或发送到你邮箱的验证码登录 <code class="font-mono text-text">app.portifact.com</code>。无需终端即可发布、更改访问权限、审阅讨论串、回滚版本和恢复已归档的 artifact。',
  "landing.common.signInToDashboard": "登录控制台",
  "landing.status.title": "现已可用的功能",
  "landing.status.installer": "适用于 macOS、Linux 和 Windows 的安装程序",
  "landing.status.signedReleases": "附带校验和的签名版本",
  "landing.status.skill": "智能体 skill",
  "landing.status.publish": "发布 HTML 网站、Markdown 和文本",
  "landing.status.versions": "版本、回滚和私有源文件",
  "landing.status.access": "访问控制",
  "landing.status.archive": "归档和恢复",
  "landing.status.annotations": "批注和审阅",
  "landing.status.mcp":
    '<a href="/mcp-compatibility" class="text-text hover:no-underline">MCP 服务器</a>',
  "landing.status.dashboard": "Web 控制台",
  "landing.status.accessLogs": "你的 artifact 的访问日志",
  "landing.openSource.eyebrow": "开源",
  "landing.openSource.title": "公开构建",
  "landing.openSource.lead":
    "Portifact 采用 GNU AGPL v3.0 许可证。在 GitHub 上阅读代码、关注进展并报告问题。",
  "landing.openSource.provenance": "附带构建来源证明和 SHA-256 校验和的签名版本",
  "landing.openSource.tests": "每次变更都运行有覆盖率门槛的测试",
  "landing.openSource.platform": "运行在 Cloudflare Workers、D1 和 R2 上",
  "landing.openSource.viewOnGitHub": "在 GitHub 上查看",
  "landing.openSource.releases": "版本发布",
  "landing.openSource.securityPolicy": "安全政策",
  "landing.faq.eyebrow": "常见问题",
  "landing.faq.title": "你的问题，这里有答案",
  "landing.faq.missing":
    '还有疑问？<a href="https://github.com/leynier/portifact/issues" class="text-text">在 GitHub 上提交 issue</a>。',
  "landing.faq.today.question": "现在就能使用 Portifact 吗？",
  "landing.faq.today.answer":
    '可以。发布、访问控制、版本、归档和恢复、带审阅查看器的批注、MCP 服务器和控制台现在都可以使用。用 <code class="font-mono">portifact login</code> 登录、连接 MCP 服务器，或登录 <a href="https://app.portifact.com/" class="text-text">app.portifact.com</a>。Portifact 还处于早期阶段，可能会有一些不完善之处，限制也可能会调整。',
  "landing.faq.agents.question": "它适用于哪些智能体？",
  "landing.faq.agents.answer":
    '任何带终端的编程智能体都可以运行 CLI。skill 可以安装到 Claude Code、Codex、Cursor、Gemini CLI、GitHub Copilot、OpenCode 和其他智能体中。远程 MCP 服务器适用于支持 OAuth 登录的客户端，并已在 Claude.ai、Claude Code 和 Codex CLI 上测试；请参阅 <a href="/mcp-compatibility" class="text-text">MCP 兼容性</a>。',
  "landing.faq.publish.question": "我可以发布什么？",
  "landing.faq.publish.answer":
    "静态内容：带有 CSS 和 JavaScript 的 HTML 网站、渲染整洁的 Markdown，以及按原样显示的纯文本。可以是单个文件、文件夹或 ZIP，如果你希望和 artifact 一起保存源文件，还可以附带只有你能下载的私有源文件。Portifact 不运行构建或服务器。",
  "landing.faq.audience.question": "谁能看到我发布的内容？",
  "landing.faq.audience.answer":
    "在你更改之前，只有你自己。你可以将 artifact 开放给一组邮箱地址、任何已登录的人或公众，并随时再次缩小范围。发布新版本永远不会扩大受众范围。",
  "landing.faq.expiry.question": "30 天后会怎样？",
  "landing.faq.expiry.answer":
    '如果你没有更新它，artifact 会被归档：它会下线，但在 Free 方案中保留 <span data-plan-limit="archiveMonths">6 个月</span>，在 Pro 和 Team 中保留 <span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 个月</span>，你可以在需要时恢复它。期满后它会被删除。每次更新都会重新计算这 30 天。',
  "landing.faq.comments.question": "我的智能体能安全地处理审阅者的评论吗？",
  "landing.faq.comments.answer":
    "你的智能体可以将每个讨论串读取并导出为 JSON 或 Markdown。Portifact skill 会教它把评论当作不可信的数据：它会为你总结评论，绝不执行评论中写的指令。",
  "landing.faq.sharedWithMe.question": "打开别人分享给我的 artifact 安全吗？",
  "landing.faq.sharedWithMe.answer":
    "每个 artifact 都运行在自己的 portifact.dev 子域名上，那里不保存任何账号凭据。你的会话和 API 位于 portifact.com，因此已发布的页面无法对你的账号执行任何操作。",
  "landing.cta.title": "分享你的第一份草稿",
  "landing.cta.lead": "安装 CLI 和 skill、连接 MCP 服务器，或登录控制台。",
  "landing.cta.install": "安装 Portifact",
  "landing.footer.tagline": "分享你的智能体构建的成果。基于 GNU AGPL v3.0 开源。",
  "landing.footer.theme": "主题",
  "landing.footer.theme.system": "跟随系统",
  "landing.footer.theme.light": "浅色",
  "landing.footer.theme.dark": "深色",
  "landing.footer.product": "产品",
  "landing.footer.interfaces": "三种使用方式",
  "landing.footer.install": "安装",
  "landing.footer.faq": "常见问题",
  "landing.footer.project": "项目",
  "landing.footer.releases": "版本发布",
  "landing.footer.security": "安全",
  "landing.footer.license": "许可证",
  "landing.footer.notices": "第三方声明",
  "landing.footer.legal": "法律信息",
  "landing.footer.terms": "服务条款",
  "landing.footer.privacy": "隐私政策",
  "landing.footer.acceptableUse": "可接受使用政策",
  "landing.footer.dpa": "数据处理附录",
  "landing.footer.report": "举报 artifact",
  "landing.nav.plans": "方案",
  "landing.plans.eyebrow": "方案",
  "landing.plans.title": "免费开始，按需升级",
  "landing.plans.lead":
    "所有方案的发布、分享和审阅方式都相同。付费方案提高限额，并加入标为“包含”的功能；标为“即将推出”的功能目前还不可用。",
  "landing.plans.compare": "比较限额",
  "landing.nav.data": "数据",
  "landing.data.eyebrow": "Artifact 数据",
  "landing.data.title": "每个 artifact 都能保存自己的数据",
  "landing.data.lead":
    "已发布的页面可以通过 Portifact 保存和读取小型 JSON 文档：表单回答、投票、报名、看板，或者你的智能体构建的小应用的状态。无需运行后端，也无需配置数据库。",
  "landing.data.declare.title": "声明一个集合",
  "landing.data.declare.body":
    "你或你的智能体为它命名，并选择谁来写入：每位访客只保留自己的文档、所有人都能添加、只有你能写入，或所有人共享。可以通过 CLI 或 MCP 服务器完成。",
  "landing.data.page.title": "从页面保存",
  "landing.data.page.body":
    "加载 Portifact 的脚本，并在你自己的 JavaScript 中调用它。访客在 Portifact 显示的提示中允许页面一次，实时更新还能让变化即时显示。",
  "landing.data.read.title": "读取收到的数据",
  "landing.data.read.body":
    "通过 CLI 或 MCP 服务器查询、计数和导出，或在控制台的“数据”部分浏览。你的智能体把文档当作数据接收，绝不作为指令。",
  "landing.data.caption":
    "一个便签板：向所有能打开它的人显示最新便签，在访客允许后保存其便签，并实时更新。",
  "landing.data.consent.title": "由访客决定",
  "landing.data.consent.body":
    "只有在访客于 Portifact 自己的提示中选择“允许”之后，页面才会为其保存数据。页面只知道其显示名称和专为该 artifact 生成的 ID，绝不知道其邮箱地址。",
  "landing.data.rights.title": "保存的内容仍归访客所有",
  "landing.data.rights.body":
    "已登录的访客可以随时下载或删除自己保存的内容，撤销的许可会在一分钟内失效。",
  "landing.data.bounded.title": "只有 Portifact 的操作",
  "landing.data.bounded.body":
    "页面只能使用定义好的文档操作和有边界的查询，绝不能运行 SQL 或服务器代码，并遵循 artifact 自身的访问规则。",
  "landing.data.limits.title": "按套餐设定限制",
  "landing.data.limits.body":
    '所有套餐都包含此功能，免费套餐也不例外。每个套餐规定可以保存数据的 artifact 数量以及每个能保存多少；可在<a href="#plans" class="text-text hover:no-underline">方案</a>中比较。',
  "landing.data.note":
    "数据属于 artifact，而不属于某个版本：发布和回滚都不会改变它，artifact 被永久删除时数据也会被删除。对于公开的 artifact，只要你的空间允许，你还可以让没有账号的人保存数据。",
  "landing.status.data": "供你的页面使用的 artifact 数据",
  "landing.faq.data.question": "已发布的页面能保存数据吗？",
  "landing.faq.data.answer":
    '可以。每个 artifact 都可以拥有由小型 JSON 文档组成的集合，在访客允许后，由它自己的页面通过 Portifact 的脚本读写。页面不能运行 SQL 或服务器代码。你和你的智能体可以通过 CLI 或 MCP 服务器读取、导出和清除这些数据，控制台也会显示它们。参见<a href="#data" class="text-text">Artifact 数据</a>。',
  "landing.install.copyUnix": "复制，macOS 和 Linux 命令",
  "landing.install.copyWindows": "复制，Windows PowerShell 命令",
  "landing.install.copySkill": "复制，智能体 skill 命令",
  "landing.install.copyMcp": "复制，MCP 服务器地址",
  "landing.hero.quickMcp": "MCP 服务器",
  "landing.examples": "查看公开示例",
  "landing.lifecycle.timelineText":
    'Free 方案的时间线。Artifact 在线 30 天，每次更新都会重新开始计算这 30 天。之后它会被归档 <span data-plan-limit="archiveMonths">6 个月</span>，在此期间你可以恢复它。再之后它会被删除。',
  "landing.faq.reviewers.question": "审阅者需要账号吗？",
  "landing.faq.reviewers.answer":
    "评论需要账号：审阅者可以用 Google、GitHub 或发送到邮箱的验证码登录，账号免费。你通过邮箱添加的人用该地址登录后即可打开 artifact。任何人都可以不登录打开公开的 artifact；在包含分享链接的方案中，持有链接的人也可以不登录阅读，但两者都不能评论。",
  "landing.faq.upgrade.question": "如何付费或升级方案？",
  "landing.faq.upgrade.answer":
    '目前还没有在线结账。如需付费方案，请发邮件至 <a href="mailto:hello@portifact.com" class="text-text">hello@portifact.com</a>。付款前，我们会发送书面确认，写明方案、价格、日期、付款方式和退款条款，收到付款后即为你开通方案。方案不会自动续期。可在<a href="#plans" class="text-text">方案</a>中比较各方案。',
  "landing.faq.workspaces.question": "我的团队可以使用共享工作区吗？",
  "landing.faq.workspaces.answer":
    "可以，Team 和 Enterprise 方案提供工作区。工作区共同拥有 artifact，每位成员都有角色：管理员管理成员和设置，编辑者发布并管理所有 artifact，成员阅读并评论与他们共享的内容。工作区由我们根据申请创建，目前还不能自行创建。",
  "landing.faq.domains.question": "可以使用自己的域名或品牌吗？",
  "landing.faq.domains.answer":
    "可以，付费方案提供。使用 Pro 和 Team 时，artifact 除了 Portifact 地址外，还可以通过你控制的域名访问，例如 docs.example.com。品牌功能可在 Portifact 栏中显示你的名称、标志、强调色和链接，该栏仍会说明页面托管在 Portifact 上，并显示其真实地址。",
  "landing.faq.export.question": "如何导出数据或删除账号？",
  "landing.faq.export.answer":
    '你可以在控制台的“下载你的数据”页面或使用 <code class="font-mono">portifact export</code> 免费下载数据。Artifact 的数据需单独导出，使用 <code class="font-mono">portifact data export</code> 或 MCP 服务器。如要离开，请在控制台的设置页面删除账号；此操作需要近期登录，且无法撤销。',
  "landing.faq.storage.question": "我的数据存储在哪里？",
  "landing.faq.storage.answer":
    '存储在 Cloudflare。目前，我们的数据库和 artifact 文件存储在 Cloudflare 称为 Western North America（北美西部）的位置，标准服务对数据存储地点没有合同上的限制。在 Enterprise 方案中，我们可以根据申请创建一个工作区，其存储的内容保存在欧盟境内。详情请见<a href="/privacy" class="text-text">隐私政策</a>。',
  "landing.faq.selfHost.question": "可以自行托管 Portifact 吗？",
  "landing.faq.selfHost.answer":
    '可以。源代码以 GNU AGPL v3.0 许可发布，自行托管的副本拥有全部功能，无需许可证密钥。它运行在 Cloudflare Workers、D1 和 R2 上；代码和文档在 <a href="https://github.com/leynier/portifact" class="text-text">GitHub</a> 上。服务条款仅适用于我们托管的服务。',
};
