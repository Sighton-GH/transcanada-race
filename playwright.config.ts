import {defineConfig,devices} from '@playwright/test';
const port=Number(process.env.TCR_PREVIEW_PORT??4173);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error(`TCR_PREVIEW_PORT must be an integer TCP port 1-65535, got ${JSON.stringify(process.env.TCR_PREVIEW_PORT)}`);
const baseURL=`http://127.0.0.1:${port}`;
const isolatedPreview=port!==4173&&!!process.env.TCR_BROWSER_DIST;
const gpu=process.env.TCR_CHROMIUM_GPU==='1';
// On headless Linux let ANGLE use Mesa's EGL renderer. It supports real
// WebGL fences and avoids the SwiftShader stall during scene warmup.
// Keep the CSS viewport and all gameplay assertions unchanged.
const mesa=!gpu&&process.platform==='linux'&&process.env.TCR_SWIFTSHADER!=='1';
const headlessGpu=gpu&&process.env.TCR_CHROMIUM_HEADLESS==='1';
export default defineConfig({
 testDir:'./tests/browser',fullyParallel:false,workers:1,timeout:240_000,
 expect:{timeout:30_000},retries:0,
 reporter:[['list'],['json',{outputFile:'test-results/browser-report.json'}]],
 use:{baseURL,viewport:{width:1440,height:900},screenshot:'only-on-failure',trace:'retain-on-failure'},
 webServer:{command:`node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort${isolatedPreview?' --bypass-lock':''}`,url:baseURL,reuseExistingServer:port===4173&&!process.env.CI,timeout:30_000},
 projects:[
  {name:'chromium',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900},...(gpu?{headless:headlessGpu,...(headlessGpu?{channel:'chromium'}:{}),launchOptions:{chromiumSandbox:true,args:['--use-gl=angle','--use-angle=gl']}}:mesa?{deviceScaleFactor:.5,launchOptions:{args:['--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist']}}:{launchOptions:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}})}},
  {name:'firefox',use:{...devices['Desktop Firefox']}},
  {name:'webkit',use:{...devices['Desktop Safari']}},
 ],
});
