'use strict';

/**
 * Just enough WebDAV: MKCOL, PUT, GET, HEAD, PROPFIND and DELETE with basic auth.
 * The relay is whatever the user already runs — Nextcloud, nginx, a NAS.
 */

/** Ask only for what an archive listing needs; a bare allprop annoys some servers. */
const PROPERTY_REQUEST =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>';

/** One multistatus member; the namespace prefix is optional and may be anything. */
const RESPONSE_BLOCK = /<(?:[A-Za-z0-9_-]+:)?response\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?response>/gi;
const HREF = /<(?:[A-Za-z0-9_-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?href>/i;
const LENGTH = /<(?:[A-Za-z0-9_-]+:)?getcontentlength\b[^>]*>\s*(\d+)\s*</i;

function decodeEntities(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** The member name an href addresses; empty for the collection itself. */
function memberOf(href) {
  const path = decodeEntities(String(href || ''))
    .split('?')[0]
    .replace(/\/+$/, '');
  const at = path.lastIndexOf('/');
  const name = at >= 0 ? path.slice(at + 1) : path;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function parseMultistatus(xml) {
  const entries = [];
  for (const block of String(xml || '').match(RESPONSE_BLOCK) || []) {
    const href = HREF.exec(block);
    if (!href) continue;
    const name = memberOf(href[1]);
    if (!name) continue;
    const size = LENGTH.exec(block);
    entries.push({ name, bytes: size ? Number(size[1]) : null });
  }
  return entries;
}

class WebDAV {
  constructor(options) {
    const settings = options || {};
    this.base = String(settings.url || '').replace(/\/+$/, '');
    this.username = String(settings.username || '');
    this.password = String(settings.password || '');
    // The caller's abort signal belongs to the whole request sequence: a cancelled
    // push must stop waiting on the relay, not finish in the background.
    this.signal = settings.signal || undefined;
  }

  headers(extra) {
    const headers = {};
    if (this.username || this.password) {
      headers.authorization = 'Basic ' + Buffer.from(this.username + ':' + this.password).toString('base64');
    }
    return Object.assign(headers, extra || {});
  }

  urlOf(rel) {
    const parts = String(rel || '')
      .split('/')
      .filter(Boolean)
      .map(encodeURIComponent);
    return this.base + '/' + parts.join('/');
  }

  async request(method, rel, options) {
    const init = { method, headers: this.headers(options && options.headers) };
    if (options && options.body !== undefined) init.body = options.body;
    if (this.signal) init.signal = this.signal;
    return fetch(this.urlOf(rel), init);
  }

  /** Create every missing collection on the way; 405 means it is already there. */
  async ensureDir(rel) {
    const parts = String(rel || '')
      .split('/')
      .filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = current ? current + '/' + part : part;
      const response = await this.request('MKCOL', current);
      if (response.status >= 400 && response.status !== 405) {
        throw new Error('创建目录失败 ' + current + ': ' + response.status);
      }
    }
  }

  async put(rel, body) {
    const response = await this.request('PUT', rel, {
      body,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
    if (response.status >= 400) throw new Error('上传失败 ' + rel + ': ' + response.status);
    return response.status;
  }

  async get(rel) {
    const response = await this.request('GET', rel);
    if (response.status === 404) return { status: 404, text: '' };
    if (response.status >= 400) throw new Error('读取失败 ' + rel + ': ' + response.status);
    return { status: response.status, text: await response.text() };
  }

  async head(rel) {
    const response = await this.request('HEAD', rel);
    return response.status;
  }

  /**
   * List one collection's direct children.
   *
   * Only the hrefs and sizes of the multistatus answer are read, so a prefixed
   * body (`d:href`) and a default-namespaced one (`href`) both parse. A missing
   * collection is not an error: it simply has no children yet.
   * @returns The status and one { name, bytes } per child.
   */
  async propfind(rel) {
    const response = await this.request('PROPFIND', rel, {
      headers: { depth: '1', 'content-type': 'application/xml; charset=utf-8' },
      body: PROPERTY_REQUEST,
    });
    if (response.status === 404) return { status: 404, entries: [] };
    if (response.status >= 400) throw new Error('列目录失败 ' + rel + ': ' + response.status);
    return { status: response.status, entries: parseMultistatus(await response.text()) };
  }

  async remove(rel) {
    const response = await this.request('DELETE', rel);
    return response.status;
  }
}

module.exports = { WebDAV, parseMultistatus };
