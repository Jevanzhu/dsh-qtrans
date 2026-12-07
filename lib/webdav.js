'use strict';

/**
 * Just enough WebDAV: MKCOL, PUT, GET, HEAD and DELETE with basic auth.
 * The relay is whatever the user already runs — Nextcloud, nginx, a NAS.
 */

class WebDAV {
  constructor(options) {
    const settings = options || {};
    this.base = String(settings.url || '').replace(/\/+$/, '');
    this.username = String(settings.username || '');
    this.password = String(settings.password || '');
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

  async remove(rel) {
    const response = await this.request('DELETE', rel);
    return response.status;
  }
}

module.exports = { WebDAV };
