// Existing extraction-based tests run isolated functions with the legacy RU locale.
// Real browser tests load the full module and exercise both languages.
import {translateUi,translateServerError,localeCode} from '../public/i18n.js';
Object.assign(globalThis,{
 uiText:source=>translateUi('ru',source),
 uiServerError:source=>translateServerError('ru',source),
 uiLocale:()=>localeCode('ru')
});
