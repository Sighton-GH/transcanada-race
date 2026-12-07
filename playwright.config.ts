import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./tests/browser',fullyParallel:false,workers:1,timeout:120_000,
 expect:{timeout:30_000},retries:0,
 reporter:[['list'],['json',{outputFile:'test-results/browser-report.json'}]],
 use:{baseURL:'http://127.0.0.1:4173',viewport:{width:1440,height:900},screenshot:'only-on-failure',trace:'retain-on-failure'},
 webServer:{command:'npm run preview',url:'http://127.0.0.1:4173',reuseExistingServer:!process.env.CI,timeout:30_000},
 projects:[
  {name:'chromium',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900},launchOptions:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}}},
  {name:'firefox',use:{...devices['Desktop Firefox']}},
  {name:'webkit',use:{...devices['Desktop Safari']}},
 ],
});
