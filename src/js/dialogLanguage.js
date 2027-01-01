// Framework7's own words in its dialogs (the buttons of confirm, alert and prompt, the
// placeholders of password) are English unless given. They follow 設定 › 語言, a change
// of it included; Framework7 reads them each time a dialog is made.
import { watch } from 'vue';
import { lang } from './i18n.js';
import { ct } from './agent-i18n.js';

export function installDialogLanguage(app) {
  return watch(lang, () => Object.assign(app.params.dialog, {
    buttonOk: ct('好'), buttonCancel: ct('取消'),
    usernamePlaceholder: ct('帳號'), passwordPlaceholder: ct('密碼'),
  }), { immediate: true, flush: 'sync' });
}

// A Framework7 module, so it is in place before anything can open a dialog.
export default { name: 'dialog-language', create() { installDialogLanguage(this); } };
