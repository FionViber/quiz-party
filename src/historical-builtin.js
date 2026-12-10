/* Compatibility registry for the previous official builtin only.
 * This is deliberately lookup-only: callers keep the returned pack out of
 * the selectable library and use it only to restore an older round. */
(function (root) {
  'use strict';
  const OLD_ID = 'official-v14';
  const OLD_VERSION = 'v14.0.0';
  const OLD_FINGERPRINT = '2559e5acf900e8f6-10812718';
  const OLD_QUESTION_COUNT = 6140;
  const OLD_TITLE = Object.freeze({en:'Official Question Bank V14','zh-Hans':'官方题库 V14','zh-Hant':'官方題庫 V14'});
  const OLD_DESCRIPTION = Object.freeze({en:'Reviewed multilingual question bank V14.','zh-Hans':'经过审阅的三语 V14 题库。','zh-Hant':'經過審閱的三語 V14 題庫。'});
  function object(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
  function fromCurrent(current, Archive){
    if(!object(current)||current.id!==OLD_ID||!Array.isArray(current.questions)||current.questions.length<OLD_QUESTION_COUNT||!Archive||typeof Archive.fingerprint!=='function')return null;
    const pack={schemaVersion:current.schemaVersion,id:OLD_ID,version:OLD_VERSION,title:{...OLD_TITLE},description:{...OLD_DESCRIPTION},locales:Array.isArray(current.locales)?[...current.locales]:[],categories:Array.isArray(current.categories)?current.categories:[],questions:current.questions.slice(0,OLD_QUESTION_COUNT)};
    return Archive.fingerprint(pack)===OLD_FINGERPRINT?pack:null;
  }
  function list(currentPacks, Archive){
    const current=Array.isArray(currentPacks)?currentPacks.find(p=>p&&p.id===OLD_ID&&p.version!=='v14.0.0'):currentPacks;
    const old=fromCurrent(current,Archive);return old?[old]:[];
  }
  const api=Object.freeze({OLD_ID,OLD_VERSION,OLD_FINGERPRINT,OLD_QUESTION_COUNT,fromCurrent,list});
  root.NeoHistoricalBuiltin=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
