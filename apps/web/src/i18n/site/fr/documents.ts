// French messages of the MCP compatibility page and the chrome of the legal pages, keyed by
// their markers. The legal texts themselves stay in English.
import type { PageMessages } from "../../markers.ts";

export const documents: PageMessages = {
  "connect.title": "Connecter votre agent",
  "connect.intro":
    "Choisissez votre client, copiez la configuration et connectez-vous à Portifact. Accordez uniquement les autorisations nécessaires.",
  "connect.connector": "Ajoutez un connecteur personnalisé avec cette URL de serveur.",
  "connect.demo": "Visite en une minute",
  "connect.publish":
    "Publiez un artifact privé depuis votre agent. Il apparaît dans votre tableau de bord avec son accès, son expiration et son activité récente.",
  "connect.review":
    "Les relecteurs sélectionnent du texte sur la page pour commenter. Les commentaires qui se chevauchent s’ouvrent ensemble dans le panneau latéral.",
  "connect.update":
    "Demandez à votre agent de lire les fils, d’y répondre et de publier la version suivante au même lien.",
  "connect.play": "Lire",
  "connect.pause": "Pause",
  "connect.restart": "Recommencer",

  // Chrome of the legal pages (terms, privacy, acceptable-use), shared across the three.
  "legal.skip": "Aller au contenu",
  "legal.home": "Accueil Portifact",
  "legal.footer.license": "Portifact est open source sous licence GNU AGPL v3.0.",
  "legal.footer.nav": "Informations légales",
  "legal.footer.terms": "Conditions",
  "legal.footer.privacy": "Confidentialité",
  "legal.footer.acceptableUse": "Utilisation acceptable",
  "legal.footer.dpa": "Sous-traitance des données",
  "legal.terms.title": "Conditions d’utilisation : Portifact",
  "legal.terms.description":
    "Les conditions d’utilisation de Portifact, le service qui publie des artifacts statiques avec contrôle d’accès et relecture.",
  "legal.privacy.title": "Politique de confidentialité : Portifact",
  "legal.privacy.description":
    "Quelles données Portifact conserve, pourquoi, pendant combien de temps, qui les traite et comment exercer vos droits.",
  "legal.acceptableUse.title": "Politique d’utilisation acceptable : Portifact",
  "legal.acceptableUse.description":
    "Ce que vous ne pouvez pas publier ni faire sur Portifact, comment signaler un abus et ce qui se passe quand les règles sont enfreintes.",
  "legal.dpa.title": "Accord de traitement des données : Portifact",
  "legal.dpa.description":
    "Les conditions dans lesquelles Portifact traite des données personnelles pour le compte de ses clients, avec les clauses contractuelles types et la liste des sous-traitants ultérieurs.",

  // MCP compatibility page.
  "gallery.title": "Galerie publique",
  "gallery.design": "Design",
  "gallery.engineering": "Ingénierie",
  "gallery.education": "Éducation",
  "gallery.research": "Recherche",
  "gallery.other": "Autres",
  "gallery.intro":
    "Découvrez les œuvres que leurs auteurs ont choisi de partager. Les noms sont déclaratifs. Ouvrez les contenus externes avec prudence.",
  "gallery.newest": "Nouveautés",
  "gallery.popular": "Les plus consultées",
  "gallery.featured": "À la une cette semaine",
  "gallery.all": "Toutes les catégories",
  "gallery.report": "Signaler",
  "gallery.previous": "Précédent",
  "gallery.next": "Suivant",
  "gallery.empty": "Aucune œuvre publique ne correspond à ces filtres.",
  "gallery.error": "Impossible de charger la galerie.",
  "gallery.loading": "Chargement de la galerie",
  "gallery.opens": "Ouvertures depuis la galerie",
  "gallery.creators": "Tous les créateurs",
  "mcp.meta.title": "Compatibilité MCP : Portifact",
  "mcp.meta.description":
    "Quels clients MCP fonctionnent avec le serveur MCP distant de Portifact, comment ils se connectent et à quoi s’attendre avec chacun.",
  "mcp.chrome.skip": "Aller au contenu",
  "mcp.chrome.home": "Accueil Portifact",
  "mcp.intro.title": "Compatibilité MCP",
  "mcp.intro.tested":
    'Dernier test le <time datetime="2026-11-08">8 novembre 2026</time>, avec Portifact 0.11.0. Le renouvellement du jeton de Codex CLI et les outils de commentaires ont été vérifiés de nouveau le même jour avec Portifact 0.13.0.',
  "mcp.intro.server":
    "Portifact fournit un serveur MCP distant à l’adresse <code>https://app.portifact.com/mcp</code> (Streamable HTTP). Ajoutez-le à votre client et connectez-vous avec votre compte Portifact dans le navigateur. La première connexion demande seulement à voir vos artifacts ; votre client redemande l’autorisation quand un outil a besoin de plus, par exemple pour publier ou supprimer.",
  "mcp.toc.title": "Sur cette page",
  "mcp.matrix.title": "Clients testés",
  "mcp.other.title": "Autres clients",
  "mcp.matrix.intro":
    "Chaque client a listé, publié, relu et supprimé un document. Les trois se connectent avec OAuth et PKCE et s’identifient avec un document de métadonnées client publié.",
  "mcp.matrix.caption": "Clients MCP testés avec Portifact",
  "mcp.matrix.client": "Client",
  "mcp.matrix.version": "Version",
  "mcp.matrix.protocol": "Protocole",
  "mcp.matrix.moreAccess": "Quand un outil a besoin de plus d’accès",
  "mcp.matrix.status": "Statut",
  "mcp.matrix.claudeAiVersion": "Web, novembre 2026",
  "mcp.matrix.notRecorded": "Non enregistré",
  "mcp.matrix.claudeAiMoreAccess": "Vous demande de l’autoriser dans le navigateur",
  "mcp.matrix.works": "Fonctionne",
  "mcp.matrix.claudeCodeMoreAccess":
    "Vous indique d’exécuter <code>/mcp</code> et de vous reconnecter",
  "mcp.matrix.codexMoreAccess":
    "L’appel échoue ; reconnectez-vous avec les autorisations nécessaires",
  "mcp.claudeAi.body":
    "Ajoutez un connecteur personnalisé avec l’adresse du serveur et connectez-vous. À la connexion, vous choisissez ce que Claude peut faire : la lecture et la publication sont activées au départ, et vous pouvez activer le reste. S’il a besoin plus tard de quelque chose que vous avez laissé désactivé, il vous demande de l’autoriser. Le connecteur affiche 24 outils : 9 qui ne font que lire et 15 qui écrivent ou suppriment.",
  "mcp.claudeCode.body":
    "Ajoutez le serveur avec <code>claude mcp add --transport http portifact https://app.portifact.com/mcp</code>, puis choisissez-le dans <code>/mcp</code> et connectez-vous. Quand un outil a besoin d’un accès que vous n’avez pas encore accordé, l’appel échoue avec un message qui nomme l’autorisation manquante. Exécutez <code>/mcp</code>, choisissez Re-authenticate et accordez-la ; Claude Code conserve ce que vous avez autorisé auparavant. Les exécutions non interactives (<code>claude -p</code>) ne peuvent pas se connecter, faites-le donc d’abord dans une session interactive.",
  "mcp.codex.body":
    "Ajoutez le serveur avec <code>codex mcp add portifact --url https://app.portifact.com/mcp</code> ; Codex lance la connexion aussitôt, et vous y choisissez ce qu’il peut faire. Codex ne demande pas plus d’accès de lui-même : activez donc tout ce dont votre agent aura besoin, ou reconnectez-vous avec les autorisations nécessaires, par exemple :",
  "mcp.codex.comments":
    "Ajoutez <code>annotations:read</code>, <code>annotations:write</code> ou <code>annotations:moderate</code> pour les outils de commentaires ; avec les trois, Codex a activé les commentaires, commenté, répondu, résolu et exporté les commentaires d’un document. Codex vous demande d’approuver les outils qui suppriment avant de les exécuter. Il renouvelle son accès de lui-même quand le jeton, valable une heure, expire.",
  "mcp.other.body":
    'Tout client qui prend en charge les serveurs MCP distants avec OAuth devrait fonctionner : Portifact suit la spécification d’autorisation MCP du 2026-07-28 et accepte aussi l’enregistrement dynamique des clients et les révisions du protocole de 2025. Si le vôtre ne fonctionne pas, la CLI <code>portifact</code> et la skill pour agents fonctionnent dans tout agent doté d’un shell. Faites-le-nous savoir sur <a href="https://github.com/leynier/portifact/issues">GitHub</a>.',
  "mcp.footer.license": "Portifact est open source sous licence GNU AGPL v3.0.",
  "mcp.footer.nav": "Informations légales",
  "mcp.footer.terms": "Conditions",
  "mcp.footer.privacy": "Confidentialité",
  "mcp.footer.acceptableUse": "Utilisation acceptable",
  "mcp.footer.dpa": "Sous-traitance des données",
  "connect.meta.title": "Connecter votre agent : Portifact",
  "connect.copyClaudeCode": "Copier, commande de Claude Code",
  "connect.copyCodex": "Copier, commandes de Codex CLI",
  "connect.copyCursor": "Copier, configuration de Cursor",
  "connect.copyConnector": "Copier, URL du serveur pour ChatGPT et Claude.ai",
  "connect.publishAlt":
    "La liste des artifacts du tableau de bord Portifact avec quatre artifacts, chacun avec son accès, son état, sa date d’expiration et son activité récente.",
  "connect.reviewAlt":
    "La visionneuse Portifact sur le prototype de paiement, avec deux surlignages de commentaires qui se chevauchent et les deux fils ouverts dans le panneau des commentaires.",
  "connect.updateAlt":
    "La visionneuse Portifact sur le rapport de migration de la facturation, avec une phrase surlignée, la question d’un relecteur à son sujet et la réponse du propriétaire dans le panneau des commentaires.",
  "gallery.meta.title": "Galerie publique : Portifact",
};
