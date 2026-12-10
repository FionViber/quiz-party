(function(root){
  'use strict';
  const native=root.QuizDesktopNative;
  const languages=['en','zh-Hans','zh-Hant'];
  const strings={
    brand:['Quiz Party','问答派对','問答派對'],heading:['Time for a quiz','开始一局问答','開始一局問答'],
    description:['Enter the game password and play together.','输入游戏密码，和朋友一起玩。','輸入遊戲密碼，和朋友一起玩。'],
    password:['Game password','游戏密码','遊戲密碼'],unlock:['Unlock game','解锁游戏','解鎖遊戲'],cancel:['Cancel','取消','取消'],
    edition:['Windows offline edition','Windows 单机版','Windows 單機版'],footer:['Questions, music and fonts are stored locally.','题库、音乐和字体均保存在本地。','題庫、音樂與字型均儲存在本機。'],
    read:['Reading local game files…','正在读取本地游戏…','正在讀取本機遊戲…'],verify:['Verifying password…','正在验证密码…','正在驗證密碼…'],
    prepare:['Preparing the game…','正在准备游戏…','正在準備遊戲…'],wrong:['Incorrect password.','密码不正确。','密碼不正確。'],
    unavailable:['Start Quiz Party using the application executable.','请通过应用程序启动问答派对。','請透過應用程式啟動問答派對。'],
    failed:['The game files could not be opened. Extract the entire application folder and try again.','无法读取游戏内容。请完整解压程序文件夹后重试。','無法讀取遊戲內容。請完整解壓程式資料夾後重試。']
  };
  let language='zh-Hans',controller=null,phase='',loaded=0,total=0;
  const restoreController=new AbortController();
  try{const saved=localStorage.getItem('quizparty.desktop.language');if(languages.includes(saved))language=saved;}catch{}
  const screen=document.getElementById('unlock-screen'),form=document.getElementById('unlock-form'),password=document.getElementById('password'),status=document.getElementById('unlock-status'),submit=document.getElementById('unlock-submit'),cancel=document.getElementById('unlock-cancel');
  const t=key=>strings[key]?.[languages.indexOf(language)]||key;
  function renderProgress(){status.textContent=phase==='read'?t('read')+(loaded?' '+(loaded/1048576).toFixed(1)+(total?' / '+(total/1048576).toFixed(1):'')+' MB':''):phase?t(phase):'';}
  function setLanguage(value){
    if(!languages.includes(value))return;
    language=value;document.documentElement.lang=value;document.title=t('brand');
    for(const node of document.querySelectorAll('[data-copy]'))node.textContent=t(node.dataset.copy);
    for(const button of document.querySelectorAll('[data-language]'))button.setAttribute('aria-pressed',String(button.dataset.language===value));
    try{localStorage.setItem('quizparty.desktop.language',value);}catch{}
    renderProgress();
  }
  async function download(blob,name){
    if(!native)throw new Error('Desktop bridge unavailable');
    return native.saveExport({name,bytes:new Uint8Array(await blob.arrayBuffer())});
  }
  root.QuizApp={getLanguage:()=>language,download,onOfflineLanguage:setLanguage,onOfflineClose:()=>{screen.hidden=false;password.focus();}};
  root.QuizDesktopRuntime=native?Object.freeze({
    getLibrary:()=>native.getLibrary(),selectBanks:(mode,lang=language)=>native.selectBanks(mode,lang),removeBank:id=>native.removeBank(id),resetBanks:()=>native.resetBanks(),saveExport:payload=>native.saveExport(payload),toggleFullscreen:()=>native.toggleFullscreen(),getAppInfo:()=>native.getAppInfo()
  }):null;
  function openGame(){
    screen.hidden=true;password.value='';
    const frame=root.QuizAccess.openOffline({language,standalone:true});
    frame.addEventListener('load',()=>frame.contentWindow?.focus(),{once:true});
  }
  function stop(){controller?.abort();controller=null;phase='';renderProgress();submit.disabled=!native;cancel.hidden=true;password.disabled=false;password.focus();}
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(controller||!native)return;
    restoreController.abort();
    const attempt=new AbortController();controller=attempt;submit.disabled=true;password.disabled=true;cancel.hidden=false;
    try{
      await root.QuizAccess.unlock(password.value,{signal:attempt.signal,onProgress(step,detail={}){
        if(controller!==attempt)return;
        phase=step==='derive'?'verify':step==='load-start'||step==='load-progress'?'read':'prepare';loaded=Number(detail.loaded)||0;total=Number(detail.total)||0;renderProgress();
      }});
      if(controller!==attempt)return;
      controller=null;cancel.hidden=true;openGame();
    }catch(error){
      if(controller!==attempt)return;
      controller=null;submit.disabled=false;password.disabled=false;cancel.hidden=true;
      phase=error.name==='OperationError'?'wrong':'failed';renderProgress();password.focus();
    }
  });
  cancel.addEventListener('click',stop);
  document.querySelector('.languages').addEventListener('click',event=>{const button=event.target.closest('[data-language]');if(button)setLanguage(button.dataset.language);});
  document.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||event.repeat||screen.hidden)return;
    if(event.code==='Escape'&&controller){event.preventDefault();stop();return;}
    if(event.target.matches('input,textarea'))return;
    if(/^Digit[123]$/.test(event.code)){event.preventDefault();setLanguage(languages[Number(event.code.slice(-1))-1]);}
  });
  setLanguage(language);
  if(!native){phase='unavailable';submit.disabled=true;renderProgress();return;}
  password.focus();
  root.QuizAccess.restore({signal:restoreController.signal}).then(restored=>{if(restored&&!restoreController.signal.aborted&&!controller)openGame();}).catch(()=>{});
})(window);
