/* MADAR — مساعد المتجر الذكي (محلي فقط، يرد من بيانات الكتالوج المحمّل).
 *
 * قيد صريح: لا خادم ولا AI خارجي. يقرأ catalog-local.json (لقطة من كتالوج
 * التطبيق المُسلَّم) ويجيب عن المنتجات والأسعار والأقسام والعروض والتوصيل
 * والدفع والنقاط من بيانات حقيقية داخل التطبيق. عند غياب المعلومة يقترح
 * منتجات قريبة أو رابط واتساب — ولا يخترع سعرًا ولا مخزونًا ولا موعدًا.
 */
(function () {
  'use strict';

  var OWNER_WA = '9647733798866';
  var BOT_ID = 'madar-assistant-btn';
  var PANEL_ID = 'madar-assistant-panel';
  var CATALOG = null;
  var catalogPromise = null;

  function norm(t) {
    return String(t || '')
      .toLowerCase()
      .replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function fmt(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return v.toLocaleString('en-US');
  }
  function waLink(text) {
    return 'https://wa.me/' + OWNER_WA + '?text=' + encodeURIComponent(text);
  }
  function lsNum(k, d) {
    try { var v = Number(window.localStorage.getItem(k)); return isFinite(v) && v >= 0 ? v : d; } catch (e) { return d; }
  }
  function getBalance() { return lsNum('madar_points_balance_v1', 0); }

  function loadCatalog() {
    if (catalogPromise) return catalogPromise;
    catalogPromise = fetch(new URL('catalog-local.json', document.currentScript ? document.currentScript.src : window.location.href))
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (arr) { CATALOG = Array.isArray(arr) ? arr : []; return CATALOG; })
      .catch(function () { CATALOG = []; return CATALOG; });
    return catalogPromise;
  }

  function productLine(p) {
    var line = p.name + ' — ' + fmt(p.price) + ' د.ع';
    if (p.discount > 0) line += ' (بدل ' + fmt(p.old) + '، خصم ' + p.discount + '٪)';
    if (p.cat) line += ' · ' + p.cat;
    return line;
  }
  function findProducts(q) {
    var needle = norm(q);
    if (!needle || !CATALOG) return [];
    var tokens = needle.split(' ').filter(function (t) { return t.length > 1; });
    var scored = CATALOG.map(function (p) {
      var hay = norm([p.name, p.name_en, p.brand, p.cat, p.sub, p.issue, p.variant].join(' '));
      var score = 0;
      tokens.forEach(function (tok) { if (hay.indexOf(tok) > -1) score += 2; });
      if (hay.indexOf(needle) > -1) score += 3;
      var brand = norm(p.brand);
      if (brand && needle.indexOf(brand) > -1) score += 2;
      return { p: p, score: score };
    }).filter(function (x) { return x.score > 0; });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, 3).map(function (x) { return x.p; });
  }

  /* ===== إنشاء اللوحة ===== */
  var panel, log, input, chipsEl;
  var opened = false;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function addMsg(text, who) {
    var row = el('div', 'ma-row ' + (who || 'bot'));
    var bubble = el('div', 'ma-bubble', text);
    row.appendChild(bubble);
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
    return bubble;
  }
  function addProductCard(p) {
    var card = el('div', 'ma-product');
    var name = el('div', 'ma-pname', productLine(p));
    var link = el('a', 'ma-plink', 'اطلب عبر واتساب');
    link.href = waLink('طلب من MADAR: ' + p.name + ' — ' + fmt(p.price) + ' د.ع');
    link.target = '_blank';
    link.rel = 'noopener';
    card.appendChild(name);
    card.appendChild(link);
    log.appendChild(card);
    log.scrollTop = log.scrollHeight;
  }
  function addChips(items) {
    items.forEach(function (label) {
      var b = el('button', 'ma-chip', label);
      b.type = 'button';
      b.addEventListener('click', function () { ask(label); });
      chipsEl.appendChild(b);
    });
  }

  function answer(q) {
    var nq = norm(q);
    var has = function (words) { return words.some(function (w) { return nq.indexOf(norm(w)) > -1; }); };

    if (has(['عروض', 'خصم', 'خصومات', 'تخفيض'])) {
      var offs = (CATALOG || []).filter(function (p) { return p.discount > 0; })
        .sort(function (a, b) { return b.discount - a.discount; }).slice(0, 5);
      if (!offs.length) { addMsg('لا توجد عروض حاليًا في الكتالوج.'); return; }
      addMsg('أقوى العروض الآن:', 'bot');
      offs.forEach(addProductCard);
      return;
    }
    if (has(['تقييم', 'الاعلى', 'الأعلى', 'طلبا', 'طلبًا', 'الافضل', 'الأفضل', 'مشهور'])) {
      var top = (CATALOG || []).filter(function (p) { return p.rating > 0; })
        .sort(function (a, b) { return b.rating - a.rating; }).slice(0, 5);
      if (!top.length) { addMsg('لا توجد تقييمات مسجلة بعد لهذه المنتجات.'); return; }
      addMsg('الأعلى تقييمًا (حسب تقييمات الزبائن):', 'bot');
      top.forEach(addProductCard);
      return;
    }
    if (has(['اقسام', 'أقسام', 'تصنيفات', 'وين', 'فئات'])) {
      var counts = {};
      (CATALOG || []).forEach(function (p) { if (p.cat) counts[p.cat] = (counts[p.cat] || 0) + 1; });
      var lines = Object.keys(counts).sort().map(function (c) { return '• ' + c + ' (' + counts[c] + ')'; });
      if (!lines.length) { addMsg('لا توجد أقسام في الكتالوج حاليًا.'); return; }
      addMsg('أقسام المتجر:\n' + lines.join('\n'), 'bot');
      return;
    }
    if (has(['توصيل', 'شحن', 'دفع', 'استلام', 'كم يوصل', 'مدة'])) {
      addMsg('الدفع عند الاستلام (كاش أو بطاقة / كي كارد). التوصيل حسب المنطقة ويُحدد عبر واتساب بعد تأكيد الطلب. لتفاصيل طلبك: راجع صفحة التتبع برقم الطلب (MD-…) ورقم هاتفك.', 'bot');
      return;
    }
    if (has(['نقاط', 'نقطه', 'نقطة', 'رصيد', 'استبدال', 'مكافاه', 'مكافأة'])) {
      addMsg('رصيد نقاطك الحالي: ' + fmt(getBalance()) + ' نقطة.\nكيف تعمل: اكسب نقاطًا مع كل منتج (تظهر عند كل منتج) عند تأكيد الطلب، واستبدل 50 نقطة = 2,500 د.ع، 100 نقطة = 5,000 د.ع، 200 نقطة = 12,000 د.ع. الاستبدال يُطبّق خصمًا في طلبك عند الدفع.', 'bot');
      return;
    }
    if (has(['تتبع', 'وين طلبي', 'أين طلبي', 'حاله', 'حالة'])) {
      addMsg('لمتابعة طلبك: افتح صفحة التتبع وأدخل رقم الطلب (MD-…) ورقم هاتفك. إذا لم يظهر طلبك، تواصل معنا مباشرة عبر واتساب.', 'bot');
      return;
    }
    if (has(['مرحبا', 'سلام', 'هلا', 'اهلا', 'أهلا', 'صباح', 'مساء'])) {
      addMsg('أهلًا بك في MADAR 💊 اسألني عن منتج أو سعر أو قسم أو عروض، أو اكتب اسم منتج وسأعرضه لك.', 'bot');
      return;
    }
    if (has(['شكرا', 'شكرًا', 'تسلم'])) {
      addMsg('العفو! نتمنى لك دوام الصحة. أي سؤال آخر عن منتجاتنا أنا حاضر.', 'bot');
      return;
    }
    var found = findProducts(q);
    if (found.length) {
      addMsg(found.length === 1 ? 'وجدت هذا:' : 'الأقرب لطلبك:', 'bot');
      found.forEach(addProductCard);
      return;
    }
    addMsg('لم أجد «' + q + '» في المتجر. جرّب اسم منتج أو علامة أو قسمًا، أو راسلنا مباشرة عبر واتساب للاستفسار:', 'bot');
    var link = el('a', 'ma-plink', '💬 راسلنا واتساب');
    link.href = waLink('استفسار عن منتج في MADAR');
    link.target = '_blank';
    link.rel = 'noopener';
    log.appendChild(link);
  }

  function ask(q) {
    var text = String(q || '').trim();
    if (!text) return;
    addMsg(text, 'me');
    input.value = '';
    loadCatalog().then(function () { answer(text); });
  }

  function buildUI() {
    if (document.getElementById(BOT_ID)) return;
    var style = el('style');
    style.textContent =
      '#madar-assistant-btn{position:fixed;bottom:84px;left:12px;z-index:9998;width:52px;height:52px;border-radius:50%;border:none;cursor:pointer;background:linear-gradient(135deg,#0A84C6,#00B9A8);color:#fff;font-size:24px;box-shadow:0 6px 18px rgba(10,132,198,.4);display:flex;align-items:center;justify-content:center}' +
      '#madar-assistant-panel{position:fixed;bottom:148px;left:12px;z-index:9999;width:min(360px,calc(100vw - 24px));max-height:62vh;background:#fff;color:#14213d;border-radius:20px;box-shadow:0 16px 40px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;border:1px solid #e6ebf2;font-family:inherit}' +
      '#madar-assistant-panel.open{display:flex}' +
      '.ma-head{padding:12px 14px;background:linear-gradient(135deg,#0A84C6,#00B9A8);color:#fff;font-weight:900;font-size:15px;display:flex;align-items:center;gap:8px}' +
      '.ma-log{padding:12px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;flex:1}' +
      '.ma-row{display:flex}.ma-row.me{justify-content:flex-end}' +
      '.ma-bubble{background:#F1F5FA;color:#14213d;border-radius:14px 14px 14px 4px;padding:9px 12px;font-size:13px;line-height:1.7;white-space:pre-line;max-width:88%}' +
      '.ma-row.me .ma-bubble{background:#0A84C6;color:#fff;border-radius:14px 14px 4px 14px}' +
      '.ma-product{background:#FFF8E7;border:1px solid #FFE9B8;border-radius:12px;padding:9px 11px;font-size:12.5px;display:flex;flex-direction:column;gap:6px}' +
      '.ma-pname{font-weight:800;line-height:1.7}' +
      '.ma-plink{align-self:flex-start;background:#22C55E;color:#fff;text-decoration:none;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:900}' +
      '.ma-chips{display:flex;gap:6px;flex-wrap:wrap;padding:0 12px 8px}' +
      '.ma-chip{border:1.5px solid #0A84C6;color:#0A84C6;background:#fff;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:800;cursor:pointer}' +
      '.ma-inputrow{display:flex;gap:6px;padding:10px 12px;border-top:1px solid #EEF2F7}' +
      '.ma-inputrow input{flex:1;border:1.5px solid #E2E8F0;border-radius:12px;padding:9px 12px;font-size:13px;outline:none;font-family:inherit}' +
      '.ma-inputrow button{border:none;background:#0A84C6;color:#fff;border-radius:12px;padding:9px 16px;font-weight:900;font-size:13px;cursor:pointer}' +
      'html.dark #madar-assistant-panel{background:#1B1B1E;color:#F5F5F5;border-color:#333}' +
      'html.dark .ma-bubble{background:#2A2A2E;color:#F5F5F5}' +
      'html.dark .ma-row.me .ma-bubble{background:#0A84C6;color:#fff}' +
      'html.dark .ma-product{background:#2A2A2E;border-color:#4A4A4A}' +
      'html.dark .ma-chip{background:#2A2A2E}' +
      'html.dark .ma-inputrow{border-top-color:#333}' +
      'html.dark .ma-inputrow input{background:#121214;border-color:#3A3A3A;color:#F5F5F5}';
    document.head.appendChild(style);

    var btn = el('button', null, '💬');
    btn.id = BOT_ID;
    btn.type = 'button';
    btn.setAttribute('aria-label', 'مساعد مدار');
    btn.addEventListener('click', function () {
      panel.classList.toggle('open');
      if (panel.classList.contains('open') && !opened) {
        opened = true;
        loadCatalog().then(function () {
          addMsg('أهلًا بك في MADAR 💊 اسألني عن منتج أو سعر أو قسم أو عروض، أو اكتب اسم منتج وسأعرضه لك.', 'bot');
        });
      }
    });
    document.body.appendChild(btn);

    panel = el('div');
    panel.id = PANEL_ID;
    panel.setAttribute('dir', 'rtl');
    var head = el('div', 'ma-head', '💬 مساعد مدار — يرد من منتجات المتجر');
    log = el('div', 'ma-log');
    chipsEl = el('div', 'ma-chips');
    var irow = el('div', 'ma-inputrow');
    input = el('input');
    input.placeholder = 'اكتب سؤالك…';
    input.setAttribute('aria-label', 'سؤالك للمساعد');
    var send = el('button', null, 'إرسال');
    send.type = 'button';
    send.addEventListener('click', function () { ask(input.value); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') ask(input.value); });
    irow.appendChild(input);
    irow.appendChild(send);
    panel.appendChild(head);
    panel.appendChild(log);
    panel.appendChild(chipsEl);
    panel.appendChild(irow);
    document.body.appendChild(panel);
    addChips(['عروض اليوم', 'الأعلى تقييمًا', 'الأقسام', 'التوصيل والدفع', 'نقاطي']);
    loadCatalog();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildUI);
  } else {
    buildUI();
  }
  window.MADAR_ASSISTANT = { loadCatalog: loadCatalog, findProducts: findProducts };
})();
