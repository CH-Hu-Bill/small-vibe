/* ============================================================
   配图白板
   · 独立世界：图片与笔迹共用同一套 transform，放大时标注跟图一起走，不会脱图
   · 独立数据：自己的元素数组与撤销栈，和主白板互不影响
   · 交互：单指书写；双指捏合缩放 + 平移；滚轮缩放；「抓手」单指平移
   · 所有按钮走同一条事件委托：不会再出现“点了没反应”的死按钮
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};

var COLORS = ['#FF6B63', '#FFD166', '#45D47D', '#5AB8FF', '#ffffff', '#C79BFF'];

var layer, win, body, canvas, board, pill, hint, built = false;
var open = false, collapsed = false, placed = false;
var pos = { left:0, top:0 }, size = { w:680, h:500 };
var pillPos = { left:0, top:0 };
var pen = { color:'#FF6B63', width:3 };
var hasFigure = false, needFit = false;

function build(){
  if(built) return;
  built = true;
  layer = document.getElementById('fig-layer');
  layer.innerHTML =
    '<div class="float-win fig-win" id="fig-win">' +
      '<div class="float-head" id="fig-head">' +
        '<span class="float-title"><i class="fas fa-image"></i>配图</span>' +
        '<span class="fig-zoom" id="fig-zoom">100%</span>' +
        '<button class="float-btn" data-act="out" title="缩小"><i class="fas fa-minus"></i></button>' +
        '<button class="float-btn" data-act="in" title="放大"><i class="fas fa-plus"></i></button>' +
        '<button class="float-btn" data-act="fit" title="适应窗口"><i class="fas fa-expand"></i></button>' +
        '<button class="float-btn" data-act="hand" title="抓手：单指拖动画面"><i class="fas fa-hand"></i></button>' +
        '<button class="float-btn" data-act="collapse" title="收起为悬浮胶囊"><i class="fas fa-chevron-down"></i></button>' +
        '<button class="float-btn close" data-act="close" title="关闭"><i class="fas fa-times"></i></button>' +
      '</div>' +
      '<div class="float-body" id="fig-body">' +
        '<canvas id="fig-canvas"></canvas>' +
        '<div class="bib-hint" id="fig-hint">单指书写 · 双指缩放平移<br>标注跟着配图一起缩放</div>' +
      '</div>' +
      '<div class="float-foot" id="fig-foot"></div>' +
      '<div class="float-resize" id="fig-resize" title="拖动调整大小"></div>' +
    '</div>' +
    '<div class="float-pill" id="fig-pill"><i class="fas fa-image"></i>配图<span class="pill-note" id="fig-note"></span></div>';

  win = layer.querySelector('#fig-win');
  body = layer.querySelector('#fig-body');
  canvas = layer.querySelector('#fig-canvas');
  pill = layer.querySelector('#fig-pill');
  hint = layer.querySelector('#fig-hint');

  board = JT.createBoard({
    canvas: canvas, host: body, bg: '#0A1A14',
    color: pen.color, width: pen.width, eraserSize: 48,
    pinch: true, minZoom: .25, maxZoom: 8, maxUndo: 40,
    imageRadius: 6,   /* 配图是“看清原图”，只留一点点圆角，别裁掉图形边角 */
    onView: syncZoom,
    onCommit: updateNote
  });

  /* ---------- 底部工具条 ---------- */
  var foot = layer.querySelector('#fig-foot');
  var html = '';
  COLORS.forEach(function(c, i){
    html += '<span class="bib-dot' + (i === 0 ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + ';' +
      (c === '#ffffff' ? 'box-shadow:0 0 0 1px rgba(0,0,0,.25) inset;' : '') + '"></span>';
  });
  html += '<span class="bib-sep"></span>' +
    '<button class="bib-mini" data-w="2" title="细">细</button>' +
    '<button class="bib-mini" data-w="6" title="粗">粗</button>' +
    '<span class="bib-sep"></span>' +
    '<button class="bib-mini" data-act="eraser" title="橡皮"><i class="fas fa-eraser"></i></button>' +
    '<button class="bib-mini" data-act="undo" title="撤销"><i class="fas fa-rotate-left"></i></button>' +
    '<button class="bib-mini" data-act="clear" title="清空标注"><i class="fas fa-trash"></i></button>';
  foot.innerHTML = html;

  /* ---------- 统一事件委托 ----------
     之前是每个按钮单独 querySelector 绑事件，标题栏和工具条里各有一个
     data-act="fit" 时只有第一个被绑上，第二个就是死按钮。
     改成容器级委托后，同一个动作出现在几处都能用。 */
  layer.addEventListener('click', function(e){
    var t = e.target.closest('[data-act],[data-c],[data-w]');
    if(!t || !layer.contains(t)) return;

    if(t.dataset.c){ pickColor(t); return; }
    if(t.dataset.w){ pickWidth(+t.dataset.w); return; }

    switch(t.dataset.act){
      case 'out': zoomStep(1 / 1.2); break;
      case 'in': zoomStep(1.2); break;
      case 'fit': board.fit(); break;
      case 'hand': toggleHand(); break;
      case 'eraser': toggleEraser(); break;
      case 'collapse': collapse(); break;
      case 'close': closeAll(); break;
      case 'undo':
        if(!board.undo()) JT.toast('没有可撤销的标注', 'fa-rotate-left');
        updateNote();
        break;
      case 'clear': clearMarks(); break;
      case 'expand': expand(); break;
    }
  });

  /* ---------- 标题栏拖动 ---------- */
  var head = layer.querySelector('#fig-head');
  var basePos = { left:0, top:0 };
  head.addEventListener('pointerdown', function(){
    basePos = { left:pos.left, top:pos.top };
    raise();
  }, true);
  JT.dragify(head, function(dx, dy){
    pos.left = basePos.left + dx;
    pos.top = basePos.top + dy;
    clampWin();
    paintWin();
  }, {
    onMoveStart: function(){ head.classList.add('dragging'); },
    onEnd: function(){ head.classList.remove('dragging'); }
  });

  /* ---------- 拖右下角改窗口大小 ---------- */
  var rz = layer.querySelector('#fig-resize'), baseSize = null;
  JT.dragify(rz, function(dx, dy){
    if(!baseSize) return;
    /* 上限按“当前左上角到窗口边缘”算，窗口拉大也不会顶出屏幕 */
    var maxW = Math.max(360, window.innerWidth - pos.left - 12);
    var maxH = Math.max(300, window.innerHeight - pos.top - 12);
    size.w = Math.max(360, Math.min(maxW, baseSize.w + dx));
    size.h = Math.max(300, Math.min(maxH, baseSize.h + dy));
    win.style.width = size.w + 'px';
    win.style.height = size.h + 'px';
    board.resize(true);   /* 图与笔迹一起按比例跟着窗口缩放 */
  }, {
    onStart: function(){ baseSize = { w:size.w, h:size.h }; win.classList.add('resizing'); },
    onEnd: function(){ baseSize = null; win.classList.remove('resizing'); board.resize(true); }
  });

  /* 滚轮缩放（以光标为锚点）；Ctrl/⌘ + 滚轮也走同一条 */
  canvas.addEventListener('wheel', function(e){
    e.preventDefault();
    board.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.09 : 1 / 1.09);
  }, { passive:false });

  /* 双击空白：回到适应窗口 */
  canvas.addEventListener('dblclick', function(){ board.fit(); });

  /* ---------- 收起胶囊 ---------- */
  var pillBase = { left:0, top:0 };
  JT.dragify(pill, function(dx, dy){
    pillPos.left = pillBase.left + dx;
    pillPos.top = pillBase.top + dy;
    clampPill();
    paintPill();
  }, {
    onStart: function(){ pillBase = { left:pillPos.left, top:pillPos.top }; raise(); },
    onEnd: function(moved){ if(!moved) expand(); }
  });

  win.addEventListener('pointerdown', raise, true);

  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && open && !collapsed) collapse();
  });

  window.addEventListener('resize', function(){
    if(!open) return;
    /* 旋转屏幕 / 改窗口大小后，窗户不能比视口还大 */
    var maxW = Math.max(320, window.innerWidth - 24);
    var maxH = Math.max(280, window.innerHeight - 120);
    if(size.w > maxW || size.h > maxH){
      size.w = Math.min(size.w, maxW);
      size.h = Math.min(size.h, maxH);
    }
    clampWin(); paintWin();
    clampPill(); paintPill();
    board.resize();
  });
}

/* ---------- 工具状态 ---------- */
function syncZoom(v){
  var z = layer && layer.querySelector('#fig-zoom');
  if(z) z.textContent = Math.round((v ? v.k : 1) * 100) + '%';
}

function syncToolUI(){
  if(!board) return;
  var tool = board.getTool();
  var hb = layer && layer.querySelector('[data-act="hand"]');
  var eb = layer && layer.querySelector('[data-act="eraser"]');
  if(hb) hb.classList.toggle('on', tool === 'pan');
  if(eb) eb.classList.toggle('on', tool === 'eraser');
  if(body) body.style.cursor = tool === 'pan' ? 'grab' : 'crosshair';
}

/* 抓手是「漫游」模式：单指拖动画面。切回笔时要顺手把光标与按钮一起复位 */
function usePen(){
  if(board.getTool() === 'pen') return;
  board.setTool('pen');
  syncToolUI();
}

function toggleHand(){
  var next = board.getTool() !== 'pan';
  board.setTool(next ? 'pan' : 'pen');
  syncToolUI();
  if(next) JT.toast('抓手：单指拖动画面，再点一次回到书写', 'fa-hand');
}

function toggleEraser(){
  var next = board.getTool() !== 'eraser';
  board.setTool(next ? 'eraser' : 'pen');
  syncToolUI();
  if(next) JT.toast('橡皮：擦掉配图上的标注', 'fa-eraser');
}

function pickColor(d){
  usePen();
  pen.color = d.dataset.c;
  board.setPen({ color: pen.color });
  layer.querySelectorAll('.bib-dot').forEach(function(x){ x.classList.toggle('on', x === d); });
}

function pickWidth(w){
  usePen();
  pen.width = w;
  board.setPen({ width:w });
  layer.querySelectorAll('[data-w]').forEach(function(x){ x.classList.toggle('on', +x.dataset.w === w); });
}

function clearMarks(){
  if(!board.elements().length) return;
  JT.confirm({ title:'清空标注？', text:'只清掉配图上的批注，图片和主白板都不受影响。', okLabel:'清空', danger:true })
    .then(function(ok){
      if(!ok) return;
      board.clear();
      updateNote();
    });
}

function raise(){ JT.raiseLayer(layer); }

function zoomStep(f){
  var r = canvas.getBoundingClientRect();
  board.zoomAt(r.left + r.width / 2, r.top + r.height / 2, f);
}

/* ---------- 几何 ---------- */
function clampWin(){
  var vw = window.innerWidth, vh = window.innerHeight;
  pos.left = Math.max(0, Math.min(vw - size.w, pos.left));
  pos.top = Math.max(0, Math.min(vh - size.h, pos.top));
}
function paintWin(){
  win.style.left = Math.round(pos.left) + 'px';
  win.style.top = Math.round(pos.top) + 'px';
  win.style.width = size.w + 'px';
  win.style.height = size.h + 'px';
}
function clampPill(){
  var vw = window.innerWidth, vh = window.innerHeight;
  var pw = pill.offsetWidth || 100, ph = pill.offsetHeight || 44;
  pillPos.left = Math.max(8, Math.min(vw - pw - 8, pillPos.left));
  pillPos.top = Math.max(8, Math.min(vh - ph - 8, pillPos.top));
}
function paintPill(){
  pill.style.left = Math.round(pillPos.left) + 'px';
  pill.style.top = Math.round(pillPos.top) + 'px';
}
function updateNote(){
  if(!layer) return;
  var n = board ? board.elements().length : 0;
  var note = layer.querySelector('#fig-note');
  if(note) note.textContent = n ? n + ' 笔' : '';
}

/* ---------- 载入新配图 ---------- */
function setFigure(dataUrl){
  build();
  if(!dataUrl){ hasFigure = false; return; }
  hasFigure = true;
  var img = new Image();
  img.onload = function(){
    board.resetInput();
    board.setBg('#0A1A14');
    board.setState({ els:[], stack:[[]], idx:0 });
    /* 窗口可能还没显示（宽高为 0），先不 fit，等 open 之后再适配 */
    board.setImage(img, true);
    needFit = true;
    if(open && !collapsed){ board.resize(); board.fit(); needFit = false; }
    if(hint) hint.style.display = 'none';
    updateNote();
  };
  img.src = dataUrl;
}

function openPanel(){
  build();
  if(!hasFigure){
    JT.toast('本题没有配图，可以在准备界面重新框选', 'fa-image');
    return;
  }
  if(open && !collapsed){ raise(); return; }
  if(open && collapsed){ expand(); return; }
  open = true;
  collapsed = false;
  layer.classList.add('on');
  /* 手机/平板竖屏：窗户不能比屏幕还宽，否则标题栏按钮直接看不见 */
  var maxW = window.innerWidth - 24, maxH = window.innerHeight - 120;
  if(size.w > maxW || size.h > maxH){
    size.w = Math.max(320, Math.min(size.w, maxW));
    size.h = Math.max(280, Math.min(size.h, maxH));
  }
  if(!placed){
    placed = true;
    /* 默认落在书写区正中偏上：不压住底部工具栏，也不压住页码键 */
    var bp = document.getElementById('board-pane');
    var r = bp ? bp.getBoundingClientRect() : { left:0, width:window.innerWidth };
    pos.left = Math.max(12, r.left + (r.width - size.w) / 2);
    pos.top = Math.max(12, (window.innerHeight - size.h) / 2 - 26);
    /* 草稿板已经开着的话，配图窗往上错开，两层标题栏都露出来 */
    if(window.JTBib && JTBib.count && JTBib.count() > 0){ pos.left -= 36; pos.top -= 48; }
  }
  clampWin();
  paintWin();
  win.classList.remove('hidden');
  pill.classList.remove('on');
  syncToolUI();
  raise();
  board.resize();
  if(needFit){ board.fit(); needFit = false; }
  syncZoom({ k: board.getView().k });
  if(hint) hint.style.display = board.elements().length ? 'none' : '';
}

function collapse(){
  if(!open || collapsed) return;
  collapsed = true;
  pillPos.left = Math.min(window.innerWidth - 120, pos.left + 16);
  pillPos.top = Math.min(window.innerHeight - 56, pos.top + 40);
  pill.classList.add('on');
  clampPill();
  paintPill();
  win.classList.add('hidden');
  board.resetInput();
  JT.raiseLayer(layer);
  JT.toast('配图已收起，点胶囊继续看', 'fa-image');
}

function expand(){
  if(!open) return;
  collapsed = false;
  pill.classList.remove('on');
  win.classList.remove('hidden');
  clampWin();
  paintWin();
  raise();
  board.resize();
  syncZoom({ k: board.getView().k });
}

function closeAll(){
  if(!open) return;
  open = false;
  collapsed = false;
  board.resetInput();
  usePen();
  syncToolUI();
  layer.classList.remove('on');
  pill.classList.remove('on');
}

window.JTFig = {
  open: openPanel,
  close: closeAll,
  collapse: collapse,
  expand: expand,
  toggle: function(){ if(open && !collapsed) collapse(); else openPanel(); },
  isOpen: function(){ return open && !collapsed; },
  setFigure: setFigure,
  hasFigure: function(){ return hasFigure; },
  board: function(){ return board; }
};

})();
