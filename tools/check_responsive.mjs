// 响应式回归门：把 LESSONS-2026-12-02 里「目视抓到、DOM 没抓到」的三类缺陷固化成断言。
//
//   A1 页面级横向溢出（scrollWidth > clientWidth）
//   A2 文本被 overflow:hidden 裁掉（不是滚动可达的代码块，是真被切）
//   A3 任何可见文本 < 11px
//   A4 独立控件高度 < 44px（隐藏 radio / 行内嵌链接不算独立控件）
//   A5 首屏标题在所有宽度 ≤ 2 行
//   A6 两处 sticky（能力详情、FAQ 答案）：贴附行程 > 0，且吸附后整体在视口内
//   A7 CSS 选择器集合不缩小（整段替换 CSS 会连带删规则，npm test 别的不红）
//
// 用法：
//   node tools/check_responsive.mjs            # 跑全部断言
//   node tools/check_responsive.mjs --record   # 有意删规则后，重录选择器基线
//   node tools/check_responsive.mjs --widths 390,768,1280
//
// 宽度用同源 iframe 定宽（headless 的 --window-size 不改布局视口，见 L2），
// 所以父窗口给到 1600 宽，子文档拿到的是真实布局宽度。

import assert from 'node:assert';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { serve, launch, chromePath } from '../tests/cdp.mjs';
import { REPO } from '../tests/lib.mjs';

const args = process.argv.slice(2);
const RECORD = args.includes('--record');
const widthArg = args[args.indexOf('--widths') + 1];
const WIDTHS = widthArg && args.includes('--widths')
  ? widthArg.split(',').map(Number).map((w) => [w, w < 500 ? 844 : w < 900 ? 1024 : 900])
  : [[390, 844], [768, 1024], [1280, 900]];

const PAGES = ['index.html', 'starmap.html'];
const BASELINE = REPO + 'tests/css-baseline.json';
const PROBE = '/__nt_probe.html';

let passes = 0;
const pass = (msg) => {
  passes++;
  console.log('  PASS ' + msg);
};

// ── 选择器提取（与交接文档里的正则一致：只认行首的类/ID 选择器） ──
function styleText(html) {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
}
function selectors(html) {
  const css = styleText(html);
  return [...new Set([...css.matchAll(/^\s*([.#][^{@\n]{0,70}?)\s*\{/gm)].map((m) => m[1].trim()))].sort();
}

function checkSelectors() {
  const current = Object.fromEntries(PAGES.map((p) => [p, selectors(readFileSync(REPO + p, 'utf8'))]));
  if (RECORD) {
    writeFileSync(BASELINE, JSON.stringify(current, null, 1) + '\n');
    pass('选择器基线已重录 (tests/css-baseline.json): ' + PAGES.map((p) => p + '=' + current[p].length).join(' '));
    return;
  }
  if (!existsSync(BASELINE)) {
    let base = null;
    try {
      base = Object.fromEntries(
        PAGES.map((p) => {
          const html = execFileSync('git', ['show', 'HEAD:' + p], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
          return [p, selectors(html)];
        }),
      );
    } catch {
      base = null;
    }
    if (!base) {
      console.log('  SKIP 选择器差集（无 tests/css-baseline.json，且无 git HEAD 可对照）');
      return;
    }
    writeFileSync(BASELINE, JSON.stringify(base, null, 1) + '\n');
    console.log('  (已从 git HEAD 生成 tests/css-baseline.json 基线)');
    return checkSelectors();
  }
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  for (const p of PAGES) {
    const gone = (base[p] || []).filter((s) => !current[p].includes(s));
    assert.strictEqual(gone.length, 0, `${p}: 选择器消失（整段替换 CSS 的典型症状）\n    - ` + gone.join('\n    - ') +
      '\n    若为有意删除：node tools/check_responsive.mjs --record');
  }
  pass('选择器集合未缩小 (' + PAGES.map((p) => p + ' ' + current[p].length).join(' / ') + ')');
}

// ── 页面内测量（在父页面里读同源 iframe） ──
const MEASURE = `
const STICKY = ['.gal-pane', '.as'];
const out = [];
for (const f of [...document.querySelectorAll('iframe')]) {
  const d = f.contentDocument;
  if (!d || !d.documentElement) continue;
  const view = f.contentWindow;
  const de = d.documentElement;
  const clientW = de.clientWidth, clientH = f.clientHeight;
  const hasText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());

  // 祖先链表上的水平溢出处理方式
  const overflowX = (e) => { const s = view.getComputedStyle(e); return [s.overflowX, s.overflow].join(' '); };
  const reachable = (e) => {           // 是否被滚动容器兜住（用户能读到）
    let p = e.parentElement;
    while (p && p !== d.body) {
      if (/auto|scroll/.test(overflowX(p))) return true;
      p = p.parentElement;
    }
    return false;
  };

  const all = [...d.querySelectorAll('body *')];
  const rect = (e) => e.getBoundingClientRect();

  const clippedText = all
    .filter((e) => { const r = rect(e); return r.width > 0 && r.right > clientW + 1 && hasText(e); })
    .filter((e) => !reachable(e))
    .map((e) => ({ el: e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''), right: Math.round(rect(e).right), text: e.textContent.trim().slice(0, 30) }));

  const smallText = all
    .filter((e) => rect(e).width > 0 && hasText(e) && parseFloat(view.getComputedStyle(e).fontSize) < 11)
    .map((e) => ({ el: e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''), fs: view.getComputedStyle(e).fontSize, text: e.textContent.trim().slice(0, 24) }));

  const controls = [...d.querySelectorAll('a[href],button,input,select,summary,label[for],[role="button"]')];
  const smallControls = controls
    .filter((e) => { const r = rect(e); return r.width > 4 || r.height > 4; })          // 肉眼隐藏的 radio/checkbox 跳过
    .filter((e) => view.getComputedStyle(e).display !== 'inline')                        // 正文里嵌的链接不算独立控件
    .filter((e) => { const r = rect(e); return r.width > 0 && r.height > 0 && r.height < 44; })
    .map((e) => ({ el: e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''), h: Math.round(rect(e).height), text: e.textContent.trim().slice(0, 20) }));

  // 首屏标题行数
  let h1 = null;
  const h1el = d.querySelector('h1');
  if (h1el) {
    const cs = view.getComputedStyle(h1el);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
    h1 = { lines: Math.round(rect(h1el).height / lh), height: Math.round(rect(h1el).height), lh: Math.round(lh) };
  }

  // sticky：吸附行程与吸附后是否整体在视口内
  const sticky = STICKY.map((sel) => {
    const el = d.querySelector(sel);
    if (!el) return { sel, missing: true };
    const cs = view.getComputedStyle(el);
    const paneH = Math.round(rect(el).height);
    const top = parseFloat(cs.top) || 0;
    const paneTopDoc = Math.round(rect(el).top + d.documentElement.scrollTop);
    const parent = el.parentElement;
    const parentBottomDoc = Math.round(rect(parent).bottom + d.documentElement.scrollTop);
    return {
      sel,
      position: cs.position,
      paneH,
      top,
      travel: cs.position === 'sticky' ? Math.round(parentBottomDoc - paneH - top - (paneTopDoc - top)) : null,
      fits: top + paneH <= clientH + 1,
    };
  });

  const brokenImgs = [...d.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src'));

  // 首屏构图：hero 不与星云画布叠放，且主体在首屏露头（L4：叠放必然在某宽度撞字）
  const hero = d.querySelector('.hero-sec'), gv = d.querySelector('.galaxy-viewport');
  const heroGeo = hero && gv ? {
    heroBottom: Math.round(rect(hero).bottom + de.scrollTop),
    galTop: Math.round(rect(gv).top + de.scrollTop),
    galInFirstScreen: rect(gv).top < clientH,
  } : null;

  out.push({
    w: clientW, h: clientH,
    scrollW: de.scrollWidth, scrollH: de.scrollHeight,
    clippedText, smallText, smallControls, h1, sticky, brokenImgs, heroGeo,
  });
}
return JSON.stringify(out);
`;

async function main() {
  checkSelectors();

  if (!chromePath()) {
    console.log('  SKIP 布局断言（未找到 Chrome/Chromium）');
    console.log('\ncheck_responsive.mjs: ' + passes + ' passes');
    return;
  }

  // 每个公开页都过一遍；NT_PAGE 可只跑一个
  const loginPages = process.env.NT_PAGE ? [process.env.NT_PAGE] : PAGES;
  const srv = await serve(REPO);
  const browser = await launch();
  let first = true;
  try {
    for (const page of loginPages) {
      const frames = WIDTHS.map(([w, h], i) => `<iframe id="f${i}" src="/${page}" width="${w}" height="${h}"></iframe>`).join('');
      srv.virtual(PROBE, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#111}
        body{display:flex;gap:8px}iframe{flex:none;border:0;display:block}</style>` + frames);
      await browser.page.goto(srv.url + PROBE + (first ? '' : '?' + page));
      first = false;
      await new Promise((r) => setTimeout(r, 800)); // 字体 / 首帧动画 / 3D 首屏稳定
      const data = JSON.parse(await browser.page.evaluate(MEASURE));
      assert.strictEqual(data.length, WIDTHS.length, page + ': 探针 iframe 数量不符（' + data.length + '）');
      for (const d of data) {
        const tag = page + ' @' + d.w + '×' + d.h;
        assert.strictEqual(d.scrollW, d.w, tag + ' 页面级横向溢出: scrollWidth ' + d.scrollW + ' > ' + d.w);
        assert.deepStrictEqual(d.clippedText, [], tag + ' 文本被裁切（非滚动容器内）: ' + JSON.stringify(d.clippedText));
        assert.deepStrictEqual(d.smallText, [], tag + ' 文本 < 11px: ' + JSON.stringify(d.smallText));
        assert.deepStrictEqual(d.smallControls, [], tag + ' 控件高度 < 44px: ' + JSON.stringify(d.smallControls));
        assert.deepStrictEqual(d.brokenImgs, [], tag + ' 图片加载失败: ' + JSON.stringify(d.brokenImgs));
        if (d.heroGeo) {
          assert.ok(d.heroGeo.heroBottom <= d.heroGeo.galTop, tag + ' hero 与星云画布叠放: hero 底 ' + d.heroGeo.heroBottom + ' > 画布顶 ' + d.heroGeo.galTop);
          assert.ok(d.heroGeo.galInFirstScreen, tag + ' 星云画布不在首屏内（主体要露头）: 画布顶 ' + d.heroGeo.galTop + ' ≥ 视口高 ' + d.h);
        }
        if (d.h1) assert.ok(d.h1.lines <= 2, tag + ' 标题 ' + d.h1.lines + ' 行（要求 ≤2）');
        for (const s of d.sticky) {
          if (s.missing || s.position !== 'sticky') continue; // 窄宽度下有意退回 static
          assert.ok(s.travel > 0, tag + ' ' + s.sel + ' sticky 贴附行程 ' + s.travel + 'px（<=0 意味着永远不吸附）');
          assert.ok(s.fits, tag + ' ' + s.sel + ' 吸附后高 ' + (s.top + s.paneH) + 'px 超出视口 ' + d.w + '×' + d.h);
        }
        const st = d.sticky.filter((s) => s.position === 'sticky').map((s) => s.sel + ' ' + s.travel + 'px').join(' ');
        pass(tag + ' 无溢出 / 无 <11px 文本 / 控件 ≥44px / 标题 ' + (d.h1 ? d.h1.lines : '—') + ' 行 / sticky ' + (st || '—'));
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
