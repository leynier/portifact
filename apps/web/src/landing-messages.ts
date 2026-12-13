// Text the landing page's scripts write at runtime, in every language. The page's own text is
// translated at build from its markers (src/i18n/site.ts); these messages are the ones its
// scripts announce, picked by the language the build gave the page.
import { DEFAULT_LOCALE, isLocale, type LocaleCode } from "@portifact/contracts/locales";

export interface LandingMessages {
  /** A copy button's label when it has no text of its own. */
  copy: string;
  /** A copy button's label right after copying. */
  copied: string;
  /** Announced after a successful copy. */
  copiedStatus: string;
  /** Announced when the browser offers no clipboard or the target is empty. */
  copyUnavailable: string;
  /** Announced when the clipboard refuses the text. */
  copyFailed: string;
  /** The walkthrough's elapsed time on the connect page, such as "12 of 60 seconds". */
  tourTime: string;
}

export const LANDING_MESSAGES: Readonly<Record<LocaleCode, LandingMessages>> = {
  en: {
    copy: "Copy",
    copied: "Copied",
    copiedStatus: "Copied to the clipboard.",
    copyUnavailable: "Copy is not available. Select the text and copy it manually.",
    copyFailed: "Copy failed. Select the text and copy it manually.",
    tourTime: "{elapsed} of {total} seconds",
  },
  es: {
    copy: "Copiar",
    copied: "Copiado",
    copiedStatus: "Copiado al portapapeles.",
    copyUnavailable: "No se puede copiar. Selecciona el texto y cópialo manualmente.",
    copyFailed: "No se pudo copiar. Selecciona el texto y cópialo manualmente.",
    tourTime: "{elapsed} de {total} segundos",
  },
  "pt-BR": {
    copy: "Copiar",
    copied: "Copiado",
    copiedStatus: "Copiado para a área de transferência.",
    copyUnavailable: "Não é possível copiar. Selecione o texto e copie manualmente.",
    copyFailed: "Não foi possível copiar. Selecione o texto e copie manualmente.",
    tourTime: "{elapsed} de {total} segundos",
  },
  fr: {
    copy: "Copier",
    copied: "Copié",
    copiedStatus: "Copié dans le presse-papiers.",
    copyUnavailable:
      "La copie n’est pas disponible. Sélectionnez le texte et copiez-le manuellement.",
    copyFailed: "La copie a échoué. Sélectionnez le texte et copiez-le manuellement.",
    tourTime: "{elapsed} sur {total} secondes",
  },
  de: {
    copy: "Kopieren",
    copied: "Kopiert",
    copiedStatus: "In die Zwischenablage kopiert.",
    copyUnavailable: "Kopieren ist nicht verfügbar. Markiere den Text und kopiere ihn von Hand.",
    copyFailed: "Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn von Hand.",
    tourTime: "{elapsed} von {total} Sekunden",
  },
  ru: {
    copy: "Копировать",
    copied: "Скопировано",
    copiedStatus: "Скопировано в буфер обмена.",
    copyUnavailable: "Копирование недоступно. Выделите текст и скопируйте его вручную.",
    copyFailed: "Не удалось скопировать. Выделите текст и скопируйте его вручную.",
    tourTime: "{elapsed} из {total} с",
  },
  ja: {
    copy: "コピー",
    copied: "コピーしました",
    copiedStatus: "クリップボードにコピーしました。",
    copyUnavailable: "コピーできません。テキストを選択して手動でコピーしてください。",
    copyFailed: "コピーに失敗しました。テキストを選択して手動でコピーしてください。",
    tourTime: "{total}秒中{elapsed}秒",
  },
  "zh-CN": {
    copy: "复制",
    copied: "已复制",
    copiedStatus: "已复制到剪贴板。",
    copyUnavailable: "无法复制。请选中文本并手动复制。",
    copyFailed: "复制失败。请选中文本并手动复制。",
    tourTime: "{elapsed}/{total} 秒",
  },
};

/** The walkthrough's elapsed time in the page's language, with its numbers formatted for it. */
export function tourTime(
  messages: LandingMessages,
  elapsed: number,
  total: number,
  locale: string,
): string {
  const format = new Intl.NumberFormat(locale);
  return messages.tourTime
    .replace("{elapsed}", format.format(elapsed))
    .replace("{total}", format.format(total));
}

/** The messages in the page's language (`<html lang>`), or English when it is not one we have. */
export function landingMessages(document: Document): LandingMessages {
  const lang = document.documentElement.lang;
  return LANDING_MESSAGES[isLocale(lang) ? lang : DEFAULT_LOCALE];
}
