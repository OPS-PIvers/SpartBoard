const PREVIEW_ATTR = 'data-spart-preview';

export const PREVIEW_SOURCE = `(function () {
  if (window.SpartBoard || location.href === 'about:srcdoc') return;
  var sent = false;
  var attempt = 0;
  var settings = { submissionsEnabled: true, attemptsLeft: null, timeMultiplier: 1 };
  function note(text) {
    var el = document.getElementById('spart-preview-note');
    if (!el) {
      el = document.createElement('div');
      el.id = 'spart-preview-note';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;padding:10px 14px;border-radius:8px;background:#1e293b;color:#fff;font:16px/1.4 system-ui,sans-serif';
      document.body.appendChild(el);
    }
    el.textContent = text;
  }
  function failure(code, message) {
    var err = new Error(message);
    err.code = code;
    return err;
  }
  function check(result) {
    if (typeof result !== 'object' || result === null || Array.isArray(result)) return 'The result must be an object.';
    var items = result.items === undefined ? [] : result.items;
    if (!Array.isArray(items)) return 'items must be a list.';
    if (items.length > 200) return 'A result can hold at most 200 items.';
    if (JSON.stringify(result).length > 20000) return 'The result is larger than 20 KB.';
    var seen = {};
    for (var i = 0; i < items.length; i++) {
      var id = items[i] && items[i].id;
      if (typeof id !== 'string' || !id) return 'Each item needs an id.';
      if (seen[id]) return 'Item ' + id + ' appears twice.';
      seen[id] = true;
    }
    return null;
  }
  window.SpartBoard = {
    version: 1,
    preview: true,
    onInit: function (callback) {
      if (typeof callback === 'function') setTimeout(function () { callback(settings); }, 0);
    },
    submit: function (result) {
      sent = true;
      var problem = check(result);
      if (problem) {
        note('Preview found a problem: ' + problem);
        return Promise.reject(failure('invalid-result', problem));
      }
      attempt += 1;
      var count = result.items ? result.items.length : 0;
      note('Preview only. In SpartBoard this sends ' + count + (count === 1 ? ' answer' : ' answers') + ' to be graded.');
      return Promise.resolve({ attempt: attempt, attemptsLeft: null });
    }
  };
  document.addEventListener('click', function (e) {
    var target = e.target && e.target.closest ? e.target.closest('[data-spart-submit]') : null;
    if (!target) return;
    sent = false;
    setTimeout(function () {
      if (!sent) note("Preview only. In SpartBoard this sends the student's work to you.");
    }, 0);
  }, true);
  window.addEventListener('load', function () {
    window.postMessage({ type: 'SPART_MINIAPP_INIT', payload: { submissionsEnabled: true, timeMultiplier: 1 } }, '*');
  });
})();`;

export const MINI_APP_PREVIEW_SCRIPT = `<script ${PREVIEW_ATTR}>${PREVIEW_SOURCE}</script>`;

const SCRIPT_CLOSE_LENGTH = '</script>'.length;

export function stripMiniAppPreview(html: string): string {
  const open = /<script\b/gi;
  const close = /<\/script>/gi;
  const trailingSpace = /\s*/y;
  const marked = new RegExp(`\\b${PREVIEW_ATTR}\\b`, 'i');
  let out = '';
  let copied = 0;
  for (let match = open.exec(html); match; match = open.exec(html)) {
    const start = match.index;
    const tagEnd = html.indexOf('>', open.lastIndex);
    if (tagEnd === -1) break;
    if (!marked.test(html.slice(open.lastIndex, tagEnd))) {
      open.lastIndex = tagEnd + 1;
      continue;
    }
    close.lastIndex = tagEnd + 1;
    const closing = close.exec(html);
    if (!closing) break;
    trailingSpace.lastIndex = closing.index + SCRIPT_CLOSE_LENGTH;
    trailingSpace.exec(html);
    out += html.slice(copied, start);
    copied = trailingSpace.lastIndex;
    open.lastIndex = copied;
  }
  return out + html.slice(copied);
}
