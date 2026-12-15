/* MADAR — WhatsApp order + tracking helper (localStorage preview).
 *
 * قيد مهم: واتساب لا يرفق ملفات صور عبر رابط wa.me. الصور تظهر في رسالة
 * الطلب كروابط نصية فقط. هذا المساعد لا يدّعي إرفاق صور.
 */
(function () {
  'use strict';

  var OWNER_WA_NUMBER = '9647733798866';
  var STORAGE_KEY = 'madar_orders_v1';

  var PAYMENT_METHODS = {
    cash: 'الدفع عند الاستلام (كاش)',
    card: 'الدفع عند الاستلام (بطاقة / كي كارد)',
    prepay: 'تحويل مسبق عبر واتساب'
  };

  var ORDER_STATUSES = [
    { id: 'received', label: 'تم الاستلام', hint: 'استلمنا طلبك ونتحقق منه' },
    { id: 'preparing', label: 'قيد التجهيز', hint: 'نجهّز منتجاتك الآن' },
    { id: 'shipping', label: 'قيد التوصيل / مع السائق', hint: 'طلبك في الطريق إليك' },
    { id: 'delivered', label: 'تم التوصيل', hint: 'استلمت طلبك — بالعافية' }
  ];

  function normalizePhone(value) {
    var digits = String(value || '').replace(/[^\d]/g, '');
    if (digits.startsWith('964')) return '0' + digits.slice(3);
    if (digits.startsWith('00964')) return '0' + digits.slice(5);
    return digits;
  }

  function fmt(value) {
    var n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString('en-US');
  }

  function absoluteImageUrl(src) {
    var raw = String(src || '').trim();
    if (!raw) return '';
    if (raw.startsWith('data:image/')) return '';
    try {
      var url = new URL(raw, window.location.href);
      url.hash = '';
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
      return '';
    } catch (e) {
      return '';
    }
  }

  function newOrderNumber() {
    var d = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var datePart = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    var rand = Math.floor(100000 + Math.random() * 900000);
    return 'MD-' + datePart + '-' + rand;
  }

  function paymentLabel(method) {
    return PAYMENT_METHODS[method] || method || PAYMENT_METHODS.cash;
  }

  function buildMessage(order) {
    var lines = ['طلب جديد من متجر MADAR 💊', '', 'رقم الطلب: ' + order.id, '', '— بيانات الزبون —'];
    var c = order.customer || {};
    lines.push('الاسم: ' + (c.fullName || '—'));
    lines.push('الهاتف: ' + (c.phone || '—'));
    lines.push('المحافظة: ' + (c.governorate || '—'));
    lines.push('الحي / المنطقة: ' + (c.district || '—'));
    lines.push('العنوان التفصيلي: ' + (c.addressDetail || '—'));
    if (c.landmark) lines.push('أقرب نقطة دالة: ' + c.landmark);
    lines.push('طريقة الدفع: ' + paymentLabel(c.paymentMethod));
    lines.push('');
    lines.push('— الطلب —');
    (order.items || []).forEach(function (item, index) {
      lines.push((index + 1) + '. ' + item.name + ' × ' + item.qty + ' = ' + fmt(item.lineTotal) + ' د.ع');
      if (item.img) lines.push('   الصورة: ' + item.img);
      else lines.push('   الصورة: (مدمجة في منتج المتجر)');
    });
    lines.push('');
    lines.push('المجموع: ' + fmt(order.total) + ' د.ع');
    if (order.pointsDiscount) lines.push('خصم النقاط: -' + fmt(order.pointsDiscount) + ' د.ع');
    if (order.points) lines.push('النقاط: ' + fmt(order.points) + ' نقطة');
    if (c.orderNotes) lines.push('ملاحظات: ' + c.orderNotes);
    lines.push('');
    lines.push('شكراً لكم - MADAR');
    return lines.join('\n');
  }

  function buildWaLink(order) {
    return 'https://wa.me/' + OWNER_WA_NUMBER + '?text=' + encodeURIComponent(buildMessage(order));
  }

  function readOrders() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function writeOrders(orders) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
      return true;
    } catch (e) {
      return false;
    }
  }

  function saveOrder(order) {
    var orders = readOrders();
    var idx = orders.findIndex(function (o) { return o && o.id === order.id; });
    var isNew = idx < 0;
    if (idx >= 0) orders[idx] = order;
    else orders.unshift(order);
    writeOrders(orders);
    if (isNew) {
      try { creditOrderPoints(order); } catch (e) {}
      try { recordOrderAlert(order); } catch (e) {}
    }
    return order;
  }

  function findOrder(orderNumber, phone) {
    var id = String(orderNumber || '').trim().toUpperCase();
    var tel = normalizePhone(phone);
    if (!id) return null;
    var orders = readOrders();
    for (var i = 0; i < orders.length; i++) {
      var o = orders[i];
      if (!o || String(o.id || '').toUpperCase() !== id) continue;
      var orderPhone = normalizePhone(o.customer && o.customer.phone);
      if (!tel || orderPhone === tel || orderPhone.endsWith(tel) || tel.endsWith(orderPhone)) return o;
    }
    return null;
  }

  function updateStatus(orderNumber, statusId) {
    var orders = readOrders();
    var at = new Date().toISOString();
    for (var i = 0; i < orders.length; i++) {
      if (orders[i] && orders[i].id === orderNumber) {
        orders[i].status = statusId;
        orders[i].statusHistory = orders[i].statusHistory || [];
        var exists = orders[i].statusHistory.some(function (h) { return h.status === statusId; });
        if (!exists) orders[i].statusHistory.push({ status: statusId, at: at });
        writeOrders(orders);
        return orders[i];
      }
    }
    return null;
  }


  /* ===== نقاط MADAR الحقيقية (محلية) =====
   * المعدلات المعلنة على صفحة النقاط (points.html):
   *   اكتساب: قيمة points لكل منتج في الكتالوج (تظهر "اكسب N نقطة").
   *   استبدال: 50 نقطة = 2,500 د.ع | 100 نقطة = 5,000 د.ع | 200 نقطة = 12,000 د.ع.
   * قيد: الحفظ في localStorage لأن Supabase متوقف حاليًا؛ تُربط بالحساب عند عودته.
   */
  var POINTS_KEYS = {
    balance: 'madar_points_balance_v1',
    redeemed: 'madar_points_redeemed_v1',
    earned: 'madar_points_earned_v1',
    discount: 'madar_points_discount_v1',
    history: 'madar_points_history_v1',
    credited: 'madar_points_credited_orders_v1',
    alerts: 'madar_order_alerts_v1',
    alertsSeen: 'madar_order_alerts_seen_v1'
  };
  function lsGet(k, d) { try { var v = window.localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function lsNum(k, d) { var v = Number(lsGet(k, '')); return isFinite(v) && v >= 0 ? v : d; }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function readHistory() { try { var h = JSON.parse(lsGet(POINTS_KEYS.history, '[]')); return Array.isArray(h) ? h : []; } catch (e) { return []; } }
  function pushHistory(type, points, discount, note) {
    var h = readHistory();
    h.unshift({ type: type, points: points, discount: discount || 0, date: new Date().toISOString(), note: note || '' });
    lsSet(POINTS_KEYS.history, JSON.stringify(h.slice(0, 30)));
  }
  function getBalance() { return lsNum(POINTS_KEYS.balance, 0); }
  function getDiscount() { return lsNum(POINTS_KEYS.discount, 0); }
  /* تراكم نقاط طلب مؤكد مرة واحدة لكل رقم طلب. */
  function creditOrderPoints(order) {
    var pts = Number(order && order.points) || 0;
    if (pts <= 0 || !order.id) return false;
    var credited = [];
    try { credited = JSON.parse(lsGet(POINTS_KEYS.credited, '[]')); } catch (e) { credited = []; }
    if (!Array.isArray(credited)) credited = [];
    if (credited.indexOf(order.id) >= 0) return false;
    lsSet(POINTS_KEYS.balance, String(getBalance() + pts));
    lsSet(POINTS_KEYS.earned, String(lsNum(POINTS_KEYS.earned, 0) + pts));
    pushHistory('earn', pts, 0, 'طلب ' + order.id);
    credited.push(order.id);
    lsSet(POINTS_KEYS.credited, JSON.stringify(credited.slice(-50)));
    return true;
  }
  /* استهلاك الخصم المحفوظ عند بناء الطلب؛ المتبقي يبقى محفوظًا. */
  function consumeDiscount(subtotal) {
    var d = getDiscount();
    var applied = Math.min(d, Math.max(0, Number(subtotal) || 0));
    if (applied > 0) lsSet(POINTS_KEYS.discount, String(d - applied));
    return applied;
  }
  /* ===== تنبيه الطلب الجديد للمدير ===== */
  function readAlerts() {
    try { var a = JSON.parse(lsGet(POINTS_KEYS.alerts, '[]')); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function recordOrderAlert(order) {
    var alerts = readAlerts();
    if (alerts.some(function (a) { return a && a.id === order.id; })) return;
    alerts.unshift({ id: order.id, at: order.createdAt || new Date().toISOString(), total: order.total || 0 });
    lsSet(POINTS_KEYS.alerts, JSON.stringify(alerts.slice(0, 20)));
    try { window.dispatchEvent(new window.CustomEvent('madar:new-order')); } catch (e) {}
  }
  /* ===== بانر "طلب جديد" داخل أدوات المدير فقط ===== */
  var ALERT_BANNER_ID = 'madar-order-alert-banner';
  var lastAlertSig = '';
  function renderOwnerOrderAlert() {
    try {
      var host = document.querySelector('#madar-manager-tools');
      var existing = document.getElementById(ALERT_BANNER_ID);
      if (!host) { lastAlertSig = ''; if (existing) existing.remove(); return; }
      var alerts = readAlerts();
      var seen = lsNum(POINTS_KEYS.alertsSeen, 0);
      if (!alerts.length || seen >= alerts.length) { lastAlertSig = ''; if (existing) existing.remove(); return; }
      var sig = alerts.length + ':' + seen + ':' + (alerts[0] && alerts[0].id);
      if (existing && sig === lastAlertSig) return;
      lastAlertSig = sig;
      var latest = alerts[0];
      var unseen = alerts.length - seen;
      if (!existing) {
        existing = document.createElement('div');
        existing.id = ALERT_BANNER_ID;
        existing.setAttribute('style', 'margin-bottom:12px;padding:10px 12px;border-radius:14px;background:#FFF3D6;border:1.5px solid #F5B301;color:#5b4300;font-size:13px;font-weight:700;display:flex;align-items:center;gap:8px');
        host.insertBefore(existing, host.firstChild);
      }
      var d = new Date(latest.at);
      var time = isNaN(d) ? '' : d.toLocaleString('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });
      existing.textContent = '📦 طلب جديد: ' + latest.id + (time ? ' — ' + time : '') + (unseen > 1 ? ' (+' + (unseen - 1) + ' أخرى)' : '') + ' — الإجمالي ' + fmt(latest.total) + ' د.ع';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'تمت المشاهدة';
      btn.setAttribute('style', 'margin-inline-start:auto;border:none;background:#F5B301;color:#5b4300;border-radius:999px;padding:6px 12px;font-weight:900;font-size:12px;cursor:pointer;flex-shrink:0');
      btn.addEventListener('click', function () {
        lsSet(POINTS_KEYS.alertsSeen, String(readAlerts().length));
        renderOwnerOrderAlert();
      });
      existing.appendChild(btn);
    } catch (e) {}
  }
  function initOwnerAlertWatch() {
    try {
      renderOwnerOrderAlert();
      window.addEventListener('madar:new-order', renderOwnerOrderAlert);
      if (document.body && typeof MutationObserver !== 'undefined') {
        var mo = new MutationObserver(function () { renderOwnerOrderAlert(); });
        mo.observe(document.body, { childList: true, subtree: true });
      }
      setInterval(renderOwnerOrderAlert, 5000);
    } catch (e) {}
  }
  window.MADAR_POINTS = {
    KEYS: POINTS_KEYS,
    getBalance: getBalance,
    getDiscount: getDiscount,
    consumeDiscount: consumeDiscount,
    creditOrderPoints: creditOrderPoints,
    readAlerts: readAlerts
  };

  window.MADAR_WA_ORDER = {
    OWNER_WA_NUMBER: OWNER_WA_NUMBER,
    STORAGE_KEY: STORAGE_KEY,
    ORDER_STATUSES: ORDER_STATUSES,
    PAYMENT_METHODS: PAYMENT_METHODS,
    normalizePhone: normalizePhone,
    absoluteImageUrl: absoluteImageUrl,
    newOrderNumber: newOrderNumber,
    buildMessage: buildMessage,
    buildWaLink: buildWaLink,
    saveOrder: saveOrder,
    readOrders: readOrders,
    findOrder: findOrder,
    updateStatus: updateStatus
  };
  initOwnerAlertWatch();
})();
