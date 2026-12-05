'use strict';

chrome.runtime.sendMessage({
  method: 'collect',
  tabId: self.tabId
}, links => {
  if (links.length) {
    chrome.runtime.sendMessage({
      method: 'open-jobs',
      jobs: links.map(link => ({link}))
    });
  }
  else {
    alert(chrome.i18n.getMessage('noMediaInTab'));
  }
});
