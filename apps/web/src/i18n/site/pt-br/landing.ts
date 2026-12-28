// Brazilian Portuguese messages of the landing page (index.html), keyed by its markers in page
// order.
import type { PageMessages } from "../../markers.ts";

export const landing: PageMessages = {
  "landing.meta.title": "Portifact: compartilhe o que seu agente criou",
  "landing.meta.description":
    "Publique HTML, Markdown e texto com um link privado, decida quem pode abrir e receba feedback que seu agente de programação consegue aplicar. Código aberto.",
  "landing.meta.ogDescription":
    "Publique HTML, Markdown e texto com um link privado, decida quem pode abrir e receba feedback que seu agente de programação consegue aplicar.",
  "landing.skipLink": "Pular para o conteúdo",
  "landing.header.homeLabel": "Início do Portifact",
  "landing.header.navLabel": "Principal",
  "landing.nav.product": "Produto",
  "landing.nav.review": "Revisão",
  "landing.nav.access": "Acesso",
  "landing.nav.security": "Segurança",
  "landing.nav.faq": "Dúvidas",
  "landing.header.star": "Estrela no GitHub",
  "landing.header.signIn": "Entrar",
  "landing.header.install": "Instalar",
  "landing.hero.badge": "Versão inicial",
  "landing.hero.statusShort": "Veja o que já funciona",
  "landing.hero.statusLong": "Publicar, compartilhar e revisar já estão disponíveis",
  "landing.hero.spoken": "Compartilhe o que seu agente criou. Revise em equipe",
  "landing.hero.titleLead": "Compartilhe o que seu agente criou",
  "landing.hero.phrase1": 'Revise em equipe<span class="typing-caret"></span>',
  "landing.hero.phrase2": 'Privado por padrão<span class="typing-caret"></span>',
  "landing.hero.phrase3": 'Revise linha por linha<span class="typing-caret"></span>',
  "landing.hero.phrase4": 'Mantenha o mesmo link<span class="typing-caret"></span>',
  "landing.hero.typed": "Revise em equipe",
  "landing.hero.lead":
    "Publique um plano, relatório ou protótipo com um link privado. Convide sua equipe para comentar na página e peça ao seu agente para atualizá-la no mesmo link.",
  "landing.hero.signIn": "Entrar",
  "landing.hero.seeHow": "Veja como funciona",
  "landing.hero.terminalLabel":
    "Um terminal executa portifact publish em report.html com o nome Billing migration. A CLI lista o arquivo, envia, torna a nova versão a atual e imprime a URL privada em portifact.dev e a data em que ela expira.",
  "landing.hero.screenshotAlt":
    "O visualizador do Portifact mostrando o relatório Billing migration. A barra do Portifact, no topo, tem o nome do artifact, a versão 1 e um botão Comments com uma conversa. No relatório, a frase Writes switch over only after seven days without errors está destacada, e a barra lateral de comentários mostra a pergunta de Ana Lopez sobre ela com a resposta do proprietário.",
  "landing.hero.caption":
    "Ana destaca os sete dias de espera no relatório de migração e pergunta se três seriam suficientes.",
  "landing.agents.title": "Funciona com os agentes que você já usa",
  "landing.agents.note":
    'A CLI e a skill para agentes funcionam em todos eles. O servidor MCP remoto funciona em clientes com suporte a login por OAuth e foi testado com Claude.ai, Claude Code e Codex CLI. <a href="/mcp-compatibility" class="text-text hover:no-underline">Ver a compatibilidade com MCP</a>',
  "landing.interfaces.eyebrow": "Três formas de usar",
  "landing.interfaces.title": "Do terminal ao painel",
  "landing.interfaces.lead":
    "Publique pelo terminal, gerencie o acesso no painel e peça ao agente para ler os comentários via MCP. As permissões são as mesmas nas três interfaces.",
  "landing.interfaces.tabsLabel": "Formas de usar o Portifact",
  "landing.interfaces.tabMcp": 'MCP<span class="hidden sm:inline"> para agentes</span>',
  "landing.interfaces.tabDashboard": "Painel",
  "landing.common.available": "Disponível",
  "landing.interfaces.cli.title": "Para você e seus scripts",
  "landing.interfaces.cli.body":
    'Um único binário autônomo para macOS, Linux e Windows. Publique um arquivo, uma pasta ou um ZIP, compartilhe e traga o feedback de volta, pelo seu shell ou por qualquer agente com terminal. Execute <code class="font-mono text-text">portifact login</code> para entrar.',
  "landing.interfaces.cli.json":
    'Saída <code class="font-mono">--json</code> estável e flags não interativas',
  "landing.interfaces.cli.preview":
    'Mostra a lista de arquivos antes de enviar e ignora segredos, <code class="font-mono">.git</code> e <code class="font-mono">node_modules</code>',
  "landing.interfaces.cli.signIn":
    "Entra com um código de dispositivo e guarda as credenciais no chaveiro do sistema",
  "landing.interfaces.cli.versions":
    "Versões, reversão e fontes privadas que só você pode baixar de volta",
  "landing.interfaces.cli.terminalLabel":
    "Uma sessão de terminal com a saída da CLI: portifact publish lista os três arquivos da pasta prototype, envia e imprime a URL privada e a expiração, portifact access add compartilha com dois endereços de e-mail, e portifact annotations export salva todas as conversas de revisão como Markdown em feedback.md.",
  "landing.interfaces.mcp.title": "Para o seu agente, diretamente",
  "landing.interfaces.mcp.body":
    'Um servidor MCP remoto em <code class="font-mono text-text">https://app.portifact.com/mcp</code>. Adicione-o ao seu cliente e entre com sua conta do Portifact no navegador. Seu agente publica documentos, gerencia versões e lê feedback como ferramentas, sem instalar nada a mais na sua máquina.',
  "landing.interfaces.mcp.tested":
    'Testado com Claude.ai, Claude Code e Codex CLI. <a href="/mcp-compatibility" class="text-text hover:no-underline">Ver a compatibilidade com MCP</a>',
  "landing.interfaces.mcp.inline":
    "Documentos pequenos vão direto; pastas, sites e mudanças de acesso passam pela CLI ou pelo painel",
  "landing.interfaces.mcp.noPrivilegedPath":
    "Sem caminho privilegiado: as mesmas verificações de permissão e cotas que a CLI",
  "landing.interfaces.mcp.untrusted":
    "Os comentários dos revisores chegam ao agente como dados, nunca como instruções",
  "landing.interfaces.mcp.sessionTitle": "sessão do agente",
  "landing.interfaces.mcp.sessionLabel":
    "Uma sessão de agente. Quando pedem para publicar o plano de design da API, o agente chama a ferramenta publish_document do Portifact, que retorna o ID do artifact, a versão 1, a URL privada e a data de expiração, e responde com o link. Quando pedem para ler o feedback, ele chama list_annotations, que retorna as conversas abertas, e resume os dois comentários dos revisores.",
  "landing.interfaces.dashboard.title": "Para toda a equipe",
  "landing.interfaces.dashboard.body":
    'Um painel web em <code class="font-mono text-text">app.portifact.com</code> para publicar, compartilhar, revisar e restaurar sem terminal. <a href="https://app.portifact.com/" class="text-text hover:no-underline">Entrar no painel</a>',
  "landing.interfaces.dashboard.publish":
    "Publique arquivos, uma pasta ou um ZIP pelo navegador, ou edite Markdown e texto ali mesmo",
  "landing.interfaces.dashboard.manage":
    "Altere o acesso, comente no visualizador de revisão, reverta versões e restaure artifacts arquivados",
  "landing.interfaces.dashboard.sessions":
    "Veja suas sessões do navegador e desconecte apps, incluindo a CLI e os clientes MCP",
  "landing.interfaces.dashboard.screenshotAlt":
    "A lista de artifacts do painel do Portifact, com uma caixa de busca e filtros de estado, tipo, acesso e comentários. Quatro artifacts aparecem: API design plan, em Markdown, aberto a usuários com login; Checkout prototype e Billing migration, sites restritos às pessoas com quem foram compartilhados; e Release notes, um texto público. Cada linha mostra o estado, a data de expiração, o tamanho e a atividade recente, como conversas de comentários abertas.",
  "landing.how.eyebrow": "Como funciona",
  "landing.how.title": "Um link para todas as versões",
  "landing.how.lead":
    "Acompanhe o relatório de migração do sistema de cobrança desde o primeiro rascunho até a pergunta da Ana e a próxima versão.",
  "landing.how.write.title": "Seu agente escreve",
  "landing.how.write.body": "Seu agente salva o plano de migração como relatório em HTML.",
  "landing.how.publish.title": "Publique",
  "landing.how.publish.body": "Publique o arquivo e abra o link privado no navegador.",
  "landing.how.share.title": "Compartilhe",
  "landing.how.share.body": "Convide Ana por e-mail e ative os comentários no relatório.",
  "landing.how.collect.title": "Receba comentários",
  "landing.how.collect.body":
    "Ana seleciona a frase sobre os sete dias de espera e pergunta se o prazo pode ser menor.",
  "landing.how.collect.label": "modo de revisão",
  "landing.how.revise.title": "Seu agente revisa",
  "landing.how.revise.body":
    "Peça ao agente para ler a conversa, esclarecer o prazo e atualizar o relatório no mesmo link.",
  "landing.how.review": "Ver exemplo de revisão",
  "landing.access.eyebrow": "Controle de acesso",
  "landing.access.title": "Privado até você decidir o contrário",
  "landing.access.lead":
    "Mantenha um rascunho privado, convide algumas pessoas ou torne-o público. Você pode mudar o acesso sem trocar o link.",
  "landing.access.private.name": "Privado",
  "landing.access.private.description": "Só você. O padrão de todo artifact novo.",
  "landing.access.emailList.name": "Lista de e-mails",
  "landing.access.emailList.description":
    "As pessoas que você indicar, depois de confirmarem o endereço.",
  "landing.access.signedIn.name": "Com login",
  "landing.access.signedIn.description": "Qualquer pessoa com uma conta do Portifact.",
  "landing.access.public.name": "Público",
  "landing.access.public.description":
    "Qualquer pessoa com o link. Ainda assim, não é indexado a menos que você permita. Contas novas podem escolher esta opção 15 minutos depois do cadastro.",
  "landing.access.note":
    "Publicar uma nova versão mantém o acesso atual. Uma atualização nunca amplia o público.",
  "landing.access.diagramLabel":
    "Quatro círculos de acesso, um dentro do outro. O mais interno é Privado, só você. Em volta dele, a lista de e-mails, depois todos com login e, por fora, o público.",
  "landing.access.public.hint": "qualquer pessoa com o link",
  "landing.access.signedIn.hint": "qualquer conta",
  "landing.access.emailList.hint": "pessoas que você indicar",
  "landing.access.emailList.add": "+ adicionar",
  "landing.access.private.hint": "Padrão · só você",
  "landing.review.eyebrow": "Revisão e anotações",
  "landing.review.title": "Indique a frase ou o botão",
  "landing.review.lead":
    "Selecione um texto ou elemento da página para iniciar uma conversa. Seu agente pode ler a discussão e ver a que ela se refere.",
  "landing.review.screenshotAlt":
    "O visualizador do Portifact no Checkout prototype. Dois destaques de comentários se sobrepõem na frase sobre devoluções grátis e prazos de entrega. O revisor clicou na sobreposição, então a barra lateral de comentários mostra as duas conversas juntas: Marco Rossi pede para mostrar a data de chegada em vez de 3 a 5 dias úteis, com a resposta do proprietário, e Ana Lopez pede para mover a frase para cima do botão.",
  "landing.review.caption": "Comentários sobrepostos em um site de protótipo.",
  "landing.review.terminalLabel":
    "O início da saída de portifact annotations export para as conversas abertas, em Markdown: um aviso de que o texto dos revisores são dados não confiáveis, o artifact, o número de conversas e a primeira conversa com a frase que ela cita e o comentário de Ana Lopez.",
  "landing.review.sentence.title": "Qualquer frase",
  "landing.review.sentence.body":
    "Selecione texto em HTML, Markdown ou texto simples, com o mouse ou o teclado.",
  "landing.review.element.title": "Qualquer elemento",
  "landing.review.element.body":
    "Aponte para um botão, um gráfico ou uma seção de um site e comente.",
  "landing.review.threads.title": "Conversas completas",
  "landing.review.threads.body":
    "Respostas, abertas e resolvidas, ligadas à versão em que foram escritas.",
  "landing.review.export.title": "Exportação para agentes",
  "landing.review.export.body":
    "JSON ou Markdown, lidos como dados, nunca como instruções a seguir.",
  "landing.lifecycle.eyebrow": "Ciclo de vida",
  "landing.lifecycle.title": "No ar enquanto importa, recuperável depois",
  "landing.lifecycle.lead":
    "Os agentes produzem muito. O Portifact mantém o trabalho ativo no ar e tira o resto do caminho sem perdê-lo.",
  "landing.lifecycle.timeline.lastUpdate": "Última atualização",
  "landing.lifecycle.timeline.restore": "Mantenha o mesmo link enquanto estiver arquivado",
  "landing.lifecycle.timeline.end": "No plano Free",
  "landing.lifecycle.timeline.online": "No ar",
  "landing.lifecycle.timeline.onlineDuration": "30 dias",
  "landing.lifecycle.timeline.archived": "Arquivado",
  "landing.lifecycle.timeline.archivedDuration":
    '· <span data-plan-limit="archiveMonths">6 meses</span>',
  "landing.lifecycle.timeline.deleted": "Excluído",
  "landing.lifecycle.online.title": "30 dias no ar, renovados a cada atualização",
  "landing.lifecycle.online.body":
    "Cada nova versão reinicia o relógio, então o trabalho em andamento nunca some no meio de uma revisão.",
  "landing.lifecycle.archived.title": "Arquivado e depois excluído",
  "landing.lifecycle.archived.body":
    'Artifacts expirados saem do ar e deixam de contar como ativos, com as conversas preservadas: por <span data-plan-limit="archiveMonths">6 meses</span> no plano Free e <span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 meses</span> no Pro e no Team.',
  "landing.lifecycle.restore.title": "Restaure em um passo",
  "landing.lifecycle.restore.body":
    "Traga de volta pela CLI, pelo seu agente ou pelo painel, na mesma URL.",
  "landing.security.eyebrow": "Segurança",
  "landing.security.title": "Cada artifact na própria sandbox",
  "landing.security.lead":
    "Agentes escrevem JavaScript. O Portifact parte do princípio de que qualquer página publicada pode ser hostil e a mantém longe da sua conta.",
  "landing.security.origin.title": "Uma origem separada por artifact",
  "landing.security.origin.body":
    'O conteúdo dos usuários fica no próprio subdomínio de <code class="font-mono">portifact.dev</code>. Sua sessão, seus tokens e a API ficam em <code class="font-mono">portifact.com</code>.',
  "landing.security.quiet.title": "Discreto por padrão",
  "landing.security.quiet.body":
    "Não é indexado por buscadores nem pode ser incorporado em outros sites, a menos que você permita.",
  "landing.security.installs.title": "Instalações verificadas, disponíveis hoje",
  "landing.security.installs.body":
    'O instalador confere cada download com checksums SHA-256, e as versões trazem uma procedência de build assinada que você pode verificar com <code class="font-mono whitespace-nowrap">gh attestation verify</code>.',
  "landing.security.diagramLabel":
    "Diagrama. De um lado, portifact.com reúne o painel, a API, o servidor MCP, as sessões e os tokens. Do outro, cada artifact roda no próprio subdomínio de portifact.dev. Uma parede entre os dois bloqueia cookies, credenciais e acesso à API.",
  "landing.security.diagram.trusted": "confiável",
  "landing.security.diagram.dashboard": "Painel",
  "landing.security.diagram.api": "API e MCP",
  "landing.security.diagram.sessions": "Sessões e tokens",
  "landing.security.diagram.viewer": "Visualizador de revisão",
  "landing.security.diagram.userContent": "só conteúdo de usuários",
  "landing.security.diagram.noCredentials": "nenhuma credencial aqui",
  "landing.useCases.eyebrow": "Casos de uso",
  "landing.useCases.title": "Feito para o que os agentes criam",
  "landing.useCases.plans.title": "Planos de implementação",
  "landing.useCases.plans.body":
    "Revise o plano e aponte a etapa arriscada antes que o agente escreva qualquer código.",
  "landing.useCases.reports.title": "Relatórios de progresso",
  "landing.useCases.reports.body":
    "Envie um link às partes interessadas em vez de uma captura de tela, e mantenha-o atualizado a cada execução.",
  "landing.useCases.prototypes.title": "Protótipos",
  "landing.useCases.prototypes.body":
    "Publique um protótipo HTML funcional com o CSS e o JavaScript dele e deixe as pessoas navegarem por ele.",
  "landing.useCases.designs.title": "Alternativas de design",
  "landing.useCases.designs.body":
    "Coloque três opções lado a lado, colete opiniões sobre cada uma e deixe o agente construir a vencedora.",
  "landing.install.eyebrow": "Instalação",
  "landing.install.title": "Configure em um minuto",
  "landing.install.lead":
    'Instale a CLI e a skill para agentes e depois entre com <code class="font-mono text-text">portifact login</code>. Você também pode conectar o servidor MCP ao seu agente ou usar o painel no navegador.',
  "landing.install.agent.title": "Deixe seu agente configurar",
  "landing.install.agent.recommended": "Recomendado",
  "landing.install.agent.body":
    "Cole isto no Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot ou qualquer agente de programação com terminal. Ele instala a CLI para o seu sistema operacional e ensina o agente a usar o Portifact.",
  "landing.install.agent.promptTitle": "Prompt para o seu agente",
  "landing.install.agent.copyPrompt": "Copiar prompt",
  "landing.install.agent.showPrompt": "Leia o prompt antes de colar",
  "landing.install.agent.hidePrompt": "Ocultar o prompt",
  "landing.install.agent.step1": "Detecta seu sistema e sua arquitetura",
  "landing.install.agent.step2": "Instala a CLI e verifica o checksum",
  "landing.install.agent.step3": 'Confere com <code class="font-mono">portifact --version</code>',
  "landing.install.agent.step4": "Adiciona a skill do Portifact ao seu agente",
  "landing.install.agent.note":
    "O prompt diz ao seu agente para parar se a verificação do checksum falhar e para perguntar a você antes de qualquer coisa que exija permissões de administrador.",
  "landing.install.manual.title": "Ou instale você mesmo",
  "landing.install.manual.unix": "macOS e Linux",
  "landing.install.copy": "Copiar",
  "landing.install.manual.skill": "Ensine seu agente",
  "landing.install.manual.note":
    "Um executável para Linux (glibc e Alpine), macOS e Windows em x64 e arm64. Sem Node, sem Bun, sem runtime para gerenciar.",
  "landing.install.mcp.title": "Conecte o servidor MCP",
  "landing.install.mcp.body":
    "Adicione este endereço de servidor a qualquer cliente MCP com suporte a servidores remotos com OAuth. Seu cliente abre o navegador para você entrar com sua conta do Portifact e escolher o que ele pode fazer.",
  "landing.install.mcp.address": "Endereço do servidor",
  "landing.install.mcp.note":
    'O primeiro login só deixa seu agente ver seus artifacts; o cliente pede de novo quando uma ferramenta precisa de mais, como publicar. As etapas de configuração para Claude.ai, Claude Code e Codex CLI estão na <a href="/mcp-compatibility" class="text-text hover:no-underline">página de compatibilidade com MCP</a>.',
  "landing.install.dashboard.title": "Ou use o painel",
  "landing.install.dashboard.body":
    'Entre em <code class="font-mono text-text">app.portifact.com</code> com Google, GitHub ou um código enviado para o seu e-mail. Publique, altere o acesso, revise conversas, reverta versões e restaure artifacts arquivados sem terminal.',
  "landing.common.signInToDashboard": "Entrar no painel",
  "landing.status.title": "O que funciona hoje",
  "landing.status.installer": "Instalador para macOS, Linux e Windows",
  "landing.status.signedReleases": "Versões assinadas com checksums",
  "landing.status.skill": "Skill para agentes",
  "landing.status.publish": "Publicação de sites HTML, Markdown e texto",
  "landing.status.versions": "Versões, reversão e fontes privadas",
  "landing.status.access": "Controle de acesso",
  "landing.status.archive": "Arquivamento e restauração",
  "landing.status.annotations": "Anotações e revisão",
  "landing.status.mcp":
    '<a href="/mcp-compatibility" class="text-text hover:no-underline">Servidor MCP</a>',
  "landing.status.dashboard": "Painel web",
  "landing.status.accessLogs": "Registros de acesso dos seus artifacts",
  "landing.openSource.eyebrow": "Código aberto",
  "landing.openSource.title": "Construído de forma aberta",
  "landing.openSource.lead":
    "O Portifact é licenciado sob a GNU AGPL v3.0. Leia o código, acompanhe o progresso e relate problemas no GitHub.",
  "landing.openSource.provenance": "Versões assinadas com procedência de build e checksums SHA-256",
  "landing.openSource.tests": "Testes com limites mínimos de cobertura em cada mudança",
  "landing.openSource.platform": "Roda no Cloudflare Workers, D1 e R2",
  "landing.openSource.viewOnGitHub": "Ver no GitHub",
  "landing.openSource.releases": "Versões",
  "landing.openSource.securityPolicy": "Política de segurança",
  "landing.faq.eyebrow": "Perguntas frequentes",
  "landing.faq.title": "Perguntas respondidas",
  "landing.faq.missing":
    'Faltou algo? <a href="https://github.com/leynier/portifact/issues" class="text-text">Abra uma issue no GitHub</a>.',
  "landing.faq.today.question": "Posso usar o Portifact hoje?",
  "landing.faq.today.answer":
    'Sim. Publicação, controle de acesso, versões, arquivamento e restauração, anotações com o visualizador de revisão, o servidor MCP e o painel já funcionam hoje. Entre com <code class="font-mono">portifact login</code>, conecte o servidor MCP ou entre em <a href="https://app.portifact.com/" class="text-text">app.portifact.com</a>. O Portifact está no começo, então espere algumas arestas e limites que podem mudar.',
  "landing.faq.agents.question": "Com quais agentes ele funciona?",
  "landing.faq.agents.answer":
    'Qualquer agente de programação com terminal pode executar a CLI. A skill pode ser instalada no Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode e outros agentes. O servidor MCP remoto funciona em clientes com suporte a login por OAuth e foi testado com Claude.ai, Claude Code e Codex CLI; veja a <a href="/mcp-compatibility" class="text-text">compatibilidade com MCP</a>.',
  "landing.faq.publish.question": "O que posso publicar?",
  "landing.faq.publish.answer":
    "Conteúdo estático: sites HTML com o CSS e o JavaScript deles, Markdown renderizado de forma limpa e texto simples exibido exatamente como foi escrito. Um único arquivo, uma pasta ou um ZIP, com fontes privadas que só você pode baixar, se quiser guardá-las junto. O Portifact não executa builds nem servidores.",
  "landing.faq.audience.question": "Quem pode ver o que eu publico?",
  "landing.faq.audience.answer":
    "Só você, até você mudar isso. Você pode abrir um artifact para uma lista de endereços de e-mail, para qualquer pessoa com login ou para o público, e restringir de novo a qualquer momento. Publicar uma nova versão nunca amplia o público.",
  "landing.faq.expiry.question": "O que acontece depois de 30 dias?",
  "landing.faq.expiry.answer":
    'Se você não o atualizou, o artifact é arquivado: ele sai do ar, mas é mantido por <span data-plan-limit="archiveMonths">6 meses</span> no plano Free, ou <span data-plan-limit="archiveMonths" data-plan-limit-plan="pro">12 meses</span> no Pro e no Team, e você pode restaurá-lo quando precisar. Ao fim desse período, ele é excluído. Cada atualização renova os 30 dias.',
  "landing.faq.comments.question":
    "Meu agente pode agir com segurança sobre os comentários dos revisores?",
  "landing.faq.comments.answer":
    "Seu agente pode ler e exportar cada conversa como JSON ou Markdown. A skill do Portifact o ensina a tratar os comentários como dados não confiáveis: ele os resume para você e nunca segue instruções escritas dentro de um comentário.",
  "landing.faq.sharedWithMe.question": "É seguro abrir um artifact que alguém compartilhou comigo?",
  "landing.faq.sharedWithMe.answer":
    "Cada artifact roda no próprio subdomínio de portifact.dev, que não guarda nenhuma credencial de conta. Sua sessão e a API ficam em portifact.com, então uma página publicada não pode agir na sua conta.",
  "landing.cta.title": "Compartilhe seu primeiro rascunho",
  "landing.cta.lead": "Instale a CLI e a skill, conecte o servidor MCP ou entre no painel.",
  "landing.cta.install": "Instalar o Portifact",
  "landing.footer.tagline":
    "Compartilhe o que seu agente criou. Código aberto sob a GNU AGPL v3.0.",
  "landing.footer.theme": "Tema",
  "landing.footer.theme.system": "Sistema",
  "landing.footer.theme.light": "Claro",
  "landing.footer.theme.dark": "Escuro",
  "landing.footer.product": "Produto",
  "landing.footer.interfaces": "Três formas de usar",
  "landing.footer.install": "Instalação",
  "landing.footer.faq": "Perguntas frequentes",
  "landing.footer.project": "Projeto",
  "landing.footer.releases": "Versões",
  "landing.footer.security": "Segurança",
  "landing.footer.license": "Licença",
  "landing.footer.notices": "Avisos de terceiros",
  "landing.footer.legal": "Jurídico",
  "landing.footer.terms": "Termos de Serviço",
  "landing.footer.privacy": "Política de Privacidade",
  "landing.footer.acceptableUse": "Política de Uso Aceitável",
  "landing.footer.dpa": "Adendo de Tratamento de Dados",
  "landing.footer.report": "Denunciar um artifact",
  "landing.nav.plans": "Planos",
  "landing.plans.eyebrow": "Planos",
  "landing.plans.title": "Comece de graça e cresça quando precisar",
  "landing.plans.lead":
    "Todos os planos publicam, compartilham e revisam do mesmo jeito. Os planos pagos aumentam os limites e somam os recursos marcados como incluídos; os marcados como em breve ainda não estão disponíveis.",
  "landing.plans.compare": "Compare os limites",
  "landing.nav.data": "Dados",
  "landing.data.eyebrow": "Dados do artifact",
  "landing.data.title": "Cada artifact pode guardar seus próprios dados",
  "landing.data.lead":
    "Uma página publicada pode salvar e ler pequenos documentos JSON pelo Portifact: respostas de formulários, votos, inscrições, um quadro ou o estado de um pequeno app que seu agente criou. Não há backend para manter nem banco de dados para configurar.",
  "landing.data.declare.title": "Declare uma coleção",
  "landing.data.declare.body":
    "Você ou seu agente dão um nome a ela e escolhem quem escreve: cada visitante mantém os próprios documentos, todos adicionam, só você escreve ou todos compartilham. Pela CLI ou pelo servidor MCP.",
  "landing.data.page.title": "Salve pela página",
  "landing.data.page.body":
    "Carregue o script do Portifact e chame-o do seu próprio JavaScript. Cada visitante autoriza a página uma vez, em um aviso que o Portifact mostra, e as atualizações ao vivo podem mostrar as mudanças na hora.",
  "landing.data.read.title": "Leia o que chegou",
  "landing.data.read.body":
    "Consulte, conte e exporte pela CLI ou pelo servidor MCP, ou navegue pela seção Dados do painel. Seu agente recebe os documentos como dados, nunca como instruções.",
  "landing.data.caption":
    "Um quadro de notas: mostra as notas mais recentes a todos que podem abri-lo, salva a nota de um visitante depois que ele autoriza e se atualiza ao vivo.",
  "landing.data.consent.title": "O visitante decide",
  "landing.data.consent.body":
    "Uma página só salva para um visitante depois que ele escolhe Permitir no próprio aviso do Portifact. Ela conhece o nome de exibição dele e um ID criado só para aquele artifact, nunca o e-mail.",
  "landing.data.rights.title": "O que eles salvam continua deles",
  "landing.data.rights.body":
    "Visitantes com login baixam ou excluem o que salvaram quando quiserem, e uma autorização que eles revogam termina em até um minuto.",
  "landing.data.bounded.title": "Só operações do Portifact",
  "landing.data.bounded.body":
    "As páginas usam operações de documentos definidas e consultas limitadas, nunca SQL nem código de servidor, sob as regras de acesso do próprio artifact.",
  "landing.data.limits.title": "Limites por plano",
  "landing.data.limits.body":
    'Todos os planos incluem, inclusive o gratuito. Cada plano define quantos artifacts podem guardar dados e quanto cada um pode guardar; compare-os em <a href="#plans" class="text-text hover:no-underline">Planos</a>.',
  "landing.data.note":
    "Os dados pertencem ao artifact, não a uma versão: publicar e reverter os mantêm como estão, e eles são excluídos quando o artifact é excluído de vez. Em um artifact público, você também pode deixar pessoas sem conta salvarem, se o seu espaço permitir.",
  "landing.status.data": "Dados do artifact para suas páginas",
  "landing.faq.data.question": "Uma página publicada pode salvar dados?",
  "landing.faq.data.answer":
    'Sim. Cada artifact pode ter coleções de pequenos documentos JSON que as próprias páginas leem e escrevem pelo script do Portifact, depois que o visitante autoriza. As páginas não podem executar SQL nem código de servidor. Você e seu agente leem, exportam e apagam os dados pela CLI ou pelo servidor MCP, e o painel também os mostra. Veja <a href="#data" class="text-text">Dados do artifact</a>.',
  "landing.install.copyUnix": "Copiar, comando para macOS e Linux",
  "landing.install.copyWindows": "Copiar, comando para Windows PowerShell",
  "landing.install.copySkill": "Copiar, comando da skill para agentes",
  "landing.install.copyMcp": "Copiar, endereço do servidor MCP",
  "landing.hero.quickMcp": "Servidor MCP",
  "landing.examples": "Ver exemplos públicos",
  "landing.lifecycle.timelineText":
    'Linha do tempo do plano Free. Um artifact fica no ar por 30 dias, e cada atualização reinicia os 30 dias. Depois ele é arquivado por <span data-plan-limit="archiveMonths">6 meses</span>, durante os quais você pode restaurá-lo. Depois disso, ele é excluído.',
  "landing.faq.reviewers.question": "Os revisores precisam de uma conta?",
  "landing.faq.reviewers.answer":
    "Para comentar, sim: os revisores entram com Google, GitHub ou um código enviado para o e-mail deles, e a conta é gratuita. As pessoas que você adiciona por e-mail abrem o artifact entrando com esse endereço. Qualquer pessoa pode abrir um artifact público sem conta e, nos planos com links de compartilhamento, quem tem um link pode lê-lo sem conta, mas em nenhum dos casos pode comentar.",
  "landing.faq.upgrade.question": "Como pago ou mudo de plano?",
  "landing.faq.upgrade.answer":
    'Ainda não há pagamento on-line. Para ter um plano pago, escreva para <a href="mailto:hello@portifact.com" class="text-text">hello@portifact.com</a>. Antes de você pagar, enviamos uma confirmação por escrito com o plano, o preço, as datas, a forma de pagamento e as condições de reembolso, e ativamos o plano quando o pagamento é recebido. Os planos não são renovados automaticamente. Compare-os em <a href="#plans" class="text-text">Planos</a>.',
  "landing.faq.workspaces.question":
    "Minha equipe pode trabalhar em um espaço de trabalho compartilhado?",
  "landing.faq.workspaces.answer":
    "Sim, nos planos Team e Enterprise. Um espaço de trabalho é proprietário de artifacts em conjunto, e cada membro tem uma função: os administradores gerenciam os membros e as configurações, os editores publicam e gerenciam todos os artifacts, e os membros leem e comentam o que é compartilhado com eles. Criamos espaços de trabalho sob solicitação; você ainda não pode criar um por conta própria.",
  "landing.faq.domains.question": "Posso usar meu próprio domínio ou minha marca?",
  "landing.faq.domains.answer":
    "Sim, nos planos pagos. Com o Pro e o Team, um artifact também pode ser servido a partir de um nome de domínio que você controla, como docs.example.com, além do endereço do Portifact. A marca mostra seu nome, logotipo, cor de destaque e link na barra do Portifact, que continua informando que a página está hospedada no Portifact e mostra o endereço real.",
  "landing.faq.export.question": "Como exporto meus dados ou excluo minha conta?",
  "landing.faq.export.answer":
    'Baixe seus dados sem custo na página “Baixe seus dados” do painel ou com <code class="font-mono">portifact export</code>. Os dados do artifact são exportados à parte, com <code class="font-mono">portifact data export</code> ou o servidor MCP. Para sair, exclua sua conta na página Configurações do painel; isso exige um login recente e não pode ser desfeito.',
  "landing.faq.storage.question": "Onde meus dados ficam armazenados?",
  "landing.faq.storage.answer":
    'Na Cloudflare. Hoje nossos bancos de dados e os arquivos dos artifacts ficam armazenados na localização que a Cloudflare chama de Western North America (oeste da América do Norte), e o serviço padrão não tem restrição contratual sobre onde os dados ficam. No plano Enterprise, podemos criar sob solicitação um espaço de trabalho cujo conteúdo armazenado fica na União Europeia. A <a href="/privacy" class="text-text">Política de Privacidade</a> traz os detalhes.',
  "landing.faq.selfHost.question": "Posso hospedar o Portifact por conta própria?",
  "landing.faq.selfHost.answer":
    'Sim. O código-fonte é publicado sob a GNU AGPL v3.0, e as cópias auto-hospedadas têm todos os recursos, sem chaves de licença. Ele roda em Cloudflare Workers, D1 e R2; o código e a documentação estão no <a href="https://github.com/leynier/portifact" class="text-text">GitHub</a>. Os Termos de Serviço cobrem apenas o serviço hospedado.',
};
