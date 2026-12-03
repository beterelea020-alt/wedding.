/**
 * Gift (نقطة) section: show the payment details, then let the guest send their
 * name, amount, a message and the transfer screenshot to the couple.
 */
(() => {
  'use strict';

  const { getClient, toast, toWesternDigits, shrinkImage, newId } = window.Wedding;
  const { payment } = window.WEDDING_CONFIG;
  const $ = (id) => document.getElementById(id);

  const RECEIPT = { bucket: 'wedding-receipts', maxEdge: 1600, quality: 0.85 };

  /** An error whose message is safe and clear enough to show to the guest. */
  class FriendlyError extends Error {}

  let method = 'instapay'; // 'instapay' | 'vodafone' | 'bank'

  function selectMethod(next) {
    method = next;
    $('mVal').textContent = payment[next];
    document.querySelectorAll('#mSeg button').forEach((button) => {
      button.classList.toggle('on', button.dataset.m === next);
    });
  }

  async function copyPaymentDetails() {
    await navigator.clipboard.writeText(payment[method]);
    toast('اتنسخ ✓');
  }

  /** Uploads the receipt image and returns its storage path, or null if there is none. */
  async function uploadReceipt(client, file) {
    if (!file) return null;
    const blob = await shrinkImage(file, RECEIPT.maxEdge, RECEIPT.quality);
    if (!blob) throw new FriendlyError('الصورة مش مدعومة');

    const path = `${newId()}.jpg`;
    const { error } = await client.storage.from(RECEIPT.bucket).upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw new FriendlyError('الرفع فشل، جرّب تاني');
    return path;
  }

  async function submit() {
    const name = $('giftName').value.trim();
    if (name.length < 2) return toast('اكتب اسمك ♡');

    const button = $('giftSend');
    button.disabled = true;
    try {
      const client = await getClient();
      const receiptPath = await uploadReceipt(client, $('giftFile').files[0]);

      const amount = parseFloat(toWesternDigits($('giftAmt').value));
      const { error } = await client.from('wedding_gifts').insert({
        full_name: name,
        amount: Number.isNaN(amount) ? null : amount,
        receipt_path: receiptPath,
        method,
        message: $('giftMsg').value.trim() || null,
      });
      if (error) throw error;

      $('giftForm').style.display = 'none';
      $('giftDone').style.display = 'block';
    } catch (error) {
      toast(error instanceof FriendlyError ? error.message : 'حصلت مشكلة، جرّب تاني');
    } finally {
      button.disabled = false;
    }
  }

  function init() {
    document.querySelectorAll('#mSeg button').forEach((button) => {
      button.addEventListener('click', () => selectMethod(button.dataset.m));
    });
    $('mCopy').addEventListener('click', copyPaymentDetails);
    $('giftSend').addEventListener('click', submit);
    selectMethod('instapay');
  }

  init();
})();
