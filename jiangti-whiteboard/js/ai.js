/* ============================================================
   AI 客户端：OpenAI 兼容三件套（Base URL / API Key / Model）
   · 只走 /chat/completions，支持 vision（image_url + base64）
   · Key 只写本机 localStorage，不发往任何第三方
   · 识题时给原图叠加 10% 网格刻度，显著提升 bbox 定位精度
   ============================================================ */
(function(){
'use strict';

var JT = window.JT = window.JT || {};
var K = { base:'jt_ai_base', key:'jt_ai_key', model:'jt_ai_model' };

/* 预设只填「地址 + 模型名」，Key 永远由用户自己填。
   全部为支持图片输入的模型；文本模型（如 deepseek-chat）不能识题。 */
var PRESETS = [
  { id:'qwen',      name:'通义千问 VL', base:'https://dashscope.aliyuncs.com/compatible-mode/v1', model:'qwen-vl-max' },
  { id:'zhipu',     name:'智谱 GLM-4V', base:'https://open.bigmodel.cn/api/paas/v4', model:'glm-4v-flash' },
  { id:'silicon',   name:'硅基流动',    base:'https://api.siliconflow.cn/v1', model:'Qwen/Qwen2.5-VL-72B-Instruct' },
  { id:'openai',    name:'OpenAI',      base:'https://api.openai.com/v1', model:'gpt-4o-mini' },
  { id:'moonshot',  name:'Moonshot',    base:'https://api.moonshot.cn/v1', model:'moonshot-v1-8k-vision-preview' },
  { id:'custom',    name:'自定义',      base:'', model:'' }
];

function cfg(){
  var base = '', key = '', model = '';
  try{
    base = localStorage.getItem(K.base) || '';
    key = localStorage.getItem(K.key) || '';
    model = localStorage.getItem(K.model) || '';
  }catch(e){}
  return { base:base, key:key, model:model };
}
function save(c){
  try{
    localStorage.setItem(K.base, (c.base || '').trim().replace(/\/+$/, ''));
    localStorage.setItem(K.key, (c.key || '').trim());
    localStorage.setItem(K.model, (c.model || '').trim());
  }catch(e){}
}
function endpoint(base){
  var b = String(base || '').trim().replace(/\/+$/, '');
  if(!b) return '';
  if(/\/chat\/completions$/i.test(b)) return b;
  if(/\/v\d+[a-z]*$/i.test(b)) return b + '/chat/completions';
  return b + '/v1/chat/completions';
}

/* ---------- 错误翻译：把 HTTP/网络错误说成人话 ---------- */
function describe(err, status, body){
  if(err && err.name === 'AbortError') return '请求超时或已取消。';
  if(err && /Failed to fetch|NetworkError|Load failed/i.test(err.message || '')){
    if(location.protocol === 'file:'){
      return '浏览器拦截了 file:// 页面发出的跨域请求。请用本地服务器（python -m http.server）或部署到 https 后再试；书写功能不受影响。';
    }
    return '网络请求失败：接口地址可能写错，或该服务不允许浏览器直接调用（CORS）。';
  }
  if(status === 401 || status === 403) return 'API Key 无效或没有该模型的权限（HTTP ' + status + '）。';
  if(status === 404) return '接口地址不对（HTTP 404）：Base URL 一般填到 /v1 或 /v4，不用带 /chat/completions。';
  if(status === 429) return '调用太频繁或额度用尽（HTTP 429），稍后再试。';
  if(status === 400){
    var msg = body || '';
    if(/image|vision|multimodal|content/i.test(msg)) return '该模型不支持图片输入，请换成 VL / 4V / gpt-4o 这类视觉模型。';
    return '请求被拒绝（HTTP 400）：' + msg;
  }
  if(status) return '接口返回 HTTP ' + status + (body ? '：' + body : '');
  return (err && err.message) || '未知错误';
}

function readError(res, txt){
  var msg = txt || '';
  try{
    var j = JSON.parse(txt);
    if(j && j.error) msg = j.error.message || j.error.type || msg;
  }catch(e){}
  return msg;
}

/* ---------- 底层请求 ---------- */
function chat(messages, opt){
  opt = opt || {};
  var c = cfg();
  if(!c.key) return Promise.reject(new Error('还没有填写 API Key'));
  if(!c.base) return Promise.reject(new Error('还没有填写 Base URL'));
  if(!c.model) return Promise.reject(new Error('还没有填写模型名称'));
  var ctrl = opt.signal ? null : new AbortController();
  var signal = opt.signal || (ctrl && ctrl.signal);
  var timer = null;
  if(ctrl) timer = setTimeout(function(){ ctrl.abort(); }, opt.timeout || 90000);

  return fetch(endpoint(c.base), {
    method:'POST',
    signal: signal,
    headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer ' + c.key },
    body: JSON.stringify({
      model: c.model,
      messages: messages,
      temperature: opt.temperature == null ? 0.2 : opt.temperature,
      max_tokens: opt.maxTokens || 2000
    })
  }).then(function(res){
    return res.text().then(function(txt){
      if(!res.ok){
        var e = new Error('HTTP ' + res.status);
        e.status = res.status;
        e.body = readError(res, txt);
        throw e;
      }
      var data;
      try{ data = JSON.parse(txt); }
      catch(e){ throw new Error('接口返回的不是 JSON，检查 Base URL 是否指向 OpenAI 兼容接口'); }
      var msg = data && data.choices && data.choices[0] && data.choices[0].message;
      var text = msg ? (typeof msg.content === 'string' ? msg.content : flatten(msg.content)) : '';
      return { text:text, raw:data };
    });
  }).catch(function(err){
    if(err && err.name === 'AbortError'){
      var ab = new Error('请求超时或已取消。');
      ab.name = 'AbortError';
      throw ab;
    }
    if(err && err.status){
      var e2 = new Error(describe(err, err.status, err.body));
      e2.raw = err.body; e2.status = err.status;
      throw e2;
    }
    throw new Error(describe(err));
  }).then(function(r){
    if(timer) clearTimeout(timer);
    return r;
  }, function(err){
    if(timer) clearTimeout(timer);
    throw err;
  });
}

/* 有些网关把 content 拆成 [{type:'text',text:'...'}] */
function flatten(content){
  if(!content) return '';
  if(typeof content === 'string') return content;
  if(Array.isArray(content)){
    return content.map(function(p){
      if(typeof p === 'string') return p;
      return p && (p.text || p.content || '') || '';
    }).join('');
  }
  return '';
}

/* ---------- 测试连接 ---------- */
function test(override){
  var c = override || cfg();
  if(!c.key) return Promise.resolve({ ok:false, msg:'先填写 API Key' });
  if(!c.base) return Promise.resolve({ ok:false, msg:'先填写 Base URL' });
  var t0 = Date.now();
  return chat([{ role:'user', content:'ping' }], { maxTokens:8, temperature:0, timeout:20000 })
    .then(function(){
      return { ok:true, msg:'连接成功 · ' + c.model + ' · ' + (Date.now() - t0) + 'ms' };
    })
    .catch(function(err){
      return { ok:false, msg: err.message || '连接失败' };
    });
}

/* ---------- 图片预处理：等比缩放 + 网格刻度 ---------- */
function loadImage(src){
  return new Promise(function(resolve, reject){
    var img = new Image();
    img.onload = function(){ resolve(img); };
    img.onerror = function(){ reject(new Error('图片读取失败')); };
    img.src = src;
  });
}

function withGrid(img, maxSide){
  maxSide = maxSide || 1500;
  var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  var scale = Math.min(1, maxSide / Math.max(w, h));
  var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
  var cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  var c = cv.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, cw, ch);
  c.drawImage(img, 0, 0, cw, ch);

  /* 网格本身不遮挡题目：线很细、字带底片 */
  var font = Math.max(10, Math.round(Math.min(cw, ch) / 46));
  c.strokeStyle = 'rgba(255,60,60,.38)';
  c.lineWidth = Math.max(1, Math.round(Math.min(cw, ch) / 900));
  c.font = '600 ' + font + 'px -apple-system,"PingFang SC",sans-serif';
  c.textBaseline = 'top';
  for(var i = 1; i < 10; i++){
    var x = Math.round(cw * i / 10) + .5;
    var y = Math.round(ch * i / 10) + .5;
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, ch); c.stroke();
    c.beginPath(); c.moveTo(0, y); c.lineTo(cw, y); c.stroke();
    label(c, (i / 10).toFixed(1), x + 3, 3, font);
    label(c, (i / 10).toFixed(1), 3, y + 2, font);
  }
  c.strokeStyle = 'rgba(255,60,60,.55)';
  c.lineWidth = 2;
  c.strokeRect(1, 1, cw - 2, ch - 2);

  function label(ctx, text, x, y, fs){
    var pad = Math.round(fs * .22);
    var tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(255,255,255,.82)';
    ctx.fillRect(x - pad, y - pad, tw + pad * 2, fs + pad * 2);
    ctx.fillStyle = 'rgba(200,40,40,.95)';
    ctx.fillText(text, x, y);
  }

  return { dataUrl: cv.toDataURL('image/jpeg', .9), w:cw, h:ch, scale:scale };
}

/* ---------- 解析模型返回的 JSON（容错：代码块、前后废话、裸换行） ---------- */
function parseJSON(text){
  if(!text) return null;
  var s = String(text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  var start = s.indexOf('{'), end = s.lastIndexOf('}');
  if(start < 0 || end <= start) return null;
  var body = s.slice(start, end + 1);
  try{ return JSON.parse(body); }catch(e){}
  /* 模型常把 LaTeX 反斜杠或换行写坏，做一次温和修复再试 */
  var fixed = body
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\r/g, '')
    .replace(/\n(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '\\n');
  try{ return JSON.parse(fixed); }catch(e){}
  try{ return JSON.parse(body.replace(/\\(?!["\\/bfnrtu])/g, '\\\\')); }catch(e){}
  return null;
}

/* ---------- bbox 归一化：接受 0-1 / 0-1000 / [x1,y1,x2,y2] ---------- */
function normBBox(raw, dims){
  if(!raw) return null;
  var b = raw;
  if(Array.isArray(b) && b.length >= 4){
    b = { x:b[0], y:b[1], w:b[2] - b[0], h:b[3] - b[1] };
  }
  if(typeof b !== 'object') return null;
  var x = num(b.x != null ? b.x : b.left);
  var y = num(b.y != null ? b.y : b.top);
  var w = num(b.w != null ? b.w : b.width);
  var h = num(b.h != null ? b.h : b.height);
  if(x == null || y == null || w == null || h == null) return null;
  if(w < 0){ x += w; w = -w; }
  if(h < 0){ y += h; h = -h; }

  var maxV = Math.max(Math.abs(x), Math.abs(y), Math.abs(w), Math.abs(h));
  var scale = 1;
  if(maxV > 1.5){
    if(maxV <= 100) scale = 100;                          /* 百分数坐标 */
    else if(maxV <= 1000) scale = 1000;                    /* 千分坐标（Qwen-VL 约定） */
    else if(dims && dims.w) scale = 0;                     /* 像素坐标 */
    else scale = 1000;
  }
  if(scale === 0){
    x /= dims.w; w /= dims.w; y /= dims.h; h /= dims.h;
  } else if(scale !== 1){
    x /= scale; w /= scale; y /= scale; h /= scale;
  }
  /* 轻微越界拉回来 */
  x = Math.max(0, Math.min(1, x));
  y = Math.max(0, Math.min(1, y));
  w = Math.max(0, Math.min(1 - x, w));
  h = Math.max(0, Math.min(1 - y, h));
  if(w < 0.02 || h < 0.02) return null;
  if(w * h < 0.003 || w * h > 0.96) return null;
  return { x:x, y:y, w:w, h:h };

  function num(v){
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  }
}

/* ---------- 裁剪配图 ---------- */
function crop(img, box, pad){
  pad = pad == null ? 0.015 : pad;
  var nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
  var x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
  var w = Math.min(1 - x, box.w + pad * 2), h = Math.min(1 - y, box.h + pad * 2);
  var sx = Math.round(x * nw), sy = Math.round(y * nh);
  var sw = Math.max(8, Math.round(w * nw)), sh = Math.max(8, Math.round(h * nh));
  sw = Math.min(sw, nw - sx); sh = Math.min(sh, nh - sy);

  /* 输出最多 1600px，且不小于原图裁切尺寸的 1 倍，保证讲课时放大不糊 */
  var out = Math.min(1600, Math.max(sw, Math.round(sw * 1.5)));
  var k = out / sw;
  var cv = document.createElement('canvas');
  cv.width = Math.round(sw * k);
  cv.height = Math.round(sh * k);
  var c = cv.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.fillStyle = '#fff';
  c.fillRect(0, 0, cv.width, cv.height);
  c.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return { dataUrl: cv.toDataURL('image/png'), w:cv.width, h:cv.height, box:{ x:x, y:y, w:w, h:h } };
}

/* ---------- 识题主流程 ---------- */
var PROMPT =
  '你是题目数字化助手。请仔细阅读这张来自练习册/试卷的图片，输出**严格 JSON**（不要 markdown 代码块，不要任何解释）：\n' +
  '{"title":"题目类型或简短标题","text":"完整题目正文","figure":{"present":true,"bbox":{"x":0.12,"y":0.42,"w":0.36,"h":0.28},"caption":"配图内容一句话"}}\n' +
  '规则：\n' +
  '1. text：完整抄录题干（含题号、选项、括号），不要抄配图内部的标注文字，不要自行解题；数学公式一律用 LaTeX 行内写法 $...$，例如 $\\frac{1}{2}x^2+3x-1=0$。段落之间用 \\n 分隔。\n' +
  '2. bbox：题目中「配图」的包围盒，归一化到 0~1，原点在图片左上角。图片上叠加了 10% 间隔的红色网格并标注了 0.1~0.9 的刻度，请借助网格定位，宁可略大不要截断。\n' +
  '3. 如果整道题没有配图（没有几何图、函数图、表格图、示意图），输出 "figure":{"present":false}。\n' +
  '4. 若图片里有多道题，只处理最完整、最靠上的那一题。\n' +
  '5. 看不清的字用 □ 代替，不要编造。';

function recognize(dataUrl, opt){
  opt = opt || {};
  return loadImage(dataUrl).then(function(img){
    var prepped = withGrid(img, 1500);
    var content = [
      { type:'text', text: PROMPT },
      { type:'image_url', image_url: { url: prepped.dataUrl } }
    ];
    return chat([{ role:'user', content: content }], { temperature:0.1, maxTokens:2200, timeout:120000 })
      .then(function(r){
        var obj = parseJSON(r.text);
        if(!obj){
          var e = new Error('模型没有返回可解析的 JSON。可以重试一次，或直接用「手动输入题目」。');
          e.raw = r.text;
          throw e;
        }
        var text = String(obj.text || '').trim();
        /* 有些模型把换行写成字面量 \\n（双重转义），这里还原成真换行；
           负向断言避免误伤 \\nabla / \\neq / \\nu 这类 LaTeX 命令 */
        text = text.replace(/\\n(?![A-Za-z])/g, '\n').replace(/\\r/g, '');
        if(!text) throw new Error('模型没有识别出题目文字，请换一张更清晰、更正对题目的照片。');
        var fig = obj.figure || {};
        var present = fig.present !== false && !!fig.bbox;
        var box = present ? normBBox(fig.bbox, { w:img.naturalWidth, h:img.naturalHeight }) : null;
        var cut = box ? crop(img, box) : null;
        return {
          title: String(obj.title || '').trim(),
          text: text,
          figure: {
            present: !!box,
            box: box,
            caption: String(fig.caption || '').trim(),
            dataUrl: cut ? cut.dataUrl : '',
            w: cut ? cut.w : 0,
            h: cut ? cut.h : 0
          },
          image: img,
          raw: obj
        };
      });
  });
}

JT.ai = {
  presets: PRESETS,
  cfg: cfg,
  save: save,
  endpoint: endpoint,
  chat: chat,
  test: test,
  recognize: recognize,
  loadImage: loadImage,
  withGrid: withGrid,
  crop: crop,
  normBBox: normBBox,
  parseJSON: parseJSON
};

})();
