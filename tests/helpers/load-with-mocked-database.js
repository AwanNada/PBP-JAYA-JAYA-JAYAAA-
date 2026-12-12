const path = require('node:path');
const Module = require('node:module');

const repositoryRoot = path.resolve(__dirname, '../..');
const moduleRoot = path.join(repositoryRoot, 'src', 'modules') + path.sep;

function loadWithMockedDatabase(filename, pool) {
  const absolutePath = path.resolve(filename);
  delete require.cache[absolutePath];
  const originalLoad = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    const parentPath = parent && path.resolve(parent.filename);
    if (request === '../../config/database' && parentPath && parentPath.startsWith(moduleRoot)) return pool;
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(absolutePath);
  } finally {
    Module._load = originalLoad;
  }
}

function loadWithMockedRouter(filename, pool) {
  const router = {
    stack: [],
    use(...handlers) { this.stack.push({ method: 'USE', path: null, handlers }); return this; },
    get(routePath, ...handlers) { this.stack.push({ method: 'GET', path: routePath, handlers }); return this; },
    post(routePath, ...handlers) { this.stack.push({ method: 'POST', path: routePath, handlers }); return this; },
  };
  const authMiddleware = function requireAuth() {};
  const roleFactory = (role) => Object.assign(function requireRole() {}, { requiredRole: role });
  const modules = {
    express: { Router: () => router },
    '../../config/database': pool,
    '../../middleware/require-auth': authMiddleware,
    '../../middleware/require-role': roleFactory,
  };

  const absolutePath = path.resolve(filename);
  delete require.cache[absolutePath];
  const originalLoad = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    const parentPath = parent && path.resolve(parent.filename);
    if (modules[request] && parentPath && parentPath.startsWith(moduleRoot)) return modules[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(absolutePath);
  } finally {
    Module._load = originalLoad;
  }
}

module.exports = { loadWithMockedDatabase, loadWithMockedRouter };
