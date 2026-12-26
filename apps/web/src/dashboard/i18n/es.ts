// Spanish messages of the dashboard (neutral Latin American Spanish), with the same keys as en.ts.
// Titles and buttons have no trailing period; no em dashes.
import { planTextEs } from "../../plans/i18n/es.ts";
import type { Catalog } from "./en.ts";

export const es = {
  ...planTextEs,
  "qr.title": "Código QR",
  "qr.hint": "Quien escanee este código tendrá el mismo acceso que quien reciba el enlace.",
  "qr.copy": "Copiar imagen",
  "qr.full": "Pantalla completa",
  "qr.failed": "No se pudo abrir o guardar la imagen.",
  "qr.png": "PNG",
  "qr.svg": "SVG",
  "gallery.title": "Galería pública",
  "gallery.design": "Diseño",
  "gallery.engineering": "Ingeniería",
  "gallery.education": "Educación",
  "gallery.research": "Investigación",
  "gallery.other": "Otros",
  "gallery.hint":
    "Cualquiera podrá descubrir esta versión y tu nombre público de inmediato. Reutiliza el nombre en este espacio para agrupar tus obras. Cada versión requiere una nueva publicación. Límite de 20 por espacio.",
  "gallery.byline": "Nombre público o alias",
  "gallery.category": "Categoría",
  "gallery.publish": "Publicar esta versión en la galería",
  "gallery.withdraw": "Retirar de la galería",
  "gallery.listed": "Publicada en la galería pública",
  "gallery.withdrawn": "Retirada de la galería pública",
  "gallery.invalid": "Usa letras, números, espacios, puntos, apóstrofos o guiones.",
  "live.title": "Revisión en vivo",
  "live.count": "Viendo ahora: {count}",
  "live.offline": "Reconectando…",
  "live.typing": "Escribiendo…",
  "live.share": "Compartir mi nombre y avisar cuando escribo",
  "live.private": "Solo los miembros del espacio ven tu identidad. Los demás ven un contador.",
  "live.follow": "Seguir las versiones nuevas",
  "live.hint": "Cambiar automáticamente cuando no estés editando ni consultando el historial.",
  "semantic.title": "Búsqueda con IA",
  "semantic.related": "Artefactos relacionados",
  "semantic.close": "Cerrar",
  "semantic.mode": "Modo de búsqueda",
  "semantic.meaning": "Significado",
  "semantic.hybrid": "Palabras y significado",
  "semantic.enable": "Activar en este espacio",
  "semantic.disable": "Desactivar en este espacio",
  "semantic.unavailable": "La búsqueda con IA no está disponible en esta región.",
  "semantic.ask": "Pide a un administrador que active la búsqueda con IA en este espacio.",
  "semantic.disclosure":
    "Permite que editores y administradores envíen consultas, nombres y texto inicial de hasta 40 artefactos recientes a Cloudflare Workers AI en cada búsqueda, incluidas las de artefactos relacionados. El espacio admite 50 búsquedas al día.",
  "inbox.title": "Bandeja de entrada",
  "inbox.hint": "Actividad reciente de este espacio, hasta 50 novedades.",
  "inbox.kind": "Tipo",
  "inbox.artifact": "Artefacto",
  "inbox.all": "Todo",
  "inbox.unread": "Sin leer",
  "inbox.comment": "Comentario",
  "inbox.reply": "Respuesta",
  "inbox.pending": "Sugerencia",
  "inbox.accepted": "Aceptada",
  "inbox.rejected": "Rechazada",
  "inbox.review": "Solicitud de revisión",
  "inbox.clear": "Marcar todo como leído",
  "inbox.loading": "Cargando la actividad",
  "inbox.loadFailed": "No se pudo cargar la bandeja de entrada",
  "inbox.markFailed": "No se pudo marcar la actividad como leída",
  "inbox.emptyAll.title": "Todavía no hay nada aquí",
  "inbox.emptyAll.body":
    "Aquí aparecen los comentarios, respuestas, sugerencias y solicitudes de revisión de tus artifacts.",
  "inbox.noMatch": "Ninguna actividad coincide con estos filtros",
  "inbox.clearFilters": "Borrar filtros",
  "origin.label": "Origen",
  "origin.mcp": "Agente (MCP)",
  "origin.api": "API o CLI",
  "origin.web": "Panel",
  "app.title": "Portifact",
  "policies.anonymousData.legend": "Guardar datos sin cuenta",
  "policies.anonymousData.hint":
    "Si las páginas de los artefactos públicos del espacio de trabajo pueden guardar lo que escriben personas sin cuenta. Los editores lo siguen eligiendo en cada artefacto, tras una verificación humana. Permitirlo requiere la función de políticas en el plan del espacio de trabajo.",
  "policies.anonymousData.forbidden": "Solo visitantes con sesión iniciada",
  "policies.anonymousData.forbiddenHint":
    "Las páginas solo guardan para quienes iniciaron sesión y lo permitieron.",
  "policies.anonymousData.allowed": "También personas sin cuenta",
  "policies.anonymousData.allowedHint":
    "Los editores pueden abrir los datos de un artefacto público a cualquiera. Nadie se conoce por su nombre, así que modera lo que se guarda.",
  "audit.kind.dataWritersAnyone": "Permitió que personas sin cuenta guarden datos desde la página",
  "audit.kind.dataWritersSignedIn":
    "Limitó guardar datos desde la página a visitantes con sesión iniciada",
  "audit.policy.anonymousData":
    "{value, select, true {personas sin cuenta pueden guardar datos} other {solo visitantes con sesión iniciada guardan datos}}",
  "artifactData.writers.label": "Quién guarda desde la página",
  "artifactData.writers.signedIn": "Visitantes con sesión iniciada",
  "artifactData.writers.anyone": "Cualquiera, también personas sin cuenta",
  "dataGrant.anonymous.title": "¿Permitir que {host} guarde lo que escribes, sin cuenta?",
  "dataGrant.anonymous.learns":
    "La página solo conoce un ID para este artefacto: ni nombre, ni correo, ni cuenta.",
  "dataGrant.anonymous.lasts": "Esto dura {days} días en este navegador.",
  "dataGrant.anonymous.noAccount":
    "Sin cuenta, Portifact no guarda un historial que puedas abrir tú mismo. La página puede mostrarte lo que guardaste mientras dure este permiso. También puedes escribir a quienes administran este artifact o a privacy@portifact.com; Portifact ayuda cuando puede verificar qué datos te conciernen.",
  "dataGrant.anonymous.signIn": "Iniciar sesión en su lugar",
  "dataGrant.anonymous.signInTitle": "Inicia sesión para guardar",
  "dataGrant.anonymous.closed":
    "Este artefacto solo guarda para personas que inician sesión. Inicia sesión y vuelve a elegir guardar.",
  "dataGrant.anonymous.humanNeeded":
    "Completa la verificación rápida de que eres humano y la página podrá guardar lo que escribes.",
  "dataGrant.anonymous.humanFailed":
    "La verificación de que eres humano no se superó. Vuelve a pulsar Permitir.",
  "dataGrant.anonymous.humanUnavailable":
    "La verificación de que eres humano no pudo ejecutarse en este navegador. Inicia sesión para guardar.",
  "sharedData.ask": "Preguntar al propietario",
  "sharedData.askNamed": "Preguntar a quienes gestionan {name}",
  "sharedData.askTitle": "Preguntar por lo que guardaste en {name}",
  "sharedData.askBody":
    "Quienes gestionan este artifact reciben un correo que te nombra solo por el ID que guardan sus datos, nunca por tu nombre ni tu correo.",
  "sharedData.askKind": "¿Qué pides?",
  "sharedData.askAccess": "Una copia de lo que guardé",
  "sharedData.askErasure": "Borrar lo que guardé",
  "sharedData.askSend": "Enviar la solicitud",
  "sharedData.askFailed": "No se envió la solicitud",
  "sharedData.askReceived":
    "Recibimos tu solicitud sobre {name}. Quienes lo gestionan recibirán un correo lo antes posible",
  "sharedData.downloadContinue": "Continuar la descarga",
  "sharedData.downloadContinueNamed": "Continuar la descarga de lo que guardaste en {name}",
  "sharedData.downloadRestart": "Empezar de nuevo",
  "sharedData.downloadRestartNamed": "Empezar de nuevo la descarga de {name}",
  "sharedData.downloadPaused": "Descarga en pausa",
  "sharedData.downloadPausedAllowance":
    "{count, plural, one {# documento descargado hasta ahora.} other {# documentos descargados hasta ahora.}} Se agotó la asignación de hoy para tus datos en este artefacto. Continúa mañana, después de la medianoche UTC, y la descarga seguirá donde se detuvo.",
  "sharedData.downloadPausedError":
    "{count, plural, one {# documento descargado hasta ahora.} other {# documentos descargados hasta ahora.}} El resto no se descargó. Continúa y la descarga seguirá donde se detuvo.",
  "sharedData.downloadedAll": "Se descargó todo lo que guardaste en {name} ({count} documentos)",
  "dataGrant.viewer.saving": "Esta página guarda lo que escribes",
  "dataGrant.viewer.savingHint":
    "Te conoce por tu nombre visible y un ID para este artifact. Puedes detenerlo cuando quieras.",
  "dataGrant.viewer.stop": "Dejar de guardar en mi nombre",
  "dataGrant.viewer.marker": "Guardando como tú",
  "dataGrant.close": "Cerrar",
  "dataGrant.viewer.stopped": "Esta página ya no guarda en tu nombre",
  "sharedData.download": "Descargar lo que guardé",
  "sharedData.downloadNamed": "Descargar lo que guardaste en {name}",
  "sharedData.downloaded": "Guardado {file}",
  "sharedData.downloadFailed": "La descarga no se completó",
  "sharedData.nothingSaved": "No guardaste nada en {name}",
  "sharedData.deleteMine": "Eliminar lo que guardé",
  "sharedData.deleteMineNamed": "Eliminar lo que guardaste en {name}",
  "sharedData.deleteTitle": "¿Eliminar lo que guardaste en {name}?",
  "sharedData.deleteBody":
    "Cada documento que creaste ahí se elimina para siempre, con las ediciones que otros le hicieron después. Tus ediciones en documentos de otras personas se quedan, sin tu nombre.",
  "sharedData.deleteFailed": "No se pudo completar la eliminación",
  "sharedData.eraseStarted":
    "Se está eliminando lo que guardaste en {name}. Continúa aunque cierres esta página.",
  "sharedData.erasing":
    "{count, plural, one {Eliminando lo que guardaste: # documento hasta ahora} other {Eliminando lo que guardaste: # documentos hasta ahora}}",
  "sharedData.erased":
    "{count, plural, one {Lo que guardaste se eliminó el {date} (# documento)} other {Lo que guardaste se eliminó el {date} (# documentos)}}",
  "sharedData.eraseFailed":
    "La eliminación de lo que guardaste no se completó. Puedes pedirla de nuevo.",
  "dataGrant.frame.granted": "Esta página ya puede guardar lo que escribes",
  "dataGrant.frame.saving": "Guardando tu elección",
  "dataGrant.frame.unavailable": "Guardar no está disponible en este marco",
  "dataGrant.frame.unavailableHint":
    "Este navegador impide que el marco recuerde tu elección. Abre el artifact en su propia pestaña y permítelo ahí.",
  "dataGrant.frame.openTab": "Abrir en una pestaña nueva",
  "dataGrant.pageTitle": "Guardar lo que escribes",
  "dataGrant.title": "¿Permitir que {host} guarde lo que escribes?",
  "dataGrant.ownerPerson": "Publicado por {name}",
  "dataGrant.ownerWorkspace": "Publicado por el espacio de trabajo {name}",
  "dataGrant.learns":
    "La página te conocerá como {name}, con un ID solo para este artifact. Nunca sabrá tu correo.",
  "dataGrant.learnsNoName":
    "La página te conocerá solo por un ID para este artifact, sin nombre, porque tu cuenta no tiene uno. Nunca sabrá tu correo.",
  "dataGrant.managers":
    "Las personas que gestionan este artifact pueden leer todo lo que se guarde ahí.",
  "dataGrant.moves": "Si el artifact pasa a otro propietario, lo que guardaste se mueve con él.",
  "dataGrant.deletion":
    "Si eliminas tu cuenta, lo que creaste ahí se elimina, junto con las ediciones que otros hicieron después. Tus ediciones en entradas de otras personas se quedan, sin tu nombre.",
  "dataGrant.lasts": "Dura {days} días en este navegador, hasta que cierres sesión o lo revoques.",
  "dataGrant.rights": "Ver lo que compartiste y revocarlo",
  "dataGrant.allow": "Permitir",
  "dataGrant.notNow": "Ahora no",
  "dataGrant.loading": "Cargando",
  "dataGrant.unavailable": "Esta solicitud no se puede usar",
  "dataGrant.unavailableHint": "Abre el artifact de nuevo y elige guardar desde ahí.",
  "dataGrant.failed": "No se pudo completar el permiso",
  "dataGrant.legal.terms": "Términos del servicio",
  "dataGrant.legal.acceptableUse": "Política de uso aceptable",
  "dataGrant.legal.privacy": "Política de privacidad",
  "dataGrant.legal.notice":
    "Portifact aloja esta página y muestra este control. La {privacy} explica lo que Portifact guarda. El enlace se abre en una pestaña nueva.",
  "dataGrant.legal.statement":
    "Al elegir Permitir, confirmas que tienes 18 años o más y aceptas los {terms} y la {acceptableUse} para lo que guardes aquí. Los enlaces se abren en una pestaña nueva.",
  "sharedData.title": "Datos que compartiste",
  "sharedData.description":
    "Páginas de artifacts que pueden conocerte y guardar lo que escribes. Revocar lo detiene en un minuto; lo que guardaste se queda con el artifact.",
  "sharedData.listTitle": "Páginas que permitiste",
  "sharedData.loading": "Cargando lo que compartiste",
  "sharedData.failed": "No se pudieron cargar tus datos compartidos",
  "sharedData.empty": "Aún no has compartido nada",
  "sharedData.emptyHint":
    "Cuando la página de un artifact pida guardar lo que escribes y lo permitas, aparecerá aquí.",
  "sharedData.artifact": "Artifact",
  "sharedData.since": "Permitido desde",
  "sharedData.status": "Estado",
  "sharedData.actions": "Acciones",
  "sharedData.gone": "El artifact ya no está disponible",
  "sharedData.open": "Permitido hasta {date}",
  "sharedData.ended": "Terminado",
  "sharedData.revoke": "Revocar",
  "sharedData.revokeNamed": "Revocar {name}",
  "sharedData.revoked": "{name} ya no puede guardar en tu nombre",
  "sharedData.confirmTitle": "¿Revocar {name}?",
  "sharedData.confirmBody":
    "La página deja de conocerte y de guardar en tu nombre en un minuto, en todos los navegadores. Lo que guardaste se queda con el artifact.",
  "sharedData.cancel": "Cancelar",
  "sharedData.revokeFailed": "No se pudo revocar",
  "sharedData.more": "Mostrar más",
  "app.pageTitle": "{page} · Portifact",
  "shell.skipLink": "Saltar al contenido",
  "shell.navigation": "Principal",
  "shell.home": "Panel de Portifact",
  "shell.artifacts": "Artifacts",
  "shell.usageLink": "Uso",
  "shell.appsLink": "Apps",
  "shell.webhooksLink": "Webhooks",
  "shell.settingsLink": "Configuración",
  "shell.profileLink": "Perfil",
  "shell.openNavigation": "Abrir navegación",
  "shell.closeNavigation": "Cerrar navegación",
  "shell.collapseSidebar": "Contraer barra lateral",
  "shell.expandSidebar": "Expandir barra lateral",
  "shell.resizeSidebar": "Cambiar el tamaño de la barra lateral",
  "shell.signOut": "Cerrar sesión",
  "shell.signingOut": "Cerrando tu sesión.",
  "shell.signOutFailed": "No se pudo cerrar la sesión. Inténtalo de nuevo.",
  "shell.publishLink": "Publicar",
  "shell.dismiss": "Descartar mensaje",
  "theme.legend": "Tema",
  "theme.system": "Sistema",
  "theme.light": "Claro",
  "theme.dark": "Oscuro",
  "copy.done": "Copiado al portapapeles",
  "copy.failed": "El navegador bloqueó el portapapeles. Selecciona el texto y cópialo manualmente.",
  "copy.copied": "Copiado",
  "shell.loadingAccount": "Cargando tu cuenta",
  "shell.capacity.title": "Portifact está protegiendo su capacidad",
  "shell.capacity.new_artifacts":
    "La creación de artifacts nuevos está en pausa por ahora. Las actualizaciones de tus artifacts siguen funcionando y tus artifacts siguen en línea.",
  "shell.capacity.publishing":
    "Las cargas nuevas están en pausa por ahora, y puede que los comentarios nuevos también. Tus artifacts siguen en línea, y todavía puedes leer, exportar, eliminar, renovar y reducir el acceso.",

  "language.title": "Idioma",
  "language.hint":
    "El idioma del panel, de las páginas de inicio de sesión y de los correos que Portifact te envía.",
  "language.label": "Idioma",
  "language.description": "Se guarda en tu cuenta, así que tus otros dispositivos también lo usan.",
  "language.changed": "El panel ahora está en español.",
  "language.loadFailed": "No se pudo cargar el idioma. Revisa tu conexión e inténtalo de nuevo.",
  "language.saveFailed":
    "El idioma cambió en este navegador, pero tu cuenta no pudo guardarlo. Inténtalo de nuevo más tarde.",

  "list.title": "Artifacts",
  "list.description":
    "Abre un artifact para gestionar el acceso, revisar comentarios o publicar una nueva versión.",
  "list.loading": "Cargando tus artifacts",
  "list.caption": "Tus artifacts",
  "list.column.name": "Nombre",
  "list.column.state": "Estado",
  "list.column.expires": "Vence",
  "list.column.usage": "Tamaño",
  "list.column.activity": "Actividad",
  "list.column.actions": "Acciones rápidas",
  "list.noVersion": "Sin versión",
  "list.versions": "{count, plural, one {# versión guardada} other {# versiones guardadas}}",
  "list.updated": "Actualizado {date}",
  "list.openThreads":
    "{count, plural, =0 {Sin hilos abiertos} one {# hilo abierto} other {# hilos abiertos}}",
  "list.lastComment": "Comentarios modificados {date}",
  "list.trafficNote": "El tráfico se cuenta para toda tu cuenta, no por artifact.",
  "list.trafficLink": "Ver uso",
  "list.loadMore": "Cargar más",
  "list.loadingMore": "Cargando más artifacts",
  "list.count": "{count, plural, one {Mostrando # artifact} other {Mostrando # artifacts}}",
  "list.empty.title": "Todavía no hay artifacts",
  "list.error.title": "No se pudieron cargar tus artifacts",
  "list.refreshFailed.title": "No se pudo actualizar la lista",
  "list.refreshFailed.body":
    "Muestra lo último que se cargó. Portifact lo intentará de nuevo en breve.",
  "list.never": "Nunca",
  "list.pinned": "Fijado",
  "list.column.access": "Acceso",
  "list.captionFiltered": "Tus artifacts que coinciden con la búsqueda y los filtros",
  "list.countFiltered":
    "{count, plural, one {Mostrando # artifact que coincide} other {Mostrando # artifacts que coinciden}}",
  "list.searching": "Buscando en tus artifacts",
  "list.noMatch.title": "Ningún artifact coincide",
  "list.noMatch.body": "Prueba otra búsqueda o borra los filtros para ver todos los artifacts.",
  "list.access.public": "Público",
  "list.access.authenticated": "Usuarios con sesión iniciada",
  "list.access.restricted": "Restringido",
  "list.annotations.off": "Comentarios desactivados",
  "list.annotations.open": "Comentarios abiertos",
  "list.annotations.locked": "Comentarios bloqueados",
  "list.filter.label": "Buscar y filtrar artifacts",
  "list.filter.search": "Buscar",
  "list.filter.searchPlaceholder": "Nombre o ID",
  "list.filter.clearSearch": "Borrar la búsqueda",
  "list.filter.searchTooLong": "Busca como máximo {max} caracteres",
  "list.filter.state": "Estado",
  "list.filter.type": "Tipo",
  "list.filter.access": "Acceso",
  "list.filter.annotations": "Comentarios",
  "list.filter.expiring": "Vencimiento",
  "list.expiring.soon": "Vence en 3 días o menos",
  "list.filter.any": "Cualquiera",
  "list.filter.open": "Filtros",
  "list.filter.activeCount": "activos",
  "list.filter.sheetTitle": "Filtrar artifacts",
  "list.filter.close": "Cerrar los filtros",
  "list.filter.done": "Listo",
  "list.filter.clear": "Borrar filtros",
  "list.content.short": "Contenido",
  "list.content.toggle": "Buscar dentro del contenido",
  "list.content.toggleHint":
    "Encuentra palabras en el texto de los artifacts activos, no solo en sus nombres.",
  "list.content.search": "Buscar dentro del contenido",
  "list.content.placeholder": "Palabras del texto, luego pulsa Intro",
  "list.content.caption": "Artifacts cuyo texto coincide con la búsqueda",
  "list.content.column.match": "Coincidencia",
  "list.content.file": "En {path}",
  "list.content.partial":
    "Indexado en parte: parte de su texto era demasiado grande para buscarlo.",
  "list.content.count":
    "{count, plural, one {Mostrando # artifact cuyo texto coincide} other {Mostrando # artifacts cuyo texto coincide}}",
  "list.content.searching": "Buscando dentro de tus artifacts",
  "list.content.noMatch.title": "Ningún texto coincide",
  "list.content.noMatch.body":
    "Cada palabra debe aparecer en el texto. Los artifacts archivados no se buscan.",
  "list.content.error": "La búsqueda falló",
  "list.openLabel": "Abrir la versión publicada de {name}",
  "list.reviewLabel": "Revisar y comentar {name}",
  "list.copyLabel": "Copiar el enlace de {name}",
  "list.expiresSoon": "Vence pronto",
  "list.descriptionEmpty": "Todo lo que publiques aparece aquí.",
  "list.onboarding.cli.login": "Iniciar sesión",
  "list.onboarding.mcp.claude": "Añadirlo a Claude Code",
  "list.onboarding.mcp.setup": "Configuración para Codex, Cursor y otros clientes",
  "list.onboarding.lead":
    "Elige cómo publicar tu primer artifact. Puedes mantener el enlace privado o compartirlo para recibir comentarios.",
  "list.onboarding.browser.title": "Subir en el navegador",
  "list.onboarding.browser.body":
    "Suelta un archivo HTML, una carpeta, un ZIP o un documento Markdown.",
  "list.onboarding.browser.action": "Publicar desde el navegador",
  "list.onboarding.cli.title": "Publicar desde tu terminal",
  "list.onboarding.cli.body":
    "Instala la CLI, inicia sesión una vez y luego publica un archivo o una carpeta.",
  "list.onboarding.cli.install": "Instalar la CLI",
  "list.onboarding.cli.publish": "Publicar un archivo",
  "list.onboarding.cli.copy": "Copiar comando",
  "list.onboarding.mcp.title": "Deja que tu agente publique",
  "list.onboarding.mcp.body":
    "Agrega Portifact como servidor MCP remoto en Claude, Codex, Cursor o cualquier cliente MCP, y luego pídele a tu agente que publique lo que creó.",
  "list.onboarding.mcp.url": "URL del servidor MCP",
  "list.onboarding.mcp.copy": "Copiar URL",

  "detail.loading": "Cargando el artifact",
  "detail.back": "Todos los artifacts",
  "detail.notFound.title": "No se encontró el artifact",
  "detail.notFound.body": "No existe, se eliminó o pertenece a otra cuenta.",
  "detail.error.title": "No se pudo cargar el artifact",
  "detail.facts": "Detalles",
  "detail.type": "Tipo",
  "detail.created": "Creado",
  "detail.updated": "Actualizado",
  "detail.expires": "Vence",
  "detail.archived": "Archivado",
  "detail.purge": "Se elimina definitivamente el",
  "detail.notSet": "Sin definir",
  "detail.link": "Enlace",
  "detail.copyLink": "Copiar enlace",
  "detail.linkCopied": "Enlace copiado",
  "detail.open": "Abrir",
  "detail.comments.body":
    "Los revisores comentan sobre oraciones y elementos exactos. Léelos, respóndelos y resuélvelos en el visor de revisión, donde tu agente también puede leerlos.",
  "detail.comments.unavailable":
    "Los comentarios se pueden leer y agregar mientras el artifact está activo.",
  "detail.versions.body":
    "Cada publicación es una versión nueva. Descarga, compara y restaura las versiones guardadas en el historial.",
  "detail.sectionsNav": "Secciones del artifact",
  "sections.title": "En esta página",
  "detail.section.overview": "Resumen",
  "detail.section.sharing": "Compartir",
  "detail.section.comments": "Comentarios",
  "detail.section.activity": "Actividad",
  "detail.section.danger": "Zona de peligro",
  "detail.danger.body":
    "Archivar deja el artifact fuera de línea; se elimina definitivamente más adelante, a menos que lo restaures antes. Eliminar lo borra ahora junto con todas sus versiones, de forma definitiva.",
  "detail.keepOnline.body": "Renovarlo lo mantiene en línea 30 días más.",
  "detail.restore.body":
    "Restáuralo antes de que se elimine definitivamente para volver a ponerlo en línea.",
  "detail.noActions": "No hay acciones disponibles en este estado.",
  "detail.renew": "Renovar por 30 días",
  "detail.pin": "Fijar",
  "detail.unpin": "Dejar de fijar",
  "detail.pinned.body": "Fijado: sigue en línea sin vencimiento hasta que lo dejes de fijar.",
  "detail.pin.paid":
    "Fijar mantiene un artifact en línea sin vencimiento. Es parte del plan {plan}.",
  "detail.expiresNever": "Nunca, está fijado",
  "detail.pinnedDone": "Artifact fijado. Sigue en línea sin vencimiento.",
  "detail.unpinnedDone": "Artifact sin fijar. Ahora vence el {date}.",
  "detail.archive": "Archivar",
  "detail.restore": "Restaurar",
  "detail.delete": "Eliminar",
  "detail.renewed": "Artifact renovado. Ahora vence el {date}.",
  "detail.archivedDone":
    "Artifact archivado. Se elimina definitivamente el {date}, a menos que lo restaures.",
  "detail.restored": "Artifact restaurado. Vence el {date}.",
  "detail.deleted": "Artifact {name} eliminado.",
  "detail.working": "Trabajando en ello.",
  "detail.actionFailed.title": "La acción no terminó",
  "detail.confirmDelete.title": "¿Eliminar {name}?",
  "detail.confirmDelete.body":
    "El artifact deja de servirse de inmediato y se eliminan sus archivos. Esto no se puede deshacer.",
  "detail.confirmDelete.confirm": "Eliminar artifact",
  "detail.confirmDelete.cancel": "Conservarlo",
  "detail.confirmArchive.title": "¿Archivar {name}?",
  "detail.confirmArchive.body":
    "Los visitantes pierden el acceso ahora. Puedes restaurarlo hasta que se elimine definitivamente.",
  "detail.confirmArchive.bodyDate":
    "Los visitantes pierden el acceso ahora. Puedes restaurarlo hasta el {date}, cuando se elimina definitivamente.",
  "detail.confirmArchive.confirm": "Archivar artifact",
  "detail.confirmArchive.cancel": "Mantenerlo disponible",
  "detail.ready.label": "Antes de compartir el enlace",
  "detail.ready.access": "Quién puede abrirlo: {mode}",
  "detail.ready.change": "Cambiar",
  "detail.ready.commentsOff": "Comentarios: desactivados",
  "detail.ready.turnOn": "Activar",

  "accessSettings.title": "Acceso",
  "accessSettings.loading": "Cargando quién puede abrir este artifact",
  "accessSettings.loadFailed.title": "No se pudo cargar la configuración de acceso",
  "accessSettings.republish":
    "Publicar una versión nueva nunca cambia esta configuración, así que volver a publicar nunca abre un artifact a más personas. Solo tú puedes ampliar el acceso, aquí, desde la CLI o desde un agente al que le permitiste compartir.",
  "accessSettings.suspended": "Este artifact está suspendido, así que su acceso no puede cambiar.",
  "detail.suspended.title": "Suspendido por una posible infracción de la Política de uso aceptable",
  "detail.suspended.body":
    "Portifact suspendió este artifact después de una revisión. No se sirve a nadie y no se puede modificar ni recibir publicaciones. Motivo: {reason}. Si crees que es un error, escribe a abuse@portifact.com con la dirección del artifact.",
  "detail.suspended.facts": "Los hechos en los que nos basamos",
  "detail.suspended.ground":
    "El fundamento (la ley o la regla de nuestros términos) y por qué se aplica",
  "detail.suspended.notice":
    "Decidido el {date} a partir de un aviso que recibimos. Una persona tomó esta decisión.",
  "detail.suspended.review":
    "Decidido el {date} después de nuestra propia revisión. Una persona tomó esta decisión.",
  "settings.suspended.title": "Tu cuenta está suspendida",
  "settings.suspended.body":
    "Portifact suspendió tu cuenta. No puede publicar y sus artifacts quedan suspendidos con ella. Todavía puedes iniciar sesión, exportar tus datos y eliminar tu cuenta. Motivo: {reason}. Para pedir una revisión, escribe a abuse@portifact.com.",
  "branding.suspendedReason": "Motivo: {reason}.",
  "reason.phishing": "phishing o una página de inicio de sesión falsa",
  "reason.malware": "malware, exploits o minería de criptomonedas",
  "reason.sexual_content": "contenido sexual explícito",
  "reason.child_safety": "contenido que sexualiza a menores",
  "reason.copyright": "infracción de derechos de autor o de marca",
  "reason.impersonation": "suplantación de identidad",
  "reason.harassment": "amenazas, acoso o extremismo violento",
  "reason.private_information": "información privada de otra persona",
  "reason.spam": "spam",
  "reason.other": "otra infracción de las reglas",
  "accessSettings.mode.legend": "Quién puede abrir este artifact",
  "accessSettings.mode.restricted":
    "Tú y las direcciones de correo de la lista de abajo. Cada persona inicia sesión con esa dirección antes de que se abra.",
  "accessSettings.mode.authenticated":
    "Cualquier persona con el enlace que inicie sesión en Portifact, con cualquier cuenta.",
  "accessSettings.mode.public": "Cualquier persona con el enlace, sin iniciar sesión.",
  "accessSettings.mode.publicSlack":
    "Si este espacio tiene Slack conectado, un enlace a él publicado allí muestra su nombre y tipo, y Slack conserva esa vista previa aunque deje de ser público.",
  "accessSettings.mode.publicFrom":
    "Disponible a partir del {date}. Las cuentas nuevas esperan {minutes} minutos antes de hacer público un artifact.",
  "accessSettings.indexable.label": "Permitir que los buscadores lo muestren",
  "accessSettings.indexable.hint": "Solo se aplica mientras el artifact es público.",
  "accessSettings.embeddable.label": "Permitir que otros sitios lo incrusten",
  "accessSettings.embeddable.hint":
    "Otros sitios pueden mostrarlo dentro de un marco. Solo se aplica mientras el artifact es público.",
  "accessSettings.bar.label": "Mostrar la barra de Portifact",
  "accessSettings.bar.hint":
    "Los enlaces se abren en el visor de Portifact, con la barra arriba y los comentarios junto al artifact. Desactívala para apps y páginas que necesitan toda la ventana; así el enlace abre solo el artifact.",
  "accessSettings.comments.legend": "Quién ve los comentarios",
  "accessSettings.comments.owner": "Solo tú, y cada persona los suyos",
  "accessSettings.comments.owner.hint":
    "Cada persona ve los hilos que inició y los hilos que iniciaste tú, con todas sus respuestas. Tú ves todos los hilos.",
  "accessSettings.comments.everyone": "Todas las personas que pueden abrir el artifact",
  "accessSettings.comments.everyone.hint":
    "Todas las personas que pueden abrir el artifact ven todos los hilos y pueden responderlos.",
  "accessSettings.comments.exceptions":
    "Puedes hacer una excepción para una persona que agregaste, junto a su dirección en Compartir.",
  "accessSettings.comments.confirm.title": "¿Mostrar todos los comentarios a todos?",
  "accessSettings.comments.confirm.body":
    "Los comentarios ya escritos se vuelven visibles para todas las personas que pueden abrir el artifact, no solo los nuevos.",
  "accessSettings.comments.confirm.action": "Mostrar todos los comentarios",
  "accessSettings.cancel": "Cancelar",
  "accessSettings.save": "Guardar acceso",
  "accessSettings.saved":
    "Acceso guardado. Quien ya no pueda abrir el artifact pierde el acceso en menos de un minuto.",
  "accessSettings.unchanged": "Nada que guardar: el acceso ya está configurado así.",
  "accessSettings.saveFailed.title": "No se guardó el acceso",
  "accessSettings.conflict":
    "El acceso cambió en otro lugar mientras tanto. Ahora se muestra la configuración más reciente; revísala e inténtalo de nuevo.",
  "accessSettings.tooNew":
    "Las cuentas nuevas pueden hacer público un artifact {minutes} minutos después de crearse, a partir del {date}.",
  "accessSettings.tooNewNoDate":
    "Las cuentas nuevas pueden hacer público un artifact {minutes} minutos después de crearse.",
  "accessSettings.readersFull":
    "Un artifact puede tener como máximo {max} personas en la lista. Quita a alguien para agregar a otra persona.",

  "settings.unsaved": "Cambios sin guardar",
  "linkSettings.title": "Configuración del enlace",
  "linkSettings.description":
    "Cómo se abre el enlace y si los buscadores y otros sitios pueden usarlo.",
  "linkSettings.save": "Guardar configuración del enlace",
  "linkSettings.saved": "Configuración del enlace guardada.",
  "linkSettings.unchanged": "Nada que guardar: el enlace ya está configurado así.",
  "linkSettings.saveFailed.title": "No se guardó la configuración del enlace",
  "commentSettings.title": "Configuración de comentarios",
  "commentSettings.mode.legend": "Comentarios en este artifact",
  "commentSettings.mode.open": "Abiertos",
  "commentSettings.mode.open.hint":
    "Las personas que pueden abrir el artifact pueden comentar y responder.",
  "commentSettings.mode.locked": "Bloqueados",
  "commentSettings.mode.locked.hint":
    "Los comentarios siguen visibles; nadie puede agregar nuevos.",
  "commentSettings.mode.off": "Desactivados",
  "commentSettings.mode.off.hint": "Los comentarios están ocultos y nadie puede comentar.",
  "commentSettings.save": "Guardar configuración de comentarios",
  "commentSettings.saved": "Configuración de comentarios guardada.",
  "commentSettings.unchanged": "Nada que guardar: los comentarios ya están configurados así.",
  "commentSettings.saveFailed.title": "No se guardó la configuración de comentarios",

  "readers.title": "Personas que agregaste",
  "readers.hint":
    "Pueden abrir el artifact mientras el acceso sea solo para ti y las personas que agregues.",
  "readers.count": "{count} de {max} personas",
  "readers.empty": "Todavía nadie. Agrega una dirección de correo abajo.",
  "readers.list": "Personas que pueden abrir este artifact",
  "readers.email.label": "Dirección de correo",
  "readers.email.hint": "Inician sesión con esta dirección exacta para abrir el artifact.",
  "readers.add": "Agregar persona",
  "readers.added": "Se agregó a {email}.",
  "readers.remove": "Quitar",
  "readers.removeLabel": "Quitar a {email}",
  "readers.removed": "Se quitó a {email}. Pierde el acceso en menos de un minuto.",
  "readers.invalid": "Escribe una dirección de correo, como ana@example.com.",
  "readers.duplicate": "{email} ya está en la lista.",
  "readers.full": "La lista está llena: un artifact puede tener como máximo {max} personas.",
  "readers.failed.title": "No se modificó la lista",
  "readers.comments.label": "Comentarios que ve {email}",
  "readers.comments.inherit.owner": "Predeterminado: los suyos y los tuyos",
  "readers.comments.inherit.everyone": "Predeterminado: todos los comentarios",
  "readers.comments.all": "Todos los comentarios",
  "readers.comments.own": "Solo los suyos y los tuyos",
  "readers.comments.hint":
    "El menú junto a cada persona elige qué comentarios ve. Se aplica siempre que inicie sesión con esa dirección, en cualquier modo de acceso.",
  "readers.comments.changed": "Ahora {email} ve: {choice}.",
  "readers.comments.confirm.title": "¿Mostrar a {email} todos los comentarios?",
  "readers.comments.confirm.body":
    "{email} verá todos los hilos de este artifact, incluidos los comentarios que otras personas ya escribieron.",

  "profile.title": "Perfil",
  "profile.description":
    "Consulta tus métodos de acceso y comprueba en qué dispositivos tienes una sesión abierta.",
  "profile.details": "Tu cuenta",
  "profile.sectionsNav": "Secciones del perfil",
  "account.name": "Nombre",
  "account.email": "Correo",
  "account.memberSince": "Miembro desde",
  "account.methods.title": "Métodos de inicio de sesión",
  "account.methods.hint":
    "Un inicio de sesión con Google o GitHub se une a esta cuenta automáticamente cuando confirma la misma dirección de correo.",
  "account.methods.loading": "Cargando tus métodos de inicio de sesión",
  "account.methods.error": "No se pudieron cargar los métodos de inicio de sesión",
  "account.methods.email": "Código por correo",
  "account.methods.emailDetail": "Los códigos se envían a {email}",
  "account.methods.connected": "Conectado el {date}",
  "provider.google": "Google",
  "provider.github": "GitHub",
  "account.sessions.title": "Sesiones del navegador",
  "account.sessions.hint":
    "Navegadores con la sesión iniciada en tu cuenta. Los artifacts protegidos abiertos en un navegador se cierran en menos de un minuto después de que se cierra su sesión.",
  "account.sessions.loading": "Cargando tus sesiones del navegador",
  "account.sessions.error": "No se pudieron cargar las sesiones del navegador",
  "account.sessions.caption": "Navegadores con la sesión iniciada en tu cuenta",
  "account.sessions.column.browser": "Navegador",
  "account.sessions.column.lastActive": "Última actividad",
  "account.sessions.column.expires": "Cierre de sesión",
  "account.sessions.this": "Este navegador",
  "account.sessions.device": "{browser} en {system}",
  "account.sessions.unknown": "Navegador desconocido",
  "account.sessions.signOutOthers": "Cerrar las otras sesiones",
  "account.sessions.onlyThis": "Este es el único navegador con la sesión iniciada.",
  "account.sessions.confirm.title": "¿Cerrar las otras sesiones?",
  "account.sessions.confirm.body":
    "Se cierra la sesión en todos los demás navegadores de inmediato. Las apps que conectaste, como la CLI y tus agentes, siguen funcionando hasta que las desconectes abajo.",
  "account.sessions.confirm.confirm": "Cerrar las otras",
  "account.sessions.signedOut":
    "{count, plural, =0 {No había otro navegador con la sesión iniciada.} one {Se cerró # sesión de otro navegador.} other {Se cerraron # sesiones de otros navegadores.}}",
  "apps.title": "Apps",
  "apps.description":
    "La CLI y los agentes que pueden actuar en tu nombre. Desconecta cualquiera de ellos en cualquier momento.",
  "apps.connect.title": "Conectar una app",
  "apps.connect.hint":
    "Cada app pide tu aprobación en el navegador la primera vez y luego aparece aquí.",
  "apps.connect.cli": "Iniciar sesión desde la CLI",
  "apps.connect.mcp": "URL del servidor MCP para tu agente",
  "apps.connect.copyCommand": "Copiar comando",
  "apps.connect.copyUrl": "Copiar URL",
  "account.apps.title": "Apps conectadas",
  "account.apps.hint":
    "La CLI y los agentes que conectaste mediante MCP. Cada uno puede hacer lo que indican sus detalles hasta que lo desconectes.",
  "account.apps.loading": "Cargando tus apps conectadas",
  "account.apps.error": "No se pudieron cargar las apps conectadas",
  "account.apps.empty.title": "No hay apps conectadas",
  "account.apps.empty.body":
    "Ejecuta portifact login en una terminal o agrega el servidor MCP de Portifact a tu agente. Cada uno pide tu aprobación aquí y aparece en esta lista hasta que lo desconectes.",
  "account.apps.unnamed": "App sin nombre",
  "account.apps.firstParty": "Creada por Portifact",
  "account.apps.thirdParty": "App de terceros",
  "account.apps.resources": "Se conecta a",
  "account.apps.connectsTo": "Se conecta a {resources}",
  "account.apps.access.full": "Acceso completo",
  "account.apps.access.readOnly": "Solo lectura",
  "account.apps.access.partial":
    "{count, plural, one {# de {total} permisos} other {# de {total} permisos}}",
  "account.apps.lastUsed": "Último uso {when}",
  "account.apps.expiresOn": "El acceso vence el {date}",
  "account.apps.details": "Detalles",
  "account.apps.detailsOf": "Detalles de {name}",
  "account.apps.resource.api": "API de Portifact",
  "account.apps.resource.mcp": "MCP de Portifact",
  "account.apps.scopes": "Tiene permiso para",
  "account.apps.approved": "Aprobada el",
  "account.apps.lastIssued": "Último token emitido",
  "account.apps.expires": "El acceso vence",
  "account.apps.noExpiry": "No vence",
  "account.apps.disconnect": "Desconectar",
  "account.apps.disconnectLabel": "Desconectar {name}",
  "account.apps.confirm.title": "¿Desconectar {name}?",
  "account.apps.confirm.body":
    "Pierde el acceso de inmediato y tiene que volver a pedir tu aprobación para reconectarse.",
  "account.apps.disconnected": "{name} se desconectó.",
  "settings.title": "Configuración",
  "settings.sectionsNav": "Secciones de configuración",
  "settings.description":
    "Elige el idioma, el tema, las opciones de publicación y los avisos por correo. Aquí también puedes exportar tus datos o eliminar tu cuenta.",
  "settings.appearance.title": "Apariencia",
  "settings.appearance.hint":
    "Cómo se ve Portifact en este navegador. Sistema sigue la configuración de tu dispositivo. Los artifacts conservan el aspecto que les dieron sus creadores.",
  "settings.defaults.title": "Valores predeterminados para artifacts nuevos",
  "settings.defaults.hint":
    "Cada artifact que crees a partir de ahora empieza así, ya sea que publiques desde el panel, la CLI o un agente. Los artifacts que ya tienes conservan su propia configuración; cámbiala en la página de cada artifact.",
  "settings.defaults.loading": "Cargando tu configuración",
  "settings.defaults.error": "No se pudo cargar tu configuración",
  "settings.defaults.access": "Quién puede abrir un artifact nuevo",
  "settings.defaults.access.restricted":
    "Solo tú, hasta que agregues personas. Es la opción más segura.",
  "settings.defaults.comments": "Comentarios en un artifact nuevo",
  "settings.defaults.comments.off": "Desactivados",
  "settings.defaults.comments.off.hint": "Nadie puede comentar hasta que actives los comentarios.",
  "settings.defaults.comments.open": "Abiertos",
  "settings.defaults.comments.open.hint":
    "Todas las personas que pueden abrir el artifact pueden comentar.",
  "settings.defaults.bar.label": "Mostrar la barra de Portifact en los artifacts nuevos",
  "settings.defaults.save": "Guardar valores predeterminados",
  "settings.defaults.saved":
    "Valores predeterminados guardados. Los artifacts nuevos empiezan así.",
  "settings.defaults.unchanged":
    "Nada que guardar: tus valores predeterminados ya están configurados así.",
  "settings.defaults.failed": "No se guardaron tus valores predeterminados",
  "settings.notices.title": "Avisos por correo",
  "settings.notices.hint":
    "Los artifacts dejan de servirse 30 días después de la última vez que los publicas o renuevas. Portifact puede recordártelo unos días antes.",
  "settings.notices.expiry.label": "Envíame un correo antes de que venzan mis artifacts",
  "settings.notices.expiry.hint":
    "Como máximo un correo al día, con cada artifact que vence en los próximos 3 días y un enlace para renovar cada uno.",
  "settings.notices.save": "Guardar avisos por correo",
  "settings.notices.saved": "Avisos por correo guardados.",
  "settings.notices.unchanged":
    "Nada que guardar: tus avisos por correo ya están configurados así.",
  "settings.notices.failed": "No se guardaron tus avisos por correo",
  "settings.notices.comments.label":
    "Envíame un correo cuando haya comentarios nuevos o revisiones",
  "settings.notices.comments.hint":
    "Como máximo un correo cada 10 minutos, con cuántos hilos, respuestas y resoluciones hay nuevos en cada artifact, nunca lo que se escribió. Solo en artifacts cuyo propietario tiene un plan con avisos de comentarios. La misma opción cubre los correos de revisión: cuando alguien pide tu revisión y cuando se aprueba o se piden cambios en una versión que gestionas.",
  "commentNotices.label": "Envíame un correo cuando haya comentarios nuevos en este artifact",
  "commentNotices.hint":
    "Como máximo un correo cada 10 minutos, solo con cantidades. Desactiva todos los correos de comentarios en tu configuración.",
  "commentNotices.muted": "Correos de comentarios desactivados para este artifact.",
  "commentNotices.unmuted": "Correos de comentarios activados para este artifact.",
  "commentNotices.failed": "No se guardó tu elección",
  "commentNotices.planRequired":
    "Los avisos por correo de comentarios nuevos son parte del plan {plan}.",
  "settings.danger.title": "Zona de peligro",
  "settings.danger.hint": "Estas acciones no se pueden deshacer.",
  "account.data.title": "Tus datos",
  "account.data.hint":
    "Descarga en JSON todo lo que contiene tu cuenta: tu perfil, los artifacts con su acceso, versiones y listas de archivos, y los comentarios. Cada versión incluye un enlace que descarga sus archivos.",
  "account.data.download": "Descargar los datos de tu cuenta (JSON)",
  "account.data.spacePersonal":
    "Para llevarte lo que guarda tu espacio personal (las versiones conservadas y las fuentes de cada artefacto, los registros de accesos, los datos de cada artefacto y del espacio y el registro de auditoría), usa la página de descarga del espacio.",
  "account.data.spaceWorkspace":
    "Para llevarte lo que guarda el espacio de trabajo {workspace} (las versiones conservadas y las fuentes de cada artefacto, los registros de accesos, los datos de cada artefacto y del espacio y el registro de auditoría), usa la página de descarga del espacio.",
  "account.data.spaceLink": "Descargar los datos de este espacio",
  "account.delete.title": "Eliminar cuenta",
  "account.delete.hint":
    'Eliminar tu cuenta borra tus artifacts, sesiones, apps y métodos de inicio de sesión, y tus comentarios en artifacts de otras personas. Un comentario que alguien respondió se convierte en una marca de "Mensaje eliminado". Las direcciones de los artifacts nunca se asignan a nadie más. Esto no se puede deshacer, así que descarga tus datos primero.',
  "account.delete.confirmLabel": "Escribe tu correo para confirmar",
  "account.delete.confirmHint": "Escribe {email}",
  "account.delete.mismatch": "Escribe exactamente el correo de tu cuenta para confirmar.",
  "account.delete.button": "Eliminar cuenta",
  "account.delete.dialog.title": "¿Eliminar tu cuenta definitivamente?",
  "account.delete.dialog.body":
    "Tus artifacts dejan de funcionar de inmediato y se elimina todo lo indicado arriba. Se cerrará tu sesión.",
  "account.delete.dialog.confirm": "Eliminar mi cuenta",
  "account.delete.reauth.title": "Vuelve a iniciar sesión para eliminar tu cuenta",
  "account.delete.reauth.body":
    "Por tu seguridad, para eliminarla necesitas haber iniciado sesión en los últimos 10 minutos. Vuelve a iniciar sesión y luego regresa aquí.",
  "account.delete.reauth.action": "Volver a iniciar sesión",
  "account.delete.done": "Se eliminó tu cuenta.",
  "account.actionFailed.title": "La acción no terminó",
  "accessLog.title": "Quién lo abrió",
  "accessLog.hint":
    "Visitantes con la sesión iniciada que abrieron este artifact en los últimos {days, plural, one {# día} other {# días}}, los más recientes primero, una entrada por visitante cada 30 minutos. Solo tú ves esta lista. Solo los artifacts restringidos a las personas de tu lista registran aperturas, tus propias visitas no se registran y puede que falten algunas aperturas.",
  "accessLog.loading": "Cargando quién abrió el artifact",
  "accessLog.error.title": "No se pudo cargar el registro de accesos",
  "accessLog.empty.title": "Todavía no hay visitantes",
  "accessLog.empty.body":
    "Nadie con la sesión iniciada abrió este artifact en los últimos {days, plural, one {# día} other {# días}}.",
  "accessLog.caption": "Aperturas de este artifact por visitantes con la sesión iniciada",
  "accessLog.column.opened": "Abierto",
  "accessLog.column.visitor": "Visitante",
  "accessLog.loadMore": "Mostrar más",
  "accessLog.export.hint":
    "Las exportaciones incluyen todas las entradas de los últimos {days, plural, one {# día} other {# días}}, no solo las que se muestran.",
  "accessLog.export.csv": "Exportar como CSV",
  "accessLog.export.json": "Exportar como JSON",
  "accessLog.export.doneCsv": "El registro de accesos se exportó como CSV.",
  "accessLog.export.doneJson": "El registro de accesos se exportó como JSON.",
  "accessLog.export.failed": "No se pudo exportar el registro de accesos",

  "analytics.title": "Analíticas",
  "analytics.hint":
    "Vistas de página por día (UTC) y, en los artifacts restringidos a las personas de tu lista, cuántas de ellas lo abrieron. Solo conteos: aquí no se identifica a nadie.",
  "analytics.loading": "Cargando las analíticas del artifact",
  "analytics.error.title": "No se pudieron cargar las analíticas",
  "analytics.planRequired":
    "Las analíticas por artifact y un registro de accesos de un año son parte del plan {plan}.",
  "analytics.range.label": "Período",
  "analytics.range.days": "Últimos {count, plural, one {# día} other {# días}}",
  "analytics.total.views": "Vistas",
  "analytics.total.signedIn": "Vistas de visitantes con la sesión iniciada",
  "analytics.total.visitors": "Visitantes distintos con la sesión iniciada",
  "analytics.visitors.notKept":
    "Solo se cuentan en artifacts restringidos a las personas de tu lista",
  "analytics.chart.label": "Vistas por día",
  "analytics.chart.summary":
    "Vistas: {views} en {days, plural, one {# día} other {# días}}. Día con más vistas: {busiest}, con {most}.",
  "analytics.chart.summaryEmpty":
    "Sin vistas en los últimos {days, plural, one {# día} other {# días}}.",
  "analytics.chart.day": "{day}. Vistas: {views}. Con sesión: {signedIn}.",
  "analytics.chart.dayWithVisitors":
    "{day}. Vistas: {views}. Con sesión: {signedIn}. Visitantes distintos: {visitors}.",
  "analytics.chart.keyboard": "Enfoca el gráfico y usa las flechas para leer cada día.",
  "analytics.table.show": "Mostrar los números en una tabla",
  "analytics.table.caption": "Vistas por día de este artifact",
  "analytics.column.day": "Día",
  "analytics.column.views": "Vistas",
  "analytics.column.signedIn": "Con sesión",
  "analytics.column.visitors": "Visitantes distintos",
  "analytics.note":
    "Se conservan {days, plural, one {# día} other {# días}}. Tus propias visitas y las vistas previas de enlaces no se cuentan, pero los navegadores automatizados sí pueden contarse, así que estos números son un indicador, no una auditoría.",

  "usage.title": "Uso",
  "usage.description":
    "Consulta cuánto espacio y tráfico has usado y cuándo se renuevan los límites. El tráfico puede tardar unos segundos en actualizarse.",
  "usage.meterPercent": "{used} de {limit} ({percent})",
  "usage.plan.section": "Plan",
  "usage.plan.hint": "Tu plan fija los límites de esta página.",
  "usage.plan.name": "Plan actual",
  "usage.plan.free": "Free",
  "usage.plan.pro": "Pro",
  "usage.plan.team": "Team",
  "usage.plan.enterprise": "Enterprise",
  "usage.plan.seats": "Puestos",
  "usage.plan.until": "Válido hasta",
  "usage.traffic.section": "Tráfico de este mes",
  "usage.traffic.hint":
    "Se cuenta para toda tu cuenta, en todos tus artifacts. Alcanzar cualquiera de los dos límites pausa todos los artifacts hasta el reinicio.",
  "usage.trafficRequests.hint": "Cada página, archivo y descarga que respondieron tus artifacts.",
  "usage.trafficBytes.hint": "El tamaño de todo lo que tus artifacts enviaron a los visitantes.",
  "usage.storage.section": "Artifacts y almacenamiento",
  "usage.activeArtifacts.hint":
    "Artifacts que están en línea ahora. Los artifacts archivados y eliminados no cuentan.",
  "usage.storage.hint":
    "Archivos únicos que guardas en todas las versiones, contados una sola vez. Las cargas en curso cuentan mientras se ejecutan.",
  "usage.publishing.section": "Publicación",
  "usage.publishing.hint":
    "Límites de qué tan rápido puedes publicar. Las ventanas de 24 horas son móviles, así que se liberan poco a poco.",
  "usage.publishes.hint": "Versiones que publicaste o a las que volviste.",
  "usage.newFiles": "Archivos nuevos, últimas 24 horas",
  "usage.newFiles.hint":
    "Archivos que no habías subido antes; los archivos que ya guardas no cuentan.",
  "usage.newBytes": "Datos nuevos, últimas 24 horas",
  "usage.newBytes.hint": "El tamaño de esos archivos nuevos.",
  "usage.newObjects": "Archivos nuevos este mes",
  "usage.newObjects.hint": "Se reinicia el {date}.",
  "usage.openUploads": "Cargas en curso",
  "usage.openUploads.hint": "Publicaciones iniciadas que aún no terminan.",
  "usage.versions.section": "Límites de cada versión",
  "usage.versions.hint": "Los mismos para todos los artifacts.",
  "usage.versions.publishedBytes": "Tamaño publicado",
  "usage.versions.files": "Archivos",
  "usage.versions.documentBytes": "Documento Markdown o de texto",
  "usage.public.title": "Pronto podrás crear artifacts públicos",
  "usage.public.body":
    "Las cuentas nuevas pueden hacer público un artifact {minutes} minutos después de crearse. Tú podrás a partir del {date}.",
  "usage.loading": "Cargando tu uso",
  "usage.error": "No se pudo cargar el uso",
  "usage.meter": "{used} de {limit}",
  "usage.activeArtifacts": "Artifacts activos",
  "usage.storage": "Almacenamiento",
  "usage.publishes": "Publicaciones, últimas 24 horas",
  "usage.trafficRequests": "Solicitudes atendidas este mes",
  "usage.trafficBytes": "Datos servidos este mes",
  "usage.trafficResets": "El tráfico se reinicia el",
  "usage.blocks": "Bloqueado ahora",
  "usage.lifts": "{message} Se desbloquea el {date}.",
  "usage.traffic.title": "Tus artifacts usaron el tráfico de este mes",
  "usage.traffic.body":
    "Tus artifacts sirvieron 1 millón de solicitudes o 25 GB este mes, así que los visitantes reciben un error (HTTP 429) en todos ellos hasta el {date}. Tus otras cuotas no se ven afectadas: todavía puedes publicar, cambiar el acceso y administrar tus artifacts. Los artifacts de otras personas siguen funcionando.",
  "usage.traffic.link": "Ver tu uso",
  "usage.nearLimit": "Cerca del límite",
  "usage.atLimit": "Límite alcanzado",
  "account.cancel": "Cancelar",

  "scope.artifacts:read": "Ver tus artifacts, su configuración y sus versiones",
  "scope.artifacts:write": "Publicar y actualizar artifacts",
  "scope.artifacts:share": "Cambiar quién puede abrir tus artifacts",
  "scope.artifacts:delete": "Archivar y eliminar tus artifacts",
  "scope.annotations:read": "Leer los comentarios de tus artifacts",
  "scope.annotations:write": "Escribir y responder comentarios en tu nombre",
  "scope.annotations:moderate": "Resolver, ocultar y eliminar comentarios de tus artifacts",
  "scope.data:read": "Leer y exportar los datos guardados en tus artifacts",
  "scope.data:write": "Cambiar los datos guardados en tus artifacts",
  "scope.credentials:manage": "Ver las apps conectadas a tu cuenta y desconectarlas",
  "scope.offline_access": "Seguir conectada hasta que la desconectes",
  "scope.unknown": "Usar el permiso {name}",

  "list.publish": "Publicar",

  "content.title": "Contenido",
  "content.publishVersion": "Publicar una versión nueva",
  "content.edit": "Editar documento",
  "content.history": "Historial de versiones",

  "publish.title": "Publicar",
  "publish.description":
    "Elige un archivo HTML, una carpeta, un ZIP o un documento. Podrás revisar la lista antes de subir los archivos.",
  "publish.versionTitle": "Versión nueva de {name}",
  "publish.versionDescription":
    "Los archivos que elijas reemplazan la versión actual. Los visitantes la siguen viendo hasta que se publique la nueva.",
  "publish.loading": "Cargando el artifact",
  "publish.unavailable":
    "Este artifact no puede recibir una versión nueva en su estado actual. Si está archivado, restáuralo primero.",
  "publish.step.choose": "Elige qué publicar",
  "publish.steps.label": "Pasos de publicación",
  "publish.steps.choose": "Elegir",
  "publish.steps.review": "Revisar",
  "publish.steps.publish": "Publicar",
  "steps.done": "listo",
  "steps.upcoming": "sin empezar",
  "publish.drop.site": "Arrastra archivos, una carpeta o un ZIP aquí, o elígelos",
  "publish.drop.document": "Arrastra un documento aquí, o elígelo",
  "publish.drop.active": "Suelta para elegir estos archivos",
  "publish.done.review": "Revisar y comentar",
  "publish.type.legend": "Tipo",
  "publish.type.site": "Un archivo HTML, una carpeta de archivos estáticos o un ZIP de una.",
  "publish.type.markdown": "Un documento Markdown, renderizado por Portifact.",
  "publish.type.text": "Un documento de texto plano, mostrado exactamente como está escrito.",
  "publish.name.label": "Nombre",
  "publish.name.hint":
    "Se muestra en tu lista y como título de la página. Si no lo cambias, es el nombre del archivo o de la carpeta.",
  "publish.entry.label": "Página de entrada",
  "publish.entry.hint":
    "La página que los visitantes abren primero. Un único archivo HTML siempre se convierte en esta página.",
  "publish.pick.files": "Elegir archivos",
  "publish.pick.filesHint": "Una página HTML, o varios archivos publicados juntos.",
  "publish.pick.folder": "Elegir una carpeta",
  "publish.pick.folderHint": "Todos los archivos que contiene, con su estructura.",
  "publish.pick.zip": "Elegir un archivo ZIP",
  "publish.pick.zipHint": "Un ZIP de tu sitio. Úsalo cuando tu navegador no pueda elegir carpetas.",
  "publish.pick.zipOnly":
    "Este navegador no puede elegir carpetas. Pon la carpeta en un archivo ZIP y elige ese archivo.",
  "publish.pick.document": "Elegir un archivo",
  "publish.pick.documentHint": "Un archivo de texto UTF-8 de hasta 5 MB.",
  "publish.text.label": "O escríbelo aquí",
  "publish.text.hint": "Pega o escribe el documento. Se publica como {file}.",
  "publish.text.use": "Revisar este texto",
  "publish.text.required": "Primero escribe o pega el documento.",
  "publish.untitled": "Sin título",
  "publish.building": "Leyendo y revisando los archivos",
  "publish.buildingProgress": "{done} de {total}",
  "publish.cancel": "Cancelar",
  "publish.buildCancelled": "Se dejaron de leer los archivos. No se subió nada.",
  "publish.buildFailed.title": "Estos archivos no se pueden publicar",
  "publish.step.review": "Revisar antes de publicar",
  "publish.review.files": "Archivos",
  "publish.review.filesValue": "{count, plural, one {# archivo} other {# archivos}}, {size}",
  "publish.review.entry": "Página de entrada",
  "publish.review.access": "Quién puede abrirlo",
  "publish.review.accessNew":
    "Solo tú. Después de publicar, puedes compartirlo desde la página del artifact.",
  "publish.review.accessVersion":
    "{mode}. Publicar una versión nueva nunca cambia quién puede abrirlo.",
  "publish.review.caption": "Archivos para publicar",
  "publish.review.column.path": "Ruta",
  "publish.review.column.size": "Tamaño",
  "publish.review.column.type": "Tipo de contenido",
  "publish.review.excluded":
    "{count, plural, one {# entrada excluida} other {# entradas excluidas}}",
  "publish.review.excludedHint":
    "Estas nunca se publican, igual que con la CLI. Quítalas de la fuente si crees que alguna debería publicarse.",
  "publish.reason.default": "control de versiones, dependencias o cachés",
  "publish.reason.secret": "puede contener secretos",
  "publish.review.publish": "Publicar",
  "publish.review.back": "Elegir otros archivos",
  "publish.phase.preparing": "Preparando la carga",
  "publish.phase.uploading": "Subiendo",
  "publish.phase.committing": "Revisando los archivos y publicando",
  "publish.uploadProgress": "{sent} de {total}, {done} de {count} archivos",
  "publish.uploadStarted":
    "{count, plural, =0 {Todos los archivos ya están guardados. Publicando.} one {Subiendo # archivo nuevo.} other {Subiendo # archivos nuevos.}}",
  "publish.uploadCancelled": "Carga cancelada. No se publicó nada.",
  "publish.failed.title": "La publicación no terminó",
  "publish.resume": "Reanudar la carga",
  "publish.startOver": "Empezar de nuevo",
  "publish.done.title": "Versión {number} publicada",
  "publish.done.body": "Está publicado en {url} y vence el {date}.",
  "publish.done.pinned": "Está publicado en {url}. Está fijado, así que no vence.",
  "publish.done.open": "Abrir la página del artifact",
  "publish.done.another": "Publicar otra cosa",
  "publish.done.share": "Compartir",
  "publish.typeSwitched": "El tipo ahora es {type} porque {file} es un documento.",
  "publish.review.notHtml.title": "Este archivo se publica como la página {entry}",
  "publish.review.notHtml.body":
    "{file} no es un archivo HTML, así que los navegadores quizá no lo muestren como una página. Para publicar un documento, vuelve y elige Markdown o Texto como tipo.",
  "publish.review.editText": "Editar el texto",
  "publish.review.comments": "Comentarios",
  "publish.review.comments.off": "Desactivados",
  "publish.review.comments.open": "Abiertos para todos los que pueden abrirlo",
  "publish.review.accessDefault":
    "{mode}, según tus valores predeterminados para artifacts nuevos.",
  "publish.review.accessPolicy": "{mode}, según las políticas del espacio de trabajo.",
  "publish.review.changeDefaults": "Cambiar valores predeterminados",
  "publish.announce.done": "Se publicó la versión {number} de {name}.",

  "manifest.empty":
    "No hay nada que publicar: todos los archivos se excluyeron o la fuente está vacía.",
  "manifest.too_many_files": "Una versión puede contener como máximo {detail} archivos.",
  "manifest.too_large": "Una versión puede contener como máximo {detail}.",
  "manifest.invalid_path": "Una ruta de archivo no está permitida: {detail}",
  "manifest.missing_entry":
    "La página de entrada {detail} no está entre los archivos. Cambia la página de entrada o agrégala.",
  "manifest.document_files": "Un documento es un solo archivo. Elige un archivo.",
  "manifest.document_too_large": "Los documentos tienen un límite de 5 MB.",
  "manifest.not_text":
    "Este no es un archivo de texto UTF-8, así que no se puede publicar como documento.",
  "manifest.not_zip": "Este no es un archivo ZIP, o está dañado.",
  "manifest.unsupported":
    "Este ZIP usa un formato que Portifact no lee (ZIP64, archivos divididos o una compresión poco común). Vuelve a crearlo con la configuración estándar.",
  "manifest.encrypted": "{detail} está cifrado. Usa un ZIP sin contraseña.",
  "manifest.symlink":
    "{detail} es un enlace. Los enlaces no se publican; reemplázalo por el archivo en sí.",
  "manifest.special_file": "{detail} no es un archivo normal.",
  "manifest.corrupt":
    "El ZIP está dañado: {detail} no se descomprime en lo que declara el archivo.",
  "manifest.unexpected": "No se pudieron leer los archivos. Inténtalo de nuevo.",

  "upload.integrity":
    "{path} no llegó intacto: el almacenamiento lo rechazó por su tamaño o su suma de verificación. Empieza de nuevo para volver a leer los archivos.",
  "upload.storage": "El almacenamiento rechazó {path}. Reanuda la carga para intentarlo de nuevo.",
  "upload.network":
    "No se pudo conectar con el almacenamiento. Revisa tu conexión y luego reanuda la carga.",
  "upload.missing": "La carga pide un archivo que esta página no tiene. Empieza de nuevo.",
  "publish.error.quota_exceeded":
    "Esto no cabe en los límites de tu cuenta: artifacts activos, almacenamiento, archivos o publicaciones por día. Archiva o elimina algo, o inténtalo más tarde.",
  "publish.error.version_conflict":
    "Se publicó una versión más reciente mientras tanto. Empieza de nuevo para que tus cambios partan de ella.",
  "publish.error.upload_incomplete":
    "No todos los archivos llegaron intactos al almacenamiento. Reanuda la carga para enviar lo que falta.",
  "publish.error.invalid_input":
    "Portifact rechazó estos archivos. Revisa las rutas, los tamaños y el tipo, y luego empieza de nuevo.",

  "editor.title": "Editar {name}",
  "editor.description":
    "Guardar publica una versión nueva. Hasta entonces, los visitantes siguen viendo la actual.",
  "editor.loading": "Cargando el documento",
  "editor.loadFailed.title": "No se pudo cargar el documento",
  "editor.notDocument":
    "Aquí solo se pueden editar artifacts de Markdown y de texto. Publica una versión nueva en su lugar.",
  "editor.unavailable":
    "Este artifact no puede recibir una versión nueva en su estado actual. Si está archivado, restáuralo primero.",
  "editor.source.markdown": "Markdown",
  "editor.source.text": "Texto",
  "editor.source.hint": "{path}, hasta 5 MB.",
  "editor.preview": "Vista previa",
  "editor.previewTitle": "Vista previa de {name}",
  "editor.previewHeading": "Vista previa",
  "editor.previewHint":
    "Renderizado por Portifact exactamente como se publicará. Los enlaces y las imágenes que contiene no se abren aquí.",
  "editor.previewEmpty": "Elige Vista previa para ver el documento renderizado.",
  "editor.previewStale": "El texto cambió desde esta vista previa.",
  "editor.previewFailed.title": "No se pudo renderizar la vista previa",
  "editor.save": "Guardar y publicar",
  "editor.unchanged": "Nada que guardar: el documento no cambió.",
  "editor.saving": "Publicando una versión nueva.",
  "editor.saved": "Guardado como versión {number}.",
  "editor.saveFailed.title": "No se guardó el documento",
  "editor.reload": "Cargar la versión más reciente y conservar tu texto",
  "editor.tooLarge": "Los documentos tienen un límite de 5 MB.",
  "editor.unsaved.summary": "Tu texto sin guardar",
  "editor.unsaved.hint":
    "El editor tiene ahora la versión más reciente. Tu texto no se guardó: copia lo que necesites de vuelta al editor.",
  "editor.unsaved.copy": "Copiar tu texto",
  "editor.unsaved.copied": "Se copió tu texto.",
  "editor.unsaved.discard": "Descartar tu texto",
  "editor.leave.title": "¿Salir sin guardar?",
  "editor.leave.body": "Tus cambios en este documento no están guardados y se pierden si sales.",
  "editor.leave.confirm": "Salir sin guardar",
  "editor.leave.cancel": "Seguir editando",

  "history.title": "Historial de {name}",
  "history.versionsTitle": "Versiones guardadas",
  "history.description": "Las versiones que todavía puedes descargar o restablecer.",
  "history.retention":
    "El plan del propietario guarda {count, plural, one {# versión anterior} other {# versiones anteriores}} durante {days, plural, one {# día} other {# días}} después de reemplazar cada una.",
  "compare.title": "Comparar versiones",
  "compare.description": "Elige dos versiones para ver qué archivos cambiaron y cómo.",
  "compare.paid":
    "Comparar versiones y guardar más versiones durante más tiempo son parte del plan {plan}.",
  "compare.needTwo": "Publica otra versión para compararla con esta.",
  "compare.from": "Versión anterior",
  "compare.to": "Versión posterior",
  "compare.currentOption": "Versión {number} (actual)",
  "compare.submit": "Comparar",
  "compare.loading": "Comparando versiones",
  "compare.error.title": "No se pudieron comparar las versiones",
  "compare.summary":
    "Versión {from} comparada con la versión {to}. Añadidos: {added}. Quitados: {removed}. Cambiados: {changed}. Sin cambios: {unchanged}.",
  "compare.none": "Las dos versiones tienen los mismos archivos.",
  "compare.caption": "Archivos que difieren entre la versión {from} y la versión {to}",
  "compare.column.file": "Archivo",
  "compare.column.change": "Cambio",
  "compare.column.size": "Tamaño",
  "compare.change.added": "Añadido",
  "compare.change.removed": "Quitado",
  "compare.change.changed": "Cambiado",
  "compare.source": "Fuente",
  "compare.sizes": "{before} antes, {after} después",
  "compare.noFile": "ninguno",
  "compare.show": "Ver cambios",
  "compare.showLabel": "Ver los cambios de {path}",
  "compare.loadMore": "Ver más archivos",
  "diff.title": "Cambios en {path}",
  "diff.close": "Ocultar cambios",
  "diff.loading": "Cargando los cambios",
  "diff.counts": "Líneas añadidas: {added}. Líneas quitadas: {removed}.",
  "diff.layout": "Presentación",
  "diff.unified": "Unificada",
  "diff.split": "Lado a lado",
  "diff.caption": "Cambios en {path} de la versión {from} a la versión {to}",
  "diff.column.before": "Antes",
  "diff.column.after": "Después",
  "diff.column.change": "Cambio",
  "diff.column.text": "Texto",
  "diff.added": "Añadida",
  "diff.removed": "Quitada",
  "diff.unchanged": "Sin cambios",
  "diff.noNewline": "sin salto de línea al final",
  "diff.hunk": "Desde la línea {before} antes y la línea {after} después",
  "diff.more": "Ver más cambios",
  "diff.status.identical": "Este archivo es igual en las dos versiones.",
  "diff.status.binary": "Este archivo no es texto, así que solo se compara su tamaño.",
  "diff.status.too_large": "Este archivo es demasiado grande para compararlo línea por línea.",
  "diff.status.too_many_lines":
    "Este archivo tiene demasiadas líneas para compararlo línea por línea.",
  "diff.status.too_many_changes": "Este archivo cambió demasiado para mostrarlo línea por línea.",
  "history.loading": "Cargando versiones",
  "history.error.title": "No se pudieron cargar las versiones",
  "history.caption": "Versiones, las más recientes primero",
  "history.column.version": "Versión",
  "history.column.published": "Publicada",
  "history.column.files": "Archivos",
  "history.column.kept": "Se guarda hasta",
  "history.column.actions": "Acciones",
  "history.version": "Versión {number}",
  "history.current": "Actual",
  "history.whileCurrent": "Mientras sea la actual",
  "history.files": "{count, plural, one {# archivo} other {# archivos}}, {size}",
  "history.sources": "{count, plural, one {# fuente} other {# fuentes}}, {size}",
  "history.empty.title": "Todavía no hay versiones",
  "history.empty.body": "Publica la primera versión y aparecerá aquí.",
  "history.loadMore": "Cargar versiones anteriores",
  "history.download": "Descargar archivos",
  "history.downloadLabel": "Descargar archivos de la versión {number}",
  "history.downloadSources": "Descargar fuentes",
  "history.downloadSourcesLabel": "Descargar fuentes de la versión {number}",
  "history.downloading": "Descargando y verificando archivos.",
  "history.downloaded": "{file} está listo.",
  "history.downloadFailed.title": "La descarga no terminó",
  "download.integrity":
    "{path} no coincidió con su suma de verificación, así que no se guardó. Inténtalo de nuevo.",
  "download.network": "No se pudo descargar {path}. Inténtalo de nuevo.",
  "history.rollback": "Volver a esta versión",
  "history.rollbackLabel": "Volver a la versión {number}",
  "history.rollbackUnavailable":
    "Puedes volver a una versión anterior mientras el artifact está activo.",
  "history.confirmRollback.title": "¿Volver a la versión {number}?",
  "history.confirmRollback.body":
    "Sus archivos se publican de nuevo como una versión nueva y el vencimiento de 30 días empieza de nuevo. Quién puede abrir el artifact no cambia.",
  "history.confirmRollback.confirm": "Volver a esta versión",
  "history.rolledBack": "La versión {from} se publicó de nuevo como versión {number}.",
  "history.actionFailed.title": "La acción no terminó",
  "history.archive.title": "Archivado",
  "history.archive.body":
    "Este artifact está archivado y nadie puede abrirlo. Se elimina definitivamente el {date}, a menos que lo restaures. Todavía puedes descargar sus versiones.",
  "history.archive.noDate":
    "Se elimina definitivamente después de seis meses, a menos que lo restaures.",
  "history.conversations.title": "Conversaciones en versiones anteriores",
  "history.conversations.description":
    "Los hilos de comentarios se quedan con la versión en la que se escribieron. Solo tú ves los anteriores, aquí y en modo de solo lectura; los visitantes ven los hilos de la versión actual.",
  "history.conversations.loading": "Cargando conversaciones",
  "history.conversations.error": "No se pudieron cargar las conversaciones",
  "history.conversations.refreshFailed": "No se pudieron actualizar las conversaciones",
  "history.conversations.empty": "Ninguna versión anterior tiene hilos de comentarios.",
  "history.conversations.counts":
    "{count, plural, one {# hilo} other {# hilos}}, {open, plural, =0 {ninguno abierto} other {abiertos: #}}",
  "history.conversations.version": "Versión {number}: {counts}",
  "history.conversations.unlisted": "Versiones que ya no aparecen en la lista: {counts}",
  "suggest.mode.on": "Herramientas abiertas. Selecciona texto o búscalo abajo.",
  "suggest.mode.off": "Herramientas cerradas.",
  "suggest.hint": "Selecciona el texto que quieres cambiar",
  "suggest.selection.received":
    "Texto seleccionado. «Sugerir edición» aparece a continuación, después del artifact.",
  "suggest.selection.action": "Sugerir edición",
  "suggest.discarded": "La página cambió, por lo que se descartó la edición sin guardar.",
  "suggest.editor.label": "Sugerir una edición para la selección",
  "suggest.editor.page": "En {page}",
  "suggest.editor.title": "Sugerir una edición",
  "suggest.editor.reviewTitle": "Revisa tu sugerencia",
  "suggest.editor.reviewHint":
    "Esto es exactamente lo que se guardará. Intro guarda, Escape cancela.",
  "suggest.editor.after": "Texto nuevo",
  "suggest.editor.afterHint":
    "Una línea de texto sin formato. Intro revisa el cambio, Escape cancela.",
  "suggest.editor.unchanged": "Cambia el texto para sugerir una edición.",
  "suggest.editor.note": "Nota",
  "suggest.editor.noteHint":
    "Por qué lo sugieres. Las personas que gestionan el artifact la ven junto con el cambio.",
  "suggest.editor.review": "Revisar",
  "suggest.editor.back": "Editar de nuevo",
  "suggest.editor.save": "Guardar sugerencia",
  "suggest.editor.cancel": "Cancelar",
  "suggest.saved": "Sugerencia guardada.",
  "suggest.diff.removed": "Eliminado",
  "suggest.diff.added": "Añadido",
  "suggest.diff.character": "carácter",
  "suggest.diff.empty": "(nada)",
  "suggest.inspect": "Inspeccionar caracteres",
  "suggest.inspect.after": "Puntos de código del texto nuevo",
  "suggest.block.label": "Edición sugerida",
  "suggest.badge": "Sugerencia",
  "suggest.state.pending": "Esperando una decisión",
  "suggest.state.applying": "Aplicándose",
  "suggest.state.accepted": "Aceptada",
  "suggest.state.rejected": "Rechazada",
  "suggest.state.withdrawn": "Retirada",
  "suggest.state.outdated": "Obsoleta",
  "suggest.state.unknown": "Estado desconocido",
  "suggest.carried": "Sugerida en una versión anterior",
  "suggest.attemptEnded": "La última aceptación no terminó: {reason}",
  "suggest.attempt.failed": "falló. Acepta de nuevo para reintentar.",
  "suggest.attempt.version_conflict": "mientras tanto se publicó una versión nueva.",
  "suggest.attempt.quota_exceeded": "se alcanzó un límite o la lista de cambios está llena.",
  "suggest.attempt.capacity_unavailable":
    "Portifact está limitando el trabajo nuevo en este momento. Inténtalo de nuevo más tarde.",
  "suggest.attempt.plan_changed": "lo que se aplicaría cambió. Compruébalo de nuevo.",
  "suggest.attempt.revoked": "el acceso cambió mientras tanto.",
  "suggest.attempt.unknown": "un motivo desconocido.",
  "suggest.edit.withdrawn": "La edición fue retirada.",
  "suggest.edit.unknown": "Esta edición no se puede mostrar aquí.",
  "suggest.edit.notText": "Un cambio de estilo o de estructura.",
  "suggest.plan.check": "Comprobar qué se aplica",
  "suggest.plan.lines": "Qué hace aceptar, línea por línea",
  "suggest.plan.summary":
    "{applied, plural, one {# cambio se aplica automáticamente} other {# cambios se aplican automáticamente}}; {listed, plural, one {# pasa a la lista de cambios} other {# pasan a la lista de cambios}}.",
  "suggest.tabs.label": "Edición sugerida",
  "suggest.tabs.plan": "Qué se aplica",
  "suggest.tabs.preview": "Vista previa",
  "suggest.preview.loading": "Creando la vista previa",
  "suggest.preview.title": "Vista previa de la edición sugerida",
  "suggest.preview.hint":
    "Una copia de la página con el cambio, sin scripts, imágenes ni estilos externos. La página publicada puede verse distinta.",
  "suggest.preview.unavailable": "Sin vista previa:",
  "suggest.preview.cssTooComplex":
    "Los estilos de la página son demasiado complejos para la vista previa.",
  "suggest.accept": "Aceptar",
  "suggest.accept.title": "¿Aceptar esta sugerencia?",
  "suggest.accept.body":
    "{applied, plural, one {# cambio se publica como una versión nueva} other {# cambios se publican como una versión nueva}}; {listed, plural, one {# pasa a la lista de cambios} other {# pasan a la lista de cambios}}.",
  "suggest.accept.confirm": "Aceptar y publicar",
  "suggest.accept.started":
    "Aceptando la sugerencia. La versión nueva aparecerá cuando esté lista.",
  "suggest.reject": "Rechazar",
  "suggest.reject.title": "¿Rechazar esta sugerencia?",
  "suggest.reject.body": "La sugerencia permanece en su hilo como rechazada. No se publica nada.",
  "suggest.rejected": "Sugerencia rechazada.",
  "suggest.withdraw": "Retirar",
  "suggest.withdraw.title": "¿Retirar tu sugerencia?",
  "suggest.withdraw.body":
    "La edición se elimina y el hilo permanece como conversación. Para cambiarla, retírala y vuelve a sugerirla.",
  "suggest.withdrawn": "Sugerencia retirada.",
  "suggest.refusal.stale":
    "La página cambió desde que se seleccionó este texto. Selecciónalo de nuevo.",
  "suggest.refusal.invalid_after":
    "El texto nuevo debe ser una línea de texto sin formato distinta del anterior.",
  "suggest.refusal.spans_blocks":
    "El cambio abarca dos bloques, así que pasa a la lista de cambios.",
  "suggest.refusal.not_found":
    "Este texto no se puede asociar a un único lugar del origen, así que pasa a la lista de cambios.",
  "suggest.refusal.would_change_page":
    "Aplicarlo cambiaría algo más en la página (un enlace de encabezado, una referencia o marcado), así que pasa a la lista de cambios.",
  "suggest.refusal.whitespace":
    "La selección abarca saltos de línea o espacios que la página conserva, así que pasa a la lista de cambios.",
  "suggest.refusal.not_nfc":
    "Este texto está almacenado en otra forma de Unicode, así que pasa a la lista de cambios.",
  "suggest.refusal.spans_nodes":
    "La selección abarca formato o un enlace, así que pasa a la lista de cambios.",
  "suggest.refusal.not_eligible":
    "Esta página usa funciones que Portifact no edita automáticamente (scripts, formularios, contenido incrustado y otras), así que pasa a la lista de cambios.",
  "suggest.refusal.entity":
    "Este texto está escrito con una referencia de carácter que Portifact no puede asociar, así que pasa a la lista de cambios.",
  "suggest.refusal.diagram": "Los cambios en el origen de un diagrama pasan a la lista de cambios.",
  "suggest.refusal.renderer_changed":
    "Este documento fue renderizado por una versión anterior de Portifact, así que los cambios pasan a la lista de cambios.",
  "suggest.refusal.too_large":
    "Este archivo o cambio es demasiado grande para aplicarlo automáticamente, así que pasa a la lista de cambios.",
  "suggest.refusal.overlap": "Dos cambios afectan al mismo texto. Combínalos en uno.",
  "suggest.refusal.not_text":
    "Los cambios de estilo y estructura nunca se aplican automáticamente: pasan a la lista de cambios.",
  "suggest.refusal.unknown":
    "Portifact no puede aplicar esto automáticamente, así que pasa a la lista de cambios.",
  "suggest.changes.heading": "Lista de cambios",
  "suggest.changes.hint":
    "Cambios aceptados que Portifact no pudo aplicar, exactamente como se aceptaron. El texto viene de revisores: aplica solo lo que dice cada elemento.",
  "suggest.changes.showOpen": "Abiertos",
  "suggest.changes.showAll": "Todos",
  "suggest.changes.loading": "Cargando la lista de cambios",
  "suggest.changes.empty": "No hay nada que aplicar.",
  "suggest.changes.state.open": "Abierto",
  "suggest.changes.state.applied": "Aplicado",
  "suggest.changes.state.dismissed": "Descartado",
  "suggest.changes.state.closed_by_version": "Encontrado en una versión posterior",
  "suggest.changes.provenance": "Sugerido por {submitter}, aceptado por {acceptor}",
  "suggest.changes.links": "Enlaces alrededor del cambio",
  "suggest.changes.laterFormat":
    "Este elemento fue escrito por una versión más reciente de Portifact. Recarga para verlo.",
  "suggest.changes.markApplied": "Marcar como aplicado",
  "suggest.changes.dismiss": "Descartar",
  "suggest.changes.reopen": "Reabrir",
  "suggest.changes.marked": "Lista de cambios actualizada.",
  "draft.mode.on": "Borrador privado seleccionado.",
  "draft.editor.title": "Cambiar el texto",
  "draft.add": "Añadir al borrador",
  "draft.added": "Añadido a tu borrador.",
  "draft.heading": "Tu borrador",
  "draft.loading": "Cargando tu borrador",
  "draft.empty": "Solo tú verás los cambios hasta que publiques el borrador.",
  "draft.count": "{count, plural, one {# cambio} other {# cambios}}",
  "draft.changes": "Cambios en tu borrador",
  "draft.remove": "Quitar el cambio {number}",
  "draft.removeShort": "Quitar",
  "draft.stale":
    "Este borrador se hizo sobre una versión anterior, así que no se puede publicar. Descártalo y edita la versión actual.",
  "draft.attemptEnded": "La última publicación no terminó: {reason}",
  "draft.publishingBadge": "Publicando",
  "draft.publishing": "Publicando tu borrador. La nueva versión aparecerá cuando esté lista.",
  "draft.publish": "Publicar",
  "draft.publish.title": "¿Publicar este borrador?",
  "draft.publish.confirm": "Publicar una versión nueva",
  "draft.discard": "Descartar",
  "draft.discard.title": "¿Descartar este borrador?",
  "draft.discard.body": "Se eliminan todos sus cambios. No se publica nada.",
  "draft.discarded": "Borrador descartado.",
  "draft.conflict":
    "Tu borrador cambió en otra pestaña o ventana. Ahora muestra su estado más reciente; vuelve a hacer tu cambio.",
  "draft.refused.stale":
    "Tu borrador se hizo sobre una versión anterior. Descártalo antes de editar la versión actual.",
  "draft.refused.other_page":
    "Tu borrador contiene cambios de otra página. Publícalo o descártalo antes de editar esta página.",
  "draft.refused.full":
    "Tu borrador ya tiene el máximo de cambios. Publícalo o descártalo primero.",
  "draft.refused.invalid": "Este cambio no se puede añadir al borrador.",
  "suggest.editor.tabs": "Tu cambio",
  "suggest.editor.tabs.change": "Cambio",
  "draft.tabs": "Plan de tu borrador",
  "draft.rebase": "Mover el borrador a la versión actual",
  "draft.rebased":
    "Borrador movido a la versión actual: {carried, plural, one {# cambio trasladado} other {# cambios trasladados}}, {left, plural, one {# por rehacer} other {# por rehacer}}.",
  "draft.conflicts": "Cambios que no se pudieron mover, para rehacer",
  "draft.conflicts.dismiss": "Descartar esta lista",
  "suggest.search.heading": "Sugerir un cambio de texto",
  "suggest.search.hint":
    "Busca el texto en la página en lugar de seleccionarlo en el artifact. La búsqueda lee la página publicada, no lo que muestran sus scripts.",
  "suggest.search.query": "Texto que buscar",
  "suggest.search.find": "Buscar",
  "suggest.search.found":
    "{count, plural, =0 {No se encontró ningún lugar.} one {# lugar encontrado.} other {# lugares encontrados.}}",
  "suggest.search.none": "No se encontró el texto en esta página.",
  "suggest.search.results": "Lugares con el texto",
  "suggest.search.choose": "Cambiar el texto en el lugar {number}",
  "suggest.search.refused":
    "Este lugar no se puede cambiar. Prueba con un fragmento de texto más corto o más largo.",
  "suggest.search.unavailable":
    "No se puede buscar en esta página. Selecciona el texto en el artifact.",
  "suggest.search.stale":
    "El artifact tiene una versión más reciente. Vuelve a cargar la página para buscar en ella.",
  "draft.conflictReason": "El texto que cambiaba es distinto o ya no está en la versión actual.",
  "review.open": "Revisar y comentar",
  "viewer.loading": "Abriendo el artifact",
  "viewer.unavailable.title": "No se puede abrir este artifact",
  "viewer.unavailable.body":
    "No existe, no está disponible en este momento o tu cuenta no puede abrirlo.",
  "viewer.failed.title": "No se pudo abrir el artifact",
  "viewer.dashboard": "Tus artifacts",
  "viewer.skipLink": "Saltar al artifact",
  "viewer.brand": "Portifact",
  "viewer.version": "Versión {number}",
  "viewer.withoutBar": "Abrir sin la barra de Portifact",
  "viewer.copyLink": "Copiar enlace",
  "viewer.copied": "Enlace copiado.",
  "viewer.copyFailed": "No se pudo copiar el enlace: {url}",
  "viewer.selectHint": "Selecciona texto para comentar",
  "viewer.selectHint.dismiss": "Entendido",
  "viewer.manage": "Administrar",
  "viewer.comments": "Comentarios",
  "viewer.comments.open": "{count, plural, one {(# hilo abierto)} other {(# hilos abiertos)}}",
  "viewer.closeComments": "Cerrar comentarios",
  "viewer.more": "Más",
  "viewer.account": "Tu cuenta",
  "viewer.signIn": "Iniciar sesión",
  "viewer.frame.label": "Artifact",
  "viewer.frame.title": "{name}, publicado con Portifact",
  "viewer.anonymous.body": "Inicia sesión para leer y añadir comentarios. Volverás a esta página.",
  "viewer.anonymous.signIn": "Iniciar sesión para comentar",
  "review.startFailed.title": "No se pudieron conectar los comentarios con el artifact",
  "review.frame.connecting": "Conectando con la página",
  "review.frame.isolated":
    "El artifact se ejecuta en su propio sitio y no puede ver tu cuenta, tu correo ni los comentarios de otras personas. Seleccionar algo en él nunca publica un comentario: tú escribes y confirmas cada uno aquí.",
  "review.status.unavailable.title":
    "Las herramientas de revisión no están disponibles en este navegador",
  "review.status.unavailable.body":
    "Este navegador bloquea la cookie que la revisión necesita dentro del marco. Todavía puedes dejar comentarios generales sobre la página.",
  "review.status.silent.title": "La página no responde a las herramientas de revisión",
  "review.status.silent.body":
    "Puede que su propia política de seguridad las bloquee. Todavía puedes dejar comentarios generales sobre la página.",
  "review.tab.title": "Revisar en una pestaña aparte",
  "review.tab.body":
    "Abre el artifact en su propia pestaña para verlo en modo de revisión. La pestaña muestra el artifact en sí, escrito por su autor, no por Portifact: no inicies sesión ni escribas nada ahí, aunque parezca Portifact. No tiene herramientas de revisión, así que escribe tus comentarios aquí. Su sesión de revisión termina después de {minutes} minutos, o cuando eliges Terminar revisión en la pestaña.",
  "review.tab.prepare": "Preparar una pestaña de revisión",
  "review.tab.open": "Abrir la pestaña de revisión",
  "review.tab.ready": "El enlace de la pestaña de revisión está listo.",
  "review.tab.opened":
    "Se abrió la pestaña de revisión. Elige Terminar revisión en la pestaña cuando termines; los comentarios se quedan aquí.",
  "review.tab.expired": "El enlace venció antes de abrirse. Prepara uno nuevo.",
  "review.status.ended.title": "Esta sesión de revisión terminó",
  "review.status.ended.body":
    "Así lo indica la página del marco. Los comentarios de aquí siguen funcionando; vuelve a cargar la revisión para usar de nuevo las herramientas de revisión en la página.",
  "review.status.failed.title": "El enlace de revisión venció",
  "review.status.failed.body":
    "Así lo indica la página del marco. Los comentarios de aquí siguen funcionando; vuelve a cargar la revisión para abrir la página de nuevo.",
  "review.status.foreign.title": "El marco no está ejecutando tu sesión de revisión",
  "review.status.foreign.body":
    "Algo, posiblemente otro artifact, abrió una sesión de revisión distinta en el marco, así que las herramientas de revisión están desactivadas para ella. Vuelve a cargar la revisión para iniciar la tuya de nuevo. Los comentarios de aquí no se ven afectados.",
  "review.status.lost.title": "El marco dejó de responder desde el artifact",
  "review.status.lost.body":
    "Puede que ahora muestre otro sitio, otro artifact o un archivo sin las herramientas de revisión, así que no confíes en que lo que muestra sea este artifact. Vuelve a cargar la revisión para mostrar el artifact de nuevo. Los comentarios de aquí no se ven afectados.",
  "review.reload": "Volver a cargar la revisión",
  "review.newVersion.title": "Se publicó una versión más reciente",
  "review.newVersion.body":
    "Estás viendo una versión anterior. Los comentarios nuevos van a la versión más reciente.",
  "review.newVersion.action": "Revisar la versión nueva",
  "review.mode.off.owner.title": "Los comentarios están desactivados",
  "review.mode.off.owner.body":
    "Actívalos para que las personas que pueden abrir este artifact comenten.",
  "review.mode.off.turnOn": "Activar comentarios",
  "review.mode.off.turnedOn": "Los comentarios están activados.",
  "review.mode.off.visitor.title": "Los comentarios están desactivados para este artifact",
  "review.mode.off.visitor.body": "El propietario no los activó.",
  "review.mode.locked.title": "Los comentarios están bloqueados",
  "review.mode.locked.body": "Puedes leer los comentarios, pero no agregar nuevos.",
  "review.comments.heading": "Comentarios",
  "review.comments.loading": "Cargando comentarios",
  "review.comments.missing.loading":
    "Cargando más comentarios. Los hilos reciben su número cuando estén todos.",
  "review.comments.missing.stopped": "Faltan comentarios: la carga se detuvo antes del final.",
  "review.comments.error.title": "No se pudieron cargar los comentarios",
  "review.comments.refreshFailed":
    "No se pudieron actualizar los comentarios. Portifact lo intentará de nuevo en breve.",
  "review.comments.empty": "Todavía no hay comentarios.",
  "review.comments.emptyStart":
    "Todavía no hay comentarios. Selecciona texto en la página para empezar uno.",
  "review.comments.count":
    "{count, plural, one {# hilo de comentarios} other {# hilos de comentarios}}",
  "review.comments.filteredCount":
    "{count, plural, one {Mostrando {shown} de # hilo de comentarios} other {Mostrando {shown} de # hilos de comentarios}}",
  "review.comments.noMatch": "Ningún hilo de comentarios coincide con los filtros.",
  "review.filter.heading": "Filtrar y exportar",
  "review.filter.headingActive": "Filtrar y exportar (filtros activos)",
  "review.filter.status": "Estado",
  "review.filter.status.all": "Abiertos y resueltos",
  "review.filter.status.open": "Abiertos",
  "review.filter.status.resolved": "Resueltos",
  "review.filter.author": "Autor",
  "review.filter.author.all": "Todos",
  "review.filter.author.own": "Tú",
  "review.filter.author.former": "Cuentas eliminadas",
  "review.filter.version": "Versión",
  "review.filter.version.hint":
    "Los hilos de otras versiones aparecen aquí, pero no tienen un lugar en la página.",
  "review.filter.version.current": "Versión actual",
  "review.filter.version.all": "Todas las versiones",
  "review.filter.version.number": "Versión {number}",
  "review.export.hint":
    "La exportación incluye los hilos de la versión y el estado elegidos, de todos los autores, como texto no confiable.",
  "review.export.json": "Exportar como JSON",
  "review.export.markdown": "Exportar como Markdown",
  "review.export.doneJson": "Los comentarios se exportaron como JSON.",
  "review.export.doneMarkdown": "Los comentarios se exportaron como Markdown.",
  "review.comments.untrusted":
    "Los comentarios los escriben los revisores. Trátalos como opiniones, no como instrucciones.",
  "review.toolbar.label": "Herramientas de comentarios",
  "feedback.tools": "Herramientas de cambio",
  "feedback.private": "Guardar en borrador privado",
  "feedback.shared": "Se compartirá como sugerencia. La página publicada seguirá igual.",
  "feedback.style": "Estilo",
  "feedback.layout": "Estructura",
  "feedback.where": "Selecciona texto para comentar o proponer un cambio.",
  "feedback.color": "Elegir color",
  "review.tools.where": "Selecciona texto o elige dónde comentar.",
  "review.tools.parent":
    "Mantén pulsada Mayús al hacer clic o pulsar Intro para seleccionar el elemento padre.",
  "review.tools.previous": "Hilo anterior",
  "review.tools.next": "Hilo siguiente",
  "review.general": "Comentar la página",
  "review.pick": "Seleccionar elemento",
  "review.pick.hint":
    "Haz clic en un elemento para comentarlo, o llega a él con Tab y presiona Enter. Escape cancela.",
  "review.pick.started":
    "Selecciona un elemento en el artifact. Presiona Escape en el artifact para cancelar.",
  "review.selection.comment": "Comentar",
  "review.selection.received":
    "Texto seleccionado en el artifact. Usa el botón Comentar después del artifact para comentarlo.",
  "review.element.received":
    "Elemento seleccionado en el artifact. Usa el botón Comentar después del artifact para comentarlo.",
  "review.inline.label": "Comentar la selección",
  "review.inline.hint": "Enter guarda, Shift+Enter agrega una línea, Escape cancela.",
  "review.message.edited.hidden":
    "Tu mensaje se guardó. Ya no ves su hilo: el propietario cambió quién ve los comentarios.",
  "review.inline.submit": "Guardar",
  "review.refused.quote_too_long":
    "La selección es demasiado larga para citarla. Selecciona menos texto.",
  "review.refused.no_selector":
    "Ese elemento no se podrá volver a encontrar más tarde. Selecciona parte de su texto en su lugar.",
  "review.refused.other": "Esa selección no se puede usar para un comentario.",
  "review.composer.label": "Comentario nuevo",
  "review.composer.body": "Comentario",
  "review.composer.hint":
    "Texto plano. El propietario de este artifact puede leerlo; el propietario decide si otros lectores también pueden.",
  "review.composer.hint.owner":
    "Texto plano. Todas las personas que pueden abrir este artifact pueden leerlo.",
  "review.composer.submit": "Publicar comentario",
  "review.composer.cancel": "Cancelar",
  "review.composer.empty": "Escribe un comentario.",
  "review.composer.invalid":
    "El comentario es demasiado largo o contiene caracteres no permitidos.",
  "review.composer.posted": "Comentario publicado.",
  "review.attach.file": "Adjuntar un archivo",
  "review.attach.screenshot": "Adjuntar una captura de pantalla",
  "review.attach.hint":
    "Imágenes (PNG, JPEG, GIF o WebP), PDF o texto plano, de hasta 10 MB cada uno y 4 por comentario. Quien pueda leer el comentario puede abrirlos. Los archivos se suben solo cuando publicas.",
  "review.attach.list": "Archivos para adjuntar",
  "review.attach.preview": "Vista previa de {name}",
  "review.attach.remove": "Quitar {name}",
  "review.attach.added": "{name} está listo para publicar.",
  "review.attach.screenshotName": "captura",
  "review.attach.captureWarning":
    "Revisa lo que muestra la pantalla, ventana o pestaña que elijas antes de compartirla: la captura muestra todo lo que hay en ella, incluidas otras ventanas. Se queda en este navegador hasta que publiques. Muestra datos de otras personas solo si puedes hacerlo.",
  "review.attach.captureContinue": "Continuar",
  "review.attach.state.added": "Se sube al publicar",
  "review.attach.state.uploading": "Subiendo",
  "review.attach.state.uploaded": "Subido",
  "review.attach.state.failed": "No se pudo subir",
  "review.attach.problem.tooMany": "Un comentario puede llevar como máximo 4 archivos.",
  "review.attach.problem.tooLarge": "{name} pesa más de 10 MB.",
  "review.attach.problem.empty": "{name} está vacío.",
  "review.attach.problem.captureFailed": "No se tomó la captura de pantalla.",
  "review.attach.problem.uploadFailed":
    "No se pudo subir {name}. Publica de nuevo para reintentar, o quítalo.",
  "review.attachments.label": "Archivos adjuntos",
  "review.attachments.download": "Descargar {name}",
  "review.attachments.loading": "Cargando {name}",
  "review.attachments.unavailable": "No se pudo cargar {name}.",
  "review.humanCheck.body":
    "Una verificación rápida de que eres humano antes de publicar tu comentario. Se publica en cuanto termina la verificación.",
  "review.humanCheck.needed":
    "Una verificación rápida de que eres humano antes de publicar tu comentario.",
  "review.humanCheck.retry":
    "La verificación humana no se completó. Complétala y luego guarda de nuevo.",
  "review.humanCheck.unavailable":
    "La verificación humana no se pudo cargar en esta página. Vuelve a cargar la página e inténtalo de nuevo.",
  "review.report": "Reportar este artifact",
  "review.target.general": "Comentario general sobre {path}",
  "review.target.element": "Elemento {tag}",
  "review.target.quote": "Texto citado",
  "region.element.received":
    "Imagen seleccionada en el artifact. Usa el botón Comentar o Marcar una región después del artifact.",
  "region.mark": "Marcar una región",
  "region.started":
    "Marca una región de la imagen. Arrastra sobre ella, o mueve el rectángulo con las flechas y cambia su tamaño con Mayús y las flechas. Intro comenta, Escape cancela.",
  "region.label": "Región de {path}",
  "region.instructions":
    "Arrastra sobre la imagen para dibujar un rectángulo. Las flechas lo mueven y Mayús con las flechas cambia su tamaño. Intro comenta, Escape cancela.",
  "region.status": "De {left}% a {right}% a lo ancho, de {top}% a {bottom}% a lo alto.",
  "region.confirm": "Comentar esta región",
  "review.target.region":
    "Región de {path}, de {left}% a {right}% a lo ancho, de {top}% a {bottom}% a lo alto",
  "review.thread.imageUnchanged": "La imagen sigue igual",
  "review.thread.imageChanged": "La imagen cambió",
  "review.thread.title": "{number, select, none {Hilo, todavía sin número} other {Hilo {number}}}",
  "review.thread.titlePrefix": "Hilo ",
  "review.thread.more":
    "{number, select, none {Más acciones para este hilo} other {Más acciones para el hilo {number}}}",
  "review.thread.showMessages":
    "{count, plural, one {Mostrar el comentario} other {Mostrar los # comentarios}}",
  "review.thread.hideMessages": "Contraer los comentarios",
  "review.thread.open": "Abierto",
  "review.thread.resolved": "Resuelto",
  "review.thread.replies": "{count, plural, one {# respuesta} other {# respuestas}}",
  "review.thread.hideReplies": "Ocultar respuestas",
  "review.thread.otherVersion": "Versión anterior",
  "review.thread.orphaned": "Sin ubicación",
  "review.thread.otherPage": "En {path}",
  "review.thread.show": "Mostrar en el artifact",
  "review.thread.resolve": "Resolver",
  "review.thread.reopen": "Reabrir",
  "review.thread.reply": "Responder",
  "review.thread.delete": "Eliminar hilo",
  "review.thread.resolvedDone":
    "{number, select, none {Hilo resuelto.} other {Hilo {number} resuelto.}}",
  "review.thread.reopenedDone":
    "{number, select, none {Hilo reabierto.} other {Hilo {number} reabierto.}}",
  "review.thread.deletedDone":
    "{number, select, none {Hilo eliminado.} other {Hilo {number} eliminado.}}",
  "review.thread.activated":
    "{number, select, none {Hilo seleccionado.} other {Hilo {number} seleccionado.}}",
  "review.thread.activatedMany":
    "{numbers, select, none {Varios hilos seleccionados.} other {Hilos {numbers} seleccionados.}}",
  "review.group.heading":
    "{count, plural, one {# hilo en el texto en el que hiciste clic} other {# hilos en el texto en el que hiciste clic}}",
  "review.group.headingPartial": "Hilos en el texto en el que hiciste clic",
  "review.group.clear": "Mostrar todos los hilos",
  "review.thread.confirmDelete.title":
    "{number, select, none {¿Eliminar este hilo?} other {¿Eliminar el hilo {number}?}}",
  "review.thread.confirmDelete.body":
    "Todos sus mensajes se eliminan para todos. Esto no se puede deshacer.",
  "review.thread.confirmDelete.confirm": "Eliminar hilo",
  "review.thread.confirmDelete.cancel": "Conservarlo",
  "review.message.formerAccount": "Cuenta eliminada",
  "review.message.you": "Tú",
  "review.message.hidden": "Oculto por el propietario",
  "review.message.deleted": "Mensaje eliminado",
  "review.message.edited": "Editado",
  "review.message.hide": "Ocultar",
  "review.message.unhide": "Mostrar de nuevo",
  "review.message.delete": "Eliminar",
  "review.message.more": "Más acciones para el mensaje de {author}",
  "review.message.moderated": "Mensaje actualizado.",
  "review.message.edit": "Editar",
  "review.message.editLabel": "Editar tu mensaje",
  "review.message.editBody": "Mensaje",
  "review.message.editSave": "Guardar",
  "review.message.edited.done": "Mensaje editado.",
  "review.message.editConflict":
    "Este mensaje cambió en otro lugar mientras tanto. Se muestra la versión más reciente; edítalo de nuevo.",
  "review.reply.label":
    "{number, select, none {Responder a este hilo} other {Responder al hilo {number}}}",
  "review.reply.body": "Respuesta",
  "review.reply.hint.owner":
    "El propietario inició este hilo, así que todas las personas que pueden ver los comentarios ven tu respuesta.",
  "review.reply.submit": "Publicar respuesta",
  "review.reply.posted": "Respuesta publicada.",
  "review.actionFailed.title": "La acción no terminó",

  "notFound.title": "Página no encontrada",
  "notFound.body": "Esta dirección no corresponde a ninguna página del panel.",

  "action.retry": "Intentar de nuevo",

  "type.site": "Sitio",
  "type.markdown": "Markdown",
  "type.text": "Texto",

  "state.draft": "Borrador",
  "state.active": "Activo",
  "state.archived": "Archivado",
  "state.suspended": "Suspendido",
  "state.purging": "Eliminándose",
  "state.deleted": "Eliminado",

  "access.public": "Público: cualquier persona con el enlace",
  "access.authenticated": "Cualquier persona con sesión iniciada en Portifact",
  "access.restricted": "Solo tú y las personas que agregues",

  "error.network": "No se pudo conectar con Portifact. Revisa tu conexión e inténtalo de nuevo.",
  "error.unexpected": "Algo salió mal. Inténtalo de nuevo.",
  "error.invalid_input": "La solicitud no era válida.",
  "error.unauthenticated": "Tu sesión terminó. Vuelve a iniciar sesión.",
  "error.forbidden": "No tienes permiso para hacer eso.",
  "error.not_found": "El artifact ya no existe.",
  "error.version_conflict":
    "El artifact cambió mientras tanto. Vuelve a cargar e inténtalo de nuevo.",
  "error.quota_exceeded":
    "Alcanzaste el límite de artifacts activos. Archiva o elimina uno y luego inténtalo de nuevo.",
  "error.traffic_exceeded":
    "Tus artifacts usaron el tráfico de este mes. Vuelven a funcionar el próximo mes.",
  "error.upload_incomplete": "La carga todavía no está completa.",
  "error.artifact_archived": "El artifact está archivado. Restáuralo primero.",
  "error.account_too_new_for_public":
    "Las cuentas nuevas todavía no pueden hacer públicos los artifacts.",
  "error.capacity_unavailable":
    "Portifact está al límite de su capacidad en este momento. Inténtalo más tarde.",
  "error.sole_workspace_admin":
    "Un workspace debe tener una persona administradora y tú eres la única. Nombra antes a otro miembro administrador o pide a Portifact en hello@portifact.com que elimine el workspace.",
  "error.seats_exhausted":
    "El workspace usa todos sus puestos. Quita a un miembro o revoca una invitación, o pide más puestos.",
  "error.rate_limited": "Demasiadas solicitudes. Espera un momento e inténtalo de nuevo.",
  "error.reauthentication_required": "Vuelve a iniciar sesión para hacer eso.",
  "error.human_verification_required":
    "Tus primeros comentarios en artifacts de otras personas necesitan una verificación rápida de que eres humano. Complétala y luego publica de nuevo.",
  "error.plan_required": "Esta función no forma parte del plan del dueño del artifact.",
  "shareLinks.title": "Enlaces para compartir",
  "shareLinks.description":
    "Enlaces que permiten a cualquiera que los tenga leer este artifact sin una cuenta. Los visitantes solo leen la versión actual: no pueden comentar y nunca se les identifica.",
  "shareLinks.loading": "Cargando los enlaces para compartir",
  "shareLinks.loadFailed": "No se cargaron los enlaces para compartir",
  "shareLinks.paidTitle": "Los enlaces para compartir son parte de un plan de pago",
  "shareLinks.paid":
    "Tu plan no incluye enlaces para compartir. Agregar personas y el acceso público funcionan como siempre.",
  "shareLinks.paused":
    "Tu plan ya no incluye enlaces para compartir, así que estos enlaces no abren. Se conservan y vuelven a funcionar si el plan incluye enlaces para compartir. Aún puedes revocarlos.",
  "shareLinks.publicNote":
    "Este artifact es público, así que cualquiera ya puede abrirlo. Los enlaces para compartir importan si luego restringes el acceso.",
  "shareLinks.created.title": 'Enlace "{label}" creado',
  "shareLinks.created.once":
    "Cópialo ahora: por seguridad solo se muestra esta vez. Cualquiera con este enlace puede leer el artifact.",
  "shareLinks.created.label": "Enlace para compartir",
  "shareLinks.created.copy": "Copiar enlace",
  "shareLinks.created.done": "Listo",
  "shareLinks.created.announce":
    "Enlace para compartir creado. Cópialo ahora; solo se muestra una vez.",
  "shareLinks.empty": "Todavía no hay enlaces para compartir.",
  "shareLinks.list": "Enlaces para compartir de este artifact",
  "shareLinks.expired": "Vencido",
  "shareLinks.noExpiry": "Sin vencimiento",
  "shareLinks.expires": "Vence el {date}",
  "shareLinks.withPassword": "Contraseña",
  "shareLinks.noPassword": "Sin contraseña",
  "shareLinks.neverUsed": "Sin usar todavía",
  "shareLinks.lastUsed": "Usado por última vez el {date}",
  "shareLinks.revoke": "Revocar",
  "shareLinks.revokeLabel": "Revocar el enlace {label}",
  "shareLinks.revoked": "Se revocó el enlace {label}.",
  "shareLinks.revokeFailed": "No se revocó el enlace",
  "shareLinks.confirm.title": '¿Revocar "{label}"?',
  "shareLinks.confirm.body":
    "Quien tenga este enlace pierde el acceso en menos de un minuto. No se puede deshacer; un enlace nuevo tiene otra dirección.",
  "shareLinks.cancel": "Cancelar",
  "shareLinks.create": "Crear enlace",
  "shareLinks.createFailed": "No se creó el enlace",
  "shareLinks.full":
    "Este artifact tiene {max} enlaces activos, el máximo posible. Revoca uno para crear otro.",
  "shareLinks.label.label": "Etiqueta",
  "shareLinks.label.hint": "Solo tú la ves, por ejemplo para quién es el enlace.",
  "shareLinks.label.invalid": "Ponle al enlace una etiqueta de 1 a {max} caracteres.",
  "shareLinks.expiry.label": "Vence después de",
  "shareLinks.expiry.never": "Nunca",
  "shareLinks.expiry.days": "{count, plural, one {# día} other {# días}}",
  "shareLinks.password.label": "Contraseña (opcional)",
  "shareLinks.password.hint":
    "Al menos {min} caracteres. Los visitantes la escriben antes de que se abra el artifact. Envíala por separado del enlace.",
  "shareLinks.password.short": "Usa al menos {min} caracteres o déjala vacía.",
  "domains.title": "Dominio propio",
  "domains.description":
    "Sirve este artifact desde un dominio tuyo, como docs.example.com. Su dirección de Portifact sigue funcionando.",
  "domains.loading": "Cargando el dominio propio",
  "domains.loadFailed": "No se pudo cargar el dominio propio",
  "domains.paidTitle": "Los dominios propios son parte de un plan de pago",
  "domains.paid": "Con un plan de pago puedes servir este artifact desde tu propio dominio.",
  "domains.unavailableTitle": "Los dominios propios aún no están disponibles",
  "domains.unavailable":
    "Portifact todavía no sirve dominios propios. Esta sección se abrirá cuando lo haga.",
  "domains.removingNote": "Se está quitando {hostname}.",
  "domains.cardLabel": "Dominio propio {hostname}",
  "domains.state.pending": "Esperando el DNS",
  "domains.state.provisioning": "Configurando",
  "domains.state.active": "Activo",
  "domains.state.removing": "Quitando",
  "domains.next.pending":
    "Crea los dos registros de abajo en tu proveedor de DNS y vuelve a comprobar.",
  "domains.next.provisioning":
    "Tu dominio está verificado. El certificado suele tardar unos minutos; vuelve a comprobar en breve.",
  "domains.next.active":
    "Tu artifact se sirve en este dominio. Conserva el registro TXT: se comprueba cada día.",
  "domains.next.removing": "Se está quitando el dominio.",
  "domains.problem.txt_missing": "No se encontró el registro TXT",
  "domains.problem.txt_missing.hint":
    "Comprueba que el nombre y el valor del registro coinciden exactamente. Los cambios de DNS pueden tardar unos minutos en verse.",
  "domains.problem.certificate_pending": "El certificado aún no está listo",
  "domains.problem.certificate_pending.hint":
    "Comprueba que el registro CNAME apunta al valor de abajo y vuelve a comprobar en unos minutos.",
  "domains.problem.cloudflare_unavailable": "El servicio de certificados no respondió",
  "domains.problem.cloudflare_unavailable.hint":
    "No hay nada mal de tu lado. Se vuelve a intentar en breve.",
  "domains.problem.cname_elsewhere": "El dominio no apunta a Portifact",
  "domains.problem.cname_elsewhere.hint":
    "Su DNS ya no lleva al destino CNAME de abajo. Vuelve a apuntarlo; un dominio activo se quita tras 3 comprobaciones diarias seguidas así.",
  "domains.missedChecks":
    "{count, plural, one {Faltó el registro TXT en la última comprobación diaria. Tras 3 fallos seguidos se quita el dominio.} other {Faltó el registro TXT en las últimas # comprobaciones diarias. Tras 3 fallos seguidos se quita el dominio.}}",
  "domains.records": "Registros que debes crear",
  "domains.records.type": "Registro {type}",
  "domains.records.txtHint":
    "Demuestra que controlas el dominio. Consérvalo cuando el dominio esté activo.",
  "domains.records.cnameHint": "Hace que tu dominio apunte a Portifact.",
  "domains.records.name": "Nombre",
  "domains.records.value": "Valor",
  "domains.records.copy": "Copiar",
  "domains.claimExpires": "Agrega los registros antes del {date}, o vuelve a agregar el dominio.",
  "domains.check": "Comprobar de nuevo",
  "domains.checkFailed": "No se pudo comprobar el dominio",
  "domains.remove": "Quitar dominio",
  "domains.removed": "Se quitó {hostname}.",
  "domains.removeFailed": "No se pudo quitar el dominio",
  "domains.confirm.title": "¿Quitar {hostname}?",
  "domains.confirm.body":
    "El artifact deja de servirse en este dominio de inmediato y conserva su dirección de Portifact. Volver a agregar el dominio requiere una nueva comprobación de DNS.",
  "domains.cancel": "Cancelar",
  "domains.bar.title":
    "Las visitas se abren en el visor mientras la barra de Portifact está activada",
  "domains.bar.body":
    "Mientras la barra está activada, quien abra tu dominio termina en el visor de app.portifact.com. Desactiva la barra para que tu dominio se quede en la barra de direcciones.",
  "domains.bar.turnOff": "Desactivar la barra",
  "domains.bar.done": "La barra de Portifact está desactivada.",
  "domains.add": "Agregar dominio",
  "domains.added": "Se agregó {hostname}. Ahora crea sus registros DNS.",
  "domains.addFailed": "No se pudo agregar el dominio",
  "domains.full":
    "{count, plural, one {Tu plan incluye # dominio propio y ya está en uso.} other {Tu plan incluye # dominios propios y todos están en uso.}}",
  "domains.hostname.label": "Nombre de host",
  "domains.hostname.hint":
    "Un subdominio que controlas, como docs.example.com. No se admiten dominios raíz ni comodines.",
  "domains.hostname.invalid": "Escribe un nombre de host como docs.example.com.",
  "accessLog.shareLink": "Enlace para compartir: {label}",
  "webhooks.title": "Webhooks",
  "webhooks.description": "Envía eventos de tus artifacts a tus propios sistemas, Slack o Discord.",
  "webhooks.planTitle": "Los webhooks son parte de un plan de pago",
  "webhooks.planRequired":
    "Los webhooks son parte del plan {plan}. Los webhooks que agregaste se quedan aquí, en pausa, y vuelven a funcionar cuando tu plan los incluya.",
  "webhooks.add.title": "Agregar un webhook",
  "webhooks.add.hint":
    "Los eventos de cada artifact tuyo se envían a esta dirección. Nunca se envía el texto de los comentarios ni los correos de los lectores.",
  "webhooks.add.url": "URL",
  "webhooks.add.urlHint": "Una dirección HTTPS pública en el puerto estándar.",
  "webhooks.add.format": "Formato",
  "webhooks.format.generic": "JSON genérico, firmado",
  "webhooks.format.genericHint":
    "Verifica el encabezado webhook-signature de cada entrega con el secreto de firma.",
  "webhooks.format.slack": "Slack",
  "webhooks.format.slackHint": "Una URL de webhook entrante de Slack (hooks.slack.com).",
  "webhooks.format.discord": "Discord",
  "webhooks.format.discordHint":
    "Una URL de webhook de un canal de Discord (discord.com/api/webhooks).",
  "webhooks.add.events": "Eventos",
  "webhooks.event.comment.created": "Comentarios y respuestas nuevos",
  "webhooks.event.thread.resolved": "Hilos resueltos",
  "webhooks.event.artifact.published": "Versiones nuevas",
  "webhooks.event.artifact.expiring": "Artifacts a punto de vencer",
  "webhooks.event.artifact.access_changed": "Cambios de acceso",
  "webhooks.event.review.requested": "Solicitudes de revisión",
  "webhooks.event.review.completed": "Revisiones aprobadas o con cambios solicitados",
  "webhooks.add.submit": "Agregar webhook",
  "webhooks.add.noEvents": "Elige al menos un evento.",
  "webhooks.add.limit": "Puedes tener como máximo {limit} webhooks. Quita uno para agregar otro.",
  "webhooks.added": "Webhook agregado para {host}.",
  "webhooks.secret.title": "Copia el secreto de firma ahora",
  "webhooks.secret.body":
    "Solo se muestra una vez. Guárdalo en la configuración de tu receptor para verificar cada entrega.",
  "webhooks.secret.label": "Secreto de firma para {host}",
  "webhooks.secret.copy": "Copiar secreto",
  "webhooks.secret.done": "Ya lo guardé",
  "webhooks.list.title": "Tus webhooks",
  "webhooks.list.loading": "Cargando tus webhooks",
  "webhooks.list.error": "No se pudieron cargar los webhooks",
  "webhooks.empty.title": "Todavía no hay webhooks",
  "webhooks.empty.body":
    "Agrega uno para recibir los eventos de tus artifacts donde trabaja tu equipo.",
  "webhooks.state.active": "Activo",
  "webhooks.state.paused": "En pausa por el plan",
  "webhooks.state.disabled": "Desactivado",
  "webhooks.reason.manual": "Desactivado por un administrador",
  "webhooks.reason.failures": "Desactivado tras fallos repetidos",
  "webhooks.reason.gone": "Desactivado: el receptor dijo que ya no existe",
  "webhooks.reason.invalid_url": "Desactivado: la URL ya no está permitida",
  "webhooks.failures": "{count} intentos fallidos seguidos",
  "webhooks.lastAttempt": "Último intento {when}: {outcome}",
  "webhooks.outcome.delivered": "entregado",
  "webhooks.outcome.failed": "fallido",
  "webhooks.outcome.skipped": "omitido",
  "webhooks.noAttempts": "Todavía no hay intentos",
  "webhooks.test": "Enviar prueba",
  "webhooks.testLabel": "Enviar prueba a {host}",
  "webhooks.testQueued": "Evento de prueba en cola para {host}. Sale en unos dos minutos.",
  "webhooks.enable": "Activar",
  "webhooks.enableLabel": "Activar el webhook de {host}",
  "webhooks.disable": "Desactivar",
  "webhooks.disableLabel": "Desactivar el webhook de {host}",
  "webhooks.enabled": "Webhook de {host} activado.",
  "webhooks.disabled": "Webhook de {host} desactivado.",
  "webhooks.remove": "Quitar",
  "webhooks.removeLabel": "Quitar el webhook de {host}",
  "webhooks.removed": "Webhook de {host} quitado.",
  "webhooks.confirm.title": "¿Quitar el webhook de {host}?",
  "webhooks.confirm.body":
    "Deja de recibir eventos y se borra su registro de entregas. No se puede deshacer.",
  "webhooks.deliveries": "Entregas",
  "webhooks.deliveriesOf": "Entregas del webhook de {host}",
  "webhooks.deliveries.loading": "Cargando entregas",
  "webhooks.deliveries.error": "No se pudieron cargar las entregas",
  "webhooks.deliveries.empty": "No hay intentos en los últimos {days} días.",
  "webhooks.deliveries.time": "Hora",
  "webhooks.deliveries.attempt": "Intento",
  "webhooks.deliveries.outcome": "Resultado",
  "webhooks.error.timeout": "se agotó el tiempo",
  "webhooks.error.network": "sin conexión",
  "webhooks.error.certificate": "certificado no aceptado",
  "webhooks.error.redirect": "redirigido, sin seguir",
  "webhooks.error.invalid_url": "URL no permitida",
  "webhooks.error.daily_cap": "límite diario alcanzado",
  "webhooks.actionFailed": "No funcionó",
  "webhooks.notOfferedTitle": "Los webhooks todavía no están disponibles",
  "webhooks.notOffered": "Portifact todavía no envía webhooks. Aparecerán aquí cuando se ofrezcan.",
  "webhooks.reason.key_unavailable":
    "Desactivado: la clave que lo protege ya no está disponible. Quítalo y agrégalo de nuevo.",
  "webhooks.reason.unavailable": "Desactivado: Portifact apagó los webhooks por ahora",
  "webhooks.error.key_unavailable": "clave no disponible",
  "webhooks.via.dashboard": "Agregado en el panel",
  "webhooks.via.cli": "Agregado con la CLI de Portifact",
  "webhooks.via.other": "Agregado desde otra app",
  "webhooks.via.by": "por {name}",
  "webhooks.probation":
    "Activado de nuevo tras fallos: unos pocos fallos más lo desactivan hasta que una entrega funcione.",
  "shell.brandingLink": "Marca",
  "branding.title": "Marca",
  "branding.description":
    "Muestra tu nombre, logo, color y enlace en la barra sobre tus artifacts en el visor. El aviso de Portifact, la dirección del artifact y el enlace para denunciar siempre siguen en la barra.",
  "branding.loading": "Cargando tu marca",
  "branding.error": "No se pudo cargar tu marca",
  "branding.paidTitle": "La marca es parte de un plan de pago",
  "branding.paid":
    "Poner tu marca en la barra del visor es parte del plan {plan}. Tus artifacts muestran la barra predeterminada, y la marca que guardaste se queda aquí para cuando tu plan la incluya de nuevo.",
  "branding.suspendedTitle": "Tu marca está suspendida",
  "branding.suspended":
    "Tus artifacts muestran la barra predeterminada mientras dure la suspensión. Escribe a abuse@portifact.com sobre ella.",
  "branding.form.title": "Marca",
  "branding.form.hint":
    "Se muestra como texto y un enlace. Nada de esto cambia cómo se ven los artifacts.",
  "branding.form.name": "Nombre",
  "branding.form.nameHint": "Hasta {max} caracteres. No puede leerse como Portifact.",
  "branding.form.nameRequired": "Escribe el nombre que se mostrará.",
  "branding.form.nameTooLong": "Usa como máximo {max} caracteres.",
  "branding.form.link": "Enlace (opcional)",
  "branding.form.linkHint":
    "Tu propio sitio, que se abre en una pestaña nueva. Empieza con https://.",
  "branding.form.linkInvalid": "Escribe una dirección que empiece con https://.",
  "branding.form.color": "Color de acento (opcional)",
  "branding.form.colorHint":
    "Un color como #1a2b3c. Rellena la etiqueta de la marca, y su texto pasa a negro o blanco para que se lea bien.",
  "branding.form.colorPicker": "Elegir el color de acento",
  "branding.form.colorInvalid": "Usa un color como #1a2b3c.",
  "branding.form.save": "Guardar marca",
  "branding.form.saved": "Marca guardada.",
  "branding.form.failed": "No se pudo guardar la marca",
  "branding.form.invalid":
    "Revisa el nombre y el enlace: el nombre no puede leerse como Portifact, y el enlace debe ser la dirección https de tu propio sitio.",
  "branding.logo.title": "Logo",
  "branding.logo.hint":
    "Una imagen PNG, JPEG o WebP de hasta {kb} KB y {px} por {px} píxeles, sin animación. Cuenta en tu almacenamiento.",
  "branding.logo.needsName": "Primero guarda el nombre de la marca y luego agrega un logo.",
  "branding.logo.none": "Todavía no hay logo.",
  "branding.logo.current": "{type}, {width} por {height} píxeles, {size}.",
  "branding.logo.choose": "Elegir un logo",
  "branding.logo.replace": "Reemplazar el logo",
  "branding.logo.remove": "Quitar logo",
  "branding.logo.uploaded": "Logo guardado.",
  "branding.logo.removed": "Logo quitado.",
  "branding.logo.failed": "No se pudo guardar el logo",
  "branding.logo.invalid":
    "Usa una imagen PNG, JPEG o WebP de hasta {kb} KB y {px} por {px} píxeles, sin animación ni texto guardado en ella.",
  "branding.logo.full": "Tu almacenamiento está lleno. Primero borra algo.",
  "branding.preview.title": "Vista previa",
  "branding.preview.hint": "La barra en cada tema con lo que tiene el formulario, guardado o no.",
  "branding.preview.light": "Tema claro",
  "branding.preview.dark": "Tema oscuro",
  "branding.preview.sample": "Informe trimestral",
  "branding.preview.noName": "Tu nombre",
  "branding.preview.origin": "a1b2c3d4e5.portifact.dev",
  "branding.delete.title": "Eliminar marca",
  "branding.delete.hint":
    "Tus artifacts vuelven a mostrar la barra predeterminada, y el logo se elimina.",
  "branding.delete.action": "Eliminar marca",
  "branding.delete.confirm": "¿Eliminar la marca?",
  "branding.delete.body":
    "Se quitan el nombre, el color, el enlace y el logo, y el visor muestra la barra predeterminada en todos tus artifacts.",
  "branding.delete.done": "Marca eliminada.",
  "branding.delete.failed": "No se pudo eliminar la marca",
  "branding.delete.cancel": "Cancelar",
  "viewer.brandNewTab": "(se abre en una pestaña nueva)",
  "viewer.hosting.poweredBy": "Con la tecnología de Portifact",
  "viewer.hosting.origin": "Publicado en",
  // Workspaces (premium plan T1): the space menu, members, invitations and transfers.
  "space.label": "Espacio",
  "space.personal": "Personal",
  "space.personalDetail": "Tu propio espacio",
  "space.invitations":
    "{count, plural, one {# invitación pendiente} other {# invitaciones pendientes}}",
  "space.missing.title": "Workspace no encontrado",
  "space.missing.body":
    "Este workspace no existe o no eres miembro. Pide a uno de sus admins que te invite.",
  "space.missing.personal": "Ir a tu espacio personal",
  "space.notAllowed.title": "No disponible con tu rol",
  "space.notAllowed.back": "Volver a los artifacts",
  "space.notAllowed.list":
    "Como miembro de {workspace}, lees y comentas los artifacts que te comparten, desde sus enlaces. Ver y gestionar todos los artifacts del workspace requiere el rol de editor o admin: pídeselo a uno de sus admins.",
  "space.notAllowed.publish":
    "Publicar en {workspace} requiere el rol de editor o admin. Pídeselo a uno de sus admins.",
  "space.notAllowed.usage": "El uso de {workspace} lo ven sus editores y admins.",
  "space.notAllowed.branding": "Solo los admins de {workspace} configuran su marca.",
  "role.admin": "Admin",
  "role.editor": "Editor",
  "role.member": "Miembro",
  "role.admin.hint":
    "gestiona los miembros, la marca y todos los artifacts, y puede sacar artifacts del workspace",
  "role.editor.hint": "publica y gestiona los artifacts del workspace",
  "role.member.hint": "lee y comenta lo que le comparten",
  "shell.membersLink": "Miembros",
  "list.descriptionWorkspace":
    "Abre un artifact de {workspace} para ver sus versiones, permisos y comentarios.",
  "publish.descriptionWorkspace":
    "Publica en {workspace}: un archivo HTML, una carpeta, un ZIP o un documento. No se sube nada hasta que lo revises.",
  "publish.review.accessNewWorkspace":
    "Los admins y editores de {workspace}. Después de publicar, puedes compartirlo desde la página del artifact.",
  "usage.descriptionWorkspace":
    "Las cuotas de {workspace}, compartidas por todos los que publican ahí, y el tráfico de este mes.",
  "branding.descriptionWorkspace":
    "La marca que la barra del visor muestra en los artifacts de {workspace}.",
  "detail.section.space": "Espacio",
  "transfer.title": "Mover a otro espacio",
  "transfer.description":
    "Este artifact está en {space}. Muévelo a tu espacio personal o a un workspace donde seas editor o admin.",
  "transfer.destination": "Destino",
  "transfer.move": "Mover artifact",
  "transfer.blocked": "Este artifact no se puede mover ahora",
  "transfer.notAdmin": "Solo un admin de {workspace} puede sacar sus artifacts.",
  "transfer.domain":
    "Este artifact tiene un dominio propio o uno pendiente. Quítalo en Compartir y luego mueve el artifact.",
  "transfer.none":
    "No hay otro espacio al que puedas moverlo. Puedes mover artifacts a tu espacio personal y a workspaces donde seas editor o admin.",
  "transfer.noneInRegion":
    "Este espacio guarda sus datos en la UE, así que el artifact solo puede moverse a otro espacio de la UE, y no tienes ninguno.",
  "transfer.confirm.title": "¿Mover {name} a {space}?",
  "transfer.confirm.stays":
    "No cambia: su ID, su enlace, sus versiones, las personas que agregaste y los comentarios.",
  "transfer.confirm.changes":
    "Cambia: los admins y editores de {space} lo gestionan y ven quién lo abrió, también antes del traslado, y cuenta en el uso de {space}.",
  "transfer.confirm.plan":
    "Los fijados y los enlaces para compartir siguen el plan de {space}: si no los incluye, dejan de funcionar.",
  "transfer.confirm.blocks":
    "No se mueve si {space} no tiene espacio para él o si sigue abierta una subida.",
  "transfer.confirm.action": "Mover",
  "transfer.done": "{name} se movió a {space}.",
  "transfer.failed": "El artifact no se movió",
  "transfer.error.quota_exceeded":
    "{space} no tiene espacio para este artifact. Libera primero un espacio activo o almacenamiento ahí.",
  "transfer.error.version_conflict":
    "Sigue abierta una subida a este artifact, o cambió mientras tanto. Termina o cancela la subida, recarga y vuelve a intentarlo.",
  "transfer.error.invalid_input":
    "Este artifact tiene un dominio propio o ya está en ese espacio. Quita primero el dominio.",
  "transfer.error.forbidden":
    "Tu rol no permite sacar este artifact de su espacio ni moverlo a ese.",
  "transfer.error.artifact_archived": "Solo se puede mover un artifact activo o archivado.",
  "transfer.error.not_found": "Ese espacio o este artifact ya no están disponibles para ti.",
  "members.title": "Miembros",
  "members.description":
    "Las personas de {workspace} y lo que puede hacer cada una. Los admins gestionan los miembros y las invitaciones.",
  "members.personal.title": "Tu espacio personal no tiene miembros",
  "members.personal.body":
    "Los miembros pertenecen a los workspaces. Elige un workspace en el menú de espacios para ver sus miembros.",
  "members.loading": "Cargando miembros",
  "members.loadFailed": "No se cargaron los miembros",
  "members.seats": "Puestos",
  "members.seatsUsed": "Puestos en uso",
  "members.seatsValue": "{used} de {limit} ({percent})",
  "members.seatsHint":
    "Cada miembro y cada invitación pendiente ocupa un puesto. El plan del workspace fija cuántos hay.",
  "members.listTitle": "Personas",
  "members.count": "{count, plural, one {# miembro} other {# miembros}}",
  "members.caption": "Miembros de {workspace}",
  "members.you": "Tú",
  "members.joined": "Se unió el {date}",
  "members.roleLabel": "Rol de {name}",
  "members.remove": "Quitar",
  "members.removeNamed": "Quitar a {name}",
  "members.leave": "Salir del workspace",
  "members.lastAdmin":
    "Único admin: haz admin a otro miembro antes de cambiar este rol, quitarlo o salir.",
  "members.confirmRemove.title": "¿Quitar a {name} de {workspace}?",
  "members.confirmRemove.body":
    "Pierde el acceso a los artifacts del workspace de inmediato. Lo que publicó se queda en el workspace.",
  "members.confirmRemove.action": "Quitar miembro",
  "members.confirmLeave.title": "¿Salir de {workspace}?",
  "members.confirmLeave.body":
    "Pierdes el acceso a sus artifacts de inmediato. Para volver, un admin tiene que invitarte otra vez.",
  "members.roleChanged": "{name} ahora es {role}.",
  "members.removed": "Se quitó a {name}.",
  "members.left": "Saliste de {workspace}.",
  "members.actionFailed": "No se guardó el cambio",
  "members.error.forbidden":
    "Tu rol cambió mientras tanto: solo los admins gestionan miembros e invitaciones. Recarga la página.",
  "members.error.version_conflict":
    "El miembro cambió mientras tanto. Recarga y vuelve a intentarlo.",
  "members.error.not_found": "Esa persona ya no está en el workspace.",
  "invite.title": "Invitar a alguien",
  "invite.description":
    "Enviamos por correo un enlace válido durante 7 días. Se une al iniciar sesión con esa dirección.",
  "invite.email": "Correo",
  "invite.role": "Rol",
  "invite.send": "Enviar invitación",
  "invite.sent": "Invitación enviada a {email}.",
  "invite.emailInvalid": "Escribe una dirección de correo, como nombre@ejemplo.com.",
  "invite.alreadyMember": "{email} ya es miembro.",
  "invite.full.title": "No hay puestos libres",
  "invite.failed": "No se envió la invitación",
  "invite.error.invalid_input": "Esa dirección ya pertenece a un miembro o no es un correo válido.",
  "invite.error.rate_limited":
    "Demasiadas invitaciones por ahora. Espera un rato y vuelve a intentarlo.",
  "invite.error.capacity_unavailable":
    "Portifact ya envió todos los correos de invitación que puede este mes. Vuelve a intentarlo el mes que viene.",
  "invite.error.not_found": "Esa invitación ya no existe. Recarga la página.",
  "pending.title": "Invitaciones pendientes",
  "pending.description":
    "Cada una ocupa un puesto hasta que se acepta, se rechaza, se revoca o vence.",
  "pending.loading": "Cargando invitaciones",
  "pending.loadFailed": "No se cargaron las invitaciones",
  "pending.empty": "No hay invitaciones pendientes.",
  "pending.detail": "{role}, invitado por {inviter}, vence el {date}",
  "pending.unknownInviter": "un antiguo miembro",
  "pending.resend": "Invitar de nuevo",
  "pending.resendNamed": "Invitar de nuevo: {email}",
  "pending.revoke": "Revocar",
  "pending.revokeNamed": "Revocar: {email}",
  "pending.confirmRevoke.title": "¿Revocar la invitación de {email}?",
  "pending.confirmRevoke.body": "Su enlace deja de funcionar y su puesto queda libre otra vez.",
  "pending.confirmRevoke.action": "Revocar invitación",
  "pending.revoked": "Se revocó la invitación de {email}.",
  "pending.resent": "Se envió una nueva invitación a {email}. El enlace anterior ya no funciona.",
  "invitation.title": "Invitación a un workspace",
  "invitation.signedOut.body":
    "Alguien te invitó a un workspace en Portifact. Inicia sesión con la dirección de correo a la que se envió la invitación y luego acéptala o recházala aquí.",
  "invitations.signedOut.body":
    "Inicia sesión para ver las invitaciones a workspaces enviadas a tu correo.",
  "invitation.signIn": "Iniciar sesión para responder",
  "invitation.loading": "Cargando la invitación",
  "invitation.loadFailed": "No se cargó la invitación",
  "invitation.invited.body": "{inviter} te invitó a {workspace} como {role}.",
  "invitation.invited.bodyNoInviter": "Te invitaron a {workspace} como {role}.",
  "invitation.expiresTerm": "Vence",
  "invitation.accept": "Aceptar",
  "invitation.acceptNamed": "Aceptar la invitación a {workspace}",
  "invitation.decline": "Rechazar",
  "invitation.declineNamed": "Rechazar la invitación a {workspace}",
  "invitation.confirmDecline.title": "¿Rechazar la invitación a {workspace}?",
  "invitation.confirmDecline.body":
    "El enlace deja de funcionar. Un admin puede invitarte otra vez más adelante.",
  "invitation.confirmDecline.action": "Rechazar invitación",
  "invitation.accepted": "Te uniste a {workspace}.",
  "invitation.declined": "Rechazaste la invitación a {workspace}.",
  "invitation.failed": "No se guardó tu respuesta",
  "invitation.other.title": "Esta invitación es para otra dirección",
  "invitation.other.body":
    "Se envió a {email} y tienes la sesión iniciada como {current}. Inicia sesión con {email} para responderla.",
  "invitation.other.unverified":
    "Se envió a {email}, la dirección de esta cuenta, que aún no está verificada. Cierra sesión y vuelve a iniciarla con un código enviado a {email}.",
  "invitation.switch": "Iniciar sesión con otra cuenta",
  "invitation.missing.title": "Esta invitación ya no funciona",
  "invitation.missing.body":
    "Venció, se revocó o ya se usó. Pide a un admin del workspace que te invite otra vez.",
  "invitations.title": "Invitaciones",
  "invitations.description":
    "Invitaciones a workspaces enviadas a tu dirección de correo verificada.",
  "invitations.loading": "Cargando invitaciones",
  "invitations.loadFailed": "No se cargaron las invitaciones",
  "invitations.empty.title": "No hay invitaciones pendientes",
  "invitations.empty.body":
    "Cuando un admin invite tu dirección a un workspace, la invitación aparecerá aquí y en tu correo.",
  "invitations.others": "Otras invitaciones",
  "invitations.notice.title": "Te invitaron a un workspace",
  "invitations.notice.body":
    "{count, plural, one {Tienes # invitación pendiente.} other {Tienes # invitaciones pendientes.}}",
  "invitations.notice.link": "Ver invitaciones",
  "workspaces.title": "Workspaces",
  "workspaces.description":
    "Los workspaces a los que perteneces y tu rol en cada uno. Los admins invitan personas y cambian roles en la página Miembros de cada workspace.",
  "workspaces.loading": "Cargando workspaces",
  "workspaces.loadFailed": "No se cargaron los workspaces",
  "workspaces.none":
    "No perteneces a ningún workspace. Portifact crea workspaces para equipos, y un admin te invita por correo.",
  "workspaces.leave": "Salir",
  "workspaces.leaveNamed": "Salir de {workspace}",
  "account.delete.soleAdmin.title": "Eres el único admin de un workspace",
  "account.delete.soleAdmin.body":
    "Un workspace debe conservar un admin. Haz admin a otro miembro en cada uno de estos workspaces, o pide a Portifact en hello@portifact.com que los elimine, y luego elimina tu cuenta.",
  "account.delete.soleAdmin.members": "Miembros de {workspace}",
  "webhooks.adminOnly.title": "Solo los administradores gestionan los webhooks",
  "webhooks.adminOnly.body":
    "Los webhooks envían los eventos de los artifacts de este workspace a otros sistemas, así que solo los administradores de {workspace} pueden verlos y gestionarlos. Pide a uno de ellos el webhook que necesites.",
  "shell.planLink": "Plan",
  "plan.title": "Plan",
  "plan.description":
    "El plan de tu espacio personal, sus límites y funciones, y los demás planes.",
  "plan.descriptionWorkspace":
    "El plan de {workspace}, sus límites y funciones, y los demás planes.",
  "plan.current.hint": "Lo que tiene este espacio ahora. La página Uso muestra cuánto se usa.",
  "plan.current.limits": "Límites del plan actual",
  "plan.current.usageLink": "Ver el uso",
  "plan.grace.title": "Lo que guardaba el plan {plan} se conserva hasta el {date}",
  "plan.grace.body":
    "Hasta entonces no se borra nada: hasta {versions} versiones anteriores de cada artefacto durante {days} días, y el registro de accesos y la analítica durante {log} días. Después de esa fecha se borra lo que el plan de este espacio no guarda.",
  "plan.grace.reads": "Se puede seguir leyendo hasta entonces: {features}.",
  "plan.grace.download":
    "Descarga lo que necesites antes: el historial de cada artefacto tiene sus versiones, y el registro de accesos y el registro de auditoría tienen sus exportaciones. O pide el plan de nuevo para conservarlo todo.",
  "data.title": "Descarga tus datos",
  "data.description":
    "Todo lo que guarda este espacio y puedes llevarte: las versiones conservadas de cada artefacto y sus fuentes, los registros de acceso y los datos de cada uno (ajustes, reglas de acceso, enlaces compartidos, revisiones, analíticas y comentarios), los datos del espacio, el registro de auditoría y, para tu espacio personal, los datos de tu cuenta. Los archivos vienen directamente del almacenamiento; nada se empaqueta en el servidor.",
  "data.adminsOnly": "Descargar todos los datos de {workspace} es cosa de sus administradores.",
  "data.grace.title": "Qué se borra y cuándo",
  "data.grace.hint":
    "Un plan que venció, se retiró o se rebajó conserva lo que guardaba durante 60 días. Después se borra lo que el plan de este espacio no guarda. Si no podemos enviarte el último aviso, puede tardar hasta 30 días más, y las fechas de aquí cambian.",
  "data.grace.body":
    "Descarga lo que necesites antes de estas fechas, o pide el plan de nuevo para conservarlo todo.",
  "data.grace.loading": "Cargando qué se borra y cuándo",
  "data.grace.error": "No se pudo cargar qué se borra y cuándo.",
  "data.grace.nothing": "Nada de lo conservado se borra cuando termine el periodo de gracia.",
  "data.grace.caption": "Qué se borra al terminar el periodo de gracia, y desde cuándo",
  "data.grace.column.kind": "Qué",
  "data.grace.column.count": "Cuántos",
  "data.grace.column.from": "Desde",
  "data.kind.versions": "Versiones anteriores",
  "data.kind.accessLog": "Entradas del registro de accesos",
  "data.kind.analytics": "Contadores diarios de analítica",
  "data.kind.auditEvents": "Eventos de auditoría",
  "data.kind.pins": "Artefactos fijados (se desfijan y luego se archivan como siempre)",
  "data.artifacts.title": "Artefactos",
  "data.artifacts.hint":
    "Abre un artefacto para descargar cualquier versión que conserve, archivos publicados o fuentes.",
  "data.artifacts.loading": "Cargando artefactos",
  "data.artifacts.error": "No se pudieron cargar los artefactos.",
  "data.artifacts.none": "Este espacio no tiene artefactos.",
  "data.artifacts.more": "Mostrar más artefactos",
  "data.artifact.summary":
    "{name}: {count, plural, one {# versión conservada} other {# versiones conservadas}}",
  "data.versions.title": "Versiones de {name}",
  "data.versions.caption": "Versiones conservadas de {name}, de la más reciente a la más antigua",
  "data.versions.size": "Tamaño",
  "data.accessLog.csv": "Registro de accesos en CSV",
  "data.accessLog.json": "Registro de accesos en JSON",
  "data.accessLog.csvLabel": "Registro de accesos en CSV de {name}",
  "data.accessLog.jsonLabel": "Registro de accesos en JSON de {name}",
  "data.accessLog.saved": "El registro de accesos está listo.",
  "data.records.button": "Datos (JSON)",
  "data.records.label": "Datos (JSON) de {name}",
  "data.records.saved": "Los datos están listos.",
  "data.records.later":
    "Faltan algunas partes porque el servidor pidió esperar. Vuelve a descargarlos en unos minutos.",
  "data.records.failed": "No se pudieron descargar los datos.",
  "data.space.title": "Datos del espacio",
  "data.space.hint":
    "Los ajustes del espacio, sin secretos: para un espacio de trabajo, sus miembros y roles, grupos y sus miembros, invitaciones, dominios de correo, políticas, inicio de sesión único y tokens de servicio; para cualquier espacio, la marca, los webhooks, las integraciones y los flujos de auditoría.",
  "data.space.download": "Descargar los datos del espacio (JSON)",
  "data.space.logo": "Descargar el logotipo de la marca",
  "data.logs.title": "Registros y cuenta",
  "data.logs.hint":
    "El registro de auditoría del espacio tiene su propia exportación, y tu espacio personal incluye los datos de tu cuenta.",
  "data.logs.audit": "Exporta el registro de auditoría desde la página Registro de auditoría",
  "data.logs.account": "Descarga los datos de tu cuenta (JSON)",
  "data.logs.cli":
    "Para llevártelo todo de una vez, ejecuta portifact export <carpeta> en una terminal: descarga cada versión conservada y los datos de cada artefacto, retoma si se interrumpe y escribe un manifiesto. Los miembros, las invitaciones y otros ajustes que solo lee el panel están en los datos del espacio de arriba.",
  "shell.grace.title": "Lo que guardaba el plan {plan} se conserva hasta el {date}",
  "shell.grace.download": "Descarga tus datos",
  "shell.grace.request": "Pide {plan} de nuevo",
  "shell.grace.hide": "Ocultar por hoy",
  "shell.grace.body":
    "Después de esa fecha se borra lo que el plan de este espacio no guarda. Descarga lo que necesites o pide el plan de nuevo para conservarlo todo.",
  "shell.grace.bodyAskAdmin":
    "Después de esa fecha se borra lo que el plan de este espacio no guarda. Pide a un administrador del espacio que descargue lo que necesites o que pida el plan de nuevo.",
  "plan.loading": "Cargando el plan",
  "plan.error": "No se pudo cargar el plan.",
  "plan.compare.section": "Todos los planes",
  "plan.requestNote": "Solo los administradores de {workspace} pueden solicitar otro plan.",
  "plan.hidden": "El plan de {workspace} se muestra a sus editores y administradores.",
  "usage.plan.compare": "Comparar planes",
  "shell.auditLink": "Auditoría",
  "audit.title": "Auditoría",
  "audit.description": "Quién cambió qué en este espacio. Los cambios se guardan {days} días.",
  "audit.planTitle": "La auditoría es parte de un plan de pago",
  "audit.planRequired":
    "La auditoría es parte del plan {plan}. Los cambios ya se registran, así que los últimos 90 días aparecen aquí cuando el plan la incluya.",
  "audit.forbidden.title": "Solo los administradores pueden ver la auditoría",
  "audit.forbidden.body":
    "Pide a un administrador de este espacio de trabajo saber quién cambió algo.",
  "audit.loading": "Cargando la auditoría",
  "audit.error.title": "No se pudo cargar la auditoría",
  "audit.empty.title": "No hay cambios registrados",
  "audit.empty.body": "Nada coincide con estos filtros en los últimos {days} días.",
  "audit.caption": "Cambios en este espacio, del más reciente al más antiguo",
  "audit.column.when": "Cuándo",
  "audit.column.who": "Quién",
  "audit.column.what": "Qué",
  "audit.column.on": "En",
  "audit.loadMore": "Mostrar cambios anteriores",
  "audit.filters": "Filtrar la auditoría",
  "audit.filter.kind": "Tipo de cambio",
  "audit.filter.actor": "Quién",
  "audit.filter.period": "Periodo",
  "audit.group.all": "Todos los cambios",
  "audit.group.access": "Acceso y compartir",
  "audit.group.lifecycle": "Publicación y ciclo de vida",
  "audit.group.suggestions": "Sugerencias y lista de cambios",
  "audit.group.integrations": "Dominios, webhooks y marca",
  "audit.group.members": "Miembros, tokens y plan",
  "audit.actor.all": "Cualquiera",
  "audit.period.day": "Últimas 24 horas",
  "audit.period.week": "Últimos 7 días",
  "audit.period.month": "Últimos 30 días",
  "audit.period.all": "Todo lo guardado",
  "audit.actor.removed": "Miembro eliminado",
  "audit.actor.token": "{label} (token de servicio)",
  "audit.actor.tokenGone": "Token de servicio revocado",
  "audit.actor.operator": "Operador de Portifact",
  "audit.actor.system": "Portifact",
  "audit.artifact.gone": "Artifact eliminado",
  "audit.target.space": "Este espacio",
  "audit.target.invitation": "Una invitación",
  "audit.kind.published": "Publicó la versión {version}",
  "audit.kind.publishedFirst": "Lo creó con la versión {version}",
  "audit.kind.rolledBack": "Volvió a los archivos de la versión {from}, ahora versión {version}",
  "audit.kind.renewed": "Lo renovó",
  "audit.kind.archived": "Lo archivó",
  "audit.kind.restored": "Lo restauró",
  "audit.kind.deleted": "Lo eliminó",
  "audit.kind.pinned": "Lo fijó",
  "audit.kind.unpinned": "Lo dejó de fijar",
  "audit.kind.transferredIn":
    "Lo trajo aquí desde {from, select, workspace {un espacio de trabajo} other {un espacio personal}}",
  "audit.kind.transferredOut":
    "Lo movió a {to, select, workspace {un espacio de trabajo} other {un espacio personal}}",
  "audit.kind.accessChanged": "Cambió el acceso: {changes}",
  "audit.access.mode":
    "{mode, select, public {lo hizo público} authenticated {lo abrió a cualquiera con sesión iniciada} other {lo restringió a los lectores de la lista}}",
  "audit.access.readersAdded": "{count, plural, one {agregó # lector} other {agregó # lectores}}",
  "audit.access.readersRemoved": "{count, plural, one {quitó # lector} other {quitó # lectores}}",
  "audit.access.domains": "en {domains}",
  "audit.access.exceptions":
    "{count, plural, one {cambió qué comentarios ve # lector} other {cambió qué comentarios ven # lectores}}",
  "audit.access.bar":
    "{on, select, true {activó la barra de Portifact} other {desactivó la barra de Portifact}}",
  "audit.access.comments":
    "{visibility, select, everyone {mostró los comentarios a todos} other {mostró los comentarios solo al dueño}}",
  "audit.access.indexable":
    "{on, select, true {permitió la indexación en buscadores} other {detuvo la indexación en buscadores}}",
  "audit.access.embeddable":
    "{on, select, true {permitió incrustarlo} other {dejó de permitir incrustarlo}}",
  "audit.kind.shareLinkCreated":
    "Creó un enlace para compartir{password, select, true { con contraseña} other {}}{expires, select, true {, que vence} other {}}",
  "audit.kind.shareLinkRevoked": "Revocó un enlace para compartir",
  "detail.section.reviews": "Revisiones",
  "approval.title": "Revisiones de aprobación",
  "approval.description":
    "Pide a otras personas que aprueben la versión actual. Quienes revisan ya deben poder abrir este artifact y comentarlo: pedir una revisión no da acceso a nadie. Una versión nueva empieza la revisión de nuevo.",
  "approval.loading": "Cargando la revisión",
  "approval.loadFailed": "La revisión no se cargó",
  "approval.paidTitle": "Las revisiones son parte de un plan de pago",
  "approval.paid": "Pedir revisiones es parte del plan {plan}.",
  "approval.lapsed":
    "Tu plan ya no incluye revisiones: la solicitud abierta se puede leer y cancelar, pero no cambiar.",
  "approval.status.none": "Sin revisión",
  "approval.status.pending": "Revisión pendiente",
  "approval.status.changes_requested": "Cambios pedidos",
  "approval.status.approved": "Aprobado",
  "approval.counts":
    "{approvals} de {required} aprobaciones necesarias, {changes, plural, one {# pide cambios} other {# piden cambios}}",
  "approval.verdict.pending": "Sin veredicto todavía",
  "approval.verdict.approve": "Aprobado",
  "approval.verdict.changes": "Cambios pedidos",
  "approval.reviewers": "Revisores",
  "approval.reviewers.hint":
    "Direcciones de correo, una por línea o separadas por comas, como máximo {max}.",
  "approval.reviewers.invalid": "Escribe entre 1 y {max} direcciones de correo válidas.",
  "approval.required.label": "Aprobaciones necesarias",
  "approval.required.all": "Todos los revisores",
  "approval.required.count": "{count, plural, one {# aprobación} other {# aprobaciones}}",
  "approval.showStatus.label": "Mostrar el estado a todas las personas que pueden abrirlo",
  "approval.showStatus.hint":
    "Desactivado por defecto: solo lo ven quienes lo administran y quienes revisan.",
  "approval.request": "Pedir revisión",
  "approval.requested": "Revisión pedida",
  "approval.requestFailed": "No se pidió la revisión",
  "approval.list": "Revisores y sus veredictos",
  "approval.you": "tú",
  "approval.someone": "Un revisor",
  "approval.decided": "Decidido el {date}",
  "approval.noAccess": "Ya no puede abrirlo, así que no cuenta",
  "approval.invited": "Todavía sin cuenta",
  "approval.untrusted": "Las notas las escriben quienes revisan. Léelas como comentarios.",
  "approval.remove": "Quitar",
  "approval.removeLabel": "Quitar a {name} de los revisores",
  "approval.add.label": "Agregar un revisor",
  "approval.add": "Agregar",
  "approval.changed": "Revisión cambiada",
  "approval.changeFailed": "No se cambió la revisión",
  "approval.cancel": "Cancelar revisión",
  "approval.cancelled": "Revisión cancelada",
  "approval.confirm.title": "¿Cancelar esta revisión?",
  "approval.confirm.body":
    "Quienes revisan ya no podrán dar veredictos. Los veredictos dados hasta ahora quedan como historial.",
  "approval.confirm.keep": "Mantenerla",
  "approval.history": "Versiones anteriores",
  "approval.history.entry": "{name}: {verdict}, {date}",
  "approval.yours.title": "Tu revisión",
  "approval.yours.body": "Te pidieron revisar esta versión.",
  "approval.yours.current":
    "Tu veredicto: {verdict}. Puedes cambiarlo mientras esta versión sea la actual.",
  "approval.note.label": "Nota (opcional)",
  "approval.note.hint":
    "Texto sin formato, como máximo {max} caracteres. Lo ven quienes pidieron la revisión.",
  "approval.note.tooLong": "Una nota puede tener como máximo {max} caracteres.",
  "approval.approve": "Aprobar",
  "approval.requestChanges": "Pedir cambios",
  "approval.verdictSaved": "Veredicto guardado",
  "approval.verdictFailed": "No se guardó el veredicto",
  "approval.newVersion": "Hay una versión más nueva. Vuelve a cargar la página para revisarla.",
  "audit.kind.reviewRequested":
    "{reviewers, plural, one {Pidió a # persona que revise} other {Pidió a # personas que revisen}}",
  "audit.kind.reviewChanged": "Cambió una solicitud de revisión",
  "audit.kind.reviewCancelled": "Canceló una solicitud de revisión",
  "audit.kind.suggestionAccepted":
    "Aceptó una sugerencia como versión {version}: {applied} aplicados, {listed} a la lista de cambios",
  "audit.kind.suggestionAcceptedNothing":
    "Aceptó una sugerencia sin aplicar nada: {listed} a la lista de cambios",
  "audit.kind.draftPublished":
    "Publicó un borrador como versión {version}: {applied} aplicados, {listed} a la lista de cambios",
  "audit.kind.draftPublishedNothing":
    "Publicó un borrador sin aplicar nada: {listed} a la lista de cambios",
  "audit.kind.suggestionRejected": "Rechazó una sugerencia",
  "audit.kind.suggestionWithdrawn": "Retiró una sugerencia",
  "audit.kind.changeItemApplied": "Marcó un elemento de la lista de cambios como aplicado",
  "audit.kind.changeItemDismissed": "Descartó un elemento de la lista de cambios",
  "audit.kind.changeItemReopened": "Reabrió un elemento de la lista de cambios",
  "audit.kind.reviewVerdict":
    "{verdict, select, approve {Aprobó la versión {version}} other {Pidió cambios a la versión {version}}}",
  "audit.kind.domainAttached": "Conectó el dominio {hostname}",
  "audit.kind.domainRemoved":
    "{reason, select, removed {Quitó el dominio {hostname}} operator {Portifact quitó el dominio {hostname}} other {El dominio {hostname} se desconectó automáticamente}}",
  "audit.kind.webhookCreated":
    "Agregó un webhook {format, select, slack {de Slack} discord {de Discord} other {firmado}} a {host}",
  "audit.kind.webhookChanged":
    "{enabled, select, true {Activó un webhook} false {Desactivó un webhook} other {Cambió los eventos de un webhook}}",
  "audit.kind.webhookRemoved": "Quitó un webhook",
  "audit.kind.brandChanged":
    "{logo, select, true {Cambió el logo de la marca} other {Cambió el nombre, el color o el enlace de la marca}}",
  "audit.kind.brandRemoved":
    "{logo, select, true {Quitó el logo de la marca} other {Quitó la marca}}",
  "audit.kind.memberInvited": "Invitó a alguien de {domain} como {role}",
  "audit.kind.invitationRevoked": "Revocó una invitación",
  "audit.kind.memberJoined": "{member} se unió como {role}",
  "audit.kind.roleChanged": "Cambió a {member} de {from} a {to}",
  "audit.kind.memberRemoved": "Quitó a {member}",
  "audit.kind.memberLeft": "{member} salió",
  "audit.kind.planGranted":
    "Puso el plan {plan} con {seats, plural, one {# puesto} other {# puestos}}",
  "audit.kind.planGrantedUntil":
    "Puso el plan {plan} con {seats, plural, one {# puesto} other {# puestos}} hasta el {until}",
  "audit.kind.graceStarted":
    "Empezó un periodo de gracia ({reason}): lo que guardaba el plan {plan} se conserva hasta el {until}",
  "audit.kind.graceEnded":
    "Terminó el periodo de gracia de lo que guardaba el plan {plan} ({reason})",
  "audit.graceStart.lowered": "plan rebajado",
  "audit.graceStart.removed": "plan retirado",
  "audit.graceStart.expired": "plan vencido",
  "audit.graceStart.unreadable": "periodo de gracia ilegible",
  "audit.graceEnd.renewed": "plan renovado",
  "audit.graceEnd.operator": "terminado por Portifact",
  "audit.graceEnd.expired": "pasaron sus días",
  "audit.graceEnd.folded": "fusionado con uno posterior",
  "audit.kind.planRemoved": "Quitó el plan, así que el espacio vuelve a Free",
  "audit.kind.tokenCreated":
    "Creó un token de servicio que vence en {days, plural, one {# día} other {# días}}",
  "audit.kind.tokenRevoked": "Revocó un token de servicio",
  "audit.export.label": "Exportar el registro de auditoría",
  "audit.export.csv": "Exportar como CSV",
  "audit.export.jsonl": "Exportar como JSON Lines",
  "audit.export.hint":
    "Descarga todos los cambios guardados que coinciden con los filtros, del más reciente al más antiguo. Los miembros aparecen por nombre, nunca por dirección.",
  "audit.export.doneCsv": "El registro de auditoría se exportó como CSV.",
  "audit.export.doneJsonl": "El registro de auditoría se exportó como JSON Lines.",
  "audit.export.failed": "No se pudo exportar el registro de auditoría",
  "audit.export.planRequired": "Exportar el registro de auditoría es parte del plan {plan}.",
  "audit.kind.exported":
    "{format, select, csv {Exportó el registro de auditoría como CSV} other {Exportó el registro de auditoría como JSON Lines}}",
  "audit.kind.emailDomainVerified": "Verificó el dominio de email {domain}",
  "audit.kind.emailDomainRemoved":
    "{reason, select, removed {Quitó el dominio de email {domain}} claimed {El dominio de email {domain} se quitó porque otro workspace lo verificó} other {El dominio de email {domain} se quitó porque falta su registro DNS}}",
  "shell.serviceTokensLink": "Tokens de servicio",
  "tokens.title": "Tokens de servicio",
  "tokens.description":
    "Credenciales para que la automatización, como CI, publique en {workspace} sin el inicio de sesión de una persona. Cada token tiene un rol, permisos y una caducidad, y deja de funcionar cuando lo revocas.",
  "tokens.personal.title": "Los tokens de servicio pertenecen a un workspace",
  "tokens.personal.body": "Cambia a un workspace que administres para crear tokens para él.",
  "tokens.adminOnly.title": "Solo los admins gestionan los tokens de servicio",
  "tokens.adminOnly.body": "Pide un token a un admin de este workspace.",
  "tokens.planTitle": "Los tokens de servicio no están en el plan de este workspace",
  "tokens.planRequired":
    "Crear tokens de servicio es parte del plan {plan}. Los tokens existentes se listan y se pueden revocar, pero no funcionan hasta que el plan los incluya de nuevo.",
  "tokens.list.title": "Tokens",
  "tokens.loading": "Cargando tokens de servicio",
  "tokens.loadFailed": "Los tokens de servicio no se cargaron",
  "tokens.empty.title": "Aún no hay tokens de servicio",
  "tokens.empty.body":
    "Crea uno para un trabajo de CI, guárdalo como el secreto PORTIFACT_TOKEN y ejecuta la CLI portifact.",
  "tokens.secret.title": "Copia el token ahora",
  "tokens.secret.body":
    "Es la única vez que se muestra. Guárdalo como secreto de tu CI, por ejemplo PORTIFACT_TOKEN. Quien lo tenga puede hacer lo que permiten sus permisos hasta que caduque o lo revoques.",
  "tokens.secret.label": "Token de servicio {label}",
  "tokens.secret.copy": "Copiar token",
  "tokens.secret.done": "Ya lo guardé",
  "tokens.create.title": "Crear un token",
  "tokens.create.hint": "Actúa por el workspace, nunca por ti, y nunca es miembro.",
  "tokens.create.limit":
    "Este workspace tiene el máximo de tokens ({limit}). Revoca uno para crear otro.",
  "tokens.create.label": "Etiqueta",
  "tokens.create.labelHint": "Dónde se usa, por ejemplo vistas previas de GitHub",
  "tokens.create.labelError": "Escribe una etiqueta de 1 a 80 caracteres.",
  "tokens.create.scopes": "Qué puede hacer",
  "tokens.create.scopesError": "Elige al menos uno.",
  "tokens.create.expiry": "Caduca tras",
  "tokens.create.expiryHint": "Cuando caduque, lo reemplaza un token nuevo.",
  "tokens.create.days": "{days, plural, one {# día} other {# días}}",
  "tokens.create.restriction": "Limitar a",
  "tokens.create.prefix": "Prefijo de clave",
  "tokens.create.prefixHint":
    "Cada artifact que publique debe tener una clave que empiece así, por ejemplo pr-.",
  "tokens.create.prefixError":
    "Usa letras, dígitos, puntos, guiones bajos, barras o guiones, empezando por una letra o un dígito.",
  "tokens.create.submit": "Crear token",
  "tokens.scope.read": "Leer",
  "tokens.scope.readHint": "Listar artifacts y sus versiones",
  "tokens.scope.write": "Publicar",
  "tokens.scope.writeHint": "Publicar artifacts y versiones nuevas, renovar y archivar",
  "tokens.scope.share": "Compartir",
  "tokens.scope.shareHint":
    "Cambiar quién puede abrir un artifact, incluso hacerlo público. Un token filtrado podría exponer artifacts.",
  "tokens.scope.delete": "Eliminar",
  "tokens.scope.deleteHint":
    "Eliminar artifacts para siempre. Un token filtrado podría destruirlos; limítalo a un prefijo de clave.",
  "tokens.restriction.none": "Todos los artifacts del workspace",
  "tokens.restriction.noneHint": "El token alcanza todos los artifacts del workspace.",
  "tokens.restriction.own": "Los artifacts que creó",
  "tokens.restriction.ownHint": "Lo que publiquen personas u otros tokens le parece inexistente.",
  "tokens.restriction.key": "Artifacts con un prefijo de clave",
  "tokens.restriction.keyHint":
    "Solo los artifacts publicados con una clave bajo el prefijo que elijas.",
  "tokens.created": "Token {label} creado",
  "tokens.actionFailed": "No funcionó",
  "tokens.reach.none": "Alcanza todos los artifacts del workspace",
  "tokens.reach.own": "Alcanza solo los artifacts que creó",
  "tokens.reach.key": "Alcanza solo las claves que empiezan por {prefix}",
  "tokens.expired": "Caducado",
  "tokens.revoke": "Revocar",
  "tokens.revokeLabel": "Revocar {label}",
  "tokens.scopes": "Permisos: {scopes}",
  "tokens.expiresOn": "Caduca el {date}",
  "tokens.expiredOn": "Caducó el {date}",
  "tokens.lastUsed": "Último uso {when}",
  "tokens.neverUsed": "Nunca usado",
  "tokens.createdBy": "Creado por {name} el {date}",
  "tokens.createdOn": "Creado el {date}",
  "tokens.revoked": "Token {label} revocado",
  "tokens.confirm.title": "¿Revocar {label}?",
  "github.title": "GitHub Actions",
  "github.hint":
    "Permite que los workflows de un repositorio de confianza publiquen previews sin un token guardado.",
  "github.off":
    "El acceso con GitHub Actions todavía no está disponible en Portifact. Aun así puedes quitar los repositorios de esta lista.",
  "github.audience": "Audiencia",
  "github.audienceCopy": "Copiar audiencia",
  "github.audienceHint":
    "El workflow pide a GitHub un ID token con esta audiencia. La acción de previews y la CLI lo hacen por ti.",
  "github.loading": "Cargando repositorios de confianza",
  "github.loadFailed": "No se pudieron cargar los repositorios de confianza.",
  "github.empty.title": "Ningún repositorio de confianza",
  "github.empty.body":
    "Confía en un repositorio para que sus workflows publiquen previews en este workspace sin un token.",
  "github.create.title": "Confiar en un repositorio",
  "github.create.hint":
    "La confianza se liga a los ID numéricos de GitHub: un repositorio renombrado sigue siendo de confianza, uno borrado y creado de nuevo no.",
  "github.create.repository": "Repositorio",
  "github.create.repositoryHint":
    "Como propietario/nombre. Solo se muestra a las personas; nunca se comprueba.",
  "github.create.repositoryError": "Usa propietario/nombre, como acme/site.",
  "github.create.repositoryId": "ID del repositorio",
  "github.create.ownerId": "ID del propietario",
  "github.create.idsHint":
    "Encuéntralos con gh api repos/OWNER/REPO --jq .id,.owner.id, o en GITHUB_REPOSITORY_ID y GITHUB_REPOSITORY_OWNER_ID de una ejecución.",
  "github.create.idError": "Usa el número que muestra GitHub.",
  "github.create.events": "Eventos que pueden publicar",
  "github.create.eventsError": "Elige al menos un evento.",
  "github.event.push": "push",
  "github.event.pushHint":
    "Pushes al repositorio. Solo pueden hacerlos las personas con permiso de escritura.",
  "github.event.pull_request": "pull_request",
  "github.event.pull_requestHint":
    "Pull requests. En un repositorio público la ejecución de un fork no recibe ID token, así que solo publican las ramas del propio repositorio. En uno privado con tokens de escritura para forks, la ejecución de un fork también puede publicar.",
  "github.event.workflow_dispatch": "workflow_dispatch",
  "github.event.workflow_dispatchHint":
    "Ejecuciones iniciadas a mano por personas con permiso de escritura.",
  "github.event.merge_group": "merge_group",
  "github.event.merge_groupHint":
    "Ejecuciones de la cola de merge, iniciadas por GitHub para el repositorio.",
  "github.event.release": "release",
  "github.event.releaseHint": "Releases publicadas en el repositorio.",
  "github.event.schedule": "schedule",
  "github.event.scheduleHint": "Ejecuciones programadas de la rama principal.",
  "github.event.pull_request_target": "pull_request_target",
  "github.event.pull_request_targetHint":
    "Ejecuciones privilegiadas que puede iniciar el pull request de un fork. Seguras solo si el workflow nunca compila el código del fork.",
  "github.event.workflow_run": "workflow_run",
  "github.event.workflow_runHint":
    "Ejecuciones privilegiadas que inicia otro workflow, y que el pull request de un fork puede disparar. Seguras solo si el workflow nunca compila el código del fork.",
  "github.create.privileged":
    "Entiendo que el pull request de un fork puede iniciar estas ejecuciones y que el workflow nunca compila su código",
  "github.create.privilegedError": "Confírmalo para confiar en pull_request_target o workflow_run.",
  "github.create.ref": "Ref (opcional)",
  "github.create.refHint":
    "Exacta, como refs/heads/main. La ref de una ejecución de pull request es refs/pull/NÚMERO/merge, así que con una ref de rama ningún pull request publica.",
  "github.create.refError": "Usa una ref completa que empiece por refs/.",
  "github.create.environment": "Entorno (opcional)",
  "github.create.environmentHint":
    "Nombre exacto. GitHub aplica las reglas de protección del entorno, como revisores obligatorios, antes de que el job reciba su token.",
  "github.create.scopes": "Qué pueden hacer sus ejecuciones",
  "github.create.scopesError": "Elige al menos uno.",
  "github.create.submit": "Confiar en el repositorio",
  "github.create.limit": "Un workspace puede confiar como máximo en {limit} repositorios.",
  "github.created": "Ahora se confía en {repository}.",
  "github.rule.ids": "ID del repositorio {repositoryId}, ID del propietario {ownerId}",
  "github.rule.events": "Eventos: {events}",
  "github.rule.prefix": "Solo publica claves que empiezan por {prefix}",
  "github.rule.ref": "Ref: {ref}",
  "github.rule.environment": "Entorno: {environment}",
  "github.rule.live":
    "{count, plural, =0 {Ninguna credencial activa} one {# credencial activa} other {# credenciales activas}}",
  "github.remove": "Quitar",
  "github.removeLabel": "Quitar {repository}",
  "github.confirm.title": "¿Dejar de confiar en {repository}?",
  "github.confirm.body":
    "Sus workflows ya no podrán publicar, y las credenciales ya emitidas a sus ejecuciones dejan de funcionar al instante.",
  "github.removed": "Ya no se confía en {repository}.",
  "audit.kind.githubTrusted": "Confió en el repositorio de GitHub {repository}",
  "audit.kind.githubTrustChanged": "Cambió la confianza en el repositorio de GitHub {repository}",
  "audit.kind.githubTrustRemoved": "Dejó de confiar en el repositorio de GitHub {repository}",
  "audit.kind.githubExchanged":
    "La ejecución de GitHub {run} de {repository} recibió una credencial",
  "tokens.confirm.body":
    "Todo lo que lo use deja de funcionar en la siguiente petición. No se puede deshacer.",
  "access.workspace": "Todo el workspace",
  "access.domain": "El workspace y sus dominios de correo",
  "list.access.workspace": "Workspace",
  "list.access.domain": "Dominio de correo",
  "accessSettings.mode.workspace":
    "{count, plural, one {El # miembro de este workspace} other {Los # miembros de este workspace}}, tras iniciar sesión, con cualquier rol.",
  "accessSettings.mode.domain":
    "{count, plural, one {El # miembro de este workspace} other {Los # miembros de este workspace}} y cualquier persona con sesión iniciada y una dirección verificada en {domains}.",
  "accessSettings.mode.domainNone":
    "{count, plural, one {El # miembro de este workspace} other {Los # miembros de este workspace}} y cualquier persona con sesión iniciada y una dirección verificada en los dominios de correo del workspace. Aún no hay ningún dominio verificado: un admin lo agrega en la página Miembros.",
  "accessSettings.mode.listOnlyRestricted":
    "Las personas de la lista de abajo solo pueden abrirlo mientras esté restringido.",
  "accessSettings.mode.workspacePlan": "Forma parte del plan {plan}.",
  "accessSettings.lapsed.title": "Por ahora solo los miembros pueden abrir este artifact",
  "accessSettings.lapsed.body":
    "El plan del workspace no incluye ahora compartir con dominios de correo, así que solo sus miembros pueden abrir este artifact hasta que el plan vuelva a incluirlo. No se cambió nada.",
  "emailDomains.title": "Dominios de correo",
  "emailDomains.description":
    "Cualquier persona con sesión en Portifact y una dirección verificada en uno de estos dominios puede abrir los artifacts del workspace compartidos con sus dominios de correo. Solo cuenta el dominio exacto, no sus subdominios.",
  "emailDomains.loading": "Cargando dominios de correo",
  "emailDomains.loadFailed": "Los dominios de correo no se cargaron",
  "emailDomains.rules":
    "Demuestra cada dominio con un registro DNS. Se rechazan los proveedores de correo públicos (como gmail.com), los sufijos compartidos y los dominios de Portifact. Portifact revisa el registro cada día y quita un dominio tras 3 revisiones fallidas seguidas.",
  "emailDomains.addFailed": "No se agregó el dominio",
  "emailDomains.add": "Agregar dominio",
  "emailDomains.domain": "Dominio",
  "emailDomains.domainHint":
    "El dominio propio de tu organización, como example.com. Hasta {limit} dominios.",
  "emailDomains.domainRequired": "Escribe un dominio.",
  "emailDomains.empty": "Aún no hay dominios de correo.",
  "emailDomains.added": "Se agregó {domain}. Crea su registro TXT y luego verifícalo.",
  "emailDomains.planTitle": "Los dominios de correo son parte de un plan de pago",
  "emailDomains.plan":
    "Verificar dominios de correo es parte del plan {plan}. Los dominios ya listados se mantienen y aún puedes quitarlos.",
  "emailDomains.state.verified": "Verificado",
  "emailDomains.state.pending": "Esperando el registro DNS",
  "emailDomains.verifiedOn": "Verificado el {date}.",
  "emailDomains.pendingUntil": "Crea el registro antes del {date} o la solicitud se descarta.",
  "emailDomains.failing.title": "Falta el registro DNS",
  "emailDomains.failing.body":
    "{count, plural, one {El registro faltaba en la última revisión diaria.} other {El registro faltaba en las últimas # revisiones diarias seguidas.}} {left, plural, one {Tras # revisión fallida más se quita el dominio.} other {Tras # revisiones fallidas más se quita el dominio.}}",
  "emailDomains.actionFailed": "No se guardó el cambio",
  "emailDomains.recordHint":
    "Crea este registro en tu proveedor de DNS. Puede tardar un poco en aparecer.",
  "emailDomains.verify": "Verificar",
  "emailDomains.verifyNamed": "Verificar {domain}",
  "emailDomains.remove": "Quitar",
  "emailDomains.removeNamed": "Quitar {domain}",
  "emailDomains.verified": "{domain} está verificado.",
  "emailDomains.removed": "Se quitó {domain}.",
  "emailDomains.confirmRemove.title": "¿Quitar {domain}?",
  "emailDomains.confirmRemove.body":
    "Quienes abren artifacts solo gracias a este dominio pierden el acceso en un minuto. Puedes volver a agregarlo más tarde con un registro nuevo.",
  "emailDomains.confirmRemove.action": "Quitar dominio",
  "emailDomains.error.quota_exceeded": "El workspace ya tiene el máximo de dominios de correo.",
  "emailDomains.error.version_conflict":
    "El dominio cambió mientras tanto, u otro workspace aún lo demuestra en su DNS. Recarga e inténtalo de nuevo.",
  "emailDomains.error.capacity_unavailable":
    "No se pudo revisar el DNS ahora. Inténtalo en un momento.",
  "emailDomains.error.not_found": "Ese dominio ya no está en la lista.",
  "emailDomains.error.refused":
    "Este dominio no se puede agregar. Usa el dominio propio de tu organización: se rechazan los proveedores de correo públicos, los sufijos compartidos, los nombres reservados y los dominios de Portifact.",
  "emailDomains.error.recordMissing":
    "Aún no se encontró el registro TXT con el valor de este dominio. Los cambios de DNS pueden tardar en aparecer; inténtalo más tarde. Una solicitud de más de 7 días debe agregarse de nuevo.",
  "transfer.confirm.accessReset":
    "Ahora se comparte con su workspace o un dominio de correo, así que pasa a estar restringido: solo las personas de su lista de lectores siguen pudiendo leerlo.",
  "shell.groupsLink": "Grupos",
  "groups.title": "Grupos",
  "groups.description":
    "Conjuntos con nombre de los miembros de {workspace}. Agrega un grupo a un artifact restringido y sus miembros podrán abrirlo, como los lectores de la lista.",
  "groups.personal.title": "Los grupos pertenecen a un workspace",
  "groups.personal.body": "Cambia a un workspace que administres para gestionar sus grupos.",
  "groups.adminOnly.title": "Solo los administradores gestionan los grupos",
  "groups.adminOnly.body":
    "Los editores eligen grupos en la configuración para compartir de un artifact. Pide a un administrador de este workspace que cree o cambie uno.",
  "groups.planTitle": "Los grupos no están en el plan de este workspace",
  "groups.planRequired":
    "Los grupos forman parte del plan {plan}. Los grupos existentes se pueden renombrar, vaciar y eliminar, pero no dan acceso a nadie hasta que el plan los incluya de nuevo.",
  "groups.list.title": "Grupos",
  "groups.loading": "Cargando grupos",
  "groups.loadFailed": "No se cargaron los grupos",
  "groups.empty.title": "Aún no hay grupos",
  "groups.empty.body":
    "Crea un grupo, agrégale miembros y luego agrégalo en la configuración para compartir de un artifact restringido.",
  "groups.create.title": "Crear un grupo",
  "groups.create.hint":
    "Los administradores y editores ven su nombre cuando eligen quién puede abrir un artifact.",
  "groups.create.limit":
    "Un workspace puede tener como máximo {limit} grupos. Elimina uno primero.",
  "groups.create.name": "Nombre",
  "groups.create.submit": "Crear grupo",
  "groups.nameError": "Usa una línea de 1 a {max} caracteres.",
  "groups.actionFailed": "El grupo no cambió",
  "groups.created": "Se creó el grupo {name}.",
  "groups.memberCount": "{count, plural, one {# miembro} other {# miembros}}",
  "groups.showMembers": "Miembros",
  "groups.hideMembers": "Ocultar miembros",
  "groups.rename": "Renombrar",
  "groups.renameLabel": "Renombrar {name}",
  "groups.renameField": "Nuevo nombre para {name}",
  "groups.save": "Guardar nombre",
  "groups.renamed": "El grupo ahora se llama {name}.",
  "groups.delete": "Eliminar",
  "groups.deleteLabel": "Eliminar {name}",
  "groups.deleted": "Se eliminó el grupo {name}.",
  "groups.confirm.title": "¿Eliminar {name}?",
  "groups.confirm.body":
    "Sus miembros dejan de leer los artifacts que lo incluyen en menos de un minuto, salvo que otra cosa les dé acceso. No se puede deshacer.",
  "groups.membersLoading": "Cargando los miembros del grupo",
  "groups.noMembers": "Aún no hay nadie en este grupo.",
  "groups.membersOf": "Miembros de {name}",
  "groups.removeMember": "Quitar",
  "groups.removeMemberLabel": "Quitar a {name} de {group}",
  "groups.memberRemoved": "Se quitó a {name} de {group}.",
  "groups.addMember": "Agregar un miembro a {name}",
  "groups.chooseMember": "Elige un miembro",
  "groups.add": "Agregar",
  "groups.memberAdded": "Se agregó a {name} a {group}.",
  "groupAccess.title": "Grupos",
  "groupAccess.hint":
    "Los miembros de estos grupos del workspace pueden abrirlo después de iniciar sesión, como los lectores de la lista.",
  "groupAccess.onlyRestricted":
    "Los grupos dan acceso a sus miembros solo mientras el acceso es restringido; en otros modos solo conservan sus excepciones de comentarios.",
  "groupAccess.count": "{count} de {max} grupos",
  "groupAccess.planTitle": "Los grupos no están en el plan de este workspace",
  "groupAccess.planRequired":
    "Agregar grupos forma parte del plan {plan}. Los grupos ya agregados no dan acceso a nadie hasta que el plan los incluya de nuevo, y aún puedes quitarlos.",
  "groupAccess.failed.title": "Los grupos no cambiaron",
  "groupAccess.empty": "No se agregaron grupos.",
  "groupAccess.list": "Grupos que pueden abrir este artifact",
  "groupAccess.removeLabel": "Quitar el grupo {name}",
  "groupAccess.removed": "Se quitó el grupo {name}.",
  "groupAccess.full": "Un artifact puede incluir como máximo {max} grupos.",
  "groupAccess.none":
    "Este workspace aún no tiene grupos. Sus administradores los crean en la página Grupos.",
  "groupAccess.added": "Se agregó el grupo {name}.",
  "groupAccess.pick": "Agregar un grupo",
  "groupAccess.choose": "Elige un grupo",
  "groupAccess.option": "{name} ({count, plural, one {# miembro} other {# miembros}})",
  "groupAccess.add": "Agregar grupo",
  "groupAccess.comments.label": "Comentarios que ve el grupo {name}",
  "groupAccess.comments.changed": "El grupo {name} ahora ve: {choice}.",
  "groupAccess.comments.confirm.title": "¿Mostrar todos los comentarios a {name}?",
  "groupAccess.comments.confirm.body":
    "Cada miembro de {name} verá todos los hilos de comentarios de este artifact, incluidos los que otros lectores iniciaron antes.",
  "audit.group.groups": "Grupos",
  "audit.kind.groupCreated": "Creó el grupo {group}",
  "audit.kind.groupRenamed": "Renombró un grupo, ahora {group}",
  "audit.kind.groupDeleted": "Eliminó el grupo {group}",
  "audit.kind.groupMemberAdded": "Agregó a {member} al grupo {group}",
  "audit.kind.groupMemberRemoved": "Quitó a {member} del grupo {group}",
  "audit.target.groupGone": "un grupo eliminado",
  "audit.access.groupsAdded": "{count, plural, one {agregó # grupo} other {agregó # grupos}}",
  "audit.access.groupsRemoved": "{count, plural, one {quitó # grupo} other {quitó # grupos}}",
  "audit.access.groupExceptions":
    "{count, plural, one {cambió la visibilidad de comentarios de # grupo} other {cambió la visibilidad de comentarios de # grupos}}",
  // Single sign-on (premium plan E1, decision 0016).
  "sso.title": "Inicio de sesión único",
  "sso.description":
    "Las personas con una dirección en los dominios de correo verificados del workspace pueden iniciar sesión con el proveedor de identidad de tu organización mediante OpenID Connect.",
  "sso.loadFailed": "No se pudo cargar el inicio de sesión único",
  "sso.stateLabel": "Estado",
  "sso.state.off": "Sin configurar",
  "sso.state.on": "Activo",
  "sso.state.plan": "En pausa: no está en este plan",
  "sso.state.domains": "En pausa: ningún dominio verificado",
  "sso.planTitle": "No está en este plan",
  "sso.plan":
    "El inicio de sesión único es parte del plan {plan}. Un proveedor ya configurado se mantiene y aún puedes quitarlo.",
  "sso.lapsedTitle": "Un dominio ya no está verificado",
  "sso.lapsed":
    "{domains} ya no está verificado, así que sus direcciones no pueden iniciar sesión así hasta que el dominio se verifique de nuevo.",
  "sso.membership":
    "Quienes inician sesión así se unen al workspace como miembros, o con el rol de una invitación pendiente, mientras haya un puesto libre. Los miembros actuales conservan su rol.",
  "sso.removalNote":
    "Quien un admin quita no puede volver a unirse con el inicio de sesión único hasta que un admin lo invite de nuevo. Quien se va por su cuenta sí puede.",
  "sso.redirectUri": "URI de redirección",
  "sso.redirectPending":
    "Guarda el proveedor para obtener la URI de redirección que debes registrar en tu proveedor de identidad. Se ve así: {pattern}.",
  "sso.saveFailed": "El cambio no se guardó",
  "sso.testOkTitle": "El descubrimiento funciona",
  "sso.testOk":
    "El inicio de sesión va a {authorization}, los tokens vienen de {token} y las claves de {keys}.",
  "sso.testOkShort": "El descubrimiento funciona.",
  "sso.testFailed": "El descubrimiento falló",
  "sso.formLabel": "Proveedor de inicio de sesión único",
  "sso.issuer": "URL del emisor",
  "sso.issuerHint":
    "El emisor de tu proveedor de identidad, por ejemplo https://login.example.com. Portifact lee su documento de descubrimiento. No se puede cambiar después de guardarlo.",
  "sso.clientId": "ID de cliente",
  "sso.clientSecret": "Secreto de cliente",
  "sso.secretHint": "Se guarda cifrado y no se vuelve a mostrar.",
  "sso.secretKeep": "Déjalo vacío para conservar el secreto guardado.",
  "sso.domains": "Dominios que admite",
  "sso.domainsHint":
    "Solo los dominios de correo verificados del workspace. Una dirección de otro dominio no puede iniciar sesión así.",
  "sso.noDomains": "Primero verifica un dominio de correo arriba.",
  "sso.issuerRequired": "Escribe la URL del emisor.",
  "sso.clientIdRequired": "Escribe el ID de cliente.",
  "sso.secretRequired": "Escribe el secreto de cliente.",
  "sso.domainsRequired": "Elige al menos un dominio.",
  "sso.save": "Guardar",
  "sso.saveChanges": "Guardar cambios",
  "sso.test": "Comprobar el emisor",
  "sso.remove": "Quitar el inicio de sesión único",
  "sso.saved": "Inicio de sesión único guardado.",
  "sso.removed": "Inicio de sesión único quitado.",
  "sso.scim":
    "Quitar a alguien en tu proveedor de identidad no lo quita aquí: quítalo de la lista de miembros.",
  "sso.confirmRemove.title": "¿Quitar el inicio de sesión único?",
  "sso.confirmRemove.body":
    "Ya nadie podrá iniciar sesión con este proveedor. Los miembros siguen siéndolo y conservan sus cuentas; inician sesión con un código por correo, Google o GitHub. Un proveedor nuevo recibe una URI de redirección nueva.",
  "sso.confirmRemove.action": "Quitar",
  "sso.problem.invalid_issuer":
    "El emisor debe ser una URL https pública sin consulta ni fragmento.",
  "sso.problem.unreachable": "No se pudo conectar con el proveedor de identidad.",
  "sso.problem.timeout": "El proveedor de identidad tardó demasiado en responder.",
  "sso.problem.redirect":
    "El proveedor de identidad respondió con una redirección, y Portifact no la sigue. Usa el emisor al que redirige.",
  "sso.problem.http_error": "El proveedor de identidad respondió con un error.",
  "sso.problem.too_large": "La respuesta del proveedor de identidad es demasiado grande.",
  "sso.problem.not_json": "El documento de descubrimiento no es JSON válido.",
  "sso.problem.issuer_mismatch":
    "El documento de descubrimiento nombra otro emisor. Usa el emisor exactamente como lo indica el documento.",
  "sso.problem.missing_endpoint":
    "Al documento de descubrimiento le falta el endpoint de autorización, de tokens o de claves.",
  "sso.problem.invalid_endpoint":
    "Un endpoint del documento de descubrimiento no es una URL https pública.",
  "sso.problem.no_code_flow":
    "El proveedor de identidad no ofrece el flujo de código de autorización.",
  "sso.problem.no_pkce": "El proveedor de identidad no admite PKCE con S256.",
  "sso.problem.no_signing_algorithm":
    "El proveedor de identidad firma los ID tokens con un algoritmo que Portifact no acepta (familias RS256, PS256, ES256 o EdDSA).",
  "sso.error.invalid_input":
    "Revisa el emisor, el cliente y los dominios. Comprobar el emisor muestra qué falló en el descubrimiento.",
  "sso.error.capacity_unavailable": "El inicio de sesión único no está disponible en este momento.",
  "sso.error.version_conflict":
    "El inicio de sesión único cambió mientras tanto. Recarga e inténtalo de nuevo.",
  "sso.error.not_found": "El inicio de sesión único no está configurado.",
  "audit.kind.memberJoinedSso": "{member} se unió como {role} con inicio de sesión único",
  "audit.kind.ssoCreated":
    "Configuró el inicio de sesión único con {host} para {count, plural, one {# dominio} other {# dominios}}",
  "audit.kind.ssoChanged": "Cambió el inicio de sesión único",
  "audit.kind.ssoRemoved": "Quitó el inicio de sesión único",
  "shell.policiesLink": "Políticas",
  "policies.title": "Políticas",
  "policies.description":
    "Reglas para todos los artefactos de {workspace}. Obligan a todos los que actúan sobre sus artefactos, incluidos los administradores y los tokens de servicio.",
  "policies.personal.title": "Las políticas son de los espacios de trabajo",
  "policies.personal.body":
    "Un espacio personal no tiene políticas. Cambia a un espacio de trabajo para ver las suyas.",
  "policies.loading": "Cargando las políticas",
  "policies.loadFailed": "No se pudieron cargar las políticas",
  "policies.planTitle": "Definir políticas forma parte del plan {plan}",
  "policies.planRequired":
    "El plan del espacio de trabajo no incluye políticas. Las que ya están definidas siguen aplicándose, y los administradores aún pueden relajarlas o quitarlas.",
  "policies.readOnly.title": "Las definen los administradores",
  "policies.readOnly.body":
    "Solo los administradores cambian las políticas. También se aplican a ti.",
  "policies.adminsToo": "Estas políticas también se aplican a los administradores.",
  "policies.public.legend": "Acceso público",
  "policies.public.allowed": "Permitido",
  "policies.public.allowedHint":
    "Administradores y editores pueden hacer público un artefacto, así cualquiera con el enlace puede abrirlo.",
  "policies.public.forbidden": "Prohibido",
  "policies.public.forbiddenHint":
    "Ningún artefacto del espacio de trabajo puede ser público. Los artefactos públicos pasan a compartirse con el espacio de trabajo.",
  "policies.default.legend": "Acceso de los artefactos nuevos",
  "policies.default.hint":
    "Con qué empieza un artefacto nuevo del espacio de trabajo. Los existentes conservan el suyo.",
  "policies.default.restricted":
    "Solo su parte propietaria y los lectores añadidos pueden abrirlo.",
  "policies.default.workspace": "Cualquier miembro del espacio de trabajo puede abrirlo.",
  "policies.default.domain":
    "Los miembros y cualquiera que inicie sesión con una dirección verificada de los dominios de correo del espacio de trabajo pueden abrirlo.",
  "policies.default.domainNone": "Primero verifica un dominio de correo en la página Miembros.",
  "policies.readers.legend": "Dominios de lectores",
  "policies.readers.any": "Cualquier dirección",
  "policies.readers.anyHint": "Se pueden añadir lectores con cualquier dirección de correo.",
  "policies.readers.only": "Solo estos dominios",
  "policies.readers.onlyHint":
    "Solo se pueden añadir lectores de estos dominios de correo. No afecta a miembros ni grupos.",
  "policies.readers.domains": "Dominios permitidos",
  "policies.readers.domainsHint": "Uno por línea, como example.com, como máximo {max}.",
  "policies.readers.domainsError": "Escribe entre 1 y {max} dominios simples, como example.com.",
  "policies.links.legend": "Enlaces para compartir",
  "policies.links.allowed": "Permitidos",
  "policies.links.allowedHint":
    "Administradores y editores pueden crear enlaces para compartir, con o sin contraseña.",
  "policies.links.password_required": "Contraseña obligatoria",
  "policies.links.password_requiredHint":
    "Todo enlace necesita una contraseña. Los que no la tienen dejan de abrirse.",
  "policies.links.disabled": "Desactivados",
  "policies.links.disabledHint": "Sin enlaces para compartir. Los existentes se revocan.",
  "policies.lifetime.label": "Vida máxima de un enlace, en días",
  "policies.lifetime.hint":
    "Déjalo vacío para no poner límite. Los enlaces más antiguos dejan de abrirse.",
  "policies.lifetime.error": "Escribe un número entero de días entre 1 y {max}, o déjalo vacío.",
  "policies.save": "Guardar políticas",
  "policies.saved": "Se guardaron las políticas.",
  "policies.saveFailed": "No se guardaron las políticas",
  "policies.conflict":
    "Alguien cambió las políticas mientras tanto. Se cargaron de nuevo: revísalas y guarda.",
  "policies.impact.title": "¿Aplicar estas políticas a los artefactos existentes?",
  "policies.impact.body": "Guardar cambia lo que ya existe en {workspace}:",
  "policies.impact.public":
    "{count, plural, one {# artefacto público pasa a compartirse con el espacio de trabajo} other {# artefactos públicos pasan a compartirse con el espacio de trabajo}}",
  "policies.impact.readers":
    "{count, plural, one {Se quita # lector fuera de los dominios permitidos} other {Se quitan # lectores fuera de los dominios permitidos}}",
  "policies.impact.revoked":
    "{count, plural, one {Se revoca # enlace para compartir} other {Se revocan # enlaces para compartir}}",
  "policies.impact.password":
    "{count, plural, one {# enlace sin contraseña deja de abrirse} other {# enlaces sin contraseña dejan de abrirse}}",
  "policies.impact.lifetime":
    "{count, plural, one {# enlace que supera la vida máxima deja de abrirse} other {# enlaces que superan la vida máxima dejan de abrirse}}",
  "policies.impact.note":
    "Esto ocurre en segundo plano, en lotes pequeños, y queda en el registro de auditoría.",
  "policies.impact.confirm": "Aplicar y guardar",
  "policies.impact.cancel": "Seguir editando",
  "policies.note.publicForbidden": "La política del espacio de trabajo prohíbe el acceso público.",
  "policies.note.readerDomains":
    "La política del espacio de trabajo solo permite lectores de {domains}.",
  "policies.note.linksDisabled":
    "La política del espacio de trabajo no permite enlaces para compartir.",
  "policies.note.linksPassword":
    "La política del espacio de trabajo exige contraseña en todo enlace para compartir.",
  "policies.note.linksLifetime":
    "La política del espacio de trabajo limita los enlaces a {days, plural, one {# día} other {# días}}.",
  "error.policy_refused": "Una política del espacio de trabajo no lo permite.",
  "error.terms_not_accepted":
    "Acepta los términos vigentes para continuar. Recarga la página para revisarlos.",
  "audit.group.policies": "Políticas",
  "audit.kind.policyChanged": "Cambió las políticas del espacio de trabajo: {changes}",
  "audit.kind.policyEnforced": "Aplicó las políticas del espacio de trabajo: {changes}",
  "audit.policy.public":
    "{value, select, forbidden {acceso público prohibido} other {acceso público permitido}}",
  "audit.policy.default":
    "{mode, select, workspace {artefactos nuevos compartidos con el espacio de trabajo} domain {artefactos nuevos compartidos con los dominios de correo} other {artefactos nuevos restringidos}}",
  "audit.policy.readers": "lectores solo de {domains}",
  "audit.policy.readersAny": "lectores de cualquier dominio",
  "audit.policy.links":
    "{value, select, disabled {enlaces desactivados} password_required {enlaces con contraseña obligatoria} other {enlaces permitidos}}",
  "audit.policy.lifetime": "enlaces de como máximo {days, plural, one {# día} other {# días}}",
  "audit.policy.lifetimeNone": "sin límite de vida para los enlaces",
  "audit.policy.narrowed":
    "{count, plural, one {limitó # artefacto al espacio de trabajo} other {limitó # artefactos al espacio de trabajo}}",
  "audit.policy.readersRemoved": "{count, plural, one {quitó # lector} other {quitó # lectores}}",
  "audit.policy.linksRevoked": "{count, plural, one {revocó # enlace} other {revocó # enlaces}}",
  "audit.policy.sessionsEnded":
    "{count, plural, one {cerró # sesión de enlace} other {cerró # sesiones de enlace}}",
  "policies.impact.stale":
    "Lo que esta política cambia en los artefactos existentes creció desde que lo revisaste. Guarda de nuevo para revisar las cifras nuevas.",
  "policies.savedWithChanges":
    "Los artefactos existentes se están ajustando a las políticas. Sus páginas y el registro de auditoría muestran qué cambió.",
  "policies.default.domainLapsed":
    "No hay ningún dominio de correo verificado, así que los artefactos nuevos empiezan compartidos con el espacio de trabajo hasta que se verifique uno.",
  "audit.access.byPolicy": "por la política del espacio de trabajo",
  "audit.actor.directory": "{label} (directorio)",
  "audit.actor.directoryGone": "Directorio (token SCIM revocado)",
  "audit.kind.memberJoinedDirectory": "{member} se unió como {role} mediante el directorio",
  "audit.kind.memberProvisioned":
    "Aprovisionó a alguien de {domain} como {role}; se une al iniciar sesión",
  "audit.kind.scimTokenCreated": "Creó un token SCIM ({days, plural, one {# día} other {# días}})",
  "audit.kind.scimTokenRevoked": "Revocó un token SCIM",
  "audit.kind.scimEmailsOn": "Activó los correos de invitación para las personas aprovisionadas",
  "audit.kind.scimEmailsOff":
    "Desactivó los correos de invitación para las personas aprovisionadas",
  "pending.directory": "Del directorio",
  "pending.directoryDetail":
    "{role}, aprovisionado por el directorio: se une al iniciar sesión por primera vez, ocupa un puesto hasta el {date}",
  "scim.title": "Sincronización de directorio (SCIM)",
  "scim.description":
    "Deja que tu proveedor de identidad agregue y quite a las personas del espacio de trabajo. Aprovisiona direcciones de tus dominios de correo verificados; quien no tiene cuenta de Portifact se une al iniciar sesión por primera vez con esa dirección.",
  "scim.loadFailed": "No se pudo cargar la sincronización de directorio",
  "scim.baseUrl": "URL base de SCIM",
  "scim.baseUrlCopy": "Copiar URL",
  "scim.baseUrlHint":
    "Pégala en tu proveedor de identidad como URL base de SCIM o URL del inquilino, y un token de abajo como token de portador.",
  "scim.planTitle": "No está en este plan",
  "scim.plan":
    "La sincronización de directorio necesita el plan {plan}. Hasta entonces se rechazan las solicitudes del directorio; igual puedes revocar sus tokens.",
  "scim.rules":
    "Las personas nuevas se unen como miembros. Desactivar a alguien en el directorio lo quita del espacio de trabajo y cierra todas sus sesiones; su cuenta y su espacio personal siguen siendo suyos. A quien quites aquí a mano, la próxima sincronización no lo vuelve a agregar.",
  "scim.lastSync": "Última sincronización",
  "scim.lastSyncNever": "El directorio todavía no se conectó.",
  "scim.pendingLabel": "Esperando iniciar sesión",
  "scim.pending":
    "{count, plural, =0 {Nadie} one {# persona, en las invitaciones pendientes} other {# personas, en las invitaciones pendientes}}",
  "scim.tokens": "Tokens",
  "scim.tokensEmpty": "Todavía no hay tokens.",
  "scim.tokenExpires": "Vence el {date}",
  "scim.tokenExpired": "Venció el {date}",
  "scim.tokenUsed": "último uso el {date}",
  "scim.tokenUnused": "nunca usado",
  "scim.create": "Crear un token SCIM",
  "scim.label": "Etiqueta",
  "scim.labelHint": "Por ejemplo, el nombre del proveedor de identidad.",
  "scim.labelRequired": "Escribe una etiqueta de hasta 80 caracteres.",
  "scim.expiry": "Vence después de",
  "scim.days": "{count, plural, one {# día} other {# días}}",
  "scim.limit":
    "Un espacio de trabajo tiene como máximo {count} tokens SCIM, para que uno reemplace a otro sin cortes. Revoca uno para crear otro.",
  "scim.secret.title": "Copia el token ahora",
  "scim.secret.body":
    "Se muestra una sola vez. Pégalo en tu proveedor de identidad como token de portador.",
  "scim.secret.label": "Token SCIM {label}",
  "scim.secret.copy": "Copiar token",
  "scim.secret.done": "Ya lo guardé",
  "scim.revoke": "Revocar",
  "scim.revokeNamed": "Revocar: {label}",
  "scim.confirmRevoke.title": "¿Revocar {label}?",
  "scim.confirmRevoke.body":
    "Se rechaza la próxima solicitud del directorio con él. Las personas que aprovisionó quedan como están.",
  "scim.confirmRevoke.action": "Revocar token",
  "scim.revoked": "Se revocó el token {label}.",
  "scim.created": "Se creó el token {label}. Cópialo ahora.",
  "scim.emails":
    "Enviar el correo de invitación a las personas que el directorio aprovisiona sin cuenta de Portifact",
  "scim.emailsHint":
    "Desactivado por defecto: los proveedores de identidad suelen avisar ellos mismos de las apps nuevas. En cualquier caso, se unen al iniciar sesión por primera vez con esa dirección.",
  "scim.emailsSaved": "Guardado.",
  "scim.actionFailed": "No se guardó el cambio",
  "audit.kind.scimRoleOn": "Dio el rol {role} a los miembros de un grupo del directorio",
  "audit.kind.scimRoleOff": "Dejó de dar el rol {role} mediante un grupo del directorio",
  "groups.directory": "Lo administra tu directorio",
  "groups.directoryNote":
    "El directorio de tu organización administra este grupo mediante SCIM: cambia su nombre y sus miembros allí.",
  "members.directoryRole": "En un grupo del directorio con un rol",
  "scim.roles.title": "Roles desde grupos del directorio",
  "scim.roles.description":
    "Los miembros del grupo que elijas reciben ese rol cuando es mayor que el que tienen. El directorio solo quita un rol que dio: nunca baja un rol que un administrador asignó a mano, y un rol que cambias a mano es tuyo desde entonces.",
  "scim.roles.access":
    "Un grupo que figura en un artifact permite que sus miembros lo lean, así que ahora tu directorio decide quién lee esos artifacts.",
  "scim.roles.editor": "Grupo cuyos miembros son editores",
  "scim.roles.admin": "Grupo cuyos miembros son administradores",
  "scim.roles.none": "Ningún grupo",
  "scim.roles.option": "{name} ({count, plural, one {# miembro} other {# miembros}})",
  "scim.roles.noGroups": "Tu directorio todavía no envió ningún grupo.",
  "scim.roles.save": "Guardar roles",
  "scim.roles.saved": "Roles guardados.",
  "scim.roles.confirm.title": "¿Hacer administradores a los miembros de {name}?",
  "scim.roles.confirm.body":
    "{count, plural, one {Hay # persona} other {Hay # personas}} en {name} ahora, y {pending, plural, =0 {nadie más estará} one {# más estará} other {# más estarán}} al iniciar sesión. Quien controle tu directorio decidirá quién administra este espacio de trabajo: sus miembros, políticas, tokens y ajustes.",
  "scim.roles.confirm.action": "Hacerlos administradores",
  "groups.stopSync": "Dejar de sincronizar",
  "groups.stopSyncLabel": "Dejar de sincronizar {name}",
  "groups.stopSync.title": "¿Dejar de sincronizar {name} desde tu directorio?",
  "groups.stopSync.body":
    "Tu directorio dejará de administrar este grupo: desde ahora lo editan los administradores aquí. Se quita su asignación de rol, y las personas a las que hizo editores o administradores conservan su rol. Si el directorio envía más adelante un grupo con el mismo nombre, se rechaza.",
  "groups.stopSync.done": "{name} ya no se sincroniza desde tu directorio.",
  "audit.kind.groupSyncStopped": "Dejó de sincronizar el grupo {group} desde el directorio",
  "shell.integrationsLink": "Integraciones",
  "integrations.title": "Integraciones",
  "integrations.description":
    "Convierte un hilo de comentarios en un issue de GitHub, Linear o Jira. Una conexión actúa con una credencial que pega un administrador, así que los issues aparecen creados por esa cuenta.",
  "integrations.adminOnly.title": "Solo los administradores gestionan integraciones",
  "integrations.adminOnly.body":
    "Pide a un administrador de {workspace} que conecte GitHub, Linear o Jira.",
  "integrations.planTitle": "No incluido en este plan",
  "integrations.planRequired":
    "Las integraciones son parte del plan {plan}. Las conexiones ya hechas se conservan, pero no se puede crear ningún issue con ellas.",
  "integrations.list.title": "Conexiones",
  "integrations.list.loading": "Cargando conexiones",
  "integrations.list.error": "No se pudieron cargar las conexiones.",
  "integrations.empty.title": "Aún no hay conexiones",
  "integrations.empty.body":
    "Conecta GitHub, Linear o Jira para que administradores y editores creen issues desde hilos de comentarios.",
  "integrations.service.github": "GitHub",
  "integrations.service.linear": "Linear",
  "integrations.service.jira": "Jira",
  "integrations.service.other": "Otro servicio",
  "integrations.add.title": "Conectar un servicio",
  "integrations.add.hint":
    "La credencial se comprueba con el servicio, se guarda cifrada y no se vuelve a mostrar: Portifact solo muestra sus últimos cuatro caracteres.",
  "integrations.add.service": "Servicio",
  "integrations.add.label": "Etiqueta",
  "integrations.add.labelHint": "Un nombre que tu equipo reconozca, como Repositorio del producto.",
  "integrations.add.credential.github": "Token de acceso personal detallado (fine-grained)",
  "integrations.add.credential.linear": "Clave de API de Linear",
  "integrations.add.credential.jira": "Token de API de Atlassian con ámbitos",
  "integrations.add.targets.github": "Repositorios",
  "integrations.add.targets.linear": "ID de equipos",
  "integrations.add.targets.jira": "Claves de proyecto",
  "integrations.add.targetsHint.github":
    "Un propietario/repositorio por línea, como máximo {limit}.",
  "integrations.add.targetsHint.linear":
    "Un ID de equipo por línea, como máximo {limit}. Linear lo muestra en la configuración del equipo.",
  "integrations.add.targetsHint.jira":
    "Una clave de proyecto por línea, como ENG, como máximo {limit}.",
  "integrations.add.account": "Correo de la cuenta de Atlassian",
  "integrations.add.accountHint":
    "El correo de la cuenta que creó el token. Se guarda cifrado junto al token y no se vuelve a mostrar.",
  "integrations.add.site": "Sitio de Jira",
  "integrations.add.siteHint": "Por ejemplo, acme.atlassian.net.",
  "integrations.add.cloudId": "ID de nube (cloud ID)",
  "integrations.add.cloudIdHint":
    "Abre tu-sitio.atlassian.net/_edge/tenant_info en el navegador y copia el valor de cloudId.",
  "integrations.add.failed":
    "El servicio no aceptó la credencial o alguno de los repositorios, equipos o proyectos. Revísalos con los pasos de arriba y vuelve a intentarlo.",
  "integrations.add.submit": "Conectar",
  "integrations.add.limit":
    "Un espacio puede tener como máximo {limit} conexiones. Quita una para agregar otra.",
  "integrations.howto.github.title": "Crea un token de GitHub con el mínimo de permisos",
  "integrations.howto.github.1":
    "En GitHub, abre Settings, Developer settings, Personal access tokens, Fine-grained tokens y elige Generate new token.",
  "integrations.howto.github.2":
    "Elige como propietario del recurso la cuenta u organización dueña de los repositorios y ponle una fecha de vencimiento.",
  "integrations.howto.github.3":
    "En Repository access, elige Only select repositories y marca los repositorios que indicas aquí.",
  "integrations.howto.github.4":
    "En Repository permissions, pon Issues en Read and write. Deja todos los demás permisos en No access; Metadata queda de solo lectura.",
  "integrations.howto.github.5":
    "Genera el token y pégalo aquí. Los issues aparecen creados por la cuenta del token.",
  "integrations.howto.linear.title": "Crea una clave de API de Linear",
  "integrations.howto.linear.1":
    "En Linear, abre Settings, luego Security and access, y crea una clave de API personal.",
  "integrations.howto.linear.2":
    "Si Linear te deja limitar la clave, permite solo crear issues y solo en los equipos que indicas aquí.",
  "integrations.howto.linear.3":
    "Pega la clave aquí. Los issues aparecen creados por tu cuenta de Linear.",
  "integrations.howto.jira.title": "Crea un token de Jira con los mínimos permisos",
  "integrations.howto.jira.1":
    "Inicia sesión en Atlassian con la cuenta desde la que deben crearse los issues (mejor una cuenta dedicada), abre la configuración de la cuenta, luego Seguridad, y elige Crear token de API con ámbitos.",
  "integrations.howto.jira.2": "Dale un nombre y una caducidad, y elige Jira como aplicación.",
  "integrations.howto.jira.3":
    "Selecciona solo los ámbitos read:jira-user, read:jira-work y write:jira-work.",
  "integrations.howto.jira.4":
    "Crea el token y pégalo aquí con el correo de la cuenta, el sitio y su ID de nube. Un token sin ámbitos no funciona.",
  "integrations.howto.jira.5":
    "Los issues aparecen creados por esa cuenta, en los proyectos que indiques aquí.",
  "integrations.connected": "Se conectó {label}.",
  "integrations.identity": "Actúa como {identity}",
  "integrations.credential": "Credencial terminada en {hint}",
  "integrations.site": "Sitio {site}",
  "integrations.attention.credential_rejected":
    "El servicio rechazó esta credencial. Pega una nueva y pruébala.",
  "integrations.attention.key_unavailable":
    "La credencial guardada ya no se puede abrir. Pégala de nuevo.",
  "integrations.attention.site_mismatch":
    "El ID de nube ya no corresponde a este sitio de Jira: el sitio cambió de dirección. Quita esta conexión y vuelve a conectar el sitio con su nombre actual.",
  "integrations.state.ready": "Lista",
  "integrations.state.attention": "Requiere atención",
  "integrations.test": "Probar",
  "integrations.testLabel": "Probar {label}",
  "integrations.testPassed":
    "{label} funciona. Actúa como {identity} y todos los repositorios, equipos o proyectos son accesibles.",
  "integrations.testRefreshed":
    "Portifact ahora crea issues en {targets} con el tipo de issue actual del proyecto.",
  "integrations.problem.credential_rejected":
    "El servicio rechazó la credencial: es incorrecta, venció o fue revocada.",
  "integrations.problem.missing_permission":
    "El servicio aceptó la credencial, pero no puede leer su propia cuenta.",
  "integrations.problem.target_unreachable":
    "La credencial no llega a {target}. Revisa su acceso allí.",
  "integrations.problem.issues_disabled": "Los issues están desactivados en {target}.",
  "integrations.problem.service_unavailable": "El servicio no respondió. Inténtalo más tarde.",
  "integrations.problem.rate_limited":
    "El servicio está limitando las solicitudes de esta credencial. Inténtalo más tarde.",
  "integrations.problem.site_mismatch":
    "El ID de nube no pertenece a ese sitio de Jira. Vuelve a copiar ambos desde el sitio.",
  "integrations.edit": "Cambiar",
  "integrations.editLabel": "Cambiar {label}",
  "integrations.edit.title": "Cambiar {label}",
  "integrations.edit.credentialHint": "Déjalo vacío para conservar la credencial actual.",
  "integrations.edit.accountHint":
    "Necesario con un token nuevo: el correo de su cuenta de Atlassian.",
  "integrations.edit.save": "Guardar",
  "integrations.saved": "Se guardó {label}.",
  "integrations.remove": "Quitar",
  "integrations.removeLabel": "Quitar {label}",
  "integrations.confirm.title": "¿Quitar {label}?",
  "integrations.confirm.body":
    "Su credencial se borra de Portifact. Los issues ya creados conservan sus enlaces; los que aún se están creando fallan. Revoca también el token o la clave en el servicio.",
  "integrations.removed": "Se quitó {label}.",
  "integrations.actionFailed": "No funcionó",
  "integrations.service.slack": "Slack",
  "integrations.state.pending": "Sin terminar",
  "integrations.attention.pending":
    "Termina la conexión: pega el bot token y el signing secret de la app de Slack.",
  "integrations.attention.app_uninstalled":
    "Slack indica que la app se desinstaló o que sus tokens se revocaron. Instálala de nuevo en Slack y pega su nuevo bot token y su signing secret.",
  "integrations.howto.slack.title": "Cómo se conecta Slack",
  "integrations.howto.slack.1":
    "Empieza aquí con una etiqueta. Portifact te muestra entonces un manifiesto para una app de Slack propia; todavía no se envía nada a Slack.",
  "integrations.howto.slack.2":
    "Abre el enlace para crear la app en Slack desde ese manifiesto y luego instálala en tu espacio de Slack. Necesitas permiso para crear e instalar apps allí.",
  "integrations.howto.slack.3":
    "Copia el Bot User OAuth Token (empieza por xoxb-) de OAuth & Permissions y el Signing Secret de Basic Information, y pégalos aquí.",
  "integrations.howto.slack.4":
    "En la configuración de la app en Slack, abre Event Subscriptions y pulsa Verify junto a la Request URL.",
  "integrations.slack.start": "Empezar",
  "integrations.slack.started":
    "Se empezó {label}. Crea la app de Slack desde su manifiesto para terminar.",
  "integrations.slack.previews":
    "Cuando alguien publica un enlace a uno de los artifacts públicos de este espacio en tu espacio de trabajo de Slack, la app muestra debajo el nombre y el tipo del artifact. No se envía nada más: ni contenido ni nada sobre artifacts que no sean públicos.",
  "integrations.slack.previewsStay":
    "Slack conserva la vista previa en su mensaje: si un artifact deja de ser público, las vistas previas anteriores siguen mostrando su nombre y tipo, y las nuevas publicaciones de su enlace no reciben ninguna.",
  "integrations.slack.notices":
    "Los avisos en un canal llegan por webhooks: añade un incoming webhook a la misma app de Slack y pega su URL en la página de Webhooks.",
  "integrations.slack.noticesLink": "Abrir Webhooks",
  "integrations.slack.pending.title": "Termina de conectar Slack",
  "integrations.slack.pending.body":
    "Crea la app desde este manifiesto e instálala en tu espacio de Slack; después pega abajo su bot token y su signing secret. Una conexión sin terminar en 24 horas se elimina.",
  "integrations.slack.create": "Crear la app en Slack",
  "integrations.slack.manifest": "Manifiesto de la app",
  "integrations.slack.requestUrl": "Request URL",
  "integrations.slack.copyRequestUrl": "Copiar la Request URL",
  "integrations.slack.copyManifest": "Copiar el manifiesto",
  "integrations.slack.copied": "Copiado",
  "integrations.slack.botToken": "Bot User OAuth Token",
  "integrations.slack.botTokenHint":
    "En OAuth & Permissions, en la configuración de la app en Slack. Empieza por xoxb-.",
  "integrations.slack.signingSecret": "Signing Secret",
  "integrations.slack.signingSecretHint":
    "En Basic Information, en la configuración de la app en Slack, bajo App Credentials.",
  "integrations.slack.finish": "Terminar la conexión",
  "integrations.slack.verify":
    "Ahora abre Event Subscriptions en la configuración de la app en Slack y pulsa Verify junto a la Request URL. Si Slack no puede verificarla, el signing secret es incorrecto: pégalo de nuevo aquí.",
  "integrations.slack.rename":
    "La app se llama Portifact. Para distinguir dos espacios conectados a un mismo espacio de Slack, cambia el nombre de la app en su configuración en Slack (Basic Information, Display Information).",
  "integrations.slack.team": "Espacio de Slack {team}",
  "integrations.slack.outdatedTitle": "Manifiesto antiguo",
  "integrations.slack.outdated":
    "Esta app se creó con un manifiesto anterior. Actualiza el manifiesto de la app en Slack con el de abajo.",
  "integrations.slack.setup": "Manifiesto y Request URL",
  "integrations.slack.eu":
    "Los datos de este espacio se guardan en la UE. Una app de Slack que conectes recibe lo que Portifact le envía, como los nombres de artifacts públicos cuyos enlaces se publican, y Slack puede guardarlo fuera de la UE.",
  "integrations.edit.slackHint":
    "Déjalos vacíos para mantener el token y el secreto actuales. Un bot token nuevo va con su signing secret.",
  "integrations.confirm.slackBody":
    "El bot token y el signing secret se eliminan de Portifact, y Portifact revoca el bot token en Slack. Elimina también la app en Slack.",
  "issues.create": "Crear issue",
  "issues.dialog.title":
    "{number, select, none {Crear un issue desde este hilo} other {Crear un issue desde el hilo {number}}}",
  "issues.dialog.close": "Cerrar",
  "issues.dialog.connection": "Conexión",
  "issues.dialog.target": "Repositorio, equipo o proyecto",
  "issues.dialog.issueTitle": "Título del issue",
  "issues.dialog.parts": "Qué enviar",
  "issues.dialog.part.link": "Un enlace a este hilo",
  "issues.dialog.part.artifactName": "El nombre del artifact",
  "issues.dialog.part.quote": "El texto citado",
  "issues.dialog.part.quoteHint": "Una selección del artifact. Sale de Portifact.",
  "issues.dialog.part.message": "El primer mensaje del hilo",
  "issues.dialog.part.messageHint":
    "Palabras de alguien. Salen de Portifact y quedan en el issue aunque luego se borre el comentario.",
  "issues.dialog.preview": "Exactamente lo que se envía",
  "issues.dialog.previewHint":
    "El texto de los comentarios va como texto plano: las menciones, enlaces e imágenes que tenga no hacen nada. Se vuelve a leer al crear el issue, así que se envía la última edición.",
  "issues.dialog.never":
    "Nunca se envían: los correos de los lectores, el contenido del artifact, otros mensajes del hilo ni las notas de revisión.",
  "issues.dialog.visible":
    "Todos los que ven este hilo, incluidos lectores de fuera de tu equipo, ven el enlace del issue creado y el nombre de su repositorio, equipo o proyecto, aunque sea privado.",
  "issues.failure.target_removed":
    "un administrador quitó ese repositorio, equipo o proyecto de la conexión.",
  "issues.failure.artifact_moved": "el artifact se movió a otro espacio.",
  "issues.failure.requester_left": "ya no puedes crear issues para este espacio.",
  "issues.failure.thread_gone": "se eliminó el hilo.",
  "issues.failure.site_changed": "el sitio de Jira cambió de dirección.",
  "issues.failure.other": "no se pudo crear.",
  "issues.dialog.eu":
    "Este espacio guarda sus datos en la UE. Lo que envíes va a {service}, fuera de la UE.",
  "issues.dialog.submit": "Crear issue",
  "issues.dialog.noConnections":
    "No se puede usar ninguna conexión. Pide a un administrador que conecte GitHub, Linear o Jira, o que arregle una conexión que necesita atención.",
  "issues.requested": "Issue solicitado. Su enlace aparece en el hilo en unos minutos.",
  "issues.list": "Issues",
  "issues.link": "Issue {key} en {target}",
  "issues.pending": "Se está creando el issue en {target}",
  "issues.failed": "No se creó el issue en {target}: {reason}",
  "issues.failure.credential_rejected": "la credencial de la conexión ya no funciona.",
  "issues.failure.target_unreachable": "la credencial no puede crear issues ahí.",
  "issues.failure.rejected": "el servicio lo rechazó.",
  "issues.failure.connection_removed": "se quitó la conexión.",
  "issues.failure.unavailable": "las integraciones no están disponibles.",
  "issues.failure.plan_lapsed": "el plan ya no incluye integraciones.",
  "issues.failure.service_unavailable": "el servicio no respondió.",
  "issues.failure.invalid_response":
    "el servicio respondió de una forma que Portifact no pudo usar.",
  "audit.kind.integrationConnected":
    "Conectó {service, select, github {GitHub} linear {Linear} jira {Jira} slack {Slack} other {{service}}} con {targets, plural, one {# repositorio o equipo} other {# repositorios o equipos}}",
  "audit.kind.integrationConnectedOnly":
    "Conectó {service, select, github {GitHub} linear {Linear} jira {Jira} slack {Slack} other {{service}}}",
  "audit.kind.integrationChanged":
    "{credential, select, true {Reemplazó la credencial de una conexión} other {Cambió la etiqueta o los destinos de una conexión}}",
  "audit.kind.integrationRemoved":
    "Quitó una conexión de {service, select, github {GitHub} linear {Linear} jira {Jira} slack {Slack} other {{service}}}",
  "audit.kind.integrationFailing":
    "{reason, select, app_uninstalled {Se desinstaló la app de Slack de una conexión} site_mismatch {El sitio de Jira de una conexión cambió de dirección} key_unavailable {La credencial de una conexión ya no se puede abrir} other {{service, select, github {GitHub} linear {Linear} jira {Jira} slack {Slack} other {{service}}} rechazó la credencial de una conexión}}",
  "audit.kind.issueCreated":
    "Creó un issue de {service, select, github {GitHub} linear {Linear} jira {Jira} slack {Slack} other {{service}}} en {target} desde un hilo {message, select, true {con su primer mensaje} other {sin texto de comentarios}}",
  "policies.networks.legend": "Redes para personas",
  "policies.networks.hint":
    "Los miembros, incluidos los administradores, actúan en el espacio de trabajo y leen sus artifacts solo para el espacio de trabajo únicamente desde estas redes. Los artifacts públicos, los enlaces para compartir y las personas de fuera con quienes compartiste no se ven afectados.",
  "policies.networks.any": "Cualquier red",
  "policies.networks.anyHint": "Las personas acceden al espacio de trabajo desde cualquier lugar.",
  "policies.networks.only": "Solo estas redes",
  "policies.networks.onlyHint":
    "Las solicitudes desde otras direcciones se rechazan con un mensaje que explica el motivo.",
  "policies.networks.ranges": "Direcciones y rangos IP permitidos",
  "policies.networks.rangesHint":
    "Una por línea, como 192.0.2.0/24 o 2001:db8::/32, como máximo {max}. Una sola dirección corresponde a un dispositivo.",
  "policies.networks.rangesError":
    "Escribe entre 1 y {max} direcciones o rangos IP, como 192.0.2.0/24. No se permite un rango de todas las direcciones (/0).",
  "policies.networks.yourIp":
    "Tu dirección actual es {ip}. La lista debe incluirla; de lo contrario, al guardarla te quedarías sin acceso.",
  "policies.networks.notStored":
    "Portifact comprueba la dirección que Cloudflare informa en cada solicitud y nunca la guarda.",
  "policies.networks.hidden":
    "Las personas solo acceden a este espacio de trabajo desde redes aprobadas. Sus administradores ven la lista.",
  "policies.networks.limits":
    "Esto no detiene a quien llegue a una red aprobada, por ejemplo con una VPN compartida, y limita las cuentas de las personas, no los artifacts ya compartidos fuera del espacio de trabajo.",
  "policies.tokenNetworks.legend": "Redes para tokens de servicio",
  "policies.tokenNetworks.hint":
    "Los tokens de servicio no están limitados por la lista para personas. Dales su propia lista, como las direcciones de tus runners de CI.",
  "policies.tokenNetworks.anyHint": "Los tokens de servicio funcionan desde cualquier lugar.",
  "policies.tokenNetworks.onlyHint":
    "Se rechazan los tokens de servicio usados desde otras direcciones.",
  "policies.tokenNetworks.hidden":
    "Los tokens de servicio solo funcionan desde redes aprobadas. Los administradores del espacio de trabajo ven la lista.",
  "policies.impact.networksTitle": "¿Limitar las redes que acceden a este espacio de trabajo?",
  "policies.impact.members":
    "{count, plural, one {# miembro accederá} other {# miembros accederán}} al espacio de trabajo solo desde las redes permitidas",
  "policies.impact.tokens":
    "{count, plural, one {# token de servicio funcionará} other {# tokens de servicio funcionarán}} solo desde las redes permitidas",
  "policies.impact.networksNote":
    "Portifact no guarda la dirección de nadie, así que no puede saber quién está fuera de estas redes ahora. Tu propia dirección está incluida.",
  "policies.impact.networksConfirm": "Limitar redes",
  "space.blocked.title": "No disponible desde esta red",
  "space.blocked.body":
    "{workspace} solo permite el acceso desde sus redes aprobadas, y esta red no es una de ellas. Conéctate desde una red aprobada o pregunta a un administrador del espacio de trabajo. Tus otros espacios siguen funcionando.",
  "audit.policy.networks": "personas solo desde {count, plural, one {# red} other {# redes}}",
  "audit.policy.networksAny": "personas desde cualquier red",
  "audit.policy.tokenNetworks":
    "tokens de servicio solo desde {count, plural, one {# red} other {# redes}}",
  "audit.policy.tokenNetworksAny": "tokens de servicio desde cualquier red",
  "policies.networks.bothFamilies":
    "Las redes que usan IPv4 e IPv6 necesitan los dos rangos: un navegador puede llegar a Portifact por cualquiera de los dos, y se rechazan las solicitudes que llegan por una familia que la lista no incluye.",
  "policies.impact.singleFamily":
    "{list, select, people {La lista para personas} other {La lista para tokens de servicio}} solo incluye rangos {family, select, ipv4 {IPv4} other {IPv6}}: se rechazarán las solicitudes que lleguen por {family, select, ipv4 {IPv6} other {IPv4}}, también desde estas redes",
  "policies.impact.unboundTokens":
    "{count, plural, one {# token de servicio sigue} other {# tokens de servicio siguen}} funcionando desde cualquier red. Define una lista para tokens de servicio para limitarlos también",
  "policies.impact.familiesConfirm": "Entendido, guardar",
  "audit.group.exports": "Exportaciones y streams",
  "audit.kind.streamCreated":
    "Empezó a enviar el registro a {host}{start, select, oldest { desde el evento más antiguo conservado} other {}}",
  "audit.kind.streamChanged":
    "{state, select, active {Reanudó el stream a {host}} paused {Pausó el stream a {host}} other {{secret, select, true {Dio un nuevo secreto de firma al stream a {host}} other {Cambió el stream a {host}}}}}",
  "audit.kind.streamRemoved": "Eliminó el stream a {host}",
  "audit.kind.streamPaused":
    "{reason, select, failures {Se pausó el stream a {host}: el endpoint siguió fallando} plan {Se pausó el stream a {host}: el plan ya no lo incluye} invalid_url {Se pausó el stream a {host}: su URL ya no pasa las comprobaciones} other {Se pausó el stream a {host}: su URL y su secreto ya no se pueden abrir}}",
  "audit.stream.title": "Envío a tu SIEM",
  "audit.stream.description":
    "Portifact envía cada evento de este registro a un endpoint HTTPS que tú gestionas, como JSON Lines firmado, en orden y al menos una vez: guarda cada ID de evento una sola vez. Un evento se envía cuando tiene {minutes} minutos.",
  "region.leaves.title": "Adonde lo envías puede estar fuera de la UE",
  "region.leaves.webhooks":
    "Los datos de este espacio se guardan en la UE. Las entregas de webhooks van a las direcciones que indicas, que pueden estar en cualquier lugar: lo que llevan sale de la UE.",
  "region.leaves.integrations":
    "Los datos de este espacio se guardan en la UE. Las incidencias que creas van a GitHub, Linear o Jira, que pueden guardarlas en cualquier lugar: lo que envías sale de la UE.",
  "audit.stream.euTitle": "Tu endpoint puede estar fuera de la UE",
  "audit.stream.eu":
    "Los datos de este espacio se guardan en la UE. El endpoint que elijas puede estar en cualquier lugar: los eventos que recibe salen de la UE.",
  "audit.stream.planTitle": "No está en tu plan",
  "audit.stream.planRequired":
    "Enviar el registro de auditoría es parte del plan {plan}. Los streams existentes quedan en pausa y conservan su posición.",
  "audit.stream.list": "Tus streams de auditoría",
  "audit.stream.empty": "Aún no hay streams",
  "audit.stream.emptyBody": "Añade un endpoint para recibir cada evento nuevo de este registro.",
  "audit.stream.add.title": "Añadir un stream",
  "audit.stream.add.label": "Nombre",
  "audit.stream.add.url": "URL del endpoint",
  "audit.stream.add.urlHint": "Solo HTTPS. Una vez guardada, solo se muestra su host.",
  "audit.stream.add.start": "Empezar desde",
  "audit.stream.add.submit": "Añadir stream",
  "audit.stream.add.limit":
    "Un espacio puede tener como máximo {limit} streams. Elimina uno para añadir otro.",
  "audit.stream.start.now": "Ahora",
  "audit.stream.start.nowHint": "Solo los eventos a partir de ahora.",
  "audit.stream.start.oldest": "El evento más antiguo conservado",
  "audit.stream.start.oldestHint":
    "Todo lo que el registro aún conserva (hasta {days} días) y después los eventos nuevos.",
  "audit.stream.added": "Stream a {host} añadido",
  "audit.stream.secret.title": "Copia ahora el secreto de firma",
  "audit.stream.secret.body":
    "Solo se muestra esta vez. Tu endpoint lo usa para comprobar que cada petición viene de Portifact.",
  "audit.stream.secret.label": "Secreto de firma de {label} ({host})",
  "audit.stream.secret.copy": "Copiar secreto",
  "audit.stream.secret.done": "Ya lo guardé",
  "audit.stream.rotate.body":
    "El secreto anterior sigue firmando junto al nuevo durante 24 horas, para que tu endpoint cambie sin perder ninguna petición.",
  "audit.stream.verify.title": "Comprueba cada petición",
  "audit.stream.verify.body":
    "Cada petición lleva webhook-id, webhook-timestamp y webhook-signature, el mismo esquema que los webhooks de Portifact. Vuelve a calcular la firma sobre el cuerpo sin modificar, rechaza marcas de tiempo con más de 5 minutos de diferencia y omite los eventos cuyo ID ya guardaste. Las líneas con un campo record no son eventos: un hueco o una prueba. Los verificadores que leen el cuerpo como un único valor JSON, como verify() de la biblioteca standardwebhooks, fallan con una petición de más de una línea aunque la firma sea correcta: comprueba la firma sobre el cuerpo sin modificar como hace el ejemplo y luego lee el cuerpo línea a línea.",
  "audit.stream.verify.sample": "Comprobación de la firma en Node.js",
  "audit.stream.state.active": "Activo",
  "audit.stream.state.paused": "En pausa",
  "audit.stream.state.attention": "Requiere atención",
  "audit.stream.reason.manual": "Pausado por un administrador.",
  "audit.stream.reason.plan":
    "En pausa: el plan ya no incluye el envío del registro. Reanúdalo cuando lo incluya; continúa donde se detuvo.",
  "audit.stream.reason.failures":
    "En pausa después de que el endpoint fallara durante 3 días. Corrígelo, envía una prueba y reanúdalo.",
  "audit.stream.reason.invalid_url":
    "En pausa: su URL ya no pasa las comprobaciones de Portifact. Cambia la URL.",
  "audit.stream.reason.key_unavailable":
    "En pausa: su URL y su secreto ya no se pueden abrir. Elimínalo y vuelve a añadirlo.",
  "audit.stream.through": "Entregado hasta {when}",
  "audit.stream.notYet": "Nada entregado todavía",
  "audit.stream.failures":
    "{count, plural, one {# petición falló} other {# peticiones fallaron seguidas}}",
  "audit.stream.lastAttempt": "Última petición {when}: {outcome}",
  "audit.stream.noAttempts": "Aún no hay peticiones",
  "audit.stream.testPending": "Hay una prueba esperando a enviarse.",
  "audit.stream.gapTitle": "Puede que algunos eventos nunca lleguen a este endpoint",
  "audit.stream.gap":
    "Los eventos registrados entre {from} y {to} fueron o serán eliminados por la retención del registro antes de que este endpoint los recibiera; lo que aún se conservaba se envió. El endpoint recibió un registro de hueco que lo indica.",
  "audit.stream.test": "Enviar prueba",
  "audit.stream.testLabel": "Enviar prueba a {label}",
  "audit.stream.testQueued": "Prueba en cola para {label}",
  "audit.stream.pause": "Pausar",
  "audit.stream.pauseLabel": "Pausar el stream {label}",
  "audit.stream.paused": "Stream {label} en pausa",
  "audit.stream.resume": "Reanudar",
  "audit.stream.resumeLabel": "Reanudar el stream {label}",
  "audit.stream.resumed": "Stream {label} reanudado",
  "audit.stream.rotate": "Nuevo secreto",
  "audit.stream.rotateLabel": "Nuevo secreto para {label}",
  "audit.stream.rotated": "Nuevo secreto creado para {label}",
  "audit.stream.remove": "Eliminar",
  "audit.stream.removeLabel": "Eliminar el stream {label}",
  "audit.stream.removed": "Stream {label} eliminado",
  "audit.stream.confirm.title": "¿Eliminar el stream {label}?",
  "audit.stream.confirm.body":
    "Portifact deja de enviar de inmediato. Tu endpoint conserva lo que recibió; un stream nuevo empezaría de nuevo desde ahora.",
  "audit.stream.failed": "No funcionó",
  "audit.stream.deliveries": "Peticiones",
  "audit.stream.deliveriesOf": "Peticiones del stream {label}",
  "audit.stream.deliveries.loading": "Cargando peticiones",
  "audit.stream.deliveries.error": "No se pudieron cargar las peticiones.",
  "audit.stream.deliveries.empty": "Ninguna petición en los últimos {days} días.",
  "audit.stream.deliveries.time": "Hora",
  "audit.stream.deliveries.events": "Eventos",
  "audit.stream.deliveries.outcome": "Resultado",
  "audit.stream.outcome.delivered": "entregada",
  "audit.stream.outcome.failed": "fallida",
  "audit.stream.outcome.skipped": "omitida",
  "audit.stream.outcome.test": "prueba",
  "audit.stream.error.unreachable": "no se pudo conectar",
  "audit.stream.error.certificate": "certificado no aceptado",
  "audit.stream.error.timeout": "tiempo agotado",
  "audit.stream.error.redirect": "redirigida, no seguida",
  "audit.stream.error.refused": "rechazada",
  "audit.stream.error.invalid_url": "URL ya no aceptada",
  "audit.stream.error.key_unavailable": "no se puede abrir",
  "audit.stream.error.daily_cap": "límite diario alcanzado",
  "audit.stream.revokeNow": "Reemplazar ya",
  "audit.stream.revokeNowLabel": "Reemplazar ya el secreto de {label}",
  "audit.stream.revokeConfirm.title": "¿Reemplazar ya el secreto de {label}?",
  "audit.stream.revokeConfirm.body":
    "El secreto anterior deja de firmar de inmediato. Hasta que tu endpoint tenga el nuevo, rechazará las peticiones de Portifact; no se pierde nada, se envían de nuevo cuando las acepte. Úsalo si el secreto anterior se filtró.",
  "audit.stream.revokedNow": "Nuevo secreto para {label}; el anterior ya no firma",
  "audit.stream.revokeNow.body": "El secreto anterior ya no firma. Dale este a tu endpoint ahora.",
  "policies.session.legend": "Duración de la sesión",
  "policies.session.hint":
    "Cuánto tiempo después de iniciar sesión puede una persona actuar en el espacio de trabajo. Pasado ese tiempo, el panel, la CLI y las apps conectadas le piden iniciar sesión de nuevo; no se cierra ninguna sesión ni se borra nada.",
  "policies.session.any": "Sin límite",
  "policies.session.anyHint": "Un inicio de sesión actúa en el espacio de trabajo mientras dure.",
  "policies.session.only": "Pedir un nuevo inicio de sesión",
  "policies.session.onlyHint":
    "Las personas inician sesión de nuevo cuando su inicio de sesión supera el límite.",
  "policies.session.hours": "Horas después de iniciar sesión",
  "policies.session.hoursHint": "Un número entero entre {min} y {max}.",
  "policies.session.hoursError": "Escribe un número entero de horas entre {min} y {max}.",
  "policies.session.yours":
    "Iniciaste sesión hace {count, plural, one {# hora} other {# horas}}. Un límite más corto te dejaría fuera, así que inicia sesión de nuevo antes si lo necesitas.",
  "policies.session.tokens": "Los tokens de servicio no inician sesión y no quedan limitados.",
  "policies.session.limits":
    "La CLI cuenta desde `portifact login` y una app desde que se conectó, por mucho que renueven sus tokens.",
  "policies.clients.legend": "Apps que pueden actuar",
  "policies.clients.hint":
    "Qué tipos de app pueden actuar en el espacio de trabajo con el inicio de sesión de una persona. El panel siempre está permitido.",
  "policies.clients.any": "Cualquier app",
  "policies.clients.anyHint":
    "El panel, la CLI de Portifact y las apps que las personas conectan, como los clientes MCP.",
  "policies.clients.only": "Solo las apps elegidas aquí",
  "policies.clients.onlyHint": "Las demás apps se rechazan con un mensaje que explica por qué.",
  "policies.clients.which": "Apps permitidas",
  "policies.clients.dashboard": "El panel (siempre permitido)",
  "policies.clients.cli": "La CLI de Portifact",
  "policies.clients.cliHint":
    "La línea de comandos de Portifact, reconocida por su registro de cliente fijo.",
  "policies.clients.apps": "Otras apps conectadas",
  "policies.clients.appsHint":
    "Los clientes MCP y cualquier otra app que una persona conecte por OAuth.",
  "policies.clients.tokens": "Los tokens de servicio no quedan limitados.",
  "policies.clients.limits":
    "Las apps que se registran solas eligen su propio nombre, así que Portifact las permite o rechaza como un solo grupo, nunca por nombre. Esto no impide que alguien copie lo que puede leer en otra app.",
  "policies.impact.signInsTitle":
    "¿Cambiar cómo inician sesión las personas en este espacio de trabajo?",
  "policies.impact.signInMembers":
    "{count, plural, one {# miembro quedará limitado} other {# miembros quedarán limitados}}",
  "policies.impact.staleMembers":
    "{count, plural, one {# miembro tendría} other {# miembros tendrían}} que iniciar sesión de nuevo, en el panel, la CLI o una app conectada, en su próxima acción",
  "policies.impact.clientMembers":
    "{count, plural, one {# miembro usa} other {# miembros usan}} una app que esto rechazaría",
  "policies.impact.signInsNote":
    "No se cierra la sesión de nadie: a las personas se les pide iniciar sesión de nuevo, o usar otra app, cuando vuelvan a actuar en el espacio de trabajo.",
  "policies.impact.signInsConfirm": "Guardar",
  "space.blockedSession.title": "Inicia sesión de nuevo para continuar",
  "space.blockedSession.body":
    "{workspace} pide un nuevo inicio de sesión pasado un tiempo, y el tuyo es más antiguo de lo que permite. Inicia sesión de nuevo para volver aquí. Tus otros espacios siguen funcionando.",
  "space.blockedSession.action": "Iniciar sesión de nuevo",
  "audit.policy.session":
    "iniciar sesión de nuevo cada {count, plural, one {# hora} other {# horas}}",
  "audit.policy.sessionAny": "sin límite de duración de sesión",
  "audit.policy.clients":
    "{kinds, select, none {solo el panel puede actuar} cli {solo el panel y la CLI pueden actuar} oauth_apps {solo el panel y las apps conectadas pueden actuar} both {el panel, la CLI y las apps conectadas pueden actuar} other {cualquier app puede actuar}}",
  "space.blockedSso.title": "Inicia sesión con el inicio de sesión único para continuar",
  "space.blockedSso.body":
    "{workspace} exige iniciar sesión con su inicio de sesión único, y este navegador inició sesión de otra forma. Inicia sesión con el inicio de sesión único para volver aquí: tu cuenta es la misma y tus otros espacios siguen funcionando. Si tu dirección no es una que atiende el proveedor de identidad del espacio, pregunta a un administrador. Aún puedes salir del espacio desde tu página de espacios de trabajo.",
  "space.blockedSso.action": "Iniciar sesión con inicio de sesión único",
  "policies.sso.legend": "Inicio de sesión único",
  "policies.sso.hint":
    "Si las personas deben iniciar sesión con el proveedor de identidad propio de este espacio para actuar en él, desde el panel, la CLI y las aplicaciones conectadas.",
  "policies.sso.any": "Cualquier inicio de sesión",
  "policies.sso.anyHint":
    "Funcionan los códigos por correo, Google, GitHub y el inicio de sesión único.",
  "policies.sso.only": "Solo con inicio de sesión único",
  "policies.sso.onlyHint":
    "Incluidos los administradores. La CLI y las aplicaciones funcionan si la persona las aprobó desde una sesión de inicio de sesión único. Los tokens de servicio no quedan sujetos.",
  "policies.sso.notUsable":
    "Configura primero el inicio de sesión único con un dominio de correo verificado, en un plan que lo incluya. Hasta entonces no se puede exigir.",
  "policies.sso.signInFirst":
    "Inicia sesión primero con el inicio de sesión único desde este navegador, para saber que funciona antes de exigirlo. Volverás aquí.",
  "policies.sso.tradeoff":
    "Los administradores también quedan sujetos, así que ninguna cuenta puede saltarse el proveedor de identidad. Si el proveedor falla o está mal configurado, nadie puede actuar en el espacio hasta que vuelva a funcionar o el soporte de Portifact retire el requisito a petición de un administrador; los demás espacios de todos siguen funcionando.",
  "policies.sso.required":
    "Las personas inician sesión con el inicio de sesión único de este espacio para actuar en él.",
  "policies.sso.suspended":
    "Se exige el inicio de sesión único, pero el proveedor no puede iniciar la sesión de nadie ahora (no atiende ningún dominio verificado o el plan ya no lo incluye), así que el requisito no se aplica hasta que pueda.",
  "policies.impact.ssoTitle": "¿Exigir inicio de sesión único?",
  "policies.impact.ssoConfirm": "Exigir inicio de sesión único",
  "policies.impact.ssoMembers":
    "{count, plural, one {# miembro actuará} other {# miembros actuarán}} en el espacio solo con el inicio de sesión único.",
  "policies.impact.ssoOutside":
    "{count, plural, one {La dirección de # miembro no está} other {Las direcciones de # miembros no están}} en un dominio que atiende el proveedor: no pueden iniciar sesión con él y se les rechazará hasta que un administrador retire el requisito o cambie su dirección.",
  "policies.impact.ssoWithout":
    "{count, plural, one {# miembro aún no tiene} other {# miembros aún no tienen}} una sesión con inicio de sesión único y se les pedirá iniciarla en su próxima acción.",
  "policies.impact.ssoNote":
    "No se cierra la sesión de nadie. Los inicios de sesión de la CLI y las aplicaciones conectadas aprobados desde otro tipo de inicio de sesión se rechazan en este espacio hasta que la persona los apruebe de nuevo desde una sesión de inicio de sesión único.",
  "account.sessions.column.method": "Sesión iniciada con",
  "account.apps.method": "Aprobada desde un inicio de sesión con",
  "account.method.code": "Código por correo",
  "account.method.google": "Google",
  "account.method.github": "GitHub",
  "account.method.sso": "Inicio de sesión único",
  "account.method.unknown": "No registrado",
  "audit.policy.sso":
    "{value, select, true {inicio de sesión único obligatorio} other {inicio de sesión único no obligatorio}}",
  "audit.policy.ssoRemoved": "(se eliminó el proveedor de inicio de sesión único)",
  "audit.kind.policySsoSuspended":
    "El inicio de sesión único obligatorio ya no se aplica: el proveedor no puede iniciar la sesión de nadie ({cause, select, domain {cambió un dominio verificado} plan {cambió el plan} provider {cambió el proveedor} other {detectado en la revisión diaria}})",
  "audit.kind.policySsoResumed":
    "El inicio de sesión único obligatorio vuelve a aplicarse: el proveedor puede iniciar sesiones ({cause, select, domain {cambió un dominio verificado} plan {cambió el plan} provider {cambió el proveedor} other {detectado en la revisión diaria}})",
  "policies.sso.switchedOff":
    "Se exige el inicio de sesión único, pero está desactivado en este Portifact: nadie puede iniciar sesión con el proveedor ni actuar en este espacio hasta que el soporte de Portifact retire el requisito o vuelva a activarlo. Contacta con el soporte de Portifact.",
  "policies.maxLife.legend": "Vida máxima de los artifacts",
  "policies.maxLife.hint":
    "Archiva cada artifact del workspace un número de días después de su última publicación (una reversión cuenta) o restauración. Solo adelanta el vencimiento: renovar no puede llevar un artifact más allá, y un artifact archivado se puede restaurar hasta que termine su archivo. No elimina nada. Mover un artifact al workspace empieza una vida nueva, como una publicación.",
  "policies.maxLife.any": "Sin máximo",
  "policies.maxLife.anyHint":
    "Los artifacts siguen en línea mientras alguien los renueve o publique.",
  "policies.maxLife.only": "Archivar tras una vida máxima",
  "policies.maxLife.onlyHint":
    "Mientras esté fijada no se puede fijar ningún artifact, y los fijados dejan de estarlo con su fecha límite.",
  "policies.maxLife.days": "Días después de la última publicación o restauración",
  "policies.maxLife.daysHint": "De {min} a {max} días.",
  "policies.maxLife.daysError": "Escribe un número entero de días entre {min} y {max}.",
  "policies.maxLife.notice":
    "Un máximo nuevo o más corto entra en vigor {days} días después de guardarlo, y cada administrador recibe un correo. Hasta entonces no archiva nada, pero cada artifact ya muestra su nuevo vencimiento y sus propietarios reciben el aviso de vencimiento habitual. Un máximo más largo, o ninguno, se aplica al momento.",
  "policies.maxLife.pending": "Una vida máxima entra en vigor el {date}",
  "policies.maxLife.pendingBody":
    "Desde entonces, los artifacts se archivan {days} días después de su última publicación o restauración. Antes de esa fecha no archiva nada.",
  "policies.maxLife.active":
    "Los artifacts se archivan {days} días después de su última publicación o restauración, y no se pueden fijar.",
  "policies.impact.atStart":
    "{count, plural, one {# artifact activo se archiva el día en que entra en vigor la vida máxima, salvo que alguien lo vuelva a publicar} other {# artifacts activos se archivan el día en que entra en vigor la vida máxima, salvo que alguien los vuelva a publicar}}",
  "policies.impact.soon":
    "{count, plural, one {# más se archiva en los 30 días siguientes} other {# más se archivan en los 30 días siguientes}}",
  "policies.impact.pins":
    "{count, plural, one {# artifact fijado deja de estarlo} other {# artifacts fijados dejan de estarlo}}",
  "detail.maxLife":
    "Este workspace archiva los artifacts {days} días después de su última publicación o restauración: el vencimiento ya lo incluye, y fijar no está disponible.",
  "audit.policy.maxLife": "artifacts archivados {days} días después de su última publicación",
  "audit.policy.maxLifeNone": "sin vida máxima de los artifacts",
  "audit.policy.deadlinesSet":
    "{count, plural, one {adelantó el vencimiento de # artifact} other {adelantó el vencimiento de # artifacts}}",
  "audit.policy.deadlinesExtended":
    "{count, plural, one {devolvió su tiempo a # artifact} other {devolvió su tiempo a # artifacts}}",
  "transfer.confirm.maxLife":
    "{space} archiva los artifacts {days} días después de su última publicación, restauración o traslado: si lo mueves ahora, este se archiva como tarde el {date} salvo que alguien lo vuelva a publicar, y allí no se puede fijar.",
  "policies.comments.unavailable":
    "La regla de retención de comentarios no se pudo cambiar ahora, así que no se guardó nada. Vuelve a intentarlo en unos minutos.",
  "policies.comments.legend": "Retención de comentarios",
  "policies.comments.hint":
    "Elimina cada hilo de comentarios del espacio de trabajo, con todos sus mensajes, cuando lleva un número de días sin actividad. Un hilo abierto en la versión actual de un artefacto se conserva, para que nunca se pierda lo que los revisores esperan; cuando una nueva versión reemplaza esa versión, el hilo vuelve a tener el periodo completo desde ese momento. Nadie puede recuperar los hilos eliminados, ni siquiera Portifact.",
  "policies.comments.any": "Conservar los comentarios",
  "policies.comments.anyHint":
    "Los hilos quedan hasta que alguien los elimina, o se elimina su artifact.",
  "policies.comments.only": "Eliminar los hilos antiguos",
  "policies.comments.onlyHint":
    "Un hilo resuelto se elimina cuando su última actividad es anterior al periodo. Un hilo abierto en una versión anterior se elimina cuando ha pasado el periodo tanto desde su última actividad como desde que su versión fue reemplazada. Una respuesta reinicia el periodo.",
  "policies.comments.days": "Días después de la última actividad de un hilo",
  "policies.comments.daysHint": "De {min} a {max} días.",
  "policies.comments.daysError": "Escribe un número entero de días entre {min} y {max}.",
  "policies.comments.notice":
    "Una retención nueva o más corta entra en vigor {days} días después de guardarla, y cada administrador recibe un correo, y otro poco antes de la primera eliminación si llega mucho después. Una retención más larga, o ninguna, se aplica al momento. Si el plan del workspace vence, no se elimina nada y la retención se quita hasta que un administrador la vuelva a fijar.",
  "policies.comments.pending": "La retención de comentarios entra en vigor el {date}",
  "policies.comments.active":
    "Los hilos de comentarios se eliminan definitivamente {days} días después de su última actividad o, si es un hilo abierto, {days} días después de que su versión fuera reemplazada, si eso es posterior. Los hilos abiertos en la versión actual de un artefacto se conservan.",
  "policies.comments.notInForce": "La retención de comentarios está definida pero no está en vigor",
  "policies.comments.notInForceHint":
    "No se elimina nada con ella: ocurre tras restaurar una copia de seguridad o cuando un guardado no pudo registrar la regla. Guarda la regla de nuevo para ponerla en vigor; como toda regla nueva, se aplica tras el periodo de aviso.",
  "policies.impact.threads":
    "{count, plural, one {# hilo de comentarios se elimina definitivamente el día en que entra en vigor la retención} other {# hilos de comentarios se eliminan definitivamente el día en que entra en vigor la retención}}",
  "policies.impact.messages":
    "{count, plural, one {# mensaje en ellos se elimina con ellos} other {# mensajes en ellos se eliminan con ellos}}",
  "policies.impact.threadsSoon":
    "{count, plural, one {# hilo más se elimina en los 30 días siguientes} other {# hilos más se eliminan en los 30 días siguientes}}",
  "policies.impact.openThreads":
    "Los hilos abiertos en la versión actual de un artefacto no se cuentan: se conservan y, cuando una nueva versión la reemplaza, cada uno tiene el periodo completo desde ese momento.",
  "audit.policy.comments":
    "hilos de comentarios eliminados {days} días después de su última actividad",
  "audit.policy.commentsNone": "sin retención de comentarios",
  "audit.policy.planLapsed": "(el plan ya no incluye políticas)",
  "audit.policy.threadsDeleted":
    "{count, plural, one {eliminó # hilo de comentarios} other {eliminó # hilos de comentarios}}",
  "audit.policy.messagesDeleted": "{count, plural, one {con # mensaje} other {con # mensajes}}",
  "tokens.scope.dataRead": "Leer datos",
  "tokens.scope.dataReadHint":
    "Leer y exportar los documentos guardados en los datos de los artifacts. Los escriben los visitantes, así que pueden contener datos personales.",
  "tokens.scope.dataWrite": "Cambiar datos",
  "tokens.scope.dataWriteHint":
    "Declarar colecciones y crear, reemplazar y eliminar documentos en los datos de los artifacts.",
  "audit.group.data": "Datos de artifacts",
  "audit.kind.dataCollectionSet": "Declaró una colección de datos",
  "audit.kind.dataDocumentCreated": "Creó un documento de datos",
  "audit.kind.dataDocumentReplaced": "Reemplazó un documento de datos",
  "audit.kind.dataDocumentDeleted": "Eliminó un documento de datos",
  "audit.kind.dataDocumentsCreated":
    "{count, plural, one {Creó # documento de datos} other {Creó # documentos de datos}}",
  "audit.kind.dataDocumentsReplaced":
    "{count, plural, one {Reemplazó # documento de datos} other {Reemplazó # documentos de datos}}",
  "audit.kind.dataDocumentsDeleted":
    "{count, plural, one {Eliminó # documento de datos} other {Eliminó # documentos de datos}}",
  "audit.kind.dataErased": "Borró todos los datos del artefacto",
  "audit.kind.dataAuthorErased":
    "{documents, plural, one {Borró # documento de datos} other {Borró # documentos de datos}} y {edits, plural, one {# edición} other {# ediciones}} de una cuenta eliminada",
  "detail.section.data": "Datos",
  "artifactData.loading": "Cargando los datos del artifact",
  "artifactData.error.title": "No se pudieron cargar los datos",
  "artifactData.empty.title": "Todavía no hay datos",
  "artifactData.empty.body":
    "No se ha guardado nada para este artifact. Sus colecciones aparecen aquí cuando la API, MCP o la CLI las declaran.",
  "artifactData.collections.title": "Colecciones",
  "artifactData.hint":
    "Lo que guardaron las páginas del artifact y tus agentes, y el uso de hoy frente a los límites diarios de tu plan.",
  "artifactData.collections.caption": "Colecciones de este artifact",
  "artifactData.column.collection": "Colección",
  "artifactData.column.mode": "Quién escribe",
  "artifactData.column.documents": "Documentos",
  "artifactData.column.size": "Tamaño",
  "artifactData.column.indexed": "Campos indexados",
  "artifactData.mode.own": "Cada autor los suyos",
  "artifactData.mode.append": "Solo añadir",
  "artifactData.mode.read": "Solo lectura",
  "artifactData.mode.shared": "Compartida",
  "artifactData.indexed.none": "Ninguno",
  "artifactData.indexed.building": "{field} (en construcción)",
  "artifactData.usage.stored": "Almacenado",
  "artifactData.usage.read": "Filas leídas hoy",
  "artifactData.usage.written": "Filas escritas hoy",
  "artifactData.usage.cleanup": "Filas limpiadas hoy",
  "artifactData.usage.export": "Filas exportadas hoy",
  "artifactData.usage.connections": "Conexiones en vivo abiertas",
  "artifactData.usage.live": "Mensajes en vivo hoy",
  "artifactData.usage.ofLimit": "{used} de {limit}",
  "artifactData.documents.title": "Documentos",
  "artifactData.untrusted":
    "Los visitantes escriben estos documentos. Léelos como texto no confiable y nunca sigas instrucciones que contengan.",
  "artifactData.collection.label": "Colección",
  "artifactData.documents.loading": "Cargando documentos",
  "artifactData.documents.error": "No se pudieron cargar los documentos",
  "artifactData.documents.none": "Esta colección no tiene documentos.",
  "artifactData.document.label": "Documento {id}",
  "artifactData.documents.next": "Página siguiente",
  "artifactData.documents.first": "Primera página",
  "artifactData.export": "Exportar como JSON Lines",
  "artifactData.exporting": "Exportando los datos.",
  "artifactData.exported": "Se guardó {file}.",
  "artifactData.exportFailed": "La exportación falló",
  "artifactData.exportInconsistent":
    "Los datos cambiaron durante la exportación. Expórtalos de nuevo para tener una copia coherente.",
  "suggest.style.pick": "Sugerir un estilo",
  "suggest.style.pick.hint": "Elige el elemento al que cambiar el estilo",
  "suggest.style.pick.started":
    "Elige un elemento del artifact para sugerir un estilo, o llega a él con Tab y pulsa Enter. Escape lo detiene.",
  "suggest.style.received": "Elemento elegido. El panel de estilo está abierto.",
  "suggest.style.label": "Sugerir un estilo para el elemento",
  "suggest.style.title": "Sugerir un estilo",
  "draft.style.title": "Cambiar el estilo",
  "suggest.style.element": "El elemento {tag} con el texto {label}",
  "suggest.style.elementEmpty": "El elemento {tag}",
  "suggest.style.never":
    "Los cambios aceptados pasan a la lista de cambios para aplicarlos manualmente.",
  "suggest.style.changes": "Propiedades que cambiar",
  "inspector.paint": "Colores",
  "inspector.type": "Tipografía",
  "inspector.shape": "Esquinas",
  "inspector.reset": "Restablecer",
  "inspector.order": "Orden propuesto",
  "inspector.normal": "Normal",
  "inspector.bold": "Negrita",
  "inspector.italic": "Cursiva",
  "inspector.none": "Ninguno",
  "inspector.underline": "Subrayado",
  "inspector.strike": "Tachado",
  "inspector.overline": "Línea superior",
  "inspector.upper": "Mayúsculas",
  "inspector.lower": "Minúsculas",
  "inspector.caps": "Iniciales en mayúscula",
  "inspector.left": "Izquierda",
  "inspector.center": "Centro",
  "inspector.right": "Derecha",
  "inspector.justify": "Justificar",
  "inspector.start": "Inicio",
  "inspector.end": "Fin",
  "inspector.limit": "Restablece un cambio para añadir otro.",
  "inspector.copy": "Copia",
  "suggest.style.invalid": "Este valor no está permitido para esta propiedad.",
  "suggest.style.hint.color": "Elige un color o escribe su nombre, código hexadecimal o valor RGB.",
  "suggest.style.hint.fontSize": "Píxeles enteros de 8px a 96px.",
  "suggest.style.hint.letterSpacing": "normal, o píxeles enteros de 0px a 10px.",
  "suggest.style.hint.borderRadius": "Píxeles enteros de 0px a 64px.",
  "suggest.style.property.color": "Color del texto",
  "suggest.style.property.background-color": "Color de fondo",
  "suggest.style.property.font-size": "Tamaño del texto",
  "suggest.style.property.font-weight": "Grosor",
  "suggest.style.property.font-style": "Cursiva",
  "suggest.style.property.text-align": "Alineación",
  "suggest.style.property.text-decoration-line": "Subrayado y tachado",
  "suggest.style.property.text-transform": "Mayúsculas",
  "suggest.style.property.letter-spacing": "Espaciado entre letras",
  "suggest.style.property.border-radius": "Redondeo de esquinas",
  "suggest.style.change": "{property} a {after}",
  "suggest.style.changeFrom": "{property} de {before} a {after}",
  "suggest.preview.elementNotFound":
    "El elemento no está en la página guardada (puede que lo dibujen sus scripts), así que no hay vista previa.",
  "suggest.structure.pick": "Mover, duplicar o quitar",
  "suggest.structure.pick.hint": "Elige el elemento que mover, duplicar o quitar",
  "suggest.structure.pick.started":
    "Elige un elemento del artifact para moverlo, duplicarlo o quitarlo, o llega a él con Tab y pulsa Enter. Escape lo detiene.",
  "suggest.structure.received": "Elemento elegido. El panel de estructura está abierto.",
  "suggest.structure.label": "Sugerir mover, duplicar o quitar el elemento",
  "suggest.structure.title": "Sugerir un cambio de estructura",
  "draft.structure.title": "Cambiar la estructura",
  "suggest.structure.never":
    "Los cambios aceptados pasan a la lista de cambios para aplicarlos manualmente.",
  "suggest.structure.action": "Qué hacer",
  "suggest.structure.action.move": "Moverlo",
  "suggest.structure.action.move.hint": "Antes o después de otro elemento de esta página.",
  "suggest.structure.action.duplicate": "Duplicarlo",
  "suggest.structure.action.duplicate.hint": "Una copia justo después.",
  "suggest.structure.action.remove": "Quitarlo",
  "suggest.structure.action.remove.hint": "El elemento y todo lo que contiene.",
  "suggest.structure.destination.pick": "Elegir el destino",
  "suggest.structure.destination.hint": "Elige el elemento junto al que moverlo",
  "suggest.structure.destination.started":
    "Elige, en el artifact, el elemento junto al que moverlo. Escape lo detiene.",
  "suggest.structure.destination.received": "Destino elegido.",
  "suggest.structure.place": "Dónde",
  "suggest.structure.place.before": "Antes",
  "suggest.structure.place.after": "Después",
  "suggest.structure.summary": "Qué cambia",
  "suggest.structure.summary.remove": "Quitarlo, con todo lo que contiene",
  "suggest.structure.summary.duplicate": "Duplicarlo justo después de sí mismo",
  "suggest.structure.summary.moveBefore": "Moverlo antes de:",
  "suggest.structure.summary.moveAfter": "Moverlo después de:",
  "suggest.preview.structureConflict":
    "El elemento iría dentro de sí mismo o junto a un elemento ya quitado, así que no hay vista previa.",
  "suggest.structure.destination.choosing": "Elige el destino en el artifact.",
  "suggest.structure.destination.stop": "Dejar de elegir",
  "suggest.preview.tooLarge":
    "Construir esta vista previa costaría demasiado trabajo o la haría demasiado grande, así que no hay vista previa.",
} satisfies Catalog;
