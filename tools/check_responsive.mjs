// 响应式 + 交互态 + 数字一致性门。
//
// 把 LESSONS-2026-12-02 里「目视抓到、DOM 没抓到」的缺陷，和「数字漂移」一起固化成断言：
//
//   A1 页面级横向溢出（scrollWidth > clientWidth）
//   A2 文本被 overflow:hidden 裁掉（不是滚动可达的代码块，是真被切）
//   A3 任何可见文本 < 11px
//   A4 独立控件高度 < 44px（隐藏 radio / 行内嵌链接不算独立控件）
//   A5 首屏标题 ≤ 2 行
//   A6 两处 sticky（能力详情、FAQ 答案）：贴附行程 > 0，且吸附后整体在视口内
//   A7 CSS 选择器集合不缩小（整段替换 CSS 会连带删规则，npm test 别的不红）
//   A8 首屏构图：hero 不压星云画布，且画布在首屏露头（L4）
//   A9 交互态：点开索引项后面板/答案要真的出现，且出现后仍在视口内、控件仍 ≥44px
//   A10 数字一致性：页面上的数字必须等于 evidence.json.latest（L5：没跑记 null 显示 —）
//
// 用法：
//   node tools/check_responsive.mjs                     # 全部断言
//   node tools/check_responsive.mjs --record            # 有意删 CSS 规则后重录选择器基线
//   node tools/check_responsive.mjs --widths 390,768    # 只跑指定宽度
//   node tools/check_responsive.mjs --shots .shots      # 顺便输出定点截图（静态 + 交互态）
//   NT_PAGE=starmap.html node tools/check_responsive.mjs
//
// 宽度用同源 iframe 定宽（headless 的 --window-size 不改布局视口，见 L2），
// 父窗口给到 1600 宽，子文档拿到的是真实布局宽度。外链字体在 tests/cdp.mjs 里
// 解析到黑洞地址 + load 事件有 8s 兜底，门不会因为网络挂住。

import assert from 'node:assert';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { serve, launch, chromePath } from '../tests/cdp.mjs';
import { REPO } from '../tests/lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const RECORD = flag('--record');
const SHOTS = value('--shots');
const widthArg = value('--widths');
const WIDTHS = widthArg
  ? widthArg.split(',').map(Number).map((w) => [w, w < 500 ? 844 : w < 900 ? 1024 : 900])
  : [[390, 844], [768, 1024], [1280, 900]];

// 每页的交互剧本：点开索引项，让详情/答案真的出现（纯 CSS 收音机 + 星座标签）
const PAGES = {
  'index.html': { clicks: ['label[for="g4"]', 'label[for="fq3"]'], expect: ['.gal-pane .a', '.as .a'] },
  'starmap.html': { clicks: ['.cst-tag.visible'], expect: ['#cst-panel'] },
};
const PAGE_LIST = Object.keys(PAGES);

const BASELINE = REPO + 'tests/css-baseline.json';
const PROBE = '/__nt_probe.html';

let passes = 0;
const pass = (msg) => {
  passes++;
  console.log('  PASS ' + msg);
};
const note = (msg) => console.log('  NOTE ' + msg);

// ══════════════════════════════════════════════════════════════
// A7 选择器集合：整段替换 CSS 的典型症状是规则静默消失
// ══════════════════════════════════════════════════════════════
function styleText(html) {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
}
function selectors(html) {
  const css = styleText(html);
  return [...new Set([...css.matchAll(/^\s*([.#][^{@\n]{0,70}?)\s*\{/gm)].map((m) => m[1].trim()))].sort();
}

function checkSelectors() {
  const current = Object.fromEntries(PAGE_LIST.map((p) => [p, selectors(readFileSync(REPO + p, 'utf8'))]));
  if (RECORD) {
    writeFileSync(BASELINE, JSON.stringify(current, null, 1) + '\n');
    pass('选择器基线已重录 (tests/css-baseline.json): ' + PAGE_LIST.map((p) => p + '=' + current[p].length).join(' '));
    return;
  }
  if (!existsSync(BASELINE)) {
    let base = null;
    try {
      base = Object.fromEntries(
        PAGE_LIST.map((p) => {
          const html = execFileSync('git', ['show', 'HEAD:' + p], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
          return [p, selectors(html)];
        }),
      );
    } catch {
      base = null;
    }
    if (!base) {
      note('SKIP 选择器差集（无 tests/css-baseline.json，且无 git HEAD 可对照）');
      return;
    }
    writeFileSync(BASELINE, JSON.stringify(base, null, 1) + '\n');
    note('已从 git HEAD 生成 tests/css-baseline.json 基线');
    return checkSelectors();
  }
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  for (const p of PAGE_LIST) {
    const gone = (base[p] || []).filter((s) => !current[p].includes(s));
    assert.strictEqual(gone.length, 0, `${p}: 选择器消失（整段替换 CSS 的典型症状）\n    - ` + gone.join('\n    - ') +
      '\n    若为有意删除：node tools/check_responsive.mjs --record');
  }
  pass('选择器集合未缩小 (' + PAGE_LIST.map((p) => p + ' ' + current[p].length).join(' / ') + ')');
}

// ══════════════════════════════════════════════════════════════
// A10 事实源：evidence.json.latest 是公开页数字的唯一来源
// ══════════════════════════════════════════════════════════════
function latestEvidence() {
  const e = JSON.parse(readFileSync(REPO + 'evidence.json', 'utf8'));
  return e.latest || (e.runs || [])[e.runs.length - 1] || {};
}

// 单位 → 事实源字段。正则必须带单位，否则会把「8 大星系 / 7 步 / L3」算成数据。
const METRICS = [
  { key: 'modules', from: 'capability', field: 'modules', unit: '个能力模块/个模块/节点/nodes', re: /([\d,]+)\s*(?:个能力模块|个模块|节点|modules?\b|nodes\b)/g },
  { key: 'edges', from: 'capability', field: 'edges', unit: '条依赖边/条真实依赖/边/links/edges', re: /([\d,]+)\s*(?:条依赖边|条真实依赖|边\b|links?\b|edges?\b)/g },
  { key: 'caps_entries', from: 'capability', field: 'caps_entries', unit: '项能力标注/标签/capability tags', re: /([\d,]+)\s*(?:项能力标注|项标注|标签|capability tags?\b)/g },
  // 「个…标签」是去重口径；只有部分页面写，缺席不阻断
  { key: 'caps_unique', from: 'capability', field: 'caps_unique', optional: true, unit: '个去重标签/unique tags', re: /([\d,]+)\s*(?:个(?:去重|唯一)?标签|unique tags?\b)/g },
  { key: 'gates', from: 'arch_audit', field: 'gates', unit: '道架构门/道门/gates', re: /([\d,]+)\s*(?:道架构门|道机器判据|道门|architecture gates?\b)/g },
];

// 页面上出现、但 evidence.json 里没有账的数字：只报告，不阻断（要升级成硬门得先入账）
const ADVISORY = [
  { key: 'crates', re: /([\d,]+)\s*(?:个\s*)?crates?\b/g },
  { key: 'tests', re: /([\d,]+)\s*(?:个测试函数|个测试|test functions?\b)/g },
];

const numbers = (s) => [...s.matchAll(/[\d,]+/g)].map((m) => Number(m[0].replace(/,/g, '')));

function checkNumbers(page, text) {
  const ev = latestEvidence();
  const src = {
    capability: ev.gates?.capability || {},
    arch_audit: ev.gates?.arch_audit || {},
  };
  const found = {};
  for (const m of METRICS) {
    const want = src[m.from]?.[m.field];
    const hits = [...text.matchAll(new RegExp(m.re.source, m.re.flags))].map((x) => Number(x[1].replace(/,/g, '')));
    if (want === undefined || want === null) {
      // 没跑：页面上不许出现具体数字来冒充（L5）
      assert.strictEqual(hits.length, 0, `${page}: evidence 缺席 ${m.key}，页面却写了数字 ` + JSON.stringify([...new Set(hits)]));
      continue;
    }
    if (m.optional && hits.length === 0) continue;
    assert.ok(hits.length > 0, `${page}: 页面上找不到 ${m.key}（${m.unit}）—— 数字锚点丢了，页面与证据脱钩`);
    const wrong = [...new Set(hits.filter((h) => h !== Number(want)))];
    assert.deepStrictEqual(wrong, [], `${page}: ${m.key} 与 evidence.json 不一致（应为 ${want}，页面出现 ` + JSON.stringify(wrong) + '）');
    found[m.key] = { want, hits: [...new Set(hits)].length };
  }
  for (const m of ADVISORY) {
    const hits = [...new Set([...text.matchAll(new RegExp(m.re.source, m.re.flags))].map((x) => Number(x[1].replace(/,/g, ''))))];
    if (hits.length) found[m.key] = { want: null, values: hits };
  }
  const advisory = Object.entries(found).filter(([, v]) => v.want === null).map(([k, v]) => k + '=' + JSON.stringify(v.values));
  if (advisory.length) note(page + ': 未入账数字（证据里没有，暂不阻断）: ' + advisory.join(' '));
  pass(page + ': 数字与 evidence.json.latest 一致 (' +
    Object.entries(found).filter(([, v]) => v.want !== null).map(([k, v]) => k + ' ' + v.want).join(' / ') + ')');
  return found;
}

// ══════════════════════════════════════════════════════════════
// A1–A6 / A8–A9 布局测量：在父页里读同源 iframe
// ══════════════════════════════════════════════════════════════
const measureScript = (clicks, activate, PAGE_KEY) => `
const CLICKS = ${JSON.stringify(clicks)};
const STICKY = ['.gal-pane', '.as'];
const out = [];
for (const f of [...document.querySelectorAll('iframe')]) {
  const d = f.contentDocument;
  if (!d || !d.documentElement) continue;
  const view = f.contentWindow;
  const de = d.documentElement;
  const clientW = de.clientWidth, clientH = f.clientHeight;
  const rect = (e) => e.getBoundingClientRect();
  const hasText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const isVisible = (e) => { const r = rect(e); const cs = view.getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const reachable = (e) => {              // 是否被滚动容器兜住（用户能读到）
    let p = e.parentElement;
    while (p && p !== d.body) {
      const cs = view.getComputedStyle(p);
      if (/auto|scroll/.test(cs.overflowX)) return true;
      if (/hidden|clip/.test(cs.overflowX)) return false;
      p = p.parentElement;
    }
    return false;
  };
  const clippedBy = (e) => {
    let p = e.parentElement;
    while (p && p !== d.body) {
      const cs = view.getComputedStyle(p);
      if (/auto|scroll/.test(cs.overflowX)) return 'scrollable';
      if (/hidden|clip/.test(cs.overflowX)) return 'hidden';
      p = p.parentElement;
    }
    return 'visible';
  };

  // 交互态：点开索引项（纯 CSS 收音机 / 星座标签），让详情与答案真的出现
  let clicked = [];
  if (${activate}) {
    for (const sel of CLICKS) {
      const el = d.querySelector(sel);
      if (!el) continue;
      try { el.click(); clicked.push(sel); } catch (err) { clicked.push(sel + '(throw)'); }
    }
  }
  const panels = [...d.querySelectorAll('.cst-panel,.detail-panel')].filter(isVisible)
    .map((e) => {
      const r = rect(e);
      const hit = d.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
      return { el: e.id ? '#' + e.id : '.' + String(e.className).split(' ')[0],
        top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height),
        fits: r.top >= -1 && r.bottom <= clientH + 1,
        painted: !!hit && e.contains(hit),          // 命中测试：被上层盖住/被祖先裁掉都是 false
        hit: hit ? (hit.id || String(hit.className).split(' ')[0] || hit.tagName) : null };
    });
  const answerCounts = ['.gal-pane .a', '.as .a'].map((sel) => [...d.querySelectorAll(sel)].filter(isVisible).length);
  const expected = ${JSON.stringify((PAGES[PAGE_KEY] || {}).expect || [])}.map((sel) => ({
    sel, count: [...d.querySelectorAll(sel)].filter(isVisible).length }));

  const all = [...d.querySelectorAll('body *')];
  const clippedText = all
    .filter((e) => { const r = rect(e); return r.width > 0 && r.right > clientW + 1 && hasText(e); })
    .filter((e) => !reachable(e))
    .map((e) => ({ el: e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''),
      right: Math.round(rect(e).right), text: e.textContent.trim().slice(0, 30), by: clippedBy(e) }));

  const smallText = all
    .filter((e) => isVisible(e) && hasText(e) && parseFloat(view.getComputedStyle(e).fontSize) < 11)
    .map((e) => ({ el: e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''),
      fs: view.getComputedStyle(e).fontSize, text: e.textContent.trim().slice(0, 24) }));

  const controls = [...d.querySelectorAll('a[href],button,input,select,summary,label[for],[role="button"]')];
  const smallControls = controls
    .filter((e) => { const r = rect(e); return r.width > 4 || r.height > 4; })          // 肉眼隐藏的 radio/checkbox 跳过
    .filter((e) => isVisible(e) && view.getComputedStyle(e).display !== 'inline')          // 正文里嵌的链接不算独立控件
    .filter((e) => rect(e).height < 44)
    .map((e) => ({ el: e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''),
      h: Math.round(rect(e).height), text: e.textContent.trim().slice(0, 20) }));

  let h1 = null;
  const h1el = d.querySelector('h1');
  if (h1el) {
    const cs = view.getComputedStyle(h1el);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
    h1 = { lines: Math.round(rect(h1el).height / lh), height: Math.round(rect(h1el).height) };
  }

  const sticky = STICKY.map((sel) => {
    const el = d.querySelector(sel);
    if (!el) return { sel, missing: true };
    const cs = view.getComputedStyle(el);
    const paneH = Math.round(rect(el).height);
    const top = parseFloat(cs.top) || 0;
    const paneTopDoc = Math.round(rect(el).top + de.scrollTop);
    const parentBottomDoc = Math.round(rect(el.parentElement).bottom + de.scrollTop);
    return { sel, position: cs.position, paneH, top,
      travel: cs.position === 'sticky' ? Math.round(parentBottomDoc - paneH - top - (paneTopDoc - top)) : null,
      fits: top + paneH <= clientH + 1 };
  });

  const brokenImgs = [...d.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src'));

  // 首屏构图：hero 不与星云画布叠放，且主体在首屏露头（L4：叠放必然在某宽度撞字）
  const hero = d.querySelector('.hero-sec'), gv = d.querySelector('.galaxy-viewport');
  const heroGeo = hero && gv ? {
    heroBottom: Math.round(rect(hero).bottom + de.scrollTop),
    galTop: Math.round(rect(gv).top + de.scrollTop),
    galInFirstScreen: rect(gv).top < clientH,
  } : null;

  out.push({ w: clientW, h: clientH, scrollW: de.scrollWidth, docH: de.scrollHeight,
    text: d.body.innerText, clicked, panels, answerCounts, expected,
    clippedText, smallText, smallControls, h1, sticky, brokenImgs, heroGeo });
}
return JSON.stringify(out);
`;

async function main() {
  checkSelectors();

  if (!chromePath()) {
    note('SKIP 布局断言（未找到 Chrome/Chromium）');
    console.log('\ncheck_responsive.mjs: ' + passes + ' passes');
    return;
  }

  if (SHOTS) mkdirSync(SHOTS, { recursive: true });

  const enabled = process.env.NT_PAGE ? [process.env.NT_PAGE] : PAGE_LIST;
  const srv = await serve(REPO);
  const browser = await launch();
  try {
    for (const page of enabled) {
      const cfg = PAGES[page];
      if (!cfg) note(page + ': 没有交互剧本（A9 跳过）—— 新页面必须先在 PAGES 里声明 clicks/expect');
      // 缓存穿透：同一会话里反复打开同一页，Chrome 可能给旧 HTML（假绿/假红都遇到过）
      const bust = '?nt=' + Date.now();
      const frames = WIDTHS.map(([w, h], i) => `<iframe id="f${i}" src="/${page}${bust}" width="${w}" height="${h}"></iframe>`).join('');
      const probe = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#111}
        body{display:flex;gap:8px}iframe{flex:none;border:0;display:block}</style>${frames}`;
      srv.virtual(PROBE, probe);

      for (const activate of [false, true]) {
        // 交互态必须从静态态开局：重新加载探针，避免上一态的点击残留
        await browser.page.goto(srv.url + PROBE + '?' + page + (activate ? '&active=1' : ''));
        await new Promise((r) => setTimeout(r, activate ? 900 : 800));

        if (SHOTS && !activate) {
          for (const [w, h] of WIDTHS) {
            await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
            writeFileSync(`${SHOTS}/${page.replace('.html', '')}-static-${w}.png`, await browser.page.screenshot());
          }
          await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false });
          await browser.page.goto(srv.url + PROBE + '?' + page);
          await new Promise((r) => setTimeout(r, 800));
        }

        const data = JSON.parse(await browser.page.evaluate(measureScript(cfg.clicks, activate, page)));
        assert.strictEqual(data.length, WIDTHS.length, page + ': 探针 iframe 数量不符（' + data.length + '）');

        for (const d of data) {
          const state = activate ? '交互态' : '静态';
          const tag = page + ' ' + state + ' @' + d.w + '×' + d.h;
          assert.strictEqual(d.scrollW, d.w, tag + ' 页面级横向溢出: scrollWidth ' + d.scrollW + ' > ' + d.w);
          assert.deepStrictEqual(d.clippedText, [], tag + ' 文本被裁切（非滚动容器内）: ' + JSON.stringify(d.clippedText));
          assert.deepStrictEqual(d.smallText, [], tag + ' 文本 < 11px: ' + JSON.stringify(d.smallText));
          assert.deepStrictEqual(d.smallControls, [], tag + ' 控件高度 < 44px: ' + JSON.stringify(d.smallControls));
          assert.deepStrictEqual(d.brokenImgs, [], tag + ' 图片加载失败: ' + JSON.stringify(d.brokenImgs));
          if (d.h1) assert.ok(d.h1.lines <= 2, tag + ' 标题 ' + d.h1.lines + ' 行（要求 ≤2）');
          if (d.heroGeo) {
            assert.ok(d.heroGeo.heroBottom <= d.heroGeo.galTop, tag + ' hero 与星云画布叠放: hero 底 ' + d.heroGeo.heroBottom + ' > 画布顶 ' + d.heroGeo.galTop);
            assert.ok(d.heroGeo.galInFirstScreen, tag + ' 星云画布不在首屏内（主体要露头）: 画布顶 ' + d.heroGeo.galTop + ' ≥ 视口高 ' + d.h);
          }
          for (const s of d.sticky) {
            if (s.missing || s.position !== 'sticky') continue; // 窄宽度下有意退回 static
            assert.ok(s.travel > 0, tag + ' ' + s.sel + ' sticky 贴附行程 ' + s.travel + 'px（<=0 意味着永远不吸附）');
            assert.ok(s.fits, tag + ' ' + s.sel + ' 吸附后高 ' + (s.top + s.paneH) + 'px 超出视口 ' + d.h);
          }
          for (const p of d.panels) {
            assert.ok(p.fits, tag + ' 面板 ' + p.el + ' 超出视口: top ' + p.top + ' / bottom ' + p.bottom + ' 视口高 ' + d.h);
          }
          if (activate) {
            const missing = d.expected.filter((e) => e.count === 0).map((e) => e.sel);
            assert.deepStrictEqual(missing, [], tag + ' 点了索引项却没出现期望的详情/答案（clicks: ' +
              JSON.stringify(d.clicked) + '，缺 ' + JSON.stringify(missing) + '）');
            const hidden = d.panels.filter((p) => !p.painted).map((p) => p.el + '(命中 ' + p.hit + ')');
            assert.deepStrictEqual(hidden, [], tag + ' 面板在视口内却看不见（被上层盖住/被祖先裁掉）: ' + JSON.stringify(hidden));
          }
          const st = d.sticky.filter((s) => s.position === 'sticky').map((s) => s.sel + ' ' + s.travel + 'px').join(' ');
          pass(tag + ' 无溢出 / 无 <11px / 控件 ≥44px / 标题 ' + (d.h1 ? d.h1.lines : '—') + ' 行' +
            (st ? ' / sticky ' + st : '') + (activate ? ' / 面板 ' + d.panels.map((p) => p.el).join(',') + ' + 答案 ' + d.answerCounts.join('/') : ''));
        }

        if (activate && SHOTS) {
          for (const [w, h] of WIDTHS) {
            await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
            writeFileSync(`${SHOTS}/${page.replace('.html', '')}-active-${w}.png`, await browser.page.screenshot());
          }
          await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false });
        }

        // 数字一致性用静态态文本即可（交互不改数字）
        if (!activate) {
          for (const d of data) checkNumbers(page, d.text);
        }
      }
    }
  } finally {
    await browser.close();
    await srv.close();
  }

  console.log('\ncheck_responsive.mjs: ' + passes + ' passes');
}

main().catch((e) => {
  console.error('\ncheck_responsive.mjs: FAIL\n' + (e.message || e));
  process.exit(1);
});
