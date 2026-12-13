#!/usr/bin/env node
/**
 * Side-by-side render comparison of two versions of the game (development tool).
 *
 * Each side is either a git ref (rendered in a temporary detached worktree of --repo, so
 * nobody's working tree is touched) or a folder that already holds views.json renders.
 * Rendering copies this branch's tests/audit-views.test.ts and its software rasteriser
 * (tests/support/scene-raster.ts, null-scene.ts) into the temporary worktree, so both
 * sides are drawn by the same rasteriser at the same camera spots. Output: one
 * "left | right" PNG per view with a label bar, plus index.html with the facts.
 *
 *   node scripts/compare-renders.mjs --left 8c6f1ec --right HEAD --out artifacts/temp/compare \
 *     [--left-label original] [--right-label patched] [--chainages 1200,24700] [--repo .] \
 *     [--world assets/geodata/hope-drive/world]
 *   node scripts/compare-renders.mjs --render 8c6f1ec --out audit/original   (renders only)
 *
 * The pictures are a geometry and flat-colour check (no shaders, textures or shadows).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url)), harnessRoot = resolve(here, '..');

export function parseArgs(argv) {
  const args = { repo: '.', out: 'artifacts/temp/compare-renders', world: 'assets/geodata/hope-drive/world', chainages: '1200,3700,24700,31000,45500,60000,90000,120000,150000,165000,171000', overhead: '35' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) throw new Error(`Unexpected argument ${key}`);
    const name = key.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const value = argv[++i];
    if (value === undefined) throw new Error(`Missing value for ${key}`);
    args[name] = value;
  }
  if (!args.render && (!args.left || !args.right)) throw new Error('Give --left and --right (a git ref or a folder of renders), or --render <ref> to only render');
  return args;
}

// ---- PNG -------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Decode an 8-bit RGB or RGBA, non-interlaced PNG to RGB. */
export function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG');
  let offset = 8, width = 0, height = 0, type = 0; const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset), kind = buffer.toString('ascii', offset + 4, offset + 8), data = buffer.subarray(offset + 8, offset + 8 + length);
    if (kind === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); type = data[9]; if (data[8] !== 8 || data[12] !== 0 || (type !== 2 && type !== 6)) throw new Error('Unsupported PNG'); }
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    offset += 12 + length;
  }
  const bpp = type === 6 ? 4 : 3, stride = width * bpp, raw = inflateSync(Buffer.concat(idat)), pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0, b = y > 0 ? pixels[(y - 1) * stride + x] : 0, c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a; else if (filter === 2) v += b; else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      pixels[y * stride + x] = v & 255;
    }
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = pixels[i * bpp + k];
  return { width, height, rgb };
}

export function encodePng({ width, height, rgb }) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, 'ascii'), data]), out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- Labels: Pillow's built-in bitmap font, rows as bit masks (12 rows per glyph) ----
const FONT = {"A":[6,0,0,0,15,14,10,31,27,59,0,0,0],"B":[6,0,0,0,15,27,15,27,27,15,0,0,0],"C":[6,0,0,0,30,27,3,3,27,14,0,0,0],"D":[6,0,0,0,15,27,27,27,27,15,0,0,0],"E":[6,0,0,0,31,3,15,3,27,31,0,0,0],"F":[6,0,0,0,31,3,15,3,3,7,0,0,0],"G":[6,0,0,0,14,27,3,31,27,30,0,0,0],"H":[6,0,0,0,59,27,31,27,27,59,0,0,0],"I":[6,0,0,0,15,6,6,6,6,15,0,0,0],"J":[6,0,0,0,30,12,12,13,13,7,0,0,0],"K":[6,0,0,0,27,11,7,15,27,55,0,0,0],"L":[6,0,0,0,7,3,3,3,27,31,0,0,0],"M":[6,0,0,0,17,27,27,31,21,21,0,0,0],"N":[6,0,0,0,59,23,23,27,27,19,0,0,0],"O":[6,0,0,0,14,27,27,27,27,14,0,0,0],"P":[6,0,0,0,15,27,27,15,3,7,0,0,0],"Q":[6,0,0,0,14,27,27,27,27,14,24,0,0],"R":[6,0,0,0,15,27,27,15,27,55,0,0,0],"S":[6,0,0,0,30,19,15,28,25,15,0,0,0],"T":[6,0,0,0,31,22,6,6,6,15,0,0,0],"U":[6,0,0,0,59,27,27,27,27,14,0,0,0],"V":[6,0,0,0,59,27,10,14,14,4,0,0,0],"W":[6,0,0,0,53,21,21,31,14,10,0,0,0],"X":[6,0,0,0,51,30,12,12,30,51,0,0,0],"Y":[6,0,0,0,51,51,30,12,12,30,0,0,0],"Z":[6,0,0,0,31,27,12,6,27,31,0,0,0],"a":[6,0,0,0,0,14,27,30,27,63,0,0,0],"b":[6,0,0,3,3,15,27,27,27,15,0,0,0],"c":[6,0,0,0,0,14,27,3,27,14,0,0,0],"d":[6,0,0,28,24,30,27,27,27,62,0,0,0],"e":[6,0,0,0,0,14,27,31,3,30,0,0,0],"f":[6,0,0,28,6,31,6,6,6,31,0,0,0],"g":[6,0,0,0,0,54,27,27,27,30,24,15,0],"h":[6,0,0,3,3,15,27,27,27,27,0,0,0],"i":[6,0,0,12,0,15,12,12,12,63,0,0,0],"j":[6,0,0,12,0,15,12,12,12,12,12,7,0],"k":[6,0,0,3,3,27,15,7,15,59,0,0,0],"l":[6,0,0,15,12,12,12,12,12,63,0,0,0],"m":[6,0,0,0,0,15,31,21,21,21,0,0,0],"n":[6,0,0,0,0,13,27,27,27,27,0,0,0],"o":[6,0,0,0,0,14,27,27,27,14,0,0,0],"p":[6,0,0,0,0,15,27,27,27,15,3,7,0],"q":[6,0,0,0,0,54,27,27,27,30,24,60,0],"r":[6,0,0,0,0,59,46,6,6,15,0,0,0],"s":[6,0,0,0,0,30,7,30,56,31,0,0,0],"t":[6,0,0,6,6,31,6,6,54,28,0,0,0],"u":[6,0,0,0,0,27,27,27,27,62,0,0,0],"v":[6,0,0,0,0,27,27,14,14,4,0,0,0],"w":[6,0,0,0,0,53,21,31,30,10,0,0,0],"x":[6,0,0,0,0,55,30,12,30,59,0,0,0],"y":[6,0,0,0,0,59,27,27,10,14,6,3,0],"z":[6,0,0,0,0,31,13,6,27,31,0,0,0],"0":[6,0,0,14,27,27,27,27,27,14,0,0,0],"1":[6,0,0,12,15,12,12,12,12,63,0,0,0],"2":[6,0,0,14,27,24,12,6,27,31,0,0,0],"3":[6,0,0,14,27,24,14,24,27,14,0,0,0],"4":[6,0,0,24,28,26,27,63,24,24,0,0,0],"5":[6,0,0,31,3,15,27,24,25,15,0,0,0],"6":[6,0,0,14,27,3,15,27,27,14,0,0,0],"7":[6,0,0,31,27,24,12,12,6,6,0,0,0],"8":[6,0,0,14,27,27,14,27,27,14,0,0,0],"9":[6,0,0,14,27,27,30,24,27,14,0,0,0]," ":[6,0,0,0,0,0,0,0,0,0,0,0,0],".":[6,0,0,0,0,0,0,0,0,6,0,0,0],":":[6,0,0,0,0,0,6,0,0,6,0,0,0],"-":[6,0,0,0,0,0,31,0,0,0,0,0,0],"|":[6,0,0,0,4,4,4,4,4,4,4,0,0],"(":[6,0,0,8,4,6,6,6,6,4,8,0,0],")":[6,0,0,2,4,12,12,12,12,4,2,0,0],"/":[6,0,0,16,16,8,8,4,4,2,2,0,0],"_":[6,0,0,0,0,0,0,0,0,0,0,63,0],",":[6,0,0,0,0,0,0,0,0,12,4,2,0],"+":[6,0,0,0,4,4,31,4,4,0,0,0,0],"%":[6,0,0,7,21,15,4,30,21,28,0,0,0],"=":[6,0,0,0,0,15,0,15,0,0,0,0,0],"<":[6,0,0,0,12,6,3,6,12,0,0,0,0],">":[6,0,0,0,6,12,24,12,6,0,0,0,0]};
function drawText(image, text, x0, y0, scale, colour) {
  let x = x0;
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[ch.toUpperCase()] ?? FONT[' '];
    const [w, ...rows] = glyph;
    rows.forEach((bits, row) => { for (let col = 0; col < w; col++) if (bits & (1 << col)) for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const px = x + col * scale + dx, py = y0 + row * scale + dy;
      if (px >= 0 && py >= 0 && px < image.width && py < image.height) image.rgb.set(colour, (py * image.width + px) * 3);
    } });
    x += w * scale;
  }
}

/** "left | right" with a label bar over each half; returns the image and the share of pixels that differ. */
export function sideBySide(left, right, leftLabel, rightLabel, caption = '') {
  const bar = 30, gap = 6, width = left.width + gap + right.width, height = Math.max(left.height, right.height) + bar;
  const image = { width, height, rgb: new Uint8Array(width * height * 3).fill(24) };
  const blit = (src, ox) => { for (let y = 0; y < src.height; y++) image.rgb.set(src.rgb.subarray(y * src.width * 3, (y + 1) * src.width * 3), ((y + bar) * width + ox) * 3); };
  blit(left, 0); blit(right, left.width + gap);
  drawText(image, leftLabel, 10, 3, 2, [255, 214, 120]);
  drawText(image, rightLabel, left.width + gap + 10, 3, 2, [140, 220, 255]);
  if (caption) drawText(image, caption, left.width - 10 - caption.length * 12, 3, 2, [230, 230, 230]);
  let changed = 0;
  if (left.width === right.width && left.height === right.height) for (let i = 0; i < left.width * left.height; i++) {
    const k = i * 3; if (Math.abs(left.rgb[k] - right.rgb[k]) + Math.abs(left.rgb[k + 1] - right.rgb[k + 1]) + Math.abs(left.rgb[k + 2] - right.rgb[k + 2]) > 24) changed++;
  }
  return { image, changedShare: changed / (left.width * left.height) };
}

// ---- Rendering -------------------------------------------------------------------
function git(repo, ...args) { return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim(); }

/** Render one git ref with this branch's harness in a throwaway worktree; returns the renders folder. */
export function renderRef(repo, ref, out, options) {
  const commit = git(repo, 'rev-parse', '--verify', `${ref}^{commit}`), tree = join(tmpdir(), `tcr-compare-${commit.slice(0, 12)}-${process.pid}`);
  rmSync(tree, { recursive: true, force: true });
  git(repo, 'worktree', 'add', '--detach', tree, commit);
  try {
    const modules = resolve(repo, 'node_modules');
    if (!existsSync(join(tree, 'node_modules'))) symlinkSync(existsSync(modules) ? modules : resolve(harnessRoot, 'node_modules'), join(tree, 'node_modules'));
    const target = join(tree, 'tests', 'zz-audit');
    mkdirSync(target, { recursive: true });
    const views = readFileSync(join(harnessRoot, 'tests', 'audit-views.test.ts'), 'utf8').replaceAll("'../src/", "'../../src/").replaceAll("'./support/", "'./");
    writeFileSync(join(target, 'views.test.ts'), views);
    for (const file of ['scene-raster.ts', 'null-scene.ts']) cpSync(join(harnessRoot, 'tests', 'support', file), join(target, file));
    mkdirSync(out, { recursive: true });
    execFileSync(process.execPath, [join(tree, 'node_modules', 'vitest', 'vitest.mjs'), 'run', 'tests/zz-audit/views.test.ts'], {
      cwd: tree, stdio: 'inherit',
      env: { ...process.env, TCR_AUDIT_WORLD: resolve(tree, options.world), TCR_AUDIT_OUT: resolve(out), TCR_AUDIT_CHAINAGES: options.chainages, TCR_AUDIT_OVERHEAD_M: options.overhead },
    });
    writeFileSync(join(out, 'commit.txt'), `${commit}\n`);
  } finally { git(repo, 'worktree', 'remove', '--force', tree); }
  return out;
}

function side(spec, label, args, out) {
  const folder = resolve(spec);
  if (existsSync(join(folder, 'views.json'))) return { folder, label: label ?? spec };
  return { folder: renderRef(resolve(args.repo), spec, join(out, `renders-${label ?? spec}`.replace(/[^a-zA-Z0-9._-]/g, '_')), args), label: label ?? spec };
}

function escape(text) { return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

export function compare(args) {
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true });
  const left = side(args.left, args.leftLabel, args, out), right = side(args.right, args.rightLabel, args, out);
  const facts = folder => Object.fromEntries(JSON.parse(readFileSync(join(folder, 'views.json'), 'utf8')).map(s => [s.file, s]));
  const lf = facts(left.folder), rf = facts(right.folder), rows = [];
  const files = readdirSync(left.folder).filter(f => f.endsWith('.png') && existsSync(join(right.folder, f))).sort();
  for (const file of files) {
    const caption = file.replace(/\.png$/, '').replace(/^km0*/, 'km ');
    const { image, changedShare } = sideBySide(decodePng(readFileSync(join(left.folder, file))), decodePng(readFileSync(join(right.folder, file))), left.label, right.label, caption);
    writeFileSync(join(out, file), encodePng(image));
    rows.push({ file, changedShare, left: lf[file]?.data, right: rf[file]?.data });
  }
  writeFileSync(join(out, 'compare.json'), JSON.stringify({ left: left.label, right: right.label, rows }, null, 2) + '\n');
  writeFileSync(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>${escape(left.label)} | ${escape(right.label)}</title>
<style>body{font:14px system-ui;margin:20px;background:#111;color:#ddd}figure{margin:0 0 28px}img{width:100%;max-width:2566px}figcaption{white-space:pre-wrap;font:12px ui-monospace,monospace}</style>
<h1>${escape(left.label)} | ${escape(right.label)}</h1><p>Software render of the game's NullEngine scene from the same camera spots: geometry and flat colours only (no shaders, textures or shadows).</p>
${rows.map(r => `<figure><img src="${escape(r.file)}" loading="lazy"><figcaption><b>${escape(r.file)}</b>  pixels changed: ${(r.changedShare * 100).toFixed(1)}%
left:  ${escape(JSON.stringify(r.left ?? {}))}
right: ${escape(JSON.stringify(r.right ?? {}))}</figcaption></figure>`).join('\n')}`);
  return rows;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (args.render) console.log(`Rendered ${args.render} into ${renderRef(resolve(args.repo), args.render, resolve(args.out), args)}`);
  else console.log(`Wrote ${compare(args).length} side-by-side pictures`);
}
