/**
 * Helpers shared by the guest page (index.html) and the staff pages
 * (scanner.html, admin.html). Exposes a single global: window.Wedding.
 */
(() => {
  'use strict';

  // QR colours match the invitation palette (dark ink on warm paper).
  const QR_INK = '#3B1A16';
  const QR_PAPER = '#F7F1E4';

  // ---------- Supabase ----------

  let clientPromise = null;

  /** Builds (once) a Supabase client from the Vercel `/api/supabase-config` endpoint. */
  function getClient() {
    if (!clientPromise) {
      clientPromise = fetch('/api/supabase-config', { headers: { Accept: 'application/json' } })
        .then((response) => response.json())
        .then((config) => window.supabase.createClient(config.url, config.publishableKey))
        .catch((error) => {
          clientPromise = null; // allow a retry on the next call
          throw error;
        });
    }
    return clientPromise;
  }

  // ---------- Text helpers ----------

  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

  /** Escapes user-provided text before it is placed inside innerHTML. */
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"]/g, (char) => HTML_ESCAPES[char]);
  }

  /** Converts Arabic-Indic digits (٠١٢…) to 0123… so numbers can be parsed. */
  function toWesternDigits(text) {
    return text.replace(/[٠-٩]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
  }

  // ---------- Browser storage (safe in private mode) ----------

  const store = {
    get(key) {
      try {
        return JSON.parse(localStorage.getItem(key));
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* storage unavailable: ignore */
      }
    },
  };

  // ---------- UI ----------

  let toastTimer;

  /** Shows a short message at the bottom of the screen. */
  function toast(message) {
    let element = document.getElementById('wxToast');
    if (!element) {
      element = document.createElement('div');
      element.id = 'wxToast';
      element.className = 'wx-toast';
      element.setAttribute('role', 'status');
      document.body.appendChild(element);
    }
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 3400);
  }

  /** Triggers a browser download for a Blob. */
  function downloadBlob(blob, filename) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // ---------- Tickets / QR ----------

  /** The URL encoded in a ticket's QR code. The scanner only needs the `c` value. */
  const ticketUrl = (code) => `${location.origin}/?c=${code}`;

  /** Draws a QR code onto a new <canvas> (plain squares scan most reliably). */
  function drawQR(text, size) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();

    const modules = qr.getModuleCount();
    const quietZone = 2;
    const total = modules + quietZone * 2;
    const cell = Math.max(2, Math.floor(size / total));

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = cell * total;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = QR_PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = QR_INK;
    for (let row = 0; row < modules; row++) {
      for (let col = 0; col < modules; col++) {
        if (qr.isDark(row, col)) ctx.fillRect((col + quietZone) * cell, (row + quietZone) * cell, cell, cell);
      }
    }
    return canvas;
  }

  // ---------- Images ----------

  /** Resizes an image file to JPEG. Resolves to a Blob, or null if the file can't be decoded. */
  async function shrinkImage(file, maxEdge, quality) {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    } catch {
      return null;
    }
  }

  const newId = () => crypto.randomUUID();

  window.Wedding = {
    getClient, escapeHtml, toWesternDigits, store, toast,
    downloadBlob, ticketUrl, drawQR, shrinkImage, newId,
  };
})();
