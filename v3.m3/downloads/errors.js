'use strict';

// The offscreen document has no i18n API. Carry the message key and values
// alongside the original error so that extension pages can render it.
const downloadError = (message, key, ...values) => {
  const error = new Error(message);
  error.i18n = {
    key,
    values: values.map(value => value instanceof Error ? (value.i18n || value.message) : String(value))
  };
  return error;
};

const localizedDownloadError = ({key, values}) => {
  const substitutions = values.map(value => typeof value === 'string' ? value : localizedDownloadError(value));
  return chrome.i18n.getMessage(key, substitutions);
};
