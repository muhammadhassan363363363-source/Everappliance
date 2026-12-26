var ACTIVE_PAGE_SLUG = 'home';

var AI_PROFILES = {
  cooling: {
    sev: 'CRITICAL',
    color: '#dc2626',
    title: 'Sealed Cooling / Airflow / Ice Production Fault',
    steps: [
      'Keep refrigerator & freezer doors closed to preserve cold thermal mass.',
      'Leave unit plugged in (unless leaking near power) so onboard diagnostic blink codes stay intact.',
      'Clear items blocking interior rear evaporator air vents.'
    ],
    equip: ['Inverter Frequency Analyzer', 'NTC Thermistor Kit', 'DC Evaporator Fan Stock', 'Dual Solenoid Inlet Valves']
  },
  leak: {
    sev: 'CRITICAL',
    color: '#dc2626',
    title: 'Active Water Leak / Drain Pump Evacuation Fault',
    steps: [
      'Close hot/cold supply shut-off taps behind washer or under kitchen sink immediately.',
      'Lay dry towels along hardwood edges to block subfloor moisture wicking.',
      'Do not force a water-locked front-load washer door open before pump evacuation.'
    ],
    equip: ['High-Flow Drain Pumps', 'OEM Boot & Sump Seals', 'Wet Evacuation Transfer Pump', 'Float Switch & Valve Kit']
  },
  heat: {
    sev: 'URGENT',
    color: '#d97706',
    title: 'No-Heat Ignition / 240V Heating Element / Thermal Trip',
    steps: [
      'If you smell raw unburned gas, shut the appliance valve off immediately.',
      'For electric dryers or ovens, toggle the double-pole 240V breaker fully OFF then ON once.',
      'Check exterior dryer exhaust hood for lint or snow blockage.'
    ],
    equip: ['Clamp Ammeter (3.2A+ Glow Test)', 'Silicon-Nitride Igniters', '240V Nichrome Elements', 'UL Thermal Cutoffs']
  },
  code: {
    sev: 'URGENT',
    color: '#0284c7',
    title: 'Microprocessor Logic PCB / Inverter Comms Bus Fault',
    steps: [
      'Photograph the exact alphanumeric screen code before resetting power.',
      'Flip the dedicated circuit breaker off for 3 full minutes to discharge switching capacitors.',
      'Avoid spraying liquid cleaner near capacitive glass touch panels.'
    ],
    equip: ['Pin-Out Digital Multimeter', 'OEM Main Control PCBs', 'EMI Surge Filters', 'Door-Hinge Wire Harnesses']
  }
};

var IL_ZIPS = {
  '60540': { city: 'Naperville 60540', min: 20, max: 27, hub: 'Naperville Route 59 / I-88 Unit #1', lat: 41.7508, lon: -88.1535 },
  '60564': { city: 'South Naperville 60564', min: 22, max: 29, hub: 'Naperville 95th St Unit #1', lat: 41.7061, lon: -88.2042 },
  '60565': { city: 'Naperville 60565', min: 21, max: 28, hub: 'Naperville Gartner / 75th Unit #1', lat: 41.7370, lon: -88.1332 },
  '60173': { city: 'Schaumburg 60173', min: 21, max: 28, hub: 'Schaumburg Woodfield Unit #2', lat: 42.0450, lon: -88.0430 },
  '60193': { city: 'Schaumburg 60193', min: 22, max: 29, hub: 'Schaumburg Town Square Unit #2', lat: 42.0125, lon: -88.0945 },
  '60194': { city: 'Schaumburg 60194', min: 23, max: 30, hub: 'Schaumburg Golf Rd Unit #2', lat: 42.0422, lon: -88.1065 },
  '60504': { city: 'Aurora 60504', min: 22, max: 29, hub: 'Aurora Fox Valley / Eola Unit #3', lat: 41.7542, lon: -88.2415 },
  '60506': { city: 'West Aurora 60506', min: 24, max: 32, hub: 'Aurora Orchard Rd Unit #3', lat: 41.7720, lon: -88.3520 }
};

var HOME_SETUPS = {
  suburban: { cMult: 1.05, sMult: 1.0, hMult: 1.12, tip: 'Single-family condenser & exterior dryer vent runs monitored.' },
  townhome: { cMult: 1.0, sMult: 1.08, hMult: 1.32, tip: 'Closet stacked laundry ducts require rigid offset elbows to prevent thermal trips.' },
  luxury: { cMult: 1.22, sMult: 1.25, hMult: 1.08, tip: 'Top-compressor built-in columns & dual-fuel relay boards need clean airflow.' },
  garage: { cMult: 1.38, sMult: 0.95, hMult: 1.15, tip: 'Sub-freezing garage/basement ambient air stresses freezer thermostats & valves.' }
};

var LIVE_WEATHER = { tempF: 31, feelsF: 23, precipIn: 0.02, label: 'Illinois Seasonal Baseline' };
var WEATHER_CACHE = {};

function showToast(msg) {
  var t = document.getElementById('tw-toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('is-visible');
  if (window._twToastT) clearTimeout(window._twToastT);
  window._twToastT = setTimeout(function() { t.classList.remove('is-visible'); }, 3200);
}

function classifyApplianceText(txt) {
  var s = (txt || '').toLowerCase();
  if (/(leak|flood|e15|lc|i30|drain|oe|f21|standing water|puddle|boot|overflow)/.test(s)) return AI_PROFILES.leak;
  if (/(no heat|cold oven|cold dryer|igniter|glow|burn|bake|element|thermal fuse|spark|clicking burner)/.test(s)) return AI_PROFILES.heat;
  if (/(fridge|refrigerator|freezer|warm|ice|cooling|compressor|frost|wine)/.test(s)) return AI_PROFILES.cooling;
  return AI_PROFILES.code;
}

var _aiScanTimer = null;
function renderAiDiagnosis(prefix, profile, srcLabel, instant) {
  var dz = document.getElementById(prefix + '-dropzone');
  if (_aiScanTimer) clearTimeout(_aiScanTimer);
  var applyResult = function() {
    if (dz) dz.classList.remove('scanning');
    var sev = document.getElementById(prefix + '-sev');
    var src = document.getElementById(prefix + '-src');
    var ttl = document.getElementById(prefix + '-title');
    var stp = document.getElementById(prefix + '-steps');
    var eqp = document.getElementById(prefix + '-equip');
    var box = document.getElementById(prefix + '-result');
    if (sev) { sev.textContent = profile.sev; sev.style.background = profile.color; }
    if (src) src.textContent = srcLabel;
    if (ttl) ttl.textContent = profile.title;
    if (stp) {
      stp.innerHTML = '';
      profile.steps.forEach(function(x) {
        var li = document.createElement('li');
        li.style.marginBottom = '4px';
        li.textContent = x;
        stp.appendChild(li);
      });
    }
    if (eqp) {
      eqp.innerHTML = '';
      profile.equip.forEach(function(x) {
        var sp = document.createElement('span');
        sp.style.cssText = 'background:#e0f2fe;color:#003B5C;font-size:0.75rem;font-weight:800;padding:4px 9px;border-radius:8px;';
        sp.textContent = '🔧 ' + x;
        eqp.appendChild(sp);
      });
    }
    if (box) box.classList.add('visible');
  };

  if (instant) {
    applyResult();
    return;
  }
  if (dz) dz.classList.add('scanning');
  _aiScanTimer = setTimeout(applyResult, 750);
}

function runAiPreset(prefix, key) {
  var samples = {
    cooling: 'Refrigerator fresh-food compartment warm at 52F while freezer is cold; ice maker stopped.',
    leak: 'Standing water in bottom of tub with flashing drain/flood code on display.',
    heat: 'Appliance runs and spins/glows normally, producing zero heat during cycle.',
    code: 'Digital touchscreen flashing communication error code after brief power flicker.'
  };
  var inp = document.getElementById(prefix + '-input');
  if (inp) inp.value = samples[key] || '';
  renderAiDiagnosis(prefix, AI_PROFILES[key] || AI_PROFILES.code, 'Quick Preset + Laser Triage', false);
}

function runAiTextScan(prefix) {
  var inp = document.getElementById(prefix + '-input');
  var val = inp ? inp.value : '';
  renderAiDiagnosis(prefix, classifyApplianceText(val), 'Symptom Rule + Laser Triage', false);
}

function handleAiPhoto(prefix, fileInput) {
  if (!fileInput || !fileInput.files || !fileInput.files[0]) return;
  var file = fileInput.files[0];
  var reader = new FileReader();
  reader.onload = function(ev) {
    var prev = document.getElementById(prefix + '-preview');
    var dz = document.getElementById(prefix + '-dropzone');
    var pr = document.getElementById(prefix + '-drop-prompt');
    if (prev) prev.src = ev.target.result;
    if (dz) dz.classList.add('has-image');
    if (pr) {
      pr.innerHTML = '';
      var note = document.createElement('div');
      note.style.cssText = 'font-weight:800;color:#0284c7;font-size:0.83rem;';
      note.textContent = 'Scanned: ' + file.name + ' (Tap to Change)';
      pr.appendChild(note);
    }
    var inp = document.getElementById(prefix + '-input');
    var combined = ((inp ? inp.value : '') + ' ' + file.name).trim();
    renderAiDiagnosis(prefix, classifyApplianceText(combined), 'Photo Laser-Scan Triage', false);
  };
  reader.readAsDataURL(file);
}

var _activeRec = null;
function toggleAiVoice(prefix) {
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var lbl = document.getElementById(prefix + '-mic-lbl');
  var inp = document.getElementById(prefix + '-input');
  if (!SR) {
    if (inp) {
      inp.focus();
      inp.placeholder = 'Voice input uses Chrome/Edge SpeechRecognition. Type your symptom here or tap a preset above...';
    }
    showToast('Type your symptom or tap a preset in this browser.');
    return;
  }
  if (_activeRec) {
    try { _activeRec.stop(); } catch (e) {}
    _activeRec = null;
    if (lbl) lbl.textContent = 'Speak Issue';
    return;
  }
  var rec = new SR();
  rec.lang = 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  _activeRec = rec;
  rec.onstart = function() { if (lbl) lbl.textContent = 'Listening...'; };
  rec.onresult = function(ev) {
    var tr = '';
    for (var i = 0; i < ev.results.length; i++) tr += ev.results[i][0].transcript;
    if (inp) inp.value = tr;
  };
  rec.onerror = function() { _activeRec = null; if (lbl) lbl.textContent = 'Speak Issue'; };
  rec.onend = function() {
    _activeRec = null;
    if (lbl) lbl.textContent = 'Speak Issue';
    if (inp && inp.value.trim().length > 2) {
      renderAiDiagnosis(prefix, classifyApplianceText(inp.value), 'Live Voice-to-Text Triage', false);
    }
  };
  try { rec.start(); } catch (e) { _activeRec = null; }
}

function clampPct(v) { return Math.max(12, Math.min(97, Math.round(v))); }
function barCol(v) { return v >= 70 ? '#ef4444' : (v >= 45 ? '#f59e0b' : '#22d3ee'); }

function refreshWeatherRadar(prefix) {
  var tEl = document.getElementById(prefix + '-temp');
  if (!tEl) return;

  var hSel = document.getElementById(prefix + '-home-type');
  var zSel = document.getElementById(prefix + '-zip');
  var zipCode = (zSel && zSel.value) || '60540';
  var setup = HOME_SETUPS[(hSel && hSel.value) || 'suburban'] || HOME_SETUPS.suburban;
  var zInfo = IL_ZIPS[zipCode] || IL_ZIPS['60540'];
  var weather = WEATHER_CACHE[zipCode] || LIVE_WEATHER;

  tEl.textContent = Math.round(weather.tempF) + '°F';
  var fEl = document.getElementById(prefix + '-feels');
  var pEl = document.getElementById(prefix + '-precip');
  var sEl = document.getElementById(prefix + '-w-status');
  if (fEl) fEl.textContent = Math.round(weather.feelsF) + '°F';
  if (pEl) pEl.textContent = weather.precipIn.toFixed(2) + ' in';
  if (sEl) sEl.textContent = weather.label;

  var cLoad = clampPct((weather.tempF < 34 ? 46 + (34 - weather.tempF) * 1.3 : 32 + Math.max(0, weather.tempF - 70) * 1.6) * setup.cMult);
  var sLoad = clampPct((28 + weather.precipIn * 130) * setup.sMult);
  var hLoad = clampPct((34 + Math.max(0, 68 - weather.feelsF) * 0.68) * setup.hMult);

  var m1v = document.getElementById(prefix + '-m1-val');
  var m1b = document.getElementById(prefix + '-m1-bar');
  var m1t = document.getElementById(prefix + '-m1-tip');
  if (m1v) m1v.textContent = cLoad + '%';
  if (m1b) { m1b.style.width = cLoad + '%'; m1b.style.backgroundColor = barCol(cLoad); }
  if (m1t) m1t.textContent = setup.tip;

  var m2v = document.getElementById(prefix + '-m2-val');
  var m2b = document.getElementById(prefix + '-m2-bar');
  if (m2v) m2v.textContent = sLoad + '%';
  if (m2b) { m2b.style.width = sLoad + '%'; m2b.style.backgroundColor = barCol(sLoad); }

  var m3v = document.getElementById(prefix + '-m3-val');
  var m3b = document.getElementById(prefix + '-m3-bar');
  if (m3v) m3v.textContent = hLoad + '%';
  if (m3b) { m3b.style.width = hLoad + '%'; m3b.style.backgroundColor = barCol(hLoad); }

  var delay = (weather.feelsF < 18 ? 3 : 0) + (weather.precipIn > 0.15 ? 4 : 0);
  var etaEl = document.getElementById(prefix + '-eta');
  var hubEl = document.getElementById(prefix + '-hub');
  if (etaEl) etaEl.textContent = (zInfo.min + delay) + '–' + (zInfo.max + delay) + ' Mins (' + zInfo.city + ')';
  if (hubEl) hubEl.textContent = zInfo.hub;

  if (!WEATHER_CACHE[zipCode]) {
    syncIllinoisOpenMeteo(zipCode, prefix);
  }
}

async function syncIllinoisOpenMeteo(zipCode, prefix) {
  var code = zipCode || '60540';
  var targetPrefix = prefix || 'twai-home';
  var zInfo = IL_ZIPS[code] || IL_ZIPS['60540'];
  try {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + zInfo.lat + '&longitude=' + zInfo.lon + '&current=temperature_2m,apparent_temperature,precipitation&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=America%2FChicago';
    var res = await fetch(url);
    if (!res.ok) throw new Error('Weather status ' + res.status);
    var data = await res.json();
    if (data && data.current) {
      var fetched = {
        tempF: typeof data.current.temperature_2m === 'number' ? data.current.temperature_2m : 31,
        feelsF: typeof data.current.apparent_temperature === 'number' ? data.current.apparent_temperature : 23,
        precipIn: typeof data.current.precipitation === 'number' ? data.current.precipitation : 0,
        label: 'Live Open-Meteo (' + zInfo.city + ')'
      };
      WEATHER_CACHE[code] = fetched;
      if (code === '60540') LIVE_WEATHER = fetched;
    }
  } catch (err) {
    WEATHER_CACHE[code] = {
      tempF: LIVE_WEATHER.tempF,
      feelsF: LIVE_WEATHER.feelsF,
      precipIn: LIVE_WEATHER.precipIn,
      label: 'Illinois Tri-City Baseline'
    };
  }
  refreshWeatherRadar(targetPrefix);
}

function closeMobileMenu() {
  var m = document.getElementById('navMenu');
  var btn = document.getElementById('menuToggle');
  if (m) m.classList.remove('ser-active');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  var dds = document.querySelectorAll('.ser-dropdown-container.ser-mobile-open');
  for (var i = 0; i < dds.length; i++) {
    dds[i].classList.remove('ser-mobile-open');
    var trig = dds[i].querySelector('button.ea-nav-link');
    if (trig) trig.setAttribute('aria-expanded', 'false');
  }
}

function toggleMobileMenu() {
  var m = document.getElementById('navMenu');
  var btn = document.getElementById('menuToggle');
  if (!m) return;
  var isOpen = m.classList.toggle('ser-active');
  if (btn) btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

function toggleMobileDropdown(id, ev) {
  if (window.innerWidth <= 1060) {
    if (ev) ev.preventDefault();
    var el = document.getElementById(id);
    if (!el) return;
    var isOpen = el.classList.toggle('ser-mobile-open');
    var trig = el.querySelector('button.ea-nav-link');
    if (trig) trig.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }
}

function scrollToSection(id) {
  var el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function jumpToActiveAreas(cityId, ev) {
  if (ev) ev.preventDefault();
  closeMobileMenu();
  var secId = (ACTIVE_PAGE_SLUG === 'home') ? 'sec-11-home' : ('sec-10-' + ACTIVE_PAGE_SLUG);
  scrollToSection(secId);
  var btns = document.querySelectorAll('.city-btn-' + ACTIVE_PAGE_SLUG);
  for (var i = 0; i < btns.length; i++) {
    if (btns[i].textContent.toLowerCase().indexOf(cityId) !== -1) {
      highlightCity(ACTIVE_PAGE_SLUG, cityId, btns[i]);
      break;
    }
  }
}

function jumpToWarranty(ev) {
  if (ev) ev.preventDefault();
  closeMobileMenu();
  scrollToSection('sec-8-' + ACTIVE_PAGE_SLUG);
}

function toggleFlipCard(el) {
  if (el) el.classList.toggle('is-flipped');
}

function selectSymptom(slug, btnEl) {
  var btns = document.querySelectorAll('.sym-btn-' + slug);
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('is-active');
  btnEl.classList.add('is-active');
  var t = document.getElementById('sym-title-' + slug);
  var c = document.getElementById('sym-cause-' + slug);
  var p = document.getElementById('sym-part-' + slug);
  if (t) t.textContent = btnEl.getAttribute('data-label') || '';
  if (c) c.textContent = btnEl.getAttribute('data-cause') || '';
  if (p) p.textContent = btnEl.getAttribute('data-part') || '';
}

function filterHomeServices(cat, btnEl) {
  var btns = document.querySelectorAll('.home-cat-btn');
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('is-active');
  if (btnEl) btnEl.classList.add('is-active');
  var cards = document.querySelectorAll('.home-svc-card');
  for (var j = 0; j < cards.length; j++) {
    var c = cards[j].getAttribute('data-cat');
    cards[j].style.display = (cat === 'all' || c === cat) ? '' : 'none';
  }
}

function filterBrands(slug, tier, btnEl) {
  var btns = document.querySelectorAll('.brand-btn-' + slug);
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('is-active');
  if (btnEl) btnEl.classList.add('is-active');
  var cards = document.querySelectorAll('.brand-card-' + slug);
  for (var j = 0; j < cards.length; j++) {
    var t = cards[j].getAttribute('data-tier');
    cards[j].style.display = (tier === 'all' || t === tier) ? '' : 'none';
  }
}

function updateChecklistMeter(slug) {
  var rows = document.querySelectorAll('.chk-row-' + slug);
  if (!rows.length) return;
  var done = 0;
  for (var i = 0; i < rows.length; i++) if (rows[i].classList.contains('is-checked')) done++;
  var pct = Math.round((done / rows.length) * 100);
  var bar = document.getElementById('chk-bar-' + slug);
  var st = document.getElementById('chk-status-' + slug);
  if (bar) bar.style.width = pct + '%';
  if (st) st.textContent = done + ' of ' + rows.length + ' Preventative Habits Completed (' + pct + '%)';
}

function toggleCheckItem(slug, rowEl) {
  rowEl.classList.toggle('is-checked');
  rowEl.setAttribute('aria-checked', rowEl.classList.contains('is-checked') ? 'true' : 'false');
  updateChecklistMeter(slug);
}

function markAllChecklist(slug) {
  var rows = document.querySelectorAll('.chk-row-' + slug);
  for (var i = 0; i < rows.length; i++) {
    rows[i].classList.add('is-checked');
    rows[i].setAttribute('aria-checked', 'true');
  }
  updateChecklistMeter(slug);
  showToast('All 4 preventative care habits completed!');
}

function highlightCity(slug, cityId, btnEl) {
  var btns = document.querySelectorAll('.city-btn-' + slug);
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('is-active');
  if (btnEl) btnEl.classList.add('is-active');
  var cards = document.querySelectorAll('.area-card-' + slug);
  for (var j = 0; j < cards.length; j++) {
    var cid = cards[j].getAttribute('data-city');
    cards[j].style.display = (cityId === 'all' || cid === cityId) ? '' : 'none';
  }
}

function toggleFaqItem(btnEl) {
  var item = btnEl.closest('.tw-faq-item');
  if (!item) return;
  var open = item.classList.toggle('is-open');
  btnEl.setAttribute('aria-expanded', open ? 'true' : 'false');
  var ch = btnEl.querySelector('.faq-chevron');
  if (ch) ch.textContent = open ? '−' : '+';
}

window.addEventListener('DOMContentLoaded', function() {
  var b = document.body.getAttribute('data-page-slug');
  if (b) ACTIVE_PAGE_SLUG = b;

  syncIllinoisOpenMeteo('60540', 'twai-home');

  var homeInp = document.getElementById('twai-home-input');
  if (homeInp) {
    var debounceTimer = null;
    homeInp.addEventListener('input', function() {
      var val = this.value ? this.value.trim() : '';
      if (debounceTimer) clearTimeout(debounceTimer);
      if (val.length >= 3) {
        debounceTimer = setTimeout(function() {
          var prof = classifyApplianceText(val);
          renderAiDiagnosis('twai-home', prof, 'Live Symptom Analysis', true);
        }, 450);
      }
    });
  }

  document.addEventListener('keydown', function(ev) {
    if (ev.key === 'Escape') closeMobileMenu();
  });

  document.addEventListener('click', function(ev) {
    var nav = document.querySelector('.ser-navbar');
    var menu = document.getElementById('navMenu');
    if (menu && menu.classList.contains('ser-active') && nav && !nav.contains(ev.target)) {
      closeMobileMenu();
    }
  });
});
