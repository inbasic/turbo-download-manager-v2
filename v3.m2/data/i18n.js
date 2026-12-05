'use strict';

// Translate the extension document, or the contents of a reusable template.
function localize(root = document) {
  for (const element of root.querySelectorAll('[data-i18n]')) {
    element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
  }
  for (const attribute of ['title', 'value', 'placeholder', 'aria-label']) {
    const key = 'data-i18n-' + attribute;
    for (const element of root.querySelectorAll('[' + key + ']')) {
      element.setAttribute(attribute, chrome.i18n.getMessage(element.getAttribute(key)));
    }
  }
}

document.documentElement.lang = chrome.i18n.getMessage('interfaceLanguage');
localize();
