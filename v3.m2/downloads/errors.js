'use strict';

// Keep the original diagnostic and let the extension UI translate the message.
const downloadError = (message, key, ...values) => {
  const error = new Error(message);
  error.i18n = {
    key,
    values: values.map(value => value && typeof value.message === 'string' ? (value.i18n || value.message) : String(value))
  };
  return error;
};

const localizedDownloadError = ({key, values}) => {
  const substitutions = values.map(value => typeof value === 'string' ? value : localizedDownloadError(value));
  return chrome.i18n.getMessage(key, substitutions);
};
