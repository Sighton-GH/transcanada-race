import {look as routeLook} from '../world/styles/active'
/** The page around the 3D picture: main menu, driving overlay, photo bar and the places dialogs and messages go. */
import {VEHICLES} from '../vehicles';
import {icon} from './icons';

/** One line of the main menu. The small print says what is behind it; screen readers get the name alone. */
const menuRow=(action:string,name:string,about:string)=>`<button data-action="${action}"><span>${name}</span><small aria-hidden="true">${about}</small></button>`;
/** What the menu says until the route is ready: the race, which is what the game opens. Other builds put their own words in with GameUI.ready(). */
const MENU=`<main id="menu" class="main-menu"><div class="menu-copy"><p class="eyebrow">TRANS-CANADA HIGHWAY · 944 KM</p><h1>Horseshoe Bay <br>to <em>Banff</em></h1><p class="menu-description">Follow Highway 1 from Horseshoe Bay to Banff in one drive. A checkpoint every 10 km.</p>
  <div class="menu-actions"><button class="primary" data-action="new" id="start-button"><span>Start driving</span><small aria-hidden="true">Race or Freeplay</small>${icon('arrow')}</button><button class="secondary" data-action="continue" id="continue-button" disabled><span>Continue journey</span><small id="continue-detail">No saved drive yet</small>${icon('arrow')}</button></div>
  <nav class="menu-links" aria-label="Game menu">${menuRow('garage','Garage',`${VEHICLES.length} cars, paint, tuning`)}${menuRow('settings','Settings','Graphics, sound, driving help')}${menuRow('controls','Controls','Keys, controller, touch')}${menuRow('saves','Saved drive','Export or import a file')}</nav></div>
  <aside class="location-card"><p class="eyebrow">PACIFIC LAUNCH</p><h2>Horseshoe Bay</h2><div id="menu-route"></div><p class="location-facts"><span id="coverage-label">Loading the route</span><span class="development-note">In development: some grades, bridges and tunnels are estimates.</span></p></aside>
  <footer class="menu-footer"><button data-action="fullscreen" id="fullscreen-button">Full screen</button><a href="/about">About the game</a><button data-action="credits">Credits &amp; geographic sources</button><span class="edition">PREVIEW BUILD <span id="renderer-label" hidden></span></span></footer>
 </main>`;

const gauge=(id:string,label:string,value:string,fill:string)=>`<label id="${id}"><span id="${label}"></span><b id="${value}">100%</b><i><span id="${fill}"></span></i></label>`;
/**
 * The driving overlay keeps to the edges: where the car is and any message on the left, the race on the right,
 * the map and the instruments in the bottom corners. The keys along the bottom come up when the mouse moves.
 */
const HUD=`<section id="hud" class="hud" hidden aria-label="Driving instruments">
  <div class="hud-top"><div class="hud-left"><div class="place-card"><div class="region"><p class="eyebrow">PACIFIC LAUNCH</p><h2>Horseshoe Bay</h2></div>
    <div class="objective" id="hud-objective"><small>OBJECTIVE</small><p id="objective-copy">Follow the mapped route east.</p></div>
    <div class="region-now"><span id="hud-clock">--:--</span><span class="weather" id="hud-weather">CLEAR</span></div></div>
    <div id="hud-notices"></div><p class="sound-caption" id="sound-caption" aria-live="polite" hidden>${icon('sound')}<span class="sr-only">Sound: </span><span id="sound-caption-text"></span></p>
    <div class="story" id="story" hidden><div><small id="story-speaker"></small><p id="story-text"></p></div><button data-action="skip-story" aria-label="Dismiss story">${icon('close')}</button></div></div>
   <div class="hud-right"><div class="race-position"><small id="hud-place-label">POSITION</small><b id="hud-place">16<span>/16</span></b><time id="hud-time">00:00:00</time></div>
    <div class="systems"><div id="pursuit-status" hidden>PURSUIT · CALM</div><div id="heat-status" hidden>35°C</div><div id="service-status">SUPPORT READY</div></div></div></div>
  <div class="hud-bottom"><div class="map-card"><canvas id="route-map" class="minimap" role="img" aria-label="Map around your car: roads, towns and the race road. Click or press M to change the zoom." title="Click or press M to change the map zoom"></canvas><div><strong id="hud-distance">0.0 km</strong><span id="hud-checkpoint">NEXT SAVE · 25 KM</span></div></div>
   <div class="telemetry"><div class="telemetry-head"><span class="vehicle-name" id="hud-car"></span><span class="money-gauge"><span id="money-label" class="sr-only">MONEY</span><b id="money-value">$0</b></span></div>
    <div class="speed-row"><div class="gear"><small>GEAR</small><b id="hud-gear">1</b></div><b class="speed" id="hud-speed">0</b><span class="speed-unit">km/h</span></div><div class="rpm-track"><span id="rpm-fill"></span></div>
    <div class="resources">${gauge('energy-gauge','energy-label','energy-value','energy-fill')}${gauge('nitro-gauge','nitro-label','nitro-value','nitro-fill').replace('<label','<label class="nitro-gauge"')}<label class="damage-gauge"><span id="durability-label">CAR</span><b id="condition-value">100%</b><i id="durability-bar" role="meter" aria-label="Car durability" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><span id="condition-fill"></span></i></label><label class="wear-gauge"><span id="wear-label">PARTS</span><b id="wear-value">100%</b><i id="wear-bar"><span id="wear-fill"></span></i></label></div>
    <div class="speed-controls"><span id="hud-limiter" hidden>LIMITER OFF</span><span id="hud-cruise" hidden>CRUISE OFF</span><span id="hud-mode" hidden>ROAD</span></div></div></div>
  <div class="edge-warning" id="edge-warning" role="alert" hidden></div>
  <div class="hud-help"><div id="watch-banner" class="watch-banner" role="status" hidden><strong>AUTOPILOT IS DRIVING</strong><span class="watch-back"><kbd id="watch-autopilot-key">O</kbd> take back control</span><div class="watch-speed" role="group" aria-label="Autopilot speed"><button type="button" data-action="autopilot-slower" aria-label="Autopilot: slower">−</button><output id="autopilot-speed" aria-live="polite">Flat out</output><button type="button" data-action="autopilot-faster" aria-label="Autopilot: faster">+</button></div><span class="watch-more">Drag to look around · Right-drag to move · Scroll to zoom · <kbd id="watch-camera-key">V</kbd> driver's seat or outside view · <kbd id="autopilot-slower-key">-</kbd><kbd id="autopilot-faster-key">+</kbd> its speed</span></div>
   <p class="drive-keys" id="drive-keys" aria-label="Driving keys"></p>
   <nav class="driving-shortcuts" aria-label="Driving shortcuts"><button data-action="pause"><kbd>ESC</kbd> Pause</button><button data-action="autopilot" id="autopilot-button" aria-pressed="false"><kbd>O</kbd> <span id="autopilot-text">Autopilot</span></button><button data-action="camera"><kbd>V</kbd> Camera</button><button data-action="service"><kbd>F</kbd> Support</button><button data-action="photo"><kbd>P</kbd> Photo</button><button data-action="repair" id="repair-button"><kbd>G</kbd> <span id="repair-text">Repair</span></button><button id="hold-brake" type="button" title="Hold to brake without reversing"><kbd>B</kbd> Brake</button><button data-action="station-service" id="station-button" hidden>Fill up here</button></nav></div>
 </section>`;

function loadingPage(html:string){
 if(!routeLook)return html
 return html.replace('TRANS-CANADA HIGHWAY · 944 KM','ROUTE').replace('Horseshoe Bay <br>to <em>Banff</em>','Loading route').replace('Follow Highway 1 from Horseshoe Bay to Banff in one drive.','').replaceAll('PACIFIC LAUNCH','START').replaceAll('Horseshoe Bay','Start')
}
export const PAGE=`<canvas id="world" aria-label="TransCanada Race 3D driving scene" tabindex="-1"></canvas>
 <div class="scene-shade" aria-hidden="true"></div>
 <header class="topbar"><a class="wordmark" href="#" data-action="home" aria-label="TransCanada Race home"><span class="road-symbol" aria-hidden="true"><i></i></span><span>TransCanada <b>Race</b></span></a></header>
 ${loadingPage(MENU)}${loadingPage(HUD)}
 <div id="photo-tools" class="photo-tools" hidden><div><strong>PHOTO MODE</strong><span>Drag to orbit · Scroll to zoom · Your drive is paused</span></div><button class="secondary" data-action="capture">Save photo</button><button data-action="photo-exit">Return to drive</button></div>
 <div id="overlay" class="overlay" hidden></div><div class="toast" id="toast" role="status" aria-live="polite" hidden></div><div class="place-sign" id="place-sign" role="status" aria-live="polite" hidden><small>ENTERING</small><strong id="place-sign-name"></strong><span id="place-sign-kind"></span></div><div class="crash-banner" id="crash-banner" role="alert" hidden></div><div class="race-countdown" id="race-countdown" aria-live="assertive" aria-atomic="true" hidden></div>
 <div class="loading" id="loading"><div class="loading-card"><span class="wordmark"><span class="road-symbol" aria-hidden="true"><i></i></span><span>TransCanada <b>Race</b></span></span><h2 id="loading-title">Preparing your drive</h2><p id="loading-text" role="status">Loading the road…</p><div class="loading-line" id="loading-line" role="progressbar" aria-labelledby="loading-title"><i></i></div></div></div>`;
