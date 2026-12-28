// Rasterises public/icons/icon.svg to the PNG sizes the manifest and iOS want.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../public/icons'), svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
// a maskable icon may lose its outer 20 percent, so the art sits inside a wider field
const mask = svg.replace('viewBox="0 0 512 512">', 'viewBox="-64 -64 640 640"><rect x="-64" y="-64" width="640" height="640" fill="#0f2f38"/><path d="M-64 576V414L2 350v164h508V334l66 64v178Z" fill="#f3f7f6"/>').replace('</svg>', '<path d="M-64 508H46v70H-64ZM104 508h476v70H104Z" fill="#f3f7f6"/><path d="M46 511h58l-22 66H8Z" fill="#0f2f38"/></svg>');
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  for (const [name, size, src] of [['icon-180', 180, svg], ['icon-192', 192, svg], ['icon-512', 512, svg], ['mask-512', 512, mask]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${src}`);
    await p.screenshot({ path: path.join(dir, name + '.png') });
  }
  await b.close();
})();
