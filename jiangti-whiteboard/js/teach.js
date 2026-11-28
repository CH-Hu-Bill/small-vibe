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

var el = {};

function cacheDom(){
  el.scenePrep = $('scene-prep');
  el.scene = $('scene-teach');
  el.teach = $('teach');
  el.qPane = $('q-pane');
  el.qBody = $('q-body');
  el.qTitle = $('q-title');
  el.qScroll = $('q-scroll');
  el.qSize = $('q-size');
  el.qSizeVal = $('q-size-val');
  el.splitter = $('splitter');
  el.host = $('board-host');
  el.toolbar = $('teach-toolbar');
  el.indicator = $('tool-indicator');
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
    onCommit: function(){}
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
  if(window.JTBib) JTBib.close();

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
  if(el.pageInd) el.pageInd.textContent = (state.idx + 1) + ' / ' + Math.max(1, state.pages.length);
  var prev = $('btn-prev'), next = $('btn-next');
  if(prev) prev.disabled = state.idx <= 0;
  if(next) next.disabled = state.idx >= state.pages.length - 1;
}

/* ---------- 工具 ---------- */
function setTool(t){
  if(!board) return;
  board.setTool(t);
  el.toolbar.querySelectorAll('.tool-btn[data-tool]').forEach(function(b){
    b.classList.toggle('active', b.dataset.tool === t);
  });
  positionIndicator();
}

/* 提示条默认在窗口正中；讲题时把提示条挪到书写区正中，
   否则会压住左侧题目（原版没有左栏，所以不存在这个问题）。 */
function syncToastShift(){
  var q = el.qPane.getBoundingClientRect().width || 0;
  var shift = Math.round(q / 2 + 7);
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

function openPop(anchor, html){
  if(state.pop && state.popAnchor === anchor){ closePop(); return; }
  closePop();
  var pop = document.createElement('div');
  pop.className = 'gpop';
  pop.style.position = 'fixed';
  pop.style.zIndex = 7000;
  pop.innerHTML = html;
  el.gpop.appendChild(pop);
  var r = anchor.getBoundingClientRect();
  var w = pop.offsetWidth;
  var left = Math.max(10, Math.min(window.innerWidth - w - 10, r.left + r.width / 2 - w / 2));
  pop.style.left = left + 'px';
  pop.style.top = Math.max(10, r.top - pop.offsetHeight - 12) + 'px';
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
  ranges[0].oninput = function(){
    board.setEraser(+ranges[0].value);
    ranges[0].previousElementSibling.textContent = '橡皮大小：' + ranges[0].value + 'px';
  };
  state.pop.querySelector('#pop-gesture').onchange = function(e){
    board.setGestureEraser(e.target.checked);
    JT.toast(e.target.checked ? '手势橡皮已开启' : '手势橡皮已关闭', 'fa-hand-paper');
  };
  ranges[1].oninput = function(){
    board.setGestureSens(+ranges[1].value);
    ranges[1].previousElementSibling.textContent = '灵敏度：' + ranges[1].value;
  };
  state.pop.querySelector('#pop-clear').onclick = function(){ closePop(); clearPage(); };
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
      '<b>草稿</b>：点「板中板」，收起后是悬浮胶囊，点它继续写。<br>' +
      '<b>配图</b>：点「配图」，双指缩放 / 滚轮缩放，标注会跟着图走。<br>' +
      '<b>撤销</b>：Ctrl+Z，或点工具栏的撤销。',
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

/* ---------- 分隔条 ---------- */
function bindSplitter(){
  var drag = null;
  el.splitter.addEventListener('pointerdown', function(e){
    if(e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    el.splitter.setPointerCapture(e.pointerId);
    el.splitter.classList.add('dragging');
    var r = el.teach.getBoundingClientRect();
    drag = { x:e.clientX, w:el.qPane.getBoundingClientRect().width, total:r.width, raf:0 };
  });
  el.splitter.addEventListener('pointermove', function(e){
    if(!drag) return;
    var w = Math.max(280, Math.min(drag.total * 0.64, drag.w + (e.clientX - drag.x)));
    el.qPane.style.width = w + 'px';
    if(!drag.raf){
      drag.raf = requestAnimationFrame(function(){
        if(!drag) return;
        drag.raf = 0;
        board.resize();
      });
    }
  });
  function end(e){
    if(!drag) return;
    try{ el.splitter.releasePointerCapture(e.pointerId); }catch(err){}
    el.splitter.classList.remove('dragging');
    syncToastShift();
    var pct = el.qPane.getBoundingClientRect().width / el.teach.getBoundingClientRect().width * 100;
    try{ localStorage.setItem(LS.split, pct.toFixed(2)); }catch(err){}
    drag = null;
    board.resize();
    positionIndicator();
  }
  el.splitter.addEventListener('pointerup', end);
  el.splitter.addEventListener('pointercancel', end);
  el.splitter.addEventListener('dblclick', function(){
    el.qPane.style.width = '38%';
    try{ localStorage.removeItem(LS.split); }catch(err){}
    board.resize();
    syncToastShift();
  });
}

/* ---------- 书写区变窄时收缩控件 ----------
   分栏拖宽后书写区可能只剩 400 多像素，430px 的工具栏会压住右下角页码键。
   这里把「窄」的判定放在书写区自己身上（而不是窗口宽度），
   窄了就图标化工具栏，并把页码键挪到右上角时钟下面。 */
function watchBoardWidth(){
  var pane = document.getElementById('board-pane');
  if(!pane) return;
  var apply = function(){
    var w = pane.getBoundingClientRect().width;
    /* compact：页码键上移、按钮收窄；tiny：文字标签让位给图标；
       nano：连返回键都放不下，入口收进「更多」 */
    pane.classList.toggle('compact', w < 720);
    pane.classList.toggle('tiny', w < 520);
    pane.classList.toggle('nano', w < 400);
    positionIndicator();
  };
  apply();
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
  $('tool-undo').onclick = function(){
    if(!board.undo()) JT.toast('没有可撤销的笔迹', 'fa-rotate-left');
  };
  $('tool-clear').onclick = clearPage;
  $('tool-bib').onclick = function(){ closePop(); JTBib.toggle(); };
  $('tool-fig').onclick = function(){
    if(this.disabled) return;
    closePop();
    JTFig.toggle();
  };
  $('tool-more').onclick = function(){ morePop(this); };

  $('btn-add').onclick = function(){ addPage(false); };
  $('btn-prev').onclick = function(){ goPage(state.idx - 1); };
  $('btn-next').onclick = function(){ goPage(state.idx + 1); };
  $('btn-prep').onclick = backToPrep;
  $('q-edit').onclick = editQuestion;

  el.qSize.oninput = function(){
    state.qSize = +this.value;
    el.qPane.style.setProperty('--q-size', state.qSize + 'px');
    el.qSizeVal.textContent = state.qSize;
    try{ localStorage.setItem(LS.size, String(state.qSize)); }catch(e){}
  };

  bindSplitter();
  watchBoardWidth();
  tick();
  setInterval(tick, 1000);

  document.addEventListener('keydown', function(e){
    if(el.scene.classList.contains('hidden')) return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if(/INPUT|TEXTAREA/.test(tag)) return;
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'){ e.preventDefault(); board.undo(); return; }
    if(e.key === 'Escape'){ closePop(); return; }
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
