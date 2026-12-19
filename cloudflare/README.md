# Cloudflare 数据服务器（neox.loc.cc 的数据后端）

站点本身是静态页（GitHub Pages），**唯一动态部分是这里**：一个 Worker + D1 库。

- Worker: `neox-site-data` → https://neox-site-data.3tsn.workers.dev
- D1: `neox_site`（database_id `954f0425-cafb-4e61-a2f5-23d537740ed5`）
- 源码: `cloudflare/worker.js` · `cloudflare/wrangler.toml` · `cloudflare/schema.sql`
- 密钥: `ADMIN_TOKEN` 只存在 Cloudflare secret 里，不入仓

## 接口

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/health` | 存活 + D1 可达 |
| POST | `/api/visit` | 记录一次访问（path/referrer/国家/UA），返回今日与累计 |
| GET | `/api/stats` | 汇总：总数/今日/热门路径/国家 |
| POST | `/api/message` | 留言入库（同 IP 每小时 ≤5 条） |
| GET | `/api/messages` | 读留言，需 `Authorization: Bearer $ADMIN_TOKEN` |
| DELETE | `/api/messages/:id` | 删留言，同上 |

CORS 白名单：`https://neox.loc.cc`、`https://neo-trixs.github.io`、本机 4173。

## 重新部署

```bash
cd <含 wrangler.toml 与 worker.js 的目录>   # 本目录即 cloudflare/
npx wrangler deploy
npx wrangler d1 execute neox_site --remote --file schema.sql
```

## 页面上用到的地方

`index.html` 页脚：实时来访计数（POST `/api/visit`）+ 留言表单（POST `/api/message`）。
页面里不含任何密钥。
