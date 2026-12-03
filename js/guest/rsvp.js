/**
 * RSVP section: register name + party size, show the QR ticket, respect the hall limit.
 * Talks to Supabase through the `wedding_submit_rsvp` / `wedding_seats_left` functions.
 */
(() => {
  'use strict';

  const { getClient, toast, store, toWesternDigits, drawQR, ticketUrl } = window.Wedding;
  const { couple, dateText } = window.WEDDING_CONFIG;
  const $ = (id) => document.getElementById(id);

  const KEY = { ticket: 'wx_ticket', declined: 'wx_declined', name: 'wx_name' };
  const LOW_SEATS_NOTICE_AT = 30; // start showing "N seats left" at this number
  const DEFAULT_MAX_PARTY = 6;    // used until the server tells us the real limit

  const state = {
    attending: true,
    party: 2,
    seatsLeft: null,
    maxParty: DEFAULT_MAX_PARTY, // per booking, from wedding_settings.max_party
    open: true,                  // false when the couple closed registration
  };

  // ---------- Attendance toggle + party size ----------

  function renderAttendance() {
    $('rsvpYes').classList.toggle('on', state.attending);
    $('rsvpNo').classList.toggle('on', !state.attending);
    $('rsvpNo').classList.toggle('no', !state.attending);
    $('partyRow').style.display = state.attending ? 'flex' : 'none';
    $('rsvpSend').lastChild.textContent = state.attending ? ' احجز مكاني' : ' ابلغ العروسين';
  }

  function setAttending(value) {
    state.attending = value;
    renderAttendance();
  }

  const renderParty = () => { $('pVal').textContent = state.party; };

  /** Largest party the guest may pick right now (per-booking limit, and the seats still free). */
  function maxAllowedParty() {
    const left = state.seatsLeft;
    return left !== null && left > 0 ? Math.min(state.maxParty, left) : state.maxParty;
  }

  function changeParty(delta) {
    const max = maxAllowedParty();
    const seatsAreTight = state.seatsLeft !== null && state.seatsLeft < state.maxParty;
    if (delta > 0 && state.party >= max && seatsAreTight) toast(`متبقي ${state.seatsLeft} أماكن بس`);
    state.party = Math.min(max, Math.max(1, state.party + delta));
    renderParty();
  }

  // ---------- Seats left / registration status ----------

  /** Asks the server for the seats left, the party limit and whether registration is open. */
  async function refreshInfo() {
    const client = await getClient();
    const { data } = await client.rpc('wedding_public_info');
    if (!data || typeof data.left !== 'number') return;

    state.seatsLeft = data.left;
    state.maxParty = data.max_party;
    state.open = data.open;

    const hasTicket = Boolean(store.get(KEY.ticket));
    const blocked = !hasTicket && (!state.open || state.seatsLeft <= 0);
    if (blocked) {
      $('seatsNote').textContent = '';
      $('rsvpSend').disabled = true;
      $('rsvpSend').textContent = state.open ? 'الأماكن خلصت' : 'الحجز اتقفل';
      return;
    }

    $('seatsNote').textContent =
      state.seatsLeft <= LOW_SEATS_NOTICE_AT ? `متبقي ${state.seatsLeft} مكان بس` : '';
    if (state.party > maxAllowedParty()) {
      state.party = maxAllowedParty();
      renderParty();
    }
  }

  // ---------- Ticket ----------

  function showTicket(ticket) {
    $('how').style.display = 'none';
    $('rsvpForm').style.display = 'none';
    $('ticketBox').style.display = 'block';
    $('tName').textContent = ticket.name;
    $('tParty').textContent = ticket.party;

    const qrBox = $('qrBox');
    qrBox.innerHTML = '';
    qrBox.appendChild(drawQR(ticketUrl(ticket.code), 620));

    $('saveTicket').onclick = async () => {
      const blob = await buildTicketImage(ticket);
      window.Wedding.downloadBlob(blob, 'wedding-ticket.png');
    };
    const message = `تذكرة دخول الفرح 🎟️\n${ticketUrl(ticket.code)}`;
    $('shareTicket').href = `https://wa.me/?text=${encodeURIComponent(message)}`;
  }

  function showDeclined() {
    $('how').style.display = 'none';
    $('rsvpForm').style.display = 'none';
    $('declinedBox').style.display = 'block';
  }

  /** Renders the ticket as a shareable PNG (names, date, QR, party size). */
  async function buildTicketImage(ticket) {
    await document.fonts.ready;
    const width = 900;
    const height = 1300;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const centerX = width / 2;

    ctx.fillStyle = '#5A2A22';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#F7F1E4';
    ctx.fillRect(36, 36, width - 72, height - 72);
    ctx.strokeStyle = '#B58A45';
    ctx.lineWidth = 3;
    ctx.strokeRect(60, 60, width - 120, height - 120);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#8A5A3C';
    ctx.font = '28px Manrope';
    ctx.fillText('WEDDING TICKET', centerX, 150);

    ctx.fillStyle = '#6B2A22';
    ctx.font = '110px Marcellus';
    ctx.fillText(couple[0].toUpperCase(), centerX, 290);
    ctx.fillStyle = '#B58A45';
    ctx.font = 'italic 60px Marcellus';
    ctx.fillText('&', centerX, 360);
    ctx.fillStyle = '#6B2A22';
    ctx.font = '110px Marcellus';
    ctx.fillText(couple[1].toUpperCase(), centerX, 480);

    ctx.fillStyle = '#3B1A16';
    ctx.font = '34px "Noto Kufi Arabic"';
    ctx.fillText(dateText, centerX, 550);
    ctx.drawImage(drawQR(ticketUrl(ticket.code), 520), 190, 600, 520, 520);
    ctx.font = '38px "Noto Kufi Arabic"';
    ctx.fillText(`${ticket.name} · ${ticket.party} أفراد`, centerX, 1190);

    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  // ---------- Submit ----------

  async function submit() {
    if ($('hpot').value) return; // honeypot: real people leave it empty

    const name = $('rsvpName').value.trim();
    const phone = toWesternDigits($('rsvpPhone').value).replace(/\D/g, '');
    if (name.length < 2) return toast('من فضلك اكتب اسمك ♡');
    if (phone.length < 10) return toast('اكتب رقم موبايل صحيح');

    const button = $('rsvpSend');
    button.disabled = true;
    let reply;
    try {
      const client = await getClient();
      const { data, error } = await client.rpc('wedding_submit_rsvp', {
        p_name: name,
        p_phone: phone,
        p_attending: state.attending,
        p_party: state.party,
      });
      if (error || !data) throw error || new Error('empty reply');
      reply = data;
    } catch {
      return toast('حصلت مشكلة، جرّب تاني');
    } finally {
      button.disabled = false;
    }

    switch (reply.error) {
      case 'duplicate':
        return toast('الرقم ده مسجل قبل كده — افتح التذكرة من نفس الموبايل');
      case 'limited': // only a few seats remain: lower the party to what is left
        state.party = Math.max(1, reply.left);
        renderParty();
        refreshInfo().catch(() => {});
        return toast(`متبقي ${reply.left} أماكن بس — عدّلنا العدد، اضغط احجز تاني`);
      case 'full':
        return toast('للأسف الأماكن خلصت ♡');
      case 'closed':
        return toast('الحجز اتقفل');
    }

    store.set(KEY.name, name);
    if (reply.attending) {
      store.set(KEY.ticket, reply);
      showTicket(reply);
    } else {
      store.set(KEY.declined, 1);
      showDeclined();
      $('gift').scrollIntoView({ behavior: 'smooth' });
    }
  }

  // ---------- Start-up ----------

  function init() {
    $('rsvpYes').addEventListener('click', () => setAttending(true));
    $('rsvpNo').addEventListener('click', () => setAttending(false));
    $('pMinus').addEventListener('click', () => changeParty(-1));
    $('pPlus').addEventListener('click', () => changeParty(+1));
    $('rsvpSend').addEventListener('click', submit);

    // Remember the guest's name and reuse it in the gift and photo forms.
    const savedName = store.get(KEY.name);
    const nameFields = ['rsvpName', 'giftName', 'phName'];
    if (savedName) nameFields.forEach((id) => { $(id).value = savedName; });
    $('rsvpName').addEventListener('change', (event) => {
      ['giftName', 'phName'].forEach((id) => { if (!$(id).value) $(id).value = event.target.value; });
    });

    // Returning guests see their ticket straight away.
    const savedTicket = store.get(KEY.ticket);
    if (savedTicket) showTicket(savedTicket);
    else if (store.get(KEY.declined)) showDeclined();

    refreshInfo().catch(() => {});
  }

  init();
})();
