'use strict';

/**
 * Host HTTP routes for the browser half. Every button in the settings page ends
 * up here, and every one of them runs the same core as the /qtrans command.
 */

const credentials = require('./credentials.js');
const homeLib = require('./home.js');
const port = require('./port.js');
const settingsLib = require('./settings.js');
const updateLib = require('./update.js');

const PREFIX = '/api/qtrans';
const VERSION = require('../package.json').version;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function fail(error, status) {
  const message = error && error.message ? error.message : String(error);
  return json({ ok: false, error: message }, status || 500);
}

async function bodyOf(request) {
  try {
    const value = await request.json();
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

/**
 * Mount the routes on the Host connection carrier.
 * @param ctx Host plugin context.
 * @param config Row config from cordis.patch.yml.
 */
function registerRoutes(ctx, config) {
  const connection = ctx.connection || (typeof ctx.get === 'function' ? ctx.get('connection') : null);
  if (!connection || !connection.fetch || typeof connection.fetch.register !== 'function') {
    if (ctx.logger && typeof ctx.logger.warn === 'function') {
      ctx.logger.warn('dsh-qtrans: no connection.fetch carrier; browser routes unavailable');
    }
    return;
  }

  const where = () => homeLib.contextOf(ctx);
  const settingsOf = () => settingsLib.effective(config, where().stateDir);

  /** Mount one route under the plugin's own effect, so a reload drops it. */
  const mount = (spec) => ctx.effect(() => connection.fetch.register(spec), 'qtrans: ' + spec.path + ' route');

  mount({
    path: PREFIX + '/settings',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        if (request.method === 'GET') {
          return json({
            ok: true,
            settings: settingsLib.redact(settingsLib.effective(config, where().stateDir)),
            meta: {
              profile: where().profile.name,
              home: where().home,
              stateDir: where().stateDir,
              // The browser half is a file on disk; only the Host knows which
              // version of it is actually installed here.
              version: VERSION,
            },
          });
        }
        const patch = await bodyOf(request);
        // A password the page typed is a credential, not a setting: it lands in
        // the local credential file, and settings.json never learns the value.
        const typed = patch.webdav && typeof patch.webdav.password === 'string' ? patch.webdav.password : '';
        if (patch.webdav) {
          patch.webdav = Object.assign({}, patch.webdav);
          delete patch.webdav.password;
          delete patch.webdav.hasPassword;
        }
        settingsLib.write(where().stateDir, patch);
        if (typed) credentials.write(where().stateDir, typed);
        // Answer with the effective shape, not just what was stored: the page
        // needs the defaults for the groups the caller left out.
        return json({ ok: true, settings: settingsLib.redact(settingsLib.effective(config, where().stateDir)) });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/status',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        return json({ ok: true, ...(await port.status(ctx, where(), settingsOf(), { signal: request.signal })) });
      } catch (error) {
        return fail(error);
      }
    },
  });

  mount({
    path: PREFIX + '/push',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await bodyOf(request);
        return json({
          ok: true,
          ...(await port.push(ctx, where(), settingsOf(), { force: body.force, signal: request.signal })),
        });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/pull',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await bodyOf(request);
        return json({
          ok: true,
          ...(await port.pull(ctx, where(), settingsOf(), { force: body.force, archive: body.archive, signal: request.signal })),
        });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/plugins/install',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await bodyOf(request);
        return json({ ok: true, ...(await port.install(ctx, settingsOf(), body.names, { signal: request.signal })) });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/archives',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        return json({ ok: true, ...(await port.archives(settingsOf(), { signal: request.signal })) });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/archives/remove',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await bodyOf(request);
        return json({ ok: true, ...(await port.removeArchive(settingsOf(), body.name, { signal: request.signal })) });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/update',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await bodyOf(request);
        return json({ ok: true, ...(await updateLib.update(ctx, { apply: Boolean(body.apply) })) });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });

  mount({
    path: PREFIX + '/ping',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        return json({ ok: true, ...(await port.ping(settingsOf(), { signal: request.signal })) });
      } catch (error) {
        return fail(error, 400);
      }
    },
  });
}

module.exports = { registerRoutes, PREFIX };
