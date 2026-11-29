/* ============================================================
   板中板（草稿板）
   · 展开：640×450 玻璃窗，顶部胶囊手柄拖动，右下角可缩放
   · 收起：变成可拖动的悬浮胶囊，内容一笔不丢，点一下原地展开
   · 与主白板完全隔离：独立元素数组、独立撤销栈
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};

var COLORS = ['#ffffff', '#FF6B63', '#FFD166', '#45D47D', '#5AB8FF', '#C79BFF'];

var layer, win, body, canvas, board, pill, built = false;
var open = false, collapsed = false, placed = false;
var pos = { left:0, top:0 }, size = { w:640, h:450 };
var pillPos = { left:0, top:0 };
var pen = { color:'#ffffff', width:3 };

function build(){
  if(built) return;
  built = true;
  layer = document.getElementById('bib-layer');
  layer.innerHTML =
    '<div class="float-win bib-win" id="bib-win">' +
      '<div class="float-head" id="bib-head">' +
        '<span class="float-grip"></span>' +
        '<span class="float-title"><i class="fas fa-note-sticky"></i>板中板</span>' +
        '<button class="float-btn" data-act="collapse" title="收起为悬浮窗"><i class="fas fa-chevron-down"></i></button>' +
        '<button class="float-btn close" data-act="close" title="关闭"><i class="fas fa-times"></i></button>' +
      '</div>' +
      '<div class="float-body" id="bib-body">' +
        '<canvas id="bib-canvas"></canvas>' +
        '<div class="bib-hint" id="bib-hint">按住顶部胶囊拖动位置<br>在这里写，不影响主板书</div>' +
      '</div>' +
      '<div class="float-foot" id="bib-foot"></div>' +
      '<div class="float-resize" id="bib-resize" title="拖动调整大小"></div>' +
    '</div>' +
    '<div class="float-pill" id="bib-pill"><i class="fas fa-note-sticky"></i>草稿<span class="pill-note" id="bib-note"></span></div>';

  win = layer.querySelector('#bib-win');
  body = layer.querySelector('#bib-body');
  canvas = layer.querySelector('#bib-canvas');
  pill = layer.querySelector('#bib-pill');

  board = JT.createBoard({
    canvas: canvas, host: body, bg: '#0F261E',
    color: pen.color, width: pen.width, eraserSize: 52,
    maxUndo: 40,
    onCommit: updateNote
  });

  /* 底部工具条：色点 / 粗细 / 撤销 / 清空 / 插入白板（原 .bib-foot 的构成） */
  var foot = layer.querySelector('#bib-foot');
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
    '<button class="bib-mini primary" data-act="insert" title="把草稿贴到主白板">插入白板</button>';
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
    if(!board.undo()) JT.toast('没有可撤销的笔迹', 'fa-rotate-left');
    updateNote();
  };
  foot.querySelector('[data-act="clear"]').onclick = function(){
    if(!board.elements().length) return;
    JT.confirm({ title:'清空板中板？', text:'只会清掉这张草稿，主白板不受影响。', okLabel:'清空', danger:true })
      .then(function(ok){
        if(!ok) return;
        board.clear();
        updateNote();
        JT.toast('板中板已清空', 'fa-eraser');
      });
  };
  foot.querySelector('[data-act="insert"]').onclick = insertToBoard;

  /* 标题栏拖动 */
  var head = layer.querySelector('#bib-head');
  JT.dragify(head, function(dx, dy){
    pos.left = basePos.left + dx;
    pos.top = basePos.top + dy;
    clampWin();
    paintWin();
  }, {
    onStart: function(){ raise(); },
    onMoveStart: function(){ head.classList.add('dragging'); },
    onEnd: function(){ head.classList.remove('dragging'); }
  });
  var basePos = { left:0, top:0 };
  head.addEventListener('pointerdown', function(){
    basePos = { left:pos.left, top:pos.top };
    raise();
  }, true);

  /* 右下角缩放 */
  var rz = layer.querySelector('#bib-resize');
  var baseSize = null;
  JT.dragify(rz, function(dx, dy){
    if(!baseSize) return;
    size.w = Math.max(360, Math.min(window.innerWidth - 40, baseSize.w + dx));
    size.h = Math.max(300, Math.min(window.innerHeight - 40, baseSize.h + dy));
    win.style.width = size.w + 'px';
    win.style.height = size.h + 'px';
    board.resize();
  }, {
    onStart: function(){ baseSize = { w:size.w, h:size.h }; },
    onEnd: function(){ baseSize = null; board.resize(); }
  });

  /* 收起 / 关闭 */
  layer.querySelector('[data-act="collapse"]').onclick = collapse;
  layer.querySelector('[data-act="close"]').onclick = closeAll;

  /* 胶囊：拖动只挪位置，没拖动才算点击展开 */
  JT.dragify(pill, function(dx, dy){
    pillPos.left = pillBase.left + dx;
    pillPos.top = pillBase.top + dy;
    clampPill();
    paintPill();
  }, {
    onStart: function(){ pillBase = { left:pillPos.left, top:pillPos.top }; raise(); },
    onEnd: function(moved){ if(!moved) expand(); }
  });
  var pillBase = { left:0, top:0 };

  /* 整窗任意位置按下都置顶 */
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
  var pw = pill.offsetWidth || 110, ph = pill.offsetHeight || 44;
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
  var note = layer.querySelector('#bib-note');
  if(note) note.textContent = n ? n + ' 笔' : '';
  var hint = layer.querySelector('#bib-hint');
  if(hint) hint.style.display = n ? 'none' : '';
}

function insertToBoard(){
  if(!board || !board.elements().length){
    JT.toast('板中板还是空的', 'fa-info-circle');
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
    /* 连贴几张时逐次错开 18px，否则全都叠在正中间 */
    var n = (insertToBoard.n = (insertToBoard.n || 0) + 1);
    var off = ((n - 1) % 4) * 18;
    main.addImage(img, { w:w, h:h, x:(sz.w - w) / 2 + off, y:(sz.h - h) / 2 + off });
    JT.toast('草稿已贴到主白板', 'fa-check');
    collapse();
  };
  img.src = url;
}

function openPanel(){
  build();
  if(open && !collapsed){ raise(); return; }
  if(open && collapsed){ expand(); return; }
  open = true;
  collapsed = false;
  layer.classList.add('on');
  if(!placed){
    placed = true;
    var bp = document.getElementById('board-pane');
    var r = bp ? bp.getBoundingClientRect() : { left:0, width:window.innerWidth };
    pos.left = Math.max(16, r.left + (r.width - size.w) / 2 + 72);
    pos.top = Math.max(16, (window.innerHeight - size.h) / 2 - 10);
    /* 配图白板已经开着的话，草稿窗往下错开一点，两层标题栏都还看得见 */
    var fig = document.getElementById('fig-layer');
    if(fig && fig.classList.contains('on')){ pos.left += 42; pos.top += 46; }
  }
  clampWin();
  paintWin();
  win.classList.remove('hidden');
  pill.classList.remove('on');
  raise();
  board.resize();
  updateNote();
}

function collapse(){
  if(!open || collapsed) return;
  collapsed = true;
  /* 胶囊落在窗口右下角附近，视线不丢 */
  pillPos.left = Math.min(window.innerWidth - 130, pos.left + size.w - 120);
  pillPos.top = Math.min(window.innerHeight - 56, pos.top + size.h - 52);
  pill.classList.add('on');
  clampPill();
  paintPill();
  win.classList.add('hidden');
  JT.raiseLayer(layer);
  JT.toast('草稿已收起，点胶囊继续写', 'fa-note-sticky');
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
  updateNote();
}

function closeAll(){
  if(!open) return;
  open = false;
  collapsed = false;
  layer.classList.remove('on');
  pill.classList.remove('on');
  JT.toast('板中板已关闭（内容还在）', 'fa-note-sticky');
}

window.JTBib = {
  open: openPanel,
  close: closeAll,
  collapse: collapse,
  expand: expand,
  toggle: function(){ if(open && !collapsed) collapse(); else openPanel(); },
  isOpen: function(){ return open && !collapsed; },
  board: function(){ return board; }
};

})();
