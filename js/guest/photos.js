/**
 * Photos section: guests pick photos they took with the couple; each one is
 * shrunk in the browser and uploaded to a private bucket only staff can read.
 */
(() => {
  'use strict';

  const { getClient, toast, shrinkImage, newId } = window.Wedding;
  const { photos: photoSettings } = window.WEDDING_CONFIG;
  const $ = (id) => document.getElementById(id);

  const BUCKET = 'wedding-photos';
  const PARALLEL_UPLOADS = 3;

  // Photos of one visit go to the same folder so they are easy to find later.
  const sessionFolder = newId().slice(0, 8);

  /** Shrinks, uploads and registers one photo. Resolves to true on success. */
  async function uploadOne(client, file, uploader) {
    const blob = await shrinkImage(file, photoSettings.maxEdge, photoSettings.quality);
    if (!blob) return false;

    const path = `${sessionFolder}/${newId()}.jpg`;
    const upload = await client.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
    if (upload.error) return false;

    const record = await client.from('wedding_photos').insert({ uploader, path, bytes: blob.size });
    return !record.error;
  }

  async function handleSelection(event) {
    const input = event.target;
    const files = [...input.files];
    if (!files.length) return;

    const uploader = $('phName').value.trim();
    if (uploader.length < 2) {
      input.value = '';
      return toast('اكتب اسمك الأول ♡');
    }

    let client;
    try {
      client = await getClient();
    } catch {
      return toast('مش قادرين نتصل دلوقتي، جرّب بعد شوية');
    }

    const bar = $('phBar').firstElementChild;
    const thumbs = files.map((file) => {
      const image = new Image();
      image.src = URL.createObjectURL(file);
      $('phGrid').appendChild(image);
      return image;
    });

    let nextIndex = 0;
    let processed = 0;
    let succeeded = 0;

    async function worker() {
      while (nextIndex < files.length) {
        const index = nextIndex++;
        if (await uploadOne(client, files[index], uploader)) {
          succeeded++;
          thumbs[index].classList.add('ok');
        }
        processed++;
        bar.style.width = `${(processed / files.length) * 100}%`;
        $('phCount').textContent = `${succeeded} / ${files.length}`;
      }
    }

    await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, worker));

    toast(succeeded === files.length
      ? 'وصلت كل الصور ❤️ شكرًا'
      : `وصل ${succeeded} من ${files.length} — جرّب الباقي تاني`);
    input.value = '';
  }

  $('phFiles').addEventListener('change', handleSelection);
})();
