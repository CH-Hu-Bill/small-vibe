/* ============================================================
   书写内核
   笔迹算法逐行沿用 ParkerEasiNote js/app.js：
     · drawInkStroke —— 变宽丝带：曲线中心线 + 两侧偏移 + 单次填充
     · onMove        —— 指数平滑 / 大间隔补点 / 压感平滑 / 速度模拟压感
     · 手势橡皮      —— 用 PointerEvent 接触椭圆尺寸区分手掌与笔
     · 静态层缓存    —— 落笔只重绘当前这一笔
     · 快照撤销      —— 指针式快照栈，连续撤销不会掏空
   在此基础上抽象成 createBoard()，主白板 / 板中板 / 配图白板共用同一份实现，
   避免三套笔迹代码导致手感和渲染不一致。
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};

/* ---------- 小工具 ---------- */
function clamp(v, a, b){ return v < a ? a : (v > b ? b : v); }
function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(ch){
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch];
  });
}
JT.clamp = clamp;
JT.escape = esc;

/* ---------- 轻提示（与原版 .toast 完全同款） ---------- */
/* 滑块已填比例 → CSS 变量 --fill，配合 .pen-slider 的玻璃轨道 */
JT.sliderFill = function(el){
  if(!el) return;
  var min = parseFloat(el.min), max = parseFloat(el.max), v = parseFloat(el.value);
  if(isNaN(min)) min = 0;
  if(isNaN(max)) max = 100;
  if(isNaN(v)) v = min;
  var pct = max > min ? (v - min) / (max - min) * 100 : 0;
  el.style.setProperty('--fill', pct.toFixed(2) + '%');
};

JT.toast = function(msg, icon, type){
  var box = document.getElementById('toast-container');
  if(!box) return;
  var el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.innerHTML = '<i class="fas ' + (icon || 'fa-info-circle') + '"></i><span>' + esc(msg) + '</span>';
  box.appendChild(el);
  setTimeout(function(){
    el.classList.add('out');
    setTimeout(function(){ el.remove(); }, 300);
  }, type === 'error' ? 3600 : 2200);
};

/* ---------- 玻璃对话框：替代原生 confirm（原项目也禁止原生弹窗） ---------- */
JT.confirm = function(opt){
  opt = opt || {};
  return new Promise(function(resolve){
    var ov = document.createElement('div');
    ov.className = 'gmodal-ov';
    ov.innerHTML =
      '<div class="gmodal" role="dialog" aria-modal="true">' +
        '<h4>' + esc(opt.title || '确认') + '</h4>' +
        '<p>' + (opt.html || esc(opt.text || '')) + '</p>' +
        '<div class="gm-actions">' +
          '<button class="gb-btn" data-x="cancel">' + esc(opt.cancelLabel || '取消') + '</button>' +
          '<button class="gb-btn ' + (opt.danger ? 'danger' : 'primary') + '" data-x="ok">' + esc(opt.okLabel || '确定') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    requestAnimationFrame(function(){ ov.classList.add('open'); });
    function done(v){
      ov.classList.remove('open');
      setTimeout(function(){ ov.remove(); }, 260);
      resolve(v);
    }
    ov.querySelector('[data-x="cancel"]').onclick = function(){ done(false); };
    ov.querySelector('[data-x="ok"]').onclick = function(){ done(true); };
    ov.addEventListener('click', function(e){ if(e.target === ov) done(false); });
    document.addEventListener('keydown', function onKey(e){
      if(!document.body.contains(ov)){ document.removeEventListener('keydown', onKey); return; }
      if(e.key === 'Escape'){ e.preventDefault(); done(false); }
      if(e.key === 'Enter'){ e.preventDefault(); done(true); }
    });
  });
};

/* ---------- 笔迹绘制：以下三个函数与原版逐行一致 ---------- */
function pressureOf(p){
  var v = (p && p.pressure != null && !isNaN(p.pressure)) ? p.pressure : 0.5;
  return Math.max(0.08, Math.min(1, v));
}

function drawInkStroke(c, el){
  var pts = (el.pointsWithPressure && el.pointsWithPressure.length > 1) ? el.pointsWithPressure : el.points;
  if(!pts || !pts.length) return;
  var base = Math.max(0.8, el.thickness || 4);
  c.setLineDash([]);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = el.color;
  c.fillStyle = el.color;

  if(pts.length === 1){
    var r0 = Math.max(0.7, base * (0.35 + pressureOf(pts[0]) * 0.55));
    c.beginPath();
    c.arc(pts[0].x, pts[0].y, r0, 0, Math.PI * 2);
    c.fill();
    return;
  }

  /* 1. 抽稀：去掉 0.4px 内的冗余采样 */
  var q = [pts[0]];
  for(var i = 1; i < pts.length; i++){
    var pp = pts[i], last = q[q.length - 1];
    var dx = pp.x - last.x, dy = pp.y - last.y;
    if(dx * dx + dy * dy < 0.16){
      last.pressure = pressureOf(pp);
      continue;
    }
    q.push(pp);
  }
  if(q.length === 1){ q.push({ x:q[0].x + 0.01, y:q[0].y + 0.01, pressure:pressureOf(q[0]) }); }

  var n = q.length;
  var half = new Array(n);
  for(var j = 0; j < n; j++){
    var t = n > 1 ? j / (n - 1) : 0;
    var taper = 1;
    if(t > 0.88) taper = 1 - ((t - 0.88) / 0.12) * 0.42;
    if(t < 0.08) taper *= 0.62 + (t / 0.08) * 0.38;
    var w = base * (0.42 + pressureOf(q[j]) * 0.78) * taper;
    half[j] = Math.max(0.62, w / 2);
  }

  /* 2. 法线（中心差分），转角处宽度连续 */
  var nx = new Array(n), ny = new Array(n);
  for(var m = 0; m < n; m++){
    var a = q[Math.max(0, m - 1)], b = q[Math.min(n - 1, m + 1)];
    var vx = b.x - a.x, vy = b.y - a.y;
    var len = Math.sqrt(vx * vx + vy * vy) || 1;
    nx[m] = -vy / len;
    ny[m] = vx / len;
  }

  /* 3. 轮廓：左边正向 → 右端 → 右边反向 → 闭合，单次填充无接缝 */
  c.beginPath();
  c.moveTo(q[0].x + nx[0] * half[0], q[0].y + ny[0] * half[0]);
  for(var k1 = 1; k1 < n - 1; k1++){
    var cx1 = q[k1].x + nx[k1] * half[k1], cy1 = q[k1].y + ny[k1] * half[k1];
    var ex1 = q[k1 + 1].x + nx[k1 + 1] * half[k1 + 1], ey1 = q[k1 + 1].y + ny[k1 + 1] * half[k1 + 1];
    c.quadraticCurveTo(cx1, cy1, (cx1 + ex1) / 2, (cy1 + ey1) / 2);
  }
  c.lineTo(q[n - 1].x + nx[n - 1] * half[n - 1], q[n - 1].y + ny[n - 1] * half[n - 1]);
  c.lineTo(q[n - 1].x - nx[n - 1] * half[n - 1], q[n - 1].y - ny[n - 1] * half[n - 1]);
  for(var k2 = n - 2; k2 > 0; k2--){
    var cx2 = q[k2].x - nx[k2] * half[k2], cy2 = q[k2].y - ny[k2] * half[k2];
    var ex2 = q[k2 - 1].x - nx[k2 - 1] * half[k2 - 1], ey2 = q[k2 - 1].y - ny[k2 - 1] * half[k2 - 1];
    c.quadraticCurveTo(cx2, cy2, (cx2 + ex2) / 2, (cy2 + ey2) / 2);
  }
  c.closePath();
  c.fill();
  var rStart = Math.min(half[0], (n > 1 ? half[1] : half[0]) * 1.05);
  c.beginPath();
  c.arc(q[0].x, q[0].y, rStart, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.arc(q[n - 1].x, q[n - 1].y, half[n - 1], 0, Math.PI * 2);
  c.fill();
}

function drawEraserStroke(c, el){
  var pts = el.points;
  if(!pts || !pts.length) return;
  var size = el.thickness;
  c.setLineDash([]);
  c.strokeStyle = 'rgba(0,0,0,1)';
  c.fillStyle = 'rgba(0,0,0,1)';
  c.lineWidth = size;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if(pts.length === 1){
    c.beginPath();
    c.arc(pts[0].x, pts[0].y, size / 2, 0, Math.PI * 2);
    c.fill();
    return;
  }
  c.beginPath();
  c.moveTo(pts[0].x, pts[0].y);
  for(var i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
  c.stroke();
}

function paintOne(c, el){
  if(!el) return;
  if(el.type === 'eraser') drawEraserStroke(c, el);
  else if(el.type === 'pen') drawInkStroke(c, el);
  else if(el.type === 'image' && el.img && el.img.complete && el.img.naturalWidth){
    drawRoundedImage(c, el.img, el.x, el.y, el.w, el.h);
  }
}

/* 图片统一圆角：半径跟随尺寸（原 app.js imageRadiusOf / roundedRectPath 原样搬过来） */
function imageRadiusOf(w, h){
  var m = Math.min(Math.abs(w || 0), Math.abs(h || 0));
  if(!m) return 0;
  return Math.max(0, Math.min(18, m * 0.08));
}
function roundedRectPath(c, x, y, w, h, r){
  if(r <= 0){ c.rect(x, y, w, h); return; }
  if(c.roundRect){ c.roundRect(x, y, w, h, r); return; }
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r);
  c.quadraticCurveTo(x, y, x + r, y);
}
function drawRoundedImage(c, img, x, y, w, h, radius){
  var r = (radius == null) ? imageRadiusOf(w, h) : Math.max(0, radius);
  if(r <= 0){ c.drawImage(img, x, y, w, h); return; }
  c.save();
  c.beginPath();
  roundedRectPath(c, x, y, w, h, r);
  c.closePath();
  c.clip();
  c.drawImage(img, x, y, w, h);
  c.restore();
}

/* ---------- 浮层置顶：正在交互的那一层永远在最上面 ----------
   只有两层（配图白板 / 板中板），点击或唤起时把它抬到栈顶即可，
   不固定谁永远在上——符合「交互优先」的层级规则。 */
var layerZ = 6400;
JT.raiseLayer = function(layer){
  if(!layer) return;
  layer.style.zIndex = ++layerZ;
  if(layerZ > 6600){
    var ls = Array.prototype.slice.call(document.querySelectorAll('.float-layer'));
    ls.sort(function(a, b){ return (parseInt(a.style.zIndex, 10) || 0) - (parseInt(b.style.zIndex, 10) || 0); });
    ls.forEach(function(l, i){ l.style.zIndex = 6400 + i * 10; });
    layerZ = 6400 + (ls.length - 1) * 10 + 10;
    layer.style.zIndex = layerZ;
  }
};

/* ---------- 拖动：标题栏、悬浮胶囊共用 ----------
   onMove 给的是「相对按下点的总位移」，元素定位只需 base + delta，
   比逐帧累加更稳（指针事件丢一两帧不会越拖越偏）。 */
JT.dragify = function(handle, onMove, opt){
  opt = opt || {};
  var start = null, pid = null;

  function onDown(e){
    /* 只有鼠标才看键位：触摸/笔在部分设备上 button 是 -1，
       按老写法会被直接 return，表现就是标题栏拖不动 */
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    if(e.target.closest('button,input,textarea,a')) return;
    e.preventDefault();
    e.stopPropagation();
    try{ handle.setPointerCapture(e.pointerId); }catch(err){}
    pid = (e.pointerId == null) ? null : e.pointerId;
    start = { x:e.clientX, y:e.clientY, moved:false };
    if(opt.onStart) opt.onStart(e);
  }

  /* move / up 挂 window：不再依赖 setPointerCapture 成功。
     之前 capture 失败的浏览器里，松手事件收不到，start 永远是“按着”的状态，
     之后窗口会一直粘着手指/鼠标跑 —— 看起来就是整块界面失控。 */
  function onMoveEv(e){
    if(!start) return;
    if(pid !== null && e.pointerId !== pid) return;
    var dx = e.clientX - start.x, dy = e.clientY - start.y;
    if(!start.moved && Math.abs(dx) + Math.abs(dy) > 3){
      start.moved = true;
      if(opt.onMoveStart) opt.onMoveStart(e);
    }
    if(start.moved) onMove(dx, dy, e);
  }

  function end(e){
    if(!start) return;
    if(pid !== null && e && e.pointerId !== undefined && e.pointerId !== pid) return;
    var moved = start.moved;
    start = null; pid = null;
    try{ handle.releasePointerCapture(e && e.pointerId); }catch(err){}
    if(opt.onEnd) opt.onEnd(moved, e);
  }

  function onBlur(){ if(start) end(null); }

  handle.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMoveEv, { passive:false });
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('blur', onBlur);

  /* 返回销毁函数：浮窗实例关掉后要把它摘干净，否则反复开关会越攒越多 */
  return function dispose(){
    handle.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMoveEv);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
    window.removeEventListener('blur', onBlur);
    start = null; pid = null;
  };
};

/* ============================================================
   createBoard
   opts: {
     canvas, host, bg, color, width, eraserSize,
     pinch:false, minZoom:.4, maxZoom:6, maxUndo:60,
     onCommit, onView
   }
   ============================================================ */
JT.createBoard = function(opts){
  opts = opts || {};
  var canvas = opts.canvas;
  var host = opts.host || canvas.parentNode;
  var ctx = canvas.getContext('2d');

  var S = {
    els: [],
    tool: 'pen',
    color: opts.color || '#ffffff',
    width: opts.width || 4,
    eraserSize: opts.eraserSize || 56,
    gestureEraser: localStorage.getItem('jt_gesture_eraser') !== '0',
    gestureSens: (function(){
      var v = parseFloat(localStorage.getItem('jt_gesture_sens'));
      return isNaN(v) ? 50 : clamp(v, 0, 100);
    })(),
    contactBase: 0,
    seenPen: false,   /* 见过压感笔后，手势橡皮才启用（纯手指设备上不误判） */
    bg: opts.bg || '#0F261E',
    bgImage: null,
    /* 底图圆角：null = 按插入图片的规则（随尺寸 8%，上限 18）；
       配图白板传一个很小的固定值，避免把几何图形的角裁掉 */
    imageRadius: (opts.imageRadius == null ? null : opts.imageRadius),
    view: { k:1, tx:0, ty:0 },
    canPinch: !!opts.pinch,
    minZoom: opts.minZoom || .4,
    maxZoom: opts.maxZoom || 6
  };

  var W = 1, H = 1, DPR = 1;
  var hist = { stack: [[]], idx: 0 };
  var cache = document.createElement('canvas');
  var cacheCtx = cache.getContext('2d');
  var cacheValid = false;
  var touches = new Map();     /* 正在写的笔迹 */
  var pointers = new Map();    /* 按下的指针（用于捏合/平移） */
  var pinch = null, pan = null;
  var cursor = null;

  /* ---------- 尺寸与变换 ---------- */
  function resize(scaleContent){
    var w, h;
    if(typeof opts.measure === 'function'){
      /* 题目批注层：画布要比滚动视口高，才能盖住整段题干 */
      var m = opts.measure() || {};
      w = Math.max(1, Math.round(m.w || 1));
      h = Math.max(1, Math.round(m.h || 1));
    } else {
      var r = host.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
    }
    var oldW = W, oldH = H, oldView = S.view;
    var dpr = Math.min(2.5, window.devicePixelRatio || 1);
    W = w; H = h; DPR = dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var pw = Math.max(1, Math.round(w * dpr));
    var ph = Math.max(1, Math.round(h * dpr));
    if(canvas.width !== pw || canvas.height !== ph){
      canvas.width = pw;
      canvas.height = ph;
    }
    /* 配图白板：窗口变大，图（和锁在图上的笔迹）要跟着“撑满”新窗口，
       而不是只多出一圈空白。
       做法是记住“当前缩放相当于适应窗口的几倍”（没手动缩放过就是 1 倍），
       换尺寸后按新的适应比例还原这个倍数 —— 于是缩窗口图变小、拉大图变大，
       用户手动放大过也不会被强行拉回。 */
    if(scaleContent && S.bgImage && oldW > 1 && oldH > 1){
      var iw = S.bgImage.naturalWidth || S.bgImage.width || 1;
      var ih = S.bgImage.naturalHeight || S.bgImage.height || 1;
      var pad = 56;   /* 与 fitView 的左右各 28px 留白一致 */
      var fitK = function(w, h){
        return clamp(Math.min((w - pad) / iw, (h - pad) / ih), S.minZoom, S.maxZoom);
      };
      var rel = oldView.k / Math.max(.0001, fitK(oldW, oldH));
      var k2 = clamp(fitK(W, H) * rel, S.minZoom, S.maxZoom);
      S.view = { k: k2, tx: (W - iw * k2) / 2, ty: (H - ih * k2) / 2 };
      if(opts.onView) opts.onView(S.view);
    }
    cacheValid = false;
    redraw();
  }

  function base(){ return canvas.width / Math.max(1, W); }

  function toWorld(clientX, clientY){
    var r = canvas.getBoundingClientRect();
    var x = clientX - r.left, y = clientY - r.top;
    return { x: (x - S.view.tx) / S.view.k, y: (y - S.view.ty) / S.view.k };
  }
  function toScreen(x, y){
    var r = canvas.getBoundingClientRect();
    return { x: r.left + x * S.view.k + S.view.tx, y: r.top + y * S.view.k + S.view.ty };
  }

  function setView(v){
    var k = clamp(v.k, S.minZoom, S.maxZoom);
    /* 限制平移范围：内容（图）不能整个拖出视野 */
    S.view = { k:k, tx:v.tx, ty:v.ty };
    cacheValid = false;
    redraw();
    if(opts.onView) opts.onView(S.view);
  }

  /* 以光标为锚点缩放：锚点下的内容保持不动 */
  function zoomAt(clientX, clientY, factor){
    var r = canvas.getBoundingClientRect();
    var sx = clientX - r.left, sy = clientY - r.top;
    var p = toWorld(clientX, clientY);
    var k = clamp(S.view.k * factor, S.minZoom, S.maxZoom);
    setView({ k:k, tx: sx - p.x * k, ty: sy - p.y * k });
  }

  function fitView(pad){
    if(!S.bgImage) return;
    pad = pad == null ? 28 : pad;
    var iw = S.bgImage.naturalWidth || S.bgImage.width;
    var ih = S.bgImage.naturalHeight || S.bgImage.height;
    var k = Math.min((W - pad * 2) / iw, (H - pad * 2) / ih);
    k = clamp(k, S.minZoom, S.maxZoom);
    setView({ k:k, tx:(W - iw * k) / 2, ty:(H - ih * k) / 2 });
  }

  /* ---------- 渲染 ---------- */
  function rebuildCache(){
    if(cache.width !== canvas.width || cache.height !== canvas.height){
      cache.width = canvas.width;
      cache.height = canvas.height;
    }
    var c = cacheCtx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cache.width, cache.height);
    var b = base(), v = S.view;
    c.setTransform(b * v.k, 0, 0, b * v.k, b * v.tx, b * v.ty);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for(var i = 0; i < S.els.length; i++){
      var el = S.els[i];
      c.save();
      c.globalCompositeOperation = (el.type === 'eraser') ? 'destination-out' : 'source-over';
      paintOne(c, el);
      c.restore();
    }
    cacheValid = true;
  }

  function redraw(reuse){
    if(!canvas.width || !canvas.height) return;
    if(!cacheValid || reuse !== true) rebuildCache();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var b = base(), v = S.view;
    /* 背景（配图白板的底图也走同一套世界变换，笔迹才能跟图锁死） */
    if(S.bgImage){
      ctx.save();
      ctx.setTransform(b * v.k, 0, 0, b * v.k, b * v.tx, b * v.ty);
      /* 配图也用原版插入图片的圆角规则（imageRadiusOf），不会是硬邦邦的直角白块 */
      drawRoundedImage(ctx, S.bgImage, 0, 0,
        S.bgImage.naturalWidth || S.bgImage.width, S.bgImage.naturalHeight || S.bgImage.height,
        S.imageRadius);
      ctx.restore();
    } else if(S.bg !== 'transparent'){
      ctx.fillStyle = S.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(cache, 0, 0);
    /* 正在写的笔迹单独叠加 */
    ctx.setTransform(b * v.k, 0, 0, b * v.k, b * v.tx, b * v.ty);
    touches.forEach(function(rec){
      if(!rec || !rec.el) return;
      ctx.save();
      ctx.globalCompositeOperation = (rec.el.type === 'eraser') ? 'destination-out' : 'source-over';
      paintOne(ctx, rec.el);
      ctx.restore();
    });
  }

  /* ---------- 历史 ---------- */
  function snapshot(){ return S.els.slice(); }
  function pushHistory(){
    if(hist.idx < hist.stack.length - 1) hist.stack = hist.stack.slice(0, hist.idx + 1);
    hist.stack.push(snapshot());
    if(hist.stack.length > (opts.maxUndo || 60)){ hist.stack.shift(); }
    hist.idx = hist.stack.length - 1;
  }
  function undo(){
    if(hist.idx <= 0) return false;
    hist.idx--;
    S.els = hist.stack[hist.idx].slice();
    cacheValid = false;
    redraw();
    if(opts.onCommit) opts.onCommit();
    return true;
  }
  function resetHistory(){
    hist = { stack: [snapshot()], idx: 0 };
  }

  /* ---------- 缩略图（翻页预览用） ----------
     把任意一页的元素画到小画布上：先在一张透明画布上按世界坐标画笔迹
     （橡皮才能正确“擦掉”），再把背景铺在下面合成，最后输出 dataURL。 */
  function thumb(els, cw, ch, opt){
    opt = opt || {};
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = Math.max(1, Math.round(cw)); ch = Math.max(1, Math.round(ch));
    var sc = Math.min(cw / Math.max(1, W), ch / Math.max(1, H));

    var tmp = document.createElement('canvas');
    tmp.width = Math.round(cw * dpr); tmp.height = Math.round(ch * dpr);
    var g = tmp.getContext('2d');
    g.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (cw - W * sc) / 2, dpr * (ch - H * sc) / 2);
    g.lineJoin = 'round'; g.lineCap = 'round';
    /* 缩略图里笔画会被缩到 1px 上下，几乎看不见，所以把线宽按缩放比例补粗一点
       （只补“看”的这份，不动原笔迹） */
    var boost = Math.min(2.6, Math.max(1, 1 / Math.max(.08, sc)));
    (els || []).forEach(function(el){
      g.save();
      g.globalCompositeOperation = (el.type === 'eraser') ? 'destination-out' : 'source-over';
      if(el.type === 'pen' && boost > 1){
        paintOne(g, { type:'pen', color:el.color, thickness:el.thickness * boost, points:el.points });
      } else {
        paintOne(g, el);
      }
      g.restore();
    });

    var out = document.createElement('canvas');
    out.width = tmp.width; out.height = tmp.height;
    var o = out.getContext('2d');
    o.fillStyle = opt.bg || S.bg;
    o.fillRect(0, 0, out.width, out.height);
    o.drawImage(tmp, 0, 0);
    return out.toDataURL('image/png');
  }

  /* ---------- 接触面积 / 手势橡皮（原版逻辑） ---------- */
  function contactSize(t){
    if(!t) return 0;
    var w = t.width || t.radiusX || 0, h = t.height || t.radiusY || 0;
    return Math.max(w, h) || 0;
  }
  function gestureThreshold(){
    var baseVal = S.contactBase || 24;
    var f = 2.55 - (S.gestureSens / 100) * 1.35;
    return Math.max(14, baseVal * f);
  }
  /* 手势橡皮只在“用过笔”的设备上生效：
     纯手指操作时，手掌/拇指根本没有参照物，误判会让用户觉得“画笔坏了”。 */
  function shouldGestureErase(t){
    if(!S.gestureEraser || !t) return false;
    if(S.gestureSens <= 0) return false;
    if(t.pointerType === 'mouse') return false;
    if(!S.seenPen) return false;
    var cs = contactSize(t);
    return cs > 0 && cs >= gestureThreshold();
  }
  function noteContact(cs){
    if(!(cs > 0)) return;
    S.contactBase = S.contactBase ? (S.contactBase * 0.82 + cs * 0.18) : cs;
  }

  function showCursor(x, y, size){
    if(!cursor) return;
    var r = canvas.getBoundingClientRect();
    cursor.style.display = 'block';
    cursor.style.left = (x - r.left) + 'px';
    cursor.style.top = (y - r.top) + 'px';
    cursor.style.width = size + 'px';
    cursor.style.height = size + 'px';
  }
  function hideCursor(){ if(cursor) cursor.style.display = 'none'; }

  /* 丢掉还没抬手的笔迹 */
  function abortTouches(){
    if(touches.size){
      touches.clear();
      hideCursor();
      redraw();
    }
  }

  function commitRec(rec, t){
    if(!rec || !rec.el) return false;
    if(t && t.clientX !== undefined && rec.el.points && rec.el.points.length){
      var pu = toWorld(t.clientX, t.clientY);
      var lp = rec.el.points[rec.el.points.length - 1];
      var dx = pu.x - lp.x, dy = pu.y - lp.y;
      if(dx * dx + dy * dy > 1) rec.el.points.push({ x:pu.x, y:pu.y, pressure:lp.pressure });
    }
    if(rec.el.points && rec.el.points.length){ S.els.push(rec.el); return true; }
    return false;
  }

  /* ---------- 指针 ---------- */
  function startPinch(){
    abortTouches();
    var list = Array.from(pointers.values()).slice(0, 2);
    var r = canvas.getBoundingClientRect();
    var dx = list[1].x - list[0].x, dy = list[1].y - list[0].y;
    var cx = (list[0].x + list[1].x) / 2 - r.left;
    var cy = (list[0].y + list[1].y) / 2 - r.top;
    pinch = {
      d: Math.hypot(dx, dy) || 1,
      /* 记录捏合起点对应的世界坐标，缩放与平移都围着它算，画面不会“跑” */
      wx: (cx - S.view.tx) / S.view.k,
      wy: (cy - S.view.ty) / S.view.k,
      k: S.view.k
    };
    hideCursor();
  }

  /* 稳定的指针 id：个别浏览器/WebView 的合成事件里 pointerId 可能缺失或为 0 */
  var PID_SEQ = 9000;
  function pidOf(e){
    if(e.pointerId != null && e.pointerId !== 0) return e.pointerId;
    if(e.pointerType === 'mouse') return 1;
    return (e.__pid = e.__pid || (++PID_SEQ));
  }

  function onDown(e){
    /* 只有鼠标才需要区分左右键；触摸/笔的 button 在部分设备上是 -1 */
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if(e.pointerType === 'pen') S.seenPen = true;
    try{ canvas.setPointerCapture(e.pointerId); }catch(err){}

    /* 清掉上一轮没收到 up 的僵尸指针（否则会被当成两根手指，直接进捏合） */
    var now0 = performance.now();
    pointers.forEach(function(p, id){
      if(!touches.has(id) && now0 - (p.t || 0) > 1500) pointers.delete(id);
    });

    var pid = pidOf(e);
    pointers.set(pid, { x:e.clientX, y:e.clientY, type:e.pointerType, t:now0 });

    if(S.canPinch){
      var tot = 0, allTouch = true;
      pointers.forEach(function(p){ tot++; if(p.type !== 'touch') allTouch = false; });
      if(tot >= 2 && allTouch){ startPinch(); return; }
      if(pinch) return;
    }

    if(S.tool === 'pan'){
      pan = { x:e.clientX, y:e.clientY, tx:S.view.tx, ty:S.view.ty };
      canvas.style.cursor = 'grabbing';
      return;
    }

    var p = toWorld(e.clientX, e.clientY);
    var isEraser = (S.tool === 'eraser');
    var cs = contactSize(e);
    var gesture = false;
    if(!isEraser && S.tool === 'pen' && shouldGestureErase(e)){ isEraser = true; gesture = true; }
    /* 基准只从笔学：手指按上去的接触面积不应污染“手掌有多大”的判断 */
    if(e.pointerType === 'pen') noteContact(cs);

    var pr = 0.5;
    if(!isEraser && e.pressure !== undefined && e.pressure > 0 && e.pressure !== 0.5) pr = e.pressure;

    var visualW = isEraser ? (gesture ? Math.max(S.eraserSize, Math.min(S.eraserSize * 1.5, cs * 1.6)) : S.eraserSize) : S.width;
    var stroke = {
      type: isEraser ? 'eraser' : 'pen',
      color: isEraser ? '#000' : S.color,
      /* 线宽存世界单位：缩放后笔尖视觉粗细保持一致 */
      thickness: visualW / S.view.k,
      points: [{ x:p.x, y:p.y, pressure:pr }]
    };
    touches.set(pid, {
      el: stroke, sx: p.x, sy: p.y, lastX: p.x, lastY: p.y,
      lastT: performance.now(), lastV: .72, gesture: gesture, eraseW: visualW
    });
    if(gesture) showCursor(e.clientX, e.clientY, visualW);
    redraw(true);
  }

  function onMove(e){
    if(pinch) return;
    if(pan){
      setView({ k:S.view.k, tx: pan.tx + (e.clientX - pan.x), ty: pan.ty + (e.clientY - pan.y) });
      return;
    }

    var gRec = null;
    touches.forEach(function(r){ if(r && r.gesture && !gRec) gRec = r; });
    if(S.tool === 'eraser' || gRec){
      showCursor(e.clientX, e.clientY, gRec ? (gRec.eraseW || S.eraserSize) : S.eraserSize);
    } else if(pointers.size <= 1){
      hideCursor();
    }

    var list;
    if(typeof e.getCoalescedEvents === 'function'){
      var samples = e.getCoalescedEvents();
      list = (samples && samples.length) ? samples : [e];
    } else list = [e];

    var dirty = false;
    for(var i = 0; i < list.length; i++){
      var t = list[i];
      var id = pidOf(t);
      var rec = touches.get(id);
      /* 兜底：合成事件里的 pointerId 对不上时（部分 WebView 会给 0），
         只要当前只有一笔在写，就认它 —— 否则会出现“只画得出一个点” */
      if(!rec && touches.size === 1){
        touches.forEach(function(v, k){ rec = v; id = k; });
      }
      if(!rec) continue;
      var p = toWorld(t.clientX, t.clientY);
      var el = rec.el;
      var isEraser = (el.type === 'eraser');

      /* 指数平滑：慢写过滤抖动，快写自动跟手 */
      var rawDx = p.x - rec.sx, rawDy = p.y - rec.sy;
      var rawDist = Math.sqrt(rawDx * rawDx + rawDy * rawDy) * S.view.k;
      var k = isEraser ? 0.92 : Math.min(0.94, 0.62 + rawDist * 0.055);
      rec.sx += rawDx * k;
      rec.sy += rawDy * k;
      if(!isEraser && rawDist > 80){ rec.sx = p.x; rec.sy = p.y; }
      var sx = rec.sx, sy = rec.sy;

      var dx = sx - rec.lastX, dy = sy - rec.lastY;
      var dist2 = dx * dx + dy * dy;
      var dist2Screen = dist2 * S.view.k * S.view.k;
      if(dist2Screen < 0.16) continue;

      /* 采样间隔过大时线性补点，保证轮廓连续 */
      if(dist2Screen > 900 && !isEraser){
        var steps = Math.min(6, Math.floor(Math.sqrt(dist2Screen) / 24));
        for(var s1 = 1; s1 < steps; s1++){
          var tt = s1 / steps;
          el.points.push({
            x: rec.lastX + dx * tt,
            y: rec.lastY + dy * tt,
            pressure: (el.points[el.points.length - 1] || { pressure:.6 }).pressure
          });
        }
      }

      var now = performance.now();
      var dt = Math.max(now - rec.lastT, 1);
      var speed = Math.sqrt(dist2Screen) / dt;
      rec.lastV = rec.lastV * 0.72 + speed * 0.28;

      var pressure;
      var native = (t.pressure !== undefined && t.pressure !== null) ? t.pressure : t.force;
      if(native !== undefined && native !== null && native > 0 && native !== 0.5 && native < 1){
        pressure = native;
      } else {
        pressure = Math.max(0.42, Math.min(0.94, 0.94 - rec.lastV * 0.46));
      }
      var prev = el.points[el.points.length - 1];
      if(prev && !isEraser) pressure = prev.pressure * 0.72 + pressure * 0.28;

      el.points.push({ x:sx, y:sy, pressure:pressure });
      rec.lastX = sx; rec.lastY = sy; rec.lastT = now;
      dirty = true;
    }
    if(dirty) redraw(true);
  }

  /* 彻底复位输入状态：窗口失焦、关闭浮窗、换图时调用。
     只要 pinch / pointers 里留一个脏值，之后所有落笔都会被当成“正在缩放”吞掉，
     表现就是整块画板点不动 —— 所以复位必须是原子的一整套。 */
  function resetInput(){
    pointers.clear();
    touches.clear();
    pinch = null;
    pan = null;
    hideCursor();
    canvas.style.cursor = (S.tool === 'pan') ? 'grab' : 'crosshair';
    redraw();
  }

  function onUp(e, cancelled){
    var pid = pidOf(e);
    var had = pointers.delete(pid);

    /* 捏合中：只负责收拢状态，这一轮不产生笔迹 */
    if(pinch){
      if(pointers.size < 2) pinch = null;
      redraw();
      return;
    }
    if(pan){
      pan = null;
      canvas.style.cursor = (S.tool === 'pan') ? 'grab' : 'crosshair';
      return;
    }

    var rec = touches.get(pid);
    /* 只在“这个 id 本来就没登记”时才兜底，避免别的指针抬起误提交当前笔 */
    if(!rec && !had && touches.size === 1) touches.forEach(function(v, k){ rec = v; pid = k; });
    if(!rec) return;

    hideCursor();
    /* 被系统取消（来电、手势抢占）时，只保留已经画顺的笔画，避免留下孤零零一个点 */
    if(cancelled && rec.el.points.length < 3){ touches.delete(pid); redraw(); return; }
    var committed = commitRec(rec, e);
    touches.delete(pid);
    if(committed){
      cacheValid = false;
      pushHistory();
      if(opts.onCommit) opts.onCommit();
    }
    redraw();
  }

  function pinchMove(){
    var list = Array.from(pointers.values()).slice(0, 2);
    if(list.length < 2) return;
    var r = canvas.getBoundingClientRect();
    var dx = list[1].x - list[0].x, dy = list[1].y - list[0].y;
    var d = Math.hypot(dx, dy) || 1;
    var cx = (list[0].x + list[1].x) / 2 - r.left;
    var cy = (list[0].y + list[1].y) / 2 - r.top;
    var k = clamp(pinch.k * (d / pinch.d), S.minZoom, S.maxZoom);
    setView({ k:k, tx: cx - pinch.wx * k, ty: cy - pinch.wy * k });
  }

  /* ---------- 事件绑定 ----------
     注意：move/up 挂 window 而不是 canvas。
     一部分浏览器（含部分安卓 WebView、Safari 的某些版本）在 canvas 上
     setPointerCapture 会静默失败，之后 pointermove 就只在按下那一刻来一次，
     表现正是「只画出一个点」。挂 window 不依赖指针捕获，最稳。 */
  canvas.addEventListener('pointerdown', function(e){
    /* 第二根手指落下：已有笔迹先丢掉，避免缩放后残留一坨墨 */
    if(S.canPinch && pinch){ return; }
    onDown(e);
  });
  function onWinMove(e){
    if(pinch){
      var pid = pidOf(e);
      /* 事件 id 与登记的 id 对不上（部分 WebView 给 0）：认最后一根，
         否则捏合跟不动，还会让指针表越攒越脏 */
      if(!pointers.has(pid) && pointers.size >= 2){
        var ids = [];
        pointers.forEach(function(v, k){ ids.push(k); });
        pid = ids[ids.length - 1];
      }
      if(pointers.has(pid)) pointers.set(pid, { x:e.clientX, y:e.clientY, type:e.pointerType, t:performance.now() });
      pinchMove();
      return;
    }
    if(!touches.size && !pan) return;
    onMove(e);
  }
  function onWinUp(e){
    /* 完全空闲时不打扰：避免一次无关的 up 把别人的笔提交掉 */
    if(!pointers.size && !touches.size && !pan) return;
    onUp(e, false);
  }
  function onWinCancel(e){
    if(!pointers.size && !touches.size && !pan) return;
    onUp(e, true);
  }
  window.addEventListener('pointermove', onWinMove, { passive:false });
  window.addEventListener('pointerup', onWinUp, true);
  window.addEventListener('pointercancel', onWinCancel, true);
  /* 指针捕获被系统收回时也当作抬笔（不能忽略，否则这一笔永远不落库） */
  canvas.addEventListener('lostpointercapture', function(e){
    if(pointers.has(pidOf(e))) pointers.delete(pidOf(e));
    if(pinch && pointers.size < 2) pinch = null;
    if(!touches.size) return;
    onUp(e, false);
  });
  /* 切窗口 / 失焦：把捏合与指针全清掉，回来还能正常画 */
  window.addEventListener('blur', resetInput);
  canvas.addEventListener('contextmenu', function(e){ e.preventDefault(); });

  /* 看门狗：6 秒没有采样更新说明 up 丢了 */
  var watchdog = setInterval(function(){
    /* 抬指事件丢了：捏合状态会永远挂着，画板直接“点不动” */
    if(pinch && pointers.size < 2) pinch = null;
    if(!touches.size) return;
    var now = performance.now();
    var stale = [];
    touches.forEach(function(rec, id){ if(rec && (now - rec.lastT) > 6000) stale.push(id); });
    if(!stale.length) return;
    var committed = false;
    stale.forEach(function(id){
      var rec = touches.get(id);
      if(rec && commitRec(rec, null)) committed = true;
      touches.delete(id);
      if(pointers.has(id)) pointers.delete(id);
    });
    if(committed){ cacheValid = false; pushHistory(); if(opts.onCommit) opts.onCommit(); }
    hideCursor();
    redraw();
  }, 1000);

  /* 光标元素 */
  cursor = document.createElement('div');
  cursor.className = 'eraser-cursor';
  host.appendChild(cursor);

  var api = {
    canvas: canvas,
    ctx: ctx,
    resize: resize,
    redraw: function(){ redraw(); },
    invalidate: function(){ cacheValid = false; },
    setTool: function(t){ S.tool = t; resetInput(); canvas.style.cursor = (t === 'pan') ? 'grab' : 'crosshair'; },
    resetInput: resetInput,
    /* 浮窗关掉时调用：摘掉全局监听与看门狗，反复开关不会攒下一堆 */
    destroy: function(){
      clearInterval(watchdog);
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp, true);
      window.removeEventListener('pointercancel', onWinCancel, true);
      window.removeEventListener('blur', resetInput);
      resetInput();
    },
    /* 草稿板没有底图，fit() 无效，用它回到原点 */
    resetView: function(){ setView({ k:1, tx:0, ty:0 }); },
    getTool: function(){ return S.tool; },
    setPen: function(o){
      if(o.color) S.color = o.color;
      if(o.width) S.width = o.width;
    },
    getPen: function(){ return { color:S.color, width:S.width }; },
    setEraser: function(n){ S.eraserSize = n; },
    getEraser: function(){ return S.eraserSize; },
    setGestureEraser: function(on){
      S.gestureEraser = !!on;
      try{ localStorage.setItem('jt_gesture_eraser', on ? '1' : '0'); }catch(e){}
    },
    getGestureEraser: function(){ return S.gestureEraser; },
    setGestureSens: function(v){
      S.gestureSens = clamp(v, 0, 100);
      try{ localStorage.setItem('jt_gesture_sens', String(S.gestureSens)); }catch(e){}
    },
    getGestureSens: function(){ return S.gestureSens; },
    /* 只读诊断：排查“画不出线”时看手势橡皮是不是误开了 */
    debug: function(){ return { seenPen:S.seenPen, contactBase:S.contactBase, gestureEraser:S.gestureEraser, gestureSens:S.gestureSens, tool:S.tool }; },
    setBg: function(color){ S.bg = color; S.bgImage = null; cacheValid = false; redraw(); },
    setImage: function(img, skipFit){
      S.bgImage = img;
      cacheValid = false;
      if(skipFit) redraw(); else fitView();
    },
    hasImage: function(){ return !!S.bgImage; },
    elements: function(){ return S.els; },
    thumb: thumb,
    undo: undo,
    canUndo: function(){ return hist.idx > 0; },
    clear: function(){
      if(!S.els.length) return false;
      S.els = [];
      cacheValid = false;
      pushHistory();
      redraw();
      if(opts.onCommit) opts.onCommit();
      return true;
    },
    pushHistory: pushHistory,
    resetHistory: resetHistory,
    /* 插入图片：按不超过可视区 72% 等比缩放并居中（原 EN10.insertImage 的规则） */
    addImage: function(img, opt){
      opt = opt || {};
      var iw = img.naturalWidth || img.width || 400;
      var ih = img.naturalHeight || img.height || 300;
      var scale = Math.min(W * 0.72 / iw, H * 0.72 / ih, 1) * (opt.scale || 1);
      var w = Math.max(40, opt.w || iw * scale), h = Math.max(40, opt.h || ih * scale);
      var el = {
        type:'image', img:img,
        x: opt.x != null ? opt.x : (W - w) / 2,
        y: opt.y != null ? opt.y : (H - h) / 2,
        w: w, h: h
      };
      S.els.push(el);
      cacheValid = false;
      pushHistory();
      redraw();
      if(opts.onCommit) opts.onCommit();
      return el;
    },
    getState: function(){ return { els:S.els.slice(), stack:hist.stack.slice(), idx:hist.idx }; },
    setState: function(st){
      S.els = (st && st.els ? st.els : []).slice();
      if(st && st.stack && st.stack.length){
        hist = { stack: st.stack.map(function(a){ return a.slice(); }), idx: clamp(st.idx, 0, st.stack.length - 1) };
      } else resetHistory();
      cacheValid = false;
      redraw();
    },
    setView: setView,
    getView: function(){ return { k:S.view.k, tx:S.view.tx, ty:S.view.ty }; },
    fit: fitView,
    zoomAt: zoomAt,
    toWorld: toWorld,
    toScreen: toScreen,
    size: function(){ return { w:W, h:H }; },
    /* 导出：背景 + 笔迹合成一张；用于「插入主白板」与「导出 PNG」 */
    snapshot: function(mime){
      var tmp = document.createElement('canvas');
      tmp.width = canvas.width; tmp.height = canvas.height;
      var tc = tmp.getContext('2d');
      var b = base(), v = S.view;
      if(S.bgImage){
        tc.setTransform(b * v.k, 0, 0, b * v.k, b * v.tx, b * v.ty);
        drawRoundedImage(tc, S.bgImage, 0, 0,
          S.bgImage.naturalWidth || S.bgImage.width, S.bgImage.naturalHeight || S.bgImage.height,
          S.imageRadius);
      } else if(S.bg !== 'transparent'){
        tc.fillStyle = S.bg;
        tc.fillRect(0, 0, tmp.width, tmp.height);
      }
      tc.drawImage(cache, 0, 0);
      touches.forEach(function(rec){
        if(!rec || !rec.el) return;
        tc.setTransform(b * v.k, 0, 0, b * v.k, b * v.tx, b * v.ty);
        tc.save();
        tc.globalCompositeOperation = (rec.el.type === 'eraser') ? 'destination-out' : 'source-over';
        paintOne(tc, rec.el);
        tc.restore();
      });
      return tmp.toDataURL(mime || 'image/png');
    }
  };

  resize();
  resetHistory();
  return api;
};

})();
