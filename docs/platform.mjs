// Original station schematic. Coordinates belong to the game, not a street map.
const drawing = `
<svg id="tacticalMap" viewBox="0 0 520 375" role="group" aria-label="Alexanderplatz Platform B tactical map" xmlns="http://www.w3.org/2000/svg">
<defs>
  <pattern id="grid" width="26" height="26" patternUnits="userSpaceOnUse">
    <path d="M26 0H0V26" fill="none" stroke="#375260" stroke-opacity=".46"/>
  </pattern>
  <pattern id="stone" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
    <path d="M0 0V5" stroke="#66808D" stroke-width="1.6" opacity=".62"/>
  </pattern>
  <pattern id="water" width="22" height="7" patternUnits="userSpaceOnUse">
    <path d="M0 4q5.5-4 11 0t11 0" stroke="#3585a5" stroke-width=".8" fill="none" opacity=".48"/>
  </pattern>
  <pattern id="ties" width="8" height="22" patternUnits="userSpaceOnUse">
    <rect width="3" height="22" fill="#45535d"/>
  </pattern>
  <pattern id="stair" width="6" height="32" patternUnits="userSpaceOnUse">
    <path d="M1 1V31" stroke="#748895" stroke-width="1"/>
  </pattern>
  <pattern id="tile" width="12" height="12" patternUnits="userSpaceOnUse">
    <path d="M0 0H12V12" stroke="#678092" stroke-opacity=".3" stroke-width="1" fill="none"/>
  </pattern>
  <linearGradient id="light" x2="0" y2="1">
    <stop stop-color="#ffe194" stop-opacity=".42"/>
    <stop offset="1" stop-color="#e8b356" stop-opacity=".025"/>
  </linearGradient>
  <radialGradient id="cone" cx="100%" cy="50%" r="105%">
    <stop stop-color="#ff4c40" stop-opacity=".65"/>
    <stop offset="1" stop-color="#ca2927" stop-opacity=".08"/>
  </radialGradient>
  <radialGradient id="field">
    <stop stop-color="#223440"/>
    <stop offset="1" stop-color="#0a1219"/>
  </radialGradient>
  <g id="rails">
    <rect width="600" height="22" fill="url(#ties)"/>
    <path d="M0 4H600M0 18H600" stroke="#74818a" stroke-width="2"/>
    <path d="M0 6H600M0 20H600" stroke="#10151a" stroke-width="1.2"/>
  </g>
  <g id="pillar" fill="#14202a" stroke="#83929f">
    <rect width="9" height="9"/><path d="m0 0 9 9m0-9L0 9"/>
  </g>
  <g id="plus" stroke="#627780"><path d="M-4 0h8M0-4v8"/></g>
  <g id="lamp">
    <path d="M-5 0h10l32 80q-37 10-74 0Z" fill="url(#light)"/>
    <path d="M-7 0H7" stroke="#ffd579" stroke-width="3" class="glow-amber"/>
  </g>
</defs>
<rect width="520" height="375" fill="url(#field)"/>
<rect width="520" height="375" fill="url(#grid)"/>
<g opacity=".72">
  <use href="#plus" x="26" y="26"/><use href="#plus" x="130" y="26"/>
  <use href="#plus" x="234" y="26"/><use href="#plus" x="338" y="26"/>
  <use href="#plus" x="442" y="26"/><use href="#plus" x="26" y="130"/>
  <use href="#plus" x="130" y="130"/><use href="#plus" x="338" y="130"/>
  <use href="#plus" x="442" y="130"/><use href="#plus" x="26" y="338"/>
  <use href="#plus" x="130" y="338"/><use href="#plus" x="234" y="338"/>
  <use href="#plus" x="338" y="338"/><use href="#plus" x="442" y="338"/>
</g>
<!-- Ruled survey and the river edge -->
<g fill="none" stroke="#394b56" stroke-width="1.3">
  <path d="M152 0v33h81v44h82V46h70V0m23 0v89h-74v48h128v-31h58M0 122h58v-18h60v25h33M0 131h76v-18h32v23h42"/>
  <path d="M250 0v24h78v-24m-59 0v14h47V0m56 0v35h-67v30h-60V35m172 0v66h33v-7h70M0 335h128l40 40m-25-41 40 41m30 0v-32h43v32m113 0 51-51h100"/>
  <path d="M145 0v42h80v43m130 0V64m12 21V64m-65 56h-73l-25-25m235 0V72h16v17h-10" />
</g>
<path d="M0 0h117L95 44 0 117Z" fill="#133245"/>
<path d="M0 0h117L95 44 0 117Z" fill="url(#water)" stroke="#4885a0"/>
<path d="m0 125 102-76 26-49m16 0-30 54" fill="none" stroke="#71aac3" opacity=".6" stroke-width="2"/>
<g opacity=".85">
  <use href="#rails" y="146"/><use href="#rails" y="291"/>
  <g fill="none" stroke="#647987">
    <path d="M520 149H432Q395 149 366 122T319 91" stroke-width="1.5"/>
    <path d="M520 163H432Q395 163 360 135T315 105" stroke-width="1.5"/>
    <path d="M411 157Q379 154 355 134T306 100" stroke-width="20" stroke-dasharray="2 6" opacity=".6"/>
    <path d="M0 295h95q86 0 132 26t152 30h141M0 309h95q80 0 128 26t156 30h141" stroke-width="1.5"/>
    <path d="M117 303q57 0 110 25t150 30h143" stroke-width="19" stroke-dasharray="2 6" opacity=".6"/>
  </g>
</g>
<g fill="none" stroke-linejoin="round">
  <path id="corridor" d="M80 61l53 42h51l37 36v52" stroke="#708896" stroke-width="38"/>
  <use href="#corridor" stroke="url(#stone)" style="stroke:url(#stone);stroke-width:36"/>
  <path d="M80 61l53 42h51l37 36v52" stroke="#0c1823" stroke-width="33"/>
  <path d="M80 61l53 42h51l37 36v52" stroke="#435762" stroke-width="26"/>
  <path d="M80 61l53 42h51l37 36v52" stroke="#172732" stroke-width="24"/>
</g>
<!-- Platform with service bays, tiles, a kiosk and stairwell -->
<path d="M0 177h194l8-9h38l8 9h200l32 18h40v68h-40l-26 16H0Z" fill="#16222b" stroke="#9da8af" stroke-width="1.5"/>
<path d="M0 181H203v-8h36v8h209l31 18h41v60h-41l-26 16H0Z" fill="url(#tile)" stroke="#4a606c"/>
<path d="M0 186h198m49 0h198l28 16m0 55-25 13H0" fill="none" stroke-dasharray="5 3" stroke="#91a1ab" stroke-width="1.5"/>
<path d="M0 205H60v44H0m64-44h30v44H64V205M0 217h30v32m444-36h46m-46 31h46" stroke="#84919c" stroke-width="1.2" fill="url(#stone)"/>
<rect x="471" y="213" width="49" height="31" fill="url(#stair)"/>
<path d="M481 228h31m-8-5 8 5-8 5" fill="none" stroke="#d2dce2"/>
<g>
  <use href="#pillar" x="106" y="195"/><use href="#pillar" x="106" y="251"/>
  <use href="#pillar" x="256" y="195"/><use href="#pillar" x="256" y="251"/>
  <use href="#pillar" x="315" y="195"/><use href="#pillar" x="315" y="251"/>
  <use href="#pillar" x="452" y="195"/><use href="#pillar" x="452" y="251"/>
</g>
<g id="mapLights">
  <use href="#lamp" x="135" y="184"/><use href="#lamp" x="288" y="184"/>
  <use href="#lamp" x="414" y="184"/>
</g>

<g class="cartography" fill="#90a7b7">
  <text x="154" y="30" letter-spacing="1.5" font-size="11">NORTH DRAIN</text>
  <text x="352" y="82" letter-spacing="1.5" font-size="11">SIDING 02</text>
  <text x="480" y="27" fill="#d3dce0" text-anchor="middle">N</text>
  <path d="M480 34l-9 26 9-6 9 6Z" fill="#c4d1d9"/><path d="M480 36v16l7 5Z" fill="#192733"/>
  <text x="24" y="91" transform="rotate(-37 24 91)" fill="#81dafa" font-size="11" letter-spacing="2.9">SPREE</text>
  <rect x="16" y="212" width="26" height="30" rx="1" fill="#283944" stroke="#8d9eab"/>
  <text x="29" y="234" fill="#becbd2" font-size="21" text-anchor="middle">B</text>
  <text x="75" y="269" font-size="10" text-anchor="end">KIOSK</text>
  <path d="M25 337v6h69v-6m-34 1v5" stroke="currentColor" fill="none" stroke-width="2"/>
  <text x="25" y="361" font-size="11">0</text><text x="69" y="361" font-size="11">10 m</text>
  <text x="495" y="337" text-anchor="end" font-size="11" letter-spacing="1.2">U-BAHN / 08</text>
</g>
<path id="exitRoute" d="M164 227H221V139L184 103H133L80 61" fill="none" stroke="#50cfff" stroke-width="2.5" stroke-dasharray="6 5"/>
<g data-point="exit" class="map-point cyan" tabindex="0" role="button" aria-label="Inspect Spree exit">
  <circle cx="80" cy="61" r="15" stroke="currentColor" stroke-width="1.6" fill="#102938"/>
  <path d="M86 67 74 55m0 9v-9h9" stroke="currentColor" stroke-width="2.4" fill="none"/>
  <path d="M95 61h22" fill="none" stroke="currentColor"/>
  <text x="124" y="66">SPREE EXIT</text>
</g>
<g id="mapGate" data-point="gate" class="map-point amber" tabindex="0" role="button" aria-label="Inspect blast door">
  <path d="M198 145H244v20H198Z" fill="#1c2529" stroke="currentColor" stroke-width="2"/>
  <path d="M203 149v12m5-12v12m26-12v12m5-12v12" stroke="currentColor" stroke-width="2"/>
  <path class="gate-link" d="M230 145l23-22h14" stroke="currentColor" fill="none"/>
  <rect x="210" y="142" width="22" height="26" rx="2" fill="#171c21"/>
  <path id="mapShackle" d="M217 154v-4a4 4 0 0 1 8 0v4" stroke="currentColor" stroke-width="2" fill="none"/>
  <rect x="214" y="153" width="14" height="10" rx="1" fill="currentColor"/>
  <text x="273" y="128">BLAST DOOR</text>
</g>
<g id="patrolSector" pointer-events="none">
    <g class="sweep">
      <path d="M0 0-114-47A123 123 0 0 0-114 47Z" fill="url(#cone)" stroke="#f44c45" stroke-opacity=".65"/>
      <path d="M-76-31a82 82 0 0 0 0 62m38-47a41 41 0 0 0 0 32" stroke="#ff5850" stroke-opacity=".46" fill="none"/>
      <path d="m0 0-114-47" stroke="#ff6259" stroke-width="1.8"/>
    </g>
</g>
<g class="map-point red" data-point="patrol" tabindex="0" role="button" aria-label="Inspect Stasi patrol">
  <g id="patrolMarker">
    <circle r="15" fill="#ee3937" fill-opacity=".18" stroke="#ff655f"/>
    <path d="M0-9 9 7H-9Z" class="glow-red" fill="#ff4e47"/>
  </g>
  <path id="patrolLeader" fill="none" stroke="currentColor" stroke-dasharray="2 3"/>
  <text x="396" y="259" text-anchor="middle">STASI PATROL</text>
</g>
<g class="map-point green" id="mapMaren" data-point="maren" tabindex="0" role="button" aria-label="Inspect Maren’s position">
  <circle r="24" stroke="currentColor" stroke-opacity=".4" fill="#102e29" fill-opacity=".6"/>
  <circle r="15" stroke="currentColor" fill="#0e2626" stroke-width="1.5"/>
  <circle r="7.4" fill="currentColor" class="glow-green"/>
  <text y="35" text-anchor="middle">MAREN</text>
</g>
</svg>`;

export function mountMap(root, onPoint) {
  root.innerHTML = drawing;
  for (const el of root.querySelectorAll('[data-point]')) {
    const show = () => onPoint(el.dataset.point);
    el.addEventListener('click', show);
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        show();
      }
    });
  }
  const find = id => root.querySelector('#' + id);
  return state => {
    const x = 241 + 3.22 * state.patrolMeters;
    const escaped = ['EXTRACTED', 'GHOST_PROTOCOL'].includes(state.activeEnding);
    find('patrolMarker').setAttribute('transform', `translate(${x} 225)`);
    find('patrolSector').setAttribute('transform', `translate(${x} 225)`);
    find('patrolLeader').setAttribute('d', `M${x} 240L396 245`);
    find('mapLights').style.opacity = state.lightsOut ? '0' : '1';
    find('mapMaren').setAttribute('transform', escaped ? 'translate(80 61)' :
      state.gateUnlocked ? 'translate(201 219)' : 'translate(164 221)');
    find('mapMaren').style.pointerEvents = escaped ? 'none' : 'auto';
    find('mapGate').classList.toggle('unlocked', state.gateUnlocked);
    find('mapShackle').setAttribute('d', state.gateUnlocked
      ? 'M217 154v-4a4 4 0 0 1 8-1' : 'M217 154v-4a4 4 0 0 1 8 0v4');
    find('exitRoute').classList.toggle('unlocked', state.gateUnlocked);
  };
}
