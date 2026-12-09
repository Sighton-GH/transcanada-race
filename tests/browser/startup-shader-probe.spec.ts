import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,test} from '@playwright/test';
import {ready} from './drive-fixture';

const mode = process.env.TCR_STARTUP_SHADER_PROBE;
const pilot = process.env.TCR_STARTUP_PILOT === '1';

test('G01/G15/G16 measures Chromium WebGL 2 startup without starting a drive', async ({page,browser,browserName}, info) => {
  test.skip(browserName !== 'chromium' || !mode, 'Opt-in local startup shader probe.');
  if (mode !== 'native' && mode !== 'synchronous') throw new Error('Use TCR_STARTUP_SHADER_PROBE=native or synchronous.');
  const {sourceSha,dirty,buildHash} = JSON.parse(readFileSync(join(process.env.TCR_BROWSER_DIST ?? 'dist', 'build-manifest.json'), 'utf8'));
  expect(buildHash).toMatch(/^[0-9a-f]{64}$/);
  const prefix = pilot ? 'tcr-pilot-startup:' : 'tcr-startup:';
  const errors: string[] = [];
  const recordError = (text: string) => { if (errors.length < 16) errors.push(text.slice(0,1000)); };
  page.on('pageerror', error => recordError(error.message));
  page.on('console', message => { if (message.type() === 'error') recordError(message.text()); });
  await page.addInitScript(synchronous => {
    const prototype = WebGL2RenderingContext.prototype;
    const get = prototype.getExtension as (this:WebGL2RenderingContext,name:string)=>unknown;
    let recorded = false;
    Object.defineProperty(prototype, 'getExtension', {configurable:true,writable:true,value:function(this:WebGL2RenderingContext,name:string) {
      if (name !== 'KHR_parallel_shader_compile') return get.call(this,name);
      // Mask only the named extension in the disposable browser context. Do not poll driver status.
      const extension = synchronous ? null : get.call(this,name);
      if (!recorded) {
        recorded = true;
        performance.mark('tcr-shader-probe:capability', {detail:{
          advertised:this.getSupportedExtensions()?.includes(name) ?? false,
          enabled:extension !== null,
        }});
      }
      return extension;
    }});
  }, mode === 'synchronous');
  try {
    await ready(page, 'Minimum', pilot ? '/?diagnostics&stream-pilot' : '/?diagnostics');
    const result = await page.evaluate(startupPrefix => ({
      markCounts:['warmup:first-draw','warmup:scene-ready','warmup:actors-ready','warmup:fence-ready','ready']
        .map(phase => performance.getEntriesByName(startupPrefix+phase,'mark').length),
      renderApi:window.__tcr.diagnostics().render.api,
      clockSteps:window.__tcr.diagnostics().clockSteps,
      capability:(performance.getEntriesByName('tcr-shader-probe:capability','mark')[0] as PerformanceMark|undefined)?.detail as {advertised:boolean;enabled:boolean}|undefined,
    }), prefix);
    expect(result.markCounts).toEqual([1,1,1,1,1]);
    expect(result.renderApi).toBe('WebGL 2');
    expect(result.clockSteps).toBe(0);
    expect(result.capability).toBeDefined();
    expect(result.capability!.enabled).toBe(mode === 'native' && result.capability!.advertised);
    expect(errors).toEqual([]);
  } finally {
    const observed = page.isClosed() ? null : await page.evaluate(startupPrefix => ({
      collectedAtMs:performance.now(),
      marks:performance.getEntriesByType('mark').filter(mark => mark.name.startsWith(startupPrefix)
        || mark.name.startsWith('tcr-scene-readiness:') || mark.name === 'tcr-shader-probe:capability')
        .map(mark => ({name:mark.name,atMs:mark.startTime,detail:(mark as PerformanceMark).detail})),
      loading:document.querySelector('#loading-text')?.textContent?.slice(0,300) ?? null,
      ready:typeof window.__tcr === 'object',
    }), prefix).catch(() => null);
    const cdp = await browser.newBrowserCDPSession().catch(() => null);
    let graphics = null;
    if (cdp) {
      try {
        const report = await cdp.send('SystemInfo.getInfo').catch(() => null);
        if (report) graphics = {devices:report.gpu.devices,renderer:report.gpu.auxAttributes?.glRenderer ?? null};
      } finally { await cdp.detach().catch(() => {}); }
    }
    await info.attach('startup-shader-probe', {contentType:'application/json',body:JSON.stringify({
      schemaVersion:1,mode,pilot,build:{sourceSha,dirty,buildHash},chromium:browser.version(),graphics,errors,observed,
    })});
  }
});
