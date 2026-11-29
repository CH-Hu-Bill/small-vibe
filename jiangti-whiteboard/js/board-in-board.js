/* ============================================================
   草稿板（板中板）
   · 可以同时开多块：每次点「板中板」新建一块，关掉即销毁
   · 无窗口缩放手柄：固定尺寸，靠「抓手」漫游 + 滚轮缩放解决写不下
   · 每块独立元素数组、撤销栈、收起胶囊；互不干扰
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};

var COLORS = ['#ffffff', '#FF6B63', '#FFD166', '#45D47D', '#5AB8FF', '#C79BFF'];
var seq = 0;
var list = [];

function hostEl(){
  return document.getElementById('scene-teach') || document.body;
}

function build(){
  var n = ++seq;
  var vw = window.innerWidth, vh = window.innerHeight;
  /* 小屏优先：先按视口收紧，再保证不小于可用的最小值 */
  var size = {
    w: Math.min(620, Math.max(280, vw - 36)),
    h: Math.min(440, Math.max(260, vh - 160))
  };
  var pos = { left:0, top:0 };
  var pillPos = { left:0, top:0 };
  var pen = { color:'#ffffff', width:3 };

  var layer = document.createElement('div');
  layer.className = 'float-layer on draft-layer';
  layer.innerHTML =
    '<div class="float-win draft-win">' +
      '<div class="float-head">' +
        '<span class="float-grip"></span>' +
        '<span class="float-title"><i class="fas fa-note-sticky"></i>草稿 <em>#' + n + '</em></span>' +
        '<button class="float-btn" data-act="hand" title="抓手：单指拖动画面"><i class="fas fa-hand"></i></button>' +
        '<button class="float-btn" data-act="eraser" title="橡皮"><i class="fas fa-eraser"></i></button>' +
        '<button class="float-btn" data-act="collapse" title="收起为悬浮胶囊"><i class="fas fa-chevron-down"></i></button>' +
        '<button class="float-btn close" data-act="close" title="关闭"><i class="fas fa-times"></i></button>' +
      '</div>' +
      '<div class="float-body">' +
        '<canvas></canvas>' +
        '<div class="bib-hint">单指书写 · 点「抓手」可四处漫游<br>滚轮缩放，写多少都不怕</div>' +
      '</div>' +
      '<div class="float-foot"></div>' +
    '</div>' +
    '<div class="float-pill"><i class="fas fa-note-sticky"></i>草稿 <em>#' + n + '</em><span class="pill-note"></span></div>';

  hostEl().appendChild(layer);

  var win = layer.querySelector('.draft-win');
  var head = layer.querySelector('.float-head');
  var body = layer.querySelector('.float-body');
  var canvas = layer.querySelector('canvas');
  var foot = layer.querySelector('.float-foot');
  var pill = layer.querySelector('.float-pill');
  var hint = layer.querySelector('.bib-hint');

  var board = JT.createBoard({
    canvas: canvas, host: body, bg: '#0F261E',
    color: pen.color, width: pen.width, eraserSize: 52,
    maxUndo: 40,
    onCommit: updateNote
  });

  /* ---------- 底部工具条 ---------- */
  var html = '';
  COLORS.forEach(function(c, i){
    html += '<span class="bib-dot' + (i === 0 ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + ';' +
      (c === '#ffffff' ? 'box-shadow:0 0 0 1px rgba(0,0,0,.25) inset;' : '') + '"></span>';
  });
  html += '<span class="bib-sep"></span>' +
    '<button class="bib-mini" data-w="2" title="细">细</button>' +
    '<button class="bib-mini" data-w="6" title="粗">粗</button>' +
    '<span class="bib-sep"></span>' +
    '<button class="bib-mini" data-act="undo" title="撤销"><i class="fas fa-rotate-left"></i></button>' +
    '<button class="bib-mini" data-act="clear" title="清空"><i class="fas fa-trash"></i></button>' +
    '<button class="bib-mini" data-act="reset" title="回到原点"><i class="fas fa-crosshairs"></i></button>' +
    '<button class="bib-mini primary" data-act="insert" title="把草稿贴到主白板">插入白板</button>';
  foot.innerHTML = html;

  /* ---------- 统一委托 ---------- */
  layer.addEventListener('click', function(e){
    var t = e.target.closest('[data-act],[data-c],[data-w]');
    if(!t || !layer.contains(t)) return;

    if(t.dataset.c){
      pen.color = t.dataset.c;
      board.setPen({ color: pen.color });
      layer.querySelectorAll('.bib-dot').forEach(function(x){ x.classList.toggle('on', x === t); });
      return;
    }
    if(t.dataset.w){
      pen.width = +t.dataset.w;
      board.setPen({ width: pen.width });
      layer.querySelectorAll('[data-w]').forEach(function(x){ x.classList.toggle('on', +x.dataset.w === pen.width); });
      return;
    }

    switch(t.dataset.act){
      case 'hand':
        toggleTool('pan');
        break;
      case 'eraser':
        toggleTool('eraser');
        break;
      case 'undo':
        if(!board.undo()) JT.toast('没有可撤销的笔迹', 'fa-rotate-left');
        updateNote();
        break;
      case 'clear':
        clearDraft();
        break;
      case 'reset':
        board.resetView();
        JT.toast('已回到原点', 'fa-crosshairs');
        break;
      case 'insert':
        insertToBoard();
        break;
      case 'collapse':
        collapse();
        break;
      case 'close':
        destroy();
        break;
    }
  });

  /* 抓手 / 橡皮 / 笔 三态；点第二次回到笔 */
  function toggleTool(t){
    var next = board.getTool() === t ? 'pen' : t;
    board.setTool(next);
    syncToolUI();
    if(next === 'pan') JT.toast('抓手：单指拖动画面', 'fa-hand');
    if(next === 'eraser') JT.toast('橡皮：划过即擦', 'fa-eraser');
  }

  function syncToolUI(){
    var tool = board.getTool();
    var hb = layer.querySelector('[data-act="hand"]');
    var eb = layer.querySelector('[data-act="eraser"]');
    if(hb) hb.classList.toggle('on', tool === 'pan');
    if(eb) eb.classList.toggle('on', tool === 'eraser');
    body.style.cursor = tool === 'pan' ? 'grab' : 'crosshair';
  }

  function updateNote(){
    var n2 = board.elements().length;
    var note = layer.querySelector('.pill-note');
    if(note) note.textContent = n2 ? n2 + ' 笔' : '';
    if(hint) hint.style.display = n2 ? 'none' : '';
  }

  function clearDraft(){
    if(!board.elements().length) return;
    JT.confirm({ title:'清空这块草稿？', text:'只会清掉这张草稿，主白板和其他草稿不受影响。', okLabel:'清空', danger:true })
      .then(function(ok){
        if(!ok) return;
        board.clear();
        updateNote();
        JT.toast('草稿已清空', 'fa-eraser');
      });
  }

  /* ---------- 插入主白板 ---------- */
  function insertToBoard(){
    if(!board.elements().length){
      JT.toast('这块草稿还是空的', 'fa-info-circle');
      return;
    }
    var url = board.snapshot();
    var box = board.size();
    var img = new Image();
    img.onload = function(){
      var main = JT.teach && JT.teach.board;
      if(!main) return;
      /* 按“屏幕上看到的尺寸”的 80% 贴上去：snapshot 是设备像素，直接按 naturalWidth
         会因为在 2x 屏上而缩得很小 */
      var w = box.w * 0.8, h = box.h * 0.8;
      var sz = main.size();
      var k = (insertToBoard.n = (insertToBoard.n || 0) + 1);
      var off = ((k - 1) % 4) * 18;
      main.addImage(img, { w:w, h:h, x:(sz.w - w) / 2 + off, y:(sz.h - h) / 2 + off });
      JT.toast('草稿已贴到主白板', 'fa-check');
      collapse();
    };
    img.src = url;
  }

  /* ---------- 拖动标题栏 ---------- */
  var basePos = { left:0, top:0 };
  head.addEventListener('pointerdown', function(){
    basePos = { left:pos.left, top:pos.top };
    raise();
  }, true);
  var offHead = JT.dragify(head, function(dx, dy){
    pos.left = basePos.left + dx;
    pos.top = basePos.top + dy;
    clampWin();
    paintWin();
  }, {
    onMoveStart: function(){ head.classList.add('dragging'); },
    onEnd: function(){ head.classList.remove('dragging'); }
  });

  /* ---------- 胶囊 ---------- */
  var pillBase = { left:0, top:0 };
  var offPill = JT.dragify(pill, function(dx, dy){
    pillPos.left = pillBase.left + dx;
    pillPos.top = pillBase.top + dy;
    clampPill();
    paintPill();
  }, {
    onStart: function(){ pillBase = { left:pillPos.left, top:pillPos.top }; raise(); },
    onEnd: function(moved){ if(!moved) expand(); }
  });

  /* 滚轮缩放（漫游时配套用） */
  canvas.addEventListener('wheel', function(e){
    e.preventDefault();
    board.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.08 : 1 / 1.08);
  }, { passive:false });

  win.addEventListener('pointerdown', raise, true);

  function onWinResize(){
    /* 旋转屏幕后窗口可能比新视口还大：收一收，别让标题栏跑到屏幕外 */
    var maxW = Math.max(280, window.innerWidth - 36);
    var maxH = Math.max(260, window.innerHeight - 160);
    if(size.w > maxW || size.h > maxH){
      size.w = Math.min(size.w, maxW);
      size.h = Math.min(size.h, maxH);
      paintWin();
      if(!win.classList.contains('hidden')) board.resize();
    }
    if(win.classList.contains('hidden')) return;
    clampWin(); paintWin();
  }
  window.addEventListener('resize', onWinResize);

  function raise(){ JT.raiseLayer(layer); }

  /* 允许窗口部分移出屏幕（小屏才放得下），但标题栏始终留 120×60 可抓 */
  function clampWin(){
    pos.left = Math.max(120 - size.w, Math.min(window.innerWidth - 120, pos.left));
    pos.top = Math.max(0, Math.min(window.innerHeight - 60, pos.top));
  }
  function paintWin(){
    win.style.left = Math.round(pos.left) + 'px';
    win.style.top = Math.round(pos.top) + 'px';
    win.style.width = size.w + 'px';
    win.style.height = size.h + 'px';
  }
  function clampPill(){
    var pw = pill.offsetWidth || 110, ph = pill.offsetHeight || 44;
    pillPos.left = Math.max(8, Math.min(window.innerWidth - pw - 8, pillPos.left));
    pillPos.top = Math.max(8, Math.min(window.innerHeight - ph - 8, pillPos.top));
  }
  function paintPill(){
    pill.style.left = Math.round(pillPos.left) + 'px';
    pill.style.top = Math.round(pillPos.top) + 'px';
  }

  /* ---------- 落点 ----------
     同时开多块时如果只按 26px 级联，后一块会把前一块的标题栏整个盖住，
     看起来就像“只剩一块”。这里改成在若干候选位置里挑一块
     和已开窗口重叠面积最小的，保证每块都露得出标题栏。 */
  function overlapArea(a, b){
    var w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    var h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return (w > 0 && h > 0) ? w * h : 0;
  }

  function takenRects(){
    var out = [];
    if(window.JTFig && JTFig.isOpen && JTFig.isOpen()){
      var fw = document.getElementById('fig-win');
      if(fw) out.push(fw.getBoundingClientRect());
    }
    list.forEach(function(it){
      var el2 = it.layer && it.layer.querySelector('.draft-win');
      if(el2 && !el2.classList.contains('hidden')) out.push(el2.getBoundingClientRect());
    });
    return out;
  }

  function place(){
    var bp = document.getElementById('board-pane');
    var r = bp ? bp.getBoundingClientRect() : { left:0, width:window.innerWidth };
    var vw = window.innerWidth, vh = window.innerHeight;
    /* 先算书写区左边界，但不能超过屏幕右边界 —— 手机竖屏时书写区比草稿窗还窄，
       再死守“不盖题目”就会把窗口整个推出屏幕外 */
    var maxL = Math.max(12, vw - size.w - 12);
    var minL = Math.min(Math.max(12, r.left + 12), maxL);
    /* 底部要给工具栏和页码键留出 92px，否则新窗会把它们盖住、点不到 */
    var minT = 12, maxT = Math.max(12, vh - size.h - 92);
    var baseLeft = Math.min(maxL, Math.max(minL, r.left + (r.width - size.w) / 2));
    var baseTop = Math.min(maxT, Math.max(minT, (vh - size.h) / 2 - 20));
    var taken = takenRects();
    var best = null, bestScore = Infinity;

    /* 在书写区里铺一张候选网格：中心、四个斜角、以及贴边的位置。
       窗口比书写区还宽时自然退化成只有几个可用点。 */
    var xs = [baseLeft, baseLeft - 74, baseLeft + 74, minL, maxL, baseLeft - 148, baseLeft + 148];
    var ys = [baseTop, baseTop - 78, baseTop + 78, minT, maxT, baseTop - 156, baseTop + 156];

    xs.forEach(function(x){
      ys.forEach(function(y){
        var left = Math.max(minL, Math.min(maxL, x));
        var top = Math.max(minT, Math.min(maxT, y));
        var box = { left:left, top:top, right:left + size.w, bottom:top + size.h };
        var score = 0;
        taken.forEach(function(t){
          score += overlapArea(box, t);
          /* 把别人标题栏盖住是最难受的：那块就再也点不到了 */
          var band = { left:t.left, top:t.top, right:t.right, bottom:t.top + 40 };
          score += overlapArea(box, band) * 5;
        });
        /* 同样干净时优先靠近书写区中心 */
        score += Math.abs(left - baseLeft) * 30 + Math.abs(top - baseTop) * 30;
        if(score < bestScore){ bestScore = score; best = box; }
      });
    });

    pos.left = best.left;
    pos.top = best.top;
    pillPos.left = Math.min(vw - 130, pos.left + size.w - 120);
    pillPos.top = Math.min(vh - 56, pos.top + size.h - 52);
  }

  /* ---------- 开 / 收 / 关 ---------- */
  function openPanel(){
    clampWin();
    paintWin();
    win.classList.remove('hidden');
    pill.classList.remove('on');
    raise();
    board.resize();
    updateNote();
    syncToolUI();
  }

  function collapse(){
    if(win.classList.contains('hidden')) return;
    pillPos.left = Math.min(window.innerWidth - 130, pos.left + size.w - 120);
    pillPos.top = Math.min(window.innerHeight - 56, pos.top + size.h - 52);
    pill.classList.add('on');
    clampPill();
    paintPill();
    win.classList.add('hidden');
    board.resetInput();
    raise();
    JT.toast('草稿已收起，点胶囊继续写', 'fa-note-sticky');
  }

  function expand(){
    pill.classList.remove('on');
    win.classList.remove('hidden');
    clampWin();
    paintWin();
    raise();
    board.resize();
  }

  function destroy(silent){
    /* 关掉一块就把自己的监听、看门狗、DOM 全部摘干净：
       反复开关几十次也不会留下僵尸实例 */
    if(offHead) offHead();
    if(offPill) offPill();
    window.removeEventListener('resize', onWinResize);
    board.destroy();
    layer.remove();
    var i = list.indexOf(inst);
    if(i >= 0) list.splice(i, 1);
    if(!silent) JT.toast('草稿已关闭，再点「板中板」会新建一块', 'fa-note-sticky');
  }

  var inst = {
    layer: layer,
    board: function(){ return board; },
    close: destroy,
    collapse: collapse,
    expand: expand,
    insert: insertToBoard
  };

  place();
  openPanel();
  list.push(inst);
  return inst;
}

function closeAll(){
  /* 批量关闭（进新题 / 返回准备）时不要连弹一串提示 */
  list.slice().forEach(function(inst){ inst.close(true); });
}

window.JTBib = {
  /* 每次调用都是「新建一块」——关掉就销毁，再点得到一块干净的 */
  create: build,
  open: build,
  toggle: build,
  close: closeAll,
  closeAll: closeAll,
  count: function(){ return list.length; },
  list: function(){ return list.slice(); },
  isOpen: function(){ return list.length > 0; }
};

})();
