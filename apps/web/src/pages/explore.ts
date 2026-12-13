import { loadGallery } from "../gallery.ts";
import { setupLanguageMenus } from "../locale-suggestion.ts";

setupLanguageMenus(document);
void loadGallery(document, window.location.search, fetch);
