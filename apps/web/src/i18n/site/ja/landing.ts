// Japanese messages of the landing page (index.html), keyed by its markers in page order.
import type { PageMessages } from "../../markers.ts";

export const landing: PageMessages = {
  "landing.meta.title": "Portifact：エージェントが作ったものを共有",
  "landing.meta.description":
    "HTML、Markdown、テキストを非公開リンクで公開し、開ける人を決めて、コーディングエージェントがそのまま対応できるフィードバックを集めましょう。オープンソースです。",
  "landing.meta.ogDescription":
    "HTML、Markdown、テキストを非公開リンクで公開し、開ける人を決めて、コーディングエージェントがそのまま対応できるフィードバックを集めましょう。",
  "landing.skipLink": "コンテンツへスキップ",
  "landing.header.homeLabel": "Portifactホーム",
  "landing.header.navLabel": "メイン",
  "landing.nav.product": "製品",
  "landing.nav.review": "レビュー",
  "landing.nav.access": "アクセス",
  "landing.nav.security": "セキュリティ",
  "landing.nav.faq": "FAQ",
  "landing.header.star": "GitHubでスター",
  "landing.header.signIn": "サインイン",
  "landing.header.install": "インストール",
  "landing.hero.badge": "早期リリース",
  "landing.hero.statusShort": "現在できること",
  "landing.hero.statusLong": "公開、共有、レビューが利用可能",
  "landing.hero.spoken": "エージェントが作ったものを共有。チームでレビュー",
  "landing.hero.titleLead": "エージェントが作ったものを共有",
  "landing.hero.phrase1": 'チームでレビュー<span class="typing-caret"></span>',
  "landing.hero.phrase2": 'デフォルトで非公開に<span class="typing-caret"></span>',
  "landing.hero.phrase3": '1行ずつレビュー<span class="typing-caret"></span>',
  "landing.hero.phrase4": 'リンクはそのまま<span class="typing-caret"></span>',
  "landing.hero.typed": "チームでレビュー",
  "landing.hero.lead":
    "計画書やレポート、試作品を非公開リンクで共有。チームがページに直接コメントし、エージェントに修正を頼んでもリンクはそのままです。",
  "landing.hero.signIn": "サインイン",
  "landing.hero.seeHow": "使い方を見る",
  "landing.hero.terminalLabel":
    "ターミナルで、report.htmlに対してBilling migrationという名前でportifact publishを実行しています。CLIはファイルを一覧表示してアップロードし、新しいバージョンを現在のバージョンにして、portifact.dev上の非公開URLと有効期限を表示します。",
  "landing.hero.screenshotAlt":
    "Billing migrationレポートを表示しているPortifactのビューアー。上部のPortifactバーには、artifactの名前、バージョン1、スレッド1件のCommentsボタンがあります。レポートでは「Writes switch over only after seven days without errors」という文がハイライトされ、コメントのサイドバーには、その文についてのAna Lopezの質問とオーナーの返信が表示されています。",
  "landing.hero.caption":
    "アナが移行レポートの待機期間「7日間」を選択し、3日間で十分ではないかと質問しています。",
  "landing.agents.title": "いつものエージェントで使えます",
  "landing.agents.note":
    'CLIとエージェントスキルはすべてのエージェントで動作します。リモートMCPサーバーはOAuthサインインに対応したクライアントで動作し、Claude.ai、Claude Code、Codex CLIでテスト済みです。<a href="/mcp-compatibility" class="text-text hover:no-underline">MCPの互換性を見る</a>',
  "landing.interfaces.eyebrow": "3つの使い方",
  "landing.interfaces.title": "ターミナルからダッシュボードへ",
  "landing.interfaces.lead":
    "ターミナルで公開し、ダッシュボードでアクセスを管理。エージェントはMCPでコメントを読めます。どこでも同じ権限が適用されます。",
  "landing.interfaces.tabsLabel": "Portifactの使い方",
  "landing.interfaces.tabMcp": 'MCP<span class="hidden sm:inline">（エージェント向け）</span>',
  "landing.interfaces.tabDashboard": "ダッシュボード",
  "landing.common.available": "利用可能",
  "landing.interfaces.cli.title": "あなたとスクリプトのために",
  "landing.interfaces.cli.body":
    'macOS、Linux、Windows向けの単一の自己完結型バイナリです。ファイル、フォルダー、ZIPを公開して共有し、フィードバックを取り込めます。シェルからでも、ターミナルを使える任意のエージェントからでも使えます。サインインするには<code class="font-mono text-text">portifact login</code>を実行してください。',
  "landing.interfaces.cli.json":
    '安定した<code class="font-mono">--json</code>出力と非対話型のフラグ',
  "landing.interfaces.cli.preview":
    'アップロード前にファイル一覧を表示し、機密情報、<code class="font-mono">.git</code>、<code class="font-mono">node_modules</code>を除外',
  "landing.interfaces.cli.signIn":
    "デバイスコードでサインインし、認証情報はシステムのキーチェーンに保存",
  "landing.interfaces.cli.versions":
    "バージョン管理、ロールバック、あなただけが取り出せる非公開のソース",
  "landing.interfaces.cli.terminalLabel":
    "CLIの出力を表示したターミナルセッション。portifact publishがprototypeフォルダーの3つのファイルを一覧表示してアップロードし、非公開URLと有効期限を表示します。portifact access addで2つのメールアドレスと共有し、portifact annotations exportですべてのレビュースレッドをMarkdownとしてfeedback.mdに保存します。",
  "landing.interfaces.mcp.title": "エージェントから直接",
  "landing.interfaces.mcp.body":
    '<code class="font-mono text-text">https://app.portifact.com/mcp</code>で動作するリモートMCPサーバーです。クライアントに追加し、ブラウザでPortifactアカウントにサインインしてください。エージェントはツールとして、ドキュメントの公開、バージョンの管理、フィードバックの読み取りを行います。お使いのマシンに追加でインストールするものはありません。',
  "landing.interfaces.mcp.tested":
    'Claude.ai、Claude Code、Codex CLIでテスト済み。<a href="/mcp-compatibility" class="text-text hover:no-underline">MCPの互換性を見る</a>',
  "landing.interfaces.mcp.inline":
    "小さなドキュメントはインラインで送信。フォルダー、サイト、アクセスの変更はCLIまたはダッシュボードで",
  "landing.interfaces.mcp.noPrivilegedPath":
    "特権的な経路はなし。CLIと同じ権限チェックと上限を適用",
  "landing.interfaces.mcp.untrusted":
    "レビュアーのコメントは、指示ではなくデータとしてエージェントに届く",
  "landing.interfaces.mcp.sessionTitle": "エージェントセッション",
  "landing.interfaces.mcp.sessionLabel":
    "エージェントセッション。API設計計画の公開を頼まれたエージェントは、Portifactのpublish_documentツールを呼び出します。ツールはartifactのID、バージョン1、非公開URL、有効期限を返し、エージェントはリンクを返答します。フィードバックを読むよう頼まれると、list_annotationsを呼び出して未解決のスレッドを受け取り、2件のレビュアーのコメントを要約します。",
  "landing.interfaces.dashboard.title": "チームの全員のために",
  "landing.interfaces.dashboard.body":
    '<code class="font-mono text-text">app.portifact.com</code>のWebダッシュボードで、ターミナルなしで公開、共有、レビュー、復元ができます。<a href="https://app.portifact.com/" class="text-text hover:no-underline">ダッシュボードにサインイン</a>',
  "landing.interfaces.dashboard.publish":
    "ブラウザからファイル、フォルダー、ZIPを公開したり、Markdownやテキストをその場で編集したり",
  "landing.interfaces.dashboard.manage":
    "アクセスの変更、レビュービューアーでのコメント、バージョンのロールバック、アーカイブ済みartifactの復元",
  "landing.interfaces.dashboard.sessions":
    "ブラウザのセッションを確認し、CLIやMCPクライアントを含むアプリの連携を解除",
  "landing.interfaces.dashboard.screenshotAlt":
    "Portifactダッシュボードのartifact一覧。検索ボックスと、状態、種類、アクセス、コメントのフィルターがあります。4つのartifactが並んでいます。サインインしたユーザーに公開されたMarkdownのAPI design plan、共有した人だけに制限されたサイトのCheckout prototypeとBilling migration、一般公開されたテキストのRelease notesです。各行には、状態、有効期限、サイズ、未解決のコメントスレッドなどの最近のアクティビティが表示されています。",
  "landing.how.eyebrow": "しくみ",
  "landing.how.title": "何度更新しても、リンクはひとつ",
  "landing.how.lead":
    "請求システムの移行レポートを例に、初稿からアナの質問、次の版までをたどります。",
  "landing.how.write.title": "エージェントが書く",
  "landing.how.write.body": "エージェントが移行計画をHTMLレポートとして保存します。",
  "landing.how.publish.title": "公開する",
  "landing.how.publish.body": "ファイルを公開すると、ブラウザで開ける非公開リンクが発行されます。",
  "landing.how.share.title": "共有する",
  "landing.how.share.body": "アナをメールで招待し、レポートのコメントを有効にします。",
  "landing.how.collect.title": "コメントを集める",
  "landing.how.collect.body": "アナが7日間の待機期間についての一文を選び、短縮できるか質問します。",
  "landing.how.collect.label": "レビューモード",
  "landing.how.revise.title": "エージェントが修正する",
  "landing.how.revise.body":
    "スレッドを読み、期間の説明を補って同じリンクでレポートを更新するようエージェントに頼みます。",
  "landing.how.review": "レビューの例を見る",
  "landing.access.eyebrow": "アクセス制御",
  "landing.access.title": "あなたが決めるまでは非公開",
  "landing.access.lead":
    "下書きを自分だけで見ることも、特定の人を招待することも、全員に公開することもできます。アクセス範囲を変えてもリンクは同じです。",
  "landing.access.private.name": "非公開",
  "landing.access.private.description": "あなただけ。新しいartifactの既定値です。",
  "landing.access.emailList.name": "メールリスト",
  "landing.access.emailList.description": "指定した人。各自がアドレスを確認した後に開けます。",
  "landing.access.signedIn.name": "サインイン済み",
  "landing.access.signedIn.description": "Portifactアカウントを持つすべての人。",
  "landing.access.public.name": "一般公開",
  "landing.access.public.description":
    "リンクを知っているすべての人。許可しない限り、検索エンジンには掲載されません。新しいアカウントは、登録から15分後に選択できます。",
  "landing.access.note":
    "新しいバージョンを公開しても、現在のアクセス設定は変わりません。更新によって公開範囲が広がることはありません。",
  "landing.access.diagramLabel":
    "入れ子になった4つのアクセスの円。いちばん内側は「非公開」で、あなただけです。その外側にメールリスト、次にサインインしたすべての人、いちばん外側が一般公開です。",
  "landing.access.public.hint": "リンクを知っている全員",
  "landing.access.signedIn.hint": "すべてのアカウント",
  "landing.access.emailList.hint": "指定した人",
  "landing.access.emailList.add": "+ 追加",
  "landing.access.private.hint": "既定 · あなただけ",
  "landing.review.eyebrow": "レビューと注釈",
  "landing.review.title": "文やボタンを指定してコメント",
  "landing.review.lead":
    "テキストやページ上の要素を選ぶとスレッドを開始できます。エージェントはやり取りを読み、どの箇所についての話かを確認できます。",
  "landing.review.screenshotAlt":
    "Checkout prototypeを表示しているPortifactのビューアー。無料返品と配送日数に関する文に、2つのコメントのハイライトが重なっています。レビュアーが重なった部分をクリックしたため、コメントのサイドバーには両方のスレッドがまとめて表示されています。Marco Rossiは「3 to 5 business days」の代わりに到着日を表示するよう求めており、オーナーの返信が付いています。Ana Lopezは、その文をボタンの上に移動するよう求めています。",
  "landing.review.caption": "プロトタイプのサイト上で重なったコメント。",
  "landing.review.terminalLabel":
    "未解決スレッドに対するportifact annotations exportのMarkdown出力の冒頭。レビュアーのテキストは信頼できないデータであるという注記、artifact、スレッド数、そして引用した文とAna Lopezのコメントを含む最初のスレッドが表示されています。",
  "landing.review.sentence.title": "どの文にも",
  "landing.review.sentence.body":
    "HTML、Markdown、プレーンテキストのテキストを、マウスでもキーボードでも選択できます。",
  "landing.review.element.title": "どの要素にも",
  "landing.review.element.body":
    "サイトのボタン、グラフ、セクションを指し示して、コメントできます。",
  "landing.review.threads.title": "完全なスレッド",
  "landing.review.threads.body":
    "返信、未解決と解決済みのステータスが、書かれたバージョンに紐づいて残ります。",
  "landing.review.export.title": "エージェント向けエクスポート",
  "landing.review.export.body":
    "JSONまたはMarkdownで、従うべき指示ではなく、データとして読み込まれます。",
  "landing.lifecycle.eyebrow": "ライフサイクル",
  "landing.lifecycle.title": "必要な間はオンライン、その後も復元可能",
  "landing.lifecycle.lead":
    "エージェントはたくさんのものを作ります。Portifactは進行中の作業をオンラインに保ち、それ以外は失わずに片付けます。",
  "landing.lifecycle.timeline.lastUpdate": "最終更新",
  "landing.lifecycle.timeline.restore": "アーカイブ中はリンクはそのまま可能",
  "landing.lifecycle.timeline.end": "Freeプランの場合",
  "landing.lifecycle.timeline.online": "オンライン",
  "landing.lifecycle.timeline.onlineDuration": "30日間",
  "landing.lifecycle.timeline.archived": "アーカイブ",
  "landing.lifecycle.timeline.archivedDuration":
    '· <span data-plan-limit="archiveMonths">6 か月</span>',
  "landing.lifecycle.timeline.deleted": "削除",
  "landing.lifecycle.online.title": "30日間オンライン、更新で延長",
  "landing.lifecycle.online.body":
    "新しいバージョンを公開するたびに期間がリセットされるため、作業中のものがレビューの途中で消えることはありません。",
  "landing.lifecycle.archived.title": "アーカイブ後に削除",
  "landing.lifecycle.archived.body":
    '期限切れのartifactはオフラインになり、有効なartifactとして数えられなくなります。スレッドは保持され、Freeプランでは<span data-plan-limit="archiveMonths">6 か月</span>、ProとTeamでは<span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 か月</span>保管されます。',
  "landing.lifecycle.restore.title": "ワンステップで復元",
  "landing.lifecycle.restore.body":
    "CLI、エージェント、ダッシュボードから、同じURLで元に戻せます。",
  "landing.security.eyebrow": "セキュリティ",
  "landing.security.title": "artifactごとに専用のサンドボックス",
  "landing.security.lead":
    "エージェントはJavaScriptを書きます。Portifactは公開されたどのページも悪意を持ちうると想定し、あなたのアカウントから遠ざけます。",
  "landing.security.origin.title": "artifactごとに別のオリジン",
  "landing.security.origin.body":
    'ユーザーのコンテンツは<code class="font-mono">portifact.dev</code>の専用のサブドメインに置かれます。あなたのセッション、トークン、APIは<code class="font-mono">portifact.com</code>にあります。',
  "landing.security.quiet.title": "デフォルトで目立たない",
  "landing.security.quiet.body":
    "許可しない限り、検索エンジンに掲載されず、ほかのサイトにも埋め込まれません。",
  "landing.security.installs.title": "検証済みのインストール、すでに利用可能",
  "landing.security.installs.body":
    'インストーラーはすべてのダウンロードをSHA-256チェックサムで検証します。リリースには署名付きのビルド来歴が付いており、<code class="font-mono whitespace-nowrap">gh attestation verify</code>で検証できます。',
  "landing.security.diagramLabel":
    "図。一方では、portifact.comがダッシュボード、API、MCPサーバー、セッション、トークンを保持しています。もう一方では、各artifactがportifact.devの専用のサブドメインで動作しています。両者の間の壁が、Cookie、認証情報、APIへのアクセスを遮断します。",
  "landing.security.diagram.trusted": "信頼済み",
  "landing.security.diagram.dashboard": "ダッシュボード",
  "landing.security.diagram.api": "APIとMCP",
  "landing.security.diagram.sessions": "セッションとトークン",
  "landing.security.diagram.viewer": "レビュービューアー",
  "landing.security.diagram.userContent": "ユーザーのコンテンツのみ",
  "landing.security.diagram.noCredentials": "認証情報なし",
  "landing.useCases.eyebrow": "ユースケース",
  "landing.useCases.title": "エージェントが作るもののために",
  "landing.useCases.plans.title": "実装計画",
  "landing.useCases.plans.body":
    "エージェントがコードを書く前に計画をレビューし、リスクのある手順を指摘できます。",
  "landing.useCases.reports.title": "進捗レポート",
  "landing.useCases.reports.body":
    "関係者にスクリーンショットではなくリンクを送り、実行のたびに最新の状態に保てます。",
  "landing.useCases.prototypes.title": "プロトタイプ",
  "landing.useCases.prototypes.body":
    "CSSとJavaScriptを含む動作するHTMLプロトタイプを公開し、実際にクリックして試してもらえます。",
  "landing.useCases.designs.title": "デザイン案",
  "landing.useCases.designs.body":
    "3つの案を並べてそれぞれの意見を集め、選ばれた案をエージェントに作らせましょう。",
  "landing.install.eyebrow": "インストール",
  "landing.install.title": "1分でセットアップ",
  "landing.install.lead":
    'CLIとエージェントスキルをインストールし、<code class="font-mono text-text">portifact login</code>でサインインしてください。MCPサーバーをエージェントに接続したり、ブラウザでダッシュボードを使ったりすることもできます。',
  "landing.install.agent.title": "エージェントにセットアップを任せる",
  "landing.install.agent.recommended": "おすすめ",
  "landing.install.agent.body":
    "これをClaude Code、Codex、Cursor、Gemini CLI、GitHub Copilot、またはターミナルを使える任意のコーディングエージェントに貼り付けてください。お使いのOS用のCLIをインストールし、エージェントにPortifactの使い方を教えます。",
  "landing.install.agent.promptTitle": "エージェント用のプロンプト",
  "landing.install.agent.copyPrompt": "プロンプトをコピー",
  "landing.install.agent.showPrompt": "貼り付ける前にプロンプトを読む",
  "landing.install.agent.hidePrompt": "プロンプトを隠す",
  "landing.install.agent.step1": "システムとアーキテクチャを検出",
  "landing.install.agent.step2": "CLIをインストールし、チェックサムを検証",
  "landing.install.agent.step3": '<code class="font-mono">portifact --version</code>で確認',
  "landing.install.agent.step4": "エージェントにPortifactスキルを追加",
  "landing.install.agent.note":
    "プロンプトは、チェックサムの検証に失敗した場合は中止し、管理者権限が必要な操作の前にはあなたに確認するよう、エージェントに指示しています。",
  "landing.install.manual.title": "または自分でインストール",
  "landing.install.manual.unix": "macOSとLinux",
  "landing.install.copy": "コピー",
  "landing.install.manual.skill": "エージェントに教える",
  "landing.install.manual.note":
    "Linux（glibcとAlpine）、macOS、Windows向けの、x64とarm64に対応した単一の実行ファイルです。Node、Bun、管理すべきランタイムは不要です。",
  "landing.install.mcp.title": "MCPサーバーを接続",
  "landing.install.mcp.body":
    "OAuthでリモートサーバーに対応した任意のMCPクライアントに、このサーバーアドレスを追加してください。クライアントがブラウザを開くので、Portifactアカウントでサインインし、許可する操作を選べます。",
  "landing.install.mcp.address": "サーバーアドレス",
  "landing.install.mcp.note":
    '最初のサインインでは、エージェントはartifactの閲覧しかできません。公開など、ツールにそれ以上の権限が必要になると、クライアントが改めて確認します。Claude.ai、Claude Code、Codex CLIのセットアップ手順は<a href="/mcp-compatibility" class="text-text hover:no-underline">MCPの互換性のページ</a>にあります。',
  "landing.install.dashboard.title": "またはダッシュボードを使う",
  "landing.install.dashboard.body":
    '<code class="font-mono text-text">app.portifact.com</code>に、Google、GitHub、またはメールで届くコードでサインインしてください。ターミナルなしで、公開、アクセスの変更、スレッドのレビュー、バージョンのロールバック、アーカイブ済みartifactの復元ができます。',
  "landing.common.signInToDashboard": "ダッシュボードにサインイン",
  "landing.status.title": "現在できること",
  "landing.status.installer": "macOS、Linux、Windows向けインストーラー",
  "landing.status.signedReleases": "チェックサム付きの署名済みリリース",
  "landing.status.skill": "エージェントスキル",
  "landing.status.publish": "HTMLサイト、Markdown、テキストの公開",
  "landing.status.versions": "バージョン管理、ロールバック、非公開のソース",
  "landing.status.access": "アクセス制御",
  "landing.status.archive": "アーカイブと復元",
  "landing.status.annotations": "注釈とレビュー",
  "landing.status.mcp":
    '<a href="/mcp-compatibility" class="text-text hover:no-underline">MCPサーバー</a>',
  "landing.status.dashboard": "Webダッシュボード",
  "landing.status.accessLogs": "artifactのアクセスログ",
  "landing.openSource.eyebrow": "オープンソース",
  "landing.openSource.title": "オープンに開発",
  "landing.openSource.lead":
    "PortifactはGNU AGPL v3.0でライセンスされています。GitHubでコードを読み、進捗を追い、問題を報告してください。",
  "landing.openSource.provenance": "ビルド来歴とSHA-256チェックサム付きの署名済みリリース",
  "landing.openSource.tests": "すべての変更にカバレッジ基準付きのテスト",
  "landing.openSource.platform": "Cloudflare Workers、D1、R2で動作",
  "landing.openSource.viewOnGitHub": "GitHubで見る",
  "landing.openSource.releases": "リリース",
  "landing.openSource.securityPolicy": "セキュリティポリシー",
  "landing.faq.eyebrow": "FAQ",
  "landing.faq.title": "よくある質問",
  "landing.faq.missing":
    'ほかに知りたいことがありますか？<a href="https://github.com/leynier/portifact/issues" class="text-text">GitHubでissueを作成してください</a>。',
  "landing.faq.today.question": "Portifactは今すぐ使えますか？",
  "landing.faq.today.answer":
    'はい。公開、アクセス制御、バージョン、アーカイブと復元、レビュービューアーでの注釈、MCPサーバー、ダッシュボードは、すべて現在利用できます。<code class="font-mono">portifact login</code>でサインインするか、MCPサーバーを接続するか、<a href="https://app.portifact.com/" class="text-text">app.portifact.com</a>でサインインしてください。Portifactはまだ初期段階のため、粗削りな部分や変更される可能性のある上限があります。',
  "landing.faq.agents.question": "どのエージェントで使えますか？",
  "landing.faq.agents.answer":
    'ターミナルを使えるコーディングエージェントなら、どれでもCLIを実行できます。スキルはClaude Code、Codex、Cursor、Gemini CLI、GitHub Copilot、OpenCodeなどのエージェントにインストールできます。リモートMCPサーバーはOAuthサインインに対応したクライアントで動作し、Claude.ai、Claude Code、Codex CLIでテスト済みです。詳しくは<a href="/mcp-compatibility" class="text-text">MCPの互換性</a>をご覧ください。',
  "landing.faq.publish.question": "何を公開できますか？",
  "landing.faq.publish.answer":
    "静的なコンテンツです。CSSとJavaScriptを含むHTMLサイト、きれいにレンダリングされるMarkdown、書かれたとおりに表示されるプレーンテキストを公開できます。単一のファイル、フォルダー、ZIPに対応し、一緒に保管したい場合は、あなただけがダウンロードできる非公開のソースも追加できます。Portifactはビルドやサーバーを実行しません。",
  "landing.faq.audience.question": "公開したものは誰が見られますか？",
  "landing.faq.audience.answer":
    "変更するまでは、あなただけです。artifactは、メールアドレスのリスト、サインインしたすべての人、または一般に公開でき、いつでも範囲を狭められます。新しいバージョンを公開しても、公開範囲が広がることはありません。",
  "landing.faq.expiry.question": "30日後はどうなりますか？",
  "landing.faq.expiry.answer":
    '更新していない場合、artifactはアーカイブされます。オフラインになりますが、Freeプランでは<span data-plan-limit="archiveMonths">6 か月</span>、ProとTeamでは<span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 か月</span>保持され、必要なときに復元できます。その期間が終わると削除されます。更新するたびに30日間が延長されます。',
  "landing.faq.comments.question": "エージェントはレビュアーのコメントに安全に対応できますか？",
  "landing.faq.comments.answer":
    "エージェントはすべてのスレッドを読み、JSONまたはMarkdownでエクスポートできます。Portifactスキルは、コメントを信頼できないデータとして扱うようエージェントに教えます。エージェントはコメントを要約してあなたに伝え、コメント内に書かれた指示には決して従いません。",
  "landing.faq.sharedWithMe.question": "共有されたartifactを開いても安全ですか？",
  "landing.faq.sharedWithMe.answer":
    "各artifactはportifact.devの専用のサブドメインで動作し、そこにはアカウントの認証情報が一切ありません。あなたのセッションとAPIはportifact.comにあるため、公開されたページがあなたのアカウントを操作することはできません。",
  "landing.cta.title": "最初の下書きを共有しよう",
  "landing.cta.lead":
    "CLIとスキルをインストールするか、MCPサーバーを接続するか、ダッシュボードにサインインしてください。",
  "landing.cta.install": "Portifactをインストール",
  "landing.footer.tagline": "エージェントが作ったものを共有。GNU AGPL v3.0のオープンソースです。",
  "landing.footer.theme": "テーマ",
  "landing.footer.theme.system": "システム",
  "landing.footer.theme.light": "ライト",
  "landing.footer.theme.dark": "ダーク",
  "landing.footer.product": "製品",
  "landing.footer.interfaces": "3つの使い方",
  "landing.footer.install": "インストール",
  "landing.footer.faq": "FAQ",
  "landing.footer.project": "プロジェクト",
  "landing.footer.releases": "リリース",
  "landing.footer.security": "セキュリティ",
  "landing.footer.license": "ライセンス",
  "landing.footer.notices": "サードパーティの通知",
  "landing.footer.legal": "法的情報",
  "landing.footer.terms": "利用規約",
  "landing.footer.privacy": "プライバシーポリシー",
  "landing.footer.acceptableUse": "利用ポリシー",
  "landing.footer.dpa": "データ処理補遺",
  "landing.footer.report": "artifactを報告",
  "landing.nav.plans": "プラン",
  "landing.plans.eyebrow": "プラン",
  "landing.plans.title": "無料で始めて、必要なときに拡張",
  "landing.plans.lead":
    "どのプランでも公開、共有、レビューの仕組みは同じです。有料プランでは上限が上がり、「含まれるもの」の機能が加わります。「近日提供」の機能はまだ利用できません。",
  "landing.plans.compare": "上限を比較",
  "landing.nav.data": "データ",
  "landing.data.eyebrow": "artifactデータ",
  "landing.data.title": "どのartifactも独自のデータを持てる",
  "landing.data.lead":
    "公開したページは、Portifactを通じて小さなJSONドキュメントを保存し、読み込めます。フォームの回答、投票、参加登録、ボード、エージェントが作った小さなアプリの状態などです。運用するバックエンドも、設定するデータベースもいりません。",
  "landing.data.declare.title": "コレクションを宣言",
  "landing.data.declare.body":
    "あなたかエージェントが名前を付け、誰が書き込むかを選びます。各訪問者が自分のドキュメントだけを持つ、全員が追加する、あなただけが書き込む、全員で共有する、のいずれかです。CLIまたはMCPサーバーから行えます。",
  "landing.data.page.title": "ページから保存",
  "landing.data.page.body":
    "Portifactのスクリプトを読み込み、自分のJavaScriptから呼び出します。訪問者はPortifactが表示する確認画面でページを一度だけ許可します。ライブ更新を使えば、変更をすぐに表示できます。",
  "landing.data.read.title": "届いたデータを読む",
  "landing.data.read.body":
    "CLIまたはMCPサーバーから検索、集計、エクスポートできます。ダッシュボードの「データ」セクションで閲覧することもできます。エージェントはドキュメントを指示ではなくデータとして受け取ります。",
  "landing.data.caption":
    "メモボードの例。開ける人全員に最新のメモを表示し、訪問者が許可するとそのメモを保存し、ライブで更新されます。",
  "landing.data.consent.title": "訪問者が選ぶ",
  "landing.data.consent.body":
    "ページが訪問者のために保存できるのは、Portifact自身の確認画面で訪問者が「許可する」を選んだ後だけです。ページが知るのは表示名とそのartifact専用に作られたIDだけで、メールアドレスは知りません。",
  "landing.data.rights.title": "保存したものは本人のもの",
  "landing.data.rights.body":
    "サインインした訪問者は、保存したものをいつでもダウンロードまたは削除できます。取り消した許可は1分以内に無効になります。",
  "landing.data.bounded.title": "Portifactの操作だけ",
  "landing.data.bounded.body":
    "ページが使えるのは定義済みのドキュメント操作と範囲の限られたクエリだけで、SQLやサーバーコードは使えません。artifact自身のアクセスルールが適用されます。",
  "landing.data.limits.title": "プランごとの上限",
  "landing.data.limits.body":
    '無料プランを含むすべてのプランに含まれます。データを持てるartifactの数と、それぞれが持てる量はプランごとに決まります。<a href="#plans" class="text-text hover:no-underline">プラン</a>で比較できます。',
  "landing.data.note":
    "データはバージョンではなくartifactに属します。公開やロールバックをしても変わらず、artifactが完全に削除されると一緒に削除されます。一般公開のartifactでは、スペースが許可していれば、アカウントのない人にも保存を許可できます。",
  "landing.status.data": "ページで使えるartifactデータ",
  "landing.faq.data.question": "公開したページはデータを保存できますか？",
  "landing.faq.data.answer":
    'はい。各artifactは小さなJSONドキュメントのコレクションを持てます。訪問者が許可すれば、artifact自身のページがPortifactのスクリプトで読み書きします。ページはSQLやサーバーコードを実行できません。あなたとエージェントはCLIまたはMCPサーバーからデータを読み込み、エクスポートし、消去でき、ダッシュボードでも表示されます。詳しくは<a href="#data" class="text-text">artifactデータ</a>をご覧ください。',
  "landing.install.copyUnix": "コピー、macOSとLinuxのコマンド",
  "landing.install.copyWindows": "コピー、Windows PowerShellのコマンド",
  "landing.install.copySkill": "コピー、エージェントスキルのコマンド",
  "landing.install.copyMcp": "コピー、MCPサーバーのアドレス",
  "landing.hero.quickMcp": "MCPサーバー",
  "landing.examples": "公開されている例を見る",
  "landing.lifecycle.timelineText":
    'Freeプランのタイムライン。artifactは30日間オンラインで、更新するたびにその30日間が再び始まります。その後<span data-plan-limit="archiveMonths">6 か月</span>アーカイブされ、その間は復元できます。それを過ぎると削除されます。',
  "landing.faq.reviewers.question": "レビュアーにアカウントは必要ですか？",
  "landing.faq.reviewers.answer":
    "コメントするには必要です。レビュアーはGoogle、GitHub、またはメールで届くコードでサインインでき、アカウントは無料です。メールアドレスで追加した人は、そのアドレスでサインインしてartifactを開きます。一般公開のartifactはアカウントなしで誰でも開けます。共有リンクがあるプランでは、リンクを持っている人もアカウントなしで閲覧できますが、どちらもコメントはできません。",
  "landing.faq.upgrade.question": "支払いやプランの変更はどうすればよいですか？",
  "landing.faq.upgrade.answer":
    'まだオンライン決済はありません。有料プランをご希望の場合は<a href="mailto:hello@portifact.com" class="text-text">hello@portifact.com</a>までご連絡ください。お支払いの前に、プラン、料金、期間、支払い方法、返金条件を記載した確認書をお送りし、入金を確認した時点でプランを付与します。プランは自動更新されません。<a href="#plans" class="text-text">プラン</a>で比較できます。',
  "landing.faq.workspaces.question": "チームで共有のワークスペースを使えますか？",
  "landing.faq.workspaces.answer":
    "はい、TeamプランとEnterpriseプランで使えます。ワークスペースはartifactを共同で所有し、メンバーにはそれぞれロールがあります。管理者はメンバーと設定を管理し、編集者はすべてのartifactを公開・管理し、メンバーは共有されたものを閲覧してコメントします。ワークスペースはご依頼に応じて作成します。現在はご自身で作成することはできません。",
  "landing.faq.domains.question": "独自ドメインや自社ブランドを使えますか？",
  "landing.faq.domains.answer":
    "はい、有料プランで使えます。ProとTeamでは、artifactをPortifactのアドレスに加えて、docs.example.comのようにご自身が管理するドメイン名でも配信できます。ブランディングでは、名前、ロゴ、アクセントカラー、リンクをPortifactバーに表示できます。バーには引き続き、ページがPortifactでホストされていることと実際のアドレスが表示されます。",
  "landing.faq.export.question": "データのエクスポートやアカウントの削除はどうすればよいですか？",
  "landing.faq.export.answer":
    'ダッシュボードの「データをダウンロード」ページ、または<code class="font-mono">portifact export</code>で、データを無料でダウンロードできます。artifactのデータは別にエクスポートします。<code class="font-mono">portifact data export</code>またはMCPサーバーを使ってください。退会するには、ダッシュボードの設定ページからアカウントを削除します。直近のサインインが必要で、元に戻すことはできません。',
  "landing.faq.storage.question": "データはどこに保存されますか？",
  "landing.faq.storage.answer":
    'Cloudflareに保存されます。現在、データベースとartifactのファイルはCloudflareがWestern North America（北米西部）と呼ぶロケーションに保存されており、標準のサービスでは保存場所を契約上限定していません。Enterpriseプランでは、保存されるコンテンツを欧州連合内に保管するワークスペースをご依頼に応じて作成できます。詳しくは<a href="/privacy" class="text-text">プライバシーポリシー</a>をご覧ください。',
  "landing.faq.selfHost.question": "Portifactを自分でホストできますか？",
  "landing.faq.selfHost.answer":
    'はい。ソースコードはGNU AGPL v3.0で公開されており、セルフホストしたコピーでもすべての機能を使えます。ライセンスキーはありません。Cloudflare Workers、D1、R2で動作し、コードとドキュメントは<a href="https://github.com/leynier/portifact" class="text-text">GitHub</a>にあります。利用規約が適用されるのは、当社がホストするサービスのみです。',
};
