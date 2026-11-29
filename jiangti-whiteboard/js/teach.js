/* ============================================================
   讲题界面装配
   · 左右分栏 + 可拖动分隔条（宽度比例记在 localStorage）
   · 工具栏沿用原版胶囊与滑动指示器
   · 页面只保留最简「加页 / 翻页」，撤销历史按页隔离
   · 浮窗 z 序交给 JT.raiseLayer：谁在交互谁在最上面
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};
var $ = function(id){ return document.getElementById(id); };

var PEN_COLORS = ['#000000', '#ffffff', '#2DC360', '#ff0000', '#ffff00', '#0000ff', '#800080', '#ffa500'];
var LS = { size:'jt_q_size', split:'jt_q_split' };

var board = null;
var state = { pages: [], idx: 0, qSize: 19, data: null, pop: null, popAnchor: null };
/* 题目批注：和主白板同构的第二块板，坐标铺满整段题干（跟着内容滚动） */
var anno = { board: null, on: false, raf: 0 };
var lastTarget = 'main';   /* 最近落笔的板：撤销跟着它走 */

var el = {};

function cacheDom(){
  el.scenePrep = $('scene-prep');
  el.scene = $('scene-teach');
  el.teach = $('teach');
  el.qPane = $('q-pane');
  el.qBody = $('q-body');
  el.qTitle = $('q-title');
  el.qScroll = $('q-scroll');
  el.qAnno = $('q-anno');
  el.btnAnno = $('btn-anno');
  el.annoBar = $('anno-bar');
  el.qSize = $('q-size');
  el.qSizeVal = $('q-size-val');
  el.splitter = $('splitter');
  el.host = $('board-host');
  el.boardPane = $('board-pane');
  el.toolbar = $('teach-toolbar');
  el.indicator = $('tool-indicator');
  el.pageNav = $('page-nav');
  el.back = $('btn-prep');
  el.pageInd = $('page-ind');
  el.clock = $('clock');
  el.gpop = $('gpop-root');
}

/* ---------- 初始化 ---------- */
function ensureBoard(){
  if(board) return;
  board = JT.createBoard({
    canvas: $('main-canvas'),
    host: el.host,
    bg: '#0F261E',
    color: '#ffffff',
    width: 4,
    eraserSize: 64,
    maxUndo: 60,
    onCommit: function(){ lastTarget = 'main'; }
  });
  JT.teach.board = board;
  window.addEventListener('resize', function(){ board.resize(); });
}

function restorePrefs(){
  var s = parseInt(localStorage.getItem(LS.size), 10);
  state.qSize = (s >= 14 && s <= 34) ? s : 19;
  el.qSize.value = state.qSize;
  el.qSizeVal.textContent = state.qSize;
  el.qPane.style.setProperty('--q-size', state.qSize + 'px');

  var sp = parseFloat(localStorage.getItem(LS.split));
  if(sp >= 22 && sp <= 62) el.qPane.style.width = sp + '%';
}

/* ---------- 题目批注 ---------- */
function ensureAnno(){
  if(anno.board) return anno.board;
  anno.board = JT.createBoard({
    canvas: el.qAnno,
    host: el.qScroll,
    bg: 'transparent',
    color: '#FFD166',
    width: 3,
    eraserSize: 36,
    maxUndo: 30,
    /* 画布要盖住整段题干，而不是只盖住一屏。
       高度必须从 .q-body 量，不能用 q-scroll 的 scrollHeight ——
       canvas 自己是 absolute，会把 scrollHeight 一起撑大，
       下一次再量就更高，几次 resize 之后画布会无限长下去。 */
    measure: function(){
      var cs = getComputedStyle(el.qScroll);
      var padB = parseFloat(cs.paddingBottom) || 0;
      var h = el.qBody.offsetTop + el.qBody.offsetHeight + padB;
      return {
        w: Math.max(1, el.qScroll.clientWidth),
        h: Math.max(el.qScroll.clientHeight, Math.ceil(h))
      };
    },
    onCommit: function(){ lastTarget = 'anno'; }
  });
  if(window.ResizeObserver){
    new ResizeObserver(syncAnnoSize).observe(el.qBody);
  }
  return anno.board;
}

function syncAnnoSize(){
  if(!anno.board || anno.raf) return;
  anno.raf = requestAnimationFrame(function(){
    anno.raf = 0;
    if(anno.board) anno.board.resize();
  });
}

function setAnnoMode(on){
  on = !!on;
  var changed = (on !== anno.on);
  ensureAnno();
  anno.on = on;
  el.qPane.classList.toggle('anno-on', on);
  if(on){
    setTool('pen');
    syncAnnoSize();
    if(changed) JT.toast('题目批注：直接在题干上圈画，写完点「完成」', 'fa-pen-fancy');
  } else {
    anno.board.resetInput();
  }
  paintAnnoTools();
}

function paintAnnoTools(){
  if(!el.annoBar) return;
  var t = anno.board ? anno.board.getTool() : 'pen';
  el.annoBar.querySelectorAll('[data-anno]').forEach(function(b){
    var a = b.dataset.anno;
    if(a === 'pen' || a === 'eraser') b.classList.toggle('on', a === t);
  });
}

function bindAnno(){
  el.btnAnno.onclick = function(){ setAnnoMode(!anno.on); };
  el.annoBar.addEventListener('click', function(e){
    var b = e.target.closest('[data-anno]');
    if(!b) return;
    var a = b.dataset.anno;
    if(a === 'pen' || a === 'eraser'){ setTool(a); return; }
    if(a === 'done'){ setAnnoMode(false); return; }
    if(a === 'undo'){
      if(!anno.board || !anno.board.undo()) JT.toast('没有可撤销的圈画', 'fa-rotate-left');
      return;
    }
    if(a === 'clear'){
      if(!anno.board || !anno.board.elements().length) return;
      JT.confirm({ title:'清空题目圈画？', text:'只清掉题干上的圈画，板书不受影响。', okLabel:'清空', danger:true })
        .then(function(ok){ if(ok){ anno.board.clear(); JT.toast('已清空圈画', 'fa-check'); } });
    }
  });
}

/* ---------- 进入讲题 ---------- */
function enter(data){
  state.data = data || { text:'', figure:null, title:'' };
  el.scenePrep.classList.add('hidden');
  el.scene.classList.remove('hidden');
  ensureBoard();

  /* 新题目：清空板书与页，保留笔色等偏好 */
  state.pages = [];
  state.idx = 0;
  board.setState({ els: [], stack: [[]], idx: 0 });
  addPage(true);
  lastTarget = 'main';
  if(window.JTBib && JTBib.closeAll) JTBib.closeAll();
  setAnnoMode(false);
  if(anno.board) anno.board.setState({ els: [], stack: [[]], idx: 0 });

  renderQuestion();
  setupFigure();
  restorePrefs();
  requestAnimationFrame(function(){
    board.resize();
    positionIndicator();
    syncToastShift();
  });
  if(state.data.figure && state.data.figure.dataUrl){
    setTimeout(function(){ JT.toast('本题有配图，点工具栏「配图」可放大看', 'fa-image'); }, 700);
  }
}

function renderQuestion(){
  var d = state.data || {};
  JT.question.render(el.qBody, d.text || '');
  el.qScroll.scrollTop = 0;
  var t = (d.title || '').trim();
  if(!t){
    var first = JT.question.plain(d.text, 22);
    t = first ? first : '题目';
  }
  el.qTitle.textContent = t;
  el.qTitle.title = t;
  syncAnnoSize();
}

function setupFigure(){
  var fig = state.data && state.data.figure;
  var btn = $('tool-fig');
  if(fig && fig.dataUrl){
    btn.disabled = false;
    btn.title = '打开配图白板';
    JTFig.setFigure(fig.dataUrl);
  } else {
    btn.disabled = true;
    btn.title = '本题没有配图';
    JTFig.close();
    JTFig.setFigure('');
  }
}

/* ---------- 页面 ---------- */
function freshPage(){ return { els: [], stack: [[]], idx: 0 }; }

function addPage(silent){
  if(!board) return;
  if(state.pages.length) state.pages[state.idx] = board.getState();
  var page = freshPage();
  if(!state.pages.length){
    state.pages.push(page);
    state.idx = 0;
  } else {
    state.pages.splice(state.idx + 1, 0, page);
    state.idx++;
  }
  board.setState(state.pages[state.idx]);
  paintPageInd();
  if(!silent) JT.toast('已加一页', 'fa-plus');
}

function goPage(next){
  if(next < 0 || next >= state.pages.length) return;
  state.pages[state.idx] = board.getState();
  state.idx = next;
  board.setState(state.pages[state.idx]);
  paintPageInd();
}

function paintPageInd(){
  var txt = $('page-ind-txt');
  if(txt) txt.textContent = (state.idx + 1) + ' / ' + Math.max(1, state.pages.length);
  var prev = $('btn-prev'), next = $('btn-next');
  if(prev) prev.disabled = state.idx <= 0;
  if(next) next.disabled = state.idx >= state.pages.length - 1;
}

/* ---------- 工具 ---------- */
/* 撤销跟着“最近动过的板”走：刚在题目上圈完，撤销就先撤圈画；
   回到主白板写一笔，撤销又回到板书。两块板各留各的历史，不会串。 */
function undoLast(){
  /* 正在题目上圈画时，撤销先作用于圈画；批注撤完了再回到板书 */
  if(anno.on && anno.board && anno.board.canUndo()){
    anno.board.undo();
    return true;
  }
  if(lastTarget === 'anno' && anno.board){
    if(anno.board.undo()) return true;
    JT.toast('题目圈画已撤完', 'fa-rotate-left');
    return false;
  }
  if(board && board.undo()) return true;
  JT.toast('没有可撤销的笔迹', 'fa-rotate-left');
  return false;
}

function setTool(t){
  if(!board) return;
  board.setTool(t);
  el.toolbar.querySelectorAll('.tool-btn[data-tool]').forEach(function(b){
    b.classList.toggle('active', b.dataset.tool === t);
  });
  /* 批注模式下工具跟着走：在题目上按橡皮也是擦，而不是又画一笔 */
  if(anno.board && anno.on) anno.board.setTool(t === 'pan' ? 'pen' : t);
  paintAnnoTools();
  positionIndicator();
}

/* 提示条默认在窗口正中；讲题时把提示条挪到书写区正中，
   否则会压住左侧题目（原版没有左栏，所以不存在这个问题）。 */
function syncToastShift(){
  var r = el.qPane.getBoundingClientRect();
  /* 竖屏（<640）是上下排布：题目占满整行，提示条该回正中间 */
  var stacked = r.width > (el.teach.clientWidth || window.innerWidth) * 0.8;
  var shift = stacked ? 0 : Math.round(r.width / 2 + 7);
  document.documentElement.style.setProperty('--toast-shift', shift + 'px');
}

function positionIndicator(){
  if(!el.indicator) return;
  var act = el.toolbar.querySelector('.tool-btn.active');
  if(!act || !act.offsetWidth){ el.indicator.style.opacity = '0'; return; }
  el.indicator.style.width = act.offsetWidth + 'px';
  el.indicator.style.transform = 'translateX(' + act.offsetLeft + 'px)';
  el.indicator.style.opacity = '1';
}

/* ---------- 气泡面板 ---------- */
function closePop(){
  if(state.pop){
    var p = state.pop;
    state.pop = null;
    p.classList.add('hide');
    setTimeout(function(){ p.remove(); }, 200);
  }
  if(state.popAnchor) state.popAnchor.classList.remove('open');
  state.popAnchor = null;
}

function openPop(anchor, html, opt){
  if(state.pop && state.popAnchor === anchor){ closePop(); return; }
  opt = opt || {};
  closePop();
  var pop = document.createElement('div');
  pop.className = 'gpop';
  pop.style.position = 'fixed';
  pop.style.zIndex = 7000;
  pop.innerHTML = html;
  el.gpop.appendChild(pop);
  var r = anchor.getBoundingClientRect();
  var w = pop.offsetWidth, h = pop.offsetHeight;
  var left = opt.below
    ? Math.max(10, Math.min(window.innerWidth - w - 10, r.right - w))
    : Math.max(10, Math.min(window.innerWidth - w - 10, r.left + r.width / 2 - w / 2));
  var top = opt.below ? r.bottom + 10 : r.top - h - 12;
  pop.style.left = left + 'px';
  pop.style.top = Math.max(10, Math.min(window.innerHeight - h - 10, top)) + 'px';
  state.pop = pop;
  state.popAnchor = anchor;
  anchor.classList.add('open');
  bindPop(pop);
}

function bindPop(pop){
  pop.addEventListener('pointerdown', function(e){ e.stopPropagation(); });
}

/* 点击空白关气泡 */
document.addEventListener('pointerdown', function(e){
  if(!state.pop) return;
  if(state.pop.contains(e.target)) return;
  if(state.popAnchor && state.popAnchor.contains(e.target)) return;
  closePop();
}, true);

/* ---------- 画笔面板 ---------- */
function penPop(anchor){
  var p = board.getPen();
  var html = '<div class="gpop-title">笔画颜色</div><div class="pen-colors">' +
    PEN_COLORS.map(function(c){
      return '<div class="swatch' + (c === p.color ? ' active' : '') + '" data-c="' + c + '" style="background:' + c + ';' +
        (c === '#ffffff' ? 'border:1px solid #999;' : '') + '"></div>';
    }).join('') + '</div>' +
    '<div class="pen-slider-wrap"><label>笔触粗细：' + p.width + 'px</label>' +
    '<input type="range" class="pen-slider" min="1" max="24" step="1" value="' + p.width + '"></div>';
  openPop(anchor, html);
  if(!state.pop) return;
  JT.sliderFill(state.pop.querySelector('.pen-slider'));
  state.pop.querySelectorAll('.swatch').forEach(function(s){
    s.onclick = function(){
      board.setPen({ color: s.dataset.c });
      state.pop.querySelectorAll('.swatch').forEach(function(x){ x.classList.remove('active'); });
      s.classList.add('active');
    };
  });
  var sl = state.pop.querySelector('.pen-slider');
  sl.oninput = function(){
    board.setPen({ width: +sl.value });
    sl.previousElementSibling.textContent = '笔触粗细：' + sl.value + 'px';
    JT.sliderFill(sl);
  };
}

/* ---------- 橡皮面板 ---------- */
function eraserPop(anchor){
  var html = '<div class="gpop-title">橡皮</div>' +
    '<div class="pen-slider-wrap"><label>橡皮大小：' + board.getEraser() + 'px</label>' +
    '<input type="range" class="pen-slider" min="16" max="160" step="2" value="' + board.getEraser() + '"></div>' +
    '<div class="gpop-sep"></div>' +
    '<label class="toggle"><input type="checkbox" id="pop-gesture"' + (board.getGestureEraser() ? ' checked' : '') + '>' +
    '<span class="toggle-track"><span class="toggle-thumb"></span></span><span>手势橡皮（笔模式下用手掌擦）</span></label>' +
    '<div class="pen-slider-wrap" style="margin-top:10px"><label>灵敏度：' + board.getGestureSens() + '</label>' +
    '<input type="range" class="pen-slider" min="0" max="100" step="5" value="' + board.getGestureSens() + '"></div>' +
    '<div class="gpop-sep"></div>' +
    '<button class="bib-mini danger" id="pop-clear" style="padding-left:0;color:#FF8B85"><i class="fas fa-trash"></i> 清空本页笔迹</button>';
  openPop(anchor, html);
  if(!state.pop) return;
  var ranges = state.pop.querySelectorAll('.pen-slider');
  for(var ri = 0; ri < ranges.length; ri++) JT.sliderFill(ranges[ri]);
  ranges[0].oninput = function(){
    board.setEraser(+ranges[0].value);
    ranges[0].previousElementSibling.textContent = '橡皮大小：' + ranges[0].value + 'px';
    JT.sliderFill(ranges[0]);
  };
  state.pop.querySelector('#pop-gesture').onchange = function(e){
    board.setGestureEraser(e.target.checked);
    JT.toast(e.target.checked ? '手势橡皮已开启' : '手势橡皮已关闭', 'fa-hand-paper');
  };
  ranges[1].oninput = function(){
    board.setGestureSens(+ranges[1].value);
    ranges[1].previousElementSibling.textContent = '灵敏度：' + ranges[1].value;
    JT.sliderFill(ranges[1]);
  };
  state.pop.querySelector('#pop-clear').onclick = function(){ closePop(); clearPage(); };
}

/* ---------- 页面预览（点右上角页码） ---------- */
function pagesPop(anchor){
  if(!board) return;
  if(state.pop && state.popAnchor === anchor){ closePop(); return; }
  state.pages[state.idx] = board.getState();   /* 先把当前页存进去，缩略图才是最新的 */
  var cells = '';
  for(var i = 0; i < state.pages.length; i++){
    var els = (state.pages[i] && state.pages[i].els) || [];
    var url = board.thumb(els, 300, 190, { bg:'#13291F' });
    cells += '<button class="pg-item' + (i === state.idx ? ' cur' : '') + '" data-i="' + i + '">' +
      '<img src="' + url + '" alt="" width="300" height="190">' +
      '<b>第 ' + (i + 1) + ' 页</b><em>' + els.length + ' 笔</em></button>';
  }
  cells += '<button class="pg-add" id="pg-add"><i class="fas fa-plus"></i><span>新建一页</span></button>';

  openPop(anchor, '<div class="pg-head"><b>页面预览</b><span>共 ' + state.pages.length + ' 页</span></div>' +
    '<div class="pg-grid">' + cells + '</div>', { below:true });
  if(!state.pop) return;
  state.pop.querySelectorAll('.pg-item').forEach(function(b){
    b.onclick = function(){
      var i = +b.dataset.i;
      closePop();
      if(i !== state.idx) goPage(i);
    };
  });
  var add = state.pop.querySelector('#pg-add');
  if(add) add.onclick = function(){ closePop(); addPage(false); };
}

/* ---------- 更多 ---------- */
function morePop(anchor){
  var html = '<div class="gpop-title">本页</div>' +
    '<button class="gpop-item" id="pop-export"><i class="fas fa-download"></i>导出当前页 PNG</button>' +
    '<button class="gpop-item" id="pop-clear2"><i class="fas fa-trash"></i>清空本页笔迹</button>' +
    '<div class="gpop-sep"></div>' +
    '<button class="gpop-item" id="pop-help"><i class="fas fa-circle-info"></i>操作提示</button>' +
    '<button class="gpop-item" id="pop-back"><i class="fas fa-arrow-left"></i>返回准备界面</button>';
  openPop(anchor, html);
  if(!state.pop) return;
  state.pop.querySelector('#pop-export').onclick = exportPNG;
  state.pop.querySelector('#pop-clear2').onclick = function(){ closePop(); clearPage(); };
  state.pop.querySelector('#pop-help').onclick = function(){ closePop(); help(); };
  state.pop.querySelector('#pop-back').onclick = function(){ closePop(); backToPrep(); };
}

function clearPage(){
  if(!board.elements().length){ JT.toast('本页还是空的', 'fa-info-circle'); return; }
  JT.confirm({ title:'清空本页？', text:'当前页的所有笔迹会被清除，其他页不受影响。', okLabel:'清空', danger:true })
    .then(function(ok){ if(ok){ board.clear(); JT.toast('已清空本页', 'fa-check'); } });
}

function exportPNG(){
  closePop();
  var url = board.snapshot();
  var a = document.createElement('a');
  var d = new Date();
  var pad = function(n){ return n < 10 ? '0' + n : n; };
  a.download = '讲题白板-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
    pad(d.getHours()) + pad(d.getMinutes()) + '.png';
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
  JT.toast('已导出当前页', 'fa-download');
}

function help(){
  JT.confirm({
    title:'怎么用',
    html:'<b>写</b>：直接在右侧书写，压感笔会有粗细变化。<br>' +
      '<b>擦</b>：切成橡皮，或用「手势橡皮」用手掌边缘擦。<br>' +
      '<b>圈题</b>：点左侧标题栏的批注按钮，可直接在题干上圈画；写完点「完成」。<br>' +
      '<b>草稿</b>：点「板中板」新建一块，可同时开多块；「抓手」能四处漫游。<br>' +
      '<b>配图</b>：点「配图」，双指缩放 / 滚轮缩放，标注会跟着图走，也能用橡皮擦。<br>' +
      '<b>撤销</b>：Ctrl+Z，或点工具栏的撤销（作用于最近落笔的那块板）。',
    okLabel:'知道了'
  });
}

/* ---------- 编辑题目 ---------- */
function editQuestion(){
  closePop();
  var ov = document.createElement('div');
  ov.className = 'gmodal-ov';
  ov.innerHTML =
    '<div class="gmodal" style="max-width:520px;text-align:left">' +
      '<h4>编辑题目</h4>' +
      '<p style="margin-bottom:10px">公式用 $...$ 包裹，改完点保存即时生效。</p>' +
      '<textarea class="g-field" id="edit-q" style="height:210px;line-height:1.7;resize:vertical"></textarea>' +
      '<div class="gm-actions">' +
        '<button class="gb-btn" data-x="cancel">取消</button>' +
        '<button class="gb-btn primary" data-x="ok">保存</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(ov);
  var ta = ov.querySelector('#edit-q');
  ta.value = (state.data && state.data.text) || '';
  requestAnimationFrame(function(){ ov.classList.add('open'); ta.focus(); });
  function onKey(e){
    if(!document.body.contains(ov)){ document.removeEventListener('keydown', onKey); return; }
    if(e.key === 'Escape'){ e.preventDefault(); done(false); }
    if((e.ctrlKey || e.metaKey) && e.key === 'Enter'){ e.preventDefault(); done(true); }
  }
  document.addEventListener('keydown', onKey);
  function done(ok){
    document.removeEventListener('keydown', onKey);
    ov.classList.remove('open');
    setTimeout(function(){ ov.remove(); }, 260);
    if(!ok) return;
    var v = ta.value.trim();
    if(!v){ JT.toast('题目不能为空', 'fa-exclamation-triangle'); return; }
    state.data.text = v;
    renderQuestion();
    JT.toast('题目已更新', 'fa-check');
  }
  ov.querySelector('[data-x="cancel"]').onclick = function(){ done(false); };
  ov.querySelector('[data-x="ok"]').onclick = function(){ done(true); };
  ov.addEventListener('click', function(e){ if(e.target === ov) done(false); });
}

/* ---------- 返回准备 ---------- */
function backToPrep(){
  var dirty = board && board.elements().length > 0;
  var go = function(){
    setAnnoMode(false);
    if(window.JTBib && JTBib.closeAll) JTBib.closeAll();
    el.scene.classList.add('hidden');
    el.scenePrep.classList.remove('hidden');
    document.documentElement.style.setProperty('--toast-shift', '0px');
    /* 回到准备界面时把题干同步回去，避免在讲题时改过文字、返回后看到旧版本 */
    if(JT.prep.resume) JT.prep.resume(state.data && state.data.text);
  };
  if(!dirty){ go(); return; }
  JT.confirm({ title:'返回准备界面？', text:'当前的板书不会保留，重新进入讲题会从空白页开始。', okLabel:'返回', danger:true })
    .then(function(ok){ if(ok) go(); });
}

/* ---------- 分隔条 ----------
   和浮窗拖动同一套写法：move/up 挂 window，不依赖指针捕获。 */
function bindSplitter(){
  var drag = null;

  function move(e){
    if(!drag) return;
    if(e.pointerId !== drag.id) return;
    var w = Math.max(280, Math.min(drag.total * 0.64, drag.w + (e.clientX - drag.x)));
    el.qPane.style.width = w + 'px';
    if(!drag.raf){
      drag.raf = requestAnimationFrame(function(){
        if(!drag) return;
        drag.raf = 0;
        board.resize();
        syncAnnoSize();
      });
    }
  }

  function end(e){
    if(!drag) return;
    if(e && e.pointerId !== undefined && e.pointerId !== drag.id) return;
    try{ el.splitter.releasePointerCapture(e && e.pointerId); }catch(err){}
    el.splitter.classList.remove('dragging');
    syncToastShift();
    var pct = el.qPane.getBoundingClientRect().width / el.teach.getBoundingClientRect().width * 100;
    try{ localStorage.setItem(LS.split, pct.toFixed(2)); }catch(err){}
    drag = null;
    board.resize();
    syncAnnoSize();
    positionIndicator();
  }

  el.splitter.addEventListener('pointerdown', function(e){
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try{ el.splitter.setPointerCapture(e.pointerId); }catch(err){}
    el.splitter.classList.add('dragging');
    var r = el.teach.getBoundingClientRect();
    drag = { id:e.pointerId, x:e.clientX, w:el.qPane.getBoundingClientRect().width, total:r.width, raf:0 };
  });

  window.addEventListener('pointermove', move, { passive:false });
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('blur', function(){ if(drag) end(null); });

  el.splitter.addEventListener('dblclick', function(){
    el.qPane.style.width = '38%';
    try{ localStorage.removeItem(LS.split); }catch(err){}
    board.resize();
    syncAnnoSize();
    syncToastShift();
  });
}

/* ---------- 底栏自适应 ----------
   返回键、工具栏、页码键固定在底部同一条线上，靠 --tb-s 整体等比收放：
   书写区宽就 100%，窄就一路缩到 64%，字号跟着缩，标签在 72% 以下让位给图标。
   关键是：页码键永远在右下角，不会被挪到上面去（那会让人以为是渲染错位）。 */
var TB_STEPS = [1, .94, .88, .82, .76, .70, .64, .58];
var tbFit = 0;      /* 上一次选中的档位，避免重复写样式 */

function layoutBottom(){
  var pane = el.boardPane, bar = el.toolbar, nav = el.pageNav, back = el.back;
  if(!pane || !bar || !nav || !back) return;
  var P = pane.clientWidth;
  if(!P) return;

  function measure(hideNav){
    for(var i = 0; i < TB_STEPS.length; i++){
      var s = TB_STEPS[i];
      pane.style.setProperty('--tb-s', String(s));
      pane.classList.toggle('tb-nolabel', s <= .72);
      var T = bar.offsetWidth, B = back.offsetWidth;
      var N = hideNav ? 0 : nav.offsetWidth;
      var left = 20 + B + 12, right = P - 20 - N - 12;
      if(T <= right - left) return { T:T, left:left, right:right };
    }
    return null;
  }

  /* 先试着带上页码键；实在挤不下（书写区被拖得极窄）就把页码键收起来，
     翻页仍可从右上角页码气泡和 PageUp/PageDown 完成，绝不叠着放 */
  pane.classList.remove('tb-nonav');
  var fit = measure(false);
  if(!fit){
    pane.classList.add('tb-nonav');
    fit = measure(true) || { T:bar.offsetWidth, left:20 + back.offsetWidth + 12,
                             right:P - 20 - (nav.offsetWidth || 0) - 12 };
  }

  /* 宽屏时正好居中；窄屏时在“返回键右边 / 页码键左边”这段空当里居中 */
  var center = P / 2;
  var lo = fit.left + fit.T / 2, hi = fit.right - fit.T / 2;
  if(hi < lo) center = (lo + hi) / 2; else center = Math.min(Math.max(center, lo), hi);
  /* center 是“中心”，元素定位用的是左边缘 */
  bar.style.left = Math.round(center - fit.T / 2) + 'px';
  positionIndicator();
}

function watchBoardWidth(){
  var pane = el.boardPane;
  if(!pane) return;
  var raf = 0;
  var apply = function(){
    if(raf) return;
    raf = requestAnimationFrame(function(){ raf = 0; layoutBottom(); });
  };
  layoutBottom();
  if(window.ResizeObserver){
    new ResizeObserver(apply).observe(pane);
  } else {
    window.addEventListener('resize', apply);
  }
}

/* ---------- 时钟 ---------- */
function tick(){
  var d = new Date();
  var p = function(n){ return n < 10 ? '0' + n : n; };
  if(el.clock) el.clock.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/* ---------- 初始化 ---------- */
function init(){
  cacheDom();
  restorePrefs();

  $('tool-pen').onclick = function(){
    if(board.getTool() === 'pen'){ penPop(this); return; }
    closePop();
    setTool('pen');
  };
  $('tool-eraser').onclick = function(){
    if(board.getTool() === 'eraser'){ eraserPop(this); return; }
    closePop();
    setTool('eraser');
  };
  $('tool-undo').onclick = function(){ undoLast(); };
  $('tool-clear').onclick = clearPage;
  $('tool-bib').onclick = function(){ closePop(); JTBib.create(); };
  $('tool-fig').onclick = function(){
    if(this.disabled) return;
    closePop();
    JTFig.toggle();
  };
  $('tool-more').onclick = function(){ morePop(this); };

  $('page-ind').onclick = function(){ pagesPop(this); };
  $('btn-add').onclick = function(){ addPage(false); };
  $('btn-prev').onclick = function(){ goPage(state.idx - 1); };
  $('btn-next').onclick = function(){ goPage(state.idx + 1); };
  $('btn-prep').onclick = backToPrep;
  $('q-edit').onclick = editQuestion;

  el.qSize.oninput = function(){
    state.qSize = +this.value;
    el.qPane.style.setProperty('--q-size', state.qSize + 'px');
    el.qSizeVal.textContent = state.qSize;
    JT.sliderFill(this);
    syncAnnoSize();
    try{ localStorage.setItem(LS.size, String(state.qSize)); }catch(e){}
  };
  JT.sliderFill(el.qSize);

  bindAnno();
  bindSplitter();
  watchBoardWidth();
  tick();
  setInterval(tick, 1000);

  document.addEventListener('keydown', function(e){
    if(el.scene.classList.contains('hidden')) return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if(/INPUT|TEXTAREA/.test(tag)) return;
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'){ e.preventDefault(); undoLast(); return; }
    if(e.key === 'Escape'){
      if(anno.on){ setAnnoMode(false); return; }
      closePop();
      return;
    }
    if(e.key === 'PageDown'){ e.preventDefault(); goPage(state.idx + 1); }
    if(e.key === 'PageUp'){ e.preventDefault(); goPage(state.idx - 1); }
  });

  /* 工具栏布局稳定后再定位一次指示器 */
  window.addEventListener('resize', function(){ positionIndicator(); syncToastShift(); });
  if(document.fonts && document.fonts.ready){
    document.fonts.ready.then(function(){ setTimeout(positionIndicator, 60); });
  }
}

JT.teach = {
  init: init,
  enter: enter,
  board: null,
  state: function(){ return state; }
};

})();
