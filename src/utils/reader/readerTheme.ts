import { getIframeDoc } from "./docUtil";

/**
 * 阅读页配色：护眼（默认）与夜间。
 *
 * 两层处理：
 *  1) 正文是 HTML 文字（EPUB/TXT）—— 直接改 iframe 的 background/color（沿用原方案）。
 *  2) PDF / 漫画扫描页是画在 <canvas>/<img> 上的像素，白底是像素本身，
 *     改背景色透不过来。这里给 canvas/img 套一个 SVG feColorMatrix 滤镜做像素级映射：
 *       护眼：白 -> 淡绿 #e9f0e7，黑 -> 黑（sRGB 下按通道等比缩放）
 *       夜间：白 -> 深底，黑 -> 浅字（反相映射）
 *     这正是 WPS 护眼/夜间对扫描件和 PDF 的做法。滤镜只作用于图片元素，
 *     不会把 EPUB 的正文文字反色反错。
 *
 * PDF/漫画每页是独立 iframe 且翻页时动态创建，所以用 MutationObserver
 * 监听 #page-area，新 iframe 加载后自动注入，切换主题时再整体刷新一次。
 */
export type ReaderTheme = "eye" | "night";

const STORAGE_KEY = "sj_reader_theme";

export const READER_THEMES: Record<
  ReaderTheme,
  { name: string; bg: string; fg: string; link: string }
> = {
  eye: {
    name: "护眼",
    bg: "#e9f0e7",
    fg: "#2c352e",
    link: "#7a5a33",
  },
  night: {
    name: "夜间",
    bg: "#1c1f22",
    fg: "#c7ccd2",
    link: "#7fa8d8",
  },
};

/** 页面“纸张”颜色矩阵（sRGB，避免 linearRGB 造成偏色） */
const FILTER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" id="sj-paper-filters"
     style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">
  <defs>
    <filter id="sj-eye-filter" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="
        0.9137 0 0 0 0
        0 0.9412 0 0 0
        0 0 0.9059 0 0
        0 0 0 1 0"/>
    </filter>
    <filter id="sj-night-filter" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="
        -0.670 0 0 0 0.780
        0 -0.678 0 0 0.800
        0 0 -0.691 0 0.824
        0 0 0 1 0"/>
    </filter>
  </defs>
</svg>`;

export function getReaderTheme(): ReaderTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "night" ? "night" : "eye";
  } catch (e) {
    return "eye";
  }
}

export function setReaderTheme(theme: ReaderTheme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch (e) {
    // localStorage 不可用时只影响持久化
  }
  applyReaderTheme(theme);
}

/** 把配色 + 纸张滤镜注入到一个 iframe 文档里（幂等） */
function injectIntoDoc(doc: Document | null | undefined, theme: ReaderTheme) {
  if (!doc || !doc.head || !doc.body) return;
  const t = READER_THEMES[theme];

  // 1) 文字正文配色
  let style = doc.getElementById("sj-reader-theme") as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement("style");
    style.id = "sj-reader-theme";
    doc.head.appendChild(style);
  }
  const css = `html,body{background:${t.bg}!important;color:${t.fg}!important;}
a,a:visited{color:${t.link}!important;}
::selection{background:${theme === "night" ? "#3d4a5c" : "#cfe0c8"};}`;
  if (style.textContent !== css) style.textContent = css;

  // 2) SVG 滤镜定义（每个 iframe 是独立文档，需各自放一份）
  if (!doc.getElementById("sj-paper-filters")) {
    const box = doc.createElement("div");
    box.style.cssText =
      "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
    box.innerHTML = FILTER_SVG;
    doc.body.appendChild(box);
  }

  // 3) 只给纸张像素（PDF canvas / 漫画 img）套滤镜
  let paper = doc.getElementById("sj-paper-filter") as HTMLStyleElement | null;
  if (!paper) {
    paper = doc.createElement("style");
    paper.id = "sj-paper-filter";
    doc.head.appendChild(paper);
  }
  const filterId = theme === "night" ? "sj-night-filter" : "sj-eye-filter";
  const paperCss = `canvas,img{filter:url(#${filterId})!important;}`;
  if (paper.textContent !== paperCss) paper.textContent = paperCss;
}

function hookFrame(frame: HTMLIFrameElement) {
  if ((frame as any).__sjHooked) return;
  (frame as any).__sjHooked = true;
  const run = () => {
    try {
      injectIntoDoc(frame.contentDocument, getReaderTheme());
    } catch (e) {
      // 跨域文档无法访问，忽略
    }
  };
  frame.addEventListener("load", run);
  run();
}

function scanFrames(theme: ReaderTheme) {
  const area = document.getElementById("page-area");
  if (!area) return;
  const frames = area.getElementsByTagName("iframe");
  for (let i = 0; i < frames.length; i++) {
    hookFrame(frames[i]);
    try {
      injectIntoDoc(frames[i].contentDocument, theme);
    } catch (e) {
      /* ignore */
    }
  }
}

let observer: MutationObserver | null = null;
function ensureObserver() {
  if (observer) return;
  observer = new MutationObserver(() => scanFrames(getReaderTheme()));
  const target =
    document.getElementById("page-area") || document.body || document.documentElement;
  observer.observe(target, { childList: true, subtree: true });
}

/**
 * 把主题落到 DOM：
 *  1) body 上打标记，design-refresh.css 据此覆盖 .viewer 与底板（见 design-refresh.css）
 *  2) 每个 iframe 文档单独注入正文配色 + 纸张滤镜（含动态新建的页）
 */
export function applyReaderTheme(theme: ReaderTheme = getReaderTheme()) {
  const t = READER_THEMES[theme];
  document.body.setAttribute("data-sj-theme", theme);
  document.documentElement.style.setProperty("--sj-reader-bg", t.bg);
  document.documentElement.style.setProperty("--sj-reader-fg", t.fg);

  // 兼容旧路径：首个 iframe（EPUB 单页模式）
  const doc = getIframeDoc();
  if (doc) injectIntoDoc(doc, theme);

  // 覆盖所有 iframe（PDF/漫画滚动模式每页一个，且动态创建）
  scanFrames(theme);
  ensureObserver();
}
