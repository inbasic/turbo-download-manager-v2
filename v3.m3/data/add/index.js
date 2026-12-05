/* global localize, m3u8Parser */
'use strict';

const args = new URLSearchParams(location.search);
const tabId = Number(args.get('tabId'));
const links = new Set();

if (args.has('css')) {
  const style = document.createElement('style');
  style.textContent = args.get('css');
  document.head.appendChild(style);
}

const check = () => {
  const entries = [...document.querySelectorAll('#list .entry')];
  document.getElementById('store').disabled = entries.length === 0;
  document.getElementById('download').disabled = entries.length === 0;
  document.getElementById('merge').disabled = entries.length < 2;

  document.getElementById('rm-hls').disabled = entries.some(e => {
    const {links} = e.querySelector('[name=links]');
    if (!links) {
      return true;
    }
  }) === false || entries.length === 0;

  document.title = chrome.i18n.getMessage('addJobCount', String(entries.length));
  document.body.dataset.count = entries.length;
};

// Referrer header is needed to fetch most encrypted keys
chrome.tabs.query({
  active: true,
  currentWindow: true
}, ([current]) => {
  if (args.has('referrer')) {
    try {
      chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [200001],
        addRules: [{
          'id': 200001,
          'priority': 1,
          'action': {
            'type': 'modifyHeaders',
            'requestHeaders': [{
              'operation': 'set',
              'header': 'referer',
              'value': args.get('referrer')
            }, {
              'operation': 'set',
              'header': 'origin',
              'value': (new URL(args.get('referrer'))).origin
            }]
          },
          'condition': {
            'tabIds': [current.id]
          }
        }]
      }).then(start);
    }
    catch (e) {
      start();
    }
  }
  else {
    start();
  }
});

const get = async (link, type = 'text') => {
  const r = await fetch(link, {
    credentials: 'include'
  });

  if (r.ok) {
    if (type === 'text') {
      return await r.text();
    }
    else {
      return await r.arrayBuffer().then(ab => [...new Uint8Array(ab)]);
    }
  }
  else {
    throw Error(chrome.i18n.getMessage('addFetchFailed'));
  }
};
// const get = (link, type = 'text') => new Promise((resolve, reject) => chrome.tabs.sendMessage(tabId, {
//   method: 'fetch',
//   link,
//   type
// }, {
//   frameId: 0
// }, r => {
//   const lastError = chrome.runtime.lastError;
//   if (lastError || !r) {
//     nget(resolve, reject);
//   }
//   else {
//     resolve(r);
//   }
// }));

const one = job => {
  const clone = document.importNode(one.t.content, true);
  clone.querySelector('[name=filename]').value = job.filename || '';
  clone.querySelector('[name=link]').value = job.link || '';
  clone.querySelector('[name=threads]').value = job.threads || 3;
  clone.querySelector('[name=referrer]').value = document.querySelector('#new [name=referrer]').value;

  links.add(job.link);

  if (job.link.indexOf('.m3u8') !== -1 || job.link.startsWith('data:audio/mpegurl')) {
    const span = clone.querySelector('[name=links]');
    span.textContent = chrome.i18n.getMessage('addParsing');
    const parse = link => get(link).then(async content => {
      const path = (root, rel) => {
        let a = root.split('/');
        const b = rel.split('/').filter(a => a);
        const index = a.indexOf(b[0]);
        if (index === -1) {
          a.pop();
        }
        else {
          a = a.slice(0, index);
        }
        a.push(rel);
        return a.join('/');
      };
      const parser = new m3u8Parser.Parser();
      parser.push(content);
      parser.end();
      if (parser.manifest && parser.manifest.playlists && parser.manifest.playlists.length) {
        const msgs = [];
        for (const playlist of parser.manifest.playlists) {
          let hostname;
          let pathname;
          try {
            const o = new URL(playlist.uri);
            hostname = o.hostname;
            pathname = o.pathname;
          }
          catch (e) {
            hostname = pathname = playlist.uri;
          }

          if (playlist.attributes && playlist.attributes.RESOLUTION) {
            msgs.push(playlist.attributes.RESOLUTION.width + ' × ' + playlist.attributes.RESOLUTION.height + ' -> ' + hostname);
          }
          else {
            msgs.push(pathname);
          }
        }
        const index = prompt(chrome.i18n.getMessage('addChooseHlsStream', [
          job.link,
          msgs.map((s, i) => (i + 1) + '. ' + s).join('\n')
        ]), 1);
        if (index) {
          const uri = parser.manifest.playlists[Number(index) - 1].uri;
          if (uri) {
            if (uri.startsWith('http') === false) {
              return parse(path(link, uri));
            }
            parse(uri);
          }
        }
        else {
          span.textContent = chrome.i18n.getMessage('addExtractionAborted');
        }
      }
      else if (parser.manifest && parser.manifest.segments) {
        const links = parser.manifest.segments.map(o => {
          if (o.uri.startsWith('http') === false) {
            return path(link, o.uri);
          }
          return o.uri;
        }).filter((s, i, l) => l.indexOf(s) === i);

        const keys = [];
        if (links.length) {
          const parse = segment => {
            const key = segment.key;
            if (key && key.uri) {
              if (key.iv) {
                key.iv = [...new Uint8Array(key.iv.buffer)];
              }
              if (parser.cache[key.uri]) {
                return Promise.resolve(parser.cache[key.uri]);
              }
              return get(path(link, key.uri), 'arrayBuffer').then(buffer => {
                key.value = buffer;

                if (key.value.length !== 16) {
                  throw Error(chrome.i18n.getMessage('addInvalidKeyLength'));
                }
                else if (key.method !== 'AES-128') {
                  throw Error(chrome.i18n.getMessage('addUnsupportedEncryption', String(key.method)));
                }
                else if (key.iv && key.iv.length !== 16) {
                  throw Error(chrome.i18n.getMessage('addInvalidIvLength'));
                }
                else {
                  parser.cache[key.uri] = key;
                  return key;
                }
              });
            }
            else {
              return Promise.resolve(false);
            }
          };
          parser.cache = {};

          span.textContent = chrome.i18n.getMessage('addParsingM3u8');
          try {
            let n = 0;
            for (const segment of parser.manifest.segments) {
              const percent = (n / parser.manifest.segments.length * 100).toFixed(0);
              span.textContent = chrome.i18n.getMessage('addParsingProgress', percent);
              n += 1;
              const key = await parse(segment);
              if (key) {
                keys.push(key);
              }
            }
            if (keys.length) {
              span.textContent = chrome.i18n.getMessage('addEncryptedSegments', String(links.length));
            }
            else {
              span.textContent = chrome.i18n.getMessage('addSegments', String(links.length));
            }

            span.links = links;
            span.keys = keys;
            check();
          }
          catch (e) {
            span.textContent = chrome.i18n.getMessage('addParseFailed', e.message);
          }
        }
      }
    }).catch(() => span.textContent = chrome.i18n.getMessage('addFetchFailed'));
    parse(job.link);
  }

  return clone;
};
one.t = document.getElementById('entry');
localize(one.t.content);

const start = () => {
  let referrer = args.get('referrer');
  if (referrer) {
    try {
      new URL(referrer);
      document.querySelector('#new [name=referrer]').value = referrer;
    }
    catch (e) {
      referrer = '';
    }
  }

  if (args.has('jobs')) {
    const jobs = JSON.parse(args.get('jobs'));
    if (jobs.length) {
      const f = document.createDocumentFragment();
      for (const job of jobs) {
        f.appendChild(one(job));
      }
      document.querySelector('#list > div').appendChild(f);
    }

    check();
  }
};

document.getElementById('new').addEventListener('submit', e => {
  document.querySelector('#list > div').appendChild(one({
    filename: e.target.querySelector('[name=filename]').value,
    link: e.target.querySelector('[name=link]').value,
    threads: e.target.querySelector('[name=threads]').value || 3
  }));
  e.preventDefault();
  document.querySelector('#new [name=link]').value = '';
  document.querySelector('#new [name=link]').dispatchEvent(new Event('input'));
  check();
});

// valid URL
{
  document.querySelector('#new [name=link]').addEventListener('input', ({target}) => {
    if (links.has(target.value)) {
      target.setCustomValidity(chrome.i18n.getMessage('addDuplicateUrl'));
    }
    else {
      try {
        new URL(target.value);
        target.setCustomValidity('');
      }
      catch {
        target.setCustomValidity(chrome.i18n.getMessage('addInvalidUrl'));
      }
    }
  });
}

// remove
document.getElementById('list').addEventListener('click', e => {
  const command = e.target.dataset.command;
  if (command === 'remove') {
    const parent = e.target.closest('.entry');
    links.delete(parent.querySelector('[name=link]').value);
    parent.remove();
    document.querySelector('#new [name=link]').dispatchEvent(new Event('input'));
    check();
  }
});
// download
{
  const send = method => {
    const jobs = [...document.querySelectorAll('#list .entry')].map(e => {
      const job = {
        filename: e.querySelector('[name=filename]').value,
        link: e.querySelector('[name=link]').value,
        referrer: e.querySelector('[name=referrer]').value,
        threads: e.querySelector('[name=threads]').value
      };
      const {links, keys} = e.querySelector('[name=links]');
      if (links) {
        const base = links[0].replace(/[^/]*$/, '');
        job.base = base;
        job.links = links.map(s => s.replace(base, ''));
        job.keys = keys;
      }
      return job;
    });
    if (method === 'download') {
      chrome.runtime.sendMessage({
        method: 'add-jobs',
        tabId,
        jobs
      }, () => window.close());
    }
    else if (method === 'merge') {
      if (jobs.some(j => j.links)) {
        return alert(chrome.i18n.getMessage('addCannotMerge'));
      }
      const job = {
        ...jobs[0],
        links: jobs.map(j => j.link)
      };
      delete job.url;
      chrome.runtime.sendMessage({
        method: 'add-jobs',
        jobs: [job]
      }, () => window.close());
    }
    else {
      for (const job of jobs) {
        chrome.runtime.sendMessage({
          method: 'store-links',
          job
        });
      }
      window.close();
    }
  };
  document.getElementById('list').addEventListener('submit', e => {
    e.preventDefault();
    send('download');
  });
  document.getElementById('download').addEventListener('click', () => {
    document.getElementById('list').dispatchEvent(new Event('submit'));
  });
  document.getElementById('merge').addEventListener('click', () => {
    send('merge');
  });
  document.getElementById('store').addEventListener('click', () => {
    send('store');
  });
}
// no HLS
document.getElementById('rm-hls').addEventListener('click', () => {
  [...document.querySelectorAll('#list .entry')].forEach(e => {
    const n = e.querySelector('[name=links]');
    if (!n.links) {
      e.remove();
      links.delete(n.value);
    }
  });
  check();
});
