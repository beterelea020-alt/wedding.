/**
 * The only file you need to edit for day-to-day settings.
 * Everything else in /js reads from here.
 */
window.WEDDING_CONFIG = {
  couple: ['Mohamed', 'Sara'],
  dateText: 'السبت ١١ سبتمبر ٢٠٢٧',

  // Shown to guests who want to send a gift (نقطة).
  payment: {
    instapay: 'name@instapay',
    vodafone: '01XXXXXXXXX',
    bank: 'اسم البنك — اسم صاحب الحساب — رقم الحساب / IBAN',
  },

  // Guest photos are shrunk in the browser before upload to save storage.
  photos: { maxEdge: 2400, quality: 0.86 },
};
