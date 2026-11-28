/* ============================================================
   准备界面
   1) 三件套：Base URL / API Key / Model（localStorage，绝不上传）
   2) 上传题目图：点击 / 拖入 / Ctrl+V
   3) 识别 → 确认页（改文字、重画配图框）→ 进入讲题
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};
var $ = function(id){ return document.getElementById(id); };

var state = {
  dataUrl: '',
  img: null,
  result: null,
  busy: false,
  aborter: null,
  cropDrag: null
};

var el = {};

function cacheDom(){
  el.setup = $('step-setup');
  el.review = $('step-review');
  el.base = $('ai-base');
  el.model = $('ai-model');
  el.key = $('ai-key');
  el.presetRow = $('preset-row');
  el.test = $('btn-test');
  el.testState = $('test-state');
  el.drop = $('drop');
  el.file = $('file-img');
  el.preview = $('drop-preview');
  el.dropEmpty = $('drop-empty');
  el.dropX = $('drop-x');
  el.recognize = $('btn-recognize');
  el.manual = $('btn-manual');
  el.hint = $('setup-hint');
  el.busy = $('prep-busy');
  el.busyTitle = $('busy-title');
  el.busySub = $('busy-sub');
  el.busyCancel = $('busy-cancel');
  el.revText = $('rev-text');
  el.revRender = $('rev-render');
  el.revCount = $('rev-count');
  el.cropBox = $('crop-box');
  el.cropImg = $('crop-img');
  el.cropRect = $('crop-rect');
  el.nofig = $('rev-nofig');
  el.figResult = $('fig-result');
  el.figImg = $('fig-img');
  el.figSize = $('fig-size');
  el.revBack = $('rev-back');
  el.revRe = $('rev-re');
  el.revGo = $('rev-go');
  el.revTip = document.querySelector('.rev-tip');
}

/* ---------- 三件套 ---------- */
function fillCfg(){
  var c = JT.ai.cfg();
  el.base.value = c.base || '';
  el.model.value = c.model || '';
  el.key.value = c.key || '';
  markPreset();
}
function readCfg(){
  return { base: el.base.value.trim(), key: el.key.value.trim(), model: el.model.value.trim() };
}
function persistCfg(){
  JT.ai.save(readCfg());
}
function markPreset(){
  var c = readCfg();
  el.presetRow.querySelectorAll('.chip').forEach(function(b){
    var p = JT.ai.presets.filter(function(x){ return x.id === b.dataset.p; })[0];
    b.classList.toggle('on', !!p && p.base && p.base === c.base.replace(/\/+$/, '') && p.model === c.model);
  });
}
function buildPresets(){
  el.presetRow.innerHTML = JT.ai.presets.map(function(p){
    return '<button type="button" class="chip" data-p="' + p.id + '">' + JT.escape(p.name) + '</button>';
  }).join('');
  el.presetRow.querySelectorAll('.chip').forEach(function(b){
    b.onclick = function(){
      var p = JT.ai.presets.filter(function(x){ return x.id === b.dataset.p; })[0];
      if(!p) return;
      if(p.id === 'custom'){
        el.base.value = '';
        el.model.value = '';
        el.base.focus();
      } else {
        el.base.value = p.base;
        el.model.value = p.model;
        if(!el.key.value) el.key.focus();
      }
      markPreset();
      el.testState.textContent = '';
      el.testState.className = 'test-state';
    };
  });
}

function setTestState(text, kind){
  el.testState.textContent = text;
  el.testState.className = 'test-state' + (kind ? ' ' + kind : '');
}

function bindCfg(){
  [el.base, el.model, el.key].forEach(function(inp){
    inp.addEventListener('change', function(){ persistCfg(); markPreset(); });
  });
  $('key-eye').onclick = function(){
    var show = el.key.type === 'password';
    el.key.type = show ? 'text' : 'password';
    this.innerHTML = '<i class="fas fa-eye' + (show ? '-slash' : '') + '"></i>';
    this.title = show ? '隐藏密钥' : '显示密钥';
  };
  el.test.onclick = function(){
    var c = readCfg();
    if(!c.base || !c.key || !c.model){
      setTestState('三件套要填齐才能测试', 'bad');
      return;
    }
    if(!/^https?:\/\//i.test(c.base)){
      setTestState('Base URL 要以 http(s):// 开头', 'bad');
      return;
    }
    persistCfg();
    setTestState('正在连接…');
    el.test.disabled = true;
    JT.ai.test(c).then(function(r){
      setTestState(r.msg, r.ok ? 'ok' : 'bad');
    }).then(function(){ el.test.disabled = false; });
  };
}

/* ---------- 上传 ---------- */
function setImage(file){
  if(!file) return;
  if(!/^image\//.test(file.type)){
    JT.toast('请选择图片文件', 'fa-exclamation-triangle');
    return;
  }
  if(file.size > 12 * 1024 * 1024){
    JT.toast('图片超过 12MB，请压缩后再试', 'fa-exclamation-triangle');
    return;
  }
  var reader = new FileReader();
  reader.onload = function(){
    var url = reader.result;
    var img = new Image();
    img.onload = function(){
      state.dataUrl = url;
      state.img = img;
      el.preview.src = url;
      el.preview.classList.remove('hidden');
      el.dropEmpty.classList.add('hidden');
      el.dropX.classList.remove('hidden');
      el.drop.classList.add('has-img');
      el.recognize.disabled = false;
      setHint('图片已就绪。点「识别题目」开始，或者自己输入题干。', '');
    };
    img.onerror = function(){ JT.toast('这张图片读不出来，换一张试试', 'fa-exclamation-triangle'); };
    img.src = url;
  };
  reader.readAsDataURL(file);
}

function clearImage(e){
  if(e) e.stopPropagation();
  state.dataUrl = '';
  state.img = null;
  el.preview.src = '';
  el.preview.classList.add('hidden');
  el.dropEmpty.classList.remove('hidden');
  el.dropX.classList.add('hidden');
  el.drop.classList.remove('has-img');
  el.file.value = '';
  el.recognize.disabled = true;
}

function bindUpload(){
  el.drop.addEventListener('click', function(e){
    if(e.target === el.dropX || el.dropX.contains(e.target)) return;
    el.file.click();
  });
  el.drop.addEventListener('keydown', function(e){
    if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); el.file.click(); }
  });
  el.file.addEventListener('change', function(){ setImage(this.files && this.files[0]); });
  el.dropX.addEventListener('click', clearImage);

  ['dragenter', 'dragover'].forEach(function(ev){
    el.drop.addEventListener(ev, function(e){
      e.preventDefault(); e.stopPropagation();
      el.drop.classList.add('over');
    });
  });
  ['dragleave', 'drop'].forEach(function(ev){
    el.drop.addEventListener(ev, function(e){
      e.preventDefault(); e.stopPropagation();
      el.drop.classList.remove('over');
    });
  });
  el.drop.addEventListener('drop', function(e){
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if(f) setImage(f);
  });
  /* 粘贴：整页监听，老师截图后直接 Ctrl+V */
  document.addEventListener('paste', function(e){
    if($('scene-prep').classList.contains('hidden')) return;
    var items = (e.clipboardData && e.clipboardData.items) || [];
    for(var i = 0; i < items.length; i++){
      if(items[i].type && /^image\//.test(items[i].type)){
        var f = items[i].getAsFile();
        if(f){ setImage(f); e.preventDefault(); }
        return;
      }
    }
  });
}

function setHint(text, kind){
  el.hint.textContent = text;
  el.hint.style.color = kind === 'bad' ? '#FF9A93' : '';
}

/* ---------- 识别 ---------- */
function startRecognize(){
  var c = readCfg();
  if(!c.base || !c.key || !c.model){
    setHint('先把 Base URL、API Key、Model Name 填齐。', 'bad');
    el.base.focus();
    return;
  }
  if(!state.dataUrl){
    setHint('先上传一张题目图片。', 'bad');
    return;
  }
  persistCfg();
  showBusy(true, '正在识别题目…', '图片已发给模型，通常需要 5–20 秒');
  state.cancelled = false;
  state.aborter = new AbortController();
  JT.ai.recognize(state.dataUrl, { signal: state.aborter.signal })
    .then(function(r){
      showBusy(false);
      state.result = r;
      enterReview(r);
    })
    .catch(function(err){
      showBusy(false);
      if(state.cancelled){ setHint('已取消识别，图片还在，随时可以重试。', ''); return; }
      var msg = (err && err.message) || '识别失败';
      setHint(msg + ' 也可以点「手动输入题目」直接上课。', 'bad');
      JT.toast(msg, 'fa-exclamation-triangle', 'error');
    });
}

function showBusy(on, title, sub){
  state.busy = !!on;
  el.busy.classList.toggle('hidden', !on);
  if(title) el.busyTitle.textContent = title;
  if(sub) el.busySub.textContent = sub;
  if(!on && state.aborter){ state.aborter = null; }
}

/* ---------- 确认页 ---------- */
function enterReview(r){
  el.setup.classList.add('hidden');
  el.review.classList.remove('hidden');
  el.review.style.animation = 'none';
  void el.review.offsetWidth;
  el.review.style.animation = '';

  var text = JT.question.norm((r && r.text) || '');
  el.revText.value = text;
  renderPreview();

  if(state.dataUrl){
    el.cropImg.src = state.dataUrl;
    el.cropBox.classList.remove('hidden');
    el.revTip.classList.remove('hidden');
    var box = r && r.figure && r.figure.present ? r.figure.box : null;
    if(box){ drawCropRect(box); scheduleCropSync(); } else el.cropRect.classList.add('hidden');
  } else {
    el.cropBox.classList.add('hidden');
    el.revTip.classList.add('hidden');
    el.cropRect.classList.add('hidden');
  }

  var fig = r && r.figure;
  var has = !!(fig && fig.present && fig.dataUrl);
  el.nofig.checked = !has && !!state.dataUrl;
  paintFigure(has ? fig : null);
  updateCount();
}

function paintFigure(fig){
  if(fig && fig.dataUrl){
    el.figImg.src = fig.dataUrl;
    el.figImg.classList.remove('hidden');
    el.figSize.textContent = fig.w && fig.h ? (fig.w + ' × ' + fig.h) : '';
    el.figResult.classList.remove('empty');
    el.figResult.querySelector('b').textContent = '配图已截取';
    if(state.result) { state.result.figure = { present:true, box:state.result.figure.box, dataUrl:fig.dataUrl, w:fig.w, h:fig.h }; }
    el.cropRect.classList.remove('hidden');
  } else {
    el.figImg.removeAttribute('src');
    el.figImg.classList.add('hidden');
    el.figSize.textContent = '';
    el.figResult.classList.add('empty');
    el.figResult.querySelector('b').textContent = '不使用配图';
    el.cropRect.classList.add('hidden');
    if(state.result && state.result.figure){ state.result.figure.present = false; state.result.figure.dataUrl = ''; }
  }
}

function renderPreview(){
  JT.question.render(el.revRender, el.revText.value);
  updateCount();
}
function updateCount(){
  el.revCount.textContent = (el.revText.value || '').length + ' 字';
}

var renderTimer = null;
function schedulePreview(){
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderPreview, 220);
}

/* 在原图上重画框：按下拖拽即是新框 */
function bindCrop(){
  el.cropImg.addEventListener('load', function(){
    if(el.cropRect.classList.contains('hidden')) return;
  });

  el.cropBox.addEventListener('pointerdown', function(e){
    if(!state.img) return;
    if(e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    el.cropBox.setPointerCapture(e.pointerId);
    var r = el.cropBox.getBoundingClientRect();
    state.cropDrag = {
      x0: e.clientX - r.left, y0: e.clientY - r.top, r: r,
      rect: { left:0, top:0, w:0, h:0 }
    };
    el.cropRect.classList.remove('hidden');
    setRect(0, 0, 0, 0);
  });

  el.cropBox.addEventListener('pointermove', function(e){
    var d = state.cropDrag;
    if(!d) return;
    var x = Math.max(0, Math.min(d.r.width, e.clientX - d.r.left));
    var y = Math.max(0, Math.min(d.r.height, e.clientY - d.r.top));
    var left = Math.min(x, d.x0), top = Math.min(y, d.y0);
    var w = Math.abs(x - d.x0), h = Math.abs(y - d.y0);
    d.rect = { left:left, top:top, w:w, h:h };
    setRect(left, top, w, h);
  });

  function endCrop(e){
    var d = state.cropDrag;
    if(!d) return;
    state.cropDrag = null;
    try{ el.cropBox.releasePointerCapture(e.pointerId); }catch(err){}
    if(d.rect.w < 12 || d.rect.h < 12){
      if(state.result && state.result.figure && state.result.figure.box) drawCropRect(state.result.figure.box);
      else el.cropRect.classList.add('hidden');
      return;
    }
    var box = {
      x: d.rect.left / d.r.width,
      y: d.rect.top / d.r.height,
      w: d.rect.w / d.r.width,
      h: d.rect.h / d.r.height
    };
    applyCrop(box);
  }
  el.cropBox.addEventListener('pointerup', endCrop);
  el.cropBox.addEventListener('pointercancel', endCrop);
}

function setRect(left, top, w, h){
  el.cropRect.style.left = left + 'px';
  el.cropRect.style.top = top + 'px';
  el.cropRect.style.width = w + 'px';
  el.cropRect.style.height = h + 'px';
}

/* 入场动画期间元素被 scale(.96)，此时量出来的尺寸偏小，
   等动画结束再按真实尺寸重画一次，框才不会比实际图小一圈。 */
var cropSyncTimer = null;
function scheduleCropSync(){
  clearTimeout(cropSyncTimer);
  cropSyncTimer = setTimeout(function(){
    var b = state.result && state.result.figure && state.result.figure.box;
    if(b) drawCropRect(b);
  }, 320);
}

function drawCropRect(box){
  if(!box) return;
  var r = el.cropBox.getBoundingClientRect();
  if(!r.width) return;
  el.cropRect.classList.remove('hidden');
  setRect(box.x * r.width, box.y * r.height, box.w * r.width, box.h * r.height);
}

function applyCrop(box){
  try{
    var cut = JT.ai.crop(state.img, box);
    if(state.result){
      state.result.figure = { present:true, box:cut.box, dataUrl:cut.dataUrl, w:cut.w, h:cut.h };
    }
    el.nofig.checked = false;
    paintFigure({ dataUrl:cut.dataUrl, w:cut.w, h:cut.h });
    drawCropRect(cut.box);
    JT.toast('配图已更新', 'fa-crop-simple');
  }catch(e){
    JT.toast('截取失败，换一个框试试', 'fa-exclamation-triangle');
  }
}

/* ---------- 手动输入 ---------- */
function startManual(){
  state.result = { title:'', text:'', figure:{ present:false } };
  enterReview(null);
  el.revText.focus();
  JT.toast('手动模式：直接输入题干即可', 'fa-pen-to-square');
}

/* ---------- 进入讲题 ---------- */
function goTeach(){
  var text = el.revText.value.trim();
  if(!text){
    JT.toast('题目还是空的，写点内容再开始', 'fa-exclamation-triangle');
    el.revText.focus();
    return;
  }
  var fig = state.result && state.result.figure;
  var nofig = el.nofig.checked;
  var data = {
    title: (state.result && state.result.title) || '',
    text: text,
    figure: (!nofig && fig && fig.present && fig.dataUrl) ? { dataUrl:fig.dataUrl, w:fig.w, h:fig.h } : null
  };
  JT.teach.enter(data);
}

function backToSetup(){
  el.review.classList.add('hidden');
  el.setup.classList.remove('hidden');
}

/* 从讲题界面返回时调用：保留识别结果，只把题干同步成最新 */
function resume(text){
  if(text != null && el.revText){
    el.revText.value = text;
    renderPreview();
  }
  el.setup.classList.add('hidden');
  el.review.classList.remove('hidden');
  scheduleCropSync();
}

/* ---------- 初始化 ---------- */
function init(){
  cacheDom();
  fillCfg();
  buildPresets();
  markPreset();
  bindCfg();
  bindUpload();
  bindCrop();

  el.recognize.onclick = startRecognize;
  el.manual.onclick = startManual;
  el.busyCancel.onclick = function(){
    state.cancelled = true;
    if(state.aborter){ state.aborter.abort(); }
    showBusy(false);
  };
  el.revText.addEventListener('input', schedulePreview);
  el.revBack.onclick = backToSetup;
  el.revRe.onclick = function(){
    if(!state.dataUrl){
      JT.toast('没有图片可以重新识别', 'fa-image');
      return;
    }
    backToSetup();
    setTimeout(startRecognize, 120);
  };
  el.revGo.onclick = goTeach;
  el.nofig.onchange = function(){
    if(el.nofig.checked){
      el.cropRect.classList.add('hidden');
      if(state.result) state.result.figure = { present:false };
      paintFigure(null);
    } else {
      if(state.result && state.result.figure && state.result.figure.dataUrl){
        paintFigure(state.result.figure);
        drawCropRect(state.result.figure.box);
      } else if(state.img){
        var r = el.cropBox.getBoundingClientRect();
        el.cropRect.classList.remove('hidden');
        setRect(r.width * .2, r.height * .3, r.width * .4, r.height * .3);
      }
    }
  };

  /* 双击画框：直接最大化到图片范围（快速“整图当配图”） */
  el.cropBox.addEventListener('dblclick', function(){
    if(!state.img) return;
    applyCrop({ x:0, y:0, w:1, h:1 });
  });

  window.addEventListener('resize', function(){
    if(el.review.classList.contains('hidden')) return;
    var b = state.result && state.result.figure && state.result.figure.box;
    if(b) drawCropRect(b);
  });

  if(location.protocol === 'file:'){
    setHint('当前用 file:// 直接打开：识别请求可能被浏览器跨域策略拦截（书写不受影响）。' +
      '如需稳定识别，用 python -m http.server 起个本地服务，或部署到 https。', '');
  }
  updateCount();
}

JT.prep = {
  init: init,
  resume: resume,
  setImage: setImage
};

})();
