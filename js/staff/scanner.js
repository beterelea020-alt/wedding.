/**
 * Door scanner. The signed-in door staff points the camera at a guest's QR,
 * sees whether the ticket is valid, and confirms how many people walk in.
 * Everything is decided on the server by `wedding_scan_ticket`.
 */
(() => {
  'use strict';

  const { getClient } = window.Wedding;
  const $ = (id) => document.getElementById(id);

  const SCAN_WIDTH = 640; // frames are downscaled to this width before decoding
  const SEARCH_DELAY_MS = 250;
  const STATUS_TEXT = {
    valid: 'تذكرة صالحة',
    used: 'اتستخدمت قبل كده',
    invalid: 'تذكرة غير صالحة',
    declined: 'اعتذر عن الحضور',
  };

  const state = {
    client: null,
    paused: false, // true while a result is on screen
    code: null,    // ticket code currently displayed
    admitCount: 1, // how many people the staff is about to let in
    maxAdmit: 1,   // people of this ticket who have not come in yet
  };

  /** A QR holds a ticket URL (…/?c=CODE); a typed or pasted code works too. */
  function extractCode(text) {
    const match = text.match(/[?&]c=([a-z0-9]+)/i);
    return match ? match[1] : text.trim();
  }

  // ---------- Camera ----------

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const video = $('v');
      video.srcObject = stream;
      await video.play();
      scanLoop();
    } catch {
      $('cam').hidden = true; // no camera: the name search below still works
    }
  }

  function scanLoop() {
    const video = $('v');
    if (!state.paused && video.readyState === 4) {
      const canvas = $('cv');
      const scale = Math.min(1, SCAN_WIDTH / video.videoWidth);
      canvas.width = video.videoWidth * scale;
      canvas.height = video.videoHeight * scale;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(image.data, image.width, image.height);
      if (found && found.data) {
        state.paused = true;
        processScan(found.data, 0);
      }
    }
    requestAnimationFrame(scanLoop);
  }

  // ---------- Ticket check ----------

  /** Looks the ticket up (admit = 0) or lets `admit` people in (admit > 0). */
  async function processScan(text, admit = 0) {
    state.code = extractCode(text);
    const { data, error } = await state.client.rpc('wedding_scan_ticket', {
      p_code: state.code,
      p_admit: admit,
    });
    if (error) {
      state.paused = false;
      return alert('مفيش صلاحية — سجّل دخول بحساب البوابة');
    }
    renderResult(data, admit > 0);
  }

  function setAdmitCount(count) {
    state.admitCount = Math.min(state.maxAdmit, Math.max(1, count));
    $('ok').textContent = `تمام — دخّلهم (${state.admitCount})`;
  }

  function renderResult(result, justAdmitted) {
    const isGood = result.state === 'valid' || justAdmitted;
    navigator.vibrate?.(isGood ? 60 : [80, 60, 80]);

    $('res').className = `result ${isGood ? 'result--ok' : 'result--bad'}`;
    $('res').style.display = 'flex';
    $('ic').textContent = isGood ? '✓' : '✕';
    $('st').textContent = justAdmitted ? 'تم الدخول ✓' : STATUS_TEXT[result.state];
    $('nm').textContent = result.name || '';

    const hasParty = result.party != null;
    $('pn').textContent = hasParty ? result.party : '';
    $('sub').textContent = hasParty ? `أفراد · دخل ${result.admitted}` : '';

    // Only a still-valid ticket can be confirmed.
    $('adm').style.display = result.state === 'valid' && !justAdmitted ? 'flex' : 'none';
    state.maxAdmit = Math.max(1, (result.party || 1) - (result.admitted || 0));
    setAdmitCount(state.maxAdmit);
  }

  function nextTicket() {
    $('res').style.display = 'none';
    state.paused = false;
  }

  // ---------- Search by name (fallback when the camera isn't working) ----------

  async function searchGuests(text) {
    const hits = $('hits');
    hits.innerHTML = '';
    if (text.length < 2) return;

    const { data } = await state.client
      .from('wedding_guests')
      .select('full_name, party_size, code')
      .eq('attending', true)
      .ilike('full_name', `%${text}%`)
      .limit(8);

    (data || []).forEach((guest) => {
      const button = document.createElement('button');
      button.className = 'hit';
      button.textContent = `${guest.full_name} · ${guest.party_size}`;
      button.addEventListener('click', () => {
        state.paused = true;
        processScan(guest.code, 0);
      });
      hits.appendChild(button);
    });
  }

  // ---------- Sign in + start-up ----------

  function showScanner() {
    $('login').hidden = true;
    $('app').hidden = false;
    startCamera();
  }

  async function signIn() {
    const { error } = await state.client.auth.signInWithPassword({
      email: $('em').value.trim(),
      password: $('pw').value,
    });
    if (error) return alert('الإيميل أو الباسورد غلط');
    showScanner();
  }

  async function init() {
    state.client = await getClient();

    $('go').addEventListener('click', signIn);
    $('ok').addEventListener('click', () => processScan(state.code, state.admitCount));
    $('m').addEventListener('click', () => setAdmitCount(state.admitCount - 1));
    $('p').addEventListener('click', () => setAdmitCount(state.admitCount + 1));
    $('nx').addEventListener('click', nextTicket);
    $('res').addEventListener('click', (event) => {
      // Tapping the coloured background also moves on (once nothing is left to confirm).
      if (event.target === $('res') && $('adm').style.display === 'none') nextTicket();
    });

    let searchTimer;
    $('q').addEventListener('input', (event) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => searchGuests(event.target.value.trim()), SEARCH_DELAY_MS);
    });

    const { data } = await state.client.auth.getSession();
    if (data.session) showScanner();
  }

  init();

  // Exposed for automated tests and console debugging only.
  window.Gate = { processScan };
})();
