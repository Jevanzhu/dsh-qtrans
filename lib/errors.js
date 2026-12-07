'use strict';

/**
 * One phrasing for a thrown value.
 *
 * The command, the routes and the archive warnings all report failures to a
 * person; three copies of "message or String" drift apart the moment one of them
 * learns to unwrap something the others do not.
 */

function messageOf(error, fallback) {
  if (!error) return fallback || '未知错误';
  return error.message ? String(error.message) : String(error);
}

module.exports = { messageOf };
