// GitHub Actions 内部署 edgetunnel-worker 到 Cloudflare Workers
// 零依赖：仅使用 Node.js 18+ 内置的 fetch / FormData / Blob，Actions 用 node-version: 20
// 配置全部来自环境变量（敏感项由 GitHub Secrets 注入）
const fs = require('fs');
const path = require('path');

const {
  CF_API_TOKEN,
  CF_ACCOUNT_ID,
  WORKER_NAME,
  CF_KV_NAMESPACE_ID,
  ADMIN,
  UUID,
} = process.env;

for (const [k, v] of Object.entries({ CF_API_TOKEN, CF_ACCOUNT_ID, WORKER_NAME, CF_KV_NAMESPACE_ID, ADMIN, UUID })) {
  if (!v) { console.error('缺少必需的环境变量:', k); process.exit(1); }
}

// _worker.js 位于仓库根，本脚本在 scripts/ 下
const workerPath = path.join(__dirname, '..', '_worker.js');
let code = fs.readFileSync(workerPath);
// 剥离 UTF-8 BOM：ES 模块入口带 BOM 在 Workers 模块下可能触发 Error 1101
if (code[0] === 0xef && code[1] === 0xbb && code[2] === 0xbf) {
  code = code.subarray(3);
  console.log('已剥离 UTF-8 BOM');
}

const metadata = {
  main_module: '_worker.js',
  compatibility_date: '2025-11-04',
  bindings: [
    { type: 'secret_text', name: 'ADMIN', text: ADMIN },
    { type: 'plain_text', name: 'UUID', text: UUID },
    { type: 'kv_namespace', name: 'KV', namespace_id: CF_KV_NAMESPACE_ID },
  ],
};

const form = new FormData();
form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
form.append('_worker.js', new Blob([code], { type: 'application/javascript+module' }), '_worker.js');

const url = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/workers/scripts/${WORKER_NAME}`;

(async () => {
  console.log('部署目标:', url);
  console.log('代码大小:', (code.length / 1024 / 1024).toFixed(3), 'MB');
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + CF_API_TOKEN },
    body: form,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { console.log(text); }
  if (json) {
    console.log('HTTP', res.status, '| success=', json.success,
      '| deployment_id=', json.result && json.result.deployment_id,
      '| etag=', json.result && json.result.etag);
    if (json.errors && json.errors.length) console.log('errors:', JSON.stringify(json.errors));
  }
  if (!res.ok || (json && json.success === false)) process.exit(1);
  console.log('✅ Worker 部署成功');
})().catch((e) => { console.error('部署失败:', e); process.exit(1); });
