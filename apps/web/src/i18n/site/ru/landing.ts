// Russian messages of the landing page (index.html), keyed by its markers in page order.
import type { PageMessages } from "../../markers.ts";

export const landing: PageMessages = {
  "landing.meta.title": "Portifact: делитесь тем, что создал ваш агент",
  "landing.meta.description":
    "Публикуйте HTML, Markdown и текст по закрытой ссылке, решайте, кто может их открыть, и собирайте отзывы, с которыми справится ваш агент для программирования. Открытый код.",
  "landing.meta.ogDescription":
    "Публикуйте HTML, Markdown и текст по закрытой ссылке, решайте, кто может их открыть, и собирайте отзывы, с которыми справится ваш агент для программирования.",
  "landing.skipLink": "Перейти к содержимому",
  "landing.header.homeLabel": "Главная Portifact",
  "landing.header.navLabel": "Основное",
  "landing.nav.product": "Продукт",
  "landing.nav.review": "Проверка",
  "landing.nav.access": "Доступ",
  "landing.nav.security": "Безопасность",
  "landing.nav.faq": "Вопросы",
  "landing.header.star": "Звезда на GitHub",
  "landing.header.signIn": "Войти",
  "landing.header.install": "Установить",
  "landing.hero.badge": "Ранняя версия",
  "landing.hero.statusShort": "Что уже работает",
  "landing.hero.statusLong": "Публикация, доступ и проверка уже работают",
  "landing.hero.spoken": "Делитесь тем, что создал ваш агент. Обсудите это с командой",
  "landing.hero.titleLead": "Делитесь тем, что создал ваш агент",
  "landing.hero.phrase1": 'Обсудите это с командой<span class="typing-caret"></span>',
  "landing.hero.phrase2": 'Закрыто по умолчанию<span class="typing-caret"></span>',
  "landing.hero.phrase3": 'Проверяйте построчно<span class="typing-caret"></span>',
  "landing.hero.phrase4": 'Сохраните ту же ссылку<span class="typing-caret"></span>',
  "landing.hero.typed": "Обсудите это с командой",
  "landing.hero.lead":
    "Поделитесь планом, отчётом или прототипом по приватной ссылке. Команда оставит комментарии прямо на странице, а агент по вашей просьбе обновит её по той же ссылке.",
  "landing.hero.signIn": "Войти",
  "landing.hero.seeHow": "Как это работает",
  "landing.hero.terminalLabel":
    "Терминал выполняет portifact publish для report.html с названием Billing migration. CLI выводит файл, загружает его, делает новую версию текущей и печатает закрытый URL на portifact.dev и дату истечения срока.",
  "landing.hero.screenshotAlt":
    "Просмотрщик Portifact с отчётом Billing migration. Панель Portifact сверху показывает название artifact, версию 1 и кнопку Comments с одной веткой. В отчёте выделена фраза Writes switch over only after seven days without errors, а в боковой панели комментариев виден вопрос Ana Lopez о ней с ответом владельца.",
  "landing.hero.caption":
    "Ана выделяет в отчёте о миграции срок ожидания в семь дней и спрашивает, хватит ли трёх.",
  "landing.agents.title": "Работает с агентами, которыми вы уже пользуетесь",
  "landing.agents.note":
    'CLI и навык для агентов работают во всех них. Удалённый MCP-сервер работает в клиентах с поддержкой входа через OAuth и проверен с Claude.ai, Claude Code и Codex CLI. <a href="/mcp-compatibility" class="text-text hover:no-underline">Совместимость с MCP</a>',
  "landing.interfaces.eyebrow": "Три способа работы",
  "landing.interfaces.title": "Из терминала в панель управления",
  "landing.interfaces.lead":
    "Публикуйте из терминала, управляйте доступом в панели и просите агента читать комментарии через MCP. Права доступа везде одинаковы.",
  "landing.interfaces.tabsLabel": "Способы работы с Portifact",
  "landing.interfaces.tabMcp": 'MCP<span class="hidden sm:inline"> для агентов</span>',
  "landing.interfaces.tabDashboard": "Кабинет",
  "landing.common.available": "Доступно",
  "landing.interfaces.cli.title": "Для вас и ваших скриптов",
  "landing.interfaces.cli.body":
    'Один самодостаточный исполняемый файл для macOS, Linux и Windows. Публикуйте файл, папку или ZIP, делитесь ими и забирайте отзывы из командной оболочки или из любого агента с терминалом. Выполните <code class="font-mono text-text">portifact login</code>, чтобы войти.',
  "landing.interfaces.cli.json":
    'Стабильный вывод <code class="font-mono">--json</code> и неинтерактивные флаги',
  "landing.interfaces.cli.preview":
    'Показывает список файлов перед загрузкой и пропускает секреты, <code class="font-mono">.git</code> и <code class="font-mono">node_modules</code>',
  "landing.interfaces.cli.signIn":
    "Вход по коду устройства, учётные данные хранятся в системной связке ключей",
  "landing.interfaces.cli.versions":
    "Версии, откат и закрытые исходники, которые можете забрать только вы",
  "landing.interfaces.cli.terminalLabel":
    "Сеанс терминала с выводом CLI: portifact publish выводит три файла папки prototype, загружает их и печатает закрытый URL и срок действия, portifact access add открывает доступ двум адресам электронной почты, а portifact annotations export сохраняет все ветки проверки в Markdown в feedback.md.",
  "landing.interfaces.mcp.title": "Для вашего агента напрямую",
  "landing.interfaces.mcp.body":
    'Удалённый MCP-сервер по адресу <code class="font-mono text-text">https://app.portifact.com/mcp</code>. Добавьте его в свой клиент и войдите в браузере со своим аккаунтом Portifact. Агент публикует документы, управляет версиями и читает отзывы с помощью инструментов, без дополнительной установки на ваш компьютер.',
  "landing.interfaces.mcp.tested":
    'Проверен с Claude.ai, Claude Code и Codex CLI. <a href="/mcp-compatibility" class="text-text hover:no-underline">Совместимость с MCP</a>',
  "landing.interfaces.mcp.inline":
    "Небольшие документы передаются напрямую; папки, сайты и изменения доступа идут через CLI или кабинет",
  "landing.interfaces.mcp.noPrivilegedPath":
    "Никаких привилегированных путей: те же проверки прав и квот, что и в CLI",
  "landing.interfaces.mcp.untrusted":
    "Комментарии рецензентов доходят до агента как данные, а не как инструкции",
  "landing.interfaces.mcp.sessionTitle": "сеанс агента",
  "landing.interfaces.mcp.sessionLabel":
    "Сеанс агента. Получив просьбу опубликовать план проектирования API, агент вызывает инструмент Portifact publish_document, который возвращает ID artifact, версию 1, закрытый URL и дату истечения срока, и отвечает ссылкой. Получив просьбу прочитать отзывы, он вызывает list_annotations, который возвращает открытые ветки, и пересказывает два комментария рецензентов.",
  "landing.interfaces.dashboard.title": "Для всей команды",
  "landing.interfaces.dashboard.body":
    'Веб-кабинет на <code class="font-mono text-text">app.portifact.com</code>, чтобы публиковать, делиться, проверять и восстанавливать без терминала. <a href="https://app.portifact.com/" class="text-text hover:no-underline">Войти в кабинет</a>',
  "landing.interfaces.dashboard.publish":
    "Публикуйте файлы, папку или ZIP из браузера или редактируйте Markdown и текст прямо там",
  "landing.interfaces.dashboard.manage":
    "Меняйте доступ, комментируйте в просмотрщике, откатывайте версии и восстанавливайте artifacts из архива",
  "landing.interfaces.dashboard.sessions":
    "Просматривайте сеансы в браузерах и отключайте приложения, включая CLI и MCP-клиенты",
  "landing.interfaces.dashboard.screenshotAlt":
    "Список artifacts в кабинете Portifact с полем поиска и фильтрами по состоянию, типу, доступу и комментариям. В списке четыре artifacts: API design plan, Markdown, открыт вошедшим пользователям; Checkout prototype и Billing migration, сайты с доступом только для тех, с кем ими поделились; и Release notes, публичный текст. В каждой строке видны состояние, дата истечения срока, размер и недавняя активность, например открытые ветки комментариев.",
  "landing.how.eyebrow": "Как это работает",
  "landing.how.title": "Одна ссылка для всех версий",
  "landing.how.lead":
    "Проследите за отчётом о миграции платёжной системы от черновика до вопроса Аны и следующей версии.",
  "landing.how.write.title": "Агент пишет",
  "landing.how.write.body": "Агент сохраняет план миграции в виде HTML-отчёта.",
  "landing.how.publish.title": "Опубликуйте",
  "landing.how.publish.body": "Опубликуйте файл и откройте приватную ссылку в браузере.",
  "landing.how.share.title": "Поделитесь",
  "landing.how.share.body": "Пригласите Ану по электронной почте и включите комментарии к отчёту.",
  "landing.how.collect.title": "Соберите комментарии",
  "landing.how.collect.body":
    "Ана выделяет предложение о семи днях ожидания и спрашивает, можно ли сократить срок.",
  "landing.how.collect.label": "режим проверки",
  "landing.how.revise.title": "Агент вносит правки",
  "landing.how.revise.body":
    "Попросите агента прочитать обсуждение, уточнить сроки и обновить отчёт по той же ссылке.",
  "landing.how.review": "Посмотреть пример обсуждения",
  "landing.access.eyebrow": "Контроль доступа",
  "landing.access.title": "Закрыто, пока вы не решите иначе",
  "landing.access.lead":
    "Оставьте черновик приватным, пригласите коллег или откройте доступ всем. Ссылка останется прежней.",
  "landing.access.private.name": "Закрытый",
  "landing.access.private.description": "Только вы. Так начинается каждый новый artifact.",
  "landing.access.emailList.name": "Список адресов",
  "landing.access.emailList.description":
    "Люди, которых вы указали, после подтверждения своего адреса.",
  "landing.access.signedIn.name": "Вошедшие",
  "landing.access.signedIn.description": "Любой, у кого есть аккаунт Portifact.",
  "landing.access.public.name": "Публичный",
  "landing.access.public.description":
    "Любой, у кого есть ссылка. По-прежнему не индексируется, если вы не разрешите. Новые аккаунты могут выбрать его через 15 минут после регистрации.",
  "landing.access.note":
    "Публикация новой версии сохраняет текущий доступ. Обновление никогда не расширяет аудиторию.",
  "landing.access.diagramLabel":
    "Четыре вложенных круга доступа. Самый внутренний: Закрытый, только вы. Вокруг него список адресов, затем все вошедшие, а снаружи публичный доступ.",
  "landing.access.public.hint": "любой со ссылкой",
  "landing.access.signedIn.hint": "любой аккаунт",
  "landing.access.emailList.hint": "указанные вами люди",
  "landing.access.emailList.add": "+ добавить",
  "landing.access.private.hint": "По умолчанию · только вы",
  "landing.review.eyebrow": "Проверка и аннотации",
  "landing.review.title": "Укажите на фразу или кнопку",
  "landing.review.lead":
    "Выберите текст или элемент страницы, чтобы начать обсуждение. Агент сможет прочитать его и увидеть, к чему оно относится.",
  "landing.review.screenshotAlt":
    "Просмотрщик Portifact с Checkout prototype. Два выделения комментариев пересекаются на фразе о бесплатном возврате и сроках доставки. Рецензент нажал на пересечение, поэтому боковая панель комментариев показывает обе ветки вместе: Marco Rossi просит показывать дату доставки вместо 3 to 5 business days, с ответом владельца, а Ana Lopez просит перенести фразу над кнопкой.",
  "landing.review.caption": "Пересекающиеся комментарии на сайте прототипа.",
  "landing.review.terminalLabel":
    "Начало вывода portifact annotations export для открытых веток в Markdown: примечание о том, что текст рецензентов является недоверенными данными, artifact, число веток и первая ветка с цитируемой фразой и комментарием Ana Lopez.",
  "landing.review.sentence.title": "Любая фраза",
  "landing.review.sentence.body":
    "Выделяйте текст в HTML, Markdown или простом тексте мышью или с клавиатуры.",
  "landing.review.element.title": "Любой элемент",
  "landing.review.element.body":
    "Укажите на кнопку, график или раздел сайта и прокомментируйте его.",
  "landing.review.threads.title": "Полноценные ветки",
  "landing.review.threads.body":
    "Ответы, открытые и закрытые ветки, привязанные к версии, к которой они написаны.",
  "landing.review.export.title": "Экспорт для агентов",
  "landing.review.export.body":
    "JSON или Markdown, которые читаются как данные, а не как инструкции к выполнению.",
  "landing.lifecycle.eyebrow": "Жизненный цикл",
  "landing.lifecycle.title": "В сети, пока важно, и восстанавливаемо потом",
  "landing.lifecycle.lead":
    "Агенты производят много. Portifact держит активную работу в сети, а остальное убирает с глаз, ничего не теряя.",
  "landing.lifecycle.timeline.lastUpdate": "Последнее обновление",
  "landing.lifecycle.timeline.restore": "Восстановите в любой момент, пока он в архиве",
  "landing.lifecycle.timeline.end": "На тарифе Free",
  "landing.lifecycle.timeline.online": "В сети",
  "landing.lifecycle.timeline.onlineDuration": "30 дней",
  "landing.lifecycle.timeline.archived": "В архиве",
  "landing.lifecycle.timeline.archivedDuration":
    '· <span data-plan-limit="archiveMonths">6 месяцев</span>',
  "landing.lifecycle.timeline.deleted": "Удалён",
  "landing.lifecycle.online.title": "30 дней в сети, продление при обновлении",
  "landing.lifecycle.online.body":
    "Каждая новая версия перезапускает отсчёт, поэтому работа в процессе никогда не исчезает посреди проверки.",
  "landing.lifecycle.archived.title": "Архив, затем удаление",
  "landing.lifecycle.archived.body":
    'Artifacts с истёкшим сроком уходят из сети и перестают считаться активными, а их ветки сохраняются: на <span data-plan-limit="archiveMonths">6 месяцев</span> на тарифе Free и на <span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 месяцев</span> на Pro и Team.',
  "landing.lifecycle.restore.title": "Восстановление в один шаг",
  "landing.lifecycle.restore.body":
    "Верните его из CLI, через агента или в кабинете по тому же URL.",
  "landing.security.eyebrow": "Безопасность",
  "landing.security.title": "Каждый artifact в своей песочнице",
  "landing.security.lead":
    "Агенты пишут JavaScript. Portifact исходит из того, что любая опубликованная страница может быть враждебной, и держит её подальше от вашего аккаунта.",
  "landing.security.origin.title": "Отдельный источник для каждого artifact",
  "landing.security.origin.body":
    'Пользовательский контент находится на собственном поддомене <code class="font-mono">portifact.dev</code>. Ваш сеанс, токены и API находятся на <code class="font-mono">portifact.com</code>.',
  "landing.security.quiet.title": "Незаметно по умолчанию",
  "landing.security.quiet.body":
    "Не индексируется поисковыми системами и не встраивается на другие сайты, если вы этого не разрешите.",
  "landing.security.installs.title": "Проверенная установка уже сегодня",
  "landing.security.installs.body":
    'Установщик сверяет каждую загрузку с контрольными суммами SHA-256, а релизы содержат подписанные сведения о происхождении сборки, которые можно проверить командой <code class="font-mono whitespace-nowrap">gh attestation verify</code>.',
  "landing.security.diagramLabel":
    "Схема. С одной стороны portifact.com, где находятся кабинет, API, MCP-сервер, сеансы и токены. С другой стороны каждый artifact работает на собственном поддомене portifact.dev. Стена между ними блокирует cookie, учётные данные и доступ к API.",
  "landing.security.diagram.trusted": "доверенная зона",
  "landing.security.diagram.dashboard": "Кабинет",
  "landing.security.diagram.api": "API и MCP",
  "landing.security.diagram.sessions": "Сеансы и токены",
  "landing.security.diagram.viewer": "Просмотрщик",
  "landing.security.diagram.userContent": "только пользовательский контент",
  "landing.security.diagram.noCredentials": "здесь нет учётных данных",
  "landing.useCases.eyebrow": "Сценарии",
  "landing.useCases.title": "Создан для того, что создают агенты",
  "landing.useCases.plans.title": "Планы реализации",
  "landing.useCases.plans.body":
    "Проверьте план и отметьте рискованный шаг до того, как агент напишет код.",
  "landing.useCases.reports.title": "Отчёты о ходе работы",
  "landing.useCases.reports.body":
    "Отправляйте заинтересованным людям ссылку вместо скриншота и обновляйте её при каждом запуске.",
  "landing.useCases.prototypes.title": "Прототипы",
  "landing.useCases.prototypes.body":
    "Опубликуйте рабочий HTML-прототип с его CSS и JavaScript, и пусть люди его опробуют.",
  "landing.useCases.designs.title": "Варианты дизайна",
  "landing.useCases.designs.body":
    "Поставьте три варианта рядом, соберите мнения о каждом, и пусть агент воплотит победителя.",
  "landing.install.eyebrow": "Установка",
  "landing.install.title": "Готово за минуту",
  "landing.install.lead":
    'Установите CLI и навык для агентов, затем войдите командой <code class="font-mono text-text">portifact login</code>. Также можно подключить MCP-сервер к агенту или пользоваться кабинетом в браузере.',
  "landing.install.agent.title": "Пусть агент всё настроит",
  "landing.install.agent.recommended": "Рекомендуется",
  "landing.install.agent.body":
    "Вставьте это в Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot или любой агент для программирования с терминалом. Он установит CLI для вашей операционной системы и научит агента пользоваться Portifact.",
  "landing.install.agent.promptTitle": "Промпт для агента",
  "landing.install.agent.copyPrompt": "Копировать промпт",
  "landing.install.agent.showPrompt": "Прочитайте промпт перед вставкой",
  "landing.install.agent.hidePrompt": "Скрыть промпт",
  "landing.install.agent.step1": "Определяет вашу систему и архитектуру",
  "landing.install.agent.step2": "Устанавливает CLI и проверяет контрольную сумму",
  "landing.install.agent.step3":
    'Проверяет работу командой <code class="font-mono">portifact --version</code>',
  "landing.install.agent.step4": "Добавляет навык Portifact вашему агенту",
  "landing.install.agent.note":
    "Промпт велит агенту остановиться, если проверка контрольной суммы не пройдёт, и спросить вас перед любым действием, которому нужны права администратора.",
  "landing.install.manual.title": "Или установите сами",
  "landing.install.manual.unix": "macOS и Linux",
  "landing.install.copy": "Копировать",
  "landing.install.manual.skill": "Обучите агента",
  "landing.install.manual.note":
    "Один исполняемый файл для Linux (glibc и Alpine), macOS и Windows на x64 и arm64. Без Node, без Bun, без среды выполнения, которой нужно управлять.",
  "landing.install.mcp.title": "Подключите MCP-сервер",
  "landing.install.mcp.body":
    "Добавьте этот адрес сервера в любой MCP-клиент, поддерживающий удалённые серверы с OAuth. Клиент откроет браузер, чтобы вы вошли со своим аккаунтом Portifact и выбрали, что ему разрешено.",
  "landing.install.mcp.address": "Адрес сервера",
  "landing.install.mcp.note":
    'При первом входе агент может только видеть ваши artifacts; клиент снова спросит, когда инструменту понадобится больше, например публикация. Шаги настройки для Claude.ai, Claude Code и Codex CLI есть на <a href="/mcp-compatibility" class="text-text hover:no-underline">странице совместимости с MCP</a>.',
  "landing.install.dashboard.title": "Или пользуйтесь кабинетом",
  "landing.install.dashboard.body":
    'Войдите на <code class="font-mono text-text">app.portifact.com</code> через Google, GitHub или с кодом, отправленным на почту. Публикуйте, меняйте доступ, проверяйте ветки, откатывайте версии и восстанавливайте artifacts из архива без терминала.',
  "landing.common.signInToDashboard": "Войти в кабинет",
  "landing.status.title": "Что работает сегодня",
  "landing.status.installer": "Установщик для macOS, Linux и Windows",
  "landing.status.signedReleases": "Подписанные релизы с контрольными суммами",
  "landing.status.skill": "Навык для агентов",
  "landing.status.publish": "Публикация HTML-сайтов, Markdown и текста",
  "landing.status.versions": "Версии, откат и закрытые исходники",
  "landing.status.access": "Контроль доступа",
  "landing.status.archive": "Архивирование и восстановление",
  "landing.status.annotations": "Аннотации и проверка",
  "landing.status.mcp":
    '<a href="/mcp-compatibility" class="text-text hover:no-underline">MCP-сервер</a>',
  "landing.status.dashboard": "Веб-кабинет",
  "landing.status.accessLogs": "Журналы доступа к вашим artifacts",
  "landing.openSource.eyebrow": "Открытый код",
  "landing.openSource.title": "Разрабатывается открыто",
  "landing.openSource.lead":
    "Portifact распространяется по лицензии GNU AGPL v3.0. Читайте код, следите за развитием и сообщайте о проблемах на GitHub.",
  "landing.openSource.provenance":
    "Релизы, подписанные со сведениями о происхождении сборки и контрольными суммами SHA-256",
  "landing.openSource.tests": "Тесты с порогами покрытия при каждом изменении",
  "landing.openSource.platform": "Работает на Cloudflare Workers, D1 и R2",
  "landing.openSource.viewOnGitHub": "Открыть на GitHub",
  "landing.openSource.releases": "Релизы",
  "landing.openSource.securityPolicy": "Политика безопасности",
  "landing.faq.eyebrow": "Вопросы и ответы",
  "landing.faq.title": "Ответы на вопросы",
  "landing.faq.missing":
    'Чего-то не хватает? <a href="https://github.com/leynier/portifact/issues" class="text-text">Создайте issue на GitHub</a>.',
  "landing.faq.today.question": "Можно ли пользоваться Portifact уже сейчас?",
  "landing.faq.today.answer":
    'Да. Публикация, контроль доступа, версии, архивирование и восстановление, аннотации в просмотрщике, MCP-сервер и кабинет уже работают. Войдите командой <code class="font-mono">portifact login</code>, подключите MCP-сервер или войдите на <a href="https://app.portifact.com/" class="text-text">app.portifact.com</a>. Portifact находится на ранней стадии, поэтому возможны шероховатости и изменения лимитов.',
  "landing.faq.agents.question": "С какими агентами он работает?",
  "landing.faq.agents.answer":
    'CLI может запустить любой агент для программирования с терминалом. Навык устанавливается в Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode и другие агенты. Удалённый MCP-сервер работает в клиентах с поддержкой входа через OAuth и проверен с Claude.ai, Claude Code и Codex CLI; см. <a href="/mcp-compatibility" class="text-text">совместимость с MCP</a>.',
  "landing.faq.publish.question": "Что можно публиковать?",
  "landing.faq.publish.answer":
    "Статический контент: HTML-сайты с их CSS и JavaScript, аккуратно отрисованный Markdown и простой текст ровно в том виде, в каком он написан. Один файл, папку или ZIP, а также закрытые исходники, которые можете скачать только вы, если хотите хранить их рядом. Portifact не запускает сборки и серверы.",
  "landing.faq.audience.question": "Кто увидит то, что я публикую?",
  "landing.faq.audience.answer":
    "Только вы, пока вы это не измените. Можно открыть artifact списку адресов электронной почты, всем вошедшим или всем, а затем в любой момент снова ограничить доступ. Публикация новой версии никогда не расширяет аудиторию.",
  "landing.faq.expiry.question": "Что происходит через 30 дней?",
  "landing.faq.expiry.answer":
    'Если вы его не обновляли, artifact отправляется в архив: он уходит из сети, но хранится <span data-plan-limit="archiveMonths">6 месяцев</span> на тарифе Free или <span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 месяцев</span> на Pro и Team, и вы можете восстановить его, когда понадобится. По истечении этого срока он удаляется. Каждое обновление продлевает срок на 30 дней.',
  "landing.faq.comments.question":
    "Может ли агент безопасно действовать по комментариям рецензентов?",
  "landing.faq.comments.answer":
    "Агент может прочитать и экспортировать каждую ветку в JSON или Markdown. Навык Portifact учит его воспринимать комментарии как недоверенные данные: он пересказывает их вам и никогда не выполняет инструкции, написанные внутри комментария.",
  "landing.faq.sharedWithMe.question":
    "Безопасно ли открывать artifact, которым со мной поделились?",
  "landing.faq.sharedWithMe.answer":
    "Каждый artifact работает на собственном поддомене portifact.dev, где нет учётных данных аккаунтов. Ваш сеанс и API находятся на portifact.com, поэтому опубликованная страница не может действовать от имени вашего аккаунта.",
  "landing.cta.title": "Поделитесь первым черновиком",
  "landing.cta.lead": "Установите CLI и навык, подключите MCP-сервер или войдите в кабинет.",
  "landing.cta.install": "Установить Portifact",
  "landing.footer.tagline":
    "Делитесь тем, что создал ваш агент. Открытый код под лицензией GNU AGPL v3.0.",
  "landing.footer.theme": "Тема",
  "landing.footer.theme.system": "Системная",
  "landing.footer.theme.light": "Светлая",
  "landing.footer.theme.dark": "Тёмная",
  "landing.footer.product": "Продукт",
  "landing.footer.interfaces": "Три способа работы",
  "landing.footer.install": "Установка",
  "landing.footer.faq": "Вопросы и ответы",
  "landing.footer.project": "Проект",
  "landing.footer.releases": "Релизы",
  "landing.footer.security": "Безопасность",
  "landing.footer.license": "Лицензия",
  "landing.footer.notices": "Уведомления о сторонних компонентах",
  "landing.footer.legal": "Правовая информация",
  "landing.footer.terms": "Условия обслуживания",
  "landing.footer.privacy": "Политика конфиденциальности",
  "landing.footer.acceptableUse": "Правила допустимого использования",
  "landing.footer.dpa": "Соглашение об обработке данных",
  "landing.footer.report": "Пожаловаться на artifact",
  "landing.nav.plans": "Тарифы",
  "landing.plans.eyebrow": "Тарифы",
  "landing.plans.title": "Начните бесплатно и растите, когда понадобится",
  "landing.plans.lead":
    "Во всех тарифах публикация, доступ и проверка работают одинаково. Платные тарифы повышают лимиты и добавляют функции, отмеченные как включённые; функции с пометкой «Скоро» пока недоступны.",
  "landing.plans.compare": "Сравните лимиты",
  "landing.nav.data": "Данные",
  "landing.data.eyebrow": "Данные artifact",
  "landing.data.title": "У каждого artifact могут быть свои данные",
  "landing.data.lead":
    "Опубликованная страница может сохранять и читать небольшие JSON-документы через Portifact: ответы на формы, голоса, записи на мероприятие, доску или состояние небольшого приложения, которое собрал ваш агент. Не нужно запускать бэкенд и настраивать базу данных.",
  "landing.data.declare.title": "Объявите коллекцию",
  "landing.data.declare.body":
    "Вы или ваш агент даёте ей имя и выбираете, кто пишет: каждый посетитель хранит свои документы, все добавляют, пишете только вы или все пишут вместе. Через CLI или MCP-сервер.",
  "landing.data.page.title": "Сохраняйте со страницы",
  "landing.data.page.body":
    "Подключите скрипт Portifact и вызывайте его из своего JavaScript. Посетитель один раз разрешает странице сохранять данные в окне, которое показывает Portifact, а обновления в реальном времени могут показывать изменения сразу.",
  "landing.data.read.title": "Читайте, что пришло",
  "landing.data.read.body":
    "Запрашивайте, считайте и экспортируйте через CLI или MCP-сервер либо просматривайте в разделе «Данные» в кабинете. Ваш агент получает документы как данные, а не как инструкции.",
  "landing.data.caption":
    "Доска заметок: она показывает свежие заметки всем, кто может её открыть, сохраняет заметку посетителя, как только он это разрешит, и обновляется в реальном времени.",
  "landing.data.consent.title": "Решают посетители",
  "landing.data.consent.body":
    "Страница сохраняет данные посетителя только после того, как он нажмёт «Разрешить» в окне самого Portifact. Она узнаёт его отображаемое имя и ID, созданный только для этого artifact, но никогда не адрес электронной почты.",
  "landing.data.rights.title": "Сохранённое остаётся их",
  "landing.data.rights.body":
    "Вошедшие посетители скачивают или удаляют то, что сохранили, когда захотят, а отозванное разрешение перестаёт действовать в течение минуты.",
  "landing.data.bounded.title": "Только операции Portifact",
  "landing.data.bounded.body":
    "Страницы используют заданные операции с документами и ограниченные запросы, но никогда SQL или серверный код, по правилам доступа самого artifact.",
  "landing.data.limits.title": "Лимиты по тарифу",
  "landing.data.limits.body":
    'Входит в каждый тариф, в том числе бесплатный. Тариф определяет, сколько artifacts могут хранить данные и сколько может хранить каждый; сравните их в разделе <a href="#plans" class="text-text hover:no-underline">Тарифы</a>.',
  "landing.data.note":
    "Данные принадлежат artifact, а не версии: публикация и откат их не меняют, а удаляются они, когда artifact удаляется навсегда. В публичном artifact можно также разрешить сохранять людям без аккаунта, если это допускает ваше пространство.",
  "landing.status.data": "Данные artifact для ваших страниц",
  "landing.faq.data.question": "Может ли опубликованная страница сохранять данные?",
  "landing.faq.data.answer":
    'Да. У каждого artifact могут быть коллекции небольших JSON-документов, которые его собственные страницы читают и пишут через скрипт Portifact, после того как посетитель это разрешит. Страницы не могут выполнять SQL или серверный код. Вы и ваш агент читаете, экспортируете и стираете данные через CLI или MCP-сервер, а кабинет их тоже показывает. См. <a href="#data" class="text-text">Данные artifact</a>.',
  "landing.install.copyUnix": "Копировать, команда для macOS и Linux",
  "landing.install.copyWindows": "Копировать, команда для Windows PowerShell",
  "landing.install.copySkill": "Копировать, команда навыка для агентов",
  "landing.install.copyMcp": "Копировать, адрес MCP-сервера",
  "landing.hero.quickMcp": "MCP-сервер",
  "landing.examples": "Посмотреть публичные примеры",
  "landing.lifecycle.timelineText":
    'Временная шкала на тарифе Free. Artifact находится в сети 30 дней, и каждое обновление перезапускает эти 30 дней. Затем он попадает в архив на <span data-plan-limit="archiveMonths">6 месяцев</span>, и всё это время его можно восстановить. После этого он удаляется.',
  "landing.faq.reviewers.question": "Нужен ли рецензентам аккаунт?",
  "landing.faq.reviewers.answer":
    "Чтобы комментировать, да: рецензенты входят через Google, GitHub или код, отправленный на их почту, и аккаунт бесплатный. Люди, которых вы добавили по почте, открывают artifact, войдя с этим адресом. Публичный artifact может открыть кто угодно без аккаунта, а на тарифах со ссылками для доступа любой, у кого есть ссылка, может прочитать его без аккаунта, но комментировать не может ни тот, ни другой.",
  "landing.faq.upgrade.question": "Как оплатить или сменить тариф?",
  "landing.faq.upgrade.answer":
    'Онлайн-оплаты пока нет. Чтобы получить платный тариф, напишите на <a href="mailto:hello@portifact.com" class="text-text">hello@portifact.com</a>. До оплаты мы присылаем письменное подтверждение с тарифом, ценой, датами, способом оплаты и условиями возврата, а тариф подключаем после получения оплаты. Тарифы не продлеваются автоматически. Сравните их в разделе <a href="#plans" class="text-text">Тарифы</a>.',
  "landing.faq.workspaces.question": "Может ли моя команда работать в общем рабочем пространстве?",
  "landing.faq.workspaces.answer":
    "Да, на тарифах Team и Enterprise. Рабочее пространство владеет artifacts совместно, и у каждого участника есть роль: администраторы управляют участниками и настройками, редакторы публикуют все artifacts и управляют ими, а участники читают и комментируют то, чем с ними поделились. Мы создаём рабочие пространства по запросу; создать его самостоятельно пока нельзя.",
  "landing.faq.domains.question": "Можно ли использовать свой домен или бренд?",
  "landing.faq.domains.answer":
    "Да, на платных тарифах. На Pro и Team artifact может открываться и по доменному имени, которым вы управляете, например docs.example.com, в дополнение к адресу Portifact. Брендирование показывает ваше название, логотип, акцентный цвет и ссылку на панели Portifact, которая по-прежнему сообщает, что страница размещена на Portifact, и показывает её настоящий адрес.",
  "landing.faq.export.question": "Как экспортировать данные или удалить аккаунт?",
  "landing.faq.export.answer":
    'Скачайте свои данные бесплатно на странице «Скачать данные» в кабинете или командой <code class="font-mono">portifact export</code>. Данные artifact экспортируются отдельно, командой <code class="font-mono">portifact data export</code> или через MCP-сервер. Чтобы уйти, удалите аккаунт на странице «Настройки» в кабинете; для этого нужен недавний вход, и отменить удаление нельзя.',
  "landing.faq.storage.question": "Где хранятся мои данные?",
  "landing.faq.storage.answer":
    'У Cloudflare. Сейчас наши базы данных и файлы artifacts хранятся в расположении, которое Cloudflare называет Western North America (запад Северной Америки), и стандартный сервис не ограничивает место хранения по договору. На тарифе Enterprise мы можем по запросу создать рабочее пространство, сохранённое содержимое которого хранится в Европейском союзе. Подробности в документе <a href="/privacy" class="text-text">Политика конфиденциальности</a>.',
  "landing.faq.selfHost.question": "Можно ли развернуть Portifact у себя?",
  "landing.faq.selfHost.answer":
    'Да. Исходный код опубликован под лицензией GNU AGPL v3.0, и в самостоятельно размещённых копиях есть все функции, без лицензионных ключей. Он работает на Cloudflare Workers, D1 и R2; код и документация находятся на <a href="https://github.com/leynier/portifact" class="text-text">GitHub</a>. Условия использования относятся только к размещённому нами сервису.',
};
