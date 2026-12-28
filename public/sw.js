'use strict';
// 本文件是模板，执行 node generate.cjs <部署目录> 后再部署生成的 public/sw.js。
const SHELL_FILES = {
  "revision": "0a00ae3bb920f79e587fc8b8497acd8976acacf82fdf6fffbba8550a81093040",
  "assets": [
    [
      "/",
      "html"
    ],
    [
      "/app.js",
      "js"
    ],
    [
      "/apple-touch-icon.png",
      "png"
    ],
    [
      "/backup.js",
      "js"
    ],
    [
      "/dawn.png",
      "png"
    ],
    [
      "/favicon.svg",
      "svg"
    ],
    [
      "/focus-wake.js",
      "js"
    ],
    [
      "/growth.js",
      "js"
    ],
    [
      "/icon-192.png",
      "png"
    ],
    [
      "/icon-512.png",
      "png"
    ],
    [
      "/icon-maskable-192.png",
      "png"
    ],
    [
      "/icon-maskable-512.png",
      "png"
    ],
    [
      "/jszip.min.js",
      "js"
    ],
    [
      "/manifest.webmanifest",
      "webmanifest"
    ],
    [
      "/merge.js",
      "js"
    ],
    [
      "/mobile.css",
      "css"
    ],
    [
      "/moon.png",
      "png"
    ],
    [
      "/night.css",
      "css"
    ],
    [
      "/plans-ui.js",
      "js"
    ],
    [
      "/plans.css",
      "css"
    ],
    [
      "/qr.js",
      "js"
    ],
    [
      "/report-ui.js",
      "js"
    ],
    [
      "/report.css",
      "css"
    ],
    [
      "/shishi.css",
      "css"
    ],
    [
      "/shishi.js",
      "js"
    ],
    [
      "/shishi.svg",
      "svg"
    ],
    [
      "/styles.css",
      "css"
    ],
    [
      "/sync-store.js",
      "js"
    ],
    [
      "/sync-ui.js",
      "js"
    ],
    [
      "/sync.css",
      "css"
    ],
    [
      "/theme-init.js",
      "js"
    ],
    [
      "/wordmark.svg",
      "svg"
    ]
  ]
};
const PREFIX = 'shishi-offline-v1-';
const CACHE = PREFIX + SHELL_FILES.revision;
const allowed = new Map(SHELL_FILES.assets.map(([path, type]) => [
  new URL(path, self.location.origin).href, type,
]));
const mime = {
  html: ['text/html'],
  js: ['text/javascript', 'application/javascript', 'application/x-javascript'],
  css: ['text/css'],
  png: ['image/png'],
  svg: ['image/svg+xml'],
  webmanifest: ['application/manifest+json', 'application/json'],
};

async function shellResponse(url, type) {
  const response = await fetch(url, {
    method: 'GET', mode: 'same-origin', credentials: 'same-origin',
    cache: 'no-store', redirect: 'error',
    headers: {Accept: type === 'html' ? 'text/html' : '*/*'},
  });
  const contentType = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (response.status !== 200 || response.redirected || response.url !== url ||
      !mime[type].includes(contentType)) {
    throw new Error('拾时离线资源的地址、响应或类型不匹配');
  }
  if (type === 'html') {
    // 私有托管层可能在静态页面外加桥接脚本，同路径的登录页不可入缓存。
    const html = await response.clone().text();
    if (!/<meta\s+name=["']application-name["']\s+content=["']拾时["']\s*\/?\s*>/i.test(html) ||
        !/<button\s+id=["']syncButton["'](?:\s|>)/i.test(html)) {
      throw new Error('未识别到拾时首页');
    }
  }
  return response;
}

async function installShell() {
  // 验证完首页再请求其他文件。只在安装时填充新版本，绝不运行时写入用户请求。
  const root = self.location.origin + '/';
  const html = await shellResponse(root, 'html');
  const files = await Promise.all([...allowed].filter(([url]) => url !== root)
    .map(async ([url, type]) => [url, await shellResponse(url, type)]));
  const cache = await caches.open(CACHE);
  // 安装中断时浏览器保留旧 worker。版本隔离使未写完的文件始终不可用。
  await Promise.all([[root, html], ...files].map(([url, response]) => cache.put(url, response)));
}

self.addEventListener('install', event => {
  event.waitUntil(installShell());
});

async function cleanOldShells() {
  const names = await caches.keys();
  await Promise.all(names.filter(key => key !== CACHE && key.startsWith(PREFIX) &&
    /^[a-f0-9]{64}$/.test(key.slice(PREFIX.length))).map(key => caches.delete(key)));
}

self.addEventListener('activate', event => {
  event.waitUntil(cleanOldShells().catch(() => {}));
});

const rootURL = self.location.origin + '/';
// 有的浏览器把导航片段保留在请求中。只映射站内标签和迁移入口，绝不放宽查询串限制。
const screens = new Set(['', '#home', '#plans', '#stats', '#migrate'].map(hash => rootURL + hash));

function shellKey(request) {
  if (request.method !== 'GET' || request.headers.has('authorization') ||
      request.headers.has('range')) return null;
  if (request.mode === 'navigate') return screens.has(request.url) ? rootURL : null;
  return request.url !== rootURL && allowed.has(request.url) ? request.url : null;
}

async function networkFirst(request, key) {
  try {
    // 完整保留原始请求和响应，登录页、登录跳转、鉴权失败、服务端错误均直接透传。
    return await fetch(request);
  } catch (error) {
    // 只在确实离线时回退，网络恢复或请求已被取消时停止回退。
    if (self.navigator.onLine !== false || request.signal?.aborted || error?.name === 'AbortError') throw error;
    const cached = await caches.match(key, {cacheName: CACHE}).catch(() => undefined);
    if (!cached || self.navigator.onLine !== false || request.signal?.aborted) throw error;
    return cached;
  }
}

self.addEventListener('fetch', event => {
  if (self.navigator.onLine !== false) return;
  const key = shellKey(event.request);
  if (key) event.respondWith(networkFirst(event.request, key));
});
