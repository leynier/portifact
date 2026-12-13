// Japanese messages of the MCP compatibility page and the chrome of the legal pages, keyed by
// their markers. The legal texts themselves stay in English.
import type { PageMessages } from "../../markers.ts";

export const documents: PageMessages = {
  "connect.title": "エージェントを接続",
  "connect.intro":
    "クライアントを選び、設定をコピーして Portifact にログインします。必要な権限だけを許可してください。",
  "connect.connector": "このサーバー URL でカスタムコネクタを追加します。",
  "connect.demo": "1 分間のガイド",
  "connect.publish":
    "エージェントから非公開のartifactを公開します。ダッシュボードに、アクセス設定、有効期限、最近のアクティビティとともに表示されます。",
  "connect.review":
    "レビュアーはページ上のテキストを選択してコメントします。重なったコメントはサイドバーにまとめて表示されます。",
  "connect.update":
    "エージェントにスレッドを読んで返信し、同じリンクで次のバージョンを公開するよう依頼します。",
  "connect.play": "再生",
  "connect.pause": "一時停止",
  "connect.restart": "最初から",

  // Chrome of the legal pages (terms, privacy, acceptable-use), shared across the three.
  "legal.skip": "コンテンツへスキップ",
  "legal.home": "Portifactホーム",
  "legal.footer.license": "PortifactはGNU AGPL v3.0のもとで公開されているオープンソースです。",
  "legal.footer.nav": "法的情報",
  "legal.footer.terms": "利用規約",
  "legal.footer.privacy": "プライバシー",
  "legal.footer.acceptableUse": "利用ポリシー",
  "legal.footer.dpa": "データ処理",
  "legal.terms.title": "利用規約：Portifact",
  "legal.terms.description":
    "アクセス制御とレビュー機能を備えた静的artifactの公開サービス、Portifactの利用規約です。",
  "legal.privacy.title": "プライバシーポリシー：Portifact",
  "legal.privacy.description":
    "Portifactが保存するデータ、その理由と保存期間、処理者、権利の行使方法について説明します。",
  "legal.acceptableUse.title": "利用ポリシー：Portifact",
  "legal.acceptableUse.description":
    "Portifactで公開や実行が禁止されていること、不正利用の報告方法、ルール違反があった場合の対応について説明します。",
  "legal.dpa.title": "データ処理補遺: Portifact",
  "legal.dpa.description":
    "Portifact がお客様に代わって個人データを処理する条件。標準契約条項と再委託先の一覧を含みます。",

  // MCP compatibility page.
  "gallery.title": "公開ギャラリー",
  "gallery.design": "デザイン",
  "gallery.engineering": "技術",
  "gallery.education": "教育",
  "gallery.research": "研究",
  "gallery.other": "その他",
  "gallery.intro":
    "作者が公開を選んだ作品を探せます。名前は自己申告です。外部コンテンツを開く際はご注意ください。",
  "gallery.newest": "新着順",
  "gallery.popular": "閲覧数順",
  "gallery.featured": "今週の注目作品",
  "gallery.all": "すべてのカテゴリー",
  "gallery.report": "報告",
  "gallery.previous": "前へ",
  "gallery.next": "次へ",
  "gallery.empty": "この条件に一致する公開作品はありません。",
  "gallery.error": "ギャラリーを読み込めませんでした。",
  "gallery.loading": "読み込み中",
  "gallery.opens": "ギャラリーからの閲覧数",
  "gallery.creators": "すべての作者",
  "mcp.meta.title": "MCPの互換性：Portifact",
  "mcp.meta.description":
    "PortifactのリモートMCPサーバーで動作するMCPクライアント、各クライアントのサインイン方法と動作について説明します。",
  "mcp.chrome.skip": "コンテンツへスキップ",
  "mcp.chrome.home": "Portifactホーム",
  "mcp.intro.title": "MCPの互換性",
  "mcp.intro.tested":
    '最終テスト：<time datetime="2026-11-08">2026年11月8日</time>、Portifact 0.11.0で実施。Codex CLIのトークン更新とコメントツールは、同日にPortifact 0.13.0で再確認しました。',
  "mcp.intro.server":
    "Portifactは<code>https://app.portifact.com/mcp</code>でリモートMCPサーバー（Streamable HTTP）を提供しています。クライアントに追加し、ブラウザでPortifactアカウントにサインインしてください。最初のサインインで求められるのはartifactの閲覧権限だけです。公開や削除など、ツールにそれ以上の権限が必要になると、クライアントが改めて確認します。",
  "mcp.toc.title": "このページの内容",
  "mcp.matrix.title": "テスト済みのクライアント",
  "mcp.matrix.intro":
    "各クライアントで、ドキュメントの一覧表示、公開、読み戻し、削除を行いました。3つとも、OAuthとPKCEでサインインし、公開されたクライアントメタデータドキュメントで自身を識別します。",
  "mcp.matrix.caption": "Portifactでテスト済みのMCPクライアント",
  "mcp.matrix.client": "クライアント",
  "mcp.matrix.version": "バージョン",
  "mcp.matrix.protocol": "プロトコル",
  "mcp.matrix.moreAccess": "ツールに追加の権限が必要な場合",
  "mcp.matrix.status": "状態",
  "mcp.matrix.claudeAiVersion": "Web、2026年11月",
  "mcp.matrix.notRecorded": "記録なし",
  "mcp.matrix.claudeAiMoreAccess": "ブラウザで許可を求める",
  "mcp.matrix.claudeCodeMoreAccess": "<code>/mcp</code>を実行して再度サインインするよう案内する",
  "mcp.matrix.codexMoreAccess": "呼び出しが失敗する。必要なスコープで再度サインインする",
  "mcp.matrix.works": "動作",
  "mcp.claudeAi.body":
    "サーバーのアドレスでカスタムコネクタを追加し、サインインします。サインイン時に、Claudeに許可する操作を選びます。閲覧と公開は最初からオンで、その他はオンにできます。オフにしたものが後で必要になると、許可を求められます。コネクタには24個のツールが表示されます。読み取りのみが9個、書き込みや削除を行うものが15個です。",
  "mcp.claudeCode.body":
    "<code>claude mcp add --transport http portifact https://app.portifact.com/mcp</code>でサーバーを追加し、<code>/mcp</code>で選択してサインインしてください。まだ許可していない権限がツールに必要な場合、呼び出しは不足している権限を示すメッセージとともに失敗します。<code>/mcp</code>を実行し、Re-authenticateを選んで許可してください。Claude Codeは以前に許可した内容を保持します。非対話型の実行（<code>claude -p</code>）ではサインインできないため、先に対話型セッションでサインインしてください。",
  "mcp.codex.body":
    "<code>codex mcp add portifact --url https://app.portifact.com/mcp</code> でサーバーを追加すると、Codexはすぐにサインインを開始し、そこで許可する操作を選べます。Codexは自分から追加のアクセスを求めないため、エージェントに必要なものをすべてオンにするか、必要なスコープを指定してもう一度サインインしてください。例:",
  "mcp.codex.comments":
    "コメントツールを使うには、<code>annotations:read</code>、<code>annotations:write</code>、または<code>annotations:moderate</code>を追加してください。3つすべてを付与した状態で、Codexはドキュメントのコメントをオンにし、コメント、返信、解決、エクスポートを行いました。Codexは削除を行うツールを実行する前に承認を求めます。有効期間1時間のトークンが期限切れになると、自動でアクセスを更新します。",
  "mcp.other.title": "その他のクライアント",
  "mcp.other.body":
    'OAuthに対応したリモートMCPサーバーをサポートするクライアントであれば動作するはずです。Portifactは2026-07-28版のMCP認可仕様に準拠しており、動的クライアント登録と2025年のプロトコル改訂版にも対応しています。お使いのクライアントで動作しない場合でも、<code>portifact</code> CLIとエージェントスキルはシェルを使えるすべてのエージェントで動作します。<a href="https://github.com/leynier/portifact/issues">GitHub</a>でお知らせください。',
  "mcp.footer.license": "PortifactはGNU AGPL v3.0のもとで公開されているオープンソースです。",
  "mcp.footer.nav": "法的情報",
  "mcp.footer.terms": "利用規約",
  "mcp.footer.privacy": "プライバシー",
  "mcp.footer.acceptableUse": "利用ポリシー",
  "mcp.footer.dpa": "データ処理",
  "connect.meta.title": "エージェントを接続：Portifact",
  "connect.copyClaudeCode": "コピー、Claude Codeのコマンド",
  "connect.copyCodex": "コピー、Codex CLIのコマンド",
  "connect.copyCursor": "コピー、Cursorの設定",
  "connect.copyConnector": "コピー、ChatGPTとClaude.ai用のサーバーURL",
  "connect.publishAlt":
    "Portifactダッシュボードのartifact一覧。4つのartifactがあり、それぞれのアクセス設定、状態、有効期限、最近のアクティビティが表示されています。",
  "connect.reviewAlt":
    "チェックアウトのプロトタイプを表示したPortifactビューアー。2つのコメントのハイライトが重なり、コメントのサイドバーに両方のスレッドが開いています。",
  "connect.updateAlt":
    "請求システム移行レポートを表示したPortifactビューアー。ハイライトされた文と、それに関するレビュアーの質問、オーナーの返信がコメントのサイドバーに表示されています。",
  "gallery.meta.title": "公開ギャラリー：Portifact",
};
