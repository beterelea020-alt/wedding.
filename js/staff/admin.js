/**
 * Couple's dashboard: guest list, gifts (with the "open the gift" reveal),
 * guest photos, zaghrouta recordings, and the door scanner.
 * Only accounts allowed by the `wedding_is_staff(true)` database rule can read any of this.
 */
(() => {
  'use strict';

  const { getClient, escapeHtml: esc, drawQR, ticketUrl, downloadBlob } = window.Wedding;
  const $ = (id) => document.getElementById(id);

  const BUCKET = { photos: 'wedding-photos', receipts: 'wedding-receipts', voice: 'wedding-audio' };
  const DB_PAGE_SIZE = 1000;          // PostgREST returns at most this many rows per request
  const SIGNED_URL_SECONDS = 3600;
  const PHOTOS_PER_PAGE = 60;
  const ZIP_PHOTOS_PER_FILE = 80;
  const ZIP_PARALLEL_DOWNLOADS = 6;
  const PAYMENT_LABEL = { instapay: 'إنستا باي', vodafone: 'فودافون كاش', bank: 'تحويل بنكي' };

  const state = {
    client: null,
    settings: null,
    guests: [],
    gifts: [],
    photos: [],
    voices: [],
    receiptUrls: {}, // receipt path -> signed URL
    photosShown: 0,
  };

  // ---------- Data access ----------

  /** Reads a whole table, newest first, following the 1000-row page limit. */
  async function fetchAll(table) {
    const rows = [];
    for (let from = 0; ; from += DB_PAGE_SIZE) {
      const { data, error } = await state.client
        .from(table)
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, from + DB_PAGE_SIZE - 1);
      if (error || !data.length) break;
      rows.push(...data);
      if (data.length < DB_PAGE_SIZE) break;
    }
    return rows;
  }

  /** Returns { path: signedUrl } for private files, valid for an hour. */
  async function signedUrls(bucket, paths) {
    if (!paths.length) return {};
    const { data } = await state.client.storage.from(bucket).createSignedUrls(paths, SIGNED_URL_SECONDS);
    const urls = {};
    (data || []).forEach((entry) => { if (entry.signedUrl) urls[entry.path] = entry.signedUrl; });
    return urls;
  }

  async function loadData() {
    const [guests, gifts, photos, voices] = await Promise.all([
      fetchAll('wedding_guests'),
      fetchAll('wedding_gifts'),
      fetchAll('wedding_photos'),
      fetchAll('wedding_voice_entries'),
    ]);
    Object.assign(state, { guests, gifts, photos, voices });

    renderStats();
    renderGuests();
    renderGifts();
    renderPhotos({ reset: true });
    renderVoices();
  }

  // ---------- Overview ----------

  function renderStats() {
    const { guests, gifts, photos, voices, settings } = state;
    const attending = guests.filter((guest) => guest.attending);
    const booked = attending.reduce((sum, guest) => sum + guest.party_size, 0);
    const admitted = guests.reduce((sum, guest) => sum + guest.admitted, 0);
    const giftTotal = gifts.reduce((sum, gift) => sum + (Number(gift.amount) || 0), 0);

    const stats = [
      [booked, 'أفراد محجوزين'],
      [Math.max(0, settings.capacity - booked), 'أماكن متبقية'],
      [admitted, 'دخلوا القاعة'],
      [guests.length - attending.length, 'اعتذروا'],
      [attending.length, 'عدد الحجوزات'],
      [gifts.length, 'نقطة وصلت'],
      [giftTotal, 'إجمالي النقطة (جنيه)'],
      [photos.length, 'صور وصلت'],
      [voices.length, 'تسجيلات زغروطة'],
    ];
    $('stats').innerHTML = stats
      .map(([value, label]) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`)
      .join('');

    $('fill').style.width = `${Math.min(100, (booked / settings.capacity) * 100)}%`;
    $('fillT').textContent = `${booked} من ${settings.capacity}`;
    $('cap').value = settings.capacity;
    $('tog').textContent = settings.rsvp_open ? 'مفتوح ✓ (اضغط للقفل)' : 'مقفول (اضغط للفتح)';
  }

  async function updateSettings(changes) {
    const { error } = await state.client.from('wedding_settings').update(changes).eq('id', 1);
    if (error) return alert('فشل الحفظ');
    Object.assign(state.settings, changes);
    renderStats();
  }

  function saveCapacity() {
    const capacity = parseInt($('cap').value, 10);
    if (capacity > 0) updateSettings({ capacity });
  }

  const toggleRsvp = () => updateSettings({ rsvp_open: !state.settings.rsvp_open });

  // ---------- Guests ----------

  const whatsappNumber = (phone) => (phone.startsWith('0') ? `2${phone}` : phone); // Egypt country code

  function guestRow(guest) {
    const status = guest.attending
      ? `<span class="tag tag--yes">${guest.party_size} أفراد</span>`
      : '<span class="tag tag--no">اعتذر</span>';
    const detail = esc(guest.phone) + (guest.attending ? ` · دخل ${guest.admitted}/${guest.party_size}` : '');

    const ticketActions = guest.attending
      ? `<button class="btn btn--ghost" data-copy="${guest.code}" title="نسخ رابط التذكرة">🔗</button>
         <button class="btn btn--ghost" data-q="${guest.code}" data-n="${esc(guest.full_name)}" data-p="${guest.party_size}">QR</button>
         <a class="btn btn--ghost" target="_blank" rel="noopener"
            href="https://wa.me/${whatsappNumber(guest.phone)}?text=${encodeURIComponent(`تذكرة دخول الفرح 🎟️\n${ticketUrl(guest.code)}`)}">💬</a>`
      : '';

    return `<div class="item">
      <div><span class="name">${esc(guest.full_name)}</span> ${status}
        <small dir="ltr" style="text-align:right">${detail}</small></div>
      <div class="actions">${ticketActions}
        <button class="btn btn--ghost" data-delete="${guest.id}" title="إلغاء الحجز">🗑</button></div>
    </div>`;
  }

  function renderGuests() {
    const term = $('q').value.trim().toLowerCase();
    const matches = state.guests.filter(
      (guest) => !term || guest.full_name.toLowerCase().includes(term) || guest.phone.includes(term),
    );
    $('gl').innerHTML = matches.map(guestRow).join('') || '<p class="item">لسه مفيش حجوزات</p>';
  }

  async function onGuestAction(event) {
    const button = event.target.closest('button');
    if (!button) return;
    const { q, copy, delete: guestId } = button.dataset;

    if (q) return showQr({ code: q, name: button.dataset.n, party: button.dataset.p });

    if (copy) {
      await navigator.clipboard.writeText(ticketUrl(copy));
      button.textContent = '✓';
      return;
    }

    if (guestId && confirm('تلغي الحجز ده؟ الأماكن هترجع متاحة.')) {
      const { error } = await state.client.from('wedding_guests').delete().eq('id', guestId);
      if (error) return alert('فشل');
      state.guests = state.guests.filter((guest) => guest.id !== guestId);
      renderStats();
      renderGuests();
    }
  }

  /** Spreadsheet export; the BOM makes Excel read the Arabic text correctly. */
  function exportCsv() {
    const header = ['الاسم', 'الموبايل', 'الحالة', 'عدد الأفراد', 'دخل', 'رابط التذكرة'];
    const rows = state.guests.map((guest) => [
      guest.full_name, guest.phone, guest.attending ? 'حاضر' : 'اعتذر',
      guest.party_size, guest.admitted, guest.attending ? ticketUrl(guest.code) : '',
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    downloadBlob(new Blob([`﻿${csv}`], { type: 'text/csv' }), 'guests.csv');
  }

  // ---------- Overlay (QR code and gift reveal) ----------

  const overlay = () => $('ov');

  function openOverlay(content) {
    overlay().style.display = 'flex';
    overlay().replaceChildren(...[].concat(content));
  }

  function closeOverlay() {
    overlay().style.display = 'none';
    overlay().replaceChildren();
  }

  function closeButton() {
    const button = document.createElement('button');
    button.id = 'cl';
    button.className = 'btn btn--ghost btn--block';
    button.textContent = 'إغلاق';
    button.addEventListener('click', closeOverlay);
    return button;
  }

  function showQr({ code, name, party }) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<h2>${esc(name)}</h2><p style="color:var(--ink-soft)">${esc(party)} أفراد</p>`;

    const qr = drawQR(ticketUrl(code), 320);
    qr.style.cssText = 'display:block;margin:1rem auto;max-width:100%';
    card.append(qr, closeButton());
    openOverlay(card);
  }

  // ---------- Gifts ----------

  async function renderGifts() {
    const receiptPaths = state.gifts.filter((gift) => gift.receipt_path).map((gift) => gift.receipt_path);
    state.receiptUrls = await signedUrls(BUCKET.receipts, receiptPaths);

    $('fl').innerHTML = state.gifts
      .map((gift, index) => `<button class="gift${gift.received ? ' gift--opened' : ''}" data-i="${index}">
          <span class="gift__icon">${gift.received ? '💌' : '🎁'}</span>
          <span class="name">${esc(gift.full_name)}</span>
          <small>${new Date(gift.created_at).toLocaleDateString('ar-EG')}</small>
        </button>`)
      .join('') || '<p class="item" style="grid-column:1/-1">لسه مفيش نقطة</p>';
  }

  /** A burst of hearts flying out from the middle of the screen. */
  function burstHearts() {
    const symbols = ['❤', '💛', '🤍', '✨'];
    for (let i = 0; i < 44; i++) {
      const heart = document.createElement('span');
      heart.className = 'heart';
      heart.textContent = symbols[i % symbols.length];
      document.body.appendChild(heart);

      const angle = Math.random() * Math.PI * 2;
      const distance = 140 + Math.random() * 320;
      const dx = Math.cos(angle) * distance;
      const dy = Math.sin(angle) * distance - 120; // drift upwards
      const scale = 0.8 + Math.random() * 1.2;
      const tilt = Math.random() * 80 - 40;

      heart.animate(
        [
          { transform: 'translate(-50%, -50%) scale(.3)', opacity: 1 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${scale}) rotate(${tilt}deg)`, opacity: 0 },
        ],
        { duration: 1400 + Math.random() * 900, easing: 'cubic-bezier(.1,.7,.3,1)' },
      ).onfinish = () => heart.remove();
    }
  }

  /** Step 1 of the reveal: a gift box that shakes and "explodes" when tapped. */
  function openGift(index) {
    const gift = state.gifts[index];
    const box = document.createElement('div');
    box.id = 'bomb';
    box.className = 'bomb';
    box.textContent = '🎁';
    const hint = document.createElement('p');
    hint.className = 'overlay__hint';
    hint.textContent = 'اضغط عشان تفتحها 💝';
    openOverlay([box, hint, closeButton()]);

    let opened = false;
    box.addEventListener('click', () => {
      if (opened) return;
      opened = true;
      navigator.vibrate?.([60, 40, 120]);
      box.animate(
        [
          { transform: 'rotate(0) scale(1)' },
          { transform: 'rotate(-10deg) scale(1.15)' },
          { transform: 'rotate(10deg) scale(1.25)' },
          { transform: 'rotate(-10deg) scale(1.35)' },
          { transform: 'scale(2.6)', opacity: 0 },
        ],
        { duration: 1000, easing: 'ease-in' },
      ).onfinish = () => {
        burstHearts();
        showGiftCard(gift);
      };
    });
  }

  /** Step 2: the card with the sender, message and transfer screenshot. */
  function showGiftCard(gift) {
    const receiptUrl = state.receiptUrls[gift.receipt_path];
    const meta = [gift.amount ? `${gift.amount} جنيه` : '', PAYMENT_LABEL[gift.method] || ''].filter(Boolean).join(' · ');

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <p style="font-size:.75rem;letter-spacing:.25em;color:var(--muted)">نقطة من</p>
      <h2>${esc(gift.full_name)}</h2>
      <p style="margin-top:.3rem;font-size:.82rem;color:var(--ink-soft)">${esc(meta)}</p>
      ${gift.message ? `<div class="quote">${esc(gift.message)}</div>` : ''}
      ${receiptUrl ? `<a href="${receiptUrl}" target="_blank" rel="noopener"><img src="${receiptUrl}" alt="صورة التحويل"></a>` : ''}`;

    const received = document.createElement('button');
    received.id = 'rc';
    received.className = 'btn btn--block';
    received.style.marginTop = '1rem';
    received.textContent = gift.received ? '✓ اتسجلت كمستلمة' : 'استلمتها ✓';
    received.addEventListener('click', async () => {
      const { error } = await state.client.from('wedding_gifts').update({ received: true }).eq('id', gift.id);
      if (error) return alert('فشل');
      gift.received = true;
      renderGifts();
      closeOverlay();
    });

    const close = closeButton();
    close.style.marginTop = '.5rem';
    card.append(received, close);
    openOverlay(card);
  }

  // ---------- Photos ----------

  async function renderPhotos({ reset }) {
    if (reset) {
      state.photosShown = 0;
      $('pg').innerHTML = '';
    }
    const batch = state.photos.slice(state.photosShown, state.photosShown + PHOTOS_PER_PAGE);
    const urls = await signedUrls(BUCKET.photos, batch.map((photo) => photo.path));

    batch.forEach((photo) => {
      const image = document.createElement('img');
      image.loading = 'lazy';
      image.alt = image.title = photo.uploader;
      image.src = urls[photo.path] || '';
      $('pg').appendChild(image);
    });
    state.photosShown += batch.length;
    $('more').hidden = state.photosShown >= state.photos.length;

    const uploaders = new Set(state.photos.map((photo) => photo.uploader));
    const megabytes = state.photos.reduce((sum, photo) => sum + (photo.bytes || 0), 0) / 1048576;
    $('pinfo').innerHTML = `<span class="name">${state.photos.length} صورة من ${uploaders.size} شخص</span><small>${megabytes.toFixed(0)} MB</small>`;
  }

  /** Downloads every photo into ZIP files of 80 photos, one folder per guest. */
  async function downloadAllPhotos() {
    const { photos } = state;
    if (!photos.length) return;

    const button = $('zip');
    button.disabled = true;
    let done = 0;

    for (let start = 0; start < photos.length; start += ZIP_PHOTOS_PER_FILE) {
      const part = photos.slice(start, start + ZIP_PHOTOS_PER_FILE);
      const zip = new JSZip();

      for (let i = 0; i < part.length; i += ZIP_PARALLEL_DOWNLOADS) {
        await Promise.all(part.slice(i, i + ZIP_PARALLEL_DOWNLOADS).map(async (photo) => {
          const { data } = await state.client.storage.from(BUCKET.photos).download(photo.path);
          if (data) {
            const folder = photo.uploader.replace(/[\\/:*?"<>|]/g, '_');
            zip.folder(folder).file(photo.path.split('/').pop(), data);
          }
          done++;
          $('zmsg').textContent = `بنجهّز الصور... ${done} / ${photos.length}`;
        }));
      }

      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      downloadBlob(blob, `wedding-photos-${start / ZIP_PHOTOS_PER_FILE + 1}.zip`);
      await new Promise((resolve) => setTimeout(resolve, 800)); // let the browser start each download
    }

    $('zmsg').textContent = `خلص ✓ نزل ${Math.ceil(photos.length / ZIP_PHOTOS_PER_FILE)} ملف ZIP`;
    button.disabled = false;
  }

  // ---------- Voice recordings ----------

  function renderVoices() {
    $('vl').innerHTML = state.voices
      .map((voice, index) => `<div class="item">
          <div><span class="name">${esc(voice.guest_name)}</span> <span class="tag">${voice.score}/100</span>
            <small>${Math.round(voice.duration_seconds)} ثانية · ${new Date(voice.created_at).toLocaleDateString('ar-EG')}</small></div>
          <div class="actions"><button class="btn btn--ghost" data-v="${index}">▶ سماع</button></div>
        </div>`)
      .join('') || '<p class="item">لسه مفيش تسجيلات</p>';
  }

  async function playVoice(event) {
    const button = event.target.closest('button');
    if (!button || button.dataset.v == null) return;

    const voice = state.voices[button.dataset.v];
    button.disabled = true;
    const { data, error } = await state.client.storage.from(BUCKET.voice).createSignedUrl(voice.audio_path, SIGNED_URL_SECONDS);
    button.disabled = false;
    if (error || !data) return alert('مقدرتش أفتح التسجيل');

    const audio = document.createElement('audio');
    audio.controls = true;
    audio.autoplay = true;
    audio.src = data.signedUrl;
    audio.style.maxWidth = '14rem';
    button.replaceWith(audio);
  }

  // ---------- Tabs ----------

  function selectTab(id) {
    document.querySelectorAll('#tabs button').forEach((tab) => tab.classList.toggle('on', tab.dataset.t === id));
    document.querySelectorAll('.pane').forEach((pane) => pane.classList.toggle('on', pane.id === id));
    // The scanner (and its camera) only runs while its tab is open.
    $('sf').src = id === 's' ? 'scanner.html' : 'about:blank';
  }

  // ---------- Sign in + start-up ----------

  async function enterDashboard() {
    const { data, error } = await state.client.from('wedding_settings').select('*').single();
    if (error || !data) {
      $('msg').textContent = 'الحساب ده مش أدمن';
      await state.client.auth.signOut();
      return;
    }
    state.settings = data;
    $('login').hidden = true;
    $('app').hidden = false;
    await loadData();
  }

  async function signIn() {
    const { error } = await state.client.auth.signInWithPassword({
      email: $('em').value.trim(),
      password: $('pw').value,
    });
    if (error) return ($('msg').textContent = 'الإيميل أو الباسورد غلط');
    await enterDashboard();
  }

  async function init() {
    state.client = await getClient();

    $('go').addEventListener('click', signIn);
    $('tabs').addEventListener('click', (event) => {
      const tab = event.target.closest('button');
      if (tab) selectTab(tab.dataset.t);
    });
    $('saveCap').addEventListener('click', saveCapacity);
    $('tog').addEventListener('click', toggleRsvp);
    $('q').addEventListener('input', renderGuests);
    $('gl').addEventListener('click', onGuestAction);
    $('csv').addEventListener('click', exportCsv);
    $('fl').addEventListener('click', (event) => {
      const gift = event.target.closest('.gift');
      if (gift) openGift(Number(gift.dataset.i));
    });
    $('more').addEventListener('click', () => renderPhotos({ reset: false }));
    $('zip').addEventListener('click', downloadAllPhotos);
    $('vl').addEventListener('click', playVoice);
    overlay().addEventListener('click', (event) => { if (event.target === overlay()) closeOverlay(); });

    const { data } = await state.client.auth.getSession();
    if (data.session) await enterDashboard();
  }

  init();
})();
