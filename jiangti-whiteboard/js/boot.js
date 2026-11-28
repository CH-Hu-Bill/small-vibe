/* 启动：两个场景各自初始化，准备界面先出场 */
(function(){
'use strict';
var JT = window.JT;

function boot(){
  JT.prep.init();
  JT.teach.init();
  if(document.fonts && document.fonts.ready){
    document.fonts.ready.then(function(){ /* 图标字体就绪后再对齐指示器 */ });
  }
  window.__JT = JT;
}

if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

})();
