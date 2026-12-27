// Test-only CJS require hook: resolves the `server-only` package to an
// empty stub so unit tests can import server DB modules (which
// transitively import db/notifications.ts, guarded by `import "server-only"`)
// under plain `node --test`. The real package throws outside the
// react-server condition, and applying that condition globally breaks
// React component tests (React.createContext is unavailable there).
// Next.js builds are unaffected: they resolve `server-only` through their
// own internal alias and still error if server code leaks into a Client
// Component. This hook is only loaded by the npm `test` script.
const Module = require("node:module");
const path = require("node:path");

const stubPath = path.join(__dirname, "server-only-stub.cjs");
const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function resolveFilename(request, parent, isMain, options) {
  if (request === "server-only") {
    return stubPath;
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
