/**
 * Deployment check: tells the owner, in plain Arabic, which step is missing
 * (files not deployed, SQL not run, bucket missing...).
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const NOT_DEPLOYED =
    'الملف مش على الدومين. اتأكد إنه في جذر الريبو (مش جوه فولدر) وإن Vercel خلّص deploy بحالة Ready.';

  // Each file must exist AND contain a marker, so an old copy is caught too.
  const FILE_CHECKS = [
    { label: 'الصفحة الرئيسية فيها التحديث الجديد', path: '/', marker: 'js/guest/rsvp.js',
      fix: 'الدومين لسه بيعرض index.html القديم. استبدل index.html في جذر الريبو بالجديد، واستنى Vercel، وجرّب Incognito.' },
    { label: 'js/shared.js', path: '/js/shared.js', marker: 'getClient', fix: NOT_DEPLOYED },
    { label: 'js/guest/rsvp.js', path: '/js/guest/rsvp.js', marker: 'wedding_submit_rsvp', fix: NOT_DEPLOYED },
    { label: 'css/guest.css', path: '/css/guest.css', marker: '.wx', fix: NOT_DEPLOYED },
    { label: 'scanner.html (شاشة الباب)', path: '/scanner.html', marker: 'js/staff/scanner.js', fix: NOT_DEPLOYED },
    { label: 'admin.html (لوحة العروسين)', path: '/admin.html', marker: 'js/staff/admin.js', fix: NOT_DEPLOYED },
  ];

  const TABLES = ['wedding_guests', 'wedding_gifts', 'wedding_photos', 'wedding_staff'];
  const BUCKETS = ['wedding-photos', 'wedding-receipts', 'wedding-audio'];
  const MISSING_TABLE = /not find|does not exist|relation/i;

  let problems = 0;

  function addRow(containerId, label, passed, fix) {
    if (!passed) problems++;
    const row = document.createElement('div');
    row.className = `check ${passed ? 'check--ok' : 'check--bad'}`;
    row.innerHTML = `<span class="check__icon">${passed ? '✓' : '✕'}</span>
      <div><b>${label}</b>${passed ? '' : `<small>${fix}</small>`}</div>`;
    $(containerId).appendChild(row);
  }

  /** Fetches a file bypassing the cache; resolves to its text, or null if it is missing. */
  async function fetchText(path) {
    try {
      const response = await fetch(`${path}?v=${Date.now()}`, { cache: 'no-store' });
      return response.ok ? await response.text() : null;
    } catch {
      return null;
    }
  }

  async function checkFiles() {
    for (const { label, path, marker, fix } of FILE_CHECKS) {
      const text = await fetchText(path);
      addRow('files', label, Boolean(text) && text.includes(marker), fix);
    }

    let config = null;
    try {
      config = await (await fetch('/api/supabase-config')).json();
    } catch { /* reported below */ }
    const hasConfig = Boolean(config && config.url && config.publishableKey);
    addRow('files', '/api/supabase-config بيرجّع الرابط والمفتاح', hasConfig,
      'اتأكد إن فولدر api في جذر الريبو، وإن متغيّرات Vercel (SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY) متحطوطة، وبعدها Redeploy.');
    return hasConfig ? config : null;
  }

  async function checkSupabase(config) {
    const client = supabase.createClient(config.url, config.publishableKey);

    const seats = await client.rpc('wedding_seats_left');
    const sqlRan = !seats.error && typeof seats.data === 'number';
    addRow('supabase', 'دالة الأماكن المتبقية (الـSQL اتشغّل)', sqlRan,
      `الـSQL ما اتشغّلش أو وقف بخطأ. افتح SQL Editor، الصق supabase_setup_rsvp_gifts_photos.sql كله واضغط Run، وابعتلي أي خطأ أحمر. (${seats.error ? seats.error.message : ''})`);
    if (sqlRan) addRow('supabase', `الأماكن المتبقية دلوقتي: ${seats.data}`, true, '');

    for (const table of TABLES) {
      const { error } = await client.from(table).select('id', { head: true, count: 'exact' });
      addRow('supabase', `جدول ${table}`, !(error && MISSING_TABLE.test(error.message || '')), 'الجدول مش موجود. شغّل ملف الـSQL.');
    }

    const voice = await client.from('wedding_voice_entries').select('id', { head: true, count: 'exact' });
    addRow('supabase', 'جدول الزغروطة wedding_voice_entries',
      !(voice.error && MISSING_TABLE.test(voice.error.message || '')),
      'جدول الزغروطة مش موجود. شغّل supabase_setup_voice_competition.sql.');

    for (const bucket of BUCKETS) {
      const { error } = await client.storage.from(bucket).list('', { limit: 1 });
      addRow('supabase', `بوكس التخزين ${bucket}`, !(error && /not found/i.test(error.message || '')),
        'البوكس مش موجود. شغّل ملف الـSQL المناسب.');
    }
  }

  function showSummary() {
    const summary = $('sum');
    summary.hidden = false;
    summary.className = `summary ${problems ? 'summary--bad' : 'summary--ok'}`;
    summary.textContent = problems
      ? `في ${problems} حاجة محتاجة تتصلّح (الأحمر فوق)`
      : 'كل حاجة تمام ✓ جرّب تحجز تذكرة تجريبية';
  }

  (async () => {
    const config = await checkFiles();
    if (config) await checkSupabase(config);
    showSummary();
  })();
})();
