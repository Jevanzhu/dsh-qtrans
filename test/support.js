'use strict';

/**
 * Shared harness for the self-running suites.
 *
 * One runner and one WebDAV stand-in: five copies of each drift apart, and a suite
 * that quietly stopped asserting reads exactly like one that passed.
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function write(home, rel, text) {
  const abs = path.join(home, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

/** Run every test in declaration order; the exit code is the verdict. */
async function run(tests) {
  let failed = 0;
  for (const test of tests) {
    try {
      await test();
      console.log('ok   ' + test.name);
    } catch (error) {
      failed += 1;
      console.error('FAIL ' + test.name);
      console.error(error && error.stack ? error.stack : error);
    }
  }
  console.log(failed === 0 ? tests.length + ' 项通过' : failed + ' 项失败');
  if (failed > 0) process.exitCode = 1;
}

/** In-memory WebDAV: MKCOL, PUT, GET, HEAD, DELETE, PROPFIND. */
function startDav() {
  const store = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://host');
    const key = decodeURIComponent(url.pathname);
    if (req.method === 'MKCOL') {
      const created = !store.has(key);
      store.set(key, store.get(key) || null);
      res.writeHead(created ? 201 : 405).end();
      return;
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        store.set(key, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(201).end();
      });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (!store.has(key)) {
        res.writeHead(404).end();
        return;
      }
      const body = store.get(key) || '';
      res.writeHead(200, { 'content-length': Buffer.byteLength(body) });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    if (req.method === 'DELETE') {
      // A real WebDAV answers 404 for a resource that is already gone; a stub
      // that says 204 for everything hides a caller deleting nothing.
      const existed = store.delete(key);
      res.writeHead(existed ? 204 : 404).end();
      return;
    }
    // A multistatus listing of one collection's direct members: all the archive
    // picker ever asks a relay for.
    if (req.method === 'PROPFIND') {
      const base = key.replace(/\/+$/, '');
      const member = (name) =>
        '<d:response><d:href>' + name + '</d:href><d:propstat><d:prop><d:resourcetype/>' +
        '<d:getcontentlength>' + Buffer.byteLength(store.get(name) || '') + '</d:getcontentlength>' +
        '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
      const self =
        '<d:response><d:href>' + base + '/</d:href><d:propstat><d:prop>' +
        '<d:resourcetype><d:collection/></d:resourcetype></d:prop>' +
        '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
      const members = [...store.keys()]
        .filter((name) => name.startsWith(base + '/') && name.slice(base.length + 1).indexOf('/') === -1)
        .map(member)
        .join('');
      res.writeHead(207, { 'content-type': 'application/xml; charset=utf-8' });
      res.end('<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">' + self + members + '</d:multistatus>');
      return;
    }
    res.writeHead(405).end();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: 'http://127.0.0.1:' + server.address().port + '/dav',
        store,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

module.exports = { clone, run, startDav, write };
