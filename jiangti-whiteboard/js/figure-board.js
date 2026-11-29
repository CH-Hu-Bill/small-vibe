/* ============================================================
   配图白板
   · 独立世界：图片与笔迹共用同一套 transform，放大时标注跟图一起走，不会脱图
   · 独立数据：自己的元素数组与撤销栈，和主白板互不影响
   · 交互：单指书写；双指捏合缩放 + 平移；滚轮缩放；「抓手」单指平移
   · 收起：变成可拖动胶囊，点一下原地展开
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
        '<span class="float-title"><i class="fas fa-image"></i>配图白板</span>' +
        '<span class="fig-zoom" id="fig-zoom">100%</span>' +
        '<button class="float-btn" data-act="out" title="缩小"><i class="fas fa-minus"></i></button>' +
        '<button class="float-btn" data-act="in" title="放大"><i class="fas fa-plus"></i></button>' +
        '<button class="float-btn" data-act="fit" title="适应窗口"><i class="fas fa-expand"></i></button>' +
        '<button class="float-btn" data-act="hand" title="抓手：单指拖动画面"><i class="fas fa-hand"></i></button>' +
        '<button class="float-btn" data-act="collapse" title="收起为悬浮窗"><i class="fas fa-chevron-down"></i></button>' +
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
    onView: function(v){
      var z = layer.querySelector('#fig-zoom');
      if(z) z.textContent = Math.round(v.k * 100) + '%';
    },
    onCommit: updateNote
  });

  /* 工具条 */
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
    '<button class="bib-mini" data-act="undo" title="撤销"><i class="fas fa-rotate-left"></i></button>' +
    '<button class="bib-mini" data-act="clear" title="清空标注"><i class="fas fa-trash"></i></button>' +
    '<button class="bib-mini primary" data-act="fit" title="回到适应窗口">适应</button>';
  foot.innerHTML = html;

  foot.querySelectorAll('.bib-dot').forEach(function(d){
    d.onclick = function(){
      pen.color = d.dataset.c;
      board.setPen({ color: pen.color });
      foot.querySelectorAll('.bib-dot').forEach(function(x){ x.classList.toggle('on', x === d); });
    };
  });
  foot.querySelector('[data-w="2"]').onclick = function(){ pen.width = 2; board.setPen({ width:2 }); };
  foot.querySelector('[data-w="6"]').onclick = function(){ pen.width = 6; board.setPen({ width:6 }); };
  foot.querySelector('[data-act="undo"]').onclick = function(){
    if(!board.undo()) JT.toast('没有可撤销的标注', 'fa-rotate-left');
    updateNote();
  };
  foot.querySelector('[data-act="clear"]').onclick = function(){
    if(!board.elements().length) return;
    JT.confirm({ title:'清空标注？', text:'只清掉配图上的批注，图片和主白板都不受影响。', okLabel:'清空', danger:true })
      .then(function(ok){ if(ok){ board.clear(); updateNote(); } });
  };
  foot.querySelector('[data-act="fit"]').onclick = function(){ board.fit(); };

  layer.querySelector('[data-act="out"]').onclick = function(){ zoomStep(1 / 1.2); };
  layer.querySelector('[data-act="in"]').onclick = function(){ zoomStep(1.2); };
  layer.querySelector('[data-act="fit"]').onclick = function(){ board.fit(); };
  layer.querySelector('[data-act="collapse"]').onclick = collapse;
  layer.querySelector('[data-act="close"]').onclick = closeAll;

  var handBtn = layer.querySelector('[data-act="hand"]');
  handBtn.onclick = function(){
    var next = board.getTool() !== 'pan';
    board.setTool(next ? 'pan' : 'pen');
    handBtn.classList.toggle('on', next);
    body.style.cursor = next ? 'grab' : 'crosshair';
    JT.toast(next ? '抓手模式：拖动画面' : '回到书写', next ? 'fa-hand' : 'fa-pen');
  };

  /* 标题栏拖动 */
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

  /* 缩放窗口 */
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
    onStart: function(){ baseSize = { w:size.w, h:size.h }; },
    onEnd: function(){ baseSize = null; board.resize(true); }
  });

  /* 滚轮缩放（以光标为锚点） */
  canvas.addEventListener('wheel', function(e){
    e.preventDefault();
    board.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.09 : 1 / 1.09);
  }, { passive:false });

  canvas.addEventListener('dblclick', function(){ board.fit(); });

  /* 胶囊 */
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
    clampWin(); paintWin();
    clampPill(); paintPill();
    board.resize();
  });
}

function raise(){ JT.raiseLayer(layer); }

function zoomStep(f){
  var r = canvas.getBoundingClientRect();
  board.zoomAt(r.left + r.width / 2, r.top + r.height / 2, f);
}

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

/* 载入一张新配图：换图时清空上一题的标注与历史 */
function setFigure(dataUrl){
  build();
  if(!dataUrl){ hasFigure = false; return; }
  hasFigure = true;
  var img = new Image();
  img.onload = function(){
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
  if(!placed){
    placed = true;
    /* 默认落在书写区正中偏上：不压住底部工具栏，也不压住页码键 */
    var bp = document.getElementById('board-pane');
    var r = bp ? bp.getBoundingClientRect() : { left:0, width:window.innerWidth };
    pos.left = Math.max(12, r.left + (r.width - size.w) / 2);
    pos.top = Math.max(12, (window.innerHeight - size.h) / 2 - 26);
    /* 板中板已经开着的话，配图窗往上错开，避免整个盖住草稿 */
    var bib = document.getElementById('bib-layer');
    if(bib && bib.classList.contains('on')){ pos.left -= 30; pos.top -= 40; }
  }
  clampWin();
  paintWin();
  win.classList.remove('hidden');
  pill.classList.remove('on');
  raise();
  board.resize();
  if(needFit){ board.fit(); needFit = false; }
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
}

function closeAll(){
  if(!open) return;
  open = false;
  collapsed = false;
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
