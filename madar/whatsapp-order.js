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
    if (idx >= 0) orders[idx] = order;
    else orders.unshift(order);
    writeOrders(orders);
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
})();
